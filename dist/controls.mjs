import {makeComponent} from './catalog.mjs';
export function resistance(c){
 if(c.type==='thermistor'){const t=(c.temperature??25)+273.15;return Math.max(.01,Math.min(1e12,c.value*Math.exp((c.beta??3950)*(1/t-1/298.15))));}
 if(c.type==='ldr')return Math.max(.01,Math.min(1e12,c.value*Math.pow((c.referenceLux??100)/Math.max(.1,c.illumination??100),c.gamma??.7)));
 return c.value;
}
/** The same at a temperature, in °C, for a part with a coefficient: its value is that of 27 °C, and it never gets to nothing. */
export const heatFactor=(c,celsius=27)=>Math.max(.01,1+c.temperatureCoefficient*1e-6*(celsius-27));
export const resistanceAt=(c,celsius=27)=>c.temperatureCoefficient?resistance(c)*heatFactor(c,celsius):resistance(c);
export function control(c){
 if(c.type==='pot')return {property:'position',min:0,max:1,step:.01,value:c.position??.5,label:'Posición',text:Number(((c.position??.5)*100).toFixed(1)).toLocaleString('es-AR')+' %'};
 if(c.type==='lm35')return {property:'temperature',min:0,max:150,step:1,value:c.temperature??25,label:'Temperatura',text:Number((c.temperature??25).toFixed(1)).toLocaleString('es-AR')+' °C'};
 if(c.type==='thermistor')return {property:'temperature',min:-40,max:150,step:1,value:c.temperature??25,label:'Temperatura',text:Number((c.temperature??25).toFixed(1)).toLocaleString('es-AR')+' °C'};
 if(c.type==='ldr')return {property:'illumination',min:1,max:10000,step:10,value:c.illumination??100,label:'Iluminación',text:Math.round(c.illumination??100)+' lx',log:true};
 return null;
}
export function controlFraction(k){return k.log?Math.log(k.value/k.min)/Math.log(k.max/k.min):(k.value-k.min)/(k.max-k.min);}
export function controlValue(k,fraction,fine=false){const f=Math.max(0,Math.min(1,fraction)),v=k.log?k.min*Math.pow(k.max/k.min,f):k.min+f*(k.max-k.min),step=k.step/(fine?10:1);return Math.max(k.min,Math.min(k.max,Number((Math.round(v/step)*step).toPrecision(12))));}
export function duplicate(c,components,x=c.x+30,y=c.y+30){const fresh=makeComponent(c.type,x,y,components);return {...structuredClone(c),id:fresh.id,ref:fresh.ref,x,y};}
