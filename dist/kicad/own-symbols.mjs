// Symbols that somebody drew for a project: a module, the inlet of the mains, a fuse of the chassis. No library says what they
// are, so it is told by the names of their pins, by their reference and by what is written on them. Also those of KiCad that
// belong to a front panel, wherever they come from.
import {CLOSED_AT_REST,OPEN_AT_REST,pinName} from './symbols.mjs';
import {fuseRatings} from './stated-ratings.mjs';

const figure=text=>Number(String(text).replace(',','.')),amount=(text,unit)=>{const m=new RegExp(`(?:^|[^\\w.,])(\\d+(?:[.,]\\d+)?)\\s*(m)?${unit}(?![A-Za-z])`).exec(text);return m?figure(m[1])*(m[2]?1e-3:1):null;};
/** The model of a symbol of that kind, or null. `stock`: its library is one of those of KiCad. */
// What a supply gives, among what is written on it: "230V AC a 12V DC 30W" says also what it takes. With marks, or as the only one
// left without the ranges and the alternating ones, or after an arrow or a preposition. Otherwise nobody knows.
function givenVolts(text){
 const all=[...text.matchAll(/(?<![\w.,])(\d+(?:[.,]\d+)?)\s*(M)?V\s*(DC|CC|AC|CA|~)?(?![A-Za-z])/g)].map(m=>({volts:figure(m[1])*(m[2]?1e-3:1),kind:m[3]||'',before:text.slice(0,m.index)})),direct=all.filter(v=>/^(DC|CC)$/.test(v.kind));
 const left=direct.length?direct:all.filter(v=>!v.kind&&!/\d\s*V?\s*(?:-|–|~|\.\.+)\s*$/.test(v.before)),each=new Set(left.map(v=>v.volts));if(each.size===1)return left[0].volts;
 const said=left.filter(v=>/(?:→|[-=]>|:|\/|(?<![A-Z])(?:A|TO|SALIDA|OUT|OUTPUT)\s*:?)\s*$/.test(v.before));return new Set(said.map(v=>v.volts)).size===1?said[0].volts:null;
}
export function recognizeOwn(d,stock){
 if(d.excluded||d.sim.device||d.sim.primitive||d.units>1||/^(DNP|DNF|NC|NM|NP|DNI)$/i.test(d.value)&&!(/^NC$/i.test(d.value)&&/^(S|SW|SB)\d/.test(d.reference)))return null;
 const pins=[...new Map(d.pins.filter(p=>p.type!=='no_connect').map(p=>[p.number,p])).values()],names=pins.map(p=>pinName(p.name)),said=`${d.name} ${d.value} ${d.description}`,upper=said.toUpperCase();
 const get=(...wanted)=>{for(const w of wanted){const i=names.indexOf(w);if(i>=0)return pins[i].number;}return null;},match=(type,list,props={},extra={})=>({type,pins:list,props,...extra}),all=(...list)=>list.every(p=>p!==null);
 const a=get('A'),b=get('B'),common=get('C','COM','GND');
 if(/ROTARY_?\s?ENCODER|\bENCODER\b|\bEC11\b|\bKY-040\b/.test(upper)&&all(a,b,common)&&pins.length<=5+(names.includes('MP')?1:0))return match('encoder',[a,b,common,get('S1','SW','SW1','D'),get('S2','SW2','E')]);
 const line=get('L','L1','AC/L','LINE'),neutral=get('N','AC/N','NEUTRAL'),inlet=/\bIEC[ _-]?(60320|C ?\d)|\bC(6|8|14|16|20)\b.{0,12}(INLET|RECEPTACLE|PLUG|FICHA|TOMA)|(FICHA|TOMA|ENTRADA)\b.{0,16}\b(RED|IEC|220|230)\b|MAINS INLET/.test(upper);
 if(stock)return null;
 if(inlet&&/^(J|P|CN|X)\d/.test(d.reference)){
  if(all(line,neutral))return match('mains',[line,neutral,get('PE','E','EARTH','GND')]);
  // Its pins only have numbers: what is written on it may say their order.
  const order=/\(\s*(L|N|PE)\s*[,/]\s*(L|N|PE)\s*[,/]\s*(L|N|PE)\s*\)/.exec(upper);if(order&&pins.length===3){const at=n=>pins.find(p=>p.number===String(order.slice(1).indexOf(n)+1))?.number??null;if(all(at('L'),at('N'),at('PE')))return match('mains',[at('L'),at('N'),at('PE')]);}
 }
 const inPlus=get('IN+','+IN','VIN+','+VIN'),inMinus=get('IN-','-IN','VIN-','-VIN'),outPlus=get('OUT+','+OUT','VOUT+','+VOUT','+V','V+','+VO'),outMinus=get('OUT-','-OUT','VOUT-','-VOUT','-V','V-','-VO'),fb=get('FB','VFB');
 if(all(inPlus,inMinus,outPlus,outMinus,fb)&&!/BOOST|ELEVADOR/.test(upper))return match('buckmodule',[inPlus,inMinus,outPlus,outMinus,fb],/LM2596|LM2576/.test(upper)?{value:1.23,maxCurrent:3}:{},{generic:!/XL4016/.test(upper)});
 if(all(line,neutral,outPlus,outMinus)){
  // «LRS-200-36» says watts and volts; otherwise they are written with their unit.
  const series=/\b(?:LRS|RS|SE|HLG|NES|S|RD|MDR|EDR|NDR|HDR)-(\d+)-(\d+(?:\.\d+)?)\b/.exec(upper),known=/\bHLK-?(?:(\d+)M|PM)(\d\d)\b/.exec(upper),volts=series?figure(series[2]):known?(known[2]==='03'?3.3:figure(known[2])):givenVolts(d.value.toUpperCase())??givenVolts(upper),watts=amount(`${d.value} ${d.description}`,'W')??(series?figure(series[1]):known?figure(known[1]||3):null),amps=amount(d.value,'A')??(watts>0&&volts>0?watts/volts:null);
  return match('acdc',[line,neutral,outPlus,outMinus],{...(volts>0?{value:volts}:{}),...(amps>0?{maxCurrent:amps}:{})},volts>0?{}:{unread:true});
 }
 const ground=get('GND','VSS'),supply=get('VCC','VDD','VIN','3V3'),scl=get('SCL','SCK'),sda=get('SDA');
 if(/\bOLED\b|_OLED_|SSD1306/.test(upper)&&all(ground,supply,scl,sda)&&!/SH110|SPI/.test(upper))return match('oled',[ground,supply,scl,sda],/128\s*[X×]\s*32/.test(upper)?{size:1}:{});
 if(pins.length===2){
  const two=pins.map(p=>p.number),plain=names.every((n,i)=>['',pins[i].number,'A','B'].includes(n)||/^PIN_?\d$/.test(n));
  if(plain&&(/^F\d/.test(d.reference)&&!/FERRITE|FILTER|FILTRO/.test(upper)||/^(FUSE|FUSIBLE)\b/i.test(d.description))){const ratings=fuseRatings(d.value,upper);return match('fuse',two,ratings?{ratings}:{},ratings?{}:{unread:true});}
  if(plain&&/^(S|SW|SB|Q)\d/.test(d.reference)&&/\bSPST\b|\bSINGLE THROW\b|^\s*(INTERRUPTOR|LLAVE)\b/i.test(`${d.value}\n${d.description}`)&&!/PUSH|PULSADOR|BUTTON/.test(upper))return match('switch',two,{value:OPEN_AT_REST.test(d.value)||!CLOSED_AT_REST.test(d.value)&&OPEN_AT_REST.test(d.description)?0:1});
 }
 // The terminals that take the wires in and out of the board.
 if(/^(J|P|CN|X)\d/.test(d.reference)&&pins.every((p,i)=>/^(passive|unspecified)$/.test(p.type)&&(['',p.number].includes(names[i])||/^PIN_?\d+$/.test(names[i]))))return {inert:true};
 return null;
}
