// The serial units of an AVR, bit by bit on their pins: UART, SPI, I²C (TWI) and the USI of the small ones. Their times
// are cycles of the clock of the peripherals, which stands still in a deep sleep.
const io=s=>s.cycle-s.lag;
const TEXT=16384; // what the monitor keeps

// ---- UART -----------------------------------------------------------------------------------------------------
export class Uart{
 constructor(units,spec,index){
  const {R}=units,{n,vector}=spec;Object.assign(this,{units,spec,n,index,A:R[`UCSR${n}A`],B:R[`UCSR${n}B`],C:R[`UCSR${n}C`],baud:R[`UBRR${n}L`],data:R['UDR'+n],rx:units.place(spec.rx),tx:units.place(spec.tx)});
  units.owner(spec.tx,s=>s.m[this.B]&8?{out:1,level:s.u[index].line}:null);units.owner(spec.rx,s=>s.m[this.B]&16?{out:0}:null);units.ear(spec.rx,(s,level)=>this.edge(s,level));
  units.source(vector+'_RX',s=>s.m[this.A]&s.m[this.B]&128,()=>{});units.source(vector+'_UDRE',s=>s.m[this.A]&s.m[this.B]&32,()=>{});units.source(vector+'_TX',s=>s.m[this.A]&s.m[this.B]&64,s=>{s.m[this.A]&=~64;});
  this.sender={dueOf:s=>s.u[index].due,fire:s=>this.sent(s)};this.receiver={dueOf:s=>this.next(s),fire:s=>this.heard(s)};
 }
 fresh(){return {at:-1,due:Infinity,frame:0,size:0,step:0,byte:0,wait:-1,line:1,from:-1,look:Infinity,place:0,bits:0,got:[],typed:0};}
 /** Cycles of one bit. */
 bit(s){return ((s.m[this.baud]|s.m[this.baud+1]<<8)&0xfff)*(s.m[this.A]&2?8:16)+(s.m[this.A]&2?8:16);}
 shape(s){const c=s.m[this.C],size=[5,6,7,8,8,8,8,9][c>>1&3|s.m[this.B]&4],parity=c>>4&3;return {size,parity:parity<2?0:parity,stops:c&8?2:1};}
 send(s,byte,at){
  const u=s.u[this.index],{size,parity,stops}=this.shape(s),data=byte&(1<<size)-1;let frame=data<<1,n=size+1;
  if(parity){let ones=0;for(let i=0;i<size;i++)ones^=data>>i&1;frame|=(parity===2?ones:1-ones)<<n++;}for(let i=0;i<stops;i++)frame|=1<<n++;
  Object.assign(u,{at,frame,size:n,step:0,byte:data});this.turn(s,0);this.wait(s,u);
 }
 turn(s,level){const u=s.u[this.index];if(u.line!==level){u.line=level;this.units.drive(s,this.tx);}}
 // A line that nobody is connected to only has to tell when it ends.
 wait(s,u){const step=s.watch[this.tx.p]&this.tx.mask?u.step+1:u.size;u.due=u.at+step*this.bit(s);u.step=step;}
 sent(s){
  const u=s.u[this.index];if(u.step<u.size){this.turn(s,u.frame>>u.step&1);this.wait(s,u);return;}
  if(this.index===0){const letter=String.fromCharCode(u.byte&255);s.text=(s.text+letter).slice(-TEXT);s.told?.push([s.cycle,letter]);}const end=u.at+u.size*this.bit(s);
  if(u.wait>=0){const byte=u.wait;u.wait=-1;s.m[this.A]|=32;this.send(s,byte,end);if(s.m[this.B]&32)this.units.look(s);return;}
  u.at=-1;u.due=Infinity;this.turn(s,1);s.m[this.A]|=64;if(s.m[this.B]&64)this.units.look(s);
 }
 // ---- Reception: a start bit, and then the middle of each bit ----
 edge(s,level){const u=s.u[this.index];if(level||u.from>=0||!(s.m[this.B]&16))return;u.from=io(s);u.place=0;u.bits=0;u.look=u.from+.5*this.bit(s);this.units.schedule(s);}
 next(s){
  const u=s.u[this.index];if(u.from>=0)return u.look;
  // What is typed in the monitor comes in as if it had been sent, but it waits for the program to read.
  return this.index===0&&s.typed&&s.typed.at<s.typed.list.length&&s.m[this.B]&16&&!u.got.length?Math.max(u.typed,io(s)):Infinity;
 }
 heard(s){
  const u=s.u[this.index],bit=this.bit(s);if(u.from<0){const {list,at}=s.typed;s.typed={list,at:at+1};u.typed=io(s)+10*bit;this.keep(s,list[at]);return;}
  const {size,parity}=this.shape(s),level=s.pins[this.rx.p]>>this.rx.n&1,last=size+(parity?1:0)+1;s.heard[this.rx.p]|=this.rx.mask;
  if(u.place===0&&level){u.from=-1;return;}
  if(u.place<last){if(u.place>0&&level)u.bits|=1<<u.place-1;u.place++;u.look=u.from+(u.place+.5)*bit;return;}
  let ones=0;for(let i=0;i<size+(parity?1:0);i++)ones^=u.bits>>i&1;u.from=-1;this.keep(s,u.bits&(1<<size)-1|(level?0:1<<12)|(parity&&ones!==(parity===3?1:0)?1<<10:0));
 }
 keep(s,byte){const u=s.u[this.index];if(u.got.length>=2)u.got[1]|=1<<11;else u.got.push(byte);this.status(s);if(s.m[this.B]&128)this.units.look(s);}
 status(s){const u=s.u[this.index],first=u.got[0]??0;s.m[this.A]=s.m[this.A]&~156|(u.got.length?128:0)|first>>8&28;s.m[this.B]=s.m[this.B]&~2|(first>>8&1)<<1;}
 install({reads,writes}){
  const {units,A,B,data}=this,u=s=>s.u[this.index];
  writes[A]=(s,v)=>{const old=s.m[A];s.m[A]=old&188|old&~v&64|v&3;};
  writes[B]=(s,v)=>{
   const old=s.m[B];s.m[B]=v&~2|old&2;if(!(v&16)){u(s).from=-1;u(s).got=[];this.status(s);}else if(!(old&16))u(s).typed=Math.max(u(s).typed,io(s)+this.bit(s));
   if(!(v&8)&&old&8){u(s).at=-1;u(s).due=Infinity;u(s).wait=-1;u(s).line=1;s.m[A]|=32;}units.drive(s,this.tx);units.drive(s,this.rx);s.heard[this.rx.p]|=v&16?this.rx.mask:0;units.look(s);units.schedule(s);
  };
  reads[data]=s=>{const q=u(s),v=q.got[0]??0;if(q.got.length){q.got=q.got.slice(1);this.status(s);units.schedule(s);}return v&255;};
  writes[data]=(s,v)=>{
   const q=u(s);if(!(s.m[B]&8))return;v|=(s.m[B]&1)<<8;units.serveTo(s,s.cycle);if(s.m[this.C]>>6===1)units.note(s,'El UART en modo síncrono no se simula: usá el asíncrono.');
   if(q.at<0)this.send(s,v,io(s));else if(q.wait<0){q.wait=v;s.m[A]&=~32;}units.schedule(s);
  };
 }
}

// ---- SPI ------------------------------------------------------------------------------------------------------
export class Spi{
 constructor(units,spec){
  const {R}=units;Object.assign(this,{units,SPCR:R.SPCR,SPSR:R.SPSR,SPDR:R.SPDR});for(const k of ['ss','mosi','miso','sck'])this[k]=units.place(spec[k]);
  const on=s=>s.m[R.SPCR]&64,master=s=>s.m[R.SPCR]&16,low=(s,pin)=>!(s.pins[pin.p]&pin.mask);this.master=master;
  units.owner(spec.mosi,s=>!on(s)?null:master(s)?{level:s.spi.data}:{out:0});units.owner(spec.sck,s=>!on(s)?null:master(s)?{level:s.spi.clock}:{out:0});
  units.owner(spec.miso,s=>!on(s)?null:master(s)?{out:0}:low(s,this.ss)?{level:s.spi.data}:{out:0});units.owner(spec.ss,s=>on(s)&&!master(s)?{out:0}:null);
  units.ear(spec.ss,(s,level)=>this.chosen(s,level));units.ear(spec.sck,(s,level)=>this.clocked(s,level));
  units.source('SPI_STC',s=>s.m[R.SPSR]&s.m[R.SPCR]&128,s=>{s.m[R.SPSR]&=~128;});
 }
 fresh(){return {step:-1,from:0,due:Infinity,out:0,coming:0,got:0,data:1,clock:0,seen:false};}
 dueOf(s){return s.spi.due;}
 half(s){return [4,16,64,128][s.m[this.SPCR]&3]/(s.m[this.SPSR]&1?4:2);}
 bitOf(s,byte,k){return s.m[this.SPCR]&32?byte>>k&1:byte>>7-k&1;}
 sample(s,pin){s.heard[pin.p]|=pin.mask;const level=s.pins[pin.p]>>pin.n&1,q=s.spi;q.coming=s.m[this.SPCR]&32?q.coming>>1|level<<7:q.coming<<1&255|level;}
 done(s){const q=s.spi;q.step=-1;q.due=Infinity;q.got=q.coming;q.seen=false;s.m[this.SPSR]|=128;if(s.m[this.SPCR]&128)this.units.look(s);}
 fire(s){
  // Sixteen halves of the clock: with CPHA the data changes in the first of each pair, and without it in the second.
  const q=s.spi,c=s.m[this.SPCR],idle=c>>3&1,late=c&4,k=q.step,first=k%2===0,seen=(s.watch[this.sck.p]&this.sck.mask)|(s.watch[this.mosi.p]&this.mosi.mask)|(s.watch[this.miso.p]&this.miso.mask);
  const turn=()=>{q.clock=first?1-idle:idle;if(seen)this.units.drive(s,this.sck);},put=n=>{q.data=this.bitOf(s,q.out,n);if(seen)this.units.drive(s,this.mosi);};
  if(first){turn();if(late)put(k>>1);else this.sample(s,this.miso);}else{turn();if(late)this.sample(s,this.miso);else if(k<15)put(k+1>>1);}
  if(++q.step===16){this.done(s);return;}q.due+=this.half(s);
 }
 // ---- When another one gives the clock ----
 chosen(s,level){
  const c=s.m[this.SPCR];if(!(c&64))return;
  if(c&16){if(!level&&!(s.sig[this.ss.p]&this.ss.mask)&&s.watch[this.ss.p]&this.ss.mask){s.m[this.SPCR]&=~16;s.m[this.SPSR]|=128;this.pins(s);if(c&128)this.units.look(s);}return;}
  const q=s.spi;q.step=level?-1:0;q.coming=0;if(!level&&!(c&4))q.data=this.bitOf(s,q.out,0);this.units.drive(s,this.miso);
 }
 clocked(s,level){
  const c=s.m[this.SPCR],q=s.spi;if(!(c&64)||c&16||q.step<0)return;s.heard[this.sck.p]|=this.sck.mask;s.heard[this.ss.p]|=this.ss.mask;
  const first=level!==(c>>3&1),n=q.step>>1;if(first===!(c&4))this.sample(s,this.mosi);else{const next=c&4?n:n+1;if(next<8){q.data=this.bitOf(s,q.out,next);this.units.drive(s,this.miso);}}
  if(++q.step===16){this.done(s);q.step=0;q.coming=0;if(!(c&4)){q.data=this.bitOf(s,q.out,0);this.units.drive(s,this.miso);}}
 }
 pins(s){for(const pin of [this.mosi,this.sck,this.miso,this.ss])this.units.drive(s,pin);}
 install({reads,writes}){
  const {SPCR,SPSR,SPDR,units}=this;
  writes[SPCR]=(s,v)=>{const q=s.spi;s.m[SPCR]=v;if(q.step<0||!(v&64)){q.clock=v>>3&1;q.step=v&64&&!(v&16)&&!(s.pins[this.ss.p]&this.ss.mask)?0:-1;q.due=Infinity;}if(!(v&16)&&v&64){s.heard[this.ss.p]|=this.ss.mask;s.heard[this.sck.p]|=this.sck.mask;}
   this.pins(s);if(v&64&&v&16&&!(s.pins[this.ss.p]&this.ss.mask)&&!(s.sig[this.ss.p]&this.ss.mask))this.chosen(s,0);units.look(s);units.schedule(s);};
  writes[SPSR]=(s,v)=>{s.m[SPSR]=s.m[SPSR]&192|v&1;};reads[SPSR]=s=>{if(s.m[SPSR]&192)s.spi.seen=true;return s.m[SPSR];};
  const touched=s=>{if(s.spi.seen){s.m[SPSR]&=~192;s.spi.seen=false;}};
  reads[SPDR]=s=>{touched(s);return s.spi.got;};
  writes[SPDR]=(s,v)=>{
   const q=s.spi,c=s.m[SPCR];touched(s);if(!(c&64)){q.out=v;return;}
   if(c&16){if(q.step>=0){s.m[SPSR]|=64;return;}q.out=v;q.coming=0;q.step=0;if(!(c&4)){q.data=this.bitOf(s,v,0);units.drive(s,this.mosi);}q.due=io(s)+this.half(s);units.schedule(s);return;}
   if(q.step>0){s.m[SPSR]|=64;return;}q.out=v;if(!(c&4)){q.data=this.bitOf(s,v,0);units.drive(s,this.miso);}
  };
 }
}

// ---- I²C ------------------------------------------------------------------------------------------------------
const START=1,SEND=2,RECEIVE=3,STOP=4;
export class Twi{
 constructor(units,spec){
  const {R}=units;Object.assign(this,{units,TWCR:R.TWCR,TWSR:R.TWSR,TWDR:R.TWDR,TWAR:R.TWAR,TWBR:R.TWBR,TWAMR:R.TWAMR,sda:units.place(spec.sda),scl:units.place(spec.scl)});
  // Both lines are only pulled down or let go.
  const line=name=>s=>s.m[R.TWCR]&4?s.twi[name]?{out:0}:{out:1,level:0}:null;units.owner(spec.sda,line('data'));units.owner(spec.scl,line('clock'));
  units.ear(spec.scl,(s,level)=>this.clocked(s,level));units.ear(spec.sda,(s,level)=>this.moved(s,level));units.source('TWI',s=>(s.m[R.TWCR]&129)===129,()=>{});
 }
 fresh(){return {op:0,step:0,due:Infinity,data:1,clock:1,count:0,byte:0,mine:false,again:false,ack:0,rising:false,slave:0,place:0};}
 dueOf(s){return s.twi.due;}
 half(s){return 8+s.m[this.TWBR]*4**(s.m[this.TWSR]&3);}
 high(s,pin){s.heard[pin.p]|=pin.mask;return s.pins[pin.p]&pin.mask;}
 pull(s,name,level){const w=s.twi;if(w[name]!==level){w[name]=level;this.units.drive(s,name==='data'?this.sda:this.scl);}}
 say(s,status){const w=s.twi;w.op=0;w.due=Infinity;s.m[this.TWSR]=s.m[this.TWSR]&3|status;s.m[this.TWCR]|=128;if(s.m[this.TWCR]&1)this.units.look(s);}
 wait(s,step){const w=s.twi;w.step=step;w.due=io(s)+this.half(s);}
 // Lets the clock go up and waits until it does: something may be holding it down.
 rise(s,step){const w=s.twi;w.step=step;w.rising=true;w.due=io(s)+Math.round(1e-3/s.tick);this.pull(s,'clock',1);if(w.rising&&this.high(s,this.scl)){w.rising=false;w.due=io(s)+this.half(s);}}
 clocked(s,level){
  const w=s.twi;if(!(s.m[this.TWCR]&4))return;if(level&&w.rising){w.rising=false;w.due=io(s)+this.half(s);this.units.schedule(s);return;}
  if(w.op===START&&w.step===0)this.free(s);else if(w.slave)this.follow(s,level);
 }
 moved(s,level){
  const w=s.twi;if(!(s.m[this.TWCR]&4))return;if(w.op===START&&w.step===0){this.free(s);return;}if(w.mine)return;
  // On a bus of another master: with the clock high, going down is a start and going up is a stop.
  if(!(s.pins[this.scl.p]&this.scl.mask))return;
  if(!level){const talking=w.slave>1;w.slave=1;w.count=0;w.byte=0;if(talking&&w.place)this.heardEnd(s);}else if(w.slave){const talking=w.slave>1;w.slave=0;if(talking)this.heardEnd(s);}
 }
 heardEnd(s){this.say(s,0xa0);}
 // A start needs both lines up.
 free(s){const w=s.twi;if(this.high(s,this.sda)&&this.high(s,this.scl)){w.slave=0;w.mine=true;this.wait(s,1);this.pull(s,'data',0);this.units.schedule(s);}else w.due=Infinity;}
 fire(s){
  const w=s.twi,{m}=s;
  if(w.rising){w.due=Infinity;this.units.note(s,'La línea SCL de I²C no sube: faltan las resistencias a la alimentación, o algo la mantiene abajo.');return;}
  if(w.op===START){
   if(w.step===1){this.pull(s,'clock',0);this.say(s,w.again?0x10:0x08);m[this.TWCR]&=~32;}
   else if(w.step===2)this.rise(s,3);else if(w.step===3){this.wait(s,1);this.pull(s,'data',0);}else if(w.step===4){w.step=0;this.free(s);}
   return;
  }
  if(w.op===STOP){if(w.step===1)this.rise(s,2);else{this.pull(s,'data',1);w.op=0;w.due=Infinity;w.mine=false;m[this.TWCR]&=~16;m[this.TWSR]=m[this.TWSR]&3|0xf8;if(m[this.TWCR]&32)this.begin(s);}return;}
  // Nine bits: the data is set with the clock down and read before the clock goes down again.
  if(w.step===1){this.rise(s,2);return;}
  const level=this.high(s,this.sda)?1:0;
  if(w.count<8){if(w.op===RECEIVE)w.byte=w.byte<<1&255|level;else if(w.data&&!level){this.pull(s,'data',1);this.pull(s,'clock',1);w.mine=false;this.say(s,0x38);return;}}else if(w.op===SEND)w.ack=1-level;
  this.pull(s,'clock',0);if(++w.count<9){this.set(s);this.wait(s,1);return;}
  if(w.op===RECEIVE){m[this.TWDR]=w.byte;this.say(s,w.ack?0x50:0x58);return;}
  const status=m[this.TWSR]&0xf8,address=status===0x08||status===0x10;this.say(s,address?w.byte&1?w.ack?0x40:0x48:w.ack?0x18:0x20:w.ack?0x28:0x30);
 }
 /** The bit that this side puts now. */
 set(s){const w=s.twi;this.pull(s,'data',w.count===8?w.op===RECEIVE?1-w.ack:1:w.op===RECEIVE?1:w.byte>>7-w.count&1);}
 begin(s){const w=s.twi;w.op=START;w.again=w.mine;if(w.mine){this.pull(s,'data',1);this.wait(s,2);}else{w.step=0;this.free(s);if(w.step===0)w.due=Infinity;}}
 // ---- When another one is the master ----
 follow(s,level){
  const w=s.twi,{m}=s;s.heard[this.sda.p]|=this.sda.mask;s.heard[this.scl.p]|=this.scl.mask;
  if(level){if(w.count<8){if(w.slave!==3)w.byte=w.byte<<1&255|(this.high(s,this.sda)?1:0);}else if(w.slave===3)w.ack=this.high(s,this.sda)?0:1;w.count++;return;}
  if(w.count===0)return;
  if(w.count<8){if(w.slave===3)this.pull(s,'data',w.byte>>7-w.count&1);return;}
  if(w.count===8){
   if(w.slave===1){const mask=~(m[this.TWAMR]|1)&255,own=(w.byte&mask)===(m[this.TWAR]&mask),all=w.byte===0&&m[this.TWAR]&1;w.ack=m[this.TWCR]&64&&(own||all)?1:0;w.place=own?1:2;}else if(w.slave===2)w.ack=m[this.TWCR]&64?1:0;
   this.pull(s,'data',w.slave===3||!w.ack?1:0);return;
  }
  // The ninth is over: the clock stays down until the program has seen it.
  w.count=0;this.pull(s,'data',1);
  if(w.slave===1){if(!w.ack){w.slave=0;return;}const reads=w.byte&1;m[this.TWDR]=w.byte;w.slave=reads?3:2;this.pull(s,'clock',0);this.say(s,reads?0xa8:w.place===2?0x70:0x60);}
  else if(w.slave===2){m[this.TWDR]=w.byte;this.pull(s,'clock',0);this.say(s,w.ack?w.place===2?0x90:0x80:w.place===2?0x98:0x88);if(!w.ack)w.slave=0;}
  else{this.pull(s,'clock',0);this.say(s,w.ack?m[this.TWCR]&64?0xb8:0xc8:0xc0);if(!w.ack)w.slave=0;}
 }
 install({reads,writes}){
  const {TWCR,TWSR,TWDR,units}=this;
  writes[TWSR]=(s,v)=>{s.m[TWSR]=s.m[TWSR]&0xf8|v&3;};writes[TWDR]=(s,v)=>{if(s.m[TWCR]&128||!s.twi.op)s.m[TWDR]=v;else s.m[TWCR]|=8;};
  writes[TWCR]=(s,v)=>{
   const {m}=s,w=s.twi,go=v&128;units.serveTo(s,s.cycle);const old=m[TWCR];m[TWCR]=v&0x75|(go?0:old&128)|old&8&~v;
   if(!(v&4)){Object.assign(w,this.fresh());units.drive(s,this.sda);units.drive(s,this.scl);units.schedule(s);return;}
   if(!(old&4)){units.drive(s,this.sda);units.drive(s,this.scl);s.heard[this.sda.p]|=this.sda.mask;s.heard[this.scl.p]|=this.scl.mask;}
   if(go){
    const status=m[TWSR]&0xf8;
    if(v&16&&w.mine){w.op=STOP;this.pull(s,'data',0);this.wait(s,1);}else if(v&16){m[TWCR]&=~16;this.pull(s,'data',1);this.pull(s,'clock',1);if(v&32)this.begin(s);}else if(v&32)this.begin(s);
    else if(w.mine&&status!==0xf8){const receive=status===0x40||status===0x50;w.op=receive?RECEIVE:SEND;w.count=0;w.byte=receive?0:m[TWDR];w.ack=v&64?1:0;this.set(s);this.wait(s,1);}
    else if(w.slave){w.byte=w.slave===3?m[TWDR]:0;if(w.slave===3)this.pull(s,'data',w.byte>>7&1);m[TWSR]=m[TWSR]&3|0xf8;this.pull(s,'clock',1);}else{m[TWSR]=m[TWSR]&3|0xf8;this.pull(s,'data',1);this.pull(s,'clock',1);}
   }
   units.look(s);units.schedule(s);
  };
 }
}

// ---- USI, the shift register of the small ones -------------------------------------------------------------------
export class Usi{
 constructor(units,spec){
  const {R}=units;Object.assign(this,{units,R,di:units.place(spec.di),out:units.place(spec.do),clock:units.place(spec.sck)});
  const mode=s=>s.m[R.USICR]>>4&3,port=(s,pin)=>s.m[R.PORTB]&pin.mask,down=pin=>s.m[R.DDRB]&pin.mask;
  units.owner(spec.do,s=>mode(s)===1?{level:s.usi.latch}:null);
  units.owner(spec.di,s=>mode(s)<2?null:s.m[R.DDRB]&this.di.mask&&!(port(s,this.di)&&s.usi.latch)?{out:1,level:0}:{out:0});
  units.owner(spec.sck,s=>mode(s)<2?null:s.m[R.DDRB]&this.clock.mask&&(!port(s,this.clock)||s.usi.held)?{out:1,level:0}:{out:0});
  units.ear(spec.sck,(s,level)=>this.turned(s,level));units.ear(spec.di,(s,level)=>{if(mode(s)<2)return;if(s.pins[this.clock.p]&this.clock.mask){s.m[R.USISR]|=level?32:128;if(!level&&s.m[R.USICR]&128)units.look(s);}});
  units.source('USI_START',s=>s.m[R.USISR]&s.m[R.USICR]&128,()=>{});units.source('USI_OVF',s=>s.m[R.USISR]&s.m[R.USICR]&64,()=>{});
 }
 fresh(){return {latch:0,held:false};}
 dueOf(){return Infinity;}
 fire(){}
 put(s){const v=s.m[this.R.USIDR]>>7;if(s.usi.latch!==v){s.usi.latch=v;this.units.drive(s,this.out);this.units.drive(s,this.di);}}
 shift(s){s.heard[this.di.p]|=this.di.mask;s.m[this.R.USIDR]=s.m[this.R.USIDR]<<1|s.pins[this.di.p]>>this.di.n&1;}
 count(s){
  const {R}=this,v=s.m[R.USISR],n=(v&15)+1;s.m[R.USISR]=v&240|n&15;if(n<16)return;
  s.m[R.USISR]|=64;s.m[R.USIBR]=s.m[R.USIDR];if((s.m[R.USICR]>>4&3)===3){s.usi.held=true;this.units.drive(s,this.clock);}if(s.m[R.USICR]&64)this.units.look(s);
 }
 // The data goes in with one edge of the clock and comes out with the other one.
 turned(s,level){
  const c=s.m[this.R.USICR];if(!(c&48)||!(c&8))return;s.heard[this.clock.p]|=this.clock.mask;const reads=level===(c&4?0:1);if(reads)this.shift(s);if(!(c&2))this.count(s);if(!reads)this.put(s);
 }
 install({reads,writes}){
  const {R,units}=this;
  writes[R.USIDR]=(s,v)=>{s.m[R.USIDR]=v;const c=s.m[R.USICR],level=s.pins[this.clock.p]>>this.clock.n&1;if(!(c&8)||level===(c&4?1:0))this.put(s);};
  writes[R.USISR]=(s,v)=>{const old=s.m[R.USISR];s.m[R.USISR]=old&~v&224|v&15;if(v&64&&s.usi.held){s.usi.held=false;units.drive(s,this.clock);}units.look(s);};
  writes[R.USICR]=(s,v)=>{
   const old=s.m[R.USICR];s.m[R.USICR]=v&~3;if((old^v)&48){this.put(s);for(const pin of [this.out,this.di,this.clock])units.drive(s,pin);}
   if(v&48&&v&2){if(!(v&12)){this.shift(s);this.put(s);this.count(s);}else if(v&8&&v&1)this.count(s);}
   // The clock pin turns over through its port.
   if(v&1){s.m[R.PORTB]^=this.clock.mask;units.drive(s,this.clock);units.refresh(s,this.clock.p);}
   units.look(s);
  };
 }
}
