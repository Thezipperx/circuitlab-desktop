// The timers of an AVR. The count is not followed tick by tick: between the values that matter (a compare value, the top,
// the end) it is worked out when somebody asks for it, and each timer says at which cycle it will leave the next of them.
// As in the chip, everything happens at that tick: flags, outputs and the turn of the count.
import {powerOf} from './chips.mjs';

const NOW=0,BOTTOM=1,TOP=2;
// By the WGM bits: one slope (0), fast PWM (1) or two slopes (2); where the top is, a number, compare value A or the capture
// register; and when a new compare value starts to count.
const eight=[[0,0xff,NOW],[2,0xff,TOP],[0,'A',NOW],[1,0xff,BOTTOM],[0,0xff,NOW],[2,'A',TOP],[0,0xff,NOW],[1,'A',BOTTOM]];
const sixteen=[[0,0xffff,NOW],[2,0xff,TOP],[2,0x1ff,TOP],[2,0x3ff,TOP],[0,'A',NOW],[1,0xff,BOTTOM],[1,0x1ff,BOTTOM],[1,0x3ff,BOTTOM],[2,'I',BOTTOM],[2,'A',BOTTOM],[2,'I',TOP],[2,'A',TOP],[0,'I',NOW],[0,0xffff,NOW],[1,'I',BOTTOM],[1,'A',BOTTOM]];
const DIVIDE=[0,1,8,64,256,1024];
// What a compare does with its output.
const NONE=0,TOGGLE=1,CLEAR=2,SET=3,FAST=4,FASTNOT=5,SLOPES=6,SLOPESNOT=7;
const LATCH=6,ACT=9; // places in t.v after the active (0-2) and the waiting (3-5) compare values

export class Timer{
 constructor(units,spec,index){
  const {registers:R,bits,small}=units.chip,n=spec.n;Object.assign(this,{units,spec,n,index,wide:spec.wide,max:spec.wide?0xffff:0xff,odd:small&&n===1,async:!!spec.slow});
  this.channels=['A','B','C'].filter(x=>R[`OCR${n}${x}`]!==undefined&&(x!=='C'||spec.wide)).map(x=>({name:x,pin:spec.outputs[x]?units.place(spec.outputs[x]):null,not:spec.inverted?.[x]?units.place(spec.inverted[x]):null,at:R[`OCR${n}${x}`],flag:1<<bits[`OCF${n}${x}`]}));
  this.flags=small?R.TIFR:R['TIFR'+n];this.mask=small?R.TIMSK:R['TIMSK'+n];this.over=1<<bits['TOV'+n];this.caught=spec.wide?1<<bits['ICF'+n]:0;this.regs={A:R[`TCCR${n}A`],B:R[`TCCR${n}B`],C:R[`TCCR${n}C`],count:R['TCNT'+n],icr:R['ICR'+n]};this.power=(powerOf(units.chip)['timer'+n]||[])[0]||null;this.own=this.over|this.caught|this.channels.reduce((m,c)=>m|c.flag,0);
 }
 fresh(){return {per:0,ext:0,at:0,count:0,down:false,skip:false,due:Infinity,goal:0,kind:0,from:0,top:this.max,take:NOW,temp:0,icr:0,v:[0,0,0,0,0,0,0,0,0,0,0,0]};}
 // ---- What the registers ask for ----
 setup(s,t){
  const {m}=s,{A,B}=this.regs;this.sync(s,t);
  let com,pwm=[false,false,false],cs;
  if(this.odd){
   // Timer 1 of the ATtiny85: its top is OCR1C, and each channel has its own PWM.
   const c=m[this.units.R.TCCR1],g=m[this.units.R.GTCCR],on=(c&64)!==0,other=(g&64)!==0;t.kind=on||other?1:0;t.from=on||other||c&128?3:0;t.top=0xff;t.take=on||other?BOTTOM:NOW;com=[c>>4&3,g>>4&3,0];pwm=[on,other,false];cs=c&15;t.ext=0;
   t.per=cs?2**(cs-1)/((m[this.units.R.PLLCSR]&4)!==0?64e6/this.units.chip.clock:1):0;
  }else{
   const a=m[A],b=m[B],mode=this.wide?sixteen[a&3|b>>1&12]:eight[a&3|b>>1&4];[t.kind,,t.take]=mode;t.from=mode[1]==='A'?1:mode[1]==='I'?2:0;t.top=t.from?0:mode[1];com=[a>>6&3,a>>4&3,a>>2&3];pwm=[t.kind>0,t.kind>0,t.kind>0];cs=b&7;
   const list=this.spec.slow||DIVIDE;t.ext=cs>=6&&!this.spec.slow?cs:0;t.per=list[cs]||0;
   // With a crystal of its own, which no board of these has, it stands still.
   if(this.async&&m[this.units.R.ASSR]&32)t.per=0;
  }
  this.channels.forEach((c,i)=>{const k=com[i];let act=k;if(pwm[i]){if(k===1)act=this.odd?FAST:i===0&&(t.kind===1?t.from>0:t.from===1)?TOGGLE:NONE;else if(k)act=(t.kind===1?FAST:SLOPES)+k-2;}t.v[ACT+i]=act;if(t.take===NOW)t.v[i]=t.v[3+i];});
  if(t.kind!==2)t.down=false;this.plan(s,t);
 }
 topOf(t){return t.from===0?t.top:t.from===1?t.v[0]:t.from===2?t.icr:t.v[2];}
 /** The cycle from which its prescaler counts. */
 phase(s){return this.async?s.slowFrom:s.fastFrom;}
 // ---- Time ----
 /** Whether it stands still: its clock was turned off, or the prescaler waits. */
 still(s){return s.held||this.power!==null&&(s.m[this.units.R[this.power[0]]]&this.power[1])!==0;}
 sync(s,t,now=s.cycle-s.lag){
  if(now<=t.at)return;if(t.per&&!this.still(s)){const from=this.phase(s),n=Math.floor((now-from)/t.per)-Math.floor((t.at-from)/t.per);if(n>0){t.count+=t.down?-n:n;t.skip=false;}}
  t.at=now;
 }
 /** The next value that matters and the cycle at which the count leaves it. */
 plan(s,t){
  if(!t.per||this.still(s)){t.due=Infinity;return;}
  const c=t.count,{v}=t,many=this.channels.length;let goal,ticks;
  if(t.down){goal=0;for(let i=0;i<many;i++)if(v[i]<=c&&v[i]>goal)goal=v[i];ticks=c-goal+1;}
  else{const top=this.topOf(t);goal=c<=top?top:this.max;for(let i=0;i<many;i++)if(v[i]>=c&&v[i]<goal)goal=v[i];ticks=goal-c+1;}
  const from=this.phase(s);t.goal=goal;t.due=(Math.floor((t.at-from)/t.per+1e-9)+ticks)*t.per+from;
 }
 fire(s,t){t.count=t.goal;t.at=t.due;this.leave(s,t);this.plan(s,t);}
 /** One tick from outside, when it counts the edges of a pin. */
 tick(s,t){if(this.still(s))return;const {v}=t,c=t.count;if(c===this.topOf(t)||c===this.max||c===0&&t.down||this.channels.some((_,i)=>v[i]===c))this.leave(s,t);else t.count+=t.down?-1:1;}
 leave(s,t){
  const c=t.count,top=this.topOf(t),many=this.channels.length,{v}=t,skip=t.skip;t.skip=false;
  if(t.kind===2){
   const bottom=t.down&&c===0,turn=!t.down&&c>=top,down=turn||t.down&&!bottom;
   if(!skip)for(let i=0;i<many;i++)if(v[i]===c)this.match(s,t,i,down);
   t.down=down;t.count=top===0?0:down?c-1:c+1;
   if(turn){
    if(t.take===TOP)this.load(t);if(t.from===2)this.raise(s,this.caught);
    // At the top the output is what the way up leaves, whatever the new compare value is.
    const now=this.topOf(t);for(let i=0;i<many;i++){const act=v[ACT+i];if(act===SLOPES)this.put(s,t,i,v[i]>=now?1:0);else if(act===SLOPESNOT)this.put(s,t,i,v[i]>=now?0:1);}
   }
   if(bottom||top===0){this.raise(s,this.over);if(t.take===BOTTOM)this.load(t);}
   return;
  }
  const end=c===top||c===this.max;if(!skip)for(let i=0;i<many;i++)if(v[i]===c)this.match(s,t,i,false);
  if(!end){t.count=c+1;return;}
  t.count=0;if(t.kind===1||c===this.max)this.raise(s,this.over);if(c===top&&t.from===2)this.raise(s,this.caught);
  if(t.take===BOTTOM)this.load(t);
  if(t.kind===1)for(let i=0;i<many;i++){const act=v[ACT+i];if(act===FAST)this.put(s,t,i,1);else if(act===FASTNOT)this.put(s,t,i,0);}
 }
 load(t){const {v}=t;v[0]=v[3];v[1]=v[4];v[2]=v[5];}
 raise(s,bit){if(bit)this.units.raise(s,this.flags,bit,this.mask);}
 match(s,t,i,down){this.raise(s,this.channels[i].flag);this.act(s,t,i,down);}
 act(s,t,i,down){
  const act=t.v[ACT+i];if(act===NONE)return;
  this.put(s,t,i,act===TOGGLE?1-t.v[LATCH+i]:act===CLEAR||act===FAST?0:act===SET||act===FASTNOT?1:act===SLOPES?+down:+!down);
 }
 put(s,t,i,level){if(t.v[LATCH+i]===level)return;t.v[LATCH+i]=level;const {pin,not}=this.channels[i];if(pin)this.units.drive(s,pin);if(not)this.units.drive(s,not);}
 /** What an output of this timer puts on its pin, or null while the pin is not its own. */
 output(t,i){return t.v[ACT+i]===NONE?null:t.v[LATCH+i];}
 /** Whether the other pin of a channel gives the opposite level: only the small ones have it. */
 half(s,i){return (s.m[i?this.units.R.GTCCR:this.units.R.TCCR1]>>4&3)===1;}
 // ---- Registers ----
 count(s,t){this.sync(s,t);return t.count;}
 setCount(s,t,v){this.sync(s,t);t.count=v&this.max;t.skip=t.per>0;if(t.kind===2&&t.count>=this.topOf(t))t.down=false;this.plan(s,t);}
 setCompare(s,t,i,value){this.sync(s,t);t.v[3+i]=value;if(t.take===NOW||this.odd&&i===2)t.v[i]=value;this.plan(s,t);}
 force(s,t,bits){this.channels.forEach((_,i)=>{if(bits&128>>i&&t.kind===0)this.act(s,t,i,false);});}
 capture(s,t){if(t.from===2||this.still(s))return;this.sync(s,t);t.icr=t.count;this.raise(s,this.caught);}
 install(machine){
  const {units,regs,wide}=this,of=s=>s.t[this.index],{reads,writes}=machine,again=s=>{units.schedule(s);},before=(s,at)=>{units.serveTo(s,s.cycle-1);return at;};
  reads[this.flags]=(s,at)=>{before(s);if(this.caught)s.captures=true;return s.m[at];};writes[this.flags]=(s,v,at)=>{units.serveTo(s,s.cycle-1);s.m[at]&=~v;};writes[this.mask]=(s,v,at)=>{s.m[at]=v;units.look(s);};
  const setup=(s,v,at)=>{units.serveTo(s,s.cycle);s.m[at]=v;const t=of(s);this.setup(s,t);for(const c of this.channels){if(c.pin)units.drive(s,c.pin);if(c.not)units.drive(s,c.not);}again(s);};
  if(this.odd){writes[units.R.TCCR1]=writes[units.R.GTCCR]=setup;this.channels.push({name:'C',pin:null,not:null,at:units.R.OCR1C,flag:0});}
  else{writes[regs.A]=setup;writes[regs.B]=(s,v,at)=>{setup(s,wide?v&~32:v&15,at);if(!wide&&v&192)this.force(s,of(s),v);};if(wide)writes[regs.C]=(s,v)=>{this.force(s,of(s),v);again(s);};}
  // What is read is the count of the cycle before the instruction ends.
  if(!wide){
   reads[regs.count]=s=>{units.serveTo(s,s.cycle-1);const t=of(s);this.sync(s,t,s.cycle-s.lag-1);return t.count;};writes[regs.count]=(s,v)=>{units.serveTo(s,s.cycle);this.setCount(s,of(s),v);again(s);};
   this.channels.forEach((c,i)=>{reads[c.at]=s=>of(s).v[3+i];writes[c.at]=(s,v)=>{units.serveTo(s,s.cycle);this.setCompare(s,of(s),i,v);again(s);};});return;
  }
  // Two bytes go through a register that waits for the other one: written from the high one, read from the low one.
  const pair=(at,get,set,direct)=>{
   reads[at]=s=>{const t=of(s),v=get(s,t);if(!direct)t.temp=v>>8;return v&255;};reads[at+1]=direct?s=>get(s,of(s))>>8:s=>of(s).temp;
   writes[at+1]=(s,v)=>{of(s).temp=v;};writes[at]=(s,v)=>{units.serveTo(s,s.cycle);const t=of(s);set(s,t,t.temp<<8|v);again(s);};
  };
  pair(regs.count,(s,t)=>{units.serveTo(s,s.cycle-1);this.sync(s,t,s.cycle-s.lag-1);return t.count;},(s,t,v)=>this.setCount(s,t,v));
  pair(regs.icr,(s,t)=>{s.captures=true;return t.icr;},(s,t,v)=>{this.sync(s,t);t.icr=v;this.plan(s,t);});
  this.channels.forEach((c,i)=>pair(c.at,(s,t)=>t.v[3+i],(s,t,v)=>this.setCompare(s,t,i,v),true));
 }
}
