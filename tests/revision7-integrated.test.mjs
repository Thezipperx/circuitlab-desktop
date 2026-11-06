import test from 'node:test';
import assert from 'node:assert/strict';
import {simulate,checkCircuit} from '../dist/engine.mjs';
import {buildKnown,knownCatalog} from '../dist/known-components.mjs';
import {descriptorCurrents} from '../dist/device-core.mjs';
import {validateProject} from '../dist/project.mjs';
import {makeComponent,pins} from '../dist/catalog.mjs';
function network(name='R7 integrated regression'){
 const p={version:1,id:'r7-integrated',name,components:[],wires:[]},nets=new Map();
 const add=(type,names,value,extra={})=>{const j=p.components.length,c=makeComponent(type,1500+j*900,1500+j*900,p.components);Object.assign(c,extra);if(value!==undefined)c.value=value;p.components.push(c);pins(c).forEach((point,i)=>{const name=names[i];if(name===null)return;assert.notEqual(name,undefined,`${type}.${i}`);if(!nets.has(name))nets.set(name,-1000-nets.size*40);const x=c.x+(point.x<c.x?-1:1)*(300+i*10),y=nets.get(name);p.wires.push({id:'w'+j+'_'+i,points:[point,{x,y:point.y},{x,y},{x:-1000,y}]});});return c;};return {p,add,nets};
}
function conserved(p,r){let maxKCL=0,maxPower=0,maxTerminal=0;for(const row of r.series.filter(x=>!x.synthetic)){const sums=Array(r.topology.nodes.length).fill(0);let power=0;for(const c of p.components){const v=row.readings[c.id];assert.ok([v.voltage,v.current,v.power,...v.terminalCurrents].every(Number.isFinite));power+=v.power;maxTerminal=Math.max(maxTerminal,Math.abs(v.terminalCurrents.reduce((a,b)=>a+b,0)+(v.referenceCurrent||0)));v.terminalCurrents.forEach((i,pin)=>{const n=r.topology.cp[c.id][pin];if(n>=0)sums[n]+=i;});}maxKCL=Math.max(maxKCL,...sums.map(Math.abs));maxPower=Math.max(maxPower,Math.abs(power));}return {maxKCL,maxPower,maxTerminal};}
function ulnFixture(input=5,load=1000,gain=1000){const f=network('R7 ULN finite current collector');f.add('ground',['g']);f.add('dc',['base','g'],input);f.add('dc',['v','g'],12);const u=f.add('uln2003',['base',...Array(6).fill('g'),'g','out',...Array(6).fill('g'),'v'],undefined,{currentGain:gain});const resistor=f.add('resistor',['v','out'],load);return {...f,u,resistor};}
function schmittOscillator(){const f=network('R7 Schmitt RC oscillator');f.add('dc',['v','g'],5);f.add('ground',['g']);const u=f.add('hc14',['a','v','g','y']);const resistor=f.add('resistor',['y','a'],1000);const capacitor=f.add('capacitor',['a','g'],1e-6);return {...f,u,resistor,capacitor};}
function allIntegratedFixture(){
 const f=network('R7 eight IC regulated RC sequencer and driver'),{add}=f;add('ground',['g']);add('dc',['raw','g'],9);add('dc',['power','g'],12);
 const regulator=add('lm317',['raw','v','adj']);add('resistor',['v','adj'],240);add('resistor',['adj','g'],720);
 const sensor=add('lm35',['v','g','sensor'],undefined,{temperature:40});add('resistor',['sensor','g'],1000);
 const schmitt=add('hc14',['rc','v','g','clock']);add('resistor',['clock','rc'],1000);add('capacitor',['rc','g'],1e-6);
 const decade=add('cd4017',['clock','g','g','v','g',...Array.from({length:10},(_,i)=>'q'+i),'carry']);for(let i=0;i<10;i++)add('resistor',['q'+i,'g'],10000);
 const serial=add('hc595',['carry','clock','clock','v','g','v','g',...Array.from({length:8},(_,i)=>'bit'+i),'shift']);
 const parallel=add('hc165',[...Array.from({length:8},(_,i)=>'bit'+i),'g','clock','g','q0','v','g','h','nh']);add('resistor',['h','g'],10000);add('resistor',['nh','g'],10000);add('resistor',['shift','g'],10000);
 const uln=add('uln2003',[...Array.from({length:7},(_,i)=>'bit'+i),'g',...Array.from({length:7},(_,i)=>'collector'+i),'power']);for(let i=0;i<7;i++)add('resistor',['power','collector'+i],1000);add('resistor',['bit7','g'],10000);
 const bridge=add('l293d',['h','nh','v','q0','q5','v','v','power','g','y1','y2','y3','y4']);add('resistor',['y1','y2'],100);add('resistor',['y3','y4'],100);
 return {...f,regulator,sensor,schmitt,decade,serial,parallel,uln,bridge};
}
const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}, tolerance ${t}`);
const physical=(p,r)=>{const e=conserved(p,r);assert.ok(e.maxKCL<1e-8,JSON.stringify(e));assert.ok(e.maxPower<1e-7,JSON.stringify(e));assert.ok(e.maxTerminal<1e-8,JSON.stringify(e));};
function expectedCollector(input,load,gain){const limit=Math.max(0,input-1.2)/2700*gain;let low=.9,high=12;for(let i=0;i<100;i++){const v=(low+high)/2,a=(v-.9)/2,current=a*limit/(a+limit),residual=current+(v-12)*(1/load+1e-10);if(residual>0)high=v;else low=v;}return (low+high)/2;}
function shiftReference(f,offset){const ground=f.p.components.find(c=>c.type==='ground'),wire=f.p.wires.find(w=>w.id==='w'+f.p.components.indexOf(ground)+'_0'),y=-1000-f.nets.size*40;f.nets.set('ref',y);wire.points.at(-1).y=y;wire.points.at(-2).y=y;f.add('dc',['g','ref'],offset);return f;}
test('R7 ULN near beta*IB = load current converges to the unique passive-law root in DC and transient',()=>{
 for(const mode of ['dc','transient']){const f=ulnFixture(1.21,2997),p=validateProject(f.p);assert.deepEqual(checkCircuit(p),[]);const r=simulate(p,{mode,duration:.02,steps:200,faults:false});near(r.readings[f.u.id].voltage,expectedCollector(1.21,2997,1000));physical(p,r);}
});
test('R7 ULN crosses both sides of its finite-current knee without weakening the current law',()=>{
 for(const input of [1.20000001,1.20001,1.201,1.21,1.3,3.3,5])for(const gain of [1,10,1000])for(const ratio of [.8,.95,1,1.05,1.2]){const load=11.1/((input-1.2)/2700*gain)*ratio,f=ulnFixture(input,load,gain),r=simulate(f.p,{mode:'dc',faults:false});near(r.readings[f.u.id].voltage,expectedCollector(input,load,gain),1e-6);assert.ok(r.readings[f.u.id].collectorCurrents[0]>=0);physical(f.p,r);}
});
test('R7 ULN reference translation, clamped collectors and COM diode preserve passivity and KCL',()=>{
 for(const offset of [-7,0,9])for(const voltage of [null,-1,0,.9,.91,15]){const f=shiftReference(ulnFixture(1.21,2997),offset);if(voltage!==null)f.add('dc',['out','g'],voltage);const r=simulate(f.p,{mode:'dc',faults:false}),read=r.readings[f.u.id];near(read.voltage,voltage===null?expectedCollector(1.21,2997,1000):voltage,1e-6);if(voltage!==null&&voltage<=.9)near(read.collectorCurrents[0],0,1e-12);physical(f.p,r);}
});
test('R7 ULN exact collector Jacobian equals finite differences and keeps the descriptor current law',()=>{
 const component={...knownCatalog.find(c=>c.type==='uln2003')},v=[1.21,...Array(6).fill(0),0,1.2,...Array(6).fill(0),12],describe=x=>buildKnown(component,{v:x,prior:{},dc:true}),d=describe(v),current=descriptorCurrents(d,v)[8],g=d.branches.find(b=>b.p===8&&b.n===7).g,gm=d.couplings.find(b=>b.p===8&&b.cp===0).g;
 for(const [pin,slope]of [[8,g],[0,gm]]){const delta=1e-7,a=v.slice(),b=v.slice();a[pin]+=delta;b[pin]-=delta;const derivative=(descriptorCurrents(describe(a),a)[8]-descriptorCurrents(describe(b),b)[8])/(2*delta);near(derivative,slope+(pin===8?1e-10:0),1e-7);}near(current,.15*(.01/2700*1000)/(.15+.01/2700*1000)+(1.2-12)*1e-10,1e-12);
});
test('R7 ULN input leakage below the Darlington threshold does not activate or amplify a channel',()=>{
 for(const input of [1e-14,.5,1.1999,1.2]){const f=ulnFixture(input),r=simulate(f.p,{mode:'dc',faults:false}),read=r.readings[f.u.id];assert.equal(read.channels[0],false);assert.equal(read.active,false);assert.equal(read.collectorCurrents[0],0);near(read.terminalCurrents[0],input*1e-10,1e-14);near(read.voltage,(12/1000+12e-10)/(1/1000+2e-10),1e-7);physical(f.p,r);}
});
test('R7 HC14 RC feedback oscillates with the analytical Schmitt period as dt is refined',()=>{
 const expected=2*1050e-6*Math.log(1.5);let coarseError;
 for(const steps of [200,1000,2000]){const f=schmittOscillator(),r=simulate(f.p,{mode:'transient',duration:.006,steps,faults:false}),rise=r.series.slice(2).filter((row,i)=>row.readings[f.u.id].active&&!r.series[i+1].readings[f.u.id].active).map(row=>row.time);assert.ok(rise.length>=5,'actual oscillations required');const periods=rise.slice(1).map((time,i)=>time-rise[i]),period=periods.reduce((a,b)=>a+b)/periods.length,error=Math.abs(period-expected),dt=.006/steps;near(period,expected,4*dt);if(steps===200)coarseError=error;if(steps===2000)assert.ok(error<coarseError);physical(f.p,r);}
});
test('R7 HC14 oscillation survives JSON continuation, reversed component order and translated ground',()=>{
 for(const offset of [-4,0,7]){const f=shiftReference(schmittOscillator(),offset),o={mode:'transient',duration:.006,steps:1000,faults:false},whole=simulate(f.p,o),first=simulate(f.p,{...o,duration:.0024,steps:400}),second=simulate(f.p,{...o,duration:.0036,steps:600,initialState:JSON.parse(JSON.stringify(first.state))});assert.deepEqual(second.state.devices,whole.state.devices);near(second.readings[f.u.id].voltage,whole.readings[f.u.id].voltage);physical(f.p,whole);const reversed=structuredClone(f.p);reversed.components.reverse();const rr=simulate(reversed,o);assert.deepEqual(rr.state.devices,whole.state.devices);near(rr.readings[f.u.id].voltage,whole.readings[f.u.id].voltage);}
});
test('R7 HC14 frozen phase preserves its accepted state while the event phase samples one immutable voltage vector',()=>{
 const c={...knownCatalog.find(c=>c.type==='hc14')},prior=Object.freeze({high:true}),sampleV=[3.1,5,0,0],first=buildKnown(c,{v:sampleV,prior,dc:false,holdSequential:true});assert.deepEqual(first.next,prior);const second=buildKnown(c,{v:[2.8,5,0,0],sampleV,prior,dc:false});assert.equal(second.next.high,false);assert.equal(second.meta.active,false);
});
function cascade(){const f=network('R7 paired shift and latch clock'),{add}=f;add('ground',['g']);add('dc',['v','g'],5);add('clock',['clock','g'],5,{frequency:20,duty:.5});add('clock',['data','g'],5,{frequency:7,duty:.5});const a=add('hc595',['data','clock','clock','v','g','v','g',...Array.from({length:8},(_,i)=>'a'+i),'serial']);const b=add('hc595',['serial','clock','clock','v','g','v','g',...Array.from({length:8},(_,i)=>'b'+i),null]);for(const prefix of ['a','b'])for(let i=0;i<8;i++)add('resistor',[prefix+i,'g'],10000);return {...f,a,b};}
test('R7 two cascaded HC595s latch and shift simultaneously from previous bytes and retain bit order',()=>{
 const f=cascade(),r=simulate(f.p,{mode:'transient',duration:1,steps:1000,faults:false});let shiftA=0,shiftB=0,latchA=0,latchB=0,clock=true,edges=0;
 for(const row of r.series.filter(x=>!x.synthetic)){const va=row.readings[f.a.id].pinVoltages,level=va[1]>2.5;if(!clock&&level){edges++;latchA=shiftA;latchB=shiftB;shiftB=((shiftB<<1)|((shiftA>>7)&1))&255;shiftA=((shiftA<<1)|(va[0]>2.5?1:0))&255;}clock=level;const a=row.readings[f.a.id],b=row.readings[f.b.id];assert.equal(a.shift,shiftA);assert.equal(b.shift,shiftB);assert.equal(a.latched,latchA);assert.equal(b.latched,latchB);}assert.equal(edges,20);physical(f.p,r);const reversed=structuredClone(f.p);reversed.components.reverse();assert.deepEqual(simulate(reversed,{mode:'transient',duration:1,steps:1000,faults:false}).state.devices,r.state.devices);
});
test('R7 all eight ICs form a regulated RC sequencer, registers, sensor and two loaded drivers with simultaneous state semantics',()=>{
 const f=allIntegratedFixture(),p=validateProject(f.p),o={mode:'transient',duration:.01,steps:1000,faults:false};assert.deepEqual(checkCircuit(p),[]);const r=simulate(p,o);let priorClock=null,count=0,shift=0,latched=0,parallel=0,edges=0;
 for(let i=1;i<r.series.length;i++){const row=r.series[i],level=i===1?true:r.series[i-1].readings[f.schmitt.id].active,rising=priorClock===false&&level,oldCount=count,oldShift=shift,oldLatched=latched;if(rising){edges++;count=(count+1)%10;latched=oldShift;shift=((oldShift<<1)|(oldCount<5?1:0))&255;}if(oldCount!==0)parallel=oldLatched;else if(rising)parallel=(parallel<<1)&255;priorClock=level;assert.equal(row.readings[f.decade.id].count,count);assert.equal(row.readings[f.serial.id].shift,shift);assert.equal(row.readings[f.serial.id].latched,latched);assert.equal(row.readings[f.parallel.id].shift,parallel);near(row.readings[f.sensor.id].voltage,.4*1000/1000.1,1e-7);assert.equal(row.readings[f.regulator.id].regulated,true);assert.equal(row.readings[f.bridge.id].supplyValid,true);for(let bit=0;bit<7;bit++)assert.equal(row.readings[f.uln.id].channels[bit],!!(latched&(1<<bit)));}
 assert.ok(edges>=10);physical(p,r);const first=simulate(p,{...o,duration:.004,steps:400}),last=simulate(p,{...o,duration:.006,steps:600,initialState:JSON.parse(JSON.stringify(first.state))});assert.deepEqual(last.state.devices,r.state.devices);physical(p,last);const reversed=structuredClone(p);reversed.components.reverse();assert.deepEqual(simulate(reversed,o).state.devices,r.state.devices);
});
