// 3D view with plain WebGL2. Each face of the board is one quad carrying a texture
// drawn from the same geometry as the 2D editor; outline and holes are cut by alpha,
// so nothing has to be triangulated. Bodies come from package dimensions.
import {padRings,holeShape,trackPoints,graphicPoints,onLayer,isThrough} from './geometry.mjs';
import {zoneFills,rotatePoint} from './model.mjs';
import {fpTextStrokes,boardTextStrokes} from './render.mjs';
import {boardOutline} from './drc.mjs';
import {footprintBody} from './footprints.mjs';
import {find,numberOf} from './sexpr.mjs';

const VERTEX=`#version 300 es
in vec3 aPosition;in vec3 aNormal;in vec4 aColor;in vec2 aUv;
uniform mat4 uView;uniform mat4 uProjection;
out vec3 vNormal;out vec4 vColor;out vec2 vUv;out vec3 vWorld;
void main(){vNormal=aNormal;vColor=aColor;vUv=aUv;vWorld=aPosition;gl_Position=uProjection*uView*vec4(aPosition,1.0);}`;
const FRAGMENT=`#version 300 es
precision highp float;
in vec3 vNormal;in vec4 vColor;in vec2 vUv;in vec3 vWorld;
uniform sampler2D uTexture;uniform bool uTextured;uniform vec3 uEye;
out vec4 color;
void main(){
 vec4 base=vColor;
 if(uTextured){base=texture(uTexture,vUv);if(base.a<0.5)discard;}
 vec3 n=normalize(vNormal),eye=normalize(uEye-vWorld);
 if(dot(n,eye)<0.0)n=-n;
 vec3 l1=normalize(vec3(.4,.5,.9)),l2=normalize(vec3(-.6,-.3,.5));
 float diffuse=max(dot(n,l1),0.0)*.72+max(dot(n,l2),0.0)*.28;
 float spec=pow(max(dot(n,normalize(l1+eye)),0.0),48.0)*.22;
 color=vec4(base.rgb*(.34+diffuse*.82)+spec,1.0);
}`;
const hex=(c,a=1)=>{const v=parseInt(c.slice(1),16);return [(v>>16&255)/255,(v>>8&255)/255,(v&255)/255,a];};
const palette={black:hex('#17181a'),body:hex('#20242a'),ceramic:hex('#b9a26f'),tin:hex('#c7ccd1'),blue:hex('#2c5fa8'),green:hex('#1d7a3f'),red:hex('#b3242b'),can:hex('#c9ccd0'),beige:hex('#c98f5c'),gold:hex('#d9b64c'),white:hex('#e7e7e2'),brown:hex('#6f4a2f'),pin:hex('#dcdcdc'),hole:hex('#b9a26f')};

class Mesh{
 constructor(){this.data=[];}
 vertex(p,n,c){this.data.push(p[0],p[1],p[2],n[0],n[1],n[2],c[0],c[1],c[2],c[3],0,0);}
 quad(a,b,c,d,n,color){this.vertex(a,n,color);this.vertex(b,n,color);this.vertex(c,n,color);this.vertex(a,n,color);this.vertex(c,n,color);this.vertex(d,n,color);}
 tri(a,b,c,n,color){this.vertex(a,n,color);this.vertex(b,n,color);this.vertex(c,n,color);}
}
// A part is drawn in its own frame, then placed: map() does rotation and side.
function partMapper(fp,top,thickness){
 const back=fp.layer==='B.Cu';
 return (x,y,z)=>{
  const r=rotatePoint(x,y,fp.rot),wx=fp.x+r.x,wy=fp.y+r.y;
  return [wx,-wy,back?-thickness-z:z];
 };
}
function box(mesh,map,cx,cy,z0,w,l,h,color){
 const x0=cx-w/2,x1=cx+w/2,y0=cy-l/2,y1=cy+l/2,z1=z0+h;
 const v=(x,y,z)=>map(x,y,z),normal=(a,b,c)=>{const u=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],t=[c[0]-a[0],c[1]-a[1],c[2]-a[2]],n=[u[1]*t[2]-u[2]*t[1],u[2]*t[0]-u[0]*t[2],u[0]*t[1]-u[1]*t[0]],m=Math.hypot(...n)||1;return n.map(q=>q/m);};
 const face=(a,b,c,d)=>mesh.quad(a,b,c,d,normal(a,b,c),color);
 const p=[v(x0,y0,z0),v(x1,y0,z0),v(x1,y1,z0),v(x0,y1,z0),v(x0,y0,z1),v(x1,y0,z1),v(x1,y1,z1),v(x0,y1,z1)];
 face(p[4],p[5],p[6],p[7]);face(p[0],p[1],p[5],p[4]);face(p[1],p[2],p[6],p[5]);face(p[2],p[3],p[7],p[6]);face(p[3],p[0],p[4],p[7]);
}
function cylinder(mesh,map,cx,cy,z0,r,h,color,{sides=20,cap=true,axis='z',length=h}={}){
 const ring=[];
 for(let i=0;i<=sides;i++){const t=2*Math.PI*i/sides;ring.push([Math.cos(t),Math.sin(t)]);}
 const at=(c,s,z)=>axis==='x'?map(cx+z,cy+c*r,z0+r+s*r):map(cx+c*r,cy+s*r,z0+z);
 const normalOf=(a,b,c)=>{const u=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],t=[c[0]-a[0],c[1]-a[1],c[2]-a[2]],n=[u[1]*t[2]-u[2]*t[1],u[2]*t[0]-u[0]*t[2],u[0]*t[1]-u[1]*t[0]],m=Math.hypot(...n)||1;return n.map(q=>q/m);};
 const start=axis==='x'?-length/2:0,end=axis==='x'?length/2:h;
 for(let i=0;i<sides;i++){
  const [c0,s0]=ring[i],[c1,s1]=ring[i+1],a=at(c0,s0,start),b=at(c1,s1,start),c=at(c1,s1,end),d=at(c0,s0,end);
  mesh.quad(a,b,c,d,normalOf(a,b,c),color);
  if(cap){const center=axis==='x'?map(cx+end,cy,z0+r):map(cx,cy,z0+end);mesh.tri(d,c,center,normalOf(d,c,center),color);}
 }
}
function genericBody(fp){
 // Imported part: size from its courtyard, height guessed from the kind of library.
 const lib=fp.lib.toLowerCase();
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 for(const g of fp.graphics)if(g.layer.endsWith('.Fab')||g.layer.endsWith('.CrtYd'))for(const p of [g.a,g.b,g.c,...(g.pts||[])].filter(Boolean)){x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);y0=Math.min(y0,p.y);y1=Math.max(y1,p.y);}
 if(!Number.isFinite(x0)){for(const p of fp.pads){x0=Math.min(x0,p.x-p.w/2);x1=Math.max(x1,p.x+p.w/2);y0=Math.min(y0,p.y-p.h/2);y1=Math.max(y1,p.y+p.h/2);}}
 if(!Number.isFinite(x0))return null;
 const l=(x1-x0)*.86,w=(y1-y0)*.86,cx=(x0+x1)/2,cy=(y0+y1)/2;
 if(/resistor|r_\d/.test(lib))return {kind:'chip',l,w,h:.45,cx,cy};
 if(/capacitor|c_\d/.test(lib))return {kind:'cap',l,w,h:Math.min(l,w)*.8,cx,cy};
 if(/led/.test(lib))return {kind:'led',l,w,h:.7,cx,cy};
 if(/connector|terminal/.test(lib))return {kind:'box',l,w,h:Math.min(8,Math.max(l,w)*.5+2),cx,cy,color:'black'};
 const through=fp.pads.some(isThrough);
 return {kind:'ic',l,w,h:through?3.2:1.4,cx,cy};
}
function buildPart(mesh,fp,thickness){
 if(fp.attrs.includes('exclude_from_pos_files')&&!fp.pads.some(p=>p.type==='thru_hole'))return;
 const body=footprintBody(fp.lib)||genericBody(fp);
 if(!body)return;
 const map=partMapper(fp,true,thickness),b={cx:0,cy:0,...body};
 const ic=(color,lead=true)=>{
  box(mesh,map,b.cx,b.cy,lead?.1:0,b.l,b.w,b.h-(lead?.1:0),color);
  if(lead)for(const pad of fp.pads)if(pad.type==='smd'&&pad.layers.length>1){const w=Math.min(pad.w,pad.h)*.7;box(mesh,map,pad.x,pad.y,0,pad.w>pad.h?pad.w*.9:w,pad.h>pad.w?pad.h*.9:w,.14,palette.pin);}
 };
 switch(b.kind){
  case 'chip':{const e=Math.min(.4,b.l*.22);box(mesh,map,b.cx,b.cy,0,b.l-2*e,b.w,b.h,palette.black);box(mesh,map,b.cx-b.l/2+e/2,b.cy,0,e,b.w,b.h,palette.tin);box(mesh,map,b.cx+b.l/2-e/2,b.cy,0,e,b.w,b.h,palette.tin);break;}
  case 'cap':{const e=Math.min(.45,b.l*.24);box(mesh,map,b.cx,b.cy,0,b.l-2*e,b.w,b.h,palette.ceramic);box(mesh,map,b.cx-b.l/2+e/2,b.cy,0,e,b.w,b.h,palette.tin);box(mesh,map,b.cx+b.l/2-e/2,b.cy,0,e,b.w,b.h,palette.tin);break;}
  case 'diode':box(mesh,map,b.cx,b.cy,0,b.l,b.w,b.h,palette.black);box(mesh,map,b.cx-b.l*.32,b.cy,b.h,b.l*.1,b.w*.9,.02,palette.white);break;
  case 'led':
   if(b.round){cylinder(mesh,map,b.cx,b.cy,0,b.d/2,b.h,palette.red);break;}
   box(mesh,map,b.cx,b.cy,0,b.l,b.w,b.h*.5,palette.white);box(mesh,map,b.cx,b.cy,b.h*.5,b.l*.72,b.w*.82,b.h*.5,palette.gold);break;
  case 'ic':ic(palette.body);break;
  case 'dip':box(mesh,map,b.cx,b.cy,.5,b.l,b.w,b.h-.5,palette.body);for(const pad of fp.pads)box(mesh,map,pad.x,pad.y,-.1,.5,.3,.7,palette.pin);break;
  case 'power':box(mesh,map,b.cx,b.cy,1,b.l,b.w,b.h*.55,palette.body);box(mesh,map,b.cx,b.cy+b.w*.32,1,b.l,b.w*.16,b.h,palette.tin);for(const pad of fp.pads)box(mesh,map,pad.x,pad.y,0,.8,.5,1.2,palette.pin);break;
  case 'to92':cylinder(mesh,map,b.cx,0,1.5,2.3,4.2,palette.body);for(const pad of fp.pads)box(mesh,map,pad.x,pad.y,0,.45,.4,1.6,palette.pin);break;
  case 'can':cylinder(mesh,map,b.cx,b.cy||0,0,b.d/2,b.h,palette[b.color]||palette.can);break;
  case 'axial':cylinder(mesh,map,b.cx,0,.3,b.d/2,b.l,palette.beige,{axis:'x',length:b.l});for(const pad of fp.pads)box(mesh,map,pad.x,pad.y,.1,.5,.5,.3+b.d/2,palette.pin);box(mesh,map,b.cx,0,.3+b.d/2-.25,fp.pads.length>1?Math.abs(fp.pads[1].x-fp.pads[0].x):0,.4,.4,palette.pin);break;
  case 'diodeAxial':cylinder(mesh,map,b.cx,0,.3,b.d/2,b.l,palette.black,{axis:'x',length:b.l});for(const pad of fp.pads)box(mesh,map,pad.x,pad.y,.1,.5,.5,.3+b.d/2,palette.pin);box(mesh,map,b.cx,0,.3+b.d/2-.25,fp.pads.length>1?Math.abs(fp.pads[1].x-fp.pads[0].x):0,.4,.4,palette.pin);break;
  case 'disc':box(mesh,map,b.cx,b.cy,.8,b.l,b.t,b.h,palette.beige);for(const pad of fp.pads)box(mesh,map,pad.x,pad.y,0,.5,.5,1,palette.pin);break;
  case 'crystal':box(mesh,map,b.cx,b.cy,0,b.l,b.w,b.h,palette.can);break;
  case 'header':{for(const pad of fp.pads){box(mesh,map,pad.x,pad.y,0,2.5,2.5,2.5,palette.black);box(mesh,map,pad.x,pad.y,0,.64,.64,8.5,palette.gold);}break;}
  case 'box':box(mesh,map,b.cx,b.cy,0,b.l,b.w,b.h,palette[b.color]||palette.body);break;
  case 'module':box(mesh,map,b.cx,b.cy,8,b.l,b.w,1.6,palette.blue);for(const pad of fp.pads){box(mesh,map,pad.x,pad.y,0,2.5,2.5,8,palette.black);}break;
  default:box(mesh,map,b.cx,b.cy,0,b.l||2,b.w||2,b.h||1,palette.body);
 }
}

const maskColors={Verde:'#0d5a36',Azul:'#123f7a',Rojo:'#7c1a1f',Negro:'#14171a',Blanco:'#d9dcd8',Púrpura:'#3d1e6d'};
function paintFace(ctx,board,side,box,scale,mask){
 const layer=side==='top'?'F':'B',cu=side==='top'?'F.Cu':'B.Cu',mx=side==='top'?1:-1;
 const w=ctx.canvas.width,h=ctx.canvas.height;
 ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
 if(side==='top')ctx.setTransform(scale,0,0,scale,-box.minX*scale,-box.minY*scale);
 else ctx.setTransform(-scale,0,0,scale,box.maxX*scale,-box.minY*scale);
 void mx;
 const ring=(pts)=>{ctx.moveTo(pts[0].x,pts[0].y);for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x,pts[i].y);ctx.closePath();};
 const outline=boardOutline(board);
 ctx.beginPath();
 for(const loop of outline.loops)ring(loop);
 ctx.fillStyle=mask;ctx.fill('evenodd');
 ctx.save();ctx.beginPath();for(const loop of outline.loops)ring(loop);ctx.clip('evenodd');
 // Copper shows through the mask as a slightly lighter shade.
 const veil=lift(mask);
 ctx.fillStyle=veil;ctx.strokeStyle=veil;ctx.lineCap='round';ctx.lineJoin='round';
 for(const z of board.zones)for(const f of zoneFills(z))if(f.layer===cu&&f.points.length>2){ctx.beginPath();ring(f.points);ctx.fill();}
 for(const t of board.tracks){
  if(t.kind==='via'){ctx.beginPath();ctx.arc(t.x,t.y,t.size/2,0,7);ctx.fill();continue;}
  if(t.layer!==cu)continue;
  ctx.lineWidth=t.width;ctx.beginPath();const pts=trackPoints(t);ctx.moveTo(pts[0].x,pts[0].y);for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x,pts[i].y);ctx.stroke();
 }
 // Openings in the mask.
 ctx.fillStyle='#d8b753';
 for(const fp of board.footprints)for(const pad of fp.pads){
  if(!onLayer(pad.layers,layer+'.Mask'))continue;
  ctx.beginPath();for(const r of padRings(pad))ring(r);ctx.fill();
 }
 // Silkscreen.
 const silk=mask==='#d9dcd8'?'#1a1c1e':'#f1f1ec';
 ctx.strokeStyle=silk;ctx.fillStyle=silk;
 const name=layer+'.SilkS';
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
 ctx.restore();
 // Holes go right through: the alpha cut does it.
 ctx.globalCompositeOperation='destination-out';
 ctx.fillStyle='#000';
 for(const fp of board.footprints)for(const pad of fp.pads){
  const shape=holeShape(pad);
  if(!shape)continue;
  ctx.lineCap='round';ctx.lineWidth=shape.r*2;ctx.beginPath();ctx.moveTo(shape.pts[0].x,shape.pts[0].y);ctx.lineTo(shape.pts.at(-1).x+.0001,shape.pts.at(-1).y);ctx.stroke();
 }
 for(const t of board.tracks)if(t.kind==='via'){ctx.beginPath();ctx.arc(t.x,t.y,t.drill/2,0,7);ctx.fill();}
 ctx.globalCompositeOperation='source-over';
}
const lift=c=>{const v=parseInt(c.slice(1),16),m=k=>Math.min(255,Math.round(((v>>k)&255)*1.28+10));return `rgb(${m(16)},${m(8)},${m(0)})`;};

const multiply=(a,b)=>{const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++){let s=0;for(let k=0;k<4;k++)s+=a[k*4+r]*b[c*4+k];o[c*4+r]=s;}return o;};
function lookAt(eye,target,up){
 const z=norm(sub(eye,target)),x=norm(cross(up,z)),y=cross(z,x);
 return new Float32Array([x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1]);
}
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],norm=a=>{const m=Math.hypot(...a)||1;return a.map(v=>v/m);};
function perspective(fov,aspect,near,far){const f=1/Math.tan(fov/2),nf=1/(near-far);return new Float32Array([f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*nf,-1,0,0,2*far*near*nf,0]);}

export class Board3D{
 constructor(host,{notify=()=>{}}={}){
  this.host=host;this.notify=notify;this.angle={yaw:-.5,pitch:.85};this.distance=120;this.target=[0,0,0];this.mask='Verde';this.parts=true;
  host.innerHTML=`<canvas aria-label="Vista 3D de la placa"></canvas><div class="pcb-3d-bar"><button type="button" data-view="top">Superior</button><button type="button" data-view="bottom">Inferior</button><button type="button" data-view="iso">Isométrica</button><i></i><label><input type="checkbox" data-parts checked> Componentes</label><label>Máscara <select data-mask>${Object.keys(maskColors).map(k=>`<option>${k}</option>`).join('')}</select></label></div>`;
  this.canvas=host.querySelector('canvas');
  const gl=this.canvas.getContext('webgl2',{antialias:true,preserveDrawingBuffer:true});
  if(!gl){notify('La vista 3D necesita WebGL2.');return;}
  this.gl=gl;this.setup();
  let drag=null;
  this.canvas.addEventListener('pointerdown',e=>{this.canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,pan:e.button!==0||e.shiftKey};});
  this.canvas.addEventListener('pointermove',e=>{
   if(!drag)return;
   const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;
   if(drag.pan){const k=this.distance/900,right=[Math.cos(this.angle.yaw),Math.sin(this.angle.yaw),0],up=[-Math.sin(this.angle.yaw),Math.cos(this.angle.yaw),0];this.target=[this.target[0]-(right[0]*dx-up[0]*dy)*k,this.target[1]-(right[1]*dx-up[1]*dy)*k,this.target[2]];}
   else{this.angle.yaw-=dx*.008;this.angle.pitch=Math.max(-1.55,Math.min(1.55,this.angle.pitch+dy*.008));}
   this.draw();
  });
  this.canvas.addEventListener('pointerup',()=>{drag=null;});
  this.canvas.addEventListener('contextmenu',e=>e.preventDefault());
  this.canvas.addEventListener('wheel',e=>{e.preventDefault();this.distance=Math.max(5,Math.min(2000,this.distance*Math.exp(e.deltaY*.0012)));this.draw();},{passive:false});
  host.querySelector('.pcb-3d-bar').addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(b)this.preset(b.dataset.view);});
  host.querySelector('.pcb-3d-bar').addEventListener('change',e=>{
   if(e.target.matches('[data-parts]')){this.parts=e.target.checked;this.draw();}
   if(e.target.matches('[data-mask]')){this.mask=e.target.value;if(this.board)this.setBoard(this.board,{keepCamera:true});}
  });
 }
 preset(name){
  if(name==='top'){this.angle={yaw:0,pitch:1.55};}
  if(name==='bottom'){this.angle={yaw:0,pitch:-1.55};}
  if(name==='iso'){this.angle={yaw:-.5,pitch:.85};}
  this.draw();
 }
 setup(){
  const gl=this.gl;
  const compile=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
  const program=gl.createProgram();
  gl.attachShader(program,compile(gl.VERTEX_SHADER,VERTEX));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,FRAGMENT));gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  this.program=program;
  this.u={view:gl.getUniformLocation(program,'uView'),projection:gl.getUniformLocation(program,'uProjection'),texture:gl.getUniformLocation(program,'uTexture'),textured:gl.getUniformLocation(program,'uTextured'),eye:gl.getUniformLocation(program,'uEye')};
  gl.enable(gl.DEPTH_TEST);gl.clearColor(.085,.105,.125,1);
 }
 upload(data){
  const gl=this.gl,vao=gl.createVertexArray(),buffer=gl.createBuffer(),stride=48;
  gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);
  const attr=(name,size,offset)=>{const at=gl.getAttribLocation(this.program,name);if(at<0)return;gl.enableVertexAttribArray(at);gl.vertexAttribPointer(at,size,gl.FLOAT,false,stride,offset);};
  attr('aPosition',3,0);attr('aNormal',3,12);attr('aColor',4,24);attr('aUv',2,40);
  return {vao,count:data.length/12,buffer};
 }
 texture(canvas){
  const gl=this.gl,t=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,t);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
  gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  const anisotropy=gl.getExtension('EXT_texture_filter_anisotropic');
  if(anisotropy)gl.texParameterf(gl.TEXTURE_2D,anisotropy.TEXTURE_MAX_ANISOTROPY_EXT,8);
  return t;
 }
 setBoard(board,{keepCamera=false}={}){
  if(!this.gl)return;
  this.board=board;
  const gl=this.gl,outline=boardOutline(board);
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const loop of outline.loops)for(const p of loop){if(p.x<minX)minX=p.x;if(p.y<minY)minY=p.y;if(p.x>maxX)maxX=p.x;if(p.y>maxY)maxY=p.y;}
  if(!Number.isFinite(minX)){this.notify('La placa necesita un contorno cerrado para la vista 3D.');this.ready=false;return;}
  const general=board.head.find(h=>h[0]==='general'),thickness=general?numberOf(general,'thickness',1,1.6):1.6;
  void find;
  const box={minX,minY,maxX,maxY},width=maxX-minX,height=maxY-minY,scale=Math.min(4096/Math.max(width,height),40);
  const canvas=document.createElement('canvas');canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);
  const ctx=canvas.getContext('2d');
  const color=maskColors[this.mask]||maskColors.Verde;
  paintFace(ctx,board,'top',box,scale,color);this.topTexture=this.texture(canvas);
  paintFace(ctx,board,'bottom',box,scale,color);this.bottomTexture=this.texture(canvas);
  const face=(z,flip)=>{
   const out=[],n=[0,0,flip?-1:1],c=[1,1,1,1];
   const v=(x,y,u,w)=>out.push(x,-y,z,...n,...c,u,w);
   const u0=flip?1:0,u1=flip?0:1;
   v(minX,minY,u0,0);v(maxX,minY,u1,0);v(maxX,maxY,u1,1);v(minX,minY,u0,0);v(maxX,maxY,u1,1);v(minX,maxY,u0,1);
   return out;
  };
  this.top=this.upload(face(0,false));this.bottom=this.upload(face(-thickness,true));
  // Edges of the board and walls of the holes.
  const walls=new Mesh(),fr4=hex('#b8a878'),metal=hex('#c9a94f');
  for(const loop of outline.loops)for(let i=0;i<loop.length;i++){
   const a=loop[i],b=loop[(i+1)%loop.length],dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy)||1,n=[dy/l,dx/l,0];
   walls.quad([a.x,-a.y,0],[b.x,-b.y,0],[b.x,-b.y,-thickness],[a.x,-a.y,-thickness],n,fr4);
  }
  const hole=(x,y,r,color)=>{
   const sides=r>.5?16:8;
   for(let i=0;i<sides;i++){
    const t0=2*Math.PI*i/sides,t1=2*Math.PI*(i+1)/sides,c0=Math.cos(t0)*r,s0=Math.sin(t0)*r,c1=Math.cos(t1)*r,s1=Math.sin(t1)*r;
    walls.quad([x+c0,-y+s0,0],[x+c1,-y+s1,0],[x+c1,-y+s1,-thickness],[x+c0,-y+s0,-thickness],[-Math.cos(t0),-Math.sin(t0),0],color);
   }
  };
  let budget=6000;
  for(const fp of board.footprints)for(const pad of fp.pads){const s=holeShape(pad);if(s&&budget-->0)hole(s.pts[0].x,s.pts[0].y,s.r,pad.type==='thru_hole'?metal:fr4);}
  for(const t of board.tracks)if(t.kind==='via'&&budget-->0)hole(t.x,t.y,t.drill/2,metal);
  this.walls=this.upload(walls.data);
  const parts=new Mesh();
  for(const fp of board.footprints)buildPart(parts,fp,thickness);
  this.partsMesh=this.upload(parts.data);
  if(!keepCamera){this.target=[(minX+maxX)/2,-(minY+maxY)/2,0];this.distance=Math.max(width,height)*1.7;}
  this.ready=true;
  void gl;
  this.draw();
 }
 resize(){
  if(!this.gl)return;
  const box=this.host.getBoundingClientRect(),dpr=window.devicePixelRatio||1,w=Math.max(1,Math.round(box.width*dpr)),h=Math.max(1,Math.round(box.height*dpr));
  if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;}
  this.draw();
 }
 start(){this.draw();}
 stop(){}
 draw(){
  const gl=this.gl;
  if(!gl)return;
  gl.viewport(0,0,this.canvas.width,this.canvas.height);
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  if(!this.ready)return;
  const {yaw,pitch}=this.angle,d=this.distance,t=this.target;
  const eye=[t[0]+d*Math.cos(pitch)*Math.sin(yaw),t[1]-d*Math.cos(pitch)*Math.cos(yaw),t[2]+d*Math.sin(pitch)];
  const up=Math.abs(pitch)>1.5?[Math.sin(yaw)*-Math.sign(pitch)*-1,Math.cos(yaw)*Math.sign(pitch),0]:[0,0,1];
  const view=lookAt(eye,t,up),projection=perspective(.6,this.canvas.width/this.canvas.height,Math.max(.1,d/200),d*8+500);
  gl.useProgram(this.program);
  gl.uniformMatrix4fv(this.u.view,false,view);gl.uniformMatrix4fv(this.u.projection,false,projection);gl.uniform3fv(this.u.eye,eye);
  gl.uniform1i(this.u.textured,0);
  const paint=m=>{if(m?.count){gl.bindVertexArray(m.vao);gl.drawArrays(gl.TRIANGLES,0,m.count);}};
  paint(this.walls);
  if(this.parts)paint(this.partsMesh);
  gl.uniform1i(this.u.textured,1);gl.activeTexture(gl.TEXTURE0);gl.uniform1i(this.u.texture,0);
  gl.bindTexture(gl.TEXTURE_2D,this.topTexture);paint(this.top);
  gl.bindTexture(gl.TEXTURE_2D,this.bottomTexture);paint(this.bottom);
  void multiply;
 }
}
