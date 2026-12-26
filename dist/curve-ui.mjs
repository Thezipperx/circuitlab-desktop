// The «Curva» tab of a component: its characteristic, the values that make it, and points of a datasheet to fit it to.
import {Plot} from './plot.mjs';
import {format,parseValue} from './catalog.mjs';
import {applyPart,findPart,lawInputs,realInputs} from './parts.mjs';
import {modelDefinitions} from './model-definitions.mjs';
import {ratingLabels} from './ratings.mjs';
import {hasCurve,curveOf,transferOf,curveValues,curveFields,curveHint,setCurveValue,fitCurve,readPoints} from './curves.mjs';
import {typicalPart} from './fidelity.mjs';
import {validateProperty,validateRating} from './project.mjs';

const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const own={value:{npn:'Ganancia β',pnp:'Ganancia β',nmos:'Tensión de umbral (V)',pmos:'Tensión de umbral (V)',zener:'Tensión a 10 mA (V)',jfet:'Tensión de corte (V)',pjfet:'Tensión de corte (V)',thermistor:'Resistencia a 25 °C (Ω)',ldr:'Resistencia a la luz de referencia (Ω)',capacitor:'Capacidad (F)',electrolytic:'Capacidad (F)',inductor:'Inductancia (H)',opamp:'Ganancia en continua',varistor:'Tensión a 1 mA (V)'},onResistance:'Resistencia dinámica (Ω)',earlyVoltage:'Tensión Early (V)',saturationCurrent:'Corriente de saturación (A)',transconductance:'Transconductancia K (A/V²)',lambda:'Modulación de canal λ (1/V)',beta:'Constante B (K)',referenceLux:'Luz de referencia (lx)',gamma:'Exponente de iluminación',gbw:'Ganancia × ancho de banda (Hz, 0 = ideal)'};
/** What a value is called in the panel: as in the other tabs. */
function labelOf(type,key){
 const said=own[key];if(said)return typeof said==='string'?said:said[type];const f=modelDefinitions[type]?.fields?.[key];if(f)return f.label+(f.unit?` (${f.unit})`:'');
 return [...(lawInputs[type]||[]),...(realInputs[type]||[])].find(([k])=>k===key)?.[1]||ratingLabels[key]||key;
}
const shown=v=>v===0?'0':String(Number(v.toPrecision(5)));
/** The same part, once the project takes each value that is not the one of before. */
function accepted(next,before){
 for(const [key,value]of Object.entries(next))if(key!=='ratings'&&typeof value==='number'&&value!==before[key])validateProperty(next,key,value);
 for(const [key,value]of Object.entries(next.ratings||{}))if(value!==before.ratings?.[key])validateRating(key,value);return next;
}
// What a level of fidelity gives to a part that does not say it, and shows on its curve.
const USUAL={esr:['una ESR de','Ω'],windingResistance:['una resistencia de bobinado de','Ω']},CURVED=['diode','schottky','led','zener','npn','pnp','nmos','pmos'];

export class CurvePanel{
 /** `apply` puts a changed part in the circuit; `state` says the temperature, how the circuit is calculated and what the last simulation
  * read of the part. */
 constructor({apply,state,notify}){Object.assign(this,{apply,state,notify});this.texts=new Map();this.said=null;this.points=null;}
 available(c){return !!c&&hasCurve(c.type);}
 html(c){
  const values=curveValues(c),said=this.said?.id===c.id?this.said:null,part=c.part&&findPart(c.type,c.part);
  return `<div class="curve-plot" data-curve-plot></div>${this.about(c).map(text=>`<p class="muted curve-note">${esc(text)}</p>`).join('')}${this.transfer(c)?`<p class="muted curve-note">${esc(transferOf(c,this.points.list).title)}</p><div class="curve-plot" data-curve-transfer></div>`:''}
  ${curveFields(c.type).map(key=>`<label class="field">${esc(labelOf(c.type,key))}<input data-curve-field="${key}" value="${shown(values[key])}" autocomplete="off" spellcheck="false"></label>`).join('')}
  <details class="curve-data" ${this.texts.get(c.id)?'open':''}><summary>Ajustar a una hoja de datos</summary><p class="muted">Un punto por renglón. ${esc(curveHint(c.type))}</p><textarea data-curve-points rows="5" spellcheck="false" aria-label="Puntos de la hoja de datos">${esc(this.texts.get(c.id)||'')}</textarea><button class="dialog-action" data-curve-fit>Ajustar la curva</button>${said?`<p class="curve-said ${said.bad?'fault-message':'muted'}" role="status">${esc(said.text)}</p>`:''}</details>
  <button class="dialog-action" data-curve-reset>${part?`Volver a los datos del ${esc(c.part)}`:'Volver a los valores del tipo'}</button>`;
 }
 /** The part as it is calculated: at some levels, what nobody said of it is what is usual in its type. */
 calculated(c){return this.state(c).typical?typicalPart(c):c;}
 /** What has to be known to read the curve. */
 about(c){
  const {semiconductors}=this.state(c),real=this.calculated(c),usual=Object.entries(USUAL).filter(([key])=>curveFields(c.type).includes(key)&&real[key]!==c[key]).map(([key,[name,unit]])=>`${name} ${format(real[key],unit)}`);
  return [...(usual.length?[`La curva tiene ${usual.join(' y ')}: con esta fidelidad, a una pieza que no la dice se le pone la usual de su tipo.`]:[]),...(semiconductors==='ideal'&&CURVED.includes(c.type)?['Con la fidelidad de ahora el circuito se calcula con semiconductores ideales. Esta es su curva en los otros niveles.']:[])];
 }
 transfer(c){return this.points?.id===c.id&&this.points.on==='transfer';}
 /** The curve with the points of the datasheet that belong on it. */
 data(c){
  const {temperature,reading}=this.state(c),data=curveOf(this.calculated(c),{temperature,reading}),list=this.points?.id===c.id&&!this.transfer(c)?this.points.list.filter(p=>data.x.scale!=='log'||p.x>0):[];
  if(list.length)data.panels[0].traces.push({name:'Hoja de datos',x:list.map(p=>p.x),y:list.map(p=>p.y),marks:true});return data;
 }
 /** Draws the curve in the panel that was just written. */
 mount(host,c){
  const place=host.querySelector('[data-curve-plot]'),beside=host.querySelector('[data-curve-transfer]');if(!place)return;this.plot=new Plot(place,{small:true});this.plot.setData(this.data(c));
  if(beside)new Plot(beside,{small:true}).setData(transferOf(c,this.points.list));
 }
 /** Whether a change in the panel was one of its own. */
 change(target,c){
  if(target.dataset.curvePoints!==undefined){this.texts.set(c.id,target.value);return true;}
  const key=target.dataset.curveField;if(!key)return false;
  try{const value=parseValue(target.value),free=['value','lambda','esr','windingResistance','gbw'];if(!Number.isFinite(value)||!free.includes(key)&&!(value>0))throw Error('Usá un valor mayor que cero.');this.apply(accepted(setCurveValue(c,key,value),c));}catch(error){this.notify(error.message);target.value=shown(curveValues(c)[key]);}
  return true;
 }
 click(target,c,host){
  if(target.closest('[data-curve-reset]')){this.points=this.said=null;this.apply(this.original(c));return true;}
  if(!target.closest('[data-curve-fit]'))return false;
  const text=host.querySelector('[data-curve-points]').value;this.texts.set(c.id,text);
  try{
   const {component,error,unit,points,on}=fitCurve(c,readPoints(text,parseValue));accepted(component,c);this.points={id:c.id,list:points,on};
   const far=unit==='dB'?`${error.toFixed(2)} dB`:`${(100*Math.expm1(error)).toFixed(error<.1?1:0)} %`;this.said={id:c.id,text:`Listo: la curva pasa a ${far} de los puntos, en promedio.${error>(unit==='dB'?3:.2)?' Queda lejos de alguno: revisá que sean de la misma curva y a la misma temperatura.':''}`};this.apply(component);
  }catch(error){this.points=null;this.said={id:c.id,bad:true,text:error.message};this.apply(null);}
  return true;
 }
 /** The part as it comes: that of its commercial model, or that of its type. */
 original(c){
  if(c.part&&findPart(c.type,c.part))return applyPart(c,c.part);const next={...c},fields=curveFields(c.type),usual=this.usual?.(c.type)||{};
  for(const key of fields)if(key==='onResistance'){const {onResistance,...ratings}=c.ratings||{};next.ratings=ratings;}else if(usual[key]!==undefined)next[key]=usual[key];else delete next[key];
  if(fields.includes('ideality')&&usual.value!==undefined)next.value=usual.value;return next;
 }
}
