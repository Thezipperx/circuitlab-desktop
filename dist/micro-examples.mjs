import {makeComponent,pins} from './catalog.mjs';
import {boardSpecs,defaultSketches} from './mcu-board.mjs';
const definitions=[
 ['mcu-uno-blink','arduino','Arduino Uno · Blink y LED','Simulá en vivo a 1×: LED_BUILTIN (L, D13) y el LED externo alternan cada 500 ms. El LED externo usa una resistencia de 330 Ω.',true],
 ['mcu-esp-blink','esp32','ESP32 Dev Module · Blink','GPIO2 conmuta a 3,3 V cada 500 ms. El LED usa una resistencia de 330 Ω.',true],
 ['mcu-uno-adc-pwm','arduino','Arduino Uno · potenciómetro a PWM','A0 lee el cursor del potenciómetro; D9 genera PWM y Serial informa el ADC. Ajustá la posición en vivo.',false],
 ['mcu-esp-adc-ledc','esp32','ESP32 · ADC y LEDC','GPIO34 lee un divisor variable y GPIO18 genera PWM LEDC de 100 Hz. ADC lineal de 12 bits.',false],
 ['mcu-uno-serial','arduino','Arduino Uno · monitor serie interactivo','Enviá 1 o 0 desde Código → Monitor serie para encender o apagar D13.',false],
 ['mcu-esp-dac','esp32','ESP32 · escalera DAC','GPIO25 produce una escalera de ocho valores de DAC. Una carga de 1 kΩ muestra la caída debida a la resistencia de salida.',false]
];
export const microExamples=definitions.map(([id,type,name,description,primary])=>({id,type,name,description,primary,available:true,category:'Microcontroladores'}));
export function microExample(id){const meta=microExamples.find(e=>e.id===id);if(!meta)throw Error('Ejemplo de microcontrolador desconocido.');const p={version:1,id:crypto.randomUUID(),name:meta.name,description:meta.description,components:[],wires:[]},add=(t,x,y,value,rotation=0)=>{const c=makeComponent(t,x,y,p.components);if(value!==undefined)c.value=value;c.rotation=rotation;p.components.push(c);return c;},wire=(...points)=>p.wires.push({id:crypto.randomUUID(),points}),connect=(a,ai,b,bi,...via)=>wire(pins(a)[ai],...via,pins(b)[bi]);
 const b=boardSpecs[meta.type],power=add('dc',200,350,b.voltage,90),m=add(meta.type,520,350),g=add('ground',200,580);m.firmware=defaultSketches[meta.type];connect(power,0,m,b.supplyTerminal,{x:200,y:130},{x:380,y:130},{x:380,y:pins(m)[b.supplyTerminal].y});connect(power,1,g,0,{x:200,y:550});connect(m,b.groundTerminal,g,0,{x:330,y:pins(m)[b.groundTerminal].y},{x:330,y:550},{x:200,y:550});
 let gpio=b.ledPin,duration=2,steps=1000,output;
 if(id==='mcu-uno-adc-pwm'||id==='mcu-esp-adc-ledc'){
  const uno=meta.type==='arduino';gpio=uno?9:18;duration=.02;steps=2000;
  const pot=add('pot',850,170,10000);pot.position=.5;const supplyPin= pins(m)[b.supplyTerminal],groundPin=pins(g)[0];wire(pins(pot)[0],{x:720,y:170},{x:720,y:80},{x:380,y:80},{x:380,y:supplyPin.y},supplyPin);wire(pins(pot)[1],{x:980,y:170},{x:980,y:550},groundPin);const ain=b.gpioToTerminal[uno?14:34];connect(pot,2,m,ain,{x:850,y:250},{x:420,y:250},{x:420,y:pins(m)[ain].y});
  m.firmware=uno?'void setup(){ Serial.begin(9600); pinMode(9,OUTPUT); }\nvoid loop(){ int a=analogRead(A0); analogWrite(9,map(a,0,1023,0,255)); Serial.println(a); delay(2); }':'void setup(){ Serial.begin(115200); ledcAttach(18,100,8); }\nvoid loop(){ int a=analogRead(34); ledcWrite(18,map(a,0,4095,0,255)); Serial.println(a); delay(2); }';
 }else if(id==='mcu-uno-serial')m.firmware='void setup(){ Serial.begin(9600); pinMode(13,OUTPUT); Serial.println("Envia 1 para encender y 0 para apagar"); }\nvoid loop(){ if(Serial.available()>0){ int c=Serial.read(); if(c==49) digitalWrite(13,HIGH); if(c==48) digitalWrite(13,LOW); } delay(1); }';
 else if(id==='mcu-esp-dac'){gpio=25;m.firmware='int level=0;\nvoid setup(){ Serial.begin(115200); }\nvoid loop(){ dacWrite(25,level); Serial.println(level); level=level+32; if(level>255) level=0; delay(100); }';duration=.8;}
 if(id==='mcu-esp-dac'){output=add('resistor',830,380,1000,90);connect(m,b.gpioToTerminal[gpio],output,0,{x:690,y:pins(m)[b.gpioToTerminal[gpio]].y},{x:690,y:250},{x:830,y:250});connect(output,1,g,0,{x:830,y:550},{x:200,y:550});}
 else{const resistor=add('resistor',830,320,330,90);output=add('led',830,460,2,90);const pt=pins(m)[b.gpioToTerminal[gpio]];connect(m,b.gpioToTerminal[gpio],resistor,0,{x:690,y:pt.y},{x:690,y:230},{x:830,y:230});connect(resistor,1,output,0);connect(output,1,g,0,{x:830,y:550},{x:200,y:550});}
 p.simulation={mode:'transient',duration,steps,playback:'live',speed:'1',faults:false,channelA:power.ref,channelB:output.ref,signalA:{kind:'voltage',positive:{kind:'terminal',componentId:m.id,terminal:b.gpioToTerminal[gpio]},negative:{kind:'reference'}}};return p;
}
