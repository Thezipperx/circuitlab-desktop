// Protection, optoelectronic, power and behavioural devices, plus sequential
// logic. All of them use the Norton descriptors of device-core.
import {answer,complete,remember,rememberAt} from './device-core.mjs';
import {diodeEvaluate} from './semiconductors.mjs';
import {thermalVoltage} from './semiconductors.mjs';
import {cachedExpression} from './expression.mjs';

const part=(type,name,category,value,unit,prefix,extra={})=>({type,name,category,symbol:type,value,unit,prefix,model:'linear',...extra});
export const proCatalog=[
 part('pwl','Fuente PWL (tramos lineales)','Fuentes',0,'V','V',{points:'0 0, 1m 5, 3m 5, 4m 0',repeat:1}),
 part('threephase','Fuente trifásica','Fuentes',325,'V pico','V',{frequency:50}),
 part('cell','Batería con resistencia interna','Fuentes',12,'V','BT'),
 part('solarcell','Panel solar','Fuentes',5,'A','PV'),
 part('varistor','Varistor (MOV)','Pasivos',200,'V a 1 mA','RV'),
 part('tvs','Diodo TVS bidireccional','Semiconductores',15,'V ruptura','D'),
 part('diac','DIAC','Semiconductores',32,'V ruptura','D'),
 part('photodiode','Fotodiodo','Sensores',5e-8,'A/lx','D',{illumination:500}),
 part('phototransistor','Fototransistor','Sensores',1e-6,'A/lx','Q',{illumination:500}),
 part('igbt','IGBT canal N','Semiconductores',5,'V umbral','Q'),
 part('darlington','Transistor Darlington NPN','Semiconductores',2000,'β','Q'),
 part('tl431','Referencia TL431','Analógicos',2.495,'V ref','U'),
 part('lm393','Comparador LM393 (colector abierto)','Analógicos',5,'V bajo','U'),
 part('inamp','Amplificador de instrumentación','Analógicos',100,'ganancia','U',{rail:13}),
 part('bsource','Fuente de comportamiento (B)','Analógicos',1,'','B',{expression:'v1*v2'}),
 part('vswitch','Interruptor controlado por tensión','Control',2.5,'V umbral','S'),
 part('wattmeter','Vatímetro','Instrumentos',1,'','WM'),
 part('jkff','Flip-flop JK','Digitales',5,'V','U'),
 part('srlatch','Latch SR','Digitales',5,'V','U'),
 part('dlatch','Latch D transparente','Digitales',5,'V','U'),
 part('hc138','74HC138 · decodificador 3 a 8','Digitales',5,'V','U'),
 part('hc283','74HC283 · sumador de 4 bits','Digitales',5,'V','U'),
];
const pin=(x,y,name)=>({x,y,name});
const chip=(left,right)=>[...left.map((name,i)=>pin(-60,(i-(left.length-1)/2)*20,name)),...right.map((name,i)=>pin(60,(i-(right.length-1)/2)*20,name))];
const transistor=(a,b,c)=>[pin(0,-50,a),pin(-50,0,b),pin(0,50,c)];
const fourPin=(a,b,c,d)=>[pin(-50,-20,a),pin(-50,20,b),pin(50,-20,c),pin(50,20,d)];
export const proChipTypes=['jkff','srlatch','dlatch','hc138','hc283','lm393','inamp'];
export const proPins={
 igbt:transistor('C','G','E'),darlington:transistor('C','B','E'),tl431:[pin(0,-50,'K'),pin(-50,0,'REF'),pin(0,50,'A')],
 threephase:[pin(50,-30,'L1'),pin(50,0,'L2'),pin(50,30,'L3'),pin(-50,0,'N')],
 bsource:fourPin('V1','V2','+','−'),vswitch:fourPin('C+','C−','A','B'),wattmeter:fourPin('I+','I−','V+','V−'),
 lm393:chip(['IN+','IN−','GND'],['OUT']),inamp:chip(['IN+','IN−','REF'],['OUT']),
 jkff:chip(['J','CLK','K','GND'],['Q','Q̅']),srlatch:chip(['S','R','GND'],['Q','Q̅']),dlatch:chip(['D','EN','GND'],['Q','Q̅']),
 hc138:chip(['A','B','C','G1','GND'],['Y̅0','Y̅1','Y̅2','Y̅3','Y̅4','Y̅5','Y̅6','Y̅7']),
 hc283:chip(['A0','A1','A2','A3','B0','B1','B2','B3','CIN','GND'],['S0','S1','S2','S3','COUT']),
};
export const proLabels={jkff:'JK',srlatch:'SR',dlatch:'D LATCH',hc138:'74HC138',hc283:'74HC283',lm393:'LM393',inamp:'INA'};

const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false,options=null)=>({label,value,unit,min,max,integer,...(options?{options}:{})});
const digital={outputResistance:field('Resistencia de salida',50,'Ω')};
export const proDefinitions={
 pwl:{summary:'Tensión definida por pares tiempo-valor unidos por rectas, como PWL en SPICE. Escribí «0 0, 1m 5, 3m 5»; admite prefijos y puede repetirse.',fields:{repeat:field('Repetir',1,'',0,1,true,['No','Sí'])}},
 threephase:{summary:'Tres fases equilibradas a 120° y neutro, con 1 mΩ de resistencia interna. Valor: tensión pico de fase.',fields:{}},
 cell:{summary:'Fuente con resistencia interna y estado de carga. La tensión cae con la descarga, entre 85 % y 100 % del valor nominal.',fields:{internalResistance:field('Resistencia interna',.05,'Ω'),capacity:field('Capacidad (Ah)',2),charge:field('Carga inicial (0–1)',1,'',0,1)}},
 solarcell:{summary:'Modelo de un diodo: corriente de cortocircuito proporcional a la irradiancia, tensión de circuito abierto y resistencia serie. Valor: Isc a 1000 W/m².',fields:{openVoltage:field('Tensión de circuito abierto',21,'V'),irradiance:field('Irradiancia (W/m²)',1000,'',0,2000),seriesResistance:field('Resistencia serie',.1,'Ω')}},
 varistor:{summary:'I = 1 mA·(V/Vn)^α, simétrico. Valor: tensión a 1 mA; α indica la dureza del codo.',fields:{exponent:field('Exponente α',30,'',2,100)}},
 tvs:{summary:'Supresor bidireccional: dos junturas opuestas con tensión de ruptura y resistencia dinámica.',fields:{dynamicResistance:field('Resistencia dinámica',.5,'Ω')}},
 diac:{summary:'Conmuta en ambos sentidos al superar la tensión de ruptura y se apaga cuando la corriente cae bajo la de mantenimiento.',fields:{holdingCurrent:field('Corriente de mantenimiento',.002,'A'),onVoltage:field('Tensión en conducción',5,'V',0),onResistance:field('Resistencia en conducción',5,'Ω')}},
 photodiode:{summary:'Juntura con fotocorriente proporcional a la iluminación. En inversa actúa como fuente de corriente. Valor: sensibilidad en A/lx.',fields:{}},
 phototransistor:{summary:'Corriente de colector proporcional a la iluminación, con saturación. Valor: sensibilidad en A/lx.',fields:{}},
 igbt:{summary:'Entrada MOS y salida bipolar: umbral de puerta, caída VCE(sat) y corriente limitada por transconductancia. Al cortar, parte de la corriente sigue un momento con la tensión ya alta: esa cola es lo que limita su frecuencia.',fields:{transconductance:field('Transconductancia',10,'A/V'),saturationVoltage:field('VCE(sat)',1.8,'V',0),onResistance:field('Resistencia en conducción',.05,'Ω'),tailTime:field('Duración de la cola al cortar',0,'s',0),tailShare:field('Parte de la corriente en la cola',.25,'',0,1)}},
 darlington:{summary:'Dos etapas en cascada: β total alto, VBE de 1,3 V y VCE(sat) de 0,9 V. Con tiempo de almacenamiento, tarda en cortar.',fields:{storageTime:field('Tiempo de almacenamiento',0,'s',0)}},
 tl431:{summary:'Regulador shunt programable: conduce lo necesario para mantener REF en 2,495 V respecto del ánodo.',fields:{transconductance:field('Transconductancia',20,'A/V')}},
 lm393:{summary:'Comparador de colector abierto con histéresis opcional. Requiere resistencia de pull-up; la salida baja satura en 0,2 V.',fields:{hysteresis:field('Histéresis',0,'V',0),outputResistance:field('Resistencia de saturación',20,'Ω')}},
 inamp:{summary:'Salida = REF + G·(IN+ − IN−), limitada por la excursión. Entradas de alta impedancia.',fields:{}},
 bsource:{summary:'Tensión de salida calculada con una expresión de v1, v2 y t. Funciones: sin, cos, exp, ln, sqrt, abs, min, max, limit, if. Reemplaza multiplicadores, limitadores y bloques de control.',fields:{}},
 vswitch:{summary:'Interruptor S: se cierra cuando V(C+,C−) supera el umbral, con histéresis y resistencias de encendido y apagado.',fields:{hysteresis:field('Histéresis',.2,'V',0),onResistance:field('Resistencia cerrado',.01,'Ω'),offResistance:field('Resistencia abierto',1e7,'Ω')}},
 wattmeter:{summary:'Rama de corriente en serie (I+, I−) y rama de tensión en paralelo (V+, V−). Informa potencia instantánea, media y energía.',fields:{}},
 jkff:{summary:'Flip-flop JK por flanco ascendente: mantener, borrar, poner a uno o invertir.',fields:digital},
 srlatch:{summary:'Latch SR con entradas activas altas. S y R juntos fuerzan Q y Q̅ a bajo.',fields:digital},
 dlatch:{summary:'Q sigue a D mientras EN está alto y retiene el valor al bajar EN.',fields:digital},
 hc138:{summary:'Decodificador de 3 a 8 con salidas activas en bajo y habilitación G1 activa alta.',fields:digital},
 hc283:{summary:'Sumador binario de 4 bits con acarreo de entrada y salida.',fields:digital},
};
export const proSequential=['jkff','srlatch','dlatch'];
const types=new Set(Object.keys(proDefinitions).filter(t=>t!=='pwl'));
const LOW_IMPEDANCE=1000;
// A TL431 with its output fully on keeps about 2 V between cathode and anode.
const SHUNT={level:2,resistance:.5};
const defaults=type=>Object.fromEntries(Object.entries(proDefinitions[type]?.fields||{}).map(([k,f])=>[k,f.value]));

const levelOf=(d,pin,ground,rail,sampled=true)=>sampled?d.saw(pin,ground,rail/2):d.over(pin,ground,rail/2);
const drive=(d,pin,ground,high,rail)=>d.output(pin,ground,high?rail:0,null,d.c.outputResistance);
const inputs=(d,list,ground)=>{for(const pin of list)d.input(pin,ground);};
function risingClock(d,pin,ground,rail){
 const level=levelOf(d,pin,ground,rail),rising=!d.dc&&!d.holdSequential&&d.prior.clock===false&&level;
 d.next.clock=level;
 return rising;
}

// A source by formula: its two inputs and the clock. What is not a number counts as zero, and it is said.
const SIGNALS=['v1','v2','t'],signals={v1:0,v2:0,t:0},NOTHING=new Set();let undefinedThere=false;
const formula=(fn,v1,v2)=>{signals.v1=v1;signals.v2=v2;const y=fn(signals);undefinedThere=!Number.isFinite(y);return undefinedThere?0:y;};

export function buildPro(component,context){
 if(!types.has(component.type))return null;
 const c=complete(component,defaults),d=answer(c,context),{prior,dc}=d,rail=Number.isFinite(c.value)&&c.value>0?c.value:5;
 switch(c.type){
  case 'threephase':{
   const shift=[0,-2*Math.PI/3,2*Math.PI/3];
   shift.forEach((phase,i)=>d.branch(i,3,LOW_IMPEDANCE,dc?0:c.value*Math.sin(2*Math.PI*(c.frequency||50)*d.time+phase)));
   d.voltage={p:0,n:3};return d.describe(2);
  }
  case 'cell':{
   const charge=Number.isFinite(prior.charge)?prior.charge:c.charge,emf=c.value*(.85+.15*charge),i=d.branch(0,1,1/c.internalResistance,emf);
   // Current leaving the positive terminal discharges the cell.
   d.next={charge:dc?charge:Math.max(0,Math.min(1,charge+i*d.dt/(c.capacity*3600)))};
   d.meta={charge,emf};return d.describe(1);
  }
  case 'solarcell':{
   const model=rememberAt(component,'junction',context.temperature??27,()=>{const cells=Math.max(1,c.openVoltage/.6),nvt=1.3*cells*thermalVoltage(context.temperature??27);return {saturation:c.value/Math.expm1(c.openVoltage/nvt),nvt,rs:c.seriesResistance};}),photo=c.value*c.irradiance/1000,v=d.diff(0,1),
    // The resistance is on the way out: seen from the terminals, the photocurrent lifts the junction by its drop.
    e=diodeEvaluate(v+photo*c.seriesResistance,model);
   d.branch(0,1,e.conductance,v-e.current/e.conductance);d.current(0,1,-photo);
   d.meta={photocurrent:photo};break;
  }
  case 'varistor':{
   const v=d.diff(0,1),magnitude=Math.abs(v),limit=c.value*1.4,x=Math.min(magnitude,limit),current=.001*(x/c.value)**c.exponent,slope=current*c.exponent/Math.max(x,1e-9)+1e-9;
   const total=(magnitude>limit?current+slope*(magnitude-limit):current)*Math.sign(v)+1e-9*v;
   d.branch(0,1,slope+1e-9,v-total/(slope+1e-9));
   d.meta={active:Math.abs(total)>.001};break;
  }
  case 'tvs':{
   const forward=d.diode(0,1,c.value,c.dynamicResistance),reverse=d.diode(1,0,c.value,c.dynamicResistance);
   d.meta={clamping:Math.abs(forward-reverse)>1e-3};break;
  }
  case 'diac':{
   const v=d.diff(0,1),accepted=!dc&&d.acceptedV?d.acceptedV[0]-d.acceptedV[1]:v,held=prior.on===true&&Math.abs(prior.current||0)>=c.holdingCurrent,on=held||Math.abs(accepted)>=c.value,polarity=Math.sign(prior.on===true?prior.current:accepted)||1;
   const current=d.branch(0,1,on?1/c.onResistance:1e-9,on?polarity*c.onVoltage:0);
   d.next={on,current};d.meta={active:on};return d.describe(dc?0:1);
  }
  case 'photodiode':{
   const photo=c.value*(c.illumination??0);
   d.diode(0,1,.6,10);d.current(1,0,photo);d.meta={photocurrent:photo};break;
  }
  case 'phototransistor':{
   const target=c.value*(c.illumination??0),vce=d.diff(0,1),limited=target>Math.max(0,vce)*2;
   d.branch(0,1,1e-9);
   if(limited)d.branch(0,1,2);else if(target>0)d.current(0,1,target);
   d.meta={photocurrent:target,saturated:limited};break;
  }
  case 'igbt':{
   const vge=d.diff(1,2),vce=d.diff(0,2),over=vge-c.value,on=over>0&&vce>c.saturationVoltage;
   // A gate-controlled conductance keeps Newton in one region at a time.
   d.input(1,2);d.branch(0,2,1e-9);
   const channel=on?d.branch(0,2,Math.min(1/c.onResistance,c.transconductance*over/2),c.saturationVoltage):0;
   // The carriers of its bipolar half do not leave with the gate: a share of the current goes on, fading.
   if(c.tailTime>0){
    const left=dc?0:(prior.tail||0)*Math.exp(-d.dt/c.tailTime),extra=Math.max(0,left-channel);
    if(extra>0){if(vce>1)d.current(0,2,extra);else if(vce>0)d.branch(0,2,extra);}
    d.next.tail=Math.max(left,channel*c.tailShare);
   }
   d.voltage={p:0,n:2};d.meta={active:on};break;
  }
  case 'darlington':{
   const ib=d.diode(1,2,1.3,1000),base=d.junction(1,2,1.3,1000),{share,rest}=d.lag(c.storageTime,'drive'),target=c.value*Math.max(0,base.current)*share+rest,vce=d.diff(0,2);if(c.storageTime>0)d.next.drive=target;
   d.branch(0,2,1e-9);
   // With less than its own drop between them, no current leaves through the collector.
   const side=d.follow(last=>target>Math.max(0,vce-.9)*2?last>0&&vce<.9*(1-1e-9)?2:1:0);
   if(side===1)d.branch(0,2,2,.9);
   else if(side===0&&target>0){const gain=c.value*base.conductance*share;d.coupled(0,2,1,2,gain);d.current(0,2,target-gain*base.value);}
   d.voltage={p:0,n:2};d.meta={baseCurrent:ib,saturated:target>Math.max(0,vce-.9)*2};break;
  }
  case 'tl431':{
   const over=d.over(1,2,c.value);
   d.input(1,2,1e8);d.branch(0,2,1e-7);
   // Its output takes current, and never brings the cathode under what it needs to work.
   const taken=()=>c.transconductance*(d.diff(1,2)-c.value),room=()=>(d.diff(0,2)-SHUNT.level)/SHUNT.resistance;
   const side=d.follow(last=>!over?0:last===3&&room()<=0||last===2&&room()<-1e-9?3:last===2?(taken()>room()?2:1):last===1&&taken()>Math.max(0,room())?2:1);
   if(side===1){d.coupled(0,2,1,2,c.transconductance);d.current(0,2,-c.transconductance*c.value);}
   else if(side===2)d.branch(0,2,1/SHUNT.resistance,SHUNT.level);
   d.voltage={p:0,n:2};d.meta={regulating:over};return d.describe(2);
  }
  case 'lm393':{
   const ground=2,window=c.hysteresis/2,limit=prior.high===true?-window:window,high=dc?d.diff(0,ground)-d.diff(1,ground)>limit:d.was(0,1,limit);
   d.input(0,ground);d.input(1,ground);
   d.sink(3,ground,c.outputResistance,.2,!high);
   d.next={high};d.voltage={p:3,n:ground};d.currentPin=3;d.meta={active:!high};return d.describe(dc?0:2);
  }
  case 'inamp':{
   const out=3,target=d.diff(2,-1)+c.value*d.diff(0,1),limit=c.rail??13;
   d.input(0,-1);d.input(1,-1);d.input(2,-1);
   if(Math.abs(target)>limit)d.branch(out,-1,LOW_IMPEDANCE,Math.sign(target)*limit);
   else{d.branch(out,-1,LOW_IMPEDANCE);d.coupled(out,-1,0,1,-LOW_IMPEDANCE*c.value);d.coupled(out,-1,2,-1,-LOW_IMPEDANCE);}
   d.voltage={p:out,n:-1};d.currentPin=out;d.meta={gain:c.value};break;
  }
  case 'bsource':{
   // One that does not look at the clock, or at one of its inputs, does not change with it.
   const resting=dc&&c.dcValue!==undefined,fn=remember(component,'formula',()=>cachedExpression(c.expression,SIGNALS)),uses=resting?NOTHING:fn.uses,v1=d.diff(0,3),v2=d.diff(1,3);signals.t=uses.has('t')?d.time||0:0;
   undefinedThere=false;const f=resting?c.dcValue:formula(fn,v1,v2),lost=undefinedThere,h=1e-4*(1+Math.abs(v1)+Math.abs(v2)),g1=uses.has('v1')?(formula(fn,v1+h,v2)-formula(fn,v1-h,v2))/(2*h):0,g2=uses.has('v2')?(formula(fn,v1,v2+h)-formula(fn,v1,v2-h))/(2*h):0;
   d.input(0,3);d.input(1,3);
   d.branch(2,3,LOW_IMPEDANCE,f-g1*v1-g2*v2);
   if(g1)d.coupled(2,3,0,3,-LOW_IMPEDANCE*g1);
   if(g2)d.coupled(2,3,1,3,-LOW_IMPEDANCE*g2);
   d.voltage={p:2,n:3};d.currentPin=2;d.meta=lost?{output:f,warnings:'su fórmula no tiene un valor definido en algún momento, y ahí da 0 V. Revisá que no divida por cero ni pida la raíz o el logaritmo de un negativo.'}:{output:f};break;
  }
  case 'vswitch':{
   const band=c.hysteresis/2,limit=prior.on===true?c.value-band:c.value+band,on=dc?d.over(0,1,limit):d.was(0,1,limit);
   d.input(0,1);d.resistor(2,3,on?c.onResistance:c.offResistance);
   d.next={on};d.voltage={p:2,n:3};d.currentPin=2;d.meta={active:on};return d.describe(2);
  }
  case 'wattmeter':{
   const current=d.branch(0,1,LOW_IMPEDANCE);d.input(2,3,1e9);
   const power=current*d.diff(2,3),energy=(prior.energy||0)+(dc?0:power*d.dt),span=(prior.span||0)+(dc?0:d.dt);
   d.next={energy,span};d.voltage={p:2,n:3};d.meta={instantPower:power,meanPower:span>0?energy/span:power,energy};break;
  }
  case 'jkff':{
   const g=3,[J,K]=[levelOf(d,0,g,rail),levelOf(d,2,g,rail)],rising=risingClock(d,1,g,rail);
   inputs(d,[0,1,2],g);let q=prior.q===true;
   if(rising)q=J&&K?!q:J?true:K?false:q;
   d.next.q=q;drive(d,4,g,q,rail);drive(d,5,g,!q,rail);d.voltage={p:4,n:g};d.currentPin=4;d.meta={state:q?1:0};return d.describe(2);
  }
  case 'srlatch':{
   const g=2,S=levelOf(d,0,g,rail,false),R=levelOf(d,1,g,rail,false);
   inputs(d,[0,1],g);let q=prior.q===true;
   if(S&&!R)q=true;else if(R&&!S)q=false;
   d.next.q=q;drive(d,3,g,q&&!(S&&R),rail);drive(d,4,g,!q&&!(S&&R),rail);d.voltage={p:3,n:g};d.currentPin=3;d.meta={state:q?1:0};return d.describe(2);
  }
  case 'dlatch':{
   const g=2,D=levelOf(d,0,g,rail,false),E=levelOf(d,1,g,rail,false);
   inputs(d,[0,1],g);const q=E?D:prior.q===true;
   d.next.q=q;drive(d,3,g,q,rail);drive(d,4,g,!q,rail);d.voltage={p:3,n:g};d.currentPin=3;d.meta={state:q?1:0};return d.describe(2);
  }
  case 'hc138':{
   const g=4,address=[0,1,2].reduce((sum,pin,i)=>sum+(levelOf(d,pin,g,rail,false)?1<<i:0),0),enabled=levelOf(d,3,g,rail,false);
   inputs(d,[0,1,2,3],g);
   for(let i=0;i<8;i++)drive(d,5+i,g,!(enabled&&i===address),rail);
   d.voltage={p:5,n:g};d.currentPin=5;d.meta={address,enabled};return d.describe(2);
  }
  default:{ // hc283
   const g=9,read=first=>[0,1,2,3].reduce((sum,i)=>sum+(levelOf(d,first+i,g,rail,false)?1<<i:0),0),a=read(0),b=read(4),carry=levelOf(d,8,g,rail,false)?1:0,sum=a+b+carry;
   inputs(d,[0,1,2,3,4,5,6,7,8],g);
   for(let i=0;i<4;i++)drive(d,10+i,g,!!(sum&(1<<i)),rail);
   drive(d,14,g,sum>15,rail);
   d.voltage={p:10,n:g};d.currentPin=10;d.meta={sum};return d.describe(2);
  }
 }
 return d.describe();
}
