// What was reported on 0.36.1 (issues 156 to 175), each one as it was described.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {simulate} from '../dist/engine.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {validateProject} from '../dist/project.mjs';
import {importNetlist} from '../dist/spice-import.mjs';
import {netlist} from '../dist/spice-export.mjs';
import {importSchematic} from '../dist/kicad/schematic.mjs';
import {spiceNumber} from '../dist/kicad/symbols.mjs';
import {readCopper} from '../dist/kicad/board.mjs';
import {wiresFromBoard} from '../dist/kicad/board-wires.mjs';
import {trackLimit} from '../dist/cables.mjs';
import {compileForEsp} from '../dist/esp/c.mjs';
import {appendTrace,viewTrace} from '../dist/live.mjs';
import {AppSettings} from '../dist/app-settings.mjs';
import {DesktopSession} from '../dist/desktop-client.mjs';
import {OpenDocuments} from '../dist/open-documents.mjs';
import {StoredBoard} from '../dist/stored-board.mjs';
import {loadExample} from '../dist/examples.mjs';
import {instrumentFixture} from './instrument-fixture.mjs';
import {mainProcess} from './main-fixture.mjs';
import {editor} from './editor-fixture.mjs';
import {boardText} from './board-fixture.mjs';
import {sheet,placed,twoPins} from './kicad-fixture.mjs';

const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`),disk=createRequire(import.meta.url)('node:fs/promises');
/** Runs something while the files whose name matches wait to take their place. `reached` ends when one is waiting. */
async function withSlowFile(name,run){
 const real=disk.rename;let open,arrive;const reached=new Promise(r=>{arrive=r;}),gate=new Promise(r=>{open=r;});let first=true;
 disk.rename=async(from,to)=>{if(first&&name.test(to)){first=false;arrive();await gate;}return real(from,to);};
 try{return await run({reached,open});}finally{open();disk.rename=real;}
}

// ---- Files and settings ----
test('volver al circuito mientras Guardar como termina deja la ventana en el archivo nuevo (issue 156)',async()=>{
 const named=(id,name)=>({...JSON.parse(JSON.stringify(loadExample(id))),id:id+'-prueba',name}),main=await mainProcess(),e=editor({project:named('rc','Inicial')}),{ctx}=e;try{
 ctx.boards=new StoredBoard({storage:{getItem:()=>null,setItem(){},removeItem(){}}});
 const session=new DesktopSession({api:main.api,project:()=>ctx.project,document:()=>ctx.boards.attach(ctx.project),board:()=>ctx.boards.of(ctx.project.id),prepare:()=>true,load:p=>ctx.changeProject(p),notify(){},status(){},backup(){},confirmReplace:()=>true});
 ctx.desktopSession=session;ctx.documents=new OpenDocuments({boards:ctx.boards,session:()=>session,entries:()=>[...ctx.undoStack,...ctx.redoStack]});await main.settle();
 const A=path.join(main.profile,'A.circuitlab'),B=path.join(main.profile,'B.circuitlab'),read=f=>JSON.parse(fs.readFileSync(f,'utf8')).name,rename=name=>{ctx.snapshot();ctx.project.name=name;session.changed();};
 fs.writeFileSync(A,JSON.stringify(named('rc','A')));main.answers.push(A);await main.press('Abrir…');rename('A2');main.answers.push(B);
 await withSlowFile(/B\.circuitlab$/,async({reached,open})=>{const saving=session.save(true);await reached;ctx.changeProject(named('divider','Ejemplo'));await new Promise(r=>setTimeout(r,10));ctx.$('undo-btn').onclick();await new Promise(r=>setTimeout(r,10));open();await saving;});await main.settle();
 assert.equal(session.file.name,'B.circuitlab');rename('A3');await session.save();await main.settle();assert.deepEqual([read(A),read(B)],['A','A3']);
 }finally{main.close();}
});
test('de dos cambios rápidos de la aceleración queda el último (issue 175)',async()=>{
 const main=await mainProcess(),used=[],nodes={'dialog-content':{addEventListener:(_,fn)=>{nodes.change=fn;}},'hardware-acceleration':{id:'hardware-acceleration',checked:true},'hardware-pending':{}},box=nodes['hardware-acceleration'],press=on=>{box.checked=on;return nodes.change({target:box});};
 try{
  new AppSettings({document:{getElementById:id=>nodes[id]},modal(){},notify:assert.fail,desktop:true,apply:on=>used.push(on),ask:v=>main.api.hardwareAcceleration(v)});
  await withSlowFile(/preferences\.json$/,async({reached,open})=>{const first=press(false);await reached;const second=press(true);await new Promise(r=>setTimeout(r,20));assert.equal(box.checked,true);open();await Promise.all([first,second]);});
  assert.equal(box.checked,true);assert.deepEqual(used,[true]);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(main.profile,'preferences.json'),'utf8')),{hardwareAcceleration:true});
 }finally{main.close();}
});

// ---- SPICE ----
const spice=text=>{
 const {project,notes}=importNetlist('T\n'+text+'\n.end'),p=validateProject(project),r=simulate(p,{mode:'transient',duration:1e-3,steps:1000,timestep:'adaptive',initialConditions:p.simulation.initialConditions}),at=(ref,s)=>s.readings[p.components.find(c=>c.ref===ref).id].voltage;
 return {p,notes,first:ref=>at(ref,r.series[0]),last:ref=>at(ref,r.series.at(-1))};
};
test('.ic en un capacitor flotante conserva la tensión de cada nodo (issue 172)',()=>{
 const text='C1 A B 1u\nR1 A 0 1k\nR2 B 0 1k\n.ic V(A)=2 V(B)=1\n.tran 1u 1m',q=spice(text);near(q.first('R1'),2);near(q.first('R2'),1);near(q.last('R1'),.30327,1e-3);near(q.last('R2'),-.30327,1e-3);assert.deepEqual(q.notes,[]);
 // What hangs from one of them starts from there. ngspice 42: 1 V and, after 1 ms, 0.36788 V.
 const hung=spice('C1 A B 1u\nR1 A 0 1k\nR2 B X 1k\nC3 X 0 1u\n.ic V(A)=2 V(B)=1\n.tran 1u 1m');near(hung.first('C3'),1);near(hung.last('C3'),.36788,1e-3);
 const written=netlist(q.p);assert.match(written,/\.ic V\(A\)=2 V\(B\)=1/);near(spice(written.split('\n').filter(l=>!/^(\*|\.end)/.test(l)).join('\n')).first('R2'),1);
});
test('.ic acepta espacios dentro de la expresión, y avisa lo que no entiende (issue 171)',()=>{
 for(const value of ['{vv / 2}','{vv/2}','{2 / 2}',"'vv / 2'"])for(const uic of ['',' uic']){const q=spice(`.param vv=2\nC1 A 0 1u\nR1 A 0 1k\n.ic V(A)=${value}\n.tran 1u 1m${uic}`);near(q.last('R1'),.36788,1e-3);assert.deepEqual(q.notes,[]);}
 assert.match(spice('C1 A 0 1u\nR1 A 0 1k\n.ic V(A)={falta}\n.tran 1u 1m').notes.join(),/V\(A\).*falta/);
});
test('.ic dentro de un subcircuito vale para su red, en cada copia (issue 170)',()=>{
 for(const uic of ['',' uic']){
  const q=spice('X1 A 0 cell\nX2 B 0 cell v=3\nR1 A 0 1k\nR3 B 0 1k\nC2 p 0 1u\nR2 p 0 1k\n.subckt cell p n v=1\nC1 p n 1u\n.ic V(p)={v}\n.ends\n.tran 1u 1m'+uic);
  near(q.last('R1'),.36788,1e-3);near(q.last('R3'),1.10364,2e-3);near(q.last('R2'),0);assert.deepEqual(q.notes,[]);
 }
});

// ---- KiCad ----
const kicad=text=>{const {warnings,summary,...p}=importSchematic([{name:'a.kicad_sch',text}],'demo');void summary;return {p:validateProject(JSON.parse(JSON.stringify(p))),warnings};};
test('un espacio antes de la unidad no cambia el valor de una fuente de KiCad (issue 165)',()=>{
 for(const [said,volts]of [['5 V',5],['5V',5],['12.5 V',12.5],['0.25 V',.25],['1.0e-3 V',1e-3],['500 mV',.5],['3,3 V',3.3]]){const q=kicad(sheet(placed('Simulation_SPICE:V','V1',100,100,{value:said,fields:{'Sim.Device':'V','Sim.Type':'DC','Sim.Params':`dc=\\"${said}\\"`}}),twoPins('Simulation_SPICE:V','V')));near(q.p.components.find(c=>c.ref==='V1').value,volts,1e-12);assert.deepEqual(q.warnings,[],said);}
 assert.equal(spiceNumber('10 kHz',false,true),1e4);for(const text of ['5 piezas','5 / 2','V 5'])assert.equal(spiceNumber(text,false,true),null,text);
});
test('el valor de la tabla de KiCad 6 también puede nombrar otro campo (issue 164)',()=>{
 for(const value of ['${VAL}','4k7']){const q=kicad((sheet(placed('Device:R','R1',100,100,{value:'${VAL}',fields:{VAL:'4k7'},uuid:'part',instances:false})+`(symbol_instances (path "/part" (reference "R1") (unit 1) (value "${value}") (footprint "")))`)).replace('20250114','20211123'));assert.equal(q.p.components.find(c=>c.ref==='R1').value,4700);assert.deepEqual(q.warnings,[]);}
});
test('un cuello en cobre más fino conserva su límite de corriente (issue 163)',()=>{
 const cable=neck=>{
  const {project:p}=buildProject({name:'b',parts:[{type:'dc',ref:'V1',value:5,pins:['A','GND']},{type:'resistor',ref:'R1',value:1000,pins:['A','N']},{type:'resistor',ref:'R2',value:1000,pins:['N','GND']}]});for(const c of p.components)if(/^R/.test(c.ref))c.padList=['1','2'];
  const pad=(n,dy,net)=>[n,0,dy,1.5,1.5,net,'thru_hole circle'];let text=boardText({layers:['F.Cu','In1.Cu','In2.Cu','B.Cu'],parts:[['R1',5,10,0,[pad('1',20,'A'),pad('2',0,'N')]],['R2',45,10,0,[pad('1',0,'N'),pad('2',20,'G')]]],tracks:[[5,10,45,10,.2,'F.Cu','N'],[5,10,24,10,1.5,'In1.Cu','N'],[24,10,26,10,neck,'In1.Cu','N'],[26,10,45,10,1.5,'In1.Cu','N']]});
  for(const [layer,thickness]of [['F.Cu',.105],['B.Cu',.105],['In1.Cu',.012],['In2.Cu',.012]])text=text.replace(`(layer "${layer}" (type "copper") (thickness 0.035))`,`(layer "${layer}" (type "copper") (thickness ${thickness}))`);
  return validateProject(wiresFromBoard(p,readCopper(text)).project).wires.find(w=>w.cable).cable;
 };
 const wide=cable(.09),thin=cable(.075);assert.equal(thin.narrow,.01);// The inner way takes 30.5 % of the current: the wire reaches its limit when the neck reaches its own.
 near(thin.limit*.3053/trackLimit(.075*.012),1,.005);assert.ok(wide.narrow>.01);
});

// ---- Boards with a program ----
const esp=source=>{const {machine}=compileForEsp(source,'esp32'),s=machine.start({watch:machine.units.ports.map(()=>0)}),{units}=machine,send=units.send;let text='';units.send=function(s,n,b){if(n===0)text+=String.fromCharCode(...b);send.call(this,s,n,b);};while(s.cycle<160e6&&!s.error&&s.tasks.some(t=>t&&t.state!=='idle'))machine.run(s,s.cycle+1.6e6);assert.equal(s.error,null);return text.trim();};
test('mandar el texto pendiente no suelta un pin retenido (issue 166)',()=>{
 assert.equal(esp('#include <stdio.h>\n#include <driver/gpio.h>\nvoid app_main(void){gpio_set_direction(18,GPIO_MODE_INPUT_OUTPUT);gpio_set_level(18,1);int a=gpio_get_level(18);int e=gpio_hold_en(18);printf("test");fflush(stdout);gpio_set_level(18,0);int b=gpio_get_level(18);gpio_hold_dis(18);printf("%d %d %d %d\\n",a,e,b,gpio_get_level(18));}'),'test1 0 1 0');
});
test('un temporizador LEDC desconfigurado no se reanuda hasta configurarlo (issue 167)',()=>{
 assert.match(esp('#include <stdio.h>\n#include <driver/ledc.h>\nvoid app_main(void){ledc_timer_config_t t={.speed_mode=LEDC_LOW_SPEED_MODE,.timer_num=LEDC_TIMER_0,.duty_resolution=LEDC_TIMER_10_BIT,.freq_hz=1000};int a=ledc_timer_config(&t);int b=ledc_timer_pause(t.speed_mode,t.timer_num);t.deconfigure=true;int c=ledc_timer_config(&t);int r=ledc_timer_resume(t.speed_mode,t.timer_num);int f=ledc_get_freq(t.speed_mode,t.timer_num);t.deconfigure=false;int d=ledc_timer_config(&t);printf("%d %d %d %x %d %d %u\\n",a,b,c,r,f,d,(unsigned)ledc_get_freq(t.speed_mode,t.timer_num));}'),/0 0 0 103 0 0 1000$/);
});
test('NVS separa los espacios cuyos nombres y claves tienen barras (issue 168)',()=>{
 assert.equal(esp('#include <stdio.h>\n#include <nvs.h>\n#include <nvs_flash.h>\nvoid app_main(void){nvs_flash_init();nvs_handle_t a,b;nvs_open("cfg",NVS_READWRITE,&a);nvs_open("cfg/x",NVS_READWRITE,&b);nvs_set_i32(a,"x/v",1);nvs_set_i32(b,"v",2);int32_t va=0,vb=0;nvs_get_i32(a,"x/v",&va);nvs_get_i32(b,"v",&vb);int e=nvs_erase_all(a);int32_t left=0;int r=nvs_get_i32(b,"v",&left);int q=nvs_get_i32(a,"x/v",&va);printf("%d %d %x %x %d %x\\n",(int)va,(int)vb,e,r,(int)left,q);}'),'1 2 0 0 2 1102');
});
test('un temporizador apagado en PRR conserva su cuenta (issue 169)',()=>{
 const run=(board,language,firmware)=>{const {project}=buildProject({name:'u',parts:[{type:'dc',ref:'V1',value:5,pins:['5V','GND']},{type:board,ref:'U1',pins:{'5V':'5V',GND:'GND'}}]}),u=project.components.find(c=>c.ref==='U1');Object.assign(u,{language,firmware});const r=simulate(validateProject(project),{mode:'transient',duration:.03,steps:300,timestep:'adaptive',semiconductors:'physical'});return /"([^"]*?\\r\\n[^"]*)"/.exec(JSON.stringify(r.series.at(-1).readings[u.id]))[1].split('\\r\\n').filter(Boolean).map(Number);};
 const sketch=n=>`#include <avr/power.h>\nvoid setup(){Serial.begin(115200);TCCR${n}A=0;TCCR${n}B=2;unsigned int a=TCNT${n};power_timer${n}_disable();delay(5);power_timer${n}_enable();unsigned int b=TCNT${n};delay(1);unsigned int c=TCNT${n};Serial.println(b-a);Serial.println(c-b);}\nvoid loop(){}`;
 for(const [board,n]of [['arduino',1],['arduinomega',3]]){const [stopped,running]=run(board,'arduino',sketch(n));assert.ok(stopped<20,`${board}: ${stopped}`);assert.ok(running>1900&&running<2200,`${board}: ${running}`);}
});

// ---- Oscilloscope ----
const R={type:'resistor',ref:'R1',value:1000,pins:['A','GND']},pulse={type:'pulse',ref:'V1',value:5,frequency:1000,pins:['A','GND']},ramp={type:'pwl',ref:'V1',points:'0 0, 20m 5',repeat:0,pins:['A','GND']},over=(volts,swing)=>[{type:'dc',ref:'V2',value:volts,pins:['X','GND']},{type:'ac',ref:'V1',value:swing,frequency:1000,pins:['A','X']},R];
function scope(parts,run,{a='V1',b='R1',op=false,values={},window=null,...context}={}){
 const {project:p}=buildProject({name:'x',parts}),r=simulate(p,{mode:'transient',duration:.02,steps:1000,...(op?{initialConditions:'op'}:{})}),id=ref=>p.components.find(c=>c.ref===ref).id,trace=window?appendTrace(null,r,.02):null,d=instrumentFixture(p,trace?viewTrace(trace,window):r,{a:id(a),b:id(b)});
 try{Object.assign(d.context,{chips:true,...(trace?{record:trace}:{}),...context});for(const [k,v]of Object.entries(values))d.get(k).value=v;d.draw();return run(d,d.iv);}finally{d.finish();}
}
const cells=d=>[...d.get('scope-measures').innerHTML.matchAll(/<t[hd][^>]*>([^<]*)</g)].map(m=>m[1]);
test('la operación y el CSV usan lo que deja pasar cada canal (issue 157)',()=>scope([{type:'dc',ref:'V1',value:5,pins:['A','GND']},R],(d,iv)=>{
 const last=()=>iv.traces.map(t=>t.values.at(-1));last().forEach((v,i)=>near(v,[5,5,0][i]));iv.setCoupling(iv.traces[0],'ac');d.draw();last().forEach((v,i)=>near(v,[0,5,-5][i]));
 const seen=iv.seen(d.context);assert.equal(seen[0].coupling,'ac');seen.forEach((t,i)=>near(t.values.at(-1),[0,5,-5][i]));
 d.get('scope-math').value='expression';d.get('scope-expression').value='A*2+B';d.draw();near(last()[2],5);iv.setCoupling(iv.traces[2],'ac');d.draw();near(last()[2],0);
 iv.setCoupling(iv.traces[0],'dc');iv.setCoupling(iv.traces[2],'dc');d.draw();near(last()[2],15);
},{values:{'scope-math':'subtract'}}));
test('antes del primer disparo no hay medidas (issue 158)',()=>scope([pulse,R],d=>{
 assert.match(d.get('scope').innerHTML,/Esperando el disparo/);assert.equal(d.get('scope-measures').hidden,false);assert.doesNotMatch(d.get('scope-measures').innerHTML,/\d (?:m?V|Hz|%)/);
 d.get('trigger-level').value='2.5';d.draw();assert.ok(cells(d).includes('1000 Hz'));
},{liveMode:true,values:{'trigger-mode':'rising','trigger-level':'9','trigger-run':'normal'}}));
test('acercar la captura no cambia lo que dicen los cursores (issue 159)',()=>scope([ramp,R],(d,iv)=>{
 const row=()=>iv.marks.channels[0];near(row().a,1.25,1e-3);near(row().b,3.75,1e-3);iv.timebase('0.0002');d.draw();near(iv.marks.t1,.005,1e-9);near(row().a,1.25,1e-3);near(row().b,3.75,1e-3);near(row().delta,2.5,1e-3);
 iv.setCoupling(iv.traces[0],'ac');d.draw();near(row().a,1.25-iv.traces[0].level,1e-3);
},{values:{'cursor-mode':'time'}}));
test('volver a la escala automática con disparo deja los cursores en su instante (issue 160)',()=>scope([pulse,R],(d,iv)=>{
 const before=[iv.marks.t1,iv.marks.t2];iv.timebase('0.0002');d.draw();iv.timebase('auto');d.draw();near(iv.marks.t1,before[0],1e-9);near(iv.marks.t2,before[1],1e-9);near(iv.marks.inverse,200,1e-6);
},{values:{'cursor-mode':'time','trigger-mode':'rising','trigger-level':'2.5','trigger-position':'10'}}));
test('la referencia guarda el tramo del historial que se está mirando (issue 161)',()=>scope([ramp,R],(d,iv)=>{
 iv.look(.002,.004);d.draw();assert.equal(iv.keepReference(),true);const {times,values}=iv.reference,at=times.findIndex(t=>t+iv.base.time>=.004-1e-9);near(times[at]+iv.base.time,.004,3e-5);near(values[at],1,.01);
 d.draw();assert.match(d.get('scope').innerHTML,/class="scope-reference" d="M[^"]*[LC]/);
},{window:.004}));
test('centrar el disparo usa solo muestras medidas, y con acople también (issue 162)',()=>scope(over(5,.5),(d,iv)=>{
 assert.equal(iv.base.armed,true);iv.centerLevel();near(iv.level(),5,.02);d.draw();assert.equal(iv.base.armed,true);iv.setCoupling(iv.traces[0],'ac');d.draw();iv.centerLevel();near(iv.level(),0,.02);d.draw();assert.equal(iv.base.armed,true);
},{a:'R1',values:{'trigger-mode':'rising','trigger-level':'5'}}));
test('Única mira el sentido del flanco antes de esperar (issue 173)',()=>{
 for(const [mode,level,used]of [['falling','5',2.5],['falling','2.5',2.5],['falling','0',0],['rising','0',2.5],['rising','5',5]])scope([pulse,R],(d,iv)=>{iv.arm();near(iv.level(),used);d.draw();assert.equal(iv.single,null,`${mode} a ${level} V`);},{op:true,liveMode:true,values:{'trigger-mode':mode,'trigger-level':level}});
});
test('el nivel centrado queda dentro de un rizado de milivoltios (issue 174)',()=>scope(over(5.002,.001),(d,iv)=>{
 iv.arm();near(iv.level(),5.002,1e-4);d.draw();assert.equal(iv.single,null);
},{a:'R1',op:true,liveMode:true,values:{'trigger-mode':'rising','trigger-level':'0'}}));
