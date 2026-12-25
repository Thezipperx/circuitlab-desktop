// What happens when a part is not enough: in each circuit the right one works next to one that falls short,
// with the same drive and the same load. The figures of the descriptions are those of the formulas in the
// books, and the simulation gives the same.
import {makeComponent,pins} from './catalog.mjs';
import {useAdvice} from './part-advice.mjs';

const category='Piezas que no alcanzan',strong={maxCurrent:50,maxPower:2000};
function sheet(name,description){
 const p={version:1,id:crypto.randomUUID(),name,description,components:[],wires:[]},pin=(c,i)=>pins(c)[i];
 const add=(type,x,y,rotation=0,extra={})=>{const c=makeComponent(type,x,y,p.components);c.rotation=rotation;Object.assign(c,extra);p.components.push(c);return c;};
 const wire=(...points)=>{p.wires.push({id:crypto.randomUUID(),points:points.map(q=>({x:q.x,y:q.y}))});};
 return {p,add,wire,pin,
  // A part of the shops, with its limits and its speed.
  real:(type,part,x,y,rotation=0,extra={})=>{const c=add(type,x,y,rotation,extra),i=p.components.indexOf(c),own=useAdvice(c,{part});p.components[i]=own;return own;},
  ground:point=>add('ground',point.x,point.y+30),label:(point,net,offset=30)=>{const c=add('netlabel',point.x,point.y-offset,0,{net});wire(pin(c,0),point);return c;}};
}
const show=(duration,steps,channels,extra={})=>Object.assign({mode:'transient',duration,steps,speed:'auto',timestep:'adaptive',playback:'single'},...channels.map(([c,quantity='voltage'],i)=>({['channel'+'ABCD'[i]]:c.ref,['quantity'+'ABCD'[i]]:quantity})),extra);
// A supply at the left, whose name reaches the stages.
const supply=(s,value,x=160,y=330)=>{const v=s.add('dc',x,y,90,{value,ratings:strong});s.label(s.pin(v,0),'VCC');s.ground(s.pin(v,1));return v;};

// Two switches with a resistive load; `drive` puts what goes between the generator and the control pin.
function switches({name,description,volts,load,generator,type,parts,series,time,extra={}}){
 const s=sheet(name,description),{add,wire,pin,real,ground,label}=s;supply(s,volts);
 const g=add(generator.type,300,430,90,generator.values);ground(pin(g,1));label(pin(g,0),'MANDO');
 const stages=parts.map((part,i)=>{
  const x=640+i*360,q=real(type,part,x,380,0,extra),r=add('resistor',x,230,90,{value:load,ratings:{maxPower:2*volts*volts/load}}),b=add('resistor',x-130,380,0,{value:series,ratings:{maxPower:5}});
  label(pin(r,0),'VCC');wire(pin(r,1),pin(q,0));wire(pin(b,1),pin(q,1));label(pin(b,0),'MANDO');ground(pin(q,2));return q;
 });
 s.p.simulation=show(time,1500,[...stages.map(q=>[q]),[g]]);return s.p;
}
// A coil keeps the current going, as in any converter: at each cut the transistor holds all the voltage
// while its current still flows.
function slowBipolar(){
 const s=sheet(this.name,this.description),{add,wire,pin,real,ground,label}=s;supply(s,48,160,400);
 const g=add('funcgen',300,560,90,{value:5,frequency:1e5,waveform:1,ratings:strong});ground(pin(g,1));label(pin(g,0),'MANDO');
 const stages=['D44H11','TIP31C'].map((part,i)=>{
  const x=640+i*400,q=real('npn',part,x,510,0,{value:80}),r=add('resistor',x,190,90,{value:33,ratings:{maxPower:60}}),l=add('inductor',x,310,90,{value:4.7e-4,ic:i?.76:.65,ratings:{maxCurrent:3}}),d=real('diode','MUR120',x+100,250,270),b=add('resistor',x-130,510,0,{value:39,ratings:{maxPower:2}}),top=pin(r,0),low=pin(q,0);
  label(top,'VCC');wire(pin(r,1),pin(l,0));wire(pin(l,1),low);wire(low,{x:x+100,y:low.y},pin(d,0));wire(pin(d,1),{x:x+100,y:top.y},top);
  wire(pin(b,1),pin(q,1));label(pin(b,0),'MANDO');ground(pin(q,2));return q;
 });
 s.p.simulation=show(5e-5,2000,[...stages.map(q=>[q]),[g]]);return s.p;
}
function slowMosfet(){return switches({...this,volts:48,load:24,generator:{type:'pulse',values:{value:12,frequency:1e5,duty:.5}},type:'nmos',parts:['IRF540N','IRFP460'],series:47,time:4e-5});}
function slowIgbt(){
 const p=switches({...this,volts:300,load:30,generator:{type:'pulse',values:{value:15,frequency:1e5,duty:.5}},type:'igbt',parts:['HGTG20N60A4D','IKW15N120T2'],series:10,time:4e-5,extra:{transconductance:30,onResistance:.02}});
 Object.assign(p.simulation,{quantityA:'current',quantityB:'current',channelC:''});return p;
}
// A half-wave rectifier for each diode, as at the secondary of a converter.
function slowDiode(){
 const s=sheet(this.name,this.description),{add,wire,pin,real,ground,label}=s,diodes=[];
 const g=add('funcgen',200,330,90,{value:12,frequency:1e5,waveform:1,ratings:strong});ground(pin(g,1));label(pin(g,0),'SEC');
 ['UF4007','1N4007'].forEach((part,i)=>{
  const y=280+i*230,r=add('resistor',400,y,0,{value:22,ratings:{maxPower:10}}),d=real('diode',part,540,y),c=add('capacitor',660,y+50,90,{value:1e-6,ic:i?5.12:7.36}),load=add('resistor',800,y+50,90,{value:100,ratings:{maxPower:3}});diodes.push(d);d.junctionCapacitance=0; // only the charge that it stores is to be seen
  label(pin(r,0),'SEC');wire(pin(r,1),pin(d,0));wire(pin(d,1),pin(c,0));wire(pin(c,0),pin(load,0));wire(pin(c,1),pin(load,1));ground(pin(c,1));
 });
 s.p.simulation=show(4e-5,2000,diodes.map(d=>[d,'current']));return s.p;
}
function slowOpamp(){
 const s=sheet(this.name,this.description),{add,wire,pin,real,ground,label}=s,out=[];
 const v=add('ac',200,360,90,{value:3,frequency:1e5});ground(pin(v,1));label(pin(v,0),'ENTRADA');
 ['NE5532','LM358'].forEach((part,i)=>{
  const y=300+i*220,u=real('opamp',part,480,y),load=add('resistor',700,y+50,90,{value:10000}),a=pin(u,0),b=pin(u,1),o=pin(u,2);out.push(load);
  label({x:a.x-60,y:a.y},'ENTRADA');wire({x:a.x-60,y:a.y},a);wire(b,{x:b.x-20,y:b.y},{x:b.x-20,y:y+80},{x:o.x+50,y:y+80},{x:o.x+50,y:o.y});wire(o,{x:o.x+50,y:o.y},pin(load,0));ground(pin(load,1));
 });
 s.p.simulation=show(3e-5,1200,[...out.map(r=>[r]),[v]]);return s.p;
}
// A logic output and a phototransistor receive the same light.
function slowOpto(){
 const s=sheet(this.name,this.description),{add,wire,pin,real,ground,label}=s;supply(s,5,160,430);
 const g=add('pulse',300,430,90,{value:5,frequency:1e5,duty:.5});ground(pin(g,1));label(pin(g,0),'MANDO');
 const fast=add('logicopto',680,280,0,{value:.005}),slow=real('optocoupler','PC817',680,560),outputs=[];
 [[fast,0,1,4,5],[slow,0,1,2,3]].forEach(([u,anode,cathode,out,low])=>{
  const a=pin(u,anode),k=pin(u,cathode),o=pin(u,out),e=pin(u,low),r=add('resistor',a.x-110,a.y,0,{value:330}),up=add('resistor',o.x+130,o.y-60,90,{value:1000});outputs.push(up);
  label(pin(r,0),'MANDO');wire(pin(r,1),a);wire(k,{x:k.x-20,y:k.y},{x:k.x-20,y:k.y+40});ground({x:k.x-20,y:k.y+40});label(pin(up,0),'VCC');wire(o,{x:o.x+130,y:o.y},pin(up,1));wire(e,{x:e.x+30,y:e.y},{x:e.x+30,y:e.y+40});ground({x:e.x+30,y:e.y+40});
 });
 const vcc=pin(fast,2);label({x:vcc.x+40,y:vcc.y},'VCC');wire(vcc,{x:vcc.x+40,y:vcc.y});wire(pin(fast,3),{x:vcc.x+40,y:pin(fast,3).y},{x:vcc.x+40,y:vcc.y}); // enabled
 s.p.simulation=show(5e-5,1500,[...outputs.map(r=>[r]),[g]]);return s.p;
}
// The same square wave through two equal filters, as the output of a converter.
function filters({name,description,load,start,coils,capacitors,channels,time,extra={}}){
 const s=sheet(name,description),{add,wire,pin,ground,label}=s,all=[];
 const g=add('pulse',200,330,90,{value:12,frequency:1e5,duty:.5,ratings:strong});ground(pin(g,1));label(pin(g,0),'LLAVE');
 [0,1].forEach(i=>{
  const y=280+i*230,l=add('inductor',420,y,0,{ic:start,...coils[i]}),c=add('electrolytic',580,y+50,90,{ic:6,...capacitors[i]}),r=add('resistor',740,y+50,90,{value:load,ratings:{maxPower:30}});all.push({l,c,r});
  label(pin(l,0),'LLAVE');wire(pin(l,1),pin(c,0));wire(pin(c,0),pin(r,0));wire(pin(c,1),pin(r,1));ground(pin(c,1));
 });
 s.p.simulation=show(time,2000,channels(all),extra);return s.p;
}
function highEsr(){return filters({...this,load:6,start:.68,time:6e-5,coils:[1,2].map(()=>({value:4.7e-5,ratings:{maxCurrent:5}})),capacitors:[{value:1e-4,esr:.13},{value:1e-4,esr:.8}],channels:a=>a.map(x=>[x.c]),extra:{voltsA:'0.2',offsetA:6}});}
function saturatedCoil(){return filters({...this,load:2.4,start:2.18,time:6e-5,coils:[{value:4.7e-5,coreSaturation:5,ratings:{maxCurrent:5}},{value:4.7e-5,coreSaturation:1.5,ic:1.28,ratings:{maxCurrent:5}}],capacitors:[1,2].map(()=>({value:2.2e-4,esr:.01})),channels:a=>a.map(x=>[x.l,'current'])});}
// The mains on two diodes: one stands it.
function lowVoltage(){
 const s=sheet(this.name,this.description),{add,wire,pin,real,ground,label}=s,loads=[];
 const g=add('ac',200,330,90,{value:311,frequency:50});ground(pin(g,1));label(pin(g,0),'RED');
 ['1N4007','1N4001'].forEach((part,i)=>{
  const y=280+i*210,d=real('diode',part,420,y),r=add('resistor',620,y+50,90,{value:4700,ratings:{maxPower:25}});loads.push(r);
  label(pin(d,0),'RED');wire(pin(d,1),pin(r,0));ground(pin(r,1));
 });
 s.p.simulation=show(1,2000,loads.map(r=>[r]));return s.p;
}
export const limitExamples=[
 {id:'limit-bjt',name:'Transistor lento · 100 kHz',description:'La misma orden de 100 kHz para un D44H11 y un TIP31C, que según su hoja tarda hasta 2 µs en cortar y sirve hasta unos 50 kHz. Sigue conduciendo después de la orden, alarga los pulsos y disipa más del doble.',build:slowBipolar},
 {id:'limit-diode',name:'Diodo de red · 100 kHz',description:'Un UF4007 y un 1N4007 rectifican lo mismo. El 1N4007 guarda carga: en cada ciclo conduce casi 1 µs al revés y la salida baja de 7,4 a 5,1 V.',build:slowDiode},
 {id:'limit-mosfet',name:'MOSFET difícil de mover · 100 kHz',description:'El IRFP460 pide 210 nC en la puerta, el triple que el IRF540N. Con la misma resistencia abre y cierra despacio y se calienta casi cuatro veces más.',build:slowMosfet},
 {id:'limit-igbt',name:'IGBT lento · 100 kHz',description:'Un IGBT de 100 kHz y otro de 20 kHz. Al cortar, el lento deja una cola de corriente con la tensión ya alta: pierde V·I·0,22·τ en cada ciclo.',build:slowIgbt},
 {id:'limit-opamp',name:'Operacional lento · 100 kHz',description:'Dos seguidores con 3 V de pico. El LM358 sube a lo sumo 0,3 V por µs: entrega un triángulo de 0,75 V, la cuarta parte de la velocidad dividida por la frecuencia.',build:slowOpamp},
 {id:'limit-opto',name:'Optoacoplador lento · 100 kHz',description:'Una salida lógica copia los pulsos. El PC817 responde hasta unos 10 kHz: no llega a apagarse y la señal se pierde.',build:slowOpto},
 {id:'limit-esr',name:'Electrolítico común · 100 kHz',description:'Dos capacitores de 100 µF en la salida de una fuente conmutada. Con 0,8 Ω de ESR el rizado es de 450 mV; con 0,13 Ω, de 80 mV.',build:highEsr},
 {id:'limit-coil',name:'Bobina que se satura',description:'Dos bobinas de 47 µH con 2,5 A. La que satura en 1,5 A pierde inductancia: su corriente salta a casi 5 A en cada ciclo.',build:saturatedCoil},
 {id:'limit-voltage',name:'Diodo de 50 V en la red',description:'Un 1N4007 y un 1N4001 rectifican 220 V. El 1N4001 soporta 50 V al revés y recibe 311: se daña antes de un segundo.',build:lowVoltage},
].map(e=>({category,available:true,...e}));
