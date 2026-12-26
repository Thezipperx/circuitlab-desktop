// C, third part: the machine that runs the compiled program. It has a real memory, where every variable has its address, and
// two stacks: that of the values being worked out and that of the calls. What it remembers can be copied, so that a step of
// the circuit may be taken again. Each instruction takes the time that the chip would need, about.
import {compute,convert,wrap,CLASS} from './types.mjs';

const names='HALT PUSH PUSHK LEA PLUS LD LDL LDA ST STL STA DUP POP SWAP ADD SUB MUL DIV MOD AND OR XOR SHL SHR NEG NOT LNOT EQ NE LT LE GT GE CAST JMP JZ JNZ SWITCH CALL CALLI RET NATIVE COPY ZERO INC LDBF STBF SBI CBI NOP VA ARG'.split(' ');
export const OP=Object.fromEntries(names.map((n,i)=>[n,i])),opNames=names;
/** How a type is kept in memory: from 0 on, u8 i8 u16 i16 u32 i32 u64 i64 f32 f64. */
export const kindOf=t=>t.k==='p'||t.k==='fn'?t.size===2?2:4:t.k==='f'?t.size===4?8:9:(t.size===1?0:t.size===2?2:t.size===4?4:6)+(t.u?0:1);
const SIZES=[1,1,2,2,4,4,8,8,4,8],KIND_CLASS=[9,8,2,1,4,3,6,5,7,0],raw=new Uint8Array(8),F32=new Float32Array(raw.buffer),F64=new Float64Array(raw.buffer),I64=new BigInt64Array(raw.buffer),U64=new BigUint64Array(raw.buffer);
const signOf=['+','-','*','/','%','&','|','^','<<','>>'];
/** What stops a program: it says it to whoever wrote it. */
export class Halt extends Error{}

export class CMachine{
 /** `memory`: {base, size, low}: from `base + low` on it is plain memory, and what is outside belongs to `device`. */
 constructor(program,natives,{base,size,low=0}){
  Object.assign(this,{program,base,size,low});this.natives=program.natives.map(n=>natives.get(n));this.handlers=new Map();
  this.image=new Uint8Array(size);this.flash=new Uint8Array(0);this.flashAt=program.memory.flash?.from??Infinity;if(program.memory.flash)this.flash=new Uint8Array(program.memory.flash.at-program.memory.flash.from);
  this.first={};for(const w of program.writes){const bytes=w.bytes||[...this.image.subarray(w.from-base,w.from-base+w.size)];if(w.where==='data'||w.where==='kept'){if(w.at-base+bytes.length>size)throw Error('Los datos del programa no entran en la memoria');this.image.set(bytes,w.at-base);}else if(w.where==='flash')this.flash.set(bytes,w.at-this.flashAt);else bytes.forEach((v,i)=>{this.first[w.at+i]=v;});}
  this.dataEnd=program.memory.data.at;
 }
 index(name){return this.program.functions.findIndex(f=>f.name===name&&f.entry>=0);}
 /** A thread: its two stacks and where it goes. */
 thread(entry,top,args=[]){const v={pc:0,fp:top,sp:top,S:[...args],R:[],wait:0,top,name:''};this.enter(v,entry,null);return v;}
 enter(v,index,extra){const f=this.program.functions[index];if(!f||f.entry<0)throw new Halt('El programa salta a una función que no existe');v.fp=v.sp-=f.frame+this.linkage;v.pc=f.entry;}
 copyThread(v){return {...v,S:v.S.slice(),R:v.R.slice()};}
 // ---- Memory ----
 read(s,kind,at){
  const i=at-this.base,{m}=s;if(i<this.low||i+SIZES[kind]>this.size)return this.outside(s,kind,at);
  switch(kind){
   case 0:return m[i];case 1:return m[i]<<24>>24;case 2:return m[i]|m[i+1]<<8;case 3:return (m[i]|m[i+1]<<8)<<16>>16;case 4:return (m[i]|m[i+1]<<8|m[i+2]<<16|m[i+3]<<24)>>>0;case 5:return m[i]|m[i+1]<<8|m[i+2]<<16|m[i+3]<<24;
   case 8:for(let k=0;k<4;k++)raw[k]=m[i+k];return F32[0];
  }
  for(let k=0;k<8;k++)raw[k]=m[i+k];return kind===6?U64[0]:kind===7?I64[0]:F64[0];
 }
 write(s,kind,at,v){
  const i=at-this.base,{m}=s;if(i<this.low||i+SIZES[kind]>this.size){this.outside(s,kind,at,v,true);return;}
  switch(kind){
   case 0:case 1:m[i]=v;return;case 2:case 3:m[i]=v;m[i+1]=v>>8;return;case 4:case 5:m[i]=v;m[i+1]=v>>>8;m[i+2]=v>>>16;m[i+3]=v>>>24;return;
   case 8:F32[0]=v;for(let k=0;k<4;k++)m[i+k]=raw[k];return;case 6:U64[0]=BigInt.asUintN(64,v);break;case 7:I64[0]=BigInt.asIntN(64,v);break;default:F64[0]=v;
  }
  for(let k=0;k<8;k++)m[i+k]=raw[k];
 }
 /** Values that were written in the memory of the program. */
 fromFlash(kind,at){const i=at-this.flashAt;for(let k=0;k<8;k++)raw[k]=this.flash[i+k]??0;const v=raw[0]|raw[1]<<8|raw[2]<<16|raw[3]<<24;return kind===8?F32[0]:kind===9?F64[0]:kind===6?U64[0]:kind===7?I64[0]:wrap(v,KIND_CLASS[kind]);}
 byte(s,at){return at>=this.flashAt&&at<this.flashAt+this.flash.length?this.flash[at-this.flashAt]:this.read(s,0,at)&255;}
 text(s,at,most=65536){if(!at)return '';const out=[];for(let i=0;i<most;i++){const b=this.byte(s,at+i);if(!b)break;out.push(b);}return new TextDecoder('utf-8').decode(Uint8Array.from(out));}
 bytes(s,at,n){const out=new Uint8Array(n);for(let i=0;i<n;i++)out[i]=this.byte(s,at+i);return out;}
 put(s,at,bytes){for(let i=0;i<bytes.length;i++)this.write(s,0,at+i,bytes[i]);}
 putText(s,at,text,room=Infinity){const b=new TextEncoder().encode(text),n=Math.min(b.length,room-1);for(let i=0;i<n;i++)this.write(s,0,at+i,b[i]);if(room>0)this.write(s,0,at+Math.max(0,n),0);return b.length;}
 functionOf(at){const {at:from,step}=this.functionsAt,i=(at-from)/step;if(!Number.isInteger(i)||!this.program.functions[i]||this.program.functions[i].entry<0)throw new Halt(at?'El programa llama a una dirección que no es una función':'El programa llama a un puntero nulo');return i;}
 // ---- Running ----
 /** Puts a call on top of what a thread was doing. `kind` says who asked for it, and it is told when the call ends. */
 interrupt(s,v,index,args,kind,cycles=0){const f=this.program.functions[index];v.R.push({pc:v.pc,fp:v.fp,sp:v.sp,n:v.S.length,left:Math.max(0,v.wait-s.cycle),kind,returns:f.returns});v.wait=0;for(const a of args)v.S.push(a);this.enter(v,index,null);s.cycle+=cycles;}
 lineOf(pc){return this.program.lines[pc]??0;}
 /** Runs the current thread until a cycle, or until something changes outside. Returns when it has to be looked at again. */
 play(s,until){
  const {op,a,b,cost,pool,functions}=this.program,v=s.v,{S}=v;let {pc,fp}=v,cycle=s.cycle;const limit=()=>s.check?cycle+1:Math.min(until,s.next);let most=limit();
  const out=()=>{v.pc=pc;v.fp=fp;s.cycle=cycle;};
  try{
   do{
    const x=a[pc],y=b[pc],o=op[pc];cycle+=cost[pc++];
    switch(o){
     case 1/*PUSH*/:S.push(x);break;case 2/*PUSHK*/:S.push(pool[x]);break;case 3/*LEA*/:S.push(fp+x);break;case 4/*PLUS*/:S.push(wrap(S.pop()+x,y));break;
     case 5/*LD*/:{const at=S.pop();if(at-this.base<this.low||at-this.base>=this.size)s.cycle=cycle;S.push(this.read(s,y,at));break;}
     case 6/*LDL*/:S.push(this.read(s,y,fp+x));break;
     case 7/*LDA*/:s.cycle=cycle;S.push(this.read(s,y,x>>>0));break;
     case 8/*ST*/:{const w=S.pop(),at=S.pop();if(at-this.base<this.low||at-this.base>=this.size){out();this.write(s,y&15,at,w);cycle=s.cycle;most=limit();}else this.write(s,y&15,at,w);if(y&16)S.push(w);break;}
     case 9/*STL*/:{const w=S[S.length-1];this.write(s,y&15,fp+x,w);if(!(y&16))S.pop();break;}
     case 10/*STA*/:{const w=S[S.length-1],at=x>>>0;if(at-this.base<this.low||at-this.base>=this.size){out();this.write(s,y&15,at,w);cycle=s.cycle;most=limit();}else this.write(s,y&15,at,w);if(!(y&16))S.pop();break;}
     case 11/*DUP*/:S.push(S[S.length-1]);break;case 12/*POP*/:S.pop();break;case 13/*SWAP*/:{const n=S.length,w=S[n-1];S[n-1]=S[n-2];S[n-2]=w;break;}
     case 14/*ADD*/:{const w=S.pop(),n=S.length-1;S[n]=x===3?S[n]+w|0:x===2?S[n]+w&65535:x===1?S[n]+w<<16>>16:wrap(S[n]+w,x);break;}
     case 15/*SUB*/:{const w=S.pop(),n=S.length-1;S[n]=x===3?S[n]-w|0:x===2?S[n]-w&65535:x===1?S[n]-w<<16>>16:wrap(S[n]-w,x);break;}
     case 16/*MUL*/:case 19/*AND*/:case 20/*OR*/:case 21/*XOR*/:case 22/*SHL*/:case 23/*SHR*/:{const w=S.pop(),n=S.length-1;S[n]=compute(signOf[o-14],S[n],w,x);break;}
     case 17/*DIV*/:case 18/*MOD*/:{const w=S.pop(),n=S.length-1;if(this.traps&&x&&x!==7&&!Number(w))throw new Halt('El programa dividió por cero: el chip se detiene (IntegerDivideByZero)');S[n]=compute(signOf[o-14],S[n],w,x);break;}
     case 24/*NEG*/:{const n=S.length-1;S[n]=wrap(-S[n],x);break;}case 25/*NOT*/:{const n=S.length-1;S[n]=wrap(~S[n],x);break;}case 26/*LNOT*/:{const n=S.length-1;S[n]=S[n]?0:1;break;}
     case 27/*EQ*/:{const w=S.pop(),n=S.length-1;S[n]=S[n]===w?1:0;break;}case 28/*NE*/:{const w=S.pop(),n=S.length-1;S[n]=S[n]!==w?1:0;break;}
     case 29/*LT*/:{const w=S.pop(),n=S.length-1;S[n]=S[n]<w?1:0;break;}case 30/*LE*/:{const w=S.pop(),n=S.length-1;S[n]=S[n]<=w?1:0;break;}case 31/*GT*/:{const w=S.pop(),n=S.length-1;S[n]=S[n]>w?1:0;break;}case 32/*GE*/:{const w=S.pop(),n=S.length-1;S[n]=S[n]>=w?1:0;break;}
     case 33/*CAST*/:{const n=S.length-1;S[n]=convert(S[n],x,y);break;}
     case 34/*JMP*/:{
      // A program that goes round without doing anything, or waits here for an interrupt, does not have to be followed.
      if(x===pc-1&&most>cycle){cycle=Math.max(cycle,most);}pc=x;break;}
     case 35/*JZ*/:if(!S.pop())pc=x;break;case 36/*JNZ*/:if(S.pop())pc=x;break;
     case 37/*SWITCH*/:pc=pool[x].get(S.pop())??y;break;
     case 38/*CALL*/:case 39/*CALLI*/:{
      const i=o===38?x:this.functionOf(S.pop()),f=functions[i];let extra=null;if(f.more&&y>f.params)extra=S.splice(S.length-(y-f.params));
      v.R.push({pc,fp,sp:v.sp,n:S.length-Math.min(y,f.params),extra,kind:null,returns:f.returns});v.fp=fp=v.sp-=f.frame+this.linkage;pc=f.entry;if(v.sp<v.floor||v.R.length>2000)throw new Halt(this.overflow(s,v));break;}
     case 40/*RET*/:{
      const f=v.R.pop();if(!f){out();v.done=true;s.again=true;return;}
      pc=f.pc;fp=f.fp;v.sp=f.sp;if(f.kind){out();if(f.returns)S.pop();v.wait=f.left?s.cycle+f.left:0;this.returned(s,v,f.kind);s.again=true;return;}break;}
     case 41/*NATIVE*/:{
      const n=y&63,args=n?S.splice(S.length-n):[];out();const run=this.natives[x],before=s.v,w=run(this,s,...args);cycle=s.cycle;if(y&64)S.push(w??0);
      if(s.v!==before||s.again||v.wait>cycle||s.stop){s.again=true;return;}most=limit();break;}
     case 42/*COPY*/:{const from=S.pop(),to=S.pop();cycle+=x*this.perByte;const part=this.bytes(s,from,x);if(to-this.base>=this.low&&to-this.base+x<=this.size)s.m.set(part,to-this.base);else this.put(s,to,part);if(y)S.push(to);break;}
     case 43/*ZERO*/:{const to=S.pop()-this.base;cycle+=x*this.perByte;s.m.fill(0,to,to+x);break;}
     case 44/*INC*/:{const at=S.pop(),k=y&15,c=KIND_CLASS[k],outside=at-this.base<this.low||at-this.base>=this.size;if(outside)out();const old=this.read(s,k,at),now=wrap(typeof old==='bigint'?old+BigInt(x):old+x,c);this.write(s,k,at,now);if(outside){cycle=s.cycle;most=limit();}if(y&16)S.push(y&32?old:now);break;}
     case 45/*LDBF*/:{const f=pool[x],at=S.pop();if(at-this.base<this.low||at-this.base>=this.size)s.cycle=cycle;S.push(this.field(this.read(s,f.kind&14,at),f));break;}
     case 46/*STBF*/:{const f=pool[x],w=S.pop(),at=S.pop(),big=f.kind>=6,mask=(1n<<BigInt(f.width))-1n,old=BigInt(this.read(s,f.kind&14,at)),now=old&~(mask<<BigInt(f.bit))|(BigInt(w)&mask)<<BigInt(f.bit);out();this.write(s,f.kind&14,at,big?now:Number(now));cycle=s.cycle;most=limit();if(y)S.push(this.field(big?now:Number(now),f));break;}
     case 47/*SBI*/:case 48/*CBI*/:out();this.oneBit(s,x,y,o===47);cycle=s.cycle;most=limit();break;
     case 49/*NOP*/:break;
     case 50/*VA*/:S.push(v.R.length*64);break;
     case 51/*ARG*/:{const at=S.pop(),h=this.read(s,this.base?4:2,at),f=v.R[(h>>6)-1],w=f?.extra?.[h&63];if(w===undefined)throw new Halt('va_arg pide más argumentos de los que se pasaron');this.write(s,this.base?4:2,at,h+1);S.push(convert(w,typeof w==='bigint'?CLASS.i64:Number.isInteger(w)?CLASS.i32:CLASS.f64,x));break;}
     default:throw new Halt('El programa se salió de su código');
    }
   }while(cycle<most&&!s.stop);
  }catch(e){if(!(e instanceof Halt))throw e;s.error=e.message;s.failed=this.lineOf(pc-1);s.stop=true;}
  out();
 }
 field(v,{bit,width,signed}){if(typeof v==='bigint')return signed?BigInt.asIntN(width,v>>BigInt(bit)):BigInt.asUintN(width,v>>BigInt(bit));const w=width===32?v:Math.floor(v/2**bit)%2**width;return signed?width===32?w|0:w<<32-width>>32-width:w;}
 overflow(){return 'La pila se quedó sin memoria: hay demasiadas llamadas una dentro de otra, o variables locales muy grandes';}
 returned(){}
}
