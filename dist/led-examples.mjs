import {makeComponent,pins} from './catalog.mjs';
import {boardSpecs} from './mcu-board.mjs';
export const ledExamples=[
 {id:'component-rgbstrip',type:'rgbstrip',primary:true,name:'Tira RGB · blanco a 12 V',category:'Semiconductores',available:true,description:'30 LEDs de ánodo común, en grupos de tres. Los retornos R/G/B a masa producen blanco: 0,6 A y 7,2 W. Cambiá la cantidad en Propiedades.'},
 {id:'component-ws2812',type:'ws2812',primary:true,name:'WS2812B V5 · barrido',category:'Semiconductores',available:true,description:'12 píxeles reciben un barrido rojo por DIN. El transmisor genera datos eléctricos GRB; la resistencia de 330 Ω está en serie con la señal.'},
 {id:'component-ws2811',type:'ws2811',primary:true,name:'WS2811 · barrido de grupos a 12 V',category:'Semiconductores',available:true,description:'36 LEDs forman 12 píxeles de tres LEDs. Barrido RGB de 800 kbit/s: tira a 12 V, transmisor a 5 V y masa común. Cambiá LEDs en la tira y píxeles transmitidos en el transmisor.'},
 {id:'component-wscontroller',type:'wscontroller',primary:true,name:'Transmisor WS · arcoíris',category:'Control',available:true,description:'El transmisor educativo envía colores a una tira alimentada de 5 V. Elegí Color fijo, Barrido o Arcoíris en sus propiedades.'},
 {id:'led-ws-cascade',name:'WS2812B · dos tiras en cascada',category:'Semiconductores',available:true,description:'16 colores se reparten entre dos tiras de ocho píxeles. DOUT de la primera alimenta DIN de la segunda; ambas requieren 5 V y masa común.'},
 {id:'led-rgb-uno-pwm',name:'Arduino Uno · tira RGB con MOSFET',category:'Microcontroladores',available:true,description:'D9, D10 y D11 controlan tres MOSFET de retorno. La tira de 18 LEDs usa una fuente de 12 V y el Uno una de 5 V, con masa común.'}
];
export function ledExample(id){
 const meta=ledExamples.find(e=>e.id===id);if(!meta)return null;
 const p={version:1,id:crypto.randomUUID(),name:meta.name,description:meta.description,components:[],wires:[]};
 const add=(type,x,y,rotation=0,fields={})=>{const c={...makeComponent(type,x,y,p.components),rotation,...fields};p.components.push(c);return c;};
 const wire=(...points)=>p.wires.push({id:crypto.randomUUID(),points,maxCurrent:2});
 const pin=(c,i)=>pins(c)[i];
 if(id==='component-rgbstrip'){
  const v=add('dc',200,300,90,{value:12}),strip=add('rgbstrip',700,300,0,{ledCount:30}),g=add('ground',500,540);
  wire(pin(v,0),{x:200,y:180},{x:540,y:180},{x:540,y:270},pin(strip,0));
  wire(pin(v,1),{x:200,y:460},{x:500,y:460},pin(g,0));
  wire(pin(strip,1),{x:580,y:290},{x:580,y:460},{x:500,y:460});
  wire(pin(strip,2),{x:600,y:310},{x:600,y:460},{x:580,y:460});
  wire(pin(strip,3),{x:620,y:330},{x:620,y:460},{x:600,y:460});
  p.simulation={mode:'transient',playback:'single',duration:.01,steps:100,channelA:v.ref,channelB:strip.ref,quantityB:'current'};return p;
 }
 if(id==='led-rgb-uno-pwm'){
  const v=add('dc',200,350,90,{value:12}),power=add('dc',200,650,90,{value:5}),uno=add('arduino',450,500),strip=add('rgbstrip',1150,300,0,{ledCount:18}),g=add('ground',600,930),qs=[add('nmos',900,550),add('nmos',1100,650),add('nmos',1300,750)];
  uno.firmware='void setup() { pinMode(9, OUTPUT); pinMode(10, OUTPUT); pinMode(11, OUTPUT); analogWrite(9, 255); analogWrite(10, 128); analogWrite(11, 32); }\nvoid loop() { delay(1); }\n';
  wire(pin(v,0),{x:200,y:180},{x:990,y:180},{x:990,y:270},pin(strip,0));
  wire(pin(v,1),{x:230,y:400},{x:230,y:900});
  wire(pin(power,0),{x:150,y:600},{x:150,y:410},pin(uno,0));
  wire(pin(power,1),{x:200,y:900},{x:230,y:900},{x:350,y:900},{x:600,y:900},{x:900,y:900},{x:1100,y:900},{x:1300,y:900});
  wire(pin(uno,2),{x:350,y:450},{x:350,y:900});wire(pin(g,0),{x:600,y:900},{x:600,y:880});
  qs.forEach((q,i)=>{wire(pin(strip,i+1),{x:q.x,y:290+i*20},pin(q,0));wire(pin(q,2),{x:q.x,y:900});const gpio=pin(uno,boardSpecs.arduino.gpioToTerminal[9+i]);wire(gpio,{x:780-i*40,y:gpio.y},{x:780-i*40,y:q.y},pin(q,1));});
  p.simulation={mode:'transient',playback:'single',duration:.004,steps:1000,channelA:uno.ref,channelB:strip.ref,quantityB:'current'};return p;
 }
 const ws1=id==='component-ws2811',cascade=id==='led-ws-cascade',count=cascade?16:12,v=add('dc',200,300,90,{value:ws1?12:5}),tx=add('wscontroller',500,300,0,{ledCount:count,protocol:ws1?1:0,pattern:['component-ws2812','component-ws2811'].includes(id)?1:2,frameInterval:.05}),r=add('resistor',750,300,0,{value:330}),strip=add(ws1?'ws2811':'ws2812',950,300,0,{ledCount:ws1?count*3:cascade?8:count}),g=add('ground',600,530);
 wire(pin(v,0),{x:200,y:180},{x:400,y:180},{x:850,y:180});
 if(ws1){const logic=add('dc',200,650,90,{value:5});wire(pin(logic,0),{x:140,y:600},{x:140,y:140},{x:360,y:140},{x:360,y:280},pin(tx,0));wire(pin(logic,1),{x:200,y:720},{x:420,y:720},{x:420,y:500});}
 else wire(pin(tx,0),{x:400,y:280},{x:400,y:180});
 wire(pin(strip,0),{x:850,y:270},{x:850,y:180});
 wire(pin(v,1),{x:200,y:500},{x:420,y:500},{x:600,y:500},{x:870,y:500});wire(pin(g,0),{x:600,y:500},{x:600,y:480});
 wire(pin(tx,1),{x:420,y:320},{x:420,y:500});wire(pin(strip,2),{x:870,y:330},{x:870,y:500});
 wire(pin(tx,2),pin(r,0));wire(pin(r,1),{x:830,y:300},{x:830,y:290},pin(strip,1));
 if(cascade){const next=add('ws2812',1300,300,0,{ledCount:8});wire({x:850,y:180},{x:1200,y:180},{x:1200,y:270},pin(next,0));wire(pin(next,2),{x:1220,y:330},{x:1220,y:500},{x:870,y:500});wire(pin(strip,3),pin(next,1));}
 p.simulation={mode:'transient',playback:'single',duration:.103,steps:400,channelA:tx.ref,quantityA:'data',channelB:strip.ref,quantityB:'din'};return p;
}
