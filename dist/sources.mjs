// Time-domain stimulus shapes of the function generator and the PWL source.
import {parseValue} from './values.mjs';
export const waveSourceTypes=new Set(['funcgen','pwl']);
/** The sources that can have a value at rest of their own, apart from their signal, as DC in SPICE. */
export const restingTypes=new Set(['ac','pulse','clock','funcgen','isource','pwl','bsource']);

// Every cycle starts in the same way: an instant that is the start of one, but for the rounding of the time, is that.
const SLACK=4*Number.EPSILON,atWhole=x=>Math.abs(x-Math.round(x))<=SLACK*Math.abs(x);
const stepOf=x=>atWhole(x)?Math.round(x):Math.floor(x),within=(time,period)=>atWhole(time/period)?0:time%period;

// Deterministic white noise: the same time always gives the same value, which
// keeps Newton iterations and resumed captures reproducible.
export function noiseAt(index){let h=Math.imul(index|0,0x9E3779B1);h^=h>>>16;h=Math.imul(h,0x85EBCA6B);h^=h>>>13;h=Math.imul(h,0xC2B2AE35);h^=h>>>16;return (h>>>0)/2147483648-1;}

// `value` is the peak amplitude around `offset`. Phase is in degrees.
export function sourceWaveform(c,time,dc=false){
 if(dc&&c.dcValue!==undefined)return c.dcValue;
 if(!dc&&c.delay>0){if(time<c.delay)return startLevel(c);time-=c.delay;}
 if(c.type==='pwl')return pwlValue(c,time,dc);
 const offset=c.offset||0;
 if(dc)return c.waveform===9?offset+pwlValue(c,0,true):offset;
 const amplitude=c.value,frequency=c.frequency||100,shape=c.waveform??0;
 const cycles=time*frequency+(c.phase||0)/360,position=cycles-Math.floor(cycles);
 switch(shape){
  case 1:return offset+(highAt(cycles,c.duty??.5)?amplitude:-amplitude);
  case 2:return offset+amplitude*(position<.25?4*position:position<.75?2-4*position:4*position-4);
  case 3:return offset+amplitude*(atWhole(cycles+.5)?-1:position<.5?2*position:2*position-2);
  case 4:{const span=c.sweepTime||.01,local=within(time,span),rate=((c.sweepFrequency||10*frequency)-frequency)/span;return offset+amplitude*Math.sin(2*Math.PI*(frequency*local+rate*local*local/2));}
  case 5:return offset+amplitude*(1+(c.modulationDepth??.5)*Math.sin(2*Math.PI*(c.modulationFrequency||frequency/10)*time))*Math.sin(2*Math.PI*cycles);
  case 6:return offset+amplitude*noiseAt(stepOf(time*frequency*2));
  case 7:return offset+amplitude*Math.sin(2*Math.PI*cycles+(c.modulationDepth??.5)*Math.sin(2*Math.PI*(c.modulationFrequency||frequency/10)*time));
  // The value is the standard deviation: a sum of twelve uniform draws is close to normal.
  case 8:{const slot=stepOf(time*frequency*2);let sum=0;for(let k=0;k<12;k++)sum+=noiseAt(slot*12+k);return offset+amplitude*sum/2;}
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
 const end=points.at(-1)[0],t=c.repeat?within(time,end):time;
 if(t<=points[0][0])return points[0][1];
 if(t>=end)return points.at(-1)[1];
 let lo=0,hi=points.length-1;
 while(hi-lo>1){const mid=(lo+hi)>>1;if(points[mid][0]<=t)lo=mid;else hi=mid;}
 const [t0,v0]=points[lo],[t1,v1]=points[hi];
 return v0+(v1-v0)*(t-t0)/(t1-t0);
}
const waitOf=c=>c.delay>0?c.delay:0;
/** The first instant after another one at which the line changes its slope. */
export function nextCorner(c,after){
 const wait=waitOf(c);if(wait)return after<wait?wait:wait+nextCorner({...c,delay:0},after-wait);const points=parsePwl(c.points),end=points.at(-1)[0],past=t=>{let lo=0,hi=points.length;while(lo<hi){const mid=(lo+hi)>>1;if(points[mid][0]>t)hi=mid;else lo=mid+1;}return points[lo]?.[0];};
 if(!c.repeat)return past(after)??Infinity;const start=stepOf(after/end)*end,next=past(after-start);return next===undefined?start+end+(points[0][0]||points[1][0]):start+next;
}
/** How long a step can be on a slope: a ramp shorter than a sample is still followed in several steps. */
export function slopeStep(c,time){
 const since=time-waitOf(c),points=parsePwl(c.points),end=points.at(-1)[0],t=c.repeat&&since>0?within(since,end):since;if(t<points[0][0]||t>=end)return Infinity;
 let lo=0,hi=points.length-1;while(hi-lo>1){const mid=(lo+hi)>>1;if(points[mid][0]<=t)lo=mid;else hi=mid;}
 return points[lo][1]===points[hi][1]?Infinity:(points[hi][0]-points[lo][0])/SLOPE_STEPS;
}
const SLOPE_STEPS=8;
/** One that is repeated and does not end where it starts jumps from one cycle to the next. */
export const jumpsBack=c=>{if(!c.repeat)return false;const points=parsePwl(c.points);return points[0][1]!==points.at(-1)[1];},cycleOf=(c,time)=>stepOf(Math.max(0,time-waitOf(c))/parsePwl(c.points).at(-1)[0]);

function highAt(cycles,duty){const tolerance=SLACK*Math.abs(cycles);if(atWhole(cycles))return duty>0;let phase=cycles-Math.floor(cycles);if(Math.abs(phase-duty)<=tolerance)phase=duty;return phase<duty;}
/** What a source gives when a capture starts, and while it waits: a pulse that rises at that very instant has not risen yet. */
export function startLevel(c){
 if(c.type==='bsource')return undefined;const pulse=['pulse','clock'].includes(c.type),square=!pulse&&c.waveform===1&&['funcgen','isource'].includes(c.type);
 if((pulse||square&&atWhole((c.phase||0)/360))&&(c.duty??.5)<1)return pulse?0:(c.offset||0)-c.value;
 return sourceLevel({...c,type:c.type==='isource'?'funcgen':c.type,delay:0},0,false);
}
/** The voltage of any ideal source at an instant, or at rest. */
export function sourceLevel(c,t,dc){if(c.type==='ammeter')return 0;if(dc&&c.dcValue!==undefined)return c.dcValue;if(waveSourceTypes.has(c.type))return sourceWaveform(c,t,dc);if(!dc&&c.delay>0&&restingTypes.has(c.type)){if(t<c.delay)return startLevel(c);t-=c.delay;}if(c.type==='ac')return (c.offset||0)+(dc?0:c.value*Math.sin(2*Math.PI*(c.frequency||100)*t+(c.phase||0)*Math.PI/180));if(['pulse','clock'].includes(c.type))return dc?0:(highAt(t*(c.frequency||100),c.duty??.5)?c.value:0);return c.value;}
