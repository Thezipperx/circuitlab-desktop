// Autorouter: A* on a grid per copper layer, one net at a time, shortest nets first.
// A net that finds no way through may cross others at a price; whatever it crossed is
// ripped up and routed again. Obstacles are grown by the clearance and half a track,
// so the search only has to keep the centre of the track on free cells.
import {copperItems,analyzeConnectivity,copperLayers} from './connectivity.mjs';
import {holeShape,padShapes,isThrough} from './geometry.mjs';
import {classOf} from './rules.mjs';
import {boardOutline} from './drc.mjs';
import {zoneFills} from './model.mjs';

// ---- input: plain data, so it can cross to a worker ------------------------------
export function routingInput(board,rules,{nets=null,skipPlanes=true,pitch=0}={}){
 const layers=copperLayers(board),outline=boardOutline(board),links=analyzeConnectivity(board);
 if(!outline.loops.length)throw Error('Dibujá el contorno cerrado de la placa antes de rutear.');
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(const loop of outline.loops)for(const p of loop){if(p.x<minX)minX=p.x;if(p.x>maxX)maxX=p.x;if(p.y<minY)minY=p.y;if(p.y>maxY)maxY=p.y;}
 const classes=rules.classes.map(c=>({name:c.name,width:Math.max(c.trackWidth,rules.minTrackWidth),clearance:Math.max(c.clearance,rules.minClearance),via:Math.max(c.viaDiameter,rules.minViaDiameter,c.viaDrill+2*rules.minViaAnnular),drill:Math.max(c.viaDrill,rules.minThroughHole)}));
 const classIndex=net=>rules.classes.indexOf(classOf(rules,net));
 const obstacles=[];
 for(const item of links.items.length?copperItems(board):copperItems(board))obstacles.push({pts:item.shape.pts,r:item.shape.r,closed:!!item.shape.closed,net:item.net||'',layers:item.layers.map(l=>layers.indexOf(l)),fixed:true});
 for(const fp of board.footprints)for(const pad of fp.pads){
  const h=holeShape(pad);
  if(h&&(pad.type==='np_thru_hole'||!pad.net))obstacles.push({pts:h.pts,r:h.r+Math.max(0,rules.minHoleClearance-rules.classes[0].clearance),closed:false,net:'',layers:layers.map((_,i)=>i),fixed:true});
 }
 const keepouts=board.zones.filter(z=>z.keepout?.tracks||z.keepout?.vias).map(z=>({outline:z.outline,layers:z.layers.map(l=>layers.indexOf(l)),tracks:!!z.keepout.tracks,vias:!!z.keepout.vias}));
 const planes=new Map();
 for(const z of board.zones)if(z.net&&!z.keepout){const on=z.layers.flatMap(l=>l==='*.Cu'?layers:[l]);if(!planes.has(z.net))planes.set(z.net,new Set());for(const l of on)planes.get(z.net).add(l);}
 // Terminals: every piece of a net that is not yet joined to the rest.
 const terminals=new Map();
 const key=item=>links.sets.find(item.index);
 for(const item of links.items){
  if(nets&&!nets.has(item.net))continue;
  if(!terminals.has(item.net))terminals.set(item.net,new Map());
  const groups=terminals.get(item.net),k=key(item);
  if(!groups.has(k))groups.set(k,[]);
  groups.get(k).push({x:item.anchor.x,y:item.anchor.y,shape:{pts:item.shape.pts,r:item.shape.r,closed:!!item.shape.closed},layers:item.layers.map(l=>layers.indexOf(l)),pad:item.kind==='pad'});
  if(item.other)groups.get(k).push({x:item.other.x,y:item.other.y,shape:{pts:[item.other],r:item.shape.r,closed:false},layers:item.layers.map(l=>layers.indexOf(l)),pad:false});
 }
 const jobs=[],stitches=[];
 for(const [net,groups]of terminals){
  if(groups.size<2)continue;
  const onPlane=planes.get(net);
  if(skipPlanes&&onPlane&&[...onPlane].some(l=>zoneLayerUsed(board,net,l))){
   const plane=layers.indexOf([...onPlane].find(l=>zoneLayerUsed(board,net,l)));
   const apart=[...groups.values()].filter(group=>!group.some(t=>t.layers.includes(plane)));
   if(apart.length)stitches.push({net,cls:classIndex(net),plane,groups:apart});
   continue;
  }
  jobs.push({net,cls:classIndex(net),groups:[...groups.values()]});
 }
 const bodies=[];
 for(const fp of board.footprints){
  const yard=fp.graphics.filter(g=>g.layer==='F.CrtYd'||g.layer==='B.CrtYd');
  if(!yard.length||fp.pads.length<3)continue;
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const p of fp.pads){x0=Math.min(x0,p.wx);x1=Math.max(x1,p.wx);y0=Math.min(y0,p.wy);y1=Math.max(y1,p.wy);}
  bodies.push({x0,y0,x1,y1,layer:fp.pads.some(isThrough)?-1:layers.indexOf(fp.layer)});
 }
 const base=classes[0];
 const step=pitch||Math.max(.1,Math.round((base.width+base.clearance)/2/.05)*.05);
 return {layers,bounds:{minX,minY,maxX,maxY},loops:outline.loops,classes,obstacles,keepouts,jobs,stitches,bodies,pitch:step,edge:rules.minEdgeClearance};
}
const zoneLayerUsed=(board,net,layer)=>board.zones.some(z=>z.net===net&&!z.keepout&&(z.layers.includes(layer)||z.layers.includes('*.Cu'))&&(zoneFills(z).length>0||z.outline.length>2));

// ---- grid ------------------------------------------------------------------------
class Grid{
 constructor(input){
  const {bounds,pitch,layers,classes}=input;
  this.pitch=pitch;this.x0=bounds.minX;this.y0=bounds.minY;this.nx=Math.ceil((bounds.maxX-bounds.minX)/pitch)+1;this.ny=Math.ceil((bounds.maxY-bounds.minY)/pitch)+1;this.nl=layers.length;this.cells=this.nx*this.ny;
  if(this.cells*this.nl>4e7)throw Error('La placa es demasiado grande para esta resolución de ruteo.');
  // Per class and layer: how many shapes block a cell and the sum of their owners,
  // which tells in one comparison whether all of them belong to one net.
  this.count=classes.map(()=>Array.from({length:this.nl},()=>new Uint16Array(this.cells)));
  this.owner=classes.map(()=>Array.from({length:this.nl},()=>new Int32Array(this.cells)));
  this.viaCount=classes.map(()=>new Uint16Array(this.cells));
  this.viaOwner=classes.map(()=>new Int32Array(this.cells));
  this.hard=new Uint8Array(this.cells*this.nl);
  this.soft=new Uint8Array(this.cells*this.nl);
  this.viaHard=new Uint8Array(this.cells);
 }
 x(i){return this.x0+i*this.pitch;}
 y(j){return this.y0+j*this.pitch;}
 ix(x){return Math.round((x-this.x0)/this.pitch);}
 iy(y){return Math.round((y-this.y0)/this.pitch);}
}
function segmentDistance2(px,py,ax,ay,bx,by){
 const dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy;
 let t=l?((px-ax)*dx+(py-ay)*dy)/l:0;
 t=t<0?0:t>1?1:t;
 const ex=px-ax-t*dx,ey=py-ay-t*dy;
 return ex*ex+ey*ey;
}
const insidePoly=(x,y,pts)=>{let c=false;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const a=pts[i],b=pts[j];if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)c=!c;}return c;};
// Visits the grid cells within `reach` of a shape.
function cover(grid,shape,reach,visit){
 const pts=shape.pts,r=shape.r+reach,r2=r*r;
 const count=shape.closed?pts.length:Math.max(1,pts.length-1);
 const seen=shape.closed?new Set():null;
 for(let s=0;s<count;s++){
  const a=pts[s],b=pts[(s+1)%pts.length]||a;
  const i0=Math.max(0,grid.ix(Math.min(a.x,b.x)-r)-1),i1=Math.min(grid.nx-1,grid.ix(Math.max(a.x,b.x)+r)+1),j0=Math.max(0,grid.iy(Math.min(a.y,b.y)-r)-1),j1=Math.min(grid.ny-1,grid.iy(Math.max(a.y,b.y)+r)+1);
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
   if(segmentDistance2(grid.x(i),grid.y(j),a.x,a.y,b.x,b.y)>r2)continue;
   const c=j*grid.nx+i;
   if(seen){if(seen.has(c))continue;seen.add(c);}
   visit(c);
  }
 }
 if(shape.closed){
  let i0=Infinity,i1=-1,j0=Infinity,j1=-1;
  for(const p of pts){i0=Math.min(i0,grid.ix(p.x));i1=Math.max(i1,grid.ix(p.x));j0=Math.min(j0,grid.iy(p.y));j1=Math.max(j1,grid.iy(p.y));}
  i0=Math.max(0,i0);j0=Math.max(0,j0);i1=Math.min(grid.nx-1,i1);j1=Math.min(grid.ny-1,j1);
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){const c=j*grid.nx+i;if(!seen.has(c)&&insidePoly(grid.x(i),grid.y(j),pts)){seen.add(c);visit(c);}}
 }
}
function blockHard(grid,input){
 const {loops,classes,edge}=input,{nx,ny,nl}=grid,reach=edge+Math.max(...classes.map(c=>c.width))/2;
 for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
  const x=grid.x(i),y=grid.y(j);
  let inside=false;
  for(const loop of loops)if(insidePoly(x,y,loop))inside=!inside;
  if(!inside){const c=j*nx+i;for(let l=0;l<nl;l++)grid.hard[c*nl+l]=1;grid.viaHard[c]=1;}
 }
 const viaReach=edge+Math.max(...classes.map(c=>c.via))/2;
 for(const loop of loops)for(let i=0;i<loop.length;i++){
  const seg={pts:[loop[i],loop[(i+1)%loop.length]],r:0};
  cover(grid,seg,reach,c=>{for(let l=0;l<nl;l++)grid.hard[c*nl+l]=1;});
  cover(grid,seg,viaReach,c=>{grid.viaHard[c]=1;});
 }
 // Running between the pins of a part closes the way out of those pins.
 for(const b of input.bodies)for(let j=Math.max(0,grid.iy(b.y0));j<=Math.min(ny-1,grid.iy(b.y1));j++)for(let i=Math.max(0,grid.ix(b.x0));i<=Math.min(nx-1,grid.ix(b.x1));i++){
  const c=j*nx+i;
  for(let l=0;l<nl;l++)if(b.layer<0||b.layer===l)grid.soft[c*nl+l]=1;
 }
 for(const k of input.keepouts)for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
  if(!insidePoly(grid.x(i),grid.y(j),k.outline))continue;
  const c=j*nx+i;
  if(k.tracks)for(const l of k.layers)if(l>=0)grid.hard[c*nl+l]=1;
  if(k.vias)grid.viaHard[c]=1;
 }
}
// Adds (sign 1) or removes (sign -1) a shape owned by a net from all class maps.
function stamp(grid,input,shape,layers,netId,sign){
 input.classes.forEach((cls,k)=>{
  const reach=cls.clearance+cls.width/2,viaReach=cls.clearance+cls.via/2;
  for(const l of layers){
   const count=grid.count[k][l],owner=grid.owner[k][l];
   cover(grid,shape,reach,c=>{count[c]+=sign;owner[c]=(owner[c]+Math.imul(sign,netId))|0;});
  }
  const vc=grid.viaCount[k],vo=grid.viaOwner[k];
  cover(grid,shape,viaReach,c=>{vc[c]+=sign;vo[c]=(vo[c]+Math.imul(sign,netId))|0;});
 });
}

class Queue{
 constructor(){this.keys=[];this.values=[];}
 get size(){return this.keys.length;}
 push(key,value){
  const k=this.keys,v=this.values;let i=k.length;k.push(key);v.push(value);
  while(i>0){const p=(i-1)>>1;if(k[p]<=key)break;k[i]=k[p];v[i]=v[p];i=p;}
  k[i]=key;v[i]=value;
 }
 pop(){
  const k=this.keys,v=this.values,top=v[0],lastK=k.pop(),lastV=v.pop(),n=k.length;
  if(n){let i=0;for(;;){let c=2*i+1;if(c>=n)break;if(c+1<n&&k[c+1]<k[c])c++;if(k[c]>=lastK)break;k[i]=k[c];v[i]=v[c];i=c;}k[i]=lastK;v[i]=lastV;}
  return top;
 }
}
const DIRS=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
const SQRT2=Math.SQRT2,GREED=1.5;

function search(grid,input,job,netId,sources,targets,{viaCost,crossCost=0,goalLayer=-1}){
 const {nx,ny,nl,cells}=grid,k=job.cls,total=cells*nl;
 const g=search.g?.length===total?search.g:(search.g=new Float32Array(total));
 const from=search.from?.length===total?search.from:(search.from=new Int32Array(total));
 const seen=search.seen?.length===total?search.seen:(search.seen=new Uint32Array(total));
 const goal=search.goal?.length===total?search.goal:(search.goal=new Uint32Array(total));
 const stampId=search.stamp=(search.stamp||0)+1;
 const count=grid.count[k],owner=grid.owner[k],vc=grid.viaCount[k],vo=grid.viaOwner[k],hard=grid.hard,soft=grid.soft,viaHard=grid.viaHard;
 let bx0=Infinity,bx1=-Infinity,by0=Infinity,by1=-Infinity;
 for(const t of targets){
  goal[t]=stampId;
  const c=(t/nl)|0,i=c%nx,j=(c/nx)|0;
  if(i<bx0)bx0=i;if(i>bx1)bx1=i;if(j<by0)by0=j;if(j>by1)by1=j;
 }
 const estimate=(i,j)=>{const dx=i<bx0?bx0-i:i>bx1?i-bx1:0,dy=j<by0?by0-j:j>by1?j-by1:0;return dx>dy?dx+(SQRT2-1)*dy:dy+(SQRT2-1)*dx;};
 const open=new Queue();
 for(const s of sources){
  g[s]=0;seen[s]=stampId;from[s]=-1;
  const c=(s/nl)|0;
  open.push(GREED*estimate(c%nx,(c/nx)|0),s);
 }
 const blocked=(c,l)=>{
  if(hard[c*nl+l])return Infinity;
  const n=count[l][c];
  if(!n||owner[l][c]===Math.imul(n,netId))return 0;
  return crossCost||Infinity;
 };
 let guard=0;
 while(open.size){
  const s=open.pop();
  if(goal[s]===stampId||(goalLayer>=0&&s-((s/nl)|0)*nl===goalLayer))return walk(s,from);
  if(++guard>6e6)return null;
  const c=(s/nl)|0,l=s-c*nl,i=c%nx,j=(c/nx)|0,base=g[s],previous=from[s];
  let lastDir=-1;
  if(previous>=0){const pc=(previous/nl)|0;if(pc!==c){lastDir=(pc%nx-i)*3+(((pc/nx)|0)-j);}}
  const horizontalLayer=(l&1)===0;
  for(let d=0;d<8;d++){
   const dx=DIRS[d][0],dy=DIRS[d][1],ni=i+dx,nj=j+dy;
   if(ni<0||nj<0||ni>=nx||nj>=ny)continue;
   const nc=nj*nx+ni,arrives=goal[nc*nl+l]===stampId,cross=arrives?0:blocked(nc,l);
   if(cross===Infinity)continue;
   if(!arrives&&d>=4&&(blocked(j*nx+ni,l)===Infinity||blocked(nj*nx+i,l)===Infinity))continue;
   let step=d>=4?SQRT2*1.08:1;
   if(soft[nc*nl+l])step*=3;
   if(d<4&&(dy===0)!==horizontalLayer)step*=1.35;
   if(lastDir!==-1&&lastDir!==-dx*3-dy)step+=.3;
   const ns=nc*nl+l,cost=base+step+cross;
   if(seen[ns]===stampId&&g[ns]<=cost)continue;
   seen[ns]=stampId;g[ns]=cost;from[ns]=s;
   open.push(cost+GREED*estimate(ni,nj),ns);
  }
  if(!viaHard[c]&&nl>1){
   const n=vc[c];
   const own=!n||vo[c]===Math.imul(n,netId);
   if(own||crossCost)for(let m=0;m<nl;m++){
    if(m===l||hard[c*nl+m]||blocked(c,m)===Infinity)continue;
    const ns=c*nl+m,cost=base+viaCost+(own?0:crossCost);
    if(seen[ns]===stampId&&g[ns]<=cost)continue;
    seen[ns]=stampId;g[ns]=cost;from[ns]=s;
    open.push(cost+GREED*estimate(i,j),ns);
   }
  }
 }
 return null;
}
function walk(s,from){const out=[];for(let v=s;v>=0;v=from[v])out.push(v);return out.reverse();}

function terminalCells(grid,group){
 const out=new Set(),{nx,nl}=grid;
 for(const t of group){
  const inner={pts:t.shape.pts,r:Math.max(t.shape.r-.02,0),closed:t.shape.closed};
  let any=false;
  cover(grid,inner,0,c=>{for(const l of t.layers)if(l>=0){out.add(c*nl+l);any=true;}});
  if(!any){
   const i=Math.max(0,Math.min(grid.nx-1,grid.ix(t.x))),j=Math.max(0,Math.min(grid.ny-1,grid.iy(t.y))),c=j*nx+i;
   for(const l of t.layers)if(l>=0)out.add(c*nl+l);
  }
 }
 return out;
}
// Path of grid states to straight runs and vias.
function toCopper(grid,path,job,input){
 const {nl}=grid,cls=input.classes[job.cls],tracks=[],vias=[];
 const pos=s=>{const c=(s/nl)|0;return {x:grid.x(c%grid.nx),y:grid.y((c/grid.nx)|0),l:s-c*nl};};
 let start=pos(path[0]),previous=start,dx=0,dy=0;
 const flush=end=>{if(end.x!==start.x||end.y!==start.y)tracks.push({a:{x:start.x,y:start.y},b:{x:end.x,y:end.y},layer:end.l});};
 for(let i=1;i<path.length;i++){
  const p=pos(path[i]);
  if(p.l!==previous.l){flush(previous);vias.push({x:p.x,y:p.y});start=p;dx=dy=0;previous=p;continue;}
  const sx=Math.sign(Math.round((p.x-previous.x)/grid.pitch)),sy=Math.sign(Math.round((p.y-previous.y)/grid.pitch));
  if((dx||dy)&&(sx!==dx||sy!==dy)){flush(previous);start=previous;}
  dx=sx;dy=sy;previous=p;
 }
 flush(previous);
 return {tracks,vias,width:cls.width,via:cls.via,drill:cls.drill};
}
function stampRoute(grid,input,job,netId,copper,sign){
 const r=copper.width/2;
 for(const t of copper.tracks)stamp(grid,input,{pts:[t.a,t.b],r,closed:false},[t.layer],netId,sign);
 for(const v of copper.vias)stamp(grid,input,{pts:[{x:v.x,y:v.y}],r:copper.via/2,closed:false},input.layers.map((_,i)=>i),netId,sign);
}
const spanOf=job=>{let s=0;const c=job.groups.map(g=>g[0]);for(let i=1;i<c.length;i++)s+=Math.hypot(c[i].x-c[i-1].x,c[i].y-c[i-1].y);return s;};

// Joins the terminals of a net one by one. A terminal with no free way may cross
// other nets, and one with no way at all stays out: the rest of the net still counts.
function routeNet(grid,input,job,netId,viaCost,crossCost){
 const groups=job.groups.map(group=>terminalCells(grid,group));
 const tree=new Set(groups[0]),left=groups.slice(1),pieces=[],crossed=new Set();
 let skipped=0;
 while(left.length){
  // Nearest pending terminal first keeps the tree short.
  let best=0,bestD=Infinity;
  const anchor=job.groups[0][0];
  left.forEach((g,i)=>{const c=[...g][0],cell=(c/grid.nl)|0,d=Math.hypot(grid.x(cell%grid.nx)-anchor.x,grid.y((cell/grid.nx)|0)-anchor.y);if(d<bestD){bestD=d;best=i;}});
  const targets=left.splice(best,1)[0];
  let path=search(grid,input,job,netId,tree,targets,{viaCost,crossCost:0}),paid=false;
  if(!path&&crossCost){path=search(grid,input,job,netId,tree,targets,{viaCost,crossCost});paid=!!path;}
  if(!path){skipped++;continue;}
  const copper=toCopper(grid,path,job,input);
  pieces.push(copper);
  if(paid)for(const s of path){
   const c=(s/grid.nl)|0,l=s-c*grid.nl,n=grid.count[job.cls][l][c];
   if(n&&grid.owner[job.cls][l][c]!==Math.imul(n,netId))crossed.add(c*grid.nl+l);
  }
  stampRoute(grid,input,job,netId,copper,1);
  for(const s of path)tree.add(s);
  for(const s of targets)tree.add(s);
 }
 return {pieces,skipped,crossed};
}

export function autoroute(input,{onProgress=()=>{},passes=6,viaCost=14,budget=90000}={}){
 const started=Date.now();
 const grid=new Grid(input);
 blockHard(grid,input);
 const ids=new Map([['',1]]);
 const idOf=net=>{if(!ids.has(net))ids.set(net,Math.imul(ids.size+2,0x9e3779b1)|1);return ids.get(net);};
 for(const o of input.obstacles)stamp(grid,input,o,o.layers.filter(l=>l>=0),idOf(o.net),1);
 const jobs=input.jobs.slice().sort((a,b)=>spanOf(a)-spanOf(b));
 const routed=new Map(),queue=[...jobs],incomplete=new Set();
 const rip=job=>{const id=idOf(job.net);for(const piece of routed.get(job))stampRoute(grid,input,job,id,piece,-1);routed.delete(job);};
 while(queue.length&&Date.now()-started<budget){
  const job=queue.shift();
  if(routed.has(job))rip(job);
  // Past its retries a net routes politely: nothing moves for it any more.
  const patient=(job.retries||0)<passes;
  const result=routeNet(grid,input,job,idOf(job.net),viaCost,patient?40:0);
  routed.set(job,result.pieces);
  if(result.skipped)incomplete.add(job);else incomplete.delete(job);
  if(result.crossed.size)for(const [other,copper]of [...routed]){
   if(other===job||!copper.some(piece=>piece.tracks.some(t=>crossesCells(grid,t,result.crossed,grid.nl))))continue;
   rip(other);other.retries=(other.retries||0)+1;
   if(!queue.includes(other))queue.push(other);
  }
  if(result.skipped&&patient&&queue.length){job.retries=(job.retries||0)+1;queue.push(job);}
  onProgress({done:routed.size-incomplete.size,total:jobs.length,net:job.net});
 }
 for(const job of queue)incomplete.add(job);
 // A pad on the other side of its plane only needs a short way to a via.
 let stitched=0;
 for(const job of input.stitches||[]){
  const id=idOf(job.net);
  for(const group of job.groups){
   const path=search(grid,input,job,id,terminalCells(grid,group),[],{viaCost:2,goalLayer:job.plane});
   if(!path)continue;
   const copper=toCopper(grid,path,job,input);
   stampRoute(grid,input,job,id,copper,1);
   if(!routed.has(job))routed.set(job,[]);
   routed.get(job).push(copper);stitched++;
  }
 }
 const tracks=[],vias=[];
 for(const [job,pieces]of routed)for(const p of pieces){
  for(const t of p.tracks)tracks.push({a:t.a,b:t.b,layer:input.layers[t.layer],net:job.net,width:p.width});
  for(const v of p.vias)vias.push({x:v.x,y:v.y,net:job.net,size:p.via,drill:p.drill});
 }
 return {tracks,vias,stitched,routed:jobs.length-incomplete.size,failed:[...incomplete].map(j=>j.net),total:jobs.length};
}
function crossesCells(grid,t,cells,nl){
 const steps=Math.max(1,Math.ceil(Math.hypot(t.b.x-t.a.x,t.b.y-t.a.y)/grid.pitch));
 for(let i=0;i<=steps;i++){
  const x=t.a.x+(t.b.x-t.a.x)*i/steps,y=t.a.y+(t.b.y-t.a.y)*i/steps,c=grid.iy(y)*grid.nx+grid.ix(x);
  for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)if(cells.has((c+dy*grid.nx+dx)*nl+t.layer))return true;
 }
 return false;
}
export {padShapes,isThrough};
