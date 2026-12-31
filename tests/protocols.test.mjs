// The bytes of a bus, read from its waves: from ones made by hand, whose content is known, and from those that the chips and the
// boards of the simulator make.
import test from 'node:test';import assert from 'node:assert/strict';
import {decode,decodedRows,textOfLane,levelsOf,levelAt,baudOf,normalizeDecoder,frameTexts,valueText,letterOf,decodeUart} from '../dist/protocols.mjs';
import {findBuses} from '../dist/bus-finder.mjs';import {loadExample} from '../dist/examples.mjs';import {simulate} from '../dist/engine.mjs';import {choiceSignal,signalValues} from '../dist/net-ui.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';import {validateProject} from '../dist/project.mjs';import {normalizeSimulation} from '../dist/settings.mjs';
// ---- waves made by hand ----
class Wave{
 constructor(level=5){this.t=[0];this.v=[level];}
 at(time,level,edge=1e-9){this.t.push(time,time+edge);this.v.push(this.v.at(-1),level);return this;}
 end(time){this.t.push(time);this.v.push(this.v.at(-1));return this;}
 value(time){let i=this.t.length-1;while(i>0&&this.t[i]>time)i--;const j=Math.min(i+1,this.t.length-1);return this.t[j]===this.t[i]?this.v[i]:this.v[i]+(this.v[j]-this.v[i])*Math.max(0,Math.min(1,(time-this.t[i])/(this.t[j]-this.t[i])));}
}
/** The channels of an oscilloscope: all of them have a value at each instant in which one changes. */
const together=waves=>{const times=[...new Set(Object.values(waves).flatMap(w=>w.t))].sort((a,b)=>a-b);return [times,Object.fromEntries(Object.entries(waves).map(([k,w])=>[k,times.map(t=>w.value(t))]))];};
function serial(bytes,baud,{t0=1e-3,gap=0,parity='none',bits=8,stop=1,inverted=false,high=5,edge}={}){
 const w=new Wave(inverted?0:high),bit=1/baud;let at=t0;
 for(const n of bytes){const list=[0,...Array.from({length:bits},(_,k)=>n>>k&1)],ones=list.reduce((a,b)=>a+b,0);if(parity!=='none')list.push(parity==='even'?ones&1:1-(ones&1));for(let k=0;k<stop;k++)list.push(1);for(const x of list){w.at(at,(x!==0)!==inverted?high:0,edge);at+=bit;}at+=gap;}
 return w.end(at+20*bit);
}
const codes=text=>[...text].map(c=>c.charCodeAt(0)),uart=(w,more={})=>decode({protocol:'uart',lines:{tx:'A'},...more},w.t,{A:w.v});

test('UART: the text comes out with its speed, at any speed and with any level',()=>{
 for(const baud of [300,9600,19200,115200,12345,1e6])for(const text of ['Hola mundo\r\n','f','U','3','fff','\x00\xff\x80\x01','x'.repeat(40)]){
  const r=uart(serial(codes(text),baud,{t0:20/baud,high:baud>1e5?3.3:5,edge:.02/baud}));assert.deepEqual(r.lanes[0].frames.map(f=>f.value),codes(text),`${JSON.stringify(text)} a ${baud}`);assert.ok(Math.abs(r.baud/baud-1)<.01,`${r.baud} en lugar de ${baud}`);assert.ok(r.lanes[0].frames.every(f=>!f.error));
 }
});
test('UART: parity, bits, stop bits and inverted lines, each one with its errors',()=>{
 for(const parity of ['even','odd'])for(const bits of [5,7,8,9])for(const stop of [1,2]){const values=[1,2,21,30].concat(bits>8?[300,511]:[]),r=uart(serial(values,9600,{parity,bits,stop}),{parity,bits,stop,baud:9600});assert.deepEqual(r.lanes[0].frames.map(f=>[f.value,f.error]),values.map(v=>[v,undefined]));}
 const wrong=uart(serial(codes('AB'),9600,{parity:'even'}),{parity:'odd',baud:9600});assert.deepEqual(wrong.lanes[0].frames.map(f=>f.error),['paridad','paridad']);assert.match(wrong.notes.join(),/Muchos bytes no cierran/);
 assert.equal(textOfLane(uart(serial(codes('RS232'),9600,{inverted:true}),{inverted:true}).lanes[0]),'RS232');
 // A line that stays at zero is a break, and what comes after is read as usual.
 const w=serial(codes('A'),9600);const from=w.t.at(-1);w.at(from,0).at(from+30/9600,5);for(const [k,x]of [0,0,1,0,0,0,0,1,0,1].entries())w.at(from+(40+k)/9600,x*5);w.end(from+70/9600);
 assert.deepEqual(uart(w,{baud:9600}).lanes[0].frames.map(f=>[f.kind,f.value]),[['data',65],['break',0],['data',66]]);
});
test('UART: a capture that starts in the middle of a byte finds where they begin, and one that ends there does not make it up',()=>{
 const text='El veloz murcielago',w=serial(codes(text),9600,{t0:1e-3}),cut=1e-3+3.4/9600,first=w.t.findIndex(t=>t>cut),r=decode({protocol:'uart',baud:9600,lines:{tx:'A'}},w.t.slice(first).map(t=>t),{A:w.v.slice(first)});
 assert.ok(text.endsWith(textOfLane(r.lanes[0])));assert.ok(r.lanes[0].frames.length>=text.length-3,String(r.lanes[0].frames.length));
 const late=w.t.findIndex(t=>t>1e-3+54.2/9600),short=decode({protocol:'uart',baud:9600,lines:{tx:'A'}},w.t.slice(0,late),{A:w.v.slice(0,late)});assert.equal(textOfLane(short.lanes[0]),text.slice(0,5));
});
test('a noisy or slow edge is one edge, and a flat line has none',()=>{
 const t=Array.from({length:400},(_,i)=>i*1e-6),v=t.map((_,i)=>(i%100<50?0:5)+.35*Math.sin(i*2.1)),l=levelsOf(t,v);assert.equal(l.edges.length,7);assert.equal(levelAt(l,60e-6),true);assert.equal(levelAt(l,20e-6),false);
 assert.equal(levelsOf([0,1],[5,5]).still,true);assert.equal(levelsOf([0,1],[5,5]).level,true);assert.equal(levelsOf([0,1,2],[0,.01,0]).edges.length,0);assert.equal(levelsOf([0,1,2],[0,.01,0],{threshold:.005}).edges.length,2);
 assert.match(uart(new Wave().end(1)).notes[0],/no cambia/);
});
// ---- I²C and SPI by hand ----
function i2c(list,{half=5e-6,skew=0}={}){
 const scl=new Wave(),sda=new Wave();let t=2*half;const bit=b=>{scl.at(t,0);sda.at(t+skew,b?5:0);t+=half;scl.at(t,5);t+=half;};
 for(const x of list){if(x==='S'){sda.at(t,0);t+=half;}else if(x==='Sr'){bit(1);sda.at(t,0);t+=half;}else if(x==='P'){scl.at(t,0);sda.at(t+skew,0);t+=half;scl.at(t,5);t+=half;sda.at(t,5);t+=half;}else{const [v,ack]=x;for(let k=7;k>=0;k--)bit(v>>k&1);bit(ack?0:1);}}
 return together({A:scl.end(t+half),B:sda.end(t+half)});
}
const bus=([t,s],more={})=>decode({protocol:'i2c',lines:{scl:'A',sda:'B'},...more},t,s).lanes[0].frames;
test('I²C: addresses, data, acknowledges and restarts, even with the data changing together with the clock',()=>{
 for(const skew of [0,5e-7,-1e-9]){
  const f=bus(i2c(['S',[0xA0,1],[0x12,1],'Sr',[0xA1,1],[0x55,1],[0xFF,0],'P','S',[0x46,0],'P'],{skew}));
  assert.deepEqual(f.map(q=>q.kind),['start','address','data','restart','address','data','data','stop','start','address','stop'],'skew '+skew);
  assert.deepEqual(f.filter(q=>q.value!==undefined).map(q=>[q.value,q.read,q.ack]),[[0x50,false,true],[0x12,undefined,true],[0x50,true,true],[0x55,undefined,true],[0xFF,undefined,false],[0x23,false,false]]);
 }
 const rows=decodedRows({lanes:[{name:'I²C',frames:bus(i2c(['S',[0x46,0],'P','S',[0xA1,1],[7,0],'P']))}]});assert.match(rows[1].detail,/nadie respondió/);assert.match(rows.find(r=>r.hex==='0x07').detail,/último que pide/);
});
test('SPI: the four modes, both orders, with selection and without it',()=>{
 const make=(words,{mode=0,bits=8,order='msb',cs=true,gap=0}={})=>{const idle=mode>1?5:0,sck=new Wave(idle),out=new Wave(0),back=new Wave(0),sel=new Wave(5),h=1e-6;let t=4*h;if(cs)sel.at(t,0);t+=h;
  for(const [a,b]of words){for(let k=0;k<bits;k++){const n=order==='msb'?bits-1-k:k;if(mode%2===0){out.at(t,a>>>n&1?5:0);back.at(t,b>>>n&1?5:0);t+=h;sck.at(t,5-idle);t+=h;sck.at(t,idle);}else{sck.at(t,5-idle);out.at(t,a>>>n&1?5:0);back.at(t,b>>>n&1?5:0);t+=h;sck.at(t,idle);t+=h;}}t+=gap;}
  t+=h;if(cs)sel.at(t,5);return together({A:sck.end(t+4*h),B:out.end(t+4*h),C:back.end(t+4*h),D:sel.end(t+4*h)});};
 const words=[[0x9F,0],[0,0xC2],[0x31,0x7A]];for(const mode of [0,1,2,3])for(const order of ['msb','lsb'])for(const cs of [true,false]){const [t,s]=make(words,{mode,order,cs}),r=decode({protocol:'spi',mode,order,lines:{sck:'A',mosi:'B',miso:'C',...(cs?{cs:'D'}:{})}},t,s);
  assert.deepEqual(r.lanes.map(l=>l.frames.filter(f=>f.kind==='data').map(f=>f.value)),[words.map(w=>w[0]),words.map(w=>w[1])],`modo ${mode} ${order} ${cs}`);}
 const [t,s]=make([[0xABC,1]],{bits:12}),r=decode({protocol:'spi',bits:12,lines:{sck:'A',mosi:'B',cs:'D'}},t,s);assert.equal(r.lanes[0].frames.find(f=>f.kind==='data').value,0xABC);
 // Half a byte before the selection ends is told as such.
 const [t2,s2]=make([[0xF,0]],{bits:4}),half=decode({protocol:'spi',lines:{sck:'A',mosi:'B',cs:'D'}},t2,s2);assert.equal(half.lanes[0].frames.find(f=>f.kind==='data').error,'incompleto');
});
test('what is missing is asked for, and the settings of a project are checked',()=>{
 assert.match(decode({protocol:'i2c',lines:{scl:'A'}},[0,1],{A:[0,5]}).notes[0],/Falta elegir el canal de SDA/);assert.match(decode({protocol:'spi',lines:{sck:'A'}},[0,1],{A:[0,5]}).notes[0],/MOSI o MISO/);
 assert.equal(normalizeDecoder({protocol:'can'}),null);assert.equal(normalizeDecoder(null),null);const d=normalizeDecoder({protocol:'uart',bits:99,baud:-1,parity:'x',lines:{tx:'Z',rx:'B',otra:'A'},format:'ascii'});assert.deepEqual([d.bits,d.baud,d.parity,d.lines,d.format],[8,'auto','none',{rx:'B'},'ascii']);
 assert.equal(normalizeSimulation({decoder:{protocol:'i2c',lines:{scl:'A',sda:'B'}}}).decoder.protocol,'i2c');assert.equal(normalizeSimulation({}).decoder,undefined);
 assert.deepEqual([valueText(255,8,'hex'),valueText(5,8,'bin'),valueText(65,8,'ascii'),valueText(200,8,'dec'),letterOf(10)],['0xFF','00000101','A','200','LF']);assert.deepEqual(frameTexts({kind:'address',value:0x50,read:true,ack:true},'hex'),['0x50 R ACK','0x50R','0x50']);
});
// ---- the buses of the simulator ----
function readExample(id,protocol,duration=.02){
 const p=loadExample(id),b=findBuses(p).find(b=>b.protocol===protocol);assert.ok(b,id+': '+protocol);const r=simulate(p,{mode:'transient',duration,steps:400,semiconductors:'physical',timestep:'adaptive',captureEvents:true,compactCapture:true}),keys=Object.keys(b.lines),rows=r.series.filter(s=>!s.synthetic);
 return decode({protocol,lines:Object.fromEntries(keys.map((k,i)=>[k,'ABCD'[i]]))},rows.map(s=>s.time),Object.fromEntries(keys.map((k,i)=>['ABCD'[i],signalValues(choiceSignal(b.lines[k]),p,r,rows)])));
}
test('what the chips of the simulator say on their buses',()=>{
 const oled=readExample('component-oled','i2c',.004).lanes[0].frames.filter(f=>f.kind==='data').map(f=>f.value);assert.deepEqual(oled.slice(1,9),[0xAE,0xD5,0x80,0xA8,0x3F,0xD3,0x00,0x40]); // how the datasheet of the SSD1306 starts it
 const memory=readExample('component-spimemory','spi').lanes[0].frames.filter(f=>f.kind==='data').map(f=>f.value);assert.deepEqual(memory.slice(0,3),[0x06,0x02,0x01]); // write enable, and then write at an address
 const sensor=readExample('component-i2ctemp','i2c').lanes[0].frames;assert.deepEqual(sensor.slice(0,3).map(f=>[f.kind,f.value,f.read]),[['start',undefined,undefined],['address',0x48,true],['data',0x19,undefined]]);
 for(const id of ['component-ads1115','component-mcp4725','component-i2ceeprom','component-mpu6050','component-rtc','component-pcf8574','fw-esp-i2c']){const {frames}=readExample(id,'i2c').lanes[0];assert.ok(frames.length>3,id);assert.ok(frames.every(f=>!f.error),id);}
});
test('two boards that talk by their serial ports, and one whose port goes nowhere',()=>{
 const parts=[{ref:'V1',type:'dc',value:5,pins:{'+':'5V','-':'GND'}},{ref:'U1',type:'arduino',firmware:'void setup(){Serial.begin(9600);Serial.print("Hola 123");}void loop(){}',pins:{'5V':'5V',GND:'GND','D1/TX':'DATO'}},{ref:'R1',type:'resistor',value:'10k',pins:['DATO','GND']}],make=list=>{const r=buildProject({name:'x',parts:list});return validateProject(r.project||r);};
 const p=make(parts),b=findBuses(p);assert.deepEqual(b.map(q=>[q.protocol,q.name]),[['uart','U1']]);const r=simulate(p,{mode:'transient',duration:.02,steps:400,semiconductors:'physical',timestep:'adaptive',captureEvents:true,compactCapture:true}),rows=r.series.filter(s=>!s.synthetic),read=decode({protocol:'uart',lines:{tx:'A'}},rows.map(s=>s.time),{A:signalValues(choiceSignal(b[0].lines.tx),p,r,rows)});
 assert.equal(textOfLane(read.lanes[0]),'Hola 123');assert.equal(read.baud,9600);
 const loose=findBuses(make([parts[0],{...parts[1],pins:{'5V':'5V',GND:'GND'}}]));assert.equal(loose.length,0);assert.equal(loose.loose,'U1');
});
