// The circuits that people build, each with the name that it has to get, and others that must not get one.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {makeComponent} from '../dist/catalog.mjs';import {topology,simulate} from '../dist/engine.mjs';
import {circuitKinds} from '../dist/circuit-kind.mjs';import {adviseCircuit} from '../dist/part-advice.mjs';
// One part per item: "type value node node…", and extras as key=value. 0 is ground.
export const build=text=>{const components=[Object.assign(makeComponent('ground',0,0,[]),{id:'GND',ref:'GND',netPins:{0:'GND'}})];text.split(';').map(t=>t.trim()).filter(Boolean).forEach((item,i)=>{const [type,value,...rest]=item.split(/\s+/),nets=rest.filter(t=>!t.includes('=')),extra=Object.fromEntries(rest.filter(t=>t.includes('=')).map(t=>{const [k,v]=t.split('=');return [k,Number(v)];}));components.push(Object.assign(makeComponent(type,0,0,[]),{id:'c'+i,ref:type+i,value:Number(value),netPins:Object.fromEntries(nets.map((n,k)=>[k,n==='0'?'GND':n]).filter(([,n])=>n!=='-'))},extra));});return {version:1,id:'p',name:'p',wires:[],components};};
export const names=text=>{const p=build(text);return circuitKinds(p,topology(p)).blocks.map(b=>b.text);};
const V='dc 12 V 0;',AC='ac 5 IN 0 frequency=1000;',DUAL='';
export const known={
 // Passive
 'divisor':['dc 10 V 0;resistor 1000 V A;resistor 3000 A 0','Divisor de tensión (salida 75 % de la entrada)'],
 'divisor con carga':['dc 10 V 0;resistor 1000 V A;resistor 2000 A 0;resistor 2000 A 0','Divisor de tensión (salida 50 % de la entrada)'],
 'divisor con LDR':['dc 5 V 0;ldr 10000 V A;resistor 10000 A 0','Divisor de tensión con sensor de luz (LDR)'],
 'potenciómetro':['dc 5 V 0;pot 10000 V 0 W;resistor 100000 W 0','Divisor ajustable con potenciómetro'],
 'RC pasa bajos':[AC+'resistor 1000 IN A;capacitor 1e-6 A 0','Filtro RC pasa bajos de 159 Hz'],
 'RC pasa altos':[AC+'capacitor 1e-6 IN A;resistor 1000 A 0','Filtro RC pasa altos de 159 Hz'],
 'RC de dos etapas':[AC+'resistor 1000 IN A;capacitor 1e-6 A 0;resistor 1000 A B;capacitor 1e-6 B 0','Filtro RC pasa bajos de 159 Hz, 2 etapas'],
 'RC pasa banda':[AC+'resistor 1000 IN A;capacitor 1e-8 A 0;capacitor 1e-6 A B;resistor 10000 B 0','Filtro RC pasa banda, de 15.9 Hz a 15.9 kHz'],
 'doble T':[AC+'resistor 1000 IN A;resistor 1000 A OUT;capacitor 2e-7 A 0;capacitor 1e-7 IN B;capacitor 1e-7 B OUT;resistor 500 B 0;resistor 1e6 OUT 0','Filtro doble T: rechaza 1.59 kHz'],
 'RL':[AC+'inductor 0.01 IN A;resistor 100 A 0','Circuito RL serie: frecuencia de corte de 1.59 kHz'],
 'RL en continua':['dc 5 V 0;inductor 0.01 V A;resistor 100 A 0','Circuito RL serie: constante de tiempo de 100 µs'],
 'RLC serie':[AC+'resistor 10 IN A;inductor 0.001 A B;capacitor 1e-7 B 0','Circuito RLC serie: resonancia en 15.9 kHz, Q = 10'],
 'tanque':[AC+'resistor 10000 IN A;inductor 0.001 A 0;capacitor 1e-7 A 0','Tanque LC: resonancia en 15.9 kHz'],
 'LC pasa bajos':[AC+'inductor 0.001 IN A;capacitor 1e-6 A 0;resistor 50 A 0','Filtro LC pasa bajos de 5.03 kHz'],
 'LC pasa altos':[AC+'capacitor 1e-6 IN A;inductor 0.001 A 0;resistor 50 A 0','Filtro LC pasa altos de 5.03 kHz'],
 'Wheatstone':['dc 5 V 0;resistor 1000 V A;resistor 1000 A 0;resistor 1000 V B;thermistor 1100 B 0;voltmeter 0 A B','Puente de Wheatstone'],
 'R-2R':['logic 5 0 D0;logic 5 0 D1;logic 5 0 D2;logic 5 0 D3;resistor 20000 A 0;resistor 20000 D0 A;resistor 10000 A B;resistor 20000 D1 B;resistor 10000 B C;resistor 20000 D2 C;resistor 10000 C D;resistor 20000 D3 D','Conversor D/A en escalera R-2R de 4 bits'],
 // Diodes
 'LED':['dc 5 V 0;resistor 330 V A;led 2 A 0','LED con resistencia limitadora'],
 'media onda':[AC+'diode 0.7 IN A;resistor 1000 A 0','Rectificador de media onda'],
 'media onda con filtro':[AC+'diode 0.7 IN A;electrolytic 1e-4 A 0;resistor 1000 A 0','Rectificador de media onda con filtro'],
 'puente':['ac 12 P N frequency=50;diode 0.7 P A;diode 0.7 N A;diode 0.7 0 P;diode 0.7 0 N;electrolytic 1e-3 A 0;resistor 100 A 0','Rectificador de onda completa en puente con filtro'],
 'punto medio':['ac 170 L 0 frequency=50;transformer2 10 L 0 A 0 0 B;diode 0.7 A P;diode 0.7 B P;electrolytic 1e-3 P 0;resistor 100 P 0','Rectificador de onda completa con punto medio y filtro'],
 'fuente lineal':['ac 17 P N frequency=50;bridge 0.7 P A N 0;electrolytic 1e-3 A 0;regulator 12 A OUT 0;resistor 100 OUT 0','Fuente de alimentación lineal regulada'],
 'duplicador':[AC+'capacitor 1e-6 IN X;diode 0.7 0 X;diode 0.7 X Y;capacitor 1e-6 Y 0;resistor 1e5 Y 0','Duplicador de tensión'],
 'duplicador negativo':[AC+'capacitor 1e-6 IN X;diode 0.7 X 0;diode 0.7 Y X;capacitor 1e-6 Y 0;resistor 1e5 Y 0','Duplicador de tensión'],
 'duplicador de onda completa':[AC+'diode 0.7 IN P;diode 0.7 N IN;capacitor 1e-6 P 0;capacitor 1e-6 0 N;resistor 1e5 P N','Duplicador de tensión de onda completa'],
 'cascada de cuatro':[AC+'capacitor 1e-6 IN A;diode 0.7 0 A;diode 0.7 A B;capacitor 1e-6 0 B;diode 0.7 B C;capacitor 1e-6 A C;diode 0.7 C D;capacitor 1e-6 B D;resistor 1e6 D 0','Multiplicador de tensión por 4'],
 'zener':['dc 12 V 0;resistor 470 V Z;zener 5.1 0 Z;resistor 1000 Z 0','Regulador con diodo zener de 5.1 V'],
 'recortador':[AC+'resistor 1000 IN A;diode 0.7 A 0;diode 0.7 0 A','Recortador con diodos'],
 'fijador':[AC+'capacitor 1e-6 IN A;diode 0.7 0 A;resistor 1e5 A 0','Fijador de nivel con diodo'],
 // Transistors
 'emisor común':[V+AC+'capacitor 1e-5 IN B;resistor 47000 V B;resistor 10000 B 0;resistor 2200 V C;npn 200 C B E;resistor 470 E 0;electrolytic 1e-4 E 0','Amplificador en emisor común'],
 'colector común':[V+AC+'capacitor 1e-5 IN B;resistor 47000 V B;resistor 47000 B 0;npn 200 V B E;resistor 1000 E 0','Seguidor de emisor (colector común)'],
 'base común':[V+AC+'capacitor 1e-5 IN E;resistor 47000 V B;resistor 10000 B 0;capacitor 1e-5 B 0;resistor 2200 V C;npn 200 C B E;resistor 470 E 0','Amplificador en base común'],
 'fuente común':[V+AC+'capacitor 1e-5 IN G;resistor 1e6 V G;resistor 1e6 G 0;resistor 2200 V D;nmos 2 D G S;resistor 470 S 0','Amplificador en fuente común'],
 'cascodo':[V+AC+'capacitor 1e-5 IN B;resistor 47000 V B2;resistor 10000 B2 B;resistor 10000 B 0;capacitor 1e-5 B2 0;resistor 2200 V C;npn 200 C B2 M;npn 200 M B E;resistor 470 E 0','Amplificador cascodo'],
 'triodo':['dc 250 V 0;ac 0.1 G 0;triode 100 P G K;resistor 100000 V P;resistor 1500 K 0','Amplificador en cátodo común con triodo'],
 'llave de relé':['dc 12 V 0;pulse 5 IN 0 frequency=2;resistor 1000 IN B;npn 200 C B 0;relay 12 V C - - -;diode 0.7 C V','Llave a transistor para relé'],
 'Darlington':['dc 12 V 0;pulse 5 IN 0 frequency=2;resistor 10000 IN B;npn 100 C B X;npn 100 C X 0;resistor 10 V C','Par Darlington'],
 'espejo':['dc 12 V 0;resistor 10000 V A;npn 200 A A 0;npn 200 B A 0;resistor 1000 V B','Espejo de corriente'],
 'astable':[V+'resistor 1000 V C1;resistor 1000 V C2;resistor 47000 V B1;resistor 47000 V B2;capacitor 1e-7 C1 B2;capacitor 1e-7 C2 B1;npn 200 C1 B1 0;npn 200 C2 B2 0','Multivibrador astable de 153 Hz'],
 'biestable':[V+'resistor 1000 V C1;resistor 1000 V C2;resistor 47000 C1 B2;resistor 47000 C2 B1;npn 200 C1 B1 0;npn 200 C2 B2 0','Biestable con dos transistores'],
 'monoestable':[V+'resistor 1000 V C1;resistor 1000 V C2;resistor 47000 C1 B2;capacitor 1e-6 C2 B1;resistor 47000 V B1;npn 200 C1 B1 0;npn 200 C2 B2 0','Multivibrador monoestable'],
 'Colpitts':[V+'resistor 47000 V B;resistor 10000 B 0;capacitor 1e-7 B 0;inductor 1e-4 V C;capacitor 1e-9 C E;capacitor 1e-9 E 0;npn 200 C B E;resistor 1000 E 0','Oscilador Colpitts de 712 kHz'],
 'Hartley':[V+'resistor 47000 V B;resistor 10000 B 0;capacitor 1e-7 B 0;inductor 5e-5 V E2;inductor 5e-5 E2 C;capacitor 1e-9 V C;npn 200 C B E;resistor 100 E E2;resistor 1000 E 0','Oscilador Hartley de 503 kHz'],
 'desplazamiento de fase':[V+'resistor 4700 V C;npn 300 C B E;resistor 470 E 0;resistor 100000 V B;capacitor 1e-8 C X;resistor 10000 X 0;capacitor 1e-8 X Y;resistor 10000 Y 0;capacitor 1e-8 Y B;resistor 22000 B 0','Oscilador por desplazamiento de fase'],
 'cristal':['dc 5 V 0;not 5 A B;resistor 1e6 A B;crystal 1e6 A B;capacitor 2.2e-11 A 0;capacitor 2.2e-11 B 0','Oscilador a cristal de 1 MHz'],
 'regulador serie':['dc 15 V 0;resistor 470 V B;zener 5.6 0 B;npn 100 V B OUT;resistor 100 OUT 0','Regulador serie con zener y transistor (4.95 V)'],
 'corriente constante':['dc 12 V 0;resistor 4700 V B;zener 3.3 0 B;npn 100 C B E;resistor 270 E 0;resistor 100 V C','Fuente de corriente constante con transistor'],
 'limitador de corriente':['dc 12 V 0;resistor 4700 V B;npn 100 C B S;npn 100 B S 0;resistor 1 S 0;resistor 10 V C','Limitador de corriente a 650 mA'],
 'puente H':['dc 12 V 0;logic 5 0 A;logic 5 0 B;npn 100 V A M1;npn 100 M1 B 0;npn 100 V B M2;npn 100 M2 A 0;motor 12 M1 M2','Puente H para motor'],
 // Operational amplifiers
 'inversor':[AC+'resistor 1000 IN M;resistor 10000 M O;opamp 1e5 0 M O','Amplificador inversor (ganancia −10)'],
 'no inversor':[AC+'resistor 1000 M 0;resistor 10000 M O;opamp 1e5 IN M O','Amplificador no inversor (ganancia 11)'],
 'seguidor':[AC+'opamp 1e5 IN O O;resistor 1000 O 0','Seguidor de tensión'],
 'sumador':[AC+'ac 1 I2 0;resistor 1000 IN M;resistor 1000 I2 M;resistor 10000 M O;opamp 1e5 0 M O','Sumador inversor'],
 'diferencial':[AC+'ac 1 I2 0;resistor 1000 IN M;resistor 10000 M O;resistor 1000 I2 P;resistor 10000 P 0;opamp 1e5 P M O','Amplificador diferencial (ganancia 10)'],
 'instrumentación':[AC+'ac 1 I2 0;opamp 1e5 IN A O1;opamp 1e5 I2 B O2;resistor 1000 A B;resistor 10000 A O1;resistor 10000 B O2;resistor 10000 O1 M;resistor 10000 M O;resistor 10000 O2 P;resistor 10000 P 0;opamp 1e5 P M O','Amplificador de instrumentación con tres operacionales'],
 'integrador':[AC+'resistor 1000 IN M;capacitor 1e-7 M O;opamp 1e5 0 M O','Integrador'],
 'derivador':[AC+'capacitor 1e-7 IN M;resistor 10000 M O;opamp 1e5 0 M O','Derivador'],
 'activo pasa bajos':[AC+'resistor 1000 IN M;resistor 10000 M O;capacitor 1e-8 M O;opamp 1e5 0 M O','Filtro activo pasa bajos de 1.59 kHz'],
 'Sallen-Key':[AC+'resistor 10000 IN X;resistor 10000 X P;capacitor 1e-8 X O;capacitor 1e-8 P 0;opamp 1e5 P O O','Filtro activo Sallen-Key pasa bajos de 1.59 kHz'],
 'Sallen-Key pasa altos':[AC+'capacitor 1e-8 IN X;capacitor 1e-8 X P;resistor 10000 X O;resistor 10000 P 0;opamp 1e5 P O O','Filtro activo Sallen-Key pasa altos de 1.59 kHz'],
 'pasa banda activo':[AC+'resistor 10000 IN X;resistor 1000 X 0;capacitor 1e-8 X O;capacitor 1e-8 X M;resistor 100000 M O;opamp 1e5 0 M O','Filtro activo pasa banda de 1.67 kHz'],
 'comparador':[AC+'dc 2 R 0;opamp 1e5 IN R O;resistor 1000 O 0','Comparador'],
 'Schmitt':[AC+'resistor 1000 P 0;resistor 10000 P O;opamp 1e5 P IN O','Comparador con histéresis'],
 'ventana':['dc 5 V 0;ac 5 IN 0;dc 3 H 0;dc 1 L 0;lm393 5 H IN 0 O;lm393 5 IN L 0 O;resistor 10000 V O','Comparador de ventana'],
 'relajación':['resistor 10000 M O;capacitor 1e-7 M 0;resistor 10000 P O;resistor 10000 P 0;opamp 1e5 P M O','Oscilador de relajación (onda cuadrada)'],
 'triangular':['resistor 10000 S M;capacitor 1e-7 M T;opamp 1e5 0 M T;resistor 10000 T P;resistor 20000 P S;opamp 1e5 P 0 S','Generador de onda triangular y cuadrada'],
 'Wien':['resistor 10000 O X;capacitor 1e-8 X P;resistor 10000 P 0;capacitor 1e-8 P 0;resistor 1000 M 0;resistor 2100 M O;opamp 1e5 P M O','Oscilador de puente de Wien de 1.59 kHz'],
 'rectificador de precisión':[AC+'opamp 1e5 IN Y O;diode 0.7 O Y;resistor 10000 Y 0','Rectificador de precisión'],
 'detector de pico':[AC+'opamp 1e5 IN Y O;diode 0.7 O Y;capacitor 1e-7 Y 0;resistor 1e6 Y 0','Detector de pico'],
 'transimpedancia':['photodiode 1e-6 0 M;resistor 1e5 M O;opamp 1e5 0 M O','Amplificador de transimpedancia'],
 'logarítmico':[AC+'resistor 10000 IN M;diode 0.7 M O;opamp 1e5 0 M O','Amplificador logarítmico'],
 'corriente controlada':['dc 12 V 0;dc 1 IN 0;opamp 1e5 IN S G;nmos 2 D G S;resistor 10 S 0;resistor 10 V D','Fuente de corriente controlada por tensión'],
 'regulador con operacional':['dc 15 V 0;dc 2.5 R 0;opamp 1e5 R F G;npn 100 V G OUT;resistor 10000 OUT F;resistor 10000 F 0;resistor 100 OUT 0','Regulador lineal con operacional y transistor de paso'],
 // Power
 'buck':['dc 24 V 0;pulse 10 G SW frequency=100000;nmos 2 V G SW;schottky 0.4 0 SW;inductor 4.7e-5 SW O;electrolytic 1e-4 O 0;resistor 5 O 0','Convertidor reductor (buck) a 100 kHz'],
 'boost':['dc 12 V 0;pulse 10 G 0 frequency=100000;inductor 4.7e-5 V SW;nmos 2 SW G 0;schottky 0.4 SW O;electrolytic 1e-4 O 0;resistor 50 O 0','Convertidor elevador (boost) a 100 kHz'],
 'buck-boost':['dc 12 V 0;pulse 10 G SW frequency=100000;nmos 2 V G SW;inductor 4.7e-5 SW 0;schottky 0.4 O SW;electrolytic 1e-4 0 O;resistor 50 O 0','Convertidor inversor (buck-boost) a 100 kHz'],
 'SEPIC':['dc 12 V 0;pulse 10 G 0 frequency=100000;inductor 4.7e-5 V SW;nmos 2 SW G 0;capacitor 1e-5 SW Y;inductor 4.7e-5 Y 0;schottky 0.4 Y O;electrolytic 1e-4 O 0;resistor 50 O 0','Convertidor SEPIC a 100 kHz'],
 'Cuk':['dc 12 V 0;pulse 10 G 0 frequency=100000;inductor 4.7e-5 V SW;nmos 2 SW G 0;capacitor 1e-5 SW Y;schottky 0.4 Y 0;inductor 4.7e-5 Y O;electrolytic 1e-4 0 O;resistor 50 O 0','Convertidor Ćuk a 100 kHz'],
 'buck sincrónico':['dc 24 V 0;pulse 10 G SW frequency=100000;pulse 10 H 0 frequency=100000;nmos 2 V G SW;nmos 2 SW H 0;inductor 4.7e-5 SW O;electrolytic 1e-4 O 0;resistor 5 O 0','Convertidor reductor sincrónico a 100 kHz'],
 'flyback':['dc 24 V 0;pulse 10 G 0 frequency=100000;transformer 2 V D 0 S;nmos 2 D G 0;schottky 0.4 S O;electrolytic 1e-4 O 0;resistor 50 O 0','Convertidor flyback a 100 kHz'],
 'forward':['dc 24 V 0;pulse 10 G 0 frequency=100000;transformer 2 V D S 0;nmos 2 D G 0;schottky 0.4 S X;schottky 0.4 0 X;inductor 1e-4 X O;electrolytic 1e-4 O 0;resistor 50 O 0','Convertidor directo (forward) a 100 kHz'],
 'LM317':['dc 15 V 0;lm317 1.25 V O A;resistor 240 O A;resistor 720 A 0;resistor 100 O 0','Regulador lineal ajustable a 5 V'],
 'LM317 de corriente':['dc 15 V 0;lm317 1.25 V O A;resistor 12.5 O A;led 2 A 0','Fuente de corriente de 100 mA con LM317'],
 'TL431':['dc 12 V 0;resistor 470 V O;tl431 2.5 R O 0;resistor 10000 O R;resistor 10000 R 0','Regulador derivado con TL431 a 5 V'],
 'dimmer':['ac 311 L 0 frequency=50;lamp 100 L A;resistor 47000 A X;capacitor 1e-7 X 0;diac 32 X G;triac 0.01 A 0 G','Atenuador (dimmer) con triac y diac'],
 // Digital
 '555 astable':['dc 5 V 0;555 5 0 T O V V D T -;resistor 1000 V D;resistor 10000 D T;capacitor 1e-7 T 0','Temporizador 555 como oscilador de 687 Hz'],
 '555 monoestable':['dc 5 V 0;pulse 5 IN 0;555 5 0 IN O V V D D -;resistor 10000 V D;capacitor 1e-5 D 0','Temporizador 555 como monoestable: pulsos de 110 ms'],
 'RS':['logic 5 0 S;logic 5 0 R;nand 5 S Q2 Q1;nand 5 Q1 R Q2','Biestable RS con compuertas NAND'],
 'semisumador':['logic 5 0 A;logic 5 0 B;xor 5 A B S;and 5 A B C','Semisumador'],
 'sumador completo':['logic 5 0 A;logic 5 0 B;logic 5 0 K;xor 5 A B X;xor 5 X K S;and 5 A B C1;and 5 X K C2;or 5 C1 C2 C','Sumador completo de 1 bit'],
 'anillo':['not 5 A B;not 5 B C;not 5 C A','Oscilador en anillo de 3 inversores'],
 'Schmitt RC':['dc 5 V 0;hc14 5 A V 0 O;resistor 10000 O A;capacitor 1e-8 A 0','Oscilador RC con compuerta'],
};
for(const [name,[text,wanted]]of Object.entries(known))test('reconoce: '+name,()=>{const found=names(text);assert.equal(found[0],wanted,found.join(' + '));});
test('lo que no es ningún circuito conocido no recibe un nombre',()=>{
 for(const text of ['dc 5 V 0;resistor 1000 V 0','dc 5 V 0;resistor 0.1 V A;resistor 1000 A 0','dc 12 V 0;motor 12 V 0','ac 5 IN 0;resistor 1000 IN 0','dc 5 V 0;capacitor 1e-6 V 0'])assert.deepEqual(names(text),[],text);
 // A diode beside a coil is there for its current: it neither rectifies nor lifts anything.
 assert.ok(!names('dc 12 V 0;pulse 5 G 0 frequency=2;nmos 2 D G 0;solenoid 12 V D;diode 0.7 D V').some(n=>/Rectificador|elevador|Convertidor/.test(n)));
});
test('la captura y las conexiones solas dicen lo mismo',()=>{
 for(const key of ['buck','boost','buck-boost','media onda con filtro','emisor común','inversor','duplicador','zener','flyback']){const p=build(known[key][0]),duty=/frequency=100000/.test(known[key][0]),r=simulate(p,{mode:'transient',duration:duty?2e-4:.005,steps:800,timestep:'adaptive',semiconductors:'physical',faults:false,captureEvents:true,compactCapture:true});assert.equal(adviseCircuit(p,r).blocks[0].text,known[key][1],key);}
});
test('los circuitos grandes se reconocen por lo que son, sin simular y al instante',()=>{
 const open=name=>JSON.parse(fs.readFileSync(new URL('../dist/circuitos/'+name+'.circuitlab',import.meta.url),'utf8')),of=name=>{const p=open(name),start=performance.now(),b=circuitKinds(p,topology(p)).blocks.map(b=>b.text);assert.ok(performance.now()-start<1500);return b;};
 const supply=of('fuente-conmutada-240w');assert.equal(supply[0],'Fuente conmutada desde la red');assert.ok(supply.includes('Convertidor elevador (boost)')&&supply.includes('Convertidor de puente completo')&&supply.includes('Rectificación sincrónica'),supply.join(' + '));
 const drive=of('variador-trifasico');assert.equal(drive[0],'Variador de frecuencia trifásico');assert.ok(drive.includes('Inversor trifásico')&&drive.includes('Rectificador trifásico'));
 assert.ok(of('amplificador-de-audio').some(b=>/clase AB/.test(b)));assert.match(of('computadora-8-bits').at(-1),/^Sistema digital: .*memorias/);assert.match(of('mesa-posicionadora').find(b=>/Pico/.test(b)),/puente H/);
});
