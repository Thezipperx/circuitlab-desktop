import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSketch,advanceSketch} from '../dist/sketch-runtime.mjs';
import {gpioLevel} from '../dist/microcontroller.mjs';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {boardSpecs} from '../dist/mcu-board.mjs';
import {simulate,checkCircuit} from '../dist/engine.mjs';

function run(body,board='arduino',env={}){
 const compiled=compileSketch(`void setup(){${body}}void loop(){delay(1000);}`,board);
 const state=advanceSketch(compiled,null,{time:0,...env});
 assert.equal(state.error,null,JSON.stringify(state.error));
 return state;
}

test('R7 firmware: map truncates the integer quotient before adding a negative offset',()=>{
 for(const board of ['arduino','esp32']){
  const state=run('Serial.println(map(1,0,3,-10,-5));Serial.println(map(2,0,3,-10,-5));Serial.println(map(1,0,3,10,5));Serial.println(map(-1,0,3,-10,-5));',board);
  assert.equal(state.serialOutput,'-9\n-7\n9\n-11\n');
 }
});

test('R7 firmware: float literals are rounded before comparison, printing and arithmetic',()=>{
 for(const board of ['arduino','esp32']){
  const state=run('Serial.println(16777217.0f,0);Serial.println(16777217.0f==16777216.0f);Serial.println(16777217.0f-16777216.0f,0);',board);
  assert.equal(state.serialOutput,'16777216\n1\n0\n');
 }
 assert.equal(run('Serial.println(16777217.0,0);').serialOutput,'16777216\n');
 assert.equal(run('Serial.println(16777217.0,0);','esp32').serialOutput,'16777217\n');
});

test('R7 firmware: min/max retain the chosen operand width and floating precision',()=>{
 for(const board of ['arduino','esp32']){
  const state=run('Serial.println(min(40000L,50000L));Serial.println(max(40000L,50000L));Serial.println(min(4294967295UL,4294967294UL));Serial.println(max(1.0f/3.0f,0.0f),9);',board);
  assert.equal(state.serialOutput,'40000\n50000\n4294967294\n0.333333343\n');
 }
});

test('R7 firmware: map converts its arguments to long and float arithmetic converts both operands',()=>{
 for(const board of ['arduino','esp32']){
  assert.equal(run('Serial.println(map(1.9,0,3,0,100));Serial.println(map(-1.9,0,3,0,100));float f=-16777216.0f;Serial.println(f+16777217L,0);Serial.println(f==(-16777217L));',board).serialOutput,'33\n-33\n0\n1\n');
 }
});

test('R7 firmware: integer shifts promote the left operand independently of the count type',()=>{
 for(const board of ['arduino','esp32']){
  const state=run('int value=-4,positive=4;unsigned long count=1;Serial.println(value>>count);Serial.println(positive<<count);unsigned long u=4294967295UL;Serial.println(u>>1);',board);
  assert.equal(state.serialOutput,'-2\n8\n2147483647\n');
 }
});

test('R7 firmware: promoted unary unsigned operators retain width and wrapping',()=>{
 const body='unsigned int u=65535;Serial.println(-u);Serial.println(~u);unsigned long l=4294967295UL;Serial.println(-l);Serial.println(~l);byte b=255;Serial.println(-b);Serial.println(~b);';
 assert.equal(run(body).serialOutput,'1\n0\n1\n0\n-255\n-256\n');
 assert.equal(run(body,'esp32').serialOutput,'4294901761\n4294901760\n1\n0\n-255\n-256\n');
});

test('R7 firmware: signed HEX/OCT/BIN print a 32-bit unsigned representation',()=>{
 for(const board of ['arduino','esp32']){
  const state=run('Serial.println(-1,HEX);Serial.println(-1,OCT);Serial.println(-1,BIN);Serial.println(-1,DEC);Serial.println((char)65);Serial.println((char)65,HEX);',board);
  assert.equal(state.serialOutput,'FFFFFFFF\n37777777777\n11111111111111111111111111111111\n-1\nA\n41\n');
 }
});

test('R7 firmware: stopping tones lowers GPIO instead of restoring a stale HIGH',()=>{
 for(const board of ['arduino','esp32']){
  const pin=board==='arduino'?3:18;
  let state=run(`pinMode(${pin},OUTPUT);digitalWrite(${pin},HIGH);tone(${pin},1000);noTone(${pin});`,board);
  assert.equal(gpioLevel(state.pins[pin],0),0);
  const compiled=compileSketch(`void setup(){pinMode(${pin},OUTPUT);digitalWrite(${pin},HIGH);tone(${pin},1000,2);}void loop(){delay(1000);}`,board);
  state=advanceSketch(compiled,null,{time:0});
  assert.equal(gpioLevel(state.pins[pin],.001),1);
  state=advanceSketch(compiled,JSON.parse(JSON.stringify(state)),{time:.002});
  assert.equal(gpioLevel(state.pins[pin],.002),0);
 }
});

test('R7 firmware: LEDC tone takes ownership from DAC/tone and stops at zero duty',()=>{
 let state=run('dacWrite(25,128);ledcAttach(25,1000,8);ledcWriteTone(25,1000);','esp32');
 assert.equal(state.pins[25].dac,undefined);
 assert.equal(gpioLevel(state.pins[25],.0001),1);
 assert.equal(gpioLevel(state.pins[25],.0006),0);
 state=run('tone(18,2000);ledcAttach(18,1000,8);ledcWriteTone(18,1000);','esp32');
 assert.equal(state.pins[18].tone,null);
 assert.equal(gpioLevel(state.pins[18],.0003),1);
 state=run('ledcAttach(18,1000,8);digitalWrite(18,HIGH);ledcWriteTone(18,0);','esp32');
 assert.equal(gpioLevel(state.pins[18],0),0);
});

test('R7 firmware: mixed functions, arrays, nested loop scopes and delayed return survive tiny JSON slices',()=>{
 const source='int result=0;int values[]={2,3,5,7};int sum(int n){int total=0;for(int i=0;i<n;i++){if(i==1)continue;{int extra=values[i];total+=extra;}if(i==2)break;}delayMicroseconds(500);return total;}void setup(){int result=99;}void loop(){result=3+sum(4)*2;delay(10);}';
 for(const board of ['arduino','esp32']){
  const compiled=compileSketch(source,board);
  let state=null;
  for(let step=0;step<100;step++)state=advanceSketch(compiled,state&&JSON.parse(JSON.stringify(state)),{time:step*.0001,maxInstructions:17});
  assert.equal(state.error,null);
  assert.equal(state.globals.result.value,17);
  assert.deepEqual(state.globals.values.value,[2,3,5,7]);
  assert.equal(Object.hasOwn(state.globals,'extra'),false);
 }
});

test('R7 firmware: APIs reject nonfinite peripherals and unsupported pins with retained source lines',()=>{
 for(const [board,body,pattern] of [['arduino','pinMode(34,OUTPUT);',/Pin/],['esp32','pinMode(34,INPUT_PULLUP);',/pull-up/],['esp32','ledcAttach(18,0,8);',/LEDC/],['esp32','dacWrite(27,123);',/DAC/],['arduino','delay(-1);',/Retardo/]]){
  const compiled=compileSketch(`void setup(){\n${body}\n}void loop(){delay(1);}`,board);
  const state=advanceSketch(compiled,null,{time:0});
  assert.equal(state.halted,true);
  assert.equal(state.error.line,2);
  assert.match(state.error.message,pattern);
  assert.deepEqual(JSON.parse(JSON.stringify(state)).error,state.error);
 }
});

test('R7 firmware: bitwise, shifts and integer remainder reject floating operands',()=>{
 for(const board of ['arduino','esp32'])for(const expression of ['2.5f&1','2.5f|1','2.5f^1','2.5f<<1','1>>2.5f','2.5f%1','~2.5f']){
  const compiled=compileSketch(`void setup(){\nSerial.println(${expression});\n}void loop(){delay(1);}`,board),state=advanceSketch(compiled,null,{time:0});
  assert.equal(state.halted,true,expression);
  assert.equal(state.error.line,2);
  assert.match(state.error.message,/enteros/);
 }
});

const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
function network(){
 const project={version:1,id:'r7-firmware',name:'R7 firmware electrical regression',components:[],wires:[]},nets=new Map();
 const add=(type,names,value,extra={})=>{
  const j=project.components.length,c=makeComponent(type,1000+j*1000,1000+j*1000,project.components);Object.assign(c,extra);if(value!==undefined)c.value=value;project.components.push(c);
  pins(c).forEach((point,i)=>{const name=names[i];if(name===null)return;assert.notEqual(name,undefined);if(!nets.has(name))nets.set(name,-1000-nets.size*100);const x=c.x+(point.x<c.x?-1:1)*(300+i*20),y=nets.get(name);project.wires.push({id:'w'+j+'_'+i,points:[point,{x,y:point.y},{x,y},{x:-1000,y}]});});return c;
 };return {project,add};
}
function conserve(project,result){for(const row of result.series.slice(1)){
 const kcl=Array(result.topology.nodes.length).fill(0);let power=0;
 for(const c of project.components){const reading=row.readings[c.id];power+=reading.power;reading.terminalCurrents.forEach((current,pin)=>{const node=result.topology.cp[c.id][pin];if(node>=0)kcl[node]+=current;});near(reading.terminalCurrents.reduce((sum,i)=>sum+i,0)+(reading.referenceCurrent||0),0,2e-8);}
 for(const i of kcl)near(i,0,1e-7);near(power,0,1e-6);
}}

test('R7 firmware: tone release and LEDC ownership produce the correct loaded waveform and JSON continuation',()=>{
 for(const board of ['arduino','esp32'])for(const base of [0,2]){
  const b=boardSpecs[board],pin=board==='arduino'?3:25,f=network(),ground=base?'base':'g';if(base)f.add('dc',['base','g'],base);f.add('dc',['v',ground],b.voltage);
  const names=Array(pins(makeComponent(board,0,0)).length).fill(null);names[b.supplyTerminal]='v';names[b.groundTerminal]=ground;names[b.gpioToTerminal[pin]]='out';
  const code=board==='arduino'?'pinMode(3,OUTPUT);digitalWrite(3,HIGH);tone(3,1000,2);':'dacWrite(25,128);ledcAttach(25,1000,8);ledcWriteTone(25,1000);';
  const chip=f.add(board,names,b.voltage,{firmware:`void setup(){${code}}void loop(){delay(1000);}`}),load=f.add('resistor',['out',ground],1000);f.add('ground',['g']);
  assert.deepEqual(checkCircuit(f.project),[]);const options={mode:'transient',duration:.004,steps:400,faults:false},result=simulate(f.project,options),a=simulate(f.project,{...options,duration:.002,steps:200}),continued=simulate(f.project,{...options,duration:.002,steps:200,initialState:JSON.parse(JSON.stringify(a.state))});
  assert.deepEqual(continued.state.devices,result.state.devices);assert.deepEqual(continued.series.slice(1),result.series.slice(201));
  let high=0,low=0;
  for(const row of result.series.slice(1)){
   const voltage=row.readings[load.id].voltage,expected=b.voltage*1000/(1000+(board==='arduino'?25:40));
   if(voltage>1){near(voltage,expected,1e-6);high++;}else{near(voltage,0,1e-6);low++;}assert.equal(row.readings[chip.id].runtimeError,null);
  }
  assert.ok(high>0&&low>0);if(board==='arduino')near(result.readings[load.id].voltage,0,1e-7);conserve(f.project,result);
 }
});

test('R7 firmware: ESP VIN behind a weak source converges to the loaded regulator oracle without changing the external rail controls',()=>{
 for(const load of [100,1000,10000])for(const sourceResistance of [0,1,10])for(const base of [0,2]){
  const f=network(),ground=base?'base':'g';if(base)f.add('dc',['base','g'],base);f.add('dc',[sourceResistance?'raw':'v',ground],5);if(sourceResistance)f.add('resistor',['raw','v'],sourceResistance);
  const names=Array(31).fill(null);names[29]='v';names[0]='aux';names[1]=ground;
  const chip=f.add('esp32',names,3.3,{firmware:'void setup(){Serial.println(42);}void loop(){delay(1000);}'}),resistor=f.add('resistor',['aux',ground],load);f.add('ground',['g']);
  const options={mode:'transient',duration:.002,steps:20,faults:false},result=simulate(f.project,options),half=simulate(f.project,{...options,duration:.001,steps:10}),continued=simulate(f.project,{...options,duration:.001,steps:10,initialState:JSON.parse(JSON.stringify(half.state))});
  const expected=sourceResistance<10?(3.3-.08)/(1+1/load):(4-.08*(sourceResistance+1))/(1+(sourceResistance+1)/load);
  near(result.readings[resistor.id].voltage,expected,1e-6);assert.equal(result.readings[chip.id].running,true);assert.equal(result.readings[chip.id].serialOutput,'42\n');
  assert.deepEqual(continued.state.devices,result.state.devices);assert.deepEqual(continued.series.slice(1),result.series.slice(11));conserve(f.project,result);
 }
 for(const [vin,vcc] of [[5,2.5],[5,3.3],[5,4],[3,1.8],[3,2.5]]){
  const f=network();f.add('dc',['vin','g'],vin);f.add('dc',['vcc','g'],vcc);const names=Array(31).fill(null);names[29]='vin';names[0]='vcc';names[1]='g';
  const chip=f.add('esp32',names,3.3,{firmware:'void setup(){}void loop(){delay(1000);}'});f.add('ground',['g']);
  const result=simulate(f.project,{mode:'transient',duration:.001,steps:10,faults:false}),reading=result.readings[chip.id],target=vin>=4.3?3.3:vin-1;
  near(reading.pinVoltages[0],vcc);near(reading.terminalCurrents[29],Math.max(0,target-vcc),2e-8);assert.equal(reading.running,true);conserve(f.project,result);
 }
});
