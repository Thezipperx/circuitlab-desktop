import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {runAnalysis,planAnalysis,sweepTargets} from '../dist/analysis.mjs';
import {loadExample} from '../dist/examples.mjs';
import {measurePower,balance,rolesOf,withLoads,rowsOf,cycleOf,percent} from '../dist/efficiency.mjs';
import {validateProject} from '../dist/project.mjs';
import {AnalysisPool} from '../dist/parallel.mjs';
import {withBlocks} from '../dist/blocks.mjs';
import {makeBlock} from '../dist/block-edits.mjs';
const near=(a,b,e)=>assert.ok(Math.abs(a-b)<=e*Math.abs(b),`${a} ≠ ${b}`),physical={semiconductors:'physical',integration:'gear2',initialConditions:'zero'},of=(r,ref)=>r.parts.find(p=>p.ref===ref),// With time to spare: how fast the computer is does not change what comes out.
 ask=(p,simulation={},more={})=>runAnalysis(p,{type:'efficiency',patience:600,simulation,...more});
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
const large=id=>validateProject(JSON.parse(readFileSync(new URL('../dist/circuitos/'+id+'.circuitlab',import.meta.url),'utf8')));
test('un conversor junto a algo mucho más lento reparte sus pérdidas igual que solo',()=>{
 // With 500 Hz beside it, a cycle is 200 of the converter: it is looked at closely only here and there.
 const slow=[{ref:'V2',type:'ac',value:10,frequency:500,pins:['M','GND']},{ref:'R2',type:'resistor',value:1000,pins:['M','GND']}],alone=ask(buildProject({parts:boost}).project,physical),r=ask(buildProject({parts:[...boost,...slow]}).project,physical);
 for(const [ref,e]of [['V1',.01],['R1',.005],['D1',.01],['M1',.05],['RG',.05],['L1',.05],['C1',.1]])near(of(r,ref).power,of(alone,ref).power,e);near(of(r,'R2').power,.05,.01);
 near(of(r,'D1').conduction,of(alone,'D1').conduction,.02);const share=m=>m.switching/m.power;assert.ok(Math.abs(share(of(r,'M1'))-share(of(alone,'M1')))<.1,share(of(r,'M1'))+' contra '+share(of(alone,'M1')));
});
test('un circuito grande se corta a tiempo aunque no termine un ciclo, y lo dice',()=>{
 const p=large('fuente-conmutada-240w'),before=process.memoryUsage.rss(),began=performance.now(),heard=[],m=measurePower(p,{simulation:physical,patience:1,most:3,onProgress:time=>heard.push(time)});
 assert.ok(performance.now()-began<60000);assert.ok(process.memoryUsage.rss()-before<6e8);assert.ok(m.cycles>0&&m.cycles<1&&!m.settled&&m.time<.02,String(m.cycles));assert.ok(m.parts.every(q=>Number.isFinite(q.power)));assert.ok(m.parts.find(q=>q.ref==='V1').power<0);
 assert.ok(heard.length&&heard.every((t,i)=>!i||t>heard[i-1]));assert.match(withLoads({parts:m.parts,measured:m},null).warnings.join(),/menos que un ciclo entero, de 20 ms/);
});
test('si no converge con pasos largos, sigue con otros más cortos',()=>{
 // With the steps of the beginning it stops at 14.9 ms, where a thyristor fires.
 assert.throws(()=>measurePower(large('control-de-potencia-ca'),{simulation:physical,onProgress:time=>{if(time>.016)throw Error('pasó');}}),/^Error: pasó$/);
});
test('un programa, que no repite exactamente lo mismo, también se estabiliza',()=>{
 const r=ask(loadExample('component-stepper6'));assert.ok(r.measured.settled&&r.measured.time<5,String(r.measured.time));near(of(r,'M1').power,.5691,.01);near(of(r,'V1').power,-.7933,.01);
});
test('un control que mueve sus flancos, un contador, que tarda varios ciclos en repetirse, y un servo quieto dan lo mismo que calculados de corrido con pasos muy cortos',()=>{
 // Four seconds of the counter in steps of 20 µs and 5 ms of the converter in steps of 20 ns, after they had settled.
 for(const [id,known]of [['component-uc3842',{V1:-9.939,M1:.3292,D1:.4249,U1:.1347,R7:8.985}],['component-hc160',{V1:-.00403,R1:.001238,R2:.0009901}],['component-servo',{V1:-.05,U1:.05}]]){
  const p=loadExample(id),{semiconductors,integration,initialConditions}=p.simulation,r=ask(p,{semiconductors,integration,initialConditions});assert.ok(r.measured.settled,id);for(const [ref,W]of Object.entries(known))near(of(r,ref).power,W,id==='component-hc160'?.04:.01);
 }
});
test('el tiempo de cálculo se elige, y uno solo dice hasta dónde va',async()=>{
 const p=buildProject({parts:boost}).project;for(const patience of [0,4000,NaN])assert.throws(()=>planAnalysis(p,{type:'efficiency',patience,simulation:{}}),/entre 1 y 3600/);
 const thread={terminate(){},postMessage({id}){queueMicrotask(()=>{this.onmessage({data:{id,progress:0,time:.002}});this.onmessage({data:{id,result:{ok:1}}});});}},heard=[],pool=new AnalysisPool({create:()=>thread});
 assert.deepEqual(await pool.run(p,{type:'efficiency',simulation:{}},{onProgress:s=>heard.push(s)}),{ok:1});assert.deepEqual(heard,[{time:.002}]);pool.close();
});
