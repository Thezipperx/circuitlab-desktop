import test from 'node:test';
import assert from 'node:assert/strict';
import {loadExample} from '../dist/examples.mjs';
import {makeComponent} from '../dist/catalog.mjs';
import {extendedTypes} from '../dist/model-definitions.mjs';
import {simulate,checkCircuit} from '../dist/engine.mjs';
import {validateProject} from '../dist/project.mjs';
const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
test('El ohmímetro mide una resistencia pasiva y señala una red energizada; el motor informa velocidad física finita',()=>{
 const p=loadExample('component-ohmmeter'),meter=p.components.find(c=>c.type==='ohmmeter'),r=simulate(p,{mode:'dc',faults:false});near(r.readings[meter.id].resistance,1000,1e-5);assert.equal(r.readings[meter.id].meta.valid,true);const load=p.components.find(c=>c.type==='resistor');Object.assign(load,makeComponent('dc',load.x,load.y,p.components),{rotation:load.rotation,value:9});const energized=simulate(p,{mode:'dc',faults:false});assert.equal(energized.readings[meter.id].resistance,null);assert.equal(energized.readings[meter.id].meta.valid,false);assert.match(energized.readings[meter.id].meta.reason,/energizada/);const m=loadExample('component-motor'),motor=m.components.find(c=>c.type==='motor'),run=simulate(m,{mode:'transient',duration:1,steps:1000,faults:false});assert.ok(run.readings[motor.id].rpm>1000&&run.readings[motor.id].rpm<2500);assert.ok(run.readings[motor.id].dissipatedPower>0);
});
