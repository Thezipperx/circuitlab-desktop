import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {boardSpecs} from '../dist/mcu-board.mjs';
import {microExamples,microExample} from '../dist/micro-examples.mjs';
import {simulate,checkCircuit,topology} from '../dist/engine.mjs';
const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}; ${t}`);
const o={mode:'transient',duration:.02,steps:100,faults:false};
function network(){const p={version:1,id:'mcu-audit',name:'MCU electrical audit',components:[],wires:[]},nets=new Map();
 const add=(type,names,value,extra={})=>{const j=p.components.length,c=makeComponent(type,1000+j*1000,1000+j*1000,p.components);Object.assign(c,extra);if(value!==undefined)c.value=value;p.components.push(c);pins(c).forEach((point,i)=>{const name=names[i];if(name===null)return;assert.notEqual(name,undefined);if(!nets.has(name))nets.set(name,-1000-nets.size*100);const x=c.x+(point.x<c.x?-1:1)*(300+i*20),y=nets.get(name);p.wires.push({id:'w'+j+'_'+i,points:[point,{x,y:point.y},{x,y},{x:-1000,y}]});});return c;};return {p,add};}
function board(type,firmware,{supply,load=1000,base=0,sourceResistance=0,pin=boardSpecs[type].ledPin,input=null,loadPullup=false}={}){
 const f=network(),b=boardSpecs[type],rail=supply??b.voltage;
 if(base)f.add('dc',['base','g'],base);
 const ground=base?'base':'g',source=f.add('dc',[sourceResistance?'raw':'v',ground],rail);
 if(sourceResistance)f.add('resistor',['raw','v'],sourceResistance);
 const names=Array(pins(makeComponent(type,0,0)).length).fill(null);names[b.supplyTerminal]='v';names[b.groundTerminal]=ground;names[b.gpioToTerminal[pin]]='out';
 if(input){names[b.gpioToTerminal[input.pin]]='in';f.add('dc',['in',ground],input.voltage);}
 const chip=f.add(type,names,rail,{firmware}),resistor=f.add('resistor',loadPullup?['v','out']:['out',ground],load);f.add('ground',['g']);return {...f,b,chip,resistor,source,names,ground};
}
const constant=pin=>`void setup(){ pinMode(${pin}, OUTPUT); digitalWrite(${pin}, HIGH); } void loop(){ delay(1000); }`;
function conservation(p,r){for(const row of r.series.slice(1)){const kcl=Array(r.topology.nodes.length).fill(0);let power=0;for(const c of p.components){const x=row.readings[c.id];assert.ok(Number.isFinite(x.power));power+=x.power;x.terminalCurrents.forEach((i,pin)=>{const n=r.topology.cp[c.id][pin];if(n>=0)kcl[n]+=i;});near(x.terminalCurrents.reduce((s,i)=>s+i,0)+(x.referenceCurrent||0),0,2e-8);}for(const i of kcl)near(i,0,1e-7);near(power,0,1e-6);}}

test('MCU loaded HIGH matches finite-output Thevenin oracle across boards, loads and translated ground',()=>{
 for(const type of ['arduino','esp32'])for(const load of [100,330,1000,10000])for(const base of [0,2]){const b=boardSpecs[type],f=board(type,constant(b.ledPin),{load,base}),r=simulate(f.p,o),x=r.readings[f.chip.id],resistance=type==='arduino'?25:40;
  near(r.readings[f.resistor.id].voltage,b.voltage*load/(load+resistance),1e-6);near(r.readings[f.resistor.id].current,b.voltage/(load+resistance),1e-8);assert.equal(x.running,true);assert.equal(x.runtimeError,null);assert.equal(x.pins[b.ledPin].mode,'OUTPUT');conservation(f.p,r);
 }
});
test('MCU loaded LOW sinks an external pullup with finite resistance, without sourcing invented current',()=>{
 for(const type of ['arduino','esp32']){const b=boardSpecs[type],f=board(type,`void setup(){pinMode(${b.ledPin}, OUTPUT); digitalWrite(${b.ledPin}, LOW);} void loop(){delay(1000);}`,{loadPullup:true});const r=simulate(f.p,o),terminal=b.gpioToTerminal[b.ledPin],x=r.readings[f.chip.id],resistance=type==='arduino'?25:40;near(x.pinVoltages[terminal],b.voltage*resistance/(1000+resistance));near(x.terminalCurrents[terminal],b.voltage/(1000+resistance));conservation(f.p,r);}
});
test('MCU ADC uses real VCC on UNO and fixed educational 3.3 V full-scale on ESP32, with translated ground',()=>{
 for(const type of ['arduino','esp32'])for(const fraction of [0,.25,.5,.75,1]){const b=boardSpecs[type],inputPin=b.analogPins[0],rail=type==='arduino'?4:3;
  const f=board(type,`void setup(){Serial.begin(9600);} void loop(){Serial.println(analogRead(${inputPin})); delay(1000);}`,{supply:rail,input:{pin:inputPin,voltage:rail*fraction},base:2}),r=simulate(f.p,o),reference=type==='arduino'?rail:3.3,expected=Math.round(((1<<b.adcBits)-1)*rail*fraction/reference);assert.equal(r.readings[f.chip.id].serialOutput,expected+'\n');conservation(f.p,r);
 }
});
test('MCU supply current and loaded voltage remain physical behind source resistance',()=>{
 for(const type of ['arduino','esp32'])for(const sourceResistance of [1,10]){const b=boardSpecs[type],load=1000,f=board(type,constant(b.ledPin),{sourceResistance,load}),r=simulate(f.p,o),outputResistance=type==='arduino'?25:40,iq=type==='arduino'?.01:.08,expected=(b.voltage-iq*sourceResistance)/(1+sourceResistance/(load+outputResistance));
  near(r.readings[f.chip.id].voltage,expected,2e-5);near(r.readings[f.resistor.id].voltage,expected*load/(load+outputResistance),2e-5);conservation(f.p,r);
 }
});
test('MCU firmware time, serial output and GPIO waveform are invariant under JSON continuation',()=>{
 for(const type of ['arduino','esp32']){const b=boardSpecs[type],f=board(type,`void setup(){pinMode(${b.ledPin},OUTPUT);Serial.begin(9600);} void loop(){digitalWrite(${b.ledPin},HIGH);delay(2);digitalWrite(${b.ledPin},LOW);delay(3);Serial.println(millis());}`),full=simulate(f.p,o),a=simulate(f.p,{...o,duration:.01,steps:50}),last=simulate(f.p,{...o,duration:.01,steps:50,initialState:JSON.parse(JSON.stringify(a.state))});assert.deepEqual(last.state.devices,full.state.devices);assert.deepEqual(last.series.slice(1),full.series.slice(51));conservation(f.p,full);}
});
test('MCU power loss clears outputs and memory, restoration executes setup exactly once with a new uptime',()=>{
 for(const type of ['arduino','esp32']){const b=boardSpecs[type],f=board(type,`void setup(){pinMode(${b.ledPin},OUTPUT);digitalWrite(${b.ledPin},HIGH);Serial.begin(9600);Serial.println(123);} void loop(){delay(1000);}`),a=simulate(f.p,o);f.source.value=0;const off=simulate(f.p,{...o,initialState:JSON.parse(JSON.stringify(a.state))});assert.equal(off.readings[f.chip.id].powered,false);near(off.readings[f.resistor.id].voltage,0);f.source.value=b.voltage;const on=simulate(f.p,{...o,initialState:JSON.parse(JSON.stringify(off.state))});assert.equal(on.readings[f.chip.id].serialOutput,'123\n');assert.ok(on.readings[f.chip.id].uptime<=o.duration);near(on.readings[f.resistor.id].voltage,b.voltage*1000/(1000+(type==='arduino'?25:40)));conservation(f.p,on);}
});
test('MCU reset low releases GPIO, recovery reruns setup while external circuit state remains',()=>{
 for(const type of ['arduino','esp32']){const b=boardSpecs[type],f=board(type,constant(b.ledPin)),reset=f.add('dc',['reset',f.ground],b.voltage);const point=pins(f.chip)[b.resetTerminal],other=pins(reset)[0];f.p.wires.push({id:'reset-link',points:[point,{x:other.x,y:point.y},other]});const a=simulate(f.p,o);reset.value=0;const off=simulate(f.p,{...o,initialState:a.state});assert.equal(off.readings[f.chip.id].reset,true);near(off.readings[f.resistor.id].voltage,0);reset.value=b.voltage;const on=simulate(f.p,{...o,initialState:off.state});assert.equal(on.readings[f.chip.id].running,true);conservation(f.p,on);}
});
test('Two MCU devices sample common pre-event pins simultaneously regardless of component order',()=>{
 for(const reverse of [false,true]){const b=boardSpecs.arduino,f=network();f.add('dc',['v','g'],5);const names=Array(24).fill(null);names[0]='v';names[2]='g';names[b.gpioToTerminal[13]]='a';const first=f.add('arduino',names,5,{firmware:constant(13)});const secondNames=Array(24).fill(null);secondNames[0]='v';secondNames[2]='g';secondNames[b.gpioToTerminal[2]]='a';secondNames[b.gpioToTerminal[13]]='b';const second=f.add('arduino',secondNames,5,{firmware:'void setup(){pinMode(13,OUTPUT);} void loop(){digitalWrite(13,digitalRead(2));delay(1);}'});f.add('resistor',['a','g'],1000);f.add('resistor',['b','g'],1000);f.add('ground',['g']);if(reverse)f.p.components.reverse();const r=simulate(f.p,{...o,duration:.005,steps:5});assert.equal(r.series[1].readings[first.id].pins[13].digital,1);assert.equal(r.series[1].readings[second.id].pins[13].digital,0);assert.equal(r.readings[second.id].pins[13].digital,1);conservation(f.p,r);}
});
test('MCU DC analysis does not execute code, and warning is deduplicated and actionable',()=>{
 for(const type of ['arduino','esp32']){const b=boardSpecs[type],f=board(type,constant(b.ledPin)),r=simulate(f.p,{...o,mode:'dc'});assert.equal(r.readings[f.chip.id].dcFirmwareStopped,true);assert.equal(r.readings[f.chip.id].running,false);near(r.readings[f.resistor.id].voltage,0);assert.equal(r.warnings.filter(x=>x.includes('DC no ejecuta firmware')).length,1);}
});
test('MCU ERC accepts unused pins and internal reset pullup while requiring external supply/return',()=>{
 for(const type of ['arduino','esp32']){const b=boardSpecs[type],f=board(type,constant(b.ledPin));assert.deepEqual(checkCircuit(f.p),[]);const powerPoint=pins(f.chip)[b.supplyTerminal];f.p.wires=f.p.wires.filter(w=>!w.points.some(p=>p.x===powerPoint.x&&p.y===powerPoint.y));assert.ok(checkCircuit(f.p).some(x=>x.message===f.chip.ref+': terminal '+(b.supplyTerminal+1)+' sin conectar.'));assert.ok(topology(f.p));}
});
test('MCU shorted GPIO keeps finite series-resistance current; configured thermal failure releases output and persists',()=>{
 for(const type of ['arduino','esp32']){const b=boardSpecs[type],f=board(type,constant(b.ledPin),{load:.001}),r=simulate(f.p,o),resistance=type==='arduino'?25:40;near(r.readings[f.resistor.id].current,b.voltage/(resistance+.001),1e-7);conservation(f.p,r);
  f.chip.ratings={maxCurrent:.02,maxPower:.01,thermalTime:.001};const damaged=simulate(f.p,{...o,faults:true});assert.equal(damaged.readings[f.chip.id].effect.failed,true);near(damaged.readings[f.resistor.id].current,0,1e-7);const resumed=simulate(f.p,{...o,faults:true,initialState:JSON.parse(JSON.stringify(damaged.state))});assert.equal(resumed.readings[f.chip.id].effect.failed,true);conservation(f.p,resumed);
 }
});

test('Reprogramming the same sketch restarts only the MCU clock and setup',()=>{for(const type of ['arduino','esp32']){const b=boardSpecs[type],f=board(type,'int count=0;void setup(){Serial.println(123);}void loop(){count++;Serial.println(count);delay(2);}',{load:1000});const a=simulate(f.p,o);assert.ok(a.readings[f.chip.id].serialOutput.length>20);f.chip.programRevision=1;const restarted=simulate(f.p,{...o,initialState:JSON.parse(JSON.stringify(a.state))});assert.equal(restarted.readings[f.chip.id].serialOutput,a.readings[f.chip.id].serialOutput);near(restarted.readings[f.chip.id].uptime,a.readings[f.chip.id].uptime);assert.equal(restarted.state.devices[f.chip.id].programRevision,1);assert.ok(restarted.state.time>a.state.time);conservation(f.p,restarted);}});
test('A runtime error releases a previously driven pin and is visible without destroying the electrical result',()=>{for(const type of ['arduino','esp32']){const b=boardSpecs[type],f=board(type,`int zero=0;void setup(){pinMode(${b.ledPin},OUTPUT);digitalWrite(${b.ledPin},HIGH);}void loop(){delay(2);int bad=1/zero;}`);const r=simulate(f.p,o);assert.equal(r.readings[f.chip.id].running,false);assert.match(r.readings[f.chip.id].runtimeError,/División por cero/);near(r.readings[f.resistor.id].voltage,0,1e-6);assert.ok(r.series.some(x=>x.readings[f.resistor.id].voltage>1));assert.equal(r.warnings.filter(x=>x.includes('División por cero')).length,1);conservation(f.p,r);}});
test('All six physical MCU gallery examples pass ERC, conservation and JSON continuation',()=>{for(const example of microExamples){const p=microExample(example.id),m=p.components.find(c=>c.type===example.type),r=simulate(p,{...p.simulation,faults:false});assert.deepEqual(checkCircuit(p),[],example.id);assert.equal(r.readings[m.id].runtimeError,null,example.id);assert.equal(r.readings[m.id].running,true,example.id);conservation(p,r);const half=simulate(p,{...p.simulation,duration:p.simulation.duration/2,steps:p.simulation.steps/2,faults:false}),rest=simulate(p,{...p.simulation,duration:p.simulation.duration/2,steps:p.simulation.steps/2,faults:false,initialState:JSON.parse(JSON.stringify(half.state))});assert.deepEqual(rest.state.devices,r.state.devices,example.id);}});
test('Potentiometer sweep changes real ADC and PWM duty monotonically across both board examples',()=>{for(const type of ['arduino','esp32']){const p=microExample(type==='arduino'?'mcu-uno-adc-pwm':'mcu-esp-adc-ledc'),m=p.components.find(c=>c.type===type),pot=p.components.find(c=>c.type==='pot'),max=type==='arduino'?1023:4095,pin=type==='arduino'?9:18;let last=Infinity;for(const position of [0,.1,.25,.5,.75,.9,1]){pot.position=position;const r=simulate(p,{...p.simulation,duration:.004,steps:400,faults:false}),reading=r.readings[m.id],actual=Number(reading.serialOutput.trim().split('\n').at(-1)),wiper=r.readings[pot.id].pinVoltages[2],supply=r.readings[m.id].voltage,expected=Math.round(max*wiper/(type==='arduino'?supply:3.3));assert.equal(actual,expected);assert.ok(actual<=last);last=actual;near(reading.pins[pin].pwm.duty,Math.trunc(actual*255/max)/255);conservation(p,r);}}});
