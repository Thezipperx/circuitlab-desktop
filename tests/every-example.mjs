// Checks that go through every example of the library. They take most of the time of the suite,
// so four test files run a quarter each, side by side.
import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog,pins} from '../dist/catalog.mjs';
import {examples,loadExample} from '../dist/examples.mjs';
import {extendedTypes} from '../dist/model-definitions.mjs';
import {simulate,checkCircuit} from '../dist/engine.mjs';
import {validateProject} from '../dist/project.mjs';
const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
export function everyExample(quarter){
 const part=list=>list.filter((_,i)=>i%4===quarter),label=`[${quarter+1}/4] `;
 test(label+'All catalog components have an example, all executable examples converge, all pending models fail honestly',()=>{for(const d of part(catalog)){const e=examples.find(e=>e.type===d.type);assert.ok(e,d.type);const p=validateProject(loadExample(e.id));assert.ok(p.components.some(c=>c.type===d.type));for(const c of p.components)for(const pt of pins(c)){assert.equal(pt.x%10,0);assert.equal(pt.y%10,0);}if(e.available)assert.doesNotThrow(()=>simulate(p,{mode:'transient',duration:p.simulation.duration,steps:200}),d.type);else assert.throws(()=>simulate(p),/Sin modelo/);}});
 test(label+'Los 24 ejemplos nuevos tienen circuitos completos, valores finitos y KCL/potencia balanceadas en cada muestra',()=>{
  for(const type of part(extendedTypes)){const p=validateProject(loadExample('component-'+type));assert.equal(checkCircuit(p).length,0,type);const target=p.components.find(c=>c.type===type);assert.ok(target,type);const s=p.simulation||{},r=simulate(p,{...s,mode:'transient',faults:false,steps:Math.min(800,s.steps||400)});assert.ok(r.readings[target.id]?.meta,type);assert.ok(r.state.devices[target.id],type);
   for(const row of r.series.filter(row=>!row.synthetic)){const kcl=Array(r.topology.nodes.length).fill(0);let power=0,largest=1;for(const c of p.components){const reading=row.readings[c.id];for(const key of ['voltage','current','power'])assert.ok(Number.isFinite(reading[key]),`${type}/${c.ref}/${key}`);for(const [i,current]of (reading.terminalCurrents||[]).entries()){const node=r.topology.cp[c.id][i];if(node>=0)kcl[node]+=current;}for(const [key,value]of Object.entries(reading.meta||{}))if(typeof value==='number')assert.ok(Number.isFinite(value),`${type}/${c.ref}/meta.${key}`);power+=reading.power;largest=Math.max(largest,Math.abs(reading.power));}for(const residual of kcl)near(residual,0,1e-7);near(power,0,1e-6*largest);}
  }
 });
 test(label+'Cada modelo conserva memoria serializable en la continuación, con el mismo resultado que una captura completa',()=>{
  for(const type of part(extendedTypes)){const p=loadExample('component-'+type),duration=Math.min(.1,p.simulation.duration||.02),full=simulate(p,{mode:'transient',duration,steps:400,faults:false}),first=simulate(p,{mode:'transient',duration:duration/2,steps:200,faults:false}),resumed=simulate(p,{mode:'transient',duration:duration/2,steps:200,initialState:structuredClone(first.state),faults:false});assert.equal(resumed.startTime,first.state.time,type);assert.deepEqual(resumed.state.devices,full.state.devices,type);for(const c of p.components){near(resumed.readings[c.id].voltage,full.readings[c.id].voltage);near(resumed.readings[c.id].current,full.readings[c.id].current);}}
 });
 test(label+'Every gallery example roundtrips and executable circuits converge',()=>{for(const e of part(examples)){const p=validateProject(loadExample(e.id));if(e.available!==false)assert.doesNotThrow(()=>simulate(p,{mode:'transient',duration:p.simulation?.duration||.02,steps:200}),e.id);}});
 test(label+'Todos los ejemplos corren con paso adaptativo y modelos físicos',()=>{
  for(const e of part(examples)){
   const p=loadExample(e.id);
   assert.doesNotThrow(()=>simulate(p,{mode:'transient',duration:p.simulation?.duration??.02,steps:Math.min(p.simulation?.steps??200,200),faults:true,semiconductors:'physical',timestep:'adaptive'}),e.id);
  }
 });
}
