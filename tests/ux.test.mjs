import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {FieldEdits} from '../dist/field-edits.mjs';
import {fieldValue} from '../dist/variables-ui.mjs';
import {catalog,makeComponent,pins,parseValue,format} from '../dist/catalog.mjs';
import {simulate} from '../dist/engine.mjs';
import {loadExample} from '../dist/examples.mjs';
import {netView,netMembers,signalValues,signalChoice,choiceSignal,signalLabel,signalMembers} from '../dist/net-ui.mjs';
import {libraryItems} from '../dist/library-ui.mjs';
import {scopeTraces,scopeChannels,selectedTrace} from '../dist/scope.mjs';
import {validateProject} from '../dist/project.mjs';
import {captureSimulation,settingFields} from '../dist/settings.mjs';
import {validateSettingInput} from '../dist/setting-inputs.mjs';
const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
const terminal=(c,i)=>({kind:'terminal',componentId:c.id,terminal:i});
const reference={kind:'reference'};
const voltage=(positive,negative=reference)=>({kind:'voltage',positive,negative});

test('Biblioteca educativa incluye los 77 modelos, ambos microcontroladores y las tiras LED, con alias y acentos',()=>{
 const options={search:'',category:'',availability:'all',collection:'favorites',favorites:catalog.map(c=>c.type)};
 assert.equal(libraryItems(catalog,options).length,catalog.length);
 assert.equal(libraryItems(catalog,{...options,availability:'simulatable'}).length,catalog.length);
 assert.equal(libraryItems(catalog,{...options,availability:'schematic'}).length,0);
 assert.equal(libraryItems(catalog,{search:'CONDENSADOR'}).some(c=>c.type==='capacitor'),true);
 assert.equal(libraryItems(catalog,{search:'potenciómetro'})[0].type,'pot');
 assert.deepEqual(libraryItems(catalog,{search:'arduino'}).map(c=>c.type),['arduino','arduinomega','arduinomicro']);
 assert.equal(libraryItems(catalog,{search:'arduino',availability:'all'})[0].model,'dynamic');
});
test('Favoritos y recientes encuentran componentes fuera de la categoría activa',()=>{
 assert.deepEqual(libraryItems(catalog,{category:'Pasivos',collection:'favorites',favorites:['ac']}).map(c=>c.type),['ac']);
 assert.deepEqual(libraryItems(catalog,{collection:'recent',recent:['ac','led']}).map(c=>c.type),['ac','led']);
});
test('Coma decimal y unidades aceptadas conservan prefijos M, m y micro',()=>{
 near(parseValue('4,7 kΩ'),4700);near(parseValue('2,2µF'),2.2e-6);near(parseValue('1MΩ'),1e6);near(parseValue('1mA'),.001);near(parseValue('0,25 W'),.25);
 for(const input of ['4,7.2k','4.7,2k','1,000,000','NaN','1/4W'])assert.throws(()=>parseValue(input));
});
test('Cruces sin vértice son redes distintas; una rama explícita conecta y muestra unión',()=>{
 const project={components:[],wires:[{id:'h',points:[{x:-100,y:0},{x:100,y:0}]},{id:'v',points:[{x:0,y:-100},{x:0,y:100}]}]};
 let view=netView(project);assert.notEqual(view.wireNodes.get('h'),view.wireNodes.get('v'));assert.equal(view.junctions.length,0);
 project.wires[1].points.splice(1,0,{x:0,y:0});view=netView(project);assert.equal(view.wireNodes.get('h'),view.wireNodes.get('v'));assert.deepEqual(view.junctions,[{x:0,y:0}]);
});
test('Net cache cambia con geometría y conserva redes ante cambios de valores',()=>{
 const p=loadExample('rc'),first=netView(p);assert.strictEqual(netView(p),first);p.components[0].value=4;assert.strictEqual(netView(p),first);
 p.components[0].x+=10;assert.notStrictEqual(netView(p),first);
});
test('Pines libres y conectados usan la conectividad real incluso en el interior del cable',()=>{
 const r=makeComponent('resistor',100,0),p={components:[r],wires:[{id:'branch',points:[{x:50,y:-50},{x:50,y:50}]}]};
 const view=netView(p);assert.equal(view.terminals.get(r.id+':0').connected,true);assert.equal(view.terminals.get(r.id+':1').connected,false);
 assert.ok(netMembers(terminal(r,0),view).wires.includes('branch'));
});
test('Salida rectificada y caída de diodo tienen curvas e identidad diferentes',()=>{
 const p=loadExample('component-diode'),result=simulate(p,{mode:'transient',duration:.02,steps:400,faults:false}),d=p.components.find(c=>c.type==='diode'),r=p.components.find(c=>c.type==='resistor');
 const signal=voltage(terminal(r,0)),choice=signalChoice(signal);
 const {traces}=scopeTraces(result.series,[{id:d.id,quantity:'voltage'},{id:choice,quantity:'voltage'}],'none',{project:p,result});
 near(Math.max(...traces[0].values),.702149,1e-4);near(Math.max(...traces[1].values),4.297851,1e-4);
 assert.equal(traces[1].label,signalLabel(signal,p));assert.match(traces[0].label,/D1\.1, D1\.2/);assert.match(traces[1].label,/R1\.1, GND/);
});
test('Una señal diferencial destaca ambos polos, y no otra red flotante',()=>{
 const p=loadExample('rc'),r=p.components.find(c=>c.type==='resistor'),view=netView(p),members=signalMembers(voltage(terminal(r,0),terminal(r,1)),view);
 for(const i of [0,1])assert.ok(members.terminals.includes(r.id+':'+i));assert.ok(members.wires.length>=2);
});
test('Señales guardadas sobreviven JSON/importación con anclas estables',()=>{
 const p=loadExample('rc'),r=p.components.find(c=>c.type==='resistor'),signal=voltage(terminal(r,0),terminal(r,1));p.simulation={...p.simulation,signalA:signal};
 const copy=validateProject(JSON.parse(JSON.stringify(p)));assert.deepEqual(copy.simulation.signalA,signal);assert.deepEqual(choiceSignal(signalChoice(signal)),signal);
 const result=simulate(copy,{duration:.01,steps:20});assert.equal(signalValues(signal,copy,result).length,result.series.length);
});
test('Señales inválidas o resultados de otra topología no inventan una curva de cero',()=>{
 const p=loadExample('rc'),r=p.components.find(c=>c.type==='resistor'),result=simulate(p,{duration:.01,steps:20}),signal=voltage(terminal(r,0));
 assert.equal(signalValues(voltage({kind:'wire',wireId:'deleted'}),p,result),null);
 const stale=JSON.parse(JSON.stringify(result));stale.topology.cp[r.id]=[999,998];assert.equal(signalValues(signal,p,stale),null);
 const traces=scopeTraces(result.series,[{id:signalChoice(voltage({kind:'wire',wireId:'deleted'})),quantity:'voltage'},{id:'deleted',quantity:'voltage'}],'sum',{project:p,result});
 assert.equal(traces.compatible,false);assert.equal(traces.traces.length,2);assert.ok(traces.traces.every(t=>t.available===false));
});
test('Operación explícita no cae silenciosamente en B; requiere dos unidades compatibles',()=>{
 const series=[{readings:{a:{voltage:2,current:.1},b:{voltage:1,current:.2}}}],same=scopeTraces(series,[{id:'a',quantity:'voltage'},{id:'b',quantity:'voltage'}],'subtract');
 assert.equal(selectedTrace(same.traces,'M').values[0],1);assert.match(selectedTrace(same.traces,'M').label,/A/);
 const mixed=scopeTraces(series,[{id:'a',quantity:'voltage'},{id:'b',quantity:'current'}],'sum');assert.equal(mixed.compatible,false);assert.equal(selectedTrace(mixed.traces,'M'),null);
});
test('Captura usa valores confirmados mientras se edita un ajuste inválido',()=>{
 const els=new Map(Object.values(settingFields).map(([id,type,fallback])=>[id,{value:String(fallback),checked:fallback===true,dataset:{},options:[]} ]));
 const p=loadExample('rc');els.set('channel-a',{value:p.components[0].id});els.set('channel-b',{value:p.components[1].id});els.get('duration').value='error';els.get('duration').dataset.confirmedValue='.02';
 const saved=captureSimulation(id=>els.get(id),p.components,{time:[.25,.75],level:[.35,.65]});assert.equal(saved.duration,.02);
 assert.equal(validateSettingInput('duration','0,1'),'.1'.replace(/^\./,'0.'));assert.throws(()=>validateSettingInput('steps','2,5'));
});


test('CSV de canales usa las mismas identidades y muestras que las curvas, incluidas operaciones',()=>{
 const p=loadExample('component-diode'),result=simulate(p,{mode:'transient',duration:.02,steps:40,faults:false}),d=p.components.find(c=>c.type==='diode'),r=p.components.find(c=>c.type==='resistor'),choice=signalChoice(voltage(terminal(r,0)));
 const values={'channel-a':d.id,'channel-b':choice,'quantity-a':'voltage','quantity-b':'voltage','scope-math':'subtract'},downloads=[];
 const $=id=>({value:values[id]}),instrument={seen:({project,result})=>scopeTraces(result.series,scopeChannels($),values['scope-math'],{project,result}).traces};
 const ctx=vm.createContext({project:p,result,instrument,$,download:(...args)=>downloads.push(args),toast:()=>assert.fail('Unexpected toast')});
 const source=readFileSync(new URL('../dist/app.mjs',import.meta.url),'utf8').split(/\r?\n/).find(l=>l.startsWith('function csvChannels()'));
 vm.runInContext(source+';csvChannels();',ctx);assert.equal(downloads.length,1);
 const [header,...rows]=downloads[0][0].split('\n');assert.match(header,/V\(D1\.1, D1\.2\)/);assert.match(header,/V\(R1\.1, GND\)/);assert.match(header,/A−B/);
 const traces=scopeTraces(result.series,[{id:d.id,quantity:'voltage'},{id:choice,quantity:'voltage'}],'subtract',{project:p,result}).traces;
 // The first row of a capture only says where its drawing starts: it is not a sample.
 const from=result.series.findIndex(s=>!s.synthetic);assert.equal(from,1);assert.equal(rows.length,result.series.length-from);
 for(const [k,row]of rows.entries()){const i=k+from,fields=row.split(',').map(Number);near(fields[0],result.series[i].time);for(let j=0;j<3;j++)near(fields[j+1],traces[j].values[i]);}
});
test('Referencia automática usa REF y un terminal inexistente se identifica como no disponible antes de simular',()=>{
 const p=loadExample('rc');p.components=p.components.filter(c=>c.type!=='ground');const r=p.components.find(c=>c.type==='resistor'),signal=voltage(terminal(r,31));
 const data=scopeTraces([],[{id:signalChoice(signal),quantity:'voltage'},{id:r.id,quantity:'voltage'}],'sum',{project:p});
 assert.equal(data.traces[0].available,false);assert.equal(data.compatible,false);assert.match(signalLabel(voltage(terminal(r,0)),p),/REF/);
});

test('Todo valor editable del catálogo muestra texto aceptado por el parser, sin sufijos de leyenda',()=>{
 const source=readFileSync(new URL('../dist/app.mjs',import.meta.url),'utf8').split(/\r?\n/).find(l=>l.startsWith('function propertyInput('));
 const ctx=vm.createContext({project:{id:'field-project',components:[]},selected:'field-component',fieldValue,fieldEdits:new FieldEdits(),format,esc:String});vm.runInContext(source,ctx);
 for(const c of catalog){ctx.component=c;const markup=vm.runInContext("propertyInput('property','value','Valor',component.value,component.unit)",ctx),text=markup.match(/ value="([^"]*)"/)[1];near(parseValue(text),c.value,Math.max(1e-9,Math.abs(c.value)*1e-4));}
});
