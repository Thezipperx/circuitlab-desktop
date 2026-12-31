import {byType} from './catalog.mjs';
import {validateCable} from './cables.mjs';
import {validateCopper} from './kicad/board.mjs';
import {ratingDefaults} from './ratings.mjs';
import {normalizeSimulation} from './settings.mjs';
import {modelDefinitions,validateModelProperty} from './model-definitions.mjs';
import {validateFirmwareData} from './firmware-data.mjs';
import {validateStripParameters} from './led-strips.mjs';
import {partFields,coilShields} from './parts.mjs';
import {compileExpression} from './expression.mjs';
import {parsePwl} from './sources.mjs';
import {validateArt,validatePages} from './art.mjs';
import {validateElements} from './array-devices.mjs';
import {validateContents} from './bus-devices.mjs';
import {ARGUMENT,MOST_DEPTH,MOST_TERMINALS,PORT_NAME,dressed,insideOf,partCount,portsOf} from './blocks.mjs';
import {normalizeVariables,normalizeFormulas,applyVariables,formulaValue} from './variables.mjs';
const positive=['resistor','ldr','thermistor','fuse','lamp','pot','capacitor','electrolytic','inductor','diode','led','schottky','zener','npn','pnp','opamp','comparator'];
export function validateProperty(c,prop,value){
 if(prop==='ref'){if(typeof value!=='string'||!/^[A-Za-z][A-Za-z0-9_]{0,24}$/.test(value))throw Error('Referencia inválida.');return value;}
 if(prop==='expression'){compileExpression(value,['v1','v2','t']);return value;}
 if(prop==='points'){parsePwl(value);return value;}
 if(prop==='footprint'){if(typeof value!=='string'||value.length>160)throw Error('Huella inválida.');return value;}
 if(prop==='pinList'||prop==='padList'){if(!Array.isArray(value)||value.length>1024||value.some(v=>typeof v!=='string'||v.length>40))throw Error('Lista de pines inválida.');return value;}
 if(prop==='elements')return validateElements(value);
 if(prop==='contents')return validateContents(value);
 if(prop==='art')return validateArt(value);
 if(prop==='partOf'){if(typeof value!=='string'||!/^[A-Za-z][A-Za-z0-9_]{0,24}$/.test(value))throw Error('Referencia inválida.');return value;}
 if(prop==='hiddenPads'){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>256||Object.entries(value).some(([k,v])=>k.length>16||typeof v!=='string'||v.length>255))throw Error('Pines de alimentación inválidos.');return value;}
 // KiCad's name for a net and for a part's pins, kept so the board gets the names KiCad gives.
 if(prop==='netName'){if(typeof value!=='string'||!value||value.length>255||/[\u0000-\u001f]/.test(value))throw Error('Nombre de red inválido.');return value;}
 if(prop==='symbolFields'){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>64||Object.entries(value).some(([k,v])=>!k||k.length>100||/[\u0000-\u001f]/.test(k)||typeof v!=='string'||v.length>2000))throw Error('Campos del símbolo inválidos.');return value;}
 if(prop==='pinNames'){if(!Array.isArray(value)||value.length>1024||value.some(v=>typeof v!=='string'||v.length>128||/[\u0000-\u001f]/.test(v)))throw Error('Nombres de pines inválidos.');return value;}
 // Terminals that reach their net by name, and parts with no behaviour to simulate.
 if(prop==='netPins'){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>1024||Object.entries(value).some(([k,v])=>!/^\d{1,3}$|^10[01]\d$|^102[0-3]$/.test(k)||typeof v!=='string'||v!==''&&!/^[\p{L}\p{N}_+\-.]{1,24}$/u.test(v)))throw Error('Terminales por nombre de red inválidos.');return value;}
 if(prop==='inert'){if(typeof value!=='boolean')throw Error('Valor inválido.');return value;}
 // Which symbol of KiCad a part without a model is, for the version that learns it.
 if(prop==='origin'){if(!value||typeof value!=='object'||Array.isArray(value)||['lib','name','about'].some(k=>typeof value[k]!=='string'||value[k].length>300||/[\u0000-\u001f]/.test(value[k]))||!Array.isArray(value.types)||value.types.length>1024||value.types.some(t=>typeof t!=='string'||!/^[a-z_]{0,20}$/.test(t)))throw Error('Origen del símbolo inválido.');return value;}
 if(prop==='ncPins'){if(!Array.isArray(value)||value.length>1024||value.some(v=>!Number.isInteger(v)||v<0||v>=1024))throw Error('Pines sin conexión inválidos.');return value;}
 if(prop==='offBoard'){if(typeof value!=='boolean')throw Error('Valor inválido.');return value;}
 if(prop==='fontSize'){if(!Number.isFinite(value)||value<4||value>400)throw Error('Tamaño de texto inválido.');return value;}
 if(prop==='align'){if(!['l','c','r'].includes(value))throw Error('Alineación inválida.');return value;}
 if(prop==='part'){if(typeof value!=='string'||value.length>40)throw Error('Modelo comercial inválido.');return value;}
 if(prop==='text'){if(typeof value!=='string'||value.length>2000)throw Error('La nota admite hasta 2000 caracteres.');return value;}
 if(prop==='port'){if(![0,1,2,3,4].includes(value))throw Error('Lado del terminal inválido.');return value;}
 if(prop.startsWith(ARGUMENT)){if(c.type!=='block'||!c.inside?.variables?.some(v=>ARGUMENT+v.name===prop))throw Error('Ese bloque no tiene ese valor.');if(!Number.isFinite(value))throw Error('El valor debe ser finito.');insideOf({...c,[prop]:value},(q,key,v)=>validateProperty(q,key,v));return value;}
 if(prop==='mirror'){if(typeof value!=='boolean')throw Error('Espejado inválido.');return value;}
 if(prop==='net'){if(typeof value!=='string'||!/^[\p{L}\p{N}_+\-.]{1,24}$/u.test(value))throw Error('Nombre de red inválido: usá letras, números, _ + - o punto.');return value;}
 if(!Number.isFinite(value))throw Error('El valor debe ser finito.');
 if((prop==='value'&&positive.includes(c.type)||['frequency','rail','beta','illumination','referenceLux','gamma','earlyVoltage','saturationCurrent','transconductance'].includes(prop))&&value<=0)throw Error('El valor debe ser mayor que cero.');
 if(['position','duty'].includes(prop)&&(value<0||value>1))throw Error('Ingresá un valor entre 0 y 1.');
 if(['lambda','gbw',...partFields].includes(prop)&&value<0)throw Error('El valor no puede ser negativo.');
 if(['icHeld','bodyDiode'].includes(prop)&&![0,1].includes(value))throw Error(prop+' va de 0 a 1.');if(prop==='tolerance'&&value>100)throw Error('La tolerancia va de 0 a 100 %.');if(prop==='shield'&&!coilShields[value])throw Error('El núcleo de una bobina va de 0 a '+(coilShields.length-1)+'.');if(prop==='temperatureCoefficient'&&Math.abs(value)>1e5)throw Error('El coeficiente de temperatura va de −100000 a 100000 ppm/°C.');
 if(prop==='temperature'&&(value<-40||value>150))throw Error('Usá una temperatura entre −40 y 150 °C.');
 if(prop==='rotation'&&![0,90,180,270].includes(value))throw Error('Orientación inválida.');validateModelProperty(c,prop,value);const next={...c,[prop]:value};if(['relay','relay2','contactor'].includes(next.type)&&next.dropout>next.pickup)throw Error('La liberación debe ser menor o igual a la atracción.');if(next.type==='servo'&&next.maximumPulse<=next.minimumPulse)throw Error('El pulso máximo debe superar al mínimo.');if(next.offVoltage>next.onVoltage)throw Error('La tensión de corte debe ser menor o igual a la de arranque.');if(['hc14','hc132'].includes(next.type)&&next.highThreshold<=next.lowThreshold)throw Error('El umbral superior debe superar al inferior.');if(next.type==='hallswitch'&&next.releaseField>=next.value)throw Error('El campo de liberación debe ser menor que el de atracción.');validateStripParameters(next);return value;
}
export function validateRating(prop,value){if(prop==='color'?typeof value!=='string'||!/^#[0-9a-f]{6}$/i.test(value):!Number.isFinite(value)||value<=0||value>1e12)throw Error('Límite de componente inválido.');return value;}
// The board of an earlier version stays KiCad text, and that of an imported project is its copper.
function validateBoardDocument(pcb){
 const copper=pcb&&typeof pcb==='object'&&pcb.copper?{copper:validateCopper(pcb.copper)}:{};
 if(!pcb||typeof pcb!=='object'||typeof pcb.board!=='string')return copper.copper?{pcb:copper}:{};
 if(pcb.board.length>64e6||!pcb.board.trimStart().startsWith('(kicad_pcb'))throw Error('La placa del proyecto no es válida.');
 return {pcb:{...copper,board:pcb.board,rules:pcb.rules&&typeof pcb.rules==='object'?pcb.rules:undefined,...(typeof pcb.pro==='string'&&pcb.pro.length<4e6?{pro:pcb.pro}:{})}};
}
/** What a block has inside, checked as any circuit is. `depth` says how many blocks it is already in. */
export function validateInside(inside,depth=0){
 if(!inside||typeof inside!=='object'||typeof inside.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(inside.id)||typeof inside.name!=='string'||!inside.name.trim()||inside.name.length>40)throw Error('El archivo contiene un bloque inválido.');
 if(depth>=MOST_DEPTH)throw Error(`Hay bloques dentro de más de ${MOST_DEPTH} bloques.`);
 const {components,wires,variables}=validateProject({version:1,id:'bloque',name:inside.name,components:inside.components,wires:inside.wires,variables:inside.variables},depth+1);
 const ports=portsOf(components,Array.isArray(inside.ports)?inside.ports.filter(p=>typeof p?.name==='string'):[]);if(ports.length>MOST_TERMINALS||ports.some(p=>!PORT_NAME.test(p.name)))throw Error(`Un bloque admite hasta ${MOST_TERMINALS} terminales.`);
 return {id:inside.id,name:inside.name.trim(),ports,components,wires,...(variables?{variables}:{}),...(typeof inside.about==='string'&&inside.about?{about:inside.about.slice(0,300)}:{})};
}
export function validateProject(p,depth=0){
 if(!p||p.version!==1||typeof p.name!=='string'||p.name.length>100||typeof p.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(p.id)||!Array.isArray(p.components)||!Array.isArray(p.wires)||p.components.length>6000||p.wires.length>20000)throw Error('Archivo de proyecto inválido o demasiado grande.');
 const ids=new Set(),refCount=new Map(),insides=new Map();
 for(const c of p.components)if(c)refCount.set(c.ref,(refCount.get(c.ref)||0)+1);
 const components=p.components.map(c=>{if(!c||typeof c.type!=='string'||!Object.hasOwn(byType,c.type)||typeof c.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(c.id)||ids.has(c.id)||!Number.isFinite(c.x)||!Number.isFinite(c.y)||Math.abs(c.x)>100000||Math.abs(c.y)>100000||!Number.isFinite(c.value)||typeof c.ref!=='string'||!/^[A-Za-z][A-Za-z0-9_]{0,24}$/.test(c.ref)||![0,90,180,270].includes(c.rotation)||refCount.get(c.ref)>1)throw Error('El archivo contiene componentes inválidos.');ids.add(c.id);validateProperty(c,'value',c.value);let out={...byType[c.type],id:c.id,ref:c.ref,x:c.x,y:c.y,value:c.value,rotation:c.rotation};if(c.type==='block'){out=dressed(out,insides.get(c.inside)??insides.set(c.inside,validateInside(c.inside,depth)).get(c.inside));for(const {name}of out.inside.variables||[]){const key=ARGUMENT+name;if(c[key]!==undefined){validateProperty(out,key,c[key]);out[key]=c[key];}}}for(const prop of ['frequency','offset','phase','dcValue','position','duty','rail','temperature','beta','illumination','referenceLux','gamma','ic','icLevel','gbw','earlyVoltage','saturationCurrent','transconductance','lambda','net','netName','part','footprint','symbolFields','pinList','padList','origin','pinNames','partOf','hiddenPads','offBoard','ncPins','netPins','port','inert','elements','contents','fontSize','align','expression','points','text','mirror','temperatureCoefficient',...partFields,...Object.keys(modelDefinitions[c.type]?.fields||{})])if(c[prop]!==undefined){validateProperty(c,prop,c[prop]);out[prop]=c[prop];}if(c.art&&c.type!=='block')out.art=validateArt(c.art);Object.assign(out,validateFirmwareData(c));validateProperty(out,'rotation',out.rotation);if(c.labelOffset){if(!Number.isFinite(c.labelOffset.x)||!Number.isFinite(c.labelOffset.y)||Math.abs(c.labelOffset.x)>100000||Math.abs(c.labelOffset.y)>100000)throw Error('Posición de etiqueta inválida');out.labelOffset={x:c.labelOffset.x,y:c.labelOffset.y};}if(c.ratings){out.ratings={};for(const prop of Object.keys(ratingDefaults(c.type))){const value=c.ratings[prop];if(value===undefined)continue;validateRating(prop,value);out.ratings[prop]=value;}}const formulas=normalizeFormulas(c.formulas);if(formulas)out.formulas=formulas;return out;});
 const wires=p.wires.map(w=>{if(!w||typeof w.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(w.id)||ids.has(w.id)||!Array.isArray(w.points)||w.points.length<2||w.points.length>1000||w.points.some(q=>!Number.isFinite(q.x)||!Number.isFinite(q.y)||Math.abs(q.x)>100000||Math.abs(q.y)>100000)||w.points.some((q,i)=>i>0&&q.x!==w.points[i-1].x&&q.y!==w.points[i-1].y))throw Error('El archivo contiene conexiones inválidas.');ids.add(w.id);if(w.maxCurrent!==undefined&&(!Number.isFinite(w.maxCurrent)||w.maxCurrent<=0))throw Error('Corriente de cable inválida');return {id:w.id,...(w.maxCurrent?{maxCurrent:w.maxCurrent}:{}),...(w.cable?{cable:validateCable(w.cable)}:{}),points:w.points.map(p=>({x:p.x,y:p.y}))};});
 if(!depth&&insides.size&&partCount(components)>6000)throw Error('El proyecto tiene demasiadas partes dentro de sus bloques.');
 const variables=normalizeVariables(p.variables);
 return valued({version:1,id:p.id,name:p.name,description:typeof p.description==='string'?p.description.slice(0,500):'',components,wires,...(p.simulation&&typeof p.simulation==='object'?{simulation:normalizeSimulation(p.simulation)}:{} ),...(Array.isArray(p.pages)&&p.pages.length?{pages:validatePages(p.pages)}:{}),...(variables.length?{variables}:{}),...validateBoardDocument(p.pcb)});
}
// The formulas of a file say what each value is. One that cannot be worked out leaves the number that came with it.
function valued(project){
 if(!project.components.some(c=>c.formulas))return project;
 const {project:next,values}=applyVariables(project,{check:(c,key,v)=>validateProperty(c,key,v)});
 for(const c of next.components)for(const [key,formula]of Object.entries(c.formulas||{}))try{validateProperty(c,key,formulaValue(key,formula,values));}catch{delete c.formulas[key];if(!Object.keys(c.formulas).length)delete c.formulas;}
 return next;
}
