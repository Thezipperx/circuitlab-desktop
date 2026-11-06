import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadExample} from '../dist/examples.mjs';
import {simulate,topology} from '../dist/engine.mjs';
import {makeComponent,pins,format} from '../dist/catalog.mjs';
import {scopeTraces} from '../dist/scope.mjs';
import {signalChoice} from '../dist/net-ui.mjs';
import {validateProject} from '../dist/project.mjs';
import {numericSettings,settingValue} from '../dist/setting-inputs.mjs';
import {editor} from './editor-fixture.mjs';

const app=readFileSync(new URL('../dist/app.mjs',import.meta.url),'utf8');
const line=prefix=>{const found=app.split(/\r?\n/).find(l=>l.startsWith(prefix));assert.ok(found,`Missing ${prefix}`);return found;};
const clone=value=>JSON.parse(JSON.stringify(value));
const near=(a,b,tolerance=1e-9)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} != ${b}`);

function charged({example='charge-real',damage=false,paused=true}={}){
 const p=loadExample(damage?'component-dc':example);
 if(damage){p.components.find(c=>c.type==='resistor').value=1;p.components.find(c=>c.type==='resistor').ratings={maxPower:.001};p.components.find(c=>c.type==='dc').ratings={maxCurrent:100};}
 const x=editor({project:p});x.get('duration').value=x.get('duration').dataset.confirmedValue='1';x.get('steps').value=x.get('steps').dataset.confirmedValue='1000';x.get('live-speed').value='1';
 x.ctx.setLive(true);x.now(1000);x.ctx.runSimulation(false);const response=x.reply();assert.equal(response.error,undefined);
 if(paused)x.ctx.setLive(false);assert.ok(x.ctx.liveState.time>0);return x;
}
function commit(x,id,property,text,kind='property'){
 const c=x.ctx.project.components.find(c=>c.id===id);x.ctx.selected=id;x.get('properties').children=[];
 const input=x.property(property,kind==='rating'?String(c.ratings?.[property]??1):property==='value'?format(c[property],c.unit):String(c[property]),kind);
 input.value=text;input.emit('input');input.emit('keydown',{key:'Enter'});input.emit('focusout');assert.equal(input.errorOutput.textContent,'');return input;
}
function resume(x,time=10000){
 x.now(time);x.ctx.setLive(true);x.now(time+25);x.ctx.runSimulation(false);const request=x.posts.at(-1),response=x.reply();assert.equal(response.error,undefined);return {request,response};
}

test('R5-01: title metadata retains paused/live RC state, trace, damage and pending calculation',()=>{
 for(const damage of [false,true])for(const paused of [false,true]){
  const x=charged({damage,paused}),state=x.ctx.liveState,result=x.ctx.result,trace=x.ctx.liveTrace,revision=x.ctx.revision;
  const title=x.get('project-name');title.value='Only a new title';title.emit('change');
  assert.equal(x.ctx.project.name,'Only a new title');assert.strictEqual(x.ctx.liveState,state);assert.strictEqual(x.ctx.result,result);assert.strictEqual(x.ctx.liveTrace,trace);
  assert.equal(x.ctx.revision,revision);assert.equal(x.ctx.undoStack.length,1);
  if(!paused){x.now(1025);x.ctx.runSimulation(false);const pendingRevision=x.ctx.pending.revision;title.value='Title while Worker is pending';title.emit('change');assert.equal(x.ctx.revision,pendingRevision);x.reply();}
  else{const next=resume(x);assert.deepEqual(next.request.options.initialState,clone(state));}
  assert.ok(x.ctx.liveState.time>state.time);
  if(damage){const id=x.ctx.project.components.find(c=>c.type==='resistor').id;assert.equal(x.ctx.liveState.damage[id].failed,true);assert.equal(x.ctx.result.readings[id].effect.failed,true);}
 }
});

test('R5-03: focused Ctrl/Meta+S saves the normalized title and blur adds no duplicate undo',()=>{
 for(const modifier of ['ctrlKey','metaKey']){
  const x=charged(),state=x.ctx.liveState,result=x.ctx.result,title=x.get('project-name');title.focus();title.value='  A saved title  ';title.emit('input');
  title.emit('keydown',{key:'s',[modifier]:true});assert.equal(x.ctx.project.name,'A saved title');assert.equal(title.value,'A saved title');assert.strictEqual(x.ctx.document.activeElement,title);
  assert.strictEqual(x.ctx.liveState,state);assert.strictEqual(x.ctx.result,result);assert.equal(x.ctx.undoStack.length,1);
  const named=JSON.parse(x.saved.get('circuitlab-projects'));assert.equal(named[0].name,'A saved title');
  x.timers.get(x.ctx.saveTimer).fn();const current=validateProject(JSON.parse(x.saved.get('circuitlab-current')));assert.equal(current.name,'A saved title');
  title.blur();assert.equal(x.ctx.undoStack.length,1);assert.strictEqual(x.ctx.liveState,state);
 }
});

test('R5-02: parameter undo/redo preserves RC and RL memory through real continuation',()=>{
 for(const example of ['charge-real','rl']){
  const x=charged({example}),initial=x.ctx.liveState,source=x.ctx.project.components.find(c=>c.type==='dc'),resistor=x.ctx.project.components.find(c=>c.type==='resistor'),originalRef=resistor.ref,originalVoltage=source.value,nextVoltage=source.value*2;
  commit(x,source.id,'value',String(nextVoltage));commit(x,resistor.id,'ref','Rload');assert.strictEqual(x.ctx.liveState,initial);
  x.get('undo-btn').click();assert.equal(x.ctx.project.components.find(c=>c.id===resistor.id).ref,originalRef);assert.strictEqual(x.ctx.liveState,initial);
  x.get('undo-btn').click();assert.equal(x.ctx.project.components.find(c=>c.id===source.id).value,originalVoltage);assert.strictEqual(x.ctx.liveState,initial);
  const undoContinuation=resume(x);assert.deepEqual(undoContinuation.request.options.initialState,clone(initial));
  const accepted=x.ctx.liveState;x.ctx.setLive(false);x.get('redo-btn').click();assert.equal(x.ctx.project.components.find(c=>c.id===source.id).value,nextVoltage);assert.strictEqual(x.ctx.liveState,accepted);
  x.get('redo-btn').click();assert.equal(x.ctx.project.components.find(c=>c.id===resistor.id).ref,'Rload');assert.strictEqual(x.ctx.liveState,accepted);
  const redoContinuation=resume(x,20000);assert.deepEqual(redoContinuation.request.options.initialState,clone(accepted));
  assert.ok(x.ctx.liveState.time>accepted.time);const direct=simulate(x.ctx.project,redoContinuation.request.options);
  assert.deepEqual(clone(x.ctx.liveState.history),clone(direct.state.history));
 }
});

test('R5-02: undo of a reference/rating never repairs naturally failed components; explicit restart does',()=>{
 const x=charged({damage:true}),state=x.ctx.liveState,source=x.ctx.project.components.find(c=>c.type==='dc'),res=x.ctx.project.components.find(c=>c.type==='resistor');
 assert.equal(state.damage[res.id].failed,true);commit(x,source.id,'value','.01');commit(x,res.id,'ref','Rload');commit(x,res.id,'maxPower','1','rating');
 x.get('undo-btn').click();assert.strictEqual(x.ctx.liveState,state);x.get('undo-btn').click();assert.equal(x.ctx.project.components.find(c=>c.id===res.id).ref,'R1');assert.strictEqual(x.ctx.liveState,state);
 x.get('redo-btn').click();assert.strictEqual(x.ctx.liveState,state);const continuation=resume(x);
 assert.deepEqual(continuation.request.options.initialState,clone(state));assert.equal(x.ctx.result.readings[res.id].effect.failed,true);assert.ok(Math.abs(x.ctx.result.readings[res.id].current)<1e-8);
 x.ctx.setLive(false);x.get('restart-btn').click();assert.equal(x.posts.at(-1).options.initialState,null);x.reply();near(x.ctx.result.startTime,0);assert.equal(x.ctx.result.readings[res.id].effect.failed,false);
});

test('R5-02: history compatibility is conservative about IDs, types, node indices and reset settings',()=>{
 const x=charged(),p=clone(x.ctx.project);assert.equal(x.ctx.historyCompatible(p),true);
 const metadata=clone(p);metadata.name='Renamed';metadata.components[1].ref='Rnew';metadata.components[1].value*=2;metadata.components[1].ratings={maxPower:5};metadata.components[1].labelOffset={x:20,y:15};assert.equal(x.ctx.historyCompatible(metadata),true);
 const translated=clone(p);for(const c of translated.components){c.x+=200;c.y+=100;}for(const w of translated.wires)for(const q of w.points){q.x+=200;q.y+=100;}assert.deepEqual(topology(translated).cp,topology(p).cp);assert.equal(x.ctx.historyCompatible(translated),true);
 const variants=[
  candidate=>candidate.id='different-project',
  candidate=>candidate.components[1].id='different-component',
  candidate=>candidate.components[1].type='lamp',
  candidate=>candidate.components.reverse(),
  candidate=>candidate.wires.pop(),
  candidate=>candidate.simulation.mode='dc',
  candidate=>candidate.simulation.faults=false,
  candidate=>candidate.simulation.automaticReference=false,
 ];
 for(const modify of variants){const candidate=clone(p);modify(candidate);assert.equal(x.ctx.historyCompatible(candidate),false);}
 const state=x.ctx.liveState;x.ctx.liveState={...state,key:'unknown'};assert.equal(x.ctx.historyCompatible(p),false);x.ctx.liveState=state;
});

test('R5-02: undo/redo of adding a component deliberately restarts rather than reusing an incompatible solution',()=>{
 const x=charged(),ground=x.ctx.project.components.find(c=>c.type==='ground');
 x.ctx.placing='ground';x.click(ground.x,ground.y);assert.equal(x.ctx.liveState,null);const withExtra=x.ctx.project.components.length;
 resume(x);const changedState=x.ctx.liveState;x.ctx.setLive(false);x.get('undo-btn').click();assert.equal(x.ctx.project.components.length,withExtra-1);assert.equal(x.ctx.liveState,null);
 const undone=resume(x,20000);assert.equal(undone.request.options.initialState,null);assert.ok(x.ctx.liveState.time<changedState.time+.03);
 x.ctx.setLive(false);x.get('redo-btn').click();assert.equal(x.ctx.project.components.length,withExtra);assert.equal(x.ctx.liveState,null);
 const redone=resume(x,30000);assert.equal(redone.request.options.initialState,null);assert.equal(x.ctx.result.startTime,0);
});

test('R5-08: editor shortcuts cannot mutate a circuit behind a materials dialog',async()=>{
 const x=editor({project:loadExample('divider')}),res=x.ctx.project.components.find(c=>c.type==='resistor');commit(x,res.id,'value','4700');
 x.ctx.modal=(title,html)=>{x.get('dialog-content').innerHTML=html;x.get('dialog').open=true;};x.run(line('function bom()'));x.ctx.bom();
 const dialogHTML=x.get('dialog-content').innerHTML,before=clone(x.ctx.project),undo=clone(x.ctx.undoStack),redo=clone(x.ctx.redoStack),revision=x.ctx.revision;
 x.ctx.copiedComponent=structuredClone(res);const copied=clone(x.ctx.copiedComponent);
 for(const tagName of ['BUTTON','INPUT'])for(const key of ['z','y','d','c','v','s'])for(const modifier of ['ctrlKey','metaKey']){
  x.key(key,{[modifier]:true,target:{tagName,closest:()=>null}});
  assert.deepEqual(clone(x.ctx.project),before);assert.deepEqual(clone(x.ctx.undoStack),undo);assert.deepEqual(clone(x.ctx.redoStack),redo);assert.equal(x.ctx.revision,revision);
  assert.deepEqual(clone(x.ctx.copiedComponent),copied);assert.equal(x.ctx.placing,null);
 }
 assert.equal(x.get('dialog-content').innerHTML,dialogHTML);assert.match(dialogHTML,/4\.7 kΩ/);
 await x.get('dialog-content').onclick({target:{closest:()=>({id:'export-bom',dataset:{}})}});assert.ok(x.downloads.at(-1)[0].includes('"4700"'));
 x.get('dialog').open=false;x.key('z',{ctrlKey:true});assert.equal(x.ctx.project.components.find(c=>c.id===res.id).value,1000);
});

test('R5-12: loading or traversing history clears restored numeric validation messages',()=>{
 for(const route of ['load','undo','redo']){
  const x=editor({project:loadExample('rc')});x.get('project-name').value='Metadata edit';x.get('project-name').emit('change');
  if(route==='redo')x.get('undo-btn').click();
  for(const id of numericSettings){const el=x.get(id);el.value=id==='steps'?'1':id==='fft-max'?'0':'invalid';el.emit('change');assert.equal(el.attributes.get('aria-invalid'),'true');assert.ok(el.errorOutput.textContent);}
  if(route==='load')x.ctx.changeProject(loadExample('divider'));else x.get(route+'-btn').click();
  for(const id of numericSettings){const el=x.get(id);assert.equal(el.errorOutput.textContent,'',`${route} ${id}`);assert.equal(el.attributes.has('aria-invalid'),false);assert.equal(settingValue(el),el.value);}
  assert.equal(x.get('steps').value,'400');
 }
});

test('R5-13: New project clears the old paused clock, measurements and flow pause flag',async()=>{
 const x=charged();assert.match(x.get('status-text').textContent,/Pausado.*t/);x.get('dialog').open=true;x.get('dialog').close=()=>{x.get('dialog').open=false;};
 await x.get('dialog-content').onclick({target:{closest:()=>({id:'new-project',dataset:{}})}});
 assert.equal(x.ctx.project.components.length,0);assert.equal(x.ctx.project.wires.length,0);assert.equal(x.ctx.liveState,null);assert.equal(x.ctx.liveTrace,null);assert.equal(x.ctx.result,null);
 assert.equal(x.ctx.liveMode,false);assert.equal(x.ctx.currentFlow.paused,false);assert.equal(x.get('status-text').textContent,'Listo para diseñar');assert.equal(x.get('dialog').open,false);
});

test('R5-15: keyboard channel changes refresh hover highlighting after the new traces are drawn',()=>{
 const x=editor({project:loadExample('divider')}),p=x.ctx.project,resistors=p.components.filter(c=>c.type==='resistor');x.ctx.result=simulate(p,{mode:'transient',duration:.01,steps:20,faults:false});
 const groups=p.components.map(c=>{const node=x.get('rendered-'+c.id);node.dataset.id=c.id;return node;});x.get('component-layer').querySelectorAll=()=>groups;
 const wires=p.wires.map(w=>{const node=x.get('wire-'+w.id);node.dataset.wire=w.id;return node;});x.get('wire-layer').querySelectorAll=()=>wires;
 const frames=[];x.ctx.requestAnimationFrame=fn=>{frames.push(fn);return frames.length;};x.ctx.renderChannelRail=()=>{};
 x.ctx.instrument.draw=({result,project})=>{x.ctx.instrument.traces=scopeTraces(result.series,['a','b'].map(s=>({id:x.get('channel-'+s).value,quantity:x.get('quantity-'+s).value})),'none',{project,result}).traces;};
 x.run(line('let scopeFrame='));x.get('channel-a').value=resistors[1].id;x.get('quantity-a').value='current';x.ctx.drawScope();frames.shift()();x.ctx.highlightSignal('A');
 const node=id=>groups.find(n=>n.dataset.id===id);assert.equal(node(resistors[1].id).classList.contains('signal-hover'),true);
 x.get('channel-a').value=resistors[0].id;x.get('channel-a').emit('change');frames.shift()();assert.equal(node(resistors[0].id).classList.contains('signal-hover'),true);assert.equal(node(resistors[1].id).classList.contains('signal-hover'),false);
 const signal=signalChoice({kind:'voltage',positive:{kind:'terminal',componentId:resistors[1].id,terminal:1},negative:{kind:'reference'}});x.get('channel-a').value=signal;x.get('channel-a').emit('change');frames.shift()();
 assert.ok(wires.some(w=>w.classList.contains('signal-hover')));assert.equal(x.ctx.hoverSignal,'A');assert.equal(x.ctx.instrument.traces[0].id,signal);
});
