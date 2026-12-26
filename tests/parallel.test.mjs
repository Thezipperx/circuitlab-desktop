// Long analyses on several threads: the same answer as on one, in the same order, and with the same errors.
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {Worker as Thread} from 'node:worker_threads';
import {AnalysisPool,threadsFor,cores} from '../dist/parallel.mjs';
import {runAnalysis,planAnalysis,availableOutputs,sweepTargets,stimulusSources} from '../dist/analysis.mjs';
import {validateProject} from '../dist/project.mjs';
import {loadExample} from '../dist/examples.mjs';
import {AnalysisPanel} from '../dist/analysis-panel.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';

const simulation={semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'zero',temperature:27};
// The threads keep the process alive while a test waits for them. Any that a test left open is closed at the end, so that a failure does not hang the run.
const threads=new Set();after(()=>Promise.all([...threads].map(t=>t.terminate())));
/** The worker of the page, in a thread of Node. */
function thread(){
 const boot=`const {parentPort}=require('node:worker_threads');const early=[];globalThis.self={postMessage:(m,l)=>parentPort.postMessage(m,l)};parentPort.on('message',data=>self.onmessage?self.onmessage({data}):early.push(data));import(${JSON.stringify(new URL('../dist/simulation-worker.mjs',import.meta.url).href)}).then(()=>{for(const data of early.splice(0))self.onmessage({data});});`;
 const t=new Thread(boot,{eval:true}),w={postMessage:m=>t.postMessage(m),terminate(){w.over=true;return t.terminate();},onmessage:null,onerror:null};t.on('message',data=>w.onmessage?.({data}));t.on('error',e=>w.onerror?.(e));threads.add(t);t.on('exit',()=>threads.delete(t));return w;
}
/** One that does the work when it is told to, to choose the order. */
function manual(log){
 let work=null;const w={queue:[],postMessage(m){w.queue.push(m);log?.push(m);},terminate(){w.over=true;},step(){const m=w.queue.shift();if(!m)return false;if(m.project)work=planAnalysis(m.project,m.request);const values=[];let more={};for(let i=m.from;i<m.to;i++)try{values.push(work.run(i));}catch(e){more={error:e.message,components:e.components||[]};break;}w.onmessage?.({data:{id:m.id,from:m.from,values,spent:w.slow*values.length||1000,...more}});return true;}};return w;
}
const circuit=id=>{const p=validateProject(loadExample(id));return {p,outputs:availableOutputs(p).slice(0,3),targets:sweepTargets(p).filter(t=>t.property==='value')};};

test('con varios hilos sale lo mismo que con uno',async()=>{
 const {p,outputs,targets}=circuit('component-npn'),transient={type:'transient',duration:.002,steps:60},all=[{type:'montecarlo',runs:23,seed:5,analysis:transient,outputs,simulation},{type:'montecarlo',runs:17,seed:9,distribution:'uniform',tolerances:{resistor:.1},analysis:{type:'dc'},outputs,simulation},{type:'parameter',target:targets[0],values:[10,3,200,77],analysis:transient,outputs,simulation},{type:'sensitivity',output:outputs[0],simulation},{type:'dc',target:targets[0],second:{...targets[1],start:1,stop:1000,points:5},start:1,stop:20,points:9,outputs,simulation},{type:'ac',source:stimulusSources(p)[0].id,outputs:outputs.slice(0,1),points:20,simulation}];
 const pool=new AnalysisPool({create:thread,limit:()=>4});
 try{for(const request of all){let seen=null;const result=await pool.run(p,request,{onProgress:s=>{seen=s;}});assert.deepEqual(result,JSON.parse(JSON.stringify(runAnalysis(p,request),(k,v)=>v)),request.type);if(planAnalysis(p,request))assert.equal(seen.done,seen.count);}
  // The threads wait for the next one instead of starting again.
  assert.ok(pool.free.length>=1&&pool.free.length<=4);
 }finally{pool.close();}assert.equal(pool.free.length,0);
});
test('se reparte solo lo que conviene, y se junta en orden',async()=>{
 const {p,outputs}=circuit('divider'),request={type:'montecarlo',runs:40,seed:3,analysis:{type:'dc'},outputs,simulation},expected=runAnalysis(p,request);
 // Quick pieces: one thread is enough. Slow ones: as many as there are, or as were chosen.
 for(const [slow,limit,threads]of [[1,8,1],[1000,8,8],[1000,3,3],[1000,1,1],[1000,99,39]]){
  const made=[],pool=new AnalysisPool({create:()=>{const w=manual();w.slow=slow;made.push(w);return w;},limit:()=>limit}),answer=pool.run(p,request);
  // The last thread answers first.
  for(let more=true;more;){more=false;for(const w of [...made].reverse())if(w.step())more=true;}
  assert.deepEqual(await answer,expected);assert.equal(made.length,threads,`${slow} ms y hasta ${limit}`);pool.close();assert.ok(made.every(w=>w.over));
 }
});
test('el error es el que habría dado un solo hilo',async()=>{
 const {p,outputs,targets}=circuit('divider'),request={type:'parameter',target:targets[0],values:[10,20,30,40,50,60],analysis:{type:'dc'},outputs,simulation},made=[],fail=new Map([[2,'primero'],[4,'después']]);
 const create=()=>{const w=manual();w.slow=1000;const step=w.step;w.step=()=>{const m=w.queue[0];if(m&&fail.has(m.from)){w.queue.shift();w.onmessage({data:{id:m.id,from:m.from,values:[],spent:1,error:fail.get(m.from),components:['x']}});return true;}return step();};made.push(w);return w;},pool=new AnalysisPool({create,limit:()=>5}),answer=pool.run(p,request);answer.catch(()=>{});
 for(let more=true;more;){more=false;for(const w of [...made].reverse())if(w.step())more=true;}
 await assert.rejects(answer,e=>e.message==='primero'&&e.components[0]==='x');assert.equal(pool.task,null);pool.close();
 // What cannot be asked for says so without starting anything.
 let started=0;const idle=new AnalysisPool({create:()=>{started++;return manual();}});await assert.rejects(idle.run(p,{...request,values:[]}),/entre 1 y 40 valores/);assert.equal(started,0);
});
test('cortar libera los hilos, y un análisis nuevo no recibe lo del anterior',async()=>{
 const {p,outputs}=circuit('divider'),request={type:'montecarlo',runs:12,seed:3,analysis:{type:'dc'},outputs,simulation},made=[],pool=new AnalysisPool({create:()=>{const w=manual();w.slow=1000;made.push(w);return w;},limit:()=>4});
 const first=pool.run(p,request),old=made[0],late=old.onmessage;pool.cancel();await assert.rejects(first,/Se cortó/);assert.ok(old.over);
 const second=pool.run(p,{...request,seed:8});late({data:{id:1,from:0,values:[null],spent:1}});for(let more=true;more;){more=false;for(const w of made)if(!w.over&&w.step())more=true;}
 assert.deepEqual(await second,runAnalysis(p,{...request,seed:8}));pool.close();
});
test('cuántos núcleos se usan',()=>{assert.ok(cores()>=1);assert.equal(threadsFor(''),cores());assert.equal(threadsFor('1'),1);assert.equal(threadsFor('9999'),cores());assert.equal(threadsFor('nada'),cores());});

// ---- The panel of the analyses, without its drawing ----
/** What there is now: the project that the editor changes, and a panel over it with threads of its own. */
function panelOf(now,threads=3){
 const p=Object.create(AnalysisPanel.prototype),quiet=['renderForm','renderIdle','renderBusy','renderProgress','renderResult','storeOutputs','notify','focusComponents'];for(const name of quiet)p[name]=()=>{};
 return Object.assign(p,{project:()=>now.project,simulation:()=>simulation,saved:[],download:(...a)=>p.saved.push(a),pool:new AnalysisPool({create:thread,limit:()=>threads}),tab:'montecarlo',form:{start:'10',stop:'1M',points:'200',values:'1k',duration:'5m',steps:'400',runs:'50',tolR:'5',tolC:'10',tolL:'10'},selected:null,result:null,running:false,showError(m){p.error=m;},plot:{exportSVG:()=>'svg',draw(){},setData(){}},element:{checkVisibility:()=>false},formElement:{querySelector:()=>null,querySelectorAll:()=>[]}});
}
const milliamp=()=>validateProject(buildProject({name:'Un mA',parts:[{type:'dc',ref:'V1',value:1,pins:['A','GND']},{type:'resistor',ref:'R1',value:1000,pins:['A','GND']}]}).project),through=p=>availableOutputs(p).filter(o=>o.label==='I(R1)'),steady=(now,runs=500)=>({type:'montecarlo',runs,seed:3,tolerances:{resistor:0},analysis:{type:'dc'},outputs:through(now.project),simulation});
test('el formulario dice las tolerancias y la distribución que se pidieron (issue 88)',()=>{
 const now={project:milliamp()},p=panelOf(now),asked=more=>{p.adopt({...steady(now,10),...more});p.outputs=()=>through(now.project);const {distribution,tolerances}=p.buildRequest();return [distribution,tolerances];};
 assert.deepEqual(asked({distribution:'uniform'}),['uniform',{resistor:0,capacitor:0,inductor:0}]);assert.deepEqual(asked({tolerances:{resistor:.015,inductor:.2}}),['gaussian',{resistor:.015,capacitor:0,inductor:.2}]);assert.deepEqual(asked({tolerances:undefined}),['gaussian',{resistor:.05,capacitor:.1,inductor:.1}]);
 // And the second sweep of a family of curves.
 const target=sweepTargets(now.project).find(t=>t.label.startsWith('V1')),second={...sweepTargets(now.project).find(t=>t.label.startsWith('R1')),start:10,stop:30,points:3};p.adopt({type:'dc',target,start:0,stop:1,points:5,second,outputs:through(now.project)});assert.deepEqual((({start,stop,points})=>[start,stop,points])(p.buildRequest().second),[10,30,3]);
});
test('todas las corridas son del circuito con el que empezó, aunque se edite mientras tanto (issue 95)',async()=>{
 const now={project:milliamp()},p=panelOf(now),{id}=now.project;p.owner=id;try{const asked=p.start(steady(now));now.project.components.find(c=>c.ref==='R1').value=100;p.refresh(id);const {histogram}=await asked;assert.equal(histogram.length,500);assert.deepEqual([...new Set(histogram.map(v=>Number(v.toPrecision(6))))],[.001]);}finally{p.pool.close();}
});
test('elegir otro análisis corta el que estaba en marcha (issue 96)',async()=>{
 const now={project:milliamp()},p=panelOf(now);try{const asked=p.start(steady(now));p.select('op');await assert.rejects(asked,/Se cortó/);p.exportCSV();assert.deepEqual([p.tab,p.result,p.running,p.exportable(),p.saved.length],['op',null,false,false,0]);}finally{p.pool.close();}
});
test('si un cálculo falla no queda nada que exportar del anterior (issue 97)',async()=>{
 const now={project:milliamp()},p=panelOf(now);try{
  await p.start(steady(now,20));assert.equal(p.exportable(),true);p.exportCSV();assert.equal(p.saved.length,1);await assert.rejects(p.start(steady(now,501)),/entre 2 y 500/);assert.equal(p.exportable(),false);
  await p.start(steady(now,20));p.outputs=()=>through(now.project);p.form.runs='nada';p.run();assert.match(p.error,/Corridas: valor inválido/);assert.equal(p.exportable(),false);p.exportCSV();assert.equal(p.saved.length,1);
 }finally{p.pool.close();}
});
