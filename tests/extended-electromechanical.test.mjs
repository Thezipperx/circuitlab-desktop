import test from 'node:test';
import assert from 'node:assert/strict';
import {buildElectromechanical} from '../dist/electromechanical-devices.mjs';
import {descriptorCurrents} from '../dist/device-core.mjs';
import {modelDefaults} from '../dist/model-definitions.mjs';
import {makeComponent} from '../dist/catalog.mjs';
import {validateProperty,validateProject} from '../dist/project.mjs';
const near=(a,b,t=1e-9)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
const build=(type,v,extra={},context={})=>buildElectromechanical({...makeComponent(type,0,0),...extra},{v,dc:true,dt:.001,time:0,...context});
test('Relé separa bobina de contactos y aplica histéresis con memoria',()=>{
 let d=build('relay',[12,0,5,0,0]);assert.equal(d.meta.closed,true);const i=descriptorCurrents(d,[12,0,5,0,0]);near(i[0],.03);near(i[2]+i[3]+i[4],0);assert.ok(i[4]<-90);assert.ok(Math.abs(i[3])<1e-8);
 d=build('relay',[5,0,5,0,0],{},{prior:{closed:true}});assert.equal(d.meta.closed,true);d=build('relay',[3,0,5,0,0],{},{prior:{closed:true}});assert.equal(d.meta.closed,false);d=build('relay',[5,0,5,0,0]);assert.equal(d.meta.closed,false);
 const prior=Object.freeze({closed:false,coilCurrent:0});d=build('relay',[12,0,0,0,0],{},{dc:false,dt:.001,prior});assert.equal(d.meta.closed,false);near(d.next.coilCurrent,12/900);assert.deepEqual(prior,{closed:false,coilCurrent:0});
});
test('Transformador en DC no induce salida, matrices recíprocas conservan KCL',()=>{
 const dc=build('transformer',[12,0,0,0]);near(dc.meta.secondaryCurrent,0);near(dc.meta.primaryCurrent,12);
 const v=[5,0,.5,0],d=build('transformer',v,{windingResistance:.1},{dc:false,dt:1e-4});const i=descriptorCurrents(d,v);near(i[0],d.meta.primaryCurrent);near(i[2],d.meta.secondaryCurrent);near(i.reduce((a,b)=>a+b,0),0);assert.ok(v.reduce((s,x,k)=>s+x*i[k],0)>=0);
 const restored=build('transformer',[0,0,0,0],{},{dc:false,dt:.001,prior:{primaryCurrent:.1,secondaryCurrent:.01}});assert.ok(restored.next.primaryCurrent>0);assert.ok(restored.next.secondaryCurrent>0);
});
test('Motor DC alcanza equilibrio de par y FEM; carga reduce RPM y sube consumo',()=>{
 const free=build('motor',[12,0]),loaded=build('motor',[12,0],{loadTorque:.02});assert.ok(free.meta.rpm>300&&free.meta.rpm<3000);assert.ok(loaded.meta.rpm<free.meta.rpm);const ifree=descriptorCurrents(free,[12,0])[0],iload=descriptorCurrents(loaded,[12,0])[0];assert.ok(iload>ifree);near(12,6*ifree+free.meta.backEmf);near(.0001*free.meta.rpm*2*Math.PI/60,free.meta.torque);
 const start=build('motor',[12,0],{},{dc:false});assert.ok(start.meta.rpm<free.meta.rpm);assert.ok(start.next.current>ifree);
});
test('Servo captura pulsos completos y preserva velocidad de movimiento',()=>{
 const c={...makeComponent('servo',0,0),responseTime:.1},context={dc:false,dt:.001};const update=(v,time,prior={})=>buildElectromechanical(c,{...context,v,time,prior});let d=update([5,0,0],0);d=update([5,0,5],.01,d.next);d=update([5,0,0],.012,d.next);near(d.meta.target,180,1e-7);assert.ok(d.meta.angle>90&&d.meta.angle<180);assert.equal(d.meta.moving,true);const highAgain=update([5,0,5],.03,d.next);d=update([5,0,0],.031,highAgain.next);near(d.meta.target,0,1e-7);assert.ok(d.meta.angle>0);const noPower=update([0,0,0],.04,d.next);assert.equal(noPower.meta.powered,false);near(noPower.meta.angle,d.meta.angle);near(descriptorCurrents(noPower,[0,0,0])[0],0);
});
test('Ohmímetro informa resistencia y rechaza redes alimentadas o abiertas',()=>{
 const d=build('ohmmeter',[1,0]);near(d.meta.resistance,1000);near(descriptorCurrents(d,[1,0])[0],-.001,1e-8);assert.equal(build('ohmmeter',[1,0],{},{poweredCircuit:true}).meta.resistance,null);assert.equal(build('ohmmeter',[1e9,0]).meta.valid,false);
});
test('Altavoz tiene impedancia inductiva, buzzer exige polaridad y conector continuidad',()=>{
 const speaker=build('speaker',[1,0],{},{dc:false,dt:.0001});near(descriptorCurrents(speaker,[1,0])[0],.1);assert.equal(speaker.meta.active,true);assert.equal(build('buzzer',[-5,0]).meta.active,false);assert.equal(build('buzzer',[5,0]).meta.active,true);near(descriptorCurrents(build('connector',[.01,0]),[.01,0])[0],1);
 const v=[1,0,1,0,1,0],dip=build('dip',v,{value:5});assert.deepEqual(dip.meta.bits,[true,false,true]);const i=descriptorCurrents(dip,v);near(i[0],20);assert.ok(Math.abs(i[2])<1e-8);near(i[4],20);near(i.reduce((a,b)=>a+b,0),0);
});
test('Cristal es un resonador pasivo con memoria, no un generador',()=>{
 const zero=build('crystal',[0,0],{},{dc:false});assert.equal(zero.meta.excited,false);assert.deepEqual(descriptorCurrents(zero,[0,0]),[0,0]);const c=build('crystal',[1,0],{value:1000,motionalCapacitance:1e-6,parallelCapacitance:1e-9},{dc:false});assert.ok(c.next.current>0);assert.ok(c.next.capacitorVoltage>0);assert.equal(c.meta.resonance,1000);assert.ok(descriptorCurrents(c,[1,0])[0]>0);
});
test('Importación conserva parámetros calibrados y valida rangos y pares dependientes',()=>{
 const c={...makeComponent('servo',0,0),responseTime:.25,minimumPulse:.0005,maximumPulse:.0025};const p=validateProject({version:1,id:'new-model',name:'Servo',components:[c],wires:[]});near(p.components[0].responseTime,.25);near(p.components[0].minimumPulse,.0005);assert.throws(()=>validateProperty(c,'maximumPulse',.0004));assert.throws(()=>validateProperty(makeComponent('relay',0,0),'dropout',.9));assert.throws(()=>validateProperty(makeComponent('motor',0,0),'inertia',0));assert.throws(()=>validateProperty(makeComponent('dip',0,0),'value',1.5));assert.equal(Object.keys(modelDefaults('motor')).length,6);
});
