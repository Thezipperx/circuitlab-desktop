// A sketch that uses the registers of its chip. The interpreter is the same of every sketch, but here its instructions take
// cycles, and what Arduino does goes through the same timers, converter and ports that the sketch may change: as in the
// board, a new prescaler in the timer 0 changes the pace of millis(), and analogWrite() gives way to what TCCR1A says.
import {boardSpecs} from '../mcu-board.mjs';
import {fail} from '../sketch-parser.mjs';
import {api,cast,copyState,initial,interpreter,isFloat,noticeIn,num,pinNumber,printed,scalar} from '../sketch-runtime.mjs';
import {numericType,portCall} from '../sketch-compiler.mjs';
import {Units} from './units.mjs';
import {powerOf} from './chips.mjs';

// What can be asked again and again without changing anything, and gives the same until the next event.
const LOOKS=/^(digitalRead|millis|bitRead|abs|min|max)$|\.(available|peek)$/;
const ENTRY=26,EXIT=22,ROOM=63,SOFTWARE=100;
// Cycles of the functions of Arduino at which nobody looks closely; the others are worked out where they are.
const TAKES={map:640,random:760,sqrt:480,pow:3200,sin:1700,cos:1700,tan:2400,exp:1900,log:1900,min:8,max:8,constrain:16,abs:4,bitRead:12,bit:8,highByte:1,lowByte:1,String:260,F:0,strlen:60,__byteAt:3,sprintf:2600,snprintf:2600,dtostrf:1800,itoa:420};

export class SketchChip{
 constructor(chip,compiled){
  const size=chip.ram+1;Object.assign(this,{chip,compiled,board:compiled.board,b:boardSpecs[compiled.board],size,R:chip.registers,B:chip.bits,reads:new Array(size),writes:new Array(size)});this.units=new Units(chip);this.units.install(this);
  const {units}=this,vector=name=>chip.vectors.indexOf(name),own={};this.perMicro=chip.clock/1e6;
  // Which channel of which timer gives the PWM of a pin.
  this.pwm={};for(const n of Object.keys(chip.pins)){const at=units.place(chip.pins[n]);for(const t of units.timers)t.channels.forEach((c,i)=>{if(c.pin&&c.pin.p===at.p&&c.pin.mask===at.mask&&!this.pwm[n])this.pwm[n]={t,c,i,at:t.odd&&i?this.R.GTCCR:t.odd?this.R.TCCR1:t.regs.A,shift:t.odd?4:6-2*i};});}
  // The interrupts that Arduino has for itself, unless the sketch writes its own.
  own[vector('TIMER0_OVF')]=s=>this.beat(s);chip.uarts.forEach((u,i)=>{const n=u.vector;own[vector(n+'_RX')]=s=>this.took(s,i);own[vector(n+'_UDRE')]=s=>this.pour(s,i);});chip.outside.forEach((pin,i)=>{if(pin)own[vector('INT'+i)]=s=>this.called(s,i);});
  this.tones=units.timers.find(t=>t.index===2&&!chip.small)||units.timers.find(t=>t.wide&&t.spec.n===3)||null;if(this.tones){this.toneN=chip.id==='atmega32u4'?3:2;own[vector(`TIMER${this.toneN}_COMPA`)]=s=>this.sing(s);}
  this.own=own;delete own[-1];this.dutyStep=(chip.clock/1e6);for(const n of Object.keys(chip.pins))units.ear(chip.pins[n],(s,level)=>{if(s.core?.soft)this.edge(s,+n,level);});
  this.usb=!this.b.uarts[0]||this.b.uarts[0][0]===null;this.portOf={};let k=0;this.b.uarts.forEach((u,n)=>{if(u[0]!==null||u[1]!==null)this.portOf[n]=k++;});
 }
 // ---- State ----
 start(more={}){const s={m:new Uint8Array(this.size),pc:0,cycle:0,sreg:0,asleep:false,check:0,next:Infinity,stop:false,error:null};this.units.start(s,more);this.boot(s);return s;}
 /** What Arduino does before setup(): the timers run for millis() and for the PWM, and the converter is ready. */
 boot(s){
  const {R,B,units}=this,put=(name,v)=>{if(R[name]!==undefined)this.store(s,R[name],v);};s.k=initial(this.compiled,{});s.wait=0;s.hold=null;s.core={beats:0,millis:0,fraction:0,tx:{},rx:{},soft:null,tone:null,due:Infinity,jobs:{},calls:{},timely:false};
  put('TCCR0A',3);put('TCCR0B',3);if(this.chip.small)put('TIMSK',1<<B.TOIE0);else put('TIMSK0',1);for(const t of units.timers)if(t.wide){put(`TCCR${t.spec.n}B`,3);put(`TCCR${t.spec.n}A`,1);}if(!this.chip.small&&R.TCCR2B!==undefined){put('TCCR2B',4);put('TCCR2A',1);}
  put('ADCSRA',this.chip.clock>8e6?0x87:0x86);s.sreg=128;s.check=2;s.cycle+=400;
 }
 restart(s){this.boot(s);}
 copy(s){const {core}=s,copy=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,{...v}])),c={...s,m:s.m.slice(),k:copyState(s.k),hold:s.hold&&{...s.hold},core:{...core,tx:copy(core.tx),rx:copy(core.rx),jobs:copy(core.jobs),calls:{...core.calls},tone:core.tone&&{...core.tone},soft:core.soft&&copy(core.soft)}};this.units.copy(c);return c;}
 load(s,at){if(at===0x5f)return s.sreg;if(at===0x5d)return this.chip.ram-80&255;if(at===0x5e)return this.chip.ram-80>>8;const f=this.reads[at];return f?f(s,at):s.m[at];}
 store(s,at,v){if(at===0x5f){if(v&128)this.allow(s);s.sreg=v;return;}const f=this.writes[at];if(f)f(s,v&255,at);else s.m[at]=v;}
 /** The interrupts go on: whatever was waiting for them is looked at again. */
 allow(s){if(s.sreg&128)return;s.check=2;s.sreg|=128;s.core.due=0;}
 change(s,at,on,off=0){this.store(s,at,this.load(s,at)&~off|on);}
 getRegister(s,{at,wide}){s.cycle+=at<0x60?1:2;if(!wide)return scalar(this.load(s,at),'uint8_t');s.cycle+=2;const low=this.load(s,at);return scalar(low|this.load(s,at+1)<<8,'uint16_t');}
 setRegister(s,{at,wide},v){s.cycle+=at<0x60?1:2;const x=cast(v,wide?'uint16_t':'uint8_t');if(wide){s.cycle+=2;this.store(s,at+1,x>>8);}this.store(s,at,x&255);return scalar(x,wide?'uint16_t':'uint8_t');}

 // ---- Time ----
 /** micros() as Arduino works it out, from the timer 0 and the times that it went over its end. */
 micros(s){const {R}=this,t=this.load(s,R.TCNT0),flags=this.load(s,this.chip.small?R.TIFR:R.TIFR0);let n=s.core.beats;if(flags&1<<this.B.TOV0&&t<255)n++;return ((n*256+t)*(64/this.perMicro))%4294967296;}
 beat(s){const {core}=s,us=16384/this.perMicro;core.beats++;core.millis+=Math.floor(us/1000);core.fraction+=us%1000>>3;if(core.fraction>=125){core.fraction-=125;core.millis++;}s.cycle+=70;}
 /** Whether what the program waits for has come. Otherwise, the cycle until which nothing can change. */
 ready(s){
  const {hold}=s;switch(hold.kind){
   case 'time':{const gone=(this.micros(s)-hold.from+4294967296)%4294967296;if(gone>=hold.us)return true;const R=this.R,scale=[0,1,8,64,256,1024][s.m[R.TCCR0B]&7]||64,plain=(s.m[R.TCCR0A]&3)===3&&!(s.m[R.TCCR0B]&8);hold.next=s.cycle+(plain?Math.max(1,Math.floor((hold.us-gone)*this.perMicro/64)-1):1)*scale;return false;}
   case 'adc':hold.next=Infinity;return !(s.m[this.R.ADCSRA]&64);
   case 'level':hold.next=hold.until;s.heard[hold.p]|=hold.mask;if(((s.pins[hold.p]&hold.mask)!==0)===hold.level||s.cycle>=hold.until)return true;return false;
   // With the interrupts off, whoever waits for the port looks at it, as the core of Arduino does.
   case 'tx':{hold.next=Infinity;const i=s.sreg&128?undefined:this.portOf[hold.port],r=i!==undefined&&this.names(this.chip.uarts[i].n);if(r&&s.m[r.B]&32&&this.load(s,r.A)&32)this.pour(s,i);}return hold.empty?this.idle(s,hold.port):(s.core.tx[hold.port]?.list.length??0)<=hold.most;
   case 'store':hold.next=Infinity;return s.storing===Infinity;
   case 'rx':hold.next=hold.until;return !!this.queue(s,hold.port).length||s.cycle>=hold.until;
  }return true;
 }
 // ---- Interrupts ----
 attend(s,vector){
  const {k}=s,name=this.compiled.vectors?.[vector];this.units.taken(s,vector);
  if(name){this.enter(s,name,ENTRY);return;}const own=this.own[vector];if(!own){s.error=`Llegó la interrupción ${this.chip.vectors[vector]} y el sketch no tiene ISR(${this.chip.vectors[vector]}_vect): el chip se reiniciaría sin fin`;s.failed=0;s.stop=true;return;}
  const from=s.cycle;s.asleep=false;own(s);s.cycle+=12;if(s.wait>from)s.wait+=s.cycle-from;void k;s.check||=2;
 }
 /** Puts a function of the sketch on top of what it was doing. */
 enter(s,fn,cycles=ENTRY){const {k}=s;s.sreg&=~128;s.asleep=false;k.frames.push({fn,pc:0,scopes:[{}],base:k.stack.length,interrupt:{left:Math.max(0,s.wait-s.cycle),hold:s.hold}});s.wait=0;s.hold=null;s.cycle+=cycles;}
 leave(s,{left,hold}){s.core.due=0;s.sreg|=128;s.check=2;s.cycle+=EXIT;s.wait=left?s.cycle+left:0;s.hold=hold;}
 called(s,i){const fn=s.core.calls[i];if(fn)this.enter(s,fn,60);else s.cycle+=20;}

 // ---- Pins ----
 spot(n){const at=this.units.place(this.chip.pins[n]);return {...at,...this.units.where[at.p]};}
 unplug(s,n){const q=this.pwm[n];if(q&&s.m[q.at]>>q.shift&2)this.change(s,q.at,0,2<<q.shift);}
 put(s,n,level){const {port,mask}=this.spot(n);if(level)this.change(s,port,mask);else this.change(s,port,0,mask);}
 mode(s,n,mode){const {ddr,port,mask}=this.spot(n);if(mode===1)this.change(s,ddr,mask);else{this.change(s,ddr,0,mask);if(mode===2)this.change(s,port,mask);else this.change(s,port,0,mask);}}
 level(s,n){const {pin,mask}=this.spot(n);return this.load(s,pin)&mask?1:0;}
 write(s,n,v,top=255){
  this.mode(s,n,1);const q=this.pwm[n];if(v<=0||v>=top||!q){this.unplug(s,n);this.put(s,n,q||v<=0||v>=top?v>=top:v>top/2);if(!q&&v>0&&v<top&&this.b.pwmPins.includes(n))noticeIn(s.k,`El PWM del pin ${n} sale de un temporizador que acá no se simula: queda en su nivel más cercano.`);return;}
  this.change(s,q.at,2<<q.shift);if(q.t.odd)this.change(s,this.R.TCCR1,(q.i?0:1<<this.B.PWM1A)|(s.m[this.R.TCCR1]&15?0:7));if(q.t.odd&&q.i)this.change(s,this.R.GTCCR,1<<this.B.PWM1B);if(q.t.wide)this.store(s,q.c.at+1,0);this.store(s,q.c.at,v);
 }
 // A tone is a timer that turns the pin over at each of its ends.
 tone(s,n,f,ms){
  const t=this.tones;if(!t)fail('tone() no se simula en esta placa cuando el sketch usa registros');const {R}=this,k=this.toneN,F=this.chip.clock,most=t.wide?65535:255,scales=t.wide?[[1,1],[8,2],[64,3],[256,4],[1024,5]]:[[1,1],[8,2],[32,3],[64,4],[128,5],[256,6],[1024,7]],[scale,bits]=scales.find(([p])=>F/f/2/p-1<=most)||scales.at(-1),top=Math.max(0,Math.min(most,Math.floor(F/f/2/scale)-1)),at=this.spot(n);
  this.unplug(s,n);this.mode(s,n,1);s.core.tone={pin:n,port:at.port,mask:at.mask,left:ms>0?Math.floor(2*f*ms/1000):-1};if(t.wide){this.store(s,R[`TCCR${k}A`],0);this.store(s,R[`TCCR${k}B`],8|bits);this.store(s,t.channels[0].at+1,top>>8);}else{this.store(s,R[`TCCR${k}A`],2);this.store(s,R[`TCCR${k}B`],bits);}this.store(s,t.channels[0].at,top&255);this.change(s,t.mask,t.channels[0].flag);
 }
 sing(s){const {tone}=s.core;if(!tone){s.cycle+=20;return;}if(tone.left===0){this.quiet(s);return;}if(tone.left>0)tone.left--;this.store(s,tone.port,s.m[tone.port]^tone.mask);s.cycle+=60;}
 quiet(s,n=null){const {tone}=s.core,t=this.tones;if(!tone||n!==null&&tone.pin!==n)return;this.change(s,t.mask,0,t.channels[0].flag);if(!t.wide){this.store(s,this.R[`TCCR${this.toneN}A`],1);this.store(s,this.R[`TCCR${this.toneN}B`],4);}this.put(s,tone.pin,0);s.core.tone=null;}

 // ---- Serial ports: a queue in each direction, as in the core of Arduino ----
 uart(port){const i=this.portOf[port];return i===undefined?null:{n:this.chip.uarts[i].n,i};}
 names(n){const {R}=this;return {A:R[`UCSR${n}A`],B:R[`UCSR${n}B`],C:R[`UCSR${n}C`],baud:R[`UBRR${n}L`],data:R[`UDR${n}`]};}
 queue(s,port){return (s.core.rx[port]??={list:[]}).list;}
 idle(s,port){if(port>=SOFTWARE||(this.usb&&!port))return true;const u=this.uart(port),{A}=this.names(u.n);return !(s.core.tx[port]?.list.length)&&(!s.core.tx[port]||(this.load(s,A)&64)!==0);}
 portAt(i){return Object.keys(this.portOf).find(p=>this.portOf[p]===i);}
 took(s,i){const port=this.portAt(i),c=this.load(s,this.names(this.chip.uarts[i].n).data),q=this.queue(s,port);s.cycle+=60;if(q.length<ROOM)s.core.rx[port]={list:[...q,c]};}
 pour(s,i){const port=this.portAt(i),r=this.names(this.chip.uarts[i].n),q=s.core.tx[port];s.cycle+=50;if(q?.list.length){const [c,...rest]=q.list;s.core.tx[port]={list:rest};this.store(s,r.A,64|this.load(s,r.A)&2);this.store(s,r.data,c);}if(!s.core.tx[port]?.list.length)this.change(s,r.B,0,32);}
 /** Sends what fits and says how much. */
 send(s,port,bytes,from){
  if(this.usb&&!port){const text=String.fromCharCode(...bytes.slice(from));s.text=(s.text+text).slice(-16384);s.told?.push([s.cycle,text]);s.cycle+=30*(bytes.length-from);return bytes.length;}
  const u=this.uart(port),r=this.names(u.n);if(!(s.m[r.B]&8))return bytes.length;
  let q=s.core.tx[port]?.list||[],i=from;for(;i<bytes.length;i++){s.cycle+=45;if(!q.length&&this.load(s,r.A)&32){this.store(s,r.A,64|this.load(s,r.A)&2);this.store(s,r.data,bytes[i]);s.core.tx[port]??={list:[]};continue;}if(q.length>=ROOM)break;q=[...q,bytes[i]];}
  s.core.tx[port]={list:q};if(q.length)this.change(s,r.B,32);return i;
 }
 serial(s,method,port,args,a,f){
  const {k,b}=this,own=port<SOFTWARE,busy=f.busy,give=(v,type='int')=>scalar(cast(v,numericType(type,this.board)),numericType(type,this.board));void k;void b;
  const out=bytes=>{const i=busy?.i??0;if(own&&!(this.usb&&!port)&&!this.uart(port))fail(`${this.b.name} no tiene ese puerto`);
   if(!own)return this.bang(s,port,bytes,f);const n=this.send(s,port,bytes,i);if(n<bytes.length){f.busy={i:n};s.hold={kind:'tx',port,most:ROOM-1};s.k.repeat=true;return null;}f.busy=null;return give(bytes.length);};
  switch(method){
   case 'begin':{if(!(a[0]>0))fail('Baud rate inválido');if(!own){const rx=a.length>2?a[2]:null,tx=a.length>3?a[3]:null;(s.core.soft??={})[port]={baud:a[0],rx,tx,at:-1,byte:0,next:Infinity};if(tx!==null&&tx>=0){this.put(s,tx,1);this.mode(s,tx,1);}if(rx!==null&&rx>=0){this.mode(s,rx,2);const at=this.spot(rx);s.heard[at.p]|=at.mask;}return give(0);}
    if(this.usb&&!port)return give(0);const u=this.uart(port),r=this.names(u.n);let div=Math.floor((this.chip.clock/4/a[0]-1)/2);if(div>4095){this.store(s,r.A,0);div=Math.floor((this.chip.clock/8/a[0]-1)/2);}else this.store(s,r.A,2);this.store(s,r.baud+1,div>>8);this.store(s,r.baud,div&255);this.store(s,r.C,6);this.change(s,r.B,0x98,32);s.cycle+=120;return give(0);}
   case 'end':if(own&&!(this.usb&&!port)){const u=this.uart(port);if(!this.idle(s,port)){s.hold={kind:'tx',port,empty:true};s.k.repeat=true;return null;}this.change(s,this.names(u.n).B,0,0xb8);}else if(!own&&s.core.soft)delete s.core.soft[port];s.core.rx[port]={list:[]};return give(0);
   case 'print':case 'println':{if(!busy)s.cycle+=isFloat(args[0])?1800:typeof a[0]==='number'?420:30;return out([...new TextEncoder().encode(printed(args,a,this.board)+(method==='println'?'\r\n':''))]);}
   case 'write':return out(typeof a[0]==='string'?[...new TextEncoder().encode(a[0])]:[cast(a[0],'uint8_t')]);
   case 'available':s.cycle+=30;return give(this.queue(s,port).length);case 'peek':s.cycle+=20;return give(this.queue(s,port)[0]??-1);case 'read':{const q=this.queue(s,port);s.cycle+=30;if(!q.length)return give(-1);s.core.rx[port]={list:q.slice(1)};return give(q[0]);}
   case 'flush':if(!this.idle(s,port)){s.hold={kind:'tx',port,empty:true};s.k.repeat=true;return null;}return give(0);
   case 'wait':if(!this.queue(s,port).length&&!busy){f.busy={};s.hold={kind:'rx',port,until:s.cycle+a[0]*this.chip.clock};s.k.repeat=true;return null;}f.busy=null;return give(0);
   case 'limit':if(a.length)s.k.limits={...s.k.limits,[port]:a[0]};return scalar(s.k.limits?.[port]??1000,'float');
   case 'setRX':case 'setTX':return give(0);
  }fail(`API no compatible: ${method}`);
 }
 // A port made with software moves its pin bit by bit, and does nothing else meanwhile.
 bang(s,port,bytes,f){
  const q=s.core.soft?.[port];if(!q||q.tx===null||q.tx<0)fail('El puerto SoftwareSerial no empezó: falta begin()');const bit=this.chip.clock/q.baud,b=f.busy||{i:0,k:0,at:s.cycle};if(b.i>=bytes.length){f.busy=null;return scalar(bytes.length,'int16_t');}
  const level=b.k===0?0:b.k<9?bytes[b.i]>>b.k-1&1:1;this.put(s,q.tx,level);const last=b.k===9;f.busy={i:last?b.i+1:b.i,k:last?0:b.k+1,at:b.at+bit};s.wait=Math.max(s.cycle,f.busy.at);s.k.repeat=true;return null;
 }
 edge(s,n,level){for(const [port,q]of Object.entries(s.core.soft))if(q.rx===n&&!level&&q.at<0){q.at=0;q.byte=0;q.next=s.cycle+1.5*this.chip.clock/q.baud;s.core.due=Math.min(s.core.due,q.next);void port;}}

 // ---- What has its own time: servos, ports made with software and the timers of the libraries ----
 later(s){
  const {core,k}=s;let due=Infinity;
  if(core.soft)for(const [port,q]of Object.entries(core.soft)){if(q.next<=s.cycle){const at=this.spot(q.rx),level=s.pins[at.p]&at.mask?1:0,bit=this.chip.clock/q.baud;if(q.at<8){q.byte|=level<<q.at;q.at++;q.next+=bit;}else{q.at=-1;q.next=Infinity;const list=this.queue(s,port);if(level&&list.length<ROOM)core.rx[port]={list:[...list,q.byte]};}}due=Math.min(due,q.next);}
  for(const [n,j]of Object.entries(core.jobs)){if(j.due<=s.cycle){this.put(s,+n,j.high?0:1);j.high=!j.high;if(j.high)j.now=j.width;j.due+=(j.high?j.now:2e4-j.now)*this.perMicro;}due=Math.min(due,j.due);}
  if(k.timers&&s.sreg&128&&!k.frames.some(f=>f.interrupt))for(const t of Object.values(k.timers))if(t.next!==null){const at=this.units.cycleAt(s,t.next);if(at<=s.cycle){const now=this.units.timeOf(s);t.next=t.once?null:t.next+Math.max(1,Math.floor((now-t.next)/t.period/1000))*t.period;this.enter(s,t.fn,ENTRY);break;}due=Math.min(due,at);}
  core.due=due;
 }

 // ---- The functions that the sketch calls ----
 call(s,name,args){
  const {k,chip,R,B,b}=this,state=s.k,a=args.map(num),f=state.frames.at(-1),give=(v,type='int')=>scalar(cast(v,numericType(type,this.board)),numericType(type,this.board)),pin=(i=0,analog=false)=>pinNumber(this.board,a[i],analog);void k;
  const line=portCall.exec(name);if(line){const software=name.startsWith('__uart');return this.serial(s,line[2],software?a[0]:+line[1],software?args.slice(1):args,software?a.slice(1):a,f);}
  switch(name){
   case 'pinMode':{const n=pin();if(![0,1,2].includes(a[1]))fail('Modo de pin inválido');s.cycle+=60;this.mode(s,n,a[1]);return give(0);}
   case 'digitalWrite':{const n=pin();s.cycle+=48;this.unplug(s,n);this.put(s,n,a[1]?1:0);return give(0);}case 'digitalToggle':{const n=pin();s.cycle+=48;this.unplug(s,n);const at=this.spot(n);this.store(s,at.port,s.m[at.port]^at.mask);return give(0);}
   case 'digitalRead':{const n=pin();s.cycle+=44;this.unplug(s,n);return give(this.level(s,n));}case '__drive':{const n=pin();this.unplug(s,n);if(a[1]===0)this.put(s,n,0);this.mode(s,n,[1,0,2][a[1]]);return give(0);}
   case 'analogWrite':{const n=pin(),top=state.writeTop??255;s.cycle+=70;this.write(s,n,Math.max(0,Math.min(255,top===255?Math.trunc(a[1]):Math.round(a[1]*255/top))));return give(0);}
   case 'analogWriteFreq':noticeIn(state,'analogWriteFreq() no cambia nada en un sketch que usa registros: la frecuencia del PWM la da su temporizador, por ejemplo con TCCR1B.');s.cycle+=4;return give(0);
   case 'analogRead':{
    if(f.busy){f.busy=null;const low=this.load(s,R.ADCL),v=low|this.load(s,R.ADCH)<<8,bits=state.readBits??10;s.cycle+=20;return give(bits<10?v>>10-bits:v<<bits-10,bits>15?'unsigned_int':'int');}
    const n=pin(0,true),at=this.units.place(chip.pins[n]),ch=chip.adc.findIndex(q=>q&&this.units.place(q).p===at.p&&this.units.place(q).mask===at.mask);if(ch<0)fail(`Pin ${n} no soporta ADC`);s.cycle+=40;const ref=state.reference??1;if(B.MUX5!==undefined)this.change(s,R.ADCSRB,ch>>3<<B.MUX5,1<<B.MUX5);this.store(s,R.ADMUX,(chip.small?[0x40,0,0,0x80,0x90][ref]:ref===4?0xc0:ref===3&&chip.id==='atmega2560'?0x80:ref<<6)|ch&7);this.change(s,R.ADCSRA,64);if(!(s.m[R.ADCSRA]&64)){noticeIn(state,'analogRead: el conversor está apagado (bit ADEN de ADCSRA).');return give(0);}
    f.busy={};s.hold={kind:'adc'};state.repeat=true;return null;}
   case 'tone':{const n=pin();if(!(a[1]>0))fail('Frecuencia de tono inválida');s.cycle+=200;this.tone(s,n,a[1],a[2]||0);return give(0);}case 'noTone':s.cycle+=40;this.quiet(s,pin());return give(0);
   case 'millis':s.cycle+=20;return give(s.core.millis%4294967296,'uint32_t');case 'micros':s.cycle+=44;return give(this.micros(s),'uint32_t');
   case 'delay':if(f.busy){f.busy=null;return give(0);}if(!(a[0]>0))return give(0);if(!(s.sreg&128))noticeIn(state,'delay() con las interrupciones apagadas no termina: millis() no avanza.');f.busy={};s.hold={kind:'time',from:this.micros(s),us:a[0]*1000};state.repeat=true;return null;
   case 'delayMicroseconds':case '__wait':case '_delay_ms':case '_delay_us':case '_delay_loop_1':case '_delay_loop_2':{if(f.busy){f.busy=null;return give(0);}const n=name==='__wait'?a[0]*chip.clock:name==='_delay_loop_1'?3*(a[0]||256):name==='_delay_loop_2'?4*(a[0]||65536):a[0]*this.perMicro*(name==='_delay_ms'?1000:1);if(!(n>=1))return give(0);f.busy={};s.wait=s.cycle+n;state.repeat=true;return null;}
   case '__until':{const n=pin(),at=this.spot(n);if(f.busy){f.busy=null;return give(0);}if(((s.pins[at.p]&at.mask)!==0)===!!a[1]){s.heard[at.p]|=at.mask;return give(0);}f.busy={};s.hold={kind:'level',p:at.p,mask:at.mask,level:!!a[1],until:s.cycle+a[2]*chip.clock};state.repeat=true;return null;}
   case 'interrupts':s.cycle++;this.allow(s);return give(0);case 'noInterrupts':s.cycle++;s.sreg&=~128;return give(0);
   case 'attachInterrupt':case 'detachInterrupt':{const n=b.interrupts?b.interrupts[a[0]]:a[0];if(n===undefined||!b.gpios.includes(n))fail('Ese pin no tiene interrupción externa');const at=this.units.place(chip.pins[n]),i=chip.outside.findIndex(q=>q&&this.units.place(q).p===at.p&&this.units.place(q).mask===at.mask),mask=chip.small?R.GIMSK:R.EIMSK,bit=1<<(chip.small?6:i);s.cycle+=40;if(name==='detachInterrupt'){this.change(s,mask,0,bit);delete s.core.calls[i];return give(0);}if(typeof a[1]!=='string')fail('attachInterrupt necesita el nombre de una función');s.core.calls[i]=a[1];const sense=chip.small?R.MCUCR:i<4?R.EICRA:R.EICRB,shift=chip.small?0:i%4*2;this.change(s,sense,(a[2]&3)<<shift,3<<shift);this.change(s,mask,bit);return give(0);}
   case '__servo':{const n=pin();s.cycle+=60;const j=s.core.jobs[n];if(!a[1]){if(j){delete s.core.jobs[n];this.put(s,n,0);}return give(0);}this.unplug(s,n);if(j)j.width=a[1];else{this.mode(s,n,1);s.core.jobs[n]={width:a[1],now:a[1],high:false,due:s.cycle+50*this.perMicro};s.core.due=Math.min(s.core.due,s.core.jobs[n].due);}return give(0);}
   case '__servoRead':return give(s.core.jobs[pin()]?.width??0);
   case 'wdt_reset':s.cycle++;this.units.calm(s);return give(0);case 'wdt_enable':case 'wdt_disable':{const at=this.units.wdt,v=a[0]??0;s.cycle+=12;this.units.calm(s);if(name==='wdt_disable')this.change(s,R.MCUSR,0,8);this.store(s,at,0x18|this.load(s,at)&0x40);this.store(s,at,name==='wdt_disable'?0:(v&8?0x20:0)|8|v&7);return give(0);}
   case 'set_sleep_mode':{const at=R.SMCR??R.MCUCR,mask=R.SMCR===undefined?0x18:14;s.cycle+=3;this.change(s,at,a[0]&mask,mask);return give(0);}case 'sleep_enable':this.change(s,R.SMCR??R.MCUCR,1<<B.SE);s.cycle+=2;return give(0);case 'sleep_disable':this.change(s,R.SMCR??R.MCUCR,0,1<<B.SE);s.cycle+=2;return give(0);
   case 'sleep_mode':case 'sleep_cpu':if(name==='sleep_mode'){if(f.busy){f.busy=null;this.change(s,R.SMCR??R.MCUCR,0,1<<B.SE);return give(0);}this.change(s,R.SMCR??R.MCUCR,1<<B.SE);f.busy={};state.repeat=true;}s.cycle++;if(this.units.sleeps(s))s.asleep=true;return give(0);
   case 'sleep_bod_disable':s.cycle+=2;return give(0);
   case '__asm':{const text=String(a[0]).toLowerCase();for(const word of text.split(/[\n\t;]+/).map(w=>w.trim()).filter(Boolean)){if(word==='nop')s.cycle++;else if(word==='sei'||word==='cli'){s.cycle++;if(word==='sei')this.allow(s);else s.sreg&=~128;}else if(word==='wdr'){s.cycle++;this.units.calm(s);}else fail(`«${word}» no se puede usar dentro de un sketch: para ensamblador, elegí ese lenguaje en el editor`);}return give(0);}
  }
  if(name.startsWith('power_')){const [,what,way]=name.split('_'),units=powerOf(chip)[what];if(!units)fail(`El ${chip.name} no tiene ${name}()`);for(const [register,bits]of units)this.change(s,R[register],way==='disable'?bits:0,way==='disable'?0:bits);return give(0);}
  if(/^EEPROM\.(read|write|update|get|put)$/.test(name))return this.memory(s,name,args,a,f);
  // The rest is the same for every sketch: numbers, texts, memory and the timers of the libraries.
  state.time=this.units.timeOf(s);const v=api(name,args,state,{voltages:()=>0},this.board);
  if(state.timers)s.core.due=0;if(state.sleepUntil!=null){s.wait=s.cycle+(state.sleepUntil-state.time)*chip.clock;state.sleepUntil=null;}s.cycle+=TAKES[name]??40;return v;
 }

 /** The EEPROM, as its library uses it: a byte starts to be stored and the program goes on, but whoever comes next waits for it. */
 memory(s,name,args,a,f){
  const {k}=s,{units,R}=this,wait=busy=>{f.busy=busy;s.hold={kind:'store'};k.repeat=true;return null;};let {busy}=f;if(s.storing<Infinity)return wait(busy||{});
  if(!busy?.list){k.eeprom={...s.ee};const v=api(name,args,k,{voltages:()=>0},this.board),{eeprom}=k,list=name==='EEPROM.write'?[a[0]]:Object.keys(eeprom).filter(i=>eeprom[i]!==(s.ee[i]??255)).map(Number);k.eeprom=null;busy={v,list,values:list.map(i=>eeprom[i]),i:0};s.cycle+=20;}
  // update() and put() leave alone the bytes that already have their value.
  const {v,list,values,i}=busy;if(i<list.length){const at=list[i];s.m[R.EEARL]=at&255;s.m[R.EEARH]=at>>8;s.m[R.EEDR]=values[i];s.m[R.EECR]|=2;units.save(s,at,values[i]);s.cycle+=30;if(i+1<list.length)return wait({v,list,values,i:i+1});}
  f.busy=null;return v;
 }

 // ---- Running ----
 /** About how many cycles avr-gcc would take for an instruction of the interpreter. */
 cost(ins,stack){
  switch(ins.op){
   case 'get':case 'getarg':case 'set':return 2;case 'inc':return 3;case 'cast':return .5;case 'bool':case 'unary':return 1;case 'jump':return 2;case 'jfalse':case 'jtrue':return 1.5;case 'call':return this.compiled.functions[ins.name]?12:0;case 'return':return 8;case 'declare':return 1;case 'declareArray':return 4+2*ins.count;case 'text':case 'textset':return 200;
   case 'binary':{if(ins.free)return 0;const b=stack[stack.length-1],a=stack[stack.length-2],n=isFloat(a)||isFloat(b)?0:/32/.test(a?.type)||/32/.test(b?.type)?4:/64/.test(a?.type)||/64/.test(b?.type)?8:/8|byte|char|bool/.test(a?.type)&&/8|byte|char|bool|int16_t/.test(b?.type)?1:2;switch(ins.operator){case '*':return n?n<3?6:38*n/4:150;case '/':case '%':return n?n<3?215:620*n/4:480;case '<<':case '>>':return n<3?5:14;case '+':case '-':return n||110;case '&':case '|':case '^':return n;default:return n?n:55;}}
  }return 0;
 }
 run(s,until){
  s.stop=false;const {units,compiled}=this,{k}=s,env={getRegister:q=>this.getRegister(s,q),setRegister:(q,v)=>this.setRegister(s,q,v)},it=interpreter(compiled,k,env,(name,args)=>this.call(s,name,args));let line=1,turn=null,from=0,still=false;
  try{
   while(s.cycle<until&&!s.stop){
    if(s.cycle>=s.next){still=false;units.serve(s);if(s.stop)break;}if(s.cycle>=s.core.due){still=false;this.later(s);}
    if(s.check&&--s.check===0&&s.sreg&128||s.asleep){const n=s.sreg&128?units.pending(s):0;if(n){still=false;this.attend(s,n);continue;}if(s.asleep){s.cycle=Math.min(until,Math.max(s.cycle+1,Math.ceil(Math.min(s.next,s.core.due))));continue;}}
    const soon=Math.min(s.next,s.core.due);if(s.wait>s.cycle){s.cycle=Math.min(until,s.wait,Math.max(s.cycle+1,soon));continue;}
    if(s.hold){if(!this.ready(s)){s.cycle=Math.min(until,Math.max(s.cycle+1,Math.min(soon,s.hold.next)));continue;}s.hold=null;}
    const f=k.frames[k.frames.length-1],fn=compiled.functions[f.fn],ins=fn.code[f.pc++];if(!ins)fail('Programa interno fuera de rango');if(!fn.library){line=ins.line;s.cycle+=this.cost(ins,k.stack);}it.execute(ins,f);
    // A loop that only looks and changes nothing goes on the same until something happens: its turns do not have to be followed.
    switch(ins.op){
     case 'jump':case 'jtrue':if(ins.back&&f.pc===ins.to){if(still&&turn===ins){const each=s.cycle-from,left=Math.min(until,s.next,s.core.due)-s.cycle;if(each>0&&left>each)s.cycle+=Math.floor(left/each)*each;}turn=ins;from=s.cycle;still=true;}break;
     case 'set':case 'setreg':case 'inc':case 'declare':case 'declareArray':case 'textset':case 'return':still=false;break;case 'getreg':if(ins.runs)still=false;break;case 'call':if(!LOOKS.test(ins.name))still=false;break;
    }
    if(ins.op==='return'&&f.interrupt)this.leave(s,f.interrupt);
    // A turn of loop() that changes nothing is repeated until something happens.
    if(it.idle){it.idle=false;s.cycle=Math.min(until,Math.max(s.cycle+8,Math.min(s.next,s.core.due)));}
    if(k.stack.length>4096)fail('Pila del sketch demasiado grande');
   }
  }catch(e){s.error=e.message.replace(/ \(línea \d+\)$/,'');s.failed=line;s.stop=true;}
  s.line=line;if(k.notices?.length)for(const text of k.notices)units.note(s,text);return s;
 }
}
