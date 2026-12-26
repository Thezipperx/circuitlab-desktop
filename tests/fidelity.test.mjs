// Levels of fidelity: what each one turns on, and that each effect is what physics says.
import test from 'node:test';
import assert from 'node:assert/strict';
import {editor} from './assistant-fixture.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {simulate} from '../dist/engine.mjs';
import {runAnalysis,availableOutputs,planAnalysis} from '../dist/analysis.mjs';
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
test('un zener conduce a su tensión, también uno de cientos de volts',()=>{
 // The saturation current of a junction of more than some 33 V is smaller than any number of the computer.
 for(const value of [5.1,30,36,47,100,400])for(const temperature of [-40,27,127]){
  const p=P([{type:'dc',ref:'V1',value:value*1.5,pins:['A','GND']},{type:'resistor',value:value*50,pins:['A','B']},{type:'zener',ref:'D1',value,pins:['GND','B']}]),wanted=value+(value-5)*1e-3*(temperature-27);near(-simulate(p,{...app,mode:'dc',temperature}).readings[id(p,'D1')].voltage,wanted,.004,`${value} V a ${temperature} °C:`);
  const slow=simulate({...p,components:p.components.map(c=>c.ref==='D1'?{...c,transitTime:2e-8,junctionCapacitance:1e-10}:c)},{...app,mode:'transient',duration:1e-3,steps:20,temperature});near(-slow.readings[id(p,'D1')].voltage,wanted,.004,'en el tiempo');
 }
 // As the LED of a lamp made of many in a row.
 const lamp=P([{type:'current',value:.01,pins:['GND','A']},{type:'led',ref:'D1',value:48,pins:['A','GND']}]);near(simulate(lamp,{...app,mode:'dc'}).readings[id(lamp,'D1')].voltage,48,1e-4);
});
test('un zener con datos propios de su unión los usa al conducir hacia adelante',()=>{
 const of=more=>{const p=P([{type:'current',value:.01,pins:['GND','A']},{type:'zener',ref:'D1',value:40,pins:['A','GND'],...more}]);return simulate(p,{...app,mode:'dc'}).readings[id(p,'D1')].voltage;};near(of({}),.7,1e-4);near(of({saturationCurrent:3.9e-7,ideality:1.05,seriesResistance:.1}),1.05*.0258649*Math.log(.01/3.9e-7+1)+.001,1e-4);
});
/** An assistant with a circuit made of words, at a level. */
const at=async(parts,settings)=>{const x=editor(null);await x.run('project.build',{parts});if(settings)await x.run('simulation.settings',settings);return x;},curve=(r,k=0)=>r.panels[0].traces[k].y;
test('cada terminal se mide en su lugar cuando todos los cables cuentan (issue 49)',async()=>{
 const x=await at([{ref:'V1',type:'dc',value:.4,pins:['A','GND']},{ref:'R1',type:'resistor',value:1,pins:['A','GND']}],{fidelity:'full'}),op=await x.run('simulation.analyze',{type:'op'}),rest=Object.fromEntries(op.nets.map(n=>[n.label,n.voltage])),names=['V(A)','V(R1.1)','V(R1.2)','V(R1)'];near(rest['V(R1.1)'],.393785,1e-5);
 const dc=await x.run('simulation.analyze',{type:'dc',target:'V1.value',start:.2,stop:.4,points:2,signals:names}),end=k=>curve(dc,k).at(-1);for(const k of [0,1,2])near(end(k),rest[names[k]],1e-6,names[k]);near(end(3),rest['V(R1.1)']-rest['V(R1.2)'],1e-5);
 // The same in the other analyses, in a capture, and between two terminals.
 near(curve(await x.run('simulation.analyze',{type:'parameter',target:'V1.value',values:[.4],analysis:{type:'dc'},signals:['V(R1.1)']}))[0],rest['V(R1.1)'],1e-6);const ac=await x.run('simulation.analyze',{type:'ac',source:'V1',start:10,stop:20,points:2,signals:['V(A)','V(R1.1)']});near(10**((curve(ac,1)[0]-curve(ac,0)[0])/20),rest['V(R1.1)']/rest['V(A)'],1e-5);
 for(const mode of ['dc','transient']){const r=await x.run('simulation.run',{mode,duration:.001,steps:20,signals:['V(A)','V(R1.1)','V(R1.2)','V(R1.1,R1.2)']}),v=r.signals.map(s=>s.value??s.final);near(v[0],rest['V(A)'],1e-5,mode);near(v[1],rest['V(R1.1)'],1e-5,mode);near(v[2],rest['V(R1.2)'],1e-4,mode);near(v[3],v[1]-v[2],1e-4,mode);}
 const seen=await x.run('simulation.analyze',{type:'thevenin',positive:'R1.1',exclude:'R1'});near(seen.voltage,.4,1e-4);assert.ok(seen.resistance>.001&&seen.resistance<.02,`${seen.resistance}`);
 // With ideal wires a terminal that is grounded is at zero, and nothing else changes.
 await x.run('simulation.settings',{fidelity:'standard'});const plain=await x.run('simulation.analyze',{type:'dc',target:'V1.value',start:.2,stop:.4,points:2,signals:names});assert.deepEqual([0,1,2,3].map(k=>curve(plain,k).at(-1)),[.4,.4,0,.4]);
 const {project}=x.state;assert.deepEqual(availableOutputs(project,{cables:'all'}).filter(o=>o.kind==='node').map(o=>o.label),['V(A)','V(V1.2)','V(R1.1)','V(R1.2)']);const [a]=availableOutputs(project);assert.equal(project.components.find(c=>c.id===a.component).type,'netlabel','una red con etiqueta se mide en ella');
});
test('en un barrido, los defectos comunes van con cada valor (issue 50)',async()=>{
 const x=await at([{ref:'V1',type:'dc',value:.1,pins:['A','GND']},{ref:'L1',type:'inductor',value:.001,pins:['A','GND']}],{fidelity:'detailed'}),ask={target:'L1.value',signals:['I(L1)']};curve(await x.run('simulation.analyze',{type:'parameter',...ask,values:[.001,.002,.003],analysis:{type:'dc'}})).forEach((i,k)=>near(i,.1/(k+1),1e-5));
 curve(await x.run('simulation.analyze',{type:'dc',...ask,start:.001,stop:.003,points:3})).forEach((i,k)=>near(i,.1/(k+1),1e-5));const [row]=(await x.run('simulation.analyze',{type:'sensitivity',signals:['I(L1)']})).table.rows;assert.equal(row[3],'-1.000','diez por ciento más de bobina, diez por ciento menos de corriente');
 // Each value gives what a circuit with it gives, in frequency too and in pieces.
 const y=await at([{ref:'V1',type:'dc',value:1,pins:['A','GND']},{ref:'R1',type:'resistor',value:10,pins:['A','B']},{ref:'C1',type:'electrolytic',value:1e-4,pins:['B','GND']}],{fidelity:'detailed'}),{project:p}=y.state,outputs=availableOutputs(p).filter(o=>o.label==='V(B)'),analysis={type:'ac',source:id(p,'V1'),start:1,stop:1e5,points:11},simulation={semiconductors:'physical',typical:true},request={type:'parameter',target:{component:id(p,'C1'),property:'value'},values:[1e-5,1e-3],analysis,outputs,simulation},whole=runAnalysis(p,request);
 [1e-5,1e-3].forEach((value,k)=>assert.deepEqual(curve(whole,k),curve(runAnalysis({...p,components:p.components.map(c=>c.ref==='C1'?{...c,value}:c)},{...analysis,outputs,simulation}))));const plan=planAnalysis(p,request);assert.deepEqual(plan.finish([plan.run(0),plan.run(1)]).panels,whole.panels);
});
test('la respuesta de un diodo caliente es la de uno a esa temperatura, con la carga detrás de su resistencia (issue 51)',async()=>{
 const parts=[{type:'current',ref:'I1',value:.5,pins:['GND','A']},{type:'diode',ref:'D1',value:.8,pins:['A','GND']}],ask={type:'ac',start:1e3,stop:1e9,points:13,source:'I1',signals:['V(A)']},hot=await (await at(parts,{fidelity:'detailed',temperature:27})).run('simulation.analyze',ask),same=await (await at(parts,{fidelity:'detailed',heating:false,temperature:100.3371020118301})).run('simulation.analyze',ask);
 curve(hot).forEach((v,k)=>near(v,curve(same)[k],1e-4,`${hot.panels[0].x[k]} Hz`));near(10**(curve(hot).at(-1)/20),.5,.01,'a frecuencias altas queda su resistencia');
 // What it says at a frequency is what the time domain does with a small wave.
 const p=P([{type:'isource',ref:'I1',value:1e-3,offset:.05,waveform:0,frequency:2e5,pins:['GND','A']},{type:'diode',ref:'D1',value:.7,pins:['A','GND']}]);p.components.find(c=>c.ref==='D1').transitTime=1e-6;const r=simulate(p,{...app,mode:'transient',duration:4e-5,steps:2000,initialConditions:'op',accuracy:'fine'}),half=rows(r).filter(s=>s.time>=2e-5).map(s=>s.readings[id(p,'D1')].voltage),out=availableOutputs(p).filter(o=>o.label==='V(A)'),z=curve(runAnalysis(p,{type:'ac',source:id(p,'I1'),start:2e5,stop:2.1e5,points:2,outputs:out,simulation:{semiconductors:'physical'}}))[0];near((Math.max(...half)-Math.min(...half))/2/1e-3,10**(z/20),.01);
});
test('el ruido de cada pieza es el de su temperatura y el de la resistencia que tiene ahí (issue 52)',async()=>{
 const k=1.380649e-23,noise=async(parts,settings,signal='V(A)')=>curve(await (await at(parts,settings)).run('simulation.analyze',{type:'noise',source:'I1',start:1000,stop:2000,points:2,signals:[signal]}))[0],I={type:'current',ref:'I1',value:.001,pins:['A','GND']},R=more=>({type:'resistor',ref:'R1',pins:['A','GND'],...more});
 const warm=await noise([I,R({value:1000,temperatureCoefficient:10000})],{temperature:127});near(warm,await noise([I,R({value:2000})],{temperature:127}),1e-6);near(warm,Math.sqrt(4*k*400.15*2000),1e-5);
 // A thermistor is at the temperature that it measures, whatever that of the rest.
 near(await noise([I,{type:'thermistor',value:1e4,temperature:25,pins:['A','GND']}],{temperature:100}),Math.sqrt(4*k*298.15*1e4),1e-5);
 // A conducting diode: the noise of its junction is behind its resistance, that has its own.
 const J={...I,value:.5,pins:['GND','A']},D={type:'diode',value:.8,ratings:{maxCurrent:5,maxPower:5},pins:['A','GND']},nvt=1.8*8.617333262e-5*300.15,g=.5/nvt;near(await noise([J,D]),Math.sqrt(2*1.602176634e-19*.5/g**2+4*k*300.15*.5),1e-3);
});
