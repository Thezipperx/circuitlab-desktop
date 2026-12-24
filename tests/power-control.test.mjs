// PWM controllers with their external parts, half-bridge drivers, off-line regulators, the PLL,
// isolators, stepper motors, trigger devices and the less common logic chips.
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent} from '../dist/catalog.mjs';
import {loadExample} from '../dist/examples.mjs';
import {simulate} from '../dist/engine.mjs';
import {logicChips} from '../dist/logic-devices.mjs';
import {controllerTiming} from '../dist/converter-control.mjs';
import {recognize} from '../dist/kicad/symbols.mjs';

const near=(a,b,t)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
function circuit(){const p={version:1,id:'x',name:'x',components:[],wires:[]};let row=0;const add=(type,value,nets,extra={})=>{const c=Object.assign(makeComponent(type,0,200*row++,p.components),value===null?{}:{value},extra);c.netPins=Object.fromEntries(nets.map((n,i)=>[i,n]));p.components.push(c);return c;};add('ground',0,['GND']);return {p,add};}
const example=(type,options={})=>{const p=loadExample('component-'+type),r=simulate(p,{...p.simulation,mode:'transient',faults:false,...options});return {p,r,of:ref=>p.components.find(c=>c.ref===ref||c.type===ref)};};
const tail=(r,read,share=4)=>{const list=r.series.slice(-Math.floor(r.series.length/share)).map(read);return {mean:list.reduce((a,b)=>a+b,0)/list.length,low:Math.min(...list),high:Math.max(...list)};};

test('each controller holds its output with the frequency that its resistor and capacitor set',()=>{
 for(const [type,volts,margin,hz]of [['uc3842',18,.2,1.72/(1e4*1.8e-9)],['tl494',5,.15,1.1/(12000*1.8e-9)]]){const {p,r,of}=example(type),out=tail(r,s=>s.readings[p.components.filter(c=>c.type==='resistor').at(-1).id].voltage);near(out.mean,volts,margin);assert.ok(out.high-out.low<.1);near(r.readings[of(type).id].meta.switchingFrequency,hz,hz*.001);}
 const between=(kind,a)=>kind==='resistor'?{3:1e4,4:100,5:5600}[a]??null:1e-9;
 near(controllerTiming({type:'sg3525'},between).frequency,1/(1e-9*(.7*5600+300)),1);assert.equal(controllerTiming({type:'uc3842'},()=>null),null);
});
test('the UC3842 waits for its start voltage, and the 3844 stops at half a cycle',()=>{
 const run=(vcc,extra)=>{const {p,add}=circuit();add('dc',vcc,['VCC','GND']);add('resistor',1e4,['REF','RC']);add('capacitor',1e-9,['RC','GND']);const u=add('uc3842',2.5,['','GND','GND','RC','REF','VCC','OUT','GND'],extra);add('resistor',1000,['OUT','GND']);const r=simulate(p,{mode:'transient',duration:1e-4,steps:2000});return [r.readings[u.id].meta,tail(r,s=>s.readings[u.id].pinVoltages[6]>vcc/2?1:0,2).mean];};
 assert.equal(run(12,{})[0].powered,false);near(run(18,{})[1],.96,.03);near(run(18,{halfRate:1})[1],.48,.03);assert.equal(run(12,{onVoltage:8.4,offVoltage:7.6})[0].powered,true);
});
test('the outputs of the SG3525 alternate after the soft start',()=>{
 const {p,r,of}=example('sg3525'),u=of('sg3525').id,rows=r.series.slice(1),both=rows.filter(s=>s.readings[u].pinVoltages[10]>6&&s.readings[u].pinVoltages[13]>6).length;assert.equal(both,0);
 assert.ok(rows.slice(0,80).every(s=>s.readings[u].pinVoltages[13]<1));near(tail(r,s=>s.readings[u].pinVoltages[13]>6?1:0).mean,.283,.03);
});
test('a half bridge follows its input, and the off-line regulator skips cycles to regulate',()=>{
 const {r,of}=example('gatedriver'),u=of('gatedriver').id,mids=r.series.slice(-250),up=mids.filter(s=>s.readings[u].pinVoltages[1]>2.5);assert.ok(up.filter(s=>s.readings[u].pinVoltages[6]>23).length>.95*up.length);assert.ok(mids.filter(s=>s.readings[u].pinVoltages[1]<2.5&&s.readings[u].pinVoltages[6]>1).length<.05*mids.length);
 const fly=example('offline'),load=fly.p.components.filter(c=>c.type==='resistor').at(-1).id,out=tail(fly.r,s=>s.readings[load].voltage);near(out.mean,4.9,.35);assert.ok(out.high-out.low<.15);
});
test('the PLL locks, the astable keeps its period and the one-shot lasts 2.48 RC',()=>{
 const pll=example('cd4046');near(pll.r.readings[pll.of('cd4046').id].meta.frequency,3000,60);
 const ast=example('cd4047'),q=ast.r.series.map(s=>s.readings[ast.of('cd4047').id].voltage>2.5),rises=q.map((v,i)=>v&&!q[i-1]?ast.r.series[i].time:null).filter(t=>t);near((rises.at(-1)-rises[0])/(rises.length-1),4.4e-3,4e-5);
 const {p,add}=circuit();add('dc',5,['VCC','GND']);add('pwl',0,['T','GND'],{points:'0 0, 1m 0, 1001u 5, 9m 5',repeat:0});add('resistor',1e5,['R','RC']);add('capacitor',1e-8,['C','RC']);const u=add('cd4047',5,['C','R','RC','VCC','GND','GND','T','GND','VCC','GND','','Q','']);const r=simulate(p,{mode:'transient',duration:.008,steps:1600});near(r.series.filter(s=>s.readings[u.id].voltage>2.5).length*5e-6,2.48e-3,2e-5);
});
test('isolators keep both sides apart and stop when either side is off',()=>{
 const run=(v1,v2,a)=>{const {p,add}=circuit();add('dc',v1,['V1','GND']);add('dc',v2,['V2','G2']);add('dc',50,['G2','GND']);add('dc',a,['A','GND']);const u=add('digiso',5,['V1','GND','','V2','G2','','A','B','G2','D']);add('resistor',1e4,['B','G2']);const v=simulate(p).readings[u.id].pinVoltages;return v[7]-v[4];};
 near(run(5,3.3,5),3.3,.05);near(run(5,3.3,0),0,.05);near(run(0,3.3,0),3.3,.05);near(run(5,0,5),0,.05);
 for(const [kind,lit,dark]of [[0,0,5],[1,5,0],[2,0,5]]){const level=ma=>{const {p,add}=circuit();add('dc',5,['VCC','GND']);add('current',ma/1000,['K','A']);add('resistor',1,['K','GND']);const u=add('logicopto',.005,['A','K','VCC','','OUT','GND'],{outputKind:kind});add('resistor',1000,['VCC','OUT']);return simulate(p).readings[u.id].voltage;};near(level(8),lit,.2);near(level(1),dark,.2);}
 const ac=example('optoac'),u=ac.of('optoac').id,edges=ac.r.series.filter((s,i)=>i&&s.readings[u].voltage>2.5&&ac.r.series[i-1].readings[u].voltage<=2.5).length;assert.ok(edges>=4&&edges<=6,'cruces '+edges);
});
test('steppers follow the drive one step at a time, and stay behind when it is too fast',()=>{
 const turn=hz=>{const {p,add}=circuit();for(const [net,phase]of [['A',90],['B',0]])add('ac',5,[net,'GND'],{frequency:hz,phase});const u=add('stepper',200,['A','GND','B','GND']);return simulate(p,{mode:'transient',duration:.4,steps:2000,faults:false}).readings[u.id].meta.steps;};
 near(turn(10),16,.6);assert.ok(Math.abs(turn(2000))<100,'debe perder pasos');
 const uni=example('stepper6');near(uni.r.readings[uni.of('stepper6').id].meta.steps,29,2.5);
});
test('trigger devices oscillate at the rate of their resistor and capacitor',()=>{
 for(const [type,period]of [['ujt',1e4*1e-7*Math.log((12-1.6)/(12-.65*11.2-.6))],['put',47e4*1e-7*Math.log((12-.8)/(12-6.6))]]){const {r,of}=example(type),u=of(type).id,fires=r.series.filter((s,i)=>i&&s.readings[u].meta.active&&!r.series[i-1].readings[u].meta?.active).map(s=>s.time);assert.ok(fires.length>2,type);near((fires.at(-1)-fires[0])/(fires.length-1),period,period*.05);}
});
test('the added logic chips follow their tables',()=>{
 const bits=(n,count)=>Array.from({length:count},(_,k)=>(n>>k&1)===1),number=list=>list.reduce((s,x,k)=>s+(x?2**k:0),0),alu=logicChips.hc181.rule;
 const F=[(a,b)=>~a,(a,b)=>~(a|b),(a,b)=>~a&b,()=>0,(a,b)=>~(a&b),(a,b)=>~b,(a,b)=>a^b,(a,b)=>a&~b,(a,b)=>~a|b,(a,b)=>~(a^b),(a,b)=>b,(a,b)=>a&b,()=>15,(a,b)=>a|~b,(a,b)=>a|b,a=>a];
 for(let a=0;a<16;a++)for(let b=0;b<16;b++){const run=(s,m,c)=>alu([...bits(a,4),...bits(b,4),...bits(s,4),m,c]),sum=run(9,false,true),less=run(6,false,false);assert.equal(number(sum.slice(0,4)),(a+b)%16);assert.equal(sum[7],a+b<16);assert.equal(number(less.slice(0,4)),(a-b+16)%16);F.forEach((f,s)=>assert.equal(number(run(s,true,true).slice(0,4)),f(a,b)&15));}
 const rises=(type,state,levels,k)=>logicChips[type].step(state,levels,i=>i===k,()=>false);
 for(const [type,top]of [['hc168',10],['hc169',16]]){const count=(s,up)=>rises(type,s,[up,true,false,false,false,false,false,true,false],1);assert.equal(count(top-1,true),0);assert.equal(count(0,false),top-1);}
 let s=0;for(let n=0;n<13;n++)s=rises('cd4033',s,[true,false,true,false,false],0);assert.equal(s,3);assert.equal(number(logicChips.cd4033.rule([false,false,true,false,false],8).slice(2)),0x7f);
 for(const r of Object.values(logicChips))for(const set of r.padSets||(r.pads?[r.pads]:[])){const pads=set.split(',');assert.equal(pads.length,r.inputs.length+2+r.outputs.length,r.type);assert.equal(new Set(pads).size,pads.length,r.type);}
});
test('KiCad symbols of these parts reach the right terminals',()=>{
 const pin=([number,name='',type='passive',x=0,y=0])=>({number:String(number),name,type,x,y}),read=(lib,name,list,description='',extra={})=>{const pins=list.map(pin);return recognize({lib,name,value:name,description,reference:'U1',units:1,pins,sim:{device:'',type:'',params:'',pins:''},excluded:false,...extra},{pins,unit:1});};
 const iso=read('Isolator','ADuM1201AR',[[1,'VDD1','power_in',-8],[2,'VOA','output',-8],[3,'VIB','input',-8],[4,'GND1','power_in',-8],[5,'GND2','power_in',8],[6,'VOB','output',8],[7,'VIA','input',8],[8,'VDD2','power_in',8]],'Dual-channel digital isolator');
 assert.deepEqual([iso.type,iso.pins,iso.props.elements],['digiso',['1','4',null,'8','5',null,'7','2','3','6'],[['i',6,7,1],['i',8,9,0]]]);
 const relay=read('Relay','G6H-2',[[1,'','passive',-10.16,7.62],[2,'','passive',-2.54,7.62],[3,'','passive',0,-7.62],[4,'','passive',2.54,7.62],[7,'','passive',12.7,7.62],[8,'','passive',10.16,-7.62],[9,'','passive',7.62,7.62],[10,'','passive',-10.16,-7.62]],'Dual pole relay');
 assert.deepEqual([relay.type,relay.pins],['relay2',['1','10','3','2','4','8','9','7']]);
 const adc=read('Analog_ADC','MCP3204',[...[1,2,3,4].map((n,i)=>[n,'CH'+i,'input']),[7,'DGND','power_in'],[8,'~{CS}/SHDN','input'],[9,'Din','input'],[10,'Dout','output'],[11,'CLK','input'],[12,'AGND','power_in'],[13,'Vref','input'],[14,'Vdd','power_in']]);
 assert.deepEqual([adc.type,adc.props.resolution,adc.pins],['mcp3008',1,['1','2','3','4',null,null,null,null,'14','13','12','11','10','9','8','7']]);
 const rom=read('Memory_EEPROM','24LC64',[[1,'A0','input'],[2,'A1','input'],[3,'A2','input'],[4,'GND','power_in'],[5,'SDA','bidirectional'],[6,'SCL','input'],[7,'WP','input'],[8,'VCC','power_in']],'I2C Serial EEPROM, 64Kb');assert.deepEqual([rom.type,rom.props.size,rom.pins],['i2ceeprom',64,['1','2','3','4','8','7','6','5']]);
 const pwm=read('Regulator_Controller','UC3845_DIP8',[[1,'COMP'],[2,'FB'],[3,'CS'],[4,'RC'],[5,'GND'],[6,'OUT'],[7,'VCC'],[8,'VREF']],'Current-Mode PWM Controllers');assert.deepEqual([pwm.type,pwm.pins,pwm.props.halfRate,pwm.props.onVoltage],['uc3842',['1','2','3','4','8','7','6','5'],1,8.4]);
 const amp=read('Amplifier_Current','INA240A2D',[[1,'-','input'],[2,'GND','power_in'],[3,'REF2'],[5,'','output'],[6,'V+','power_in'],[7,'REF1'],[8,'+','input']]);assert.deepEqual([amp.type,amp.props.value,amp.pins],['inampsupply',50,['8','1',null,null,'6','2','7','5','3']]);
});
test('live simulation of converters and boards keeps the pace of the capture, not of a shunt resistor',async()=>{
 const {liveRate}=await import('../dist/live.mjs');for(const type of ['uc3842','mcp3008'])near(liveRate(loadExample('component-'+type),'auto',.004),.001,1e-12);near(liveRate(loadExample('charge'),'auto',.005),.001,1e-12);
});
