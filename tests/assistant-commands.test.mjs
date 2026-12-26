// What a command answers is what it did: long programs, lists that are missing, empty sheets, second instances, real cables,
// descriptions that are built again, names of nets, sheets and values that depend on each other (issues 4, 5, 6, 16, 20 to 24).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {editor,desktop,assistant,folder} from './assistant-fixture.mjs';
import {mainProcess} from './main-fixture.mjs';
import {examples,loadExample} from '../dist/examples.mjs';
import {validateProject} from '../dist/project.mjs';
import {topology} from '../dist/engine.mjs';
import {idealWires} from '../dist/cables.mjs';
import {ratingsOf} from '../dist/ratings.mjs';
import {describeParts,buildProject,disconnectPins,editable} from '../dist/circuit-builder.mjs';

const R=(...pins)=>({type:'resistor',pins}),built=async(parts,more)=>{const x=editor(null,more);await x.run('project.build',{parts});return x;},nets=async x=>Object.fromEntries((await x.run('schematic.netlist')).nets.map(n=>[n.name,n.pins]));
const drawing=['note','netlabel','ground'],partsOf=p=>p.components.filter(c=>!drawing.includes(c.type));

test('un programa largo llega como JSON entero, y se puede leer de a partes (issue 4)',async()=>{
 const d=await desktop({id:'component-arduino'}),a=assistant(d.profileRoot),answer=async args=>JSON.parse((await a.call('circuitlab_run',{command:'firmware.get',args})).result.content[0].text);
 try{
  const lines=Array.from({length:900},(_,i)=>`// línea ${i+1} con "comillas" y texto para que ocupe`),source=['void setup(){}','void loop(){}',...lines].join('\n');await d.run('firmware.set',{ref:'U1',source});
  const cut=await answer({ref:'U1'});assert.equal(cut.ref,'U1');assert.ok(source.startsWith(cut.source)&&cut.source.length>15000);assert.match(cut.truncated.source,new RegExp(`de ${source.length} caracteres`));assert.match(cut.truncated.note,/from y lines/);
  let whole=[],from=1;while(from<=902){const part=await answer({ref:'U1',from,lines:300});assert.equal(part.truncated,undefined);assert.equal(part.total,902);whole.push(part.source);from=part.to+1;}assert.equal(whole.join('\n'),source);
  // One line that is longer than an answer may be.
  await d.run('firmware.set',{ref:'U1',source:'void setup(){}\nvoid loop(){}\n//'+'a'.repeat(41000)});const long=await answer({ref:'U1'});assert.ok(long.source.length>25000);assert.ok(JSON.stringify(long).length<=30000);
 }finally{await a.close();await d.close();}
});
test('un lote sin su lista de comandos es un error (issue 5)',async()=>{
 const d=await desktop();try{
  for(const [body,said]of [[{comands:[{command:'help'}]},/Falta commands.*Trae: comands/],[{commands:{command:'help'}},/no es una lista/],[{},/Falta commands/],[[],/Falta commands/],[{commands:[],continueOnError:'no'},/continueOnError/]]){const r=await d.ask('/batch',{body});assert.deepEqual([r.status,r.ok],[400,false],JSON.stringify(body));assert.match(r.error,said);}
  assert.deepEqual([(await d.ask('/run',{body:{args:{}}})).status,(await d.ask('/batch',{body:{commands:[{command:'app.info'}]}})).ok],[400,true]);
 }finally{await d.close();}
});
test('la primera parte de un esquema vacío se dibuja (issue 6)',async()=>{
 const x=editor('rc');await x.run('project.new',{name:'Nuevo'});const {id}=x.state.project;assert.deepEqual((await x.run('schematic.add',{parts:[R('A','GND')]})).added,['R1']);assert.deepEqual([x.state.project.id,x.state.project.name],[id,'Nuevo']);assert.deepEqual(await nets(x),{A:['R1.1'],GND:['R1.2']});
 await x.run('schematic.add',{parts:[{type:'dc',value:5,pins:['A','GND']}]});assert.equal((await x.run('simulation.run',{mode:'dc',signals:['A']})).signals[0].value,5);assert.equal((await x.run('edit.undo')).undone,1);
 // With only a note in it, too.
 const y=editor('rc');await y.run('project.new',{});await y.run('schematic.add',{parts:[{type:'note',text:'hola'}]});assert.deepEqual((await y.run('schematic.add',{parts:[R('A','GND')]})).added,['R1']);assert.ok(y.state.project.components.some(c=>c.text==='hola'));
});

/** The profile of a window that is open, with a circuit in it, and what a second instance leaves there. */
test('otra instancia puede pedir el canal en un puerto, y dejar un guion (issue 16)',async()=>{
 const main=await mainProcess();await main.api.signalReady();const until=async(done,said,most=30000)=>{let why='';for(const end=Date.now()+most;Date.now()<end;){/* A file may be read while it is being written. */try{const v=await done();if(v)return v;}catch(error){why=error.message;}await new Promise(r=>setTimeout(r,10));}throw Error('No pasó: '+said+' '+why);},free=async()=>{const net=await import('node:net');return new Promise(r=>{const s=net.createServer().listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>r(port));});});};
 // Another program may take a free port before the window does: then another one is asked for.
 const onPort=async(done,said)=>{for(let n=1;;n++){const port=await free();await main.second('--automation-port='+port);try{return [port,await until(()=>done(port),said,n<5?4000:30000)];}catch(error){if(n===5)throw error;}}};
 try{
  const [port,info]=await onPort(()=>main.channel()?.url&&main.channel(),'el canal');assert.equal(info.url,`http://127.0.0.1:${port}`);
  const health=url=>fetch(url+'/health',{headers:{authorization:'Bearer '+info.token}}).then(r=>r.json(),()=>null);assert.equal((await health(info.url)).ok,true);
  // The same window, on the port that another one asks for.
  const [,other]=await onPort(port=>health(`http://127.0.0.1:${port}`),'el otro puerto');assert.equal(other.ok,true);assert.equal((await health(info.url)).ok,true);
  const work=folder(),plan=path.join(work,'plan.json'),ticket=path.join(main.profile,'guion-4321.json');fs.writeFileSync(plan,JSON.stringify([{command:'no.existe'}]));
  await main.second(['--automation-script=plan.json'],{folder:work,ticket});const state=await until(()=>{const s=JSON.parse(fs.readFileSync(ticket,'utf8'));return s.done&&s;},'el guion');
  assert.equal(state.ok,false);assert.equal(state.pid,process.pid);assert.equal(state.target,path.join(work,'plan.resultado.json'));assert.equal(JSON.parse(fs.readFileSync(state.target,'utf8')).results.length,1);assert.equal(main.quits(),0,'la ventana sigue abierta');
  // A plan that cannot be read says so instead of leaving whoever gave it waiting.
  await main.second(['--automation-script=falta.json'],{folder:work,ticket});assert.match((await until(()=>{const s=JSON.parse(fs.readFileSync(ticket,'utf8'));return s.done&&s.error&&s;},'el error')).error,/ENOENT|falta\.json/);
  await main.api.allowAssistant(false);await main.second(['--automation-script=plan.json'],{folder:work,ticket});assert.match((await until(()=>{const s=JSON.parse(fs.readFileSync(ticket,'utf8'));return /permiten/.test(s.error||'')&&s;},'el rechazo')).error,/no se permiten asistentes/);
 }finally{main.close();}
});

test('soltar un terminal de un cable real lo suelta de verdad (issue 20)',async()=>{
 const x=await built([{type:'dc',value:5,pins:['A','GND']},R('A','GND'),R('A','GND')]);await x.run('schematic.cable',{length:1,section:.5});const run=async()=>(await x.run('simulation.run',{mode:'dc',signals:['I(R1)','I(R2)']})).signals.map(s=>s.value);
 assert.ok((await run())[0]>.0049);assert.deepEqual((await x.run('schematic.disconnect',{pins:['R1.1']})).released,['R1.1']);const [one,two]=await run();assert.equal(one,0);assert.ok(two>.0049);assert.ok(x.state.project.wires.every(w=>w.cable),'los cables siguen siendo reales');
 const all=await nets(x);assert.ok(Object.values(all).some(p=>p.length===2&&p.includes('V1.+')&&p.includes('R2.1')));assert.ok(Object.values(all).some(p=>p.length===1&&p[0]==='R1.1'));
});
test('soltar cualquier terminal deja el resto como estaba, o lo dice (issue 20)',()=>{
 const rest=(p,key)=>{const t=topology(idealWires(p)),g=new Map();for(const c of partsOf(p))t.cp[c.id].forEach((n,i)=>{const k=c.id+':'+i;if(k!==key)g.set(n,[...(g.get(n)||[]),k]);});return [...g.values()].filter(l=>l.length>1).map(l=>l.sort().join(' ')).sort().join('|');};let done=0,refused=0;
 for(let e=0;e<examples.length;e+=23){const base=validateProject(loadExample(examples[e].id));if(base.components.length>30)continue;const p=validateProject({...base,wires:base.wires.map(w=>({...w,cable:{length:1,section:.5,kind:0,fast:0}}))});
  for(const c of partsOf(p))for(let i=0;i<topology(idealWires(p)).cp[c.id].length;i++){let r;try{r=disconnectPins(p,[`${c.ref}.#${i+1}`]).project;}catch{refused++;continue;}const t=topology(idealWires(r)),node=t.cp[c.id][i];assert.ok(!r.components.some(o=>(t.cp[o.id]||[]).some((n,j)=>n===node&&!(o.id===c.id&&j===i))),`${examples[e].id} ${c.ref}.${i+1} sigue unido`);assert.equal(rest(r,c.id+':'+i),rest(p,c.id+':'+i),`${examples[e].id} ${c.ref}.${i+1}`);done++;}}
 assert.ok(done>200&&refused<done*.03,`${done} sueltos y ${refused} rechazados`);
});

/** What makes two circuits the same: the values of each part and which terminals are joined. */
function sameCircuit(p,r,id){
 const a=topology(idealWires(p)),b=topology(r),there=new Map(),back=new Map();
 for(const c of partsOf(p)){const o=r.components.find(o=>o.ref===c.ref);assert.ok(o,`${id}: falta ${c.ref}`);
  for(const key of [...editable(c),'part','firmware','libraries','serialInput'])if(c[key]!==undefined)assert.deepEqual(o[key],c[key],`${id}: ${c.ref} ${key}`);assert.deepEqual(ratingsOf(o),ratingsOf(c),`${id}: ${c.ref} ratings`);
  a.cp[c.id].forEach((n,i)=>{const m=b.cp[o.id][i];assert.ok((there.get(n)??m)===m&&(back.get(m)??n)===n,`${id}: ${c.ref}.${i+1} va a otra red`);there.set(n,m);back.set(m,n);});}
}
test('una descripción se vuelve a armar igual (issue 21)',async()=>{
 for(let e=0;e<examples.length;e+=5){const p=validateProject(loadExample(examples[e].id));sameCircuit(p,buildProject({parts:JSON.parse(JSON.stringify(describeParts(p,undefined,{programs:true})))}).project,examples[e].id);}
 const x=await built([{type:'npn',part:'2N3904',pins:['A','B','GND'],earlyVoltage:37,ratings:{maxPower:5}},{type:'diode',pins:['A','C'],ideality:1.3,saturationCurrent:2e-12,ref:'D1'},{type:'ac',value:311.12698372208,pins:['C','GND'],dcValue:2,delay:.001}]),{parts}=await x.run('project.describe');
 assert.deepEqual([parts[0].earlyVoltage,parts[0].ratings,parts[1].ideality,parts[2].value],[37,{maxPower:5},1.3,311.12698372208]);const before=x.state.project;await x.run('project.build',{parts});sameCircuit(before,x.state.project,'propio');
 // What is written on a part from another program is not a commercial model.
 const label=editor('rc');label.state.project.components.find(c=>c.type==='resistor').part='0R22 5W';const said=(await label.run('project.describe')).parts;assert.ok(said.some(p=>p.marked==='0R22 5W'&&!p.part));await label.run('project.build',{parts:said});assert.ok(label.state.project.components.some(c=>c.part==='0R22 5W'));
});
test('el programa de una placa va en la descripción, o se dice que falta (issue 21)',async()=>{
 const x=editor('component-arduino'),short=await x.run('project.describe');assert.equal(short.note,undefined);assert.ok(short.parts.every(p=>!('program'in p)));await x.run('project.build',{parts:short.parts});
 const source='void setup(){}\nvoid loop(){}\n'+'// nada\n'.repeat(400);await x.run('firmware.set',{ref:'U1',source});const long=await x.run('project.describe');assert.match(long.note,/No va el programa de U1 \(\d+ líneas\)/);assert.ok(!long.parts.find(p=>p.ref==='U1').firmware);const full=await x.run('project.describe',{programs:true});assert.equal(full.parts.find(p=>p.ref==='U1').firmware,source);assert.equal(full.note,undefined);
});
test('dos terminales con el mismo nombre en redes distintas se distinguen (issue 21)',async()=>{
 const pins=Array(31).fill(null);pins[1]='GND';pins[30]='SENSE';const x=await built([{type:'esp32',pins}]),all=await nets(x);assert.deepEqual([all.GND,all.SENSE],[['U1.#2'],['U1.#31']]);const {parts}=await x.run('project.describe');assert.deepEqual(parts[0].pins,{'#2':'GND','#31':'SENSE'});await x.run('project.build',{parts});assert.deepEqual((await nets(x)).SENSE,['U1.#31']);
 pins[30]='GND';const same=await built([{type:'esp32',pins:{GND:'GND',IO4:'X'}}]);assert.deepEqual((await same.run('project.describe')).parts[0].pins,{GND:'GND',IO4:'X'});assert.match(await same.refuse('schematic.connect',{pins:['U1.#99'],net:'X'}),/no tiene el terminal #99/);
});

test('una red contesta por todos los nombres que tiene (issue 22)',async()=>{
 const x=await built([{type:'dc',value:5,pins:['A','GND']},R('A','GND'),R('B','GND')]),joined=await x.run('schematic.connect',{pins:['R1.1','R2.1'],net:'X'});assert.equal(joined.net,'X');assert.deepEqual([...joined.alsoCalled].sort(),['A','B']);
 const {signals}=await x.run('schematic.signals');for(const name of ['V(A)','V(B)','V(X)'])assert.ok(signals.includes(name));assert.deepEqual((await x.run('simulation.run',{mode:'dc',signals:['V(A)','V(B)','V(X)']})).signals.map(s=>s.value),[5,5,5]);const [first]=(await x.run('schematic.netlist')).nets.filter(n=>n.pins.includes('R1.1'));assert.deepEqual([first.name,...first.alsoCalled].sort(),['A','B','X']);
 // A new part that comes to any of the names comes to the same net.
 await x.run('schematic.add',{parts:[{...R('X','GND'),ref:'R9'},{...R('B','GND'),ref:'R8'}]});const all=Object.values(await nets(x));assert.ok(all.some(p=>['V1.+','R1.1','R2.1','R9.1','R8.1'].every(k=>p.includes(k))));
});
test('sin tierra, la referencia del cálculo no cambia el nombre de una red (issue 22)',async()=>{
 const x=await built([R('A','B')]);assert.deepEqual((await x.run('project.describe')).parts[0].pins,['A','B']);assert.deepEqual(await nets(x),{A:['R1.1'],B:['R1.2']});assert.deepEqual((await x.run('schematic.signals')).signals,['V(A)','V(B)']);const y=await built([R('A',null)]);assert.deepEqual((await y.run('project.describe')).parts[0].pins,{1:'A'});
});

test('un terminal que se pide libre queda libre, o no se dibuja (issue 23)',async()=>{
 const x=editor(null);assert.match(await x.refuse('project.build',{parts:[{...R('A','GND'),at:[100,100],rotation:0},{...R(null,'B'),at:[200,100],rotation:0}]}),/R2\.1, que no va a ninguna red, toca GND/);assert.equal(x.state.project,null);
 await x.run('project.build',{parts:[{...R('A','GND'),at:[100,100],rotation:0},{...R(null,'B'),at:[400,100],rotation:0}]});assert.ok((await x.run('schematic.netlist')).nets.some(n=>n.pins.length===1&&n.pins[0]==='R2.1'));
});
test('una parte se agrega en la hoja que se pide (issue 23)',async()=>{
 const x=await built([{...R('A','GND'),sheet:'uno'},{...R('B','GND'),sheet:'dos'}]),on=async sheet=>(await x.run('project.describe',{sheet})).parts.map(p=>p.ref);
 assert.deepEqual((await x.run('schematic.add',{parts:[{...R('A','GND'),sheet:'dos'}]})).added,['R3']);assert.deepEqual([await on('uno'),await on('dos')],[['R1'],['R2','R3']]);const all=await nets(x);assert.deepEqual([all.A.sort(),all.B],[['R1.1','R3.1'],['R2.1']]);
 await x.run('schematic.add',{parts:[{...R('B','C'),sheet:'dos'},{...R('C','GND'),sheet:'2'},{...R('C','A'),sheet:'uno'}]});assert.deepEqual([(await on('uno')).length,(await on('dos')).length],[2,4]);const {C}=await nets(x);assert.equal(C.length,3);
 assert.match(await x.refuse('schematic.add',{parts:[{...R('A','GND'),sheet:'tres'}]}),/No existe la hoja tres\. Hay: uno, dos/);assert.match(await (await built([R('A','GND')])).refuse('schematic.add',{parts:[{...R('A','GND'),sheet:'dos'}]}),/una sola hoja/);
});

test('dos valores que dependen uno del otro se miran juntos (issue 24)',async()=>{
 for(const [type,a,b]of [['relay',['dropout',.95],['pickup',1]],['servo',['minimumPulse',.0021],['maximumPulse',.0024]]])for(const order of [[a,b],[b,a]]){const x=await built([{type,pins:{},...Object.fromEntries(order)}]),c=partsOf(x.state.project)[0];assert.deepEqual([c[a[0]],c[b[0]]],[a[1],b[1]]);}
 assert.match(await editor(null).refuse('project.build',{parts:[{type:'relay',pins:{},dropout:.95}]}),/dropout/);
});
test('lo que no es del tipo que se pide no cambia nada (issue 24)',async()=>{
 const x=editor('divider'),before=JSON.stringify(x.state.project);
 for(const pins of [true,42,'A',null])assert.match(await x.refuse('project.build',{parts:[{type:'resistor',pins}]}),/pins debe ser una lista|falta pins/);assert.match(await x.refuse('project.build',{parts:[R(true,{})]}),/cada red es un texto/);
 for(const [name,args]of [['schematic.move',{ref:'R1',mirror:'false'}],['schematic.cable',{length:1,section:.5,fast:'no'}],['schematic.cable',{ideal:0}],['project.describe',{programs:'sí'}],['view.show',{all:1}]])assert.match(await x.refuse(name,args),/true o false/,name);assert.equal(JSON.stringify(x.state.project),before);
 const value=()=>partsOf(x.state.project).find(c=>c.ref==='R1').value;await x.run('schematic.set',{ref:'R1',values:{value:2222}});await x.run('schematic.set',{ref:'R1',values:{value:3333}});
 for(const steps of [1.1,'1.5'])assert.match(await x.refuse('edit.undo',{steps}),/steps debe ser un número entero/);assert.equal(value(),3333);assert.equal((await x.run('edit.undo',{steps:1})).undone,1);assert.equal(value(),2222);assert.match(await x.refuse('edit.redo',{steps:1.9}),/entero/);assert.equal(value(),2222);
});
test('con cables medidos también se agregan partes y se conectan terminales',async()=>{
 const x=await built([{type:'dc',value:5,pins:['A','GND']},R('A','B'),R('B','GND')]);await x.run('schematic.cable',{length:1,section:.5});
 const nets=async()=>Object.fromEntries((await x.run('schematic.netlist',{})).nets.map(n=>[n.name??n.net,n.pins??n.terminals]));
 await x.run('schematic.add',{parts:[{type:'resistor',ref:'R9',value:100,pins:['R1.2','GND']}]});await x.run('schematic.connect',{pins:['R9.1','V1.1']});const said=JSON.stringify(await nets());assert.match(said,/R9/);
 // The wires that were there keep their measures, and what was joined goes on being so.
 assert.ok(x.state.project.wires.filter(w=>w.cable).length>=3);const {topology}=await import('../dist/engine.mjs'),cp=topology(idealWires(x.state.project)).cp,id=ref=>x.state.project.components.find(c=>c.ref===ref).id;assert.equal(cp[id('R9')][0],cp[id('R1')][1]);assert.equal(cp[id('R9')][0],cp[id('V1')][0]);
});
