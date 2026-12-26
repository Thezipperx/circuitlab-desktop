// The registers of the chip inside a sketch. One that uses them does not run on the functions of Arduino alone: it runs on
// the timers, the converter and the ports of its AVR, and its instructions take time. In an ESP32 those of the pins are here.
import {boardChips,chipOf} from './avr/chips.mjs';
import {espChips} from './esp/units.mjs';
import {fail,preprocess} from './sketch-parser.mjs';

const isAvr=board=>Object.hasOwn(boardChips,board),isEsp=board=>Object.hasOwn(espChips,board);
const macros=`#define _BV(b) (1 << (b))
#define bit_is_set(r, b) ((r) & (1 << (b)))
#define bit_is_clear(r, b) (!((r) & (1 << (b))))
#define loop_until_bit_is_set(r, b) while (!((r) & (1 << (b))))
#define loop_until_bit_is_clear(r, b) while ((r) & (1 << (b)))
`;
const preludes=new Map();
/** What the headers of the chip define, for the preprocessor. Each program gets its own copy. */
export function chipMacros(board){let map=preludes.get(board);if(!map){map=new Map();if(isAvr(board))preprocess(macros,{macros:map});preludes.set(board,map);}return new Map(map);}

/** What avr-libc declares and a sketch calls by its name: how many arguments, from and to. */
const one=[1,1],none=[0,0];
export const chipCalls={_delay_ms:one,_delay_us:one,_delay_loop_1:one,_delay_loop_2:one,wdt_enable:one,wdt_reset:none,wdt_disable:none,set_sleep_mode:one,sleep_enable:none,sleep_disable:none,sleep_cpu:none,sleep_mode:none,sleep_bod_disable:none,power_adc_disable:none,power_adc_enable:none,power_all_disable:none,power_all_enable:none,__asm:one};
const espCalls={REG_WRITE:[2,2],REG_READ:one,REG_SET_BIT:[2,2],REG_CLR_BIT:[2,2],WRITE_PERI_REG:[2,2],READ_PERI_REG:one,SET_PERI_REG_MASK:[2,2],CLEAR_PERI_REG_MASK:[2,2]};
const sleepNames={atmega328p:{SLEEP_MODE_IDLE:0,SLEEP_MODE_ADC:2,SLEEP_MODE_PWR_DOWN:4,SLEEP_MODE_PWR_SAVE:6,SLEEP_MODE_STANDBY:12,SLEEP_MODE_EXT_STANDBY:14},attiny85:{SLEEP_MODE_IDLE:0,SLEEP_MODE_ADC:8,SLEEP_MODE_PWR_DOWN:16}},watchdog=Object.fromEntries(['15MS','30MS','60MS','120MS','250MS','500MS','1S','2S','4S','8S'].map((n,i)=>['WDTO_'+n,i]));

/** ISR(TIMER1_OVF_vect) {…} is a function that nobody calls. Returns its tokens and the interrupts that the program has. */
export function chipTokens(tokens,board){
 if(!isAvr(board))return {tokens,vectors:null};const chip=chipOf(board),out=[],vectors={};let found=false;
 for(let i=0;i<tokens.length;i++){
  const t=tokens[i],is=(n,v)=>tokens[i+n]?.kind==='op'&&tokens[i+n].v===v;
  if(t.kind==='id'&&/^(ISR|SIGNAL|EMPTY_INTERRUPT)$/.test(t.v)&&is(1,'(')&&tokens[i+2]?.kind==='id'){
   const name=tokens[i+2].v,own=chip.small?name.replace(/^TIM(?=\d_)/,'TIMER').replace('WATCHDOG','WDT'):name,at=chip.vectors.indexOf(own.replace(/_vect$/,''));if(!/_vect$/.test(name)||at<1)fail(`El ${chip.name} no tiene la interrupción ${name}`,t.line);if(vectors[at])fail(`ISR(${name}) está repetida`,t.line);
   let k=i+3;while(tokens[k]&&!(tokens[k].kind==='op'&&tokens[k].v===')'))k++;const op=v=>({kind:'op',v,line:t.line});vectors[at]=name;found=true;out.push({kind:'id',v:'void',line:t.line},{...tokens[i+2]},op('('),op(')'));if(t.v==='EMPTY_INTERRUPT')out.push(op('{'),op('}'));i=k;continue;
  }
  if(t.kind==='id'&&/^(asm|__asm__|__asm)$/.test(t.v)){out.push({...t,v:'__asm'});while(tokens[i+1]?.kind==='id'&&/volatile/.test(tokens[i+1].v))i++;found=true;continue;}
  out.push(t);
 }
 return {tokens:out,vectors:found?vectors:null};
}
const gpio=[['out',4,'put'],['out_w1ts',8,'set'],['out_w1tc',0xc,'clear'],['in',0x3c,'in'],['enable',0x20,'gives'],['enable_w1ts',0x24,'give'],['enable_w1tc',0x28,'take']],high={4:0x10,8:0x14,0xc:0x18,0x3c:0x40,0x20:0x2c,0x24:0x30,0x28:0x34};
const espTables=new Map();
/** The registers of the pins of an ESP32: by their names in a sketch and by their addresses. */
export function espRegisters(board){
 let table=espTables.get(board);if(table)return table;const {gpio:base,count}=espChips[board],names={},numbers={},places=new Map();
 for(const [name,at,does]of gpio)for(const from of count>32?[0,32]:[0]){const where=from?high[at]:at,own=from?name.replace(/^(out|in|enable)/,'$11'):name,q={does,from,at:base+where};for(const end of ['','.val','.data'])names[`GPIO.${own}${end}`]=q;numbers[`GPIO_${own.toUpperCase()}_REG`]=base+where;places.set(base+where,q);}
 espTables.set(board,table={names,numbers,places});return table;
}
/** What a program takes from the chip, by the names that it did not declare. Null for a sketch that takes nothing. */
export function chipUse(ast,board,vectors){
 if(!isAvr(board)&&!isEsp(board))return null;const own=new Set(Object.keys(ast.functions)),used=new Set(),called=new Set();
 const walk=o=>{if(!o||typeof o!=='object')return;if(Array.isArray(o)){for(const q of o)walk(q);return;}if(o.kind==='declare')for(const d of o.decls)own.add(d.name);else if(o.kind==='each'&&o.decl)own.add(o.decl.name);else if(o.kind==='var'||o.kind==='index')used.add(o.name);else if(o.kind==='call'&&typeof o.name==='string')called.add(o.name);for(const k in o)if(k!=='line')walk(o[k]);};
 walk(ast.globals);for(const f of Object.values(ast.functions)){for(const p of f.params||[])own.add(p.name);walk(f.body);}
 const free=n=>!own.has(n),calls=(table)=>Object.fromEntries(Object.entries(table).filter(([n])=>free(n)));
 if(isEsp(board)){const {names,numbers}=espRegisters(board),registers=new Map([...used].filter(n=>Object.hasOwn(names,n)&&free('GPIO')).map(n=>[n,names[n]])),constants=Object.fromEntries([...used].filter(n=>free(n)&&(Object.hasOwn(numbers,n)||/^BIT([12]?\d|3[01])$/.test(n))).map(n=>[n,numbers[n]??2**n.slice(3)]));return registers.size||Object.keys(constants).length||[...called].some(n=>Object.hasOwn(espCalls,n)&&free(n))?{registers,constants,calls:calls(espCalls)}:null;}
 const chip=chipOf(board),registers=new Map(),constants={},more={...chip.bits,...(sleepNames[chip.id]||sleepNames.atmega328p),...watchdog,RAMEND:chip.ram,E2END:chip.eeprom-1};
 for(const n of used)if(free(n)){if(Object.hasOwn(chip.registers,n))registers.set(n,{at:chip.registers[n],wide:chip.registers[n+'L']!==undefined||['ADC','ADCW','SP'].includes(n),runs:/^TCNT/.test(n)});else if(Object.hasOwn(more,n))constants[n]=more[n];}
 return registers.size||vectors||[...called].some(n=>Object.hasOwn(chipCalls,n)&&free(n))?{registers,constants,calls:calls(chipCalls),vectors:vectors||{}}:null;
}
