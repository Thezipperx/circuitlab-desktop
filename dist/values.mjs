const SCALE={G:1e9,g:1e9,M:1e6,meg:1e6,k:1e3,m:1e-3,u:1e-6,'µ':1e-6,n:1e-9,p:1e-12},PREFIX='meg|[GMkmuµnp]',UNIT='Ω|ohmios?|ohms?|R|V(?: ?(?:DC|CC))?|A|F|H|Hz|s|seg|W|K|lx|°C';
const PLAIN=new RegExp(`^([+-]?(?:\\d+(?:[.,]\\d*)?|[.,]\\d+)(?:e[+-]?\\d+)?)\\s*(${PREFIX})?\\s*(?:${UNIT})?$`,'i'),MIDDLE=new RegExp(`^([+-]?\\d+)(${PREFIX}|R)(\\d+)\\s*(?:${UNIT.replace('|K|','|')})?$`,'i');
// In a sheet in English a comma separates thousands, and in one in Spanish it is where the decimals begin.
let thousands=false;
export const useComma=(means='decimal')=>{thousands=means==='thousands';};
/** A quantity as it is written in a schematic: 4,7k, 100n, 10 kΩ, 4k7 or 3V3, with the prefix or the unit where the point goes, R47 and
 * 220R. What a percentage is worth depends on who asks: `percent` is 'share' for 50 % = 0.5 and 'points' for 5 % = 5. */
export function parseValue(str,{percent=null}={}){
 let text=String(str).trim().replaceAll('μ','µ').replaceAll('\u2126','Ω').replaceAll('−','-').replaceAll('º','°').replace(/[\u00a0\u202f\u2009]/g,' ');
 const wrong=()=>Error('Valor inválido. Ejemplos: 1000, 4,7k, 100n, 10u.'),out=v=>{if(!Number.isFinite(v))throw Error('El valor debe ser finito.');return v;};
 if(thousands)text=text.replace(/^[+-]?\d{1,3}(?:,\d{3})+(?![\d,])/,digits=>digits.replaceAll(',',''));
 if(/%$/.test(text)){const v=percent&&/^([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+))\s*%$/.exec(text);if(!v)throw percent?wrong():Error('Acá no va un porcentaje.');return out(Number(v[1].replace(',','.'))/(percent==='share'?100:1));}
 const peak=/^([+-]?\d+(?:[.,]\d+)?)\s*(k|m)?V\s?(?:AC|CA|rms|ef)\.?$/i.exec(text);
 if(peak)throw Error(`Las fuentes llevan el valor de pico: ${peak[1]} ${peak[2]||''}V eficaces son ${String(Number((Number(peak[1].replace(',','.'))*Math.SQRT2).toPrecision(4))).replace('.',thousands?'.':',')} ${peak[2]||''}V.`);
 const turned=/^([+-]?)(\d*)[Rr](\d+)$/.exec(text)||/^([+-]?)(\d+)[VvAa](\d+)$/.exec(text);if(turned)return out(Number(`${turned[1]}${turned[2]||0}.${turned[3]}`));
 const middle=MIDDLE.exec(text),m=middle?[,`${middle[1]}.${middle[3]}`,/^r$/i.test(middle[2])?undefined:middle[2]]:PLAIN.exec(text);if(!m)throw wrong();
 const prefix=m[2];const v=Number(m[1].replace(',','.'));return out(prefix?Number((v*(SCALE[prefix]??SCALE[prefix.toLowerCase()])).toPrecision(15)):v);
}

// Copies plain data, as the state of a model is. Several times faster than structuredClone,
// which runs once per part and time step.
export function copyData(v){
 if(typeof v!=='object'||v===null)return v;
 if(Array.isArray(v)){const n=v.length,out=new Array(n);for(let i=0;i<n;i++)out[i]=copyData(v[i]);return out;}
 const out={};for(const key in v)out[key]=copyData(v[key]);return out;
}

/** Whether two pieces of plain data say the same, field by field. */
export function sameData(a,b){
 if(a===b)return true;
 if(typeof a!=='object'||typeof b!=='object'||a===null||b===null)return a!==a&&b!==b;
 if(Array.isArray(a)){if(!Array.isArray(b)||a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(!sameData(a[i],b[i]))return false;return true;}
 if(Array.isArray(b))return false;let left=0;for(const key in b)left++;
 for(const key in a){if(!(key in b)||!sameData(a[key],b[key]))return false;left--;}return left===0;
}

// ---- Numbers as printf writes them ----
// JavaScript rounds an exact half upwards; the C library of the 32 bit chips takes the even one: 2.5 is «2» and 3.5 is «4».
const evenHalf=(exact,keep)=>/^50*$/.test(exact.slice(keep).replace('.',''))&&/[02468]\.?$/.test(exact.slice(0,keep));
/** A positive number with so many decimals. */
export function fixed(x,places){
 const rounded=x.toFixed(places);if(x>=1e21||places>99)return rounded;
 const exact=x.toFixed(100),keep=exact.length-100+places;return evenHalf(exact,keep)?exact.slice(0,places?keep:keep-1):rounded;
}
/** The same in powers of ten, with the exponent as JavaScript writes it. */
export function exponent(x,places){
 const rounded=x.toExponential(places);if(places>99)return rounded;
 const [digits,power]=x.toExponential(100).split('e'),keep=2+places;return evenHalf(digits,keep)?digits.slice(0,places?keep:1)+'e'+power:rounded;
}
/** What %g gives: the shorter of the two, without the zeros at the end unless `whole`. */
export function general(x,digits,whole=false,{plain=fixed,powers=exponent}={}){
 const g=digits||1,exp=x?Number(powers(x,g-1).split('e')[1]):0,text=exp<-4||exp>=g?powers(x,g-1):plain(x,Math.max(0,g-1-exp));
 return whole||!/\./.test(text)?text:text.replace(/\.?0+(e|$)/,'$1');
}
