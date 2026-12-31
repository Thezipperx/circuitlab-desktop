// What has to be got to build the circuit: the same list for the window, the file and the printed sheets.
import {format,byType} from './catalog.mjs';
import {ratingDefaults} from './ratings.mjs';
import {realPart} from './part-data.mjs';
import {partTitle} from './parts.mjs';
import {boughtParts} from './blocks.mjs';
const drawingOnly=new Set(['ground','netlabel','note','probe','emi']);
const natural=(a,b)=>a.localeCompare(b,'es',{numeric:true});
const list=values=>values.filter(Boolean).join(' · ');

// The figures by which a part is asked for in a shop.
function figures(part){
 const p=realPart(part);if(!p)return '';
 const volts=p.vr??p.vce??p.vces??p.vds??p.vdrm,amps=p.io??p.ic??p.id??p.it;
 return list([volts&&volts+' V',amps&&format(amps,'A'),p.rds&&format(p.rds,'Ω')]);
}
// Limits that are not the usual ones of its kind: the power of a resistor, the voltage of a capacitor.
function limits(c){
 const usual=ratingDefaults(c.type),given=c.ratings||{},say=(key,unit)=>given[key]!==undefined&&given[key]!==usual[key]?format(given[key],unit):'';
 if(['resistor','pot','ldr','thermistor'].includes(c.type))return say('maxPower','W');
 if(['capacitor','electrolytic'].includes(c.type))return say('maxVoltage','V');
 if(['inductor','fuse'].includes(c.type))return say('maxCurrent','A');
 return list([say('maxReverse','V'),say('maxVoltage','V'),say('maxCurrent','A')]);
}
// What has to be asked for so as to get this one and not another of the same value.
function accuracy(c){
 const number=v=>String(Number(v.toPrecision(6))),say=(v,text)=>v>0?text(v):'';if(!['resistor','pot','capacitor','electrolytic','inductor','thermistor'].includes(c.type))return '';
 return list([say(c.tolerance,v=>`±${number(v)} %`),c.temperatureCoefficient?`${number(c.temperatureCoefficient)} ppm/°C`:'',c.type==='thermistor'&&c.beta!==byType.thermistor.beta?say(c.beta,v=>`B ${number(v)} K`):'',say(c.esr,v=>'ESR '+format(v,'Ω')),c.type==='inductor'?say(c.windingResistance,v=>'bobinado '+format(v,'Ω')):'',c.type==='inductor'?say(c.coreSaturation,v=>'satura a '+format(v,'A')):'']);
}
function value(c){
 if(['npn','pnp','darlington'].includes(c.type))return 'β = '+format(c.value);
 if(['opamp','opampsupply','comparator','inamp'].includes(c.type))return 'A = '+format(c.value);
 if(c.type==='bsource')return String(c.expression);
 if(!c.unit||['switch','button','pwl'].includes(c.type))return '';
 if(/^(relación|ganancia)/.test(c.unit))return c.unit.replace(/^\S+/,word=>word+' '+Number(c.value.toPrecision(4)));
 return format(c.value,c.unit);
}
/** The parts of a circuit that can be bought, one by one and in order. */
export const materials=project=>boughtParts(project).components.filter(c=>!drawingOnly.has(c.type)).sort((a,b)=>natural(a.ref,b.ref));
/** Equal parts together: {name, value, refs}. */
export function materialGroups(project){
 const groups=new Map();
 for(const c of materials(project)){
  const row={name:list([partTitle(c),c.name]),value:c.part&&figures(c.part)||list([value(c),limits(c),accuracy(c)]),refs:[]},key=JSON.stringify([c.type,row.name,row.value,c.part?0:c.value]);
  if(!groups.has(key))groups.set(key,row);groups.get(key).refs.push(c.ref);
 }
 return [...groups.values()];
}
export function materialsCSV(project){
 const quote=v=>'"'+String(v).replaceAll('"','""')+'"';
 return ['Referencia,Componente,Modelo,Valor,Unidad,Características',...materials(project).map(c=>[c.ref,c.name,partTitle(c),c.value,c.unit,c.part&&figures(c.part)||list([limits(c),accuracy(c)])].map(quote).join(','))].join('\n');
}
/** The list cut in pages. A row that does not fit in a line takes the room of the lines it needs. */
export function materialPages(project,{room=172}={}){
 const pages=[];let left=0;
 for(const row of materialGroups(project)){
  const lines=Math.max(Math.ceil(row.refs.join(', ').length/58),Math.ceil(row.name.length/60),Math.ceil(row.value.length/36),1),height=lines*3.1+2.2;
  if(height>left||!pages.length){pages.push([]);left=room;}
  pages.at(-1).push(row);left-=height;
 }
 return pages;
}
