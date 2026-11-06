// Copper pour. The outline minus everything that must stay clear, plus thermal
// spokes, opened by the minimum width, and without islands that reach nothing.
import {sweep,subtract,merge,groupRings,fracture,pointInRing,ringArea,ringBounds} from './polygon.mjs';
import {padRings,padCenter,onLayer,isThrough,holeShape,holeRing,trackRings,circleRing,capsuleRing,graphicRings,graphicPoints} from './geometry.mjs';
import {rotatePoint,readZone,zoneFills} from './model.mjs';
import {find,quote,number,remove} from './sexpr.mjs';
import {clearanceBetween} from './rules.mjs';
import {fpTextStrokes,boardTextStrokes} from './render.mjs';

const MARGIN=.002;
// Border of a polygon set as thin capsules, to grow or shrink it by a radius.
function borderCapsules(rings,r){
 const out=[];
 for(const ring of rings)for(let i=0;i<ring.length;i++){
  const a=ring[i],b=ring[(i+1)%ring.length],dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy);
  if(l<1e-6)continue;
  // Flat-ended bars plus a coarse disc at each vertex keep the vertex count low.
  const nx=-dy/l*r,ny=dx/l*r;
  out.push([{x:a.x+nx,y:a.y+ny},{x:a.x-nx,y:a.y-ny},{x:b.x-nx,y:b.y-ny},{x:b.x+nx,y:b.y+ny}]);
  const n=8,disc=[];
  for(let k=0;k<n;k++){const t=2*Math.PI*k/n;disc.push({x:a.x+r/Math.cos(Math.PI/n)*Math.cos(t),y:a.y+r/Math.cos(Math.PI/n)*Math.sin(t)});}
  out.push(disc);
 }
 return out;
}
export const deflate=(rings,r)=>subtract(rings,borderCapsules(rings,r));
// Growing needs only what lies outside: a bar on the outer side of each edge, and a
// small fan where the outline turns away. Curves made of tiny steps need no fan.
export function growth(rings,r){
 const out=[];
 for(const ring of rings){
  const n=ring.length;
  if(n<3)continue;
  for(let i=0;i<n;i++){
   const a=ring[i],b=ring[(i+1)%n],c=ring[(i+2)%n],dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy);
   if(l<1e-6)continue;
   const nx=dy/l*r,ny=-dx/l*r;
   out.push([a,{x:a.x+nx,y:a.y+ny},{x:b.x+nx,y:b.y+ny},b]);
   const ex=c.x-b.x,ey=c.y-b.y,m=Math.hypot(ex,ey);
   if(m<1e-6)continue;
   const turn=Math.atan2(dx*ey-dy*ex,dx*ex+dy*ey);
   if(turn<.26)continue;
   const steps=Math.max(1,Math.ceil(turn/.7)),start=Math.atan2(ny,nx),k=r/Math.cos(turn/steps/2),fan=[b,{x:b.x+nx,y:b.y+ny}];
   for(let j=0;j<steps;j++){const t=start+turn*(j+.5)/steps;fan.push({x:b.x+k*Math.cos(t),y:b.y+k*Math.sin(t)});}
   fan.push({x:b.x+ey/m*r,y:b.y-ex/m*r});
   out.push(fan);
  }
 }
 return out;
}
export const inflate=(rings,r)=>merge(rings,growth(rings,r));

function spokesFor(pad,width,reach){
 const c=padCenter(pad),angle=pad.shape==='circle'?pad.angle+45:pad.angle,out=[],half=width/2;
 const hw=pad.shape==='circle'?pad.w/2:pad.w/2,hh=pad.shape==='circle'?pad.w/2:pad.h/2;
 for(const [dx,dy,length]of [[1,0,hw],[-1,0,hw],[0,1,hh],[0,-1,hh]]){
  const l=length+reach,nx=-dy*half,ny=dx*half,tip={x:dx*l,y:dy*l};
  const ring=[{x:nx,y:ny},{x:-nx,y:-ny},{x:tip.x-nx,y:tip.y-ny},{x:tip.x+nx,y:tip.y+ny}].map(p=>{const q=rotatePoint(p.x,p.y,angle);return {x:c.x+q.x,y:c.y+q.y};});
  out.push(ring);
 }
 return out;
}
function boardEdgeRings(board,clearance){
 const out=[];
 const add=(g,fp)=>{
  const {pts,closed}=graphicPoints(g,fp),count=closed?pts.length:pts.length-1;
  for(let i=0;i<count;i++)out.push(capsuleRing(pts[i],pts[(i+1)%pts.length],clearance));
 };
 for(const g of board.drawings)if(g.layer==='Edge.Cuts')add(g,null);
 for(const fp of board.footprints)for(const g of fp.graphics)if(g.layer==='Edge.Cuts')add(g,fp);
 return out;
}
// Everything a pour must avoid, grown by `extra`. Eroding the copper by a radius is
// the same as growing what it avoids, and that needs no polygon offset at all.
function obstacles(board,zone,layer,rules,higher,extra){
 const hard=[],relief=[],spokes=[],net=zone.net;
 for(const fp of board.footprints){
  for(const pad of fp.pads){
   const hole=holeShape(pad);
   if(pad.type==='np_thru_hole'){if(hole)hard.push(holeRing(hole,Math.max(zone.clearance,rules.minHoleClearance)+MARGIN+extra));continue;}
   if(!onLayer(pad.layers,layer))continue;
   const own=Number.isFinite(pad.clearance)?pad.clearance:0;
   if(net&&pad.net===net){
    const mode=Number.isFinite(pad.zoneConnect)&&pad.zoneConnect>0?['none','thermal','solid','thru'][pad.zoneConnect]:zone.connect;
    if(mode==='yes'||mode==='solid'||(mode==='thru_hole_only'&&!isThrough(pad)))continue;
    if(mode==='no'||mode==='none'){hard.push(...padRings(pad,zone.clearance+MARGIN+extra));continue;}
    const gap=Number.isFinite(pad.thermalGap)&&pad.thermalGap>0?pad.thermalGap:zone.thermalGap,width=Number.isFinite(pad.thermalWidth)&&pad.thermalWidth>0?pad.thermalWidth:zone.thermalBridge;
    relief.push(...padRings(pad,gap+extra));
    spokes.push(...spokesFor(pad,Math.max(width,zone.minThickness)-2*extra,gap+zone.minThickness+extra));
   }else hard.push(...padRings(pad,Math.max(zone.clearance,own,clearanceBetween(rules,net,pad.net))+MARGIN+extra));
  }
  for(const g of fp.graphics)if(g.layer===layer)hard.push(...graphicRings(g,fp,zone.clearance+MARGIN+extra));
  for(const t of fp.texts)if(t.layer===layer&&!t.hidden)for(const run of fpTextStrokes(fp,t))for(let i=0;i+1<run.length;i++)hard.push(capsuleRing(run[i],run[i+1],t.thickness/2+zone.clearance+extra));
 }
 for(const t of board.tracks){
  if(t.net===net&&net)continue;
  const gap=Math.max(zone.clearance,clearanceBetween(rules,net,t.net))+MARGIN+extra;
  if(t.kind==='via'){hard.push(circleRing(t.x,t.y,t.size/2+gap));continue;}
  if(t.layer===layer)hard.push(...trackRings(t,gap));
 }
 for(const g of board.drawings){
  if(g.layer!==layer)continue;
  if(g.kind==='text'){for(const run of boardTextStrokes(g))for(let i=0;i+1<run.length;i++)hard.push(capsuleRing(run[i],run[i+1],g.thickness/2+zone.clearance+extra));}
  else hard.push(...graphicRings(g,null,zone.clearance+MARGIN+extra));
 }
 hard.push(...boardEdgeRings(board,rules.minEdgeClearance+MARGIN+extra));
 for(const other of board.zones){
  if(other===zone||!other.keepout?.copperpour)continue;
  if(other.layers.includes(layer)||other.layers.includes('*.Cu'))hard.push(...(extra>0?[other.outline,...growth([positive(other.outline)],extra)]:[other.outline]));
 }
 if(higher.length)hard.push(...higher,...growth(higher,zone.clearance+MARGIN+extra));
 return {hard,relief,spokes};
}
const pourRule=w=>w[0]!==0&&w[1]===0&&(w[2]===0||w[3]!==0);
// Only what reaches the pour takes part in the sweep.
function pour(subject,{hard,relief,spokes}){
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(const ring of subject)for(const p of ring){if(p.x<minX)minX=p.x;if(p.x>maxX)maxX=p.x;if(p.y<minY)minY=p.y;if(p.y>maxY)maxY=p.y;}
 const reaches=ring=>{for(const p of ring)if(p.x>=minX&&p.x<=maxX&&p.y>=minY&&p.y<=maxY)return true;const b=ringBounds(ring);return b.minX<=maxX&&b.maxX>=minX&&b.minY<=maxY&&b.maxY>=minY;};
 const paths=subject.map(ring=>({ring,cls:0}));
 [hard,relief,spokes].forEach((list,i)=>{for(const ring of list)if(reaches(ring))paths.push({ring:positive(ring),cls:i+1});});
 return sweep(paths,pourRule,4);
}
function fillLayer(board,zone,layer,rules,higher){
 const net=zone.net,exact=obstacles(board,zone,layer,rules,higher,0);
 // Opening: what cannot hold the minimum width disappears, the rest keeps its shape.
 const r=zone.minThickness/2-.001;
 let opened;
 if(r>0){
  const inner=pour(deflate([positive(zone.outline)],r),obstacles(board,zone,layer,rules,higher,r));
  opened=inner.length?pour(inflate(inner,r),exact):[];
 }else opened=pour([zone.outline],exact);
 const groups=groupRings(opened);
 const anchors=[];
 if(net){
  for(const fp of board.footprints)for(const pad of fp.pads)if(pad.net===net&&onLayer(pad.layers,layer))anchors.push(padCenter(pad));
  for(const t of board.tracks){
   if(t.net!==net)continue;
   if(t.kind==='via')anchors.push({x:t.x,y:t.y});
   else if(t.layer===layer)anchors.push(t.a,t.b);
  }
 }
 const inside=(g,p)=>pointInRing(p,g.outer)&&!g.holes.some(h=>pointInRing(p,h));
 return groups.filter(g=>!net||anchors.some(p=>inside(g,p)));
}
const positive=ring=>{let s=0;for(let i=0,j=ring.length-1;i<ring.length;j=i++)s+=ring[j].x*ring[i].y-ring[i].x*ring[j].y;return s<0?ring.slice().reverse():ring;};

export function fillZone(board,zone,rules,higher=new Map()){
 const raw=structuredClone(zone.raw);
 remove(raw,'filled_polygon');
 const result=new Map();
 let area=0;
 const layers=zone.layers.flatMap(l=>l==='*.Cu'||l==='F&B.Cu'?board.layers.filter(x=>x.name.endsWith('.Cu')).map(x=>x.name):[l]);
 for(const layer of layers){
  const groups=fillLayer(board,zone,layer,rules,higher.get(layer)||[]);
  result.set(layer,groups.flatMap(g=>[g.outer,...g.holes]));
  for(const g of groups){
   const pts=fracture(g);
   raw.push(['filled_polygon',['layer',quote(layer)],['pts',...pts.map(p=>['xy',number(p.x),number(p.y)])]]);
   area+=Math.abs(g.area)-g.holes.reduce((sum,h)=>sum+Math.abs(ringArea(h)),0);
  }
 }
 return {zone:readZone(raw,board),rings:result,area};
}
export function fillAllZones(board,rules){
 const order=board.zones.map((z,i)=>({z,i})).filter(o=>!o.z.keepout&&o.z.outline.length>2).sort((a,b)=>b.z.priority-a.z.priority);
 const done=new Map(),next=board.zones.slice();
 let area=0;
 for(const {z,i}of order){
  const higher=new Map();
  for(const [layer,list]of done){
   const others=list.filter(item=>item.net!==z.net).flatMap(item=>item.rings);
   if(others.length)higher.set(layer,others);
  }
  const filled=fillZone(board,z,rules,higher);
  next[i]=filled.zone;area+=filled.area;
  for(const [layer,rings]of filled.rings){if(!done.has(layer))done.set(layer,[]);done.get(layer).push({net:z.net,rings});}
 }
 board.zones=next;
 return {count:order.length,area};
}
export function clearFills(board){
 board.zones=board.zones.map(z=>{const raw=structuredClone(z.raw);remove(raw,'filled_polygon');return readZone(raw,board);});
}
export const isFilled=zone=>zoneFills(zone).length>0;
export {find};
