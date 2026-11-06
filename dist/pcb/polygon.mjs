// Polygon booleans by a horizontal sweep on an integer grid. All coordinates are
// mm outside this file; inside they sit on a 1 µm grid, so orientation tests are
// exact in doubles. The edges under the sweep line stay sorted, each knows the
// winding numbers to its right, and the result is read straight from them. No
// special cases exist for touching or overlapping input: that is what makes copper
// pours safe to compute here.

const UNIT=1000;
const KEY=1<<26,HALF=KEY>>1;
const keyOf=(x,y)=>(x+HALF)*KEY+y+HALF;
const keyX=key=>Math.floor(key/KEY)-HALF,keyY=key=>key%KEY-HALF;

class Heap{
 constructor(){this.items=[];}
 get size(){return this.items.length;}
 peek(){return this.items[0];}
 push(value){const a=this.items;let i=a.length;a.push(value);while(i>0){const p=(i-1)>>1;if(a[p]<=value)break;a[i]=a[p];i=p;}a[i]=value;}
 pop(){const a=this.items,top=a[0],last=a.pop();if(a.length){let i=0;const n=a.length;for(;;){let c=2*i+1;if(c>=n)break;if(c+1<n&&a[c+1]<a[c])c++;if(a[c]>=last)break;a[i]=a[c];i=c;}a[i]=last;}return top;}
}

function buildEdges(paths){
 const edges=[],ys=[];
 for(const path of paths){
  const ring=path.ring,count=ring.length;
  if(count<3)continue;
  let ax=Math.round(ring[count-1].x*UNIT),ay=Math.round(ring[count-1].y*UNIT);
  for(let i=0;i<count;i++){
   const bx=Math.round(ring[i].x*UNIT),by=Math.round(ring[i].y*UNIT);
   if(ay!==by){
    ys.push(ay,by);
    edges.push(ay<by?{x0:ax,y0:ay,x1:bx,y1:by,slope:(bx-ax)/(by-ay),w:1,cls:path.cls,side:0,after:NaN,openY:0,openX:0,dead:false}:{x0:bx,y0:by,x1:ax,y1:ay,slope:(ax-bx)/(ay-by),w:-1,cls:path.cls,side:0,after:NaN,openY:0,openX:0,dead:false});
   }
   ax=bx;ay=by;
  }
 }
 edges.sort((a,b)=>a.y0-b.y0);
 ys.sort((a,b)=>a-b);
 return {edges,ys};
}
const xAt=(e,y)=>e.x0+(y-e.y0)*e.slope;

// Follows the emitted boundary pieces into closed rings, interior on the left.
function traceRings(out){
 const rings=[];
 const pick=(list,fromX,fromY,x,y)=>{
  if(list.length===1)return list.pop();
  const ix=x-fromX,iy=y-fromY;
  let best=0,score=-Infinity;
  for(let i=0;i<list.length;i++){
   const v=list[i],vx=keyX(v)-x,vy=keyY(v)-y;
   const angle=Math.atan2(ix*vy-iy*vx,ix*vx+iy*vy);
   if(angle>score){score=angle;best=i;}
  }
  return list.splice(best,1)[0];
 };
 for(const [start,targets]of out){
  while(targets.length){
   const ring=[];
   let key=start,px=0,py=0,guard=0;
   do{
    const x=keyX(key),y=keyY(key);
    ring.push(x,y);
    const list=out.get(key);
    if(!list||!list.length)break;
    const next=ring.length>2?pick(list,px,py,x,y):list.pop();
    px=x;py=y;key=next;
   }while(key!==start&&++guard<1e7);
   if(ring.length>=6)rings.push(ring);
  }
 }
 return rings;
}
function cleanRing(flat){
 const n=flat.length/2,keep=[];
 for(let i=0;i<n;i++){
  const a=(i+n-1)%n,b=(i+1)%n;
  const ax=flat[2*a],ay=flat[2*a+1],x=flat[2*i],y=flat[2*i+1],bx=flat[2*b],by=flat[2*b+1];
  if(ax===x&&ay===y)continue;
  if((x-ax)*(by-y)-(y-ay)*(bx-x)===0&&(x-ax)*(bx-x)+(y-ay)*(by-y)>=0)continue;
  keep.push({x:x/UNIT,y:y/UNIT});
 }
 return keep;
}

// Winding numbers of up to four classes packed into one number, so an edge can
// remember what lies to its right and only the edges around an event are revisited.
const BASE=4096,SCALE=[1,BASE,BASE**2,BASE**3],ZERO=2048*(1+BASE+BASE**2+BASE**3);

// paths: [{ring,cls}]. inside(w) receives the winding number of every class.
export function sweep(paths,inside,classes=1){
 const {edges,ys}=buildEdges(paths);
 if(!edges.length)return [];
 const heap=new Heap(),winding=new Int32Array(classes),out=new Map(),memo=new Map(),endAt=new Map(),startAt=new Map(),active=[];
 const test=state=>{
  let result=memo.get(state);
  if(result===undefined){
   let v=state;
   for(let i=0;i<classes;i++){const d=v%BASE;winding[i]=d-2048;v=(v-d)/BASE;}
   result=inside(winding);memo.set(state,result);
  }
  return result;
 };
 const piece=(ax,ay,bx,by)=>{
  if(ax===bx&&ay===by)return;
  const from=keyOf(ax,ay),to=keyOf(bx,by);
  let list=out.get(from);
  if(!list){list=[];out.set(from,list);}
  list.push(to);
 };
 const close=(e,x,y)=>{if(e.side===1)piece(x,y,e.openX,e.openY);else piece(e.openX,e.openY,x,y);};
 const finishAt=(e,y)=>{let list=endAt.get(y);if(!list){list=[];endAt.set(y,list);}list.push(e);};
 // First edge at or right of x on the sweep line.
 const lowerBound=(x,y)=>{let lo=0,hi=active.length;while(lo<hi){const m=(lo+hi)>>1;if(xAt(active[m],y)<x)lo=m+1;else hi=m;}return lo;};
 const insertAt=(e,y)=>{
  let lo=0,hi=active.length;
  while(lo<hi){
   const m=(lo+hi)>>1,o=active[m],d=xAt(o,y)-e.x0;
   if(d<-1e-9||(d<=1e-9&&o.slope<=e.slope))lo=m+1;else hi=m;
  }
  return lo;
 };
 const locate=(e,x,y)=>{
  for(let i=lowerBound(x-1.5,y);i<active.length;i++){if(active[i]===e)return i;if(xAt(active[i],y)>x+1.5)break;}
  return active.indexOf(e);
 };
 const coincide=(a,b,y)=>{
  if(Math.abs(xAt(a,y)-xAt(b,y))>=.5)return false;
  const top=Math.min(a.y1,b.y1);
  return Math.abs(xAt(a,top)-xAt(b,top))<.5;
 };
 // A crossing becomes a real vertex on the grid: both edges end there and go on as
 // new edges. They bend by less than a grid unit, and every point of the result
 // stays exact, so its rings always close.
 const split=(e,cx,cy,y)=>{
  if(cy>=e.y1)return;
  const rest={x0:cx,y0:cy,x1:e.x1,y1:e.y1,slope:(e.x1-cx)/(e.y1-cy),w:e.w,cls:e.cls,side:0,after:NaN,openY:0,openX:0,dead:false};
  let list=startAt.get(cy);
  if(!list){list=[];startAt.set(cy,list);}
  list.push(rest);
  const x=xAt(e,y);
  e.x0=x;e.y0=y;e.x1=cx;e.y1=cy;e.slope=(cx-x)/(cy-y);
  finishAt(e,cy);
 };
 const check=(a,b,y)=>{
  const top=Math.min(a.y1,b.y1),ta=xAt(a,top),tb=xAt(b,top);
  if(ta<=tb)return;
  const ax=xAt(a,y),bx=xAt(b,y),closing=(ta-ax)-(tb-bx);
  if(closing<=1e-9)return;
  const t=(bx-ax)/closing,cy=Math.min(top,Math.max(y+1,Math.round(y+t*(top-y)))),cx=Math.round(xAt(a,cy));
  split(a,cx,cy,y);split(b,cx,cy,y);
  heap.push(cy);
 };
 let index=0,yIndex=0,y=ys[0];
 for(;;){
  const arriving=[],leaving=[];
  let minX=Infinity,maxX=-Infinity;
  const ended=endAt.get(y);
  if(ended){
   for(const e of ended){
    if(e.y1!==y||e.dead)continue;
    e.dead=true;
    const x=Math.round(e.x1);
    if(x<minX)minX=x;if(x>maxX)maxX=x;
    if(e.side){close(e,x,y);(e.side===1?leaving:arriving).push(x);e.side=0;}
    const at=locate(e,x,y);
    if(at>=0)active.splice(at,1);
   }
   endAt.delete(y);
  }
  const later=startAt.get(y);
  if(later)startAt.delete(y);
  const count=later?later.length:0;
  for(let k=0;;k++){
   let e;
   if(k<count)e=later[k];else if(index<edges.length&&edges[index].y0===y)e=edges[index++];else break;
   active.splice(insertAt(e,y),0,e);
   e.after=NaN;
   finishAt(e,e.y1);
   const x=Math.round(e.x0);
   if(x<minX)minX=x;if(x>maxX)maxX=x;
  }
  const rescan=(from,to)=>{
   const n=active.length;
   let start=from;
   while(start>0&&(coincide(active[start-1],active[start<n?start:n-1],y)||Number.isNaN(active[start-1].after)))start--;
   let state=start>0?active[start-1].after:ZERO,was=test(state),i=start;
   while(i<n){
    const head=active[i];
    let j=i,changed=false;
    do{const e=active[j];state+=e.w*SCALE[e.cls];if(e.after!==state){e.after=state;changed=true;}j++;}while(j<n&&coincide(head,active[j],y));
    const now=test(state),wanted=now===was?0:now?1:2;
    for(let k=i;k<j;k++){
     const e=active[k],side=k===i?wanted:0;
     if(e.side===side)continue;
     changed=true;
     const x=Math.round(xAt(e,y));
     if(e.side){close(e,x,y);(e.side===1?leaving:arriving).push(x);}
     if(side){e.openX=x;e.openY=y;(side===1?arriving:leaving).push(x);}
     e.side=side;
    }
    was=now;i=j;
    if(!changed&&xAt(head,y)>to)break;
   }
   for(let k=Math.max(0,start-1);k+1<Math.min(i+1,active.length);k++)check(active[k],active[k+1],y);
  };
  if(minX<=maxX)rescan(lowerBound(minX-1,y),maxX+1);
  if(arriving.length!==leaving.length)rescan(0,Infinity);
  // Boundaries that stopped or started here leave loose ends on this line, as many
  // going in as coming out. Matching them in order gives the horizontal pieces.
  if(arriving.length){
   arriving.sort((p,q)=>p-q);leaving.sort((p,q)=>p-q);
   const pairs=Math.min(arriving.length,leaving.length);
   for(let i=0;i<pairs;i++)if(arriving[i]!==leaving[i])piece(arriving[i],y,leaving[i],y);
  }
  while(yIndex<ys.length&&ys[yIndex]<=y)yIndex++;
  while(heap.size&&heap.peek()<=y)heap.pop();
  const a=yIndex<ys.length?ys[yIndex]:Infinity,b=heap.size?heap.peek():Infinity,next=a<b?a:b;
  if(next===Infinity)break;
  y=next;
 }
 return traceRings(out).map(cleanRing).filter(r=>r.length>=3);
}

// Separate shapes overlap freely, so each must wind the same way or they cancel.
// A set that already carries holes (any earlier result) is passed as it is.
const solid=ring=>ringArea(ring)<0?ring.slice().reverse():ring;
const anyWinding=w=>w[0]!==0;
export const union=rings=>sweep(rings.map(ring=>({ring:solid(ring),cls:0})),anyWinding,1);
// Subject (holes allowed) minus every shape of `tool`; `keep` shapes survive inside it.
export function subtract(subject,tool,keep=[]){
 return sweep([...subject.map(ring=>({ring,cls:0})),...tool.map(ring=>({ring:solid(ring),cls:1})),...keep.map(ring=>({ring:solid(ring),cls:2}))],w=>w[0]!==0&&(w[1]===0||w[2]!==0),3);
}
export const intersect=(a,b)=>sweep([...a.map(ring=>({ring,cls:0})),...b.map(ring=>({ring,cls:1}))],w=>w[0]!==0&&w[1]!==0,2);
export const merge=(a,shapes)=>sweep([...a.map(ring=>({ring,cls:0})),...shapes.map(ring=>({ring:solid(ring),cls:1}))],w=>w[0]!==0||w[1]!==0,2);

export function ringArea(ring){
 let sum=0;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++)sum+=ring[j].x*ring[i].y-ring[i].x*ring[j].y;
 return sum/2;
}
export function ringBounds(ring){
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(const p of ring){if(p.x<minX)minX=p.x;if(p.y<minY)minY=p.y;if(p.x>maxX)maxX=p.x;if(p.y>maxY)maxY=p.y;}
 return {minX,minY,maxX,maxY};
}
export function pointInRing(p,ring){
 let inside=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const a=ring[i],b=ring[j];
  if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
 }
 return inside;
}
// Splits a set of rings into outlines with their holes, using the sign of the area.
export function groupRings(rings){
 const outers=[],holes=[];
 for(const ring of rings){
  const area=ringArea(ring);
  if(area>0)outers.push({outer:ring,holes:[],area,bounds:ringBounds(ring)});else if(area<0)holes.push(ring);
 }
 outers.sort((a,b)=>a.area-b.area);
 for(const hole of holes){
  // Just beside the longest edge the copper is solid: that spot, unlike a vertex of
  // the hole, can never fall on the outline the hole may be touching.
  let best=0,length=0;
  for(let i=0;i<hole.length;i++){const a=hole[i],b=hole[(i+1)%hole.length],d=Math.hypot(b.x-a.x,b.y-a.y);if(d>length){length=d;best=i;}}
  const a=hole[best],b=hole[(best+1)%hole.length],probe={x:(a.x+b.x)/2-(b.y-a.y)/length*.002,y:(a.y+b.y)/2+(b.x-a.x)/length*.002};
  const owner=outers.find(o=>probe.x>=o.bounds.minX&&probe.x<=o.bounds.maxX&&probe.y>=o.bounds.minY&&probe.y<=o.bounds.maxY&&pointInRing(probe,o.outer));
  if(owner)owner.holes.push(hole);
 }
 return outers;
}
// One outline with slits to every hole, which is how KiCad stores fills and how a
// Gerber region must be drawn.
export function fracture(polygon){
 let outer=polygon.outer.slice();
 const holes=polygon.holes.map(ring=>{let best=0;for(let i=1;i<ring.length;i++)if(ring[i].x>ring[best].x)best=i;return {ring,best,x:ring[best].x};}).sort((a,b)=>b.x-a.x);
 for(const hole of holes){
  const m=hole.ring[hole.best];
  let bridge=-1,nearest=Infinity;
  for(let i=0;i<outer.length;i++){
   const a=outer[i],b=outer[(i+1)%outer.length];
   if(Math.min(a.y,b.y)>m.y||Math.max(a.y,b.y)<m.y||a.y===b.y)continue;
   const x=a.x+(m.y-a.y)*(b.x-a.x)/(b.y-a.y);
   if(x>=m.x&&x<nearest){nearest=x;bridge=a.x>b.x?i:(i+1)%outer.length;}
  }
  if(bridge<0){let d=Infinity;for(let i=0;i<outer.length;i++){const v=Math.hypot(outer[i].x-m.x,outer[i].y-m.y);if(v<d){d=v;bridge=i;}}}
  // A vertex inside the triangle m, hit point, bridge would make the slit cross.
  const hit={x:nearest,y:m.y},p=outer[bridge];
  if(Number.isFinite(nearest)){
   const sign=(a,b,c)=>(a.x-c.x)*(b.y-c.y)-(b.x-c.x)*(a.y-c.y);
   let best=Infinity;
   for(let i=0;i<outer.length;i++){
    const q=outer[i];
    if(q===p)continue;
    const d1=sign(q,m,hit),d2=sign(q,hit,p),d3=sign(q,p,m);
    if((d1<0||d2<0||d3<0)&&(d1>0||d2>0||d3>0))continue;
    const d=Math.hypot(q.x-m.x,q.y-m.y);
    if(d<best){best=d;bridge=i;}
   }
  }
  const walk=[];
  for(let i=0;i<=hole.ring.length;i++)walk.push(hole.ring[(hole.best+i)%hole.ring.length]);
  outer=[...outer.slice(0,bridge+1),...walk,outer[bridge],...outer.slice(bridge+1)];
 }
 return outer;
}
