// Electrical view of the copper: which items of a net really touch, and the
// shortest set of airwires that would join what is still apart.
import {onLayer,padShapes,trackShape,viaShape,shapeDistance,shapeBounds,SpatialGrid,padCenter,isThrough} from './geometry.mjs';
import {zoneFills} from './model.mjs';
import {pointInRing} from './polygon.mjs';

const copperLayers=board=>{const names=board.layers.filter(l=>l.name.endsWith('.Cu')).map(l=>l.name);return names.length?names:['F.Cu','B.Cu'];};
export {copperLayers};

// Flat list of copper nodes. Each knows the layers it occupies and its outline.
export function copperItems(board){
 const layers=copperLayers(board),items=[];
 for(const fp of board.footprints)for(const pad of fp.pads){
  if(pad.type==='np_thru_hole'||!pad.layers.some(l=>l.endsWith('.Cu')))continue;
  const on=layers.filter(l=>onLayer(pad.layers,l));
  for(const shape of padShapes(pad))items.push({kind:'pad',owner:pad,fp,net:pad.net,layers:on,shape,bounds:shapeBounds(shape),anchor:padCenter(pad)});
 }
 for(const t of board.tracks){
  if(t.kind==='via'){
   const a=layers.indexOf(t.layers[0]),b=layers.indexOf(t.layers[1]),on=t.viaType==='through'||a<0||b<0?layers:layers.slice(Math.min(a,b),Math.max(a,b)+1);
   const shape=viaShape(t);
   items.push({kind:'via',owner:t,net:t.net,layers:on,shape,bounds:shapeBounds(shape),anchor:{x:t.x,y:t.y}});
  }else{
   const shape=trackShape(t);
   items.push({kind:'track',owner:t,net:t.net,layers:[t.layer],shape,bounds:shapeBounds(shape),anchor:t.a,other:t.b});
  }
 }
 return items;
}

export class Clusters{
 constructor(size){this.parent=new Int32Array(size);for(let i=0;i<size;i++)this.parent[i]=i;}
 find(a){const p=this.parent;while(p[a]!==a){p[a]=p[p[a]];a=p[a];}return a;}
 join(a,b){const x=this.find(a),y=this.find(b);if(x!==y)this.parent[x]=y;}
}
const shareLayer=(a,b)=>{for(const l of a.layers)if(b.layers.includes(l))return true;return false;};

export function analyzeConnectivity(board,{only=null}={}){
 const items=copperItems(board).filter(i=>i.net&&(!only||only.has(i.net)));
 const groups=new Map();
 items.forEach((item,i)=>{item.index=i;if(!groups.has(item.net))groups.set(item.net,[]);groups.get(item.net).push(item);});
 const sets=new Clusters(items.length);
 for(const list of groups.values()){
  const grid=new SpatialGrid(4);
  for(const item of list)grid.insert(item,item.bounds);
  for(const item of list){
   const b=item.bounds;
   grid.query({minX:b.minX-.002,minY:b.minY-.002,maxX:b.maxX+.002,maxY:b.maxY+.002},other=>{
    if(other.index<=item.index||sets.find(other.index)===sets.find(item.index)||!shareLayer(item,other))return;
    if(shapeDistance(item.shape,other.shape)<=.001)sets.join(item.index,other.index);
   });
  }
 }
 // Filled zones tie together everything that lands on them.
 for(const zone of board.zones){
  if(!zone.net||zone.keepout||(only&&!only.has(zone.net)))continue;
  const list=groups.get(zone.net);
  if(!list)continue;
  for(const fill of zoneFills(zone)){
   if(fill.points.length<3)continue;
   let first=-1;
   const edges=new SpatialGrid(3),pts=fill.points;
   let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
   for(let i=0;i<pts.length;i++){
    const a=pts[i],b=pts[(i+1)%pts.length],shape={pts:[a,b],r:0};
    edges.insert(shape,{minX:Math.min(a.x,b.x),minY:Math.min(a.y,b.y),maxX:Math.max(a.x,b.x),maxY:Math.max(a.y,b.y)});
    if(a.x<minX)minX=a.x;if(a.x>maxX)maxX=a.x;if(a.y<minY)minY=a.y;if(a.y>maxY)maxY=a.y;
   }
   for(const item of list){
    if(!item.layers.includes(fill.layer))continue;
    const b=item.bounds;
    if(b.maxX<minX||b.minX>maxX||b.maxY<minY||b.minY>maxY)continue;
    // A thermal spoke may stop at the edge of a pad: touching counts, not just the centre.
    let touches=pointInRing(item.anchor,pts)||(item.other&&pointInRing(item.other,pts));
    if(!touches)edges.query(b,e=>{if(shapeDistance(item.shape,e)<=.001){touches=true;return false;}});
    if(touches){if(first<0)first=item.index;else sets.join(first,item.index);}
   }
  }
 }
 const airwires=[];
 let open=0;
 for(const [net,list]of groups){
  const clusters=new Map();
  for(const item of list){const key=sets.find(item.index);if(!clusters.has(key))clusters.set(key,[]);clusters.get(key).push(item);}
  const parts=[...clusters.values()];
  if(parts.length<2)continue;
  open+=parts.length-1;
  // Prim over clusters, always through the nearest pair of anchor points.
  const anchors=parts.map(part=>part.flatMap(i=>i.other?[i.anchor,i.other]:[i.anchor]));
  const joined=[anchors[0]],left=new Set(parts.keys());left.delete(0);
  while(left.size){
   let best=Infinity,pick=-1,from=null,to=null;
   for(const index of left)for(const a of anchors[index]){
    for(const list2 of joined)for(const b of list2){
     const d=(a.x-b.x)**2+(a.y-b.y)**2;
     if(d<best){best=d;pick=index;from=b;to=a;}
    }
   }
   airwires.push({net,a:from,b:to,length:Math.sqrt(best)});
   joined.push(anchors[pick]);left.delete(pick);
  }
 }
 return {items,sets,airwires,open};
}
// Items reachable from one item through copper, for selecting a whole track.
export function connectedTracks(board,start){
 const items=copperItems(board).filter(i=>i.net===start.net&&(i.kind!=='pad'));
 const seen=new Set(),queue=[items.find(i=>i.owner===start)].filter(Boolean);
 while(queue.length){
  const item=queue.pop();
  if(seen.has(item))continue;
  seen.add(item);
  for(const other of items)if(!seen.has(other)&&shareLayer(item,other)&&shapeDistance(item.shape,other.shape)<=.001)queue.push(other);
 }
 return [...seen].map(i=>i.owner);
}
export {isThrough};
