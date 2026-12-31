import {liveContext} from './live-context.mjs';
import {valueChanged} from '../dist/parts.mjs';
import {firmwareButton} from '../dist/firmware-ui.mjs';
import {modelDefinitions} from '../dist/model-definitions.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {FieldEdits} from '../dist/field-edits.mjs';
import {numericSettings,settingValue,validateSettingInput} from '../dist/setting-inputs.mjs';
import {catalog,byType,makeComponent,pins,format,parseValue} from '../dist/catalog.mjs';
import {validateProject,validateProperty,validateRating} from '../dist/project.mjs';
import {settingFields,captureSimulation,restoreSimulation,temperatureOf} from '../dist/settings.mjs';
import {ratingsOf,ratingLabels} from '../dist/ratings.mjs';
import {snapPoint,magneticPosition,relocateWires} from '../dist/geometry.mjs';
import {duplicate,control,controlFraction,controlValue} from '../dist/controls.mjs';
import {componentBounds,localBounds} from '../dist/labels.mjs';
import {symbol,turnClass} from '../dist/symbols.mjs';
import {modelStatus,modelSummary} from '../dist/library-ui.mjs';

const app=readFileSync(new URL('../dist/app.mjs',import.meta.url),'utf8');
const line=prefix=>{
 const found=app.split(/\r?\n/).find(l=>l.startsWith(prefix));
 assert.ok(found,`Missing actual handler: ${prefix}`);return found;
};
const section=(start,end)=>{
 const first=app.indexOf(start),last=app.indexOf(end,first+start.length);
 assert.ok(first>=0&&last>first,`Missing handler section: ${start}`);return app.slice(first,last);
};
const escapeHTML=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function fixture(){
 const v=makeComponent('dc',200,150),r=makeComponent('resistor',200,250,[v]);
 return {version:1,id:'ux-editor',name:'Editor UX',components:[v,r],wires:[]};
}

// Native events are dispatched through the real app handlers, with capture
// listeners preceding delegated handlers. No browser, storage or QA files are used.
function editor(extra={}){
 const elements=new Map(),calls=[],saved=new Map(),keyboard=[];
 let ctx;
 const document={activeElement:null,querySelectorAll:()=>[],addEventListener(type,fn){if(type==='keydown')keyboard.push(fn);}};
 const get=id=>{
  if(elements.has(id))return elements.get(id);
  const output={textContent:''},field={querySelector:()=>output,append(){}};
  const el={id,value:'',dataset:{},checked:false,options:[],disabled:false,textContent:'',innerHTML:'',style:{},attributes:new Map(),listeners:[],
   classList:{add(){},remove(){},toggle(){}},setAttribute(k,v){this.attributes.set(k,String(v));},removeAttribute(k){this.attributes.delete(k);},
   getBoundingClientRect:()=>({width:1000,height:620}),setPointerCapture(){},querySelectorAll:()=>[],querySelector:()=>null,
   matches:()=>false,closest(selector){return selector==='.field'||selector==='label'?field:null;},
   focus(){document.activeElement=this;this.focusValue=this.value;},
   blur(){if(document.activeElement!==this)return;if(this.value!==this.focusValue)this.emit('change');this.emit('focusout');document.activeElement=null;},
   addEventListener(type,fn,capture=false){this.listeners.push({type,fn,capture});},
   click(){this.onclick?.({target:this});},
   emit(type,init={}){
    const event={target:this,key:'',ctrlKey:false,metaKey:false,defaultPrevented:false,stopped:false,immediate:false,
     preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;},stopImmediatePropagation(){this.stopped=this.immediate=true;},...init};
    for(const capture of [true,false])for(const listener of this.listeners)if(!event.immediate&&listener.type===type&&listener.capture===capture)listener.fn(event);
    if(!event.immediate)this['on'+type]?.(event);
    if(!event.stopped&&this.parent)this.parent['on'+type]?.(event);
    if(type==='keydown'&&!event.stopped)for(const fn of keyboard)fn(event);
    return event;
   },errorOutput:output};elements.set(id,el);return el;
 };
 for(const [id,type,fallback,allowed]of Object.values(settingFields)){
  const el=get(id);el.value=String(fallback);el.checked=fallback===true;el.options=(allowed||[]).map(value=>({value:String(value)}));
 }
 const p=fixture();
 ctx=vm.createContext({...liveContext(),valueChanged,firmwareButton,firmwareEditor:{open(){},refresh(){}},$:get,document,project:p,selected:p.components[1].id,fieldEdits:new FieldEdits(),numericSettings,settingValue,validateSettingInput,
  catalog,byType,makeComponent,pins,format,parseValue,validateProject,validateProperty,validateRating,settingFields,captureSimulation,restoreSimulation,temperatureOf,
  ratingsOf,ratingLabels,snapPoint,magneticPosition,relocateWires,duplicate,control,controlFraction,controlValue,componentBounds,localBounds,symbol,turnClass,modelStatus,modelSummary,modelDefinitions,
  structuredClone,crypto,performance:{now:()=>1000},Math,Number,JSON,esc:escapeHTML,
  undoStack:[],redoStack:[],revision:0,result:null,liveMode:false,liveState:null,liveTrace:null,pointer:null,magnet:null,
  pending:null,queuedSimulation:null,worker:{},runProgress:{update(){},hide(){}},liveLag:false,scheduleLive(){},
  tool:'select',placing:null,placementRotation:0,pastePending:false,copiedComponent:null,repeatPlacement:false,previewPoint:null,
  wireStart:null,wirePoints:[],wirePointLengths:[],measurementStart:null,netAnchor:null,lastComponentPress:null,lastLabelPress:null,labelsEditing:false,
  recent:[],propertyTab:'main',view:{x:0,y:0,w:1000,h:620},instrument:{positions:{time:[.25,.75],level:[.35,.65]}},
  localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)},
  toast:m=>calls.push(['toast',m]),changed:()=>{ctx.revision++;calls.push(['changed']);},persist:()=>{ctx.captureSettings();calls.push(['persist']);},
  drawScope:()=>calls.push(['drawScope']),calculationChanged:()=>{ctx.revision++;ctx.captureSettings();calls.push(['calculationChanged']);},
  renderLibrary(){},renderChannels(){},render:()=>calls.push(['render']),resetLiveClock(){},openProperties:()=>calls.push(['openProperties']),
  networkInspector:()=>'',symbolView:()=>'-70 -70 140 140',measureTarget(){},labelScale:()=>1,
  pointFromEvent:e=>snapPoint({x:e.clientX,y:e.clientY}),rawPoint:e=>({x:e.clientX,y:e.clientY}),...extra});
 const run=source=>vm.runInContext(source,ctx);
 for(const prefix of ['function snapshot(','function stationaryPins(','function propertyInput(','function showFieldError(',
  'function commitNumericSettings(','function bindNumericSettings(','function captureSettings()','function renderPreview(','function setTool(','function rotate()','function remove()'])run(line(prefix));
 run(section('function renderProperties(){','function renderChannels()'));
 for(const prefix of ["$('properties').onchange=","$('properties').oninput=","$('properties').onfocusout=","$('properties').onkeydown="])run(line(prefix));
 run(line('const endPointer='));run(line("document.addEventListener('keydown'"));
 run(section("$('schematic').onpointerdown=","$('schematic').onpointermove="));
 run('bindNumericSettings()');
 const property=(name,value,kind='property')=>{
  const el=get('input-'+kind+'-'+name);el.value=value;el.dataset={[kind==='wire'?'wireProperty':kind]:name,baseline:value,unit:name==='value'?'Ω':''};
  el.matches=()=>true;el.parent=get('properties');return el;
 };
 const key=(key,target={tagName:'svg',closest:()=>null})=>keyboard.forEach(fn=>fn({key,target,preventDefault(){},ctrlKey:false,metaKey:false}));
 const click=(x,y,matches={})=>get('schematic').onpointerdown({button:0,clientX:x,clientY:y,pointerId:1,preventDefault(){},target:{closest:s=>matches[s]||null}});
 return {ctx,get,calls,saved,run,property,key,click};
}

test('UX editor: an invalid draft survives rendering without mutating the circuit, revision or autosave',()=>{
 const x=editor(),c=x.ctx.project.components[1],input=x.property('value','1 kΩ');
 input.value='4,7 banana';input.emit('input');assert.equal(input.emit('focusout').target.value,'4,7 banana');
 assert.equal(c.value,1000);assert.equal(x.ctx.revision,0);assert.equal(x.ctx.undoStack.length,0);
 assert.equal(input.attributes.get('aria-invalid'),'true');assert.match(input.errorOutput.textContent,/inválido/i);
 x.run('renderProperties()');assert.match(x.get('properties').innerHTML,/value="4,7 banana"/);assert.match(x.get('properties').innerHTML,/aria-invalid="true"/);
 x.run('captureSettings()');assert.equal(JSON.parse(JSON.stringify(x.ctx.project)).components[1].value,1000);
 assert.equal(x.calls.some(c=>c[0]==='persist'||c[0]==='changed'),false);
});

test('UX editor: comma/prefix Enter followed by blur creates one undo; Escape restores confirmed value',()=>{
 const x=editor(),c=x.ctx.project.components[1],input=x.property('value','1 kΩ');
 input.focus();input.value='4,7 kΩ';input.emit('input');input.emit('keydown',{key:'Enter'});input.blur();
 assert.equal(c.value,4700);assert.equal(x.ctx.undoStack.length,1);assert.equal(JSON.parse(x.ctx.undoStack[0]).components[1].value,1000);
 assert.equal(input.value,'4.7 kΩ');assert.equal(x.ctx.fieldEdits.drafts.size,0);
 input.value='garbage';input.emit('input');input.emit('focusout');assert.equal(x.ctx.fieldEdits.drafts.size,1);
 input.emit('keydown',{key:'Escape'});assert.equal(x.ctx.fieldEdits.drafts.size,0);assert.equal(c.value,4700);assert.equal(x.ctx.undoStack.length,1);
 assert.match(x.get('properties').innerHTML,/value="4\.7 kΩ"/);
});

test('UX editor: an untouched compact display preserves full internal precision',()=>{
 const x=editor(),c=x.ctx.project.components[1];c.value=1234.567890123;
 const input=x.property('value',format(c.value,'Ω'));input.emit('focusout');
 assert.equal(c.value,1234.567890123);assert.equal(x.ctx.undoStack.length,0);assert.equal(x.ctx.revision,0);
});

test('UX settings: autosave consumes confirmed values and a rejected multi-field commit is atomic',()=>{
 const x=editor(),duration=x.get('duration'),steps=x.get('steps');duration.value='1';x.run('captureSettings()');
 assert.equal(x.ctx.project.simulation.duration,.02);
 duration.value='.1';steps.value='1';assert.equal(x.run('commitNumericSettings()'),false);
 assert.equal(settingValue(duration),'0.02');assert.equal(settingValue(steps),'400');x.run('captureSettings()');assert.equal(x.ctx.project.simulation.duration,.02);
 duration.value='not a time';duration.emit('change');assert.equal(settingValue(duration),'0.02');assert.equal(duration.attributes.get('aria-invalid'),'true');
 duration.emit('keydown',{key:'Escape'});assert.equal(duration.value,'0.02');assert.equal(duration.attributes.get('aria-invalid'),'false');
});

test('UX settings: confirming the voltage center redraws and saves; Auto resets the confirmed center',()=>{
 const x=editor();x.run(line("$('time-div').onchange="));x.run(line("$('scope-auto').onclick="));
 const input=x.get('offset-a');input.focus();input.value='5';input.emit('input');
 const before=x.calls.length;input.emit('keydown',{key:'Enter'});
 assert.equal(settingValue(input),'5');
 assert.ok(x.calls.slice(before).some(call=>call[0]==='drawScope'),'Confirmed offset must redraw the scope');
 assert.ok(x.calls.slice(before).some(call=>call[0]==='persist'),'Confirmed offset must be saved');
 assert.equal(x.ctx.project.simulation.offsetA,5);
 x.get('scope-auto').onclick();assert.equal(input.value,'0');assert.equal(settingValue(input),'0');assert.equal(x.ctx.project.simulation.offsetA,0);
});

test('UX settings: Save confirms a focused duration and rejects an older pending calculation',()=>{
 const x=editor();x.run(line('function commitProperties()'));x.run(line('function saveProject()'));x.run(line('function calculationChanged('));
 x.ctx.runSimulation=notify=>{x.calls.push(['runSimulation',notify,Number(settingValue(x.get('duration')))]);if(x.ctx.pending)x.ctx.queuedSimulation={notify};};
 x.run(line('worker.onmessage='));x.ctx.pending={id:1,revision:0,options:{duration:.02},notify:true};
 const duration=x.get('duration');duration.focus();duration.value='.1';duration.emit('input');
 // Ctrl+S saves while the field still has focus, without a native blur/change.
 duration.emit('keydown',{key:'s',ctrlKey:true});assert.equal(settingValue(duration),'0.1');
 assert.equal(x.ctx.project.simulation.duration,.1);assert.ok(x.ctx.revision>0,'Confirming a changed duration must invalidate pending work');
 x.ctx.worker.onmessage({data:{id:1,result:{mode:'transient',duration:.02,steps:2,state:{time:.02},topology:{reference:{automatic:false}},warnings:[],readings:{}}}});
 assert.equal(x.ctx.result,null,'An old-duration response must not become the current result');
 assert.ok(x.calls.some(call=>call[0]==='runSimulation'&&call[2]===.1));
});

test('UX editor: rotating the placement preview and repeating calibrated copies never rotates the selected component',()=>{
 const x=editor(),old=x.ctx.project.components[1],original=JSON.stringify(x.ctx.project);x.ctx.copiedComponent=structuredClone(old);x.ctx.copiedComponent.value=4700;
 x.ctx.placing='resistor';x.ctx.pastePending=true;x.ctx.placementRotation=90;x.ctx.repeatPlacement=true;
 x.ctx.previewPoint={x:500,y:350};x.key('r');assert.equal(x.ctx.placementRotation,180);assert.equal(JSON.stringify(x.ctx.project),original);
 assert.equal(x.ctx.undoStack.length,0);x.run('renderPreview()');assert.match(x.get('preview-layer').innerHTML,/rotate\(180\)/);
 x.click(500,350);x.click(700,350);const copies=x.ctx.project.components.slice(2);
 assert.equal(copies.length,2);assert.deepEqual(copies.map(c=>c.value),[4700,4700]);assert.deepEqual(copies.map(c=>c.rotation),[180,180]);
 assert.equal(old.rotation,0);assert.equal(new Set(x.ctx.project.components.map(c=>c.id)).size,4);assert.equal(new Set(x.ctx.project.components.map(c=>c.ref)).size,4);
 assert.equal(x.ctx.undoStack.length,2);assert.equal(x.ctx.placing,'resistor');validateProject(x.ctx.project);
 x.key('Escape');assert.equal(x.ctx.placing,null);assert.equal(x.ctx.pastePending,false);assert.equal(x.get('preview-layer').innerHTML,'');
});

test('UX editor: a copied preview snaps to its original and matches the eventual placement',()=>{
 const x=editor(),original=x.ctx.project.components[1];x.ctx.copiedComponent=structuredClone(original);
 x.ctx.placing='resistor';x.ctx.pastePending=true;x.ctx.placementRotation=0;
 x.run('renderPreview({x:310,y:250})');assert.match(x.get('preview-layer').innerHTML,/translate\(300,250\)/);
 x.click(310,250);const copy=x.ctx.project.components.at(-1);assert.equal(copy.x,300);assert.equal(copy.y,250);
 const pot=makeComponent('pot',600,500);pot.position=.9;x.ctx.copiedComponent=pot;x.ctx.placing='pot';x.ctx.pastePending=true;
 x.run('renderPreview({x:800,y:500})');assert.ok(x.get('preview-layer').innerHTML.includes(symbol(pot)),'Copied preview must retain the wiper setting');
});

test('UX editor: Backspace retracts complete routing clicks without deleting another selected component',()=>{
 const x=editor(),p=x.ctx.project,selected=p.components[1].id,a=p.components[0],b=p.components[1],start=pins(a)[0],end=pins(b)[0];
 x.click(start.x,start.y,{'[data-pin]':{dataset:{pin:a.id+':0'}}});x.click(300,400);x.click(400,450);
 assert.equal(x.ctx.wirePoints.length,5);x.key('Backspace');assert.equal(x.ctx.wirePoints.length,3);x.key('Backspace');assert.equal(x.ctx.wirePoints.length,1);
 assert.equal(x.ctx.selected,selected);assert.equal(p.components.length,2);assert.equal(x.ctx.undoStack.length,0);
 x.click(end.x,end.y,{'[data-pin]':{dataset:{pin:b.id+':0'}}});assert.equal(p.wires.length,1);assert.equal(x.ctx.undoStack.length,1);validateProject(p);
 x.click(start.x,start.y,{'[data-pin]':{dataset:{pin:a.id+':0'}}});x.key('Backspace');assert.equal(x.ctx.wireStart,null);
 assert.equal(p.components.length,2);assert.equal(p.wires.length,1);assert.equal(x.ctx.undoStack.length,1);
});

test('UX editor: label editing cannot steal a placement gesture or reset an existing label',()=>{
 const x=editor(),c=x.ctx.project.components[1];c.labelOffset={x:15,y:20};x.ctx.labelsEditing=true;
 x.ctx.placing='capacitor';x.ctx.placementRotation=90;x.ctx.repeatPlacement=true;
 x.ctx.lastLabelPress={id:c.id,time:900,x:500,y:350};
 x.click(500,350,{'[data-label]':{dataset:{label:c.id}},'[data-id]':{dataset:{id:c.id}}});
 assert.deepEqual(c.labelOffset,{x:15,y:20});assert.equal(x.ctx.project.components.length,3);assert.equal(x.ctx.project.components[2].type,'capacitor');
});
