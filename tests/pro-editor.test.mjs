import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeComponent,pins,catalog} from '../dist/catalog.mjs';
import {simulate,topology} from '../dist/engine.mjs';
import {netlist} from '../dist/spice-export.mjs';
import {validateProject} from '../dist/project.mjs';
import {loadExample,examples} from '../dist/examples.mjs';
import {alignItems,allItems,distributeItems,mirrorGroup,renumber} from '../dist/selection.mjs';
import {componentBounds} from '../dist/labels.mjs';
import {importNetlist,spiceNumber} from '../dist/spice-import.mjs';
import {scopeChannels,scopeTraces,selectedTrace} from '../dist/scope.mjs';
import {normalizeSimulation} from '../dist/settings.mjs';
import {ScopeWindow} from '../dist/scope-window.mjs';

const near=(a,b,t)=>assert.ok(Math.abs(a-b)<=t,`${a} no está a ${t} de ${b}`);
const key=p=>JSON.stringify(topology(p).cp);

test('Espejar invierte los terminales sin cambiar la conectividad',()=>{
 const c=makeComponent('opamp',100,100,[]),m={...c,mirror:true};
 assert.deepEqual(pins(m).map(p=>p.x),[150,150,50]);
 assert.deepEqual(pins(m).map(p=>p.y),pins(c).map(p=>p.y));
 const b=componentBounds(c),f=componentBounds(m);near(f.x+f.w-100,100-b.x,1e-9);
 assert.equal(validateProject({version:1,id:'m',name:'m',components:[m],wires:[]}).components[0].mirror,true);
});

test('Espejar un grupo dos veces lo deja igual y conserva la red',()=>{
 const p=loadExample('rc'),before=key(p),ids=allItems(p),once=mirrorGroup(p,ids);
 assert.equal(key(once),before);
 const twice=mirrorGroup(once,ids);
 assert.deepEqual(twice.components.map(c=>[c.x,c.rotation,!!c.mirror]),p.components.map(c=>[c.x,c.rotation,false]));
 const a=simulate(p,{mode:'transient',duration:.01,steps:50,faults:false}),b=simulate(once,{mode:'transient',duration:.01,steps:50,faults:false});
 const c=p.components.find(x=>x.type==='capacitor');near(Math.abs(a.readings[c.id].voltage),Math.abs(b.readings[c.id].voltage),1e-9);
});

test('Alinear y distribuir',()=>{
 const parts=[0,1,2].map(i=>({...makeComponent('resistor',i*200+(i===1?30:0),i*50,[]),id:'r'+i,ref:'R'+i}));
 const p={version:1,id:'a',name:'a',description:'',components:parts,wires:[]},ids=new Set(parts.map(c=>c.id));
 assert.ok(alignItems(p,ids,'top').components.every(c=>c.y===0));
 assert.ok(alignItems(p,ids,'right').components.every(c=>c.x===400));
 assert.ok(alignItems(p,ids,'middle').components.every(c=>c.y===50));
 assert.equal(distributeItems(p,ids,'x').components[1].x,200);
});

test('Renumerar sigue el orden de lectura y conserva los prefijos',()=>{
 const a={...makeComponent('resistor',500,100,[]),id:'a',ref:'R9'},b={...makeComponent('resistor',100,100,[]),id:'b',ref:'R4'},c={...makeComponent('capacitor',0,0,[]),id:'c',ref:'C7'};
 const out=renumber({components:[a,b,c],wires:[]}).components;
 assert.deepEqual(out.map(x=>x.ref),['R2','R1','C1']);
});

test('Notas: sin terminales, no afectan el circuito y sobreviven al guardado',()=>{
 const p=validateProject(JSON.parse(JSON.stringify(loadExample('component-note')))),note=p.components.find(c=>c.type==='note');
 assert.equal(pins(note).length,0);assert.match(note.text,/Revisión/);
 assert.doesNotThrow(()=>simulate(p,{mode:'dc'}));
 assert.throws(()=>validateProject({...p,components:p.components.map(c=>c===note?{...c,text:'x'.repeat(2001)}:c)}),/2000 caracteres/);
 const alone={version:1,id:'n',name:'n',description:'',components:[note],wires:[]};
 assert.throws(()=>simulate(alone,{mode:'dc'}),/vacío/);
});

test('Números SPICE con sufijos',()=>{
 assert.equal(spiceNumber('1k'),1000);assert.equal(spiceNumber('2meg'),2e6);near(spiceNumber('4.7u'),4.7e-6,1e-15);assert.equal(spiceNumber('10pF'),1e-11);assert.equal(spiceNumber('1e3'),1000);
 assert.throws(()=>spiceNumber('abc'),/inválido/);
});

test('Importar una netlist reproduce el punto de operación',()=>{
 const {project,skipped}=importNetlist(`Divisor
V1 in 0 DC 10
R1 in out 1k
R2 out 0 3k
.op
.end`);
 assert.deepEqual(skipped,[]);
 const clean=validateProject(project),r=simulate(clean,{mode:'dc',faults:false}),r2=clean.components.find(c=>c.type==='resistor'&&c.value===3000);
 near(Math.abs(r.readings[r2.id].voltage),7.5,1e-6);
});

test('Importar transistores con .model y comentarios',()=>{
 const {project,skipped}=importNetlist(`* amplificador
VCC vcc 0 12
RB vcc b 470k ; polarización
+
RC vcc c 1k
Q1 c b 0 QX
.model QX NPN(BF=150 IS=1e-14 VAF=80)
.end`);
 assert.deepEqual(skipped,[]);
 const q=project.components.find(c=>c.type==='npn');assert.equal(q.value,150);assert.equal(q.earlyVoltage,80);
 const r=simulate(validateProject(project),{mode:'dc',faults:false,semiconductors:'physical'}).readings[q.id];
 assert.ok(Math.abs(r.terminalCurrents[0])>.002&&Math.abs(r.terminalCurrents[0])<.006);
});

test('Exportar e importar SPICE conserva el resultado de un ejemplo',()=>{
 const p=loadExample('lab-ce-amp'),text=netlist(p),{project,skipped}=importNetlist(text),q=p.components.find(c=>c.type==='npn'),back=project.components.find(c=>c.type==='npn');
 assert.deepEqual(skipped,[]);
 const a=simulate(p,{mode:'dc',faults:false,semiconductors:'physical'}).readings[q.id],b=simulate(validateProject(project),{mode:'dc',faults:false,semiconductors:'physical'}).readings[back.id];
 near(a.terminalCurrents[0],b.terminalCurrents[0],1e-6);
 assert.throws(()=>importNetlist('* solo comentario\n.end'),/compatibles/);
});

test('Canales C y D: opcionales, con nombre y color propio',()=>{
 const p=loadExample('rc'),r=simulate(p,{mode:'transient',duration:.01,steps:20,faults:false}),[v,res,c]=p.components,values={'channel-a':v.id,'channel-b':res.id,'channel-c':'','channel-d':c.id};
 const channels=scopeChannels(id=>id in values?{value:values[id]}:{value:'voltage'});
 assert.deepEqual(channels.map(x=>x.name),['A','B','D']);
 const data=scopeTraces(r.series,channels,'none',{project:p,result:r});
 assert.equal(data.traces[2].name,'D');assert.equal(data.traces[2].color,'#f08bb4');
 assert.equal(selectedTrace(data.traces,'D').name,'D');
});

test('Expresión de canales: operación libre y error legible',()=>{
 const p=loadExample('rc'),r=simulate(p,{mode:'transient',duration:.01,steps:20,faults:false}),[v,res]=p.components,channels=[{name:'A',id:v.id,quantity:'voltage'},{name:'B',id:res.id,quantity:'current'}];
 const ok=scopeTraces(r.series,channels,'expression',{project:p,result:r,expression:'A*B'}),m=ok.traces.find(t=>t.key==='M'),a=ok.traces[0],b=ok.traces[1];
 near(m.values[10],a.values[10]*b.values[10],1e-12);
 const bad=scopeTraces(r.series,channels,'expression',{project:p,result:r,expression:'Z+1'});
 assert.equal(bad.compatible,false);assert.match(bad.expressionError,/desconocida/);
});

test('Ajustes del instrumento se conservan y se normalizan',()=>{
 const s=normalizeSimulation({timestep:'fixed',temperature:85,triggerMode:'rising',triggerSource:'C',triggerLevel:1.5,channelC:'R1',quantityD:'current',math:'expression',mathExpression:'A-B'});
 assert.equal(s.timestep,'fixed');assert.equal(s.temperature,85);assert.equal(s.triggerMode,'rising');assert.equal(s.triggerSource,'C');assert.equal(s.triggerLevel,1.5);assert.equal(s.channelC,'R1');assert.equal(s.math,'expression');assert.equal(s.mathExpression,'A-B');
 assert.equal(normalizeSimulation({temperature:999}).temperature,27);
 assert.equal(normalizeSimulation({}).timestep,'adaptive');
});

test('Los comandos nativos de edición llegan al renderer',()=>{
 const preload=readFileSync(new URL('../desktop/preload.cjs',import.meta.url),'utf8'),main=readFileSync(new URL('../desktop/main.cjs',import.meta.url),'utf8');
 const allowed=/const commands = new Set\(\[(.*?)\]\)/.exec(preload)[1];
 for(const name of [...main.matchAll(/item\('[^']+', '([a-zA-Z-]+)'/g)].map(m=>m[1]))assert.ok(allowed.includes("'"+name+"'"),name+' no está permitido en el puente');
});

test('La ventana del osciloscopio acepta estado por defecto y clave propia',()=>{
 assert.equal(ScopeWindow.length,0);
 const source=readFileSync(new URL('../dist/app.mjs',import.meta.url),'utf8');
 assert.match(source,/storageKey:'circuitlab-dock',defaults:\{mode:'docked',open:true\}/);
});

test('El lenguaje de la interfaz no describe a la aplicación como educativa',()=>{
 for(const file of ['index.html','app.mjs','help.mjs','library-ui.mjs','model-definitions.mjs','engine.mjs'])assert.doesNotMatch(readFileSync(new URL('../dist/'+file,import.meta.url),'utf8'),/educativ/i,file);
 for(const c of catalog)assert.doesNotMatch(c.name,/educativ/i);
 for(const e of examples)assert.doesNotMatch(e.name+e.description,/educativ/i,e.id);
});
