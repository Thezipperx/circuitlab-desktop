// What an ESP32 has around its processor, as the drivers of ESP-IDF use it: pins that take any signal, PWM, converters, serial
// ports, I²C and SPI as masters, and the player of pulses that drives the LED strips. As in the AVR, nothing here remembers:
// the state is given to it. Times are cycles of the processor.
const span=(from,to)=>Array.from({length:to-from+1},(_,i)=>from+i);
export const espChips={
 esp32:{id:'esp32',name:'ESP32',define:'CONFIG_IDF_TARGET_ESP32',count:40,pins:[...span(0,19),...span(21,23),25,26,27,...span(32,39)],inputOnly:[34,35,36,37,38,39],flashPins:span(6,11),adc:[[36,37,38,39,32,33,34,35],[4,0,2,15,13,12,14,27,25,26]],dac:[25,26],uarts:[[1,3],[10,9],[17,16]],ledc:16,fast:true,cores:2,gpio:0x3ff44000,up:[0,5,15],down:[2,4,12],i2c:[21,22]},
 esp32s3:{id:'esp32s3',name:'ESP32-S3',define:'CONFIG_IDF_TARGET_ESP32S3',count:49,pins:[...span(0,21),...span(26,48)],inputOnly:[],flashPins:span(26,32),adc:[span(1,10),span(11,20)],dac:[],uarts:[[43,44],[17,18],[null,null]],ledc:8,cores:2,gpio:0x60004000,up:[0],down:[],i2c:[8,9]},
 esp32c3:{id:'esp32c3',name:'ESP32-C3',define:'CONFIG_IDF_TARGET_ESP32C3',count:22,pins:span(0,21),inputOnly:[],flashPins:span(12,17),adc:[[0,1,2,3,4],[5]],dac:[],uarts:[[21,20],[null,null]],ledc:6,cores:1,gpio:0x60004000,up:[9],down:[],i2c:[8,9]},
};
export const CLOCK=160e6;
// What each pin does, in one number.
export const LEVEL=1,OUT=2,UP=4,DOWN=8,DRAIN=16,IN=32;
const TEXT=16384,FIFO=128;

export class EspUnits{
 constructor(chip){
  this.chip={...chip,pins:Object.fromEntries(chip.pins.map(n=>[n,[n>>3,n&7]])),clock:CLOCK,voltage:3.3,compare:null,adc12:true};this.monitor=0;this.ports=span(0,Math.ceil(chip.count/8)-1);this.now=null;
  // Everything that has something to do at a cycle of its own.
  this.clocks=[{due:s=>s.ledcDue,fire:s=>this.pwm(s)},{due:s=>this.first(s.uarts,'due'),fire:s=>this.each(s,'uarts','due',(u,n)=>this.sent(s,u,n))},{due:s=>this.first(s.uarts,'look'),fire:s=>this.each(s,'uarts','look',(u,n)=>this.heardBit(s,u,n))},{due:s=>s.typed&&s.typed.at<s.typed.list.length&&s.uarts[0]?.open&&s.uarts[0].got.length<100?Math.max(s.typedAt,this.when(s)):Infinity,fire:s=>this.type(s)},{due:s=>this.first(s.i2c,'due'),fire:s=>this.each(s,'i2c','due',(b,n)=>this.i2c(s,b,n))},{due:s=>this.first(s.spi,'due'),fire:s=>this.each(s,'spi','due',(b,n)=>this.spi(s,b,n))},{due:s=>this.first(s.waves,'due'),fire:s=>this.each(s,'waves','due',(w,n)=>this.wave(s,w,n))},{due:s=>this.first(s.timers,'due'),fire:s=>this.each(s,'timers','due',(t,n)=>this.timer(s,t,n))}];
 }
 first(list,key){let due=Infinity;for(const q of list)if(q&&q[key]<due)due=q[key];return due;}
 each(s,name,key,run){const list=s[name],now=this.now;for(let n=0;n<list.length;n++)if(list[n]&&list[n][key]<=now){run(list[n],n);return;}}
 /** Changes one of a list without touching the others, which another state may be using. */
 set(s,name,n,value){const list=s[name].slice();list[n]=value;s[name]=list;return value;}
 start(s,{eeprom={},watch=null,ext=null,cause=1}={}){
  const {chip}=this,g=new Uint8Array(chip.count);for(const n of chip.up)g[n]=UP|IN;for(const n of chip.down)g[n]=DOWN|IN;
  Object.assign(s,{ee:eeprom,watch:watch||this.ports.map(()=>255),ext:ext||new Uint8Array(this.ports.length),heard:new Uint8Array(this.ports.length),compares:false,above:0,need:null,edge:null,notes:null,text:'',typed:null,typedAt:0,g,from:new Int16Array(chip.count).fill(-1),wave:new Uint8Array(chip.count),sig:new Float64Array(chip.count+2),levels:new Uint8Array(chip.count),
   ledc:{timers:[],channels:[]},ledcDue:Infinity,uarts:[],i2c:[],spi:[],waves:[],timers:[],listens:{},dac:[null,null],cause,events:[],time0:0,cycle0:0,tick:1/CLOCK});
  // The console is the first serial port, at 115200 since the chip starts.
  this.openUart(s,0,{baud:115200});for(let n=0;n<chip.count;n++)this.refresh(s,n);this.schedule(s);
 }
 /** The pins that are connected have changed: what nobody was looking at may be seen now. */
 rewatch(s){this.pwmChanged(s);}
 seen(s,n){return n!==null&&n>=0&&(s.watch[n>>3]>>(n&7)&1)===1;}
 dacTo(s,i,v){const n=this.chip.dac[i];if(s.dac[i]===v)return;const dac=s.dac.slice();dac[i]=v;s.dac=dac;s.sig[this.chip.count+i]=v===null?0:1+v;if(this.seen(s,n)){if(!s.stop)s.edge=this.when(s);s.stop=true;}
 }
 copy(s){for(const k of ['ext','heard','g','from','wave','sig','levels'])s[k]=s[k].slice();return s;}
 note(s,text){if(!s.notes?.includes(text)&&(s.notes?.length??0)<8)s.notes=[...s.notes||[],text];}
 schedule(s){let next=Infinity;for(const c of this.clocks){const due=c.due(s);if(due<next)next=due;}s.next=next;}
 serve(s){this.serveTo(s,s.cycle,true);}
 serveTo(s,cycle,one=false){while(s.next<=cycle&&!(one&&s.stop)){const at=s.next;this.now=at;for(const c of this.clocks)if(c.due(s)<=at){c.fire(s);break;}this.now=null;this.schedule(s);}}
 when(s){return this.now??s.cycle;}
 /** The clock that the times are counted with. */
 hertz(){return CLOCK;}
 timeOf(s,cycle=s.cycle){return cycle/CLOCK;}
 cycleAt(s,time){return Math.floor(time*CLOCK+1e-3);}

 // ---- Pins ----
 /** Changes what a pin does: the bits to turn on and those to turn off. */
 configure(s,n,on,off=0){const g=s.g[n]&~off|on;if(g===s.g[n])return;s.g[n]=g;this.refresh(s,n);}
 /** Gives a pin to one of the units, or back to its own bit. */
 route(s,n,source,level=0){if(n===null||n===undefined||n<0)return;s.from[n]=source;s.wave[n]=level;this.refresh(s,n);}
 drive(s,n,level){if(n===null||n===undefined||n<0||s.wave[n]===level)return;s.wave[n]=level;this.refresh(s,n);}
 /** A pin that is held stays as it is, whatever is asked of it, until it is let go: also while the chip sleeps or starts again. */
 hold(s,n,on){const {[n]:old,...rest}=s.held||{};if(on===!!old)return;s.held=on?{...rest,[n]:{gives:this.gives(s,n),g:s.g[n]}}:Object.keys(rest).length?rest:null;if(!on)this.refresh(s,n);}
 bitsOf(s,n){return s.held?.[n]?.g??s.g[n];}
 gives(s,n){if(s.held){const h=s.held[n];if(h)return h.gives;}const g=s.g[n],level=s.from[n]>=0?s.wave[n]:g&LEVEL;return [(g&OUT)!==0&&!((g&DRAIN)&&level),level];}
 state(s,p,bit){const n=8*p+bit;if(n>=this.chip.count)return {mode:'INPUT',digital:0};const dac=this.chip.dac.indexOf(n);if(dac>=0&&s.dac[dac]!==null)return {mode:'OUTPUT',digital:0,dac:s.dac[dac]};const [out,level]=this.gives(s,n),g=this.bitsOf(s,n);return out?{mode:'OUTPUT',digital:level}:{mode:g&UP?'INPUT_PULLUP':g&DOWN?'INPUT_PULLDOWN':'INPUT',digital:0};}
 refresh(s,n){
  const [out,level]=this.gives(s,n),g=this.bitsOf(s,n),sig=out?16|level:g&(UP|DOWN),wired=s.watch[n>>3]>>(n&7)&1;
  if(sig!==s.sig[n]){s.sig[n]=sig;if(wired){if(!s.stop)s.edge=this.when(s);s.stop=true;}}
  this.sense(s,n,out?level:wired?s.ext[n>>3]>>(n&7)&1:g&UP?1:0);
 }
 sense(s,n,level){if(s.levels[n]===level)return;s.levels[n]=level;for(const [key,q]of Object.entries(s.listens))if(q.pin===n)this.hear(s,key,q,level);}
 input(s,p,levels,at=s.cycle){
  const old=s.ext[p];if(old===levels)return;this.serveTo(s,Math.min(at,s.cycle));s.ext[p]=levels;
  for(let bit=0;bit<8;bit++)if((old^levels)>>bit&1){const n=8*p+bit;if(n<this.chip.count&&!this.gives(s,n)[0])this.sense(s,n,levels>>bit&1);}
 }
 /** What the program reads of a pin: nothing, if its input is off. */
 read(s,n){if(n<0||n>=this.chip.count)return 0;s.heard[n>>3]|=1<<(n&7);return this.bitsOf(s,n)&IN?s.levels[n]:0;}
 listen(s,key,q){s.listens={...s.listens,[key]:q};if(q.on!==false)s.heard[q.pin>>3]|=1<<(q.pin&7);}
 forget(s,key){const {[key]:_,...rest}=s.listens;s.listens=rest;}
 hear(s,key,q,level){
  if(q.kind==='gpio'){if(q.on&&(q.edge===3||q.edge===(level?1:2)||q.edge===(level?5:4)))s.events=[...s.events,{kind:'gpio',pin:q.pin}];}
  else if(q.kind==='pulse')s.events=[...s.events,{kind:'pulse',id:q.id,level}];else if(q.kind==='uart')this.edge(s,q.port,level);else if(q.kind==='scl'){const b=s.i2c[q.port];if(level&&b?.rising){this.set(s,'i2c',q.port,{...b,rising:false,due:this.when(s)+b.half});this.schedule(s);}}
 }

 // ---- PWM ----
 /** What a channel gives at a cycle, and when it changes: high from its point of the period on, for as long as its duty says, even past the end of it. */
 pwmAt(s,c,cycle){
  const t=s.ledc.timers[c.timer];if(!t||!c.on)return [c.idle??0,Infinity];if(t.paused!==undefined)cycle=t.paused;const period=CLOCK/t.frequency,most=2**t.bits,k=Math.floor((cycle-t.from)/period+1e-9),duty=this.dutyAt(s,c,t.from+k*period)/most,start=t.from+k*period+c.hpoint/most*period,fall=start+duty*period,after=cycle+1e-6,early=k>0?fall-period:-Infinity;
  const level=duty<=0?0:duty>=1?1:cycle+1e-6>=start&&cycle+1e-6<fall||cycle+1e-6<early?1:0;if(t.paused!==undefined)return [level,Infinity];
  let next=t.from+(k+1)*period;for(const e of duty>0&&duty<1?[start,fall,early]:[])if(e>after&&e<next)next=e;return [level,duty<=0||duty>=1?c.fade||c.wait?next:Infinity:next];
 }
 // A new duty counts from the next period on, and a fade changes it little by little.
 dutyAt(s,c,cycle){if(c.fade){const {from,to,start,time}=c.fade,f=Math.min(1,Math.max(0,(cycle-start)/time));return Math.round(from+(to-from)*f);}return c.wait&&cycle>=c.wait.at-1e-6?c.wait.duty:c.duty;}
 pwm(s){
  const now=this.now;let due=Infinity;const channels=s.ledc.channels.map((c,i)=>{
   if(!c)return c;if(c.wait&&now>=c.wait.at-1e-6)c={...c,duty:c.wait.duty,wait:null};if(c.fade&&now>=c.fade.start+c.fade.time){c={...c,duty:c.fade.to,fade:null};s.events=[...s.events,{kind:'faded',channel:i}];}
   const [level,next]=this.pwmAt(s,c,now);this.drive(s,c.pin,c.invert?1-level:level);
   // Nobody sees the pulses of a pin without wires: only what ends has to be waited for.
   if(c.fade||c.wait||this.seen(s,c.pin)||Object.values(s.listens).some(q=>q.pin===c.pin))due=Math.min(due,next);return c;});
  s.ledc={...s.ledc,channels};s.ledcDue=due;
 }
 /** After any change in the PWM: puts every channel as it has to be now. */
 pwmChanged(s){const old=this.now;this.now=s.cycle;this.pwm(s);this.now=old;this.schedule(s);}

 // ---- Serial ports ----
 openUart(s,n,{baud=115200,bits=8,parity=0,stops=1,tx,rx}={}){
  const own=this.chip.uarts[n],old=s.uarts[n],u=this.set(s,'uarts',n,{tx:own[0],rx:own[1],queue:[],got:[],ring:[],at:-1,step:0,size:0,keeps:0,frame:0,due:Infinity,from:-1,look:Infinity,place:0,coming:0,room:FIFO,...old,baud,bits,parity,stops,...(tx===undefined?{}:{tx}),...(rx===undefined?{}:{rx})});
  if(u.tx!==null){if(!old||old.tx!==u.tx||s.from[u.tx]<0){if(old&&old.tx!==u.tx)this.route(s,old.tx,-1);s.g[u.tx]=s.g[u.tx]&~DRAIN|OUT;this.route(s,u.tx,100+n,1);}}
  if(u.rx!==null){s.g[u.rx]|=IN;this.listen(s,'uart'+n,{kind:'uart',port:n,pin:u.rx});}this.schedule(s);return u;
 }
 bit(u){return CLOCK/u.baud;}
 frameOf(u,byte){const data=byte&(1<<u.bits)-1;let frame=data<<1,n=u.bits+1;if(u.parity){let ones=0;for(let i=0;i<u.bits;i++)ones^=data>>i&1;frame|=(u.parity===2?ones:1-ones)<<n++;}for(let i=0;i<Math.round(u.stops);i++)frame|=1<<n++;return [frame,n];}
 /** Puts bytes in line to go out. The console shows them when they are written. */
 send(s,n,bytes){
  let u=s.uarts[n];u={...u,queue:[...u.queue,...bytes]};if(u.at<0)u=this.next(s,u,s.cycle);this.set(s,'uarts',n,u);if(n===this.monitor)this.say(s,bytes);this.schedule(s);
 }
 /** What the serial monitor shows. */
 say(s,bytes){const text=String.fromCharCode(...bytes);s.text=(s.text+text).slice(-TEXT);s.told?.push([s.cycle,text]);}
 next(s,u,at){if(!u.queue.length){this.drive(s,u.tx,1);return {...u,at:-1,due:Infinity};}const [frame,size]=this.frameOf(u,u.queue[0]);this.drive(s,u.tx,0);return this.wait(s,{...u,queue:u.queue.slice(1),frame,size,at,step:0});}
 // A line that nobody looks at only has to tell when each byte ends.
 wait(s,u){const seen=u.tx!==null&&s.watch[u.tx>>3]>>(u.tx&7)&1,step=seen?u.step+1:u.size;return {...u,step,due:u.at+step*this.bit(u)};}
 sent(s,u,n){if(u.step<u.size){this.drive(s,u.tx,u.frame>>u.step&1);this.set(s,'uarts',n,this.wait(s,u));return;}const q=this.next(s,u,u.at+u.size*this.bit(u));this.set(s,'uarts',n,q);if(!q.queue.length||q.queue.length<=q.room)s.events=[...s.events,{kind:'sent',port:n}];}
 edge(s,n,level){const u=s.uarts[n];if(!u||level||u.from>=0)return;const from=this.when(s);this.set(s,'uarts',n,{...u,from,place:0,coming:0,look:from+.5*this.bit(u)});this.schedule(s);}
 heardBit(s,u,n){
  const level=s.levels[u.rx],bit=this.bit(u),last=u.bits+(u.parity?1:0)+1;s.heard[u.rx>>3]|=1<<(u.rx&7);if(u.place===0&&level){this.set(s,'uarts',n,{...u,from:-1,look:Infinity});return;}
  if(u.place<last){this.set(s,'uarts',n,{...u,coming:u.place>0&&level?u.coming|1<<u.place-1:u.coming,place:u.place+1,look:u.from+(u.place+1.5)*bit});return;}
  this.set(s,'uarts',n,{...u,from:-1,look:Infinity});if(level)this.receive(s,n,u.coming&(1<<u.bits)-1);
 }
 receive(s,n,byte){const u=s.uarts[n];this.set(s,'uarts',n,{...u,got:u.got.length<4096?[...u.got,byte]:u.got});s.events=[...s.events,{kind:'heard',port:n}];}
 type(s){const {list,at}=s.typed;s.typed={list,at:at+1};s.typedAt=this.now+10*this.bit(s.uarts[0]);this.receive(s,0,list[at]);}

 // ---- I²C, as master: what is to be done comes as a list ----
 /** ops: 'start', 'stop', {write:byte, check}, {read:count, last}. The answer is how many bytes came, or that nobody was there. */
 restI2c(s,n,sda,scl){for(const pin of [sda,scl]){s.g[pin]|=IN|OUT|DRAIN;this.route(s,pin,200+n,1);}}
 startI2c(s,n,{sda,scl,speed,ops,stretch=13e-3,until=Infinity}){for(const pin of [sda,scl]){s.g[pin]|=IN|OUT|DRAIN;if(s.from[pin]!==200+n)this.route(s,pin,200+n,1);}this.listen(s,'scl'+n,{kind:'scl',port:n,pin:scl});s.heard[sda>>3]|=1<<(sda&7);this.set(s,'i2c',n,{sda,scl,half:this.hertz(s)/speed/2,ops,i:0,step:0,count:0,byte:0,got:[],due:s.cycle+this.hertz(s)/speed/2,rising:false,most:Math.round(stretch*this.hertz(s)),until,down:!!s.i2c[n]?.held});this.schedule(s);}
 i2c(s,b,n){
  const now=this.now,op=b.ops[b.i],put=q=>this.set(s,'i2c',n,{...b,...q}),wait=(step,q={})=>put({step,due:now+b.half,...q}),end=(error,q={})=>{put({due:Infinity,done:true,error,...q});s.events=[...s.events,{kind:'i2c',port:n}];};
  // The clock goes up when it is let go: whoever is on the other side may hold it down for a while.
  // Someone may also have put a limit to the whole transfer: both wires are let go.
  if(b.rising||now>=b.until){end('timeout',{held:false,rising:false});this.drive(s,b.scl,1);this.drive(s,b.sda,1);return;}const rise=step=>{put({step,rising:true,due:Math.min(now+b.most,Math.max(now,b.until))});this.drive(s,b.scl,1);const c=s.i2c[n];if(c.rising&&s.levels[b.scl])this.set(s,'i2c',n,{...c,rising:false,due:now+b.half});};
  if(op===undefined){end(null,{held:b.down});return;}
  if(op==='start'){if(b.step===0){if(!b.down&&!s.levels[b.scl]){end('timeout');this.note(s,'La línea SCL de I²C no sube: faltan las resistencias a la alimentación.');return;}this.drive(s,b.sda,1);if(b.down){wait(1);return;}wait(2);return;}if(b.step===1){rise(2);return;}if(b.step===2){if(!s.levels[b.sda]){end('timeout');return;}this.drive(s,b.sda,0);wait(3);return;}this.drive(s,b.scl,0);wait(0,{i:b.i+1,down:true,count:0});return;}
  if(op==='stop'){if(b.step===0){this.drive(s,b.sda,0);wait(1);return;}if(b.step===1){rise(2);return;}this.drive(s,b.sda,1);wait(0,{i:b.i+1,down:false});return;}
  // Nine clocks for each byte: the data is put with the clock down, and read before it goes down again.
  const reads=op.read!==undefined;if(b.step===0){this.drive(s,b.sda,b.count===8?reads?(b.left??op.read)===1&&op.last?1:0:1:reads?1:op.write>>7-b.count&1);wait(1);return;}if(b.step===1){rise(2);return;}
  const level=s.levels[b.sda];s.heard[b.sda>>3]|=1<<(b.sda&7);this.drive(s,b.scl,0);if(b.count<8){wait(0,{count:b.count+1,byte:reads?b.byte<<1&255|level:b.byte});return;}
  if(reads){const left=(b.left??op.read)-1;wait(0,{count:0,byte:0,got:[...b.got,b.byte],left:left||undefined,i:left?b.i:b.i+1});return;}
  if(level&&op.check){wait(0,{ops:['stop'],i:0,count:0,failed:true});return;}wait(0,{count:0,i:b.i+1,failed:b.failed||level&&op.check});
 }

 // ---- SPI, as master ----
 startSpi(s,n,q){
  // Without anything on its wires, the whole transfer is only the time that it takes.
  const quiet=![q.sclk,q.mosi,q.miso].some(p=>this.seen(s,p));this.set(s,'spi',n,{...q,step:quiet?2*q.bits:0,byte:0,out:new Uint8Array(Math.ceil(q.bits/8)),due:s.cycle+q.half*(quiet?2*q.bits+1:1)});
  // The clock rests where this device wants it before it is chosen.
  if(q.sclk>=0)this.drive(s,q.sclk,q.mode>>1&1);if(q.cs>=0)this.configure(s,q.cs,q.csHigh?LEVEL:0,q.csHigh?0:LEVEL);if(!(q.mode&1))this.bitOut(s,q,0);this.schedule(s);}
 bitOut(s,q,k){if(q.mosi<0||k>=q.bits)return;const byte=q.data[k>>3]??0;this.drive(s,q.mosi,q.low?byte>>(k&7)&1:byte>>7-(k&7)&1);}
 spi(s,q,n){
  const now=this.now,k=q.step>>1,first=q.step%2===0,late=q.mode&1,idle=q.mode>>1&1;if(q.step>=2*q.bits){if(q.cs>=0&&!q.keep)this.configure(s,q.cs,q.csHigh?0:LEVEL,q.csHigh?LEVEL:0);this.set(s,'spi',n,{...q,due:Infinity,done:true});s.events=[...s.events,{kind:'spi',port:n}];return;}
  this.drive(s,q.sclk,first?1-idle:idle);let {byte}=q;
  // A byte is written whole, so that a step that is taken again writes the same places.
  if(first!==!!late){const level=q.miso>=0?s.levels[q.miso]:0;if(q.miso>=0)s.heard[q.miso>>3]|=1<<(q.miso&7);byte=byte<<1&255|level;if((k&7)===7||k===q.bits-1){q.out[k>>3]=byte<<7-(k&7);byte=0;}}else this.bitOut(s,q,late?k:k+1);
  this.set(s,'spi',n,{...q,byte,step:q.step+1,due:now+q.half});
 }

 // ---- Pulses one after another ----
 /** list: [level, cycles]. */
 play(s,n,pin,list,after=0,loop=0){s.g[pin]|=OUT;this.set(s,'waves',n,{pin,list,i:0,after,loop,due:s.cycle});this.refresh(s,pin);this.schedule(s);}
 halt(s,n){const w=s.waves[n];if(!w)return;this.set(s,'waves',n,null);this.drive(s,w.pin,w.after);this.schedule(s);}
 wave(s,w,n){if(w.i>=w.list.length&&w.loop&&w.list.length)w={...w,i:0,loop:w.loop-1};if(w.i>=w.list.length){this.drive(s,w.pin,w.after);this.set(s,'waves',n,null);s.events=[...s.events,{kind:'wave',port:n}];return;}const [level,cycles]=w.list[w.i];this.drive(s,w.pin,level);this.set(s,'waves',n,{...w,i:w.i+1,due:this.now+cycles});}

 // ---- Timers that call the program ----
 timer(s,t,n){s.events=[...s.events,{kind:t.kind,id:n,at:t.due}];this.set(s,'timers',n,{...t,due:t.period?t.due+t.period:Infinity,on:!!t.period});}

 // ---- Converters ----
 /** The voltage that a conversion asks for: `need` says the pin and how much is let through. */
 channel(need){return {ref:need.full,pin:[need.pin>>3,need.pin&7]};}
 sampled(s,volts,reference){const {need}=s;s.need=null;const code=Math.max(0,Math.min(4095,Math.round(volts/reference*4095)));this.answered?.(s,need,code>>(12-(need.bits||12)));}
 compare(){}
}
