// Draws a circuit that is known only by its connections: where each part goes, which way it points and the
// wires between them. It is what an assistant, a script or a netlist needs, since none of them has a drawing.
//
// A part goes next to the ones it connects to, so that most wires come out straight. Then every wire takes the
// cheapest way around the parts. Grounds and supplies are a symbol at each terminal, as in any schematic.
import {makeComponent,pins,gateTypes} from './catalog.mjs';
import {componentBounds} from './labels.mjs';
import {netFlag} from './symbol-layout.mjs';

const STEP=10;
// How many places are tried for the parts of a circuit before settling for the best drawing so far.
const EFFORT=160000;
// Right, down, left and up: the four ways in which a wire goes and a terminal points.
const DX=[1,0,-1,0],DY=[0,1,0,-1];

// ---- How each net is drawn --------------------------------------------------------------------------------
const supplyName=/^[+-]?(?:\d+(?:[.,]\d+)?V\d*|V(?:CC|DD|EE|SS|BAT|BUS)\w{0,3}|V[+-])$/i,negative=/^-|^VEE|^VSS|^V-$/i;
const steady=new Set(['dc','battery','cell','solarcell']);
/** What joins the terminals of each net: `ground`, `high` and `low` have a symbol at each terminal; `wire`, wires.
 * `items` are {c, nets}, with the name of the net of each terminal, or nothing where there is none. */
export function netKinds(items){
 const nets=new Map();
 items.forEach((item,i)=>item.nets.forEach((name,terminal)=>{if(!name)return;if(!nets.has(name))nets.set(name,{name,kind:'wire',ends:[]});nets.get(name).ends.push({i,terminal});}));
 // A net that a source holds at a voltage is a supply, whatever its name is.
 const supplies=new Map();for(const {c,nets:own}of items)if(steady.has(c.type)){const at=own.indexOf('GND');if(at>=0&&own[1-at])supplies.set(own[1-at],at===1?'high':'low');}
 for(const net of nets.values()){
  if(net.name==='GND'){net.kind='ground';net.side='low';continue;}
  if(supplies.has(net.name)||supplyName.test(net.name))net.side=supplies.get(net.name)||(negative.test(net.name)?'low':'high');
  // VCC is a mark wherever it goes; an input that only happens to be fed by a source is wired while it is short.
  if(net.side&&net.ends.length>(supplyName.test(net.name)?2:3))net.kind=net.side;else if(net.ends.length>8)net.kind='high';
 }
 // With many connections, names read better than long wires: what goes to many places is only named.
 const wires=()=>[...nets.values()].filter(n=>n.kind==='wire').reduce((s,n)=>s+n.ends.length-1,0);
 for(const most of [6,5,4,3])if(wires()>110)for(const net of nets.values())if(net.kind==='wire'&&net.ends.length>=most)net.kind='high';
 return nets;
}

// ---- Placing ----------------------------------------------------------------------------------------------
/** The ways in which a part may be turned, with what each one costs: words and signals read from left to right. */
function turns(c,count){
 const flat=list=>list.map(([rotation,mirror=false,price=0])=>({rotation,mirror,price}));
 if(c.type==='note'||count===1)return flat([[0]]);
 if(count===2&&!['motor','lcd1602'].includes(c.type))return flat([[0],[90],[180,false,2],[270,false,2]]);
 if(gateTypes.includes(c.type))return flat([[0],[0,true,60]]);
 const list=pins({...c,x:0,y:0,rotation:0,mirror:false}),has=(x,y)=>list.some(p=>p.x===x&&p.y===y);
 // Transistors: control on one side, and the current from top to bottom. In those of type P it goes in by the
 // emitter or the source, which is then above.
 if(count===3&&has(0,-50)&&has(0,50))return flat(/^(pnp|pmos)/.test(c.type)?[[180,true],[180,false,14],[0,false,90],[0,true,104]]:[[0],[0,true,14],[180,true,90],[180,false,104]]);
 if(['opamp','comparator'].includes(c.type))return flat([[0],[180,true,4],[0,true,50],[180,false,54]]);
 if(c.type==='pot')return flat([[0],[90,false,4],[270,false,4],[180,false,8]]);
 // A chip keeps its first terminal on the left, as in its data sheet.
 return flat([[0],[0,true,count<=5?50:count<=8?120:500]]);
}
const leadOf=(p,b)=>{const gaps=[b.x+b.w-p.x,b.y+b.h-p.y,p.x-b.x,p.y-b.y];return gaps.indexOf(Math.min(...gaps));};
/** A part turned one way: where its terminals are, where they point to and the room it needs with its symbols. */
function poses(item,nets,fixedTurn){
 const {c}=item,count=pins({...c,x:0,y:0}).length,feeds=steady.has(c.type)&&item.nets.includes('GND');
 // The source of a negative supply also stands on its ground, with the name above.
 const upper=(n,what)=>!n?'':feeds&&n!=='GND'&&nets.get(n)[what]==='low'?'high':nets.get(n)[what],marks=item.nets.map(n=>upper(n,'kind')),sides=item.nets.map(n=>upper(n,'side'));
 const list=fixedTurn?[{rotation:c.rotation||0,mirror:!!c.mirror,price:0}]:turns(c,count);
 return list.map(({rotation,mirror,price})=>{
  const at={...c,x:0,y:0,rotation,mirror},ends=pins(at),b=componentBounds(at),leads=ends.map(p=>leadOf(p,b)),many=count>4;
  // The words go above a part that lies down, and to the right of one that stands.
  const lying=count===2&&rotation%180===0,room=side=>many?14+7*Math.min(12,leads.filter((l,i)=>l===side&&item.nets[i]).length):12;
  const boxes=[[b.x-room(2),b.y-room(3)-(many?14:0),b.x+b.w+room(0),b.y+b.h+room(1)]];if(count>1&&!many)boxes.push(lying?[-32,b.y-34,40,b.y]:[b.x+b.w,-20,b.x+b.w+58,20]);
  // The current comes down from the supply to the ground: that is how a schematic is read.
  if(!many)sides.forEach((side,i)=>{const along=side==='low'?1:3;if(side)price+=leads[i]===along?0:(leads[i]%2?280:170)/(marks[i]==='wire'?2:1);});
  marks.forEach((mark,i)=>{
   if(!mark||mark==='wire')return;const {x,y}=ends[i],lead=leads[i],down=mark!=='high',along=down?1:3,sign=down?1:-1,half=down?22:32;
   const x0=lead%2===0?x+DX[lead]*24:lead===along?x:x-40,far=y+sign*60;boxes.push([x0-half,Math.min(y-6*sign,far),x0+half,Math.max(y-6*sign,far)]);
  });
  return {rotation,mirror,price,x:ends.map(p=>p.x),y:ends.map(p=>p.y),leads,boxes};
 });
}
// A wire leaves a terminal along its lead: to reach what is behind, it has to go around.
const around=(dx,dy,lead)=>{const ahead=dx*DX[lead]+dy*DY[lead];return ahead>0?0:ahead===0?14:44+Math.min(90,-ahead);};
const outputs=/^(?:OUT|VOUT|[1-9]?[QY]\d*|SW)$/,sources=new Set(['ac','pulse','clock','funcgen','pwl','logic','threephase','mains',...steady,'current']);

/** Gives a place to each part that has none, and leaves it in its component. A part that comes with `fixed`
 * stays where it is; one with `turned` keeps its turn. No part goes over `walls`, the wires that are there. */
export function placeParts(items,nets,terminalName=()=>'',walls=[]){
 const wired=[...nets.values()].filter(n=>n.kind==='wire'&&n.ends.length>1),places=items.map(()=>null),all=items.map(item=>poses(item,nets,item.fixed||item.turned));
 const netsOf=items.map((_,i)=>wired.filter(n=>n.ends.some(e=>e.i===i))),drives=items.map(({c,nets:own})=>own.map((_,t)=>sources.has(c.type)?t===0||c.type==='logic'||c.type==='threephase':outputs.test(terminalName(c,t))));
 items.forEach((item,i)=>{if(item.fixed)places[i]={x:item.c.x,y:item.c.y,pose:all[i][0]};});
 for(const [a,b]of walls)places.push({x:(a.x+b.x)/2,y:(a.y+b.y)/2,wall:[Math.min(a.x,b.x)-4,Math.min(a.y,b.y)-4,Math.max(a.x,b.x)+4,Math.max(a.y,b.y)+4]});
 const xs=[],ys=[],leads=[],drive=[];
 // The length of a net as its wires will go: from terminal to terminal, by the closest one.
 const lengthOf=(net,i,x,y,pose)=>{
  let n=0;for(const e of net.ends){const at=e.i===i?null:places[e.i];if(e.i!==i&&!at)continue;const p=at?at.pose:pose;xs[n]=(at?at.x:x)+p.x[e.terminal];ys[n]=(at?at.y:y)+p.y[e.terminal];leads[n]=p.leads[e.terminal];drive[n]=drives[e.i][e.terminal];n++;}
  if(n<2)return 0;
  const best=new Array(n).fill(Infinity),done=new Array(n).fill(false);let total=0,k=0;done[0]=true;
  for(let step=1;step<n;step++){
   let next=-1;for(let j=0;j<n;j++){
    if(done[j])continue;const dx=xs[j]-xs[k],dy=ys[j]-ys[k];let cost=Math.abs(dx)+Math.abs(dy)+(dx&&dy?26:0)+around(dx,dy,leads[k])+around(-dx,-dy,leads[j]);
    // Signals go to the right.
    if(drive[k]!==drive[j]){const forward=drive[k]?dx:-dx;if(forward<0)cost+=20-.4*forward;}
    if(cost<best[j])best[j]=cost;if(next<0||best[j]<best[next])next=j;
   }
   total+=best[next];done[next]=true;k=next;
  }
  return total;
 };
 const crowding=(i,x,y,pose)=>{
  let cost=0;for(let j=0;j<places.length;j++){const at=j===i?null:places[j];if(!at||!at.wall&&(Math.abs(at.x-x)>900||Math.abs(at.y-y)>900))continue;
   if(at.wall){for(const a of pose.boxes)if(x+a[0]<at.wall[2]&&x+a[2]>at.wall[0]&&y+a[1]<at.wall[3]&&y+a[3]>at.wall[1])cost+=300;continue;}
   for(const a of pose.boxes)for(const b of at.pose.boxes){const w=Math.min(x+a[2],at.x+b[2])-Math.max(x+a[0],at.x+b[0]);if(w<=0)continue;const h=Math.min(y+a[3],at.y+b[3])-Math.max(y+a[1],at.y+b[1]);if(h>0)cost+=260+9*Math.min(w,h);}}
  return cost;
 };
 let work=0;
 const costOf=(i,x,y,pose,limit=Infinity)=>{work++;let cost=pose.price;for(const net of netsOf[i]){cost+=lengthOf(net,i,x,y,pose);if(cost>=limit)return cost;}return cost+crowding(i,x,y,pose);};
 const gaps=[40,60,80,100,130,170,220,300],slides=[0,20,-20,40,-40,60,-60,90,-90,130,-130,180,-180];
 /** The best place of a part next to what it connects to. */
 const settle=i=>{
  const now=places[i];let best=now?{...now,cost:costOf(i,now.x,now.y,now.pose)}:null;places[i]=null;const seen=new Set();
  for(const pose of all[i])for(const net of netsOf[i])for(const mine of net.ends){
   if(mine.i!==i)continue;let near=0;
   for(const other of net.ends){
    const at=other.i===i?null:places[other.i];if(!at||++near>5)continue;
    const qx=at.x+at.pose.x[other.terminal],qy=at.y+at.pose.y[other.terminal],lead=at.pose.leads[other.terminal];
    for(const way of [lead,(lead+1)%4,(lead+3)%4,(lead+2)%4])for(const gap of gaps)for(const slide of way===lead?slides:[0,40,-40]){
     const x=qx+DX[way]*gap+DY[way]*slide-pose.x[mine.terminal],y=qy+DY[way]*gap+DX[way]*slide-pose.y[mine.terminal],key=pose.rotation+(pose.mirror?1000:0)+'|'+x+'|'+y;if(seen.has(key))continue;seen.add(key);
     const cost=costOf(i,x,y,pose,best?best.cost:Infinity);if(!best||cost<best.cost-1e-9)best={x,y,pose,cost};
    }
   }
  }
  places[i]=best;return best;
 };
 // Parts joined by wires form a group; each group is drawn on its own and they go side by side.
 const group=items.map((_,i)=>i),find=i=>{while(group[i]!==i)i=group[i]=group[group[i]];return i;};for(const net of wired)for(const e of net.ends)group[find(e.i)]=find(net.ends[0].i);
 const groups=new Map();items.forEach((_,i)=>{const k=find(i);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(i);});
 const signal=i=>items[i].c.type&&sources.has(items[i].c.type)?steady.has(items[i].c.type)||items[i].c.type==='current'?1:2:0;
 const build=(list,seed)=>{
  for(const i of list)places[i]=null;places[seed]={x:0,y:0,pose:all[seed].reduce((a,b)=>b.price<a.price?b:a)};const left=new Set(list);left.delete(seed);
  while(left.size){
   let next=-1,score=-1;for(const i of left){let near=0,total=0;for(const net of netsOf[i]){total++;const placed=net.ends.filter(e=>places[e.i]).length;if(placed)near+=1+1/net.ends.length;}const s=near/(total+.5)+near*.2;if(near&&s>score){score=s;next=i;}}
   left.delete(next);settle(next);
  }
  for(let pass=0,most=list.length<40?6:3;pass<most;pass++){let moved=false;for(const i of list){const before=places[i],after=settle(i);if(after.x!==before.x||after.y!==before.y||after.pose!==before.pose)moved=true;}if(!moved)break;}
  let cost=0;for(const net of new Set(list.flatMap(i=>netsOf[i])))cost+=lengthOf(net,-1,0,0,null);for(const i of list)cost+=places[i].pose.price+crowding(i,places[i].x,places[i].y,places[i].pose)/2;
  return cost;
 };
 const area=list=>{const out=[Infinity,Infinity,-Infinity,-Infinity];for(const i of list){const {x,y,pose}=places[i];for(const b of pose.boxes){out[0]=Math.min(out[0],x+b[0]);out[1]=Math.min(out[1],y+b[1]);out[2]=Math.max(out[2],x+b[2]);out[3]=Math.max(out[3],y+b[3]);}}return out;};
 const free=[...groups.values()].filter(list=>!list.some(i=>items[i].fixed)),held=[...groups.values()].filter(list=>list.some(i=>items[i].fixed));
 // What joins a drawing that already exists goes next to it.
 for(const list of held){
  const left=new Set(list.filter(i=>!items[i].fixed));while(left.size){let next=[...left].find(i=>netsOf[i].some(n=>n.ends.some(e=>places[e.i])));if(next===undefined)break;left.delete(next);settle(next);}
  for(let pass=0;pass<4;pass++)for(const i of list)if(!items[i].fixed)settle(i);
 }
 const drawn=[],loose=free.reduce((n,list)=>n+list.length,0);
 for(const list of free){
  const degree=i=>netsOf[i].length,first=(...by)=>[...list].sort((a,b)=>by.reduce((r,f)=>r||f(b)-f(a),0))[0],seeds=[...new Set([first(signal,degree),...(list.length<40?[first(degree),first(i=>-signal(i),degree),...list]:[])])];
  // What comes out depends on the part that it starts with: the more of them are tried, the better, as long as it is quick.
  let best=null;work=0;for(const [n,seed]of seeds.entries()){if(n>2&&work>EFFORT*list.length/loose)break;const cost=build(list,seed);if(!best||cost<best.cost)best={cost,at:list.map(i=>places[i])};}
  // Out of the way of the next group, until all of them have their row.
  list.forEach((i,k)=>{places[i]=best.at[k];});drawn.push({list,box:area(list),at:best.at});for(const i of list)places[i]=null;
 }
 for(const {list,at}of drawn)list.forEach((i,k)=>{places[i]=at[k];});
 // Rows of groups, the largest first and the loose parts at the end.
 const taken=held.length?area(items.map((_,i)=>i).filter(i=>places[i]&&!free.some(l=>l.includes(i)))):null,surface=drawn.reduce((s,g)=>s+(g.box[2]-g.box[0]+40)*(g.box[3]-g.box[1]+40),0),wide=Math.max(taken?taken[2]-taken[0]:0,900,Math.sqrt(surface)*1.45);
 let x=0,y=taken?taken[3]+60:0,tall=0;const left0=taken?taken[0]:0;
 for(const {list,box}of drawn.sort((a,b)=>(b.list.length>1)-(a.list.length>1)||b.list.length-a.list.length)){
  const w=box[2]-box[0],h=box[3]-box[1];if(x&&x+w>wide){x=0;y+=tall+40;tall=0;}
  const dx=Math.ceil((left0+x-box[0])/20)*20,dy=Math.ceil((y-box[1])/20)*20;for(const i of list)places[i]={...places[i],x:places[i].x+dx,y:places[i].y+dy};x+=w+50;tall=Math.max(tall,h);
 }
 items.forEach((item,i)=>{if(item.fixed)return;const {x,y,pose}=places[i],c=item.c;c.x=x;c.y=y;c.rotation=pose.rotation;if(pose.mirror)c.mirror=true;else delete c.mirror;});
}

// ---- Wiring -----------------------------------------------------------------------------------------------
/** The sheet as squares of a grid: what covers each one, and which net goes through it, level or upright. */
class Sheet{
 constructor(box){
  this.x=Math.floor(box[0]/STEP)*STEP-260;this.y=Math.floor(box[1]/STEP)*STEP-260;this.w=Math.ceil((box[2]-this.x)/STEP)+27;this.h=Math.ceil((box[3]-this.y)/STEP)+27;
  const n=this.w*this.h;this.solid=new Uint8Array(n);this.dear=new Float32Array(n);this.front=new Int32Array(n);this.own=new Int32Array(n);this.level=new Int32Array(n);this.upright=new Int32Array(n);this.corner=new Int32Array(n);
  this.cost=new Float32Array(4*n);this.from=new Int32Array(4*n);this.seen=new Int32Array(4*n);this.done=new Int32Array(4*n);this.start=new Int32Array(n);this.straight=new Int32Array(n);this.turn=0;this.boxes=[];this.lanes=new Map();this.used=new Set();
 }
 at(x,y){return Math.round((y-this.y)/STEP)*this.w+Math.round((x-this.x)/STEP);}
 point(k){const i=k%this.w;return {x:this.x+i*STEP,y:this.y+(k-i)/this.w*STEP};}
 /** Every square that a box covers. */
 cover([x0,y0,x1,y1],visit){for(let j=Math.max(0,Math.ceil((y0-this.y)/STEP));j<=Math.min(this.h-1,Math.floor((y1-this.y)/STEP));j++)for(let i=Math.max(0,Math.ceil((x0-this.x)/STEP));i<=Math.min(this.w-1,Math.floor((x1-this.x)/STEP));i++)if(visit(j*this.w+i)===false)return false;return true;}
 block(box){this.cover(box,k=>{this.solid[k]=1;});this.boxes.push(box);}
 /** The cheapest path of a net from some squares to one that serves as its end, or null within the limit. A wire
  * leaves a terminal along its lead; from a small part, also to the sides. */
 search(net,from,goal,limit,targets=null){
  const {w,h,solid,dear,own,level,upright,corner,cost,seen}=this,turn=++this.turn,step=[1,w,-1,-w],keys=[],states=[];
  // Knowing where it goes, it looks that way first: no path is shorter than the straight one.
  const ends=targets&&targets.length<=12?targets.map(k=>[k%w,Math.floor(k/w)]):null,least=k=>{if(!ends)return 0;const x=k%w,y=(k-x)/w;let best=Infinity;for(const [a,b]of ends){const d=Math.abs(a-x)+Math.abs(b-y);if(d<best)best=d;}return best;};
  const push=(price,s)=>{const key=price+least(s>>2);let i=keys.length;keys.push(key);states.push(s);while(i){const up=i-1>>1;if(keys[up]<=key)break;keys[i]=keys[up];states[i]=states[up];i=up;}keys[i]=key;states[i]=s;};
  const pop=()=>{const top=states[0],key=keys.pop(),s=states.pop(),n=keys.length;if(n){let i=0;for(;;){let j=2*i+1;if(j>=n)break;if(j+1<n&&keys[j+1]<keys[j])j++;if(key<=keys[j])break;keys[i]=keys[j];states[i]=states[j];i=j;}keys[i]=key;states[i]=s;}return top;};
  // A corner on a crossing would join both wires: no path starts or ends there.
  const crossed=k=>level[k]&&level[k]!==net||upright[k]&&upright[k]!==net;
  for(const {k,lead,small}of from){if(crossed(k))continue;this.start[k]=turn;if(lead!==undefined)this.straight[k]=turn;for(let d=0;d<4;d++){if(lead!==undefined&&d!==lead&&(!small||(d+2)%4===lead))continue;const s=4*k+d,price=lead===undefined||d===lead?0:4;seen[s]=turn;cost[s]=price;this.from[s]=-1;push(price,s);}}
  const done=this.done;
  while(keys.length){
   const s=pop();if(done[s]===turn)continue;done[s]=turn;const price=cost[s];if(price>limit)return null;const k=s>>2,d=s&3,x=k%w,y=(k-x)/w;
   if(this.start[k]!==turn&&!crossed(k)&&goal(k,d)){const path=[k];for(let q=this.from[s];q>=0;q=this.from[q])path.push(q>>2);return path.reverse();}
   for(let e=0;e<4;e++){
    if((e+2)%4===d||e!==d&&this.straight[k]===turn)continue;if(e!==d&&(level[k]&&level[k]!==net||upright[k]&&upright[k]!==net))continue;
    const nx=x+DX[e],ny=y+DY[e];if(nx<3||ny<3||nx>=w-3||ny>=h-3)continue;const n=k+step[e];
    if(own[n]&&own[n]!==net||solid[n]&&!own[n]||corner[n]&&corner[n]!==net)continue;
    const along=e%2?upright:level,across=e%2?level:upright;if(along[n]&&along[n]!==net)continue;
    let next=price+1+dear[n]+(this.front[n]&&this.front[n]!==net?9:0);if(across[n]&&across[n]!==net)next+=14;const beside=e%2?1:w;if(along[n+beside]&&along[n+beside]!==net)next+=3;if(along[n-beside]&&along[n-beside]!==net)next+=3;if(e!==d)next+=6;
    const t=4*n+e;if(seen[t]!==turn||next<cost[t]){seen[t]=turn;cost[t]=next;this.from[t]=s;push(next,t);}
   }
  }
  return null;
 }
 /** Leaves a path as a wire of the net; its corners are the only places where another wire may not cross. */
 draw(net,path){
  const points=[];this.used.add(path[0]);this.used.add(path.at(-1));
  path.forEach((k,i)=>{if(i){const map=Math.abs(k-path[i-1])===1?this.level:this.upright;map[k]=map[path[i-1]]=net;}if(!i||i===path.length-1||path[i]-path[i-1]!==path[i+1]-path[i])points.push(k);});
  for(const k of points)this.corner[k]=net;return points.map(k=>this.point(k));
 }
 /** Notes a wire that exists; the answer is every square that it goes through. Of a wire that only counts
  * `inside`, a real cable, the ends stay free: they belong to what is joined there. */
 mark(net,points,inside=false){const cells=new Set();for(let i=1;i<points.length;i++){let k=this.at(points[i-1].x,points[i-1].y);const end=this.at(points[i].x,points[i].y),level=points[i].y===points[i-1].y,step=level?Math.sign(end-k):Math.sign(end-k)*this.w,map=level?this.level:this.upright;for(map[k]=net,cells.add(k);k!==end;map[k]=net,cells.add(k))k+=step;}for(const p of points)this.corner[this.at(p.x,p.y)]=net;if(inside)for(const p of [points[0],points.at(-1)]){const k=this.at(p.x,p.y);this.level[k]=this.upright[k]=this.corner[k]=0;}return cells;}
}
const reaches=(end,way)=>end.small?way!==end.lead:way===(end.lead+2)%4;
/** What a part covers for a wire: its drawing without the terminals, which stick out of it. */
function body(c,ends,leads){
 const b=componentBounds(c),box=[b.x,b.y,b.x+b.w,b.y+b.h];if(ends.length===2){const upright=(c.rotation||0)%180===90,half=Math.min(26,(upright?b.w:b.h)/2+3);return upright?[c.x-half,c.y-40,c.x+half,c.y+40]:[c.x-40,c.y-half,c.x+40,c.y+half];}
 ends.forEach((p,i)=>{const d=leads[i];if(d===0)box[2]=Math.min(box[2],p.x-7);if(d===1)box[3]=Math.min(box[3],p.y-7);if(d===2)box[0]=Math.max(box[0],p.x+7);if(d===3)box[1]=Math.max(box[1],p.y+7);});return box;
}
/** The wires, the grounds and the names of the nets, for parts that already have a place. Wires that exist are
 * given with the net they belong to, and `pieces` says of a net what is already joined: only what is missing is
 * drawn. The answer says which nets found no way. */
export function wireParts(items,nets,{wires=[],pieces=new Map(),skip=()=>false,label=()=>true,components=items.map(i=>i.c),tries=12}={}){
 const boxes=[],shapes=items.map(({c})=>{const ends=pins(c),b=componentBounds(c);boxes.push([b.x,b.y,b.x+b.w,b.y+b.h]);return {c,ends,leads:ends.map(p=>leadOf(p,b)),b};});for(const w of wires)for(const p of w.points)boxes.push([p.x,p.y,p.x,p.y]);
 const area=boxes.reduce((a,b)=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])],[Infinity,Infinity,-Infinity,-Infinity]),ids=new Map(),idOf=name=>{if(!ids.has(name))ids.set(name,ids.size+1);return ids.get(name);};
 const pending=[...nets.values()].filter(n=>!skip(n)),first=[];let best=null;
 const attempt=()=>{
  const sheet=new Sheet(area),out={components:[],wires:[],failed:[]},ends=new Map(),endAt=new Map(),everyone=[...components];let current='';
  shapes.forEach(({c,ends:list,leads,b},i)=>{
   if(c.type==='note')return;const box=body(c,list,leads);sheet.block(box);sheet.cover([b.x,b.y,b.x+b.w,b.y+b.h],k=>{sheet.dear[k]+=2;});
   // Room for the words of the part, and for the first steps of each terminal.
   if(list.length===2)sheet.cover((c.rotation||0)%180===90?[c.x+20,c.y-20,c.x+80,c.y+20]:[c.x-40,c.y-56,c.x+40,c.y-16],k=>{sheet.dear[k]+=3;});
   list.forEach((p,t)=>{
    if(p.key!==undefined)return;const k=sheet.at(p.x,p.y),name=items[i].nets[t],lead=leads[t];sheet.own[k]=name?idOf(name):-(i*2000+t+1);if(!name)return;
    for(let s=1;s<=3;s++){const e=k+s*(DX[lead]+DY[lead]*sheet.w);if(!sheet.own[e]&&!sheet.front[e])sheet.front[e]=idOf(name);}
    if(list.length>=8&&lead%2===0)for(let s=1;s<=9;s++){const e=k+s*DX[lead];sheet.lanes.set(e,[...(sheet.lanes.get(e)||[]),k]);}
    if(!ends.has(name))ends.set(name,[]);const end={k,lead,i,small:list.length<=4};ends.get(name).push(end);endAt.set(c.id+':'+t,end);
   });
  });
  const cells=new Map(wires.map(w=>[w,sheet.mark(idOf(w.net),w.points,w.inside)]));
  /** What each net has on the sheet: terminals on their own, or pieces that are already joined. */
  const piecesOf=net=>pieces.get(net.name)?.map(p=>({cells:[...new Set(p.wires.flatMap(w=>[...cells.get(w)]))],ends:p.ends.map(key=>endAt.get(key)).filter(Boolean),named:p.named}))||(ends.get(net.name)||[]).map(end=>({cells:[],ends:[end],named:false}));
  const spread=p=>[...p.cells.map(k=>({k})),...p.ends],spotsOf=tree=>{const on=tree.filter(t=>t.lead===undefined);return on.length?on:tree;};
  /** Ends a net in a symbol, a ground or its name, near the squares it already has. */
  const finish=(net,from,limit=400)=>{
   const id=idOf(net.name),ground=net.kind==='ground',wide=netFlag({net:net.name}).w,half=wide/2+6;let spot=null;
   // A name goes above its wire or below; next to a chip, whose terminals are close together, in line with it.
   const chip=from.some(f=>f.small===false),ways=ground?[1]:net.kind==='low'?[1,3]:[3,1];
   const fits=(k,d)=>{
    if(sheet.level[k]&&sheet.level[k]!==id||sheet.upright[k]&&sheet.upright[k]!==id)return false;const {x,y}=sheet.point(k);
    for(const way of ground?ways:chip&&d%2===0?[d,...ways]:[...ways,0,2]){
     if(d>=0&&(way+2)%4===d)continue;const level=way%2===0,box=ground?[x-20,y+4,x+20,y+40]:way===3?[x-half,y-44,x+half,y-4]:way===1?[x-half,y+4,x+half,y+44]:way===0?[x+4,y-9,x+24+wide,y+9]:[x-24-wide,y-9,x-4,y+9];
     if(sheet.boxes.some(o=>box[0]<o[2]+6&&box[2]+6>o[0]&&box[1]<o[3]+(level?1:4)&&box[3]+(level?1:4)>o[1]))continue;
     if(sheet.cover(box,q=>!(sheet.level[q]||sheet.upright[q]||sheet.own[q]||(sheet.lanes.get(q)||[]).some(p=>!sheet.used.has(p)&&!from.some(f=>f.k===p))))){spot={way,box,x,y};return true;}
    }
    return false;
   };
   let path=null;for(const {k,lead}of from)if(lead===undefined&&fits(k,-1)){path=[k];break;}
   path??=sheet.search(id,from,fits,limit);if(!path){out.failed.push(current);return false;}
   if(path.length>1)out.wires.push({net:net.name,points:sheet.draw(id,path)});sheet.corner[path.at(-1)]=id;sheet.block(spot.box);
   const c=makeComponent(ground?'ground':'netlabel',spot.x+30*DX[spot.way],spot.y+30*DY[spot.way],everyone);if(!ground){c.net=net.name;c.rotation=(spot.way*90+90)%360;}everyone.push(c);out.components.push(c);return true;
  };
  const tasks=[],late=[];
  for(const net of pending){
   const list=ends.get(net.name)||[],id=idOf(net.name),name=label(net);if(!list.length)continue;
   if(net.kind!=='wire'&&pieces.has(net.name)){for(const p of piecesOf(net))if(!p.named)tasks.push({key:net.name+'#'+(p.ends[0]?.k??p.cells[0]),far:0,run:()=>finish(net,spotsOf(spread(p)))});continue;}
   if(net.kind!=='wire'){
    // Terminals of the same part next to each other share a symbol.
    const together=[];for(const end of list){const near=together.find(g=>g.some(q=>q.i===end.i&&q.lead===end.lead&&end.lead%2===0&&Math.abs(q.k-end.k)<=2*sheet.w));if(near)near.push(end);else together.push([end]);}
    for(const g of together)tasks.push({key:net.name+'#'+g[0].k,far:0,run(){
     let tree=[g[0]],grown=false;for(const o of g.slice(1)){const path=sheet.search(id,grown?tree.map(t=>({k:t.k})):tree,(k,d)=>k===o.k&&reaches(o,d),120,[o.k]);if(!path){finish(net,[o]);continue;}out.wires.push({net:net.name,points:sheet.draw(id,path)});tree=tree.concat(path.map(k=>({k})));grown=true;}
     finish(net,grown?tree.filter(t=>t.lead===undefined):tree);
    }});
    continue;
   }
   const cols=list.map(e=>e.k%sheet.w),rows=list.map(e=>Math.floor(e.k/sheet.w)),far=Math.max(...cols)-Math.min(...cols)+Math.max(...rows)-Math.min(...rows);
   tasks.push({key:net.name,far,run(){
    const open=piecesOf(net),single=open.length===1&&!open[0].cells.length&&open[0].ends.length===1;let split=false,named=!name||open.some(p=>p.named);
    while(open.length){
     const first=open.shift(),tree=spread(first);let own=first.named;
     while(open.length){
      const targets=new Map();for(const p of open){for(const k of p.cells)targets.set(k,{p});for(const end of p.ends)targets.set(end.k,{p,end});}
      const path=sheet.search(id,tree,(k,d)=>{const t=targets.get(k);return !!t&&(!t.end||reaches(t.end,d));},260,[...targets.keys()]);if(!path)break;
      const {p}=targets.get(path.at(-1));out.wires.push({net:net.name,points:sheet.draw(id,path)});open.splice(open.indexOf(p),1);tree.push(...path.map(k=>({k})),...spread(p));own||=p.named;
     }
     // Two pieces that found no way between them are one net by its name.
     if(open.length)split=true;const spots=spotsOf(tree);if(split&&!own||single&&!named){finish(net,spots);named=true;}
     // A name fits anywhere along its wire, so it waits until everything else has its place.
     else if(!named&&!split){named=true;late.push({key:net.name,run:()=>finish(net,spots)});}
    }
   }});
  }
  tasks.sort((a,b)=>a.far-b.far);const rank=t=>{const i=first.indexOf(t.key);return i<0?first.length:i;};tasks.sort((a,b)=>rank(a)-rank(b));
  for(const list of [tasks,late])for(const task of list){current=task.key;task.run();}
  return out;
 };
 // What found no way goes first the next time, while that helps.
 for(let n=0,idle=0;n<tries&&idle<3;n++){const out=attempt();if(!best||out.failed.length<best.failed.length){best=out;idle=0;}else idle++;if(!out.failed.length)break;for(const key of out.failed){const i=first.indexOf(key);if(i>=0)first.splice(i,1);first.unshift(key);}}
 return {...best,failed:[...new Set(best.failed.map(key=>key.replace(/#\d+$/,'')))]};
}

/** Places the parts and draws their wires. If a net finds no way the parts go further apart, and what still has
 * none is joined by its name, without a wire: `byName` says which. */
export function drawParts(items,{label=()=>true,terminalName}={}){
 const nets=netKinds(items);placeParts(items,nets,terminalName);const loose=items.filter(i=>!i.fixed),options={label};
 let best=null;for(let n=0;n<4;n++){
  if(n)for(const {c}of loose){c.x=Math.round(c.x*1.3/20)*20;c.y=Math.round(c.y*1.3/20)*20;}
  const out=wireParts(items,nets,{...options,tries:n?5:8});if(!best||out.failed.length<best.out.failed.length)best={out,at:loose.map(({c})=>[c.x,c.y])};if(!out.failed.length||loose.length<items.length)break;
 }
 loose.forEach(({c},i)=>{[c.x,c.y]=best.at[i];});const {out}=best,lost=new Set(out.failed);
 for(const name of lost)for(const {i,terminal}of nets.get(name).ends)items[i].c.netPins={...items[i].c.netPins,[terminal]:name};
 return {components:out.components.filter(c=>!lost.has(c.type==='ground'?'GND':c.net)||c.type==='ground'),wires:out.wires.filter(w=>!lost.has(w.net)),byName:[...lost]};
}
