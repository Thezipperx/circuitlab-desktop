import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {buildIndustrial,industrialCatalog,industrialPins} from '../dist/industrial-devices.mjs';
import {buildElectromechanical} from '../dist/electromechanical-devices.mjs';
import {descriptorCurrents} from '../dist/device-core.mjs';
import {loadExample} from '../dist/examples.mjs';
import {industrialStarterExample} from '../dist/industrial-examples.mjs';
import {simulate,checkCircuit} from '../dist/engine.mjs';
import {validateProject,validateProperty} from '../dist/project.mjs';
import {deviceDetails,deviceVisual} from '../dist/device-ui.mjs';
import {symbol} from '../dist/symbols.mjs';
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
const target=(p,type)=>p.components.find(c=>c.type===type);
const run=(p,extra={})=>simulate(p,{...p.simulation,faults:false,...extra});
const build=(type,v,extra={},context={})=>buildIndustrial({...makeComponent(type,0,0),...extra},{v,dc:true,dt:.001,time:.001,...context});

test('Motor DC: una carga resistente no crea marcha atrás; respeta reversa y bloqueo',()=>{
 for(const dc of [true,false]){const c={...makeComponent('motor',0,0),loadTorque:.2},context={dc,dt:.001,time:.001};const off=buildElectromechanical(c,{...context,v:[0,0]});near(off.meta.rpm,0);near(off.next.current,0);assert.equal(off.meta.mechanicalPower,0);
  const blocked=buildElectromechanical(c,{...context,v:[12,0]});near(blocked.meta.rpm,0);assert.equal(blocked.meta.stalled,true);assert.ok(blocked.next.current>0);
 }
 const c={...makeComponent('motor',0,0),loadTorque:.02},context={dc:true,dt:.001,time:0},a=buildElectromechanical(c,{...context,v:[12,0]}),b=buildElectromechanical(c,{...context,v:[-12,0]});near(a.meta.rpm,-b.meta.rpm);near(a.next.current,-b.next.current);assert.ok(a.meta.rpm>0&&b.meta.rpm<0);
});

test('Motores AC: necesitan alterna, parten en transitorio y respetan velocidad síncrona y secuencia',()=>{
 for(const type of ['motorac','motor3ac']){const p=loadExample('component-'+type),c=target(p,type),r=run(p),dc=run(p,{mode:'dc'});assert.ok(r.readings[c.id].meta.rpm>1000);assert.ok(r.readings[c.id].meta.rpm<1500);assert.equal(dc.readings[c.id].meta.rpm,0);assert.equal(dc.readings[c.id].meta.alternating,false);assert.ok(r.series.filter(row=>!row.synthetic).every(row=>Math.abs(row.readings[c.id].meta.rpm)<=1500+1e-8));
  const v=type==='motorac'?[230,0]:[230,0,-230];let prior={};for(let i=1;i<=100;i++)prior=build(type,v,{}, {dc:false,dt:.001,time:i*.001,prior}).next;near(prior.omega,0);
 }
 const p=loadExample('component-motor3ac'),c=target(p,'motor3ac'),sources=p.components.filter(c=>c.type==='ac');[sources[1].phase,sources[2].phase]=[sources[2].phase,sources[1].phase];const reversed=run(p);assert.ok(reversed.readings[c.id].meta.rpm<-1000);assert.equal(reversed.readings[c.id].meta.phaseSequence,'U → W → V');
});

test('Solenoide: extiende con corriente y vuelve por resorte al cortar la bobina',()=>{
 const p=loadExample('component-solenoid'),c=target(p,'solenoid'),on=run(p,{duration:.2,steps:400});assert.ok(on.readings[c.id].meta.position>.025);assert.ok(on.readings[c.id].meta.force>20);
 target(p,'pulse').value=0;const off=run(p,{duration:.3,steps:600,initialState:structuredClone(on.state)});assert.ok(off.readings[c.id].meta.position<.0001);assert.ok(Math.abs(off.readings[c.id].current)<1e-8);assert.equal(off.readings[c.id].meta.atLimit,false);
});

test('Actuador: se detiene en el tope, sube su consumo y vuelve con polaridad inversa',()=>{
 const p=loadExample('component-actuator'),c=target(p,'actuator'),on=run(p);near(on.readings[c.id].meta.position,.1);assert.equal(on.readings[c.id].meta.blocked,true);near(on.readings[c.id].meta.velocity,0);assert.ok(on.readings[c.id].current>1.9);
 target(p,'dc').value=-12;const reverse=run(p,{duration:.2,steps:400,initialState:structuredClone(on.state)});assert.ok(reverse.readings[c.id].meta.position<.09);assert.ok(reverse.readings[c.id].meta.velocity<0);assert.ok(reverse.readings[c.id].current<0);
 const overloaded=build('actuator',[12,0],{loadForce:1000},{dc:false});near(overloaded.next.position,0);near(overloaded.next.velocity,0);assert.equal(overloaded.meta.blocked,true);
});

test('Contactor: bobina y cinco circuitos de contacto conservan aislamiento y NC/NO',()=>{
 const v=[24,0,24,0,24,0,24,0,24,0,24,0],d=build('contactor',v),currents=descriptorCurrents(d,v);assert.equal(d.meta.closed,true);near(currents[0],.12);for(const i of [0,2,4,6,8,10])near(currents[i]+currents[i+1],0);assert.ok(Math.abs(currents[11])<1e-8);
 const off=build('contactor',v.map((x,i)=>i===0?0:x));assert.equal(off.meta.closed,false);assert.ok(descriptorCurrents(off,v)[11]<-100);
 const hold=build('contactor',[10,0,...Array(10).fill(0)],{}, {prior:{closed:true}});assert.equal(hold.meta.closed,true);assert.equal(build('contactor',[10,0,...Array(10).fill(0)]).meta.closed,false);
});

test('Ohmímetro: una bobina de contactor alimentada no energiza sus contactos aislados',()=>{
 const p=loadExample('component-contactor'),supply=p.components.filter(c=>c.type==='dc')[1],rotation=supply.rotation,meter=makeComponent('ohmmeter',supply.x,supply.y,p.components);Object.assign(supply,meter,{rotation});
 const r=run(p,{mode:'dc'});assert.equal(r.readings[supply.id].meta.valid,true);near(r.readings[supply.id].meta.resistance,1000.02,1e-5);assert.equal(r.readings[target(p,'contactor').id].meta.closed,true);
});

test('Marcha/parada: automantenimiento real por auxiliar, liberación y rearme cableados',()=>{
 const p=validateProject(industrialStarterExample()),km=target(p,'contactor'),motor=target(p,'motor3ac');assert.deepEqual(checkCircuit(p),[]);const on=run(p);assert.equal(on.readings[km.id].meta.closed,true);assert.ok(on.readings[motor.id].meta.rpm>1000);
 p.components.find(c=>c.ref==='MARCHA').value=0;const held=run(p,{duration:.1,steps:200,initialState:on.state});assert.equal(held.readings[km.id].meta.closed,true);
 p.components.find(c=>c.ref==='PARADA').value=0;const off=run(p,{duration:.1,steps:200,initialState:held.state});assert.equal(off.readings[km.id].meta.closed,false);
 p.components.find(c=>c.ref==='PARADA').value=1;const reset=run(p,{duration:.1,steps:200,initialState:off.state});assert.equal(reset.readings[km.id].meta.closed,false,'Cerrar PARADA no inventa una orden de MARCHA');
 p.components.find(c=>c.ref==='MARCHA').value=1;assert.equal(run(p,{duration:.1,steps:200,initialState:reset.state}).readings[km.id].meta.closed,true);
});

test('Final de carrera: sólo una de NC/NO conduce en cada posición',()=>{
 const p=loadExample('component-limitswitch'),c=target(p,'limitswitch'),loads=p.components.filter(c=>c.type==='resistor');let r=run(p);assert.ok(r.readings[loads[0].id].voltage>23);assert.ok(r.readings[loads[1].id].voltage<1e-4);c.value=1;r=run(p);assert.ok(r.readings[loads[1].id].voltage>23);assert.ok(r.readings[loads[0].id].voltage<1e-4);
});

test('74HC00 y 74HC86: tablas completas, riel desplazado y salida sin alimentación',()=>{
 for(const type of ['hc00','hc86'])for(const ground of [-3,0,4])for(let mask=0;mask<4;mask++){const a=!!(mask&1),b=!!(mask&2),expected=type==='hc00'?!(a&&b):a!==b,v=[ground+(a?5:0),ground+(b?5:0),ground+5,ground,ground],d=build(type,v),currents=descriptorCurrents(d,v);near(-currents[4]*50,expected?5:0);near(currents.reduce((s,i)=>s+i,0),0);assert.equal(d.meta.active,expected);}
 for(const type of ['hc00','hc86'])assert.equal(build(type,[5,5,0,0,3]).meta.powered,false);
});

test('CD4051: ocho canales bidireccionales, INH y alimentación explícita',()=>{
 for(let channel=0;channel<8;channel++)for(const common of [1,4]){const v=[...Array(8).fill(2),common,...Array.from({length:3},(_,i)=>channel&(1<<i)?5:0),0,5,0,0],d=build('cd4051',v),currents=descriptorCurrents(d,v);assert.equal(d.meta.selected,channel);near(currents[channel],(2-common)/125);for(let i=0;i<8;i++)if(i!==channel)assert.ok(Math.abs(currents[i])<1e-8);near(currents.reduce((s,i)=>s+i,0),0);v[12]=5;assert.equal(build('cd4051',v).meta.enabled,false);v[12]=0;v[13]=0;assert.equal(build('cd4051',v).meta.enabled,false);}
 const p=loadExample('component-cd4051'),c=target(p,'cd4051'),r=run(p);assert.equal(r.readings[c.id].meta.overrange,false);assert.ok(Math.max(...r.series.map(row=>row.readings[c.id].voltage))>3.4);
});

test('Hall: histéresis, pull-up y liberación al quitar alimentación',()=>{
 const p=loadExample('component-hallswitch'),c=target(p,'hallswitch');let r=run(p);assert.ok(r.readings[c.id].voltage<.1);c.magneticField=3;r=run(p,{mode:'transient',initialState:r.state});assert.equal(r.readings[c.id].meta.active,true);c.magneticField=1;r=run(p,{mode:'transient',initialState:r.state});assert.ok(r.readings[c.id].voltage>4.9);c.magneticField=3;r=run(p,{mode:'transient',initialState:r.state});assert.equal(r.readings[c.id].meta.active,false);c.magneticField=8;r=run(p,{mode:'transient',initialState:r.state});assert.equal(r.readings[c.id].meta.active,true);const source=p.components.find(q=>q.type==='dc'&&q.ref==='V1');source.value=0;r=run(p,{mode:'transient',initialState:r.state});assert.equal(r.readings[c.id].meta.active,false);assert.ok(r.readings[c.id].voltage>4.9);
});

test('Modelos industriales: importación, límites coherentes, símbolos y lecturas visibles',()=>{
 for(const spec of industrialCatalog){const p=validateProject(loadExample('component-'+spec.type)),c=target(p,spec.type),r=run(p,{steps:100});assert.equal(new Set(pins(c).map(p=>`${p.x},${p.y}`)).size,industrialPins[c.type].length);assert.match(symbol(c,r.readings[c.id]),/class="sym"/);assert.ok(deviceDetails(c,r.readings[c.id]).length,spec.type);for(const value of Object.values(r.readings[c.id].meta))if(typeof value==='number')assert.ok(Number.isFinite(value));if(['motorac','motor3ac','solenoid','actuator'].includes(c.type))assert.ok(deviceVisual(c,r.readings[c.id]));}
 for(const [type,prop,value]of [['motorac','poles',3],['motor3ac','frequency',0],['contactor','dropout',.9],['actuator','stroke',0],['actuator','initialPosition',2],['limitswitch','value',2],['hallswitch','releaseField',5]])assert.throws(()=>validateProperty(makeComponent(type,0,0),prop,value),type+'/'+prop);
});
