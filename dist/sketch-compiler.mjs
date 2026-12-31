// The second half of the sketch interpreter: from the tree to the instructions that the runtime executes
// one by one. A structure becomes loose variables (p.x, p.y), and an array of structures, an array for each
// of its fields, so that the runtime only knows numbers, texts and arrays.
import {boardSpecs} from './mcu-board.mjs';
import {sketchLibraries,coreFunctions,streamFunctions} from './sketch-library.mjs';
import {fail,preprocess,parseTokens,isStep,walked} from './sketch-parser.mjs';
import {textReaders,textWriters} from './sketch-text.mjs';
import {chipMacros,chipTokens,chipUse} from './sketch-registers.mjs';
import {boardChips} from './avr/chips.mjs';

// ---- What a sketch can call: name → [least, most arguments] ----------------------------------------
export const apis={pinMode:[2,2],digitalWrite:[2,2],digitalRead:[1,1],analogRead:[1,1],analogWrite:[2,2],millis:[0,0],micros:[0,0],delay:[1,1],delayMicroseconds:[1,1],map:[5,5],constrain:[3,3],min:[2,2],max:[2,2],abs:[1,1],round:[1,1],floor:[1,1],ceil:[1,1],sqrt:[1,1],pow:[2,2],sin:[1,1],cos:[1,1],tan:[1,1],tone:[2,3],noTone:[1,1],ledcAttach:[3,3],ledcWrite:[2,2],ledcSetup:[3,3],ledcAttachPin:[2,2],ledcWriteTone:[2,2],dacWrite:[2,2],attachInterrupt:[3,3],detachInterrupt:[1,1],digitalPinToInterrupt:[1,1],interrupts:[0,0],noInterrupts:[0,0],bitRead:[2,2],bit:[1,1],highByte:[1,1],lowByte:[1,1],isnan:[1,1],random:[1,2],randomSeed:[1,1],timerBegin:[1,3],timerAttachInterrupt:[2,3],timerAlarm:[4,4],timerAlarmWrite:[3,3],timerAlarmEnable:[1,1],timerAlarmDisable:[1,1],SPISettings:[0,3],__spi:[2,2],__drive:[2,2],__wait:[1,1],__until:[3,3]};
// A sketch may have its own function with one of these names.
const one=[1,1],many=(least,most=32)=>[least,most];
const softApis={
 log:one,log10:one,log2:one,exp:one,atan:one,atan2:[2,2],asin:one,acos:one,sinh:one,cosh:one,tanh:one,cbrt:one,lround:one,isinf:one,isfinite:one,hypot:[2,2],fmod:[2,2],sq:one,radians:one,degrees:one,trunc:one,
 isDigit:one,isAlpha:one,isAlphaNumeric:one,isSpace:one,isUpperCase:one,isLowerCase:one,isPunct:one,isPrintable:one,isHexadecimalDigit:one,toupper:one,tolower:one,
 String:[0,2],F:one,__byteAt:one,strlen:one,strcmp:[2,2],strncmp:[3,3],strcasecmp:[2,2],strcpy:[2,2],strncpy:[3,3],strcat:[2,2],strncat:[3,3],strstr:[2,2],strchr:[2,2],strtok:[2,2],atoi:one,atof:one,strtol:[3,3],
 sprintf:many(2),snprintf:many(3),__format:many(1),__printed:[1,2],itoa:[3,3],dtostrf:[4,4],memset:[3,3],memcpy:[3,3],
 makeWord:[2,2],yield:[0,0],digitalToggle:one,analogReference:one,analogReadResolution:one,analogWriteResolution:one,analogWriteFreq:one,analogWriteRange:one,analogReadMilliVolts:one,ledcDetach:one,__servo:[2,2],__servoRead:one,
};
// Other names of the same functions.
const aliases={fabs:'abs',fabsf:'abs',lroundf:'lround',roundf:'round',floorf:'floor',ceilf:'ceil',sqrtf:'sqrt',powf:'pow',sinf:'sin',cosf:'cos',tanf:'tan',logf:'log',log10f:'log10',expf:'exp',atanf:'atan',atan2f:'atan2',fmodf:'fmod',fmin:'min',fmax:'max',truncf:'trunc',
 isdigit:'isDigit',isalpha:'isAlpha',isalnum:'isAlphaNumeric',isspace:'isSpace',isWhitespace:'isSpace',isupper:'isUpperCase',islower:'isLowerCase',ispunct:'isPunct',isprint:'isPrintable',isxdigit:'isHexadecimalDigit',toUpperCase:'toupper',toLowerCase:'tolower',
 PSTR:'F',pgm_read_byte:'__byteAt',pgm_read_byte_near:'__byteAt',pgm_read_word:'F',pgm_read_word_near:'F',pgm_read_dword:'F',pgm_read_dword_near:'F',pgm_read_float:'F',pgm_read_float_near:'F',pgm_read_ptr:'F',
 strlen_P:'strlen',strcmp_P:'strcmp',strncmp_P:'strncmp',strcasecmp_P:'strcasecmp',strcpy_P:'strcpy',strncpy_P:'strncpy',strcat_P:'strcat',strstr_P:'strstr',sprintf_P:'sprintf',snprintf_P:'snprintf',memcpy_P:'memcpy',atol:'atoi',strtoul:'strtol',strtod:'atof',utoa:'itoa',ltoa:'itoa',ultoa:'itoa',
 cli:'noInterrupts',sei:'interrupts',BIT:'bit',ledcDetachPin:'ledcDetach',analogWriteFrequency:'analogWriteFreq'};
// The arguments that are arrays where the function writes, or reads byte by byte.
const buffers={sprintf:[0],snprintf:[0],strcpy:[0],strncpy:[0],strcat:[0],strncat:[0],itoa:[1],dtostrf:[3],memset:[0],memcpy:[0,1],strtok:[0],'EEPROM.get':[1],'EEPROM.put':[1]};
// The methods of a serial port. The libraries reach any of them as __uart.method(port, …).
export const portMethods={begin:[1,4],end:[0,0],print:[1,2],println:[0,2],write:[1,1],available:[0,0],read:[0,0],peek:[0,0],flush:[0,0],setRX:[1,1],setTX:[1,1],wait:[1,1]},SOFTWARE=100;
for(const [method,[low,high]]of Object.entries(portMethods))apis['__uart.'+method]=[low+1,high+1];
// How long a port waits for what it reads, in ms: with two arguments it is set.
apis['__uart.limit']=[1,2];
export const portCall=/^(?:Serial(\d?)|__uart)\.(\w+)$/;
const moduleApis={'TimerOne.h':{'Timer1.initialize':[0,1],'Timer1.attachInterrupt':[1,2],'Timer1.detachInterrupt':[0,0],'Timer1.setPeriod':[1,1],'Timer1.start':[0,0],'Timer1.stop':[0,0]},'MsTimer2.h':{'MsTimer2.set':[2,2],'MsTimer2.start':[0,0],'MsTimer2.stop':[0,0]},'EEPROM.h':{'EEPROM.read':[1,1],'EEPROM.write':[2,2],'EEPROM.update':[2,2],'EEPROM.get':[2,2],'EEPROM.put':[2,2],'EEPROM.length':[0,0],'EEPROM.begin':[0,1],'EEPROM.commit':[0,0],'EEPROM.end':[0,0]}};
export const allApis={...apis,...softApis,...Object.fromEntries(['','1','2','3'].flatMap(n=>Object.keys(portMethods).map(m=>['Serial'+n+'.'+m,portMethods[m]]))),...Object.assign({},...Object.values(moduleApis))};
export const takesFunction=/^(attachInterrupt|timerAttachInterrupt|Timer1\.attachInterrupt|MsTimer2\.set)$/;
const onlyLedc=/^(ledc|dacWrite|analogReadMilliVolts)/;

// ---- Constants and types of each board --------------------------------------------------------------
export const constantsFor=b=>({HIGH:1,LOW:0,INPUT:0,OUTPUT:1,INPUT_PULLUP:2,DEC:10,HEX:16,OCT:8,BIN:2,LED_BUILTIN:b.ledPin,PI:Math.PI,TWO_PI:2*Math.PI,HALF_PI:Math.PI/2,true:1,false:0,...b.analogNames});
// Names that a sketch may use for its own things: declaring them again replaces them.
export const looseConstants=(b,modules)=>({...Object.fromEntries((b.uarts||[]).map((_,n)=>['Serial'+(n||''),1])),SERIAL_8N1:6,NULL:0,nullptr:0,LOW_LEVEL:0,CHANGE:1,FALLING:2,RISING:3,MSBFIRST:1,LSBFIRST:0,NAN:NaN,INFINITY:Infinity,INPUT_PULLDOWN:3,M_PI:Math.PI,EULER:Math.E,M_E:Math.E,DEG_TO_RAD:Math.PI/180,RAD_TO_DEG:180/Math.PI,INT8_MAX:127,UINT8_MAX:255,INT16_MAX:32767,UINT16_MAX:65535,INT32_MAX:2147483647,UINT32_MAX:4294967295,LONG_MAX:2147483647,ULONG_MAX:4294967295,INT_MAX:b.avr?32767:2147483647,UINT_MAX:b.avr?65535:4294967295,
 ...(b.avr?{DEFAULT:1,EXTERNAL:0,INTERNAL:3,INTERNAL1V1:3,INTERNAL2V56:4}:{ADC_0db:0,ADC_2_5db:1,ADC_6db:2,ADC_11db:3}),
 SPI_MODE0:0,SPI_MODE1:1,SPI_MODE2:2,SPI_MODE3:3,...Object.fromEntries([2,4,8,16,32,64,128].map(n=>['SPI_CLOCK_DIV'+n,n])),...(b.i2c?{SDA:b.i2c[0],SCL:b.i2c[1]}:{}),...(b.spi?{SS:b.spi[0],MOSI:b.spi[1],MISO:b.spi[2],SCK:b.spi[3]}:{}),...(b.pinNames||{}),__SDA:b.i2c?.[0]??-1,__SCL:b.i2c?.[1]??-1,__SS:b.spi?.[0]??-1,__MOSI:b.spi?.[1]??-1,__MISO:b.spi?.[2]??-1,__SCK:b.spi?.[3]??-1,__AVR:b.avr?1:0,__WIRE:b.avr?32:128,...Object.assign({},...modules.map(m=>sketchLibraries[m]?.constants))});
// What the compiler of each board defines, for #if and #ifdef.
const boardDefines={arduino:['__AVR__','__AVR_ATmega328P__','ARDUINO_AVR_UNO','ARDUINO_ARCH_AVR'],atmega328:['__AVR__','__AVR_ATmega328P__','ARDUINO_ARCH_AVR'],arduinomega:['__AVR__','__AVR_ATmega2560__','ARDUINO_AVR_MEGA2560','ARDUINO_ARCH_AVR'],arduinomicro:['__AVR__','__AVR_ATmega32U4__','ARDUINO_AVR_LEONARDO','ARDUINO_ARCH_AVR'],attiny85:['__AVR__','__AVR_ATtiny85__','ARDUINO_ARCH_AVR'],esp32:['ESP32','ARDUINO_ARCH_ESP32','CONFIG_IDF_TARGET_ESP32'],esp32c3:['ESP32','ARDUINO_ARCH_ESP32','CONFIG_IDF_TARGET_ESP32C3'],esp32s3:['ESP32','ARDUINO_ARCH_ESP32','CONFIG_IDF_TARGET_ESP32S3'],esp8266:['ESP8266','ARDUINO_ARCH_ESP8266'],pico:['ARDUINO_ARCH_RP2040','PICO_RP2040','ARDUINO_RASPBERRY_PI_PICO'],bluepill:['STM32F1xx','STM32F103xB','ARDUINO_ARCH_STM32','ARDUINO_BLUEPILL_F103C8']};
const definesOf=(board,clock)=>({ARDUINO:10819,...Object.fromEntries((boardDefines[board]||[]).map(n=>[n,1])),F_CPU:clock||(boardSpecs[board].avr?boardChips[board][1]:board==='pico'?133e6:board==='bluepill'?72e6:board==='esp32c3'||board==='esp8266'?160e6:240e6)});

export function numericType(type,board,value=null){
 const avr=boardSpecs[board].avr;
 if(type==='int')return avr&&(!Number.isFinite(value)||value===null||value>=-32768&&value<=32767)?'int16_t':'int32_t';
 if(type==='hex_int')return avr?'uint16_t':'int32_t';if(type==='unsigned_int')return avr?'uint16_t':'uint32_t';
 if(type==='long')return 'int32_t';if(type==='short')return 'int16_t';if(type==='double'&&avr)return 'float';return type;
}
export const isText=type=>type==='string'||type==='cstring';
const BYTES={bool:1,byte:1,char:1,uint8_t:1,int8_t:1,uint16_t:2,int16_t:2,uint32_t:4,int32_t:4,float:4,double:8,int64_t:8,uint64_t:8};
export const bytesOf=(type,board)=>{const t=numericType(type,board),avr=boardSpecs[board].avr;return t==='cstring'?avr?2:4:t==='string'?avr?6:16:BYTES[t]??(avr?2:4);};

// What sizeof gives, and what the functions of the core do.
const SIZE='unsigned_int',isEspRegister=q=>q.at>65535||q.wide===undefined;
const answers={millis:'uint32_t',micros:'uint32_t',pulseIn:'uint32_t',bit:'uint32_t',analogReadMilliVolts:'uint32_t',map:'long',random:'long',lround:'long',atoi:'long',strtol:'long',highByte:'uint8_t',lowByte:'uint8_t','EEPROM.read':'uint8_t',makeWord:'uint16_t',strlen:SIZE,String:'string',digitalRead:'int',analogRead:'int',isnan:'int',isinf:'int',isfinite:'int',toupper:'int',tolower:'int','Serial.read':'int','Serial.peek':'int','Serial.available':'int',strcmp:'int',strncmp:'int',...Object.fromEntries('atof floor ceil sqrt pow sin cos tan log log2 log10 exp asin acos atan atan2 sinh cosh tanh cbrt hypot trunc fmod radians degrees'.split(' ').map(n=>[n,'double'])),...Object.fromEntries('isDigit isAlpha isAlphaNumeric isSpace isUpperCase isLowerCase isPunct isPrintable isHexadecimalDigit'.split(' ').map(n=>[n,'int']))};

// ---- Tree to instructions ---------------------------------------------------------------------------
const number=(v,line,type='int')=>({kind:'literal',v,type,line}),variable=(name,line)=>({kind:'var',name,line});
export function compileAst(ast,board,extraApis={},chip=null,modules=[]){
 const spec=boardSpecs[board],given={...constantsFor(spec),...looseConstants(spec,modules)},functions=Object.create(null),usable={...apis,...softApis,...extraApis},structs=ast.structs||{};
 for(let n=0;n<spec.uarts.length;n++)for(const m in portMethods)if(m!=='wait')usable['Serial'+(n||'')+'.'+m]=portMethods[m];
 const registerOf=e=>e.kind==='var'&&chip?.registers.get(e.name)||null;
 const can=name=>Object.hasOwn(usable,name),own=name=>Object.hasOwn(ast.functions,name)?ast.functions[name]:null;
 // The loose variables of a structure, with the names that they take after the name of the whole.
 const leaves=(struct,prefix='')=>structs[struct].flatMap(f=>f.struct?leaves(f.struct,`${prefix}${f.name}.`).map(q=>({...q,dims:[...f.dims,...q.dims]})):[{...f,name:prefix+f.name}]);
 const member=(e,field)=>e.kind==='address'?member(e.of,field):e.kind==='var'||e.kind==='index'?{...e,name:`${e.name}.${field}`}:fail('Se esperaba el nombre de una estructura',e.line);
 // The types of the global variables: the functions come before them.
 const globalTypes=new Map();for(const s of ast.globals)for(const d of s.decls||[])if(d.struct)for(const q of leaves(d.struct))globalTypes.set(`${d.name}.${q.name}`,{type:q.type,many:d.dims.length+q.dims.length>0});else globalTypes.set(d.name,{type:d.type,many:d.dims.length>0,init:d.init});
 const globalShapes=new Map();for(const s of ast.globals)for(const d of s.decls||[])if(d.struct)globalShapes.set(d.name,d);
 let shapes=[globalShapes];
 // The structure that a name stands for, if it does: p, or line.start inside another one.
 function shapeOf(name){
  for(let i=shapes.length-1;i>=0;i--)if(shapes[i].has(name))return shapes[i].get(name);
  const dot=name.lastIndexOf('.');if(dot<0)return null;
  const whole=shapeOf(name.slice(0,dot));return whole&&structs[whole.struct].find(f=>f.struct&&f.name===name.slice(dot+1))||null;
 }
 const shaped=e=>e.kind==='address'?shaped(e.of):e.kind==='var'||e.kind==='index'?shapeOf(e.name):null;
 // buffer + n, where a function writes: the array from its element n on.
 const moved=a=>a.kind==='binary'&&a.op==='+'&&a.left.kind==='var'&&!shaped(a.left)?{kind:'address',of:{kind:'index',name:a.left.name,index:a.right,line:a.line},line:a.line}:a;

 // The names that each part of the program can see, as the runtime finds them. The board stops at a wrong one when
 // it gets there; here it is told before, even in a branch that never runs. The functions come before the global
 // variables, so what they do not declare waits until the end.
 const globalNames=new Map(),waiting=[];
 const check=(d,name,write,line)=>{if(!d)fail(`Variable no declarada: ${name}`,line);if(write&&d.constant&&!(write==='move'&&d.pointer))fail(`No se puede modificar la constante ${name}`,line);};
 const known=name=>globalNames.get(name)??(Object.hasOwn(given,name)?{constant:true}:null);

 // Object.method(a) and functions of the same name keep their own names in the libraries.
 function resolve(e){
  const line=e.line,label=e.label||e.name,dot=e.name.lastIndexOf('.'),named=(name,args)=>{for(const option of [`${name}__${args.length}`,name])if(own(option))return {...e,name:option,args,label};return null;};
  if(dot<0){
   const found=named(e.name,e.args);if(found)return found;
   const [v,b,x]=e.args,mask=()=>({kind:'binary',op:'<<',left:number(1,line,'uint32_t'),right:b,line});
   if(e.name==='bitSet'&&b)return {kind:'assign',op:'|=',left:v,right:mask(),line};
   if(e.name==='bitClear'&&b)return {kind:'assign',op:'&=',left:v,right:{kind:'unary',op:'~',arg:mask(),line},line};
   if(e.name==='bitToggle'&&b)return {kind:'assign',op:'^=',left:v,right:mask(),line};
   if(e.name==='bitWrite'&&x)return {kind:'assign',op:'=',left:v,right:{kind:'conditional',condition:x,yes:{kind:'binary',op:'|',left:v,right:mask(),line},no:{kind:'binary',op:'&',left:v,right:{kind:'unary',op:'~',arg:mask(),line},line},line},line};
   if(e.name==='word'&&e.args.length===2)return {...e,name:'makeWord',label};
   // A table in the flash is read with the place of what is wanted: table + i, or p++.
   if(/^pgm_read_/.test(e.name)&&!can(e.name)&&v&&!b)e={...e,args:[isStep(v)?walked(v,line):moved(v)]};
   return !can(e.name)&&Object.hasOwn(aliases,e.name)?{...e,name:aliases[e.name],label}:{...e,label};
  }
  const base=e.name.slice(0,dot),method=e.name.slice(dot+1),kind=ast.objects?.[base],serial=/^Serial(\d?)$/.exec(base);
  if(can(e.name)&&!(e.args.length===2&&/^Serial\d?\.write$/.test(e.name)))return {...e,label};
  if(serial&&!spec.uarts[+serial[1]])fail(`${spec.name} no tiene ${base}`,line);
  if(serial||kind==='SoftwareSerial'){
   // A port is a number; one made with software takes it from its reception pin.
   const pin=variable(base,line),port=serial?number(+serial[1],line):{kind:'binary',op:'+',left:number(SOFTWARE,line),right:pin,line};
   let args=e.args;if(method==='printf')return {...e,name:'__uart.print',args:[port,{kind:'call',name:'__format',args,line}],label};
   if(!serial&&method==='begin')args=[...args.slice(0,1),number(6,line),pin,variable(base+'__1',line)];
   args=[port,...args];
   if(!serial&&Object.hasOwn(portMethods,method)&&!(method==='write'&&args.length===3))return {...e,name:'__uart.'+method,args,label};
   return named('Stream__'+method,args)||{...e,label};
  }
  const refs=kind?[variable(base,line),...Array.from({length:ast.classes?.[kind]?.extra||0},(_,i)=>variable(`${base}__${i+1}`,line))]:[];
  // A display prints the same text as Serial would.
  if(kind&&ast.classes?.[kind]?.print&&(method==='print'||method==='write'&&e.args.length===1&&e.args[0].type==='cstring')&&e.args.length)return named(`${kind}__text`,[...refs,{kind:'call',name:'__printed',args:e.args,line}]);
  if(kind&&ast.classes?.[kind]?.print&&method==='println'){const whole=named(`${kind}__line`,[...refs,e.args.length?{kind:'call',name:'__printed',args:e.args,line}:{kind:'literal',v:'',type:'String',line}]);if(whole)return whole;}
  const found=kind?named(`${kind}__${method}`,[...refs,...e.args]):named(`${base}__${method}`,e.args);
  if(found)return found;
  if(Object.hasOwn(textReaders,method)||Object.hasOwn(textWriters,method))return {kind:'method',object:variable(base,line),name:method,args:e.args,label,line};
  return {...e,label};
 }

 for(const [name,f]of [...Object.entries(ast.functions),['__init',{params:[],type:'void',body:{kind:'block',body:ast.globals,line:1}}]]){
  const code=[],loops=[],top=name==='__init',names=[new Map(f.params.flatMap(q=>q.struct?leaves(q.struct).map(leaf=>[`${q.name}.${leaf.name}`,{constant:q.constant,pointer:q.array||leaf.dims.length>0,type:leaf.type,many:q.array||leaf.dims.length>0}]):[[q.name,{constant:q.constant,pointer:q.array,type:q.type,many:q.array}]]))];let level=0,hidden=0;shapes=[globalShapes];
  const emit=(op,data={},line=1)=>(code.push({op,...data,...(data.type?{type:numericType(data.type,board,op==='push'?data.v:null)}:{}),line}),code.length-1),patch=(i,to)=>code[i].to=to;
  const enter=line=>{emit('enter',{},line);level++;shapes.push(new Map());names.push(new Map());},leave=line=>{emit('leave',{},line);level--;shapes.pop();names.pop();};
  const see=(name,write,line)=>{
   if(f.library)return;for(let i=names.length-1;i>=0;i--)if(names[i].has(name))return check(names[i].get(name),name,write,line);
   if(top)check(known(name),name,write,line);else waiting.push({name,write,line});
  };
  const put=d=>{const scope=top&&level===1?globalNames:names.at(-1);if(scope.has(d.name)&&!f.library)fail(`Variable duplicada: ${d.name}`,d.line);scope.set(d.name,{constant:d.constant,type:d.type==='auto'?typeOf(d.init):d.type,many:!!d.dims?.length});};
  const push=(v,line,type='int')=>emit('push',{v,type},line);
  function ref(e,write=false){
   if(e.kind==='address')return ref(e.of,write);if(registerOf(e))fail(`${e.name} es un registro: se usa por su nombre, sin & ni como argumento por referencia`,e.line);
   if(e.kind!=='var'&&e.kind!=='index')fail('Destino de asignación inválido',e.line);
   if(e.kind==='index'){expr(e.index);if(e.second)expr(e.second);}
   see(e.name,write==='move'&&e.kind==='index'?true:write,e.line);emit('ref',{name:e.name,indexed:e.kind==='var'?0:e.second?2:1},e.line);
  }
  const lvalue=e=>e.kind==='var'||e.kind==='index';
  // What avr-gcc works out by itself takes no time in the chip.
  const settled=e=>e.kind==='literal'||e.kind==='var'&&!!chip&&Object.hasOwn(chip.constants,e.name)||(e.kind==='binary'&&!/^(&&|\|\|)$/.test(e.op)?settled(e.left)&&settled(e.right):e.kind==='unary'&&!/^(\+\+|--)$/.test(e.op)&&settled(e.arg));

  // ---- Calls ----
  // Leaves an argument on the stack: a value, or the name of what the function may change.
  function argument(q,a){
   if(q.struct){
    if(!shaped(a))fail('Se esperaba el nombre de una estructura',a.line);
    return leaves(q.struct).reduce((n,leaf)=>n+argument({reference:q.reference,array:q.array||leaf.dims.length>0},member(a,leaf.name)),0);
   }
   if(q.array)a=moved(a);const target=a.kind==='address'?a.of:a;if((registerOf(target)||target.kind==='var'&&chip&&Object.hasOwn(chip.constants,target.name))&&!q.reference&&!q.array&&a.kind!=='address'){expr(a);return 1;}
   if(lvalue(target)){ref(target);emit('getarg',{reference:!!(q.reference||q.array||a.kind==='address')},a.line);}else expr(a);
   return 1;
  }
  function call(e){
   const c=resolve(e),line=e.line,label=c.label||e.name;
   if(c.kind==='method')return method(c);if(c.kind!=='call')return expr(c);
   const f=own(c.name),wrong=()=>fail(`Cantidad de argumentos incorrecta en ${label}`,line);
   if(f){
    if(c.args.length>f.params.length)wrong();
    let count=0;f.params.forEach((q,i)=>{const a=c.args[i]??q.default;if(!a)wrong();count+=argument(q,a);});
    emit('call',{name:c.name,count},line);return;
   }
   if(!can(c.name))fail(`Función o API no compatible: ${label}`,line);
   if(/^EEPROM\.(get|put)$/.test(c.name)&&c.args.length===2&&shaped(c.args[1])){
    // A structure goes field after field.
    let offset=0;leaves(shaped(c.args[1]).struct).forEach((q,i)=>{
     if(i)emit('pop',{},line);call({...c,args:[{kind:'binary',op:'+',left:c.args[0],right:number(offset,line),line},member(c.args[1],q.name)]});
     offset+=bytesOf(q.type,board)*q.dims.reduce((n,d)=>n*(d?.kind==='literal'?d.v:fail('EEPROM necesita arrays de tamaño fijo en la estructura',line)),1);
    });
    return;
   }
   const [least,most]=usable[c.name];if(c.args.length<least||c.args.length>most)wrong();
   if(!spec.ledc&&onlyLedc.test(c.name))fail(`${label} sólo está disponible en ESP32`,line);
   c.args.forEach((a,i)=>{
    if(buffers[c.name]?.includes(i))a=moved(a);
    if(a.kind==='var'&&takesFunction.test(c.name)&&own(a.name))emit('push',{v:a.name,type:'string'},line);
    else if(buffers[c.name]?.includes(i)&&(lvalue(a)||a.kind==='address')){ref(a);emit('getarg',{reference:a.kind!=='var'||c.name.startsWith('EEPROM.')},line);}
    else expr(a);
   });
   emit('call',{name:c.name,count:c.args.length},line);
  }
  function method(e){
   const reader=textReaders[e.name],writer=textWriters[e.name];if(!reader&&!writer)fail(`Función o API no compatible: ${e.label||e.name}`,e.line);
   const [least,most]=reader||writer;if(e.args.length<least||e.args.length>most)fail(`Cantidad de argumentos incorrecta en ${e.label||e.name}`,e.line);
   const changes=writer&&lvalue(e.object);if(changes)ref(e.object,true);else expr(e.object);
   e.args.forEach((a,i)=>{if(i===0&&/^(toCharArray|getBytes)$/.test(e.name)&&lvalue(a)){ref(a);emit('getarg',{reference:false},e.line);}else expr(a);});
   emit(changes?'textset':'text',{method:e.name,count:e.args.length},e.line);
  }

  // ---- The type of an expression, before it runs: null when it is not known ----
  const own_=name=>{for(let i=names.length-1;i>=0;i--)if(names[i].has(name))return names[i].get(name);return globalTypes.get(name)??null;};
  const promoted=type=>type&&!isText(type)?['byte','char','bool','uint8_t','int8_t','int16_t'].includes(type)||!spec.avr&&type==='uint16_t'?numericType('int',board):type:null;
  const arithmetic=(a,b)=>{const both=[promoted(a),promoted(b)];return both.includes(null)?null:['double','float','uint64_t','int64_t','uint32_t','int32_t','uint16_t'].find(t=>both.includes(t))||numericType('int',board);};
  /** The type that the two sides of ? : take: the same one stays as it is, and two numbers meet as in a sum. */
  const meeting=(a,b)=>a===null||b===null?null:a===b?a:isText(a)&&isText(b)?'string':isText(a)||isText(b)?null:arithmetic(a,b);
  function typeOf(e){
   const type=whole(e);return type&&type!=='auto'&&type!=='void'?numericType(type,board,e.kind==='literal'?e.v:null):null;
  }
  function whole(e){
   if(!e)return null;
   switch(e.kind){
    case 'literal':case 'cast':return e.type;case 'sizeof':return SIZE;case 'assign':return e.left.kind==='walk'?null:whole(e.left);case 'sequence':return whole(e.items.at(-1));
    case 'var':case 'index':{
     const register=registerOf(e);if(register)return isEspRegister(register)?null:register.wide?'uint16_t':'uint8_t';if(chip&&Object.hasOwn(chip.constants,e.name))return Math.abs(chip.constants[e.name])>32767?'uint32_t':'int';
     const known=own_(e.name);if(known){if(known.type==='auto')return known.init&&e.kind==='var'?whole(known.init):null;if(known.type==='cstring'&&e.kind==='index')return known.many?'cstring':'char';return !!known.many===(e.kind==='index')||isText(known.type)&&e.kind==='var'?known.type:known.type==='string'&&e.kind==='index'?'char':null;}
     const v=e.kind==='var'&&Object.hasOwn(given,e.name)?given[e.name]:null;return typeof v!=='number'?null:!Number.isInteger(v)?'float':v>=2**31?'uint32_t':spec.avr&&v>32767&&v<65536&&e.name[0]==='U'?'uint16_t':numericType('int',board,v);
    }
    case 'unary':return e.op==='!'?'int':/^(\+\+|--)$/.test(e.op)?whole(e.arg):promoted(typeOf(e.arg));
    case 'binary':{
     if(/^(&&|\|\||[=!<>]=?)$/.test(e.op)&&!/^=$/.test(e.op))return 'int';const a=typeOf(e.left);if(e.op==='<<'||e.op==='>>')return promoted(a);const b=typeOf(e.right);
     return e.op==='+'&&(a==='string'||b==='string')?'string':arithmetic(a,b);
    }
    case 'conditional':return meeting(typeOf(e.yes),typeOf(e.no));
    case 'method':return textReaders[e.name]?.[2]??null;
    case 'call':{
     const c=resolve(e);if(c.kind!=='call')return whole(c);const f=own(c.name);if(f)return f.type;const q=c.name.replace(/^(?:Serial\d?|__uart)\./,'Serial.');
     if(/^(min|max)$/.test(q))return arithmetic(typeOf(c.args[0]),typeOf(c.args[1]));if(/^(abs|constrain)$/.test(q))return typeOf(c.args[0]);if(q==='sq')return promoted(typeOf(c.args[0]));if(q==='round')return spec.avr?'long':'double';
     return Object.hasOwn(answers,q)?answers[q]:null;
    }
   }
   return null;
  }

  // ---- Expressions: each one leaves its value on the stack ----
  function assign(e){
   if(e.left.kind==='walk'){const {at,step}=e.left,move=()=>{expr(step);emit('pop',{},e.line);};if(!step.post)move();assign({...e,left:at});if(step.post)move();return;}
   const shape=shaped(e.left);
   if(shape){
    if(e.op!=='=')fail('Las estructuras solo se pueden copiar',e.line);
    const parts=distribute(shape.struct,e.right,e.line);let first=true;
    for(const [field,value]of parts){if(!first)emit('pop',{},e.line);first=false;const left=member(e.left,field),line=e.line,many=leaves(shape.struct).find(q=>q.name===field).dims.length;if(!many)expr({kind:'assign',op:'=',left,right:value??zeroOf(shape.struct,field,line),line});else if(!value)call({kind:'call',name:'memset',args:[left,number(0,line),{kind:'sizeof',of:left,line}],line});else if(value.kind==='literal')call({kind:'call',name:'strcpy',args:[left,value],line});else fail('Un array solo se llena con {…} al declararlo',line);}
    return;
   }
   if(e.right.kind==='list')fail('Un array solo se llena con {…} al declararlo',e.line);
   const own=registerOf(e.left);if(own){if(e.op!=='=')emit('getreg',own,e.line);expr(e.right);if(e.op!=='=')emit('binary',{operator:e.op.slice(0,-1)},e.line);emit('setreg',own,e.line);return;}
   ref(e.left,true);if(e.op!=='='){emit('dup',{},e.line);emit('get',{},e.line);}
   expr(e.right);if(e.op!=='=')emit('binary',{operator:e.op.slice(0,-1)},e.line);emit('set',{},e.line);
  }
  function sizeOf(e){
   const l=e.line,sum=list=>{list.forEach((part,i)=>{part();if(i)emit('binary',{operator:'+'},l);});};
   if(e.type){if(e.struct)push(leaves(e.struct).reduce((n,q)=>n+bytesOf(q.type,board)*q.dims.reduce((m,d)=>m*(d?.kind==='literal'?d.v:1),1),0),l,SIZE);else push(e.pointer?spec.avr?2:4:bytesOf(e.type,board),l,SIZE);return;}
   const of=e.of,shape=shaped(of);
   if(shape)sum(leaves(shape.struct).map(q=>()=>sizeOf({of:member(of,q.name),line:l})));
   else if(lvalue(of)){see(of.name,false,l);emit('sizeof',{name:of.name,indexed:of.kind==='var'?0:of.second?2:1},l);}
   else if(of.kind==='literal'&&typeof of.v==='string')push(of.v.length+1,l,SIZE);
   else if(of.kind==='literal'||of.kind==='cast')push(bytesOf(of.type,board),l,SIZE);
   else fail('sizeof necesita un tipo o una variable',l);
  }
  function expr(e){
   const l=e.line;
   switch(e.kind){
    case 'literal':emit('push',{v:e.type==='char'&&typeof e.v==='number'?spec.avr?e.v<<24>>24:e.v&255:e.v,type:e.type},l);break;
    case 'var':case 'index':if(registerOf(e)){emit('getreg',registerOf(e),l);break;}if(chip&&e.kind==='var'&&Object.hasOwn(chip.constants,e.name)){push(chip.constants[e.name],l,Math.abs(chip.constants[e.name])>32767?'uint32_t':'int');break;}if(shaped(e)&&!(e.kind==='index'&&e.second))fail(`${e.name} es una estructura: usá uno de sus campos`,l);ref(e);emit('get',{},l);break;
    case 'address':expr(e.of);break;
    case 'walk':{const move=()=>{expr(e.step);emit('pop',{},l);};if(!e.step.post)move();expr(e.at);if(e.step.post)move();break;}
    case 'cast':expr(e.arg);emit('cast',{type:e.type},l);break;
    case 'sizeof':sizeOf(e);break;
    case 'unary':if((e.op==='++'||e.op==='--')&&registerOf(e.arg)){
     // What stays is what the register had before.
     if(e.post){const own=registerOf(e.arg);emit('getreg',own,l);emit('dup',{},l);push(1,l);emit('binary',{operator:e.op[0]},l);emit('setreg',own,l);emit('pop',{},l);break;}assign({left:e.arg,op:e.op[0]+'=',right:number(1,l),line:l});break;}if(e.op==='++'||e.op==='--'){ref(e.arg,'move');emit('inc',{amount:e.op==='++'?1:-1,post:!!e.post},l);}else{expr(e.arg);emit('unary',{operator:e.op},l);}break;
    case 'assign':assign(e);break;
    case 'sequence':e.items.forEach((q,i)=>{if(i)emit('pop',{},l);expr(q);});break;
    case 'binary':
     if(e.op==='&&'||e.op==='||'){expr(e.left);emit('bool',{},l);emit('dup',{},l);const j=emit(e.op==='&&'?'jfalse':'jtrue',{},l);emit('pop',{},l);expr(e.right);emit('bool',{},l);patch(j,code.length);}
     else{expr(e.left);expr(e.right);emit('binary',{operator:e.op,...(chip&&settled(e)?{free:true}:{})},l);}break;
    case 'conditional':{
     // The type is that of both sides, whichever is chosen: (f ? 1 : 2.5)/2 is a division with decimals.
     const [yes,no]=[typeOf(e.yes),typeOf(e.no)],both=meeting(yes,no),side=(q,type)=>{expr(q);if(both&&type!==both)emit('cast',{type:both},l);};
     expr(e.condition);const j=emit('jfalse',{},l);side(e.yes,yes);const end=emit('jump',{},l);patch(j,code.length);side(e.no,no);patch(end,code.length);break;
    }
    case 'call':call(e);break;
    case 'method':method(e);break;
    default:fail('Expresión no compatible',l);
   }
  }

  // ---- Declarations ----
  const zeroOf=(struct,field,line)=>{const q=leaves(struct).find(q=>q.name===field);return isText(q.type)?number('',line,'string'):number(0,line);};
  // What each loose variable of a structure gets from its first value: {1, 2}, or another structure.
  function distribute(struct,init,line,prefix=''){
   const out=new Map();
   if(init&&init.kind!=='list'){
    if(!shaped(init))fail('Se esperaba el nombre de una estructura',line);
    for(const q of leaves(struct)){if(q.dims.length)fail('No se puede copiar una estructura que tiene arrays',line);out.set(prefix+q.name,member(init,q.name));}
    return out;
   }
   const items=init?.items||[],named=items.some(i=>i.name),fields=structs[struct];
   if(items.length>fields.length||named&&items.some(i=>!fields.some(f=>f.name===i.name)))fail('El inicializador no coincide con los campos de la estructura',line);
   fields.forEach((f,i)=>{
    const value=(named?items.find(q=>q.name===f.name):items[i])?.value??f.init;
    if(f.struct&&!f.dims.length)for(const [k,v]of distribute(f.struct,value,line,`${prefix}${f.name}.`))out.set(k,v);
    else if(f.struct){if(value)fail('El inicializador no coincide con los campos de la estructura',line);for(const q of leaves(f.struct,`${prefix}${f.name}.`))out.set(q.name,null);}
    else out.set(prefix+f.name,value??null);
   });
   return out;
  }
  function declareStruct(d){
   if(shapes.length>1||name!=='__init')shapes.at(-1).set(d.name,d);
   const list=leaves(d.struct);
   if(d.reference){for(const q of list)declare({...q,constant:d.constant,reference:true,name:`${d.name}.${q.name}`,dims:[],init:member(d.init,q.name),line:d.line});return;}
   if(!d.dims.length){const parts=distribute(d.struct,d.init,d.line);for(const q of list)declare({...q,constant:d.constant,fixed:d.fixed,name:`${d.name}.${q.name}`,init:parts.get(q.name),line:d.line});return;}
   if(d.dims.length>1)fail('Los arrays de estructuras tienen una dimensión',d.line);
   if(d.init&&d.init.kind!=='list')fail('Inicializador de array debe usar {…}',d.line);
   // Without inner braces the values come one after another.
   let items=(d.init?.items||[]).map(i=>i.value);const width=structs[d.struct].length;
   if(items.length&&items.every(i=>i.kind!=='list'&&!shaped(i)))items=Array.from({length:Math.ceil(items.length/width)},(_,k)=>({kind:'list',items:items.slice(k*width,(k+1)*width).map(value=>({value})),line:d.line}));
   const parts=items.map(i=>distribute(d.struct,i,d.line));
   for(const q of list)declare({...q,constant:d.constant,fixed:d.fixed,name:`${d.name}.${q.name}`,dims:[d.dims[0]??number(parts.length,d.line),...q.dims],init:parts.length?{kind:'list',items:parts.map(m=>({value:m.get(q.name)??(q.dims.length?{kind:'list',items:[],line:d.line}:zeroOf(d.struct,q.name,d.line))})),line:d.line}:null,line:d.line});
  }
  function declare(d){
   if(d.struct)return declareStruct(d);
   const l=d.line,common={name:d.name,type:d.type,constant:d.constant,...(d.fixed?{fixed:name}:{}),global:name==='__init'&&level===1};
   if(d.dims.length){
    if(d.reference)fail('Las referencias a arrays solo se admiten como parámetros',l);
    const letters=/^(char|byte|u?int8_t)$/.test(d.type),text=v=>letters&&v.kind==='literal'&&typeof v.v==='string',two=d.dims.length===2;
    for(const size of d.dims)if(size)expr(size);else push(0,l);
    let rows=null,values=[];
    if(d.init){
     if(text(d.init))values=[d.init];else if(d.init.kind!=='list')fail('Inicializador de array debe usar {…}',l);
     else if(two){rows=[];const items=d.init.items.map(i=>i.value);if(items.length&&items.every(i=>i.kind!=='list'&&!text(i))){values=items;rows=null;}else for(const item of items){const own=item.kind==='list'?item.items.map(i=>i.value):[item];rows.push(own.length);values.push(...own);}}
     else values=d.init.items.map(i=>i.value);
    }
    for(const v of values)expr(v);
    put(d);emit('declareArray',{...common,count:values.length,...(two?{two,rows}:{})},l);return;
   }
   if(d.init?.kind==='list'){if(d.init.items.length>1)fail('Inicializador de variable inválido',l);d={...d,init:d.init.items[0]?.value??null};}
   if(d.reference&&d.init&&(lvalue(d.init)||d.init.kind==='address')){ref(d.init);emit('getarg',{reference:true},l);put(d);emit('declareRef',common,l);return;}
   if(d.init)expr(d.init);else push(isText(d.type)?'':0,l,isText(d.type)?'string':'int');
   put(d);emit('declare',common,l);
  }

  // ---- Statements ----
  // Where `break` and `continue` go is known at the end of the loop.
  const looped=(at,body)=>{const loop={breaks:[],continues:at.continues?[]:null,level};loops.push(loop);body();loops.pop();return loop;};
  const land=(list,to)=>{for(const j of list)patch(j,to);};
  function stmt(s){
   if(!s)return;const l=s.line;
   switch(s.kind){
    case 'block':{const scoped=name!=='__init'||level>0;if(scoped)enter(l);else level++;for(const child of s.body)stmt(child);if(scoped)leave(l);else level--;break;}
    case 'declare':for(const d of s.decls)declare(d);break;
    case 'expr':expr(s.expr);emit('pop',{},l);break;
    case 'if':{expr(s.condition);const j=emit('jfalse',{},l);stmt(s.yes);const end=emit('jump',{},l);patch(j,code.length);stmt(s.no);patch(end,code.length);break;}
    case 'while':case 'for':{
     enter(l);if(s.kind==='for')stmt(s.init);
     const start=code.length;if(s.condition)expr(s.condition);else push(1,l);
     const end=emit('jfalse',{},l),loop=looped({continues:true},()=>stmt(s.body)),step=code.length;
     if(s.step){expr(s.step);emit('pop',{},l);}
     emit('jump',{to:start},l);patch(end,code.length);land(loop.breaks,code.length);land(loop.continues,step);leave(l);break;
    }
    case 'do':{
     enter(l);const start=code.length,loop=looped({continues:true},()=>stmt(s.body));
     land(loop.continues,code.length);expr(s.condition);emit('jtrue',{to:start},l);land(loop.breaks,code.length);leave(l);break;
    }
    case 'each':{
     enter(l);let over=s.over;
     if(over.kind==='list'){const n=`__list${hidden++}`;declare({...s.decl,reference:false,name:n,dims:[null],init:over,line:l});over=variable(n,l);}
     if(over.kind!=='var')fail('El for de rango necesita el nombre de un array',l);
     const n=`__each${hidden++}`,shape=shapeOf(over.name),counter=variable(n,l),item={kind:'index',name:over.name,index:counter,line:l};
     push(0,l);put({name:n,line:l});emit('declare',{name:n,type:'int'},l);
     const start=code.length;const whole=shape?`${over.name}.${leaves(shape.struct)[0].name}`:over.name;expr(counter);see(whole,false,l);emit('length',{name:whole},l);emit('binary',{operator:'<'},l);const end=emit('jfalse',{},l);
     const loop=looped({continues:true},()=>{enter(l);declare({...s.decl,dims:[],init:item,line:l});stmt(s.body);leave(l);}),step=code.length;
     ref(counter);emit('inc',{amount:1,post:false},l);emit('pop',{},l);emit('jump',{to:start},l);
     patch(end,code.length);land(loop.breaks,code.length);land(loop.continues,step);leave(l);break;
    }
    case 'switch':{
     enter(l);const n=`__switch${hidden++}`,jumps=new Map();expr(s.value);put({name:n,line:l});emit('declare',{name:n,type:'auto'},l);
     for(const q of s.body)if(q.kind==='case'&&q.test){expr(variable(n,q.line));expr(q.test);emit('binary',{operator:'=='},q.line);jumps.set(q,emit('jtrue',{},q.line));}
     const other=emit('jump',{},l);let fallback=null;
     const loop=looped({},()=>{for(const q of s.body)if(q.kind!=='case')stmt(q);else if(q.test)patch(jumps.get(q),code.length);else fallback=code.length;});
     patch(other,fallback??code.length);land(loop.breaks,code.length);leave(l);break;
    }
    case 'break':case 'continue':{
     const loop=loops.findLast(q=>s.kind==='break'||q.continues);if(!loop)fail(`${s.kind} fuera de un bucle`,l);
     emit('unwind',{count:level-loop.level},l);loop[s.kind==='break'?'breaks':'continues'].push(emit('jump',{},l));break;
    }
    case 'return':if(s.expr)expr(s.expr);else push(0,l);emit('return',{},l);break;
    default:fail('Sentencia no compatible',l);
   }
  }
  const params=[];if(f.params.length)shapes.push(new Map());
  for(const q of f.params){
   if(!q.struct){params.push(q);continue;}
   shapes.at(-1).set(q.name,{struct:q.struct,dims:q.array?[null]:[]});
   for(const leaf of leaves(q.struct))params.push({type:leaf.type,name:`${q.name}.${leaf.name}`,constant:q.constant,...(q.array||leaf.dims.length?{array:true}:{}),...(q.reference?{reference:true}:{})});
  }
  stmt(f.body);push(isText(f.type)?'':0,f.line,isText(f.type)?'string':'int');emit('return',{},f.line);if(chip?.vectors)code.forEach((ins,i)=>{if((ins.op==='jump'||ins.op==='jtrue')&&ins.to<=i)ins.back=true;});
  functions[name]={params:params.map(({default:_,...q})=>({...q,type:numericType(q.type,board)})),type:numericType(f.type,board),code,...(f.library?{library:true}:{})};
 }
 for(const q of waiting)check(known(q.name),q.name,q.write,q.line);
 return functions;
}

// ---- Sketch and libraries together ------------------------------------------------------------------
export function validateSketchLibraries(libraries=[]){
 if(!Array.isArray(libraries)||libraries.length>8)fail('Máximo 8 bibliotecas');
 let total=0;const names=new Set();
 for(const l of libraries){
  if(!l||typeof l.name!=='string'||!/^[A-Za-z0-9_.-]+\.(?:h|pio)$/.test(l.name)||l.name==='Arduino.h'||names.has(l.name))fail('Nombre de biblioteca inválido o duplicado');
  if(typeof l.source!=='string'||l.source.length>32768)fail(`Biblioteca ${l.name}: máximo 32768 caracteres`);
  names.add(l.name);total+=l.source.length;
 }
 if(total>200000)fail('Bibliotecas demasiado grandes');return libraries;
}
const parsed=new Map(); // the included libraries do not change: their trees are kept
function library(source){let tree=parsed.get(source);if(!tree){tree=parseTokens(preprocess(source),{library:true});parsed.set(source,tree);}return tree;}
export function compileSketch(source,board='arduino',options={}){
 if(!Object.hasOwn(boardSpecs,board))fail('Placa no compatible');
 if(typeof source!=='string'||source.length>100000)fail('El sketch debe tener hasta 100000 caracteres');
 const libraries=validateSketchLibraries(options.libraries||[]),used=new Set(),{tokens,vectors}=chipTokens(preprocess(source,{libraries,modules:used,defines:definesOf(board,options.clock),macros:chipMacros(board)}),board);
 const text=tokens.map(t=>t.kind==='literal'&&typeof t.v==='string'?JSON.stringify(t.v):t.v).join(' ');
 const modules=[...used],spec=boardSpecs[board],classes=Object.assign({},...modules.map(m=>sketchLibraries[m].classes)),parse=()=>{const tree=parseTokens(tokens,{classes,reserved:apis});tree.classes=classes;return tree;},ast=parse(),chip=chipUse(ast,board,vectors);
 for(const [module,bus,label]of [['SPI.h','spi','SPI'],['Wire.h','i2c','I2C']])if(modules.includes(module)&&!spec[bus])fail(`${spec.name}: los pines ${label} no están disponibles`);
 const parts=modules.map(m=>sketchLibraries[m].source);
 if(coreFunctions.names.test(text))parts.push(coreFunctions.source);if(streamFunctions.names.test(text))parts.push(streamFunctions.source);
 const own=[];for(const part of parts)if(part.trim()){const lib=library(part);own.push(...lib.globals);for(const [name,f]of Object.entries(lib.functions))if(!Object.hasOwn(ast.functions,name))ast.functions[name]={...f,library:true};}
 ast.globals=[...own,...ast.globals];
 const functions=compileAst(ast,board,Object.assign({},...modules.map(m=>moduleApis[m]),chip?.calls),chip,modules);
 let hash=2166136261;for(const c of text){hash^=c.charCodeAt(0);hash=Math.imul(hash,16777619);}
 const serial=/\bSerial\d?\s*\.\s*begin|\bSoftwareSerial\b/.test(text);
 return {board,source,identity:`${board}:${hash>>>0}:${text.length}${modules.length?':'+modules.join():''}`,functions,modules,serial,wired:parts.some(t=>t.trim()&&t!==streamFunctions.source),...(chip?{calls:chip.calls}:{}),...(chip?.vectors?{onChip:true,vectors:chip.vectors}:chip?{registers:true}:{})};
}
