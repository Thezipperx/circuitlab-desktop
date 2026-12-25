// Time-domain stimulus shapes of the function generator and the PWL source.
import {parseValue} from './values.mjs';
export const waveSourceTypes=new Set(['funcgen','pwl']);
export const waveformNames=['Senoidal','Cuadrada','Triangular','Diente de sierra','Barrido (chirp)','Modulación AM','Ruido blanco','Modulación FM','Ruido gaussiano','PWL (tramos)'];

// Deterministic white noise: the same time always gives the same value, which
// keeps Newton iterations and resumed captures reproducible.
export function noiseAt(index){let h=Math.imul(index|0,0x9E3779B1);h^=h>>>16;h=Math.imul(h,0x85EBCA6B);h^=h>>>13;h=Math.imul(h,0xC2B2AE35);h^=h>>>16;return (h>>>0)/2147483648-1;}

// `value` is the peak amplitude around `offset`. Phase is in degrees.
export function sourceWaveform(c,time,dc=false){
 if(c.type==='pwl')return pwlValue(c,time,dc);
 const offset=c.offset||0;
 if(dc)return c.waveform===9?offset+pwlValue(c,0,true):offset;
 const amplitude=c.value,frequency=c.frequency||100,shape=c.waveform??0;
 const cycles=time*frequency+(c.phase||0)/360,position=cycles-Math.floor(cycles);
 switch(shape){
  case 1:return offset+(position<(c.duty??.5)?amplitude:-amplitude);
  case 2:return offset+amplitude*(position<.25?4*position:position<.75?2-4*position:4*position-4);
  case 3:return offset+amplitude*(position<.5?2*position:2*position-2);
  case 4:{const span=c.sweepTime||.01,local=time%span,rate=((c.sweepFrequency||10*frequency)-frequency)/span;return offset+amplitude*Math.sin(2*Math.PI*(frequency*local+rate*local*local/2));}
  case 5:return offset+amplitude*(1+(c.modulationDepth??.5)*Math.sin(2*Math.PI*(c.modulationFrequency||frequency/10)*time))*Math.sin(2*Math.PI*cycles);
  case 6:return offset+amplitude*noiseAt(Math.floor(time*frequency*2));
  case 7:return offset+amplitude*Math.sin(2*Math.PI*cycles+(c.modulationDepth??.5)*Math.sin(2*Math.PI*(c.modulationFrequency||frequency/10)*time));
  // The value is the standard deviation: a sum of twelve uniform draws is close to normal.
  case 8:{const slot=Math.floor(time*frequency*2);let sum=0;for(let k=0;k<12;k++)sum+=noiseAt(slot*12+k);return offset+amplitude*sum/2;}
  case 9:return offset+pwlValue(c,time,false);
  default:return offset+amplitude*Math.sin(2*Math.PI*cycles);
 }
}

const parsed=new Map();
// "0 0, 1m 5, 2m 5": time and value pairs, with engineering suffixes.
export function parsePwl(text){
 if(parsed.has(text))return parsed.get(text);
 const points=String(text).split(/[;\n]|,\s+/).map(s=>s.trim()).filter(Boolean).map(pair=>{
  const parts=pair.split(/\s+/);
  if(parts.length!==2)throw Error('Cada punto PWL lleva tiempo y valor: «1m 5».');
  return [parseValue(parts[0]),parseValue(parts[1])];
 });
 if(points.length<2)throw Error('Una fuente PWL necesita al menos dos puntos.');
 for(let i=1;i<points.length;i++)if(!(points[i][0]>points[i-1][0]))throw Error('Los tiempos PWL deben ser crecientes.');
 if(points[0][0]<0)throw Error('El primer tiempo PWL no puede ser negativo.');
 if(parsed.size>64)parsed.clear();
 parsed.set(text,points);
 return points;
}
function pwlValue(c,time,dc){
 const points=parsePwl(c.points);
 if(dc)return points[0][1];
 const end=points.at(-1)[0],t=c.repeat&&time>end?time%end:time;
 if(t<=points[0][0])return points[0][1];
 if(t>=end)return points.at(-1)[1];
 let lo=0,hi=points.length-1;
 while(hi-lo>1){const mid=(lo+hi)>>1;if(points[mid][0]<=t)lo=mid;else hi=mid;}
 const [t0,v0]=points[lo],[t1,v1]=points[hi];
 return v0+(v1-v0)*(t-t0)/(t1-t0);
}
export function pwlBreakpoints(c){return parsePwl(c.points).map(p=>p[0]);}

function pulseHigh(time,frequency,duty){const cycles=time*frequency,tolerance=4*Number.EPSILON*Math.abs(cycles),whole=Math.round(cycles);if(Math.abs(cycles-whole)<=tolerance)return duty>0;let phase=cycles-Math.floor(cycles);if(Math.abs(phase-duty)<=tolerance)phase=duty;return phase<duty;}
/** The voltage of any ideal source at an instant, or at rest. */
export function sourceLevel(c,t,dc){if(c.type==='ammeter')return 0;if(waveSourceTypes.has(c.type))return sourceWaveform(c,t,dc);if(c.type==='ac')return (c.offset||0)+(dc?0:c.value*Math.sin(2*Math.PI*(c.frequency||100)*t+(c.phase||0)*Math.PI/180));if(['pulse','clock'].includes(c.type))return dc?0:(pulseHigh(t,c.frequency||100,c.duty??.5)?c.value:0);return c.value;}
