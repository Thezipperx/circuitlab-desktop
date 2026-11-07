// Turns KiCad schematic items into CircuitLab drawings: the same outlines, pins, labels
// and text, in schematic units (10 px = 1.27 mm). Positions follow KiCad's own rules for
// where a pin name sits and how a field stays readable on a rotated symbol.
import {find,findAll,unquote,textOf,numberOf,flag} from './sexpr.mjs';

export const SCALE=.127;
export const px=v=>Math.round(v/SCALE*10)/10;
const round=v=>Math.round(v*10)/10;
const swapH={l:'r',r:'l',c:'c'},swapV={t:'b',b:'t',c:'c'};

// KiCad escapes a few characters in names and marks overbars and indices with braces.
const escapes={slash:'/',backslash:'\\',lt:'<',gt:'>',colon:':',dblquote:'"',space:' ',tab:' ',return:'\n'};
export function plainText(value){
 return String(value??'')
  .replace(/\{(slash|backslash|lt|gt|colon|dblquote|space|tab|return)\}/g,(_,k)=>escapes[k])
  .replace(/~\{([^{}]*)\}/g,(_,s)=>Array.from(s).map(c=>c+'̅').join(''))
  .replace(/[_^]\{([^{}]*)\}/g,'$1');
}
export function effectsOf(node){
 const e=find(node,'effects'),font=e&&find(e,'font'),size=font&&find(font,'size'),j=e&&find(e,'justify');
 return {size:size?Number(size[1]):1.27,h:j?.includes('left')?'l':j?.includes('right')?'r':'c',v:j?.includes('top')?'t':j?.includes('bottom')?'b':'c',bold:!!font&&flag(font,'bold'),italic:!!font&&flag(font,'italic'),hidden:flag(node,'hide')||(!!e&&flag(e,'hide'))};
}
// How a symbol sits on the sheet. KiCad rotates first and mirrors the result.
export function placement(rot=0,mirror){
 const a=rot*Math.PI/180,cos=Math.round(Math.cos(a)),sin=Math.round(Math.sin(a));
 const vec=(x,y)=>{let rx=x*cos+y*sin,ry=-x*sin+y*cos;if(mirror==='x')ry=-ry;if(mirror==='y')rx=-rx;return [rx,ry];};
 return {vec,point:(x,y)=>vec(x,-y)};
}
// Fields and text never read upside down: what turns is their justification.
function orient(e,angle,T){
 const turn=(((Math.round(angle/90))%4)+4)%4;
 const along=T.vec(...[[1,0],[0,-1],[-1,0],[0,1]][turn]),down=T.vec(...[[0,1],[1,0],[0,-1],[-1,0]][turn]);
 const vertical=Math.abs(along[1])>Math.abs(along[0]);
 const flipH=vertical?along[1]>0:along[0]<0,flipV=vertical?down[0]<0:down[1]<0;
 return {r:vertical?1:0,h:flipH?swapH[e.h]:e.h,v:flipV?swapV[e.v]:e.v};
}
function arcPoints(s,m,e){
 const d=2*(s[0]*(m[1]-e[1])+m[0]*(e[1]-s[1])+e[0]*(s[1]-m[1]));
 if(Math.abs(d)<1e-9)return [s,e];
 const ss=s[0]**2+s[1]**2,mm=m[0]**2+m[1]**2,ee=e[0]**2+e[1]**2;
 const cx=(ss*(m[1]-e[1])+mm*(e[1]-s[1])+ee*(s[1]-m[1]))/d,cy=(ss*(e[0]-m[0])+mm*(s[0]-e[0])+ee*(m[0]-s[0]))/d;
 const r=Math.hypot(s[0]-cx,s[1]-cy),turn=2*Math.PI,norm=a=>(a%turn+turn)%turn;
 const a0=Math.atan2(s[1]-cy,s[0]-cx),a1=Math.atan2(e[1]-cy,e[0]-cx),am=Math.atan2(m[1]-cy,m[0]-cx);
 const sweep=norm(am-a0)<norm(a1-a0)?norm(a1-a0):-norm(a0-a1),n=Math.max(4,Math.ceil(Math.abs(sweep)/(Math.PI/14)));
 return Array.from({length:n+1},(_,i)=>{const a=a0+sweep*i/n;return [cx+r*Math.cos(a),cy+r*Math.sin(a)];});
}
function bezierPoints(p){
 if(p.length<4)return p;
 return Array.from({length:17},(_,i)=>{const t=i/16,u=1-t,a=u*u*u,b=3*u*u*t,c=3*u*t*t,d=t*t*t;return [a*p[0][0]+b*p[1][0]+c*p[2][0]+d*p[3][0],a*p[0][1]+b*p[1][1]+c*p[2][1]+d*p[3][1]];});
}
const xy=node=>[Number(node[1]),Number(node[2])];
const fillOf=node=>{const type=textOf(find(node,'fill')||[],'type',1,'none');return type==='outline'?1:type==='background'||type==='color'?2:0;};
const strokeOf=node=>{const s=find(node,'stroke'),type=s?textOf(s,'type',1,'default'):'default';return {w:s?px(numberOf(s,'width')):0,dash:['dash','dot','dash_dot','dash_dot_dot'].includes(type)};};

export class Drawing{
 constructor(){this.under=[];this.over=[];this.texts=[];this.pins=[];this.x0=Infinity;this.y0=Infinity;this.x1=-Infinity;this.y1=-Infinity;}
 grow(x,y){this.x0=Math.min(this.x0,x);this.y0=Math.min(this.y0,y);this.x1=Math.max(this.x1,x);this.y1=Math.max(this.y1,y);}
 // Points are already in schematic units.
 path(points,{w=0,f=0,closed=false,dash=false}={}){
  if(points.length<2)return;
  for(const [x,y]of points)this.grow(x,y);
  const shape={d:points.map(([x,y],i)=>`${i?'L':'M'}${round(x)} ${round(y)}`).join(' ')+(closed?' Z':'')};
  if(w)shape.w=w;if(f)shape.f=f;if(dash)shape.q=1;
  (f===2?this.under:this.over).push(shape);
 }
 circle(x,y,r,{w=0,f=0}={}){
  this.grow(x-r,y-r);this.grow(x+r,y+r);
  const shape={c:[round(x),round(y),round(r)]};
  if(w)shape.w=w;if(f)shape.f=f;
  (f===2?this.under:this.over).push(shape);
 }
 text(x,y,content,{size=10,h='c',v='c',r=0,bold=false,italic=false,key,keep=false}={}){
  const t={x:round(x),y:round(y),s:round(size)};
  if(key)t.k=key;
  if(!key||keep)t.t=content;
  if(h!=='c')t.h=h;if(v!=='c')t.v=v;if(r)t.r=1;if(bold)t.b=1;if(italic)t.i=1;
  this.texts.push(t);
 }
 // A KiCad graphic item. `P` maps its coordinates to schematic units.
 graphic(node,P){
  const kind=node[0],{w,dash}=strokeOf(node),f=fillOf(node),style={w,f,dash};
  if(kind==='rectangle'){
   const [ax,ay]=xy(find(node,'start')),[bx,by]=xy(find(node,'end'));
   this.path([P(ax,ay),P(bx,ay),P(bx,by),P(ax,by)],{...style,closed:true});
  }else if(kind==='polyline'){
   const pts=findAll(find(node,'pts'),'xy').map(xy),closed=pts.length>2&&pts[0][0]===pts.at(-1)[0]&&pts[0][1]===pts.at(-1)[1];
   this.path(pts.map(p=>P(...p)),{...style,closed});
  }else if(kind==='circle'){
   const [cx,cy]=xy(find(node,'center')),[x,y]=P(cx,cy);
   this.circle(x,y,px(numberOf(node,'radius')),style);
  }else if(kind==='arc'){
   const s=find(node,'start'),m=find(node,'mid'),e=find(node,'end');
   if(s&&e)this.path((m?arcPoints(xy(s),xy(m),xy(e)):[xy(s),xy(e)]).map(p=>P(...p)),{w,dash});
  }else if(kind==='bezier'){
   this.path(bezierPoints(findAll(find(node,'pts'),'xy').map(xy)).map(p=>P(...p)),{w,dash});
  }
 }
 finish(extra={}){
  const box=this.x0===Infinity?[-10,-10,20,20]:[round(this.x0),round(this.y0),round(Math.max(this.x1-this.x0,4)),round(Math.max(this.y1-this.y0,4))];
  return {shapes:[...this.under,...this.over],texts:this.texts,pins:this.pins,box,...extra};
 }
}

// ---- library symbols ----------------------------------------------------------------
const GRAPHICS=new Set(['rectangle','polyline','circle','arc','bezier','text']);
function readPin(item,unit,style){
 const at=find(item,'at'),name=find(item,'name'),number=find(item,'number');
 return {type:item[1],shape:item[2],hidden:flag(item,'hide'),x:Number(at[1]),y:Number(at[2]),angle:Number(at[3]||0),length:numberOf(item,'length',1,2.54),number:unquote(number?.[1]),name:unquote(name?.[1]),nameSize:name?effectsOf(name).size:1.27,numberSize:number?effectsOf(number).size:1.27,unit,style};
}
export function readLibrarySymbol(node){
 const pins=[],items=[];
 let units=0;
 for(const sub of findAll(node,'symbol')){
  const m=/_(\d+)_(\d+)$/.exec(unquote(sub[1])),unit=Number(m?.[1]||0),style=Number(m?.[2]||0);
  units=Math.max(units,unit);
  for(const item of sub){
   if(!Array.isArray(item))continue;
   if(item[0]==='pin'&&find(item,'at'))pins.push(readPin(item,unit,style));
   else if(GRAPHICS.has(item[0]))items.push({unit,style,node:item});
  }
 }
 const names=find(node,'pin_names'),numbers=find(node,'pin_numbers'),power=find(node,'power');
 return {pins,items,units,node,power:!!power,local:!!power&&power.includes('local'),names:!!names,showNames:!names||!flag(names,'hide'),showNumbers:!numbers||!flag(numbers,'hide'),nameOffset:names&&find(names,'offset')?numberOf(names,'offset'):.508};
}
const inUnit=(item,unit,style)=>(!item.unit||item.unit===unit)&&(!item.style||item.style===style);
export const unitPins=(lib,unit,style)=>lib.pins.filter(p=>inUnit(p,unit,style));

function drawPin(out,pin,T,lib){
 if(pin.hidden)return;
 const rad=pin.angle*Math.PI/180,dx=Math.round(Math.cos(rad)),dy=Math.round(Math.sin(rad)),L=pin.length;
 const a=T.point(pin.x,pin.y).map(px),b=T.point(pin.x+dx*L,pin.y+dy*L).map(px),dir=T.vec(dx,-dy),u=[Math.sign(dir[0]),Math.sign(dir[1])],vertical=u[1]!==0;
 const decorated=pin.shape==='inverted'||pin.shape==='inverted_clock',bubble=px(.5);
 const end=decorated?[b[0]-u[0]*2*bubble,b[1]-u[1]*2*bubble]:b;
 if(L>0)out.path([a,end],{w:1.3});
 if(decorated)out.circle(b[0]-u[0]*bubble,b[1]-u[1]*bubble,bubble,{w:1.3});
 if(pin.shape==='clock'||pin.shape==='inverted_clock'){const k=px(.6),n=[-u[1],u[0]];out.path([[b[0]+n[0]*k,b[1]+n[1]*k],[b[0]+u[0]*k*1.4,b[1]+u[1]*k*1.4],[b[0]-n[0]*k,b[1]-n[1]*k]],{w:1.3});}
 const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],gap=px(.3),inside=lib.nameOffset>0,name=plainText(pin.name),number=plainText(pin.number);
 if(lib.showNames&&name&&name!=='~'){
  const size=px(pin.nameSize);
  if(inside){
   const o=px(lib.nameOffset),q=[b[0]+u[0]*o,b[1]+u[1]*o];
   out.text(q[0],q[1],name,vertical?{size,r:1,h:u[1]<0?'l':'r'}:{size,h:u[0]>0?'l':'r'});
  }else out.text(mid[0]-(vertical?gap:0),mid[1]-(vertical?0:gap),name,{size,v:'b',r:vertical?1:0});
 }
 if(lib.showNumbers&&number){
  const size=px(pin.numberSize),below=!inside&&lib.showNames&&name&&name!=='~';
  const k=below?gap:-gap;
  out.text(mid[0]+(vertical?k:0),mid[1]+(vertical?0:k),number,{size,v:below?'t':'b',r:vertical?1:0});
 }
}
// The body of one unit, around its anchor point.
export function drawSymbol(lib,{unit,style,rot,mirror,origin=[0,0]},out=new Drawing()){
 const turned=placement(rot,mirror),T={vec:turned.vec,point:(x,y)=>{const [a,b]=turned.point(x,y);return [a+origin[0],b+origin[1]];}},P=(x,y)=>T.point(x,y).map(px);
 for(const item of lib.items){
  if(!inUnit(item,unit,style))continue;
  if(item.node[0]==='text'){
   const at=find(item.node,'at'),e=effectsOf(item.node);
   if(!at||e.hidden)continue;
   const [x,y]=P(Number(at[1]),Number(at[2])),angle=Number(at[3]||0)/10; // Library text angles are in tenths.
   out.text(x,y,plainText(unquote(item.node[1])),{size:px(e.size),bold:e.bold,italic:e.italic,...orient(e,angle,T)});
  }else out.graphic(item.node,P);
 }
 for(const pin of unitPins(lib,unit,style))drawPin(out,pin,T,lib);
 return out;
}
// A field of a placed symbol. Its position is already absolute on the sheet.
export function drawField(out,prop,{origin,rot=0,mirror,key,keep=false,prefix=''}){
 const e=effectsOf(prop),at=find(prop,'at');
 if(e.hidden||!at)return;
 const text=plainText(unquote(prop[2]));
 if(!text&&!key)return;
 const T=placement(rot,mirror),x=px(Number(at[1])-origin[0]),y=px(Number(at[2])-origin[1]);
 out.text(x,y,prefix+text,{size:px(e.size),bold:e.bold,italic:e.italic,key,keep,...orient(e,Number(at[3]||0),T)});
}

// ---- labels -------------------------------------------------------------------------
const directions={0:[1,0],90:[0,-1],180:[-1,0],270:[0,1]};
const textWidth=(text,size)=>Array.from(text).length*size*.82;
const hierarchy={input:[[0,0],[1,-1],[2,-1],[2,1],[1,1],[0,0]],output:[[2,0],[1,1],[0,1],[0,-1],[1,-1],[2,0]],bidirectional:[[0,0],[1,-1],[2,0],[1,1],[0,0]],tri_state:[[0,0],[1,-1],[2,0],[1,1],[0,0]],passive:[[0,-1],[2,-1],[2,1],[0,1],[0,-1]]};
const aligned=(u,offset,across=0)=>({x:u[0]*offset-u[1]*across,y:u[1]*offset+u[0]*across,h:(u[0]||-u[1])>0?'l':'r',r:u[1]?1:0});
// A wire label, global label or hierarchical label, drawn around its anchor.
export function drawLabel({kind,name,shape='passive',angle=0,effects:e,origin=[0,0],fixed=false},out=new Drawing()){
 const size=px(e.size),u=directions[((Math.round(angle)%360)+360)%360]||directions[0],width=textWidth(name,size);
 const at=(t,n)=>[origin[0]+u[0]*t-u[1]*n,origin[1]+u[1]*t+u[0]*n];
 const write=(offset,across=0,v='c')=>{const q=aligned(u,offset,across);out.text(origin[0]+q.x,origin[1]+q.y,name,{size,h:q.h,v,r:q.r,bold:e.bold,italic:e.italic,...(fixed?{}:{key:'value',keep:true})});};
 if(kind==='label'){
  write(0,0,'b');
  out.grow(...at(0,-size*1.3));out.grow(...at(width,size*.2));
  // The text sits above the wire whatever its direction.
  const t=out.texts.at(-1);if(u[1])t.x=origin[0]-2;else t.y=origin[1]-2;
 }else if(kind==='global_label'){
  const margin=size*.3,half=size/2+margin+1,y=half,x=width+2*margin,pointed=shape==='input'||shape==='bidirectional'||shape==='tri_state',far=shape==='output'||shape==='bidirectional'||shape==='tri_state';
  const start=pointed?half:0,pts=[[0,0],[start,-y],[start+x,-y],...(far?[[start+x+half,0]]:[]),[start+x,y],[start,y]];
  if(!pointed)pts.splice(0,1);
  out.path(pts.map(p=>at(...p)),{w:1.3,closed:true});
  write(start+margin);
 }else{
  const half=size/2,template=hierarchy[shape]||hierarchy.passive;
  out.path(template.map(([t,n])=>at(t*half,n*half)),{w:1.3,closed:true});
  write(size+half*.6);
  out.grow(...at(size+half*.6+width,0));
 }
 out.pins.push([0,0]);
 return out;
}
// Pins of a hierarchical sheet box point the other way from the labels they connect to.
export function drawSheetPin({name,shape,angle,effects:e}){
 const swapped=shape==='input'?'output':shape==='output'?'input':shape,inward=(((Math.round(angle)+180)%360)+360)%360;
 return drawLabel({kind:'hierarchical_label',name,shape:swapped,angle:inward,effects:e});
}
