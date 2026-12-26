import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent,pins,catalog} from '../dist/catalog.mjs';
import {simulate,topology} from '../dist/engine.mjs';
import {netlist} from '../dist/spice-export.mjs';
import {validateProject} from '../dist/project.mjs';
import {loadExample,examples} from '../dist/examples.mjs';
import {allItems,copyItems,itemsInBox,normalizeBox,pasteItems,removeItems,rigidWires,rotateGroup,translate} from '../dist/selection.mjs';
import {designReview} from '../dist/design-rules.mjs';
import {rankCommands,voltageColor} from '../dist/studio.mjs';
import {dataRange,logTicks,niceTicks,resultCSV,tickText} from '../dist/plot.mjs';
import {sourceWaveform} from '../dist/sources.mjs';
import {harmonicDistortion,pulseMetrics} from '../dist/measurements.mjs';
import {availableOutputs,sweepTargets,thevenin} from '../dist/analysis.mjs';

const near=(a,b,t)=>assert.ok(Math.abs(a-b)<=t,`${a} no está a ${t} de ${b}`);
let serial=0;
const part=(type,x,y,extra={})=>({...makeComponent(type,x,y,[]),id:'s'+(++serial),ref:'S'+serial,...extra});
const sheet=(components,wires=[])=>({version:1,id:'sheet',name:'sheet',description:'',components,wires});
const divider=()=>{
 const v=part('dc',0,0,{rotation:90,value:10}),a=part('resistor',100,-50),b=part('resistor',200,0,{rotation:90}),g=part('ground',0,80);
 return sheet([v,a,b,g],[{id:'w1',points:[pins(v)[0],pins(a)[0]]},{id:'w2',points:[pins(a)[1],pins(b)[0]]},{id:'w3',points:[pins(b)[1],pins(v)[1]]}]);
};
const key=p=>JSON.stringify(topology(p).cp);

test('La selección por área distingue contener de tocar',()=>{
 const p=divider(),box=normalizeBox({x:60,y:-90},{x:140,y:-10});
 assert.equal(itemsInBox(p,box).size,0);
 assert.ok(itemsInBox(p,box,{crossing:true}).has(p.components[1].id));
 const all=itemsInBox(p,{x:-500,y:-500,w:1000,h:1000});
 assert.equal(all.size,p.components.length+p.wires.length);
});

test('Mover un grupo arrastra sus cables y conserva la conectividad',()=>{
 const p=divider(),before=key(p),moved=translate(p,allItems(p),50,30);
 assert.equal(key(moved),before);
 assert.equal(moved.components[0].x,p.components[0].x+50);
 const partial=translate(p,new Set([p.components[1].id]),0,-40);
 assert.equal(partial.components[1].y,p.components[1].y-40);
 assert.equal(simulate(partial,{mode:'dc'}).readings[partial.components[2].id].voltage.toFixed(3),simulate(p,{mode:'dc'}).readings[p.components[2].id].voltage.toFixed(3));
 validateProject(moved);
});

test('Los cables entre dos componentes seleccionados son rígidos',()=>{
 const p=divider(),rigid=rigidWires(p,new Set([p.components[1].id,p.components[2].id]));
 assert.deepEqual([...rigid],['w2']);
});

test('Rotar un grupo cuatro veces lo devuelve al origen',()=>{
 let p=divider();const ids=allItems(p),start=key(p);
 for(let i=0;i<4;i++){p=rotateGroup(p,ids);assert.equal(key(p),start);}
 assert.equal(p.components[1].rotation,0);
});

test('Copiar y pegar crea identidades y referencias nuevas',()=>{
 const p=divider(),clip=copyItems(p,allItems(p)),{project,ids}=pasteItems(p,clip);
 assert.equal(project.components.length,8);
 assert.equal(project.wires.length,6);
 assert.equal(new Set(project.components.map(c=>c.ref)).size,8);
 assert.equal(new Set(project.components.map(c=>c.id)).size,8);
 assert.equal(ids.size,7);
 validateProject(project);
 const at=pasteItems(p,clip,{x:1000,y:1000}).project.components.at(-1);assert.ok(at.x>800&&at.y>800);
 assert.equal(at.x%10,0);
});

test('Eliminar quita componentes y cables seleccionados',()=>{
 const p=divider(),next=removeItems(p,new Set([p.components[0].id,'w1']));
 assert.equal(next.components.length,3);assert.equal(next.wires.length,2);
});

test('La verificación señala problemas eléctricos con sus componentes',()=>{
 const led=part('led',0,0),v=part('dc',0,0,{value:5}),g=part('ground',50,30);
 const p=sheet([v,led,g]);
 const issues=designReview(p);
 assert.ok(issues.some(i=>/sin resistencia/.test(i.message)&&i.components.includes(led.id)));
 const caps=sheet([part('dc',0,0,{value:5}),part('capacitor',100,0),part('capacitor',200,0),part('ground',-50,30),part('ground',250,30)]);
 assert.ok(designReview(caps).some(i=>i.level==='info'&&/camino de continua/.test(i.message)));
 const lonely=sheet([part('netlabel',0,0,{net:'SOLA'}),part('ground',300,300)]);
 assert.ok(designReview(lonely).some(i=>/no se conecta/.test(i.message)));
 const reversed=sheet([part('dc',0,0,{value:-5}),part('electrolytic',100,0),part('ground',-50,30),part('ground',150,30)]);
 const c=reversed.components[1];
 assert.ok(designReview(reversed,{readings:{[c.id]:{voltage:-3,current:0}}}).some(i=>/polarizado al revés/.test(i.message)));
});

test('Etiquetas de red unen nodos sin cables y resisten el guardado',()=>{
 const p=validateProject(JSON.parse(JSON.stringify(loadExample('component-netlabel')))),[a,b]=p.components.filter(c=>c.type==='netlabel');
 assert.equal(a.net,'VCC');
 const top=topology(p);assert.equal(top.cp[a.id][0],top.cp[b.id][0]);
 const r=simulate(p,{mode:'dc',faults:false,semiconductors:'physical'}),led=p.components.find(c=>c.type==='led');
 assert.ok(Math.abs(r.readings[led.id].current)>.005);
 b.net='OTRA';assert.notEqual(topology(p).cp[a.id][0],topology(p).cp[b.id][0]);
 assert.throws(()=>validateProject({...p,components:p.components.map(c=>c===b?{...c,net:'con espacio'}:c)}),/Nombre de red/);
});

test('El generador produce cada forma de onda con offset y fase',()=>{
 const c={value:2,frequency:1,offset:1,phase:0,duty:.25};
 near(sourceWaveform({...c,waveform:0},.25),3,1e-12);
 near(sourceWaveform({...c,waveform:1},.1),3,1e-12);near(sourceWaveform({...c,waveform:1},.5),-1,1e-12);
 near(sourceWaveform({...c,waveform:2},.25),3,1e-12);near(sourceWaveform({...c,waveform:2},.75),-1,1e-12);
 near(sourceWaveform({...c,waveform:3},.25),2,1e-12);
 near(sourceWaveform({...c,waveform:2},.3,true),1,1e-12);
 near(sourceWaveform({...c,waveform:0,phase:90},0),3,1e-12);
});

test('Las fuentes controladas cumplen su ecuación',()=>{
 const run=(id,check)=>{const p=loadExample(id),r=simulate({...p,components:p.components.map(c=>c.type==='ac'?{...c,type:'dc',value:1}:c)},{mode:'dc',faults:false}),load=p.components.find(c=>c.type==='resistor'&&c.x===680);check(r.readings[load.id]);};
 run('component-vcvs',r=>near(Math.abs(r.voltage),10,1e-3));
 run('component-vccs',r=>near(Math.abs(r.voltage),1,1e-6));
 run('component-ccvs',r=>near(Math.abs(r.voltage),1,1e-2));
 run('component-cccs',r=>near(Math.abs(r.current),.01,1e-5));
});

test('Todos los ejemplos nuevos abren, son válidos y simulan con modelos físicos',()=>{
 for(const e of examples.filter(e=>e.id.startsWith('lab-'))){
  const p=validateProject(JSON.parse(JSON.stringify(loadExample(e.id))));
  assert.doesNotThrow(()=>simulate(p,{...p.simulation,mode:'dc',faults:false,semiconductors:'physical'}),e.id);
  assert.ok(availableOutputs(p).length>0,e.id);
 }
});

test('Amplificador en emisor común queda bien polarizado',()=>{
 const p=loadExample('lab-ce-amp'),q=p.components.find(c=>c.type==='npn'),r=simulate(p,{mode:'dc',faults:false,semiconductors:'physical'}).readings[q.id];
 const vce=r.pinVoltages[0]-r.pinVoltages[2];
 assert.ok(vce>2&&vce<8,'VCE '+vce);
 assert.ok(r.terminalCurrents[0]>5e-4&&r.terminalCurrents[0]<3e-3);
});

test('Thévenin puede retirar la carga del puente',()=>{
 const p=loadExample('lab-wheatstone'),[r1,r2,r3,r4]=p.components.filter(c=>c.type==='resistor'),load=p.components.find(c=>c.value===10000),res=thevenin(p,{positive:{component:r1.id,terminal:1},negative:{component:r3.id,terminal:1},exclude:load.id});
 near(res.resistance,500+1000*1100/2100,1e-3);
 near(Math.abs(res.voltage),10*(1100/2100-.5),1e-6);
 // Its own terminals say the same port, although the load is not there any more.
 const own=thevenin(p,{positive:{component:load.id,terminal:0},negative:{component:load.id,terminal:1},exclude:load.id});near(own.resistance,res.resistance,1e-6);near(Math.abs(own.voltage),Math.abs(res.voltage),1e-8);
});

test('Solo se ofrecen como barrido los valores que se pueden variar',()=>{
 const targets=sweepTargets(loadExample('lab-rc-bode'));
 assert.ok(targets.some(t=>t.property==='frequency'));
 assert.ok(!targets.some(t=>/GND/.test(t.label)));
});

test('Netlist SPICE incluye semiconductores, op-amps y fuentes controladas',()=>{
 const amp=netlist(loadExample('lab-ce-amp'));
 assert.match(amp,/^Q1 \S+ \S+ \S+ Q_npn/m);assert.match(amp,/\.model Q_npn_150 NPN\(BF=150/);assert.match(amp,/AC 1/);
 assert.match(netlist(loadExample('lab-opamp-inverting')),/^XU1 0 \d+ \d+ CL_OPAMP A=100000 /m);
 assert.match(netlist(loadExample('component-cccs')),/^VF\S+_S /m);
 assert.doesNotMatch(netlist(loadExample('component-led')),/NO EXPORTADO/);
});

test('La paleta prioriza acciones y conserva grupos contiguos',()=>{
 const items=[{group:'Ejemplos',label:'Transistor NPN'},{group:'Componentes',label:'Colocar Transistor NPN'},{group:'Acciones',label:'Abrir transitorio'},{group:'Acciones',label:'Otra'}];
 assert.deepEqual(rankCommands(items,'trans').map(i=>i.group),['Acciones','Componentes','Ejemplos']);
 assert.equal(rankCommands(items,'').length,2);
 assert.equal(rankCommands(items,'npn colocar').length,1);
 assert.deepEqual(rankCommands(items,'zzz'),[]);
});

test('El color de tensión sigue el signo y se apaga cerca de cero',()=>{
 assert.equal(voltageColor(1,0),null);
 assert.equal(voltageColor(0,5),null);
 assert.match(voltageColor(5,5),/volt-positive/);
 assert.match(voltageColor(-5,5),/volt-negative/);
});

test('Ejes del graficador',()=>{
 assert.deepEqual(niceTicks(0,10,5),[0,2,4,6,8,10]);
 // Two marks never say the same, and noise in the last digits is not a wave.
 for(const [low,high]of [[1.8854,1.8856],[-5.00002,-4.99998],[0,1e-9],[999.99,1000.01],[1.23456,1.23457]]){const ticks=niceTicks(low,high,4),said=ticks.map(t=>tickText(t,'V',ticks[1]-ticks[0]));assert.equal(new Set(said).size,ticks.length,said.join());}
 const flat=dataRange([{name:'a',x:[0,1,2],y:[.0018854755206125543,.0018854755206125615,.0018854755206125593]}],new Set(),0,2);assert.ok(flat.max-flat.min>3e-4);
 assert.ok(niceTicks(-180,0,4,'°').every(t=>t%45===0));
 const {major,minor}=logTicks(10,1000);
 assert.deepEqual(major,[10,100,1000]);assert.equal(minor.length,16);
 const range=dataRange([{name:'a',x:[0,1,2],y:[0,NaN,10]},{name:'b',x:[0,1,2],y:[100,100,100]}],new Set(['b']),0,2);
 assert.ok(range.min<0&&range.max>10&&range.max<20);
});

test('CSV de análisis usa formato largo con identidad de serie',()=>{
 const csv=resultCSV({x:{label:'Frecuencia',unit:'Hz'},panels:[{label:'Magnitud',unit:'dB',traces:[{name:'V "out"',x:[1,2],y:[3,4]}]}]}).split('\n');
 assert.equal(csv.length,3);assert.match(csv[1],/^1,"V ""out""","Magnitud \[dB\]",3$/);
});

test('Mediciones de pulso y distorsión armónica',()=>{
 const n=4000,t=Array.from({length:n},(_,i)=>i/n*.01),square=t.map(x=>(x*1000%1)<.25?1:0),p=pulseMetrics(t,square);
 near(p.duty,.25,5e-4);assert.deepEqual(p.sampled,{rise:false,fall:false});
 // A square wave with few samples, in a capture that does not end with a period, has the same duty.
 const few=Array.from({length:93},(_,i)=>i*5e-5),coarse=pulseMetrics(few,few.map((_,i)=>i%20<5?1:0));near(coarse.duty,.25,1e-9);assert.ok(coarse.rise<=5e-5);
 const ramp=t.map(x=>Math.min(1,x/.001)),r=pulseMetrics(t,ramp);near(r.rise,.0008,2e-5);
 const pure=t.map(x=>Math.sin(2*Math.PI*1000*x));assert.ok(harmonicDistortion(t,pure)<.002);
 const distorted=t.map(x=>Math.sin(2*Math.PI*1000*x)+.1*Math.sin(2*Math.PI*3000*x));near(harmonicDistortion(t,distorted),.1,.005);
 assert.equal(pulseMetrics(t,t.map(()=>1)),null);
});

test('Cada componente nuevo está en el catálogo con referencia propia',()=>{
 for(const type of ['funcgen','vcvs','vccs','ccvs','cccs','netlabel'])assert.ok(catalog.some(c=>c.type===type),type);
});
