import fs from 'node:fs';
import {makeComponent} from '../dist/catalog.mjs';
import {simulate} from '../dist/engine.mjs';
const compactCapture=process.argv[2]==='compact';
const source=makeComponent('ac',0,0),ground=makeComponent('ground',50,30);
const p={components:[source,ground],wires:[]};
for(let i=0;i<10;i++){p.components.push(makeComponent('resistor',0,100+i*100,p.components));for(const x of [-50,50])p.wires.push({id:`${i}:${x}`,points:[{x,y:0},{x,y:100+i*100}]});}
global.gc();const startHeap=process.memoryUsage().heapUsed,start=performance.now();
const result=simulate(p,{mode:'transient',duration:.1,steps:16000,faults:false,compactCapture});
const milliseconds=performance.now()-start;global.gc();
const metrics={compactCapture,components:p.components.length,steps:result.steps,milliseconds,retainedMB:(process.memoryUsage().heapUsed-startHeap)/1024**2,finalVoltage:result.readings[source.id].voltage};
fs.writeFileSync(new URL(compactCapture?'benchmark-compact.json':'benchmark-full.json',import.meta.url),JSON.stringify(metrics,null,2));console.log(JSON.stringify(metrics));
