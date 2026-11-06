import test from 'node:test';
import assert from 'node:assert/strict';
import {loadExample} from '../dist/examples.mjs';
import {simulate} from '../dist/engine.mjs';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {wireFlows} from '../dist/wire-current.mjs';
import {spectrum} from '../dist/measurements.mjs';
import {signalChoice} from '../dist/net-ui.mjs';
import {editor} from './editor-fixture.mjs';
import {instrumentFixture} from './instrument-fixture.mjs';
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
const path=(svg,name)=>svg.match(new RegExp(`data-trace="${name}" d="([^"]*)"`))?.[1]||'';
function paused({damage=false}={}){
 const p=loadExample(damage?'component-dc':'charge-real');if(damage){p.components.find(c=>c.type==='resistor').value=1;p.components.find(c=>c.type==='resistor').ratings={maxPower:.001};p.components.find(c=>c.type==='dc').ratings={maxCurrent:100};}
 const x=editor({project:p});x.get('duration').value=x.get('duration').dataset.confirmedValue='1';x.get('steps').value=x.get('steps').dataset.confirmedValue='1000';x.get('live-speed').value='1';
 x.ctx.setLive(true);x.now(200);x.ctx.runSimulation(false);x.reply();x.ctx.setLive(false);return x;
}
test('R4-01: paused duration save, steps, time/div, Auto and FFT acquisition preserve accepted RC and trace',()=>{
 for(const id of ['duration','steps','time-div','scope-auto','scope-view']){
  const x=paused(),state=x.ctx.liveState,result=x.ctx.result,trace=x.ctx.liveTrace,count=x.posts.length;
  if(id==='duration'){x.get(id).value='.003';assert.equal(x.ctx.commitNumericSettings(),true);x.ctx.saveProject();}
  else if(id==='scope-auto')x.get(id).click();
  else if(id==='scope-view'){x.get(id).value='fft';x.ctx.calculationChanged();}
  else{x.get(id).value=id==='steps'?'800':'0.001';x.get(id).emit('change');}
  assert.equal(x.posts.length,count,id);assert.strictEqual(x.ctx.liveState,state,id);assert.strictEqual(x.ctx.result,result,id);assert.strictEqual(x.ctx.liveTrace,trace,id);
  x.now(10000);x.ctx.setLive(true);x.now(10025);x.ctx.runSimulation(false);assert.equal(JSON.stringify(x.posts.at(-1).options.initialState),JSON.stringify(state));x.reply();assert.ok(x.ctx.liveState.time>state.time);
 }
});
test('R4-01: settings changed with a pending paused response reject it without rewinding',()=>{
 const x=paused(),state=x.ctx.liveState,trace=x.ctx.result;x.ctx.setLive(true);x.now(225);x.ctx.runSimulation(false);const count=x.posts.length;x.ctx.setLive(false);x.get('steps').value='800';x.get('steps').emit('change');x.reply();
 assert.equal(x.posts.length,count);assert.strictEqual(x.ctx.liveState,state);assert.strictEqual(x.ctx.result,trace);assert.equal(x.ctx.pending,null);
});
test('R4-02: paused value commit and resume retain capacitor memory, time and thermal damage',()=>{
 for(const damage of [false,true]){const x=paused({damage}),state=x.ctx.liveState,src=x.ctx.project.components.find(c=>c.type==='dc'),res=x.ctx.project.components.find(c=>c.type==='resistor');if(damage)assert.equal(state.damage[res.id].failed,true);
  x.ctx.selected=src.id;const input=x.property('value','5');input.value='.01';input.emit('input');input.emit('focusout');assert.equal(x.ctx.result,null);assert.strictEqual(x.ctx.liveState,state);
  x.now(10000);x.ctx.setLive(true);assert.strictEqual(x.ctx.liveState,state);x.now(10025);x.ctx.runSimulation(false);assert.equal(JSON.stringify(x.posts.at(-1).options.initialState),JSON.stringify(state));x.reply();assert.ok(x.ctx.liveState.time>state.time);
  if(damage){assert.equal(x.ctx.result.readings[res.id].effect.failed,true);assert.ok(Math.abs(x.ctx.result.readings[res.id].current)<1e-8);}else assert.notDeepEqual(x.ctx.liveState.history,simulate(x.ctx.project,{mode:'transient',duration:.025,steps:1000}).state.history);
 }
});
test('R4-01/02: explicit restart repairs from t=0; single captures and DC still recalculate',()=>{
 const x=paused({damage:true});x.run("$('restart-btn').onclick=()=>{revision++;liveState=null;liveTrace=null;result=null;resetLiveClock();runSimulation(false);}");x.get('restart-btn').click();assert.equal(x.posts.at(-1).options.initialState,null);x.reply();near(x.ctx.result.startTime,0);
 for(const mode of ['dc','transient']){const d=editor({project:loadExample('charge-real')});d.get('analysis').value=mode;d.get('simulation-playback').value='single';d.ctx.runSimulation(false);d.reply();const count=d.posts.length;d.ctx.calculationChanged();assert.equal(d.posts.length,count+1);assert.equal(d.posts.at(-1).options.initialState,null);}
});
function groundReturns(){
 const cs=[];for(const [type,x,y,rotation]of [['dc',150,200,90],['resistor',400,150,0],['ground',150,330,0],['ground',500,230,0]]){const c=makeComponent(type,x,y,cs);c.rotation=rotation;if(type==='dc')c.value=10;cs.push(c);}
 return {components:cs,wires:[{id:'feed',points:[{x:150,y:150},{x:350,y:150}]},{id:'source-return',maxCurrent:.005,points:[{x:150,y:250},{x:150,y:300}]},{id:'load-return',maxCurrent:.005,points:[{x:450,y:150},{x:500,y:150},{x:500,y:200}]}]};
}
test('R4-03: separate ground returns obey Ohm/KCL and cable limits independent of geometry or sign',()=>{
 for(const sign of [1,-1])for(const flip of [false,true]){const p=groundReturns();p.components[0].value*=sign;if(flip){for(const c of p.components){c.x=-c.x;c.y=-c.y;c.rotation=(c.rotation+180)%360;}for(const w of p.wires)w.points=w.points.map(p=>({x:-p.x,y:-p.y}));}
  const r=simulate(p,{faults:false});near(Math.abs(r.readings[p.components[1].id].current),.01);
  for(const id of ['source-return','load-return']){near(r.wireEffects[id].current,.01);assert.equal(r.wireEffects[id].overloaded,true);}
  for(const aggregate of [false,true])for(let repeat=0;repeat<2;repeat++){const segments=wireFlows(p,r.readings,{aggregate});assert.ok(segments.every(s=>s.id&&s.from&&s.to));for(const s of segments)near(Math.abs(s.current),.01);}
 }
});
test('R4-03: parallel GND paths remain unknown while unique branches retain finite current',()=>{
 const p=groundReturns();p.wires.push({id:'ground-link',points:[{x:150,y:300},{x:500,y:300},{x:500,y:200}]});const r=simulate(p,{faults:false});
 for(const aggregate of [false,true]){const flows=wireFlows(p,r.readings,{aggregate});assert.ok(flows.filter(s=>s.id==='ground-link').every(s=>s.current===null));near(Math.abs(flows.find(s=>s.id==='feed').current),.01);near(Math.abs(flows.find(s=>s.id==='source-return').current),.01);}
});
test('R4-04/05: FFT dB uses true micro/nano/pico amplitudes; zero is negative infinity',()=>{
 const ts=Array.from({length:1024},(_,i)=>i/1024);for(const amplitude of [5,5e-6,5e-9,5e-13]){const s=spectrum(ts,ts.map(t=>amplitude*Math.sin(2*Math.PI*64*t)));const bin=s.bins.find(b=>b.frequency===64);near(bin.amplitude/amplitude,1);near(bin.db,20*Math.log10(amplitude));}
 assert.ok(spectrum(ts,ts.map(()=>0)).bins.every(b=>b.db===-Infinity));
});
test('R4-04: real micro/nano current FFT renders a lobe and accurate cursor with automatic dBA axes',()=>{
 for(const resistance of [1e6,1e9]){const p=loadExample('component-ac'),res=p.components.find(c=>c.type==='resistor');p.components[0].frequency=100000;res.value=resistance;const r=simulate(p,{mode:'transient',duration:.00032,steps:2000,faults:false}),d=instrumentFixture(p,r,{a:res,quantityA:'current',view:'fft'});
  try{d.get('fft-scale').value='db';d.get('fft-max').value='200kHz';d.iv.hover={x:.5,y:.5};d.draw();const svg=d.get('scope').innerHTML,ys=[...path(svg,'FFT').matchAll(/[ML][-\d.e+]+ ([-\d.e+]+)/g)].map(m=>+m[1]);assert.ok(Math.max(...ys)-Math.min(...ys)>30);assert.doesNotMatch(svg,/NaN|Infinity/);assert.match(d.get('cursor-reading').textContent,resistance===1e6?/-106(?:\.0\d*)? dBA/ : /-166(?:\.0\d*)? dBA/);}finally{d.finish();}
 }
});
test('R4-04/05: zero spectrum stays finite on SVG and shows explicit zero dB cursor',()=>{
 const p=loadExample('component-ac');p.components[0].value=0;const r=simulate(p,{mode:'transient',duration:.02,steps:100,faults:false}),d=instrumentFixture(p,r,{view:'fft'});try{d.get('fft-scale').value='db';d.iv.hover={x:.5,y:.5};d.draw();assert.doesNotMatch(d.get('scope').innerHTML,/NaN|Infinity/);assert.match(d.get('cursor-reading').textContent,/−∞ dBV/);}finally{d.finish();}
});
test('R4-06: pulse measured by terminal or wire and digital math use straight traces; RC stays analog',()=>{
 for(const type of ['pulse','clock']){const p=loadExample('component-'+type),src=p.components[0],r=simulate(p,{mode:'transient',duration:.04,steps:200,faults:false});
  for(const anchor of [{kind:'terminal',componentId:src.id,terminal:0},{kind:'wire',wireId:p.wires.find(w=>w.points.some(pt=>pt.x===pins(src)[0].x&&pt.y===pins(src)[0].y)).id}]){const d=instrumentFixture(p,r,{a:src,b:signalChoice({kind:'voltage',positive:anchor,negative:{kind:'reference'}})});try{d.get('scope-math').value='subtract';d.draw();assert.deepEqual(d.iv.traces[0].values,d.iv.traces[1].values);for(const name of ['A','B','A−B']){assert.doesNotMatch(path(d.get('scope').innerHTML,name),/C/);assert.match(path(d.get('scope').innerHTML,name),/L/);}}finally{d.finish();}}
 }
 const p=loadExample('charge-real'),cap=p.components.find(c=>c.type==='capacitor'),r=simulate(p,{mode:'transient',duration:1,steps:100,faults:false}),d=instrumentFixture(p,r,{a:signalChoice({kind:'voltage',positive:{kind:'terminal',componentId:cap.id,terminal:0},negative:{kind:'reference'}})});try{assert.match(path(d.get('scope').innerHTML,'A'),/C/);}finally{d.finish();}
});
test('R4-07: out-of-range XY cursor is clipped with trace while retaining its textual value',()=>{
 const p=loadExample('component-dc'),r=simulate(p,{mode:'dc',faults:false}),res=p.components[1],d=instrumentFixture(p,r,{a:p.components[0],b:res,quantityB:'current',view:'xy'});
 try{d.get('volts-a').value='1';d.get('amps-div').value='.005';d.iv.hover={x:.9,y:.25};d.draw();const circle=d.get('scope').innerHTML.match(/<circle[^>]*>/)?.[0];assert.ok(circle);assert.match(circle,/clip-path="url\(#scope-xy-clip\)"/);assert.match(d.get('cursor-reading').textContent,/A 5 V · B 5 mA/);}finally{d.finish();}
});
