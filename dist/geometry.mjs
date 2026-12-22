import {pins} from './catalog.mjs';
export const GRID=10;
export const snapPoint=p=>({x:Math.round(p.x/GRID)*GRID,y:Math.round(p.y/GRID)*GRID});
export function magneticPosition(c,position,components,tolerance=10){const placed=c=>pins(c).filter(p=>p.key===undefined),candidate={...c,...snapPoint(position)},own=placed(candidate);let best=null;for(const other of components){if(other.id===c.id)continue;for(const a of own)for(const b of placed(other)){const distance=Math.hypot(b.x-a.x,b.y-a.y);if(distance<=tolerance&&(!best||distance<best.distance))best={distance,dx:b.x-a.x,dy:b.y-a.y,target:b};}}return best?{x:candidate.x+best.dx,y:candidate.y+best.dy,target:best.target}:{x:candidate.x,y:candidate.y,target:null};}
const same=(a,b)=>a.x===b.x&&a.y===b.y;
const onSegment=(p,a,b)=>a.x===b.x?p.x===a.x&&p.y>=Math.min(a.y,b.y)&&p.y<=Math.max(a.y,b.y):p.y===a.y&&p.x>=Math.min(a.x,b.x)&&p.x<=Math.max(a.x,b.x);
function safeRoute(start,end,wires,protectedPins,preferred=[]){
 const clean=ps=>ps.filter((p,i,a)=>!i||!same(p,a[i-1])).map(p=>({...p}));
 const valid=ps=>{const protectedPoints=[...protectedPins,...wires.flatMap(w=>w.points)].filter(p=>!same(p,start)&&!same(p,end));return !ps.some((p,i)=>i>0&&(p.x!==ps[i-1].x&&p.y!==ps[i-1].y||protectedPoints.some(q=>onSegment(q,ps[i-1],p))))&&!ps.slice(1,-1).some(p=>wires.some(w=>w.points.some((b,i)=>i>0&&onSegment(p,w.points[i-1],b))));};
 function* candidates(){yield preferred;yield [start,{x:start.x,y:end.y},end];yield [start,{x:end.x,y:start.y},end];for(let k=1;k<=256;k++){for(const distance of [k*GRID,-k*GRID]){for(const y of [start.y+distance,end.y+distance])yield [start,{x:start.x,y},{x:end.x,y},end];for(const x of [start.x+distance,end.x+distance])yield [start,{x,y:start.y},{x,y:end.y},end];}for(const dx of [k*GRID,-k*GRID])for(const dy of [k*GRID,-k*GRID]){yield [start,{x:start.x+dx,y:start.y},{x:start.x+dx,y:end.y+dy},{x:end.x,y:end.y+dy},end];yield [start,{x:start.x,y:start.y+dy},{x:end.x+dx,y:start.y+dy},{x:end.x+dx,y:end.y},end];}}}
 for(const ps of candidates()){const path=clean(ps);if(path.length>=2&&valid(path))return path;}throw Error('No hay espacio para conservar las conexiones. Mové el componente a una zona más despejada.');
}
export function relocateWires(wires,oldPins,newPins,{stationaryPins=[],tetherIds=[]}={}){
 oldPins=oldPins.filter(p=>p.key===undefined);newPins=newPins.filter(p=>p.key===undefined);stationaryPins=stationaryPins.filter(p=>p.key===undefined);
 const shared=oldPins.map(p=>stationaryPins.some(q=>same(p,q))||wires.filter(w=>same(w.points[0],p)||same(w.points.at(-1),p)).length>1||wires.some(w=>w.points.some((b,i)=>i>0&&onSegment(p,w.points[i-1],b)&&!same(p,w.points[0])&&!same(p,w.points.at(-1)))));
 // Interior junctions may be implicit: a branch can end halfway along a segment.
 // Keep the trunk between all junctions and route only the movable terminal tails.
 const plans=wires.map(w=>{
  const moving=p=>{const i=oldPins.findIndex(q=>same(p,q));return i>=0&&!shared[i]&&!same(p,newPins[i])?i:-1;};
  const a=moving(w.points[0]),b=moving(w.points.at(-1));
  if(a<0&&b<0)return {wire:w,core:w.points,unchanged:true};
  const others=wires.filter(o=>o!==w),contacts=[...stationaryPins,...others.flatMap(o=>o.points)];
  const anchored=p=>stationaryPins.some(q=>same(p,q))||others.some(o=>o.points.some((q,i)=>i>0&&onSegment(p,o.points[i-1],q)));
  const points=[{...w.points[0]}];
  for(let i=1;i<w.points.length;i++){
   const start=w.points[i-1],end=w.points[i];
   const insert=contacts.filter(p=>onSegment(p,start,end)&&!same(p,start)&&!same(p,end)).sort((p,q)=>(Math.abs(p.x-start.x)+Math.abs(p.y-start.y))-(Math.abs(q.x-start.x)+Math.abs(q.y-start.y)));
   for(const p of [...insert,end])if(!same(p,points.at(-1)))points.push({...p});
  }
  const anchors=points.flatMap((p,i)=>i>0&&i<points.length-1&&anchored(p)?[i]:[]);
  if(!anchors.length)return {wire:w,core:[],start:a<0?points[0]:newPins[a],end:b<0?points.at(-1):newPins[b],points,a,b};
  const left=a<0?0:anchors[0],right=b<0?points.length-1:anchors.at(-1);
  return {wire:w,core:points.slice(left,right+1),start:a<0?null:newPins[a],end:b<0?null:newPins[b],points,a,b,left,right};
 });
 const fixed=plans.filter(p=>p.core.length).map(p=>({...p.wire,points:p.core})),moved=[];
 const protectedPins=[...stationaryPins,...newPins];
 for(const p of plans){
  if(p.unchanged){moved.push({...p.wire,points:p.core.map(q=>({...q}))});continue;}
  const obstacles=[...fixed.filter(w=>w.id!==p.wire.id),...moved.filter(w=>w.id!==p.wire.id),...(p.core.length?[{...p.wire,points:p.core}]:[])];
  let points;
  if(!p.core.length){
   if(same(p.start,p.end))continue;
   const preferred=p.points.map(q=>({...q}));
   for(const [end,next] of [[0,p.start],[preferred.length-1,p.end]]){
    const old={...preferred[end]};preferred[end]={...next};
    if(preferred.length>2){const adjacent=end===0?1:preferred.length-2;if(preferred[adjacent].x===old.x)preferred[adjacent].x=next.x;else preferred[adjacent].y=next.y;}
   }
   points=safeRoute(p.start,p.end,obstacles,protectedPins,preferred);
  }else{
   points=p.core.map(q=>({...q}));
   if(p.start){const tail=safeRoute(p.start,points[0],obstacles,protectedPins);points=[...tail.slice(0,-1),...points];}
   if(p.end){const tail=safeRoute(points.at(-1),p.end,[...obstacles,{points}],protectedPins);points=[...points,...tail.slice(1)];}
  }
  moved.push({...p.wire,points});
 }
 // Retain the original node and add one stable branch for the moved pin.
 const horizontal=Math.max(...oldPins.map(p=>p.x))-Math.min(...oldPins.map(p=>p.x))>=Math.max(...oldPins.map(p=>p.y))-Math.min(...oldPins.map(p=>p.y));
 oldPins.forEach((old,i)=>{const next=newPins[i];if(!shared[i]||same(old,next))return;const corner=horizontal?{x:old.x,y:next.y}:{x:next.x,y:old.y},points=safeRoute(old,next,moved,[...stationaryPins,...newPins],[old,corner,next]);moved.push({id:tetherIds[i]||crypto.randomUUID(),points});});return moved;
}
