// Uses CircuitLab Studio as an assistant would, through its MCP server, and checks every answer: it builds a circuit
// from words, simulates it, measures, analyses, looks, changes, undoes, saves, exports, programs a board and stops a
// long calculation. The pictures that it gets stay in the output folder, to be looked at.
//
//   node qa/automation/asistente.mjs --salida=carpeta [--perfil=carpeta] [--visible] [--recortado] [--env=CLAVE=valor] -- <servidor MCP> [argumentos]
//
// With --recortado the server gets only the variables that the official SDKs pass on, as most assistants do: on Linux it
// has to find out by itself which screen to use.
//
//   … -- circuitlab-studio --mcp
//   … --env=ELECTRON_RUN_AS_NODE=1 -- "release/win-unpacked/CircuitLab Studio.exe" release/win-unpacked/resources/app.asar.unpacked/desktop/mcp.cjs
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';

const split=process.argv.indexOf('--'),given=process.argv.slice(2,split<0?undefined:split),server=split<0?[]:process.argv.slice(split+1);
const option=name=>given.find(a=>a.startsWith('--'+name+'='))?.slice(name.length+3),out=path.resolve(option('salida')||'salida-asistente'),profile=path.resolve(option('perfil')||path.join(out,'perfil')),visible=given.includes('--visible');
if(!server.length){console.error('Falta el servidor MCP después de --');process.exit(2);}
fs.mkdirSync(out,{recursive:true});

// ---- the assistant ------------------------------------------------------------------------------------------
const SDK=process.platform==='win32'?['APPDATA','COMSPEC','HOMEDRIVE','HOMEPATH','LOCALAPPDATA','PATH','PATHEXT','PROCESSOR_ARCHITECTURE','PROGRAMDATA','PROGRAMFILES','PROGRAMFILES(X86)','PROGRAMW6432','SYSTEMDRIVE','SYSTEMROOT','TEMP','USERNAME','USERPROFILE','WINDIR']:['HOME','LOGNAME','PATH','SHELL','TERM','USER'];
const env={...(given.includes('--recortado')?Object.fromEntries(SDK.filter(key=>process.env[key]!==undefined).map(key=>[key,process.env[key]])):process.env),CIRCUITLAB_PROFILE:profile,...(visible?{}:{CIRCUITLAB_HIDDEN:'1'})};for(const pair of given.filter(a=>a.startsWith('--env='))){const [,key,value]=/^--env=([^=]+)=(.*)$/.exec(pair);env[key]=value;}
const child=spawn(server[0],server.slice(1),{stdio:['pipe','pipe','pipe'],env}),waiting=new Map(),notes=[],log=[];let buffer='',id=0,blank=0;
child.on('error',error=>{console.error('No arranca: '+error.message);process.exit(1);});
child.stderr.on('data',d=>log.push(String(d)));
child.stdout.on('data',d=>{buffer+=d;let at;while((at=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,at);buffer=buffer.slice(at+1);if(!line.trim()){blank++;continue;}const m=JSON.parse(line);if(waiting.has(m.id)){waiting.get(m.id)(m);waiting.delete(m.id);}else notes.push(m);}});
child.on('exit',code=>{if(waiting.size){console.log(`✖ el servidor se cerró con ${code} sin contestar\n${log.join('').slice(-3000)}`);process.exit(1);}});
const rpc=(method,params)=>new Promise(resolve=>{waiting.set(++id,resolve);child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');});
const call=async(name,args={},meta)=>{const start=performance.now(),r=await rpc('tools/call',{name,arguments:args,...(meta?{_meta:meta}:{})}),first=r.result?.content?.[0];let value=null;try{value=JSON.parse(first.text);}catch{}return {ms:Math.round(performance.now()-start),error:r.error?.message||(r.result?.isError?first.text:null),text:first?.text||'',value,image:first?.type==='image'?Buffer.from(first.data,'base64'):null};};
const run=(command,args={})=>call('circuitlab_run',{command,args});
let bad=0;
const check=(what,r,test=r=>!r.error)=>{let good=false;try{good=!!test(r);}catch{}if(!good)bad++;console.log(`${good?'✔':'✖'} ${what} · ${r.ms} ms${good?'':' · '+(r.error||r.text).slice(0,600)}`);return r;};
const look=async(what,name,args,least=8000)=>{const r=check(what,await call('circuitlab_capture',args),r=>r.image?.length>least);if(r.image)fs.writeFileSync(path.join(out,name+'.png'),r.image);};
const near=(a,b,part)=>Math.abs(a-b)<=part*Math.abs(b),began=performance.now();

// ---- the session --------------------------------------------------------------------------------------------
const found=await rpc('server/discover',{_meta:{'io.modelcontextprotocol/protocolVersion':'2026-07-28','io.modelcontextprotocol/clientCapabilities':{}}}),hello=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'prueba',version:'1'}});
check(`protocolo ${found.result?.supportedVersions} y ${hello.result?.protocolVersion} · versión ${hello.result?.serverInfo?.version}`,{ms:Math.round(performance.now()-began),text:JSON.stringify([found,hello])},()=>found.result.supportedVersions.length&&hello.result.protocolVersion==='2025-11-25');
child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
check('abrir la ventana',await run('app.info'));
check('armar un circuito',await call('circuitlab_build',{name:'Amplificador de una etapa',parts:[
 {ref:'V1',type:'dc',value:12,pins:['VCC','GND']},{ref:'VS',type:'ac',value:'10m',frequency:1000,pins:['IN','GND']},{ref:'C1',type:'capacitor',value:'10u',pins:['IN','B']},{ref:'R1',type:'resistor',value:'47k',pins:['VCC','B']},
 {ref:'R2',type:'resistor',value:'10k',pins:['B','GND']},{ref:'RC',type:'resistor',value:'2k2',pins:['VCC','C']},{ref:'RE',type:'resistor',value:470,pins:['E','GND']},{ref:'CE',type:'electrolytic',value:'100u',pins:['E','GND']},
 {ref:'Q1',type:'npn',part:'2N3904',pins:{C:'C',B:'B',E:'E'}},{ref:'C2',type:'capacitor',value:'10u',pins:['C','OUT']},{ref:'RL',type:'resistor',value:'10k',pins:['OUT','GND']}]}),r=>r.value.parts===11&&!r.value.problems.length);
check('simularlo',await call('circuitlab_simulate',{signals:['V(IN)','V(OUT)'],duration:'300m',from:'290m',refs:['Q1','RC']}),r=>near(r.value.signals[1].frequency,1000,.01)&&r.value.parts.length===2);
await look('ver la ventana','ventana',{},50000);await look('ver el esquema','esquema',{area:'esquema'},20000);await look('ver unas partes','partes',{refs:['Q1']});await look('ver el osciloscopio','osciloscopio',{area:'osciloscopio'});
check('respuesta en frecuencia',await run('simulation.analyze',{type:'ac',start:1,stop:'10M',points:31,signals:['V(OUT)']}),r=>Math.max(...r.value.panels[0].traces[0].y)>35);await look('ver el análisis','analisis',{area:'analisis'});
check('piezas recomendadas',await run('simulation.parts',{refs:['Q1','RC']}),r=>r.value.parts.length===2);await look('ver las piezas','componentes',{area:'componentes'});
check('cambiar valores',await run('schematic.set',{parts:{RC:{value:'1k'},RL:{value:'22k'}}}),r=>r.value.changed.RC.value===1000);
check('una medición vieja no vale',await run('simulation.result'),r=>/cambió/.test(r.error));
check('agregar partes',await run('schematic.add',{parts:[{ref:'D1',type:'led',pins:['VCC','LX']},{ref:'R9',type:'resistor',value:100,pins:['LX','GND']}]}),r=>r.value.added.length===2);
check('ver el daño de un LED mal calculado',await call('circuitlab_simulate',{duration:'200m',signals:['I(D1)']}),r=>[...r.value.damaged,...(r.value.overloaded||[])].some(p=>p.ref==='D1'));
check('deshacer',await run('edit.undo',{steps:2}),r=>r.value.undone===2);check('leer el circuito',await run('project.describe'),r=>r.value.parts.length===11&&r.value.parts.find(p=>p.ref==='RC').value===2200);
const base=path.join(out,'amplificador');check('guardar',await run('file.save',{path:base+'.circuitlab',overwrite:true}),r=>r.value.bytes>5000);
for(const [kind,args]of [['png'],['svg'],['pdf'],['cir'],['csv',{what:'materiales'}]])check('exportar .'+kind,await run('file.export',{path:`${base}.${kind}`,overwrite:true,...args}),r=>r.value.bytes>100);
check('abrir la netlist SPICE',await run('file.open',{path:base+'.cir'}),r=>r.value.parts>=9);check('abrir lo guardado',await run('file.open',{path:base+'.circuitlab'}),r=>r.value.components>11);
check('no pisar un archivo ajeno',(fs.writeFileSync(path.join(out,'ajeno.circuitlab'),'{}'),await run('file.save',{path:path.join(out,'ajeno.circuitlab')})),r=>/Ya existe/.test(r.error));
await run('project.example',{id:'component-arduino'});check('un programa con un error',await run('firmware.set',{ref:'U1',source:'void setup(){ int x = ; }\nvoid loop(){}'}),r=>/[Ll]ínea|line \d/.test(r.error)); // The compiler speaks the language of the window.
check('programar la placa',await run('firmware.set',{ref:'U1',source:'void setup(){ Serial.begin(9600); pinMode(13,OUTPUT); }\nvoid loop(){ digitalWrite(13,!digitalRead(13)); Serial.println(millis()); delay(10); }'}));
check('simularla',await call('circuitlab_simulate',{duration:'100m',signals:['V(U1.D13)']}),r=>near(r.value.signals[0].frequency,50,.05));check('leer el puerto serie',await run('firmware.serial',{ref:'U1'}),r=>/\d+\r?\n\d+/.test(r.value.output));
// Its wave, byte by byte: with nothing on the terminal there is none, and it says what to do.
check('un puerto al aire no tiene onda',await run('simulation.decode',{protocol:'uart'}),r=>/10 kΩ/.test(r.error));
await run('schematic.add',{parts:[{ref:'R90',type:'resistor',value:'10k',pins:['U1.TX','GND']}]});await call('circuitlab_simulate',{duration:'100m',signals:['V(U1.TX)']});check('leer sus bytes en el cable',await run('simulation.decode',{protocol:'uart'}),r=>r.value.baud===9600&&!r.value.errors&&/\d+\r?\n\d+/.test(r.value.text.tx));
// The chip itself: C with registers, assembler with its .hex, and ESP-IDF.
check('programarla en C',await run('firmware.set',{ref:'U1',language:'c',source:'#include <avr/io.h>\n#include <util/delay.h>\nint main(void)\n{\n  DDRB = 1 << PB5;\n  for (;;) { PORTB ^= 1 << PB5; _delay_ms(2); }\n}\n'}),r=>r.value.language==='c');check('simularla con sus ciclos',await call('circuitlab_simulate',{duration:'40m',signals:['V(U1.D13)']}),r=>near(r.value.signals[0].frequency,250,.005));check('mirar el procesador',await run('firmware.processor',{ref:'U1'}),r=>r.value.cycles>6e5&&r.value.line===6);
check('programarla en ensamblador',await run('firmware.set',{ref:'U1',language:'asm'}),r=>r.value.size===34);check('ver sus instrucciones',await run('firmware.listing',{ref:'U1',lines:3}),r=>/rjmp/.test(r.value.text));
await run('project.example',{id:'fw-esp-tasks'});check('un ESP32 con ESP-IDF',await call('circuitlab_simulate',{duration:'30m',signals:['V(R1)']}));check('sus tareas',await run('firmware.processor',{ref:'U1'}),r=>r.value.tasks.length===2);
check('abrir un circuito grande',await run('project.example',{id:'fuente-conmutada-240w'}),r=>r.value.parts===134);
check('simularlo con avance',await call('circuitlab_simulate',{duration:'5m',signals:['V(BULK)','V(VOUT)'],wait:200},{progressToken:'p'}),r=>r.value.signals.length===2&&notes.some(n=>n.params?.progressToken==='p'));await look('ver una hoja','hoja',{area:'esquema',sheet:'4'},20000);
check('un cálculo largo contesta antes de terminar',await call('circuitlab_simulate',{duration:'5m',wait:1}),r=>r.value.running&&r.ms<6000);check('cortarlo',await run('simulation.cancel'),r=>r.value.cancelled);check('seguir trabajando',await run('schematic.parts',{limit:1}),r=>r.value.total===134);

await run('project.example',{id:'anillo-de-seis-placas'});await call('circuitlab_simulate',{duration:'90m',signals:['V(R6)'],wait:600});check('leer un bus entre miles de flancos',await run('simulation.decode',{protocol:'uart'}),r=>r.value.count>60&&!r.value.errors&&!r.value.notes&&/vuelta completa/.test(r.value.text.tx));

// What a circuit shares: a variable for two resistors, a block made from them and what reaches the load.
check('armar con una variable',await run('project.build',{name:'Con variable',variables:{R:'9'},parts:[{ref:'V1',type:'dc',value:'10',pins:['IN','GND']},{ref:'R1',type:'resistor',value:'{R/9}',pins:['IN','OUT']},{ref:'R2',type:'resistor',value:'{R}',pins:['OUT','GND']}]}),r=>r.value.parts===3&&!r.value.problems.length);
check('medir la eficiencia',await run('simulation.analyze',{type:'efficiency'}),r=>near(r.value.efficiency,.9,1e-6)&&near(r.value.loss,1,1e-6));
check('cambiar la variable',await run('project.variables',{set:{R:18}}),r=>r.value.variables[0].value===18&&r.value.variables[0].usedBy.join()==='R1,R2');
check('la eficiencia según la variable',await run('simulation.analyze',{type:'efficiency',target:'R',values:[9,18,36]}),r=>r.value.panels[0].traces[0].y.every(v=>near(v,90,1e-6)));
check('hacer un bloque',await run('blocks.make',{refs:['R1','R2'],name:'Divisor'}),r=>r.value.ref==='X1'&&r.value.terminals.join()==='IN,OUT');
check('el bloque mide lo mismo',await run('simulation.analyze',{type:'efficiency'}),r=>near(r.value.efficiency,.9,1e-6));check('desarmarlo',await run('blocks.apart',{ref:'X1'}),r=>!r.error);check('quedan sus partes',await run('schematic.parts',{}),r=>r.value.parts.map(p=>p.ref).sort().join()==='R1,R2,V1');
await run('project.example',{id:'fuente-conmutada-240w'});check('un cálculo que no cabe se corta y lo dice',await run('simulation.analyze',{type:'efficiency',patience:1}),r=>r.value.measured.settled===false&&r.value.warnings.length>0&&r.ms<100000);check('la ventana sigue ahí',await run('schematic.parts',{limit:1}),r=>r.value.total===134);

// ---- the farewell -------------------------------------------------------------------------------------------
const window_=(()=>{try{return JSON.parse(fs.readFileSync(path.join(profile,'automation.json'),'utf8')).pid;}catch{return 0;}})(),stateOf=()=>{try{return fs.readFileSync(`/proc/${window_}/stat`,'utf8').replace(/^.*\) /,'')[0];}catch{return '';}},
 // On Linux a process that has ended stays in the list until its parent takes note: that one is not open.
 alive=()=>{try{process.kill(window_,0);}catch{return false;}return stateOf()!=='Z';};
if(child.exitCode!==null){console.log('✖ el servidor se había cerrado');process.exit(1);}const code=await new Promise(resolve=>{child.once('exit',resolve);child.stdin.end();});for(let n=0;n<40&&!visible&&alive();n++)await new Promise(r=>setTimeout(r,250));
if(blank){bad++;console.log(`✖ ${blank} líneas vacías en la salida del servidor`);}
if(!visible&&alive()){bad++;console.log(`✖ la ventana oculta quedó abierta${stateOf()?' (estado '+stateOf()+')':''}`);}
console.log(`${bad?bad+' fallas':'Todo bien'} · el servidor salió con ${code} · ${Math.round((performance.now()-began)/1000)} s · imágenes en ${out}`);process.exit(bad||code?1:0);
