import test from 'node:test';
import assert from 'node:assert/strict';
import {microExample,microExamples} from '../dist/micro-examples.mjs';
import {loadExample} from '../dist/examples.mjs';
import {simulate} from '../dist/engine.mjs';
import {boardSpecs} from '../dist/mcu-board.mjs';
import {deviceDetails,deviceVisual} from '../dist/device-ui.mjs';

test('MCU gallery and component presets execute continuously at real-time speed',()=>{
 for(const [id,p] of [...microExamples.map(e=>[e.id,microExample(e.id)]),...['component-arduino','component-esp32'].map(id=>[id,loadExample(id)])]){
  assert.equal(p.simulation.mode,'transient',id);
  assert.equal(p.simulation.playback,'live',id);
  assert.equal(p.simulation.speed,'1',id);
 }
});

for(const type of ['arduino','esp32'])test(`${type} onboard Blink works without an external LED and continues across live batches`,()=>{
 const p=microExample(type==='arduino'?'mcu-uno-blink':'mcu-esp-blink'),m=p.components.find(c=>c.type===type),b=boardSpecs[type];
 const removed=new Set(p.components.filter(c=>['led','resistor'].includes(c.type)).map(c=>c.id));
 p.components=p.components.filter(c=>!removed.has(c.id));
 // The external branch consists of the last three wires; the board retains power/GND.
 p.wires=p.wires.slice(0,3);
 let state=null;
 for(const [duration,on] of [[.25,true],[.5,false],[.5,true],[.5,false]]){
  const r=simulate(p,{mode:'transient',duration,steps:25,faults:false,initialState:state}),reading=r.readings[m.id];
  assert.equal(reading.runtimeError,null);
  assert.equal(reading.running,true);
  assert.equal(reading.led,on);
  assert.ok(Math.abs(reading.pinVoltages[b.gpioToTerminal[b.ledPin]]-(on?b.voltage:0))<1e-5);
  assert.match(deviceVisual(m,reading),new RegExp(`data-led-state="${on?'on':'off'}"`));
  assert.ok(deviceDetails(m,reading).some(([name,value])=>name.startsWith('LED incorporado')&&value===(on?'Encendido':'Apagado')));
  state=JSON.parse(JSON.stringify(r.state));
 }
});

test('Blink drives the Uno onboard indicator and the physical external LED together',()=>{
 const p=microExample('mcu-uno-blink'),m=p.components.find(c=>c.type==='arduino'),led=p.components.find(c=>c.type==='led');
 let state=null;
 for(const [duration,on] of [[.25,true],[.5,false],[.5,true]]){
  const r=simulate(p,{mode:'transient',duration,steps:25,faults:false,initialState:state});
  assert.equal(r.readings[m.id].led,on);
  assert.equal(r.readings[led.id].current>.001,on);
  state=JSON.parse(JSON.stringify(r.state));
 }
});
