import {simulate} from './engine.mjs';
import {runAnalysis} from './analysis.mjs';
import {adviseCircuit} from './part-advice.mjs';
// Whoever asks for it hears how far a long calculation is, a few times per second.
const FIRST_REPORT=500,EVERY=200;
self.onmessage=({data})=>{try{
 if(data.kind==='analysis'){self.postMessage({id:data.id,result:runAnalysis(data.project,data.request)});return;}
 let next=performance.now()+FIRST_REPORT;
 const onProgress=(progress,time,duration)=>{const now=performance.now();if(now<next||progress>=1)return;next=now+EVERY;self.postMessage({id:data.id,progress,time,duration});};
 if(data.kind==='advice'){self.postMessage({id:data.id,advice:adviseCircuit(data.project,simulate(data.project,{...data.options,onProgress}))});return;}
 const result=simulate(data.project,data.progress?{...data.options,onProgress}:data.options);delete result.topology.index;self.postMessage({id:data.id,result});
}catch(error){self.postMessage({id:data.id,error:error.message,components:error.components||[]});}};
