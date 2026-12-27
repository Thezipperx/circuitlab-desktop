// The limits that a schematic states: the voltage of a capacitor, the power of a resistor, and what the sheet of a
// named transistor or diode gives. Without them an imported board is judged with the ones of a small part.
import {realParts} from '../part-data.mjs';
const figure=(text,unit)=>{const m=new RegExp(`(?:^|[^\\dA-Z.,])(\\d+(?:[.,]\\d+)?)(?:/(\\d+))?\\s*(K)?${unit}(?![A-Z\\d])`,'i').exec(text);return m?Number(m[1].replace(',','.'))/(Number(m[2])||1)*(m[3]?1000:1):null;};
const RESISTORS=new Set(['resistor','potentiometer','resnet']),CAPACITORS=new Set(['capacitor','electrolytic']),TRANSISTORS=new Set(['npn','pnp','nmos','pmos','diode','schottky']);
/** The ratings to add to a recognized part, or null when the schematic says nothing about them. */
export function statedRatings(type,value,part){
 const text=String(value??''),out={};
 if(CAPACITORS.has(type)){const v=figure(text,'V');if(v>0)out.maxVoltage=v;}
 else if(RESISTORS.has(type)){const w=figure(text,'W');if(w>0)out.maxPower=w;}
 else if(TRANSISTORS.has(type)){
  const said=text.toUpperCase().replace(/\s/g,''),data=(realParts[type]||[]).filter(p=>[said,part?.toUpperCase()].some(n=>n&&(n===p.part||n.startsWith(p.part)))).sort((a,b)=>b.part.length-a.part.length)[0];
  if(data)Object.assign(out,data.io?{maxReverse:data.vr,maxCurrent:data.io*1.6,maxPower:Math.max(.5,data.io*data.vf*1.6)}:{maxVoltage:data.vce??data.vds,maxCurrent:data.ic??data.id,maxPower:data.p});
 }
 return Object.keys(out).length?out:null;
}
