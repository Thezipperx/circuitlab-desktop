import test from 'node:test';
import assert from 'node:assert/strict';
import {knownCatalog,knownPins,knownDefinitions,buildKnown} from '../dist/known-components.mjs';
import {descriptorCurrents} from '../dist/device-core.mjs';
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
const run=(type,v,prior={},extras={})=>buildKnown({...knownCatalog.find(c=>c.type===type),...extras.component},{v,prior,dc:false,dt:.001,time:.001,...extras.context});
const target=(d,p,v)=>{const g=d.branches.find(b=>b.p===p)?.g;return v[p]-(d.voltage.n<0?0:v[d.voltage.n])-descriptorCurrents(d,v)[p]/g;};
test('Ocho ICs poseen terminales únicos sobre la grilla, parámetros y descriptores finitos',()=>{
 assert.equal(knownCatalog.length,8);for(const c of knownCatalog){assert.ok(knownDefinitions[c.type]);const pins=knownPins[c.type];assert.equal(new Set(pins.map(p=>`${p.x},${p.y}`)).size,pins.length);for(const p of pins){assert.ok(p.name);near(p.x%10,0);near(p.y%10,0);}const d=run(c.type,Array(pins.length).fill(0));for(const collection of [d.branches,d.currents,d.couplings])for(const item of collection)for(const v of Object.values(item))assert.ok(Number.isFinite(v));assert.equal(buildKnown({type:'missing'},{v:[]}),null);}
});
test('CD4017: treinta flancos, diez estados onehot, carry, reset e inhibición real',()=>{
 const v=[0,0,0,5,0,...Array(11).fill(0)];let prior=run('cd4017',v).next;for(let n=1;n<=30;n++){prior=run('cd4017',v,prior).next;const d=run('cd4017',[5,...v.slice(1)],prior);assert.equal(d.next.count,n%10);assert.equal(d.meta.carry,n%10<5);for(let i=0;i<10;i++)near(target(d,5+i,[5,...v.slice(1)]),i===n%10?5:0);prior=d.next;}
 assert.equal(run('cd4017',[5,5,0,5,0,...Array(11).fill(0)],{clock:false,inhibit:false,count:4}).next.count,4);
 assert.equal(run('cd4017',[5,0,0,5,0,...Array(11).fill(0)],{clock:true,inhibit:true,count:4}).next.count,5);
 assert.equal(run('cd4017',[0,0,5,5,0,...Array(11).fill(0)],{count:8}).next.count,0);
 assert.equal(run('cd4017',[5,...v.slice(1)]).next.count,0,'startup HIGH is not a clock edge');
});
test('74HC595: exhaustivo 256 bytes, orden serie, latch, borrado y triestado',()=>{
 const v=[0,0,0,5,0,5,0,...Array(9).fill(0)];for(let code=0;code<256;code++){let prior=run('hc595',v).next;for(let i=7;i>=0;i--){const low=[code&(1<<i)?5:0,...v.slice(1)];prior=run('hc595',low,prior).next;low[1]=5;const d=run('hc595',low,prior);assert.equal(d.next.latched,0);prior=d.next;}assert.equal(prior.shift,code);const lat=run('hc595',[0,0,5,...v.slice(3)],prior);assert.equal(lat.next.latched,code);for(let i=0;i<8;i++)near(target(lat,7+i,[0,0,5,...v.slice(3)]),code&(1<<i)?5:0);}
 const simultaneous=run('hc595',[5,5,5,5,0,5,0,...Array(9).fill(0)],{shift:3,latched:9,clock:false,latchClock:false});assert.equal(simultaneous.next.shift,7);assert.equal(simultaneous.next.latched,3);
 const clear=run('hc595',[0,0,0,0,0,5,0,...Array(9).fill(0)],{shift:255,latched:9});assert.equal(clear.next.shift,0);assert.equal(clear.next.latched,9);
 const off=run('hc595',[0,0,0,5,5,5,0,...Array(9).fill(0)],{latched:255});for(let p=7;p<15;p++)near(off.branches.find(b=>b.p===p).g,1e-9);
});
test('74HC165: exhaustivo 256 cargas paralelas y secuencia MSB primero con serie',()=>{
 for(let code=0;code<256;code++){const v=[...Array.from({length:8},(_,i)=>code&(1<<i)?5:0),0,0,0,0,5,0,0,0];let prior=run('hc165',v).next;assert.equal(prior.shift,code);v[11]=5;for(let i=7;i>=0;i--){v[9]=0;const held=run('hc165',v,prior);near(target(held,14,v),code&(1<<i)?5:0);near(target(held,15,v),code&(1<<i)?0:5);prior=held.next;v[9]=5;prior=run('hc165',v,prior).next;}assert.equal(prior.shift,0);}
 const v=[...Array(8).fill(0),5,0,5,5,5,0,0,0];const d=run('hc165',v,{clock:false,shift:128});assert.equal(d.next.shift,1,'INHIBIT rising also clocks the combined clock');
});
test('Secuenciales congelan outputs y no modifican prior, sampleV controla capturas simultáneas',()=>{
 for(const [type,v,prior]of [['cd4017',[5,0,0,5,0,...Array(11).fill(0)],{clock:false,inhibit:false,count:7}],['hc595',[5,5,5,5,0,5,0,...Array(9).fill(0)],{clock:false,latchClock:false,shift:3,latched:9}],['hc165',[...Array(8).fill(5),0,5,0,0,5,0,0,0],{clock:false,shift:17}]]){Object.freeze(prior);const d=run(type,v,prior,{context:{holdSequential:true}});assert.deepEqual(d.next,prior);const a=run(type,v,prior),b=run(type,Array(v.length).fill(0),prior,{context:{sampleV:v}});assert.deepEqual(a.next,b.next);for(let iteration=0;iteration<5;iteration++)assert.deepEqual(run(type,v,prior).next,a.next);}
});
test('Registros y contador no inventan flancos al restaurar VCC con relojes altos',()=>{
 for(const rail of [3.3,5])for(const type of ['cd4017','hc595','hc165']){
  const v=Array(knownPins[type].length).fill(0),map={cd4017:{s:3,g:4,clock:0,state:'count'},hc595:{s:5,g:6,clock:1,latch:2,clear:3,state:'shift'},hc165:{s:12,g:13,clock:9,load:11,state:'shift'}}[type];v[map.s]=rail;v[map.clock]=rail;if(map.clear!==undefined)v[map.clear]=rail;if(map.load!==undefined)v[map.load]=rail;if(type==='hc595')v[0]=rail;if(type==='hc165')v[8]=rail;let prior=run(type,v).next;v[map.s]=0;prior=run(type,v,prior).next;assert.equal(prior.powered,false);v[map.s]=rail;const restored=run(type,v,prior);assert.equal(restored.next[map.state],0);assert.equal(restored.next.powered,true);v[map.clock]=0;prior=run(type,v,restored.next).next;v[map.clock]=rail;assert.equal(run(type,v,prior).next[map.state],1);
 }
});
test('74HC14: umbrales e histéresis con VCC/GND desplazados, alimentación y resistencia real',()=>{
 for(const rail of [3.3,5])for(const ground of [-4,0,2]){const v=x=>[ground+x,ground+rail,ground,ground];let prior=run('hc14',v(0)).next;for(const [input,expected]of [[rail*.5,true],[rail*.6,false],[rail*.5,false],[rail*.4,true]]){const d=run('hc14',v(input),prior);assert.equal(d.next.high,expected);near(target(d,3,v(input)),expected?rail:0);prior=d.next;}}
 assert.equal(run('hc14',[5,0,0,0],{high:true}).next.high,false);
});
test('LM35: 0–150°C con traducción de referencia, carga finita y corriente de alimentación',()=>{
 for(const ground of [-5,0,3])for(const temp of [0,25,50,100,150]){const voltage=temp*.01*1000/(1000+.1),v=[ground+5,ground,ground+voltage],d=run('lm35',v,{}, {component:{temperature:temp}}),i=descriptorCurrents(d,v);near(target(d,2,v),temp*.01);near(i[2],-voltage/1000);near(i[0],voltage/1000+.00006+5e-9);near(i.reduce((a,b)=>a+b),0);assert.equal(d.meta.temperature,temp);}
 assert.equal(run('lm35',[3.3,0,0]).meta.supplyValid,false);
});
test('LM317: referencia diferencial, dropout, IADJ y conservación de corriente sin GND implícito',()=>{
 for(const adj of [0,3,8])for(const input of [adj+1,adj+2.5,adj+9]){const ref=Math.min(1.25,Math.max(0,input-adj-2)),ro=.004,out=adj+ref-.01*ro,v=[input,out,adj],d=run('lm317',v,{},{component:{outputResistance:ro}}),i=descriptorCurrents(d,v);near(target(d,1,v),ref);near(i.reduce((a,b)=>a+b),0);if(ref>0){near(i[0],.01+.00005*ref/1.25);near(i[2],-.00005*ref/1.25);}assert.equal(d.meta.regulated,input-adj>=3.25);}
});
test('L293D: tabla de ambos puentes, enables, doble rail y energía terminal',()=>{
 for(let mask=0;mask<16;mask++)for(let enable=0;enable<4;enable++){const v=[mask&1?5:0,mask&2?5:0,enable&1?5:0,mask&4?5:0,mask&8?5:0,enable&2?5:0,5,12,0,...Array(4).fill(0)],d=run('l293d',v);for(let i=0;i<4;i++){const g=d.branches.find(b=>b.p===9+i)?.g;near(g,enable&(i<2?1:2)?.5:1e-9);if(enable&(i<2?1:2)){const cur=descriptorCurrents(d,v)[9+i],expect=mask&(1<<i)?10.8:1.2;near(-cur/.5,expect);}}near(descriptorCurrents(d,v).reduce((a,b)=>a+b),0);}
 const off=run('l293d',[5,0,5,5,0,5,0,12,0,0,0,0,0]);assert.equal(off.meta.powered,false);assert.ok(off.meta.enables.every(x=>!x));
});
test('ULN2003: siete canales independientes, base real, colector abierto y diodos COM',()=>{
 for(let mask=0;mask<128;mask++)for(const output of [.92,12]){const v=[...Array.from({length:7},(_,i)=>mask&(1<<i)?5:0),0,...Array(7).fill(output),12],d=run('uln2003',v),currents=descriptorCurrents(d,v),ohmic=(output-.9)/2,limit=1000*3.8/2700;for(let i=0;i<7;i++){near(currents[i],mask&(1<<i)?3.8/2700:0);near(currents[8+i],mask&(1<<i)?ohmic*limit/(ohmic+limit):output*1e-10,1e-8);}near(currents.reduce((a,b)=>a+b),0,1e-7);}
 const v=[...Array(8).fill(0),13,...Array(6).fill(0),12],d=run('uln2003',v),i=descriptorCurrents(d,v);near(i[15],-.6,1e-8);near(i[8],.6,1e-8);
});
