// Every MOSFET sold on its own has a diode from its source to its drain. Without it a half bridge with a coil went to
// thousands of millions of volts in the ideal level, and to −9 V in the others.
import test from 'node:test';import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';import {buildProject} from '../dist/circuit-builder.mjs';import {validateProject} from '../dist/project.mjs';
import {netlist,spiceNodes} from '../dist/spice-export.mjs';import {importNetlist} from '../dist/spice-import.mjs';import {acAnalysis,noiseAnalysis} from '../dist/analysis.mjs';
import {typicalPart} from '../dist/fidelity.mjs';import {applyPart} from '../dist/parts.mjs';import {makeComponent} from '../dist/catalog.mjs';import {ngspice} from './ngspice.mjs';
const build=parts=>{const r=buildProject({name:'x',parts});return validateProject(r.project||r);};
const run=(p,o={})=>simulate(p,{mode:'dc',semiconductors:'physical',timestep:'adaptive',temperature:27,faults:false,...o});
const node=(p,r,name,q=r.series.at(-1))=>q.nodes[spiceNodes(p).indexOf(name)];
const near=(got,want,off,what='')=>assert.ok(Math.abs(got-want)<=off,`${what}: ${got} en lugar de ${want}`);
const reversed=(type,more={})=>{const s=type==='pmos'?-1:1;return build([{ref:'V1',type:'dc',value:5*s,pins:['A','GND']},{ref:'R1',type:'resistor',value:10,pins:['A','B']},{ref:'Q1',type,...more,pins:{D:'GND',G:'GND',S:'B'}}]);};
const bridge=(more={})=>build([{ref:'V1',type:'dc',value:24,pins:['VP','GND']},{ref:'VH',type:'pulse',value:12,frequency:20000,duty:.4,pins:['GX','SW']},{ref:'RG',type:'resistor',value:10,pins:['GX','GH']},
 {ref:'Q1',type:'nmos',...more,pins:{G:'GH',D:'VP',S:'SW'}},{ref:'Q2',type:'nmos',...more,pins:{G:'GND',D:'SW',S:'GND'}},{ref:'L1',type:'inductor',value:1e-4,pins:['SW','O']},{ref:'R1',type:'resistor',value:5,pins:['O','GND']}]);

test('a MOSFET that is upside down conducts through its body diode, in both channels and both levels',()=>{
 for(const type of ['nmos','pmos']){
  const s=type==='pmos'?-1:1,p=reversed(type);
  // I = 1e-14·exp(V/Vt), with the 10 Ω: 0.8117 V.
  near(s*node(p,run(p),'B'),.8117,2e-4,type);near(s*node(p,run(p,{semiconductors:'ideal'}),'B'),.7+4.3/10.1*.1,1e-6,type+' ideal');
  assert.ok(s*node(p,run(p,{temperature:100}),'B')<.73);
 }
});
test('without a body diode, a MOSFET blocks both ways as before',()=>{
 for(const semiconductors of ['ideal','physical']){const p=reversed('nmos',{bodyDiode:1});assert.equal(p.components.find(c=>c.type==='nmos').bodyDiode,1);assert.ok(node(p,run(p,{semiconductors}),'B')>(semiconductors==='ideal'?4.99:3));}
});
test('the switch node of a half bridge stays one diode below ground while the coil lets go',()=>{
 for(const [semiconductors,low]of [['ideal',-1.1],['physical',-.95]]){
  const p=bridge(),r=run(p,{mode:'transient',duration:5e-4,steps:2000,semiconductors}),sw=r.series.filter(q=>!q.synthetic).map(q=>node(p,r,'SW',q));
  assert.ok(Math.min(...sw)>low&&Math.min(...sw)<-.7,semiconductors+': '+Math.min(...sw));assert.ok(Math.max(...sw)<24.01);
 }
});
test('the power of the body diode heats the MOSFET, and its current closes',()=>{
 const p=reversed('nmos'),r=run(p),q=r.readings[p.components.find(c=>c.ref==='Q1').id];near(q.power,.8117*.41883,1e-3,'potencia');near(q.terminalCurrents[0]+q.terminalCurrents[2],0,1e-12);
});
test('what a commercial MOSFET keeps in its body diode comes out when the other one turns on',()=>{
 const peak=transit=>{const p=bridge({transconductance:14,bodyTransit:transit}),r=run(p,{mode:'transient',duration:3e-4,steps:3000}),id=p.components.find(c=>c.ref==='V1').id;return Math.max(...r.series.filter(q=>!q.synthetic&&q.time>2e-4).map(q=>Math.abs(q.readings[id].current)));};
 assert.ok(peak(1e-7)>3*peak(0),`${peak(1e-7)} contra ${peak(0)}`);
 assert.equal(applyPart(makeComponent('nmos',0,0,[]),'IRF540N').bodyTransit,3.2e-8);assert.equal(applyPart(applyPart(makeComponent('nmos',0,0,[]),'IRF540N'),'2N7000').bodyTransit,undefined);
 assert.equal(typicalPart(makeComponent('nmos',0,0,[])).bodyTransit,5e-9);
});
test('a netlist brings the body diode as it says, and leaves it out where the body is on another net',()=>{
 const read=(model,line='M1 0 0 B B MX')=>importNetlist(`t\nV1 A 0 5\nR1 A B 10\n${line}\n.model MX ${model}\n.op\n.end`),mos=r=>r.project.components.find(c=>c.type==='nmos');
 assert.equal(mos(read('NMOS(VTO=2 KP=1)')).bodyDiode,undefined);assert.equal(mos(read('NMOS(VTO=2 KP=1 IS=1e-10)')).bodySaturation,1e-10);
 assert.equal(mos(read('NMOS(VTO=2 KP=1)','M1 0 0 B 0 MX')).bodyDiode,1);assert.equal(mos(read('NMOS(VTO=2 KP=1 IS=0)')).bodyDiode,1);
 const power=read('VDMOS(Vto=3 Kp=14 Is=88p Rb=6m tt=7n n=1.1)','M1 0 0 B MX'),c=mos(power);assert.deepEqual([c.bodySaturation,c.bodyIdeality,c.bodyResistance,c.bodyTransit],[8.8e-11,1.1,.006,7e-9]);assert.ok(!power.notes.some(n=>/ IS/.test(n)));
});
test('the body diode is in the frequency response, with its charge, and its current is not in the channel for the noise',()=>{
 const p=reversed('nmos',{bodyTransit:1e-6}),source=p.components.find(c=>c.ref==='V1').id,output={kind:'node',component:p.components.find(c=>c.ref==='Q1').id,terminal:2,label:'V(B)',unit:'V'},simulation={semiconductors:'physical',temperature:27};
 // Its resistance is Vt/I = 0.0618 Ω against the 10 Ω, and its charge is worth transit·g: 1 µs over 0.0618 Ω, some 16 µF.
 const out=acAnalysis(p,{source,start:10,stop:1e6,points:60,outputs:[output],simulation}),{x,y}=out.panels[0].traces[0],g=.41883/.025865,at=f=>{const w=2*Math.PI*f,re=1/g,b=w*1e-6,d=1+b*b,zr=re/d+.001,zi=-re*b/d;return 20*Math.log10(Math.hypot(zr,zi)/Math.hypot(10+zr,zi));};
 for(const i of [0,40,59])near(y[i],at(x[i]),.05,x[i]+' Hz');
 const noise=noiseAnalysis(p,{source,start:1e3,stop:1e4,points:5,output,simulation}),density=noise.panels[0].traces[0].y[0],r=1/(g+.1),shot=2*1.602e-19*.41883,thermal=4*1.380649e-23*300.15/10;
 near(density/(Math.sqrt(shot+thermal)*r),1,.03,'ruido');assert.ok(noise.metrics.some(m=>/Q1 diodo de cuerpo/.test(m.label)));
});
test('ngspice sees the same body diode in the exported netlist, at any temperature',{skip:!ngspice&&'ngspice no está instalado'},async()=>{
 const cases={};for(const T of [27,-20,100])for(const [name,p]of [['nmos',reversed('nmos')],['pmos',reversed('pmos')],['datos',reversed('nmos',{bodySaturation:1e-9,bodyIdeality:1.3,bodyResistance:.05})],['sin',reversed('nmos',{bodyDiode:1})]])cases[name+' '+T]={p,T,mode:'dc'};
 for(const T of [27,100])for(const part of [undefined,'IRFZ44N'])cases[`puente ${part} ${T}`]={p:bridge(part?{part}:{}),T,mode:'transient'};
 const text=({p,T,mode})=>netlist({...p,simulation:{mode,duration:3e-4,steps:3000,initialConditions:'op',temperature:T}}),refs=await ngspice(Object.fromEntries(Object.entries(cases).map(([k,v])=>[k,text(v)])));
 for(const [k,{p,T,mode}]of Object.entries(cases)){
  const r=run(p,{mode,duration:3e-4,steps:1500,temperature:T,accuracy:'fine',initialConditions:'op'});
  if(mode==='dc'){near(node(p,r,'B'),refs[k].value('B'),k.startsWith('sin')?.02:5e-3,k);continue;}
  const list=r.series.filter(q=>!q.synthetic),rms=Math.sqrt(list.reduce((s,q)=>s+(node(p,r,'O',q)-refs[k].value('O',q.time))**2,0)/list.length);assert.ok(rms<.03,k+': '+rms);
  // Between two steps of less than a nanosecond, version 42 leaves a point of −18 V that later ones do not have.
  const {time,sw}=refs[k].vectors,low=Math.min(...(refs[k].vectors['v(sw)']??sw).filter((_,i)=>time[i+1]-time[i-1]>1e-9));near(Math.min(...list.map(q=>node(p,r,'SW',q))),low,.03,k);
 }
});
