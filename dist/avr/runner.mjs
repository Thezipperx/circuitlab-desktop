// A program for the chip itself, beside the circuit. The chip runs ahead of the circuit until something of it is to be seen
// from outside: a pin that changes, or a conversion that needs the voltage of that instant. The circuit is told when, and it
// takes a step to that very moment. If before then an input that the program looks at changes, the chip goes back to where
// it was and goes on with the new level. Every state that was given out stays as it is: a step may have to be taken again.
import {Machine} from './core.mjs';
import {Units} from './units.mjs';
import {chipOf} from './chips.mjs';

const SHORT=2000,LONG=400000; // cycles that it runs ahead: few while its inputs move, many while they are still
const INPUT=8192,EPS=2e-11;
/** The levels at which an input turns, as parts of the supply: between them it stays as it was. */
export const RISE=.54,FALL=.46;

/** Joins a program with its chip: `flash` is its memory. */
export function machineFor(board,flash,{clock,...more}={}){
 const own=chipOf(board);if(!own)throw Error('Esa placa no tiene un microcontrolador AVR.');const chip=clock?{...own,clock}:own,units=new Units(chip),machine=new Machine(chip,flash,units);
 // By port, which pin of the board each bit is.
 const pins=units.ports.map(()=>new Array(8).fill(null)),places={};for(const [n,[letter,bit]]of Object.entries(chip.pins)){const p=units.ports.indexOf(letter);pins[p][bit]=+n;places[n]=[p,bit];}
 return {board,machine,units,chip,pins,places,...more};
}
const wired=new WeakMap();
// Which pins are connected to something: that does not change while a circuit is simulated.
function watchOf(program,env){
 const key=env.terminals||program;let masks=wired.get(key);if(masks&&masks.program===program)return masks;
 masks=program.pins.map(port=>port.reduce((m,n,bit)=>n!==null&&env.attached?.(n)?m|1<<bit:m,0));masks.program=program;wired.set(key,masks);return masks;
}
function levelsOf(program,env,watch,old,supply){
 let out=old;for(let p=0;p<watch.length;p++){if(!watch[p])continue;let v=0;for(let bit=0;bit<8;bit++)if(watch[p]>>bit&1&&(env.voltages(program.pins[p][bit])??0)>=supply*(old[p]>>bit&1?FALL:RISE))v|=1<<bit;if(v!==out[p]){if(out===old)out=old.slice();out[p]=v;}}
 return out;
}
const pinVolts=(program,env,pin)=>{if(!pin)return 0;const n=program.pins[program.units.ports.indexOf(pin[0])][pin[1]];return n===null?0:env.voltages(n)??0;};
/** The voltages that a conversion asked for, now that the circuit has got to its instant. */
function answer(program,s,env,supply){
 const c=program.units.channel(s.need),ref=c.ref===0?supply:c.ref==='AREF'?env.arefVoltage??supply:Math.min(c.ref,supply),kelvin=c.heat?.314+((env.temperature??27)-25)*.0011:0;
 if(c.pair)program.units.sampled(s,(pinVolts(program,env,c.pair[0])-pinVolts(program,env,c.pair[1]))*c.gain,ref,true);else program.units.sampled(s,c.pin?pinVolts(program,env,c.pin):c.heat?kelvin:c.volts??0,Math.max(ref,1e-3));
 program.units.schedule(s);
}
const above=(program,env)=>{const pair=program.chip.compare;return !!pair&&pinVolts(program,env,pair[0])>pinVolts(program,env,pair[1]);};
/** What each pin of the board does, from the outputs of the chip. */
function pinsOf(program,s){const out={};for(const n in program.places){const [p,bit]=program.places[n],q=program.units.state(s,p,bit);out[n]={mode:q.mode,digital:q.digital,pwm:null,tone:null};}return out;}
const sameSig=(a,b)=>a.every((v,i)=>v===b[i]);

function begin(program,env,watch){
 const s=program.machine.start({watch,eeprom:{...env.eeprom},cause:env.cause||1});s.levels=new Uint8Array(watch.length);
 return {identity:program.identity,board:program.board,machine:true,time:0,base:s,ahead:null,event:0,span:SHORT,levels:s.levels,typed:'',pins:pinsOf(program,s),sig:s.sig.slice()};
}
// Runs a state up to a cycle. What it asks for in the middle is answered with the voltages of now.
function reach(program,s,cycle,env,supply){while(s.cycle<cycle&&!s.error){program.machine.run(s,cycle);if(s.need!==null)answer(program,s,env,supply);}}
/** Advances to a time in seconds since the chip was turned on. The state given is never changed. */
export function advanceChip(program,prior,env){
 const {machine,units}=program,watch=watchOf(program,env),same=prior?.identity===program.identity&&prior.machine===true,r=same?prior:begin(program,env,watch);if(r.halted)return r;
 const supply=env.referenceVoltage>0?env.referenceVoltage:program.chip.voltage||5,until=env.time,levels=levelsOf(program,env,watch,r.levels,supply),input=String(env.serialInput??r.typed),talks=input!==r.typed;
 let {ahead,base}=r;const compared=ahead?.compares?above(program,env):false,rewired=watch!==base.watch&&watch.some((v,p)=>v!==base.watch[p]),moved=ahead&&(levels!==r.levels&&levels.some((v,p)=>(v^r.levels[p])&ahead.heard[p])||ahead.compares&&compared!==!!ahead.above);
 if(same&&ahead&&until+EPS<r.event&&!moved&&!talks&&!rewired)return levels===r.levels?r:{...r,levels,time:until};
 let s,{span}=r;const arrived=ahead&&until+EPS>=r.event;
 if(arrived){s=machine.copy(ahead);if(s.need!==null)answer(program,s,env,supply);span=Math.min(LONG,span*2);}
 else{s=machine.copy(base);if(ahead)span=Math.max(SHORT,span>>2);}
 s.watch=watch;reach(program,s,units.cycleAt(s,until),env,supply);const cycle=units.cycleAt(s,until);
 for(let p=0;p<watch.length;p++)units.input(s,p,levels[p],cycle);if(s.compares)units.compare(s,above(program,env),cycle);
 if(talks){const added=input.startsWith(r.typed)?input.slice(r.typed.length):input,rest=s.typed?s.typed.list.slice(s.typed.at):[];s.typed={list:[...rest,...added].map(c=>typeof c==='number'?c:c.charCodeAt(0)&255).slice(-INPUT),at:0};}
 units.schedule(s);
 // From here it goes ahead by itself.
 const next=machine.copy(s);next.stop=false;next.edge=null;if(!next.error&&next.need===null)machine.run(next,next.cycle+span);
 const at=next.edge??next.cycle,sig=sameSig(s.sig,r.sig)?r.sig:s.sig.slice(),out={...r,time:until,base:s,ahead:next,event:units.timeOf(next,at),span,levels,typed:input,sig,pins:sig===r.sig?r.pins:pinsOf(program,s),serialOutput:s.text,eeprom:s.ee,asleep:s.asleep?s.deep+1:0,cycles:s.cycle,restarts:s.restarts||0,hears:next.heard,compares:next.compares};
 const notes=[...s.notes||[],...(s.restarts?[`El perro guardián reinició el programa ${s.restarts===1?'una vez':s.restarts+' veces'}.`]:[])];if(notes.length)out.notices=notes;else delete out.notices;
 if(s.error){out.error={message:s.error,line:program.lineOf?.(s.pc)??0};out.halted=true;out.event=Infinity;}
 return out;
}
/** Whether the program of a runtime listens to a pin of the board. */
export const hearsPin=(program,runtime,n)=>{const place=program.places[n];return !!place&&!!(runtime.hears?.[place[0]]>>place[1]&1);};
