// A time that somebody chose, calculated whole before it is seen, with changes that happen at their instant: a
// potentiometer that goes from one end to the other, a switch that closes, a source that rises.
//
// Between two changes the circuit is always the same, and each of those stretches goes on from the state in which the
// one before ended. Without changes there is a single stretch, and it gives the same as any other capture.
import {simulate,topology,cableReport,overloadText} from './engine.mjs';
import {withFidelity} from './fidelity.mjs';
import {joinTrails} from './trail.mjs';
import {byType,format,parseValue} from './catalog.mjs';
import {control} from './controls.mjs';
import {interferencePresets} from './interference.mjs';
import {modelDefinitions} from './model-definitions.mjs';
import {validateProperty} from './project.mjs';
import {normalizeActions,MOST_ACTIONS} from './settings.mjs';
import {rowsOf,buffersOf} from './packed-series.mjs';

/** How many pieces a capture is handed over in, and in how many steps something moves little by little. */
export const PIECES=40;
const RAMP=100;

// ---- what can be changed ----
const sides={switch:['Abierta','Cerrada'],button:['Suelto','Apretado'],logic:['0 (bajo)','1 (alto)'],limitswitch:['En reposo','Accionado']};
const still=new Set(['ground','probe','netlabel','note','wattmeter','voltmeter','ammeter','ohmmeter','bsource','pwl','kicadpart','block']);
const others={frequency:['Frecuencia','Hz'],offset:['Nivel continuo','V'],duty:['Ciclo de trabajo','%'],illumination:['Iluminación','lx'],temperature:['Temperatura','°C']};
const plainUnit=unit=>/^(Ω|V|A|F|H|Hz|W|s)(?: |$)/.exec(unit||'')?.[1]||'';
/** The properties of a part that may change while it is simulated, what is usually moved by hand first. */
export function changeable(c){
 if(!c||still.has(c.type)||byType[c.type]?.model==='symbol')return [];
 const out=[],put=(property,label,unit,options)=>{if(!out.some(o=>o.property===property))out.push({property,label,unit,...(options?{options}:{}),value:c[property]});};
 if(sides[c.type]){put('value','Estado','',sides[c.type]);return out;}
 if(c.type==='dip'){put('value','Contactos cerrados','',Array.from({length:8},(_,i)=>i?[1,2,3].filter(k=>i>>k-1&1).join(' y '):'Ninguno'));return out;}
 if(c.type==='encoder')put('pressed','Pulsador','',['Suelto','Apretado']);
 const hand=control(c);if(hand)put(hand.property,hand.label,hand.property==='position'?'%':others[hand.property]?.[1]||'');
 if(Number.isFinite(c.value))put('value',c.type==='encoder'?'Posición':'Valor',c.type==='encoder'?'clics':plainUnit(c.unit));
 for(const [property,[label,unit]]of Object.entries(others))if(Number.isFinite(c[property]))put(property,label,property==='offset'&&['isource','current'].includes(c.type)?'A':unit);
 for(const [property,f]of Object.entries(modelDefinitions[c.type]?.fields||{}))if(f.options&&Number.isFinite(c[property]))put(property,f.label,'',f.options);
 if(c.type==='encoder')out.sort((a,b)=>(b.property==='value')-(a.property==='value'));
 return out;
}
export const changeOf=(c,property)=>changeable(c).find(o=>o.property===property)||null;
/** A value as it is read and as it is typed: a position goes in percent. */
export function valueText(change,value){
 // The level of a logic input is drawn in volts.
 if(change.options)return change.options[value]??(change.options===sides.logic&&value>0?sides.logic[1]:String(value));
 if(change.unit==='%')return Number((value*100).toPrecision(6)).toLocaleString('es-AR',{maximumSignificantDigits:6})+' %';
 return ['','clics','°C','lx'].includes(change.unit)?Number(value.toPrecision(6)).toLocaleString('es-AR',{useGrouping:false,maximumSignificantDigits:6})+(change.unit?' '+change.unit:''):format(value,change.unit);
}
export function readValue(change,text){
 const plain=String(text).trim().replace(/(°C|lx|clics)$/,'').trim();
 return change.unit==='%'?parseValue(plain.replace(/%$/,'').trim())/100:parseValue(plain);
}

// ---- the actions ----
export {normalizeActions,MOST_ACTIONS};
/** What is wrong with an action, in words, or an empty text. */
export function actionProblem(project,action,duration){
 const c=project.components.find(c=>c.id===action.component);if(!c)return 'La pieza ya no está en el esquema.';
 const change=changeOf(c,action.property),asked=[action.value,action.from].filter(v=>v!==undefined);if(!change)return `${c.ref} no tiene esa propiedad.`;
 if(!(action.at<duration))return `Ocurre después del final (${format(duration,'s')}).`;
 if(change.unit==='%'&&asked.some(v=>!(v>=0&&v<=1)))return 'Usá un valor entre 0 % y 100 %.';
 const {options}=change;if(options&&asked.some(v=>options[v]===undefined&&!(options===sides.logic&&v===change.value)))return `Usá uno de sus estados: ${options.map((o,i)=>o.startsWith(i+' ')?o:`${i} (${o})`).join(', ')}.`;
 try{for(const v of [action.value,action.from])if(v!==undefined)validateProperty(c,action.property,v);}catch(error){return error.message;}
 return '';
}
/** Another kind of noise from outside comes with what is usual for it, as when it is chosen by hand. What another action sets stays. */
const spelled=(project,actions)=>actions.flatMap(a=>{
 if(a.property!=='kind'||project.components.find(c=>c.id===a.component)?.type!=='emi')return [a];
 return [...Object.entries(interferencePresets[a.value]||{}).filter(([property])=>!actions.some(o=>o.component===a.component&&o.property===property&&o.at===a.at)).map(([property,value])=>({component:a.component,property,value,at:a.at})),a];
});
const inOrder=list=>list.map((a,i)=>[a,i]).sort(([a,i],[b,j])=>a.at-b.at||i-j).map(([a])=>a);
/** Whether a property goes from one state to the next, with nothing in between. */
const inJumps=(c,property)=>!!changeOf(c,property)?.options||!!modelDefinitions[c.type]?.fields?.[property]?.integer;
/** Where a property is just before an action: one that takes its time may be cut short by the next. */
export function valueBefore(project,actions,index){
 const {component,property}=actions[index],c=project.components.find(c=>c.id===component),order=inOrder(spelled(project,actions.map((a,i)=>({...a,i})))).filter(a=>a.component===component&&a.property===property),whole=inJumps(c,property);let now=order[0].from??c[property];
 for(let k=0;order[k].i!==index;k++){const a=order[k],share=a.over&&!whole?Math.min(1,(order[k+1].at-a.at)/a.over):1;now+=(a.value-now)*share;}
 return now;
}
/** The parts as each action leaves them, for whoever has to see all that happens. */
export function movedParts(project,actions){
 const now=new Map(),out=[];for(const {component,property,value,from}of inOrder(spelled(project,actions))){const drawn=project.components.find(c=>c.id===component);if(!drawn)continue;if(from!==undefined&&!now.has(component))out.push({...drawn,[property]:from});const next={...(now.get(component)||drawn),[property]:value};now.set(component,next);out.push(next);}
 return out;
}
/** The changes of a capture one by one, in order: `{at, component, property, value}`. What moves little by little goes in steps. */
function changesOf(project,actions,duration,samples){
 const out=[],byTarget=new Map();for(const a of inOrder(spelled(project,actions))){const key=a.component+'|'+a.property;if(!byTarget.has(key))byTarget.set(key,[]);byTarget.get(key).push(a);}
 for(const list of byTarget.values()){
  const [{component,property,from}]=list,c=project.components.find(c=>c.id===component),whole=inJumps(c,property),level=value=>c.type==='logic'&&value===1?c.value||byType.logic.value:value,put=(at,value)=>out.push({at,component,property,value:level(value)});let now=from??c[property];if(now!==c[property])put(0,now);
  list.forEach((a,k)=>{
   const until=list[k+1]?.at??Infinity,start=now;
   if(!a.over||whole){put(a.at,now=a.value);return;}
   // In the middle of each step it is where it has to be. One that is interrupted stays where it had got to.
   const count=Math.max(2,Math.min(RAMP,Math.floor(samples*a.over/duration/2)));
   for(let i=0;i<count;i++){const at=a.at+a.over*i/count;if(at>=until)return;put(at,now=start+(a.value-start)*(i+.5)/count);}
   if(a.at+a.over<until)put(a.at+a.over,now=a.value);
  });
 }
 return inOrder(out).filter(change=>change.at<duration);
}
/** What was moved, for whoever reads the wave: each action with its text and with its end. */
export function marksOf(project,actions){
 return inOrder(actions).map(a=>{const c=project.components.find(c=>c.id===a.component),change=changeOf(c,a.property);return {time:a.at,over:a.over||0,label:c.ref+' '+valueText(change,a.value)};});
}
/** The stretches between one change and the next, from `start` to `end`, with the samples of each one. */
export function stagesOf(project,{actions=[],duration,steps,samples=steps,start=0,end=duration}){
 const changes=changesOf(project,actions,duration,samples),near=Math.min(duration,1)*1e-9,cuts=[0];for(const {at}of changes)if(at-cuts.at(-1)>near)cuts.push(at);
 const stages=cuts.map((from,i)=>({from,to:cuts[i+1]??duration,changes:changes.filter(c=>c.at>=from-near/2&&(i+1>=cuts.length||c.at<cuts[i+1]-near/2))})),dt=(end-start)/steps;
 // What changed before the start is already in the circuit. A window may be much narrower than two changes that count as one.
 const edge=Math.max(8*Number.EPSILON*end,Math.min(near,(end-start)*1e-6)),before=stages.filter(s=>s.from<start-edge).flatMap(s=>s.changes),seen=stages.filter(s=>s.to>start+edge&&s.from<end-edge).map(s=>({from:Math.max(s.from,start),to:Math.min(s.to,end),changes:s.from<start-edge?[]:s.changes}));
 if(seen.length)seen[0]={...seen[0],changes:[...before,...seen[0].changes],jumped:start>0&&seen[0].changes.length>0};
 return seen.map((s,i)=>({jumped:i>0,...s,steps:Math.max(2,Math.min(64000,Math.round((s.to-s.from)/dt)))}));
}

// ---- the calculation ----
function moved(project,changes){
 if(!changes.length)return project;const next=new Map();
 for(const {component,property,value}of changes)next.set(component,{...(next.get(component)||project.components.find(c=>c.id===component)),[property]:value});
 return {...project,components:project.components.map(c=>next.get(c.id)||c)};
}
const spare=({series,topology,...result})=>{const {index,...top}=topology;return {...result,topology:top};};
/** Calculates it. `run` says {duration, steps, actions, start, end, state, options}. `onPiece({pieces, state, topology})` gets the
 * samples as they come, packed, with the state in which they end: it has to copy or hand them over before returning. Gives back the
 * result without its samples. */
export function calculateTimed(project,run,{onPiece=()=>{},onProgress=()=>{}}={}){
 const {duration,options,start=0,end=duration}=run,stages=stagesOf(project,run),total=stages.reduce((n,s)=>n+s.steps,0),every=Math.max(1,Math.ceil(total/PIECES));
 let state=run.state||null,circuit=project,done=0,sent=0,waiting=[],unevents=false,unedged=false,result=null;const warnings=new Set(),overloads=[],trails=[];
 const hand=(from,force=false)=>{for(const w of from.notices||from.warnings)warnings.add(w);unevents||=!!from.unevents;unedged||=!!from.unedged;waiting.push(from.series);if(!force&&done-sent<every)return;sent=done;onPiece({pieces:waiting,state:from.state,warnings:[...warnings],overloads:[...overloads],unevents,unedged});waiting=[];};
 for(const stage of stages){
  circuit=moved(circuit,stage.changes);const before=done,from=state?state.time:stage.from,captureEvents=options.captureEvents!==false&&!unevents;
  result=simulate(circuit,{...options,mode:'transient',captureEvents,compactCapture:true,packed:true,kept:true,long:true,jumped:stage.jumped,initialState:state,duration:stage.to-from,steps:stage.steps,pieceSteps:every,
   onPiece:piece=>{done=before+Math.round(stage.steps*(piece.state.time-from)/(stage.to-from));hand(piece,true);},onProgress:(_,time)=>onProgress((from+time-start)/(end-start),from+time,end)});
  // The next stretch goes on from the lists of this state, and changes them: what is handed over is a copy.
  done=before+stage.steps;state=result.state;trails.push(result.followed);for(const o of result.overloads)overloads.push({...o,from:stage.from,to:stage.to});hand(result,stage===stages.at(-1));
 }
 return {...spare(result),warnings:[...warnings],overloads,duration:end-start,startTime:start,steps:total,unevents,unedged,...(trails.some(Boolean)?{followed:joinTrails(trails)}:{})};
}
/** The same for a worker: what it hands over goes by `post`, that takes a message and the lists that go with it. */
export function answerTimed({id,project,run},post,progress){
 const result=calculateTimed(project,run,{onPiece:piece=>post({id,piece},piece.pieces.flatMap(buffersOf)),onProgress:progress});post({id,done:result});
}

// ---- in the window ----
/** The samples of a capture, as they arrive. */
export class TimedTrace{
 constructor(){this.pieces=[];this.states=[];this.warnings=[];this.overloads=[];this.unevents=this.unedged=false;}
 add({pieces,state,warnings=[],overloads=[],unevents,unedged}){
  // Each stretch starts by repeating the sample where the one before ended.
  for(const packed of pieces){const last=this.pieces.at(-1),rows=rowsOf(packed);if(last&&rows[0].time<=last.at(-1).time)rows.shift();if(rows.length)this.pieces.push(rows);}
  this.states.push(state);this.warnings=warnings;this.overloads=overloads;this.unevents||=unevents;this.unedged||=unedged;
 }
 get time(){return this.states.at(-1)?.time??0;}
 /** How many samples were asked for so far, without those that the edges added. */
 get steps(){return Math.max(1,this.pieces.reduce((n,rows)=>n+rows.reduce((k,r)=>k+(r.event||r.edge?0:1),0),0)-1);}
 /** All of them. With more edges than fit none is kept: a trace that has them only at the beginning would mislead. */
 series(readings){
  const rows=this.pieces.flat().filter(r=>r.peak||!(r.edge?this.unedged:r.event&&this.unevents)),last=rows.at(-1);if(this.unedged)for(const r of rows)if(r.crowded)r.thin=true;rows[rows.length-1]={time:last.time,nodes:last.nodes,readings};return rows;
 }
}
/** A capture with what its cables stood in all of it, and not only in its last stretch. One that carried too much only for a while says when. */
export function wholeCapture(project,{typical,cables}={},trace,result){
 const drawn=withFidelity(project,{typical,cables}),series=trace.series(result.readings),{wireEffects,overloads,warnings}=cableReport(drawn,series,result.readings),worst=new Map();
 for(const o of trace.overloads)if(!overloads.some(w=>w.id===o.id)&&!(worst.get(o.id)?.rms>=o.rms))worst.set(o.id,o);
 return {...result,series,states:trace.states,wireEffects,warnings:[...result.warnings,...warnings,...[...worst.values()].map(o=>overloadText(drawn,o,`, de ${format(o.from,'s')} a ${format(o.to,'s')}`))]};
}
/** Asks a worker for a capture. `stop()` leaves it where it is, and gives what there is up to there; `drop()` throws it away. */
export class TimedJob{
 constructor(worker,project,run,{onProgress=()=>{}}={}){
  Object.assign(this,{worker,project,run,trace:new TimedTrace(),over:false});
  this.finished=new Promise((resolve,reject)=>{Object.assign(this,{resolve,reject});});this.finished.catch(()=>{});
  worker.onerror=()=>this.end(()=>this.reject(Error('No se pudo iniciar el motor de simulación.')));
  worker.onmessage=({data})=>{
   if(this.over)return;if(data.error)return this.end(()=>this.reject(Object.assign(Error(data.error),{components:data.components||[]})));
   if(data.piece)this.trace.add(data.piece);else if(data.done)this.finish(data.done);else if(data.progress!==undefined)onProgress(data);
  };
  worker.postMessage({id:1,kind:'timed',project,run,progress:true});
 }
 finish(result){this.end(()=>{try{this.resolve(wholeCapture(this.project,this.run.options,this.trace,result));}catch(error){this.reject(error);}});}
 end(then){if(this.over)return;this.over=true;this.worker.terminate();then();}
 drop(message='Se canceló el cálculo.'){this.end(()=>this.reject(Object.assign(Error(message),{dropped:true})));}
 /** What a capture needs besides its samples is in the state where the last piece ended. */
 stop(){
  const {trace,run,project}=this,state=trace.states.at(-1);if(!state)return this.drop();const {typical,cables,automaticReference}=run.options||{},{index,...top}=topology(withFidelity(project,{typical,cables}),{automaticReference});
  this.finish({mode:'transient',warnings:trace.warnings,topology:top,readings:state.readings,state,startTime:0,duration:state.time,steps:trace.steps,stopped:true});
 }
}
