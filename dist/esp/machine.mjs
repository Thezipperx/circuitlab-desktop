// A program of ESP-IDF: the machine of dist/c with FreeRTOS on top. One processor goes from task to task by their priority,
// and changes among equals at each tick, which lasts 10 ms as the system brings it. Tasks and objects are never changed in
// place: a new one takes their place, so that copying the state is only copying the lists.
import {CMachine,Halt} from '../c/machine.mjs';
import {allocate} from '../c/library.mjs';
import {EspUnits,CLOCK,LEVEL,OUT,UP,DOWN,DRAIN,IN} from './units.mjs';

export const TICK=CLOCK/100,BASE=0x3ffb0000,ROOM=300*1024,HANDLES=0x3f000000,FUNCTIONS=0x400d0000,KEPT=0x50000000,LASTING=0x1800;
const SWITCH=300,ENTRY=320,EXIT=160; // cycles of a change of task, and of going in and out of an interrupt
export const us=n=>Math.round(n*CLOCK/1e6);
/** What a timer does when its time comes. */
const FIRES={
 quiet:(vm,s,t)=>vm.collect(s,t.what.port),
 esp:(vm,s,t)=>t.what.isr?vm.isrCall(s,t.what.index,[t.what.arg]):vm.work(s,'esp_timer',22,t.what.index,[t.what.arg]),
 soft:(vm,s,t)=>vm.work(s,'Tmr Svc',1,t.what.index,[t.what.handle]),
 general:(vm,s,t,e)=>vm.counted(vm,s,t.what.id,e.at),
};

export class EspCMachine extends CMachine{
 constructor(chip,program,natives){
  const data=program.memory.data.at-BASE,size=Math.min(ROOM,Math.max(32768,Math.ceil((data+24576)/16384)*16384));if(data>ROOM-20000)throw Error(`Las variables ocupan ${data} bytes y quedan ${ROOM} para todo el programa`);
  super(program,natives,{base:BASE,size,low:0});
  Object.assign(this,{chip,counted:natives.get('__counted'),posted:natives.get('__post'),ends:natives.get('__ends'),linkage:16,perByte:.6,wordBits:32,heapStep:8,pace:.15,floatPace:.02,doubleKind:9,intKind:5,pointerKind:4,charSigned:false,traps:true,functionsAt:{at:FUNCTIONS,step:4},units:new EspUnits(chip),main:this.index('app_main')});
  // The slow memory goes on through a deep sleep; its last part, also through the other resets.
  this.slow=new Uint8Array(8192);if(program.memory.kept.at>KEPT+LASTING||program.memory.lasting.at>KEPT+8192)throw Error('Las variables RTC no entran: hay 8 KB');for(const w of program.writes)if(w.where==='kept'||w.where==='lasting')this.slow.set(w.bytes,w.at-KEPT);this.units.answered=(s,need,code)=>this.converted(s,need,code);
 }
 start(more={}){const s={cycle:0,next:Infinity,stop:false,error:null,check:0,asleep:false,deep:0,restarts:0,wokenBy:0,wokenPins:0,held:null,rtc:this.slow.slice()};this.units.start(s,more);this.boot(s);return s;}
 /** What is new each time that the chip starts. */
 boot(s){
  Object.assign(s,{m:this.image.slice(),heap:[],texts:{},token:0,tasks:[],now:-1,v:null,objects:[],calls:[],locked:0,inIsr:false,yields:false,woken:false,resched:true,rotate:false,wakeAt:Infinity,later:Infinity,turns:0,isr:{},isrAll:null,isrService:false,status:[0,0],service:{},random:0,series:null,rested:s.cycle,again:false,bootAt:s.cycle,sleep:null,least:Infinity,line:[],lineAt:0,loose:false,blocking:false,logs:{'*':3},legacy:null,fades:false,i2cs:null,buses:null,claims:{},wakes:null,wakePins:null,nvs:false,idleStack:0});
  this.task(s,this.main,'main',3584,1,[]);
 }
 restart(s,cause){const {text,ee,notes,watch,ext,heard,cycle,rtc,typed}=s;this.units.start(s,{eeprom:ee,watch,ext,cause});Object.assign(s,{text,ext,heard,notes,rtc,typed,typedAt:cycle,asleep:false,deep:0});if(cause!==8){s.rtc=this.slow.slice();s.rtc.set(rtc.subarray(LASTING),LASTING);s.wokenBy=0;s.wokenPins=0;}this.boot(s);s.restarts+=cause===8?0:1;s.edge=cycle;s.stop=true;s.again=true;}
 copy(s){const c={...s,m:s.m.slice(),rtc:s.rtc.slice(),v:s.v?this.copyThread(s.v):null,tasks:s.tasks.slice()};this.units.copy(c);return c;}

 // ---- The memory, which grows as it is asked for ----
 heapFrom(){return Math.ceil(this.dataEnd/8)*8+8;}
 heapEnd(){return BASE+ROOM;}
 grow(s,to){s.least=Math.min(s.least,this.free(s));const need=to-BASE;if(need<=s.m.length)return;const m=new Uint8Array(Math.min(ROOM,Math.ceil(need/32768)*32768));m.set(s.m);s.m=m;}
 free(s){return ROOM-(this.dataEnd-BASE)-s.heap.reduce((n,b)=>n+(b[2]?0:b[1]+8),0);}
 room(s,n){const at=allocate(this,s,n);if(!at)throw new Halt('No queda memoria: el programa pidió más de la que tiene el chip');return at;}
 outside(s,kind,at,v,writes=false){
  if(at>=KEPT&&at<KEPT+8184){const view=new DataView(s.rtc.buffer),i=at-KEPT,f=['Uint8','Int8','Uint16','Int16','Uint32','Int32','BigUint64','BigInt64','Float32','Float64'][kind];return writes?view['set'+f](i,v,true):view['get'+f](i,true);}
  if(at>=0x3ff00000&&at<0x3ff80000||at>=0x60000000&&at<0x60100000)return writes?this.register(s,at,Number(v)>>>0):this.register(s,at);
  const place='0x'+at.toString(16).padStart(8,'0');throw new Halt(at<4096?`Guru Meditation Error (${writes?'StoreProhibited':'LoadProhibited'}): el programa usó un puntero nulo`:`Guru Meditation Error (${writes?'StoreProhibited':'LoadProhibited'}): el programa ${writes?'escribió':'leyó'} fuera de su memoria, en ${place}`);
 }
 // The registers of the pins, for who writes on them directly.
 register(s,at,v){
  const {units}=this,o=at-this.chip.gpio,n=this.chip.count,first=this.chip.id==='esp32'?0x88:0x74,has=i=>Object.hasOwn(units.chip.pins,i),each=(from,run)=>{for(let i=0;i<32&&from+i<n;i++)if(v>>>i&1&&has(from+i))run(from+i);},all=(from,bit)=>{let w=0;for(let i=0;i<32&&from+i<n;i++)if(s.g[from+i]&bit)w|=1<<i;return w>>>0;},put=(from,bit)=>{for(let i=0;i<32&&from+i<n;i++)if(has(from+i))units.configure(s,from+i,v>>>i&1?bit:0,bit);};
  s.cycle+=v===undefined?4:6;const high=o>=0x10&&o<=0x18||o>=0x2c&&o<=0x34||o===0x40?32:0;
  // How each pin interrupts, and whether it only pulls down.
  if(o>=first&&o<first+4*n&&o%4===0){const pin=(o-first)/4,q=s.listens['gpio'+pin]||{kind:'gpio',pin,edge:0,on:false};if(v===undefined)return (s.g[pin]&DRAIN?4:0)|q.edge<<7|(q.on?1<<13:0);units.configure(s,pin,v&4?DRAIN:0,v&4?0:DRAIN);units.listen(s,'gpio'+pin,{...q,edge:v>>7&7,on:(v>>13&31)!==0});return;}
  if(v===undefined){if(o===0x3c||o===0x40){let w=0;for(let i=0;i<32&&high+i<n;i++)if(units.read(s,high+i))w|=1<<i;return w>>>0;}if(o===4||o===0x10)return all(high,LEVEL);if(o===0x20||o===0x2c)return all(high,OUT);if(o===0x44)return s.status[0];if(o===0x50)return s.status[1];if(o>=0&&o<0x5c)return 0;this.once(s,at);return 0;}
  switch(o){case 0x04:case 0x10:put(high,LEVEL);return;case 0x08:case 0x14:each(high,i=>units.configure(s,i,LEVEL));return;case 0x0c:case 0x18:each(high,i=>units.configure(s,i,0,LEVEL));return;case 0x20:case 0x2c:put(high,OUT);return;case 0x24:case 0x30:each(high,i=>units.configure(s,i,OUT));return;case 0x28:case 0x34:each(high,i=>units.configure(s,i,0,OUT));return;case 0x4c:s.status=[(s.status[0]&~v)>>>0,s.status[1]];return;case 0x58:s.status=[s.status[0],(s.status[1]&~v)>>>0];return;}
  this.once(s,at);
 }
 once(s,at){this.note(s,`El registro 0x${at.toString(16)} no se simula: de los registros, están los de los pines (GPIO).`);}
 oneBit(){}
 note(s,text){this.units.note(s,text);}
 busy(s,n){if(n<=40){s.cycle+=n;return;}if(s.v)s.v.wait=Math.max(s.v.wait,s.cycle)+n;}
 overflow(s){const t=s.tasks[s.now];return `La tarea «${t?.name||'?'}» se quedó sin pila (stack overflow): pedile más al crearla`;}

 // ---- Tasks ----
 /** The place of a text of the system. The chip has it in its flash, so it does not count as used memory. */
 still(s,text){if(!s.texts[text]){const at=this.room(s,text.length+1);this.putText(s,at,text);s.heap=s.heap.map(b=>b[0]===at?[...b,true]:b);s.texts={...s.texts,[text]:at};}return s.texts[text];}
 task(s,index,name,stack,prio,args,more={}){const at=this.room(s,stack),v=this.thread(index,at+stack,args);v.floor=at;const t={id:s.tasks.length,name,prio,base:prio,state:'ready',until:Infinity,on:null,v,stack:at,size:stack,value:0,pending:false,turn:++s.turns,...more};s.tasks=[...s.tasks,t];if(s.now<0||prio>s.tasks[s.now].prio)s.resched=true;this.plan(s);return t.id;}
 change(s,i,q){const list=s.tasks.slice();list[i]={...list[i],...q};s.tasks=list;return list[i];}
 current(s){const t=s.now>=0&&!s.inIsr?s.tasks[s.now]:null;if(!t)throw new Halt('Eso no se puede llamar desde una interrupción');return t;}
 taskOf(s,handle){if(!handle)return this.current(s).id;const i=(handle-HANDLES-8)/16;if(!Number.isInteger(i)||!s.tasks[i])throw new Halt('Se usó una tarea que no existe, o que ya se borró');return i;}
 handleOf(i){return HANDLES+8+16*i;}
 tick(s){return Math.floor((s.cycle-s.bootAt)/TICK+1e-9);}
 /** The cycle in which a wait of so many ticks ends: it is counted from the last tick, not from now. */
 after(s,ticks){return ticks>=0xffffffff?Infinity:s.bootAt+(this.tick(s)+ticks)*TICK;}
 plan(s){let at=s.later;for(const t of s.tasks)if(t&&t.state==='blocked'&&t.until<at)at=t.until;const t=s.tasks[s.now];if(t&&s.tasks.some(q=>q&&q!==t&&q.state==='ready'&&q.prio===t.prio))at=Math.min(at,s.bootAt+(this.tick(s)+1)*TICK);s.wakeAt=at;}
 /** The current task waits: until a time, or for something. What it gets later takes the place of what the call returned. */
 block(s,until,on=null){
  if(s.inIsr)throw new Halt('Eso no se puede llamar desde una interrupción, porque espera: va la versión que termina en FromISR');this.current(s);if(s.locked)throw new Halt('El programa espera con las interrupciones apagadas, entre portENTER_CRITICAL y portEXIT_CRITICAL');
  this.change(s,s.now,{state:'blocked',until,on,since:++s.turns});s.resched=true;s.again=true;this.plan(s);return 0;
 }
 give(s,i,result){if(i===s.now){const {S}=s.v;if(S.length)S[S.length-1]=result;return;}const {v}=s.tasks[i];this.change(s,i,{v:{...v,S:[...v.S.slice(0,-1),result]}});}
 ready(s,i,result){
  this.change(s,i,{state:'ready',until:Infinity,on:null,turn:++s.turns});if(result!==undefined)this.give(s,i,result);const t=s.tasks[s.now];
  if(!t||s.tasks[i].prio>t.prio){if(s.inIsr){s.woken=true;s.later=Math.min(s.later,s.bootAt+(this.tick(s)+1)*TICK);}else s.resched=true;}this.plan(s);
 }
 waiting(s,test){let best=null;for(const t of s.tasks)if(t&&t.state==='blocked'&&t.on&&test(t.on)&&(!best||t.prio>best.prio||t.prio===best.prio&&t.since<best.since))best=t;return best;}
 /** Those that wait for something without a value of its own try again. */
 again(s,test){for(const t of s.tasks)if(t?.state==='blocked'&&t.on&&test(t.on))this.ready(s,t.id);}
 wake(s){
  if(s.cycle>=s.later){s.later=Infinity;s.resched=true;}
  for(const t of s.tasks)if(t&&t.state==='blocked'&&t.until<=s.cycle){const {on}=t;this.change(s,t.id,{state:'ready',until:Infinity,on:null,turn:++s.turns});if(on?.late!==undefined)this.give(s,t.id,typeof on.late==='string'?this.ends[on.late](this,s,on,t):on.late);s.resched=true;}
  const t=s.tasks[s.now];if(t&&s.tasks.some(q=>q&&q!==t&&q.state==='ready'&&q.prio===t.prio)){s.rotate=true;s.resched=true;}this.plan(s);
 }
 choose(s){let best=null;for(const t of s.tasks)if(t&&t.state==='ready'&&(!best||t.prio>best.prio||t.prio===best.prio&&(s.rotate?t.turn<best.turn:t.id===s.now||best.id!==s.now&&t.turn<best.turn)))best=t;return best?best.id:-1;}
 switchTo(s,i){
  if(s.now>=0&&s.tasks[s.now])this.change(s,s.now,{v:s.v});s.now=i;s.v=i<0?null:this.copyThread(s.tasks[i].v);if(i<0)s.rested=s.cycle;else{this.change(s,i,{turn:++s.turns});s.cycle+=SWITCH;}this.plan(s);
 }
 remove(s,i){const t=s.tasks[i],list=s.tasks.slice();list[i]=null;s.tasks=list;s.heap=s.heap.filter(b=>b[0]!==t.stack);if(i===s.now){s.now=-1;s.v=null;s.resched=true;s.again=true;}this.plan(s);}
 // ---- Functions that the system calls: from a task of its own, or as interrupts ----
 work(s,name,prio,index,args){
  const i=s.service[name];if(i===undefined){const n=this.task(s,index,name,3584,prio,args,{jobs:[]});s.service={...s.service,[name]:n};return;}
  const t=s.tasks[i];if(t.state==='idle')this.job(s,i,{index,args});else this.change(s,i,{jobs:[...t.jobs,{index,args}]});
 }
 job(s,i,{index,args}){const t=s.tasks[i],v=this.thread(index,t.stack+t.size,args);v.floor=t.stack;this.change(s,i,{v,state:'ready',turn:++s.turns});const now=s.tasks[s.now];if(!now||t.prio>now.prio)s.resched=true;this.plan(s);}
 isrCall(s,index,args,more){s.calls=[...s.calls,{index,args,more}];}
 enterIsr(s){
  const [{index,args,more},...rest]=s.calls;s.calls=rest;s.inIsr=true;s.woken=false;s.cycle+=ENTRY;
  if(!s.v){s.v=this.thread(index,this.idleTop(s),args);s.v.floor=0;s.v.alone=more||{};}else this.interrupt(s,s.v,index,args,more||{});
 }
 idleTop(s){if(!s.idleStack)s.idleStack=this.room(s,1536);return s.idleStack+1536;}
 returned(s,v,kind,value){
  s.inIsr=false;s.cycle+=EXIT;if(s.yields||kind.yields&&value)s.resched=true;s.yields=false;
  // An interrupt by level comes again while the level is there.
  if(kind.pin!==undefined){const q=s.listens['gpio'+kind.pin];if(q?.on&&q.edge>=4&&s.levels[kind.pin]===(q.edge===5?1:0))s.events=[...s.events,{kind:'gpio',pin:kind.pin}];}
 }
 finished(s){
  const {v}=s;if(v.alone){s.v=null;this.returned(s,v,v.alone,v.S.pop());return;}const t=s.tasks[s.now];
  if(t.jobs){const [next,...rest]=t.jobs;if(next){this.change(s,t.id,{jobs:rest});this.job(s,t.id,next);s.v=this.copyThread(s.tasks[t.id].v);}else{this.change(s,t.id,{state:'idle'});s.resched=true;}return;}
  if(t.name==='main'&&t.id===0){this.remove(s,t.id);return;}throw new Halt(`FreeRTOS: la tarea «${t.name}» llegó a su final. Una tarea no vuelve: tiene que terminar con vTaskDelete(NULL)`);
 }

 // ---- What the units tell ----
 events(s){
  const list=s.events;s.events=[];const {units}=this;
  for(const e of list){
   if(e.kind==='gpio'){if(s.isrAll){const w=e.pin>>5;s.status=s.status.map((v,i)=>i===w?(v|1<<(e.pin&31))>>>0:v);this.isrCall(s,s.isrAll.index,[s.isrAll.arg],{pin:e.pin});}else{const q=s.isr[e.pin];if(q)this.isrCall(s,q.index,[q.arg],{pin:e.pin});}}
   else if(e.kind==='heard'){
    // The driver takes what has come when there is a lot of it, or when nothing else comes for a while.
    const u=s.uarts[e.port];if(!u.driver){if(e.port===0)this.again(s,on=>on.kind==='console');if(u.got.length>128)units.set(s,'uarts',e.port,{...u,got:u.got.slice(0,128)});}else if(u.got.length>=120)this.collect(s,e.port);else this.timer(s,{kind:'quiet',port:e.port},s.cycle+100*units.bit(u),0,'quiet'+e.port);}
   else if(e.kind==='sent'){const u=s.uarts[e.port];for(const t of s.tasks)if(t?.on?.kind==='uartSpace'&&t.on.port===e.port&&(t.on.most<0?u.at<0:u.queue.length<=t.on.most))this.ready(s,t.id,t.on.result);}
   else if(['i2c','spi','wave'].includes(e.kind)){const t=s.tasks.find(t=>t?.on?.kind===e.kind&&t.on.port===e.port);if(t){const {on}=t;this.ready(s,t.id,on.again?undefined:on.done?this.ends[on.done](this,s,on):0);}this.again(s,on=>on.kind==='bus'&&on.what===e.kind+e.port);}
   else if(e.kind==='faded'){const t=s.tasks.find(t=>t?.on?.kind==='fade'&&t.on.channel===e.channel);if(t)this.ready(s,t.id,0);}
   else if(e.kind==='pulse')this.pulse(s,e);
   else{const t=s.timers[e.id];if(t)FIRES[t.what.kind](this,s,t,e);}
  }
 }
 /** Calls something at a cycle, once or again and again. `key` says which one it takes the place of. */
 timer(s,what,due,period,key){let n=s.timers.findIndex(t=>t?.key===key);if(n<0)n=s.timers.findIndex(t=>!t);if(n<0)n=s.timers.length;this.units.set(s,'timers',n,{key,kind:'timer',what,due:Math.max(due,s.cycle),period,on:true});this.units.schedule(s);}
 quiet(s,key){const n=s.timers.findIndex(t=>t?.key===key);if(n>=0){this.units.set(s,'timers',n,null);this.units.schedule(s);}}
 sounds(s,key){return !!s.timers.find(t=>t?.key===key)?.on;}
 collect(s,port){
  let u=s.uarts[port];if(!u?.driver||!u.got.length)return;this.quiet(s,'quiet'+port);const {got}=u,lost=u.ring.length+got.length>u.keeps;u=this.units.set(s,'uarts',port,{...u,ring:[...u.ring,...got].slice(0,u.keeps),got:[]});if(lost)this.note(s,`UART${port}: se perdieron datos, porque nadie los leyó a tiempo.`);
  if(u.queueHandle)this.post(s,u.queueHandle,[...this.words([lost?2:0,got.length]),1,0,0,0]);
  for(;;){const t=this.waiting(s,on=>on.kind==='uart'&&on.port===port);u=s.uarts[port];if(!t||u.ring.length<t.on.need)break;const {on}=t;this.put(s,on.to,u.ring.slice(0,on.need));this.units.set(s,'uarts',port,{...u,ring:u.ring.slice(on.need)});this.ready(s,t.id,on.need);}
  if(port===0)this.again(s,on=>on.kind==='console');
 }
 words(list){return [...new Uint8Array(Uint32Array.from(list).buffer)];}
 /** Puts something in a queue from outside of the program. */
 post(s,handle,bytes){this.posted(this,s,handle,bytes);}
 pulse(s,{id,level}){
  const c=s.objects[id];if(!c)return;const u=s.objects[c.unit],put=(i,q)=>{const list=s.objects.slice();list[i]={...list[i],...q};s.objects=list;};if(!u?.on)return;const up=(level^c.flip&1)===1,gate=c.level>=0?(s.levels[c.level]^c.flip>>1&1)===1:true,way=c.level>=0?gate?c.high:c.low:0;let by=[0,1,-1][up?c.up:c.down]||0;if(way===2)by=0;else if(way===1)by=-by;if(!by)return;
  let count=u.count+by,{all}=u,hit=null;if(count>=u.high||count<=u.low){hit=count;all+=count;count=0;}else if(u.points.includes(count))hit=count;put(c.unit,{count,all});
  if(hit!==null&&u.index!==undefined&&u.points.includes(hit)){this.write(s,5,u.event,hit);this.write(s,5,u.event+4,0);this.isrCall(s,u.index,[HANDLES+0x100000+8+16*c.unit,u.event,u.arg],{yields:true});}
 }
 converted(s,need,code){if(need.to)this.write(s,5,need.to,code);this.give(s,s.now,code);this.busy(s,us(need.time||30));}

 // ---- Sleep: the whole chip stops until its time comes, or a pin wakes it ----
 fallAsleep(s,deep,until,tests){
  const {units}=this;s.sleep={deep,until,tests};s.asleep=true;s.deep=deep?3:1;s.again=true;
  if(deep){Object.assign(s,{ledc:{timers:[],channels:[]},ledcDue:Infinity,uarts:[],i2c:[],spi:[],waves:[],timers:[],listens:{},dac:s.dac.map(()=>null)});const wakes=new Set(tests.flatMap(t=>t.pins));for(let n=0;n<this.chip.count;n++){s.from[n]=-1;units.configure(s,n,0,wakes.has(n)?0xff&~(UP|DOWN|IN):0xff);}}
  else s.ledc={...s.ledc,timers:s.ledc.timers.map(t=>t&&t.paused===undefined?{...t,paused:s.cycle,slept:true}:t)};
  for(const t of tests)for(const n of t.pins)s.heard[n>>3]|=1<<(n&7);units.schedule(s);this.drawn(s);
 }
 /** What it takes from its supply changes, and the circuit has to know when. */
 drawn(s){if(!s.stop)s.edge=s.cycle;s.stop=true;}
 /** Goes on sleeping, or wakes up. */
 sleeping(s,until){
  const {deep,until:end,tests}=s.sleep;let by=s.cycle>=end?4:0,pins=0;if(!by)for(const t of tests){const on=t.pins.filter(n=>s.levels[n]===t.level);if(t.all?on.length===t.pins.length:on.length){by=t.cause;pins=on.reduce((m,n)=>m+2**n,0);break;}}
  if(!by){s.cycle=Math.min(until,Math.max(s.cycle+1,Math.min(end,s.next)));return;}
  s.sleep=null;s.asleep=false;s.deep=0;s.wokenBy=by;s.wokenPins=pins;if(deep){this.restart(s,8);this.drawn(s);return;}
  this.drawn(s);s.cycle+=us(300);s.ledc={...s.ledc,timers:s.ledc.timers.map(t=>t?.slept?{...t,from:t.from+s.cycle-t.paused,paused:undefined,slept:false}:t)};this.units.pwmChanged(s);
 }

 // ---- Running ----
 run(s,until){
  s.stop=false;const {units}=this;
  try{
   while(s.cycle<until&&!s.stop){
    if(s.cycle>=s.next){units.serve(s);if(s.stop)break;}if(s.events.length)this.events(s);if(s.sleep){this.sleeping(s,until);continue;}
    if(s.cycle>=s.wakeAt)this.wake(s);if(s.calls.length&&!s.locked&&!s.inIsr){this.enterIsr(s);continue;}
    if(s.resched&&!s.inIsr&&!s.locked){s.resched=false;const i=this.choose(s);s.rotate=false;if(i!==s.now||s.now>=0&&!s.v){this.switchTo(s,i);continue;}this.plan(s);}
    if(!s.v){s.cycle=Math.min(until,Math.max(s.cycle+1,Math.min(s.next,s.wakeAt)));s.rested=s.cycle;continue;}
    const {v}=s,most=Math.min(until,s.wakeAt>s.cycle&&!s.locked?s.wakeAt:Infinity);
    if(v.wait>s.cycle){s.cycle=Math.min(most,v.wait,Math.max(s.cycle+1,s.next));continue;}if(v.done){this.finished(s);continue;}
    if(s.cycle-s.rested>5*CLOCK){s.rested=s.cycle;this.note(s,`Task watchdog: la tarea «${s.tasks[s.now]?.name}» no deja lugar a las demás desde hace 5 s. En su ciclo hace falta un vTaskDelay de por lo menos un tick (10 ms).`);}
    s.again=false;this.play(s,most);
   }
  }catch(e){if(!(e instanceof Halt))throw e;s.error=e.message;s.failed=s.v?this.lineOf(s.v.pc-1):0;s.stop=true;}
  return s;
 }
}
