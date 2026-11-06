import test from 'node:test';
import assert from 'node:assert/strict';
import {loadExample} from '../dist/examples.mjs';
import {makeComponent} from '../dist/catalog.mjs';
import {extendedTypes} from '../dist/model-definitions.mjs';
import {simulate,checkCircuit} from '../dist/engine.mjs';
import {validateProject} from '../dist/project.mjs';
const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
test('Los 24 ejemplos nuevos tienen circuitos completos, valores finitos y KCL/potencia balanceadas en cada muestra',()=>{
 for(const type of extendedTypes){const p=validateProject(loadExample('component-'+type));assert.equal(checkCircuit(p).length,0,type);const target=p.components.find(c=>c.type===type);assert.ok(target,type);const s=p.simulation||{},r=simulate(p,{...s,mode:'transient',faults:false,steps:Math.min(800,s.steps||400)});assert.ok(r.readings[target.id]?.meta,type);assert.ok(r.state.devices[target.id],type);
  for(const row of r.series.filter(row=>!row.synthetic)){const kcl=Array(r.topology.nodes.length).fill(0);let power=0;for(const c of p.components){const reading=row.readings[c.id];for(const key of ['voltage','current','power'])assert.ok(Number.isFinite(reading[key]),`${type}/${c.ref}/${key}`);for(const [i,current]of (reading.terminalCurrents||[]).entries()){const node=r.topology.cp[c.id][i];if(node>=0)kcl[node]+=current;}for(const [key,value]of Object.entries(reading.meta||{}))if(typeof value==='number')assert.ok(Number.isFinite(value),`${type}/${c.ref}/meta.${key}`);power+=reading.power;}for(const residual of kcl)near(residual,0,1e-7);near(power,0,1e-6);}
 }
});
test('Cada modelo conserva memoria serializable en la continuación, con el mismo resultado que una captura completa',()=>{
 for(const type of extendedTypes){const p=loadExample('component-'+type),duration=Math.min(.1,p.simulation.duration||.02),full=simulate(p,{mode:'transient',duration,steps:400,faults:false}),first=simulate(p,{mode:'transient',duration:duration/2,steps:200,faults:false}),resumed=simulate(p,{mode:'transient',duration:duration/2,steps:200,initialState:structuredClone(first.state),faults:false});assert.equal(resumed.startTime,first.state.time,type);assert.deepEqual(resumed.state.devices,full.state.devices,type);for(const c of p.components){near(resumed.readings[c.id].voltage,full.readings[c.id].voltage);near(resumed.readings[c.id].current,full.readings[c.id].current);}}
});
test('El ohmímetro mide una resistencia pasiva y señala una red energizada; el motor informa velocidad física finita',()=>{
 const p=loadExample('component-ohmmeter'),meter=p.components.find(c=>c.type==='ohmmeter'),r=simulate(p,{mode:'dc',faults:false});near(r.readings[meter.id].resistance,1000,1e-5);assert.equal(r.readings[meter.id].meta.valid,true);const load=p.components.find(c=>c.type==='resistor');Object.assign(load,makeComponent('dc',load.x,load.y,p.components),{rotation:load.rotation,value:9});const energized=simulate(p,{mode:'dc',faults:false});assert.equal(energized.readings[meter.id].resistance,null);assert.equal(energized.readings[meter.id].meta.valid,false);assert.match(energized.readings[meter.id].meta.reason,/energizada/);const m=loadExample('component-motor'),motor=m.components.find(c=>c.type==='motor'),run=simulate(m,{mode:'transient',duration:1,steps:1000,faults:false});assert.ok(run.readings[motor.id].rpm>1000&&run.readings[motor.id].rpm<2500);assert.ok(run.readings[motor.id].dissipatedPower>0);
});
