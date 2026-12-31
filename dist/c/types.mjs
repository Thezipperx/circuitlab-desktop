// The types of C and their arithmetic. A chip says how long an int, a pointer and a double are, and whether char has a sign.
// Values are numbers, but those of 64 bits, which are BigInt.
const VOID={k:'v',size:1},BOOL={k:'i',size:1,u:true,rank:0,bool:true,name:'bool'};

export class Types{
 constructor({int=4,pointer=4,double=8,charSigned=false,aligned=true}={}){
  const i=(name,size,u,rank)=>({k:'i',size,u,rank,name});this.sizes={int,pointer,double};this.aligned=aligned;this.void=VOID;this.bool=BOOL;
  Object.assign(this,{char:i('char',1,!charSigned,1),schar:i('signed char',1,false,1),uchar:i('unsigned char',1,true,1),short:i('short',2,false,2),ushort:i('unsigned short',2,true,2),int:i('int',int,false,3),uint:i('unsigned int',int,true,3),long:i('long',4,false,4),ulong:i('unsigned long',4,true,4),llong:i('long long',8,false,5),ullong:i('unsigned long long',8,true,5),float:{k:'f',size:4,name:'float'},double:{k:'f',size:double,name:'double'}});
  this.size_t=int===2?this.uint:this.uint;this.ptrdiff=this.int;
 }
 pointer(to){return {k:'p',to,size:this.sizes.pointer};}
 array(of,n){return {k:'a',of,n,size:n===null?null:n*of.size};}
 align(t){if(!this.aligned)return 1;return t.k==='a'?this.align(t.of):t.k==='s'?t.align||1:t.k==='v'?1:Math.min(t.size,8);}
 promote(t){return t.k!=='i'||t.rank>=3?t:t.size<this.sizes.int||!t.u?this.int:this.uint;}
 /** The type with which a bit field of `width` bits takes part in an operation: one that fits in an int is an int, whatever its
  * type says, and a longer one works with its own bits, as in gcc. */
 field(t,width){const own=t.size*8,int=this.sizes.int*8;return t.k!=='i'||width===own?this.promote(t):width<int?this.int:width===int?t.u?this.uint:this.int:{...t,bits:width};}
 /** The type in which two operands meet. */
 common(a,b){
  if(a.k==='f'||b.k==='f')return a.k==='f'&&(b.k!=='f'||a.size>=b.size)?a:b;const x=this.promote(a),y=this.promote(b);if(x.bits||y.bits){const p=x.bits??x.size*8,q=y.bits??y.size*8;return p!==q?p>q?x:y:x.u?x:y;}if(x.u===y.u)return x.rank>=y.rank?x:y;
  const [u,s]=x.u?[x,y]:[y,x];if(u.rank>=s.rank)return u;if(s.size>u.size)return s;return s.rank===5?this.ullong:s.rank===4?this.ulong:this.uint;
 }
}
/** A value of a bit field that is longer than an int, brought to its bits. */
export const trimmed=(v,{bits,u,size})=>{const w=u?BigInt.asUintN(bits,BigInt(v)):BigInt.asIntN(bits,BigInt(v));return size===8?w:Number(w);};
export const isInt=t=>t.k==='i',isNumber=t=>t.k==='i'||t.k==='f',isPointer=t=>t.k==='p',isScalar=t=>t.k==='i'||t.k==='f'||t.k==='p',isWide=t=>t.k==='i'&&t.size===8;
export const same=(a,b)=>a===b||a.k===b.k&&(a.k==='i'?a.size===b.size&&a.u===b.u&&!!a.bool===!!b.bool:a.k==='f'?a.size===b.size:a.k==='p'?same(a.to,b.to):a.k==='a'?same(a.of,b.of)&&(a.n===b.n||a.n===null||b.n===null):a.k==='s'?a.tag===b.tag:a.k==='fn'?same(a.ret,b.ret)&&a.params.length===b.params.length:true);
/** How the machine keeps a value of a type: the same number is in the operand of its instructions. */
export const CLASS={none:0,i16:1,u16:2,i32:3,u32:4,i64:5,u64:6,f32:7,i8:8,u8:9,bool:10,f64:0};
export const classOf=t=>t.k==='p'||t.k==='fn'?t.size===2?CLASS.u16:CLASS.u32:t.k==='f'?t.size===4?CLASS.f32:CLASS.f64:t.bool?CLASS.bool:t.size===1?t.u?CLASS.u8:CLASS.i8:t.size===2?t.u?CLASS.u16:CLASS.i16:t.size===4?t.u?CLASS.u32:CLASS.i32:t.u?CLASS.u64:CLASS.i64;
/** Whether a value counts as true: everything that is not zero, and NaN is not. */
export const holds=v=>v?true:v!==v;
/** Brings a number to what a class can hold. */
export function wrap(v,c){
 switch(c){case 0:return v;case 1:return v<<16>>16;case 2:return v&65535;case 3:return v|0;case 4:return v>>>0;case 5:return BigInt.asIntN(64,v);case 6:return BigInt.asUintN(64,v);case 7:return Math.fround(v);case 8:return v<<24>>24;case 9:return v&255;case 10:return holds(v)?1:0;}
}
const wide=c=>c===5||c===6,real=c=>c===0||c===7;
/** From a value of one class to another one, as a cast of C. */
export function convert(v,from,to){
 if(from===to)return v;if(to===10)return holds(v)?1:0;if(real(to))return wrap(Number(v),to);
 if(wide(to))return wrap(typeof v==='bigint'?v:BigInt(Number.isFinite(v)?Math.trunc(v):0),to);
 if(typeof v==='bigint')v=Number(BigInt.asIntN(32,v));else if(real(from)){if(!Number.isFinite(v))v=0;v=Math.trunc(v);
  // What does not fit is left at the end, as the libraries of these chips do.
  if(to===4||to===2||to===9)v=v<0?v:Math.min(v,4294967295);else v=Math.max(-2147483648,Math.min(2147483647,v));}
 return wrap(v,to);
}
/** The arithmetic of two values that already are of the same class. */
export function compute(op,a,b,c){
 switch(op){
  case '+':return wrap(a+b,c);case '-':return wrap(a-b,c);case '*':return c===3?Math.imul(a,b):c===4?Math.imul(a,b)>>>0:wrap(a*b,c);
  case '/':if(real(c))return wrap(a/b,c);if(wide(c))return b===0n?-1n:wrap(a/b,c);return b===0?wrap(-1,c):wrap(Math.trunc(a/b),c);case '%':if(wide(c))return b===0n?a:wrap(a%b,c);return b===0?a:wrap(a%b,c);
  case '&':return wrap(a&b,c);case '|':return wrap(a|b,c);case '^':return wrap(a^b,c);
  case '<<':{const n=Number(b);if(wide(c))return wrap(a<<BigInt(n&63),c);const bits=c===1||c===2?16:32;return n>=bits||n<0?0:wrap(a<<n,c);}
  case '>>':{const n=Number(b);if(wide(c))return wrap(a>>BigInt(n&63),c);if(c===2||c===4)return n>=32||n<0?0:wrap(a>>>n,c);return wrap(a>>(n>31||n<0?31:n),c);}
  case '==':return +(a===b);case '!=':return +(a!==b);case '<':return +(a<b);case '>':return +(a>b);case '<=':return +(a<=b);case '>=':return +(a>=b);
 }
}
/** How a type is called, for the messages. */
export const nameOf=t=>t.k==='v'?'void':t.k==='p'?t.to.k==='fn'?'puntero a función':nameOf(t.to)+' *':t.k==='a'?`${nameOf(t.of)} [${t.n??''}]`:t.k==='s'?`${t.union?'union':'struct'} ${t.name||''}`.trim():t.k==='fn'?'función':t.name||'?';
