// Thresholds are crossed at their instant, whatever the number of samples asked for.
import test from 'node:test';import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';import {makeComponent} from '../dist/catalog.mjs';import {crossingMargins} from '../dist/crossings.mjs';import {pulseMetrics,statistics} from '../dist/measurements.mjs';
const c=(type,ref,value,nets,more={})=>Object.assign(makeComponent(type,0,0,[]),{id:ref,ref,value,netPins:Object.fromEntries(nets.map((n,i)=>[i,n])),...more});
const circuit=(...parts)=>({version:1,id:'p',name:'p',wires:[],components:[c('ground','GND',0,['GND']),c('dc','VCC',5,['VCC','GND']),...parts]});
const run=(p,duration,steps,more={})=>simulate(p,{mode:'transient',duration,steps,timestep:'adaptive',...more});
const ref=duty=>c('dc','VR',duty*5,['REF','GND']),saw=(more={})=>c('funcgen','G1',2.5,['SAW','GND'],{frequency:2000,waveform:3,offset:2.5,...more});
const filter=[c('resistor','RF',10000,['OUT','F']),c('capacitor','CF',1e-6,['F','GND'])];
// The filter only sees the mean of the pulses: 1-exp(-1) of it after 10 ms, but for the phase of the last cycle.
const comparators={comparator:[c('comparator','U1',1e5,['REF','SAW','OUT'],{rail:5})],lm393:[c('lm393','U1',5,['REF','SAW','GND','OUT']),c('resistor','R1',1,['VCC','OUT'])],opampsupply:[c('opampsupply','U1',1e5,['REF','SAW','VCC','GND','OUT'],{highHeadroom:0,lowHeadroom:0})]};
test('the width of a pulse does not depend on the number of samples',()=>{
 for(const [kind,parts]of Object.entries(comparators))for(const duty of [.03,.37,.62,.97]){
  const p=circuit(ref(duty),saw(),...parts,...filter),finals=[20,57,133,400].map(steps=>run(p,.01,steps).readings.CF.voltage);
  const spread=Math.max(...finals)-Math.min(...finals);assert.ok(spread<.03,`${kind} ${duty}: ${finals}`);
 }
});
test('the mean of a comparator PWM is its duty cycle',()=>{
 for(const duty of [.1,.25,.8]){const p=circuit(ref(duty),saw(),...comparators.comparator,c('resistor','RF',10000,['OUT','F']),c('capacitor','CF',1e-6,['F','GND'],{ic:(2*duty-1)*5})),r=run(p,.02,60);assert.ok(Math.abs(r.readings.CF.voltage-(2*duty-1)*5)<.12,`${duty}: ${r.readings.CF.voltage}`);}
});
test('a triangle and a sine are followed between their peaks',()=>{
 for(const waveform of [0,2]){const at=steps=>run(circuit(ref(.9),saw({waveform}),...comparators.comparator,...filter),.01,steps).readings.CF.voltage;const exact=waveform===2?.9:.5+Math.asin(.8)/Math.PI;
  for(const steps of [20,33,90]){const v=at(steps);assert.ok(Math.abs(v-(2*exact-1)*5*(1-Math.exp(-1)))<.06,`${waveform} ${steps}: ${v}`);}}
});
test('a gate behind an RC switches when the capacitor reaches half the supply',()=>{
 // Dead time as in an inverter: the output rises RC·ln2 after the input.
 for(const type of ['not','hc04']){const gate=type==='not'?c('not','U1',5,['D','OUT']):c('hc04','U1',5,['D','VCC','GND','OUT']);
  const p=circuit(c('resistor','RD',10000,['VCC','D']),c('capacitor','CD',1e-8,['D','GND']),gate,c('resistor','RL',1e6,['OUT','I']),c('capacitor','CI',1e-6,['I','GND']));
  // The integral of the output in the second capacitor is the width of the pulse.
  for(const steps of [10,50,200]){const r=run(p,.001,steps),width=r.readings.CI.voltage*1/5;assert.ok(Math.abs(width-1e-4*Math.log(2))<2.2e-6,`${type} ${steps}: ${width}`);}}
});
test('a Schmitt oscillator keeps its period with few samples',()=>{
 // Period RC·ln[(5-2)/(5-3) · 3/2] = RC·ln(2.25), with thresholds of 2 V and 3 V.
 const p=circuit(c('hc14','U1',5,['A','VCC','GND','OUT'],{outputResistance:.1}),c('resistor','R1',10000,['OUT','A']),c('capacitor','C1',1e-7,['A','GND']));
 const exact=1e-3*Math.log(2.25);
 for(const per of [6,15]){const steps=Math.round(.02/exact*per),r=run(p,.02,steps),ups=[];for(let i=1;i<r.series.length;i++){const a=r.series[i-1],b=r.series[i],va=a.readings.C1.voltage-2.5,vb=b.readings.C1.voltage-2.5;if(va<0&&vb>=0)ups.push(a.time+(b.time-a.time)*va/(va-vb));}
  const period=(ups.at(-1)-ups[1])/(ups.length-2);assert.ok(Math.abs(period/exact-1)<.02,`${per}: ${period} ${exact}`);}
});
test('an amplifier with feedback and logic driven by logic take no extra steps',()=>{
 const follower=circuit(c('ac','V1',1,['IN','GND'],{frequency:100}),c('opampsupply','U1',1e5,['IN','OUT','VP','VN','OUT']),c('dc','V2',12,['VP','GND']),c('dc','V3',12,['GND','VN']),c('resistor','RL',1000,['OUT','GND']),c('capacitor','CL',1e-8,['OUT','GND']));
 assert.ok(run(follower,.02,100).solverStats.substeps<140,String(run(follower,.02,100).solverStats.substeps));
 const chain=circuit(c('clock','CK',5,['N0','GND'],{frequency:1000}),...[0,1,2,3,4,5].map(i=>c('hc04','U'+i,5,['N'+i,'VCC','GND','N'+(i+1)]))),r=run(chain,.05,500);assert.ok(r.solverStats.substeps<1100,String(r.solverStats.substeps));
});
test('the crossing is also found next to a microcontroller',()=>{
 const p=circuit(ref(.37),saw(),...comparators.lm393,...filter),names=[];const board=makeComponent('arduino',0,0,[]);
 const mcu=Object.assign(board,{id:'M1',ref:'M1',firmware:'void setup(){pinMode(13,OUTPUT);}void loop(){digitalWrite(13,HIGH);delay(1);digitalWrite(13,LOW);delay(1);}',netPins:{}});
 const withBoard={...p,components:[...p.components,c('arduino','M1',5,[],{...mcu,netPins:Object.fromEntries(Array.from({length:40},(_,i)=>[i,'M'+i]))})]};
 const alone=run(p,.01,80).readings.CF.voltage;let v;try{v=run(withBoard,.01,80,{captureEvents:true}).readings.CF.voltage;}catch(e){assert.fail(e.message);}assert.ok(Math.abs(v-alone)<.03,`${v} ${alone}`);
});
test('margins follow the accepted state of a part with hysteresis',()=>{
 const m=crossingMargins({type:'lm393',hysteresis:.2});assert.ok(Math.abs(m([1,1,0,0],{high:true})[0]-.1)<1e-12);assert.ok(Math.abs(m([1,1,0,0],{high:false})[0]+.1)<1e-12);
 assert.equal(crossingMargins({type:'resistor'}),null);assert.deepEqual(crossingMargins({type:'comparator',value:1e5,rail:5})([1,1.00001]),[0]);
 assert.ok(Number.isNaN(crossingMargins({type:'hc04'})([1,0,0,0],{})[0]));
});
test('the capture holds both sides of each edge, also when the sawtooth resets on a sample',()=>{
 for(const [kind,parts]of Object.entries(comparators)){
  const p=circuit(ref(.37),saw(),...parts,...filter),r=run(p,.01,80,{captureEvents:true,compactCapture:true}),rows=r.series.slice(1),times=rows.map(s=>s.time),out=rows.map(s=>s.readings.RF.pinVoltages[0]);
  assert.ok(times.every((t,i)=>!i||t>times[i-1]));const m=pulseMetrics(times,out);assert.ok(m.rise<2e-7&&m.fall<2e-7,`${kind} ${m.rise} ${m.fall}`);
  assert.ok(Math.abs(m.duty*(times.at(-1)-times[0])-20*.37*5e-4)<5e-6,`${kind} ${m.duty}`);assert.ok(Math.abs(statistics(times,out).frequency-2000)<1);
  // What the scope draws does not change what is calculated.
  assert.deepEqual(rows.filter(s=>!s.event).map(s=>s.nodes),run(p,.01,80).series.slice(1).map(s=>s.nodes));
 }
});
test('with more edges than fit, the capture keeps none instead of a part',()=>{
 const parts=[ref(.37),saw({frequency:20000}),...comparators.comparator,...filter],short=run(circuit(...parts),.001,40,{captureEvents:true,compactCapture:true});assert.ok(short.series.some(s=>s.edge));
 const long=run(circuit(...parts),.15,300,{captureEvents:true,compactCapture:true});assert.equal(long.series.length,301);assert.ok(!long.series.some(s=>s.event));
});
test('an RC oscillator made with gates keeps its frequency whatever the samples per cycle',()=>{
 // Crossing the threshold pushes the input far away: that is not the jump of another chip.
 const a=400/30800,tau=30800*1.5e-9,start=(2.5-5*a)/(1-a),period=2*tau*Math.log((5+start)/(5-start)),N=Array.from({length:12},(_,i)=>'N'+i);
 for(const perCycle of [2.3,6.6,10]){
  const p=circuit(c('cd4060','U1',5,['OSC','GND','VCC','GND','PN','PH','','','','','','','','','','']),c('resistor','R1',270000,['OSC','OX']),c('resistor','R2',30000,['PN','OX']),c('capacitor','C1',1.5e-9,['PH','OX']),c('cd4040','U2',5,['PH','GND','VCC','GND',...N]));
  const duration=.05,r=simulate(p,{mode:'transient',duration,steps:Math.round(duration/period*perCycle),timestep:'adaptive'}),v=r.readings.U2.pinVoltages,count=N.reduce((s,_,i)=>s+(v[4+i]>2.5?2**i:0),0);
  assert.ok(Math.abs(count-duration/period)<3,`${perCycle}: ${count} de ${duration/period}`);
 }
});
