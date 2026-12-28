// What a whole instrument needs beside its circuit: the display, the knob, the inlet of the mains and the module of its converter.
import test from 'node:test';
import {statedRatings} from '../dist/kicad/stated-ratings.mjs';
import assert from 'node:assert/strict';
import {makeComponent} from '../dist/catalog.mjs';
import {loadExample} from '../dist/examples.mjs';
import {simulate,topology} from '../dist/engine.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {importSchematic} from '../dist/kicad/schematic.mjs';
import {validateProject} from '../dist/project.mjs';
import {wakeOled,commandOled,drawOled,oledView} from '../dist/oled-display.mjs';
import {encoderContacts} from '../dist/panel-devices.mjs';
import {glyphOf} from '../dist/character-lcd.mjs';
import {knownPart} from '../dist/kicad/symbols.mjs';
import {sheet,placed} from './kicad-fixture.mjs';

const near=(value,wanted,e,what='')=>assert.ok(Math.abs(value-wanted)<=Math.abs(wanted)*e,`${what} ${value} y no ${wanted}`);
const of=(p,ref)=>p.components.find(c=>c.ref===ref),run=(p,more={})=>simulate(p,{...p.simulation,mode:'transient',...more});

// ---- The controller of the display ----
const say=(o,...bytes)=>bytes.reduce((s,b)=>commandOled(s,b),o),on=()=>say(wakeOled(),0x8d,0x14,0x20,0,0xa1,0xc8,0xaf);
test('la pantalla OLED muestra los puntos donde los pone el programa',()=>{
 const c=makeComponent('oled',0,0,[]);let o=say(on(),0x21,10,11,0x22,2,3);for(const b of [1,0,0,0x80])o=drawOled(o,b);
 const lit=v=>{const out=[];for(let y=0;y<64;y++)for(let x=0;x<128;x++)if(v(x,y))out.push([x,y]);return out;};
 // Two columns of the pages 2 and 3: the lowest bit is the upper dot, and the window goes on to its next page.
 assert.deepEqual(lit(oledView(o,c)),[[10,16],[11,31]]);
 assert.equal(lit(oledView(say(o,0xae),c)).length,0,'apagada');assert.equal(lit(oledView(say(o,0xa7),c)).length,128*64-2,'invertida');
 // Without its converter the panel has no voltage to light.
 assert.equal(lit(oledView(drawOled(say(wakeOled(),0xaf),255),c)).length,0);
});
test('un sketch escribe en la OLED con Adafruit_SSD1306',()=>{
 const p=loadExample('component-oled'),c=p.components.find(c=>c.type==='oled'),m=run(p).readings[c.id].meta,v=oledView(m.oled,c);
 // The first letter of the text, «T», at the corner.
 const glyph=glyphOf('T'.charCodeAt(0));assert.deepEqual(Array.from({length:5},(_,x)=>Array.from({length:7},(_,y)=>v(x,y)?1<<y:0).reduce((a,b)=>a+b)),glyph.slice(0,5).map(b=>b&127));assert.ok(m.lit>.01);
});

// ---- The knob ----
test('el encoder cuenta sus clics en los dos sentidos',()=>{
 assert.deepEqual([0,1,2,3].map(q=>{const {a,b}=encoderContacts(q);return +a+2*b;}),[0,1,3,2]);assert.deepEqual(encoderContacts(-1),encoderContacts(3));
 const p=loadExample('component-encoder'),u=p.components.find(c=>c.type==='arduino'),e=p.components.find(c=>c.type==='encoder');
 const read=way=>{e.turning=way*Math.abs(e.turning);return run(p).readings[u.id].meta.serialOutput.trim().split(/\s+/).map(Number);};
 const right=read(1),left=read(-1);assert.ok(right.length>=4&&right.every((n,i)=>n===i+1),right.join());assert.deepEqual(left,right.map(n=>-n));
});

// ---- The mains and the module ----
test('la entrada de red da su tensión eficaz y tiene el neutro a tierra',()=>{
 const {project:p}=buildProject({name:'red',parts:[{ref:'J1',type:'mains',value:220,pins:{L:'L',N:'N',PE:'GND'}},{ref:'R1',type:'resistor',value:'1k',pins:['L','N'],ratings:{maxPower:100}},{ref:'R2',type:'resistor',value:'1k',pins:['L','GND'],ratings:{maxPower:100}}],simulation:{mode:'transient',duration:.04,steps:2000}}),r=run(p);
 const rms=ref=>Math.sqrt(r.series.slice(1).reduce((q,f)=>q+f.readings[of(p,ref).id].voltage**2,0)/(r.series.length-1));near(rms('R1'),220,.003);near(rms('R2'),220,.003,'a tierra');
});
test('el módulo reductor regula por su FB y limita la corriente',()=>{
 const build=load=>buildProject({name:'buck',parts:[{ref:'V1',type:'dc',value:24,pins:['IN','GND']},{ref:'U1',type:'buckmodule',pins:{'IN+':'IN','IN−':'GND','OUT+':'OUT','OUT−':'GND',FB:'FB'}},{ref:'R1',type:'resistor',value:'3k',pins:['OUT','FB']},{ref:'R2',type:'resistor',value:'1k',pins:['FB','GND']},{ref:'RL',type:'resistor',value:load,pins:['OUT','GND'],ratings:{maxPower:500}}],simulation:{mode:'transient',duration:.05,steps:500}}).project;
 const out=load=>{const p=build(load),r=run(p);return [r.readings[of(p,'RL').id].voltage,-r.readings[of(p,'V1').id].current];};
 const [v,i]=out(5);near(v,5,.005);assert.ok(Math.abs(i)<.25&&Math.abs(i)>.2,'la entrada entrega la potencia, no la corriente: '+i);
 const [low]=out(.1);near(low,.6,.05,'con el límite de 6 A');
 // At rest, and with steps longer than its loop.
 for(const load of [5,1e5]){const p=build(load);for(const o of [{mode:'dc'},{mode:'transient',timestep:'fixed',initialConditions:'zero',steps:200}])near(simulate(p,{duration:.05,...o}).readings[of(p,'RL').id].voltage,5,.002);}
});

// ---- Chips on a supply that rises slowly ----
test('los chips de un bus arrancan con una alimentación que sube de a poco',()=>{
 const {project:p}=buildProject({name:'arranque',parts:[{ref:'V1',type:'pwl',points:'0 0\n10m 3.3\n1 3.3',pins:['S','GND']},{ref:'R1',type:'resistor',value:100,pins:['S','VCC']},{ref:'C1',type:'capacitor',value:'100n',pins:['VCC','GND']},{ref:'U1',type:'oled',pins:{GND:'GND',VCC:'VCC',SCL:'SCL',SDA:'SDA'}},{ref:'U2',type:'mcp4725',pins:{VDD:'VCC',VSS:'GND',SDA:'SDA',SCL:'SCL',A0:'GND',VOUT:'OUT'}},{ref:'R2',type:'resistor',value:'10k',pins:['OUT','GND']}],simulation:{mode:'transient',duration:.015,steps:300}});
 const r=run(p,{initialConditions:'zero'});near(r.readings[of(p,'C1').id].voltage,3.3,.1);assert.equal(r.readings[of(p,'U1').id].meta.powered,true);
});

// ---- The symbols that somebody drew ----
const font='(effects (font (size 1.27 1.27)))';
const drawn=(name,letter,pins,text='')=>`(symbol "Mia:${name}" (property "Reference" "${letter}" (at 0 0 0)) (property "Value" "${name}" (at 0 0 0)) (property "Description" "${text}" (at 0 0 0)) (symbol "${name}_1_1" ${pins.map((p,i)=>`(pin passive line (at ${i%2?10.16:-10.16} ${5.08-2.54*i} ${i%2?180:0}) (length 2.54) (name "${p}" ${font}) (number "${i+1}" ${font}))`).join(' ')}))`;
const open=(libs,...parts)=>{const r=importSchematic([{name:'raiz.kicad_sch',text:sheet(parts.join(''),libs)}],'demo');return {p:validateProject(JSON.parse(JSON.stringify(r))),summary:r.summary,warnings:r.warnings};};
test('un símbolo propio de KiCad se reconoce por sus terminales y por lo que dice',()=>{
 const libs=[drawn('Toma','J',['1','2','3'],'Entrada IEC C14 (L, N, PE)'),drawn('Fuente','PS',['L','N','+V','-V'],'Fuente conmutada LRS-200-36'),drawn('Buck','U',['IN+','IN-','OUT+','OUT-','FB'],'Módulo buck XL4016'),drawn('Pantalla','U',['GND','VCC','SCL','SDA'],'OLED SSD1306'),drawn('Perilla','SW',['A','C','B','S1','S2'],'Encoder EC11'),drawn('Fusible','F',['1','2'],'Fusible')].join(' ');
 const {p,summary}=open(libs,placed('Mia:Toma','J1',50,50,{value:'C14'}),placed('Mia:Fuente','PS1',100,50,{value:'LRS-200-36'}),placed('Mia:Buck','U1',150,50,{value:'XL4016'}),placed('Mia:Pantalla','U2',50,100,{value:'OLED SSD1306'}),placed('Mia:Perilla','SW1',100,100,{value:'EC11'}),placed('Mia:Fusible','F1',150,100,{value:'250 mA T'}));
 assert.deepEqual(['J1','PS1','U1','U2','SW1','F1'].map(r=>of(p,r)?.type),['mains','acdc','buckmodule','oled','encoder','fuse']);assert.equal(summary.open,0);
 assert.equal(of(p,'PS1').value,36);near(of(p,'PS1').maxCurrent,200/36,1e-6);assert.deepEqual([of(p,'F1').ratings.maxCurrent,of(p,'F1').ratings.thermalTime],[.25,5]);
});
test('las partes de potencia y de precisión traen sus datos',()=>{
 for(const [type,text,part]of [['npn','TIP3055','TIP3055'],['npn','BD139-16','BD139'],['pnp','BD140','BD140'],['npn','BCP56-16','BCP56-16'],['opampsupply','LM6171BIM','LM6171'],['opampsupply','OP07CP','OP07']])assert.equal(knownPart(type,text)?.part,part,text);
});
test('los límites que dice el esquema llegan a cada parte',()=>{
 const said=(...a)=>statedRatings(...a);
 assert.deepEqual(said('electrolytic','470µ 50V'),{maxVoltage:50});assert.deepEqual(said('capacitor','100n/2kV'),{maxVoltage:2000});assert.equal(said('capacitor','4V7'),null);assert.equal(said('capacitor','100n'),null);
 assert.deepEqual(said('resnet','0R05 3W Kelvin'),{maxPower:3});assert.deepEqual(said('resistor','10k 1/4W'),{maxPower:.25});assert.equal(said('resistor','0R22'),null);
 assert.equal(said('nmos','IRF540','IRF540N').maxCurrent,33);assert.equal(said('diode','1N4001').maxReverse,50);assert.equal(said('npn','RARO'),null);assert.equal(knownPart('npn','TIP3055').ratings.maxPower,90);
});
test('a screen that came with the drawing of its KiCad symbol shows its picture there, level, and large in its readings',async()=>{
 const {deviceVisual,devicePicture}=await import('../dist/device-ui.mjs'),{wakeOled,commandOled,drawOled}=await import('../dist/oled-display.mjs'),{makeComponent}=await import('../dist/catalog.mjs');
 let oled=wakeOled();for(const byte of [0x8d,0x14,0xaf])oled=commandOled(oled,byte);oled=drawOled(oled,255);
 const c=makeComponent('oled',0,0,[]),reading={meta:{oled,powered:true}};c.art={shapes:[{d:'M-60 -40 L60 -40 L60 40 L-60 40 Z',f:2},{d:'M-80 20 L-60 20'}],texts:[],pins:[[-80,20]],box:[-80,-40,160,80],tap:1};
 for(const [rotation,mirror]of [[0,false],[90,false],[180,true]]){
  Object.assign(c,{rotation,mirror});const svg=deviceVisual(c,reading),scale=+/scale\(([\d.]+)\) translate/.exec(svg)[1];assert.match(svg,/stroke="#f4f8ff"/);
  // It fits the box as it is seen: 120 by 80, or 80 by 120 when it is turned.
  assert.ok(166*scale<=(rotation%180?80:120)&&86*scale<=(rotation%180?120:80));assert.match(svg,new RegExp(`rotate\\(${rotation?-rotation:'-?0'}\\)`));assert.equal(svg.includes('scale(-1 1)'),mirror);
 }
 assert.match(devicePicture(c,reading),/^<svg class="reading-picture"[^]*stroke="#f4f8ff"/);assert.equal(devicePicture(makeComponent('resistor',0,0,[]),{meta:{}}),'');
});
test('sin tierra, la referencia es la red de retorno más usada de la placa',()=>{
 const part=(ref,type,value,pins)=>({ref,type,value,pins}),{project}={project:buildProject({name:'aislada',parts:[part('V1','dc',5,['VCC','GND_G']),part('R1','resistor','1k',['VCC','GND_G']),part('V2','dc',9,['B','X']),part('R2','resistor','1k',['B','X']),part('R3','resistor','1M',['X','GND_G'])]}).project};
 const top=topology(project);assert.equal(top.reference.net,'GND_G');const v1=project.components.find(c=>c.ref==='V1');assert.equal(top.cp[v1.id][1],-1);
 assert.ok(simulate(project).warnings.some(w=>/Referencia automática: GND_G = 0 V/.test(w)));
});
test('al parar el giro continuo, el encoder queda donde estaba',()=>{
 const e=makeComponent('encoder',0,0,[]);Object.assign(e,{turning:50});const p={components:[e],wires:[]};
 const go=(initialState,duration)=>simulate(p,{mode:'transient',duration,steps:200,initialState,faults:false}),a=go(null,.1),clicks=r=>r.readings[e.id].meta.clicks;assert.ok(clicks(a)>4.9);
 e.turning=0;const b=go(a.state,.1);assert.equal(clicks(b),5);e.value=1;assert.equal(clicks(go(b.state,.1)),6);
});
