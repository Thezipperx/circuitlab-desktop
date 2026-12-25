// Runs the large circuits of dist/circuitos/ exactly as the Simular button does: the same sampling plan
// and options. It takes a few minutes. Usage: node qa/circuitos-grandes.mjs [name…]
import fs from 'node:fs';import {simulate} from '../dist/engine.mjs';import {samplingPlan} from '../dist/sampling.mjs';import {normalizeSimulation} from '../dist/settings.mjs';import {validateProject} from '../dist/project.mjs';
const folder=new URL('../dist/circuitos/',import.meta.url),all=fs.readdirSync(folder).filter(f=>f.endsWith('.circuitlab')).map(f=>f.replace('.circuitlab','')),names=process.argv.length>2?process.argv.slice(2):all;let failed=0;
for(const name of names){
 const p=validateProject(JSON.parse(fs.readFileSync(new URL(name+'.circuitlab',folder),'utf8'))),s=normalizeSimulation(p.simulation),plan=samplingPlan(p,{mode:'transient',duration:s.duration,steps:s.steps,timePerDiv:null}),t=performance.now();
 const options={mode:'transient',...plan,integration:s.integration,semiconductors:s.semiconductors,initialConditions:s.initialConditions,timestep:s.timestep,temperature:s.temperature,captureEvents:true,compactCapture:true,initialState:null,faults:true,automaticReference:true};
 try{const r=simulate(p,options),hurt=p.components.filter(c=>r.readings[c.id]?.effect?.failed).map(c=>c.ref);if(hurt.length||plan.duration!==s.duration)failed++;console.log(`${name}: ${plan.duration*1e3} ms en ${Math.round((performance.now()-t)/1000)} s, ${r.series.length} filas${hurt.length?', dañados '+hurt.join(', '):''}`);}
 catch(e){failed++;console.log(`${name}: ERROR ${e.message}`);}
}
process.exitCode=failed?1:0;
