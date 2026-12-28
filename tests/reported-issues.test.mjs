// The issues opened on GitHub against 0.37.0, by number, each one as it was described there.
import test from 'node:test';
import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {validateProject} from '../dist/project.mjs';
import {makeComponent,format,pins} from '../dist/catalog.mjs';
import {samplingPlan} from '../dist/sampling.mjs';
import {calculateTimed,answerTimed,stagesOf,TimedTrace,wholeCapture,movedParts,actionProblem,valueBefore,marksOf} from '../dist/timed-run.mjs';
import {TimedPanel} from '../dist/timed-panel.mjs';
import {cableReadings} from '../dist/cable-ui.mjs';
import {editor} from './assistant-fixture.mjs';
import {topology as topologyOf} from '../dist/engine.mjs';
import {validateProperty} from '../dist/project.mjs';
import {acAnalysis,noiseAnalysis,thevenin} from '../dist/analysis.mjs';
import {designReview} from '../dist/design-rules.mjs';
import {measureStress} from '../dist/stress.mjs';
import {spectrum} from '../dist/measurements.mjs';
import {netlist} from '../dist/spice-export.mjs';
import {commandOled,drawOled,oledParts,oledView,wakeOled} from '../dist/oled-display.mjs';

import {importNetlist} from '../dist/spice-import.mjs';
import {importSchematic} from '../dist/kicad/schematic.mjs';
import {readValue} from '../dist/kicad/symbols.mjs';
import {readCopper} from '../dist/kicad/board.mjs';
import {wiresFromBoard} from '../dist/kicad/board-wires.mjs';
import {validateCopper} from '../dist/kicad/board.mjs';
import {twoPins,placed,sheet} from './kicad-fixture.mjs';
import {boardText,buckBoard} from './board-fixture.mjs';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {byType} from '../dist/catalog.mjs';
import {componentSignalLabel} from '../dist/scope.mjs';
import {curveOf,fitCurve} from '../dist/curves.mjs';
import {defaultCable} from '../dist/cables.mjs';
import {signalValues,resultView,anchorNode} from '../dist/net-ui.mjs';
import {Studio} from '../dist/studio.mjs';
import {AnalysisPanel} from '../dist/analysis-panel.mjs';
import {BoardPanel} from '../dist/board-panel.mjs';
import {BoardLink,BoardSession} from '../dist/board-link.mjs';
import {BoardField,LISTEN} from '../dist/kicad/board-field.mjs';
import {answer as boardAnswer} from '../dist/board-worker.mjs';

const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<=t*Math.max(1e-30,Math.abs(b)),`${a} != ${b}`);
const mk=parts=>validateProject(JSON.parse(JSON.stringify(buildProject({name:'x',parts}).project))),of=(p,ref)=>p.components.find(c=>c.ref===ref).id;
const R=(ref,value,a,b)=>({type:'resistor',ref,value,pins:[a,b]}),V=(value,more={})=>({type:'dc',ref:'V1',value,pins:['A','GND'],...more});
const options={semiconductors:'physical',timestep:'adaptive',integration:'gear2',faults:false,captureEvents:true};
const timed=(p,run)=>{const trace=new TimedTrace(),result=calculateTimed(p,{options,...run},{onPiece:piece=>trace.add(structuredClone(piece))});return wholeCapture(p,run.options||options,trace,result);};
const load=(r,id)=>r.series.map(s=>s.readings[id].voltage),most=list=>list.reduce((a,b)=>Math.max(a,b),-Infinity);

// ---- A chosen time, and what is moved during it ----
/** The tab without its drawing: a circuit, a duration and a worker that answers when it is told to. */
function tab(p,{duration=1,run=options}={}){
 const node=()=>({textContent:'',hidden:false,value:0,dataset:{},classList:{toggle(){}},querySelector:()=>node(),setAttribute(){},removeAttribute(){},focus(){},contains:()=>false}),nodes={},workers=[],shown=[],failed=[],said=[];
 const state={p,duration,actions:[]},input={...node(),value:format(duration,'s')};
 const createWorker=()=>{const w={ended:false,terminate(){this.ended=true;},postMessage(m){const sent=[];answerTimed(m,(d,l)=>sent.push(structuredClone(d,{transfer:l||[]})),()=>{});this.sent=sent;},hear(n=this.sent.length){for(const data of this.sent.splice(0,n))this.onmessage({data});}};workers.push(w);return w;};
 const panel=Object.assign(Object.create(TimedPanel.prototype),{createWorker,now:()=>0,job:null,spent:Infinity,said:null,drafts:new Map(),element:node(),form:{duration:input},list:node(),q:s=>nodes[s]??=node(),render(){},owner:p.id,
  api:{project:()=>state.p,duration:()=>state.duration,setDuration:v=>{state.duration=v;},steps:()=>400,options:()=>run,selected:()=>null,save:actions=>{state.p={...state.p,simulation:{actions}};},begin(){},progress(){},state(){},see(){},notify:t=>said.push(t),failed:e=>failed.push(e.message),show:(r,{note})=>shown.push({r,note})}});
 return {panel,state,input,workers,shown,failed,said};
}
const later=()=>new Promise(r=>setTimeout(r,0));
const board=(value=1)=>mk([V(value),R('R1',1000,'A','GND')]),step=(p,at,value,more={})=>({at,component:of(p,'V1'),property:'value',value,...more});

test('185, 186 y 187 · las acciones de un asistente: hasta 200, las guardadas se respetan y un pedido rechazado no toca nada',async()=>{
 const {run,refuse,state}=editor(null,s=>({replace:p=>{s.project=p;},simulateTimed:async({duration,steps,actions,keep})=>{if(!keep)s.project.simulation={...s.project.simulation,actions};asked.push({duration,actions,keep});return timed(s.project,{duration,steps:2000,actions});}})),asked=[];
 await run('project.build',{name:'x',parts:[V(1),R('R1',1000,'A','GND')]});const final=async args=>(await run('simulation.run',{duration:1,signals:['V(A)'],...args})).signals[0].final;
 assert.match(await refuse('simulation.run',{duration:1,actions:Array.from({length:201},(_,i)=>({at:(i+1)*.004,ref:'V1',value:2}))}),/hasta 200 acciones, y mandaste 201/);assert.equal(asked.length,0);
 near(await final({actions:[{at:.804,ref:'V1',value:7}]}),7);near(await final({}),7);assert.equal(asked.at(-1).keep,true);near(await final({duration:12}),7);assert.equal(state.project.simulation.actions.length,1);
 near(await final({actions:'none'}),1);near(await final({duration:.5}),1);near(await final({duration:12,actions:'none'}),1);assert.equal(state.project.simulation.actions.length,1,'simular sin ellas no las borra');
 const count=asked.length,kept=JSON.stringify(state.project.simulation);for(const bad of [{wait:-1},{from:.9,to:.4},{from:2},{refs:['R9']}])await refuse('simulation.run',{duration:1,actions:[{ref:'V1',at:.01,value:9}],...bad});
 assert.equal(asked.length,count);assert.equal(JSON.stringify(state.project.simulation),kept);
 near(await final({actions:[]}),1);assert.deepEqual(state.project.simulation.actions,[]);
});
test('213 · las muestras alcanzan para la frecuencia que se programa',()=>{
 const p=mk([{type:'ac',ref:'V1',value:1,frequency:1,pins:['A','GND']},R('R1',1000,'A','GND')]),actions=[{at:.5,component:of(p,'V1'),property:'frequency',value:2000}],plan=samplingPlan(p,{duration:1,steps:400,long:true,also:movedParts(p,actions)});
 assert.equal(plan.steps,64000);const r=timed(p,{duration:1,steps:plan.steps,actions}),id=of(p,'R1');near(most(r.series.filter(s=>s.time>.6).map(s=>s.readings[id].voltage)),1,.01);
 assert.match(samplingPlan(p,{duration:100,long:true,also:movedParts(p,actions)}).resolutionWarning,/más rápidas/);
});
test('214 · un pulso corto en una captura larga se calcula, y su zoom tiene muestras',()=>{
 const p=board(),id=of(p,'R1'),pulse=[step(p,.5,5),step(p,.5000005,1)];for(const duration of [1,3600])near(most(load(timed(p,{duration,steps:2000,actions:pulse}),id)),5);
 const actions=[pulse[0]],window={duration:3600,steps:3000,samples:2000,actions,start:.4999999,end:.5000001};assert.deepEqual(stagesOf(p,window).map(s=>s.steps),[1500,1500]);
 const way=timed(p,{...window,start:0,end:window.start,steps:10}),near2=timed(p,{...window,state:way.state});assert.deepEqual([near2.series[0],near2.series.at(-1)].map(s=>Math.round(s.readings[id].voltage)),[1,5]);
});
test('215 y 216 · la duración se conserva con todas sus cifras, y una acción nueva siempre cabe',()=>{
 const {panel,state,input,said}=tab(board(),{duration:.02});input.value='1.00049';assert.ok(panel.takeDuration());assert.equal(input.value,'1 s');assert.ok(panel.takeDuration());assert.equal(state.duration,1.00049);
 state.duration=1;panel.list.querySelector=()=>null;for(let i=0;i<40;i++)panel.add(of(state.p,'V1'));const {actions}=panel;assert.ok(actions.length>=12);assert.ok(actions.every((a,i)=>a.at<1&&(!i||a.at>actions[i-1].at)));assert.equal(actionProblem(state.p,actions.at(-1),1),'');assert.match(said.at(-1),/casi al final/);
});
test('217, 218 y 219 · otro proyecto, otras acciones u otro pedido en medio de un cálculo',async()=>{
 const a=board(),t=tab(a);t.panel.api.save([step(a,.5,5)]);t.panel.start();t.state.p={...structuredClone(a),id:'otro'};t.panel.refresh();clearTimeout(t.panel.pending);await later();assert.equal(t.panel.running,false);assert.equal(t.shown.length,0);assert.ok(t.workers[0].ended);assert.match(t.failed[0],/otro proyecto/);
 const u=tab(a);u.panel.api.save([step(a,.5,5)]);u.panel.start();u.panel.edit(l=>[{...l[0],value:9}]);u.workers[0].hear();await later();assert.match(u.shown[0].note,/con las acciones de antes de tus cambios/);u.panel.edit(l=>l);assert.match(u.panel.said.text,/es de antes/);
 const w=tab(a);w.panel.start();w.panel.cancel();w.panel.edit(()=>[step(a,.5,9)]);const answer=w.panel.run();assert.equal(w.workers.length,2);w.workers[1].hear();near((await answer).series.at(-1).readings[of(a,'R1')].voltage,9);assert.deepEqual(w.failed,[]);assert.equal(w.panel.running,false);
});
test('220 · detener cuenta las muestras que hay',async()=>{
 const p=board(),t=tab(p);t.panel.api.save(Array.from({length:50},(_,i)=>step(p,(i+1)*1e-5,i%2?1:2)));t.panel.start();t.workers[0].hear(1);t.panel.stop();await later();const {r}=t.shown[0];assert.equal(r.steps,r.series.filter(s=>!s.event&&!s.edge).length-1);assert.ok(r.steps>=54);assert.equal(r.stopped,true);
});
/** 12 V over 6 Ω, with a cable of 1 m and 0,05 mm² to go and an ideal one to come back. */
function cabled(){
 const at=(type,ref,x,more)=>({...makeComponent(type,x,200,[]),id:ref,ref,rotation:90,...more}),V1=at('dc','V1',200,{value:12}),R1=at('resistor','R1',400,{value:6});
 return validateProject({version:1,id:'cables',name:'x',components:[V1,R1,{...makeComponent('ground',200,280,[]),id:'G1',ref:'G1'}],wires:[{id:'ida',points:[{x:200,y:150},{x:400,y:150}],cable:{length:1,section:.05,kind:0,fast:0}},{id:'vuelta',points:[{x:200,y:250},{x:400,y:250}]}]});
}
test('221 y 222 · lo detenido trae los avisos, las corrientes de los cables y los nodos del motor',async()=>{
 for(const cables of ['drawn','ideal','all']){
  const p=cabled(),run={...options,cables},t=tab(p,{run});t.panel.start();t.workers[0].hear(1);t.panel.stop();await later();
  const {r}=t.shown[0],whole=simulate(p,{...run,mode:'transient',duration:r.duration,steps:r.steps,compactCapture:true});assert.deepEqual(r.topology.cp,whole.topology.cp,cables);assert.deepEqual(r.warnings,whole.warnings,cables);
  for(const id of ['ida','vuelta'])near(r.wireEffects[id].current,whole.wireEffects[id].current,1e-6);if(cables==='drawn'){assert.match(r.warnings[0],/1[.,]89 A eficaces superan/);near(r.wireEffects.vuelta.current,1.88976,1e-3);}
 }
 const loose=mk([V(5),R('R1',1000,'A','GND')]);loose.components=loose.components.filter(c=>c.type!=='ground'&&c.type!=='netlabel');const t=tab(loose);t.panel.start();t.workers[0].hear(1);t.panel.stop();await later();assert.match(t.shown[0].r.warnings.join(),/Referencia automática/);
});
test('223 · la sobrecarga de un cable es la de toda la captura en el dibujo, en el inspector y en el aviso',()=>{
 const p=cabled(),off=at=>[{at,component:'V1',property:'value',value:0}],r=timed(p,{duration:1,steps:2000,actions:off(.5)}),wire=p.wires[0];
 assert.equal(r.wireEffects.ida.overloaded,true);near(r.wireEffects.ida.rms,1.336,.01);assert.match(r.warnings.join(),/Cable 1: 1[.,]34 A/);assert.equal(r.warnings.filter(w=>/Cable 1/.test(w)).length,1);assert.match(cableReadings(wire,r),/1[.,]34 A/);
 // One that carried too much only at the beginning says when.
 const brief=timed(p,{duration:1,steps:2000,actions:off(.02)});assert.equal(brief.wireEffects.ida.overloaded,false);assert.match(brief.warnings.join(),/Cable 1, de 0 s a 20 ms: 1[.,]89 A/);
});
test('224 · «De» muestra dónde está lo que se interrumpe a mitad de camino',()=>{
 const p=board(),list=[step(p,.1,11,{over:.8}),step(p,.5,2,{over:.1}),step(p,.8,3)];near(valueBefore(p,list,1),6);near(valueBefore(p,list,2),2);assert.equal(valueBefore(p,[...list].reverse(),1),valueBefore(p,list,1));
});
test('225 · una llave o un pulsador solo admiten sus estados, y el alto de una entrada lógica es el de su tensión',()=>{
 const p=mk([V(5),{type:'switch',ref:'S1',value:0,pins:['A','B']},R('R1',1000,'B','GND'),{type:'button',ref:'S2',value:0,pins:['A','C']},R('R2',1000,'C','GND'),{type:'logic',ref:'L1',value:5,pins:['GND','D']},R('R3',1000,'D','GND')]),ask=(ref,value,more={})=>actionProblem(p,{at:.5,component:of(p,ref),property:'value',value,...more},1);
 for(const ref of ['S1','S2']){assert.equal(ask(ref,1),'');for(const v of [.5,3.25,-1])assert.match(ask(ref,v),/Usá uno de sus estados: 0 \(.+\), 1 \(.+\)\./);assert.notEqual(ask(ref,1,{from:.5}),'');}
 const actions=[{at:.3,component:of(p,'L1'),property:'value',value:0},{at:.6,component:of(p,'L1'),property:'value',value:1}],r=timed(p,{duration:1,steps:2000,actions});near(r.series.at(-1).readings[of(p,'R3')].voltage,5);assert.equal(marksOf(p,actions)[1].label,'L1 1 (alto)');
});
test('228 · una sola muestra entre from y to cuenta',async()=>{
 const {run}=editor(null);await run('project.build',{name:'x',parts:[{type:'pwl',ref:'V1',points:'0 0\n0.499 0\n0.5 10\n0.501 0\n1 0',pins:['A','GND']},R('R1',1000,'A','GND')]});
 const r=await run('simulation.run',{duration:1,steps:1000,signals:['V(A)'],refs:['R1'],points:3,from:.49988,to:.50012});assert.deepEqual(r.signals[0].values,[8.8,10,8.8]);near(r.signals[0].max,10);near(r.parts[0].peakVoltage,10);near(r.parts[0].meanPower,.0885,.01);
});

// ---- Models and analyses ----
const dc=(p,more={})=>simulate(p,{mode:'dc',faults:false,...more}),transient=(p,duration,steps,more={})=>simulate(p,{mode:'transient',duration,steps,faults:false,...more});
const volts=(r,p,ref)=>r.readings[of(p,ref)].voltage,amps=(r,p,ref)=>r.readings[of(p,ref)].current,dcv=(ref,value,a,b='GND')=>({type:'dc',ref,value,pins:[a,b]});
const levels=[{semiconductors:'ideal'},{semiconductors:'physical'}];

test('226 · en continua el módulo reductor tampoco absorbe corriente ni pasa sus límites',()=>{
 const build=(input,top,load,back)=>mk([dcv('V1',input,'IN'),{type:'buckmodule',ref:'U1',pins:['IN','GND','OUT','GND','FB']},R('R1',top,'OUT','FB'),R('R2',1000,'FB','GND'),{...R('RL',load,'OUT','GND'),ratings:{maxPower:500}},...(back?[dcv('V2',back,'B'),R('R3',.1,'B','OUT')]:[])]);
 const at=(...a)=>{const p=build(...a),r=dc(p);return {v:volts(r,p,'RL'),i:r.readings[of(p,'U1')].meta.outputCurrent};};
 const back=at(24,3000,5,5.2);near(back.v,5.097914,1e-4);assert.ok(back.i>=0&&back.i<1e-6,'absorbe '+back.i);
 const over=at(24,3000,.82);near(over.i,6,1e-4);near(over.v,4.92,1e-3);
 const low=at(8.2,5000,5);assert.ok(low.v<=7.4&&low.v>7.2,'sale con '+low.v);near(at(24,3000,5).v,5,.002);
});
test('227 · la OLED consume por los puntos que se ven',()=>{
 const {oled}=oledParts(()=>()=>{},()=>()=>{}),c={type:'oled',size:1,value:3.3},say=(o,...bytes)=>bytes.reduce(commandOled,o),lit=o=>oled.meta({oled:o},c).lit;
 for(const [page,normal]of [[0xb5,0],[0xb1,.25]])for(const [mode,expected]of [[0xa6,normal],[0xa7,1-normal]]){
  let o=say(wakeOled(),0x8d,0x14,0xaf,0xa1,0xc8,0xa8,0x1f,page,0,0x10,mode);for(let i=0;i<128;i++)o=drawOled(o,255);
  const seen=oledView(o,c);let n=0;for(let y=0;y<32;y++)for(let x=0;x<128;x++)n+=seen(x,y)?1:0;assert.equal(n/4096,expected);near(lit(o),expected);
 }
});
test('229, 230 y 231 · TL431, Darlington y LM393 solo toman corriente',()=>{
 for(const level of levels){
  const ref=mk([dcv('V1',5,'A'),R('R1',1000,'A','K'),dcv('V2',3.5,'REF'),{type:'tl431',ref:'U1',pins:['K','REF','GND']}]);for(const r of [dc(ref,level),transient(ref,.001,20,level)]){const v=volts(r,ref,'U1');assert.ok(v>1.5&&v<2.6,'cátodo en '+v);}
  const dead=mk([R('R1',1000,'GND','K'),dcv('V2',3.5,'REF'),{type:'tl431',ref:'U1',pins:['K','REF','GND']}]);assert.ok(Math.abs(volts(dc(dead,level),dead,'U1'))<1e-3);
  const shunt=mk([dcv('V1',12,'A'),R('R1',1000,'A','K'),{type:'tl431',ref:'U1',pins:['K','K','GND']}]);near(volts(dc(shunt,level),shunt,'U1'),2.495,1e-3);
  const q=mk([R('RC',100,'C','GND'),dcv('V1',5,'A'),R('RB',1000,'A','B'),{type:'darlington',ref:'Q1',pins:['C','B','E']},R('RE',.001,'E','GND')]);for(const r of [dc(q,level),transient(q,.001,20,level)])assert.ok(Math.abs(volts(r,q,'RC'))<1e-3,'colector en '+volts(r,q,'RC'));
  const fed=mk([dcv('V2',12,'VCC'),R('RC',100,'VCC','C'),dcv('V1',5,'A'),R('RB',1000,'A','B'),{type:'darlington',ref:'Q1',pins:['C','B','GND']}]);near(volts(dc(fed,level),fed,'RC'),12-.9552,2e-3);
  const cmp=pull=>mk([dcv('V1',2,'M'),{type:'lm393',ref:'U1',pins:['GND','M','GND','OUT']},R('RL',100,'OUT',pull?'VCC':'GND'),...(pull?[dcv('V2',5,'VCC')]:[])]);
  const alone=cmp(false),pulled=cmp(true);assert.ok(Math.abs(volts(dc(alone,level),alone,'U1'))<1e-6);near(volts(dc(pulled,level),pulled,'U1'),.2+4.8*20/120,1e-3);
 }
});
test('232 y 233 · temperaturas bajo cero, y umbrales en su orden',()=>{
 for(const [type,least]of [['ds18b20',-55],['dht',-40],['i2ctemp',-55],['si7021',-40],['mpu6050',-40],['rtc',-40]]){
  const c=makeComponent(type,0,0,[]);for(const value of [0,-10,least,25])validateProperty(c,'value',value);assert.throws(()=>validateProperty(c,'value',least-1),/mide desde −/);
 }
 const refused=(type,key,value,why)=>assert.throws(()=>validateProperty(makeComponent(type,0,0,[]),key,value),why,type);
 refused('hc132','highThreshold',.2,/umbral superior/);refused('relay2','dropout',.9,/liberación/);for(const type of ['uc3842','tl494','sg3525'])refused(type,'offVoltage',40,/tensión de corte/);
});
test('242 · una pieza dañada no deja pasar corriente por su capacidad',()=>{
 const p=mk([{type:'pulse',ref:'V1',value:20,frequency:10000,duty:.5,pins:['A','GND']},R('R1',10,'A','B'),{type:'diode',ref:'D1',junctionCapacitance:1e-8,pins:['B','GND'],ratings:{thermalTime:1e-5,maxPower:.5,maxCurrent:.1}}]),r=simulate(p,{mode:'transient',duration:.0005,steps:500,semiconductors:'physical',faults:true}),d=of(p,'D1'),after=r.series.filter((s,i)=>i&&r.series[i-1].readings[d].effect?.failed);
 assert.ok(after.length>50);for(const s of after)assert.ok(Math.abs(s.readings[d].current-s.readings[of(p,'R1')].current)<1e-6);
});
const drop=(p,ref)=>({kind:'drop',component:of(p,ref),label:ref,unit:'V'}),net=(p,ref,terminal)=>({kind:'node',component:of(p,ref),terminal,label:ref,unit:'V'}),curve=(r,panel=0)=>r.panels[panel].traces[0].y;
test('243 · el ruido de un potenciómetro en un extremo es el de su resistencia real',()=>{
 const p=mk([dcv('V1',5,'A'),{type:'pot',ref:'RV1',value:1e5,position:0,pins:['A','GND','W']},{type:'ac',ref:'V2',value:1,pins:['C','GND']},R('R1',1e9,'C','W')]);
 const r=noiseAnalysis(p,{source:of(p,'V2'),start:100,stop:1000,points:3,output:net(p,'RV1',2)});near(curve(r)[0],Math.sqrt(4*1.380649e-23*300.15*99.9),.01);
});
test('244 y 245 · un LED al revés se avisa, y un operacional ideal muestra su salida',()=>{
 for(const level of levels){const p=mk([dcv('V1',9,'A'),R('R1',470,'A','B'),{type:'led',ref:'D1',pins:['GND','B']}]);assert.match(JSON.stringify(designReview(p,{readings:dc(p,level).readings})),/D1 está en inversa/);}
 const p=mk([{type:'ac',ref:'V1',value:1,frequency:1000,pins:['A','GND']},{type:'opamp',ref:'U1',pins:['A','O','O']},R('R1',1000,'O','GND')]),m=measureStress(p,transient(p,.005,200)).get(of(p,'U1'));near(m.across.peak,1,.02);near(m.across.rms,.7071,.03);assert.ok(m.slope>5500);near(m.voltageRhythm.frequency,1000,.02);
});
test('276 · el pico de un tono sin vecinos no se dispara',()=>{
 const count=32768,times=Array.from({length:count},(_,i)=>i/count);
 for(const extra of [0,.001,.03]){const {peak}=spectrum(times,times.map(t=>Math.cos(2*Math.PI*8192*t)+extra*Math.cos(2*Math.PI*8191*t)),{window:'rect',removeDC:true});near(peak.amplitude,1,.02);near(peak.frequency,8192,1e-4);}
});
test('277 y 281 · operacional sin resistencia de salida, y la fase de una fuente lógica',()=>{
 const p=mk([dcv('V1',12,'P'),dcv('V2',-12,'N'),{type:'ac',ref:'V3',value:1,pins:['A','GND']},{type:'opampsupply',ref:'U1',pins:['A','O','P','N','O']},R('R1',1000,'O','GND')]);delete p.components.find(c=>c.ref==='U1').outputResistance;
 const r=acAnalysis(p,{source:of(p,'V3'),start:100,stop:1e4,points:3,outputs:[net(p,'R1',0)]});assert.ok(Math.abs(curve(r)[0])<1e-3);
 const q=mk([{type:'logic',ref:'U1',value:5,pins:['GND','OUT']},R('R1',1000,'OUT','GND')]),a=acAnalysis(q,{source:of(q,'U1'),start:10,stop:1000,points:3,outputs:[drop(q,'U1')]});assert.ok(Math.abs(curve(a,1)[0])<1e-6);
});
test('278 · detrás de un transformador que flota, los análisis dan lo mismo que con su masa unida',()=>{
 const build=tied=>mk([{type:'ac',ref:'V1',value:1,frequency:1000,pins:['A','GND']},{type:'transformer',ref:'T1',value:1,primaryInductance:1,windingResistance:1,coupling:.999,pins:['A','GND','S','M']},R('Rload',100,'S','M'),dcv('V2',24,'P','M'),R('R4',1e-4,'P','C'),{type:'npn',ref:'Q1',pins:['C','B','E']},R('R1',10,'C','B'),{type:'zener',ref:'D1',value:12,pins:['M','B']},R('R2',.01,'E','F'),R('RL',.1,'F','M'),...(tied?[R('R5',1000,'M','GND')]:[])]);
 const simulation={semiconductors:'physical'},all=[true,false].map(tied=>{const p=build(tied),id=of(p,'Rload'),source=of(p,'V1'),r=acAnalysis(p,{source,start:1000,stop:2000,points:2,outputs:[drop(p,'Rload')],simulation}),t=thevenin(p,{positive:{component:id,terminal:0},negative:{component:id,terminal:1},simulation}),n=noiseAnalysis(p,{source,start:1000,stop:2000,points:2,output:drop(p,'Rload'),simulation});return {p,r,t,n};});
 assert.ok(simulate(all[1].p,{...simulation,mode:'dc',faults:false,linearize:true}).linearization.islands,'la prueba tiene que pasar por ahí');
 const [a,b]=all;near(curve(a.r)[0],-.25,.05);near(curve(b.r)[0],curve(a.r)[0],1e-3);near(b.t.resistance,.9901,1e-3);near(b.t.resistance,a.t.resistance,1e-4);assert.ok(curve(a.n)[0]>0);near(curve(b.n)[0],curve(a.n)[0],1e-3);
});
test('279 · un chip apagado o alimentado al revés no es un cortocircuito',()=>{
 for(const level of levels){
  const p=mk([dcv('V1',-5,'IN'),{type:'regulator',ref:'U1',quiescentCurrent:.005,pins:['IN','OUT','GND']},R('RL',1000,'OUT','GND')]);assert.ok(Math.abs(amps(dc(p,level),p,'V1'))<1e-3);
  for(const v of [5,.005,-5]){const q=mk([dcv('V1',v,'IN'),{type:'buckreg',ref:'U1',value:1.23,quiescentCurrent:.003,pins:['IN','GND','GND','SW','GND']},R('RL',1000,'SW','GND')]);assert.ok(Math.abs(amps(dc(q,level),q,'V1'))<1e-6,`${v} V: ${amps(dc(q,level),q,'V1')}`);}
 }
});
test('280 · en continua un reductor sin llave a masa no absorbe, y respeta su corriente',()=>{
 const build=(load,back,more={})=>mk([dcv('V1',12,'IN'),{type:'buckreg',ref:'U1',value:1.23,maxCurrent:3,switchResistance:.1,synchronous:0,pins:['IN','IN','GND','SW','FB'],...more},{type:'schottky',ref:'D1',pins:['GND','SW']},{type:'inductor',ref:'L1',value:4.7e-5,windingResistance:.05,pins:['SW','OUT']},{type:'capacitor',ref:'C1',value:1e-4,pins:['OUT','GND']},R('R1',3065,'OUT','FB'),R('R2',1000,'FB','GND'),R('RL',load,'OUT','GND'),...(back?[dcv('V2',back,'B'),R('R3',.1,'B','OUT')]:[])]);
 for(const level of levels){
  const a=build(1000,5.5),r=dc(a,level);assert.ok(Math.abs(amps(r,a,'U1'))<1e-5,'absorbe '+amps(r,a,'U1'));near(volts(r,a,'RL'),5.5,1e-3);
  const b=build(.5),s=dc(b,level);near(Math.abs(amps(s,b,'U1')),3,1e-3);near(volts(s,b,'RL'),1.5,2e-3);const c=build(5);near(volts(dc(c,level),c,'RL'),5,.006);
  const d=build(1000,5.5,{synchronous:1});assert.ok(volts(dc(d,level),d,'RL')<5.2,'con llave a masa sí la baja');
 }
});
test('282 · la netlist simula lo mismo que el proyecto aunque no diga cómo',()=>{
 const p=board();delete p.simulation;assert.match(netlist(p),/\n\.tran 0\.00005 0\.02 /);assert.match(netlist({...p,simulation:{duration:.005}}),/\n\.tran \S+ 0\.005 /);assert.match(netlist({...p,simulation:{mode:'dc'}}),/\n\.op\n/);
});

// ---- KiCad ----
const leg=(name,number,x,y,type='passive')=>`(pin ${type} line (at ${x} ${y} 0) (length 2.54) (name "${name}") (number "${number}"))`,legs=names=>names.map((n,i)=>leg(n,i+1,i<names.length/2?-7.62:7.62,(i%Math.ceil(names.length/2))*5.08)).join('');
const drawn=(id,ref,names,about='')=>names?`(symbol "${id}" (property "Reference" "${ref}" (at 0 0 0)) (property "Value" "${ref}" (at 0 0 0)) (property "Description" "${about}" (at 0 0 0)) (symbol "${id.split(':').pop()}_1_1" ${legs(names)}))`:twoPins(id,ref);
const imported=(id,ref,value,names,about,more='')=>importSchematic([{name:'r.kicad_sch',text:sheet(placed(id,ref,100,100,{value})+more,drawn(id,ref.replace(/\d+$/,''),names,about))}],'demo');
const open=(...args)=>{const {warnings,summary,...p}=imported(...args);return {...validateProject(JSON.parse(JSON.stringify(p))).components.find(c=>c.ref===args[1]),said:warnings.join('\n')};};

test('188 · una fuente propia toma la tensión que entrega y no la de la red',()=>{
 const pins=['L','N','+V','-V'],psu=value=>open('Mia:Fuente','PS1',value,pins);
 for(const value of ['230V AC a 12V DC 30W','12V DC 30W','230V a 12V 30W','100-240VAC 12V 30W','12V 30W','100-240V 12V 30W','230V → 12V 30W']){const c=psu(value);assert.equal(c.type,'acdc');near(c.value,12);near(c.maxCurrent,2.5);assert.doesNotMatch(c.said,/No se pudo leer/);}
 const unclear=psu('230V 12V 30W');assert.match(unclear.said,/No se pudo leer el valor[^\n]*PS1/);assert.equal(unclear.value,12);
});
test('189 y 190 · los transformadores, con dos secundarios iguales o con sus unidades',()=>{
 for(const value of ['230V:2×12V 30VA','230V:2x12V 30VA','230V:12V 30VA']){const c=open('Device:Transformer_1P_2S','T1',value,['AA','AB','SA','SB','SC','SD']);near(c.value,230/12);near(c.ratio2,230/12);near(c.ratings.maxCurrent,3);near(c.windingResistance,1.44);}
 for(const value of ['230V:12V 30VA','230:12 30VA']){const c=open('Device:Transformer_1P_1S','T1',value,['AA','AB','SA','SB']);assert.equal(c.type,'transformer');near(c.value,230/12);near(c.windingResistance,.72);assert.ok(c.ratings.maxPower>=10);assert.doesNotMatch(c.said,/No se pudo leer/);}
 assert.match(open('Device:Transformer_1P_1S','T1','Salida',['AA','AB','SA','SB']).said,/No se pudo leer/);
});
test('191 y 192 · los contactos descansan como dice su valor',()=>{
 for(const id of ['Switch:SW_SPST','Switch:SW_Push'])for(const [value,rest]of [['NC',1],['N.C.',1],['NC 80 °C',1],['NO',0]]){const c=open(id,'SW1',value);assert.match(c.type,/switch|button/,id+' '+value);assert.equal(c.value,rest,id+' '+value);}
 assert.equal(open('Device:R','R1','NC').type,'kicadpart');assert.equal(open('Switch:SW_SPST','SW1','DNP').type,'kicadpart');
 for(const [value,rest]of [['SPST normalmente abierto',0],['SPST NO',0],['SPST N.A.',0],['SPST NC',1],['SPST',1]]){const c=open('Mia:Micro','SW1',value);assert.equal(c.type,'switch');assert.equal(c.value,rest,value);}
});
test('193 y 194 · un fusible lento lo es en cualquier biblioteca, y con la T pegada',()=>{
 for(const id of ['Device:Fuse','Mia:Fusible'])for(const [value,time]of [['250 mA T',5],['T250mA',5],['250mAT',5],['T 250mA',5],['T0,25A',5],['250 mA F',undefined],['250mA',undefined]]){const c=open(id,'F1',value);assert.equal(c.type,'fuse');near(c.ratings.maxCurrent,.25);assert.equal(c.ratings.thermalTime,time,id+' '+value);}
 near(open('Device:Fuse','F1','1/4A').ratings.maxCurrent,.25);
});
test('195, 196 y 259 · los límites y los valores en sus otras grafías',()=>{
 for(const [value,power]of [['1k 125mW',.125],['1k 0.125W',.125],['1k 1/8W',.125],['1k 2 W',2]]){const c=open('Device:R','R1',value);near(c.value,1000);near(c.ratings.maxPower,power);}
 for(const [value,volts]of [['22uF 50VDC',50],['22uF/50V',50],['22u 6V3',6.3],['22u 6.3V',6.3],['22u 2kV',2000]]){const c=open('Device:C','C1',value);near(c.value,22e-6);near(c.ratings.maxVoltage,volts);}
 for(const id of ['Device:R_Potentiometer','Mia:Trimmer']){const c=open(id,'RV1','1k 2W',['1','2','3']);assert.equal(c.type,'pot');near(c.value,1000);near(c.ratings.maxPower,2);}
 for(const [text,kind,value]of [['1/10W 10k','resistor',1e4],['1/20W 4k7','resistor',4700],['2r2','resistor',2.2],['10r','resistor',10],['100nF-50V','capacitor',1e-7],['4k7-1%','resistor',4700]])near(readValue(text,kind),value);
 for(const text of ['BC547-10','2N7002-7','LM358-N'])assert.equal(readValue(text,'resistor'),null,text);
});
test('255 y 256 · resonador de tres patas y polaridad del amperímetro',()=>{
 assert.deepEqual(open('Device:Resonator','Y1','16MHz',['1','2','3']).padList,['1','3']);assert.deepEqual(open('Device:Ammeter_DC','M1','A',['-','+']).padList,['2','1']);
});
test('257 y 258 · reguladores de 12 y 15 V, y los que se habilitan en bajo',()=>{
 const reg=(name,about,on='ON/~{OFF}')=>open('Regulator_Switching:'+name,'U1',name,['VIN','OUT','GND','FB',on],about);
 for(const [name,volts]of [['LM2596S-12',12],['LM2576HVT-12',12],['LM2576HVT-15',15],['LM2596S-5',5],['LM2596S-3.3',3.3]]){const c=reg(name,`${volts}V 3A Step-Down Voltage Regulator, TO-263`);assert.equal(c.type,'buckreg');near(c.value,volts);assert.equal(c.activeLow,1);assert.equal(c.padList[1],'5');}
 assert.ok(!reg('LM2596S-5','5V 3A Step-Down Voltage Regulator','EN').activeLow);
 for(const [level,on]of [['GND',true],['IN',false]]){const p=mk([dcv('V1',12,'IN'),{type:'buckreg',ref:'U1',value:1.23,activeLow:1,pins:['IN',level,'GND','SW','FB']},{type:'inductor',ref:'L1',value:4.7e-5,pins:['SW','OUT']},R('R1',3065,'OUT','FB'),R('R2',1000,'FB','GND'),R('RL',50,'OUT','GND')]);const v=volts(dc(p),p,'RL');assert.ok(on?Math.abs(v-5)<.05:Math.abs(v)<.01,level+' '+v);}
});
test('260 · la temperatura del dibujo cuenta sola, y detrás de un comentario',()=>{
 const said=text=>imported('Device:R','R1','1k',null,'',`(text "${text}" (at 10 10 0))`).simulation;
 assert.equal(said('.temp 85').temperature,85);const both=said('* Simulación\\n.tran 10u 5m\\n.temp 60');assert.equal(both.temperature,60);near(both.duration,.005);assert.equal(said('Hola'),undefined);
});
test('304 · los arcos de un relleno y del borde de la placa',()=>{
 const b=readCopper(`(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user)) (net 0 "") (net 1 "GND") (gr_poly (pts (xy 0 0) (xy 50 0) (arc (start 50 0) (mid 52 2) (end 50 4)) (xy 0 4)) (layer "Edge.Cuts")) (zone (net 1) (net_name "GND") (layer "B.Cu") (filled_polygon (layer "B.Cu") (pts (xy 1 1) (xy 49 1) (arc (start 49 1) (mid 50 2) (end 49 3)) (xy 1 3)))))`);
 assert.ok(b.outline.flat().every(Number.isFinite)&&b.zones[0].points.flat().every(Number.isFinite));near(Math.max(...b.outline.map(s=>s[0])),52,1e-3);validateCopper(b);
});
test('308 · un plano y pistas finas en la misma red dan largos posibles',()=>{
 const spots=[['R1',10,10],['R2',110,10],['R3',10,210],['R4',210,10]];
 const build=thin=>boardText({parts:spots.map(([ref,x,y])=>[ref,x,y,0,[['1',0,0,1,1,'PWR']]]),tracks:[[10,10,110,10,25,'F.Cu','PWR'],[10,10,10,210,thin,'F.Cu','PWR'],[10,10,210,10,thin,'B.Cu','PWR']],vias:[[10,10,.8,.4,'PWR'],[210,10,.8,.4,'PWR']]});
 const parts=spots.map(([ref],i)=>({...makeComponent('resistor',100+i*200,100,[]),id:ref,ref,value:100,padList:['1','2'],rotation:90})),at=ref=>{const q=pins(parts.find(c=>c.id===ref))[0];return {x:q.x,y:q.y};};
 const chain=['R1','R3','R4','R2'],p=validateProject({version:1,id:'red',name:'Red',components:parts,wires:chain.slice(1).map((ref,i)=>{const a=at(chain[i]),b=at(ref),y=a.y-40-20*i;return {id:'w'+i,points:[a,{x:a.x,y},{x:b.x,y},b]};})});
 for(const thin of [.5,.08,.07]){const {project,report}=wiresFromBoard(p,readCopper(build(thin)));validateProject(project);assert.ok(report.wires>0);for(const {cable}of project.wires)if(cable)assert.ok(cable.length<1,`${thin} mm: ${cable.length} m`);}
});

// ---- SPICE ----
const deck=text=>{const r=importNetlist(text+'\n.end');return {...r,part:ref=>r.project.components.find(c=>c.ref===ref),at:(ref,pin=0)=>topologyOf(r.project).cp[r.project.components.find(c=>c.ref===ref).id][pin]};};
test('247 y 248 · parámetros que se llaman E y T',()=>{
 const a=deck('Param E\n.param E = 100n\nC1 in 0 {E}\nV1 in 0 DC 5');assert.deepEqual([a.skipped,a.notes],[[],[]]);near(a.part('C1').value,1e-7);
 const b=deck('Period\n.param T=1m\nB1 out 0 V=sin(2*pi*time/T)\nR1 out 0 1k\n.tran 10u 5m');assert.equal(b.part('B1').expression,'sin(2*pi*t/(0.001))');
});
test('249 · un elemento que no entra deja a la fuente que medía donde estaba',()=>{
 for(const [bad,out]of [['B1 out 0 V=I(V1)+V(a)+V(b)','B1'],['W1 x 0 V1 MW\n.model MW R(R=1)','W1']])for(const volts of [5,0]){
  const r=deck(`Rollback\nV1 in 0 DC ${volts}\nR1 in 0 1k\nV2 a 0 DC 1\nV3 b 0 DC 2\n${bad}`);assert.deepEqual(r.skipped,[out]);assert.equal(r.at('V1'),r.at('R1'));assert.equal(r.at('V1',1),-1);assert.equal(r.project.components.filter(c=>c.type!=='ground'&&c.type!=='netlabel').length,4);
 }
});
test('250, 251 y 252 · triángulos, repeticiones imposibles y tiempos relativos',()=>{
 const points=line=>deck(`Onda\n${line}\nR1 in 0 1k\n.tran 100u 20m`),v=points('V1 in 0 PULSE(-5 5 0 5m 5m 0 10m)').part('V1');assert.equal(v.points,'0 -5, 5m 5, 10m -5');assert.equal(v.repeat,1);
 for(const from of ['1m','2m']){const r=points(`V1 in 0 PWL(0 0 1m 5) r=${from}`);assert.deepEqual(r.skipped,[]);assert.match(r.notes.join(),/V1: pide repetirse/);assert.equal(r.part('V1').points,'0 0, 1m 5');}
 assert.equal(points('V1 in 0 PWL(1m 0 +1u 5 +10m 5 +1u 0)').part('V1').points,'1m 0, 1001u 5, 11001u 5, 11002u 0');
});
test('253 y 254 · un .tran largo guarda cómo empieza, y una resistencia de 0 Ω entra',()=>{
 const long=uic=>deck(`Largo\nV1 in 0 DC 5\nR1 in out 1k\nC1 out 0 100u IC=2\n.ic V(out)=4\n.tran 10m 20${uic}`),a=long(' uic');assert.equal(a.project.simulation.initialConditions,'zero');assert.equal(a.part('C1').ic,2);assert.ok(!a.part('C1').icHeld);assert.equal(long('').project.simulation.initialConditions,'op');
 const b=deck('Cero\nV1 a 0 DC 5\nR0 a b 0\nR1 b 0 1k');assert.deepEqual([b.skipped,b.notes],[[],[]]);near(b.part('R0').value,1e-6);near(dc(b.project).readings[b.part('R1').id].voltage,5);
});

// ---- The oscilloscope, the panels and the board ----
const appLine=start=>readFileSync(new URL('../dist/app.mjs',import.meta.url),'utf8').split(/\r?\n/).find(l=>l.startsWith(start));
test('274 · el nombre de una señal dice entre qué terminales mide el motor',()=>{
 const labelled=(type,expected,current)=>{const p={components:[{...makeComponent(type,0,0),id:'x',ref:'U1'}]};assert.equal(componentSignalLabel({id:'x',quantity:'voltage'},p),expected,type);if(current)assert.equal(componentSignalLabel({id:'x',quantity:'current'},p),current,type);};
 labelled('opampsupply','V(U1.5, REF)','I(U1.5)');labelled('pjfet','V(U1.1, U1.3)','I(U1.1)');labelled('regulatorneg','V(U1.2, U1.3)','I(U1.2)');labelled('cd4066','V(U1.1, U1.5)','I(U1.1)');
 // Against what the simulation gives, with a different voltage on each terminal.
 for(const type of ['opampsupply','pjfet','regulatorneg','cd4066','hc00','hc04','hc132','hc10','hc688','lm393','tl431','igbt','lm317','lm35','uln2003','hc138','hc595','cd4051','cd4052','cd4067','vcvs','inamp','wattmeter','rgbled','resnet','buckreg','acdc','ssr','jfet','npn','lm358'].filter(t=>byType[t])){
  const n=pins(makeComponent(type,0,0)).length;let held=0;
  // Some of these voltages, which nobody would put on a chip, have no solution: two that have one are enough.
  for(let k=0;k<8&&held<2;k++){
   const volts=[.7,3.3,-1.2,5,12,1.9,-4,2.6],parts=[{type,ref:'X1',pins:Array.from({length:n},(_,i)=>'N'+i)},...Array.from({length:n},(_,i)=>[{type:'dc',ref:'V'+(i+1),value:volts[(i*3+k*5)%8]*(1+.07*i+.03*k)*.4,pins:['S'+i,'GND']},{type:'resistor',ref:'R'+(i+1),value:100*(1+.3*i),pins:['S'+i,'N'+i]}]).flat()],p=buildProject({name:'x',parts}).project;let r;try{r=dc(p);}catch{continue;}const id=of(p,'X1'),got=r.readings[id],at=r.topology.cp[id].map(m=>m<0?0:r.series.at(-1).nodes[m]);
   const [,plus,minus]=/^V\(X1\.(\d+), (?:X1\.)?(\d+|REF)\)$/.exec(componentSignalLabel({id,quantity:'voltage'},p)),pin=/^I\(X1\.(\d+)\)$/.exec(componentSignalLabel({id,quantity:'current'},p))[1];
   assert.ok(Math.abs(at[plus-1]-(minus==='REF'?0:at[minus-1])-got.voltage)<1e-6,`${type}: V(${plus}, ${minus})`);assert.ok(Math.abs(Math.abs(got.terminalCurrents[pin-1])-Math.abs(got.current))<1e-9,`${type}: I(${pin})`);held++;
  }
  assert.equal(held,2,type);
 }
});
test('275 · la curva de un JFET de canal P va con la puerta positiva, como sus puntos',()=>{
 const c=makeComponent('pjfet',0,0),{x,y}=curveOf(c).panels[0].traces[0];assert.equal(x[0],0);near(x.at(-1),2.2);near(y[0],.005);assert.ok(y.every((v,i)=>!i||v<=y[i-1]));
 const {points}=fitCurve(c,[[0,.005],[1,.00125]]);assert.ok(JSON.stringify(points).includes('0.00125'));near(y[x.findIndex(v=>v>=1)],.005*(1-x.find(v=>v>=1)/2)**2);
 const n=curveOf(makeComponent('jfet',0,0)).panels[0].traces[0].x;assert.ok(Math.min(...n)<-2&&Math.max(...n)<=0);
});
test('284 y 285 · con cables ideales o todos reales, un cable y las redes se siguen midiendo',()=>{
 const p=mk([V(5),R('R1',1000,'A','OUT'),R('R2',1000,'OUT','GND')]),top=topologyOf(p),view=topologyOf(p).cp[of(p,'R2')][0],wire=p.wires.find(w=>top.index(w.points[0])===view)||p.wires[0];wire.cable={...defaultCable};
 const signal={kind:'voltage',positive:{kind:'terminal',componentId:of(p,'R2'),terminal:0},negative:{kind:'reference'}},onWire={...signal,positive:{kind:'wire',wireId:wire.id}};
 for(const cables of ['drawn','ideal','all']){
  const r=simulate(p,{mode:'transient',duration:1e-3,steps:10,faults:false,cables});for(const s of [signal,onWire]){const values=signalValues(s,p,r);assert.ok(values,cables);near(values.at(-1),2.5,1e-3);}
  const seen=resultView(p,r);near(r.series.at(-1).nodes[anchorNode(signal.positive,seen)],2.5,1e-3);assert.match(cableReadings(wire,r),cables==='ideal'?/tomó este cable como ideal/:/Corriente eficaz/);
 }
 // The result of another circuit still has nothing to say about this one.
 const other=mk([V(5),R('R1',1000,'A','B'),R('R2',1000,'B','C'),R('R3',1000,'C','GND')]);assert.equal(signalValues(signal,p,simulate(other,{mode:'dc'})),null);
});
test('286 y 287 · medir en B lo muestra, y copiar una pieza reemplaza lo copiado antes',()=>{
 const fields={'channel-b':{value:'',options:[{value:'r'}]},'channel-b-off':{checked:true},'quantity-b':{},'measure-channel':{},'scope-toggle':{setAttribute(){}}},nothing=()=>{};
 vm.runInContext(appLine('function assignChannel(')+";assignChannel('B','r');",vm.createContext({renderChannels:nothing,choiceSignal:()=>null,$:id=>fields[id],document:{querySelector:nothing},animatePanels:nothing,drawScope:nothing,persist:nothing}));assert.equal(fields['channel-b-off'].checked,false);assert.equal(fields['channel-b'].value,'r');
 const box={structuredClone,toast:nothing,$:()=>({}),project:{components:[{id:'a',ref:'R1'}]},selected:'a',copiedComponent:null,circuitlabStudio:{clip:{components:[1,2]}}};vm.runInContext(appLine('function copySelected(')+';copySelected();',vm.createContext(box));assert.equal(box.copiedComponent.ref,'R1');assert.equal(box.circuitlabStudio.clip,null);
});
test('288 · lo que ya no está en el circuito deja de estar seleccionado',()=>{
 const p={components:[{id:'a'},{id:'b'}],wires:[{id:'w'}]},studio=ids=>Object.assign(Object.create(Studio.prototype),{api:{project:()=>p},group:new Set(ids)}),left=ids=>{const s=studio(ids);s.keepGroup();return [...s.group];};
 assert.deepEqual(left(['a','w']),['a','w']);assert.deepEqual(left(['a','w','gone']),['a','w']);assert.deepEqual(left(['a','gone']),[]);assert.deepEqual(left(['x','y']),[]);
});
test('289 · en las ondas el zoom se centra donde se apuntó',async()=>{
 const line={frequency:1e8,level:30,from:0},frame={x0:0,y0:0,x1:60,y1:40},centre=async zoom=>{let box;const panel=Object.assign(Object.create(BoardPanel.prototype),{session:{known:{emission:{lines:[line]}}},form:{wave:'',range:'3',edge:'5n'},fields(){},canvas:{clientWidth:600,clientHeight:300},zoom,field({area}){({box}=area(frame));return null;}});await panel.ondas({layers:[{depth:0}]},()=>true);return [(box.x0+box.x1)/2,(box.y0+box.y1)/2];};
 const at=async(zoom,x,y)=>{const [a,b]=await centre(zoom);near(a,x);near(b,y);};await at(null,.03,.02);await at({k:2,x:30,y:20},.03,.02);await at({k:2,x:100,y:-50},.1,-.05);
});
test('290 · el formulario de análisis suelta lo que ya no está en el circuito',()=>{
 let p=mk([{type:'pulse',ref:'V1',value:5,pins:['A','GND']},R('R1',1000,'A','B'),R('R2',1000,'B','GND')]);const r1=of(p,'R1'),panel=Object.assign(Object.create(AnalysisPanel.prototype),{project:()=>p,simulation:()=>({}),tab:'dc',selected:null,result:null,form:{secondTarget:r1+'|value',nodeNegative:r1+'|0',exclude:r1,subType:'ac'},formElement:{}});
 panel.renderForm();assert.equal(panel.form.secondTarget,r1+'|value');assert.equal(panel.form.exclude,'');panel.form.exclude=r1;panel.form.nodeNegative=r1+'|0';
 // A pulse is not a stimulus, in the form and in the analysis of each run.
 assert.equal(panel.form.source,'');assert.doesNotMatch(panel.subAnalysis(),/V1 ·/);
 p=mk([V(5),R('R9',1000,'A','B'),R('R8',1000,'B','GND')]);panel.renderForm();assert.deepEqual([panel.form.secondTarget,panel.form.nodeNegative,panel.form.exclude],['','','']);assert.doesNotMatch(panel.formElement.innerHTML,/secondStart/);
});
test('305 · las corrientes de dos ventanas que empiezan juntas no se confunden',()=>{
 const {project,text}=buckBoard(),make=()=>{const f=new BoardField({board:readCopper(text),project}),times=Float64Array.from({length:1001},(_,i)=>i*1e-7);f.use({times,flows:f.links.terminals.map(()=>Float64Array.from(times,t=>t<11e-6?Math.sin(4e5*t):0))});return f;},f=make(),clean=make(),short=[0,LISTEN];
 const whole=f.phasors(1e5,[0,1e-4])[0],part=f.phasors(1e5,short)[0];clean.known.clear();assert.deepEqual([...part],[...clean.phasors(1e5,short)[0]]);assert.notDeepEqual([...whole],[...part]);assert.equal(f.phasors(1e5,short)[0],part);
});
test('306 · la placa se vuelve a pedir si falló, y dos pedidos juntos esperan lo mismo',async()=>{
 const {project}=buckBoard(),asked=[];let fails=true;const series=[0,1e-6,2e-6].map(time=>({time,readings:{}})),link={ask:async(kind)=>{asked.push(kind);await null;if(fails)throw Error('Se canceló.');return kind==='links'?{terminals:[{id:'x',terminal:0}],parts:['L1']}:{heat:{},lines:[]};}};
 const board={},session=new BoardSession({link,project:()=>project,board:()=>board,result:()=>({mode:'transient',series:series.map(r=>({...r,readings:{x:{terminalCurrents:[1]}}})).concat([])}),options:()=>({})}),result=session.result();session.result=()=>result;
 await assert.rejects(session.load(),/Se canceló/);fails=false;const [a,b]=await Promise.all([session.load(),session.load()]);assert.ok(a.capture&&b.capture);assert.deepEqual(a.parts,['L1']);assert.deepEqual(asked,['links','links','capture']);
 fails=true;result.series=[...result.series];await assert.rejects(session.load());fails=false;assert.ok((await session.load()).capture);session.forget();assert.deepEqual(session.known,{});assert.ok((await session.load()).capture);
});
test('307 · quién produce el campo sale de la misma captura que su dibujo',()=>{
 const {project,text}=buckBoard();boardAnswer({kind:'read',text,name:'b'});const {terminals}=boardAnswer({kind:'links',project});const times=Float64Array.from({length:400},(_,i)=>i*1e-7);boardAnswer({kind:'capture',times,flows:terminals.map(()=>Float64Array.from(times,t=>Math.sin(6e6*t)))});
 const at={frequency:1e6,x:25,y:17,h:5};assert.ok(boardAnswer({kind:'share',...at}).field>0);for(const kind of ['sources','share'])assert.throws(()=>boardAnswer({kind,fine:true,window:0,...at}),/Falta medir la emisión/);
 const f=new BoardField({board:readCopper(text),project});f.use({times,flows:f.links.terminals.map(()=>Float64Array.from(times,t=>t<1e-5?Math.sin(6.28e6*t):0))});assert.ok(f.share({...at,window:[0,1e-5]}).field>3*f.share({...at,window:[2e-5,3e-5]}).field);
});
