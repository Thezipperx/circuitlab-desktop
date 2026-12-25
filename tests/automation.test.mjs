// Automation for assistants and scripts: the commands, the local channel and the MCP server.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {commandList,runCommand,installAutomation} from '../dist/automation.mjs';
import {loadExample} from '../dist/examples.mjs';
import {validateProject} from '../dist/project.mjs';
import {KicadImport} from '../dist/kicad/open.mjs';

const require=createRequire(import.meta.url);
const {createAutomation}=require('../desktop/automation.cjs');
const {atomicWrite}=require('../desktop/security.cjs');

test('sin editor abierto los comandos responden con un error',async()=>{
 assert.deepEqual(await runCommand('schematic.parts'),{ok:false,error:'El editor no está listo.'});
});
// An editor without a window: a project, its undo history and the KiCad reader.
function editor(id='rc'){
 const state={project:loadExample(id),undo:0},load=p=>{state.project=validateProject(p);};
 const kicad=new KicadImport({toast(){},load});
 const api=installAutomation({project:()=>state.project,result:()=>null,kicad,load,edit:change=>{state.undo++;change();}},{});
 return {state,api,run:async(name,args)=>{const reply=await runCommand(name,args);assert.equal(reply.ok,true,reply.error);return JSON.parse(JSON.stringify(reply.result));}};
}
test('cada comando dice qué control de la interfaz hace lo mismo, o que no lo hay',()=>{
 const list=commandList();
 for(const c of list){
  assert.ok(c.summary,`${c.name} sin resumen`);
  assert.ok(c.ui||c.gap,`${c.name} no dice su control ni su hueco`);
  assert.equal(typeof c.params,'object');
 }
 for(const name of ['project.importKicad','project.load','schematic.parts','schematic.set','schematic.netlist','schematic.check','simulation.run','simulation.analyze'])assert.ok(list.some(c=>c.name===name),name);
});
test('los comandos responden con un error claro y nunca con una excepción',async()=>{
 editor();
 for(const name of ['no.existe','toString'])assert.deepEqual(await runCommand(name),{ok:false,error:`No existe el comando ${name}. Usá help para ver la lista.`});
 for(const [name,args,text]of [['schematic.set',{ref:'R99',values:{value:1}},/R99/],['schematic.set',{ref:'R1',values:{id:'x'}},/no tiene la propiedad id/],['schematic.set',{ref:'R1',values:{value:-1}},/mayor que cero/],['simulation.run',{signals:['V(NADA)']},/schematic\.signals/],['simulation.run',{steps:1e9},/steps/],['simulation.analyze',{type:'magia'},/type/],['project.load',{project:{}},/inválido/],['schematic.parts',{refs:'R1'},/refs/]]){
  const reply=await runCommand(name,args);
  assert.equal(reply.ok,false,name);assert.match(reply.error,text);
 }
 const help=await runCommand('help',{name:'simulation.run'});
 assert.match(help.result.ui,/F5/);
});
test('un asistente lee, cambia y simula el circuito abierto',async()=>{
 const {state,run}=editor('divider'),parts=(await run('schematic.parts')).parts,ref=parts.find(p=>p.type==='resistor').ref;
 assert.ok(parts.every(p=>p.simulated));
 const {signals,targets}=await run('schematic.signals');
 assert.ok(signals.some(s=>s.startsWith('V(')));assert.ok(targets.includes(ref+'.value'));
 const before=(await run('simulation.run',{mode:'dc',refs:[ref]})).parts[0];
 assert.deepEqual(await run('schematic.set',{ref,values:{value:'4k7'}}),{ref,values:{value:4700}});
 assert.equal(state.undo,1);
 const after=(await run('simulation.run',{mode:'dc',refs:[ref]})).parts[0];
 assert.notEqual(after.current,before.current);
 assert.ok(Math.abs(Math.abs(after.voltage/after.current)-4700)<1);
 const nets=(await run('schematic.netlist',{refs:[ref]})).nets;
 assert.equal(nets.length,2);assert.ok(nets.every(n=>n.name&&n.pins.some(q=>q.startsWith(ref+'.'))));
 assert.match((await run('schematic.spice')).text,/4700/);
 assert.ok((await run('app.info')).project.components>0);
});
test('las señales de una simulación vienen con sus extremos y la cantidad de puntos pedida',async()=>{
 const {run}=editor('rc'),{signals}=await run('schematic.signals');
 const r=await run('simulation.run',{duration:.02,steps:400,signals:[signals[0]],points:50});
 assert.equal(r.time.length,50);assert.equal(r.signals[0].values.length,50);
 assert.ok(r.signals[0].max>=Math.max(...r.signals[0].values)-1e-9);
 assert.ok(Math.abs(r.time.at(-1)-.02)<1e-9);
});
test('los análisis se piden por referencia',async()=>{
 const {run}=editor('rc'),{signals,sources}=await run('schematic.signals'),source=sources[0],output=signals.find(s=>s.startsWith('V('));
 const ac=await run('simulation.analyze',{type:'ac',source,start:10,stop:1e5,points:40,signals:[output]});
 assert.equal(ac.panels[0].traces[0].y.length,40);
 const op=await run('simulation.analyze',{type:'op'});assert.ok(op.nets.length);
 const target=(await run('schematic.signals')).targets.find(t=>/^R\d+\.value$/.test(t));
 const sweep=await run('simulation.analyze',{type:'dc',target,start:100,stop:1000,points:5,signals:[output]});
 assert.ok(sweep.panels.length);
});
test('project.load abre un circuito hecho por un programa y project.get lo devuelve',async()=>{
 const {state,run}=editor('rc'),project=await run('project.get');project.name='Hecho a mano';
 assert.equal((await run('project.load',{project})).project,'Hecho a mano');
 assert.equal(state.project.name,'Hecho a mano');
 assert.ok((await run('project.examples')).length>100);
 assert.ok((await run('project.example',{id:'led'})).components>0);
});

// ---- automation channel and MCP ------------------------------------------------------------------
// A window that answers commands the way the page does, so the channel runs without Electron.
async function fakeChannel(){
 const profileRoot=fs.mkdtempSync(path.join(os.tmpdir(),'clab-auto-'));
 const listeners=[];
 const app={getVersion:()=>'9.9.9',on:(event,fn)=>listeners.push([event,fn])};
 const page=async(command,args)=>command==='help'?[{name:'app.info',summary:'Resumen',ui:'Barra de estado',params:{}}]:command==='app.info'?{ok:true,result:{parts:3}}:command==='view.refresh'?{ok:true,result:{}}:command==='schematic.parts'?{ok:true,result:Array.from({length:5000},(_,i)=>({ref:'R'+i,x:i,y:i,rot:0,side:'F.Cu'}))}:command==='schematic.set'?(args.points?{ok:true,result:{segments:1}}:{ok:false,error:'points debe ser una lista'}):{ok:false,error:'No existe el comando '+command};
 const web={isDestroyed:()=>false,executeJavaScript:async code=>{const m=/run\(("(?:[^"\\]|\\.)*"),(.*)\)$/.exec(code);const command=JSON.parse(m[1]);const reply=await page(command,JSON.parse(m[2]));return command==='help'?{ok:true,result:reply}:reply;},invalidate(){},capturePage:async()=>({toPNG:()=>Buffer.from('png'),getSize:()=>({width:2,height:1})})};
 const automation=createAutomation({app,window:()=>({webContents:web}),ready:Promise.resolve(),readKicadBundle:async()=>({}),atomicWrite,profileRoot});
 const info=await automation.serve(0);
 return {info,profileRoot,close:()=>{for(const [e,fn]of listeners)if(e==='will-quit')fn();}};
}
test('el canal de automatización pide el token y no atiende páginas web',async()=>{
 const {info,profileRoot,close}=await fakeChannel();
 try{
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(profileRoot,'automation.json'),'utf8')).token,info.token);
  const ask=(route,{token=info.token,body,origin}={})=>fetch(info.url+route,{method:body?'POST':'GET',headers:{...(token?{authorization:'Bearer '+token}:{}),...(origin?{origin}:{}),'content-type':'application/json'},body:body&&JSON.stringify(body)});
  assert.equal((await ask('/commands',{token:''})).status,401);
  assert.equal((await ask('/commands',{origin:'https://evil.example'})).status,403);
  const list=await (await ask('/commands')).json();
  assert.ok(list.result.some(c=>c.name==='file.openKicad')&&list.result.some(c=>c.name==='app.info'));
  assert.deepEqual(await (await ask('/run',{body:{command:'app.info'}})).json(),{ok:true,result:{parts:3}});
  const failed=await ask('/run',{body:{command:'nada'}});
  assert.equal(failed.status,422);
  const batch=await (await ask('/batch',{body:{commands:[{command:'app.info'},{command:'nada'},{command:'app.info'}]}})).json();
  assert.deepEqual([batch.ok,batch.results.length],[false,2]);
  const all=await (await ask('/batch',{body:{commands:[{command:'nada'},{command:'app.info'}],continueOnError:true}})).json();
  assert.equal(all.results.length,2);
  const shot=await (await ask('/run',{body:{command:'view.capture'}})).json();
  assert.deepEqual([shot.result.png,shot.result.width],[Buffer.from('png').toString('base64'),2]);
 }finally{close();}
});
test('el servidor MCP habla el protocolo y maneja CircuitLab por el canal de automatización',async()=>{
 const {profileRoot,close}=await fakeChannel();
 const child=spawn(process.execPath,[path.resolve('desktop/mcp.cjs')],{stdio:['pipe','pipe','pipe'],env:{...process.env,CIRCUITLAB_PROFILE:profileRoot}});
 try{
  let buffer='';const waiting=new Map();
  child.stdout.on('data',d=>{buffer+=d;let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);const m=JSON.parse(line);waiting.get(m.id)?.(m);}});
  let n=0;const rpc=(method,params)=>new Promise(resolve=>{const id=++n;waiting.set(id,resolve);child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');});
  const init=await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'prueba',version:'1'}});
  assert.equal(init.result.serverInfo.name,'circuitlab');
  assert.ok(init.result.capabilities.tools);
  const tools=await rpc('tools/list',{});
  assert.deepEqual(tools.result.tools.map(t=>t.name),['circuitlab_commands','circuitlab_run','circuitlab_batch','circuitlab_script','circuitlab_capture']);
  // Lists come compact and without the interface notes unless asked for.
  const brief=await rpc('tools/call',{name:'circuitlab_commands',arguments:{}}),full=await rpc('tools/call',{name:'circuitlab_commands',arguments:{detail:true}});
  assert.ok(!brief.result.content[0].text.includes(String.fromCharCode(10)));
  assert.ok(!JSON.parse(brief.result.content[0].text).some(c=>'ui' in c));
  assert.ok(JSON.parse(full.result.content[0].text).some(c=>'ui' in c));
  const run=await rpc('tools/call',{name:'circuitlab_run',arguments:{command:'app.info'}});
  assert.deepEqual(JSON.parse(run.result.content[0].text),{parts:3});
  const bad=await rpc('tools/call',{name:'circuitlab_run',arguments:{command:'nada'}});
  assert.equal(bad.result.isError,true);
  // A batch answers how many steps ran and which failed, not every result.
  const steps=Array.from({length:1266},(_,i)=>({command:'schematic.set',args:{points:[[i,0],[i,1]]}}));
  const many=await rpc('tools/call',{name:'circuitlab_batch',arguments:{commands:steps}});
  assert.equal(many.result.content[0].text,'{"ok":true,"count":1266,"failed":[]}');
  const broken=await rpc('tools/call',{name:'circuitlab_batch',arguments:{commands:[{command:'schematic.set',args:{points:[[0,0],[1,1]]}},{command:'schematic.set',args:{}},{command:'schematic.set',args:{points:[[0,0],[1,1]]}}],continueOnError:true}});
  assert.deepEqual(JSON.parse(broken.result.content[0].text),{ok:false,count:3,failed:[{index:1,command:'schematic.set',error:'points debe ser una lista'}]});
  assert.equal(broken.result.isError,true);
  const detailed=await rpc('tools/call',{name:'circuitlab_batch',arguments:{commands:steps.slice(0,2),details:true}});
  assert.equal(JSON.parse(detailed.result.content[0].text).results.length,2);
  // The same plan from a file.
  const plan=path.join(profileRoot,'plan.json');fs.writeFileSync(plan,JSON.stringify({commands:steps.slice(0,10)}));
  const script=await rpc('tools/call',{name:'circuitlab_script',arguments:{path:plan}});
  assert.equal(script.result.content[0].text,'{"ok":true,"count":10,"failed":[]}');
  // A base64 picture never lands in the conversation.
  assert.match((await rpc('tools/call',{name:'circuitlab_run',arguments:{command:'view.capture'}})).result.content[0].text,/circuitlab_capture/);
  // A long answer is cut, and says so.
  const long=JSON.parse((await rpc('tools/call',{name:'circuitlab_run',arguments:{command:'schematic.parts'}})).result.content[0].text);
  assert.equal(long.truncated.total,5000);
  assert.ok(long.items.length>100&&long.items.length<5000);
  assert.match(long.truncated.note,/refs, signals, points o limit/);
  const picture=await rpc('tools/call',{name:'circuitlab_capture',arguments:{}});
  assert.deepEqual([picture.result.content[0].type,picture.result.content[0].mimeType],['image','image/png']);
  const unknown=await rpc('otra/cosa',{});
  assert.equal(unknown.error.code,-32601);
 }finally{child.kill();close();}
});
test('los cables reales y las piezas recomendadas también se manejan con comandos',async()=>{
 const {state,run}=editor('bridge-full'),before=state.undo,all=state.project.wires.length;
 const made=await run('schematic.cable',{length:20,section:.5});assert.equal(made.wires,all);assert.equal(made.resistance,.7);assert.ok(state.project.wires.every(w=>w.cable.length===20));assert.equal(state.undo,before+1);
 await run('schematic.cable',{wires:[1],ideal:true});assert.equal(state.project.wires[0].cable,undefined);assert.ok(state.project.wires[1].cable);
 assert.match((await runCommand('schematic.cable',{wires:[999],length:1})).error,/No existe el cable 999/);assert.match((await runCommand('schematic.cable',{length:-1})).error,/1 mm a 10 km/);
 const advice=await run('simulation.parts',{refs:['D1']});assert.match(advice.circuit[0],/puente/);assert.equal(advice.parts.length,1);assert.deepEqual(advice.parts[0].refs,['D1','D2','D3','D4']);assert.equal(advice.parts[0].options[0].part,'1N4148');assert.ok(advice.parts[0].needs.some(n=>/Tensión inversa/.test(n)));
});
