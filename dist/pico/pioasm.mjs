// The assembler of the PIO, as the one of the SDK: from a file .pio to the header that a program includes.
import {fail} from '../c/tokens.mjs';

const SOURCES={pins:0,x:1,y:2,null:3,isr:6,osr:7},TO={pins:0,x:1,y:2,null:3,pindirs:4,pc:5,isr:6,exec:7},MOVES={pins:0,x:1,y:2,exec:4,pc:5,isr:6,osr:7},FROM={pins:0,x:1,y:2,null:3,status:5,isr:6,osr:7},WHEN={'':0,'!x':1,'x--':2,'!y':3,'y--':4,'x!=y':5,pin:6,'!osre':7};
/** The value of an expression with the names that are known. */
function valueOf(text,names,line){
 const parts=text.match(/0[xX][\da-fA-F]+|0[bB][01]+|\d+|[A-Za-z_]\w*|<<|>>|::|[-+*/()|&^~]|\S/g)||[];let i=0;
 const one=()=>{const t=parts[i++];if(t==='('){const v=all(0);if(parts[i++]!==')')fail('Falta cerrar un paréntesis',line);return v;}if(t==='-')return -one();if(t==='~')return ~one();if(t==='::'){let v=one(),w=0;for(let k=0;k<32;k++)if(v>>>k&1)w|=1<<31-k;return w>>>0;}
  if(t===undefined)fail('Falta un valor',line);if(/^\d/.test(t))return Number(t);if(!(t in names))fail(/^\w+$/.test(t)?`PIO: no existe «${t}»`:`PIO: no se entiende «${t}»`,line);return names[t];};
 const levels=[['|'],['^'],['&'],['<<','>>'],['+','-'],['*','/']],all=k=>{if(k===levels.length)return one();let a=all(k+1);while(levels[k].includes(parts[i])){const o=parts[i++],b=all(k+1);a=o==='|'?a|b:o==='^'?a^b:o==='&'?a&b:o==='<<'?a<<b:o==='>>'?a>>>b:o==='+'?a+b:o==='-'?a-b:o==='*'?a*b:Math.trunc(a/b);}return a;};
 const v=all(0);if(i<parts.length)fail(`PIO: sobra «${parts.slice(i).join(' ')}»`,line);return v;
}
/** Reads a file: its programs, with their instructions, and the C that it carries. */
export function assemblePio(source,file='programa.pio'){
 const programs=[],shared={},given={},open=[];let program=null,code=null,block=false;const at=n=>({line:n,file});
 source.replace(/\r/g,'').split('\n').forEach((row,index)=>{
  const line=at(index+1);if(code){if(/^\s*%\}/.test(row)){code=null;return;}code.push(row);return;}
  const passes=/^\s*%\s*([\w-]+)\s*\{\s*$/.exec(row);if(passes){code=[];if(passes[1]==='c-sdk')(program?program.c:open).push(code);return;}
  let text=row.replace(/(?:;|\/\/).*$/,'');if(block){const end=text.indexOf('*/');if(end<0)return;text=text.slice(end+2);block=false;}text=text.replace(/\/\*.*?\*\//g,' ');const from=text.indexOf('/*');if(from>=0){block=true;text=text.slice(0,from);}text=text.trim();if(!text)return;
  const names=()=>({...shared,...program?.names}),d=/^\.(\w+)\s*(.*)$/.exec(text);if(d){const [,word,rest]=d;
   if(word==='program'){if(!/^\w+$/.test(rest))fail('.program necesita un nombre',line);programs.push(program={name:rest,rows:[],names:{},given:{},labels:[],c:[],side:0,optional:false,dirs:false,origin:-1,wrap:null,target:0});return;}
   if(word==='define'){const m=/^(public\s+)?(\w+)\s+(.+)$/i.exec(rest);if(!m)fail('No se entiende el .define',line);const v=valueOf(m[3],names(),line);(program?program.names:shared)[m[2]]=v;if(m[1])(program?program.given:given)[m[2]]=v;return;}
   if(word==='lang_opt'||word==='pio_version')return;if(!program)fail(`.${word} va adentro de un .program`,line);
   if(word==='side_set'){const m=/^(.+?)(\s+opt)?(\s+pindirs)?$/.exec(rest);program.side=valueOf(m[1],names(),line)+(m[2]?1:0);program.optional=!!m[2];program.dirs=!!m[3];if(program.side<1||program.side>5)fail('.side_set: de 1 a 5 bits',line);return;}
   if(word==='origin'){program.origin=valueOf(rest,names(),line);return;}if(word==='wrap_target'){program.target=program.rows.length;return;}if(word==='wrap'){if(!program.rows.length)fail('.wrap va después de una instrucción',line);program.wrap=program.rows.length-1;return;}if(word==='word'){program.rows.push({word:rest,line});return;}
   fail(`La directiva .${word} del PIO no se admite`,line);}
  if(!program)fail('En un archivo .pio las instrucciones van después de .program',line);
  const label=/^(public\s+)?(\w+)\s*:\s*(.*)$/i.exec(text);if(label){program.names[label[2]]=program.rows.length;if(label[1])program.given['offset_'+label[2]]=program.rows.length;if(!label[3])return;text=label[3];}
  program.rows.push({text,line});if(program.rows.length>32)fail('Un programa del PIO tiene hasta 32 instrucciones',line);
 });
 for(const p of programs){p.code=p.rows.map(r=>r.word!==undefined?valueOf(r.word,{...shared,...p.names},r.line)&65535:encode(r.text,p,{...shared,...p.names},r.line));if(!p.code.length)fail(`El programa ${p.name} no tiene instrucciones`,at(1));p.wrap??=p.code.length-1;}
 return {programs,given,open:open.map(c=>c.join('\n'))};
}
function encode(text,p,names,line){
 let rest=text,delay=0,side=null;const wait=/\[([^\]]*)\]/.exec(rest);if(wait){delay=valueOf(wait[1],names,line);rest=rest.replace(wait[0],' ');}
 const flank=/\s+side(?:set|_set)?\s+(\([^)]*\)|\S+)/i.exec(rest);if(flank){side=valueOf(flank[1],names,line);rest=rest.replace(flank[0],' ');}
 const most=2**(5-p.side)-1;if(delay<0||delay>most)fail(`La espera [${delay}] no entra: con este .side_set llega a ${most}`,line);if(side!==null&&!p.side)fail('Hay un «side» y falta .side_set',line);if(side===null&&p.side&&!p.optional)fail('Falta «side»: el .side_set de este programa no es opcional (opt)',line);
 const bits=p.side-(p.optional?1:0);if(side!==null&&(side<0||side>=2**bits))fail(`side ${side} no entra en ${bits} ${bits===1?'bit':'bits'}`,line);const more=(side===null?0:(side|(p.optional?1<<bits:0))<<5-p.side)|delay;
 const [op,...words]=rest.trim().split(/[\s,]+/),low=words.map(w=>w.toLowerCase()),end=(o,arg,n)=>o<<13|more<<8|arg<<5|n,pick=(table,name,what)=>{if(!Object.hasOwn(table,name??''))fail(`PIO: ${what} «${name??''}» no existe para ${op}`,line);return table[name];},number=(t,min,max)=>{const v=valueOf(t??'',names,line);if(v<min||v>max)fail(`PIO: ${t} tiene que estar entre ${min} y ${max}`,line);return v;};
 const flag=list=>{const rel=list.at(-1)?.toLowerCase()==='rel';return number((rel?list.slice(0,-1):list).join(' '),0,7)|(rel?16:0);};
 switch(op.toLowerCase()){
  case 'nop':return end(5,2,2);
  case 'jmp':{const all=rest.trim().slice(3).trim(),m=/^(!\s*x(?!\w)|x\s*--|!\s*y(?!\w)|y\s*--|x\s*!=\s*y(?!\w)|pin(?!\w)|!\s*osre(?!\w))?\s*,?\s*(.+)$/i.exec(all);if(!m)fail('PIO: a jmp le falta adónde ir',line);return end(0,WHEN[(m[1]||'').replace(/\s/g,'').toLowerCase()],number(m[2],0,31));}
  case 'wait':{const v=number(words[0],0,1),kind=pick({gpio:0,pin:1,irq:2},low[1],'la fuente');return end(1,v<<2|kind,kind===2?flag(words.slice(2)):number(words.slice(2).join(' '),0,31));}
  case 'in':return end(2,pick(SOURCES,low[0],'la fuente'),number(words.slice(1).join(' '),1,32)&31);case 'out':return end(3,pick(TO,low[0],'el destino'),number(words.slice(1).join(' '),1,32)&31);
  case 'push':return end(4,(low.includes('iffull')?2:0)|(low.includes('noblock')?0:1),0);case 'pull':return end(4,4|(low.includes('ifempty')?2:0)|(low.includes('noblock')?0:1),0);
  case 'mov':{const m=/^mov\s+(\w+)\s*,\s*(!|~|::)?\s*(\w+)$/i.exec(rest.trim());if(!m)fail('PIO: no se entiende el mov',line);return end(5,pick(MOVES,m[1].toLowerCase(),'el destino'),(m[2]==='::'?16:m[2]?8:0)|pick(FROM,m[3].toLowerCase(),'la fuente'));}
  case 'irq':{const how=['set','nowait','wait','clear'].includes(low[0])?low[0]:null;return end(6,how==='clear'?2:how==='wait'?1:0,flag(how?words.slice(1):words));}
  case 'set':return end(7,pick({pins:0,x:1,y:2,pindirs:4},low[0],'el destino'),number(words.slice(1).join(' '),0,31));
 }
 fail(`El PIO no tiene la instrucción «${op}»`,line);
}
/** The header that pioasm would leave for a file. */
export function headerOf(source,file){
 const {programs,given,open}=assemblePio(source,file),hex=v=>'0x'+v.toString(16).padStart(4,'0');
 return `#include <hardware/pio.h>\n${Object.entries(given).map(([n,v])=>`#define ${n} ${v}\n`).join('')}`+programs.map(p=>`#define ${p.name}_wrap_target ${p.target}\n#define ${p.name}_wrap ${p.wrap}\n#define ${p.name}_pio_version 0\n${Object.entries(p.given).map(([n,v])=>`#define ${p.name}_${n} ${v}\n`).join('')}static const uint16_t ${p.name}_program_instructions[]={${p.code.map(hex).join(',')}};
static const struct pio_program ${p.name}_program={.instructions=${p.name}_program_instructions,.length=${p.code.length},.origin=${p.origin}};
static inline pio_sm_config ${p.name}_program_get_default_config(uint offset){pio_sm_config c=pio_get_default_sm_config();sm_config_set_wrap(&c,offset+${p.target},offset+${p.wrap});${p.side?`sm_config_set_sideset(&c,${p.side},${p.optional},${p.dirs});`:''}return c;}
${p.c.map(c=>c.join('\n')).join('\n')}\n`).join('')+open.join('\n')+'\n';
}
/** Whether a text is a program for the PIO and not C. */
export const isPio=text=>/^\s*\.program\s+\w+/m.test(text)&&!/^\s*#\s*(?:include|if|pragma)/m.test(text.replace(/%\s*[\w-]+\s*\{[\s\S]*?%\}/g,''));
