// Runs the autorouter away from the interface thread.
import {autoroute} from './router.mjs';
self.onmessage=({data})=>{
 try{
  const result=autoroute(data.input,{...data.options,onProgress:progress=>self.postMessage({progress})});
  self.postMessage({result});
 }catch(error){self.postMessage({error:error.message});}
};
