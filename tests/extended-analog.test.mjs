import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {simulate,topology} from '../dist/engine.mjs';
import {buildAnalog} from '../dist/analog-devices.mjs';
import {descriptorCurrents} from '../dist/device-core.mjs';

const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
// Each terminal takes its own vertical track to an external horizontal bus.
// Other bus/track intersections are pure crossings, with no vertex or pin.
function fixture(){
 const p={version:1,id:'analog-test',name:'Analog regression',components:[],wires:[]},nets=new Map(),assigned=[];
 const add=(type,names,value,extra={})=>{const i=p.components.length,c=makeComponent(type,1000+i*1000,400+i*200,p.components);Object.assign(c,{id:'d'+i},value===undefined?{}:{value},extra);p.components.push(c);
  assert.equal(names.length,pins(c).length);pins(c).forEach((pin,j)=>{const name=names[j];if(!nets.has(name))nets.set(name,-100-nets.size*50);const x=c.x+(pin.x<c.x?-1:1)*(150+j*20),y=nets.get(name);p.wires.push({id:'w'+i+'_'+j,points:[pin,{x,y:pin.y},{x,y},{x:0,y}]});assigned.push([c.id,j,name]);});return c;};
 const ground=()=>add('ground',['g']);
 const verify=()=>{const t=topology(p),seen=new Map();for(const [id,pin,name]of assigned){if(seen.has(name))assert.equal(t.cp[id][pin],seen.get(name),name);else seen.set(name,t.cp[id][pin]);}assert.equal(new Set(seen.values()).size,seen.size);};
 return {p,add,ground,verify};
}
const options={mode:'dc',faults:false};
function checkKCL(result){
 for(const sample of result.series.filter(s=>!s.synthetic)){
  const nodeCurrent=new Map();for(const [id,r]of Object.entries(sample.readings)){near(r.terminalCurrents.reduce((a,b)=>a+b,0)+r.referenceCurrent,0,1e-7);result.topology.cp[id].forEach((n,i)=>nodeCurrent.set(n,(nodeCurrent.get(n)||0)+r.terminalCurrents[i]));}
  for(const [n,i]of nodeCurrent)if(n>=0)near(i,0,2e-7);
  near(Object.values(sample.readings).reduce((sum,r)=>sum+r.power,0),0,2e-7);
 }
}

// What a model answers, whatever way it keeps it.
const answered=({branches,currents,couplings,next,meta,voltage,currentPin})=>({branches,currents,couplings,next,meta,voltage,currentPin});
test('all seven analog descriptors are pure, finite and conserve terminal current',()=>{
 for(const [type,v]of [['jfet',[5,-1,0]],['scr',[5,0,2]],['triac',[-5,0,-2]],['bridge',[5,3.6,0,0]],['optocoupler',[1.3,0,3,0]],['regulator',[9,5,0]],['555',[0,0,4.5,5,5,3,0,10/3]]]){
  const c=makeComponent(type,0,0),prior=Object.freeze({high:true,on:true,mainCurrent:.1,trigger:0,threshold:0,control:10/3}),ctx={v,prior,dt:1e-5,time:.1,dc:false};
  const a=buildAnalog(c,ctx),b=buildAnalog(c,ctx);assert.deepEqual(answered(a),answered(b));assert.deepEqual(prior,{high:true,on:true,mainCurrent:.1,trigger:0,threshold:0,control:10/3});const currents=descriptorCurrents(a,v);assert.ok(currents.every(Number.isFinite));near(currents.reduce((a,b)=>a+b,0),0);
 }
 assert.equal(buildAnalog({type:'resistor'},{}),null);
});
test('JFET cutoff, triode and saturation match the Shockley educational law',()=>{
 for(const vd of [.1,1,5])for(const vg of [-2.5,-2,-1,0]){
  const f=fixture();f.add('dc',['d','g'],vd);f.add('dc',['gate','g'],vg);const q=f.add('jfet',['d','gate','g'],-2);f.ground();f.verify();const result=simulate(f.p,options),r=result.readings[q.id],a=Math.max(0,vg+2),beta=.0025,expected=(vd<a?beta*(a*vd-vd*vd/2):beta*a*a/2)+vd*1e-10;
  near(r.current,expected);near(r.voltage,vd);assert.equal(r.region,a===0?'cutoff':vd<a?'ohmic':'saturation');checkKCL(result);
 }
});
test('JFET source degeneration converges to an independent scalar KCL solution',()=>{
 for(const resistance of [100,1000,10000]){
  const f=fixture();f.add('dc',['vcc','g'],9);f.add('resistor',['vcc','d'],1000);f.add('resistor',['s','g'],resistance);const q=f.add('jfet',['d','g','s'],-2);f.ground();f.verify();const result=simulate(f.p,options),r=result.readings[q.id];let lo=0,hi=Math.min(.005,9/(1000+resistance));
  for(let i=0;i<80;i++){const current=(lo+hi)/2,vs=current*resistance/(1+resistance*1e-10),vd=9-current*1000-vs,a=Math.max(0,2-vs),expected=(vd<a?.0025*(a*vd-vd*vd/2):.00125*a*a)+vd*1e-10;if(current>expected)hi=current;else lo=current;}
  near(r.current,(lo+hi)/2);near(r.pinVoltages[2],r.current*resistance/(1+resistance*1e-10),1e-7);checkKCL(result);
 }
});
function latchedFixture(type,voltage=9){const f=fixture(),supply=f.add('dc',['vcc','g'],voltage),gate=f.add('dc',['gate','g'],voltage<0?-3:3);f.add('resistor',['vcc','a'],1000);const q=f.add(type,['a','g','gate'],.01);f.ground();f.verify();return {...f,supply,gate,q};}
test('SCR and both TRIAC polarities trigger, latch without gate and release below holding current',()=>{
 for(const [type,voltage]of [['scr',9],['triac',9],['triac',-9]]){
  const f=latchedFixture(type,voltage),opt={mode:'transient',duration:.001,steps:10,faults:false},on=simulate(f.p,opt),r=on.readings[f.q.id];assert.equal(r.latched,true);near(r.current,(voltage-Math.sign(voltage)*.7)/1000.5);checkKCL(on);
  f.gate.value=0;const held=simulate(f.p,{...opt,initialState:structuredClone(on.state)});assert.equal(held.readings[f.q.id].latched,true);near(held.readings[f.q.id].current,r.current);checkKCL(held);
  f.supply.value=0;const off=simulate(f.p,{...opt,initialState:structuredClone(held.state)});assert.equal(off.readings[f.q.id].latched,false);near(off.readings[f.q.id].current,0);
  f.supply.value=voltage;const blocked=simulate(f.p,{...opt,initialState:structuredClone(off.state)});assert.equal(blocked.readings[f.q.id].active,false);assert.ok(Math.abs(blocked.readings[f.q.id].current)<1e-8);checkKCL(blocked);
 }
 const f=latchedFixture('scr',-9),r=simulate(f.p,options);assert.equal(r.readings[f.q.id].active,false);assert.ok(Math.abs(r.readings[f.q.id].current)<1e-8);checkKCL(r);
});
test('bridge follows two diode drops on both polarities, including the dead zone',()=>{
 for(const v of [-5,-1,-.1,0,.1,1,5]){
  const f=fixture();f.add('dc',['ac1','g'],v);const bridge=f.add('bridge',['ac1','plus','g','minus'],.7);f.add('resistor',['plus','minus'],1000);f.ground();f.verify();const r=simulate(f.p,options);near(r.readings[bridge.id].voltage,Math.max(0,Math.abs(v)-1.4)*1000/1001,1e-6);checkKCL(r);
 }
 const f=fixture();f.add('ac',['ac1','g'],5,{frequency:50});const b=f.add('bridge',['ac1','plus','g','minus'],.7);f.add('resistor',['plus','minus'],1000);f.ground();f.verify();const r=simulate(f.p,{mode:'transient',duration:.04,steps:400,faults:false});for(const s of r.series.slice(1))near(s.readings[b.id].voltage,Math.max(0,Math.abs(5*Math.sin(2*Math.PI*50*s.time))-1.4)*1000/1001,1e-6);checkKCL(r);
});
test('opto CTR, output saturation and isolation have consistent currents and power',()=>{
 for(const [drive,ratio,load]of [[0,100,1000],[5,20,100],[5,100,1000],[5,200,1000]]){
  const f=fixture(),input=f.add('dc',['ledin','g'],drive);f.add('resistor',['ledin','a'],1000);f.add('dc',['vcc','g'],5);f.add('resistor',['vcc','c'],load);const q=f.add('optocoupler',['a','g','c','g'],ratio);f.ground();f.verify();const result=simulate(f.p,options),r=result.readings[q.id],ledCurrent=drive>1.2?(drive-1.2)/1005:drive*1e-10/(1+1000e-10),target=Math.max(0,ledCurrent)*ratio/100,expected=Math.min(target,5/(load+.5));
  near(r.terminalCurrents[0],ledCurrent);near(r.current,expected,1e-8);near(r.pinVoltages[2],5-expected*load,1e-5);near(result.readings[input.id].current,-ledCurrent);near(r.terminalCurrents[0]+r.terminalCurrents[1],0);near(r.terminalCurrents[2]+r.terminalCurrents[3],0);checkKCL(result);
 }
});
test('regulator regulation, dropout and unpowered output conserve supply/load power',()=>{
 for(const vin of [0,1,3,6,7,9,12]){
  const f=fixture(),supply=f.add('dc',['in','g'],vin),reg=f.add('regulator',['in','out','g'],5),load=f.add('resistor',['out','g'],1000);f.ground();f.verify();const result=simulate(f.p,options),r=result.readings[reg.id],target=Math.min(5,Math.max(0,vin-2)),expected=target*1000/1000.05;
  near(r.voltage,expected);near(r.current,-expected/1000);near(result.readings[supply.id].current,-(expected/1000+(vin>0?.005:0)),1e-8);near(result.readings[load.id].current,expected/1000);assert.equal(r.regulated,vin>=7);checkKCL(result);
 }
});
function timerFixture(){const f=fixture(),supply=f.add('dc',['vcc','g'],5),trigger=f.add('dc',['trig','g'],0),reset=f.add('dc',['reset','g'],5),threshold=f.add('dc',['thr','g'],0),timer=f.add('555',['g','trig','out','reset','vcc','disch','thr','ctrl'],5);f.add('resistor',['out','g'],1000);f.add('resistor',['vcc','disch'],1000);f.ground();f.verify();return {...f,supply,trigger,reset,threshold,timer};}
test('555 set/reset thresholds, RESET dominance, discharge and accepted state are coherent',()=>{
 const f=timerFixture(),opt={mode:'transient',duration:.001,steps:10,faults:false},on=simulate(f.p,opt),r=on.readings[f.timer.id];assert.equal(r.active,true);near(r.voltage,5*1000/1050);near(r.upperThreshold,10/3);near(r.lowerThreshold,5/3);assert.equal(r.discharging,false);checkKCL(on);
 f.trigger.value=2.5;const held=simulate(f.p,{...opt,initialState:structuredClone(on.state)});assert.equal(held.readings[f.timer.id].active,true);
 f.threshold.value=4;const off=simulate(f.p,{...opt,initialState:structuredClone(held.state)});assert.equal(off.readings[f.timer.id].active,false);near(off.readings[f.timer.id].voltage,0);near(off.readings[f.timer.id].pinVoltages[5],5*.5/1000.5);checkKCL(off);
 f.threshold.value=0;f.trigger.value=0;f.reset.value=0;const reset=simulate(f.p,{...opt,initialState:structuredClone(off.state)});assert.equal(reset.readings[f.timer.id].active,false);assert.equal(reset.readings[f.timer.id].reset,true);
 f.reset.value=5;f.supply.value=0;const unpowered=simulate(f.p,{...opt,initialState:structuredClone(reset.state)});assert.equal(unpowered.readings[f.timer.id].powered,false);near(unpowered.readings[f.timer.id].voltage,0);checkKCL(unpowered);
});
test('555 astable has RC-driven oscillation and exact same-dt continuation',()=>{
 const f=fixture();f.add('dc',['vcc','g'],5);f.add('resistor',['vcc','disch'],1000);f.add('resistor',['disch','cap'],1000);const cap=f.add('capacitor',['cap','g'],1e-6),timer=f.add('555',['g','cap','out','vcc','vcc','disch','cap','ctrl'],5);f.add('resistor',['out','g'],1000);f.ground();f.verify();const opt={mode:'transient',faults:false},whole=simulate(f.p,{...opt,duration:.012,steps:1200}),first=simulate(f.p,{...opt,duration:.004,steps:400}),continued=simulate(f.p,{...opt,duration:.008,steps:800,initialState:structuredClone(first.state)});
 for(let i=1;i<continued.series.length;i++){assert.deepEqual(continued.series[i],whole.series[400+i]);}assert.deepEqual(continued.state.devices,whole.state.devices);checkKCL(whole);
 const rises=[];let high=false;for(const s of whole.series.slice(1)){const next=s.readings[timer.id].active;if(next&&!high)rises.push(s.time);high=next;const voltage=s.readings[cap.id].voltage;assert.ok(voltage>=0&&voltage<3.5);}
 assert.ok(rises.length>=5);const period=Math.log(2)*.003;for(let i=2;i<rises.length;i++)near(rises[i]-rises[i-1],period,5e-5);
});
test('production Worker transfers SCR latch and 555 accepted state', {timeout:10000},async()=>{
 const url=new URL('../dist/simulation-worker.mjs',import.meta.url).href,worker=new Worker(`const {parentPort}=require('node:worker_threads');globalThis.self={postMessage:value=>parentPort.postMessage(value)};import(${JSON.stringify(url)}).then(()=>{parentPort.on('message',data=>self.onmessage({data}));parentPort.postMessage('ready')})`,{eval:true});
 try{await once(worker,'message');let id=0;const ask=async(project,state)=>{const reply=once(worker,'message');worker.postMessage({id:++id,project,options:{mode:'transient',duration:.001,steps:10,faults:false,initialState:state}});const [m]=await reply;assert.equal(m.error,undefined);return m.result;};
  for(const f of [latchedFixture('scr'),timerFixture()]){const on=await ask(f.p);if(f.gate)f.gate.value=0;else f.trigger.value=2.5;const held=await ask(f.p,on.state),id=(f.q||f.timer).id;assert.equal(held.readings[id].latched??held.readings[id].active,true);assert.ok(held.state.devices[id]);assert.equal(held.startTime,.001);}
 }finally{await worker.terminate();}
});
function clockFixture(type,initialHigh){
 const f=fixture();f.add('dc',['vcc','g'],5);f.add(initialHigh?'dc':'ac',['clk','g'],5,{frequency:25});let chip;
 if(type==='dff')chip=f.add(type,['vcc','clk','vcc','vcc','out','outbar','vcc','g'],5);
 else if(type==='counter')chip=f.add(type,['clk','g','vcc','g','out','q1','q2','q3'],5);
 else {f.add('dc',['input','g'],2.5);chip=f.add(type,['input','vcc','clk','g','out','q1','q2','q3'],5);}
 f.add('resistor',['out','g'],1000);f.ground();f.verify();return {...f,chip};
}
test('ideal source t0 LOW captures the first accepted rising edge; t0 HIGH creates no edge',()=>{
 for(const type of ['dff','counter','adc'])for(const initialHigh of [false,true]){
  const f=clockFixture(type,initialHigh),r=simulate(f.p,{mode:'transient',duration:.02,steps:2,faults:false}),first=r.series[1].readings[f.chip.id],expected=initialHigh?0:type==='adc'?8:1;
  assert.equal(first.risingEdge,!initialHigh);assert.equal(type==='dff'?Number(first.q):type==='counter'?first.count:first.code,expected);checkKCL(r);
  const continued=simulate(f.p,{mode:'transient',duration:.02,steps:2,faults:false,initialState:structuredClone(r.state)});if(initialHigh)assert.equal(continued.readings[f.chip.id].risingEdge,false);
 }
});
test('extended accepted states safely retain prototype-like IDs through cloning and continuation',()=>{
 for(const id of ['__proto__','constructor','toString']){
  const f=latchedFixture('scr');f.q.id=id;const opt={mode:'transient',duration:.001,steps:10,faults:false},on=simulate(f.p,opt);assert.ok(Object.hasOwn(on.state.devices,id));assert.equal(on.state.devices[id].on,true);const transfer=structuredClone(on.state);f.gate.value=0;const held=simulate(f.p,{...opt,initialState:transfer});assert.equal(held.state.devices[id].on,true);near(held.readings[id].current,on.readings[id].current);checkKCL(held);
 }
});
test('naturally damaged extended components retain damage and finite open-circuit readings',()=>{
 for(const f of [latchedFixture('scr'),timerFixture()]){
  const c=f.q||f.timer;c.id='__proto__';c.ratings={maxPower:1e-4,maxCurrent:1e-3,thermalTime:.001};const opt={mode:'transient',duration:.01,steps:100,faults:true},failed=simulate(f.p,opt);assert.equal(failed.readings[c.id].effect.failed,true);assert.ok(Math.abs(failed.readings[c.id].current)<1e-7);const continued=simulate(f.p,{...opt,initialState:structuredClone(failed.state)});assert.equal(continued.readings[c.id].effect.failed,true);assert.ok(Math.abs(continued.readings[c.id].current)<1e-7);checkKCL(continued);
 }
});
test('555 and regulator remain coherent behind weak supply resistances',()=>{
 for(const type of ['555','regulator']){
  const f=fixture(),source=f.add('dc',['source','g'],9);f.add('resistor',['source','vcc'],1000);let chip;
  if(type==='555')chip=f.add(type,['g','g','out','vcc','vcc','disch','g','ctrl'],5);
  else chip=f.add(type,['vcc','out','g'],5);
  f.add('resistor',['out','g'],1000);f.ground();f.verify();const r=simulate(f.p,options);assert.ok(r.readings[chip.id].voltage>=0);assert.ok(r.readings[chip.id].voltage<5);assert.ok(r.readings[source.id].current<0);checkKCL(r);
 }
});
