// Parts that cross an isolation barrier or turn current into movement or a trigger: digital
// isolators, logic optocouplers, stepper motors and unijunction transistors.
import {answer,complete,floored} from './device-core.mjs';

const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false,options=null)=>({label,value,unit,min,max,integer,...(options?{options}:{})});
const pin=(x,y,name)=>({x,y,name});
const chip=(left,right)=>[...left.map((name,i)=>pin(-60,(i-(left.length-1)/2)*20,name)),...right.map((name,i)=>pin(60,(i-(right.length-1)/2)*20,name))];
const winding={windingResistance:field('Resistencia de cada bobina',4,'Ω'),inductance:field('Inductancia de cada bobina',.005,'H'),holdingTorque:field('Par de retención',.4,'N·m'),inertia:field('Inercia del rotor y la carga',5e-6,'kg·m²'),damping:field('Rozamiento viscoso',.001,'N·m·s',0),loadTorque:field('Par de carga',0,'N·m',0),ratedCurrent:field('Corriente nominal por bobina',1,'A')};
export const coupledDefinitions={
 digiso:{summary:'Aislador digital de dos canales, uno en cada sentido (ADuM1201, ISO7721). Cada lado tiene su alimentación y su masa, sin conexión entre ellos. Una habilitación sin conectar queda activa.',fields:{outputResistance:field('Resistencia de salida',50,'Ω'),defaultLevel:field('Salida sin alimentación en la entrada',1,'',0,1,true,['Baja','Alta']),quiescentCurrent:field('Consumo de cada lado',.001,'A',0)}},
 logicopto:{summary:'Optoacoplador con salida lógica (6N137, H11L1, HCPL-3120). La salida cambia cuando la corriente del LED supera la del valor. La de colector abierto necesita una resistencia a la alimentación.',fields:{forwardVoltage:field('Caída del LED',1.4,'V'),outputKind:field('Salida',0,'',0,2,true,['Colector abierto, inversora','Activa, sin inversión','Activa, inversora']),hysteresis:field('Corriente de apagado / encendido',.75,'',.05,1),outputResistance:field('Resistencia de salida',30,'Ω'),quiescentCurrent:field('Consumo en reposo',.005,'A',0)}},
 optoac:{summary:'Optoacoplador con dos LED en antiparalelo (H11AA1): la salida conduce con las dos polaridades de la entrada, por ejemplo para detectar el cruce por cero de la red. Valor: relación de transferencia.',fields:{forwardVoltage:field('Caída de los LED',1.2,'V'),saturationResistance:field('Resistencia en saturación',50,'Ω')}},
 stepper:{summary:'Motor paso a paso bipolar: dos bobinas con resistencia, inductancia y fuerza contraelectromotriz, y un rotor con inercia. Valor: pasos por vuelta. Pierde pasos si se lo acelera de más o la carga supera su par.',fields:winding},
 stepper6:{summary:'Motor paso a paso unipolar, con el centro de cada bobina accesible (28BYJ-48 y similares). Se maneja llevando a masa un extremo por vez con los centros a la alimentación. Valor: pasos por vuelta del eje.',fields:{...winding,windingResistance:field('Resistencia de cada media bobina',50,'Ω'),inductance:field('Inductancia de cada media bobina',.02,'H'),holdingTorque:field('Par de retención',.03,'N·m'),inertia:field('Inercia del rotor y la carga',2e-7,'kg·m²'),damping:field('Rozamiento viscoso',5e-5,'N·m·s',0),ratedCurrent:field('Corriente nominal por bobina',.1,'A')}},
 ujt:{summary:'Transistor unijuntura (2N2646): el emisor dispara cuando supera η·VBB más la caída de un diodo, y conduce hasta que su corriente baja del valle. Valor: η.',fields:{interbaseResistance:field('Resistencia entre bases',7000,'Ω'),valleyCurrent:field('Corriente de valle',.004,'A'),onVoltage:field('Tensión en conducción',1.5,'V'),onResistance:field('Resistencia en conducción',20,'Ω')}},
 put:{summary:'Transistor unijuntura programable (2N6027): dispara cuando el ánodo supera a la puerta en la tensión del valor, y conduce hasta que la corriente baja del valle.',fields:{valleyCurrent:field('Corriente de valle',7e-5,'A'),onVoltage:field('Tensión en conducción',.8,'V'),onResistance:field('Resistencia en conducción',3,'Ω')}},
};
export const coupledPins={
 digiso:chip(['VDD1','GND1','EN1','A1','B2'],['VDD2','GND2','EN2','B1','A2']),
 logicopto:chip(['A','K'],['VCC','EN','VO','GND']),
 optoac:chip(['1','2'],['C','E']),
 stepper:chip(['A+','A−'],['B+','B−']),stepper6:chip(['A1','AC','A2'],['B1','BC','B2']),
 ujt:chip(['E'],['B2','B1']),put:[pin(-60,-10,'A'),pin(60,0,'G'),pin(-60,10,'K')],
};
// Both sides of the isolator list supply, ground and enable first; the channels follow.
coupledPins.digiso=[0,1,2,5,6,7,3,8,9,4].map(i=>coupledPins.digiso[i]);
const spec=(type,name,category,value,unit,prefix,extra={})=>({type,name,category,value,unit,prefix,symbol:'box',model:'dynamic',...extra});
export const coupledCatalog=[
 spec('digiso','Aislador digital','Digitales',5,'V nominal','U'),spec('logicopto','Optoacoplador lógico','Digitales',.005,'A disparo','U'),
 spec('optoac','Optoacoplador de entrada alterna','Otros',50,'% CTR','U'),
 spec('stepper','Motor paso a paso bipolar','Electromecánica',200,'pasos por vuelta','M'),spec('stepper6','Motor paso a paso unipolar','Electromecánica',2048,'pasos por vuelta','M'),
 spec('ujt','Transistor unijuntura','Semiconductores',.65,'η','Q'),spec('put','Unijuntura programable (PUT)','Semiconductores',.6,'V disparo','Q'),
];
export const coupledChipTypes=Object.keys(coupledPins);
export const coupledLabels={digiso:'AISLADOR',logicopto:'OPTO',optoac:'OPTO AC',stepper:'PASO A PASO',stepper6:'UNIPOLAR',ujt:'UJT',put:'PUT'};
const known=new Map();
const defaults=type=>{let values=known.get(type);if(!values)known.set(type,values=Object.fromEntries(Object.entries(coupledDefinitions[type].fields).map(([key,f])=>[key,f.value])));return values;};
const pushPull=(d,out,ground,supply,high,resistance)=>{const g=1/resistance;if(high){d.branch(out,supply,g);}else d.branch(out,ground,g);};

export function buildCoupled(component,context){
 if(!Object.hasOwn(coupledDefinitions,component.type))return null;
 const c=complete(component,defaults),d=answer(c,floored(context)),{prior,dc}=d,dt=c.type==='digiso'?0:d.dt;
 switch(c.type){
 case 'digiso':{
  const sides=[[0,1,2],[3,4,5]],live=sides.map(([s,g])=>d.over(s,g,1.5)),channels=(c.elements||[['i',6,7,0],['i',8,9,1]]).filter(e=>e[0]==='i');
  sides.forEach(([s,g,e],k)=>{d.input(s,g);d.resistor(e,s,1e6);d.input(g,-1,1e12);d.consume(s,g,c.quiescentCurrent,live[k]);});
  const levels=channels.map(([,from,to,way])=>{
   const [s,g]=sides[way?1:0],[os,og,oe]=sides[way?0:1],high=live[way?1:0]?d.overSpan(from,g,s,.5):!!c.defaultLevel;
   d.input(from,g);
   if(!live[way?0:1]||d.underSpan(oe,og,os,.5)){d.input(to,og);return null;}
   pushPull(d,to,og,os,high,c.outputResistance);return high;
  });
  const [,,to,way]=channels[0];d.voltage={p:to,n:sides[way?0:1][1]};d.currentPin=to;d.meta={powered:live.every(Boolean),outputs:levels};return d.describe(2);
 }
 case 'logicopto':{
  const [anode,cathode,vcc,en,out,ground]=[0,1,2,3,4,5],i=d.diode(anode,cathode,c.forwardVoltage,15),drive=dc?i:prior.input??i,lit=drive>=c.value*(prior.lit?c.hysteresis:1),powered=d.over(vcc,ground,2);
  d.input(vcc,ground);d.resistor(en,vcc,2e5);d.input(ground,-1,1e12);
  const on=lit&&powered&&d.diff(en,ground)>.8;
  if(!powered)d.input(out,ground);
  else{d.consume(vcc,ground,c.quiescentCurrent);if(c.outputKind===0){if(on)d.resistor(out,ground,c.outputResistance);else d.input(out,ground,1e9);}else pushPull(d,out,ground,vcc,c.outputKind===1?on:!on,c.outputResistance);}
  d.next={input:i,lit,soon:i>=c.value*(lit?c.hysteresis:1)!==lit};d.voltage={p:out,n:ground};d.currentPin=out;d.meta={powered,active:on,inputCurrent:i};break;
 }
 case 'optoac':{
  const i=d.diode(0,1,c.forwardVoltage,20)-d.diode(1,0,c.forwardVoltage,20),one=d.junction(0,1,c.forwardVoltage,20),other=d.junction(1,0,c.forwardVoltage,20),ratio=c.value/100,drive=Math.max(0,one.current+other.current-1e-7)*ratio,v=d.diff(2,3),limit=drive*c.saturationResistance;
  if(drive>0&&v<limit)d.resistor(2,3,c.saturationResistance);else if(drive>0){const gain=ratio*(one.conductance-other.conductance);d.branch(2,3,1e-9);d.coupled(2,3,0,1,gain);d.current(2,3,drive-gain*one.value);}else d.input(2,3);
  d.next={};d.voltage={p:2,n:3};d.currentPin=2;d.meta={active:drive>1e-6,inputCurrent:i};break;
 }
 case 'stepper':case 'stepper6':{
  const half=c.type==='stepper6',windings=half?[[0,1,0,1],[2,1,0,-1],[3,4,1,1],[5,4,1,-1]]:[[0,1,0,1],[2,3,1,1]],teeth=c.value/4,k=c.holdingTorque/(c.ratedCurrent*(half?1:Math.SQRT2)),old=prior.currents||windings.map(()=>0);
  let angle=prior.angle||0,speed=prior.speed||0;
  const before=[0,1].map(phase=>windings.reduce((s,w,j)=>s+(w[2]===phase?w[3]*old[j]:0),0)),push=a=>k*(before[1]*Math.cos(teeth*a)-before[0]*Math.sin(teeth*a));
  // Mechanics advance with the accepted currents, in steps short against the rotor's swing.
  if(!dc){const n=Math.min(200,Math.max(1,Math.ceil(dt/2e-5))),h=dt/n;for(let j=0;j<n;j++){const torque=push(angle),load=speed!==0?Math.sign(speed)*c.loadTorque:Math.max(-c.loadTorque,Math.min(c.loadTorque,torque)),next=(speed+h*(torque-load)/c.inertia)/(1+h*c.damping/c.inertia);speed=c.loadTorque>0&&speed*next<0?0:next;angle+=h*speed;}}
  const slope=[-k*Math.sin(teeth*angle),k*Math.cos(teeth*angle)],store=dc?0:c.inductance/dt,g=1/(c.windingResistance+store);let loss=0;
  const currents=windings.map(([p,n,phase,sign],j)=>{const i=d.branch(p,n,g,sign*speed*slope[phase]-store*old[j]);loss+=i*i*c.windingResistance;return i;});
  d.input(half?1:0,-1,1e11);d.input(half?4:2,-1,1e11);
  d.next={currents,angle,speed};d.voltage={p:0,n:1};d.currentPin=0;d.steady=1;
  const steps=angle*c.value/(2*Math.PI);d.meta={active:Math.abs(speed)>1e-3,rotationAngle:angle,angle:angle*180/Math.PI,steps,rpm:speed*30/Math.PI,torque:push(angle),phaseCurrents:before,dissipatedPower:loss};break;
 }
 case 'ujt':{
  const [e,b2,b1]=[0,1,2],on=dc?false:prior.on?prior.current>c.valleyCurrent:prior.ready===true,upper=c.interbaseResistance*(1-c.value),lower=c.interbaseResistance*c.value;
  let i;
  if(on){const past=d.over(e,b1,c.onVoltage);d.resistor(b2,b1,upper);i=d.branch(e,b1,past?1/c.onResistance:1e-9,past?c.onVoltage:0);}
  else{d.resistor(b2,b1,upper+lower);i=d.branch(e,b1,1e-9);}
  d.next={on,current:i,restart:on||!!prior.on||(!on&&prior.ready===true),ready:!on&&d.diff(e,b1)>=c.value*d.diff(b2,b1)+.6&&d.diff(b2,b1)>1};d.voltage={p:e,n:b1};d.currentPin=e;d.meta={active:on,emitterCurrent:i};d.steady=1;break;
 }
 default:{ // put
  const [a,g,k]=[0,1,2],on=dc?false:prior.on?prior.current>c.valleyCurrent:prior.ready===true,v=d.diff(a,k),past=on&&d.over(a,k,c.onVoltage),i=on?d.branch(a,k,past?1/c.onResistance:1e-9,past?c.onVoltage:0):d.branch(a,k,1e-9);
  if(on)d.resistor(g,k,20);else d.input(g,k,1e10);
  d.next={on,current:i,restart:on||!!prior.on||(!on&&prior.ready===true),ready:!on&&d.diff(a,g)>=c.value&&v>c.onVoltage};d.voltage={p:a,n:k};d.currentPin=a;d.meta={active:on,anodeCurrent:i};d.steady=1;
 }
 }
 return d.describe(d.steady);
}
