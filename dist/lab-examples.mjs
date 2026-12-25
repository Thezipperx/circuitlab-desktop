// Example circuits for dependent sources, net labels and the frequency-domain
// analyses. Coordinates follow the 10-unit grid; every wire is orthogonal.
import {makeComponent,pins} from './catalog.mjs';
import {limitExamples} from './limit-examples.mjs';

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

// ---- Real cables and what comes from outside -----------------------------------------------------------
// Two lamps at the end of the same 15 m, each with its own section of copper.
function cableDrop(){
 const {p,add,wire,ground,pin}=sheet(this.name,this.description),loads=[];
 [[300,.75],[560,4]].forEach(([y,section])=>{
  const v=add('dc',240,y,90,{value:12,ratings:{maxCurrent:20}}),lamp=add('bulb',760,y,90,{value:12,nominalPower:55,ratings:{maxPower:80}});loads.push(lamp);
  for(const i of [0,1]){wire(pin(v,i),pin(lamp,i));p.wires.at(-1).cable={length:15,section,kind:0,fast:0};}
  ground(pin(v,1));
 });
 p.simulation=transient(.4,400,...loads,{quantityA:'power',quantityB:'power'});return p;
}
// The same weak signal through 20 m of each kind of cable, with a mains cable nearby.
function cableNoise(){
 const {p,add,wire,ground,pin}=sheet(this.name,this.description),loads=[];
 [0,1,2].forEach(kind=>{
  const y=300+kind*220,v=add('funcgen',240,y,90,{value:.2,frequency:10}),r=add('resistor',370,y-50,0,{value:1000}),load=add('resistor',880,y,90,{value:1e6});loads.push(load);
  wire(pin(v,0),pin(r,0));wire(pin(r,1),pin(load,0));p.wires.at(-1).cable={length:20,section:.22,kind,fast:0};ground(pin(v,1));ground(pin(load,1));
 });
 add('emi',640,120,0);p.simulation=transient(.1,2000,loads[0],loads[2],{channelC:loads[1].ref});return p;
}
// A resistance alone does not explain this one: the front of a pulse meets the inductance of the cable.
function cableEdge(){
 const {p,add,wire,ground,pin}=sheet(this.name,this.description),loads=[];
 [[300,25],[540,470]].forEach(([y,series])=>{
  const v=add('pulse',240,y,90,{value:5,frequency:1e6}),r=add('resistor',370,y-50,0,{value:series}),input=add('capacitor',800,y,90,{value:1.5e-11}),leak=add('resistor',920,y,90,{value:1e6});loads.push(input);
  wire(pin(v,0),pin(r,0));wire(pin(r,1),pin(input,0));p.wires.at(-1).cable={length:3,section:.14,kind:0,fast:1};wire(pin(input,0),pin(leak,0));wire(pin(input,1),pin(leak,1));ground(pin(v,1));ground(pin(input,1));
 });
 p.simulation=transient(2e-6,2000,...loads,{timestep:'adaptive'});return p;
}
const lab=[
 {id:'lab-cable-drop',name:'Cables reales · caída en una línea de 12 V',category:'Cables y ruido',description:'Dos lámparas de 55 W a 15 m de la batería, una con cable de 0.75 mm² y otra con 4 mm². Seleccioná un cable para ver su caída y sus pérdidas.',build:cableDrop},
 {id:'lab-cable-noise',name:'Cables reales · ruido en 20 m de cable',category:'Cables y ruido',description:'La misma señal débil llega por un hilo suelto, un par trenzado y un cable blindado, al lado de una instalación de 220 V.',build:cableNoise},
 {id:'lab-cable-edge',name:'Cables reales · rebotes en un flanco rápido',category:'Cables y ruido',description:'Tres metros de cable hacen oscilar un pulso de 1 MHz al llegar a una entrada CMOS. Con 470 Ω en serie la oscilación casi desaparece.',build:cableEdge},
 {id:'lab-buck',name:'Convertidor buck 24 V a 12 V',description:'Fuente conmutada a 50 kHz con interruptor controlado. Paso adaptativo recomendado.',build:buck},
 {id:'lab-boost',name:'Convertidor boost 12 V a 24 V',description:'Elevador conmutado a 50 kHz. Observá la corriente del inductor.',build:boost},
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

// Two-terminal part fed by a source through a series resistor, to ground.
function shunt(type,title,description,{source='ac',sourceExtra={},series=1000,rotation=90,extra={},duration=.04,steps=800}={}){
 const {p,add,wire,ground,pin}=sheet(title,description),v=add(source,300,300,90,sourceExtra),r=add('resistor',470,250,0,{value:series}),d=add(type,640,300,rotation,extra);
 const a=rotation===90?0:1,b=1-a;
 wire(pin(v,0),pin(r,0));wire(pin(r,1),pin(d,a));wire(pin(d,b),pin(v,1));ground(pin(v,1));
 p.simulation=transient(duration,steps,v,d);return p;
}
// Source and a load resistor.
function supply(type,title,description,extra,load,duration=.02){
 const {p,add,wire,ground,pin}=sheet(title,description),v=add(type,300,300,90,extra),r=add('resistor',600,300,90,{value:load});
 wire(pin(v,0),pin(r,0));wire(pin(r,1),pin(v,1));ground(pin(v,1));
 p.simulation=transient(duration,400,v,r);return p;
}
// Chip with one source per input and one load per output. Rows sit half a pin
// pitch off the pin grid, so fan-out corners never land on another wire.
function chipSheet(type,title,description,inputs,duration=.5){
 const {p,add,wire,ground,pin}=sheet(title,description),chip=add(type,700,500),all=pins(chip),left=all.map((q,i)=>({q,i})).filter(e=>e.q.x<700),right=all.map((q,i)=>({q,i})).filter(e=>e.q.x>700),row=(i,n)=>510+(i-(n-1)/2)*60;
 const active=left.filter(e=>e.i in inputs),clear=(y,q)=>(y-q.y)%20===0?y+10:y;
 active.forEach((e,i)=>{
  const spec=inputs[e.i],y=clear(row(i,active.length),left[0].q),track=400+i*10,source=typeof spec==='number'?add('dc',260,y,180,{value:spec}):add('clock',260,y,180,{value:5,duty:.5,...spec});
  wire(pin(source,0),{x:track,y},{x:track,y:e.q.y},e.q);ground(pin(source,1));
 });
 for(const e of left)if(!(e.i in inputs))ground(e.q);
 let firstLoad=null;
 right.forEach((e,i)=>{
  const y=clear(row(i,right.length),right[0].q),track=800+i*10,load=add('resistor',1000,y,0,{value:10000});
  wire(e.q,{x:track,y:e.q.y},{x:track,y},pin(load,0));ground(pin(load,1));firstLoad=firstLoad||load;
 });
 p.simulation=transient(duration,500,p.components.find(c=>c.type==='clock')||p.components.find(c=>c.type==='dc'),firstLoad,{playback:'single'});return p;
}
function threePhase(){
 const {p,add,wire,ground,pin}=sheet('Fuente trifásica · carga en estrella','Tres fases equilibradas sobre cargas de 100 Ω: el neutro no lleva corriente.'),v=add('threephase',300,300,0,{value:325,frequency:50}),loads=[0,1,2].map(i=>add('resistor',450,270+i*30,0,{value:100}));
 loads.forEach((load,i)=>wire(pin(v,i),pin(load,0)));wire(pin(loads[0],1),pin(loads[2],1));wire(pin(loads[2],1),{x:500,y:390},{x:250,y:390},pin(v,3));ground({x:250,y:390});
 p.simulation=transient(.04,800,loads[0],loads[1]);return p;
}
function transistorStage(type,title,description,value,supplyVoltage,load,drive){
 const {p,add,wire,ground,pin}=sheet(title,description),q=add(type,500,400,0,{value}),rc=add('resistor',500,250,90,{value:load}),v=add('dc',700,300,90,{value:supplyVoltage}),rb=add('resistor',350,400,0,{value:drive.resistance}),s=add(drive.source,220,460,90,drive.extra);
 wire(pin(rc,1),pin(q,0));wire(pin(q,1),pin(rb,1));wire(pin(rb,0),{x:220,y:400},pin(s,0));wire(pin(rc,0),{x:500,y:180},{x:700,y:180},pin(v,0));ground(pin(q,2));ground(pin(s,1));ground(pin(v,1));
 p.simulation=transient(drive.duration||.01,500,s,q);return p;
}
function reference(){
 const {p,add,wire,ground,pin}=sheet('TL431 · referencia de 2,5 V','Con REF unido al cátodo, el TL431 absorbe lo necesario para fijar 2,495 V.'),v=add('dc',260,350,90,{value:12}),r=add('resistor',440,250,0,{value:1000}),u=add('tl431',620,350);
 wire(pin(v,0),{x:260,y:250},pin(r,0));wire(pin(r,1),{x:620,y:250},pin(u,0));wire(pin(u,0),{x:520,y:300},{x:520,y:350},pin(u,1));wire(pin(u,2),{x:620,y:440},{x:260,y:440},pin(v,1));ground({x:260,y:440});
 p.simulation={mode:'dc',duration:.02,steps:400,speed:'auto',channelA:v.ref,channelB:u.ref};return p;
}
function comparator(){
 const {p,add,wire,ground,pin}=sheet('LM393 · comparador con pull-up','Compara una senoide con 2,5 V. La salida de colector abierto necesita la resistencia a 5 V.'),u=add('lm393',560,350),sig=add('ac',260,300,90,{value:2,offset:2.5,frequency:1000}),ref=add('dc',400,460,90,{value:2.5}),rp=add('resistor',760,270,90,{value:10000}),vcc=add('dc',880,270,90,{value:5});
 wire(pin(sig,0),{x:260,y:230},{x:480,y:230},{x:480,y:330},pin(u,0));wire(pin(ref,0),{x:400,y:350},pin(u,1));ground(pin(sig,1));ground(pin(ref,1));ground(pin(u,2));wire(pin(u,3),{x:760,y:350},pin(rp,1));wire(pin(rp,0),{x:760,y:190},{x:880,y:190},pin(vcc,0));ground(pin(vcc,1));
 p.simulation=transient(.004,800,sig,u);return p;
}
function instrumentation(){
 const {p,add,wire,ground,pin}=sheet('Amplificador de instrumentación','Amplifica la diferencia de dos entradas y rechaza el modo común. Ganancia 100.'),u=add('inamp',560,350,0,{value:100,rail:13}),a=add('ac',240,300,90,{value:.01,offset:1,frequency:1000}),b=add('dc',400,460,90,{value:1}),load=add('resistor',760,420,90,{value:10000});
 wire(pin(a,0),{x:240,y:230},{x:470,y:230},{x:470,y:330},pin(u,0));wire(pin(b,0),{x:400,y:350},pin(u,1));ground(pin(a,1));ground(pin(b,1));ground(pin(u,2));wire(pin(u,3),{x:760,y:350},pin(load,0));ground(pin(load,1));
 p.simulation=transient(.004,400,a,load);return p;
}
function behavioural(){
 const {p,add,wire,ground,pin}=sheet('Fuente B · multiplicador','V(+,−) = v1·v2. Cambiá la expresión en Propiedades: sirve para limitadores, rectificadores ideales o leyes de control.'),b=add('bsource',560,350,0,{expression:'v1*v2'}),s=add('ac',240,300,90,{value:1,frequency:1000}),m=add('ac',400,470,90,{value:1,frequency:100}),load=add('resistor',760,380,90,{value:1000});
 wire(pin(s,0),{x:240,y:230},{x:470,y:230},{x:470,y:330},pin(b,0));wire(pin(m,0),{x:400,y:370},pin(b,1));ground(pin(s,1));ground(pin(m,1));wire(pin(b,2),{x:760,y:330},pin(load,0));wire(pin(b,3),{x:610,y:460},{x:760,y:460},pin(load,1));ground({x:610,y:460});
 p.simulation=transient(.02,1000,s,load);return p;
}
function controlledSwitch(){
 const {p,add,wire,ground,pin}=sheet('Interruptor controlado · conmutación de carga','Un pulso de 5 V cierra el interruptor S y aplica 12 V a la carga.'),s=add('vswitch',560,350,0,{value:2.5}),c=add('pulse',260,410,90,{value:5,frequency:1000,duty:.5}),v=add('dc',760,250,270,{value:12}),load=add('resistor',760,450,90,{value:100});
 wire(pin(c,0),{x:260,y:330},pin(s,0));wire(pin(s,1),{x:400,y:370},{x:400,y:460},pin(c,1));ground(pin(c,1));wire(pin(s,2),{x:660,y:330},{x:660,y:300},pin(v,0));wire(pin(v,1),{x:860,y:200},{x:860,y:520},{x:660,y:520});wire(pin(s,3),{x:660,y:370},{x:660,y:400},pin(load,0));wire(pin(load,1),{x:760,y:520},{x:660,y:520});ground({x:660,y:520});
 p.simulation=transient(.004,400,c,load);return p;
}
function powerMeter(){
 const {p,add,wire,ground,pin}=sheet('Vatímetro · potencia en una carga','Rama de corriente en serie y rama de tensión sobre la carga. Lee potencia instantánea, media y energía.'),v=add('ac',240,370,90,{value:10,frequency:50}),w=add('wattmeter',440,290,0),load=add('resistor',640,370,90,{value:100});
 wire(pin(v,0),{x:240,y:270},pin(w,0));wire(pin(w,1),{x:360,y:310},{x:360,y:230},{x:640,y:230},pin(load,0));wire(pin(w,2),{x:560,y:270},{x:560,y:230});wire(pin(w,3),{x:530,y:310},{x:530,y:420});wire(pin(load,1),pin(v,1));ground(pin(v,1));
 p.simulation=transient(.06,600,v,w);return p;
}
function buck(){
 const {p,add,wire,ground,label,pin}=sheet('Convertidor buck · 24 V a 12 V','Conmutación a 50 kHz con ciclo de 50 %. Observá la corriente del inductor y el rizado de salida.');
 const vin=add('dc',180,300,90,{value:24}),gate=add('pulse',240,520,90,{value:5,frequency:50000,duty:.52}),s=add('vswitch',420,270,0,{value:2.5,onResistance:.05}),d=add('schottky',560,380,270,{ratings:{maxCurrent:15,maxPower:15},value:.45}),l=add('inductor',680,250,0,{ratings:{maxCurrent:15},value:2e-4}),c=add('electrolytic',800,330,90,{value:1e-4}),load=add('resistor',920,330,90,{ratings:{maxPower:100},value:10});
 wire(pin(vin,0),{x:180,y:230},{x:520,y:230},{x:520,y:250},pin(s,2));wire(pin(s,3),{x:560,y:290},pin(d,1));wire(pin(s,3),{x:560,y:290},{x:560,y:250},pin(l,0));wire(pin(l,1),{x:800,y:250},pin(c,0));wire({x:800,y:250},{x:920,y:250},pin(load,0));
 wire(pin(gate,0),{x:240,y:250},pin(s,0));wire(pin(s,1),{x:340,y:290},{x:340,y:570},pin(gate,1));
 wire(pin(d,0),{x:560,y:450});wire(pin(c,1),{x:800,y:450});wire(pin(load,1),{x:920,y:450},{x:180,y:450},pin(vin,1));ground({x:180,y:450});ground(pin(gate,1));
 p.simulation=transient(.004,2000,l,load,{playback:'single',initialConditions:'zero'});return p;
}
function boost(){
 const {p,add,wire,ground,pin}=sheet('Convertidor boost · 12 V a 24 V','El inductor acumula energía con el interruptor cerrado y la entrega a la salida al abrirse.');
 const vin=add('dc',180,320,90,{value:12}),l=add('inductor',340,250,0,{ratings:{maxCurrent:15},value:2e-4}),s=add('vswitch',560,390,0,{value:2.5,onResistance:.05}),d=add('schottky',620,250,0,{ratings:{maxCurrent:15,maxPower:15},value:.45}),c=add('electrolytic',780,330,90,{value:1e-4}),load=add('resistor',900,330,90,{ratings:{maxPower:100},value:50}),gate=add('pulse',300,500,90,{value:5,frequency:50000,duty:.5});
 wire(pin(vin,0),{x:180,y:250},pin(l,0));wire(pin(l,1),pin(d,0));wire(pin(l,1),{x:430,y:250},{x:430,y:340},{x:640,y:340},{x:640,y:370},{x:610,y:370});wire(pin(d,1),{x:780,y:250},pin(c,0));wire(pin(c,0),{x:780,y:250},{x:900,y:250},pin(load,0));
 wire(pin(s,3),{x:640,y:410},{x:640,y:470});wire(pin(c,1),{x:780,y:470});wire(pin(load,1),{x:900,y:470},{x:180,y:470},pin(vin,1));ground({x:180,y:470});
 wire(pin(gate,0),{x:300,y:370},pin(s,0));wire(pin(s,1),{x:480,y:410},{x:480,y:550},pin(gate,1));ground(pin(gate,1));
 p.simulation=transient(.004,2000,l,load,{playback:'single'});return p;
}

export const controlExamples=[
 {type:'funcgen',build:generator},
 ...['vcvs','vccs','ccvs','cccs'].map(type=>({type,build:()=>dependent(type)})),
 {type:'netlabel',build:labels},
 {type:'note',build:()=>{const p=supply('dc','Notas de texto','Las notas documentan el plano y no afectan la simulación.',{value:5},1000);p.components.push({...makeComponent('note',420,180,p.components),text:'Divisor de prueba | Revisión A'});return p;}},
 {type:'pwl',build:()=>supply('pwl','Fuente PWL · rampa y meseta','Forma definida por pares tiempo-valor. Editá la lista en Propiedades.',{points:'0 0, 1m 5, 3m 5, 4m 0',repeat:1},1000,.012)},
 {type:'threephase',build:threePhase},
 {type:'cell',build:()=>supply('cell','Batería con resistencia interna','La tensión en bornes cae con la corriente: 12 V y 50 mΩ sobre 1 Ω.',{value:12},1)},
 {type:'solarcell',build:()=>supply('solarcell','Panel solar · punto de trabajo','Cargá el panel con distintas resistencias para recorrer su curva. Isc 5 A, Voc 21 V.',{value:5},3.4)},
 {type:'varistor',build:()=>shunt('varistor','Varistor · recorte de sobretensión','Una senoide de 300 V pico se recorta alrededor de 200 V.',{sourceExtra:{value:300,frequency:50},series:100})},
 {type:'tvs',build:()=>shunt('tvs','Diodo TVS · protección bidireccional','Limita ambos semiciclos cerca de 15 V.',{sourceExtra:{value:25,frequency:50},series:100})},
 {type:'diac',build:()=>shunt('diac','DIAC · disparo por tensión','Conmuta al superar 32 V en cada semiciclo.',{sourceExtra:{value:60,frequency:50},series:1000})},
 {type:'photodiode',build:()=>shunt('photodiode','Fotodiodo en inversa','La corriente crece con la iluminación y no depende de la tensión aplicada.',{source:'dc',sourceExtra:{value:5},series:10000,rotation:270,duration:.01,steps:100})},
 {type:'phototransistor',build:()=>shunt('phototransistor','Fototransistor con carga de colector','500 lx producen 500 µA de colector.',{source:'dc',sourceExtra:{value:5},series:1000,duration:.01,steps:100})},
 {type:'igbt',build:()=>transistorStage('igbt','IGBT · conmutación de carga','Puerta de 15 V, carga de 10 Ω a 24 V.',5,24,10,{resistance:100,source:'pulse',extra:{value:15,frequency:1000,duty:.5}})},
 {type:'darlington',build:()=>transistorStage('darlington','Darlington · ganancia en cascada','Unos 400 µA de base controlan la carga de 100 Ω.',2000,12,100,{resistance:10000,source:'dc',extra:{value:5}})},
 {type:'tl431',build:reference},
 {type:'lm393',build:comparator},
 {type:'inamp',build:instrumentation},
 {type:'bsource',build:behavioural},
 {type:'vswitch',build:controlledSwitch},
 {type:'wattmeter',build:powerMeter},
 {type:'jkff',build:()=>chipSheet('jkff','Flip-flop JK · modo conmutación','Con J y K altos, Q se invierte en cada flanco ascendente.',{0:5,1:{frequency:10},2:5})},
 {type:'srlatch',build:()=>chipSheet('srlatch','Latch SR','S a 2 Hz y R a 3 Hz: Q guarda el último pulso activo.',{0:{frequency:2,duty:.2},1:{frequency:3,duty:.2}},1)},
 {type:'dlatch',build:()=>chipSheet('dlatch','Latch D transparente','Q copia D mientras EN está alto.',{0:{frequency:7},1:{frequency:2}},1)},
 {type:'hc138',build:()=>chipSheet('hc138','74HC138 · decodificador','Tres relojes recorren las direcciones: una sola salida baja por vez.',{0:{frequency:8},1:{frequency:4},2:{frequency:2},3:5},1)},
 {type:'hc283',build:()=>chipSheet('hc283','74HC283 · sumador de 4 bits','A = 5 y B = 3 con acarreo alterno.',{0:5,1:0,2:5,3:0,4:5,5:5,6:0,7:0,8:{frequency:4}},1)},
];
export const labExamples=[...lab,...limitExamples].map(e=>({id:e.id,name:e.name,description:e.description,category:e.category||'Análisis',available:true,build:()=>e.build()}));
