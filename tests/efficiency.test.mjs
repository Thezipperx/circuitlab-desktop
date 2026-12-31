import test from 'node:test';
import assert from 'node:assert/strict';
import {buildProject} from '../dist/circuit-builder.mjs';
import {runAnalysis,planAnalysis,sweepTargets} from '../dist/analysis.mjs';
import {loadExample} from '../dist/examples.mjs';
import {balance,rolesOf,withLoads,rowsOf,cycleOf,percent} from '../dist/efficiency.mjs';
import {withBlocks} from '../dist/blocks.mjs';
import {makeBlock} from '../dist/block-edits.mjs';
const near=(a,b,e)=>assert.ok(Math.abs(a-b)<=e*Math.abs(b),`${a} ≠ ${b}`),physical={semiconductors:'physical',integration:'gear2',initialConditions:'zero'},of=(r,ref)=>r.parts.find(p=>p.ref===ref),ask=(p,simulation={},more={})=>runAnalysis(p,{type:'efficiency',simulation,...more});
const boost=[{ref:'V1',type:'dc',value:12,pins:['IN','GND']},{ref:'L1',type:'inductor',value:'100u',windingResistance:.05,pins:['IN','SW']},{ref:'M1',type:'nmos',part:'IRF540N',pins:{D:'SW',G:'G',S:'GND'}},{ref:'VG',type:'pulse',value:10,frequency:100000,duty:.5,pins:['P','GND']},{ref:'RG',type:'resistor',value:10,pins:['P','G']},{ref:'D1',type:'schottky',pins:{A:'SW',K:'OUT'}},{ref:'C1',type:'capacitor',value:'47u',esr:.05,pins:['OUT','GND']},{ref:'R1',type:'resistor',value:48,pins:['OUT','GND']}];

test('un elevador con MOSFET pierde en cada parte lo mismo que en ngspice',()=>{
 const p=buildProject({parts:boost}).project,r=ask(p,physical);assert.deepEqual(r.warnings,[]);
 // ngspice 47: the mean of v·i along ten cycles, once it is settled.
 for(const [ref,W,e]of [['V1',-11.5742,.005],['R1',11.0425,.002],['D1',.441444,.005],['L1',.0480068,.02],['RG',.0265138,.02],['C1',.0123167,.02],['M1',.0314162,.3]])near(of(r,ref).power,W,e);
 near(r.efficiency,11.0425/(11.5742+.0261),.005);const m=of(r,'M1');near(m.conduction+m.switching,m.power,1e-9);assert.ok(m.switching>m.conduction,'a esta frecuencia y con tan poca corriente, el MOSFET pierde más al conmutar');assert.ok(of(r,'D1').conduction>.99*of(r,'D1').power);
 assert.deepEqual(r.loads,[of(r,'R1').id]);assert.deepEqual(rowsOf(r).slice(0,4).map(q=>q.ref),['V1','VG','R1','D1']);
});
test('un transformador solo pierde lo que calientan sus bobinados',()=>{
 const p=buildProject({parts:[{ref:'V1',type:'ac',value:311,frequency:50,pins:['IN','GND']},{ref:'T1',type:'transformer',value:10,primaryInductance:2,windingResistance:.4,coupling:.999,pins:['IN','GND','S','GND']},{ref:'R1',type:'resistor',value:10,pins:['S','GND']}]}).project,r=ask(p);
 near(of(r,'R1').power,44.595,.005);near(of(r,'T1').power,1.85,.06);near(-of(r,'V1').power,46.4458,.005);near(r.input,r.output+r.loss,.01);
});
test('en continua alcanza con el punto de operación, y las cuentas cierran',()=>{
 const p=buildProject({parts:[{ref:'V1',type:'dc',value:9,pins:['A','GND']},{ref:'R1',type:'resistor',value:100,pins:['A','B']},{ref:'R2',type:'resistor',value:800,pins:['B','GND']}]}).project,r=ask(p);near(r.efficiency,8/9,1e-6);near(r.input,.09,1e-6);assert.equal(r.measured.period,0);assert.ok(!r.metrics.some(m=>m.label==='Medido a los'));
 const other=withLoads(r,[of(r,'R1').id]);near(other.efficiency,1/9,1e-6);assert.equal(other.parts,r.parts);near(withLoads(other,null).efficiency,8/9,1e-6);const none=withLoads(r,[]);assert.equal(none.efficiency,null);assert.match(none.warnings.join(),/Ninguna parte parece la carga/);
});
test('un LED, un motor o una batería que se carga son la carga aunque haya resistencias que gasten más',()=>{
 const led=ask(loadExample('led'));assert.deepEqual(led.loads,[of(led,'D1').id]);
 const p=buildProject({parts:[{ref:'V1',type:'dc',value:15,pins:['A','GND']},{ref:'R1',type:'resistor',value:10,pins:['A','B']},{ref:'BT1',type:'battery',value:12,pins:['B','GND']}]}).project,r=ask(p);assert.deepEqual(r.loads,[of(r,'BT1').id]);near(r.efficiency,.8,1e-6);
 const roles=rolesOf([{id:'a',type:'dc',power:-10},{id:'b',type:'resistor',power:6},{id:'c',type:'resistor',power:3},{id:'d',type:'resistor',power:1}]);assert.deepEqual([...roles.values()],['source','load','load','loss']);
});
test('un regulador conmutado se mide después de su arranque suave',()=>{
 const r=ask(loadExample('component-buckreg'));near(r.output,5.01,.02);assert.ok(r.efficiency>.8&&r.efficiency<.95,percent(r.efficiency));assert.ok(r.measured.settled&&r.measured.time>.003);
});
test('la eficiencia según la carga sale por partes, con la misma carga en todos los puntos',()=>{
 const p=loadExample('lab-buck'),target=sweepTargets(p).find(t=>t.label==='R1 · Valor'),request={type:'efficiency',target:{component:target.component,property:target.property},values:[32,2,8],simulation:{}},plan=planAnalysis(p,request);assert.equal(plan.count,3);const r=plan.finish([0,1,2].map(plan.run));assert.deepEqual(r.panels[0].traces[0].x,[2,8,32]);
 const [y]=r.panels[0].traces.map(t=>t.y);assert.ok(y[0]<y[1]&&y[1]<y[2],String(y));assert.deepEqual(r.loads,[target.component]);assert.equal(r.x.label,'R1 · Valor');
 assert.throws(()=>planAnalysis(p,{type:'efficiency',values:[1,2]}),/parámetro/);assert.throws(()=>planAnalysis(p,{type:'efficiency',target,values:[1]}),/Entre|entre/);
});
test('las partes de un bloque se cuentan una por una',()=>{
 const p=buildProject({parts:boost}).project,{project}=makeBlock(p,new Set(['L1','M1','D1'].map(r=>p.components.find(c=>c.ref===r).id)),{name:'Etapa'}),r=ask(project,physical);near(of(r,'X1_D1').power,.4414,.01);assert.ok(!r.parts.some(c=>c.ref==='X1'));near(r.efficiency,.953,.01);
 assert.ok(cycleOf(withBlocks(project).components).whole);
});
test('un circuito sin fuentes, o que no se estabiliza, lo dice',()=>{
 const p=buildProject({parts:[{ref:'R1',type:'resistor',value:100,pins:['A','GND']}]}).project;assert.match(ask(p).warnings.join(),/Ninguna fuente/);
 const slow=buildProject({parts:[{ref:'V1',type:'ac',value:5,offset:5,frequency:1000,pins:['A','GND']},{ref:'R1',type:'resistor',value:'100k',pins:['A','B']},{ref:'C1',type:'capacitor',value:'1000u',pins:['B','GND']}]}).project,r=ask(slow,{},{longest:.05});assert.ok(!r.measured.settled);assert.match(r.warnings.join(),/todavía no se había estabilizado a los 5\d ms/);
 const b=balance([{id:'x',power:-1},{id:'y',power:2}],new Map([['x','source'],['y','load']]));assert.equal(b.efficiency,1);
});
