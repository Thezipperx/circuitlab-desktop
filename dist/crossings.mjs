// Where a part changes its output because an input crosses a threshold. The engine looks for the instant
// of the crossing: a step that goes past it would give the pulse the width of the step.
//
// Each entry returns the distance of its inputs to the threshold that matters in the present state. Its
// sign tells the side, zero is the threshold itself, and NaN means that there is nothing to look for.
import {supplyGates} from './supply-devices.mjs';
import {logicChips,DISCHARGED} from './logic-devices.mjs';
import {boardSpecs} from './mcu-board.mjs';
import {RISE,FALL} from './chip-runner.mjs';

const gateInputs=c=>v=>v.slice(0,-1).map(x=>x-c.value/2);
// The whole linear range of an amplifier is its threshold: feedback may keep it there.
const saturated=(difference,gain,range)=>Math.abs(difference*gain)>range?difference:0;
const basic={
 comparator:c=>v=>[saturated(v[0]-v[1],c.value,c.rail||12)],
 opamp:c=>v=>[saturated(v[0]-v[1],c.value,c.rail||12)],
 opampsupply:c=>v=>[v[2]-v[3]>.5?saturated(v[0]-v[1],c.value,v[2]-v[3]):NaN],
 // GND TRIG OUT RESET VCC DISCH THR CTRL: the capacitor heads for one threshold or for the other.
 555:()=>(v,state)=>[v[4]-v[0]>.5?state.high===true?v[6]-v[7]:v[1]-v[0]-(v[7]-v[0])/2:NaN],
 // Trigger devices: while they wait, how far they are from firing; while they conduct, from going out.
 diac:c=>(v,state)=>[state.on?(Math.abs(v[0]-v[1])-c.onVoltage)/c.onResistance-c.holdingCurrent:Math.abs(v[0]-v[1])-c.value],
 ujt:c=>(v,state)=>[state.on?(v[0]-v[2]-c.onVoltage)/c.onResistance-c.valleyCurrent:state.ready||!(v[1]-v[2]>1)?NaN:v[0]-v[2]-c.value*(v[1]-v[2])-.6],
 put:c=>(v,state)=>[state.on?(v[0]-v[2]-c.onVoltage)/c.onResistance-c.valleyCurrent:state.ready?NaN:v[0]-v[1]-c.value],
 lm393:c=>(v,state)=>[v[0]-v[1]+(state.high===true?1:-1)*(c.hysteresis||0)/2],
 vswitch:c=>(v,state)=>[v[0]-v[1]-c.value+(state.on===true?1:-1)*(c.hysteresis??.2)/2],
 hc14:c=>(v,state)=>[v[1]-v[2]>0?v[0]-v[2]-(v[1]-v[2])*(state.high===false?c.lowThreshold??.4:c.highThreshold??.6):NaN],
};
for(const type of ['and','nand','or','nor','xor','xnor','not','buffer'])basic[type]=gateInputs;

function supplied(c,gate){
 const n=gate.inputs,s=n,g=n+1;
 return (v,state)=>{const rail=v[s]-v[g];if(!(rail>0))return Array(n).fill(NaN);return Array.from({length:n},(_,i)=>v[i]-v[g]-rail*(gate.schmitt?state.levels?.[i]?c.lowThreshold??.4:c.highThreshold??.6:.5));};
}
function logic(c,n,timing){
 const s=n,g=n+1,
  // A monostable counts from its trigger, or from the end of the discharge that the trigger starts.
  level=state=>state.discharging?DISCHARGED:state.state?timing.threshold:NaN;
 return (v,state)=>{const rail=v[s]-v[g];if(!(rail>.5))return Array(n).fill(NaN);return Array.from({length:n},(_,i)=>v[i]-v[g]-rail*(timing&&i===timing.pin?level(state):.5));};
}
// Parts whose inputs are worth looking for even if they only jump: a pulse starts there.
export const triggered=c=>Boolean(Object.hasOwn(logicChips,c.type)&&logicChips[c.type].timing);
// These compare the voltages of the previous step, so their output changes one step after the crossing.
export const delayedTypes=new Set(['lm393','vswitch','555','diac','ujt','put']);
// The pins of a board that have an interrupt attached, or a serial line coming in: the program has to
// hear of them in time.
function interrupts(board){
 const pins=Object.entries(board.gpioToTerminal),g=board.groundTerminal,s=board.supplyTerminal;
 return (v,state)=>{
  // A program for the chip itself says what it looks at, and an input turns at a level that depends on how it was.
  if(state.runtime?.machine){const {hears,levels,places}=state.runtime,supply=v[s]-v[g];return pins.map(([gpio,terminal])=>{const at=places[gpio];return at&&hears?.[at[0]]>>at[1]&1?v[terminal]-v[g]-supply*(levels[at[0]]>>at[1]&1?FALL:RISE):NaN;});}
  const watch=state.runtime?.watch;const heard=state.runtime?.listening?Object.values(state.runtime.ports).map(p=>String(p.rx)):[];return pins.map(([gpio,terminal])=>watch?.[gpio]||heard.includes(gpio)?v[terminal]-v[g]-board.voltage/2:NaN);
 };
}
// These answer to the current that they had in the previous step, and tell when the answer is about to
// change: with a short step in between, it changes at its instant.
export const hastyTypes=new Set(['ssr','optotriac','logicopto']);
// What a digital part shows at its outputs, by the names that it has in its state.
const shown=['q','count','code','shift','latched','high','state'];
export const changedOutput=(before,after)=>Boolean(before&&after)&&(shown.some(key=>before[key]!==undefined&&before[key]!==after[key])||before.levels?.length>0&&after.count===undefined&&after.state===undefined&&after.levels?.some((level,i)=>level!==before.levels[i]));
// A function of the voltages of the pins and the accepted state, or null for parts without thresholds.
export function crossingMargins(c){
 if(Object.hasOwn(basic,c.type))return basic[c.type](c);
 if(Object.hasOwn(supplyGates,c.type))return supplied(c,supplyGates[c.type]);
 if(Object.hasOwn(logicChips,c.type))return logic(c,logicChips[c.type].inputs.length,logicChips[c.type].timing);
 if(Object.hasOwn(boardSpecs,c.type))return interrupts(boardSpecs[c.type]);
 return null;
}
