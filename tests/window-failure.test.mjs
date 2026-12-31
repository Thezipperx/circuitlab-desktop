// The process of the window can end by itself. It left an empty window that could not be closed: choosing Guardar waited forever
// for a page that was not there.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {mainProcess} from './main-fixture.mjs';import {DesktopSession} from '../dist/desktop-client.mjs';
const sheet=name=>JSON.stringify({version:1,id:'uno',name,components:[],wires:[]});
async function opened(messages=[]){
 const file=path.join(fs.mkdtempSync(path.join((await import('node:os')).tmpdir(),'clab-fail-')),'uno.circuitlab');fs.writeFileSync(file,sheet('Uno'));
 const main=await mainProcess({answers:[file],messages}),urls=[];let closed=0;main.window.loadURL=async url=>{urls.push(url);};main.window.close=()=>{closed++;main.window.emit('close',{preventDefault(){closed--;}});};
 await main.api.signalReady();main.window.show();await main.api.openProject();await main.api.setDocument({name:'Uno',dirty:false,path:file});await main.api.setDocument({name:'Uno',dirty:true});main.asked.length=0;
 const fail=async()=>{main.window.webContents.emit('render-process-gone',{},{reason:'crashed',exitCode:2});await main.settle();await new Promise(r=>setTimeout(r,10));};
 return {...main,file,urls,fail,closed:()=>closed,lost:()=>main.invoke('circuitlab:recovered')};
}
test('a window that fails says so, and comes back with its circuit, its file and its changes',async()=>{
 const m=await opened([0]);try{
  await m.fail();assert.equal(m.asked.length,1);assert.match(m.asked[0][0],/dejó de funcionar/);assert.deepEqual(m.urls,['circuitlab://app/']);
  assert.deepEqual(await m.lost(),{name:'Uno',dirty:true,file:{path:m.file,name:'uno.circuitlab'}});assert.equal(await m.lost(),null);
  // Guardar goes to the same file again.
  await m.api.signalReady();await m.api.setDocument({name:'Uno',dirty:true,path:m.file});await m.api.saveProject({content:sheet('Otro'),suggestedName:'x',saveAs:false});assert.match(fs.readFileSync(m.file,'utf8'),/Otro/);
 }finally{m.close();}
});
test('failing while it was being saved to close does not leave the window open for good',async()=>{
 const m=await opened([0,0]);try{
  m.window.close();await m.settle();assert.equal(m.closed(),0);assert.ok(m.sent.some(([,c])=>c==='save-and-close'));
  await m.fail();await m.api.signalReady();m.sent.length=0;m.messages.push(1);m.window.close();await m.settle();assert.equal(m.closed(),1);
 }finally{m.close();}
});
test('failing twice in a row offers to start empty, and Cerrar closes',async()=>{
 const m=await opened([0,1]);try{
  await m.fail();await m.api.signalReady();await m.fail();assert.match(m.asked[1][0],/volvió a fallar/);assert.equal(m.urls[1],'circuitlab://app/?inicio=vacio');
  const lost=await m.lost();assert.equal(lost.set,'aside');assert.equal(lost.file,null);
 }finally{m.close();}
 const n=await opened([1]);try{await n.fail();assert.equal(n.urls.length,0);assert.equal(n.closed(),1);}finally{n.close();}
});
test('a window that ended because it was closed is not a failure',async()=>{
 const m=await opened();try{m.window.webContents.emit('render-process-gone',{},{reason:'clean-exit'});await m.settle();assert.equal(m.asked.length,0);assert.equal(m.urls.length,0);}finally{m.close();}
});
test('one that does not answer can be waited for or opened again',async()=>{
 const m=await opened([1]);let crashed=0;m.window.webContents.forcefullyCrashRenderer=()=>{crashed++;};
 try{m.window.emit('unresponsive');await m.settle();assert.match(m.asked[0][0],/no responde/);assert.equal(crashed,1);m.messages.push(0);m.window.emit('unresponsive');await m.settle();assert.equal(crashed,1);}finally{m.close();}
});
test('the page takes back the file and what was left to save',()=>{
 const seen=[],notes=[],session=new DesktopSession({api:{setDocument:v=>seen.push(v),onCommand:()=>()=>{},signalReady(){}},project:()=>({name:'Uno',components:[],wires:[]}),prepare:()=>true,load(){},notify:t=>notes.push(t),status(){},backup(){},confirmReplace:()=>true});
 session.recover({name:'Uno',dirty:true,file:{path:'/a/uno.circuitlab',name:'uno.circuitlab'}});assert.equal(session.dirty,true);assert.equal(seen.at(-1).path,'/a/uno.circuitlab');session.changed();assert.equal(session.dirty,true);
 session.recover({name:'Uno',dirty:false,file:{path:'/a/uno.circuitlab',name:'uno.circuitlab'}});session.changed();assert.equal(session.dirty,false);
 session.recover({name:'Uno',set:'aside'});assert.match(notes.at(-1),/Proyectos/);
});
test('each file that is saved leaves its version in the projects',async()=>{
 const kept=[],session=new DesktopSession({api:{setDocument(){},onCommand:()=>()=>{},signalReady(){},saveProject:async()=>({path:'/a',name:'a.circuitlab'})},project:()=>({name:'Uno',components:[],wires:[]}),prepare:()=>true,load(){},notify(){},status(){},backup(){},keep:(p,file)=>kept.push([p.name,file]),confirmReplace:()=>true});
 await session.save();assert.deepEqual(kept,[['Uno','a.circuitlab']]);
});
