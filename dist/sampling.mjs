import {parsePwl} from './sources.mjs';
import {compileExpression} from './expression.mjs';
const converters=['buckreg','boostreg','uc3842','tl494','sg3525','offline'];
export const maximumCaptureSteps=64000;
/** The longest time that can be asked for, in seconds, when it is not drawn while it is calculated. */
export const LONGEST=3600;
const DEFAULT_DURATION=.02;
/** How fast a formula of time moves, from its changes of slope. It is asked for in every step of a live simulation. */
const rates=new Map();
function formulaRate(expression,span){
 if(!/\bt\b/.test(expression||''))return 0;const key=span+' '+expression;if(!rates.has(key)){if(rates.size>100)rates.clear();rates.set(key,measuredRate(expression,span));}return rates.get(key);
}
function measuredRate(expression,span){
 let f;try{f=compileExpression(expression,['v1','v2','t']);}catch{return 0;}
 const count=8192;for(let long=span,tries=0;tries<6;tries++,long/=16){
  let turns=0,way=0,before=f({v1:0,v2:0,t:0}),most=0;const values=new Float64Array(count);for(let i=0;i<count;i++){values[i]=f({v1:0,v2:0,t:long*(i+1)/count});most=Math.max(most,Math.abs(values[i]));}
  for(const v of values){const step=v-before;if(Math.abs(step)>1e-9*most){const now=Math.sign(step);if(way&&now!==way)turns++;way=now;}before=v;}
  if(turns<count/6)return turns>2?turns/2/long:0;
 }
 return 0;
}
/** What each source asks of the samples: its cycles per second, how many are needed for each second and how many are the least
 * that still show it. `long` is a pattern that has to be seen whole. */
function demands(parts,span){
 const list=[],cycle=(frequency,more={})=>list.push({frequency,rate:64*frequency,least:16*frequency,...more});
 // A state that lasts little needs its own samples, whatever the period is.
 const states=(frequency,shortest)=>cycle(frequency,{rate:Math.max(64*frequency,4/shortest),least:Math.max(16*frequency,2/shortest)});
 for(const c of parts){
  const f=c.frequency||100,wave=['funcgen','isource'].includes(c.type)?c.waveform??0:null;
  if(['pulse','clock'].includes(c.type)||wave===1){const on=c.duty??.5,least=Math.min(on,1-on);if(least>0)states(f,least/f);else cycle(f);}
  else if(['ac','threephase','mains'].includes(c.type))cycle(f);
  else if(wave===4){const top=Math.max(f,c.sweepFrequency||10*f);list.push({frequency:top,rate:64*top,least:4*top,long:c.sweepTime||.01});}
  else if(c.type==='pwl'||wave===9){
   // Its flat stretches and its peaks are what has to be seen; an edge between them is not.
   let points;try{points=parsePwl(c.points);}catch{continue;}const end=points.at(-1)[0],runs=[];
   for(let i=1;i<points.length;i++){const way=Math.sign(points[i][1]-points[i-1][1]),long=points[i][0]-points[i-1][0],last=runs.at(-1);if(last?.way===way)last.long+=long;else runs.push({way,long});}
   let need=0;runs.forEach((run,i)=>{const next=runs[i+1];if(!run.way)need=Math.max(need,4/run.long);else if(next?.way===-run.way)need=Math.max(need,16/(run.long+next.long));});
   if(c.repeat&&end>0)cycle(1/end,{rate:Math.max(64/end,need),least:Math.max(16/end,need/2)});else if(need&&points.length>2&&points[0][0]<span)list.push({frequency:0,rate:need,least:need/2});
  }else if(wave!==null)cycle(f);
  else if(c.type==='bsource'){const rate=formulaRate(c.expression,span);if(rate)cycle(rate);}
 }
 return list;
}
// What the samples of a long capture may take in memory, and what each part takes in one of them, more or less.
const LONG_BYTES=200e6,PART_BYTES=80,LONG_STEPS=2000;
/** `exact`: the duration was asked for as it is, even if it is the usual one. `long`: it is calculated whole before it is seen.
 * `also`: the parts as they are left by what is moved during the capture. */
export function samplingPlan(project,{duration=DEFAULT_DURATION,steps=400,timePerDiv=null,mode='transient',spectrum=false,exact=false,long=false,also=[]}={}){
 if(long){exact=true;steps=Math.max(steps,LONG_STEPS);spectrum=false;timePerDiv=null;}const longest=long?LONGEST:10;
 if(!Number.isFinite(duration)||duration<=0||duration>longest)throw Error(`La duración debe estar entre 0 y ${long?'3600 segundos (una hora)':'10 segundos'}.`);
 if(!Number.isInteger(steps)||steps<2||steps>2000)throw Error('Usá entre 2 y 2000 muestras.');
 if(mode==='dc')return {duration,steps,frequency:0,adjusted:false};
 let span=timePerDiv===null?duration:timePerDiv*10;
 if(!Number.isFinite(span)||span<=0||span>longest)throw Error('La base temporal debe mostrar una ventana de hasta 10 segundos.');
 const parts=also.length?[...project.components,...also]:project.components,asked=demands(parts,span),most=(key,list=asked)=>list.reduce((best,d)=>Math.max(best,d[key]||0),0),frequency=most('frequency'),pattern=most('long'),fast=most('frequency',asked.filter(d=>!d.long)),requestedSpan=span;let adjusted=false;
 // A spectrum needs a longer record than the time view's four-cycle preview.
 if(spectrum&&timePerDiv===null&&frequency){span=Math.max(pattern,Math.min(10,32/frequency));return {duration:span,steps:2000,frequency,adjusted:span!==requestedSpan,requestedSpan,timePerDiv:span/10,spectral:true};}
 // Four cycles make a good first view of a fast source, but a duration that was chosen stays:
 // the start of a drive lasts much longer than its carrier.
 if(fast&&span*fast*64>2000&&timePerDiv===null&&duration===DEFAULT_DURATION&&!exact&&!pattern){span=4/fast;adjusted=true;}
 // The noise from outside sets the detail, not the time that is looked at.
 const outside=Math.max(0,...parts.filter(c=>c.type==='emi'&&![1,2].includes(c.kind)).map(c=>c.frequency||0));
 // Whoever asks for a time and reads numbers, not a drawing, needs to see every cycle of a converter.
 const pace=exact?Math.max(0,...parts.filter(c=>converters.includes(c.type)).map(c=>c.frequency||0)):0;
 const count=Math.max(steps,Math.ceil(span*most('rate')),Math.min(maximumCaptureSteps,Math.ceil(span*pace*16)),Math.min(maximumCaptureSteps,Math.ceil(span*outside*10)),64);
 const captureLimit=Math.min(maximumCaptureSteps,Math.max(2000,Math.floor((long?LONG_BYTES/PART_BYTES:300000)/Math.max(1,project.components.length))));
 // Sixteen samples per cycle still draw its shape, and two in a state show that it was there.
 const limited=count>captureLimit&&captureLimit<Math.max(span*most('least'),8*span*pace);
 return {duration:span,steps:Math.min(captureLimit,count),frequency,adjusted,limited,requestedSpan,timePerDiv:span/10,
  ...(limited?{resolutionWarning:long?'Hay señales más rápidas que las muestras de una duración tan larga: para verlas bien, acercate en la gráfica y ese tramo se calcula con más detalle.':exact?'Hay señales más rápidas de lo que alcanzan las muestras de esta duración: lo que se mida de ellas no es confiable. Pedí una duración menor.':'Resolución temporal limitada: reducí s/div para distinguir los pulsos rápidos. La velocidad de dibujo se cambia en Simulación.'}:{})};
}
export function niceDivision(v){
 if(!(v>0))return 1;
 const decade=10**Math.floor(Math.log10(v));
 return ([1,2,2.5,5,10].find(n=>n*decade>=v*(1-1e-12))||10)*decade;
}
/** The screen has eight divisions of height and ten of width, as on the bench. */
export const DIVISIONS=8;
export function channelRange(values,voltsPerDiv=null,offset=0){
 if(voltsPerDiv!==null){if(!Number.isFinite(voltsPerDiv)||voltsPerDiv<=0||!Number.isFinite(offset))throw Error('Escala vertical inválida');return {min:offset-voltsPerDiv*DIVISIONS/2,max:offset+voltsPerDiv*DIVISIONS/2,voltsPerDiv};}
 let rawLo=0,rawHi=0;for(const value of values){rawLo=Math.min(rawLo,value);rawHi=Math.max(rawHi,value);}const noise=Math.max(Math.abs(rawLo),Math.abs(rawHi))*1e-6;
 const lo=Math.abs(rawLo)<=noise?0:rawLo,hi=Math.abs(rawHi)<=noise?0:rawHi;
 // Leave space for the stroke at peaks, including exact engineering steps.
 // The zero goes on a line: the middle, unless the signal is much larger to one side.
 const bipolar=lo<0&&hi>0,scale=below=>niceDivision(Math.max(-lo*1.1/below,hi*1.1/(DIVISIONS-below),1e-6));
 let below=bipolar?DIVISIONS/2:lo<0?DIVISIONS-1:1,division=scale(below);if(bipolar)for(const other of [2,6,1,7])if(scale(other)<division*.999){below=other;division=scale(other);}
 return {min:-below*division,max:(DIVISIONS-below)*division,voltsPerDiv:division};
}
/** The automatic scale of a wave. A level that hardly moves goes in the middle, with the zero still on screen: what matters of
 * a supply of 5 V happens around 5 V. */
export function waveRange(values){
 let lo=Infinity,hi=-Infinity;for(const v of values){if(v<lo)lo=v;if(v>hi)hi=v;}
 const far=Math.max(Math.abs(lo),Math.abs(hi));
 // Nothing but the last digits of a calculation: there is no detail to look for in them.
 if(far<=1e-9)return channelRange([],1);
 if(!(lo*hi>0)||!(far>1e-9)||hi-lo>.25*far)return channelRange(values);
 const division=niceDivision(far*1.1/(DIVISIONS/2)),fine=division/20,center=Number((Math.round((lo+hi)/2/fine)*fine).toPrecision(12));return channelRange([],division,center);
}
