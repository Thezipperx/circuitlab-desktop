// The properties of a wire: ideal, or a real cable with its length, its section and its construction.
import {format} from './catalog.mjs';
import {cableKinds,cableSections,cableModel,cableEffects,defaultCable,defaultTrack,validateCable,cableLabel,TRACK,MIL} from './cables.mjs';
/** Metres from what a person writes: 15, 15 m, 40 cm, 1.2 km. Here «m» are metres, not thousandths. */
export function readLength(text){
 const match=/^\s*([\d.,]+)\s*(mm|cm|m|km)?\s*$/i.exec(String(text));if(!match)throw Error('Escribí el largo como 15 m, 40 cm o 1.2 km.');
 const value=Number(match[1].replace(',','.'))*{mm:.001,cm:.01,m:1,km:1000}[(match[2]||'m').toLowerCase()];if(!Number.isFinite(value))throw Error('Escribí el largo como 15 m, 40 cm o 1.2 km.');
 return Number(value.toPrecision(12));
}
export const lengthText=v=>v>=1000?`${Number((v/1000).toPrecision(6))} km`:v>=1?`${Number(v.toPrecision(6))} m`:v>=.01?`${Number((v*100).toPrecision(6))} cm`:`${Number((v*1000).toPrecision(6))} mm`;
const n=(v,unit)=>format(Number(v.toPrecision(3)),unit),fact=(name,value)=>`<div class="reading"><span>${name}</span><strong>${value}</strong></div>`;
/** Millimetres from what a person writes: 10 mil, 0.25 mm, 35 µm, or 1 oz of copper. Alone, a number is in `unit`. */
export function readSmall(text,unit='mm'){
 const match=/^\s*([\d.,]+)\s*(mils?|mm|µm|um|oz|in|")?\s*$/i.exec(String(text)),scale={mil:MIL,mils:MIL,mm:1,'µm':.001,um:.001,oz:.0348,in:25.4,'"':25.4},value=match?Number(match[1].replace(',','.'))*scale[(match[2]||unit).toLowerCase()]:NaN;
 if(!Number.isFinite(value))throw Error('Escribí la medida como 10 mil, 0.25 mm o 35 µm.');return Number(value.toPrecision(12));
}
const milText=v=>`${Number((v/MIL).toPrecision(5))} mil`,mmText=v=>`${Number(v.toPrecision(6))} mm`;
/** What a field of the panel does to a wire. Returns its new cable, or null when it goes back to ideal. */
export function editCable(cable,field,value){
 if(field==='mode'){const track=Number(value)===2;return Number(value)?(cable&&(cable.kind===TRACK)===track?cable:{...(track?defaultTrack:defaultCable)}):null;}
 const base=cable?.kind===TRACK?defaultTrack:defaultCable;
 // Another width is another track: the narrowest part that was read on the board goes away, and with another width or thickness, also the
 // current that its branches admit. And with a measure of whoever draws, it is not that of the board any more.
 const {narrow,limit,board,...from}=cable||{};if(narrow&&field!=='width')from.narrow=narrow;if(limit&&!['width','thickness'].includes(field))from.limit=limit;if(board&&field==='fast')from.board=board;
 return validateCable({...base,...from,[field]:field==='length'?readLength(value):field==='width'?readSmall(value,'mil'):field==='thickness'||field==='height'?readSmall(value):field==='fast'?(value?1:0):Number(value)});
}
export function cableFields(wire){
 const c=wire.cable,track=c?.kind===TRACK,mode=`<label class="field">Tipo<select data-cable="mode" aria-label="Tipo de cable">${[['0','Ideal, sin resistencia'],['1','Cable suelto'],['2','Pista de placa']].map(([v,name])=>`<option value="${v}" ${v===(track?'2':c?'1':'0')?'selected':''}>${name}</option>`).join('')}</select></label>`;
 if(!c)return `${mode}<p class="muted">Un cable suelto o una pista tienen medidas: cae tensión en ellos, se calientan y pueden tomar ruido de afuera.</p>`;
 const model=cableModel(c),length=`<label class="field">Largo<input data-cable="length" value="${lengthText(c.length)}" autocomplete="off" aria-label="Largo${track?' de la pista':' del cable'}"></label>`;
 if(track)return `${mode}${length}<label class="field">Ancho<input data-cable="width" value="${milText(c.width)}" autocomplete="off" aria-label="Ancho de la pista"><small>${mmText(Number(c.width.toPrecision(4)))}${c.narrow?` en promedio · lo más angosto, ${milText(Number(c.narrow.toPrecision(3)))}`:' · acepta mil o mm'}</small></label><label class="field">Grosor del cobre<input data-cable="thickness" value="${mmText(c.thickness)}" autocomplete="off" aria-label="Grosor del cobre"><small>0.035 mm es 1 oz · hasta ${n(model.limit,'A')}</small></label><label class="field">Distancia al plano de masa<input data-cable="height" value="${c.height?mmText(c.height):'0'}" autocomplete="off" aria-label="Distancia al plano de masa"><small>0 si la placa no tiene</small></label>${checks(c,model)}`;
 const options=cableSections.map(([s,awg,limit])=>`<option value="${s}" ${s===c.section?'selected':''}>${s} mm² · AWG ${awg} · hasta ${limit} A</option>`).join('')+(cableSections.some(([s])=>s===c.section)?'':`<option value="${c.section}" selected>${c.section} mm² · hasta ${n(model.limit,'A')}</option>`);
 return `${mode}${length}<label class="field">Sección<select data-cable="section" aria-label="Sección del cable">${options}</select></label><label class="field">Construcción<select data-cable="kind" aria-label="Construcción del cable">${cableKinds.slice(0,TRACK).map((name,i)=>`<option value="${i}" ${i===c.kind?'selected':''}>${name}</option>`).join('')}</select></label>${checks(c,model)}`;
}
const checks=(c,model)=>`<label class="cable-check"><input type="checkbox" data-cable="fast" ${c.fast?'checked':''}><span>Con inductancia y capacidad<small>Importan en fuentes conmutadas y en señales rápidas.</small></span></label><div class="cable-facts">${fact('Resistencia',n(model.resistance,'Ω'))}${c.fast?fact('Inductancia',n(model.inductance,'H'))+fact('Capacidad',n(model.capacitance,'F')):''}</div><div class="cable-all"><button class="dialog-action" data-cable-all="same">Igual en todos los cables</button><button class="dialog-action" data-cable-all="ideal">Todos ideales</button></div>`;
/** What the simulation measured in a wire, for the readings of the selected element. */
export function cableReadings(wire,result){
 // Live, each step only brings its own piece of time: the figures are those of the whole window.
 const last=result?.wireEffects?.[wire.id],whole=wire.cable&&result?.series?cableEffects({wires:[wire]},result.series).get(wire.id):null,effect=whole?{...whole,overloaded:whole.rms>whole.limit}:last;
 if(!effect)return '';
 // A simulation with ideal cables also has the drawn ones as such: there is nothing to say of their drop.
 if(!Number.isFinite(effect.rms))return Number.isFinite(effect.current)?`${fact('Corriente',n(effect.current,'A'))}${effect.overloaded?`<p class="fault-message">Supera los ${n(effect.limit,'A')} admisibles.</p>`:''}<p class="muted">Última muestra. ${wire.cable?'La simulación tomó este cable como ideal, sin caída de tensión.':'Un cable ideal no tiene caída de tensión.'}</p>`:`<p class="muted">Forma un lazo de cables ideales: el reparto de la corriente no está determinado. ${wire.cable?'Simulalo con sus cables reales':'Marcalo como cable real'} para conocerlo.</p>`;
 const {limit}=cableModel(wire.cable);
 return `${fact('Corriente eficaz',n(effect.rms,'A'))}${fact('Pico',n(effect.peak,'A'))}${fact('Caída entre sus extremos',n(effect.drop,'V'))}${fact('Se pierde',n(effect.power,'W'))}${effect.overloaded?`<p class="fault-message">Lleva más corriente que los ${n(limit,'A')} que admite: usá una sección mayor.</p>`:''}<p class="muted">${effect.pieces>1?`Se deriva en el camino y queda en ${effect.pieces} tramos: la corriente es la del que más lleva. `:''}Valores eficaces de la captura que se ve en el osciloscopio.</p>`;
}
/** What distinguishes a real cable in the drawing: a light core and its length and section. */
export function cableDrawing(w,d,scale=1,l=w.cable?cableLabel(w,scale):null){
 if(!w.cable)return '';
 return `<path class="cable-core" ${w.cable.kind&&w.cable.kind!==TRACK?`stroke-dasharray="${w.cable.kind===1?'7 5':'2 3'}"`:''} d="${d}"/>${l?`<text class="cable-label" x="${l.textX}" y="${l.textY}" style="font-size:${10*scale}px">${l.text}</text>`:''}`;
}
