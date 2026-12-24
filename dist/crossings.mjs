// Where a part changes its output because an input crosses a threshold. The engine looks for the instant
// of the crossing: a step that goes past it would give the pulse the width of the step.
//
// Each entry returns the distance of its inputs to the threshold that matters in the present state. Its
// sign tells the side, zero is the threshold itself, and NaN means that there is nothing to look for.
import {supplyGates} from './supply-devices.mjs';
import {logicChips} from './logic-devices.mjs';

const gateInputs=c=>v=>v.slice(0,-1).map(x=>x-c.value/2);
// The whole linear range of an amplifier is its threshold: feedback may keep it there.
const saturated=(difference,gain,range)=>Math.abs(difference*gain)>range?difference:0;
const basic={
 comparator:c=>v=>[saturated(v[0]-v[1],c.value,c.rail||12)],
 opamp:c=>v=>[saturated(v[0]-v[1],c.value,c.rail||12)],
 opampsupply:c=>v=>[v[2]-v[3]>.5?saturated(v[0]-v[1],c.value,v[2]-v[3]):NaN],
 // GND TRIG OUT RESET VCC DISCH THR CTRL: the capacitor heads for one threshold or for the other.
 555:()=>(v,state)=>[v[4]-v[0]>.5?state.high===true?v[6]-v[7]:v[1]-v[0]-(v[7]-v[0])/2:NaN],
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
 const s=n,g=n+1;
 return (v,state)=>{const rail=v[s]-v[g];if(!(rail>.5))return Array(n).fill(NaN);return Array.from({length:n},(_,i)=>timing&&i===timing.pin?state.state&&!state.discharging?v[i]-v[g]-rail*timing.threshold:NaN:v[i]-v[g]-rail/2);};
}
// These compare the voltages of the previous step, so their output changes one step after the crossing.
export const delayedTypes=new Set(['lm393','vswitch','555']);
// A function of the voltages of the pins and the accepted state, or null for parts without thresholds.
export function crossingMargins(c){
 if(Object.hasOwn(basic,c.type))return basic[c.type](c);
 if(Object.hasOwn(supplyGates,c.type))return supplied(c,supplyGates[c.type]);
 if(Object.hasOwn(logicChips,c.type))return logic(c,logicChips[c.type].inputs.length,logicChips[c.type].timing);
 return null;
}
