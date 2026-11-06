import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {validateProject,validateProperty} from '../dist/project.mjs';
import {buildLedStrip,controllerDataLevel,controllerPixelColors,nextProtocolEventTime} from '../dist/led-strips.mjs';
import {descriptorCurrents} from '../dist/device-core.mjs';
import {ledStripLayout,stripLights} from '../dist/led-strip-layout.mjs';
import {ledExample} from '../dist/led-examples.mjs';
import {simulate,topology,checkCircuit} from '../dist/engine.mjs';

const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
function sample(c,prior,time,din=0,rail=12,extra={}){const v=[rail,din,0,0];return buildLedStrip(c,{v,acceptedV:v,sampleV:v,prior,dt:1e-7,time,dc:false,protocolEvents:true,...extra});}
const rgbBits=colors=>colors.flatMap(pixel=>pixel.flatMap(byte=>Array.from({length:8},(_,i)=>byte>>(7-i)&1)));
function send(c,colors,{high=5,zero=.25e-6,one=.6e-6,reset=51e-6,rail=12}={}){
 let state=sample(c,{},0,0,rail).next,at=reset;state=sample(c,state,reset,0,rail).next;
 for(const bit of rgbBits(colors)){state=sample(c,state,at,high,rail).next;state=sample(c,state,at+(bit?one:zero),0,rail).next;at+=1.25e-6;}
 const q=sample(c,state,at+reset,0,rail);return q;
}
function network(){const p={version:1,id:'ws2811-network',name:'WS2811',components:[],wires:[]},nets=new Map(),declared=[];
 const add=(type,names,extra={})=>{const j=p.components.length,c={...makeComponent(type,1000+j*1200,500+j*250,p.components),id:'c'+j,...extra};p.components.push(c);
  pins(c).forEach((point,i)=>{const name=names[i];if(!nets.has(name))nets.set(name,-100-nets.size*100);const x=c.x+(point.x<c.x?-1:1)*(250+i*20),y=nets.get(name);p.wires.push({id:'w'+j+'_'+i,points:[point,{x,y:point.y},{x,y},{x:0,y}]});declared.push([c.id,i,name]);});return c;};
 const verify=()=>{validateProject(p);const t=topology(p),seen=new Map();for(const [id,pin,name]of declared){if(seen.has(name))assert.equal(t.cp[id][pin],seen.get(name));else seen.set(name,t.cp[id][pin]);}assert.equal(new Set(seen.values()).size,nets.size);};return {p,add,verify};
}
function conservation(result){for(const row of result.series.filter(s=>!s.synthetic)){const sums=Array(result.topology.nodes.length).fill(0);let power=0;for(const [id,r]of Object.entries(row.readings)){power+=r.power;r.terminalCurrents.forEach((i,j)=>{const n=result.topology.cp[id][j];if(n>=0)sums[n]+=i;});}sums.forEach(i=>near(i,0,1e-7));near(power,0,1e-6);}}

test('WS2811 editable physical LEDs map to groups of three, preserve pins and reject invalid import lengths',()=>{
 const c=makeComponent('ws2811',0,0),original=pins(c);assert.equal(c.ledCount,36);assert.equal(c.value,12);
 for(const n of [3,36,120,360]){c.ledCount=n;assert.deepEqual(pins(c),original);assert.equal(ledStripLayout(c).cells.length,n);assert.equal(validateProject({version:1,id:'count',name:'Count',components:[c],wires:[]}).components[0].ledCount,n);}
 for(const n of [0,1,4,359,361,3.5,Infinity,NaN])assert.throws(()=>validateProperty(c,'ledCount',n));
});

test('WS2811 RGB/MSB pulses latch after 50 µs and color each physical group with constant channel current',()=>{
 for(const colors of [[[255,0,0]],[[0,255,0]],[[0,0,255]],[[128,25,190]],Array.from({length:120},(_,i)=>[i,255-i,i*17%256])]){
  const c={...makeComponent('ws2811',0,0),ledCount:colors.length*3},q=send(c,colors);assert.equal(q.next.frames,1);assert.equal(q.next.error,null);assert.equal(q.next.frameValid,true);assert.deepEqual(q.next.latchedPixelColors,colors);assert.deepEqual(q.meta.pixelColors,colors.flatMap(pixel=>[pixel,pixel,pixel]));assert.equal(q.meta.pixelCount,colors.length);
  const expected=colors.length*.001+colors.flat().reduce((sum,v)=>sum+v/255*.0185,0);near(q.meta.totalCurrent,expected);near(descriptorCurrents(q,[12,0,0,0])[0],expected);assert.match(stripLights(c,{meta:q.meta}),/data-led-light=/);
  const higher=sample(c,q.next,.01,0,13);near(higher.meta.totalCurrent,expected);assert.deepEqual(higher.meta.pixelColors,q.meta.pixelColors);
 }
 const c={...makeComponent('ws2811',0,0),ledCount:3};let q=sample(c,{},0,0);q=sample(c,q.next,49e-6,0);assert.equal(q.next.synced,false);q=sample(c,q.next,50e-6,0);assert.equal(q.next.synced,true);
});

test('WS2811 rejects wrong pulse widths, 12 V DIN, 3.3 V logic and incomplete words',()=>{
 const c={...makeComponent('ws2811',0,0),ledCount:3};
 for(const settings of [{zero:.4e-6},{one:.8e-6},{high:12},{high:3.3}]){const q=send(c,[[128,25,190]],settings);assert.equal(q.next.frames,0);assert.deepEqual(q.meta.pixelColors,[[0,0,0],[0,0,0],[0,0,0]]);}
 let q=sample(c,{},0);q=sample(c,q.next,51e-6,5);q=sample(c,q.next,51.25e-6);q=sample(c,q.next,.001);assert.equal(q.next.frames,0);assert.match(q.next.error,/incompleta/);
 const correct=send(c,[[255,255,255]]);const off=sample(c,correct.next,.01,0,0);assert.equal(off.meta.powered,false);assert.equal(off.meta.totalCurrent,0);assert.equal(off.next.frames,0);
});

test('Transmitter WS2811 profile emits exact RGB timing and preserves sweep byte sequence over a whole cycle',()=>{
 const c={...makeComponent('wscontroller',0,0),protocol:1,pattern:0,ledCount:1,red:128,green:25,blue:190};let at=0;
 rgbBits([[128,25,190]]).forEach((bit,i)=>{const rise=nextProtocolEventTime(c,{},at);near(rise,.0003+i*1.25e-6,1e-12);assert.equal(controllerDataLevel(c,{},rise),true);const fall=nextProtocolEventTime(c,{},rise);near(fall-rise,bit?.6e-6:.25e-6,1e-12);assert.equal(controllerDataLevel(c,{},fall),false);at=fall;});
 c.ledCount=5;c.pattern=1;for(let frame=0;frame<11;frame++){const expected=Array.from({length:5},(_,i)=>i===frame%5?[128,25,190]:[0,0,0]);assert.deepEqual(controllerPixelColors(c,frame),expected);const strip={...makeComponent('ws2811',0,0),ledCount:15},q=send(strip,expected);assert.deepEqual(q.next.latchedPixelColors,expected);}
 assert.throws(()=>validateProperty(c,'protocol',2));
});

test('WS2811 DOUT supplies a 5 V tail, and cascaded 12 V strips decode independent groups regardless of order',()=>{
 const c={...makeComponent('ws2811',0,0),ledCount:3},prior={...sample(c,{},0).next,powered:true,synced:true,bitsReceived:24},d=buildLedStrip(c,{v:[12,5,0,5*1000/1025],sampleV:[12,5,0,0],acceptedV:[12,5,0,0],prior,dt:1e-9,time:.001,dc:false,holdSequential:true,protocolEvents:true});
 const currents=descriptorCurrents(d,[12,5,0,5*1000/1025]);near(currents[3],-5/1025);near(currents.reduce((a,b)=>a+b,0),0);assert.equal(d.meta.doutEnabled,true);
 const f=network();f.add('dc',['rail','g'],{value:12});f.add('dc',['logic','g'],{value:5});f.add('wscontroller',['logic','g','data'],{protocol:1,ledCount:2,pattern:1,red:128,green:25,blue:190,frameInterval:.002});const a=f.add('ws2811',['rail','data','g','next'],{ledCount:3}),b=f.add('ws2811',['rail','next','g','tail'],{ledCount:3});f.add('ground',['g']);f.verify();assert.deepEqual(checkCircuit(f.p),[]);
 const options={mode:'transient',duration:.0032,steps:8,faults:false},r=simulate(f.p,options);assert.deepEqual(r.state.devices[a.id].latchedPixelColors,[[0,0,0]]);assert.deepEqual(r.state.devices[b.id].latchedPixelColors,[[128,25,190]]);assert.equal(r.readings[b.id].frames,2);conservation(r);
 f.p.components.reverse();const reversed=simulate(f.p,options);assert.deepEqual(reversed.state.devices,r.state.devices);conservation(reversed);
});

test('WS2811 complete example uses separate 12 V/5 V rails, JSON resumes and conserved currents',()=>{
 const p=validateProject(JSON.parse(JSON.stringify(ledExample('component-ws2811'))));assert.deepEqual(checkCircuit(p),[]);const strip=p.components.find(c=>c.type==='ws2811'),options={mode:'transient',duration:.052,steps:104,faults:true},r=simulate(p,options);assert.equal(r.readings[strip.id].frames,2);assert.deepEqual(r.readings[strip.id].pixelColors.flatMap((rgb,i)=>rgb.some(Boolean)?[i]:[]),[3,4,5]);conservation(r);
 const resumed=simulate(p,{...options,initialState:JSON.parse(JSON.stringify(r.state))});assert.equal(resumed.readings[strip.id].frames,3);assert.deepEqual(resumed.readings[strip.id].pixelColors.flatMap((rgb,i)=>rgb.some(Boolean)?[i]:[]),[6,7,8]);assert.ok(Object.values(resumed.readings).every(q=>!q.effect.failed));conservation(resumed);
});
