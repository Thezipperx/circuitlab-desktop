import test from 'node:test';
import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';
import {loadExample} from '../dist/examples.mjs';
import {packSeries} from '../dist/packed-series.mjs';
import {ScopeDetail} from '../dist/scope-detail.mjs';
const p=loadExample('rc'),cap=p.components.find(c=>c.type==='capacitor').id,base={mode:'transient',captureEvents:true,timestep:'adaptive',semiconductors:'physical',faults:true};
// The worker of the window, at once and in the same thread.
function bench(){
 const sent=[],workers=[],timers=[];let ready=0;
 const makeWorker=()=>{const w={ended:false,terminate(){this.ended=true;},postMessage(m){sent.push(m);this.last=m;},answer(){const {id,project,options}=this.last,r=simulate(project,options);delete r.topology.index;r.series=packSeries(r);this.onmessage({data:{id,result:r}});}};workers.push(w);return w;};
 const detail=new ScopeDetail({makeWorker,onReady:()=>ready++,wait:run=>timers.push(run),cancel:id=>{if(id)timers[id-1]=()=>{};}});return {detail,sent,workers,run:()=>timers.at(-1)(),get ready(){return ready;}};
}
const live=detail=>{let state=null,result=null;for(let i=0;i<8;i++){const options={...base,duration:.0025,steps:50,initialState:state,displaySpan:.02};detail.keep(options,.02);result=simulate(p,options);state=result.state;}return result;};
const window=(result,more={})=>({project:p,result,start:.0123,duration:2e-5,from:0,to:.02,count:0,...more});
test('un tramo visto de cerca se calcula desde el momento guardado, y da lo mismo que calcularlo todo fino',()=>{
 const b=bench(),result=live(b.detail);assert.ok(b.detail.moments.length>=3&&b.detail.moments.length<8);b.detail.want(window(result));b.run();assert.equal(b.detail.busy,true);
 const [w]=b.workers;assert.ok(b.sent[0].options.initialState.time>0&&b.sent[0].options.initialState.time<=.0123);w.answer();w.answer();assert.equal(b.detail.busy,false);assert.equal(b.ready,1);
 const series=b.detail.seriesFor(result,.0123,2e-5);assert.ok(series.filter(s=>s.time>=.0123&&s.time<=.01232).length>1000);
 const whole=simulate(p,{...base,duration:.0123,steps:12300}),at=series.reduce((best,s)=>Math.abs(s.time-.0123)<Math.abs(best.time-.0123)?s:best);assert.ok(Math.abs(at.readings[cap].voltage-whole.readings[cap].voltage)<1e-3);
 assert.equal(b.detail.seriesFor(result,.005,2e-5),null);assert.equal(b.detail.seriesFor({},.0123,2e-5),null);
});
test('no se recalcula lo que ya tiene muestras, ni dos veces lo mismo, ni lo que quedó atrás de un cambio',()=>{
 const b=bench(),result=live(b.detail);b.detail.want(window(result,{count:600}));assert.equal(b.detail.timer,null);
 b.detail.want(window(result));const timer=b.detail.timer;b.detail.want(window(result));assert.equal(b.detail.timer,timer);b.run();assert.equal(b.sent.length,1);
 // Moving on stops the one that is being calculated.
 b.detail.want(window(result,{start:.015}));assert.equal(b.workers[0].ended,true);assert.equal(b.detail.busy,false);
 b.detail.forget();b.detail.want(window(result));assert.equal(b.detail.timer,null);
});
test('una captura única se recalcula desde el comienzo, y su final también se ve',()=>{
 const b=bench(),options={...base,duration:.02,steps:400,initialState:null};b.detail.keep(options,.02);const result=simulate(p,options);
 b.detail.want(window(result,{start:.0195,duration:.001}));b.run();b.workers[0].answer();b.workers[0].answer();assert.ok(b.detail.seriesFor(result,.0195,.001));
 // With other settings of the engine, what was kept before is of no use.
 b.detail.keep({...options,temperature:80},.02);assert.equal(b.detail.moments.length,1);
});
test('si el tramo no se puede calcular, queda la captura',()=>{
 const b=bench(),result=live(b.detail);b.detail.want(window(result));b.run();b.workers[0].onmessage({data:{id:b.sent[0].id,error:'no converge'}});assert.equal(b.detail.busy,false);assert.equal(b.detail.seriesFor(result,.0123,2e-5),null);
});
test('cambiar la escala de tiempo en vivo no pierde los momentos guardados',()=>{
 const b=bench(),result=live(b.detail),count=b.detail.moments.length;
 b.detail.keep({...base,duration:.0001,steps:50,initialState:result.state,displaySpan:.001,frequency:100,adjusted:true,limited:false,requestedSpan:.001,timePerDiv:.0001},.001);assert.equal(b.detail.moments.length,count+1);
 b.detail.want(window(result));b.run();assert.equal(b.detail.busy,true);
});
