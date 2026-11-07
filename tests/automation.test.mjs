// Automation for assistants and scripts: the command list, the board comparison, the model
// operations the replica of a real board needed, the local automation channel and the MCP server.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {parseSexpr,find,findAll,unquote,stringify} from '../dist/pcb/sexpr.mjs';
import {readBoard,writeBoard,setFootprintProperty,setFieldStyle,setPadProperties,setAttr,makeKeepout,makeZone,setTitleBlock,titleBlock,setUserLayers,zoneConnectName,footprintFromText} from '../dist/pcb/model.mjs';
import {instantiate,boardFootprint} from '../dist/pcb/footprints.mjs';
import {newBoard,schematicNetlist,syncBoard} from '../dist/pcb/sync.mjs';
import {compareBoards} from '../dist/pcb/compare.mjs';
import {arcFrom} from '../dist/pcb/editor.mjs';
import {commandList,runCommand} from '../dist/automation.mjs';
import {importSchematic} from '../dist/pcb/kicad-sch.mjs';
import {validateProject} from '../dist/project.mjs';

const require=createRequire(import.meta.url);
const {createAutomation}=require('../desktop/automation.cjs');
const {atomicWrite,readProjectFile}=require('../desktop/security.cjs');

// A small footprint as a KiCad library file has it: no position, no identity, its own header.
const libraryFootprint=`(footprint "R_0805_2012Metric" (version 20240108) (generator "kicad-footprint-generator") (layer "F.Cu") (descr "Resistor SMD 0805")
 (property "Reference" "REF**" (at 0 -1.65 0) (layer "F.SilkS") (effects (font (size 1 1) (thickness 0.15))))
 (property "Value" "R_0805" (at 0 1.65 0) (layer "F.Fab") (effects (font (size 1 1) (thickness 0.15))))
 (attr smd)
 (pad "1" smd roundrect (at -0.9125 0) (size 1.025 1.4) (layers "F.Cu" "F.Mask" "F.Paste") (roundrect_rratio 0.243902))
 (pad "2" smd roundrect (at 0.9125 0) (size 1.025 1.4) (layers "F.Cu" "F.Mask" "F.Paste") (roundrect_rratio 0.243902)))`;
const node=()=>{const n=parseSexpr(libraryFootprint);n[1]='"Resistor_SMD:R_0805_2012Metric"';return n;};
const placed=(board=newBoard())=>instantiate('Resistor_SMD:R_0805_2012Metric',{ref:'R1',value:'10k',x:20,y:30,rot:90,node:node(),board});

test('cada comando dice qué control de la interfaz hace lo mismo, o que no lo hay',()=>{
 const list=commandList();
 assert.ok(list.length>=30);
 for(const c of list){
  assert.ok(c.summary,`${c.name} sin resumen`);
  assert.ok(c.ui||c.gap,`${c.name} no dice su control ni su hueco`);
  assert.equal(typeof c.params,'object');
 }
 for(const name of ['file.openKicad','pcb.track','pcb.via','pcb.zone','pcb.keepout','pcb.footprint','pcb.pad','pcb.setup','pcb.drc','pcb.compare'])
  assert.ok(list.some(c=>c.name===name)||name.startsWith('file.'),name);
});
test('los comandos responden con un error claro y nunca con una excepción',async()=>{
 assert.deepEqual(await runCommand('no.existe'),{ok:false,error:'No existe el comando no.existe. Usá help para ver la lista.'});
 const reply=await runCommand('pcb.track',{points:[[0,0],[1,1]]});
 assert.equal(reply.ok,false);
 assert.match(reply.error,/editor de placas/);
 const help=await runCommand('help',{name:'pcb.track'});
 assert.equal(help.ok,true);
 assert.match(help.result.ui,/Rutear/);
});

test('una huella de librería pasa a la placa con posición, identidad y los campos obligatorios',()=>{
 const raw=boardFootprint(node());
 assert.ok(find(raw,'at')&&find(raw,'uuid'));
 assert.ok(!find(raw,'version')&&!find(raw,'generator'));
 const fp=placed();
 assert.deepEqual([fp.x,fp.y,fp.rot,fp.ref,fp.value],[20,30,90,'R1','10k']);
 assert.equal(fp.properties.Datasheet,'');
 assert.equal(fp.properties.Description,'');
 // Placing it again from the same library node gives another identity.
 assert.notEqual(placed().uuid,fp.uuid);
});
test('los campos del esquema llegan ocultos a la capa de fabricación, como en KiCad',()=>{
 const fp=setFootprintProperty(placed(),'MPN','RC0805FR-0710KL');
 const p=findAll(fp.raw,'property').find(q=>unquote(q[1])==='MPN');
 assert.deepEqual(find(p,'at').slice(1),['0','0','90']);
 assert.equal(unquote(find(p,'layer')[1]),'F.Fab');
 assert.ok(find(p,'hide'));
 assert.equal(setFootprintProperty(fp,'MPN','RC0805FR-0710KL'),fp);
 assert.equal(setFootprintProperty(fp,'MPN','otro').properties.MPN,'otro');
});
test('el texto de un campo cambia de lugar, ángulo, tamaño, capa, alineación y visibilidad',()=>{
 let fp=setFieldStyle(placed(),'Reference',{x:1.5,y:-2,angle:0,size:.8,thickness:.12,layer:'F.Fab',hidden:true,justify:'left'});
 const t=fp.texts.find(x=>x.field==='Reference');
 assert.deepEqual([t.x,t.y,t.angle,t.height,t.thickness,t.layer,t.hidden,t.justify.join(' ')],[1.5,-2,0,.8,.12,'F.Fab',true,'left']);
 fp=setFieldStyle(fp,'Reference',{hidden:false,justify:''});
 const again=fp.texts.find(x=>x.field==='Reference');
 assert.deepEqual([again.hidden,again.justify.length],[false,0]);
 assert.throws(()=>setFieldStyle(fp,'MPN',{x:0}),/no tiene el campo MPN/);
});
test('un pad puede unirse sólido a las zonas y volver a heredar; KiCad lo lee en su lugar',()=>{
 let fp=setPadProperties(placed(),'2',{zoneConnect:'solid',thermalGap:.4});
 const pad=fp.pads.find(p=>p.number==='2');
 assert.deepEqual([zoneConnectName(pad.zoneConnect),pad.thermalGap],['solid',.4]);
 const raw=findAll(fp.raw,'pad').find(p=>unquote(p[1])==='2'),names=raw.filter(Array.isArray).map(n=>n[0]);
 assert.ok(names.indexOf('zone_connect')<names.indexOf('uuid')||!names.includes('uuid'));
 fp=setPadProperties(fp,'2',{zoneConnect:'inherit',thermalGap:null});
 assert.ok(Number.isNaN(fp.pads.find(p=>p.number==='2').zoneConnect));
 assert.throws(()=>setPadProperties(fp,'9',{zoneConnect:'solid'}),/no tiene el pad 9/);
 assert.throws(()=>setPadProperties(fp,'1',{zoneConnect:'mucho'}),/zoneConnect/);
});
test('los atributos de la huella quedan en el orden de KiCad',()=>{
 const fp=setAttr(setAttr(placed(),'exclude_from_bom',true),'board_only',true);
 assert.deepEqual(find(fp.raw,'attr').slice(1),['smd','board_only','exclude_from_bom']);
 assert.deepEqual(find(setAttr(fp,'board_only',false).raw,'attr').slice(1),['smd','exclude_from_bom']);
});
test('una zona prohibida se escribe como la escribe KiCad 10',()=>{
 const board=newBoard();board.named=true;
 const z=makeKeepout(board,{layers:['F.Cu'],outline:[{x:0,y:0},{x:5,y:0},{x:5,y:5}],name:'Pico',pads:true});
 assert.equal(z.clearance,0);
 assert.ok(!find(z.raw,'net'));
 assert.ok(find(z.raw,'placement'));
 assert.equal(find(find(z.raw,'keepout'),'pads')[1],'not_allowed');
 const pour=makeZone(board,{net:'GND',layers:['B.Cu'],outline:[{x:0,y:0},{x:5,y:0},{x:5,y:5}],thermalGap:.4,islands:1});
 assert.deepEqual([pour.thermalGap,find(find(pour.raw,'fill'),'island_removal_mode')[1]],[.4,'1']);
});
test('el rótulo y las capas de usuario de la placa',()=>{
 const board=newBoard({userLayers:4});
 assert.deepEqual(board.layers.filter(l=>l.name.startsWith('User.')).map(l=>`${l.id}:${l.name}`),['39:User.1','41:User.2','43:User.3','45:User.4']);
 setUserLayers(board,2);
 assert.equal(board.layers.filter(l=>l.name.startsWith('User.')).length,2);
 board.drawings.push({layer:'User.2'});
 assert.throws(()=>setUserLayers(board,1),/User\.2 tiene dibujos/);
 setTitleBlock(board,{title:'Fuente',rev:'C2',comments:['Doble']});
 assert.deepEqual(titleBlock(board),{title:'Fuente',date:'',rev:'C2',company:'',comments:['Doble']});
 const again=readBoard(writeBoard({...board,drawings:[]}));
 assert.equal(titleBlock(again).rev,'C2');
});
test('el arco de la herramienta: centro, inicio y fin en la grilla dan un cuarto de círculo exacto',()=>{
 const arc=arcFrom({x:10,y:10},{x:13,y:10},{x:10,y:13});
 assert.deepEqual(arc.b,{x:10,y:13});
 assert.ok(Math.abs(arc.m.x-12.12132)<1e-5&&Math.abs(arc.m.y-12.12132)<1e-5);
 assert.ok(Math.abs(Math.abs(arc.sweep)-Math.PI/2)<1e-9);
 // The end only sets the angle; the radius is the start's.
 assert.deepEqual(arcFrom({x:0,y:0},{x:2,y:0},{x:0,y:9}).b,{x:0,y:2});
 assert.equal(arcFrom({x:0,y:0},{x:0,y:0},{x:1,y:1}),null);
});

test('comparar placas: idénticas consigo mismas y cada diferencia en su lugar',()=>{
 const board=newBoard({userLayers:1});
 board.footprints.push(placed(board));
 const text=writeBoard(board),a=readBoard(text);
 assert.equal(compareBoards(a,readBoard(text)).identical,true);
 const moved=readBoard(text);moved.footprints[0]={...moved.footprints[0],x:21};
 assert.equal(compareBoards(moved,a).footprints.movedCount,1);
 const pad=readBoard(text);pad.footprints[0]=setPadProperties(pad.footprints[0],'1',{zoneConnect:'solid'},pad);
 assert.equal(compareBoards(pad,a).footprints.padCount,1);
 const field=readBoard(text);field.footprints[0]=setFieldStyle(field.footprints[0],'Value',{hidden:true},field);
 assert.equal(compareBoards(field,a).footprints.fieldCount,1);
 const block=readBoard(text);setTitleBlock(block,{rev:'B'});
 assert.notEqual(compareBoards(block,a).setup.titleBlock,'igual');
 const fewer=readBoard(text);setUserLayers(fewer,0);
 assert.notEqual(compareBoards(fewer,a).setup.layers,'igual');
 assert.equal(compareBoards(fewer,a).identical,false);
});

test('los campos del símbolo pasan a la huella al actualizar la placa',async()=>{
 const resistor=`(symbol "Device:R" (pin_numbers (hide yes)) (pin_names (offset 0)) (property "Reference" "R" (at 2.032 0 90)) (property "Value" "R" (at 0 0 90))
 (symbol "R_1_1" (pin passive line (at 0 3.81 270) (length 1.27) (name "~" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27)))))
  (pin passive line (at 0 -3.81 90) (length 1.27) (name "~" (effects (font (size 1.27 1.27)))) (number "2" (effects (font (size 1.27 1.27)))))))`;
 const symbol=(ref,x)=>`(symbol (lib_id "Device:R") (at ${x} 100 0) (unit 1) (in_bom yes) (on_board yes) (uuid "${ref}")
 (property "Reference" "${ref}" (at ${x+2} 100 0) (effects (font (size 1.27 1.27))))
 (property "Value" "10k" (at ${x+2} 102 0) (effects (font (size 1.27 1.27))))
 (property "Footprint" "Resistor_SMD:R_0805_2012Metric" (at ${x} 100 0) (hide yes) (effects (font (size 1.27 1.27))))
 (property "Datasheet" "https://ejemplo/r.pdf" (at ${x} 100 0) (hide yes) (effects (font (size 1.27 1.27))))
 (property "MPN" "RC0805" (at ${x} 100 0) (hide yes) (effects (font (size 1.27 1.27))))
 (instances (project "demo" (path "/root" (reference "${ref}") (unit 1)))))`;
 const text=`(kicad_sch (version 20250114) (generator "eeschema") (uuid "root") (paper "A4") (lib_symbols ${resistor}) ${symbol('R1',100)} ${symbol('R2',120)} (wire (pts (xy 100 96.19) (xy 120 96.19)) (uuid "w1")))`;
 const project=validateProject(importSchematic([{name:'demo.kicad_sch',text}],'demo'));
 assert.deepEqual(project.components.find(c=>c.ref==='R1').symbolFields,{Datasheet:'https://ejemplo/r.pdf',MPN:'RC0805'});
 const list=schematicNetlist(project),board=newBoard();
 assert.equal(list.parts.find(p=>p.ref==='R1').fields.MPN,'RC0805');
 await syncBoard(board,list);
 const fp=board.footprints.find(f=>f.ref==='R1');
 assert.equal(fp.properties.MPN,'RC0805');
 assert.equal(fp.properties.Datasheet,'https://ejemplo/r.pdf');
 // An update with nothing new changes nothing.
 const before=writeBoard(board),report=await syncBoard(board,list);
 assert.deepEqual([report.added,report.updated],[[],[]]);
 assert.equal(writeBoard(board),before);
});

// ---- automation channel and MCP ------------------------------------------------------------------
// A window that answers commands the way the page does, so the channel runs without Electron.
async function fakeChannel(){
 const profileRoot=fs.mkdtempSync(path.join(os.tmpdir(),'clab-auto-'));
 const listeners=[];
 const app={getVersion:()=>'9.9.9',on:(event,fn)=>listeners.push([event,fn])};
 const page=async(command,args)=>command==='help'?[{name:'pcb.info',summary:'Resumen',ui:'Panel Placa',params:{}}]:command==='pcb.info'?{ok:true,result:{footprints:3}}:command==='view.refresh'?{ok:true,result:{}}:command==='pcb.footprints'?{ok:true,result:Array.from({length:5000},(_,i)=>({ref:'R'+i,x:i,y:i,rot:0,side:'F.Cu'}))}:command==='pcb.track'?(args.points?{ok:true,result:{segments:1}}:{ok:false,error:'points debe ser una lista'}):{ok:false,error:'No existe el comando '+command};
 const web={isDestroyed:()=>false,executeJavaScript:async code=>{const m=/run\(("(?:[^"\\]|\\.)*"),(.*)\)$/.exec(code);const command=JSON.parse(m[1]);const reply=await page(command,JSON.parse(m[2]));return command==='help'?{ok:true,result:reply}:reply;},invalidate(){},capturePage:async()=>({toPNG:()=>Buffer.from('png'),getSize:()=>({width:2,height:1})})};
 const automation=createAutomation({app,window:()=>({webContents:web}),ready:Promise.resolve(),readKicadBundle:async()=>({}),atomicWrite,readProjectFile,profileRoot});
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
  assert.ok(list.result.some(c=>c.name==='file.openKicad')&&list.result.some(c=>c.name==='pcb.info'));
  assert.deepEqual(await (await ask('/run',{body:{command:'pcb.info'}})).json(),{ok:true,result:{footprints:3}});
  const failed=await ask('/run',{body:{command:'nada'}});
  assert.equal(failed.status,422);
  const batch=await (await ask('/batch',{body:{commands:[{command:'pcb.info'},{command:'nada'},{command:'pcb.info'}]}})).json();
  assert.deepEqual([batch.ok,batch.results.length],[false,2]);
  const all=await (await ask('/batch',{body:{commands:[{command:'nada'},{command:'pcb.info'}],continueOnError:true}})).json();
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
  const run=await rpc('tools/call',{name:'circuitlab_run',arguments:{command:'pcb.info'}});
  assert.deepEqual(JSON.parse(run.result.content[0].text),{footprints:3});
  const bad=await rpc('tools/call',{name:'circuitlab_run',arguments:{command:'nada'}});
  assert.equal(bad.result.isError,true);
  // A batch answers how many steps ran and which failed, not every result.
  const steps=Array.from({length:1266},(_,i)=>({command:'pcb.track',args:{points:[[i,0],[i,1]]}}));
  const many=await rpc('tools/call',{name:'circuitlab_batch',arguments:{commands:steps}});
  assert.equal(many.result.content[0].text,'{"ok":true,"count":1266,"failed":[]}');
  const broken=await rpc('tools/call',{name:'circuitlab_batch',arguments:{commands:[{command:'pcb.track',args:{points:[[0,0],[1,1]]}},{command:'pcb.track',args:{}},{command:'pcb.track',args:{points:[[0,0],[1,1]]}}],continueOnError:true}});
  assert.deepEqual(JSON.parse(broken.result.content[0].text),{ok:false,count:3,failed:[{index:1,command:'pcb.track',error:'points debe ser una lista'}]});
  assert.equal(broken.result.isError,true);
  const detailed=await rpc('tools/call',{name:'circuitlab_batch',arguments:{commands:steps.slice(0,2),details:true}});
  assert.equal(JSON.parse(detailed.result.content[0].text).results.length,2);
  // The same plan from a file.
  const plan=path.join(profileRoot,'plan.json');fs.writeFileSync(plan,JSON.stringify({commands:steps.slice(0,10)}));
  const script=await rpc('tools/call',{name:'circuitlab_script',arguments:{path:plan}});
  assert.equal(script.result.content[0].text,'{"ok":true,"count":10,"failed":[]}');
  // The whole board text and a base64 picture never land in the conversation.
  const exported=await rpc('tools/call',{name:'circuitlab_run',arguments:{command:'pcb.export'}});
  assert.equal(exported.result.isError,true);
  assert.match(exported.result.content[0].text,/file\.saveBoard/);
  assert.match((await rpc('tools/call',{name:'circuitlab_run',arguments:{command:'view.capture'}})).result.content[0].text,/circuitlab_capture/);
  // A long answer is cut, and says so.
  const long=JSON.parse((await rpc('tools/call',{name:'circuitlab_run',arguments:{command:'pcb.footprints'}})).result.content[0].text);
  assert.equal(long.truncated.total,5000);
  assert.ok(long.items.length>100&&long.items.length<5000);
  assert.match(long.truncated.note,/refs, keys o limit/);
  const picture=await rpc('tools/call',{name:'circuitlab_capture',arguments:{}});
  assert.deepEqual([picture.result.content[0].type,picture.result.content[0].mimeType],['image','image/png']);
  const unknown=await rpc('otra/cosa',{});
  assert.equal(unknown.error.code,-32601);
 }finally{child.kill();close();}
});
test('pads con el mismo número se distinguen por su orden',()=>{
 const text=`(footprint "T:Tab" (layer "F.Cu") (uuid "t") (at 0 0) (property "Reference" "Q1" (at 0 0 0) (layer "F.SilkS") (effects (font (size 1 1)))) (attr smd)
  (pad "2" smd rect (at -3 0) (size 1 1) (layers "F.Cu") (uuid "a")) (pad "2" smd rect (at 3 0) (size 4 4) (layers "F.Cu") (uuid "b")))`;
 const fp=setPadProperties(footprintFromText(text),'2',{zoneConnect:'solid'},null,1);
 assert.deepEqual(fp.pads.map(p=>zoneConnectName(p.zoneConnect)),['inherit','solid']);
 assert.deepEqual(setPadProperties(footprintFromText(text),'2',{zoneConnect:'solid'}).pads.map(p=>zoneConnectName(p.zoneConnect)),['solid','solid']);
 assert.throws(()=>setPadProperties(footprintFromText(text),'2',{zoneConnect:'solid'},null,2),/no tiene el pad 2/);
});
test('un símbolo fuera de la lista de materiales lo dice en la huella, como el netlist de KiCad',()=>{
 const lib=`(symbol "Device:R" (property "Reference" "R" (at 0 0 0)) (symbol "R_1_1" (pin passive line (at 0 3.81 270) (length 1.27) (name "~") (number "1")) (pin passive line (at 0 -3.81 90) (length 1.27) (name "~") (number "2"))))`;
 const text=`(kicad_sch (version 20250114) (generator "eeschema") (uuid "root") (paper "A4") (lib_symbols ${lib})
 (symbol (lib_id "Device:R") (at 100 100 0) (unit 1) (in_bom no) (on_board yes) (dnp yes) (uuid "r1") (property "Reference" "R1" (at 102 100 0)) (property "Value" "0" (at 102 102 0)) (property "Footprint" "R:R" (at 100 100 0) (hide yes))
  (instances (project "demo" (path "/root" (reference "R1") (unit 1))))))`;
 const project=validateProject(importSchematic([{name:'a.kicad_sch',text}],'demo'));
 assert.deepEqual(project.components.find(c=>c.ref==='R1').symbolFields,{exclude_from_bom:'',dnp:''});
});
