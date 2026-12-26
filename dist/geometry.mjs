import {pins} from './catalog.mjs';
export const GRID=10;
export const snapPoint=p=>({x:Math.round(p.x/GRID)*GRID,y:Math.round(p.y/GRID)*GRID});
export function magneticPosition(c,position,components,tolerance=10){const placed=c=>pins(c).filter(p=>p.key===undefined),candidate={...c,...snapPoint(position)},own=placed(candidate);let best=null;for(const other of components){if(other.id===c.id)continue;for(const a of own)for(const b of placed(other)){const distance=Math.hypot(b.x-a.x,b.y-a.y);if(distance<=tolerance&&(!best||distance<best.distance))best={distance,dx:b.x-a.x,dy:b.y-a.y,target:b};}}return best?{x:candidate.x+best.dx,y:candidate.y+best.dy,target:best.target}:{x:candidate.x,y:candidate.y,target:null};}
const same=(a,b)=>a.x===b.x&&a.y===b.y;
/** What a new wire must not touch, by the row and the column where it is: the points of others, and their stretches. */
class Drawing{
 constructor(){this.rows=new Map();this.columns=new Map();this.lines=new Map();this.posts=new Map();}
 point(p,owner){put(this.rows,p.y,{v:p.x,owner});put(this.columns,p.x,{v:p.y,owner});}
 wire(points,owner){points.forEach((p,i)=>{this.point(p,owner);if(!i)return;const q=points[i-1];if(q.x===p.x)put(this.posts,p.x,{low:Math.min(p.y,q.y),high:Math.max(p.y,q.y),owner});else put(this.lines,q.y,{low:Math.min(p.x,q.x),high:Math.max(p.x,q.x),owner});});}
 /** The points on a stretch, by how far they are along it. */
 on(a,b){const upright=a.x===b.x,list=(upright?this.columns.get(a.x):a.y===b.y?this.rows.get(a.y):null)||[],[from,to]=upright?[a.y,b.y]:[a.x,b.x],low=Math.min(from,to),high=Math.max(from,to);return {upright,list,low,high};}
 clear(a,b,start,end){const {upright,list,low,high}=this.on(a,b);for(const {v}of list)if(v>=low&&v<=high){const x=upright?a.x:v,y=upright?v:a.y;if(!(x===start.x&&y===start.y)&&!(x===end.x&&y===end.y))return false;}return true;}
 passing(p,visit){for(const s of this.posts.get(p.x)||none)if(p.y>=s.low&&p.y<=s.high&&visit(s.owner))return true;for(const s of this.lines.get(p.y)||none)if(p.x>=s.low&&p.x<=s.high&&visit(s.owner))return true;return false;}
}
const none=[],put=(map,at,entry)=>{const list=map.get(at);if(list)list.push(entry);else map.set(at,[entry]);},any=()=>true;
function safeRoute(start,end,drawing,preferred=[]){
 const clean=ps=>ps.filter((p,i,a)=>!i||!same(p,a[i-1])).map(p=>({...p}));
 const valid=ps=>{for(let i=1;i<ps.length;i++)if(ps[i].x!==ps[i-1].x&&ps[i].y!==ps[i-1].y||!drawing.clear(ps[i-1],ps[i],start,end))return false;for(let i=1;i<ps.length-1;i++)if(drawing.passing(ps[i],any))return false;return true;};
 function* candidates(){yield preferred;yield [start,{x:start.x,y:end.y},end];yield [start,{x:end.x,y:start.y},end];for(let k=1;k<=256;k++){for(const distance of [k*GRID,-k*GRID]){for(const y of [start.y+distance,end.y+distance])yield [start,{x:start.x,y},{x:end.x,y},end];for(const x of [start.x+distance,end.x+distance])yield [start,{x,y:start.y},{x,y:end.y},end];}for(const dx of [k*GRID,-k*GRID])for(const dy of [k*GRID,-k*GRID]){yield [start,{x:start.x+dx,y:start.y},{x:start.x+dx,y:end.y+dy},{x:end.x,y:end.y+dy},end];yield [start,{x:start.x,y:start.y+dy},{x:end.x+dx,y:start.y+dy},{x:end.x+dx,y:end.y},end];}}}
 for(const ps of candidates()){const path=clean(ps);if(path.length>=2&&valid(path))return path;}throw Error('No hay espacio para conservar las conexiones. Mové el componente a una zona más despejada.');
}
/** Draws the wires again for terminals that moved from `oldPins` to `newPins`. What does not move is not touched: `stationaryPins`, and
 * `obstacles`, which are wires that already are in their new place. */
export function relocateWires(wires,oldPins,newPins,{stationaryPins=[],tetherIds=[],obstacles:standing=[]}={}){
 oldPins=oldPins.filter(p=>p.key===undefined);newPins=newPins.filter(p=>p.key===undefined);stationaryPins=stationaryPins.filter(p=>p.key===undefined);
 const at=p=>p.x+','+p.y,before=new Drawing(),still=new Set(stationaryPins.map(at));for(const w of wires)before.wire(w.points,w);
 const shared=oldPins.map(p=>{if(still.has(at(p)))return true;const ends=new Set();return before.passing(p,w=>{if(!same(w.points[0],p)&&!same(w.points.at(-1),p))return true;ends.add(w);return ends.size>1;});});
 const first=new Map();oldPins.forEach((p,i)=>{if(!first.has(at(p)))first.set(at(p),i);});
 // Where a moved pin leaves the node to a wire that goes from there to its new place, the wires that pass by have to stay.
 const stays=new Set(still);oldPins.forEach((p,i)=>{if(shared[i]&&!same(p,newPins[i])){stays.add(at(p));before.point(p,null);}});for(const p of stationaryPins)before.point(p,null);
 // Interior junctions may be implicit: a branch can end halfway along a segment.
 // Keep the trunk between all junctions and route only the movable terminal tails.
 const plans=wires.map(w=>{
  const moving=p=>{const i=first.get(at(p))??-1;return i>=0&&!shared[i]&&!same(p,newPins[i])?i:-1;};
  const a=moving(w.points[0]),b=moving(w.points.at(-1));
  if(a<0&&b<0)return {wire:w,core:w.points,unchanged:true};
  const anchored=p=>stays.has(at(p))||before.passing(p,o=>o!==w);
  const points=[{...w.points[0]}];
  for(let i=1;i<w.points.length;i++){
   const start=w.points[i-1],end=w.points[i],{upright,list,low,high}=before.on(start,end),from=upright?start.y:start.x;
   const insert=list.filter(({v,owner})=>owner!==w&&v>low&&v<high).map(({v})=>v).sort((p,q)=>Math.abs(p-from)-Math.abs(q-from));
   for(const p of [...insert.map(v=>upright?{x:start.x,y:v}:{x:v,y:start.y}),end])if(!same(p,points.at(-1)))points.push({...p});
  }
  const anchors=points.flatMap((p,i)=>i>0&&i<points.length-1&&anchored(p)?[i]:[]);
  if(!anchors.length)return {wire:w,core:[],start:a<0?points[0]:newPins[a],end:b<0?points.at(-1):newPins[b],points,a,b};
  const left=a<0?0:anchors[0],right=b<0?points.length-1:anchors.at(-1);
  return {wire:w,core:points.slice(left,right+1),start:a<0?null:newPins[a],end:b<0?null:newPins[b],points,a,b,left,right};
 });
 const moved=[],around=new Drawing();for(const p of [...stationaryPins,...newPins])around.point(p,null);for(const w of standing)around.wire(w.points,w);for(const p of plans)if(p.core.length)around.wire(p.core,p.wire);
 for(const p of plans){
  if(p.unchanged){moved.push({...p.wire,points:p.core.map(q=>({...q}))});continue;}
  let points;
  if(!p.core.length){
   if(same(p.start,p.end))continue;
   const preferred=p.points.map(q=>({...q}));
   for(const [end,next] of [[0,p.start],[preferred.length-1,p.end]]){
    const old={...preferred[end]};preferred[end]={...next};
    if(preferred.length>2){const adjacent=end===0?1:preferred.length-2;if(preferred[adjacent].x===old.x)preferred[adjacent].x=next.x;else preferred[adjacent].y=next.y;}
   }
   points=safeRoute(p.start,p.end,around,preferred);
  }else{
   points=p.core.map(q=>({...q}));
   if(p.start){const tail=safeRoute(p.start,points[0],around);points=[...tail.slice(0,-1),...points];if(p.end)around.wire(points,p.wire);}
   if(p.end){const tail=safeRoute(points.at(-1),p.end,around);points=[...points,...tail.slice(1)];}
  }
  around.wire(points,p.wire);moved.push({...p.wire,points});
 }
 // Retain the original node and add one stable branch for the moved pin.
 const span=axis=>{let low=Infinity,high=-Infinity;for(const p of oldPins){low=Math.min(low,p[axis]);high=Math.max(high,p[axis]);}return high-low;},horizontal=span('x')>=span('y');
 oldPins.forEach((old,i)=>{const next=newPins[i];if(!shared[i]||same(old,next))return;const corner=horizontal?{x:old.x,y:next.y}:{x:next.x,y:old.y},points=safeRoute(old,next,around,[old,corner,next]);around.wire(points,null);moved.push({id:tetherIds[i]||crypto.randomUUID(),points});});return moved;
}
