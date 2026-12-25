import {switchingTypes} from './power-devices.mjs';
import {boardSpecs} from './mcu-board.mjs';

export function rcTimeConstant(project){
 const rs=project.components.filter(c=>['resistor','pot'].includes(c.type)).map(c=>c.value);
 const caps=project.components.filter(c=>['capacitor','electrolytic'].includes(c.type)).map(c=>c.value);
 return rs.length&&caps.length?Math.min(...rs)*Math.max(...caps):null;
}
// The pace of an RC charge suits a circuit that moves on its own, not one with its own clock:
// there a shunt resistor or a decoupling capacitor would set an endless wait.
export function liveRate(project,mode,span){
 if(mode!=='auto')return Number(mode);
 const tau=rcTimeConstant(project),hasPeriodic=project.components.some(c=>['ac','pulse','clock','funcgen','isource','threephase','pwl','emi'].includes(c.type)||switchingTypes.has(c.type)||boardSpecs[c.type]);
 return tau&&!hasPeriodic?tau:span/4;
}
// A fixed, finer live step keeps slow motion fluid without consuming future time.
export function liveBatch({current,target,duration,steps,speed}){
 const dt=Math.min(duration/steps,speed*.005),available=Math.floor(Math.max(0,target-current)/dt);
 const count=Math.min(2000,Math.floor(10/dt),available);
 return count<2?null:{duration:count*dt,steps:count,lagging:target-current>count*dt+.1*speed};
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
