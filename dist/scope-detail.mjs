// More detail where the oscilloscope looks closer. A capture in pause has the samples that were taken for the whole screen;
// a stretch of it seen from nearby is calculated again from a moment that was kept, with samples of its own.
import {unpackResult} from './packed-series.mjs';
import {TimedJob} from './timed-run.mjs';
const KEPT=60,ENOUGH=500,STEPS=3000,WAIT=250;
/** What the engine needs to go on as it did: everything but how long, how fine and from where. The scale of time of the screen
 * says nothing of the circuit: what was kept before turning its knob is still good. */
const engineOf=({mode,duration,steps,initialState,displaySpan,free,lagging,capped,resolutionWarning,asked,frequency,adjusted,limited,requestedSpan,timePerDiv,spectral,follow,...engine})=>engine;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export class ScopeDetail{
 constructor({makeWorker,onReady=()=>{},wait=(run,ms)=>setTimeout(run,ms),cancel=id=>clearTimeout(id)}){Object.assign(this,{makeWorker,onReady,wait,cancel});this.moments=[];this.worker=null;this.id=0;this.stop();}
 /** Another circuit, or another value in this one: from here on what was kept says nothing. */
 forget(){this.stop();this.moments=[];this.ready=null;}
 /** The moments of a capture of a chosen time. The circuit is the one of then, with what was moved during it. */
 keepRun({project,run,states}){this.forget();const dt=run.duration/run.steps;this.moments=[{time:0,state:null},...states].map(s=>({time:s.time,state:s.key?s:null,dt,timed:{project,run}}));}
 stop(){this.cancel(this.timer);this.timer=null;this.stretch?.drop();this.stretch=null;if(this.job){this.worker?.terminate();this.worker=null;}this.job=null;}
 get busy(){return this.job!==null;}
 /** Keeps where a stretch of the capture started. `span` is the time of a screen: a few for each one are enough. */
 keep(options,span){
  if(options.mode==='dc')return;const time=options.initialState?.time||0,engine=engineOf(options),last=this.moments.at(-1);
  if(last&&(time<last.time||!same(last.engine,engine)))this.moments=[];
  const before=this.moments.at(-1);if(before&&time-before.time<span/4)return;
  this.moments.push({time,state:options.initialState||null,engine,dt:options.duration/options.steps});if(this.moments.length>KEPT)this.moments.shift();
 }
 /** The samples of a window, if there are any better than those of the capture. */
 seriesFor(result,start,duration){const r=this.ready,slack=duration*1e-6;return r&&r.result===result&&(start>=r.from-slack||r.first)&&(start+duration<=r.to+slack||r.last)&&start<r.to&&start+duration>r.from?r.series:null;}
 /** Asks for a window with few samples. It waits a moment first: the wheel is usually still turning. */
 want({project,result,start,duration,count,from,to}){
  const key=start+'|'+duration;if(this.job?.key===key||this.asked?.key===key&&this.asked.result===result)return;
  this.stop();this.asked=null;if(count>=ENOUGH)return;
  const low=Math.max(from,start-duration/2),high=Math.min(to,start+duration*1.5),moment=this.moments.findLast(m=>m.time<=low+1e-15);if(!moment||!(high>low))return;
  this.asked={key,result};this.timer=this.wait(()=>{this.timer=null;this.run({key,project,result,low,high,moment,first:low<=from,last:high>=to});},WAIT);
 }
 /** The way to the window at the pace of the capture, and then the window. */
 async runTimed(job){
  this.job=job;const {low,high,moment}=job,{project,run}=moment.timed,part=async(state,start,end,steps)=>(this.stretch=new TimedJob(this.makeWorker(),project,{...run,state,start,end,steps})).finished;
  let result=null;try{const gap=low-moment.time,state=gap>1e-15?(await part(moment.state,moment.time,low,Math.max(2,Math.min(64000,Math.ceil(gap/moment.dt))))).state:moment.state;if(this.job!==job)return;result=await part(state,low,high,STEPS);}catch{}
  if(this.job!==job)return;this.stretch=null;this.job=null;if(result)this.ready={result:job.result,from:low,to:high,first:job.first,last:job.last,series:result.series};this.onReady();
 }
 run(job){
  if(job.moment.timed){this.runTimed(job);return;}
  this.job=job;this.worker??=this.makeWorker();const {project,moment,low,high}=job,gap=low-moment.time,id=++this.id;
  const send=(stage,initialState,duration,steps)=>{job.stage=stage;this.worker.postMessage({id,project,options:{mode:'transient',...moment.engine,initialState,duration,steps},packed:true});},fine=state=>send('fine',state,high-low,STEPS);
  const end=()=>{this.job=null;this.onReady();};
  this.worker.onerror=()=>{this.stop();this.onReady();};
  this.worker.onmessage=({data})=>{
   if(data.id!==id||this.job!==job||data.progress!==undefined)return;if(data.error)return end();
   if(job.stage==='way'){this.moments.push({time:data.result.state.time,state:data.result.state,engine:moment.engine,dt:moment.dt});this.moments.sort((a,b)=>a.time-b.time);if(this.moments.length>KEPT)this.moments.splice(1,1);fine(data.result.state);return;}
   this.ready={result:job.result,from:low,to:high,first:job.first,last:job.last,series:unpackResult(data.result).series};end();
  };
  // The way to the window goes at the pace of the capture; only the window is fine.
  if(gap>1e-15)send('way',moment.state,gap,Math.max(2,Math.min(64000,Math.ceil(gap/moment.dt))));else fine(moment.state);
 }
}
