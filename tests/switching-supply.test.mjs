// The 240 W supply of dist/circuitos/ puts the converter parts to work together. These tests cover the
// faults it uncovered: parts that kept Newton jumping between two branches of their law, and nodes
// that nothing but a leakage holds.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {makeComponent} from '../dist/catalog.mjs';import {simulate,topology} from '../dist/engine.mjs';import {validateProject} from '../dist/project.mjs';
const circuit=()=>{const p={version:1,id:'t',name:'t',components:[],wires:[]};let y=0;const add=(type,value,nets,extra={})=>{const c=Object.assign(makeComponent(type,0,200*y++,p.components),{value},extra);c.netPins=Object.fromEntries(nets.map((n,i)=>[i,n]));p.components.push(c);return c;};add('ground',0,['GND']);return {p,add};};
const effort=r=>r.solverStats.factorizations/r.solverStats.substeps;
test('the TL494 amplifier settles in a few iterations inside an integrating loop',()=>{
 const {p,add}=circuit();add('dc',12,['VCC','GND']);add('ac',1,['IS','GND'],{frequency:2000,offset:1.2});add('dc',1.2,['SET','GND']);
 add('tl494',5,['IS','INV','COMP','GND','CT','RT','GND','VCC','IS','REF','REF','GND','VCC','VCC','OUT','OUT']);add('resistor',11000,['RT','GND']);add('capacitor',1e-9,['CT','GND']);
 add('resistor',1e4,['SET','INV']);add('resistor',2200,['INV','CX']);add('capacitor',1.5e-8,['CX','COMP']);add('resistor',1000,['OUT','GND']);
 const r=simulate(p,{mode:'transient',duration:5e-4,steps:200,semiconductors:'physical'});assert.ok(effort(r)<8,String(effort(r)));
});
test('the current limit of the off-line regulator ignores the discharge of its drain',()=>{
 const {p,add}=circuit();add('dc',300,['BUS','GND'],{ratings:{maxCurrent:9}});const u=add('offline',.45,['BP','','D','GND'],{frequency:1e5});add('capacitor',1e-7,['BP','GND'],{ic:5.7});add('inductor',.003,['BUS','D']);add('diode',.7,['D','BUS'],{ratings:{maxReverse:800,maxCurrent:5}});
 const r=simulate(p,{mode:'transient',duration:3e-5,steps:300,semiconductors:'physical'}),on=r.series.slice(1).filter(s=>s.readings[u.id].pinVoltages[2]<20).length;
 // 300 V on 3 mH take 4.5 µs to reach 0.45 A. Afterwards the inductor is already at the limit.
 assert.ok(on>=43&&on<=52,String(on));
});
test('the 240 W supply opens as drawn and its auxiliary rails hold through the start',()=>{
 const p=validateProject(JSON.parse(fs.readFileSync(new URL('../dist/circuitos/fuente-conmutada-240w.circuitlab',import.meta.url),'utf8')));assert.equal(p.pages.length,9);
 const cp=topology(p).cp,at=(ref,pin)=>cp[p.components.find(c=>c.ref===ref).id][pin];
 // The primary and the secondary only meet through the isolators, the transformers, C22 and R24.
 assert.notEqual(at('C4',1),at('C10',1));assert.equal(at('U7',13),at('U8',1));assert.equal(at('U16',2),at('U7',15));
 const r=simulate(p,{mode:'transient',duration:2e-4,steps:40,semiconductors:'physical',faults:true}),v=ref=>r.readings[p.components.find(c=>c.ref===ref).id].voltage;
 assert.ok(Math.abs(v('C9')-12.4)<.3&&Math.abs(v('C10')-12.4)<.3&&Math.abs(v('C23')-5)<.05);assert.ok(effort(r)<12,String(effort(r)));assert.ok(p.components.every(c=>!r.readings[c.id]?.effect?.failed));
});
