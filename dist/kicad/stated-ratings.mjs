// The limits that a schematic states: the voltage of a capacitor, the power of a resistor, and what the sheet of a
// named transistor or diode gives. Without them an imported board is judged with the ones of a small part.
import {realParts} from '../part-data.mjs';
const decimal=text=>Number(text.replace(',','.')),START='(?:^|[^\\dA-Z.,])',END='(?![A-Z\\d])',FIGURE='(\\d+(?:[.,]\\d+)?)';
// "1/4W", "125mW" and "2 W"; and "50V", "50VDC", "2kV" and "6V3". Of an alternating voltage the peak counts.
const WATTS=new RegExp(`${START}${FIGURE}(?:/(\\d+))?\\s*([KM])?W${END}`,'i'),VOLTS=new RegExp(`${START}${FIGURE}\\s*(K)?V(DC|CC|AC|CA)?${END}`,'i'),BETWEEN=new RegExp(`${START}(\\d+)V(\\d+)${END}`,'i');
// Between its figures the V only counts with the voltages that capacitors are made for: "4V7" is that of a zener.
const RATED=new Set([2.5,2.7,3.6,3.8,5.4,5.5,6.3,7.5,12.5]);
const wattsOf=text=>{const m=WATTS.exec(text);return m?decimal(m[1])/(Number(m[2])||1)*({K:1e3,M:1e-3}[m[3]?.toUpperCase()]??1):null;};
const voltsOf=text=>{const m=VOLTS.exec(text);if(m)return decimal(m[1])*(m[2]?1000:1)*(/^[AC]*A[C]?$/i.test(m[3]||'')?Math.SQRT2:1);const b=BETWEEN.exec(text),between=b?Number(b[1]+'.'+b[2]):null;return RATED.has(between)?between:null;};
// A slow fuse, «250 mA T», lets the inrush of a transformer through: it opens in some seconds at twice its current and in some
// hundredths at ten times.
const SLOW=/\d\s*M?A\s*,?\s*T{1,2}\b|\bT{1,2}\s*\d+(?:[.,]\d+)?\s*M?A|SLOW|\bLENTO|RETARDO|TIME.?LAG/;
/** The ratings that the text of a fuse states, or null. Its letter may touch the current: "T250mA", "250mAT". */
export function fuseRatings(value,about=value){
 const m=/(?:^|[^\w.,]|\b(?:FF?|TT?|M))(\d+(?:[.,]\d+)?|\d+\/\d+)\s*(M)?A\s*(?:FF?|TT?|M)?(?![A-Z])/.exec(String(value??'').toUpperCase());if(!m)return null;
 const [whole,part=1]=m[1].split('/'),amps=decimal(whole)/Number(part)*(m[2]?1e-3:1);return amps>0?{maxCurrent:Number(amps.toPrecision(12)),...(SLOW.test(String(about).toUpperCase())?{thermalTime:5}:{})}:null;
}
const RESISTORS=new Set(['resistor','pot','resnet']),CAPACITORS=new Set(['capacitor','electrolytic']),TRANSISTORS=new Set(['npn','pnp','nmos','pmos','diode','schottky']);
/** The ratings to add to a recognized part, or null when the schematic says nothing about them. */
export function statedRatings(type,value,part){
 const text=String(value??''),out={};
 if(CAPACITORS.has(type)){const v=voltsOf(text);if(v>0)out.maxVoltage=v;}
 else if(RESISTORS.has(type)){const w=wattsOf(text);if(w>0)out.maxPower=w;}
 else if(TRANSISTORS.has(type)){
  const said=text.toUpperCase().replace(/\s/g,''),data=(realParts[type]||[]).filter(p=>[said,part?.toUpperCase()].some(n=>n&&(n===p.part||n.startsWith(p.part)))).sort((a,b)=>b.part.length-a.part.length)[0];
  if(data)Object.assign(out,data.io?{maxReverse:data.vr,maxCurrent:data.io*1.6,maxPower:Math.max(.5,data.io*data.vf*1.6)}:{maxVoltage:data.vce??data.vds,maxCurrent:data.ic??data.id,maxPower:data.p});
 }
 return Object.keys(out).length?out:null;
}
