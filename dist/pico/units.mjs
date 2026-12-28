// What an RP2040 has around its processor: pins that belong to one unit at a time, PWM, PIO, DMA, converter, serial ports, I²C
// and SPI as masters. The pins and the transfers are those of dist/esp/units.mjs; here is what this chip does in its own way.
// Times are cycles of its processor, whose clock the program may change.
import {EspUnits,LEVEL,OUT,UP,DOWN,DRAIN,IN} from '../esp/units.mjs';
import {Pio,copyPio} from './pio.mjs';
import {Dma,copyDma} from './dma.mjs';

const span=(from,to)=>Array.from({length:to-from+1},(_,i)=>from+i);
export const picoChips={pico:{id:'pico',name:'RP2040',count:30,pins:[...span(0,22),...span(25,28)],inputOnly:[],flashPins:[],adc:[[26,27,28]],dac:[],uarts:[[null,null],[null,null]],up:[],down:span(0,29),i2c:[4,5]}};
export const CLOCK=125e6;
export const SPI=1,UART=2,I2C=3,PWM=4,SIO=5,PIO0=6,NONE=31;
/** Which unit and which of its wires is on a pin, for each function. */
export const roleOf=(n,func)=>func===UART?{unit:n+4>>3&1,wire:['tx','rx','cts','rts'][n&3]}:func===I2C?{unit:n>>1&1,wire:n&1?'scl':'sda'}:func===SPI?{unit:n>>3&1,wire:['miso','cs','sclk','mosi'][n&3]}:func===PWM?{unit:n>>1&7,wire:n&1}:null;
const slice=()=>({on:false,from:0,held:0,top:65535,cc:[0,0],div:16,double:false,invert:[0,0],mode:0,next:null});

export class PicoUnits extends EspUnits{
 constructor(chip){
  super(chip);Object.assign(this.chip,{clock:CLOCK});this.monitor=-1;this.pio=new Pio(this);this.dma=new Dma(this);
  // Those of the ESP32 that this chip does not have never have anything to do.
  this.clocks.push({due:s=>this.pio.due(s),fire:s=>this.pio.fire(s)},{due:s=>this.dma.due(s),fire:s=>this.dma.fire(s)},{due:s=>s.pwmDue,fire:s=>this.pwms(s)},{due:s=>this.first(s.alarms,'due'),fire:s=>this.each(s,'alarms','due',(a,n)=>{this.set(s,'alarms',n,null);s.events=[...s.events,{kind:'alarm',alarm:a}];})});
 }
 start(s,{watch=null,cause=1}={}){
  const {chip}=this;Object.assign(s,{ee:{},watch:watch||this.ports.map(()=>255),ext:new Uint8Array(this.ports.length),heard:new Uint8Array(this.ports.length),compares:false,above:0,need:null,edge:null,notes:null,text:'',typed:null,typedAt:0,g:new Uint8Array(chip.count).fill(DOWN|IN),func:new Uint8Array(chip.count).fill(NONE),from:new Int16Array(chip.count).fill(-1),wave:new Uint8Array(chip.count),sig:new Float64Array(chip.count+2),levels:new Uint8Array(chip.count),
   ledc:{timers:[],channels:[]},ledcDue:Infinity,uarts:[],i2c:[],spi:[],waves:[],timers:[],alarms:[],listens:{},dac:[null,null],cause,events:[],pio:[null,null],dma:null,pwm:Array.from({length:8},slice),pwmDue:Infinity,pwmRaised:0,pwmAsks:0,pwmForce:0,look:false,hz:CLOCK,peri:CLOCK,time0:0,cycle0:0,tick:1/CLOCK});
  for(let n=0;n<chip.count;n++)this.refresh(s,n);this.schedule(s);
 }
 copy(s){super.copy(s);s.func=s.func.slice();s.pio=s.pio.map(p=>p&&copyPio(p));if(s.dma)s.dma=copyDma(s.dma);return s;}
 hertz(s){return s.hz;}
 timeOf(s,cycle=s.cycle){return s.time0+(cycle-s.cycle0)*s.tick;}
 cycleAt(s,time){return s.cycle0+Math.floor((time-s.time0)/s.tick+1e-3);}
 /** Changes the clock: what is measured in time keeps its time. */
 clock(s,hz,peri){const time0=this.timeOf(s),old=s.hz;Object.assign(s,{time0,cycle0:s.cycle,hz,peri,tick:1/hz});s.alarms=s.alarms.map(a=>a&&{...a,due:s.cycle+(a.due-s.cycle)*hz/old});s.uarts=s.uarts.map(u=>u&&{...u,clock:hz});this.schedule(s);}
 bit(u){return u.clock/u.baud;}

 // ---- Pins ----
 /** The other half of what a pin does: its function says who has it. */
 select(s,n,func){
  if(s.func[n]===func)return;s.func[n]=func;const r=roleOf(n,func);s.from[n]=func===SIO||func===NONE?-1:func;
  // A line rests as its unit leaves it.
  if(r&&func!==PWM)s.wave[n]=func===SPI?r.wire==='cs'?1:s.spiMode?.[r.unit]>>1&1:1;if(func===UART)this.wires(s,r.unit);this.refresh(s,n);if(func===PWM)this.pwmChanged(s);
 }
 gives(s,n){
  const func=s.func[n];if(func===SIO)return [(s.g[n]&OUT)!==0,s.g[n]&LEVEL];if(func>=PIO0&&func<PIO0+2){const p=s.pio[func-PIO0];return p?[(p.oe>>>n&1)===1,p.out>>>n&1]:[false,0];}
  if(func===I2C)return [!s.wave[n],0];if(func===PWM)return [true,s.wave[n]];if(func===UART)return [(n&3)===0||(n&3)===3,(n&3)===3?0:s.wave[n]];if(func===SPI)return [(n&3)!==0,s.wave[n]];return [false,0];
 }
 sense(s,n,level){if(s.levels[n]===level)return;super.sense(s,n,level);
  // Two beats go by before a state machine sees a pin.
  let any=false;for(const p of s.pio)if(p&&(p.on||p.sm.some(q=>q.forced>=0))){this.pio.wake(s,p,'pin',2);any=true;}if(any&&this.now===null)this.schedule(s);}
 hear(s,key,q,level){if(q.kind!=='edge'){super.hear(s,key,q,level);return;}s.raised={...s.raised,[q.pin]:(s.raised[q.pin]||0)|(level?8:4)};s.look=true;if(!s.stop)s.next=Math.min(s.next,this.when(s));}
 /** The pin that has a wire of a unit, or -1. */
 pinOf(s,func,unit,wire){for(let n=0;n<this.chip.count;n++)if(s.func[n]===func){const r=roleOf(n,func);if(r.unit===unit&&r.wire===wire)return n;}return -1;}
 // The console is the USB, so that a serial port is only its pins.
 openUart(s,n,q){const u=super.openUart(s,n,{...q,tx:null,rx:null});this.set(s,'uarts',n,{...u,clock:s.hz});this.wires(s,n);return s.uarts[n];}
 // Its queue offers room when it goes down through an eighth of its size, until it is filled again.
 sent(s,u,n){super.sent(s,u,n);const now=s.uarts[n];if(u.queue.length>4&&now.queue.length<=4){this.set(s,'uarts',n,{...now,spare:true});s.look=true;}}
 send(s,n,bytes){super.send(s,n,bytes);const u=s.uarts[n];if(u.spare&&u.queue.length>4)this.set(s,'uarts',n,{...u,spare:false});}
 wires(s,n){const u=s.uarts[n];if(!u)return;const tx=this.pinOf(s,UART,n,'tx'),rx=this.pinOf(s,UART,n,'rx');this.set(s,'uarts',n,{...u,tx:tx<0?null:tx,rx:rx<0?null:rx});if(rx>=0)this.listen(s,'uart'+n,{kind:'uart',port:n,pin:rx});else this.forget(s,'uart'+n);}

 // ---- PWM: eight counters, each one with two outputs ----
 periodOf(q){return (q.top+1)*(q.double?2:1)*q.div/16;}
 countOf(s,q,cycle){const k=q.on?Math.floor((cycle-q.from)*16/q.div+1e-6):q.held,all=(q.top+1)*(q.double?2:1),at=k%all;return q.double&&at>q.top?all-1-at:at;}
 /** What an output gives at a cycle, and when it changes. */
 outputOf(q,i,cycle){
  const cc=Math.min(q.cc[i],q.top+1),step=q.div/16,period=this.periodOf(q),flip=q.invert[i];if(!q.on){const at=q.held;return [(at<cc?1:0)^flip,Infinity];}
  const all=period/step,at=((cycle-q.from)/step+1e-3)%all;if(cc===0||cc>q.top)return [(cc?1:0)^flip,Infinity];const begin=cycle-(at-1e-3)*step;
  if(!q.double)return [(at<cc?1:0)^flip,begin+(at<cc?cc*step:period)];
  const rise=all-cc;return [(at<cc||at>=rise?1:0)^flip,begin+(at<cc?cc:at<rise?rise:all+cc)*step];
 }
 pwms(s){
  const now=this.now??s.cycle;let due=Infinity;const list=s.pwm.slice();
  for(let k=0;k<8;k++){
   let q=list[k];const mine=[2*k,2*k+1,2*k+16,2*k+17].filter(n=>s.func[n]===PWM);if(!q.on&&!mine.length)continue;
   const watched=mine.filter(n=>this.seen(s,n)||s.pio.some(p=>p?.on)||Object.values(s.listens).some(l=>l.pin===n));
   if(q.on){
    const period=this.periodOf(q),turns=Math.floor((now-q.from+1e-3)/period);
    if(turns>0){s.pwmRaised|=1<<k;if(s.pwmAsks>>k&1)s.look=true;this.dma.credit(s,24+k);q={...q,from:q.from+turns*period,...(q.next?{top:q.next.top,cc:q.next.cc,next:null}:{})};}
    // The end of a period only matters to whoever is waiting for it.
    if(q.next||s.pwmAsks>>k&1||this.dma.paced(s,24+k))due=Math.min(due,q.from+this.periodOf(q));
   }
   list[k]=q;for(const n of mine){const [level,next]=this.outputOf(q,n&1,now);this.drive(s,n,level);if(watched.includes(n))due=Math.min(due,next);}
  }
  s.pwm=list;s.pwmDue=due;
 }
 pwmChanged(s){const old=this.now;if(old===null)this.now=s.cycle;this.pwms(s);this.now=old;this.schedule(s);}
 /** Changes a counter. Its top and its levels wait for the end of the period, as in the chip, if it is running. */
 pwmSet(s,k,change){
  let q=s.pwm[k];const now=Math.ceil(this.when(s)-1e-9),{top,cc,on,...rest}=change;if((on!==undefined&&on!==q.on||rest.div!==undefined||rest.double!==undefined)&&q.on){const at=(now-q.from)*16/q.div%((q.top+1)*(q.double?2:1));q={...q,held:Math.floor(at+1e-6)};q.from=now-q.held*(rest.div??q.div)/16;}
  if(on&&!q.on)q={...q,from:now-q.held*(rest.div??q.div)/16};if(on===false&&q.next)q={...q,...q.next,next:null};q={...q,...rest,...(on===undefined?{}:{on})};
  if(top!==undefined||cc!==undefined){const old=q.next||q,next={top:top??old.top,cc:cc??old.cc};q=q.on?{...q,next}:{...q,...next,next:null};}
  this.set(s,'pwm',k,q);this.pwmChanged(s);
 }
 pwmCount(s,k,v){const q=s.pwm[k];if(v===undefined)return this.countOf(s,q,this.when(s));this.set(s,'pwm',k,{...q,held:v,from:this.when(s)-v*q.div/16});this.pwmChanged(s);}

 // ---- Converter ----
 // The channel without a pin is the sensor of temperature: 0.706 V at 27 °C.
 channel(need){return need.pin===null?{ref:0,pin:null,volts:.706}:{ref:0,pin:[need.pin>>3,need.pin&7]};}
 sampled(s,volts,reference){const {need}=s;s.need=null;this.answered?.(s,need,Math.max(0,Math.min(4095,Math.floor(volts/reference*4096))));}
}
export {LEVEL,OUT,UP,DOWN,DRAIN,IN};
