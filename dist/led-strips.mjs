import {answer,remember} from './device-core.mjs';

const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false)=>({label,value,unit,min,max,integer});
const CELL_NS=1250,PRE_NS=300000,TAIL_NS=1250,TOL=2e-9;
const types=new Set(['rgbstrip','ws2812','ws2811','wscontroller']);
// Profiles are tied to explicit Worldsemi datasheets, not all similarly named IC revisions.
export const wsProfiles={
 ws2812:{order:[1,0,2],bitOrder:'GRB · MSB',reset:.0003,high:[300,650],highBounds:[[220,380],[580,1000]],lowBounds:[[580,1000],[580,1000]],low:.7,highLevel:2.7},
 ws2811:{order:[0,1,2],bitOrder:'RGB · MSB',reset:.00005,high:[250,600],highBounds:[[175,325],[525,675]],lowBounds:[[925,1075],[575,725]],low:1.5,highLevel:3.5}
};
export const stripSignalBounds=c=>wsProfiles[c.type==='ws2811'?'ws2811':'ws2812'];
const txProfile=c=>wsProfiles[c.protocol===1?'ws2811':'ws2812'];
const blackCache=new Map(),colorCache=new Map();
const black=count=>{if(!blackCache.has(count))blackCache.set(count,Object.freeze(Array.from({length:count},()=>Object.freeze([0,0,0]))));return blackCache.get(count);};
export const stripDefinitions={
 rgbstrip:{summary:'Tira RGB de ánodo común de 12 V. Cada grupo cortable contiene tres LEDs y una resistencia por color. Los retornos R/G/B se controlan eléctricamente; requiere un driver para PWM. Longitud editable en múltiplos de tres. No modela las pérdidas distribuidas del cobre ni óptica.',fields:{ledCount:field('Cantidad de LEDs (múltiplo de 3)',12,'LEDs',3,300,true),redForwardVoltage:field('Umbral rojo por LED',2,'V'),greenForwardVoltage:field('Umbral verde por LED',3,'V'),blueForwardVoltage:field('Umbral azul por LED',3,'V'),redResistance:field('Resistencia roja por grupo',300,'Ω'),greenResistance:field('Resistencia verde por grupo',150,'Ω'),blueResistance:field('Resistencia azul por grupo',150,'Ω')}},
 ws2812:{summary:'Tira direccionable WS2812B V5 de 5 V. Recibe palabras GRB/MSB por DIN, conserva colores hasta un reset LOW de 300 µs y regenera la cola por DOUT. A 5 V usa 12 mA por canal y 0,6 mA por píxel en reposo; consumo y brillo caen suavemente con la alimentación. El transmisor WS resuelve los flancos entre muestras. No emula PWM interno, cobre ni óptica.',fields:{ledCount:field('Cantidad de píxeles',12,'píxeles',1,120,true),channelCurrent:field('Corriente nominal por canal',.012,'A'),quiescentCurrent:field('Reposo por píxel',.0006,'A',0),inputResistance:field('Resistencia de entrada DIN',5e6,'Ω'),outputResistance:field('Resistencia de salida DOUT',25,'Ω')}},
 ws2811:{summary:'Tira WS2811 clásica de 12 V, alta velocidad: cada píxel controla tres LEDs físicos del mismo color. Cantidad editable en múltiplos de tres. DIN usa lógica de 5 V, palabras RGB/MSB, HIGH de 0,25/0,60 µs y reset LOW de 50 µs; DOUT regenera la cola a 5 V. Modelo de corriente constante: 18,5 mA por canal y píxel, caída de brillo por falta de tensión; reposo de 1 mA configurable como estimación. Margen nominal de la tira: 9–13,2 V. No emula PWM interno, regulación detallada, cobre ni óptica.',fields:{ledCount:field('Cantidad de LEDs (múltiplo de 3)',36,'LEDs',3,360,true),channelCurrent:field('Corriente por canal y píxel',.0185,'A'),quiescentCurrent:field('Reposo estimado por píxel',.001,'A',0),inputResistance:field('Resistencia de entrada DIN',5e6,'Ω'),outputResistance:field('Resistencia de salida DOUT',25,'Ω')}},
 wscontroller:{summary:'Transmisor WS alimentado a 5 V. Genera datos de 800 kbit/s con perfil WS2812B V5 (GRB; HIGH 0,30/0,65 µs) o WS2811 clásico (RGB; HIGH 0,25/0,60 µs), MSB primero y reset LOW de 300 µs compatible con ambos. Los patrones controlan los bytes transmitidos; la tira sólo responde a su DIN, alimentación y masa. No es una placa comercial ni una biblioteca Arduino.',fields:{ledCount:field('Píxeles transmitidos',12,'píxeles',1,120,true),protocol:field('Protocolo (0 WS2812B, 1 WS2811)',0,'',0,1,true),pattern:field('Patrón (0 fijo, 1 barrido, 2 arcoíris)',1,'',0,2,true),red:field('Rojo',255,'',0,255,true),green:field('Verde',0,'',0,255,true),blue:field('Azul',0,'',0,255,true),frameInterval:field('Intervalo entre tramas',.1,'s',.001,10),outputResistance:field('Resistencia de salida DATA',25,'Ω'),quiescentCurrent:field('Consumo en reposo',.001,'A',0)}}
};
export const stripCatalog=[
 {type:'rgbstrip',name:'Tira LED RGB · 12 V',category:'Semiconductores',symbol:'box',value:12,unit:'V nominal',prefix:'LS',model:'dynamic'},
 {type:'ws2812',name:'Tira WS2812B V5 · direccionable',category:'Semiconductores',symbol:'box',value:5,unit:'V nominal',prefix:'LS',model:'dynamic'},
 {type:'ws2811',name:'Tira WS2811 · 12 V · 3 LEDs/píxel',category:'Semiconductores',symbol:'box',value:12,unit:'V nominal',prefix:'LS',model:'dynamic'},
 {type:'wscontroller',name:'Transmisor WS',category:'Control',symbol:'box',value:5,unit:'V nominal',prefix:'TX',model:'dynamic'}
];
const pin=(x,y,name)=>({x,y,name});
export const stripPins={rgbstrip:[pin(-60,-30,'V+'),pin(-60,-10,'R'),pin(-60,10,'G'),pin(-60,30,'B')],ws2812:[pin(-60,-30,'VDD'),pin(-60,-10,'DIN'),pin(-60,30,'GND'),pin(60,-10,'DOUT')],ws2811:[pin(-60,-30,'12V'),pin(-60,-10,'DIN'),pin(-60,30,'GND'),pin(60,-10,'DOUT')],wscontroller:[pin(-60,-20,'VDD'),pin(-60,20,'GND'),pin(60,0,'DATA')]};
const defaultParameters=Object.fromEntries(Object.entries(stripDefinitions).map(([type,d])=>[type,Object.fromEntries(Object.entries(d.fields).map(([key,f])=>[key,f.value]))]));
const defaults=type=>defaultParameters[type]||{};
export function validateStripParameters(c){
 if(!types.has(c.type))return;
 const p={value:['rgbstrip','ws2811'].includes(c.type)?12:5,...defaults(c.type),...c};
 if(!Number.isFinite(p.value)||p.value<=0||p.value>1e12)throw Error('La tensión nominal debe ser positiva y finita.');
 for(const [key,f]of Object.entries(stripDefinitions[c.type].fields)){const v=p[key];if(!Number.isFinite(v)||v<f.min||v>f.max||(f.integer&&!Number.isInteger(v)))throw Error(`${f.label}: parámetro inválido.`);}
 if(['rgbstrip','ws2811'].includes(c.type)&&p.ledCount%3)throw Error('La tira se corta en grupos de tres LEDs.');
 if(c.type==='wscontroller'&&Math.round(p.frameInterval*1e9)<PRE_NS+p.ledCount*24*CELL_NS+PRE_NS)throw Error('El intervalo debe incluir los datos y los dos resets LOW de la trama.');
}
const sampled=(d,p,n)=>{const v=d.holdSequential?(d.acceptedV||d.v):(d.sampleV||d.v);return (v[p]||0)-(v[n]||0);};
function driver(d,pin,supply,ground,level,enabled,resistance){if(!enabled){d.input(pin,ground);return;}d.resistor(pin,level?supply:ground,resistance);}

function rgb(d){
 const {c}=d,count=c.ledCount,groups=count/3,currents=[d.diode(0,1,3*c.redForwardVoltage,c.redResistance/groups),d.diode(0,2,3*c.greenForwardVoltage,c.greenResistance/groups),d.diode(0,3,3*c.blueForwardVoltage,c.blueResistance/groups)];
 d.voltage={p:0,n:1};d.currentPin=0;if(d.brief){d.partial=true;return;}
 d.show=()=>{const channelCurrents=currents.map(i=>Math.max(0,i)),brightness=currents.map(i=>Math.max(0,Math.min(1,i/(groups*.02)))),color=brightness.map(level=>Math.round(255*level));return {ledCount:count,segments:groups,pixelColors:Array.from({length:count},()=>color.slice()),channelCurrents,totalCurrent:channelCurrents.reduce((a,b)=>a+b,0),brightness,powered:channelCurrents.some(i=>i>1e-9),active:brightness.some(Boolean),nominalVoltage:12,lengthMeters:count/60};};
}
function wheel(position){const p=position%256;if(p<85)return [255-p*3,p*3,0];if(p<170)return [0,255-(p-85)*3,(p-85)*3];return [(p-170)*3,0,255-(p-170)*3];}
function controllerPixel(c,frame,index){const p={...defaults('wscontroller'),...c},color=[p.red,p.green,p.blue];return p.pattern===1?(index===frame%p.ledCount?color:[0,0,0]):p.pattern===2?wheel((Math.floor(index*256/p.ledCount)+frame*8)%256):color;}
export function controllerPixelColors(c,frame=0){
 const p={...defaults('wscontroller'),...c},phase=p.pattern===1?frame%p.ledCount:p.pattern===2?frame%32:0,key=[p.ledCount,p.pattern,p.red,p.green,p.blue,phase].join(':');
 if(!colorCache.has(key)){colorCache.set(key,Object.freeze(Array.from({length:p.ledCount},(_,i)=>Object.freeze(controllerPixel(p,phase,i)))));if(colorCache.size>64)colorCache.delete(colorCache.keys().next().value);}return colorCache.get(key);
}
const ns=time=>Math.round(time*1e9);
function sourcePosition(c,prior,time){
 const origin=prior.origin??0,elapsed=ns(time)-ns(origin),period=ns(c.frameInterval??.1),frame=Math.max(0,Math.floor(elapsed/period)),phase=elapsed-frame*period,bit=Math.floor((phase-PRE_NS)/CELL_NS),count=c.ledCount??12;
 return {origin,elapsed,period,frame,phase,bit,active:elapsed>=0&&phase>=PRE_NS&&bit>=0&&bit<count*24};
}
function sourceBit(c,frame,bit){const pixel=Math.floor(bit/24),channel=txProfile(c).order[Math.floor(bit%24/8)];return controllerPixel(c,frame,pixel)[channel]>>(7-bit%8)&1;}
export function controllerDataLevel(c,prior,time){const q=sourcePosition(c,prior,time);return q.active&&(q.phase-PRE_NS-q.bit*CELL_NS)<txProfile(c).high[sourceBit(c,q.frame,q.bit)];}
export function protocolFrameActive(c,prior={},time){if(c.type!=='wscontroller'||prior.powered===false)return false;const q=sourcePosition(c,prior,time);return q.elapsed>=0&&q.phase>=PRE_NS&&q.phase<PRE_NS+(c.ledCount??12)*24*CELL_NS+TAIL_NS;}
export function nextProtocolEventTime(c,prior={},after,dc=false){
 if(dc||!Number.isFinite(after))return Infinity;
 if(c.type==='wscontroller'){
  const q=sourcePosition(c,prior,after);let deadline;
  if(q.elapsed<0||q.phase<PRE_NS)deadline=ns(q.origin)+q.frame*q.period+PRE_NS;
  else if(q.active){const start=ns(q.origin)+q.frame*q.period+PRE_NS+q.bit*CELL_NS,fall=start+txProfile(c).high[sourceBit(c,q.frame,q.bit)];deadline=ns(after)<fall?fall:q.bit<(c.ledCount??12)*24-1?start+CELL_NS:ns(q.origin)+(q.frame+1)*q.period+PRE_NS;}
  else deadline=ns(q.origin)+(q.frame+1)*q.period+PRE_NS;
  const next=deadline/1e9;return next>after?next:next+1e-9;
 }
 if(['ws2812','ws2811'].includes(c.type)&&prior.powered&&prior.lastLevel===false&&!prior.resetLatched&&Number.isFinite(prior.lowSince)){const next=prior.lowSince+stripSignalBounds(c).reset;return next>after?next:after+1e-9;}
 return Infinity;
}
function controller(d){
 const c=d.c,rail=d.diff(0,1),identity=[c.ledCount,c.protocol,c.pattern,c.red,c.green,c.blue,c.frameInterval].join(':'),old=d.prior,changed=old.identity!==undefined&&old.identity!==identity;
 const powered=d.holdSequential?old.powered===true:sampled(d,0,1)>c.value*.5;
 let origin=changed?d.time:old.origin??0;if(!d.holdSequential&&powered&&old.powered===false&&old.everPowered)origin=d.time;
 const state={kind:'wscontroller',identity,origin,powered,everPowered:old.everPowered||powered};
 const level=!d.dc&&powered&&controllerDataLevel(c,state,d.time),q=sourcePosition(c,state,d.time);
 d.branch(0,1,rail>0?c.quiescentCurrent/c.value:1e-9);driver(d,2,0,1,level,powered,c.outputResistance);
 d.next=state;d.voltage={p:0,n:1};d.currentPin=0;
 d.meta={powered,supplyVoltage:rail,ledCount:c.ledCount,protocol:c.protocol,pattern:c.pattern,frameIndex:q.frame,dataLevel:level,txPixelColors:controllerPixelColors(c,q.frame),frameInterval:c.frameInterval,bitOrder:txProfile(c).bitOrder,dcProtocolStopped:!!d.dc,warnings:d.dc?['El transmisor WS envía datos sólo en Transitorio.']:[]};
}
function freshReceiver(count,everPowered=false,kind='ws2812'){return {kind,ledCount:count,powered:false,everPowered,lastLevel:null,lastBit:null,lowSince:null,highSince:null,indeterminateSince:null,resetLatched:false,synced:false,pendingBits:'',bitsReceived:0,latchedPixelColors:black(count),frames:0,frameValid:false,receivedPixels:0,error:null,frameInvalid:false,lastFrameTime:null};}
function closeReset(s,time,profile){
 const complete=Math.floor(s.pendingBits.length/24),partial=s.pendingBits.length%24;
 if(s.synced&&(s.pendingBits.length||s.frameInvalid)){
  if(s.frameInvalid||partial){s.frameValid=false;s.error=s.error||'La trama terminó con una palabra de color incompleta.';}
  else {s.latchedPixelColors=s.latchedPixelColors.slice();for(let i=0;i<complete;i++){const bytes=[0,0,0],pixel=[0,0,0];for(let j=0;j<24;j++)bytes[Math.floor(j/8)]=(bytes[Math.floor(j/8)]<<1)|Number(s.pendingBits[i*24+j]);profile.order.forEach((channel,j)=>pixel[channel]=bytes[j]);s.latchedPixelColors[i]=pixel;}s.frames++;s.frameValid=true;s.receivedPixels=complete;s.lastFrameTime=time;s.error=null;}
 }
 s.pendingBits='';s.bitsReceived=0;s.frameInvalid=false;s.resetLatched=true;s.synced=true;s.highSince=null;
}
function receiver(d,context){
 const c=d.c,ws1=c.type==='ws2811',count=ws1?c.ledCount/3:c.ledCount,profile=stripSignalBounds(c),name=ws1?'WS2811':'WS2812B',rail=d.diff(0,2),prior=d.prior.kind===c.type&&d.prior.ledCount===count?d.prior:freshReceiver(count,d.prior.everPowered===true,c.type),s=d.holdSequential||d.dc?prior:{...prior},input=sampled(d,1,2),power=sampled(d,0,2)>=(ws1?4.5:3.7),level=input>=profile.highLevel?true:input<=profile.low?false:null;
 if(!d.holdSequential&&!d.dc){
  if(!power){if(s.powered||s.lastLevel!==null||s.frames)Object.assign(s,freshReceiver(count,s.everPowered,c.type));}
  else {
   if(!s.powered){const first=!s.everPowered;Object.assign(s,freshReceiver(count,true,c.type));s.powered=true;s.lastLevel=level;if(level===false)s.lowSince=first?0:d.time;else if(level===true)s.error='DIN arrancó HIGH; esperá un reset LOW antes de la trama.';}
   s.powered=true;s.everPowered=true;s.indeterminateSince=level===null?(s.indeterminateSince??d.time):null;
   if(s.lastLevel===false&&s.lowSince!==null&&!s.resetLatched&&d.time-s.lowSince>=profile.reset-TOL)closeReset(s,d.time,profile);
   if(input<-(ws1?.5:.3)||input>Math.max(0,ws1?Math.min(5,sampled(d,0,2)):sampled(d,0,2))+(ws1?.5:.7)){s.frameInvalid=true;s.error=`DIN está fuera del rango de entrada del ${name}.`;}
   if(level!==null&&s.lastLevel!==level){
    if(level){
     if(s.lastLevel===false&&!s.resetLatched&&s.bitsReceived>0){const low=d.time-s.lowSince,[min,max]=profile.lowBounds[s.lastBit??0];if(low<min*1e-9-TOL||low>max*1e-9+TOL){s.frameInvalid=true;s.error=`Pulso LOW fuera de temporización ${name}.`;}}
     s.lastLevel=true;s.highSince=d.time;s.lowSince=null;s.resetLatched=false;
     if(!s.synced){s.frameInvalid=true;s.error=`Falta un reset LOW de ${profile.reset*1e6} µs antes de la trama.`;}
    }else {
     if(s.lastLevel===true&&s.highSince!==null&&s.synced){const width=d.time-s.highSince,bit=profile.highBounds.findIndex(([min,max])=>width>=min*1e-9-TOL&&width<=max*1e-9+TOL);if(bit<0){s.frameInvalid=true;s.error=`Pulso HIGH fuera de temporización ${name}.`;}else{s.lastBit=bit;s.bitsReceived=Math.min(1e9,s.bitsReceived+1);if(s.pendingBits.length<count*24)s.pendingBits+=bit;}}
     s.lastLevel=false;s.lowSince=d.time;s.highSince=null;s.resetLatched=false;
    }
   }
  }
 }
 const active=s.powered&&!d.dc,latched=active?s.latchedPixelColors:black(count),scale=Math.max(0,Math.min(1,rail/5)),channelScale=[0,1,2].map(channel=>ws1?Math.max(0,Math.min(1,(rail-(channel===0?6:9))/.5)):scale),nominalChannels=[0,1,2].map(channel=>latched.reduce((sum,pixel)=>sum+pixel[channel]/255*c.channelCurrent,0)),idle=count*c.quiescentCurrent,channelCurrents=nominalChannels.map((i,j)=>i*channelScale[j]),actualIdle=idle*scale,total=actualIdle+channelCurrents.reduce((a,b)=>a+b,0);
 if(ws1&&rail>=0)d.current(0,2,total);else if(rail>5)d.current(0,2,idle+nominalChannels.reduce((a,b)=>a+b,0));else if(rail>=0)d.branch(0,2,(idle+nominalChannels.reduce((a,b)=>a+b,0))/5);else d.input(0,2);
 d.input(1,2,c.inputResistance);
 // The regenerated tail is combinational. Sampling memory separately permits
 // cascaded strips to see the same pre-event network, independent of array order.
 const forward=active&&prior.bitsReceived>=count*24,din=d.diff(1,2),out=din>=profile.highLevel?true:din<=profile.low?false:prior.lastLevel===true;
 if(ws1&&forward&&out)d.branch(3,0,1/c.outputResistance,Math.min(5,Math.max(0,rail))-rail);else driver(d,3,0,2,out,forward,c.outputResistance);
 d.next=s;d.voltage={p:0,n:2};d.currentPin=0;
 const supplyRange=ws1?'9–13,2 V':'3,7–5,3 V',supplyValid=rail>=(ws1?9:3.7)&&rail<=(ws1?13.2:5.3),warnings=[];if(!d.dc&&!context.protocolEvents&&d.dt>1e-7)warnings.push(`${name}: para datos externos usá pasos de 100 ns o menos; el transmisor WS conserva sus flancos entre muestras.`);if(level===null&&(d.dc||d.time-(s.indeterminateSince??d.time)>=1e-7-TOL))warnings.push(`DIN está entre ${profile.low.toLocaleString('es')} y ${profile.highLevel.toLocaleString('es')} V: nivel indeterminado.`);if(active&&!supplyValid)warnings.push(`Alimentación ${name} fuera de ${supplyRange}${ws1?' (margen de la tira)':''}.`);if(d.dc)warnings.push('La recepción WS sólo avanza en Transitorio.');
 const pixelColors=latched.map(pixel=>pixel.map((value,j)=>Math.round(value*channelScale[j])));
 d.meta={powered:d.dc?rail>=(ws1?4.5:3.7):active,supplyValid,supplyRange,supplyVoltage:rail,ledCount:c.ledCount,pixelCount:count,pixelColors:ws1?pixelColors.flatMap(pixel=>[pixel,pixel,pixel]):pixelColors,latchedPixelColors:s.latchedPixelColors,channelCurrents,idleCurrent:actualIdle,totalCurrent:total,frames:s.frames,bitsReceived:s.bitsReceived,receivedPixels:s.receivedPixels,frameValid:s.frameValid,lastFrameTime:s.lastFrameTime,protocolError:s.error,dataLevel:level,doutEnabled:forward,bitOrder:profile.bitOrder,dcProtocolStopped:!!d.dc,warnings};
}
const parametersOf=c=>remember(c,'strip',()=>{validateStripParameters(c);return {value:['rgbstrip','ws2811'].includes(c.type)?12:5,...defaults(c.type),...c};});
export function buildLedStrip(c,context){if(!types.has(c.type))return null;const d=answer(parametersOf(c),context);if(c.type==='rgbstrip')rgb(d);else if(c.type==='wscontroller')controller(d);else receiver(d,context);return d.describe();}
