// The engine works on lists of numbers and keeps what it already knows. Each of those shortcuts has to give
// exactly what the long way gives: here they are compared digit by digit.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {Worker} from 'node:worker_threads';import {once} from 'node:events';
import {LinearSolver} from '../dist/solver.mjs';
import {Charges} from '../dist/charges.mjs';
import {Wear,ratingsOf} from '../dist/ratings.mjs';
import {advanceThermal,chargedDiode} from './reference-laws.mjs';
import {LAW,setLaw,setCharge,diodeInto,chargedInto,diodeEvaluate,diodeParameters} from '../dist/semiconductors.mjs';
import {Moment,settle,remember,rememberAt} from '../dist/device-core.mjs';
import {buildExtended} from '../dist/extended-models.mjs';
import {basicTypes} from '../dist/flat-circuit.mjs';
import {catalog,makeComponent,pins} from '../dist/catalog.mjs';
import {modelDefinitions} from '../dist/model-definitions.mjs';
import {compileExpression} from '../dist/expression.mjs';
import {wireFlows,wireGraph} from '../dist/wire-current.mjs';
import {simulate} from '../dist/engine.mjs';
// Each test has its own draws: one that fails does not change those of the next.
let seed=11;const check=(name,...rest)=>{const run=rest.pop();test(name,...rest,()=>{seed=11;return run();});};
const random=()=>(seed=seed*16807%2147483647)/2147483647,pick=list=>list[Math.floor(random()*list.length)],between=(a,b)=>a+(b-a)*random();
const circuit=name=>JSON.parse(fs.readFileSync(new URL('../dist/circuitos/'+name+'.circuitlab',import.meta.url)));
const frozen=value=>{if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.freeze(value);Object.values(value).forEach(frozen);}return value;};
// A sign on a zero says nothing.
const same=(a,b,label)=>assert.ok(a===b||a!==a&&b!==b,`${label}: ${a} ${b}`);

check('lo que se resolvió antes no cambia la respuesta, aunque aparezcan y desaparezcan conexiones',()=>{
 const system=n=>{const A=Array.from({length:n},()=>Array(n).fill(0)),b=Array.from({length:n},()=>random()-.5);for(let i=0;i<n;i++){A[i][i]+=1e-3;for(let k=0;k<2;k++){const j=Math.floor(random()*n);if(j===i)continue;const g=10**between(-3,1);A[i][i]+=g;A[j][j]+=g;A[i][j]-=g;A[j][i]-=g;}}
  // An ideal source: its row has no diagonal, and the pivot is another one.
  const k=n-1,s=Math.floor(random()*(n-1));for(let i=0;i<n;i++)A[k][i]=A[i][k]=0;A[k][s]=A[s][k]=1;return {A,b};};
 for(const n of [9,30,66]){
  const old=new LinearSolver(n),systems=Array.from({length:12},()=>system(n)),given=systems.map(({A,b})=>old.solve(A,b));given.length=0;
  // With every connection known, the first time and the second: the program that was learnt meanwhile is the same one.
  for(const {A,b}of systems)given.push(old.solve(A,b));
  // Another solver, that never saw the others, with their places in the same order. Many patterns in between make the plans be forgotten.
  for(let k=2;k<44;k++)new LinearSolver(k).solve(Array.from({length:k},(_,i)=>Array.from({length:k},(_,j)=>i===j?1:0)),Array(k).fill(1));
  systems.forEach(({A,b},q)=>{const fresh=new LinearSolver(n);for(const cell of old.cells.slice(1))fresh.slot(cell/n|0,cell%n);assert.deepEqual(fresh.solve(A,b),given[q]);});
 }
});

check('las fórmulas de integración son exactas para lo que prometen, y se puede volver atrás',()=>{
 const y=t=>3+2*t-5*t*t,slope=t=>2-10*t,charges=method=>{const q=new Charges(['a'],method,true);q.rest(0,y(0));return q;};
 for(const method of ['gear2','trapezoidal']){const q=charges(method);q.slope[0]=slope(0);let t=0;
  // The first step has no past: from the second on, a parabola comes out exact with any pair of steps.
  for(const [k,dt]of [1e-3,1e-3,1.5e-3,1e-3,2e-3,1.2e-3].entries()){t+=dt;q.begin(dt,false);const got=q.alpha[0]*y(t)+q.beta[0];if(k===0){assert.ok(Math.abs(got-(y(t)-y(0))/dt)<1e-9);q.accept(0,y(t));q.slope[0]=slope(t);}else{assert.ok(Math.abs(got-slope(t))<1e-8,`${method} ${got} ${slope(t)}`);q.accept(0,y(t));}}
  const before=q.copy(),history={},integrator={};q.save(history,integrator);q.begin(1e-3,false);q.accept(0,99);assert.equal(q.value[0],99);q.restore(before);assert.equal(q.value[0],y(t));
  const other=new Charges(['a'],method,true);other.load(history,integrator);q.begin(7e-4,false);other.begin(7e-4,false);same(q.alpha[0],other.alpha[0],'alfa');same(q.beta[0],other.beta[0],'beta');
 }
 const plain=charges('euler');plain.begin(1e-3,false);same(plain.alpha[0],1000,'alfa');same(plain.beta[0],-3000,'beta');
});

check('el desgaste en listas es el mismo que pieza por pieza',()=>{
 const parts=['resistor','electrolytic','led','lamp','diode','bulb','npn'].map(type=>makeComponent(type,0,0,[])),limits=parts.map(ratingsOf);
 for(const enabled of [true,false]){
  const wear=new Wear(parts,limits,enabled),prior=parts.map(()=>({}));let saved=null;
  for(let step=0;step<400;step++){
   const dt=step%7===0?between(0,.4):between(0,2e-3),jump=random()<.1;wear.begin(dt,jump);
   parts.forEach((c,i)=>{const q=limits[i],r={voltage:between(-1,1)*(q.maxVoltage||20)*pick([.1,.5,1.3]),current:between(-1,1)*(q.maxCurrent||1)*pick([.1,.6,1.4]),power:between(-.2,1)*(q.maxPower||1)*pick([.1,.7,1.6]),meta:{brightness:.4}};
    if(random()<.3)r.elementCurrent=r.current/2;if(random()<.3)r.dissipatedPower=r.power/3;
    prior[i]=advanceThermal(c,r,prior[i],dt,enabled,q,jump);wear.advance(i,r.voltage,r.current,r.power,r.dissipatedPower??r.power,r.elementCurrent??r.current,Math.max(0,-r.voltage));
    const effect=wear.effect(i,.4);for(const key of Object.keys(prior[i]))if(typeof prior[i][key]==='number')same(effect[key],prior[i][key],c.type+' '+key);else assert.equal(effect[key],prior[i][key],c.type+' '+key);assert.deepEqual(Object.keys(effect).sort(),Object.keys(prior[i]).sort());});
   if(step===200)saved={wear:wear.copy(),heat:wear.heat.slice()};
  }
  wear.restore(saved.wear);assert.deepEqual(wear.heat,saved.heat);
 }
});

check('los diodos en listas siguen las mismas leyes',()=>{
 const laws=new Float64Array(3*LAW),out=new Float64Array(3);
 for(const temperature of [-40,27,125])for(const forwardVoltage of [.3,.7,2,5.1])for(const seriesResistance of [.01,.5,20]){
  const law=diodeParameters({forwardVoltage,seriesResistance,temperature});setLaw(laws,LAW,law);
  for(let k=0;k<60;k++){
   const v=between(-8,8)*pick([.1,1,30]);diodeInto(out,laws,LAW,v);const a=diodeEvaluate(v,law);same(out[0],a.current,'corriente');same(out[1],a.conductance,'conductancia');
   const alpha=10**between(3,10),beta=between(-1,1)*alpha*.01,transit=10**between(-9,-5);setCharge(laws,LAW,transit,alpha,beta);chargedInto(out,laws,LAW,v);const b=chargedDiode(v,law,transit,{alpha,beta});same(out[0],b.current,'con carga');same(out[1],b.conductance,'pendiente con carga');same(out[2],b.junction,'juntura');
  }
 }
});

check('la respuesta guardada de un chip sirve solamente mientras sus umbrales sigan igual',()=>{
 let reused=0;const chips=catalog.filter(d=>!basicTypes.has(d.type)&&d.model!=='symbol');assert.ok(chips.length>120);
 for(const {type}of chips)for(const [physical,odd]of [[false,false],[true,false],[true,true]]){
  const own=makeComponent(type,0,0,[]);if(odd)for(const [key,f]of Object.entries(modelDefinitions[type]?.fields||{}))if(random()<.6)own[key]=Math.max(f.min,Math.min(f.max,f.options?Math.floor(random()*f.options.length):f.integer?Math.round((own[key]??f.value)*pick([.5,1,2])):(own[key]??f.value)*pick([.1,.5,1,2,10])));
  const c=settle(own),n=pins(c).length,ix=Array.from({length:n},(_,i)=>i),volts=()=>{const noise=random()<.5?0:.02;return ix.map(()=>pick([0,0,0,.3,.7,1.2,2.5,3.3,5,5,12,-5])+between(-noise,noise));};
  const ask=(v,m)=>{const q=new Moment(ix);q.device.ground=n;Object.assign(q,{v:v.slice(),physical,dc:m.dc,prior:m.prior,state:m.prior,clock:m.time,span:m.dt,held:m.held,sample:m.sample,accepted:m.accepted});return buildExtended(c,q);};
  let prior,accepted=volts(),time=0;
  for(let step=0;step<14;step++){
   // At rest there are no clocks. In motion a step has two halves: the clocked parts wait, and then they see the frozen voltages.
   const dc=step===0,held=!dc&&random()<.4,m={dc,prior:prior||Object.freeze({}),time,dt:pick([1e-6,1e-4]),held,sample:dc||held?null:volts(),accepted},v=step%3?accepted.map(x=>random()<.5?x:pick([0,3.3,5])):volts(),d=ask(v,m);if(d===null)break;
   for(let k=0;k<6;k++){
    // A little more or less, the voltage of another pin or nearly, the opposite one, or a round one.
    const w=v.slice();for(let q=0;q<1+k%3;q++){const at=Math.floor(random()*n),other=w[Math.floor(random()*n)];w[at]=pick([()=>w[at]+between(-1,1)*pick([.01,.3,4]),()=>other,()=>other+between(-1,1)*pick([1e-9,1e-4,.02]),()=>-w[at],()=>pick([0,.5,.7,2.5,3.3,5,12])])();}
    if(!(d.steady>0)||!d.holds(ix,[...w,0],m.sample&&[...m.sample,0],[...accepted,0]))continue;
    // It says that nothing changes from `v` to `w`. Asked again, it has to answer the same.
    const e=ask(w,m),label=type+' '+(physical?'físico':'ideal');reused++;for(const key of ['branches','currents','couplings'])assert.deepEqual(d[key],e[key],label+' '+key);
    if(d.steady===2){assert.deepEqual(d.next,e.next,label+' estado');for(let i=0;i<n;i++)d.v[i]=w[i];if(d.show!==null)d.told=null;assert.deepEqual(d.meta,e.meta,label+' lecturas');}
   }
   if(!held)prior=structuredClone(ask(v,m).next);accepted=v;time+=m.dt;
  }
 }
 assert.ok(reused>4000,String(reused));
});

check('lo que se recuerda de una pieza vuelve a calcularse si cambia aquello de lo que depende',()=>{
 let made=0;const own=settle({type:'x'}),at=t=>rememberAt(own,'ley',t,()=>{made++;return {t};});assert.equal(at(27),at(27));assert.equal(made,1);assert.equal(at(60).t,60);assert.equal(at(27).t,27);assert.equal(made,3);
 assert.equal(remember(own,'fijo',()=>5),5);assert.equal(remember(own,'fijo',()=>6),5);assert.equal(remember({type:'x'},'fijo',()=>6),6);
});

check('las fórmulas dan lo mismo que escritas a mano y dicen de qué dependen',()=>{
 const limit=(x,a,b)=>Math.max(a,Math.min(b,x)),cases=[
  ['limit(v1*v2*0.23, 0, 4)',({v1,v2})=>limit(v1*v2*.23,0,4),['v1','v2']],
  ['2.5+2.3*limit(v2/5+0.06,0,1)*(sin(v1-2.0943951)+0.1667*sin(3*v1))',({v1,v2})=>2.5+2.3*limit(v2/5+.06,0,1)*(Math.sin(v1-2.0943951)+.1667*Math.sin(3*v1)),['v1','v2']],
  ['if(t>0.5&&v1>=0,-v1^2,2**-1)',({v1,t})=>t>.5&&v1>=0?-(v1**2):2**-1,['v1','t']],
  ['v1>v2?atan2(v1,v2):!v1||v2==0',({v1,v2})=>v1>v2?Math.atan2(v1,v2):!v1||v2===0?1:0,['v1','v2']],
  ['sin(2*pi/3)+max(1,2,3,4)%3',()=>Math.sin(2*Math.PI/3)+4%3,[]]];
 for(const [text,by,uses]of cases){const f=compileExpression(text,['v1','v2','t']);assert.deepEqual([...f.uses].sort(),[...uses].sort());for(let k=0;k<200;k++){const s={v1:pick([0,1,between(-9,9)]),v2:pick([0,1,between(-9,9)]),t:random()};same(f(s),by(s),text);}}
 assert.throws(()=>compileExpression('v1+z',['v1']),/desconocida/);
});

check('el mismo circuito, calculado una y otra vez, no arrastra nada de una vez a la otra',()=>{
 for(const name of ['bus-de-datos','fuente-conmutada-240w']){
  const p=circuit(name),kept=structuredClone(p),dt=p.simulation.duration/p.simulation.steps,run=more=>({mode:'transient',duration:8*dt,steps:8,timestep:'adaptive',semiconductors:'physical',compactCapture:true,captureEvents:true,packed:true,...more}),plain=r=>{const {index,...topology}=r.topology;return structuredClone({...r,topology});};
  let state=null;
  for(const more of [{},{temperature:70},{},{semiconductors:'ideal',timestep:'fixed',packed:false},{mode:'dc'},{},{automaticReference:false},{faults:false}]){
   const options=run({...more,initialState:state}),long=plain(simulate(structuredClone(p),options)),short=plain(simulate(kept,{...options,kept:true}));assert.deepEqual(short,long,name+' '+JSON.stringify(more));
   // The state that it starts from is not touched either.
   if(!Object.keys(more).length)state=frozen(long.state);
  }
  assert.deepEqual(kept,p,'el circuito quedó como estaba');
 }
});

check('el recorrido de los cables sirve para cualquier lectura del mismo dibujo',()=>{
 const p=circuit('control-de-potencia-ca'),dt=p.simulation.duration/p.simulation.steps,r=simulate(p,{mode:'transient',duration:6*dt,steps:6,semiconductors:'physical'}),graph=wireGraph(p);
 for(const row of [r.series.at(1),r.series.at(-1),r.series.at(2)])assert.deepEqual(graph.flows(row.readings),wireFlows(p,row.readings));
});

check('el proceso de cálculo nota cualquier cambio del circuito',{timeout:20000},async()=>{
 const url=new URL('../dist/simulation-worker.mjs',import.meta.url).href,worker=new Worker(`const {parentPort}=require('node:worker_threads');globalThis.self={postMessage:value=>parentPort.postMessage(value)};import(${JSON.stringify(url)}).then(()=>{parentPort.on('message',data=>self.onmessage({data}));parentPort.postMessage({ready:true});});`,{eval:true});
 try{
  await once(worker,'message');let id=0;const ask=async(project,options)=>{const reply=once(worker,'message');worker.postMessage({id:++id,project,options});const [{result,error}]=await reply;assert.equal(error,undefined);return result;};
  const p=circuit('control-de-potencia-ca'),dt=p.simulation.duration/p.simulation.steps,options={mode:'transient',duration:10*dt,steps:10,semiconductors:'physical',timestep:'adaptive',compactCapture:true},part=p.components.find(c=>c.type==='resistor'),plain=r=>{const {index,...topology}=r.topology;return structuredClone({...r,topology});};
  for(const change of [()=>{},()=>{},()=>{part.value*=2;},()=>{},()=>{part.x+=0;p.name='otro';},()=>{p.wires.pop();}]){change();assert.deepEqual(await ask(p,options),plain(simulate(p,options)));}
 }finally{await worker.terminate();}
});
