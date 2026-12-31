// A circuit as lists of numbers.
//
// The equations of a circuit are put together and solved several times in every step, and its parts are read at
// the end of each one. Here each basic part is a few numbers in lists: the nodes it joins, how it enters the
// equations and what it measured. Parts with a model of their own answer with branches, currents and couplings.
//
// The order of the parts is that of the drawing, and so is that of every sum: another order would change the
// last digit of the results. The reference is one more node, the last one: its voltage is always 0, and what
// is added to it is never read.
import {resistance} from './controls.mjs';
import {gateTypes} from './catalog.mjs';
import {Wear} from './ratings.mjs';
import {Charges} from './charges.mjs';
import {boardSpecs} from './mcu-board.mjs';
import {builderOf} from './extended-models.mjs';
import {Moment,NOTHING} from './device-core.mjs';
import {copyData,sameData} from './values.mjs';
import {sourceLevel} from './sources.mjs';
import {disturbance} from './interference.mjs';
import {LAW,setLaw,setCharge,diodeInto,chargedInto,saturatedCurrent,fluxOf,bjtEvaluate,mosEvaluate,junctionLimit,criticalVoltage,forwardLaw,reverseLaw,bipolarLaw,channelLaw,bodyLaw,hasBody,BODY} from './semiconductors.mjs';

export const voltageTypes=['dc','battery','ac','pulse','clock','logic','ammeter','funcgen','pwl',...gateTypes,'opamp','comparator'];
// Basic devices are worked out below. Avoid allocating extended-model contexts and dispatching unrelated
// builders for them.
export const basicTypes=new Set([...voltageTypes,'block','resistor','ldr','thermistor','fuse','lamp','pot','switch','button','capacitor','electrolytic','inductor','current','diode','schottky','led','zener','npn','pnp','nmos','pmos','voltmeter','ground','probe','netlabel','note','kicadpart','emi']);
// Keeps a net held only by parts with no model from floating.
const OPEN_PART=1e-9;
// How a stamp enters the equations, and what changes a conductance from one step to the next.
const CONDUCT=1,CURRENT=2,CORE=3,DIODE=4,ZENER=5,BJT=6,MOS=7,MODEL=8,BROKEN=9;
const OPEN=0,AMPLIFYING=1,CLOSED=2; // an ideal transistor
const IDEAL_BODY=10; // the body diode of an ideal MOSFET, in siemens: as its channel at most
const FIXED=0,CABLE=1,CAPACITOR=2,COIL=3,NOISE=4;
const HOLD=1e6; // what keeps a capacitor at its first voltage while the rest of the circuit settles, in siemens
// How a part is read.
const IDLE=0,RESISTANCE=1,SWITCH=2,SUPPLY=3,SOURCE=4,CAPACITY=5,WINDING=6,RECTIFIER=7,REGULATOR=8,LOGIC=9,GATE=10,DIVIDER=11,BIPOLAR=12,CHANNEL=13,OUTSIDE=14,CHIP=15,BLOCK=16; // up to REGULATOR, one current from the first terminal to the second
const readAs=new Map(Object.entries({resistor:RESISTANCE,ldr:RESISTANCE,thermistor:RESISTANCE,fuse:RESISTANCE,lamp:RESISTANCE,switch:SWITCH,button:SWITCH,current:SOURCE,logic:LOGIC,capacitor:CAPACITY,electrolytic:CAPACITY,inductor:WINDING,diode:RECTIFIER,schottky:RECTIFIER,led:RECTIFIER,zener:REGULATOR,pot:DIVIDER,npn:BIPOLAR,pnp:BIPOLAR,nmos:CHANNEL,pmos:CHANNEL,emi:OUTSIDE,block:BLOCK,opamp:GATE,comparator:GATE}));
for(const type of gateTypes)readAs.set(type,GATE);
for(const type of voltageTypes)if(!readAs.has(type))readAs.set(type,SUPPLY);
/** How much of a potentiometer is on the side of its first terminal. */
export const share=c=>Math.max(.001,Math.min(.999,c.position??.5));
const out=new Float64Array(3);
const alike=(a,b)=>a===b&&(a!==0||Object.is(a,b));
const samePins=(v,ix,x)=>{for(let i=0;i<ix.length;i++)if(v[i]!==x[ix[i]])return false;return true;};
const pinsAt=(ix,x,v=new Array(ix.length))=>{for(let i=0;i<ix.length;i++)v[i]=x[ix[i]]+0;return v;};

// How many rounds decide whether to follow the voltages, how many go by before trying again, and how much of the
// circuit may move.
const TRIAL=32,REST=4096,BUSY=.1;
// Below this conductance, in siemens, a branch only says at what voltage a floating part of the circuit stands.
const WEAK=1e-8;
// The parts that heat up, and as far as they go: past this, silicon is not one any more.
const HEATED=new Set([RECTIFIER,REGULATOR,BIPOLAR,CHANNEL]),HOTTEST=300;

export class FlatCircuit{
 /** `parts` brings, for each component, what the engine knows about it; `outside` says what comes from the outside. */
 constructor({parts,nodes,sources,linear,physical,temperature,vt,integration,adaptive,faults,limits,followsEdges,energized,warnings,moments=null,tolerance,heating=false}){
  const n=parts.length,ground=linear.size,list=pick=>Int32Array.from(parts,pick);
  Object.assign(this,{parts,nodes,sources,linear,ground,physical,temperature,vt,adaptive,faults,followsEdges,energized,warnings});
  this.b=new Float64Array(ground+1);this.previous=new Float64Array(ground+1);
  this.rooms=[0,1,2].map(()=>new Float64Array(ground+1));this.held=new Float64Array(ground+1);
  this.time=this.dt=0;this.dc=true;this.hold=false;this.sample=null;this.era=0;this.restarted=true;
  this.scale=1;this.stray=0;this.shunt=0;this.trial=null;
  parts.forEach((part,i)=>{part.index=i;part.ix=part.ns.map(node=>node<0?ground:node);part.state=undefined;part.next=undefined;part.model=null;if(part.extended){part.age=-1;part.read={device:null,serial:-1,turn:-1};part.accepted=part.ix.map(()=>0);part.revision=0;part.moments=moments?.get(i)||[0,1].map(()=>new Moment(part.ix));moments?.set(i,part.moments);for(const m of part.moments)m.start(part,temperature,followsEdges,ground);part.build=null;}});
  const pin=k=>list(p=>p.ix[k]??ground);this.first=pin(0);this.second=pin(1);this.third=pin(2);
  this.reads=Uint8Array.from(parts,p=>p.extended?CHIP:readAs.get(p.c.type)??IDLE);
  // What each part keeps from one step to the next.
  const ids=[],keep=id=>ids.push(id)-1,none=-1;
  this.charge=list(p=>['capacitor','electrolytic','inductor'].includes(p.c.type)?keep(p.c.id):p.delay?keep(p.c.id+'#d'):p.transit&&(['diode','schottky','led','zener'].includes(p.c.type)||p.body)?keep(p.c.id+'#q'):none);
  this.forward=list(p=>p.stores&&p.c.transitTime>0?keep(p.c.id+'#f'):none);this.reverse=list(p=>p.stores&&p.c.reverseTransitTime>0?keep(p.c.id+'#r'):none);
  // Constant junction capacitances of the commercial part models.
  this.parasitics=parts.filter(p=>p.c.type==='crystal').map(p=>({id:p.c.id+'#c0',part:p,a:0,b:1,value:p.c.parallelCapacitance??3e-12})).concat(physical?parts.flatMap(p=>{const {c}=p,cap=(suffix,a,b,value)=>value>0?[{id:c.id+'#'+suffix,part:p,a,b,value}]:[];if(['diode','schottky','led','zener'].includes(c.type))return cap('j',0,1,c.junctionCapacitance);if(['npn','pnp'].includes(c.type))return [...cap('be',1,2,c.cje),...cap('bc',1,0,c.cjc)];if(['nmos','pmos'].includes(c.type))return [...cap('gs',1,2,c.cgs),...cap('gd',1,0,c.cgd)];return [];}):[]);
  for(const j of this.parasitics)j.charge=keep(j.id);
  this.leaky=new Set(this.parasitics.map(j=>j.part));
  this.charges=new Charges(ids,integration,adaptive,tolerance);
  // The laws of the junctions: a zener has one for each direction.
  this.laws=new Float64Array(2*LAW*n);this.known=new Map();
  this.charged=parts.filter(p=>p.transit&&this.charge[p.index]>=0&&[RECTIFIER,REGULATOR,CHANNEL].includes(this.reads[p.index]));
  for(const part of parts){
   const {c}=part;part.sign=c.type==='pnp'||c.type==='pmos'?-1:1;part.slots=null;part.vbe=.6;part.vbc=0;this.setLaws(part,temperature);
  }
  // The parts whose law moves with their own temperature: how much each watt heats them, how long they take, and how far they are
  // from the air. `used` is the one that their law has.
  this.hot=heating&&physical?parts.filter(p=>HEATED.has(this.reads[p.index])).flatMap(part=>{const q=limits[part.index],each=Math.min((q.maxTemperature-25)/q.maxPower,part.c.type==='led'?350:Infinity);return each>0&&Number.isFinite(each)?[{part,each,time:q.thermalTime||1,rise:0,used:0,energy:0,span:0}]:[];}):[];
  this.bipolars=parts.filter(p=>this.reads[p.index]===BIPOLAR);this.chips=parts.filter(p=>p.extended);
  // Each source is one more unknown: its current.
  this.unknown=new Int32Array(n).fill(-1);this.level=new Float64Array(sources.length);this.sourceSlots=new Int32Array(4*sources.length).fill(-1);
  this.supplies=sources.map((c,i)=>{const part=parts.find(p=>p.c===c),gate=gateTypes.includes(c.type),amplifier=['opamp','comparator'].includes(c.type);this.unknown[part.index]=nodes+i;return {c,part,gate,amplifier,p:gate?part.ix.at(-1):amplifier?part.ix[2]:c.type==='logic'?part.ix[1]:part.ix[0],n:gate||amplifier?ground:c.type==='logic'?part.ix[0]:part.ix[1]??ground};});
  // Which chips are at each node, and how many times what each one sees has changed: now, in the frozen
  // voltages and in those of the last accepted step. A chip that sees the same as before does not have to be looked at again.
  this.around=Array.from({length:ground},()=>[]);for(const part of this.chips)for(const node of new Set(part.ix))if(node<ground)this.around[node].push(part.index);
  this.seen=new Float64Array(ground);this.turns=new Float64Array(n);this.colds=new Float64Array(n);this.ages=new Float64Array(n);
  this.watching=true;this.looks=this.moves=0; // whether that is worth it, and what tells
  // What each part measured.
  this.flowAt=new Int32Array(n);let pins=0;for(let i=0;i<n;i++){this.flowAt[i]=pins;pins+=parts[i].ix.length;}
  // What goes into each terminal of a block is what its parts take there; those of an inner block go first.
  const placeOf=new Map(parts.map((p,i)=>[p.c.id,i]));this.blocks=parts.filter(p=>p.c.taps).map(part=>({part,depth:part.c.id.split('/').length,members:parts.flatMap((p,i)=>p.c.within===part.c.id?[i]:[]),taps:Int32Array.from(part.c.taps.flatMap(([id,terminal,port])=>[this.flowAt[placeOf.get(id)]+terminal,port]))})).sort((a,b)=>b.depth-a.depth);
  this.flows=new Float64Array(pins);this.volts=new Float64Array(n);this.amps=new Float64Array(n);this.watts=new Float64Array(n);this.back=new Float64Array(n);
  this.wear=new Wear(parts.map(p=>p.c),limits,faults);
  // The answers in the equations as they are now, and whether these still say what was put in them.
  this.answers=[];this.standing=false;this.stamped={scale:1,shunt:0};
  this.exposed=new Set();this.entries=[];this.noises=[];this.jumps=[];
  this.arranged=false;this.islands=null;this.late=false;
 }
 /** What a junction or a channel does at a temperature. */
 setLaws(part,celsius){
  const {c,index,onResistance}=part,{laws,known}=this;
  const lawOf=work=>{const id=(work===reverseLaw?'r|':'f|')+c.type+'|'+c.value+'|'+onResistance+'|'+(c.saturationCurrent||0)+'|'+(c.ideality||0)+'|'+(c.seriesResistance||0)+'|'+celsius;let law=known.get(id);if(!law){if(known.size>4096)known.clear();known.set(id,law=work(c,onResistance,celsius));}return law;};
  if(['npn','pnp'].includes(c.type)){part.law=bipolarLaw(c,celsius);part.critical=criticalVoltage(part.law.saturation,part.law.vt);}
  else if(['nmos','pmos'].includes(c.type)){part.law=channelLaw(c,celsius);if(part.body&&this.physical)setLaw(laws,2*LAW*index,bodyLaw(c,celsius));}
  else if(!this.physical)return;
  else if(['diode','schottky','led'].includes(c.type))setLaw(laws,2*LAW*index,lawOf(forwardLaw));
  else if(c.type==='zener'){setLaw(laws,2*LAW*index,lawOf(forwardLaw));setLaw(laws,2*LAW*index+LAW,lawOf(reverseLaw));}
 }
 // ---- The heat of each part ----
 /** Each part goes towards the temperature that its power asks for, and its law follows it. */
 warm(dt){
  for(const h of this.hot){
   const power=Math.max(0,this.watts[h.part.index]),aim=power*h.each;h.rise=aim+(h.rise-aim)*Math.exp(-dt/h.time);h.energy+=power*dt;h.span+=dt;
   if(Math.abs(h.rise-h.used)>.1)this.heatTo(h,h.rise);
  }
 }
 /** At rest there is time for all of it. Returns whether something is still far from its place. */
 warmAtRest(){
  let far=false;for(const h of this.hot){const power=Math.max(0,this.watts[h.part.index]),aim=Math.min(power*h.each,HOTTEST-this.temperature);h.energy=power;h.span=1;if(Math.abs(aim-h.rise)>.02){far=true;this.heatTo(h,h.rise+.6*(aim-h.rise));}}return far;
 }
 heatTo(h,rise){h.rise=h.used=Math.min(rise,HOTTEST-this.temperature);this.setLaws(h.part,this.temperature+h.rise);}
 /** What another capture needs to go on from this one, and back. */
 warmth(){return Object.fromEntries(this.hot.map(h=>[h.part.c.id,h.rise]));}
 warmFrom(saved){for(const h of this.hot)if(Number.isFinite(saved[h.part.c.id]))this.heatTo(h,saved[h.part.c.id]);}
 /** The noises that come from outside: where each one enters, and along which cables. */
 expose(noises,entries,cables){this.noises=noises;this.entries=entries;this.exposed=new Set(cables.map(({part})=>part));this.arranged=false;}
 broken(i){return this.faults&&this.wear.failed[i]!==0;}
 // Writes how each part enters the equations. It changes when one breaks, and from rest to motion.
 arrange(){
  let owner=-1;const {parts,ground,dc,charge}=this,ops=[],conduct=(p,n,g,rule=FIXED,index=-1,what=null)=>ops.push({kind:CONDUCT,p,n,z:ground,g,rule,index,what,owner});
  for(const part of parts){
   const {c,ix,index}=part,[p=ground,n=ground,z=ground]=ix,plain=kind=>ops.push({kind,p,n,z,g:0,rule:FIXED,index,what:part,owner});owner=index;part.slots=null;
   if(this.broken(index)){plain(BROKEN);continue;}
   switch(this.reads[index]){
    case CHIP:plain(MODEL);break;
    case RESISTANCE:conduct(p,n,1/part.resistance,this.exposed.has(part)?CABLE:FIXED,index,part);break;
    case DIVIDER:conduct(p,z,1/(c.value*share(c)));conduct(z,n,1/(c.value*(1-share(c))));break;
    case SWITCH:conduct(p,n,c.value?1000:1e-12);break;
    case CAPACITY:if(!dc)conduct(p,n,0,CAPACITOR,charge[index],part);else if(part.held!==null){conduct(p,n,HOLD);ops.at(-1).j=-HOLD*part.held;if(part.level!==null&&n!==ground){conduct(n,ground,HOLD);ops.at(-1).j=-HOLD*part.level;}}break;
    case WINDING:if(dc)conduct(p,n,part.winding?1/part.winding:1e6);else if(part.core)plain(CORE);else conduct(p,n,0,COIL,charge[index],part);break;
    case SOURCE:plain(CURRENT);break;
    case RECTIFIER:plain(DIODE);break;
    case REGULATOR:plain(ZENER);break;
    case BIPOLAR:plain(BJT);break;
    case CHANNEL:plain(MOS);break;
    case OUTSIDE:conduct(p,ground,1e-12);break;
    default:if(c.type==='voltmeter')conduct(p,n,1e-12);else if(c.type==='kicadpart')for(const node of ix)conduct(node,ground,OPEN_PART);
   }
  }
  owner=-1;
  if(!dc){
   for(const j of this.parasitics)if(!this.broken(j.part.index))conduct(j.part.ix[j.a],j.part.ix[j.b],0,CAPACITOR,j.charge,{c:j,esr:0});
   for(const e of this.entries)conduct(e.node,ground,0,NOISE,e.index,e);
  }
  const list=pick=>Int32Array.from(ops,pick);
  this.kind=Uint8Array.from(ops,o=>o.kind);this.opP=list(o=>o.p);this.opN=list(o=>o.n);this.opZ=list(o=>o.z);this.who=list(o=>o.index);this.owner=list(o=>o.owner);
  this.g=Float64Array.from(ops,o=>o.g);this.j=Float64Array.from(ops,o=>o.j||0);this.slots=new Int32Array(4*ops.length).fill(-1);
  this.moving=ops.flatMap((o,at)=>o.rule===FIXED?[]:[{at,rule:o.rule,index:o.index,what:o.what}]);
  this.asked=ops.flatMap((o,at)=>o.kind===MODEL?[at]:[]);this.bends=ops.flatMap((o,at)=>o.kind===DIODE?[at]:[]);this.answers=new Array(ops.length).fill(null);this.standing=false;
  // The rest depends on the voltages in ways that are not worth comparing.
  this.switches=ops.flatMap((o,at)=>o.kind===BJT&&!this.physical?[at]:[]);this.regions=new Uint8Array(ops.length);
  this.comparable=!ops.some(o=>[CORE,ZENER,MOS,BROKEN].includes(o.kind)||o.kind===BJT&&this.physical)&&!this.supplies.some(s=>s.amplifier||this.broken(s.part.index));
  this.arranged=true;if(this.islands!==null)this.islands.stale=true;
 }
 /** Starts a step: whatever stays the same while it is being solved. */
 begin(time,dc,dt,restart){
  if(dc!==this.dc||!this.arranged){this.dc=dc;this.arrange();}
  this.time=time;this.dt=dt;this.restarted=restart;
  const {charges,g,j,laws,level,supplies,charge}=this;
  if(!dc){
   charges.begin(dt,restart);const {alpha,beta}=charges;
   for(const {at,rule,index,what}of this.moving){
    if(rule===CAPACITOR){const {c,esr}=what,part=esr?1/(1+alpha[index]*c.value*esr):1;this.put(g,at,c.value*alpha[index]*part);this.put(j,at,c.value*beta[index]*part);}
    else if(rule===COIL){const L=what.c.value;if(what.winding){this.put(g,at,1/(L*alpha[index]+what.winding));this.put(j,at,-L*beta[index]*g[at]);}else{this.put(g,at,1/(L*alpha[index]));this.put(j,at,-beta[index]/alpha[index]);}}
    else if(rule===CABLE)this.put(j,at,what.emf?-what.emf/what.resistance:0);
    else {const each=what.value/dt;this.put(g,at,each);this.put(j,at,-each*(this.previous[what.node]+this.jumps[index]));}
   }
   for(const {index,transit}of this.charged)setCharge(laws,2*LAW*index,transit,alpha[charge[index]],beta[charge[index]]);
  }
  for(let i=0;i<supplies.length;i++){const s=supplies[i];if(!s.gate&&!s.amplifier)this.put(level,i,sourceLevel(s.c,time,dc));}
 }
 put(list,at,value){if(this.standing&&!alike(list[at],value))this.standing=false;list[at]=value;}
 /** An array for the next approximation, different from the two that are still in use. */
 room(x=null,older=null){for(const r of this.rooms)if(r!==x&&r!==older)return r;}
 /** The solution becomes the starting point of the next step. */
 accept(x){if(this.watching)this.follow(this.previous,x,this.ages);else{this.previous.set(x);this.outdate(this.ages);}this.era++;}
 /** Whether the parts decide on the voltages of the last accepted step instead of the present ones. */
 decideLate(late){if(late===this.late)return;this.late=late;this.standing=false;for(const {moments}of this.parts)if(moments)for(const q of moments){q.late=late;q.good=false;}}
 forgetJunctions(){for(const part of this.bipolars){part.vbe=.6;part.vbc=0;}}
 // The four places of a conductance between two nodes.
 place(at,p,n,slots=this.slots){const {linear}=this;slots[at]=linear.slot(p,p);slots[at+1]=linear.slot(n,n);slots[at+2]=linear.slot(p,n);slots[at+3]=linear.slot(n,p);}
 conduct(p,n,g){const {linear}=this,V=linear.values;V[linear.slot(p,p)]+=g;V[linear.slot(n,n)]+=g;V[linear.slot(p,n)]-=g;V[linear.slot(n,p)]-=g;}
 /** Takes the voltages that the chips will be asked about. */
 look(x){
  if(!this.watching){if(++this.looks<REST)return;this.watching=true;this.looks=this.moves=0;this.outdate(this.turns);this.outdate(this.colds);}
  this.moves+=this.follow(this.seen,x,this.turns);
  if(++this.looks<TRIAL)return;
  // Where nearly every voltage moves all the time, as in an analog circuit, following them only takes time.
  if(this.moves>BUSY*this.looks*this.ground)this.watching=this.standing=false;
  this.looks=this.moves=0;this.linear.remembers=this.watching;
 }
 outdate(count){for(const {index}of this.chips)count[index]++;}
 /** Keeps the voltages that the clocked parts see while the rest settles. */
 freeze(x){
  if(this.watching)this.follow(this.held,x,this.colds);else this.held.set(x);
  this.sample=this.held;this.hold=false;
 }
 follow(known,x,count){
  const {around,ground}=this;let moved=0;
  for(let i=0;i<ground;i++)if(x[i]!==known[i]||x[i]===0&&!Object.is(x[i],known[i])){known[i]=x[i];moved++;const near=around[i];for(let q=0;q<near.length;q++)count[near[q]]++;}
  return moved;
 }
 // Whether an answer was already found good for exactly what the part sees.
 knows(part,q,frozen,brief){
  const {index,state}=part,{device}=q,{steady}=device;
  if(q.turn!==this.turns[index]||q.cold!==(frozen===null?-1:this.colds[index])||q.checked!==part.revision||q.state!==state||q.dc!==this.dc||q.phased&&q.held!==this.hold||q.timed&&!(q.clock===this.time&&q.span===this.dt))return false;
  if(steady===0)return brief||!device.partial;
  return brief||steady===2;
 }
 // Notes that an answer is good for what the part sees.
 note(part,q,frozen){const {index}=part;q.turn=this.turns[index];q.cold=frozen===null?-1:this.colds[index];q.checked=part.revision;}
 // The model of a part at the voltages `x`. `brief` asks only for what enters the equations.
 //
 // A model answers the same to the same: from one iteration to the next, and often from one step to the next,
 // most chips see nothing new, or nothing that takes them to another part of their law. One answer is kept for
 // each of the two phases of a step.
 ask(part,x,brief){
  const {ix,moments,accepted,state}=part,{hold,previous}=this,frozen=this.sample!==null&&part.sampled?this.sample:null;
  if(part.age!==this.ages[part.index]){part.age=this.ages[part.index];if(!samePins(accepted,ix,previous)){pinsAt(ix,previous,accepted);part.revision++;}}
  const q=moments[hold?1:0],other=moments[hold?0:1];
  if(this.watching){if(q.good&&this.serves(part,q,x,frozen,brief))return q.device;if(other.good&&this.serves(part,other,x,frozen,brief))return other.device;}
  else{if(q.good&&this.repeats(part,q,x,frozen,brief))return q.device;if(other.good&&this.repeats(part,other,x,frozen,brief))return other.device;}
  pinsAt(ix,x,q.v);q.good=false;q.dc=this.dc;q.state=state;q.prior=state||NOTHING;q.clock=this.time;q.span=this.dt;q.held=hold;q.accepted=accepted;q.revision=part.revision;
  q.sample=frozen===null?null:pinsAt(ix,frozen,q.frozen);q.timed=q.phased=q.sampled=q.looked=false;q.brief=brief;q.poweredCircuit=part.meter&&this.energized(part.c,this.time,this.dc,x);
  if(part.build===null){const build=builderOf(part.c.type),model=build(part.c,q);part.build=builderOf(part.c.type);q.good=!part.meter;this.note(part,q,frozen);return model;}
  const model=part.build(part.c,q);
  // The voltage of a live net reaches an ohmmeter from outside its terminals.
  q.good=!part.meter;this.note(part,q,frozen);return model;
 }
 serves(part,q,x,frozen,brief){
  if(this.knows(part,q,frozen,brief)){
   const {device}=q;if(device.steady===1){if(device.decisions>0)device.partial=true;}else if(device.steady===2&&!brief){pinsAt(part.ix,x,q.v);if(device.show!==null)device.told=null;}
   return true;
  }
  if(!this.repeats(part,q,x,frozen,brief))return false;
  this.note(part,q,frozen);return true;
 }
 repeats(part,q,x,frozen,brief){
  if(q.dc!==this.dc||q.phased&&q.held!==this.hold)return false;
  const {ix}=part,{device}=q;
  if(q.state!==part.state||q.timed&&!(q.clock===this.time&&q.span===this.dt)||q.looked&&q.revision!==part.revision||q.sampled&&(frozen===null?q.sample!==null:q.sample===null||!samePins(q.sample,ix,frozen)))return device.still!==null&&this.renews(part,q,x,frozen);
  if(device.steady>0&&(brief||device.steady===2)){
   const same=device.holds(ix,x,frozen,this.previous);
   // Its decisions have looked at the new voltages: what it shows and what it keeps are still those of others.
   if(device.steady===1){if(device.decisions>0)device.partial=true;}else if(same&&!brief){pinsAt(ix,x,q.v);if(device.show!==null)device.told=null;}
   return same;
  }
  return (brief||!device.partial)&&samePins(q.v,ix,x);
 }
 // Takes an answer to another moment, if the model says that there it would be the same.
 renews(part,q,x,frozen){
  const {ix,state}=part,{device}=q;if((frozen===null)!==(q.sample===null)||!device.holds(ix,x,frozen,this.previous))return false;
  q.good=false;pinsAt(ix,x,q.v);if(frozen!==null)pinsAt(ix,frozen,q.frozen);
  q.state=state;q.prior=device.prior=state||NOTHING;q.clock=this.time;q.span=this.dt;q.revision=part.revision;device.told=null;
  return q.good=device.still();
 }
 // The straight line that a diode is around the voltages `x`. Returns whether it is another one.
 bend(o,x){
  const {opP,opN,who,g,j,parts,laws,physical,dc,trial,charge}=this,i=who[o],v=trial!==null&&trial[i]===trial[i]?trial[i]:x[opP[o]]-x[opN[o]];let G,J;
  if(physical){if(charge[i]>=0&&!dc)chargedInto(out,laws,2*LAW*i,v);else diodeInto(out,laws,2*LAW*i,v);G=out[1];J=out[0]-G*v;}
  else{const {c,onResistance}=parts[i];G=v>c.value?1/onResistance:1e-10;J=v>c.value?-G*c.value:0;}
  const same=alike(g[o],G)&&alike(j[o],J);g[o]=G;j[o]=J;return !same;
 }
 // Asks every part that has to be asked around the voltages `x`. Returns whether they all say what the equations have.
 stands(x){
  const {asked,bends,switches,regions,answers,parts,who,supplies,level,stamped}=this;let same=this.standing&&!this.stray&&this.scale===stamped.scale&&this.shunt===stamped.shunt;this.standing=false;
  for(let q=0;q<asked.length;q++){
   const o=asked[q],known=answers[o],model=this.ask(parts[who[o]],x,true);
   if(same&&!(known.model===model?known.serial===model.serial:known.serial===known.model.serial&&model.puts(known.model)))same=false;
   if(known===null)answers[o]={model,serial:model.serial};else{known.model=model;known.serial=model.serial;}
  }
  for(let q=0;q<bends.length;q++)if(this.bend(bends[q],x))same=false;
  for(let q=0;q<switches.length;q++){const o=switches[q],now=this.regionOf(parts[who[o]],x,this.opP[o],this.opN[o],this.opZ[o]);if(now!==regions[o]){regions[o]=now;same=false;}}
  for(let i=0;i<supplies.length;i++)if(supplies[i].gate){const value=this.gateLevel(supplies[i],x);if(value!==level[i]){level[i]=value;same=false;}}
  return this.standing=same;
 }
 /** Puts the equations together around the voltages `x`. Returns whether a junction is still on its way to them. */
 stamp(x){
  this.look(x);const comparable=this.comparable&&this.watching;
  // Most rounds only confirm the one before: with the same answers, the equations are already there.
  if(comparable){if(this.stands(x)){this.linear.repeated=true;return false;}}
  const {kind,opP,opN,opZ,who,g,j,slots,linear,b,parts,laws,physical,dc,trial,ground,charges,charge}=this,V=linear.values,count=kind.length;
  let late=false;linear.clear();b.fill(0);
  for(let o=0;o<count;o++){
   const p=opP[o],n=opN[o],at=4*o;
   switch(kind[o]){
    case CONDUCT:{
     if(slots[at]<0)this.place(at,p,n);const G=g[o],J=j[o];
     V[slots[at]]+=G;V[slots[at+1]]+=G;V[slots[at+2]]-=G;V[slots[at+3]]-=G;b[p]-=J;b[n]+=J;break;
    }
    case CURRENT:{const I=parts[who[o]].c.value*this.scale;b[p]-=I;b[n]+=I;break;}
    case DIODE:{
     if(slots[at]<0)this.place(at,p,n);if(!comparable)this.bend(o,x);const G=g[o],J=j[o];
     V[slots[at]]+=G;V[slots[at+1]]+=G;V[slots[at+2]]-=G;V[slots[at+3]]-=G;b[p]-=J;b[n]+=J;break;
    }
    case ZENER:{
     if(slots[at]<0)this.place(at,p,n);const i=who[o],v=x[p]-x[n],w=x[n]-x[p];let G,J;
     if(physical){if(charge[i]>=0&&!dc)chargedInto(out,laws,2*LAW*i,v);else diodeInto(out,laws,2*LAW*i,v);G=out[1];J=out[0]-G*v;}
     else{const {onResistance}=parts[i];G=v>.7?1/onResistance:1e-10;J=v>.7?-G*.7:0;}
     V[slots[at]]+=G;V[slots[at+1]]+=G;V[slots[at+2]]-=G;V[slots[at+3]]-=G;b[p]-=J;b[n]+=J;
     if(physical){diodeInto(out,laws,2*LAW*i+LAW,w);G=out[1];J=out[0]-G*w;}
     else{const {c,onResistance}=parts[i];G=w>c.value?1/onResistance:1e-10;J=w>c.value?-G*c.value:0;}
     V[slots[at+1]]+=G;V[slots[at]]+=G;V[slots[at+3]]-=G;V[slots[at+2]]-=G;b[n]-=J;b[p]+=J;break;
    }
    case MODEL:{const model=comparable?this.answers[o].model:this.ask(parts[who[o]],x,true);if(this.islands!==null&&!comparable)this.answers[o]={model,serial:model.serial};this.stampModel(parts[who[o]],model);break;}
    case BJT:if(physical){if(this.stampBipolar(parts[who[o]],x,p,n,opZ[o]))late=true;}else this.stampSwitch(parts[who[o]],x,p,n,opZ[o]);break;
    case MOS:this.stampChannel(parts[who[o]],x,p,n,opZ[o]);break;
    case CORE:{
     if(slots[at]<0)this.place(at,p,n);const part=parts[who[o]],{c}=part,k=charge[who[o]],alpha=charges.alpha[k],v=x[p]-x[n],e=saturatedCurrent(this.fluxIn(part,k,v),part.core),G=e.slope/(c.value*alpha+part.winding*e.slope),J=e.current-G*v;
     V[slots[at]]+=G;V[slots[at+1]]+=G;V[slots[at+2]]-=G;V[slots[at+3]]-=G;b[p]-=J;b[n]+=J;break;
    }
    case BROKEN:{const {ix}=parts[who[o]];for(let k=1;k<ix.length;k++)this.conduct(p,ix[k],1e-10);break;}
   }
  }
  this.stampSources(x);
  if(this.islands!==null)this.stampIslands();
  if(this.stray)for(let i=0;i<this.nodes;i++){this.anchor(i,this.stray);b[i]+=this.stray*this.previous[i];const h=this.islands===null?-1:this.islands.head[i];if(h>=0&&h!==i)b[h]+=this.stray*this.previous[i];}
  if(this.shunt>0)for(let i=0;i<this.nodes;i++)this.anchor(i,this.shunt);
  b[ground]=0;if(comparable){this.standing=!this.stray;this.stamped.scale=this.scale;this.stamped.shunt=this.shunt;}return late;
 }
 /** The flux of a coil at the end of a step, as the current that would give it without saturation. Its wire takes part of the voltage. */
 fluxIn({c,core,winding},k,v){
  const L=c.value,alpha=this.charges.alpha[k],beta=this.charges.beta[k];if(!winding)return (v/L-beta)/alpha;
  let u=(v-L*beta)/(L*alpha+winding);for(let i=0;core&&i<30;i++){const e=saturatedCurrent(u,core),step=(L*(alpha*u+beta)+winding*e.current-v)/(L*alpha+winding*e.slope);u-=step;if(Math.abs(step)<=1e-14*Math.max(Math.abs(u),1e-12))break;}
  return u;
 }
 /** The equations of every node one by one, as they are before the sums of the floating parts take the place of some. */
 nodal(x){
  const {comparable,islands}=this;if(!islands?.heads.length)return null;this.comparable=false;this.islands=null;
  try{this.stamp(x);return this.linear.matrix();}finally{this.comparable=comparable;this.islands=islands;this.standing=false;}
 }
 /** What a single part puts in the equations at the voltages `x`: a matrix with nothing else. */
 alone(part,x){
  const names=['kind','opP','opN','opZ','who','g','j'],kept=names.map(n=>this[n]),{slots,supplies,stray,shunt}=this,mine=[];this.owner.forEach((i,o)=>{if(i===part.index)mine.push(o);});
  names.forEach((n,k)=>{this[n]=kept[k].constructor.from(mine,o=>kept[k][o]);});Object.assign(this,{slots:new Int32Array(4*mine.length).fill(-1),supplies:[],stray:0,shunt:0});
  const {comparable,islands}=this;this.comparable=false;this.islands=null;
  try{this.stamp(x);return this.linear.matrix();}finally{this.comparable=comparable;this.islands=islands;this.standing=false;names.forEach((n,k)=>{this[n]=kept[k];});Object.assign(this,{slots,supplies,stray,shunt});}
 }
 // ---- Floating parts ----
 // What is behind an isolated supply hangs from the rest by a few picoamperes, next to branches that carry amperes. Adding up
 // its nodes one by one, the rounding of those amperes is larger than what holds it, and its voltage never settles. Its
 // current as a whole does not have them: inside, what leaves a node enters another. So the equation of one of its nodes,
 // the head, gives way to that sum, made only of what crosses the border. The answer is the same, without that rounding.
 /** Looks for those parts in the equations as they are. Returns whether there is one that was not known. */
 isolate(){
  const {parts,ground,nodes,kind,opP,opN,who,g,moving,supplies,islands:known}=this,above=known?known.above:Int32Array.from({length:ground+1},(_,i)=>i),varies=new Set(moving.map(m=>m.at));
  const find=i=>{while(above[i]!==i)i=above[i]=above[above[i]];return i;},join=(a,b)=>{above[find(a)]=find(b);};
  for(let o=0;o<kind.length;o++){
   const part=parts[who[o]];
   if(kind[o]===CONDUCT){if(varies.has(o)||g[o]>WEAK)join(opP[o],opN[o]);}
   else if(kind[o]===MODEL){for(const {good,device:{wires,wirePins,wireValues}}of part.moments)if(good)for(let k=0;k<wires;k++)if(wireValues[2*k]>WEAK)join(this.nodeOf(part.ix,wirePins[2*k]),this.nodeOf(part.ix,wirePins[2*k+1]));}
   else for(const node of part.ix)join(opP[o],node);
  }
  for(const {p,n}of supplies)join(p,n);
  // Each one is known by its first node. What is tied to the reference, and a node on its own, stay as they are.
  const members=new Map(),head=new Int32Array(ground+1).fill(-1);for(let i=0;i<nodes;i++){const root=find(i);if(!members.has(root))members.set(root,[]);members.get(root).push(i);}
  members.delete(find(ground));for(const list of members.values())if(list.length>1)for(const i of list)head[i]=list[0];
  const heads=[...new Set(head)].filter(i=>i>=0),branches=[],models=[];
  for(let o=0;o<kind.length;o++)if(kind[o]===CONDUCT){if(head[opP[o]]!==head[opN[o]])branches.push(o);}else if(kind[o]===MODEL&&parts[who[o]].ix.some(node=>head[node]>=0))models.push(o);
  this.islands={above,head,heads,branches,models,cells:0,rows:[],stale:false};this.standing=false;
  return heads.length>0&&!known?.head.every((h,i)=>h===head[i]);
 }
 // A conductance from a node to the reference.
 anchor(i,g){const {linear,islands}=this,h=islands===null?-1:islands.head[i];linear.values[linear.slot(i,i)]+=g;if(h>=0&&h!==i)linear.values[linear.slot(h,i)]+=g;}
 stampIslands(){
  if(this.islands.stale)this.isolate();
  const {islands,linear,b,opP,opN,who,g,j,parts,answers}=this,{head,heads,branches,models}=islands,V=linear.values;if(!heads.length)return;
  if(islands.cells!==linear.cells.length){const at=new Map(heads.map((h,i)=>[h,i]));islands.rows=heads.map(()=>[]);for(let e=1;e<linear.cells.length;e++)islands.rows[at.get(linear.cells[e]/linear.size|0)]?.push(e);}
  for(let i=0;i<heads.length;i++){for(const e of islands.rows[i])V[e]=0;b[heads[i]]=0;}
  const put=(p,n,at,value)=>{const a=head[p],z=head[n];if(a>=0)V[linear.slot(a,at)]+=value;if(z>=0)V[linear.slot(z,at)]-=value;},feed=(p,n,I)=>{const a=head[p],z=head[n];if(a>=0)b[a]-=I;if(z>=0)b[z]+=I;};
  for(const o of branches){const p=opP[o],n=opN[o];put(p,n,p,g[o]);put(p,n,n,-g[o]);feed(p,n,j[o]);}
  for(const o of models){
   const {ix}=parts[who[o]],{wires,wirePins,wireValues,feeds,feedPins,feedValues,links,linkPins,linkValues}=answers[o].model;
   for(let k=0;k<wires;k++){
    const p=this.nodeOf(ix,wirePins[2*k]),n=this.nodeOf(ix,wirePins[2*k+1]),G=wireValues[2*k];if(head[p]===head[n])continue;
    if(G>WEAK)islands.stale=true; // it joins them from now on
    put(p,n,p,G);put(p,n,n,-G);feed(p,n,-G*wireValues[2*k+1]);
   }
   for(let k=0;k<feeds;k++){const p=this.nodeOf(ix,feedPins[2*k]),n=this.nodeOf(ix,feedPins[2*k+1]);if(head[p]!==head[n])feed(p,n,feedValues[k]);}
   for(let k=0;k<links;k++){const p=this.nodeOf(ix,linkPins[4*k]),n=this.nodeOf(ix,linkPins[4*k+1]);if(head[p]===head[n])continue;put(p,n,this.nodeOf(ix,linkPins[4*k+2]),linkValues[k]);put(p,n,this.nodeOf(ix,linkPins[4*k+3]),-linkValues[k]);}
  }
  islands.cells=linear.cells.length;
 }
 stampModel(part,model){
  const {linear,b}=this,V=linear.values,{wires,feeds,links}=model;
  if(model.placedWires<wires||model.placedLinks<links)this.placeModel(model,part.ix);
  const {wireValues,wireSlots:S,feedPins,feedValues,linkValues,linkSlots:T}=model;
  for(let k=0;k<wires;k++){
   const at=6*k,g=wireValues[2*k],emf=wireValues[2*k+1];V[S[at]]+=g;V[S[at+1]]+=g;V[S[at+2]]-=g;V[S[at+3]]-=g;
   if(emf!==0){const I=-g*emf;b[S[at+4]]-=I;b[S[at+5]]+=I;}
  }
  for(let k=0;k<feeds;k++){const I=feedValues[k];b[this.nodeOf(part.ix,feedPins[2*k])]-=I;b[this.nodeOf(part.ix,feedPins[2*k+1])]+=I;}
  for(let k=0;k<links;k++){const at=4*k,g=linkValues[k];V[T[at]]+=g;V[T[at+1]]-=g;V[T[at+2]]-=g;V[T[at+3]]+=g;}
 }
 nodeOf(ix,pin){return pin>=0&&pin<ix.length?ix[pin]:this.ground;}
 // Where the matrix keeps the branches and the couplings of a model. They stay there while their pins do.
 placeModel(model,ix){
  const {linear}=this,{wirePins,wireSlots:S,linkPins,linkSlots:T}=model;
  for(let k=model.placedWires;k<model.wires;k++){const a=this.nodeOf(ix,wirePins[2*k]),z=this.nodeOf(ix,wirePins[2*k+1]),at=6*k;S[at]=linear.slot(a,a);S[at+1]=linear.slot(z,z);S[at+2]=linear.slot(a,z);S[at+3]=linear.slot(z,a);S[at+4]=a;S[at+5]=z;}
  model.placedWires=Math.max(model.placedWires,model.wires);
  for(let k=model.placedLinks;k<model.links;k++){const a=this.nodeOf(ix,linkPins[4*k]),z=this.nodeOf(ix,linkPins[4*k+1]),c=this.nodeOf(ix,linkPins[4*k+2]),d=this.nodeOf(ix,linkPins[4*k+3]),at=4*k;T[at]=linear.slot(a,c);T[at+1]=linear.slot(a,d);T[at+2]=linear.slot(z,c);T[at+3]=linear.slot(z,d);}
  model.placedLinks=Math.max(model.placedLinks,model.links);
 }
 // Ebers-Moll in NPN coordinates. Limit each junction against its last Newton value, then stamp the
 // linearization at the limited point.
 stampBipolar(part,x,p,n,z){
  const {linear,b,charges}=this,{law,critical,sign:s,c,index}=part,{vt}=law,V=linear.values,toEmitter=s*(x[n]-x[z]),toCollector=s*(x[n]-x[p]),vbe=junctionLimit(toEmitter,part.vbe,vt,critical),vbc=junctionLimit(toCollector,part.vbc,vt,critical),e=bjtEvaluate(vbe,vbc,law);
  part.vbe=vbe;part.vbc=vbc;
  let q=part.slots;if(q===null)q=part.slots=Int32Array.of(linear.slot(p,n),linear.slot(p,z),linear.slot(p,p),linear.slot(z,n),linear.slot(z,z),linear.slot(z,p),linear.slot(n,n),linear.slot(n,z),linear.slot(n,p));
  let a=e.dCollectorVbe,d=e.dCollectorVbc,J=s*(e.collector-a*vbe-d*vbc);
  V[q[0]]+=a+d;V[q[1]]-=a;V[q[2]]-=d;V[q[3]]+=-a-d;V[q[4]]+=a;V[q[5]]+=d;b[p]-=J;b[z]+=J;
  a=e.dBaseVbe;d=e.dBaseVbc;J=s*(e.base-a*vbe-d*vbc);
  V[q[6]]+=a+d;V[q[7]]-=a;V[q[8]]-=d;V[q[3]]+=-a-d;V[q[4]]+=a;V[q[5]]+=d;b[n]-=J;b[z]+=J;
  // The charge of each junction follows its current: a saturated transistor takes time to let go.
  if(!this.dc){
   let k=this.forward[index];if(k>=0){const G=c.transitTime*charges.alpha[k]*e.gForward,I=s*(c.transitTime*(charges.alpha[k]*e.forward+charges.beta[k])-G*vbe);this.conduct(n,z,G);b[n]-=I;b[z]+=I;}
   k=this.reverse[index];if(k>=0){const G=c.reverseTransitTime*charges.alpha[k]*e.gReverse,I=s*(c.reverseTransitTime*(charges.alpha[k]*e.reverse+charges.beta[k])-G*vbc);this.conduct(n,p,G);b[n]-=I;b[p]+=I;}
  }
  // Still on its way to the voltage of the nodes: the nodes may stand still while it gets there.
  return Math.abs(vbe-toEmitter)>1e-6||Math.abs(vbc-toCollector)>1e-6;
 }
 // An ideal transistor: open, amplifying or saturated. What it puts in the equations depends on nothing else.
 regionOf({sign:s,c},x,p,n,z){
  const vbe=s*(x[n]-x[z]);if(!(vbe>.7))return OPEN;
  return c.value*(1/1000*(vbe-.7))>Math.max(0,s*(x[p]-x[z]))/.5?CLOSED:AMPLIFYING;
 }
 stampSwitch(part,x,p,n,z){
  const {linear,b}=this,{sign:s,c}=part,V=linear.values,region=this.regionOf(part,x,p,n,z),gb=region!==OPEN?1/1000:1e-10;this.conduct(n,z,gb);
  if(region!==OPEN){
   let I=-s*.7*gb;b[n]-=I;b[z]+=I;const beta=c.value;
   if(region===CLOSED)this.conduct(p,z,2);
   else{V[linear.slot(p,n)]+=beta*gb;V[linear.slot(p,z)]+=-beta*gb;V[linear.slot(z,n)]+=-beta*gb;V[linear.slot(z,z)]+=beta*gb;I=-s*beta*gb*.7;b[p]-=I;b[z]+=I;}
  }
  this.conduct(p,z,1e-10);
 }
 stampChannel(part,x,p,n,z){
  const {linear,b}=this,{sign:s,law,c}=part,V=linear.values;
  if(this.physical){
   let q=part.slots;if(q===null)q=part.slots=Int32Array.of(linear.slot(p,n),linear.slot(p,z),linear.slot(p,p),linear.slot(z,n),linear.slot(z,z),linear.slot(z,p));
   const vgs=s*(x[n]-x[z]),vds=s*(x[p]-x[z]),e=mosEvaluate(vgs,vds,law),gm=e.dVgs,gds=e.dVds,J=s*(e.current-gm*vgs-gds*vds);
   V[q[0]]+=gm;V[q[1]]+=-gm-gds;V[q[2]]+=gds;V[q[3]]-=gm;V[q[4]]+=gm+gds;V[q[5]]-=gds;b[p]-=J;b[z]+=J;
   // Its body diode goes the other way, beside the channel.
   if(this.bodyAt(part,-vds)){const G=out[1],I=s*(out[0]+G*vds);V[q[1]]-=G;V[q[2]]+=G;V[q[4]]+=G;V[q[5]]-=G;b[p]+=I;b[z]-=I;}
   return;
  }
  const vgs=x[n]-x[z],vds=x[p]-x[z],over=s*vgs-Math.abs(c.value),G=over>0?Math.min(10,over*.1):1e-10,gm=over>0&&over<100?s*.1*vds:0,J=-gm*vgs;
  this.conduct(p,z,G);V[linear.slot(p,n)]+=gm;V[linear.slot(p,z)]-=gm;V[linear.slot(z,n)]-=gm;V[linear.slot(z,z)]+=gm;b[p]-=J;b[z]+=J;
  if(part.body&&-s*vds>BODY.drop){const I=s*BODY.drop*IDEAL_BODY;this.conduct(p,z,IDEAL_BODY);b[p]-=I;b[z]+=I;}
 }
 // The body diode of a MOSFET with `v` from its source to its drain, in N channel. While it blocks, only its charge counts.
 // Returns whether it says something, and leaves it in `out`.
 bodyAt(part,v){
  if(!part.body)return false;const {laws,charge,dc}=this,{index}=part;
  if(charge[index]>=0&&!dc){chargedInto(out,laws,2*LAW*index,v);return true;}
  if(!(v>0))return false;diodeInto(out,laws,2*LAW*index,v);return true;
 }
 // A comparator does not answer at once: its decision walks from one end to the other and the output changes at
 // the middle, `delay` after the inputs cross. A shorter pulse does not get through.
 decided({c,index},wanted){const k=this.charge[index],aim=wanted/(c.rail||12);return this.charges.known[k]===0?Math.sign(aim):Math.max(-1,Math.min(1,this.charges.value[k]+aim*this.dt/c.delay));}
 gateLevel({c,part:{ix}},x){
  const last=ix.length-1,limit=c.value/2;let high=0;for(let q=0;q<last;q++)if(x[ix[q]]>limit)high++;const one=x[ix[0]]>limit;let on;
  switch(c.type){case 'and':on=high===last;break;case 'nand':on=high!==last;break;case 'or':on=high>0;break;case 'nor':on=high===0;break;case 'xor':on=one!==x[ix[1]]>limit;break;case 'xnor':on=one===x[ix[1]]>limit;break;case 'not':on=!one;break;default:on=one;}
  return on?c.value:0;
 }
 stampSources(x){
  const {linear,b,supplies,sourceSlots,level,nodes,ground,scale,physical,dc}=this,V=linear.values;
  for(let i=0;i<supplies.length;i++){
   const {c,part,gate,amplifier,p,n}=supplies[i],k=nodes+i,at=4*i,{ix}=part;
   if(this.broken(part.index)){V[linear.slot(k,k)]+=1;b[k]=0;continue;}
   let value;
   if(gate){
    value=this.gateLevel(supplies[i],x);
   }else if(amplifier){
    value=Math.max(-(c.rail||12),Math.min(c.rail||12,c.value*(x[ix[0]]-x[ix[1]])));
    // A delayed output changes at the middle of the way.
    if(part.delay&&!dc)value=(c.rail||12)*Math.max(-1,Math.min(1,this.decided(part,value)*20));
   }else value=level[i]*scale;
   if(sourceSlots[at]<0){sourceSlots[at]=linear.slot(p,k);sourceSlots[at+1]=linear.slot(n,k);sourceSlots[at+2]=linear.slot(k,p);sourceSlots[at+3]=linear.slot(k,n);}
   V[sourceSlots[at]]+=1;V[sourceSlots[at+1]]-=1;V[sourceSlots[at+2]]+=1;V[sourceSlots[at+3]]-=1;
   if(c.type==='opamp'){
    const difference=x[ix[0]]-x[ix[1]],rail=c.rail||12;
    if(physical&&!dc&&c.gbw>0){
     // One dominant pole, discretized implicitly: V(out) = a V(out)_prev + b (V+ - V-).
     const pole=this.dt*2*Math.PI*c.gbw/c.value,hold=1/(1+pole),gain=c.value*pole*hold,prior=this.previous[ix[2]],target=hold*prior+gain*difference,slew=c.slewRate>0?c.slewRate*this.dt:Infinity;
     if(Math.abs(target-prior)>slew)value=Math.max(-rail,Math.min(rail,prior+Math.sign(target-prior)*slew));else if(Math.abs(target)>rail)value=Math.sign(target)*rail;else{V[linear.slot(k,ix[0])]-=gain;V[linear.slot(k,ix[1])]+=gain;value=hold*prior;}
    }else if(Math.abs(c.value*difference)<=rail){V[linear.slot(k,ix[0])]-=c.value;V[linear.slot(k,ix[1])]+=c.value;value=0;}
   }
   b[k]=value;
  }
  b[ground]=0;
 }
 // A state that did not change stays the same object, and then the answer of its model is still good. One
 // that is always on the move is not compared every time.
 kept(part,model){
  const {state}=part,next=model.left;if(next===null)return state===undefined?{}:state;
  if(model.unchanged)return state;if(state===undefined||part.moving>0&&model.steady!==2){part.moving--;return copyData(next);}if(sameData(next,state)){model.unchanged=true;return state;}part.moving=6;return copyData(next);
 }
 /** Reads every part at the accepted solution, with what it keeps for the next step. */
 read(x){
  const {parts,reads,first,second,third,flowAt,flows,volts,amps,watts,back,wear,charges,charge,unknown,laws,physical,dc,dt}=this,{alpha,beta}=charges,count=parts.length;
  this.look(x);wear.begin(dc?0:dt,this.restarted);
  for(let i=0;i<count;i++){
   const how=reads[i];if(how===BLOCK)continue;
   if(how===CHIP){this.readChip(parts[i],x);continue;}
   if(this.broken(i)){this.readBroken(parts[i],x);continue;}
   const p=first[i],n=second[i],z=third[i],at=flowAt[i],v=x[p]-x[n],k=charge[i];let I=0,voltage=v,power=0;
   switch(how){
    case RESISTANCE:{const part=parts[i];I=(v-part.emf)/part.resistance;break;}
    case SWITCH:I=v*(parts[i].c.value?1000:1e-12);break;
    case SOURCE:I=parts[i].c.value;break;
    case SUPPLY:I=x[unknown[i]];break;
    case CAPACITY:{
     const {c,esr,held}=parts[i];if(dc){if(held!==null)I=HOLD*(v-held);charges.rest(k,v);break;}
     if(esr){I=c.value*(alpha[k]*v+beta[k])/(1+alpha[k]*c.value*esr);charges.accept(k,v-esr*I);}else{I=c.value*(alpha[k]*v+beta[k]);charges.accept(k,v);}break;
    }
    case WINDING:{
     const part=parts[i],{core,winding}=part;if(dc){I=winding?v/winding:v*1e6;charges.rest(k,core?fluxOf(I,core):I);break;}
     I=this.fluxIn(part,k,v);charges.accept(k,I);if(core)I=saturatedCurrent(I,core).current;break;
    }
    case RECTIFIER:{
     if(physical){I=this.junctionCurrent(i,v);break;}
     const {c,onResistance}=parts[i];I=v>c.value?(v-c.value)/onResistance:v*1e-10;break;
    }
    case REGULATOR:{
     if(physical){I=this.junctionCurrent(i,v);diodeInto(out,laws,2*LAW*i+LAW,-v);I-=out[0];break;}
     const {c,onResistance:r}=parts[i];I=(v>.7?(v-.7)/r:v*1e-10)-(-v>c.value?(-v-c.value)/r:-v*1e-10);break;
    }
    case LOGIC:I=x[unknown[i]];voltage=-v;power=voltage*I;flows[at]=-I;flows[at+1]=I;break;
    case GATE:{
     const part=parts[i],{c,ix}=part,last=ix.length-1;I=x[unknown[i]];voltage=x[ix[last]];power=voltage*I;flows[at+last]=I;
     if(part.delay&&!dc){const rail=c.rail||12,s=this.decided(part,Math.max(-rail,Math.min(rail,c.value*(x[p]-x[n]))));charges.accept(k,s,Math.min(1,c.delay/dt),1/dt,-(charges.known[k]!==0?charges.value[k]:s)/dt);}
     let sum=0;for(let q=0;q<=last;q++)sum+=flows[at+q];back[i]=-sum;break;
    }
    case DIVIDER:{const {c}=parts[i];I=(x[p]-x[z])/(c.value*share(c));const other=(x[n]-x[z])/(c.value*(1-share(c)));flows[at]=I;flows[at+1]=other;flows[at+2]=-I-other;power=(x[p]-x[z])*I+(x[n]-x[z])*other;break;}
    case CHANNEL:{
     const part=parts[i],{c,sign:s,law}=part;voltage=x[p]-x[z];
     if(physical){
      I=s*mosEvaluate(s*(x[n]-x[z]),s*(x[p]-x[z]),law).current;
      if(this.bodyAt(part,-s*voltage)){I-=s*out[0];if(k>=0&&!dc)charges.accept(k,out[2],Math.min(1,part.transit/dt));}
      if(k>=0&&dc)charges.rest(k,-s*voltage>0?out[0]:0);
     }else{const over=s*(x[n]-x[z])-Math.abs(c.value);I=(x[p]-x[z])*(over>0?Math.min(10,over*.1):1e-10);if(part.body&&-s*voltage>BODY.drop)I+=(voltage+s*BODY.drop)*IDEAL_BODY;}
     power=voltage*I;flows[at]=I;flows[at+1]=0;flows[at+2]=-I;break;
    }
    case BIPOLAR:I=this.readBipolar(parts[i],x);voltage=x[p]-x[z];power=(x[p]-x[z])*flows[at]+(x[n]-x[z])*flows[at+1];break;
    case OUTSIDE:this.readOutside(parts[i],x);continue;
   }
   if(how<=REGULATOR){power=voltage*I;if(parts[i].ix.length>1){flows[at]=I;flows[at+1]=-I;}}
   amps[i]=I;volts[i]=voltage;watts[i]=power;wear.advance(i,voltage,I,power,power,I,voltage<0?-voltage:0);
  }
  if(this.faults)this.watchFailures();
  this.readParasitics(x);for(const block of this.blocks)this.readBlock(block,x);
 }
 readBlock({part,members,taps},x){
  const {flows,watts}=this,{ix,index:i}=part,at=this.flowAt[i];let sum=0,power=0;for(let k=0;k<ix.length;k++)flows[at+k]=0;
  for(let k=0;k<taps.length;k+=2){const I=flows[taps[k]];flows[at+taps[k+1]]+=I;sum+=I;}for(const m of members)power+=watts[m];
  const voltage=ix.length>1?x[ix[0]]-x[ix[1]]:ix.length?x[ix[0]]:0,I=ix.length?flows[at]:0;this.volts[i]=voltage;this.amps[i]=I;this.watts[i]=power;this.back[i]=-sum;this.wear.advance(i,voltage,I,power,0,0,0);
 }
 // The current of a diode, with the one that its charge takes or gives, and the charge for the next step.
 junctionCurrent(i,v){
  const {laws,charges,charge,dc,dt}=this,k=charge[i];
  if(k<0||dc){diodeInto(out,laws,2*LAW*i,v);if(k>=0)charges.rest(k,out[0]);return out[0];}
  chargedInto(out,laws,2*LAW*i,v);const current=out[0];charges.accept(k,out[2],Math.min(1,this.parts[i].transit/dt));return current;
 }
 readBipolar(part,x){
  const {charges,flows,dc,dt}=this,{c,sign:s,index,law}=part,p=this.first[index],n=this.second[index],z=this.third[index],at=this.flowAt[index];
  if(!this.physical){
   const vbe=x[n]-x[z],vce=x[p]-x[z],on=s*vbe>.7,ib=on?(vbe-s*.7)/1000:vbe*1e-10,saturated=on&&c.value*s*ib>Math.max(0,s*vce)/.5,I=vce*1e-10+(on?saturated?2*vce:c.value*ib:0);
   flows[at]=I;flows[at+1]=ib;flows[at+2]=-I-ib;return I;
  }
  const e=bjtEvaluate(s*(x[n]-x[z]),s*(x[n]-x[p]),law),I=s*e.collector,ib=s*e.base;flows[at]=I;flows[at+1]=ib;flows[at+2]=-I-ib;
  for(const [k,transit,current,other]of [[this.forward[index],c.transitTime,e.forward,2],[this.reverse[index],c.reverseTransitTime,e.reverse,0]])if(k>=0){
   if(dc){charges.rest(k,current);continue;}
   const moved=s*transit*(charges.alpha[k]*current+charges.beta[k]);charges.accept(k,current,Math.min(1,transit/dt));flows[at+1]+=moved;flows[at+other]-=moved;
  }
  return flows[at];
 }
 // A broken part only leaks.
 readBroken(part,x){
  const {flows,back,volts,amps,watts}=this,{c,ix,index:i}=part,at=this.flowAt[i],how=this.reads[i];let power=0,sum=0;this.leak(part,x);
  for(let k=0;k<ix.length;k++){power+=x[ix[k]]*flows[at+k];sum+=flows[at+k];}
  const v=x[this.first[i]]-x[this.second[i]],voltage=how===LOGIC?-v:how===BIPOLAR||how===CHANNEL?x[this.first[i]]-x[this.third[i]]:how===GATE?x[ix.at(-1)]:v,I=flows[at+(how===LOGIC?1:how===GATE?ix.length-1:0)]||0;
  if(c.type==='emi'){this.readOutside(part,x);return;}
  back[i]=how===GATE?-sum:0;amps[i]=I;volts[i]=voltage;watts[i]=power;this.wear.advance(i,voltage,I,power,power,I,voltage<0?-voltage:0);
 }
 leak({ix,index},x){const {flows}=this,at=this.flowAt[index];flows.fill(0,at,at+ix.length);for(let k=1;k<ix.length;k++){const leakage=(x[ix[0]]-x[ix[k]])*1e-10;flows[at]+=leakage;flows[at+k]-=leakage;}}
 readOutside({c,index:i},x){
  const {flows,previous,jumps,dt,dc}=this,p=this.first[i],at=this.flowAt[i],index=this.noises.indexOf(c);let sum=0;flows[at]=0;
  if(!dc)for(const e of this.entries)if(e.index===index){const taken=e.value/dt*(jumps[index]-x[e.node]+previous[e.node]);sum+=taken;if(e.node===p)flows[at]=-taken;}
  this.volts[i]=dc||index<0?0:c.value*disturbance(c,this.time);this.amps[i]=sum;this.watts[i]=0;this.back[i]=-flows[at];
 }
 // A part with a model of its own leaves the state of the next step in `next`.
 readChip(part,x){
  const {flows,wear}=this,{c,ix,index:i}=part,model=this.ask(part,x,false),at=this.flowAt[i],count=ix.length,broken=this.broken(i);
  part.model=broken?null:model;
  // With the same answer and the same voltages, its currents are those of before.
  const {read}=part,turn=this.turns[i],again=this.watching&&read.device===model&&read.serial===model.serial&&read.turn===turn;read.device=!this.watching||broken||this.leaky.has(part)?null:model;read.serial=model.serial;read.turn=turn;
  if(broken)this.leak(part,x);
  else if(!again){
   const {wires,wirePins,wireValues,feeds,feedPins,feedValues,links,linkPins,linkValues}=model;for(let k=0;k<count;k++)flows[at+k]=0;
   for(let k=0;k<wires;k++){const p=wirePins[2*k],n=wirePins[2*k+1],I=wireValues[2*k]*((p<0?0:x[ix[p]])-(n<0?0:x[ix[n]])-wireValues[2*k+1]);if(p>=0)flows[at+p]+=I;if(n>=0)flows[at+n]-=I;}
   for(let k=0;k<feeds;k++){const p=feedPins[2*k],n=feedPins[2*k+1],I=feedValues[k];if(p>=0)flows[at+p]+=I;if(n>=0)flows[at+n]-=I;}
   for(let k=0;k<links;k++){const p=linkPins[4*k],n=linkPins[4*k+1],cp=linkPins[4*k+2],cn=linkPins[4*k+3],I=linkValues[k]*((cp<0?0:x[ix[cp]])-(cn<0?0:x[ix[cn]]));if(p>=0)flows[at+p]+=I;if(n>=0)flows[at+n]-=I;}
  }
  let power=0;
  if(again)power=this.watts[i];else{let sum=0;for(let k=0;k<count;k++){power+=x[ix[k]]*flows[at+k];sum+=flows[at+k];}this.back[i]=-sum;}
  const {p,n}=model.voltage,voltage=(p<0?0:x[ix[p]])-(n<0?0:x[ix[n]]),I=flows[at+model.currentPin]||0,reverse=voltage<0?-voltage:0;
  this.volts[i]=voltage;this.amps[i]=I;this.watts[i]=power;
  if(broken){wear.advance(i,voltage,I,power,power,I,reverse);return;}
  part.next=boardSpecs[c.type]?model.next:this.kept(part,model);
  // A model that leaves for later what it shows has no ratings of its own.
  if(model.show!==null){if(model.notes!==null)this.warn(c,model.notes);wear.advance(i,voltage,I,power,power,I,reverse);return;}
  const {meta}=model;if(meta.warnings||meta.runtimeError)this.warn(c,[...(Array.isArray(meta.warnings)?meta.warnings:[meta.warnings]),meta.runtimeError]);
  wear.advance(i,voltage,I,power,Number.isFinite(meta.dissipatedPower)?meta.dissipatedPower:meta.elementPower??power,meta.elementCurrent??I,meta.elementReverse??reverse);
 }
 warn(c,notes){for(const note of notes)if(typeof note==='string'&&note){const text=c.ref+': '+note;if(!this.warnings.includes(text))this.warnings.push(text);}}
 readParasitics(x){
  const {charges,flows,amps,dc}=this,{alpha,beta}=charges;
  for(const j of this.parasitics){
   const {part,charge:k,a,b}=j,v=x[part.ix[a]]-x[part.ix[b]];if(this.broken(part.index))continue;if(dc){charges.rest(k,v);continue;}
   const I=j.value*(alpha[k]*v+beta[k]),at=this.flowAt[part.index];charges.accept(k,v);flows[at+a]+=I;flows[at+b]-=I;if(a===0)amps[part.index]+=I;else if(b===0)amps[part.index]-=I;
  }
 }
 // A part that breaks in this step enters the equations of the next one in another way.
 watchFailures(){const {failed}=this.wear;let now=0;for(let i=0;i<failed.length;i++)now+=failed[i];if(now!==this.failures){this.failures=now;this.arranged=false;}}
 /** The states that the models left become the present ones. */
 settle(){for(const part of this.chips)if(part.next!==undefined){part.state=part.next;part.next=undefined;}}
 pins({ix},x=this.previous){return pinsAt(ix,x);}
 same({ix},v,x){return samePins(v,ix,x);}
 /** What a part measured in the last accepted step: complete, or only what a trace needs. */
 reading(part){
  const {ix,index:i,extended,model}=part,at=this.flowAt[i],meta=model?model.meta:{},own={voltage:this.volts[i],current:this.amps[i],power:this.watts[i],node:this.reads[i]===OUTSIDE?this.volts[i]:this.previous[this.first[i]],pinVoltages:pinsAt(ix,this.previous),terminalCurrents:Array.from(this.flows.subarray(at,at+ix.length)),referenceCurrent:this.back[i]};
  const reading=extended?{...meta,meta,...own}:own;reading.effect=this.wear.effect(i,meta.brightness||0);
  if(this.reads[i]===BLOCK)for(const m of this.blocks.find(b=>b.part===part).members){const e=this.reading(this.parts[m]).effect;if(e.failed)reading.effect={...reading.effect,failed:true,cause:`${this.parts[m].c.ref}: ${e.cause||e.reason||''}`,reason:`${this.parts[m].c.ref}: ${e.reason||e.cause||''}`};}
  // Where it is now, and where it would end with the power that it had on average.
  const h=this.hot.length?this.hot.find(h=>h.part===part):null;if(h)Object.assign(reading,{temperature:this.temperature+h.rise,settledTemperature:this.temperature+(h.span>0?h.energy/h.span*h.each:h.rise)});
  return reading;
 }
 compact(part){const {ix,index:i}=part,at=this.flowAt[i];return {voltage:this.volts[i],current:this.amps[i],power:this.watts[i],node:this.reads[i]===OUTSIDE?this.volts[i]:this.previous[this.first[i]],pinVoltages:pinsAt(ix,this.previous),terminalCurrents:Array.from(this.flows.subarray(at,at+ix.length)),referenceCurrent:this.back[i],energy:this.wear.energy[i]};}
}
