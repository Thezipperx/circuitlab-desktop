// C, third part: the machine that runs the compiled program. It has a real memory, where every variable has its address, and
// two stacks: that of the values being worked out and that of the calls. What it remembers can be copied, so that a step of
// the circuit may be taken again. Each instruction takes the time that the chip would need, about.
import {compute,convert,wrap,CLASS} from './types.mjs';

const names='HALT PUSH PUSHK LEA PLUS LD LDL LDA ST STL STA DUP POP SWAP ADD SUB MUL DIV MOD AND OR XOR SHL SHR NEG NOT LNOT EQ NE LT LE GT GE CAST JMP JZ JNZ SWITCH CALL CALLI RET NATIVE COPY ZERO INC LDBF STBF SBI CBI NOP VA ARG TURN'.split(' ');
export const OP=Object.fromEntries(names.map((n,i)=>[n,i])),opNames=names;
/** How a type is kept in memory: from 0 on, u8 i8 u16 i16 u32 i32 u64 i64 f32 f64. */
export const kindOf=t=>t.k==='p'||t.k==='fn'?t.size===2?2:4:t.k==='f'?t.size===4?8:9:(t.size===1?0:t.size===2?2:t.size===4?4:6)+(t.u?0:1);
const SIZES=[1,1,2,2,4,4,8,8,4,8],KIND_CLASS=[9,8,2,1,4,3,6,5,7,0],raw=new Uint8Array(8),F32=new Float32Array(raw.buffer),F64=new Float64Array(raw.buffer),I64=new BigInt64Array(raw.buffer),U64=new BigUint64Array(raw.buffer);
const signOf=['+','-','*','/','%','&','|','^','<<','>>'];
// Some sequences come up again and again in the chips of 32 bits: the counters of the loops and the places of the arrays. They
// are done in one go, and take the time of all their instructions. Each instruction stays where it was, for whoever jumps there.
const HERE=64,THERE=70,WITH=76,WITHOUT=82,STEP=88,AT=89,EACH=90,SUM=91,LESS=92,MORE=93,FILL=94,FROM=95,EVERY=96;
function fused({op,a,b,cost}){
 const o=op.slice(),c=cost.slice(),n=op.length,L=6,P=1,is=(i,...list)=>i+list.length<=n&&list.every((v,k)=>op[i+k]===v),word=i=>b[i]===5&&!(a[i]&3),take=(i,k,code)=>{o[i]=code;let sum=0;for(let j=0;j<k;j++)sum+=cost[i+j];c[i]=sum;};
 for(let i=0;i<n;i++){
  const local=op[i]===L&&word(i),cmp=i+3<n&&op[i+2]>=27&&op[i+2]<=32&&a[i+2]===3&&(op[i+3]===35||op[i+3]===36),way=cmp?op[i+2]-27+(op[i+3]===36?6:0):0;
  if(local&&op[i+1]===P&&cmp)take(i,4,HERE+way);else if(local&&op[i+1]===L&&word(i+1)&&cmp)take(i,4,WITH+way);
  else if(is(i,3,44)&&!(a[i]&3)&&(b[i+1]&31)===5)take(i,2,STEP);
  else if(is(i,P,L,33,14)&&word(i+1)&&a[i+2]===3&&b[i+2]===4&&a[i+3]===4)take(i,4,AT);else if(is(i,P,L,P,16,33,14)&&word(i+1)&&a[i+3]===3&&a[i+4]===3&&b[i+4]===4&&a[i+5]===4)take(i,6,EACH);
  else if(is(i,L,L,33,14)&&b[i]===4&&!(a[i]&3)&&word(i+1)&&a[i+2]===3&&b[i+2]===4&&a[i+3]===4)take(i,4,FROM);else if(is(i,L,L,P,16,33,14)&&b[i]===4&&!(a[i]&3)&&word(i+1)&&a[i+3]===3&&a[i+4]===3&&b[i+4]===4&&a[i+5]===4)take(i,6,EVERY);
  else if(local&&is(i+1,L)&&word(i+1)&&(op[i+2]===14||op[i+2]===15)&&a[i+2]===3&&op[i+3]===9&&word(i+3))take(i,4,op[i+2]===14?SUM:LESS);
  else if(local&&is(i+1,P,14,9)&&a[i+2]===3&&word(i+3))take(i,4,MORE);else if(is(i,P,8)&&(b[i+1]===0||b[i+1]===5))take(i,2,FILL);
 }
 return {op:o,cost:c};
}
/** What stops a program: it says it to whoever wrote it. */
export class Halt extends Error{}
/** What a native answers when it has to be called again: the thread waits meanwhile. */
export const RETRY=Symbol('otra vez');

export class CMachine{
 /** `memory`: {base, size, low}: from `base + low` on it is plain memory, and what is outside belongs to `device`. */
 constructor(program,natives,{base,size,low=0}){
  Object.assign(this,{program,base,size,low});this.natives=program.natives.map(n=>natives.get(n));this.handlers=new Map();
  this.image=new Uint8Array(size);this.flash=new Uint8Array(0);this.flashAt=program.memory.flash?.from??Infinity;if(program.memory.flash)this.flash=new Uint8Array(program.memory.flash.at-program.memory.flash.from);
  this.first={};for(const w of program.writes){const bytes=w.bytes||[...this.image.subarray(w.from-base,w.from-base+w.size)];if(w.where==='lasting'||w.where==='kept'&&w.at-base>=size)continue;if(w.where==='data'||w.where==='kept'){if(w.at-base+bytes.length>size)throw Error('Los datos del programa no entran en la memoria');this.image.set(bytes,w.at-base);}else if(w.where==='flash')this.flash.set(bytes,w.at-this.flashAt);else bytes.forEach((v,i)=>{this.first[w.at+i]=v;});}
  this.dataEnd=program.memory.data.at;this.code=program.types32?fused(program):program;
 }
 /** The memory by words of four bytes, for the chips that keep them in order. */
 wordsOf(s){return s.words?.buffer===s.m.buffer?s.words:s.words=new Int32Array(s.m.buffer,0,s.m.length>>2);}
 index(name){return this.program.functions.findIndex(f=>f.name===name&&f.entry>=0);}
 /** A thread: its two stacks and where it goes. */
 thread(entry,top,args=[]){const v={pc:0,fp:top,sp:top,low:top,S:[...args],R:[],wait:0,top,name:''};this.enter(v,entry,null);return v;}
 enter(v,index,extra){const f=this.program.functions[index];if(!f||f.entry<0)throw new Halt('El programa salta a una función que no existe');v.fp=v.sp-=f.frame+this.linkage;v.pc=f.entry;}
 copyThread(v){return {...v,S:v.S.slice(),R:v.R.slice()};}
 // ---- Memory ----
 read(s,kind,at){
  const i=at-this.base,{m}=s;if(i<this.low||i+SIZES[kind]>m.length)return this.outside(s,kind,at);
  switch(kind){
   case 0:return m[i];case 1:return m[i]<<24>>24;case 2:return m[i]|m[i+1]<<8;case 3:return (m[i]|m[i+1]<<8)<<16>>16;case 4:return (m[i]|m[i+1]<<8|m[i+2]<<16|m[i+3]<<24)>>>0;case 5:return m[i]|m[i+1]<<8|m[i+2]<<16|m[i+3]<<24;
   case 8:for(let k=0;k<4;k++)raw[k]=m[i+k];return F32[0];
  }
  for(let k=0;k<8;k++)raw[k]=m[i+k];return kind===6?U64[0]:kind===7?I64[0]:F64[0];
 }
 write(s,kind,at,v){
  const i=at-this.base,{m}=s;if(i<this.low||i+SIZES[kind]>m.length){this.outside(s,kind,at,v,true);return;}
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
  const {a,b,pool,functions}=this.program,{op,cost}=this.code,{base,low}=this,v=s.v,{S}=v;let {pc,fp}=v,cycle=s.cycle,{m}=s,words=this.wordsOf(s);const limit=()=>s.check?cycle+1:Math.min(until,s.next);let most=limit();
  const out=()=>{v.pc=pc;v.fp=fp;s.cycle=cycle;};
  try{
   do{
    const x=a[pc],y=b[pc],o=op[pc];cycle+=cost[pc++];
    switch(o){
     case 1/*PUSH*/:S.push(x);break;case 2/*PUSHK*/:S.push(pool[x]);break;case 3/*LEA*/:S.push(fp+x);break;case 4/*PLUS*/:{const n=S.length-1;S[n]=y===4?S[n]+x>>>0:wrap(S[n]+x,y);break;}
     case 5/*LD*/:{const n=S.length-1,at=S[n],i=at-base;if(i>=low&&i+3<m.length){if(y===0){S[n]=m[i];break;}if(y===5&&!(i&3)){S[n]=words[i>>2];break;}}else s.cycle=cycle;S[n]=this.read(s,y,at);break;}
     case 6/*LDL*/:{const i=fp+x-base;S.push(y===5&&!(i&3)?words[i>>2]:y===4&&!(i&3)?words[i>>2]>>>0:this.read(s,y,fp+x));break;}
     case 7/*LDA*/:s.cycle=cycle;S.push(this.read(s,y,x>>>0));break;
     case 8/*ST*/:{const w=S.pop(),at=S.pop();if(at-this.base<this.low||at-this.base>=s.m.length){out();this.write(s,y&15,at,w);cycle=s.cycle;most=limit();}else this.write(s,y&15,at,w);if(y&16)S.push(w);break;}
     case 9/*STL*/:{const w=S[S.length-1],i=fp+x-base;if((y===5||y===4)&&!(i&3)){words[i>>2]=w;S.pop();break;}this.write(s,y&15,fp+x,w);if(!(y&16))S.pop();break;}
     case 10/*STA*/:{const w=S[S.length-1],at=x>>>0;if(at-this.base<this.low||at-this.base>=s.m.length){out();this.write(s,y&15,at,w);cycle=s.cycle;most=limit();}else this.write(s,y&15,at,w);if(!(y&16))S.pop();break;}
     case 11/*DUP*/:S.push(S[S.length-1]);break;case 12/*POP*/:S.pop();break;case 13/*SWAP*/:{const n=S.length,w=S[n-1];S[n-1]=S[n-2];S[n-2]=w;break;}
     case 14/*ADD*/:{const w=S.pop(),n=S.length-1;S[n]=x===3?S[n]+w|0:x===2?S[n]+w&65535:x===1?S[n]+w<<16>>16:wrap(S[n]+w,x);break;}
     case 15/*SUB*/:{const w=S.pop(),n=S.length-1;S[n]=x===3?S[n]-w|0:x===2?S[n]-w&65535:x===1?S[n]-w<<16>>16:wrap(S[n]-w,x);break;}
     case 16/*MUL*/:case 19/*AND*/:case 20/*OR*/:case 21/*XOR*/:{const w=S.pop(),n=S.length-1;S[n]=compute(signOf[o-14],S[n],w,x);break;}
     // A shift by a number that is not known before goes bit by bit in the small chips.
     case 22/*SHL*/:case 23/*SHR*/:{const w=S.pop(),n=S.length-1;if(y)cycle+=y*Math.min(64,Math.abs(Number(w)));S[n]=compute(signOf[o-14],S[n],w,x);break;}
     case 17/*DIV*/:case 18/*MOD*/:{const w=S.pop(),n=S.length-1;if(this.traps&&x&&x!==7&&!Number(w))throw new Halt('El programa dividió por cero: el chip se detiene (IntegerDivideByZero)');S[n]=compute(signOf[o-14],S[n],w,x);break;}
     case 24/*NEG*/:{const n=S.length-1;S[n]=wrap(-S[n],x);break;}case 25/*NOT*/:{const n=S.length-1;S[n]=wrap(~S[n],x);break;}case 26/*LNOT*/:{const n=S.length-1,w=S[n];S[n]=w||w!==w?0:1;break;}
     case 27/*EQ*/:{const w=S.pop(),n=S.length-1;S[n]=S[n]===w?1:0;break;}case 28/*NE*/:{const w=S.pop(),n=S.length-1;S[n]=S[n]!==w?1:0;break;}
     case 29/*LT*/:{const w=S.pop(),n=S.length-1;S[n]=S[n]<w?1:0;break;}case 30/*LE*/:{const w=S.pop(),n=S.length-1;S[n]=S[n]<=w?1:0;break;}case 31/*GT*/:{const w=S.pop(),n=S.length-1;S[n]=S[n]>w?1:0;break;}case 32/*GE*/:{const w=S.pop(),n=S.length-1;S[n]=S[n]>=w?1:0;break;}
     case 33/*CAST*/:{const n=S.length-1;S[n]=x===3&&y===4?S[n]>>>0:x===4&&y===3?S[n]|0:convert(S[n],x,y);break;}
     case 34/*JMP*/:{
      // A program that goes round without doing anything, or waits here for an interrupt, does not have to be followed.
      if(x===pc-1&&most>cycle){cycle=Math.max(cycle,most);}pc=x;break;}
     case 35/*JZ*/:{const w=S.pop();if(!w&&w===w)pc=x;break;}case 36/*JNZ*/:{const w=S.pop();if(w||w!==w)pc=x;break;}
     case 37/*SWITCH*/:{const w=S.pop(),{one,spans}=pool[x];pc=one.get(w)??spans.find(q=>w>=q[0]&&w<=q[1])?.[2]??y;break;}
     case 38/*CALL*/:case 39/*CALLI*/:{
      const i=o===38?x:this.functionOf(S.pop()),f=functions[i];let extra=null;if(f.more&&y>f.params)extra=S.splice(S.length-(y-f.params));
      v.R.push({pc,fp,sp:v.sp,n:S.length-Math.min(y,f.params),extra,kind:null,returns:f.returns});v.fp=fp=v.sp-=f.frame+this.linkage;pc=f.entry;if(v.sp<v.low)v.low=v.sp;if(v.sp<v.floor||v.R.length>2000)throw new Halt(this.overflow(s,v));break;}
     case 40/*RET*/:{
      const f=v.R.pop();if(!f){out();v.done=true;s.again=true;return;}
      pc=f.pc;fp=f.fp;v.sp=f.sp;if(f.kind){out();const w=f.returns?S.pop():0;v.wait=f.left?s.cycle+f.left:0;this.returned(s,v,f.kind,w);s.again=true;return;}break;}
     case 41/*NATIVE*/:{
      // When a pointer led here, the arguments that the function does not name are with the call.
      let n=y&63;if(y&128){const f=v.R[v.R.length-1];if(f.extra){S.push(...f.extra);v.R[v.R.length-1]={...f,extra:null,count:f.extra.length};}n+=v.R[v.R.length-1].count||0;}
      const run=this.natives[x],before=s.v;out();let w;
      if(n<3){const q=n>1?S.pop():0,p=n?S.pop():0;w=n>1?run(this,s,p,q):n?run(this,s,p):run(this,s);if(w===RETRY){if(n)S.push(p);if(n>1)S.push(q);v.pc=pc-1;s.again=true;return;}}
      else{const args=S.splice(S.length-n);w=run(this,s,...args);if(w===RETRY){S.push(...args);v.pc=pc-1;s.again=true;return;}}
      if(s.m!==m){({m}=s);words=this.wordsOf(s);}cycle=s.cycle;if(y&64)S.push(w??0);
      if(s.v!==before||s.again||v.wait>cycle||s.stop){s.again=true;return;}most=limit();break;}
     case 42/*COPY*/:{const from=S.pop(),to=S.pop();cycle+=x*this.perByte;const part=this.bytes(s,from,x);if(to-this.base>=this.low&&to-this.base+x<=s.m.length)s.m.set(part,to-this.base);else this.put(s,to,part);if(y)S.push(to);break;}
     case 43/*ZERO*/:{const to=S.pop()-this.base;cycle+=x*this.perByte;s.m.fill(0,to,to+x);break;}
     case 44/*INC*/:{const at=S.pop(),k=y&15,c=y&64?CLASS.bool:KIND_CLASS[k],outside=at-this.base<this.low||at-this.base>=s.m.length;if(outside)out();const old=this.read(s,k,at),now=wrap(typeof old==='bigint'?old+BigInt(x):old+x,c);this.write(s,k,at,now);if(outside){cycle=s.cycle;most=limit();}if(y&16)S.push(y&32?old:now);break;}
     case 45/*LDBF*/:{const f=pool[x],at=S.pop();if(at-this.base<this.low||at-this.base>=s.m.length)s.cycle=cycle;S.push(this.field(this.read(s,f.kind&14,at),f));break;}
     case 46/*STBF*/:{const f=pool[x],w=S.pop(),at=S.pop(),big=f.kind>=6,mask=(1n<<BigInt(f.width))-1n,old=BigInt(this.read(s,f.kind&14,at)),now=old&~(mask<<BigInt(f.bit))|(BigInt(w)&mask)<<BigInt(f.bit);out();this.write(s,f.kind&14,at,big?now:Number(now));cycle=s.cycle;most=limit();if(y){const w=y&32?old:now;S.push(this.field(big?w:Number(w),f));}break;}
     case 47/*SBI*/:case 48/*CBI*/:out();this.oneBit(s,x,y,o===47);cycle=s.cycle;most=limit();break;
     case 49/*NOP*/:break;
     case 50/*VA*/:S.push(v.R.length*64);break;
     case 51/*ARG*/:{const at=S.pop(),h=this.read(s,this.base?4:2,at),f=v.R[(h>>6)-1],w=f?.extra?.[h&63];if(w===undefined)throw new Halt('va_arg pide más argumentos de los que se pasaron');this.write(s,this.base?4:2,at,h+1);S.push(convert(w,typeof w==='bigint'?CLASS.i64:Number.isInteger(w)?CLASS.i32:CLASS.f64,x));break;}
     case 52/*TURN*/:{const n=S.length;for(let i=n-x,k=n-1;i<k;i++,k--){const w=S[i];S[i]=S[k];S[k]=w;}break;}
     // The sequences of above. What they need is in the instructions that come after.
     case 64:pc=words[fp+x-base>>2]===a[pc]?pc+3:a[pc+2];break;case 65:pc=words[fp+x-base>>2]!==a[pc]?pc+3:a[pc+2];break;case 66:pc=words[fp+x-base>>2]<a[pc]?pc+3:a[pc+2];break;case 67:pc=words[fp+x-base>>2]<=a[pc]?pc+3:a[pc+2];break;case 68:pc=words[fp+x-base>>2]>a[pc]?pc+3:a[pc+2];break;case 69:pc=words[fp+x-base>>2]>=a[pc]?pc+3:a[pc+2];break;
     case 70:pc=words[fp+x-base>>2]===a[pc]?a[pc+2]:pc+3;break;case 71:pc=words[fp+x-base>>2]!==a[pc]?a[pc+2]:pc+3;break;case 72:pc=words[fp+x-base>>2]<a[pc]?a[pc+2]:pc+3;break;case 73:pc=words[fp+x-base>>2]<=a[pc]?a[pc+2]:pc+3;break;case 74:pc=words[fp+x-base>>2]>a[pc]?a[pc+2]:pc+3;break;case 75:pc=words[fp+x-base>>2]>=a[pc]?a[pc+2]:pc+3;break;
     case 76:pc=words[fp+x-base>>2]===words[fp+a[pc]-base>>2]?pc+3:a[pc+2];break;case 77:pc=words[fp+x-base>>2]!==words[fp+a[pc]-base>>2]?pc+3:a[pc+2];break;case 78:pc=words[fp+x-base>>2]<words[fp+a[pc]-base>>2]?pc+3:a[pc+2];break;case 79:pc=words[fp+x-base>>2]<=words[fp+a[pc]-base>>2]?pc+3:a[pc+2];break;case 80:pc=words[fp+x-base>>2]>words[fp+a[pc]-base>>2]?pc+3:a[pc+2];break;case 81:pc=words[fp+x-base>>2]>=words[fp+a[pc]-base>>2]?pc+3:a[pc+2];break;
     case 82:pc=words[fp+x-base>>2]===words[fp+a[pc]-base>>2]?a[pc+2]:pc+3;break;case 83:pc=words[fp+x-base>>2]!==words[fp+a[pc]-base>>2]?a[pc+2]:pc+3;break;case 84:pc=words[fp+x-base>>2]<words[fp+a[pc]-base>>2]?a[pc+2]:pc+3;break;case 85:pc=words[fp+x-base>>2]<=words[fp+a[pc]-base>>2]?a[pc+2]:pc+3;break;case 86:pc=words[fp+x-base>>2]>words[fp+a[pc]-base>>2]?a[pc+2]:pc+3;break;case 87:pc=words[fp+x-base>>2]>=words[fp+a[pc]-base>>2]?a[pc+2]:pc+3;break;
     case 88:words[fp+x-base>>2]+=a[pc];pc++;break;case 89:S.push(x+words[fp+a[pc]-base>>2]>>>0);pc+=3;break;case 90:S.push(x+Math.imul(words[fp+a[pc]-base>>2],a[pc+1])>>>0);pc+=5;break;case 95:S.push(words[fp+x-base>>2]+words[fp+a[pc]-base>>2]>>>0);pc+=3;break;case 96:S.push(words[fp+x-base>>2]+Math.imul(words[fp+a[pc]-base>>2],a[pc+1])>>>0);pc+=5;break;
     case 91:words[fp+a[pc+2]-base>>2]=words[fp+x-base>>2]+words[fp+a[pc]-base>>2];pc+=3;break;case 92:words[fp+a[pc+2]-base>>2]=words[fp+x-base>>2]-words[fp+a[pc]-base>>2];pc+=3;break;case 93:words[fp+a[pc+2]-base>>2]=words[fp+x-base>>2]+a[pc];pc+=3;break;
     case 94:{const at=S.pop(),i=at-base,k=b[pc];pc++;if(i>=low&&i+3<m.length){if(k===0){m[i]=x;break;}if(!(i&3)){words[i>>2]=x;break;}this.write(s,k,at,x);break;}out();this.write(s,k,at,x);cycle=s.cycle;most=limit();break;}
     default:throw new Halt('El programa se salió de su código');
    }
   }while(cycle<most&&!s.stop);
  }catch(e){if(!(e instanceof Halt))throw e;s.error=e.message;s.failed=this.lineOf(pc-1);s.stop=true;}
  out();
 }
 field(v,{bit,width,signed,wide}){if(typeof v==='bigint'){const w=signed?BigInt.asIntN(width,v>>BigInt(bit)):BigInt.asUintN(width,v>>BigInt(bit));return wide?w:Number(w);}const w=width===32?v:Math.floor(v/2**bit)%2**width,r=signed?width===32?w|0:w<<32-width>>32-width:w;return wide?BigInt(r):r;}
 overflow(){return 'La pila se quedó sin memoria: hay demasiadas llamadas una dentro de otra, o variables locales muy grandes';}
 returned(){}
}
