// The large circuits of dist/circuitos/ and the faults they uncovered.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {makeComponent} from '../dist/catalog.mjs';import {simulate} from '../dist/engine.mjs';import {validateProject} from '../dist/project.mjs';import {LinearSolver} from '../dist/solver.mjs';
const circuit=()=>{const p={version:1,id:'t',name:'t',components:[],wires:[]};let y=0;const add=(type,value,nets,extra={})=>{const c=Object.assign(makeComponent(type,0,200*y++,p.components),value===null?{}:{value},extra);c.netPins=Object.fromEntries(nets.map((n,i)=>[i,n]));p.components.push(c);return c;};add('ground',0,['GND']);return {p,add};};
const open=name=>validateProject(JSON.parse(fs.readFileSync(new URL('../dist/circuitos/'+name+'.circuitlab',import.meta.url),'utf8')));
const part=(p,ref)=>p.components.find(c=>c.ref===ref).id;

test('the three-phase motor turns one way behind an inverter and follows its frequency',()=>{
 for(const [order,sign]of [[[0,-2.0943951,2.0943951],1],[[0,2.0943951,-2.0943951],-1]]){
  const {p,add}=circuit();add('funcgen',1,['TRI','GND'],{frequency:2000,waveform:3});
  order.forEach((phase,i)=>{add('ac',.9,['S'+i,'GND'],{frequency:25,phase:phase*180/Math.PI});add('bsource',1,['S'+i,'TRI','O'+i,'GND'],{expression:'280*limit((v1-v2)*1000, 0, 1)'});add('resistor',.1,['O'+i,'M'+i],{ratings:{maxPower:1e4}});});
  const m=add('motor3ac',400,['M0','M1','M2'],{followFrequency:1,inertia:.002,loadTorque:.2}),r=simulate(p,{mode:'transient',duration:.4,steps:16000,faults:false}),q=r.readings[m.id].meta;
  assert.ok(Math.abs(q.synchronousRpm-750)<25,String(q.synchronousRpm));assert.ok(sign*q.rpm>600&&sign*q.rpm<780,String(q.rpm));
 }
});
test('a disconnected motor coasts down instead of jumping between directions',()=>{
 const {p,add}=circuit();const k=add('contactor',24,['C','GND','A','U','B','V','D','W','','','','']);const coil=add('dc',24,['C','GND']);['A','B','D'].forEach((n,i)=>add('ac',326,[n,'GND'],{frequency:50,phase:-120*i,ratings:{maxCurrent:30}}));const m=add('motor3ac',400,['U','V','W']);
 const on=simulate(p,{mode:'transient',duration:.4,steps:800,faults:false});assert.equal(on.readings[k.id].meta.closed,true);coil.value=0;let last=on.readings[m.id].meta.rpm,state=on.state;assert.ok(last>1300);
 for(let i=0;i<4;i++){const r=simulate(p,{mode:'transient',duration:.05,steps:100,faults:false,initialState:state}),rpm=r.readings[m.id].meta.rpm;assert.ok(rpm<=last&&rpm>0);last=rpm;state=r.state;}
});
test('the free pole of a relay and the idle side of an isolator do not stop the simulation',()=>{
 for(const [type,value,nets]of [['contactor',24,['A','GND','A','L','','','','','','','','']],['relay2',12,['A','GND','A','','L','','','']],['optocoupler',100,['A','GND','','']],['wattmeter',1,['A','L','','']]]){
  const {p,add}=circuit();add('dc',24,['A','GND']);add('resistor',1000,['L','GND']);const c=add(type,value,nets),r=simulate(p,{mode:'transient',duration:.05,steps:50,faults:false});assert.ok(Number.isFinite(r.readings[c.id].voltage),type);assert.ok(!r.warnings.some(w=>w.startsWith('Nodo flotante')),type);
 }
 const {p,add}=circuit();add('dc',5,['A','GND']);add('resistor',1000,['X','Y']);assert.throws(()=>simulate(p,{mode:'dc'}),/sin referencia/);
});
test('a rail that starts from zero feeds its regulator and its chips',()=>{
 const {p,add}=circuit();add('pwl',0,['IN','GND'],{points:'0 0, 1m 0, 11m 24, 20m 24',repeat:0});add('resistor',10,['IN','V24']);add('electrolytic',1e-4,['V24','GND']);const u=add('regulator',12,['V24','V12','GND']),w=add('regulator',5,['V12','V5','GND']);add('electrolytic',4.7e-5,['V12','GND']);add('electrolytic',4.7e-5,['V5','GND']);add('hc04',5,['GND','V5','GND','Y']);
 const r=simulate(p,{mode:'transient',duration:.03,steps:100,semiconductors:'physical',faults:false});assert.ok(Math.abs(r.readings[u.id].pinVoltages[1]-12)<.1&&Math.abs(r.readings[w.id].pinVoltages[1]-5)<.05);
 const lost=circuit();lost.add('dc',5,['A','GND']);lost.add('mcp3008',5,['','','','','','','','','A','A','','','','','','']);assert.ok(simulate(lost.p,{mode:'transient',duration:1e-3,steps:10}));
});
test('a timer keeps its period beside a memory, whatever the sample spacing',()=>{
 const edges=memory=>{const {p,add}=circuit();add('dc',5,['V','GND']);const u=add('555',5,['GND','T','O','V','V','D','T','']);add('resistor',1000,['V','D']);add('resistor',10000,['D','T']);add('capacitor',1e-8,['T','GND']);if(memory)add('parmemory',5,[...Array(15).fill('GND'),...Array(8).fill(''),'GND','GND','V','V','GND']);
  const r=simulate(p,{mode:'transient',duration:.02,steps:400,timestep:'adaptive'}),v=r.series.slice(1).map(s=>s.readings[u.id].pinVoltages[2]>2.5);return v.filter((x,i)=>x&&v[i-1]===false).length;};
 const alone=edges(false),beside=edges(true);assert.ok(Math.abs(alone-20e-3/(.693*21000*1e-8))<=6,String(alone));assert.ok(Math.abs(beside-alone)<=5,beside+' '+alone);
});
test('skipping the zeros of the matrix gives the same factors',()=>{
 let seed=7;const next=()=>(seed=seed*16807%2147483647)/2147483647,n=40,A=Array.from({length:n},(_,i)=>Float64Array.from({length:n},(_,j)=>i===j?4+next():next()<.1?next()-.5:0)),b=Array.from({length:n},()=>next()),x=new LinearSolver(n).solve(A,b);
 for(let i=0;i<n;i++)assert.ok(Math.abs(A[i].reduce((s,a,j)=>s+a*x[j],0)-b[i])<1e-12);
});
test('the 8-bit computer runs its program: the first terms of the series come out in order',()=>{
 const p=open('computadora-8-bits'),u=part(p,'U28'),r=simulate(p,{...p.simulation,duration:.014,steps:1400}),out=[];for(const s of r.series.slice(1)){const q=s.readings[u].pinVoltages,v=[0,1,2,3,4,5,6,7].reduce((v,i)=>v|(q[12+i]>2.5?1<<i:0),0);if(out.at(-1)!==v)out.push(v);}
 assert.deepEqual(out.slice(0,4),[0,1,2,3]);
});
test('the drive precharges its bus, the amplifier keeps its bias and the station gets its first frame',()=>{
 const drive=open('variador-trifasico'),a=simulate(drive,{...drive.simulation,duration:.02,steps:100});assert.ok(a.readings[part(drive,'C1')].voltage>150);assert.equal(a.readings[part(drive,'KM1')].meta.closed,false);
 const amp=open('amplificador-de-audio'),b=simulate(amp,{...amp.simulation,duration:.02,steps:400});assert.equal(b.readings[part(amp,'K1')].meta.closed,true);assert.ok(Math.abs(b.readings[part(amp,'V3')].voltage)>100);
 const station=open('estacion-de-medicion'),c=simulate(station,{...station.simulation,duration:.015,steps:190});assert.match(c.readings[part(station,'U11')].meta.serialOutput,/^1;0;99\.7;/);assert.ok(Object.values(c.readings).every(r=>!r?.effect?.failed));
});
test('a transistor that enters saturation never reports a current that its circuit cannot give',()=>{
 const p=open('amplificador-de-audio');p.components.find(c=>c.ref==='RV3').position=.05;const u=part(p,'Q7'),r=simulate(p,{...p.simulation,duration:.0025,steps:250});
 for(const s of r.series.slice(1))assert.ok(Math.abs(s.readings[u].current)<.05,String(s.readings[u].current));
});
test('a circuit without a solution says when and near which part it failed',()=>{
 const {p,add}=circuit();const q=add('not',5,['A','A']);add('resistor',1000,['A','GND']);
 assert.throws(()=>simulate(p,{mode:'transient',duration:1e-3,steps:10}),e=>/no converge.*t = .*cerca de/.test(e.message)&&e.message.includes(q.ref)&&e.components.includes(q.id));
});
