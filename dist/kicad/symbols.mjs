// Decides which CircuitLab model a KiCad symbol stands for and which of its pins feeds each
// terminal. Pin names come first, since they say what a pin does; pin numbers are used only
// where the pinout is standard. A symbol that cannot be read with confidence has no model.
import {fuseRatings} from './stated-ratings.mjs';
import {partsFor} from '../parts.mjs';
import {recognizeMore} from './more-symbols.mjs';
import {readSource,sourceParts,drawnFormula} from '../spice-waves.mjs';

// "~{RST}" and the older "~RST" are read as "/RST"; subscripts and case do not matter.
export const pinName=text=>{const s=String(text??'').replace(/~\{([^{}]*)\}/g,'/$1').replace(/[_^]\{([^{}]*)\}/g,'$1').replace(/\s+/g,'').replace(/−/g,'-');return s==='~'?'':s.replace(/^~/,'/').replace(/~$/,'').toUpperCase();};

// ---- Values ------------------------------------------------------------------------
const POWER={p:-12,P:-12,n:-9,N:-9,u:-6,U:-6,'µ':-6,'μ':-6,m:-3,k:3,K:3,M:6,meg:6,G:9,g:9,T:12};
/** The digits of a number, where a comma or a dot may part the decimals or the thousands. As KiCad does: with both, the
 * last one parts the decimals; repeated, they part thousands; and so does a comma with three digits after it. */
function amount(said){
 const text=said.replace(/[.,]$/,''),dots=text.split('.').length-1,commas=text.split(',').length-1;
 if(dots&&commas){const last=Math.max(text.lastIndexOf('.'),text.lastIndexOf(',')),whole=text.slice(0,last);return /^\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*$/.test(whole)?whole.replace(/[.,]/g,'')+'.'+text.slice(last+1):null;}
 if(dots+commas>1)return /^\d{1,3}(?:[.,]\d{3})+$/.test(text)?text.replace(/[.,]/g,''):null;
 return /^[1-9]\d{0,2},\d{3}$/.test(text)?text.replace(',',''):text.replace(',','.');
}
const UNITS={resistor:'ohms?|Ω|Ω|R',capacitor:'F',inductor:'H'},EDGE='(?=$|[\\s/_;|,()±@]|-\\d+(?:[.,]\\d+)?\\s*(?:[kK]?V|m?W|%))',READERS=new Map();
function reader(kind){
 if(!READERS.has(kind)){
  const unit=UNITS[kind]||'(?!)',units=[...unit].some(c=>c==='Ω')?'(?:[oO][hH][mM][sS]?|Ω|Ω|[Rr])':`[${unit}${unit.toLowerCase()}]`,prefix=kind==='resistor'?'[mM][eE][gG]|[mkKMGgT]':'[mM][eE][gG]|[pnuµμmPNUkM]',digits='(\\d[\\d.,]*|[.,]\\d+)';
  READERS.set(kind,{
   // "4k7", "2R2", "R22" and "2mH2": the letter stands where the decimals begin.
   within:new RegExp(`(\\d*)(${prefix}${kind==='resistor'?'|[Rr]':''})(?:${units})?(\\d+)(?:${units})?${EDGE}`,'y'),
   written:new RegExp(`${digits}(?:[eE]([-+]?\\d+))?(?:\\s*(${prefix})(?:${units})?|\\s*(${units}))?${EDGE}`,'y'),
  });
 }
 return READERS.get(kind);
}
// The size of a chip is not its value: "R1206_10K_1%" is 10 kΩ, not 0.1206 Ω.
const SIZE='(?:01005|0201|0402|0603|0805|1008|1206|1210|1806|1808|1812|2010|2220|2225|2512)',SIZED=new RegExp(`(^|[\\s/_;|,(-])(?:(?:SMD|CHIP|R|C|L|RC|CC|CR)[\\s_-]?)?${SIZE}(?=$|[\\s/_;|,)-])`,'gi'),ONLY_SIZE=new RegExp(`^(?:(?:SMD|CHIP|R|C|L|RC|CC|CR)[\\s_-]?${SIZE}|0(?:1005|201|402|603|805))$`,'i');
// Reads "4k7", "2R2", "R22", "100nF/50V", "10 k 1%" and "0R". Returns null for anything else,
// because a part number must never pass for a value.
export function readValue(text,kind){
 const all=String(text??'').trim();if(ONLY_SIZE.test(all))return null;
 const rest=all.replace(SIZED,' ');return (rest!==all?readNumber(rest.trim(),kind):null)??readNumber(all,kind);
}
function readNumber(text,kind){
 // "1 000" and "2 200 uF"; with nothing but digits, KiCad reads them all together.
 const said=String(text??'').trim().replace(/^\+/,''),whole=/^[\d ]+$/.test(said)?said.replace(/ /g,''):said.replace(/^\d{1,3}(?: \d{3})+(?!\d)/,m=>m.replace(/ /g,'')),{within,written}=reader(kind);
 // "2 x 10uF" are two parts, and not one of 10 µF.
 if(/^\d+\s*[x×*]\s*\d/i.test(whole))return null;
 for(let at=0;at<whole.length;at++){
  if(at&&!/[\s/_;|,()±@]/.test(whole[at-1])||at&&/[\d][,.]$/.test(whole.slice(0,at))&&/\d/.test(whole[at]))continue;
  within.lastIndex=written.lastIndex=at;
  let m=within.exec(whole);
  if(m&&(m[1]||m[2]==='R'||m[2]==='r'))return Number(`${m[1]||0}.${m[3]}e${m[2].toUpperCase()==='R'?0:POWER[m[2].length>1?'meg':m[2]]}`);
  m=written.exec(whole);if(!m)continue;
  const digits=amount(m[1]);if(digits===null)continue;
  const shown=m[3]?POWER[m[3].length>1?'meg':m[3]]:0,value=Number(digits+'e'+(shown+Number(m[2]||0)));
  if(m[3]||m[4]&&m[4]!=='f')return value;
  // With no unit it is only known for resistors, and never when it says something else: "5 %" or "1/4W".
  if((kind==='resistor'||m[2])&&!/^\s*(?:[WVA%°]|mm|ppm)/i.test(whole.slice(at+m[0].length))&&!/^(?:1\/\d+|[357]\/(?:2|4|8|16))\s*W/i.test(whole.slice(at)))return value;
 }
 return null;
}
/** The number of a source, as "5", "3,3", "12 V" or "DC 5". */
export function levelOf(text){
 const m=/^\s*(?:dc\s*=?\s*)?([-+]?)\s*(\d[\d.,]*|[.,]\d+)(.*)$/is.exec(String(text??'')),digits=m&&amount(m[2]);
 return digits?spiceNumber(m[1]+digits+m[3].replace(/^\s+(?=(?:meg|[tgkmunpf])?[va]?(?:$|\s))/i,''),false):null;
}
// A unit may be apart from its number: "5 V", "10 kHz".
const UNIT_APART=/^([+-]?[\d.]+(?:e[+-]?\d+)?)\s+(?=(?:(?:meg|[tgkmunpf])?(?:v|a|hz|s|Ω|\u2126|ohms?|h|w)|meg|mil|[tgkmunp]|%|°|deg|rad)$)/i;
// SPICE reads M as milli; KiCad's own fields read it as mega. With `whole`, what follows the number has to be its unit: of anything else it
// is not known how much it is.
export function spiceNumber(text,spice=true,whole=false){
 const said=String(text??'').trim().replace(/[µμ]/g,'u'),m=/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(meg|mil|[tgkmunpf])?(.*)$/is.exec(whole?said.replace(/\d[\d.,]*|[.,]\d+/,digits=>amount(digits)??digits).replace(UNIT_APART,'$1'):said);
 if(!m||whole&&!/^[a-zΩ°%]*$/i.test(m[3]))return null;
 const suffix=m[2]||'',lower=suffix.toLowerCase();
 if(!spice&&suffix==='M')return Number(m[1])*1e6;
 const v=Number(m[1])*({t:1e12,g:1e9,meg:1e6,k:1e3,mil:25.4e-6,m:1e-3,u:1e-6,n:1e-9,p:1e-12,f:1e-15}[lower]??1);return whole?Number(v.toPrecision(15)):v;
}
const ZENERS=[3.3,3.6,3.9,4.3,4.7,5.1,5.6,6.2,6.8,7.5,8.2,9.1,10,11,12,13,15,16,18,20,22,24,27,30,33];
const ZENERS_52=[2.4,2.5,2.7,2.8,3,3.3,3.6,3.9,4.3,4.7,5.1,5.6,6,6.2,6.8,7.5,8.2,8.7,9.1,10,11,12,13,14,15,16,17,18,19,20,22,24,25,27,28,30,33];
export function voltageIn(text){
 const s=String(text??'').toUpperCase().replace(',','.');
 let m=/1N(47\d\d)/.exec(s);
 if(m)return ZENERS[Number(m[1])-4728]??null;
 m=/(?:1N|MMSZ|MMBZ|SMAZ)(52\d\d)/.exec(s);if(m)return ZENERS_52[Number(m[1])-5221]??null;
 m=/(\d+)V(\d+)/.exec(s);if(m)return Number(m[1]+'.'+m[2]);
 m=/(\d+(?:\.\d+)?)\s*V/.exec(s);if(m)return Number(m[1]);
 return null;
}
/** The first figure with a unit in a text in capitals: "250MA", ".5 A" and "1/4W". */
function figure(text,unit){const m=new RegExp(`(?:(\\d+)/)?(\\d*\\.?\\d+)\\s*(M?)${unit}`).exec(text);return m?Number(((m[1]?Number(m[1])/Number(m[2]):Number(m[2]))*(m[3]?1e-3:1)).toPrecision(12)):null;}
const close=(a,b)=>a.length>=5&&b.startsWith(a)||b.length>=5&&a.startsWith(b);
// Close relatives share the parameters the simulation uses.
const SAME=[[/^1N400[1-7]/,'1N4007'],[/^1N58(17|18|19|22)/,'1N5819'],[/^(1N914|1N4448|LL4148|MMBD4148)/,'1N4148'],[/^(MMBT|SST|PZT|PMBT)?3904/,'2N3904'],[/^(MMBT|SST|PZT|PMBT)?3906/,'2N3906'],[/^(MMBT|PN|PZT|PMBT|P2N)?2222/,'2N2222A'],[/^(MMBT|PN|PZT|PMBT)?2907/,'2N2907A'],[/^BC(54[5-9]|84[6-9]|550|850|23[789]|10[789])/,'BC547B'],[/^BC(55[6-9]|560|85[6-9]|860|30[789])/,'BC557B'],[/^BC(337|338|817|818)/,'BC337'],[/^TIP31/,'TIP31C'],[/^TIP32/,'TIP32C'],[/^(TIP|2N|MJE)3055/,'TIP3055'],[/^(TIP|MJ|MJE)2955/,'TIP2955'],[/^BD13[579]/,'BD139'],[/^BD1(36|38|40)/,'BD140'],[/^(BCP|BCX)5[46]/,'BCP56-16'],[/^2N700[02]/,'2N7000'],[/^IRFZ44/,'IRFZ44N'],[/^IRLZ44/,'IRLZ44N'],[/^IRF540/,'IRF540N'],[/^IRF9540/,'IRF9540N'],
 [/^(LM|LT|SA|NE)?(158|258|358|2904)/,'LM358'],[/^(LM|SA)?(124|224|324|2902)/,'LM324'],[/^(LM|UA|MC1?|µA)?(741|1458)/,'LM741'],[/^TL0[678][1-4]/,'TL072'],[/^(NE|SA)553[24]/,'NE5532'],[/^OPA[24]?13[24]/,'OPA2134'],[/^MCP600[1-9]/,'MCP6001'],[/^(RC|JRC|NJM|LM)?4558/,'RC4558'],[/^OP-?0?7/,'OP07'],[/^LM617[12]/,'LM6171'],
 [/^(E?CC83|12AX7|7025)/,'ECC83'],[/^(E?CC82|12AU7|6189)/,'ECC82'],[/^(E?CC81|12AT7)/,'ECC81'],[/^(E?CC88|E88CC|6DJ8|6922)/,'ECC88'],[/^(EL34|6CA7)/,'EL34'],[/^(EL84|6BQ5)/,'EL84'],[/^(EF86|6267)/,'EF86'],[/^(KT88|6550)/,'KT88'],[/^(6L6|5881)/,'6L6GC'],[/^6V6/,'6V6GT']];
const TUBE=/^([EPUG][ABCFHLMYZ]{1,3}\d{2,3}|E88CC|KT\d\d|\d{1,2}[A-Z]{1,2}\d{1,2}|5881|6550|6922|300|807)[A-Z]{0,3}$/;
export function knownPart(type,...texts){
 const list=partsFor(type);
 for(const raw of texts){
  const text=String(raw??'').toUpperCase().replace(/[^A-Z0-9µ.-]/g,'').replace(/^Q(?=2N)/,'');
  if(!text)continue;
  const found=list.find(p=>close(text,p.part.toUpperCase()));
  if(found)return found;
  const alias=SAME.find(([pattern])=>pattern.test(text)),same=alias&&list.find(p=>p.part===alias[1]);
  if(same)return same;
 }
 return null;
}

// ---- Sources written for SPICE -----------------------------------------------------
const assignments=text=>{const out={};for(const m of String(text??'').matchAll(/([\w.]+)\s*=\s*("(?:[^"\\]|\\.)*"|\S+)/g))out[m[1].toLowerCase()]=m[2].replace(/^"|"$/g,'');return out;};
// What each kind of source is in SPICE, and the names that KiCad gives to its numbers, in order. Those of older versions go after a bar.
const KINDS={SIN:['sin','dc','ampl','f','td','theta','phase'],PULSE:['pulse','y1','y2','td','tr','tf','tw','per','np'],EXP:['exp','y1','y2','td1','tau1','td2','tau2'],
 SFFM:['sffm','vo|dc','va|ampl','fc|f','mdi','fm|fs','phasec','phasem|phases'],AM:['am','vo|dc','vmo|ampl|va','vma','fm|mf','fc|f','td','phasem','phasec'],
 WHITENOISE:['trnoise','rms|na','dt|ts|nt'],RANDUNIFORM:['trrandom','=1','ts|dt','td','range|max|param1','offset|dc|min'],RANDGAUSSIAN:['trrandom','=2','ts|dt','td','stddev','mean|offset']};
Object.assign(KINDS,{FM:KINDS.SFFM,TRNOISE:KINDS.WHITENOISE,TRRANDOM:KINDS.RANDUNIFORM});
// KiCad hands the two frequencies of an FM to SPICE one in the place of the other: here each one is what its name says.
/** The part a source of the drawing stands for: {type, props}. `end` is how long the simulation lasts. */
function sourceOf(sim,params,value,kind,letter,end){
 const current=letter==='I',raw=kind==='SPICE'||!kind;let words=null,number=text=>spiceNumber(text,false,true);
 if(raw){const text=params.model??sim.model;number=text=>spiceNumber(text);words=String(text||'').replace(/([()])/g,' ').replace(/=/g,' = ').trim().split(/[\s,]+/).filter(Boolean);for(let i=1;i<words.length-1;i++)if(words[i]==='=')words.splice(i-1,3,{key:words[i-1].toLowerCase(),value:words[i+1]});}
 else{
  const type=(sim.type||'').toUpperCase(),said=type==='PWL'?['pwl',...String(params.pwl??'').trim().split(/[\s,]+/)]:KINDS[type];
  if(!type||type==='DC'){const said=params.dc??params.y,level=said===undefined?levelOf(value)??0:number(said);return {type:current?'current':'dc',props:{value:level??0},unread:level===null};}
  if(!said)return null;
  words=type==='PWL'?said:[said[0],...said.slice(1).map(names=>names[0]==='='?names.slice(1):names.split('|').map(n=>params[n]).find(v=>v!==undefined)??'0')];
  // What was not written, at the end, is chosen by SPICE.
  while(type!=='PWL'&&words.length>2&&words.at(-1)==='0')words.pop();
 }
 try{
  const {type,random,cut,once,formula,...props}=sourceParts(readSource(words,text=>{const v=number(text);if(v===null)throw Error(`no se entiende «${text}».`);return v;},end),current);
  if(!formula)return {type,props,cut};
  if(!current&&formula.length<=300)return {type:'bsource',props:{expression:formula,...props},formula:true};
  // A current has no source by formula: its signal is drawn, as far as the simulation goes.
  const points=drawnFormula(formula,end);return points&&{type:current?'isource':'pwl',props:{...props,value:0,...(current?{waveform:9,offset:0}:{}),points,repeat:0},cut:true};
 }catch{return null;}
}

// ---- Tables ------------------------------------------------------------------------
const POSITIVE=['VCC','VDD','V+','VS+','VCC+','+VS','VS','+V','V_S+','VDDA'],NEGATIVE=['GND','VSS','V-','VEE','VS-','VCC-','-VS','-V','V_S-','VSSA'];
const GATE={'00':'nand','02':'nor','04':'not','08':'and','32':'or','86':'xor','14':'schmitt','132':'schmittNand','34':'buffer',4011:'nand',4001:'nor',4069:'not',4049:'not',4081:'and',4071:'or',4070:'xor',4030:'xor',4077:'xnor',4050:'buffer',40106:'schmitt',4093:'schmittNand'};
const SUPPLIED={nand:'hc00',nor:'hc02',not:'hc04',and:'hc08',or:'hc32',xor:'hc86',xnor:'cd4077',buffer:'cd4050',schmitt:'hc14',schmittNand:'hc132'};
const IDEAL={nand:'nand',nor:'nor',not:'not',and:'and',or:'or',xor:'xor',xnor:'xnor',buffer:'buffer',schmitt:'not',schmittNand:'nand'};
// Standard 14 and 16-pin pinouts, in the order of each model's terminals.
const PADS={
 4017:['cd4017','14,13,15,16,8,3,2,4,7,10,1,5,6,9,11,12'],595:['hc595','14,11,12,10,13,16,8,15,1,2,3,4,5,6,7,9'],165:['hc165','11,12,13,14,3,4,5,6,10,2,15,1,16,8,9,7'],
 4051:['cd4051','13,14,15,12,1,5,2,4,3,11,10,9,6,16,8,7'],138:['hc138','1,2,3,6,8,15,14,13,12,11,10,9,7'],283:['hc283','5,3,14,12,6,2,15,11,7,8,4,1,13,10,9'],
 48:['seven','7,1,2,6,3,4,13,12,11,10,9,15,14'],4511:['seven','7,1,2,6,3,4,13,12,11,10,9,15,14'],
};
const FLIP={74:{type:'dff',units:['2,3,4,1,5,6','12,11,10,13,9,8'],supply:'14,7'},4013:{type:'dff',props:{asyncActiveHigh:1},units:['5,3,6,4,1,2','9,11,8,10,13,12'],supply:'14,7'}};
const SWITCH4066=[['1','13','2'],['4','5','3'],['8','6','9'],['11','12','10']];
// Named pins per terminal; "null" is a terminal the part does not bring out.
const NAMED=[
 {test:/^(NE|SE|LM|LMC|TLC|ICM|SA|NA|ICL|TS|CSS)?7?555/,type:'555',pins:[['GND','VSS','V-','1GND'],['TRIG','TR','TRI','TRIGGER','/TRIG'],['OUT','Q','OUTPUT'],['/RST','/RESET','RESET','R','/R','RST'],['VCC','V+','VDD'],['DISCH','DIS','DISCHARGE','DC'],['THRES','THR','THRESHOLD'],['CONT','CV','CTRL','CONTROL','VC']],pads:'1,2,3,4,8,7,6,5'},
 {test:/^(TL|LM|KA|TLV|ATL|AZ)431/,type:'tl431',pins:[['K','CATHODE'],['REF','R'],['A','ANODE']]},
 {test:/^LM3[45]\b|^LM35/,type:'lm35',pins:[['+VS','VS','V+','VCC'],['GND'],['VOUT','OUT']]},
 {test:/^ULN200[1-4]|^ULQ200[34]|^MC1413/,type:'uln2003',pins:[...[1,2,3,4,5,6,7].map(n=>['I'+n,'IN'+n,n+'B']),['GND','E'],...[1,2,3,4,5,6,7].map(n=>['O'+n,'OUT'+n,n+'C']),['COM']],pads:'1,2,3,4,5,6,7,8,16,15,14,13,12,11,10,9'},
 {test:/^(L293|SN754410)/,type:'l293d',pins:[['1A','IN1'],['2A','IN2'],['EN1,2','1,2EN','EN1'],['3A','IN3'],['4A','IN4'],['EN3,4','3,4EN','EN2'],['VCC1','VSS'],['VCC2','VS'],['GND'],['1Y','OUT1'],['2Y','OUT2'],['3Y','OUT3'],['4Y','OUT4']]},
 {test:/^L298/,type:'l293d',props:{saturationVoltage:1.8},pins:[['IN1'],['IN2'],['ENA'],['IN3'],['IN4'],['ENB'],['VSS'],['VS'],['GND'],['OUT1'],['OUT2'],['OUT3'],['OUT4']]},
 {test:/^(A110\d|A114\d|A120\d|A122\d|US1881|US5881|AH\d{3,4}|SM351|SM353|TLE49\d\d|DRV5023|SI72\d\d|OH3144|A3144)/,type:'hallswitch',pins:[['VCC','VDD','VS','V+'],['GND','VSS'],['VOUT','OUT','OUTPUT','Q']]},
 {test:/^(WS2812|SK6812|SK6805|WS2813|APA106|PL9823|WS2815)/,type:'ws2812',props:{ledCount:1},pins:[['VDD','VCC','5V','+5V'],['DIN','DI','IN'],['VSS','GND'],['DOUT','DO','OUT']]},
 {test:/^ARDUINO_?(UNO|NANO)(_R\d|_V\d.*|_EVERY)?$/,type:'arduino',mcu:true,tokens:true,pins:[['+5V','5V'],['3V3','+3V3','3.3V'],['GND'],['/RESET','RESET','/RST'],...['A0','A1','A2','A3','A4','A5','D0','D1','D2','D3','D4','D5','D6','D7','D8','D9','D10','D11','D12','D13'].map(n=>[n])]},
 {test:/^ESP32-(WROOM-32|WROVER|DEVKITC$|DEVKITC-32)/,type:'esp32',mcu:true,tokens:true,optional:true,pins:[['3V3','VDD','VDD33','+3V3'],['GND'],['EN','CHIP_PU'],['SENSOR_VP','IO36','VP'],['SENSOR_VN','IO39','VN'],...[34,35,32,33,25,26,27,23,22].map(n=>['IO'+n,'GPIO'+n]),['TXD0','TXD0/IO1','IO1','TX0'],['RXD0','RXD0/IO3','IO3','RX0'],...[21,19,18,5,17,16,4,2,0,12,13,14,15].map(n=>['IO'+n,'GPIO'+n]),['5V','VIN5V'],['GND']]},
];
const PNP=/^(BC(327|328|55[6-9]|560|636|638|640|80[78]|85[6-9]|869)|BCP5[123]|BCX(5[123]|69)|BD(13[68]|140|234|236|238|242|244|250)|2N(290[57]|3906|4403|5401|2955)|MJE?2955|MJ(15004|15025|11015)|TIP(2955|3[02468]|42)|MMBT(3906|2907|4403|5401)|S+8550|S8550|S9012|S9015|KSA|2SA|2SB|PMBT(3906|2907)|FZT(7|95)|MPSA(5|9))/;
const PMOS=/^(IRF(9|49|5210|52N|L9|R9|U9)|IRLML(64|52|22|9)|BS250|BSS84|BSP(171|250)|AO340[17]|AO44(03|07|35)|SI(2301|2305|2333|4435|7)|FQP(27P|47P|17P|3P)|FDN(30[2468]P|340P|360P)|DMP|NDP60|ZVP|TP0610|VP0|DMG(2301|2305|3415)|CSD25)/;
const SUFFIX={red:/\b(RED|ROJO)\b/,green:/\b(GREEN|GRN|VERDE)\b/,yellow:/\b(YELLOW|YEL|AMARILLO|AMBER|ORANGE)\b/,blue:/\b(BLUE|BLU|AZUL)\b/,white:/\b(WHITE|WHT|BLANCO)\b/},LEDS={red:'rojo',green:'verde',yellow:'amarillo',blue:'azul',white:'blanco'};
// A contact that rests closed, as a thermostat's: "NC 80 °C" and "KSD9700 80 °C N.C.".
export const CLOSED_AT_REST=/(?:^|[\s_(,;/-])(?:N\.?C\.?|normal(?:mente|ly)?[\s-]+(?:cerrad[oa]|closed))(?=$|[\s_),;/-])/i;
export const OPEN_AT_REST=/(?:^|[\s_(,;/-])(?:N\.?[OA]\.?(?=$|[\s_),;/-])|normal(?:mente|ly)?[\s-]+(?:abiert[oa]|open))/;
const EMPTY_SKETCH='void setup() {\n}\n\nvoid loop() {\n}\n';

function logicNumber(text){
 const s=String(text??'').toUpperCase();
 let m=/^(?:SN|CD|MC|MM|DM|TC|M|NC7S|U|74)?(?:[57]4)?(?:HCT|HC|LS|ALS|AS|ACT|AC|AHCT|AHC|LVC|LCX|LV|AUP|AUC|VHCT|VHC|ABT|LVT|F|S|L)?([1-3])G(U?\d{2,3})(?!\d)/.exec(s);
 if(m)return m[2].replace('U','');
 m=/^(?:SN|MC|MM|DM|TC|M|CD|N|PC)?[57]4(?:[A-Z]{1,4})?U?(\d{2,5})(?!\d)/.exec(s);
 if(m){const n=m[1].replace(/^0+(?=\d{3})/,'');return n;}
 m=/^(?:CD|HEF|HCF|TC|MC1|NTE|K561|UPD|LC)?(4\d{3,4})(?:U?[A-Z]{0,4}\d{0,2})$/.exec(s);
 return m?m[1]:null;
}
function outputVoltage(d){
 const text=[d.value,d.name],about=d.description,sane=v=>v>=.5&&v<=60?v:null;
 for(const s of text){const m=/^[A-Z]{0,4}?(?:UA|µA)?7([89])(?:[A-Z]{1,2})?(\d\d)/.exec(s.toUpperCase());if(m){const v=Number(m[2]);return v===33?3.3:v===25?2.5:sane(v);}}
 for(const s of text){const m=/(\d)V(\d)|[-_ ](\d+)\.(\d+)/.exec(s);if(m)return sane(Number(m[1]?m[1]+'.'+m[2]:m[3]+'.'+m[4]));}
 for(const pattern of [/fixed(?:\s+(?:output|vo|vout))?(?:\s+voltage)?,?\s+[-+]?(\d+(?:\.\d+)?)\s?V/i,/(\d+(?:\.\d+)?)\s?V\s+fixed/i,/vout\s+(\d+(?:\.\d+)?)\s?V/i,/(\d+(?:\.\d+)?)\s?V\s+output/i,/(?:^|,)\s*[-+]?(\d+(?:\.\d+)?)\s?V\s*(?:,|$)/i]){const m=pattern.exec(about);if(m)return sane(Number(m[1]));}
 const mentioned=new Set([...about.matchAll(/(\d+(?:\.\d+)?)\s?V\b/g)].map(m=>Number(m[1])));
 if(mentioned.size===1&&!/input/i.test(about))return sane([...mentioned][0]);
 for(const s of text){
  // "-33" is 3.3 V, but "-12" in the families that go so high, or in one that starts by saying it, is 12 V.
  let m=/[-_](\d{2})(?:0[0-9A-Z]*|2[A-Z]*|[A-Z]*)$/.exec(s);if(m){const v=Number(m[1]);return sane(v>=10&&!(/^(?:12|15|18|24)$/.test(m[1])&&(/^(?:LM2[59]\d\d|LM26\d\d|LM39\d\d|LP295\d|LT10[78]\d|MIC29|MIC457|L49\d\d|TL780)/i.test(s)||new RegExp(`^\\W*${v}(?:\\.0)?\\s?V\\b`).test(d.stated??about)))?v/10:v);}
  m=/[-_](\d)(?:V|\.0)?$/.exec(s);if(m)return sane(Number(m[1]));
 }
 return null;
}

// ---- Recognition -------------------------------------------------------------------
// `device` gathers every unit placed for one reference; `unit` is the symbol in hand.
export function recognize(device,unit,end=.02){
 const d=device,own=[...new Map(unit.pins.map(p=>[p.number,p])).values()],all=d.pins,name=d.name.toUpperCase(),value=d.value.replace(/(\d),(?=\d)/g,'$1.').toUpperCase(),lib=d.lib,about=d.description,said=`${name} ${value} ${about.toUpperCase()}`;
 const visible=own.filter(p=>!p.hidden||p.type!=='no_connect'),functional=visible.filter(p=>p.type!=='no_connect'&&!/^(NC|N\.C\.|DNC|MP|SHIELD|EP|PAD)$/.test(pinName(p.name)));
 const has=(number,list=all)=>list.some(p=>p.number===number);
 const named=(names,list,split)=>{for(const wanted of names){const p=list.find(q=>{const n=pinName(q.name);return n===wanted||split&&n.split('/').includes(wanted);});if(p)return p.number;}return undefined;};
 const pick=(groups,list=own,split=false)=>{const out=groups.map(names=>named(names,list,split));return out.includes(undefined)?null:out;};
 const supply=()=>{const hold=own.some(p=>POSITIVE.includes(pinName(p.name)))?own:all,plus=named(POSITIVE,hold),minus=named(NEGATIVE.filter(n=>n!==pinName(hold.find(p=>p.number===plus)?.name)),hold);return plus&&minus?[plus,minus]:null;};
 const match=(type,pins,props={},extra={})=>({type,pins,props,...extra});
 const part=(type,pins,props={},extra={})=>{const known=knownPart(type,d.value,d.name);const {part:_label,...fields}=known||{};return match(type,pins,{...fields,...props},{generic:!known,...extra});};
 const numbered=(...numbers)=>numbers.every(n=>has(n,own))?numbers:null;
 const pair=numbered('1','2')||(functional.length===2?functional.map(p=>p.number):null);
 const inert={inert:true};
 // Units of a dual part repeat the letters with their own digit: C2, B2, E2.
 const letter=p=>{const n=pinName(p.name);return d.units>1&&/^[A-Z]\d$/.test(n)?n[0]:n;},letters=names=>{const out=names.map(n=>functional.find(p=>letter(p)===n)?.number);return out.includes(undefined)?null:out;};

 // What KiCad itself says about the simulation of this symbol.
 if(d.excluded)return inert;
 const sim=d.sim;
 if(sim.device||sim.primitive){
  const order=wanted=>{const map=Object.fromEntries(String(sim.pins||'').split(/\s+/).map(x=>x.split('=')).filter(x=>x.length===2&&x[1]).map(([number,node])=>[node.toUpperCase(),number]));const out=wanted.map(names=>names.map(n=>map[n]).find(Boolean));return out.every(Boolean)&&out.every(n=>has(n))?out:null;};
  const poles=()=>{if(sim.sequence){const list=String(sim.sequence).trim().split(/[\s,]+/).map(i=>own[Number(i)-1]?.number);if(list.length===2&&list.every(Boolean))return list;}return order([['+','P'],['-','N']])||pair;};
  const kind=sim.device.toUpperCase(),primitive=(sim.primitive||'').toUpperCase(),params=assignments(sim.params),letter=(params.type||primitive).toUpperCase();
  const what=kind==='V'||kind==='I'?kind:(kind==='SPICE'||!kind)&&(letter==='V'||letter==='I')?letter:null,ends=what&&poles(),source=ends&&sourceOf(sim,params,d.value,kind,what,end);
  // The arrow of a current source runs from + to − inside, as in SPICE. One by formula measures against its own negative end.
  if(source)return match(source.type,source.formula?[ends[1],ends[1],...ends]:ends,source.props,{...(source.cut?{cut:end}:{}),...(source.unread?{unread:true}:{})});
  const number=(...names)=>{for(const n of names)if(params[n]!==undefined){const v=spiceNumber(params[n],false,true);if(v!==null)return v;}return undefined;};
  const set=(key,v)=>v===undefined?{}:{[key]:v};
  if(['R','L','C'].includes(kind)&&(!sim.type||sim.type==='=')){const type={R:'resistor',L:'inductor',C:'capacitor'}[kind],v=readValue(params[kind.toLowerCase()],type)??number(kind.toLowerCase());if(v>0&&poles())return match(type,poles(),{value:v});}
  if(['NPN','PNP'].includes(kind)){const pins=order([['C'],['B'],['E']]);if(pins)return part(kind.toLowerCase(),pins,set('value',number('bf')));}
  if(['NMOS','PMOS'].includes(kind)){const pins=order([['D'],['G'],['S']]),vto=number('vto');if(pins)return part(kind.toLowerCase(),pins,vto?{value:kind==='PMOS'?-Math.abs(vto):Math.abs(vto)}:{});}
  if(['NJFET','PJFET'].includes(kind)){const pins=order([['D'],['G'],['S']]),vto=number('vto');if(pins)return part(kind==='NJFET'?'jfet':'pjfet',pins,vto?{value:kind==='NJFET'?-Math.abs(vto):Math.abs(vto)}:{});}
  if(kind==='D'){const pins=order([['A'],['K']]),bv=number('bv');if(pins)return bv>0&&bv<100?match('zener',pins,{value:bv}):part(/SCHOTTKY/.test(said)?'schottky':/\bLED\b/.test(said)?'led':'diode',pins);}
 }
 if(lib==='Simulation_SPICE'){
  if(name==='VAM'||name==='IAM')return match('ammeter',pair);
  if(name==='VOLTMETER_DIFF')return pair&&match('voltmeter',pair);
  if(name==='VDC'||name==='IDC'){const v=levelOf(d.value);if(v!==null&&pair)return match(name==='VDC'?'dc':'current',pair,{value:v});}
  if(name==='ESOURCE'||name==='GSOURCE'){const pins=pick([['C+'],['C-'],['N+'],['N-']])||numbered('3','4','1','2'),gain=spiceNumber(params4(sim,d));if(pins)return match(name==='ESOURCE'?'vcvs':'vccs',pins,gain?{value:gain}:{},{generic:!gain});}
  if(name==='SWITCH'){const pins=pick([['C+'],['C-'],['N+'],['N-']])||numbered('3','4','1','2');if(pins)return match('vswitch',pins,{},{generic:true});}
 }

 // A source that only has its signal written, or its volts, is known by its reference.
 if(!sim.device&&!sim.primitive&&/^[VI]\d/.test(d.reference)&&pair&&functional.length===2){
  const text=d.value.trim(),letter=d.reference[0],source=/^(?:dc|ac|sine?|pulse|pwl|exp|sffm|am|trnoise|trrandom)\b/i.test(text)?sourceOf({model:text},{},'','',letter,end):/^[-+]?[\d.,]+\s*(?:meg|[tgkmunpfTGKMUNP])?\s*[VA]?(?:\s*dc)?$/i.test(text)?sourceOf({type:'DC'},{},text,letter,letter,end):null,ends=['1','2'].every(n=>has(n,own))?['1','2']:pair;
  if(source)return match(source.type,source.formula?[ends[1],ends[1],...ends]:ends,source.props,source.cut?{cut:end}:{});
 }

 // Vacuum tubes have terminals called A, K and G too.
 const more=tube=>recognizeMore({tube,d,unit,own,all,name,value,lib,about,said,functional,named,pick,supply,match,part,numbered,pair,letters,readValue,voltageIn,pinName,outputVoltage,closed:CLOSED_AT_REST.test(d.value),number:logicNumber(d.name)??logicNumber(d.value)});
 // Plate, cathode and grid under the name of a tube tell it from a thyristor in any library.
 if(lib==='Valve'||(TUBE.test(name)||TUBE.test(value))&&[/^(A|P)\d?$/,/^K(_G\d)?$/,/^G\d?$/].every(kind=>all.some(p=>kind.test(pinName(p.name)))))return more(true);

 // Nothing electrical to simulate: connectors, mechanics and marks.
 if(/^(Connector|Mechanical|MountingHole|TestPoint|Graphic|Fiducial|Symbol|Logo)/i.test(lib)||/^(CONN|TESTPOINT|MOUNTINGHOLE|FIDUCIAL|HEATSINK|HOUSING|LOGO|ANTENNA|SCREW_TERMINAL|NETTIE|NET-TIE)/.test(name)||/^(J|TP|MH|H|FID)\d/.test(d.reference)&&/^CONN|HEADER|TEST/.test(name))
  return /^NET-?TIE_2/.test(name)&&pair?match('switch',pair,{value:1}):inert;
 // On a switch «NC» says how it rests.
 if(/^(DNP|DNF|NC|NM|NP|DNI)$/.test(value)&&!(value==='NC'&&/^SW_/.test(name)))return inert;

 // A unit that only brings the supply of a package in.
 const isSupply=p=>[...POSITIVE,...NEGATIVE].includes(pinName(p.name))||/^power/.test(p.type);
 if(d.units>1&&own.length&&own.every(isSupply)&&all.length>own.length)return inert;

 // Passive parts, known by the name of their symbol.
 const basic=(type,kind,props={})=>{const v=readValue(d.value,kind);if(kind==='resistor'&&v===0)return match(type,pair,{...props,value:1e-3});return match(type,pair,{...props,...(v>0?{value:v}:{})},v>0?{}:{unread:true});};
 if(pair&&functional.length===2){
  if(/^(R|RES|RESISTOR|R_SMALL|R_US|R_SMALL_US|R_VARIABLE(_US)?|R_TRIM|HEATER|R_CURRENT_SENSE|R_HV)$/.test(name)||/^R_(SMALL|US)/.test(name))return basic('resistor','resistor');
  if(/^(C_POLARIZED|CP|CP1|CAPACITOR_POLARIZED|C_ELECTROLYTIC)/.test(name))return basic('electrolytic','capacitor');
  if(/^(C|CAP|CAPACITOR|C_SMALL|C_US|C_VARIABLE|C_TRIM.*)$/.test(name))return basic('capacitor','capacitor');
  if(/FERRITE(_?BEAD)|^FB|^L_FERRITE$/.test(name)&&!/^L/.test(name)){const m=/(\d+)\s*(?:R|Ω|OHM)?\s*(?:@|$|\s)/.exec(value);return match('ferrite',pair,m?{value:Number(m[1])}:{},m?{}:{unread:true});}
  if(/^(L|INDUCTOR|L_SMALL|L_CORE_.*|L_IRON.*|L_FERRITE.*|L_AIR|L_TRIM|L_PACK)$/.test(name))return basic('inductor','inductor');
  if(/^R_PHOTO|^LDR/.test(name))return basic('ldr','resistor');
  if(/^THERMISTOR(_NTC.*)?$/.test(name))return basic('thermistor','resistor');
  if(/^(R_)?VARISTOR|^R_VDR/.test(name)){const v=voltageIn(d.value);return match('varistor',pair,v>0?{value:v}:{},v>0?{}:{unread:true});}
  if(/^(FUSE|POLYFUSE)/.test(name)){const amps=figure(value,'A'),ratings=fuseRatings(d.value)??(amps?{maxCurrent:amps}:null);return match('fuse',pair,ratings?{ratings}:{},ratings?{}:{unread:true});}
  if(/^LAMP$|^LAMP_FLASH/.test(name)){const v=voltageIn(d.value),w=figure(value,'W');return match('bulb',pair,{...(v>0?{value:v}:{}),...(w>0?{nominalPower:w}:{})},v>0?{}:{unread:true});}
  if(/^BATTERY/.test(name)||/^BATTERY/.test(lib.toUpperCase())&&/CELL/.test(name)){const v=voltageIn(d.value);return match('battery',named(['+'],own)&&named(['-'],own)?pick([['+'],['-']]):pair,v>0?{value:v}:{},v>0?{}:{unread:true});}
  if(/^SOLAR_CELL/.test(name))return match('solarcell',pair,{},{generic:true});
  if(/^AMMETER/.test(name))return match('ammeter',pick([['+'],['-']])||pair);
  if(/^VOLTMETER/.test(name))return match('voltmeter',pick([['+'],['-']])||[pair[1],pair[0]]);
  if(/^OHMMETER/.test(name))return match('ohmmeter',pair);
  if(/^SPEAKER|^LOUDSPEAKER/.test(name)){const v=readValue(d.value,'resistor');return match('speaker',pair,v>0&&v<=1000?{value:v}:{});}
  if(/BUZZER|BEEPER/.test(name)){const v=voltageIn(d.value);return match('buzzer',pick([['+'],['-']])||pair,v>0?{value:v}:{},{generic:!(v>0)});}
  if(/^MOTOR_DC/.test(name)){const v=voltageIn(d.value);return match('motor',pick([['+'],['-']])||pair,v>0?{value:v}:{},{generic:true});}
  if(/^DIAC/.test(name))return match('diac',pair,{},{generic:true});
  if((/^D_TVS$/.test(name)||/\bTVS\b|SUPPRESSOR/.test(said))&&pick([['A1'],['A2']])){const m=/(?:SM[ABCDF]J?|P6KE|1\.5KE|5KP|SM[68]T)(\d+(?:\.\d+)?)(?:V(\d+))?/.exec(said),v=m?Number(m[1]+(m[2]?'.'+m[2]:'')):voltageIn(d.value);return match('tvs',pick([['A1'],['A2']]),v>0?{value:v}:{},{unread:!(v>0)});}
  if(/^SW_(PUSH|MEC|TACT)|^SW_PUSH/.test(name)&&!/DUAL|DPDT|LED|SPDT|OPEN/.test(name))return match('button',pair,{value:/_NC$|^SW_PUSH_NC/.test(name)||CLOSED_AT_REST.test(d.value)?1:0});
  if(/^R_PACK\d+_SPLIT/.test(name))return basic('resistor','resistor');
  if(/^SW_(SPST|DPST_X2|DIP_X01|REED|KEY|TOGGLE|SLIDE_SPST)/.test(name)&&!/TEMPERATURE/.test(name))return match('switch',pair,{value:/_NC\b|OPENER/.test(name)||CLOSED_AT_REST.test(d.value)?1:0});
  if(/^(SOLDER)?JUMPER_2|^JUMPER(_NC|_NO)?(_SMALL)?$/.test(name)){const closed=/BRIDGED|CLOSED|_NC/.test(name);return closed?match('switch',pair,{value:1}):match('switch',pair,{value:0});}
 }
 if(/^CRYSTAL|^RESONATOR/.test(name)){
  const active=/GND23/.test(name)?numbered('1','4'):/GND24|GND2/.test(name)&&has('3',own)?numbered('1','3'):/GND3/.test(name)?numbered('1','2'):/^RESONATOR/.test(name)?numbered('1','3')||numbered('1','2'):pair;
  const m=/(?:^|\s)(\d+(?:\.\d+)?)\s*(K|M)?(?:HZ)?/.exec(value),f=m?Number(m[1])*(m[2]==='M'?1e6:m[2]==='K'?1e3:m[1].includes('.')||/M/.test(value)?1e6:1):null;
  if(active)return match('crystal',active,f>=1e3?{value:f}:{},f>=1e3?{}:{unread:true});
 }
 if(/^(R_POTENTIOMETER|POT|RPOT|R_TRIM_POT|POTENTIOMETER)/.test(name)&&numbered('1','3','2')&&functional.length===3){const v=readValue(d.value,'resistor');return match('pot',['1','3','2'],v>0?{value:v}:{},v>0?{}:{unread:true});}
 // A trimmer from a private library: KiCad's own letters for it, three legs with no other name than their number, and its ohms.
 if(/^RV\d/.test(d.reference)&&numbered('1','3','2')&&functional.length===3&&functional.every(p=>['',p.number].includes(pinName(p.name)))){const v=readValue(d.value,'resistor');if(v>0)return match('pot',['1','3','2'],{value:v});}
 if(/^L_COUPLED(?!.*_\d{4}$)/.test(name)&&numbered('1','2','3','4')&&functional.length===4){const v=readValue(d.value,'inductor');return match('transformer',['1','2','3','4'],{value:1,...(v>0?{primaryInductance:v}:{})},v>0?{}:{unread:true});}
 if(/^(D_BRIDGE|DF\d|KBU|KBL|KBP|GBU|GBJ|W0\d|MB\dS|RB15|B\d+[CSRF])/.test(name)||lib==='Diode_Bridge'){
  const plus=named(['+'],own),minus=named(['-'],own),ac=own.filter(p=>![plus,minus].includes(p.number)&&p.type!=='no_connect');
  if(plus&&minus&&ac.length===2)return match('bridge',[ac[0].number,plus,ac[1].number,minus]);
 }
 if(/^MOTOR_SERVO/.test(name)){const pins=pick([['+','V+','VCC'],['-','GND'],['PWM','S','SIG']]);if(pins)return match('servo',pins);}

 // Switches and relays.
 if(/^SW_(SPDT|DPDT_X2|SLIDE_SPDT|PUSH_SPDT)/.test(name)&&functional.length===3){const pins=pick([['B','C','COM'],['A','1'],['C','2']]);const list=named(['B'],own)?pick([['B'],['A'],['C']]):pins||numbered('2','1','3');if(list)return match('limitswitch',list,{value:0});}
 if(/^SW_DIP_X0([123])$/.test(name)){const n=Number(name.at(-1)),total=2*n,numbers=[1,2,3].flatMap(i=>i<=n?[String(i),String(total+1-i)]:[null,null]);if(numbers.every(q=>q===null||has(q,own)))return match('dip',numbers,{value:0});}
 if(/^(SOLDER)?JUMPER_3/.test(name)){
  const [a,c,b]=pick([['A'],['C'],['B']])||numbered('1','2','3')||[];
  if(a)return match('limitswitch',[c,a,b],{value:/BRIDGED23/.test(name)?1:0});
 }
 if(!/LATCHING|BISTABLE/.test(said)&&(lib==='Relay'||/^RELAY/.test(name)||/^(G5|G2R|SRD|SANYOU|JQC|HF)/.test(name))){
  const contacts=!has('21',own)&&numbered('A1','A2','11','12','14')||(/^RELAY_SPST-?NO|SPST/.test(name)&&numbered('A1','A2','13','14')?['A1','A2','13',null,'14']:null)||(/SANYOU_SRD|SRD|^G5LE|^G5L-1$/.test(name)&&/FORM_C|G5LE/.test(name)?numbered('2','5','1','4','3'):null);
  if(contacts){
   const m=/(\d+)\s*V/.exec(value)||/DC\s?(\d+)/.exec(value)||/-0?(05|06|09|12|24|48)(?:-|$)/.exec(value)||/(\d+)V/.exec(name),coil=m?Number(m[1]):null;
   return match('relay',contacts,coil?{value:coil}:{},{generic:!coil});
  }
 }

 // Two diodes in one body also call their pins K and A.
 if(/^(Device|Diode|LED)$/.test(lib)&&/DUAL|DOUBLE|QUAD|TRIPLE|COMMON (ANODE|CATHODE)|^BA[VWST]\d/.test(said)){const found=more();if(found)return found;}

 // Diodes: two working pins called K and A.
 const ka=pick([['A','ANODE'],['K','C','CATHODE']],functional);
 if(ka&&!/^Sensor_(?!Optical)/.test(lib)&&new Set(functional.map(p=>pinName(p.name))).size===2&&!/OPTO|THYRISTOR|SCR|431/.test(said)){
  const volts=voltageIn(d.value)??voltageIn(d.name);
  if(/PHOTODIODE|^D_PHOTO|^BPW|^SFH2/.test(said))return match('photodiode',ka,{},{generic:true});
  if(/^LED|\bLED\b/.test(name)||lib.startsWith('LED')||/\bLED\b/.test(about)){const colour=Object.keys(SUFFIX).find(k=>SUFFIX[k].test(`${value} ${name.replace(/_/g,' ')}`)),known=colour&&partsFor('led').find(p=>p.part.includes(LEDS[colour]));const {part:_p,title:_t,...fields}=known||{};return match('led',ka,fields);}
  if(lib==='Reference_Voltage'||/^LM(4040|4041|385|336)/.test(name)){const v=/(\d+\.\d+)\s?V/.exec(about)||/-(\d\.\d)/.exec(name)||/-(\d\.\d)/.exec(value);return v?match('zener',ka,{value:Number(v[1])}):null;}
  if(/ZENER|\b(BZ[XVT]|1N47|1N52|MMSZ|MM3Z|MMBZ|DZ2)/.test(said)){const known=knownPart('zener',d.value,d.name);return match('zener',ka,volts>0?{value:volts}:known?{value:known.value}:{},{unread:!(volts>0||known)});}
  if(/\bTVS\b|SMAJ|SMBJ|P6KE|1\.5KE/.test(said)){const m=/(?:SM[ABC]J|P6KE|1\.5KE)(\d+(?:\.\d+)?)/.exec(said),v=m?Number(m[1])*(/SM[ABC]J/.test(m[0])?1.2:1):volts;return match('zener',ka,v>0?{value:v}:{},{unread:!(v>0)});}
  if(/SCHOTTKY|^(BAT\d|1N58|SS\d|MBR|SB\d|STPS|PMEG|RB\d)/.test(said)||/^(BAT\d|1N58|SS\d|MBR|SB\d|STPS|PMEG)/.test(value))return part('schottky',ka,{},{generic:false});
  return part('diode',ka,{},{generic:false});
 }

 // Transistors and thyristors, by the letters of their terminals.
 const digital=/DIGITAL|PRE-?BIAS|BUILT-?IN (BIAS )?RESIST|BIAS RESIST|\bBRT\b|_BRT/.test(said)||/^(DT[ACD]\d|PDT[ABCD]|MUN\d|RN\d{4})/.test(name);
 const cbe=letters(['C','B','E']),unique=n=>new Set(functional.map(letter)).size===n;
 if(cbe&&unique(3)&&!digital){
  const pnp=d.units>1&&/NPN.{0,4}PNP/.test(said)?unit.unit===2:/\bPNP\b|_PNP/.test(name+' '+about.toUpperCase())||!/NPN/.test(name+' '+about.toUpperCase())&&(PNP.test(value)||PNP.test(name));
  if(/DARLINGTON|^(TIP1[0-4]\d|BDX[35]|BD67|MPSA1[34]|MJ1101)/.test(said))return pnp?match('pnp',cbe,{value:1000},{generic:true}):match('darlington',cbe,{},{generic:!/TIP12/.test(said)});
  return part(pnp?'pnp':'npn',cbe);
 }
 if(/PHOTO_?NPN|PHOTOTRANSISTOR/.test(said)&&!/OPTO/.test(said)){const pins=pick([['C'],['E']],functional);if(pins)return match('phototransistor',pins,{},{generic:true});}
 const gce=letters(['C','G','E']);
 if(gce&&unique(3)&&!digital)return match('igbt',gce,{},{generic:true});
 const dgs=letters(['D','G','S']);
 if(dgs&&!/DEPLETION|_DEP|DUAL GATE/.test(said)&&functional.every(p=>['D','G','S','B','SS'].includes(letter(p)))){
  const pChannel=d.units>1&&/N-?CH.{0,14}P-?CH|NMOS_PMOS/.test(said)?unit.unit===2:/P-?CH(ANNEL)?\b|(^|[_\s])PMOS|PJFET|_PJF/.test(name+' '+about.toUpperCase())||!/N-?CH(ANNEL)?\b|NMOS|NJFET|_NJF/.test(name+' '+about.toUpperCase())&&(PMOS.test(value)||PMOS.test(name));
  if(/JFET|_NJF|_PJF/.test(said))return match(pChannel?'pjfet':'jfet',dgs,{},{generic:true});
  return part(pChannel?'pmos':'nmos',dgs);
 }
 const akg=pick([['A'],['K'],['G']],functional);
 if(akg&&unique(3)&&!/GTO|PUT|UNIJUNCTION/.test(said))return match('scr',akg,{},{generic:true});
 const mt=pick([['A2','MT2','T2'],['A1','MT1','T1'],['G']],functional);
 if(mt&&unique(3)&&!/OPTO/.test(said))return match('triac',mt,{},{generic:true});

 // Optocouplers. Those with transistor output only.
 if(/^(Isolator|Opto)/.test(lib)||/^(4N[23]\d|PC817|PC8\d7|LTV-?8\d7|CNY17|EL817|TLP(281|521|621|785)|SFH61|MCT2|IL\d)/.test(name)){
  if(/DC OPTOCOUPLER|TRANSISTOR|PHOTOTRANSISTOR|VCE/.test(about.toUpperCase())&&!/TRIAC|LOGIC|GATE|DARLINGTON|DIGITAL|MOSFET/.test(about.toUpperCase())||/^(4N[23]\d|PC8[1-4]7|LTV-?8[1-4]7|CNY17|EL817|TLP(281|521|621|785))/.test(name)){
   const ids=own.map(p=>p.number),four=ids.length===4?ids.map(Number).sort((a,b)=>a-b):null,m=/CTR\s*(\d+)/.exec(about.toUpperCase());
   const byName=pick([['A'],['K','C1'],['C'],['E']]),pins=byName||(four?[four[0],four[1],four[3],four[2]].map(String):all.length<=6?numbered('1','2','5','4'):null);
   if(pins)return match('optocoupler',pins,m?{value:Number(m[1])}:{});
  }
 }

 // Regulators.
 if(/^(Regulator_Linear|Reference_Voltage)/.test(lib)||!/^Regulator|^Converter/.test(lib)&&(/^(LM|L|UA|MC|KA)?(78|79)[LM]?\d\d/.test(name)||/^(LM|AMS|LD|AP|NCP|LT)?(1117|317|337)/.test(name))){
  const pins=pick([['IN','VI','VIN','INPUT','VIN+','VDD','VCC','V+'],['OUT','VO','VOUT','OUTPUT','VOUT+','VREF'],['ADJ','GND','ADJUST','GND/ADJ','VSS','COM','ADJ/GND']],functional);
  if(pins&&!/^SWITCH/.test(about.toUpperCase())){
   const adjustable=/ADJ/.test(pinName(own.find(p=>p.number===pins[2]).name))&&!/FIXED/i.test(about)&&!/-\d(\.\d+)?V?$/.test(value),negative=/NEGATIVE/i.test(about)||/^[A-Z]*79|LM[123]37|LM2990|LT1964/.test(name),enabled=named(['EN','ON/OFF','/SHDN','SHDN','CE','ON','EN/UV'],own)!==undefined,low=/LOW.?DROP|LDO/i.test(about)||/1117|29\d\d/.test(name),extra=enabled?{note:'habilitado siempre'}:{};
   if(adjustable)return negative?match('regulatorneg',pins,{value:1.25,quiescentCurrent:6.5e-5},extra):match('lm317',pins,{dropout:low?1.1:2},extra);
   const v=outputVoltage(d);
   if(v>0)return match(negative?'regulatorneg':'regulator',pins,{value:v,dropout:low?.5:2,...(low?{quiescentCurrent:.001}:{})},extra);
  }
 }

 // Packages known by name.
 for(const text of new Set([name,value])){
  const row=NAMED.find(r=>r.test.test(text));
  if(!row)continue;
  let pins;
  if(row.optional){pins=row.pins.map(names=>named(names,own,row.tokens)??null);if(pins.filter(p=>p===null).length>4)pins=null;}
  else pins=pick(row.pins,own,row.tokens);
  if(!pins&&row.pads&&all.length===row.pads.split(',').length)pins=numbered(...row.pads.split(','));
  if(pins)return match(row.type,pins,{...(row.props||{}),...(row.mcu?{firmware:EMPTY_SKETCH}:{})},row.mcu?{program:true}:{});
 }

 // Operational amplifiers and comparators.
 const plus=named(['+','IN+','+IN'],own),minus=named(['-','IN-','-IN'],own),output=own.find(p=>p.type==='output'||p.type==='open_collector'||/^(OUT|VOUT)$/.test(pinName(p.name)));
 const comparator=lib==='Comparator'||/^(LM|LP|TLC|LMV|TS|SA)(393|339|2903|2901|311|211|111|331|391|139|193)/.test(name);
 if(plus&&minus&&output&&(comparator||/^(Amplifier_Operational|Simulation_SPICE)/.test(lib)||/OP.?AMP/i.test(name)||/^(LM|TL|TLV|MCP|OPA|NE|AD|LT|RC|UA)\d+/.test(name)&&/OP.?AMP|OPERATIONAL/.test(said))&&!/DIFFERENTIAL OUTPUT|FULLY.DIFFERENTIAL|TRANSCONDUCTANCE|CURRENT FEEDBACK/.test(said)){
  const rails=supply(),pins=[plus,minus];
  if(comparator&&own.filter(p=>p.type==='output').length>1)return null;
  if(comparator&&(output.type==='open_collector'||/OPEN.?(COLL|DRAIN)/.test(said)||/^(LM|LP|LMV|SA|TS|TL|TLV)?(393|339|2903|2901|311|211|111|331|391|139|193|239|1011)/.test(name))){
   const ground=named(['GND'],own)??named(['GND','V-','VSS','VEE'],own)??rails?.[1];
   return ground?match('lm393',[...pins,ground,output.number]):match('comparator',[...pins,output.number],{},{ideal:true});
  }
  if(!rails)return comparator?match('comparator',[...pins,output.number],{},{ideal:true}):part('opamp',[...pins,output.number],{},{ideal:true});
  if(comparator)return match('opampsupply',[...pins,...rails,output.number],{value:1e5,gbw:1e8,slewRate:1e8,highHeadroom:.05,lowHeadroom:.05});
  const railToRail=/RAIL.TO.RAIL/.test(said);
  return part('opampsupply',[...pins,...rails,output.number],railToRail&&!knownPart('opampsupply',d.value,d.name)?{highHeadroom:.05,lowHeadroom:.05}:{});
 }

 // Digital families 74xx and 4000.
 const number=logicNumber(d.name)??logicNumber(d.value);
 if(number){
  const cmos=/^4\d{3}/.test(number)&&number!=='4511'||number==='4511',family=cmos?{outputResistance:400,ratings:{maxVoltage:18}}:{};
  const fn=GATE[number];
  if(fn){
   const inputs=own.filter(p=>p.type==='input'),outputs=own.filter(p=>p.type==='output'),rails=supply(),wanted=['not','buffer','schmitt'].includes(fn)?1:2;
   if(inputs.length===wanted&&outputs.length===1){
    const list=inputs.map(p=>p.number);
    return rails?match(SUPPLIED[fn],[...list,...rails,outputs[0].number],family):match(IDEAL[fn],[...list,outputs[0].number],{value:5},{ideal:true});
   }
  }
  const flip=FLIP[number];
  if(flip){const row=flip.units.find(list=>list.split(',').every(n=>has(n,own))),pins=row&&[...row.split(','),...flip.supply.split(',')];if(pins&&pins.every(n=>has(n)))return match(flip.type,pins,flip.props||{});}
  if(number==='4066'||number==='4016'){const row=SWITCH4066.find(list=>list.every(n=>has(n,own)));if(row&&has('14')&&has('7'))return match('cd4066',[row[0],row[1],'14','7',row[2]],number==='4016'?{onResistance:400}:{});}
  const pads=PADS[number];
  if(pads&&all.length===16){const list=pads[1].split(',');if(list.every(n=>has(n)))return match(pads[0],list,cmos&&['cd4017'].includes(pads[0])?{}:{});}
 }
 const further=more();
 if(further)return further;
 // A symbol from a private library: its reference and a readable value say what it is.
 if(pair&&functional.length===2){
  const kind={R:'resistor',C:'capacitor',L:'inductor'}[/^([RCL])\d/.exec(d.reference)?.[1]],v=kind&&readValue(d.value,kind);
  if(v>0){const plus=named(['+'],functional),other=functional.find(p=>p.number!==plus);return kind==='capacitor'&&plus?match('electrolytic',[plus,other.number],{value:v}):match(kind,pair,{value:v});}
 }
 return null;
}
const params4=(sim,d)=>assignments(sim.params).gain??d.value;
