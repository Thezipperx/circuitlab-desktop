// The serial ports of the boards, on the wires of the circuit.
import test from 'node:test';import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';import {makeComponent} from '../dist/catalog.mjs';import {boardPins,boardSpecs} from '../dist/mcu-board.mjs';import {compileSketch} from '../dist/sketch-runtime.mjs';
const c=(type,ref,value,nets,more={})=>Object.assign(makeComponent(type,0,0,[]),{id:ref,ref,value,netPins:Object.fromEntries(nets.map((n,i)=>[i,n]).filter(n=>n[1])),...more});
const board=(type,ref,map,firmware)=>{const b=boardSpecs[type],rail=b.voltage===5?'V5':'V3',power={[b.powerPins[0]]:rail,[b.groundPins[0]]:'GND',[b.resetPin]:rail};return c(type,ref,b.voltage,boardPins[type].map((p,i)=>power[i]??map[p.gpio]??''),{firmware});};
const run=(parts,options={})=>simulate({version:1,id:'p',name:'p',wires:[],components:[c('ground','GND',0,['GND']),c('dc','V1',5,['V5','GND']),c('dc','V2',3.3,['V3','GND']),...parts]},{mode:'transient',duration:.02,steps:200,timestep:'adaptive',captureEvents:true,...options});
const text=(r,ref)=>{const m=r.readings[ref].meta;assert.equal(m.runtimeError,null);return m.serialOutput;};

test('every board answers through its own ports',()=>{
 const master=`int k = 0;\nvoid setup() { Serial1.begin(57600); delay(1); }\nvoid loop() { if (k < 3) { Serial1.write('A' + k); k++; } delay(1); while (Serial1.available()) { char x = Serial1.read(); Serial.print(x); } }`;
 for(const [type,b]of Object.entries(boardSpecs))for(const [n,[rx,tx]]of b.uarts.entries()){
  if(rx===null)continue;
  const name='Serial'+(n||''),r=run([board('arduinomega','U1',{18:'A',19:'B'},master),board(type,'U2',{[rx]:'A',[tx]:'B'},`void setup() { ${name}.begin(57600); }\nvoid loop() { if (${name}.available()) ${name}.write(${name}.read() + 1); }`)]);
  assert.equal(text(r,'U1'),'BCD',type+' '+name);
 }
});

test('the frame has its bits at their times, whatever the samples',()=>{
 for(const steps of [40,2000]){
  const r=run([board('arduino','U1',{1:'TX'},`void setup() { Serial.begin(9600); delay(2); Serial.write(0x35); }\nvoid loop() {}`),c('resistor','R1',10000,['TX','GND'])],{steps,duration:.004}),i=r.topology.cp.R1[0],edges=[];
  for(let k=1;k<r.series.length;k++){const a=r.series[k-1].nodes[i]>2.5,b=r.series[k].nodes[i]>2.5;if(a!==b)edges.push(r.series[k].time);}
  // 0x35 = 1010 1100 from the least significant bit: start, 1, 0, 1, 0, 1, 1, 0, 0, stop.
  const bit=1/9600,start=edges[1];assert.deepEqual(edges.slice(1).map(t=>Math.round((t-start)/bit)),[0,1,2,3,4,5,7,9]);
  for(const t of edges.slice(1))assert.ok(Math.abs((t-start)/bit-Math.round((t-start)/bit))<1e-3);
 }
});

test('SoftwareSerial, parseInt and parseFloat, through a level divider',()=>{
 const r=run([board('arduino','U1',{10:'B',11:'A'},`#include <SoftwareSerial.h>\nSoftwareSerial radio(10, 11);\nvoid setup() { Serial.begin(9600); radio.begin(19200); delay(1); radio.print("x=-3.75;"); radio.println(42); }\nvoid loop() { if (radio.available()) Serial.write(radio.read()); }`),
  c('resistor','R1',1000,['A','D']),c('resistor','R2',2000,['D','GND']),board('esp32','U2',{16:'D',17:'B'},`void setup() { Serial2.begin(19200); Serial2.setTimeout(5); }\nvoid loop() { if (Serial2.available()) { float v = Serial2.parseFloat(); int w = Serial2.parseInt(); Serial.print(v, 2); Serial.print(" "); Serial.println(w); Serial2.print(v * 2); delay(2); while (Serial2.available()) Serial2.read(); } }`)],{duration:.03});
 assert.equal(text(r,'U2'),'-3.75 42\n');assert.equal(text(r,'U1'),'-7.50');
});

test('blocks of bytes on pins of choice, and another speed is not understood',()=>{
 const r=run([board('esp32s3','U1',{4:'A'},`uint8_t d[4] = {1, 200, 0, 255};\nvoid setup() { Serial1.begin(1000000, SERIAL_8N1, 5, 4); delay(1); Serial1.write(d, 4); }\nvoid loop() {}`),board('esp32c3','U2',{7:'A'},`uint8_t r[4];\nvoid setup() { Serial1.begin(1000000, SERIAL_8N1, 7, 6); int n = Serial1.readBytes(r, 4); for (int k = 0; k < n; k++) { Serial.print(r[k]); Serial.print(" "); } }\nvoid loop() {}`)],{duration:.003});
 assert.equal(text(r,'U2'),'1 200 0 255 ');
 const bad=run([board('arduinomega','U1',{18:'A'},`void setup() { Serial1.begin(9600); }\nvoid loop() { Serial1.print("hola "); }`),board('pico','U2',{1:'A'},`void setup() { Serial1.begin(19200); }\nvoid loop() { while (Serial1.available()) Serial.write(Serial1.read()); }`)],{duration:.03});
 assert.ok(!text(bad,'U2').includes('hola'));assert.match(bad.readings.U2.meta.warnings.join(),/misma velocidad/);
});

test('a port with nobody on the line leaves its pins alone and takes no time',()=>{
 const r=run([board('arduino','U1',{},`void setup() { Serial.begin(300); for (int k = 0; k < 50; k++) Serial.println(k); Serial.print(millis()); }\nvoid loop() {}`)]);
 assert.ok(text(r,'U1').endsWith('49\n0'));assert.equal(r.readings.U1.meta.pins[1].mode,'INPUT');
 // With somebody there the buffer fills up, and the program waits.
 const busy=run([board('arduino','U1',{1:'TX'},`void setup() { Serial.begin(9600); for (int k = 0; k < 30; k++) Serial.print("1234567890"); }\nvoid loop() { }`),c('resistor','R1',1e4,['TX','GND'])],{duration:.01});
 assert.ok(text(busy,'U1').length<100);
 assert.throws(()=>compileSketch('void setup() { Serial1.begin(9600); }\nvoid loop() {}','arduino'),/no tiene Serial1/);
});
test('a loop that only waits does not spend its instructions, and misses nothing',()=>{
 // The same program with and without something that keeps it busy has to do the same.
 const body=extra=>`int last = 0, count = 0; unsigned long t = 0;\nvoid setup() { pinMode(8, OUTPUT); Serial.begin(9600); }\nvoid loop() { ${extra} int now = digitalRead(2); if (now != last) { last = now; count++; digitalWrite(8, now); } if (millis() - t >= 5) { t = millis(); Serial.print(count); Serial.print(" "); } }`;
 const out=['','static int turns = 0; turns++;'].map(extra=>text(run([c('clock','CK',5,['K','GND'],{frequency:400}),board('arduino','U1',{2:'K'},body(extra))],{duration:.03,steps:600}),'U1'));
 assert.equal(out[0],out[1]);assert.match(out[0],/^\d+ \d+ \d+ \d+ \d+/);
});
test('pins chosen with setRX and setTX, and reading up to a mark',()=>{
 const r=run([board('pico','U1',{12:'A'},`void setup() { Serial1.setTX(12); Serial1.setRX(13); Serial1.begin(38400); delay(1); Serial1.print("AB;CDE"); }\nvoid loop() {}`),
  board('pico','U2',{9:'A'},`uint8_t b[8];\nvoid setup() { Serial2.setRX(9); Serial2.setTX(8); Serial2.begin(38400); Serial2.setTimeout(5); int n = Serial2.readBytesUntil(';', b, 8); Serial.print(n); Serial.write(b, n); int next = Serial2.peek(); if (next < 0) { delay(1); next = Serial2.peek(); } Serial.print((char)next); n = Serial2.readBytes(b, 8); Serial.print(n); }\nvoid loop() {}`)]);
 assert.equal(text(r,'U2'),'2ABC3');
});
