import {makeComponent,pins} from './catalog.mjs';
import {industrialExample} from './industrial-examples.mjs';
import {deviceExample} from './device-examples.mjs';

// Each specimen has its own sources, loads and explicit reference. Wire corners
// use the same 10-unit grid as component terminals; crossings have no junction.
const types=new Set(['relay','transformer','motor','ohmmeter','crystal','speaker','buzzer','servo','connector','dip','jfet','scr','triac','bridge','optocoupler','555','regulator','dff','counter','mux','display','seven','adc','dac']);
const snap=value=>Math.round(value/10)*10;
const terminal=(c,index)=>({kind:'terminal',componentId:c.id,terminal:index});
const voltage=(c,index,negative)=>({kind:'voltage',positive:terminal(c,index),negative:negative?terminal(negative[0],negative[1]):{kind:'reference'}});

function builder(name,description){
 const p={version:1,id:crypto.randomUUID(),name,description,components:[],wires:[]};
 const add=(type,x,y,rotation=0,value,overrides={})=>{const c=makeComponent(type,snap(x),snap(y),p.components);Object.assign(c,{rotation},overrides);if(value!==undefined)c.value=value;p.components.push(c);return c;};
 const wire=(...raw)=>{const points=[];for(const q of raw){const point={x:snap(q.x),y:snap(q.y)},last=points.at(-1);if(last?.x===point.x&&last?.y===point.y)continue;if(last&&last.x!==point.x&&last.y!==point.y)throw Error('El ejemplo necesita una ruta ortogonal.');points.push(point);}if(points.length>1)p.wires.push({id:crypto.randomUUID(),points});};
 const connect=(a,ai,b,bi,...via)=>wire(pins(a)[ai],...via,pins(b)[bi]);
 const ground=point=>add('ground',point.x,point.y+30);
 const preset=(a,b,duration=.02,extra={})=>{p.simulation={mode:'transient',duration,steps:1000,speed:'auto',channelA:a.ref,channelB:b.ref,...extra};return p;};
 return {p,add,wire,connect,ground,preset};
}

function energized(type){
 const descriptions={motor:'Motor DC de 12 V sin carga mecánica. La corriente de arranque disminuye al crecer la velocidad y la fuerza contraelectromotriz.',speaker:'Altavoz de 8 Ω excitado con una senoidal de 1 V pico y 1 kHz. Compará tensión y corriente de su bobina.',buzzer:'Buzzer activo de 5 V. Se activa con la polaridad correcta; el modelo muestra excitación y consumo, sin sintetizar audio.'};
 const b=builder(({motor:'Motor DC · arranque',speaker:'Altavoz · excitación senoidal',buzzer:'Buzzer · alimentación correcta'})[type],descriptions[type]),{add,wire,ground,preset}=b;
 const supply=add(type==='speaker'?'ac':'dc',300,350,90,type==='motor'?12:type==='speaker'?1:5,{frequency:1000,ratings:{maxCurrent:5}});
 const device=add(type,650,350,90,type==='motor'?12:type==='speaker'?8:5,type==='motor'?{windingResistance:6,inductance:.02,backEmf:.05,torqueConstant:.05,inertia:.0001,friction:.0001,loadTorque:0}:{});
 wire(pins(supply)[0],{x:300,y:200},{x:650,y:200},pins(device)[0]);wire(pins(supply)[1],{x:300,y:500},{x:650,y:500},pins(device)[1]);ground({x:450,y:500});
 return preset(supply,device,type==='motor'?1:type==='speaker'?.01:.02,{quantityB:'current'});
}

function relayExample(){
 const {add,wire,ground,preset}=builder('Relé · bobina y contactos','Una bobina de 12 V conmuta una fuente independiente de 5 V. Observá cómo NC se abre y NO alimenta su carga al atraer el relé.');
 const relay=add('relay',850,450,0,12,{windingResistance:400,inductance:.5,pickup:.7,dropout:.3}),coil=add('dc',300,450,180,12),contacts=add('dc',300,270,180,5),nc=add('resistor',1300,270,0,1000),no=add('resistor',1300,350,0,1000);
 wire(pins(coil)[0],pins(relay)[0]);ground(pins(coil)[1]);wire(pins(relay)[1],{x:1120,y:450});ground({x:1120,y:450});
 wire(pins(contacts)[0],{x:500,y:270},{x:500,y:390},pins(relay)[2]);ground(pins(contacts)[1]);
 wire(pins(relay)[3],{x:1080,y:390},{x:1080,y:270},pins(nc)[0]);ground(pins(nc)[1]);wire(pins(relay)[4],{x:1140,y:420},{x:1140,y:350},pins(no)[0]);ground(pins(no)[1]);
 return preset(coil,no,.02);
}

function transformerExample(){
 const {add,wire,ground,preset}=builder('Transformador · reducción 10:1','Primario de 12 V pico a 50 Hz, relación Np/Ns = 10 y carga de 100 Ω. La salida se aproxima a 1,2 V pico; ambas bobinas tienen referencia explícita para medir.');
 const source=add('ac',250,350,90,12,{frequency:50}),transformer=add('transformer',550,350,0,10,{primaryInductance:1,windingResistance:1,coupling:.999}),load=add('resistor',850,380,90,100);
 wire(pins(source)[0],{x:250,y:220},{x:500,y:220},pins(transformer)[0]);wire(pins(transformer)[1],{x:500,y:470},{x:250,y:470},pins(source)[1]);ground({x:500,y:470});
 wire(pins(transformer)[2],{x:850,y:320},pins(load)[0]);wire(pins(load)[1],{x:600,y:430},pins(transformer)[3]);ground({x:600,y:430});
 return preset(source,load,.08,{steps:2000});
}

function ohmmeterExample(){
 const {add,wire,ground,preset}=builder('Ohmímetro · resistencia sin alimentación','El instrumento inyecta 1 mA en una resistencia de 1 kΩ sin fuentes externas. Debe indicar 1 kΩ y producir una caída de 1 V.');
 const meter=add('ohmmeter',400,250,0,0,{testCurrent:.001}),load=add('resistor',400,430,0,1000);
 wire(pins(meter)[0],pins(load)[0]);wire(pins(meter)[1],pins(load)[1],{x:550,y:430});ground({x:550,y:430});return preset(meter,load,.02,{mode:'dc'});
}

function crystalExample(){
 const {add,wire,ground,preset}=builder('Cristal · resonador a 1 kHz','Resonador RLC excitado a su frecuencia de 1 kHz, con resistencia serie de 100 Ω. Se amplía la capacitancia motional a 1 µF para observar la resonancia a escala; no representa un cuarzo comercial.');
 const source=add('ac',300,350,90,1,{frequency:1000}),series=add('resistor',600,200,0,100),crystal=add('crystal',850,350,90,1000,{motionalCapacitance:1e-6,seriesResistance:30,parallelCapacitance:3e-12});
 wire(pins(source)[0],{x:300,y:200},pins(series)[0]);wire(pins(series)[1],{x:850,y:200},pins(crystal)[0]);wire(pins(crystal)[1],{x:850,y:500},{x:600,y:500});wire(pins(source)[1],{x:300,y:500},{x:600,y:500});ground({x:600,y:500});return preset(source,crystal,.02,{steps:2000,quantityB:'current'});
}

function connectorExample(){
 const {add,wire,ground,preset}=builder('Conector · continuidad','Un conector de dos contactos lleva 5 V a una carga de 1 kΩ. Su resistencia de contacto de 10 mΩ produce una caída muy pequeña.');
 const source=add('dc',260,350,90,5),connector=add('connector',500,200,0,2,{contactResistance:.01}),load=add('resistor',650,350,90,1000);
 wire(pins(source)[0],{x:260,y:200},pins(connector)[0]);wire(pins(connector)[1],{x:650,y:200},pins(load)[0]);wire(pins(source)[1],{x:260,y:500},{x:650,y:500},pins(load)[1]);ground({x:450,y:500});return preset(source,load,.02,{mode:'dc'});
}

function dipExample(){
 const {add,wire,ground,preset}=builder('DIP switch · tres contactos','Máscara 5 (binario 101): los contactos 1 y 3 alimentan sus cargas de 1 kΩ; el contacto 2 queda abierto. Cambiá los tres interruptores durante la simulación.');
 const source=add('dc',300,400,180,5),dip=add('dip',600,400,0,5),loads=[];
 wire(pins(source)[0],{x:500,y:400});wire(pins(dip)[0],{x:500,y:380},{x:500,y:400},{x:500,y:420},pins(dip)[4]);wire(pins(dip)[2],{x:500,y:400});ground(pins(source)[1]);
 for(let i=0;i<3;i++){const row=190+120*i,track=800+30*i,load=add('resistor',1000,row,0,1000),point=pins(dip)[i*2+1];wire(point,{x:track,y:point.y},{x:track,y:row},pins(load)[0]);ground(pins(load)[1]);loads.push(load);}
 return preset(loads[0],loads[1],.02,{mode:'dc'});
}

function jfetExample(){
 const {add,wire,ground,preset}=builder('JFET · corriente de saturación','JFET N con VGS = 0 V, IDSS = 5 mA y corte a −2 V. Una fuente de 9 V y 1 kΩ permiten observar aproximadamente 5 mA y 4 V en el drenador.');
 const source=add('dc',250,350,90,9),jfet=add('jfet',600,420,0,-2,{idss:.005}),load=add('resistor',600,250,90,1000);
 wire(pins(source)[0],{x:250,y:150},{x:600,y:150},pins(load)[0]);wire(pins(load)[1],pins(jfet)[0]);ground(pins(source)[1]);ground(pins(jfet)[2]);wire(pins(jfet)[1],{x:450,y:420});ground({x:450,y:420});return preset(source,jfet,.02,{mode:'dc',quantityB:'current'});
}

function thyristorExample(type){
 const {add,wire,ground,preset}=builder(type==='scr'?'SCR · disparo y enclavamiento':'TRIAC · conducción en ambos semiciclos',type==='scr'?'Una corriente de puerta superior a 10 mA dispara el SCR. La carga de 1 kΩ sostiene la conducción con una fuente de 12 V. En vivo, bajá la fuente de puerta a 0 V: el SCR sigue enclavado hasta interrumpir su corriente principal.':'Un TRIAC dispara una carga de 1 kΩ con una senoidal de 12 V pico y 50 Hz. La fuente de puerta de 5 V, limitada por 100 Ω, supera el umbral de 10 mA; se libera cerca de cada cruce por cero.');
 const source=add(type==='scr'?'dc':'ac',200,350,90,12,{frequency:50}),device=add(type,600,350,0,.01,{holdingCurrent:.001}),load=add('resistor',450,200,0,1000),gate=add('dc',200,650,90,5),gateR=add('resistor',400,550,0,100);
 wire(pins(source)[0],{x:200,y:200},pins(load)[0]);wire(pins(load)[1],{x:550,y:200},pins(device)[0]);wire(pins(device)[1],{x:850,y:350});ground({x:850,y:350});ground(pins(source)[1]);
 wire(pins(gate)[0],{x:200,y:550},pins(gateR)[0]);wire(pins(gateR)[1],{x:620,y:550},pins(device)[2]);ground(pins(gate)[1]);return preset(source,load,.04);
}

function bridgeExample(){
 const {add,wire,ground,preset}=builder('Puente rectificador · cuatro diodos integrados','Una senoidal de 12 V pico y 50 Hz alimenta una carga de 1 kΩ mediante un puente. La salida sigue |Vin| menos dos umbrales de 0,7 V, y cae a cero cerca del cruce de cada semiciclo.');
 const source=add('ac',300,350,90,12,{frequency:50}),bridge=add('bridge',650,350,0,.7),load=add('resistor',900,350,90,1000);
 wire(pins(source)[0],{x:300,y:200},{x:550,y:200},{x:550,y:350},pins(bridge)[0]);wire(pins(source)[1],{x:300,y:500},{x:450,y:500},{x:450,y:150},{x:650,y:150},pins(bridge)[2]);
 wire(pins(bridge)[1],{x:800,y:350},{x:800,y:250},{x:900,y:250},pins(load)[0]);wire(pins(bridge)[3],{x:650,y:550},{x:900,y:550},pins(load)[1]);ground({x:650,y:550});return preset(source,load,.04);
}

function optocouplerExample(){
 const {add,wire,ground,preset}=builder('Optoacoplador · salida con pull-up','El LED de entrada recibe 5 V a través de 470 Ω. Con CTR de 100 %, el fototransistor lleva a nivel bajo una salida con pull-up de 1 kΩ y alimentación de 5 V.');
 const input=add('dc',250,350,90,5),opto=add('optocoupler',700,400,0,100),ledR=add('resistor',450,250,0,470),output=add('dc',1100,350,90,5),pullup=add('resistor',900,300,90,1000);
 wire(pins(input)[0],{x:250,y:250},pins(ledR)[0]);wire(pins(ledR)[1],{x:650,y:250},pins(opto)[0]);wire(pins(opto)[1],{x:600,y:420});ground({x:600,y:420});ground(pins(input)[1]);
 wire(pins(output)[0],{x:1100,y:250},pins(pullup)[0]);wire(pins(pullup)[1],{x:900,y:380},pins(opto)[2]);wire(pins(opto)[3],{x:800,y:420});ground({x:800,y:420});ground(pins(output)[1]);return preset(input,opto,.02,{mode:'dc',signalB:voltage(opto,2)});
}

function regulatorExample(){
 const {add,wire,ground,preset}=builder('Regulador 7805 · salida de 5 V','Una entrada de 9 V alimenta el regulador de 5 V y una carga de 1 kΩ. Observá la tensión regulada y la disipación del regulador.');
 const source=add('dc',250,400,180,9),regulator=add('regulator',700,400,0,5),load=add('resistor',1100,400,0,1000);
 wire(pins(source)[0],pins(regulator)[0]);wire(pins(regulator)[1],pins(load)[0]);ground(pins(source)[1]);ground(pins(regulator)[2]);ground(pins(load)[1]);return preset(source,load,.02,{mode:'dc'});
}

function servoExample(){
 const {add,wire,ground,preset}=builder('Servomotor · PWM de 1,5 ms','Servo de 5 V con pulsos de 50 Hz y 1,5 ms (7,5 % de ciclo útil): objetivo 90°. Probá 5 % para 0° y 10 % para 180°, conservando la frecuencia de 50 Hz.');
 const source=add('dc',250,350,90,5),servo=add('servo',700,400,0,5),pwm=add('pulse',1100,400,0,5,{frequency:50,duty:.075,offset:0});
 wire(pins(source)[0],{x:250,y:250},{x:650,y:250},pins(servo)[0]);ground(pins(source)[1]);ground(pins(servo)[1]);wire(pins(pwm)[0],pins(servo)[2]);ground(pins(pwm)[1]);return preset(pwm,servo,.1,{steps:2000});
}

// Independent branch rows keep IC rail/input/output routing legible and ensure
// no corner lies on an unrelated terminal or horizontal branch.
function chipBuilder(type,name,description){
 const b=builder(name,description),{add,wire,ground}=b,chip=add(type,900,500,0,5);
 const branch=(side,index,slot,kind,value=5,overrides={})=>{
  const point=pins(chip)[index],left=side==='left',row=(type==='seven'&&!left?110:100)+slot*100,track=(left?480:1100)+slot*30,endpoint={x:left?230:1350,y:row};
  let c;if(kind==='ground')ground(endpoint);else {c=add(kind,left?180:1400,row,left?180:0,value,overrides);ground(pins(c)[1]);}
  wire(point,{x:track,y:point.y},{x:track,y:row},endpoint);return c;
 };
 return {...b,chip,left:(...args)=>branch('left',...args),right:(...args)=>branch('right',...args)};
}

function dffExample(){
 const {chip,left,right,preset}=chipBuilder('dff','Flip-flop D · captura por flanco','D permanece alto; el reloj de 20 Hz captura ese estado por flanco ascendente. PRE y CLR están inactivos a 5 V. Q y /Q tienen cargas de 1 kΩ y alimentación explícita.');
 left(0,0,'dc',5);const clock=left(1,1,'pulse',5,{frequency:20,duty:.5});left(2,2,'dc',5);left(3,3,'dc',5);const q=right(4,0,'resistor',1000);right(5,1,'resistor',1000);right(6,2,'dc',5);right(7,3,'ground');return preset(clock,q,.15,{signalB:voltage(chip,4)});
}

function counterExample(){
 const {chip,left,right,preset}=chipBuilder('counter','Contador · cuatro bits','Contador habilitado con reloj de 20 Hz, RESET bajo y cargas de 1 kΩ en Q0–Q3. Cuenta flancos ascendentes de 0 a 15 y vuelve a cero.');
 const clock=left(0,0,'pulse',5,{frequency:20,duty:.5});left(1,1,'dc',0);left(2,2,'dc',5);left(3,3,'ground');const outputs=[0,1,2,3].map(i=>right(4+i,i,'resistor',1000));return preset(clock,outputs[0],.85,{signalB:voltage(chip,4)});
}

function muxExample(){
 const {chip,left,right,preset}=chipBuilder('mux','Multiplexor · selección de D1','D0/D2 están bajos y D1/D3 altos. S0 = 1, S1 = 0 seleccionan D1; /EN = 0 habilita la salida. La carga de 1 kΩ permite comprobar su nivel alto.');
 const inputs=[0,5,0,5].map((value,i)=>left(i,i,'dc',value));left(4,4,'dc',5);left(5,5,'dc',0);const load=right(6,0,'resistor',1000);right(7,1,'dc',0);return preset(inputs[1],load,.02,{mode:'dc',signalB:voltage(chip,6)});
}

function displayExample(){
 const {chip,left,right,preset}=chipBuilder('display','Display · segmentos del número 2','Se alimentan los segmentos a, b, d, e y g para mostrar el número 2. Este símbolo usa cátodo común implícito a la referencia y resistencias internas de 330 Ω por segmento.');
 const values=[5,5,0,5,5,0,5,0],sources=[];for(let i=0;i<8;i++)sources.push((i<4?left:right)(i,i%4,'dc',values[i]));return preset(sources[0],chip,.02,{mode:'dc',quantityB:'current'});
}

function sevenExample(){
 const {chip,left,right,preset}=chipBuilder('seven','Decoder BCD · número 5','Entrada BCD 0101 (número 5). /LT y /BI permanecen altos; las salidas a–g alimentan cargas de 330 Ω. El decoder activa a, c, d, f y g.');
 const inputs=[5,0,5,0].map((value,i)=>left(i,i,'dc',value));left(4,4,'dc',5);left(5,5,'dc',5);const loads=Array.from({length:7},(_,i)=>right(6+i,i,'resistor',330));return preset(inputs[0],loads[0],.02,{mode:'dc',signalB:voltage(chip,6)});
}

function adcExample(){
 const {chip,left,right,preset}=chipBuilder('adc','ADC · conversión de 2,5 V','ADC de cuatro bits con VREF = 5 V, entrada de 2,5 V y reloj de 20 Hz. Cada flanco ascendente captura código 8 (1000); las cuatro salidas tienen cargas de 1 kΩ.');
 const analog=left(0,0,'dc',2.5);left(1,1,'dc',5);left(2,2,'pulse',5,{frequency:20,duty:.5});left(3,3,'ground');const loads=Array.from({length:4},(_,i)=>right(4+i,i,'resistor',1000));return preset(analog,loads[3],.15,{signalB:voltage(chip,7)});
}

function dacExample(){
 const {chip,left,right,preset}=chipBuilder('dac','DAC · código 10 de 15','Entradas digitales 1010 (código 10), VREF = VCC = 5 V. La salida ideal es 3,33 V; su resistencia interna de 50 Ω y la carga de 1 kΩ producen aproximadamente 3,17 V.');
 const inputs=[0,5,0,5].map((value,i)=>left(i,i,'dc',value));const load=right(4,0,'resistor',1000);right(5,1,'dc',5);right(6,2,'ground');right(7,3,'dc',5);return preset(inputs[3],load,.02,{mode:'dc',signalB:voltage(chip,4)});
}

function timerExample(){
 const {add,wire,ground,chip,left,right,preset}=chipBuilder('555','NE555 · oscilador astable','NE555 a 5 V, R1 = R2 = 10 kΩ y C = 10 µF. Genera aproximadamente 4,8 Hz con 67 % de ciclo útil. Compará la carga/descarga del capacitor y la salida con carga de 1 kΩ.');
 left(0,0,'ground');left(3,3,'dc',5);right(4,0,'dc',5);left(2,2,'resistor',1000);
 const cap=add('capacitor',900,930,90,10e-6),r1=add('resistor',1250,350,90,10000),r2=add('resistor',1250,600,90,10000),control=add('capacitor',1380,550,90,10e-9);
 wire(pins(chip)[1],{x:750,y:490},{x:750,y:850},{x:900,y:850},pins(cap)[0]);wire(pins(chip)[6],{x:1050,y:510},{x:1050,y:850},{x:900,y:850});ground(pins(cap)[1]);
 wire(pins(r1)[0],{x:1250,y:200},{x:1100,y:200});wire(pins(r1)[1],{x:1250,y:490},pins(r2)[0]);wire(pins(chip)[5],{x:1250,y:490});wire(pins(r2)[1],{x:1250,y:850},{x:1050,y:850});
 wire(pins(chip)[7],{x:1380,y:530},pins(control)[0]);ground(pins(control)[1]);return preset(cap,chip,1,{signalA:voltage(cap,0),signalB:voltage(chip,2)});
}

const factories={relay:relayExample,transformer:transformerExample,motor:()=>energized('motor'),ohmmeter:ohmmeterExample,crystal:crystalExample,speaker:()=>energized('speaker'),buzzer:()=>energized('buzzer'),servo:servoExample,connector:connectorExample,dip:dipExample,jfet:jfetExample,scr:()=>thyristorExample('scr'),triac:()=>thyristorExample('triac'),bridge:bridgeExample,optocoupler:optocouplerExample,'555':timerExample,regulator:regulatorExample,dff:dffExample,counter:counterExample,mux:muxExample,display:displayExample,seven:sevenExample,adc:adcExample,dac:dacExample};
export function extendedExample(type){return typeof type==='string'&&types.has(type)?factories[type]():industrialExample(type)||deviceExample(type);}
