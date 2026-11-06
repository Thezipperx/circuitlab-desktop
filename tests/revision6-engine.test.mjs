import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {simulate,topology} from '../dist/engine.mjs';
import {buildDigital} from '../dist/digital-devices.mjs';

const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}; tolerance ${t}`);
// Portable, unchanged copies of QA reproductions; the original QA evidence stays untouched.
const fixture=name=>JSON.parse(fs.readFileSync(new URL('./revision6-fixtures/'+name+'.json',import.meta.url),'utf8'));
const target=(p,type)=>p.components.find(c=>c.type===type);
const opts={mode:'transient',duration:.1,steps:200,faults:false};
function conserved(p,r){
 for(const row of r.series.filter(s=>!s.synthetic)){
  const kcl=Array(r.topology.nodes.length).fill(0);let power=0;
  for(const c of p.components){const read=row.readings[c.id];for(const field of ['voltage','current','power'])assert.ok(Number.isFinite(read[field]),c.ref+' '+field);power+=read.power;
   read.terminalCurrents.forEach((i,pin)=>{const n=r.topology.cp[c.id][pin];if(n>=0)kcl[n]+=i;});
   near(read.terminalCurrents.reduce((sum,i)=>sum+i,0)+(read.referenceCurrent||0),0,2e-8);
  }for(const i of kcl)near(i,0,3e-8);near(power,0,1e-6);
 }
}
function network(){
 const p={version:1,id:'r6-tests',name:'R6 independent network',components:[],wires:[]},nets=new Map();
 const add=(type,names,value,extra={})=>{const j=p.components.length,c=makeComponent(type,1000+j*1000,500+j*200,p.components);Object.assign(c,extra);if(value!==undefined)c.value=value;p.components.push(c);
  pins(c).forEach((point,i)=>{const name=names[i];assert.notEqual(name,undefined);if(!nets.has(name))nets.set(name,-100-nets.size*100);const x=c.x+(point.x<c.x?-1:1)*(250+i*20),y=nets.get(name);p.wires.push({id:'w'+j+'_'+i,points:[point,{x,y:point.y},{x,y},{x:0,y}]});});return c;};
 const verify=()=>{const t=topology(p);assert.equal(new Set(Object.values(t.cp).flat()).size,nets.size);};
 return {p,add,verify};
}
function independentToggle(p,r){const d=target(p,'dff');let oldClock=true,q=false,edges=0;
 for(const row of r.series.slice(1)){const read=row.readings[d.id],clock=read.pinVoltages[1]>read.pinVoltages[6]/2;if(!oldClock&&clock){q=!q;edges++;}oldClock=clock;assert.equal(read.q,q,`toggle at ${row.time}`);near(read.pinVoltages[4],q?5*1000/1050:0,1e-6);}
 assert.equal(edges,Math.floor((r.startTime+r.duration)*20+1e-9));
}

test('R6-01 DFF /Q feedback captures exactly once across dt and thermal switches',()=>{
 for(const steps of [200,1000,2000])for(const faults of [false,true]){const p=fixture('digital-dff-toggle-compact'),r=simulate(p,{...opts,steps,faults});independentToggle(p,r);conserved(p,r);}
});
test('R6-01 common-clock DFFs capture pre-event stage values, independent of component order',()=>{
 for(const reverse of [false,true])for(const steps of [150,750]){const p=fixture('digital-dff-shift');if(reverse)p.components.reverse();const chips=p.components.filter(c=>c.type==='dff').sort((a,b)=>a.ref.localeCompare(b.ref)),r=simulate(p,{...opts,duration:.075,steps});
  const edge=r.series.find(s=>s.readings[chips[0].id]?.risingEdge);near(edge.time,.05);assert.deepEqual(chips.map(c=>edge.readings[c.id].q),[true,false]);assert.deepEqual(chips.map(c=>r.readings[c.id].q),[true,false]);conserved(p,r);
 }
});
test('R6-01 eight-stage shift register cannot race through a shared edge',()=>{
 const f=network();f.add('dc',['v','g'],5);f.add('clock',['clk','g'],5,{frequency:20,duty:.5});const chips=[];
 for(let i=0;i<8;i++){const c=f.add('dff',[i?'q'+(i-1):'v','clk','v','v','q'+i,'qb'+i,'v','g'],5);chips.push(c);f.add('resistor',['q'+i,'g'],1000);f.add('resistor',['qb'+i,'g'],1000);}f.add('ground',['g']);f.verify();
 const r=simulate(f.p,{...opts,duration:.45,steps:900});let count=0;
 for(const row of r.series.slice(1)){if(row.readings[chips[0].id].risingEdge)count++;assert.deepEqual(chips.map(c=>row.readings[c.id].q),chips.map((_,i)=>i<count));}assert.equal(count,9);conserved(f.p,r);
});
test('R6-01 counter feedback enable remains sampled, rather than undoing its own count',()=>{
 for(const steps of [240,1200]){const p=fixture('digital-counter-enable'),c=target(p,'counter'),r=simulate(p,{...opts,duration:.12,steps});let oldClock=true,count=0;for(const row of r.series.slice(1)){const read=row.readings[c.id],clk=read.pinVoltages[0]>2.5;if(!oldClock&&clk&&count===0)count=1;oldClock=clk;assert.equal(read.count,count);}assert.equal(count,1);conserved(p,r);}
});
test('R6-01 ADC analog feedback captures and holds alternating extremes at successive edges',()=>{
 for(const steps of [240,1200]){const p=fixture('digital-adc-feedback'),c=target(p,'adc'),r=simulate(p,{...opts,duration:.12,steps});let oldClock=true,code=0;for(const row of r.series.slice(1)){const read=row.readings[c.id],clk=read.pinVoltages[2]>2.5;if(!oldClock&&clk)code=15-code;oldClock=clk;assert.equal(read.code,code);}assert.equal(code,0);conserved(p,r);}
});
test('R6-01 JSON continuation just before and on a clock event equals one full capture',()=>{
 for(const name of ['digital-dff-toggle-compact','digital-dff-shift','digital-counter-enable','digital-adc-feedback'])for(const firstSteps of [99,100,101]){
  const p=fixture(name),whole=simulate(p,{...opts,duration:.075,steps:150}),a=simulate(p,{...opts,duration:firstSteps*.0005,steps:firstSteps}),b=simulate(p,{...opts,duration:(150-firstSteps)*.0005,steps:150-firstSteps,initialState:JSON.parse(JSON.stringify(a.state))});
  assert.deepEqual(b.state.devices,whole.state.devices,name);assert.deepEqual(b.state.solution,whole.state.solution,name);assert.deepEqual(b.series.slice(1),whole.series.slice(firstSteps+1),name);
 }
});
test('R6-02 descriptor clocks suppress power restoration for DFF, counter and ADC',()=>{
 for(const type of ['dff','counter','adc'])for(const rail of [3.3,5]){
  const c={type,value:rail},v=type==='dff'?[rail,rail,rail,rail,0,rail,rail,0]:type==='counter'?[rail,0,rail,0,0,0,0,0]:[rail/2,rail,rail,0,0,0,0,0],ctx={v,dt:.001,time:.001,dc:false,prior:{}};
  let d=buildDigital(c,ctx);assert.equal(d.meta.risingEdge,false);const prior=d.next;
  const offV=v.slice();if(type==='dff')offV[6]=0;const off=buildDigital({...c,value:0},{...ctx,v:offV,prior});assert.equal(off.next.powered,false);
  const on=buildDigital(c,{...ctx,prior:JSON.parse(JSON.stringify(off.next))});assert.equal(on.meta.risingEdge,false);assert.equal(type==='dff'?on.next.q: type==='counter'?on.next.count:on.next.code,type==='dff'?false:0);
  const low=v.slice();low[type==='dff'?1:type==='counter'?0:2]=0;d=buildDigital(c,{...ctx,v:low,prior:on.next});const edge=buildDigital(c,{...ctx,prior:d.next});assert.equal(edge.meta.risingEdge,true);
 }
});
test('R6-02 resumed engine supply cycle never invents a clock and then captures a real transition',()=>{
 for(const rail of [3.3,5]){const p=fixture('digital-powercycle'),c=target(p,'dff'),supply=p.components.find(c=>c.type==='dc'&&c.ref==='V1'),high=p.components.find(c=>c.type==='dc'&&c.ref==='V2');supply.value=rail;high.value=rail;
  const o={...opts,duration:.002,steps:2},a=simulate(p,o);assert.equal(a.readings[c.id].q,false);supply.value=0;const b=simulate(p,{...o,initialState:JSON.parse(JSON.stringify(a.state))});assert.equal(b.readings[c.id].powered,false);supply.value=rail;const d=simulate(p,{...o,initialState:JSON.parse(JSON.stringify(b.state))});for(const row of d.series.slice(1)){assert.equal(row.readings[c.id].risingEdge,false);assert.equal(row.readings[c.id].q,false);}conserved(p,d);
  high.value=0;const low=simulate(p,{...o,initialState:d.state});high.value=rail;const edge=simulate(p,{...o,initialState:low.state});assert.equal(edge.series[1].readings[c.id].risingEdge,true);assert.equal(edge.readings[c.id].q,true);conserved(p,edge);
 }
});
test('R6-03 555 RC supply starts for fine/coarse dt and settles to independent DC solution',()=>{
 for(const steps of [500,1000,2000]){const p=fixture('analog-ui-555-supply-rc'),c=target(p,'555'),r=simulate(p,{...opts,duration:.03,steps});assert.equal(r.readings[c.id].active,true);assert.ok(r.readings[c.id].pinVoltages[4]>2&&r.readings[c.id].pinVoltages[4]<2.02);conserved(p,r);}
 const p=fixture('analog-ui-555-supply-rc'),c=target(p,'555'),r=simulate(p,{...opts,duration:.2,steps:2000}),expected=(9/1000-.005)/(1/1000+1/30000+1/1050+1e-9);
 near(r.readings[c.id].pinVoltages[4],expected,1e-6);near(r.readings[c.id].voltage,expected*1000/1050,1e-6);conserved(p,r);
});
test('R6-03 555 accepted power/reset states survive JSON partitions through startup threshold',()=>{
 const p=fixture('analog-ui-555-supply-rc'),o={...opts,duration:.03,steps:2000},whole=simulate(p,o);let state=null,combined=[];
 for(let i=0;i<20;i++){const r=simulate(p,{...o,duration:o.duration/o.steps*100,steps:100,initialState:state});state=JSON.parse(JSON.stringify(r.state));combined.push(...r.series.slice(1));}
 assert.deepEqual(combined,whole.series.slice(1));assert.deepEqual(state.devices,structuredClone(whole.state.devices));assert.deepEqual(state.solution,whole.state.solution);
});
test('R6-04 ohmmeter ignores unrelated powered domains sharing only its reference',()=>{
 const p=fixture('analog-ui-ohmmeter-unrelated'),c=target(p,'ohmmeter');for(const voltage of [-12,0,5,100]){target(p,'dc').value=voltage;for(const mode of ['dc','transient']){const r=simulate(p,{...opts,mode});assert.equal(r.readings[c.id].valid,true);near(r.readings[c.id].resistance,1000,2e-6);conserved(p,r);}}
});
test('R6-04 parallel or series active source rejects the measured energized branch; ideal zero V is a valid short',()=>{
 for(const sourceType of ['dc','current','ac'])for(const arrangement of ['parallel','series']){
  const f=network(),meter=f.add('ohmmeter',['a','g']);f.add(sourceType,arrangement==='parallel'?['a','g']:['b','g'],sourceType==='current'?.001:5,{frequency:50});f.add('resistor',arrangement==='parallel'?['a','g']:['a','b'],1000);f.add('ground',['g']);f.verify();const r=simulate(f.p,{...opts,mode:sourceType==='ac'?'transient':'dc'});assert.equal(r.readings[meter.id].valid,false,sourceType+' '+arrangement);assert.equal(r.readings[meter.id].resistance,null);conserved(f.p,r);
 }
 const f=network(),meter=f.add('ohmmeter',['a','g']);f.add('dc',['a','g'],0);f.add('ground',['g']);const r=simulate(f.p,{...opts,mode:'dc'});assert.equal(r.readings[meter.id].valid,true);near(r.readings[meter.id].resistance,0);conserved(f.p,r);
});
test('R6-04 ohmmeter measures translated isolated terminals despite an unrelated source',()=>{
 const f=network();f.add('dc',['reference','g'],7);const meter=f.add('ohmmeter',['a','reference']);f.add('resistor',['a','reference'],2200);f.add('dc',['other','g'],12);f.add('resistor',['other','g'],1000);f.add('ground',['g']);f.verify();const r=simulate(f.p,{...opts,mode:'dc'});assert.equal(r.readings[meter.id].valid,true);near(r.readings[meter.id].resistance,2200,1e-5);near(r.readings[meter.id].pinVoltages[1],7);conserved(f.p,r);
});
test('R6 worker executes the same frozen events, RC supply and independent ohmmeter as direct solver',{timeout:20000},async()=>{
 const url=new URL('../dist/simulation-worker.mjs',import.meta.url).href,worker=new Worker(`const {parentPort}=require('node:worker_threads');globalThis.self={postMessage:value=>parentPort.postMessage(value)};import(${JSON.stringify(url)}).then(()=>{parentPort.on('message',data=>self.onmessage({data}));parentPort.postMessage('ready')})`,{eval:true});
 try{await once(worker,'message');let id=0;for(const name of ['digital-dff-toggle-compact','digital-dff-shift','digital-counter-enable','digital-adc-feedback','analog-ui-555-supply-rc','analog-ui-ohmmeter-unrelated']){const p=fixture(name),options={...p.simulation,faults:false},direct=simulate(p,options),reply=once(worker,'message');worker.postMessage({id:++id,project:p,options});const [m]=await reply;assert.equal(m.error,undefined,name);assert.deepEqual(m.result.state.devices,structuredClone(direct.state.devices),name);assert.deepEqual(m.result.series,structuredClone(direct.series),name);}
 }finally{await worker.terminate();}
});
