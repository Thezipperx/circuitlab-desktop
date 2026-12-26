// A program in C on an AVR: the compiler of dist/c with the sizes of this chip, and a machine whose registers are those of the
// units of the chip, the same that run machine code. What each instruction takes is an estimate of what avr-gcc makes of it.
import {CMachine,Halt,OP} from '../c/machine.mjs';
import {Compiler} from '../c/compiler.mjs';
import {Preprocessor,fail} from '../c/tokens.mjs';
import {CLASS} from '../c/types.mjs';
import {Units} from './units.mjs';
import {chipOf} from './chips.mjs';
import {kitOf} from './libc.mjs';

const FLASH=0x4000; // where the machine keeps what is in the memory of the program: beyond any RAM of these chips
const KIND=[1,1,2,2,4,4,8,8,4,8],BYTES={1:2,2:2,3:4,4:4,5:8,6:8,7:4,8:1,9:1,10:1,0:4};
const ENTRY=22,EXIT=20; // what an interrupt takes to save the registers, and to give them back

// A shift by a constant: whole bytes are only moved, and the rest goes bit by bit, in a loop when there is much to move.
const shifted=(n,by)=>n>2?by%8===0?n:by<=2?n*by:(n>4?12:7)*by:(by>>3?n/2:0)+(by&7)*Math.max(1,n-(by>>3));
/** Cycles of an instruction of the machine, about: small variables live in registers, and the rest in memory. What was measured
 * against avr-gcc -Os is in tests/avr-c.test.mjs. */
function cost(op,a,b,more){
 const n=KIND[b&15]||1,w=more?.narrow?1:BYTES[a],real=a===CLASS.f32,by=more?.by??null;
 switch(op){
  case OP.PUSH:case OP.PUSHK:case OP.POP:case OP.DUP:case OP.SWAP:case OP.TURN:return 0;case OP.LEA:return .5;case OP.PLUS:return .5;
  case OP.LDL:return more?.volatile?2.5*n:0;case OP.STL:return more?.volatile?2*n:n/4;
  case OP.LDA:return (a>>>0)<0x60?n:2*n;case OP.STA:return (a>>>0)<0x60?n:2*n;case OP.LD:return 2*n;case OP.ST:return 2*n;
  case OP.ADD:case OP.SUB:return real?110:by!==null&&Math.abs(by)<64?w/2+.5:w;case OP.AND:case OP.OR:case OP.XOR:return by!==null?Math.max(1,w/2):w;
  case OP.MUL:if(real)return 150;if(by!==null&&by>0&&Number.isInteger(Math.log2(by)))return shifted(w,Math.min(31,Math.log2(by)))/2+.5;return w===1?2:w===2?by!==null?5:8:w===4?38:220;
  case OP.DIV:case OP.MOD:if(real)return 480;if(by!==null&&by>0&&Number.isInteger(Math.log2(by))&&(a===CLASS.u16||a===CLASS.u32))return shifted(w,Math.log2(by));return w<=2?215:w===4?620:3000;
  case OP.SHL:case OP.SHR:return by===null?3:shifted(w,Math.max(0,Math.min(31,by)));case OP.NEG:case OP.NOT:return w;case OP.LNOT:return 1;
  case OP.EQ:case OP.NE:case OP.LT:case OP.LE:case OP.GT:case OP.GE:return real?55:more?.small?1:by===0?w/2:w;
  case OP.CAST:return real||b===CLASS.f32?a===b||a===0?0:90:0;
  case OP.JMP:return 1;case OP.JZ:case OP.JNZ:return 1;case OP.SWITCH:return 7;case OP.CALL:return 6;case OP.CALLI:return 9;case OP.RET:return 5;case OP.NATIVE:return 6;
  case OP.INC:return more?.local&&!more.volatile?Math.min(n,2)/2+.5:6*n;case OP.LDBF:return 6;case OP.STBF:return 10;case OP.SBI:case OP.CBI:return 2;case OP.COPY:case OP.ZERO:return 4;case OP.VA:return 2;case OP.ARG:return 8;
 }
 return 1;
}
const perBit=c=>({1:4,2:4,3:7,4:7,5:12,6:12}[c]||4);

export class AvrCMachine extends CMachine{
 constructor(chip,program,natives,vectors){
  super(program,natives,{base:0,size:chip.ram+1,low:chip.ram>0x8ff?0x200:chip.small?0x60:0x100});
  Object.assign(this,{chip,vectors,edge:chip.ram>0x8ff?0x200:0x100,linkage:chip.wide?3:2,perByte:6,wordBits:16,heapStep:2,pace:1,floatPace:1,doubleKind:8,intKind:3,pointerKind:2,charSigned:true,functionsAt:{at:chip.small?0x20:0x100,step:1}});
  this.reads=new Array(this.edge);this.writes=new Array(this.edge);this.units=new Units(chip);this.units.install(this);this.main=this.index('main');
 }
 start(more={}){const s={m:new Uint8Array(this.size),pc:0,cycle:0,sreg:0,asleep:false,check:0,next:Infinity,stop:false,error:null};this.units.start(s,{...more,eeprom:{...this.first,...more.eeprom}});this.restart(s);s.cycle=60;return s;}
 // What the start of every program does: the first values of the variables, the stack, and main().
 restart(s){s.over=false;s.m.set(this.image.subarray(this.low),this.low);s.heap=null;s.token=0;s.prints=null;s.v=this.thread(this.main,this.size-1);s.v.floor=this.dataEnd;s.again=true;}
 copy(s){const c={...s,m:s.m.slice(),v:this.copyThread(s.v)};this.units.copy(c);return c;}
 run(s,until){
  s.stop=false;const {units}=this;
  while(s.cycle<until&&!s.stop){
   if(s.cycle>=s.next){units.serve(s);if(s.stop)break;}
   if(s.check&&--s.check===0&&s.sreg&128||s.asleep){
    const n=s.sreg&128?units.pending(s):0;if(n){this.attend(s,n);continue;}
    if(s.asleep){s.cycle=Math.min(until,Math.max(s.cycle+1,Math.ceil(s.next)));continue;}
   }
   const {v}=s;if(v.wait>s.cycle){s.cycle=Math.min(until,v.wait,Math.max(s.cycle+1,s.next));continue;}
   if(v.done){this.ended(s);continue;}s.again=false;this.play(s,until);
  }
  return s;
 }
 attend(s,vector){
  const i=this.vectors[vector];this.units.taken(s,vector);
  if(i===undefined){const name=this.chip.vectors[vector];s.error=`Llegó la interrupción ${name} y el programa no tiene ISR(${name}_vect): el chip se reiniciaría sin fin`;s.failed=this.lineOf(s.v.pc);s.stop=true;return;}
  s.sreg&=~128;s.asleep=false;this.interrupt(s,s.v,i,[],'isr',ENTRY);
 }
 returned(s){s.sreg|=128;s.check=2;s.cycle+=EXIT;}
 /** After main() or exit() nothing else is done, not even the interrupts. */
 ended(s){s.over=true;s.sreg&=~128;s.asleep=true;s.deep=0;s.again=true;}
 busy(s,n){if(n<=8){s.cycle+=n;return;}s.v.wait=Math.max(s.v.wait,s.cycle)+n;}
 note(s,text){this.units.note(s,text);}
 heapFrom(){return this.dataEnd+(this.dataEnd&1);}
 heapEnd(s){return s.v.sp-32;}
 noFloats(s){this.note(s,'printf con %f: en avr-gcc hace falta agregar -lprintf_flt, o escribe «?» en lugar del número.');return false;}
 // ---- Out of the plain memory: the registers, a byte at a time ----
 load(s,at){if(at===0x5f)return s.sreg;if(at===0x5d)return s.v.sp&255;if(at===0x5e)return s.v.sp>>8;const f=this.reads[at];return f?f(s,at):at<this.size?s.m[at]:0;}
 store(s,at,v){if(at===0x5f){if(v&128&&!(s.sreg&128))s.check=2;s.sreg=v;return;}const f=this.writes[at];if(f)f(s,v,at);else if(at<this.size)s.m[at]=v;}
 outside(s,kind,at,v,writes=false){
  const n=KIND[kind];
  if(at<0x20){if(writes)this.note(s,'El programa escribe con un puntero nulo: en el chip eso cambia sus registros internos.');return kind>5&&kind<8?0n:0;}
  if(at>=this.size){if(at>=FLASH)this.note(s,writes?'El programa intenta escribir en la memoria del programa (PROGMEM): el chip no lo hace.':'Un dato de PROGMEM se lee con pgm_read_byte() y sus parientes: leído como los demás, en el chip da cualquier cosa.');else this.note(s,`El programa ${writes?'escribe':'lee'} fuera de la memoria, en 0x${at.toString(16)}.`);return kind>5&&kind<8?0n:0;}
  // Two bytes go in the order that the chip asks for: the low one is read first, and written last.
  if(writes){const bytes=new Uint8Array(8),view=new DataView(bytes.buffer);if(kind===8)view.setFloat32(0,v,true);else view.setBigInt64(0,BigInt.asIntN(64,BigInt(v)),true);for(let i=n-1;i>=0;i--)this.store(s,at+i,bytes[i]);return 0;}
  if(n>2){let w=0n;for(let i=0;i<n;i++)w|=BigInt(this.load(s,at+i))<<BigInt(8*i);if(kind===8){const view=new DataView(new ArrayBuffer(4));view.setUint32(0,Number(w),true);return view.getFloat32(0,true);}return kind===6?w:kind===7?BigInt.asIntN(64,w):kind===5?Number(BigInt.asIntN(32,w)):Number(w);}
  if(n===1){const w=this.load(s,at);return kind===1?w<<24>>24:w;}const low=this.load(s,at),w=low|this.load(s,at+1)<<8;return kind===3?w<<16>>16:w;
 }
 oneBit(s,at,mask,on){if(!this.units.bit(s,at,mask,on))this.store(s,at,on?this.load(s,at)|mask:this.load(s,at)&~mask);}
}

const defines={atmega328p:'__AVR_ATmega328P__',atmega2560:'__AVR_ATmega2560__',atmega32u4:'__AVR_ATmega32U4__',attiny85:'__AVR_ATtiny85__'};
/** Compiles a program in C for the chip of a board. Returns its machine and what is to be told about it. */
export function compileForAvr(source,board,{clock,libraries=[]}={}){
 const own=chipOf(board),chip=clock?{...own,clock}:own,kit=kitOf(chip),mine=new Map(libraries.map(l=>[l.name,l.source])),room=chip.ram-chip.ramStart+1;
 const pre=new Preprocessor({headers:n=>mine.get(n)??kit.headers[n],defines:{__AVR__:1,[defines[chip.id]]:1,__AVR_ARCH__:chip.wide?6:chip.small?25:5,F_CPU:Math.round(chip.clock)+'UL',__GNUC__:12,__GNUC_MINOR__:1,__STDC__:1,__STDC_VERSION__:'201112L',__OPTIMIZE__:1,__SIZEOF_INT__:2,__CHAR_BIT__:8}});
 const target={types:{int:2,pointer:2,double:4,charSigned:true,aligned:false},memory:{data:chip.ramStart,flash:FLASH,eeprom:0,kept:chip.ramStart},natives:kit.natives,functions:{at:chip.small?0x20:0x100,step:1},cost,perBit,lastFirst:true,oneBit:at=>at>=0x20&&at<0x40,
  hint:name=>{const file=kit.where.get(name);return file?`: falta #include <${file}>`:Object.hasOwn(chip.registers,name)?': falta #include <avr/io.h>':'';},assembler};
 target.memory.kept=chip.ramStart;const compiler=new Compiler(pre.run(source),target);delete compiler.memory.kept;compiler.memory.kept=compiler.memory.data;compiler.read();
 // The library in C brings what is used of it, and that may ask for more.
 for(let more=true;more;){more=false;for(const f of compiler.missing()){const text=kit.sources[f.name];if(!text)continue;more=true;compiler.read(pre.run(text,'avr-libc').map(t=>({...t,header:'avr-libc',line:f.used?.line??1})));}}
 for(const [name,s]of compiler.scopes[0])if(s.kind==='var'&&s.pending&&kit.sources[name]){compiler.read(pre.run(kit.sources[name],'avr-libc').map(t=>({...t,header:'avr-libc'})));}
 const vectors=[];for(const f of compiler.functions){const m=/^__vector_(\d+)$/.exec(f.name);if(m&&f.entry>=0)vectors[+m[1]]=f.index;else if(/_vect$/.test(f.name))fail(`El ${chip.name} no tiene la interrupción ${f.name}`,f.at);}
 if(!compiler.functions.some(f=>f.name==='main'&&f.entry>=0))fail(compiler.functions.some(f=>f.name==='setup')?'En C el programa empieza en main(): setup() y loop() son de Arduino. Elegí Arduino como lenguaje, o escribí int main(void)':'Falta la función main(): ahí empieza el programa',1);
 const program=compiler.finish(),used=program.memory.data.at-chip.ramStart;if(used>room)fail(`Las variables ocupan ${used} bytes y el ${chip.name} tiene ${room}`,1);
 return {chip,machine:new AvrCMachine(chip,program,kit.natives,vectors),program,used,room};
}
// The instructions that are written in the middle of C to let time go by, or to turn the interrupts on and off.
function assembler(compiler,line,at){
 const plain={nop:'__builtin_avr_nop',sei:'__builtin_avr_sei',cli:'__builtin_avr_cli',sleep:'__builtin_avr_sleep',wdr:'__builtin_avr_wdr'},n=/^rjmp \.(?:\+0)?$/.test(line)?2:0;
 if(n)return {op:'code',type:compiler.types.void,at,emit:c=>{c.op.push(OP.NOP);c.a.push(0);c.b.push(0);c.cost.push(n);c.lines.push(at.line);}};
 const name=plain[line];if(!name)return null;return {op:'code',type:compiler.types.void,at,emit:c=>{let i=c.natives.indexOf(name);if(i<0)i=c.natives.push(name)-1;c.emit(OP.NATIVE,i,0);c.cost[c.cost.length-1]=0;}};
}
export {Halt};
