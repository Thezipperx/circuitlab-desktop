// The shapes that circuits are known by, from how their parts are joined: oscillators, filters, amplifiers,
// regulators, multipliers, logic. Nothing here needs a capture.
import {format} from './catalog.mjs';
import {boardSpecs} from './mcu-board.mjs';
import {circuitGraph} from './circuit-kind.mjs';

const of3=v=>Number(v.toPrecision(3)),hz=f=>format(of3(f),'Hz'),volts=v=>format(of3(v),'V'),TAU=2*Math.PI;
const isR=c=>['resistor','ldr','thermistor'].includes(c.type),isC=c=>c.type==='capacitor'||c.type==='electrolytic',isL=c=>c.type==='inductor',isD=c=>['diode','schottky'].includes(c.type);
const signalTypes=new Set(['ac','funcgen','pulse','clock','pwl','isource','threephase','mains']),steadyTypes=new Set(['dc','battery','cell']);
const bjt=new Set(['npn','pnp','darlington']),fet=new Set(['nmos','pmos','nmosdep','igbt']),small=new Set(['jfet','pjfet']),valve=new Set(['triode','pentode']);
const three=c=>bjt.has(c.type)||fet.has(c.type)||small.has(c.type)||valve.has(c.type);
export const amplifierPins=c=>({opamp:[0,1,2],comparator:[0,1,2],opampsupply:[0,1,4],lm393:[0,1,3]})[c.type];

/** The graph of a circuit with what the shapes ask about it. */
export class Shapes{
 constructor(project,topology,graph){
  this.project=project;this.graph=graph=graph||circuitGraph(project,topology);this.cp=topology.cp;this.out=[];this.used=new Set();
  // A node with a steady voltage is as good as ground for a signal.
  this.rails=new Map();const list=project.components;
  for(let round=0;round<3;round++)for(const c of list)if(steadyTypes.has(c.type)){const [p,n]=graph.of(c);if(this.quiet(n)&&!this.quiet(p))this.rails.set(p,(this.rails.get(n)||0)+c.value);else if(this.quiet(p)&&!this.quiet(n))this.rails.set(n,(this.rails.get(p)||0)-c.value);}
  for(const c of list)if(['regulator','regulatorneg'].includes(c.type)&&!this.quiet(graph.of(c)[1]))this.rails.set(graph.of(c)[1],c.value);
  // The return of an isolated side: where its capacitors end.
  const returns=new Map();for(const c of list)if(c.type==='electrolytic'){const n=graph.of(c)[1];if(n!==undefined&&!this.quiet(n))returns.set(n,(returns.get(n)||0)+1);}for(const [n,k]of returns)if(k>1)this.rails.set(n,0);
  this.signals=new Set();for(const c of list)if(signalTypes.has(c.type))for(const n of graph.of(c))if(n!==-1&&n!==undefined&&!this.quiet(n))this.signals.add(n);
 }
 quiet(n){return n===-1||this.rails.has(n);}
 of(c){return this.graph.of(c);}
 far(c,n){const [a,b]=this.of(c);return a===n?b:a;}
 /** A node that a large capacitor holds: it does not move with the switches. */
 stiff(n){return this.quiet(n)||this.graph.at(n).some(q=>q.c.type==='electrolytic'&&q.c.value>=1e-6&&this.quiet(this.far(q.c,n)));}
 /** The two-ended parts at a node, with the node at their other end. */
 at(n,test,except=null){return n===-1||n===undefined?[]:this.graph.at(n).filter(q=>q.c!==except&&q.pin<2&&test(q.c)&&this.of(q.c)[0]!==this.of(q.c)[1]).map(q=>({c:q.c,far:this.far(q.c,n)}));}
 between(a,b,test){return a===b||a===undefined||b===undefined?[]:a===-1?this.between(b,a,test):this.at(a,test).filter(e=>e.far===b).map(e=>e.c);}
 toQuiet(n,test){return this.at(n,test).find(e=>this.quiet(e.far))||null;}
 degree(n){return this.graph.at(n).length;}
 add(name,parts,more={}){parts=[...new Set(parts.filter(Boolean))];this.out.push({kind:'shape',name,parts,...more});for(const c of parts)this.used.add(c.id);}
 free(...parts){return parts.every(c=>!this.used.has(c.id));}
 list(test){return this.project.components.filter(test);}
 /** A signal that arrives at a node through resistors and capacitors, or null. */
 fed(n,through=c=>isR(c)||isC(c)||c.type==='fuse'||c.type==='ammeter',limit=4){const seen=new Set([n]);let edge=[n];for(let k=0;k<=limit;k++){if(edge.some(x=>this.signals.has(x)))return true;const next=[];for(const x of edge)for(const e of this.at(x,through))if(!this.quiet(e.far)&&!seen.has(e.far)){seen.add(e.far);next.push(e.far);}edge=next;}return false;}
 /** Follows a chain of series parts, each with another to ground: the ladder of a filter or of a phase shift. */
 ladder(from,to,series,shunt){
  for(const first of this.at(from,series)){let n=first.far,parts=[first.c],stages=0,last=from;const steps=[];
   while(!this.quiet(n)&&stages<6){const down=this.toQuiet(n,shunt);if(n===to)return stages>=2?{parts,stages,steps}:null;if(!down)break;stages++;parts.push(down.c);steps.push([parts.at(-2),down.c]);const next=this.at(n,series).find(e=>e.far!==last&&!parts.includes(e.c));if(!next){const link=this.between(n,to,isR)[0];if(link&&stages>=3)return {parts:[...parts,link],stages,steps};break;}last=n;parts.push(next.c);n=next.far;}
   if(n===to&&stages>=2)return {parts,stages,steps};
  }return null;
 }
}
const parallel=list=>1/list.reduce((s,r)=>s+1/r.value,0);

// ---- Amplifiers ----
function classify(s,c){
 const pins=amplifierPins(c),ns=s.of(c),[plus,minus,out]=pins.map(i=>ns[i]),other=q=>q!==c,direct=minus===out;
 const back=direct?[]:s.between(minus,out,q=>isR(q)||isC(q)||q.type==='pot'),forth=s.between(plus,out,q=>isR(q)||q.type==='pot'),rb=back.find(q=>!isC(q)),cb=back.find(isC);
 const inputs=s.at(minus,q=>(isR(q)||isC(q)||['photodiode','phototransistor','current','isource','solarcell'].includes(q.type))&&!back.includes(q)&&other(q)),down=inputs.filter(e=>s.quiet(e.far)),live=inputs.filter(e=>!s.quiet(e.far)),compares=c.type==='comparator'||c.type==='lm393';
 return {c,plus,minus,out,direct,back,forth,rb,cb,inputs,down,live,compares,comp:compares};
}
export function amplifierShapes(s){
 const all=s.list(c=>amplifierPins(c)).map(c=>classify(s,c)),done=new Set(),give=(o,name,parts=[],more={})=>{done.add(o);parts=parts.filter(Boolean);s.out.push({kind:o.c.type==='lm393'?'comparator':'opamp',name,parts:[...new Set([o.c,...o.back,...o.inputs.map(e=>e.c),...parts])],gain:0,...more});for(const p of [o.c,...o.back,...o.inputs.map(e=>e.c),...parts])s.used.add(p.id);};
 // Several amplifiers that make one circuit. Each keeps its own entry, hidden, with what it asks from its part.
 const group=(name,members,parts=[])=>{for(const o of members)give(o,single(s,o).name,[],{gain:single(s,o).gain,hidden:true});s.add(name,[...members.map(o=>o.c),...members.flatMap(o=>[...o.back,...o.inputs.map(e=>e.c)]),...parts]);};
 for(const a of all)for(const b of all){
  if(a===b||done.has(a)||done.has(b))continue;
  // Two that share the resistor of the gain, and a third that subtracts.
  const shared=s.between(a.minus,b.minus,isR)[0];
  if(shared&&a.rb&&b.rb&&all.indexOf(a)<all.indexOf(b)){const d=all.find(o=>o!==a&&o!==b&&!done.has(o)&&o.rb&&[a,b].some(x=>s.between(x.out,o.minus,isR).length)&&[a,b].some(x=>s.between(x.out,o.plus,isR).length));group('Amplificador de instrumentación con '+(d?'tres':'dos')+' operacionales',d?[a,b,d]:[a,b],[shared]);continue;}
  // An integrator and a comparator with hysteresis, one after the other in a ring.
  if(a.cb&&!a.rb&&b.forth.length&&s.between(b.out,a.minus,isR).length&&s.between(a.out,b.plus,isR).length){group('Generador de onda triangular y cuadrada',[a,b],[...b.forth,...s.between(a.out,b.plus,isR)]);continue;}
  if(a.comp&&b.comp&&all.indexOf(a)<all.indexOf(b)&&!a.forth.length&&!b.forth.length&&(a.plus===b.minus||a.minus===b.plus)&&!(a.plus===b.minus&&a.minus===b.plus)&&(a.out===b.out||s.graph.at(a.out).some(q=>s.graph.at(b.out).some(p=>p.c===q.c)))){group('Comparador de ventana',[a,b]);continue;}
 }
 for(const o of all)if(!done.has(o)){const {name,parts,gain}=single(s,o);give(o,name,parts,{gain});}
}
function single(s,o){
 const {plus,minus,out,direct,back,forth,rb,cb,inputs,down,live}=o,is=(name,parts=[],gain=0)=>({name,parts,gain}),linear=direct||rb;
 // Positive feedback through a resistor and a capacitor in series, and the same pair to ground.
 for(const first of s.at(out,c=>isR(c)||isC(c))){if(first.far===plus||first.far===minus||s.quiet(first.far))continue;const second=s.between(first.far,plus,c=>isR(first.c)?isC(c):isR(c))[0],r=s.toQuiet(plus,isR)?.c,c=s.toQuiet(plus,isC)?.c;if(second&&r&&c&&s.degree(first.far)===2){const R=isR(first.c)?first.c:second,C=isR(first.c)?second:first.c;return is(`Oscilador de puente de Wien de ${hz(1/(TAU*Math.sqrt(R.value*C.value*r.value*c.value)))}`,[R,C,r,c]);}}
 if(rb&&forth.length&&down.some(e=>isC(e.c)))return is('Oscilador de relajación (onda cuadrada)',[...forth]);
 const shift=!direct&&s.ladder(out,minus,isC,isR);if(shift&&shift.stages>=2&&rb)return is('Oscilador por desplazamiento de fase'+(shift.steps.length>=3?' de '+hz(1/(TAU*shift.steps[0][0].value*shift.steps[0][1].value*Math.sqrt(6))):''),shift.parts);
 if(linear&&!forth.length)for(const [near,shunt]of [[isR,isC],[isC,isR]]){
  const a=s.at(plus,near).find(e=>!s.quiet(e.far)),b=s.toQuiet(plus,shunt);if(!a||!b)continue;const loop=s.between(a.far,out,shunt)[0],from=s.at(a.far,near,a.c).find(e=>e.far!==plus&&e.far!==out);
  if(loop&&from)return is(`Filtro activo Sallen-Key pasa ${near===isR?'bajos':'altos'} de ${hz(1/(TAU*Math.sqrt(a.c.value*b.c.value*loop.value*from.c.value)))}`,[a.c,b.c,loop,from.c],direct?1:1+rb.value/(parallel(down.filter(e=>isR(e.c)).map(e=>e.c))||Infinity));
 }
 // Several feedbacks around one node.
 for(const e of live){const x=e.far,back2=s.between(x,out,c=>isR(c)||isC(c))[0],shunt=s.toQuiet(x,c=>isR(c)||isC(c)),from=s.at(x,isR,e.c).find(q=>q.far!==out&&q.c!==shunt?.c);if(!back2||!from||!shunt&&!isC(e.c))continue;
  if(isC(e.c)&&isC(back2)&&rb){const r=parallel([from.c,...(shunt&&isR(shunt.c)?[shunt.c]:[])]);return is(`Filtro activo pasa banda de ${hz(1/(TAU*Math.sqrt(e.c.value*back2.value*r*rb.value)))}`,[back2,from.c,shunt?.c]);}
  if(isR(e.c)&&isR(back2)&&cb&&shunt&&isC(shunt.c))return is(`Filtro activo pasa bajos de realimentación múltiple de ${hz(1/(TAU*Math.sqrt(e.c.value*back2.value*cb.value*shunt.c.value)))}`,[back2,from.c,shunt.c]);
 }
 const taker=s.at(out,isD).find(e=>e.far!==minus&&(e.far!==undefined)),hidden=s.between(minus,out,isD);
 if(taker&&!s.quiet(taker.far)){const loop=taker.far===minus||s.between(taker.far,minus,isR).length;if(loop)return is(s.toQuiet(taker.far,isC)?'Detector de pico':'Rectificador de precisión',[taker.c,...hidden,s.toQuiet(taker.far,isC)?.c]);}
 const closing=s.at(out,isD).find(e=>e.far===minus);if(closing&&!live.length&&!rb&&!s.quiet(plus)){const cap=s.toQuiet(minus,isC);if(cap||s.toQuiet(minus,isR))return is(cap?'Detector de pico':'Rectificador de precisión',[closing.c,cap?.c]);}
 if(!rb&&!cb&&!direct&&live.some(e=>isR(e.c))){const log=hidden[0]||s.list(c=>bjt.has(c.type)).find(c=>s.of(c)[0]===minus&&s.of(c)[2]===out);if(log)return is('Amplificador logarítmico',[log]);}
 if(hidden.length&&rb)return is('Rectificador de precisión',hidden);
 // A transistor after the output, inside the loop.
 for(const n of [out,...s.at(out,isR).map(e=>e.far)]){
  if(n===minus||n===plus||s.quiet(n))continue;const q=s.graph.at(n).find(k=>three(k.c)&&k.pin===1)?.c;if(!q)continue;const [hot,,cold]=s.of(q),[top,bottom]=/^p/.test(q.type)?[cold,hot]:[hot,cold];
  const sense=s.toQuiet(minus,isR);
  if((bottom===minus||top===minus)&&sense&&!s.quiet(bottom===minus?top:bottom))return is('Fuente de corriente controlada por tensión',[q,sense.c]);
  for(const end of [bottom,top])if(end!==-1&&end!==undefined&&end!==minus&&s.between(end,minus,c=>isR(c)||c.type==='pot').length&&sense)return is('Regulador lineal con operacional y transistor de paso',[q,sense.c,...s.between(end,minus,isR)]);
  if(bottom===minus)return is('Seguidor de tensión con transistor de salida',[q]);
 }
 if(o.comp||!linear&&!cb)return is(forth.length?'Comparador con histéresis':'Comparador',forth);
 if(direct)return is('Seguidor de tensión',[],1);
 const sources=live.filter(e=>isR(e.c)),light=inputs.filter(e=>!isR(e.c)&&!isC(e.c)),rg=down.filter(e=>isR(e.c)).map(e=>e.c),noise=1+(rb?rb.value/(parallel(inputs.filter(e=>isR(e.c)).map(e=>e.c))||Infinity):0);
 if(rb&&light.length&&!sources.length)return is('Amplificador de transimpedancia',[],1);
 if(cb&&!rb)return is(sources.length>1?'Sumador integrador':'Integrador',[],1);
 if(forth.length&&!sources.length)return is('Comparador con histéresis',forth);
 const caps=live.filter(e=>isC(e.c)),series=sources.find(e=>s.degree(e.far)===2&&s.at(e.far,isC).length);
 if(rb&&caps.length&&!sources.length&&!rg.length)return is('Derivador',[],1);
 if(sources.length){
  const top=s.at(plus,isR).find(e=>!s.quiet(e.far)),low=s.toQuiet(plus,isR);
  if(sources.length===1&&top&&low)return is(`Amplificador diferencial (ganancia ${of3(rb.value/sources[0].c.value)})`,[top.c,low.c],noise);
  if(series&&!cb)return is(`Filtro activo pasa altos de ${hz(1/(TAU*series.c.value*s.at(series.far,isC)[0].c.value))}`,[s.at(series.far,isC)[0].c],noise);
  if(cb)return is(`Filtro activo pasa bajos de ${hz(1/(TAU*rb.value*cb.value))}`,[],noise);
  if(sources.length>1)return is('Sumador inversor',[],noise);
  return is(`Amplificador inversor (ganancia −${of3(rb.value/sources[0].c.value)})`,[],noise);
 }
 return rg.length?is(`Amplificador no inversor (ganancia ${of3(noise)})`,[],noise):is(plus===-1?'Amplificador inversor':'Seguidor de tensión',[],noise);
}

// ---- Transistors and valves ----
export function oscillatorShapes(s){
 const list=s.list(c=>three(c)).map(c=>({c,hot:s.of(c)[0],ctl:s.of(c)[1],cold:s.of(c)[2]})),gates=s.list(c=>['not','hc04','hc14','nand','nor','hc00','hc02','hc132'].includes(c.type)).map(c=>({c,ctl:s.of(c)[0],hot:s.of(c).at(-1),gate:true}));
 for(const x of s.list(c=>c.type==='crystal')){const [a,b]=s.of(x),near=[...list,...gates].find(t=>[a,b].some(n=>n===t.ctl||n!==-1&&s.between(n,t.ctl,q=>isR(q)||isC(q)).length));if(near&&s.free(x))s.add(`Oscilador a cristal de ${hz(x.value)}`,[x,near.c]);}
 for(const t of gates){const r=s.between(t.hot,t.ctl,isR)[0],c=s.toQuiet(t.ctl,isC);if(r&&c&&s.free(t.c))s.add('Oscilador RC con compuerta',[t.c,r,c.c]);}
 for(const a of list)for(const b of list){
  if(a===b||!s.free(a.c,b.c)||a.c.type!==b.c.type||list.indexOf(a)>list.indexOf(b)||valve.has(a.c.type))continue;
  const link=(x,y)=>s.between(x.hot,y.ctl,q=>isC(q)||isR(q))[0],one=link(a,b),two=link(b,a);
  if(one&&two&&a.hot!==b.hot){
   if(isC(one)&&isC(two)){const ra=s.at(a.ctl,isR).find(e=>s.quiet(e.far))?.c,rb=s.at(b.ctl,isR).find(e=>s.quiet(e.far))?.c;s.add('Multivibrador astable'+(ra&&rb&&bjt.has(a.c.type)?' de '+hz(1/(Math.LN2*(ra.value*two.value+rb.value*one.value))):''),[a.c,b.c,one,two,ra,rb]);}
   else s.add(isC(one)||isC(two)?'Multivibrador monoestable':'Biestable con dos transistores',[a.c,b.c,one,two]);
  }
 }
 // A coil with a divided capacitor, or a capacitor with a divided coil, around a transistor.
 for(const t of list){
  if(!s.free(t.c))continue;const mid=n=>n!==undefined&&!s.quiet(n)&&(n===t.cold||s.between(n,t.cold,isR).length>0),tied=(n,to)=>n===to||s.between(n,to,isC).length>0,same=(a,b)=>a===b||s.quiet(a)&&s.quiet(b);
  const tapped=(whole,half,name,f)=>{
   for(const l of s.list(whole)){const [x,y]=s.of(l);if(![x,y].some(n=>!s.quiet(n)&&(n===t.hot||n===t.ctl||s.between(n,t.ctl,isC).length||s.between(n,t.hot,isC).length)))continue;
    for(const start of [x,y])for(const c1 of s.at(start,half)){const m=c1.far,end=start===x?y:x;if(same(m,end)||!mid(m)&&!(s.quiet(m)&&(tied(x,t.hot)&&tied(y,t.ctl)||tied(y,t.hot)&&tied(x,t.ctl))))continue;const c2=s.quiet(m)?s.at(end,half).find(e=>same(e.far,m)):s.at(m,half,c1.c).find(e=>same(e.far,end));if(c2&&s.free(l,c1.c,c2.c)){s.add(`${name} de ${hz(f(l,c1.c,c2.c))}`,[t.c,l,c1.c,c2.c]);return true;}}
   }return false;};
  if(tapped(isL,isC,'Oscilador Colpitts',(l,a,b)=>1/(TAU*Math.sqrt(l.value*a.value*b.value/(a.value+b.value)))))continue;
  tapped(isC,isL,'Oscilador Hartley',(c,a,b)=>1/(TAU*Math.sqrt(c.value*(a.value+b.value))));
 }
 for(const t of list){if(!s.free(t.c)||fet.has(t.c.type)&&s.quiet(t.ctl))continue;const way=s.ladder(t.hot,t.ctl,isC,isR);if(way)s.add('Oscilador por desplazamiento de fase',[t.c,...way.parts]);}
 for(const c of s.list(c=>['ujt','put'].includes(c.type))){const cap=s.toQuiet(s.of(c)[0],isC);if(cap)s.add('Oscilador de relajación con '+(c.type==='ujt'?'transistor uniunión':'PUT'),[c,cap.c]);}
}
export function transistorShapes(s){
 const list=s.list(c=>three(c)).map(c=>({c,hot:s.of(c)[0],ctl:s.of(c)[1],cold:s.of(c)[2]}));
 // Two pairs of opposite kinds that push the same load, each through its own small resistor.
 const doubles=[];for(const a of list)for(const b of list)if(a!==b&&bjt.has(a.c.type)&&a.c.type===b.c.type&&a.cold===b.ctl&&a.hot===b.hot&&!doubles.some(d=>d.a===a||d.b===b))doubles.push({a,b,out:new Set([b.cold,...s.at(b.cold,c=>isR(c)&&c.value<=10).map(e=>e.far)])});
 for(const x of doubles)for(const y of doubles)if(x.a.c.type==='npn'&&y.a.c.type==='pnp'&&[...x.out].some(n=>!s.quiet(n)&&y.out.has(n)))s.add('Salida en contrafase con pares Darlington (clase AB)',[x.a.c,x.b.c,y.a.c,y.b.c]);
 for(const {a,b}of doubles)if(s.free(a.c,b.c))s.add('Par Darlington',[a.c,b.c]);
 for(const a of list)for(const b of list){
  if(a===b||!s.free(a.c,b.c)||!bjt.has(a.c.type)||!bjt.has(b.c.type))continue;
  // The second one takes the base current of the first when too much goes through the resistor.
  const sense=s.between(a.cold,b.cold,isR)[0];if(sense&&b.ctl===a.cold&&b.hot===a.ctl){s.add(`Limitador de corriente a ${format(of3(.65/sense.value),'A')}`,[a.c,b.c,sense]);continue;}
  if(a.hot===b.cold&&s.degree(a.hot)===2&&a.c.type===b.c.type&&!s.quiet(b.hot))s.add('Amplificador cascodo',[a.c,b.c]);
 }
 for(const t of list){
  if(!s.free(t.c)||s.quiet(t.ctl)&&!small.has(t.c.type))continue;const down=s.at(t.ctl,c=>c.type==='zener'||c.type==='led'||isD(c)),ref=down.find(e=>s.quiet(e.far))||down.find(e=>s.at(e.far,c=>isD(c)||c.type==='led').some(k=>s.quiet(k.far))),tail=s.toQuiet(t.cold,isR);
  if(ref&&bjt.has(t.c.type)&&tail&&!s.quiet(t.hot)&&!s.fed(t.ctl)&&s.at(t.ctl,isR).some(e=>s.quiet(e.far))){const base=s.quiet(ref.far)?ref.far:s.at(ref.far,c=>isD(c)||c.type==='led').find(k=>s.quiet(k.far)).far;if(base===tail.far){s.add('Fuente de corriente constante con transistor',[t.c,tail.c,...down.map(e=>e.c)]);continue;}}
  const z=down.find(e=>e.c.type==='zener'&&e.far===-1&&s.of(e.c)[1]===t.ctl)||null,feed=s.between(t.hot,t.ctl,isR)[0];
  if(z&&feed&&!s.quiet(t.cold)&&/^(npn|darlington|nmos)$/.test(t.c.type)){s.add(`Regulador serie con zener y transistor (${volts(z.c.value-(t.c.type==='npn'?.65:t.c.type==='darlington'?1.3:t.c.value))})`,[t.c,z.c,feed],{low:true});continue;}
  if(small.has(t.c.type)&&(s.between(t.cold,t.ctl,isR).length||t.cold===t.ctl||s.quiet(t.ctl)&&s.toQuiet(t.cold,isR))&&!s.fed(t.ctl)&&!s.at(t.cold,isC).length&&!s.quiet(t.hot))s.add('Fuente de corriente con JFET',[t.c,...s.at(t.cold,isR).map(e=>e.c)]);
 }
 for(const c of s.list(c=>c.type==='tl431')){const [ref,k,a]=s.of(c);if(ref===k)s.add('Referencia de tensión de '+volts(c.value),[c]);else{const up=s.between(k,ref,isR)[0],low=s.between(ref,a,isR)[0];s.add(up&&low?`Regulador derivado con TL431 a ${volts(c.value*(1+up.value/low.value))}`:'Control con referencia TL431',[c,up,low]);}}
}
/** The name of an amplifying stage, from which terminal is still. Null if it does not amplify anything. */
export function stageName(s,c){
 const [hot,ctl,cold]=s.of(c),kind=valve.has(c.type)?0:bjt.has(c.type)?1:2,names=[['ánodo','rejilla','cátodo'],['colector','base','emisor'],['drenador','compuerta','fuente']][kind];
 if(s.quiet(hot))return s.quiet(cold)||cold===undefined?null:`Seguidor de ${names[2]} (${names[0]} común)`;
 const still=s.quiet(ctl)||!!s.toQuiet(ctl,isC)&&!s.fed(ctl);
 if(still&&(s.signals.has(cold)||s.at(cold,isC).some(e=>!s.quiet(e.far))))return `Amplificador en ${names[1]} común`;
 if(s.quiet(ctl))return null;
 return s.at(hot,q=>isR(q)||isL(q)||['transformer','speaker','ferrite'].includes(q.type)).length||s.graph.at(hot).some(q=>q.c!==c&&(three(q.c)||['transformer','transformer2'].includes(q.c.type)))?`Amplificador en ${names[2]} común`:null;
}

// ---- Diodes ----
export function multiplierShapes(s){
 const diodes=s.list(c=>isD(c)),next=d=>diodes.find(e=>e!==d&&s.of(e)[0]===s.of(d)[1]&&s.of(d)[1]!==-1&&s.at(s.of(d)[1],isC).length),starts=diodes.filter(d=>!diodes.some(e=>next(e)===d));
 for(const first of starts){
  const chain=[first];for(let d=next(first);d&&!chain.includes(d);d=next(d))chain.push(d);if(chain.length<2)continue;
  const nodes=[s.of(first)[0],...chain.map(d=>s.of(d)[1])];if(!s.quiet(nodes[0])&&!s.quiet(nodes.at(-1)))continue;
  const inner=nodes.slice(1,-1),end=s.quiet(nodes[0])?nodes.at(-1):nodes[0],caps=[...new Set([...inner,end].flatMap(n=>s.at(n,isC).map(e=>e.c)))];
  // One of the capacitors carries the signal, and there is a charge at the end.
  if(!inner.some(n=>s.at(n,isC).some(e=>!s.quiet(e.far)&&s.fed(e.far,c=>isR(c)||isC(c)||c.type==='transformer')))||!s.at(end,isC).length)continue;
  s.add({2:'Duplicador de tensión',3:'Triplicador de tensión'}[chain.length]||`Multiplicador de tensión por ${chain.length}`,[...chain,...caps],{low:true});
 }
 for(const a of diodes)for(const b of diodes){if(a===b||!s.free(a,b)||s.of(a)[0]!==s.of(b)[1]||!s.fed(s.of(a)[0]))continue;const p=s.of(a)[1],n=s.of(b)[0],c1=s.toQuiet(p,isC),c2=s.toQuiet(n,isC);if(c1&&c2&&p!==n&&!s.quiet(p)&&!s.quiet(n)&&c1.far===c2.far&&!s.between(p,n,isC).length)s.add('Duplicador de tensión de onda completa',[a,b,c1.c,c2.c],{low:true});}
}
export function limiterShapes(s){
 const seen=new Set();for(const d of s.list(c=>isD(c)||c.type==='zener')){
  if(!s.free(d)||seen.has(d.id))continue;const ends=s.of(d);let x=ends.find(n=>!s.quiet(n)),far=ends.find(n=>n!==x);if(x===undefined||far===undefined||!s.quiet(far))continue;
  if(s.graph.at(x).some(q=>three(q.c)||q.c.type==='relay'||amplifierPins(q.c)||isL(q.c)))continue;
  const caps=s.at(x,isC).filter(e=>!s.quiet(e.far)&&s.fed(e.far)),feed=s.at(x,isR).find(e=>!s.quiet(e.far)&&s.fed(e.far,q=>isR(q),2)),alike=s.at(x,c=>isD(c)||c.type==='zener').filter(e=>s.quiet(e.far)).map(e=>e.c);alike.forEach(c=>seen.add(c.id));
  if(d.type==='zener'&&alike.length===1){const from=s.at(x,isR).find(e=>s.rails.has(e.far)||!s.quiet(e.far)&&s.at(e.far,isC).some(k=>s.quiet(k.far)));if(from&&ends[1]===x&&!feed){s.add(`Regulador con diodo zener de ${volts(d.value)}`,[d,from.c],{low:true});continue;}}
  if(caps.length&&d.type!=='zener'&&alike.length===1)s.add('Fijador de nivel con diodo',[d,caps[0].c]);
  else if(feed&&(alike.length>1||d.type==='zener'||s.at(x,isR).length>1))s.add('Recortador con diodos',[...alike,feed.c]);
 }
}
export function ledShapes(s){
 const list=[];for(const d of s.list(c=>c.type==='led')){const r=s.of(d).flatMap(n=>s.at(n,isR)).find(e=>e.c);if(r&&s.free(d))list.push(d,r.c);}
 if(list.length)s.out.push({kind:'shape',name:list.length>2?`${list.length/2} LED con resistencia`:'LED con resistencia limitadora',parts:[...new Set(list)],minor:true});
}

// ---- Filters and bridges ----
export function bridgeShapes(s){
 const list=s.list(isR),mids=new Map();
 for(const c of list){const [a,b]=s.of(c);for(const [m,e]of [[a,b],[b,a]])if(m!==-1&&m!==undefined&&e!==undefined&&m!==e){if(!mids.has(m))mids.set(m,[]);mids.get(m).push({c,far:e});}}
 const nodes=[...mids.keys()],watched=(a,b)=>s.project.components.some(c=>['voltmeter','ammeter','resistor','inamp','inampsupply','opamp','opampsupply','comparator','lm393','hx711','ads1115'].includes(c.type)&&(s.cp[c.id]||[]).slice(0,c.type==='hx711'?8:2).includes(a)&&(s.cp[c.id]||[]).slice(0,c.type==='hx711'?8:2).includes(b));
 for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
  const a=nodes[i],b=nodes[j];if(s.quiet(a)||s.quiet(b)||!watched(a,b))continue;const ends=[...new Set(mids.get(a).map(e=>e.far))].filter(n=>n!==b&&mids.get(b).some(e=>e.far===n));if(ends.length<2)continue;
  const [p,n]=ends,four=[a,b].flatMap(m=>[p,n].map(e=>mids.get(m).find(k=>k.far===e)?.c));if(four.every(Boolean)&&s.free(...four)&&!s.list(c=>amplifierPins(c)).some(c=>[p,n].includes(s.of(c)[amplifierPins(c)[2]])))s.add('Puente de Wheatstone',four);
 }
 // Equal resistors in a row, each with one of twice the value.
 for(const start of nodes){
  if(s.quiet(start))continue;const seen=[start];let unit=null,n=start;for(;;){const e=(mids.get(n)||[]).find(e=>!s.quiet(e.far)&&!seen.includes(e.far)&&mids.has(e.far)&&(unit===null?mids.get(n).some(k=>Math.abs(k.c.value/e.c.value-2)<.05):Math.abs(e.c.value/unit-1)<.05)&&mids.get(e.far).some(k=>Math.abs(k.c.value/e.c.value-2)<.05));if(!e)break;unit??=e.c.value;seen.push(e.far);n=e.far;}
  if(seen.length>=3){const parts=seen.flatMap(m=>mids.get(m).filter(e=>Math.abs(e.c.value/unit-2)<.05||Math.abs(e.c.value/unit-1)<.05).map(e=>e.c));if(s.free(...parts)&&new Set(parts).size>=2*seen.length-1){s.add(`Conversor D/A en escalera R-2R de ${seen.length} bits`,parts);break;}}
 }
}
/** The series loop from a source: resistor, coil and capacitor, one after the other. */
export function seriesShapes(s){
 for(const v of s.list(c=>signalTypes.has(c.type)||steadyTypes.has(c.type))){
  const [a,b]=s.of(v);if(a===undefined||a===b)continue;let n=a===-1?b:a,end=n===a?b:a,last=v;const chain=[];
  while(n!==end&&n!==-1&&s.degree(n)===2){const q=s.graph.at(n).find(k=>k.c!==last)?.c;if(!q||!(isR(q)||isC(q)||isL(q)||['switch','button','fuse','ammeter'].includes(q.type)))break;if(isR(q)||isC(q)||isL(q))chain.push(q);last=q;n=s.far(q,n);}
  if(n!==end||!chain.length||!s.free(...chain))continue;const R=chain.filter(isR),L=chain.filter(isL),C=chain.filter(isC),r=R.reduce((t,c)=>t+c.value,0);
  if(L.length===1&&C.length===1){const f=1/(TAU*Math.sqrt(L[0].value*C[0].value));s.add(R.length?`Circuito RLC serie: resonancia en ${hz(f)}, Q = ${of3(Math.sqrt(L[0].value/C[0].value)/r)}`:`Circuito LC serie: resonancia en ${hz(f)}`,chain);}
  else if(L.length===1&&R.length&&!C.length)s.add(signalTypes.has(v.type)&&v.type!=='pwl'?`Circuito RL serie: frecuencia de corte de ${hz(r/(TAU*L[0].value))}`:`Circuito RL serie: constante de tiempo de ${format(of3(L[0].value/r),'s')}`,chain);
 }
}
export function filterShapes(s){
 for(const l of s.list(c=>isL(c)&&s.free(c))){
  const [a,b]=s.of(l),across=s.between(a,b,isC)[0];if(across&&s.free(across)){s.add(`Tanque LC: resonancia en ${hz(1/(TAU*Math.sqrt(l.value*across.value)))}`,[l,across]);continue;}
  for(const [x,y]of [[a,b],[b,a]]){const c=!s.quiet(y)&&s.at(y,isC).find(e=>e.far===-1);if(c&&x!==-1&&s.free(l,c.c)&&s.degree(y)>2){s.add(`Filtro LC pasa bajos de ${hz(1/(TAU*Math.sqrt(l.value*c.c.value)))}`,[l,c.c]);break;}
   const up=y===-1&&s.at(x,isC).find(e=>!s.quiet(e.far));if(up&&s.free(l,up.c)&&s.degree(x)>2){s.add(`Filtro LC pasa altos de ${hz(1/(TAU*Math.sqrt(l.value*up.c.value)))}`,[l,up.c]);break;}}
 }
}
/** Filters and dividers of resistors and capacitors. In a larger circuit they are everywhere and say nothing. */
export function plainShapes(s){
 const twin=s.list(isR);
 // Two T of opposite parts in parallel.
 for(const r1 of twin)for(const m of s.of(r1)){if(s.quiet(m))continue;const a=s.far(r1,m),r2=s.at(m,isR,r1).find(e=>e.far!==a&&!s.quiet(e.far)),c=s.toQuiet(m,isC);if(!r2||!c||s.quiet(a))continue;const c1=s.at(a,isC).find(e=>!s.quiet(e.far)&&s.between(e.far,r2.far,isC).length&&s.toQuiet(e.far,isR));if(c1&&s.free(r1,c.c)){s.add(`Filtro doble T: rechaza ${hz(1/(TAU*r1.value*c1.c.value))}`,[r1,r2.c,c.c,c1.c,...s.between(c1.far,r2.far,isC),s.toQuiet(c1.far,isR).c]);return;}}
 for(const v of s.signals.size?[...s.signals]:[...s.rails.keys()])for(const [series,shunt,name]of [[isR,isC,'pasa bajos'],[isC,isR,'pasa altos']]){
  let n=v,last=null,stages=[];for(;;){const e=s.at(n,series).find(e=>e.c!==last&&!s.quiet(e.far)&&s.toQuiet(e.far,shunt)&&!stages.some(k=>k[0]===e.c));if(!e||!s.free(e.c))break;stages.push([e.c,s.toQuiet(e.far,shunt).c]);last=e.c;n=e.far;}
  if(!stages.length)continue;const f=hz(1/(TAU*stages[0][0].value*stages[0][1].value));
  // A coupling after a filter of the other kind lets a band through.
  if(stages.length===1){const [r,c]=stages[0],next=s.at(n,shunt).find(e=>!s.quiet(e.far)&&s.toQuiet(e.far,series));if(next&&s.free(r,c,next.c)){const low=s.toQuiet(next.far,series).c;s.add(`Filtro RC pasa banda, de ${[1/(TAU*r.value*c.value),1/(TAU*next.c.value*low.value)].sort((a,b)=>a-b).map(hz).join(' a ')}`,[r,c,next.c,low]);return;}}
  s.add(`Filtro RC ${name} de ${f}`+(stages.length>1?`, ${stages.length} etapas`:''),stages.flat());return;
 }
 for(const c of s.list(c=>c.type==='pot')){const [a,b,w]=s.of(c);if(w!==a&&w!==b&&a!==b&&s.free(c)&&[a,b].some(n=>s.quiet(n)||s.fed(n))&&w!==undefined){s.add('Divisor ajustable con potenciómetro',[c]);return;}}
 for(const c of twin)for(const [n,far]of [s.of(c),[...s.of(c)].reverse()]){
  if(s.quiet(n)||far===undefined||far===-1||!s.free(c)||!(s.rails.has(far)||s.signals.has(far)))continue;const low=s.at(n,isR,c).filter(e=>e.far===-1);if(!low.length)continue;
  const sensor=[c,...low.map(e=>e.c)].find(q=>q.type!=='resistor'),part=parallel(low.map(e=>e.c)),share=part/(part+c.value);if(share>.98||share<.02)continue;
  s.add(sensor?`Divisor de tensión con ${sensor.type==='ldr'?'sensor de luz (LDR)':'sensor de temperatura (termistor)'}`:`Divisor de tensión (salida ${format(of3(share*100),'%')} de la entrada)`,[c,...low.map(e=>e.c)]);return;
 }
}

// ---- Chips ----
export function chipShapes(s){
 for(const c of s.list(c=>c.type==='555')){
  const [g,trig,out,,vcc,dis,thr]=s.of(c),cap=s.toQuiet(thr,isC)?.c,up=(a,b)=>s.between(a,b,q=>isR(q)||q.type==='pot')[0];
  if(trig===thr&&cap){const ra=up(vcc,dis),rb=up(dis,thr),ro=up(out,thr);s.add('Temporizador 555 como oscilador'+(ra&&rb?` de ${hz(1.443/((ra.value+2*rb.value)*cap.value))}`:ro?` de ${hz(.721/(ro.value*cap.value))}`:''),[c,ra,rb,ro,cap],{kind:'timer'});}
  else if(thr===dis&&cap){const r=up(vcc,thr);s.add('Temporizador 555 como monoestable'+(r?`: pulsos de ${format(of3(1.0986*r.value*cap.value),'s')}`:''),[c,r,cap],{kind:'timer'});}
  else s.add('Temporizador 555',[c],{kind:'timer'});void g;
 }
 for(const c of s.list(c=>['regulator','regulatorneg'].includes(c.type)))s.out.push({kind:'regulator',name:`Regulador lineal de ${volts(c.type==='regulatorneg'?-Math.abs(c.value):c.value)}`,parts:[c]});
 for(const c of s.list(c=>c.type==='lm317')){const [,out,adj]=s.of(c),r1=s.between(out,adj,isR)[0],r2=s.at(adj,q=>isR(q)||q.type==='pot').find(e=>e.far===-1)?.c;
  s.out.push(r1&&r2?{kind:'regulator',name:`Regulador lineal ajustable a ${volts(c.value*(1+r2.value/r1.value))}`,parts:[c,r1,r2]}:r1&&adj!==-1?{kind:'regulator',name:`Fuente de corriente de ${format(of3(c.value/r1.value),'A')} con LM317`,parts:[c,r1]}:{kind:'regulator',name:'Regulador lineal ajustable',parts:[c]});}
 // A chip with its own switch makes a converter out of the coil beside it.
 for(const c of s.list(c=>['buckreg','boostreg','tl494','sg3525','offline'].includes(c.type)&&!s.used.has(c.id))){for(const l of s.list(isL))if(s.free(l))s.used.add(l.id);if(['tl494','sg3525','offline'].includes(c.type)&&!s.out.some(b=>['converter','halfbridge'].includes(b.kind)))s.add(c.type==='offline'?'Fuente conmutada flyback aislada':'Convertidor conmutado con controlador PWM',[c],{kind:'converter'});}
 const modules={buckreg:'Convertidor reductor integrado',boostreg:'Convertidor elevador integrado',dcdc:'Convertidor DC-DC aislado',acdc:'Fuente AC-DC',chargepump:'Bomba de carga',audioamp:'Amplificador de audio integrado',l293d:'Puente H integrado',uln2003:'Arreglo de Darlington para cargas',optocoupler:'Aislación con optoacoplador',digiso:'Aislación digital',logicopto:'Aislación con optoacoplador',optoac:'Detector de red con optoacoplador',ssr:'Relé de estado sólido',optotriac:'Disparo aislado de triac',inamp:'Amplificador de instrumentación integrado',inampsupply:'Amplificador de instrumentación integrado',cd4046:'Lazo de enganche de fase (PLL)',cd4047:'Multivibrador integrado',adc:'Conversor analógico-digital',mcp3008:'Conversor analógico-digital',ads1115:'Conversor analógico-digital',hx711:'Amplificador para celda de carga',dac:'Conversor digital-analógico',mcp4922:'Conversor digital-analógico',mcp4725:'Conversor digital-analógico',solarcell:'Generador solar',wscontroller:'Tira de LED direccionables',motor3ac:'Motor trifásico',servo:'Servomotor'};
 for(const c of s.list(c=>modules[c.type]&&!s.used.has(c.id)))s.out.push({kind:'module',name:modules[c.type],parts:[c]});
}
const families=[
 ['compuertas','compuerta',/^(and|or|not|nand|nor|xor|xnor|buffer|hc(00|02|03|04|05|07|08|09|10|11|12|14|15|20|21|22|27|30|32|33|86|132|133|136)|cd40(02|50|72|75|77|78)|lvc.*)$/],
 ['flip-flops','flip-flop',/^(dff|jkff|hc(73|107|109|112)|cd4027)$/],['latches','latch',/^(srlatch|dlatch|hc(259|279|373|573)|cd40(43|44))$/],
 ['contadores','contador',/^(counter|hc(90|93|160|161|162|163|168|169|190|191|192|193|390|393|590)|cd40(17|20|22|24|29|33|40|60)|cd45(10|16|18|20))$/],
 ['registros','registro',/^(hc(164|165|166|173|174|175|194|195|273|374|377|378|574|594|595|670)|cd40(14|15|21|94))$/],
 ['multiplexores','multiplexor',/^(mux|hc(151|153|157|158|251|253|257|258|352)|cd40(51|52|53|66|67)|analogspdt)$/],
 ['decodificadores','decodificador',/^(seven|hc(42|47|137|138|139|145|147|148|154|155|156|237|238)|cd4028|cd4543)$/],
 ['circuitos aritméticos','circuito aritmético',/^hc(85|181|280|283|688)$/],['buffers de bus','buffer de bus',/^hc(125|126|240|241|244|245|365|366|367|368|540|541)$/],
 ['monoestables','monoestable',/^(hc(121|123|221)|cd4538)$/],['memorias','memoria',/^(parmemory|i2ceeprom|spimemory)$/],['pantallas','pantalla',/^(display|segdisplay|lcd1602|lcdi2c|oled)$/]];
export function logicShapes(s){
 const io=c=>{const n=s.of(c);return {c,ins:n.slice(0,-1),out:n.at(-1)};},gates=(...types)=>s.list(c=>types.includes(c.type)).map(io),simple=gates('and','or','not','nand','nor','xor','xnor');
 for(const type of ['nand','nor'])for(const a of gates(type))for(const b of gates(type))if(a!==b&&s.free(a.c,b.c)&&a.ins.includes(b.out)&&b.ins.includes(a.out))s.add('Biestable RS con compuertas '+type.toUpperCase(),[a.c,b.c]);
 const same=(a,b)=>a.ins.length===b.ins.length&&a.ins.every(n=>b.ins.includes(n));
 for(const x of gates('xor'))for(const y of gates('xor')){if(x===y||!y.ins.includes(x.out)||!s.free(x.c,y.c))continue;const carry=y.ins.find(n=>n!==x.out),first=gates('and').find(g=>same(g,x)),second=gates('and').find(g=>same(g,y)||g.ins.includes(carry)&&g.ins.includes(x.out)),join=first&&second&&gates('or','xor').find(g=>g.ins.includes(first.out)&&g.ins.includes(second.out));if(join)s.add('Sumador completo de 1 bit',[x.c,y.c,first.c,second.c,join.c]);}
 for(const x of gates('xor')){const g=gates('and').find(g=>same(g,x)&&s.free(g.c));if(g&&s.free(x.c))s.add('Semisumador',[x.c,g.c]);}
 // An odd ring of inverters never rests.
 const turn=gates('not');for(const t of turn){const ring=[t];for(let n=t.out;;){const next=turn.find(k=>k.ins[0]===n);if(!next||ring.includes(next)&&next!==t)break;if(next===t){if(ring.length%2&&ring.length>1&&s.free(...ring.map(k=>k.c)))s.add(`Oscilador en anillo de ${ring.length} inversores`,ring.map(k=>k.c));break;}ring.push(next);n=next.out;}}
 const found=[];for(const [many,one,test]of families){const parts=s.list(c=>test.test(c.type)&&!s.used.has(c.id));if(parts.length)found.push({many,one,parts});}
 const chips=found.flatMap(f=>f.parts);if(!chips.length)return;found.sort((a,b)=>b.parts.length-a.parts.length);
 const plain=chips.every(c=>simple.some(g=>g.c===c)),say=f=>f.parts.length+' '+(f.parts.length>1?f.many:f.one);
 s.out.push({kind:'logic',name:plain?(chips.length>1?`Lógica combinacional de ${chips.length} compuertas`:`Compuerta ${chips[0].type.toUpperCase()}`):chips.length===1?found[0].one==='compuerta'?'Compuerta lógica':found[0].one[0].toUpperCase()+found[0].one.slice(1)+' digital':'Sistema digital: '+found.slice(0,5).map(say).join(', '),parts:chips});
}
const partners={lcd1602:'pantalla LCD',lcdi2c:'pantalla LCD',oled:'pantalla OLED',encoder:'encoder',servo:'servo',hcsr04:'ultrasonido',dht:'sensor DHT',ds18b20:'sensor DS18B20',mpu6050:'acelerómetro',si7021:'sensor de humedad',i2ctemp:'sensor de temperatura',lm35:'sensor LM35',ldr:'sensor de luz',thermistor:'termistor',ws2812:'tira de LED',ws2811:'tira de LED',rgbstrip:'tira RGB',rgbled:'LED RGB',led:'LED',button:'pulsador',switch:'interruptor',pot:'potenciómetro',buzzer:'zumbador',speaker:'parlante',relay:'relé',relay2:'relé',l293d:'puente H',uln2003:'ULN2003',stepper:'motor paso a paso',motor:'motor',hc595:'registro 74HC595',rtc:'reloj',i2ceeprom:'memoria',spimemory:'memoria SPI',mcp3008:'conversor A/D',ads1115:'conversor A/D',mcp4725:'conversor D/A',mcp4922:'conversor D/A',hx711:'celda de carga',pcf8574:'expansor de puertos',mcp23017:'expansor de puertos',segdisplay:'display',display:'display',hallswitch:'sensor Hall'};
const boardNames={arduino:'Arduino Uno',arduinomega:'Arduino Mega',arduinomicro:'Arduino Micro',atmega328:'ATmega328',attiny85:'ATtiny85',esp32:'ESP32',esp8266:'ESP8266',esp32c3:'ESP32-C3',esp32s3:'ESP32-S3',pico:'Raspberry Pi Pico',bluepill:'STM32 Blue Pill'};
export function boardShapes(s){
 for(const c of s.list(c=>boardSpecs[c.type])){
  // Through a resistor or a transistor it is still a part of the board's work.
  const near=new Map(),pins=new Set(s.of(c).filter(n=>n!==undefined&&!s.quiet(n)));const look=(n,depth)=>{for(const q of s.graph.at(n)){if(q.c===c)continue;const name=partners[q.c.type];if(name)near.set(q.c,name);if(depth&&(q.pin<2&&isR(q.c)||three(q.c)&&q.pin===1)){const far=isR(q.c)?s.far(q.c,n):s.of(q.c)[0];if(far!==undefined&&!s.quiet(far)&&!pins.has(far))look(far,depth-1);}}};
  for(const n of pins)look(n,2);const names=[...new Set(near.values())];
  if(names.length<=4)for(const q of near.keys())if(!three(q)&&!isR(q))s.used.add(q.id);
  s.out.push({kind:'board',name:(boardNames[c.type]||c.name)+(names.length?' con '+names.slice(0,4).join(', ').replace(/, ([^,]*)$/,names.length>4?', $1 y otros':' y $1'):''),parts:[c,...near.keys()]});
 }
}
