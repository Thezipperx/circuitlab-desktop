// Shapes of board items, shared by the renderer, the zone filler, DRC and the
// fabrication output, so all of them agree on what a pad looks like.
import {rotatePoint,arcPoints,arcCenter} from './model.mjs';
import {union} from './polygon.mjs';

const ERROR=.005;
export const arcSegments=(r,sweep=2*Math.PI)=>{
 const step=2*Math.acos(Math.max(0,1-ERROR/Math.max(r,ERROR*1.5)));
 return Math.max(2,Math.ceil(sweep/step));
};
// Outer polygons: curves never fall short of the true outline, so clearances hold.
export function circleRing(cx,cy,r){
 const n=Math.max(12,Math.min(180,arcSegments(r))),k=r/Math.cos(Math.PI/n),out=[];
 for(let i=0;i<n;i++){const a=2*Math.PI*i/n;out.push({x:cx+k*Math.cos(a),y:cy+k*Math.sin(a)});}
 return out;
}
function arcInto(out,cx,cy,r,start,sweep){
 const n=Math.max(2,arcSegments(r,Math.abs(sweep))),k=r/Math.cos(sweep/n/2);
 out.push({x:cx+r*Math.cos(start),y:cy+r*Math.sin(start)});
 for(let i=0;i<n;i++){const a=start+sweep*(i+.5)/n;out.push({x:cx+k*Math.cos(a),y:cy+k*Math.sin(a)});}
 out.push({x:cx+r*Math.cos(start+sweep),y:cy+r*Math.sin(start+sweep)});
}
export function capsuleRing(a,b,r){
 const dx=b.x-a.x,dy=b.y-a.y;
 if(Math.hypot(dx,dy)<1e-6)return circleRing(a.x,a.y,r);
 const angle=Math.atan2(dy,dx),out=[];
 arcInto(out,b.x,b.y,r,angle-Math.PI/2,Math.PI);
 arcInto(out,a.x,a.y,r,angle+Math.PI/2,Math.PI);
 return out;
}
// Local rectangle with optional rounded corners, centred at the origin.
function roundedRect(hw,hh,r){
 if(r<=1e-6)return [{x:-hw,y:-hh},{x:hw,y:-hh},{x:hw,y:hh},{x:-hw,y:hh}];
 const out=[];
 const a=Math.max(0,hw-r),b=Math.max(0,hh-r);
 arcInto(out,a,b,r,0,Math.PI/2);
 arcInto(out,-a,b,r,Math.PI/2,Math.PI/2);
 arcInto(out,-a,-b,r,Math.PI,Math.PI/2);
 arcInto(out,a,-b,r,-Math.PI/2,Math.PI/2);
 return out;
}
function chamferedRect(hw,hh,c,corners,r){
 const has=name=>corners.includes(name);
 // Screen coordinates: y grows downwards, so "top" is negative y.
 const points=[];
 const add=(x,y)=>points.push({x,y});
 if(has('top_left')){add(-hw,-hh+c);add(-hw+c,-hh);}else add(-hw,-hh);
 if(has('top_right')){add(hw-c,-hh);add(hw,-hh+c);}else add(hw,-hh);
 if(has('bottom_right')){add(hw,hh-c);add(hw-c,hh);}else add(hw,hh);
 if(has('bottom_left')){add(-hw+c,hh);add(-hw,hh-c);}else add(-hw,hh);
 return r>0?points:points;
}
const placed=(ring,cx,cy,angle)=>ring.map(p=>{const q=rotatePoint(p.x,p.y,angle);return {x:cx+q.x,y:cy+q.y};});

export const padCenter=pad=>{const o=rotatePoint(pad.offset.x,pad.offset.y,pad.angle);return {x:pad.wx+o.x,y:pad.wy+o.y};};
export const fpPoint=(fp,x,y)=>{const p=rotatePoint(x,y,fp.rot);return {x:fp.x+p.x,y:fp.y+p.y};};

export function onLayer(list,layer){
 for(const item of list){
  if(item===layer)return true;
  if(item==='*.Cu'&&layer.endsWith('.Cu'))return true;
  if(item==='F&B.Cu'&&(layer==='F.Cu'||layer==='B.Cu'))return true;
  if(item.charCodeAt(0)===42&&layer.endsWith(item.slice(1)))return true;
 }
 return false;
}
export const isThrough=pad=>pad.type==='thru_hole'||pad.type==='np_thru_hole';

// Rings of primitives in a custom pad, in the frame of the pad.
function primitiveRings(pad){
 const rings=[];
 for(const g of pad.primitives){
  const w=(g.width||0)/2;
  if(g.kind==='poly'){rings.push(g.pts);if(w>0)for(let i=0;i<g.pts.length;i++)rings.push(capsuleRing(g.pts[i],g.pts[(i+1)%g.pts.length],w));}
  else if(g.kind==='line')rings.push(capsuleRing(g.a,g.b,Math.max(w,.001)));
  else if(g.kind==='circle')rings.push(circleRing(g.c.x,g.c.y,g.r+w));
  else if(g.kind==='rect')rings.push([{x:g.a.x,y:g.a.y},{x:g.b.x,y:g.a.y},{x:g.b.x,y:g.b.y},{x:g.a.x,y:g.b.y}]);
  else if(g.kind==='arc'){const pts=arcPoints(g.a,g.m,g.b);for(let i=0;i+1<pts.length;i++)rings.push(capsuleRing(pts[i],pts[i+1],Math.max(w,.001)));}
 }
 return rings;
}
// Rings of a pad in board coordinates. Expansion is a clearance or a mask margin.
export function padRings(pad,expand=0){
 const c=padCenter(pad),hw=pad.w/2+expand,hh=pad.h/2+expand,shape=pad.shape;
 if(hw<=0||hh<=0)return [];
 if(shape==='circle')return [circleRing(c.x,c.y,hw)];
 if(shape==='oval'){
  const r=Math.min(hw,hh),a=rotatePoint(Math.max(0,hw-r),Math.max(0,hh-r),pad.angle);
  return [capsuleRing({x:c.x-a.x,y:c.y-a.y},{x:c.x+a.x,y:c.y+a.y},r)];
 }
 if(shape==='rect')return [placed(roundedRect(hw,hh,Math.max(0,expand)),c.x,c.y,pad.angle)];
 if(shape==='roundrect'){
  const r=Math.max(0,pad.rratio*Math.min(pad.w,pad.h)+expand);
  if(pad.chamferRatio>0&&pad.chamfer.length)return [placed(chamferedRect(hw,hh,pad.chamferRatio*Math.min(pad.w,pad.h),pad.chamfer,r),c.x,c.y,pad.angle)];
  return [placed(roundedRect(hw,hh,r),c.x,c.y,pad.angle)];
 }
 if(shape==='trapezoid'){
  const d=pad.delta||{x:0,y:0},dx=d.x/2,dy=d.y/2;
  const ring=[{x:-hw-dy,y:hh+dx},{x:hw+dy,y:hh-dx},{x:hw-dy,y:-hh+dx},{x:-hw+dy,y:-hh-dx}];
  return [placed(ring,c.x,c.y,pad.angle)];
 }
 if(shape==='custom'){
  const rings=primitiveRings(pad);
  rings.push(pad.anchor==='circle'?circleRing(0,0,pad.w/2):roundedRect(pad.w/2,pad.h/2,0));
  const merged=rings.length>1?union(rings):rings;
  const world=merged.map(r=>placed(r,c.x,c.y,pad.angle));
  if(expand>0){const out=[...world];for(const ring of world)for(let i=0;i<ring.length;i++)out.push(capsuleRing(ring[i],ring[(i+1)%ring.length],expand));return out;}
  return world;
 }
 return [placed(roundedRect(hw,hh,0),c.x,c.y,pad.angle)];
}
export function holeShape(pad){
 const d=pad.drill;
 if(!d||d.w<=0)return null;
 if(!d.oval||d.w===d.h)return {pts:[{x:pad.wx,y:pad.wy}],r:d.w/2};
 const r=Math.min(d.w,d.h)/2,a=rotatePoint(Math.max(0,d.w/2-r),Math.max(0,d.h/2-r),pad.angle);
 return {pts:[{x:pad.wx-a.x,y:pad.wy-a.y},{x:pad.wx+a.x,y:pad.wy+a.y}],r};
}
export function holeRing(shape,expand=0){
 return shape.pts.length===1?circleRing(shape.pts[0].x,shape.pts[0].y,shape.r+expand):capsuleRing(shape.pts[0],shape.pts[1],shape.r+expand);
}
export function trackPoints(track){
 return track.kind==='arc'?arcPoints(track.a,track.m,track.b,.08):[track.a,track.b];
}
export function trackRings(track,expand=0){
 const pts=trackPoints(track),r=track.width/2+expand,out=[];
 for(let i=0;i+1<pts.length;i++)out.push(capsuleRing(pts[i],pts[i+1],r));
 return out;
}

// World rings for a drawn shape of a footprint or board. `map` turns local points
// into board points; `fp` is null for board drawings.
export function graphicPoints(g,fp=null){
 const map=fp?p=>fpPoint(fp,p.x,p.y):p=>p;
 switch(g.kind){
  case 'line':return {pts:[map(g.a),map(g.b)],closed:false};
  case 'rect':return {pts:[g.a,{x:g.b.x,y:g.a.y},g.b,{x:g.a.x,y:g.b.y}].map(map),closed:true};
  case 'circle':{const n=Math.max(24,arcSegments(g.r)),pts=[];for(let i=0;i<n;i++){const a=2*Math.PI*i/n;pts.push(map({x:g.c.x+g.r*Math.cos(a),y:g.c.y+g.r*Math.sin(a)}));}return {pts,closed:true};}
  case 'arc':return {pts:arcPoints(g.a,g.m,g.b,.1).map(map),closed:false};
  case 'poly':return {pts:g.pts.map(map),closed:true};
  case 'curve':return {pts:bezier(g.pts).map(map),closed:false};
  default:return {pts:[],closed:false};
 }
}
function bezier(p){
 if(p.length!==4)return p;
 const out=[];
 for(let i=0;i<=24;i++){const t=i/24,u=1-t,a=u*u*u,b=3*u*u*t,c=3*u*t*t,d=t*t*t;out.push({x:a*p[0].x+b*p[1].x+c*p[2].x+d*p[3].x,y:a*p[0].y+b*p[1].y+c*p[2].y+d*p[3].y});}
 return out;
}
export function graphicRings(g,fp=null,expand=0){
 const {pts,closed}=graphicPoints(g,fp),r=(g.width||0)/2+expand,rings=[];
 if(pts.length<2)return rings;
 if(closed&&g.fill)rings.push(pts);
 if(r>0){
  const count=closed?pts.length:pts.length-1;
  for(let i=0;i<count;i++)rings.push(capsuleRing(pts[i],pts[(i+1)%pts.length],r));
 }
 return rings;
}

// ---- distances ---------------------------------------------------------------
// A shape is a polyline (or closed outline) grown by a radius. Every copper item is
// exactly one of these or a short list of them.

export function padShapes(pad){
 const c=padCenter(pad),hw=pad.w/2,hh=pad.h/2;
 if(pad.shape==='circle')return [{pts:[c],r:hw}];
 if(pad.shape==='oval'){
  const r=Math.min(hw,hh),a=rotatePoint(Math.max(0,hw-r),Math.max(0,hh-r),pad.angle);
  return [{pts:[{x:c.x-a.x,y:c.y-a.y},{x:c.x+a.x,y:c.y+a.y}],r}];
 }
 if(pad.shape==='rect')return [{pts:placed(roundedRect(hw,hh,0),c.x,c.y,pad.angle),r:0,closed:true}];
 if(pad.shape==='roundrect'&&!(pad.chamferRatio>0&&pad.chamfer.length)){
  const r=pad.rratio*Math.min(pad.w,pad.h);
  return [{pts:placed(roundedRect(Math.max(hw-r,.001),Math.max(hh-r,.001),0),c.x,c.y,pad.angle),r,closed:true}];
 }
 return padRings(pad).map(pts=>({pts,r:0,closed:true}));
}
export const trackShape=track=>({pts:trackPoints(track),r:track.width/2});
export const viaShape=via=>({pts:[{x:via.x,y:via.y}],r:via.size/2});

export function pointSegment(p,a,b){
 const dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy;
 if(!l)return Math.hypot(p.x-a.x,p.y-a.y);
 const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/l));
 return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
}
export function segmentsCross(a,b,c,d){
 const s=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
 const d1=s(a,b,c),d2=s(a,b,d),d3=s(c,d,a),d4=s(c,d,b);
 return ((d1>0)!==(d2>0))&&((d3>0)!==(d4>0))&&d1!==0&&d2!==0&&d3!==0&&d4!==0;
}
export function segmentDistance(a,b,c,d){
 if(segmentsCross(a,b,c,d))return 0;
 return Math.min(pointSegment(a,c,d),pointSegment(b,c,d),pointSegment(c,a,b),pointSegment(d,a,b));
}
const insideOutline=(p,pts)=>{let inside=false;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const a=pts[i],b=pts[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;}return inside;};
function polylineDistance(a,b){
 const na=a.pts.length,nb=b.pts.length;
 if(a.closed&&insideOutline(b.pts[0],a.pts))return 0;
 if(b.closed&&insideOutline(a.pts[0],b.pts))return 0;
 let best=Infinity;
 if(na===1&&nb===1)return Math.hypot(a.pts[0].x-b.pts[0].x,a.pts[0].y-b.pts[0].y);
 const ea=a.closed?na:Math.max(1,na-1),eb=b.closed?nb:Math.max(1,nb-1);
 for(let i=0;i<ea;i++){
  const p=a.pts[i],q=a.pts[(i+1)%na];
  for(let j=0;j<eb;j++){
   const v=segmentDistance(p,q,b.pts[j],b.pts[(j+1)%nb]);
   if(v<best){best=v;if(best===0)return 0;}
  }
 }
 return best;
}
// Copper-to-copper gap; zero or negative when the two shapes touch.
export const shapeDistance=(a,b)=>polylineDistance(a,b)-a.r-b.r;
export function shapeBounds(shape){
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(const p of shape.pts){if(p.x<minX)minX=p.x;if(p.y<minY)minY=p.y;if(p.x>maxX)maxX=p.x;if(p.y>maxY)maxY=p.y;}
 return {minX:minX-shape.r,minY:minY-shape.r,maxX:maxX+shape.r,maxY:maxY+shape.r};
}
export function distanceToPoint(shape,p){return polylineDistance(shape,{pts:[p],r:0})-shape.r;}

// Uniform grid for neighbour queries, the shared index of DRC and connectivity.
export class SpatialGrid{
 constructor(cell=2){this.cell=cell;this.map=new Map();}
 key(i,j){return i*65536+j;}
 insert(item,b){
  const c=this.cell,i0=Math.floor(b.minX/c),i1=Math.floor(b.maxX/c),j0=Math.floor(b.minY/c),j1=Math.floor(b.maxY/c);
  for(let i=i0;i<=i1;i++)for(let j=j0;j<=j1;j++){const k=this.key(i,j);let list=this.map.get(k);if(!list){list=[];this.map.set(k,list);}list.push(item);}
 }
 query(b,visit){
  const c=this.cell,i0=Math.floor(b.minX/c),i1=Math.floor(b.maxX/c),j0=Math.floor(b.minY/c),j1=Math.floor(b.maxY/c),seen=new Set();
  for(let i=i0;i<=i1;i++)for(let j=j0;j<=j1;j++){
   const list=this.map.get(this.key(i,j));
   if(list)for(const item of list){if(seen.has(item))continue;seen.add(item);if(visit(item)===false)return;}
  }
 }
}
export {arcCenter};
