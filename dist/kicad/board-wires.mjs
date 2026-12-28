// The wires of a schematic with the measures of the tracks that join the same pins on its board. The two drawings go from
// pin to pin by different ways, so what each wire gets is what makes the resistance between every two pins the one that
// the board has between their pads, as close as the ways of the drawing allow.
import {pins} from '../catalog.mjs';
import {topology} from '../engine.mjs';
import {TRACK,validateCable,idealWires,trackLimit,MOST_CURRENT} from '../cables.mjs';
import {BoardTracks,ResistiveNet,PLATING} from './tracks.mjs';
const COPPER=1.75e-8; // Ω·m at 20 °C
const PULL=.003; // how much it costs to a wire to be longer or shorter than it is drawn, next to an error of 100 %
const clean=ref=>{let out=String(ref||'U').replace(/[^A-Za-z0-9_]/g,'_');if(!/^[A-Za-z]/.test(out))out='U'+out;return out.slice(0,22);};

/** Which pads each terminal is, by the reference and the number that they have in KiCad: «component:terminal» → pads. */
export function terminalPads(project,board){
 const at=new Map(),found=new Map();board.pads.forEach((p,i)=>{if(!p.number)return;const k=clean(p.ref)+'\n'+p.number;if(!at.has(k))at.set(k,[]);at.get(k).push(i);});
 for(const c of project.components)c.padList?.forEach((number,i)=>{const list=number&&at.get((c.partOf||c.ref)+'\n'+number);if(list)found.set(c.id+':'+i,list);});
 return found;
}

/** Positive numbers x with sum(a·x) as close as possible to each target, without going further from where they start than the
 * rows ask for: what no row can tell apart stays as it was. */
function fitPositive(rows,targets,weights,start){
 const n=start.length;let u=start.map(Math.log);const from=u.slice(),miss=v=>{let s=0;const x=v.map(Math.exp);v.forEach((w,i)=>{s+=PULL*(w-from[i])**2;});rows.forEach((row,p)=>{let t=-targets[p];for(const [e,a]of row)t+=a*x[e];s+=weights[p]*t*t;});return s;};let best=miss(u),damp=1e-3;
 for(let round=0;round<60;round++){
  const x=u.map(Math.exp),M=Array.from({length:n},()=>new Float64Array(n)),g=new Float64Array(n);
  rows.forEach((row,p)=>{let t=-targets[p];for(const [e,a]of row)t+=a*x[e];for(const [e,a]of row){const d=weights[p]*a*x[e];g[e]-=d*t;for(const [f,b]of row)if(f<=e)M[e][f]+=d*b*x[f];}});
  let moved=false;for(let tries=0;tries<10&&!moved;tries++){
   const L=M.map((r,i)=>{const q=r.slice();q[i]+=damp*(q[i]+1e-9)+PULL;return q;}),b=g.map((v,i)=>v-PULL*(u[i]-from[i]));
   for(let i=0;i<n;i++){const I=L[i];for(let j=0;j<i;j++){const J=L[j];let s=I[j];for(let k=0;k<j;k++)s-=I[k]*J[k];I[j]=s/J[j];}let s=I[i];for(let k=0;k<i;k++)s-=I[k]*I[k];I[i]=Math.sqrt(Math.max(1e-30,s));}
   const y=new Float64Array(n);for(let i=0;i<n;i++){let s=b[i];for(let k=0;k<i;k++)s-=L[i][k]*y[k];y[i]=s/L[i][i];}for(let i=n-1;i>=0;i--){let s=y[i];for(let k=i+1;k<n;k++)s-=L[k][i]*y[k];y[i]=s/L[i][i];}
   const next=u.map((v,i)=>Math.max(from[i]-12,Math.min(from[i]+12,v+Math.max(-2,Math.min(2,y[i]))))),now=miss(next);
   if(now<best){moved=best-now>1e-7*best;u=next;best=now;damp=Math.max(1e-9,damp/6);if(!moved)return u.map(Math.exp);}else damp*=8;
  }
  if(!moved)break;
 }
 return u.map(Math.exp);
}

const between=(p,a,b)=>a.x===b.x?p.x===a.x&&p.y>=Math.min(a.y,b.y)&&p.y<=Math.max(a.y,b.y):p.y===a.y&&p.x>=Math.min(a.x,b.x)&&p.x<=Math.max(a.x,b.x);
/** A wire cut where something else touches it: for each stretch, its points. */
function stretches(wire,marks){
 const path=wire.points,starts=[0];for(let i=1;i<path.length;i++)starts.push(starts[i-1]+Math.abs(path[i].x-path[i-1].x)+Math.abs(path[i].y-path[i-1].y));
 const stops=new Map(),mark=p=>{for(let i=1;i<path.length;i++)if(between(p,path[i-1],path[i])){stops.set(p.x+','+p.y,{x:p.x,y:p.y,at:starts[i-1]+Math.abs(p.x-path[i-1].x)+Math.abs(p.y-path[i-1].y)});return;}};
 mark(path[0]);mark(path.at(-1));marks.forEach(mark);const list=[...stops.values()].sort((a,b)=>a.at-b.at);
 return list.slice(1).map((b,k)=>{const a=list[k];return {drawn:Math.max(1,b.at-a.at),points:[{x:a.x,y:a.y},...path.slice(1,-1).filter((_,i)=>starts[i+1]>a.at&&starts[i+1]<b.at).map(p=>({x:p.x,y:p.y})),{x:b.x,y:b.y}]};});
}

/** The same project with its wires as the tracks of its board, and what there is to say about it. */
export function wiresFromBoard(project,board,{tracks=new BoardTracks(board),fast=0}={}){
 // What is joined to what does not depend on the measures that the wires may already have.
 const pads=terminalPads(project,board),plain=idealWires(project),top=topology(plain),still=topology({...plain,wires:[]}),nets=new Map(),report={wires:0,nets:0,apart:[],direct:0,error:0,missing:[],strange:[],cleared:0,kept:[]};
 const netOf=k=>{if(!nets.has(k))nets.set(k,{wires:[],terminals:[]});return nets.get(k);};
 for(const w of plain.wires){const k=top.index(w.points[0]);if(k!==undefined)netOf(k).wires.push(w);}
 for(const c of project.components){const list=pins(c);list.forEach((p,i)=>{netOf(top.cp[c.id][i]).terminals.push({p,spot:still.cp[c.id][i],id:c.id+':'+i,ref:c.ref,pads:pads.get(c.id+':'+i)});});if(c.padList&&!c.inert&&!c.padList.some((_,i)=>pads.has(c.id+':'+i)))report.missing.push(c.ref);}
 const changed=new Map();let square=0,count=0;
 for(const {wires,terminals}of nets.values()){
  // The pins of this net that are on the board, by the place of the drawing where they are.
  const ports=new Map(),known=terminals.filter(t=>t.pads),boardNets=new Map();for(const t of known)for(const k of [...new Set(t.pads.map(i=>board.pads[i].net))].sort((a,b)=>a-b))boardNets.set(k,(boardNets.get(k)||0)+1);
  if(!boardNets.size)continue;const [net]=[...boardNets].sort((a,b)=>b[1]-a[1])[0],{pins:nodes,network,pieces}=tracks.net(net);
  for(const t of known){const own=new Set(t.pads.filter(i=>board.pads[i].net===net).map(i=>nodes.get(i)));if(!own.size){report.strange.push(`${t.ref}.${Number(t.id.split(':').at(-1))+1}`);continue;}if(!ports.has(t.spot))ports.set(t.spot,[]);ports.get(t.spot).push(...own);}
  if(ports.size<2||!wires.length){if([...ports.values()].some(l=>new Set(l).size>1))report.direct++;continue;}
  const spots=new Map(),spot=(x,y)=>{const k=x+','+y;return spots.get(k)??k;};for(const t of terminals)if(t.p.key===undefined)spots.set(t.p.x+','+t.p.y,t.spot);
  // A bend of a wire does not divide it: only what others have on it.
  const own=terminals.filter(t=>t.p.key===undefined).map(t=>t.p),marks=w=>[...own,...wires.flatMap(o=>o===w?[]:o.points)],index=new Map(),node=k=>{if(!index.has(k))index.set(k,index.size);return index.get(k);},parts=[];
  for(const w of wires)for(const s of stretches(w,marks(w))){const a=node(spot(s.points[0].x,s.points[0].y)),b=node(spot(s.points.at(-1).x,s.points.at(-1).y));parts.push({...s,wire:w,a,b});}
  // The ways between pins: all the pairs of a small net, and some of each pin in a big one.
  const list=[...ports].filter(([k])=>index.has(k)),n=list.length,jumps=n<=45?Array.from({length:n},(_,k)=>k+1):[1,2,3,5,8,13,21,34,55,89].filter(k=>k<n),links=parts.filter(p=>p.a!==p.b);if(n<2||!links.length)continue;
  const boardSide=list.map(([,l])=>{const b=new Float64Array(network.count);for(const i of l)b[i]+=1/l.length;const v=network.solve(b);return {v,flow:Float64Array.from(network.flows(v)),at:l[0]};}),pairs=[];
  for(let i=0;i<n;i++)for(const jump of jumps){const j=i+jump;if(j>=n)break;const A=boardSide[i],B=boardSide[j];if(network.cluster[A.at]!==network.cluster[B.at]){const pin=k=>{const t=known.find(t=>t.spot===list[k][0]);return `${t.ref}.${Number(t.id.split(':').at(-1))+1}`;},pair=`${pin(i)} con ${pin(j)}`;if(!report.apart.includes(pair))report.apart.push(pair);continue;}
   // Of the way between two pads: how long it is, in copper of which thickness, how far it is from the plane that it has below, and the
   // current that takes the first of its tracks to its limit, with the section of that one: where the way divides, each one has a part.
   let resistance=0,length=0,thin=Infinity,most=Infinity,over=0,far=0;const metal=new Map();for(let e=0;e<pieces.length;e++){const f=Math.abs(A.flow[e]-B.flow[e]);if(f<1e-6)continue;const p=pieces[e];resistance+=f*f*p.resistance;length+=f*p.length;if(p.track!==undefined){const h=tracks.above(p);if(h){over+=f*p.length;far+=f*p.length*h;}}const thick=p.via===undefined?board.layers[p.from].thickness:PLATING;if(p.via===undefined)metal.set(thick,(metal.get(thick)||0)+f*p.length);if(p.track!==undefined||f>.5){const limit=trackLimit(p.width*thick)/f;if(limit<most){most=limit;thin=p.width*thick;}}}
   if(resistance>0)pairs.push({i,j,resistance,length:Math.max(length,.01),thin,most,metal,height:over>length*.6?far/over:0});}
  if(!pairs.length)continue;
  // What each wire is worth: first as long as it is drawn, and then what the pairs say.
  const drawn=new ResistiveNet(index.size,links.map(p=>({a:p.a,b:p.b,resistance:p.drawn}))),loops=links.length-(index.size-drawn.clusters)>0,middle=v=>v.sort((a,b)=>a-b)[v.length>>1];
  const ways=net=>{const flow=list.map(([k])=>{const b=new Float64Array(index.size);b[index.get(k)]=1;return net.flows(net.solve(b));});return pairs.map(({i,j})=>{const row=[];for(let e=0;e<links.length;e++){const f=Math.abs(flow[i][e]-flow[j][e]);if(f>1e-4)row.push([e,f]);}return row;});};
  let rows=ways(drawn);const kept=pairs.map((p,k)=>rows[k].length?k:-1).filter(k=>k>=0);if(!kept.length){report.direct++;continue;}
  const biggest=Math.max(...kept.map(k=>pairs[k].resistance)),scale=middle(kept.map(k=>pairs[k].resistance/rows[k].reduce((s,[e,f])=>s+f*f*links[e].drawn,0)));
  let r=links.map(p=>p.drawn*scale);const targets=kept.map(k=>pairs[k].resistance),weights=targets.map(t=>1/Math.max(t,biggest*.2)**2);
  for(let turn=0;turn<(loops?10:1);turn++){const before=r;r=fitPositive(kept.map(k=>rows[k].map(([e,f])=>[e,f*f])),targets,weights,r);if(!loops||r.every((v,e)=>Math.abs(v/before[e]-1)<.01))break;rows=ways(new ResistiveNet(index.size,links.map((p,e)=>({a:p.a,b:p.b,resistance:r[e]}))));}
  // The section of each one is that of the ways that go through it, all along; its thickness, that of the copper where they are the longest,
  // and its length, the one that gives its resistance.
  const thin=links.map(()=>0),most=links.map(()=>0),used=new Uint8Array(links.length),sums=links.map(()=>[0,0,0,0]),longest=links.map(()=>0),metals=links.map(()=>new Map());for(const k of kept){const p=pairs[k],section=COPPER*p.length*1e3/p.resistance;for(const [e,f]of rows[k])if(f>.25){used[e]=1;longest[e]=Math.max(longest[e],p.length);thin[e]=Math.max(thin[e],p.thin);most[e]=Math.max(most[e],p.most*f);const s=sums[e],w=f*r[e]*f/p.resistance;s[0]+=w*Math.log(section);s[1]+=w;s[2]+=w*p.height;s[3]+=p.height?w:0;for(const [thick,l]of p.metal)metals[e].set(thick,(metals[e].get(thick)||0)+w*l/p.length);}}
  kept.forEach((k)=>{const now=rows[k].reduce((s,[e,f])=>s+f*f*r[e],0);square+=((now-pairs[k].resistance)/Math.max(pairs[k].resistance,biggest*.2))**2;count++;});
  // Where nearly all the current goes by a plane, the track beside it takes so little that its limit has no end: it stays at the highest one.
  // Pairs of very different copper may leave a mean width that asks for more length than any way of the board has: then it is as long as that.
  // A narrow part of a thinner copper is even narrower in the thickness of the wire: below what a track can have, `limit` says what it takes.
  let some=false;
  links.forEach((p,e)=>{if(!used[e])return;const [log,w,far,covered]=sums[e],[thickness]=[...metals[e]].sort((a,b)=>b[1]-a[1]||b[0]-a[0])[0]||[board.layers[0].thickness],mean=Math.exp(log/w)/thickness,lasts=width=>r[e]*width*thickness/(COPPER*1e3),wide=lasts(mean)>1.5*longest[e]?longest[e]/lasts(1):mean,width=Number(Math.max(.05,Math.min(200,wide)).toPrecision(4)),length=Math.max(.01,Math.min(1e4,lasts(width))),least=thin[e]/thickness<width*.98?Math.max(.01,thin[e]/thickness):0,limit=Number.isFinite(most[e])&&Math.abs(most[e]/trackLimit((least||width)*thickness)-1)>.02?Math.min(MOST_CURRENT,Number(most[e].toPrecision(4))):0;p.cable=validateCable({kind:TRACK,board:1,length:Number((length/1000).toPrecision(4)),width,thickness,height:covered>w/2?Number((far/covered).toPrecision(4)):0,fast,...(least?{narrow:Number(least.toPrecision(4))}:{}),...(limit?{limit}:{})});some=true;});
  if(!some)continue;report.nets++;
  for(const p of parts){if(!changed.has(p.wire.id))changed.set(p.wire.id,[]);changed.get(p.wire.id).push(p);}
 }
 const wires=project.wires.flatMap(w=>{
  const list=changed.get(w.id),{cable,...bare}=w;
  // Nothing on this board measures it. What came from a board goes away with its track, and what somebody wrote stays.
  if(!list||!list.some(p=>p.cable)){if(!cable)return [w];if(cable.board){report.cleared++;return [bare];}if(cable.kind===TRACK)report.kept.push(project.wires.indexOf(w)+1);return [w];}
  // A wire stays whole when all of its stretches are the same thing.
  if(list.length===1){report.wires++;return [{...bare,cable:list[0].cable}];}
  const whole=list.reduce((sum,p)=>sum+p.drawn,0),rest=p=>cable&&!cable.board?{cable:validateCable({...cable,length:Math.max(.001,cable.length*p.drawn/whole)})}:{};
  return list.map((p,k)=>{if(p.cable)report.wires++;return {...bare,id:k?crypto.randomUUID():w.id,points:p.points,...(p.cable?{cable:p.cable}:rest(p))};});
 });
 report.error=count?Math.sqrt(square/count):0;
 return {project:{...project,wires},report};
}
