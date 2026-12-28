// Switching regulators, converter modules, charge pumps, and amplifiers with their supply:
// instrumentation, current sense and audio.
import {answer,complete,floored} from './device-core.mjs';
import {controllerSwitching,controllerFrequency,controllerEdges} from './converter-control.mjs';

const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false,options=null)=>({label,value,unit,min,max,integer,...(options?{options}:{})});
const pin=(x,y,name)=>({x,y,name});
const chip=(left,right)=>[...left.map((name,i)=>pin(-60,(i-(left.length-1)/2)*20,name)),...right.map((name,i)=>pin(60,(i-(right.length-1)/2)*20,name))];
const switching=(frequency,amps)=>({frequency:field('Frecuencia de conmutación',frequency,'Hz',10,1e7),maxCurrent:field('Límite de corriente de la llave',amps,'A'),switchResistance:field('Resistencia de la llave',.1,'Ω'),softStart:field('Arranque suave',.001,'s'),quiescentCurrent:field('Consumo en reposo',.003,'A',0),activeLow:field('Habilitación activa en bajo',0,'',0,1,true,['No','Sí'])});
export const powerDefinitions={
 buckreg:{summary:'Regulador reductor conmutado (LM2596, MP1584): la llave entre VIN y SW se modula para mantener FB en la tensión del valor. Necesita inductor, capacitor de salida y, si no es sincrónico, un diodo de recuperación. Para una versión de salida fija, conectá FB a la salida y poné esa tensión. El punto de operación usa el promedio de cada ciclo.',fields:{...switching(150000,3),synchronous:field('Rectificación sincrónica',0,'',0,1,true,['No','Sí'])}},
 boostreg:{summary:'Regulador elevador conmutado (MT3608, XL6009): la llave entre SW y GND se modula para mantener FB en la tensión del valor. Necesita inductor, diodo y capacitor de salida. Usá el análisis transitorio: el punto de operación lo muestra sin conmutar.',fields:switching(400000,4)},
 dcdc:{summary:'Módulo conversor DC-DC regulado y aislado. La potencia de entrada es la de salida dividida por el rendimiento. Para uno sin aislar, uní VIN− con VOUT−. Sin ondulación de conmutación.',fields:{minimumInput:field('Entrada mínima',4.5,'V'),maxCurrent:field('Corriente máxima de salida',1,'A'),efficiency:field('Rendimiento',.85,'',.05,1),outputResistance:field('Resistencia de salida',.02,'Ω'),quiescentCurrent:field('Consumo en vacío',.005,'A',0)}},
 acdc:{summary:'Fuente de alimentación AC-DC regulada y aislada. Arranca cuando la tensión eficaz de red supera la mínima y toma una corriente proporcional a la tensión, como una fuente con corrección de factor de potencia.',fields:{minimumInput:field('Entrada mínima eficaz',85,'V'),maxCurrent:field('Corriente máxima de salida',1,'A'),efficiency:field('Rendimiento',.8,'',.05,1),outputResistance:field('Resistencia de salida',.02,'Ω')}},
 chargepump:{summary:'Inversor de tensión por capacitor conmutado (ICL7660, MAX1044): entrega −V+ en VOUT con un capacitor entre CAP+ y CAP−, y otro en la salida. Valor: frecuencia de conmutación.',fields:{switchResistance:field('Resistencia de cada llave',12,'Ω'),quiescentCurrent:field('Consumo en reposo',.0001,'A',0)}},
 inampsupply:{summary:'Amplificador de instrumentación con alimentación. Salida = REF + (IN+ − IN−)·(ganancia propia + Rg interna / RG). Sin RG queda la ganancia propia, del valor. También sirve como medidor de corriente (INA180): la entrada puede superar V+.',fields:{gainResistor:field('Resistencia interna de ganancia',49400,'Ω'),highHeadroom:field('Margen a V+',1,'V',0,50),lowHeadroom:field('Margen a V−',1,'V',0,50),outputResistance:field('Resistencia de salida',10,'Ω'),quiescentCurrent:field('Consumo en reposo',.001,'A',0)}},
 audioamp:{summary:'Amplificador de audio LM386: ganancia 20, o 200 con un capacitor entre G1 y G8. La salida descansa en la mitad de la alimentación, por eso el altavoz va con un capacitor en serie. Sin límite de banda.',fields:{highHeadroom:field('Margen a VS',.8,'V',0,50),lowHeadroom:field('Margen a GND',.4,'V',0,50),outputResistance:field('Resistencia de salida',.4,'Ω'),quiescentCurrent:field('Consumo en reposo',.004,'A',0)}},
};
export const powerPins={
 buckreg:chip(['VIN','EN','GND'],['SW','FB']),boostreg:chip(['VIN','EN','GND'],['SW','FB']),
 dcdc:chip(['VIN+','VIN−'],['VOUT+','VOUT−']),acdc:chip(['L','N'],['V+','V−']),
 chargepump:chip(['V+','CAP+','CAP−','GND'],['VOUT']),
 inampsupply:chip(['IN+','IN−','RG1','RG2'],['V+','V−','REF','OUT']),
 audioamp:chip(['IN+','IN−','G1','G8'],['VS','GND','OUT']),
};
const spec=(type,name,category,value,unit,extra={})=>({type,name,category,value,unit,prefix:'U',symbol:'box',model:'dynamic',...extra});
export const powerCatalog=[
 spec('buckreg','Regulador conmutado reductor','Fuentes',1.23,'V en FB'),spec('boostreg','Regulador conmutado elevador','Fuentes',1.25,'V en FB'),
 spec('dcdc','Módulo conversor DC-DC','Fuentes',5,'V salida'),spec('acdc','Módulo fuente AC-DC','Fuentes',12,'V salida'),
 spec('chargepump','Inversor de tensión ICL7660','Fuentes',10000,'Hz'),
 spec('inampsupply','Amp. de instrumentación con alimentación','Analógicos',1,'ganancia sin RG'),spec('audioamp','Amplificador de audio LM386','Analógicos',20,'ganancia'),
];
export const powerChipTypes=Object.keys(powerPins);
export const powerLabels={buckreg:'BUCK',boostreg:'BOOST',dcdc:'DC-DC',acdc:'AC-DC',chargepump:'7660',inampsupply:'INA',audioamp:'LM386'};
const known=new Map();
const defaults=type=>{let values=known.get(type);if(!values)known.set(type,values=Object.fromEntries(Object.entries(powerDefinitions[type].fields).map(([key,f])=>[key,f.value])));return values;};

// ---- Timing ------------------------------------------------------------------------------
export const switchingTypes=new Set(['buckreg','boostreg','chargepump',...controllerSwitching]);
export const switchingFrequency=c=>controllerSwitching.includes(c.type)?controllerFrequency(c):c.type==='chargepump'?c.value:c.frequency??powerDefinitions[c.type].fields.frequency.value;
const cycleAt=(time,frequency)=>Math.floor(time*frequency*(1+1e-14)+1e-9);
// Instants after `from` where a switch opens or closes, given its accepted state.
export function switchingEdges(c,prior,from){
 if(controllerSwitching.includes(c.type))return controllerEdges(c,prior,from);
 const f=switchingFrequency(c),cycle=cycleAt(from,f),out=[(cycle+1)/f];
 if(c.type==='chargepump')out.push((cycle+.5)/f,(cycle+1.5)/f);else if(prior?.offAt>from)out.push(prior.offAt);
 return out;
}
// An output that follows a sum of voltages between two rails, taking its current from them.
function railOutput(d,{plus,minus,out,terms,offset=0,high,low,resistance}){
 const g=1/resistance;let side=0,target=0,up=false;
 d.decide(()=>{
  const wanted=offset+terms.reduce((s,[p,n,k])=>s+k*d.diff(p,n),0),top=d.at(plus)-high,bottom=d.at(minus)+low,flat=top<=bottom;side=flat?2:wanted>top?1:wanted<bottom?-1:0;target=flat?(d.at(plus)+d.at(minus))/2:Math.max(bottom,Math.min(top,wanted));up=d.at(out)<target;return side*2+(up?1:0);
 });
 const rail=up?plus:minus;
 d.coupled(out,rail,out,-1,g);
 if(side===2){d.coupled(out,rail,plus,-1,-g/2);d.coupled(out,rail,minus,-1,-g/2);}
 else if(side){d.coupled(out,rail,side>0?plus:minus,-1,-g);d.current(out,rail,g*(side>0?high:-low));}
 else{for(const [p,n,k]of terms)d.coupled(out,rail,p,n,-g*k);if(offset)d.current(out,rail,-g*offset);}
 return {target,saturated:side!==0,loss:Math.max(0,d.diff(rail,out)*g*(target-d.at(out)))};
}

function regulator(c,d){
 const [vin,en,ground,sw,fb]=[0,1,2,3,4],{prior,dc}=d,boost=c.type==='boostreg',accepted=d.acceptedV||d.v,at=i=>(accepted[i]||0)-(accepted[ground]||0),supply=d.diff(vin,ground),f=c.frequency,period=1/f;
 d.input(vin,ground);d.input(fb,ground);d.input(en,ground,1e9);d.input(sw,ground,1e8);
 const wanted=v=>c.activeLow?v<1.3:v>.6,live=dc?supply>1.5&&wanted(d.diff(en,ground)):at(vin)>1.5&&wanted(at(en));
 d.consume(vin,ground,c.quiescentCurrent,live);
 d.voltage={p:sw,n:ground};d.currentPin=sw;
 if(dc){
  // Averaged over a cycle: the switch node is an amplifier of the error, fed by VIN.
  d.next={};
  if(live&&!boost){
   const gain=1000,g=1/c.switchResistance,both=!!c.synchronous,wanted=()=>gain*(c.value-d.diff(fb,ground)),gives=target=>g*(target-d.diff(sw,ground)),most=c.maxCurrent*(1+1e-9);
   // It regulates (1), unless that shows that it would need more than its supply (2) or its current (3), or to take current: with a switch
   // to ground it does, down to zero volts (4), and without one it opens (0). It stays there for as long as that is what holds.
   const mode=d.follow(last=>{
    const w=wanted(),rail=d.diff(vin,ground);
    if(last===0)return gives(Math.min(rail,Math.max(0,w)))>0?1:0;if(last===3)return gives(Math.min(rail,w))>c.maxCurrent?3:1;if(last===4)return w<0?4:1;if(last===2&&w<rail)return 1;
    if(last!==1&&last!==2)return 1;const i=gives(last===2?rail:w);return i>most?3:!both&&i<-1e-6?0:last===2||w>rail?2:w<0?both?4:0:1;
   }),from=both&&mode<4&&!d.decide(()=>gives(mode===2?d.diff(vin,ground):wanted())>0)?ground:vin;
   if(mode===3)d.current(vin,sw,c.maxCurrent);else if(mode===4)d.branch(sw,ground,g);
   else if(mode){d.coupled(sw,from,sw,ground,g);if(mode===2)d.coupled(sw,from,vin,ground,-g);else{d.coupled(sw,from,fb,ground,g*gain);d.current(sw,from,-g*gain*c.value);}}
  }
  d.meta={powered:live,active:false,dutyCycle:null,averaged:!boost};return;
 }
 const time=d.time,cycle=cycleAt(time,f);
 let s={cycle:-1,offAt:0,start:null,drive:0,sum:0,span:0,onCurrent:0,onSpan:0,peak:0,duty:0,...prior};
 if(!live)s={...s,cycle,offAt:0,start:null,drive:0,sum:0,span:0,onCurrent:0,onSpan:0,peak:0,duty:0};
 else if(cycle!==s.cycle){
  // A new cycle: the next on time follows from what was measured during the last one.
  const start=s.start??time,ramp=Math.min(1,(time-start)/c.softStart+.02),reference=c.value*ramp,feedback=s.span>0?s.sum/s.span:at(fb),error=(reference-feedback)/c.value,current=s.onSpan>0?s.onCurrent/s.onSpan:0,input=at(vin),pace=2*Math.PI/300;
  let drive=s.drive,duty;
  if(boost){
   const out=Math.max(input,s.peak||input);
   drive=Math.max(0,Math.min(c.maxCurrent,drive+c.maxCurrent*error*pace));
   const wanted=Math.max(0,Math.min(c.maxCurrent,drive+c.maxCurrent*error*2));
   duty=1-(input-.3*out/c.maxCurrent*(wanted-current))/out;
  }else{
   drive=Math.max(0,Math.min(input*1.2+1,drive+Math.max(drive,c.value)*error*pace));
   duty=(drive*(1+.5*error)-current/c.maxCurrent)/Math.max(input,.1);
  }
  duty=error<-.02?0:Math.max(0,Math.min(boost?.9:.98,duty));if(duty<.01)duty=0;
  s={cycle,start,drive,duty,offAt:cycle/f+duty*period,sum:0,span:0,onCurrent:0,onSpan:0,peak:0};
 }
 // The peak current ends the on time at once.
 const tripped=Math.abs(prior.current||0)>c.maxCurrent&&prior.on===true&&prior.cycle===cycle;
 if(tripped)s.offAt=Math.min(s.offAt,time-1e-15);
 const on=live&&time<s.offAt-1e-6*period,g=1/c.switchResistance;let current=0;
 if(boost)current=d.branch(sw,ground,on?g:1e-9);
 else{current=d.branch(vin,sw,on?g:1e-9);if(!on&&live&&c.synchronous&&d.under(sw,ground,.02))d.branch(sw,ground,g);}
 if(d.brief){d.partial=true;return;}
 const dt=d.dt;
 d.next={cycle:s.cycle,offAt:s.offAt,start:s.start,drive:s.drive,duty:s.duty,on,current,sum:s.sum+d.diff(fb,ground)*dt,span:s.span+dt,onCurrent:s.onCurrent+(on?current*dt:0),onSpan:s.onSpan+(on?dt:0),peak:on?s.peak:Math.max(s.peak,d.diff(sw,ground)-.4)};
 d.meta={powered:live,active:on,dutyCycle:s.duty,switchCurrent:current,dissipatedPower:Math.max(0,current*current*c.switchResistance)+Math.max(0,supply)*c.quiescentCurrent};
}

export function buildPower(component,context){
 if(!Object.hasOwn(powerDefinitions,component.type))return null;
 const c=complete(component,defaults),d=answer(c,floored(context)),{prior,dc}=d,dt=['inampsupply','audioamp'].includes(c.type)?0:d.dt;
 switch(c.type){
 // Between samples a switch is open or closed, whatever the voltages do.
 case 'buckreg':case 'boostreg':regulator(c,d);return d.describe(dc?0:1);
 case 'dcdc':case 'acdc':{
  const mains=c.type==='acdc',v=d.diff(0,1),before=!dc&&d.acceptedV?d.acceptedV[0]-d.acceptedV[1]:v,old=prior.square??0,square=mains?dc?v*v:old+(before*before-old)*(1-Math.exp(-dt/.02)):before*Math.abs(before),level=Math.sqrt(Math.max(0,square)),on=level>=c.minimumInput*(prior.on?.85:1);
  d.input(0,1,1e7);d.input(3,1,1e10);d.input(2,3);
  // With a fifth terminal there are two outputs around a common one.
  let out=0,delivered=0;const outputs=d.v.length>4?[[2,3],[3,4]]:[[2,3]];
  if(outputs.length>1)d.input(3,4);
  if(on)for(const [p,n]of outputs){
   const g=1/c.outputResistance,leak=1e-6,way=d.decide(()=>{const error=c.value-d.diff(p,n);return error<0?0:error*g>c.maxCurrent?1:2;});let i=0;
   if(way===0)d.branch(p,n,leak,c.value);
   else if(way===1)i=-d.current(p,n,-c.maxCurrent);
   else i=-d.branch(p,n,g,c.value);
   if(p===2)out=i;delivered+=i*d.diff(p,n);
  }
  // The power taken is what was delivered in the previous step, so the input never fights back.
  const power=on?Math.max(0,delivered)/c.efficiency:0,taken=dc?power:prior.power||0,idle=mains?0:c.quiescentCurrent;
  if(on){if(mains)d.resistor(0,1,Math.max(1,square/Math.max(taken,1e-3)));else d.consume(0,1,(dc?taken/Math.max(v,c.minimumInput*.5):taken/Math.max(before,c.minimumInput*.5))+idle);}
  const smooth=dc?power:(prior.power||0)+(power-(prior.power||0))*(1-Math.exp(-dt/(mains?.01:2e-5)));
  d.next={on,square,power:smooth};d.voltage={p:2,n:3};d.currentPin=2;d.meta={powered:on,regulated:on&&out<c.maxCurrent,outputVoltage:d.diff(2,3),outputCurrent:out,inputPower:taken,dissipatedPower:Math.max(0,taken*(1-c.efficiency))};return d.describe(dc?0:1);
 }
 case 'chargepump':{
  const [vp,cp,cn,ground,out]=[0,1,2,3,4],g=1/c.switchResistance;
  // Its switches load a weak supply that is dying: letting go at once would lift it again, and with neither answer would
  // there be a solution. One that was on lets go with the next step, and waits for a little more to start again.
  const lit=!dc&&prior.on===true&&d.was(vp,ground,1.2),starved=!dc&&!lit&&(prior.on===true||prior.starved===true&&!d.was(vp,ground,1.5)),powered=lit||!starved&&d.over(vp,ground,1.2);
  if(!dc)d.next=powered?{on:true}:starved?{starved}:{};
  d.input(vp,ground);d.input(cp,ground);d.input(cn,ground);d.input(out,ground);
  if(powered){
   d.consume(vp,ground,c.quiescentCurrent);
   if(dc){const total=1/(4*c.switchResistance);d.coupled(out,ground,out,ground,total);d.coupled(out,ground,vp,ground,total);d.coupled(vp,ground,out,ground,total);d.coupled(vp,ground,vp,ground,total);}
   else{const phase=d.time*c.value-cycleAt(d.time,c.value),charging=phase<.5-1e-9;if(charging){d.branch(vp,cp,g);d.branch(cn,ground,g);}else{d.branch(cp,ground,g);d.branch(cn,out,g);}}
  }
  d.voltage={p:out,n:ground};d.currentPin=out;d.show=()=>({powered,outputVoltage:d.diff(out,ground)});return d.describe(2);
 }
 case 'inampsupply':{
  const [plus,minus,rg1,rg2,vp,vn,ref,out]=[0,1,2,3,4,5,6,7],powered=d.over(vp,vn,1.5),buffer=100;
  const middle=d.v.length>8?[[ref,-1,.5],[8,-1,.5]]:[[ref,-1,1]];if(d.v.length>8)d.input(8,vn,1e11);
  for(const i of [plus,minus,ref])d.input(i,vn,1e11);d.input(vp,vn);
  // Each side of RG follows one input; the current through RG sets the extra gain.
  d.input(rg1,vn,1e12);d.input(rg2,vn,1e12);
  d.voltage={p:out,n:-1};d.currentPin=out;
  if(!powered){d.input(out,vn);d.meta={powered};return d.describe(2);}
  d.coupled(rg1,vn,rg1,minus,buffer);d.coupled(rg2,vn,rg2,plus,buffer);d.consume(vp,vn,c.quiescentCurrent);
  const r=railOutput(d,{plus:vp,minus:vn,out,terms:[...middle,[plus,minus,c.value],[plus,rg2,buffer*c.gainResistor/2],[rg1,minus,buffer*c.gainResistor/2]],high:c.highHeadroom,low:c.lowHeadroom,resistance:c.outputResistance});
  d.meta={powered,saturated:r.saturated,dissipatedPower:r.loss+d.diff(vp,vn)*c.quiescentCurrent};return d.describe(1);
 }
 default:{ // audioamp
  const [plus,minus,g1,g8,vs,ground,out]=[0,1,2,3,4,5,6],powered=d.over(vs,ground,2),inner=1/150;
  d.input(plus,ground,50000);d.input(minus,ground,50000);d.input(vs,ground);
  d.voltage={p:out,n:ground};d.currentPin=out;
  if(!powered){d.input(out,ground);d.input(g1,ground);d.input(g8,ground);d.meta={powered};return d.describe(2);}
  d.coupled(g8,ground,g8,plus,inner);d.resistor(g8,g1,1350);d.coupled(g1,ground,g1,minus,1);d.consume(vs,ground,c.quiescentCurrent);
  const r=railOutput(d,{plus:vs,minus:ground,out,terms:[[vs,-1,.5],[ground,-1,.5],[plus,g8,c.value*1500*inner]],high:c.highHeadroom,low:c.lowHeadroom,resistance:c.outputResistance});
  d.meta={powered,saturated:r.saturated,dissipatedPower:r.loss+d.diff(vs,ground)*c.quiescentCurrent};return d.describe(1);
 }
 }
 return d.describe();
}
