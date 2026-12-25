// Extended educational devices use pin-indexed Norton branches. Pin -1 is the
// implicit mathematical reference. Descriptors are pure during Newton iterations;
// `next` is accepted once per solved time step and serialized in state.devices.
import {diodeEvaluate,chargedDiode,diodeParameters,diodeFamilies} from './semiconductors.mjs';
// The parameters of a part do not change during a simulation, and every iteration asks for them. The
// engine works on its own copies, marked here, and those keep what was worked out from them.
const settled=new WeakMap();
export const settle=component=>{const own={...component};settled.set(own,new Map());return own;};
export function remember(component,key,make){
 const kept=settled.get(component);if(!kept)return make();
 let value=kept.get(key);if(value===undefined)kept.set(key,value=make());return value;
}
export const complete=(component,defaults)=>remember(component,'complete',()=>({...defaults(component.type),...component}));
const diodeCache=new Map();
const physicalDiode=(forwardVoltage,seriesResistance,temperature)=>{const key=forwardVoltage+'|'+seriesResistance+'|'+temperature;let model=diodeCache.get(key);if(!model){model=diodeParameters({forwardVoltage,seriesResistance,temperature,...diodeFamilies.generic});if(diodeCache.size>256)diodeCache.clear();diodeCache.set(key,model);}return model;};
/** What a model is asked with. It notes whether the model looked at the clock or at the frozen solution of
 * the clocked parts: without them, its answer is good while its terminals and its state stay the same. */
export class Moment {
 constructor(v,acceptedV,prior,dc,part,temperature,followsEdges,poweredCircuit,time,dt,held,sample){
  this.v=v;this.acceptedV=acceptedV;this.prior=prior;this.dc=dc;this.physical=part.physical;this.temperature=temperature;this.protocolEvents=part.events;this.followsEdges=followsEdges;this.attached=part.attached;this.poweredCircuit=poweredCircuit;this.clock=time;this.span=dt;this.held=held;this.sample=sample;this.timed=false;this.phased=false;
 }
 get time(){this.timed=true;return this.clock;}
 get dt(){this.timed=true;return this.span;}
 get holdSequential(){this.phased=true;return this.held;}
 get sampleV(){this.phased=true;return this.sample;}
}
/** The same moment for the families that divide by the step in all their parts. */
export const floored=({v,acceptedV,prior,dc,physical,temperature,poweredCircuit,time,dt,holdSequential,sampleV})=>({v,acceptedV,prior,dc,physical,temperature,poweredCircuit,time,dt:Math.max(1e-15,dt||1e-6),holdSequential,sampleV});
export class Device {
 constructor(c,context){const {v,prior={},dc,acceptedV=null,physical=false,temperature=27}=context;this.context=context;this.c=c;this.v=v;this.prior=prior;this.dc=dc;this.acceptedV=acceptedV;this.physical=physical;this.temperature=temperature;this.branches=[];this.currents=[];this.couplings=[];this.next={...prior};this.meta={};this.voltage={p:0,n:1};this.currentPin=0;}
 get dt(){return this.context.dt;}
 get time(){return this.context.time;}
 get holdSequential(){return this.context.holdSequential===true;}
 get sampleV(){return this.context.sampleV||null;}
 at(i){return i<0?0:this.v[i]||0;}
 diff(p,n){return this.at(p)-this.at(n);}
 branch(p,n,g,emf=0){this.branches.push({p,n,g,emf});return g*(this.diff(p,n)-emf);}
 resistor(p,n,resistance){return this.branch(p,n,1/resistance);}
 // Supply current of a chip. In the last ten millivolts it fades with the voltage: a constant current that
 // switches on at zero leaves no steady solution for a rail that is starting, or without ground.
 consume(p,n,current,powered=true){if(!(current>0))return 0;if(this.diff(p,n)<.01)return this.resistor(p,n,.01/current);return powered?this.current(p,n,current):0;}
 current(p,n,current){this.currents.push({p,n,current});return current;}
 coupled(p,n,cp,cn,g){this.couplings.push({p,n,cp,cn,g});return g*this.diff(cp,cn);}
 // With a transit time the diode keeps its charge under `key` from one step to the next.
 diode(p,n,threshold=.7,resistance=.5,transit=0,key='charge'){const value=this.diff(p,n);if(this.physical){const law=physicalDiode(threshold,resistance,this.temperature),e=transit>0&&!this.dc?chargedDiode(value,law,transit,{alpha:1/this.dt,beta:-(this.prior[key]||0)/this.dt}):diodeEvaluate(value,law);if(transit>0)this.next[key]=e.junction??e.current;return this.branch(p,n,e.conductance,value-e.current/e.conductance);}return this.branch(p,n,value>threshold?1/resistance:1e-10,value>threshold?threshold:0);}
 // Current of a junction and its slope at the present voltage, for what amplifies that current.
 junction(p,n,threshold,resistance){
  const value=this.diff(p,n);if(this.physical){const {current,conductance}=diodeEvaluate(value,physicalDiode(threshold,resistance,this.temperature));return {value,current,conductance};}
  return value>threshold?{value,current:(value-threshold)/resistance,conductance:1/resistance}:{value,current:0,conductance:0};
 }
 /** What follows `target` with a delay of first order: how much of the present value counts in this step, and what is left of the past one. */
 lag(time,key){const share=this.dc||!(time>0)?1:-Math.expm1(-this.dt/time);return {share,rest:(this.prior[key]||0)*(1-share)};}
 input(pin,ground=-1,resistance=1e9){return this.resistor(pin,ground,resistance);}
 output(pin,ground,value,supply=null,resistance=50){const i=this.branch(pin,ground,1/resistance,value);if(supply!==null)this.current(supply,ground,Math.max(0,-i));return i;}
 describe(){return {branches:this.branches,currents:this.currents,couplings:this.couplings,next:this.next,meta:this.meta,voltage:this.voltage,currentPin:this.currentPin};}
}
export function descriptorCurrents(model,v){const currents=v.map(()=>0),at=i=>i<0?0:v[i]||0,put=(p,n,i)=>{if(p>=0)currents[p]+=i;if(n>=0)currents[n]-=i;};
 for(const b of model.branches)put(b.p,b.n,b.g*(at(b.p)-at(b.n)-b.emf));
 for(const b of model.currents)put(b.p,b.n,b.current);
 for(const b of model.couplings)put(b.p,b.n,b.g*(at(b.cp)-at(b.cn)));
 return currents;
}
