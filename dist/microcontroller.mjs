import {answer,remember} from './device-core.mjs';
import {advanceSketch} from './sketch-runtime.mjs';
import {boardSpecs,boardPins,sleepCurrent} from './mcu-board.mjs';
import {lineLevel,nextLineEdge,nextArrival} from './serial-line.mjs';
import {compileProgram,firstProgram} from './firmware-languages.mjs';
import {advanceChip,cpuOf,serialAt} from './chip-runner.mjs';
const compiledCache=new Map();
const program=c=>remember(c,'program',()=>compiled(c));
function compiled(c){const source=c.firmware??firstProgram(c.type,c.language),key=c.type+':'+(c.language||'')+':'+(c.clock||'')+':'+source+':'+JSON.stringify(c.libraries||[]);if(compiledCache.has(key))return compiledCache.get(key);const p=compileProgram(c);compiledCache.set(key,p);if(compiledCache.size>32)compiledCache.delete(compiledCache.keys().next().value);return p;}
function periodicLevel(time,frequency,duty){const cycles=time*frequency,whole=Math.round(cycles),tolerance=4*Number.EPSILON*Math.max(1,Math.abs(cycles)),phase=Math.abs(cycles-whole)<=tolerance?0:cycles-Math.floor(cycles);return phase<duty-tolerance?1:0;}
export function gpioLevel(pin,time){if(pin.uart)return lineLevel(pin.uart,time);if(pin.dac!==null&&pin.dac!==undefined)return pin.dac;if(pin.tone){const t=pin.tone;if(t.until!==null&&t.until!==undefined&&time>=t.until)return 0;return periodicLevel(time-(t.started||0),t.frequency,.5);}if(pin.pwm){const {frequency,before,start=0}=pin.pwm,duty=before&&time<before.until-1e-12?before.duty:pin.pwm.duty;if(time<start-1e-12)return 0;return duty<=0?0:duty>=1?1:periodicLevel(time-start,frequency,duty);}return pin.digital?1:0;}
// Preserve GPIO transitions at explicit waits and hardware PWM/tone edges.
// Busy loops still use the bounded interpreter budget: CPU instructions do not
// imply physical AVR/Xtensa cycle timings in this educational runtime.
export function nextMicrocontrollerEventTime(c,prior={},after,dc=false){
 if(dc||!boardSpecs[c.type]||!Number.isFinite(after))return Infinity;
 if(prior.powered===undefined)return after+1e-9;
 if(!prior.powered||prior.reset)return Infinity;
 const compiled=program(c),runtime=prior.runtime,bootTime=prior.bootTime??after;
 if(!runtime||runtime.identity!==compiled.identity||prior.programRevision!==(c.programRevision||0))return after+1e-9;
 if(runtime.error||runtime.halted)return Infinity;
 // A program for the chip itself says when something of it is to be seen.
 if(runtime.machine){const at=bootTime+runtime.event;return at>after+8*Number.EPSILON*Math.max(1,Math.abs(after))?at:after+1e-9;}
 let next=Infinity;const epsilon=8*Number.EPSILON*Math.max(1,Math.abs(after));
 if(Number.isFinite(runtime.sleepUntil)){
  const wake=bootTime+runtime.sleepUntil;
  next=wake>after+epsilon?wake:after+1e-9;
 }
 if(!runtime.masked)for(const t of Object.values(runtime.timers||{}))if(t.next!==null){const at=bootTime+t.next;next=Math.min(next,at>after+epsilon?at:after+1e-9);}
 const periodic=(frequency,duty,start=0)=>{
  if(!(frequency>0)||!(duty>0&&duty<1))return Infinity;
  const elapsed=after-bootTime-start,cycle=Math.floor(elapsed*frequency),fall=bootTime+start+(cycle+duty)/frequency,rise=bootTime+start+(cycle+1)/frequency;
  return fall>after+epsilon?fall:rise>after+epsilon?rise:bootTime+start+(cycle+2)/frequency;
 };
 if(runtime.listening){const at=bootTime+nextArrival(runtime);if(at<Infinity)next=Math.min(next,at>after+epsilon?at:after+1e-9);}
 for(const pin of Object.values(runtime.pins||{}))if(pin.mode==='OUTPUT'){
  if(pin.uart){
   // Who listens notices an edge one step later, and the program may have made it just now.
   if(nextLineEdge(pin.uart,after-bootTime-5e-10)<=after-bootTime+epsilon)next=Math.min(next,after+1e-9);
   next=Math.min(next,bootTime+nextLineEdge(pin.uart,after-bootTime+epsilon));continue;
  }
  if(pin.tone){const tone=pin.tone,until=tone.until===null||tone.until===undefined?Infinity:bootTime+tone.until;if(until>after+epsilon)next=Math.min(next,until,periodic(tone.frequency,.5,tone.started||0));}
  else if(pin.pwm){const {before}=pin.pwm,old=before&&after-bootTime<before.until-epsilon;next=Math.min(next,periodic(pin.pwm.frequency,old?before.duty:pin.pwm.duty,pin.pwm.start||0));}
 }
 return next;
}
// Whether the sketch moves lines faster than the output samples.
export const usesBus=(c,attached)=>{try{const p=program(c),b=boardSpecs[c.type];return p.machine||p.wired||p.serial&&(p.modules.includes('SoftwareSerial.h')||/Serial\d\s*\.\s*(begin\s*\([^;]*,|set[RT]X)/.test(p.source)||b.uarts.some(pins=>pins.some(pin=>pin!==null&&attached?.[b.gpioToTerminal[pin]])));}catch{return false;}};
/** The registers or the tasks of the chip of a board when a capture ends; null when its program does not run on the chip. */
export const processorAt=(c,state,time)=>state?.runtime?.machine?cpuOf(program(c),state.runtime,Math.max(0,time-state.bootTime)):null;
/** Whether the program of a board counts the cycles of its chip: then the edges that it hears have to come at their instant. */
export const countsCycles=c=>{try{return !!program(c).machine;}catch{return false;}};
// The solver asks several times for the same instant, always with the same frozen levels.
const advanced=new WeakMap();
function advanceOnce(c,compiled,runtime,sample,time,input,environment){const old=advanced.get(c);if(old&&runtime&&old.runtime===runtime&&old.compiled===compiled&&old.time===time&&old.input===input&&old.sample.length===sample.length&&old.sample.every((v,i)=>v===sample[i]))return old.result;const result=(compiled.machine?advanceChip:advanceSketch)(compiled,runtime,{time,serialInput:input,...environment()});if(runtime)advanced.set(c,{runtime,compiled,time,input,sample:sample.slice(),result});return result;}
// What each type of board has always: its GPIO with their terminals, and the pins that only leak.
const layouts=new Map();
function layoutOf(type){
 let layout=layouts.get(type);if(layout)return layout;
 const b=boardSpecs[type],list=boardPins[type],own=[b.supplyTerminal,b.resetTerminal,b.regulator?.input,b.regulator?.output,...b.groundPins];
 layouts.set(type,layout={aref:list.findIndex(p=>p.name==='AREF'),gpio:Object.entries(b.gpioToTerminal),idle:list.filter(p=>p.gpio===null&&!own.includes(p.index)).map(p=>p.index)});return layout;
}
// What a pin that gives nothing out puts in the circuit, told apart from the level of an output, which is never below zero.
const idleDrive=pin=>pin?.mode==='INPUT_PULLUP'?-2:pin?.mode==='INPUT_PULLDOWN'?-3:-1;
const garbled=line=>line.broken>2&&line.broken>line.received/10;
// The state of the next step: the same object if it says the same, and then nobody has to look at it again.
const stateAfter=(prior,next)=>prior.runtime===next.runtime&&prior.powered===next.powered&&prior.reset===next.reset&&prior.bootTime===next.bootTime&&prior.programRevision===next.programRevision&&prior.eeprom===next.eeprom?prior:next;
export function buildMicrocontroller(c,context){
 const b=boardSpecs[c.type];if(!b)return null;
 const {aref,gpio,idle}=layoutOf(c.type),d=answer(c,context),g=b.groundTerminal,s=b.supplyTerminal,r=b.resetTerminal,held=context.holdSequential===true;
 // While the clocked parts wait, the board is as the last accepted step left it; after that it looks at the frozen levels.
 const powered=held?d.was(s,g,b.voltage*.5):d.saw(s,g,b.voltage*.5),reset=held?d.wasBelowSpan(r,g,s,.3):d.sawBelowSpan(r,g,s,.3);
 const resistance=c.outputResistance||b.resistance,prior=context.prior||{},compiled=program(c),{dc}=context;
 d.input(s,g);d.resistor(r,s,10000);d.input(r,g);for(const ground of b.groundPins)if(ground!==g)d.resistor(ground,g,.001);
 // The UNO exposes its onboard 3.3 V regulator; the Dev Module exposes 5 V
 // feeding the 3.3 V rail. All regulators draw their delivered pin current.
 if(b.regulator?.output!==undefined){const high=!d.under(s,g,3.3),G=1/5;d.branch(1,g,G,high?3.3:0);if(!high)d.coupled(1,g,s,g,-G);if(high?d.under(1,g,3.3):d.underRail(1,g,s,1)){d.current(s,g,G*(high?3.3:0));if(!high)d.coupled(s,g,s,g,G);d.coupled(s,g,1,g,-G);}}
 for(const pin of idle)d.input(pin,g);
 for(const linked of b.linked||[])d.resistor(linked,s,.1);
 if(b.regulator?.input!==undefined){const vin=b.regulator.input;d.input(vin,g);if(d.over(vin,g,1)){const high=!d.under(vin,g,4.3),G=1/1;d.branch(s,g,G,high?3.3:-1);if(!high)d.coupled(s,g,vin,g,-G);if(high?d.under(s,g,3.3):d.decide(()=>d.diff(s,g)<d.diff(vin,g)-1)){d.current(vin,g,G*(high?3.3:-1));if(!high)d.coupled(vin,g,vin,g,G);d.coupled(vin,g,s,g,-G);}}}
 let runtime=prior.runtime||null,bootTime=prior.bootTime??context.time;
 const enabled=powered&&!reset,restarts=state=>state.powered!==true||state.reset===true||state.runtime?.identity!==compiled.identity||state.programRevision!==(c.programRevision||0);
 // The program goes on up to this instant, with the levels that it has now.
 const goOn=state=>{
  const sample=context.sampleV||context.v,at=i=>sample[i]||0,supply=at(s)-at(g);
  return advanceOnce(c,compiled,runtime,sample,Math.max(0,context.time-bootTime),c.serialInput||'',()=>({voltages:pin=>{const terminal=b.gpioToTerminal[pin];return terminal===undefined?undefined:at(terminal)-at(g);},attached:pin=>context.attached?.[b.gpioToTerminal[pin]]===true,referenceVoltage:supply,...(compiled.machine?{terminals:context.attached,temperature:context.temperature,cause:state.reset===true?2:1}:{}),...(aref>=0?{arefVoltage:at(aref)-at(g)}:{}),...(state.eeprom?{eeprom:state.eeprom}:{}),maxInstructions:4096}));
 };
 if(!held){
  if(!enabled){runtime=null;bootTime=context.time;}
  else if(!dc){
   if(restarts(prior)){runtime=null;bootTime=context.time;}
   runtime=goOn(prior);
  }else runtime=null;
 }
 // A DC analysis is an electrical operating point: firmware time does not run.
 const active=enabled&&runtime&&!runtime.error&&!runtime.halted,G=1/resistance,drive=new Float64Array(gpio.length);
 let pins=active?runtime.pins:null,now=Math.max(0,context.time-bootTime);
 const warnings=dc?['El análisis DC no ejecuta firmware; elegí Transitorio para avanzar el programa.']:[];
 for(let k=0;k<gpio.length;k++){
  const [name,terminal]=gpio[k],pin=pins?.[name];
  if(pin?.mode==='OUTPUT'){
   const level=drive[k]=gpioLevel(pin,now);
   d.branch(terminal,g,G);d.coupled(terminal,g,s,g,-G*level);
   if(d.underRail(terminal,g,s,level)){d.coupled(s,g,s,g,G*level);d.coupled(s,g,terminal,g,-G);}
   if(!context.followsEdges&&(pin.pwm?.frequency||pin.tone?.frequency)&&context.dt*(pin.pwm?.frequency||pin.tone?.frequency)>1/16)warnings.push('PWM/tono: reducí el paso a 1/16 del período o menos para representar los pulsos sin aliasing.');
  }else{drive[k]=idleDrive(pin);d.input(terminal,g);if(pin?.mode==='INPUT_PULLUP')d.resistor(terminal,s,30000);if(pin?.mode==='INPUT_PULLDOWN')d.resistor(terminal,g,45000);}
 }
 if(active&&runtime.ports)for(const [port,line]of Object.entries(runtime.ports))if(garbled(line))warnings.push((port<100?'Serial'+(port==='0'?'':port):'SoftwareSerial')+': llegan tramas que no se entienden. Revisá que los dos lados usen la misma velocidad y compartan GND.');
 if(active)for(const text of runtime.notices||[])warnings.push(text);
 // A program error releases GPIO, but retains a visible diagnostic and circuit
 // measurements. It never executes arbitrary host code or silently advances.
 const runtimeError=runtime?.error?runtime.error.line?`Línea ${runtime.error.line}: ${runtime.error.message}`:runtime.error.message:null;
 const awake=c.quiescentCurrent??b.consumption;d.consume(s,g,active&&runtime.asleep?sleepCurrent(c.type,runtime.asleep,awake,{clock:compiled.chip.clock,guarded:runtime.guarded}):awake,powered);
 // The EEPROM outlives a reset and a cut of the supply.
 const eeprom=runtime?.eeprom??prior.eeprom;
 d.next=stateAfter(prior,{powered,reset,bootTime,runtime,programRevision:c.programRevision||0,...(eeprom?{eeprom}:{})});d.voltage={p:s,n:g};d.currentPin=s;
 if(warnings.length||runtimeError)d.notes=[...warnings,runtimeError];
 d.show=()=>({powered,reset,board:b.name,running:!!active&&!runtime?.halted,uptime:active&&runtime.machine?now:runtime?.time||0,...(runtime?.machine?{cycles:runtime.halted?runtime.cycles:compiled.units.cycleAt(runtime.base,now),asleep:runtime.asleep,restarts:runtime.restarts,language:compiled.language}:{}),serialOutput:runtime?.machine?serialAt(compiled,runtime,now):runtime?.serialOutput||'',runtimeError,pins:runtime?.pins||{},budgetExhausted:runtime?.budgetExhausted||false,led:!!(active&&runtime.pins?.[b.ledPin]&&gpioLevel(runtime.pins[b.ledPin],now)),warnings:[...new Set(warnings)],dcFirmwareStopped:!!dc});
 // Nearly always the program goes on without moving a pin, and then the board is to the circuit what it was.
 const steady=(held?d.past:d.frozen)!==null,{asleep,guarded}=runtime||{};
 if(steady&&active&&!warnings.length)d.still=()=>{
  const state=d.prior;if(restarts(state))return false;
  runtime=state.runtime;bootTime=state.bootTime;if(!held)runtime=goOn(state);
  if(runtime.error||runtime.halted||runtime.notices||runtime.asleep!==asleep||runtime.guarded!==guarded)return false;
  for(const port in runtime.ports)if(garbled(runtime.ports[port]))return false;
  pins=runtime.pins;now=Math.max(0,context.time-bootTime);
  for(let k=0;k<gpio.length;k++){
   const pin=pins[gpio[k][0]];
   if(pin?.mode!=='OUTPUT'){if(drive[k]!==idleDrive(pin))return false;}
   else if(!context.followsEdges&&(pin.pwm||pin.tone)||drive[k]!==gpioLevel(pin,now))return false;
  }
  if(!held){const eeprom=runtime.eeprom??state.eeprom;d.next=stateAfter(state,{powered,reset,bootTime,runtime,programRevision:c.programRevision||0,...(eeprom?{eeprom}:{})});}
  return true;
 };
 // Its decisions come from the frozen levels, and what enters the equations changes only at a threshold.
 return d.describe(steady?2:0);
}
