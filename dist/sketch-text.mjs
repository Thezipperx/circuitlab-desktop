// Texts in the sketches: String, the functions of string.h and the formats of printf(). A String and a
// char* are one kind of value here; an array of char reads as the text up to its final zero.
import {fixed,exponent,general} from './values.mjs';

/** A number with decimals. What is not finite is said in words, in capitals by the library of the AVR. */
export const decimals=(x,n,capitals=false)=>{if(Number.isFinite(x))return x.toFixed(n);const word=Number.isNaN(x)?'nan':x<0?'-inf':'inf';return capitals?word.toUpperCase():word;};
/** What print() and String() make of a value. */
export function textOf(v){
 const x=v?.value??v;
 if(typeof x==='string')return x;if(x===null||x===undefined)return '';
 if(v?.type==='char')return String.fromCharCode(x&255);
 if(v?.type==='float'||v?.type==='double')return decimals(x,2);
 return String(x);
}
/** Whether the char of the board that is running has a sign: in an AVR it goes from −128 to 127, and in the chips of 32 bits, from 0
 * to 255. There `char c = Serial.read(); if (c == -1)` is never true. */
let signs=true;
export const useBoard=({avr})=>{signs=!!avr;};
export const letter=code=>signs?code<<24>>24:code&255;
export const untilZero=(list,from=0)=>{let out='';for(let i=from;i<list.length&&list[i]!==0;i++)out+=String.fromCharCode(list[i]&255);return out;};
/** Copies a text into an array of char, with its final zero, without going past `room` places. */
export function putText(list,from,text,room=Infinity,fit=letter){
 const free=Math.min(list.length-from,room);if(free<=0)return;
 const n=Math.min(text.length,free-1);for(let i=0;i<n;i++)list[from+i]=fit(text.charCodeAt(i));list[from+n]=0;
}
export const toInteger=text=>{const m=/^\s*[+-]?\d+/.exec(text);return m?Math.max(-2147483648,Math.min(2147483647,parseInt(m[0],10))):0;};
export const toDecimal=text=>{const m=/^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(text);return m?Number(m[0]):0;};
/** An integer in another base, as String(x, HEX) and itoa() write it. */
export const inBase=(x,base,upper=false)=>{const v=Math.trunc(x),text=(base===10?v:v<0?v+2**32:v).toString(base);return upper?text.toUpperCase():text;};

// ---- Methods of String ----
const at=(text,i)=>i>=0&&i<text.length?text.charCodeAt(i):0;
const plain=v=>typeof v==='string'?v:textOf(v);
/** Those that only read: name → [least, most arguments, type of the result, function]. */
export const textReaders={
 length:[0,0,'unsigned_int',t=>t.length],isEmpty:[0,0,'bool',t=>t.length?0:1],
 charAt:[1,1,'char',(t,a)=>at(t,a[0].value)],c_str:[0,0,'string',t=>t],
 indexOf:[1,2,'int',(t,a)=>t.indexOf(plain(a[0]),a[1]?.value??0)],lastIndexOf:[1,2,'int',(t,a)=>t.lastIndexOf(plain(a[0]),a[1]?.value??Infinity)],
 substring:[1,2,'string',(t,a)=>{let from=Math.max(0,a[0].value),to=Math.max(0,a[1]?.value??t.length);if(from>to)[from,to]=[to,from];return t.slice(from,to);}],
 toInt:[0,0,'long',t=>toInteger(t)],toFloat:[0,0,'float',t=>toDecimal(t)],toDouble:[0,0,'double',t=>toDecimal(t)],
 equals:[1,1,'bool',(t,a)=>+(t===plain(a[0]))],equalsIgnoreCase:[1,1,'bool',(t,a)=>+(t.toLowerCase()===plain(a[0]).toLowerCase())],
 compareTo:[1,1,'int',(t,a)=>{const o=plain(a[0]);return t<o?-1:t>o?1:0;}],
 startsWith:[1,2,'bool',(t,a)=>+t.startsWith(plain(a[0]),a[1]?.value??0)],endsWith:[1,1,'bool',(t,a)=>+t.endsWith(plain(a[0]))],
 toCharArray:[2,3,'void',(t,a,write)=>{write(a[0],t.slice(a[2]?.value??0),a[1].value);return 0;}],getBytes:[2,3,'void',(t,a,write)=>{write(a[0],t.slice(a[2]?.value??0),a[1].value);return 0;}],
};
/** Those that change the text they belong to: the function returns the new text. */
export const textWriters={
 trim:[0,0,t=>t.replace(/^[\s\0]+|[\s\0]+$/g,'')],toUpperCase:[0,0,t=>t.toUpperCase()],toLowerCase:[0,0,t=>t.toLowerCase()],
 concat:[1,1,(t,a)=>t+plain(a[0])],reserve:[1,1,t=>t],clear:[0,0,()=>''],
 replace:[2,2,(t,a)=>{const from=plain(a[0]);return from?t.split(from).join(plain(a[1])):t;}],
 remove:[1,2,(t,a)=>{const i=a[0].value;return i<0||i>=t.length?t:t.slice(0,i)+(a[1]?t.slice(i+Math.max(0,a[1].value)):'');}],
 setCharAt:[2,2,(t,a)=>{const i=a[0].value;return i>=0&&i<t.length?t.slice(0,i)+textOf({value:a[1].value,type:'char'})+t.slice(i+1):t;}],
};

// ---- printf() ----
const FIELD=/%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+)?)?(hh|h|ll|l|z|j|t|L)?([a-zA-Z%])/g;
/** The text of printf(format, …). `notice` hears of what a real board would print differently. */
export function format(text,args,{avr=false,notice=()=>{}}={}){
 let k=0,cut=false;const next=()=>{if(k>=args.length)throw Error('Faltan valores para el formato de printf');return args[k++];};
 const out=text.replace(FIELD,(all,flags,width,precision,size,kind,place)=>{
  if(cut)return '';if(kind==='%')return '%';
  // The library of these boards stops at what it does not know, and nothing else comes out.
  if(avr&&(width==='*'||precision==='*'||size==='ll')){cut=true;notice(`printf de estas placas no admite «${all}», y ahí corta el texto.`);return '\0';}
  const dotted=all.includes('.'),w=width==='*'?next().value:width===undefined?0:Number(width),digits=precision==='*'?next().value:precision===undefined?(dotted?0:null):Number(precision);
  let left=flags.includes('-')||w<0,body,sign='',zero=flags.includes('0')&&!left;
  const v=next(),x=v?.value;
  if(kind==='s'){body=typeof x==='string'?x:textOf(v);if(digits!==null)body=body.slice(0,digits);zero=false;}
  else if(kind==='c'){body=typeof x==='string'?x.slice(0,1):String.fromCharCode(x&255);zero=false;}
  else if('diuxXop'.includes(kind)){
   if(typeof x!=='number')throw Error(`El formato %${kind} necesita un número`);
   // An int is two bytes in these boards: without the l, only the lower half arrives.
   const wide=size==='l'||size==='ll'||!avr,whole=Math.trunc(x),bits=size==='hh'?8:size==='h'||!wide?16:32,signed='di'.includes(kind);
   let n=whole;if(size!=='ll'&&(signed?whole<-(2**(bits-1))||whole>=2**(bits-1):whole<0||whole>=2**bits)){n=((whole%2**bits)+2**bits)%2**bits;if(signed&&n>=2**(bits-1))n-=2**bits;if(avr&&!wide&&bits===16&&Math.abs(whole)>32767)notice('En estas placas %d y %u toman 16 bits: para un long usá %ld o %lu.');}
   if(n<0){sign='-';n=-n;}else if(signed&&flags.includes('+'))sign='+';else if(signed&&flags.includes(' '))sign=' ';
   body=n||avr||digits!==0?n.toString(kind==='o'?8:'xXp'.includes(kind)?16:10):'';if(kind==='X')body=body.toUpperCase();
   if(flags.includes('#')&&n&&'xX'.includes(kind))sign='0'+kind;if(digits!==null){body=body.padStart(digits,'0');zero=false;}if(flags.includes('#')&&kind==='o'&&body[0]!=='0')body='0'+body;
  }else if('fFeEgG'.includes(kind)){
   if(avr){notice('En estas placas printf no escribe decimales: %f da «?». Usá dtostrf() o String(x, 2).');body='?';zero=false;}
   else{
    if(typeof x!=='number')throw Error(`El formato %${kind} necesita un número`);
    const p=digits??6,n=Math.abs(x);if(x<0||Object.is(x,-0))sign='-';else if(flags.includes('+'))sign='+';else if(flags.includes(' '))sign=' ';
    const power=()=>exponent(n,p).replace(/e([+-])(\d)$/,'e$10$2');
    if(!Number.isFinite(x)){body=Number.isNaN(x)?'nan':'inf';if(Number.isNaN(x))sign='';zero=false;}else body='fF'.includes(kind)?fixed(n,Math.min(100,p)):'eE'.includes(kind)?power():general(n,p,flags.includes('#')).replace(/e([+-])(\d)$/,'e$10$2');if('EG'.includes(kind))body=body.toUpperCase();
   }
  }else throw Error(`Formato no compatible: %${kind}`);
  const pad=Math.abs(w)-sign.length-body.length;
  return pad<=0?sign+body:left?sign+body+' '.repeat(pad):zero?sign+'0'.repeat(pad)+body:' '.repeat(pad)+sign+body;
 });
 return cut?out.slice(0,out.indexOf('\0')):out;
}
/** dtostrf(value, width, decimals) */
export const fixedWidth=(x,width,places,capitals)=>{const t=decimals(x,Math.max(0,Math.min(20,places)),capitals);return width<0?t.padEnd(-width):t.padStart(width);};
