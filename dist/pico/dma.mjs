// The DMA of an RP2040: twelve channels that move data by themselves, at the pace of whoever asks for it, one after another
// through chains. Reached by its registers, with their four orders and the one of each that starts the channel.
const ORDER=[['read','write','count','ctrl'],['ctrl','read','write','count'],['ctrl','count','read','write'],['ctrl','write','count','read']];
const channel=i=>({read:0,write:0,count:0,left:0,ctrl:i<<11,busy:false,credits:0,from:0,taken:0});
export const newDma=()=>({ch:Array.from({length:12},(_,i)=>channel(i)),raised:0,inte:[0,0],force:[0,0],timers:[0,0,0,0],last:0,due:Infinity,bulk:null});
export const copyDma=d=>({...d,ch:d.ch.map(c=>({...c})),inte:d.inte.slice(),force:d.force.slice(),timers:d.timers.slice()});
const paceOf=c=>c.ctrl>>>15&63,inside=at=>at>=0x20000000&&at<0x20042000;
// How many data go in one go when only memory is involved and nobody else asks: they are there at the most this many cycles late.
const BULK=16;

export class Dma{
 constructor(units){this.units=units;}
 of(s){return s.dma??=newDma();}
 due(s){return s.dma?.due??Infinity;}
 poke(s){const d=s.dma;if(!d||!d.ch.some(c=>c.busy))return;const at=this.units.when(s)+1;if(d.due<=at)return;d.due=at;this.units.schedule(s);}
 /** Someone that is not a queue asks for a transfer. */
 credit(s,pace){const d=s.dma;if(!d)return;let any=false;for(const c of d.ch)if(c.busy&&paceOf(c)===pace){c.credits=Math.min(63,c.credits+1);any=true;}if(any)this.poke(s);}
 paced(s,pace){return !!s.dma?.ch.some(c=>c.busy&&paceOf(c)===pace);}
 /** The cycle from which a channel can move its next datum. */
 ready(s,c,now){
  if(!(c.ctrl&1))return Infinity;const pace=paceOf(c),{pio}=this.units;if(pace===63)return now;if(pace<16){const n=pace>>3,i=pace&3;return (pace&4?pio.canTake(s,n,i):pio.canPut(s,n,i))?now:Infinity;}
  if(pace>=59){const w=s.dma.timers[pace-59],x=w>>>16,y=w&65535;return x?c.from+Math.ceil((c.taken+1)*y/x):Infinity;}
  return c.credits>0?now:Infinity;
 }
 /** Does what a run from memory to memory should have done by now. */
 settle(s,now=this.units.when(s)){const {bulk}=s.dma;if(!bulk)return;s.dma.bulk=null;const c=s.dma.ch[bulk.i];for(let k=Math.min(c.left-1,Math.floor(now-bulk.from));k>0;k--)this.move(s,c);}
 fire(s){
  const d=s.dma,{now}=this.units;let next=Infinity;d.due=Infinity;this.settle(s,now);
  for(let k=1;k<=12;k++){const i=(d.last+k)%12,c=d.ch[i];if(!c.busy)continue;const at=this.ready(s,c,now);if(at>now){next=Math.min(next,at);continue;}
   d.last=i;const pace=paceOf(c);
   // Without a pace it takes one datum for each cycle. From memory to memory, and alone, several go together when the last of them is due.
   const most=Math.min(BULK,c.left)-1;if(pace===63&&most>1&&inside(c.read)&&inside(c.write)&&!d.ch.some((o,j)=>j!==i&&o.busy&&this.ready(s,o,now+most)<=now+most)){d.bulk={i,from:now};d.due=now+most;return;}
   this.move(s,c);c.taken++;if(c.credits)c.credits--;if(!c.left)this.end(s,i);d.due=Math.min(d.due,now+1);return;}
  d.due=Math.min(d.due,next);
 }
 move(s,c){
  const {vm}=this.units,size=1<<(c.ctrl>>>2&3),kind=size===1?0:size===2?2:4;let v=vm.read(s,kind,c.read)>>>0;
  if(c.ctrl>>>22&1)v=size===4?(v>>>24|v>>>8&0xff00|v<<8&0xff0000|v<<24)>>>0:size===2?v>>>8|v<<8&0xff00:v;
  // What goes to a register is there in all of its four bytes.
  if(c.write<0x20000000||c.write>=0x20042000)vm.outside(s,4,c.write-c.write%4,size===1?v*0x1010101:size===2?v*0x10001:v,true);else vm.write(s,kind,c.write,v);
  const ring=c.ctrl>>>6&15,wrapsWrite=c.ctrl>>>10&1,step=(at,wraps)=>{const next=at+size;if(!ring||!wraps)return next;const span=2**ring;return at-at%span+next%span;};
  if(c.ctrl>>>4&1)c.read=step(c.read,!wrapsWrite);if(c.ctrl>>>5&1)c.write=step(c.write,wrapsWrite);c.left--;
 }
 end(s,i){const d=s.dma,c=d.ch[i];c.busy=false;if(!(c.ctrl>>>21&1)){d.raised|=1<<i;s.look=true;}s.doneDma=true;const next=c.ctrl>>>11&15;if(next!==i&&next<12)this.start(s,next);}
 start(s,i){const d=this.of(s),c=d.ch[i];if(!(c.ctrl&1)||c.busy)return;const pace=paceOf(c);if(pace>=16&&pace<24||pace>31&&pace<59){this.units.note(s,`El DMA solo se simula al ritmo del PIO, del PWM, de sus temporizadores o sin espera: DREQ ${pace} no está.`);}c.left=c.count;c.credits=0;c.taken=0;c.from=this.units.when(s);if(!c.left){this.end(s,i);return;}c.busy=true;this.units.pwmChanged(s);d.due=Math.min(d.due,this.units.when(s)+1);this.units.schedule(s);}
 asks(s,line){const d=s.dma;return !!d&&(d.raised&d.inte[line]|d.force[line])!==0;}
 load(s,at){
  const d=this.of(s);this.halfway(s);if(at<0x300){const c=d.ch[at>>6],what=ORDER[at>>4&3][at>>2&3];return what==='ctrl'?(c.ctrl|(c.busy?1<<24:0))>>>0:what==='count'?c.busy?c.left:0:c[what]>>>0;}
  switch(at){case 0x400:case 0x410:return d.raised;case 0x404:return d.inte[0];case 0x408:return d.force[0];case 0x40c:return d.raised&d.inte[0]|d.force[0];case 0x414:return d.inte[1];case 0x418:return d.force[1];case 0x41c:return d.raised&d.inte[1]|d.force[1];case 0x448:return 12;}
  return at>=0x420&&at<0x430?d.timers[(at-0x420)/4]:0;
 }
 /** Whoever looks at a run, or changes it, finds it as far as it should be. */
 halfway(s){if(!s.dma.bulk)return;this.settle(s);this.poke(s);}
 store(s,at,v){
  const d=this.of(s);this.halfway(s);if(at<0x300){
   const i=at>>6,c=d.ch[i],k=at>>2&3,what=ORDER[at>>4&3][k],ran=c.ctrl&1;c[what]=what==='ctrl'?v&0xffffff:v>>>0;
   // A channel that is off keeps its place, and goes on from there.
   if(what==='ctrl'&&c.busy&&v&1&&!ran){c.from=this.units.when(s);c.taken=0;this.poke(s);}
   // Zero in the register that starts it is the end of a list.
   if(k===3){if(v||what==='count'){if(what==='count'&&!v){if(c.ctrl>>>21&1){d.raised|=1<<i;s.look=true;}}else this.start(s,i);}else if(c.ctrl>>>21&1){d.raised|=1<<i;s.look=true;}}return;}
  switch(at){
   case 0x400:case 0x40c:case 0x41c:case 0x410:d.raised&=~v;break;case 0x404:d.inte[0]=v&0xfff;s.look=true;break;case 0x408:d.force[0]=v&0xfff;s.look=true;break;case 0x414:d.inte[1]=v&0xfff;s.look=true;break;case 0x418:d.force[1]=v&0xfff;s.look=true;break;
   case 0x430:for(let i=0;i<12;i++)if(v>>>i&1)this.start(s,i);break;case 0x444:for(let i=0;i<12;i++)if(v>>>i&1)d.ch[i].busy=false;break;
   default:if(at>=0x420&&at<0x430){const i=(at-0x420)/4;d.timers[i]=v>>>0;for(const c of d.ch)if(c.busy&&paceOf(c)===59+i){c.from=this.units.when(s);c.taken=0;}this.poke(s);}}
 }
}
