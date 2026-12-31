// The MCP server as an assistant uses it: both generations of the protocol, what it answers to mistakes, and how it
// opens, waits for and leaves the window.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {desktop,assistant,folder} from './assistant-fixture.mjs';
const require=createRequire(import.meta.url),{createProtocol,MODERN,LEGACY}=require('../desktop/mcp-protocol.cjs'),{serverFor,installedAt,clientsFor,keepHelper}=require('../desktop/assistant.cjs'),{withSession,appImageOf,windowEnv}=require('../desktop/mcp-session.cjs');
const M='io.modelcontextprotocol/';

test('un asistente anterior empieza con initialize y recibe su versión',async()=>{
 const d=await desktop();
 for(const [asked,given]of [...LEGACY.map(v=>[v,v]),['1999-01-01',LEGACY[0]],['2026-07-28',LEGACY[0]]]){
  const a=assistant(d.profileRoot),{result}=await a.rpc('initialize',{protocolVersion:asked,capabilities:{},clientInfo:{name:'x',version:'1'}});
  assert.equal(result.protocolVersion,given);assert.equal(result.serverInfo.name,'circuitlab');assert.match(result.serverInfo.version,/^\d+\.\d+\.\d+/);assert.match(result.instructions,/circuitlab_build/);assert.deepEqual(Object.keys(result.capabilities).sort(),['prompts','resources','tools']);
  a.write({jsonrpc:'2.0',method:'notifications/initialized'});assert.deepEqual((await a.rpc('ping')).result,{});
  const {tools}=(await a.rpc('tools/list')).result;assert.ok(tools.length>=5);assert.equal(tools[0].resultType,undefined);
  for(const tool of tools){assert.match(tool.name,/^circuitlab_[a-z]+$/);assert.equal(tool.inputSchema.type,'object');assert.equal(typeof tool.annotations.readOnlyHint,'boolean');assert.equal(tool.annotations.openWorldHint,false);}
  assert.equal(await a.close(),0);
 }
 await d.close();
});
test('uno de la revisión 2026-07-28 no saluda: cada pedido trae su versión',async()=>{
 const d=await desktop(),a=assistant(d.profileRoot);
 try{
  const found=(await a.modern('server/discover')).result;assert.deepEqual(found.supportedVersions,MODERN);assert.equal(found.resultType,'complete');assert.ok(found.ttlMs>0);assert.equal(found.cacheScope,'private');assert.equal(found._meta[M+'serverInfo'].name,'circuitlab');assert.match(found.instructions,/GND/);
  const list=(await a.modern('tools/list')).result;assert.equal(list.resultType,'complete');assert.ok(list.ttlMs>=0&&list.tools.length);
  const run=(await a.modern('tools/call',{name:'circuitlab_run',arguments:{command:'app.info'}})).result;assert.equal(run.resultType,'complete');assert.equal(run.ttlMs,undefined);assert.equal(JSON.parse(run.content[0].text).project.parts,3);
  const other=await a.rpc('tools/list',{_meta:{[M+'protocolVersion']:'2030-01-01',[M+'clientCapabilities']:{}}});assert.equal(other.error.code,-32022);assert.deepEqual(other.error.data,{supported:MODERN,requested:'2030-01-01'});
  assert.equal((await a.rpc('tools/list',{_meta:{[M+'protocolVersion']:MODERN[0]}})).error.code,-32602);
  // What each generation lacks is said as such, so that a client tries the other one.
  assert.equal((await a.modern('initialize')).error.code,-32601);assert.equal((await a.modern('ping')).error.code,-32601);assert.ok((await a.rpc('server/discover')).error);
  // The same process attends both at once.
  assert.equal((await a.rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{}})).result.protocolVersion,'2025-06-18');
 }finally{await a.close();await d.close();}
});
test('los pedidos mal hechos reciben el error que les toca, y la conversación sigue',async()=>{
 const d=await desktop(),a=assistant(d.profileRoot),last=()=>a.lines.at(-1);
 try{
  const wrong=async(text,code)=>{const n=a.lines.length;a.write(text);await a.until(()=>a.lines.length>n);assert.equal(last().error.code,code,text);assert.ok(!('id' in last())||last().id!==null);};
  await wrong('{esto no',-32700);await wrong('[]',-32600);await wrong('{"jsonrpc":"1.0","id":7,"method":"ping"}',-32600);assert.equal(last().id,7);await wrong('{"jsonrpc":"2.0","id":null,"method":"ping"}',-32600);await wrong('"texto"',-32600);
  assert.equal((await a.rpc('no/existe')).error.code,-32601);assert.equal((await a.call('nada',{})).error.code,-32602);assert.equal((await a.rpc('tools/call',{name:'circuitlab_run',arguments:[1]})).error.code,-32602);
  // A mistake inside of a tool is an answer that the assistant can read and mend.
  const bad=(await a.call('circuitlab_run',{command:'schematic.set',args:{ref:'R99',values:{value:1}}})).result;assert.equal(bad.isError,true);assert.match(bad.content[0].text,/R99/);assert.equal((await a.call('circuitlab_run',{})).result.isError,true);
  assert.match((await a.call('circuitlab_run',{command:'view.capture'})).result.content[0].text,/circuitlab_capture/);assert.match((await a.call('circuitlab_commands',{prefix:'zzz'})).result.content[0].text,/schematic\./);
  // The 2025-03-26 version puts several messages in one line, and they are answered in one.
  const n=a.lines.length;a.write([{jsonrpc:'2.0',id:'a',method:'ping'},{jsonrpc:'2.0',method:'notifications/initialized'},{jsonrpc:'2.0',id:'b',method:'nada'}]);await a.until(()=>a.lines.length>n);assert.deepEqual(last().map(m=>[m.id,!!m.error]),[['a',false],['b',true]]);
  assert.equal(a.child.exitCode,null);
 }finally{await a.close();await d.close();}
});
test('las herramientas arman, simulan, miran y corren listas de pasos',async()=>{
 const d=await desktop(),a=assistant(d.profileRoot);
 try{
  const built=a.value(await a.call('circuitlab_build',{name:'Divisor',parts:[{ref:'V1',type:'dc',value:10,pins:['IN','GND']},{ref:'R1',type:'resistor',value:'1k',pins:['IN','OUT']},{ref:'R2',type:'resistor',value:'3k',pins:['OUT','GND']}]}));assert.deepEqual([built.project,built.parts,built.problems],['Divisor',3,[]]);
  const dc=a.value(await a.call('circuitlab_simulate',{mode:'dc',signals:['V(OUT)']}));assert.ok(Math.abs(dc.signals[0].value-7.5)<1e-6);
  const shot=(await a.call('circuitlab_capture',{})).result.content;assert.deepEqual([shot[0].type,shot[0].mimeType,shot[1].text],['image','image/png','2 × 1']);
  const commands=(await a.call('circuitlab_commands',{})).result.content[0].text;assert.ok(commands.length<10000);for(const {name}of (await d.ask('/commands')).result)assert.ok(commands.includes(name+'('),name);
  const detail=a.value(await a.call('circuitlab_commands',{prefix:'simulation.run'}));assert.deepEqual(detail.map(c=>c.name),['simulation.run']);assert.ok(detail[0].params.duration);
  const batch=await a.call('circuitlab_batch',{commands:[{command:'schematic.set',args:{ref:'R1',values:{value:1500}}},{command:'nada'},{command:'app.info'}]});assert.equal(batch.result.isError,true);assert.deepEqual([a.value(batch).count,a.value(batch).notRun,a.value(batch).failed[0].index],[2,1,1]);
  // Paths are written from the folder of the assistant, and the window needs them whole.
  const inside=fs.mkdtempSync(path.join(process.cwd(),'tmp-mcp-')),relative=path.relative(process.cwd(),inside);
  try{
   fs.writeFileSync(path.join(inside,'plan.json'),JSON.stringify([{command:'schematic.set',args:{ref:'R1',values:{value:2000}}},{command:'file.save',args:{path:relative+'/d.circuitlab'}}]));
   assert.deepEqual(a.value(await a.call('circuitlab_script',{path:relative+'/plan.json'})),{ok:true,count:2,failed:[]});assert.equal(JSON.parse(fs.readFileSync(path.join(inside,'d.circuitlab'),'utf8')).components.find(c=>c.ref==='R1').value,2000);
  }finally{fs.rmSync(inside,{recursive:true,force:true});}
  assert.match((await a.call('circuitlab_script',{path:'no-esta.json'})).result.content[0].text,/No se pudo leer/);
  const circuit=JSON.parse((await a.rpc('resources/read',{uri:'circuitlab://circuito'})).result.contents[0].text);assert.equal(circuit.parts.length,3);assert.equal((await a.rpc('resources/read',{uri:'circuitlab://nada'})).error.code,-32002);
  const prompts=(await a.rpc('prompts/list')).result.prompts;for(const {name}of prompts)assert.ok((await a.rpc('prompts/get',{name,arguments:{que:'un filtro'}})).result.messages[0].content.text.length>100);assert.equal((await a.rpc('prompts/get',{name:'nada'})).error.code,-32602);
 }finally{await a.close();await d.close();}
});
test('una respuesta larga se recorta con aviso y sigue siendo JSON',async()=>{
 const d=await desktop({id:null}),a=assistant(d.profileRoot);
 try{
  await d.command('file.open',{path:path.resolve('dist/circuitos/fuente-conmutada-240w.circuitlab')}).then(r=>assert.ok(r.ok,r.error));
  const text=(await a.call('circuitlab_run',{command:'schematic.netlist'})).result.content[0].text,whole=JSON.parse(text);assert.ok(text.length<=30000);
  const long=(await a.call('circuitlab_run',{command:'project.get'})).result.content[0].text,cut=JSON.parse(long);assert.ok(long.length<=30000&&/^\d+ de 3\d\d$/.test(cut.truncated.components)&&/file\.save/.test(cut.truncated.note));assert.equal(cut.name,'Fuente conmutada de 240 W');assert.ok(whole.total>50);
  const list=JSON.parse((await a.call('circuitlab_commands',{detail:true})).result.content[0].text);assert.ok(Array.isArray(list)||/^\d+ de \d+$/.test(list.truncated.items));
 }finally{await a.close();await d.close();}
});
test('lo que se cancela deja de contestarse, y el avance se cuenta mientras dura',async()=>{
 let hold=null,progress=0,cancelled=0;const d=await desktop({more:()=>({simulate:()=>new Promise((resolve,reject)=>{hold=reject;}),cancel:()=>{cancelled++;hold?.(Error('Se canceló el cálculo.'));},show(){},status:()=>hold?{progress:progress=Math.min(.99,progress+.2),time:.001*progress,of:.001,remaining:'3 s'}:null})}),a=assistant(d.profileRoot);
 try{
  let answered=false;void a.send('larga','tools/call',{name:'circuitlab_simulate',arguments:{wait:30},_meta:{progressToken:'t1'}}).then(()=>{answered=true;});
  const told=()=>a.lines.filter(m=>m.method==='notifications/progress'&&m.params.progressToken==='t1').map(m=>m.params);await a.until(()=>told().length>=3,8000);
  const steps=told();assert.ok(steps.every((s,i)=>!i||s.progress>steps[i-1].progress)&&steps.every(s=>s.total===100));assert.match(steps[0].message,/s de .* · 3 s/);
  a.write({jsonrpc:'2.0',method:'notifications/cancelled',params:{requestId:'larga',reason:'ya no'}});await a.until(()=>cancelled===1);
  const n=told().length;assert.equal(a.value(await a.call('circuitlab_run',{command:'schematic.parts'})).total,3);await new Promise(r=>setTimeout(r,1200));assert.equal(answered,false);assert.equal(told().length,n);
  a.write({jsonrpc:'2.0',method:'notifications/cancelled',params:{requestId:'no-existe'}});assert.deepEqual((await a.rpc('ping')).result,{});
 }finally{await a.close();await d.close();}
});
test('si la persona corta el acceso, el asistente lo sabe en vez de abrir otra ventana',async()=>{
 const d=await desktop(),a=assistant(d.profileRoot,{env:{CIRCUITLAB_APP:path.resolve('no-existe.exe'),DISPLAY:process.env.DISPLAY||':0'}});
 try{
  assert.ok(!(await a.call('circuitlab_run',{command:'app.info'})).result.isError);await d.automation.stop({refuse:true});
  const refused=(await a.call('circuitlab_run',{command:'app.info'})).result;assert.equal(refused.isError,true);assert.match(refused.content[0].text,/cortó el acceso.*Conectar un asistente/);
  // The mark of a window that is gone does not keep anybody out.
  fs.writeFileSync(path.join(d.profileRoot,'automation.json'),JSON.stringify({refused:true,pid:999999}));const gone=(await a.call('circuitlab_run',{command:'app.info'})).result;assert.match(gone.content[0].text,/no abrió su canal/);
 }finally{await a.close();await d.close();}
});
test('sin nadie a quien abrir la ventana, el error dice qué hacer',async()=>{
 const a=assistant(folder(),{env:{CIRCUITLAB_APP:''}});
 try{const {result}=await a.call('circuitlab_run',{command:'app.info'});assert.equal(result.isError,true);assert.match(result.content[0].text,process.platform==='linux'&&!process.env.DISPLAY&&!process.env.WAYLAND_DISPLAY?/sesión gráfica/:/CIRCUITLAB_APP/);assert.ok((await a.rpc('tools/list')).result.tools.length);}finally{await a.close();}
});
test('la respuesta que nadie espera no se cuenta dos veces',async()=>{
 const sent=[],waits=[],protocol=createProtocol({info:{name:'x',version:'1'},instructions:'',tools:[{name:'a'}],callTool:(name,args,{signal})=>new Promise((resolve,reject)=>{waits.push(resolve);signal.addEventListener('abort',()=>reject(Error('cortado')));}),send:m=>sent.push(m)});
 const first=protocol.receive('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"a"}}');await protocol.receive('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"a"}}');assert.equal(sent.at(-1).error.code,-32600);assert.equal(protocol.busy,1);
 waits[0]({content:[]});await first;assert.deepEqual(sent.at(-1),{jsonrpc:'2.0',id:1,result:{content:[]}});assert.equal(protocol.busy,0);
 const second=protocol.receive('{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"a"}}'),count=sent.length;protocol.close();await second;assert.equal(sent.length,count);
});
test('el servidor encuentra la pantalla aunque el asistente no se la pase',()=>{
 // What the official SDKs and Codex give to a server on Linux: nothing about the screen.
 const given={HOME:'/home/ana',PATH:'/usr/bin',SHELL:'/bin/bash',LANG:'C',TERM:''},above={40:30,30:20,20:10,10:1};
 const read=pid=>{if(pid===40)throw Error('EACCES');return {30:{HOME:'/home/ana',CLAVE:'secreta'},20:{DISPLAY:':1',WAYLAND_DISPLAY:'wayland-0',XDG_RUNTIME_DIR:'/run/user/1000',XAUTHORITY:'/run/x',LANG:'es_AR.UTF-8',CLAVE:'secreta',PATH:'/otro',HOME:'/otra'},10:{DISPLAY:':9'}}[pid];},look={platform:'linux',pid:40,read,above:pid=>above[pid]};
 // The nearest one with a screen is asked, only for the session, and what the assistant did say is kept.
 assert.deepEqual(withSession(given,look),{HOME:'/home/ana',PATH:'/usr/bin',SHELL:'/bin/bash',LANG:'C',DISPLAY:':1',WAYLAND_DISPLAY:'wayland-0',XDG_RUNTIME_DIR:'/run/user/1000',XAUTHORITY:'/run/x'});
 for(const told of [{DISPLAY:':5'},{WAYLAND_DISPLAY:'wayland-3'}])assert.equal(withSession(told,look),told);
 // Over ssh nobody has a screen; neither does it matter outside Linux, nor is anybody asked for ever.
 assert.equal(withSession(given,{...look,read:()=>({HOME:'/home/ana'})}),given);assert.equal(withSession(given,{...look,platform:'win32',read:()=>assert.fail('no tenía que preguntar')}),given);
 let asked=0;assert.equal(withSession(given,{...look,read:()=>{asked++;return {};},above:pid=>pid}),given);assert.ok(asked<=32);assert.equal(withSession(given,{...look,above:()=>{throw Error('ya no está');}}),given);
});
test('con procesos de verdad, la pantalla sale de quien arrancó al asistente',{skip:process.platform!=='linux'},()=>{
 // terminal (with a screen) → assistant (that hands over little) → server
 const server="console.log(JSON.stringify(require('./desktop/mcp-session.cjs').withSession(process.env)))",assistant_=`const {execFileSync}=require('child_process');process.stdout.write(execFileSync(process.execPath,['-e',${JSON.stringify(server)}],{env:{HOME:'/x',PATH:process.env.PATH}}));`;
 const seen=JSON.parse(execFileSync(process.execPath,['-e',`const {execFileSync}=require('child_process');process.stdout.write(execFileSync(process.execPath,['-e',${JSON.stringify(assistant_)}],{env:{PATH:process.env.PATH}}));`],{encoding:'utf8',env:{PATH:process.env.PATH,DISPLAY:':77',XDG_SESSION_TYPE:'x11',CLAVE:'secreta'}}));
 assert.deepEqual([seen.DISPLAY,seen.XDG_SESSION_TYPE,seen.HOME,seen.CLAVE],[':77','x11','/x',undefined]);
});
test('lo que un AppImage deja en el entorno no llega a la ventana ni se toma por propio',()=>{
 const mine={APPIMAGE:'/home/ana/CircuitLab.AppImage',APPDIR:'/tmp/.mount_Circui1'};assert.equal(appImageOf(mine,'/tmp/.mount_Circui1/circuitlab-studio'),mine.APPIMAGE);
 for(const [env,file] of [[{APPIMAGE:'/home/ana/Cursor.AppImage',APPDIR:'/tmp/.mount_Cursor'},'/opt/CircuitLab Studio/circuitlab-studio'],[{APPIMAGE:'/home/ana/Cursor.AppImage',APPDIR:'/tmp/.mount_Cir'},'/tmp/.mount_Circui1/circuitlab-studio'],[{APPIMAGE:'/x.AppImage'},'/tmp/a'],[{},'/tmp/a']])assert.equal(appImageOf(env,file),null);
 const env={HOME:'/home/ana',DISPLAY:':0',APPIMAGE:'/home/ana/Cursor.AppImage',APPDIR:'/tmp/.mount_Cursor/',ARGV0:'Cursor',OWD:'/home/ana',ELECTRON_RUN_AS_NODE:'1',PORTABLE_EXECUTABLE_FILE:'D:\\otro.exe',PATH:'/tmp/.mount_Cursor:/tmp/.mount_Cursor/usr/sbin:/usr/bin:/tmp/.mount_Cursor2',LD_LIBRARY_PATH:'/tmp/.mount_Cursor/usr/lib',XDG_DATA_DIRS:'/tmp/.mount_Cursor/usr/share/:/usr/share/'};
 assert.deepEqual(windowEnv(env),{HOME:'/home/ana',DISPLAY:':0',PATH:'/usr/bin:/tmp/.mount_Cursor2',XDG_DATA_DIRS:'/usr/share/'});assert.equal(env.ELECTRON_RUN_AS_NODE,'1');assert.deepEqual(windowEnv({PATH:'C:\\a;C:\\b',ELECTRON_RUN_AS_NODE:'1'}),{PATH:'C:\\a;C:\\b'});
});
test('con Nix, la configuración apunta al perfil donde quedó instalado',async()=>{
 const own='/nix/store/abc-circuitlab-studio-9/bin/circuitlab-studio',links={'/home/ana/.nix-profile/bin/circuitlab-studio':own,'/run/current-system/sw/bin/circuitlab-studio':'/nix/store/otro-circuitlab-studio-8/bin/circuitlab-studio','/usr/bin/circuitlab-studio':'/opt/CircuitLab Studio/circuitlab-studio'},files={access:async f=>{if(!Object.hasOwn(links,f))throw Error('no está');},realpath:async f=>links[f]??f},env={HOME:'/home/ana',USER:'ana',CIRCUITLAB_APP:own};
 assert.equal(await installedAt(env,files),'/home/ana/.nix-profile/bin/circuitlab-studio');assert.equal(await installedAt({HOME:'/home/ana'},files),'/usr/bin/circuitlab-studio');
 // Run without installing it, there is no better place than its own folder. The one of the system is another version.
 const bare={...env,HOME:'/home/luz',USER:'luz'};assert.equal(await installedAt(bare,files),null);assert.deepEqual(serverFor({platform:'linux',execPath:'/nix/store/x-electron/libexec/electron/electron',script:'x',env:bare,installed:null}),{command:own,args:['--mcp'],env:{}});
 // The package runs on the same Electron as the others.
 const {devDependencies}=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')),major=devDependencies.electron.split('.')[0];for(const file of ['../flake.nix','../nix/package.nix'])assert.deepEqual([...new Set(fs.readFileSync(new URL(file,import.meta.url),'utf8').match(/electron_\d+/g))],['electron_'+major],file);
});
test('la configuración apunta a algo que sigue estando cuando el programa se cierra',async()=>{
 const win=serverFor({platform:'win32',execPath:'C:\\Program Files\\CircuitLab Studio\\CircuitLab Studio.exe',script:'C:\\x\\mcp.cjs'});assert.deepEqual([win.args,win.env],[['C:\\x\\mcp.cjs'],{ELECTRON_RUN_AS_NODE:'1'}]);
 // Neither an AppImage nor the portable have an inside once they are closed.
 assert.deepEqual(serverFor({platform:'linux',execPath:'/tmp/.mount_x/circuitlab-studio',script:'/tmp/.mount_x/mcp.cjs',env:{APPIMAGE:'/home/ana/CircuitLab.AppImage',APPDIR:'/tmp/.mount_x'}}),{command:'/home/ana/CircuitLab.AppImage',args:['--mcp'],env:{}});
 // Opened from a terminal of Cursor, which is an AppImage as well: its variables are not ours.
 assert.equal(serverFor({platform:'linux',execPath:'/opt/CircuitLab Studio/circuitlab-studio',script:'x',installed:'/usr/bin/circuitlab-studio',env:{APPIMAGE:'/home/ana/Cursor.AppImage',APPDIR:'/tmp/.mount_Cursor1'}}).command,'/usr/bin/circuitlab-studio');
 assert.deepEqual(serverFor({platform:'linux',execPath:'/opt/CircuitLab Studio/circuitlab-studio',script:'x',installed:'/usr/bin/circuitlab-studio'}),{command:'/usr/bin/circuitlab-studio',args:['--mcp'],env:{}});
 const portable={platform:'win32',execPath:'C:\\Temp\\x\\CircuitLab Studio.exe',script:'C:\\Temp\\x\\mcp.cjs',env:{PORTABLE_EXECUTABLE_FILE:'D:\\CircuitLab.exe'}};assert.deepEqual(serverFor(portable),{needs:'node'});
 assert.deepEqual(serverFor({...portable,node:true,helper:'C:\\perfil\\mcp.cjs'}),{command:'node',args:['C:\\perfil\\mcp.cjs'],env:{CIRCUITLAB_APP:'D:\\CircuitLab.exe'}});
 const clients=clientsFor(win,'win32');assert.match(clients[0].text,/^claude mcp add circuitlab --scope user -e "ELECTRON_RUN_AS_NODE=1" -- "C:\\Program Files/);for(const c of clients)assert.ok(c.name&&c.where&&c.text);
 for(const id of ['claude','vscode','otro']){const json=JSON.parse(clients.find(c=>c.id===id).text),server=(json.mcpServers||json.servers).circuitlab;assert.equal(server.command,win.command);}
 assert.match(clientsFor({command:"/home/ana/mis cosas/it's.AppImage",args:['--mcp'],env:{}},'linux')[0].text,/-- '\/home\/ana\/mis cosas\/it'\\''s\.AppImage' --mcp$/);
 // The copy that the portable leaves runs on its own, with its version.
 const where=folder(),file=await keepHelper({fs:fs.promises,folder:where,from:path.resolve('desktop'),version:'1.2.3'});const {spawnSync}=await import('node:child_process'),out=spawnSync(process.execPath,[file],{input:'{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}\n',encoding:'utf8',env:{...process.env,CIRCUITLAB_PROFILE:where}});assert.equal(JSON.parse(out.stdout).result.serverInfo.version,'1.2.3');
});
