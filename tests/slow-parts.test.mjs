// A part that is not enough has to fail as the books say: each case is checked against its formula.
import test from 'node:test';import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';import {makeComponent} from '../dist/catalog.mjs';import {loadExample} from '../dist/examples.mjs';
import {realPart,speedOf} from '../dist/part-data.mjs';import {adviseCircuit,useAdvice} from '../dist/part-advice.mjs';import {validateProject} from '../dist/project.mjs';
import {applyPart} from '../dist/parts.mjs';import {fluxOf,saturatedCurrent} from '../dist/semiconductors.mjs';import {ratingsOf} from '../dist/ratings.mjs';import {advanceThermal} from './reference-laws.mjs';import {channelRange} from '../dist/sampling.mjs';
const c=(type,ref,value,nets,more={})=>Object.assign(makeComponent(type,0,0,[]),{id:ref,ref,value,netPins:Object.fromEntries(nets.map((n,i)=>[i,n])),...more}),strong={ratings:{maxCurrent:1e4,maxPower:1e6,maxVoltage:1e5,maxReverse:1e5}};
const run=(parts,duration,steps,more={})=>simulate({version:1,id:'p',name:'p',wires:[],components:[c('ground','GND',0,['0']),...parts]},{mode:'transient',duration,steps,timestep:'adaptive',semiconductors:'physical',captureEvents:true,...more});
const wave=(r,id,pin)=>r.series.filter(s=>!s.synthetic).map(s=>[s.time,pin===undefined?s.readings[id].current:s.readings[id].pinVoltages[pin]]);
const cross=(w,level,from)=>{for(let i=1;i<w.length;i++)if(w[i][0]>from&&w[i-1][1]<level&&w[i][1]>=level)return w[i-1][0]+(w[i][0]-w[i-1][0])*(level-w[i-1][1])/(w[i][1]-w[i-1][1]);return NaN;};
const near=(got,want,share,what)=>assert.ok(Math.abs(got/want-1)<share,`${what}: ${got} en lugar de ${want}`);
const swing=w=>Math.max(...w.map(p=>p[1]))-Math.min(...w.map(p=>p[1]));

test('a diode conducts backwards until its charge is gone: TT·ln(1+IF/IR)',()=>{
 for(const part of ['1N4007','UF4007']){
  const TT=speedOf('diode',realPart(part)).transitTime,f=.05/TT,r=run([c('funcgen','V1',10,['A','0'],{frequency:f,waveform:1}),c('resistor','R1',100,['A','K'],strong),c('diode','D1',.7,['K','0'],{saturationCurrent:7.6e-9,ideality:1.9,seriesResistance:.042,transitTime:TT,...strong})],3/f,1500);
  near(cross(wave(r,'D1'),-.0535,2.5/f+1e-9)-2.5/f,TT*Math.log(1+.092/.107),.03,part);
  // Also at the very instant of the edge, where the step is tiny, the same current goes through both.
  for(const s of r.series)if(!s.synthetic)assert.ok(Math.abs(s.readings.R1.current-s.readings.D1.current)<1e-6);
 }
});
test('a saturated transistor takes its storage time to turn off, and then falls',()=>{
 for(const [part,beta,IS]of [['TIP31C',80,6e-13],['2N2222A',200,1.4e-14]]){
  const {transitTime:TF,reverseTransitTime:TR}=speedOf('npn',realPart(part),{value:beta}),f=.05/TR,r=run([c('dc','VCC',12,['C0','0'],strong),c('resistor','RL',12,['C0','C'],strong),c('funcgen','VB',5,['G','0'],{frequency:f,waveform:1}),c('resistor','RB',42,['G','B'],strong),c('npn','Q1',beta,['C','B','0'],{saturationCurrent:IS,transitTime:TF,reverseTransitTime:TR,...strong})],3/f,1500);
  const IC=11.9/12,vb=.025865*Math.log(IC/IS),on=(5-vb)/42,off=(5+vb)/42,storage=(TR+2*TF)/(1+2/beta)*Math.log((on+off)/(IC/beta+off)),fall=beta*TF*Math.log((IC+beta*off)/(IC/2+beta*off));
  near(cross(wave(r,'Q1',0),6,2.5/f)-2.5/f,storage+fall,.03,part);
 }
});
test('an IGBT above its frequency loses in each turn off what its tail is worth',()=>{
 const f=1e5,tail=speedOf('igbt',realPart('IKW15N120T2')).tailTime,r=run([c('dc','V1',400,['D0','0'],strong),c('resistor','RL',40,['D0','D'],strong),c('pulse','VG',15,['G','0'],{frequency:f,duty:.5}),c('igbt','Q1',5,['D','G','0'],{transconductance:20,saturationVoltage:1.7,onResistance:.02,tailTime:tail,...strong})],4/f,3000),q=r.series.filter(s=>!s.synthetic),E=s=>s.readings.Q1.effect?.energy??s.readings.Q1.energy,a=q.find(s=>s.time>=2/f),b=q.at(-1);
 near((E(b)-E(a))/(b.time-a.time),9.5+400*10*tail*(.25-.25*.25/2)*f,.03,'potencia');
});
test('ESR sets the ripple and a saturated core the peak of the current',()=>{
 const f=1e5,dI=12*.25/(4.7e-5*f),r=run([c('pulse','V1',12,['A','0'],{frequency:f,duty:.5}),c('inductor','L1',4.7e-5,['A','O'],{ic:1-dI/2,...strong}),c('electrolytic','C1',1e-4,['O','0'],{esr:.6,ic:6,...strong}),c('resistor','R1',6,['O','0'],strong)],2e-4,2000);
 near(swing(wave(r,'C1',0).filter(p=>p[0]>1.5e-4)),dI*.6*6/6.6,.02,'rizado');
 for(const sat of [1,5]){const i=wave(run([c('dc','V1',10,['A','0'],strong),c('inductor','L1',1e-4,['A','0'],{coreSaturation:sat,...strong})],2e-5,400),'L1').at(-1)[1];near(i,sat===5?2:1.05+(2-1.05)*10,.01,'bobina de '+sat+' A');}
 for(const i of [-7,-.4,0,.9,3])assert.ok(Math.abs(saturatedCurrent(fluxOf(i,1),1).current-i)<1e-9);
});
test('an optocoupler and a comparator answer as late as they say',()=>{
 const {responseTime}=speedOf('optocoupler',realPart('PC817')),r=run([c('ac','V1',5,['A','0'],{frequency:1e5,offset:15}),c('resistor','R1',2700,['A','L']),c('optocoupler','U1',100,['L','0','C','0'],{responseTime}),c('dc','VCC',30,['VC','0']),c('resistor','RL',1000,['VC','C'])],2e-4,4000);
 near(swing(wave(r,'U1',2).filter(p=>p[0]>1.5e-4)),10/2700*1000/Math.hypot(1,10),.03,'PC817');
 const q=run([c('ac','V1',1,['A','0'],{frequency:4e4}),c('comparator','U1',1e5,['A','0','O'],{rail:5,delay:1.3e-6}),c('resistor','R1',1e4,['O','0'])],7.5e-5,3000);near(cross(wave(q,'U1',2),0,5e-5-1e-9)-5e-5,1.3e-6,.02,'LM393');
});
test('each example of a part that falls short says which one and why, and the right one passes',()=>{
 for(const [id,good,bad,reason]of [['limit-bjt','D44H11','TIP31C',/Tiempo de corte: 2 µs/],['limit-diode','UF4007','1N4007',/Recuperación/],['limit-mosfet','IRF540N','IRFP460',/Carga de puerta/],['limit-igbt','HGTG20N60A4D','IKW15N120T2',/Frecuencia de conmutación/],['limit-opamp','NE5532','LM358',/Velocidad de respuesta/],['limit-opto',null,'PC817',/Frecuencia que pasa/],['limit-voltage','1N4007','1N4001',/Tensión inversa/]]){
  const p=validateProject(loadExample(id)),s=p.simulation,items=adviseCircuit(p,simulate(p,{mode:'transient',duration:s.duration,steps:s.steps,timestep:'adaptive',semiconductors:'physical',captureEvents:true,compactCapture:true,faults:false})).items,of=n=>items.find(i=>i.owned===n);
  assert.equal(of(bad).level,'warning',id);assert.match(of(bad).verdict,reason,id);assert.equal(of(bad).verdict.match(/hace falta/g).length,1,id);if(good)assert.equal(of(good).level,'ok',id);
 }
 for(const [id,ref,reason]of [['limit-esr','C2',/ESR queda un rizado de 450 mV/],['limit-coil','L2',/Se satura/]]){const p=validateProject(loadExample(id)),s=p.simulation,items=adviseCircuit(p,simulate(p,{mode:'transient',duration:s.duration,steps:s.steps,timestep:'adaptive',semiconductors:'physical',captureEvents:true,compactCapture:true,faults:false})).items,warned=items.filter(i=>i.level==='warning');assert.deepEqual(warned.map(i=>i.refs[0]),[ref]);assert.match(warned[0].verdict,reason);}
});
test('choosing another part leaves nothing of the previous one',()=>{
 const slow=useAdvice(makeComponent('npn',0,0,[]),{part:'2N3055'});assert.ok(slow.reverseTransitTime>1e-5);
 assert.ok(useAdvice(slow,{part:'D44H11'}).reverseTransitTime<2e-6);const generic=applyPart(slow,'');assert.equal(generic.reverseTransitTime,undefined);assert.equal(generic.part,undefined);
 assert.equal(validateProject({version:1,id:'p',name:'p',wires:[],components:[slow]}).components[0].reverseTransitTime,slow.reverseTransitTime);
});
test('a short pulse does not mark a resistor as overloaded; a steady excess does',()=>{
 const r=makeComponent('resistor',0,0,[]),limit=ratingsOf(r),go=(watts)=>{let e={};for(let k=0;k<200;k++)e=advanceThermal(r,{power:watts(k),voltage:1,current:.1},e,1e-6,true,limit);return e;};
 const pulsed=go(k=>k%10===9?1:0),steady=go(()=>.5);assert.ok(pulsed.stress>1&&pulsed.level<.6&&pulsed.warning==='');assert.ok(Math.abs(steady.level-2)<1e-6);assert.match(steady.warning,/Potencia/);assert.ok(Math.abs(steady.energy-1e-4)<1e-9);
});
test('the automatic scale gives its room to a signal that is mostly on one side',()=>{
 assert.deepEqual(channelRange([-5,49]),{min:-20,max:60,voltsPerDiv:20});assert.deepEqual(channelRange([-49,5]),{min:-60,max:20,voltsPerDiv:20});assert.deepEqual(channelRange([-4,5]),{min:-10,max:10,voltsPerDiv:5});
});
test('the resistor of an inrush is chosen for the energy that it takes at the start',()=>{
 const p={version:1,id:'p',name:'p',wires:[],components:[c('ground','GND',0,['0']),c('dc','V1',310,['A','0']),c('resistor','R1',47,['A','B']),c('electrolytic','C1',1e-4,['B','0'])]},item=adviseCircuit(p,simulate(p,{mode:'transient',duration:.1,steps:400,timestep:'adaptive',semiconductors:'physical',faults:false})).items.find(i=>i.type==='resistor');
 assert.match(item.notes[0],/4\.[78] J/);assert.ok(item.parts[0].ratings.maxPower>=.5*1e-4*310**2);
});
test('the fuse that is suggested stands the start of its own circuit',()=>{
 const parts=fuse=>({version:1,id:'p',name:'p',wires:[],components:[c('ground','GND',0,['0']),c('dc','V1',310,['A','0']),c('fuse','F1',.01,['A','F'],fuse?{ratings:{maxCurrent:fuse}}:{}),c('resistor','R1',47,['F','B'],strong),c('electrolytic','C1',1e-3,['B','0'],strong),c('resistor','R2',1000,['B','0'],strong)]}),go=(p,faults)=>simulate(p,{mode:'transient',duration:1,steps:2000,timestep:'adaptive',semiconductors:'physical',faults});
 const chosen=adviseCircuit(parts(),go(parts(),false)).items.find(i=>i.type==='fuse').parts[0].ratings.maxCurrent;
 assert.equal(go(parts(chosen),true).readings.F1.effect.failed,false,chosen+' A');assert.equal(go(parts(.5),true).readings.F1.effect.failed,true);
});
