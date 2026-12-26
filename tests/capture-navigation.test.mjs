import test from 'node:test';
import assert from 'node:assert/strict';
import {samplingPlan} from '../dist/sampling.mjs';
import {simulate,topology} from '../dist/engine.mjs';
import {loadExample} from '../dist/examples.mjs';
import {makeComponent} from '../dist/catalog.mjs';
import {measure,sharedRanges} from '../dist/scope.mjs';
import {appendTrace,liveBatch} from '../dist/live.mjs';
import {statistics,spectrum} from '../dist/measurements.mjs';
import {traceIndices,tracePath} from '../dist/trace-path.mjs';
import {zoomView} from '../dist/view-navigation.mjs';
import {readSavedProjects} from '../dist/saved-projects.mjs';
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);

test('Manual wide capture resolves both frequencies and slow playback never advances into the future',()=>{
 const p=loadExample('lissajous'),sources=p.components.filter(c=>c.type==='ac');sources[0].frequency=50;sources[1].frequency=1000;
 const plan=samplingPlan(p,{timePerDiv:.01}),r=simulate(p,{mode:'transient',...plan,faults:false,compactCapture:true});
 assert.equal(plan.duration,.1);assert.equal(plan.steps,6400);assert.equal(plan.limited,false);
 for(const c of sources){const rows=r.series.filter(row=>!row.synthetic);const stats=statistics(rows.map(row=>row.time),rows.map(row=>row.readings[c.id].voltage));near(stats.frequency,c.frequency,.1);}
 const batch=liveBatch({current:0,target:.00011,duration:plan.duration,steps:plan.steps,speed:.001});assert.ok(batch.duration<=.00011);
 const tooBroad=samplingPlan(p,{timePerDiv:1});assert.equal(tooBroad.duration,10);assert.equal(tooBroad.limited,true);assert.match(tooBroad.resolutionWarning,/limitada/);
});

test('Three dense shared traces and dense SVG keep peaks without stack overflow',()=>{
 const times=Array.from({length:64001},(_,i)=>i/64000),values=times.map(t=>Math.sin(2*Math.PI*1000*t));
 const ranges=sharedRanges(Array.from({length:3},()=>({unit:'V',values})));assert.ok(ranges.V.max>=1&&ranges.V.min<=-1);
 const indices=traceIndices(times,values,t=>t*600);assert.ok(indices.length<=2404);assert.equal(Math.max(...indices.map(i=>values[i])),1);
 const path=tracePath(times,values,t=>t*600,v=>50-40*v);assert.ok(path.length<200000);assert.ok(!path.includes('NaN'));
});

test('Live history retains narrow pulse frequency; bounded history is explicitly partial',()=>{
 const series=Array.from({length:64001},(_,i)=>{const time=i/64000;return {time,readings:{q:{voltage:(time*1000)%1<.02?5:0}}};});
 const incoming={series,state:{time:1}};const full=appendTrace(null,incoming,1);assert.equal(full.series.length,64001);
 near(statistics(full.series.map(s=>s.time),full.series.map(s=>s.readings.q.voltage)).frequency,1000,.1);
 const partial=appendTrace(null,incoming,1,32000);assert.equal(partial.historyPartial,true);assert.equal(partial.series.length,32000);assert.equal(partial.series.at(-1).time,1);
 near(statistics(partial.series.map(s=>s.time),partial.series.map(s=>s.readings.q.voltage)).frequency,1000,.1);
});

test('Coarse WS capture preserves actual DATA pulse widths and received sweep state',()=>{
 const p=loadExample('component-ws2812'),tx=p.components.find(c=>c.type==='wscontroller'),strip=p.components.find(c=>c.type==='ws2812');
 const r=simulate(p,{mode:'transient',duration:.103,steps:400,faults:false,captureEvents:true,compactCapture:true});
 assert.ok(r.series.length>3000);assert.ok(r.protocol.capturedEvents>3000);assert.equal(r.readings[strip.id].meta.frames,3);
 const highs=[];let rise=null;for(const row of r.series){const high=measure(row.readings[tx.id],'data')>2.5;if(high&&rise===null)rise=row.time;else if(!high&&rise!==null){highs.push(row.time-rise);rise=null;}}
 assert.ok(highs.length>=864);for(const width of highs)assert.ok(Math.abs(width-.3e-6)<2e-9||Math.abs(width-.65e-6)<2e-9);
 assert.ok(r.readings[strip.id].meta.pixelColors[2][0]>0);assert.equal(r.readings[strip.id].meta.frameValid,true);
});

test('FFT wide record preserves its entire temporal span',()=>{
 const times=Array.from({length:64001},(_,i)=>i/64000),values=times.map(t=>3*Math.sin(2*Math.PI*100*t));const result=spectrum(times,values);
 near(result.recordResolution,64000/64001,1e-9);near(result.peak.frequency,100,.05);assert.equal(result.resampled,false,'con todas sus muestras');
});

test('Compact capture preserves complete final electrical, mechanical and thermal state',()=>{
 const p=loadExample('component-motor'),options={mode:'transient',duration:.1,steps:200};
 const full=simulate(p,options),compact=simulate(p,{...options,compactCapture:true});
 assert.deepEqual(compact.state,full.state);assert.deepEqual(compact.readings,full.readings);
 const motor=p.components.find(c=>c.type==='motor');assert.ok(full.series[1].readings[motor.id].meta);assert.equal(compact.series[1].readings[motor.id].meta,undefined);
});

test('Zoom is reversible beyond the former 4000-unit limit and preserves pointer location',()=>{
 const initial={x:-2000,y:-1000,w:12000,h:6000},anchor={x:3000,y:500},out=zoomView(initial,1.2,anchor),back=zoomView(out,1/1.2,anchor);
 assert.ok(out.w>initial.w);for(const key of Object.keys(initial))near(back[key],initial[key]);near((anchor.x-out.x)/out.w,(anchor.x-initial.x)/initial.w);
});

test('Saved project corruption is recoverable and cannot block project management',()=>{
 for(const raw of ['null','{}','42','[null]','{bad']){const data=new Map([['circuitlab-projects',raw]]),storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)};assert.deepEqual(readSavedProjects(storage),[]);assert.equal(data.get('circuitlab-projects-recovery'),raw);assert.equal(data.get('circuitlab-projects'),raw);}
});

test('Long imported wire chains cannot overflow union-find recursion',()=>{
 const ground=makeComponent('ground',0,30),p={components:[ground],wires:Array.from({length:15},(_,k)=>({id:'w'+k,points:Array.from({length:1000},(_,i)=>({x:k*999+i,y:0}))}))};
 const top=topology(p);assert.equal(top.nodes.length,0);assert.equal(top.cp[ground.id][0],-1);
});
