// What the copper of a board does between its pads: every net as a network of resistances, with a piece for each stretch of
// track, each via and each island of a zone. From here come the resistance between two pads and the current of every track.
import {padShapes,sampled,fromPolygon,insidePolygon,closest} from './board.mjs';
const COPPER=1.75e-8,LEAD=1e-6; // Ω·m at 20 °C, and Ω between two pads that are the same pin of a part
export const PLATING=.02; // mm of copper on the wall of a via
const CELL=2; // mm

/** What is joined to what: the smallest number of each group stands for it. */
class Groups{
 constructor(){this.parent=[];this.places=[];}
 /** Another node, at a point of a layer. The place of a group is the one that weighs the most: that of its pad, if it has one. */
 add(x,y,layer,weight=0){this.parent.push(this.parent.length);this.places.push([x,y,layer,weight]);return this.parent.length-1;}
 of(i){while(this.parent[i]!==i)i=this.parent[i]=this.parent[this.parent[i]];return i;}
 join(a,b){a=this.of(a);b=this.of(b);if(a!==b)this.parent[Math.max(a,b)]=Math.min(a,b);}
}
/** Things by the squares of the board where they are. */
class Squares{
 constructor(){this.map=new Map();}
 put(thing,x1,y1,x2,y2){for(let i=Math.floor(Math.min(x1,x2)/CELL),I=Math.floor(Math.max(x1,x2)/CELL);i<=I;i++)for(let j=Math.floor(Math.min(y1,y2)/CELL),J=Math.floor(Math.max(y1,y2)/CELL);j<=J;j++){const k=i*65536+j;if(!this.map.has(k))this.map.set(k,[]);this.map.get(k).push(thing);}}
 near(x1,y1,x2,y2){const found=new Set();for(let i=Math.floor(Math.min(x1,x2)/CELL),I=Math.floor(Math.max(x1,x2)/CELL);i<=I;i++)for(let j=Math.floor(Math.min(y1,y2)/CELL),J=Math.floor(Math.max(y1,y2)/CELL);j<=J;j++)for(const t of this.map.get(i*65536+j)||[])found.add(t);return found;}
}
/** Whether two polygons share some copper. */
const overlap=(a,b)=>sampled(a).some(([x,y])=>insidePolygon(x,y,b))||sampled(b).some(([x,y])=>insidePolygon(x,y,a))||crossed(a,b)!==null;
/** A place where the outlines of two islands cross, when neither has a corner inside the other one. */
function crossed(a,b){
 const box=points=>points.reduce(([x0,y0,x1,y1],[x,y])=>[Math.min(x0,x),Math.min(y0,y),Math.max(x1,x),Math.max(y1,y)],[Infinity,Infinity,-Infinity,-Infinity]),A=box(a),B=box(b),x0=Math.max(A[0],B[0]),y0=Math.max(A[1],B[1]),x1=Math.min(A[2],B[2]),y1=Math.min(A[3],B[3]);if(x0>x1||y0>y1)return null;
 const sides=points=>points.flatMap(([x,y],i)=>{const [u,v]=points[(i+1)%points.length];return Math.max(x,u)<x0||Math.min(x,u)>x1||Math.max(y,v)<y0||Math.min(y,v)>y1?[]:[[x,y,u,v]];}),others=sides(b);
 for(const s of sides(a))for(const t of others){const c=crossing(s,t);if(c)return [s[0]+c[0]*(s[2]-s[0]),s[1]+c[0]*(s[3]-s[1])];}return null;
}
/** Where two segments cross, away from their ends. */
function crossing([a,b,c,d],[e,f,g,h]){const ux=c-a,uy=d-b,vx=g-e,vy=h-f,k=ux*vy-uy*vx;if(Math.abs(k)<1e-12)return null;const s=((e-a)*vy-(f-b)*vx)/k,t=((e-a)*uy-(f-b)*ux)/k;return s>1e-6&&s<1-1e-6&&t>1e-6&&t<1-1e-6?[s,t]:null;}

const FINE=8; // how many times finer than its squares the shape of a zone is looked at
/** An island as squares: where each one is, and for each two neighbours how many squares of copper in a row the current goes
 * through between their middles. A neck or a hole narrower than a square counts too: it lets less through. */
export function sheetOf({points,area},most=600){
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;for(const [x,y]of points){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
 const size=Math.max(.05,Math.sqrt(Math.max(area,.01)/Math.max(12,Math.min(most,area*8)))),nx=Math.max(1,Math.ceil((x1-x0)/size)),ny=Math.max(1,Math.ceil((y1-y0)/size)),step=size/FINE,W=nx*FINE,H=ny*FINE,mask=new Uint8Array(W*H);
 for(let r=0;r<H;r++){const y=y0+(r+.5)*step,cross=[];for(let i=0,j=points.length-1;i<points.length;j=i++){const [ax,ay]=points[j],[bx,by]=points[i];if(ay>y!==by>y)cross.push(ax+(y-ay)*(bx-ax)/(by-ay));}cross.sort((a,b)=>a-b);for(let k=0;k+1<cross.length;k+=2){const from=Math.max(0,Math.ceil((cross[k]-x0)/step-.5)),to=Math.min(W-1,Math.floor((cross[k+1]-x0)/step-.5));for(let c=from;c<=to;c++)mask[r*W+c]=1;}}
 // From the middle of a square to that of the next one, slice by slice: each one lets through as much as it has copper.
 const through=(i,j,down)=>{let sum=0;for(let s=0;s<FINE;s++){let count=0;for(let q=0;q<FINE;q++)count+=down?mask[((j+.5)*FINE+s)*W+i*FINE+q]:mask[(j*FINE+q)*W+(i+.5)*FINE+s];if(!count)return 0;sum+=1/count;}return sum;};
 const links=[],group=new Int32Array(nx*ny).map((_,i)=>i),of=i=>{while(group[i]!==i)i=group[i]=group[group[i]];return i;};
 for(let j=0;j<ny;j++)for(let i=0;i<nx;i++)for(const [q,down]of [[i+1<nx?j*nx+i+1:-1,false],[j+1<ny?(j+1)*nx+i:-1,true]]){const f=q<0?0:through(i,j,down);if(f){links.push([j*nx+i,q,f]);group[of(j*nx+i)]=of(q);}}
 const filled=new Float32Array(nx*ny);for(let r=0;r<H;r++)for(let c=0;c<W;c++)filled[Math.floor(r/FINE)*nx+Math.floor(c/FINE)]+=mask[r*W+c];
 // The island is one piece of copper: what the squares did not see as joined, because it is too thin for them, goes to the closest part.
 const middle=i=>[x0+(i%nx+.5)*size,y0+(Math.floor(i/nx)+.5)*size],used=[...filled.keys()].filter(i=>filled[i]>0);if(!used.length)used.push(0);const weight=new Map();for(const i of used)weight.set(of(i),(weight.get(of(i))||0)+filled[i]);
 let main=[...weight].sort((a,b)=>b[1]-a[1])[0][0];for(const g of weight.keys())if(of(g)!==of(main)){let best=null;for(const i of used)if(of(i)===of(g)){const [x,y]=middle(i);for(const j of used)if(of(j)===of(main)){const [u,v]=middle(j),d=Math.hypot(x-u,y-v);if(!best||d<best.d)best={d,i,j};}}links.push([best.i,best.j,Math.max(1,best.d/size)*FINE]);group[of(g)]=of(main);}
 const index=new Map(used.map((i,k)=>[i,k])),cells=used.map(middle);
 return {size,cells,links:links.filter(([a,b])=>index.has(a)&&index.has(b)).map(([a,b,f])=>[index.get(a),index.get(b),f]),at(x,y){
  // The square under a point, or the closest one that is mostly copper: at the edge of a zone one may hold only a sliver of it.
  const col=Math.floor((x-x0)/size),row=Math.floor((y-y0)/size);let best=-1,least=Infinity;for(let j=Math.max(0,row-1);j<=Math.min(ny-1,row+1);j++)for(let i=Math.max(0,col-1);i<=Math.min(nx-1,col+1);i++){const k=j*nx+i;if(!index.has(k))continue;const [u,v]=middle(k),d=Math.hypot(u-x,v-y)+(filled[k]<FINE*FINE/2?size*2:0);if(d<least){least=d;best=index.get(k);}}
  if(best<0)cells.forEach(([u,v],k)=>{const d=Math.hypot(u-x,v-y);if(d<least){least=d;best=k;}});return best;
 }};
}

/** The copper of one net: its nodes, its pieces, which node each pad is, and which one the pin of a part that is in it. */
function copperOf(board,{tracks,vias,pads,zones}){
 const groups=new Groups(),cuts=new Map(),layers=board.layers,squares=layers.map(()=>new Squares()),where=new Map(),pieces=[];
 const at=(x,y,layer)=>{const k=`${layer},${Math.round(x*1e3)},${Math.round(y*1e3)}`;if(!where.has(k))where.set(k,groups.add(x,y,layer,1));return where.get(k);};
 for(const i of tracks){const t=board.tracks[i],m=t[4]/2;cuts.set(i,[[0,at(t[0],t[1],t[5])],[1,at(t[2],t[3],t[5])]]);squares[t[5]].put(i,Math.min(t[0],t[2])-m,Math.min(t[1],t[3])-m,Math.max(t[0],t[2])+m,Math.max(t[1],t[3])+m);}
 const cut=(i,t,node)=>{const list=cuts.get(i),l=Math.hypot(board.tracks[i][2]-board.tracks[i][0],board.tracks[i][3]-board.tracks[i][1]);if(t*l<1e-3)groups.join(node,list[0][1]);else if((1-t)*l<1e-3)groups.join(node,list[1][1]);else list.push([t,node]);};
 // The end of a track on another one, or two that cross. What counts is that their copper touches.
 for(const i of tracks){
  const t=board.tracks[i];for(const e of [0,1]){const x=t[2*e],y=t[2*e+1];const m=t[4]/2;for(const j of squares[t[5]].near(x-m,y-m,x+m,y+m))if(j!==i){const [s,d]=closest(board.tracks[j],x,y);if(d<=board.tracks[j][4]/2+m-1e-3)cut(j,s,cuts.get(i)[e][1]);}}
  for(const j of squares[t[5]].near(t[0],t[1],t[2],t[3]))if(j>i){const c=crossing(t,board.tracks[j]);if(c){const node=groups.add(t[0]+c[0]*(t[2]-t[0]),t[1]+c[0]*(t[3]-t[1]),t[5],1);cut(i,c[0],node);cut(j,c[1],node);}}
 }
 // A pad or a via takes every track that ends on it or that goes over it. `far` says how far a point is from its copper.
 const take=(node,layer,x,y,reach,far)=>{for(const i of squares[layer].near(x-reach,y-reach,x+reach,y+reach)){const t=board.tracks[i],list=cuts.get(i),on=(a,b)=>far(a,b)<=t[4]/2-1e-3,ends=[on(t[0],t[1]),on(t[2],t[3])];if(ends[0])groups.join(node,list[0][1]);if(ends[1])groups.join(node,list[1][1]);if(ends[0]||ends[1])continue;const [s]=closest(t,x,y),l=Math.hypot(t[2]-t[0],t[3]-t[1]),count=Math.min(200,Math.ceil(l/.2));let best=s,least=far(t[0]+s*(t[2]-t[0]),t[1]+s*(t[3]-t[1]));for(let k=1;k<count&&least>t[4]/2-1e-3;k++){const d=far(t[0]+k/count*(t[2]-t[0]),t[1]+k/count*(t[3]-t[1]));if(d<least){least=d;best=k/count;}}if(least<=t[4]/2-1e-3)cut(i,best,node);}};
 const onShapes=(x,y,shapes)=>shapes.reduce((least,s)=>least>0?Math.min(least,fromPolygon(x,y,s)):0,Infinity),shapesOf=new Map(),padNodes=new Map(),viaNodes=new Map(),around=layers.map(()=>new Squares());
 for(const i of pads){const p=board.pads[i],node=groups.add(p.x,p.y,p.on[0],3),shapes=padShapes(p),reach=Math.max(...shapes.flat().map(([x,y])=>Math.hypot(x-p.x,y-p.y)));padNodes.set(i,node);shapesOf.set(i,shapes);for(const l of p.on){take(node,l,p.x,p.y,reach,(x,y)=>onShapes(x,y,shapes));for(const j of around[l].near(p.x-reach,p.y-reach,p.x+reach,p.y+reach))if(groups.of(node)!==groups.of(padNodes.get(j))&&shapesOf.get(j).some(a=>shapes.some(b=>overlap(a,b))))groups.join(node,padNodes.get(j));around[l].put(i,p.x-reach,p.y-reach,p.x+reach,p.y+reach);}}
 // The pads of a part with the same number are one piece of its metal: the current of that pin comes in by all of them, each one as
 // much as the copper before it lets through, whatever their order in the file.
 const twins=new Map(),pins=new Map();for(const i of pads){const p=board.pads[i],k=p.part+'\n'+p.ref+'\n'+p.number;if(!p.number)continue;if(!twins.has(k))twins.set(k,[]);twins.get(k).push(i);}
 for(const list of twins.values())if(list.length>1){const at=k=>list.reduce((s,i)=>s+board.pads[i][k],0)/list.length,pin=groups.add(at('x'),at('y'),Math.min(...list.map(i=>board.pads[i].on[0])));for(const i of list){const {x,y,on:[l]}=board.pads[i];pins.set(i,pin);pieces.push({a:padNodes.get(i),b:pin,resistance:LEAD,length:0,width:Infinity,lead:i,from:l,to:l,line:[x,y,x,y]});}}
 const holes=layers.map(()=>new Squares());
 for(const i of vias){
  const [x,y,size,drill,from,to]=board.vias[i],r=size/2,nodes=[];for(let l=from;l<=to;l++){const node=nodes[l]=groups.add(x,y,l,2);take(node,l,x,y,r,(a,b)=>Math.max(0,Math.hypot(a-x,b-y)-r));for(const j of around[l].near(x-r,y-r,x+r,y+r))if(onShapes(x,y,shapesOf.get(j))<r)groups.join(node,padNodes.get(j));for(const j of holes[l].near(x-r,y-r,x+r,y+r)){const v=board.vias[j];if(Math.hypot(v[0]-x,v[1]-y)<r+v[2]/2)groups.join(node,viaNodes.get(j)[l]);}holes[l].put(i,x-r,y-r,x+r,y+r);}
  viaNodes.set(i,nodes);for(let l=from+1;l<=to;l++){const long=Math.abs(layers[l].depth-layers[l-1].depth)||.1;pieces.push({a:nodes[l-1],b:nodes[l],resistance:COPPER*long*1e3/(Math.PI*Math.max(.1,drill||size/2)*PLATING),length:long,width:Math.PI*Math.max(.1,drill||size/2),via:i,from:l-1,to:l,line:[x,y,x,y]});}
 }
 const midway=new Map();for(const k of zones)for(const [i,s]of board.zones[k].tracks)if(s!==0&&s!==1&&!midway.has(i+','+s)){const t=board.tracks[i],node=groups.add(t[0]+s*(t[2]-t[0]),t[1]+s*(t[3]-t[1]),t[5],1);midway.set(i+','+s,node);cut(i,s,node);}
 for(const i of tracks){const t=board.tracks[i],l=Math.hypot(t[2]-t[0],t[3]-t[1]),list=cuts.get(i).slice().sort((a,b)=>a[0]-b[0]);for(let k=1;k<list.length;k++){const share=(list[k][0]-list[k-1][0])*l;if(share<1e-6)groups.join(list[k][1],list[k-1][1]);else pieces.push({a:list[k-1][1],b:list[k][1],resistance:COPPER*share*1e3/(t[4]*layers[t[5]].thickness),length:share,width:t[4],track:i,from:t[5],to:t[5],line:[list[k-1][0],list[k][0]].flatMap(s=>[t[0]+s*(t[2]-t[0]),t[1]+s*(t[3]-t[1])])});}}
 // An island of a zone is a sheet: squares of it that pass current to their neighbours.
 const islands=[];
 for(const k of zones){
  const z=board.zones[k],contacts=new Map(),touch=(n,r,x,y,shapes)=>{const g=groups.of(n),before=contacts.get(g);if(!before||before.r<r)contacts.set(g,{r,x,y,shapes});};
  for(const i of z.pads){const p=board.pads[i];touch(padNodes.get(i),Math.sqrt(p.w*p.h/Math.PI),p.x,p.y,shapesOf.get(i));}
  for(const i of z.vias){const v=board.vias[i];touch(viaNodes.get(i)[z.layer],v[2]/2,v[0],v[1]);}
  for(const [i,s]of z.tracks){const t=board.tracks[i],node=s===0||s===1?cuts.get(i)[s][1]:midway.get(i+','+s);touch(node,t[4]/2,t[0]+s*(t[2]-t[0]),t[1]+s*(t[3]-t[1]));}
  const sheet=COPPER*1e3/layers[z.layer].thickness,squaresOf=sheetOf(z),cells=squaresOf.cells.map(([x,y])=>groups.add(x,y,z.layer));
  for(const [p,q,f]of squaresOf.links)pieces.push({a:cells[p],b:cells[q],resistance:sheet*f,length:squaresOf.size,width:squaresOf.size/f,zone:k,from:z.layer,to:z.layer,line:[...squaresOf.cells[p],...squaresOf.cells[q]]});
  for(const [g,c]of contacts){
   // A big pad sits on several squares; a small one squeezes the current that comes to it (Peaceman's radius of a square: a fifth of its side).
   const under=c.shapes&&c.r>squaresOf.size*.6?squaresOf.cells.flatMap(([x,y],i)=>c.shapes.some(s=>insidePolygon(x,y,s))?[i]:[]):[];
   if(under.length){for(const i of under)groups.join(g,cells[i]);continue;}
   const i=squaresOf.at(c.x,c.y),[x,y]=squaresOf.cells[i];pieces.push({a:g,b:cells[i],resistance:sheet/(2*Math.PI)*Math.max(.02,Math.log(.2*squaresOf.size/c.r)),length:Math.hypot(c.x-x,c.y-y),width:Infinity,zone:k,from:z.layer,to:z.layer,line:[c.x,c.y,x,y]});
  }
  // Two zones of one net that touch are the same copper.
  for(const other of islands)if(other.z.layer===z.layer){const [x,y]=z.points.find(([x,y])=>insidePolygon(x,y,other.z.points))||other.z.points.find(([x,y])=>insidePolygon(x,y,z.points))||crossed(z.points,other.z.points)||[];if(x!==undefined)groups.join(cells[squaresOf.at(x,y)],other.cells[other.squaresOf.at(x,y)]);}
  islands.push({z,cells,squaresOf});
 }
 const index=new Map(),node=n=>{const g=groups.of(n);if(!index.has(g))index.set(g,index.size);return index.get(g);};
 const list=pieces.map(p=>({...p,a:node(p.a),b:node(p.b)})).filter(p=>p.a!==p.b),padNode=new Map([...padNodes].map(([i,n])=>[i,node(n)])),pinNode=new Map([...padNodes].map(([i,n])=>[i,node(pins.get(i)??n)])),places=new Array(index.size);
 groups.places.forEach((place,i)=>{const n=index.get(groups.of(i));if(n!==undefined&&!(places[n]?.[3]>=place[3]))places[n]=place;});
 return {count:index.size,pieces:list,pads:padNode,pins:pinNode,places};
}

/** A network of resistances solved once and for all: from the currents that enter its nodes, the voltage of each one. The
 * nodes go out from the one with fewest neighbours on, which for tracks leaves almost nothing to fill in. */
export class ResistiveNet{
 constructor(count,pieces){
  this.count=count;this.pieces=pieces;const near=Array.from({length:count},()=>new Map());
  for(const {a,b,resistance}of pieces){const g=1/Math.max(1e-9,resistance);near[a].set(b,(near[a].get(b)||0)+g);near[b].set(a,(near[b].get(a)||0)+g);}
  this.cluster=new Int32Array(count).fill(-1);this.clusters=0;for(let i=0;i<count;i++)if(this.cluster[i]<0){const pending=[i];this.cluster[i]=this.clusters;while(pending.length)for(const j of near[pending.pop()].keys())if(this.cluster[j]<0){this.cluster[j]=this.clusters;pending.push(j);}this.clusters++;}
  const lists=[],put=i=>{(lists[near[i].size]||=[]).push(i);},gone=new Uint8Array(count),left=new Int32Array(this.clusters);for(let i=0;i<count;i++){put(i);left[this.cluster[i]]++;}
  this.order=[];for(let d=0;d<lists.length;){const i=lists[d]?.pop();if(i===undefined){d++;continue;}if(gone[i]||near[i].size!==d)continue;gone[i]=1;
   // The last one of each cluster is its reference.
   if(!--left[this.cluster[i]])continue;const links=[...near[i]];let sum=0;for(const [,g]of links)sum+=g;this.order.push({i,links,sum});
   for(const [j]of links)near[j].delete(i);for(let p=0;p<links.length;p++)for(let q=p+1;q<links.length;q++){const [a,g]=links[p],[b,h]=links[q],w=g*h/sum;near[a].set(b,(near[a].get(b)||0)+w);near[b].set(a,(near[b].get(a)||0)+w);}
   for(const [j]of links)put(j);d=Math.max(0,links.length-2);if(d>=lists.length)d=0;for(const [j]of links)d=Math.min(d,near[j].size);
  }
 }
 /** The voltages for the currents that enter each node. What enters a cluster has to come out of it. */
 solve(currents){const v=Float64Array.from(currents);for(const {i,links,sum}of this.order){const b=v[i]/sum;for(const [j,g]of links)v[j]+=b*g;}for(let k=0;k<this.count;k++)if(!this.order.length)v[k]=0;const last=new Float64Array(this.count),done=new Uint8Array(this.count);for(let k=this.order.length-1;k>=0;k--){const {i,links,sum}=this.order[k];let s=v[i];for(const [j,g]of links)s+=g*last[j];last[i]=s/sum;done[i]=1;}return last;}
 /** The resistance between every two of some nodes, or Infinity between clusters. */
 between(nodes){
  const n=nodes.length,Z=nodes.map(i=>{const b=new Float64Array(this.count);b[i]=1;const v=this.solve(b);return nodes.map(j=>v[j]);});
  return nodes.map((a,i)=>nodes.map((b,j)=>i===j?0:this.cluster[a]!==this.cluster[b]?Infinity:Math.max(0,Z[i][i]+Z[j][j]-Z[i][j]-Z[j][i])));
 }
 /** The current of each piece, from its first node to the second one. */
 flows(v){return this.pieces.map(({a,b,resistance})=>(v[a]-v[b])/Math.max(1e-9,resistance));}
}

/** Every net of a board, ready to be asked. They are made when somebody needs them. */
export class BoardTracks{
 constructor(board){
  this.board=board;this.made=new Map();this.parts=board.nets.map(()=>({tracks:[],vias:[],pads:[],zones:[]}));
  board.tracks.forEach((t,i)=>this.parts[t[6]].tracks.push(i));board.vias.forEach((v,i)=>this.parts[v[6]].vias.push(i));board.pads.forEach((p,i)=>this.parts[p.net].pads.push(i));board.zones.forEach((z,i)=>this.parts[z.net].zones.push(i));
 }
 /** Where each layer has copper of a zone, in squares of half a millimetre. */
 planes(){
  if(this.sheets)return this.sheets;const step=.5,sheets=this.board.layers.map(()=>new Set());
  for(const {layer,area,points}of this.board.zones){if(area<20)continue;let low=Infinity,high=-Infinity;for(const [,y]of points){low=Math.min(low,y);high=Math.max(high,y);}for(let r=Math.floor(low/step);r<=high/step;r++){const y=(r+.5)*step,cross=[];for(let i=0,j=points.length-1;i<points.length;j=i++){const [ax,ay]=points[j],[bx,by]=points[i];if(ay>y!==by>y)cross.push(ax+(y-ay)*(bx-ax)/(by-ay));}cross.sort((a,b)=>a-b);for(let k=0;k+1<cross.length;k+=2)for(let c=Math.ceil(cross[k]/step-.5);c<=cross[k+1]/step-.5;c++)sheets[layer].add(r*65536+c);}}
  return this.sheets=sheets;
 }
 /** The layer with a plane under or over a point of another one, the closest of them; -1 if there is none. */
 planeAt(layer,x,y){const key=Math.floor(y/.5)*65536+Math.floor(x/.5),{layers}=this.board;let best=-1,least=Infinity;this.planes().forEach((s,l)=>{const d=Math.abs(layers[l].depth-layers[layer].depth);if(l!==layer&&d<least&&s.has(key)){least=d;best=l;}});return best;}
 /** The first layer with a plane at a point, from one on towards the top (-1) or the bottom (1); -1 if there is none. */
 planeFrom(layer,x,y,step){const key=Math.floor(y/.5)*65536+Math.floor(x/.5),sheets=this.planes();for(let l=layer;l>=0&&l<sheets.length;l+=step)if(sheets[l].has(key))return l;return -1;}
 /** How far the plane is from a stretch of track, between their faces; 0 when it has none. */
 above(piece){if(piece.above===undefined){const [x1,y1,x2,y2]=piece.line,layer=this.board.tracks[piece.track][5],l=this.planeAt(layer,(x1+x2)/2,(y1+y2)/2),{layers}=this.board;piece.above=l<0?0:Math.max(.02,Math.abs(layers[l].depth-layers[layer].depth)-(layers[l].thickness+layers[layer].thickness)/2);}return piece.above;}
 net(k){if(!this.made.has(k)){const {count,pieces,pads,pins,places}=copperOf(this.board,this.parts[k]);this.made.set(k,{pieces,pads,pins,places,network:new ResistiveNet(count,pieces)});}return this.made.get(k);}
}
