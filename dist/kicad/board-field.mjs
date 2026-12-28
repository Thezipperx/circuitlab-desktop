// What the currents of a simulation do on the board: how much each track carries, the magnetic field that they make around
// and what they radiate. The current of every terminal enters the copper at its pad and spreads by its resistance; inside a
// part it goes from pad to pad over the board, and a plane returns under each track, more so the faster the current changes.
import {terminalPads} from './board-wires.mjs';
import {BoardTracks} from './tracks.mjs';
import {trackLimit} from '../cables.mjs';
import {coilShields} from '../parts.mjs';
import {Wires,fieldAt,fieldMap,strength,radiated,component,peaks,decibels,LIMITS,limitAt,VACUUM} from '../emission.mjs';
const COPPER=1.75e-8,OUTSIDE='Lo que entra por los conectores';
/** How long a test receiver listens to: a filter of 120 kHz, which is what the limits are written for. */
export const LISTEN=2/120e3; // s
const CONNECTOR=/^(?:J|P|CN|CON|X|XT|USB|BT|BAT|TB|K|JP|SV|DC|PWR)[-_A-Z]*\d/i;

// References and numbers as a person puts them in order, so that nothing depends on where a pad is in the file.
const {compare:inOrder}=new Intl.Collator('es',{numeric:true});

/** Which terminals of the circuit are on the board, with their pads, and where what is not there enters each net. */
export function boardLinks(project,board){
 const pads=terminalPads(project,board),parts=[],terminals=[],taken=new Set(),nets=new Map();
 for(const c of project.components){
  // Of a pin with several pads, one stands for all of them, always the same whatever their order in the file.
  if(!c.padList||c.type==='kicadpart')continue;const place=i=>board.pads[i],list=c.padList.map((_,i)=>{const own=pads.get(c.id+':'+i);if(!own)return -1;own.forEach(p=>taken.add(p));return [...own].sort((a,b)=>place(a).x-place(b).x||place(a).y-place(b).y||place(a).on[0]-place(b).on[0])[0];});if(!list.some(p=>p>=0))continue;
  const part=parts.length;parts.push({id:c.id,ref:c.ref,type:c.type,value:c.value,shield:c.shield||0,pads:list});
  list.forEach((pad,terminal)=>{if(pad<0)return;const net=board.pads[pad].net;if(!nets.has(net))nets.set(net,[]);nets.get(net).push(terminals.length);terminals.push({id:c.id,terminal,pad,part});});
 }
 // A source that somebody added to feed the circuit is not on the board: its current comes in by a connector of that net.
 const entries=new Map();for(const net of nets.keys()){const free=board.pads.map((p,i)=>[p,i]).filter(([p,i])=>p.net===net&&!taken.has(i)).sort(([a],[b])=>inOrder(a.ref,b.ref)||inOrder(a.number,b.number)||a.x-b.x||a.y-b.y||a.on[0]-b.on[0]);entries.set(net,(free.find(([p])=>CONNECTOR.test(p.ref))||free[0])?.[1]??terminals[nets.get(net)[0]].pad);}
 return {parts,terminals,nets,entries};
}

export class BoardField{
 /** `capture` has the time of each row and, for each terminal of `links`, the current that goes into the part. */
 constructor({board,tracks=new BoardTracks(board),project,links=boardLinks(project,board),capture=null}){
  Object.assign(this,{board,tracks,links});this.owners=[...links.parts.map(p=>p.ref),...board.nets.map(n=>n||'sin red'),OUTSIDE];this.netOwner=net=>links.parts.length+net;this.outside=this.owners.length-1;
  // What each plane has closest to it says from which frequency on the current returns under the tracks.
  this.near=board.layers.map((q,i)=>Math.max(.05,Math.min(1.6,...board.layers.map((p,j)=>j===i?Infinity:Math.abs(p.depth-q.depth))))*1e-3);
  this.top=board.layers[0].depth;this.bottom=board.layers.at(-1).depth;this.known=new Map();if(capture)this.use(capture);
 }
 /** The second half of a capture is looked at, away from how it starts; or all of it, when a turn of its largest current takes too long. */
 use(capture){this.capture=capture;this.known.clear();const {times}=capture,end=times.at(-1),start=times[0];this.window=[start+(end-start)/2,end];const [first]=this.lines({count:1});if(first&&first.frequency*(end-start)/2<4)this.window=[start,end];}
 /** The frequencies where the circuit has current, from the largest one. */
 lines({count=24,most=Infinity,weigh,window=this.window}={}){const {times,flows}=this.capture,live=flows.filter(v=>{let low=Infinity,high=-Infinity;for(const x of v){if(x<low)low=x;if(x>high)high=x;}return high-low>Math.max(1e-12,1e-6*Math.max(high,-low));});return live.length?peaks(times,live,{from:window[0],to:window[1],count,most,weigh}):[];}
 /** Who has current at a frequency, from the largest one: each part, and what comes in from outside. */
 through(frequency,window=this.window){
  const X=this.phasors(frequency,window),most=this.links.parts.map(p=>({name:p.ref,part:p.id,current:0}));this.links.terminals.forEach((t,i)=>{most[t.part].current=Math.max(most[t.part].current,Math.hypot(...X[i]));});
  let outside=0;for(const [net,ports]of this.links.nets){let re=0,im=0;for(const t of ports){re+=X[t][0];im+=X[t][1];}outside=Math.max(outside,Math.hypot(re,im));}
  return [...most,{name:'conectores',part:null,current:outside}].filter(p=>p.current>1e-12).sort((a,b)=>b.current-a.current);
 }
 /** The current of each terminal at a frequency, with its phase. */
 phasors(frequency,window=this.window){const key=frequency+' '+window.join(' ');if(!this.known.has(key)){if(this.known.size>400)this.known.clear();this.known.set(key,this.capture.flows.map(v=>component(this.capture.times,v,frequency,...window)));}return this.known.get(key);}
 /** What enters each node of the copper of a net, with nothing left over in any of its pieces. */
 inputs(net,values){
  const {pins,network}=this.tracks.net(net),into=new Float64Array(network.count),left=new Float64Array(network.clusters),first=new Int32Array(network.clusters).fill(-1);
  for(const t of this.links.nets.get(net)){const n=pins.get(this.links.terminals[t].pad),v=values[t]||0;into[n]-=v;left[network.cluster[n]]+=v;if(first[network.cluster[n]]<0)first[network.cluster[n]]=n;}
  const entry=pins.get(this.links.entries.get(net));first[network.cluster[entry]]=entry;for(let c=0;c<left.length;c++)if(first[c]>=0)into[first[c]]+=left[c];return {into,rest:left[network.cluster[entry]]};
 }
 /** The current of every piece of a net, and what comes from outside of the board. */
 spread(net,values){const {network}=this.tracks.net(net),{into,rest}=this.inputs(net,values);return {flows:network.flows(network.solve(into)),rest};}
 /** The current that heats each track and each via: its effective value in the capture, with the limit of its width. */
 heat(){
  const {times,flows}=this.capture,{board}=this,tracks=new Float32Array(board.tracks.length),vias=new Float32Array(board.vias.length),n=times.length,[from]=this.window,start=times.findIndex(t=>t>=from),span=times[n-1]-times[start]||1;
  for(const [net,ports]of this.links.nets){
   // The products of the currents of every two terminals say it all; a few patterns of current make them up.
   const m=ports.length,C=ports.map(()=>new Float64Array(m));for(let i=start+1;i<n;i++){const h=(times[i]-times[i-1])/span;if(!(h>0))continue;for(let a=0;a<m;a++){const v=flows[ports[a]],x0=v[i-1],x1=v[i];if(!x0&&!x1)continue;for(let b=0;b<=a;b++){const w=flows[ports[b]];C[a][b]+=h*(x0*w[i-1]+x1*w[i]+(x0*w[i]+x1*w[i-1])/2)/3;}}}
   for(let a=0;a<m;a++)for(let b=0;b<a;b++)C[b][a]=C[a][b];
   const {pieces}=this.tracks.net(net),square=new Float64Array(pieces.length),whole=C.reduce((s,r,i)=>s+r[i],0);
   for(let turn=0;turn<m;turn++){let p=0;for(let a=1;a<m;a++)if(C[a][a]>C[p][p])p=a;const d=C[p][p];if(!(d>1e-9*whole)||!(d>1e-24))break;const g=C.map(r=>r[p]/Math.sqrt(d));for(let a=0;a<m;a++)for(let b=0;b<m;b++)C[a][b]-=g[a]*g[b];const values=[];ports.forEach((t,a)=>{values[t]=g[a];});const {flows:f}=this.spread(net,values);for(let e=0;e<f.length;e++)square[e]+=f[e]*f[e];}
   pieces.forEach((p,e)=>{const I=Math.sqrt(square[e]);if(p.track!==undefined)tracks[p.track]=Math.max(tracks[p.track],I);else if(p.via!==undefined)vias[p.via]=Math.max(vias[p.via],I);});
  }
  const thick=l=>board.layers[l].thickness,over=[];board.tracks.forEach((t,i)=>{const limit=trackLimit(t[4]*thick(t[5]));if(tracks[i]>limit)over.push({track:i,net:board.nets[t[6]],current:tracks[i],limit,width:t[4],layer:board.layers[t[5]].name,x:(t[0]+t[2])/2,y:(t[1]+t[3])/2});});
  return {tracks,vias,over:over.sort((a,b)=>b.current/b.limit-a.current/a.limit)};
 }
 /** The size of the current of each track and each via at one frequency. */
 currents(frequency=0){
  const X=this.phasors(frequency),tracks=new Float32Array(this.board.tracks.length),vias=new Float32Array(this.board.vias.length);
  for(const net of this.links.nets.keys()){const a=this.spread(net,X.map(v=>v[0])).flows,b=this.spread(net,X.map(v=>v[1])).flows;this.tracks.net(net).pieces.forEach((p,e)=>{const I=Math.hypot(a[e],b[e]);if(p.track!==undefined)tracks[p.track]=Math.max(tracks[p.track],I);else if(p.via!==undefined)vias[p.via]=Math.max(vias[p.via],I);});}
  return {tracks,vias};
 }
 /** How much a plane sends back of the current over it, at a frequency: all of it once the current has no time to spread. */
 mirror(frequency,layer){const corner=COPPER/(this.board.layers[layer].thickness/1e3)/(Math.PI*VACUUM*this.near[layer]),d=frequency*frequency+corner*corner;return frequency?[frequency*frequency/d,frequency*corner/d]:[0,0];}
 /** Every piece of current at a frequency, as it is felt from one side of the board or from afar: `view` is top, bottom or far. */
 wires(frequency=0,{view='top',values=null,edge=0,window=this.window}={}){
  const out=new Wires(),{board,tracks,links}=this,X=values||this.phasors(frequency,window),soft=1/Math.sqrt(1+(Math.PI*frequency*edge)**2),re=X.map(v=>(Array.isArray(v)?v[0]:v)*soft),im=X.map(v=>(Array.isArray(v)?v[1]:0)*soft),L=board.layers,mm=1e-3,dir=view==='top'?-1:view==='bottom'?1:0;
  // A piece of current with what the planes do to it: hidden behind one, or with its image in the one that it has at its back.
  const put=(line,z1,z2,I,Q,owner,low,high)=>{
   const [x1,y1,x2,y2]=line,x=(x1+x2)/2,y=(y1+y2)/2,z=(z1+z2)/2,above=tracks.planeFrom(low,x,y,-1),below=tracks.planeFrom(high,x,y,1),A=(k,l,sx=1)=>{const [p,q]=k;out.add(x1*mm,y1*mm,(sx>0?z1:2*L[l].depth-z1)*mm,x2*mm,y2*mm,(sx>0?z2:2*L[l].depth-z2)*mm,I*p-Q*q,I*q+Q*p,owner);};
   const cover=dir<0?above:dir>0?below:-1;if(cover>=0){const [p,q]=this.mirror(frequency,cover);A([1-p,-q],0);return;}
   A([1,0],0);const back=dir<0?below:dir>0?above:below<0?above:above<0?below:Math.abs(L[above].depth-z)<Math.abs(L[below].depth-z)?above:below;if(back<0||!frequency)return;
   const [p,q]=this.mirror(frequency,back);A([-p,-q],back,-1);
  };
  const most=re.reduce((s,v,i)=>Math.max(s,Math.hypot(v,im[i])),0)*1e-6,outside=[],coming=[],ways=new Map();if(!most)return out.packed();
  for(const net of links.nets.keys()){
   const a=this.spread(net,re),b=frequency?this.spread(net,im):null,{pieces,places}=tracks.net(net),owner=this.netOwner(net);coming.push([net,links.entries.get(net),-a.rest,-(b?.rest||0)]);
   for(let e=0;e<pieces.length;e++){
    const I=a.flows[e],Q=b?b.flows[e]:0,p=pieces[e];
    // What goes up by each pad of a pin that has several.
    if(p.lead!==undefined){const k=net+':'+p.b;if(!ways.has(k))ways.set(k,[]);ways.get(k).push([p.lead,I,Q]);continue;}
    if(Math.abs(I)<most&&Math.abs(Q)<most)continue;
    // In a plane the current that spreads fades away when it changes fast: then it returns under the tracks, and that is their image.
    const [g,q]=p.zone!==undefined?this.mirror(frequency,p.from):[0,0],flat=(x,y,u,v,l)=>{if(x!==u||y!==v)put([x,y,u,v],L[l].depth,L[l].depth,I*(1-g)+Q*q,Q*(1-g)-I*q,owner,l-1,l+1);},drop=(x,y,l,m)=>{if(l!==m)put([x,y,x,y],L[l].depth,L[m].depth,I,Q,owner,Math.min(l,m),Math.max(l,m));};
    // From the place of a node to that of the next one, so that nothing is left open: also inside a pad that goes through the board.
    const [x1,y1,x2,y2]=p.line,[ax,ay,al]=places[p.a],[bx,by,bl]=places[p.b];drop(ax,ay,al,p.from);flat(ax,ay,x1,y1,p.from);if(p.from===p.to)flat(x1,y1,x2,y2,p.from);else drop(x1,y1,p.from,p.to);flat(x2,y2,bx,by,p.to);drop(bx,by,p.to,bl);
   }
  }
  // Inside each part, from every pad up to its body and to the middle of it. It is on the side where most of its pads are.
  const body=(list,owner,high,under=null)=>{const on=list.filter(([p])=>p>=0);if(on.length<2)return null;under??=2*on.filter(([p])=>board.pads[p].on[0]>0).length>on.length;const l=under?L.length-1:0,h=under?L[l].depth+high:L[l].depth-high,cx=on.reduce((s,[p])=>s+board.pads[p].x,0)/on.length,cy=on.reduce((s,[p])=>s+board.pads[p].y,0)/on.length;for(const [p,I,Q]of on){const {x,y,on:[from]}=board.pads[p];if(!I&&!Q)continue;put([x,y,x,y],L[from].depth,h,I,Q,owner,under?l:-1,under?L.length:0);put([x,y,cx,cy],h,h,I,Q,owner,under?l:-1,under?L.length:0);}return {under,l,h,cx,cy,on};};
  const by=links.parts.map(()=>[]),ends=links.parts.map(()=>[]),users=new Map(),enter=(net,pad,list,I,Q)=>{
   const k=net+':'+tracks.net(net).pins.get(pad),each=ways.get(k),first=users.get(k);if(each&&!first){users.set(k,list);list.push(...each);return;}
   // Two that share a pin: the first one has all that goes up by its pads, and gives the other one its part.
   list.push([pad,I,Q]);if(first)first.push([pad,-I,-Q]);
  };
  links.terminals.forEach((t,i)=>{ends[t.part].push([t.pad,re[i],im[i]]);enter(board.pads[t.pad].net,t.pad,by[t.part],re[i],im[i]);});for(const [net,pad,I,Q]of coming)enter(net,pad,outside,I,Q);
  // A part that is not in the circuit, as a connector, also takes current from one of its pads to the other.
  for(const [k,list]of ways)if(!users.has(k))body(list,this.netOwner(Number(k.slice(0,k.indexOf(':')))),.6);
  links.parts.forEach((part,owner)=>{
   const list=by[owner],through=list.some(([p])=>board.pads[p].on.length>1),at=body(list,owner,through?3:.6);if(!at||!['inductor','transformer'].includes(part.type))return;
   // A coil has around it a part of its energy, and that says how strong a magnet it is for each ampere.
   if(ends[owner].length<2)return;const [[p,I,Q],[q]]=ends[owner],P=board.pads[p],R=board.pads[q],span=Math.hypot(P.x-R.x,P.y-R.y),a=Math.max(1,Math.min(15,span*.5))*mm,L0=part.type==='inductor'?part.value:1e-3,moment=Math.sqrt(6*Math.PI*a**3*L0*(coilShields[part.shield]||coilShields[0])[1]/VACUUM),side=a*Math.sqrt(Math.PI)/mm,turns=moment/(side*mm)**2,corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>[at.cx+u*side/2,at.cy+v*side/2]);
   corners.forEach((c,i)=>{const d=corners[(i+1)%4];put([...c,...d],at.h,at.h,I*turns,Q*turns,owner,at.under?at.l:-1,at.under?L.length:0);});
  });
  // What comes by the connectors arrives in wires that leave the other side of the board; from afar only the board counts, not its wires.
  if(view==='far')body(outside,this.outside,3);else body(outside,this.outside,100,view==='top');
  return out.packed();
 }
 /** The rectangle of the board, in millimetres, with some room around. */
 frame(room=.12){const xs=[],ys=[];for(const [a,b,c,d]of this.board.outline)xs.push(a,c),ys.push(b,d);if(!xs.length)for(const p of this.board.pads)xs.push(p.x),ys.push(p.y);if(!xs.length)return {x0:0,y0:0,x1:100,y1:80};let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;for(const x of xs){x0=Math.min(x0,x);x1=Math.max(x1,x);}for(const y of ys){y0=Math.min(y0,y);y1=Math.max(y1,y);}const m=room*Math.max(x1-x0,y1-y0);return {x0:x0-m,y0:y0-m,x1:x1+m,y1:y1+m};}
 height(view,h){return (view==='bottom'?this.bottom+h:this.top-h)*1e-3;}
 /** The field over the board, at `h` millimetres from it. */
 map({frequency=0,view='top',h=5,box=this.frame(),nx=96,ny=72,edge=0,window=this.window}){const wires=this.wires(frequency,{view,edge,window});return fieldMap(wires,{x0:box.x0*1e-3,y0:box.y0*1e-3,x1:box.x1*1e-3,y1:box.y1*1e-3,z:this.height(view,h),nx,ny},frequency);}
 /** The field at a point over the board and who makes it: parts and nets, from the one that adds the most. With `near`, the
 * millimetres between the points of a picture, it is the highest place around that point: a picture only has some of them. */
 share({x,y,h=5,frequency=0,view='top',edge=0,wires=null,count=8,near=null,window=this.window}){
  const w=wires||this.wires(frequency,{view,edge,window});if(near)[x,y]=this.highest({x,y,z:this.height(view,h),frequency,wires:w,step:near});const at=wires?[x,y,h]:[x*1e-3,y*1e-3,this.height(view,h)],whole=fieldAt(...at,w,frequency),size=whole.reduce((s,v)=>s+v*v,0),owners=[...new Set(w.owner)];
  const list=owners.map(o=>{const f=fieldAt(...at,w,frequency,new Float64Array(6),o);let dot=0;for(let i=0;i<6;i++)dot+=f[i]*whole[i];return {name:this.owners[o],part:this.links.parts[o]?.id||null,share:size?dot/size:0,field:strength(f)*VACUUM};}).filter(s=>s.share).sort((a,b)=>Math.abs(b.share)-Math.abs(a.share));
  return {field:strength(whole)*VACUUM,x,y,from:list.slice(0,count)};
 }
 /** Climbs from a point to the highest one around it, with steps that get shorter. */
 highest({x,y,z,frequency,wires,step:[dx,dy]}){
  const f=new Float64Array(6),value=(a,b)=>strength(fieldAt(a*1e-3,b*1e-3,z,wires,frequency,f));let best=value(x,y);
  for(let turn=0;turn<16&&Math.max(dx,dy)>.02;turn++){let at=null;for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)if(i||j){const a=x+i*dx,b=y+j*dy,v=value(a,b);if(v>best){best=v;at=[a,b];}}if(at)[x,y]=at;else{dx/=2;dy/=2;}}
  return [x,y];
 }
 /** What the board radiates, line by line, next to a limit. The floor of the test site reflects, and adds up to the double. */
 emission({limit='fcc',edge=5e-9,count=160,most=1e9}={}){
  // The receiver keeps the largest value that it hears, so it listens all along the capture; and of what falls next to each
  // other in the drawing, only the largest counts.
  const rule=LIMITS[limit]||LIMITS.fcc,[start,end]=this.window,listen=Math.min(LISTEN,end-start),turns=Math.max(1,Math.min(12,Math.ceil((end-start-listen)/(listen/2)-1e-9)+1)),bins=new Map();
  for(let k=0;k<turns;k++){const from=turns>1?start+(end-start-listen)*k/(turns-1):start,window=[from,from+listen];for(const l of this.lines({count:1e5,most,window,weigh:f=>f*f/Math.sqrt(1+(Math.PI*f*edge)**2)})){if(l.frequency<1e6)continue;const b=Math.floor(Math.log10(l.frequency)*count/3);if(!bins.has(b)||bins.get(b).size<l.size)bins.set(b,{...l,window});}}
  const list=[...bins.values()].sort((a,b)=>a.frequency-b.frequency).map(({frequency,window})=>{const wires=this.wires(frequency,{view:'far',edge,window}),{field}=radiated(wires,frequency,rule.distance),level=decibels(2*field),most=limitAt(rule,frequency);return {frequency,level,limit:most,over:most===null?null:level-most,window};});
  const inside=list.filter(l=>l.over!==null),worst=inside.reduce((best,l)=>!best||l.over>best.over?l:best,null);
  if(worst)worst.through=this.through(worst.frequency,worst.window).slice(0,6);
  return {rule:{id:limit,name:rule.name,distance:rule.distance,bands:rule.bands},lines:list.map(({window,...l})=>({...l,from:window[0]})),worst:worst&&{...worst,window:undefined}};
 }
}
