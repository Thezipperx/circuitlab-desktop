// The assembler of the AVR. It takes the two ways of writing that programs have: that of Atmel (.def, .cseg, low(), addresses
// in words) and that of avr-gcc (.global, .section, lo8(), addresses in bytes, main() and the names of the interrupts).
import {chipOf} from './chips.mjs';

const fail=(text,line)=>{const e=Error(`${text} (línea ${line})`);e.line=line;throw e;};
const hex=v=>'0x'+v.toString(16).toUpperCase();

// ---- Instructions ---------------------------------------------------------------------------------------------
// What each operand is: d and r, registers; h, from r16 on; w, one of the four pairs that count; e, an even one; K a byte; k a
// place of the program; A an address of the I/O space; b a bit.
const pair={add:0x0c00,adc:0x1c00,sub:0x1800,sbc:0x0800,and:0x2000,or:0x2800,eor:0x2400,cp:0x1400,cpc:0x0400,cpse:0x1000,mov:0x2c00,mul:0x9c00},twice={lsl:0x0c00,rol:0x1c00,tst:0x2000,clr:0x2400};
const byte={subi:0x5000,sbci:0x4000,andi:0x7000,ori:0x6000,sbr:0x6000,cpi:0x3000,ldi:0xe000,cbr:0x7000},single={com:0x9400,neg:0x9401,swap:0x9402,inc:0x9403,asr:0x9405,lsr:0x9406,ror:0x9407,dec:0x940a,push:0x920f,pop:0x900f};
const plain={nop:0,ret:0x9508,reti:0x9518,ijmp:0x9409,icall:0x9509,eijmp:0x9419,eicall:0x9519,sleep:0x9588,break:0x9598,wdr:0x95a8,spm:0x95e8};
const bits={bst:0xfa00,bld:0xf800,sbrc:0xfc00,sbrs:0xfe00},ports={cbi:0x9800,sbic:0x9900,sbi:0x9a00,sbis:0x9b00},halves={muls:[0x0200,16,31],mulsu:[0x0300,16,23],fmul:[0x0308,16,23],fmuls:[0x0380,16,23],fmulsu:[0x0388,16,23]};
'c z n v s h t i'.split(' ').forEach((f,i)=>{plain['se'+f]=0x9408|i<<4;plain['cl'+f]=0x9488|i<<4;});
const branches={};['brcs brlo','breq','brmi','brvs','brlt','brhs','brts','brie'].forEach((names,i)=>names.split(' ').forEach(n=>{branches[n]=0xf000|i;}));['brcc brsh','brne','brpl','brvc','brge','brhc','brtc','brid'].forEach((names,i)=>names.split(' ').forEach(n=>{branches[n]=0xf400|i;}));
const pointer={X:0x900c,'X+':0x900d,'-X':0x900e,Y:0x8008,'Y+':0x9009,'-Y':0x900a,Z:0x8000,'Z+':0x9001,'-Z':0x9002};
const LONG=new Set(['jmp','call','lds','sts']),others=['bset','bclr','brbs','brbc','rjmp','rcall','jmp','call','lds','sts','ld','ldd','st','std','lpm','elpm','in','out','movw','adiw','sbiw','ser'];
/** Every mnemonic, for who paints the text. */
export const mnemonics=[...Object.keys(pair),...Object.keys(twice),...Object.keys(byte),...Object.keys(single),...Object.keys(plain),...Object.keys(bits),...Object.keys(ports),...Object.keys(halves),...Object.keys(branches),...others];
const known=new Set(mnemonics),opposite={breq:'brne',brne:'breq',brcs:'brcc',brcc:'brcs',brlo:'brsh',brsh:'brlo',brmi:'brpl',brpl:'brmi',brlt:'brge',brge:'brlt',brvs:'brvc',brvc:'brvs',brts:'brtc',brtc:'brts',brhs:'brhc',brhc:'brhs',brie:'brid',brid:'brie'};
const ALIAS={xl:26,xh:27,yl:28,yh:29,zl:30,zh:31};

// ---- Names that the chip gives --------------------------------------------------------------------------------
// The addresses of the vectors as the definition files of Atmel call them.
function vectorNames(chip){
 const out={};chip.vectors.forEach((name,i)=>{
  if(!i||name==='-')return;const at=i*chip.vectorWords,put=n=>{out[n.toLowerCase()]=at;};let m;
  if(m=/^INT(\d)$/.exec(name))put(name+'addr');else if(m=/^PCINT(\d)$/.exec(name))put(`PCI${m[1]}addr`);else if(m=/^TIMER(\d)_(?:COMP([A-D])|(OVF)|(CAPT))$/.exec(name))put(m[2]?`OC${m[1]}${m[2]}addr`:m[3]?`OVF${m[1]}addr`:`ICP${m[1]}addr`);
  else if(m=/^USART(\d?)_(RX|UDRE|TX)$/.exec(name))put({RX:'URXC',UDRE:'UDRE',TX:'UTXC'}[m[2]]+m[1]+'addr');else put(({WDT:'WDT',SPI_STC:'SPI',ADC:'ADCC',EE_READY:'ERDY',EE_RDY:'ERDY',ANALOG_COMP:'ACI',ANA_COMP:'ACI',TWI:'TWI',SPM_READY:'SPMR',USI_START:'USI_START',USI_OVF:'USI_OVF'}[name]||name)+'addr');
 });return out;
}
/** The number of an interrupt by the name that ISR() takes, or −1. */
export function vectorOf(chip,name){
 const plainName=name.replace(/_vect$/,''),n=/^__vector_(\d+)$/.exec(name);if(n)return +n[1]<chip.vectors.length?+n[1]:-1;let at=chip.vectors.indexOf(plainName);if(at>0)return at;
 if(chip.small){at=chip.vectors.indexOf(plainName.replace(/^TIM(\d)/,'TIMER$1'));if(at<0)at=chip.vectors.indexOf({WATCHDOG:'WDT',USI_STR:'USI_START'}[plainName]);}return at>0?at:-1;
}
const REGISTER=/^r(\d{1,2})$/i;

// ---- Text -----------------------------------------------------------------------------------------------------
// Comments go, and a line that ends in a backslash goes on in the next one.
function linesOf(source){
 const out=[];let inside=false,held='',from=0;
 String(source).replace(/\r/g,'').split('\n').forEach((raw,i)=>{
  let text='',quote='';for(let k=0;k<raw.length;k++){
   const c=raw[k];if(inside){if(c==='*'&&raw[k+1]==='/'){inside=false;k++;text+=' ';}continue;}
   if(quote){text+=c;if(c==='\\')text+=raw[++k]??'';else if(c===quote)quote='';continue;}
   if(c==='"'||c==="'"&&/^'(?:\\.|[^'\\])'/.test(raw.slice(k))){quote=c;text+=c;continue;}
   if(c===';'||c==='/'&&raw[k+1]==='/')break;if(c==='/'&&raw[k+1]==='*'){inside=true;k++;continue;}text+=c;
  }
  if(!held)from=i+1;if(/\\\s*$/.test(text)&&!inside){held+=text.replace(/\\\s*$/,' ');return;}out.push({text:held+text,line:from});held='';
 });
 if(inside)fail('Comentario sin cerrar',out.length);return out;
}
const WORD=/[A-Za-z_][\w$]*/g;
/** What is between commas, without going into parentheses or texts. */
function pieces(text){
 const out=[];let part='',level=0,quote='';for(let i=0;i<text.length;i++){const c=text[i];if(quote){part+=c;if(c==='\\')part+=text[++i]??'';else if(c===quote)quote='';continue;}if(c==='"'||c==="'"&&/^'(?:\\.|[^'\\])'/.test(text.slice(i))){quote=c;part+=c;continue;}if(c==='(')level++;if(c===')')level--;if(c===','&&!level){out.push(part.trim());part='';}else part+=c;}
 if(part.trim()||out.length)out.push(part.trim());return out;
}
function expandWords(text,defines,hidden=new Set()){
 if(!defines.size)return text;let out='',at=0;WORD.lastIndex=0;const skip=/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])'|[A-Za-z_][\w$]*|\d[\w$]*/g;let m;
 while(m=skip.exec(text)){
  const name=m[0],d=/^[A-Za-z_]/.test(name)&&!hidden.has(name)?defines.get(name):null;if(!d)continue;let end=m.index+name.length,body=d.body;
  if(d.params){const open=/^\s*\(/.exec(text.slice(end));if(!open)continue;let level=0,k=end+open[0].length-1,from=k+1;for(;k<text.length;k++){if(text[k]==='(')level++;else if(text[k]===')'&&!--level)break;}const args=pieces(text.slice(from,k)).map(a=>expandWords(a,defines,hidden));end=k+1;body=body.replace(WORD,w=>{const i=d.params.indexOf(w);return i<0?w:args[i]??'';});}
  out+=text.slice(at,m.index)+expandWords(body,defines,new Set([...hidden,name]));at=end;skip.lastIndex=end;
 }
 return out+text.slice(at);
}

// ---- Expressions ----------------------------------------------------------------------------------------------
const LEVELS=[['||'],['&&'],['|'],['^'],['&'],['==','!='],['<=','>=','<','>'],['<<','>>'],['+','-'],['*','/','%']];
const functions={low:v=>v&255,lo8:v=>v&255,high:v=>v>>8&255,hi8:v=>v>>8&255,byte1:v=>v&255,byte2:v=>v>>8&255,byte3:v=>v>>16&255,hh8:v=>v>>16&255,hlo8:v=>v>>16&255,byte4:v=>v>>>24&255,hhi8:v=>v>>>24&255,lwrd:v=>v&65535,hwrd:v=>v>>>16&65535,page:v=>v>>16&63,exp2:v=>2**v,log2:v=>Math.floor(Math.log2(v)),abs:Math.abs,int:Math.trunc,_BV:v=>1<<v};
function evaluate(text,line,look){
 const tokens=[...text.matchAll(/\s*(?:(0[xX][\da-fA-F]+|\$[\da-fA-F]+|0[bB][01]+|\d+[bf](?![\w])|\d+(?:\.\d+)?)|('(?:\\.|[^'\\])')|([A-Za-z_.][\w$.]*)|(<<|>>|<=|>=|==|!=|&&|\|\||[-+*/%&|^~!()<>?:])|(\S))/g)];let i=0;
 if(tokens.some(t=>t[5]!==undefined))fail(`No se entiende «${text.trim()}»`,line);
 const is=op=>tokens[i]?.[4]===op,take=op=>{if(!is(op))fail(`Se esperaba «${op}» en «${text.trim()}»`,line);i++;};
 const primary=()=>{
  const t=tokens[i];if(!t)fail(text.trim()?`Falta un valor en «${text.trim()}»`:'Falta un valor',line);i++;
  if(t[1]!==undefined){const n=t[1];if(/^\d+[bf]$/.test(n))return look(n,line);return n[0]==='$'?parseInt(n.slice(1),16):/^0[bB]/.test(n)?parseInt(n.slice(2),2):/^0\d/.test(n)&&!/[89.]/.test(n)?parseInt(n,8):Number(n);}
  if(t[2]!==undefined){const c=t[2].slice(1,-1);return c[0]==='\\'?({n:10,r:13,t:9,0:0,'\\':92,"'":39,'"':34}[c[1]]??c.charCodeAt(1)):c.charCodeAt(0)&255;}
  if(t[3]!==undefined){
   const name=t[3];if(is('(')){const f=functions[name]||functions[name.toLowerCase()];
    if(f){take('(');const v=ternary();take(')');return f(v);}
    if(name==='_SFR_IO_ADDR'){take('(');const v=ternary();take(')');return v-look('__SFR_OFFSET',line);}if(name==='_SFR_MEM_ADDR'||name==='gs'||/^pm(_lo8|_hi8|_hh8)?$/.test(name)){take('(');const v=ternary();take(')');const w=name[0]==='_'?v:v>>1;return name==='pm_lo8'?w&255:name==='pm_hi8'?w>>8&255:name==='pm_hh8'?w>>16&255:w;}
    if(name.toLowerCase()==='defined'){take('(');const q=tokens[i++];take(')');return look(q[3],line,true)===undefined?0:1;}
   }
   return look(name,line);
  }
  if(t[4]==='(')  {const v=ternary();take(')');return v;}
  if(t[4]==='-')return -primary();if(t[4]==='+')return primary();if(t[4]==='~')return ~primary();if(t[4]==='!')return primary()?0:1;
  fail(`No se entiende «${text.trim()}»`,line);
 };
 const level=n=>{
  if(n===LEVELS.length)return primary();let a=level(n+1);
  while(tokens[i]?.[4]!==undefined&&LEVELS[n].includes(tokens[i][4])){const op=tokens[i++][4],b=level(n+1);if((op==='/'||op==='%')&&!b)fail('División por cero',line);
   a=op==='||'?+(!!a||!!b):op==='&&'?+(!!a&&!!b):op==='|'?a|b:op==='^'?a^b:op==='&'?a&b:op==='=='?+(a===b):op==='!='?+(a!==b):op==='<'?+(a<b):op==='>'?+(a>b):op==='<='?+(a<=b):op==='>='?+(a>=b):op==='<<'?a*2**b:op==='>>'?Math.floor(a/2**b):op==='+'?a+b:op==='-'?a-b:op==='*'?a*b:op==='/'?Math.trunc(a/b):a%b;}
  return a;
 };
 function ternary(){const v=level(0);if(!is('?'))return v;take('?');const a=ternary();take(':');const b=ternary();return v?a:b;}
 const v=ternary();if(i<tokens.length)fail(`Sobra algo en «${text.trim()}»`,line);return v;
}

// ---- The program ----------------------------------------------------------------------------------------------
/** Turns the text of a program into the memory of the chip. `clock` is the one of the board, when it is not that of always. */
export function assemble(source,board,{clock}={}){
 const own=chipOf(board),chip=own&&clock?{...own,clock}:own;if(!chip)fail('Esa placa no tiene un microcontrolador AVR',1);if(typeof source!=='string'||source.length>400000)fail('El programa es demasiado largo',1);
 const R=chip.registers,room=chip.flash>>1,{ramStart}=chip,rows=linesOf(source),all=rows.map(r=>r.text).join('\n');
 // Which of the two ways it is written in: what it includes says it, and if not, the words that only one of them has.
 const gnu=/^\s*#\s*include\b/m.test(all)||!/^\s*\.(?:include|cseg|dseg|eseg|def|device|db|dw)\b/im.test(all)&&/^\s*\.(?:global|globl|section|text|data|bss|comm|asciz|ascii|byte\s+\w+\s*,)\b|\b(?:lo8|hi8|_SFR_IO_ADDR)\s*\(/im.test(all),fold=gnu?n=>n:n=>n.toLowerCase();
 const included=gnu||/^\s*\.include\b/im.test(all),names=new Map(),symbols=new Map(),defines=new Map(),macros=new Map(),warnings=[],globals=new Set();
 // What .def and .set say can change along the program: each line keeps what was in force when it was read.
 let aliases=new Map(),turn=0;const valueAt=(own,when)=>own?.versions?(own.versions.findLast(q=>q.turn<=when)??own.versions[0]).own:own;
 // Constants of the chip. A register is known by where it is in memory; the I/O instructions count from 0x20 on.
 const constants=new Map(Object.entries({...chip.bits,RAMEND:chip.ram,SRAM_START:ramStart,RAMSTART:ramStart,SRAM_SIZE:chip.ram-ramStart+1,E2END:chip.eeprom-1,EEPROMEND:chip.eeprom-1,FLASHEND:gnu?chip.flash-1:room-1,INT_VECTORS_SIZE:chip.vectors.length*chip.vectorWords,...(gnu?{F_CPU:Math.round(chip.clock),__SFR_OFFSET:32}:vectorNames(chip))}).map(([k,v])=>[fold(k),v]));
 const registers=new Map(Object.entries(R).map(([k,v])=>[fold(k),v]));
 const sections={text:[],progmem:[],data:[],bss:[],eeprom:[]},at={text:0,progmem:0,data:0,bss:0,eeprom:0},spots=[];let section='text',scope=0,extra=0,anonymous=0;
 // The memory of the data has addresses of its own; the program counts in words or in bytes.
 const base={text:0,progmem:0,data:ramStart,bss:ramStart,eeprom:0},isCode=s=>s==='text'||s==='progmem';
 const place=s=>{const v=base[s.section]+s.offset;return isCode(s.section)&&!gnu?v>>1:v;};
 const lookIn=(here,early)=>(name,line,soft)=>{
  const local=/^(\d+)([bf])$/.exec(name);
  if(local){const all=spots.filter(q=>q.n===local[1]),q=local[2]==='b'?all.filter(q=>q.order<=here.order).at(-1):all.find(q=>q.order>here.order);if(q)return place(q);if(early)return 0;fail(`No hay una etiqueta ${local[1]}: ${local[2]==='b'?'antes':'después'}`,line);}
  // For avr-gcc the point is where an instruction ends: «rjmp .» only takes its two cycles.
  if(name==='.')return place({...here,offset:here.offset+(gnu?here.size||0:0)});if(!gnu&&/^pc$/i.test(name))return place(here);
  const key=fold(name),own=valueAt(symbols.get(here.scope+':'+key)??symbols.get('0:'+key),here.turn);
  if(own)return own.section?place(own):own.value;if(key==='__SFR_OFFSET'&&bareIO())return 0;if(constants.has(key))return constants.get(key);
  // Atmel counts the registers of the I/O space from zero, and avr-gcc from where they are in memory.
  if(registers.has(key)){const v=registers.get(key);return v<0x60&&(!gnu||bareIO())?v-32:v;}
  if(soft)return undefined;if(early)return NaN;
  const near=[...symbols.keys()].map(k=>k.split(':')[1]).concat([...registers.keys()]).find(k=>k.toLowerCase()===key.toLowerCase());fail(`No existe «${name}»${near&&near!==key?`: ¿quisiste decir «${near}»?`:''}`,line);
 };
 const bareIO=()=>defines.get('__SFR_OFFSET')?.body==='0';
 const now=()=>({section,offset:at[section],scope,turn,order:spots.length?spots.at(-1).order+.5:0});
 const early=(text,line)=>{const v=evaluate(text,line,lookIn(now(),true));if(!Number.isFinite(v))fail(`Acá hace falta un valor ya definido: «${text.trim()}»`,line);return v;};
 const setSymbol=(name,value,line,again)=>{const key=(scope&&!again?scope:0)+':'+fold(name);const old=symbols.get(key);if(old&&!again)fail(`«${name}» ya estaba definido`,line);symbols.set(key,again?{versions:[...old?.versions||(old?[{turn:0,own:old}]:[]),{turn:++turn,own:value}]}:value);};
 const inside=line=>{if(section==='eeprom'&&at.eeprom>chip.eeprom)fail(`Esos datos quedan fuera de la EEPROM: el ${chip.name} tiene ${chip.eeprom} bytes, de 0 a ${hex(chip.eeprom-1)}`,line);};
 const emit=(size,line,put)=>{sections[section].push({offset:at[section],size,line,put,here:now(),section});at[section]+=size;inside(line);};
 const bytes=(values,width,line)=>{const here=now();emit(values.reduce((n,v)=>n+(typeof v==='string'?width:v.length),0),line,(memory,offset)=>{for(const v of values){if(typeof v!=='string'){for(const b of v){memory[offset++]=b;}continue;}let x=evaluate(v,line,lookIn(here));for(let i=0;i<width;i++){memory[offset++]=((x%256)+256)%256;x=Math.floor(x/256);}}});};
 /** Leaves places in between: with values where there are any, as the real one does. */
 const fill=(size,line,value=0)=>{if(section==='bss')at[section]+=size;else if(size>0)bytes([new Uint8Array(size).fill(value)],1,line);};
 const textBytes=(text,line)=>{const out=[];const s=text.slice(1,-1);if(text.length<2||!text.endsWith('"'))fail('Texto sin cerrar',line);for(let i=0;i<s.length;i++){if(s[i]!=='\\'){for(const b of new TextEncoder().encode(s[i]))out.push(b);continue;}const o=/^[0-7]{1,3}/.exec(s.slice(i+1)),x=/^x[\da-fA-F]{1,2}/.exec(s.slice(i+1));if(x){out.push(parseInt(x[0].slice(1),16));i+=x[0].length;}else if(o){out.push(parseInt(o[0],8)&255);i+=o[0].length;}else{out.push({n:10,r:13,t:9,b:8,f:12,'\\':92,'"':34,"'":39}[s[i+1]]??s.charCodeAt(i+1));i++;}}return out;};

 // ---- Directives ----
 const levels=[],on=()=>levels.every(l=>l.on);
 const conditional=(word,rest,line)=>{
  if(['if','ifdef','ifndef','ifeq','ifne'].includes(word)){const outer=on(),name=rest.trim().split(/\s+/)[0];let yes=false;if(outer){if(word==='ifdef'||word==='ifndef')yes=(defines.has(name)||lookIn(now())(name,line,true)!==undefined)===(word==='ifdef');else{const v=early(expandWords(rest.replace(/\bdefined\s*\(?\s*(\w+)\s*\)?/g,(_,n)=>defines.has(n)||lookIn(now())(n,line,true)!==undefined?'1':'0'),defines),line);yes=word==='ifeq'?v===0:v!==0;}}levels.push({on:yes,done:yes||!outer,line});return true;}
  if(['else','elif','elseif'].includes(word)){const l=levels.at(-1);if(!l)fail(`«${word}» sin un if`,line);if(word==='else'){l.on=!l.done;l.done=true;}else{l.on=false;if(!l.done){l.on=early(expandWords(rest,defines),line)!==0;l.done=l.on;}}return true;}
  if(word==='endif'){if(!levels.pop())fail('endif sin un if',line);return true;}return false;
 };
 const include=(rest,line)=>{
  const file=/^[<"]([^>"]+)[>"]/.exec(rest.trim())?.[1];if(!file)fail('Falta el nombre del archivo',line);
  if(gnu&&/^(?:avr|util)\/[\w.]+$/.test(file))return;const m=/^(m|tn|usb)?(\w+?)def\.inc$/i.exec(file);
  if(m){const wanted=file.toLowerCase().replace('def.inc',''),mine={atmega328p:['m328p','m328'],atmega2560:['m2560'],atmega32u4:['m32u4'],attiny85:['tn85']}[chip.id];if(!mine.includes(wanted))fail(`${file} es de otro chip: esta placa tiene un ${chip.name}`,line);return;}
  fail(`No se puede incluir ${file}: pegá su contenido en el programa`,line);
 };
 const SECTION={'.text':'text','.data':'data','.bss':'bss','.eeprom':'eeprom','.noinit':'bss'};
 const directive=(word,rest,line)=>{
  const list=()=>pieces(rest);
  switch(word){
   case 'text':case 'cseg':section='text';return;case 'data':case 'dseg':section=gnu?'data':'bss';return;case 'bss':section='bss';return;case 'eseg':section='eeprom';return;
   case 'section':{const n=/^[.\w]+/.exec(rest.trim())?.[0]||'';section=n.startsWith('.progmem')?'progmem':SECTION[n]||(n.startsWith('.text')||/^\.(?:init|fini|vectors)/.test(n)?'text':fail(`Sección desconocida: ${n}`,line));return;}
   case 'global':case 'globl':case 'extern':case 'weak':for(const n of list())globals.add(n);return;
   case 'include':include(rest,line);return;
   case 'device':{const d=rest.trim().toLowerCase();if(d!==chip.id&&d!==chip.id.replace(/p$/,''))fail(`El programa es para ${rest.trim()}: esta placa tiene un ${chip.name}`,line);return;}
   case 'def':{const m=/^([A-Za-z_]\w*)\s*=\s*(\S+)$/.exec(rest.trim()),n=m&&registerOf(m[2],line,true);if(!m||n===null)fail('Se escribe .def nombre = r16',line);aliases=new Map(aliases).set(m[1].toLowerCase(),n);return;}
   case 'undef':aliases=new Map(aliases).set(rest.trim().toLowerCase(),null);return;
   case 'equ':case 'set':case 'equiv':{const m=/^([A-Za-z_.][\w$.]*)\s*[=,]\s*(.+)$/s.exec(rest.trim());if(!m)fail(`Se escribe .${word} nombre ${gnu?',':'='} valor`,line);assign(m[1],m[2],line,word==='set'||gnu);return;}
   case 'org':{const v=early(rest,line)*(isCode(section)&&!gnu?2:1);const to=v-(gnu?0:base[section]);if(to<0)fail(`.org ${rest.trim()} queda antes del comienzo de esa memoria (${hex(base[section])})`,line);if(gnu&&to<at[section])fail('.org no puede volver atrás',line);if(gnu)fill(to-at[section],line);else at[section]=to;return;}
   case 'db':case 'byte':{
    // In the data memory of Atmel, .byte keeps places; everywhere else it writes values.
    if(word==='byte'&&!gnu){if(isCode(section))fail('.byte reserva lugar en la memoria de datos: en el programa usá .db',line);at[section]+=early(rest,line);inside(line);return;}
    const values=list().map(v=>v[0]==='"'?textBytes(v,line):v);if(!values.length)fail('Faltan los valores',line);bytes(values,1,line);if(!gnu&&isCode(section)&&at[section]&1){fill(1,line);warnings.push(`Línea ${line}: .db tiene una cantidad impar de bytes; se agregó un cero, como hace el ensamblador de Atmel.`);}return;}
   case 'dw':case 'word':case 'short':case 'hword':case '2byte':bytes(list(),2,line);return;case 'dd':case 'long':case '4byte':case 'int':bytes(list(),word==='int'?2:4,line);return;
   case 'ascii':case 'asciz':case 'string':bytes(list().flatMap(v=>v[0]==='"'?[[...textBytes(v,line),...(word==='ascii'?[]:[0])]]:fail('Se esperaba un texto entre comillas',line)),1,line);return;
   case 'space':case 'skip':case 'zero':{const [n,v]=list();fill(early(n,line),line,v?early(v,line):0);return;}
   case 'align':case 'balign':case 'p2align':{const [n,v]=list(),k=early(n,line),step=word==='balign'?k:2**k;if(step>1)fill((step-at[section]%step)%step,line,v?early(v,line):0);return;}
   case 'comm':case 'lcomm':{const [n,size]=list(),old=section;section='bss';setSymbol(n,{section,offset:at.bss},line,true);at.bss+=early(size,line);section=old;return;}
   case 'error':fail(rest.trim().replace(/^"|"$/g,'')||'.error',line);case 'exit':ended=true;return;case 'end':if(gnu)return;ended=true;return;
   case 'type':case 'size':case 'file':case 'ident':case 'list':case 'nolist':case 'listmac':case 'message':case 'warning':case 'overlap':case 'nooverlap':case 'arch':case 'cfi_startproc':case 'cfi_endproc':case 'func':case 'endfunc':case 'p2':case 'title':case 'csegsize':return;
  }
  fail(`Directiva desconocida: .${word}`,line);
 };
 const assign=(name,text,line,again)=>{const v=evaluate(text,line,lookIn(now(),true));const here=now();if(Number.isFinite(v)&&!/\d[bf]\b/.test(text))setSymbol(name,{value:v},line,again);else{let busy=false;setSymbol(name,{get value(){if(busy)fail(`«${name}» se define con su propio valor`,line);busy=true;try{return evaluate(text,line,lookIn(here));}finally{busy=false;}}},line,again);}};

 // ---- Operands ----
 function registerOf(text,line,soft=false,from=aliases){
  let t=String(text??'').trim();if(/:/.test(t)){const [high,low]=t.split(':').map(q=>registerOf(q,line,soft,from));if(high!==low+1)fail(`${t} no es un par: se escribe r25:r24`,line);return low;}
  const m=REGISTER.exec(t);if(m&&+m[1]<32)return +m[1];const name=t.toLowerCase(),own=from.get(name),a=(own===undefined?aliases.get(name):own)??ALIAS[name];if(a!==undefined)return a;
  if(soft)return null;fail(t?`Se esperaba un registro (r0 a r31); hay «${t}»`:'Falta un registro',line);
 }
 function instruction(word,rest,line){
  const ops=pieces(rest),need=n=>{if(ops.length!==n)fail(`${word.toUpperCase()} lleva ${n===0?'cero operandos':n===1?'un operando':n+' operandos'}; hay ${ops.length}`,line);},size=LONG.has(word)?4:2;
  if(!isCode(section))fail('Las instrucciones van en la memoria del programa: falta .cseg o .text',line);if(at[section]&1)fail('Una instrucción quedó en una dirección impar: agregá un byte o .align 1 después de los datos',line);
  if(chip.small&&/^(jmp|call|f?mul\w*)$/.test(word))fail(`El ${chip.name} no tiene ${word.toUpperCase()}${word==='jmp'||word==='call'?`: usá R${word.toUpperCase()}`:''}`,line);if(!chip.wide&&/^e(ijmp|icall|lpm)$/.test(word))fail(`El ${chip.name} no tiene ${word.toUpperCase()}`,line);
  const named=aliases;emit(size,line,(memory,offset,item)=>{
   const look=lookIn({...item.here,size}),value=t=>{const v=evaluate(t,line,look);if(!Number.isFinite(v))fail(`No se puede calcular «${t}»`,line);return v;},reg=i=>registerOf(ops[i],line,false,named),from=(i,low,high=31)=>{const r=reg(i);if(r<low||r>high)fail(`${word.toUpperCase()} solo sirve con r${low} a r${high}; ${ops[i].trim()} es r${r}`,line);return r;};
   const small=(i,low,high,what)=>{const v=value(ops[i]);if(v<low||v>high)fail(`${what} de ${word.toUpperCase()} va de ${low} a ${high}; «${ops[i].trim()}» vale ${v}`,line);return v;},put=(...words)=>words.forEach((w,i)=>{memory[offset+2*i]=w&255;memory[offset+2*i+1]=w>>8&255;});
   // A register of the peripherals: the I/O instructions and those of memory number it in two ways.
   const bare=t=>registers.get(fold(t.trim()))??null,io=(i,most)=>{
    const t=ops[i],own=bare(t);let v;if(own!==null&&!symbols.has('0:'+fold(t.trim()))){if(own>=0x60)fail(`${t.trim()} está fuera del alcance de ${word.toUpperCase()}: usá lds y sts`,line);if(gnu&&!bareIO())fail(`En avr-gcc ${t.trim()} vale ${hex(own)}, que es su lugar en la memoria: con ${word} se escribe _SFR_IO_ADDR(${t.trim()})`,line);v=own-32;}else v=value(t);
    if(v<0||v>most)fail(most===31?`${word.toUpperCase()} solo llega a los registros de 0 a 0x1F; ${t.trim()} es ${hex(v)}: usá in y out`:`${word.toUpperCase()} llega hasta 0x3F; ${t.trim()} es ${hex(v)}`,line);return v;};
   const memoryAt=i=>{const t=ops[i],own=bare(t);let v;if(own!==null&&!symbols.has('0:'+fold(t.trim()))){if(!gnu&&included&&own<0x60)fail(`${t.trim()} vale ${hex(own-32)}, su lugar para in y out: con ${word} se escribe ${t.trim()}+0x20`,line);v=own;}else v=value(t);if(v<0||v>65535)fail(`Dirección fuera de la memoria: ${v}`,line);return v;};
   const target=i=>{const t=ops[i].trim(),v=value(t),w=gnu?v/2:v;if(!Number.isInteger(w))fail('El destino del salto queda en una dirección impar',line);return w;},here=(base[item.section]+item.offset)/2+1;
   const near=(i,most,name)=>{const k=target(i)-here;if(k<-most-1||k>most)fail(word in opposite?`${ops[i].trim()} queda a ${Math.abs(k)} palabras y ${word.toUpperCase()} llega a ${most}: usá ${opposite[word]} para saltear un rjmp`:`${ops[i].trim()} queda a ${Math.abs(k)} palabras y ${word.toUpperCase()} llega a ${most}: usá ${name}`,line);return k;};
   if(pair[word]!==undefined){need(2);const d=reg(0),r=reg(1);return put(pair[word]|d<<4|r&15|(r&16)<<5);}
   if(twice[word]!==undefined){need(1);const d=reg(0);return put(twice[word]|d<<4|d&15|(d&16)<<5);}
   if(byte[word]!==undefined){need(2);const d=from(0,16);let k=small(1,-128,255,'El valor')&255;if(word==='cbr')k=~k&255;return put(byte[word]|d-16<<4|k&15|(k&240)<<4);}
   if(word==='ser'){need(1);return put(0xef0f|from(0,16)-16<<4);}
   if(single[word]!==undefined){need(1);return put(single[word]|reg(0)<<4);}
   if(plain[word]!==undefined){if(word==='spm'&&ops.length)return put(0x95f8);need(0);return put(plain[word]);}
   if(bits[word]!==undefined){need(2);return put(bits[word]|reg(0)<<4|small(1,0,7,'El bit'));}
   if(ports[word]!==undefined){need(2);return put(ports[word]|io(0,31)<<3|small(1,0,7,'El bit'));}
   if(halves[word]){need(2);const [code,low,high]=halves[word];return put(code|from(0,low,high)-16<<4|from(1,low,high)-16);}
   if(branches[word]!==undefined){need(1);const code=branches[word];return put(code|(near(0,63)&127)<<3);}
   switch(word){
    case 'brbs':case 'brbc':{need(2);const s=small(0,0,7,'El bit');const k=target(1)-here;if(k<-64||k>63)fail(`${ops[1].trim()} queda a ${Math.abs(k)} palabras y ${word.toUpperCase()} llega a 63`,line);return put((word==='brbs'?0xf000:0xf400)|(k&127)<<3|s);}
    case 'bset':case 'bclr':need(1);return put((word==='bset'?0x9408:0x9488)|small(0,0,7,'El bit')<<4);
    case 'rjmp':case 'rcall':{need(1);let k=target(0)-here;
     // In a small memory the jump goes round its end.
     if(room<=4096)k=(k+room+(room>>1))%room-(room>>1);if(k<-2048||k>2047)fail(`${ops[0].trim()} queda a ${Math.abs(k)} palabras y ${word.toUpperCase()} llega a 2047: usá ${word.slice(1)}`,line);return put((word==='rjmp'?0xc000:0xd000)|k&0xfff);}
    case 'jmp':case 'call':{need(1);const w=target(0);if(w<0||w>=room)fail('El destino del salto está fuera de la memoria',line);const high=w>>16;return put((word==='jmp'?0x940c:0x940e)|high&1|(high&62)<<3,w&65535);}
    case 'lds':need(2);return put(0x9000|reg(0)<<4,memoryAt(1));case 'sts':need(2);return put(0x9200|reg(1)<<4,memoryAt(0));
    case 'in':need(2);{const a=io(1,63);return put(0xb000|reg(0)<<4|a&15|(a&48)<<5);}case 'out':need(2);{const a=io(0,63);return put(0xb800|reg(1)<<4|a&15|(a&48)<<5);}
    case 'movw':{need(2);const d=reg(0),r=reg(1);if(d&1||r&1)fail('MOVW copia pares: los dos registros tienen que ser pares',line);return put(0x0100|d>>1<<4|r>>1);}
    case 'adiw':case 'sbiw':{need(2);const d=reg(0);if(d<24||d&1)fail(`${word.toUpperCase()} solo sirve con r24, r26 (X), r28 (Y) y r30 (Z)`,line);const k=small(1,0,63,'El valor');return put((word==='adiw'?0x9600:0x9700)|d-24<<3|k&15|(k&48)<<2);}
    case 'lpm':case 'elpm':{const far=word==='elpm';if(!ops.length)return put(far?0x95d8:0x95c8);need(2);const p=ops[1].replace(/\s/g,'').toUpperCase();if(p!=='Z'&&p!=='Z+')fail(`${word.toUpperCase()} lee con Z o Z+`,line);return put((far?0x9006:0x9004)|reg(0)<<4|(p==='Z+'?1:0));}
    case 'ld':case 'ldd':case 'st':case 'std':{
     need(2);const load=word[0]==='l',r=reg(load?0:1),p=ops[load?1:0].replace(/\s/g,''),up=p.toUpperCase(),code=pointer[up];if(code!==undefined)return put(code|(load?0:0x200)|r<<4);
     const m=/^([YZ])\+(.+)$/i.exec(p);if(!m)fail(/^X\+/i.test(p)?'X no admite un desplazamiento: solo Y y Z':`${word.toUpperCase()} usa X, Y o Z; hay «${p}»`,line);const q=value(m[2]);if(q<0||q>63)fail(`El desplazamiento va de 0 a 63; «${m[2]}» vale ${q}`,line);
     return put(0x8000|(m[1].toUpperCase()==='Y'?8:0)|(load?0:0x200)|r<<4|q&7|(q&24)<<7|(q&32)<<8);}
   }
  });
 }

 // ---- Line by line ----
 let ended=false,recording=null;const words=/^\s*(?:([A-Za-z_.][\w$.]*|\d+)\s*:(?!=))?\s*(.*)$/s;
 function statement(text,line,args=null){
  if(ended||extra>200000)return;if(args)text=args(text);
  if(recording){
   const m=/^\s*\.(endm|endmacro|endr|rept|macro)\b/i.exec(text),w=m?.[1].toLowerCase();if(w==='rept'||w==='macro')recording.level++;else if(w&&recording.level)recording.level--;
   else if(w){const r=recording;recording=null;if(r.count!==undefined){for(let n=0;n<r.count;n++)for(const q of r.body)statement(q.text,q.line);}else macros.set(r.name.toLowerCase(),r);return;}
   recording.body.push({text,line});return;
  }
  const sharp=/^\s*#\s*(\w+)\s*(.*)$/s.exec(text);
  if(sharp){
   const [,word,rest]=sharp;if(conditional(word,rest,line)||!on())return;
   if(word==='define'){const d=/^([A-Za-z_]\w*)(\(([^)]*)\))?\s*(.*)$/s.exec(rest);if(!d)fail('Directiva #define no compatible',line);const body=d[4].trim();if(!d[2]&&!body)symbols.set('0:'+fold(d[1]),{value:1});else defines.set(d[1],{params:d[2]?d[3].split(',').map(q=>q.trim()).filter(Boolean):null,body});return;}
   if(word==='undef'){defines.delete(rest.trim());return;}if(word==='include'){include(rest,line);return;}if(word==='error')fail(rest.replace(/^"|"$/g,'')||'#error',line);if(['pragma','warning','message','line'].includes(word))return;fail(`Directiva desconocida: #${word}`,line);
  }
  const first=/^\s*\.(\w+)\s*(.*)$/s.exec(text);if(first&&conditional(first[1].toLowerCase(),first[2],line)||!on())return;
  text=expandWords(text,defines);if(!text.trim())return;
  const [,label,body]=words.exec(text);
  if(label){if(/^\d+$/.test(label))spots.push({n:label,section,offset:at[section],order:spots.length?spots.at(-1).order+1:1});else{if(REGISTER.test(label))fail(`«${label}» no sirve como etiqueta: es un registro`,line);setSymbol(label,{section,offset:at[section]},line);if(!scope)names.set(label,{section,offset:at[section],line});}if(body.trim())statement(body,line);return;}
  const equal=/^([A-Za-z_.][\w$.]*)\s*=(?!=)\s*(.+)$/s.exec(body.trim());if(equal&&gnu){assign(equal[1],equal[2],line,true);return;}
  const dot=/^\.(\w+)\s*(.*)$/s.exec(body.trim());
  if(dot){
   const word=dot[1].toLowerCase();if(word==='macro'){const m=/^([A-Za-z_]\w*)\s*,?\s*(.*)$/s.exec(dot[2].trim());if(!m)fail('Falta el nombre de la macro',line);recording={name:m[1],params:m[2]?m[2].split(/[\s,]+/).filter(Boolean).map(q=>q.split('=')):[],body:[],level:0,line};return;}
   if(word==='rept'){recording={count:early(dot[2],line),body:[],level:0,line};return;}directive(word,dot[2],line);return;
  }
  const m=/^([A-Za-z_]\w*)\s*(.*)$/s.exec(body.trim());if(!m)fail(`No se entiende «${body.trim()}»`,line);const word=m[1].toLowerCase(),macro=macros.get(word);
  if(macro){
   if(++extra>5000)fail(`La macro ${macro.name} se llama a sí misma sin fin`,line);const list=pieces(m[2]).flatMap(q=>gnu&&!/[,"'(]/.test(q)&&/\s/.test(q)&&pieces(m[2]).length===1&&macro.params.length>1?q.split(/\s+/):[q]),old=scope,mark=++anonymous;scope=gnu?old:mark;
   const fill=gnu?t=>t.replace(/\\(@|\(\)|[A-Za-z_]\w*)/g,(all,n)=>{if(n==='@')return String(mark);if(n==='()')return '';const i=macro.params.findIndex(p=>p[0].replace(/:.*/,'')===n);return i<0?all:list[i]||macro.params[i][1]||'';}):t=>t.replace(/@(\d)/g,(_,n)=>list[+n]??fail(`A la macro ${macro.name} le falta el operando ${n}`,line));
   for(const q of macro.body)statement(fill(q.text),line);scope=old;return;
  }
  if(!known.has(word))fail(`No existe la instrucción «${m[1]}»`,line);instruction(word,m[2],line);
 }
 for(const {text,line}of rows)statement(text,line);
 if(recording)fail(`Falta ${recording.count!==undefined?'.endr':'.endm'}`,recording.line);if(levels.length)fail('Falta .endif',levels.at(-1).line);

 // ---- Where everything goes ----
 const flash=new Uint8Array(chip.flash).fill(255),lines=new Map(),write=(memory,s,item)=>{item.put(memory,s+item.offset,item);};let size=0;
 const main=gnu&&names.get('main')?.section==='text'?names.get('main'):null;
 // With main(), what the C library puts before it: the table of interrupts, the stack and the first values of the data.
 const table=main?chip.vectors.length*chip.vectorWords*2:0,handlers=new Map();
 if(main){for(const [name,q]of names){const n=isCode(q.section)?vectorOf(chip,name):-1;if(n>0&&(/_vect$/.test(name)||/^__vector_\d+$/.test(name)))handlers.set(n,q);}for(const n of globals)if(/_vect$/.test(n)&&vectorOf(chip,n)<0)fail(`${chip.name} no tiene la interrupción ${n}`,names.get(n)?.line??1);}
 // The code that starts it all, given where each thing is: once to know how long it is, and again when that is known.
 const small=chip.vectorWords===1,jump=(from,to,call=false)=>small?[(call?0xd000:0xc000)|(to>>1)-(from>>1)-1&0xfff]:[(call?0x940e:0x940c)|(to>>17&1)|(to>>17&62)<<3,to>>1&65535];
 const startup=(from,load,entry)=>{
  const out=[],here=()=>from+2*out.length,ldi=(r,v)=>out.push(0xe000|r-16<<4|v&15|(v&240)<<4),cpi=(r,v)=>out.push(0x3000|r-16<<4|v&15|(v&240)<<4),dataEnd=ramStart+at.data,bssEnd=base.bss+at.bss;
  out.push(0x2411,0xbe1f);ldi(28,chip.ram&255);ldi(29,chip.ram>>8);out.push(0xbfde,0xbfcd);
  if(at.data){ldi(17,dataEnd>>8);ldi(26,ramStart&255);ldi(27,ramStart>>8);ldi(30,load&255);ldi(31,load>>8);out.push(0xc002,0x9005,0x920d);cpi(26,dataEnd&255);out.push(0x07b1,0xf7d9);}
  if(at.bss){ldi(18,bssEnd>>8);ldi(26,base.bss&255);ldi(27,base.bss>>8);out.push(0xc001,0x921d);cpi(26,bssEnd&255);out.push(0x07b2,0xf7e1);}
  out.push(...jump(here(),entry,true));const stop=here();out.push(0x94f8,0xcfff);const bad=here();out.push(...jump(bad,0));return {out,bad};
 };
 base.bss=gnu?ramStart+at.data:ramStart;
 if(main){base.progmem=table;base.text=table+at.progmem+(at.progmem&1)+2*startup(0,0,0).out.length;}else base.progmem=at.text+(at.text&1);
 const used=new Uint8Array(chip.flash);
 for(const name of ['text','progmem'])for(const item of sections[name]){
  const from=base[name]+item.offset;if(from+item.size>chip.flash)fail(`El programa no entra: el ${chip.name} tiene ${chip.flash/1024} KB`,item.line);
  write(flash,base[name],item);for(let b=from;b<from+item.size;b++){if(used[b])fail('Dos partes del programa caen en la misma dirección: revisá los .org',item.line);used[b]=1;if(!(b&1))lines.set(b>>1,item.line);}size=Math.max(size,from+item.size);
 }
 for(const name of ['data','bss'])if(base[name]+at[name]>chip.ram+1)fail(`Los datos no entran: el ${chip.name} tiene ${chip.ram-ramStart+1} bytes de memoria`,sections[name].at(-1)?.line??1);
 const image=new Uint8Array(at.data);for(const item of sections.data)write(image,0,item);if(sections.bss.length)fail('En esa sección no se pueden escribir valores: solo reservar lugar',sections.bss[0].line);
 if(main){
  const load=size+(size&1);if(load+image.length>chip.flash)fail('El programa no entra con los valores de sus datos',1);flash.set(image,load);size=load+image.length;
  const from=table+at.progmem+(at.progmem&1),put=(at,words)=>words.forEach((w,i)=>{flash[at+2*i]=w&255;flash[at+2*i+1]=w>>8;}),{out,bad}=startup(from,load,base.text+main.offset);put(from,out);
  for(let n=0;n<chip.vectors.length;n++){const p=n*chip.vectorWords*2,q=handlers.get(n);put(p,jump(p,n===0?from:q?base[q.section]+q.offset:bad));}
 }else if(at.data)fail('Los datos con valores (.data) necesitan main(): el arranque los copia a la memoria',sections.data[0]?.line??1);
 const variables=[...names].filter(([,q])=>q.section==='data'||q.section==='bss').map(([name,q])=>({name,at:base[q.section]+q.offset})),labels=[...names].filter(([,q])=>isCode(q.section)).map(([name,q])=>({name,at:base[q.section]+q.offset>>1,line:q.line})),eeprom={};
 const cells=new Uint8Array(at.eeprom).fill(255);for(const item of sections.eeprom)write(cells,0,item);cells.forEach((v,i)=>{if(v!==255)eeprom[i]=v;});
 if(!size)fail('El programa no tiene ninguna instrucción',1);
 return {flash,size,lines,labels,variables,eeprom,dialect:gnu?'gnu':'atmel',warnings,ram:at.data+at.bss};
}
