import {ledExample,ledExamples} from './led-examples.mjs';
import {knownExamples} from './known-examples.mjs';
import {labExamples,controlExamples} from './lab-examples.mjs';
import {firmwareExamples} from './firmware-examples.mjs';
const sampleExamples=()=>[...knownExamples,...controlExamples];
import {microExample,microExamples} from './micro-examples.mjs';
import {extendedExample} from './extended-examples.mjs';
import {makeComponent,pins,catalog,byType,gateTypes} from './catalog.mjs';
export const examples=[{id:'rc',name:'Filtro RC · paso bajo',description:'Una señal senoidal de 100 Hz. Compará la entrada y la salida del filtro.'},{id:'divider',name:'Divisor de tensión',description:'Dos resistencias iguales convierten 10 V en una salida de 5 V.'},{id:'led',name:'LED con resistencia',description:'Una fuente de 5 V y una resistencia de 330 Ω limitan la corriente del LED.'},{id:'charge',name:'Carga de un capacitor',description:'Observá cómo un capacitor alcanza la tensión de la fuente. Constante de tiempo: 1 ms.'},{id:'rectifier',name:'Rectificador de media onda',description:'Un diodo permite el paso de los semiciclos positivos.'},{id:'logic',name:'Compuerta AND',description:'Dos entradas digitales alimentan una compuerta AND. Cambiá las entradas entre 0 y 5 V.'},{id:'rl',name:'Circuito RL',description:'Respuesta de corriente de un inductor a una fuente de continua.'}];
export function loadExample(id){if(typeof id!=='string'||!examples.some(e=>e.id===id))throw Error('Ejemplo desconocido');const own=labExamples.find(e=>e.id===id)||firmwareExamples.find(e=>e.id===id);if(own)return own.build();if(ledExamples.some(e=>e.id===id))return ledExample(id);if(microExamples.some(e=>e.id===id))return microExample(id);if(id==='lissajous')return xyExample();if(id.startsWith('bridge-'))return bridgeExample(id);if(id.startsWith('component-')||id.startsWith('fault-')||id==='charge-real')return componentExample(id);const meta=examples.find(e=>e.id===id);if(!meta)throw Error('Ejemplo desconocido');const p={version:1,id:crypto.randomUUID(),name:meta.name,description:meta.description,components:[],wires:[]};const add=(t,x,y,r=0,value)=>{const c=makeComponent(t,x,y,p.components);c.rotation=r;if(value!==undefined)c.value=value;p.components.push(c);return c};const w=(...points)=>p.wires.push({id:crypto.randomUUID(),points});const connect=(a,ai,b,bi,...via)=>w(pins(a)[ai],...via,pins(b)[bi]);if(id==='logic'){const a=add('logic',270,220,0,5),b=add('logic',270,380,0,5),g=add('and',530,300),r=add('resistor',710,380,90,1000),ground=add('ground',530,470);connect(a,1,g,0,{x:410,y:220},{x:410,y:280});connect(b,1,g,1,{x:410,y:380},{x:410,y:320});connect(a,0,ground,0,{x:180,y:220},{x:180,y:440});connect(b,0,ground,0,{x:180,y:380},{x:180,y:440});connect(g,2,r,0,{x:710,y:300});connect(r,1,ground,0,{x:710,y:440});p.simulation={duration:.02,speed:'auto',mode:'transient',channelA:a.ref,channelB:g.ref};return p;}const source=add(['rc','rectifier'].includes(id)?'ac':'dc',260,350,90,['rc','rectifier'].includes(id)?5:id==='divider'?10:5);const series=add(id==='rectifier'?'diode':'resistor',450,220,0,id==='rectifier'?.7:id==='led'?330:1000);const load=add(id==='led'?'led':id==='divider'||id==='rectifier'?'resistor':id==='rl'?'inductor':'capacitor',650,350,90,id==='led'?2:id==='divider'||id==='rectifier'?1000:id==='rl'?.1:.000001);const ground=add('ground',450,500);connect(source,0,series,0,{x:260,y:220});connect(series,1,load,0,{x:650,y:220});connect(load,1,ground,0,{x:650,y:470});connect(ground,0,source,1,{x:260,y:470});p.simulation={duration:id==='charge'?.005:id==='rl'?.0005:.02,speed:'auto',mode:'transient',channelA:source.ref,channelB:load.ref,voltsA:id==='rectifier'?'2.5':'auto',voltsB:id==='rectifier'?'2.5':'auto'};return p;}

for(const d of catalog){const known=sampleExamples().find(e=>e.type===d.type),micro=microExamples.find(e=>e.type===d.type),sample=ledExample('component-'+d.type)||(micro?microExample(micro.id):known?known.build():extendedExample(d.type));examples.push({id:'component-'+d.type,name:sample?.name||d.name+' · prueba',category:d.category,type:d.type,available:d.model!=='symbol',description:sample?.description||(d.model==='symbol'?'Referencia de símbolo y terminales. Sin modelo ejecutable; no produce una simulación.':'Circuito de prueba con valores editables. '+(d.type==='led'?'Debe iluminarse con corriente limitada.':['npn','pnp'].includes(d.type)?'Compará corriente de base y colector.':gateTypes.includes(d.type)?'Cambiá cada entrada lógica entre 0 y 5 V.':''))});}
examples.push(...[...labExamples,...firmwareExamples].map(({build,...meta})=>meta));
examples.push({id:'charge-real',name:'Carga RC · 1 segundo',category:'Pasivos',available:true,description:'R = 10 kΩ, C = 100 µF, τ = 1 s. En vivo a 1×: 3,16 V a 1 s y 4,97 V a 5 s.'},{id:'fault-led',name:'LED sobrecargado',category:'Semiconductores',available:true,description:'5 V con 10 Ω. Se ilumina, se sobrecarga y queda abierto. Reiniciar y reparar vuelve a intentarlo.'},{id:'fault-resistor',name:'Resistencia de ¼ W sobrecargada',category:'Pasivos',available:true,description:'10 V sobre 100 Ω disipan 1 W: supera el límite de 0,25 W.'},{id:'fault-fuse',name:'Fusible por sobrecorriente',category:'Pasivos',available:true,description:'Una carga de 10 Ω supera la corriente del fusible de 100 mA.'});

examples.push({id:'bridge-full',name:'Puente rectificador · onda completa',category:'Semiconductores',available:true,description:'Cuatro diodos de silicio. La salida queda a 0 V cerca del cruce por cero mientras |Vin| < 1,4 V.'},{id:'bridge-filtered',name:'Puente rectificador · filtrado capacitivo',category:'Semiconductores',available:true,description:'El capacitor de 10 µF sostiene la tensión entre semiciclos. Compará el rizado con el puente sin filtro.'});
function bridgeExample(id){
 const meta=examples.find(e=>e.id===id),p={version:1,id:crypto.randomUUID(),name:meta.name,description:meta.description,components:[],wires:[]};
 const add=(t,x,y,rotation=0,value)=>{const c=makeComponent(t,x,y,p.components);c.rotation=rotation;if(value!==undefined)c.value=value;p.components.push(c);return c;};
 const wire=(...points)=>p.wires.push({id:crypto.randomUUID(),points});
 const v=add('ac',220,300,90,5),d1=add('diode',450,200),d2=add('diode',450,420),d3=add('diode',450,280,180),d4=add('diode',450,500,180),load=add('resistor',850,320,90,1000),ground=add('ground',730,610);
 wire(pins(v)[0],{x:220,y:200},{x:320,y:200},pins(d1)[0]);wire(pins(d3)[1],{x:320,y:280},{x:320,y:200});
 wire(pins(v)[1],{x:220,y:500},{x:280,y:500},pins(d4)[1]);wire(pins(d2)[0],{x:280,y:420},{x:280,y:500});
 wire(pins(d1)[1],{x:660,y:200},{x:850,y:200},pins(load)[0]);wire(pins(d2)[1],{x:660,y:420},{x:660,y:200});
 wire(pins(d3)[0],{x:730,y:280},{x:730,y:580});wire(pins(d4)[0],{x:730,y:500});wire(pins(load)[1],{x:850,y:580},{x:730,y:580},pins(ground)[0]);
 if(id==='bridge-filtered'){const cap=add('capacitor',1000,320,90,.00001);wire(pins(cap)[0],{x:1000,y:200},{x:850,y:200});wire(pins(cap)[1],{x:1000,y:580},{x:850,y:580});}
 p.simulation={mode:'transient',duration:.02,speed:'auto',channelA:v.ref,channelB:load.ref};return p;
}
function componentExample(id){
 if(id==='charge-real'){const p=loadExample('charge');p.name='Carga RC · 1 segundo';p.description=examples.find(e=>e.id===id).description;p.components[1].value=10000;p.components[2].value=.0001;p.simulation={...p.simulation,duration:5,speed:'1'};return p;}
 if(id.startsWith('fault-')){const type=id.slice(6),p=loadExample(type==='led'?'led':'divider');p.name=examples.find(e=>e.id===id).name;p.description=examples.find(e=>e.id===id).description;if(type==='led')p.components[1].value=10;else if(type==='resistor'){p.components[0].value=10;p.components[1].value=.01;p.components[2].value=100;}else {p.components[0].value=5;Object.assign(p.components[1],makeComponent('fuse',450,220,p.components));p.components[1].ratings={maxCurrent:.1};p.components[2].value=10;}p.simulation.duration=1;p.simulation.speed='1';return p;}
 const led=ledExample(id);if(led)return led;const type=id.slice(10),known=sampleExamples().find(e=>e.type===type),micro=microExamples.find(e=>e.type===type),extended=micro?microExample(micro.id):known?known.build():extendedExample(type);if(extended)return extended;const d=byType[type];if(!d)throw Error('Componente desconocido');
 const p={version:1,id:crypto.randomUUID(),name:d.name+' · prueba',description:examples.find(e=>e.id===id).description,components:[],wires:[]};
 const add=(t,x,y,rotation=0,value)=>{const c=makeComponent(t,x,y,p.components);c.rotation=rotation;if(value!==undefined)c.value=value;p.components.push(c);return c;};
 const connect=(a,ai,b,bi,...via)=>{const ps=[pins(a)[ai],...via,pins(b)[bi]],points=[];for(const q of ps){const prev=points.at(-1);if(prev&&prev.x!==q.x&&prev.y!==q.y)points.push({x:q.x,y:prev.y});if(!prev||prev.x!==q.x||prev.y!==q.y)points.push(q);}if(points.length>1)p.wires.push({id:crypto.randomUUID(),points});};
 const preset=(a,b,duration=.02)=>{p.simulation={duration,speed:'auto',mode:'transient',channelA:a.ref,channelB:b.ref};return p;};
 if(d.model==='symbol'){add(type,450,350);add('ground',450,650);return p;}
 if(gateTypes.includes(type)){
  const single=['not','buffer'].includes(type),a=add('logic',270,single?300:220),b=single?null:add('logic',270,380),g=add(type,530,300),r=add('resistor',710,380,90),ground=add('ground',530,500);
  connect(a,1,g,0,{x:410,y:a.y},{x:410,y:single?300:280});connect(a,0,ground,0,{x:180,y:a.y},{x:180,y:470});if(b){connect(b,1,g,1,{x:410,y:380},{x:410,y:320});connect(b,0,ground,0,{x:180,y:380},{x:180,y:470});}connect(g,single?1:2,r,0,{x:710,y:300});connect(r,1,ground,0,{x:710,y:470});return preset(a,g);
 }
 if(['npn','pnp','nmos','pmos'].includes(type)){
  const negative=['pnp','pmos'].includes(type),s=negative?-1:1,power=add('dc',200,350,90,9*s),drive=add('dc',340,420,90,5*s),q=add(type,650,390),rc=add('resistor',650,180,90,1000),rb=add('resistor',490,390,0,100000),ground=add('ground',650,610);
  connect(power,0,rc,0,{x:200,y:130});connect(rc,1,q,0);connect(drive,0,rb,0,{x:340,y:390});connect(rb,1,q,1);connect(q,2,ground,0);connect(power,1,ground,0,{x:200,y:580});connect(drive,1,ground,0,{x:340,y:580});return preset(drive,q);
 }
 if(['opamp','comparator'].includes(type)){
  const input=add('dc',250,350,90,type==='opamp'?1:3),u=add(type,510,280),load=add('resistor',730,380,90,10000),ground=add('ground',510,530);
  connect(input,0,u,0,{x:250,y:260});connect(input,1,ground,0,{x:250,y:500});connect(u,2,load,0,{x:730,y:280});connect(load,1,ground,0,{x:730,y:500});
  if(type==='opamp')connect(u,1,u,2,{x:410,y:300},{x:410,y:450},{x:620,y:450},{x:620,y:280});else {const low=add('dc',350,390,90,2);connect(low,0,u,1,{x:350,y:300});connect(low,1,ground,0,{x:350,y:500});}
  return preset(input,u);
 }
 if(type==='pot'){
  const v=add('dc',260,350,90,5),rv=add('pot',500,220),r=add('resistor',700,370,90,100000),ground=add('ground',500,530);
  connect(v,0,rv,0,{x:260,y:220});connect(rv,1,ground,0,{x:800,y:220},{x:800,y:500});connect(rv,2,r,0,{x:500,y:320});connect(r,1,ground,0,{x:700,y:500});connect(v,1,ground,0,{x:260,y:500});return preset(v,r);
 }
 if(['voltmeter','probe','ground'].includes(type)){const q=loadExample('divider');q.name=p.name;q.description=p.description;if(type==='ground')return q;const instrument=makeComponent(type,800,type==='probe'?250:350,q.components);instrument.rotation=type==='probe'?0:90;q.components.push(instrument);const load=q.components[2];q.wires.push({id:crypto.randomUUID(),points:[pins(load)[0],{x:650,y:type==='probe'?220:300},pins(instrument)[0]]});if(type==='voltmeter')q.wires.push({id:crypto.randomUUID(),points:[pins(load)[1],pins(instrument)[1]]});q.simulation.channelB=instrument.ref;return q;}
 const sources=['dc','battery','ac','pulse','clock','logic','current'];
 if(sources.includes(type)){const src=add(type,260,350,type==='logic'?270:90),r=add('resistor',650,350,90,1000),ground=add('ground',450,530);connect(src,type==='logic'?1:0,r,0,{x:260,y:220},{x:650,y:220});connect(src,type==='logic'?0:1,r,1,{x:260,y:500},{x:650,y:500});connect(r,1,ground,0,{x:650,y:500});return preset(src,r);}
 const seriesType=['diode','schottky','switch','button','ammeter','fuse'].includes(type)?type:'resistor';
 const loadType=seriesType===type?'resistor':type;
 const src=add(['diode','schottky'].includes(type)?'ac':'dc',260,350,90,type==='zener'?12:5),a=add(seriesType,450,220,0,type==='led'?330:seriesType==='resistor'?1000:undefined),b=add(loadType,650,350,type==='zener'?270:90),ground=add('ground',450,530);
 connect(src,0,a,0,{x:260,y:220});connect(a,1,b,type==='zener'?1:0,{x:650,y:220});connect(b,type==='zener'?0:1,ground,0,{x:650,y:500});connect(ground,0,src,1,{x:260,y:500});
 const tau=['capacitor','electrolytic'].includes(type)?a.value*b.value:type==='inductor'?b.value/a.value:null;
 return preset(src,b,tau?Math.min(10,tau*5):.02);
}

examples.push({id:'lissajous',name:'Lissajous · dos fuentes a 90°',category:'Instrumentos',available:true,description:'Senoidales de 100 Hz y 5 V pico. En XY dibujan un círculo; cambiá la fase en Propiedades → Avanzadas.'});
function xyExample(){const p={version:1,id:crypto.randomUUID(),name:'Lissajous · dos fuentes a 90°',description:'Compará fases y frecuencias en la vista XY.',components:[],wires:[]};const add=(type,x,y,rotation=0)=>{const c=makeComponent(type,x,y,p.components);c.rotation=rotation;p.components.push(c);return c;};const a=add('ac',260,310,90),b=add('ac',650,310,90),r1=add('resistor',430,310,90),r2=add('resistor',820,310,90),g=add('ground',530,480);b.phase=90;const wire=(...points)=>p.wires.push({id:crypto.randomUUID(),points});for(const [v,r]of [[a,r1],[b,r2]]){wire(pins(v)[0],{x:v.x,y:220},{x:r.x,y:220},pins(r)[0]);wire(pins(v)[1],{x:v.x,y:450},{x:530,y:450},pins(g)[0]);wire(pins(r)[1],{x:r.x,y:450},{x:530,y:450});}p.simulation={duration:.04,speed:'auto',mode:'transient',channelA:a.ref,channelB:b.ref};return p;}

examples.push(...microExamples.filter(e=>!e.primary));

examples.push(...ledExamples.filter(e=>!e.primary));

examples.push({id:'component-contactor-starter',name:'Contactor · marcha/parada y automantenimiento',category:'Electromecánica',available:true,description:'Motor trifásico de 400 V con mando DC de 24 V. Soltá MARCHA (valor 0): el auxiliar 13–14 mantiene la bobina; abrí PARADA (valor 0) para detener y liberar.'});
