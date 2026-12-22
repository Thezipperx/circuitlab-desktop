import {makeComponent,pins} from './catalog.mjs';
import {industrialPins} from './industrial-devices.mjs';
import {supplyPins,supplyGates} from './supply-devices.mjs';
const layouts={...industrialPins,...supplyPins};
const definitions={
 motorac:['Motor AC monofásico · arranque','Motor a 230 V RMS (325,3 V pico), 50 Hz y cuatro polos. El equivalente incluye arranque auxiliar ideal: observá corriente, velocidad, par y deslizamiento en transitorio.'],
 motor3ac:['Motor AC trifásico · tres fases','Tres senoidales de 230,9 V RMS por fase (400 V RMS entre líneas), a 50 Hz y fases 0°, −120° y 120°. Motor en estrella: intercambiar dos fases invierte el sentido de giro.'],
 contactor:['Contactor · potencia y auxiliares','Bobina DC de 24 V. Tres polos NO y auxiliar 13–14 alimentan cuatro cargas independientes; 21–22 NC abre su carga al atraer. La bobina está eléctricamente aislada de los contactos.'],
 solenoid:['Solenoide · carrera y retorno','Bobina de 24 V, excitada a 2 Hz con 50 % de ciclo útil. La fuerza extiende el solenoide y el resorte lo devuelve al quitar alimentación. Observá fuerza y posición en la ficha.'],
 actuator:['Actuador lineal · carrera reversible','Actuador DC de 12 V, carrera de 100 mm. El eje avanza hasta el tope y queda bloqueado; invertí la polaridad para volver. En uso real necesita finales de carrera para cortar la alimentación.'],
 limitswitch:['Final de carrera · conmutación NC/NO','Una fuente de 24 V alimenta COM. En reposo (valor 0), NC conduce; al accionar (valor 1), conduce NO. Cambiá el valor en vivo desde propiedades.'],
 hc00:['74HC00 · NAND con alimentación','Una sección NAND del 74HC00. A alterna a 5 Hz y B queda alto; Y invierte A. VCC/GND explícitos y carga de 1 kΩ.'],
 hc86:['74HC86 · XOR con alimentación','Una sección XOR del 74HC86. A y B alternan a 5 Hz y 2 Hz: Y queda alto cuando sus niveles difieren. VCC/GND explícitos y carga de 1 kΩ.'],
 cd4051:['CD4051 · señal analógica por X2','A = 0, B = 1, C = 0 eligen X2; INH = 0 habilita. X2 recibe una senoidal de 1 V pico y offset de 2,5 V. COM la entrega a una carga de 10 kΩ por el canal bidireccional de 125 Ω.'],
 hallswitch:['Sensor Hall · histéresis y pull-up','Sensor digital alimentado a 5 V, campo inicial de 8 mT y resistencia pull-up externa de 1 kΩ. OUT baja cuando B ≥ 5 mT y se libera cuando B ≤ 2 mT; cambiá el campo en Avanzadas.'],
 opampsupply:['Operacional con alimentación simple','Seguidor de tensión alimentado con +12 V y 0 V. La entrada oscila entre −2 y +14 V, y la salida se recorta cerca de cada riel. Elegí un modelo comercial para ver otra excursión.'],
 ...Object.fromEntries(Object.entries(supplyGates).map(([type,g])=>[type,[`${g.part} · ${g.name} con alimentación`,`Una sección del ${g.part}. ${g.inputs>1?'A alterna a 5 Hz y B a 2 Hz':'La entrada alterna a 5 Hz'}. VCC/GND explícitos y carga de 1 kΩ.`]])),
 cd4066:['CD4066 · llave analógica','CTRL alterna a 2 Hz y deja pasar una senoidal de 20 Hz hacia una carga de 10 kΩ mientras está alto.'],
 pjfet:['JFET canal P · corriente según la puerta','La puerta varía entre 0 y +3 V sobre la fuente: la corriente de drenador baja hasta cortarse en 2 V.'],
 regulatorneg:['Regulador negativo · −5 V','Entrada de −12 V y carga de 100 Ω. La salida queda 5 V por debajo de GND.'],
 ferrite:['Ferrite · filtro de ruido','Una señal de 100 MHz atraviesa el ferrite hacia 50 Ω: casi toda la tensión queda en el componente.'],
 bulb:['Lámpara incandescente · pico de encendido','Lámpara de 12 V y 5 W conectada a 12 V: la corriente arranca unas 15 veces más alta y baja al calentarse el filamento.']
};
function builder(type){
 const [name,description]=definitions[type],p={version:1,id:crypto.randomUUID(),name,description,components:[],wires:[]};
 const add=(kind,x,y,rotation=0,value,extra={})=>{const c=makeComponent(kind,x,y,p.components);Object.assign(c,{rotation},extra);if(value!==undefined)c.value=value;p.components.push(c);return c;};
 const wire=(...points)=>{const clean=points.filter((q,i)=>!i||q.x!==points[i-1].x||q.y!==points[i-1].y);for(let i=1;i<clean.length;i++)if(clean[i].x!==clean[i-1].x&&clean[i].y!==clean[i-1].y)throw Error('Ruta de ejemplo no ortogonal');if(clean.length>1)p.wires.push({id:crypto.randomUUID(),points:clean});};
 const ground=q=>add('ground',q.x,q.y+30),device=add(type,1000,800,0,undefined,type==='hallswitch'?{magneticField:8}:{}),layout=layouts[type];let firstSource,firstLoad;
 const bank=index=>layout.map((q,i)=>i).filter(i=>(layout[i].x<0)===(layout[index].x<0)),row=index=>{let y=810+(bank(index).indexOf(index)-(bank(index).length-1)/2)*60;const ys=pins(device).map(p=>p.y);while(ys.includes(y))y+=10;return y;};
 const track=index=>layout[index].x<0?800+bank(index).indexOf(index)*10:1120+bank(index).indexOf(index)*10;
 const fan=(index,end)=>{const q=pins(device)[index],x=track(index);wire(end,{x,y:end.y},{x,y:q.y},q);};
 const supply=(index,value,kind='dc',extra={})=>{const left=layout[index].x<0,source=add(kind,left?700:1400,row(index),left?180:0,value,extra);fan(index,pins(source)[0]);ground(pins(source)[1]);firstSource??=source;return source;};
 const reference=index=>{const q={x:layout[index].x<0?750:1350,y:row(index)};fan(index,q);ground(q);};
 const load=(index,value=1000,pullup=false)=>{const left=layout[index].x<0,c=add('resistor',left?700:1300,row(index),left?180:0,value);fan(index,pins(c)[0]);if(pullup){const source=add('dc',1550,row(index),0,5);wire(pins(c)[1],pins(source)[0]);ground(pins(source)[1]);}else ground(pins(c)[1]);firstLoad??=c;return c;};
 return {p,device,add,wire,ground,supply,reference,load,preset:(duration,extra={})=>{p.simulation={mode:'transient',duration,steps:1000,speed:'auto',channelA:(firstSource||device).ref,channelB:(firstLoad||device).ref,...extra};return p;}};
}
function contactorExample(){
 const {p,device,supply,reference,load,preset}=builder('contactor');supply(0,24);reference(1);for(const i of [2,4,6,8,10]){supply(i,24);load(i+1,1000);}return preset(.1);
}
function generic(type){
 const b=builder(type),{device,supply,reference,load,preset}=b;
 if(type==='motorac'){supply(0,230*Math.SQRT2,'ac',{frequency:50,ratings:{maxCurrent:30}});reference(1);return preset(.6,{quantityB:'current'});}
 if(type==='motor3ac'){[0,-120,120].forEach((phase,i)=>supply(i,400/Math.sqrt(3)*Math.SQRT2,'ac',{frequency:50,phase,ratings:{maxCurrent:30}}));return preset(.6,{quantityB:'current'});}
 if(type==='solenoid'){supply(0,24,'pulse',{frequency:2,duty:.5,ratings:{maxCurrent:5}});reference(1);return preset(1,{quantityB:'current'});}
 if(type==='actuator'){supply(0,12,'dc',{ratings:{maxCurrent:5}});reference(1);return preset(2,{quantityB:'current'});}
 if(type==='limitswitch'){supply(0,24);load(1);load(2);return preset(.02,{mode:'dc'});}
 if(['hc00','hc86'].includes(type)){supply(0,5,'clock',{frequency:5,duty:.5});supply(1,5,type==='hc86'?'clock':'dc',{frequency:2,duty:.5});supply(2,5);reference(3);load(4);return preset(.6);}
 if(type==='cd4051'){for(let i=0;i<8;i++)supply(i,i===2?1:0,i===2?'ac':'dc',i===2?{frequency:5,offset:2.5}:{});load(8,10000);[0,5,0,0,5].forEach((value,i)=>supply(9+i,value));reference(14);reference(15);return preset(.6);}
 if(type==='hallswitch'){supply(0,5);reference(1);load(2,1000,true);return preset(.02,{mode:'dc'});}
 if(supplyGates[type]){const n=supplyGates[type].inputs;supply(0,5,'clock',{frequency:5,duty:.5});if(n>1)supply(1,5,'clock',{frequency:2,duty:.5});supply(n,5);reference(n+1);load(n+2);return preset(.6);}
 if(type==='opampsupply'){const {p,add,wire,ground}=b,u=device,q=pins(u),a=add('ac',760,900,90,8,{frequency:50,offset:6}),vp=add('dc',1200,740,90,12),r=add('resistor',1160,900,90,10000);wire(q[0],{x:760,y:780},pins(a)[0]);ground(pins(a)[1]);wire(q[2],{x:1000,y:690},pins(vp)[0]);ground(pins(vp)[1]);ground(q[3]);wire(q[4],{x:1160,y:800},pins(r)[0]);ground(pins(r)[1]);wire(q[1],{x:900,y:820},{x:900,y:960},{x:1100,y:960},{x:1100,y:800});p.simulation={mode:'transient',duration:.04,steps:1000,speed:'auto',channelA:a.ref,channelB:r.ref};return p;}
 if(type==='cd4066'){supply(0,2,'ac',{frequency:20,offset:2.5});supply(1,5,'clock',{frequency:2,duty:.5});supply(2,5);reference(3);load(4,10000);return preset(.6);}
 if(type==='pjfet'){supply(1,1.5,'ac',{frequency:50,offset:1.5});const i=supply(0,-10);reference(2);b.p.simulation={mode:'transient',duration:.04,steps:1000,speed:'auto',channelA:b.p.components.find(c=>c.type==='ac').ref,channelB:i.ref,quantityB:'current'};return b.p;}
 if(type==='regulatorneg'){supply(0,-12);load(1,100);reference(2);return preset(.02,{mode:'dc'});}
 if(type==='ferrite'){supply(0,1,'ac',{frequency:1e8});load(1,50);return preset(5e-8);}
 if(type==='bulb'){supply(0,12,'dc',{ratings:{maxCurrent:10}});reference(1);return preset(.5,{quantityB:'current'});}
 throw Error('Tipo industrial sin ejemplo');
}
export function industrialStarterExample(){
 const p={version:1,id:crypto.randomUUID(),name:'Contactor · marcha/parada y automantenimiento',description:'Motor trifásico de 400 V con mando DC de 24 V. MARCHA empieza cerrado (valor 1): pasalo a 0 para soltar y el auxiliar 13–14 mantiene la bobina. PARADA empieza cerrado (valor 1): pasalo a 0 para cortar el mando y liberar el contactor. Volvé a cerrar PARADA y accioná MARCHA para rearmar.',components:[],wires:[]};
 const add=(type,x,y,rotation=0,value,extra={})=>{const c=makeComponent(type,x,y,p.components);Object.assign(c,{rotation},extra);if(value!==undefined)c.value=value;p.components.push(c);return c;};
 const wire=(...points)=>{for(let i=1;i<points.length;i++)if(points[i].x!==points[i-1].x&&points[i].y!==points[i-1].y)throw Error('Ruta de arranque no ortogonal');p.wires.push({id:crypto.randomUUID(),points});};
 const ground=q=>add('ground',q.x,q.y+30),coil=add('dc',300,320,180,24),stop=add('switch',500,320,0,1),start=add('button',700,320,0,1),km=add('contactor',1000,700),motor=add('motor3ac',1400,1020);stop.ref='PARADA';start.ref='MARCHA';
 wire(pins(coil)[0],pins(stop)[0]);ground(pins(coil)[1]);wire(pins(stop)[1],pins(start)[0]);wire(pins(start)[1],{x:800,y:320},{x:800,y:620},pins(km)[0]);
 wire(pins(km)[8],{x:620,y:760},{x:620,y:320});wire(pins(km)[9],{x:1650,y:760},{x:1650,y:420},{x:800,y:420});wire(pins(km)[1],{x:1260,y:620});ground({x:1260,y:620});
 const phaseSources=[0,-120,120].map((phase,i)=>add('ac',350,1000+i*100,180,400/Math.sqrt(3)*Math.SQRT2,{frequency:50,phase,ratings:{maxCurrent:30}}));
 for(let i=0;i<3;i++){const source=phaseSources[i],track=650+i*30,point=pins(km)[2+i*2];wire(pins(source)[0],{x:track,y:source.y},{x:track,y:point.y},point);ground(pins(source)[1]);}
 wire(pins(km)[3],{x:1120,y:660},{x:1120,y:920},{x:1300,y:920},{x:1300,y:1000},pins(motor)[0]);
 wire(pins(km)[5],{x:1150,y:690},{x:1150,y:940},{x:1280,y:940},{x:1280,y:1040},pins(motor)[1]);
 wire(pins(km)[7],{x:1180,y:720},{x:1180,y:960},{x:1500,y:960},{x:1500,y:1020},pins(motor)[2]);
 ground(pins(km)[10]);ground(pins(km)[11]);p.simulation={mode:'transient',duration:.6,steps:1000,speed:'auto',channelA:coil.ref,channelB:motor.ref,quantityB:'current'};return p;
}
export function industrialExample(type){return type==='contactor-starter'?industrialStarterExample():Object.hasOwn(definitions,type)?type==='contactor'?contactorExample():generic(type):null;}
