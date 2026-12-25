// "4k7", "2u2" and "0R22" put the prefix where the decimal point goes.
export function parseValue(str){const m=String(str).trim().replace('μ','µ').replace(/^(\d+)([GMkKmuµnpRr])(\d+)\s*(?=[ΩVAFH]?$)/,(_,a,p,b)=>`${a}.${b}${/r/i.test(p)?'':p}`).match(/^([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?)\s*(meg|[GMkmuµnp])?\s*(?:Ω|ohm|V|A|F|H|Hz|s|W|K|lx)?$/i);if(!m)throw Error('Valor inválido. Ejemplos: 1000, 4,7k, 100n, 10u.');const scale={G:1e9,g:1e9,M:1e6,meg:1e6,k:1e3,m:1e-3,u:1e-6,'µ':1e-6,n:1e-9,p:1e-12};const prefix=m[2],factor=prefix?(scale[prefix]??scale[prefix.toLowerCase()]):1;if(factor===undefined)throw Error('Prefijo desconocido.');const v=Number(m[1].replace(',','.'))*factor;if(!Number.isFinite(v))throw Error('El valor debe ser finito.');return v;}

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
