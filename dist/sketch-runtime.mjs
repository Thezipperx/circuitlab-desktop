// The sketch interpreter: a bounded machine that executes the instructions of the compiler, never host
// JavaScript. The state of a program is plain data, and each advance works on a copy of it.
import {boardSpecs} from './mcu-board.mjs';
import {copyData} from './values.mjs';
import {beginPort,endPort,sendBytes,receive,quietPorts,finished} from './serial-line.mjs';
import {fail} from './sketch-parser.mjs';
import {allApis,portCall,takesFunction,constantsFor,looseConstants,numericType,bytesOf} from './sketch-compiler.mjs';
import {espRegisters} from './sketch-registers.mjs';
import {useBoard,letter,textOf,untilZero,putText,toInteger,toDecimal,inBase,textReaders,textWriters,format,fixedWidth,decimals} from './sketch-text.mjs';
export {compileSketch,validateSketchLibraries} from './sketch-compiler.mjs';
const MAX_ELEMENTS=4096,MAX_CELLS=16384,MAX_TEXT=8192,MAX_INPUT=8192;

// ---- Values ----------------------------------------------------------------------------------------
export function scalar(value,type='int'){return {value,type};}
export const num=x=>typeof x==='object'&&x!==null&&Object.hasOwn(x,'value')?x.value:x;
export const isFloat=x=>['double','float'].includes(x?.type);
const truth=v=>typeof v==='string'||Number.isNaN(v)||!!v; // a text is a place in memory: it is never zero
export function cast(value,type){
 if(type==='string'){const text=textOf(value);return text.length>MAX_TEXT?fail('El texto supera 8192 caracteres'):text;}
 if(type==='cstring'){const v=num(value);return v===0||v===null?null:textOf(value);}
 value=num(value);if(value===null)value=0;
 if(type==='bool')return truth(value)?1:0;
 if(typeof value==='string'){if(type==='char'&&value.length===1)value=value.charCodeAt(0);else fail('No se puede convertir una cadena a número');}
 if(type==='float')return Math.fround(value);
 if(type==='double')return value;
 // An integer has no infinity: what is left of one is what the boards leave, the longest number or nothing.
 if(!Number.isFinite(value))return /^(int32_t|uint32_t|u?int64_t)$/.test(type)&&!Number.isNaN(value)?cast(-(2**31),type):0;
 value=Math.trunc(value);
 switch(type){
  case 'byte':case 'uint8_t':return (value%256+256)%256;
  case 'uint16_t':return (value%65536+65536)%65536;case 'uint32_t':return value>>>0;
  case 'char':return letter(value);case 'int8_t':return value<<24>>24;case 'short':case 'int16_t':return value<<16>>16;
  case 'int64_t':return value;case 'uint64_t':return value<0?value+2**64:value;
 }
 return value|0;
}
// How the letters of a text enter an array of a type.
const into=type=>type==='char'?undefined:code=>cast(code,type);
export function initial(compiled,env){
 const b=boardSpecs[compiled.board];useBoard(b);const globals=Object.fromEntries(Object.entries(constantsFor(b)).map(([name,value])=>{const type=numericType(Number.isInteger(value)?'int':'double',compiled.board);return [name,{value:cast(value,type),type,constant:true}];}));
 return {identity:compiled.identity,board:compiled.board,time:0,sleepUntil:null,frames:[{fn:'__init',pc:0,scopes:[{}],base:0}],stack:[],globals,phase:'init',pins:Object.fromEntries(b.gpios.map(p=>[p,{mode:'INPUT',digital:0,pwm:null,tone:null}])),ledc:{},channels:{},serialOutput:'',serialQueue:[],serialInputConsumed:'',error:null,halted:false,steps:0,budgetExhausted:false,...(env.eeprom?{eeprom:{...env.eeprom}}:{})};
}
// They stay out of the state of the program, which is copied on every step.
const constantTables=new Map();
function constantTable(board,modules){const key=board+':'+modules.join();let table=constantTables.get(key);if(!table){table=Object.create(null);for(const [name,value]of Object.entries(looseConstants(boardSpecs[board],modules))){const type=!Number.isInteger(value)?numericType('float',board):value>=2**31?'uint32_t':boardSpecs[board].avr&&value>32767&&value<65536&&name[0]==='U'?'uint16_t':numericType('int',board,value);table[name]={value:cast(value,type),type,constant:true};}constantTables.set(key,table);}return table;}
// ---- Variables -------------------------------------------------------------------------------------
const libraryNames=new Map();
function modulesOf(identity){let list=libraryNames.get(identity);if(!list){list=identity.split(':').slice(3).join(':').split(',').filter(Boolean);if(libraryNames.size>64)libraryNames.clear();libraryNames.set(identity,list);}return list;}
// The variables of the program itself, without following aliases: the way of nearly every access.
function near(state,name){
 const scopes=state.frames[state.frames.length-1].scopes;
 for(let i=scopes.length-1;i>=0;i--)if(Object.hasOwn(scopes[i],name))return scopes[i][name];
 return Object.hasOwn(state.globals,name)?state.globals[name]:null;
}
// The variable that a name stands for at this point of the program, and the frame that has it (−1, global).
function place(state,name){
 const f=state.frames.at(-1);
 for(let i=f.scopes.length-1;i>=0;i--)if(Object.hasOwn(f.scopes[i],name))return [f.scopes[i][name],state.frames.length-1];
 if(Object.hasOwn(state.globals,name))return [state.globals[name],-1];
 const fixed=constantTable(state.board,modulesOf(state.identity))[name];if(fixed)return [fixed,-1];
 fail(`Variable no declarada: ${name}`);
}
// An alias names a variable of a caller, a static one kept among the globals, or a part of an array: from an
// element on (offset). Follows it to the end: the real variable, its name and frame, and the offset.
function locate(state,name){
 const [first,frame]=place(state,name);let d=first,where={name,frame},offset=null,flat=false,span=null,constant=first.constant===true;
 while(d.alias){
  const a=d.alias;if(a.offset!==undefined){offset=(offset??0)+a.offset;flat=true;}if(a.span!==undefined)span=a.span;
  where={name:a.name,frame:a.frame};
  if(a.frame<0)d=state.globals[a.name];
  else{const scopes=state.frames[a.frame].scopes;let i=scopes.length-1;while(i>0&&!Object.hasOwn(scopes[i],a.name))i--;d=scopes[i][a.name];}
  constant||=d.constant===true;
 }
 return {d,where,offset,flat,span,constant,element:first.element===true};
}
// What a reference names: `at` is the place in the array or the text, null for the whole variable.
function target(state,r){
 const q=locate(state,r.name),{d}=q,list=d.value,out=()=>fail(`Índice fuera del array ${r.name}`);
 if(!Array.isArray(list)){
  if(typeof list==='string'){if(r.index!==null&&(!Number.isInteger(r.index)||r.index<0||r.index>list.length))fail(`Índice fuera del texto ${r.name}`);return {...q,at:r.index};}
  if(r.index!==null&&!(r.index===0&&state.frames.length&&place(state,r.name)[0].alias))fail(`${r.name} no es un array`);
  return {...q,at:null};
 }
 const columns=q.flat?0:d.columns||0;let at=q.offset,row=false;
 if(r.index!==null){
  if(!Number.isInteger(r.index)||r.index<0)out();
  if(r.second!=null){if(!columns)fail(`${r.name} tiene una sola dimensión`);if(!Number.isInteger(r.second)||r.second<0||r.second>=columns)out();at=r.index*columns+r.second;}
  else if(columns){at=r.index*columns;row=true;}else at=(q.offset??0)+r.index;
  if(at>=list.length)out();
 }else if(!q.element){row=q.offset!==null;}
 return {...q,at,row,columns};
}
const wholeOf=t=>Array.isArray(t.d.value)&&(t.at===null||t.row);
function readRef(state,r){
 const v=near(state,r.name);
 if(v!==null&&!v.alias){
  if(r.index===null){if(typeof v.value==='number')return scalar(v.value,v.type);}
  else if(!v.columns&&Array.isArray(v.value)&&r.index>=0&&r.index<v.value.length&&Number.isInteger(r.index))return scalar(v.value[r.index],v.type);
 }
 const t=target(state,r),{d,at}=t;
 if(!Array.isArray(d.value))return at===null?scalar(d.value,d.type):scalar(at<d.value.length?letter(d.value.charCodeAt(at)):0,'char');
 if(!wholeOf(t))return scalar(d.value[at],d.type);
 // An array of char reads as the text that it holds.
 if(/^(char|byte|u?int8_t)$/.test(d.type)){const from=at??0;return {value:untilZero(t.columns&&t.row?d.value.slice(0,from+t.columns):d.value,from),type:'cstring',buffer:true};}
 fail('Un array necesita índice');
}
function writeRef(state,r,v){
 const q=near(state,r.name);
 if(q!==null&&!q.alias&&q.constant!==true){
  if(r.index===null){if(typeof q.value==='number')return scalar(q.value=cast(v,q.type),q.type);}
  else if(!q.columns&&Array.isArray(q.value)&&r.index>=0&&r.index<q.value.length&&Number.isInteger(r.index))return scalar(q.value[r.index]=cast(v,q.type),q.type);
 }
 const t=target(state,r),{d,at}=t;if(t.constant)fail(`No se puede modificar la constante ${r.name}`);
 if(Array.isArray(d.value)){if(wholeOf(t))fail(d.type==='char'?'Un array de char no se asigna: usá strcpy()':'Un array necesita índice');d.value[at]=cast(v,d.type);return scalar(d.value[at],d.type);}
 if(at!==null&&typeof d.value==='string'){if(at>=d.value.length)fail(`Índice fuera del texto ${r.name}`);const c=cast(v,'char');d.value=d.value.slice(0,at)+String.fromCharCode(c&255)+d.value.slice(at+1);return scalar(c,'char');}
 d.value=cast(v,d.type);delete d.passed;return scalar(d.value,d.type);
}
// Moves a pointer one place, as p++ does. A pointer to a text keeps what it has gone past, to be able to come back.
function movePointer(state,r,by){
 const v=near(state,r.name);if(r.index!==null||v===null)return false;
 if(v.alias){
  const q=locate(state,r.name);if(q.element||!Array.isArray(q.d.value)||q.d.columns&&!q.flat)return false;
  const to=(v.alias.offset??0)+by;if((q.offset??0)+by<0||(q.offset??0)+by>q.d.value.length)fail(`El puntero ${r.name} sale del array`);
  v.alias={...v.alias,offset:to};return true;
 }
 if(v.type!=='cstring')return false;if(v.value===null)fail(`El puntero ${r.name} es nulo`);
 if(v.constant)fail(`No se puede modificar la constante ${r.name}`);
 // while(*p++) ends one place after the final zero, and there is nothing further on.
 if(by>0){if(v.passed?.endsWith('\0'))fail(`El puntero ${r.name} sale del texto`);v.passed=(v.passed||'')+(v.value[0]??'\0');v.value=v.value.slice(1);}
 else{const c=v.passed?.at(-1);if(!c)fail(`El puntero ${r.name} sale del texto`);if(c!=='\0')v.value=c+v.value;v.passed=v.passed.slice(0,-1);}
 return true;
}
/** The text that a pointer is at; those to numbers are only worth something with an index. */
function textAt(state,r){const {d}=locate(state,r.name);return !Array.isArray(d.value)||lettersOf(d.type)?readRef(state,r):scalar(0);}
// The array that an argument names, and where it starts. A lone variable is an array of one.
function arrayOf(state,arg,name,reads=false){
 if(arg?.type!=='array'&&arg?.type!=='reference')fail(`${name}: se esperaba un array`);
 const a=arg.value,scopes=a.frame<0?null:state.frames[a.frame].scopes;let d;
 if(scopes){let i=scopes.length-1;while(i>0&&!Object.hasOwn(scopes[i],a.name))i--;d=scopes[i][a.name];}else d=state.globals[a.name];
 if(d.constant&&!reads)fail(`No se puede modificar la constante ${a.name}`);
 return {d,offset:a.offset??0,list:Array.isArray(d.value)?d.value:null};
}
const cellsOf=state=>[state.globals,...state.frames.flatMap(f=>f.scopes)].reduce((n,scope)=>n+Object.values(scope).reduce((v,d)=>v+(Array.isArray(d.value)?d.value.length:1),0),0);

// What a turn of loop() may do without leaving a trace. With the pins frozen at an instant, a turn that
// changes nothing would repeat itself for ever, so one is enough.
const reading=/^(digitalRead|analogRead|analogReadMilliVolts|millis|micros|map|constrain|min|max|abs|round|floor|ceil|trunc|sqrt|cbrt|hypot|pow|sq|exp|log|log2|log10|sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|fmod|radians|degrees|isnan|isinf|isfinite|lround|__byteAt|bitRead|bit|highByte|lowByte|makeWord|digitalPinToInterrupt|is[A-Z]\w*|toupper|tolower|String|F|strlen|strn?cmp|strcasecmp|strstr|strchr|atoi|atof|strtol|__format|__servoRead)$|\.(available|peek)$/,writing=/^(digitalWrite|analogWrite|pinMode)$/;
function keeps(state,r,old){const [d,frame]=place(state,r.name),shared=d.alias?d.alias.frame<0:frame<0;return !shared||Object.is(num(readRef(state,r)),old);}
const pinState=q=>q&&[q.mode,q.digital,q.pwm?.duty,q.pwm?.frequency,q.tone,q.dac,q.uart];

// ---- Arithmetic ------------------------------------------------------------------------------------
function promotedType(value,board){const type=numericType(value?.type||'int',board);return ['byte','char','bool','uint8_t','int8_t','int16_t'].includes(type)||!boardSpecs[board].avr&&type==='uint16_t'?numericType('int',board):type;}
function arithmeticType(a,b,board){const types=[promotedType(a,board),promotedType(b,board)];return ['double','float','uint64_t','int64_t','uint32_t','int32_t','uint16_t'].find(t=>types.includes(t))||numericType('int',board);}
// Texts: + joins if one of them is a String. A char* is a place in memory, and adding a number moves it.
function textual(op,a,b,notice){
 const x=num(a),y=num(b),both=typeof x==='string'&&typeof y==='string';
 if(op==='+'){
  if(a.type==='string'||b.type==='string')return scalar(textOf(a)+textOf(b),'string');
  if(both)fail('Dos textos entre comillas no se suman: convertí uno con String("…")');
  const text=typeof x==='string'?x:y,moved=typeof x==='string'?b:a,by=num(moved);
  if(isFloat(moved))fail('Un texto entre comillas no se suma con un decimal: convertilo con String("…")');
  if(!a.buffer&&!b.buffer)notice('"texto" + número no une: corre el comienzo del texto. Usá String("texto") + número.');
  return scalar(by>=0?text.slice(by):'','cstring');
 }
 if(op==='=='||op==='!='){
  let same;
  if(both){if((a.buffer||b.buffer)&&a.type!=='string'&&b.type!=='string'){notice('== entre textos de tipo char[] compara direcciones y da falso: usá strcmp().');same=false;}else same=x===y;}
  else{const other=typeof x==='string'?y:x;if(other!==null&&other!==0)fail('Operación numérica con una cadena');same=false;}
  return scalar(+(same===(op==='==')));
 }
 if(!both)fail('Operación numérica con una cadena');
 switch(op){case '<':return scalar(+(x<y));case '>':return scalar(+(x>y));case '<=':return scalar(+(x<=y));case '>=':return scalar(+(x>=y));}
 fail('Operación numérica con una cadena');
}
function wide(op,x,y,type){
 const wrap=type==='uint64_t'?v=>Number(BigInt.asUintN(64,v)):v=>Number(BigInt.asIntN(64,v)),p=BigInt(Math.trunc(x)),q=BigInt(Math.trunc(y));
 switch(op){case '+':return wrap(p+q);case '-':return wrap(p-q);case '*':return wrap(p*q);case '/':return wrap(p/q);case '%':return wrap(p%q);case '&':return wrap(p&q);case '|':return wrap(p|q);case '^':return wrap(p^q);case '<<':return wrap(p<<q);case '>>':return wrap(p>>q);}
}
// Two whole numbers of the same width, which is what nearly every operation has.
function whole(op,x,y,type){
 const fit=type==='int16_t'?v=>v<<16>>16:v=>v|0;
 switch(op){
  case '+':return scalar(fit(x+y),type);case '-':return scalar(fit(x-y),type);case '*':return scalar(fit(Math.imul(x,y)),type);
  case '<':return scalar(x<y?1:0);case '>':return scalar(x>y?1:0);case '<=':return scalar(x<=y?1:0);case '>=':return scalar(x>=y?1:0);
  case '==':return scalar(x===y?1:0);case '!=':return scalar(x!==y?1:0);case '&':return scalar(x&y,type);case '|':return scalar(x|y,type);case '^':return scalar(x^y,type);
 }
 return null;
}
function binary(op,a,b,board,notice=()=>{}){
 let x=num(a),y=num(b);
 if(a.type===b.type&&(a.type==='int32_t'||a.type==='int16_t'&&boardSpecs[board].avr)&&typeof x==='number'&&typeof y==='number'){const quick=whole(op,x,y,a.type);if(quick)return quick;}
 if(typeof x==='string'||typeof y==='string')return textual(op,a,b,notice);
 x??=0;y??=0;
 const floating=isFloat(a)||isFloat(b);let v,type=['<<','>>'].includes(op)?promotedType(a,board):arithmeticType(a,b,board);
 if(floating&&['%','&','|','^','<<','>>'].includes(op))fail(`El operador ${op} necesita operandos enteros`);
 x=cast(x,type);y=cast(y,type);
 if((op==='/'||op==='%')&&y===0){if(!floating)fail('División por cero');notice('Hubo una división por cero con decimales: da inf o nan, y el programa sigue, como en la placa.');}
 if((type==='int64_t'||type==='uint64_t')&&!/[=<>]$/.test(op)||(type==='int64_t'||type==='uint64_t')&&(op==='<<'||op==='>>'))return scalar(wide(op,x,y,type),type);
 switch(op){
  case '+':v=x+y;break;case '-':v=x-y;break;case '*':v=floating?x*y:Math.imul(x,y);break;
  case '/':v=floating?x/y:Math.trunc(x/y);break;case '%':v=x%y;break;
  case '==':v=+(x===y);type='int';break;case '!=':v=+(x!==y);type='int';break;
  case '<':v=+(x<y);type='int';break;case '>':v=+(x>y);type='int';break;case '<=':v=+(x<=y);type='int';break;case '>=':v=+(x>=y);type='int';break;
  case '&':v=x&y;break;case '|':v=x|y;break;case '^':v=x^y;break;case '<<':v=x<<y;break;case '>>':v=a?.type==='uint32_t'?x>>>y:x>>y;break;
  default:fail(`Operador no compatible: ${op}`);
 }
 return scalar(cast(v,type),type);
}

// ---- Functions of the core -------------------------------------------------------------------------
const mathNames={log:Math.log,log2:Math.log2,log10:Math.log10,exp:Math.exp,asin:Math.asin,acos:Math.acos,atan:Math.atan,atan2:Math.atan2,sinh:Math.sinh,cosh:Math.cosh,tanh:Math.tanh,cbrt:Math.cbrt,hypot:Math.hypot,trunc:Math.trunc,fmod:(x,y)=>x%y,radians:x=>x*Math.PI/180,degrees:x=>x*180/Math.PI};
const charKinds={isDigit:/[0-9]/,isAlpha:/[A-Za-z]/,isAlphaNumeric:/[A-Za-z0-9]/,isSpace:/[ \t\n\v\f\r]/,isUpperCase:/[A-Z]/,isLowerCase:/[a-z]/,isPunct:/[!-/:-@[-`{-~]/,isPrintable:/[ -~]/,isHexadecimalDigit:/[0-9A-Fa-f]/};
const analogReference=(s,b,env)=>{
 if(!b.avr)return b.voltage;const supply=env.referenceVoltage??b.voltage;
 return s.reference===3?(b.label==='MICRO'?2.56:1.1):s.reference===4?2.56:s.reference===0?env.arefVoltage??supply:supply;
};
export function noticeIn(s,text){if(!(s.notices??=[]).includes(text)&&s.notices.length<8)s.notices.push(text);}
const isTextType=type=>type==='string'||type==='cstring';
// The bytes that a number takes in memory, and the number that some bytes are.
const intoBytes=(view,type,each,v)=>{if(type==='float'||type==='double'&&each===4)view.setFloat32(0,v,true);else if(type==='double')view.setFloat64(0,v,true);else if(each===8)view.setBigInt64(0,BigInt(Math.trunc(v)),true);else view.setUint32(0,v>>>0,true);};
const fromBytes=(view,type,each)=>type==='float'||type==='double'&&each===4?view.getFloat32(0,true):type==='double'?view.getFloat64(0,true):Number(each===8?view.getBigInt64(0,true):each===4?view.getUint32(0,true):each===2?view.getUint16(0,true):view.getUint8(0));
// Mathematics, texts and settings. Returns null for the functions that are not here.
function softApi(name,args,a,s,env,board,{voltage,output,pin}){
 const b=boardSpecs[board],give=(v,type='int')=>scalar(cast(v,numericType(type,board)),numericType(type,board)),text=i=>typeof a[i]==='string'?a[i]:a[i]===null||a[i]===0?fail(`${name} recibió un texto nulo`):textOf(args[i]);
 if(Object.hasOwn(mathNames,name)){
  if(a.some(x=>typeof x!=='number'))fail(`${name} necesita argumentos numéricos finitos`);
  return scalar(cast(mathNames[name](...a),numericType('double',board)),numericType('double',board));
 }
 if(Object.hasOwn(charKinds,name))return give(charKinds[name].test(String.fromCharCode(a[0]&255))?1:0);
 const store=(i,value,room)=>{const {d,offset,list}=arrayOf(s,args[i],name);if(list)putText(list,offset,value,room,into(d.type));else d.value=value;return value;};
 const kept=i=>{const q=arrayOf(s,args[i],name,true);return q.list?untilZero(q.list,q.offset):String(q.d.value??'');};
 const written=(from,values)=>{try{return format(from,values,{avr:!!b.avr,notice:t=>noticeIn(s,t)});}catch(e){fail(e.message);}};
 switch(name){
  case 'sq':return binary('*',args[0],args[0],board);
  case 'toupper':return give(String.fromCharCode(a[0]&255).toUpperCase().charCodeAt(0));case 'tolower':return give(String.fromCharCode(a[0]&255).toLowerCase().charCodeAt(0));
  case 'F':return args[0];
  // The byte where a text is, for a sketch that goes through one letter by letter.
  case '__byteAt':return give(typeof a[0]==='string'?a[0].charCodeAt(0)||0:a[0],'uint8_t');
  case 'lround':return give(rounded(a[0]),'long');case 'isinf':return give(Math.abs(a[0])===Infinity?1:0);case 'isfinite':return give(Number.isFinite(a[0])?1:0);
  case 'String':if(!args.length)return scalar('','string');return scalar(args.length===1?isFloat(args[0])?decimals(a[0],2,b.avr):textOf(args[0]):isFloat(args[0])?decimals(a[0],Math.max(0,Math.min(20,a[1])),b.avr):typeof a[0]==='number'?inBase(a[0],a[1]):textOf(args[0]),'string');
  case 'strlen':return give(text(0).length,'unsigned_int');
  case 'strcmp':case 'strncmp':case 'strcasecmp':{let x=text(0),y=text(1);if(name==='strncmp'){x=x.slice(0,a[2]);y=y.slice(0,a[2]);}if(name==='strcasecmp'){x=x.toLowerCase();y=y.toLowerCase();}return give(x<y?-1:x>y?1:0);}
  case 'strcpy':return scalar(store(0,text(1)),'cstring');case 'strncpy':return scalar(store(0,text(1).slice(0,a[2]),a[2]+1),'cstring');
  case 'strcat':return scalar(store(0,kept(0)+text(1)),'cstring');case 'strncat':return scalar(store(0,kept(0)+text(1).slice(0,a[2])),'cstring');
  case 'strstr':{const i=text(0).indexOf(text(1));return scalar(i<0?null:text(0).slice(i),'cstring');}
  case 'strchr':{const i=text(0).indexOf(String.fromCharCode(a[1]&255));return scalar(i<0?null:text(0).slice(i),'cstring');}
  case 'strtok':{
   if(args[0]?.type==='array'||args[0]?.type==='reference')s.pieces=kept(0);else if(typeof a[0]==='string')s.pieces=a[0];
   const marks=text(1);let rest=s.pieces??'',i=0;while(i<rest.length&&marks.includes(rest[i]))i++;let j=i;while(j<rest.length&&!marks.includes(rest[j]))j++;
   s.pieces=rest.slice(j+1);return scalar(i===j?null:rest.slice(i,j),'cstring');
  }
  case 'atoi':return give(toInteger(text(0)),'long');case 'atof':return give(toDecimal(text(0)),'double');
  case 'strtol':{const v=parseInt(text(0),a[2]||(/^\s*[-+]?0[0-7]/.test(text(0))?8:/^\s*[-+]?0x/i.test(text(0))?16:10));return give(Number.isFinite(v)?v:0,'long');}
  case '__format':return scalar(written(text(0),args.slice(1)),'string');
  case '__printed':return scalar(printed(args,a,board),'string');
  case 'sprintf':{const t=store(0,written(text(1),args.slice(2)));return give(t.length);}
  case 'snprintf':{const t=store(0,written(text(2),args.slice(3)),a[1]);return give(t.length);}
  case 'itoa':return scalar(store(1,inBase(a[0],a[2])),'cstring');case 'dtostrf':return scalar(store(3,fixedWidth(a[0],a[1],a[2],b.avr)),'cstring');
  case 'memset':case 'memcpy':{
   const to=arrayOf(s,args[0],name),each=bytesOf(to.d.type,board),read=(q,i)=>q.list?q.list[q.offset+i]:i?undefined:q.d.value,write=(i,v)=>{if(to.list){if(to.offset+i<to.list.length)to.list[to.offset+i]=v;}else if(!i)to.d.value=v;};
   const from=name==='memcpy'?typeof a[1]==='string'?{list:[...a[1]+'\0'].map(c=>c.charCodeAt(0)),offset:0,d:{type:'char'}}:arrayOf(s,args[1],name,true):null,size=from?bytesOf(from.d.type,board):1;
   if(isTextType(to.d.type)||from&&isTextType(from.d.type)){for(let i=0;i<Math.ceil(a[2]/each);i++)write(i,cast(from?read(from,i)??0:a[1],to.d.type));return give(0);}
   // Byte by byte, as they are in memory: a number may be put together from the bytes that came in a message.
   const count=Math.max(0,Math.min(a[2],each*(to.list?to.list.length-to.offset:1))),bytes=new Uint8Array(count),view=new DataView(new ArrayBuffer(8));
   if(!from)bytes.fill(a[1]);else for(let k=0;k<count;k+=size){intoBytes(view,from.d.type,size,read(from,k/size)??0);for(let j=0;j<size&&k+j<count;j++)bytes[k+j]=view.getUint8(j);}
   for(let k=0;k<count;k+=each){if(k+each>count)intoBytes(view,to.d.type,each,read(to,k/each)??0);for(let j=0;j<each&&k+j<count;j++)view.setUint8(j,bytes[k+j]);write(k/each,cast(fromBytes(view,to.d.type,each),to.d.type));}
   return give(0);
  }
  case 'makeWord':return give((a[0]&255)*256+(a[1]&255),'uint16_t');
  case 'yield':return give(0);
  case 'digitalToggle':{const q=s.pins[pin()];output(pin());if(!q.uart){q.digital=q.digital?0:1;q.pwm=null;q.tone=null;delete q.dac;}return give(0);}
  case 'analogReference':if(b.avr)s.reference=a[0];return give(0);
  case 'analogReadResolution':if(!Number.isInteger(a[0])||a[0]<1||a[0]>16)fail('Resolución del ADC inválida');s.readBits=a[0];return give(0);
  case 'analogWriteResolution':if(!Number.isInteger(a[0])||a[0]<1||a[0]>16)fail('Resolución de PWM inválida');s.writeTop=2**a[0]-1;return give(0);
  case 'analogWriteRange':if(!(a[0]>=1&&a[0]<=65535))fail('Rango de PWM inválido');s.writeTop=Math.trunc(a[0]);return give(0);
  case 'analogWriteFreq':if(!(a[0]>0&&a[0]<=1e7))fail('Frecuencia de PWM inválida');s.writeFrequency=a[0];return give(0);
  case 'analogReadMilliVolts':{const p=pin();if(!b.analogPins.includes(p))fail(`Pin ${p} no soporta ADC`);return give(Math.round(Math.max(0,Math.min(b.voltage,voltage(p)))*1000),'uint32_t');}
  case 'ledcDetach':{const q=s.pins[pin()];delete s.ledc[a[0]];q.pwm=null;q.digital=0;return give(1);}
  // The first pulse comes a moment after attach(), and a new width takes effect with the next one.
  case '__servo':{
   const p=pin(),q=s.pins[p],width=a[1]/2e4;if(!width){if(q.pwm?.servo){q.pwm=null;q.digital=0;}return give(0);}
   output(p);const old=q.pwm?.servo?q.pwm:null,start=old?old.start:s.time+5e-5;let before=old?.before;
   if(old&&old.duty!==width&&s.time>=start)before={duty:s.time<(before?.until??0)?before.duty:old.duty,until:start+(Math.floor((s.time-start)*50+1e-9)+1)/50};
   q.tone=null;delete q.dac;q.pwm={frequency:50,duty:width,servo:true,start,...(before?{before}:{})};return give(0);
  }
  case '__servoRead':return give(Math.round((s.pins[pin()].pwm?.duty??0)*2e4));
 }
 if(name.startsWith('EEPROM.'))return eeprom(name.slice(7),args,a,s,board);
 return null;
}
// The memory that keeps its contents without supply. Only the bytes that were written take a place.
const EEPROM_BYTES={arduino:1024,atmega328:1024,arduinomega:4096,arduinomicro:1024,attiny85:512};
function eeprom(method,args,a,s,board){
 const size=EEPROM_BYTES[board]||4096,cells=s.eeprom??={},give=(v,type='int')=>scalar(cast(v,numericType(type,board)),numericType(type,board));
 const at=(k,n=1)=>{const i=a[k];if(!Number.isInteger(i)||i<0||i+n>size)fail(`Dirección fuera de la EEPROM de ${size} bytes`);return i;};
 switch(method){
  case 'read':return give(cells[at(0)]??255,'uint8_t');
  case 'write':case 'update':cells[at(0)]=cast(a[1],'uint8_t');return give(0);
  case 'length':return give(size,'uint16_t');case 'begin':case 'commit':case 'end':return give(1);
 }
 // get and put move the bytes of a variable of any type.
 const q=arrayOf(s,args[1],`EEPROM.${method}`,method==='put'),type=q.d.type,each=bytesOf(type,board),list=q.list&&args[1].type==='array'?q.list:null,count=list?list.length-q.offset:1,base=at(0,each*count),view=new DataView(new ArrayBuffer(8));
 if(!Number.isInteger(each)||type==='string'||type==='cstring')fail('EEPROM no guarda String: usá un array de char');
 const get=i=>{for(let k=0;k<each;k++)view.setUint8(k,cells[base+i*each+k]??255);return cast(fromBytes(view,type,each),type);};
 const put=(i,v)=>{intoBytes(view,type,each,v);for(let k=0;k<each;k++)cells[base+i*each+k]=view.getUint8(k);};
 for(let i=0;i<count;i++){
  if(method==='put')put(i,list?list[q.offset+i]:q.list?q.list[q.offset]:q.d.value);
  else{const v=get(i);if(list)list[q.offset+i]=v;else if(q.list)q.list[q.offset]=v;else q.d.value=v;}
 }
 return give(0);
}

// ---- Pins, time and ports --------------------------------------------------------------------------
export function pinNumber(board,value,analog=false){let p=num(value);if(!Number.isInteger(p))fail('El número de pin debe ser entero');if(analog&&!boardSpecs[board].analogPins.includes(p)&&boardSpecs[board].analogNames['A'+p]!==undefined)p=boardSpecs[board].analogNames['A'+p];if(!boardSpecs[board].gpios.includes(p))fail(`Pin ${p} no disponible en ${boardSpecs[board].name}`);return p;}
// What the LEDC functions name: a pin in the last versions of the core, and a channel in those before.
const ledcOf=(s,n)=>{const own=s.ledc[n],c=s.channels[n];if((!own||own.channel!==undefined)&&c&&c.pin!==null)return [c.pin,c];return [n,own];};
const rounded=x=>Math.sign(x)*Math.floor(Math.abs(x)+.5);
// The functions that work with decimals. To any other an infinity gets as the integer that is left of it.
const decimal=/^(constrain|min|max|abs|round|floor|ceil|sqrt|pow|sin|cos|tan|isnan)$/;
export function api(name,args,s,env,board){const b=boardSpecs[board],a=args.map(num);const p=()=>pinNumber(board,a[0]),output=pin=>{if(b.inputOnly.includes(pin))fail(`GPIO${pin} es sólo entrada`);s.pins[pin].mode='OUTPUT';};const voltage=pin=>{const v=typeof env.voltages==='function'?env.voltages(pin):env.voltages?.[pin];if(v!==undefined&&!Number.isFinite(v))fail(`Tensión no finita en pin ${pin}`);return v??(s.pins[pin].mode==='INPUT_PULLUP'?b.voltage:0);};let v=0,type=b.avr?'int16_t':'int32_t';const soft=softApi(name,args,a,s,env,board,{voltage,output,pin:p});if(soft)return soft;if(!/^(Serial\d?|__uart)\.(print(ln)?|write)$/.test(name)&&!takesFunction.test(name)){if(a.some(v=>typeof v!=='number'))fail(`${name} necesita argumentos numéricos`);if(!decimal.test(name))a.forEach((v,i)=>{if(!Number.isFinite(v))a[i]=cast(v,'int32_t');});}
 const line=portCall.exec(name);if(line){const software=name.startsWith('__uart'),port=software?a.shift():+line[1];if(software)args=args.slice(1);({v,type}=serialCall(line[2],port,args,a,s,env,board));if(line[2]==='wait'&&v>0){s.sleepUntil=s.time+v;s.waiting={port};v=0;}return scalar(cast(v,numericType(type,board)),numericType(type,board));}
 switch(name){case 'pinMode':{const pin=p();if(!(b.avr?[0,1,2]:[0,1,2,3]).includes(a[1]))fail('Modo de pin inválido');if(b.inputOnly.includes(pin)&&a[1]!==0)fail(`GPIO${pin} no soporta salida ni pull-up interno`);s.pins[pin].mode=['INPUT','OUTPUT','INPUT_PULLUP','INPUT_PULLDOWN'][a[1]];delete s.pins[pin].uart;if(a[1]!==1){s.pins[pin].pwm=null;s.pins[pin].tone=null;delete s.pins[pin].dac;}break;}case 'digitalWrite':{const pin=p(),d=a[1]?1:0;if(b.inputOnly.includes(pin))fail(`GPIO${pin} no tiene salida ni pull-up`);const q=s.pins[pin];if(q.uart)break; // the port has the pin
// Two changes of a pin take time: without it the pulse would not exist in the circuit.
if(q.mode==='OUTPUT'&&q.digital!==d&&!q.pwm&&!q.tone){if(q.changed===s.time){s.sleepUntil=s.time+1e-6;s.repeat=true;break;}q.changed=s.time;}q.digital=d;q.pwm=null;q.tone=null;delete q.dac;if(q.mode!=='OUTPUT')q.mode=d?'INPUT_PULLUP':'INPUT';break;}case 'digitalRead':v=voltage(p())>=.5*b.voltage?1:0;break;case 'analogRead':{const pin=pinNumber(board,a[0],true);if(!b.analogPins.includes(pin))fail(`Pin ${pin} no soporta ADC`);const reference=analogReference(s,b,env);if(!Number.isFinite(reference)||reference<=0)fail('Referencia ADC inválida');v=Math.round(Math.max(0,Math.min(reference,voltage(pin)))/reference*(2**(s.readBits??b.adcBits)-1));break;}case 'analogWrite':{const pin=p();output(pin);const q=s.pins[pin],top=s.writeTop??255,d=Math.round(Math.max(0,Math.min(top,a[1])));q.tone=null;delete q.dac;if(!b.pwmPins.includes(pin)){q.pwm=null;q.digital=d>=(top+1)/2?1:0;}else{q.pwm={duty:d/top,frequency:s.writeFrequency??(b.fastPwm?.includes(pin)?980:b.pwmFrequency)};if(d<=0||d>=top)q.digital=d>0?1:0;}break;}case 'millis':v=Math.floor(s.time*1000+1e-8)>>>0;type='uint32_t';break;case 'micros':v=Math.floor(s.time*1e6+1e-5)>>>0;type='uint32_t';break;case 'delay':case 'delayMicroseconds':if(name==='delay'&&s.frames.some(f=>f.interrupt))fail('delay() no funciona dentro de una interrupción');if(!Number.isFinite(a[0])||a[0]<0||a[0]>86400000)fail('Retardo fuera del rango permitido');s.sleepUntil=s.time+a[0]/(name==='delay'?1000:1e6);break;
 case 'map':{type='int32_t';const m=a.map(v=>cast(v,type));if(m[2]===m[1])fail('map() tiene un rango de entrada nulo');v=Math.trunc((m[0]-m[1])*(m[4]-m[3])/(m[2]-m[1]))+m[3];break;}case 'constrain':if(a[1]>a[2])fail('constrain() necesita mínimo ≤ máximo');v=Math.max(a[1],Math.min(a[2],a[0]));type=args[0]?.type||'int';break;case 'min':case 'max':{type=arithmeticType(args[0],args[1],board);const x=cast(a[0],type),y=cast(a[1],type);v=(name==='min'?x<y:x>y)?x:y;break;}case 'abs':v=Math.abs(a[0]);type=args[0]?.type||'int';break;case 'round':case 'floor':case 'ceil':case 'sqrt':case 'pow':case 'sin':case 'cos':case 'tan':v=name==='round'?rounded(a[0]):Math[name](...a);
 // In the boards with an AVR round() is a macro that gives a long: round(5.0)/2 is a division of integers.
 type=name==='round'&&b.avr?'long':'double';break;
 case 'tone':{const pin=p();output(pin);if(!Number.isFinite(a[1])||a[1]<=0||a[1]>1e7)fail('Frecuencia de tono inválida');if(a.length===3&&(!Number.isFinite(a[2])||a[2]<0||a[2]>86400000))fail('Duración de tono inválida');s.pins[pin].pwm=null;delete s.pins[pin].dac;s.pins[pin].digital=0;s.pins[pin].tone={frequency:a[1],started:s.time,until:a.length===3?s.time+a[2]/1000:null};break;}case 'noTone':{const q=s.pins[p()];q.tone=null;q.digital=0;break;}
 case 'ledcSetup':if(!Number.isInteger(a[0])||a[0]<0||a[0]>15||a[1]<=0||a[1]>1e7||!Number.isInteger(a[2])||a[2]<1||a[2]>16)fail('Configuración LEDC inválida');s.channels[a[0]]={frequency:a[1],bits:a[2],pin:s.channels[a[0]]?.pin??null};v=a[1];type='double';break;case 'ledcAttach':{const pin=p();output(pin);if(a[1]<=0||a[1]>1e7||!Number.isInteger(a[2])||a[2]<1||a[2]>16)fail('Configuración LEDC inválida');s.ledc[pin]={frequency:a[1],bits:a[2]};v=1;break;}case 'ledcAttachPin':{const pin=p();output(pin);const c=s.channels[a[1]];if(!c)fail('Canal LEDC no configurado');c.pin=pin;s.ledc[pin]={frequency:c.frequency,bits:c.bits,channel:a[1]};break;}case 'ledcWrite':{const [pin,config]=ledcOf(s,a[0]);if(!config)fail('LEDC requiere ledcAttach o ledcSetup/ledcAttachPin');output(pin);s.pins[pin].pwm={duty:Math.max(0,Math.min(2**config.bits-1,a[1]))/(2**config.bits-1),frequency:config.frequency};s.pins[pin].tone=null;delete s.pins[pin].dac;v=1;break;}case 'ledcWriteTone':{const [pin,config]=ledcOf(s,a[0]);if(!config||a[1]<0||a[1]>1e7)fail('LEDC tono no configurado o inválido');output(pin);s.pins[pin].tone=null;delete s.pins[pin].dac;s.pins[pin].digital=0;s.pins[pin].pwm=a[1]?{frequency:a[1],duty:.5}:null;v=a[1];type='double';break;}case 'dacWrite':{const pin=p();if(!b.dacPins.includes(pin))fail(`GPIO${pin} no tiene DAC`);output(pin);s.pins[pin].pwm=null;s.pins[pin].tone=null;s.pins[pin].dac=Math.round(Math.max(0,Math.min(255,a[1])))/255;break;}
 case 'isnan':v=Number.isNaN(a[0])?1:0;break;case 'bitRead':if(isFloat(args[0])){v=cast(a[0],'uint32_t')>>>a[1]&1;break;}return binary('&',binary('>>',args[0],args[1],board),scalar(1,numericType('int',board)),board);case 'bit':v=2**a[0];type='uint32_t';break;case 'highByte':v=a[0]>>8&255;type='uint8_t';break;case 'lowByte':v=a[0]&255;type='uint8_t';break;
 case 'randomSeed':s.random=Math.abs(Math.trunc(a[0]))%2147483647||1;break;case 'random':{s.random=(s.random||1)*48271%2147483647;const low=a.length>1?a[0]:0,high=a.at(-1);v=high>low?low+s.random%(high-low):low;type='int32_t';break;}
 case 'digitalPinToInterrupt':{const pin=p();v=b.interrupts?b.interrupts.indexOf(pin):pin;break;}
 case 'attachInterrupt':{const pin=b.interrupts?b.interrupts[a[0]]:a[0];if(pin===undefined||!b.gpios.includes(pin))fail('Ese pin no tiene interrupción externa');if(typeof a[1]!=='string')fail('attachInterrupt necesita el nombre de una función');if(![0,1,2,3].includes(a[2]))fail('Modo de interrupción inválido: usá LOW, CHANGE, FALLING o RISING');s.watch={...s.watch,[pin]:{fn:a[1],mode:a[2],last:voltage(pin)>=.5*b.voltage}};break;}
 case 'detachInterrupt':{const pin=b.interrupts?b.interrupts[a[0]]:a[0];if(s.watch)delete s.watch[pin];if(s.pending)s.pending=s.pending.filter(q=>q.pin!==String(pin));break;}
 case 'interrupts':s.masked=false;break;case 'noInterrupts':s.masked=true;break;
 case '__spi':v=s.spiSettings[a[0]][a[1]];type='double';break;
 case 'SPISettings':{const wanted=[a[0]??4e6,a[1]??1,a[2]??0];if(!(wanted[0]>0))fail('Frecuencia SPI inválida');s.spiSettings??=[];v=s.spiSettings.findIndex(q=>q.every((x,i)=>x===wanted[i]));if(v<0)v=s.spiSettings.push(wanted)-1;break;}
 case '__drive':{const pin=p(),q=s.pins[pin];if(b.inputOnly.includes(pin))fail(`GPIO${pin} es sólo entrada`);q.pwm=null;q.tone=null;delete q.dac;q.digital=0;q.mode=['OUTPUT','INPUT','INPUT_PULLUP'][a[1]];break;}
 case '__wait':s.sleepUntil=s.time+a[0];break;
 case '__until':{const pin=p();if((voltage(pin)>=.5*b.voltage?1:0)!==(a[1]?1:0)){s.sleepUntil=s.time+a[2];s.waiting={pin,level:a[1]?1:0};}break;}
 case 'Timer1.initialize':case 'Timer1.setPeriod':case 'Timer1.attachInterrupt':case 'Timer1.detachInterrupt':case 'Timer1.start':case 'Timer1.stop':case 'MsTimer2.set':case 'MsTimer2.start':case 'MsTimer2.stop':case 'timerBegin':case 'timerAttachInterrupt':case 'timerAlarm':case 'timerAlarmWrite':case 'timerAlarmEnable':case 'timerAlarmDisable':{
  if(name.startsWith('timer')&&!b.ledc)fail(`${name} sólo está disponible en ESP32`);
  const [family,action]=name.includes('.')?name.split('.'):['esp',name.slice(5)];s.timers??={};
  if(action==='Begin'){v=Object.keys(s.timers).filter(k=>k.startsWith('esp')).length;s.timers['esp'+v]={tick:a.length===3?a[1]/8e7:1/a[0],period:0,next:null,fn:null,on:false};break;}
  const key=family==='esp'?'esp'+a[0]:family,t=s.timers[key]??={tick:1e-6,period:1,next:null,fn:null,on:true},period=seconds=>{if(!(seconds>=1e-6))fail('Período de temporizador inválido');t.period=seconds;};
  if(action==='initialize')period((a[0]??1e6)*1e-6);else if(action==='setPeriod')period(a[0]*1e-6);
  else if(action==='attachInterrupt'){t.fn=a[0];if(a.length>1)period(a[1]*1e-6);t.on=true;}
  else if(action==='set'){period(a[0]*1e-3);t.fn=a[1];t.on=false;}
  else if(action==='AttachInterrupt')t.fn=a[1];
  else if(action==='Alarm'||action==='AlarmWrite'){period(a[1]*t.tick);t.once=!a[2];if(action==='Alarm')t.on=true;}
  else if(action==='detachInterrupt')t.fn=null;
  else t.on=['start','AlarmEnable'].includes(action);
  t.next=t.on&&t.fn&&t.period?s.time+t.period:null;break;}
 default:fail(`API no compatible: ${name}`);}return scalar(cast(v,numericType(type,board)),numericType(type,board));}
function finishFrame(s,compiled,value){const f=s.frames.pop();s.stack.length=f.base;if(f.interrupt){s.sleepUntil=f.interrupt.sleepUntil??null;s.waiting=f.interrupt.waiting??null;return;}if(s.frames.length){s.stack.push(scalar(cast(value,compiled.functions[f.fn].type==='void'?'int':compiled.functions[f.fn].type),compiled.functions[f.fn].type==='void'?'int':compiled.functions[f.fn].type));return;}if(s.phase==='init'){s.phase='setup';s.frames.push({fn:'setup',pc:0,scopes:[{}],base:0});}else{s.phase='loop';s.frames.push({fn:'loop',pc:0,scopes:[{}],base:0});}}
// The text that print() makes of its arguments.
export function printed(args,a,board){let text='';const shown=(x,n)=>!Number.isFinite(x)?Number.isNaN(x)?'nan':x<0&&board==='esp8266'?'-inf':'inf':Math.abs(x)>4294967040&&board!=='esp8266'?'ovf':x.toFixed(n);if(a.length){if(a[0]===null)text='';else if(typeof a[0]==='string')text=a[0];else if(args[0]?.type==='char'&&a.length===1)text=String.fromCharCode(a[0]&255);else if(a.length===2){if(isFloat(args[0])){if(!Number.isInteger(a[1])||a[1]<0||a[1]>12)fail('Cantidad de decimales fuera de rango');text=shown(a[0],a[1]);}else{if(![2,8,10,16].includes(a[1]))fail('Base de impresión inválida');text=(a[1]===10?Math.trunc(a[0]):cast(a[0],'uint32_t')).toString(a[1]).toUpperCase();}}else text=isFloat(args[0])?shown(a[0],2):String(a[0]);}return text;}
// Serial is also the monitor of the program: what it prints shows there, and what is typed there is
// read from it. A port whose pins are connected to something is a real line besides.
function serialCall(method,port,args,a,s,env,board){
 const b=boardSpecs[board],queue=()=>port===0?s.serialQueue:s.ports?.[port]?.queue||[];let v=0,type='int32_t';
 const send=(bytes,shown)=>{if(port===0)s.serialOutput=(s.serialOutput+shown).slice(-16384);const until=sendBytes(s,port,bytes,b.avr?64:128);if(until>s.time)s.sleepUntil=until;v=bytes.length;};
 switch(method){
  case 'begin':{if(!Number.isFinite(a[0])||a[0]<=0)fail('Baud rate inválido');if(a.length>1&&a[1]!==6)fail('El puerto serie sólo admite el formato 8N1');if(port===0)s.baud=a[0];
   const own=b.uarts[port]||[null,null],moved=s.portPins?.[port]||{},given=k=>a.length>2&&a[k]>=0?pinNumber(board,a[k]):undefined,rx=given(2)??moved.rx??own[0],tx=given(3)??moved.tx??own[1];if(tx!==null&&b.inputOnly.includes(tx))fail(`GPIO${tx} es sólo entrada`);beginPort(s,port,{baud:a[0],rx,tx},env);break;}
  case 'end':endPort(s,port);break;
  case 'setRX':case 'setTX':{const pin=pinNumber(board,a[0]);s.portPins={...s.portPins,[port]:{...s.portPins?.[port],[method==='setRX'?'rx':'tx']:pin}};break;}
  case 'print':case 'println':{const text=printed(args,a,board);send([...new TextEncoder().encode(text+(method==='println'?'\r\n':''))],text+(method==='println'?'\n':''));break;}
  case 'write':{if(typeof a[0]==='string'){send([...new TextEncoder().encode(a[0])],a[0]);break;}const byte=cast(a[0],'uint8_t');send([byte],String.fromCharCode(byte));break;}
  case 'available':v=queue().length;break;case 'read':{const q=queue();v=q.length?q.shift():-1;break;}case 'peek':v=queue()[0]??-1;break;
  case 'flush':{const until=finished(s,port);if(until>s.time)s.sleepUntil=until;break;}
  case 'wait':v=queue().length?0:a[0];type='double';break;
  case 'limit':if(a.length)s.limits={...s.limits,[port]:a[0]};v=s.limits?.[port]??1000;type='double';break;
 }return {v,type};
}

// ---- The machine -----------------------------------------------------------------------------------
// Constants never change: the copies share them. What a pin holds is always replaced whole, except for the
// list of bytes of a serial line.
export function copyState(prior){
 // Separating the two maps with a rest pattern leaves objects that are slow to walk: this runs once per step.
 const s={},globals={},pins={};for(const k in prior)s[k]=k==='globals'||k==='pins'?null:copyData(prior[k]);
 for(const k in prior.globals){const g=prior.globals[k];globals[k]=g.constant?g:copyData(g);}
 for(const k in prior.pins){const p=prior.pins[k];pins[k]=p.uart?copyData(p):{...p};}
 s.globals=globals;s.pins=pins;return s;
}
const lettersOf=type=>/^(char|byte|u?int8_t)$/.test(type);
// The elements of a new array, from the values between its braces or the text between its quotes.
function arrayFrom(ins,values,size,columns){
 const wrong=()=>fail(`Array inválido: 1 a ${MAX_ELEMENTS} elementos e inicializador compatible`),zero=ins.type==='string'?'':ins.type==='cstring'?null:0,letters=lettersOf(ins.type),isWord=v=>letters&&typeof num(v)==='string';
 if(!ins.two){
  const word=values.length===1&&isWord(values[0])?num(values[0]):null;if(size===0)size=word===null?values.length:word.length+1;
  if(!Number.isInteger(size)||size<1||size>MAX_ELEMENTS||(word===null?values.length:word.length)>size)wrong();
  const list=new Array(size).fill(zero);if(word!==null)putText(list,0,word,undefined,into(ins.type));else values.forEach((v,i)=>list[i]=cast(v,ins.type));return list;
 }
 const rows=ins.rows,most=rows?rows.length:Math.ceil(values.length/(columns||1));if(size===0)size=most;
 if(!Number.isInteger(columns)||columns<1||!Number.isInteger(size)||size<1||size*columns>MAX_ELEMENTS||most>size)wrong();
 const list=new Array(size*columns).fill(zero);let k=0;
 if(rows)rows.forEach((n,row)=>{for(let j=0;j<n;j++){const v=values[k++];if(isWord(v)&&n===1){if(num(v).length>columns)wrong();putText(list,row*columns,num(v),columns,into(ins.type));}else{if(j>=columns)wrong();list[row*columns+j]=cast(v,ins.type);}}});
 else values.forEach((v,i)=>list[i]=cast(v,ins.type));
 return list;
}
// Binds the arguments of a call to the names of the function.
function bind(s,fn,args,label){
 const scope={},wrong=text=>fail(`${label.replace(/__\d+$/,'').replace('__','.')}: ${text}`);
 fn.params.forEach((p,i)=>{
  const a=args[i],alias=a?.type==='array'||a?.type==='reference',word=p.type==='string'||p.type==='cstring';
  if(alias){
   if(p.array||p.reference||p.type==='cstring'&&a.type==='array'){scope[p.name]={alias:a.value,value:0,type:p.type,...(a.type==='reference'&&!p.array?{element:true}:{}),...(p.constant?{constant:true}:{})};return;}
   if(!word)wrong('no acepta un array');
   const q=arrayOf(s,a,label,true);scope[p.name]={value:q.list?untilZero(q.list,q.offset):cast(q.d.value,p.type),type:p.type,constant:p.constant};return;
  }
  if(p.array){const text=num(a);if(typeof text!=='string'||!lettersOf(p.type))wrong('se esperaba un array');scope[p.name]={value:text,type:'cstring',constant:p.constant};return;}
  scope[p.name]={value:cast(a,p.type),type:p.type,constant:p.constant};
 });
 return scope;
}
// Whether a program that sleeps gets to an instant without anything happening to it.
function undisturbed(prior,until,level){
 if(prior.halted||prior.budgetExhausted||prior.sleepUntil===null||!(prior.sleepUntil>until+1e-12)||!(until+1e-12>=prior.time)||prior.pending?.length)return false;
 for(const pin in prior.pins)if(prior.pins[pin].tone)return false;
 for(const t in prior.timers)if(prior.timers[t].next!==null&&prior.timers[t].next<=until+1e-12)return false;
 // A port that only sends is looked at when the program runs again.
 if(prior.ports&&(prior.listening||prior.waiting||prior.watch||prior.timers)&&!quietPorts(prior,until,level))return false;
 const {waiting}=prior;if(waiting&&(waiting.port===undefined?level(waiting.pin)===!!waiting.level:(waiting.port===0?prior.serialQueue:prior.ports?.[waiting.port]?.queue||[]).length))return false;
 for(const pin in prior.watch){const w=prior.watch[pin],now=level(pin);if(now!==w.last||w.mode===0&&!now)return false;}
 return true;
}
// The registers of an ESP32 that move its pins: a bit for each one, from the 32 on in the second half.
function pinRegisters(s,board,level,until){
 const b=boardSpecs[board],each=(q,v,run)=>{for(let i=0;i<32;i++)if(v>>>i&1&&b.gpios.includes(q.from+i))run(q.from+i,s.pins[q.from+i]);},all=(q,test)=>{let w=0;for(let i=0;i<32;i++){const p=s.pins[q.from+i];if(p&&test(p,q.from+i))w|=1<<i;}return scalar(w>>>0,'uint32_t');};
 const write=(q,d,does)=>{
  // Two changes of a pin take time: without it the pulse would not exist in the circuit.
  let soon=false;each(q,d,(n,p)=>{if(!p.uart&&p.mode==='OUTPUT'&&p.digital!==does(n)&&p.changed===s.time)soon=true;});if(soon){s.sleepUntil=s.time+1e-7;s.repeat=true;return;}
  each(q,d,(n,p)=>{const v=does(n);if(p.uart)return;if(p.mode==='OUTPUT'&&p.digital!==v){p.changed=s.time;s.moved=until;}p.digital=v;p.pwm=null;p.tone=null;delete p.dac;});};
 const give=(q,d,on)=>each(q,d,(n,p)=>{if(b.inputOnly.includes(n))return;const was=p.mode;if(on)p.mode='OUTPUT';else if(p.mode==='OUTPUT')p.mode='INPUT';if(p.mode!==was)s.moved=until;});
 return {getRegister:q=>q.does==='in'?settling(s,until)?scalar(0,'uint32_t'):all(q,(p,n)=>level(n)):q.does==='put'?all(q,p=>p.digital):q.does==='gives'?all(q,p=>p.mode==='OUTPUT'):scalar(0,'uint32_t'),
  setRegister:(q,x)=>{const v=cast(x,'uint32_t');if(q.does==='set')write(q,v,()=>1);else if(q.does==='clear')write(q,v,()=>0);else if(q.does==='put')write(q,0xffffffff,n=>v>>>n-q.from&1);else if(q.does==='give')give(q,v,true);else if(q.does==='take')give(q,v,false);else if(q.does==='gives'){give(q,v,true);give(q,~v>>>0,false);}return scalar(v,'uint32_t');}};
}
/** What executes the instructions of a program on its state, one at a time. `call` does what the functions of Arduino do. */
export function interpreter(compiled,s,env,call=api){
 const board=compiled.board,notice=text=>noticeIn(s,text),stack=s.stack,pop=()=>{if(!stack.length)fail('Pila interna vacía');return stack.pop();},popMany=n=>stack.splice(stack.length-n,n),it={execute,idle:false};
 // quiet: this turn of loop() began here and changed nothing so far.
 let quiet=false;
 const store=(r,v)=>{const old=quiet?num(readRef(s,r)):0,result=writeRef(s,r,v);if(quiet)quiet=keeps(s,r,old);return result;};
 function declare(f,ins,entry){
  const scope=ins.global?s.globals:f.scopes.at(-1);
  if(Object.hasOwn(scope,ins.name))fail(`Variable duplicada: ${ins.name}`);
  if(ins.fixed&&!ins.global){const key=`${ins.fixed} ${ins.name} ${ins.line}`;s.globals[key]??=entry;scope[ins.name]={alias:{name:key,frame:-1},value:0};return;}
  scope[ins.name]=entry;
 }
 function execute(ins,f){
  switch(ins.op){
   case 'push':stack.push(scalar(typeof ins.v==='string'?ins.v:cast(ins.v,ins.type),ins.type));break;
   case 'pop':pop();break;
   case 'dup':stack.push({...stack.at(-1)});break;
   case 'ref':{const second=ins.indexed===2?num(pop()):null,index=ins.indexed?num(pop()):null;stack.push(second===null?{name:ins.name,index}:{name:ins.name,index,second});break;}
   case 'get':stack.push(readRef(s,pop()));break;
   // An argument: the value, or where it is for the functions that may change it.
   case 'getarg':{
    const r=pop();if(!ins.reference){const v=near(s,r.name);if(v!==null&&!v.alias&&!Array.isArray(v.value)){stack.push(readRef(s,r));break;}}
    const t=target(s,r),whole=wholeOf(t);
    if(whole||ins.reference&&(t.where.frame>=0||Object.hasOwn(s.globals,t.where.name)))stack.push({value:{...t.where,...(t.at!==null?{offset:t.at}:{}),...(t.row&&t.columns?{span:t.columns}:{})},type:whole?'array':'reference'});
    else stack.push(readRef(s,r));break;
   }
   case 'set':{const v=pop(),r=pop();stack.push(store(r,v));break;}
   case 'inc':{
    const r=pop(),own=r.index===null?near(s,r.name):null;
    if(own!==null&&(own.alias||own.type==='cstring')){const before=ins.post?textAt(s,r):null;if(movePointer(s,r,ins.amount)){quiet=false;stack.push(before??textAt(s,r));break;}}
    const old=readRef(s,r);if(typeof num(old)==='string')fail('Un String no se incrementa');const v=store(r,scalar(num(old)+ins.amount,old.type));stack.push(ins.post?old:v);break;}
   case 'cast':stack.push(scalar(cast(pop(),ins.type),ins.type));break;
   case 'bool':stack.push(scalar(truth(num(pop()))?1:0));break;
   case 'unary':{
    const a=pop(),v=num(a);
    if(ins.operator==='!'){stack.push(scalar(truth(v)?0:1,numericType('int',board)));break;}
    if(typeof v!=='number')fail('Operador numérico con una cadena');
    if(ins.operator==='~'&&isFloat(a))fail('El operador ~ necesita operandos enteros');
    const type=promotedType(a,board);stack.push(scalar(cast(ins.operator==='~'?type.endsWith('64_t')?-v-1:~v:ins.operator==='-'?-v:v,type),type));break;
   }
   case 'binary':{const b=pop(),a=pop();stack.push(binary(ins.operator,a,b,board,notice));break;}
   case 'text':{
    const args=popMany(ins.count),object=pop(),x=num(object);if(typeof x!=='string')fail(`${ins.method}() necesita un String`);
    const reader=textReaders[ins.method];
    if(reader)stack.push(scalar(cast(reader[3](x,args,(to,text,room)=>{const q=arrayOf(s,to,ins.method);if(!q.list)fail(`${ins.method}: se esperaba un array`);putText(q.list,q.offset,text,room,into(q.d.type));quiet=false;}),numericType(reader[2],board)),numericType(reader[2],board)));
    else stack.push(scalar(textWriters[ins.method][2](x,args),'string'));break;
   }
   case 'textset':{
    const args=popMany(ins.count),r=pop(),x=num(readRef(s,r));if(typeof x!=='string')fail(`${ins.method}() necesita un String`);
    store(r,scalar(textWriters[ins.method][2](x,args),'string'));stack.push(scalar(1));break;
   }
   case 'length':{const {d,offset,flat,span}=locate(s,ins.name),v=d.value;if(!Array.isArray(v)&&typeof v!=='string')fail(`${ins.name} no es un array`);stack.push(scalar(!flat&&d.columns?v.length/d.columns:span??v.length-(offset??0)));break;}
   case 'sizeof':{const {d,offset,flat}=locate(s,ins.name),each=bytesOf(d.type,board),columns=flat?0:d.columns||0;stack.push(scalar(each*(Array.isArray(d.value)?ins.indexed===0?d.value.length-(offset??0):ins.indexed===1&&columns?columns:1:1),numericType('unsigned_int',board)));break;}
   case 'jump':f.pc=ins.to;break;
   case 'jfalse':if(!truth(num(pop())))f.pc=ins.to;break;
   case 'jtrue':if(truth(num(pop())))f.pc=ins.to;break;
   case 'enter':f.scopes.push({});break;
   case 'leave':if(f.scopes.length<=1)fail('Ámbito interno inválido');f.scopes.pop();break;
   case 'unwind':f.scopes.splice(f.scopes.length-ins.count,ins.count);break;
   case 'declare':{const v=pop(),type=ins.type==='auto'?v.type:ins.type;declare(f,ins,{value:cast(v,type),type,constant:ins.constant});if(ins.global&&Object.keys(s.globals).length>MAX_CELLS)fail(`El sketch supera ${MAX_CELLS} variables/elementos activos`);break;}
   case 'declareArray':{
    const values=popMany(ins.count),columns=ins.two?num(pop()):0,size=num(pop()),type=ins.type==='auto'?values[0]?.type??'int':ins.type,list=arrayFrom({...ins,type},values,size,columns);
    if(cellsOf(s)+list.length>MAX_CELLS)fail(`El sketch supera ${MAX_CELLS} variables/elementos activos`);
    declare(f,ins,{value:list,type,constant:ins.constant,...(ins.two?{columns}:{})});break;
   }
   case 'declareRef':{const v=pop();declare(f,{...ins,fixed:null},v.type==='array'||v.type==='reference'?{alias:v.value,value:0,...(v.type==='reference'?{element:true}:{}),...(ins.constant?{constant:true}:{})}:{value:v.value,type:v.type,constant:ins.constant});break;}
   case 'call':{
    const args=popMany(ins.count);
    if(!Object.hasOwn(compiled.functions,ins.name)){
     if(!Object.hasOwn(allApis,ins.name)&&!(compiled.calls&&Object.hasOwn(compiled.calls,ins.name)))fail(`Función o API no compatible: ${ins.name}`);
     if(compiled.registers&&/^(REG_|(WRITE|READ|SET|CLEAR)_PERI_REG)/.test(ins.name)){const q=espRegisters(board).places.get(cast(args[0],'uint32_t'));if(!q)fail(`Ese registro no se simula: de un ESP32 están los de los pines (GPIO)`);if(/READ/.test(ins.name)){const v=env.getRegister(q);if(s.repeat){s.repeat=false;stack.push(...args);f.pc--;}else stack.push(v);break;}quiet=false;const v=cast(args[1],'uint32_t'),old=/SET|CLEAR|CLR/.test(ins.name)?env.getRegister(q).value:0,w=env.setRegister(q,scalar(/CLEAR|CLR/.test(ins.name)?(old&~v)>>>0:(old|v)>>>0,'uint32_t'));if(s.repeat){s.repeat=false;stack.push(...args);f.pc--;}else stack.push(w);break;}
     const pin=quiet&&writing.test(ins.name)?s.pins[num(args[0])]:null,before=pinState(pin),waiting=quiet&&ins.name.endsWith('.read')?s.serialQueue.length+Object.values(s.ports||{}).reduce((n,p)=>n+p.queue.length,0):1,result=call(ins.name,args,s,env,board);
     if(quiet&&!reading.test(ins.name))quiet=pin?s.sleepUntil===null&&pinState(pin).every((x,i)=>x===before[i]):waiting===0;
     if(s.repeat){s.repeat=false;stack.push(...args);f.pc--;}else stack.push(result);
     break;
    }
    if(s.frames.length>=32)fail('Recursión demasiado profunda (máximo 32 llamadas)');
    const scope=bind(s,compiled.functions[ins.name],args,ins.name);s.frames.push({fn:ins.name,pc:0,scopes:[scope],base:stack.length});break;
   }
   case 'return':
    finishFrame(s,compiled,pop());
    if(s.frames.length===1&&s.frames[0].pc===0&&s.phase==='loop'){it.idle=quiet&&!s.timers&&!s.pending?.length;quiet=true;}
    break;
   // The registers of the chip, for the sketches that use them.
   case 'getreg':{if(ins.runs)quiet=false;const v=env.getRegister(ins);if(s.repeat){s.repeat=false;f.pc--;}else stack.push(v);break;}
   case 'setreg':{quiet=false;const v=pop(),w=env.setRegister(ins,v);if(s.repeat){s.repeat=false;stack.push(v);f.pc--;}else stack.push(w);break;}
   default:fail('Instrucción interna no compatible');
  }
 }
 return it;
}
// What a pin puts in the circuit by itself. A PWM that only changes its width is still the same drive.
const driven=q=>`${q.mode} ${q.pwm&&q.pwm.duty>0&&q.pwm.duty<1?'pwm':q.digital} ${q.dac} ${q.tone?1:0}`;
const drives=new Set(['pinMode','digitalWrite','digitalToggle','analogWrite','dacWrite','__drive']),looksAt=new Set(['digitalRead','analogRead','analogReadMilliVolts','attachInterrupt','__until']);
// The voltages are those of the last step that was solved. After a pin changes, whoever reads one waits for the
// circuit to follow: otherwise a keyboard matrix, for example, would be read with the row that was active before.
// When the steps are longer than what the program does in them, the next one is the first that knows.
function settling(s,until){if(s.moved!==until)return false;s.sleepUntil=until+1e-6;s.repeat=true;return true;}
function pinCall(name,args,s,env,board){
 const until=env.time??0;if(looksAt.has(name)&&settling(s,until))return null;
 const pin=drives.has(name)?s.pins[num(args[0])]:null,before=pin?driven(pin):null,result=api(name,args,s,env,board);
 if(pin&&driven(pin)!==before)s.moved=until;return result;
}
/** Advance deterministic bytecode to time in seconds. Prior state is never mutated. */
export function advanceSketch(compiled,prior=null,env={}){
 const until=env.time??0;if(!Number.isFinite(until)||until<0)fail('Tiempo de simulación inválido');
 useBoard(boardSpecs[compiled.board]);const same=prior&&prior.identity===compiled.identity;
 // Asleep, with nothing that wakes it before nor anything to note down: the state is the same one.
 const read=(pin,mode)=>{const v=typeof env.voltages==='function'?env.voltages(pin):env.voltages?.[pin];return v===undefined?mode==='INPUT_PULLUP':v>=.5*boardSpecs[compiled.board].voltage;};
 if(same&&(env.serialInput===undefined||String(env.serialInput)===prior.serialInputConsumed)&&undisturbed(prior,until,pin=>read(pin,prior.pins[pin].mode)))return prior;
 const s=same?copyState(prior):initial(compiled,env),board=compiled.board;
 if(until+1e-12<s.time)fail('El tiempo del microcontrolador no puede retroceder');
 if(s.halted)return s;
 if(prior&&s.budgetExhausted&&s.sleepUntil===null)s.time=until;
 const input=String(env.serialInput??s.serialInputConsumed);
 if(input!==s.serialInputConsumed){
  const added=input.startsWith(s.serialInputConsumed)&&input.length>=(s.serialInputLength??0)?input.slice(s.serialInputLength??s.serialInputConsumed.length):input;
  // All that a project may have written for it waits for the program to read it.
  for(const c of added)s.serialQueue.push(c.charCodeAt(0));if(s.serialQueue.length>MAX_INPUT)s.serialQueue=s.serialQueue.slice(-MAX_INPUT);s.serialInputConsumed=input.slice(0,16384);s.serialInputLength=input.length;
 }
 // Pins are read once, with the levels of this instant.
 const level=pin=>read(pin,s.pins[pin].mode);
 const wake=()=>{s.time=Math.max(s.time,Math.min(until,s.sleepUntil));s.sleepUntil=null;s.waiting=null;};
 if(s.ports){receive(s,until,level);if(s.waiting?.port!==undefined&&(s.waiting.port===0?s.serialQueue:s.ports[s.waiting.port]?.queue||[]).length)wake();}
 if(s.waiting&&s.waiting.port===undefined&&level(s.waiting.pin)===!!s.waiting.level)wake();
 // Like the hardware, each pin keeps one request while interrupts are off, and that of a low level lasts as long as the level.
 if(s.watch)for(const [pin,w]of Object.entries(s.watch)){const now=level(pin);if((w.mode===0?!now:now!==w.last&&(w.mode===1||w.mode===3===now))&&!s.pending?.some(q=>q.pin===pin))(s.pending??=[]).push({pin,fn:w.fn});else if(w.mode===0&&now&&s.pending?.length)s.pending=s.pending.filter(q=>q.pin!==pin);w.last=now;}
 // An interrupt takes the place of the program between two instructions, or during a wait.
 const interrupt=(fn,at)=>{s.time=Math.max(s.time,Math.min(until,at));s.frames.push({fn,pc:0,scopes:[{}],base:s.stack.length,interrupt:{sleepUntil:s.sleepUntil,waiting:s.waiting??null}});s.sleepUntil=null;s.waiting=null;};
 const attend=()=>{
  if(s.masked||s.phase==='init'||s.frames.some(f=>f.interrupt))return;
  const limit=s.sleepUntil===null?s.time:Math.min(until,s.sleepUntil);
  let first=null;for(const t of Object.values(s.timers||{}))if(t.next!==null&&t.next<=limit+1e-12&&(!first||t.next<first.next))first=t;
  if(first){const at=first.next;first.next=first.once?null:at+Math.max(1,Math.floor((limit-at)/first.period/1000))*first.period;interrupt(first.fn,at);return;}
  if(s.pending?.length)interrupt(s.pending.shift().fn,limit);
 };
 const {stack}=s,budget=Math.max(1,Math.min(100000,Math.trunc(env.maxInstructions??4096)));
 let executed=0,lastLine=1;s.budgetExhausted=false;const it=interpreter(compiled,s,compiled.registers?{...env,...pinRegisters(s,board,level,until)}:env,pinCall);
 let name=null,fn=null;
 try{
  while(executed<budget&&!it.idle){
   if(s.timers||s.pending?.length)attend();
   if(s.sleepUntil!==null){if(s.sleepUntil>until+1e-12)break;s.time=Math.min(until,s.sleepUntil);s.sleepUntil=null;s.waiting=null;}
   const f=s.frames[s.frames.length-1];if(f.fn!==name){name=f.fn;fn=compiled.functions[name];}
   const ins=fn.code[f.pc++];if(!ins)fail('Programa interno fuera de rango');
   if(!fn.library)lastLine=ins.line;executed++;it.execute(ins,f);
   if(stack.length>4096)fail('Pila del sketch demasiado grande');
  }
  s.budgetExhausted=it.idle||executed>=budget;s.steps+=executed;
  if(s.budgetExhausted&&(s.sleepUntil===null||s.sleepUntil<=until)){s.time=until;s.sleepUntil=null;}
  for(const q of Object.values(s.pins))if(q.tone?.until!==null&&q.tone?.until!==undefined&&q.tone.until<=until)q.tone=null;
 }catch(e){s.error={message:e.message.replace(/ \(línea \d+\)$/,''),line:lastLine};s.halted=true;}
 return s;
}
