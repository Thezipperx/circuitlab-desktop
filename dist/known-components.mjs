import {answer,complete} from './device-core.mjs';
const pin=(x,y,name)=>({x,y,name});
const chip=(left,right)=>[...left.map((n,i)=>pin(-60,(i-(left.length-1)/2)*20,n)),...right.map((n,i)=>pin(60,(i-(right.length-1)/2)*20,n))];
export const knownPins={
 cd4017:chip(['CLK','INHIBIT','RESET','VDD','VSS'],['Q0','Q1','Q2','Q3','Q4','Q5','Q6','Q7','Q8','Q9','CARRY']),
 hc595:chip(['SER','SRCLK','RCLK','SRCLR̅','OE̅','VCC','GND'],['QA','QB','QC','QD','QE','QF','QG','QH','QH′']),
 hc165:chip(['A','B','C','D','E','F','G','H','SER','CLK','INHIBIT','SH/LD̅','VCC','GND'],['QH','QH̅']),
 hc14:chip(['A','VCC','GND'],['Y']),
 lm317:[pin(-60,0,'IN'),pin(60,0,'OUT'),pin(0,60,'ADJ')],
 l293d:chip(['1A','2A','1,2EN','3A','4A','3,4EN','VCC1','VCC2','GND'],['1Y','2Y','3Y','4Y']),
 lm35:chip(['V+','GND'],['OUT']),
 uln2003:chip(['IN1','IN2','IN3','IN4','IN5','IN6','IN7','GND'],['OUT1','OUT2','OUT3','OUT4','OUT5','OUT6','OUT7','COM'])
};
const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12)=>({label,value,unit,min,max});
export const knownDefinitions={
 cd4017:{summary:'CD4017: diez salidas decodificadas, CARRY, RESET asíncrono y reloj inhibido. Avanza con CLK ascendente o INHIBIT descendente si CLK está alto. Alimentación explícita; no modela retardos ni tolerancias.',fields:{outputResistance:field('Resistencia de salida',250,'Ω'),quiescentCurrent:field('Consumo en reposo',.00001,'A',0)}},
 hc595:{summary:'74HC595: registro serie de 8 bits y latch de salida independientes. SRCLR activo bajo borra el registro serie; OE alto desconecta QA–QH. RCLK captura el registro anterior cuando coincide con SRCLK. QH′ permite encadenar.',fields:{outputResistance:field('Resistencia de salida',50,'Ω'),quiescentCurrent:field('Consumo en reposo',.00001,'A',0)}},
 hc165:{summary:'74HC165: carga paralela asíncrona activa en bajo y desplazamiento hacia QH por flanco ascendente de CLK OR INHIBIT. SER entra por A; QH y su complemento tienen salida finita y alimentación explícita.',fields:{outputResistance:field('Resistencia de salida',50,'Ω'),quiescentCurrent:field('Consumo en reposo',.00001,'A',0)}},
 hc14:{summary:'Una sección de las seis del 74HC14: inversor Schmitt con umbrales de subida y bajada proporcionales a VCC. Histéresis fija, salida finita, sin tiempos de propagación.',fields:{highThreshold:field('Umbral superior / VCC',.6,'',.01,.99),lowThreshold:field('Umbral inferior / VCC',.4,'',.01,.99),outputResistance:field('Resistencia de salida',50,'Ω'),quiescentCurrent:field('Consumo en reposo',.00001,'A',0)}},
 lm317:{summary:'LM317 de tres terminales: mantiene OUT−ADJ = VREF con resistencias externas de ajuste y corriente IADJ. Respeta dropout y corriente de entrada. Sin protección térmica ni limitación de corriente; ADJ no es GND.',fields:{dropout:field('Caída mínima',2,'V',0),outputResistance:field('Resistencia de salida (a 1,25 V)',.004,'Ω'),adjustCurrent:field('Corriente de ajuste',.00005,'A',0)}},
 l293d:{summary:'L293D: cuatro drivers agrupados en dos puentes H, dos enables y alimentación lógica y de motor separadas. Caídas saturadas, resistencia finita, diodos de protección y consumo. Sin PWM interno ni protección térmica.',fields:{outputResistance:field('Resistencia de salida',2,'Ω'),saturationVoltage:field('Caída de saturación por driver',1.2,'V',0),quiescentCurrent:field('Consumo lógico',.005,'A',0)}},
 lm35:{summary:'LM35: 10 mV/°C, rango 0–150 °C. Se limita por la alimentación y señala tensiones menores de 4 V como fuera de especificación; no predice la respuesta real en esa región. Modelo unipolar sin circuito externo para temperaturas negativas.',fields:{temperature:field('Temperatura',25,'°C',0,150),outputResistance:field('Resistencia de salida',.1,'Ω'),quiescentCurrent:field('Consumo en reposo a 5 V',.00006,'A',0)}},
 uln2003:{summary:'ULN2003: siete Darlington de colector abierto, entrada limitada por 2,7 kΩ y dos uniones BE simplificadas, ganancia de corriente finita y diodos hacia COM. COM va a la alimentación de la carga; salidas sólo absorben corriente.',fields:{inputResistance:field('Resistencia de entrada',2700,'Ω'),inputThreshold:field('Umbral de entrada Darlington',1.2,'V',0),currentGain:field('Ganancia de corriente',1000),onResistance:field('Resistencia de salida',2,'Ω'),saturationVoltage:field('Caída de saturación',.9,'V',0)}}
};
const spec=(type,name,category,value,unit)=>({type,name,category,value,unit,prefix:'U',symbol:'box',model:'dynamic'});
export const knownCatalog=[spec('cd4017','CD4017 · contador de décadas','Digitales',5,'V nominal'),spec('hc595','74HC595 · registro y latch','Digitales',5,'V nominal'),spec('hc165','74HC165 · registro paralelo/serie','Digitales',5,'V nominal'),spec('hc14','74HC14 · inversor Schmitt (1/6)','Digitales',5,'V nominal'),spec('lm317','LM317 · regulador ajustable','Analógicos',1.25,'V referencia'),spec('l293d','L293D · doble puente H','Control',5,'V lógico nominal'),spec('lm35','LM35 · sensor de temperatura','Analógicos',.01,'V/°C'),spec('uln2003','ULN2003 · siete drivers','Control',5,'V lógico nominal')];
export const knownLabels={cd4017:'4017',hc595:'74HC595',hc165:'74HC165',hc14:'74HC14 · 1/6',lm317:'LM317',l293d:'L293D',lm35:'LM35',uln2003:'ULN2003'};
const defaults=type=>Object.fromEntries(Object.entries(knownDefinitions[type].fields).map(([k,f])=>[k,f.value]));
// Finite Norton outputs stamp supply/output Jacobians. Supply return cancels the
// apparent output-reference current, preserving KCL and absorbed terminal power.
function controlled(d,out,ground,supply,target,gainPin=null,gain=0,resistance=d.c.outputResistance){
 const g=1/resistance,offset=target-(gainPin===null?0:gain*d.diff(gainPin,ground));
 d.branch(out,ground,g,offset);if(gainPin!==null&&gain)d.coupled(out,ground,gainPin,ground,-g*gain);
 if(d.under(out,ground,target)){d.current(supply,ground,g*offset);if(gainPin!==null&&gain)d.coupled(supply,ground,gainPin,ground,g*gain);d.coupled(supply,ground,out,ground,-g);}
}
const byte=value=>Number.isInteger(value)?value&255:0;
export function buildKnown(component,context){
 if(!Object.hasOwn(knownDefinitions,component.type))return null;
 const c=complete(component,defaults),d=answer(c,context),hold=!!context.holdSequential;let steady=0;
 // The levels of the inputs come from the solution frozen before this instant.
 const hi=(p,g,s)=>d.saw(s,g,0)&&d.sawRail(p,g,s,.5);
 const input=(ps,g)=>ps.forEach(p=>d.input(p,g));
 const digital=(p,g,s,bit,enabled=true)=>{
  if(!enabled||!d.over(s,g,0)){d.input(p,g);return;}
  const G=1/c.outputResistance;d.branch(p,g,G);
  if(bit){d.coupled(p,g,s,g,-G);if(d.underRail(p,g,s,1)){d.coupled(s,g,s,g,G);d.coupled(s,g,p,g,-G);}}
  else if(d.under(p,g,0))d.coupled(s,g,p,g,-G);
 };
 const consume=(s,g,powered)=>{d.input(s,g);d.consume(s,g,c.quiescentCurrent||0,powered);};
 const edge=(key,level,powered)=>{d.next[key]=hold?d.prior[key]:level;return !hold&&!d.dc&&powered&&d.prior.powered!==false&&d.prior[key]===false&&level;};
 switch(c.type){
 case 'cd4017':{
  const s=3,g=4,powered=d.saw(s,g,0),clock=hi(0,g,s),inhibit=hi(1,g,s),reset=hi(2,g,s);steady=2;input([0,1,2],g);consume(s,g,powered);
  const rising=edge('clock',clock,powered),falling=!hold&&!d.dc&&powered&&d.prior.powered!==false&&d.prior.inhibit===true&&!inhibit;d.next.inhibit=hold?d.prior.inhibit:inhibit;if(!hold)d.next.powered=powered;
  let count=Number.isInteger(d.prior.count)?((d.prior.count%10)+10)%10:0;if(!hold){if(!powered||reset)count=0;else if((rising&&!inhibit)||(falling&&clock))count=(count+1)%10;}d.next.count=count;
  for(let i=0;i<10;i++)digital(5+i,g,s,powered&&i===count);digital(15,g,s,powered&&count<5);d.voltage={p:5,n:g};d.currentPin=s;d.meta={powered,count,clock,inhibit,reset,carry:powered&&count<5,implicitSupply:false};break;
 }
 case 'hc595':{
  const s=5,g=6,powered=d.saw(s,g,0);steady=2;input([0,1,2,3,4],g);consume(s,g,powered);
  const shiftEdge=edge('clock',hi(1,g,s),powered),latchEdge=edge('latchClock',hi(2,g,s),powered);if(!hold)d.next.powered=powered;let shift=byte(d.prior.shift),latched=byte(d.prior.latched);
  if(!hold){if(!powered){shift=0;latched=0;}else {if(latchEdge)latched=shift;if(!hi(3,g,s))shift=0;else if(shiftEdge)shift=((shift<<1)|(hi(0,g,s)?1:0))&255;}}
  d.next.shift=shift;d.next.latched=latched;const enabled=powered&&!hi(4,g,s);for(let i=0;i<8;i++)digital(7+i,g,s,!!(latched&(1<<i)),enabled);digital(15,g,s,!!(shift&128),powered);d.voltage={p:7,n:g};d.currentPin=s;d.meta={powered,code:latched,shift,latched,enabled,implicitSupply:false};break;
 }
 case 'hc165':{
  const s=12,g=13,powered=d.saw(s,g,0);steady=2;input(Array.from({length:12},(_,i)=>i),g);consume(s,g,powered);const combined=hi(9,g,s)||hi(10,g,s),rising=edge('clock',combined,powered);if(!hold)d.next.powered=powered;let shift=byte(d.prior.shift);
  if(!hold){if(!powered)shift=0;else if(!hi(11,g,s))shift=Array.from({length:8},(_,i)=>hi(i,g,s)?1<<i:0).reduce((a,b)=>a+b,0);else if(rising)shift=((shift<<1)|(hi(8,g,s)?1:0))&255;}
  d.next.shift=shift;digital(14,g,s,!!(shift&128),powered);digital(15,g,s,!(shift&128),powered);d.voltage={p:14,n:g};d.currentPin=s;d.meta={powered,shift,code:shift,clock:combined,parallelLoad:!hi(11,g,s),implicitSupply:false};break;
 }
 case 'hc14':{
  const s=1,g=2,frozen=d.sampleV,v=frozen||d.v,sg=i=>v[i]||0,rail=Math.max(0,sg(s)-sg(g)),powered=d.saw(s,g,0);if(frozen||hold)steady=frozen?2:1;input([0],g);consume(s,g,powered);let high=d.prior.high===undefined?true:!!d.prior.high;const value=sg(0)-sg(g);
  // Evaluate hysteresis against the frozen pre-switch solution. Otherwise
  // feedback through an RC network can undo the switching decision during
  // Newton while the prior state still belongs to the previous sample.
  const tolerance=8*Number.EPSILON*Math.max(rail,Math.abs(sg(0)),Math.abs(sg(g)));if(!hold){if(!powered)high=false;else if(value>=rail*c.highThreshold-tolerance)high=false;else if(value<=rail*c.lowThreshold+tolerance)high=true;d.next.high=high;}digital(3,g,s,high,powered);d.voltage={p:3,n:g};d.currentPin=s;d.meta={powered,active:high,lowerThreshold:rail*c.lowThreshold,upperThreshold:rail*c.highThreshold,implicitSupply:false};break;
 }
 case 'lm317':{
  const drop=Math.max(0,d.diff(0,2)-c.dropout),target=Math.min(c.value,drop),limited=d.decide(()=>Math.max(0,d.diff(0,2)-c.dropout)<c.value);if(!limited)steady=2;
  controlled(d,1,2,0,target,limited&&drop>0?0:null,limited&&drop>0?1:0);const adjustment=c.adjustCurrent*target/c.value;if(limited&&target>0){d.branch(0,2,c.adjustCurrent/c.value,c.dropout);}else if(adjustment>0)d.current(0,2,adjustment);d.voltage={p:1,n:2};d.currentPin=0;d.show=()=>({regulated:!limited,adjustVoltage:d.at(2),inputVoltage:d.at(0),outputVoltage:d.at(1),referenceVoltage:d.diff(1,2),adjustCurrent:adjustment,implicitSupply:false});break;
 }
 case 'lm35':{
  const s=0,g=1,rail=Math.max(0,d.diff(s,g)),powered=rail>0;d.input(s,g);if(c.quiescentCurrent>0)d.resistor(s,g,5/c.quiescentCurrent);const requested=c.value*c.temperature,target=Math.min(requested,Math.max(0,rail-.2)),clipped=target<requested&&target>0;
  controlled(d,2,g,s,target,clipped?s:null,clipped?1:0);d.voltage={p:2,n:g};d.currentPin=s;d.meta={powered,supplyValid:rail>=4,temperature:c.temperature,outputVoltage:d.diff(2,g),implicitSupply:false};break;
 }
 case 'l293d':{
  const g=8,s=7,logic=6,rail=Math.max(0,d.diff(s,g)),v=d.sampleV||d.v,logicRail=Math.max(0,(v[logic]||0)-(v[g]||0)),powered=logicRail>0&&rail>0;input([0,1,2,3,4,5],g);d.input(logic,g);if(c.quiescentCurrent>0)d.resistor(logic,g,5/c.quiescentCurrent);d.input(s,g);const enables=[powered&&hi(2,g,logic),powered&&hi(5,g,logic)],saturation=Math.min(c.saturationVoltage,rail/2);
  for(let i=0;i<4;i++){const out=9+i,bit=hi(i<2?i:i+1,g,logic),enabled=enables[i<2?0:1];if(enabled){const target=bit?rail-saturation:saturation,gain=rail<2*c.saturationVoltage?.5:bit?1:0;controlled(d,out,g,s,target,gain?s:null,gain);}else d.input(out,g);d.diode(g,out,.7,.5);d.diode(out,s,.7,.5);}
  d.voltage={p:9,n:10};d.currentPin=s;d.meta={powered,supplyValid:logicRail>=4.5&&rail>=4.5,enables,motorVoltage:rail,implicitSupply:false};break;
 }
 case 'uln2003':{
  const g=7,com=15,active=[],collectorCurrents=[];for(let i=0;i<7;i++){const base=d.diode(i,g,c.inputThreshold,c.inputResistance),out=8+i,on=d.diff(i,g)>c.inputThreshold,limit=on?Math.max(0,base)*c.currentGain:0,available=Math.max(0,(d.diff(out,g)-c.saturationVoltage)/c.onResistance);active.push(on);
   // Linearize the smooth collector law, including the input-current
   // derivative. A secant conductance converges arbitrarily slowly when
   // beta*IB approaches the current demanded by the load. The accepted law
   // remains passive; this Jacobian is only a Newton iteration aid.
   if(on&&available>0){const sum=limit+available,current=available*limit/sum,go=(limit/sum)**2/c.onResistance,gi=(available/sum)**2*c.currentGain/c.inputResistance;d.branch(out,g,go,c.saturationVoltage);d.coupled(out,g,i,g,gi);d.current(out,g,current-go*(d.diff(out,g)-c.saturationVoltage)-gi*d.diff(i,g));collectorCurrents.push(current);}
   else {d.input(out,g,1e10);collectorCurrents.push(0);}d.diode(out,com,.7,.5);
  }d.voltage={p:8,n:g};d.currentPin=8;if(d.brief){d.partial=true;break;}d.meta={active:active.some(Boolean),channels:active,collectorCurrents,implicitSupply:false};break;
 }
 }
 return d.describe(steady);
}
