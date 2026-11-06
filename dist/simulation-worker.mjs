import {simulate} from './engine.mjs';
self.onmessage=({data})=>{try{const result=simulate(data.project,data.options);delete result.topology.index;self.postMessage({id:data.id,result});}catch(error){self.postMessage({id:data.id,error:error.message});}};
