// Integrated circuits with their real supply terminals, and the complementary parts the
// first families left out: P-channel JFET, negative regulator, ferrite bead, filament lamp.
import {answer,complete,floored} from './device-core.mjs';

const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false)=>({label,value,unit,min,max,integer});
const pin=(x,y,name)=>({x,y,name});
const chip=(left,right)=>[...left.map((name,i)=>pin(-60,(i-(left.length-1)/2)*20,name)),...right.map((name,i)=>pin(60,(i-(right.length-1)/2)*20,name))];
const logicFields=()=>({outputResistance:field('Resistencia de salida',50,'Ω'),quiescentCurrent:field('Consumo en reposo',.00001,'A',0)});

// One section of a logic package. `rule` receives the input levels.
export const supplyGates={
 hc02:{label:'74HC02 · 1/4',name:'NOR',part:'74HC02',count:'(1/4)',inputs:2,rule:(a,b)=>!(a||b)},
 hc04:{label:'74HC04 · 1/6',name:'inversor',part:'74HC04',count:'(1/6)',inputs:1,rule:a=>!a},
 hc08:{label:'74HC08 · 1/4',name:'AND',part:'74HC08',count:'(1/4)',inputs:2,rule:(a,b)=>a&&b},
 hc32:{label:'74HC32 · 1/4',name:'OR',part:'74HC32',count:'(1/4)',inputs:2,rule:(a,b)=>a||b},
 cd4050:{label:'4050 · 1/6',name:'buffer',part:'CD4050',count:'(1/6)',inputs:1,rule:a=>a},
 cd4077:{label:'4077 · 1/4',name:'XNOR',part:'CD4077',count:'(1/4)',inputs:2,rule:(a,b)=>a===b},
 hc132:{label:'74HC132 · 1/4',name:'NAND Schmitt',part:'74HC132',count:'(1/4)',inputs:2,schmitt:true,rule:(a,b)=>!(a&&b)},
};
const gateSummary=(g)=>`Una sección ${g.name} del ${g.part}, con VCC/GND explícitos y salida de resistencia finita. ${g.schmitt?'Cada entrada tiene histéresis proporcional a VCC, por lo que sirve para osciladores RC. ':''}Sin retardos de propagación.`;
export const supplyDefinitions={
 opampsupply:{summary:'Operacional alimentado por V+ y V−: la salida llega hasta sus rieles menos la excursión indicada y la corriente de carga sale de la alimentación. En nivel físico incluye producto ganancia-ancho de banda y slew rate. Sin offset, corrientes de polarización ni límite de corriente.',fields:{gbw:field('Ganancia por ancho de banda',1e6,'Hz'),slewRate:field('Slew rate',5e5,'V/s'),highHeadroom:field('Margen a V+',1.5,'V',0,50),lowHeadroom:field('Margen a V−',.05,'V',0,50),outputResistance:field('Resistencia de salida',50,'Ω'),quiescentCurrent:field('Consumo en reposo',.0007,'A',0)}},
 ...Object.fromEntries(Object.entries(supplyGates).map(([type,g])=>[type,{summary:gateSummary(g),fields:{...logicFields(),...(g.schmitt?{highThreshold:field('Umbral superior / VCC',.6,'',.01,.99),lowThreshold:field('Umbral inferior / VCC',.4,'',.01,.99)}:{})}}])),
 cd4066:{summary:'Una de las cuatro llaves analógicas del CD4066: une A y B con una resistencia finita mientras CTRL está alto. VDD/VSS explícitos; señala entradas fuera de los rieles. Sin inyección de carga.',fields:{onResistance:field('Resistencia de canal',125,'Ω'),activeLow:field('Cierra con CTRL en bajo',0,'',0,1,true),quiescentCurrent:field('Consumo en reposo',.00000004,'A',0)}},
 pjfet:{summary:'JFET de canal P con ecuación de Shockley, corte, región óhmica y saturación. Valor principal: tensión de corte positiva entre puerta y fuente.',fields:{idss:field('IDSS a VGS = 0',.005,'A')}},
 regulatorneg:{summary:'Regulador lineal negativo (79xx, LM337): mantiene OUT por debajo de GND la tensión indicada, con caída mínima y consumo en reposo. Para un LM337 usá 1,25 V y conectá GND como ADJ. Sin protecciones internas.',fields:{dropout:field('Caída mínima',2,'V',0),outputResistance:field('Resistencia de salida',.05,'Ω'),quiescentCurrent:field('Corriente en reposo',.003,'A',0)}},
 ferrite:{summary:'Ferrite: resistencia de continua en serie con una inductancia y una pérdida en paralelo. Valor: impedancia resistiva en alta frecuencia. Sin saturación por corriente.',fields:{dcResistance:field('Resistencia de continua',.1,'Ω'),cornerFrequency:field('Frecuencia donde domina la pérdida',3e7,'Hz')}},
 bulb:{summary:'Lámpara incandescente: el filamento frío tiene unas 15 veces menos resistencia que caliente, por lo que hay pico de encendido. La temperatura surge de la potencia y la radiación. Valor: tensión nominal.',fields:{nominalPower:field('Potencia nominal',5,'W'),filamentTime:field('Constante térmica del filamento',.05,'s')}},
};
export const supplyPins={
 opampsupply:[pin(-60,-20,'IN+'),pin(-60,20,'IN−'),pin(0,-60,'V+'),pin(0,60,'V−'),pin(60,0,'OUT')],
 ...Object.fromEntries(Object.entries(supplyGates).map(([type,g])=>[type,chip([...['A','B'].slice(0,g.inputs),'VCC','GND'],['Y'])])),
 cd4066:chip(['A','CTRL','VDD','VSS'],['B']),
 pjfet:[pin(0,-50,'D'),pin(-50,0,'G'),pin(0,50,'S')],
 regulatorneg:[pin(-50,0,'IN'),pin(50,0,'OUT'),pin(0,50,'GND')],
 ferrite:[pin(-50,0,'1'),pin(50,0,'2')],bulb:[pin(-50,0,'1'),pin(50,0,'2')],
};
const spec=(type,name,category,value,unit,prefix='U')=>({type,name,category,value,unit,prefix,symbol:type,model:'dynamic'});
export const supplyCatalog=[
 spec('opampsupply','Operacional con alimentación','Analógicos',1e5,'ganancia'),
 ...Object.entries(supplyGates).map(([type,g])=>({...spec(type,`${g.part} · ${g.name} ${g.count}`,'Digitales',5,'V nominal'),symbol:'box'})),
 {...spec('cd4066','CD4066 · llave analógica (1/4)','Analógicos',5,'V nominal'),symbol:'box'},
 spec('pjfet','Transistor JFET canal P','Semiconductores',2,'V corte','Q'),
 spec('regulatorneg','Regulador negativo 79xx','Analógicos',5,'V bajo GND'),
 spec('ferrite','Ferrite','Pasivos',600,'Ω a 100 MHz','FB'),
 spec('bulb','Lámpara incandescente','Control',12,'V nominal','H'),
];
export const supplyChipTypes=[...Object.keys(supplyGates),'cd4066'];
export const supplyLabels={...Object.fromEntries(Object.entries(supplyGates).map(([type,g])=>[type,g.label])),cd4066:'4066 · 1/4'};
export const supplySampled=['hc132'];
const known=new Map();
const defaults=type=>{let values=known.get(type);if(!values)known.set(type,values=Object.fromEntries(Object.entries(supplyDefinitions[type].fields).map(([key,f])=>[key,f.value])));return values;};

// An output stage that takes its current from the positive rail and returns it to ground.
export function poweredOutput(d,pin,ground,supply,on){
 if(!d.over(supply,ground,0)){d.input(pin,ground);return;}
 const g=1/d.c.outputResistance;d.branch(pin,ground,g);if(on){d.coupled(pin,ground,supply,ground,-g);if(d.underRail(pin,ground,supply,1)){d.branch(supply,ground,g);d.coupled(supply,ground,pin,ground,-g);}}
}
// The span an operational amplifier's output can cover, above and below mid supply.
function swing(c,supply){const half=supply/2,high=half-c.highHeadroom,low=-half+c.lowHeadroom;return high>low?{high,low}:{high:0,low:0};}
// Newton guard: an amplifier that would jump from one rail to the other is stopped at the
// input where its output is linear, from where the feedback decides.
export function opampDamping(c,before,after){
 const reach=d=>c.value*Math.abs(d)>50;
 return before*after<0&&reach(before)&&reach(after)?before/(before-after):1;
}
const AMBIENT=.107,RESISTANCE_EXPONENT=1.2,FILAMENT_KELVIN=2800;

export function buildSupply(component,context){
 if(!Object.hasOwn(supplyDefinitions,component.type))return null;
 const c=complete(component,defaults),d=answer(c,floored(context)),{prior,dc}=d,gate=supplyGates[c.type];let steady=0;
 if(gate){
  const s=gate.inputs,g=s+1,y=s+2,powered=d.over(s,g,0),list=[...Array(gate.inputs).keys()];steady=2;
  let levels;
  if(gate.schmitt){
   // As in the 74HC14, hysteresis is evaluated on the solution frozen before switching.
   const held=d.holdSequential,frozen=held?null:d.sampleV,v=frozen||d.v,at=i=>(v[i]||0)-(v[g]||0),top=Math.max(...v.map(Math.abs));
   levels=list.map(i=>{const old=prior.levels?.[i]??false;return held?old:d.decide(()=>{const rail=Math.max(0,d.diff(s,g)),tolerance=8*Number.EPSILON*Math.max(rail,top);return powered&&(at(i)>=rail*c.highThreshold-tolerance||old&&at(i)>rail*c.lowThreshold+tolerance);});});
   if(!held){d.next.levels=levels;if(!frozen)steady=0;}
  }else levels=list.map(i=>d.overRail(i,g,s,.5));
  const on=powered&&gate.rule(...levels);
  for(const i of [...list,s])d.input(i,g);
  d.consume(s,g,c.quiescentCurrent,powered);
  poweredOutput(d,y,g,s,on);
  d.voltage={p:y,n:g};d.currentPin=s;d.meta={powered,active:on,inputs:levels,implicitSupply:false};
  return d.describe(steady);
 }
 switch(c.type){
 case 'opampsupply':{
  const [plus,minus,vp,vn,out]=[0,1,2,3,4],g=1/c.outputResistance;
  // What it takes from a weak supply that is dying holds it down: letting go at once would lift it again, and no voltage
  // would be a solution. So its consumption fades under half a volt, and an output that was on lets go with the next
  // step and waits for one volt.
  const lit=!dc&&d.was(vp,vn,prior.starved?1:.5),starved=!dc&&!lit&&(prior.starved===true||prior.output!==undefined),powered=lit||!starved&&d.over(vp,vn,.5);
  d.input(plus,vn,1e12);d.input(minus,vn,1e12);d.input(vp,vn);
  d.voltage={p:out,n:-1};d.currentPin=out;
  if(c.quiescentCurrent>0&&d.over(vp,vn,0)&&d.under(vp,vn,.5))d.resistor(vp,vn,.5/c.quiescentCurrent);else d.consume(vp,vn,c.quiescentCurrent);
  if(!powered){d.input(out,vn);d.next=starved?{starved}:{};d.meta={powered,saturated:false};steady=2;break;}
  // Output before the limits, measured from mid supply: gain·vd + offset.
  let full=c.value,rest=0,old=0,limit=Infinity;
  if(d.physical&&!dc){const {dt}=d,pole=dt*2*Math.PI*c.gbw/c.value,hold=1/(1+pole);old=prior.output||0;limit=c.slewRate*dt;full=c.value*pole*hold;rest=hold*old;}
  // Whether it changes as fast as it can, which limit it is at and, as the current delivered to the load comes
  // from V+ and that taken from it leaves through V−, which rail it works with. The rest follows from that.
  let turn=0,side=0,value=0,target=0,up=false,flat=false;
  d.decide(()=>{
   const {high,low}=swing(c,d.diff(vp,vn)),wished=full*d.diff(plus,minus)+rest,change=wished-old;turn=Math.abs(change)>limit?Math.sign(change):0;
   const wanted=turn?old+turn*limit:wished;side=wanted>high?1:wanted<low?-1:0;value=Math.max(low,Math.min(high,wanted));target=(d.at(vp)+d.at(vn))/2+value;up=d.at(out)<target;flat=high===0&&low===0;
   return (turn+1)*27+(side+1)*9+(up?3:0)+(flat?1:0);
  });
  const rail=up?vp:vn,gain=turn?0:full,offset=turn?old+turn*limit:rest;steady=1;
  d.coupled(out,rail,out,-1,g);
  if(side){const from=side>0?vp:vn,margin=side>0?-c.highHeadroom:c.lowHeadroom;if(flat){d.coupled(out,rail,vp,-1,-g/2);d.coupled(out,rail,vn,-1,-g/2);}else{d.coupled(out,rail,from,-1,-g);d.current(out,rail,-g*margin);}}
  else{d.coupled(out,rail,vp,-1,-g/2);d.coupled(out,rail,vn,-1,-g/2);if(gain)d.coupled(out,rail,plus,minus,-g*gain);if(offset)d.current(out,rail,-g*offset);}
  if(d.brief){d.partial=true;break;}
  d.next={output:value};
  d.meta={powered,saturated:side!==0,differential:d.diff(plus,minus),dissipatedPower:Math.max(0,d.diff(rail,out)*g*(target-d.at(out)))+d.diff(vp,vn)*c.quiescentCurrent};break;
 }
 case 'cd4066':{
  const [a,control,s,g,b]=[0,1,2,3,4],powered=d.over(s,g,0),on=powered&&d.overSpan(control,g,s,.5)!==!!c.activeLow;steady=2;
  d.input(control,g);d.input(s,g);d.input(a,g,1e10);d.input(b,g,1e10);d.consume(s,g,c.quiescentCurrent,powered);
  d.resistor(a,b,on?c.onResistance:1e10);
  d.voltage={p:a,n:b};d.currentPin=a;d.show=()=>({powered,active:on,overrange:powered&&[a,b].some(i=>d.at(i)<d.at(g)-1e-6||d.at(i)>d.at(s)+1e-6),implicitSupply:false});break;
 }
 case 'pjfet':{
  // The N-channel equations with every voltage and current reversed.
  const forward=d.diff(2,0)>=0,p=forward?0:2,n=forward?2:0,vds=-d.diff(p,n),vgs=-d.diff(1,n),a=Math.max(0,vgs+c.value),beta=2*c.idss/(c.value*c.value),linear=vds<a;
  const current=(a>0?linear?beta*(a*vds-vds*vds/2):beta*a*a/2:0)+1e-10*vds,gd=(a>0&&linear?beta*(a-vds):0)+1e-10,gm=a>0?beta*(linear?vds:a):0;
  d.branch(p,n,gd);d.coupled(p,n,1,n,gm);d.current(p,n,-(current-gd*vds-gm*vgs));d.diode(2,1,.7,100);
  d.voltage={p:0,n:2};d.meta={region:a===0?'cutoff':linear?'ohmic':'saturation',drainCurrent:forward?-current:current};break;
 }
 case 'regulatorneg':{
  const [input,out,ground]=[0,1,2],supply=d.diff(ground,input),target=Math.min(c.value,Math.max(0,supply-c.dropout)),g=1/c.outputResistance,regulated=supply>=c.value+c.dropout;
  if(target<=0)d.input(out,ground);
  else if(regulated){const back=d.diff(out,ground)>-target?input:ground;d.coupled(out,back,out,ground,g);d.current(out,back,g*target);}
  else d.branch(out,input,d.diff(out,input)>c.dropout?g:1e-9,d.diff(out,input)>c.dropout?c.dropout:0);
  d.input(input,ground);d.consume(ground,input,c.quiescentCurrent);
  d.voltage={p:out,n:ground};d.currentPin=out;d.meta={regulated,outputVoltage:d.diff(out,ground),inputVoltage:-supply,referenceVoltage:-c.value};break;
 }
 case 'ferrite':{
  const {dt}=d,inductance=c.value/(2*Math.PI*c.cornerFrequency),stored=dc?0:prior.current||0,parallel=1/c.value+dt/inductance,g=dc?1/c.dcResistance:1/(c.dcResistance+1/parallel),current=d.branch(0,1,g,dc?0:-stored/parallel);
  d.next={current:dc?current:stored+dt/inductance*(d.diff(0,1)-c.dcResistance*current)};d.meta={inductance};steady=1;break;
 }
 default:{ // bulb
  const hot=c.value*c.value/c.nominalPower,resistance=t=>hot*t**RESISTANCE_EXPONENT,v=d.diff(0,1);
  // Temperature is relative to the filament's own when working at nominal voltage.
  const settle=(voltage,start,step)=>{let low=AMBIENT,high=3;for(let i=0;i<60;i++){const t=(low+high)/2,power=voltage*voltage/(resistance(step?start:t)*c.nominalPower),balance=step?t-start-step*(power-t**4+AMBIENT**4):t**4-AMBIENT**4-power;if(balance>0)high=t;else low=t;}return (low+high)/2;};
  if(dc){
   const at=voltage=>voltage/resistance(settle(voltage,0,0)),h=1e-4*Math.max(1,Math.abs(v)),current=at(v),slope=(at(v+h)-at(v-h))/(2*h),temperature=settle(v,0,0);
   d.branch(0,1,slope,v-current/slope);d.next={temperature};d.meta={filamentTemperature:temperature*FILAMENT_KELVIN,brightness:Math.min(1,temperature**8)};
  }else{
   const old=prior.temperature??AMBIENT;d.resistor(0,1,resistance(old));steady=1;if(d.brief){d.partial=true;break;}
   const temperature=settle(v,old,d.dt/c.filamentTime);d.next={temperature};d.meta={filamentTemperature:temperature*FILAMENT_KELVIN,brightness:Math.min(1,temperature**8)};
  }
 }
 }
 return d.describe(steady);
}
