// A project imported by an earlier version gets, when it is opened, the models learned since.
import test from 'node:test';
import assert from 'node:assert/strict';
import {renewParts,modelFor} from '../dist/kicad/renew.mjs';
import {validateProject} from '../dist/project.mjs';
import {importSchematic} from '../dist/kicad/schematic.mjs';
import {simulate} from '../dist/engine.mjs';
import {topology} from '../dist/engine.mjs';
import {makeComponent} from '../dist/catalog.mjs';
import {contact,pressContact} from '../dist/controls.mjs';
import {placed,sheet,twoPins} from './kicad-fixture.mjs';

const old=(ref,part,names,pads=names.map((_,i)=>String(i+1)),more={})=>({...makeComponent('kicadpart',0,0),id:'id-'+ref,ref,part,pinList:names,padList:pads,art:{shapes:[],texts:[],box:[0,0,10,10],pins:pads.map((_,i)=>[i*20,0])},...more});
const project=(...components)=>({version:1,id:'p',name:'Vieja',description:'Importado de KiCad',components,wires:[]});
const kind=c=>{const m=modelFor(c);return m&&(m.type||'inert');};

test('una llave importada sin modelo pasa a ser un interruptor que se abre y se cierra',()=>{
 const p=project(old('S1','Interruptor',['A','B'])),{project:next,renewed,open}=renewParts(p),s=next.components[0];
 assert.deepEqual([renewed,open,s.type,s.value,s.id,s.part],[['S1'],[],'switch',1,'id-S1','Interruptor']);assert.equal(p.components[0].type,'kicadpart');
 assert.equal(contact(s)[0].text,'Cerrado');pressContact(s,'toggle');assert.equal(s.value,0);assert.equal(contact(s)[0].text,'Abierto');
 validateProject(JSON.parse(JSON.stringify(next)));
});
test('las partes de una placa vieja se reconocen por su referencia, sus pines y su texto',()=>{
 assert.equal(kind(old('SW2','Salida ON/OFF',['1','2'])),'button');assert.equal(kind(old('TS1','NC 80 °C',['A','B'])),'switch');assert.equal(kind(old('RV1','500',['1','2','3'])),'pot');
 assert.equal(kind(old('SW3','Encoder (EC11)',['A','B','C','S1','S2'],['A','B','C','S1','S2'])),'encoder');assert.equal(kind(old('U2','L7805',['IN','GND','OUT'])),'regulator');
 assert.equal(kind(old('J3','36V DESDE SMPS',['1','2'])),'inert');
 const op=old('U6','OP07',['VOS','-','+','V-','6','V+','VOS'],['1','2','3','4','6','7','8'],{ncPins:[0,6]});assert.deepEqual([kind(op),modelFor(op).pins],['opampsupply',['3','2','7','4','6']]);
 const dac=modelFor(old('U8','MCP4822',['Vdd','C̅S̅','SCK','SDI','L̅D̅A̅C̅','VB','Vss','VA']));assert.equal(dac.type,'mcp4922');assert.equal(dac.pins[1],'2');
});
test('lo que no se puede saber queda como estaba',()=>{
 for(const c of [old('U1','XYZ123',['A1','A2','A3']),old('Q1','TIP3055',['B','C','E']),old('U9','LM311',['BAL','+','-','V-','V+','7'])]){const p=project(c),r=renewParts(p);assert.equal(r.project,p,c.part);assert.deepEqual(r.open,[c.ref]);}
 const plain=project(makeComponent('resistor',0,0));assert.equal(renewParts(plain).project,plain);
});
test('una importación nueva anota qué símbolo era cada parte sin modelo, y se conserva al guardar',()=>{
 const libs=twoPins('Mine:Thing','U'),p=importSchematic([{name:'a.kicad_sch',text:sheet(placed('Mine:Thing','U1',100,100,{value:'Cosa'}),libs)}]),c=p.components.find(c=>c.ref==='U1');
 assert.equal(c.type,'kicadpart');assert.deepEqual([c.origin.lib,c.origin.name,c.origin.types],['Mine','Thing',['passive','passive']]);
 assert.deepEqual(validateProject(JSON.parse(JSON.stringify({version:p.version,id:p.id,name:p.name,components:p.components,wires:p.wires}))).components.find(c=>c.ref==='U1').origin,c.origin);
 // With its origin written, the library is what says the part.
 assert.equal(kind(old('X1','Cosa',['1','2'],undefined,{origin:{lib:'Switch',name:'SW_SPST',about:'',types:['passive','passive']}})),'switch');
 assert.throws(()=>validateProject(project(old('X1','x',['1','2'],undefined,{origin:{lib:1}}))),/Origen/);
});
test('lo que colgaba de un pin repetido sigue en la misma red',()=>{
 const u=old('U2','L7805',['IN','GND','OUT','GND'],['1','2','3','4']),r={...makeComponent('resistor',60+50,0),ref:'R1',id:'r1'},v={...makeComponent('dc',0,100),ref:'V1',id:'v1',rotation:0},p=project(u,r,v);
 const next=renewParts(p).project,top=topology(next,{automaticReference:true}),reg=next.components.find(c=>c.ref==='U2');assert.equal(reg.type,'regulator');
 assert.equal(top.cp['r1'][0],top.cp['id-U2'][2]);
});
test('el proyecto renovado se simula con la llave abierta y cerrada',()=>{
 const s=old('S1','Interruptor',['A','B'],undefined,{x:0,y:0}),v={...makeComponent('dc',-50,0),ref:'V1',id:'v1',value:5},r={...makeComponent('resistor',70,0),ref:'R1',id:'r1',value:1000},g=[{...makeComponent('ground',-100,30),ref:'GND1',id:'g1'},{...makeComponent('ground',120,30),ref:'GND2',id:'g2'}];
 const next=renewParts(project(s,v,r,...g)).project,volts=()=>Math.abs(simulate(next,{duration:1e-3,steps:10}).readings.r1.voltage);
 assert.ok(Math.abs(volts()-5)<.01);pressContact(next.components[0],'toggle');assert.ok(volts()<.01);
});
test('una parte vieja que ya tenía modelo toma los límites de su texto, salvo que alguien los haya cambiado',()=>{
 const drawn=(type,ref,part,more={})=>({...makeComponent(type,0,0),id:'id-'+ref,ref,part,padList:['1','2','3'],art:{shapes:[],texts:[],box:[0,0,9,9],pins:[[0,0],[20,0],[40,0]]},...more});
 const c=drawn('capacitor','C1','470µ 50V'),q=drawn('npn','Q4','TIP3055'),mine=drawn('npn','Q5','TIP3055',{value:77}),set=drawn('capacitor','C2','1µ 50V',{ratings:{maxVoltage:16}});
 const {project:next,completed}=renewParts(project(c,q,mine,set)),[a,b,d,e]=next.components;
 assert.equal(a.ratings.maxVoltage,50);assert.equal(b.ratings.maxCurrent,15);assert.notEqual(b.value,q.value);assert.equal(d.value,77);assert.equal(d.saturationCurrent,mine.saturationCurrent);assert.equal(e.ratings.maxVoltage,16);assert.deepEqual(completed,['C1','Q4','Q5']);
 assert.equal(renewParts(next).project,next); // once is enough
 // The limits of a relative of a diode are not its own: a 1N5822 carries 3 A, and a 1N5819, 1 A.
 const [d1,d2,d3]=renewParts(project(drawn('diode','D1','1N4002'),drawn('schottky','D2','1N5822'),drawn('diode','D3','1N4007'))).project.components;
 assert.equal(d1.ratings,undefined);assert.ok(d2.ratings.maxCurrent>=3);assert.equal(d3.ratings.maxReverse,1000);assert.notEqual(d1.saturationCurrent,makeComponent('diode',0,0).saturationCurrent);
});
