// Commands for an assistant or a script. Each one does what a control of the interface
// does, through the same code, and names that control in `ui`; a command whose control
// does not exist says so in `gap`, so the list doubles as an inventory of what the
// editor can and cannot do. Arguments and results are plain JSON.
import {simulate,topology,checkCircuit,netlist} from './engine.mjs';
import {idealWires,validateCable,cableModel} from './cables.mjs';
import {adviseCircuit} from './part-advice.mjs';
import {samplingPlan} from './sampling.mjs';
import {availableOutputs,sweepTargets,stimulusSources,runAnalysis} from './analysis.mjs';
import {validateProject,validateProperty} from './project.mjs';
import {normalizeSimulation} from './settings.mjs';
import {makeComponent,parseValue} from './catalog.mjs';
import {examples,loadExample} from './examples.mjs';
import {valueChanged} from './parts.mjs';

export const AUTOMATION_VERSION=2;

const fail=text=>{throw Error(text);};
let editor=null;
const page=()=>editor||fail('El editor no está listo.');
const current=()=>page().project();
const num=(v,name,{min=-1e12,max=1e12}={})=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)fail(`${name} debe ser un número entre ${min} y ${max}.`);return v;};
const list=(v,name)=>{if(v===undefined)return undefined;if(!Array.isArray(v)||v.some(x=>typeof x!=='string'))fail(`${name} debe ser una lista de textos.`);return v;};
const tidy=v=>typeof v==='number'?Number(v.toPrecision(6)):v;
const drawing=new Set(['note','netlabel','ground']);
const byRef=(project,ref)=>project.components.find(c=>c.ref===ref&&!drawing.has(c.type))||fail(`No hay ninguna parte ${ref} en el esquema.`);

const commands={};
const define=(name,spec)=>{commands[name]={name,params:{},...spec};};

// ---- signals ------------------------------------------------------------------------------
// A signal is named as the analysis panel shows it: V(SALIDA), V(R1), I(R1); the name of a net
// alone stands for its voltage.
const engineOptions=project=>{const s=normalizeSimulation(project.simulation||{});return {integration:s.integration,semiconductors:s.semiconductors,initialConditions:s.initialConditions,timestep:s.timestep,temperature:s.temperature,automaticReference:s.automaticReference};};
function signals(project,names,options){
 const all=availableOutputs(project,options);
 if(names===undefined)return all.filter(o=>o.kind==='node').slice(0,4);
 return list(names,'signals').map(name=>all.find(o=>o.label===name)||all.find(o=>o.label===`V(${name})`)||fail(`No existe la señal ${name}. Usá schematic.signals para ver la lista.`));
}
const valueOf=(o,sample)=>o.kind==='node'?(o.node<0?0:sample.nodes[o.node]):sample.readings[o.component]?.[o.kind==='current'?'current':'voltage'];
const thin=(items,limit)=>items.length<=limit?items:Array.from({length:limit},(_,i)=>items[Math.round(i*(items.length-1)/(limit-1))]);
function failures(project,readings){return project.components.filter(c=>readings[c.id]?.effect?.failed).map(c=>c.ref);}

// ---- application and project ----------------------------------------------------------------
define('help',{summary:'Lista los comandos con sus parámetros y el control de la interfaz que hace lo mismo.',ui:'Ayuda',params:{name:'texto · opcional, un comando'},
 run:({name}={})=>name?describe(commands[name]||fail(`No existe el comando ${name}.`)):commandList()});
define('app.info',{summary:'Estado: proyecto abierto, cantidad de partes y resultado de la última simulación.',ui:'Barra de estado',
 run:()=>{const p=current(),r=page().result?.();return {automation:AUTOMATION_VERSION,project:{name:p.name,components:p.components.length,wires:p.wires.length,pages:p.pages?.length||1},simulation:r?{mode:r.mode,time:tidy(r.series.at(-1).time),samples:r.series.length,warnings:r.warnings}:null};}});
define('view.refresh',{summary:'Espera a que la pantalla muestre el estado actual.',ui:'Se actualiza solo al editar',
 run:async()=>{await new Promise(resolve=>{const done=setTimeout(resolve,500);requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(done);resolve();}));});page().settle?.();return {ok:true};}});
define('project.importKicad',{summary:'Abre un esquema de KiCad ya leído. La hoja principal va primero.',ui:'Archivo → Abrir esquema de KiCad',params:{bundle:'{name, sheets:[{name,text}]}'},
 run:async({bundle}={})=>{
  if(!bundle||typeof bundle!=='object'||!Array.isArray(bundle.sheets))fail('bundle debe traer name y sheets.');
  const summary=await page().kicad.importBundle(bundle),p=current();
  return {project:p.name,components:p.components.length,pages:p.pages?.length||1,...summary};
 }});
define('project.get',{summary:'Devuelve el circuito abierto en el formato JSON de CircuitLab Studio.',ui:'Exportar → Archivo',run:()=>JSON.parse(JSON.stringify(current()))});
define('project.load',{summary:'Abre un circuito en el formato JSON de CircuitLab Studio, por ejemplo uno armado por un programa.',ui:'Archivo → Abrir',params:{project:'{version:1, id, name, components, wires}'},
 run:({project}={})=>{const p=validateProject(project);page().load(p);return {project:p.name,components:p.components.length,wires:p.wires.length};}});
define('project.examples',{summary:'Lista los circuitos de ejemplo.',ui:'Ejemplos',run:()=>examples.map(({id,name,description})=>({id,name,description}))});
define('project.example',{summary:'Abre un circuito de ejemplo.',ui:'Ejemplos',params:{id:'identificador de project.examples'},
 run:({id}={})=>{const p=loadExample(id);page().load(p);return {project:p.name,components:p.components.length};}});

// ---- schematic ------------------------------------------------------------------------------
define('schematic.parts',{summary:'Partes del esquema con su tipo, su valor y si tienen modelo de simulación.',ui:'Esquema y panel Propiedades',params:{refs:'lista de referencias · opcional',limit:'cantidad máxima · opcional'},
 run:({refs,limit=100000}={})=>{
  list(refs,'refs');const parts=current().components.filter(c=>!drawing.has(c.type)&&(!refs||refs.includes(c.ref)));
  return {total:parts.length,parts:parts.slice(0,num(limit,'limit',{min:1})).map(c=>({ref:c.ref,type:c.type,value:tidy(c.value),...(c.name?{name:c.name}:{}),...(c.part?{part:c.part}:{}),simulated:c.type!=='kicadpart'}))};
 }});
define('schematic.properties',{summary:'Propiedades de una parte que se pueden cambiar con schematic.set.',ui:'Panel Propiedades',params:{ref:'referencia'},
 run:({ref}={})=>{const c=byRef(current(),ref);return {ref:c.ref,type:c.type,values:Object.fromEntries(editable(c).map(k=>[k,c[k]??defaults(c)[k]]))};}});
define('schematic.set',{summary:'Cambia valores de una parte. Se puede deshacer.',ui:'Panel Propiedades',params:{ref:'referencia',values:'{propiedad: valor}, por ejemplo {"value":"4k7"}'},
 run:({ref,values}={})=>{
  const c=byRef(current(),ref),allowed=editable(c);
  if(!values||typeof values!=='object'||!Object.keys(values).length)fail('values debe traer al menos una propiedad.');
  const next={};
  for(const [key,raw]of Object.entries(values)){
   if(!allowed.includes(key))fail(`${ref} no tiene la propiedad ${key}. Tiene: ${allowed.join(', ')}.`);
   const v=typeof raw==='string'&&typeof defaults(c)[key]==='number'?parseValue(raw):raw;
   validateProperty({...c,...next},key,v);next[key]=v;
  }
  page().edit(()=>{const changes='value'in next&&next.value!==c.value;Object.assign(c,next);if(changes)valueChanged(c);});
  return {ref,values:next};
 }});
const defaults=c=>makeComponent(c.type,0,0,[]);
const TEXTS=new Set(['expression','points','contents']),PLACE=new Set(['x','y','rotation']);
const editable=c=>c.type==='kicadpart'?[]:Object.entries({...defaults(c),...c}).filter(([k,v])=>!PLACE.has(k)&&(typeof v==='number'||TEXTS.has(k)&&typeof v==='string')).map(([k])=>k);
define('schematic.netlist',{summary:'Redes del esquema con los terminales que une cada una.',ui:'Resaltar una red con un clic en su cable',params:{refs:'solo redes que tocan estas partes · opcional',limit:'cantidad máxima de redes · opcional'},
 run:({refs,limit=100000}={})=>{
  list(refs,'refs');
  const p=idealWires(current()),top=topology(p,{automaticReference:false}),nets=new Map();
  for(const c of p.components){
   if(c.type==='note'||c.type==='ground')continue;
   top.cp[c.id].forEach((node,i)=>{
    if(!nets.has(node))nets.set(node,{name:node<0?'GND':'',pins:[]});
    const net=nets.get(node);
    if(c.type==='netlabel')net.name||=c.net||c.ref;else net.pins.push(`${c.partOf||c.ref}.${c.padList?.[i]||i+1}`);
   });
  }
  const all=[...nets.values()].filter(n=>n.pins.length&&(!refs||n.pins.some(q=>refs.includes(q.slice(0,q.lastIndexOf('.'))))));
  for(const n of all)n.name||=n.pins[0];
  return {total:all.length,nets:all.slice(0,num(limit,'limit',{min:1}))};
 }});
define('schematic.cable',{summary:'Convierte cables del dibujo en cables reales, con su resistencia, o los vuelve ideales. Se puede deshacer.',ui:'Panel Propiedades de un cable',params:{wires:'números de cable, como los nombra la interfaz · por defecto todos',length:'metros',section:'mm²',kind:'0 suelto, 1 trenzado, 2 blindado · opcional',fast:'true agrega inductancia y capacidad · opcional',ideal:'true los vuelve ideales · opcional'},
 run:({wires,length,section,kind,fast,ideal}={})=>{
  if(wires!==undefined&&!Array.isArray(wires))fail('wires debe ser una lista de números.');
  const p=current(),all=p.wires.map((_,i)=>i+1),chosen=wires?.map(Number)??all;for(const n of chosen)if(!all.includes(n))fail(`No existe el cable ${n}: hay ${all.length}.`);
  const cable=ideal?null:validateCable({length,section,kind,fast});
  page().edit(()=>{for(const n of chosen){const w=p.wires[n-1];if(cable)w.cable={...cable};else delete w.cable;}});
  return {wires:chosen.length,...(cable?{cable,resistance:tidy(cableModel(cable).resistance),limit:tidy(cableModel(cable).limit)}:{})};
 }});
define('schematic.check',{summary:'Revisa el circuito: terminales sueltos, falta de GND y partes sin modelo.',ui:'Pestaña Problemas',run:()=>checkCircuit(current())});
define('schematic.signals',{summary:'Señales que se pueden medir, fuentes que sirven de estímulo y parámetros que se pueden barrer.',ui:'Análisis → Señales',
 run:()=>{const p=current(),refOf=id=>p.components.find(c=>c.id===id)?.ref;return {signals:availableOutputs(p,engineOptions(p)).map(o=>o.label),sources:stimulusSources(p).map(c=>c.ref),targets:sweepTargets(p).map(t=>refOf(t.component)?`${refOf(t.component)}.${t.property}`:'temperatura')};}});
define('schematic.spice',{summary:'Devuelve el circuito como netlist SPICE.',ui:'Exportar → Netlist SPICE',run:()=>({text:netlist(current())})});

// ---- simulation -----------------------------------------------------------------------------
define('simulation.run',{summary:'Simula el circuito y devuelve las señales pedidas y la medición final de cada parte. Usa las opciones de cálculo del proyecto.',ui:'Simular (F5) y Osciloscopio',
 params:{mode:'transient | dc · por defecto transient',duration:'segundos',steps:'cantidad de muestras, 2 a 4000',signals:'lista de señales, como V(SALIDA) o I(R1) · opcional',refs:'partes a medir · opcional, por defecto todas',points:'muestras a devolver por señal · por defecto 100'},
 run:({mode='transient',duration,steps,signals:names,refs,points=100}={})=>{
  if(!['transient','dc'].includes(mode))fail('mode debe ser transient o dc.');
  list(refs,'refs');num(points,'points',{min:2,max:4000});
  const p=current(),saved=normalizeSimulation(p.simulation||{}),options=engineOptions(p),chosen=signals(p,names,options);
  const r=simulate(p,{...options,mode,duration:num(duration??saved.duration,'duration',{min:1e-12,max:10}),steps:Math.round(num(steps??saved.steps,'steps',{min:2,max:4000}))}),last=r.series.at(-1);
  const samples=thin(r.series,Math.round(points)),parts=p.components.filter(c=>!drawing.has(c.type)&&c.type!=='kicadpart'&&(!refs||refs.includes(c.ref)));
  return {mode,time:samples.map(s=>tidy(s.time)),signals:chosen.map(o=>{let min=Infinity,max=-Infinity;for(const s of r.series){const v=valueOf(o,s);if(v<min)min=v;if(v>max)max=v;}return {name:o.label,unit:o.unit,min:tidy(min),max:tidy(max),values:samples.map(s=>tidy(valueOf(o,s)))};}),
   parts:parts.map(c=>{const q=last.readings[c.id]||{};return {ref:c.ref,voltage:tidy(q.voltage??0),current:tidy(q.current??0),power:tidy(q.power??0)};}),damaged:failures(p,last.readings),warnings:r.warnings};
 }});
define('simulation.parts',{summary:'Recomienda piezas reales: simula el circuito, mide lo que soporta cada componente y dice qué tiene que tener el que se compre.',ui:'Pestaña Componentes reales → Analizar el circuito',
 params:{refs:'partes que interesan · opcional, por defecto todas',duration:'segundos · opcional'},
 run:({refs,duration}={})=>{
  list(refs,'refs');const p=current(),saved=normalizeSimulation(p.simulation||{}),plan=samplingPlan(p,{mode:'transient',duration:num(duration??saved.duration,'duration',{min:1e-12,max:10}),steps:Math.min(2000,saved.steps)}),a=adviseCircuit(p,simulate(p,{...engineOptions(p),mode:'transient',duration:plan.duration,steps:plan.steps,faults:false,captureEvents:true,compactCapture:true}));
  if(!a)fail('La captura no tuvo mediciones para analizar.');
  return {circuit:a.blocks.map(b=>b.text),missing:a.tips.map(t=>t.text),parts:a.items.filter(i=>!refs||i.refs.some(r=>refs.includes(r))).map(i=>({refs:i.refs,does:i.role,measured:Object.fromEntries(i.seen),needs:i.needs.map(n=>n.text),options:i.parts.map(o=>o.part?{part:o.part,data:o.text}:{idea:o.text}),notes:i.notes,...(i.verdict?{current:i.verdict}:{})}))};
 }});
define('simulation.analyze',{summary:'Corre un análisis: punto de operación, AC, barrido DC, ruido, Fourier, sensibilidad, barrido de parámetro, Monte Carlo o Thévenin.',ui:'Análisis (Ctrl+Shift+A)',
 params:{type:'op | ac | dc | noise | fourier | sensitivity | parameter | montecarlo | thevenin',source:'referencia de la fuente de estímulo (ac, noise)',start:'inicio',stop:'fin',points:'puntos',signals:'señales a medir',target:'parámetro a barrer, como R1.value (dc, parameter)',values:'lista de valores (parameter)',analysis:'análisis interno {type, …} (parameter, montecarlo)',fundamental:'Hz (fourier)',runs:'corridas (montecarlo)',positive:'red (thevenin)',negative:'red · opcional (thevenin)',exclude:'referencia de la carga a quitar · opcional (thevenin)'},
 run:(args={})=>{const p=current();return compact(runAnalysis(p,request(p,args)));}});
const TYPES=['op','ac','dc','noise','fourier','sensitivity','parameter','montecarlo','thevenin'];
function request(p,args){
 if(!TYPES.includes(args.type))fail(`type debe ser ${TYPES.join(', ')}.`);
 const options=engineOptions(p),{signals:names,source,target,analysis,exclude,positive,negative,...rest}=args,out={...rest,simulation:options};
 if(source!==undefined)out.source=byRef(p,source).id;
 else if(['ac','noise'].includes(args.type)||args.measure==='ac')out.source=(stimulusSources(p)[0]||fail('El circuito no tiene una fuente que sirva de estímulo.')).id;
 if(target!==undefined){const m=/^([^.]+)\.(\w+)$/.exec(target),found=sweepTargets(p).find(t=>m?p.components.find(c=>c.id===t.component)?.ref===m[1]&&t.property===m[2]:target==='temperatura'&&!p.components.some(c=>c.id===t.component));out.target=found?{component:found.component,property:found.property}:fail(`No se puede barrer ${target}. Usá schematic.signals para ver la lista.`);}
 if(analysis!==undefined)out.analysis=request(p,analysis);
 if(args.type==='thevenin'){const one=name=>signals(p,[name],options)[0];out.positive=one(positive);if(negative!==undefined)out.negative=one(negative);if(exclude!==undefined)out.exclude=byRef(p,exclude).id;}
 else if(args.type!=='op'){out.outputs=signals(p,names,options);out.output=out.outputs[0];}
 return out;
}
const compact=v=>typeof v==='number'?tidy(v):Array.isArray(v)||ArrayBuffer.isView(v)?Array.from(v,compact):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,compact(x)])):v;

function describe(c){return {name:c.name,summary:c.summary,ui:c.ui||null,...(c.gap?{gap:c.gap}:{}),params:c.params};}
export async function runCommand(name,args={}){
 const c=Object.hasOwn(commands,name)?commands[name]:null;
 if(!c)return {ok:false,error:`No existe el comando ${name}. Usá help para ver la lista.`};
 try{return {ok:true,result:await c.run(args??{})};}
 catch(error){return {ok:false,error:error?.message||String(error)};}
}
export const commandList=()=>Object.values(commands).map(describe);

// `host` is what the commands need from the editor: project(), result(), load(project),
// edit(change) with undo, and the KiCad reader.
export function installAutomation(host,target=globalThis){
 editor=host;
 target.circuitlab={version:AUTOMATION_VERSION,commands:commandList,run:runCommand,
  async batch(steps,{continueOnError=false}={}){const out=[];for(const step of steps||[]){const r=await runCommand(step.command,step.args);out.push(r);if(!r.ok&&!continueOnError)break;}return out;}};
 return target.circuitlab;
}
