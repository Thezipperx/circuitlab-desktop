import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDigital} from '../dist/digital-devices.mjs';
import {descriptorCurrents} from '../dist/device-core.mjs';
import {extraPins} from '../dist/pin-layouts.mjs';

const near=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
const device=(type,v,prior={},options={})=>buildDigital({type,value:5,...options.component},{v,prior,dt:.001,time:.001,dc:false,...options.context});
const branch=(d,p)=>d.branches.find(b=>b.p===p);
const target=(d,p,v)=>v[p]-(d.voltage.n<0?0:v[d.voltage.n])-descriptorCurrents(d,v)[p]/branch(d,p).g;
const outputs=(d,pins,v)=>pins.map(p=>v?target(d,p,v):branch(d,p).emf);
const sum=values=>values.reduce((s,v)=>s+v,0);
const codePins=(code,high=5)=>Array.from({length:4},(_,i)=>code&(1<<i)?high:0);
const freeze=o=>{if(o&&typeof o==='object'){Object.values(o).forEach(freeze);Object.freeze(o);}return o;};

test('Extended digital pin indices match the existing named schematic terminals',()=>{
 const expected={
  dff:['D','CLK','PRE̅','CLR̅','Q','Q̅','VCC','GND'],counter:['CLK','RESET','EN','GND','Q0','Q1','Q2','Q3'],
  mux:['D0','D1','D2','D3','S0','S1','Y','EN̅'],display:['a','b','c','d','e','f','g','dp'],
  seven:['A','B','C','D','LT̅','BI̅','a','b','c','d','e','f','g'],adc:['AIN','VREF','CLK','GND','D0','D1','D2','D3'],
  dac:['D0','D1','D2','D3','OUT','VREF','GND','VCC']
 };
 for(const [type,names]of Object.entries(expected)){
  assert.deepEqual(extraPins[type].map(p=>p.name),names);
  for(const p of extraPins[type]){near(p.x%10,0);near(p.y%10,0);}
 }
});

test('DFF captures only accepted rising edges, holds D between edges and applies asynchronous clear/preset in DC',()=>{
 const pins=[5,5,5,5,0,5,5,0],startup=device('dff',pins);assert.equal(startup.next.q,false);assert.equal(startup.next.clock,true);assert.equal(startup.meta.risingEdge,false);
 const low=device('dff',[5,0,5,5,0,5,5,0],startup.next),rising=device('dff',pins,low.next);assert.equal(rising.next.q,true);assert.deepEqual(outputs(rising,[4,5],pins),[5,0]);
 const held=device('dff',[0,5,5,5,5,0,5,0],rising.next);assert.equal(held.next.q,true);assert.equal(held.meta.risingEdge,false);
 const falling=device('dff',[0,0,5,5,5,0,5,0],held.next),second=device('dff',[0,5,5,5,5,0,5,0],falling.next);assert.equal(second.next.q,false);
 const dc=device('dff',pins,{clock:false,q:false},{context:{dc:true}});assert.equal(dc.next.q,false);
 const preset=device('dff',[0,0,0,5,0,5,5,0],{clock:false,q:false},{context:{dc:true}});assert.equal(preset.next.q,true);
 const clear=device('dff',[5,0,5,0,5,0,5,0],{clock:false,q:true},{context:{dc:true}});assert.equal(clear.next.q,false);
 const conflict=device('dff',[5,0,0,0,5,0,5,0],{q:true,clock:false});assert.equal(conflict.next.q,false);assert.equal(conflict.meta.conflict,true);
});

test('DFF uses the real translated VCC/GND for thresholds and loaded outputs; supply current obeys terminal KCL',()=>{
 const ground=2,rail=3.3,load=1000,resistance=80,current=rail/(load+resistance),loaded=current*load;
 const v=[ground+2,ground+rail,ground+rail,ground+rail,ground+loaded,ground,ground+rail,ground];
 const d=device('dff',v,{clock:false,q:false},{component:{outputResistance:resistance}}),i=descriptorCurrents(d,v);
 assert.equal(d.meta.q,true);near(target(d,4,v),rail);near(branch(d,4).g,1/resistance);near(i[4],-current);near(i[6],current+rail/1e9);near(sum(i),0);
 assert.deepEqual(d.voltage,{p:4,n:7});assert.equal(d.currentPin,6);
 const threshold=device('dff',[rail/2,rail,rail,rail,0,rail,rail,0],{clock:false,q:true});assert.equal(threshold.next.q,false);
 for(const supply of [0,-5]){
  const off=device('dff',[5,5,5,5,0,0,supply,0],{q:true,clock:false});assert.equal(off.meta.powered,false);assert.equal(off.next.q,false);near(branch(off,4).g,1e-9);near(branch(off,5).g,1e-9);assert.equal(off.currents.length,0);
 }
});

test('Counter initializes at zero, increments once per rising edge, obeys EN/RESET and rolls over modulo 16',()=>{
 const high=[5,0,5,0,0,0,0,0],initial=device('counter',high);assert.equal(initial.next.count,0);assert.equal(initial.next.clock,true);
 let prior=initial.next;
 for(let count=1;count<=20;count++){
  prior=device('counter',[0,0,5,0,0,0,0,0],prior).next;
  const before=JSON.stringify(prior),d=device('counter',high,prior);assert.equal(d.next.count,count%16);assert.equal(JSON.stringify(prior),before);
  for(let iteration=0;iteration<10;iteration++)assert.equal(device('counter',high,prior).next.count,count%16);
  assert.deepEqual(outputs(d,[4,5,6,7]),codePins(count%16));prior=d.next;
 }
 const disabled=device('counter',[5,0,0,0,0,0,0,0],{clock:false,count:7});assert.equal(disabled.next.count,7);
 const reset=device('counter',[0,5,5,0,0,0,0,0],{clock:true,count:7},{context:{dc:true}});assert.equal(reset.next.count,0);
 const dc=device('counter',high,{clock:false,count:9},{context:{dc:true}});assert.equal(dc.next.count,9);
 const v=[5,0,5,0,5,0,5,0],d=device('counter',v,{count:5,clock:true});near(sum(descriptorCurrents(d,v)),0);assert.equal(d.meta.implicitSupply,true);
});

test('MUX truth tables cover every data pattern, selection and enable, preserving nominal HIGH and finite resistance',()=>{
 for(const rail of [3.3,5])for(let mask=0;mask<16;mask++)for(let selected=0;selected<4;selected++)for(const enableBar of [0,rail]){
  const v=[...codePins(mask,rail),selected&1?rail:0,selected&2?rail:0,0,enableBar],d=device('mux',v,{}, {component:{value:rail,outputResistance:75}});
  const expected=enableBar===0&&!!(mask&(1<<selected));assert.equal(d.meta.selected,selected);assert.equal(d.meta.enabled,enableBar===0);assert.equal(d.meta.output,expected);
  near(branch(d,6).emf,expected?rail:0);near(branch(d,6).g,1/75);assert.equal(d.currentPin,6);assert.deepEqual(d.voltage,{p:6,n:-1});
 }
 const rail=5,load=1000,outputVoltage=rail*load/(load+50),v=[rail,0,0,0,0,0,outputVoltage,0],d=device('mux',v),i=descriptorCurrents(d,v);
 near(i[0],rail/1e9);near(i[6],-rail/(load+50));
});

test('BCD decoder generates all ten independent segment patterns and respects blanking, lamp test and invalid codes',()=>{
 const names='abcdefg',expected=['abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg'];
 for(let code=0;code<16;code++){
  const d=device('seven',[...codePins(code),5,5,0,0,0,0,0,0,0]);
  const lit=[...names].filter((_,i)=>d.meta.segments[i]).join('');assert.equal(lit,expected[code]||'');assert.equal(d.meta.validBCD,code<10);
  assert.deepEqual(outputs(d,[6,7,8,9,10,11,12]),[...names].map(name=>(expected[code]||'').includes(name)?5:0));
  const lamp=device('seven',[...codePins(code),0,5,0,0,0,0,0,0,0]);assert.ok(lamp.meta.segments.every(Boolean));
  const blank=device('seven',[...codePins(code),0,0,0,0,0,0,0,0,0]);assert.ok(blank.meta.segments.every(on=>!on));assert.equal(blank.meta.blanked,true);
 }
});

test('Decoder and common-cathode display currents match LED and internal/output resistor series circuit',()=>{
 for(const forwardVoltage of [1.8,2.2])for(const segmentResistance of [220,330])for(const outputResistance of [50,100]){
  const expected=(5-forwardVoltage)/(segmentResistance+outputResistance),voltage=forwardVoltage+expected*segmentResistance;
  const sevenV=[...codePins(8),5,5,...Array(7).fill(voltage)],displayV=[...Array(7).fill(voltage),0];
  const decoded=device('seven',sevenV,{}, {component:{outputResistance}}),display=device('display',displayV,{}, {component:{forwardVoltage,segmentResistance}});
  const out=descriptorCurrents(decoded,sevenV),led=descriptorCurrents(display,displayV);
  for(let i=0;i<7;i++){near(led[i],expected);near(out[6+i],-expected);near(out[6+i]+led[i],0);near(display.meta.segmentCurrents[i],expected);near(display.meta.brightness[i],Math.min(1,expected/.01));}
  near(display.meta.totalCurrent,7*expected);assert.equal(display.meta.digit,8);assert.equal(display.meta.segments[7],false);assert.equal(display.meta.active,true);
 }
 const reverse=device('display',[-5,0,1.8,0,0,0,0,5]),current=descriptorCurrents(reverse,[-5,0,1.8,0,0,0,0,5]);
 assert.ok(reverse.meta.segments.slice(0,7).every(on=>!on));assert.equal(reverse.meta.segments[7],true);near(current[0],-5e-10);near(current[7],(5-1.8)/330);
 assert.equal(device('display',Array(8).fill(0)).meta.active,false);
});

test('ADC rounds 16 levels relative to translated GND/VREF, clips overrange and captures only rising CLK',()=>{
 for(const reference of [1,3.3,5])for(const ground of [-4,0,7])for(let expected=0;expected<16;expected++){
  const v=[ground+expected*reference/15,ground+reference,ground+5,ground,...Array(4).fill(ground)],d=device('adc',v,{clock:false,code:0});
  assert.equal(d.next.code,expected);assert.equal(d.meta.converted,true);assert.deepEqual(outputs(d,[4,5,6,7]),codePins(expected));near(sum(descriptorCurrents(d,v)),0);
 }
 for(const [input,expected]of [[-2,0],[0,0],[5/30-1e-7,0],[5/30+1e-7,1],[2.5,8],[5,15],[8,15]]){
  const d=device('adc',[input,5,5,0,0,0,0,0],{clock:false,code:0});assert.equal(d.next.code,expected);assert.equal(d.meta.overrange,input<0||input>5);
 }
 const high=[2.5,5,5,0,0,0,0,0],initial=device('adc',high);assert.equal(initial.next.code,0);assert.equal(initial.next.clock,true);
 const low=device('adc',[2.5,5,0,0,0,0,0,0],initial.next),capture=device('adc',high,low.next);assert.equal(capture.next.code,8);
 assert.equal(device('adc',[0,5,5,0,0,0,0,0],capture.next).next.code,8);
 const dc=device('adc',high,{clock:false,code:4},{context:{dc:true}});assert.equal(dc.next.code,4);assert.equal(dc.meta.converted,false);
 const invalid=device('adc',[2.5,0,5,0,0,0,0,0],{clock:false,code:7});assert.equal(invalid.meta.referenceValid,false);assert.equal(invalid.next.code,7);assert.equal(invalid.meta.converted,false);
});

test('DAC covers all codes/references, clips to real VCC and balances loaded output, supply current and power',()=>{
 for(const rail of [3.3,5])for(const reference of [1,5,8])for(const ground of [-2,0,7])for(let code=0;code<16;code++){
  const v=[...codePins(code,rail).map(x=>x+ground),ground,ground+reference,ground,ground+rail],d=device('dac',v);
  assert.equal(d.meta.code,code);near(target(d,4,v),Math.min(rail,code*reference/15));assert.equal(d.meta.clipped,code*reference/15>rail);near(sum(descriptorCurrents(d,v)),0);
 }
 const rail=5,load=1000,resistance=80,expected=rail/(load+resistance),out=expected*load,v=[5,5,5,5,out,5,0,5];
 const d=device('dac',v,{}, {component:{outputResistance:resistance}}),i=descriptorCurrents(d,v);
 near(i[4],-expected);near(i[7],expected+rail/1e9);near(sum(i),0);near(i.reduce((power,current,pin)=>power+current*v[pin],0),expected*expected*resistance+6*25e-9);
 assert.deepEqual(d.voltage,{p:4,n:6});assert.equal(d.currentPin,7);
 for(const supply of [0,-5]){const off=device('dac',[5,5,5,5,0,5,0,supply]);assert.equal(off.meta.powered,false);near(branch(off,4).g,1e-9);assert.equal(off.currents.length,0);}
 const negative=device('dac',[5,5,5,5,0,-1,0,5]);assert.equal(negative.meta.outputVoltage,0);assert.equal(negative.meta.clipped,true);
});

test('Every descriptor is pure throughout repeated Newton evaluation; state is proposed, never accepted internally',()=>{
 for(const type of ['dff','counter','mux','display','seven','adc','dac']){
  const v=Array(extraPins[type].length).fill(5);for(const ground of type==='dff'?[7]:type==='counter'||type==='adc'?[3]:type==='dac'?[6]:[])v[ground]=0;
  if(type==='counter')v[1]=0;
  const c=freeze({type,value:5}),prior=freeze({clock:false,q:false,count:5,code:7,note:{unchanged:true}}),context=freeze({v,prior,dt:.001,time:.01,dc:false});
  const before=JSON.stringify({c,context}),first=buildDigital(c,context);
  for(let iteration=0;iteration<25;iteration++)assert.deepEqual(buildDigital(c,context),first);
  assert.equal(JSON.stringify({c,context}),before);assert.notStrictEqual(first.next,prior);
  assert.ok(first.branches.every(b=>Number.isFinite(b.g)&&b.g>0&&Number.isFinite(b.emf)));assert.ok(first.currents.every(b=>Number.isFinite(b.current)));
 }
 assert.equal(buildDigital({type:'resistor'},null),null);
});
