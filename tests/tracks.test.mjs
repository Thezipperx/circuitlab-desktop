// A wire may be a track of a printed board: its width in mils, the thickness of its copper and how far the ground plane is.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cableModel,validateCable,defaultTrack,trackLimit,cableLabel,TRACK,MIL} from '../dist/cables.mjs';
import {editCable,cableFields,readSmall} from '../dist/cable-ui.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {validateProject} from '../dist/project.mjs';
import {simulate} from '../dist/engine.mjs';
import {editor} from './assistant-fixture.mjs';

const near=(a,b,part,what)=>assert.ok(Math.abs(a-b)<=part*Math.abs(b),`${what||''} ${a} en vez de ${b}`),track=more=>validateCable({...defaultTrack,...more});

test('una pista resiste lo que su cobre, y lleva lo que dice la norma',()=>{
 // 10 mils of 1 oz: about 20 mΩ for each centimetre, and just over 1 A.
 near(cableModel(track({length:.01})).resistance,.0197,.01);near(trackLimit(10*MIL*.035),1.2,.05);near(trackLimit(100*MIL*.035),6.3,.05);
 assert.equal(track({width:.5,thickness:.07}).section,.035);assert.ok(cableModel(track({width:1})).limit>cableModel(track({})).limit*2);
});
test('sobre un plano de masa es una línea con la impedancia que dan las tablas',()=>{
 const Z=(width,height)=>{const m=cableModel(track({width,height}));return Math.sqrt(m.inductance/m.capacitance);};
 // FR-4: 50 Ω with a track almost twice as wide as the board is thick, and 100 Ω with a narrow one.
 near(Z(3,1.6),50,.03);near(Z(.7,1.6),100,.03);const m=cableModel(track({width:3,height:1.6,length:1}));near(1/Math.sqrt(m.inductance*m.capacitance),299792458/Math.sqrt(3.33),.02,'velocidad');
 const alone=cableModel(track({length:.01})).inductance;assert.ok(alone>6e-9&&alone<1.2e-8,`${alone}`);
});
test('las medidas se escriben en mils, milímetros, micrones u onzas',()=>{
 for(const [text,unit,mm]of [['10 mil','mm',.254],['10','mil',.254],['0,25 mm','mil',.25],['35 µm','mm',.035],['35um','mm',.035],['1 oz','mm',.0348],['0.1 in','mm',2.54]])near(readSmall(text,unit),mm,1e-9,text);assert.throws(()=>readSmall('ancho'),/10 mil/);
 const to=(c,field,value)=>editCable(c,field,value);let c=to(undefined,'mode','2');assert.deepEqual(c,defaultTrack);c=to(c,'width','20');assert.equal(c.width,.508);c=to(c,'width','0.3 mm');assert.equal(c.width,.3);c=to(c,'thickness','2 oz');near(c.section,.3*.0696,1e-9);c=to(c,'height','0.2 mm');assert.equal(c.height,.2);
 assert.deepEqual(to(c,'mode','2'),c);const loose=to(c,'mode','1');assert.deepEqual([loose.kind,loose.length,loose.width],[0,1,undefined]);assert.equal(to(c,'mode','0'),null);
 for(const [field,value,said]of [['width','0',/ancho/],['thickness','9 mm',/grosor/],['height','-1',/10 mil/],['length','20 m',/pista va/]])assert.throws(()=>to(c,field,value),said);
 const html=cableFields({cable:track({})});for(const text of ['Pista de placa','value="10 mil"','0.035 mm','plano de masa','hasta 1.2 A'])assert.ok(html.includes(text),text);assert.match(cableLabel({cable:track({}),points:[{x:0,y:0},{x:100,y:0}]}).text,/^25 mm · pista 10 mil$/);
});
test('una pista fina y larga pierde tensión en el circuito, y se guarda con él',async()=>{
 const {project}=buildProject({parts:[{type:'dc',value:5,pins:['A','GND']},{type:'resistor',ref:'R1',value:5,pins:['A','GND']}]}),p=validateProject({...project,wires:project.wires.map((w,i)=>i?w:{...w,cable:track({length:.1})})}),v=simulate(p,{mode:'dc'}).readings[p.components.find(c=>c.ref==='R1').id].voltage;assert.ok(v<4.85&&v>4.7,`${v}`);
 assert.deepEqual(validateProject(JSON.parse(JSON.stringify(p))).wires[0].cable,p.wires[0].cable);assert.equal(p.wires[0].cable.kind,TRACK);
 const x=editor('divider'),r=await x.run('schematic.cable',{length:'30 mm',width:'12 mil',thickness:'1 oz'});near(r.cable.width,.3048,1e-9);assert.equal(r.cable.kind,TRACK);assert.ok(r.resistance>.04&&r.resistance<.06);assert.match(await x.refuse('schematic.cable',{width:'10 mil',section:1}),/Una pista tiene width/);
});
