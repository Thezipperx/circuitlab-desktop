// Extended educational devices use pin-indexed Norton branches. Pin -1 is the
// implicit mathematical reference. Descriptors are pure during Newton iterations;
// `next` is accepted once per solved time step and serialized in state.devices.
import {diodeParameters,diodeFamilies,LAW,setLaw,setCharge,diodeInto,chargedInto} from './semiconductors.mjs';
// The parameters of a part do not change during a simulation, and every iteration asks for them. The
// engine works on its own copies, marked here, and those keep what was worked out from them.
const settled=new WeakMap();
export const settle=component=>{const own={...component};settled.set(own,new Map());return own;};
export function remember(component,key,make){
 const kept=settled.get(component);if(!kept)return make();
 let value=kept.get(key);if(value===undefined)kept.set(key,value=make());return value;
}
/** The same for what also depends on a number, such as the temperature or the step: the last one is kept. */
export function rememberAt(component,key,at,make){
 const kept=settled.get(component);if(!kept)return make();
 let known=kept.get(key);if(known===undefined||known.at!==at)kept.set(key,known={at,value:make()});return known.value;
}
export const complete=(component,defaults)=>remember(component,'complete',()=>({...defaults(component.type),...component}));

export const NOTHING=Object.freeze({});
const ACROSS=Object.freeze({p:0,n:1}),out=new Float64Array(3);
// What a comparison looks at: the present voltages, those frozen for the clocked parts or those of the last
// accepted step; whether it asks for less instead of more; and whether its limit is a share of a supply.
// One that is the law of a branch, as that of a diode, always looks at the present ones.
const FROZEN=1,ACCEPTED=2,LESS=4,SHARE=8,POSITIVE=16,LAWFUL=32;

/** What a model is asked with. It belongs to one part and is used again and again. It notes what the model
 * looked at besides its terminals and its state: the clock, the phase of the step, the frozen voltages or
 * the accepted ones. Without them, an answer is good for as long as its terminals stay the same. */
export class Moment{
 constructor(nodes){
  const list=()=>new Array(nodes.length).fill(0);
  this.v=list();this.frozen=list();this.sample=null;this.accepted=null;this.prior=NOTHING;this.dc=true;this.physical=false;this.temperature=27;this.protocolEvents=false;this.followsEdges=false;this.attached=null;this.poweredCircuit=false;
  this.clock=this.span=0;this.held=false;this.late=false;this.floor=false;this.brief=false;
  this.timed=this.phased=this.sampled=this.looked=false;
  this.good=false;this.state=undefined;this.revision=0; // of the accepted voltages
  this.turn=this.cold=this.checked=-1; // of the present, the frozen and the accepted ones, the last time that the answer was good
  this.device=new Device(nodes);
 }
 /** For a part of a new calculation. */
 start(part,temperature,followsEdges,ground){
  this.physical=part.physical;this.temperature=temperature;this.protocolEvents=part.events;this.followsEdges=followsEdges;this.attached=part.attached;this.good=this.late=false;
  this.device.ground=ground;this.device.placedWires=this.device.placedLinks=0;this.device.answers.length=0;
 }
 get time(){this.timed=true;return this.clock;}
 get dt(){this.timed=true;return this.floor?Math.max(1e-15,this.span||1e-6):this.span;}
 get holdSequential(){this.phased=true;return this.held;}
 get sampleV(){this.sampled=true;return this.sample;}
 get acceptedV(){this.looked=true;return this.accepted;}
}
/** The same moment for the families that divide by the step in all their parts. */
export const floored=context=>{if(context instanceof Moment){context.floor=true;return context;}const {v,acceptedV,prior,dc,physical,temperature,poweredCircuit,time,dt,holdSequential,sampleV}=context;return {v,acceptedV,prior,dc,physical,temperature,poweredCircuit,time,dt:Math.max(1e-15,dt||1e-6),holdSequential,sampleV};};

// Lists of numbers that grow when they have to.
const longer=list=>{const next=new list.constructor(2*list.length);next.set(list);return next;};
/** The answer of a model: branches, currents and couplings between its pins, what it keeps for the next step
 * and what it shows.
 *
 * Nearly every chip is a straight line between one threshold and the next. A model that takes its decisions
 * with the comparisons below, and no number of its answer from a voltage, says so in `steady`: while every
 * comparison gives the same, so does the model, and nobody has to ask again. With 1, that holds for what
 * enters the equations; with 2, also for its state, and then `show` gives what it shows.
 *
 * A model that also looks at the clock or that keeps moving inside, as a board with its program, may leave in
 * `still` a function for when its comparisons give the same at another moment: it brings `next` up to date and
 * says whether what enters the equations is what it was. */
export class Device{
 /** `nodes` says where each pin is among the voltages of the circuit; the last of these is the reference. */
 constructor(nodes=null){
  this.nodes=nodes;this.ground=0;this.unchanged=false;this.serial=0; // of the present answer
  this.wires=0;this.wirePins=new Int32Array(32);this.wireValues=new Float64Array(32); // p n · g emf
  this.feeds=0;this.feedPins=new Int32Array(16);this.feedValues=new Float64Array(8); // p n · current
  this.links=0;this.linkPins=new Int32Array(32);this.linkValues=new Float64Array(8); // p n cp cn · g
  this.guards=0;this.guardPins=new Int32Array(40);this.guardValues=new Float64Array(8); // kind a b supply answer · limit
  this.decisions=0;this.decided=[];this.answers=[];
  // Where the matrix keeps each branch and each coupling, while their pins are the same.
  this.wireSlots=new Int32Array(96);this.linkSlots=new Int32Array(32);this.placedWires=this.placedLinks=0;
  this.laws=null;this.junctions=0;
  this.context=null;this.c=null;this.v=this.frozen=this.past=null;this.prior=NOTHING;this.dc=true;this.physical=false;this.temperature=27;
  this.left=null;this.told=null;this.show=null;this.notes=null;this.voltage=ACROSS;this.currentPin=0;this.steady=0;this.partial=false;this.still=null;this.late=false;
 }
 open(c,context){
  this.serial++;
  const own=context instanceof Moment;this.context=context;this.c=c;this.v=context.v;this.frozen=(own?context.sample:context.sampleV)||null;this.past=(own?context.accepted:context.acceptedV)||null;this.prior=context.prior||NOTHING;this.dc=context.dc;this.late=own&&context.late&&this.past!==null;this.physical=context.physical===true;this.temperature=context.temperature??27;
  this.wires=this.feeds=this.links=this.guards=this.decisions=this.junctions=0;this.left=null;this.told=null;this.show=null;this.notes=null;this.voltage=ACROSS;this.currentPin=0;this.steady=0;this.partial=false;this.unchanged=false;this.still=null;return this;
 }
 /** Whether it puts the same in the equations, and in the same order, as another answer of the same part. */
 puts(other){
  const {wires,feeds,links}=this;if(wires!==other.wires||feeds!==other.feeds||links!==other.links)return false;
  for(let i=0;i<2*wires;i++)if(this.wirePins[i]!==other.wirePins[i]||!Object.is(this.wireValues[i],other.wireValues[i]))return false;
  for(let i=0;i<feeds;i++)if(this.feedPins[2*i]!==other.feedPins[2*i]||this.feedPins[2*i+1]!==other.feedPins[2*i+1]||!Object.is(this.feedValues[i],other.feedValues[i]))return false;
  for(let i=0;i<links;i++)if(!Object.is(this.linkValues[i],other.linkValues[i])||this.linkPins[4*i]!==other.linkPins[4*i]||this.linkPins[4*i+1]!==other.linkPins[4*i+1]||this.linkPins[4*i+2]!==other.linkPins[4*i+2]||this.linkPins[4*i+3]!==other.linkPins[4*i+3])return false;
  return true;
 }
 get dt(){return this.context.dt;}
 get time(){return this.context.time;}
 get holdSequential(){return this.context.holdSequential===true;}
 get sampleV(){return this.context.sampleV||null;}
 get acceptedV(){return this.context.acceptedV||null;}
 /** Whether only what enters the equations will be used: the rest does not have to be worked out. */
 get brief(){return this.context.brief===true;}
 get next(){return this.left===null?(this.left={...this.prior}):this.left;}
 set next(state){this.left=state;}
 get meta(){if(this.told===null)this.told=this.show===null?{}:this.show();return this.told;}
 set meta(value){this.told=value;}
 at(i){return i<0?0:this.v[i]||0;}
 diff(p,n){return this.at(p)-this.at(n);}
 branch(p,n,g,emf=0){
  const k=this.wires++,q=2*k;if(q===this.wirePins.length){this.wirePins=longer(this.wirePins);this.wireValues=longer(this.wireValues);this.wireSlots=longer(this.wireSlots);}
  const pins=this.wirePins,values=this.wireValues;if(pins[q]!==p||pins[q+1]!==n){pins[q]=p;pins[q+1]=n;if(this.placedWires>k)this.placedWires=k;}
  values[q]=g;values[q+1]=emf;return g*(this.diff(p,n)-emf);
 }
 resistor(p,n,resistance){return this.branch(p,n,1/resistance);}
 // Supply current of a chip. In the last ten millivolts it fades with the voltage: a constant current that
 // switches on at zero leaves no steady solution for a rail that is starting, or without ground.
 // One that is off, or upside down, takes nothing but a leak.
 consume(p,n,current,powered=true){if(!(current>0))return 0;if(!powered||this.compare(LESS|LAWFUL,p,n,-1,0))return this.resistor(p,n,1e9);return this.compare(LESS|LAWFUL,p,n,-1,.01)?this.resistor(p,n,.01/current):this.current(p,n,current);}
 /** An output that only takes current, down to a voltage of its own: with less than that across it, it lets go. `on` is whether it is asked to. */
 sink(p,n,resistance,level,on=true){
  const state=this.follow(last=>!on?0:last>0&&this.diff(p,n)<level*(1-1e-9)?2:1);return state===1?this.branch(p,n,1/resistance,level):this.branch(p,n,1e-9);
 }
 current(p,n,current){
  const k=this.feeds++,q=2*k;if(q===this.feedPins.length){this.feedPins=longer(this.feedPins);this.feedValues=longer(this.feedValues);}
  this.feedPins[q]=p;this.feedPins[q+1]=n;this.feedValues[k]=current;return current;
 }
 coupled(p,n,cp,cn,g){
  const k=this.links++,q=4*k;if(q===this.linkPins.length){this.linkPins=longer(this.linkPins);this.linkValues=longer(this.linkValues);this.linkSlots=longer(this.linkSlots);}
  const pins=this.linkPins;if(pins[q]!==p||pins[q+1]!==n||pins[q+2]!==cp||pins[q+3]!==cn){pins[q]=p;pins[q+1]=n;pins[q+2]=cp;pins[q+3]=cn;if(this.placedLinks>k)this.placedLinks=k;}
  this.linkValues[k]=g;return g*this.diff(cp,cn);
 }
 // The law of the next junction. A model asks for them always in the same order.
 law(threshold,resistance){
  const k=this.junctions++,at=(LAW+3)*k;if(this.laws===null)this.laws=new Float64Array(4*(LAW+3));else if(at===this.laws.length)this.laws=longer(this.laws);
  const laws=this.laws,own=at+LAW;if(laws[own]!==threshold||laws[own+1]!==resistance||laws[own+2]!==this.temperature){setLaw(laws,at,diodeParameters({forwardVoltage:threshold,seriesResistance:resistance,temperature:this.temperature,...diodeFamilies.generic}));laws[own]=threshold;laws[own+1]=resistance;laws[own+2]=this.temperature;}
  return at;
 }
 // With a transit time the diode keeps its charge under `key` from one step to the next.
 diode(p,n,threshold=.7,resistance=.5,transit=0,key='charge'){
  const value=this.diff(p,n);
  if(!this.physical){const on=this.compare(LAWFUL,p,n,-1,threshold);return this.branch(p,n,on?1/resistance:1e-10,on?threshold:0);}
  const at=this.law(threshold,resistance);
  if(transit>0&&!this.dc){const {dt}=this;setCharge(this.laws,at,transit,1/dt,-(this.prior[key]||0)/dt);chargedInto(out,this.laws,at,value);this.next[key]=out[2];}
  else{diodeInto(out,this.laws,at,value);if(transit>0)this.next[key]=out[0];}
  return this.branch(p,n,out[1],value-out[0]/out[1]);
 }
 // Current of a junction and its slope at the present voltage, for what amplifies that current.
 junction(p,n,threshold,resistance){
  const value=this.diff(p,n);if(this.physical){diodeInto(out,this.laws,this.law(threshold,resistance),value);return {value,current:out[0],conductance:out[1]};}
  return value>threshold?{value,current:(value-threshold)/resistance,conductance:1/resistance}:{value,current:0,conductance:0};
 }
 /** What follows `target` with a delay of first order: how much of the present value counts in this step, and what is left of the past one. */
 lag(time,key){const share=this.dc||!(time>0)?1:-Math.expm1(-this.dt/time);return {share,rest:(this.prior[key]||0)*(1-share)};}
 input(pin,ground=-1,resistance=1e9){return this.resistor(pin,ground,resistance);}
 output(pin,ground,value,supply=null,resistance=50){const i=this.branch(pin,ground,1/resistance,value);if(supply!==null)this.current(supply,ground,Math.max(0,-i));return i;}
 // A comparison between the voltage from `a` to `b` and a limit, which may be a share of that from `supply` to `b`.
 // In a step without a solution where every part agrees with the present voltages, they all decide on those of the last one.
 compare(kind,a,b,supply,limit){
  if(this.late&&!(kind&LAWFUL)&&!(kind&FROZEN&&this.frozen!==null))kind=kind&~FROZEN|ACCEPTED;
  const v=(kind&FROZEN?this.frozen:kind&ACCEPTED?this.past:null)||this.v,low=b<0?0:v[b]||0,left=(a<0?0:v[a]||0)-low;let right=limit;
  if(kind&SHARE){let rail=(supply<0?0:v[supply]||0)-low;if(kind&POSITIVE&&!(rail>0))rail=0;right=rail*limit;}
  const yes=kind&LESS?left<right:left>right,k=this.guards++,q=5*k;if(k===this.guardValues.length){this.guardPins=longer(this.guardPins);this.guardValues=longer(this.guardValues);}
  const pins=this.guardPins;pins[q]=kind;pins[q+1]=this.nodeOf(a);pins[q+2]=this.nodeOf(b);pins[q+3]=this.nodeOf(supply);pins[q+4]=yes?1:0;this.guardValues[k]=limit;return yes;
 }
 nodeOf(pin){const {nodes}=this;return nodes!==null&&pin>=0&&pin<nodes.length?nodes[pin]:this.ground;}
 over(a,b,limit){return this.compare(0,a,b,-1,limit);}
 under(a,b,limit){return this.compare(LESS,a,b,-1,limit);}
 /** Against a share of the supply; one that is upside down counts as zero. */
 overRail(a,b,supply,share){return this.compare(SHARE|POSITIVE,a,b,supply,share);}
 underRail(a,b,supply,share){return this.compare(SHARE|POSITIVE|LESS,a,b,supply,share);}
 overSpan(a,b,supply,share){return this.compare(SHARE,a,b,supply,share);}
 underSpan(a,b,supply,share){return this.compare(SHARE|LESS,a,b,supply,share);}
 /** The same, on the voltages frozen for the clocked parts, or on the present ones if there are none. */
 saw(a,b,limit){return this.compare(FROZEN,a,b,-1,limit);}
 sawRail(a,b,supply,share){return this.compare(FROZEN|SHARE|POSITIVE,a,b,supply,share);}
 sawSpan(a,b,supply,share){return this.compare(FROZEN|SHARE,a,b,supply,share);}
 sawBelowSpan(a,b,supply,share){return this.compare(FROZEN|SHARE|LESS,a,b,supply,share);}
 /** And on those of the last accepted step. */
 was(a,b,limit){return this.compare(ACCEPTED,a,b,-1,limit);}
 wasBelowSpan(a,b,supply,share){return this.compare(ACCEPTED|SHARE|LESS,a,b,supply,share);}
 /** Any other decision, as a function of the present voltages. */
 decide(choose){const k=this.decisions++,answer=choose();this.decided[k]=choose;this.answers[k]=answer;return answer;}
 /** A decision that also depends on the one before it: the voltages that a stage left are those of its own law, and only there does it
  * show whether it was the right one. `choose` gets that one, or nothing the first time. */
 follow(choose){let last=this.answers[this.decisions];return this.decide(()=>last=choose(last));}
 /** Whether every comparison gives the same at the voltages `x`, the frozen ones `y` and the accepted ones `z`. */
 holds(ix,x,y,z){
  const {guards,guardPins,guardValues}=this;
  for(let k=0,q=0;k<guards;k++,q+=5){
   const kind=guardPins[q],v=kind&FROZEN&&y!==null?y:kind&ACCEPTED?z:x,low=v[guardPins[q+2]],left=v[guardPins[q+1]]-low;let right=guardValues[k];
   if(kind&SHARE){let rail=v[guardPins[q+3]]-low;if(kind&POSITIVE&&!(rail>0))rail=0;right*=rail;}
   if((kind&LESS?left<right:left>right)!==(guardPins[q+4]===1))return false;
  }
  if(this.decisions===0)return true;
  const {v}=this;for(let i=0;i<v.length;i++)v[i]=x[ix[i]]+0;
  for(let k=0;k<this.decisions;k++)if(this.decided[k]()!==this.answers[k])return false;return true;
 }
 // The lists as objects, for whoever looks at a single answer.
 get branches(){return Array.from({length:this.wires},(_,k)=>({p:this.wirePins[2*k],n:this.wirePins[2*k+1],g:this.wireValues[2*k],emf:this.wireValues[2*k+1]}));}
 get currents(){return Array.from({length:this.feeds},(_,k)=>({p:this.feedPins[2*k],n:this.feedPins[2*k+1],current:this.feedValues[k]}));}
 get couplings(){return Array.from({length:this.links},(_,k)=>({p:this.linkPins[4*k],n:this.linkPins[4*k+1],cp:this.linkPins[4*k+2],cn:this.linkPins[4*k+3],g:this.linkValues[k]}));}
 describe(steady=0){this.steady=steady;return this;}
}
/** The answer that a model fills in: that of the part that asks, or a new one. */
export const answer=(c,context)=>(context.device||new Device()).open(c,context);
