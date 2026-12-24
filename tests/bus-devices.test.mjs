// Interrupts and libraries of the sketches, and the parts that share a bus with them: every bit
// travels as a voltage, so these tests also cover stuck lines and wrong addresses.
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent} from '../dist/catalog.mjs';
import {simulate} from '../dist/engine.mjs';
import {boardPins,boardSpecs} from '../dist/mcu-board.mjs';
import {compileSketch,advanceSketch} from '../dist/sketch-runtime.mjs';
import {extraPins} from '../dist/pin-layouts.mjs';
import {validateProperty} from '../dist/project.mjs';

function circuit(){const p={version:1,id:'x',name:'x',components:[],wires:[]};let row=0;const add=(type,value,nets,extra={})=>{const c=Object.assign(makeComponent(type,0,200*row++,p.components),value===null?{}:{value},extra);c.netPins=Object.fromEntries(nets.map((n,i)=>[i,n]));p.components.push(c);return c;};add('ground',0,['GND']);return {p,add};}
function board(add,map,firmware,type='arduino'){const b=boardSpecs[type],nets=boardPins[type].map((q,i)=>i===b.supplyTerminal?'VCC':b.groundPins.includes(i)?'GND':map[q.gpio]||'');add('dc',b.voltage,['VCC','GND']);return add(type,null,nets,{firmware});}
function serial(p,u,duration,options={}){const r=simulate(p,{mode:'transient',duration,steps:50,faults:false,...options}),m=r.readings[u.id].meta;assert.equal(m.runtimeError,null,m.runtimeError);return [m.serialOutput.trim().split('\n').map(s=>s.trim()),r];}
const WIRE={18:'SDA',19:'SCL'},SPI={10:'CS',11:'MOSI',12:'MISO',13:'SCK'};
const i2c=body=>`#include <Wire.h>\nint dos(){int v=Wire.read()<<8;return v|Wire.read();}\nvoid orden(int d,int a,int b){Wire.beginTransmission(d);Wire.write(a);Wire.write(b);Wire.endTransmission();}\nvoid puntero(int d,int a){Wire.beginTransmission(d);Wire.write(a);Wire.endTransmission();}\nvoid setup(){Serial.begin(9600);Wire.begin();${body}}\nvoid loop(){delay(1000);}`;
const spi=(body,before='')=>`#include <SPI.h>\nvoid baja(){digitalWrite(10,LOW);}\nvoid sube(){digitalWrite(10,HIGH);}\n${before}\nvoid setup(){Serial.begin(9600);pinMode(10,OUTPUT);sube();SPI.begin();SPI.beginTransaction(SPISettings(2000000,MSBFIRST,SPI_MODE0));${body}}\nvoid loop(){delay(1000);}`;
const near=(a,b,t)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);

test('external and timer interrupts run between instructions and during a wait',()=>{
 const run=(source,levels,until,step=1e-4)=>{const c=compileSketch(source);let s=null;for(let t=0;t<=until+1e-9;t+=step){s=advanceSketch(c,s,{time:t,voltages:levels(t)});assert.equal(s.error,null,s.error?.message);}return s;};
 // 10 pulses while the program sleeps in delay().
 let s=run('volatile int n=0;void cuenta(){n++;}void setup(){pinMode(2,INPUT);attachInterrupt(digitalPinToInterrupt(2),cuenta,RISING);}void loop(){delay(50);}',t=>({2:t%.002<.001?0:5}),.02);
 assert.equal(s.globals.n.value,10);
 s=run('volatile int n=0;void cuenta(){n++;}void setup(){attachInterrupt(1,cuenta,CHANGE);delay(10);noInterrupts();delay(5);detachInterrupt(1);interrupts();}void loop(){}',t=>({3:t%.002<.001?0:5}),.02);
 assert.ok(s.globals.n.value>=9&&s.globals.n.value<=11,String(s.globals.n.value));
 // A 1 ms timer over a busy loop and over a long wait keeps its pace.
 for(const loop of ['delay(1000);','int k=0;while(k<100)k++;']){s=run(`#include <TimerOne.h>\nvolatile int n=0;void tic(){n++;}void setup(){Timer1.initialize(1000);Timer1.attachInterrupt(tic);}void loop(){${loop}}`,()=>({}),.0205);assert.equal(s.globals.n.value,20);}
 s=run('#include <MsTimer2.h>\nvolatile int n=0;void tic(){n++;}void setup(){MsTimer2::set(5,tic);MsTimer2::start();delay(22);MsTimer2::stop();}void loop(){}',()=>({}),.04);assert.equal(s.globals.n.value,4);
 // delay() inside a handler would hang a real board.
 const c=compileSketch('void mal(){delay(1);}void setup(){attachInterrupt(0,mal,CHANGE);}void loop(){}');let bad=advanceSketch(c,null,{time:0,voltages:{2:0}});bad=advanceSketch(c,bad,{time:.001,voltages:{2:5}});assert.match(bad.error.message,/interrupción/);
 assert.throws(()=>compileSketch('void setup(){Wire.begin();}void loop(){}'),/no compatible/);
});
test('sketches keep their own names, static variables and arrays passed to functions',()=>{
 const c=compileSketch('#include <SPI.h>\n#define SS 7\nint MOSI = 3;\nvoid llena(int *v, int n){for(int i=0;i<n;i++)v[i]=i*i;}\nint suma(int v[], int n){int s=0;for(int i=0;i<n;i++)s+=v[i];return s;}\nint veces(){static int k=10;k++;return k;}\nvoid setup(){int a[5];llena(a,5);Serial.println(suma(a,5));veces();veces();Serial.println(veces());Serial.println(SS+MOSI);}void loop(){delay(1);}'),s=advanceSketch(c,null,{time:0});
 assert.equal(s.error,null,s.error?.message);assert.equal(s.serialOutput,'30\n13\n10\n');
 // A running program survives being saved as text.
 const next=advanceSketch(c,JSON.parse(JSON.stringify(s)),{time:.01});assert.equal(next.error,null);
});
test('SPI converters: codes, pairs, both resolutions and the voltage that comes back',()=>{
 for(const [resolution,top]of [[0,1024],[1,4096]]){
  const {p,add}=circuit(),u=board(add,SPI,spi('Serial.println(leer(1,3));Serial.println(leer(1,0));Serial.println(leer(0,0));Serial.println(leer(0,1));',resolution?'int leer(int s,int c){baja();SPI.transfer(4|(s<<1)|(c>>2));int a=SPI.transfer(c<<6);int b=SPI.transfer(0);sube();return ((a&15)<<8)|b;}':'int leer(int s,int c){baja();SPI.transfer(1);int a=SPI.transfer(((s<<3)|c)<<4);int b=SPI.transfer(0);sube();return ((a&3)<<8)|b;}'));
  add('dc',2.2,['A','GND']);add('dc',.7,['B','GND']);add('dc',4,['REF','GND']);add('mcp3008',5,['A','B','GND','VCC','GND','GND','GND','GND','VCC','REF','GND','SCK','MISO','MOSI','CS','GND'],{resolution});
  const [out]=serial(p,u,.002),code=v=>Math.max(0,Math.min(top-1,Math.floor(v/4*top)));assert.deepEqual(out.map(Number),[code(5),code(2.2),code(1.5),0]);
 }
 for(const [extra,word,volts]of [[{},0x3000|1024,1],[{},0x1000|3000,5-.01],[{internalReference:2.048},0x3000|2048,1.024]]){const {p,add}=circuit(),u=board(add,SPI,spi(`baja();SPI.transfer16(${word}U);sube();`));add('dc',4,['REF','GND']);const x=add('mcp4922',5,['VCC','CS','SCK','MOSI','GND','GND','REF','OUT','GND','','VCC'],extra);add('resistor',1e4,['OUT','GND']);const [,r]=serial(p,u,.001);near(r.readings[x.id].pinVoltages[7],volts,.003);}
});
test('I2C converters answer only at their address, and a stuck line is reported',()=>{
 for(const [net,address]of [['GND',0x48],['VCC',0x49],['SDA',0x4a],['SCL',0x4b]]){const {p,add}=circuit(),u=board(add,WIRE,i2c(`for(int a=0x48;a<0x4C;a++){Wire.beginTransmission(a);Serial.println(Wire.endTransmission());}Wire.beginTransmission(${address});Wire.write(1);Wire.write(0xC5);Wire.write(0xE3);Wire.endTransmission();delay(2);puntero(${address},0);Wire.requestFrom(${address},2);Serial.println(dos());`));add('dc',1,['A','GND']);add('ads1115',5,['A','GND','GND','GND',net,'VCC','GND','SDA','SCL','']);const [out]=serial(p,u,.01);assert.deepEqual(out.slice(0,4).map(Number),[0,1,2,3].map(k=>k+0x48===address?0:2));near(Number(out[4]),16000,1);}
 const {p,add}=circuit(),u=board(add,{...WIRE,14:'OUT'},i2c('Wire.setClock(400000);orden(0x61,0x40>>4,0);orden(0x61,3000>>8,3000&255);delay(1);Serial.println(analogRead(A0));'));add('mcp4725',5,['VCC','GND','SDA','SCL','VCC','OUT']);near(Number(serial(p,u,.004)[0][0]),3000/4096*1023,1);
 // A line held low is told apart from a missing part.
 const q=circuit(),w=board(q.add,WIRE,i2c('Wire.beginTransmission(0x48);Serial.println(Wire.endTransmission());'));q.add('resistor',10,['SDA','GND']);assert.deepEqual(serial(q.p,w,.002)[0],['4']);
});
test('memories store, page, protect and stay busy as their data sheets say',()=>{
 const eeprom=(body,extra={},wp='GND')=>{const {p,add}=circuit(),u=board(add,WIRE,i2c(body));add('i2ceeprom',5,['VCC','GND','GND','GND','VCC',wp,'SCL','SDA'],extra);return serial(p,u,.03)[0];};
 const save='byte d[4]={1,2,3,4};Wire.beginTransmission(0x51);Wire.write(0);Wire.write(62);Wire.write(d,4);Serial.println(Wire.endTransmission());Wire.beginTransmission(0x51);Serial.println(Wire.endTransmission());delay(6);',load='Wire.beginTransmission(0x51);Wire.write(0);Wire.write(62);Wire.endTransmission(false);Wire.requestFrom(0x51,3);while(Wire.available())Serial.println(Wire.read());Wire.beginTransmission(0x51);Wire.write(0);Wire.write(0);Wire.endTransmission();Wire.requestFrom(0x51,1);Serial.println(Wire.read());';
 // Writing past the end of a page goes on at its start.
 assert.deepEqual(eeprom(save+load),['0','2','1','2','255','3']);
 assert.deepEqual(eeprom(save+load,{},'VCC').slice(2),['255','255','255','255']);
 assert.deepEqual(eeprom(load,{contents:'AB'.padEnd(124,'0')+'0C0D0E'}),['12','13','14','171']);
 // Small parts take one address byte and use the address of the chip for the block.
 assert.deepEqual(eeprom('Wire.beginTransmission(0x51);Wire.write(5);Wire.write(99);Wire.endTransmission();delay(6);puntero(0x51,5);Wire.requestFrom(0x51,1);Serial.println(Wire.read());puntero(0x50,5);Wire.requestFrom(0x50,1);Serial.println(Wire.read());',{size:16}),['99','255']);
 const spiMemory=(body,extra)=>{const {p,add}=circuit(),u=board(add,SPI,spi(body,'int estado(){baja();SPI.transfer(5);int r=SPI.transfer(0);sube();return r;}\nvoid una(int c){baja();SPI.transfer(c);sube();}\nvoid dir(int c,int a){baja();SPI.transfer(c);if(LARGA)SPI.transfer(0);SPI.transfer16(a);}').replace('LARGA',extra.memoryKind===2?'true':'false'));add('spimemory',5,['CS','MISO','VCC','GND','VCC','VCC','SCK','MOSI'],extra);return serial(p,u,.02)[0].map(Number);};
 const write=v=>`dir(2,256);SPI.transfer(${v});sube();while(estado()&1)delay(1);`,read='dir(3,256);Serial.println(SPI.transfer(0));sube();';
 assert.deepEqual(spiMemory(write(7)+read+'una(6);Serial.println(estado());'+write(7)+'Serial.println(estado());'+read,{}),[255,2,0,7]);
 assert.deepEqual(spiMemory(write(9)+read,{memoryKind:1}),[9]);
 // Flash can only clear bits until its sector is erased, and tells who it is.
 assert.deepEqual(spiMemory('una(6);'+write('0xF0')+'una(6);'+write('0x3C')+read+'una(6);dir(0x20,0);sube();while(estado()&1)delay(1);'+read+'baja();SPI.transfer(0x9F);Serial.println(SPI.transfer(0));SPI.transfer(0);Serial.println(SPI.transfer(0));sube();',{memoryKind:2,size:32768,writeTime:.001}),[0x30,255,0xef,22]);
 // Parallel: latch a byte with WE and see it on the bus with OE.
 const {p,add}=circuit();add('dc',5,['VCC','GND']);const pwl=(net,points)=>add('pwl',0,[net,'GND'],{points,repeat:0});pwl('WE','0 5, 1m 5, 1001u 0, 2m 0, 2001u 5, 9m 5');pwl('OE','0 5, 4m 5, 4001u 0, 9m 0');pwl('IN','0 5, 3m 5, 3001u 0, 9m 0');add('resistor',1e4,['IN','D0']);add('resistor',1e4,['GND','D1']);
 const m=add('parmemory',5,[...Array(15).fill('GND'),'D0','D1',...Array(6).fill(''),'GND','OE','WE','VCC','GND']),r=simulate(p,{mode:'transient',duration:.006,steps:300}),v=r.readings[m.id].pinVoltages;near(v[15],5,.05);near(v[16],0,.05);
 assert.throws(()=>validateProperty(m,'contents','xyz'),/hexadecimal/);assert.equal(validateProperty(m,'contents','00ff'),'00ff');
});
test('digital sensors report their quantity in their own format',()=>{
 const one=(map,firmware,part,duration)=>{const {p,add}=circuit(),u=board(add,map,firmware);part(add);return serial(p,u,duration)[0];};
 for(const [type,model]of [['DHT22',1],['DHT11',0]])assert.deepEqual(one({2:'D'},`#include <DHT.h>\nDHT d(2,${type});void setup(){Serial.begin(9600);d.begin();delay(5);Serial.println(d.readTemperature());Serial.println(d.readHumidity());}void loop(){delay(1000);}`,add=>add('dht',model?-7.3:21,['VCC','D','GND'],{model,humidity:61}),.06),model?['-7.30','61.00']:['21.00','61.00']);
 assert.deepEqual(one({2:'D'},'#include <DHT.h>\nDHT d(2,DHT22);void setup(){float t=d.readTemperature();Serial.println(isnan(t)?"falta":"hay");Serial.println(t);}void loop(){delay(1000);}',()=>{},.01),['falta','nan']);
 // Two sensors on one wire, told apart by the search of their identities.
 assert.deepEqual(one({2:'Q'},'#include <OneWire.h>\n#include <DallasTemperature.h>\nOneWire h(2);DallasTemperature s(&h);void setup(){Serial.begin(9600);s.begin();s.setResolution(9);Serial.println(s.getDeviceCount());Serial.println(s.getTempCByIndex(0));s.requestTemperatures();Serial.println(s.getTempCByIndex(0)+s.getTempCByIndex(1));}void loop(){delay(1000);}',add=>{add('resistor',4700,['VCC','Q']);add('ds18b20',-10.5,['GND','Q','VCC']);add('ds18b20',63.5,['GND','Q','VCC'],{serialNumber:77});},.35),['2','85.00','53.00']);
 for(const [resolution,raw]of [[0,-12.5],[1,-12.3125]])assert.equal(Number(one(WIRE,i2c('Wire.requestFrom(0x4D,2);Serial.println(dos()/256.0,4);'),add=>add('i2ctemp',-12.3125,['SDA','SCL','','GND','VCC','VCC','GND','VCC'],{resolution}),.003)[0]),raw);
 assert.deepEqual(one(WIRE,i2c('puntero(0x40,0xF3);Serial.println(Wire.requestFrom(0x40,3));delay(25);Wire.requestFrom(0x40,3);unsigned int v=dos();Serial.println(v*175.72/65536-46.85);'),add=>add('si7021',31.2,['VCC','GND','SDA','SCL']),.04),['0','31.20']);
 // New year's eve, with the registers in BCD.
 assert.deepEqual(one(WIRE,i2c('Wire.beginTransmission(0x68);Wire.write(0);Wire.write(0x58);Wire.write(0x59);Wire.write(0x23);Wire.endTransmission();delay(2100);puntero(0x68,0);Wire.requestFrom(0x68,7);while(Wire.available())Serial.println(Wire.read(),HEX);'),add=>add('rtc',25,['VCC','GND','','SDA','SCL',''],{startDay:31,startMonth:12}),2.2),['0','0','0','5','1','1','26']);
 assert.deepEqual(one(WIRE,i2c('puntero(0x69,0x3F);Wire.requestFrom(0x69,2);Serial.println(dos());orden(0x69,0x6B,0);orden(0x69,0x1C,8);puntero(0x69,0x3F);Wire.requestFrom(0x69,2);Serial.println(dos());'),add=>add('mpu6050',25,['VCC','GND','VCC','SDA','SCL',''],{accelerationZ:-1}),.01),['0','-8192']);
 for(const cm of [20,350])near(Number(one({8:'T',9:'E'},'void setup(){Serial.begin(9600);pinMode(8,OUTPUT);digitalWrite(8,HIGH);delayMicroseconds(10);digitalWrite(8,LOW);Serial.println(pulseIn(9,HIGH));}void loop(){delay(1000);}',add=>add('hcsr04',cm,['VCC','T','E','GND']),.03)[0]),cm*2/.0343,2);
 near(Number(one({3:'DT',4:'CK'},'void setup(){Serial.begin(9600);pinMode(4,OUTPUT);while(digitalRead(3))delay(1);long v=0;for(int i=0;i<24;i++){digitalWrite(4,HIGH);delayMicroseconds(1);v=(v<<1)|digitalRead(3);digitalWrite(4,LOW);delayMicroseconds(1);}if(v&0x800000L)v|=0xFF000000L;Serial.println(v);}void loop(){delay(1000);}',add=>{add('dc',2.499,['P','GND']);add('dc',2.5,['N','GND']);add('hx711',5,['P','N','','','VCC','GND','CK','DT'],{sampleRate:80});},.08)[0]),-.001*128/5*2**24,2);
});
test('port expanders and shift registers move the pins that the sketch asks for',()=>{
 {const {p,add}=circuit(),u=board(add,WIRE,i2c('orden(0x23,0xF0,0xF5);Wire.requestFrom(0x23,1);Serial.println(Wire.read(),HEX);')),x=add('pcf8574',5,['VCC','VCC','GND','SDA','SCL','INT','VCC','GND','','','','','','','GND','']);const [out,r]=serial(p,u,.004);assert.deepEqual(out,['B5']);assert.deepEqual(r.readings[x.id].pinVoltages.slice(8,12).map(v=>v>2.5?1:0),[1,0,1,0]);}
 {const {p,add}=circuit(),u=board(add,WIRE,i2c('orden(0x20,0,0);orden(0x20,0x0D,0xFF);orden(0x20,0x12,0xA5);puntero(0x20,0x12);Wire.requestFrom(0x20,2);Serial.println(Wire.read(),HEX);Serial.println(Wire.read(),HEX);'));add('mcp23017',5,['SDA','SCL','GND','GND','GND','VCC','VCC','GND','','','','','','','','','','GND']);assert.deepEqual(serial(p,u,.006)[0],['A5','FD']);}
 // A 74HC595 follows shiftOut, whose pulses are far shorter than an output step.
 const {p,add}=circuit(),u=board(add,{2:'D',3:'CK',4:'ST'},'void setup(){pinMode(2,OUTPUT);pinMode(3,OUTPUT);pinMode(4,OUTPUT);shiftOut(2,3,MSBFIRST,0xB2);digitalWrite(4,HIGH);}void loop(){delay(1000);}'),names=extraPins.hc595.map(q=>q.name),nets=names.map(n=>({'SER':'D','SRCLK':'CK','RCLK':'ST','SRCLR̅':'VCC','OE̅':'GND','VCC':'VCC','GND':'GND'}[n]??n)),x=add('hc595',5,nets),r=serial(p,u,.02)[1];
 assert.deepEqual(names.map((n,i)=>[n,i]).filter(([n])=>/^Q[A-H]$/.test(n)).sort().map(([,i])=>r.readings[x.id].pinVoltages[i]>2.5?1:0),[0,1,0,0,1,1,0,1]);
});
