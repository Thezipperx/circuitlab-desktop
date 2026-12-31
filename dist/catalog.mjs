export {parseValue} from './values.mjs';
import {extraPins} from './pin-layouts.mjs';
import {extendedTypes,modelDefaults} from './model-definitions.mjs';
import {knownCatalog} from './known-components.mjs';
import {stripCatalog} from './led-strips.mjs';
import {industrialCatalog} from './industrial-devices.mjs';
import {defaultSketches,boardSpecs,boardCatalog} from './mcu-board.mjs';
import {controlCatalog} from './control-devices.mjs';
import {proCatalog} from './pro-devices.mjs';
import {supplyCatalog} from './supply-devices.mjs';
import {logicCatalog} from './logic-devices.mjs';
import {arrayCatalog} from './array-devices.mjs';
import {powerCatalog} from './power-devices.mjs';
import {panelCatalog} from './panel-devices.mjs';
import {coupledCatalog} from './coupled-devices.mjs';
import {controllerCatalog} from './converter-control.mjs';
import {busCatalog} from './bus-devices.mjs';
import {interferenceCatalog} from './interference.mjs';
const c=(type,name,category,symbol,value,unit,prefix,model='linear',extra={})=>({type,name,category,symbol,value,unit,prefix,model,...extra});
export const catalog=[
 c('resistor','Resistencia','Pasivos','resistor',1000,'Ω','R'),c('capacitor','Capacitor','Pasivos','capacitor',.000001,'F','C','linear',{ic:0}),c('inductor','Inductor','Pasivos','inductor',.01,'H','L','linear',{ic:0}),c('pot','Potenciómetro','Pasivos','pot',10000,'Ω','RV','linear',{position:.5}),c('electrolytic','Capacitor electrolítico','Pasivos','capacitor',.0001,'F','C','linear',{ic:0}),c('fuse','Fusible ideal','Pasivos','resistor',.01,'Ω','F'),c('ldr','Fotoresistencia','Pasivos','resistor',10000,'Ω','R'),c('thermistor','Termistor (R fija)','Pasivos','resistor',10000,'Ω','RT'),
 c('dc','Fuente de tensión DC','Fuentes','source',5,'V','V'),c('battery','Batería ideal','Fuentes','battery',9,'V','BT'),c('ac','Fuente senoidal','Fuentes','ac',5,'V pico','V','linear',{frequency:100,offset:0,phase:0}),c('pulse','Generador de pulsos','Fuentes','pulse',5,'V','V','linear',{frequency:100,duty:.5}),c('current','Fuente de corriente','Fuentes','current',.001,'A','I'),c('ground','Tierra / referencia','Fuentes','ground',0,'','GND'),
 c('diode','Diodo de silicio','Semiconductores','diode',.7,'V umbral','D','nonlinear'),c('schottky','Diodo Schottky','Semiconductores','diode',.3,'V umbral','D','nonlinear'),c('zener','Diodo Zener','Semiconductores','diode',5.1,'V Zener','DZ','nonlinear'),c('led','LED','Semiconductores','led',2,'V umbral','D','nonlinear'),c('npn','Transistor NPN','Semiconductores','npn',100,'β','Q','nonlinear',{earlyVoltage:100,saturationCurrent:1e-14}),c('pnp','Transistor PNP','Semiconductores','pnp',100,'β','Q','nonlinear',{earlyVoltage:100,saturationCurrent:1e-14}),c('nmos','MOSFET canal N','Semiconductores','mos',2,'V umbral','M','nonlinear',{transconductance:.1,lambda:.01}),c('pmos','MOSFET canal P','Semiconductores','mos',-2,'V umbral','M','nonlinear',{transconductance:.1,lambda:.01}),c('opamp','Amplificador operacional','Analógicos','opamp',10000,'ganancia','U','nonlinear',{rail:12,gbw:1e6}),c('comparator','Comparador','Analógicos','opamp',100000,'ganancia','U','nonlinear',{rail:5}),
 c('switch','Interruptor','Control','switch',1,'cerrado','SW'),c('button','Pulsador','Control','switch',0,'cerrado','SW'),c('relay','Relé','Control','box',12,'V bobina','K','symbol'),c('transformer','Transformador','Control','box',10,'relación','T','symbol'),c('motor','Motor DC','Control','box',12,'V nominal','M','symbol'),c('lamp','Lámpara (R fija)','Control','lamp',100,'Ω','H'),
 ...['and','or','not','nand','nor','xor','xnor','buffer'].map(t=>c(t,({and:'AND',or:'OR',not:'NOT',nand:'NAND',nor:'NOR',xor:'XOR',xnor:'XNOR',buffer:'Buffer'})[t],'Digitales','gate',5,'V lógico','U','nonlinear')),c('logic','Entrada lógica','Digitales','logic',5,'V','IN'),c('clock','Reloj digital','Digitales','pulse',5,'V','CLK','linear',{frequency:100,duty:.5}),c('dff','Flip-flop D','Digitales','box',5,'V','U','symbol'),c('counter','Contador binario','Digitales','box',5,'V','U','symbol'),c('mux','Multiplexor','Digitales','box',5,'V','U','symbol'),c('display','Display de 7 segmentos','Digitales','box',5,'V','DS','symbol'),
 c('voltmeter','Voltímetro','Instrumentos','meter',0,'V','VM'),c('ammeter','Amperímetro','Instrumentos','meter',0,'A','AM'),c('probe','Sonda de tensión','Instrumentos','probe',0,'V','TP'),c('ohmmeter','Ohmímetro','Instrumentos','meter',0,'Ω','OM','symbol'),
 ...[['arduino','Arduino Uno'],['esp32','ESP32'],['555','Temporizador NE555'],['regulator','Regulador 7805'],['crystal','Cristal de cuarzo'],['jfet','Transistor JFET'],['scr','Tiristor SCR'],['triac','TRIAC'],['bridge','Puente rectificador'],['optocoupler','Optoacoplador'],['speaker','Altavoz'],['buzzer','Buzzer'],['servo','Servomotor'],['connector','Conector'],['dip','DIP switch'],['seven','Decoder BCD'],['adc','Conversor ADC'],['dac','Conversor DAC']].map(([t,n])=>c(t,n,t==='arduino'||t==='esp32'?'Microcontroladores':'Otros','box',5,'V','U','symbol')),
];
catalog.push(...knownCatalog,...stripCatalog,...industrialCatalog,...controlCatalog,...proCatalog,...supplyCatalog,...arrayCatalog,...powerCatalog,...panelCatalog,...coupledCatalog,...controllerCatalog,...busCatalog,...logicCatalog,...interferenceCatalog);
catalog.push(...boardCatalog);
for(const d of catalog)if(boardSpecs[d.type])Object.assign(d,{model:'dynamic',firmware:defaultSketches[d.type],libraries:[],serialInput:'',outputResistance:boardSpecs[d.type].resistance,quiescentCurrent:boardSpecs[d.type].consumption});
const nominalOverrides={esp32:{name:'ESP32 Dev Module',value:3.3,unit:'V'},crystal:{value:16e6,unit:'Hz'},speaker:{value:8,unit:'Ω'},bridge:{value:.7,unit:'V umbral'},optocoupler:{value:100,unit:'% CTR'},connector:{value:2,unit:'contactos'},jfet:{value:-2,unit:'V corte'},scr:{value:.01,unit:'A puerta'},triac:{value:.01,unit:'A puerta'}};
for(const d of catalog)if(nominalOverrides[d.type])Object.assign(d,nominalOverrides[d.type]);
for(const d of catalog)if(extendedTypes.includes(d.type))Object.assign(d,{model:'dynamic'},modelDefaults(d.type));
Object.assign(catalog.find(c=>c.type==='dip'),{value:0,unit:'máscara (0–7)'});
for(const c of catalog){if(c.type==='thermistor'){c.name='Termistor NTC';c.temperature=25;c.beta=3950;}if(c.type==='ldr'){c.illumination=100;c.referenceLux=100;c.gamma=.7;}}
export const byType=Object.assign(Object.create(null),Object.fromEntries(catalog.map(c=>[c.type,c])));
// Parts imported from KiCad with no model here: known to the editor, not to the library.
byType.kicadpart={type:'kicadpart',name:'Componente KiCad',category:'Otros',symbol:'box',value:0,unit:'',prefix:'U',model:'symbol'};
// A part made with a piece of a circuit: what it is comes inside of it. See blocks.mjs.
byType.block={type:'block',name:'Bloque',category:'Bloques',symbol:'box',value:0,unit:'',prefix:'X',model:'linear'};
export const gateTypes=['and','or','not','nand','nor','xor','xnor','buffer'];
function drawnPins(c){let p;if(c.art?.pins)p=c.art.pins;else if(c.type==='kicadpart'){const list=c.pinList||[],half=Math.ceil(list.length/2);p=list.map((_,i)=>i<half?[-60,(i-Math.floor(half/2))*20]:[60,(i-half-Math.floor((list.length-half)/2))*20]);}else if(Object.hasOwn(extraPins,c.type))p=extraPins[c.type].map(p=>[p.x,p.y]);else if(['ground','probe'].includes(c.type))p=[[0,-30]];else if(['npn','pnp','nmos','pmos'].includes(c.type))p=[[0,-50],[-50,0],[0,50]];else if(['opamp','comparator'].includes(c.type))p=[[-50,-20],[-50,20],[50,0]];else if(gateTypes.includes(c.type))p=['not','buffer'].includes(c.type)?[[-50,0],[50,0]]:[[-50,-20],[-50,20],[50,0]];else if(c.type==='pot')p=[[-50,0],[50,0],[0,40]];else p=[[-50,0],[50,0]];if(c.mirror)p=p.map(([x,y])=>[-x,y]);let a=(c.rotation||0)*Math.PI/180;return p.map(([x,y])=>({x:c.x+Math.round(x*Math.cos(a)-y*Math.sin(a)),y:c.y+Math.round(x*Math.sin(a)+y*Math.cos(a))}));}
// Terminals with no place on the sheet, such as a chip's supply pins kept in another unit of its
// KiCad symbol, reach their net by name. An empty name leaves the terminal alone.
export function pins(c){
 if(c.ends)return c.ends; // a piece of real cable, between two points of the drawing
 const list=drawnPins(c);
 if(c.netPins)for(const [index,net]of Object.entries(c.netPins))if(list[index])list[index]={x:c.x,y:c.y,net,key:net?'net:'+net:'open:'+c.id+':'+index};
 return list;
}
export const pinKey=p=>p.key??`${p.x},${p.y}`;
// A unit that is a word takes no prefix: "100000 ganancia", not "100 kganancia". Nor does a power, where it would be raised too: mV² are (mV)².
export function format(v,unit='',digits=4){if(!Number.isFinite(v))return '—';if(v===0)return '0'+(unit?' '+unit:'');if(/^[a-záéíóúñ]{4}/.test(unit))return Number(v.toPrecision(4))+' '+unit;if(/^(?:1\/|√|[^·/]*[²³⁴^])/.test(unit))return Number(v.toPrecision(digits))+' '+unit;const scales=[[1e9,'G'],[1e6,'M'],[1e3,'k'],[1,''],[1e-3,'m'],[1e-6,'µ'],[1e-9,'n'],[1e-12,'p']];const [s,p]=scales.find(([s])=>Math.abs(v)>=s)||scales.at(-1);return `${Number((v/s).toPrecision(digits))} ${p}${unit}`.trim();}
export function makeComponent(type,x,y,components=[]){const d=typeof type==='string'&&Object.hasOwn(byType,type)?byType[type]:null;if(!d)throw Error('Componente desconocido');const taken=new Set(components.map(c=>c.ref));let n=1;while(taken.has(d.prefix+n))n++;return {...d,id:crypto.randomUUID(),ref:d.prefix+n,x,y,rotation:0};}
