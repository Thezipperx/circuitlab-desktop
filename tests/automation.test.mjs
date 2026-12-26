// Automation for assistants and scripts: the commands, the local channel and the MCP server.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {commandList,runCommand} from '../dist/automation.mjs';
import {editor,desktop} from './assistant-fixture.mjs';
import {DesktopSession} from '../dist/desktop-client.mjs';
import {validateProject} from '../dist/project.mjs';
import {loadExample} from '../dist/examples.mjs';

test('sin editor abierto los comandos responden con un error',async()=>{
 assert.deepEqual(await runCommand('schematic.parts'),{ok:false,error:'El editor no está listo.'});
});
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
 assert.match((await runCommand('schematic.borrar')).error,/schematic\.remove/);assert.match((await runCommand('simulation.run',{duracion:1})).error,/no tiene el parámetro duracion.*duration/);assert.match((await runCommand('app.info',[1])).error,/objeto/);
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
 assert.equal(state.undo.length,1);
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
 assert.ok((await run('project.examples')).total>100);const found=await run('project.examples',{text:'555'});assert.ok(found.examples.length&&found.examples.every(e=>e.description));
 assert.ok((await run('project.example',{id:'led'})).parts>0);
});

test('los cables reales y las piezas recomendadas también se manejan con comandos',async()=>{
 const {state,run}=editor('bridge-full'),before=state.undo.length,all=state.project.wires.length;
 const made=await run('schematic.cable',{length:20,section:.5});assert.equal(made.wires,all);assert.equal(made.resistance,.7);assert.ok(state.project.wires.every(w=>w.cable.length===20));assert.equal(state.undo.length,before+1);
 await run('schematic.cable',{wires:[1],ideal:true});assert.equal(state.project.wires[0].cable,undefined);assert.ok(state.project.wires[1].cable);
 assert.match((await runCommand('schematic.cable',{wires:[999],length:1})).error,/No existe el cable 999/);assert.match((await runCommand('schematic.cable',{length:-1})).error,/1 mm a 10 km/);
 const advice=await run('simulation.parts',{refs:['D1']});assert.match(advice.circuit[0],/puente/);assert.equal(advice.parts.length,1);assert.deepEqual(advice.parts[0].refs,['D1','D2','D3','D4']);assert.equal(advice.parts[0].options[0].part,'1N4148');assert.ok(advice.parts[0].needs.some(n=>/Tensión inversa/.test(n)));
});
test('un asistente arma un circuito, lo lee, lo cambia y lo deshace',async()=>{
 const {state,run,refuse}=editor(null);
 const made=await run('project.build',{name:'Filtro',parts:[{ref:'V1',type:'ac',value:1,frequency:1000,pins:['IN','GND']},{ref:'R1',type:'resistor',value:'1k',pins:['IN','OUT']},{ref:'C1',type:'capacitor',value:'100n',pins:['OUT','GND']}]});
 assert.deepEqual([made.parts,made.problems,made.nets.sort()],[3,[],['IN','OUT']]);
 assert.deepEqual((await run('project.describe',{refs:['R1']})).parts,[{ref:'R1',type:'resistor',value:1000,pins:['IN','OUT']}]);
 assert.deepEqual(await run('schematic.set',{parts:{R1:{value:'2k2'},C1:{value:'47n',esr:'10m'}}}),{changed:{R1:{value:2200},C1:{value:4.7e-8,esr:.01}}});
 assert.deepEqual((await run('schematic.add',{parts:[{ref:'RL',type:'resistor',value:'10k',pins:['OUT','GND']}]})).added,['RL']);
 assert.equal((await run('schematic.connect',{pins:['RL.1','V1.+']})).net,'IN');assert.equal((await run('edit.undo')).undone,1);
 await run('schematic.rename',{ref:'RL',to:'RC'});await run('schematic.remove',{refs:['RC']});assert.equal((await run('schematic.parts')).total,3);
 assert.equal((await run('edit.undo',{steps:2})).undone,2);assert.ok((await run('schematic.parts')).parts.some(p=>p.ref==='RL'));assert.equal((await run('edit.redo')).redone,1);
 const count=state.undo.length;assert.match(await refuse('schematic.set',{parts:{R1:{value:'3k'},C1:{value:'nada'}}}),/C1 value/);assert.equal(state.undo.length,count);assert.equal(state.project.components.find(c=>c.ref==='R1').value,2200);
 assert.deepEqual((await run('schematic.materials')).materials.map(m=>m.refs).flat().sort(),['C1','R1','RC','V1']);assert.match((await run('schematic.materials',{format:'csv'})).text,/^Referencia,/);
});
test('una simulación contesta medidas, y muestras solo si se piden',async()=>{
 const {run,refuse}=editor(null);await run('project.build',{parts:[{ref:'V1',type:'ac',value:10,frequency:1000,pins:['A','GND']},{ref:'V2',type:'pulse',value:5,frequency:2000,duty:.25,pins:['P','GND']},{ref:'R1',type:'resistor',value:100,pins:['A','GND']},{ref:'R2',type:'resistor',value:'1k',pins:['P','A']}]});
 const r=await run('simulation.run',{duration:'10m',signals:['V(A)','P','V(P,A)','I(R1)','P(R1)','V(R1.1)'],refs:['R1']}),[a,p,,i,w]=r.signals;
 assert.equal(r.time,undefined);assert.ok(Math.abs(a.max-10)<.01&&Math.abs(a.rms-7.071)<.01&&Math.abs(a.mean)<.01&&Math.abs(a.frequency-1000)<1);
 assert.ok(Math.abs(p.mean-1.25)<.02&&Math.abs(p.duty-.25)<.01&&Math.abs(p.frequency-2000)<2&&p.unit==='V');assert.ok(Math.abs(i.max-.1)<1e-3&&i.unit==='A');assert.ok(Math.abs(w.mean-.5)<.01&&w.unit==='W');
 assert.equal(r.signals[5].max,a.max);assert.equal(r.parts.length,1);assert.ok(Math.abs(r.parts[0].meanPower-.5)<.01&&Math.abs(r.parts[0].peakVoltage-10)<.01);assert.deepEqual(r.damaged,[]);assert.equal(r.overloaded[0].ref,'R1');
 // Few points of a fast signal would draw another one: then the limits of each stretch come instead.
 const few=await run('simulation.run',{duration:.01,signals:['V(A)'],points:7});assert.equal(few.signals[0].values,undefined);assert.ok(Math.min(...few.signals[0].low)<-9.9&&Math.max(...few.signals[0].high)>9.9);assert.match(few.note,/from y to/);assert.equal(few.time.length,7);
 const close=await run('simulation.run',{duration:.01,signals:['V(A)'],points:21,from:.002,to:.003});assert.equal(close.signals[0].values.length,21);assert.equal(close.from,.002);assert.ok(Math.abs(close.signals[0].values[5]-10)<.1);
 assert.match(await refuse('simulation.run',{signals:['V(NADA)']}),/Redes con nombre: .*A/);assert.match(await refuse('simulation.run',{duration:.01,from:1,to:2}),/dentro de la captura/);assert.match(await refuse('simulation.run',{refs:['R7']}),/R7/);assert.match(await refuse('simulation.result'),/simulation\.run/);
 const dc=await run('simulation.run',{mode:'dc',signals:['V(A)']});assert.equal(typeof dc.signals[0].value,'number');assert.equal(dc.parts.length,4);
});
test('con una ventana, la simulación corre aparte: se la espera, se la retoma y se la corta',async()=>{
 let answer=null,result=null,shown=null;const engine=await import('../dist/engine.mjs');
 const {state,run,refuse}=editor('rc',s=>({result:()=>result,simulate:({mode,plan})=>new Promise((resolve,reject)=>{answer={go:()=>{result=engine.simulate(s.project,{mode,duration:plan.duration,steps:plan.steps});resolve(result);},reject};}),cancel:()=>answer?.reject(Error('Se canceló el cálculo.')),status:()=>({progress:.4,time:.001,of:.002}),show:what=>{shown=what;}}));
 const wait=async()=>{while(!answer)await new Promise(r=>setTimeout(r,1));},first=run('simulation.run',{duration:.002,signals:['V(C1)'],wait:.05});await wait();
 const late=await first;assert.equal(late.running,true);assert.equal(late.progress,.4);assert.match(late.note,/simulation\.result/);assert.equal(shown.signals.length,1);assert.equal((await run('app.info')).running.progress,.4);
 assert.match(await refuse('simulation.run',{}),/cálculo en curso/);const second=run('simulation.result',{wait:5});answer.go();assert.equal((await second).signals[0].name,'V(C1)');
 assert.equal((await run('simulation.result',{signals:['I(R1)'],from:.001})).signals[0].unit,'A');assert.match((await run('simulation.table',{signals:['V(C1)']})).text,/^"tiempo_s","V\(C1\) \[V\]"\n[\d.e-]+,[\d.e-]+\n/);
 answer=null;result=null;const third=runCommand('simulation.run',{wait:5});await wait();assert.equal((await run('simulation.cancel')).cancelled,true);assert.match((await third).error,/canceló/);assert.equal((await run('simulation.cancel')).cancelled,false);assert.match(await refuse('simulation.result'),/cambió/);assert.ok(state.project);
});
test('los programas de las placas se cargan comprobados',async()=>{
 const {state,run,refuse}=editor('component-arduino'),before=(await run('firmware.get',{ref:'U1'})).source;assert.match(before,/setup/);
 assert.match(await refuse('firmware.set',{ref:'U1',source:'void setup() {\n  pinMode(13, OUTPUT)\n}\nvoid loop() {}'}),/[Ll]ínea [23]/);assert.equal((await run('firmware.get',{ref:'U1'})).source,before);
 assert.equal((await run('firmware.set',{ref:'U1',source:'void setup() { Serial.begin(9600); Serial.println("hola"); }\nvoid loop() {}'})).lines,2);assert.equal(state.undo.length,1);assert.match(await refuse('firmware.get',{ref:'R1'}),/no lleva programa|No hay ninguna parte/);assert.match(await refuse('firmware.serial',{ref:'U1'}),/simulation\.run/);
});

test('un comando nunca deja un circuito que no se pueda guardar ni volver a abrir (issue 3)',async()=>{
 const {state,run,refuse}=editor('component-arduino'),before=JSON.stringify(state.project),long='x'.repeat(8193);
 for(const [name,args]of [['firmware.set',{ref:'U1',serialInput:long}],['firmware.set',{ref:'U1',source:'void setup(){}\nvoid loop(){}',serialInput:long}],['schematic.set',{ref:'U1',values:{serialInput:long}}],['schematic.set',{parts:{U1:{serialInput:long}}}],['schematic.add',{parts:[{type:'arduino',pins:{GND:'GND'},serialInput:long}]}]]){
  assert.match(await refuse(name,args),/8192/,name);assert.equal(JSON.stringify(state.project),before,name+' no cambia nada');assert.equal(state.undo.length,0);
 }
 // What fits is taken, and the circuit goes to a file and comes back whole.
 await run('firmware.set',{ref:'U1',serialInput:'x'.repeat(8192)});const saved=await run('project.get');await run('project.new',{});await run('project.load',{project:saved});assert.equal(state.project.components.find(c=>c.ref==='U1').serialInput.length,8192);
});

// ---- the channel of the desktop process ----------------------------------------------------------------
test('el canal de automatización pide el token y no atiende páginas web',async()=>{
 const d=await desktop();
 try{
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d.profileRoot,'automation.json'),'utf8')).token,d.info.token);
  assert.equal((await d.ask('/commands',{token:''})).status,401);assert.equal((await d.ask('/commands',{token:'x'.repeat(48)})).status,401);
  assert.equal((await d.ask('/commands',{headers:{origin:'https://evil.example'}})).status,403);assert.equal((await d.ask('/nada')).status,404);
  const names=(await d.ask('/commands')).result.map(c=>c.name);for(const name of ['file.open','file.save','file.export','view.capture','app.info','project.build'])assert.ok(names.includes(name),name);assert.equal(new Set(names).size,names.length);
  const health=(await d.ask('/health')).result;assert.deepEqual([health.version,health.hidden,health.busy],['9.9.9',false,null]);
  assert.equal((await d.command('app.info')).result.project.parts,3);const failed=await d.command('nada');assert.equal(failed.status,422);assert.equal(failed.ok,false);
  const batch=await d.ask('/batch',{body:{commands:[{command:'app.info'},{command:'nada'},{command:'app.info'}]}});assert.deepEqual([batch.ok,batch.results.length],[false,2]);
  assert.equal((await d.ask('/batch',{body:{commands:[{command:'nada'},{command:'app.info'}],continueOnError:true}})).results.length,2);
  const shot=await d.command('view.capture');assert.deepEqual([shot.result.png,shot.result.width],[Buffer.from('png').toString('base64'),2]);
  assert.equal((await d.ask('/quit',{body:{}})).status,409);assert.equal(d.quits(),0);
 }finally{await d.close();}
 assert.equal(fs.existsSync(path.join(d.profileRoot,'automation.json')),false);
});
test('los archivos se abren y se guardan por su ruta, sin pisar otros',async()=>{
 const d=await desktop(),at=name=>path.join(d.profileRoot,name),error=async(command,args)=>(await d.command(command,args)).error;
 try{
  assert.match(await error('file.save',{}),/falta path/);assert.match(await error('file.save',{path:'suelto.circuitlab'}),/ruta completa/);
  const saved=await d.command('file.save',{path:at('uno')});assert.equal(saved.result.file,at('uno.circuitlab'));assert.equal(d.file(),at('uno.circuitlab'));assert.equal(d.state.saved.name,'uno.circuitlab');
  await d.command('schematic.set',{ref:'R1',values:{value:'5k6'}});assert.equal((await d.command('file.save',{})).ok,true);assert.equal(JSON.parse(fs.readFileSync(at('uno.circuitlab'),'utf8')).components.find(c=>c.ref==='R1').value,5600);
  fs.writeFileSync(at('ajeno.circuitlab'),'{}');assert.match(await error('file.save',{path:at('ajeno.circuitlab')}),/Ya existe.*overwrite/);assert.equal(fs.readFileSync(at('ajeno.circuitlab'),'utf8'),'{}');assert.equal((await d.command('file.save',{path:at('ajeno.circuitlab'),overwrite:true})).ok,true);
  await d.command('project.example',{id:'led'});const opened=await d.command('file.open',{path:at('uno.circuitlab')});assert.equal(opened.result.components,d.state.project.components.length);assert.equal(d.state.project.components.find(c=>c.ref==='R1').value,5600);
  fs.writeFileSync(at('red.cir'),'Divisor\nV1 a 0 DC 10\nR1 a b 1k\nR2 b 0 1k\n.end');assert.equal((await d.command('file.open',{path:at('red.cir')})).result.parts,3);
  assert.equal((await d.command('file.export',{path:at('sale.cir')})).ok,true);assert.match(fs.readFileSync(at('sale.cir'),'utf8'),/R1 /);assert.equal((await d.command('file.export',{path:at('piezas.csv'),what:'materiales'})).ok,true);assert.match(fs.readFileSync(at('piezas.csv'),'utf8'),/^Referencia/);
  fs.writeFileSync(at('programa.ino'),'void setup() {}\nvoid loop() {}');await d.command('project.example',{id:'component-arduino'});assert.equal((await d.command('firmware.load',{ref:'U1',path:at('programa.ino')})).result.loaded,true);
  assert.match(await error('file.open',{path:at('no-esta.circuitlab')}),/No existe el archivo/);assert.match(await error('file.open',{path:at('uno.exe')}),/\.circuitlab/);assert.match(await error('file.export',{path:at('uno.exe')}),/\.png/);assert.match(await error('file.save',{ruta:'x'}),/no tiene el parámetro ruta/);assert.match(await error('file.save',{path:at('no/existe/x.circuitlab')}),/No existe la carpeta/);assert.equal(fs.existsSync(at('no')),false);assert.equal((await d.command('file.save',{path:at('nueva/x.circuitlab')})).ok,true);
  const shot=at('foto.png');assert.equal((await d.command('view.capture',{path:shot})).ok,true);assert.equal((await d.command('view.capture',{path:shot})).ok,true,'lo que se hizo en esta sesión se puede repetir');fs.writeFileSync(at('mia.png'),'x');assert.match(await error('view.capture',{path:at('mia.png')}),/Ya existe/);
 }finally{await d.close();}
});
test('solo overwrite: true reemplaza un archivo; un texto no vale como permiso (issue 2)',async()=>{
 const d=await desktop(),at=name=>path.join(d.profileRoot,name);
 try{
  for(const [command,name]of [['file.save','previo.circuitlab'],['file.export','previo.csv'],['view.capture','previo.png']]){
   const file=at(name),more=name.endsWith('.csv')?{what:'materiales'}:{};fs.writeFileSync(file,'mío');
   for(const overwrite of ['false','true','no','',0,1,null,[],{}]){const r=await d.command(command,{path:file,overwrite,...more});assert.equal(r.ok,false,command+' '+JSON.stringify(overwrite));assert.match(r.error,/overwrite debe ser true o false/);assert.equal(fs.readFileSync(file,'utf8'),'mío');}
   for(const overwrite of [undefined,false]){const r=await d.command(command,{path:file,overwrite,...more});assert.match(r.error,/Ya existe/);assert.equal(fs.readFileSync(file,'utf8'),'mío');}
   assert.equal((await d.command(command,{path:file,overwrite:true,...more})).ok,true);assert.notEqual(fs.readFileSync(file,'utf8'),'mío');
  }
 }finally{await d.close();}
});
test('un pedido que se abandona se corta, y los demás siguen en orden',async()=>{
 let hold=null,cancelled=0;const d=await desktop({more:()=>({simulate:()=>new Promise((resolve,reject)=>{hold=reject;}),cancel:()=>{cancelled++;hold?.(Error('Se canceló el cálculo.'));},show(){}})});
 try{
  const abort=new AbortController(),run=fetch(d.info.url+'/run',{method:'POST',signal:abort.signal,headers:{authorization:'Bearer '+d.info.token},body:JSON.stringify({command:'simulation.run',args:{wait:30}})}).catch(e=>e.name);
  while(!hold)await new Promise(r=>setTimeout(r,2));assert.equal((await d.ask('/status')).result.busy.command,'simulation.run');assert.equal((await d.ask('/status')).result.simulation.busy,true);
  // The state is told while the simulation goes on; the rest waits for its turn.
  assert.ok((await d.command('app.info')).ok);const next=d.command('schematic.check');abort.abort();assert.equal(await run,'AbortError');assert.equal((await next).ok,true);assert.equal(cancelled,1);assert.equal((await d.ask('/health')).result.busy,null);
 }finally{await d.close();}
});
test('una ventana oculta que la persona abre pasa a ser suya: ya no se cierra sola',async()=>{
 const d=await desktop({options:{hidden:true}});assert.equal((await d.ask('/health')).result.hidden,true);d.automation.shown();
 assert.equal((await d.ask('/health')).result.hidden,false);assert.equal((await d.ask('/quit',{body:{}})).status,409);await new Promise(r=>setTimeout(r,90));assert.equal(d.quits(),0);await d.close();
});
test('una ventana oculta que usan dos asistentes no se cierra porque se vaya uno',async()=>{
 const d=await desktop({options:{hidden:true}}),as=name=>({headers:{'x-circuitlab-client':name}});await d.ask('/health',as('a'));await d.ask('/health',as('b'));
 assert.equal((await d.ask('/quit',{body:{},...as('a')})).status,409);await new Promise(r=>setTimeout(r,80));assert.equal(d.quits(),0);assert.equal((await d.ask('/quit',{body:{},...as('b')})).status,200);await new Promise(r=>setTimeout(r,90));assert.equal(d.quits(),1);await d.close();
});
test('el token queda solo para su dueño',{skip:process.platform==='win32'&&'en Windows lo protege la carpeta del perfil'},async()=>{
 const d=await desktop();assert.equal(fs.statSync(path.join(d.profileRoot,'automation.json')).mode&0o777,0o600);await d.close();
});
test('un número de pieza encuentra su tipo, y un nombre casi correcto recibe la pista',async()=>{
 const {run,refuse}=editor('rc');assert.deepEqual((await run('library.search',{text:'lm2596'})).types.map(t=>[t.type,t.parts[0]]),[['buckreg','LM2596-ADJ']]);assert.equal((await run('library.search',{text:'IRF540NPBF'})).types[0].type,'nmos');
 assert.match(await refuse('project.build',{parts:[{ref:'Q1',type:'2N3904',pins:['A','B','GND']}]}),/type "npn" con part "2N3904"/);assert.match(await refuse('simulate'),/simulation\.run/);assert.match(await refuse('simulation.analyze',{type:'transient'}),/simulation\.run/);
 const sweep=await run('simulation.analyze',{type:'parameter',target:'R1.value',values:[500,1000],analysis:{type:'transient',duration:.02,steps:400},signals:['V(C1)']});for(const t of sweep.panels[0].traces)assert.ok(t.y.length===60&&Number.isFinite(t.max)&&t.x===undefined);assert.equal(sweep.panels[0].x.length,60);assert.match(sweep.note,/points/);
});
test('un conversor se mide con todos sus ciclos y su potencia sale de la energía',async()=>{
 const {run}=editor(null);await run('project.build',{parts:[{ref:'VIN',type:'dc',value:12,pins:['IN','GND']},{ref:'U1',type:'buckreg',part:'LM2596-ADJ',pins:{VIN:'IN',EN:'IN',GND:'GND',SW:'SW',FB:'FB'}},{ref:'D1',type:'schottky',pins:['GND','SW']},{ref:'L1',type:'inductor',value:'33u',pins:['SW','OUT'],ratings:{maxCurrent:4}},{ref:'C1',type:'electrolytic',value:'470u',esr:'30m',pins:['OUT','GND']},{ref:'R1',type:'resistor',value:'3k',pins:['OUT','FB']},{ref:'R2',type:'resistor',value:'1k',pins:['FB','GND']},{ref:'RL',type:'resistor',value:5,pins:['OUT','GND'],ratings:{maxPower:10}}]});
 const r=await run('simulation.run',{duration:'3m',from:'2.5m',signals:['V(OUT)','V(SW)'],refs:['RL','U1']}),[load,chip]=['RL','U1'].map(ref=>r.parts.find(p=>p.ref===ref));assert.ok(r.samples>=7000);assert.ok(Math.abs(r.signals[0].mean-4.95)<.15);assert.ok(Math.abs(r.signals[1].frequency-150000)<8000,String(r.signals[1].frequency));assert.ok(Math.abs(load.meanPower-5)<.3);assert.ok(chip.meanPower>0&&chip.meanPower<3,String(chip.meanPower));
});
test('un circuito grande se lee hoja por hoja',async()=>{
 const {state,run,refuse}=editor(null);await run('project.load',{project:JSON.parse(fs.readFileSync(new URL('../dist/circuitos/fuente-conmutada-240w.circuitlab',import.meta.url),'utf8'))});
 const whole=await run('project.describe');assert.equal(whole.parts.length,134);assert.equal(whole.sheets.length,9);assert.equal(whole.sheets.reduce((n,s)=>n+s.parts,0),134);
 const one=await run('project.describe',{sheet:4});assert.equal(one.sheet,whole.sheets[3].name);assert.equal(one.parts.length,whole.sheets[3].parts);assert.deepEqual((await run('project.describe',{sheet:one.sheet})).parts,one.parts);assert.match(await refuse('project.describe',{sheet:'99'}),/Entrada/);
 // Of a very large one, only the list of sheets: nobody reads a thousand parts by chance.
 const {project}=state,parts=project.components.filter(c=>c.type==='resistor'),many=[];for(let k=0;k<200;k++)many.push({...parts[k%parts.length],id:'x'+k,ref:'RX'+k,x:project.pages[0].x+40+(k%20)*20,y:project.pages[0].y+project.pages[0].h-20-Math.floor(k/20)*20});state.project={...project,components:[...project.components,...many]};
 const huge=await run('project.describe');assert.equal(huge.parts,undefined);assert.match(huge.note,/334 partes.*sheet/);assert.equal(huge.sheets[0].parts,whole.sheets[0].parts+200);
});
test('la imagen lleva los estilos de todo lo que dibuja',async()=>{
 const source=fs.readFileSync(new URL('../dist/sheet-image.mjs',import.meta.url),'utf8');for(const rule of ['.art{fill:none;stroke:currentColor','.art text{fill:currentColor','.imported .pin{display:none}','.junction{','.wire{'])assert.ok(source.includes(rule),rule);
 // The size of an imported text is its own: the rule that the editor has for the rest does not reach it.
 const {artMarkup}=await import('../dist/art.mjs');assert.match(artMarkup({art:{shapes:[],texts:[{x:0,y:0,s:12,t:'A'}]},ref:'U1',x:0,y:0,rotation:0,type:'kicadpart'}),/style="font-size:16\.3px"/);
});
test('un asistente del navegador recibe los mismos comandos',async()=>{
 const {offerTools}=await import('../dist/automation.mjs'),{state}=editor('rc'),tools=new Map();offerTools({registerTool:(tool,{signal})=>{assert.ok(signal);tools.set(tool.name,tool);}});offerTools(undefined);offerTools({});
 assert.ok((await tools.get('circuitlab_commands').execute({name:'simulation.run'})).params.duration);assert.equal((await tools.get('circuitlab_run').execute({command:'app.info'})).project.parts,3);
 assert.equal((await tools.get('circuitlab_build').execute({parts:[{ref:'V1',type:'dc',value:5,pins:['A','GND']},{ref:'R1',type:'resistor',value:'1k',pins:['A','GND']}]})).parts,2);assert.equal(state.project.components.filter(c=>c.type==='resistor').length,1);
 assert.equal((await tools.get('circuitlab_simulate').execute({mode:'dc',signals:['V(A)']})).signals[0].value,5);await assert.rejects(tools.get('circuitlab_run').execute({command:'nada'}),/No existe el comando/);
});
test('una ventana oculta la cierra quien la abrió, y el acceso cortado queda dicho',async()=>{
 const d=await desktop({options:{hidden:true}});assert.equal((await d.ask('/quit',{body:{}})).ok,true);await new Promise(r=>setTimeout(r,90));assert.equal(d.quits(),1);
 await d.automation.stop({refuse:true});assert.equal(JSON.parse(fs.readFileSync(path.join(d.profileRoot,'automation.json'),'utf8')).refused,true);await assert.rejects(d.ask('/health'));await d.close();
});
test('guardar de a poco no le pone el archivo a otro circuito, y mirar el proyecto no cambia nada (issues 110 y 111)',async()=>{
 // The session of the window behind the channel, as in the program.
 let session,hold=null;const d=await desktop({slow:code=>/circuitlab\.adopt/.test(code)?hold?.():null,more:state=>({load:p=>{session.beforeReplace();state.project=validateProject(p);session.changed();},edit:change=>{change();session.changed();},hand:()=>session.hand(),saved:(file,ticket)=>session.wrote(file,ticket),document:()=>state.project})}),at=name=>path.join(d.profileRoot,name),value=async v=>{await d.command('schematic.set',{ref:'R1',values:{value:v}});};
 session=new DesktopSession({api:{setDocument(){},onCommand:()=>()=>{},signalReady(){}},project:()=>d.state.project,prepare:()=>true,load(){},notify(){},status(){},backup(){},confirmReplace:()=>true});
 try{
  await value(1000);await d.command('file.save',{path:at('A')});assert.equal(session.dirty,false);const B={...JSON.parse(fs.readFileSync(at('A.circuitlab'),'utf8')),name:'B'};B.components.find(c=>c.ref==='R1').value=2000;fs.writeFileSync(at('B.circuitlab'),JSON.stringify(B));
  // Asking for the project is not saving it.
  await d.command('project.get',{});await d.command('simulation.settings',{});await d.command('file.open',{path:at('B.circuitlab')});assert.equal(session.dirty,false);assert.equal(session.file.name,'B.circuitlab');await value(1000);assert.equal(session.dirty,true);await value(2000);assert.equal(session.dirty,false);
  // The person opens another circuit while the file is being written.
  await value(3000);hold=()=>{hold=null;session.beforeReplace();d.state.project=validateProject({...loadExample('divider'),name:'C'});session.changed();};const reply=await d.command('file.save',{});assert.equal(reply.ok,true);assert.equal(JSON.parse(fs.readFileSync(at('B.circuitlab'),'utf8')).components.find(c=>c.ref==='R1').value,3000);assert.equal(session.file,null);assert.equal(session.dirty,true);
 }finally{await d.close();}
});
