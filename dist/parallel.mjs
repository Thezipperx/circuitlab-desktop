// Long analyses on every core of the computer. The pieces of a sweep do not need each other: each thread takes the next
// one, and what comes out is the same as with a single thread, in the same order.
import {planAnalysis} from './analysis.mjs';

// Starting a thread takes a while: one more has to have at least this much to do, in ms.
const WORTH=150;
// How long a thread works before it says something, and how long a free one waits for the next analysis.
const TURN=100,IDLE=30000;

/** The threads that this computer has, minus the one of the window. */
export const cores=()=>Math.max(1,(globalThis.navigator?.hardwareConcurrency||2)-1);
/** How many to use, from what was chosen: nothing is all of them. */
export const threadsFor=chosen=>{const n=Math.trunc(Number(chosen));return n>=1?Math.min(n,cores()):cores();};

export class AnalysisPool{
 constructor({create,limit=cores}){this.create=create;this.limit=limit;this.free=[];this.task=null;this.last=0;}
 /** Calculates an analysis. `onProgress` hears how many pieces are done, of how many, and on how many threads; or, of a single one, up to which `time` of the circuit it is. */
 run(project,request,{onProgress=()=>{}}={}){
  this.cancel();
  return new Promise((resolve,reject)=>{
   // The schematic can be edited while this goes on: the threads that join later have to work on the same one as the first.
   if(planAnalysis(project,request)?.count>1)({project,request}=structuredClone({project,request}));
   const plan=planAnalysis(project,request),task=this.task={id:++this.last,project,request,plan:plan&&plan.count>1?plan:null,threads:new Set(),resolve,reject,onProgress,results:[],next:0,done:0,spent:0,failed:null};
   this.start(task);
  });
 }
 cancel(){const {task}=this;if(!task)return;this.task=null;for(const thread of task.threads)thread.terminate();task.reject(Error('Se cortó el análisis.'));}
 start(task){
  let thread=this.free.pop();if(thread)clearTimeout(thread.rest);else thread=this.create();task.threads.add(thread);
  thread.onmessage=({data})=>{if(this.task===task&&data.id===task.id)this.heard(task,thread,data);};thread.onerror=()=>{if(this.task===task)this.fail(task,'No se pudo ejecutar el análisis.');};
  if(task.plan)this.give(task,thread,true);else thread.postMessage({id:task.id,kind:'analysis',project:task.project,request:task.request});
 }
 /** The next pieces for a thread that is free. The first one goes alone, to know how long they take. */
 give(task,thread,first=false){
  const left=task.plan.count-task.next;if(!left||task.failed){this.leave(task,thread);return;}
  const each=task.done?task.spent/task.done:Infinity,from=task.next,to=from+Math.max(1,Math.min(Math.floor(TURN/each),Math.ceil(left/(2*task.threads.size))));task.next=to;
  thread.postMessage({id:task.id,kind:'pieces',from,to,...(first?{project:task.project,request:task.request}:{})});
 }
 heard(task,thread,data){
  if(!task.plan){if(data.time!==undefined)task.onProgress({time:data.time});else if(data.error)this.fail(task,data.error,data.components);else this.end(task,data.result);return;}
  data.values.forEach((value,i)=>{task.results[data.from+i]=value;});task.done+=data.values.length;task.spent+=data.spent;
  // On one thread the error would be that of the first piece that fails: those before it are waited for.
  if(data.error){const at=data.from+data.values.length;if(!task.failed||at<task.failed.at)task.failed={at,error:data.error,components:data.components};}
  else task.onProgress({done:task.done,count:task.plan.count,threads:task.threads.size});
  if(this.task!==task)return;
  if(task.done===data.values.length&&!task.failed){const left=task.plan.count-task.next,more=Math.min(Math.max(1,this.limit())-1,left-1,Math.floor(left*task.spent/task.done/WORTH));for(let n=0;n<more;n++)this.start(task);}
  this.give(task,thread);
 }
 /** A thread with nothing left to do. When it is the last one, that was all. */
 leave(task,thread){
  task.threads.delete(thread);this.rest(thread);if(task.threads.size)return;
  if(task.failed){this.fail(task,task.failed.error,task.failed.components);return;}
  let result;try{result=task.plan.finish(task.results);}catch(error){this.fail(task,error.message);return;}this.end(task,result);
 }
 rest(thread){thread.onmessage=null;thread.onerror=null;this.free.push(thread);thread.rest=setTimeout(()=>{this.free=this.free.filter(t=>t!==thread);thread.terminate();},IDLE);thread.rest?.unref?.();}
 end(task,result){this.task=null;for(const thread of task.threads)this.rest(thread);task.resolve(result);}
 fail(task,message,components=[]){this.task=null;for(const thread of task.threads)thread.terminate();task.reject(Object.assign(Error(message),{components}));}
 /** Nothing stays running. */
 close(){this.cancel();for(const thread of this.free.splice(0)){clearTimeout(thread.rest);thread.terminate();}}
}
