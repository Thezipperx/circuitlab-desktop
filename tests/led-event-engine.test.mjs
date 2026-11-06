import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {simulate,topology,checkCircuit} from '../dist/engine.mjs';
import {validateProject} from '../dist/project.mjs';

const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}; tolerance ${t}`);
function network(name){
 const p={version:1,id:'ws-events-'+name,name,components:[],wires:[]},nets=new Map(),declared=[];
 const add=(type,names,extra={})=>{const j=p.components.length,c=makeComponent(type,1000+j*1200,500+j*250,p.components);Object.assign(c,{id:'c'+j},extra);p.components.push(c);assert.equal(names.length,pins(c).length);
  pins(c).forEach((point,i)=>{const name=names[i];if(!nets.has(name))nets.set(name,-100-nets.size*100);const x=c.x+(point.x<c.x?-1:1)*(250+i*20),y=nets.get(name);p.wires.push({id:'w'+j+'_'+i,points:[point,{x,y:point.y},{x,y},{x:0,y}]});declared.push([c.id,i,name]);});return c;};
 const verify=()=>{const t=topology(p),seen=new Map();for(const [id,pin,name]of declared){if(seen.has(name))assert.equal(t.cp[id][pin],seen.get(name),name);else seen.set(name,t.cp[id][pin]);}assert.equal(new Set(seen.values()).size,nets.size);validateProject(p);};return {p,add,verify};
}
function fixture({count=1,rgb=[128,25,190],base=0,attenuate=false,capacitance=0,interval=.1}={}){
 const f=network('strip-'+count);if(base)f.add('dc',['g','reference'],{value:base});const supply=f.add('dc',['v','g'],{value:5}),controller=f.add('wscontroller',['v','g','data'],{ledCount:count,pattern:0,red:rgb[0],green:rgb[1],blue:rgb[2],frameInterval:interval});
 const input=attenuate||capacitance?'din':'data';if(input==='din')f.add('resistor',['data','din'],{value:attenuate?2000:100});if(attenuate)f.add('resistor',['din','g'],{value:1000});if(capacitance)f.add('capacitor',['din','g'],{value:capacitance});const strip=f.add('ws2812',['v',input,'g','tail'],{ledCount:count});f.add('ground',[base?'reference':'g']);f.verify();return {...f,supply,controller,strip,rgb};
}
const options={mode:'transient',faults:false};
const colors=(f,result)=>result.state.devices[f.strip.id].latchedPixelColors;
function conservative(result){for(const row of result.series.filter(s=>!s.synthetic)){const k=Array(result.topology.nodes.length).fill(0);let power=0;
 for(const [id,r]of Object.entries(row.readings)){assert.ok([r.voltage,r.current,r.power,...r.pinVoltages,...r.terminalCurrents].every(Number.isFinite));near(r.terminalCurrents.reduce((a,b)=>a+b,0)+(r.referenceCurrent||0),0,1e-9);result.topology.cp[id].forEach((node,pin)=>{if(node>=0)k[node]+=r.terminalCurrents[pin];});power+=r.power;}for(const i of k)near(i,0,1e-7);near(power,0,1e-6);
}}
function captureSlices(f,{duration,steps},slices,initial=null){let result=initial;for(let i=0;i<slices;i++)result=simulate(f.p,{...options,duration,steps,initialState:result&&JSON.parse(JSON.stringify(result.state))});return result;}

test('WS event source sends GRB through a solved network before coarse visible samples, and latches only after reset',()=>{
 for(const rgb of [[0,0,0],[255,0,0],[0,255,0],[0,0,255],[255,255,255],[128,25,190]]){const f=fixture({rgb}),result=simulate(f.p,{...options,duration:.001,steps:2});assert.equal(result.series.length,3);assert.equal(result.series[0].synthetic,true);
  assert.deepEqual(result.series[1].readings[f.strip.id].pixelColors,[[0,0,0]]);assert.deepEqual(colors(f,result),[rgb]);assert.equal(result.readings[f.strip.id].frames,1);assert.equal(result.readings[f.strip.id].protocolError,null);assert.ok(result.protocol.internalSteps>48);assert.ok(result.protocol.internalSteps<200);assert.equal(result.state.timeGrid.dt,.0005);conservative(result);
  near(result.readings[f.strip.id].totalCurrent,.0006+.012*rgb.reduce((a,b)=>a+b,0)/255,1e-8);
 }
});
test('WS coarse capture and fine JSON slices preserve the same resistive frame and shifted ground',()=>{
 for(const base of [0,7]){const f=fixture({count:4,base}),coarse=simulate(f.p,{...options,duration:.001,steps:2}),fine=captureSlices(f,{duration:.0001,steps:1000},10);assert.deepEqual(colors(f,coarse),Array.from({length:4},()=>f.rgb));assert.deepEqual(colors(f,fine),colors(f,coarse));assert.equal(fine.readings[f.strip.id].frames,coarse.readings[f.strip.id].frames);near(fine.readings[f.strip.id].totalCurrent,coarse.readings[f.strip.id].totalCurrent);conservative(coarse);conservative(fine);}
});
test('WS maximum 120-pixel frame stays bounded and equivalent under reversed component order',()=>{
 const f=fixture({count:120,rgb:[255,128,0]}),run={...options,duration:.005,steps:2},result=simulate(f.p,run);assert.equal(result.series.length,3);assert.deepEqual(colors(f,result),Array.from({length:120},()=>f.rgb));assert.equal(result.readings[f.strip.id].frames,1);assert.ok(result.protocol.internalSteps>11000&&result.protocol.internalSteps<13000);conservative(result);
 f.p.components.reverse();const reverse=simulate(f.p,run);assert.deepEqual(reverse.state.devices,result.state.devices);for(const c of f.p.components){near(reverse.readings[c.id].voltage,result.readings[c.id].voltage);near(reverse.readings[c.id].current,result.readings[c.id].current);}conservative(reverse);
});
test('WS DOUT forwards actual electrical tail words to a second powered strip through two frames',()=>{
 const f=network('cascade');f.add('dc',['v','g'],{value:5});f.add('wscontroller',['v','g','data'],{ledCount:2,pattern:1,red:128,green:25,blue:190,frameInterval:.002});const first=f.add('ws2812',['v','data','g','next'],{ledCount:1}),second=f.add('ws2812',['v','next','g','tail'],{ledCount:1});f.add('ground',['g']);f.verify();assert.deepEqual(checkCircuit(f.p),[]);
 const run={...options,duration:.0032,steps:8},result=simulate(f.p,run);assert.deepEqual(result.state.devices[first.id].latchedPixelColors,[[0,0,0]]);assert.deepEqual(result.state.devices[second.id].latchedPixelColors,[[128,25,190]]);assert.equal(result.readings[first.id].frames,2);assert.equal(result.readings[second.id].frames,2);conservative(result);
 f.p.components.reverse();const reverse=simulate(f.p,run);assert.deepEqual(reverse.state.devices,result.state.devices);conservative(reverse);
});
test('WS pending words and reset deadlines restore across same-dt JSON partitions without duplicated frames',()=>{
 const f=fixture({count:120}),full=simulate(f.p,{...options,duration:.0078125,steps:500}),first=simulate(f.p,{...options,duration:.00390625,steps:250});assert.equal(first.readings[f.strip.id].frames,0);assert.ok(first.readings[f.strip.id].bitsReceived>0);
 const last=simulate(f.p,{...options,duration:.00390625,steps:250,initialState:JSON.parse(JSON.stringify(first.state))});assert.deepEqual(last.state,full.state);assert.deepEqual(colors(f,last),Array.from({length:120},()=>f.rgb));assert.equal(last.readings[f.strip.id].frames,1);for(let i=1;i<last.series.length;i++)assert.deepEqual(last.series[i],full.series[250+i]);conservative(last);
});
test('WS length edits restart the transmitter and receiver safely while keeping all existing terminal connections',()=>{
 const f=fixture(),first=simulate(f.p,{...options,duration:.001,steps:2}),before=pins(f.strip);f.controller.ledCount=6;f.strip.ledCount=6;assert.deepEqual(pins(f.strip),before);f.verify();const result=simulate(f.p,{...options,duration:.003,steps:4,initialState:JSON.parse(JSON.stringify(first.state))});assert.equal(result.state.devices[f.strip.id].ledCount,6);assert.deepEqual(colors(f,result),Array.from({length:6},()=>f.rgb));assert.equal(result.readings[f.strip.id].frames,1);assert.equal(result.readings[f.strip.id].protocolError,null);conservative(result);
});
test('WS attenuated DIN is rejected electrically and an initial constant HIGH cannot invent a received edge',()=>{
 const f=fixture({attenuate:true}),result=simulate(f.p,{...options,duration:.001,steps:2});assert.deepEqual(colors(f,result),[[0,0,0]]);assert.equal(result.readings[f.strip.id].frames,0);conservative(result);
 const direct=network('initial-high');direct.add('dc',['v','g'],{value:5});const ws=direct.add('ws2812',['v','v','g','tail'],{ledCount:1});direct.add('ground',['g']);direct.verify();const high=simulate(direct.p,{...options,duration:.001,steps:2});assert.equal(high.readings[ws.id].bitsReceived,0);assert.equal(high.readings[ws.id].frames,0);assert.deepEqual(high.state.devices[ws.id].latchedPixelColors,[[0,0,0]]);conservative(high);
});
test('WS DC does not send a frame; power loss clears visible light and a later powered capture starts a new frame',()=>{
 const f=fixture(),dc=simulate(f.p,{mode:'dc',faults:false});assert.equal(dc.series.length,1);assert.equal(dc.readings[f.strip.id].frames,0);assert.equal(dc.protocol,undefined);assert.deepEqual(colors(f,dc),[[0,0,0]]);conservative(dc);
 const first=simulate(f.p,{...options,duration:.001,steps:2});f.supply.value=0;const off=simulate(f.p,{...options,duration:.001,steps:2,initialState:JSON.parse(JSON.stringify(first.state))});assert.equal(off.readings[f.strip.id].powered,false);assert.deepEqual(off.readings[f.strip.id].pixelColors,[[0,0,0]]);near(off.readings[f.strip.id].totalCurrent,0);conservative(off);
 f.supply.value=5;const restored=simulate(f.p,{...options,duration:.002,steps:4,initialState:JSON.parse(JSON.stringify(off.state))});assert.deepEqual(colors(f,restored),[f.rgb]);assert.equal(restored.readings[f.strip.id].powered,true);conservative(restored);
});
test('WS external DIN capacitance is resolved with physical substeps instead of charging through a whole previous LOW',()=>{
 const f=fixture({rgb:[255,0,0],capacitance:1e-10}),result=simulate(f.p,{...options,duration:.001,steps:2});assert.deepEqual(colors(f,result),[f.rgb]);assert.equal(result.protocol.reactiveStep,50e-9);assert.match(result.warnings.join('\n'),/50 ns/);conservative(result);
 for(const steps of [1000,2000]){const seed=simulate(f.p,{...options,duration:.00029,steps:2}),data=captureSlices(f,{duration:.00001,steps},8,seed),fine=simulate(f.p,{...options,duration:.00063,steps:2,initialState:JSON.parse(JSON.stringify(data.state))});assert.deepEqual(colors(f,fine),colors(f,result));assert.equal(fine.readings[f.strip.id].frames,result.readings[f.strip.id].frames);conservative(data);conservative(fine);}
 const slow=fixture({capacitance:1e-6}),invalid=simulate(slow.p,{...options,duration:.001,steps:2});assert.deepEqual(colors(slow,invalid),[[0,0,0]]);assert.equal(invalid.readings[slow.strip.id].frames,0);conservative(invalid);
});
test('WS hidden intervals advance RL storage by actual elapsed time rather than a repeated coarse output dt',()=>{
 const f=fixture();f.add('resistor',['v','coil'],{value:100});const coil=f.add('inductor',['coil','g'],{value:1});f.verify();const result=simulate(f.p,{...options,duration:.001,steps:2}),current=result.readings[coil.id].current,analytic=.05*(1-Math.exp(-.001/.01));assert.ok(current>.0044&&current<=analytic,`${current} should approach ${analytic} from below with implicit Euler`);assert.deepEqual(colors(f,result),[f.rgb]);conservative(result);
});
test('WS excessive frame frequency fails within the internal budget instead of silently losing data',{timeout:30000},()=>{
 const f=fixture({rgb:[0,0,0],interval:.001});assert.throws(()=>simulate(f.p,{...options,duration:1.2,steps:2}),/100 000 pasos internos.*duración de captura/);
});
test('WS production Worker preserves pending protocol state through structured clone',{timeout:20000},async()=>{
 const url=new URL('../dist/simulation-worker.mjs',import.meta.url).href,worker=new Worker(`const {parentPort}=require('node:worker_threads');globalThis.self={postMessage:value=>parentPort.postMessage(value)};import(${JSON.stringify(url)}).then(()=>{parentPort.on('message',data=>self.onmessage({data}));parentPort.postMessage('ready')})`,{eval:true});
 try{await once(worker,'message');const f=fixture({count:8}),run={...options,duration:.001,steps:2},expected=simulate(f.p,run),reply=once(worker,'message');delete expected.topology.index;worker.postMessage({id:1,project:f.p,options:run});const [message]=await reply;assert.equal(message.error,undefined);assert.deepEqual(message.result,structuredClone(expected));conservative(message.result);}
 finally{await worker.terminate();}
});
test('LED ERC permits an unused WS DOUT and unused RGB returns but requires actual power and data wiring',()=>{
 const ws=fixture();assert.deepEqual(checkCircuit(ws.p),[]);const f=network('rgb-erc');f.add('dc',['v','g'],{value:12});const rgb=f.add('rgbstrip',['v','g','green','blue']);f.add('ground',['g']);f.verify();f.p.wires=f.p.wires.filter(w=>!['w1_2','w1_3'].includes(w.id));assert.deepEqual(checkCircuit(f.p),[]);
 f.p.wires=f.p.wires.filter(w=>w.id!=='w1_1');assert.ok(checkCircuit(f.p).some(i=>i.message.startsWith(rgb.ref+': terminal 2')));
});
test('WS external-data resolution warning remains visible when an unrelated transmitter is elsewhere in the project',()=>{
 const f=network('unrelated-source');f.add('dc',['v','g'],{value:5});f.add('wscontroller',['v','g','elsewhere'],{ledCount:1});const ws=f.add('ws2812',['v','g','g','tail'],{ledCount:1});f.add('ground',['g']);f.verify();const result=simulate(f.p,{...options,duration:.001,steps:2});assert.match(result.readings[ws.id].warnings.join('\n'),/datos externos.*100 ns/);assert.equal(result.readings[ws.id].frames,0);assert.deepEqual(result.state.devices[ws.id].latchedPixelColors,[[0,0,0]]);conservative(result);
});
