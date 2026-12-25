// Progress and cancellation of long calculations.
import test from 'node:test';import assert from 'node:assert/strict';import {Worker} from 'node:worker_threads';import fs from 'node:fs';
import {editor} from './editor-fixture.mjs';import {simulate} from '../dist/engine.mjs';import {makeComponent} from '../dist/catalog.mjs';
import {ProgressEstimate,remainingText,RunProgress} from '../dist/run-progress.mjs';
const circuit=()=>{const c=(type,value,nets)=>Object.assign(makeComponent(type,0,0,[]),{id:type,ref:type.toUpperCase(),value,netPins:Object.fromEntries(nets.map((n,i)=>[i,n]))});return {version:1,id:'p',name:'p',wires:[],components:[{...c('ground',0,['GND'])},c('dc',5,['A','GND']),c('resistor',1000,['A','B']),c('capacitor',1e-6,['B','GND'])]};};

test('the engine reports each output sample, and reporting changes nothing',()=>{
 const options={mode:'transient',duration:.01,steps:50},seen=[],a=simulate(circuit(),options),b=simulate(circuit(),{...options,onProgress:(...x)=>seen.push(x)});
 assert.equal(seen.length,50);assert.deepEqual(seen.at(-1),[1,.01,.01]);assert.ok(seen.every((x,i)=>i===0||x[0]>seen[i-1][0]));assert.deepEqual(a.series.map(s=>s.nodes),b.series.map(s=>s.nodes));
});
test('the estimate follows the pace of the last seconds',()=>{
 const e=new ProgressEstimate();e.add(0,0);assert.equal(e.remaining(),null);e.add(.01,1000);assert.equal(e.remaining(),null);
 for(let t=2;t<=20;t++)e.add(.01*t,t*1000);assert.ok(Math.abs(e.remaining()-80000)<1);
 for(let t=21;t<=40;t++)e.add(.2+.02*(t-20),t*1000);assert.ok(Math.abs(e.remaining()-20000)<1500,String(e.remaining()));
 assert.deepEqual([null,2000,31000,58000,83000,120000].map(remainingText),['','falta muy poco','faltan unos 30 s','faltan unos 1 min','faltan unos 1 min 25 s','faltan unos 2 min']);
});
test('the bar shows the run in progress and starts over with the next one',()=>{
 const nodes={button:{},progress:{value:0},'.run-progress-text':{textContent:''}},element={hidden:true,querySelector:s=>nodes[s]};let now=0,cancelled=0;const bar=new RunProgress({element,onCancel:()=>cancelled++,now:()=>now});
 assert.equal(bar.visible,false);bar.update({id:1,progress:.25,time:.00125,duration:.005});assert.equal(element.hidden,false);assert.equal(nodes.progress.value,.25);assert.equal(nodes['.run-progress-text'].textContent,'25 % · 1.25 ms de 5 ms');
 now=10000;bar.update({id:1,progress:.5,time:.0025,duration:.005});assert.match(nodes['.run-progress-text'].textContent,/faltan unos 20 s$/);
 bar.update({id:2,progress:.1,time:.0005,duration:.005});assert.doesNotMatch(nodes['.run-progress-text'].textContent,/falta/);nodes.button.onclick();assert.equal(cancelled,1);bar.hide();assert.equal(element.hidden,true);
});
test('Cancel stops the engine and leaves the button ready for another run',()=>{
 const e=editor();e.get('analysis').value='transient';e.get('simulation-playback').value='single';e.get('simulate-btn').onclick();assert.equal(e.posts.length,1);assert.equal(e.get('simulate-btn').disabled,true);
 const first=e.ctx.worker;first.onmessage({data:{id:e.posts[0].id,progress:.1,time:.001,duration:.01}});assert.equal(e.ctx.runProgress.shown.progress,.1);
 e.run('cancelSimulation()');assert.equal(first.ended,true);assert.notEqual(e.ctx.worker,first);assert.equal(e.ctx.pending,null);assert.equal(e.ctx.runProgress.shown,null);assert.equal(e.get('simulate-btn').disabled,false);assert.equal(e.get('simulate-btn').textContent,'▶ Simular');assert.equal(e.get('status-text').textContent,'Cálculo cancelado');
 e.get('simulate-btn').onclick();assert.equal(e.posts.length,2);e.reply();assert.ok(e.ctx.result);assert.equal(e.get('scope-status').textContent,'SIMULADO');
 e.run('cancelSimulation()');assert.equal(e.get('scope-status').textContent,'SIMULADO');
});
test('cancelling a live run pauses it',()=>{
 const e=editor();e.get('analysis').value='transient';e.get('simulation-playback').value='live';e.now(0);e.get('simulate-btn').onclick();for(let t=1;!e.posts.length&&t<50;t++){e.now(t*100);for(const [id,x]of [...e.timers]){e.timers.delete(id);x.fn();}}
 assert.ok(e.posts.length);const w=e.ctx.worker;w.onmessage({data:{id:e.posts.at(-1).id,progress:.2,time:.001,duration:.01}});e.run('cancelSimulation()');assert.equal(e.ctx.liveMode,false);assert.equal(w.ended,true);assert.equal(e.get('simulate-btn').textContent,'▶ Simular');
});
test('a change in the circuit does not wait for a long calculation that lost its use',()=>{
 const e=editor();e.get('analysis').value='transient';e.get('simulation-playback').value='single';e.get('simulate-btn').onclick();const w=e.ctx.worker;w.onmessage({data:{id:e.posts[0].id,progress:.1,time:.001,duration:.01}});
 e.run('calculationChanged()');assert.equal(e.posts.length,1);w.onmessage({data:{id:e.posts[0].id,progress:.2,time:.002,duration:.01}});
 assert.equal(w.ended,true);assert.equal(e.posts.length,2);e.reply();assert.ok(e.ctx.result);
});
test('the worker reports a long run several times before its result, and not a short one',{timeout:60000},async()=>{
 const url=new URL('../dist/simulation-worker.mjs',import.meta.url).href,run=message=>new Promise((done,fail)=>{const w=new Worker(`const {parentPort}=require('node:worker_threads');globalThis.self={postMessage:m=>parentPort.postMessage(m)};import(${JSON.stringify(url)}).then(()=>{parentPort.on('message',data=>self.onmessage({data}));parentPort.postMessage('listo');});`,{eval:true}),got=[];w.on('error',fail);w.on('message',m=>{if(m==='listo'){w.postMessage(message);return;}got.push(m);if(m.result||m.error){w.terminate();done(got);}});});
 const quick=await run({id:1,progress:true,project:circuit(),options:{mode:'transient',duration:.01,steps:50}});assert.equal(quick.length,1);assert.ok(quick[0].result);
 const amp=JSON.parse(fs.readFileSync(new URL('../dist/circuitos/amplificador-de-audio.circuitlab',import.meta.url),'utf8')),long=await run({id:2,progress:true,project:amp,options:{...amp.simulation,duration:.08,steps:2800}});
 assert.ok(long.length>3,String(long.length));assert.ok(long.at(-1).result);assert.ok(long.slice(0,-1).every((m,i)=>m.id===2&&m.duration===.08&&m.progress<1&&(i===0||m.progress>long[i-1].progress)));
});
test('a chosen duration is kept beside a fast source; only the default one adapts to it',async()=>{
 const {samplingPlan}=await import('../dist/sampling.mjs'),open=name=>JSON.parse(fs.readFileSync(new URL('../dist/circuitos/'+name,import.meta.url),'utf8'));
 for(const name of fs.readdirSync(new URL('../dist/circuitos/',import.meta.url)).filter(f=>f.endsWith('.circuitlab'))){const p=open(name),plan=samplingPlan(p,{duration:p.simulation.duration,steps:p.simulation.steps});assert.equal(plan.duration,p.simulation.duration,name);}
 const drive=open('variador-trifasico.circuitlab');assert.ok(Math.abs(samplingPlan(drive).duration-.002)<1e-12);assert.equal(samplingPlan(drive,{duration:.25,steps:2000}).limited,true);assert.equal(samplingPlan(open('amplificador-de-audio.circuitlab'),{duration:.06,steps:2000}).limited,false);
});
