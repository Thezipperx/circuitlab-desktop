import test from 'node:test';
import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';
import {makeComponent} from '../dist/catalog.mjs';
import {loadExample} from '../dist/examples.mjs';
import {validateProject} from '../dist/project.mjs';
import {samplingPlan} from '../dist/sampling.mjs';
import {rowsOf} from '../dist/packed-series.mjs';
import {calculateTimed,answerTimed,TimedTrace,TimedJob,stagesOf,marksOf,actionProblem,changeable,changeOf,readValue,valueText} from '../dist/timed-run.mjs';

const part=(type,ref,nets,extra={})=>({...makeComponent(type,0,0,[]),id:ref,ref,x:0,y:0,netPins:Object.fromEntries(nets.map((n,i)=>[i,n])),...extra});
const project=(...components)=>validateProject({version:1,id:'timed',name:'Prueba',components:[part('ground','G1',['GND']),...components].map((c,i)=>({...c,x:200*i})),wires:[]});
// 10 V over a potentiometer of 1 kΩ, whose wiper charges 1 µF: at a position x it sees 1 kΩ·x(1−x).
const divider=(more={})=>project(part('dc','V1',['IN','GND'],{value:10}),part('pot','RV1',['IN','GND','OUT'],{value:1000,position:1,...more}),part('capacitor','C1',['OUT','GND'],{value:1e-6}));
const options={semiconductors:'physical',timestep:'adaptive',integration:'gear2',faults:true};
const run=(p,request)=>{const trace=new TimedTrace(),heard=[],result=calculateTimed(p,{options,...request},{onPiece:piece=>trace.add(structuredClone(piece)),onProgress:(f,time,end)=>heard.push([f,time,end])});return {...result,series:trace.series(result.readings),states:trace.states,heard};};
const at=(r,time,id='C1')=>r.series.reduce((best,s)=>Math.abs(s.time-time)<Math.abs(best.time-time)?s:best).readings[id].voltage;
const move={at:.5,component:'RV1',property:'position',value:.25};

test('el potenciómetro pasa del 100 % al 25 % a los 500 ms, y la salida lo sigue con la constante de tiempo del circuito',()=>{
 const p=divider(),ends=[at(run(p,{duration:1,steps:2000,actions:[]}),1),0];assert.ok(ends[0]>9.9||ends[0]<.1);
 const r=run(p,{duration:1,steps:20000,actions:[move]}),start=at(r,.4999),end=at(r,.99),want=start>5?2.5:7.5,tau=1000*.25*.75*1e-6;
 assert.ok(Math.abs(end-want)<.02,`${end}`);
 for(const k of [1,2,3]){const v=at(r,.5+k*tau),row=r.series.reduce((b,s)=>Math.abs(s.time-.5-k*tau)<Math.abs(b.time-.5-k*tau)?s:b),exact=end+(start-end)*Math.exp(-(row.time-.5)/tau);assert.ok(Math.abs(v-exact)<.05,`${k}: ${v} y ${exact}`);}
 assert.ok(r.series.every((s,i)=>!i||s.time>r.series[i-1].time),'los tiempos avanzan');assert.equal(p.components.find(c=>c.id==='RV1').position,1,'el esquema no cambia');
 assert.equal(r.state.time,1);assert.deepEqual(r.heard.at(-1).map(v=>Number(v.toFixed(9))),[1,1,1]);
});
test('sin acciones da lo mismo que cualquier captura, dígito por dígito, aunque se entregue por partes',()=>{
 for(const id of ['rc','buck','fw-uno-registers','555-astable'].filter(id=>{try{return loadExample(id);}catch{return false;}})){
  const p=loadExample(id),r=run(p,{duration:.004,steps:400}),whole=simulate(p,{...options,mode:'transient',duration:.004,steps:400,captureEvents:true,compactCapture:true}),plain=l=>l.filter(s=>!s.event);
  assert.ok(r.states.length>=30);assert.deepEqual(plain(r.series).map(s=>[s.time,s.nodes]),plain(whole.series).map(s=>[s.time,s.nodes]),id);
 }
});
test('lo que se mueve de a poco pasa por el medio, y otra acción lo interrumpe donde está',()=>{
 const p=divider(),values=actions=>stagesOf(p,{duration:1,steps:4000,actions}).flatMap(s=>s.changes.map(c=>[s.from,c.value]));
 const slow=values([{...move,at:.2,over:.4,value:0}]);assert.equal(slow.length,101);assert.deepEqual(slow.at(-1).map(v=>+v.toFixed(9)),[.6,0]);
 const middle=slow.find(([t])=>t>=.4-1e-9);assert.ok(Math.abs(middle[1]-.5)<.01);
 const cut=values([{...move,at:.2,over:.4,value:0},{...move,at:.4,value:.9}]);assert.deepEqual(cut.at(-1),[.4,.9]);assert.ok(cut.at(-2)[0]<.4&&cut.at(-2)[1]>.5);
 // Where it starts may be other than where it is drawn.
 assert.deepEqual(values([{...move,from:.75}]),[[0,.75],[.5,.25]]);
 const stages=stagesOf(p,{duration:1,steps:1000,actions:[move,{at:.5,component:'V1',property:'value',value:5}]});assert.deepEqual(stages.map(s=>[s.from,s.to,s.steps,s.changes.length,s.jumped]),[[0,.5,500,0,false],[.5,1,500,2,true]]);
});
test('un tramo cualquiera se vuelve a calcular desde un estado guardado, con las acciones que ya pasaron',()=>{
 const p=divider(),request={duration:1,steps:4000,actions:[{...move,at:.3},{...move,at:.6,value:.5}]},r=run(p,request),state=r.states.findLast(s=>s.time<=.55);
 const piece=run(p,{...request,samples:4000,start:state.time,end:.62,steps:4000,state});assert.ok(Math.abs(at(piece,.58)-at(r,.58))<1e-3);assert.ok(Math.abs(at(piece,.601)-at(r,.601))<.02);assert.equal(piece.startTime,state.time);
});
test('una llave, una fuente y un pulsador también cambian',()=>{
 const p=project(part('dc','V1',['IN','GND'],{value:10}),part('switch','S1',['IN','OUT'],{value:0}),part('resistor','R1',['OUT','GND'],{value:1000})),r=run(p,{duration:.1,steps:1000,actions:[{at:.02,component:'S1',property:'value',value:1},{at:.05,component:'V1',property:'value',value:4},{at:.08,component:'S1',property:'value',value:0}]});
 assert.ok(Math.abs(at(r,.01,'R1'))<.01);assert.ok(Math.abs(at(r,.04,'R1')-10)<.01);assert.ok(Math.abs(at(r,.07,'R1')-4)<.01);assert.ok(Math.abs(at(r,.09,'R1'))<.01);
});
test('cada valor se lee y se escribe como en la mano: porcentajes, unidades y estados',()=>{
 const p=divider(),pot=changeOf(p.components.find(c=>c.id==='RV1'),'position');assert.equal(readValue(pot,'25 %'),.25);assert.equal(readValue(pot,'12,5'),.125);assert.equal(valueText(pot,.25),'25 %');
 assert.deepEqual(changeable(makeComponent('switch',0,0,[]))[0].options,['Abierta','Cerrada']);assert.equal(changeable(makeComponent('encoder',0,0,[]))[0].property,'value');assert.deepEqual(changeable(p.components[0]),[]);
 assert.deepEqual(marksOf(p,[move]),[{time:.5,over:0,label:'RV1 25 %'}]);
 assert.equal(actionProblem(p,move,1),'');assert.match(actionProblem(p,move,.4),/después del final/);assert.match(actionProblem(p,{...move,component:'X'},1),/ya no está/);assert.match(actionProblem(p,{...move,value:2},1),/entre 0 % y 100 %/);
});
test('las acciones y una duración de más de 10 s se guardan con el proyecto; lo que no vale, no',()=>{
 const p=validateProject({...divider(),simulation:{duration:120,actions:[move,{...move,over:.1},{at:-1,component:'RV1',property:'position',value:1},{at:1,component:'<b>',property:'position',value:1},null]}});
 assert.equal(p.simulation.duration,120);assert.deepEqual(p.simulation.actions,[move,{...move,over:.1}]);assert.equal(validateProject({...divider(),simulation:{duration:1e5}}).simulation.duration,.02);
 const plan=samplingPlan(p,{duration:120,long:true});assert.equal(plan.duration,120);assert.ok(plan.steps>=2000);assert.throws(()=>samplingPlan(p,{duration:4000,long:true}),/una hora/);assert.throws(()=>samplingPlan(p,{duration:20}),/10 segundos/);
});
test('una placa que se comunica más de 10 s no choca con el límite de pasos de una captura corta',()=>{
 const p=loadExample('rc');assert.throws(()=>simulate(p,{mode:'transient',duration:20,steps:100}),/10 segundos/);const r=run(p,{duration:20,steps:2000});assert.equal(Number(r.state.time.toFixed(9)),20);
});
test('detener conserva lo calculado, y un error se cuenta con sus piezas',async()=>{
 const p=divider(),request={duration:1,steps:2000,actions:[move],options},worker=()=>({ended:false,terminate(){this.ended=true;},postMessage(m){this.asked=m;}});
 let w=worker(),job=new TimedJob(w,p,request);const sent=[];answerTimed(w.asked,(m,lists)=>sent.push(structuredClone(m,{transfer:lists||[]})),()=>{});for(const data of sent.slice(0,25))w.onmessage({data});job.stop({topology:{}});
 const half=await job.finished;assert.equal(w.ended,true);assert.equal(half.stopped,true);assert.ok(half.duration>.5&&half.duration<.8);assert.equal(half.series.at(-1).time,half.state.time);assert.ok(half.series.at(-1).readings.C1);
 w=worker();job=new TimedJob(w,p,request);for(const data of sent)w.onmessage({data});assert.equal((await job.finished).state.time,1);
 w=worker();job=new TimedJob(w,p,request);w.onmessage({data:{error:'no converge',components:['R1']}});await assert.rejects(job.finished,e=>e.message==='no converge'&&e.components[0]==='R1');
 w=worker();job=new TimedJob(w,p,request);job.stop({});await assert.rejects(job.finished,e=>e.dropped);
});
