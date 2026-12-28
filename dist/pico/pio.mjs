// The programmable inputs and outputs of an RP2040: two blocks of four state machines, each one with its nine instructions, its
// two queues and its own divider of the clock. They are reached by their registers, as in the chip, so that the functions of the
// SDK, the DMA and a program that writes them by hand all see the same.
import {IN} from '../esp/units.mjs';
const low=n=>n>=32?0xffffffff:2**n-1,bits=(v,at,n)=>v>>>at&low(n),turned=(v,n)=>n%32?(v<<n%32|v>>>32-n%32)>>>0:v>>>0;
const reversed=v=>{let w=0;for(let i=0;i<32;i++)if(v>>>i&1)w|=1<<31-i;return w>>>0;};
/** A state machine as it wakes up. `k` is the next beat of its clock, which is counted from `from`. */
const fresh=()=>({clkdiv:65536,exec:0x1f000,shift:0xc0000,pins:0x14000000,pc:0,x:0,y:0,osr:0,isr:0,out:32,in:0,tx:[],rx:[],from:0,k:0,due:Infinity,forced:-1,stalled:null,raised:false});
export const newPio=()=>({mem:new Uint16Array(32),on:0,irq:0,out:0,oe:0,inte:[0,0],force:[0,0],debug:0,sm:[0,1,2,3].map(fresh)});
export const copyPio=p=>({...p,inte:p.inte.slice(),force:p.force.slice(),sm:p.sm.map(q=>({...q}))});
const threshold=n=>n||32,pull=q=>threshold(bits(q.shift,25,5)),push=q=>threshold(bits(q.shift,20,5));
const roomTx=q=>q.shift>>>30&1?8:q.shift>>>31?0:4,roomRx=q=>q.shift>>>31?8:q.shift>>>30&1?0:4;
/** How long a beat lasts, in cycles: whole ones and 1/256. */
const beat=q=>(q.clkdiv>>>16||65536)+bits(q.clkdiv,8,8)/256;
const when=q=>q.from+Math.floor(q.k*beat(q));

export class Pio{
 constructor(units){this.units=units;}
 /** The first beat of a state machine from a cycle on. */
 arm(q,from){const every=beat(q);q.k=Math.max(q.k,Math.ceil((from-q.from)/every-1e-9));while(when(q)<from)q.k++;q.due=when(q);}
 /** Something has changed that a state machine may be waiting for. */
 wake(s,p,why,late=1){const now=this.units.when(s);p.sm.forEach((q,i)=>{if(q.stalled&&(p.on>>i&1||q.forced>=0)&&q.due===Infinity&&(why===null||why===q.stalled))this.arm(q,now+late);});}
 due(s){let at=Infinity;for(const p of s.pio)if(p)for(const q of p.sm)if(q.due<at)at=q.due;return at;}
 /** All that have a beat at this cycle, in their order. */
 fire(s){const {now}=this.units;for(let n=0;n<2;n++){const p=s.pio[n];if(p)for(let i=0;i<4;i++)if(p.sm[i].due<=now)this.beat(s,p,n,i);}}
 beat(s,p,n,i){
  const q=p.sm[i];q.k++;const forced=q.forced>=0,ins=forced?q.forced:p.mem[q.pc],from=q.pc;
  const wait=this.run(s,p,n,i,ins,forced);if(wait){q.stalled=wait;q.due=wait==='beat'?when(q):Infinity;if(wait==='beat')q.stalled=null;return;}
  q.stalled=null;if(forced&&q.forced===ins)q.forced=-1;void from;const sides=q.pins>>>29,delay=q.forced>=0?0:bits(ins,8,5-sides);q.k+=delay;q.due=p.on>>i&1||q.forced>=0?when(q):Infinity;
 }
 /** Changes some of the pins that a block gives, or their directions. */
 set(s,p,n,what,value,mask){const old=p[what],now=(old&~mask|value&mask)>>>0;if(now===old)return;p[what]=now;const {func}=s,mine=6+n;for(let d=(now^old)>>>0;d;d&=d-1){const pin=31-Math.clz32(d&-d);if(func[pin]===mine)this.units.refresh(s,pin);}}
 seen(s){let w=0;const {levels,g}=s;for(let i=0;i<30;i++)if(levels[i]&&g[i]&IN)w|=1<<i;return w>>>0;}
 /** What a block sees of a pin: nothing if its input is off. */
 level(s,pin){return s.levels[pin]&&s.g[pin]&IN?1:0;}
 listens(s,at,n){for(let i=0;i<n;i++){const pin=(at+i)%32;if(pin<30)s.heard[pin>>3]|=1<<(pin&7);}}
 /** Runs an instruction. What it answers is what it waits for, or nothing when it is done. */
 run(s,p,n,i,ins,forced=false){
  const q=p.sm[i],op=ins>>>13,arg=ins>>>5&7,num=ins&31,sides=q.pins>>>29;
  if(sides){const optional=q.exec>>>30&1,field=bits(ins,13-sides,sides),count=sides-optional;if(count&&(!optional||field>>>count&1)){const base=bits(q.pins,10,5);this.set(s,p,n,q.exec>>>29&1?'oe':'out',turned(field&low(count),base),turned(low(count),base));}}
  const next=()=>{if(!forced)q.pc=q.pc===bits(q.exec,12,5)?bits(q.exec,7,5):q.pc+1&31;},auto=q.shift>>>17&1;
  // With the automatic pull, the register is filled whenever it is empty, except by an OUT, which waits for the next beat.
  if(auto&&op!==3&&q.out>=pull(q))this.refill(s,p,n,i);
  switch(op){
  case 0:{
   let yes=true;switch(arg){case 1:yes=!q.x;break;case 2:yes=q.x!==0;q.x=q.x-1>>>0;break;case 3:yes=!q.y;break;case 4:yes=q.y!==0;q.y=q.y-1>>>0;break;case 5:yes=q.x!==q.y;break;case 6:{const pin=bits(q.exec,24,5);this.listens(s,pin,1);yes=!!this.level(s,pin);break;}case 7:yes=q.out<pull(q);}
   if(yes)q.pc=num;else next();return null;}
  case 1:{
   const wanted=ins>>>7&1,source=ins>>>5&3;if(source===2){const flag=num&16?num&4|(num+i&3):num&7,on=p.irq>>>flag&1;if(on!==wanted)return 'irq';if(wanted){p.irq&=~(1<<flag);this.changed(s,p);}next();return null;}
   const pin=source?(bits(q.pins,15,5)+num)%32:num;this.listens(s,pin,1);if(this.level(s,pin)!==wanted)return 'pin';next();return null;}
  case 2:{
   const count=num||32,full=q.shift>>>16&1&&q.in+count>=push(q);if(full&&q.rx.length>=roomRx(q))return 'rx';
   const v=arg===0?this.read(s,q,count):arg===1?q.x:arg===2?q.y:arg===6?q.isr:arg===7?q.osr:0,w=(v&low(count))>>>0;
   q.isr=count===32?w:q.shift>>>18&1?(q.isr>>>count|w<<32-count)>>>0:(q.isr<<count|w)>>>0;q.in=Math.min(32,q.in+count);if(full){q.rx=[...q.rx,q.isr];q.isr=0;q.in=0;this.moved(s,n,i);}next();return null;}
  case 3:{
   const count=num||32;if(auto&&q.out>=pull(q))return this.refill(s,p,n,i)?'beat':'tx';
   const right=q.shift>>>19&1,v=right?(q.osr&low(count))>>>0:count===32?q.osr:q.osr>>>32-count;q.osr=count===32?0:right?q.osr>>>count:q.osr<<count>>>0;q.out=Math.min(32,q.out+count);if(auto&&q.out>=pull(q))this.refill(s,p,n,i);
   if(arg===5){q.pc=v&31;return null;}next();if(arg===0||arg===4)this.give(s,p,n,q,arg===4?'oe':'out',v);else if(arg===1)q.x=v;else if(arg===2)q.y=v;else if(arg===6){q.isr=v;q.in=count;}else if(arg===7)q.forced=v&0xffff;return null;}
  case 4:{
   const some=ins>>>6&1,blocks=ins>>>5&1;if(ins>>>7&1){
    if(some&&q.out<pull(q)||auto&&q.out===0){next();return null;}if(!q.tx.length){if(blocks){p.debug|=1<<24+i;return 'tx';}q.osr=q.x;q.out=0;next();return null;}
    q.osr=q.tx[0];q.tx=q.tx.slice(1);q.out=0;this.moved(s,n,i);next();return null;}
   if(some&&q.in<push(q)){next();return null;}if(q.rx.length>=roomRx(q)){if(blocks)return 'rx';p.debug|=1<<i;}else{q.rx=[...q.rx,q.isr];this.moved(s,n,i);}q.isr=0;q.in=0;next();return null;}
  case 5:{
   const source=num&7,how=num>>>3&3;let v=source===0?this.read(s,q,32):source===1?q.x:source===2?q.y:source===5?(q.exec>>>4&1?q.rx:q.tx).length<(q.exec&15)?0xffffffff:0:source===6?q.isr:source===7?q.osr:0;if(how===1)v=~v>>>0;else if(how===2)v=reversed(v);
   if(arg===5){q.pc=v&31;return null;}next();if(arg===0)this.give(s,p,n,q,'out',v);else if(arg===1)q.x=v;else if(arg===2)q.y=v;else if(arg===4)q.forced=v&0xffff;else if(arg===6){q.isr=v;q.in=0;}else if(arg===7){q.osr=v;q.out=0;}return null;}
  case 6:{
   const flag=num&16?num&4|(num+i&3):num&7;if(q.raised){if(p.irq>>>flag&1)return 'irq';q.raised=false;next();return null;}
   const old=p.irq;p.irq=ins>>>6&1?old&~(1<<flag):old|1<<flag;if(old!==p.irq)this.changed(s,p);if(ins>>>5&1&&!(ins>>>6&1)){q.raised=true;return 'irq';}next();return null;}
  default:{
   if(arg===0||arg===4){const base=bits(q.pins,5,5),count=bits(q.pins,26,3);this.set(s,p,n,arg?'oe':'out',turned(num&low(count),base),turned(low(count),base));}else if(arg===1)q.x=num;else if(arg===2)q.y=num;next();return null;}
  }
 }
 give(s,p,n,q,what,v){const base=bits(q.pins,0,5),count=Math.min(32,bits(q.pins,20,6));this.set(s,p,n,what,turned((v&low(count))>>>0,base),turned(low(count),base));}
 read(s,q,count){const base=bits(q.pins,15,5);this.listens(s,base,count);return turned(this.seen(s),32-base);}
 refill(s,p,n,i){const q=p.sm[i];if(!q.tx.length){p.debug|=1<<24+i;return false;}q.osr=q.tx[0];q.tx=q.tx.slice(1);q.out=0;this.moved(s,n,i);return true;}
 /** A queue has changed: whoever fills it or empties it may go on. */
 moved(s){s.look=true;this.units.dma.poke(s);}
 changed(s,p){s.look=true;this.wake(s,p,'irq');}
 // ---- Queues, from the side of the processor and of the DMA ----
 canPut(s,n,i){const q=s.pio[n]?.sm[i];return !q||q.tx.length<roomTx(q);}
 canTake(s,n,i){return !!s.pio[n]?.sm[i].rx.length;}
 put(s,n,i,v){const p=this.of(s,n),q=p.sm[i];if(q.tx.length>=roomTx(q)){p.debug|=1<<16+i;return;}q.tx=[...q.tx,v>>>0];if(q.stalled==='tx'&&(p.on>>i&1||q.forced>=0)&&q.due===Infinity){
   // The automatic pull does not wait for the instruction: the register is full by the next beat.
   if(q.shift>>>17&1&&q.out>=pull(q)&&(q.forced>=0?q.forced:p.mem[q.pc])>>>13===3)this.refill(s,p,n,i);this.arm(q,this.units.when(s)+1);this.units.schedule(s);}}
 take(s,n,i){const p=this.of(s,n),q=p.sm[i];if(!q.rx.length){p.debug|=1<<8+i;return 0;}const v=q.rx[0];q.rx=q.rx.slice(1);if(q.stalled==='rx'){this.wake(s,p,'rx');this.units.schedule(s);}return v;}
 of(s,n){if(!s.pio[n]){s.pio=s.pio.slice();s.pio[n]=newPio();}return s.pio[n];}
 /** What asks for an interrupt: the queues and the first four flags. */
 raw(p){let w=(p.irq&15)<<8;p.sm.forEach((q,i)=>{if(q.rx.length)w|=1<<i;if(q.tx.length<roomTx(q))w|=16<<i;});return w;}
 asks(s,n,line){const p=s.pio[n];return !!p&&((this.raw(p)&p.inte[line]|p.force[line])!==0);}
 // ---- Registers ----
 load(s,n,at){
  const p=this.of(s,n);if(at>=0xc8&&at<0x128){const i=Math.floor((at-0xc8)/24),q=p.sm[i];switch((at-0xc8)%24){case 0:return q.clkdiv;case 4:return (q.exec|(q.forced>=0?0x80000000:0))>>>0;case 8:return q.shift;case 12:return q.pc;case 16:return q.forced>=0?q.forced:p.mem[q.pc];default:return q.pins;}}
  if(at>=0x20&&at<0x30)return this.take(s,n,(at-0x20)/4);
  switch(at){
   case 0:return p.on;case 4:{let w=0;p.sm.forEach((q,i)=>{if(q.rx.length>=roomRx(q))w|=1<<i;if(!q.rx.length)w|=1<<8+i;if(q.tx.length>=roomTx(q))w|=1<<16+i;if(!q.tx.length)w|=1<<24+i;});return w>>>0;}
   case 8:return p.debug>>>0;case 12:return p.sm.reduce((w,q,i)=>w|q.tx.length<<8*i|q.rx.length<<8*i+4,0)>>>0;case 0x30:return p.irq;case 0x3c:return p.out;case 0x40:return p.oe;case 0x44:return 0x200404;
   case 0x128:return this.raw(p);case 0x12c:return p.inte[0];case 0x130:return p.force[0];case 0x134:return this.raw(p)&p.inte[0]|p.force[0];case 0x138:return p.inte[1];case 0x13c:return p.force[1];case 0x140:return this.raw(p)&p.inte[1]|p.force[1];}
  return 0;
 }
 store(s,n,at,v){
  const p=this.of(s,n),now=Math.ceil(this.units.when(s)-1e-9);
  if(at>=0x10&&at<0x20){this.put(s,n,(at-0x10)/4,v);return;}if(at>=0x48&&at<0xc8){p.mem=p.mem.slice();p.mem[(at-0x48)/4]=v;return;}
  if(at>=0xc8&&at<0x128){
   const i=Math.floor((at-0xc8)/24),q=p.sm[i];switch((at-0xc8)%24){
    case 0:q.clkdiv=v&0xffffff00;q.from=now;q.k=0;if(q.due<Infinity)this.arm(q,now+1);break;
    case 4:q.exec=v&0x7fffffff;if(v>>>17&7)this.units.note(s,'PIO: OUT_STICKY y la habilitación de salida por un bit (OUT_EN) no se simulan.');break;
    // Joining the two queues of a state machine empties them.
    case 8:if((q.shift^v)>>>30){q.tx=[];q.rx=[];}q.shift=v>>>0;break;
    // It takes the place of another one that was still waiting, and goes on by itself even if the machine is stopped.
    case 16:{
     if(q.forced>=0){q.forced=-1;q.raised=false;}const held=q.stalled,w=this.run(s,p,n,i,v&0xffff,true);q.stalled=null;if(w){q.forced=v&0xffff;q.stalled=w==='beat'?null:w;q.due=w==='beat'?now+1:Infinity;}
     else if(q.forced>=0||held&&p.on>>i&1){q.due=Infinity;this.arm(q,now+1);}break;}
    case 20:q.pins=v>>>0;}
   this.units.schedule(s);return;
  }
  switch(at){
   case 0:{
    for(let i=0;i<4;i++){const q=p.sm[i];if(v>>>4+i&1)Object.assign(q,{isr:0,in:0,out:32,forced:-1,raised:false,stalled:null});if(v>>>8+i&1){q.from=now;q.k=0;}
     const on=v>>>i&1,was=p.on>>>i&1;if(on&&(!was||v>>>4+i&1||v>>>8+i&1))this.arm(q,now+1);else if(!on&&(was||q.forced<0))q.due=Infinity;}
    p.on=v&15;break;}
   case 8:p.debug&=~v;break;case 0x30:{const old=p.irq;p.irq&=~v;if(old!==p.irq)this.changed(s,p);break;}case 0x34:{const old=p.irq;p.irq|=v&255;if(old!==p.irq)this.changed(s,p);break;}
   case 0x12c:p.inte[0]=v&0xfff;s.look=true;break;case 0x130:p.force[0]=v&0xfff;s.look=true;break;case 0x138:p.inte[1]=v&0xfff;s.look=true;break;case 0x13c:p.force[1]=v&0xfff;s.look=true;break;
  }
  this.units.schedule(s);
 }
}
