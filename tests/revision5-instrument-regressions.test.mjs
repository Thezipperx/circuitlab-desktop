import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {format,parseValue,makeComponent} from '../dist/catalog.mjs';
import {statistics,spectrum} from '../dist/measurements.mjs';
import {digitalTrace,scopeTraces,selectedTrace} from '../dist/scope.mjs';
import {signalChoice} from '../dist/net-ui.mjs';
import {simulate} from '../dist/engine.mjs';
import {loadExample} from '../dist/examples.mjs';
import {liveBatch,appendTrace} from '../dist/live.mjs';
import {instrumentFixture} from './instrument-fixture.mjs';

const near=(a,b,t=1e-9)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
const path=(svg,name)=>svg.match(new RegExp(`data-trace="${name}" d="([^"]*)"`))?.[1]||'';
const terminal=(c,i)=>({kind:'terminal',componentId:c.id,terminal:i});
const differential=(positive,negative)=>signalChoice({kind:'voltage',positive,negative});

test('R5-06: time-integrated mean/RMS are invariant to subdivision of a linear record, including tiny values',()=>{
 for(const amplitude of [10,1e-13,1e-200])for(const times of [[0,1],[0,.001,.002,.003,.5,1]]){
  const measured=statistics(times,times.map(t=>amplitude*t));
  near(measured.mean/amplitude,.5);near(measured.rms/amplitude,1/Math.sqrt(3));
  near(measured.min,0);near(measured.max/amplitude,1);assert.equal(measured.frequency,null);
 }
 const constant=statistics([1,1.1,9],[5,5,5]);near(constant.mean,5);near(constant.rms,5);assert.equal(constant.frequency,null);
 assert.deepEqual(statistics([7],[-3]),{mean:-3,min:-3,max:-3,peakToPeak:0,rms:3,frequency:null});
 assert.equal(statistics([],[]),null);assert.throws(()=>statistics([0,0],[1,2]),/tiempo/);
});

test('R5-06: accepted live speed batches agree with analytic sine integrals and real statistics handler',()=>{
 const p=loadExample('component-ac'),source=p.components.find(c=>c.type==='ac');source.frequency=10;source.value=5;
 let state=null,trace=null;
 for(const [target,speed]of [[.0125,1],[.0225,.001],[.0325,.001],[.0375,.001],[.1,1]]){
  const batch=liveBatch({current:state?.time||0,target,duration:.1,steps:400,speed});assert.ok(batch);
  const result=simulate(p,{mode:'transient',...batch,initialState:state,faults:false});state=result.state;trace=appendTrace(trace,result,.1);
 }
 const rows=trace.series.filter(s=>!s.synthetic),times=rows.map(s=>s.time),values=rows.map(s=>s.readings[source.id].voltage);
 assert.ok(times.length>3000);assert.ok(times.every((t,i)=>!i||t>times[i-1]));
 const a=times[0],b=times.at(-1),w=2*Math.PI*10;
 const analyticMean=5*(Math.cos(w*a)-Math.cos(w*b))/(w*(b-a));
 const analyticRms=Math.sqrt(25/2-25*(Math.sin(2*w*b)-Math.sin(2*w*a))/(4*w*(b-a)));
 const measured=statistics(times,values);near(measured.mean,analyticMean,.0001);near(measured.rms,analyticRms,.0001);
 assert.ok(Math.abs(values.reduce((sum,v)=>sum+v,0)/values.length-measured.mean)>3);
 const before=JSON.stringify(trace),d=instrumentFixture(p,trace,{a:source,b:source});
 try{
  d.iv.bind(d.draw,()=>{});d.get('scope-statistics').checked=true;d.get('scope-statistics').events.change();
  assert.equal(d.iv.realIndices().length,rows.length);
  assert.ok(d.get('scope-measures').innerHTML.includes('RMS '+format(measured.rms,'V')));
  assert.ok(d.get('scope-measures').innerHTML.includes('Media '+format(measured.mean,'V')));
  assert.equal(JSON.stringify(trace),before);
 }finally{d.finish();}
});

test('R5-09: FFT peak and temporal frequency scale down without absolute amplitude cutoffs',()=>{
 const times=Array.from({length:1024},(_,i)=>i/1024),frequency=64;
 for(const amplitude of [5,5e-13,5e-18,5e-60,5e-200])for(const window of ['hann','rectangular']){
  const values=times.map(t=>amplitude*Math.sin(2*Math.PI*frequency*t)),fft=spectrum(times,values,{window}),measured=statistics(times,values);
  near(fft.peak.frequency,frequency,.01);near(fft.peak.amplitude/amplitude,1,.002);
  const bin=fft.bins.find(b=>b.frequency===frequency);near(bin.amplitude/amplitude,1);near(bin.db,20*Math.log10(amplitude),1e-8);
  near(measured.frequency,frequency,1e-7);assert.ok(measured.rms>0);near(measured.peakToPeak/amplitude,2);
 }
 for(const frequency of [98765.43,102345.67]){const ts=Array.from({length:2000},(_,i)=>i*32e-5/2000),fft=spectrum(ts,ts.map(t=>5e-60*Math.sin(2*Math.PI*frequency*t+.7)));near(fft.peak.frequency,frequency,5);near(fft.peak.amplitude/5e-60,1,.002);}
 const zero=spectrum(times,times.map(()=>0));assert.equal(zero.peak.frequency,0);assert.equal(zero.peak.amplitude,0);assert.ok(zero.bins.every(b=>b.db===-Infinity));
 const dc=spectrum(times,times.map(()=>3e-200),{removeDC:false});assert.equal(dc.peak.frequency,0);near(dc.peak.amplitude/3e-200,1);
 assert.equal(spectrum(times,times.map(()=>3e-200)).peak.frequency,0);
});

test('R5-09: real 0.5 pA/100 kHz FFT renders both linear and dBA lobes and reports nonzero measurements',()=>{
 const p=loadExample('component-ac'),source=p.components.find(c=>c.type==='ac'),resistor=p.components.find(c=>c.type==='resistor');source.frequency=100000;source.value=5;resistor.value=1e13;
 const result=simulate(p,{mode:'transient',duration:.00032,steps:2000,faults:false}),d=instrumentFixture(p,result,{a:resistor,b:source,quantityA:'current',view:'fft'});
 try{
  d.iv.bind(d.draw,()=>{});d.get('measure-channel').value='A';d.get('measure-channel').events.change();
  near(d.iv.cache.data.peak.frequency,100000,5);near(d.iv.cache.data.peak.amplitude/5e-13,1,.002);
  assert.match(d.get('cursor-reading').textContent,/Pico 100 kHz/);assert.match(d.get('cursor-reading').textContent,/pA/);
  assert.doesNotMatch(d.get('cursor-reading').textContent,/Pico 0 Hz|· 0 A/);
  assert.match(d.get('scope-measures').innerHTML,/RMS 0\.35\d* pA/);assert.match(d.get('scope-measures').innerHTML,/f 100 kHz/);
  for(const scale of ['linear','db']){
   d.get('fft-scale').value=scale;d.get('fft-scale').events.change();
   const svg=d.get('scope').innerHTML,ys=[...path(svg,'FFT').matchAll(/[ML][-\d.e+]+ ([-\d.e+]+)/g)].map(m=>+m[1]);
   assert.ok(Math.max(...ys)-Math.min(...ys)>30);assert.doesNotMatch(svg,/NaN|Infinity/);assert.match(svg,/class="fft-peak"/);
  }
  const g=d.iv.geom;d.get('scope').onpointermove({clientX:g.left+g.width*.5,clientY:g.top+g.height*.5});
  assert.match(d.get('cursor-reading').textContent,/Pico 100 kHz/);assert.match(d.get('cursor-reading').textContent,/dBA/);
 }finally{d.finish();}
});

test('R5-09: formatting preserves signed subpico magnitudes and remains parseable with existing prefixes',()=>{
 assert.equal(format(0,'A'),'0 A');assert.equal(format(-0,'A'),'0 A');assert.equal(format(NaN,'A'),'—');
 assert.equal(format(5e-13,'A'),'0.5 pA');assert.equal(format(-5e-13,'A'),'-0.5 pA');
 for(const value of [5e-13,-5e-13,5e-18,-5e-18,1e-100,-1e-100,Number.MIN_VALUE]){
  const displayed=format(value,'A');assert.notEqual(displayed,'0 A');assert.ok(parseValue(displayed)!==0);near(parseValue(displayed)/value,1,.001);
 }
});

test('R5-10: real offset handler centers only manual V axes in XY for VA/AV and all scale/layout combinations',()=>{
 const p=loadExample('component-dc'),source=p.components.find(c=>c.type==='dc'),resistor=p.components.find(c=>c.type==='resistor'),result=simulate(p,{mode:'dc',faults:false});
 const app=readFileSync(new URL('../dist/app.mjs',import.meta.url),'utf8'),handler=app.split(/\r?\n/).find(line=>line.startsWith("$('time-div').onchange="));assert.ok(handler);
 for(const order of ['VA','AV'])for(const voltageScale of ['auto','1'])for(const currentScale of ['auto','.005'])for(const layout of ['together','separate']){
  const d=instrumentFixture(p,result,{a:order==='VA'?source:resistor,b:order==='VA'?resistor:source,quantityA:order==='VA'?'voltage':'current',quantityB:order==='VA'?'current':'voltage',view:'xy'});
  try{
   let saves=0;vm.runInNewContext(handler,{$:d.get,drawScope:d.draw,persist:()=>saves++,calculationChanged(){}});
   d.get('volts-a').value=voltageScale;d.get('amps-div').value=currentScale;d.get('scope-layout').value=layout;
   for(const offset of [0,5,-5]){
    d.get('offset-a').value=d.get('offset-a').dataset.confirmedValue=String(offset);d.get('offset-a').onchange();
    const fractionV=voltageScale==='auto'?.875:(5-offset+2)/4,fractionA=currentScale==='auto'?.875:.75;
    const point=path(d.get('scope').innerHTML,'XY').match(/^M([^ ]+) ([^ L]+)/);assert.ok(point);const g=d.iv.geom;
    near(+point[1],g.left+(order==='VA'?fractionV:fractionA)*g.width,1e-4);
    near(+point[2],g.top+(1-(order==='VA'?fractionA:fractionV))*g.height,1e-4);
    assert.doesNotMatch(d.get('scope').innerHTML,/NaN|Infinity/);assert.strictEqual(d.iv.context.result,result);
   }
   assert.equal(saves,3);
  }finally{d.finish();}
 }
});

function analogReturnPulse(type){
 const components=[],add=(type,x,y,rotation=0)=>{const c=makeComponent(type,x,y,components);c.rotation=rotation;components.push(c);return c;};
 const analog=add('ac',250,400,90),source=add(type,250,250,90),load=add('resistor',650,300,90);add('ground',450,550);
 analog.value=2;analog.frequency=100;source.value=5;source.frequency=25;source.duty=.5;load.value=1000;
 return {version:1,id:'qa5-digital-return',name:'Pulso sobre retorno analógico',components,wires:[
  {id:'positive',points:[{x:250,y:200},{x:250,y:150},{x:650,y:150},{x:650,y:250}]},
  {id:'negative',points:[{x:250,y:300},{x:250,y:350}]},
  {id:'reference',points:[{x:250,y:450},{x:250,y:520},{x:450,y:520}]},
  {id:'load-return',points:[{x:650,y:350},{x:650,y:520},{x:450,y:520}]}
 ]};
}
test('R5-11: differential pulse poles stay straight over an analog return, by terminal/wire and either polarity',()=>{
 for(const type of ['pulse','clock']){
  const p=analogReturnPulse(type),source=p.components.find(c=>c.type===type),analog=p.components.find(c=>c.type==='ac'),result=simulate(p,{mode:'transient',duration:.08,steps:1000,faults:false});
  for(const anchors of [[terminal(source,0),terminal(source,1)],[terminal(source,1),terminal(source,0)],[{kind:'wire',wireId:'positive'},{kind:'wire',wireId:'negative'}]]){
   const choice=differential(...anchors),d=instrumentFixture(p,result,{a:source,b:choice});
   try{
    assert.equal(digitalTrace(d.iv.traces[1],p),true);const reverse=anchors[0].kind==='terminal'&&anchors[0].terminal===1;
    d.iv.traces[0].values.forEach((v,i)=>near(d.iv.traces[1].values[i],reverse?-v:v));
    d.get('scope-math').value='subtract';d.draw();
    for(const name of ['A','B','A−B']){assert.match(path(d.get('scope').innerHTML,name),/L/);assert.doesNotMatch(path(d.get('scope').innerHTML,name),/C/);}
    d.get('channel-b').value=differential(terminal(analog,0),terminal(analog,1));d.get('scope-math').value='none';d.draw();
    assert.equal(digitalTrace(d.iv.traces[1],p),false);assert.match(path(d.get('scope').innerHTML,'B'),/C/);
   }finally{d.finish();}
  }
 }
});

test('R5-14: unavailable anchors and mixed units produce distinct operation reasons without an invented M trace',()=>{
 const p=loadExample('component-dc'),source=p.components.find(c=>c.type==='dc'),resistor=p.components.find(c=>c.type==='resistor'),result=simulate(p,{mode:'dc',faults:false});
 const missing=differential({kind:'wire',wireId:'removed-wire'},{kind:'reference'}),d=instrumentFixture(p,result,{a:source,b:missing});
 try{
  d.get('scope-math').value='subtract';d.draw();
  assert.equal(scopeTraces(result.series,[{id:source.id,quantity:'voltage'},{id:missing,quantity:'voltage'}],'subtract',{project:p,result}).incompatibility,'unavailable');
  assert.match(d.get('cursor-reading').textContent,/señal B no está disponible/);assert.doesNotMatch(d.get('cursor-reading').textContent,/unidades distintas/);
  assert.equal(selectedTrace(d.iv.traces,'M'),null);assert.doesNotMatch(d.get('scope').innerHTML,/data-trace="A−B"/);
  d.get('channel-b').value=resistor.id;d.get('quantity-b').value='current';d.draw();
  assert.match(d.get('cursor-reading').textContent,/unidades distintas/);assert.equal(selectedTrace(d.iv.traces,'M'),null);
  d.get('quantity-b').value='voltage';d.draw();assert.ok(selectedTrace(d.iv.traces,'M'));assert.doesNotMatch(d.get('cursor-reading').textContent,/Operación no disponible/);
 }finally{d.finish();}
});
