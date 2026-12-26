// The «Curva» tab of a component: its characteristic, the values that make it, and points of a datasheet to fit it to.
import {Plot} from './plot.mjs';
import {parseValue} from './catalog.mjs';
import {applyPart,findPart,lawInputs,realInputs} from './parts.mjs';
import {modelDefinitions} from './model-definitions.mjs';
import {ratingLabels} from './ratings.mjs';
import {hasCurve,curveOf,curveValues,curveFields,curveHint,setCurveValue,fitCurve,readPoints} from './curves.mjs';

const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const own={value:{npn:'Ganancia β',pnp:'Ganancia β',nmos:'Tensión de umbral (V)',pmos:'Tensión de umbral (V)',zener:'Tensión a 10 mA (V)',jfet:'Tensión de corte (V)',pjfet:'Tensión de corte (V)',thermistor:'Resistencia a 25 °C (Ω)',ldr:'Resistencia a la luz de referencia (Ω)',capacitor:'Capacidad (F)',electrolytic:'Capacidad (F)',inductor:'Inductancia (H)',opamp:'Ganancia en continua',varistor:'Tensión a 1 mA (V)'},onResistance:'Resistencia dinámica (Ω)',earlyVoltage:'Tensión Early (V)',saturationCurrent:'Corriente de saturación (A)',transconductance:'Transconductancia K (A/V²)',lambda:'Modulación de canal λ (1/V)',beta:'Constante B (K)',referenceLux:'Luz de referencia (lx)',gamma:'Exponente de iluminación',gbw:'Ganancia × ancho de banda (Hz, 0 = ideal)'};
/** What a value is called in the panel: as in the other tabs. */
function labelOf(type,key){
 const said=own[key];if(said)return typeof said==='string'?said:said[type];const f=modelDefinitions[type]?.fields?.[key];if(f)return f.label+(f.unit?` (${f.unit})`:'');
 return [...(lawInputs[type]||[]),...(realInputs[type]||[])].find(([k])=>k===key)?.[1]||ratingLabels[key]||key;
}
const shown=v=>v===0?'0':String(Number(v.toPrecision(5)));

export class CurvePanel{
 /** `apply` puts a changed part in the circuit; `state` says the temperature and what the last simulation read of it. */
 constructor({apply,state,notify}){Object.assign(this,{apply,state,notify});this.texts=new Map();this.said=null;this.points=null;}
 available(c){return !!c&&hasCurve(c.type);}
 html(c){
  const values=curveValues(c),said=this.said?.id===c.id?this.said:null,part=c.part&&findPart(c.type,c.part);
  return `<div class="curve-plot" data-curve-plot></div>
  ${curveFields(c.type).map(key=>`<label class="field">${esc(labelOf(c.type,key))}<input data-curve-field="${key}" value="${shown(values[key])}" autocomplete="off" spellcheck="false"></label>`).join('')}
  <details class="curve-data" ${this.texts.get(c.id)?'open':''}><summary>Ajustar a una hoja de datos</summary><p class="muted">Un punto por renglón. ${esc(curveHint(c.type))}</p><textarea data-curve-points rows="5" spellcheck="false" aria-label="Puntos de la hoja de datos">${esc(this.texts.get(c.id)||'')}</textarea><button class="dialog-action" data-curve-fit>Ajustar la curva</button>${said?`<p class="curve-said ${said.bad?'fault-message':'muted'}" role="status">${esc(said.text)}</p>`:''}</details>
  <button class="dialog-action" data-curve-reset>${part?`Volver a los datos del ${esc(c.part)}`:'Volver a los valores del tipo'}</button>`;
 }
 /** Draws the curve in the panel that was just written. */
 mount(host,c){
  const place=host.querySelector('[data-curve-plot]');if(!place)return;const {temperature,reading}=this.state(c),data=curveOf(c,{temperature,reading});
  if(this.points?.id===c.id)data.panels[0].traces.push({name:'Hoja de datos',x:this.points.list.map(p=>p.x),y:this.points.list.map(p=>p.y),marks:true});
  this.plot=new Plot(place,{small:true});this.plot.setData(data);
 }
 /** Whether a change in the panel was one of its own. */
 change(target,c){
  if(target.dataset.curvePoints!==undefined){this.texts.set(c.id,target.value);return true;}
  const key=target.dataset.curveField;if(!key)return false;
  try{const value=parseValue(target.value),free=['value','lambda','esr','windingResistance','gbw'];if(!Number.isFinite(value)||!free.includes(key)&&!(value>0))throw Error('Usá un valor mayor que cero.');this.apply(setCurveValue(c,key,value));}catch(error){this.notify(error.message);target.value=shown(curveValues(c)[key]);}
  return true;
 }
 click(target,c,host){
  if(target.closest('[data-curve-reset]')){this.points=this.said=null;this.apply(this.original(c));return true;}
  if(!target.closest('[data-curve-fit]'))return false;
  const text=host.querySelector('[data-curve-points]').value;this.texts.set(c.id,text);
  try{
   const {component,error,unit,points}=fitCurve(c,readPoints(text,parseValue));this.points={id:c.id,list:points};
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
