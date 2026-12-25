// The properties of a wire: ideal, or a real cable with its length, its section and its construction.
import {format} from './catalog.mjs';
import {cableKinds,cableSections,cableModel,defaultCable,validateCable,cableLabel} from './cables.mjs';
/** Metres from what a person writes: 15, 15 m, 40 cm, 1.2 km. Here «m» are metres, not thousandths. */
export function readLength(text){
 const match=/^\s*([\d.,]+)\s*(mm|cm|m|km)?\s*$/i.exec(String(text));if(!match)throw Error('Escribí el largo como 15 m, 40 cm o 1.2 km.');
 const value=Number(match[1].replace(',','.'))*{mm:.001,cm:.01,m:1,km:1000}[(match[2]||'m').toLowerCase()];if(!Number.isFinite(value))throw Error('Escribí el largo como 15 m, 40 cm o 1.2 km.');
 return Number(value.toPrecision(12));
}
export const lengthText=v=>v>=1000?`${Number((v/1000).toPrecision(6))} km`:v>=1?`${Number(v.toPrecision(6))} m`:v>=.01?`${Number((v*100).toPrecision(6))} cm`:`${Number((v*1000).toPrecision(6))} mm`;
const n=(v,unit)=>format(Number(v.toPrecision(3)),unit),fact=(name,value)=>`<div class="reading"><span>${name}</span><strong>${value}</strong></div>`;
/** What a field of the panel does to a wire. Returns its new cable, or null when it goes back to ideal. */
export function editCable(cable,field,value){
 if(field==='mode')return Number(value)?{...defaultCable,...cable}:null;
 const next={...defaultCable,...cable,[field]:field==='length'?readLength(value):field==='fast'?(value?1:0):Number(value)};return validateCable(next);
}
export function cableFields(wire,effect){
 const c=wire.cable,mode=`<label class="field">Tipo<select data-cable="mode" aria-label="Tipo de cable"><option value="0" ${c?'':'selected'}>Ideal, sin resistencia</option><option value="1" ${c?'selected':''}>Cable real</option></select></label>`;
 if(!c)return `${mode}<p class="muted">Un cable real tiene largo y sección: cae tensión en él, se calienta y puede tomar ruido de afuera.</p>`;
 const model=cableModel(c),options=cableSections.map(([s,awg,limit])=>`<option value="${s}" ${s===c.section?'selected':''}>${s} mm² · AWG ${awg} · hasta ${limit} A</option>`).join('')+(cableSections.some(([s])=>s===c.section)?'':`<option value="${c.section}" selected>${c.section} mm² · hasta ${n(model.limit,'A')}</option>`);
 return `${mode}<label class="field">Largo<input data-cable="length" value="${lengthText(c.length)}" autocomplete="off" aria-label="Largo del cable"></label><label class="field">Sección<select data-cable="section" aria-label="Sección del cable">${options}</select></label><label class="field">Construcción<select data-cable="kind" aria-label="Construcción del cable">${cableKinds.map((name,i)=>`<option value="${i}" ${i===c.kind?'selected':''}>${name}</option>`).join('')}</select></label><label class="cable-check"><input type="checkbox" data-cable="fast" ${c.fast?'checked':''}><span>Con inductancia y capacidad<small>Importan en fuentes conmutadas y en señales rápidas.</small></span></label><div class="cable-facts">${fact('Resistencia',n(model.resistance,'Ω'))}${c.fast?fact('Inductancia',n(model.inductance,'H'))+fact('Capacidad',n(model.capacitance,'F')):''}${effect?.cable?fact('Corriente eficaz',n(effect.rms,'A'))+fact('Caída de tensión',n(effect.rms*model.resistance,'V'))+fact('Se pierde',n(effect.power,'W')):''}</div>${effect?.overloaded?`<p class="fault-message">Lleva más corriente que los ${n(model.limit,'A')} que admite: usá una sección mayor.</p>`:''}<div class="cable-all"><button class="dialog-action" data-cable-all="same">Igual en todos los cables</button><button class="dialog-action" data-cable-all="ideal">Todos ideales</button></div>`;
}
/** What distinguishes a real cable in the drawing: a light core and its length and section. */
export function cableDrawing(w,d,scale=1){
 if(!w.cable)return '';const l=cableLabel(w,scale);
 return `<path class="cable-core" ${w.cable.kind?`stroke-dasharray="${w.cable.kind===1?'7 5':'2 3'}"`:''} d="${d}"/>${l?`<text class="cable-label" x="${l.textX}" y="${l.textY}" style="font-size:${10*scale}px">${l.text}</text>`:''}`;
}
