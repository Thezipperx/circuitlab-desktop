import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {simulate} from '../dist/engine.mjs';
import {loadExample} from '../dist/examples.mjs';
import {channelTitle} from '../dist/scope-bar.mjs';
import {scopeChannels,scopeTraces} from '../dist/scope.mjs';
import {normalizeSimulation} from '../dist/settings.mjs';
import {panelGeometry} from '../dist/instrument.mjs';
import {instrumentFixture} from './instrument-fixture.mjs';
const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
const of=(p,type)=>p.components.find(c=>c.type===type);

test('a signal says on its button which part it is and what is measured of it',()=>{
 const p=loadExample('rc'),c=of(p,'capacitor');
 assert.deepEqual(channelTitle({id:c.id,quantity:'current',available:true},p),{name:'C1',detail:'corriente'});
 assert.deepEqual(channelTitle({id:'x',quantity:'voltage',available:true,label:'V(R1.1, GND)'},p),{name:'V(R1.1, GND)',detail:''});
 assert.equal(channelTitle({id:'x',available:false},p).name,'No disponible');
});

test('the second signal can be hidden, and the operations do not take another one in its place',()=>{
 const p=loadExample('rc'),r=simulate(p,{mode:'transient',duration:.02,steps:100}),[v,c,res]=['ac','capacitor','resistor'].map(t=>of(p,t).id);
 const get=(values,off)=>id=>id==='channel-b-off'?{checked:off}:{value:values[id]??''},values={'channel-a':v,'channel-b':c,'channel-c':res};
 assert.deepEqual(scopeChannels(get(values,false)).map(x=>x.name),['A','B','C']);assert.deepEqual(scopeChannels(get(values,true)).map(x=>x.name),['A','C']);
 const both=scopeTraces(r.series,scopeChannels(get(values,false)),'subtract',{project:p,result:r}),alone=scopeTraces(r.series,scopeChannels(get(values,true)),'subtract',{project:p,result:r});
 assert.equal(both.traces.at(-1).name,'A−B');assert.equal(both.compatible,true);
 assert.equal(alone.compatible,false);assert.equal(alone.incompatibility,'unavailable');assert.deepEqual(alone.traces.map(t=>t.name),['A','C']);
 const reverse=scopeTraces(r.series,scopeChannels(get(values,false)),'reverse',{project:p,result:r}).traces.at(-1);
 for(const i of [3,40,99])assert.ok(Math.abs(reverse.values[i]-(both.traces[1].values[i]-both.traces[0].values[i]))<1e-12);
 // Saved with the circuit; the ones saved before show both.
 assert.equal(normalizeSimulation({hideB:true}).hideB,true);assert.equal(normalizeSimulation({}).hideB,false);
});

test('the plot has its times on the axis, does not repeat the names and puts the measures in a table',()=>{
 const p=loadExample('rc'),r=simulate(p,{mode:'transient',duration:.02,steps:200}),d=instrumentFixture(p,r,{a:of(p,'ac').id,b:of(p,'capacitor').id});
 try{
  d.context.chips=true;d.get('cursor-mode').value='time';d.draw();const svg=d.get('scope').innerHTML,table=d.get('scope-measures').innerHTML;
  for(const t of ['0 s','4 ms','8 ms','12 ms','16 ms','20 ms'])assert.ok(svg.includes('>'+t+'</text>'),t);
  assert.doesNotMatch(svg,/A · V/);assert.doesNotMatch(svg,/\/div/);assert.equal((svg.match(/>0 V</g)||[]).length,1);
  assert.match(table,/<th>T1 · 5 ms<\/th><th>T2 · 15 ms<\/th><th>Δ 10 ms · 100 Hz<\/th><th>RMS<\/th>/);assert.equal((table.match(/<tr>/g)||[]).length,3);
  // The rounding left by the calculation of a sine at its zero is a zero.
  assert.match(table,/>A<\/th><td>0 V<\/td><td>0 V<\/td><td>0 V<\/td>/);
  assert.deepEqual(d.iv.scales,{time:.002,V:5});
  // With two units there are two plots, and each one names its signals.
  d.get('quantity-b').value='current';d.draw();const two=d.get('scope').innerHTML;assert.equal((two.match(/scope-clip-\d"><rect/g)||[]).length,2);assert.match(two,/>A<\/text>/);assert.match(two,/>B<\/text>/);assert.equal((two.match(/>20 ms</g)||[]).length,1);
 }finally{d.finish();}
});

test('live, the axis, the cursors and the pointer count from the start of the window',()=>{
 const p=loadExample('rc'),r=simulate(p,{mode:'transient',duration:.02,steps:200}),late={...r,startTime:3,series:r.series.map(s=>({...s,time:s.time+3})),state:{...r.state,time:3.02}},d=instrumentFixture(p,late,{a:of(p,'ac').id,b:of(p,'capacitor').id});
 try{
  Object.assign(d.context,{chips:true,liveMode:true});d.get('cursor-mode').value='time';d.draw();
  assert.match(d.get('scope').innerHTML,/>0 s</);assert.match(d.get('scope-measures').innerHTML,/T1 · 5 ms/);
  d.get('cursor-mode').value='off';d.iv.hover={x:.5,y:.5};d.draw();assert.match(d.get('cursor-reading').textContent,/^t 10 ms · A /);
  // The record fills from the left: past its end there is nothing to read.
  d.context.result={...late,series:late.series.slice(0,100)};d.iv.hover={x:.9,y:.5};d.draw();assert.equal(d.get('cursor-reading').textContent,'');
 }finally{d.finish();}
});

test('in XY both signals keep the same scale and stay in the middle',()=>{
 const p=loadExample('rc'),r=simulate(p,{mode:'transient',duration:.02,steps:200}),d=instrumentFixture(p,r,{a:of(p,'ac').id,b:of(p,'resistor').id,view:'xy'});
 try{const svg=d.get('scope').innerHTML,labels=[...svg.matchAll(/text-anchor="end">(-?[\d.]+) V</g)].map(m=>+m[1]);assert.equal(labels[0],-labels.at(-1));}finally{d.finish();}
});

test('a plot without heading gives its place to the waves',()=>{
 const plain=panelGeometry(800,200,1,0),chips=panelGeometry(800,200,1,0,{heading:8,footing:16});assert.ok(chips.height>plain.height);
 for(const [h,n]of [[200,2],[110,2],[70,3]])for(let i=0;i<n;i++){const g=panelGeometry(800,h,n,i,{heading:17,footing:16});assert.ok(g.height>0);assert.ok(g.top>=i*h/n&&g.top+g.height<=(i+1)*h/n);}
});

test('each control of the oscilloscope is once in the page, and what changed place is still there',()=>{
 for(const id of ['channel-a','channel-b','channel-c','channel-d','quantity-a','quantity-d','channel-b-off','time-div','volts-a','amps-div','trigger-mode','trigger-source','trigger-level','quick-cursors','quick-statistics','scope-auto','channel-csv','scope-math','scope-expression','scope-layout','offset-a','cursor-mode','cursor-active','measure-channel','fft-window','fft-scale','fft-max','fft-dc','scope-statistics'])assert.equal(html.split(`id="${id}"`).length,2,id);
 assert.doesNotMatch(html,/channel-rail|data-channel-pick|scope-action="(signals|readings)"/);
});
