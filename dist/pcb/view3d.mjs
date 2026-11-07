// 3D view on WebGL2: physically based shading, a shadow map and shared meshes drawn by
// instance. Each face of the board is one quad whose textures come from the same geometry
// as the 2D editor; outline and holes are cut by alpha, so nothing is triangulated.
// Parts are KiCad's own models when they can be had, the built-in ones otherwise.
import {padRings,holeShape,trackPoints,graphicPoints,onLayer} from './geometry.mjs';
import {zoneFills} from './model.mjs';
import {fpTextStrokes,boardTextStrokes} from './render.mjs';
import {boardOutline} from './drc.mjs';
import {numberOf} from './sexpr.mjs';
import {Mesh,MATERIALS} from './mesh3d.mjs';
import {partModel,buildModel,chipCode} from './parts3d.mjs';
import {modelEntries,footprintMatrix,placementMatrix,multiply} from './models-io.mjs';

const LIGHTING=`
uniform vec3 uEye;uniform vec3 uKey;uniform mat4 uLight;uniform highp sampler2DShadow uShadow;uniform float uShadowTexel;uniform float uShadows;
const float PI=3.14159265;
vec3 toLinear(vec3 c){return pow(c,vec3(2.2));}
// A photographer's table: soft boxes above, a dark room below.
vec3 room(vec3 d,float r){
 float up=d.z*sign(uKey.z);
 vec3 base=mix(vec3(.1,.104,.112),vec3(.36,.37,.4),smoothstep(-.6,.05,up));
 base=mix(base,vec3(.6,.62,.66),smoothstep(.05,.95,up));
 float w=mix(.012,.42,r);
 float a=smoothstep(.95-w,.97+w*.25,dot(d,uKey));
 vec3 side=normalize(vec3(-.74,.3,.6*sign(uKey.z)));
 float b=smoothstep(.93-w,.955+w*.25,dot(d,side));
 vec3 rim=normalize(vec3(.12,.84,.52*sign(uKey.z)));
 float c=smoothstep(.96-w,.98+w*.25,dot(d,rim));
 return base+vec3(3.,2.9,2.7)*a*(1.-r*.75)+vec3(1.1,1.2,1.45)*b*(1.-r*.7)+vec3(1.3,1.3,1.35)*c*(1.-r*.75);
}
float lit(vec3 world,vec3 n){
 if(uShadows<.5)return 1.;
 vec4 p=uLight*vec4(world+n*.04,1.);
 vec3 q=p.xyz/p.w*.5+.5;
 if(q.x<0.||q.y<0.||q.x>1.||q.y>1.||q.z>1.)return 1.;
 float s=0.;
 for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)s+=texture(uShadow,vec3(q.xy+vec2(i,j)*uShadowTexel*1.2,q.z-.00035));
 return s/9.;
}
float ggx(float nh,float a){float a2=a*a,d=nh*nh*(a2-1.)+1.;return a2/(PI*d*d+1e-5);}
float smith(float nl,float nv,float a){float k=(a+1.)*(a+1.)/8.;return .25/((nl*(1.-k)+k)*(nv*(1.-k)+k)+1e-4);}
vec3 specular(vec3 n,vec3 v,vec3 l,vec3 f0,float rough){
 vec3 h=normalize(l+v);
 float nl=max(dot(n,l),0.),nv=max(dot(n,v),1e-3),nh=max(dot(n,h),0.),vh=max(dot(v,h),0.),a=max(rough*rough,.012);
 vec3 f=f0+(1.-f0)*pow(1.-vh,5.);
 return f*ggx(nh,a)*smith(nl,nv,a)*nl;
}
vec3 shade(vec3 albedo,float metal,float rough,vec3 n,vec3 world,float ao,float coat){
 vec3 v=normalize(uEye-world);
 if(dot(n,v)<0.)n=-n;
 vec3 f0=mix(vec3(.045),albedo,metal),diffuse=albedo*(1.-metal);
 float shadow=lit(world,n);
 vec3 key=vec3(2.75,2.66,2.5);
 vec3 fill=normalize(vec3(-.6,.35,.7*sign(uKey.z)));
 vec3 c=(diffuse/PI*max(dot(n,uKey),0.)+specular(n,v,uKey,f0,rough))*key*shadow;
 c+=(diffuse/PI*max(dot(n,fill),0.)+specular(n,v,fill,f0,rough))*vec3(.8,.88,1.)*.75;
 vec3 r=reflect(-v,n);
 float nv=max(dot(n,v),0.);
 vec3 fr=f0+(max(vec3(1.-rough),f0)-f0)*pow(1.-nv,5.);
 c+=diffuse*room(n,1.)*.46*ao+room(r,rough)*fr*ao;
 if(coat>0.){
  float fc=.04+.96*pow(1.-nv,5.);
  c=c*(1.-fc*coat)+room(r,.1)*fc*coat*ao+specular(n,v,uKey,vec3(.04),.14)*key*shadow*coat;
 }
 return c;
}
vec3 display(vec3 c){
 c*=.86;
 c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);
 return pow(c,vec3(1./2.2));
}`;
const PART_VERTEX=`#version 300 es
layout(location=0) in vec3 aPosition;layout(location=1) in vec3 aNormal;layout(location=2) in vec4 aColor;layout(location=3) in vec4 aSurface;layout(location=4) in mat4 aInstance;
uniform mat4 uView;uniform mat4 uProjection;
out vec3 vNormal;out vec4 vColor;out vec2 vSurface;out vec3 vWorld;
void main(){vec4 w=aInstance*vec4(aPosition,1.);vWorld=w.xyz;vNormal=mat3(aInstance)*aNormal;vColor=aColor;vSurface=aSurface.xy;gl_Position=uProjection*uView*w;}`;
const PART_FRAGMENT=`#version 300 es
precision highp float;
in vec3 vNormal;in vec4 vColor;in vec2 vSurface;in vec3 vWorld;
out vec4 color;
${LIGHTING}
void main(){
 vec3 albedo=toLinear(vColor.rgb);
 vec3 c=shade(albedo,vSurface.x,max(vSurface.y,.06),normalize(vNormal),vWorld,1.,0.);
 float alpha=vColor.a;
 if(alpha<.99)c+=albedo*.55;
 color=vec4(display(c),alpha);
}`;
const BOARD_VERTEX=`#version 300 es
layout(location=0) in vec3 aPosition;layout(location=1) in vec3 aNormal;layout(location=2) in vec2 aUv;
uniform mat4 uView;uniform mat4 uProjection;
out vec3 vNormal;out vec2 vUv;out vec3 vWorld;
void main(){vWorld=aPosition;vNormal=aNormal;vUv=aUv;gl_Position=uProjection*uView*vec4(aPosition,1.);}`;
const BOARD_FRAGMENT=`#version 300 es
precision highp float;
in vec3 vNormal;in vec2 vUv;in vec3 vWorld;
uniform sampler2D uAlbedo;uniform sampler2D uSurface;uniform sampler2D uOcclusion;uniform vec2 uTexel;uniform float uRelief;
out vec4 color;
${LIGHTING}
void main(){
 vec4 a=texture(uAlbedo,vUv);
 if(a.a<.5)discard;
 vec3 s=texture(uSurface,vUv).rgb;
 float hx=texture(uSurface,vUv+vec2(uTexel.x,0.)).b-texture(uSurface,vUv-vec2(uTexel.x,0.)).b;
 float hy=texture(uSurface,vUv+vec2(0.,uTexel.y)).b-texture(uSurface,vUv-vec2(0.,uTexel.y)).b;
 vec3 n=normalize(vNormal);
 n=normalize(n+vec3(-hx*sign(n.z),hy,0.)*uRelief);
 float ao=texture(uOcclusion,vUv).r;
 float coat=(1.-s.r)*(1.-smoothstep(.3,.5,s.g));
 vec3 c=shade(toLinear(a.rgb),s.r,max(s.g,.08),n,vWorld,ao,coat*.8);
 color=vec4(display(c*mix(.55,1.,ao)),1.);
}`;
const SHADOW_VERTEX=`#version 300 es
layout(location=0) in vec3 aPosition;layout(location=4) in mat4 aInstance;
uniform mat4 uLight;
void main(){gl_Position=uLight*aInstance*vec4(aPosition,1.);}`;
const SHADOW_FRAGMENT=`#version 300 es
precision highp float;
void main(){}`;
const BACK_VERTEX=`#version 300 es
out vec2 vUv;
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));vUv=p;gl_Position=vec4(p*2.-1.,.9999,1.);}`;
const BACK_FRAGMENT=`#version 300 es
precision highp float;
in vec2 vUv;out vec4 color;
void main(){vec2 q=vUv-vec2(.5,.56);float d=dot(q,q);vec3 c=mix(vec3(.205,.218,.238),vec3(.052,.056,.064),smoothstep(.0,.62,d));color=vec4(c,1.);}`;
const MARK_VERTEX=`#version 300 es
layout(location=0) in vec3 aPosition;layout(location=1) in vec3 aNormal;layout(location=2) in vec2 aUv;
uniform mat4 uView;uniform mat4 uProjection;
out vec3 vNormal;out vec2 vUv;out vec3 vWorld;
void main(){vWorld=aPosition;vNormal=aNormal;vUv=aUv;gl_Position=uProjection*uView*vec4(aPosition,1.);}`;
const MARK_FRAGMENT=`#version 300 es
precision highp float;
in vec3 vNormal;in vec2 vUv;in vec3 vWorld;
uniform sampler2D uAtlas;
out vec4 color;
${LIGHTING}
void main(){
 vec4 a=texture(uAtlas,vUv);
 if(a.a<.02)discard;
 vec3 c=shade(toLinear(a.rgb),0.,.55,normalize(vNormal),vWorld,1.,0.);
 color=vec4(display(c),a.a);
}`;

// Solder mask: colour over laminate, and lighter where copper runs under it.
const maskColors={Verde:'#0a4f30',Azul:'#0f3a78',Rojo:'#7a1518',Negro:'#101214',Blanco:'#dcdfdb',Púrpura:'#35185f',Amarillo:'#b89a18'};
const finishes={ENIG:{albedo:'#e4bd63',surface:'rgb(255,76,210)'},HASL:{albedo:'#cfd3d6',surface:'rgb(255,70,220)'},OSP:{albedo:'#c98a58',surface:'rgb(255,84,205)'}};
const lift=(c,k=1.2,b=7)=>{const v=parseInt(c.slice(1),16),m=s=>Math.min(255,Math.round(((v>>s)&255)*k+b));return `rgb(${m(16)},${m(8)},${m(0)})`;};
const MASK='rgb(0,70,92)',MASK_COPPER='rgb(0,66,168)',SILK='rgb(0,150,214)',BARE='rgb(0,170,50)';

function paintFace(albedo,surface,board,side,box,scale,{mask,finish,populated}){
 const layer=side==='top'?'F':'B',cu=side==='top'?'F.Cu':'B.Cu',both=[albedo,surface],w=albedo.canvas.width,h=albedo.canvas.height;
 for(const ctx of both){
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
  if(side==='top')ctx.setTransform(scale,0,0,scale,-box.minX*scale,-box.minY*scale);
  else ctx.setTransform(-scale,0,0,scale,box.maxX*scale,-box.minY*scale);
  ctx.lineCap='round';ctx.lineJoin='round';
 }
 const paint=(colour,material,fn)=>{albedo.fillStyle=albedo.strokeStyle=colour;fn(albedo);surface.fillStyle=surface.strokeStyle=material;fn(surface);};
 const ring=(ctx,pts)=>{ctx.moveTo(pts[0].x,pts[0].y);for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x,pts[i].y);ctx.closePath();};
 const outline=boardOutline(board);
 paint(mask,MASK,ctx=>{ctx.beginPath();for(const loop of outline.loops)ring(ctx,loop);ctx.fill('evenodd');});
 for(const ctx of both){ctx.save();ctx.beginPath();for(const loop of outline.loops)ring(ctx,loop);ctx.clip('evenodd');}
 // Copper shows through the mask, as a lighter shade and a slight relief.
 const veil=lift(mask);
 paint(veil,MASK_COPPER,ctx=>{
  for(const z of board.zones)for(const f of zoneFills(z))if(f.layer===cu&&f.points.length>2){ctx.beginPath();ring(ctx,f.points);ctx.fill();}
  for(const t of board.tracks){
   if(t.kind==='via'){ctx.beginPath();ctx.arc(t.x,t.y,t.size/2,0,7);ctx.fill();continue;}
   if(t.layer!==cu)continue;
   ctx.lineWidth=t.width;ctx.beginPath();const pts=trackPoints(t);ctx.moveTo(pts[0].x,pts[0].y);for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x,pts[i].y);ctx.stroke();
  }
 });
 // Openings in the mask. A pad with a part on it is solder, an empty one shows the finish.
 for(const fp of board.footprints){
  const soldered=populated.has(fp),style=soldered?{albedo:'#ccd0d3',surface:'rgb(255,60,226)'}:finish;
  paint(style.albedo,style.surface,ctx=>{
   for(const pad of fp.pads){
    if(!onLayer(pad.layers,layer+'.Mask'))continue;
    ctx.beginPath();for(const r of padRings(pad))ring(ctx,r);ctx.fill();
   }
  });
 }
 // Silkscreen.
 const silk=mask==='#dcdfdb'?'#1a1c1e':'#f2f2ec',name=layer+'.SilkS';
 paint(silk,SILK,ctx=>{
  for(const fp of board.footprints){
   for(const g of fp.graphics){
    if(g.layer!==name)continue;
    const {pts,closed}=graphicPoints(g,fp);
    if(pts.length<2)continue;
    ctx.lineWidth=g.width||.12;ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y);for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x,pts[i].y);if(closed)ctx.closePath();
    if(closed&&g.fill)ctx.fill();else ctx.stroke();
   }
   for(const t of fp.texts){
    if(t.layer!==name||t.hidden)continue;
    ctx.lineWidth=t.thickness;ctx.beginPath();
    for(const run of fpTextStrokes(fp,t)){ctx.moveTo(run[0].x,run[0].y);for(let i=1;i<run.length;i++)ctx.lineTo(run[i].x,run[i].y);}
    ctx.stroke();
   }
  }
  for(const g of board.drawings){
   if(g.layer!==name)continue;
   if(g.kind==='text'){ctx.lineWidth=g.thickness;ctx.beginPath();for(const run of boardTextStrokes(g)){ctx.moveTo(run[0].x,run[0].y);for(let i=1;i<run.length;i++)ctx.lineTo(run[i].x,run[i].y);}ctx.stroke();continue;}
   const {pts,closed}=graphicPoints(g);
   if(pts.length<2)continue;
   ctx.lineWidth=g.width||.12;ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y);for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x,pts[i].y);if(closed)ctx.closePath();ctx.stroke();
  }
 });
 void BARE;
 for(const ctx of both)ctx.restore();
 // Holes go right through: the alpha cut does it.
 albedo.globalCompositeOperation='destination-out';
 albedo.fillStyle='#000';albedo.strokeStyle='#000';
 for(const fp of board.footprints)for(const pad of fp.pads){
  const shape=holeShape(pad);
  if(!shape)continue;
  albedo.lineWidth=shape.r*2;albedo.beginPath();albedo.moveTo(shape.pts[0].x,shape.pts[0].y);albedo.lineTo(shape.pts.at(-1).x+.0001,shape.pts.at(-1).y);albedo.stroke();
 }
 for(const t of board.tracks)if(t.kind==='via'){albedo.beginPath();albedo.arc(t.x,t.y,t.drill/2,0,7);albedo.fill();}
 albedo.globalCompositeOperation='source-over';
}

const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],norm=a=>{const m=Math.hypot(...a)||1;return a.map(v=>v/m);};
function lookAt(eye,target,up){
 const z=norm(sub(eye,target)),x=norm(cross(up,z)),y=cross(z,x);
 return new Float32Array([x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1]);
}
function perspective(fov,aspect,near,far){const f=1/Math.tan(fov/2),nf=1/(near-far);return new Float32Array([f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*nf,-1,0,0,2*far*near*nf,0]);}
const ortho=(r,near,far)=>new Float32Array([1/r,0,0,0,0,1/r,0,0,0,0,-2/(far-near),0,0,0,-(far+near)/(far-near),1]);
const point=(m,x,y,z)=>[m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14]];
const direction=(m,x,y,z)=>norm([m[0]*x+m[4]*y+m[8]*z,m[1]*x+m[5]*y+m[9]*z,m[2]*x+m[6]*y+m[10]*z]);

// The cone of solder on the far side of the board, with the end of the lead in it.
function solderJoint(pad,hole){
 const m=new Mesh(),pin=Math.min(hole*.72,.5),r=Math.max(pad*.98,hole+.1),z=-1;
 const profile=[];
 for(let i=0;i<=10;i++){const t=i/10;profile.push([r-(r-pin)*Math.pow(t,.55),z*(.02+.82*t*t)]);}
 m.use('solder').within([1,0,0,0,-1,0,0,0,-1,0,0,0],()=>m.lathe(0,0,profile.map(([a,b])=>[a,-b]),{sides:18}));
 m.use('solder').lathe(0,0,[[pin,.84*z],[pin*.92,1.3*z],[pin*.55,1.42*z],[0,1.44*z]],{sides:14});
 return m.finish();
}
export class Board3D{
 constructor(host,{notify=()=>{},models=null,status=()=>{}}={}){
  this.host=host;this.notify=notify;this.source=models;this.status=status;
  this.angle={yaw:-.5,pitch:.85};this.distance=120;this.target=[0,0,0];this.mask='Verde';this.finish='ENIG';this.parts=true;this.useFiles=true;this.shadows=true;
  this.meshes=new Map();this.fileMeshes=new Map();
  host.innerHTML='<canvas aria-label="Vista 3D de la placa"></canvas>';
  this.canvas=host.querySelector('canvas');
  const gl=this.canvas.getContext('webgl2',{antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});
  if(!gl){notify('La vista 3D necesita WebGL2.');return;}
  this.gl=gl;this.setup();
  let drag=null;
  this.canvas.addEventListener('pointerdown',e=>{this.canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,pan:e.button!==0||e.shiftKey};});
  this.canvas.addEventListener('pointermove',e=>{
   if(!drag)return;
   const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;
   if(drag.pan){const k=this.distance/900,right=[Math.cos(this.angle.yaw),Math.sin(this.angle.yaw),0],up=[-Math.sin(this.angle.yaw),Math.cos(this.angle.yaw),0];this.target=[this.target[0]-(right[0]*dx-up[0]*dy)*k,this.target[1]-(right[1]*dx-up[1]*dy)*k,this.target[2]];}
   else{this.angle.yaw-=dx*.008;this.angle.pitch=Math.max(-1.55,Math.min(1.55,this.angle.pitch+dy*.008));}
   this.request();
  });
  this.canvas.addEventListener('pointerup',()=>{drag=null;});
  this.canvas.addEventListener('contextmenu',e=>e.preventDefault());
  this.canvas.addEventListener('wheel',e=>{e.preventDefault();this.framed=false;this.distance=Math.max(3,Math.min(2000,this.distance*Math.exp(e.deltaY*.0012)));this.request();},{passive:false});
 }
 request(){if(this.frameId)return;this.frameId=requestAnimationFrame(()=>{this.frameId=0;this.draw();});}
 showParts(on){this.parts=on;this.shadowsStale=true;this.draw();}
 setMask(name){this.mask=name;if(this.board)this.paintBoard();}
 setFinish(name){this.finish=name;if(this.board)this.paintBoard();}
 setFiles(on){this.useFiles=on;if(this.board){this.place();this.paintBoard();if(on)this.loadFiles();}}
 setShadows(on){this.shadows=on;this.draw();}
 preset(name){
  if(name==='top'){this.angle={yaw:0,pitch:1.55};}
  if(name==='bottom'){this.angle={yaw:0,pitch:-1.55};}
  if(name==='iso'){this.angle={yaw:-.5,pitch:.85};}
  if(this.center)this.target=this.center.slice();
  this.frame();
  this.draw();
 }
 // The whole board in view, however wide the canvas is.
 frame(){
  if(!this.radius)return;
  const aspect=this.canvas.width&&this.canvas.height?this.canvas.width/this.canvas.height:1.6;
  this.distance=this.radius/Math.sin(Math.atan(Math.tan(.3)*Math.min(1,aspect)));
  this.framed=true;
 }
 setup(){
  const gl=this.gl;
  const compile=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
  const program=(vertex,fragment)=>{
   const p=gl.createProgram();
   gl.attachShader(p,compile(gl.VERTEX_SHADER,vertex));gl.attachShader(p,compile(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(p);
   if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
   const u={};
   const count=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);
   for(let i=0;i<count;i++){const name=gl.getActiveUniform(p,i).name;u[name]=gl.getUniformLocation(p,name);}
   return {program:p,u};
  };
  this.partProgram=program(PART_VERTEX,PART_FRAGMENT);
  this.boardProgram=program(BOARD_VERTEX,BOARD_FRAGMENT);
  this.shadowProgram=program(SHADOW_VERTEX,SHADOW_FRAGMENT);
  this.backProgram=program(BACK_VERTEX,BACK_FRAGMENT);
  this.markProgram=program(MARK_VERTEX,MARK_FRAGMENT);
  this.emptyVao=gl.createVertexArray();
  gl.enable(gl.DEPTH_TEST);gl.clearColor(.06,.065,.075,1);
  const size=Math.min(4096,gl.getParameter(gl.MAX_TEXTURE_SIZE));
  this.shadowSize=size;
  this.shadowMap=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,this.shadowMap);
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,size,size);
  for(const [k,v]of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE],[gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE],[gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL]])gl.texParameteri(gl.TEXTURE_2D,k,v);
  this.shadowBuffer=gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.shadowBuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,this.shadowMap,0);
  gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
 }
 // A mesh on the GPU, with room for its instances.
 upload(mesh){
  const gl=this.gl,vao=gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer=(data,location,size,type,normalized)=>{const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,size,type,normalized,0,0);return b;};
  buffer(mesh.position,0,3,gl.FLOAT,false);buffer(mesh.normal,1,3,gl.FLOAT,false);buffer(mesh.color,2,4,gl.UNSIGNED_BYTE,true);buffer(mesh.surface,3,4,gl.UNSIGNED_BYTE,true);
  const index=new Uint32Array(mesh.index.length+mesh.clear.length);index.set(mesh.index);index.set(mesh.clear,mesh.index.length);
  const ebo=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ebo);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,index,gl.STATIC_DRAW);
  const instances=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,instances);
  for(let i=0;i<4;i++){gl.enableVertexAttribArray(4+i);gl.vertexAttribPointer(4+i,4,gl.FLOAT,false,64,i*16);gl.vertexAttribDivisor(4+i,1);}
  gl.bindVertexArray(null);
  return {vao,solid:mesh.index.length,clear:mesh.clear.length,instances,count:0,bounds:mesh.bounds,marks:mesh.marks||[]};
 }
 flat(vertices){
  const gl=this.gl,vao=gl.createVertexArray(),b=gl.createBuffer();
  gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,32,0);
  gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.FLOAT,false,32,12);
  gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,2,gl.FLOAT,false,32,24);
  gl.bindVertexArray(null);
  return {vao,count:vertices.length/8,buffer:b};
 }
 texture(canvas,{filter=true}={}){
  const gl=this.gl,t=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,t);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
  gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  const anisotropy=filter&&gl.getExtension('EXT_texture_filter_anisotropic');
  if(anisotropy)gl.texParameterf(gl.TEXTURE_2D,anisotropy.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(16,gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  return t;
 }
 setBoard(board,{keepCamera=false}={}){
  if(!this.gl)return;
  this.board=board;
  const outline=boardOutline(board);
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const loop of outline.loops)for(const p of loop){if(p.x<minX)minX=p.x;if(p.y<minY)minY=p.y;if(p.x>maxX)maxX=p.x;if(p.y>maxY)maxY=p.y;}
  if(!Number.isFinite(minX)){this.notify('La placa necesita un contorno cerrado para la vista 3D.');this.ready=false;return;}
  const general=board.head.find(h=>h[0]==='general');
  this.thickness=general?numberOf(general,'thickness',1,1.6):1.6;
  this.box={minX,minY,maxX,maxY};
  const width=maxX-minX,height=maxY-minY,thickness=this.thickness;
  const face=(z,flip)=>{
   const out=[],n=flip?-1:1,u0=flip?1:0,u1=flip?0:1;
   const v=(x,y,u,w)=>out.push(x,-y,z,0,0,n,u,w);
   v(minX,minY,u0,0);v(maxX,minY,u1,0);v(maxX,maxY,u1,1);v(minX,minY,u0,0);v(maxX,maxY,u1,1);v(minX,maxY,u0,1);
   return out;
  };
  for(const m of [this.top,this.bottom])if(m)this.gl.deleteVertexArray(m.vao);
  this.top=this.flat(face(0,false));this.bottom=this.flat(face(-thickness,true));
  // Edges of the board and barrels of the holes.
  const walls=new Mesh();
  walls.use('fr4');
  for(const loop of outline.loops)for(let i=0;i<loop.length;i++){
   const a=loop[i],b=loop[(i+1)%loop.length],dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy)||1;
   walls.face([[a.x,-a.y,0],[b.x,-b.y,0],[b.x,-b.y,-thickness],[a.x,-a.y,-thickness]],[dy/l,dx/l,0]);
  }
  let budget=8000;
  const barrel=(x,y,r,paint)=>{
   walls.use(paint);
   const sides=r>.5?18:10;
   for(let i=0;i<sides;i++){
    const t0=2*Math.PI*i/sides,t1=2*Math.PI*(i+1)/sides,c0=Math.cos(t0)*r,s0=Math.sin(t0)*r,c1=Math.cos(t1)*r,s1=Math.sin(t1)*r;
    const ids=[walls.vertex([x+c0,-y+s0,0],[-Math.cos(t0),-Math.sin(t0),0]),walls.vertex([x+c1,-y+s1,0],[-Math.cos(t1),-Math.sin(t1),0]),walls.vertex([x+c1,-y+s1,-thickness],[-Math.cos(t1),-Math.sin(t1),0]),walls.vertex([x+c0,-y+s0,-thickness],[-Math.cos(t0),-Math.sin(t0),0])];
    walls.tri(ids[0],ids[1],ids[2]);walls.tri(ids[0],ids[2],ids[3]);
   }
  };
  for(const fp of board.footprints)for(const pad of fp.pads){const s=holeShape(pad);if(s&&budget-->0)barrel(s.pts[0].x,s.pts[0].y,s.r,pad.type==='thru_hole'?'gold':'fr4');}
  for(const t of board.tracks)if(t.kind==='via'&&budget-->0)barrel(t.x,t.y,t.drill/2,'copper');
  if(this.walls)this.gl.deleteVertexArray(this.walls.vao);
  this.walls=this.upload(walls.finish());
  this.gl.bindBuffer(this.gl.ARRAY_BUFFER,this.walls.instances);this.gl.bufferData(this.gl.ARRAY_BUFFER,new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]),this.gl.STATIC_DRAW);this.walls.count=1;
  this.center=[(minX+maxX)/2,-(minY+maxY)/2,0];this.radius=Math.hypot(width,height)/2*1.08;
  if(!keepCamera){this.target=this.center.slice();this.frame();}
  this.place();
  this.paintBoard();
  this.ready=true;
  this.draw();
  this.loadFiles();
 }
 // Which model every footprint shows, and where.
 place(){
  const board=this.board,groups=new Map();
  this.populated=new Set();
  this.markList=[];
  const add=(key,mesh,matrix,fp)=>{
   if(!groups.has(key))groups.set(key,{mesh,list:[],fps:[]});
   const g=groups.get(key);g.list.push(matrix);g.fps.push(fp);
  };
  for(const fp of board.footprints){
   const base=footprintMatrix(fp,this.thickness);
   const real=this.useFiles?modelEntries(fp).map(e=>({entry:e,mesh:this.fileMeshes.get(e.file)})).filter(m=>m.mesh):[];
   if(real.length){
    for(const {entry,mesh}of real)add('file:'+entry.file,mesh,multiply(base,placementMatrix(entry)),fp);
    this.populated.add(fp);
    if(/^Package_/.test(fp.lib)){
     const built=partModel(fp),top=Math.max(...real.map(({entry,mesh})=>mesh.bounds[5]*entry.scale[2]+entry.offset[2]));
     if(built){
      if(!this.meshes.has(built.key))this.meshes.set(built.key,buildModel(built));
      for(const m of this.meshes.get(built.key)?.marks||[])if(!m.wrap&&m.face!=='front')this.markList.push({mark:{...m,z:top},matrix:base,fp});
     }
    }
    continue;
   }
   const model=partModel(fp);
   if(!model)continue;
   if(!this.meshes.has(model.key)){
    try{this.meshes.set(model.key,buildModel(model));}
    catch{this.meshes.set(model.key,null);}
   }
   const mesh=this.meshes.get(model.key);
   if(!mesh)continue;
   add('part:'+model.key,mesh,base,fp);
   this.populated.add(fp);
   for(const m of mesh.marks)this.markList.push({mark:m,matrix:base,fp});
  }
  // Solder joints where the leads come through.
  for(const fp of this.populated){
   const back=fp.layer==='B.Cu',m=footprintMatrix(fp,this.thickness),sign=back?1:-1;
   for(const pad of fp.pads){
    if(pad.type!=='thru_hole'||!pad.layers.some(l=>l==='*.Cu'||l==='F.Cu'||l==='B.Cu'))continue;
    const r=Math.min(pad.w,pad.h)/2,key=`${r.toFixed(2)}:${(pad.drill?.w||.8).toFixed(2)}`;
    if(!this.meshes.has('joint:'+key))this.meshes.set('joint:'+key,solderJoint(r,(pad.drill?.w||.8)/2));
    const local=[...m];
    const q=point(m,pad.x,sign*pad.y,-this.thickness);
    local[12]=q[0];local[13]=q[1];local[14]=q[2];
    add('joint:'+key,this.meshes.get('joint:'+key),local,fp);
   }
  }
  const gl=this.gl,uploaded=this.uploaded||(this.uploaded=new Map()),used=new Set();
  this.groups=[];
  let lowest=0,highest=0;
  for(const [key,g]of groups){
   let gpu=uploaded.get(key);
   if(!gpu){gpu=this.upload(g.mesh);uploaded.set(key,gpu);}
   used.add(key);
   const data=new Float32Array(g.list.length*16);
   g.list.forEach((m,i)=>{data.set(m,i*16);const c=point(m,0,0,g.mesh.bounds[5]),d=point(m,0,0,g.mesh.bounds[2]);highest=Math.max(highest,c[2],d[2]);lowest=Math.min(lowest,c[2],d[2]);});
   gl.bindBuffer(gl.ARRAY_BUFFER,gpu.instances);gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
   gpu.count=g.list.length;
   this.groups.push(gpu);
   gpu.fps=g.fps;gpu.matrices=g.list;
  }
  this.heightRange=[lowest,highest];
  this.buildMarks();
  this.shadowsStale=true;
 }
 // Faces of the board, with what sits on them.
 paintBoard(){
  const {minX,minY,maxX,maxY}=this.box,width=maxX-minX,height=maxY-minY,scale=Math.min(4096/Math.max(width,height),40),gl=this.gl;
  const make=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c.getContext('2d',{willReadFrequently:false});};
  const w=Math.ceil(width*scale),h=Math.ceil(height*scale),albedo=make(w,h),surface=make(w,h);
  const options={mask:maskColors[this.mask]||maskColors.Verde,finish:finishes[this.finish]||finishes.ENIG,populated:this.populated};
  for(const t of [this.topAlbedo,this.topSurface,this.bottomAlbedo,this.bottomSurface,this.topOcclusion,this.bottomOcclusion])if(t)gl.deleteTexture(t);
  paintFace(albedo,surface,this.board,'top',this.box,scale,options);
  this.topAlbedo=this.texture(albedo.canvas);this.topSurface=this.texture(surface.canvas);
  paintFace(albedo,surface,this.board,'bottom',this.box,scale,options);
  this.bottomAlbedo=this.texture(albedo.canvas);this.bottomSurface=this.texture(surface.canvas);
  this.texel=[1/w,1/h];
  this.paintOcclusion();
  this.draw();
 }
 // Soft contact shade under every part: what a shadow map cannot do.
 paintOcclusion(){
  const {minX,minY,maxX,maxY}=this.box,width=maxX-minX,height=maxY-minY,k=Math.min(1024/Math.max(width,height),12),gl=this.gl;
  const canvas=document.createElement('canvas');canvas.width=Math.ceil(width*k);canvas.height=Math.ceil(height*k);
  const ctx=canvas.getContext('2d');
  const face=side=>{
   ctx.setTransform(1,0,0,1,0,0);ctx.filter='none';ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.filter=`blur(${Math.max(1.5,k*.45)}px)`;
   ctx.fillStyle='rgba(0,0,0,.62)';
   for(const group of this.groups||[]){
    const b=group.bounds,reach=[[b[0],b[1]],[b[3],b[1]],[b[3],b[4]],[b[0],b[4]]];
    group.matrices.forEach((m,i)=>{
     const fp=group.fps[i],back=fp.layer==='B.Cu';
     if((side==='top')===back)return;
     // Only what rests near the board shades it.
     const low=side==='top'?point(m,0,0,b[2])[2]:-point(m,0,0,b[2])[2]-this.thickness;
     if(low>4)return;
     ctx.beginPath();
     reach.forEach(([x,y],j)=>{
      const p=point(m,x,y,0),u=(side==='top'?p[0]-minX:maxX-p[0])*k,v=(-p[1]-minY)*k;
      if(j)ctx.lineTo(u,v);else ctx.moveTo(u,v);
     });
     ctx.closePath();ctx.fill();
    });
   }
   ctx.filter='none';
   return this.texture(canvas,{filter:false});
  };
  this.topOcclusion=face('top');this.bottomOcclusion=face('bottom');
  void gl;
 }
 // Printed text on parts: one atlas, one quad per marking.
 buildMarks(){
  const gl=this.gl,cellW=256,cellH=64,columns=8,rows=32,canvas=document.createElement('canvas');
  canvas.width=cellW*columns;canvas.height=cellH*rows;
  const ctx=canvas.getContext('2d'),cells=new Map(),vertices=[];
  const cell=(text,color)=>{
   const key=color+'|'+text;
   if(cells.has(key))return cells.get(key);
   if(cells.size>=columns*rows)return null;
   const i=cells.size,x=(i%columns)*cellW,y=Math.floor(i/columns)*cellH;
   ctx.save();ctx.beginPath();ctx.rect(x,y,cellW,cellH);ctx.clip();
   ctx.fillStyle=color;ctx.textAlign='center';ctx.textBaseline='middle';
   let size=46;
   ctx.font=`600 ${size}px Arial,sans-serif`;
   const m=ctx.measureText(text).width;
   if(m>cellW-12){size=Math.max(14,size*(cellW-12)/m);ctx.font=`600 ${size}px Arial,sans-serif`;}
   ctx.fillText(text,x+cellW/2,y+cellH/2+2);
   ctx.restore();
   const out={u0:x/canvas.width,v0:y/canvas.height,u1:(x+cellW)/canvas.width,v1:(y+cellH)/canvas.height,aspect:Math.min(cellW-12,ctx.measureText(text).width+4)/cellH};
   cells.set(key,out);
   return out;
  };
  for(const {mark,matrix,fp}of this.markList){
   const text=mark.text==='code'?chipCode(fp.value):String(fp.value||'').slice(0,18);
   if(!text||text==='~')continue;
   const c=cell(text,mark.color||'#b9bcc0');
   if(!c)continue;
   if(mark.wrap){this.wrapMark(vertices,mark,matrix,c);continue;}
   const turn=(mark.turn||0)*Math.PI/180,co=Math.cos(turn),si=Math.sin(turn);
   // Keeps the width of the text in proportion: the cell is wider than most strings.
   const w=mark.w,h=Math.min(mark.h,w/4),front=mark.face==='front';
   const corner=(a,b)=>{
    const x=(a*w/2)*co-(b*h/2)*si,y=(a*w/2)*si+(b*h/2)*co;
    return front?point(matrix,mark.x+x,mark.y-.012,mark.z+y):point(matrix,mark.x+x,mark.y+y,mark.z+.012);
   };
   const n=front?direction(matrix,0,-1,0):direction(matrix,0,0,1);
   const quad=[[corner(-1,-1),c.u0,c.v1],[corner(1,-1),c.u1,c.v1],[corner(1,1),c.u1,c.v0],[corner(-1,1),c.u0,c.v0]];
   for(const i of [0,1,2,0,2,3]){const [p,u,v]=quad[i];vertices.push(p[0],p[1],p[2],n[0],n[1],n[2],u,v);}
  }
  if(this.marks)gl.deleteVertexArray(this.marks.vao);
  this.marks=vertices.length?this.flat(vertices):null;
  if(this.atlas)gl.deleteTexture(this.atlas);
  this.atlas=vertices.length?this.texture(canvas):null;
 }
 // Text printed around a can.
 wrapMark(vertices,mark,matrix,c){
  const {r,z0,z1,side}=mark.wrap,steps=12,arc=Math.min(1.6,(z1-z0)*.34/r+.5),height=Math.min(z1-z0,arc*r/3.4),zm=(z0+z1)/2;
  const at=(t,z)=>{const a=side+arc*(t-.5);return {p:point(matrix,mark.x+Math.cos(a)*r,mark.y+Math.sin(a)*r,z),n:direction(matrix,Math.cos(a),Math.sin(a),0)};};
  for(let i=0;i<steps;i++){
   const t0=i/steps,t1=(i+1)/steps,u=t=>c.u0+(c.u1-c.u0)*t;
   const a=at(t0,zm-height/2),b=at(t1,zm-height/2),d=at(t1,zm+height/2),e=at(t0,zm+height/2);
   const push=(q,uu,v)=>vertices.push(q.p[0],q.p[1],q.p[2],q.n[0],q.n[1],q.n[2],uu,v);
   push(a,u(t0),c.v1);push(b,u(t1),c.v1);push(d,u(t1),c.v0);push(a,u(t0),c.v1);push(d,u(t1),c.v0);push(e,u(t0),c.v0);
  }
 }
 // KiCad's models, when this machine has them.
 async loadFiles(){
  if(!this.source||!this.useFiles)return;
  const wanted=new Set();
  for(const fp of this.board.footprints)for(const e of modelEntries(fp))if(!this.fileMeshes.has(e.file))wanted.add(e.file);
  if(!wanted.size)return;
  const run=this.loadRun=(this.loadRun||0)+1;
  this.status(`Cargando ${wanted.size} modelos 3D…`);
  try{
   const loaded=await this.source.load([...wanted]);
   if(run!==this.loadRun)return;
   for(const [file,mesh]of loaded)this.fileMeshes.set(file,mesh);
   this.status('');
   if(loaded.size){this.place();this.paintBoard();}
  }catch(error){this.status('');this.notify('Modelos 3D: '+error.message);}
 }
 resize(){
  if(!this.gl)return;
  const box=this.host.getBoundingClientRect(),dpr=window.devicePixelRatio||1,w=Math.max(1,Math.round(box.width*dpr)),h=Math.max(1,Math.round(box.height*dpr));
  if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;if(this.framed)this.frame();}
  this.draw();
 }
 start(){this.draw();}
 stop(){}
 lightMatrix(key){
  const c=this.center,r=this.radius*1.25+Math.max(...(this.heightRange||[0,10]).map(Math.abs)),distance=r*2.2;
  const eye=[c[0]+key[0]*distance,c[1]+key[1]*distance,c[2]+key[2]*distance];
  const view=lookAt(eye,c,[0,1,0]),projection=ortho(r,.1,distance*2.4);
  const out=new Float32Array(16);
  for(let col=0;col<4;col++)for(let row=0;row<4;row++){let s=0;for(let k=0;k<4;k++)s+=projection[k*4+row]*view[col*4+k];out[col*4+row]=s;}
  return out;
 }
 renderShadows(key){
  const gl=this.gl,p=this.shadowProgram;
  this.light=this.lightMatrix(key);
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.shadowBuffer);
  gl.viewport(0,0,this.shadowSize,this.shadowSize);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.useProgram(p.program);
  gl.uniformMatrix4fv(p.u.uLight,false,this.light);
  gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1.5,3);
  if(this.parts)for(const g of this.groups){gl.bindVertexArray(g.vao);gl.drawElementsInstanced(gl.TRIANGLES,g.solid,gl.UNSIGNED_INT,0,g.count);}
  gl.disable(gl.POLYGON_OFFSET_FILL);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  this.shadowKey=key[2];this.shadowsStale=false;
 }
 draw(){
  const gl=this.gl;
  if(!gl)return;
  if(!this.ready){gl.viewport(0,0,this.canvas.width,this.canvas.height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);return;}
  const {yaw,pitch}=this.angle,d=this.distance,t=this.target;
  const eye=[t[0]+d*Math.cos(pitch)*Math.sin(yaw),t[1]-d*Math.cos(pitch)*Math.cos(yaw),t[2]+d*Math.sin(pitch)];
  const below=eye[2]<-this.thickness/2,key=norm([.46,-.5,below?-.74:.74]);
  if(this.shadowsStale||this.shadowKey!==key[2])this.renderShadows(key);
  gl.viewport(0,0,this.canvas.width,this.canvas.height);
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  // Studio backdrop.
  gl.depthMask(false);gl.disable(gl.DEPTH_TEST);
  gl.useProgram(this.backProgram.program);gl.bindVertexArray(this.emptyVao);gl.drawArrays(gl.TRIANGLES,0,3);
  gl.depthMask(true);gl.enable(gl.DEPTH_TEST);
  const up=Math.abs(pitch)>1.5?[Math.sin(yaw)*-Math.sign(pitch)*-1,Math.cos(yaw)*Math.sign(pitch),0]:[0,0,1];
  const view=lookAt(eye,t,up),projection=perspective(.6,this.canvas.width/this.canvas.height,Math.max(.1,d/40),d*5+500);
  const common=p=>{
   gl.useProgram(p.program);
   const u=p.u;
   gl.uniformMatrix4fv(u.uView,false,view);gl.uniformMatrix4fv(u.uProjection,false,projection);gl.uniform3fv(u.uEye,eye);gl.uniform3fv(u.uKey,key);
   gl.uniformMatrix4fv(u.uLight,false,this.light);gl.uniform1f(u.uShadowTexel,1/this.shadowSize);gl.uniform1f(u.uShadows,this.shadows?1:0);
   gl.activeTexture(gl.TEXTURE7);gl.bindTexture(gl.TEXTURE_2D,this.shadowMap);gl.uniform1i(u.uShadow,7);
  };
  // Board faces.
  const b=this.boardProgram;
  common(b);
  gl.uniform2fv(b.u.uTexel,this.texel);gl.uniform1f(b.u.uRelief,1.3);
  gl.uniform1i(b.u.uAlbedo,0);gl.uniform1i(b.u.uSurface,1);gl.uniform1i(b.u.uOcclusion,2);
  const faceOf=(mesh,albedo,surface,occlusion)=>{
   gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,albedo);
   gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,surface);
   gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,occlusion);
   gl.bindVertexArray(mesh.vao);gl.drawArrays(gl.TRIANGLES,0,mesh.count);
  };
  faceOf(this.top,this.topAlbedo,this.topSurface,this.topOcclusion);
  faceOf(this.bottom,this.bottomAlbedo,this.bottomSurface,this.bottomOcclusion);
  // Parts.
  const p=this.partProgram;
  common(p);
  gl.bindVertexArray(this.walls.vao);gl.drawElementsInstanced(gl.TRIANGLES,this.walls.solid,gl.UNSIGNED_INT,0,1);
  if(this.parts){
   for(const g of this.groups){gl.bindVertexArray(g.vao);gl.drawElementsInstanced(gl.TRIANGLES,g.solid,gl.UNSIGNED_INT,0,g.count);}
   if(this.marks){
    const m=this.markProgram;
    common(m);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.atlas);gl.uniform1i(m.u.uAtlas,0);
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
    gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(-1,-2);
    gl.bindVertexArray(this.marks.vao);gl.drawArrays(gl.TRIANGLES,0,this.marks.count);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.depthMask(true);gl.disable(gl.BLEND);
   }
   // Clear lenses last, over everything behind them.
   gl.useProgram(p.program);
   gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
   for(const g of this.groups)if(g.clear){gl.bindVertexArray(g.vao);gl.drawElementsInstanced(gl.TRIANGLES,g.clear,gl.UNSIGNED_INT,g.solid*4,g.count);}
   gl.depthMask(true);gl.disable(gl.BLEND);
  }
  gl.bindVertexArray(null);
 }
 // A picture of what is on screen, at any size, for documents.
 async capture(width=3840){
  const old=[this.canvas.width,this.canvas.height],ratio=old[1]/old[0];
  this.canvas.width=width;this.canvas.height=Math.round(width*ratio);
  this.draw();
  const blob=await new Promise(r=>this.canvas.toBlob(r,'image/png'));
  this.canvas.width=old[0];this.canvas.height=old[1];
  this.draw();
  return blob;
 }
}
void MATERIALS;
