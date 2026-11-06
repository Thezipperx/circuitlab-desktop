// Example circuits for dependent sources, net labels and the frequency-domain
// analyses. Coordinates follow the 10-unit grid; every wire is orthogonal.
import {makeComponent,pins} from './catalog.mjs';

function sheet(name,description){
 const p={version:1,id:crypto.randomUUID(),name,description,components:[],wires:[]};
 const add=(type,x,y,rotation=0,extra={})=>{const c=makeComponent(type,x,y,p.components);c.rotation=rotation;Object.assign(c,extra);p.components.push(c);return c;};
 const wire=(...points)=>{p.wires.push({id:crypto.randomUUID(),points:points.map(q=>({x:q.x,y:q.y}))});};
 const ground=(point,extra=30)=>add('ground',point.x,point.y+extra);
 const label=(point,net,offset=30)=>{const c=add('netlabel',point.x,point.y-offset,0,{net});return c;};
 const pin=(c,i)=>pins(c)[i];
 return {p,add,wire,ground,label,pin};
}
const transient=(duration,steps,a,b,extra={})=>({mode:'transient',duration,steps,speed:'auto',channelA:a.ref,channelB:b.ref,...extra});

function generator(){
 const {p,add,wire,ground,pin}=sheet('Generador de funciones · onda triangular','Cambiá la forma de onda en Propiedades. La red RC integra la cuadrada y filtra la triangular.');
 const v=add('funcgen',300,300,90,{waveform:2,frequency:1000,value:5}),r=add('resistor',500,250,0,{value:1000}),c=add('capacitor',620,300,90,{value:1e-7});
 wire(pin(v,0),pin(r,0));wire(pin(r,1),pin(c,0));wire(pin(c,1),pin(v,1));ground(pin(v,1));
 p.simulation=transient(.004,400,v,c);return p;
}
function dependent(type){
 const names={vcvs:['Fuente E · amplificador ideal de tensión','La salida copia la entrada multiplicada por 10, sin cargar a la fuente.'],vccs:['Fuente G · transconductancia','1 mA/V sobre 1 kΩ: la tensión de salida coincide con la de entrada.'],ccvs:['Fuente H · transresistencia','La corriente de 1 kΩ se convierte en tensión con 1000 V/A.'],cccs:['Fuente F · espejo de corriente ideal','La corriente de control se replica multiplicada por 10.']}[type];
 const {p,add,wire,ground,pin}=sheet(...names),source=add('ac',300,300,90,{value:1,frequency:1000}),device=add(type,500,300),load=add('resistor',680,300,90,{value:1000});
 if(type==='ccvs'||type==='cccs'){
  const sense=add('resistor',370,250,0,{value:1000});
  wire(pin(source,0),pin(sense,0));wire(pin(sense,1),{x:430,y:250},{x:430,y:280},pin(device,0));wire(pin(device,1),{x:430,y:320},{x:430,y:350});
 }else{
  wire(pin(source,0),{x:420,y:250},{x:420,y:280},pin(device,0));wire(pin(device,1),{x:420,y:320},{x:420,y:350});
 }
 wire(pin(device,2),{x:600,y:280},{x:600,y:250},pin(load,0));wire(pin(device,3),{x:550,y:350});wire(pin(load,1),pin(source,1));ground(pin(source,1));
 p.simulation=transient(.004,400,source,load);return p;
}
function labels(){
 const {p,add,wire,ground,label,pin}=sheet('Etiquetas de red · alimentación sin cables','Dos etiquetas con el mismo nombre son la misma red, aunque ningún cable las una.');
 const v=add('dc',300,300,90,{value:9}),r=add('resistor',600,300,90,{value:1000}),led=add('led',600,450,90);
 const a=label(pin(v,0),'VCC',60),b=label(pin(r,0),'VCC',60);
 wire(pin(a,0),pin(v,0));wire(pin(b,0),pin(r,0));ground(pin(v,1));wire(pin(r,1),pin(led,0));ground(pin(led,1));
 p.simulation={mode:'dc',duration:.02,steps:400,speed:'auto',channelA:v.ref,channelB:led.ref};return p;
}

const lab=[
 {id:'lab-rc-bode',name:'Bode · filtro RC paso bajo',description:'Abrí Análisis → Respuesta en frecuencia: corte en 159 Hz, −20 dB por década y −45° en el corte.',build(){
  const {p,add,wire,ground,pin}=sheet(this.name,this.description),v=add('ac',300,300,90,{value:1,frequency:159}),r=add('resistor',480,250,0,{value:1000}),c=add('capacitor',620,300,90,{value:1e-6});
  wire(pin(v,0),pin(r,0));wire(pin(r,1),pin(c,0));wire(pin(c,1),pin(v,1));ground(pin(v,1));p.simulation=transient(.02,400,v,c);return p;
 }},
 {id:'lab-rlc',name:'Bode · RLC serie resonante',description:'Resonancia en 5,03 kHz. Barré R para ver cómo cambia el factor de calidad.',build(){
  const {p,add,wire,ground,pin}=sheet(this.name,this.description),v=add('ac',260,300,90,{value:1,frequency:5033}),l=add('inductor',400,250,0,{value:1e-3}),c=add('capacitor',560,250,0,{value:1e-6}),r=add('resistor',680,300,90,{value:10});
  wire(pin(v,0),pin(l,0));wire(pin(l,1),pin(c,0));wire(pin(c,1),pin(r,0));wire(pin(r,1),pin(v,1));ground(pin(v,1));p.simulation=transient(.002,400,v,r);return p;
 }},
 {id:'lab-lc-tank',name:'Tanque LC · energía conservada',description:'El capacitor arranca cargado a 5 V. Gear-2 conserva la oscilación; compará con Euler en Simulación.',build(){
  const {p,add,wire,ground,pin}=sheet(this.name,this.description),c=add('capacitor',340,300,90,{value:1e-6,ic:5}),l=add('inductor',600,300,90,{value:1e-3});
  wire(pin(c,0),pin(l,0));wire(pin(c,1),pin(l,1));ground(pin(c,1));p.simulation=transient(.004,800,c,l,{playback:'single'});return p;
 }},
 {id:'lab-ce-amp',name:'Amplificador en emisor común',description:'Polarización por divisor, ganancia cercana a −RC/RE con CE desconectado. Usá Punto de operación y Respuesta en frecuencia.',build(){
  const {p,add,wire,ground,label,pin}=sheet(this.name,this.description);
  const vcc=add('dc',160,300,90,{value:12}),a=label(pin(vcc,0),'VCC',60),vin=add('ac',260,520,90,{value:.01,frequency:1000}),cin=add('capacitor',380,400,0,{value:1e-5});
  const r1=add('resistor',500,280,90,{value:47000}),r2=add('resistor',500,520,90,{value:10000}),q=add('npn',640,400,0,{value:150});
  const rc=add('resistor',640,240,90,{value:4700}),re=add('resistor',640,520,90,{value:1000}),ce=add('electrolytic',760,520,90,{value:1e-4}),cout=add('capacitor',800,350,0,{value:1e-5}),rl=add('resistor',920,420,90,{value:100000});
  const b=label(pin(r1,0),'VCC',50),c=label(pin(rc,0),'VCC',50);
  wire(pin(a,0),pin(vcc,0));ground(pin(vcc,1));wire(pin(b,0),pin(r1,0));wire(pin(c,0),pin(rc,0));
  wire(pin(vin,0),{x:260,y:400},pin(cin,0));wire(pin(cin,1),pin(q,1));wire(pin(r1,1),{x:500,y:400});wire(pin(r2,0),{x:500,y:400});
  wire(pin(rc,1),pin(q,0));wire(pin(q,0),{x:640,y:350},pin(cout,0));wire(pin(q,2),pin(re,0));wire(pin(re,0),{x:760,y:470},pin(ce,0));
  wire(pin(cout,1),{x:920,y:350},pin(rl,0));
  ground(pin(vin,1));ground(pin(r2,1));ground(pin(re,1));ground(pin(ce,1));ground(pin(rl,1));
  p.simulation=transient(.005,500,vin,rl,{initialConditions:'op',playback:'single'});return p;
 }},
 {id:'lab-opamp-inverting',name:'Inversor con amplificador operacional',description:'Ganancia −Rf/Rin = −10. El GBW de 1 MHz limita el ancho de banda a unos 91 kHz en el análisis AC.',build(){
  const {p,add,wire,ground,pin}=sheet(this.name,this.description),v=add('ac',240,370,90,{value:.5,frequency:1000}),rin=add('resistor',360,320,0,{value:1000}),u=add('opamp',560,300,0,{value:100000,rail:12,gbw:1e6}),rf=add('resistor',560,390,0,{value:10000}),load=add('resistor',720,370,90,{value:10000});
  wire(pin(v,0),pin(rin,0));wire(pin(rin,1),pin(u,1));wire(pin(rf,0),{x:460,y:390},{x:460,y:320});wire(pin(rf,1),{x:640,y:390},{x:640,y:300});wire(pin(u,2),{x:720,y:300},pin(load,0));wire(pin(u,0),{x:490,y:280},{x:490,y:420});wire(pin(load,1),pin(v,1));ground(pin(v,1));
  p.simulation=transient(.004,400,v,load);return p;
 }},
 {id:'lab-sallen-key',name:'Sallen-Key · paso bajo de 2.º orden',description:'Butterworth con corte cercano a 1 kHz: −40 dB por década. Compará con el filtro RC de primer orden.',build(){
  const {p,add,wire,ground,pin}=sheet(this.name,this.description),v=add('ac',200,380,90,{value:1,frequency:1000}),r1=add('resistor',320,280,0,{value:11250}),r2=add('resistor',460,280,0,{value:11250});
  const c1=add('capacitor',460,180,0,{value:2e-8}),c2=add('capacitor',540,380,90,{value:1e-8}),u=add('opamp',680,300,0,{value:100000,rail:12,gbw:1e7});
  wire(pin(v,0),{x:200,y:280},pin(r1,0));wire(pin(r1,1),pin(r2,0));wire(pin(c1,0),{x:390,y:180},{x:390,y:280});wire(pin(r2,1),{x:540,y:280},{x:630,y:280});wire(pin(c2,0),{x:540,y:280});
  wire(pin(c1,1),{x:760,y:180},{x:760,y:300});wire(pin(u,2),{x:760,y:300});wire(pin(u,1),{x:610,y:320},{x:610,y:360},{x:760,y:360},{x:760,y:300});wire(pin(c2,1),pin(v,1));ground(pin(v,1));
  p.simulation=transient(.005,500,v,u);return p;
 }},
 {id:'lab-bjt-curves',name:'Curvas de salida de un NPN',description:'Barrido DC de VCE con una familia de corrientes de base: muestra saturación, zona activa y efecto Early.',build(){
  const {p,add,wire,ground,pin}=sheet(this.name,this.description),ib=add('current',300,380,270,{value:2e-5}),q=add('npn',480,380,0,{value:100}),m=add('ammeter',640,300,180),vce=add('dc',780,380,90,{value:5});
  wire(pin(ib,1),{x:430,y:330},pin(q,1));wire(pin(q,0),{x:480,y:300},pin(m,1));wire(pin(m,0),{x:780,y:300},pin(vce,0));wire(pin(q,2),{x:480,y:460});wire(pin(ib,0),{x:300,y:460},{x:780,y:460},pin(vce,1));ground({x:480,y:460});
  p.simulation={mode:'dc',duration:.02,steps:400,speed:'auto',channelA:q.ref,channelB:m.ref};return p;
 }},
 {id:'lab-wheatstone',name:'Puente de Wheatstone',description:'Calculá el equivalente de Thévenin entre las dos ramas y mirá cómo el desbalance cambia VTH.',build(){
  const {p,add,wire,ground,pin}=sheet(this.name,this.description),v=add('dc',240,360,90,{value:10}),r1=add('resistor',440,260,90,{value:1000}),r2=add('resistor',440,460,90,{value:1000}),r3=add('resistor',640,260,90,{value:1000}),r4=add('resistor',640,460,90,{value:1100}),load=add('resistor',540,360,0,{value:10000});
  wire(pin(v,0),{x:240,y:180},{x:640,y:180},pin(r3,0));wire(pin(r1,0),{x:440,y:180});wire(pin(r1,1),pin(r2,0));wire(pin(r3,1),pin(r4,0));wire(pin(load,0),{x:440,y:360});wire(pin(load,1),{x:640,y:360});wire(pin(r2,1),{x:440,y:540});wire(pin(r4,1),{x:640,y:540},{x:240,y:540},pin(v,1));ground({x:440,y:540});
  p.simulation={mode:'dc',duration:.02,steps:400,speed:'auto',channelA:load.ref,channelB:r4.ref};return p;
 }},
];

export const controlExamples=[
 {type:'funcgen',build:generator},
 ...['vcvs','vccs','ccvs','cccs'].map(type=>({type,build:()=>dependent(type)})),
 {type:'netlabel',build:labels},
];
export const labExamples=lab.map(e=>({id:e.id,name:e.name,description:e.description,category:'Análisis',available:true,build:()=>e.build()}));
