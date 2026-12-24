import {valueChanged} from '../dist/parts.mjs';
import {StoredBoard} from '../dist/stored-board.mjs';
import {readSavedProjects} from '../dist/saved-projects.mjs';
import {firmwareButton} from '../dist/firmware-ui.mjs';
import {FieldEdits} from '../dist/field-edits.mjs';
import {modelStatus,modelSummary} from '../dist/library-ui.mjs';
import {numericSettings,settingValue} from '../dist/setting-inputs.mjs';
import test from 'node:test';
import {InstrumentView} from '../dist/instrument.mjs';
import {Worker,MessageChannel} from 'node:worker_threads';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {catalog,byType,makeComponent,pins,format,parseValue} from '../dist/catalog.mjs';
import {simulate,topology} from '../dist/engine.mjs';
import {snapPoint,magneticPosition,relocateWires} from '../dist/geometry.mjs';
import {validateProject,validateProperty,validateRating} from '../dist/project.mjs';
import {settingFields,captureSimulation,restoreSimulation} from '../dist/settings.mjs';
import {control,controlFraction,controlValue,duplicate} from '../dist/controls.mjs';
import {loadExample,examples} from '../dist/examples.mjs';
import {appendTrace,liveRate,liveBatch} from '../dist/live.mjs';
import {samplingPlan} from '../dist/sampling.mjs';
import {measure} from '../dist/scope.mjs';
import {labelLayout} from '../dist/labels.mjs';
import {symbol} from '../dist/symbols.mjs';

const app=readFileSync(new URL('../dist/app.mjs',import.meta.url),'utf8');
const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
const line=prefix=>{const found=app.split(/\r?\n/).find(l=>l.startsWith(prefix));assert.ok(found,`Missing ${prefix}`);return found;};

const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
function fixture(){const v=makeComponent('dc',200,150),r=makeComponent('resistor',200,250,[v]),g=makeComponent('ground',250,180,[v,r]);return {version:1,id:'revision3-editor',name:'Revision 2 editor',components:[v,r,g],wires:[{id:'wa',points:[{x:150,y:150},{x:150,y:250}]},{id:'wb',points:[{x:250,y:150},{x:250,y:250}]}]};}
function editor(extra={}){
 const elements=new Map(),events=[],timers=new Map(),posts=[];let timerId=0;
 const get=id=>{if(!elements.has(id)){
  const select=html.match(new RegExp(`<select[^>]*id="${id}"[^>]*>([\\s\\S]*?)</select>`)),input=html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`));
  const el={value:'',checked:input?.[0].includes('checked')||false,options:[],dataset:{},disabled:false,textContent:'',classList:{add(){},remove(){},toggle(){}},style:{},setAttribute(){},querySelectorAll:()=>[],querySelector:()=>null,focus(){},setPointerCapture(){},getBoundingClientRect:()=>({width:1000,height:620}),click(){this.onclick?.();}};
  let inner='';Object.defineProperty(el,'innerHTML',{get:()=>inner,set:s=>{inner=s;if(select){el.options=[...s.matchAll(/<option value="([^"]*)"/g)].map(m=>({value:m[1]}));el.value=el.options[0]?.value||'';}}});
  if(select)el.innerHTML=select[1];else el.value=input?.[0].match(/value="([^"]*)"/)?.[1]||'';
  elements.set(id,el);
 }return elements.get(id);};
 for(const [id]of Object.values(settingFields))get(id);
 const ctx=vm.createContext({valueChanged,boards:new StoredBoard({storage:{getItem:()=>null,setItem(){},removeItem(){}}}),$:get,firmwareButton,firmwareEditor:{open(){},refresh(){}},fieldEdits:new FieldEdits(),placing:null,placementRotation:0,wirePointLengths:[],netAnchor:null,numericSettings,settingValue,modelStatus,modelSummary,document:{activeElement:null,querySelectorAll:()=>[]},localStorage:{data:new Map(),getItem(k){return this.data.get(k)||null;},setItem(k,v){this.data.set(k,v);}},
  setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},clearTimeout:id=>timers.delete(id),project:fixture(),selected:null,revision:0,requestId:0,pending:null,queuedSimulation:null,
  liveMode:false,liveState:null,liveTrace:null,recoveryBackup:null,result:null,saveTimer:null,liveTimer:null,undoStack:[],redoStack:[],pointer:null,magnet:null,lastComponentPress:null,lastLabelPress:null,
  tool:'select',placing:null,pastePending:false,wireStart:null,wirePoints:[],propertyTab:'main',labelsEditing:false,view:{x:0,y:0,w:1000,h:620},
  instrument:{positions:{time:[.25,.75],level:[.35,.65]},draw(){}},runProgress:{update(){},hide(){}},worker:{postMessage:x=>posts.push(structuredClone(x))},esc:String,format,parseValue,measure,pins,byType,makeComponent,
  duplicate,validateProject,validateProperty,validateRating,captureSimulation,restoreSimulation,relocateWires,snapPoint,magneticPosition,control,controlFraction,controlValue,appendTrace,
  structuredClone,performance,crypto,readSavedProjects,Math,Number,JSON,labelLayout,labelScale:()=>1,pointFromEvent:e=>snapPoint({x:e.clientX||0,y:e.clientY||0}),rawPoint:e=>({x:e.clientX||0,y:e.clientY||0}),
  toast:m=>events.push(['toast',m]),commitProperties(){},resetLiveClock(){},render:()=>events.push(['render']),drawScope(){},renderProperties(){},scheduleLive:()=>events.push(['schedule']),
  persist:()=>events.push(['persist']),renderChannels(){},renderPreview(){},renderLibrary(){},openProperties(){},setTool(){},fit(){},zoom(){},...extra});
 const run=code=>vm.runInContext(code,ctx);for(const prefix of ['function propertyInput(','function showFieldError('])run(line(prefix));
 for(const prefix of ['function snapshot(','function stationaryPins(','function changed(','function rotate()','function remove()','function captureSettings()','function applyPreset()','function duplicateSelected()','function adjustKnob('])run(line(prefix));
 run(line("$('rotate-btn').onclick="));
 run(line('const endPointer='));
 run(line("$('schematic').onpointermove="));
 return {ctx,get,elements,events,timers,posts,run};
}

test('R3-01: real current traces, axis and cursors stay fixed under voltage offset in all mixed layouts',()=>{
 const d=editor(),svg=d.get('scope');svg.clientWidth=900;svg.clientHeight=300;svg.nextElementSibling={style:{}};
 d.get('scope-view').closest=()=>({querySelector:()=>({classList:{toggle(){}}})});globalThis.document={getElementById:d.get};
 try{const p=loadExample('component-dc'),r=simulate(p,{faults:false}),source=p.components.find(c=>c.type==='dc'),resistor=p.components.find(c=>c.type==='resistor');
  near(r.readings[resistor.id].current,.005);d.get('scope-view').value='time';d.get('scope-math').value='none';d.get('cursor-mode').value='level';d.get('scope-statistics').checked=true;
  for(const order of ['VA','AV'])for(const layout of ['together','separate'])for(const vscale of ['auto','1'])for(const ascale of ['auto','.005']){
   const current=order==='VA'?'B':'A',voltage=current==='A'?'B':'A';d.get('channel-'+current.toLowerCase()).value=resistor.id;d.get('channel-'+voltage.toLowerCase()).value=source.id;
   d.get('quantity-a').value=order==='VA'?'voltage':'current';d.get('quantity-b').value=order==='VA'?'current':'voltage';d.get('scope-layout').value=layout;d.get('volts-a').value=vscale;d.get('amps-div').value=ascale;d.get('measure-channel').value=current;
   const view=new InstrumentView(),draw=offset=>{d.get('offset-a').value=String(offset);view.draw({project:p,result:r,liveMode:false});const trace=name=>{
    const m=svg.innerHTML.match(new RegExp(`data-trace="${name}" d="M[^ ]+ ([^H" ]+)[^"\\n]*" clip-path="url\\(#scope-clip-(\\d+)\\)"`));assert.ok(m,svg.innerHTML);
    const clip=svg.innerHTML.match(new RegExp(`<clipPath id="scope-clip-${m[2]}"><rect x="[^"]+" y="([^"]+)" width="[^"]+" height="([^"]+)"`));return {y:+m[1],top:+clip[1],height:+clip[2]};};
    return {a:trace(current),v:trace(voltage),cursor:d.get('cursor-reading').textContent,stats:d.get('scope-measures').innerHTML};};
   const base=draw(0);near(base.a.y,base.a.top+base.a.height*(ascale==='auto'?.125:.25));assert.ok(base.a.y>=base.a.top&&base.a.y<=base.a.top+base.a.height);
   if(ascale!== 'auto')assert.match(base.cursor,/Y1 3 mA · Y2 -3 mA/);
   for(const offset of [5,-5,1.25]){const next=draw(offset);assert.deepEqual(next.a,base.a);assert.equal(next.cursor,base.cursor);assert.equal(next.stats,base.stats);near(next.v.y-base.v.y,vscale==='auto'?0:offset/4*base.v.height);}
  }
 }finally{delete globalThis.document;}
});

const specialIds=['ordinary-id',...Object.getOwnPropertyNames(Object.prototype).filter(id=>/^[A-Za-z0-9_-]{1,80}$/.test(id))];
test('R3-02: unknown and non-string types are rejected at every catalog/project entry point',()=>{
 for(const type of [...specialIds.slice(1),['resistor'],null,5,'missing']){
  const p=fixture();p.components[1].type=type;assert.throws(()=>validateProject(p),/componentes inválidos/);assert.throws(()=>simulate(p),/Componente desconocido/);assert.throws(()=>makeComponent(type,0,0),/Componente desconocido/);
 }
 for(const id of ['component-constructor','component-__proto__','bridge-missing',null,[]])assert.throws(()=>loadExample(id),/Ejemplo desconocido/);
});
test('R3-02: actual import handler is atomic on rejection and allows an immediate valid import with undo/redo',async()=>{
 let input;const p=fixture(),r=simulate(p),x=editor({project:p,result:r,liveState:r.state});x.ctx.document.createElement=()=>input={files:[],click(){}};
 x.run(line('function setLive('));x.run(line('function changeProject('));x.run(line("$('dialog-content').onclick="));x.get('dialog').close=()=>{};
 x.ctx.undoStack=[JSON.stringify({...p,name:'Before'})];x.ctx.redoStack=[JSON.stringify({...p,name:'Redo'})];x.ctx.localStorage.setItem('circuitlab-current',JSON.stringify(p));
 const before=JSON.stringify({project:x.ctx.project,result:x.ctx.result,liveState:x.ctx.liveState,undo:x.ctx.undoStack,redo:x.ctx.redoStack,backup:x.ctx.localStorage.getItem('circuitlab-current')});
 for(const type of ['constructor','toString','__proto__',['resistor']]){
  const invalid=structuredClone(p);invalid.name='Invalid candidate';invalid.components[1].type=type;
  await x.run("$('dialog-content').onclick({target:{closest:()=>({id:'import-project',dataset:{}})}})");input.files=[{size:500,text:async()=>JSON.stringify(invalid)}];await input.onchange();
  assert.equal(JSON.stringify({project:x.ctx.project,result:x.ctx.result,liveState:x.ctx.liveState,undo:x.ctx.undoStack,redo:x.ctx.redoStack,backup:x.ctx.localStorage.getItem('circuitlab-current')}),before);
  assert.equal(x.events.at(-1)[0],'toast');assert.match(x.events.at(-1)[1],/componentes inválidos/);
 }
 const valid=loadExample('divider');await x.run("$('dialog-content').onclick({target:{closest:()=>({id:'import-project',dataset:{}})}})");input.files=[{size:500,text:async()=>JSON.stringify(valid)}];await input.onchange();
 assert.equal(x.ctx.project.id,valid.id);near(simulate(x.ctx.project).readings[valid.components[2].id].voltage,5);assert.equal(x.ctx.undoStack.length,2);assert.equal(x.ctx.redoStack.length,0);
 x.run("$('undo-btn').onclick()");assert.equal(x.ctx.project.id,p.id);near(simulate(x.ctx.project).readings[p.components[1].id].voltage,5);x.run("$('redo-btn').onclick()");assert.equal(x.ctx.project.id,valid.id);
});
test('R3-02: all legal prototype-like IDs preserve RC/RL responses and serialized continuation',()=>{
 for(const example of ['charge','rl']){
  const base=loadExample(example),id=base.components[2].id,options={mode:'transient',duration:.001,steps:100,faults:false},expected=simulate(base,options),expectedNext=simulate(base,{...options,initialState:expected.state});
  for(const special of specialIds){const p=structuredClone(base);p.components[2].id=special;validateProject(p);const r=simulate(p,options),next=simulate(p,{...options,initialState:structuredClone(r.state)});
   assert.ok(Object.hasOwn(r.readings,special));assert.ok(Object.hasOwn(r.state.history,special));assert.ok(Object.hasOwn(next.state.history,special));
   for(let i=1;i<=100;i++){near(r.series[i].readings[special].voltage,expected.series[i].readings[id].voltage,1e-12);near(next.series[i].readings[special].current,expectedNext.series[i].readings[id].current,1e-12);}
   near(next.state.time,.002,1e-12);
  }
 }
});
async function transfer(value){const {port1,port2}=new MessageChannel();try{const message=once(port2,'message');port1.postMessage(value);return (await message)[0];}finally{port1.close();port2.close();}}
test('R3-02: naturally failed components remain failed through actual message transfer and continuation',async()=>{
 for(const id of specialIds){const p=loadExample('fault-resistor'),c=p.components[2];c.id=id;const r=simulate(p,{mode:'transient',duration:1,steps:1000}),copied=await transfer(r.state);
  assert.equal(r.readings[id].effect.failed,true);assert.ok(Object.hasOwn(copied.damage,id));assert.equal(copied.damage[id].failed,true);
  const options={mode:'transient',duration:.001,steps:100},next=simulate(p,{...options,initialState:copied}),direct=simulate(p,{...options,initialState:r.state});
  assert.equal(next.readings[id].effect.failed,true);assert.ok(Math.abs(next.readings[id].current)<1e-8);near(next.readings[id].current,direct.readings[id].current,1e-18);near(next.startTime,1);near(next.state.time,1.001);
  const repaired=simulate(p,{...options,initialState:next.state,faults:false});assert.ok(Math.abs(repaired.readings[id].current)>.09);
 }
});
test('R3-02: real simulation Worker retains special IDs and failed state across two messages',async()=>{
 const url=new URL('../dist/simulation-worker.mjs',import.meta.url).href;
 const worker=new Worker(`const {parentPort}=require('node:worker_threads');globalThis.self={postMessage:v=>parentPort.postMessage(v)};import(${JSON.stringify(url)}).then(()=>{parentPort.on('message',data=>self.onmessage({data}));parentPort.postMessage('ready')})`,{eval:true});
 try{await once(worker,'message');const p=loadExample('fault-resistor');p.components[2].id='__proto__';const ask=async(id,options)=>{const response=once(worker,'message');worker.postMessage({id,project:p,options});const [data]=await response;assert.equal(data.error,undefined);return data.result;};
  const a=await ask(1,{mode:'transient',duration:1,steps:1000});assert.ok(Object.hasOwn(a.readings,'__proto__'));assert.equal(a.state.damage.__proto__.failed,true);
  const b=await ask(2,{mode:'transient',duration:.001,steps:100,initialState:a.state});assert.equal(b.readings.__proto__.effect.failed,true);assert.ok(Math.abs(b.readings.__proto__.current)<1e-8);near(b.startTime,1);
 }finally{await worker.terminate();}
});
test('R3-02: special wire IDs report finite current/overload; labels and stale readings stay complete',()=>{
 const p=fixture();for(const special of specialIds){const q=structuredClone(p);q.components[1].id=special;q.wires[0].id=special+'-wire';
  // Keep wire and component IDs unique while exercising both dictionaries separately.
  const r=simulate(q,{faults:false}),labels=labelLayout(q);assert.equal(Object.values(labels).length,q.components.length);assert.ok(Object.hasOwn(labels,special));assert.equal(labels[special].lines.length,2);
  const x=editor({project:q,result:{...r,readings:{}}});x.run(line('function renderReadings()'));x.run('renderReadings()');assert.match(x.get('readings-body').innerHTML,/Sin muestra actual/);
  const wire=structuredClone(p);wire.wires[0].id=special;wire.wires[0].maxCurrent=.001;const current=simulate(wire,{faults:false}).wireEffects[special];near(current.current,.005);assert.equal(current.overloaded,true);
 }
});

function clockEditor(){let wall=0;const p=loadExample('charge-real'),x=editor({project:p,performance:{now:()=>wall},samplingPlan,liveRate,liveBatch,liveOriginTime:0,liveOriginWall:0});
 x.get('duration').value='5';x.get('steps').value='400';x.get('analysis').value='transient';x.get('time-div').value='auto';x.get('live-speed').value='1';x.get('faults-toggle').checked=false;
 x.run(app.slice(app.indexOf('function simulationOptions()'),app.indexOf('function resetLiveClock()')));
 for(const prefix of ['function resetLiveClock(','function scheduleLive(','function setLive(','function runSimulation(','worker.onmessage=','function speedChanged('])x.run(line(prefix));
 x.run(line("$('simulate-btn').onclick="));
 const respond=(post,result=simulate(post.project,post.options))=>x.ctx.worker.onmessage({data:{id:post.id,result}});
 const tick=value=>{wall=value;const fn=x.timers.get(x.ctx.liveTimer);if(fn){x.timers.delete(x.ctx.liveTimer);fn();}else x.run('runSimulation(false)');};
 return {...x,tick,respond,wall:value=>wall=value};
}
test('R3-03: speed change rejects pending old-speed batch and advances from accepted state at the new rate',()=>{
 const x=clockEditor();x.run('setLive(true)');assert.equal(x.posts.length,0);x.tick(35);const first=x.posts[0];x.respond(first);
 const accepted=x.ctx.liveState,trace=x.ctx.liveTrace,previous=x.ctx.result;accepted.damage.savedFault={failed:true};x.tick(70);assert.equal(x.posts.length,2);const stale=x.posts[1];
 x.get('live-speed').value='.001';x.run("$('live-speed').onchange()");assert.equal(x.ctx.liveState,accepted);assert.equal(x.ctx.liveTrace,trace);assert.equal(x.ctx.result,previous);assert.equal(x.posts.length,2);
 x.respond(stale);assert.equal(x.ctx.liveState,accepted);assert.equal(x.posts.length,2);assert.equal(x.ctx.pending,null);
 x.tick(105);assert.equal(x.posts.length,3);near(x.posts[2].options.initialState.time,accepted.time);assert.equal(x.posts[2].options.initialState.damage.savedFault.failed,true);x.respond(x.posts[2]);
 near(x.ctx.liveState.time,accepted.time+35e-6,1e-12);x.tick(140);x.respond(x.posts[3]);near(x.ctx.liveState.time,accepted.time+70e-6,1e-12);
 const cap=x.ctx.project.components.find(c=>c.type==='capacitor');assert.ok(x.ctx.liveState.readings[cap.id].voltage>accepted.readings[cap.id].voltage);
});
test('R3-03: rapid speed changes coalesce, t=0 never runs ahead, and pause discards automatic queued work',()=>{
 const x=clockEditor();x.run('setLive(true)');x.tick(35);for(const speed of ['.001','.1','10']){x.get('live-speed').value=speed;x.run("$('live-speed').onchange()");}
 assert.equal(x.posts.length,1);x.respond(x.posts[0]);assert.equal(x.posts.length,1);assert.equal(x.ctx.liveState,null);x.tick(70);assert.equal(x.posts.length,2);near(x.posts[1].options.duration,.35);x.respond(x.posts[1]);near(x.ctx.liveState.time,.35);
 x.tick(105);const pausedState=x.ctx.liveState,pausedTrace=x.ctx.result;x.get('live-speed').value='.001';x.run("$('live-speed').onchange()");assert.ok(x.ctx.queuedSimulation);x.run('setLive(false)');assert.equal(x.ctx.queuedSimulation,null);const count=x.posts.length;x.respond(x.posts.at(-1));
 assert.equal(x.posts.length,count);assert.equal(x.ctx.liveState,pausedState);assert.equal(x.ctx.result,pausedTrace);assert.equal(x.ctx.pending,null);assert.equal(x.get('simulate-btn').disabled,false);
});
test('R3-03: pause alone keeps the last accepted sample; stale errors cannot stop the new-speed run',()=>{
 for(const response of ['result','error']){const x=clockEditor();x.run('setLive(true)');x.tick(35);x.respond(x.posts[0]);const state=x.ctx.liveState,trace=x.ctx.result;x.tick(70);const pending=x.posts[1];
  if(response==='result'){x.run('setLive(false)');x.respond(pending);assert.equal(x.ctx.liveMode,false);assert.equal(x.posts.length,2);}
  else{x.get('live-speed').value='.001';x.run("$('live-speed').onchange()");x.ctx.worker.onmessage({data:{id:pending.id,error:'Obsolete error'}});assert.equal(x.ctx.liveMode,true);assert.equal(x.events.some(e=>e[0]==='toast'),false);x.tick(105);assert.equal(x.posts.length,3);}
  assert.equal(x.ctx.liveState,state);assert.equal(x.ctx.result,trace);
 }
});

test('Live simulation leaves its settings menu open and the unified button can pause and resume',()=>{
 const x=clockEditor();x.get('simulation-playback').value='live';x.get('simulation-menu').open=true;
 x.run("$('simulate-btn').onclick()");assert.equal(x.ctx.liveMode,true);x.tick(35);assert.equal(x.get('simulation-menu').open,true);assert.equal(x.get('simulate-btn').disabled,false);assert.equal(x.get('simulate-btn').textContent,'■ Pausar');x.respond(x.posts[0]);
 const state=x.ctx.liveState,trace=x.ctx.result;x.run("$('simulate-btn').onclick()");assert.equal(x.ctx.liveMode,false);assert.equal(x.get('simulate-btn').disabled,false);
 x.run("$('simulate-btn').onclick()");assert.equal(x.ctx.liveMode,true);assert.equal(x.ctx.liveState,state);assert.equal(x.ctx.result,trace);x.tick(70);assert.equal(x.get('simulation-menu').open,true);x.respond(x.posts[1]);assert.ok(x.ctx.liveState.time>state.time);
});
test('Unified simulation supports a single capture and DC without starting a continuous scheduler',()=>{
 for(const mode of ['transient','dc']){const x=clockEditor();x.get('analysis').value=mode;x.get('simulation-playback').value='single';x.get('simulation-menu').open=true;x.run("$('simulate-btn').onclick()");assert.equal(x.ctx.liveMode,false);assert.equal(x.posts.length,1);assert.equal(x.posts[0].options.mode,mode);assert.equal(x.get('simulation-menu').open,false);x.respond(x.posts[0]);assert.equal(x.get('simulate-btn').disabled,false);}
});
test('Unified live start exposes solver errors and leaves the control ready to try again',()=>{
 const x=clockEditor();x.get('simulation-playback').value='live';x.run("$('simulate-btn').onclick()");x.tick(35);x.ctx.worker.onmessage({data:{id:x.posts[0].id,error:'Circuito singular'}});
 assert.equal(x.ctx.liveMode,false);assert.equal(x.get('simulate-btn').disabled,false);assert.equal(x.get('scope-status').textContent,'REVISAR');assert.ok(x.events.some(e=>e[0]==='toast'&&e[1]==='Circuito singular'));
});

test('R3-04: Delete during move/label/knob gesture finishes it and supports separate undo and redo',()=>{
 for(const type of ['move','label','knob'])for(const moved of [false,true]){
  const p=fixture(),c=type==='knob'?makeComponent('pot',400,300,p.components):p.components[1];if(type==='knob')p.components.push(c);const x=editor({project:p,selected:c.id}),original=JSON.stringify(p);
  x.ctx.pointer={type,id:c.id,original,oldPins:pins(c),tetherIds:['tether-a','tether-b'],start:{x:c.x,y:c.y},x:c.x,y:c.y,startY:0,fraction:.5,moved:false};
  if(moved){x.run("$('schematic').onpointermove({clientX:250,clientY:300})");if(type==='knob')assert.notEqual(c.position,.5);assert.equal(x.ctx.pointer.moved,true);}
  const final=JSON.stringify(p);let keydown;x.ctx.document.addEventListener=(event,fn)=>keydown=fn;x.run(line("document.addEventListener('keydown'"));keydown({key:'Delete',target:{tagName:'svg'},preventDefault(){}});
  assert.equal(x.ctx.pointer,null);assert.equal(x.ctx.project.components.some(o=>o.id===c.id),false);assert.equal(x.ctx.undoStack.length,moved?2:1);
  x.run("$('schematic').onpointermove({clientX:300,clientY:400})");x.run("$('schematic').onpointerup()");x.run("$('undo-btn').onclick()");assert.equal(JSON.stringify(x.ctx.project),final);
  if(moved){x.run("$('undo-btn').onclick()");assert.equal(JSON.stringify(x.ctx.project),original);x.run("$('redo-btn').onclick()");assert.equal(JSON.stringify(x.ctx.project),final);}
  x.run("$('redo-btn').onclick()");assert.equal(x.ctx.project.components.some(o=>o.id===c.id),false);
 }
});
test('R3-04: stale move/label/knob pointer and removed knob are harmless',()=>{
 for(const type of ['move','label','knob']){const x=editor({pointer:{type,id:'missing',moved:false}});x.run("$('schematic').onpointermove({clientX:50,clientY:50})");assert.equal(x.ctx.pointer,null);x.run("adjustKnob('missing',1)");}
});
test('R3-05: 85 gestures, ordinary edits and redo enforce 80 snapshots while preserving reachable history',()=>{
 const x=editor(),id=x.ctx.project.components[1].id;for(let i=0;i<85;i++){x.ctx.pointer={type:'label',id,original:JSON.stringify(x.ctx.project),moved:true};x.ctx.project.components[1].labelOffset={x:i+1,y:0};x.run("$('schematic').onpointerup()");assert.ok(x.ctx.undoStack.length<=80);}
 assert.equal(x.ctx.undoStack.length,80);for(let i=0;i<80;i++)x.run("$('undo-btn').onclick()");assert.equal(x.ctx.undoStack.length,0);assert.equal(x.ctx.project.components[1].labelOffset.x,5);assert.equal(x.ctx.redoStack.length,80);
 for(let i=0;i<80;i++){x.run("$('redo-btn').onclick()");assert.ok(x.ctx.undoStack.length<=80);}assert.equal(x.ctx.project.components[1].labelOffset.x,85);assert.equal(x.ctx.redoStack.length,0);
 x.ctx.undoStack=Array(95).fill(JSON.stringify(x.ctx.project));x.run('snapshot()');assert.equal(x.ctx.undoStack.length,80);x.ctx.redoStack=[JSON.stringify({...x.ctx.project,name:'Remaining'}),JSON.stringify({...x.ctx.project,name:'Redo'})];x.ctx.undoStack=Array(95).fill(JSON.stringify(x.ctx.project));x.run("$('redo-btn').onclick()");assert.equal(x.ctx.undoStack.length,80);assert.equal(x.ctx.redoStack.length,1);assert.equal(x.ctx.project.name,'Redo');
});

test('R3-06: Zener cutoff leakage matches circuit solution and balances KCL/power through all operating regions',()=>{
 for(const resistance of [1000,1e9])for(const voltage of [0,3,-3,12,-12,5.1,.7,-.7]){
  const p=loadExample('component-zener'),[source,series,zener]=p.components;source.value=voltage;series.value=resistance;const result=simulate(p,{faults:false}),r=result.readings[zener.id];
  if(resistance===1e9&&voltage===3){near(r.voltage,-2.5,1e-12);near(r.current,-.5e-9,1e-18);near(r.power,1.25e-9,1e-18);}
  near(r.current,-result.readings[series.id].current,1e-12);for(const node of result.topology.nodes.keys()){let sum=0;for(const c of p.components)result.topology.cp[c.id].forEach((n,i)=>{if(n===node)sum+=result.readings[c.id].terminalCurrents[i];});near(sum,0,1e-12);}
  near(Object.values(result.readings).reduce((s,r)=>s+r.power,0),0,1e-11);assert.ok(r.power>=0);
  const transient=simulate(p,{mode:'transient',duration:.001,steps:10,faults:false}),resume=simulate(p,{mode:'transient',duration:.001,steps:10,initialState:structuredClone(transient.state),faults:false});near(resume.readings[zener.id].current,r.current,1e-12);
 }
});


