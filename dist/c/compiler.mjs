// C, second part: from the tokens to the instructions of the machine in machine.mjs. Types are known while reading, so each
// expression becomes a small tree with its type and its constants already worked out, and each statement is written at once.
import {fail} from './tokens.mjs';
import {Types,CLASS,classOf,compute,convert,holds,isInt,isNumber,isPointer,isScalar,isWide,nameOf,same,wrap,trimmed} from './types.mjs';
import {OP,kindOf} from './machine.mjs';

const LEVELS={'*':10,'/':10,'%':10,'+':9,'-':9,'<<':8,'>>':8,'<':7,'>':7,'<=':7,'>=':7,'==':6,'!=':6,'&':5,'^':4,'|':3,'&&':2,'||':1};
const STORAGE=new Set(['typedef','extern','static','auto','register','inline','__inline','__inline__','_Noreturn']),QUALIFIERS=new Set(['const','volatile','restrict','__restrict','__restrict__','__const','__volatile__','_Atomic']);
const WORDS=new Set(['void','char','short','int','long','float','double','signed','unsigned','_Bool','__signed__']),KEYWORDS=new Set([...WORDS,...STORAGE,...QUALIFIERS,'struct','union','enum','if','else','while','do','for','switch','case','default','break','continue','return','goto','sizeof','typeof','__typeof__','asm','__asm__','__asm','_Static_assert','static_assert','__attribute__']);
const ARITHMETIC={'+':OP.ADD,'-':OP.SUB,'*':OP.MUL,'/':OP.DIV,'%':OP.MOD,'&':OP.AND,'|':OP.OR,'^':OP.XOR,'<<':OP.SHL,'>>':OP.SHR},COMPARE={'==':OP.EQ,'!=':OP.NE,'<':OP.LT,'<=':OP.LE,'>':OP.GT,'>=':OP.GE};
const LOCAL=1,FIXED=2,STACK=0;

/** Reads a program. `target` says how the chip is: its types, what its memory has, what is native and what everything costs. */
export class Compiler{
 constructor(tokens,target){
  this.t=tokens;this.end={k:'end',v:'el final del programa',line:tokens.at(-1)?.line??1};this.p=0;this.target=target;this.types=new Types(target.types);
  this.scopes=[new Map()];this.tags=[new Map()];this.functions=[];this.op=[];this.a=[];this.b=[];this.cost=[];this.lines=[];this.pool=[];this.natives=[];this.strings=new Map();this.writes=[];this.late=[];this.memory={};
  for(const [name,at]of Object.entries(target.memory))this.memory[name]={from:at,at};
  this.fn=null;this.ready=null;this.narrow=false;this.breaks=[];this.continues=[];this.switches=[];this.warnings=[];this.spare=0;
 }
 // ---- Tokens ----
 peek(n=0){return this.t[this.p+n]??this.end;}
 take(){return this.t[this.p]?this.t[this.p++]:this.end;}
 is(v,n=0){const t=this.peek(n);return t.k!=='str'&&t.k!=='chr'&&t.v===v;}
 eat(v){if(!this.is(v))return false;this.p++;return true;}
 expect(v,why=''){if(!this.is(v)){const t=this.peek();fail(`Se esperaba «${v}»${why} y hay «${t.k==='str'?'un texto':t.v}»`,t);}return this.take();}
 name(){const t=this.take();if(t.k!=='id'||KEYWORDS.has(t.v))fail(`Se esperaba un nombre y hay «${t.v}»`,t);return t;}
 // ---- Names ----
 look(name){for(let i=this.scopes.length-1;i>=0;i--){const s=this.scopes[i].get(name);if(s)return s;}return null;}
 tag(name){for(let i=this.tags.length-1;i>=0;i--){const s=this.tags[i].get(name);if(s)return s;}return null;}
 put(name,sym){this.scopes.at(-1).set(name,sym);return sym;}
 isType(n=0){const t=this.peek(n);return t.k==='id'&&(WORDS.has(t.v)||QUALIFIERS.has(t.v)||STORAGE.has(t.v)||['struct','union','enum','typeof','__typeof__','__attribute__'].includes(t.v)||this.look(t.v)?.kind==='type');}
 allocate(size,align,where='data'){const m=this.memory[where];m.at=Math.ceil(m.at/align)*align;const at=m.at;m.at+=size;return at;}

 // ---- Types as they are written ----
 attribute(into){
  while(this.is('__attribute__')){this.take();this.expect('(');let level=1;while(level){const t=this.take();if(t.k==='end')fail('Falta cerrar __attribute__',t);if(t.v==='(')level++;else if(t.v===')')level--;else if(/^(?:__)?progmem(?:__)?$/.test(t.v))into.where='flash';else if(t.k==='str'&&/\.eeprom/.test(String.fromCharCode(...t.v)))into.where='eeprom';else if(t.k==='str'&&/rtc/.test(String.fromCharCode(...t.v)))into.where=this.memory.lasting&&/noinit/.test(String.fromCharCode(...t.v))?'lasting':'kept';else if(/^(?:__)?packed(?:__)?$/.test(t.v))into.packed=true;}}
  return into;
 }
 specifiers(){
  const {types:T}=this,d={type:null,storage:null,where:null},words=[],at=this.peek();let constant=false,volatile=false;
  for(;;){
   const t=this.peek();if(t.k!=='id')break;
   if(t.v==='__attribute__'){this.attribute(d);continue;}
   if(STORAGE.has(t.v)){if(['typedef','extern','static'].includes(t.v))d.storage=t.v;this.p++;continue;}if(QUALIFIERS.has(t.v)){if(/const/.test(t.v))constant=true;if(/volatile/.test(t.v))volatile=true;this.p++;continue;}
   if(WORDS.has(t.v)){if(d.type)break;words.push(t.v.replace(/__/g,''));this.p++;continue;}
   if(d.type||words.length)break;
   if(t.v==='struct'||t.v==='union'){d.type=this.structure();continue;}if(t.v==='enum'){d.type=this.enumeration();continue;}
   if(t.v==='typeof'||t.v==='__typeof__'){this.p++;this.expect('(');d.type=this.isType()?this.typeName():this.expression().type;this.expect(')');continue;}
   const s=this.look(t.v);if(s?.kind==='type'){d.type=s.type;this.p++;continue;}break;
  }
  if(words.length){
   const n=w=>words.filter(x=>x===w).length,u=n('unsigned')>0,longs=n('long');if(n('void'))d.type=T.void;else if(n('_Bool'))d.type=T.bool;else if(n('float'))d.type=T.float;else if(n('double'))d.type=T.double;
   else if(n('char'))d.type=u?T.uchar:n('signed')?T.schar:T.char;else if(n('short'))d.type=u?T.ushort:T.short;else if(longs>1)d.type=u?T.ullong:T.llong;else if(longs)d.type=u?T.ulong:T.long;else d.type=u?T.uint:T.int;
  }
  if(!d.type){if(at.k==='id'&&!KEYWORDS.has(at.v))fail(`No existe el tipo «${at.v}»${this.target.hint?.(at.v)||''}`,at);fail(`Se esperaba un tipo y hay «${at.v}»`,at);}
  if(constant||volatile)d.type={...d.type,...(constant?{constant}:{}),...(volatile?{volatile}:{})};return d;
 }
 structure(){
  const union=this.take().v==='union',extra=this.attribute({}),t=this.peek(),name=t.k==='id'&&!this.is('{')?this.name().v:null;let s=name?this.is('{')||this.is(';')?this.tags.at(-1).get(name):this.tag(name):null;
  if(!s){s={k:'s',tag:{},name,union,fields:null,size:null,align:1};if(name)this.tags.at(-1).set(name,s);}
  if(!this.is('{'))return s;if(s.fields)fail(`«${name}» ya estaba definida`,t);this.take();const list=[];
  while(!this.eat('}')){
   if(this.peek().k==='end')fail('Falta cerrar la estructura',t);if(this.is('_Static_assert')){this.assertion();continue;}
   const d=this.specifiers();if(this.eat(';')){if(d.type.k==='s')list.push({name:null,type:d.type});continue;}
   do{const q=this.is(':')?{name:null,type:d.type}:this.declarator(d.type);if(this.eat(':')){const w=this.constant(this.conditional());list.push({name:q.name,type:q.type,width:Number(w)});}else list.push({name:q.name,type:q.type});this.attribute(extra);}while(this.eat(','));this.expect(';');
  }
  this.attribute(extra);this.layout(s,list,extra.packed);return s;
 }
 // Bit fields go one after another, but where types have to be aligned none of them covers more units of its type than the
 // type itself: the rule of gcc.
 layout(s,list,packed){
  const {types:T}=this,fields=[];let at=0,most=1;const up=(v,n)=>Math.ceil(v/n)*n; // everything in bits
  let size=0;
  for(const f of list){
   if(f.type.size===null&&f.type.k!=='a')fail(`El campo «${f.name}» tiene un tipo incompleto`,this.peek());const align=packed?1:T.align(f.type),bytes=f.type.size??0;if(s.union)at=0;
   if(f.width!==undefined){
    const unit=align*8,whole=bytes*8;if(f.width>whole)fail(`El campo «${f.name}» tiene más bits que su tipo`,this.peek());if(f.width===0){at=up(at,T.align(f.type)*8);size=Math.max(size,at);continue;}
    if(!packed&&T.aligned&&Math.ceil((at%unit+f.width)/unit)>whole/unit)at=up(at,unit);
    const off=Math.floor(at/unit)*align;let kind=kindOf(f.type);if(packed||!T.aligned){const need=at-off*8+f.width,k=[1,2,4,8].find(k=>need<=k*8);if(!k)fail(`El campo «${f.name}» queda partido en más de 8 bytes`,this.peek());kind=kindOf({k:'i',size:k,u:true});}
    if(f.name)fields.push({name:f.name,type:f.type,kind,off,bit:at-off*8,width:f.width});at+=f.width;most=Math.max(most,align);size=Math.max(size,at);continue;
   }
   at=up(at,align*8);most=Math.max(most,align);const off=at/8;
   // What a structure without a name has belongs to the one around it.
   if(!f.name&&f.type.k==='s')for(const q of f.type.fields)fields.push({...q,off:q.off+off});else fields.push({name:f.name,type:f.type,off});at+=bytes*8;size=Math.max(size,at);
  }
  const twice=fields.find((f,i)=>f.name&&fields.findIndex(q=>q.name===f.name)<i);if(twice)fail(`El campo «${twice.name}» está repetido`,this.peek());
  s.fields=fields;s.align=most;s.size=up(Math.ceil(size/8),most);
 }
 enumeration(){
  this.take();this.attribute({});const t=this.peek(),name=t.k==='id'&&!this.is('{')?this.name().v:null,type={...this.types.int,name:name?'enum '+name:'enum'};
  if(!this.is('{'))return this.tag(name)||type;this.take();if(name)this.tags.at(-1).set(name,type);let v=0;
  while(!this.eat('}')){const n=this.name();if(this.eat('='))v=Number(this.constant(this.conditional()));this.put(n.v,{kind:'enum',value:v,type:this.types.int});v++;if(!this.eat(',')){this.expect('}');break;}}
  return type;
 }
 /** What goes around a name: *p, a[3], f(int), (*f)(void). */
 declarator(base,abstract=false){
  while(this.is('*')||QUALIFIERS.has(this.peek().v)||this.is('__attribute__')){if(this.is('__attribute__')){this.attribute({});continue;}const t=this.take();if(t.v==='*')base=this.types.pointer(base);else if(/const/.test(t.v))base={...base,constant:true};else if(/volatile/.test(t.v))base={...base,volatile:true};}
  if(this.is('(')&&(this.is('*',1)||this.is('(',1)||!abstract&&this.peek(1).k==='id'&&!this.isType(1))){
   // What is inside is read when it is known what comes after.
   const from=++this.p;let level=1;while(level){const t=this.take();if(t.k==='end')fail('Falta cerrar un paréntesis',t);if(t.v==='('&&t.k==='op')level++;else if(t.v===')'&&t.k==='op')level--;}
   const type=this.suffix(base),after=this.p;this.p=from;const q=this.declarator(type,abstract);this.expect(')');this.p=after;return q;
  }
  const t=this.peek();let name=null;if(t.k==='id'&&!KEYWORDS.has(t.v))name=this.take().v;else if(!abstract)fail(`Se esperaba un nombre y hay «${t.v}»`,t);
  const type=this.suffix(base);return {name,type,at:t,...(type.k==='fn'?{names:this.lastNames}:{})};
 }
 suffix(base){
  if(this.eat('[')){
   while(QUALIFIERS.has(this.peek().v)||this.is('static'))this.take();let n=null;const at=this.peek();if(!this.is(']')){const e=this.conditional();if(e.op!=='num')fail('El tamaño de un arreglo tiene que ser una constante',at);n=Number(e.v);if(!(n>=0))fail('El tamaño de un arreglo no puede ser negativo',at);}this.expect(']');
   const of=this.suffix(base);if(of.size===null&&of.k!=='s')fail('Solo la primera dimensión puede quedar sin tamaño',at);return this.types.array(of,n);
  }
  if(this.is('(')){
   this.take();const params=[],names=[];let more=false,old=false;this.scopes.push(new Map());this.tags.push(new Map());
   if(this.is(')'))old=true;else if(this.is('void')&&this.is(')',1))this.take();
   else do{if(this.eat('...')){more=true;break;}const d=this.specifiers(),q=this.declarator(d.type,true);let {type}=q;if(type.k==='a')type=this.types.pointer(type.of);else if(type.k==='fn')type=this.types.pointer(type);params.push(type);names.push(q.name);if(q.name)this.put(q.name,{kind:'param',type});}while(this.eat(','));
   this.expect(')');this.scopes.pop();this.tags.pop();this.attribute({});const ret=this.suffix(base),f={k:'fn',ret,params,more,old,size:this.types.sizes.pointer};this.lastNames=names;return f;
  }
  return base;
 }
 typeName(){const d=this.specifiers();return this.declarator(d.type,true).type;}

 // ---- Expressions: trees that know their type ----
 num(v,type,at){return {op:'num',v,type,at};}
 int(v,at){return this.num(v,this.types.int,at);}
 number(t){
  const {types:T}=this,m=/^(0[xX][\da-fA-F]+|0[bB][01]+|\d+)([uUlL]*)$/.exec(t.v);
  if(!m){const f=/^((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([fFlL]?)$/.exec(t.v);if(!f)fail(`Número mal escrito: ${t.v}`,t);const type=/f/i.test(f[2])?T.float:T.double;return this.num(wrap(Number(f[1]),classOf(type)),type,t);}
  const [,digits,suffix]=m;if(/^0\d*[89]/.test(digits))fail(`Número mal escrito: ${t.v}. Los que empiezan con 0 son octales`,t);const based=digits[0]==='0'&&digits.length>1,big=/^0\d/.test(digits)?BigInt('0o'+digits.slice(1).replace(/^$/,'0')):BigInt(digits),u=/u/i.test(suffix),longs=(suffix.match(/l/gi)||[]).length,fits=k=>big<=(k.u?(1n<<BigInt(k.size*8))-1n:(1n<<BigInt(k.size*8-1))-1n);
  const order=longs>1?[T.llong,T.ullong]:longs?[T.long,T.ulong,T.llong,T.ullong]:[T.int,T.uint,T.long,T.ulong,T.llong,T.ullong],type=order.filter(k=>!u||k.u).find(k=>fits(k)&&(u||based||!k.u));if(!type)fail(`El número ${t.v} es demasiado grande`,t);
  return this.num(isWide(type)?big:Number(big),type,t);
 }
 text(bytes,where='data'){
  const key=where+':'+bytes.join();let at=this.strings.get(key);if(at===undefined){at=this.allocate(bytes.length+1,1,where);this.writes.push({where,at,bytes:[...bytes,0]});this.strings.set(key,at);}return at;
 }
 /** An array stands for the place of its first element, and a function for where it is. */
 decay(e){
  if(e.type.k==='a'){const type=this.types.pointer(e.type.of);return e.op==='str'?this.num(this.text(e.v),type,e.at):{...this.address(e),type};}
  if(e.type.k==='fn')return e.op==='fn'?{op:'num',v:this.functionAt(e.fn),type:this.types.pointer(e.type),at:e.at,fn:e.fn}:{...this.address(e),type:this.types.pointer(e.type)};
  if(e.op==='.'&&e.field.width!==undefined){const type=this.types.field(e.type,e.field.width);if(type.bits||!same(type,this.types.promote(e.type)))return {op:isWide(type)===isWide(e.type)?'as':'cast',of:e,type,at:e.at};}
  return e;
 }
 functionAt(f){f.used??=f.at;f.pointed=true;return this.target.functions.at+f.index*this.target.functions.step;}
 /** The place of something, as a value. */
 address(e){
  switch(e.op){
   case 'var':return e.sym.off!==undefined?{op:'lea',off:e.sym.off,type:this.types.pointer(e.type),at:e.at}:e.sym.at===undefined?{op:'late',sym:e.sym,by:0,type:this.types.pointer(e.type),at:e.at}:this.num(e.sym.at,this.types.pointer(e.type),e.at);
   case '*':return {...e.of,type:this.types.pointer(e.type)};case 'str':return this.num(this.text(e.v),this.types.pointer(e.type),e.at);case 'lit':return {op:'made',of:e,type:this.types.pointer(e.type),at:e.at};
   case '.':{if(e.field.width!==undefined)fail('Un campo de bits no tiene dirección',e.at);return this.shift(this.address(e.of),e.field.off,this.types.pointer(e.type));}
   case 'fn':return this.decay(e);case 'call':case '?':case ',':case '=':if(e.type.k==='s')return {op:'as',of:e,type:this.types.pointer(e.type),at:e.at};
  }
  fail('Esto no tiene una dirección: hace falta una variable',e.at);
 }
 shift(e,by,type){if(!by)return {...e,type};if(e.op==='num')return {...e,v:e.v+by,type,fn:undefined};if(e.op==='lea')return {...e,off:e.off+by,type};if(e.op==='plus'||e.op==='late')return {...e,by:e.by+by,type};return {op:'plus',of:e,by,type,at:e.at};}
 stands(e){return ['var','*','.','str','lit'].includes(e.op);}
 cast(e,type,explicit=true){
  if(type.k==='v')return {op:'cast',of:e,type,at:e.at};e=this.decay(e);if(type.k==='s'||e.type.k==='s'){if(same(type,e.type))return e;fail(`No se puede convertir ${nameOf(e.type)} en ${nameOf(type)}`,e.at);}
  if(e.type.k==='v')fail('Una función que no devuelve nada no sirve como valor',e.at);if(!isScalar(type))fail(`No se puede convertir a ${nameOf(type)}`,e.at);
  if(isPointer(type)&&e.type.k==='f'||isPointer(e.type)&&type.k==='f')fail('Un puntero no se convierte a decimal, ni al revés',e.at);
  if(!explicit&&isPointer(type)&&isInt(e.type)&&!(e.op==='num'&&!Number(e.v)))this.warn('Se usa un número como puntero sin convertirlo',e.at);
  const from=classOf(e.type),to=classOf(type);if(e.op==='num'){const v=convert(e.v,from,to);return {...e,v:type.bits?trimmed(v,type):v,type,...(isPointer(type)?{}:{fn:undefined})};}const out=from===to?{...e,type}:{op:'cast',of:e,type,at:e.at};
  return type.bits&&!(e.type.bits===type.bits&&e.type.u===type.u)?this.trim(out):out;
 }
 // A type of a bit field has fewer bits than the place where it is worked out.
 trim(e){return e.type.bits?{op:'trim',of:e,to:e.type,type:e.type,at:e.at}:e;}
 warn(text,at){const line=at?.line??1;if(!at?.header&&this.warnings.length<20&&!this.warnings.some(w=>w.line===line&&w.text===text))this.warnings.push({text,line});}
 constant(e){e=this.decay(e);if(e.op!=='num')fail('Acá hace falta un valor constante',e.at);return e.v;}
 truth(e){e=this.decay(e);if(!isScalar(e.type))fail(`${nameOf(e.type)} no se puede usar como condición`,e.at);return e;}
 binary(o,a,b,at){
  const {types:T}=this;a=this.decay(a);b=this.decay(b);if(a.type.k==='v'||b.type.k==='v')fail('Una función que no devuelve nada no sirve como valor',at);if(a.type.k==='s'||b.type.k==='s')fail(`${o} no sirve con estructuras`,at);
  if(o==='&&'||o==='||'){if(a.op==='num'){const v=holds(a.v);if(v===(o==='||'))return this.int(+v,at);if(b.op==='num')return this.int(+holds(b.v),at);}return {op:o,a,b,type:T.int,at};}
  const p=isPointer(a.type),q=isPointer(b.type);
  if(p||q){
   if(COMPARE[o]!==undefined){const type=p?a.type:b.type;a=this.cast(a,type);b=this.cast(b,type);if(a.op==='num'&&b.op==='num')return this.int(compute(o,a.v,b.v,classOf(type)),at);return {op:'cmp',o,a,b,type:T.int,at};}
   if(p&&q){if(o!=='-')fail(`${o} no sirve con dos punteros`,at);const size=a.type.to.size||1,d=this.binary('-',this.cast(a,T.ptrdiff),this.cast(b,T.ptrdiff),at);return size===1?d:this.binary('/',d,this.int(size,at),at);}
   if(o!=='+'&&!(o==='-'&&p))fail(`${o} no sirve con un puntero`,at);const [base,n]=p?[a,b]:[b,a];if(!isInt(n.type))fail('A un puntero solo se le suma un entero',at);const size=base.type.to.k==='fn'?1:base.type.to.size;if(size===null)fail('No se sabe cuánto ocupa a lo que apunta',at);
   if(n.op==='num')return this.shift(base,(o==='-'?-1:1)*Number(n.v)*size,base.type);const index=T.sizes.pointer===2?this.cast(n,T.int):this.cast(n,T.int),step=size===1?index:this.binary('*',index,this.num(size,T.int,at),at);return {op:'bin',o,a:base,b:this.cast(step,T.uint),type:base.type,at};
  }
  if(COMPARE[o]!==undefined){const type=T.common(a.type,b.type);a=this.cast(a,type);b=this.cast(b,type);if(a.op==='num'&&b.op==='num')return this.int(compute(o,a.v,b.v,classOf(type)),at);return {op:'cmp',o,a,b,type:T.int,at};}
  if('% & | ^ << >>'.split(' ').includes(o)&&(!isInt(a.type)||!isInt(b.type)))fail(`${o} solo sirve con enteros`,at);
  const shifts=o==='<<'||o==='>>',type=shifts?T.promote(a.type):T.common(a.type,b.type);a=this.cast(a,type);b=this.cast(b,shifts?T.int:type);
  if(b.op==='num'&&(o==='/'||o==='%')&&!Number(b.v)&&isInt(type))this.warn('División por cero',at);
  if(a.op==='num'&&b.op==='num'&&!((o==='/'||o==='%')&&!Number(b.v)&&isInt(type))){if(shifts&&!isWide(type)&&Number(b.v)>=type.size*8)this.warn(`El desplazamiento de ${b.v} es mayor que los ${type.size*8} bits de ${nameOf(type)}`,at);return this.num(compute(o,a.v,b.v,classOf(type)),type,at);}
  const out={op:'bin',o,a,b,type,at};return type.bits&&['+','-','*','<<'].includes(o)?this.trim(out):out;
 }
 unary(o,e,at){
  e=this.decay(e);if(o==='!'){this.truth(e);return e.op==='num'?this.int(+!holds(e.v),at):{op:'!',of:e,type:this.types.int,at};}
  if(!isNumber(e.type)||o==='~'&&!isInt(e.type))fail(`${o} no sirve con ${nameOf(e.type)}`,at);const type=this.types.promote(e.type);e=this.cast(e,type);if(o==='+')return e;const c=classOf(type);
  if(e.op==='num')return this.num(o==='-'?wrap(-e.v,c):wrap(~e.v,c),type,at);return this.trim({op:'neg',o,of:e,type,at});
 }
 assign(o,a,b,at){
  if(!this.stands(a))fail('A la izquierda de = hace falta una variable',at);if(a.type.k==='a')fail('Un arreglo no se puede copiar con =',at);if(a.type.constant)fail(`«${this.said(a)}» es constante: no se puede cambiar`,at);
  if(a.type.k==='s'){if(o)fail(`${o}= no sirve con estructuras`,at);if(!same(a.type,this.decay(b).type))fail(`No se puede asignar ${nameOf(b.type)} a ${nameOf(a.type)}`,at);return {op:'=',a,b,type:a.type,at};}
  if(!o)return {op:'=',a,b:this.cast(b,a.type,false),type:a.type,at};
  b=this.decay(b);if(isPointer(a.type)){if(o!=='+'&&o!=='-'||!isInt(b.type))fail(`${o}= no sirve con un puntero`,at);const by=this.binary('*',this.cast(b,this.types.int),this.int(a.type.to.size||1,at),at);return {op:'op=',o,a,b:this.cast(by,this.types.uint),work:a.type,type:a.type,at};}
  const shifts=o==='<<'||o==='>>',held=this.decay(a).type,work=shifts?this.types.promote(held):this.types.common(held,b.type);if('% & | ^ << >>'.split(' ').includes(o)&&(!isInt(a.type)||!isInt(b.type)))fail(`${o}= solo sirve con enteros`,at);return {op:'op=',o,a,b:this.cast(b,shifts?this.types.int:work),work,type:a.type,at};
 }
 said(e){return e.op==='var'?e.sym.name:e.op==='.'?e.field.name:e.op==='*'?'*':'eso';}
 step(e,by,post,at){if(!this.stands(e)||!isScalar(e.type))fail('++ y -- necesitan una variable',at);if(e.type.constant)fail(`«${this.said(e)}» es constante: no se puede cambiar`,at);return {op:'step',of:e,by:by*(isPointer(e.type)?e.type.to.size||1:1),post,type:e.type,at};}
 expression(){let e=this.assignment();while(this.is(',')){const at=this.take(),b=this.assignment();e={op:',',a:e,b:this.decay(b),type:this.decay(b).type,at};}return e;}
 assignment(){
  const a=this.conditional(),t=this.peek();if(t.k!=='op')return a;if(t.v==='='){this.take();return this.assign(null,a,this.assignment(),t);}
  if(/^(?:[-+*/%&|^]|<<|>>)=$/.test(t.v)){this.take();return this.assign(t.v.slice(0,-1),a,this.assignment(),t);}return a;
 }
 conditional(){
  const test=this.operation(1);if(!this.is('?'))return test;const at=this.take(),{types:T}=this,q=this.truth(test),short=this.is(':');let a=short?q:this.expression();this.expect(':');let b=this.conditional();a=this.decay(a);b=this.decay(b);
  let type;if(isNumber(a.type)&&isNumber(b.type))type=T.common(a.type,b.type);else if(isPointer(a.type))type=isPointer(b.type)&&a.type.to.k==='v'?b.type:a.type;else if(isPointer(b.type))type=b.type;else if(a.type.k==='v'||b.type.k==='v')type=T.void;else if(same(a.type,b.type))type=a.type;else fail('Los dos lados de ?: son de tipos distintos',at);
  if(type.k!=='v'&&type.k!=='s'){a=this.cast(a,type);b=this.cast(b,type);}if(q.op==='num')return holds(q.v)?a:b;return short?{op:'?:',of:q,b,type,at}:{op:'?',test:q,a,b,type,at};
 }
 operation(least){let a=this.unaryHere();for(;;){const t=this.peek(),n=t.k==='op'?LEVELS[t.v]:0;if(!n||n<least)return a;this.take();a=this.binary(t.v,a,this.operation(n+1),t);}}
 unaryHere(){
  const t=this.peek();
  if(t.k==='op')switch(t.v){
   case '-':case '+':case '~':case '!':this.take();return this.unary(t.v,this.unaryHere(),t);
   case '++':case '--':this.take();return this.step(this.unaryHere(),t.v==='++'?1:-1,false,t);
   case '&':{this.take();const e=this.unaryHere();if(e.type.k==='fn')return this.decay(e);if(!this.stands(e))fail('& necesita una variable',t);return this.address(e);}
   case '*':{this.take();const e=this.decay(this.unaryHere());if(!isPointer(e.type))fail(`* necesita un puntero, y esto es ${nameOf(e.type)}`,t);return this.follow(e,t);}
   case '(':if(this.isType(1)){this.take();const type=this.typeName();this.expect(')');if(this.is('{'))return this.after(this.literal(type,t));return this.cast(this.unaryHere(),type);}
  }
  if(t.k==='id'&&(t.v==='sizeof'||t.v==='_Alignof')){
   this.take();let type;if(this.is('(')&&this.isType(1)){this.take();type=this.typeName();this.expect(')');}else type=this.unaryHere().type;if(type.size===null)fail('No se sabe cuánto ocupa',t);return this.num(t.v==='sizeof'?type.size:this.types.align(type),this.types.size_t,t);
  }
  return this.after(this.primary());
 }
 follow(e,at){const type=e.type.to;if(type.k==='v')fail('A un void * hay que convertirlo antes de seguirlo',at);if(type.k==='fn')return e.fn?{op:'fn',fn:e.fn,type,at}:{op:'*',of:e,type,at};return {op:'*',of:e,type,at};}
 literal(type,at){if(this.fn){const list=[],q=this.initial(type,list),off=this.local(q);return {op:'lit',off,list,type:q,at};}const {type:q,at:place}=this.staticObject(type,'data',at);return {op:'*',of:this.num(place,this.types.pointer(q),at),type:q,at};}
 after(e){
  for(;;){
   const t=this.peek();if(t.k!=='op')return e;
   if(t.v==='['){this.take();const i=this.expression();this.expect(']');const p=this.binary('+',e,i,t);if(!isPointer(p.type))fail(`${this.said(e)} no es un arreglo`,t);e=this.follow(p,t);}
   else if(t.v==='.'||t.v==='->'){
    this.take();const n=this.take();if(t.v==='->'){e=this.decay(e);if(!isPointer(e.type)||e.type.to.k!=='s')fail(`-> necesita un puntero a una estructura, y esto es ${nameOf(e.type)}`,t);e=this.follow(e,t);}
    if(e.type.k!=='s')fail(`${nameOf(e.type)} no tiene campos${isPointer(e.type)&&e.type.to.k==='s'?': con un puntero se usa ->':''}`,t);if(!e.type.fields)fail(`${nameOf(e.type)} todavía no está definida`,t);const field=e.type.fields.find(f=>f.name===n.v);if(!field)fail(`${nameOf(e.type)} no tiene un campo «${n.v}»`,n);
    const type=e.type.constant||e.type.volatile?{...field.type,...(e.type.constant?{constant:true}:{}),...(e.type.volatile?{volatile:true}:{})}:field.type;
    // A field of something whose place is known has a known place too.
    if(e.op==='*'&&field.width===undefined)e={op:'*',of:this.shift(e.of,field.off,this.types.pointer(type)),type,at:n};else e={op:'.',of:e,field,type,at:n};}
   else if(t.v==='++'||t.v==='--'){this.take();e=this.step(e,t.v==='++'?1:-1,true,t);}
   else if(t.v==='(')e=this.call(e);else return e;
  }
 }
 call(e){
  const at=this.take(),args=[];if(!this.is(')'))do args.push(this.assignment());while(this.eat(','));this.expect(')',' al final de los argumentos');
  // A function that is only called does not need a place to point to.
  const {fn}=e,pointed=fn?.pointed;e=this.decay(e);if(fn)fn.pointed=pointed;if(!isPointer(e.type)||e.type.to.k!=='fn')fail(`${this.said(e)} no es una función`,at);const f=e.type.to,name=e.fn?.name;
  if(args.length<f.params.length||args.length>f.params.length&&!f.more&&!f.old)fail(`${name||'La función'} lleva ${f.params.length} argumento${f.params.length===1?'':'s'}; hay ${args.length}`,at);
  const list=args.map((a,i)=>{a=this.decay(a);if(i<f.params.length)return this.cast(a,f.params[i],false);if(a.type.k==='f')return this.cast(a,this.types.double);return isInt(a.type)?this.cast(a,this.types.promote(a.type)):a;});
  if(e.fn){e.fn.used??=at;const special=this.target.inline?.(this,name,list,at);if(special)return special;}
  const made={op:'call',f:e,args:list,type:f.ret,at};if(f.ret.k==='s')made.off=this.local(f.ret);return made;
 }
 primary(){
  const t=this.take(),{types:T}=this;
  if(t.k==='num')return this.number(t);if(t.k==='chr')return this.num(t.raw.length>3&&t.v>255?t.v:wrap(t.v,classOf(T.char)),T.int,t);
  if(t.k==='str'){let v=t.v;while(this.peek().k==='str')v=[...v,...this.take().v];return {op:'str',v,type:T.array({...T.char},v.length+1),at:t};}
  if(t.v==='('){if(this.is('{'))fail('Un bloque entre paréntesis no sirve como valor en este compilador',t);const e=this.expression();this.expect(')');return e;}
  if(t.k!=='id'||KEYWORDS.has(t.v)&&!/asm/.test(t.v))fail(`Se esperaba un valor y hay «${t.v}»`,t);
  if(t.v==='__func__'||t.v==='__FUNCTION__'||t.v==='__PRETTY_FUNCTION__'){const v=[...(this.fn?.name||'')].map(c=>c.charCodeAt(0));return {op:'str',v,type:T.array(T.char,v.length+1),at:t};}
  const special=this.builtin(t);if(special)return special;const s=this.look(t.v);if(!s){const hint=this.target.hint?.(t.v)||'';fail(`${this.is('(')?'No existe la función':'No existe'} «${t.v}»${hint}`,t);}
  if(s.kind==='enum')return this.num(s.value,s.type,t);if(s.kind==='type')fail(`«${t.v}» es un tipo`,t);if(s.kind==='fn'){return {op:'fn',fn:s.fn,type:s.type,at:t};}
  s.used=true;if(s.type.size===null&&s.off===undefined&&s.type.k!=='a'&&s.at===undefined)fail(`«${t.v}» tiene un tipo incompleto`,t);return {op:'var',sym:s,type:s.type,at:t};
 }
 builtin(t){
  const {types:T}=this;
  switch(t.v){
   case 'va_start':case '__builtin_va_start':{this.expect('(');const ap=this.assignment();this.expect(',');this.assignment();this.expect(')');return this.assign(null,ap,{op:'va',type:T.uint,at:t},t);}
   case 'va_arg':case '__builtin_va_arg':{this.expect('(');const ap=this.assignment();this.expect(',');const type=this.typeName();this.expect(')');return {op:'arg',of:this.address(ap),type,at:t};}
   case 'va_end':case '__builtin_va_end':this.expect('(');this.assignment();this.expect(')');return {op:'cast',of:this.int(0,t),type:T.void,at:t};
   case 'va_copy':case '__builtin_va_copy':{this.expect('(');const a=this.assignment();this.expect(',');const b=this.assignment();this.expect(')');return this.assign(null,a,b,t);}
   case '__builtin_offsetof':{this.expect('(');const type=this.typeName();this.expect(',');let e={op:'*',of:this.num(0,T.pointer(type),t),type,at:t};this.t.splice(this.p,0,{...t,k:'op',v:'.'});e=this.after(e);this.expect(')');return this.cast(this.address(e),T.size_t);}
   case '__builtin_pstr':{this.expect('(');let v=[];while(this.peek().k==='str')v=[...v,...this.take().v];this.expect(')');return this.num(this.text(v,'flash'),T.pointer({...T.char,constant:true}),t);}
   case '__builtin_expect':{this.expect('(');const e=this.assignment();this.expect(',');this.assignment();this.expect(')');return e;}
   case '__builtin_constant_p':{this.expect('(');const e=this.decay(this.assignment());this.expect(')');return this.int(+(e.op==='num'),t);}
   case '__builtin_types_compatible_p':{this.expect('(');const a=this.typeName();this.expect(',');const b=this.typeName();this.expect(')');return this.int(+same(a,b),t);}
  }return null;
 }

 // ---- First values ----
 /** Reads what a variable starts with. Leaves in `out` where each value goes, and gives the type with its size. */
 initial(type,out,off=0){
  const text=type.k==='a'&&isInt(type.of)&&type.of.size===1,wrapped=text&&this.is('{')&&this.peek(1).k==='str';
  if(text&&(this.peek().k==='str'&&!this.ready||wrapped)){if(wrapped)this.take();let v=[];const at=this.peek();while(this.peek().k==='str')v=[...v,...this.take().v];if(wrapped){this.eat(',');this.expect('}');}const n=type.n??v.length+1;if(v.length>n)fail(`El texto no entra en el arreglo: son ${v.length} letras y hay ${n} lugares`,at);out.push({off,bytes:[...v,...Array(n-v.length).fill(0)],at});return type.n===null?this.types.array(type.of,n):type;}
  if(type.k!=='a'&&type.k!=='s'){const wrapped=!this.ready&&this.eat('{'),at=this.peek(),e=this.ready??this.assignment();this.ready=null;if(wrapped){this.eat(',');this.expect('}');}out.push({off,type,e:this.cast(e,type,false),at});return type;}
  if(!this.ready&&this.is('{')){this.take();const q=this.members(type,out,off,true);this.eat(',');this.expect('}');return q;}
  if(type.k==='s'){const e=this.ready??this.assignment();this.ready=null;if(e.type.k==='s'){if(!same(e.type,type))fail(`No se puede asignar ${nameOf(e.type)} a ${nameOf(type)}`,e.at);out.push({off,type,e,at:e.at});return type;}this.ready=e;}
  return this.members(type,out,off,false);
 }
 members(type,out,off,braced){
  const more=()=>{if(!this.is(','))return false;if(this.is('}',1))return false;this.take();return true;},list=type.k==='a';
  if(list){
   let i=0,most=0;if(braced&&this.is('}'))return type.n===null?this.types.array(type.of,0):type;
   for(;;){
    let last=i;if(braced&&this.is('[')){this.take();i=last=Number(this.constant(this.conditional()));if(this.eat('...'))last=Number(this.constant(this.conditional()));this.expect(']');if(this.is('.')||this.is('['))this.path(type.of,out,off+i*type.of.size);else{this.eat('=');const from=out.length;this.initial(type.of,out,off+i*type.of.size);const part=out.slice(from);for(let k=i+1;k<=last;k++)for(const q of part)out.push({...q,off:q.off+(k-i)*type.of.size});}}
    else{if(type.n!==null&&i>=type.n)fail(`Sobran valores: el arreglo tiene ${type.n} lugares`,this.peek());this.initial(type.of,out,off+i*type.of.size);}
    i=last+1;most=Math.max(most,i);if(!braced&&type.n!==null&&i>=type.n)break;if(!more())break;
   }
   return type.n===null?this.types.array(type.of,most):type;
  }
  if(!type.fields)fail(`${nameOf(type)} todavía no está definida`,this.peek());let k=0;if(braced&&this.is('}'))return type;
  for(;;){
   if(braced&&this.is('.')&&this.peek(1).k==='id'){k=this.path(type,out,off)+1;}
   else{const f=type.fields[k];if(!f)fail(`Sobran valores para ${nameOf(type)}`,this.peek());this.member(f,out,off);k++;}
   if(!braced&&(type.union||k>=type.fields.length))break;if(!more())break;
  }
  return type;
 }
 member(f,out,off){if(f.width===undefined){this.initial(f.type,out,off+f.off);return;}const at=this.peek(),e=this.ready??this.assignment();this.ready=null;out.push({off:off+f.off,type:f.type,kind:f.kind,e:this.cast(e,f.type,false),bit:f.bit,width:f.width,at});}
 // .a.b[2] = value
 path(type,out,off){
  let first=null;for(;;){
   if(this.eat('.')){const n=this.name(),k=type.fields?.findIndex(f=>f.name===n.v)??-1;if(k<0)fail(`${nameOf(type)} no tiene un campo «${n.v}»`,n);first??=k;const f=type.fields[k];if(!this.is('.')&&!this.is('[')){this.expect('=');this.member(f,out,off);return first;}off+=f.off;type=f.type;}
   else{this.expect('[');const i=Number(this.constant(this.conditional()));this.expect(']');first??=i;off+=i*type.of.size;type=type.of;if(!this.is('.')&&!this.is('[')){this.expect('=');this.initial(type,out,off);return first;}}
  }
 }
 bytes(v,type){const out=new Uint8Array(type.size),view=new DataView(out.buffer);if(type.k==='f'){if(type.size===4)view.setFloat32(0,v,true);else view.setFloat64(0,v,true);}else{let n=BigInt.asUintN(64,BigInt(v));for(let i=0;i<type.size;i++){out[i]=Number(n&255n);n>>=8n;}}return [...out];}
 staticObject(type,where,at,given=null){
  const list=[],q=this.initial(type,list),place=given??this.allocate(q.size,this.types.align(q),where),kept=new Map();
  for(const i of list){
   if(i.bytes){this.writes.push({where,at:place+i.off,bytes:i.bytes});continue;}const e=this.decay(i.e);if(e.op==='late'&&i.width===undefined&&i.type.size===this.types.sizes.pointer){const w={where,at:place+i.off,bytes:[]};this.writes.push(w);this.late.push(()=>{w.bytes=this.bytes(e.sym.at+e.by,i.type);});continue;}if(e.op!=='num'){if(e.op==='*'&&e.of.op==='num'&&e.type.k==='s'){this.writes.push({where,at:place+i.off,from:e.of.v,size:e.type.size});continue;}fail('El valor inicial de una variable global tiene que ser constante',i.at);}
   if(i.width!==undefined){for(let k=0,v=BigInt(e.v);k<i.width;k++,v>>=1n){const n=i.off*8+i.bit+k,at=n>>3;kept.set(at,(kept.get(at)??0)&~(1<<(n&7))|Number(v&1n)<<(n&7));this.writes.push({where,at:place+at,bytes:[kept.get(at)]});}continue;}
   this.writes.push({where,at:place+i.off,bytes:this.bytes(e.v,i.type)});
  }
  return {type:q,at:place};
 }

 // ---- Declarations ----
 assertion(){const at=this.take();this.expect('(');const v=this.constant(this.conditional());let text='';if(this.eat(','))text=String.fromCharCode(...this.take().v);this.expect(')');this.expect(';');if(!v)fail(text||'No se cumple _Static_assert',at);}
 declaration(){
  if(this.is('_Static_assert')||this.is('static_assert')){this.assertion();return;}
  const at=this.peek(),d=this.specifiers();if(this.eat(';'))return;
  for(let first=true;;first=false){
   const q=this.declarator(d.type);this.attribute(d);if(this.is('asm')||this.is('__asm__')){this.take();this.expect('(');while(!this.eat(')'))this.take();}this.attribute(d);const {name,type}=q;
   if(d.storage==='typedef'){this.put(name,{kind:'type',type});}
   else if(type.k==='fn'){
    const f=this.functionNamed(name,type,q.at,d.storage==='static');if(first&&this.is('{')){if(this.fn)fail('Una función no puede estar dentro de otra',at);this.body(f,type,q.names);return;}
   }else this.variable(name,type,d,q.at);
   if(!this.eat(','))break;
  }
  this.expect(';',' al final de la declaración');
 }
 functionNamed(name,type,at){
  let s=this.scopes[0].get(name);if(s&&s.kind!=='fn')fail(`«${name}» ya estaba definido`,at);
  if(!s){const f={name,index:this.functions.length,type,entry:-1,frame:0,at,native:this.target.natives.has(name)};this.functions.push(f);s={kind:'fn',fn:f,type,name};this.scopes[0].set(name,s);}
  else{if(!type.old&&!s.type.old&&!same(type,s.type)&&!s.fn.native&&!s.fn.at?.header)fail(`«${name}» está declarada de dos maneras distintas`,at);if(s.type.old&&!type.old){s.type=type;s.fn.type=type;}}
  if(this.scopes.length>1)this.put(name,s);return s.fn;
 }
 variable(name,type,d,at){
  const outside=!this.fn,here=this.scopes.at(-1).get(name);if(type.k==='v')fail(`«${name}» no puede ser void`,at);
  if(d.storage==='extern'&&!this.is('=')){const s=this.scopes[0].get(name);if(s?.kind==='var'){if(!outside)this.put(name,s);return;}const fixed=this.target.symbols?.[name],sym={kind:'var',name,type,line:at,...(fixed!==undefined?{at:fixed}:{pending:true})};if(sym.pending&&type.size!==null)sym.at=this.allocate(type.size,this.types.align(type));this.scopes[0].set(name,sym);if(!outside)this.put(name,sym);return;}
  if(outside||d.storage==='static'){
   const where=d.where||'data';if(here&&(here.kind!=='var'||here.done||!same(here.type,type)))fail(`«${name}» ya estaba definido`,at);
   const sym=here||this.put(name,{kind:'var',name,type,line:at,where});if(this.eat('=')){sym.done=true;if(sym.at===undefined&&type.size!==null)sym.at=this.allocate(type.size,this.types.align(type),where);const q=this.staticObject(type,where,at,sym.at);sym.type={...q.type,...(type.constant?{constant:true}:{})};sym.at=q.at;}
   else{if(type.size===null)fail(`Falta el tamaño de «${name}»`,at);sym.at??=this.allocate(type.size,this.types.align(type),where);}
   sym.pending=false;return;
  }
  if(here)fail(`«${name}» ya estaba definido`,at);
  if(this.eat('=')){
   const list=[];
   // The name exists already while its first value is read.
   if(type.size!==null){const sym=this.put(name,{kind:'var',name,type,off:this.local(type)});this.initial(type,list);this.start(sym.off,type,list,at);}
   else{const q=this.initial(type,list),sym=this.put(name,{kind:'var',name,type:q,off:this.local(q)});this.start(sym.off,q,list,at);}return;
  }
  if(type.size===null)fail(`Falta el tamaño de «${name}»`,at);this.put(name,{kind:'var',name,type,off:this.local(type)});
 }
 local(type){const f=this.fn;if(!f){fail('Eso solo se puede hacer dentro de una función',this.peek());}const n=this.types.align(type);f.top=Math.ceil(f.top/n)*n;const off=f.top;f.top+=type.size;f.fn.frame=Math.max(f.fn.frame,f.top);return off;}
 /** Fills a local variable with its first values. */
 start(off,type,list,at){
  this.line=at?.line;const whole=type.k==='a'||type.k==='s';if(!whole){const [i]=list;this.value(i.e);this.store({mode:LOCAL,at:off},type,false,type.volatile);return;}
  if(list.length===1&&!list[0].bytes&&list[0].type.k==='s'&&list[0].type.size===type.size){this.emit(OP.LEA,off);this.value(list[0].e);this.emit(OP.COPY,type.size);return;}
  // Only the last value that is given to a place counts.
  const long=i=>i.bytes?.length??i.type.size,covers=(j,i)=>j.width!==undefined?i.width!==undefined&&i.off===j.off&&i.bit===j.bit&&i.width===j.width:j.off<=i.off&&j.off+long(j)>=i.off+long(i),meet=(i,j)=>i.off<j.off+long(j)&&j.off<i.off+long(i);
  list=list.filter((i,k)=>!list.some((j,n)=>n>k&&covers(j,i)));
  // What is constant comes from one copy; the rest is written on top.
  const fixed=list.filter((i,k)=>(i.bytes||this.decay(i.e).op==='num'&&i.width===undefined)&&!list.some((j,n)=>n<k&&!j.bytes&&(j.width!==undefined||this.decay(j.e).op!=='num')&&meet(i,j))),image=new Uint8Array(type.size);let some=false;for(const i of fixed){const b=i.bytes||this.bytes(this.decay(i.e).v,i.type);b.forEach((v,k)=>{image[i.off+k]=v;if(v)some=true;});}
  if(some&&type.size>this.types.sizes.pointer*2){const place=this.image(image);this.emit(OP.LEA,off);this.push(place);this.emit(OP.COPY,type.size);}else{this.emit(OP.LEA,off);this.emit(OP.ZERO,type.size);if(some)for(const i of fixed)for(let k=0;k<(i.bytes?.length??0)||k===0&&!i.bytes;k++){if(i.bytes){if(i.bytes[k]||fixed.some(j=>j!==i&&meet(i,j))){this.push(i.bytes[k]);this.store({mode:LOCAL,at:off+i.off+k},this.types.uchar,false);}}else if(Number(this.decay(i.e).v)||fixed.some(j=>j!==i&&meet(i,j))){this.value(i.e);this.store({mode:LOCAL,at:off+i.off},i.type,false);}}}
  for(const i of list)if(!fixed.includes(i)){if(i.bytes){for(let k=0;k<i.bytes.length;k++){this.push(i.bytes[k]);this.store({mode:LOCAL,at:off+i.off+k},this.types.uchar,false);}}else if(i.type.k==='s'){this.emit(OP.LEA,off+i.off);this.value(i.e);this.emit(OP.COPY,i.type.size);}else if(i.width!==undefined){this.emit(OP.LEA,off+i.off);this.value(i.e);this.bits(OP.STBF,i,false);}else{this.value(i.e);this.store({mode:LOCAL,at:off+i.off},i.type,false);}}
 }
 image(bytes){const at=this.allocate(bytes.length,this.types.aligned?8:1,'data');this.writes.push({where:'data',at,bytes:[...bytes]});return at;}
 body(f,type,names){
  if(f.entry>=0)fail(`«${f.name}» ya estaba definida`,f.at);f.type=type;this.scopes[0].get(f.name).type=type;f.native=false;f.entry=this.op.length;f.frame=0;f.at=this.peek();this.fn={fn:f,name:f.name,top:0,labels:new Map(),gotos:[],ret:type.ret};this.scopes.push(new Map());this.tags.push(new Map());this.line=f.at.line;
  if(type.ret.k==='s')this.fn.into=this.local(this.types.pointer(type.ret));
  const params=type.params.map((t,i)=>{const n=names?.[i],off=this.local(t);if(n)this.put(n,{kind:'var',name:n,type:t,off});return {t,off};});
  for(const {t,off}of [...params].reverse()){if(t.k==='s'){this.emit(OP.LEA,off);this.emit(OP.SWAP);this.emit(OP.COPY,t.size);}else this.store({mode:LOCAL,at:off},t,false);}if(type.ret.k==='s')this.store({mode:LOCAL,at:this.fn.into},this.types.pointer(type.ret),false);
  this.take();this.block();if(type.ret.k!=='v'&&type.ret.k!=='s')this.push(type.ret.k==='i'&&isWide(type.ret)?0n:0);this.emit(OP.RET);
  for(const g of this.fn.gotos){const to=this.fn.labels.get(g.name);if(to===undefined)fail(`No existe la etiqueta «${g.name}»`,g.at);this.a[g.from]=to;}
  this.scopes.pop();this.tags.pop();this.fn=null;
 }

 // ---- Writing instructions ----
 emit(op,a=0,b=0,more){this.op.push(op);this.a.push(a);this.b.push(b);this.cost.push(this.target.cost(op,a,b,more));this.lines.push(this.line||1);return this.op.length-1;}
 keep(v){let i=this.pool.length;if(typeof v!=='object'){const n=this.pool.indexOf(v);if(n>=0)return n;}this.pool.push(v);return i;}
 push(v){if(typeof v==='number'&&Number.isInteger(v)&&Math.abs(v)<2**31&&!Object.is(v,-0))this.emit(OP.PUSH,v);else this.emit(OP.PUSHK,this.keep(v));}
 patch(list,to=this.op.length){for(const i of list)this.a[i]=to;}
 /** Where something is, leaving its address on the stack when it is not known. */
 place(e){const p=this.address(e);if(p.op==='num')return {mode:FIXED,at:p.v};if(p.op==='lea')return {mode:LOCAL,at:p.off};this.value(p);return {mode:STACK,at:0};}
 load(q,type,volatile=type.volatile){this.emit(q.mode===LOCAL?OP.LDL:q.mode===FIXED?OP.LDA:OP.LD,q.at,kindOf(type),{volatile});}
 store(q,type,keep,volatile=type.volatile){this.emit(q.mode===LOCAL?OP.STL:q.mode===FIXED?OP.STA:OP.ST,q.at,kindOf(type)|(keep?16:0),{volatile});}
 bits(op,f,keep){this.emit(op,this.keep({kind:f.kind,bit:f.bit,width:f.width,signed:!f.type.u,wide:isWide(f.type)}),keep==='old'?48:keep?16:0);}
 /** Leaves the value of an expression on the stack; that of a structure is where it is. */
 value(e){
  if(e.at?.line&&!e.at.header)this.line=e.at.line;
  switch(e.op){
   case 'num':this.push(e.v);return;case 'lea':this.emit(OP.LEA,e.off);return;case 'late':{const i=this.emit(OP.PUSH,0);this.late.push(()=>{this.a[i]=e.sym.at+e.by;});return;}case 'plus':this.value(e.of);this.emit(OP.PLUS,e.by,classOf(e.type));return;case 'as':this.value(e.of);return;
   case 'trim':{const c=classOf(e.to),{bits,u,size}=e.to,by=v=>({op:'num',v:size===8?BigInt(v):v});this.value(e.of);if(u){const all=(1n<<BigInt(bits))-1n,mask=size===8?all:Number(all);this.push(mask);this.arithmetic('&',c,by(mask));}else for(const o of ['<<','>>']){this.push(size*8-bits);this.arithmetic(o,c,{op:'num',v:size*8-bits});}return;}
   case 'made':this.start(e.of.off,e.of.type,e.of.list,e.at);this.emit(OP.LEA,e.of.off);return;
   case 'var':case '*':case 'str':case 'lit':
    if(e.type.k==='s'){this.value(this.address(e));return;}if(e.type.k==='a'||e.type.k==='fn'){this.value(this.decay(e));return;}this.load(this.place(e),e.type);return;
   case '.':if(e.type.k==='s'){this.value(this.address(e));return;}if(e.type.k==='a'){this.value(this.decay(e));return;}if(e.field.width!==undefined){this.value(this.shift(this.address(e.of),e.field.off,this.types.pointer(e.type)));this.bits(OP.LDBF,e.field);return;}this.load(this.place(e),e.type);return;
   case 'fn':this.value(this.decay(e));return;
   case 'cast':{if(e.type.k==='v'){this.effect(e.of);return;}
    // Only the low byte of the result is wanted: the chip does not work out the other one.
    const old=this.narrow;this.narrow=e.type.k==='i'&&e.type.size===1&&e.of.type.k==='i'&&(old||['bin','neg'].includes(e.of.op)&&!['/','%','>>'].includes(e.of.o));this.value(e.of);this.narrow=old;this.emit(OP.CAST,classOf(e.of.type),classOf(e.type));return;}
   case 'bin':{const old=this.narrow;if(['/','%','>>'].includes(e.o))this.narrow=false;this.value(e.a);this.value(e.b);this.arithmetic(e.o,classOf(e.type),e.b);this.narrow=old;return;}
   case 'cmp':{const old=this.narrow;this.narrow=false;this.value(e.a);this.value(e.b);this.emit(COMPARE[e.o],classOf(e.a.type),0,{by:e.b.op==='num'?Number(e.b.v):null,small:e.a.op==='cast'&&e.a.of.type.size===1});this.narrow=old;return;}
   case '!':this.value(e.of);this.emit(OP.LNOT);return;case 'neg':this.value(e.of);this.emit(e.o==='-'?OP.NEG:OP.NOT,classOf(e.type));return;
   case '&&':case '||':{const no=this.branch(e,false);this.push(1);const end=[this.emit(OP.JMP)];this.patch(no);this.push(0);this.patch(end);return;}
   case '?':{const no=this.branch(e.test,false);if(e.type.k==='v')this.effect(e.a);else this.value(e.a);const end=[this.emit(OP.JMP)];this.patch(no);if(e.type.k==='v')this.effect(e.b);else this.value(e.b);this.patch(end);return;}
   // The first side is worked out once: its value is kept while it is looked at.
   case '?:':{const from=classOf(e.of.type),to=classOf(e.type);this.value(e.of);this.emit(OP.DUP);const yes=[this.emit(OP.JNZ)];this.emit(OP.POP);this.value(e.b);const end=[this.emit(OP.JMP)];this.patch(yes);if(from!==to)this.emit(OP.CAST,from,to);this.patch(end);return;}
   case ',':this.effect(e.a);this.value(e.b);return;
   case '=':this.assigned(e,true);return;case 'op=':this.compound(e,true);return;case 'step':this.stepped(e,true);return;
   case 'call':this.called(e);return;
   case 'va':this.emit(OP.VA);return;case 'arg':this.value(e.of);this.emit(OP.ARG,classOf(e.type));return;
   case 'code':e.emit(this);return;
  }
  fail('Expresión inesperada',e.at);
 }
 arithmetic(o,c,b=null){const by=b?.op==='num'?Number(b.v):null;this.emit(ARITHMETIC[o],c,(o==='<<'||o==='>>')&&by===null?this.target.perBit?.(c)??0:0,{by,narrow:this.narrow});}
 /** The same without keeping its value. */
 effect(e){
  if(e.at?.line&&!e.at.header)this.line=e.at.line;
  switch(e.op){
   case '=':this.assigned(e,false);return;case 'op=':this.compound(e,false);return;case 'step':this.stepped(e,false);return;case ',':this.effect(e.a);this.effect(e.b);return;
   case 'cast':if(e.type.k==='v'){this.effect(e.of);return;}this.effect(e.of);return;case 'num':case 'lea':case 'str':case 'fn':return;case 'var':if(!e.type.volatile)return;break;
   case '?':{const no=this.branch(e.test,false);this.effect(e.a);const end=[this.emit(OP.JMP)];this.patch(no);this.effect(e.b);this.patch(end);return;}
   case '?:':{const yes=this.branch(e.of,true);this.effect(e.b);this.patch(yes);return;}
   case '&&':case '||':{const skip=this.branch(e.a,e.o==='||'||e.op==='||');this.effect(e.b);this.patch(skip);return;}
   case 'call':this.called(e);if(e.type.k!=='v')this.emit(OP.POP);return;
   case 'code':e.emit(this);if(e.type.k!=='v')this.emit(OP.POP);return;
  }
  this.value(e);this.emit(OP.POP);
 }
 assigned(e,keep){
  const {a,b}=e;if(a.type.k==='s'){this.value(this.address(a));this.value(b);this.emit(OP.COPY,a.type.size,keep?1:0);return;}
  if(a.op==='.'&&a.field.width!==undefined){this.value(this.shift(this.address(a.of),a.field.off,this.types.pointer(a.type)));this.value(b);this.bits(OP.STBF,a.field,keep);return;}
  const q=this.place(a);this.value(b);this.store(q,a.type,keep);
 }
 compound(e,keep){
  const {a,b,o,work}=e,c=classOf(work),own=classOf(a.type);
  if(a.op==='.'&&a.field.width!==undefined){const at=this.shift(this.address(a.of),a.field.off,this.types.pointer(a.type));this.value(at);this.emit(OP.DUP);this.bits(OP.LDBF,a.field);if(own!==c)this.emit(OP.CAST,own,c);this.value(b);this.arithmetic(o,c,b);if(own!==c)this.emit(OP.CAST,c,own);this.bits(OP.STBF,a.field,keep);return;}
  const q=this.place(a),old=this.narrow;this.narrow=a.type.k==='i'&&a.type.size===1&&!['/','%','>>'].includes(o);
  // One bit of a low register: the chip changes it alone, with one instruction.
  if(q.mode===FIXED&&!keep&&this.target.oneBit?.(q.at)&&a.type.size===1&&b.op==='num'){const v=Number(b.v)&255;if(o==='|'&&v&&!(v&v-1)){this.emit(OP.SBI,q.at,v);return;}if(o==='&'&&~v&255&&!((~v&255)&(~v&255)-1)){this.emit(OP.CBI,q.at,~v&255);return;}}
  if(q.mode===STACK)this.emit(OP.DUP);this.load(q,a.type);if(own!==c)this.emit(OP.CAST,own,c);this.value(b);this.arithmetic(o,c,b);this.narrow=old;if(own!==c)this.emit(OP.CAST,c,own);this.store(q,a.type,keep);
 }
 stepped(e,keep){
  const {of,by,post}=e;if(of.op==='.'&&of.field.width!==undefined){const work=this.types.common(this.decay(of).type,this.types.int);this.compound({a:of,b:this.cast(this.int(by,e.at),work),o:'+',work},keep&&post?'old':keep);return;}
  this.value(this.address(of));this.emit(OP.INC,by,kindOf(of.type)|(keep?16:0)|(post?32:0)|(of.type.bool?64:0),{volatile:of.type.volatile,local:this.address(of).op==='lea'});
 }
 called(e){
  const {f,args}=e;if(e.type.k==='s')this.emit(OP.LEA,e.off);const n=args.length+(e.type.k==='s'?1:0);
  // Some compilers work the arguments out from the last one: it shows when more than one of them does something.
  if(this.target.lastFirst&&args.filter(a=>this.acts(a)).length>1){for(const a of [...args].reverse())this.value(a);this.emit(OP.TURN,args.length);}else for(const a of args)this.value(a);
  if(f.op==='num'&&f.fn){if(f.fn.native||f.fn.entry<0&&this.target.natives.has(f.fn.name))this.native(f.fn.name,e.type,n);else this.emit(OP.CALL,f.fn.index,n);}
  else{this.value(f);this.emit(OP.CALLI,0,n);}
  if(e.type.k==='s')this.emit(OP.LEA,e.off);
 }
 native(name,type,n){
  let i=this.natives.indexOf(name);if(i<0)i=this.natives.push(name)-1;this.emit(OP.NATIVE,i,n|(type.k==='v'?0:64));if(isScalar(type)&&!isPointer(type)){const c=classOf(type);if(c!==CLASS.f64){this.emit(OP.CAST,CLASS.f64,c);this.cost[this.cost.length-1]=0;}}
 }
 /** Whether working out an expression changes something, or depends on when it is done. */
 acts(e){return !!e&&typeof e==='object'&&(['=','op=','step','call','code','arg'].includes(e.op)||!!e.type?.volatile||[e.a,e.b,e.of,e.test].some(q=>q&&this.acts(q)));}
 /** Jumps when an expression is true, or false. Returns what has to be patched with the place to go. */
 branch(e,when){
  e=this.decay(e);if(e.op==='num')return holds(e.v)===when?[this.emit(OP.JMP)]:[];if(e.op==='!')return this.branch(e.of,!when);
  if(e.op==='&&'||e.op==='||'){if((e.op==='||')===when)return [...this.branch(e.a,when),...this.branch(e.b,when)];const skip=this.branch(e.a,!when),list=this.branch(e.b,when);this.patch(skip);return list;}
  this.value(e);return [this.emit(when?OP.JNZ:OP.JZ)];
 }

 // ---- Statements ----
 block(){const top=this.fn.top;this.scopes.push(new Map());this.tags.push(new Map());while(!this.eat('}')){if(this.peek().k==='end')fail('Falta cerrar una llave',this.peek());if(this.isType()&&!this.is(':',1))this.declaration();else this.statement();}this.scopes.pop();this.tags.pop();this.fn.top=top;}
 loop(body,again){this.breaks.push([]);this.continues.push([]);body();const list=this.continues.pop();this.patch(list);again?.();const out=this.breaks.pop();return out;}
 statement(){
  const t=this.peek();if(!t.header)this.line=t.line;
  if(t.k==='op'){if(t.v==='{'){this.take();this.block();return;}if(t.v===';'){this.take();return;}}
  if(t.k==='id'){
   switch(t.v){
    case 'if':{this.take();this.expect('(');const no=this.branch(this.truth(this.expression()),false);this.expect(')');this.statement();if(this.eat('else')){const end=[this.emit(OP.JMP)];this.patch(no);this.statement();this.patch(end);}else this.patch(no);return;}
    case 'while':{this.take();this.expect('(');const from=this.op.length,no=this.branch(this.truth(this.expression()),false);this.expect(')');const out=this.loop(()=>this.statement(),()=>{this.a[this.emit(OP.JMP)]=from;});this.patch(no);this.patch(out);return;}
    case 'do':{this.take();const from=this.op.length;const out=this.loop(()=>this.statement(),()=>{this.expect('while');this.expect('(');const again=this.branch(this.truth(this.expression()),true);this.expect(')');this.expect(';');this.patch(again,from);});this.patch(out);return;}
    case 'for':{
     this.take();this.expect('(');const top=this.fn.top;this.scopes.push(new Map());this.tags.push(new Map());if(!this.eat(';')){if(this.isType())this.declaration();else{this.effect(this.expression());this.expect(';');}}
     const from=this.op.length,no=this.is(';')?[]:this.branch(this.truth(this.expression()),false);this.expect(';');const step=this.is(')')?null:this.expression();this.expect(')');
     const out=this.loop(()=>this.statement(),()=>{if(step)this.effect(step);this.a[this.emit(OP.JMP)]=from;});this.patch(no);this.patch(out);this.scopes.pop();this.tags.pop();this.fn.top=top;return;}
    case 'switch':{this.take();this.expect('(');let e=this.decay(this.expression());this.expect(')');if(!isInt(e.type))fail('switch necesita un entero',t);e=this.cast(e,this.types.promote(e.type));this.value(e);const table={one:new Map(),spans:[]},i=this.emit(OP.SWITCH,this.keep(table));this.switches.push({...table,other:null,as:classOf(e.type)});this.breaks.push([]);this.statement();const s=this.switches.pop();this.b[i]=s.other??this.op.length;this.patch(this.breaks.pop());return;}
    case 'case':{this.take();const s=this.switches.at(-1);if(!s)fail('case fuera de un switch',t);
     const read=()=>{const q=this.conditional(),v=this.constant(q);if(!isInt(q.type))fail('El valor de un case tiene que ser entero',t);return convert(v,classOf(q.type),s.as);},from=read(),to=this.eat('...')?read():from;this.expect(':');
     for(const k of [...s.one.keys(),...s.spans.flatMap(q=>q.slice(0,2)),from])if(k>=from&&k<=to&&(s.one.has(k)||s.spans.some(q=>k>=q[0]&&k<=q[1])))fail(`El caso ${k} está repetido`,t);
     if(from===to)s.one.set(from,this.op.length);else if(from<to)s.spans.push([from,to,this.op.length]);if(!this.is('}'))this.statementOrDeclaration();return;}
    case 'default':{this.take();const s=this.switches.at(-1);if(!s)fail('default fuera de un switch',t);if(s.other!==null)fail('default está repetido',t);this.expect(':');s.other=this.op.length;if(!this.is('}'))this.statementOrDeclaration();return;}
    case 'break':this.take();this.expect(';');if(!this.breaks.length)fail('break fuera de un ciclo',t);this.breaks.at(-1).push(this.emit(OP.JMP));return;
    case 'continue':this.take();this.expect(';');if(!this.continues.length)fail('continue fuera de un ciclo',t);this.continues.at(-1).push(this.emit(OP.JMP));return;
    case 'return':{this.take();const {ret}=this.fn;if(this.eat(';')){if(ret.k!=='v'&&ret.k!=='s')this.push(isWide(ret)?0n:0);this.emit(OP.RET);return;}const e=this.expression();this.expect(';');if(ret.k==='v'){if(this.decay(e).type.k!=='v')fail(`«${this.fn.name}» es void: no puede devolver un valor`,t);this.effect(e);}else if(ret.k==='s'){this.load({mode:LOCAL,at:this.fn.into},this.types.pointer(ret));this.value(this.cast(e,ret));this.emit(OP.COPY,ret.size);}else this.value(this.cast(e,ret,false));this.emit(OP.RET);return;}
    case 'goto':{this.take();const n=this.name();this.expect(';');this.fn.gotos.push({name:n.v,from:this.emit(OP.JMP),at:n});return;}
    case 'asm':case '__asm__':case '__asm':this.assembler();return;
   }
   if(this.is(':',1)&&!KEYWORDS.has(t.v)){this.take();this.take();if(this.fn.labels.has(t.v))fail(`La etiqueta «${t.v}» está repetida`,t);this.fn.labels.set(t.v,this.op.length);if(!this.is('}'))this.statementOrDeclaration();return;}
  }
  const e=this.expression();this.expect(';',' al final de la instrucción');this.effect(e);
 }
 statementOrDeclaration(){if(this.isType()&&!this.is(':',1))this.declaration();else this.statement();}
 // A few instructions of the chip can be written in the middle: those that only let time go by or change one flag.
 assembler(){
  const at=this.take();while(['volatile','__volatile__','inline','goto'].includes(this.peek().v))this.take();this.expect('(');let text='';while(this.peek().k==='str')text+=String.fromCharCode(...this.take().v);let level=1;while(level){const t=this.take();if(t.k==='end')fail('Falta cerrar asm',at);if(t.v==='('&&t.k==='op')level++;else if(t.v===')'&&t.k==='op')level--;}this.expect(';');
  for(const line of text.split(/[\n;]/).map(q=>q.replace(/\/\/.*$/,'').trim()).filter(Boolean)){const e=this.target.assembler?.(this,line.toLowerCase(),at);if(!e)fail(`«${line}» no se puede usar dentro de C: para ensamblador, elegí ese lenguaje en el editor`,at);this.effect(e);}
 }

 // ---- The whole ----
 read(tokens=null){if(tokens){this.t=tokens;this.p=0;this.end={k:'end',v:'el final del programa',line:tokens.at(-1)?.line??1};}while(this.peek().k!=='end'){if(this.eat(';'))continue;if(this.is('asm')||this.is('__asm__')){this.take();this.expect('(');while(!this.eat(')'))this.take();this.expect(';');continue;}this.declaration();}}
 /** Functions that are used and nobody wrote: the library may have them in C. */
 missing(){return this.functions.filter(f=>f.used&&f.entry<0&&!f.native&&!this.target.natives.has(f.name));}
 finish(){
  for(const f of this.missing())fail(`Falta la función «${f.name}»: está declarada y se usa, pero nadie la escribió`,f.used);
  for(const [name,s]of this.scopes[0])if(s.kind==='var'&&s.pending&&s.used)fail(`«${name}» está declarada con extern y nadie la define`,s.line);
  for(const settle of this.late)settle();
  // Whoever points to a function of the machine finds a small one that calls it.
  for(const f of this.functions)if(f.pointed&&f.entry<0&&f.type.ret.k!=='s'){this.line=f.used?.line;f.entry=this.op.length;this.native(f.name,f.type.ret,f.type.params.length|(f.type.more?128:0));this.emit(OP.RET);}
  return {op:Uint8Array.from(this.op),a:Int32Array.from(this.a),b:Int32Array.from(this.b),cost:Float64Array.from(this.cost),lines:Uint32Array.from(this.lines),pool:this.pool,types32:this.types.aligned&&this.types.sizes.int===4,functions:this.functions.map(f=>({name:f.name,entry:f.entry,frame:this.types.aligned?Math.ceil(f.frame/8)*8:f.frame,params:f.type.params.length+(f.type.ret.k==='s'?1:0),more:f.type.more,returns:f.type.ret.k!=='v'&&f.type.ret.k!=='s'})),natives:this.natives,writes:this.writes,memory:this.memory,warnings:this.warnings,symbols:new Map([...this.scopes[0]].filter(([,s])=>s.kind==='var'&&s.at!==undefined).map(([name,s])=>[name,{at:s.at,type:s.type,where:s.where||'data'}]))};
 }
}
export {CLASS};
