// The issues opened on GitHub against 0.37.0, by number, each one as it was described there.
import test from 'node:test';
import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {validateProject} from '../dist/project.mjs';
import {makeComponent,format} from '../dist/catalog.mjs';
import {samplingPlan} from '../dist/sampling.mjs';
import {calculateTimed,answerTimed,stagesOf,TimedTrace,wholeCapture,movedParts,actionProblem,valueBefore,marksOf} from '../dist/timed-run.mjs';
import {TimedPanel} from '../dist/timed-panel.mjs';
import {cableReadings} from '../dist/cable-ui.mjs';
import {editor} from './assistant-fixture.mjs';

const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<=t*Math.max(1e-30,Math.abs(b)),`${a} != ${b}`);
const mk=parts=>validateProject(JSON.parse(JSON.stringify(buildProject({name:'x',parts}).project))),of=(p,ref)=>p.components.find(c=>c.ref===ref).id;
const R=(ref,value,a,b)=>({type:'resistor',ref,value,pins:[a,b]}),V=(value,more={})=>({type:'dc',ref:'V1',value,pins:['A','GND'],...more});
const options={semiconductors:'physical',timestep:'adaptive',integration:'gear2',faults:false,captureEvents:true};
const timed=(p,run)=>{const trace=new TimedTrace(),result=calculateTimed(p,{options,...run},{onPiece:piece=>trace.add(structuredClone(piece))});return wholeCapture(p,run.options||options,trace,result);};
const load=(r,id)=>r.series.map(s=>s.readings[id].voltage),most=list=>list.reduce((a,b)=>Math.max(a,b),-Infinity);

// ---- A chosen time, and what is moved during it ----
/** The tab without its drawing: a circuit, a duration and a worker that answers when it is told to. */
function tab(p,{duration=1,run=options}={}){
 const node=()=>({textContent:'',hidden:false,value:0,dataset:{},classList:{toggle(){}},querySelector:()=>node(),setAttribute(){},removeAttribute(){},focus(){},contains:()=>false}),nodes={},workers=[],shown=[],failed=[],said=[];
 const state={p,duration,actions:[]},input={...node(),value:format(duration,'s')};
 const createWorker=()=>{const w={ended:false,terminate(){this.ended=true;},postMessage(m){const sent=[];answerTimed(m,(d,l)=>sent.push(structuredClone(d,{transfer:l||[]})),()=>{});this.sent=sent;},hear(n=this.sent.length){for(const data of this.sent.splice(0,n))this.onmessage({data});}};workers.push(w);return w;};
 const panel=Object.assign(Object.create(TimedPanel.prototype),{createWorker,now:()=>0,job:null,spent:Infinity,said:null,drafts:new Map(),element:node(),form:{duration:input},list:node(),q:s=>nodes[s]??=node(),render(){},owner:p.id,
  api:{project:()=>state.p,duration:()=>state.duration,setDuration:v=>{state.duration=v;},steps:()=>400,options:()=>run,selected:()=>null,save:actions=>{state.p={...state.p,simulation:{actions}};},begin(){},progress(){},state(){},see(){},notify:t=>said.push(t),failed:e=>failed.push(e.message),show:(r,{note})=>shown.push({r,note})}});
 return {panel,state,input,workers,shown,failed,said};
}
const later=()=>new Promise(r=>setTimeout(r,0));
const board=(value=1)=>mk([V(value),R('R1',1000,'A','GND')]),step=(p,at,value,more={})=>({at,component:of(p,'V1'),property:'value',value,...more});

test('185, 186 y 187 · las acciones de un asistente: hasta 200, las guardadas se respetan y un pedido rechazado no toca nada',async()=>{
 const {run,refuse,state}=editor(null,s=>({replace:p=>{s.project=p;},simulateTimed:async({duration,steps,actions,keep})=>{if(!keep)s.project.simulation={...s.project.simulation,actions};asked.push({duration,actions,keep});return timed(s.project,{duration,steps:2000,actions});}})),asked=[];
 await run('project.build',{name:'x',parts:[V(1),R('R1',1000,'A','GND')]});const final=async args=>(await run('simulation.run',{duration:1,signals:['V(A)'],...args})).signals[0].final;
 assert.match(await refuse('simulation.run',{duration:1,actions:Array.from({length:201},(_,i)=>({at:(i+1)*.004,ref:'V1',value:2}))}),/hasta 200 acciones, y mandaste 201/);assert.equal(asked.length,0);
 near(await final({actions:[{at:.804,ref:'V1',value:7}]}),7);near(await final({}),7);assert.equal(asked.at(-1).keep,true);near(await final({duration:12}),7);assert.equal(state.project.simulation.actions.length,1);
 near(await final({actions:'none'}),1);near(await final({duration:.5}),1);near(await final({duration:12,actions:'none'}),1);assert.equal(state.project.simulation.actions.length,1,'simular sin ellas no las borra');
 const count=asked.length,kept=JSON.stringify(state.project.simulation);for(const bad of [{wait:-1},{from:.9,to:.4},{from:2},{refs:['R9']}])await refuse('simulation.run',{duration:1,actions:[{ref:'V1',at:.01,value:9}],...bad});
 assert.equal(asked.length,count);assert.equal(JSON.stringify(state.project.simulation),kept);
 near(await final({actions:[]}),1);assert.deepEqual(state.project.simulation.actions,[]);
});
test('213 · las muestras alcanzan para la frecuencia que se programa',()=>{
 const p=mk([{type:'ac',ref:'V1',value:1,frequency:1,pins:['A','GND']},R('R1',1000,'A','GND')]),actions=[{at:.5,component:of(p,'V1'),property:'frequency',value:2000}],plan=samplingPlan(p,{duration:1,steps:400,long:true,also:movedParts(p,actions)});
 assert.equal(plan.steps,64000);const r=timed(p,{duration:1,steps:plan.steps,actions}),id=of(p,'R1');near(most(r.series.filter(s=>s.time>.6).map(s=>s.readings[id].voltage)),1,.01);
 assert.match(samplingPlan(p,{duration:100,long:true,also:movedParts(p,actions)}).resolutionWarning,/más rápidas/);
});
test('214 · un pulso corto en una captura larga se calcula, y su zoom tiene muestras',()=>{
 const p=board(),id=of(p,'R1'),pulse=[step(p,.5,5),step(p,.5000005,1)];for(const duration of [1,3600])near(most(load(timed(p,{duration,steps:2000,actions:pulse}),id)),5);
 const actions=[pulse[0]],window={duration:3600,steps:3000,samples:2000,actions,start:.4999999,end:.5000001};assert.deepEqual(stagesOf(p,window).map(s=>s.steps),[1500,1500]);
 const way=timed(p,{...window,start:0,end:window.start,steps:10}),near2=timed(p,{...window,state:way.state});assert.deepEqual([near2.series[0],near2.series.at(-1)].map(s=>Math.round(s.readings[id].voltage)),[1,5]);
});
test('215 y 216 · la duración se conserva con todas sus cifras, y una acción nueva siempre cabe',()=>{
 const {panel,state,input,said}=tab(board(),{duration:.02});input.value='1.00049';assert.ok(panel.takeDuration());assert.equal(input.value,'1 s');assert.ok(panel.takeDuration());assert.equal(state.duration,1.00049);
 state.duration=1;panel.list.querySelector=()=>null;for(let i=0;i<40;i++)panel.add(of(state.p,'V1'));const {actions}=panel;assert.ok(actions.length>=12);assert.ok(actions.every((a,i)=>a.at<1&&(!i||a.at>actions[i-1].at)));assert.equal(actionProblem(state.p,actions.at(-1),1),'');assert.match(said.at(-1),/casi al final/);
});
test('217, 218 y 219 · otro proyecto, otras acciones u otro pedido en medio de un cálculo',async()=>{
 const a=board(),t=tab(a);t.panel.api.save([step(a,.5,5)]);t.panel.start();t.state.p={...structuredClone(a),id:'otro'};t.panel.refresh();clearTimeout(t.panel.pending);await later();assert.equal(t.panel.running,false);assert.equal(t.shown.length,0);assert.ok(t.workers[0].ended);assert.match(t.failed[0],/otro proyecto/);
 const u=tab(a);u.panel.api.save([step(a,.5,5)]);u.panel.start();u.panel.edit(l=>[{...l[0],value:9}]);u.workers[0].hear();await later();assert.match(u.shown[0].note,/con las acciones de antes de tus cambios/);u.panel.edit(l=>l);assert.match(u.panel.said.text,/es de antes/);
 const w=tab(a);w.panel.start();w.panel.cancel();w.panel.edit(()=>[step(a,.5,9)]);const answer=w.panel.run();assert.equal(w.workers.length,2);w.workers[1].hear();near((await answer).series.at(-1).readings[of(a,'R1')].voltage,9);assert.deepEqual(w.failed,[]);assert.equal(w.panel.running,false);
});
test('220 · detener cuenta las muestras que hay',async()=>{
 const p=board(),t=tab(p);t.panel.api.save(Array.from({length:50},(_,i)=>step(p,(i+1)*1e-5,i%2?1:2)));t.panel.start();t.workers[0].hear(1);t.panel.stop();await later();const {r}=t.shown[0];assert.equal(r.steps,r.series.filter(s=>!s.event&&!s.edge).length-1);assert.ok(r.steps>=54);assert.equal(r.stopped,true);
});
/** 12 V over 6 Ω, with a cable of 1 m and 0,05 mm² to go and an ideal one to come back. */
function cabled(){
 const at=(type,ref,x,more)=>({...makeComponent(type,x,200,[]),id:ref,ref,rotation:90,...more}),V1=at('dc','V1',200,{value:12}),R1=at('resistor','R1',400,{value:6});
 return validateProject({version:1,id:'cables',name:'x',components:[V1,R1,{...makeComponent('ground',200,280,[]),id:'G1',ref:'G1'}],wires:[{id:'ida',points:[{x:200,y:150},{x:400,y:150}],cable:{length:1,section:.05,kind:0,fast:0}},{id:'vuelta',points:[{x:200,y:250},{x:400,y:250}]}]});
}
test('221 y 222 · lo detenido trae los avisos, las corrientes de los cables y los nodos del motor',async()=>{
 for(const cables of ['drawn','ideal','all']){
  const p=cabled(),run={...options,cables},t=tab(p,{run});t.panel.start();t.workers[0].hear(1);t.panel.stop();await later();
  const {r}=t.shown[0],whole=simulate(p,{...run,mode:'transient',duration:r.duration,steps:r.steps,compactCapture:true});assert.deepEqual(r.topology.cp,whole.topology.cp,cables);assert.deepEqual(r.warnings,whole.warnings,cables);
  for(const id of ['ida','vuelta'])near(r.wireEffects[id].current,whole.wireEffects[id].current,1e-6);if(cables==='drawn'){assert.match(r.warnings[0],/1[.,]89 A eficaces superan/);near(r.wireEffects.vuelta.current,1.88976,1e-3);}
 }
 const loose=mk([V(5),R('R1',1000,'A','GND')]);loose.components=loose.components.filter(c=>c.type!=='ground'&&c.type!=='netlabel');const t=tab(loose);t.panel.start();t.workers[0].hear(1);t.panel.stop();await later();assert.match(t.shown[0].r.warnings.join(),/Referencia automática/);
});
test('223 · la sobrecarga de un cable es la de toda la captura en el dibujo, en el inspector y en el aviso',()=>{
 const p=cabled(),off=at=>[{at,component:'V1',property:'value',value:0}],r=timed(p,{duration:1,steps:2000,actions:off(.5)}),wire=p.wires[0];
 assert.equal(r.wireEffects.ida.overloaded,true);near(r.wireEffects.ida.rms,1.336,.01);assert.match(r.warnings.join(),/Cable 1: 1[.,]34 A/);assert.equal(r.warnings.filter(w=>/Cable 1/.test(w)).length,1);assert.match(cableReadings(wire,r),/1[.,]34 A/);
 // One that carried too much only at the beginning says when.
 const brief=timed(p,{duration:1,steps:2000,actions:off(.02)});assert.equal(brief.wireEffects.ida.overloaded,false);assert.match(brief.warnings.join(),/Cable 1, de 0 s a 20 ms: 1[.,]89 A/);
});
test('224 · «De» muestra dónde está lo que se interrumpe a mitad de camino',()=>{
 const p=board(),list=[step(p,.1,11,{over:.8}),step(p,.5,2,{over:.1}),step(p,.8,3)];near(valueBefore(p,list,1),6);near(valueBefore(p,list,2),2);assert.equal(valueBefore(p,[...list].reverse(),1),valueBefore(p,list,1));
});
test('225 · una llave o un pulsador solo admiten sus estados, y el alto de una entrada lógica es el de su tensión',()=>{
 const p=mk([V(5),{type:'switch',ref:'S1',value:0,pins:['A','B']},R('R1',1000,'B','GND'),{type:'button',ref:'S2',value:0,pins:['A','C']},R('R2',1000,'C','GND'),{type:'logic',ref:'L1',value:5,pins:['GND','D']},R('R3',1000,'D','GND')]),ask=(ref,value,more={})=>actionProblem(p,{at:.5,component:of(p,ref),property:'value',value,...more},1);
 for(const ref of ['S1','S2']){assert.equal(ask(ref,1),'');for(const v of [.5,3.25,-1])assert.match(ask(ref,v),/Usá uno de sus estados: 0 \(.+\), 1 \(.+\)\./);assert.notEqual(ask(ref,1,{from:.5}),'');}
 const actions=[{at:.3,component:of(p,'L1'),property:'value',value:0},{at:.6,component:of(p,'L1'),property:'value',value:1}],r=timed(p,{duration:1,steps:2000,actions});near(r.series.at(-1).readings[of(p,'R3')].voltage,5);assert.equal(marksOf(p,actions)[1].label,'L1 1 (alto)');
});
test('228 · una sola muestra entre from y to cuenta',async()=>{
 const {run}=editor(null);await run('project.build',{name:'x',parts:[{type:'pwl',ref:'V1',points:'0 0\n0.499 0\n0.5 10\n0.501 0\n1 0',pins:['A','GND']},R('R1',1000,'A','GND')]});
 const r=await run('simulation.run',{duration:1,steps:1000,signals:['V(A)'],refs:['R1'],points:3,from:.49988,to:.50012});assert.deepEqual(r.signals[0].values,[8.8,10,8.8]);near(r.signals[0].max,10);near(r.parts[0].peakVoltage,10);near(r.parts[0].meanPower,.0885,.01);
});
