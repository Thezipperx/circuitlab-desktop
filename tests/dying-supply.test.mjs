// A chip whose supply dies stops taking current, and that lets the supply go up again.
import test from 'node:test';
import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';
import {makeComponent} from '../dist/catalog.mjs';

const c=(type,ref,value,nets,more={})=>Object.assign(makeComponent(type,0,0,[]),{id:ref,ref,value,netPins:Object.fromEntries(nets.map((n,i)=>[i,n])),...more});
const dying=main=>({version:1,id:'p',name:'p',wires:[],components:[c('ground','GND',0,['GND']),c('dc','V1',12,['IN','GND']),c('switch','S1',main?1:0,['IN','BULK']),c('electrolytic','C1',1e-5,['BULK','GND']),
 c('resistor','R1',1000,['BULK','VP']),c('dc','V2',1,['REF','GND']),c('opampsupply','U1',4e5,['REF','OUT','VP','GND','OUT'],{gbw:6e5,slewRate:3e5,highHeadroom:2,lowHeadroom:.05,quiescentCurrent:.0027})]});

for(const semiconductors of ['ideal','physical'])test(`un operacional se apaga con su alimentación y vuelve con ella (${semiconductors})`,()=>{
 const go=(main,duration,initialState)=>simulate(dying(main),{mode:'transient',duration,steps:400,timestep:'adaptive',semiconductors,initialState});
 const on=go(true,.02,null);assert.ok(Math.abs(on.readings.U1.voltage-1)<.01);
 const off=go(false,.3,on.state);assert.ok(Math.abs(off.readings.U1.voltage)<.1,`salida ${off.readings.U1.voltage}`);
 const back=go(true,.02,off.state);assert.ok(Math.abs(back.readings.U1.voltage-1)<.01,`salida ${back.readings.U1.voltage}`);
});

const weak=(volts,ohms,...rest)=>({version:1,id:'p',name:'p',wires:[],components:[c('ground','GND',0,['GND']),c('dc','V1',volts,['IN','GND']),c('resistor','R1',ohms,['IN','VP']),...rest]});
/** The supply goes down little by little to nothing and comes back. Returns what `ref` measures, at each share of it. */
const fade=(make,volts,ref)=>{
 const seen=[];let state=null;
 for(const share of [1,1,1,1,...Array.from({length:60},(_,i)=>.95**(i+1)),...Array.from({length:40},(_,i)=>Math.min(1,.05*1.09**i)),1,1,1,1]){
  const run=simulate(make(volts*share),{mode:'transient',duration:5e-4,steps:10,timestep:'adaptive',semiconductors:'physical',initialState:state});state=run.state;seen.push(run.readings[ref].voltage);
 }
 return seen;
};

test('un ICL7660 se apaga con una alimentación débil y vuelve con ella',()=>{
 const seen=fade(volts=>weak(volts,470,c('chargepump','U1',1e4,['VP','CP','CN','GND','OUT']),c('capacitor','C1',1e-6,['CP','CN']),c('capacitor','C2',1e-6,['GND','OUT']),c('resistor','R2',5000,['OUT','GND'])),5,'U1');
 assert.ok(seen.at(-1)<-2,`salida ${seen.at(-1)}`);assert.ok(Math.min(...seen.slice(50,66).map(Math.abs))<.5);
});

test('una compuerta con una alimentación débil que muere no detiene el cálculo',()=>{
 const seen=fade(volts=>weak(volts,1000,c('hc03','U1',5,['VP','VP','OUT','GND','GND','N1','GND','GND','N2','GND','GND','N3','GND','VP'].slice(0,14)),c('resistor','R2',1e4,['VP','OUT'])),5,'R1');
 assert.ok(seen.every(Number.isFinite));
});

test('un servo que pide más de lo que da su fuente la hunde, sin detener el cálculo',()=>{
 const run=simulate(weak(5,1e4,c('servo','U1',5,['VP','GND','GND'])),{mode:'transient',duration:.002,steps:20,timestep:'adaptive',semiconductors:'physical'});
 const volts=run.readings.U1.voltage;assert.ok(volts>=0&&volts<3,`alimentación ${volts}`);
});

test('un módulo DC-DC con una fuente que no le alcanza la hunde, pero nunca la da vuelta',()=>{
 const seen=fade(volts=>weak(volts,1000,c('dcdc','U1',5,['VP','GND','OUT','GND']),c('resistor','R2',50,['OUT','GND'])),12,'R1');
 assert.ok(Math.max(...seen)<=12.001,`caída en la resistencia de la fuente ${Math.max(...seen)}`);
});
