import {answer,complete,floored} from './device-core.mjs';
import {poweredOutput} from './supply-devices.mjs';

const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false)=>({label,value,unit,min,max,integer});
const pin=(x,y,name)=>({x,y,name});
const chip=(left,right)=>[...left.map((name,i)=>pin(-60,(i-(left.length-1)/2)*20,name)),...right.map((name,i)=>pin(60,(i-(right.length-1)/2)*20,name))];
const coilFields={windingResistance:field('Resistencia de bobina',200,'Ω'),inductance:field('Inductancia de bobina',.7,'H'),pickup:field('Atracción / tensión nominal',.7,'',.01,1),dropout:field('Liberación / tensión nominal',.3,'',0,1),contactResistance:field('Resistencia de contacto',.02,'Ω')};
const motorFields={frequency:field('Frecuencia de alimentación',50,'Hz',1,400),poles:field('Polos magnéticos (par)',4,'',2,12,true),statorResistance:field('Resistencia de estator por fase',8,'Ω'),rotorResistance:field('Resistencia de rotor referida',12,'Ω'),inductance:field('Inductancia equivalente por fase',.05,'H'),inertia:field('Inercia',.01,'kg·m²'),friction:field('Fricción viscosa',.001,'N·m·s/rad'),loadTorque:field('Par de carga',.5,'N·m',0)};
const logicFields={outputResistance:field('Resistencia de salida',50,'Ω'),quiescentCurrent:field('Consumo en reposo',.00001,'A',0)};
export const industrialDefinitions={
 motorac:{summary:'Motor AC monofásico: equivalente RL con rotor R/s, arranque auxiliar ideal en sentido positivo e inercia. El par deriva de la potencia media del rotor y la velocidad síncrona 120·f/p. Requiere transitorio y tensión alterna; ajustá f al generador. No incluye devanado auxiliar real, capacitor, saturación ni diseño de un motor comercial.',fields:motorFields},
 motor3ac:{summary:'Motor AC trifásico en estrella sin neutro accesible. Equivalente RL por fase con rotor R/s e inercia; calcula secuencia de fases, par y deslizamiento. Requiere una alimentación equilibrada, senoidal o de un variador, y transitorio; ajustá f al generador o activá Seguir la frecuencia. No representa fallas de fase, saturación ni un motor comercial.',fields:{...motorFields,followFrequency:field('Seguir la frecuencia',0,'',0,1,true,['No: usa la indicada','Sí: la que llega'])}},
 contactor:{summary:'Contactor con bobina DC RL, histéresis, tres polos NO, auxiliar 13–14 NO y 21–22 NC. Todos los contactos están aislados de la bobina; el auxiliar NO permite automantenimiento cableado. Sin rebote, arco ni retardo mecánico. Bobina nominal DC; no conectar como bobina AC.',fields:coilFields},
 solenoid:{summary:'Solenoide DC: bobina RL y fuerza proporcional a I², con masa, resorte de retorno, amortiguación y topes. Indica carrera y fuerza; no incluye inductancia dependiente de posición ni FEM de movimiento, por lo que no sirve para balance energético mecánico ni dimensionamiento real.',fields:{windingResistance:field('Resistencia de bobina',24,'Ω'),inductance:field('Inductancia de bobina',.1,'H'),forceConstant:field('Constante de fuerza',30,'N/A²'),mass:field('Masa móvil',.05,'kg'),spring:field('Resorte de retorno',200,'N/m'),damping:field('Amortiguación',4,'N·s/m'),stroke:field('Carrera máxima',.03,'m'),loadForce:field('Fuerza resistente',0,'N',0)}},
 actuator:{summary:'Actuador lineal DC reversible: R/L, FEM proporcional a velocidad y fuerza proporcional a corriente, inercia, fricción y topes de carrera. Cambiá la polaridad para volver. Se bloquea mecánicamente en el tope y aumenta la corriente; necesita corte externo para evitar sobrecarga. Sin caja reductora detallada.',fields:{windingResistance:field('Resistencia de bobinado',6,'Ω'),inductance:field('Inductancia',.02,'H'),forceConstant:field('Constante FEM / fuerza',40,'V·s/m = N/A'),mass:field('Masa equivalente',2,'kg'),friction:field('Fricción viscosa',200,'N·s/m'),stroke:field('Carrera máxima',.1,'m'),initialPosition:field('Posición inicial / carrera',0,'',0,1),loadForce:field('Fuerza resistente',0,'N',0)}},
 limitswitch:{summary:'Final de carrera SPDT: COM–NC en reposo y COM–NO al pulsar. Cambiá el valor 0/1 en propiedades para representar el accionamiento mecánico. No se acopla automáticamente a otros componentes.',fields:{contactResistance:field('Resistencia de contacto',.05,'Ω')}},
 hc00:{summary:'Una sección de las cuatro NAND del 74HC00, con VCC/GND explícitos y salida de resistencia finita. Tabla lógica NAND; sin retardos de propagación.',fields:logicFields},
 hc86:{summary:'Una sección de las cuatro XOR del 74HC86, con VCC/GND explícitos y salida de resistencia finita. Tabla lógica XOR; sin retardos de propagación.',fields:logicFields},
 cd4051:{summary:'CD4051: ocho canales analógicos bidireccionales, COM, selección A/B/C, INH activo alto y VDD/VSS/VEE explícitos. Canal elegido con resistencia finita; entradas fuera de los rieles se señalan. Sin inyección de carga, diodos de protección ni tiempos de conmutación.',fields:{onResistance:field('Resistencia de canal',125,'Ω'),quiescentCurrent:field('Consumo en reposo',.00000004,'A',0)}},
 hallswitch:{summary:'Sensor Hall digital unipolar: conmuta colector abierto con campo B editable, histéresis y alimentación explícita. Necesita pull-up externo. No reproduce umbrales, encapsulado ni protección de un sensor comercial específico.',fields:{magneticField:field('Campo magnético B',0,'mT',-1000,1000),releaseField:field('Campo de liberación',2,'mT',0,1000),onResistance:field('Resistencia de salida activa',10,'Ω'),quiescentCurrent:field('Consumo en reposo',.003,'A',0)}}
};
export const industrialPins={
 motorac:[pin(-50,0,'L'),pin(50,0,'N')],motor3ac:[pin(-60,-20,'U'),pin(-60,20,'V'),pin(60,0,'W')],
 contactor:[pin(-60,-80,'A1'),pin(60,-80,'A2'),pin(-60,-40,'1L1'),pin(60,-40,'2T1'),pin(-60,-10,'3L2'),pin(60,-10,'4T2'),pin(-60,20,'5L3'),pin(60,20,'6T3'),pin(-60,60,'13 NO'),pin(60,60,'14 NO'),pin(-60,90,'21 NC'),pin(60,90,'22 NC')],
 solenoid:[pin(-50,0,'A1'),pin(50,0,'A2')],actuator:[pin(-50,0,'+'),pin(50,0,'−')],
 limitswitch:[pin(-50,0,'COM'),pin(50,-20,'NC'),pin(50,20,'NO')],
 hc00:chip(['A','B','VCC','GND'],['Y']),hc86:chip(['A','B','VCC','GND'],['Y']),
 cd4051:chip(['X0','X1','X2','X3','X4','X5','X6','X7'],['COM','A','B','C','INH','VDD','VSS','VEE']),
 hallswitch:chip(['V+','GND'],['OUT'])
};
const spec=(type,name,category,value,unit,prefix='U')=>({type,name,category,value,unit,prefix,symbol:'box',model:'dynamic'});
export const industrialCatalog=[
 spec('motorac','Motor AC monofásico · equivalente','Electromecánica',230,'V RMS','M'),spec('motor3ac','Motor AC trifásico · estrella','Electromecánica',400,'V RMS línea','M'),
 spec('contactor','Contactor DC · 3 polos + auxiliares','Electromecánica',24,'V bobina DC','KM'),spec('solenoid','Solenoide DC con retorno','Electromecánica',24,'V nominal','Y'),spec('actuator','Actuador lineal DC reversible','Electromecánica',12,'V nominal','M'),spec('limitswitch','Final de carrera · NC/NO','Electromecánica',0,'accionado (0/1)','SQ'),
 spec('hc00','74HC00 · NAND (1/4)','Digitales',5,'V nominal'),spec('hc86','74HC86 · XOR (1/4)','Digitales',5,'V nominal'),spec('cd4051','CD4051 · multiplexor analógico 8:1','Analógicos',5,'V nominal'),spec('hallswitch','Sensor Hall · colector abierto','Sensores',5,'mT atracción','B')
];
export const industrialChipTypes=['hc00','hc86','cd4051','hallswitch'];
export const industrialLabels={hc00:'74HC00 · 1/4',hc86:'74HC86 · 1/4',cd4051:'CD4051',hallswitch:'HALL'};
const defaults=type=>Object.fromEntries(Object.entries(industrialDefinitions[type].fields).map(([key,f])=>[key,f.value]));
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const coil=(d,resistance,inductance)=>d.branch(0,1,1/(resistance+(d.dc?0:inductance/d.dt)),d.dc?0:-inductance/d.dt*(d.prior.current||d.prior.coilCurrent||0));

function induction(d,threePhase){
 const c=d.c,p=d.prior,dt=d.dt,oldOmega=p.omega||0;
 const phase=d.v.slice(0,threePhase?3:2),alpha=threePhase?(2*phase[0]-phase[1]-phase[2])/3:phase[0]-phase[1],beta=threePhase?(phase[1]-phase[2])/Math.sqrt(3):0;
 // The stator flux turns smoothly even when an inverter feeds pulses, whose instantaneous voltage
 // jumps back and forth inside each carrier cycle.
 const leak=1+dt*Math.PI*c.frequency/2,fluxA=threePhase&&!d.dc?((p.fluxA||0)+dt*alpha)/leak:0,fluxB=threePhase&&!d.dc?((p.fluxB||0)+dt*beta)/leak:0,size=Math.hypot(p.fluxA||0,p.fluxB||0)*Math.hypot(fluxA,fluxB);
 const cross=threePhase&&(p.fluxA||0)*fluxB-(p.fluxB||0)*fluxA,turning=size>1e-8?cross/size/dt:0,
  // Below a fifth of a turn per second, or without voltage, there is only rounding noise.
  changing=threePhase?Math.abs(turning)>.4*Math.PI:Number.isFinite(p.alpha)&&alpha*p.alpha<0;
 const lastCross=changing?d.time:p.lastCross,alternating=!d.dc&&Number.isFinite(lastCross)&&d.time-lastCross<1.5/c.frequency;
 // Behind a frequency converter the field turns at the frequency that arrives.
 const settle=d.dc?0:-Math.expm1(-2*dt*c.frequency),fieldTurn=(p.fieldTurn||0)+settle*(turning-(p.fieldTurn||0)),fieldSpeed=Math.abs(fieldTurn),follows=threePhase&&c.followFrequency>0&&fieldSpeed>0;
 const direction=threePhase?(changing&&fieldTurn?Math.sign(fieldTurn):(p.direction||1)):1;
 const ws=2*(follows?Math.max(fieldSpeed,2*Math.PI*.5):2*Math.PI*c.frequency)/c.poles;
 const slip=clamp(1-direction*oldOmega/ws,1e-4,1),rotor=c.rotorResistance/slip,resistance=c.statorResistance+rotor;
 const pairs=threePhase?[[0,1],[1,2],[2,0]]:[[0,1]],factor=threePhase?3:1,previous=p.currents||[];
 const currents=pairs.map(([a,b],i)=>d.branch(a,b,1/(factor*(resistance+(d.dc?0:c.inductance/dt))),d.dc?0:-factor*c.inductance/dt*(previous[i]||0)));
 if(d.brief){d.partial=true;return;}
 const rotorPower=currents.reduce((sum,i)=>sum+factor*rotor*i*i,0),alphaAverage=d.dc?1:-Math.expm1(-dt*c.frequency),meanPower=d.dc?0:(p.rotorPower||0)+alphaAverage*(rotorPower-(p.rotorPower||0));
 const torque=alternating?direction*meanPower/ws:0,opposing=c.loadTorque*Math.sign(oldOmega||torque),omega=d.dc?0:(c.inertia/dt*oldOmega+torque-opposing)/(c.inertia/dt+c.friction);
 // A resisting load cannot drive a stationary, unpowered motor backwards.
 const nextOmega=clamp(oldOmega===0&&Math.sign(omega)!==Math.sign(torque)?0:oldOmega*omega<0?0:omega,-ws,ws);
 const angle=d.dc?(p.rotationAngle||0):((p.rotationAngle||0)+nextOmega*dt)%(2*Math.PI);
 const voltageSquared=threePhase?((phase[0]-phase[1])**2+(phase[1]-phase[2])**2+(phase[2]-phase[0])**2)/3:alpha*alpha;
 const rmsSquared=d.dc?voltageSquared:(p.rmsSquared||0)+alphaAverage*(voltageSquared-(p.rmsSquared||0));
 d.next={currents,omega:nextOmega,rotationAngle:angle,rotorPower:meanPower,rmsSquared,alpha,beta,...(threePhase?{fluxA,fluxB,fieldTurn}:{}),direction,...(Number.isFinite(lastCross)?{lastCross}:{})};
 d.meta={rpm:nextOmega*60/(2*Math.PI),synchronousRpm:ws*60/(2*Math.PI),slip:clamp(1-direction*nextOmega/ws,0,1),torque,rotationAngle:angle,phaseSequence:threePhase?(alternating?(direction>0?'U → V → W':'U → W → V'):'Sin campo giratorio'):'Auxiliar ideal · sentido positivo',rmsVoltage:Math.sqrt(Math.max(0,rmsSquared)),alternating,mechanicalPower:torque*nextOmega,dissipatedPower:currents.reduce((sum,i)=>sum+factor*(c.statorResistance+c.rotorResistance)*i*i,0)+c.friction*nextOmega**2,educationalEquivalent:true,...(d.dc?{warnings:['El motor AC necesita análisis transitorio y alimentación alterna para calcular giro.']}: {})};
}

export function buildIndustrial(component,context){
 if(!Object.hasOwn(industrialDefinitions,component.type))return null;
 const c=complete(component,defaults),d=answer(c,floored(context)),{prior,dc}=d,dt=['hc00','hc86','cd4051','hallswitch','limitswitch'].includes(c.type)?0:d.dt;
 switch(c.type){
 // The field of a single phase does not depend on the present voltage: its equations stay the same within a step.
 case 'motorac':case 'motor3ac':induction(d,c.type==='motor3ac');return d.describe(c.type==='motorac'?1:0);
 case 'contactor':{
  const current=coil(d,c.windingResistance,c.inductance),drive=Math.abs(dc?current:prior.coilCurrent||0)*c.windingResistance,closed=prior.closed?drive>c.value*c.dropout:drive>=c.value*c.pickup;
  // While it moves, the contacts follow the accepted current of the coil.
  let loss=c.windingResistance*current*current;for(const [a,b,nc]of [[2,3,false],[4,5,false],[6,7,false],[8,9,false],[10,11,true]]){const on=nc?!closed:closed;d.resistor(a,b,on?c.contactResistance:1e10);if(on)loss+=d.diff(a,b)**2/c.contactResistance;}
  d.next={closed,coilCurrent:current};d.meta={closed,coilCurrent:current,auxNO:closed,auxNC:!closed,dissipatedPower:loss};return d.describe(dc?0:1);
 }
 case 'solenoid':{
  const current=coil(d,c.windingResistance,c.inductance),force=c.forceConstant*current**2,oldPosition=prior.position||0,oldVelocity=prior.velocity||0;
  let velocity=dc?0:(c.mass/dt*oldVelocity+force-c.loadForce-c.spring*oldPosition)/(c.mass/dt+c.damping+c.spring*dt),position=dc?clamp((force-c.loadForce)/c.spring,0,c.stroke):clamp(oldPosition+velocity*dt,0,c.stroke);
  if(position===0&&velocity<0||position===c.stroke&&velocity>0)velocity=0;
  d.next={current,position,velocity};d.meta={position,stroke:c.stroke,extension:position/c.stroke,force,velocity,atLimit:position===c.stroke,active:force>c.loadForce+c.spring*oldPosition,dissipatedPower:c.windingResistance*current**2};break;
 }
 case 'actuator':{
  const position=Number.isFinite(prior.position)?prior.position:c.initialPosition*c.stroke,sign=Math.sign(d.diff(0,1)),blocked=position<=0&&sign<0||position>=c.stroke&&sign>0;
  const den=c.friction+(dc?0:c.mass/dt),drive=(dc?0:c.mass/dt*(prior.velocity||0))-c.loadForce*sign,resistance=c.windingResistance+(dc?0:c.inductance/dt)+(blocked?0:c.forceConstant**2/den),emf=(blocked?0:c.forceConstant*drive/den)-(dc?0:c.inductance/dt*(prior.current||0));
  let current=(d.diff(0,1)-emf)/resistance,velocity=blocked?0:(drive+c.forceConstant*current)/den;
  const heldByLoad=!(prior.velocity||0)&&sign*velocity<0||(prior.velocity||0)*velocity<0;
  if(heldByLoad){velocity=0;current=d.branch(0,1,1/(c.windingResistance+(dc?0:c.inductance/dt)),dc?0:-c.inductance/dt*(prior.current||0));}else d.branch(0,1,1/resistance,emf);
  let nextPosition=dc?position:clamp(position+velocity*dt,0,c.stroke);
  if(nextPosition===0&&velocity<0||nextPosition===c.stroke&&velocity>0)velocity=0;
  d.next={current,position:nextPosition,velocity};d.meta={position:nextPosition,stroke:c.stroke,extension:nextPosition/c.stroke,velocity,force:c.forceConstant*current,backEmf:c.forceConstant*velocity,atStart:nextPosition===0,atEnd:nextPosition===c.stroke,blocked:blocked||heldByLoad,mechanicalPower:c.forceConstant*current*velocity,dissipatedPower:c.windingResistance*current**2+c.friction*velocity**2};break;
 }
 case 'limitswitch':{const pressed=c.value===1;d.resistor(0,1,pressed?1e10:c.contactResistance);d.resistor(0,2,pressed?c.contactResistance:1e10);d.meta={pressed,closed:pressed,dissipatedPower:d.diff(0,pressed?2:1)**2/c.contactResistance};break;}
 case 'hc00':case 'hc86':{
  const powered=d.over(2,3,0),a=d.overRail(0,3,2,.5),b=d.overRail(1,3,2,.5),on=c.type==='hc00'?!(a&&b):a!==b;
  for(const p of [0,1,2])d.input(p,3);d.consume(2,3,c.quiescentCurrent,powered);poweredOutput(d,4,3,2,on);d.voltage={p:4,n:3};d.currentPin=2;d.meta={powered,active:powered&&on,inputs:[a,b],implicitSupply:false};return d.describe(2);
 }
 case 'cd4051':{
  const valid=d.over(13,14,0)&&!d.over(15,14,0),selected=[9,10,11].reduce((sum,p,i)=>sum+(d.overSpan(p,14,13,.5)?1<<i:0),0),enabled=valid&&!d.overSpan(12,14,13,.5);
  for(const p of [9,10,11,12,13,15])d.input(p,14);d.consume(13,14,c.quiescentCurrent,valid);
  for(let i=0;i<8;i++)d.resistor(i,8,enabled&&i===selected?c.onResistance:1e10);
  d.voltage={p:8,n:14};d.currentPin=8;d.show=()=>({powered:valid,selected,enabled,overrange:d.v.slice(0,9).some(v=>v<d.at(15)-1e-6||v>d.at(13)+1e-6),implicitSupply:false});return d.describe(2);
 }
 case 'hallswitch':{
  const powered=d.over(0,1,0);let active=prior.active===true;if(!powered)active=false;else if(c.magneticField>=c.value)active=true;else if(c.magneticField<=c.releaseField)active=false;
  d.input(0,1);d.consume(0,1,c.quiescentCurrent,powered);d.resistor(2,1,active?c.onResistance:1e10);d.next={active};d.voltage={p:2,n:1};d.currentPin=0;d.meta={powered,active,magneticField:c.magneticField,openCollector:true};return d.describe(2);
 }
 }
 return d.describe();
}
