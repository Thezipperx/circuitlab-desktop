import {simulate} from './engine.mjs';
import {runAnalysis,planAnalysis} from './analysis.mjs';
import {adviseCircuit} from './part-advice.mjs';
import {packSeries,buffersOf} from './packed-series.mjs';
import {answerTimed} from './timed-run.mjs';
import {sameData} from './values.mjs';
// The window sends the whole project every time. While it says the same, the copy of before is used, and what
// was worked out from it.
let last=null;
const steady=project=>last!==null&&sameData(last,project)?last:(last=project);
// Whoever asks for it hears how far a long calculation is, a few times per second.
const FIRST_REPORT=500,EVERY=200;
// The analysis that several threads are doing among them, for the pieces that are still to come.
let work=null;
function pieces({id,from,to,project,request}){
 if(project)work=planAnalysis(project,request);const started=performance.now(),values=[],answer=more=>self.postMessage({id,from,values,spent:performance.now()-started,...more});
 for(let i=from;i<to;i++)try{values.push(work.run(i));}catch(error){answer({error:error.message,components:error.components||[]});return;}
 answer();
}
self.onmessage=({data})=>{try{
 if(data.kind==='pieces'){pieces(data);return;}
 let next=performance.now()+FIRST_REPORT;
 const onProgress=(progress,time,duration)=>{const now=performance.now();if(now<next||progress>=1)return;next=now+EVERY;self.postMessage({id:data.id,progress,time,duration});};
 if(data.kind==='analysis'){self.postMessage({id:data.id,result:runAnalysis(data.project,data.request,{onProgress:time=>onProgress(0,time)})});return;}
 if(data.kind==='timed'){answerTimed(data,(message,lists)=>self.postMessage(message,lists||[]),onProgress);return;}
 if(data.kind==='advice'){self.postMessage({id:data.id,advice:adviseCircuit(data.project,simulate(data.project,{...data.options,onProgress}))});return;}
 const started=performance.now(),project=steady(data.project),run=options=>simulate(project,{...options,kept:true,packed:!!data.packed,...(data.progress?{onProgress}:{})});
 let result;try{result=run({...data.options,...(data.options.displaySpan?{lastResort:false}:{})});}catch(error){
  // A live picture does not stop for a step that was too long: the same stretch again, with shorter ones, before settling for less.
  if(!data.options.displaySpan||!/no converge/.test(error.message))throw error;
  result=run({...data.options,steps:Math.min(64000,data.options.steps*8)});
 }
 const spent=()=>performance.now()-started,{index,...topology}=result.topology;result.topology=topology;
 if(!data.packed||result.mode==='dc'){self.postMessage({id:data.id,spent:spent(),result});return;}
 // With real cables the rows were needed as objects.
 if(!result.series.packed)result.series=packSeries(result);
 self.postMessage({id:data.id,spent:spent(),result},buffersOf(result.series));
}catch(error){self.postMessage({id:data.id,error:error.message,components:error.components||[]});}};
