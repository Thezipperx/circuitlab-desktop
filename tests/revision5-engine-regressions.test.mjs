import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {simulate} from '../dist/engine.mjs';
import {netlist} from '../dist/spice-export.mjs';
import {wireFlows} from '../dist/wire-current.mjs';
import {validateProject} from '../dist/project.mjs';

const near=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
function circuit(){
 const p={version:1,id:'regression5',name:'Independent engine regression',components:[],wires:[]};
 const add=(type,x,y,rotation=0,value)=>{const c=makeComponent(type,x,y,p.components);Object.assign(c,{id:'c'+(p.components.length+1),rotation},value===undefined?{}:{value});p.components.push(c);return c;};
 const wire=(id,...points)=>p.wires.push({id,points});
 const link=(id,a,ai,b,bi,...via)=>wire(id,pins(a)[ai],...via,pins(b)[bi]);
 return {p,add,wire,link};
}
function follower(type='nmos',rd=1000,rs=1000,drive=5){
 const {p,add,link}=circuit(),s=type==='pmos'?-1:1;
 const supply=add('dc',180,250,90,s*9),gate=add('dc',400,450,90,s*drive),q=add(type,700,350),drain=add('resistor',700,180,90,rd),source=add('resistor',700,520,90,rs),g=add('ground',400,680);
 link('drain-feed',supply,0,drain,0,{x:180,y:100},{x:700,y:100});link('drain',drain,1,q,0);link('gate',gate,0,q,1,{x:400,y:350});link('source',q,2,source,0);link('source-return',source,1,g,0,{x:700,y:650});link('supply-return',supply,1,g,0,{x:180,y:650});link('gate-return',gate,1,g,0);
 return {p,q,supply,gate,drain,source};
}
// Independent scalar KCL: I = G(Vgate-I*Rs)*(9-I*(Rd+Rs)).
function followerOracle(rd,rs,drive){
 let lo=0,hi=9/(rd+rs);for(let i=0;i<90;i++){const current=(lo+hi)/2,over=drive-current*rs-2,g=over>0?Math.min(10,.1*over):1e-10,f=current-g*(9-current*(rd+rs));if(f>0)hi=current;else lo=current;}return (lo+hi)/2;
}
function poweredOutput(type='buffer',input=5,separateGrounds=false){
 const {p,add,link,wire}=circuit();
 if(type==='buffer'){
  const source=add('logic',270,300,0,input),output=add('buffer',530,300),load=add('resistor',710,380,90,1000),g=add('ground',separateGrounds?180:530,500),other=separateGrounds?add('ground',710,500):g;
  link('input',source,1,output,0);link('input-return',source,0,g,0,{x:180,y:300},{x:180,y:470});link('output',output,1,load,0,{x:710,y:300});link('load-return',load,1,other,0,{x:710,y:470});p.wires.find(w=>w.id==='input-return').maxCurrent=.001;
  return {p,source,output,load};
 }
 const source=add('dc',250,350,90,input),output=add(type,510,280),load=add('resistor',730,380,90,10000),g=add('ground',510,530);
 link('input',source,0,output,0,{x:250,y:260});link('input-return',source,1,g,0,{x:250,y:500});link('output',output,2,load,0,{x:730,y:280});link('load-return',load,1,g,0,{x:730,y:500});
 if(type==='opamp')link('feedback',output,1,output,2,{x:410,y:300},{x:410,y:450},{x:620,y:450},{x:620,y:280});
 else{const low=add('dc',350,390,90,2);link('comparison-input',low,0,output,1,{x:350,y:300});link('comparison-return',low,1,g,0,{x:350,y:500});}
 p.wires.find(w=>w.id==='input-return').maxCurrent=1e-5;return {p,source,output,load};
}
function pulseRC(frequency=50,type='pulse',duty=.5){
 const {p,add,link}=circuit(),source=add(type,260,350,90,5),resistor=add('resistor',450,220,0,1000),cap=add('capacitor',650,350,90,1e-6),g=add('ground',450,500);Object.assign(source,{frequency,duty});
 link('input',source,0,resistor,0,{x:260,y:220});link('output',resistor,1,cap,0,{x:650,y:220});link('return',cap,1,g,0,{x:650,y:470});link('source-return',g,0,source,1,{x:260,y:470});return {p,source,cap};
}
function chain(count=119,type='buffer',high=true){
 const {p,add,link}=circuit(),input=add('logic',150,300,0,high?5:0),g1=add('ground',100,360),gates=[];
 for(let i=0;i<count;i++)gates.push(add(type,250+i*100,300));
 const load=add('resistor',250+count*100,300,0,1000),g2=add('ground',300+count*100,360);
 link('input-return',input,0,g1,0);link('load-return',load,1,g2,0);return {p,input,gates,load};
}

test('R5-04: NMOS/PMOS source degeneration follows the existing equation in 108 operating points',()=>{
 for(const type of ['nmos','pmos'])for(const rd of [100,1000,10000])for(const rs of [10,100,1000])for(const drive of [1,2,2.5,3,5,9]){
  const {p,q,gate,source}=follower(type,rd,rs,drive),result=simulate(p,{mode:'dc',faults:false}),s=type==='pmos'?-1:1,r=result.readings[q.id],expected=s*followerOracle(rd,rs,drive),[vd,vg,vs]=r.pinVoltages;
  near(r.current,expected);near(vs,expected*rs,1e-7);near(vd,s*9-expected*rd,1e-7);near(r.current,result.readings[source.id].current);near(result.readings[gate.id].current,0);
  const over=s*(vg-vs)-2,g=over>0?Math.min(10,.1*over):1e-10;near((vd-vs)*g,vs/rs);near(r.terminalCurrents.reduce((a,b)=>a+b,0),0);near(Object.values(result.readings).reduce((sum,r)=>sum+r.power,0),0,1e-8);
 }
});
test('R5-04: MOS conductance clamp and transient continuation retain physical KCL',()=>{
 for(const type of ['nmos','pmos']){const {p,q}=follower(type,1000,1000,200),s=type==='pmos'?-1:1,first=simulate(p,{mode:'transient',duration:.001,steps:10,faults:false}),next=simulate(p,{mode:'transient',duration:.001,steps:10,faults:false,initialState:structuredClone(first.state)});near(next.readings[q.id].current,s*9/(2000+.1));near(next.readings[q.id].current,first.readings[q.id].current);}
});
test('R5-05: implicit output supply returns do not pass through zero-current input wires',()=>{
 for(const [type,input,separate]of [['buffer',5,false],['buffer',0,false],['buffer',5,true],['opamp',1,false],['opamp',-1,false],['comparator',3,false]]){
  const {p,source,output,load}=poweredOutput(type,input,separate),result=simulate(p,{mode:'dc',faults:false}),current=result.readings[load.id].current,expected=type==='buffer'?input/1000:type==='opamp'?input*10000/10001/10000:5/10000;
  near(current,expected);near(result.readings[source.id].current,0);near(result.readings[output.id].referenceCurrent,current);near(result.readings[output.id].terminalCurrents.reduce((a,b)=>a+b,0)+result.readings[output.id].referenceCurrent,0);
  near(result.wireEffects['input-return'].current,0);assert.equal(result.wireEffects['input-return'].overloaded,false);
  for(const aggregate of [false,true])for(let repeat=0;repeat<2;repeat++){const flows=wireFlows(p,result.readings,{aggregate});for(const segment of flows.filter(f=>f.id==='input-return'))near(segment.current,0);for(const segment of flows.filter(f=>f.id==='load-return'))near(Math.abs(segment.current),Math.abs(current));}
 }
});
test('R5-05: cached wire flow refreshes the implicit reference exchange after an input change',()=>{
 const {p,source}=poweredOutput();const on=simulate(p,{mode:'dc',faults:false});wireFlows(p,on.readings,{aggregate:true});source.value=0;const off=simulate(p,{mode:'dc',faults:false});assert.ok(wireFlows(p,off.readings,{aggregate:true}).every(f=>f.current===0));
 // Older accepted states without the new field still use the device terminal KCL.
 const old=structuredClone(on.readings);for(const r of Object.values(old))delete r.referenceCurrent;for(const f of wireFlows(p,old,{aggregate:true}).filter(f=>f.id==='input-return'))near(f.current,0);
});
function assertPulseSamples(fixture,whole,part,offset,duty=.5){
 const {source,cap}=fixture;for(let j=1;j<part.series.length;j++){const index=offset+j,a=whole.series[index],b=part.series[j],expected=index%100<duty*100?5:0;assert.equal(b.time,a.time);assert.equal(a.readings[source.id].voltage,expected,`source sample ${index}`);assert.equal(b.readings[source.id].voltage,expected,`continued sample ${index}`);assert.equal(b.readings[cap.id].voltage,a.readings[cap.id].voltage,`capacitor sample ${index}`);}
}
test('R5-07: equal binary dt gives identical pulse/clock edges and RC state over 42 partitions',()=>{
 let count=0;for(const type of ['pulse','clock'])for(const frequency of [25,50,60,75,100,125,200,500,1000])for(const split of [37,131,257,433]){
  const duration=8/frequency,dt=duration/800,a=split*dt,b=duration-a;if(!Object.is(a/split,dt)||!Object.is(b/(800-split),dt))continue;
  const f=pulseRC(frequency,type),options={mode:'transient',faults:false},whole=simulate(f.p,{...options,duration,steps:800}),first=simulate(f.p,{...options,duration:a,steps:split}),next=simulate(f.p,{...options,duration:b,steps:800-split,initialState:structuredClone(first.state)});assertPulseSamples(f,whole,next,split);assert.deepEqual(next.state.history,whole.state.history);count++;
 }assert.equal(count,42);
});
test('R5-07: many windows, endpoint duties, and a changed dt retain a continuous clock',()=>{
 for(const duty of [0,.25,.75,1]){const f=pulseRC(50,'pulse',duty),options={mode:'transient',faults:false},whole=simulate(f.p,{...options,duration:.16,steps:800});let state=null;for(let offset=0;offset<800;offset+=8){const batch=simulate(f.p,{...options,duration:.0016,steps:8,initialState:state});assertPulseSamples(f,whole,batch,offset,duty);state=structuredClone(batch.state);}near(state.time,.16);}
 const f=pulseRC(),first=simulate(f.p,{mode:'transient',duration:.0074,steps:37,faults:false}),changed=simulate(f.p,{mode:'transient',duration:.001,steps:10,faults:false,initialState:structuredClone(first.state)});assert.equal(changed.startTime,first.state.time);near(changed.state.time,.0084);assert.equal(changed.state.timeGrid.origin,first.state.time);assert.equal(changed.state.timeGrid.dt,.0001);
});
test('R5-16: 119 and 146-gate chains converge through the advertised 150-component limit',()=>{
 for(const [count,type]of [[119,'buffer'],[146,'buffer'],[145,'not']]){const f=chain(count,type),result=simulate(f.p,{mode:'dc',faults:false}),voltage=type==='not'&&count%2?0:5;assert.ok(f.p.components.length<=150);near(result.readings[f.gates.at(-1).id].voltage,voltage);near(result.readings[f.load.id].current,voltage/1000);near(result.wireEffects['input-return'].current,0);}
 // Reference symbols after the first cost nothing and do not count.
 const tooLarge=chain(398);assert.equal(tooLarge.p.components.length,402);assert.throws(()=>simulate(tooLarge.p),/400 componentes/);
});
test('R5-16: a self-inverting feedback loop still reports lack of convergence',()=>{
 const {p,add,link}=circuit(),g=add('ground',0,200),q=add('not',200,100),load=add('resistor',400,100);link('feedback',q,0,q,1,{x:150,y:0},{x:250,y:0});link('load',q,1,load,0);link('ground',load,1,g,0,{x:450,y:170});assert.throws(()=>simulate(p,{mode:'dc',faults:false}),/no converge/);
});
test('R5-17: SPICE IDs are case-insensitively unique, stable and reserve existing suffixes',()=>{
 const {p,add}=circuit();for(const [i,ref]of ['R1','r1','R1_2','r1_3','R1_4'].entries()){const c=add('resistor',i*200,100,0,1000+i);c.ref=ref;}for(const [i,ref]of ['V1','v1','V1_2'].entries()){const c=add('dc',i*200,300,0,5+i);c.ref=ref;}add('ground',0,500);validateProject(p);
 const emitted=project=>netlist(project).split('\n').filter(line=>/^[RCLVI]/.test(line)),identities=project=>new Map(project.components.filter(c=>c.type!=='ground').map((c,i)=>[c.id,emitted(project)[i].split(' ')[0]]));
 const text=netlist(p),lines=emitted(p),ids=lines.map(line=>line.split(' ')[0]);assert.equal(new Set(ids.map(id=>id.toLowerCase())).size,ids.length);assert.equal(netlist(p),text);assert.ok(ids.includes('R1_2'));assert.match(text,/\* R1_\d+ = r1 /);
 const reversed=structuredClone(p);reversed.components.reverse();assert.deepEqual(identities(reversed),identities(p));
 const moved=structuredClone(p);moved.components.forEach(c=>{c.x+=100;c.rotation=(c.rotation+90)%360;});assert.deepEqual(identities(moved),identities(p));
});
test('R5-07/05/16: production Worker preserves grid and reference exchange across real messages',{timeout:20000},async()=>{
 const url=new URL('../dist/simulation-worker.mjs',import.meta.url).href,worker=new Worker(`const {parentPort}=require('node:worker_threads');globalThis.self={postMessage:value=>parentPort.postMessage(value)};import(${JSON.stringify(url)}).then(()=>{parentPort.on('message',data=>self.onmessage({data}));parentPort.postMessage('ready')})`,{eval:true});
 try{await once(worker,'message');let id=0;const ask=async(project,options)=>{const reply=once(worker,'message');worker.postMessage({id:++id,project,options:{faults:false,...options}});const [message]=await reply;assert.equal(message.error,undefined);assert.equal(message.id,id);return message.result;};
  const f=pulseRC(),whole=await ask(f.p,{mode:'transient',duration:.16,steps:800}),first=await ask(f.p,{mode:'transient',duration:.0074,steps:37}),next=await ask(f.p,{mode:'transient',duration:.1526,steps:763,initialState:first.state}),reset=await ask(f.p,{mode:'transient',duration:.16,steps:800});assertPulseSamples(f,whole,next,37);assert.deepEqual(reset.series,whole.series);assert.equal(next.state.timeGrid.ticks,800);
  const b=poweredOutput(),br=await ask(b.p,{mode:'dc'});near(br.readings[b.output.id].referenceCurrent,.005);near(br.wireEffects['input-return'].current,0);
  const m=follower(),mr=await ask(m.p,{mode:'dc'});near(mr.readings[m.q.id].current,followerOracle(1000,1000,5));
  const c=chain(146),cr=await ask(c.p,{mode:'dc'});near(cr.readings[c.load.id].current,.005);
 }finally{await worker.terminate();}
});
