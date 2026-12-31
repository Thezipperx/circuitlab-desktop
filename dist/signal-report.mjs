// What a capture says of some signals, in the numbers that a person reads on an oscilloscope with its measures on.
// The signals are written as V(OUT), V(U1.OUT), V(A,B), V(R1), I(R1) or P(R1); the name of a net alone is its voltage.
import {topology} from './engine.mjs';
import {netNames,netLabels} from './circuit-builder.mjs';
import {findTerminal,terminalNames} from './terminals.mjs';
import {signalChoice} from './net-ui.mjs';
import {nodeAt,readingAt} from './packed-series.mjs';
import {statistics,pulseMetrics} from './measurements.mjs';
import {withBlocks} from './blocks.mjs';

const drawing=new Set(['note','netlabel','ground']);
export const tidy=(v,digits=6)=>typeof v==='number'?Number.isFinite(v)?Number(v.toPrecision(digits)):null:v;

/** Finds signals by their name. Each one says what it is made of, and the choice that shows it on the scope. `top` is what is joined to
 * what where they will be read: with real cables, two terminals of a net have each one its own voltage. */
export function findSignals(project,texts,top=topology(project)){
 const names=netNames(project,top),nodes=new Map();for(const [node,name]of names)if(!nodes.has(name))nodes.set(name,node);for(const [name,node]of netLabels(project,top))if(!nodes.has(name))nodes.set(name,node);const parts=project.components.filter(c=>!drawing.has(c.type)),all=withBlocks(project).components.filter(c=>!drawing.has(c.type)),pointed=signal=>{try{return signalChoice(signal);}catch{return null;}};// X1_R1 is the R1 inside of the block X1: it is measured, but there is nothing of it to point at on the drawing.
 const refused=text=>{if(!parts.length)return Error('El circuito está vacío. Armá uno con project.build, o abrilo con file.open o project.example.');const nets=[...names.values()].filter(n=>!n.includes('.')&&n!=='GND').slice(0,14);return Error(`No existe la señal ${text}. ${nets.length?'Redes con nombre: '+nets.join(', ')+'. ':''}También sirven V(R1.2), V(U1.OUT), V(A,B), I(R1) y P(R1); schematic.signals da la lista.`);};
 // Any terminal of the net serves to point at it on the drawing; its label, if it has one, is the best.
 const anchor=node=>{if(node===-1)return {kind:'reference'};const c=project.components.find(c=>c.type==='netlabel'&&top.cp[c.id][0]===node)||parts.find(c=>top.cp[c.id].includes(node));return {kind:'terminal',componentId:c.id,terminal:top.cp[c.id].indexOf(node)};};
 /** The node that a name is, and where it is pointed at: a terminal is measured at itself. */
 const placeOf=text=>{
  const t=text.trim(),net=node=>({node,at:anchor(node)});if(t==='0'||/^gnd$/i.test(t))return net(-1);
  if(t.includes('.')){let found=null;try{found=findTerminal(all,t);}catch{}if(found){const {component,terminals:[terminal]}=found;return {node:top.cp[component.id][terminal],at:{kind:'terminal',componentId:component.id,terminal}};}}
  if(nodes.has(t))return net(nodes.get(t));const close=[...nodes].filter(([n])=>n.toLowerCase()===t.toLowerCase());return close.length===1?net(close[0][1]):null;
 };
 return texts.map(text=>{
  const m=/^\s*([VIP])\s*\((.+)\)\s*$/i.exec(text),kind=m?m[1].toUpperCase():'V',inside=(m?m[2]:text).trim(),pair=kind==='V'?inside.split(','):[inside];
  if(pair.length===2){const [a,b]=pair.map(placeOf);if(!a||!b)throw refused(text);return {name:`V(${inside})`,unit:'V',a:a.node,b:b.node,choice:pointed({kind:'voltage',positive:a.at,negative:b.at}),quantity:'voltage'};}
  if(kind==='V'){
   const place=placeOf(inside);
   if(place){const {node,at}=place,c=project.components.find(c=>c.id===at.componentId);return {name:`V(${inside})`,unit:'V',a:node,b:-1,choice:pointed({kind:'voltage',positive:at,negative:{kind:'reference'}}),quantity:'voltage',output:c?{kind:'node',component:c.id,terminal:at.terminal,node,label:`V(${inside})`,unit:'V'}:null};}
  }
  const [ref,key]=inside.split('.'),c=all.find(c=>c.ref===ref)||all.find(c=>c.ref.toLowerCase()===ref.toLowerCase()),shown=c&&!c.within?c.id:null;if(!c||key!==undefined&&kind!=='I')throw refused(text);
  if(kind==='I'&&key!==undefined){const {terminals}=findTerminal(all,c.ref+'.'+key);return {name:`I(${c.ref}.${key})`,unit:'A',component:c.id,terminal:terminals[0],choice:shown,quantity:'current'};}
  const quantity={V:'voltage',I:'current',P:'power'}[kind],two=top.cp[c.id].length===2;
  return {name:`${kind}(${c.ref})`,unit:{V:'V',I:'A',P:'W'}[kind],component:c.id,quantity,choice:kind==='P'?null:shown,output:kind==='P'||c.within?null:{kind:kind==='V'?'drop':'current',component:c.id,label:`${kind}(${c.ref})`,unit:kind==='V'?'V':'A',allowed:two}};
 });
}
/** The value of a signal at a row of the capture. */
export const valueAt=(signal,row)=>{
 if(signal.component===undefined)return nodeAt(row,signal.a)-nodeAt(row,signal.b);
 const r=readingAt(row,signal.component);return (signal.terminal===undefined?r?.[signal.quantity]:r?.terminalCurrents?.[signal.terminal])??0;
};
/** The nets with their names, and what can be measured without looking them up. */
export function listSignals(project){
 const names=netNames(project);
 return {nets:[...new Set([...names.values(),...netLabels(project).keys()])].filter(n=>n!=='GND'),parts:project.components.filter(c=>!drawing.has(c.type)&&terminalNames(c).length===2).map(c=>c.ref)};
}

// The measures of a stretch, by its real length in time: the samples are not evenly spaced.
function measures(times,values,thin){
 // What is left of adding thousands of samples up is not a level.
 const s=statistics(times,values,thin),none=v=>Math.abs(v)<1e-9*Math.max(Math.abs(s.min),Math.abs(s.max))?0:v,out={min:none(s.min),max:none(s.max),mean:none(s.mean),rms:s.rms,final:none(values.at(-1))};
 if(s.frequency){
  out.frequency=s.frequency;const p=pulseMetrics(times,values),period=1/s.frequency;
  // The edges only say something of a square wave.
  if(p&&p.rise!==null&&p.fall!==null&&p.rise+p.fall<period*.2)Object.assign(out,{duty:p.duty,...(p.sampled.rise?{rise:p.rise}:{}),...(p.sampled.fall?{fall:p.fall}:{})});
 }
 return {...Object.fromEntries(Object.entries(out).map(([k,v])=>[k,tidy(v)])),...(s.missed?{frequencyNote:'Hay más pulsos de los que caben en esta captura: para medir su frecuencia, pedí una duración menor.'}:{})};
}
const between=(times,values,t)=>{let lo=0,hi=times.length-1;if(t<=times[0])return values[0];if(t>=times[hi])return values[hi];while(hi-lo>1){const m=lo+hi>>1;if(times[m]<=t)lo=m;else hi=m;}return values[lo]+(values[hi]-values[lo])*(t-times[lo])/(times[hi]-times[lo]);};
/** A signal in a few points. If it moves between them more than they show, its limits in each stretch instead. */
export function sample(times,values,count){
 const from=times[0],to=times.at(-1),at=Array.from({length:count},(_,k)=>from+(to-from)*k/(count-1)),points=at.map(t=>between(times,values,t));
 let low=Infinity,high=-Infinity;for(const v of values){if(v<low)low=v;if(v>high)high=v;}const allowed=(high-low)*.08;
 const lows=new Array(count).fill(Infinity),highs=new Array(count).fill(-Infinity),step=(to-from)/(count-1)||1;let hidden=false;
 for(let i=0;i<times.length;i++){
  const place=(times[i]-from)/step,k=Math.min(count-1,Math.round(place)),left=Math.min(count-2,Math.floor(place)),drawn=points[left]+(points[left+1]-points[left])*(place-left);
  if(values[i]<lows[k])lows[k]=values[i];if(values[i]>highs[k])highs[k]=values[i];if(Math.abs(values[i]-drawn)>allowed)hidden=true;
 }
 if(!hidden||high===low)return {values:points.map(v=>tidy(v,5))};
 for(let k=0;k<count;k++)if(lows[k]===Infinity)lows[k]=highs[k]=points[k];
 return {low:lows.map(v=>tidy(v,5)),high:highs.map(v=>tidy(v,5))};
}

const kept=(c,last)=>!drawing.has(c.type)&&c.type!=='kicadpart'&&!!last.readings[c.id];
/** What went wrong with the parts: the damaged ones, and those that would be if this went on. */
export function troubles(project,readings){
 const list=withBlocks(project).components.filter(c=>c.type!=='block').map(c=>({ref:c.ref,...readings[c.id]?.effect}));
 return {damaged:list.filter(e=>e.failed).map(({ref,reason})=>({ref,reason})),overloaded:list.filter(e=>!e.failed&&e.warning).map(({ref,warning,level})=>({ref,reason:warning,times:tidy(level,3)}))};
}
const MANY=30;
/** The answer to a simulation: the signals measured, the parts, and what a person would notice on the screen. */
export function report(project,result,{signals,refs,points,from,to}={}){
 const dc=result.mode==='dc',rows=result.series.filter(r=>!r.synthetic),last=result.series.at(-1),end=last.time,start=from??0,stop=to??end;
 if(!dc&&!(start<stop&&start<end))throw Error(`from y to deben marcar un tramo dentro de la captura, de 0 a ${tidy(end)} s.`);
 const window=dc?[last]:rows.filter(r=>r.time>=start&&r.time<=stop),few=!dc&&window.length<2;
 // Two rows may share their instant at an edge: for the measures, only the last one counts.
 const times=[],pick=[];window.forEach((r,i)=>{if(i&&!(r.time>times.at(-1))){pick[pick.length-1]=r;return;}times.push(r.time);pick.push(r);});
 // Between two samples there is only the straight line that joins them.
 const whole=few?rows.map(r=>r.time):null,limit=Math.min(stop,end),inner=few?pick.filter(r=>r.time>start&&r.time<limit):[],cut=read=>{const all=rows.map(read),[a,b]=[start,limit].map(t=>between(whole,all,t));return [a,...inner.map(read),b];},of=read=>few?cut(read):pick.map(read);if(few)times.splice(0,times.length,start,...inner.map(r=>r.time),limit);
 const out={mode:result.mode,...(dc?{}:{duration:tidy(end),samples:rows.length,...(from!==undefined||to!==undefined?{from:tidy(times[0]),to:tidy(times.at(-1))}:{})})};
 if(few)out.note=`Entre from y to ${window.length?'hay una sola muestra':'no hay ninguna muestra'}: los valores salen de ${window.length?'unirla con':'unir'} las vecinas${window.length?' por rectas':' con una recta'}. Con más steps, o con una duration más corta, ese tramo se ve mejor.`;
 out.signals=signals.map(s=>{const values=of(r=>valueAt(s,r));if(dc)return {name:s.name,unit:s.unit,value:tidy(values[0])};return {name:s.name,unit:s.unit,...measures(times,values,few?null:pick.map(r=>!!r.thin)),...(points?sample(times,values,points):{})};});
 if(points&&!dc){
  out.time=Array.from({length:points},(_,k)=>tidy(times[0]+(times.at(-1)-times[0])*k/(points-1)));
  if(!few&&out.signals.some(s=>s.low))out.note='low y high son los extremos de la señal alrededor de cada instante: cambia más rápido que los puntos pedidos. Para ver su forma, acortá el tramo con from y to o pedí más points.';
 }
 const all=(refs?withBlocks(project):project).components.filter(c=>kept(c,last)),chosen=refs?all.filter(c=>refs.includes(c.ref)):all.length<=MANY?all:[];
 if(refs)for(const ref of refs)if(!all.some(c=>c.ref===ref))throw Error(`No hay ninguna parte ${ref} que medir.`);
 if(chosen.length)out.parts=chosen.map(c=>{
  // Its values are those of the end of the stretch, as the ones of the signals.
  const read=key=>of(r=>readingAt(r,c.id)?.[key]??0),q=few?Object.fromEntries(['voltage','current','power'].map(k=>[k,read(k).at(-1)])):(dc?last.readings[c.id]:readingAt(pick.at(-1),c.id))||{},base={ref:c.ref,voltage:tidy(q.voltage??0),current:tidy(q.current??0),power:tidy(q.power??0)};if(dc)return base;
  if(few){const [a,b]=['voltage','current'].map(k=>Math.max(...read(k).map(Math.abs))),p=read('power');return {...base,peakVoltage:tidy(a),peakCurrent:tidy(b),meanPower:tidy(p.reduce((sum,v,i)=>i?sum+(v+p[i-1])/2*(times[i]-times[i-1]):0,0)/(times.at(-1)-times[0]))};}
  // The last instant says little of what alternates: how far it went, and what it spends on average.
  let volts=0,amps=0,area=0,before=null,when=0;const spent=[pick[0],pick.at(-1)].map(r=>readingAt(r,c.id)?.energy);for(const r of pick){const e=readingAt(r,c.id);if(!e)continue;volts=Math.max(volts,Math.abs(e.voltage||0));amps=Math.max(amps,Math.abs(e.current||0));const p=e.power||0;if(before!==null)area+=(before+p)/2*(r.time-when);before=p;when=r.time;}
  // What is left of a sine at its zero is not a reading.
  const none=(v,most)=>Math.abs(v)<1e-9*most?0:v;Object.assign(base,{voltage:none(base.voltage,volts),current:none(base.current,amps),power:none(base.power,volts*amps)});
  return {...base,peakVoltage:tidy(volts),peakCurrent:tidy(amps),// The engine adds up the energy of every inner step: a spike between two samples counts for what it is.
   meanPower:tidy(times.length>1?(spent.every(Number.isFinite)?spent[1]-spent[0]:area)/(times.at(-1)-times[0]):0)};
 });
 else if(!refs)out.partsNote=`${all.length} partes: pedí con refs las que quieras medir.`;
 const wrong=troubles(project,last.readings);out.damaged=wrong.damaged;if(wrong.overloaded.length)out.overloaded=wrong.overloaded;out.warnings=result.warnings||[];return out;
}
