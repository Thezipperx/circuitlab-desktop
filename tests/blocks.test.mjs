import test from 'node:test';
import assert from 'node:assert/strict';
import {examples,loadExample} from '../dist/examples.mjs';
import {simulate,topology,checkCircuit} from '../dist/engine.mjs';
import {runAnalysis,sweepTargets,stimulusSources} from '../dist/analysis.mjs';
import {validateProject,validateInside,validateProperty} from '../dist/project.mjs';
import {buildProject,describeParts,describeBlocks,addParts,setFields,setVariables} from '../dist/circuit-builder.mjs';
import {ARGUMENT,argumentsOf,blockArt,blocksIn,withBlocks,outerId,worthOf} from '../dist/blocks.mjs';
import {planBlock,makeBlock,openBlock,enterBlock,leaveBlock,wholeOf,updateBlocks,pathOf,trailOf,holdsItself,freeName} from '../dist/block-edits.mjs';
import {insideResult} from '../dist/block-view.mjs';
import {BlockShelf,BlocksUI} from '../dist/blocks-ui.mjs';
import {signalValues} from '../dist/net-ui.mjs';
import {findSignals,report} from '../dist/signal-report.mjs';
import {designReview} from '../dist/design-rules.mjs';
import {materialGroups} from '../dist/materials.mjs';
import {importNetlist} from '../dist/spice-import.mjs';
import {netlist} from '../dist/spice-export.mjs';
import {pins} from '../dist/catalog.mjs';
import {idealWires} from '../dist/cables.mjs';
import {terminalNames} from '../dist/terminals.mjs';
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<=e*Math.max(1e-3,Math.abs(b)),`${a} ≠ ${b}`),part=(p,ref)=>p.components.find(c=>c.ref===ref),idsOf=(p,...refs)=>new Set(refs.map(r=>part(p,r).id)),drawing=new Set(['ground','netlabel','note']);
const RC={terminals:{IN:'izquierda',OUT:'derecha'},variables:{R:'1k'},parts:[{ref:'R1',type:'resistor',value:'{R}',pins:['IN','OUT']},{ref:'C1',type:'capacitor',value:'1u',pins:['OUT','GND']}]};
const two=()=>buildProject({name:'Dos',variables:{Rx:'2k'},blocks:{RC},parts:[{ref:'V1',type:'ac',value:5,frequency:100,pins:['A','GND']},{ref:'X1',type:'block',block:'RC',pins:['A','B']},{ref:'X2',type:'block',block:'RC',values:{R:'{Rx}'},pins:{IN:'B',OUT:'C'}},{ref:'R9',type:'resistor',value:'10k',pins:['C','GND']}]}).project;
const loose=()=>buildProject({parts:[{ref:'V1',type:'ac',value:5,frequency:100,pins:['A','GND']},{ref:'R1',type:'resistor',value:1000,pins:['A','B']},{ref:'C1',type:'capacitor',value:1e-6,pins:['B','GND']},{ref:'R2',type:'resistor',value:2000,pins:['B','C']},{ref:'C2',type:'capacitor',value:1e-6,pins:['C','GND']},{ref:'R9',type:'resistor',value:'10k',pins:['C','GND']}]}).project;
const run=(p,options={})=>simulate(p,{mode:'transient',duration:.02,steps:100,...options});

test('un circuito con bloques mide lo mismo que con sus partes sueltas, por fuera y por dentro',()=>{
 const p=two(),q=loose(),a=run(p),b=run(q),x1=part(p,'X1'),x2=part(p,'X2'),inner=ref=>x1.inside.components.find(c=>c.ref===ref).id;
 for(const [i,row]of a.series.entries()){
  if(!i)continue;const other=b.series[i].readings,at=(ref)=>other[part(q,ref).id];near(row.readings[part(p,'R9').id].voltage,at('R9').voltage);near(row.readings[`${x1.id}/${inner('C1')}`].voltage,at('C1').voltage);near(row.readings[`${x2.id}/${inner('R1')}`].current,at('R2').current);
  // What goes into each terminal, and what the block spends.
  const r=row.readings[x1.id];near(r.terminalCurrents[0],at('R1').current);near(r.terminalCurrents[1],at('C1').current-at('R1').current,1e-6);near(r.power,at('R1').power+at('C1').power,1e-6);near(r.voltage,at('R1').voltage);
 }
});
test('un bloque dentro de otro, cada copia con sus valores, y un barrido de una variable de afuera llega hasta adentro',()=>{
 const Doble={terminals:['A','B'],variables:{R:'1k'},parts:[{ref:'X1',type:'block',block:'RC',values:{R:'{R}'},pins:['A','M']},{ref:'X2',type:'block',block:'RC',values:{R:'{2*R}'},pins:['M','B']}]};
 const p=buildProject({variables:{Rx:'2k'},blocks:{RC,Doble},parts:[{ref:'V1',type:'dc',value:12,pins:['IN','GND']},{ref:'X1',type:'block',block:'Doble',values:{R:'{Rx}'},pins:['IN','OUT']},{ref:'R9',type:'resistor',value:'6k',pins:['OUT','GND']}]}).project,out=c=>simulate(c,{mode:'dc'}).readings[part(c,'R9').id].voltage;
 near(out(p),6);near(out(setVariables(p,{Rx:'1k'})),8);assert.equal(blocksIn(p.components).size,2);const again=validateProject(JSON.parse(JSON.stringify(p)));near(out(again),6);
 const target=sweepTargets(p).find(t=>t.property==='Rx'),r=runAnalysis(p,{type:'dc',target,start:1000,stop:4000,points:4,outputs:[{kind:'drop',component:part(p,'R9').id,label:'V(R9)',unit:'V'}]}),{x,y}=r.panels[0].traces[0];x.forEach((R,i)=>near(Math.abs(y[i]),12*6000/(6000+3*R),1e-6));
 const own=sweepTargets(two()).filter(t=>t.label.startsWith('X'));assert.deepEqual(own.map(t=>[t.label,t.value]),[['X1 · R',1000],['X2 · R',2000]]);
});
test('armar un bloque con una selección y desarmarlo no cambia nada, en los ejemplos y con selecciones al azar',()=>{
 let seed=20260101,made=0;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648,list=examples.filter(e=>!/^fw-|arduino|esp|pico/.test(e.id)),drawn=p=>{const w=withBlocks(idealWires(p),{cables:'ideal'}),top=topology(w);return {w,top};};
 // Which terminals share a net, by the name of the part: it has to be the same with the block, without it and as it was.
 const joined=(p,name)=>{const {w,top}=drawn(p),of=new Map();for(const c of w.components)if(!drawing.has(c.type)&&c.type!=='block')top.cp[c.id].forEach((n,i)=>{const k=n===-1&&!top.reference.automatic?'gnd':n;if(!of.has(k))of.set(k,[]);of.get(k).push(name(c)+':'+i);});return [...of].map(([k,l])=>(k==='gnd'?'gnd ':'')+l.sort()).sort();};
 for(let k=0;k<45;k++){
  const p=validateProject(loadExample(list[Math.floor(rnd()*list.length)].id)),parts=p.components.filter(c=>!drawing.has(c.type));if(parts.length<2)continue;
  const c=parts[Math.floor(rnd()*parts.length)],n=1+Math.floor(rnd()*Math.min(6,parts.length-1)),ids=new Set([...parts].sort((a,b)=>Math.hypot(a.x-c.x,a.y-c.y)-Math.hypot(b.x-c.x,b.y-c.y)).slice(0,n).map(q=>q.id));if(rnd()<.5)for(const q of p.components)if(drawing.has(q.type)&&rnd()<.4)ids.add(q.id);
  const was=joined(p,q=>q.ref),b=makeBlock(p,ids,{name:'Prueba'}),x=b.project.components.find(q=>q.id===b.id);made++;
  assert.deepEqual(joined(b.project,q=>q.within?q.ref.slice(x.ref.length+1):q.ref),was,p.name);assert.deepEqual(validateProject(JSON.parse(JSON.stringify(b.project))),b.project);
  assert.deepEqual(wholeOf(enterBlock(b.project,b.id)).wires,b.project.wires);
  // Its terminals on other sides, in another order and with another one: each keeps what it was joined to.
  const inner=enterBlock(b.project,b.id);for(const c of inner.components)if(c.port)c.port=1+Math.floor(rnd()*4);const some=inner.components.find(c=>c.type==='netlabel');if(some)inner.components.push({...some,id:'mas',ref:'N999',net:'MAS',port:1+Math.floor(rnd()*4)});assert.deepEqual(joined(leaveBlock(inner),q=>q.within?q.ref.slice(x.ref.length+1):q.ref),was,p.name+' con otros lados');assert.deepEqual(joined(openBlock(b.project,b.id).project,q=>q.ref),was,p.name);
 }
 assert.ok(made>35);
});
test('los terminales salen de lo que une la selección con el resto, y llevan el nombre de su red',()=>{
 const p=two(),plan=planBlock(p,idsOf(p,'R9'));assert.deepEqual(plan.ports.map(q=>[q.name]),[['C']]);
 const q=loose(),{project,inside}=makeBlock(q,idsOf(q,'R1','C1'),{name:'Filtro',ports:[{name:'ENT'},{name:'SAL',side:4}]});assert.deepEqual(inside.ports,[{name:'ENT',side:1},{name:'SAL',side:4}]);const x=project.components.find(c=>c.type==='block');assert.deepEqual(terminalNames(x),['ENT','SAL']);assert.ok(pins(x)[1].y>x.y);
 for(const [ports,wrong]of [[[{name:'A B'},{}],/no sirve como nombre/],[[{name:'gnd'},{}],/GND ya es la tierra/],[[{name:'Z'},{name:'z'}],/se llaman/],[[{}],/tiene 2 terminales/]])assert.throws(()=>makeBlock(q,idsOf(q,'R1','C1'),{name:'Filtro',ports}),wrong);
 assert.throws(()=>makeBlock(q,new Set(),{name:'x'}),/al menos una parte/);assert.throws(()=>makeBlock(q,idsOf(q,'R1'),{name:' '}),/nombre/);assert.throws(()=>makeBlock(p,idsOf(p,'R9'),{name:'rc'}),/Ya hay un bloque rc/);
});
test('lo que seguía a una variable del proyecto la sigue desde adentro del bloque',()=>{
 const p=buildProject({variables:{Rf:'1k'},parts:[{ref:'V1',type:'dc',value:10,pins:['A','GND']},{ref:'R1',type:'resistor',value:'{Rf}',pins:['A','B']},{ref:'R2',type:'resistor',value:1000,pins:['B','GND']}]}).project,{project,id}=makeBlock(p,idsOf(p,'R1'),{name:'Serie'}),x=project.components.find(c=>c.id===id);
 assert.deepEqual(x.inside.variables,[{name:'Rf',text:'1000'}]);assert.equal(x.inside.components.find(c=>c.ref==='R1').formulas.value,'Rf');assert.equal(x.formulas[ARGUMENT+'Rf'],'Rf');near(simulate(setVariables(project,{Rf:'3k'}),{mode:'dc'}).readings[part(p,'R2').id].voltage,2.5);
 const back=openBlock(setVariables(project,{Rf:'3k'}),id).project;assert.equal(part(back,'R1').value,3000);assert.equal(part(back,'R1').formulas,undefined);
});
test('lo que se cambia adentro vale para todas las copias; el documento siempre es el de afuera',()=>{
 const p=two(),x=part(p,'X2'),inner=enterBlock(p,x.id);assert.deepEqual(pathOf(inner),[x.id]);assert.deepEqual(trailOf(inner),['Dos','RC']);
 inner.components.find(c=>c.ref==='C1').value=2.2e-6;inner.name='Paso bajo';const out=leaveBlock(inner);assert.deepEqual([...new Set(['X1','X2'].map(r=>part(out,r).inside.components.find(c=>c.ref==='C1').value))],[2.2e-6]);assert.equal(part(out,'X1').inside.name,'Paso bajo');assert.equal(part(out,'X2')[ARGUMENT+'R'],2000);assert.equal(out.host,undefined);assert.equal(part(p,'X1').inside.components.find(c=>c.ref==='C1').value,1e-6);
 // A label that becomes a terminal makes the box grow, and the wires follow the ones that there were.
 const label=inner.components.find(c=>c.net==='OUT');inner.components.push({...label,id:'sonda',ref:'N9',net:'MED',port:1,x:label.x,y:label.y});const more=leaveBlock(inner);assert.deepEqual(part(more,'X1').inside.ports.map(q=>q.name),['IN','OUT','MED']);
 const top=topology(more),n=(ref,i)=>top.cp[part(more,ref).id][i];assert.equal(n('X1',0),n('V1',0));assert.equal(n('X1',1),n('X2',0));assert.equal(n('X2',1),n('R9',0));assert.ok(checkCircuit(more).some(i=>/X1: terminal MED sin conectar/.test(i.message)));assert.ok(![0,1].some(i=>n('X1',2)===n('V1',0)));
 // Without the variable, its value goes away too.
 const bare=enterBlock(p,x.id);delete bare.variables;for(const c of bare.components)delete c.formulas;assert.equal(part(leaveBlock(bare),'X2')[ARGUMENT+'R'],undefined);
});
test('con el bloque abierto se ve lo que mide cada parte de adentro mientras anda todo el circuito',()=>{
 const p=two(),x=part(p,'X2'),inner=enterBlock(p,x.id),whole=run(wholeOf(inner)),seen=insideResult(whole,inner),r=inner.components.find(c=>c.ref==='R1'),out=inner.components.find(c=>c.net==='OUT'),entry=inner.components.find(c=>c.net==='IN');
 assert.ok(!Object.keys(seen.readings).some(id=>id.includes('/')));near(seen.readings[r.id].current,whole.readings[`${x.id}/${r.id}`].current);
 const values=signalValues({kind:'voltage',positive:{kind:'terminal',componentId:out.id,terminal:0},negative:{kind:'reference'}},inner,seen);whole.series.forEach((row,i)=>near(values[i],row.readings[part(p,'R9').id].voltage,1e-9));
 // The current of the terminal goes along the wires of the inside.
 near(Math.abs(seen.readings[entry.id].terminalCurrents[0]),Math.abs(whole.readings[x.id].terminalCurrents[0]));const flows=inner.wires.map(w=>seen.wireEffects[w.id].current).filter(v=>v>0);assert.ok(flows.length&&flows.some(v=>Math.abs(v-Math.abs(whole.readings[x.id].terminalCurrents[0]))<1e-9));
 const packed=insideResult(run(wholeOf(inner),{packed:true}),inner);assert.ok(packed.series.packed&&packed.series.ids.includes(r.id));
});
test('AC, ruido y punto de operación tratan al bloque como a sus partes',()=>{
 const p=two(),q=loose(),stim=c=>stimulusSources(c)[0].id,ask=c=>runAnalysis(c,{type:'ac',source:stim(c),start:10,stop:1e4,points:15,outputs:[{kind:'drop',component:part(c,'R9').id,label:'V',unit:'V'}]}),a=ask(p),b=ask(q);
 a.panels.forEach((panel,i)=>panel.traces[0].y.forEach((v,k)=>near(v,b.panels[i].traces[0].y[k],1e-6)));const noise=c=>runAnalysis(c,{type:'noise',source:stim(c),start:10,stop:1e4,points:9,output:{kind:'node',component:part(c,'R9').id,terminal:0,node:topology(c).cp[part(c,'R9').id][0],label:'V',unit:'V'}});noise(p).panels[0].traces[0].y.forEach((v,k)=>near(v,noise(q).panels[0].traces[0].y[k],1e-6));
});
test('la netlist lleva las partes de adentro, y vuelve a dar lo mismo',()=>{
 const p=two(),text=netlist(p);assert.match(text,/^RX1_R1 A B 1000$/m);assert.match(text,/^RX2_R1 B C 2000$/m);assert.doesNotMatch(text,/NO EXPORTADO|\u0001/);const {project}=importNetlist(text),a=run(p),b=run(validateProject(project));near(b.series.at(-1).readings[part(project,'R9').id].voltage,a.series.at(-1).readings[part(p,'R9').id].voltage,1e-6);
});
test('materiales, verificación y mediciones entran en los bloques',()=>{
 const p=two();assert.deepEqual(materialGroups(p).find(g=>/1 µF/.test(g.value)).refs,['X1_C1','X2_C1']);
 const led=buildProject({blocks:{Luz:{terminals:['A'],parts:[{ref:'V1',type:'dc',value:5,pins:['A','GND']},{ref:'D1',type:'led',pins:['A','GND']}]}},parts:[{ref:'X1',type:'block',block:'Luz',pins:['N']},{ref:'R1',type:'resistor',value:100,pins:['N','GND']}]}).project,issue=designReview(led).find(i=>/sin resistencia/.test(i.message));assert.match(issue.message,/X1_D1/);assert.deepEqual(issue.components,[part(led,'X1').id]);
 const r=run(p),signals=findSignals(p,['V(X1_C1)','I(X2.IN)','V(X1_R1.2)'],r.topology);assert.equal(signals[0].choice,null);assert.equal(report(p,r,{signals,refs:['X1','X1_C1']}).parts.length,2);
});
test('un bloque se describe en palabras y se arma otra vez igual',()=>{
 const p=two(),parts=describeParts(p),blocks=describeBlocks(p);assert.deepEqual(parts.find(o=>o.ref==='X2'),{ref:'X2',type:'block',block:'RC',values:{R:'{Rx}'},pins:{IN:'B',OUT:'C'}});assert.deepEqual(blocks.RC.terminals,{IN:'izquierda',OUT:'derecha'});
 const again=buildProject({variables:{Rx:'2k'},blocks,parts}).project;assert.deepEqual(describeParts(again),parts);assert.deepEqual(describeBlocks(again),blocks);
 const more=addParts(p,[{ref:'X3',type:'block',block:'rc',values:{R:'3k'},pins:['C','GND']}]).project;assert.equal(part(more,'X3')[ARGUMENT+'R'],3000);assert.equal(blocksIn(more.components).size,1);
 assert.throws(()=>addParts(p,[{type:'block',block:'Nada',pins:[]}]),/no hay un bloque «Nada». Hay: RC/);assert.throws(()=>setFields(part(p,'X1'),{Q:1}),/no tiene el valor Q. Tiene: R/);assert.throws(()=>setFields(part(p,'X1'),{R:0}),/mayor que cero/);assert.equal(setFields(part(p,'X1'),{R:'4k7'})[ARGUMENT+'R'],4700);
 assert.throws(()=>buildProject({blocks:{Z:{terminals:['Q'],parts:RC.parts}},variables:{},parts:[]}),/Z: |R1/);
});
test('un archivo con un bloque roto no se abre, y uno que se metió en sí mismo tampoco',()=>{
 const p=two(),bad=change=>{const q=JSON.parse(JSON.stringify(p));change(part(q,'X1'));return ()=>validateProject(q);};
 assert.throws(bad(x=>delete x.inside),/bloque inválido/);assert.throws(bad(x=>{x.inside.name='';}),/bloque inválido/);assert.throws(bad(x=>{x.inside.components[0].type='nada';}),/inválid/);assert.throws(bad(x=>{x[ARGUMENT+'R']='x';}),/finito/);
 assert.throws(bad(x=>{let at=x.inside;for(let i=0;i<9;i++){const c={...structuredClone(part(p,'X2')),id:'n'+i,ref:'Q'+i};c.inside=structuredClone(part(p,'X1').inside);at.components.push(c);at=c.inside;}}),/más de 8 bloques/);
 assert.throws(()=>validateProperty(part(p,'X1'),ARGUMENT+'Nada',1),/no tiene ese valor/);const inner=enterBlock(p,part(p,'X1').id);assert.ok(holdsItself(inner,part(p,'X2').inside));assert.ok(!holdsItself(p,part(p,'X2').inside));
 // What is written in a file is not markup.
 const drawn=blockArt({name:'<img src=x>',ports:[{name:'A',side:1}]});assert.ok(drawn.texts.some(t=>t.t==='<img src=x>'));
});
test('el dibujo del bloque deja cada terminal en la cuadrícula y a cada nombre su lugar',()=>{
 for(const sides of [[1],[1,2],[1,1,2],[1,2,3,4],[3,3,3],[1,1,1,1,1,2,2],[4],[]]){const ports=sides.map((side,i)=>({name:'TERMINAL_'+i,side})),art=blockArt({name:'Bloque',ports});assert.equal(new Set(art.pins.map(String)).size,ports.length);for(const [x,y]of art.pins)assert.ok(x%10===0&&y%10===0,`${x},${y}`);}
});
test('dos terminales del bloque en una misma red de adentro quedan unidos afuera',()=>{
 const p=buildProject({blocks:{Paso:{terminals:['A'],parts:[{ref:'R1',type:'resistor',value:1000,pins:['A','GND']}]}},parts:[{ref:'V1',type:'dc',value:5,pins:['N','GND']},{ref:'X1',type:'block',block:'Paso',pins:['N']},{ref:'R5',type:'resistor',value:100,pins:['Q','GND']}]}).project,x=part(p,'X1'),label=x.inside.components.find(c=>c.net==='A');
 const inside=validateInside({...x.inside,components:[...x.inside.components,{...label,id:'otra',ref:'N8',net:'B',port:2}]}),q=updateBlocks(p,inside),joined=addParts(q,[{ref:'R6',type:'resistor',value:300,pins:['X1.B','Q']}]).project;near(simulate(joined,{mode:'dc'}).readings[part(joined,'R5').id].voltage,1.25);
});
test('los bloques guardados quedan en la computadora; uno que ya no es igual al del circuito entra como otro',()=>{
 const kept=new Map(),storage={getItem:k=>kept.get(k)??null,setItem:(k,v)=>kept.set(k,v)},shelf=new BlockShelf(storage);let project=two();const placed=[],ui=new BlocksUI({document:{getElementById:()=>null},shelf,api:{project:()=>project,selected:()=>part(project,'X1').id,put:next=>{project=next;},place:c=>placed.push(c),toast(){},refreshLibrary(){},redraw(){},enter(){}}}),{inside}=part(project,'X1');
 assert.match(ui.library().html,/Solo en este proyecto/);ui.store(inside);assert.equal(shelf.has(inside),'same');assert.equal(shelf.list().length,1);ui.place(inside.id);assert.equal(placed[0].inside.id,inside.id);
 project=updateBlocks(project,{...inside,name:'RC',components:inside.components.map(c=>c.ref==='C1'?{...c,value:5e-6}:c)});ui.place(inside.id);assert.notEqual(placed[1].inside.id,inside.id);assert.equal(placed[1].inside.name,'RC 2');
 ui.click({closest:()=>({dataset:{forgetBlock:inside.id}})});assert.equal(shelf.list().length,0);assert.match(ui.library().html,/Deshacer/);ui.click({closest:()=>({dataset:{blockUndo:''}})});assert.equal(shelf.list().length,1);
 kept.set('circuitlab-blocks','[{"id":"x"},5]');assert.deepEqual(shelf.list(),[]);kept.set('circuitlab-blocks','roto');assert.deepEqual(shelf.list(),[]);
 assert.equal(freeName(project,'RC'),'RC 2');assert.equal(outerId('a/b/c'),'a');assert.equal(worthOf(part(project,'X1'),ARGUMENT+'R'),1000);assert.equal(argumentsOf(part(project,'X2'))[0].value,2000);
});
test('un cable real que se vuelve a dibujar para llegar al bloque conserva su largo y su sección',()=>{
 const p=loadExample('lab-cable-drop'),lamp=p.components.find(c=>c.type==='bulb'),had=p.wires.filter(w=>w.cable).map(w=>w.cable.length).sort(),b=makeBlock(p,new Set([lamp.id]),{name:'Carga'}),after=q=>q.wires.filter(w=>w.cable).map(w=>w.cable.length).sort();assert.ok(had.length);assert.deepEqual(after(b.project),had);
 const run=q=>simulate(q,{mode:'dc'}).readings,a=run(p)[lamp.id],c=run(b.project)[`${b.id}/${lamp.id}`];near(c.voltage,a.voltage,1e-9);assert.deepEqual(after(openBlock(b.project,b.id).project),had);
});
test('un cable suelto, sin nada en ninguna punta, no impide simular',()=>{
 const alone=loadExample('component-lm317'),p=structuredClone(alone);p.wires.push({id:'suelto',points:[{x:5000,y:5000},{x:5100,y:5000}]});const r=simulate(p,{mode:'transient',duration:.002,steps:4}),q=simulate(alone,{mode:'transient',duration:.002,steps:4});assert.equal(r.readings[part(p,'R3').id].voltage,q.readings[part(p,'R3').id].voltage);
});
