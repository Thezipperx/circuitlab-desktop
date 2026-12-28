// What surrounds the processor of an AVR, behind its registers: ports, interrupts, converter, comparator, EEPROM, watchdog
// and sleep. The timers and the serial units have their own files. Nothing here remembers: the state is given to it, and it
// holds plain numbers and short lists, so that it can be copied and taken up again.
import {Timer} from './timers.mjs';
import {Uart,Spi,Twi,Usi} from './lines.mjs';

const bit=(v,n)=>v>>n&1;
/** Seconds of the watchdog and of a write to the EEPROM: they do not depend on the clock. */
const WATCHDOG=.016,WRITE=.0034,HALF_WRITE=.0018;
const ADC_DIVIDE=[2,2,4,8,16,32,64,128];
// What starts a conversion by itself, by the ADTS bits: 0 is one after another.
const STARTS=['free','ANALOG_COMP','INT0','TIMER0_COMPA','TIMER0_OVF','TIMER1_COMPB','TIMER1_OVF','TIMER1_CAPT'],SMALL_STARTS=['free','ANALOG_COMP','INT0','TIMER0_COMPA','TIMER0_OVF','TIMER0_COMPB','PCINT0'];

export class Units{
 constructor(chip){
  this.chip=chip;const R=this.R=chip.registers,B=chip.bits,small=!!chip.small;
  this.ports=[...'ABCDEFGHJKL'].filter(l=>R['PORT'+l]!==undefined);this.where=this.ports.map(l=>({pin:R['PIN'+l],ddr:R['DDR'+l],port:R['PORT'+l]}));
  // Who listens to each pin, and who may take it from its port.
  this.ears=this.ports.map(()=>Array.from({length:8},()=>[]));this.owners=this.ports.map(()=>Array.from({length:8},()=>[]));
  this.sources=[];this.starts=new Map();this.now=null; // the cycle of what is being done, when it is not that of the processor
  this.timers=chip.timers.map((spec,i)=>new Timer(this,spec,i));this.uarts=chip.uarts.map((spec,i)=>new Uart(this,spec,i));this.spi=chip.spi?new Spi(this,chip.spi):null;this.twi=chip.twi?new Twi(this,chip.twi):null;this.usi=chip.usi?new Usi(this,chip.usi):null;
  for(const t of this.timers){
   const {n}=t;t.channels.forEach((c,i)=>{if(c.flag)this.source(`TIMER${n}_COMP${c.name}`,s=>s.m[t.flags]&s.m[t.mask]&c.flag,s=>{s.m[t.flags]&=~c.flag;});const own=s=>{const level=t.output(s.t[t.index],i);return level===null?null:{level};};if(c.pin)this.owner(c.pin,own);if(c.not)this.owner(c.not,s=>{const q=own(s);return q&&s.t[t.index].v[9+i]===4&&t.half(s,i)?{level:1-q.level}:null;});});
   this.source(`TIMER${n}_OVF`,s=>s.m[t.flags]&s.m[t.mask]&t.over,s=>{s.m[t.flags]&=~t.over;});if(t.caught)this.source(`TIMER${n}_CAPT`,s=>s.m[t.flags]&s.m[t.mask]&t.caught,s=>{s.m[t.flags]&=~t.caught;});
   if(t.spec.capture)this.ear(t.spec.capture,(s,level)=>{if(bit(s.m[t.regs.B],6)===level){t.capture(s,s.t[t.index]);this.schedule(s);}});
   if(t.spec.clock)this.ear(t.spec.clock,(s,level)=>{const q=s.t[t.index];if(q.ext&&(q.ext===7)===(level===1))t.tick(s,q);});
  }
  for(const t of this.timers){if(t.spec.capture){const at=this.place(t.spec.capture);(this.catches??=[]).push(s=>s.m[t.mask]&t.caught||s.captures?at:null);}if(t.spec.clock){const at=this.place(t.spec.clock);(this.catches??=[]).push(s=>s.t[t.index].ext?at:null);}}
  // Outside interrupts: by level, or by one of the two edges or both.
  this.request=small?{flags:R.GIFR,mask:R.GIMSK,bits:[B.INTF0],on:[B.INT0]}:{flags:R.EIFR,mask:R.EIMSK};
  const {flags,mask}=this.request;this.alert=[];
  chip.outside.forEach((pin,n)=>{
   if(!pin)return;const place=small?6:n,sense=s=>small?s.m[R.MCUCR]&3:s.m[n<4?R.EICRA:R.EICRB]>>n%4*2&3,at=this.place(pin);this.alert.push(s=>bit(s.m[mask],place)||s.polls?at:null);
   this.source('INT'+n,s=>bit(s.m[mask],place)&&(sense(s)===0?!(s.pins[at.p]&at.mask):bit(s.m[flags],place)),s=>{s.m[flags]&=~(1<<place);});
   this.ear(pin,(s,level)=>{const how=sense(s);if(how===0){if(!level)this.look(s);}else if(how===1||level===(how===3?1:0))this.raise(s,flags,1<<place,mask);});
  });
  chip.changes.forEach((group,n)=>{
   const place=small?5:n,flag=small?R.GIFR:R.PCIFR,enable=small?R.GIMSK:R.PCICR,which=small?R.PCMSK:R['PCMSK'+n];this.source('PCINT'+n,s=>bit(s.m[flag],place)&bit(s.m[enable],place),s=>{s.m[flag]&=~(1<<place);});
   group.forEach((pin,k)=>{if(!pin)return;const at=this.place(pin);this.alert.push(s=>bit(s.m[which],k)&&(bit(s.m[enable],place)||s.polls)?at:null);this.ear(pin,s=>{if(bit(s.m[which],k))this.raise(s,flag,1<<place,enable);});});
  });
  this.source('WDT',s=>(s.m[this.wdt]&192)===192,s=>{s.m[this.wdt]&=s.m[this.wdt]&8?~192:~128;});this.wdt=R.WDTCSR??R.WDTCR;
  this.source('ADC',s=>(s.m[R.ADCSRA]&24)===24,s=>{s.m[R.ADCSRA]&=~16;});
  this.source(small?'EE_RDY':'EE_READY',s=>s.m[R.EECR]&8&&!(s.m[R.EECR]&2),()=>{});
  this.source(small?'ANA_COMP':'ANALOG_COMP',s=>(s.m[R.ACSR]&24)===24,s=>{s.m[R.ACSR]&=~16;});
  this.sources.sort((a,b)=>a.vector-b.vector);
  // Everything that has something to do at a cycle of its own.
  this.clocks=[...this.timers,...this.uarts.flatMap(u=>[u.sender,u.receiver]),...[this.spi,this.twi,this.usi].filter(Boolean)];
 }
 /** The pins that do something by themselves, though the program does not read them: an interrupt, a capture or a clock. */
 attend(s){for(const list of [this.alert,this.catches||[]])for(const of of list){const at=of(s);if(at)s.heard[at.p]|=at.mask;}}
 place(pin){if(pin.mask)return pin;const [letter,n]=pin,p=this.ports.indexOf(letter);return {p,n,mask:1<<n};}
 ear(pin,hear){const {p,n}=this.place(pin);this.ears[p][n].push(hear);}
 owner(pin,take){const {p,n}=this.place(pin);this.owners[p][n].push(take);}
 source(name,ready,take){const vector=this.chip.vectors.indexOf(name);if(vector>0)this.sources.push({name,vector,ready,take});}

 // ---- State ----
 start(s,{eeprom={},watch=null,tick=1/this.chip.clock,cause=1}={}){
  Object.assign(s,{lag:0,fastFrom:0,slowFrom:0,held:false,deep:0,slept:0,tick,time0:0,cycle0:0,unlock:-1,unlockClock:-1,unlockStore:-1,storing:Infinity,watchdog:Infinity,ee:eeprom,watch:watch||this.ports.map(()=>255),ext:new Uint8Array(this.ports.length),pins:new Uint8Array(this.ports.length),was:new Uint8Array(this.ports.length),wasAt:new Float64Array(this.ports.length).fill(-9),alt:new Uint8Array(4*this.ports.length),sig:new Int32Array(this.ports.length),heard:new Uint8Array(this.ports.length),compares:false,above:0,need:null,edge:null,notes:null,text:'',typed:null});
  this.fresh(s);s.m[this.R.MCUSR]=cause;
 }
 fresh(s){
  s.t=this.timers.map(t=>t.fresh());s.u=this.uarts.map(u=>u.fresh());s.spi=this.spi?.fresh()??null;s.twi=this.twi?.fresh()??null;s.usi=this.usi?.fresh()??null;s.adc={phase:0,due:Infinity,end:0,first:true,from:0,value:0,locked:false,mux:0};
  for(const t of this.timers){const q=s.t[t.index];q.at=s.cycle-s.lag;t.setup(s,q);}
  for(const u of this.uarts){s.m[u.A]=32;s.m[u.C]=6;}if(this.twi){s.m[this.R.TWSR]=0xf8;s.m[this.R.TWDR]=255;}
  s.storing=Infinity;s.watchdog=Infinity;this.schedule(s);
 }
 copy(s){
  s.t=s.t.map(t=>({...t,v:t.v.slice()}));s.u=s.u.map(u=>({...u,got:u.got.slice()}));if(s.spi)s.spi={...s.spi};if(s.twi)s.twi={...s.twi};if(s.usi)s.usi={...s.usi};s.adc={...s.adc};s.ext=s.ext.slice();s.pins=s.pins.slice();s.was=s.was.slice();s.wasAt=s.wasAt.slice();s.alt=s.alt.slice();s.sig=s.sig.slice();s.heard=s.heard.slice();return s;
 }
 /** Everything starts again but what the memory holds. */
 reset(s,cause){
  const {R}=this,flags=s.m[R.MCUSR]|cause;s.m.fill(0,0x20,s.m.length>0x900?0x200:0x100);if(this.chip.small)s.m.fill(0,0x20,0x60);s.m[0x5d]=this.chip.ram&255;s.m[0x5e]=this.chip.ram>>8;s.pc=0;s.sreg=0;s.asleep=false;s.deep=0;s.check=0;s.need=null;s.alt.fill(0);
  this.fresh(s);s.m[R.MCUSR]=flags;if(flags&8){s.m[this.wdt]|=8;this.arm(s);}for(let p=0;p<this.ports.length;p++)this.refresh(s,p);this.machine?.restart?.(s);s.stop=true;s.restarts=(s.restarts||0)+1;
 }
 note(s,text){if(!s.notes?.includes(text)&&(s.notes?.length??0)<8)s.notes=[...s.notes||[],text];}

 // ---- Interrupts ----
 /** Asks the processor to look for an interrupt before its next instruction. */
 look(s){if(!s.check)s.check=1;}
 raise(s,flags,mask,enable){
  const {m}=s,before=m[flags]&mask;m[flags]|=mask;if(m[enable]&mask)this.look(s);
  if(!before&&s.m[this.R.ADCSRA]&32){const start=this.starting(s);if(start&&start.flags===flags&&start.mask===mask)this.convert(s,true);}
 }
 /** The flag that starts a conversion by itself, if there is one. */
 starting(s){
  const {R}=this,which=s.m[R.ADCSRB]&7;if(!which)return null;let q=this.starts.get(which);if(q!==undefined)return q;
  const name=(this.chip.small?SMALL_STARTS:STARTS)[which],timer=/^TIMER(\d)_(COMP([AB])|OVF|CAPT)$/.exec(name||'');q=null;
  if(timer){const t=this.timers.find(t=>t.n===+timer[1]);if(t)q={flags:t.flags,mask:timer[2]==='OVF'?t.over:timer[2]==='CAPT'?t.caught:t.channels.find(c=>c.name===timer[3])?.flag};}
  else if(name==='INT0')q={flags:this.request.flags,mask:1<<(this.chip.small?6:0)};else if(name==='ANALOG_COMP')q={flags:R.ACSR,mask:16};else if(name==='PCINT0')q={flags:R.GIFR,mask:32};
  this.starts.set(which,q);return q;
 }
 /** The first interrupt that waits, or 0. */
 pending(s){for(const q of this.sources)if(q.ready(s))return q.vector;return 0;}
 taken(s,vector){this.sources.find(q=>q.vector===vector)?.take(s);if(s.asleep)this.wake(s);}
 nameOf(vector){return this.chip.vectors[vector];}
 /** One bit of a register, as SBI and CBI change it: without touching the flags beside it. */
 bit(s,at,mask,on){
  if(!this.single.has(at))return false;if(on)this.machine.writes[at](s,mask,at);return true;
 }

 // ---- Time ----
 schedule(s){
  let next=Math.min(s.watchdog,s.storing,s.deep>1?Infinity:s.adc.due);
  if(!s.deep){let io=Infinity;for(const c of this.clocks){const due=c.dueOf?c.dueOf(s):s.t[c.index].due;if(due<io)io=due;}if(io+s.lag<next)next=io+s.lag;}
  s.next=next;
 }
 /** From the loop of the processor: a change that is to be seen from outside ends it, and what is left waits its turn. */
 serve(s){this.serveTo(s,s.cycle,true);}
 /** Does everything that was due by a cycle, in its order. */
 serveTo(s,cycle,one=false){
  while(s.next<=cycle&&!(one&&s.stop)){
   const at=s.next,io=at-s.lag;this.now=at;
   if(s.watchdog<=at)this.bark(s);else if(s.storing<=at){s.storing=Infinity;s.m[this.R.EECR]&=~2;this.look(s);}
   else if(s.deep<2&&s.adc.due<=at){this.converted(s);if(s.need!==null){this.now=null;s.edge=at;this.schedule(s);return;}}
   else for(const c of this.clocks){const timer=!c.dueOf;if((timer?s.t[c.index].due:c.dueOf(s))<=io){if(timer)c.fire(s,s.t[c.index]);else c.fire(s);break;}}
   this.now=null;this.schedule(s);
  }
 }
 timeOf(s,cycle=s.cycle){return s.time0+(cycle-s.cycle0)*s.tick;}
 cycleAt(s,time){return s.cycle0+Math.floor((time-s.time0)/s.tick+1e-3);}
 seconds(s,time){return Math.round(time/s.tick);}

 // ---- Pins ----
 drive(s,pin){
  const {p,n,mask}=pin;let level=null,out=null;
  for(const take of this.owners[p][n]){const q=take(s);if(!q)continue;if(q.level!==undefined)level=q.level;if(q.out!==undefined)out=q.out;}
  const {alt}=s,k=4*p;alt[k]=out===null?alt[k]&~mask:alt[k]|mask;alt[k+1]=out?alt[k+1]|mask:alt[k+1]&~mask;alt[k+2]=level===null?alt[k+2]&~mask:alt[k+2]|mask;alt[k+3]=level?alt[k+3]|mask:alt[k+3]&~mask;
  this.refresh(s,p);
 }
 directions(s,p){const k=4*p;return s.m[this.where[p].ddr]&~s.alt[k]|s.alt[k+1]&s.alt[k];}
 levels(s,p){const k=4*p;return s.m[this.where[p].port]&~s.alt[k+2]|s.alt[k+3]&s.alt[k+2];}
 pulls(s,p,out=this.directions(s,p)){return s.m[this.R.MCUCR]&(this.chip.small?64:16)?0:s.m[this.where[p].port]&~out&255;}
 /** Works out a port again after something that may have changed it, and tells who listens. */
 refresh(s,p){
  const out=this.directions(s,p),level=this.levels(s,p)&out,pull=this.pulls(s,p,out),sig=out|level<<8|pull<<16;
  if(sig!==s.sig[p]){const d=sig^s.sig[p];s.sig[p]=sig;if((d|d>>8|d>>16)&s.watch[p]){if(!s.stop)s.edge=this.now??s.cycle;s.stop=true;}}
  this.sense(s,p,out&level|~out&(s.ext[p]&s.watch[p]|pull&~s.watch[p])&255);
 }
 sense(s,p,now){
  const old=s.pins[p],changed=old^now;if(!changed)return;s.was[p]=old;s.wasAt[p]=s.cycle;s.pins[p]=now;
  for(let n=0;n<8;n++)if(changed>>n&1)for(const hear of this.ears[p][n])hear(s,now>>n&1);
 }
 /** The levels that come from outside: only the pins that are connected to something have one. They come at a cycle that the
  * processor may have passed, in the middle of an instruction: what was due after it still waits. */
 input(s,p,levels,at=s.cycle){
  if(s.ext[p]===levels)return;this.serveTo(s,Math.min(at,s.cycle));s.ext[p]=levels;const {sig,watch}=s,out=sig[p]&255;this.sense(s,p,sig[p]>>8&out|~out&(levels&watch[p]|sig[p]>>16&~watch[p])&255);
 }
 /** What the pin of a board does: whether it gives a level or listens, and with or without a resistor. */
 state(s,p,n){const sig=s.sig[p]>>n;return sig&1?{mode:'OUTPUT',digital:sig>>8&1}:{mode:sig>>16&1?'INPUT_PULLUP':'INPUT',digital:0};}

 // ---- Converter ----
 convert(s,automatic=false){
  const {m,adc}=s,{R}=this;if(adc.phase||!(m[R.ADCSRA]&128))return;const period=ADC_DIVIDE[m[R.ADCSRA]&7];if(automatic)adc.from=s.cycle;
  const start=adc.from+(Math.floor((s.cycle-adc.from)/period)+1)*period;this.begin(s,start,period);m[R.ADCSRA]|=64;this.schedule(s);
 }
 begin(s,start,period){const {adc,m}=s,{R}=this;adc.phase=1;adc.due=start+(adc.first?13.5:1.5)*period;adc.end=start+(adc.first?25:13)*period;adc.first=false;adc.mux=m[R.ADMUX]|+!!(m[R.ADCSRB]&1<<this.chip.bits.MUX5&&this.chip.bits.MUX5)*256;}
 converted(s){
  const {adc,m}=s,{R}=this;
  // The voltage of this instant has to come from outside.
  if(adc.phase===1){adc.phase=2;adc.due=adc.end;s.need=adc.mux;s.stop=true;return;}
  const code=m[R.ADMUX]&32?adc.value<<6:adc.value;if(!adc.locked){m[R.ADCL]=code;m[R.ADCH]=code>>8;}
  adc.phase=0;adc.due=Infinity;
  if(m[R.ADCSRA]&32&&!(m[R.ADCSRB]&7))this.begin(s,adc.end,ADC_DIVIDE[m[R.ADCSRA]&7]);else m[R.ADCSRA]&=~64;
  this.raiseOwn(s,R.ADCSRA,16,8);
 }
 // Flag and permission in the same register.
 raiseOwn(s,at,flag,enable){const before=s.m[at]&flag;s.m[at]|=flag;if(s.m[at]&enable)this.look(s);if(!before&&at===this.R.ACSR&&s.m[this.R.ADCSRA]&32&&this.starting(s)?.flags===at)this.convert(s,true);}
 /** What a channel of the converter looks at: a pin, two pins with a gain, or something inside. */
 channel(mux){
  const {chip}=this,{id}=chip,k=mux&31|mux>>3&32,reference=mux>>6&3,ref=chip.small?[0,'AREF',mux&16?2.56:1.1,mux&16?2.56:1.1][reference]:id==='atmega2560'?['AREF',0,1.1,2.56][reference]:id==='atmega32u4'?['AREF',0,0,2.56][reference]:['AREF',0,0,1.1][reference],pin=n=>chip.adc[n]||null;
  // 0 stands for the supply.
  if(chip.small){const n=mux&15;return {ref,...(n<4?{pin:pin(n)}:n===12?{volts:1.1}:n===13?{volts:0}:n===15?{heat:true}:{pair:n<6?[pin(2),pin(2)]:n<8?[pin(2),pin(3)]:n<10?[pin(0),pin(0)]:[pin(0),pin(1)],gain:n&1?20:1})};}
  if(id==='atmega328p'){const n=mux&15;return {ref,...(n<8?{pin:pin(n)}:n===8?{heat:true}:{volts:n===14?1.1:0})};}
  if(k<8||id==='atmega2560'&&k>=32&&k<40)return {ref,pin:pin(k<8?k:k-24)};if(k===30)return {ref,volts:1.1};if(k===31)return {ref,volts:0};
  if(id==='atmega32u4'){if(k>=32&&k<38)return {ref,pin:pin(k-24)};if(k===39)return {ref,heat:true};}
  // Two pins and the difference between them, with a gain.
  const low=k&31,bank=k>=32?8:0,gain=low<16?[10,10,200,200,10,10,200,200][low-8]:1,p=low<12?low&1:low<16?2+(low&1):low&7,n=low<12?0:low<16?2:low<24?1:2;return {ref,pair:[pin(bank+p),pin(bank+n)],gain};
 }
 /** The answer to `need`: the voltages of what the channel looks at, over the reference. */
 sampled(s,volts,reference,signed=false){
  const {adc}=s;s.need=null;adc.value=signed?Math.max(-512,Math.min(511,Math.round(volts/reference*512)))&1023:Math.max(0,Math.min(1023,Math.floor(volts/reference*1024+.5)));
 }
 /** Whether the first input of the comparator is above the other one. */
 compare(s,above,at=s.cycle){
  if(s.above===+above)return;s.above=+above;const {ACSR}=this.R,how=s.m[ACSR]&3;if(s.m[ACSR]&128)return;
  if(how===0||how===(above?3:2)){this.raiseOwn(s,ACSR,16,8);}
  if(s.m[ACSR]&4){const t=this.timers.find(t=>t.n===1&&t.caught);if(t&&bit(s.m[t.regs.B],6)===+above){this.serveTo(s,Math.min(at,s.cycle));t.capture(s,s.t[t.index]);this.schedule(s);}}
 }

 /** Stores a byte in the EEPROM, which takes its time: 0, erasing it before; 1, only erasing it; 2, only writing. */
 save(s,at,value,how=0){s.ee={...s.ee,[at]:value};s.storing=s.cycle+this.seconds(s,how?HALF_WRITE:WRITE);s.unlockStore=-1;this.schedule(s);}

 // ---- Watchdog and sleep ----
 arm(s){const v=s.m[this.wdt];s.watchdog=v&72?s.cycle+this.seconds(s,WATCHDOG*2**(v&7|v>>2&8)):Infinity;}
 calm(s){this.arm(s);this.schedule(s);}
 bark(s){const v=s.m[this.wdt];if(v&64){s.m[this.wdt]|=128;this.arm(s);this.look(s);}else if(v&8)this.reset(s,8);else s.watchdog=Infinity;}
 sleeps(s){
  const {R,chip}=this,v=chip.small?s.m[R.MCUCR]:s.m[R.SMCR],on=chip.small?v&32:v&1,mode=chip.small?v>>3&3:v>>1&7;if(!on)return false;
  this.drawn(s);s.deep=mode;if(mode){s.slept=s.cycle;if(mode===1)this.convert(s);else{s.adc.phase=0;s.adc.due=Infinity;}this.schedule(s);}return true;
 }
 /** What it takes from its supply changes, and the circuit has to know when. */
 drawn(s){if(!s.stop)s.edge=this.now??s.cycle;s.stop=true;}
 /** Out of a deep sleep the clock has to start again, and what counts with it did not advance. */
 wake(s){this.drawn(s);if(s.deep){s.lag+=s.cycle-s.slept;if(s.deep===2||s.deep===3)s.cycle+=this.chip.small?6:16384;s.lag+=s.deep===2||s.deep===3?this.chip.small?6:16384:0;s.deep=0;}s.asleep=false;this.schedule(s);}

 // ---- Registers ----
 install(machine){
  this.machine=machine;const {R,chip,where}=this,{reads,writes}=machine,small=!!chip.small;
  where.forEach(({pin,ddr,port},p)=>{
   // The level goes through a latch: right after changing a port, what is read is still the old one.
   reads[pin]=s=>{s.heard[p]|=~s.sig[p]&255;return s.cycle-s.wasAt[p]<=1?s.was[p]:s.pins[p];};
   writes[ddr]=writes[port]=(s,v,at)=>{s.m[at]=v;this.refresh(s,p);};writes[pin]=(s,v)=>{s.m[port]^=v;this.refresh(s,p);};
  });
  for(const t of this.timers)t.install(machine);for(const u of this.uarts)u.install(machine);this.spi?.install(machine);this.twi?.install(machine);this.usi?.install(machine);
  const again=(...list)=>{for(const at of list)if(at!==undefined)writes[at]=(s,v,q)=>{s.m[q]=v;this.look(s);};},clears=(...list)=>{for(const at of list)if(at!==undefined)writes[at]=(s,v,q)=>{s.m[q]&=~v;};};
  if(small){again(R.GIMSK);clears(R.GIFR);}else{again(R.EIMSK,R.PCICR,R.EICRA,R.EICRB);clears(R.EIFR,R.PCIFR);}
  const flagged=small?[R.GIFR]:[R.EIFR,R.PCIFR];for(const at of flagged)if(at!==undefined){const old=reads[at];reads[at]=s=>{s.polls=true;return old?old(s,at):s.m[at];};}
  this.single=new Set([...where.map(w=>w.pin),...this.timers.map(t=>t.flags),small?R.GIFR:R.EIFR,small?undefined:R.PCIFR].filter(at=>at!==undefined));
  const control=R.MCUCR;writes[control]=(s,v)=>{s.m[control]=v;for(let p=0;p<this.ports.length;p++)this.refresh(s,p);this.look(s);};
  // Converter: its result waits for both halves to be read.
  writes[R.ADCSRA]=(s,v)=>{
   const {m,adc}=s,old=m[R.ADCSRA],on=v&128;if(on&&!(old&128)){adc.from=s.cycle;adc.first=true;}
   if(!on){adc.phase=0;adc.due=Infinity;}m[R.ADCSRA]=v&~80|old&~v&16|(on&&adc.phase?64:0);if(v&64&&on)this.convert(s);this.look(s);this.schedule(s);
  };
  reads[R.ADCL]=s=>{s.adc.locked=true;return s.m[R.ADCL];};reads[R.ADCH]=s=>{s.adc.locked=false;return s.m[R.ADCH];};
  reads[R.ACSR]=s=>{s.compares=true;return s.m[R.ACSR]&~32|s.above<<5;};writes[R.ACSR]=(s,v)=>{const old=s.m[R.ACSR];s.m[R.ACSR]=v&~48|old&~v&16;if(v&12)s.compares=true;this.look(s);};
  // EEPROM: a write needs its two bits within four cycles, and then it takes its time.
  const cells=s=>(s.m[R.EEARL]|s.m[R.EEARH]<<8)%chip.eeprom;
  reads[R.EECR]=s=>s.m[R.EECR]&~4|(s.cycle<=s.unlockStore?4:0);
  writes[R.EECR]=(s,v)=>{
   const {m}=s,busy=s.storing<Infinity;
   if(v&2&&!busy&&s.cycle<=s.unlockStore+1){const at=cells(s),mode=v>>4&3,old=s.ee[at]??255,value=mode===1?255:mode===2?old&m[R.EEDR]:m[R.EEDR];this.save(s,at,value,mode);m[R.EECR]=v&0x38|2;s.cycle+=2;this.schedule(s);return;}
   if(v&4&&!(v&2))s.unlockStore=s.cycle+4;if(v&1&&!busy){m[R.EEDR]=s.ee[cells(s)]??255;s.cycle+=4;}
   m[R.EECR]=v&0x38|(busy?2:0);this.look(s);
  };
  // Watchdog: to turn it off or to change its time, two writes in a row.
  writes[this.wdt]=(s,v)=>{
   const {m}=s,old=m[this.wdt],open=s.cycle<=s.unlock;let now=old&~(v&128)&~64|v&64;
   if((v&24)===24){s.unlock=s.cycle+4;now|=8;}else if(open){now=now&~47|v&47;s.unlock=-1;}else now|=v&8;
   if(m[R.MCUSR]&8)now|=8;m[this.wdt]=now&~16;if((now^old)&111)this.arm(s);this.look(s);this.schedule(s);
  };
  reads[this.wdt]=s=>s.m[this.wdt]|(s.cycle<=s.unlock?16:0);
  if(R.CLKPR){writes[R.CLKPR]=(s,v)=>{if(v===128){s.unlockClock=s.cycle+4;return;}if(s.cycle>s.unlockClock||v&128)return;s.unlockClock=-1;s.m[R.CLKPR]=v&15;s.time0=this.timeOf(s);s.cycle0=s.cycle;s.tick=2**Math.min(8,v&15)/chip.clock;this.arm(s);this.schedule(s);s.stop=true;};}
  // The prescaler starts again when it is told to, and with TSM it waits.
  if(R.GTCCR){const old=writes[R.GTCCR];writes[R.GTCCR]=(s,v,at)=>{
   this.serveTo(s,s.cycle);const now=s.cycle-s.lag;for(const t of this.timers)t.sync(s,s.t[t.index]);if(v&1)s.fastFrom=now;if(v&2)s.slowFrom=now;s.held=!!(v&128&&v&3);if(old)old(s,v&~3,at);s.m[at]=v&128?v:v&~3;
   for(const t of this.timers)t.plan(s,s.t[t.index]);this.schedule(s);
  };}
  // Without its clock a timer keeps its count, and goes on from there when it has it again.
  for(const at of new Set(this.timers.map(t=>t.power&&R[t.power[0]]).filter(at=>at!=null)))writes[at]=(s,v)=>{
   this.serveTo(s,s.cycle);for(const t of this.timers)t.sync(s,s.t[t.index]);s.m[at]=v;for(const t of this.timers)t.plan(s,s.t[t.index]);this.schedule(s);
  };
  if(R.PLLCSR){reads[R.PLLCSR]=s=>s.m[R.PLLCSR]&~1|(s.m[R.PLLCSR]&2&&this.timeOf(s)>=(s.locked??0)?1:0);writes[R.PLLCSR]=(s,v)=>{if(v&2&&!(s.m[R.PLLCSR]&2))s.locked=this.timeOf(s)+1e-4;s.m[R.PLLCSR]=v;const odd=this.timers.find(t=>t.odd);if(odd){this.serveTo(s,s.cycle);odd.setup(s,s.t[odd.index]);this.schedule(s);}};}
  writes[R.SPMCSR]=(s,v)=>{if(v)this.note(s,'El programa intenta escribir su propia memoria (SPM), como un cargador de arranque: eso no se simula.');};
 }
}
