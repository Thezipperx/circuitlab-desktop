import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {FirmwareEditor} from '../dist/firmware-ui.mjs';
import {validateProject} from '../dist/project.mjs';
import {loadExample} from '../dist/examples.mjs';
import {editor} from './editor-fixture.mjs';

// Only DOM/storage/transport are substitutes; the editor, compiler, validators
// and application callback are production code. Browser proof is kept in qa/.
function firmware(){
 const nodes=new Map(),listeners=new Map(),applied=[],shown=[],created=[];
 const node=id=>{const n={id,value:'',textContent:'',dataset:{},isConnected:true,classList:{toggle(){}},setAttribute(){},addEventListener(type,fn){listeners.set(type,fn);},click(){},closest(){return this;}};nodes.set(id,n);return n;};
 for(const id of ['dialog-content','dialog','firmware-source','firmware-input','firmware-diagnostic','firmware-library-name','firmware-library-url'])node(id);
 nodes.get('dialog').open=true;nodes.get('firmware-source').value='void setup(){} void loop(){delay(1);}';
 nodes.get('firmware-library-name').value='QA7.h';nodes.get('firmware-library-url').value='https://example.invalid/QA7.h';
 const p={id:'qa7',components:[{id:'mcu1',type:'arduino',ref:'U1',libraries:[],serialInput:'',firmware:nodes.get('firmware-source').value},{id:'mcu2',type:'esp32',ref:'U2',libraries:[],serialInput:''}]};
 const document={getElementById:id=>nodes.get(id)||null,createElement:()=>{const n=node('created-'+created.length);created.push(n);return n;}};
 const instance=new FirmwareEditor({document,project:()=>p,selected:()=>null,modal(){},result:()=>null,notify(){},apply(id,source=null,input=null,extra={}){applied.push({id,source,input,extra});const c=p.components.find(c=>c.id===id);if(source!==null)c.firmware=source;if(input!==null)c.serialInput=input;Object.assign(c,extra);}});
 instance.active='mcu1';instance.show=id=>shown.push(id);
 const click=id=>instance.click({target:{closest:()=>({id,dataset:{},isConnected:false})}});
 const key=(id,key,extra={})=>{const e={target:nodes.get(id),key,preventDefault(){this.prevented=true;},...extra};listeners.get('keydown')(e);return e;};
 return {instance,nodes,p,applied,shown,created,click,key};
}
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};

test('Serial Enter sends exactly one line; IME/empty input do not send and capacity failures preserve input',async()=>{
 const f=firmware(),input=f.nodes.get('firmware-input');input.value='1';
 assert.equal(f.key(input.id,'Enter').prevented,true);assert.equal(f.p.components[0].serialInput,'1\n');assert.equal(input.value,'');assert.equal(f.applied.length,1);
 input.value='0';f.key(input.id,'Enter',{isComposing:true});assert.equal(f.applied.length,1);await f.click('firmware-send');assert.equal(f.p.components[0].serialInput,'1\n0\n');
 f.key(input.id,'Enter');assert.equal(f.applied.length,2);
 f.p.components[0].serialInput='x'.repeat(8192);input.value='1';f.key(input.id,'Enter');assert.equal(f.applied.length,2);assert.equal(input.value,'1');assert.match(f.nodes.get('firmware-diagnostic').textContent,/8192/);
});

test('A pending HTTPS header cannot overwrite a different dialog or mutate a project after closing the editor',async t=>{
 const f=firmware(),d=deferred();t.mock.method(globalThis,'fetch',async()=>({ok:true,headers:{get:()=>null},text:()=>d.promise}));
 const pending=f.click('firmware-library-fetch');f.nodes.get('dialog').open=false;
 d.resolve('int qaSeven(){return 7;}');await pending;assert.equal(f.applied.length,0);assert.equal(f.shown.length,0);
 const g=firmware(),next=deferred();t.mock.method(globalThis,'fetch',async()=>({ok:true,headers:{get:()=>null},text:()=>next.promise}));
 const again=g.click('firmware-library-fetch');g.nodes.delete('firmware-source');g.nodes.get('dialog-content').textContent='Exportar circuito';
 next.resolve('int qaSeven(){return 7;}');await again;assert.equal(g.applied.length,0);assert.equal(g.shown.length,0);assert.equal(g.nodes.get('dialog-content').textContent,'Exportar circuito');
});

test('Local header reads recheck the active MCU after awaiting file text',async()=>{
 const f=firmware(),d=deferred();await f.click('firmware-library-file');const input=f.created.at(-1);
 input.files=[{name:'QA7.h',size:26,text:()=>d.promise}];const pending=input.onchange();f.instance.active='mcu2';
 d.resolve('int qaSeven(){return 7;}');await pending;assert.equal(f.applied.length,0);assert.equal(f.shown.length,0);assert.deepEqual(f.p.components.map(c=>c.libraries),[[],[]]);
});

test('A header completing after history replacement preserves the current library collection',async t=>{
 const f=firmware(),d=deferred();t.mock.method(globalThis,'fetch',async()=>({ok:true,headers:{get:()=>null},text:()=>d.promise}));
 const pending=f.click('firmware-library-fetch');f.p.components[0]={...f.p.components[0],libraries:[{name:'Keep.h',source:'int keep(){return 1;}'}]};
 d.resolve('int qaSeven(){return 7;}');await pending;assert.equal(f.applied.length,1);assert.deepEqual(f.p.components[0].libraries.map(l=>l.name),['Keep.h','QA7.h']);
});

test('Verification failure retains the applied program and successful programming uses the draft',()=>{
 const f=firmware(),original=f.p.components[0].firmware;f.nodes.get('firmware-source').value='void setup(){unknownAPI();} void loop(){}';f.instance.program();
 assert.equal(f.applied.length,0);assert.equal(f.p.components[0].firmware,original);assert.match(f.nodes.get('firmware-diagnostic').textContent,/unknownAPI/);
 f.nodes.get('firmware-source').value='void setup(){Serial.println(7);} void loop(){delay(1);}';f.key('firmware-source','Enter',{ctrlKey:true});assert.equal(f.applied.length,1);assert.match(f.p.components[0].firmware,/println\(7\)/);
});

test('Programming at the maximum valid revision preserves project importability and changes the boot identity',()=>{
 let callbacks;class Capture {constructor(options){callbacks=options;}refresh(){}}
 const f=editor({FirmwareEditor:Capture,modal(){}});f.ctx.project=loadExample('component-arduino');const c=f.ctx.project.components.find(c=>c.type==='arduino');c.programRevision=1e9;c.serialInput='old';
 const line=fs.readFileSync(new URL('../dist/app.mjs',import.meta.url),'utf8').split(/\r?\n/).find(s=>s.startsWith('const firmwareEditor='));f.run(line);
 callbacks.apply(c.id,c.firmware);assert.notEqual(c.programRevision,1e9);assert.equal(c.serialInput,'');assert.doesNotThrow(()=>validateProject(JSON.parse(JSON.stringify(f.ctx.project))));
});
test('a library is edited next to the program, and one that does not compile is not kept',async()=>{
 const f=firmware(),box={dataset:{librarySource:'QA7.h'},value:'int twice(int n){return n*2;}'};f.p.components[0].libraries=[{name:'QA7.h',source:'int twice(int n){return n;}',url:'https://example.invalid/QA7.h'}];
 f.nodes.get('dialog-content').querySelectorAll=()=>[box];const save=()=>f.instance.click({target:{closest:()=>({id:'',dataset:{saveLibrary:'QA7.h'},isConnected:false})}});
 await save();assert.deepEqual(f.p.components[0].libraries,[{name:'QA7.h',source:box.value,url:'https://example.invalid/QA7.h'}]);assert.match(f.nodes.get('firmware-diagnostic').textContent,/guardado/);
 const good=box.value,before=f.applied.length;await save();assert.equal(f.applied.length,before);
 box.value='int twice(int n){return n*;}';await save();assert.equal(f.p.components[0].libraries[0].source,good);assert.equal(f.applied.length,before);assert.doesNotMatch(f.nodes.get('firmware-diagnostic').textContent,/guardado/);
 // Programming the board takes what is written in the library too.
 box.value='int twice(int n){return n+n;}';await f.click('firmware-program');assert.equal(f.p.components[0].libraries[0].source,box.value);
});
