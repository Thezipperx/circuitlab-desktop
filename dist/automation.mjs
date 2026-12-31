// Commands for an assistant or a script. Each one does what a control of the interface
// does, through the same code, and names that control in `ui`; a command whose control
// does not exist says so in `gap`, so the list doubles as an inventory of what the
// editor can and cannot do. Arguments and results are plain JSON, and answers are short:
// whoever reads them has little room.
import {simulate,topology,checkCircuit} from './engine.mjs';
import {netlist,leftOut} from './spice-export.mjs';
import {idealWires,validateCable,cableModel,defaultTrack,trackLimit,TRACK} from './cables.mjs';
import {readLength,readSmall} from './cable-ui.mjs';
import {boardNotes} from './board-link.mjs';
import {strength,lowest,LIMITS} from './emission.mjs';
import {adviseCircuit} from './part-advice.mjs';
import {samplingPlan,LONGEST} from './sampling.mjs';
import {calculateTimed,TimedTrace,actionProblem,changeable,marksOf,movedParts,wholeCapture,MOST_ACTIONS} from './timed-run.mjs';
import {TEMPERATURE_TARGET,sweepTargets,stimulusSources,runAnalysis,realTopology} from './analysis.mjs';
import {validateProject} from './project.mjs';
import {normalizeSimulation} from './settings.mjs';
import {parseValue} from './catalog.mjs';
import {allExamples,findExamples,openExample} from './examples-ui.mjs';
import {importNetlist} from './spice-import.mjs';
import {boardSpecs,sleepName} from './mcu-board.mjs';
import {clockOf,compileProgram,imageOf,languageOf,languageOfFile,languages,languagesOf} from './firmware-languages.mjs';
import {writeHex} from './avr/hex.mjs';
import {listing} from './avr/disassembler.mjs';
import {chipOf} from './avr/chips.mjs';
import {buildProject,describeParts,addParts,connectPins,disconnectPins,removeParts,movePart,renamePart,setFields,setVariables,defineBlocks,describeBlocks,editable,defaults,describeType,searchTypes,netNames,netLabels,longPrograms} from './circuit-builder.mjs';
import {lawInputs} from './parts.mjs';
import {fidelityLevels,levelOf} from './fidelity.mjs';
const FIDELITY=['accuracy','heating','typical','cables'];
import {terminalNames,terminalKey} from './terminals.mjs';
import {findSignals,listSignals,valueAt,report,tidy} from './signal-report.mjs';
import {materialGroups,materialsCSV} from './materials.mjs';
import {PROTOCOLS,LINES,DECODER,normalizeDecoder,decode,decodedRows,textOfLane} from './protocols.mjs';
import {findBuses,busLines} from './bus-finder.mjs';
import {followed} from './trail.mjs';
import {ARGUMENT,blocksIn,isBlock,withBlocks} from './blocks.mjs';
import {makeBlock,openBlock,enterBlock,leaveBlock,trailOf,holdsItself,wholeOf} from './block-edits.mjs';
import {VARIABLE_TARGET,solveVariables,variablesOf,usedBy} from './variables.mjs';
import {choiceSignal,signalValues} from './net-ui.mjs';

export const AUTOMATION_VERSION=3;

const fail=text=>{throw Error(text);};
let editor=null;
const page=()=>editor||fail('El editor no está listo.');
const current=()=>page().project();
/** A quantity as a number or as it is written on a part: 0.005, "5m", "4k7". */
const num=(v,name,{min=-1e12,max=1e12}={})=>{let n=v;if(typeof v==='string'){try{n=parseValue(v);}catch{n=NaN;}}if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)fail(`${name} debe ser un número entre ${min} y ${max}.`);return n;};
const whole=(v,name,range)=>{const n=num(v,name,range);return Number.isInteger(n)?n:fail(`${name} debe ser un número entero.`);};
/** What is asked for with yes or no: a text such as "false" is neither. */
const flag=(v,name)=>v===undefined||typeof v==='boolean'?v:fail(`${name} debe ser true o false.`);
const list=(v,name)=>{if(v===undefined)return undefined;if(!Array.isArray(v)||v.some(x=>typeof x!=='string'))fail(`${name} debe ser una lista de textos.`);return v;};
const drawing=new Set(['note','netlabel','ground']);
const partsOf=project=>project.components.filter(c=>!drawing.has(c.type));
/** Which sheet is meant by a name or a number. */
const sheetAt=(p,sheet)=>{const i=(p.pages||[]).findIndex((s,i)=>s.name===sheet||String(i+1)===String(sheet));return i>=0?i:fail(`No existe la hoja ${sheet}. Hay: ${(p.pages||[]).map(s=>s.name).join(', ')||'una sola, sin nombre'}.`);};
const byRef=(project,ref)=>partsOf(project).find(c=>c.ref===ref)||fail(`No hay ninguna parte ${ref} en el esquema.`);

const commands={};
const define=(name,spec)=>{commands[name]={name,params:{},...spec};};

// ---- application and project ----------------------------------------------------------------
define('help',{summary:'Lista los comandos con sus parámetros y el control de la interfaz que hace lo mismo.',ui:'Ayuda',params:{name:'un comando · opcional'},
 run:({name}={})=>name?describe(commands[name]||fail(`No existe el comando ${name}.`)):commandList()});
define('app.info',{summary:'Estado: proyecto abierto, cantidad de partes, última simulación y cálculo en curso.',ui:'Barra de estado',
 run:()=>{const p=current(),r=page().result?.(),busy=page().status?.()||null;return {automation:AUTOMATION_VERSION,project:{name:p.name,components:p.components.length,parts:partsOf(p).length,wires:p.wires.length,sheets:p.pages?.map(s=>s.name)||[],...(page().file?.()?{file:page().file()}:{})},simulation:r?{mode:r.mode,time:tidy(r.series.at(-1).time),samples:r.series.length,warnings:r.warnings}:null,...(busy?{running:busy}:{})};}});
define('project.new',{summary:'Empieza un circuito vacío. El que estaba abierto queda en Proyectos.',ui:'Archivo → Nuevo circuito',params:{name:'nombre · opcional'},
 run:({name}={})=>{page().load(validateProject({version:1,id:crypto.randomUUID(),name:String(name||'Circuito sin título').slice(0,100),description:'',components:[],wires:[]}));return {project:current().name};}});
define('project.build',{summary:'Arma y dibuja un circuito a partir de sus partes y de la red de cada terminal. Ubica las partes y traza los cables solo.',ui:null,gap:'La interfaz arma el circuito a mano, pieza por pieza.',
 params:{name:'nombre',parts:'[{ref, type, value, pins, part?, sheet?, …}]. pins: la red de cada terminal, como lista en orden (["IN","OUT"]) o por nombre ({"B":"X","C":"VCC"}). GND es la tierra; una red que empieza con _ no lleva etiqueta. value acepta 4700 o "4k7". part pone un modelo comercial y sheet reparte en hojas. elements y terminals, como los da project.describe, arman una pieza con sus propios elementos internos, por ejemplo un shunt de cuatro terminales. Los tipos y sus terminales están en library.search',description:'texto · opcional',simulation:'{duration, steps, …} · opcional',variables:'{nombre: valor} · opcional, como en project.variables. En las partes se usan entre llaves: value:"{2*Rload}"',blocks:'{nombre: {parts, terminals, variables?}} · opcional: componentes propios que se usan en parts con type "block" y block:"nombre". terminals es la lista de redes de adentro que salen, o {red: "izquierda" | "derecha" | "arriba" | "abajo"}; values:{R:"2k"} cambia sus variables en una copia'},
 run:({name,parts,description,simulation,variables,blocks}={})=>{const {project,byName}=buildProject({name,parts,description,simulation,variables,blocks,known:shelf()});page().load(project);return built(byName);}});
/** What was drawn, and what a person would see in the Problems tab. */
function built(byName=[]){
 const p=current(),nets=listSignals(p).nets.filter(n=>!n.includes('.')),issues=checkCircuit(p).filter(i=>i.level!=='info').map(i=>i.message);
 return {project:p.name,parts:partsOf(p).length,wires:p.wires.length,nets:nets.slice(0,40),...(p.pages?.length?{sheets:p.pages.map(s=>s.name)}:{}),problems:issues.slice(0,12),...(issues.length>12?{moreProblems:issues.length-12}:{}),...(byName.length?{joinedByName:byName}:{})};
}
const LONG=250;
define('project.describe',{summary:'El circuito abierto en palabras: cada parte con su valor y la red de cada terminal, en el formato de project.build. De uno grande con varias hojas, da la lista de hojas para pedirlas de a una.',ui:'Esquema',params:{refs:'lista de referencias · opcional',sheet:'nombre o número de una hoja · opcional',programs:'true trae también los programas largos de las placas · opcional'},
 run:({refs,sheet,programs}={})=>{
  flag(programs,'programs');const p=current(),all=partsOf(p),within=s=>all.filter(c=>c.x>=s.x&&c.x<=s.x+s.w&&c.y>=s.y&&c.y<=s.y+s.h),page=sheet===undefined?null:p.pages[sheetAt(p,sheet)],entire=!list(refs,'refs')&&!page;if(refs)for(const r of refs)byRef(p,r);
  const wanted=refs||page&&within(page).map(c=>c.ref),cables=p.wires.filter(w=>w.cable).length,sheets=entire&&p.pages?.length>1?p.pages.map(s=>({name:s.name,parts:within(s).length})):null,skip=sheets&&all.length>LONG;
  const long=programs||skip?[]:longPrograms(p).filter(b=>!wanted||wanted.includes(b.ref));
  return {name:p.name,...(p.description&&entire?{description:p.description}:{}),...(p.variables?.length&&entire?{variables:Object.fromEntries(p.variables.map(v=>[v.name,v.text]))}:{}),...(p.host?{inside:trailOf(p).join(' › ')}:{}),...(p.components.some(isBlock)?{blocks:describeBlocks(p)}:{}),...(cables?{realCables:cables}:{}),...(page?{sheet:page.name}:{}),...(sheets?{sheets}:{}),...(skip?{note:`Son ${all.length} partes: pedí una hoja con sheet, o partes con refs.`}:{parts:describeParts(p,wanted||undefined,{programs}),...(long.length?{note:`No va el programa de ${long.map(b=>`${b.ref} (${b.lines} ${b.lines===1?'línea':'líneas'})`).join(', ')}, por largo: pedilo con programs:true o con firmware.get.`}:{})})};
 }});
define('project.get',{summary:'Devuelve el circuito abierto en el formato JSON de CircuitLab Studio, con el dibujo. Es largo: para leer el circuito conviene project.describe.',ui:'Exportar → Archivo',run:()=>JSON.parse(JSON.stringify(page().document?.()??current()))});
define('project.load',{summary:'Abre un circuito en el formato JSON de CircuitLab Studio, por ejemplo uno armado por un programa.',ui:'Archivo → Abrir',params:{project:'{version:1, id, name, components, wires}'},
 run:({project}={})=>{const p=validateProject(project);page().load(project.pcb?project:p);return {project:p.name,components:p.components.length,wires:p.wires.length};}});
define('project.importKicad',{summary:'Abre un esquema de KiCad ya leído. La hoja principal va primero. Para abrirlo desde su archivo, file.open.',ui:'Archivo → Abrir esquema de KiCad',params:{bundle:'{name, sheets:[{name,text}]}; el name de cada hoja lleva su carpeta desde la principal, como sub/canal.kicad_sch'},
 run:async({bundle}={})=>{
  if(!bundle||typeof bundle!=='object'||!Array.isArray(bundle.sheets))fail('bundle debe traer name y sheets.');
  const summary=await page().kicad.importBundle(bundle),p=current();
  return {project:p.name,components:p.components.length,pages:p.pages?.length||1,...summary};
 }});
define('project.importSpice',{summary:'Abre un circuito a partir del texto de una netlist SPICE, y lo dibuja.',ui:'Proyectos → Importar netlist SPICE',params:{text:'la netlist',name:'nombre · opcional'},
 run:({text,name}={})=>{if(typeof text!=='string'||text.length>5e5)fail('text debe ser una netlist de hasta 500 kB.');const {project,skipped,notes}=importNetlist(text,String(name||'Netlist importada').slice(0,100));page().load(project);return {...built(),...(skipped.length?{skipped}:{}),...(notes.length?{notes:notes.slice(0,30)}:{})};}});
define('project.examples',{summary:'Busca entre los circuitos de ejemplo, incluidos los grandes.',ui:'Ejemplos',params:{text:'palabras, como "buck" o "555 led" · opcional',category:'categoría · opcional',limit:'cantidad · por defecto 25'},
 run:({text='',category='',limit=25}={})=>{const found=findExamples(String(text),String(category)),most=whole(limit,'limit',{min:1,max:1000});return {total:found.length,...(text||category?{}:{categories:[...new Set(allExamples.map(e=>e.category))]}),examples:found.slice(0,most).map(({id,name,description,category,large,time})=>({id,name,...(text||category?{description}:{}),category,...(large?{large:true,takes:time}:{})}))};}});
define('project.example',{summary:'Abre un circuito de ejemplo, también los grandes.',ui:'Ejemplos',params:{id:'identificador de project.examples'},
 run:async({id}={})=>{if(!allExamples.some(e=>e.id===id))fail(`No existe el ejemplo ${id}. Buscalo con project.examples.`);const p=await openExample(id);page().load(p);return {project:p.name,description:p.description,parts:partsOf(p).length};}});

// ---- library --------------------------------------------------------------------------------
define('library.search',{summary:'Busca tipos de componente por nombre o función, con sus terminales en orden.',ui:'Panel Componentes',params:{text:'palabras, como "comparador" o "74hc595"',category:'Pasivos, Fuentes, Semiconductores, Analógicos, Control, Digitales, Instrumentos, Microcontroladores, Electromecánica, Sensores, Válvulas, Conversores, Memorias, Otros · opcional',limit:'cantidad · por defecto 20'},
 run:({text='',category,limit=20}={})=>{const found=searchTypes(String(text),category);return {total:found.length,types:found.slice(0,whole(limit,'limit',{min:1,max:400}))};}});
define('library.describe',{summary:'Todo lo que hace falta para usar un tipo: terminales, propiedades con sus límites y piezas comerciales.',ui:'Panel Componentes → Detalles',params:{type:'tipo, o lista de tipos'},
 run:({type}={})=>Array.isArray(type)?type.map(describeType):describeType(type)});

// ---- schematic ------------------------------------------------------------------------------
define('schematic.parts',{summary:'Partes del esquema con su tipo, su valor y si tienen modelo de simulación.',ui:'Esquema y panel Propiedades',params:{refs:'lista de referencias · opcional',limit:'cantidad máxima · opcional'},
 run:({refs,limit=100000}={})=>{
  list(refs,'refs');const parts=partsOf(current()).filter(c=>!refs||refs.includes(c.ref));
  return {total:parts.length,parts:parts.slice(0,whole(limit,'limit',{min:1})).map(c=>({ref:c.ref,type:c.type,value:tidy(c.value),...(c.name?{name:c.name}:{}),...(c.part?{part:c.part}:{}),simulated:c.type!=='kicadpart'}))};
 }});
define('schematic.properties',{summary:'Propiedades de una parte que se pueden cambiar con schematic.set.',ui:'Panel Propiedades',params:{ref:'referencia'},
 run:({ref}={})=>{const c=byRef(current(),ref);return {ref:c.ref,type:c.type,terminals:terminalNames(c),values:Object.fromEntries(editable(c).filter(k=>c[k]!==undefined||!(lawInputs[c.type]||[]).some(([law])=>law===k)).map(k=>[k,c[k]??defaults(c)[k]??0])),...(c.formulas?{formulas:c.formulas}:{}),...(c.part?{part:c.part}:{}),...(c.ratings?{ratings:c.ratings}:{})};}});
define('project.variables',{summary:'Variables del proyecto: un nombre para un valor que comparten varias partes. En una parte se usan entre llaves, como value:"{2*Rload}", y se pueden barrer por su nombre. Sin set, las lista. Se puede deshacer.',ui:'Panel Propiedades, sin nada seleccionado',params:{set:'{nombre: valor}: agrega o cambia; el valor es un número o una cuenta con otras, como "2*Rload", y null elimina · opcional'},
 run:({set}={})=>{
  if(set!==undefined){const next=setVariables(current(),set);page().replace(next,{});}
  const p=current(),{values,errors}=solveVariables(p.variables);return {variables:(p.variables||[]).map(v=>({name:v.name,text:v.text,...(errors[v.name]?{error:errors[v.name]}:{value:values[v.name]}),usedBy:usedBy(p,v.name).map(c=>c.ref)}))};
 }});
/** What a command changes in its place is tried on a copy first: it never leaves a circuit that could not be saved. */
function edit(change){const trial=structuredClone(current());change(trial);validateProject(trial);page().edit(()=>change(current()));}
define('schematic.set',{summary:'Cambia valores de una parte, su pieza comercial (part) o sus límites (ratings). Con parts, los de varias a la vez. Se puede deshacer.',ui:'Panel Propiedades',params:{ref:'referencia',values:'{propiedad: valor}, por ejemplo {"value":"4k7"} o {"part":"2N3904"}',parts:'{referencia: {propiedad: valor}, …} · en lugar de ref y values'},
 run:({ref,values,parts}={})=>{
  const project=current(),wanted=parts??{[ref]:values};if(!wanted||typeof wanted!=='object'||!Object.keys(wanted).length)fail('Hace falta ref y values, o parts.');
  const next=new Map();for(const [r,v]of Object.entries(wanted)){const c=byRef(project,r);if(!v||typeof v!=='object'||!Object.keys(v).length)fail('values debe traer al menos una propiedad.');try{next.set(c.id,setFields(c,v,variablesOf(project)));}catch(error){fail(`${r} ${error.message}`);}}
  edit(p=>{for(const [id,c]of next){const target=p.components.find(o=>o.id===id);for(const key of Object.keys(target))if(!(key in c))delete target[key];Object.assign(target,c);}});
  const said=(r,v)=>Object.fromEntries(Object.keys(v).map(k=>[k,k==='firmware'?'cargado':k==='language'?languageOf(next.get(byRef(current(),r).id)):next.get(byRef(current(),r).id)[k]]));
  return parts?{changed:Object.fromEntries(Object.entries(parts).map(([r,v])=>[r,said(r,v)]))}:{ref,values:said(ref,values)};
 }});
/** Puts the circuit that an edit gives in the place of the current one, as one step of the history. */
function change(edit,view){const {project,...rest}=edit(current());if(project!==current())page().replace(project,view);return rest;}
define('schematic.add',{summary:'Agrega partes al circuito abierto, junto a lo que conectan, y traza sus cables. Se puede deshacer.',ui:'Panel Componentes y herramienta Conectar',params:{parts:'como en project.build. En pins, una red puede ser un nombre o un terminal que ya está, como "R1.2". Con at:[x,y] se fija el lugar; type "note" con text agrega una nota',blocks:'componentes propios nuevos, como en project.build · opcional'},
 run:({parts,blocks}={})=>{const {refs}=change(p=>{const known=[...blocksIn(wholeOf(p).components).values(),...shelf()],all=[...(blocks===undefined?[]:defineBlocks(blocks,known)),...known];if(all.some(b=>(parts||[]).some(s=>s?.type==='block'&&s.block===b.name)&&holdsItself(p,b)))fail('Un bloque no puede ir adentro de sí mismo.');return addParts(p,parts,all);},{show:true});return {added:refs,...problems()};}});
define('schematic.connect',{summary:'Une terminales con un cable, o con una red si se da net. Se puede deshacer.',ui:'Herramienta Conectar (W)',params:{pins:'lista de terminales, como ["R1.2","U1.OUT"]',net:'nombre de red o terminal · opcional'},
 run:({pins,net}={})=>{const r=change(p=>connectPins(p,list(pins,'pins')||fail('Falta pins.'),net));return {net:r.net,...(r.alsoCalled?{alsoCalled:r.alsoCalled}:{}),...(r.already?{already:true}:{}),...problems()};}});
define('schematic.disconnect',{summary:'Suelta terminales de su red; lo demás de la red sigue unido. Se puede deshacer.',ui:'Eliminar un cable (Supr)',params:{pins:'lista de terminales, como ["R1.2"]'},
 run:({pins}={})=>{if(!list(pins,'pins')?.length)fail('Falta pins.');change(p=>disconnectPins(p,pins));return {released:pins,...problems()};}});
define('schematic.remove',{summary:'Quita partes con los cables que solo iban a ellas. Se puede deshacer.',ui:'Eliminar (Supr)',params:{refs:'lista de referencias'},
 run:({refs}={})=>{if(!list(refs,'refs')?.length)fail('Falta refs.');change(p=>removeParts(p,refs));return {removed:refs,...problems()};}});
define('schematic.move',{summary:'Mueve o gira una parte con sus cables. Se puede deshacer.',ui:'Arrastrar en el esquema · Rotar (R) · Espejar',params:{ref:'referencia',x:'posición · opcional',y:'posición · opcional',rotation:'0, 90, 180 o 270 · opcional',mirror:'true o false · opcional'},
 run:({ref,...to}={})=>{change(p=>movePart(p,ref,to));const c=current().components.find(c=>c.ref===ref);return {ref,x:c.x,y:c.y,rotation:c.rotation,...(c.mirror?{mirror:true}:{})};}});
define('schematic.rename',{summary:'Cambia la referencia de una parte. Se puede deshacer.',ui:'Panel Propiedades → Referencia',params:{ref:'referencia',to:'referencia nueva'},
 run:({ref,to}={})=>{change(p=>renamePart(p,ref,to));return {ref:to};}});
const shelf=()=>page().blocks?.shelf?.()||[],blockOf=ref=>{const c=byRef(current(),ref);return isBlock(c)?c:fail(`${ref} no es un bloque.`);};
define('blocks.list',{summary:'Bloques del circuito, con lo que tienen adentro, y los guardados en Mis bloques. Los dos se usan en schematic.add y project.build con type "block" y block:"nombre".',ui:'Componentes → Mis bloques',
 run:()=>({project:describeBlocks(wholeOf(current())),saved:shelf().map(b=>({name:b.name,terminals:b.ports.map(p=>p.name),...(b.variables?{variables:Object.fromEntries(b.variables.map(v=>[v.name,v.text]))}:{})}))})});
define('blocks.make',{summary:'Convierte partes del circuito en un bloque: un componente propio, con lo que las une al resto como terminales. Se puede deshacer.',ui:'Seleccionar y Convertir en bloque (Ctrl+G)',params:{refs:'lista de referencias',name:'nombre del bloque',terminals:'{nombre dado: nombre nuevo} para cambiar los de sus terminales · opcional',save:'true lo guarda también en Mis bloques · opcional'},
 run:({refs,name,terminals,save}={})=>{
  flag(save,'save');const p=current(),ids=new Set((list(refs,'refs')||fail('Falta refs.')).map(r=>byRef(p,r).id));let made=makeBlock(p,ids,{name});
  if(terminals!==undefined){if(!terminals||typeof terminals!=='object')fail('terminals debe ser {nombre dado: nombre nuevo}.');const wrong=Object.keys(terminals).filter(t=>!made.inside.ports.some(q=>q.name===t));if(wrong.length)fail(`El bloque no tiene el terminal ${wrong[0]}. Tiene: ${made.inside.ports.map(q=>q.name).join(', ')}.`);made=makeBlock(p,ids,{name,ports:made.inside.ports.map(q=>({name:terminals[q.name]??q.name,side:q.side}))});}
  page().replace(made.project,{show:true});if(save)page().blocks?.keep?.(made.inside);const c=current().components.find(q=>q.id===made.id);return {ref:c.ref,block:made.inside.name,terminals:made.inside.ports.map(q=>q.name),...problems()};
 }});
define('blocks.open',{summary:'Abre un bloque por dentro: desde ahí, los comandos trabajan sobre su circuito, y lo que se cambie vale para todas sus copias. Para volver, blocks.close.',ui:'Doble clic en un bloque',params:{ref:'referencia del bloque'},
 run:({ref}={})=>{page().enter(enterBlock(current(),blockOf(ref).id));return {inside:trailOf(current()).join(' › ')};}});
define('blocks.close',{summary:'Vuelve del bloque abierto al circuito que lo tiene.',ui:'Volver al circuito',
 run:()=>{const p=current();if(!p.host)fail('No hay ningún bloque abierto.');page().enter(leaveBlock(p),p.host.block);return {project:current().name,...problems()};}});
define('blocks.apart',{summary:'Desarma un bloque: sus partes vuelven al esquema, unidas a lo mismo. Se puede deshacer.',ui:'Desarmar, en Propiedades del bloque',params:{ref:'referencia del bloque'},
 run:({ref}={})=>{const {project,ids}=openBlock(current(),blockOf(ref).id);page().replace(project,{show:true});return {parts:current().components.filter(c=>ids.has(c.id)&&!drawing.has(c.type)).map(c=>c.ref),...problems()};}});
const problems=()=>{const p=current();if(!p.components.length)return {};const found=checkCircuit(p).filter(i=>i.level!=='info').map(i=>i.message);return found.length?{problems:found.slice(0,8)}:{};};
define('schematic.netlist',{summary:'Redes del esquema con los terminales que une cada una.',ui:'Resaltar una red con un clic en su cable',params:{refs:'solo redes que tocan estas partes · opcional',limit:'cantidad máxima de redes · opcional'},
 run:({refs,limit=100000}={})=>{
  list(refs,'refs');
  const p=idealWires(current());if(!partsOf(p).length)return {total:0,nets:[]};const top=topology(p),names=netNames(p,top),labels=[...netLabels(p,top)],nets=new Map();
  for(const c of partsOf(p))top.cp[c.id].forEach((node,i)=>{if(!nets.has(node)){const name=names.get(node),others=labels.filter(([said,n])=>n===node&&said!==name).map(([said])=>said);nets.set(node,{name,...(others.length?{alsoCalled:others}:{}),pins:[]});}nets.get(node).pins.push(`${c.partOf||c.ref}.${c.padList?.[i]||terminalKey(c,i,top.cp[c.id])}`);});
  const all=[...nets.values()].filter(n=>!refs||n.pins.some(q=>refs.includes(q.slice(0,q.indexOf('.')))));
  return {total:all.length,nets:all.slice(0,whole(limit,'limit',{min:1}))};
 }});
define('schematic.cable',{summary:'Convierte cables del dibujo en cables reales o en pistas de placa, con su resistencia, o los vuelve ideales. Se puede deshacer.',ui:'Panel Propiedades de un cable',params:{wires:'números de cable, como los nombra la interfaz · por defecto todos',length:'metros, o "40 cm"',section:'mm² de un cable suelto',kind:'0 suelto, 1 trenzado, 2 blindado · opcional',width:'ancho de una pista: "10 mil" o "0.25 mm"; un número son mils · la vuelve pista',thickness:'grosor del cobre: "0.035 mm", "35 µm" o "1 oz"; un número son mm · por defecto 0.035',height:'mm hasta el plano de masa, 0 si no hay · opcional',fast:'true agrega inductancia y capacidad · opcional',ideal:'true los vuelve ideales · opcional'},
 run:({wires,length,section,kind,width,thickness,height,fast,ideal}={})=>{
  flag(fast,'fast');flag(ideal,'ideal');
  if(wires!==undefined&&!Array.isArray(wires))fail('wires debe ser una lista de números.');
  const p=current(),all=p.wires.map((_,i)=>i+1),chosen=wires?.map(Number)??all;for(const n of chosen)if(!all.includes(n))fail(`No existe el cable ${n}: hay ${all.length}.`);
  const track=width!==undefined||thickness!==undefined||height!==undefined;if(track&&(section!==undefined||kind!==undefined))fail('Una pista tiene width y thickness, y no section ni kind.');
  const size=(v,unit)=>v===undefined?undefined:readSmall(v,unit),long=typeof length==='string'?readLength(length):length,cable=ideal?null:validateCable(track?{kind:TRACK,length:long??defaultTrack.length,width:size(width,'mil'),thickness:size(thickness),height:size(height),fast}:{length:long,section,kind,fast});
  edit(p=>{for(const n of chosen){const w=p.wires[n-1];if(cable)w.cable={...cable};else delete w.cable;}});
  return {wires:chosen.length,...(cable?{cable,resistance:tidy(cableModel(cable).resistance),limit:tidy(cableModel(cable).limit)}:{})};
 }});
define('schematic.check',{summary:'Revisa el circuito: terminales sueltos, falta de GND y partes sin modelo.',ui:'Pestaña Problemas',run:()=>checkCircuit(current())});
define('schematic.signals',{summary:'Señales que se pueden medir, fuentes que sirven de estímulo y parámetros que se pueden barrer.',ui:'Análisis → Señales',
 run:()=>{const p=current(),refOf=id=>p.components.find(c=>c.id===id)?.ref,{nets,parts}=listSignals(p);return {signals:nets.map(n=>`V(${n})`),parts,note:'De cada parte: V(R1), I(R1) y P(R1). De cualquier terminal: V(U1.OUT). Entre dos puntos: V(A,B).',sources:stimulusSources(p).map(c=>c.ref),targets:sweepTargets(p).map(t=>refOf(t.component)?`${refOf(t.component)}.${t.property.replace(ARGUMENT,'')}`:t.component===VARIABLE_TARGET?t.property:'temperatura')};}});
define('schematic.materials',{summary:'Lista de materiales: piezas iguales juntas, con su valor y sus referencias.',ui:'Lista de materiales',params:{format:'lista | csv · por defecto lista'},
 run:({format='lista'}={})=>format==='csv'?{text:materialsCSV(current())}:{materials:materialGroups(current()).map(({name,value,refs})=>({name,value,refs,quantity:refs.length}))}});
define('schematic.spice',{summary:'Devuelve el circuito como netlist SPICE.',ui:'Exportar → Netlist SPICE',run:()=>{const missing=leftOut(current());return {text:netlist(current()),...(missing.length?{notExported:missing}:{})};}});
define('edit.undo',{summary:'Deshace los últimos cambios.',ui:'Edición → Deshacer (Ctrl+Z)',params:{steps:'cantidad · por defecto 1'},run:({steps=1}={})=>({undone:page().undo?.(whole(steps,'steps',{min:1,max:80}))??0,project:current().name})});
define('edit.redo',{summary:'Rehace lo deshecho.',ui:'Edición → Rehacer (Ctrl+Y)',params:{steps:'cantidad · por defecto 1'},run:({steps=1}={})=>({redone:page().redo?.(whole(steps,'steps',{min:1,max:80}))??0,project:current().name})});

// ---- programs of the boards -----------------------------------------------------------------
const boardOf=ref=>{const c=byRef(current(),ref);return boardSpecs[c.type]?c:fail(`${ref} no lleva programa: solo las placas y los microcontroladores.`);};
const someLines=(text,from,lines)=>{if(from===undefined&&lines===undefined)return {text};const all=text.split('\n'),first=from===undefined?1:whole(from,'from',{min:1,max:all.length}),count=lines===undefined?all.length:whole(lines,'lines',{min:1});return {from:first,to:Math.min(all.length,first+count-1),total:all.length,text:all.slice(first-1,first-1+count).join('\n')};};
define('firmware.get',{summary:'Devuelve el programa de una placa, su lenguaje y lo que recibe por el puerto serie.',ui:'Código',params:{ref:'referencia de la placa',from:'primera línea, para leer de a partes uno largo · opcional',lines:'cantidad de líneas · opcional'},run:({ref,from,lines}={})=>{const c=boardOf(ref),{text,...part}=someLines(c.firmware||'',from,lines),own=languagesOf(c.type);return {ref,board:c.type,language:languageOf(c),...(own.length>1?{languages:own}:{}),...(clockOf(c)?{clock:clockOf(c)}:{}),...part,source:text,...(c.serialInput?{serialInput:c.serialInput}:{}),...(c.libraries?.length?{libraries:c.libraries.map(l=>l.name)}:{})};}});
define('firmware.set',{summary:'Comprueba un programa y lo carga en una placa: un sketch de Arduino, C con los registros del chip (AVR) con ESP-IDF (ESP32) o con el SDK de la Pico, ensamblador AVR o un .hex. Si tiene un error, dice en qué línea y no cambia nada.',ui:'Código → Programar',
 params:{ref:'referencia de la placa',source:'el programa; sin él, language trae su ejemplo',language:Object.keys(languages).join(' | ')+' · por defecto el que ya tiene la placa. Un sketch también puede usar registros e ISR()',file:'nombre del archivo del que sale: su extensión dice el lenguaje · opcional',clock:'Hz, el reloj de un AVR · opcional',serialInput:'texto que recibirá por el puerto serie · opcional'},
 run:({ref,source,language,file,clock,serialInput}={})=>{
  const c=boardOf(ref),own=languagesOf(c.type);if([source,language,clock,serialInput].every(v=>v===undefined))fail('Falta source.');if(source===null&&language===undefined)fail(`Falta source: el programa de ${ref} sigue como estaba. El ejemplo de un lenguaje se pide con language.`);if(clock!==undefined&&!clockOf(c))fail(`${ref} no tiene un reloj para elegir: es de las placas AVR.`);
  const chosen=language??(file!==undefined&&source!==undefined?languageOfFile(String(file),String(source)):undefined);if(chosen!==undefined&&!own.includes(chosen))fail(`${ref} no se programa en ${chosen}: ${own.join(', ')}.`);
  const next=setFields(c,{...(clock!==undefined?{clock}:{}),...(chosen!==undefined?{language:chosen}:{}),...(source!==undefined?{firmware:source}:{}),...(serialInput!==undefined?{serialInput}:{})}),p=compileProgram(next);edit(p=>{const at=p.components.find(o=>o.id===c.id);Object.assign(at,next);if(next.language===undefined)delete at.language;});
  return {ref,language:languageOf(next),lines:next.firmware.split('\n').length,...(p.size?{size:p.size}:{}),...(p.ram!==undefined?{ram:p.ram}:{}),...(p.onChip?{note:'Usa registros: corre sobre el chip, con sus ciclos.'}:{}),...(p.warnings?.length?{warnings:p.warnings.map(w=>typeof w==='object'?`Línea ${w.line}: ${w.text}`:w)}:{}),loaded:true};
 }});
define('firmware.listing',{summary:'Las instrucciones de un programa en ensamblador o compilado, con su dirección, sus palabras y el nombre de los registros. En hex, el archivo para programar un chip de verdad.',ui:'Código → Instrucciones del programa y Exportar .hex',params:{ref:'referencia de la placa',format:'lista | hex · por defecto lista',from:'primera línea · opcional',lines:'cantidad de líneas · opcional'},
 run:({ref,format='lista',from,lines}={})=>{const c=boardOf(ref),language=languageOf(c);if(!['asm','hex'].includes(language))fail(`El programa de ${ref} está en ${languages[language].name(c.type)}: solo tienen instrucciones a la vista los que están en ensamblador o compilados.`);if(!['lista','hex'].includes(format))fail('format debe ser lista o hex.');const {flash,size}=imageOf(c.type,language,c.firmware||'',c.clock),{text,...part}=someLines(format==='hex'?writeHex(flash,size):listing(flash,size,chipOf(c.type)),from,lines);return {ref,size,...part,text};}});
/** Why there is nothing to tell of the processor of a board. */
function unseen(c,meta){
 if(meta.dcFirmwareStopped)return 'El análisis DC no ejecuta el programa: simulá en el tiempo.';let sketch=false;if(languageOf(c)==='arduino')try{sketch=!compileProgram(c).onChip;}catch{}
 if(sketch)return 'Este programa no corre sobre el chip instrucción por instrucción: es un sketch que no usa registros.';if(meta.powered===false)return 'La placa no arrancó: en la última simulación le faltó alimentación.';if(meta.reset)return 'La placa quedó en reset, así que su programa no corre.';
 return 'La última simulación no tiene datos del procesador de esta placa: volvé a simular en el tiempo.';
}
define('firmware.processor',{summary:'Cómo quedó el procesador al final de la última simulación: ciclos, si duerme, sus registros y la línea por la que iba, o las tareas de FreeRTOS. Lo tienen los programas en C, en ensamblador y .hex, y los sketches que usan registros.',ui:'Código → Procesador',params:{ref:'referencia de la placa'},
 run:({ref}={})=>{
  const c=boardOf(ref),meta=(page().result?.()||fail('Primero simulá el circuito con simulation.run.')).readings?.[c.id]?.meta||{};if(!meta.cpu)return {ref,language:languageOf(c),note:unseen(c,meta)};
  const {sreg,registers,...rest}=meta.cpu,flags='CZNVSHTI';return {ref,language:meta.language,cycles:Math.floor(meta.cycles),time:tidy(meta.uptime),...(meta.asleep?{asleep:sleepName(meta.asleep,!!meta.cpu.tasks)}:{}),...(meta.restarts?{restarts:meta.restarts}:{}),...rest,...(sreg!==undefined?{flags:[...flags].filter((_,i)=>sreg>>i&1).join('')}:{}),...(registers?{registers:Object.fromEntries(registers.map((v,i)=>['r'+i,v]))}:{}),...(meta.runtimeError?{error:meta.runtimeError}:{})};
 }});
define('firmware.serial',{summary:'Lo que la placa escribió por el puerto serie en la última simulación, y si su programa se detuvo por un error.',ui:'Código → Monitor serie',params:{ref:'referencia de la placa',last:'últimos caracteres · por defecto 2000'},
 run:({ref,last=2000}={})=>{const c=boardOf(ref),r=page().result?.()||fail('Primero simulá el circuito con simulation.run.'),meta=r.readings?.[c.id]?.meta||{},text=meta.serialOutput||'';return {ref,output:text.slice(-whole(last,'last',{min:1,max:100000})),length:text.length,...(meta.runtimeError?{error:meta.runtimeError}:{})};}});

// ---- the board of a KiCad project -----------------------------------------------------------
const pcbOf=()=>page().board?.board()?page().board:fail('Este circuito no tiene una placa. La traen los proyectos de KiCad con su .kicad_pcb al lado; para elegir otra, board.open.');
const simulatedBoard=async()=>{const session=pcbOf(),known=await session.load();if(!known.capture)fail('Simulá el circuito en el tiempo (simulation.run) para conocer las corrientes de la placa.');return {session,known};};
define('board.describe',{summary:'La placa de KiCad del circuito y, si está simulado, cuánto lleva cada pista de lo que admite su ancho.',ui:'Panel inferior → Placa → Corriente en las pistas',params:{limit:'cantidad de pistas · por defecto 10'},
 run:async({limit=10}={})=>{
  const session=pcbOf(),b=session.board(),known=await session.load(),count=whole(limit,'limit',{min:1,max:500}),xs=b.outline.flatMap(l=>[l[0],l[2]]),ys=b.outline.flatMap(l=>[l[1],l[3]]),span=v=>v.length?tidy(v.reduce((a,x)=>Math.max(a,x),-Infinity)-v.reduce((a,x)=>Math.min(a,x),Infinity)):0,groups=new Map();
  if(known.capture)b.tracks.forEach((t,i)=>{const current=known.capture.heat.tracks[i];if(!(current>0))return;const key=t[6]+' '+t[5]+' '+t[4],limit=trackLimit(t[4]*b.layers[t[5]].thickness);if(!groups.has(key)||groups.get(key).current<current)groups.set(key,{net:b.nets[t[6]],layer:b.layers[t[5]].name,width:t[4],current,limit});});
  const tracks=[...groups.values()].sort((a,c)=>c.current/c.limit-a.current/a.limit).slice(0,count).map(t=>({...t,current:tidy(t.current),limit:tidy(t.limit)}));
  return {board:b.name,layers:b.layers.map(l=>l.name),size:[span(xs),span(ys)],thickness:b.thickness,tracks:b.tracks.length,vias:b.vias.length,parts:known.parts,...(known.capture?{overloaded:known.capture.heat.over.length,mostLoaded:tracks,frequencies:known.capture.lines.slice(0,8).map(l=>({frequency:tidy(l.frequency),current:tidy(l.through[0]?.current||0),through:l.through[0]?.name}))}:{note:'Simulá el circuito en el tiempo para saber qué lleva cada pista.'})};
 }});
define('board.wires',{summary:'Los cables del esquema toman la medida de sus pistas en la placa: largo, ancho y lo más angosto. Se puede deshacer.',ui:'Panel inferior → Placa → Medidas a los cables',params:{fast:'true: también su inductancia y su capacidad; el cálculo es más lento · opcional'},
 run:async({fast}={})=>{flag(fast,'fast');const session=pcbOf(),{wires,report}=await session.take(null,{fast:fast?1:0});if(wires)edit(p=>{p.wires=wires;});return {wires:report.wires||0,nets:report.nets||0,notes:boardNotes(report)};}});
define('board.load',{summary:'Pone en el circuito una placa de KiCad ya leída, y sus medidas en los cables. Para leerla de su archivo, board.open.',ui:'Panel inferior → Placa → Actualizar',params:{name:'nombre del archivo',text:'el texto del .kicad_pcb'},
 run:async({name='',text}={})=>{if(typeof text!=='string')fail('Falta text.');if(!page().board)fail('Esta ventana no puede leer placas.');const {board,wires,report}=await page().board.take({name:String(name),text});page().board.put(board);if(wires)edit(p=>{p.wires=wires;});return {board:board.name,tracks:board.tracks.length,wires:report.wires||0,notes:boardNotes(report)};}});
define('board.field',{summary:'Campo magnético sobre la placa con las corrientes de la última simulación: dónde es mayor, o en un punto, y qué piezas y redes lo producen.',ui:'Panel inferior → Placa → Campo magnético',params:{x:'mm, como en KiCad · opcional; sin x ni y, donde es mayor',y:'mm · opcional',height:'mm sobre la placa · por defecto 5',side:'top | bottom',frequency:'Hz; 0 es la corriente continua · por defecto la más fuerte'},
 run:async({x,y,height=5,side='top',frequency}={})=>{
  if(!['top','bottom'].includes(side))fail('side debe ser top o bottom.');if((x===undefined)!==(y===undefined))fail('Un punto lleva x e y.');const h=num(height,'height',{min:.5,max:1000}),{session,known}=await simulatedBoard(),f=frequency===undefined?known.capture.lines[0]?.frequency??0:num(frequency,'frequency',{min:0,max:1e9});let at=x===undefined?null:{x:num(x,'x'),y:num(y,'y')};
  let near=null;if(!at){const nx=80,ny=60,{map,frame}=await session.ask('map',{frequency:f,view:side,h,nx,ny});near=[(frame.x1-frame.x0)/nx,(frame.y1-frame.y0)/ny];let best=0,most=-1;for(let i=0;i<nx*ny;i++){const v=strength(map.subarray(i*6,i*6+6));if(v>most){most=v;best=i;}}at={x:frame.x0+(frame.x1-frame.x0)*(best%nx+.5)/nx,y:frame.y0+(frame.y1-frame.y0)*(Math.floor(best/nx)+.5)/ny};}
  const {field,from,...place}=await session.ask('share',{...at,h,frequency:f,view:side,near});const [start,end]=known.capture.window,least=lowest(end-start);return {frequency:tidy(f),x:tidy(place.x),y:tidy(place.y),height:h,side,field:tidy(field),unit:'T',from:from.map(s=>({name:s.name,share:tidy(s.share)})),...(f>0&&f<least?{note:`De la captura se miran ${tidy(end-start,3)} s, que no alcanzan para separar ${tidy(f,3)} Hz de lo que cambia despacio: desde ${tidy(least,3)} Hz sí. Con una duration más larga se llega más abajo.`}:{})};
 }});
define('board.emission',{summary:'Qué irradia la placa, medido como en un ensayo: sus rayas más fuertes junto a un límite y las piezas por las que pasa la peor. No incluye los cables que se conecten a la placa.',ui:'Panel inferior → Placa → Emisión radiada',params:{limit:Object.entries(LIMITS).map(([k,l])=>k+': '+l.name).join(' · '),edge:'s, el flanco más rápido de las piezas reales · por defecto 5e-9',lines:'cantidad de rayas · por defecto 10'},
 run:async({limit='fcc',edge=5e-9,lines=10}={})=>{
  if(!Object.hasOwn(LIMITS,limit))fail('limit debe ser '+Object.keys(LIMITS).join(', ')+'.');const count=whole(lines,'lines',{min:1,max:300}),{session}=await simulatedBoard(),e=await session.emission({limit,edge:num(edge,'edge',{min:0,max:1})});if(e.still)return {note:'Ninguna corriente cambia: este circuito no irradia.'};
  const line=l=>({frequency:tidy(l.frequency),level:tidy(l.level),...(l.limit===null?{}:{limit:l.limit,over:tidy(l.over)})});return {limit:e.rule.name,unit:'dBµV/m',upTo:tidy(e.most),worst:e.worst?{...line(e.worst),through:e.worst.through.map(t=>({name:t.name,current:tidy(t.current)}))}:null,lines:[...e.lines].sort((a,b)=>b.level-a.level).slice(0,count).map(line)};
 }});
// ---- simulation -----------------------------------------------------------------------------
const engineOptions=project=>{const s=normalizeSimulation(project.simulation||{});return {integration:s.integration,semiconductors:s.semiconductors,initialConditions:s.initialConditions,timestep:s.timestep,temperature:s.temperature,automaticReference:s.automaticReference,...Object.fromEntries(FIDELITY.map(key=>[key,s[key]]))};};
// What a level of fidelity sets, and the rest of what the calculation takes from the simulation menu.
const CHOICES={semiconductors:['ideal','physical'],accuracy:['normal','fine','finest'],cables:['ideal','drawn','all'],integration:['gear2','trapezoidal','euler'],timestep:['adaptive','fixed'],initialConditions:['zero','op']};
const FLAGS=['typical','heating','faults','automaticReference'];
define('simulation.settings',{summary:'Cómo se calcula: el nivel de fidelidad y cada cosa que incluye. Sin parámetros, dice lo que hay; con ellos, lo cambia.',ui:'Simulación → Fidelidad y Qué incluye',
 params:{fidelity:`${Object.keys(fidelityLevels).join(' | ')} · ideal: umbrales fijos; standard: curvas reales; detailed: además, defectos comunes en las piezas genéricas, calentamiento y pasos más cortos; full: además, todos los cables cuentan`,temperature:'°C, de −55 a 175',...Object.fromEntries(Object.entries(CHOICES).map(([key,list])=>[key,list.join(' | ')])),typical:'true: las piezas genéricas tienen los defectos comunes de su tipo',heating:'true: los semiconductores cambian al calentarse',faults:'true: lo que se sobrecarga se daña',automaticReference:'true: sin GND, se elige una referencia'},
 run:(args={})=>{
  const p=current(),changes={};if(args.fidelity!==undefined)Object.assign(changes,(Object.hasOwn(fidelityLevels,args.fidelity)?fidelityLevels[args.fidelity]:fail(`fidelity debe ser ${Object.keys(fidelityLevels).join(', ')}.`)).set);
  for(const [key,allowed]of Object.entries(CHOICES))if(args[key]!==undefined)changes[key]=allowed.includes(args[key])?args[key]:fail(`${key} debe ser ${allowed.join(', ')}.`);
  for(const key of FLAGS)if(args[key]!==undefined)changes[key]=flag(args[key],key);if(args.temperature!==undefined)changes.temperature=num(args.temperature,'temperature',{min:-55,max:175});
  if(Object.keys(changes).length){if(page().settings)page().settings(changes);else page().replace({...p,simulation:normalizeSimulation({...p.simulation,...changes})});}
  const s=normalizeSimulation((page().document?.()??current()).simulation||{});return {fidelity:levelOf(s),temperature:s.temperature,...Object.fromEntries([...Object.keys(CHOICES),...FLAGS].map(key=>[key,s[key]]))};
 }});
/** The signals asked for, or the ones that the oscilloscope shows, in the circuit that is calculated or in the one of a capture. */
function chosen(project,names,top=realTopology(project,engineOptions(project))){
 if(names!==undefined)return findSignals(project,list(names,'signals'),top);const shown=(page().shown?.()||[]).filter(Boolean);
 if(shown.length)return findSignals(project,shown,top);const {nets}=listSignals(project),named=nets.filter(n=>!n.includes('.'));return findSignals(project,(named.length?named:nets).slice(0,4).map(n=>`V(${n})`),top);
}
const asked=args=>({refs:list(args.refs,'refs'),points:args.points===undefined?0:whole(args.points,'points',{min:2,max:4000}),from:args.from===undefined?undefined:num(args.from,'from',{min:0}),to:args.to===undefined?undefined:num(args.to,'to',{min:0})});
let running=null,lastSignals;
const waitOf=wait=>num(wait??45,'wait',{min:0,max:3600});
/** Waits for the capture that is being calculated, as long as whoever asked can wait. */
async function settle(wait){
 const limit=waitOf(wait)*1000,run=running;if(!run)return null;let timer;
 const late=await Promise.race([run.promise.then(()=>false,()=>false),new Promise(resolve=>{timer=setTimeout(()=>resolve(true),limit);})]);clearTimeout(timer);
 if(!late)return null;const s=page().status?.()||{};return {running:true,...s,note:'El cálculo sigue. Pedí simulation.result para esperar el resultado, o simulation.cancel para cortarlo.'};
}
const measuring={signals:'señales a medir: V(OUT), V(U1.OUT), V(A,B), V(R1), I(R1), P(R1) · por defecto, las del osciloscopio',refs:'partes a medir · opcional',points:'muestras de cada señal · por defecto ninguna, solo sus medidas',from:'inicio del tramo a medir, en segundos · opcional',to:'fin del tramo · opcional'};
/** What has to happen during a capture, with the parts by their name. Without a list, what is saved with the project and fits in the time. */
function actionsOf(project,asked,duration,saved=[]){
 if(asked==='none')return [];if(asked===undefined){const fit=saved.filter(a=>a.at<duration),wrong=fit.map(a=>actionProblem(project,a,duration)).find(Boolean);if(wrong)fail(`Las acciones guardadas con el proyecto no se pueden usar: ${wrong} Mandá otras en actions, o "none" para simular sin ellas.`);return fit;}
 if(Array.isArray(asked)&&asked.length>MOST_ACTIONS)fail(`Se admiten hasta ${MOST_ACTIONS} acciones, y mandaste ${asked.length}.`);
 return (Array.isArray(asked)?asked:fail('actions es una lista de cambios, o "none".')).map((a,i)=>{
  if(!a||typeof a!=='object')fail('Cada acción es un objeto con at, ref y value.');const where=`actions[${i}].`,c=byRef(project,a.ref),known=changeable(c);if(!known.length)fail(`${c.ref} no tiene nada que se pueda cambiar durante el cálculo.`);
  const property=a.property??known[0].property;if(!known.some(k=>k.property===property))fail(`${c.ref} puede cambiar ${known.map(k=>k.property).join(', ')}.`);
  const out={at:num(a.at,where+'at',{min:0,max:LONGEST}),component:c.id,property,value:num(a.value,where+'value'),...(a.over!==undefined?{over:num(a.over,where+'over',{min:0,max:LONGEST})}:{}),...(a.from!==undefined?{from:num(a.from,where+'from')}:{})},wrong=actionProblem(project,out,duration);if(wrong)fail(where+' '+wrong);return out;
 });
}
/** A long capture, or one in which something is moved: the tab Por tiempo. */
async function runTimed(p,{span,steps,moves,given,signals,options,wait}){
 lastSignals=signals.map(s=>s.name);const said=result=>({...report(current(),result,{signals:findSignals(current(),lastSignals,result.topology),...options}),...(moves.length?{actions:marksOf(p,moves).map(m=>({at:m.time,...(m.over?{over:m.over}:{}),to:m.label}))}:{})});
 if(!page().simulateTimed){const plan=samplingPlan(p,{duration:span,steps,long:true,also:movedParts(p,moves)}),trace=new TimedTrace(),options={...engineOptions(p),follow:busLines(p)},result=calculateTimed(p,{duration:span,steps:plan.steps,actions:moves,options},{onPiece:piece=>trace.add(structuredClone(piece))}),whole=wholeCapture(p,options,trace,result);return said({...whole,warnings:[...whole.warnings,...(plan.resolutionWarning?[plan.resolutionWarning]:[])]});}
 page().show?.({signals:signals.filter(s=>s.choice).slice(0,4)});running={};const run=running;run.promise=page().simulateTimed({duration:span,steps,actions:moves,keep:!given}).finally(()=>{if(running===run)running=null;});run.promise.catch(()=>{});
 return await settle(wait)||said(await run.promise);
}
define('simulation.run',{summary:'Simula el circuito en la ventana y mide las señales: mínimo, máximo, media, eficaz, final y frecuencia. Las deja en el osciloscopio.',ui:'Simular (F5) y Osciloscopio',
 params:{mode:'transient | dc · por defecto transient',duration:'segundos, como 0.005 o "5m", hasta 3600 · por defecto, la del proyecto',steps:'muestras como mínimo, 2 a 2000 · opcional',actions:'cambios durante el cálculo: [{at, ref, value, property?, over?, from?}], por ejemplo {"at":"500m","ref":"RV1","from":1,"value":0.25}. at y over en segundos; over es cuánto tarda en llegar; una posición va de 0 a 1 y una llave vale 0 o 1. Sin property, lo que se mueve a mano. La lista reemplaza a la guardada en Por tiempo; sin actions se usa la guardada, y con "none" se simula sin cambios y la guardada queda · opcional',...measuring,wait:'segundos que se espera la respuesta · por defecto 45; si el cálculo sigue, se pide con simulation.result'},
 run:async(args={})=>{
  const {mode='transient',duration,steps,signals:names,wait,actions}=args;if(!['transient','dc'].includes(mode))fail('mode debe ser transient o dc.');
  if(running)fail('Ya hay un cálculo en curso. Esperalo con simulation.result o cortalo con simulation.cancel.');
  const p=current(),saved=normalizeSimulation(p.simulation||{}),options=asked(args),signals=chosen(p,names),span=num(duration??saved.duration,'duration',{min:1e-12,max:LONGEST}),least=whole(steps??saved.steps,'steps',{min:2,max:4000}),moves=mode==='dc'?[]:actionsOf(p,actions,span,saved.actions),given=Array.isArray(actions);
  // What can be known to be wrong is said before anything is moved or calculated.
  waitOf(wait);if(options.refs)for(const ref of options.refs)if(!p.components.some(c=>c.ref===ref))fail(`No hay ninguna parte ${ref} que medir.`);
  if(mode!=='dc'&&!((options.from??0)<(options.to??Infinity)&&(options.from??0)<span))fail(`from y to deben marcar un tramo dentro de la captura, de 0 a ${span} s.`);
  if(mode!=='dc'&&(moves.length||span>10||given&&saved.actions?.length))return runTimed(p,{span,steps:Math.min(2000,least),moves,given,signals,options,wait});
  const plan=samplingPlan(p,{mode,duration:Math.min(10,span),steps:Math.min(2000,least),exact:duration!==undefined});lastSignals=signals.map(s=>s.name);
  // Without a window, as in the tests, the same engine answers right here.
  if(!page().simulate)return report(p,simulate(p,{...engineOptions(p),follow:busLines(p),mode,duration:plan.duration,steps:plan.steps,captureEvents:true,compactCapture:true,...(plan.resolutionWarning?{resolutionWarning:plan.resolutionWarning}:{})}),{signals,...options});
  page().show?.({signals:signals.filter(s=>s.choice).slice(0,4)});running={};const run=running;
  run.promise=page().simulate({mode,plan,duration:span,steps:plan.steps}).finally(()=>{if(running===run)running=null;});run.promise.catch(()=>{});
  const late=await settle(wait);if(late)return late;const result=await run.promise;return report(current(),result,{signals:findSignals(current(),lastSignals,result.topology),...options});
 }});
define('simulation.result',{summary:'Mide otra vez sobre la última simulación, sin repetirla: otras señales, otro tramo o más puntos. Si hay un cálculo en curso, lo espera.',ui:'Osciloscopio y Mediciones',params:{...measuring,wait:'segundos que se espera · por defecto 45'},
 run:async(args={})=>{
  const late=await settle(args.wait);if(late)return late;const failure=page().failure?.();const result=page().result?.();if(!result)fail(failure||(lastSignals?'El circuito cambió desde la última simulación: pedí simulation.run otra vez.':'Todavía no hay una simulación de este circuito: hacela con simulation.run.'));
  const p=current(),names=list(args.signals,'signals')??(lastSignals?.length?lastSignals:undefined);let signals;try{signals=chosen(p,names,result.topology);}catch(error){if(args.signals)throw error;signals=chosen(p,undefined,result.topology);}
  return report(p,result,{signals,...asked(args)});
 }});
define('simulation.table',{summary:'Las muestras de la última simulación como tabla CSV. Es larga: para guardarla en un archivo, file.export.',ui:'Osciloscopio → Guardar estas señales (CSV)',params:{signals:'señales · por defecto, las del osciloscopio',format:'csv'},
 run:({signals:names}={})=>{const p=current(),result=page().result?.()||fail('Primero simulá el circuito con simulation.run.'),signals=chosen(p,names,result.topology),quote=s=>'"'+String(s).replaceAll('"','""')+'"';
  return {text:[['tiempo_s',...signals.map(s=>s.name+' ['+s.unit+']')].map(quote).join(','),...result.series.filter(r=>!r.synthetic).map(r=>[r.time,...signals.map(s=>valueAt(s,r))].join(','))].join('\n')};}});
define('simulation.decode',{summary:'Lee un puerto serie, un I²C o un SPI de la última simulación y da sus bytes en orden, con sus errores. Lo muestra también en el osciloscopio.',ui:'Osciloscopio → Leer un protocolo',
 params:{protocol:Object.keys(PROTOCOLS).join(' | ')+' · por defecto, el primero que haya en el circuito',lines:'qué señal es cada línea: {"tx":"V(U1.TX)"} en uart (rx opcional), {"scl":…,"sda":…} en i2c, y {"sck":…,"mosi":…,"miso":…,"cs":…} en spi · sin esto las busca en el circuito',baud:'en uart, baudios · por defecto se miden',bits:'bits por dato · por defecto 8',parity:'none | even | odd',stop:'1 o 2',inverted:'en uart, true si reposa en bajo',mode:'en spi, de 0 a 3',order:'en spi, msb | lsb',threshold:'tensión que separa el 0 del 1 · por defecto, la mitad',limit:'cuántos bytes devolver · por defecto 200'},
 run:({protocol,lines,limit=200,...rest}={})=>{
  const p=current(),result=page().result?.()||fail('Primero simulá el circuito con simulation.run.');if(result.mode==='dc')fail('Hace falta una simulación en el tiempo: mode "transient".');
  if(protocol!==undefined&&!Object.hasOwn(PROTOCOLS,protocol))fail('protocol debe ser '+Object.keys(PROTOCOLS).join(', ')+'.');const top=whole(limit,'limit',{min:1,max:5000}),options={};
  for(const key of ['baud','threshold'])if(rest[key]!==undefined)options[key]=rest[key]==='auto'?'auto':num(rest[key],key,key==='baud'?{min:1,max:1e8}:{});for(const key of ['bits','stop','mode'])if(rest[key]!==undefined)options[key]=whole(rest[key],key,{min:0,max:32});for(const [key,allowed]of [['parity',['none','even','odd']],['order',['msb','lsb']]])if(rest[key]!==undefined)options[key]=allowed.includes(rest[key])?rest[key]:fail(`${key} debe ser ${allowed.join(', ')}.`);if(rest.inverted!==undefined)options.inverted=flag(rest.inverted,'inverted');
  let choices;
  if(lines!==undefined){
   if(!lines||typeof lines!=='object'||Array.isArray(lines)||!Object.keys(lines).length)fail('lines debe ser un objeto como {"scl":"V(U2.SCL)","sda":"V(U2.SDA)"}.');protocol??=Object.keys(LINES).find(k=>Object.keys(lines).every(l=>LINES[k].some(([key])=>key===l)))??fail('Falta protocol: uart, i2c o spi.');
   const known=LINES[protocol].map(([key])=>key);for(const key of Object.keys(lines))if(!known.includes(key))fail(`${protocol} no tiene la línea ${key}. Tiene: ${known.join(', ')}.`);for(const [key,,needed]of LINES[protocol])if(needed&&lines[key]===undefined)fail(`Falta la línea ${key}.`);
   const names=known.filter(key=>lines[key]!==undefined);choices=Object.fromEntries(names.map((key,i)=>[key,findSignals(p,[String(lines[names[i]])],result.topology)[0]]).map(([key,s])=>[key,s.unit==='V'&&s.a!==undefined?s.choice:fail(`${key} tiene que ser la tensión de una red o de un terminal.`)]));
  }else{const all=findBuses(p),bus=all.find(b=>!protocol||b.protocol===protocol)||fail(protocol&&!(protocol==='uart'&&all.loose)?`No se encontró un bus ${protocol} en el circuito: decí sus líneas con lines.`:all.loose?`El puerto serie de ${all.loose} no está conectado a nada, y así su onda no se calcula: poné una resistencia de 10 kΩ de TX a GND.`:'No se encontró un bus en el circuito: decí sus líneas con protocol y lines.');({protocol}=bus);choices=bus.lines;}
  const keys=Object.keys(choices).slice(0,4),settings=normalizeDecoder({...DECODER,format:protocol==='uart'?'ascii':'hex',...options,protocol,lines:Object.fromEntries(keys.map((key,i)=>[key,'ABCD'[i]]))}),rows=result.series.filter(r=>!r.synthetic);
  const all=followed(result,keys.map(key=>choices[key])),data=decode(settings,all?all.times:rows.map(r=>r.time),Object.fromEntries(keys.map((key,i)=>['ABCD'[i],all?all.values[i]:signalValues(choiceSignal(choices[key]),p,result,rows)]))),said=decodedRows(data),bytes=said.filter(r=>['address','data','break'].includes(r.what));
  if(!all&&(result.protocol?.captureLimited||result.crowded||result.whole&&result.unedged))data.notes.push('La captura no guardó todos los pulsos: repetí simulation.run y leelo otra vez, que ahora guarda enteras estas líneas. Si no alcanza, pedí una duración menor.');page().readBus?.({settings,choices:keys.map(k=>choices[k])});
  return {protocol,...(data.baud?{baud:data.baud}:{}),count:bytes.length,errors:said.filter(r=>r.error).length,...(protocol==='uart'?{text:Object.fromEntries(data.lanes.map((l,i)=>[Object.keys(settings.lines)[i],textOfLane(l)]))}:{}),frames:said.slice(0,top).map(r=>({time:tidy(r.time,8),...(data.lanes.length>1?{line:r.lane}:{}),what:r.what,...(r.hex?{hex:r.hex}:{}),...(r.letter?{letter:r.letter}:{}),...(r.detail?{detail:r.detail}:{})})),...(said.length>top?{more:said.length-top}:{}),...(data.notes.length?{notes:data.notes}:{})};
 }});
define('simulation.cancel',{summary:'Corta el cálculo en curso.',ui:'Cancelar, en el avance del cálculo',run:()=>{const was=!!running;page().cancel?.();running=null;return {cancelled:was};}});
define('simulation.live',{summary:'Pone el circuito a andar en vivo, o lo pausa. La ventana lo muestra mientras avanza.',ui:'Simular, con Reproducción en vivo',params:{on:'true o false'},run:({on=true}={})=>{flag(on,'on');if(!page().live)fail('El editor no puede mostrar el circuito en vivo.');page().live(!!on);return {live:!!on};}});
define('simulation.parts',{summary:'Recomienda piezas reales: simula el circuito, mide lo que soporta cada componente y dice qué tiene que tener el que se compre.',ui:'Pestaña Componentes reales → Analizar el circuito',
 params:{refs:'partes que interesan · opcional, por defecto todas',duration:'segundos · opcional'},
 run:async({refs,duration}={})=>{
  list(refs,'refs');const p=current(),saved=normalizeSimulation(p.simulation||{}),plan=samplingPlan(p,{mode:'transient',duration:num(duration??Math.min(10,saved.duration),'duration',{min:1e-12,max:10}),steps:Math.min(2000,saved.steps),exact:duration!==undefined}),options={...engineOptions(p),mode:'transient',duration:plan.duration,steps:plan.steps,faults:false,captureEvents:true,compactCapture:true};
  const a=page().advise?await page().advise(options):adviseCircuit(p,simulate(p,options));
  if(!a)fail('La captura no tuvo mediciones para analizar.');
  return {circuit:a.blocks.map(b=>b.text),missing:a.tips.map(t=>t.text),parts:a.items.filter(i=>!refs||i.refs.some(r=>refs.includes(r))).map(i=>({refs:i.refs,does:i.role,measured:Object.fromEntries(i.seen),needs:i.needs.map(n=>n.text),options:i.parts.map(o=>o.part?{part:o.part,data:o.text}:{idea:o.text}),notes:i.notes,...(i.verdict?{current:i.verdict}:{})}))};
 }});
define('simulation.analyze',{summary:'Corre un análisis y lo muestra en su pestaña: punto de operación, AC, barrido DC, ruido, Fourier, sensibilidad, barrido de parámetro, Monte Carlo, Thévenin o eficiencia, que dice cuánta potencia llega a la carga y en qué partes se pierde.',ui:'Análisis (Ctrl+Shift+A)',
 params:{type:'op | ac | dc | noise | fourier | sensitivity | parameter | montecarlo | thevenin | efficiency',source:'referencia de la fuente de estímulo (ac, noise)',start:'inicio',stop:'fin',points:'puntos · por defecto 60',signals:'señales a medir, V(OUT), V(R1) o I(R1)',target:'parámetro a barrer, como R1.value, o el nombre de una variable del proyecto (dc, parameter, efficiency)',second:'otro parámetro, para una familia de curvas: {target, start, stop, points} · opcional (dc)',values:'lista de valores (parameter, efficiency)',loads:'referencias de la carga · opcional: por defecto la elige sola (efficiency)',patience:'segundos de cálculo para seguir un circuito grande hasta que se estabilice, 1 a 3600 · por defecto 15 (efficiency)',analysis:'análisis interno {type, …} (parameter, montecarlo)',fundamental:'Hz (fourier)',runs:'corridas (montecarlo)',positive:'red (thevenin)',negative:'red · opcional (thevenin)',exclude:'referencia de la carga a quitar · opcional (thevenin)'},
 run:async(args={})=>{const p=current(),wanted=request(p,args);return shorten(compact(page().analyze?await page().analyze(wanted):runAnalysis(p,wanted)),wanted.points??args.points??60);}});
/** The curves of an analysis without what repeats or nobody reads: the axis that they share, once, and no more points
 * than those asked for. What the missing ones would show stays in the limits of each curve. */
function shorten(answer,most){
 let cut=0;for(const panel of answer.panels||[]){
  const [first]=panel.traces||[],shared=first?.x&&panel.traces.every(t=>t.x?.length===first.x.length&&t.x.every((v,i)=>v===first.x[i])),pick=list=>list.length<=most?list:Array.from({length:most},(_,k)=>list[Math.round(k*(list.length-1)/(most-1))]);
  for(const t of panel.traces||[])if(Array.isArray(t.y)&&t.y.length>most){cut=Math.max(cut,t.y.length);const real=t.y.filter(Number.isFinite);Object.assign(t,{min:real.reduce((a,b)=>Math.min(a,b),Infinity),max:real.reduce((a,b)=>Math.max(a,b),-Infinity),final:t.y.at(-1)});}
  if(shared)panel.x=pick(first.x);for(const t of panel.traces||[]){if(shared)delete t.x;else if(Array.isArray(t.x))t.x=pick(t.x);if(Array.isArray(t.y))t.y=pick(t.y);}
 }
 return cut?{...answer,note:`Cada curva tiene ${cut} puntos y van ${most}; min, max y final son de la curva entera. Con points se piden más.`}:answer;
}
const TYPES=['op','ac','dc','noise','fourier','sensitivity','parameter','montecarlo','thevenin','efficiency'],INNER=['ac','dc','transient'];
function request(p,args,inner=false){
 const allowed=inner?INNER:TYPES;if(args.type==='bode')args={...args,type:'ac'};if(args.type==='transient'&&!inner)fail('Para ver las señales en el tiempo está simulation.run.');if(!allowed.includes(args.type))fail(`${inner?'analysis.type':'type'} debe ser ${allowed.join(', ')}.`);
 const {signals:names,source,target,analysis,exclude,positive,negative,...rest}=args,out={...rest,simulation:engineOptions(p)};
 for(const [key,range]of Object.entries({start:{},stop:{},points:{min:2,max:5000,whole:true},fundamental:{min:1e-6},frequency:{min:1e-6},runs:{min:2,max:500,whole:true},harmonics:{min:1,max:100,whole:true},patience:{min:1,max:3600},duration:{min:1e-12,max:10},steps:{min:2,max:64000,whole:true}}))if(out[key]!==undefined)out[key]=(range.whole?whole:num)(out[key],key,range);if(Array.isArray(out.values))out.values=out.values.map(v=>num(v,'values'));
 if(['ac','noise','dc'].includes(args.type)&&!inner)out.points??=60;
 if(source!==undefined)out.source=byRef(p,source).id;
 else if(['ac','noise'].includes(args.type)||args.measure==='ac')out.source=(stimulusSources(p).find(c=>['ac','funcgen'].includes(c.type))||stimulusSources(p)[0]||fail('El circuito no tiene una fuente que sirva de estímulo.')).id;
 const swept=target=>{const m=/^([^.]+)\.(\w+)$/.exec(target),found=sweepTargets(p).find(t=>m?p.components.find(c=>c.id===t.component)?.ref===m[1]&&(t.property===m[2]||t.property===ARGUMENT+m[2]):t.component===VARIABLE_TARGET?t.property===target:target==='temperatura'&&t.component===TEMPERATURE_TARGET);return found?{component:found.component,property:found.property}:fail(`No se puede barrer ${target}. Usá schematic.signals para ver la lista.`);};
 if(target!==undefined)out.target=swept(target);
 if(out.second){const {target:other,start,stop,points}=out.second;out.second={...swept(other??fail('Falta second.target.')),start:num(start,'second.start'),stop:num(stop,'second.stop'),points:points===undefined?5:whole(points,'second.points',{min:2,max:50})};}
 if(analysis!==undefined)out.analysis=request(p,analysis,true);if(inner)return out;
 const outputs=list=>list.map(s=>s.output&&s.output.allowed!==false?s.output:fail(`En un análisis no se puede medir ${s.name}: usá V(red), V(R1) o I(R1).`));
 if(args.type==='thevenin'){
  if(exclude!==undefined)out.exclude=byRef(p,exclude).id;
  const one=name=>outputs(chosen(p,[name??fail('Falta positive.')]))[0];
  out.positive=one(positive);if(negative!==undefined&&!/^(?:0|gnd)$/i.test(negative))out.negative=one(negative);
 }
 else if(args.type==='efficiency'){
  if(out.loads!==undefined){const all=withBlocks(p).components;out.loads=list(out.loads,'loads').map(r=>all.find(c=>c.ref===r&&!drawing.has(c.type))?.id||fail(`No hay ninguna parte ${r} en el esquema.`));}if((out.target===undefined)!==(out.values===undefined))fail('target y values van juntos.');
 }
 else if(args.type!=='op'){
  out.outputs=outputs(chosen(p,names));
  // The source that drives the analysis says nothing of the circuit: its own voltage is only an answer if it is asked for.
  if(names===undefined&&out.source){const top=realTopology(p,out.simulation),drive=top.cp[out.source],others=out.outputs.filter(o=>o.kind==='node'?!drive.includes(o.node):o.component!==out.source);if(others.length)out.outputs=others;}
  out.output=out.outputs[0];
 }
 return out;
}
const compact=v=>typeof v==='number'?tidy(v):Array.isArray(v)||ArrayBuffer.isView(v)?Array.from(v,compact):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,compact(x)])):v;

// ---- view -----------------------------------------------------------------------------------
define('view.refresh',{summary:'Espera a que la pantalla muestre el estado actual.',ui:'Se actualiza solo al editar',
 run:async()=>{await new Promise(resolve=>{const done=setTimeout(resolve,150);requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(done);resolve();}));});page().settle?.();return {ok:true};}});
const PANELS={osciloscopio:'scope',analisis:'analysis',componentes:'advice',mediciones:'readings',problemas:'problems',registro:'log',protocolo:'protocol'};
define('view.show',{summary:'Muestra a la persona una parte del esquema, una hoja o un panel.',ui:'Encuadrar, pestañas de hojas y panel inferior',params:{refs:'partes a centrar y resaltar · opcional',sheet:'nombre de hoja, o "todas" · opcional',panel:Object.keys(PANELS).join(' | ')+' · opcional',all:'true encuadra todo el esquema · opcional'},
 run:({refs,sheet,panel,all}={})=>{flag(all,'all');const p=current(),ids=list(refs,'refs')?.map(r=>byRef(p,r).id),key=String(panel??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();if(panel!==undefined&&!PANELS[key])fail(`panel debe ser ${Object.keys(PANELS).join(', ')}.`);
  const page_=sheet===undefined?undefined:/^todas$/i.test(sheet)?-1:sheetAt(p,sheet);
  page().show?.({ids,sheet:page_,panel:PANELS[key],fit:!!all});return {ok:true};}});
/** A picture of the drawing at the size that is asked for, whatever the window shows. The desktop process asks for it. */
define('view.picture',{summary:'Imagen del esquema, o de algunas partes con lo que las rodea, en PNG base64. Para verla o guardarla, view.capture.',ui:'Exportar → Imagen',params:{refs:'partes · opcional',sheet:'nombre de hoja · opcional',width:'píxeles · por defecto entre 1400 y 2000, según lo que haga falta para leerlo',format:'png o svg'},
 run:async({refs,sheet,width,format='png'}={})=>{const p=current();if(!p.components.length)fail('El esquema está vacío.');const ids=list(refs,'refs')?.map(r=>byRef(p,r).id);const index=sheet===undefined?undefined:sheetAt(p,sheet);if(!page().picture)fail('El editor no puede dibujar imágenes.');return page().picture({ids,sheet:index,width:width===undefined?undefined:whole(width,'width',{min:200,max:6000}),format});}});
define('view.print',{summary:'Prepara el plano con rótulo y lista de materiales para imprimirlo o exportarlo.',ui:'Exportar → Plano en PDF',run:()=>{if(!page().print)fail('El editor no puede preparar el plano.');page().print();return {ok:true};}});
define('view.region',{summary:'Dónde está un panel en la ventana, en píxeles.',ui:null,gap:'Sirve a view.capture para recortar la ventana.',params:{panel:Object.keys(PANELS).join(' | ')},run:({panel='osciloscopio'}={})=>page().region?.(PANELS[panel]||panel)??fail('No se encontró el panel.')});

function describe(c){return {name:c.name,summary:c.summary,ui:c.ui||null,...(c.gap?{gap:c.gap}:{}),params:c.params};}
/** The parameters that a command knows, to tell a mistake in their name from a wrong value. */
function unknownParams(c,args){const known=Object.keys(c.params);return Object.keys(args).filter(k=>!known.includes(k)&&!(c.open||[]).includes(k));}
export async function runCommand(name,args={}){
 const c=Object.hasOwn(commands,name)?commands[name]:null;
 if(!c){const [group,action]=String(name).split('.'),word=String(action||group).toLowerCase().slice(0,4),close=Object.keys(commands).filter(n=>action&&(n.split('.')[1]===action||n.startsWith(group+'.'))||word.length>3&&n.includes(word)).slice(0,10);return {ok:false,error:`No existe el comando ${name}. ${close.length?'Hay: '+close.join(', ')+'. ':''}Usá help para ver la lista.`};}
 try{
  if(args!==null&&args!==undefined&&(typeof args!=='object'||Array.isArray(args)))fail('args debe ser un objeto con los parámetros.');
  const wrong=unknownParams(c,args??{});if(wrong.length)fail(`${name} no tiene ${wrong.length>1?'los parámetros':'el parámetro'} ${wrong.join(', ')}. Tiene: ${Object.keys(c.params).join(', ')||'ninguno'}.`);
  return {ok:true,result:await c.run(args??{})};
 }catch(error){return {ok:false,error:error?.message||String(error)};}
}
export const commandList=()=>Object.values(commands).map(describe);
// Everything that an analysis takes goes through as it is.
commands['simulation.analyze'].open=['scale','harmonics','tolerances','distribution','seed','measure','frequency','settle','cycles'];

/** `host` is what the commands need from the editor: project(), result(), load(project), edit(change) and
 * replace(project) with undo, and the KiCad reader. A window also gives simulate, analyze, advise, show and picture. */
export function installAutomation(host,target=globalThis){
 editor=host;running=null;lastSignals=undefined;
 target.circuitlab={version:AUTOMATION_VERSION,commands:commandList,run:runCommand,
  /** The desktop process says which file the circuit is in now. */
  /** For whoever writes the file: the document with a ticket, and then the file that has it. It says whether that circuit is still on screen. */
  hand:()=>host.hand?.()??{document:host.document?.()??host.project()},adopt:(file,ticket)=>host.saved?.(file,ticket)??true,
  /** What the desktop process asks while a command is still running. */
  status:()=>({busy:!!running,...(host.status?.()||{})}),
  async batch(steps,{continueOnError=false}={}){const out=[];for(const step of steps||[]){const r=await runCommand(step.command,step.args);out.push(r);if(!r.ok&&!continueOnError)break;}return out;}};
 return target.circuitlab;
}

/** An assistant of the browser gets the same commands as one of the desktop, where the browser has them (WebMCP). */
export function offerTools(context){
 if(typeof context?.registerTool!=='function')return;
 const over=new AbortController(),any={type:'object',additionalProperties:true},say=async(command,args)=>{const reply=await runCommand(command,args??{});if(!reply.ok)throw Error(reply.error);return reply.result;};
 const tools=[
  {name:'circuitlab_commands',title:'Listar comandos',description:'Lists the CircuitLab Studio commands with their parameters. With name, only that one.',inputSchema:{type:'object',properties:{name:{type:'string'}},additionalProperties:false},annotations:{readOnlyHint:true},execute:input=>say('help',input)},
  {name:'circuitlab_run',title:'Ejecutar un comando',description:'Runs one command on the open circuit, e.g. {"command":"schematic.set","args":{"ref":"R1","values":{"value":"4k7"}}}. Changes can be undone with edit.undo.',inputSchema:{type:'object',properties:{command:{type:'string'},args:any},required:['command'],additionalProperties:false},execute:input=>say(input.command,input.args)},
  {name:'circuitlab_build',title:'Armar un circuito',description:'Draws a new circuit from its parts and the net of each terminal: {"parts":[{"ref":"R1","type":"resistor","value":"1k","pins":["IN","OUT"]}]}. GND is ground.',inputSchema:{type:'object',properties:{name:{type:'string'},parts:{type:'array',items:any}},required:['parts'],additionalProperties:false},execute:input=>say('project.build',input)},
  {name:'circuitlab_simulate',title:'Simular y medir',description:'Simulates the open circuit and answers the measures of the signals, such as V(OUT), V(A,B) or I(R1).',inputSchema:{type:'object',properties:{signals:{type:'array',items:{type:'string'}},mode:{type:'string',enum:['transient','dc']},duration:{type:'number'}},additionalProperties:false},execute:input=>say('simulation.run',input)},
 ];
 for(const tool of tools)try{Promise.resolve(context.registerTool(tool,{signal:over.signal})).catch(()=>{});}catch{}
 globalThis.addEventListener?.('pagehide',()=>over.abort(),{once:true});
}
