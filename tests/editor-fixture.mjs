import {valueChanged,realInputs} from '../dist/parts.mjs';
import {readSavedProjects} from '../dist/saved-projects.mjs';
import {firmwareButton} from '../dist/firmware-ui.mjs';
// Native DOM/timers/Worker transport substitutes; handlers are read from the current app.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {StoredBoard} from '../dist/stored-board.mjs';
import {catalog,byType,makeComponent,pins,format,parseValue} from '../dist/catalog.mjs';
import {materialGroups,materialsCSV} from '../dist/materials.mjs';
import {simulate,topology} from '../dist/engine.mjs';
import {snapPoint,magneticPosition,relocateWires} from '../dist/geometry.mjs';
import {validateProject,validateProperty,validateRating} from '../dist/project.mjs';
import {settingFields,captureSimulation,restoreSimulation,temperatureOf} from '../dist/settings.mjs';
import {numericSettings,settingValue,validateSettingInput} from '../dist/setting-inputs.mjs';
import {FieldEdits} from '../dist/field-edits.mjs';
import {control,controlFraction,controlValue,duplicate} from '../dist/controls.mjs';
import {loadExample,examples} from '../dist/examples.mjs';
import {appendTrace,liveRate,liveBatch} from '../dist/live.mjs';
import {liveContext} from './live-context.mjs';
import {samplingPlan} from '../dist/sampling.mjs';
import {scopeTraces,scopeChannels} from '../dist/scope.mjs';
import {labelLayout,componentBounds,localBounds} from '../dist/labels.mjs';
import {ratingsOf,ratingLabels} from '../dist/ratings.mjs';
import {symbol,turnClass} from '../dist/symbols.mjs';
import {modelDefinitions} from '../dist/model-definitions.mjs';
import {deviceDetails,devicePicture,deviceVisual} from '../dist/device-ui.mjs';
import {libraryItems,modelStatus,modelSummary} from '../dist/library-ui.mjs';
import {netView,netMembers,signalValues,signalChoice,choiceSignal,signalLabel,signalMembers,anchorLabel} from '../dist/net-ui.mjs';

const app=readFileSync(new URL('../dist/app.mjs',import.meta.url),'utf8');
const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
const line=prefix=>{const s=app.split(/\r?\n/).find(s=>s.startsWith(prefix));assert.ok(s,`Missing handler ${prefix}`);return s;};
const section=(start,end)=>{const a=app.indexOf(start),b=app.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,`Missing section ${start}`);return app.slice(a,b);};
const escapeHTML=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const decode=s=>s.replaceAll('&quot;','"').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
const clone=o=>JSON.parse(JSON.stringify(o));
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
function fixture(){const v=makeComponent('dc',200,150),r=makeComponent('resistor',200,250,[v]),g=makeComponent('ground',250,180,[v,r]);return {version:1,id:'revision4-editor',name:'QA editor v0.9.2',components:[v,r,g],wires:[{id:'wa',points:[{x:150,y:150},{x:150,y:250}]},{id:'wb',points:[{x:250,y:150},{x:250,y:250}]}]};}

// Only native DOM nodes, storage, wall clock and Worker transport are substituted.
// All named functions/events below are extracted verbatim from app.mjs; computed
// response data comes from the real synchronous engine, not a fake result oracle.
function editor(extra={}){
 const elements=new Map(),events=[],timers=new Map(),posts=[],workers=[],saved=new Map(),keyboard=[],downloads=[];let timerId=0,now=0,ctx;
 const document={activeElement:null,querySelectorAll:()=>[],querySelector:()=>({classList:{add(){}}}),addEventListener(type,fn){if(type==='keydown')keyboard.push(fn);},createElement:()=>({setAttribute(){}})};
 const get=id=>{
  if(elements.has(id))return elements.get(id);
  const select=html.match(new RegExp(`<select[^>]*id="${id}"[^>]*>([\\s\\S]*?)</select>`)),input=html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`));
  const output={textContent:''},equivalent={textContent:''},field={querySelector:s=>s==='.field-equivalent'?equivalent:output,append(){}};
  const classes=new Set();
  const el={id,tagName:select?'SELECT':input?'INPUT':'svg',value:'',checked:input?.[0].includes('checked')||false,options:[],dataset:{},disabled:false,textContent:'',style:{},open:false,hidden:false,attributes:new Map(),listeners:[],children:[],
   classList:{add:s=>classes.add(s),remove:s=>classes.delete(s),toggle(s,force){if(force===undefined)force=!classes.has(s);force?classes.add(s):classes.delete(s);return force;},contains:s=>classes.has(s)},
   setAttribute(k,v){this.attributes.set(k,String(v));},removeAttribute(k){this.attributes.delete(k);},hasAttribute(k){return this.attributes.has(k);},
   getBoundingClientRect:()=>({width:1000,height:620}),setPointerCapture(){},querySelectorAll:s=>id==='properties'?el.children:[],querySelector:()=>null,
   matches:()=>false,closest:s=>s==='label'||s==='.field'?field:null,focus(){document.activeElement=this;this.focusValue=this.value;},
   blur(){if(document.activeElement!==this)return;if(this.value!==this.focusValue)this.emit('change');this.emit('focusout');document.activeElement=null;},
   addEventListener(type,fn,capture=false){this.listeners.push({type,fn,capture});},click(){if(!this.disabled)this.onclick?.({target:this});},
   emit(type,init={}){const e={target:this,key:'',ctrlKey:false,metaKey:false,shiftKey:false,defaultPrevented:false,stopped:false,immediate:false,preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;},stopImmediatePropagation(){this.stopped=this.immediate=true;},...init};for(const capture of [true,false])for(const l of this.listeners)if(!e.immediate&&l.type===type&&l.capture===capture)l.fn(e);if(!e.immediate)this['on'+type]?.(e);if(!e.stopped&&this.parent)this.parent['on'+type]?.(e);if(type==='keydown'&&!e.stopped)for(const fn of keyboard)fn(e);return e;},errorOutput:output,equivalentOutput:equivalent};
  let inner='';Object.defineProperty(el,'innerHTML',{get:()=>inner,set:s=>{inner=s;if(select){el.options=[...s.matchAll(/<option(?:\s+[^>]*)?\s+value="([^"]*)"[^>]*>/g)].map(m=>({value:decode(m[1])}));el.value=el.options[0]?.value||'';}}});
  if(select){el.innerHTML=select[1];const selected=select[1].match(/<option[^>]*value="([^"]*)"[^>]*selected[^>]*>/);if(selected)el.value=selected[1];}else el.value=input?.[0].match(/value="([^"]*)"/)?.[1]||'';
  elements.set(id,el);return el;
 };
 for(const [id,type,fallback,allowed]of Object.values(settingFields)){const el=get(id);el.value=String(fallback);el.checked=fallback===true;if(allowed&&!el.options.length)el.options=allowed.map(value=>({value:String(value)}));}
 ctx=vm.createContext({...liveContext(),valueChanged,realInputs,$:get,document,localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)},setTimeout:(fn,delay)=>{timers.set(++timerId,{fn,delay});return timerId;},clearTimeout:id=>timers.delete(id),performance:{now:()=>now},structuredClone,crypto,readSavedProjects,Math,JSON,Number,
  firmwareButton,firmwareEditor:{open(){},refresh(){}},boards:new StoredBoard({storage:{getItem:()=>null,setItem(){},removeItem(){}}}),project:fixture(),selected:null,catalog,byType,makeComponent,pins,format,parseValue,materialGroups,materialsCSV,simulate,topology,snapPoint,magneticPosition,relocateWires,validateProject,validateProperty,validateRating,settingFields,captureSimulation,restoreSimulation,temperatureOf,numericSettings,settingValue,validateSettingInput,fieldEdits:new FieldEdits(),control,controlFraction,controlValue,duplicate,loadExample,examples,appendTrace,liveRate,liveBatch,samplingPlan,scopeTraces,labelLayout,componentBounds,localBounds,ratingsOf,ratingLabels,symbol,modelDefinitions,deviceDetails,devicePicture,deviceVisual,libraryItems,modelStatus,modelSummary,netView,netMembers,signalValues,signalChoice,choiceSignal,signalLabel,signalMembers,anchorLabel,
  category:'Pasivos',availability:'simulatable',collection:'all',favorites:[],recent:[],libraryPreview:'resistor',tool:'select',placing:null,wireStart:null,wirePoints:[],pointer:null,result:null,undoStack:[],redoStack:[],view:{x:0,y:0,w:1000,h:620},liveMode:false,liveState:null,liveTimer:null,inputTimer:null,saveTimer:null,revision:0,requestId:0,pending:null,scopeCursor:null,magnet:null,lastComponentPress:null,lastLabelPress:null,queuedSimulation:null,recoveryBackup:null,pastePending:false,copiedComponent:null,labelsEditing:false,propertyTab:'main',liveOriginWall:0,liveOriginTime:0,liveTrace:null,liveSpan:.02,liveSpeed:1,liveLag:false,placementRotation:0,repeatPlacement:false,previewPoint:null,wirePointLengths:[],netAnchor:null,measurementStart:null,hoverSignal:null,
  worker:{postMessage:m=>posts.push(structuredClone(m)),terminate(){this.ended=true;}},runProgress:{shown:null,update(d){this.shown=d;},hide(){this.shown=null;}},Worker:class{constructor(){workers.push(this);}postMessage(m){posts.push(structuredClone(m));}terminate(){this.ended=true;}},scopeChannels,instrument:{positions:{time:[.25,.75],level:[.35,.65]},traces:[]},currentFlow:{paused:false},esc:escapeHTML,
  toast:m=>events.push(['toast',m]),download:(...args)=>downloads.push(args),render:opts=>{events.push(['render',opts]);if(document.activeElement!==get('project-name'))get('project-name').value=ctx.project.name;},drawScope:()=>events.push(['drawScope']),fit:()=>events.push(['fit']),openProperties:()=>events.push(['openProperties']),animatePanels:(el,fn)=>fn(),
  pointFromEvent:e=>snapPoint({x:e.clientX,y:e.clientY}),rawPoint:e=>({x:e.clientX,y:e.clientY}),symbolView:()=>'-70 -70 140 140',labelScale:()=>1,...extra});
 const run=s=>vm.runInContext(s,ctx);
 for(const p of ['function snapshot(','function historyCompatible(','function changed(','function persist(','function setTool(','function renderLive(','function propertyInput(','function showFieldError(','function renderModelPreview(','function networkInspector(','function assignChannel(','function measureTarget(','function signalTargets(','function highlightSignal(','function clearSignalHighlight(','function renderLibrary(','function renderPreview(','function stationaryPins(','function rotate()','function remove()','function captureSettings()','function applyPreset()','function changeProject(','function saveProject()','function commitProperties()','function resetLiveClock()','function scheduleLive(','function setLive(','function runSimulation(','function replaceWorker()','function cancelSimulation()','worker.onmessage=','worker.onerror=','function speedChanged()','function calculationChanged(','function adjustKnob(','function copySelected()','function beginPaste()','function duplicateSelected()','function commitNumericSettings(','function bindNumericSettings('])run(line(p));
 run(section('function renderProperties(){','function renderChannels()'));run(section('function renderChannels()','let scopeFrame='));run(section('function simulationOptions(){','function resetLiveClock()'));
 run(section("$('schematic').onpointerdown=","$('schematic').onpointermove="));run(line("$('schematic').onpointermove="));run(line('const endPointer='));
 for(const p of ["$('properties').onchange=","$('properties').oninput=","$('properties').onfocusout=","$('properties').onkeydown=","$('properties').onclick=","$('project-name').onchange=","$('rotate-btn').onclick=","$('simulate-btn').onclick=","$('availability').onchange=","$('model-preview').onclick=","$('category-tabs').onclick=","$('component-list').onclick=","$('time-div').onchange=","$('scope-auto').onclick=","$('dialog-content').onclick=","document.addEventListener('keydown'"])run(line(p));
 run("$('project-name').value=project.name;bindNumericSettings();renderChannels()");
 const property=(name,value,kind='property')=>{const el=get('input-'+kind+'-'+name);el.value=value;el.tagName='INPUT';el.dataset={[kind==='wire'?'wireProperty':kind]:name,baseline:value,unit:name==='value'?'Ω':''};el.matches=()=>true;el.parent=get('properties');if(!el.parent.children.includes(el))el.parent.children.push(el);return el;};
 const key=(key,init={})=>keyboard.forEach(fn=>fn({key,target:{tagName:'svg',closest:()=>null},preventDefault(){},ctrlKey:false,metaKey:false,...init}));
 const pointerEvent=(x,y,matches={},init={})=>({button:0,clientX:x,clientY:y,pointerId:1,preventDefault(){},target:{closest:s=>matches[s]||null},...init});
 const click=(x,y,matches={},init={})=>get('schematic').onpointerdown(pointerEvent(x,y,matches,init));
 const move=(x,y,init={})=>get('schematic').onpointermove(pointerEvent(x,y,{},init));
 const reply=(index=posts.length-1)=>{const m=posts[index];assert.ok(m,'No Worker request');let data;try{data={id:m.id,result:simulate(m.project,m.options)};}catch(e){data={id:m.id,error:e.message};}ctx.worker.onmessage({data});return data;};
 return {ctx,get,run,events,timers,posts,workers,saved,downloads,property,key,click,move,now:n=>{now=n;},reply};
}


export {editor};
