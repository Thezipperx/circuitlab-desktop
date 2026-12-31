// The names of the terminals, to speak of them from outside of the drawing: R1.2, U1.OUT, Q1.B. The parts that
// are a box with names have theirs in pin-layouts.mjs; here are the ones that are drawn with a symbol.
import {extraPins} from './pin-layouts.mjs';
import {boardSpecs} from './mcu-board.mjs';
import {pins,gateTypes} from './catalog.mjs';

const drawn={};
const give=(names,types)=>{for(const type of types.split(' '))drawn[type]=names;};
give(['1','2'],'resistor capacitor inductor fuse ldr thermistor switch button lamp varistor tvs diac ohmmeter');
// The current goes into a voltage source by the +, and it comes out of a current source by OUT.
give(['+','−'],'electrolytic dc battery ac pulse clock funcgen pwl cell solarcell voltmeter ammeter');
give(['IN','OUT'],'current');give(['A','K'],'diode schottky zener led photodiode');give(['C','E'],'phototransistor');
give(['C','B','E'],'npn pnp');give(['D','G','S'],'nmos pmos');give(['A','B','W'],'pot');give(['GND','OUT'],'logic');
give(['IN+','IN−','OUT'],'opamp comparator');give(['GND'],'ground');give(['1'],'probe netlabel');
for(const type of gateTypes)drawn[type]=['not','buffer'].includes(type)?['A','Y']:['A','B','Y'];

/** One name for each terminal, in their order. A part from KiCad keeps the names of its own symbol. */
export function terminalNames(c){
 if(c.type==='block')return (c.inside?.ports||[]).map(p=>p.name);
 if(c.type==='kicadpart')return (c.pinList||[]).map((number,i)=>c.pinNames?.[i]||number);
 // One that lists its elements has the terminals of its own symbol. An isolator always begins with its two supplies.
 if(c.elements&&c.padList?.length)return c.type==='digiso'?c.padList.map((number,i)=>i<6?extraPins.digiso[i].name:number):c.padList.slice();
 return extraPins[c.type]?.map(p=>p.name)||drawn[c.type]||pins(c).map((_,i)=>String(i+1));
}
// The same name may be written in several ways: Q̅, /Q, !Q, Q# and QN are one, and so are − and -.
const plain=text=>String(text).normalize('NFD').replace(/\s+/g,'').replace(/[−–]/g,'-').replace(/[′’]/g,"'");
function fold(text){
 let t=plain(text);const barred=/\u0305/.test(t)||/^[/!~]/.test(t)||/[#*]$/.test(t);
 t=t.replace(/[\u0300-\u036f]/g,'').replace(/^[/!~]+/,'').replace(/[#*]+$/,'');return (barred?'/':'')+t;
}
// A4/SDA answers to A4, to SDA and to the whole name. A bar over a part of the name belongs to that part.
const aliases=name=>{const parts=name.includes('/')&&!name.startsWith('/')?name.split('/').filter(Boolean):[];return [...new Set([name,...parts,...(/[′']/.test(name)?[name.replace(/[′']/,'P')]:[])].map(fold))];};
/** The terminals that a name or a number stands for; a name that several terminals share, such as GND, gives them all. */
export function terminalsOf(c,key){
 // #31 is the one in that place, whatever it is called: on a board, 31 is the pin of the program.
 const place=/^#(\d{1,4})$/.exec(String(key).trim());if(place){const n=Number(place[1]);return n>=1&&n<=terminalNames(c).length?[n-1]:[];}
 const names=terminalNames(c),written=fold(key),wanted=written.toUpperCase(),board=!!boardSpecs[c.type];
 // As it is written first: a decoder has the input A and the segment a.
 for(const same of [name=>fold(name)===written,name=>fold(name).toUpperCase()===wanted]){const list=names.flatMap((name,i)=>same(name)?[i]:[]);if(list.length)return list;}
 const found=test=>names.flatMap((name,i)=>aliases(name).some(a=>test(a.toUpperCase()))?[i]:[]);
 const exact=found(a=>a===wanted);if(exact.length)return exact;
 // On a board, 13 could be the terminal number 13 or the pin that the program calls 13.
 if(/^\d+$/.test(wanted)){const n=Number(wanted);if(board)return [];return c.padList?.length?c.padList.flatMap((p,i)=>String(p)===wanted?[i]:[]):n>=1&&n<=names.length?[n-1]:[];}
 const gpio=/^(?:GPIO|IO|GP)(\d+)$/.exec(wanted)?.[1],loose=found(a=>a.replace(/^\//,'')===wanted.replace(/^\//,'')||gpio!==undefined&&/^(?:IO|GP|GPIO)?(\d+)$/.exec(a)?.[1]===gpio);if(new Set(loose.map(i=>names[i])).size===1)return loose;
 // QN, NQ and Q_N for the one with the bar.
 const low=/^(?:N_?(.+)|(.+?)_?N)$/.exec(wanted),barred=low&&found(a=>a==='/'+(low[1]||low[2]));return barred?.length===1?barred:[];
}
/** How a terminal is called in an answer: U1.OUT, or R1.2 where the terminals have no name of their own. */
export const terminalName=(c,index)=>`${c.partOf||c.ref}.${c.type==='kicadpart'?c.padList?.[index]||c.pinList?.[index]||index+1:terminalNames(c)[index]??index+1}`;
/** The same in letters that the name of a net may have: U1.D9 instead of U1.D9/PWM, and the number if there are none. */
export function terminalTag(c,index){
 const name=terminalNames(c)[index]??'',found=[name,...name.split('/'),name.replace('′','P')].map(t=>t.replace(/−/g,'-')).find(t=>{if(!/^[A-Za-z0-9_+-]+$/.test(t))return false;const own=terminalsOf(c,t);return own.includes(index)&&(own.length===1||sharedName(t));});
 return (c.partOf||c.ref)+'.'+(c.type==='kicadpart'?c.padList?.[index]||c.pinList?.[index]||index+1:found||index+1);
}
/** «U1.OUT» as the part and its terminals, or a clear reason why not. */
export function findTerminal(components,text){
 const at=String(text).indexOf('.');if(at<1)throw Error(`«${text}» no es un terminal: se escribe como R1.2 o U1.OUT.`);
 const ref=String(text).slice(0,at),key=String(text).slice(at+1),c=components.find(c=>c.ref===ref&&c.type!=='netlabel');if(!c)throw Error(`No hay ninguna parte ${ref} en el esquema.`);
 return {component:c,terminals:chooseTerminals(c,key)};
}
// Several terminals with one name are the same connection only when it is a supply.
export const sharedName=name=>supply.test(fold(name));
const supply=/^(?:[ADPS]?GND|V(?:CC|DD|SS|EE|IN|OUT|BUS)|V[+-]|[+-]?\d+V\d*|SHIELD|NC)$/i;
/** How to ask for a terminal: by its name when no other has it, or when all that share it are joined, and if not by its place.
 * `nets` says where each one goes. */
export function terminalKey(c,index,nets){
 const names=terminalNames(c),name=names[index],same=names.flatMap((n,i)=>n===name?[i]:[]);
 return same.length<2||sharedName(name)&&same.every(i=>nets[i]===nets[index])?name:(boardSpecs[c.type]||c.padList?.length?'#':'')+(index+1);
}
export function chooseTerminals(c,key){
 const list=terminalsOf(c,key);if(!list.length)throw Error(`${c.ref} (${c.name||c.type}) no tiene el terminal ${key}. Tiene: ${terminalList(c)}.`);
 if(list.length>1&&!list.every(i=>supply.test(fold(terminalNames(c)[i]))))throw Error(`${c.ref} tiene ${list.length} terminales ${key}: usá su número (${list.map(i=>(boardSpecs[c.type]?'#':'')+(i+1)).join(' o ')}).`);
 return list;
}
export function terminalList(c){const names=terminalNames(c),plainNames=boardSpecs[c.type]||names.some(n=>/^\d/.test(n));return names.map((name,i)=>plainNames?name:`${i+1} ${name}`).join(', ');}
