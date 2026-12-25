// The box that a drawing really covers, read from its own markup: the ends of its lines, its circles and
// rectangles, and its words. With it the names of the parts stay next to them and the wires stay clear.
import {shapes} from './symbol-shapes.mjs';
const number=/-?\d*\.?\d+(?:e-?\d+)?/g,sizes={M:2,L:2,H:1,V:1,C:6,Q:4,S:4,T:2,A:7};
/** Every point that a path goes through, and the control points of its curves. */
export function pathPoints(d){
 const out=[];let x=0,y=0,x0=0,y0=0;
 for(const [,command,body]of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)){
  const kind=command.toUpperCase(),relative=command!==kind,v=(body.match(number)||[]).map(Number),size=sizes[kind];
  if(kind==='Z'){x=x0;y=y0;continue;}
  for(let i=0;i<v.length;i+=size){
   const dx=relative?x:0,dy=relative?y:0;
   if(kind==='A'){
    // The point where the arc is farthest from the line between its ends, on a circle: an ellipse is
    // one seen with another height.
    const ex=v[i+5]+dx,ey=v[i+6]+dy,flat=v[i+1]/v[i]||1,ax=(ex-x)/2,ay=(ey-y)/2/flat,half=Math.hypot(ax,ay)||1e-9,r=Math.max(v[i],half),h=Math.sqrt(Math.max(0,r*r-half*half)),bulge=v[i+3]?r+h:r-h,side=v[i+4]?1:-1;
    out.push([(x+ex)/2+side*bulge*ay/half,(y+ey)/2-side*bulge*ax/half*flat]);x=ex;y=ey;
   }else if(kind==='H')x=v[i]+dx;else if(kind==='V')y=v[i]+dy;
   else{for(let k=0;k<size;k+=2)out.push([v[i+k]+dx,v[i+k+1]+dy]);x=v[i+size-2]+dx;y=v[i+size-1]+dy;if(kind==='M'&&i===0){x0=x;y0=y;}}
   out.push([x,y]);
  }
 }
 return out;
}
/** The box of a markup without transforms: {x, y, w, h}, half a stroke wider than its lines. */
export function markupBounds(markup){
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;const add=(ax,ay,bx=ax,by=ay,edge=1.1)=>{x0=Math.min(x0,ax-edge);y0=Math.min(y0,ay-edge);x1=Math.max(x1,bx+edge);y1=Math.max(y1,by+edge);};
 for(const [,tag,body,inner]of markup.matchAll(/<(path|circle|rect|text)([^>]*?)\/?>([^<]*)/g)){
  const attribute=name=>{const m=new RegExp(`\\b${name}="([^"]*)"`).exec(body);return m?m[1]:null;},value=name=>Number(attribute(name)||0);
  if(tag==='path')for(const [x,y]of pathPoints(attribute('d')||''))add(x,y);
  else if(tag==='circle'){const r=value('r');add(value('cx')-r,value('cy')-r,value('cx')+r,value('cy')+r);}
  else if(tag==='rect')add(value('x'),value('y'),value('x')+value('width'),value('y')+value('height'));
  else{const size=value('font-size')||11,half=inner.length*size*.3;add(value('x')-half,value('y')-size*.8,value('x')+half,value('y')+size*.1,0);}
 }
 return {x:x0,y:y0,w:x1-x0,h:y1-y0};
}
const known=new Map();
/** The box of a component with a drawing of its own; null for the others. Its states share one box. */
export function shapeBounds(c){
 const shape=shapes[c.type];if(!shape)return null;
 let box=known.get(c.type);
 if(!box){
  const versions=typeof shape==='function'?[shape({...c,value:0}),shape({...c,value:1}),shape(c),shape(c,{meta:{closed:true}})]:[shape];
  box=markupBounds(versions.join(''));known.set(c.type,box);
 }
 return box;
}
