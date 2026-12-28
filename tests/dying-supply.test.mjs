// An operational amplifier whose supply dies stops taking current, and that lets the supply go up again.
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
