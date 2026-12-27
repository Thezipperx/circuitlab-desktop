// Example circuits written as a list of nets. The part goes in the middle, sources and loads
// that only touch one terminal sit beside it, and the rest goes below, joined by net labels.
import {makeComponent,pins,byType} from './catalog.mjs';
import {logicChips} from './logic-devices.mjs';
import {boardSpecs,boardPins,addedBoards} from './mcu-board.mjs';
import {busExamples} from './bus-examples.mjs';

const clock=frequency=>['clock',5,{frequency,duty:.5}];
// nets: one per terminal ('0' is ground, '' stays open). parts: [type, value, nets, extra].
const E=(name,description,nets,parts,simulation,device={})=>({name,description,nets:nets.split(' ').map(n=>n==='-'?'':n),parts,simulation,device});
const run=(duration,extra={})=>({duration,...extra});
const R=(value,...nets)=>['resistor',value,nets],V=(value,net,extra)=>['dc',value,[net,'0'],extra],C=(value,...nets)=>['capacitor',value,nets];
const lit=(value,frequency,net)=>['clock',value,[net,'0'],{frequency,duty:.5}];
const drops=(names,ohms,suffix='x')=>names.map(n=>R(ohms,n,n+suffix));

const table={
 rgbled:()=>E('LED RGB · mezcla de colores','Tres relojes de distinta frecuencia encienden el rojo, el verde y el azul, cada uno con su resistencia de 220 Ω. El cátodo es común.','R G B 0',[lit(5,4,'RED'),lit(5,2,'GREEN'),lit(5,1,'BLUE'),R(150,'RED','R'),R(110,'GREEN','G'),R(100,'BLUE','B')],run(1,{quantityB:'current'})),
 dualdiode:()=>E('Diodo doble · fuente de respaldo','Los cátodos unidos eligen la mayor de dos fuentes: una senoidal de 5 V pico y una batería de 3 V.','A B OUT',[['ac',5,['A','0'],{frequency:50}],V(3,'B'),R(1000,'OUT','0')],run(.04)),
 resnet:()=>E('Red de resistencias · pull-up','Ocho resistencias de 10 kΩ llevan sus líneas a 5 V. Una entrada se baja con un reloj a través de 1 kΩ.','D0 D1 D2 D3 D4 D5 D6 D7 VCC',[V(5,'VCC'),['clock',5,['CK','0'],{frequency:5,duty:.5}],R(1000,'CK','D0'),...[1,2,3,4,5,6,7].map(i=>R(100000,'D'+i,'0'))],run(.6)),
 segdisplay:()=>E('Display de 7 segmentos · número 5','Cátodo común. Los segmentos a, c, d, f y g reciben 5 V con 330 Ω cada uno; el punto parpadea a 2 Hz.','a - c d - f g dp 0',[V(5,'VCC'),...['a','c','d','f','g'].map(n=>R(330,'VCC',n)),lit(5,2,'CK'),R(330,'CK','dp')],run(1)),
 dpdt:()=>E('Llave doble · inversión de marcha','La llave cruza los dos cables de un motor de 12 V: con valor 0 gira en un sentido y con valor 1 en el otro.','VCC M1 M2 0 M2 M1',[V(12,'VCC',{ratings:{maxCurrent:10}}),['motor',12,['M1','M2']]],run(.5,{quantityB:'current'})),
 npnbias:()=>E('Transistor digital NPN · carga desde lógica','Una señal de 5 V maneja la carga de 1 kΩ a 12 V sin resistencia externa de base.','OUT IN 0',[lit(5,10,'IN'),V(12,'VCC'),R(1000,'VCC','OUT')],run(.3)),
 pnpbias:()=>E('Transistor digital PNP · llave del lado positivo','La carga recibe 5 V cuando la entrada baja a 0.','OUT IN VCC',[lit(5,10,'IN'),V(5,'VCC'),R(1000,'OUT','0')],run(.3)),
 nmosdep:()=>E('MOSFET de empobrecimiento · fuente de corriente','La resistencia de fuente de 100 Ω polariza la puerta: la corriente casi no cambia mientras la alimentación sube y baja.','VDD 0 S',[['ac',10,['VDD','0'],{frequency:50,offset:20}],R(100,'S','0')],run(.04)),
 triode:()=>E('Triodo ECC83 · etapa de audio','Cátodo común con 100 kΩ de placa y 1,5 kΩ de cátodo, alimentado con 250 V. Amplifica unas 60 veces e invierte la señal.','A IN K',[['ac',.1,['IN','0'],{frequency:1000}],V(250,'HT'),R(100000,'HT','A'),R(1500,'K','0'),['electrolytic',2.2e-5,['K','0'],{ic:1.2}]],run(.004,{initialConditions:'op',channelB:'device'}),{part:'ECC83',ratings:{maxPower:1.2}}),
 pentode:()=>E('Pentodo EL84 · corriente según la grilla','Placa y pantalla a 250 V. La grilla recorre de −14 a 0 V: la corriente de placa crece y la potencia se mantiene en la zona de trabajo.','HT G 0 HT',[V(250,'HT',{ratings:{maxCurrent:1}}),['ac',3.5,['G','0'],{frequency:1000,offset:-9}]],run(.002,{quantityB:'current'}),{part:'EL84',value:19}),
 tubediode:()=>E('Diodo de vacío · rectificador','Rectifica una senoidal de 100 V pico sobre 10 kΩ. No tiene umbral: la caída crece con la corriente.','A K',[['ac',100,['A','0'],{frequency:50}],R(10000,'K','0')],run(.04)),
 relay2:()=>E('Relé de 2 polos · dos cargas','La bobina de 12 V conmuta a 2 Hz. El primer polo alterna entre dos cargas y el segundo corta otra fuente.','COIL 0 VCC NC NO V24 - LOAD',[['clock',12,['COIL','0'],{frequency:2,duty:.5}],V(12,'VCC'),V(24,'V24'),R(1000,'NC','0'),R(1000,'NO','0'),R(3300,'LOAD','0')],run(1)),
 relaylatch:()=>E('Relé biestable · pulsos de SET y RESET','Un pulso de 20 ms en SET lo acciona y otro en RESET lo libera. Entre pulsos conserva su posición sin consumir.','SET 0 RESET 0 VCC - OUT - - -',[['pwl',0,['SET','0'],{points:'0 0, 100m 0, 101m 5, 121m 5, 122m 0, 1 0',repeat:0}],['pwl',0,['RESET','0'],{points:'0 0, 500m 0, 501m 5, 521m 5, 522m 0, 1 0',repeat:0}],V(12,'VCC'),R(1000,'OUT','0')],run(1)),
 ssr:()=>E('Relé de estado sólido · carga alterna','Un reloj de 5 V enciende el LED con 330 Ω y la salida deja pasar una senoidal de 24 V hacia 1 kΩ.','A 0 LINE OUT',[lit(5,5,'CK'),R(330,'CK','A'),['ac',24,['LINE','0'],{frequency:50}],R(1000,'OUT','0')],run(.4)),
 optotriac:()=>E('Optotriac · disparo de carga alterna','Al encender el LED el triac conduce en ambos sentidos. Al apagarlo termina el semiciclo antes de cortarse.','A 0 LINE OUT',[lit(5,10,'CK'),R(330,'CK','A'),['ac',50,['LINE','0'],{frequency:50}],R(1000,'OUT','0')],run(.2)),
 transformer2:()=>E('Transformador con punto medio · rectificador','El secundario doble con punto medio y dos diodos rectifica onda completa. La carga ve un solo diodo en serie.','LINE 0 S1 0 0 S2',[['ac',120,['LINE','0'],{frequency:50}],['diode',.7,['S1','OUT']],['diode',.7,['S2','OUT']],R(1000,'OUT','0')],run(.06)),
 emi:()=>E('Ruido externo · zumbido de la red','Dos divisores dan la misma tensión. El de 1 MΩ recoge el zumbido de un cable de red cercano; el de 1 kΩ casi no lo nota. Acercá la fuente de ruido o cambiá su origen en Propiedades.','-',[R(1e6,'ALTA','0'),R(1e6,'VCC','ALTA'),C(2e-11,'ALTA','0'),V(5,'VCC'),R(1000,'VCC','BAJA'),R(1000,'BAJA','0')],run(.06,{channelB:'last'})),
 isource:()=>E('Fuente de corriente senoidal','Una corriente de 1 mA pico sobre 1 kΩ da 1 V pico. Cambiá la forma de onda en Avanzadas.','0 OUT',[R(1000,'OUT','0')],run(.004)),
 cd4052:()=>E('CD4052 · dos señales por cuatro canales','A alterna a 5 Hz entre los canales 0 y 1 de X. El canal 0 trae una senoidal y el 1 una tensión fija.','X0 X1 0 0 Y0 0 0 0 A 0 0 VCC 0 0 X Y',[V(5,'VCC'),['ac',1,['X0','0'],{frequency:50,offset:2.5}],V(1,'X1'),V(4,'Y0'),lit(5,5,'A'),R(10000,'X','0'),R(10000,'Y','0')],run(.4)),
 cd4053:()=>E('CD4053 · tres llaves inversoras','A, B y C eligen una de dos tensiones para cada salida.','L H L H L H A B C 0 VCC 0 0 X Y Z',[V(5,'VCC'),V(1,'L'),V(4,'H'),lit(5,10,'A'),lit(5,5,'B'),lit(5,2.5,'C'),R(10000,'X','0'),R(10000,'Y','0'),R(10000,'Z','0')],run(.4)),
 cd4067:()=>E('CD4067 · recorrido de canales','A y B recorren los cuatro primeros canales, conectados a un divisor de cinco resistencias.','VCC P1 P2 P3 0 0 0 0 0 0 0 0 0 0 0 0 A B 0 0 0 VCC 0 OUT',[V(5,'VCC'),R(1000,'VCC','P1'),R(1000,'P1','P2'),R(1000,'P2','P3'),R(1000,'P3','0'),lit(5,10,'A'),lit(5,5,'B'),R(100000,'OUT','0')],run(.4)),
 analogspdt:()=>E('Llave analógica inversora · modulador','IN elige entre una senoidal y su referencia de 2,5 V.','S0 S1 IN VCC 0 OUT',[V(5,'VCC'),['ac',2,['S0','0'],{frequency:200,offset:2.5}],V(2.5,'S1'),lit(5,20,'IN'),R(10000,'OUT','0')],run(.1)),
 buckreg:()=>E('Regulador reductor · 12 V a 5 V','Un LM2596 ajustable con 33 µH, 220 µF y diodo Schottky. El divisor de 3,07 kΩ y 1 kΩ fija 5 V. Mirá la conmutación en SW con una base de tiempo corta.','VIN VIN 0 SW FB',[V(12,'VIN',{ratings:{maxCurrent:10}}),['schottky',.4,['0','SW'],{ratings:{maxCurrent:5}}],['inductor',3.3e-5,['SW','OUT'],{ratings:{maxCurrent:5}}],['electrolytic',2.2e-4,['OUT','0']],R(3070,'OUT','FB'),R(1000,'FB','0'),['resistor',5,['OUT','0'],{ratings:{maxPower:10}}]],run(.004,{channelB:'last'})),
 boostreg:()=>E('Regulador elevador · 5 V a 12 V','Un elevador con 22 µH, 47 µF y diodo Schottky. El divisor de 86 kΩ y 10 kΩ fija 12 V sobre 100 Ω.','VIN VIN 0 SW FB',[V(5,'VIN',{ratings:{maxCurrent:10}}),['inductor',2.2e-5,['VIN','SW'],{ratings:{maxCurrent:8}}],['schottky',.4,['SW','OUT'],{ratings:{maxCurrent:5}}],['electrolytic',4.7e-5,['OUT','0']],R(86000,'OUT','FB'),R(10000,'FB','0'),['resistor',100,['OUT','0'],{ratings:{maxPower:5}}]],run(.004,{channelB:'last'})),
 dcdc:()=>E('Módulo DC-DC · 12 V a 5 V aislados','La salida entrega 0,5 A y la entrada toma 0,25 A: la potencia se conserva salvo el 15 % de pérdidas.','VIN 0 OUT 0',[V(12,'VIN'),['resistor',10,['OUT','0'],{ratings:{maxPower:5}}]],run(.02,{quantityA:'current'})),
 acdc:()=>E('Fuente AC-DC · red de 220 V','Módulo de 12 V conectado a 220 V eficaces y 50 Hz. Arranca a los pocos ciclos y alimenta 24 Ω.','L N OUT 0',[['ac',311,['L','N'],{frequency:50}],R(1e6,'N','0'),['resistor',24,['OUT','0'],{ratings:{maxPower:10}}]],run(.1,{channelB:'last'})),
 mains:()=>E('Red eléctrica · transformador y rectificador','La red de 220 V eficaces alimenta un transformador de 220 a 12 V con un fusible en la fase. El puente y 2200 µF dan unos 15 V a la carga.','L N PE',[['fuse',.1,['L','LF'],{ratings:{maxCurrent:3}}],['transformer',18.3,['LF','N','S1','S2'],{ratings:{maxPower:60,maxCurrent:5,maxVoltage:400}}],['bridge',.7,['S1','OUT','S2','0']],['electrolytic',2.2e-3,['OUT','0']],R(1e6,'PE','0'),['resistor',100,['OUT','0'],{ratings:{maxPower:5}}]],run(.1,{channelB:'last'})),
 buckmodule:()=>E('Módulo reductor · 24 V a 5 V','Un divisor de 3,3 kΩ y 1,1 kΩ lleva la salida a FB: el módulo la sube hasta que FB vale 1,25 V. Cambiá el divisor, o inyectá corriente en FB desde otro circuito, y la salida lo sigue.','VIN 0 OUT 0 FB',[V(24,'VIN',{ratings:{maxCurrent:10}}),['resistor',3300,['OUT','FB']],R(1100,'FB','0'),['resistor',5,['OUT','0'],{ratings:{maxPower:20}}]],run(.01,{channelB:'last'})),
 chargepump:()=>E('ICL7660 · −5 V a partir de +5 V','Dos capacitores de 10 µF y el conmutador interno entregan una tensión negativa a 5 kΩ.','VCC CP CN 0 OUT',[V(5,'VCC'),C(1e-5,'CP','CN'),C(1e-5,'0','OUT'),R(5000,'OUT','0')],run(.02)),
 inampsupply:()=>E('Amplificador de instrumentación · puente','Un puente de 350 Ω con una rama desequilibrada. RG de 499 Ω da una ganancia de 100, y REF ubica el cero en 2,5 V.','P M G1 G2 VCC 0 REF OUT',[V(10,'VCC'),V(2.5,'REF'),['ac',.01,['SIG','0'],{frequency:50}],R(350,'VCC','P'),R(350,'P','SIG'),R(350,'VCC','M'),R(350,'M','0'),R(499,'G1','G2'),R(10000,'OUT','0')],run(.06,{channelB:'last'})),
 audioamp:()=>E('LM386 · amplificador de parlante','Ganancia 20 sobre un parlante de 8 Ω, acoplado con 220 µF. La salida descansa en la mitad de los 9 V.','IN 0 - - VCC 0 OUT',[['ac',.05,['IN','0'],{frequency:1000}],V(9,'VCC',{ratings:{maxCurrent:5}}),['electrolytic',2.2e-4,['OUT','SPK'],{ic:4.5}],['speaker',8,['SPK','0']]],run(.005,{initialConditions:'op'})),
};
function monostable(type){const r=logicChips[type],nets=r.inputs.map((n,k)=>({c:'CK',0:'0',1:'VCC',r:'RC'})[r.demo[k]]);return E(`${r.part} · pulso de duración fija`,`Cada flanco del reloj dispara un pulso cuya duración depende de 100 kΩ y 1 µF, sin importar cuánto dure el reloj.`,[...nets,'VCC','0','Q','QN'].join(' '),[V(5,'VCC'),lit(5,3,'CK'),R(1e5,'VCC','RC'),C(1e-6,'RC','0'),R(10000,'Q','0'),R(10000,'QN','0')],run(1,{channelB:'device'}));}
function logic(type){
 const r=logicChips[type];if(r.timing)return monostable(type);
 const rates={c:20,d:10,e:5,f:200},demo=r.demo,used=[...new Set(demo)].filter(k=>rates[k]),nets=r.inputs.map((_,k)=>({0:'0',1:'VCC'})[demo[k]]||'CK'+demo[k].toUpperCase()),pulled=r.open||/tres estados/.test(r.name);
 const outs=r.outputs.map((_,k)=>'Y'+k),parts=[V(5,'VCC'),...used.map(k=>lit(5,rates[k],'CK'+k.toUpperCase()))];
 if(type==='hc245'){const a=outs.slice(0,8);a.forEach((n,k)=>k<2?parts.push(['clock',5,[n,'0'],{frequency:[20,5][k],duty:.5}]):parts.push(R(10000,n,k%2?'VCC':'0')));outs.slice(8).forEach(n=>parts.push(R(10000,n,'0')));}
 else for(const n of outs)parts.push(R(pulled?4700:10000,n,pulled?'VCC':'0'));
 const how=r.open?' Las resistencias a VCC fijan el nivel alto.':pulled?' Con la habilitación inactiva, las resistencias a VCC fijan la salida.':'';
 return E(`${r.part} · ${r.name}`,`Los relojes de 5 V recorren sus entradas y cada salida tiene una carga.${how} VCC/GND explícitos.`,[...nets,'VCC','0',...outs].join(' '),parts,run(demo.includes('f')?.1:.4,{steps:400,channelB:'device'}));
}
function board(type){
 const b=boardSpecs[type],led=b.ledPin in b.gpioToTerminal?b.ledPin:b.gpios.find(p=>b.pwmPins.includes(p)),source=Object.keys(b.gpioToTerminal).map(Number).find(p=>b.analogPins.includes(p)&&p!==led),nets=boardPins[type].map(()=>'');
 nets[b.supplyTerminal]='VCC';for(const g of b.groundPins)nets[g]='0';for(const l of b.linked||[])nets[l]='VCC';nets[b.gpioToTerminal[led]]='OUT';nets[b.gpioToTerminal[source]]='POT';
 const name=(Object.entries(b.analogNames).find(([,p])=>p===source)||[source])[0],firmware=`// ${b.name}: el potenciómetro fija el ritmo del LED.\nvoid setup() {\n  Serial.begin(9600);\n  pinMode(${led}, OUTPUT);\n}\nvoid loop() {\n  int lectura = analogRead(${name});\n  Serial.println(lectura);\n  digitalWrite(${led}, HIGH);\n  delay(20 + lectura / ${b.adcBits===12?40:10});\n  digitalWrite(${led}, LOW);\n  delay(20 + lectura / ${b.adcBits===12?40:10});\n}\n`;
 return {name:`${b.name} · potenciómetro y LED`,description:'El sketch lee un potenciómetro, informa el valor por Serial y cambia el ritmo de un LED con resistencia de 330 Ω.',nets,parts:[V(b.voltage,'VCC'),['pot',10000,['VCC','0','POT'],{position:.3}],R(330,'OUT','LED'),['led',2,['LED','0']]],simulation:run(.5),device:{firmware}};
}
const recipes={...table,...busExamples({E,run,R,V,C}),...Object.fromEntries(Object.keys(logicChips).map(t=>[t,()=>logic(t)])),...Object.fromEntries(addedBoards.map(t=>[t,()=>board(t)]))};
export const deviceExampleTypes=Object.keys(recipes);

export function deviceExample(type){
 if(!Object.hasOwn(recipes,type))return null;
 const recipe=recipes[type](),p={version:1,id:crypto.randomUUID(),name:recipe.name.slice(0,100),description:recipe.description,components:[],wires:[]};
 const add=(kind,x,y,rotation,value,extra)=>{const c=makeComponent(kind,x,y,p.components);if(value!==undefined&&value!==null)c.value=value;Object.assign(c,{rotation},extra||{});p.components.push(c);return c;};
 const wire=(...points)=>{const clean=points.filter((q,i)=>!i||q.x!==points[i-1].x||q.y!==points[i-1].y);if(clean.length>1)p.wires.push({id:crypto.randomUUID(),points:clean});};
 // Labels stand above a terminal and grounds hang below it, unless the part is on that side.
 const mark=(net,q,below=false,above=false)=>{if(net==='0')add('ground',q.x,q.y+(above?-30:30),above?180:0);else if(net){const l=add('netlabel',q.x,q.y+(below?30:-30),below?180:0);l.net=net;}};
 const {part:_name,...props}=recipe.device,device=add(type,1000,800,0,props.value,props);if(recipe.device.part)device.part=recipe.device.part;
 const open=recipe.nets.flatMap((n,i)=>n?[]:[i]);if(open.length&&!boardSpecs[type])device.ncPins=open;
 const boards=recipe.parts.filter(q=>q[2].length>6),refs=new Map();
 const uses=new Map();for(const n of [...recipe.nets,...recipe.parts.flatMap(q=>q[2])])uses.set(n,(uses.get(n)||0)+1);
 const pending=recipe.parts.filter(q=>!boards.includes(q));let first=null,load=null;
 // The part goes in the middle; boards and other tall parts, to its right.
 const spread=(device,nets,center)=>{
 // A module much wider than a chip keeps its wires outside.
 const terminals=pins(device),width=Math.max(...terminals.map(q=>Math.abs(q.x-center))),reach=width>120?width:60,sides=[-1,1].map(side=>terminals.map((q,i)=>i).filter(i=>(q=>side<0?q.x<center:q.x>=center)(terminals[i])));
 sides.forEach((whole,s)=>{const bank=whole.filter(i=>nets[i]),middle=bank.length?Math.round(bank.reduce((sum,i)=>sum+terminals[i].y,0)/bank.length/10)*10+10:0;let hanging=false;const left=s===0,sign=left?-1:1,taken=new Set(whole.map(i=>terminals[i].y));let last=-Infinity;
  bank.forEach((index,k)=>{
   const net=nets[index],q=terminals[index],alone=net!=='0'&&!pending.some(([,,n])=>n.length===2&&n[0]===net&&n[1]==='0');
   // A label needs room under the ground of the row above.
   let y=Math.max(last+(hanging&&(alone||uses.get(net)>2)?110:70),middle+Math.round((k-(bank.length-1)/2)*7)*10);while(taken.has(y))y+=10;last=y;hanging=net==='0';
   const track=center+sign*(reach+50+k*10),end={x:center+sign*(reach+70+bank.length*10),y};
   wire(end,{x:track,y},{x:track,y:q.y},q);
   const at=pending.findIndex(([,,nets])=>nets.length===2&&nets[0]===net&&nets[1]==='0'&&net!=='0');
   if(at<0){mark(net,end);return;}
   const [source]=pending.splice(at,1),[kind,value,,extra]=source,c=add(kind,end.x+sign*50,y,left?180:0,value,extra);refs.set(source,c);
   if(uses.get(net)>2)mark(net,end);
   mark('0',pins(c)[1]);
  });
 });
 };
 spread(device,recipe.nets,1000);
 boards.forEach((board,k)=>{const [kind,value,nets,extra]=board,c=add(kind,1700+700*k,800,0,value,extra);refs.set(board,c);const free=nets.flatMap((n,i)=>n?[]:[i]);if(free.length&&!boardSpecs[kind])c.ncPins=free;spread(c,nets,1700+700*k);});
 // Whatever joins two nets goes below, upright, with a label at each end.
 const low=Math.max(...p.components.map(c=>c.y))+190;
 let slot=0;
 pending.forEach(source=>{const [kind,value,nets,extra]=source,wide=nets.length>2?1:0;if(slot%8+2*wide>7)slot=Math.ceil(slot/8)*8;slot+=wide;const column=slot%8,x=520+column*140,y=low+Math.floor(slot/8)*280;slot+=1+wide;const c=add(kind,x,y,nets.length===2?90:0,value,extra);refs.set(source,c);pins(c).forEach((q,i)=>{if(nets.length===2){const out={x:q.x,y:q.y+(i?20:-20)};wire(q,out);mark(nets[i],out,i===1,i===0);}else{const out={x:q.x+(q.x<x?-20:q.x>x?20:0),y:q.y+(q.x===x?q.y<y?-20:20:0)};wire(q,out);if(q.x===x)mark(nets[i],out,q.y>=y,q.y<y);else mark(nets[i],out);}});});
 const parts=recipe.parts.map(q=>refs.get(q)),sources=['clock','ac','pwl','pulse'];
 first=parts.find(c=>sources.includes(c.type))||parts[0]||device;
 load=recipe.simulation.quantityB||recipe.simulation.channelB==='device'?device:recipe.simulation.channelB==='last'?parts.at(-1):recipe.parts.map((q,i)=>[q,parts[i]]).filter(([q])=>['resistor','led','speaker'].includes(q[0])&&q[2].includes('0')).at(0)?.[1]||parts.at(-1)||device;
 // Tall parts would start above the sheet.
 const top=Math.min(...p.components.map(c=>c.y),...p.wires.flatMap(w=>w.points.map(q=>q.y))),down=top<100?Math.ceil((100-top)/10)*10:0;
 if(down){for(const c of p.components)c.y+=down;for(const w of p.wires)for(const q of w.points)q.y+=down;}
 const {channelB:_b,...simulation}=recipe.simulation;
 p.simulation={mode:'transient',steps:1000,speed:'auto',...simulation,channelA:first.ref,channelB:load.ref};
 return p;
}
