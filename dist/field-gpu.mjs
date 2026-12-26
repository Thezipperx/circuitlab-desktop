// The field of many wires over a rectangle, worked out by the graphics card: every point of the picture adds what each
// wire does there, all at the same time. It is the same formula as `fieldAt`, and without a card that can do it the
// processor does it, with fewer points.
import {LIGHT} from './emission.mjs';
const ROW=512,VERTEX=`#version 300 es
in vec2 at;void main(){gl_Position=vec4(at,0.,1.);}`,FRAGMENT=`#version 300 es
precision highp float;precision highp int;precision highp sampler2D;
uniform sampler2D wires;uniform int count;uniform vec4 box;uniform vec2 size;uniform float height;uniform float wave;
layout(location=0) out vec4 first;layout(location=1) out vec4 second;
void main(){
 vec2 uv=gl_FragCoord.xy/size;vec3 p=vec3(mix(box.xy,box.zw,uv),height),re=vec3(0.),im=vec3(0.);
 for(int i=0;i<count;i++){
  ivec2 q=ivec2((i%${ROW})*2,i/${ROW});vec4 a=texelFetch(wires,q,0),b=texelFetch(wires,q+ivec2(1,0),0);
  vec3 u=p-a.xyz,v=p-b.xyz;float m=sqrt(dot(u,u)+1e-8),n=sqrt(dot(v,v)+1e-8),mn=m*n,k=wave*(m+n)*.5,c=cos(k),s=sin(k),x=c+k*s,y=k*c-s;
  vec3 w=cross(u,v)*((m+n)/(mn*(mn+dot(u,v))*12.566370614));re+=w*(a.w*x-b.w*y);im+=w*(a.w*y+b.w*x);
 }
 first=vec4(re.x,im.x,re.y,im.y);second=vec4(re.z,im.z,0.,0.);
}`;
const WORK=2e8; // wires by points in one go: beyond it a slow card would leave the screen still
export class FieldGpu{
 constructor({canvas=null}={}){this.canvas=canvas;this.ready=null;this.enabled=true;}
 /** Whether the graphics card can do it, and may: `enabled` is what the person chose. It is tried once. */
 available(){if(!this.enabled)return false;if(this.ready===null)try{this.ready=this.start();}catch{this.ready=false;}return this.ready;}
 start(){
  this.canvas??=document.createElement('canvas');const gl=this.gl=this.canvas.getContext('webgl2',{antialias:false,depth:false,powerPreference:'high-performance'});if(!gl||!gl.getExtension('EXT_color_buffer_float'))return false;
  this.canvas.addEventListener?.('webglcontextlost',()=>{this.ready=false;});
  const program=gl.createProgram();for(const [type,text]of [[gl.VERTEX_SHADER,VERTEX],[gl.FRAGMENT_SHADER,FRAGMENT]]){const shader=gl.createShader(type);gl.shaderSource(shader,text);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));gl.attachShader(program,shader);}
  gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);this.at=Object.fromEntries(['wires','count','box','size','height','wave'].map(n=>[n,gl.getUniformLocation(program,n)]));
  const corners=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,corners);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);const place=gl.getAttribLocation(program,'at');gl.enableVertexAttribArray(place);gl.vertexAttribPointer(place,2,gl.FLOAT,false,0,0);
  this.list=gl.createTexture();this.frame=gl.createFramebuffer();this.targets=[gl.createTexture(),gl.createTexture()];return true;
 }
 /** What `fieldMap` gives, or null if the card could not. */
 async map({count,geometry:g,re,im},{x0,y0,x1,y1,z,nx,ny},frequency=0){
  if(!this.available())return null;const {gl,at}=this,rows=Math.max(1,Math.ceil(count/ROW)),data=new Float32Array(rows*ROW*8);
  for(let i=0;i<count;i++){const o=i*8;data[o]=g[6*i];data[o+1]=g[6*i+1];data[o+2]=g[6*i+2];data[o+3]=re[i];data[o+4]=g[6*i+3];data[o+5]=g[6*i+4];data[o+6]=g[6*i+5];data[o+7]=im[i];}
  const texture=(t,w,h,values)=>{gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,w,h,0,gl.RGBA,gl.FLOAT,values);for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.NEAREST);for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);};
  gl.activeTexture(gl.TEXTURE0);gl.bindFramebuffer(gl.FRAMEBUFFER,this.frame);this.targets.forEach((t,i)=>{texture(t,nx,ny,null);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0+i,gl.TEXTURE_2D,t,0);});gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){this.ready=false;return null;}
  texture(this.list,ROW*2,rows,data);gl.uniform1i(at.wires,0);gl.uniform1i(at.count,count);gl.uniform4f(at.box,x0,y0,x1,y1);gl.uniform2f(at.size,nx,ny);gl.uniform1f(at.height,z);gl.uniform1f(at.wave,2*Math.PI*frequency/LIGHT);gl.viewport(0,0,nx,ny);gl.enable(gl.SCISSOR_TEST);
  const lines=Math.max(1,Math.floor(WORK/Math.max(1,count*nx))),run=this.run=(this.run||0)+1;for(let y=0;y<ny;y+=lines){gl.scissor(0,y,nx,Math.min(lines,ny-y));gl.drawArrays(gl.TRIANGLES,0,3);if(y+lines<ny){gl.flush();await new Promise(resolve=>setTimeout(resolve));if(run!==this.run||!this.ready)return null;}}
  const out=new Float32Array(nx*ny*6),part=new Float32Array(nx*ny*4);for(const [i,from,many]of [[0,0,4],[1,4,2]]){gl.readBuffer(gl.COLOR_ATTACHMENT0+i);gl.readPixels(0,0,nx,ny,gl.RGBA,gl.FLOAT,part);for(let k=0;k<nx*ny;k++)for(let c=0;c<many;c++)out[k*6+from+c]=part[k*4+c];}
  if(gl.getError()!==gl.NO_ERROR){this.ready=false;return null;}return out;
 }
}
