import {makeComponent,pins} from './catalog.mjs';
import {knownPins} from './known-components.mjs';
import {controlExamples} from './lab-examples.mjs';
const definitions=[
 ['cd4017','CD4017 · secuencia de diez estados','Reloj de 10 Hz, RESET e INHIBIT bajos. Una sola salida queda alta por vez; CARRY está alto en estados 0–4.'],
 ['hc595','74HC595 · serie y latch separados','SER a 3 Hz, SRCLK a 10 Hz y RCLK a 1 Hz. Observá cómo el registro de salida conserva el byte mientras el registro serie sigue desplazándose.'],
 ['hc165','74HC165 · carga paralela y salida serie','Se carga el patrón 10100101 mientras SH/LD está bajo y se desplaza a 10 Hz cuando queda alto. QH transmite primero el bit H.'],
 ['hc14','74HC14 · limpieza con histéresis','Una senoide de 2,5 V pico con offset de 2,5 V recorre ambos umbrales del inversor Schmitt (una sección del chip).'],
 ['lm317','LM317 · ajuste externo a aproximadamente 5 V','Entrada de 9 V, R1 = 240 Ω entre OUT y ADJ, R2 = 720 Ω entre ADJ y GND. IADJ = 50 µA eleva la salida por encima de los 5 V ideales.'],
 ['l293d','L293D · dos puentes H','Alimentación lógica de 5 V y motor de 12 V. El primer puente alterna dirección; el segundo queda fijo. Cada driver tiene caída de 1,2 V y resistencia de 2 Ω.'],
 ['lm35','LM35 · 25 °C equivalen a 250 mV','Sensor alimentado a 5 V y carga de 1 kΩ. Cambiá temperatura en propiedades: la salida cambia 10 mV por grado, con resistencia interna de 0,1 Ω.'],
 ['uln2003','ULN2003 · siete cargas con colector abierto','Entradas alternadas a 5 V y 0 V; siete cargas de 1 kΩ conectadas a 12 V. Los drivers activos llevan su colector cerca de 0,9 V; COM conecta los diodos de protección a 12 V.']
];
function builder(name,description){
 const p={version:1,id:crypto.randomUUID(),name,description,components:[],wires:[]};
 const add=(type,x,y,rotation=0,value,more={})=>{const c=makeComponent(type,x,y,p.components);Object.assign(c,{rotation},more);if(value!==undefined)c.value=value;p.components.push(c);return c;};
 const wire=(...points)=>{const clean=points.filter((q,i)=>!i||q.x!==points[i-1].x||q.y!==points[i-1].y);for(let i=1;i<clean.length;i++)if(clean[i].x!==clean[i-1].x&&clean[i].y!==clean[i-1].y)throw Error('Ruta no ortogonal');if(clean.length>1)p.wires.push({id:crypto.randomUUID(),points:clean});};
 const ground=q=>add('ground',q.x,q.y+30);
 return {p,add,wire,ground};
}
function generic(type,name,description){
 const b=builder(name,description),{p,add,wire,ground}=b,device=add(type,1000,800),layout=knownPins[type];let signal=null,firstLoad=null;
 // Source rows are staggered by one half-pin pitch: no fanout corner lies
 // on another fanout's horizontal segment (which would create a T junction).
 const bank=index=>layout.map((q,i)=>i).filter(i=>(layout[i].x<0)===(layout[index].x<0)),row=index=>810+(bank(index).indexOf(index)-(bank(index).length-1)/2)*60;
 const track=index=>layout[index].x<0?800+bank(index).indexOf(index)*10:1120+bank(index).indexOf(index)*10;
 const fan=(index,end)=>{const q=pins(device)[index],x=track(index);wire(end,{x,y:end.y},{x,y:q.y},q);};
 const supply=(index,value=5,kind='dc',extra={})=>{const left=layout[index].x<0,source=add(kind,left?700:1400,row(index),left?180:0,value,extra);fan(index,pins(source)[0]);ground(pins(source)[1]);if(['clock','ac'].includes(kind)&&!signal)signal=source;return source;};
 const load=(index,pullup=false)=>{const left=layout[index].x<0,c=add('resistor',left?700:1300,row(index),left?180:0,1000);fan(index,pins(c)[0]);if(pullup){const source=add('dc',1550,row(index),0,12);wire(pins(c)[1],pins(source)[0]);ground(pins(source)[1]);}else ground(pins(c)[1]);if(!firstLoad)firstLoad=c;};
 for(let i=0;i<layout.length;i++){
  const name=layout[i].name;
  if(['GND','VSS'].includes(name)){const q={x:layout[i].x<0?750:1350,y:row(i)};fan(i,q);ground(q);continue;}
  if(['VDD','VCC','VCC1','V+'].includes(name)){supply(i,5);continue;}
  if(['VCC2','COM'].includes(name)){supply(i,12);continue;}
  const outputs={cd4017:i>=5,hc595:i>=7,hc165:i>=14,hc14:i===3,l293d:i>=9,lm35:i===2,uln2003:i>=8&&i<15};
  if(outputs[type]){load(i,type==='uln2003');continue;}
  if(type==='cd4017')supply(i,i===0?5:0,i===0?'clock':'dc',{frequency:10,duty:.5});
  else if(type==='hc595'){const clocks={0:3,1:10,2:1};supply(i,i===4?0:5,Object.hasOwn(clocks,i)?'clock':'dc',{frequency:clocks[i]||1,duty:.5});}
  else if(type==='hc165'){if(i<8)supply(i,0xa5&(1<<i)?5:0);else supply(i,i===9||i===11?5:0,i===9||i===11?'clock':'dc',{frequency:i===9?10:1,duty:.5});}
  else if(type==='hc14')supply(i,2.5,'ac',{offset:2.5,frequency:2});
  else if(type==='l293d')supply(i,[2.5,2.5,5,5,0,5][i],i<2?'ac':'dc',{frequency:2,offset:i<2?2.5:0,phase:i===1?180:0});
  else if(type==='uln2003')supply(i,i%2?0:5);
 }
 p.simulation={mode:'transient',duration:['lm35','uln2003'].includes(type)?.02:2,steps:500,speed:'auto',channelA:(signal||device).ref,channelB:firstLoad.ref};return p;
}
function adjustable(name,description){
 const {p,add,wire,ground}=builder(name,description),v=add('dc',400,500,90,9),u=add('lm317',800,500),r1=add('resistor',920,500,0,240),r2=add('resistor',1100,700,90,720),load=add('resistor',1300,500,90,1000);
 wire(pins(v)[0],{x:400,y:400},{x:740,y:400},pins(u)[0]);ground(pins(v)[1]);wire(pins(u)[1],pins(r1)[0]);wire(pins(r1)[1],{x:1000,y:500},{x:1000,y:560},pins(u)[2]);wire(pins(u)[2],{x:1100,y:560},pins(r2)[0]);ground(pins(r2)[1]);wire(pins(u)[1],{x:860,y:400},{x:1300,y:400},pins(load)[0]);ground(pins(load)[1]);p.simulation={mode:'dc',duration:.02,steps:400,speed:'auto',channelA:v.ref,channelB:load.ref};return p;
}
export const knownExamples=definitions.map(([type,name,description])=>({id:'known-'+type,type,name,description,category:type==='l293d'||type==='uln2003'?'Control':type==='lm35'||type==='lm317'?'Analógicos':'Digitales',available:true,build:()=>type==='lm317'?adjustable(name,description):generic(type,name,description)}));
