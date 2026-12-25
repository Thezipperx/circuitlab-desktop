// Large circuits in live mode: stretches of the same length whatever the circuit, a window that fits the pace
// of the computer, and samples that travel packed.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {simulate} from '../dist/engine.mjs';import {loadExample} from '../dist/examples.mjs';import {largeExamples} from '../dist/large-examples.mjs';
import {liveBatch,LivePace,liveWindow,appendTrace,viewTrace} from '../dist/live.mjs';import {packSeries,buffersOf,unpackResult,nodeAt,readingAt} from '../dist/packed-series.mjs';
import {scopeTraces} from '../dist/scope.mjs';
const open=name=>JSON.parse(fs.readFileSync(new URL('../dist/circuitos/'+name+'.circuitlab',import.meta.url),'utf8'));
const options={mode:'transient',timestep:'adaptive',semiconductors:'physical',captureEvents:true,compactCapture:true};

test('un circuito que no llega al reloj avanza a su ritmo, en tramos parejos',()=>{
 // Each step takes 10 ms, four times more than the clock allows.
 const pace=new LivePace();let now=0,time=0,origin=[0,0];const lengths=[];
 for(let k=0;k<60;k++){const target=origin[1]+(now-origin[0])/1000*.05,b=liveBatch({current:time,target,duration:.2,steps:2000,speed:.05,limit:pace.limit});if(!b){now+=16;continue;}
  if(b.capped)origin=[now,time+b.duration];now+=b.steps*10;time+=b.duration;pace.calculated(b.steps,b.steps*10);pace.reached(time,now);lengths.push(b.steps*10);}
 assert.ok(lengths.slice(3).every(ms=>ms<=200),lengths.join(' '));assert.ok(Math.abs(pace.rate-.01)<.0005,String(pace.rate));
});
test('un circuito que llega no cambia: ni tramos recortados ni otra ventana',()=>{
 const pace=new LivePace();pace.calculated(100,1);const b=liveBatch({current:0,target:.002,duration:.02,steps:400,speed:.005,limit:pace.limit});assert.equal(b.capped,false);assert.equal(b.steps,Math.floor(.002/Math.min(.02/400,.005*.005)));
 assert.equal(liveWindow({span:.02,rate:.005,speed:.005}),.02);assert.equal(liveWindow({span:.02,rate:null,speed:.005}),.02);
});
test('la ventana se llena en segundos y no salta con cada variación',()=>{
 for(const [span,rate]of [[.25,.004],[.003,1e-4],[.05,.002],[.005,3e-4]]){const w=liveWindow({span,rate,speed:span/4});assert.ok(w<=span);assert.ok(w/rate<=20,`${w} a ${rate}`);assert.equal(liveWindow({span,rate:rate*1.3,speed:span/4,shown:w}),w);assert.equal(liveWindow({span,rate:rate*.85,speed:span/4,shown:w}),w);}
});
test('la ventana corta muestra el final y guarda el resto',()=>{
 const p=loadExample('rc');let trace=null,state=null;for(let k=0;k<5;k++){const r=simulate(p,{...options,duration:.004,steps:40,initialState:state});state=r.state;trace=appendTrace(trace,r,.02);}
 const view=viewTrace(trace,.005);assert.equal(view.duration,.005);assert.ok(Math.abs(view.startTime-.015)<1e-12);assert.ok(view.series[0].time<=.015&&view.series[1].time>=.015-1e-12);assert.equal(view.series.at(-1),trace.series.at(-1));assert.ok(trace.series.length>view.series.length);assert.equal(viewTrace(trace,.02),trace);
});
test('empaquetar no cambia ningún valor, y ocupa mucho menos en un circuito digital',()=>{
 for(const [p,duration,steps]of [[loadExample('bridge-filtered'),.02,200],[loadExample('lab-ce-amp'),.002,100],[open('multiplicador-serie'),1e-4,40]]){
  // The rows as objects packed afterwards, and those that the engine writes as numbers from the beginning.
  const plain=simulate(p,{...options,duration,steps}),direct=simulate(p,{...options,duration,steps,packed:true});assert.deepEqual(direct.readings,plain.readings);assert.deepEqual(direct.state,plain.state);assert.deepEqual(direct.warnings,plain.warnings);
  for(const packed of [packSeries(plain),direct.series]){
  assert.ok(buffersOf(packed).every(b=>b instanceof ArrayBuffer));const back=unpackResult({...plain,series:structuredClone(packed)});assert.equal(back.series.length,plain.series.length);
  plain.series.forEach((a,i)=>{const b=back.series[i];assert.equal(b.time,a.time);assert.equal(!!b.event,!!a.event);assert.equal(!!b.synthetic,!!a.synthetic);a.nodes.forEach((v,n)=>{if(nodeAt(b,n)!==v)assert.fail('nodo '+n);});for(const id in a.readings){const x=a.readings[id],y=readingAt(b,id);for(const k of ['voltage','current','power','node','referenceCurrent'])if(x[k]!==y[k])assert.fail(id+' '+k);if((x.energy??x.effect?.energy)!==y.energy)if(i<plain.series.length-1)assert.fail(id+' energía');for(const k of ['pinVoltages','terminalCurrents'])if(x[k])y[k].forEach((v,j)=>{if(v!==x[k][j])assert.fail(id+' '+k+' '+j);});else if(a.synthetic)assert.equal(y[k],undefined);}});
  const channel=[{name:'A',id:p.components.find(c=>c.type==='resistor').id,quantity:'current'}];assert.deepEqual(scopeTraces(back.series,channel,'none',{project:p,result:back}).traces[0].values,scopeTraces(plain.series,channel,'none',{project:p,result:plain}).traces[0].values);
  assert.equal(readingAt(back.series[1],'nadie'),undefined);assert.ok(back.historyPointLimit>=2000);
  }
 }
 // After the start, when everything settles.
 const p=open('multiplicador-serie'),first=simulate(p,{...options,duration:5.2e-5,steps:20}),r=simulate(p,{...options,duration:5.2e-5,steps:20,initialState:first.state,packed:true}),packed=r.series;assert.ok(packed.data.length<.2*packed.offsets.length*packed.rows,'las columnas quietas son un solo número');
});
test('todos los circuitos grandes abren en vivo',()=>{for(const e of largeExamples)assert.equal(open(e.id).simulation.playback,'live',e.id);});
