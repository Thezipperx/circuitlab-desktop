import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {compileSketch,advanceSketch} from '../dist/sketch-runtime.mjs';
import {nextMicrocontrollerEventTime,gpioLevel} from '../dist/microcontroller.mjs';
import {boardSpecs} from '../dist/mcu-board.mjs';
import {simulate} from '../dist/engine.mjs';

const near=(a,b,t=1e-12)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
function state(c,bootTime=0){return {powered:true,reset:false,bootTime,programRevision:c.programRevision||0,runtime:advanceSketch(compileSketch(c.firmware,c.type),null,{time:0})};}
function network(){const p={version:1,id:'bitbang',name:'MCU bitbang',components:[],wires:[]},nets=new Map();const add=(type,names,extra={})=>{const j=p.components.length,c={...makeComponent(type,1000+j*2000,1000+j*1000,p.components),id:'c'+j,...extra};p.components.push(c);pins(c).forEach((point,i)=>{const name=names[i];if(name===null||name===undefined)return;if(!nets.has(name))nets.set(name,-1000-nets.size*100);const x=c.x+(point.x<c.x?-1:1)*(300+i*20),y=nets.get(name);p.wires.push({id:'w'+j+'_'+i,points:[point,{x,y:point.y},{x,y},{x:0,y}]});});return c;};return {p,add};}

test('MCU agenda preserves explicit waits, boot offsets, program edits and disabled states',()=>{
 const c={...makeComponent('arduino',0,0),firmware:'void setup(){pinMode(2,OUTPUT);}void loop(){digitalWrite(2,HIGH);delayMicroseconds(0.3);digitalWrite(2,LOW);delayMicroseconds(0.95);}'};
 near(nextMicrocontrollerEventTime(c,{},0),1e-9);assert.equal(nextMicrocontrollerEventTime(c,{},0,true),Infinity);const s=state(c,.25),wake=nextMicrocontrollerEventTime(c,s,.25);near(wake,.25+.3e-6,1e-12);assert.equal(s.runtime.pins[2].digital,1);const r=advanceSketch(compileSketch(c.firmware),s.runtime,{time:wake-.25});assert.equal(r.pins[2].digital,0);near(nextMicrocontrollerEventTime(c,{...s,runtime:r},wake),.25+1.25e-6,1e-12);
 for(const prior of [{...s,powered:false},{...s,reset:true},{...s,runtime:{...s.runtime,halted:true}}])assert.equal(nextMicrocontrollerEventTime(c,prior,.25),Infinity);
 c.programRevision=1;near(nextMicrocontrollerEventTime(c,s,.25),.25+1e-9);
 const busy={...c,firmware:'void setup(){}void loop(){int n=millis();}'},running=state(busy);assert.equal(running.runtime.budgetExhausted,true);assert.equal(nextMicrocontrollerEventTime(busy,running,0),Infinity);
});

test('MCU agenda includes both PWM edges, flat duties and finite tone expiration without floating-edge loss',()=>{
 const c={...makeComponent('arduino',0,0),firmware:'void setup(){analogWrite(9,128);}void loop(){delay(1000);}'},s=state(c),fall=(128/255)/490,rise=1/490;
 near(nextMicrocontrollerEventTime(c,s,0),fall);near(nextMicrocontrollerEventTime(c,s,fall),rise);assert.equal(gpioLevel(s.runtime.pins[9],fall),0);assert.equal(gpioLevel(s.runtime.pins[9],rise),1);
 for(const duty of [0,255]){const flat={...c,firmware:`void setup(){analogWrite(9,${duty});}void loop(){delay(1000);}`};near(nextMicrocontrollerEventTime(flat,state(flat),0),1);}
 const tone={...c,firmware:'void setup(){tone(2,1000,2);}void loop(){delay(1000);}'},t=state(tone,.01);near(nextMicrocontrollerEventTime(tone,t,.01),.0105);near(nextMicrocontrollerEventTime(tone,t,.0115),.012);assert.equal(gpioLevel(t.runtime.pins[2],.0005),0);assert.equal(gpioLevel(t.runtime.pins[2],.001),1);assert.equal(gpioLevel(t.runtime.pins[2],.002),0);
 const stopped=advanceSketch(compileSketch(tone.firmware),t.runtime,{time:.002});assert.equal(stopped.pins[2].tone,null);near(nextMicrocontrollerEventTime(tone,{...t,runtime:stopped},.012),1.01);
});

test('A manually bitbanged MCU WS2812 frame survives coarse output samples and JSON continuations',()=>{
 const firmware=`void sendByte(byte value){
  for(int bit=7;bit>=0;bit--){
   digitalWrite(2,HIGH);
   if((value>>bit)&1) delayMicroseconds(0.65); else delayMicroseconds(0.30);
   digitalWrite(2,LOW);
   if((value>>bit)&1) delayMicroseconds(0.60); else delayMicroseconds(0.95);
  }
 }
 void setup(){pinMode(2,OUTPUT);digitalWrite(2,LOW);delayMicroseconds(300);}
 void loop(){sendByte(25);sendByte(128);sendByte(190);delayMicroseconds(300);delay(2);}`;
 const f=network();f.add('dc',['v','g'],{value:5});const names=Array(pins(makeComponent('arduino',0,0)).length).fill(null);names[0]='v';names[2]='g';names[boardSpecs.arduino.gpioToTerminal[2]]='data';const board=f.add('arduino',names,{firmware}),strip=f.add('ws2812',['v','data','g','tail'],{ledCount:1});f.add('ground',['g']);
 const options={mode:'transient',duration:.001,steps:2,captureEvents:true,faults:false},result=simulate(f.p,options);assert.equal(result.readings[board.id].runtimeError,null);assert.equal(result.readings[strip.id].frames,1);assert.equal(result.readings[strip.id].protocolError,null);assert.deepEqual(result.readings[strip.id].latchedPixelColors,[[128,25,190]]);
 const first=simulate(f.p,{...options,duration:.000315}),last=simulate(f.p,{...options,duration:.000685,initialState:JSON.parse(JSON.stringify(first.state))});assert.equal(first.readings[strip.id].frames,0);assert.ok(first.readings[strip.id].bitsReceived>0);assert.equal(last.readings[strip.id].frames,1);assert.deepEqual(last.readings[strip.id].latchedPixelColors,[[128,25,190]]);
 const reversed=simulate({...f.p,components:f.p.components.slice().reverse()},options);assert.deepEqual(reversed.state.devices,result.state.devices);
});
