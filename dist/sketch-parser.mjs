// From the text of a sketch to its tree. It covers the part of C++ that Arduino sketches use: functions,
// arrays of one and two dimensions, structures of data, enumerations, String and the preprocessor.
import {counted,truth,wide} from './c/tokens.mjs';
import {sketchLibraries} from './sketch-library.mjs';

export function fail(message,line=1){const e=new Error(`${message} (línea ${line})`);e.line=line;throw e;}

const BASE_TYPES=new Set(['auto','void','int','float','double','bool','byte','char','String','uint8_t','uint16_t','uint32_t','uint64_t','int8_t','int16_t','int32_t','int64_t','hw_timer_t']);
const LENGTHS=new Set(['unsigned','signed','long','short']);
// These are types only where a type fits; a sketch may also use the word for a variable.
const SOFT_TYPES={boolean:'bool',word:'uint16_t',size_t:'unsigned_int',uint:'unsigned_int',ulong:'uint32_t',uint_fast8_t:'uint8_t',int_fast8_t:'int8_t'};
const QUALIFIERS=new Set(['const','constexpr','volatile','static','inline','extern','register','IRAM_ATTR','ICACHE_RAM_ATTR','PROGMEM']);
const KEYWORDS=new Set(['if','else','while','do','for','switch','case','default','break','continue','return','struct','enum','class','typedef','using','template','new','delete','goto','sizeof','this','union','__proto__','prototype','constructor']);
// Headers that come with the core: everything they declare is always available.
const CORE_HEADERS=/^(Arduino|WProgram|Print|WString|pins_arduino|binary|stdio|stdlib|string|math|stdint|stdbool|stddef|inttypes|limits|float|ctype|avr\/\w+|util\/delay|cmath|cstdio|cstdlib|cstring|cstdint)(\.h)?$/;
const OPERATORS=['::','->','<<=','>>=','++','--','+=','-=','*=','/=','%=','==','!=','<=','>=','&&','||','<<','>>','&=','|=','^=','##'];
const MAX_TOKENS=40000;
const isText=type=>type==='string'||type==='cstring'; // String and char*

// ---- Text to tokens -----------------------------------------------------------------------------
// Comments become blanks, so that everything keeps its line.
function uncomment(source){
 let out='',i=0;
 while(i<source.length){
  const c=source[i];
  if(c==='"'||c==="'"){
   out+=source[i++];
   while(i<source.length){const k=source[i++];out+=k;if(k==='\\'&&i<source.length)out+=source[i++];else if(k===c||k==='\n')break;}
   continue;
  }
  if(source.startsWith('//',i)){while(i<source.length&&source[i]!=='\n')i++;continue;}
  if(source.startsWith('/*',i)){
   const end=source.indexOf('*/',i+2);
   if(end<0)fail('Comentario sin cerrar',(source.slice(0,i).match(/\n/g)||[]).length+1);
   out+=source.slice(i,end+2).replace(/[^\n]/g,' ');i=end+2;continue;
  }
  out+=c;i++;
 }
 return out;
}
// A backslash at the end joins a line with the next one.
function logicalLines(source){
 const lines=uncomment(source.replace(/\r/g,'')).split('\n'),out=[];
 for(let i=0;i<lines.length;i++){
  const line=i+1;let text=lines[i];
  while(/\\\s*$/.test(text)&&i+1<lines.length)text=text.replace(/\\\s*$/,' ')+lines[++i];
  out.push({text,line});
 }
 return out;
}
const ESCAPES={n:'\n',r:'\r',t:'\t','0':'\0',a:'\x07',b:'\b',f:'\f',v:'\v','\\':'\\','"':'"',"'":"'",'?':'?'};
function quoted(source,start,line){
 const quote=source[start];let i=start+1,v='';
 for(;;){
  if(i>=source.length)fail('Cadena sin cerrar',line);
  let c=source[i++];
  if(c===quote)break;
  if(c==='\\'){
   const code=/^(?:x([\da-fA-F]{1,2})|([0-7]{1,3}))/.exec(source.slice(i,i+3));
   if(code){v+=String.fromCharCode(parseInt(code[1]??code[2],code[1]?16:8));i+=code[0].length;continue;}
   c=source[i++];if(!Object.hasOwn(ESCAPES,c))fail('Escape de cadena no compatible',line);c=ESCAPES[c];
  }
  v+=c;
 }
 if(quote==="'"&&v.length!==1)fail('Un char debe tener un carácter',line);
 return {token:{kind:'literal',v:quote==="'"?v.charCodeAt(0):v,type:quote==="'"?'char':'cstring',line},next:i};
}
const NUMBER=/^(?:0[xX][\da-fA-F]+|0[bB][01]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(?:[uUlLfF]+)?/;
function number(raw,line){
 const base=/^0[xXbB]/.test(raw),digits=raw.replace(base?/[uUlL]+$/:/[uUlLfF]+$/,''),suffix=raw.slice(digits.length),floating=!base&&(/[.eE]/.test(digits)||/[fF]/.test(suffix));
 const octal=!base&&!floating&&/^0[0-7]+$/.test(digits),v=octal?parseInt(digits,8):Number(digits);
 if(!Number.isFinite(v))fail('Número no finito',line);
 const wide=/[lL]{2}/.test(suffix);
 if(!floating&&!wide&&v>4294967295)fail('Literal entero fuera del rango de 32 bits',line);
 const type=floating?(/[fF]/.test(suffix)?'float':'double'):wide?(/[uU]/.test(suffix)?'uint64_t':'int64_t'):/[uU]/.test(suffix)?(/[lL]/.test(suffix)||v>65535?'uint32_t':'unsigned_int'):/[lL]/.test(suffix)?'int32_t':v>2147483647?'uint32_t':base&&v>=32768&&v<=65535?'hex_int':'int';
 return {kind:'literal',v,type,line,...(/[uU]/.test(suffix)?{plain:true}:{})};
}
function tokenize(source,line){
 const out=[];let i=0;
 while(i<source.length){
  const c=source[i];
  if(/\s/.test(c)){i++;continue;}
  if(c==='"'||c==="'"){const {token,next}=quoted(source,i,line);out.push(token);i=next;continue;}
  const rest=source.slice(i);let m=NUMBER.exec(rest);
  if(m){out.push(number(m[0],line));i+=m[0].length;continue;}
  m=/^[A-Za-z_]\w*/.exec(rest);
  if(m){
   // B00101100, the binary constants of the Arduino core.
   out.push(/^B[01]{1,8}$/.test(m[0])?{kind:'literal',v:parseInt(m[0].slice(1),2),type:'int',line}:{kind:'id',v:m[0],line});i+=m[0].length;continue;
  }
  const op=OPERATORS.find(x=>rest.startsWith(x))||c;
  if(!'{}()[];,?:.+-*/%=!~<>|&^#'.includes(op[0]))fail(`Carácter no compatible: ${c}`,line);
  out.push({kind:'op',v:op==='::'||op==='->'?'.':op,line});i+=op.length;
 }
 return out;
}

// ---- Preprocessor -------------------------------------------------------------------------------
// Replaces the names given with #define, with their arguments. A name is not replaced inside itself.
function expand(tokens,macros,hidden=new Set()){
 const out=[];
 for(let i=0;i<tokens.length;i++){
  const t=tokens[i],m=t.kind==='id'&&!hidden.has(t.v)?macros.get(t.v):undefined;
  if(!m){out.push(t);continue;}
  let body=m.body;
  if(m.params){
   if(tokens[i+1]?.kind!=='op'||tokens[i+1].v!=='('){out.push(t);continue;}
   const args=[[]];let level=0,k=i+1;
   for(;;k++){
    const q=tokens[k];if(!q)fail(`Falta cerrar el paréntesis de ${t.v}`,t.line);
    if(q.kind==='op'){
     if('([{'.includes(q.v)){if(level++)args.at(-1).push(q);continue;}
     if(')]}'.includes(q.v)){if(!--level)break;args.at(-1).push(q);continue;}
     if(q.v===','&&level===1){args.push([]);continue;}
    }
    args.at(-1).push(q);
   }
   i=k;
   if(args.length===1&&!args[0].length&&!m.params.length)args.length=0;
   if(args.length!==m.params.length)fail(`Cantidad de argumentos incorrecta en ${t.v}`,t.line);
   body=body.flatMap(q=>{const at=q.kind==='id'?m.params.indexOf(q.v):-1;return at<0?[q]:expand(args[at],macros,hidden);});
  }
  for(const q of expand(body.map(q=>({...q,line:t.line})),macros,new Set([...hidden,t.v])))out.push(q);
  if(out.length>MAX_TOKENS)fail('El sketch supera el límite de tokens',t.line);
 }
 return out;
}
// The value of the condition of an #if. Unknown names count as zero, as in C.
function condition(tokens,macros,line){
 const known=[];
 for(let i=0;i<tokens.length;i++){
  const t=tokens[i];
  if(t.kind!=='id'||t.v!=='defined'){known.push(t);continue;}
  const wrapped=tokens[i+1]?.v==='(',name=tokens[i+(wrapped?2:1)];
  if(name?.kind!=='id')fail('Condición de #if no compatible',line);
  known.push({kind:'literal',v:macros.has(name.v)?1:0,type:'int',line});i+=wrapped?3:1;
 }
 const list=expand(known,macros);if(!list.length)fail('Falta la condición de #if',line);
 // Whole numbers of 64 bits, as in every compiler. What is not looked at, as what comes after a false &&, may be wrong.
 const value=(e,dead=false)=>{
  switch(e.kind){
   case 'literal':if(typeof e.v==='number'&&!Number.isInteger(e.v))fail('Un #if solo compara números enteros',line);return wide(typeof e.v==='number'?BigInt(e.v):0n,/^(?:unsigned|uint64)/.test(e.type)||e.type==='uint32_t'&&!!e.plain);case 'var':case 'call':return wide(e.kind==='var'&&e.name==='true'?1n:0n);
   case 'conditional':{const yes=value(e.condition)[0],a=value(e.yes,!yes||dead),b=value(e.no,!!yes||dead);return wide((yes?a:b)[0],a[1]||b[1]);}
   case 'unary':{const [v,u]=value(e.arg,dead);return e.op==='!'?truth(!v):wide(e.op==='-'?-v:e.op==='~'?~v:v,u);}
   case 'binary':{const a=value(e.left,dead);if(e.op==='&&'||e.op==='||'){const known=!!a[0]===(e.op==='||'),b=value(e.right,known||dead);return truth(known?a[0]:b[0]);}
    const b=value(e.right,dead),v=counted(e.op,a,b);if(v)return v;if(v===null)return dead?wide(0n):fail('División por cero en el #if',line);}
  }
  fail('Condición de #if no compatible',line);
 };
 return value(parse([...list,{kind:'end',v:'<eof>',line}],{only:'expression'}))[0]!==0n;
}
/** Tokens of a sketch with its directives already applied. Adds to `modules` the libraries that it includes. */
export function preprocess(source,{libraries=[],modules=new Set(),defines={},macros=new Map(),active=new Set(),loaded=new Set()}={}){
 for(const [name,v]of Object.entries(defines))macros.set(name,{params:null,body:[{kind:'literal',v,type:'int',line:1}]});
 const out=[],levels=[];let pending=[];
 const flush=()=>{for(const t of expand(pending,macros))out.push(t);pending=[];if(out.length>MAX_TOKENS)fail('El sketch supera el límite de tokens',out.at(-1).line);};
 const on=()=>levels.every(l=>l.on);
 for(const {text,line}of logicalLines(source)){
  const m=/^\s*#\s*(\w*)\s*(.*?)\s*$/.exec(text);
  if(!m){if(on())for(const t of tokenize(text,line))pending.push(t);if(pending.length>MAX_TOKENS)fail('El sketch supera el límite de tokens',line);continue;}
  const [,name,rest]=m;
  if(name==='ifdef'||name==='ifndef'||name==='if'){
   if(name!=='if'&&!/^[A-Za-z_]\w*/.test(rest))fail(`Falta el nombre en #${name}`,line);
   flush();const outer=on(),yes=outer&&(name==='if'?condition(tokenize(rest,line),macros,line):macros.has(/^\w+/.exec(rest)[0])===(name==='ifdef'));
   levels.push({on:yes,done:yes||!outer,line});continue;
  }
  if(name==='elif'||name==='else'||name==='endif'){
   const l=levels.at(-1);if(!l||l.last&&name!=='endif')fail(`#${name} sin #if`,line);
   if(name==='endif'){levels.pop();continue;}
   flush();
   if(name==='else'){l.on=!l.done;l.last=true;}
   else{l.on=false;if(!l.done)l.on=condition(tokenize(rest,line),macros,line);}
   l.done||=l.on;continue;
  }
  if(!on())continue;
  if(name==='define'){
   const d=/^([A-Za-z_]\w*)(\(([^)]*)\))?\s*(.*)$/.exec(rest);if(!d||d[2]===undefined&&rest[d[1].length]==='(')fail('Directiva #define no compatible',line);
   const params=d[2]===undefined?null:d[3].split(',').map(x=>x.trim()).filter(Boolean),body=tokenize(d[4],line);
   if(params?.some(x=>!/^[A-Za-z_]\w*$/.test(x))||body.some(t=>t.kind==='op'&&t.v[0]==='#'))fail('Directiva #define no compatible: # y ## no están disponibles',line);
   flush();macros.set(d[1],{params,body});continue;
  }
  if(name==='undef'){flush();macros.delete(rest);continue;}
  if(name==='error')fail(rest.replace(/^"|"$/g,'')||'#error',line);
  if(name==='pragma'||name==='warning'||name==='line'||name==='')continue;
  const inc=name==='include'?/^[<"]([A-Za-z0-9_./-]+)[>"]$/.exec(rest):null;
  if(!inc)fail('Directiva no compatible; admite #include, #define, #if, #ifdef, #ifndef, #else y #endif',line);
  const file=inc[1],lib=libraries.find(l=>l.name===file);
  if(!lib&&CORE_HEADERS.test(file))continue;
  if(active.has(file))fail(`Inclusión circular: ${file}`,line);
  if(loaded.has(file))continue;
  if(!lib&&Object.hasOwn(sketchLibraries,file)){for(const n of [...sketchLibraries[file].needs||[],file])modules.add(n);continue;}
  if(!lib)fail(`Biblioteca no cargada: ${file}`,line);
  flush();active.add(file);loaded.add(file);
  // Its lines are those of the #include, so that the rest of the sketch keeps its own.
  try{for(const t of preprocess(lib.source,{libraries,modules,macros,active,loaded}))out.push({...t,line});}
  catch(e){fail(`Biblioteca ${file}: ${e.message}`,line);}
  finally{active.delete(file);}
 }
 if(levels.length)fail('Falta #endif',levels.at(-1).line);
 flush();return out;
}

// ---- Tokens to tree -----------------------------------------------------------------------------
const precedence={'=':1,'+=':1,'-=':1,'*=':1,'/=':1,'%=':1,'&=':1,'|=':1,'^=':1,'<<=':1,'>>=':1,'?':2,'||':3,'&&':4,'|':5,'^':6,'&':7,'==':8,'!=':8,'<':9,'>':9,'<=':9,'>=':9,'<<':10,'>>':10,'+':11,'-':11,'*':12,'/':12,'%':12},UNARY=13;
const literal=(v,line,type='int')=>({kind:'literal',v,type,line});

export function parse(tokens,{classes={},library=false,reserved={},only=null}={}){
 const kinds=new Map(),structs=Object.create(null),objects=Object.create(null),functions=Object.create(null),globals=[],prototypes=Object.create(null);
 const stop=tokens.at(-1);let p=0,depth=0;
 const at=(n=0)=>tokens[p+n]??stop,take=()=>tokens[p]===undefined?stop:tokens[p++];
 // A text literal is never punctuation, whatever it says.
 const is=(v,n=0)=>at(n).kind!=='literal'&&at(n).v===v;
 const expect=v=>{if(!is(v))fail(`Se esperaba «${v}»; se encontró «${at().v}»`,at().line);return take();};
 const nested=(message,read)=>{if(++depth>100)fail(message,at().line);const e=read();depth--;return e;};
 // The words of SOFT_TYPES that this program uses as names of its own: `int word`, `char *word`.
 const variables=new Set();tokens.forEach((t,i)=>{const old=tokens[i-1];if(t.kind==='id'&&Object.hasOwn(SOFT_TYPES,t.v)&&old&&(old.v==='*'||old.kind==='id'&&!QUALIFIERS.has(old.v)&&!['return','else','case','do'].includes(old.v))&&tokens[i+1]?.kind!=='id')variables.add(t.v);});
 const isKind=t=>t.kind==='id'&&kinds.has(t.v);
 const identifier=()=>{const t=take();if(t.kind!=='id'||BASE_TYPES.has(t.v)||LENGTHS.has(t.v)||KEYWORDS.has(t.v))fail('Identificador no válido',t.line);return t;};

 // Whether a type starts here. The words of SOFT_TYPES need something after them that only fits a type.
 function typeHere(n=0){
  const t=at(n);if(t.kind!=='id')return false;
  if(BASE_TYPES.has(t.v)||LENGTHS.has(t.v)||QUALIFIERS.has(t.v)||t.v==='struct'||t.v==='enum')return true;
  if(isKind(t))return at(n+1).kind==='id'||is('*',n+1)||is('&',n+1)||is(')',n+1)||is('[',n+1);
  return Object.hasOwn(SOFT_TYPES,t.v)&&(at(n+1).kind==='id'||is('*',n+1)&&at(n+2).kind==='id'&&!is('(',n+3));
 }
 function type(){
  const line=at().line;let constant=false,fixed=false,sign=null,longs=0,short=false,base=null,shape=null;
  for(;;){
   const t=at();if(t.kind!=='id')break;
   if(QUALIFIERS.has(t.v)){if(t.v==='const'||t.v==='constexpr')constant=true;if(t.v==='static')fixed=true;take();continue;}
   if(t.v==='unsigned'||t.v==='signed'){sign=t.v;take();continue;}
   if(t.v==='long'){longs++;take();continue;}
   if(t.v==='short'){short=true;take();continue;}
   if(base!==null)break;
   if(t.v==='struct'||t.v==='enum'||t.v==='class'){take();if(!isKind(at()))fail('Tipo no compatible',t.line);continue;}
   if(BASE_TYPES.has(t.v)){if((sign||longs||short)&&!['int','char','double'].includes(t.v))break;base=t.v;take();continue;}
   if(sign||longs||short)break;
   if(kinds.has(t.v)){const k=kinds.get(t.v);take();if(k.constant)constant=true;base=k.type;shape=k.struct||null;continue;}
   if(Object.hasOwn(SOFT_TYPES,t.v)){base=SOFT_TYPES[t.v];take();continue;}
   break;
  }
  if(base===null&&!sign&&!longs&&!short)fail('Tipo no compatible',line);
  let name=base??'int';
  if(name==='char'&&sign)name=sign==='unsigned'?'uint8_t':'int8_t';
  else if(longs>1)name=sign==='unsigned'?'uint64_t':'int64_t';
  else if(longs)name=name==='double'?'double':sign==='unsigned'?'uint32_t':'long';
  else if(short)name=sign==='unsigned'?'uint16_t':'short';
  else if(sign==='unsigned')name='unsigned_int';
  if(name==='hw_timer_t')name='int';if(name==='String')name='string';
  return declarator({type:name,constant,line,...(fixed?{fixed}:{}),...(shape?{struct:shape}:{})});
 }
 // The asterisks and ampersands in front of a name. A char* is a text.
 function declarator(d){
  let q=d;
  while(is('*')||is('&')||at().kind==='id'&&QUALIFIERS.has(at().v)){
   const t=take();
   if(t.v==='*')q=q.type==='char'?{...q,type:'cstring',constant:false,pointer:true}:{...q,pointer:true};
   else if(t.v==='&')q={...q,reference:true};
  }
  return q;
 }

 // ---- Expressions ----
 function args(){const list=[];expect('(');if(!is(')'))do{list.push(expression());if(!is(','))break;take();}while(true);expect(')');return list;}
 // *p++ and *++p: what the pointer is at, and one place further on.
 function primary(){
  const t=take();
  if(t.kind==='literal'){let v=t.v;if(t.type==='cstring')while(at().kind==='literal'&&at().type==='cstring')v+=take().v;return {kind:'literal',v,type:t.type,line:t.line,...(t.plain?{plain:true}:{})};}
  if(t.kind==='op'&&t.v==='('){
   const soft=at().kind==='id'&&Object.hasOwn(SOFT_TYPES,at().v)&&is(')',1)&&(['id','literal'].includes(at(2).kind)||is('(',2)||is('!',2)||is('~',2)||(is('-',2)||is('+',2))&&!variables.has(at().v));
   if(typeHere()||soft){const d=type();while(is('[')){take();expect(']');}expect(')');const arg=expression(UNARY);return d.struct||d.pointer&&!isText(d.type)?arg:{kind:'cast',type:d.type,arg,line:t.line};}
   const e=expression();expect(')');return e;
  }
  if(t.kind==='op'&&t.v==='&'){const of=expression(UNARY);return {kind:'address',of,line:t.line};}
  if(t.kind==='op'&&t.v==='*'){
   const e=expression(UNARY);if(e.kind==='address')return e.of;
   if(e.kind==='var')return {kind:'index',name:e.name,index:literal(0,t.line),line:t.line};
   if(e.kind==='binary'&&e.op==='+'&&e.left.kind==='var')return {kind:'index',name:e.left.name,index:e.right,line:t.line};
   if(isStep(e))return walked(e,t.line);
   fail('Los punteros solo se admiten como parámetros',t.line);
  }
  if(t.kind==='op'&&['!','~','+','-','++','--'].includes(t.v))return {kind:'unary',op:t.v,arg:expression(UNARY),line:t.line};
  if(t.kind==='id'){
   if(t.v==='sizeof'){
    const wrapped=is('(');if(wrapped)take();
    const e=wrapped&&(typeHere()||isKind(at())||at().kind==='id'&&Object.hasOwn(SOFT_TYPES,at().v)&&!variables.has(at().v)&&(is(')',1)||is('*',1)&&is(')',2)))?(d=>({kind:'sizeof',type:d.type,struct:d.struct,pointer:d.pointer,line:t.line}))(type()):{kind:'sizeof',of:expression(wrapped?1:UNARY),line:t.line};
    if(wrapped)expect(')');return e;
   }
   if(is('(')&&t.v!=='String'&&(BASE_TYPES.has(t.v)||LENGTHS.has(t.v)||Object.hasOwn(SOFT_TYPES,t.v)&&!functions[t.v])){
    const list=args();if(t.v==='word'&&list.length===2)return {kind:'call',name:'word',args:list,line:t.line};if(list.length!==1)fail(`${t.v}() necesita un valor`,t.line);return {kind:'cast',type:SOFT_TYPES[t.v]||{unsigned:'unsigned_int',signed:'int'}[t.v]||t.v,arg:list[0],line:t.line};
   }
   if(['new','delete','this','throw','try'].includes(t.v))fail(`«${t.v}» no está disponible`,t.line);
   if(KEYWORDS.has(t.v)||BASE_TYPES.has(t.v)&&t.v!=='String'||LENGTHS.has(t.v))fail(`Se esperaba una expresión; se encontró «${t.v}»`,t.line);
   return {kind:'var',name:t.v,line:t.line};
  }
  fail('Se esperaba una expresión',t.line);
 }
 // a.b.c is one name, and l[i].x is the element i of l.x: a structure is laid out as loose variables.
 const split=name=>{const dot=name.lastIndexOf('.');return [name.slice(0,dot),name.slice(dot+1)];};
 function postfix(e){
  for(;;){
   const line=at().line;
   if(is('(')){
    if(e.kind==='var')e={kind:'call',name:e.name,args:args(),line:e.line};
    else if(e.kind==='index'&&e.name.includes('.')&&e.dotted){const [name,method]=split(e.name);e={kind:'method',object:{...e,name},name:method,args:args(),line:e.line};}
    else if(e.kind==='member')e={kind:'method',object:e.object,name:e.name,args:args(),line:e.line};
    else fail('Sólo se pueden llamar funciones con nombre',line);
   }else if(is('[')){
    take();const index=expression();expect(']');
    if(e.kind==='var')e={kind:'index',name:e.name,index,line:e.line};
    else if(e.kind==='index'&&!e.second)e={...e,second:index};
    else if(e.kind==='index')fail('Sólo arrays de hasta dos dimensiones',line);
    else e={kind:'method',object:e,name:'charAt',args:[index],line:e.line};
   }else if(is('.')){
    take();const n=identifier().v;
    e=e.kind==='var'?{kind:'var',name:e.name+'.'+n,line:e.line}:e.kind==='index'?{...e,name:e.name+'.'+n,dotted:true}:{kind:'member',object:e,name:n,line};
   }else if(is('++')||is('--'))e={kind:'unary',op:take().v,arg:e,post:true,line};
   else return e;
  }
 }
 function expression(min=1){return nested('Expresión demasiado anidada',()=>{
  let e=postfix(primary());
  for(;;){
   const t=at(),k=t.kind==='op'?precedence[t.v]:undefined;if(!k||k<min)return e;
   take();
   if(t.v==='?'){const yes=expression();expect(':');e={kind:'conditional',condition:e,yes,no:expression(k),line:t.line};}
   else if(k===1&&is('{'))e={kind:'assign',op:t.v,left:e,right:list(),line:t.line};
   else e={kind:k===1?'assign':'binary',op:t.v,left:e,right:expression(k===1?k:k+1),line:t.line};
  }
 });}
 // {1, 2, {3, 4}}
 function list(){return nested('Expresión demasiado anidada',()=>{
  const line=expect('{').line,items=[];
  while(!is('}')){if(is('.')&&at(1).kind==='id'&&is('=',2)){take();const name=take().v;take();items.push({name,value:is('{')?list():expression()});}else items.push({value:is('{')?list():expression()});if(!is(','))break;take();}
  expect('}');return {kind:'list',items,line};
 });}
 // Expressions with commas, for the parts of a for.
 const sequence=()=>{const items=[expression()];while(is(',')){take();items.push(expression());}return items.length===1?items[0]:{kind:'sequence',items,line:items[0].line};};

 // ---- Declarations ----
 function declarations(d,{header=false,member=false}={}){
  const decls=[];
  for(;;){
   const q=decls.length?declarator({...d,type:d.pointer&&d.type==='cstring'?'char':d.type,pointer:false,reference:false}):d,n=identifier(),dims=[];let init=null;
   while(is('[')){take();dims.push(is(']')?null:expression());expect(']');}
   while(at().kind==='id'&&QUALIFIERS.has(at().v))take();
   if(member&&is('('))fail('Las estructuras con funciones no están disponibles',n.line);
   if(member&&is(':')){take();expression();}
   if(is('=')){take();init=is('{')?list():expression();}
   else if(is('{'))init=list();
   else if(is('(')&&!header){const list=args();init=isText(q.type)?{kind:'call',name:'String',args:list,line:n.line}:list.length===1?list[0]:fail('Inicializador de variable inválido',n.line);}
   if(q.pointer&&!isText(q.type)&&d.type!=='int'&&!q.struct)fail('Los punteros solo se admiten como parámetros',n.line);
   if(q.type==='void')fail('Una variable no puede ser void',n.line);
   if(dims.length>2)fail('Sólo arrays de hasta dos dimensiones',n.line);
   if(q.reference&&!header&&!init)fail('Una referencia necesita la variable que nombra',n.line);
   decls.push({...q,name:n.v,dims,init,line:n.line});
   if(!is(','))break;take();
  }
  return decls;
 }
 // Objects of a library are the values given to their constructor.
 const isObject=()=>at().kind==='id'&&Object.hasOwn(classes,at().v)&&at(1).kind==='id';
 function object(){
  const kind=take(),n=identifier();let list=[];
  if(is('['))fail('Los arrays de objetos de biblioteca no están disponibles',n.line);
  if(is('=')){take();if(!is(kind.v))fail(`Se esperaba ${kind.v}(…)`,at().line);take();}
  if(is('('))list=args().filter(a=>!(a.kind==='address'&&a.of.kind==='var'&&a.of.name==='Wire')); // the only bus there is
  expect(';');objects[n.v]=kind.v;
  const spec=classes[kind.v],item=(name,init,i=0)=>({type:spec.types?.[i]||'int',constant:!spec.state,name,dims:[],init,line:n.line}),zero=literal(spec.missing??0,n.line);
  if(kind.v==='SPISettings')return {kind:'declare',decls:[item(n.v,{kind:'call',name:'SPISettings',args:list,line:n.line})],line:n.line};
  return {kind:'declare',decls:[item(n.v,list[0]||literal(spec.first??0,n.line)),...Array.from({length:spec.extra||0},(_,i)=>item(n.v+'__'+(i+1),list[i+1]||zero,i+1))],line:n.line};
 }
 // enum Name : type { A, B = 5 } variables;
 function enumeration(){
  const line=take().line,scoped=is('class')||is('struct');if(scoped)take();
  const name=at().kind==='id'?identifier().v:null;let base='int';
  if(is(':')){take();base=type().type;}
  const decls=[];
  if(is('{')){
   take();let last=null;
   while(!is('}')){
    const n=identifier(),line=n.line,init=is('=')?(take(),expression()):last?{kind:'binary',op:'+',left:{kind:'var',name:last,line},right:literal(1,line),line}:literal(0,line),own=scoped?name+'.'+n.v:n.v;
    decls.push({type:base,constant:true,name:own,dims:[],init,line});if(name&&!scoped)decls.push({type:base,constant:true,name:name+'.'+n.v,dims:[],init:{kind:'var',name:own,line},line});
    last=own;if(!is(','))break;take();
   }
   expect('}');
  }
  if(name)kinds.set(name,{type:base});
  return {decls,type:{type:base,constant:false,line}};
 }
 // struct Name { type field; … } variables;
 function structure(){
  const line=take().line,name=at().kind==='id'?identifier().v:`struct ${line}`;
  if(is('{')){
   take();const fields=[];
   while(!is('}')){
    if(at().v==='<eof>')fail('Bloque sin cerrar',line);
    if(at().kind==='id'&&['public','private'].includes(at().v)&&is(':',1)){take();take();continue;}
    if(is(name)&&is('(',1)||is('~'))fail('Las estructuras con funciones no están disponibles',at().line);
    for(const d of declarations(type(),{member:true}))fields.push(d);expect(';');
   }
   expect('}');if(!fields.length)fail('Una estructura necesita al menos un campo',line);
   structs[name]=fields;
  }else if(!structs[name])fail('Tipo no compatible',line);
  kinds.set(name,{type:'struct',struct:name});
  return {name,type:{type:'struct',struct:name,constant:false,line}};
 }
 // Definitions of types, with the variables that may follow them.
 function typeDefinition(){
  const line=at().line;
  if(is('typedef')||is('using')){
   const alias=take().v==='using';
   if(alias){if(is('namespace')){take();identifier();expect(';');return {kind:'block',body:[],line};}const n=identifier().v;expect('=');const d=type();expect(';');kinds.set(n,d);return {kind:'block',body:[],line};}
   // The name comes at the end: it is needed while reading what is inside.
   let d,decls=[];
   if(is('enum')&&(is('{',1)||is('{',2)||is(':',1)||is(':',2))){const e=enumeration();d=e.type;decls=e.decls;}
   else if(is('struct')&&(is('{',1)||is('{',2)))d=structure().type;
   else d=declarator(type());
   const n=identifier().v;expect(';');kinds.set(n,d);return {kind:'declare',decls,line,global:true};
  }
  if(is('enum')){
   if(at(1).kind==='id'&&kinds.has(at(1).v)&&!is('{',2)&&!is(':',2))return null;
   const {decls,type:d}=enumeration();if(!is(';'))decls.push(...declarations(d));expect(';');return {kind:'declare',decls,line};
  }
  if(is('struct')){
   if(at(1).kind==='id'&&kinds.has(at(1).v)&&!is('{',2))return null;
   const {type:d}=structure(),decls=is(';')?[]:declarations(declarator(d));expect(';');return {kind:'declare',decls,line};
  }
  return null;
 }
 const definesType=()=>at().kind==='id'&&['typedef','using','enum','struct'].includes(at().v);
 function noClasses(){if(at().kind==='id'&&(at().v==='class'||at().v==='union'||at().v==='template'))fail(at().v==='class'?'Las clases propias no están disponibles: usá struct y funciones':`«${at().v}» no está disponible`,at().line);}

 // ---- Statements ----
 function forLoop(line){
  expect('(');let init=null,test=null,step=null;
  if(typeHere()){
   const d=type();
   if(at().kind==='id'&&is(':',1)){const n=identifier();take();const over=is('{')?list():expression();expect(')');return {kind:'each',decl:{...d,name:n.v,line:n.line},over,body:statement(),line};}
   init={kind:'declare',decls:declarations(d),line};
  }else if(!is(';'))init={kind:'expr',expr:sequence(),line};
  expect(';');if(!is(';'))test=expression();expect(';');if(!is(')'))step=sequence();expect(')');
  return {kind:'for',init,condition:test,step,body:statement(),line};
 }
 function switchBlock(line){
  expect('(');const value=expression();expect(')');expect('{');const body=[];
  while(!is('}')){
   if(at().v==='<eof>')fail('Bloque sin cerrar',line);
   if(is('case')){const l=take().line,test=expression(3);expect(':');body.push({kind:'case',test,line:l});}
   else if(is('default')&&is(':',1)){const l=take().line;take();body.push({kind:'case',test:null,line:l});}
   else body.push(statement());
  }
  take();return {kind:'switch',value,body,line};
 }
 function statement(){return nested('Bloques demasiado anidados',()=>{
  const t=at(),line=t.line;noClasses();
  if(is('{')){take();const body=[];while(!is('}')){if(at().v==='<eof>')fail('Bloque sin cerrar',line);body.push(statement());}take();return {kind:'block',body,line};}
  if(is(';')){take();return {kind:'block',body:[],line};}
  if(is('if')){take();if(is('constexpr'))take();expect('(');const test=expression();expect(')');const yes=statement();let no=null;if(is('else')){take();no=statement();}return {kind:'if',condition:test,yes,no,line};}
  if(is('while')){take();expect('(');const test=expression();expect(')');return {kind:'while',condition:test,body:statement(),line};}
  if(is('do')){take();const body=statement();expect('while');expect('(');const test=expression();expect(')');expect(';');return {kind:'do',condition:test,body,line};}
  if(is('for')){take();return forLoop(line);}
  if(is('switch')){take();return switchBlock(line);}
  if(is('return')){take();const expr=is(';')?null:is('{')?list():expression();expect(';');return {kind:'return',expr,line};}
  if(is('break')||is('continue')){take();expect(';');return {kind:t.v,line};}
  if(is('goto'))fail('goto no está disponible',line);
  if(definesType()){const s=typeDefinition();if(s)return s;}
  if(isObject())return object();
  if(typeHere()&&!is('(',1)){const decls=declarations(type());expect(';');return {kind:'declare',decls,line};}
  const expr=sequence();expect(';');return {kind:'expr',expr,line};
 });}

 // ---- Functions ----
 function parameters(){
  const params=[];expect('(');
  if(is('void')&&is(')',1))take();
  else if(!is(')'))do{
   const d=type(),n=at().kind==='id'?identifier():{v:`__${params.length}`,line:d.line};
   if(d.type==='void')fail('Parámetro void inválido',n.line);
   let array=!!d.pointer&&!isText(d.type)&&!d.struct;const dims=[];
   while(is('[')){take();dims.push(is(']')?null:expression());expect(']');array=true;}
   const value=is('=')?(take(),expression()):null;
   params.push({...d,name:n.v,...(array?{array}:{}),...(d.struct&&d.pointer?{reference:true}:{}),default:value});
   if(!is(','))break;take();
  }while(true);
  expect(')');return params;
 }
 function functionHere(){
  // name ( … ) is a variable with its first value if what is inside cannot be parameters.
  return is('(',1)&&(is(')',2)||typeHere(2)||at(2).kind==='id'&&at(2).v==='void');
 }
 function addFunction(d,n){
  const params=parameters();while(at().kind==='id'&&QUALIFIERS.has(at().v))take();
  if(is(';')){take();prototypes[n.v+'/'+params.length]=params;return;}
  if(d.struct&&!d.reference&&!d.pointer)fail('Una función no puede devolver una estructura: pasala por referencia',n.line);
  if(Object.hasOwn(reserved,n.v)||!library&&/^__|__\d$/.test(n.v))fail('Función duplicada o reservada',n.line);
  // Functions of the same name differ in how many arguments they take.
  let name=n.v;if(Object.hasOwn(functions,name)){name+='__'+params.length;if(functions[n.v].params.length===params.length||Object.hasOwn(functions,name))fail('Función duplicada o reservada',n.line);}
  const promised=prototypes[n.v+'/'+params.length];promised?.forEach((q,i)=>{params[i].default??=q.default;});
  functions[name]={type:d.type,params,body:null,line:n.line};functions[name].body=statement();
 }
 if(only==='expression'){const e=expression();if(p<tokens.length-1)fail('Condición de #if no compatible',at().line);return e;}
 while(!is('<eof>')){
  noClasses();
  if(is(';')){take();continue;}
  if(definesType()){const s=typeDefinition();if(s){if(s.decls)globals.push(s);continue;}}
  if(isObject()){globals.push(object());continue;}
  const d=type();
  if(at().kind==='id'&&functionHere()){addFunction(d,identifier());continue;}
  const decls=declarations(d);expect(';');globals.push({kind:'declare',decls,line:d.line});
 }
 if(!library&&(!functions.setup||!functions.loop||functions.setup.type!=='void'||functions.loop.type!=='void'||functions.setup.params.length||functions.loop.params.length))fail('El sketch necesita void setup() y void loop() sin parámetros');
 return {globals,functions,objects,structs};
}
/** The tree of a sketch or of the source of a library. */
/** p++ or --p, over the name of a variable. */
export const isStep=e=>e.kind==='unary'&&(e.op==='++'||e.op==='--')&&e.arg.kind==='var';
/** What a pointer is at when it moves: *p++, *++p. */
export const walked=(step,line)=>({kind:'walk',at:{kind:'index',name:step.arg.name,index:{kind:'literal',v:0,type:'int',line},line},step,line});
export const parseTokens=(tokens,options)=>parse([...tokens,{kind:'end',v:'<eof>',line:tokens.at(-1)?.line??1}],options);
