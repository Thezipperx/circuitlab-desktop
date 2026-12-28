import {calculateTimed,movedParts,TimedTrace,valueBefore} from '../dist/timed-run.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent} from '../dist/catalog.mjs';
import {simulate,topology,checkCircuit} from '../dist/engine.mjs';
import {netlist} from '../dist/spice-export.mjs';
import {validateProject} from '../dist/project.mjs';
import {designReview} from '../dist/design-rules.mjs';
import {wireFlows} from '../dist/wire-current.mjs';
import {netView,signalValues} from '../dist/net-ui.mjs';
import {adviseCircuit} from '../dist/part-advice.mjs';
import {samplingPlan} from '../dist/sampling.mjs';
import {statistics} from '../dist/measurements.mjs';
import {liveRate} from '../dist/live.mjs';
import {loadExample} from '../dist/examples.mjs';
import {ampacity,cableModel,cableSections,cableLabel,idealWires,validateCable,withCables} from '../dist/cables.mjs';
import {cableFields,cableReadings,cableDrawing,editCable,readLength,lengthText} from '../dist/cable-ui.mjs';
import {disturbance,disturbanceEdge,disturbanceStep,followed,interferencePresets,interferenceKinds} from '../dist/interference.mjs';

const near=(a,b,tolerance=1e-9)=>assert.ok(Math.abs(a-b)<=tolerance*Math.max(1,Math.abs(b)),`${a} ≠ ${b}`);
const at=(type,ref,x,y,rotation,value,more={})=>Object.assign(makeComponent(type,x,y,[]),{id:ref,ref,rotation,value},more);
const line=(cable,more=[])=>({version:1,id:'p',name:'línea',components:[at('dc','V1',300,300,90,12),at('resistor','R1',700,300,90,6),at('ground','GND1',300,380,0,0),...more],wires:[{id:'ida',points:[{x:300,y:250},{x:700,y:250}],cable},{id:'vuelta',points:[{x:300,y:350},{x:700,y:350}]}]});
const thin={length:10,section:.5,kind:0,fast:0};

test('un cable real tiene la resistencia de su cobre',()=>{
 near(cableModel(thin).resistance,.35);near(cableModel({...thin,section:2.5}).resistance,.07);
 const p=line(thin),r=simulate(p,{mode:'dc'}),effect=r.wireEffects.ida;
 near(r.readings.R1.voltage,12*6/6.35);near(effect.drop,12*.35/6.35);near(effect.power,(12/6.35)**2*.35);assert.equal(effect.cable,true);
 near(simulate({...p,wires:p.wires.map(({cable,...w})=>w)},{mode:'dc'}).readings.R1.voltage,12);
});
test('lo que toca un cable a mitad de camino lo divide según el dibujo',()=>{
 const p=line(thin,[at('resistor','R2',400,300,90,6)]),r=simulate(p,{mode:'dc'});
 // A cuarto de camino: 0.0875 Ω antes de R2 y 0.2625 Ω después.
 const g=1/6,a=.0875,b=.2625,after=b+6,joined=1/(g+1/after),middle=12*joined/(joined+a);
 near(r.readings.R2.voltage,middle);near(r.readings.R1.voltage,middle*6/after);
 const flows=wireFlows(p,r.readings).filter(f=>f.id==='ida');assert.equal(flows.length,2);near(flows[0].current-flows[1].current,middle/6);
 assert.equal(topology(p).nodes.length,3);
});
test('un cable que dobla y otro que se apoya en él siguen siendo el mismo circuito',()=>{
 const p={version:1,id:'q',name:'q',components:[at('dc','V1',300,300,90,10),at('resistor','R1',700,500,90,9),at('ground','GND1',300,380,0,0),at('resistor','R2',500,500,90,9)],
  wires:[{id:'a',points:[{x:300,y:250},{x:300,y:200},{x:700,y:200},{x:700,y:450}],cable:{length:7,section:.1,kind:0,fast:0}},{id:'b',points:[{x:500,y:200},{x:500,y:450}],cable:{length:2.5,section:.1,kind:0,fast:0}},{id:'c',points:[{x:300,y:350},{x:300,y:550},{x:700,y:550}]}]};
 const r=simulate(p,{mode:'dc'}),rho=.0175/.1;
 // 250 de 700 unidades hasta la derivación; el resto llega a R1.
 const first=rho*7*250/700,rest=rho*7*450/700,branch=rho*2.5,parallel=1/(1/(branch+9)+1/(rest+9)),node=10*parallel/(parallel+first);
 near(r.readings.R2.voltage,node*9/(branch+9));near(r.readings.R1.voltage,node*9/(rest+9));
 const way=wireFlows(p,r.readings).filter(f=>f.id==='a');assert.equal(way.length,4,'el recorrido dibujado pasa por sus codos');
});
test('la inductancia y la capacidad cambian lo que ve una señal rápida',()=>{
 const p=line({length:5,section:.5,kind:0,fast:1});p.components[0]=at('ac','V1',300,300,90,10,{frequency:1e5});p.components[1].value=5;
 const m=cableModel(p.wires[0].cable),r=simulate(p,{mode:'transient',duration:1e-4,steps:2000,timestep:'adaptive',semiconductors:'physical'}),v=r.series.filter(s=>s.time>5e-5).map(s=>s.readings.R1.voltage);
 near(Math.max(...v),50/Math.hypot(5+m.resistance,2*Math.PI*1e5*m.inductance),2e-3);
 assert.deepEqual(withCables(p).components.slice(3).map(c=>c.type),['resistor','inductor','capacitor','capacitor']);
});
test('la sección limita la corriente y el aviso nombra al cable',()=>{
 for(const [section,,amps]of cableSections)near(ampacity(section),amps,1e-9);assert.ok(ampacity(.6)>7&&ampacity(.6)<10);
 const p=line({length:1,section:.05,kind:0,fast:0}),r=simulate(p,{mode:'dc'});assert.equal(r.wireEffects.ida.overloaded,true);assert.ok(r.warnings.some(w=>/^Cable 1: .* superan los 500 mA/.test(w)));
});
test('las redes, las reglas y la lista de componentes ven el mismo dibujo que antes',()=>{
 const p=line(thin),view=netView(p);assert.notEqual(view.wireNodes.get('ida'),undefined);
 assert.deepEqual(designReview(p).filter(i=>i.level==='error'),[]);assert.deepEqual(checkCircuit(p),[]);
 const r=simulate(p,{mode:'dc'}),signal={kind:'voltage',positive:{kind:'terminal',componentId:'V1',terminal:0},negative:{kind:'terminal',componentId:'R1',terminal:0}};near(signalValues(signal,p,r)[0],12*.35/6.35);
 assert.match(netlist(p),/^RCable1 \d+ \d+ 0\.35/m);assert.ok(!idealWires(p).wires.some(w=>w.cable)&&p.wires[0].cable,'quitar los cables reales no toca el proyecto');
 const plain=idealWires(p);assert.equal(withCables(plain),plain,'sin cables reales no se agrega nada');
});
test('los cables reales no cambian qué circuito se reconoce ni qué pieza se recomienda',()=>{
 const p={version:1,id:'r',name:'r',components:[at('ac','V1',300,300,90,311,{frequency:50}),at('diode','D1',500,250,0,.7),at('electrolytic','C1',700,300,90,1e-4),at('resistor','R1',820,300,90,2200),at('ground','GND1',300,380,0,0)],
  wires:[{id:'a',points:[{x:300,y:250},{x:450,y:250}],cable:{length:2,section:.75,kind:0,fast:0}},{id:'b',points:[{x:550,y:250},{x:820,y:250}],cable:{length:2,section:.75,kind:0,fast:0}},{id:'c',points:[{x:300,y:350},{x:820,y:350}]}]};
 const a=adviseCircuit(p,simulate(p,{mode:'transient',duration:.1,steps:1200,timestep:'adaptive',semiconductors:'physical',faults:false}));
 assert.match(a.blocks[0].text,/media onda con filtro/);assert.equal(a.items.find(i=>i.refs.includes('D1')).parts[0].part,'1N4007');
});

// ---- Ruido que llega de afuera ----
const dividers=(noise,more=[])=>({version:1,id:'n',name:'n',wires:[],components:[at('dc','V1',300,300,90,5,{netPins:{0:'VCC',1:'GND'}}),at('ground','GND1',300,400,0,0,{netPins:{0:'GND'}}),at('resistor','R1',400,300,90,1e6,{netPins:{0:'VCC',1:'A'}}),at('resistor','R2',400,400,90,1e6,{netPins:{0:'A',1:'GND'}}),at('resistor','R3',400,300,90,1e3,{netPins:{0:'VCC',1:'B'}}),at('resistor','R4',400,400,90,1e3,{netPins:{0:'B',1:'GND'}}),at('emi','EMI1',400,300,0,noise.value,noise),...more]});
const run=(p,options={})=>simulate(p,{mode:'transient',duration:.04,steps:2000,timestep:'adaptive',semiconductors:'physical',captureEvents:true,compactCapture:true,...options});
const swing=(r,id,from)=>{const v=r.series.filter(s=>s.time>=from).map(s=>s.readings[id].voltage);return Math.max(...v)-Math.min(...v);};
test('el zumbido entra por la capacidad: importa en un nodo de alta impedancia y casi nada en uno de baja',()=>{
 const noise={...interferencePresets[0],kind:0},p=dividers(noise),r=run(p),high=swing(r,'R2',.02),low=swing(r,'R4',.02);
 // Corriente C dV/dt de cada armónico sobre los 500 kΩ que ve el nodo (los dos terminales están encima de la fuente).
 let peak=0;for(let k=0;k<4000;k++){const t=k/4000*.02,w=2*Math.PI*50;peak=Math.max(peak,Math.abs(311/1.05*w*(Math.cos(w*t)+.18*Math.cos(3*w*t)+.2*Math.cos(5*w*t)+.14*Math.cos(7*w*t))));}
 near(high/2,peak*2e-12*5e5,.03);near(high/low,1000,.02);
});
test('la fuente de ruido perturba menos cuanto más lejos se la dibuja, y conectada solo afecta a su nodo',()=>{
 const noise={...interferencePresets[0],kind:0},near_=swing(run(dividers(noise)),'R2',.02),far=dividers(noise);far.components.at(-1).x=1000;assert.ok(swing(run(far),'R2',.02)<near_*.3);
 const wired=dividers({...noise,netPins:{0:'B'}}),r=run(wired);assert.ok(swing(r,'R2',.02)<1e-9);assert.ok(swing(r,'R4',.02)>1e-4);
 const current=r.series.at(-1).readings.EMI1;near(current.terminalCurrents[0]+current.referenceCurrent,0);
});
test('cada chispa se dibuja aunque dure menos que una muestra',()=>{
 for(const timestep of ['adaptive','fixed']){const p=dividers({...interferencePresets[1],kind:1}),r=run(p,{duration:.02,steps:400,timestep}),peaks=r.series.filter(s=>Math.abs(s.readings.R4.voltage-2.5)>.05);assert.ok(peaks.length>=20,timestep+': '+peaks.length);assert.ok(swing(r,'R4',0)>.5);}
});
test('las formas de onda son repetibles, acotadas y con sus quiebres en orden',()=>{
 assert.equal(interferenceKinds.length,interferencePresets.length);
 interferencePresets.forEach((preset,kind)=>{const c={...preset,kind};for(let k=0;k<3000;k++){const t=k*1.7e-6,v=disturbance(c,t);assert.ok(Number.isFinite(v)&&Math.abs(v)<=1.0001,interferenceKinds[kind]);assert.equal(v,disturbance(c,t));}
  let t=0;for(let k=0;k<60;k++){const next=disturbanceEdge(c,t,.01);if(next===Infinity)break;assert.ok(next>t);t=next;}assert.equal(t>0,[1,2].includes(kind));});
 const radio={...interferencePresets[3],kind:3,frequency:1e8};assert.equal(followed(radio,.02),false);assert.equal(disturbanceStep(radio,.02),Infinity);
 const r=run(dividers(radio),{duration:.02,steps:200});assert.ok(r.warnings.some(w=>/EMI1: 100 MHz es demasiado rápido/.test(w)));assert.ok(swing(r,'R2',.001)<1e-6,'sin pasos suficientes no se inventa un valor');
});
test('en una captura larga queda la envolvente del ruido, aunque los flancos no entren',()=>{
 const load=[at('capacitor','C1',500,300,90,2e-11,{netPins:{0:'A',1:'GND'}})],voltages=(series,from,to)=>series.filter(s=>s.time>=from&&s.time<to).map(s=>s.readings.R2.voltage);
 const timed=(p,duration,steps,actions=[])=>{const trace=new TimedTrace(),result=calculateTimed(p,{duration,steps,samples:steps,actions,options:{timestep:'adaptive',semiconductors:'physical'}},{onPiece:piece=>trace.add(structuredClone(piece))});return {...result,series:trace.series(result.readings)};};
 // Las muestras caen siempre en la parte tranquila de cada ciclo: 1 kHz visto cada 100 µs.
 const slow=dividers({value:200,frequency:1000,coupling:5e-13,cableField:0,kind:2},load),r=timed(slow,5,50000);assert.ok(r.unedged);
 for(let k=0;k<20;k++){const v=voltages(r.series,k/4+.001,(k+1)/4);assert.ok(Math.max(...v)>4&&Math.min(...v)<1,'tramo '+k);}
 for(let k=1;k<r.series.length;k++)assert.ok(r.series[k].time>r.series[k-1].time,'instantes en orden');
 // El valor eficaz es el de los pulsos, que no se dibujan más anchos de lo que son.
 const rms=series=>{let sum=0;for(let k=1;k<series.length;k++){const a=series[k-1].readings.R2.voltage-2.5,b=series[k].readings.R2.voltage-2.5;sum+=(a*a+a*b+b*b)/3*(series[k].time-series[k-1].time);}return Math.sqrt(sum/(series.at(-1).time-series[0].time));};
 near(rms(r.series.slice(20)),rms(timed(slow,.01,4000).series.slice(20)),.15);
 // Lo usual de una fuente conmutada y de una radio, en más tiempo del que se sigue en vivo.
 for(const [kind,duration]of [[2,.5],[3,.1]]){const noise={...interferencePresets[kind],kind},r=timed(dividers(noise,load),duration,2000),v=voltages(r.series,duration/2,duration);assert.deepEqual(r.warnings,[]);assert.ok(Math.max(...v)>2.6&&Math.min(...v)<2.4,interferenceKinds[kind]);}
});
test('una captura larga no inventa la frecuencia de un ruido cuyos pulsos no entran, y sigue midiendo la de la señal',()=>{
 const load=[at('capacitor','C1',500,300,90,2e-11,{netPins:{0:'A',1:'GND'}})],noise={...interferencePresets[2],kind:2};
 const timed=(p,duration,steps)=>{const trace=new TimedTrace(),result=calculateTimed(p,{duration,steps,samples:steps,actions:[],options:{timestep:'adaptive',semiconductors:'physical'}},{onPiece:piece=>trace.add(structuredClone(piece))}),series=trace.series(result.readings).filter(s=>!s.synthetic);return statistics(series.map(s=>s.time),series.map(s=>s.readings.R2.voltage),series.map(s=>!!s.thin));};
 const all=timed(dividers(noise,load),.02,2000);near(all.frequency,65000,.01);assert.equal(all.missed,undefined);
 for(const duration of [.07,.3]){const s=timed(dividers(noise,load),duration,2000);assert.equal(s.frequency,null);assert.equal(s.missed,true);assert.ok(s.peakToPeak>1);}
 // Una señal propia, más grande que el ruido, se mide igual.
 const p=dividers({...noise,value:noise.value/40},load),i=p.components.findIndex(c=>['dc','battery'].includes(c.type)),{id,x,y,rotation,ref,netPins}=p.components[i];p.components[i]={...at('ac',ref,x,y,rotation,5,{frequency:200}),id,...(netPins?{netPins}:{})};
 near(timed(p,.3,6000).frequency,200,.02);
});
test('una acción que cambia el origen del ruido trae lo usual de ese origen, salvo lo que se fija aparte',()=>{
 const p=dividers({...interferencePresets[1],kind:1}),id=p.components.find(c=>c.type==='emi').id,change=(property,value,at)=>({component:id,property,value,at}),[moved]=movedParts(p,[change('kind',2,.1)]);assert.equal(moved.id,id);
 const last=actions=>movedParts(p,actions).at(-1);for(const [key,value]of Object.entries(interferencePresets[2]))assert.equal(last([change('kind',2,.1)])[key],value);
 assert.equal(last([change('kind',2,.1),change('frequency',1000,.1)]).frequency,1000);assert.equal(valueBefore(p,[change('kind',2,.1),change('frequency',1000,.2)],1),65000);
});
test('un cable largo toma ruido, y menos si es trenzado o blindado',()=>{
 const p=validateProject(loadExample('lab-cable-noise')),r=run(p,{duration:.1}),free=structuredClone(p);free.components=free.components.filter(c=>c.type!=='emi');const clean=run(free,{duration:.1}),error=id=>{const c=p.components.find(c=>c.ref===id).id;let worst=0;for(const s of r.series){const same=clean.series.find(x=>Math.abs(x.time-s.time)<1e-9);if(same&&s.time>.02)worst=Math.max(worst,Math.abs(s.readings[c].voltage-same.readings[c].voltage));}return worst;};
 const [loose,twisted,shielded]=['R2','R4','R6'].map(error);assert.ok(loose>.08,'suelto '+loose);assert.ok(twisted<loose/10,'trenzado '+twisted);assert.ok(shielded<twisted,'blindado '+shielded);
});
test('el ruido de alta frecuencia pide más muestras sin acortar la captura, y en vivo se ve a su ritmo',()=>{
 const p=dividers({...interferencePresets[3],kind:3}),plan=samplingPlan(p,{duration:.02,steps:400});assert.equal(plan.duration,.02);assert.ok(plan.steps>20000);
 const slow=dividers({...interferencePresets[0],kind:0},[at('capacitor','C1',500,300,90,2e-11,{netPins:{0:'A',1:'GND'}})]);near(liveRate(slow,'auto',.04),.01);
});

// ---- Edición y archivo ----
test('el largo se escribe con su unidad y los límites se explican',()=>{
 for(const [text,metres]of [['15',15],['15 m',15],['40 cm',.4],['1,2 km',1200],['250mm',.25]])near(readLength(text),metres);
 assert.throws(()=>readLength('diez'),/15 m, 40 cm/);assert.deepEqual([15,.4,1200,.005].map(lengthText),['15 m','40 cm','1.2 km','5 mm']);
 assert.equal(editCable(thin,'mode','0'),null);assert.deepEqual(editCable(undefined,'mode','1'),{length:1,section:.5,kind:0,fast:0});assert.equal(editCable(thin,'length','2 km').length,2000);assert.equal(editCable(thin,'fast',true).fast,1);assert.throws(()=>editCable(thin,'length','50 km'),/10 km/);
});
test('el cable real se guarda, se valida y se distingue en el dibujo',()=>{
 const p=line({length:15,section:1.5,kind:2,fast:1}),saved=validateProject(JSON.parse(JSON.stringify(p)));assert.deepEqual(saved.wires[0].cable,{length:15,section:1.5,kind:2,fast:1});assert.equal(saved.wires[1].cable,undefined);
 for(const bad of [{length:-1},{section:0},{kind:7},{length:'x'},5])assert.throws(()=>validateCable(bad));assert.throws(()=>validateProject({...p,wires:[{...p.wires[0],cable:{length:1e9}}]}));
 const label=cableLabel(p.wires[0]);assert.equal(label.text,'15 m · 1.5 mm² · blindado');assert.ok(label.y+label.h<250,'el texto va por encima del cable');
 assert.match(cableDrawing(p.wires[0],'M0 0L1 0'),/cable-core.*blindado/);assert.equal(cableDrawing(p.wires[1],'M0 0L1 0'),'');
 const html=cableFields(p.wires[0]),r=simulate(p,{mode:'dc'});assert.match(cableReadings(p.wires[0],r),/Caída entre sus extremos/);assert.match(cableReadings(p.wires[1],r),/Corriente<\/span><strong>1\.9\d* A/);assert.match(cableReadings(p.wires[1],{wireEffects:{vuelta:{current:null}}}),/no está determinado/);assert.equal(cableReadings(p.wires[0],undefined),'');assert.match(html,/value="15 m"/);assert.match(html,/Inductancia/);assert.match(cableFields(p.wires[1]),/Ideal, sin resistencia/);
});
test('en vivo, las mediciones de un cable son las de toda la ventana y no las del último tramo',()=>{
 const p=line(thin);p.components[0]=at('ac','V1',300,300,90,12,{frequency:50});const r=simulate(p,{mode:'transient',duration:.04,steps:800,faults:false}),piece={...r,wireEffects:simulate(p,{mode:'transient',duration:.0001,steps:10,initialState:r.state,faults:false}).wireEffects};
 near(piece.wireEffects.ida.rms,0,.05);assert.match(cableReadings(p.wires[0],piece),/Corriente eficaz<\/span><strong>1\.3\d* A/);
});
