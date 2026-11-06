import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {simulate,topology} from '../dist/engine.mjs';
import {buildElectromechanical} from '../dist/electromechanical-devices.mjs';
import {digitalTrace} from '../dist/scope.mjs';
import {signalChoice} from '../dist/net-ui.mjs';
import {loadExample} from '../dist/examples.mjs';
const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
function network(){const p={version:1,id:'extended-system',name:'Sistema',components:[],wires:[]},nets=new Map();const add=(type,names,value)=>{const j=p.components.length,c=makeComponent(type,1000+j*1000,400+j*200,p.components);if(value!==undefined)c.value=value;p.components.push(c);pins(c).forEach((point,i)=>{const name=names[i];if(!nets.has(name))nets.set(name,-100-nets.size*50);const x=c.x+(point.x<c.x?-1:1)*(150+i*20),y=nets.get(name);p.wires.push({id:'wire'+j+'_'+i,points:[point,{x,y:point.y},{x,y},{x:0,y}]});});return c;};return {p,add};}
test('DFF y DAC convergen con alimentación resistiva débil, sin crear corriente ni energía',()=>{
 for(const type of ['dff','dac']){const f=network();f.add('dc',['source','g'],5);f.add('resistor',['source','vcc'],10000);const chip=f.add(type,type==='dff'?['vcc','g','vcc','vcc','q','out','vcc','g']:['vcc','vcc','vcc','vcc','out','vcc','g','vcc'],5);f.add('resistor',['out','g'],1000);f.add('ground',['g']);const r=simulate(f.p,{mode:'dc',faults:false}),read=r.readings[chip.id],out=read.pinVoltages[type==='dff'?5:4],supply=read.pinVoltages[type==='dff'?6:7];near(supply,5*1050/11050,1e-5);near(out,supply*1000/1050,1e-7);near(Object.values(r.readings).reduce((s,x)=>s+x.power,0),0,1e-8);const kcl=new Map();for(const c of f.p.components)r.topology.cp[c.id].forEach((n,i)=>kcl.set(n,(kcl.get(n)||0)+r.readings[c.id].terminalCurrents[i]));for(const [n,i]of kcl)if(n>=0)near(i,0,1e-8);}
});
test('Servo descarta un pulso interrumpido por pérdida de alimentación y espera otro pulso completo',()=>{
 const c=makeComponent('servo',0,0);let prior={};const step=(v,time)=>{const d=buildElectromechanical(c,{v,time,dt:.0001,dc:false,prior});prior=d.next;return d;};step([5,0,0],0);step([5,0,5],.01);const off=step([0,0,5],.011);assert.equal(off.next.rise,undefined);step([5,0,0],.012);near(prior.target,90);step([5,0,5],.03);step([5,0,0],.032);near(prior.target,180,1e-7);
});
test('DAC con referencia analógica dibuja curvas; contador y sus salidas se identifican como digitales',()=>{
 const dac=loadExample('component-dac'),c=dac.components.find(c=>c.type==='dac'),out=signalChoice({kind:'voltage',positive:{kind:'terminal',componentId:c.id,terminal:4},negative:{kind:'reference'}});assert.equal(digitalTrace({id:c.id,key:'A'},dac),false);assert.equal(digitalTrace({id:out,key:'A'},dac),false);const p=loadExample('component-counter'),counter=p.components.find(c=>c.type==='counter');assert.equal(digitalTrace({id:counter.id,key:'A'},p),true);for(let pin=4;pin<8;pin++)assert.equal(digitalTrace({id:signalChoice({kind:'voltage',positive:{kind:'terminal',componentId:counter.id,terminal:pin},negative:{kind:'reference'}}),key:'A'},p),true);assert.ok(topology(p).cp[counter.id]);
});
