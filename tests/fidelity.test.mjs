// Levels of fidelity: what each one turns on, and that each effect is what physics says.
import test from 'node:test';
import assert from 'node:assert/strict';
import {editor} from './assistant-fixture.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {simulate} from '../dist/engine.mjs';
import {runAnalysis,availableOutputs} from '../dist/analysis.mjs';
import {fidelityLevels,levelOf,typicalPart,withFidelity} from '../dist/fidelity.mjs';
import {normalizeSimulation} from '../dist/settings.mjs';
import {validateProject} from '../dist/project.mjs';
import {importNetlist} from '../dist/spice-import.mjs';
import {netlist} from '../dist/spice-export.mjs';
import {loadExample,examples} from '../dist/examples.mjs';
import {byType} from '../dist/catalog.mjs';

const P=parts=>validateProject(buildProject({parts}).project),id=(p,ref)=>p.components.find(c=>c.ref===ref).id,app={semiconductors:'physical',timestep:'adaptive',faults:false},near=(a,b,part,what='')=>assert.ok(Math.abs(a-b)<=part*Math.abs(b),`${what} ${a} en vez de ${b}`);
const rows=r=>r.series.filter(s=>!s.event&&!s.synthetic);

test('el nivel estándar es lo que el programa ya hacía, y uno cambiado a mano es personalizado',()=>{
 assert.equal(levelOf(normalizeSimulation({})),'standard');for(const [name,level]of Object.entries(fidelityLevels)){assert.equal(levelOf({...level.set,temperature:80}),name);assert.deepEqual(Object.fromEntries(Object.keys(level.set).map(k=>[k,normalizeSimulation(level.set)[k]])),level.set);}
 assert.equal(levelOf({...fidelityLevels.detailed.set,heating:false}),'custom');assert.equal(normalizeSimulation({accuracy:'nada',cables:3,typical:'sí'}).accuracy,'normal');
 for(const e of examples.filter((_,i)=>i%30===0)){const p=validateProject(loadExample(e.id));assert.equal(withFidelity(p,{}),p);const run=more=>simulate(p,{...app,mode:'transient',duration:.001,steps:40,...more}).series.map(s=>s.nodes);assert.deepEqual(run({accuracy:'normal',typical:false,heating:false,cables:'drawn'}),run({}),e.id);}
 assert.throws(()=>simulate(P([{type:'dc',pins:['A','GND']}]),{accuracy:'máxima'}),/Precisión desconocida/);assert.throws(()=>simulate(P([{type:'dc',pins:['A','GND']}]),{cables:'otros'}),/cables desconocido/);
});
test('un diodo que se calienta llega a la temperatura de su potencia, con su tiempo',()=>{
 const p=P([{type:'current',value:.5,pins:['GND','A']},{type:'diode',ref:'D1',value:.8,pins:['A','GND']}]),D=id(p,'D1'),cold=simulate(p,{...app,mode:'dc'}).readings[D],hot=simulate(p,{...app,mode:'dc',heating:true}).readings[D];
 assert.equal(cold.temperature,undefined);near(hot.temperature,27+hot.power*125,.001,'temperatura');assert.ok(cold.voltage-hot.voltage>.04&&cold.voltage-hot.voltage<.08);
 // One time constant after, it is on its way; the capture in two halves is the same one.
 const go=(duration,steps,more={})=>simulate(p,{...app,mode:'transient',duration,steps,heating:true,...more}),whole=go(2,200).readings[D],half=go(1,100),rest=go(1,100,{initialState:half.state}).readings[D];near(rest.temperature,whole.temperature,1e-6,'en dos mitades');const at=half.readings[D].temperature;assert.ok(at>27+.6*(hot.temperature-27)&&at<27+.68*(hot.temperature-27),`tras un segundo ${at}`);
 // The law of the diode at that temperature is that of a whole circuit at the same one.
 near(simulate(p,{...app,mode:'dc',temperature:hot.temperature}).readings[D].voltage,hot.voltage,1e-4,'tensión');
});
test('lo que se embala se avisa',()=>{
 const p=P([{type:'dc',value:12,pins:['VCC','GND']},{type:'npn',ref:'Q1',value:150,pins:['VCC','B','GND']},{type:'dc',ref:'V2',value:.7,pins:['B','GND']}]),run=v=>{p.components.find(c=>c.ref==='V2').value=v;return simulate(p,{...app,mode:'dc',heating:true});};
 assert.match(run(.7).warnings.join(' '),/Q1: el calor aumenta la corriente/);const calm=run(.62);assert.ok(!/calor/.test(calm.warnings.join(' ')));assert.ok(calm.readings[id(p,'Q1')].temperature<30);
});
test('MOSFET, transistor y zener cambian con la temperatura como en una hoja de datos',()=>{
 const p=P([{type:'dc',value:5,pins:['VCC','GND']},{type:'resistor',value:1,pins:['VCC','D']},{type:'nmos',ref:'M1',part:'IRF540N',pins:['D','G','GND']},{type:'dc',value:10,pins:['G','GND']}]),on=temperature=>{const r=simulate(p,{...app,mode:'dc',temperature}).readings[id(p,'M1')];return r.voltage/r.current;};
 const growth=on(125)/on(27);assert.ok(growth>1.3&&growth<1.7,`Rds crece ${growth}`);
 for(const [value,slope]of [[3.3,-1.7],[5.1,.1],[12,7],[15,10]]){const z=P([{type:'current',value:.01,pins:['GND','A']},{type:'zener',ref:'D1',value,pins:['GND','A']}]),v=temperature=>-simulate(z,{...app,mode:'dc',temperature}).readings[id(z,'D1')].voltage;assert.ok(Math.abs((v(77)-v(27))/50*1e3-slope)<.4,`${value} V: ${(v(77)-v(27))/50*1e3} mV/K`);}
});
test('una bobina con resistencia es una bobina en serie con ella',()=>{
 const parts=(more,extra=[])=>P([{type:'dc',ref:'V1',value:10,pins:['A','GND']},{type:'inductor',ref:'L1',value:.01,pins:extra.length?['A','M']:['A','GND'],...more},...extra]),apart=[{type:'resistor',value:5,pins:['M','GND']}];
 for(const integration of ['gear2','trapezoidal','euler'])for(const saturation of [0,1]){
  const run=p=>simulate(p,{...app,mode:'transient',duration:.006,steps:120,integration,accuracy:'fine'}),core=saturation?{coreSaturation:saturation}:{},one=run(parts({windingResistance:5,...core})),two=run(parts(core,apart)),a=rows(one).map(s=>Object.values(s.readings)[1].current),b=rows(two).map(s=>Object.values(s.readings)[1].current);
  for(let i=5;i<Math.min(a.length,b.length);i++)assert.ok(Math.abs(a[i]-b[i])<2e-3,`${integration} ${saturation} en ${i}: ${a[i]} y ${b[i]}`);
 }
 const p=parts({windingResistance:5});near(simulate(p,{...app,mode:'dc'}).readings[id(p,'L1')].current,2,1e-6);const exact=rows(simulate(p,{...app,mode:'transient',duration:.006,steps:300}));for(const s of exact.slice(5))assert.ok(Math.abs(s.readings[id(p,'L1')].current-2*(1-Math.exp(-s.time/.002)))<4e-4);
 const f=P([{type:'ac',ref:'V1',value:1,pins:['A','GND']},{type:'inductor',ref:'L1',value:.01,windingResistance:50,pins:['A','B']},{type:'resistor',value:50,pins:['B','GND']}]),out=availableOutputs(f).filter(o=>o.label==='V(B)'),t=runAnalysis(f,{type:'ac',source:id(f,'V1'),start:100,stop:1e5,points:5,outputs:out,simulation:app}).panels[0].traces[0];t.x.forEach((x,i)=>assert.ok(Math.abs(t.y[i]-20*Math.log10(50/Math.hypot(100,2*Math.PI*x*.01)))<1e-6));
 // It goes to SPICE as two parts and comes back as one.
 const text=netlist(p);assert.match(text,/L1 \S+ L1_X 0\.01[\s\S]*RL1_DCR L1_X \S+ 5/);const back=importNetlist('* x\nV1 a 0 10\nL1 a 0 10m Rser=5\n.end').project;assert.equal(back.components.find(c=>c.type==='inductor').windingResistance,5);
});
test('con más precisión, un tanque sin pérdidas conserva su frecuencia y su energía',()=>{
 const p=P([{type:'capacitor',ref:'C1',value:1e-6,ic:1,pins:['A','GND']},{type:'inductor',value:1e-3,pins:['A','GND']}]),w=1/Math.sqrt(1e-9),error=accuracy=>Math.max(...rows(simulate(p,{...app,mode:'transient',duration:20*2*Math.PI/w,steps:800,accuracy})).map(s=>Math.abs(s.readings[id(p,'C1')].voltage-Math.cos(w*s.time)))),[normal,fine,finest]=['normal','fine','finest'].map(error);
 assert.ok(fine<normal/8&&finest<fine/3&&finest<.006,`${normal} ${fine} ${finest}`);
});
test('las piezas genéricas tienen lo común en su tipo, y las comerciales lo suyo',()=>{
 for(const type of ['diode','schottky','zener','led','npn','pnp','nmos','pmos','capacitor','electrolytic','inductor','opamp','comparator']){const c={...byType[type],id:'x',ref:'X1',x:0,y:0,rotation:0},real=typicalPart(c);assert.notEqual(real,c,type);validateProject({version:1,id:'x',name:'x',components:[real],wires:[]});assert.equal(typicalPart(real),real,type);assert.equal(typicalPart({...c,part:'X'}).esr,c.esr);}
 assert.equal(typicalPart({type:'resistor',value:1}).value,1);const own={type:'electrolytic',value:1e-4,esr:.02};assert.equal(typicalPart(own),own);const c=typicalPart({type:'electrolytic',value:1e-4});assert.ok(c.esr>1&&c.esr<2);
 // A diode that keeps charge lets current back when it is turned off; an ideal one does not.
 const p=P([{type:'funcgen',waveform:1,value:10,frequency:1e5,pins:['A','GND']},{type:'diode',ref:'D1',pins:['A','B']},{type:'resistor',value:100,pins:['B','GND']}]),back=typical=>Math.min(...simulate(p,{...app,mode:'transient',duration:2e-5,steps:2000,typical}).series.map(s=>s.readings[id(p,'D1')].current));assert.ok(back(true)<-.02&&back(false)>-.001);
});
test('los cables sin medidas cuentan solo en el nivel que lo pide, y los medidos se pueden ignorar',()=>{
 const p=P([{type:'dc',ref:'V1',value:5,pins:['A','GND']},{type:'resistor',ref:'R1',value:1,pins:['A','GND']}]),drop=(project,cables)=>5-simulate(project,{...app,mode:'dc',cables}).readings[id(p,'R1')].voltage;
 assert.ok(Math.abs(drop(p,'drawn'))<1e-9);const all=drop(p,'all');assert.ok(all>.02&&all<.2,`${all}`);const real=validateProject({...p,wires:p.wires.map(w=>({...w,cable:{length:5,section:.5,kind:0,fast:0}}))});assert.ok(drop(real,'drawn')>.5);assert.ok(Math.abs(drop(real,'ideal'))<1e-9);assert.equal(drop(real,'all'),drop(real,'drawn'));
 // An analysis sees the same circuit.
 const out=availableOutputs(real).filter(o=>o.label==='V(R1)'),sweep=cables=>runAnalysis(real,{type:'dc',target:{component:id(p,'V1'),property:'value'},start:1,stop:5,points:2,outputs:out,simulation:{...app,cables}}).panels[0].traces[0].y[1];assert.ok(sweep('ideal')-sweep('drawn')>.5);
});
test('un asistente ve y cambia cómo se calcula',async()=>{
 const x=editor('component-diode');assert.equal((await x.run('simulation.settings')).fidelity,'standard');const s=await x.run('simulation.settings',{fidelity:'detailed',temperature:'60'});assert.deepEqual([s.fidelity,s.temperature,s.typical,s.heating,s.accuracy],['detailed',60,true,true,'fine']);assert.equal(x.state.project.simulation.accuracy,'fine');assert.equal((await x.run('simulation.settings',{heating:false})).fidelity,'custom');
 for(const [args,said]of [[{fidelity:'alta'},/ideal, standard, detailed, full/],[{accuracy:3},/accuracy debe ser/],[{typical:'no'},/true o false/],[{temperature:900},/entre -55 y 175/]])assert.match(await x.refuse('simulation.settings',args),said);
});
