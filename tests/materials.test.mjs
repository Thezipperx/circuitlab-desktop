// The list of what has to be bought: one for the window, the file and the printed sheets.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {materials,materialGroups,materialPages,materialsCSV} from '../dist/materials.mjs';import {makeComponent,format} from '../dist/catalog.mjs';import {largeExamples,loadLargeExample} from '../dist/large-examples.mjs';import {labelLayout,componentBounds} from '../dist/labels.mjs';import {frameBoxes} from '../dist/art.mjs';
const part=(type,ref,value,more={})=>Object.assign(makeComponent(type,0,0,[]),{ref,value},more),project=(...components)=>({components,wires:[]});
const read=async url=>({ok:true,text:async()=>fs.readFileSync(url,'utf8')});
test('equal parts go together, in order, with the limits that were chosen for them',()=>{
 const p=project(part('resistor','R10',4700),part('resistor','R2',4700),part('resistor','R1',4.7,{ratings:{maxPower:2}}),part('electrolytic','C1',1e-4,{ratings:{maxVoltage:400}}),part('ground','GND1',0),part('emi','EMI1',311),part('netlabel','N1',0,{net:'A'}),part('npn','Q1',150),part('opampsupply','U1',1e5),part('transformer','T1',9),part('inampsupply','U2',10),part('wattmeter','WM1',1));
 const rows=materialGroups(p).map(r=>[r.refs.join(' '),r.name,r.value]);
 assert.deepEqual(rows,[['C1','Capacitor electrolítico','100 µF · 400 V'],['Q1','Transistor NPN','β = 150'],['R1','Resistencia','4.7 Ω · 2 W'],['R2 R10','Resistencia','4.7 kΩ'],['T1','Transformador','relación 9'],['U1','Operacional con alimentación','A = 100 k'],['U2','Amp. de instrumentación con alimentación','ganancia 10 sin RG'],['WM1','Vatímetro','']]);
 // The usual power of a resistor needs no mention; a different one makes another row.
 assert.equal(materialGroups(project(part('resistor','R1',100),part('resistor','R2',100,{ratings:{maxPower:1}}))).length,2);
});
test('a real part is asked for by its name and its figures, not by the parameters of its model',()=>{
 const rows=materialGroups(project(part('diode','D1',.7,{part:'1N4007'}),part('diode','D2',.71,{part:'1N4007'}),part('nmos','M1',3.5,{part:'IRFZ44N'})));
 assert.deepEqual(rows.map(r=>[r.refs.length,r.name,r.value]),[[2,'1N4007 · Diodo de silicio','1000 V · 1 A'],[1,'IRFZ44N · MOSFET canal N','55 V · 49 A · 17.5 mΩ']]);
});
test('the file has a line for each part, and a gain is written without a prefix stuck to the word',()=>{
 const csv=materialsCSV(project(part('capacitor','C1',1e-7,{ratings:{maxVoltage:630}}),part('ground','GND1',0),part('note','T1',0))).split('\n');
 assert.equal(csv.length,2);assert.equal(csv[0],'Referencia,Componente,Modelo,Valor,Unidad,Características');assert.equal(csv[1],'"C1","Capacitor","","1e-7","F","630 V"');
 assert.equal(format(1e5,'ganancia'),'100000 ganancia');assert.equal(format(.05,'relación'),'0.05 relación');assert.equal(format(1e5,'Hz'),'100 kHz');assert.equal(format(.7,'V umbral'),'700 mV umbral');
});
test('no row of a long list is lost between the printed pages',async()=>{
 for(const {id}of largeExamples){const p=await loadLargeExample(id,read),pages=materialPages(p),rows=pages.flat();assert.equal(rows.length,materialGroups(p).length);assert.equal(rows.flatMap(r=>r.refs).length,materials(p).length);assert.ok(pages.every(x=>x.length>0&&x.length<=32),id);}
 assert.deepEqual(materialPages(project()),[]);
});
test('the labels of a sheet stay off its frame and its title block',async()=>{
 let crossed=0;const over=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
 for(const {id}of largeExamples){const p=await loadLargeExample(id,read),labels=labelLayout(p,{},1),boxes=p.pages.flatMap(frameBoxes);for(const c of p.components){const q=labels[c.id];if(q?.w&&!c.labelOffset&&!boxes.some(b=>over(componentBounds(c),b))&&boxes.some(b=>over(q,b)))crossed++;}}
 assert.equal(crossed,0);
});
test('dos piezas del mismo valor y otra precisión son dos renglones (issue 137)',()=>{
 const p=project(part('resistor','R1',1000,{temperatureCoefficient:25,tolerance:.1}),part('resistor','R2',1000,{temperatureCoefficient:200,tolerance:5}),part('resistor','R3',1000,{temperatureCoefficient:25,tolerance:.1}),part('resistor','R4',1000),part('capacitor','C1',1e-6,{esr:.02,tolerance:10}),part('capacitor','C2',1e-6),part('inductor','L1',1e-5,{coreSaturation:2,windingResistance:.05}),part('inductor','L2',1e-5));
 assert.deepEqual(materialGroups(p).map(r=>[r.refs.join(' '),r.value]),[['C1','1 µF · ±10 % · ESR 20 mΩ'],['C2','1 µF'],['L1','10 µH · bobinado 50 mΩ · satura a 2 A'],['L2','10 µH'],['R1 R3','1 kΩ · ±0.1 % · 25 ppm/°C'],['R2','1 kΩ · ±5 % · 200 ppm/°C'],['R4','1 kΩ']]);
 const csv=materialsCSV(p).split('\n');assert.equal(csv.find(l=>l.startsWith('"R1"')),'"R1","Resistencia","","1000","Ω","±0.1 % · 25 ppm/°C"');assert.equal(csv.find(l=>l.startsWith('"R4"')),'"R4","Resistencia","","1000","Ω",""');
});
