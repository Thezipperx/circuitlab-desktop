// What is behind an isolated supply hangs from the rest by picoamperes. The rounding of its own amperes must not decide where it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildProject} from '../dist/circuit-builder.mjs';
import {simulate} from '../dist/engine.mjs';

// A linear regulator after an AC-DC module. `tie` joins its ground to the mains with a resistor: it changes nothing of what the
// output gives, and without floating parts there is no rounding to speak of.
const supply=tie=>buildProject({name:'aislada',parts:[
 {ref:'V1',type:'ac',value:311,frequency:50,pins:['L','GND']},{ref:'PS1',type:'acdc',value:24,maxCurrent:5,pins:['L','GND','P','M']},
 {ref:'C1',type:'electrolytic',value:1e-3,pins:['P','M']},{ref:'R4',type:'resistor',value:.001,pins:['P','A']},
 {ref:'Q1',type:'npn',value:45,pins:['A','B','E']},{ref:'R1',type:'resistor',value:220,pins:['A','B']},{ref:'D1',type:'zener',value:12,pins:['M','B']},
 {ref:'R2',type:'resistor',value:.1,pins:['E','O']},{ref:'RL',type:'resistor',value:4,pins:['O','M']},{ref:'C2',type:'capacitor',value:1e-7,pins:['O','M']},
 ...(tie?[{ref:'R5',type:'resistor',value:tie,pins:['M','GND']}]:[])],simulation:{mode:'transient',duration:.06,steps:300}}).project;
const measure=(p,more)=>{
 const r=simulate(p,{mode:'transient',duration:.06,steps:300,timestep:'adaptive',semiconductors:'physical',faults:false,...more}),[o,m]=r.topology.cp[p.components.find(c=>c.ref==='RL').id];
 return {r,output:r.series.map(s=>s.nodes[o]-s.nodes[m]),ground:r.series.map(s=>s.nodes[m]),work:r.solverStats.factorizations};
};

test('una salida aislada da lo mismo que con su masa unida, y sin más cuentas',()=>{
 const free=measure(supply(0)),tied=measure(supply(1000)),peak=Math.max(...tied.output);
 assert.ok(peak>10&&peak<12.5,`regula: ${peak}`);
 free.output.forEach((v,i)=>assert.ok(Math.abs(v-tied.output[i])<1e-9,`muestra ${i}: ${v} y ${tied.output[i]}`));
 assert.ok(free.work<1.5*tied.work,`${free.work} cuentas y ${tied.work}`);
 // Its ground moves with the leakage of the module, without jumps.
 for(let i=2;i<free.ground.length;i++)assert.ok(Math.abs(free.ground[i]-2*free.ground[i-1]+free.ground[i-2])<.05,`salto en la muestra ${i}`);
});

test('una captura que sigue a otra conserva la masa aislada donde estaba',()=>{
 const p=supply(0),half={duration:.03,steps:150},first=measure(p,half),second=measure(p,{...half,initialState:first.r.state}),whole=measure(p);
 second.output.slice(1).forEach((v,i)=>assert.ok(Math.abs(v-whole.output[151+i])<1e-3,`muestra ${i}`));
 assert.ok(Math.abs(second.ground[1]-first.ground.at(-1))<.05);
});
