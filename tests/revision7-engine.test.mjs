import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {loadExample} from '../dist/examples.mjs';
import {simulate,topology} from '../dist/engine.mjs';
import {boardPins,boardSpecs} from '../dist/mcu-board.mjs';
import {validateProject} from '../dist/project.mjs';

const near=(actual,expected,tolerance=1e-7)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${actual} != ${expected}; tolerance ${tolerance}`);
function network(name){
 const p={version:1,id:'r7-'+name,name,components:[],wires:[]},nets=new Map(),declared=[];
 const add=(type,names,value,extra={})=>{const j=p.components.length,c=makeComponent(type,1000+j*1200,500+j*250,p.components);Object.assign(c,{id:'c'+j},value===undefined?{}:{value},extra);p.components.push(c);
  assert.equal(names.length,pins(c).length);pins(c).forEach((point,i)=>{const name=names[i];if(!nets.has(name))nets.set(name,-100-nets.size*100);const x=c.x+(point.x<c.x?-1:1)*(250+i*20),y=nets.get(name);p.wires.push({id:'w'+j+'_'+i,points:[point,{x,y:point.y},{x,y},{x:0,y}]});declared.push([c.id,i,name]);});return c;};
 const verify=()=>{const t=topology(p),seen=new Map();for(const [id,pin,name]of declared){if(seen.has(name))assert.equal(t.cp[id][pin],seen.get(name),name);else seen.set(name,t.cp[id][pin]);}assert.equal(new Set(seen.values()).size,nets.size);};
 return {p,add,verify};
}
function conserved(result){
 for(const sample of result.series.filter(row=>!row.synthetic)){
  const currents=Array(result.topology.nodes.length).fill(0);let power=0;
  for(const [id,r]of Object.entries(sample.readings)){assert.ok([r.voltage,r.current,r.power,...r.pinVoltages,...r.terminalCurrents].every(Number.isFinite));near(r.terminalCurrents.reduce((sum,i)=>sum+i,0)+(r.referenceCurrent||0),0,1e-8);power+=r.power;
   result.topology.cp[id].forEach((node,pin)=>{if(node>=0)currents[node]+=r.terminalCurrents[pin];});}
  for(const i of currents)near(i,0,1e-6);near(power,0,1e-5);
 }
}
function relayMeter(voltage=12){const f=network('relay-meter');f.add('dc',['coil','g'],voltage);const chip=f.add('relay',['coil','g','a','b','c'],12);const meter=f.add('ohmmeter',['a','g']);f.add('resistor',['b','g'],1000);f.add('resistor',['c','g'],2200);f.add('ground',['g']);f.verify();return {...f,chip,meter};}
function optoMeter(voltage){const f=network('opto-meter');f.add('dc',['led','g'],voltage);const chip=f.add('optocoupler',['led','g','a','g'],100);const meter=f.add('ohmmeter',['a','g']);f.add('resistor',['a','g'],1000);f.add('ground',['g']);f.verify();return {...f,chip,meter};}
function relayOscillator(){const f=network('relay-oscillator');f.add('dc',['v','g'],12);const chip=f.add('relay',['coil','g','v','coil','off'],12);f.add('resistor',['off','g'],1000);f.add('ground',['g']);f.verify();return {...f,chip};}
const dc={mode:'dc',faults:false};

test('R7 resistance measurement respects isolated relay coil/contact circuits at both coil polarities',()=>{
 for(const voltage of [-12,0,5,12])for(const reverse of [false,true]){const f=relayMeter(voltage);if(reverse)f.p.components.reverse();const result=simulate(f.p,dc),r=result.readings[f.meter.id];assert.equal(r.valid,true);near(r.resistance,result.readings[f.chip.id].closed?2200.05:1000.05,.001);conserved(result);}
});
test('R7 DIP pairs remain independent for every contact mask while another pair is powered',()=>{
 for(let mask=0;mask<8;mask++){const f=network('dip-meter');f.add('dc',['supply','g'],5);f.add('dip',['supply','g','a','g','b','g'],mask);const meter=f.add('ohmmeter',['a','g']);f.add('resistor',['a','g'],1000);f.add('ground',['g']);f.verify();const result=simulate(f.p,dc),r=result.readings[meter.id];assert.equal(r.valid,true);near(r.resistance,mask&2?1/(1/1000+1/.05):1000,.001);conserved(result);}
});
test('R7 optically controlled current invalidates V/I resistance without electrically joining its input domain',()=>{
 for(const voltage of [0,1.1,1.2025,1.205])for(const reverse of [false,true]){const f=optoMeter(voltage);if(reverse)f.p.components.reverse();const result=simulate(f.p,dc),meter=result.readings[f.meter.id],opto=result.readings[f.chip.id];assert.equal(meter.valid,voltage<=1.2);if(voltage<=1.2)near(meter.resistance,1000,.001);else {assert.equal(meter.resistance,null);assert.match(meter.reason,/Red energizada/);}
  // This is a controlled sink, not a resistor. Half the 1 mA instrument
  // current is diverted at 1.2025 V, although the actual resistor stays 1 kΩ.
  if(voltage===1.2025){near(opto.collectorCurrent,.0005,1e-10);near(meter.voltage,.5,1e-6);}conserved(result);
 }
});
test('R7 optocoupler below LED threshold cannot generate collector energy; loaded CTR matches scalar KCL',()=>{
 for(const ctr of [25,100,250])for(const input of [-1,0,.1,1.1,1.2-1e-9,1.2,1.2+1e-9,1.2025,1.21,2]){const f=network('opto-subthreshold');f.add('dc',['input','g'],input);f.add('dc',['rail','g'],5);f.add('resistor',['rail','collector'],1000);const chip=f.add('optocoupler',['input','g','collector','g'],ctr);f.add('ground',['g']);f.verify();const result=simulate(f.p,dc),read=result.readings[chip.id],target=Math.max(0,(input-1.2)/5)*ctr/100;
  // Independent load-line intersection: passive collector leakage plus the
  // smaller of LED-controlled current and saturation conductance times VCE.
  let low=0,high=5;for(let j=0;j<80;j++){const v=(low+high)/2,residual=(5-v)/1000-Math.min(target,2*v)-v*1e-10;if(residual>0)low=v;else high=v;}near(read.voltage,(low+high)/2,1e-6);near(read.current,(5-read.voltage)/1000,1e-8);assert.equal(read.active,input>1.2);assert.ok(read.current>=-1e-12);conserved(result);
 }
});
test('R7 another ohmmeter is an interfering test-current source, while separate shared-GND meters remain valid',()=>{
 for(const shared of [false,true]){const f=network('two-meters'),a=f.add('ohmmeter',['a','g']),b=f.add('ohmmeter',[shared?'a':'b','g']);f.add('resistor',['a','g'],1000);if(!shared)f.add('resistor',['b','g'],2200);f.add('ground',['g']);f.verify();const result=simulate(f.p,dc);
  for(const c of [a,b])assert.equal(result.readings[c.id].valid,!shared);
  if(shared){near(result.readings[a.id].voltage,2,1e-7);assert.equal(result.readings[a.id].resistance,null);}else{near(result.readings[a.id].resistance,1000,.001);near(result.readings[b.id].resistance,2200,.001);}conserved(result);
 }
});
test('R7 transformer DC winding isolation permits secondary resistance, but transferred AC rejects an energized measurement',()=>{
 for(const coupling of [0,.999])for(const mode of ['dc','transient']){const f=network('transformer-meter');f.add(mode==='dc'?'dc':'ac',['primary','g'],12,{frequency:50});const chip=f.add('transformer',['primary','g','secondary','g'],10,{coupling});const meter=f.add('ohmmeter',['secondary','g']);f.add('resistor',['secondary','g'],1000);f.add('ground',['g']);f.verify();const result=simulate(f.p,{...dc,mode,duration:.01,steps:100});
  if(mode==='dc') {assert.equal(result.readings[meter.id].valid,true);near(result.readings[meter.id].resistance,1000/1001,1e-7);}else if(coupling>0)assert.equal(result.readings[meter.id].valid,false);conserved(result);assert.ok(result.readings[chip.id].meta);
 }
});
test('R7 uncoupled transformer winding memory cannot energize the other shorted winding',()=>{
 for(const coupling of [0,.5,.999])for(const reverse of [false,true])for(const swap of [false,true])for(const steps of [40,80]){const f=network('uncoupled-transformer-meter'),powered=swap?'secondary':'primary',measured=swap?'primary':'secondary';f.add('ac',[powered,'g'],12,{frequency:50});const chip=f.add('transformer',['primary','g','secondary','g'],10,{coupling});f.add('ammeter',[measured,'g']);const meter=f.add('ohmmeter',[measured,'g']);f.add('resistor',[measured,'g'],1000);f.add('ground',['g']);f.verify();if(reverse)f.p.components.reverse();const options={mode:'transient',duration:.03125,steps,faults:false},result=simulate(f.p,options);
  assert.ok(result.series.slice(1).some(row=>Math.abs(row.readings[chip.id][powered+'Current'])>1e-6));
  for(const row of result.series.slice(1)){const read=row.readings[meter.id];near(read.voltage,0,1e-12);assert.equal(read.valid,coupling===0,`${coupling}, ${powered}, ${steps} at ${row.time}`);if(coupling===0){near(read.resistance,0,1e-12);near(row.readings[chip.id][measured+'Current'],0,1e-12);}else assert.equal(read.resistance,null);}conserved(result);
  const first=simulate(f.p,{...options,duration:.015625,steps:steps/2}),last=simulate(f.p,{...options,duration:.015625,steps:steps/2,initialState:JSON.parse(JSON.stringify(first.state))});assert.deepEqual(last.state.devices,result.state.devices);assert.deepEqual(last.state.solution,result.state.solution);for(let i=1;i<last.series.length;i++)assert.deepEqual(last.series[i],result.series[steps/2+i]);conserved(last);
 }
});
test('R7 MCU nominal supply is not a source; real GPIO supply, VIN, external drive and stored charge still energize a meter',()=>{
 for(const type of ['arduino','esp32'])for(const mode of ['dc','transient'])for(const supply of ['off','on','external','stored','meter',...(type==='esp32'?['vin']:[])]){
  const f=network('mcu-meter-'+type+'-'+supply),b=boardSpecs[type],gpio=type==='arduino'?2:4,names=boardPins[type].map((pin,i)=>'unused'+i);for(const i of b.groundPins)names[i]='g';names[b.supplyTerminal]='supply';names[b.gpioToTerminal[gpio]]='measure';
  const primary=supply==='vin'?'vin':'supply';if(supply==='vin')names[29]='vin';
  let source,contact;if(supply!=='meter'){source=f.add('dc',[supply==='stored'?'source':primary,'g'],supply==='off'||supply==='external'?0:supply==='vin'?5:b.voltage);if(supply==='stored'){contact=f.add('switch',['source','supply'],1);f.add('capacitor',['supply','g'],.001);}}
  const chip=f.add(type,names,undefined,{...(supply==='meter'?{quiescentCurrent:0}:{}),firmware:`void setup(){pinMode(${gpio},OUTPUT);digitalWrite(${gpio},HIGH);}void loop(){delay(1);}`});
  const measured=supply==='meter'?'supply':'measure';const meter=f.add('ohmmeter',[measured,'g'],undefined,supply==='meter'?{testCurrent:.003}:{});f.add('resistor',[measured,'g'],1000);if(supply==='external')f.add('dc',['measure','g'],1);f.add('ground',['g']);f.verify();validateProject(f.p);
  const options={mode,duration:.001,steps:10,faults:false};let result=simulate(f.p,options);if(supply==='stored'&&mode==='transient'){source.value=0;contact.value=0;result=simulate(f.p,{...options,initialState:JSON.parse(JSON.stringify(result.state))});assert.ok(Object.values(result.state.history).some(v=>Math.abs(v)>1));}
  const read=result.readings[meter.id];assert.equal(read.valid,supply==='off'||supply==='meter',`${type}, ${mode}, ${supply}`);if(read.valid){near(read.resistance,1000,.01);if(supply==='off')assert.equal(result.readings[chip.id].powered,false);}else assert.equal(read.resistance,null);
  if(mode==='transient'&&['on','vin','stored','meter'].includes(supply)){assert.equal(result.readings[chip.id].powered,true);assert.equal(result.readings[chip.id].pins[gpio].digital,1);}conserved(result);
 }
});
test('R7 relay NC self-interruption oscillates for multiple dt with coil RL/KCL conserved',()=>{
 for(const steps of [200,1000,2000])for(const reverse of [false,true]){const f=relayOscillator();if(reverse)f.p.components.reverse();const result=simulate(f.p,{mode:'transient',duration:.1,steps,faults:false});let current=0,oldClosed=false,rises=0,falls=0;
  for(const row of result.series.slice(1)){const read=row.readings[f.chip.id],dt=.1/steps,voltage=read.pinVoltages[0]-read.pinVoltages[1];near(voltage,400*read.coilCurrent+.5*(read.coilCurrent-current)/dt,1e-7);current=read.coilCurrent;
   if(read.closed!==oldClosed){if(read.closed)rises++;else falls++;}oldClosed=read.closed;
  }assert.ok(rises>=10&&falls>=10,`${steps}: ${rises} rising / ${falls} falling contact transitions`);conserved(result);
 }
});
test('R7 relay self-interruption preserves its exact same-dt trajectory across JSON partitions',()=>{
 const f=relayOscillator(),options={mode:'transient',faults:false},full=simulate(f.p,{...options,duration:.125,steps:1000}),first=simulate(f.p,{...options,duration:.03125,steps:250}),last=simulate(f.p,{...options,duration:.09375,steps:750,initialState:JSON.parse(JSON.stringify(first.state))});
 assert.equal(.125/1000,.03125/250);assert.equal(.125/1000,.09375/750);assert.deepEqual(last.state.devices,full.state.devices);assert.deepEqual(last.state.solution,full.state.solution);for(let i=1;i<last.series.length;i++)assert.deepEqual(last.series[i],full.series[250+i],`sample ${i}`);conserved(last);
});
test('R7 all 24 original educational models remain finite and conservative under reversed order and dt changes',()=>{
 const types=['relay','transformer','motor','speaker','buzzer','servo','connector','dip','jfet','scr','triac','bridge','optocoupler','555','regulator','crystal','ohmmeter','dff','counter','mux','display','seven','adc','dac'];
 for(const type of types)for(const steps of [200,800]){const p=loadExample('component-'+type),options={mode:'transient',duration:Math.min(p.simulation.duration,.1),steps,faults:false},normal=simulate(p,options);p.components.reverse();const reversed=simulate(p,options);
  for(const c of p.components){near(reversed.readings[c.id].voltage,normal.readings[c.id].voltage,1e-6);near(reversed.readings[c.id].current,normal.readings[c.id].current,1e-6);for(const [key,value]of Object.entries(normal.state.devices[c.id]||{})){const other=reversed.state.devices[c.id][key];if(typeof value==='number')near(other,value,1e-6);else assert.deepEqual(other,value);}}
  conserved(normal);conserved(reversed);
 }
});
test('R7 production Worker preserves relay feedback and resistance-domain corrections through structured clone',{timeout:20000},async()=>{
 const url=new URL('../dist/simulation-worker.mjs',import.meta.url).href,worker=new Worker(`const {parentPort}=require('node:worker_threads');globalThis.self={postMessage:value=>parentPort.postMessage(value)};import(${JSON.stringify(url)}).then(()=>{parentPort.on('message',data=>self.onmessage({data}));parentPort.postMessage('ready')})`,{eval:true});
 try{await once(worker,'message');let id=0;for(const [f,options]of [[relayOscillator(),{mode:'transient',duration:.1,steps:500,faults:false}],[relayMeter(),dc],[optoMeter(1.2025),dc]]){const expected=simulate(f.p,options),reply=once(worker,'message');worker.postMessage({id:++id,project:f.p,options});const [message]=await reply;assert.equal(message.error,undefined);assert.deepEqual(message.result.series,structuredClone(expected.series));assert.deepEqual(message.result.state.devices,structuredClone(expected.state.devices));conserved(message.result);}}
 finally{await worker.terminate();}
});
