import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog,makeComponent} from '../dist/catalog.mjs';
import {simulate} from '../dist/engine.mjs';
import {validateProject} from '../dist/project.mjs';
import {measureStress,worstOf,rhythm} from '../dist/stress.mjs';
import {realParts,realPart,logicParts,zenerName} from '../dist/part-data.mjs';
import {adviseCircuit,useAdvice} from '../dist/part-advice.mjs';
import {AdvicePanel} from '../dist/advice-panel.mjs';

const part=(type,ref,value,nets,more={})=>Object.assign(makeComponent(type,0,0,[]),{id:ref,ref,value,netPins:Object.fromEntries(nets.map((n,i)=>[i,n]).filter(([,n])=>n))},more);
const project=(...components)=>({version:1,id:'p',name:'prueba',wires:[],components:[part('ground','GND',0,['GND']),...components]});
const capture=(p,options)=>simulate(p,{mode:'transient',semiconductors:'physical',timestep:'adaptive',faults:false,captureEvents:true,compactCapture:true,...options});
const advise=(p,options)=>adviseCircuit(p,capture(p,options));
const item=(advice,ref)=>advice.items.find(i=>i.refs.includes(ref)),names=i=>i.parts.map(p=>p.part),needs=i=>i.needs.map(n=>n.text).join(' · ');

const mains=(volts=311)=>project(part('ac','V1',volts,['L','GND'],{frequency:50}),part('resistor','RS',5,['L','A']),part('diode','D1',.7,['A','P']),part('electrolytic','C1',1e-4,['P','GND']),part('resistor','R1',2200,['P','GND'],{ratings:{maxPower:100}}));
const buck=(more={})=>project(part('dc','V1',24,['VIN','GND']),part('nmos','Q1',2,['VIN','G','SW'],{transconductance:20}),part('pulse','VG',10,['G','SW'],{frequency:1e5,duty:.5}),part('diode','D1',.7,['GND','SW'],more),part('inductor','L1',4.7e-5,['SW','OUT']),part('electrolytic','C1',1e-4,['OUT','GND'],{ic:12}),part('resistor','R1',4,['OUT','GND']));
const fast={duration:4e-4,steps:2000};

test('rectificar 220 V pide un diodo de 1000 V y recomienda el 1N4007',()=>{
 const a=advise(mains(),{duration:.12,steps:1500}),d=item(a,'D1');
 assert.match(a.blocks[0].text,/^Rectificador de media onda con filtro/);
 assert.equal(names(d)[0],'1N4007');assert.match(needs(d),/Tensión inversa ≥ 1000 V/);
 assert.ok(d.parts.every(p=>realPart(p.part).vr>=900),'ninguna opción queda corta de tensión');
 assert.match(needs(item(a,'C1')),/Tensión ≥ 400 V/);
 assert.ok(a.tips.some(t=>/fusible/.test(t.text)),'avisa que falta la protección');
});
test('una fuente conmutada recibe diodos y transistores rápidos, nunca los de red',()=>{
 const a=advise(buck(),fast),d=item(a,'D1'),q=item(a,'Q1');
 assert.match(a.blocks[0].text,/^Convertidor reductor \(buck\) a 100 kHz/);
 assert.equal(names(d)[0],'1N5822');for(const name of names(d)){const p=realPart(name);assert.ok(p.kind==='schottky'||p.trr<=1.1e-7,name);}
 assert.match(needs(d),/Recuperación ≤ 100 ns/);assert.match(needs(q),/Rds\(on\) ≤ .*Carga de puerta ≤/);
 assert.ok(names(q).length>0&&names(q).every(n=>realPart(n).qg<=2e-7&&realPart(n).vds>=30));
 assert.match(item(a,'VG').notes.join(' '),/lado alto/);
});
test('un elevador se distingue de un reductor',()=>{
 const a=advise(project(part('dc','V1',12,['VIN','GND']),part('inductor','L1',1e-4,['VIN','SW']),part('nmos','Q1',2,['SW','G','GND'],{transconductance:20}),part('pulse','VG',10,['G','GND'],{frequency:1e5,duty:.4}),part('diode','D1',.7,['SW','OUT']),part('electrolytic','C1',1e-4,['OUT','GND'],{ic:19}),part('resistor','R1',40,['OUT','GND'])),fast);
 assert.match(a.blocks[0].text,/elevador \(boost\)/);
});
test('si ninguna pieza alcanza, quedan las características que hay que buscar',()=>{
 const a=advise(mains(4000),{duration:.06,steps:900}),d=item(a,'D1');
 assert.deepEqual(d.parts,[]);assert.match(needs(d),/Tensión inversa ≥ \d/);assert.ok(d.needs[0].value>=9000);
});
test('una pieza elegida se compara con lo que el circuito le exige',()=>{
 const p=mains();p.components.find(c=>c.ref==='D1').part='1N4148';
 const weak=item(advise(p,{duration:.06,steps:800}),'D1');assert.equal(weak.level,'warning');assert.match(weak.verdict,/1N4148 no alcanza/);
 p.components.find(c=>c.ref==='D1').part='1N4007';
 const good=item(advise(p,{duration:.06,steps:800}),'D1');assert.equal(good.level,'ok');assert.match(good.verdict,/1N4007 alcanza/);
});
test('usar una pieza cambia el modelo y los límites, y el circuito la resiste',()=>{
 const p=buck(),a=advise(p,fast),used=new Map();
 for(const i of a.items){const option=i.parts[0];if(option&&(option.part||option.ratings))for(const id of i.ids)used.set(id,useAdvice(p.components.find(c=>c.id===id),option));}
 const next=validateProject({...p,components:p.components.map(c=>used.get(c.id)||c)}),d=next.components.find(c=>c.ref==='D1');
 assert.equal(d.part,'1N5822');assert.equal(d.ratings.maxReverse,40);assert.notEqual(d.value,undefined);
 const last=simulate(next,{mode:'transient',semiconductors:'physical',timestep:'adaptive',faults:true,...fast}).series.at(-1).readings;
 for(const [id,r]of Object.entries(last))assert.ok(!r.effect?.failed,`${id} se dañó: ${r.effect?.reason}`);
});
test('un operacional rápido y con ganancia no se resuelve con un LM358',()=>{
 const a=advise(project(part('funcgen','V1',.1,['IN','GND'],{frequency:5e4}),part('opamp','U1',1e5,['IN','M','OUT'],{gbw:1e8}),part('resistor','R1',1000,['M','GND']),part('resistor','R2',19000,['M','OUT'])),{duration:1e-4,steps:800}),u=item(a,'U1');
 assert.match(a.blocks[0].text,/^Amplificador no inversor/);assert.match(needs(u),/ancho de banda ≥ 10 MHz/);assert.ok(!names(u).includes('LM358')&&names(u).length>0);
});
test('un relé sin diodo recibe el aviso, y con diodo no',()=>{
 const with_=(...extra)=>project(part('dc','V1',12,['VCC','GND']),part('relay','K1',12,['VCC','C','X','','Y']),part('npn','Q1',200,['C','B','GND']),part('pulse','VB',5,['IN','GND'],{frequency:50}),part('resistor','R1',1000,['IN','B']),part('resistor','RX',1e4,['X','GND']),part('resistor','RY',1e4,['Y','GND']),...extra);
 const bare=advise(with_(),{duration:.04,steps:800}),safe=advise(with_(part('diode','D1',.7,['C','VCC'])),{duration:.04,steps:800});
 assert.ok(bare.tips.some(t=>/K1 no tiene un diodo/.test(t.text)));assert.ok(!safe.tips.some(t=>/no tiene un diodo/.test(t.text)));
 assert.match(item(safe,'D1').role,/Protege K1/);assert.ok(safe.blocks.some(b=>/relé/.test(b.text)));
});
test('los cuatro diodos de un puente se compran iguales',()=>{
 const a=advise(project(part('ac','V1',17,['A','B'],{frequency:50}),part('diode','D1',.7,['A','P']),part('diode','D2',.7,['B','P']),part('diode','D3',.7,['GND','A']),part('diode','D4',.7,['GND','B']),part('electrolytic','C1',1e-3,['P','GND']),part('resistor','R1',50,['P','GND'])),{duration:.1,steps:1200});
 assert.match(a.blocks[0].text,/puente con filtro/);assert.deepEqual(item(a,'D1').refs,['D1','D2','D3','D4']);
});
test('los circuitos más simples también tienen nombre',()=>{
 const divider=advise(project(part('dc','V1',10,['A','GND']),part('resistor','R1',1000,['A','B']),part('resistor','R2',1000,['B','GND'])),{duration:.01,steps:50});
 assert.match(divider.blocks[0].text,/Divisor de tensión \(salida 50 %/);
 const low=advise(project(part('funcgen','V1',1,['A','GND'],{frequency:100}),part('resistor','R1',1000,['A','B']),part('capacitor','C1',1e-6,['B','GND'])),{duration:.03,steps:300});
 assert.match(low.blocks[0].text,/pasa bajos de 159 Hz/);
});
test('sin una captura en el tiempo no hay nada que recomendar',()=>{
 const p=mains();assert.equal(adviseCircuit(p,simulate(p,{mode:'dc'})),null);
});
test('las mediciones separan el arranque del régimen',()=>{
 const p=project(part('dc','V1',10,['A','GND']),part('resistor','R1',10,['A','B']),part('capacitor','C1',1e-4,['B','GND'],{ic:0})),m=measureStress(p,capture(p,{duration:.02,steps:400}));
 const c=m.get('C1');assert.ok(c.surge>.9,'pico de carga');assert.ok(c.current.rms<.01,'en régimen casi no circula');assert.ok(c.across.low>9.9&&c.across.min<1);
 const both=worstOf([m.get('R1'),c]);assert.equal(both.current.peak,Math.max(m.get('R1').current.peak,c.current.peak));
 const t=Array.from({length:400},(_,i)=>i*1e-3);assert.ok(Math.abs(rhythm(t,t.map(x=>Math.sin(2*Math.PI*25*x))).frequency-25)<.2);
});
test('la lista de piezas está completa y sin repetidos',()=>{
 const seen=new Set();for(const [kind,list]of Object.entries(realParts)){if(kind==='opampsupply')continue;for(const p of list){assert.ok(!seen.has(p.part),`${p.part} repetida`);seen.add(p.part);for(const [k,v]of Object.entries(p))if(!['part','note'].includes(k))assert.ok(Number.isFinite(v)&&v>=0,`${p.part}.${k}`);}}
 const types=new Set(catalog.map(c=>c.type));for(const t of Object.keys(logicParts))assert.ok(types.has(t),t);
 assert.equal(zenerName(5.1,.1).part,'BZX55C5V1');assert.equal(zenerName(12,.4).part,'1N4742A');assert.equal(zenerName(400,.1),null);
});
test('el panel analiza, aplica las piezas y avisa cuando el circuito cambió',()=>{
 let p=buck(),revision=1,html='';const said=[],listeners={},host={addEventListener:(k,f)=>{listeners[k]=f;},querySelector:()=>null,set innerHTML(v){html=v;},get innerHTML(){return html;}};
 const worker={postMessage(data){this.onmessage({data:{id:data.id,advice:advise(data.project,data.options)}});},terminate(){}};
 const panel=new AdvicePanel({host,project:()=>p,options:()=>fast,revision:()=>revision,apply:parts=>{const byId=new Map(parts.map(c=>[c.id,c]));p={...p,components:p.components.map(c=>byId.get(c.id)||c)};revision++;},focus(){},notify:t=>said.push(t),createWorker:()=>worker});
 assert.match(html,/Analizar el circuito/);assert.equal(panel.card(p.components[1]),'');
 panel.run();assert.match(html,/Convertidor reductor/);assert.match(html,/1N5822/);assert.match(panel.card(p.components.find(c=>c.ref==='D1')),/Para armarlo/);
 panel.useAll();assert.equal(p.components.find(c=>c.ref==='D1').part,'1N5822');assert.match(html,/1N5822 en uso/);assert.equal(panel.stale,false);
 // Everything is already in the circuit: there is nothing left to offer, and the list to buy is at hand.
 assert.equal(panel.pending.length,0);assert.doesNotMatch(html,/Usar todas/);assert.match(html,/data-advice="list"/);
 revision++;panel.refresh();assert.match(html,/cambió después de este análisis/);assert.equal(panel.card(p.components[1]),'');
 // Another circuit is opened with the tab in sight: nothing of the previous one may stay, nor arrive later.
 p={...p,id:'otro'};panel.refresh();assert.match(html,/Analizar el circuito/);assert.doesNotMatch(html,/1N5822|Convertidor/);
 const silent={postMessage(){},terminate(){this.ended=true;}};panel.createWorker=()=>silent;panel.run();assert.match(html,/Midiendo/);p={...p,id:'tercero'};panel.refresh();assert.equal(silent.ended,true);assert.match(html,/Analizar el circuito/);assert.equal(panel.worker,null);
});
