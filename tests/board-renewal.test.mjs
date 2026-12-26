// A board answers the circuit with what it said before while its program does not move a pin. That saves work and changes
// nothing: the results are those of asking its model again in every step, to the last digit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {simulate} from '../dist/engine.mjs';
import {FlatCircuit} from '../dist/flat-circuit.mjs';
import {boardSpecs} from '../dist/mcu-board.mjs';

// Parts far from each other, joined straight from pin to pin.
function bench(){
 const p={version:1,id:'renewal',name:'Boards that stay as they are',components:[],wires:[]};
 const add=(type,extra={})=>{const c={...makeComponent(type,p.components.length*1000,p.components.length*700,p.components),...extra,id:'c'+p.components.length};p.components.push(c);return c;};
 const join=(a,i,b,j)=>p.wires.push({id:'w'+p.wires.length,points:[pins(a)[i],pins(b)[j]]});
 return {p,add,join,ground:add('ground')};
}
function powered(type,firmware,supply=['dc',{value:boardSpecs[type].voltage}]){
 const k=bench(),b=boardSpecs[type],source=k.add(...supply),board=k.add(type,{firmware}),pin=n=>b.gpioToTerminal[n];
 k.join(source,0,board,b.supplyTerminal);k.join(source,1,k.ground,0);k.join(board,b.groundTerminal,k.ground,0);
 return {...k,board,source,pin,load(n,value=1000){const r=k.add('resistor',{value});k.join(board,pin(n),r,0);k.join(r,1,k.ground,0);return r;}};
}
const polling='int n=0;void setup(){pinMode(2,INPUT_PULLUP);pinMode(4,OUTPUT);Serial.begin(9600);}void loop(){n=digitalRead(2);digitalWrite(4,n?LOW:HIGH);}';
const pulse=(frequency,value=5,duty=.5)=>['pulse',{value,frequency,duty}];
function pressed(type,firmware){const k=powered(type,firmware),input=k.add(...pulse(400,boardSpecs[type].voltage));k.join(input,0,k.board,k.pin(2));k.join(input,1,k.ground,0);k.load(4);return k;}
const cases={
 'a sketch that polls a button':()=>pressed('arduino',polling),
 'an ESP32 that polls a button':()=>pressed('esp32',polling),
 'an interrupt':()=>pressed('arduino','volatile int n=0;void hit(){n++;digitalWrite(4,n%2);}void setup(){pinMode(4,OUTPUT);pinMode(2,INPUT);attachInterrupt(digitalPinToInterrupt(2),hit,RISING);}void loop(){delay(50);}'),
 'waits, PWM and a tone':()=>{const k=powered('arduino','void setup(){pinMode(4,OUTPUT);analogWrite(5,90);tone(8,1500,4);}void loop(){digitalWrite(4,HIGH);delay(2);digitalWrite(4,LOW);delay(1);}');for(const n of [4,5,8])k.load(n);const c=k.add('capacitor',{value:1e-7});k.join(c,0,k.board,k.pin(5));k.join(c,1,k.ground,0);return k;},
 'a pin that changes its mode':()=>{const k=powered('arduino','void setup(){}void loop(){pinMode(4,INPUT_PULLUP);delay(1);pinMode(4,INPUT);delay(1);pinMode(4,OUTPUT);digitalWrite(4,HIGH);delay(1);}');k.load(4,50000);return k;},
 'a supply that comes and goes':()=>{const k=powered('arduino','int n=0;void setup(){pinMode(4,OUTPUT);digitalWrite(4,HIGH);}void loop(){n++;delay(1);}',pulse(150));k.load(4);return k;},
 'a program that fails':()=>{const k=powered('arduino','int v[2];int i=0;void setup(){pinMode(4,OUTPUT);digitalWrite(4,HIGH);}void loop(){delay(2);i+=3;v[i]=1;}');k.load(4);return k;},
 'a program for the chip':()=>{const k=pressed('arduino','#include <avr/io.h>\n#include <util/delay.h>\nint main(void){DDRD|=1<<4;while(1){if(PIND&(1<<2))PORTD|=1<<4;else PORTD&=~(1<<4);_delay_us(200);}}');k.board.language='c';return k;},
 'two boards on a serial line':()=>{const k=powered('arduino','void setup(){Serial.begin(9600);}void loop(){Serial.write(85);delay(3);}'),b=boardSpecs.arduino,other=k.add('arduino',{firmware:'void setup(){pinMode(4,OUTPUT);Serial.begin(9600);}void loop(){if(Serial.available())digitalWrite(4,Serial.read()==85);}'});k.join(k.source,0,other,b.supplyTerminal);k.join(other,b.groundTerminal,k.ground,0);k.join(k.board,k.pin(1),other,k.pin(0));const r=k.add('resistor');k.join(other,k.pin(4),r,0);k.join(r,1,k.ground,0);return k;},
};
/** Runs a circuit counting how many answers were taken to another moment; with `ask`, none is. */
function run(project,options,ask){
 const own=FlatCircuit.prototype.renews;let renewed=0;
 FlatCircuit.prototype.renews=ask?()=>false:function(...args){const same=own.apply(this,args);if(same)renewed++;return same;};
 try{const result=simulate(project,options);delete result.topology.index;return {result,renewed};}finally{FlatCircuit.prototype.renews=own;}
}
for(const [name,make]of Object.entries(cases))test('renewed or asked again, the same: '+name,()=>{
 const {p}=make();
 for(const captureEvents of [true,false]){
  const options={mode:'transient',duration:.01,steps:100,faults:true,captureEvents},one=run(p,options,false),two=run(p,options,true);
  assert.deepStrictEqual(one.result,two.result);
  // Without its edges in the capture, a PWM may ask for a warning in any step: then nothing is taken for granted.
  if(captureEvents)assert.ok(one.renewed>0,'no answer was renewed');
  const on={...options,initialState:one.result.state};assert.deepStrictEqual(run(p,on,false).result,run(p,on,true).result);
 }
});
test('a board at rest is asked for its model only a few times',()=>{
 const {p}=powered('arduino','void setup(){pinMode(4,OUTPUT);digitalWrite(4,HIGH);}void loop(){delay(1000);}'),{renewed}=run(p,{mode:'transient',duration:.01,steps:100},false);
 // Two for each step: before and after the clocked parts move.
 assert.ok(renewed>=190,`${renewed} of 200`);
});
