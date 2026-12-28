// A program of the SDK of the Pico: the machine of dist/c with what an RP2040 has. One core runs main(), and the interrupts
// come in the middle of it. A function that waits stays where it was until something happens that may be what it waits for.
import {CMachine,Halt} from '../c/machine.mjs';
import {allocate} from '../c/library.mjs';
import {PicoUnits,LEVEL,OUT,UP,DOWN,IN,SIO,PWM,CLOCK} from './units.mjs';

export const RAM=0x20000000,ROOM=264*1024,STACK=8192,DATA=RAM+STACK,FUNCTIONS=0x10000000,KEPT=0x30000000;
const ENTRY=30,EXIT=20,WAKES=Infinity;
export const TIMER=0,WRAP=4,PIO_IRQ=7,DMA_IRQ=11,GPIO_IRQ=13,UART_IRQ=20;
const PIO_AT=0x50200000,near=(at,from,size)=>at>=from&&at<from+size;

const clearsWithOne=at=>near(at,PIO_AT,0x200000)?[8,0x30].includes(at&0xfff):near(at,0x50000000,0x1000)?[0x400,0x40c,0x410,0x41c].includes(at&0xfff):at===0x400500a4;

export class PicoMachine extends CMachine{
 constructor(chip,program,natives){
  const data=program.memory.data.at-RAM;if(data>ROOM-16384)throw Error(`Las variables ocupan ${data-STACK} bytes y la Pico tiene ${ROOM} para todo el programa`);
  super(program,natives,{base:RAM,size:Math.min(ROOM,Math.ceil((data+8192)/16384)*16384),low:0});
  Object.assign(this,{chip,linkage:16,perByte:.5,wordBits:32,heapStep:8,pace:.2,floatPace:1,doubleKind:9,intKind:5,pointerKind:4,charSigned:false,traps:false,functionsAt:{at:FUNCTIONS,step:4},units:new PicoUnits(chip),main:this.index('main')});
  this.units.vm=this;this.units.answered=(s,need,code)=>{const {v}=s;v.S[v.S.length-1]=code;s.converted=code;v.wait=s.cycle+need.time*s.hz;};
 }
 start(more={}){
  const s={cycle:0,next:Infinity,stop:false,error:null,check:0,asleep:false,deep:0,restarts:0,again:false};this.units.start(s,more);
  Object.assign(s,{m:this.image.slice(),heap:[],v:null,calls:[],irqs:{},enabled:0,inIsr:false,locked:0,taken:0,raised:{},masks:{},callback:-1,event:false,series:null,random:0,line:[],buses:{},spiMode:[0,0],converted:0,channel:0,bootAt:0});
  s.v=this.thread(this.main,RAM+STACK,[]);s.v.floor=RAM+64;return s;
 }
 copy(s){const c={...s,m:s.m.slice(),v:this.copyThread(s.v)};this.units.copy(c);return c;}
 heapFrom(){return Math.ceil(this.dataEnd/8)*8+8;}
 heapEnd(){return RAM+ROOM;}
 grow(s,to){const need=to-RAM;if(need<=s.m.length)return;const m=new Uint8Array(Math.min(ROOM,Math.ceil(need/32768)*32768));m.set(s.m);s.m=m;}
 room(s,n){const at=allocate(this,s,n);if(!at)throw new Halt('No queda memoria: el programa pidió más de la que tiene el chip');return at;}
 overflow(){return 'La pila se quedó sin memoria: hay demasiadas llamadas una dentro de otra, o variables locales muy grandes';}
 note(s,text){this.units.note(s,text);}
 busy(s,n){if(n<=40){s.cycle+=n;return;}s.v.wait=Math.max(s.v.wait,s.cycle)+n;}
 us(s,n){return Number(n)*s.hz/1e6;}
 micros(s){return Math.floor(this.units.timeOf(s)*1e6+1e-4);}
 /** Whoever calls this waits, and is asked again when something changes. */
 hold(s){s.v.wait=WAKES;}

 // ---- What is not memory ----
 outside(s,kind,at,v,writes=false){
  const place='0x'+at.toString(16).padStart(8,'0');if(at<0x4000)throw new Halt(at<256?`Hard fault: el programa ${writes?'escribió en':'usó'} un puntero nulo`:`Hard fault: el programa ${writes?'escribió':'leyó'} fuera de su memoria, en ${place}`);
  if(at<0x40000000||at%4&&kind>1&&!(at%2===0&&kind<4))throw new Halt(`Hard fault: el programa ${writes?'escribió':'leyó'} fuera de su memoria, en ${place}`);
  s.cycle+=1;if(!writes){const w=this.load(s,at-at%4)>>>8*(at%4);return [w&255,w<<24>>24,w&65535,w<<16>>16,w>>>0,w|0][kind]??0;}
  let w=Number(v)>>>0;if(kind<2)w=(w&255)*0x1010101;else if(kind<4)w=(w&65535)*0x10001;at-=at%4;
  // Every register of a unit is there four times: to write it, and to turn over, set or clear some of its bits.
  // Where a one clears a bit, each of them only touches the bits that it is given.
  const how=at<0x60000000?at>>>12&3:0,own=how?at-how*0x1000:at;if(how&&!clearsWithOne(own)){const old=this.load(s,own,true);w=(how===1?old^w:how===2?old|w:old&~w)>>>0;}this.store(s,own,w);
 }
 load(s,at,quiet=false){
  const {units}=this,all=bit=>{let w=0;for(let n=0;n<30;n++)if(s.g[n]&bit)w|=1<<n;return w>>>0;};
  if(at>=0xd0000000)switch(at&0xfff){case 0:return 0;case 4:{for(let n=0;n<30;n++)s.heard[n>>3]|=1<<(n&7);return units.pio.seen(s);}case 0x10:case 0x14:case 0x18:case 0x1c:return all(LEVEL);case 0x20:case 0x24:case 0x28:case 0x2c:return all(OUT);default:return 0;}
  if(near(at,PIO_AT,0x200000))return units.pio.load(s,at>>>20&1?1:0,at&0xfff);if(near(at,0x50000000,0x1000))return units.dma.load(s,at&0xfff);
  if(near(at,0x40050000,0x1000)){const o=at&0xfff;if(o<0xa0){const k=Math.floor(o/20),q=s.pwm[k],w=q.next||q;switch(o%20){case 0:return +q.on|+q.double<<1|q.invert[0]<<2|q.invert[1]<<3|q.mode<<4;case 4:return q.div;case 8:return units.pwmCount(s,k);case 12:return w.cc[0]|w.cc[1]<<16;default:return w.top;}}return o===0xa0?s.pwm.reduce((m,q,k)=>m|+q.on<<k,0):o===0xa4||o===0xb0?(units.pwmChanged(s),o===0xa4?s.pwmRaised:s.pwmRaised&s.pwmAsks|s.pwmForce):o===0xa8?s.pwmAsks:o===0xac?s.pwmForce:0;}
  if(near(at,0x40054000,0x1000)){const t=this.micros(s);return [8,0x24].includes(at&0xfff)?Math.floor(t/2**32)>>>0:[12,0x28].includes(at&0xfff)?t%2**32>>>0:0;}
  if(near(at,0x4004c000,0x1000))return (at&0xfff)===4?s.converted:(at&0xfff)===0?0x101|s.channel<<12:0;
  if(near(at,0x40014000,0xf0)){const n=at-0x40014000>>3;return at&4?s.func[n]:units.read(s,n)<<17;}
  if(near(at,0x4001c004,0x78)){const g=s.g[(at-0x4001c004)/4];return (g&DOWN?4:0)|(g&UP?8:0)|(g&IN?64:0)|0x12;}
  if(near(at,0x4000c000,0x1000))return (at&0xfff)===8?0x1ffffff:0;if(!quiet)this.once(s,at);return 0;
 }
 store(s,at,v){
  const {units}=this,each=(mask,run)=>{for(let n=0;n<30;n++)if(mask>>>n&1)run(n);};
  if(at>=0xd0000000){const o=at&0xfff,bit=o>=0x20?OUT:LEVEL;if(o<0x10||o>0x2c){this.once(s,at);return;}this.pins(s,o>>2&3,bit,v);return;}
  if(near(at,PIO_AT,0x200000)){units.pio.store(s,at>>>20&1?1:0,at&0xfff,v);return;}if(near(at,0x50000000,0x1000)){units.dma.store(s,at&0xfff,v);return;}
  if(near(at,0x40050000,0x1000)){
   const o=at&0xfff;if(o<0xa0){const k=Math.floor(o/20);switch(o%20){case 0:units.pwmSet(s,k,{on:!!(v&1),double:!!(v&2),invert:[v>>2&1,v>>3&1],mode:v>>4&3});if(v>>4&3)this.note(s,'PWM: contar los pulsos de un pin (PWM_DIV_B) no se simula.');return;case 4:units.pwmSet(s,k,{div:Math.max(16,v&0xfff)});return;case 8:units.pwmCount(s,k,v&65535);return;case 12:units.pwmSet(s,k,{cc:[v&65535,v>>>16]});return;default:units.pwmSet(s,k,{top:v&65535});return;}}
   if(o===0xa0)for(let k=0;k<8;k++)units.pwmSet(s,k,{on:!!(v>>k&1)});else if(o===0xa4){units.pwmChanged(s);s.pwmRaised&=~v;}else if(o===0xa8){s.pwmAsks=v&255;units.pwmChanged(s);s.look=true;}else if(o===0xac){s.pwmForce=v&255;s.look=true;}return;}
  if(near(at,0x40014000,0xf0)){if(at&4)units.select(s,at-0x40014000>>3,v&31);if(v>>8&3||v>>12&3||v>>16&3)this.note(s,'Las inversiones de un pin (gpio_set_outover, gpio_set_inover) no se simulan.');return;}
  if(near(at,0x4001c004,0x78)){units.configure(s,(at-0x4001c004)/4,(v&4?DOWN:0)|(v&8?UP:0)|(v&64?IN:0),DOWN|UP|IN);return;}
  if(near(at,0x4000c000,0x1000))return;this.once(s,at);
 }
 /** Changes many pins at the same instant. how: 0 as they are given, 1 set, 2 clear, 3 turn over. */
 pins(s,how,bit,v,mask=0xffffffff){for(let n=0;n<30;n++){if(!(mask>>>n&1))continue;const b=v>>>n&1,old=s.g[n]&bit?1:0,now=how===0?b:how===1?old|b:how===2?old&~b:old^b;if(now!==old)this.units.configure(s,n,now?bit:0,now?0:bit);}}
 once(s,at){this.note(s,`El registro 0x${at.toString(16)} no se simula: están los de los pines (SIO), el PIO, el DMA, el PWM y el tiempo.`);}
 oneBit(){}

 // ---- Interrupts ----
 asks(s,n){const {pio,dma}=this.units;return n>=PIO_IRQ&&n<PIO_IRQ+4?pio.asks(s,n-PIO_IRQ>>1,n-PIO_IRQ&1):n===DMA_IRQ||n===DMA_IRQ+1?dma.asks(s,n-DMA_IRQ):n===WRAP?(s.pwmRaised&s.pwmAsks|s.pwmForce)!==0:n===GPIO_IRQ?Object.keys(s.masks).some(p=>this.events(s,+p)):n===UART_IRQ||n===UART_IRQ+1?(u=>!!u&&(u.asks&&u.got.length>0||u.offers&&!!u.spare))(s.uarts[n-UART_IRQ]):false;}
 /** What has happened to a pin among what the program asked to know: low 1, high 2, fall 4, rise 8. */
 events(s,n){return ((s.raised[n]||0)|(s.levels[n]?2:1))&(s.masks[n]||0);}
 pending(s){
  if(s.calls.length)return s.calls[0];if(!s.enabled)return null;
  for(let n=0;n<26;n++)if(s.enabled>>>n&1&&this.asks(s,n)){
   if(n===GPIO_IRQ&&s.callback>=0&&!s.irqs[n]){const pin=+Object.keys(s.masks).find(p=>this.events(s,+p)),what=this.events(s,pin);s.raised={...s.raised,[pin]:0};return {index:s.callback,args:[pin,what],kind:{}};}
   const list=s.irqs[n];if(list?.length)return {index:list[0].index,args:[],kind:{rest:list.slice(1).map(h=>h.index)}};throw new Halt(`Se habilitó la interrupción ${n} sin una función que la atienda (irq_set_exclusive_handler)`);}
  return null;
 }
 enterIsr(s,{index,args,kind}){if(s.calls.length)s.calls=s.calls.slice(1);s.inIsr=true;s.taken++;const {v}=s;this.interrupt(s,v,index,args,{...kind,job:v.job},ENTRY);v.job=null;}
 returned(s,v,kind,value){
  s.inIsr=false;s.event=true;s.cycle+=EXIT;v.job=kind.job;if(v.wait===WAKES)v.wait=0;s.look=true;const {alarm,rest}=kind;if(rest?.length){s.calls=[{index:rest[0],args:[],kind:{rest:rest.slice(1)}},...s.calls];}
  if(alarm){const n=Number(value);if(alarm.repeating){if(value)this.alarm(s,{...alarm,at:alarm.every<0?alarm.at-alarm.every:this.micros(s)+alarm.every});else this.write(s,5,alarm.repeating+8,0);}else if(n)this.alarm(s,{...alarm,at:n<0?alarm.at-n:this.micros(s)+n});}
 }
 /** Calls a function at a time, in microseconds since the chip started. */
 alarm(s,a){const n=s.alarms.findIndex(q=>!q),i=n<0?s.alarms.length:n;this.units.set(s,'alarms',i,{...a,due:Math.max(s.cycle,this.units.cycleAt(s,a.at/1e6))});this.units.schedule(s);}
 heed(s){const list=s.events;s.events=[];for(const e of list)if(e.kind==='alarm')s.calls=[...s.calls,{index:e.alarm.index,args:e.alarm.args,kind:{alarm:e.alarm}}];s.look=true;}

 // ---- Running ----
 run(s,until){
  s.stop=false;const {units}=this;s.look=true;
  try{
   while(s.cycle<until&&!s.stop){
    if(s.cycle>=s.next){units.serve(s);if(s.events.length)this.heed(s);if(s.stop)break;}const {v}=s;
    if(s.look){s.look=false;if(!s.inIsr&&!s.locked){const call=this.pending(s);if(call){this.enterIsr(s,call);continue;}}if(v.wait===WAKES)v.wait=0;}
    if(v.done){s.cycle=Math.min(until,Math.max(s.cycle+1,s.next));continue;}
    if(v.wait>s.cycle){s.cycle=Math.min(until,v.wait,Math.max(s.cycle+1,s.next));continue;}
    s.again=false;this.play(s,until);
   }
  }catch(e){if(!(e instanceof Halt))throw e;s.error=e.message;s.failed=this.lineOf(s.v.pc-1);s.stop=true;}
  return s;
 }
}
export {Halt,LEVEL,OUT,UP,DOWN,IN,SIO,PWM,CLOCK};
