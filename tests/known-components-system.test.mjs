import test from 'node:test';
import assert from 'node:assert/strict';
import {knownExamples} from '../dist/known-examples.mjs';
import {simulate,checkCircuit} from '../dist/engine.mjs';
import {validateProject} from '../dist/project.mjs';
import {makeComponent,pins} from '../dist/catalog.mjs';
const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
test('Los ocho ICs nuevos poseen ejemplos válidos, ERC limpio, KCL y energía balanceadas en toda la captura',()=>{
 for(const example of knownExamples){const p=validateProject(example.build());assert.deepEqual(checkCircuit(p),[],example.type);const result=simulate(p,{...p.simulation,steps:100,faults:false});for(const row of result.series.filter(row=>!row.synthetic)){let power=0;const kcl=Array(result.topology.nodes.length).fill(0);for(const c of p.components){const r=row.readings[c.id];for(const value of [r.voltage,r.current,r.power])assert.ok(Number.isFinite(value),`${example.type}/${c.ref}`);power+=r.power;for(const [i,current]of r.terminalCurrents.entries()){const node=result.topology.cp[c.id][i];if(node>=0)kcl[node]+=current;}}for(const residual of kcl)near(residual,0,1e-7);near(power,0,1e-6);}const device=p.components.find(c=>c.type===example.type);assert.ok(result.readings[device.id].meta,example.type);}
});
test('Los ocho modelos continúan con memoria serializable y dan igual resultado con capturas divididas',()=>{
 for(const example of knownExamples){const p=example.build(),duration=p.simulation.duration,full=simulate(p,{mode:'transient',duration,steps:100,faults:false}),first=simulate(p,{mode:'transient',duration:duration/2,steps:50,faults:false}),last=simulate(p,{mode:'transient',duration:duration/2,steps:50,initialState:structuredClone(first.state),faults:false});assert.deepEqual(last.state.devices,full.state.devices,example.type);for(const c of p.components){near(last.readings[c.id].voltage,full.readings[c.id].voltage);near(last.readings[c.id].current,full.readings[c.id].current);}}
});
test('LM317 entrega el ajuste externo real y LM35 escala la temperatura con carga conocida',()=>{
 const p=knownExamples.find(e=>e.type==='lm317').build(),u=p.components.find(c=>c.type==='lm317'),r=simulate(p,{mode:'dc',faults:false}),out=r.readings[u.id].meta.outputVoltage,ro=u.outputResistance,expected=4*(1.25-ro*.036/1000)/(1+ro*(4/1000+1/240))+.036;near(out,expected,1e-6);assert.equal(r.readings[u.id].meta.regulated,true);const sensor=knownExamples.find(e=>e.type==='lm35').build(),lm=sensor.components.find(c=>c.type==='lm35');for(const temperature of [0,25,100,150]){lm.temperature=temperature;const result=simulate(sensor,{mode:'dc',faults:false});near(result.readings[lm.id].voltage,.01*temperature*1000/(1000+.1),1e-7);}
});
test('CD4017 recorre la década y 595/165 conservan orden de bits bajo la integración MNA real',()=>{
 for(const type of ['cd4017','hc595','hc165']){const p=knownExamples.find(e=>e.type===type).build(),u=p.components.find(c=>c.type===type),r=simulate(p,{mode:'transient',duration:2,steps:1000,faults:false}),states=r.series.filter(x=>!x.synthetic).map(x=>x.readings[u.id].meta);assert.ok(states.length>=1000);if(type==='cd4017')assert.equal(new Set(states.map(x=>x.count)).size,10);if(type==='hc595'){assert.ok(states.some(x=>x.shift!==0));assert.ok(states.some(x=>x.latched!==0));assert.ok(states.some((x,i)=>i&&x.shift!==states[i-1].shift&&x.latched===states[i-1].latched));}if(type==='hc165'){assert.ok(states.some(x=>x.shift===0xa5));assert.ok(states.some(x=>x.shift===0x4a));assert.ok(states.some(x=>x.shift===0x94));}}
});
function weakSupply(type,resistance){
 const p=knownExamples.find(e=>e.type===type).build(),u=p.components.find(c=>c.type===type),supplyPin=type==='hc14'?1:type==='l293d'?7:0,q=pins(u)[supplyPin],wire=p.wires.find(w=>w.points.some(t=>t.x===q.x&&t.y===q.y)),end=wire.points[0],r=makeComponent('resistor',end.x+(type==='lm317'?0:70),end.y,p.components);r.value=resistance;
 if(type==='lm317'){r.rotation=90;r.y=end.y-70;wire.points[0]=pins(r)[0];p.wires.push({id:crypto.randomUUID(),points:[end,pins(r)[1]]});}else {wire.points[0]=pins(r)[1];p.wires.push({id:crypto.randomUUID(),points:[end,pins(r)[0]]});}p.components.push(r);
 if(type==='hc14'){const a=p.components.find(c=>c.type==='ac');a.type='dc';a.value=0;}
 return {p,u,supplyPin};
}
test('Suministros débiles hasta 100 kΩ convergen y conservan las ecuaciones cargadas de Schmitt, LM35 y LM317',()=>{
 for(const type of ['hc14','lm35','lm317'])for(const rs of [10,100,1000,10000,100000]){const {p,u,supplyPin}=weakSupply(type,rs),result=simulate(p,{mode:'dc',faults:false}),reading=result.readings[u.id],rail=result.state.solution[result.topology.cp[u.id][supplyPin]];assert.ok(Number.isFinite(rail));assert.ok(Number.isFinite(reading.power));if(type==='hc14'){const vcc=(5-rs*.00001)/(1+rs/(1000+50)+rs/1e9);near(rail,vcc,1e-7);near(reading.voltage,vcc*1000/1050,1e-7);}if(type==='lm35'){const target=.25,normalV=target*1000/1000.1,normalRail=(5-rs*normalV/1000)/(1+rs*(.00006/5+1e-9)),vcc=normalRail>=target+.2?normalRail:(5+rs*.2/1000.1)/(1+rs/1000.1+rs*(.00006/5+1e-9));near(rail,vcc,1e-7);near(reading.voltage,Math.min(target,Math.max(0,vcc-.2))*1000/1000.1,1e-7);assert.equal(reading.meta.supplyValid,vcc>=4);}if(type==='lm317'){const meta=reading.meta,refTarget=Math.min(1.25,Math.max(0,meta.inputVoltage-meta.adjustVoltage-2));near(meta.adjustCurrent,.00005*refTarget/1.25,1e-8);near(meta.referenceVoltage,refTarget-u.outputResistance*(meta.outputVoltage/1000+meta.referenceVoltage/240),1e-7);}
  let sum=0;for(const c of p.components)sum+=result.readings[c.id].power;near(sum,0,1e-6);
 }
});
test('L293D con rail de motor débil conserva sus cuatro salidas y marca la región fuera de especificación',()=>{
 for(const rs of [10,100,1000,10000,100000]){const {p,u}=weakSupply('l293d',rs),r=simulate(p,{mode:'dc',faults:false}),read=r.readings[u.id],normal=(12-rs*2.4/1002)/(1+rs/1002+rs/1e9),rail=normal>=2.4?normal:12/(1+rs*2/1002+rs/1e9);near(read.meta.motorVoltage,rail,1e-6);assert.equal(read.meta.supplyValid,rail>=4.5);assert.deepEqual(read.meta.enables,[true,true]);let sum=0;for(const c of p.components)sum+=r.readings[c.id].power;near(sum,0,1e-6);}
});


