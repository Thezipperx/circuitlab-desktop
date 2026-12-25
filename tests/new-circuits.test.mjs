// Faults that the second set of large circuits brought to light.
import test from 'node:test';import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';import {makeComponent} from '../dist/catalog.mjs';import {thermalVoltage} from '../dist/semiconductors.mjs';
const c=(type,ref,value,nets,more={})=>Object.assign(makeComponent(type,0,0,[]),{id:ref,ref,...(value===null?{}:{value}),netPins:Object.fromEntries(nets.map((n,i)=>[i,n]).filter(n=>n[1])),...more});
const circuit=(...parts)=>({version:1,id:'p',name:'p',wires:[],components:[c('ground','GND',0,['GND']),c('dc','VCC',5,['VCC','GND']),...parts]});
const transient=(p,duration,steps,more={})=>simulate(p,{mode:'transient',duration,steps,timestep:'adaptive',...more});

test('a presettable divider built with 74HC192 divides by the number that it loads',()=>{
 // The borrow of the last digit loads both: the clock of the tens rises at the instant of the release.
 for(const n of [47,62,30]){
  const bits=(v,k)=>[0,1,2,3].map(i=>Math.floor(v/2**i)%2?'VCC':'GND'),f=1000,p=circuit(c('clock','CK',5,['IN','GND'],{frequency:f}),
   c('hc192','U1',5,[...bits(n%10),'VCC','IN','LD','GND','VCC','GND','','','','','','B0']),c('hc192','U2',5,[...bits(Math.floor(n/10)),'VCC','B0','LD','GND','VCC','GND','A','B','C','D','','LD']));
  const r=transient(p,.2,800),level=r.series.map(s=>[10,11,12,13].reduce((q,k,i)=>q+(s.readings.U2.pinVoltages?.[k]>2.5?2**i:0),0)),loads=[];
  for(let i=1;i<level.length;i++)if(level[i]===Math.floor(n/10)&&level[i-1]===0)loads.push(r.series[i].time);
  assert.ok(loads.length>=2,String(n));assert.ok(Math.abs((loads.at(-1)-loads[0])/(loads.length-1)*f-n)<.5,`${n}: ${(loads[1]-loads[0])*f}`);
 }
});
test('a clock edge that comes with the release of an asynchronous clear is ignored; the next one counts',()=>{
 const p=circuit(c('clock','CK',5,['IN','GND'],{frequency:1000,duty:.5}),c('hc393','U1',5,['IN','CLR','VCC','GND','Q0']),c('hc04','U2',5,['IN','VCC','GND','N']),c('hc393','U3',5,['N','N','VCC','GND','Z0']),c('dc','V2',0,['CLR','GND']));
 // U3 is cleared while N is high and its clock falls at that same instant: it never gets to count.
 const r=transient(p,.0105,210),q=r.series.at(-1).readings;assert.equal(r.series.some(s=>s.readings.U3.pinVoltages?.[4]>2.5),false);assert.ok(r.series.some(s=>s.readings.U1.pinVoltages?.[4]>2.5)&&q.U1);
});
test('a monostable ends its pulse with every timing resistor that its datasheet allows',()=>{
 for(const [type,factor,nets]of [['cd4538',1,['IN','VCC','VCC','RC','VCC','GND','Q','']],['hc221',Math.LN2,['GND','IN','VCC','RC','VCC','GND','Q','']]])for(const R of [2000,5000,10000,100000]){
  // The integral of the output in a second capacitor is the width of the three pulses.
  const width=factor*R*1e-8,p=circuit(c('clock','CK',5,['IN','GND'],{frequency:1/(6*width),duty:.5}),c(type,'U1',5,nets),c('resistor','R1',R,['VCC','RC']),c('capacitor','C1',1e-8,['RC','GND']),c('resistor','RI',1e6,['Q','I']),c('capacitor','CI',1e-6,['I','GND']));
  const got=transient(p,24*width,600).readings.CI.voltage/5/3/width;assert.ok(Math.abs(got-1)<.015,`${type} ${R}: ${got}`);
 }
});
test('a CD4046 does not need more steps than its own edges',()=>{
 const p=circuit(c('dc','V2',2.5,['VC','GND']),c('cd4046','U1',5,['GND','GND','VC','GND','CA','CB','R1','','VCC','GND','','','','F','']),c('capacitor','C1',1e-9,['CA','CB']),c('resistor','R1',10000,['R1','GND'])),r=transient(p,.01,100);
 const f=.5/(1e4*1.032e-9);assert.ok(r.solverStats.substeps<3*2*f*.01+300,String(r.solverStats.substeps));assert.ok(Math.abs(r.readings.U1.meta.frequency/f-1)<1e-6);
});
test('a solar panel gives its short circuit current, its open voltage and the power of one diode with a series resistance',()=>{
 const at=load=>simulate({version:1,id:'p',name:'p',wires:[],components:[c('ground','GND',0,['GND']),c('solarcell','PV',5,['A','GND'],{openVoltage:21,irradiance:600,seriesResistance:.1}),c('resistor','RL',load,['A','GND'])]},{mode:'dc'}).readings.RL.voltage;
 const nvt=1.3*35*thermalVoltage(27),sat=5/Math.expm1(21/nvt);
 assert.ok(Math.abs(at(1e-3)/1e-3-3)<1e-3);assert.ok(Math.abs(at(1e6)-nvt*Math.log1p(3/sat))<1e-3);
 for(const load of [4,5.5,8]){const v=at(load),i=v/load;assert.ok(Math.abs(3-sat*Math.expm1((v+i*.1)/nvt)-i)<1e-3,`${load}: ${v}`);}
});
test('the PWM of a board gives no aliasing warning when the engine follows its edges',()=>{
 const nets=Array.from({length:32},(_,i)=>'M'+i);const p=circuit(c('arduino','M1',5,nets.slice(0,Object.keys(makeComponent('arduino',0,0,[])).length?32:32),{firmware:'void setup(){pinMode(9,OUTPUT);analogWrite(9,100);}void loop(){delay(10);}'}));
 const warned=captureEvents=>transient(p,.02,20,{captureEvents}).warnings.some(w=>/PWM/.test(w));assert.equal(warned(true),false);
});
test('a Darlington never gives energy back, and amplifies its base current',()=>{
 for(const semiconductors of ['ideal','physical']){
  const at=vb=>simulate(circuit(c('dc','VB',vb,['IN','GND']),c('resistor','RB',1000,['IN','B']),c('darlington','Q1',2000,['C','B','E']),c('resistor','RC',10,['VCC','C']),c('resistor','RE',10,['E','GND'])),{mode:'dc',semiconductors}).readings.Q1;
  for(let vb=0;vb<=5;vb+=.1){const q=at(vb),[ic,ib]=q.terminalCurrents;assert.ok(ic>-1e-8,`${semiconductors} ${vb}: ${ic}`);assert.ok(q.power>-1e-8,`${semiconductors} ${vb}: ${q.power}`);if(!q.meta.saturated&&ib>1e-6)assert.ok(Math.abs(ic/ib-2000)<20,`${semiconductors} ${vb}: ${ic/ib}`);}
  const on=at(5);assert.ok(on.meta.saturated&&on.voltage<1.2);
 }
});
test('trigger devices fire at their voltage, whatever the number of samples',()=>{
 const supply=20,parts={
  ujt:[c('ujt','Q1',.65,['E','B2','GND']),c('resistor','R1',47000,['S','E']),c('capacitor','C1',1e-7,['E','GND']),c('resistor','R2',330,['S','B2'])],
  put:[c('put','Q1',.6,['E','G','K']),c('resistor','R1',470000,['S','E']),c('capacitor','C1',1e-8,['E','GND']),c('resistor','R2',10000,['S','G']),c('resistor','R3',15000,['G','GND']),c('resistor','R4',47,['K','GND'])]};
 for(const [kind,list]of Object.entries(parts))for(const steps of [240,1500]){
  const r=transient(circuit(c('dc','V2',supply,['S','GND']),...list),.06,steps,{captureEvents:true}),falls=[],s=r.series;for(let i=1;i<s.length;i++)if(s[i-1].readings.C1.voltage>=6&&s[i].readings.C1.voltage<6)falls.push(s[i].time);
  const period=(falls.at(-1)-falls[1])/(falls.length-2),peak=kind==='ujt'?.65*supply*7000/7330+.6:12.6,valley=kind==='ujt'?1.58:.81;
  const exact=4.7e-3*Math.log((supply-valley)/(supply-peak));assert.ok(Math.abs(period/exact-1)<.02,`${kind} ${steps}: ${period} ${exact}`);
 }
});
test('phase control with a zero crossing detector, a board and an optotriac fires at its angle',()=>{
 // The detector warns when the line falls to the voltage that leaves half the supply at its output.
 const board=Array(8).fill('');Object.assign(board,{0:'VCC',1:'GND',2:'RST',4:'DIS',5:'ZC'});
 const p=circuit(c('ac','V1',311,['L','GND'],{frequency:50,ratings:{maxVoltage:1000,maxCurrent:50,maxPower:9000}}),c('resistor','RA',66000,['L','Z1']),c('optoac','U1',100,['Z1','GND','ZC','GND']),c('resistor','RB',10000,['VCC','ZC']),c('resistor','RC',10000,['VCC','RST']),
  c('attiny85','M1',5,board,{firmware:'volatile bool z=false;void f(){z=true;}void setup(){pinMode(1,OUTPUT);attachInterrupt(digitalPinToInterrupt(2),f,RISING);}void loop(){if(!z)return;z=false;delayMicroseconds(5000);digitalWrite(1,HIGH);delayMicroseconds(150);digitalWrite(1,LOW);}'}),
  c('resistor','RD',330,['DIS','LA']),c('optotriac','U2',.005,['LA','GND','MB','G']),c('resistor','RE',360,['H','MB']),c('resistor','RF',330,['G','GND']),c('triac','Q1',.02,['H','GND','G']),c('resistor','RL',50,['L','H'],{ratings:{maxPower:5000}}));
 const fired=[200,1000].map(steps=>{const r=transient(p,.05,steps,{captureEvents:true}),s=r.series;for(let i=1;i<s.length;i++)if(s[i].time>.03&&Math.abs(s[i].readings.RL.voltage)>50)return s[i].time-.03;return NaN;});
 for(const t of fired)assert.ok(Math.abs(t-.00482)<2e-5,String(fired));
});
test('the newer circuits of dist/circuitos/ open and start',async()=>{
 const fs=await import('node:fs'),{validateProject}=await import('../dist/project.mjs');
 for(const [name,pages]of [['sintetizador-pll',7],['cargador-solar',5],['control-de-potencia-ca',7],['mesa-posicionadora',7],['amplificador-clase-d',8],['multiplicador-serie',6],['banco-de-contadores',8],['bus-de-datos',8],['adquisidor-de-16-canales',9],['emisora-y-receptor-am',6],['anillo-de-seis-placas',7]]){
  const p=validateProject(JSON.parse(fs.readFileSync(new URL('../dist/circuitos/'+name+'.circuitlab',import.meta.url),'utf8'))),s=p.simulation;assert.equal(p.pages.length,pages,name);
  const part=60,r=transient(p,s.duration/part,Math.round(s.steps/part),{semiconductors:'physical',captureEvents:true});assert.ok(p.components.every(q=>!r.readings[q.id]?.effect?.failed),name);
  for(const channel of [s.channelA,s.channelB])assert.ok(p.components.some(q=>q.ref===channel||q.id===channel),name+' '+channel);
 }
});
test('a chain of clocked parts settles at once, not one sample per stage',()=>{
 const stages=8,p=circuit(c('clock','CK',5,['CK','GND'],{frequency:1000}),...Array.from({length:stages},(_,k)=>c('hc73','U'+k,5,['VCC',k?'Q'+(k-1):'CK','VCC','VCC','VCC','GND','Q'+k,''])));
 const r=transient(p,.26,2080),value=s=>Array.from({length:stages},(_,k)=>s.readings['U'+k].pinVoltages?.[6]>2.5?2**k:0).reduce((a,b)=>a+b,0);
 // The clock falls at the middle of each cycle; the count is right in every sample but the one on the edge.
 for(const s of r.series){const cycles=s.time*1000+.5,near=Math.abs(cycles-Math.round(cycles));if(near>.05)assert.equal(value(s),Math.floor(cycles)%256,String(s.time));}
});
test('a junction with a large series resistance still blocks: JFET current sources match the square law',()=>{
 // I = IDSS(1 − I·R/VP)² with IDSS = 5 mA, VP = 2 V and R = 1 kΩ.
 const expected=(6-Math.sqrt(11))/2.5/1000;
 for(const semiconductors of ['ideal','physical']){
  const r=transient(circuit(c('jfet','Q1',-2,['VCC','O1','S1']),c('resistor','R1',1000,['S1','O1']),c('resistor','R2',1000,['O1','GND']),c('pjfet','Q2',2,['O2','VCC','S2']),c('resistor','R3',1000,['VCC','S2']),c('resistor','R4',1000,['O2','GND'])),1e-3,20,{semiconductors});
  for(const ref of ['R2','R4'])assert.ok(Math.abs(r.readings[ref].voltage-1000*expected)<.002,semiconductors+' '+ref+' '+r.readings[ref].voltage);
 }
});
test('a crystal keeps its frequency and its losses, and an oscillator starts with it',()=>{
 // Ring down on a load capacitor: f = fs·√(1 + Cm/(C0+CL)), and the amplitude falls with 2L/R.
 const X={motionalCapacitance:5e-12,seriesResistance:100,parallelCapacitance:5e-11},N=Array.from({length:12},(_,i)=>'N'+i);
 const p=circuit(c('crystal','X1',1e5,['A','GND'],X),c('capacitor','C1',2.35e-10,['A','GND'],{ic:5}),c('resistor','R1',1e9,['A','GND'])),r=transient(p,2e-3,2000),i=r.topology.cp.C1[0],f=1e5*Math.sqrt(1+5/285);
 // Amplitude and phase against the exact frequency, in windows of twenty cycles.
 const fit=from=>{const q=r.series.filter(s=>s.time>=from&&s.time<from+20/f),mean=q.reduce((a,s)=>a+s.nodes[i],0)/q.length;let re=0,im=0;for(const s of q){const w=2*Math.PI*f*s.time;re+=(s.nodes[i]-mean)*Math.cos(w);im-=(s.nodes[i]-mean)*Math.sin(w);}return {phase:Math.atan2(im,re),size:Math.hypot(re,im)/q.length};};
 const one=fit(2e-4),two=fit(1.7e-3),turn=((two.phase-one.phase+5*Math.PI)%(2*Math.PI)-Math.PI)/(2*Math.PI*1.5e-3),tau=1.5e-3/Math.log(one.size/two.size),inductance=1/((2*Math.PI*1e5)**2*5e-12);
 assert.ok(Math.abs(turn)<20,'Hz off '+turn);assert.ok(Math.abs(tau/(2*inductance/100)-1)<.1,'tau '+tau);
 // Pierce oscillator with a JFET: from rest to the 5 V of a counter.
 for(const steps of [250,2000]){
  const q=circuit(c('dc','V12',12,['V12','GND']),c('jfet','Q1',-2,['OD','OG','OS']),c('resistor','R2',3300,['V12','OD']),c('resistor','R3',220,['OS','GND']),c('capacitor','C4',1e-7,['OS','GND']),c('resistor','R4',1e6,['OG','GND']),c('crystal','X1',1e5,['OD','OG'],X),c('capacitor','C5',4.7e-10,['OG','GND']),c('capacitor','C6',4.7e-10,['OD','GND']),
   c('capacitor','C7',2.2e-10,['OD','OB']),c('resistor','R5',1e5,['VCC','OB']),c('resistor','R6',1e5,['OB','GND']),c('hc14','U2',5,['OB','VCC','GND','CK']),c('cd4040','U3',5,['CK','GND','VCC','GND',...N]));
  const z=transient(q,2.5e-3,steps,{semiconductors:'physical'}),v=z.readings.U3.pinVoltages,count=N.reduce((s,_,k)=>s+(v[4+k]>2.5?2**k:0),0);assert.ok(count>170&&count<215,steps+': '+count);
 }
});
