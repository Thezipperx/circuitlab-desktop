// Run with: node --expose-gc qa/benchmark-performance.mjs [baseline-project-directory]
// Medians, no timing assertions: scheduling and hardware vary across machines.
import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {loadExample} from '../dist/examples.mjs';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {simulate} from '../dist/engine.mjs';
import {appendTrace} from '../dist/live.mjs';

export function resistorChain(count=32){
 const components=[],wires=[],add=(type,x,y)=>{const c=makeComponent(type,x,y,components);components.push(c);return c;};
 const source=add('ac',0,100);source.rotation=90;source.frequency=50;
 const ground=add('ground',0,180);
 const chain=Array.from({length:count},(_,i)=>add('resistor',150+i*100,50));
 wires.push({id:'supply',points:[pins(source)[0],pins(chain[0])[0]]});
 wires.push({id:'return',points:[pins(chain.at(-1))[1],{x:pins(chain.at(-1))[1].x,y:150},pins(ground)[0],pins(source)[1]]});
 return {version:1,id:'benchmark-chain',name:'32-node resistive ladder',components,wires};
}
const cases=[
 {name:'RC / 6400 samples',project:loadExample('rc'),options:{mode:'transient',duration:.1,steps:6400,compactCapture:true}},
 {name:'Rectifier / 3200 samples',project:loadExample('bridge-filtered'),options:{mode:'transient',duration:.04,steps:3200,compactCapture:true}},
 {name:'32-node chain / 2000 samples',project:resistorChain(),options:{mode:'transient',duration:.04,steps:2000,compactCapture:true}},
 {name:'Motor / 2000 samples',project:loadExample('component-motor'),options:{mode:'transient',duration:.1,steps:2000,compactCapture:true}},
];
const median=values=>values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)];
function measure(fn,repeats=5){fn();const times=[];for(let i=0;i<repeats;i++){globalThis.gc?.();const start=performance.now();fn();times.push(performance.now()-start);}return +median(times).toFixed(2);}
const baseline=process.argv[2]?await import(pathToFileURL(resolve(process.argv[2],'dist/engine.mjs'))):null;
const baselineLive=process.argv[2]?await import(pathToFileURL(resolve(process.argv[2],'dist/live.mjs'))):null;
const results=[];
for(const item of cases){
 if(baseline){const old=baseline.simulate(item.project,item.options),current=simulate(item.project,item.options);delete old.topology.index;delete current.topology.index;assert.deepEqual(current,old,`${item.name}: complete simulation output must be identical`);}
 const before=baseline?measure(()=>baseline.simulate(item.project,item.options)):null,after=measure(()=>simulate(item.project,item.options));
 results.push({name:item.name,beforeMs:before,afterMs:after,speedup:before?+(before/after).toFixed(2):null});
}
const oldRows=Array.from({length:96000},(_,i)=>({time:i/1000})),newRows=Array.from({length:2001},(_,i)=>({time:95.999+i/1000}));
const previous={series:oldRows},incoming={series:newRows,state:{time:97.999}};
if(baselineLive)assert.deepEqual(appendTrace(previous,incoming,100),baselineLive.appendTrace(previous,incoming,100));
const before=baselineLive?measure(()=>{for(let i=0;i<100;i++)baselineLive.appendTrace(previous,incoming,100);}):null;
const after=measure(()=>{for(let i=0;i<100;i++)appendTrace(previous,incoming,100);});
results.push({name:'Live history / 96k rows / 100 appends',beforeMs:before,afterMs:after,speedup:before?+(before/after).toFixed(2):null});
console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,method:'median of 5 after 1 warmup; GC outside measurements',baseline:process.argv[2]||null,results},null,2));
