// What came up when simulating two boards drawn in KiCad: a power supply with its two loops and a signal generator.
import test from 'node:test';
import assert from 'node:assert/strict';
import {importSchematic} from '../dist/kicad/schematic.mjs';
import {buildProject,describeParts} from '../dist/circuit-builder.mjs';
import {simulate} from '../dist/engine.mjs';
import {validateProject} from '../dist/project.mjs';
import {twoPins,placed,sheet} from './kicad-fixture.mjs';

const near=(a,b,t)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`),reload=p=>validateProject(JSON.parse(JSON.stringify(p)));
const pin=(name,number,x,y,type='passive')=>`(pin ${type} line (at ${x} ${y} 0) (length 2.54) (name "${name}") (number "${number}"))`;
const symbol=(id,ref,pins,description='')=>`(symbol "${id}" (property "Reference" "${ref}" (at 0 0 0)) (property "Value" "${ref}" (at 0 0 0)) (property "Description" "${description}" (at 0 0 0)) (symbol "${id.split(':').pop()}_1_1" ${pins}))`;
/** What a symbol becomes: {type, value, …}. */
const open=(id,ref,value,pins,description)=>{const {warnings,summary,...p}=importSchematic([{name:'r.kicad_sch',text:sheet(placed(id,ref,100,100,{value}),pins?symbol(id,ref.replace(/\d+$/,''),pins,description):twoPins(id,ref.replace(/\d+$/,'')))}],'demo');return reload(p).components.find(c=>c.ref===ref);};

const opamp=pin('+',3,-7.62,2.54,'input')+pin('-',2,-7.62,-2.54,'input')+pin('V+',7,0,7.62,'power_in')+pin('V-',4,0,-7.62,'power_in')+pin('~',6,7.62,0,'output'),regulator=pin('IN',1,-7.62,0,'power_in')+pin('GND',2,0,-7.62,'power_in')+pin('OUT',3,7.62,0,'power_out');
test('un símbolo juntado en una biblioteca propia se reconoce como el de KiCad',()=>{
 for(const [lib,name,ref,value,pins,type]of [['Amplifier_Operational','OP07','U1','OP07',opamp,'opampsupply'],['Regulator_Linear','L7805','U2','L7805',regulator,'regulator'],['Device','Thermistor_NTC','TH1','10k',null,'thermistor'],['Device','R_Photo','R1','10k',null,'ldr'],['Switch','SW_Push','SW1','Salida',null,'button']]){
  const own=open(`${lib}:${name}`,ref,value,pins);assert.equal(own.type,type,name);
  for(const id of [`Propia:${lib}_${name}`,`Propia:${lib}-${name}`]){const c=open(id,ref,value,pins);for(const key of ['type','value','part','padList','gbw'])assert.deepEqual(c[key],own[key],`${id}: ${key}`);}
 }
});
test('una familia conocida se reconoce aunque la biblioteca propia no diga de cuál salió',()=>{
 const contact=(n,x,y)=>pin('',n,x,y),relay=contact('A1',-10.16,7.62)+contact('A2',-10.16,-7.62)+contact(11,0,-7.62)+contact(12,-2.54,7.62)+contact(14,2.54,7.62)+contact(21,10.16,-7.62)+contact(22,7.62,7.62)+contact(24,12.7,7.62),
  isolator=pin('VCC1',1,-10.16,5.08,'power_in')+pin('OUTA',2,-10.16,2.54,'output')+pin('INB',3,-10.16,0,'input')+pin('GND1',4,-10.16,-2.54,'power_in')+pin('GND2',5,10.16,-2.54,'power_in')+pin('OUTB',6,10.16,0,'output')+pin('INA',7,10.16,2.54,'input')+pin('VCC2',8,10.16,5.08,'power_in');
 for(const [lib,name,ref,value,pins,type]of [['Relay','G2RL-2','K2','G2RL-2 12V',relay,'relay2'],['Isolator','ISO7721D','U1','ISO7721D',isolator,'digiso']]){
  const own=open(`${lib}:${name}`,ref,value,pins,'Low Power Dual-Channel'),c=open(`Propia:${name}`,ref,value,pins,'Low Power Dual-Channel');assert.equal(own.type,type,name);for(const key of ['type','value','part','padList','elements'])assert.deepEqual(c[key],own[key],`${name}: ${key}`);
 }
 // Both poles of the relay are there, not only the first.
 assert.deepEqual(open('Propia:G2RL-2','K2','G2RL-2 12V',relay).padList,['A1','A2','11','12','14','21','22','24']);
 // An isolator that also carries power is another part.
 assert.equal(open('Isolator:ISOW7741','U1','ISOW7741',isolator,'Digital isolator with integrated power').type,'kicadpart');
 // The name alone is not enough: the pins have to be those of the part.
 assert.equal(open('Propia:ISO7721D','U1','ISO7721D',pin('1',1,-5,0)+pin('2',2,5,0)+pin('3',3,0,5)).type,'kicadpart');
});
test('un nombre que ya empieza como una biblioteca no se corta',()=>{
 const coil=pin('AA',1,-7,3)+pin('AB',2,-7,-3)+pin('SA',3,7,3)+pin('SB',4,7,-3);
 for(const id of ['Device:Transformer_1P_1S','Propia:Transformer_1P_1S','Propia:Device_Transformer_1P_1S']){const c=open(id,'T1','10:1',coil);assert.deepEqual([c.type,c.value],['transformer',10],id);}
 assert.equal(open('Propia:Motor_DC','M1','12V').type,'motor');assert.equal(open('Propia:Algo_raro','X1','nada').type,'kicadpart');
});
test('un preset de una biblioteca propia es un potenciómetro, y un regulador de tres patas no',()=>{
 const legs=pin('1',1,-7.62,0)+pin('2',2,0,-7.62)+pin('3',3,7.62,0),c=open('Propia:Trim_3296W','RV1','1k',legs);assert.deepEqual([c.type,c.value,c.padList],['pot',1000,['1','3','2']]);
 assert.equal(open('Propia:Pieza','VR1','7805',legs).type,'kicadpart');
});
test('un contacto normalmente cerrado entra cerrado',()=>{
 for(const [value,closed]of [['NC 80 °C',1],['KSD9700 80°C N.C.',1],['Térmica normalmente cerrada',1],['Interruptor',0],['NO 80 °C',0],['ENC 5A',0]])assert.equal(open('Switch:SW_SPST','TS1',value).value,closed,value);
 assert.equal(open('Switch:SW_Push','SW1','Parada (NC)').value,1);
});

// ---- the shunt ----
const legs=pin('~',1,-5,0)+pin('~',2,-2,-5)+pin('~',3,2,-5)+pin('~',4,5,0);
test('un shunt Kelvin sigue valiendo lo mismo al leer el circuito y volver a armarlo',()=>{
 const c=open('Device:R_Shunt','R1','0R05 3W',legs),{warnings,summary,...p}=importSchematic([{name:'r.kicad_sch',text:sheet(placed('Device:R_Shunt','R1',100,100,{value:'0R05 3W'}),symbol('Device:R_Shunt','R',legs))}],'x'),[said]=describeParts(p,['R1']);
 assert.deepEqual(said.elements,c.elements);assert.deepEqual(said.terminals,['1','4','2','3']);
 const build=part=>reload(buildProject({parts:[{...part,pins:{1:'A',4:'GND',2:'SA',3:'SB'}},{ref:'I1',type:'current',value:2,pins:['GND','A']},{ref:'V1',type:'voltmeter',pins:['SA','SB']}]}).project),read=q=>simulate(q,{mode:'dc'}).series[0].readings[q.components.find(c=>c.ref==='V1').id].voltage;
 const once=build(said);near(read(once),.1,1e-9);
 // And from there once more, the same.
 const [again]=describeParts(once,['R1']);assert.deepEqual([again.elements,again.terminals,again.value],[said.elements,said.terminals,.05]);near(read(build(again)),.1,1e-9);
});
test('los elementos internos se comprueban antes de armar',()=>{
 const make=more=>()=>buildProject({parts:[{ref:'X1',type:'resnet',value:10,pins:{1:'A',2:'GND'},...more}]});
 make({elements:[['r',0,1]]})();assert.throws(make({elements:[['q',0,1]]}),/X1: Elementos internos inválidos/);assert.throws(make({elements:[['r',0,3]],terminals:['1','2']}),/al menos 4/);assert.throws(make({terminals:['1','2']}),/va junto con elements/);
 assert.throws(()=>buildProject({parts:[{ref:'R1',type:'resistor',elements:[['r',0,1]],pins:['A','GND']}]}),/no lleva elements/);
});

// ---- the operating point ----
// A series regulator behind a preregulator that follows it, with its error amplifier: 16 times the reference.
const supply=[
 {ref:'R4',type:'resistor',value:15000,pins:['VBUCK','R4.2']},
 {ref:'Q13',type:'pnp',value:290,pins:['S-','OUT+','Q13.E']},
 {ref:'U2',type:'regulator',value:5,pins:['+12V_P','+5V_P','GND']},
 {ref:'D11',type:'diode',value:0.72,saturationCurrent:2.52e-09,ideality:1.752,seriesResistance:0.568,pins:['R4.2','Q13.E']},
 {ref:'U3',type:'chargepump',value:10000,pins:{'V+':'+5V_P','CAP+':'U3.CAP+','CAP−':'U3.CAP-',GND:'GND',VOUT:'-5V_P'}},
 {ref:'R15',type:'resistor',value:0.22,pins:['R15.1','OUT+']},
 {ref:'Q4',type:'npn',value:60,saturationCurrent:1e-12,pins:['VBUCK','BASES','R15.1']},
 {ref:'Q5',type:'npn',value:60,saturationCurrent:1e-12,pins:['VBUCK','BASES','Q5.E']},
 {ref:'TS1',type:'switch',value:1,pins:['GND','TS1.2']},
 {ref:'R12',type:'resistor',value:10000,pins:['OUT_EN','R12.2']},
 {ref:'D2',type:'diode',value:0.72,saturationCurrent:2.52e-09,ideality:1.752,seriesResistance:0.568,pins:['D2.A','D2.K']},
 {ref:'R13',type:'resistor',value:100000,pins:['R12.2','GND']},
 {ref:'R14',type:'resistor',value:220,pins:['BASES','OUT+']},
 {ref:'R11',type:'resistor',value:33000,pins:['D2.K','R11.2']},
 {ref:'D1',type:'diode',value:0.72,saturationCurrent:2.52e-09,ideality:1.752,seriesResistance:0.568,pins:['VRAW','D2.A']},
 {ref:'R16',type:'resistor',value:0.22,pins:['Q5.E','OUT+']},
 {ref:'Q2',type:'pnp',value:100,saturationCurrent:1e-13,pins:['DRV','D2.K','Q2.E']},
 {ref:'Q3',type:'npn',value:100,saturationCurrent:1e-13,pins:['VBUCK','DRV','BASES']},
 {ref:'D3',type:'diode',value:0.9,pins:['OUT+','VBUCK']},
 {ref:'R_S1',type:'resistor',value:0.05,pins:['GND','S-']},
 {ref:'R10',type:'resistor',value:47,pins:['VRAW','Q2.E']},
 {ref:'Q7',type:'npn',value:290,saturationCurrent:1.8e-14,pins:['R11.2','R12.2','TS1.2']},
 {ref:'R21',type:'resistor',value:910,pins:['VFB','R21.2']},
 {ref:'U6',type:'opampsupply',value:400000,gbw:600000,slewRate:300000,lowHeadroom:1.5,outputResistance:60,pins:{'IN+':'U6.IN+','IN−':'U6.IN-','V+':'+12V_P','V−':'-5V_P',OUT:'U6.OUT'}},
 {ref:'U4',type:'opampsupply',value:400000,gbw:600000,slewRate:300000,lowHeadroom:1.5,outputResistance:60,pins:{'IN+':'U4.IN+','IN−':'U4.IN-','V+':'+12V_P','V−':'-5V_P',OUT:'U4.OUT'}},
 {ref:'R24',type:'resistor',value:10000,pins:['R24.1','U4.IN-']},
 {ref:'Q8',type:'npn',value:150,saturationCurrent:3e-14,pins:['DRV','Q8.B','Q8.E']},
 {ref:'R26',type:'resistor',value:2200,pins:['U4.OUT','Q8.B']},
 {ref:'R27',type:'resistor',value:33,pins:['Q8.E','GND']},
 {ref:'R36',type:'resistor',value:2200,pins:['U6.IN-','C24.1']},
 {ref:'R22',type:'resistor',value:1000,pins:['VFB','U4.IN+']},
 {ref:'R23',type:'resistor',value:1000,pins:['VSET','R24.1']},
 {ref:'R20',type:'resistor',value:15000,pins:['OUT+','VFB']},
 {ref:'VPS1',type:'dc',value:36,pins:['VRAW','S-']},
 {ref:'VPS2',type:'dc',value:12,pins:['+12V_P','GND']},
 {ref:'VEN',type:'dc',value:3.3,pins:['OUT_EN','GND']},
 {ref:'RV2',type:'resistor',value:90,pins:['R21.2','GND']},
 {ref:'VREF1',type:'dc',value:1.25,pins:['REFB','S-']},
 {ref:'U1',type:'opampsupply',value:10000,gbw:20000,slewRate:1000000,highHeadroom:0.6,lowHeadroom:0,outputResistance:0.05,pins:{'IN+':'REFB','IN−':'FB_BUCK','V+':'VRAW','V−':'S-',OUT:'VBUCK'}},
];
test('el punto de operación de una fuente lineal con dos lazos se encuentra con cualquier carga',()=>{
 for(const [reference,load]of [[1.875,8],[1.875,10],[1.875,12],[1.875,15],[1.875,30],[1.875,120],[1.25,12],[1.25,30],[.75,18]]){
  const {project}=buildProject({parts:[...supply,{ref:'VSET',type:'dc',value:reference,pins:['VSET','GND']},{ref:'RL',type:'resistor',value:load,pins:['OUT+','GND']}]}),r=simulate(project,{mode:'dc',semiconductors:'physical',initialConditions:'op'});
  near(r.series[0].readings[project.components.find(c=>c.ref==='RL').id].voltage,16*reference,.02);
 }
});
