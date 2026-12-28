// Parts with several elements, digital transistors, tubes, relays, wide logic, switching
// regulators and the added microcontroller boards.
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent,pins,byType} from '../dist/catalog.mjs';
import {simulate} from '../dist/engine.mjs';
import {validateProject} from '../dist/project.mjs';
import {logicChips,logicPins} from '../dist/logic-devices.mjs';
import {elementsOf} from '../dist/array-devices.mjs';
import {addedBoards,boardSpecs,boardPins} from '../dist/mcu-board.mjs';
import {applyPart} from '../dist/parts.mjs';
import {parsePwl,sourceWaveform} from '../dist/sources.mjs';
import {recognize} from '../dist/kicad/symbols.mjs';

const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
function circuit(){
 const p={version:1,id:'por-red',name:'Por red',components:[],wires:[]};let row=0;
 return {p,add(type,value,nets,extra={}){const c=Object.assign(makeComponent(type,0,200*row++,p.components),value===null?{}:{value},extra);c.netPins=Object.fromEntries(nets.map((n,i)=>[i,n]));p.components.push(c);return c;},
  net(name){const c=Object.assign(makeComponent('netlabel',5000,200*row++,p.components),{net:name});p.components.push(c);return c;},
  gnd(){const c=makeComponent('ground',0,200*row++,p.components);c.netPins={0:'GND'};p.components.push(c);return c;}};
}
const volts=(r,c)=>r.series.at(-1).nodes[r.topology.cp[c.id][0]];
// Drives a chip from the table with levels that change step by step.
function drive(type,sequence){
 const r=logicChips[type],{p,add,gnd,net}=circuit();gnd();add('dc',5,['VCC','GND']);
 const n=r.inputs.length,slot=1e-3,edge=1e-6;
 for(let k=0;k<n;k++){const level=sequence.map(s=>s[k]?5:0),points=[[0,level[0]]];level.forEach((v,i)=>{if(i&&v!==level[i-1])points.push([i*slot,level[i-1]],[i*slot+edge,v]);});points.push([sequence.length*slot,level.at(-1)]);
  add('pwl',0,['I'+k,'GND'],{points:points.map(([t,v])=>`${t} ${v}`).join(', '),repeat:0});}
 add(type,5,[...r.inputs.map((_,k)=>'I'+k),'VCC','GND',...r.outputs.map((_,k)=>'O'+k)]);
 const labels=r.outputs.map((_,k)=>{add('resistor',1e5,['O'+k,r.open?'VCC':'GND']);return net('O'+k);});
 const run=simulate(p,{mode:'transient',duration:sequence.length*slot,steps:sequence.length*10});
 return sequence.map((_,i)=>{const row=run.series[i*10+8];return labels.map(l=>row.nodes[run.topology.cp[l.id][0]]>2.5?1:0);});
}
const bits=(n,count)=>Array.from({length:count},(_,k)=>n>>k&1),num=list=>list.reduce((n,b,k)=>n+(b?2**k:0),0);
const at=(type,values)=>logicChips[type].inputs.map(name=>values[name]??0);

test('multiplexers, decoders and comparators follow their data sheets',()=>{
 for(let k=0;k<8;k+=3){const word=at('hc151',{A:k&1,B:k>>1&1,C:k>>2&1,['D'+k]:1});assert.deepEqual(drive('hc151',[word])[0],[1,0]);}
 assert.deepEqual(drive('hc154',[at('hc154',{A:1,B:0,C:1,D:1})])[0],Array.from({length:16},(_,i)=>i===13?0:1));
 assert.deepEqual(drive('cd4028',[at('cd4028',{A:1,B:1,C:1})])[0],Array.from({length:10},(_,i)=>i===7?1:0));
 assert.deepEqual(drive('hc148',[Array.from({length:9},(_,i)=>i===8||i===5?0:1)])[0],[0,1,0,0,1]);
 const compare=(a,b)=>drive('hc85',[[...bits(a,4),...bits(b,4),0,1,0]])[0];
 assert.deepEqual(compare(9,6),[1,0,0]);assert.deepEqual(compare(6,9),[0,0,1]);assert.deepEqual(compare(7,7),[0,1,0]);
 // Segments of the 7447 are active low: a 3 lights a, b, c, d and g.
 assert.deepEqual(drive('hc47',[[...bits(3,4),1,1,1]])[0],[0,0,0,0,1,1,0]);
});
test('counters count, load, roll over and tell their end',()=>{
 const clock=(count,make)=>Array.from({length:2*count},(_,i)=>make(i%2)),q=rows=>rows.map(r=>num(r.slice(0,4)));
 const decade=drive('hc160',[at('hc160',{}),...clock(12,CLK=>at('hc160',{'CLR̅':1,CLK,ENP:1,ENT:1,'LOAD̅':1}))]);
 assert.deepEqual(q(decade).filter((_,i)=>i&&i%2===0),[1,2,3,4,5,6,7,8,9,0,1,2]);
 assert.equal(decade[18][4],1);assert.equal(decade[20][4],0);
 const loaded=drive('hc161',[at('hc161',{'CLR̅':1,A:1,C:1,D:1}),at('hc161',{'CLR̅':1,A:1,C:1,D:1,CLK:1}),...clock(3,CLK=>at('hc161',{'CLR̅':1,CLK,ENP:1,ENT:1,'LOAD̅':1}))]);
 assert.deepEqual(q(loaded).filter((_,i)=>i%2===1),[13,14,15,0]);
 const down=drive('hc193',[at('hc193',{CLR:1,UP:1,DOWN:1}),...clock(2,DOWN=>at('hc193',{UP:1,DOWN,'LOAD̅':1}))]);
 assert.deepEqual(q(down).filter((_,i)=>i%2===0),[0,15,14]);
 const ripple=drive('cd4024',[[0,1],...clock(5,x=>[1-x,0])]);
 assert.equal(num(ripple.at(-1)),5);
});
test('registers shift and hold, and idle outputs let go of the line',()=>{
 const word=[1,0,1,1,0,0,1,0],shifted=drive('hc164',[[0,0,0,0],...word.flatMap(b=>[[b,1,1,0],[b,1,1,1]])]);
 assert.deepEqual(shifted.at(-1),word.slice().reverse());
 const kept=drive('hc574',[at('hc574',{D0:1,D3:1}),at('hc574',{D0:1,D3:1,CLK:1}),at('hc574',{D1:1}),at('hc574',{'OE̅':1})]);
 assert.deepEqual(kept.slice(1),[[1,0,0,1,0,0,0,0],[1,0,0,1,0,0,0,0],Array(8).fill(0)]);
 const jk=drive('cd4027',[[1,0,1,0,1],...[1,2,3].flatMap(()=>[[1,0,1,0,0],[1,1,1,0,0]])]);
 assert.deepEqual(jk.filter((_,i)=>i%2===0).map(r=>r[0]),[0,1,0,1]);
 // A three-state output takes the level of whatever else drives the line.
 const {p,add,gnd,net}=circuit();gnd();add('dc',5,['VCC','GND']);add('hc125',5,['GND','VCC','VCC','GND','BUS']);add('hc125',5,['VCC','GND','VCC','GND','BUS']);const bus=net('BUS');assert.ok(volts(simulate(p),bus)>4.9);
});
test('the pulse of a one-shot lasts what its resistor and capacitor say',()=>{
 for(const [type,factor,nets]of [['hc123',.45,['GND','IN','VCC','RC']],['cd4538',1,['IN','VCC','VCC','RC']]]){
  const {p,add,gnd}=circuit();gnd();add('dc',5,['VCC','GND']);add('pwl',0,['IN','GND'],{points:'0 0, 1m 0, 1001u 5, 1100u 5, 1101u 0, 100m 0',repeat:0});add('resistor',1e5,['VCC','RC']);add('capacitor',1e-7,['RC','GND'],{ic:5});
  const u=add(type,5,[...nets,'VCC','GND','Q','QN']),r=simulate(p,{mode:'transient',duration:.03,steps:3000}),high=r.series.filter(s=>s.readings[u.id].voltage>2.5).length*1e-5;
  near(high,factor*1e-2,1.2e-4);
 }
});
test('several LEDs, diodes and resistors in one body behave like separate parts',()=>{
 const {p,add,gnd}=circuit();gnd();add('dc',5,['VCC','GND']);const d=add('rgbled',null,['R','G','B','GND']);['R','G'].forEach(n=>add('resistor',220,['VCC',n]));
 const i=simulate(p).readings[d.id].meta.segmentCurrents;near(i[0],(5-1.9)/230,1e-6);near(i[1],(5-2.8)/230,1e-6);near(i[2],0,1e-8);
 const net=circuit();net.gnd();net.add('dc',10,['VCC','GND']);const pack=net.add('resnet',1000,['A','VCC','B','GND'],{elements:[['r',0,1],['r',2,3]]});net.add('resistor',1000,['A','GND']);net.add('resistor',3000,['VCC','B']);
 const four={...pack,art:{pins:[[0,0],[0,0],[0,0],[0,0]]}};net.p.components[net.p.components.indexOf(pack)]=four;
 const r=simulate(net.p),v=r.readings[four.id].pinVoltages;near(v[0],5,1e-6);near(v[2],2.5,1e-6);
 for(const [arrangement,expected]of [[0,4.3],[1,null],[2,null]]){const q=circuit();q.gnd();q.add('dc',5,['A','GND']);const x=q.add('dualdiode',.7,arrangement===1?['OUT','B','A']:arrangement===2?['A','OUT','M']:['A','B','OUT'],{arrangement});q.add('resistor',1e4,['OUT','GND']);const label=q.net('OUT'),out=volts(simulate(q.p),label);near(out,expected??(arrangement===2?3.6:4.3),.01);assert.equal(elementsOf(x).length,2);}
 for(const bad of ['r',[],[['x',0,1]],[['r',0]],[['r',0,-1]],[['r',0,1,-5]]])assert.throws(()=>validateProject({...p,components:[{...d,elements:bad}]}),/internos/);
});
test('a digital transistor switches from a logic output through its own resistors',()=>{
 for(const [type,on,off,supply]of [['npnbias',5,0,'E'],['pnpbias',0,5,'E']])for(const semiconductors of ['ideal','physical']){
  const run=level=>{const {p,add,gnd}=circuit();gnd();add('dc',5,['VCC','GND']);add('dc',level,['IN','GND']);const q=add(type,10000,type==='npnbias'?['OUT','IN','GND']:['OUT','IN','VCC'],{baseEmitterResistance:10000});const load=add('resistor',1000,type==='npnbias'?['VCC','OUT']:['OUT','GND']);const r=simulate(p,{semiconductors});return [r.readings[load.id].voltage,r.readings[q.id].terminalCurrents];};
  const [high,i]=run(on);assert.ok(high>4.8,type+high);near(i.reduce((a,b)=>a+b,0),0,1e-12);assert.ok(Math.abs(run(off)[0])<1e-3,supply);
  // Base current: what R1 lets through, less what R2 takes.
  near(Math.abs(i[1]),(5-.67)/10000,2e-5);
 }
});
test('tubes reach the operating point of their data sheets',()=>{
 for(const [type,part,va,vg,vs,ia]of [['triode','ECC83',250,-2,0,1e-3],['triode','ECC82',250,-8.5,0,1.05e-2],['triode','ECC88',90,-1.3,0,1.5e-2],['pentode','EL84',250,-7.3,250,4.8e-2],['pentode','EL34',250,-13.5,250,.1],['pentode','6L6GC',250,-14,250,7.2e-2]]){
  const {p,add,gnd}=circuit();gnd();add('dc',va,['A','GND']);add('dc',vg,['G','GND']);if(vs)add('dc',vs,['S','GND']);
  const t=add(type,null,vs?['A','G','GND','S']:['A','G','GND']);Object.assign(t,applyPart(t,part));const i=simulate(p,{faults:false}).readings[t.id].current;assert.ok(Math.abs(i/ia-1)<.08,part+' '+i);
 }
});
test('relays move every pole, and a latching one remembers',()=>{
 const {p,add,gnd}=circuit();gnd();add('pwl',0,['S','GND'],{points:'0 0, 10m 0, 11m 5, 30m 5, 31m 0, 1 0',repeat:0});add('pwl',0,['R','GND'],{points:'0 0, 60m 0, 61m 5, 80m 5, 81m 0, 1 0',repeat:0});add('dc',5,['VCC','GND']);
 const k=add('relaylatch',5,['S','GND','R','GND','VCC','','OUT','VCC','','OUT2']);add('resistor',1000,['OUT','GND']);add('resistor',1000,['OUT2','GND']);
 const r=simulate(p,{mode:'transient',duration:.1,steps:100}),v=t=>r.series[t].readings[k.id].pinVoltages.filter((_,i)=>i===6||i===9).map(Math.round);
 assert.deepEqual([v(5),v(25),v(50),v(95)],[[0,0],[5,5],[5,5],[0,0]]);
});
test('switching regulators hold their output, in the operating point and while switching',()=>{
 const buck=(vin,load,extra={})=>{const {p,add,gnd,net}=circuit();gnd();const s=add('dc',vin,['IN','GND'],{ratings:{maxCurrent:20}});add('buckreg',5,['IN','IN','GND','SW','OUT'],{frequency:150000,maxCurrent:5,...extra});add('schottky',.4,['GND','SW'],{ratings:{maxCurrent:10}});add('inductor',3.3e-5,['SW','OUT'],{ratings:{maxCurrent:10}});add('electrolytic',2.2e-4,['OUT','GND']);add('resistor',load,['OUT','GND'],{ratings:{maxPower:50}});return [p,net('OUT'),s];};
 for(const [vin,load]of [[12,5],[24,2.5],[8,50]]){
  const [p,out,source]=buck(vin,load);near(volts(simulate(p),out),5,.03);
  const r=simulate(p,{mode:'transient',duration:.008,steps:800}),tail=r.series.slice(-200),mean=tail.reduce((s,x)=>s+x.nodes[r.topology.cp[out.id][0]],0)/200;near(mean,5,.06);
  // Input power is output power plus the losses, never less.
  if(load<10){const input=-tail.reduce((s,x)=>s+x.readings[source.id].current,0)/200*vin;assert.ok(input>.6*25/load,'potencia de entrada '+input);}
 }
 const boost=(load)=>{const {p,add,gnd,net}=circuit();gnd();add('dc',5,['IN','GND'],{ratings:{maxCurrent:20}});add('boostreg',12,['IN','IN','GND','SW','OUT'],{frequency:400000,maxCurrent:4});add('inductor',2.2e-5,['IN','SW'],{ratings:{maxCurrent:20}});add('schottky',.4,['SW','OUT'],{ratings:{maxCurrent:10}});add('electrolytic',4.7e-5,['OUT','GND']);add('resistor',load,['OUT','GND'],{ratings:{maxPower:20}});return [p,net('OUT')];};
 for(const load of [100,24]){const [p,out]=boost(load),r=simulate(p,{mode:'transient',duration:.006,steps:300});near(r.series.slice(-50).reduce((s,x)=>s+x.nodes[r.topology.cp[out.id][0]],0)/50,12,.3);}
});
test('converter modules conserve power, and the charge pump inverts its supply',()=>{
 const {p,add,gnd,net}=circuit();gnd();const s=add('dc',24,['IN','GND']);add('dcdc',5,['IN','GND','A','B'],{efficiency:.8,quiescentCurrent:0,minimumInput:9});add('resistor',10,['A','B'],{ratings:{maxPower:5}});add('resistor',1e6,['B','GND']);
 const r=simulate(p,{mode:'transient',duration:.01,steps:200});near(-r.readings[s.id].current*24,2.5/.8,.02);
 const c=circuit();c.gnd();c.add('dc',5,['VCC','GND']);c.add('chargepump',1e4,['VCC','P','N','GND','OUT']);c.add('capacitor',1e-5,['P','N']);c.add('capacitor',1e-5,['GND','OUT']);c.add('resistor',5000,['OUT','GND']);const out=c.net('OUT');
 near(volts(simulate(c.p,{mode:'transient',duration:.02,steps:400}),out),-4.93,.06);near(volts(simulate(c.p),out),-4.95,.03);void net;
});
test('an instrumentation amplifier takes its gain from RG, and the LM386 from its capacitor',()=>{
 for(const [rg,gain]of [[499,100],[5489,10]]){const {p,add,gnd,net}=circuit();gnd();add('dc',12,['VP','GND']);add('dc',-12,['VN','GND']);add('dc',2.01,['A','GND']);add('dc',2,['B','GND']);add('inampsupply',1,['A','B','R1','R2','VP','VN','GND','OUT']);add('resistor',rg,['R1','R2']);add('resistor',1e4,['OUT','GND']);const out=net('OUT');near(volts(simulate(p),out),.01*gain,.01*gain*.004);}
 for(const [bypass,gain]of [[0,20],[1,200]]){const {p,add,gnd}=circuit();gnd();add('dc',9,['VS','GND']);add('ac',.005,['IN','GND'],{frequency:1000});const u=add('audioamp',20,['IN','GND','G1','G8','VS','GND','OUT']);if(bypass)add('capacitor',1e-4,['G1','G8']);add('resistor',1000,['OUT','GND']);const r=simulate(p,{mode:'transient',duration:.004,steps:800,initialConditions:'op'}),v=r.series.slice(400).map(s=>s.readings[u.id].voltage);near((Math.max(...v)-Math.min(...v))/.01,gain,gain*.03);}
});
test('every added board runs a sketch, reads its analogue input and drives a pin',()=>{
 for(const type of addedBoards){
  const b=boardSpecs[type],led=Object.keys(b.gpioToTerminal).map(Number).find(p=>b.pwmPins.includes(p)&&!b.analogPins.includes(p))??0,analog=Object.keys(b.gpioToTerminal).map(Number).find(p=>b.analogPins.includes(p)&&p!==led),name=Object.entries(b.analogNames).find(([,p])=>p===analog)?.[0]??analog;
  const nets=boardPins[type].map((_,i)=>i===b.supplyTerminal||(b.linked||[]).includes(i)?'VCC':b.groundPins.includes(i)?'GND':i===b.gpioToTerminal[analog]?'IN':i===b.gpioToTerminal[led]?'OUT':'');
  const {p,add,gnd}=circuit();gnd();add('dc',b.voltage,['VCC','GND']);add('dc',b.voltage/2,['IN','GND']);const u=add(type,null,nets,{firmware:`void setup(){Serial.begin(9600);pinMode(${led},OUTPUT);}\nvoid loop(){int v=analogRead(${name});Serial.println(v);digitalWrite(${led},v>100?HIGH:LOW);delay(1);}`});add('resistor',10000,['OUT','GND']);
  const m=simulate(p,{mode:'transient',duration:.01,steps:100}).readings[u.id];assert.equal(m.meta.runtimeError,null,type+' '+m.meta.runtimeError);
  near(Number(m.meta.serialOutput.trim().split('\n').at(-1)),(2**b.adcBits-1)/2,3);assert.ok(m.pinVoltages[b.gpioToTerminal[led]]>.95*b.voltage,type);assert.equal(pins(makeComponent(type,0,0)).length,boardPins[type].length);
 }
});
test('current sources take any waveform, and FM and gaussian noise are what they say',()=>{
 const {p,add,gnd}=circuit();gnd();add('isource',.002,['GND','OUT'],{waveform:0,frequency:100,offset:.001});const r=add('resistor',1000,['OUT','GND']),run=simulate(p,{mode:'transient',duration:.01,steps:400});near(Math.max(...run.series.map(s=>s.readings[r.id].voltage)),3,1e-3);near(Math.min(...run.series.slice(1).map(s=>s.readings[r.id].voltage)),-1,1e-3);
 const c={type:'funcgen',value:2,frequency:1000,waveform:7,modulationFrequency:100,modulationDepth:0};near(sourceWaveform(c,1.23e-4),2*Math.sin(2*Math.PI*.123),1e-12);
 const samples=Array.from({length:20000},(_,i)=>sourceWaveform({type:'funcgen',value:3,frequency:1000,waveform:8},(i+.5)/2000)),mean=samples.reduce((a,b)=>a+b,0)/samples.length;near(mean,0,.08);near(Math.sqrt(samples.reduce((a,b)=>a+(b-mean)**2,0)/samples.length),3,.08);
 assert.ok(parsePwl(byType.isource.points).length>2);
});
test('KiCad symbols of these families reach the right terminals',()=>{
 const pin=(number,name='',type='passive',x=0,y=0)=>({number:String(number),name,type,x,y}),read=(lib,name,list,{description='',value=name,reference='U1',units=1,all=list}={})=>recognize({lib,name,value,description,reference,units,pins:all,sim:{device:'',type:'',params:'',pins:''},excluded:false},{pins:list,unit:1});
 const rgb=read('Device','LED_KBRG',[pin(1,'K'),pin(2,'BA'),pin(3,'RA'),pin(4,'GA')]);assert.equal(rgb.type,'rgbled');assert.deepEqual(rgb.pins,['3','4','2','1']);assert.equal(rgb.props.commonAnode,0);
 const pack=read('Device','R_Pack02',[pin(1,'R1.1'),pin(2,'R2.1'),pin(3,'R2.2'),pin(4,'R1.2')],{value:'4k7'});assert.deepEqual([pack.type,pack.props.value,pack.pins],['resnet',4700,['1','4','2','3']]);
 const bat=read('Diode','BAT54C',[pin(1),pin(2),pin(3)],{description:'dual schottky barrier diode, common cathode'});assert.deepEqual([bat.type,bat.props.arrangement],['dualdiode',0]);
 const dtc=read('Transistor_BJT','DTC143E',[pin(1,'B'),pin(2,'E'),pin(3,'C')],{description:'Digital NPN Transistor, 4k7/4k7, SOT-23'});assert.deepEqual([dtc.type,dtc.pins,dtc.props.value,dtc.props.baseEmitterResistance],['npnbias',['3','1','2'],4700,4700]);
 const buck=read('Regulator_Switching','LM2596S-5',[pin(1,'VIN'),pin(2,'OUT'),pin(3,'GND'),pin(4,'FB'),pin(5,'~{ON}/OFF')],{description:'5V 3A Step-Down Voltage Regulator, 150kHz'});assert.deepEqual([buck.type,buck.pins,buck.props.value,buck.props.frequency,buck.props.activeLow],['buckreg',['1','5','3','2','4'],5,150000,1]);
 const count=logicPins.hc161.map((q,i)=>({q,number:logicChips.hc161.pads.split(',')[i]})),list=count.map(({number},i)=>pin(number,i===9?'VCC':i===10?'GND':'x'+i,i<9?'input':i<11?'power_in':'output'));assert.equal(read('74xx','74LS161',list).type,'hc161');
 // One pin that disagrees with the pinout is enough to leave the part without a model.
 assert.equal(read('74xx','74LS161',list.map((q,i)=>i===0?{...q,type:'output'}:q)),null);
 // Tubes of a private library share their pin names with thyristors.
 const heater=[pin(4,'F1'),pin(5,'F1'),pin(9,'F2')],half=[pin(6,'A'),pin(7,'G'),pin(8,'K')],tube=read('mis-valvulas','ECC83',half,{units:3,all:[...half,...heater]});assert.deepEqual([tube.type,tube.pins,tube.props.value],['triode',['6','7','8'],100]);
 assert.equal(read('mis-valvulas','12AX7',half).props.value,100);assert.equal(read('mis-valvulas','ECC83',heater,{units:3,all:[...half,...heater]}).type,'resnet');
 assert.equal(read('Triac_Thyristor','C106DG',half).type,'scr');
});
