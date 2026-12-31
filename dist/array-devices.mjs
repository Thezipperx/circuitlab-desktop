// Parts that hold several elements in one body, transistors with their resistors inside,
// vacuum tubes, and relays with several poles, memory or no moving parts.
import {answer,complete,remember,rememberAt} from './device-core.mjs';
import {bjtEvaluate,thermalVoltage,saturationAt} from './semiconductors.mjs';
import {sourceWaveform} from './sources.mjs';

const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false,options=null)=>({label,value,unit,min,max,integer,...(options?{options}:{})});
const pin=(x,y,name)=>({x,y,name});
const chip=(left,right)=>[...left.map((name,i)=>pin(-60,(i-(left.length-1)/2)*20,name)),...right.map((name,i)=>pin(60,(i-(right.length-1)/2)*20,name))];
const three=(a,b,c)=>[pin(0,-50,a),pin(-50,0,b),pin(0,50,c)];
const yesNo=['No','Sí'],coil=(resistance,inductance)=>({windingResistance:field('Resistencia de bobina',resistance,'Ω'),inductance:field('Inductancia de bobina',inductance,'H'),pickup:field('Atracción / tensión nominal',.7,'',.01,1)});
const contact={contactResistance:field('Resistencia de contacto',.02,'Ω')};
const waveforms=['Senoidal','Cuadrada','Triangular','Diente de sierra','Barrido (chirp)','Modulación AM','Ruido blanco','Modulación FM','Ruido gaussiano','PWL (tramos)'];

export const arrayDefinitions={
 rgbled:{summary:'Tres LED (rojo, verde y azul) con un terminal común. Valor: corriente a la que se considera brillo pleno; cada color tiene su propia caída.',fields:{commonAnode:field('Terminal común',0,'',0,1,true,['Cátodo','Ánodo']),redVoltage:field('Caída del rojo',1.9,'V'),greenVoltage:field('Caída del verde',2.8,'V'),blueVoltage:field('Caída del azul',3,'V'),segmentResistance:field('Resistencia dinámica',10,'Ω')}},
 dualdiode:{summary:'Dos diodos en un mismo encapsulado: cátodo común, ánodo común o en serie (BAV70, BAW56, BAV99, BAT54). Valor: caída directa.',fields:{arrangement:field('Conexión interna',0,'',0,2,true,['Cátodo común','Ánodo común','En serie']),dynamicResistance:field('Resistencia dinámica',.5,'Ω')}},
 resnet:{summary:'Ocho resistencias iguales con un terminal común, como las redes SIP de 9 pines. Valor: cada resistencia. Los límites térmicos se aplican a cada una.',fields:{}},
 segdisplay:{summary:'Display LED de 7 segmentos y punto decimal, de cátodo o ánodo común. Cada segmento es un diodo independiente: agregá una resistencia por segmento. Valor: caída directa.',fields:{commonAnode:field('Terminal común',0,'',0,1,true,['Cátodo','Ánodo']),segmentResistance:field('Resistencia dinámica',10,'Ω')}},
 dpdt:{summary:'Llave doble inversora: valor 0 une COM con NC, y valor 1 une COM con NO. En llaves con más posiciones el valor elige la posición.',fields:contact},
 npnbias:{summary:'Transistor NPN con sus resistencias de base incluidas (DTC114, MUN52xx). Se maneja directamente desde una salida lógica. Valor: R1, en serie con la base.',fields:{baseEmitterResistance:field('R2, entre base y emisor',10000,'Ω'),gain:field('β',100)}},
 pnpbias:{summary:'Transistor PNP con sus resistencias de base incluidas (DTA114, MUN51xx). Conduce cuando la entrada baja respecto del emisor. Valor: R1.',fields:{baseEmitterResistance:field('R2, entre base y emisor',10000,'Ω'),gain:field('β',100)}},
 nmosdep:{summary:'MOSFET de canal N de empobrecimiento: conduce con VGS = 0 y se corta con la tensión negativa indicada. La puerta no consume corriente.',fields:{idss:field('Corriente con VGS = 0',.15,'A'),bodyDiode:field('Diodo de cuerpo, de la fuente al drenador',0,'',0,1,true,['Con diodo de cuerpo, como todo MOSFET suelto','Sin diodo de cuerpo'])}},
 triode:{summary:'Triodo de vacío con el modelo de Koren, con corriente de grilla cuando es positiva. Valor: factor de amplificación μ. El filamento se considera caliente. Elegí un modelo comercial para ECC81, ECC82, ECC83 o ECC88.',fields:{exponent:field('Exponente',1.4,'',1,2),kg1:field('Kg1',1060),kp:field('Kp',600),kvb:field('Kvb',300,'V²')}},
 pentode:{summary:'Pentodo o tetrodo de haces con el modelo de Koren: la corriente depende de la grilla 1 y la pantalla, y poco de la placa. Valor: μ entre grilla y pantalla. Unir G2 con la placa da la conexión en triodo.',fields:{exponent:field('Exponente',1.35,'',1,2),kg1:field('Kg1',650),kg2:field('Kg2',4200),kp:field('Kp',60),kvb:field('Kvb',24,'V')}},
 tubediode:{summary:'Diodo de vacío: corriente proporcional a V^1,5, sin tensión de umbral ni recuperación. Valor: corriente a 10 V.',fields:{}},
 relay2:{summary:'Relé con dos polos inversores. Cada COM pasa de NC a NO cuando la corriente de bobina alcanza la atracción. Sin rebotes.',fields:{...coil(200,.7),dropout:field('Liberación / tensión nominal',.3,'',0,1),...contact}},
 relaylatch:{summary:'Relé biestable de dos polos: un pulso en SET lo atrae, uno en RESET lo libera y conserva su posición sin alimentación. Con una sola bobina, dejá RESET libre: la polaridad en SET decide.',fields:{...coil(200,.3),initialState:field('Posición inicial',0,'',0,1,true,['Reposo','Accionado']),...contact}},
 ssr:{summary:'Relé de estado sólido MOS: la salida conduce en ambos sentidos mientras el LED de entrada supera la corriente indicada, en A.',fields:{forwardVoltage:field('Caída del LED',1.2,'V'),onResistance:field('Resistencia de salida',10,'Ω')}},
 optotriac:{summary:'Optotriac (MOC30xx): el LED dispara un triac de salida que sigue conduciendo hasta que su corriente pasa por cero. Valor: corriente de disparo.',fields:{forwardVoltage:field('Caída del LED',1.2,'V'),holdingCurrent:field('Corriente de mantenimiento',.0002,'A'),onVoltage:field('Tensión en conducción',1.8,'V',0),zeroCross:field('Disparo en cruce por cero',0,'',0,1,true,yesNo),inhibitVoltage:field('Tensión de inhibición',20,'V')}},
 transformer2:{summary:'Transformador con un primario y dos secundarios. Uniendo S2 con S3 queda un secundario con punto medio. Valor: relación entre el primario y cada secundario. Sin saturación.',fields:{ratio2:field('Relación con el segundo secundario',10),primaryInductance:field('Inductancia primaria',10,'H'),coupling:field('Acoplamiento',.999,'',0,.99999),windingResistance:field('Resistencia de cada devanado',.5,'Ω'),primaryIc:field('Corriente inicial del primario',0,'A',-1e6),secondaryIc:field('Corriente inicial del primer secundario',0,'A',-1e6),secondaryIc2:field('Corriente inicial del segundo secundario',0,'A',-1e6)}},
 isource:{summary:'Fuente de corriente con forma de onda: senoidal, cuadrada, triangular, sierra, chirp, AM, FM, ruido o PWL. La corriente circula de + a − por dentro de la fuente. En análisis de continua entrega solo el offset.',fields:{waveform:field('Forma de onda',0,'',0,9,true,waveforms),sweepFrequency:field('Frecuencia final del chirp',10000,'Hz'),sweepTime:field('Duración del chirp',.01,'s'),modulationFrequency:field('Frecuencia de modulación',100,'Hz'),modulationDepth:field('Índice de modulación',.5,'',0,1e4),repeat:field('Repetir la PWL',1,'',0,1,true,yesNo)}},
 cd4052:{summary:'Doble multiplexor analógico de 4 canales. A y B eligen el canal e INH los abre todos. VDD, VSS y VEE explícitos.',fields:{onResistance:field('Resistencia de canal',125,'Ω'),quiescentCurrent:field('Consumo en reposo',4e-8,'A',0)}},
 cd4053:{summary:'Triple llave analógica inversora: A, B y C mandan X, Y y Z. INH las abre todas. VDD, VSS y VEE explícitos.',fields:{onResistance:field('Resistencia de canal',125,'Ω'),quiescentCurrent:field('Consumo en reposo',4e-8,'A',0)}},
 cd4067:{summary:'Multiplexor analógico de 16 canales, bidireccional. A, B, C y D eligen el canal e INH lo abre.',fields:{inhibitLevel:field('INH abre los canales con nivel',1,'',0,1,true,['Bajo','Alto']),onResistance:field('Resistencia de canal',125,'Ω'),quiescentCurrent:field('Consumo en reposo',4e-8,'A',0)}},
 analogspdt:{summary:'Llave analógica inversora (ADG419, 74LVC1G3157): COM se une a S0 con IN bajo y a S1 con IN alto.',fields:{onResistance:field('Resistencia de canal',10,'Ω'),threshold:field('Umbral de IN / V+',.5,'',.05,.95),swapped:field('COM se une a S1',0,'',0,1,true,['Con IN alto','Con IN bajo']),quiescentCurrent:field('Consumo en reposo',1e-7,'A',0)}},
};
const range=(prefix,n)=>Array.from({length:n},(_,i)=>prefix+i);
export const arrayPins={
 rgbled:[pin(-50,-30,'R'),pin(-50,0,'G'),pin(-50,30,'B'),pin(50,0,'COM')],
 dualdiode:[pin(-50,-20,'1'),pin(-50,20,'2'),pin(50,0,'3')],
 resnet:chip(['1','2','3','4','5','6','7','8'],['COM']),
 segdisplay:chip(['a','b','c','d','e'],['f','g','dp','COM']),
 dpdt:[pin(-50,-30,'COM1'),pin(50,-40,'NC1'),pin(50,-20,'NO1'),pin(-50,30,'COM2'),pin(50,20,'NC2'),pin(50,40,'NO2')],
 npnbias:three('C','B','E'),pnpbias:three('C','B','E'),nmosdep:three('D','G','S'),
 triode:three('A','G','K'),pentode:[pin(0,-50,'A'),pin(-50,10,'G1'),pin(0,50,'K'),pin(50,-10,'G2')],tubediode:[pin(0,-50,'A'),pin(0,50,'K')],
 relay2:chip(['A1','COM1','COM2','A2'],['NC1','NO1','NC2','NO2']),
 relaylatch:chip(['S+','S−','R+','R−'],['COM1','NC1','NO1','COM2','NC2','NO2']),
 ssr:[pin(-50,-20,'A'),pin(-50,20,'K'),pin(50,-20,'1'),pin(50,20,'2')],optotriac:[pin(-50,-20,'A'),pin(-50,20,'K'),pin(50,-20,'MT2'),pin(50,20,'MT1')],
 transformer2:[pin(-50,-40,'P1'),pin(-50,40,'P2'),pin(50,-40,'S1'),pin(50,-10,'S2'),pin(50,10,'S3'),pin(50,40,'S4')],
 isource:[pin(-50,0,'+'),pin(50,0,'−')],
 cd4052:chip([...range('X',4),...range('Y',4),'A','B','INH'],['VDD','VSS','VEE','X','Y']),
 cd4053:chip(['X0','X1','Y0','Y1','Z0','Z1','A','B','C','INH'],['VDD','VSS','VEE','X','Y','Z']),
 cd4067:chip([...range('Y',16)],['A','B','C','D','INH','VDD','VSS','COM']),
 analogspdt:chip(['S0','S1','IN','V+','GND'],['COM']),
};
// The relay lists its coil first, as the single one does.
arrayPins.relay2=[0,3,1,4,5,2,6,7].map(i=>arrayPins.relay2[i]);
const spec=(type,name,category,value,unit,prefix,extra={})=>({type,name,category,value,unit,prefix,symbol:type,model:'dynamic',...extra});
export const arrayCatalog=[
 spec('rgbled','LED RGB','Semiconductores',.02,'A nominal','D'),spec('dualdiode','Diodo doble','Semiconductores',.7,'V umbral','D'),
 spec('resnet','Red de resistencias','Pasivos',10000,'Ω','RN',{symbol:'box'}),spec('segdisplay','Display LED 7 segmentos','Digitales',1.8,'V umbral','DS',{symbol:'box'}),
 spec('dpdt','Llave doble inversora','Control',0,'posición','SW'),
 spec('npnbias','Transistor digital NPN','Semiconductores',10000,'Ω R1','Q'),spec('pnpbias','Transistor digital PNP','Semiconductores',10000,'Ω R1','Q'),
 spec('nmosdep','MOSFET N de empobrecimiento','Semiconductores',-2,'V corte','Q'),
 spec('triode','Triodo (válvula)','Válvulas',100,'μ','V'),spec('pentode','Pentodo (válvula)','Válvulas',11,'μ','V'),spec('tubediode','Diodo de vacío','Válvulas',.1,'A a 10 V','V'),
 spec('relay2','Relé de 2 polos','Control',12,'V bobina','K',{symbol:'box'}),spec('relaylatch','Relé biestable','Control',5,'V bobina','K',{symbol:'box'}),
 spec('ssr','Relé de estado sólido','Control',.003,'A disparo','K'),spec('optotriac','Optotriac','Control',.005,'A disparo','U'),
 spec('transformer2','Transformador de 2 secundarios','Control',10,'relación','T'),
 spec('isource','Fuente de corriente con forma de onda','Fuentes',.001,'A pico','I',{frequency:1000,offset:0,phase:0,duty:.5,points:'0 0, 1m 1m, 3m 1m, 4m 0',repeat:1}),
 ...[['cd4052','CD4052 · doble multiplexor analógico'],['cd4053','CD4053 · triple llave analógica'],['cd4067','CD4067 · multiplexor analógico de 16']].map(([type,name])=>spec(type,name,'Analógicos',5,'V nominal','U',{symbol:'box'})),
 spec('analogspdt','Llave analógica inversora','Analógicos',5,'V nominal','U',{symbol:'box'}),
];
export const arrayChipTypes=['resnet','segdisplay','relay2','relaylatch','cd4052','cd4053','cd4067','analogspdt'];
export const arrayLabels={resnet:'RED R',segdisplay:'7 SEG',relay2:'RELÉ 2P',relaylatch:'BIESTABLE',cd4052:'4052',cd4053:'4053',cd4067:'4067',analogspdt:'SPDT'};
const known=new Map();
const defaults=type=>{let values=known.get(type);if(!values)known.set(type,values=Object.fromEntries(Object.entries(arrayDefinitions[type].fields).map(([key,f])=>[key,f.value])));return values;};

// ---- Elements ----------------------------------------------------------------------------
// [kind, from, to, parameter, colour]: r resistor, d diode, l light-emitting diode, s contact
// closed in one position, b contact closed by one bit, z zener from anode to cathode, y the
// same in both directions, i channel of an isolator. Without a parameter the part's own
// value applies. A symbol brought from KiCad lists its own elements, one per real element.
export const elementTypes=['rgbled','dualdiode','resnet','segdisplay','dpdt'];
/** The types that may list their own elements, whose terminals are then also their own. */
export const ownElements=new Set([...elementTypes,'digiso']);
const COLOURS=['red','green','blue'];
const layouts={
 rgbled:c=>[c.redVoltage,c.greenVoltage,c.blueVoltage].map((v,i)=>c.commonAnode?['l',3,i,v,COLOURS[i]]:['l',i,3,v,COLOURS[i]]),
 dualdiode:c=>c.arrangement===1?[['d',2,0],['d',2,1]]:c.arrangement===2?[['d',0,2],['d',2,1]]:[['d',0,2],['d',1,2]],
 resnet:()=>range('',8).map((_,i)=>['r',i,8]),
 segdisplay:c=>range('',8).map((_,i)=>c.commonAnode?['l',8,i]:['l',i,8]),
 dpdt:()=>[['s',0,1,0],['s',0,2,1],['s',3,4,0],['s',3,5,1]],
};
export const elementsOf=c=>c.elements||layouts[c.type]({...defaults(c.type),...c});
export function validateElements(list){
 if(!Array.isArray(list)||!list.length||list.length>256||list.some(e=>!Array.isArray(e)||e.length<3||e.length>5||!['r','d','l','s','b','z','y','i'].includes(e[0])||[e[1],e[2]].some(i=>!Number.isInteger(i)||i<0||i>1023)||e[3]!==undefined&&e[3]!==null&&!(Number.isFinite(e[3])&&e[3]>=0&&e[3]<1e12)||e[4]!==undefined&&!/^[a-z0-9]{1,12}$/.test(e[4])))throw Error('Elementos internos inválidos.');
 return list;
}
function buildElements(c,d,list){
 const lights=[];let hottest=0,strongest=0,reverse=0;
 for(let k=0;k<list.length;k++){
  const kind=list[k][0],p=list[k][1],n=list[k][2],parameter=list[k][3],v=d.diff(p,n);let i;
  if(kind==='r')i=d.resistor(p,n,parameter??c.value);
  else if(kind==='s')i=d.resistor(p,n,Math.round(c.value)===parameter?c.contactResistance:1e10);
  else if(kind==='z'){i=d.diode(p,n,.7,.5)-d.diode(n,p,parameter,.5);reverse=0;}
  else if(kind==='y')i=d.diode(p,n,parameter,.5)-d.diode(n,p,parameter,.5);
  else if(kind==='b')i=d.resistor(p,n,Math.floor(c.value/2**parameter)%2===1?c.contactResistance:1e10);
  else{i=d.diode(p,n,parameter??(c.type==='rgbled'?2:c.value),kind==='l'?c.segmentResistance??10:c.dynamicResistance??.5);reverse=Math.max(reverse,-v);if(kind==='l')lights.push(i);}
  strongest=Math.max(strongest,Math.abs(i));hottest=Math.max(hottest,Math.abs(v*i));
 }
 d.voltage={p:list[0][1],n:list[0][2]};d.currentPin=list[0][1];if(d.brief){d.partial=true;return;}
 const full=c.type==='rgbled'?c.value:.01,common=c.type==='segdisplay'&&!c.elements;
 d.meta={elements:list.length,elementCurrent:strongest,elementReverse:reverse,elementPower:hottest,...(lights.length?{active:lights.some(i=>i>1e-5),brightness:lights.map(i=>Math.max(0,Math.min(1,i/full))),segmentCurrents:lights,totalCurrent:lights.reduce((a,b)=>a+Math.max(0,b),0),...(common?{segments:lights.map(i=>i>full*.02)}:{})}:{})};
}

// Adds the current of a function of up to three voltages, with its slopes found numerically. `controls` says
// between which pins each one is.
const points=new Float64Array(3),currentAt=(fn,count)=>count===1?fn(points[0]):count===2?fn(points[0],points[1]):fn(points[0],points[1],points[2]);
function controlled(d,p,n,fn,controls){
 const count=controls.length;for(let k=0;k<count;k++)points[k]=d.diff(controls[k][0],controls[k][1]);
 const value=currentAt(fn,count);let constant=value;
 for(let k=0;k<count;k++){
  const at=points[k],h=1e-5*(1+Math.abs(at));points[k]=at+h;const above=currentAt(fn,count);points[k]=at-h;const slope=(above-currentAt(fn,count))/(2*h);points[k]=at;
  if(slope)d.coupled(p,n,controls[k][0],controls[k][1],slope);constant-=slope*at;
 }
 d.current(p,n,constant);
 return value;
}
const PLATE=[[0,2],[1,2],[3,2]],PLATE_AND_GRID=[[0,2],[1,2]],SCREEN=[[1,2],[3,2]],GRID=[[1,2]],ACROSS=[[0,1]];
const softplus=x=>x>40?x:x<-40?Math.exp(x):Math.log1p(Math.exp(x));
const gridCurrent=v=>v>0?.0005*v**1.5:0;

function buildRelay(c,d,latching){
 const {prior,dc}=d,dt=Math.max(1e-15,d.dt||1e-6),poles=Math.floor((d.v.length-(latching?4:2))/3),first=latching?4:2;
 const wind=(p,n,old)=>d.branch(p,n,1/(c.windingResistance+(dc?0:c.inductance/dt)),dc?0:-c.inductance/dt*(old||0));
 const i=wind(0,1,prior.coilCurrent),drive=(dc?i:prior.coilCurrent||0)*c.windingResistance,need=c.value*c.pickup;let closed=prior.closed===undefined?!!c.initialState:prior.closed,second=0;
 if(latching){second=wind(2,3,prior.resetCurrent);const back=(dc?second:prior.resetCurrent||0)*c.windingResistance,set=drive>=need,reset=back>=need||drive<=-need;if(set!==reset)closed=set;}
 else closed=closed?Math.abs(drive)>c.value*c.dropout:Math.abs(drive)>=need;
 let loss=c.windingResistance*(i*i+second*second);
 for(let k=0;k<poles;k++){const com=first+3*k;d.resistor(com,com+1,closed?1e10:c.contactResistance);d.resistor(com,com+2,closed?c.contactResistance:1e10);loss+=d.diff(com,closed?com+2:com+1)**2/c.contactResistance;}
 d.next={closed,coilCurrent:i,...(latching?{resetCurrent:second}:{})};d.meta={closed,coilCurrent:i,poles,dissipatedPower:loss};
}
const NONE=[0,0,0],kept=[0,0,0];
function inverse3(m){
 const [[a,b,c],[d,e,f],[g,h,i]]=m,A=e*i-f*h,B=f*g-d*i,C=d*h-e*g,det=a*A+b*B+c*C;
 return [[A,c*h-b*i,b*f-c*e],[B,a*i-c*g,c*d-a*f],[C,b*g-a*h,a*e-b*d]].map(r=>r.map(x=>x/det));
}
const switches={
 cd4052:{channels:[[14,[0,1,2,3],[8,9]],[15,[4,5,6,7],[8,9]]],inhibit:10,supply:11,ground:12,low:13},
 cd4053:{channels:[[13,[0,1],[6]],[14,[2,3],[7]],[15,[4,5],[8]]],inhibit:9,supply:10,ground:11,low:12},
 cd4067:{channels:[[23,range('',16).map((_,i)=>i),[16,17,18,19]]],inhibit:20,supply:21,ground:22,low:22},
 analogspdt:{channels:[[5,[0,1],[2]]],inhibit:null,supply:3,ground:4,low:4},
};

export function buildArray(component,context){
 if(!Object.hasOwn(arrayDefinitions,component.type))return null;
 const c=complete(component,defaults),d=answer(c,context),{prior,dc}=d;
 // Resistors and contacts alone are always the same.
 if(elementTypes.includes(c.type)){buildElements(c,d,remember(component,'elements',()=>elementsOf(c)));return d.describe(d.junctions||d.guards?0:1);}
 if(switches[c.type]){
  const s=switches[c.type],powered=d.over(s.supply,s.ground,.5),level=i=>d.overSpan(i,s.ground,s.supply,c.threshold??.5),open=!powered||s.inhibit!==null&&level(s.inhibit)===((c.inhibitLevel??1)===1),picked=[];
  for(const i of [...new Set(s.channels.flatMap(([,,select])=>select)),...(s.inhibit===null?[]:[s.inhibit]),s.supply])d.input(i,s.ground);
  if(s.low!==s.ground)d.input(s.low,s.ground);
  d.consume(s.supply,s.ground,c.quiescentCurrent,powered);
  for(const [common,inputs,select]of s.channels){
   const n=select.reduce((sum,i,k)=>sum+(level(i)!==!!c.swapped?2**k:0),0);picked.push(n);
   d.input(common,s.low,1e10);
   inputs.forEach((i,k)=>{d.input(i,s.low,1e10);d.resistor(i,common,!open&&k===n?c.onResistance:1e10);});
  }
  const [common,inputs]=s.channels[0];d.voltage={p:common,n:s.ground};d.currentPin=common;
  d.show=()=>({powered,enabled:!open,selected:picked.length===1?picked[0]:picked.join(' '),overrange:powered&&!open&&s.channels.some(([common,inputs],k)=>[common,inputs[picked[k]]].some(i=>d.at(i)<d.at(s.low)-1e-6||d.at(i)>d.at(s.supply)+1e-6)),implicitSupply:false});
  return d.describe(2);
 }
 switch(c.type){
 case 'npnbias':case 'pnpbias':{
  // The inner base is solved here: its two resistors make the outside always well behaved.
  const s=c.type==='npnbias'?1:-1,model=rememberAt(component,'junction',d.temperature,()=>({saturation:saturationAt(1e-14,d.temperature),betaForward:c.gain,vt:thermalVoltage(d.temperature)})),g1=1/c.value,g2=1/c.baseEmitterResistance,vc=s*d.at(0),vb=s*d.at(1),ve=s*d.at(2);
  let low=Math.min(vb,ve,vc)-.1,high=Math.max(vb,ve)+.1,v=Math.min(high,Math.max(low,Math.min(ve,vc)+.6)),e;
  for(let k=0;k<80;k++){
   e=bjtEvaluate(v-ve,v-vc,model);
   const f=(vb-v)*g1-(v-ve)*g2-e.base,slope=g1+g2+e.dBaseVbe+e.dBaseVbc;
   if(f>0)low=v;else high=v;
   let next=v+f/slope;if(!(next>low&&next<high))next=(low+high)/2;
   if(Math.abs(next-v)<1e-13)break;v=next;
  }
  e=bjtEvaluate(v-ve,v-vc,model);
  const total=g1+g2+e.dBaseVbe+e.dBaseVbc,db=g1/total,de=(g2+e.dBaseVbe)/total,dcol=e.dBaseVbc/total,sum=e.dCollectorVbe+e.dCollectorVbc,ib=(vb-v)*g1;
  // Every slope is written against the emitter, so that currents always close.
  const collector=[sum*dcol-e.dCollectorVbc,sum*db],base=[-g1*dcol,g1*(1-db)];
  d.coupled(0,2,0,2,collector[0]);d.coupled(0,2,1,2,collector[1]);d.current(0,2,s*(e.collector-collector[0]*(vc-ve)-collector[1]*(vb-ve)));
  d.coupled(1,2,0,2,base[0]);d.coupled(1,2,1,2,base[1]);d.current(1,2,s*(ib-base[0]*(vc-ve)-base[1]*(vb-ve)));
  void de;d.voltage={p:0,n:2};d.meta={active:e.collector>1e-6,baseCurrent:s*ib,saturated:v-vc>.4};break;
 }
 case 'nmosdep':{
  const forward=d.diff(0,2)>=0,p=forward?0:2,n=forward?2:0,cut=Math.abs(c.value),beta=2*c.idss/(cut*cut),vds=d.diff(p,n),a=d.diff(1,n)+cut,linear=vds<a,current=(a>0?linear?beta*(a*vds-vds*vds/2):beta*a*a/2:0)+1e-10*vds,gd=(a>0&&linear?beta*(a-vds):0)+1e-10,gm=a>0?beta*(linear?vds:a):0;
  d.input(1,2,1e12);d.branch(p,n,gd);d.coupled(p,n,1,n,gm);d.current(p,n,current-gd*vds-gm*d.diff(1,n));if(c.bodyDiode!==1)d.diode(2,0,.7,.05);
  d.voltage={p:0,n:2};d.meta={region:a<=0?'cutoff':linear?'ohmic':'saturation',drainCurrent:forward?current:-current};break;
 }
 case 'triode':{
  const plate=(va,vg)=>{if(va<=0)return 0;const e=va/c.kp*softplus(c.kp*(1/c.value+vg/Math.sqrt(c.kvb+va*va)));return 2*e**c.exponent/c.kg1;},i=controlled(d,0,2,plate,PLATE_AND_GRID);
  controlled(d,1,2,gridCurrent,GRID);d.input(0,2,1e10);d.input(1,2,1e10);
  d.voltage={p:0,n:2};d.meta={plateCurrent:i,active:i>1e-6,dissipatedPower:Math.max(0,d.diff(0,2)*i)};break;
 }
 case 'pentode':{
  const drive=(vs,vg)=>vs<=0?0:(vs/c.kp*softplus(c.kp*(1/c.value+vg/vs)))**c.exponent,plate=(va,vg,vs)=>va<=0?0:2*drive(vs,vg)/c.kg1*Math.atan(va/c.kvb),screen=(vg,vs)=>{const e=vg+vs/c.value;return e>0?e**1.5/c.kg2:0;};
  const i=controlled(d,0,2,plate,PLATE),is=controlled(d,3,2,screen,SCREEN);
  controlled(d,1,2,gridCurrent,GRID);for(const k of [0,1,3])d.input(k,2,1e10);
  d.voltage={p:0,n:2};d.meta={plateCurrent:i,screenCurrent:is,active:i>1e-6,dissipatedPower:Math.max(0,d.diff(0,2)*i)};break;
 }
 case 'tubediode':{const i=controlled(d,0,1,v=>v>0?c.value*(v/10)**1.5:0,ACROSS);d.input(0,1,1e9);d.meta={plateCurrent:i,active:i>1e-6};break;}
 case 'relay2':buildRelay(c,d,false);return d.describe(dc?0:1);
 case 'relaylatch':buildRelay(c,d,true);return d.describe(dc?0:1);
 case 'ssr':{
  const i=d.diode(0,1,c.forwardVoltage,20),drive=dc?i:prior.input??i,on=prior.on?drive>c.value*.6:drive>=c.value;
  d.resistor(2,3,on?c.onResistance:1e9);d.next={input:i,on,soon:(on?i>c.value*.6:i>=c.value)!==on};d.voltage={p:2,n:3};d.currentPin=2;d.meta={active:on,inputCurrent:i};break;
 }
 case 'optotriac':{
  const i=d.diode(0,1,c.forwardVoltage,20),drive=dc?i:prior.input??i,across=!dc&&d.acceptedV?d.acceptedV[2]-d.acceptedV[3]:d.diff(2,3),lit=drive>=c.value&&(!c.zeroCross||Math.abs(across)<=c.inhibitVoltage),held=prior.on===true&&Math.abs(prior.current||0)>=c.holdingCurrent&&Math.sign(prior.current)===Math.sign(across||prior.current),on=held||lit;
  // Fired or not, current only starts once the voltage exceeds the drop in that direction.
  let current;if(on){const v=d.diff(2,3),side=Math.abs(v)>c.onVoltage?Math.sign(v):0;current=d.branch(2,3,side?.5:1e-6,side*c.onVoltage);}else current=d.branch(2,3,1e-9);
  d.next={input:i,on,current,soon:i>=c.value!==drive>=c.value};d.voltage={p:2,n:3};d.currentPin=2;d.meta={active:on&&Math.abs(current)>1e-5,inputCurrent:i};break;
 }
 case 'transformer2':{
  const h=dc?0:1/Math.max(1e-15,d.dt||1e-6),old=prior.currents||NONE,{M,G}=rememberAt(component,'windings',h,()=>{const L=[c.primaryInductance,c.primaryInductance/c.value**2,c.primaryInductance/c.ratio2**2],M=L.map((a,i)=>L.map((b,j)=>i===j?a:c.coupling*Math.sqrt(a*b)));return {M,G:inverse3(M.map((r,i)=>r.map((m,j)=>m*h+(i===j?c.windingResistance:0))))};});
  // What each winding keeps from the step before, and its current.
  for(let i=0;i<3;i++)kept[i]=h*(M[i][0]*old[0]+M[i][1]*old[1]+M[i][2]*old[2]);
  const v=[d.diff(0,1),d.diff(2,3),d.diff(4,5)],currents=[0,0,0];
  for(let i=0;i<3;i++){
   const r=G[i],memory=r[0]*kept[0]+r[1]*kept[1]+r[2]*kept[2];for(let j=0;j<3;j++)if(i===j)d.branch(2*i,2*i+1,r[j]);else d.coupled(2*i,2*i+1,2*j,2*j+1,r[j]);
   d.current(2*i,2*i+1,memory);currents[i]=memory+(r[0]*v[0]+r[1]*v[1]+r[2]*v[2]);
  }
  d.input(1,-1,1e12);d.input(3,-1,1e12);d.input(5,-1,1e12);if(d.brief){d.partial=true;return d.describe(1);}
  d.next={currents};d.voltage={p:2,n:3};d.currentPin=2;d.meta={primaryVoltage:v[0],secondaryVoltage:v[1],secondaryCurrent:currents[1],secondVoltage:v[2],dissipatedPower:c.windingResistance*currents.reduce((s,i)=>s+i*i,0)};return d.describe(1);
 }
 default:{ // isource
  const value=sourceWaveform(c,d.time||0,dc);d.input(0,1,1e12);d.current(0,1,value);d.meta={outputCurrent:value};return d.describe(2);
 }
 }
 return d.describe();
}
