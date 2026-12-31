// A drawn wire joins its ends with no voltage between them. One marked as real is a length of copper: for the
// calculation it becomes its resistance and, when asked, the inductance and the capacitance that matter
// to fast edges. The drawing does not change; what replaces the wire exists only inside the simulator.
import {pins} from './catalog.mjs';
import {withBlocks} from './blocks.mjs';
export const cableKinds=['Hilo suelto','Par trenzado','Cable blindado','Pista de placa'];
/** A track of a printed board is one more kind of cable: its section is its width by the thickness of the copper. */
export const TRACK=3,MIL=.0254; // mm
/** Usual sections: mm², the nearest AWG and the current that each one carries in free air (A). */
export const cableSections=[[.05,30,.5],[.08,28,.8],[.14,26,1.5],[.22,24,3],[.34,22,5],[.5,20,7],[.75,18,10],[1,17,13],[1.5,15,16],[2.5,13,25],[4,11,32],[6,9,40],[10,7,57],[16,5,76],[25,3,101],[35,2,125],[50,0,151]];
export const defaultCable={length:1,section:.5,kind:0,fast:0};
/** 10 mils of 1 oz copper, 25 mm long, on a board without a ground plane. */
export const defaultTrack={length:.025,section:.00889,kind:TRACK,fast:0,width:.254,thickness:.035,height:0};
const COPPER=1.75e-8; // Ω·m at 20 °C
// For each metre of one conductor: H and F, and how much it takes from a magnetic and from an electric field.
const perMetre=[{inductance:1e-6,capacitance:1.5e-11,loop:1,surface:1},{inductance:3.5e-7,capacitance:5e-11,loop:.05,surface:.5},{inductance:2.5e-7,capacitance:1e-10,loop:.02,surface:.01}];
/** The current that a section of copper carries without getting too hot. */
export function ampacity(section){
 const t=cableSections,k=Math.max(1,t.findIndex(([s])=>s>=section)),[s1,,i1]=section>t.at(-1)[0]?t.at(-2):t[k-1],[s2,,i2]=section>t.at(-1)[0]?t.at(-1):t[k];
 return i1*(section/s1)**(Math.log(i2/i1)/Math.log(s2/s1));
}
const LIGHT=299792458,LAMINATE=4.4; // m/s, and how much the board slows a field
/** What each metre of a track has. Over a ground plane it is a microstrip; alone, a flat wire in the air. */
function trackMetre({length,width,thickness,height}){
 if(!(height>0)){const size=(width+thickness)/1000/length;return {inductance:2e-7*Math.max(.5,Math.log(2/size)+.5+.2235*size),capacitance:2e-11,loop:.3,surface:.3};}
 const u=width/height,impedance=u<=1?60*Math.log(8/u+u/4):120*Math.PI/(u+1.393+.667*Math.log(u+1.444)),slow=(LAMINATE+1)/2+(LAMINATE-1)/2/Math.sqrt(1+12/u);
 return {inductance:impedance/LIGHT,capacitance:slow/(LIGHT*impedance),loop:height/1000,surface:.02};
}
/** The current that heats an outer track 20 °C, by the formula of IPC-2221. */
export const MOST_CURRENT=1e6; // A: the highest limit that a track can have
export const trackLimit=section=>.048*20**.44*(section/MIL**2)**.725;
export function cableModel({length,section,kind=0,width,thickness,height=0,narrow,limit}){
 if(kind===TRACK){const t=trackMetre({length,width,thickness,height});return {resistance:COPPER*length/(section*1e-6),inductance:t.inductance*length,capacitance:t.capacitance*length,loop:t.loop*length,surface:t.surface*length,limit:limit??trackLimit(narrow?narrow*thickness:section)};}
 const t=perMetre[kind];return {resistance:COPPER*length/(section*1e-6),inductance:t.inductance*length,capacitance:t.capacitance*length,loop:t.loop*length,surface:t.surface*length,limit:ampacity(section)};
}
/** Checks the data of a real cable that comes from a file or from a field. */
export function validateCable(cable){
 if(!cable||typeof cable!=='object')throw Error('Cable real inválido.');
 const {length=1,section=.5,kind=0,fast=0}=cable;
 if(kind===TRACK){
  const {width=defaultTrack.width,thickness=defaultTrack.thickness,height=0}=cable;
  if(!Number.isFinite(length)||length<1e-5||length>10)throw Error('El largo de una pista va de 0.01 mm a 10 m.');
  if(!Number.isFinite(width)||width<.01||width>1000)throw Error('El ancho de una pista va de 0.4 mil (0.01 mm) a 1 m.');
  if(!Number.isFinite(thickness)||thickness<.001||thickness>5)throw Error('El grosor del cobre va de 0.001 a 5 mm.');
  if(!Number.isFinite(height)||height<0||height>100)throw Error('La distancia al plano de masa va de 0 (no hay) a 100 mm.');
  // What was read on a board is not equally wide all along: its narrowest part is the one that limits the current. When it divides into
  // several tracks, `limit` says up to which current none of them has too much.
  const {narrow,limit}=cable;if(limit!==undefined&&(!Number.isFinite(limit)||limit<=0||limit>MOST_CURRENT))throw Error('La corriente que admite una pista no es válida.');if(narrow!==undefined&&(!Number.isFinite(narrow)||narrow<.01||narrow>width))throw Error('La parte más angosta de una pista no puede ser más ancha que ella.');
  return {length,section:Number((width*thickness).toPrecision(12)),kind,fast:fast?1:0,width,thickness,height,...(narrow!==undefined?{narrow}:{}),...(limit!==undefined?{limit}:{}),...(cable.board?{board:1}:{})}; // `board`: its measures were read there, and not written by somebody
 }
 if(!Number.isFinite(length)||length<.001||length>10000)throw Error('El largo del cable va de 1 mm a 10 km.');
 if(!Number.isFinite(section)||section<.01||section>400)throw Error('La sección del cable va de 0.01 a 400 mm².');
 if(!cableKinds[kind])throw Error('Tipo de cable desconocido.');
 return {length,section,kind,fast:fast?1:0};
}
/** The same drawing with every wire ideal: what is joined to what, whatever the cables are. */
export const idealWires=project=>project.wires.some(w=>w.cable)?{...project,wires:project.wires.map(({cable,...w})=>w)}:project;
const between=(p,a,b)=>a.x===b.x?p.x===a.x&&p.y>=Math.min(a.y,b.y)&&p.y<=Math.max(a.y,b.y):p.y===a.y&&p.x>=Math.min(a.x,b.x)&&p.x<=Math.max(a.x,b.x);
const none={maxPower:0,maxCurrent:0,maxVoltage:0}; // a cable gets hot, but it has its own check
/** The project that is calculated: each block opens, and each real cable gives way to the parts that stand for it. */
export function withCables(project){
 project=withBlocks(project);
 const real=project.wires.filter(w=>w.cable);if(!real.length)return project;
 const wires=project.wires.filter(w=>!w.cable),hidden=[],terminals=project.components.flatMap(c=>pins(c).filter(p=>p.key===undefined));
 for(const w of real){
  // Whatever touches the cable divides it: its ends, terminals on its way and the vertices of other wires.
  const path=w.points,starts=[0];for(let i=1;i<path.length;i++)starts.push(starts[i-1]+Math.abs(path[i].x-path[i-1].x)+Math.abs(path[i].y-path[i-1].y));
  const total=starts.at(-1)||1,stops=new Map();
  const mark=p=>{for(let i=1;i<path.length;i++)if(between(p,path[i-1],path[i])){stops.set(`${p.x},${p.y}`,{x:p.x,y:p.y,at:starts[i-1]+Math.abs(p.x-path[i-1].x)+Math.abs(p.y-path[i-1].y),i});return;}};
  mark(path[0]);mark(path.at(-1));terminals.forEach(mark);for(const other of project.wires)if(other!==w)other.points.forEach(mark);
  const list=[...stops.values()].sort((a,b)=>a.at-b.at),number=project.wires.indexOf(w)+1,model=cableModel(w.cable);
  for(let k=1;k<list.length;k++){
   const a=list[k-1],b=list[k],share=(b.at-a.at)/total,ends=[{x:a.x,y:a.y},{x:b.x,y:b.y}],way=[ends[0],...path.slice(1,-1).filter((_,i)=>starts[i+1]>a.at&&starts[i+1]<b.at).map(p=>({x:p.x,y:p.y})),ends[1]];
   const part=(type,suffix,value,joined,more={})=>hidden.push({id:`${w.id}#${suffix}${k}`,type,ref:`Cable${number}`,name:'Cable',category:'Cables',unit:'',value,ends:joined,x:(a.x+b.x)/2,y:(a.y+b.y)/2,rotation:0,ratings:none,wire:w.id,...more});
   const taken={way,loop:model.loop*share,surface:model.surface*share};
   if(!w.cable.fast){part('resistor','r',model.resistance*share,ends,taken);continue;}
   const middle={key:`cable:${w.id}:${k}`},reference={key:'reference:'};
   part('resistor','r',model.resistance*share,[ends[0],middle],taken);part('inductor','l',model.inductance*share,[middle,ends[1]],{ic:0});
   for(const [i,end]of ends.entries())part('capacitor','c'+i+'-',model.capacitance*share/2,[end,reference],{ic:0});
  }
 }
 return {...project,components:[...project.components,...hidden],wires};
}
/** What each real cable stood in a capture. What touches it on its way divides it, and each stretch has a current of its
 * own: the drop is what its ends say, the loss is that of all of them, and the current, that of the one that carries most. */
export function cableEffects(project,series,rows=null){
 const out=new Map(),end=series.at(-1)?.readings||{};
 for(const w of project.wires){
  if(!w.cable)continue;const pieces=[];for(let k=1;end[`${w.id}#r${k}`];k++)pieces.push({id:`${w.id}#r${k}`,coil:end[`${w.id}#l${k}`]?`${w.id}#l${k}`:null,peak:0,square:0,last:0});if(!pieces.length)continue;
  let span=0,drops=0,loss=0,drop=0,lost=0,peakDrop=0;const list=rows||series;
  for(let i=0;i<list.length;i++){
   const {readings}=list[i],dt=i?Math.max(0,(list[i].time??0)-(list[i-1].time??0)):0;drop=0;lost=0;
   for(const p of pieces){const r=readings[p.id],now=Math.abs(r?.current||0);drop+=(r?.voltage||0)+(p.coil?readings[p.coil]?.voltage||0:0);lost+=Math.abs(r?.power||0);p.peak=Math.max(p.peak,now);p.square+=now*now*dt;p.last=now;}
   peakDrop=Math.max(peakDrop,Math.abs(drop));drops+=drop*drop*dt;loss+=lost*dt;span+=dt;
  }
  const rms=p=>span?Math.sqrt(p.square/span):p.last,most=pick=>pieces.reduce((best,p)=>Math.max(best,pick(p)),0);
  out.set(w.id,{current:most(p=>p.last),peak:most(p=>p.peak),rms:most(rms),drop:span?Math.sqrt(drops/span):Math.abs(drop),peakDrop,power:span?loss/span:lost,limit:cableModel(w.cable).limit,pieces:pieces.length});
 }
 return out;
}
/** Where the length and the section of a real cable are written: over its longest stretch. */
export function cableLabel(w,scale=1){
 if(!w.cable)return null;let best=null;for(let i=1;i<w.points.length;i++){const a=w.points[i-1],b=w.points[i],flat=a.y===b.y,size=Math.abs(a.x-b.x)+Math.abs(a.y-b.y)+(flat?60:0);if(!best||size>best.size)best={a,b,flat,size};}
 const {length,section,kind}=w.cable,text=`${length>=1000?Number((length/1000).toPrecision(4))+' km':length>=1?Number(length.toPrecision(4))+' m':length>=.1||kind!==TRACK?Number((length*100).toPrecision(4))+' cm':Number((length*1000).toPrecision(3))+' mm'} · ${kind===TRACK?`pista ${Number((w.cable.width/MIL).toPrecision(3))} mil`:`${section} mm²`}${['',' · trenzado',' · blindado'][kind]||''}`,width=text.length*5.4*scale,height=13*scale,x=(best.a.x+best.b.x)/2,y=(best.a.y+best.b.y)/2;
 const left=best.flat?x-width/2:x+7*scale,top=best.flat?y-height-4*scale:y-height/2;return {text,x:left,y:top,w:width,h:height,textX:left,textY:top+height-3*scale,room:best.flat?best.size-60:0};
}
/** The labels that are drawn. With many cables, as when they come from a board, only those that fit along their wire and do
 * not step on another one, and always that of the chosen wire. */
export function cableLabels(wires,scale=1,chosen=null){
 const own=wires.filter(w=>w.cable),out=new Map(),few=own.length<=12,first=w=>w.id===chosen?1e9:0,list=own.map(w=>({w,l:cableLabel(w,scale)}));if(!few)list.sort((a,b)=>first(b.w)+b.l.room-first(a.w)-a.l.room);
 for(const {w,l}of list)if(few||w.id===chosen||l.room>=l.w&&![...out.values()].some(q=>q.x<l.x+l.w&&l.x<q.x+q.w&&q.y<l.y+l.h&&l.y<q.y+q.h))out.set(w.id,l);return out;
}
