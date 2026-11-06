import {simulate} from './engine.mjs';
import {runAnalysis} from './analysis.mjs';
self.onmessage=({data})=>{try{if(data.kind==='analysis'){self.postMessage({id:data.id,result:runAnalysis(data.project,data.request)});return;}const result=simulate(data.project,data.options);delete result.topology.index;self.postMessage({id:data.id,result});}catch(error){self.postMessage({id:data.id,error:error.message,components:error.components||[]});}};
