import {switchingTypes} from './power-devices.mjs';
import {boardSpecs} from './mcu-board.mjs';
import {niceDivision} from './sampling.mjs';

export function rcTimeConstant(project){
 const rs=project.components.filter(c=>['resistor','pot'].includes(c.type)).map(c=>c.value);
 const caps=project.components.filter(c=>['capacitor','electrolytic'].includes(c.type)).map(c=>c.value);
 return rs.length&&caps.length?Math.min(...rs)*Math.max(...caps):null;
}
// The pace of an RC charge suits a circuit that moves on its own, not one with its own clock:
// there a shunt resistor or a decoupling capacitor would set an endless wait.
export function liveRate(project,mode,span){
 if(mode!=='auto')return Number(mode);
 const tau=rcTimeConstant(project),hasPeriodic=project.components.some(c=>['ac','pulse','clock','funcgen','isource','threephase','mains','pwl','emi'].includes(c.type)||switchingTypes.has(c.type)||boardSpecs[c.type]);
 return tau&&!hasPeriodic?tau:span/4;
}
// A fixed, finer live step keeps slow motion fluid without consuming future time.
// `limit` is how many steps this computer calculates in one beat. A circuit that cannot keep up with the clock
// moves on at its own pace, in pieces of the same length, instead of in longer and longer ones.
export function liveBatch({current,target,duration,steps,speed,limit=Infinity}){
 const dt=Math.min(duration/steps,speed*.005),available=Math.floor(Math.max(0,target-current)/dt);
 const count=Math.min(2000,Math.floor(10/dt),available,Math.max(2,limit)),capped=count<available&&count>=limit;
 return count<2?null:{duration:count*dt,steps:count,lagging:capped||target-current>count*dt+.1*speed,capped};
}
// Long enough to pay for the start of each calculation, short enough to look continuous.
const BEAT=140,MEMORY=3000;
/** What the computer gives: calculation time per step, and simulated time per second of the clock. */
export class LivePace{
 constructor(){this.forget();}
 forget(){this.perStep=null;this.rest();}
 rest(){this.marks=[];}
 calculated(steps,spent){if(!(steps>0&&spent>=0))return;const each=spent/steps;this.perStep=this.perStep===null?each:this.perStep+(each-this.perStep)*.4;}
 get limit(){return this.perStep>0?Math.max(2,Math.round(BEAT/this.perStep)):Infinity;}
 reached(time,now){this.marks.push([now,time]);while(this.marks.length>2&&now-this.marks[1][0]>=MEMORY)this.marks.shift();}
 get rate(){const [a,b]=[this.marks[0],this.marks.at(-1)],elapsed=b?b[0]-a[0]:0;return elapsed>=400?(b[1]-a[1])/elapsed*1000:null;}
}
const FILL=8;
/** The time on screen when the calculation is slower than what was asked: what it covers in a few seconds.
 * A longer window would take minutes to fill. It does not change for small variations of the pace. */
export function liveWindow({span,rate,speed,shown=null}){
 if(rate===null)return shown??span;
 if(!(rate<.8*speed))return span;
 const ideal=rate*FILL;if(!(ideal>0))return shown??span;
 if(shown&&shown<span&&shown>.6*ideal&&shown<2.5*ideal)return shown;
 const wanted=10*niceDivision(ideal/10);return wanted<.8*span?wanted:span;
}
/** How many screens are kept behind the one that is seen, to go back over them in pause. */
export const HISTORY=10;
/** The end of a trace, in a shorter window. The rest is kept for when there is room for it. */
export function viewTrace(trace,window){
 if(!(window<trace.duration))return trace;
 const end=trace.state.time,start=Math.max(0,end-window),from=Math.max(0,firstVisible(trace.series,start)-1),series=trace.series.slice(from);
 return {...trace,series,startTime:start,duration:window,historyPartial:trace.historyPartial&&series[0].time>start+1e-12};
}
function firstVisible(series,time,from=0){
 let end=series.length;from=Math.min(from,end);
 while(from<end){const middle=(from+end)>>>1;if(series[middle].time<time)from=middle+1;else end=middle;}
 return from;
}
export function appendTrace(previous,incoming,span,maxPoints=96000){
 maxPoints=Math.min(maxPoints,incoming.historyPointLimit||maxPoints);
 // Preserve slice semantics for unusual caller-provided limits. Normal engine
 // budgets are positive integers and take the allocation-efficient path below.
 if(!Number.isInteger(maxPoints)||maxPoints<=0){
  const end=incoming.state.time,start=Math.max(0,end-span),series=[...(previous?.series||[]),...incoming.series.slice(previous?1:0)].filter(s=>s.time>=start-1e-12),reduced=series.length>maxPoints?series.slice(-maxPoints):series;
  return {...incoming,series:reduced,startTime:start,duration:span,historyPartial:!!(series.length>maxPoints||(previous?.historyPartial&&reduced[0]?.time>start+1e-12))};
 }
 const end=incoming.state.time,start=Math.max(0,end-span),old=previous?.series||[],fresh=incoming.series;
 let oldStart=firstVisible(old,start-1e-12),freshStart=firstVisible(fresh,start-1e-12,previous?1:0);
 const visible=old.length-oldStart+fresh.length-freshStart;
 // Keep consecutive electrical samples. A stride can turn fast pulses into
 // a plausible but false low frequency. If full history exceeds the budget,
 // show a shorter record in the requested window, leaving the old part empty.
 // Locate the retained window first, then allocate it once. Long live records
 // no longer create a full concatenation, filtered copy and truncated copy.
 let remove=visible>maxPoints?visible-Math.trunc(maxPoints):0;
 const fromOld=Math.min(remove,old.length-oldStart);oldStart+=fromOld;remove-=fromOld;freshStart+=remove;
 const reduced=new Array(old.length-oldStart+fresh.length-freshStart);let at=0;
 for(let i=oldStart;i<old.length;i++)reduced[at++]=old[i];
 for(let i=freshStart;i<fresh.length;i++)reduced[at++]=fresh[i];
 const historyPartial=!!(visible>maxPoints||(previous?.historyPartial&&reduced[0]?.time>start+1e-12));
 return {...incoming,series:reduced,startTime:start,duration:span,historyPartial};
}
