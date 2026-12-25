// Controllers of external switches: PWM (UC3842, TL494, SG3525), half-bridge drivers, off-line
// regulators with the switch inside, and the oscillators CD4046 and CD4047. The engine reads
// the timing resistor and capacitor connected to the part and hands over the frequency.
import {answer,complete,floored} from './device-core.mjs';

const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false,options=null)=>({label,value,unit,min,max,integer,...(options?{options}:{})});
const pin=(x,y,name)=>({x,y,name});
const chip=(left,right)=>[...left.map((name,i)=>pin(-60,(i-(left.length-1)/2)*20,name)),...right.map((name,i)=>pin(60,(i-(right.length-1)/2)*20,name))];
const oscillator=value=>({frequency:field('Frecuencia si faltan R y C externos',value,'Hz',10,1e7)});
const supply=(on,off,idle)=>({onVoltage:field('Tensión de arranque',on,'V'),offVoltage:field('Tensión de corte',off,'V'),quiescentCurrent:field('Consumo en marcha',idle,'A',0)});
export const controllerDefinitions={
 uc3842:{summary:'Controlador PWM de modo corriente (UC3842 a UC3845, UCC380x). RT de REF a RC y CT de RC a GND fijan la frecuencia. CS termina cada ciclo cuando alcanza (COMP − 1,4 V)/3, con máximo de 1 V. Usá el análisis transitorio.',fields:{...oscillator(100000),...supply(16,10,.011),halfRate:field('Ciclo máximo',0,'',0,1,true,['Hasta 96 % (3842, 3843)','Hasta 48 % (3844, 3845)']),outputResistance:field('Resistencia de salida',10,'Ω')}},
 tl494:{summary:'Controlador PWM TL494 con dos amplificadores de error, tiempo muerto ajustable y dos transistores de salida de 200 mA. RT y CT fijan la frecuencia. Con OC en REF las salidas alternan, y con OC a masa trabajan juntas.',fields:{...oscillator(50000),...supply(6.4,5.5,.0075),bandwidth:field('Ancho de banda de los amplificadores',800000,'Hz'),switchResistance:field('Resistencia de cada transistor',4,'Ω')}},
 sg3525:{summary:'Controlador PWM SG3525 para puentes y push-pull: dos salidas alternadas, arranque suave en SS y apagado en SD. RT, CT y la resistencia entre CT y DIS fijan el oscilador; cada salida trabaja a la mitad.',fields:{...oscillator(100000),...supply(8,7,.014),outputResistance:field('Resistencia de salida',10,'Ω')}},
 gatedriver:{summary:'Excitador de medio puente (IR2101, IR2104, IR2110). LO maneja la llave inferior y HO la superior, referida a VS y alimentada por el capacitor entre VB y VS. Sin tiempo muerto interno ni retardos.',fields:{inputMode:field('Entradas',0,'',0,2,true,['HIN y LIN directas','HIN directa y LIN negada','IN y SD̅']),outputResistance:field('Resistencia de salida',20,'Ω'),minimumSupply:field('Alimentación mínima de cada salida',8,'V'),threshold:field('Umbral de entrada',2,'V'),quiescentCurrent:field('Consumo en reposo',.0003,'A',0)}},
 offline:{summary:'Regulador para fuentes de red con la llave adentro. BP se alimenta solo desde D y necesita un capacitor a S. Valor: límite de corriente. El control puede saltear ciclos o modular el ancho, según la familia.',fields:{frequency:field('Frecuencia de conmutación',132000,'Hz',10,1e7),controlMode:field('Control',0,'',0,2,true,['EN a masa saltea ciclos (TinySwitch)','Corriente en FB saltea ciclos (LinkSwitch)','Corriente en BP reduce el ancho (TOPSwitch)']),switchResistance:field('Resistencia de la llave',8,'Ω'),maximumDuty:field('Ciclo máximo',.65,'',.05,.95),bypassVoltage:field('Tensión de BP',5.8,'V'),outputCapacitance:field('Capacidad del drenador',5e-11,'F',0),quiescentCurrent:field('Consumo interno',.0003,'A',0)}},
 cd4046:{summary:'CD4046: oscilador controlado por tensión y dos comparadores de fase para armar un PLL. R1 y C1 fijan el rango de frecuencia y R2 el mínimo. PC2 es el comparador por flancos de tres estados.',fields:{outputResistance:field('Resistencia de salida',400,'Ω'),quiescentCurrent:field('Consumo en reposo',.00002,'A',0),frequency:field('Frecuencia máxima si faltan R1 y C1',10000,'Hz',.01,1e7)}},
 cd4047:{summary:'CD4047: multivibrador astable o monoestable. El período en Q es 4,4·R·C y el pulso monoestable dura 2,48·R·C. R va entre R y RC, y el capacitor entre C y RC.',fields:{outputResistance:field('Resistencia de salida',400,'Ω'),quiescentCurrent:field('Consumo en reposo',.00002,'A',0),frequency:field('Frecuencia en Q si faltan R y C',1000,'Hz',.01,1e7)}},
};
export const controllerPins={
 uc3842:chip(['COMP','FB','CS','RC'],['REF','VCC','OUT','GND']),
 tl494:chip(['1IN+','1IN−','COMP','DTC','CT','RT','GND','C1'],['2IN+','2IN−','REF','OC','VCC','C2','E2','E1']),
 sg3525:chip(['INV','NI','SYNC','OSC','CT','RT','DIS','SS'],['REF','VIN','OUTB','VC','GND','OUTA','SD','COMP']),
 gatedriver:chip(['VCC','HIN','LIN','COM'],['VB','HO','VS','LO']),
 offline:chip(['BP','FB'],['D','S']),
 cd4046:chip(['SIG','CIN','VCOIN','INH','C1A','C1B','R1','R2'],['VDD','VSS','PC1','PC2','PCP','VCO','SF']),
 cd4047:chip(['C','R','RC','AST̅','AST','TR−','TR+','RST'],['VDD','VSS','OSC','Q','Q̅']),
};
const spec=(type,name,category,value,unit)=>({type,name,category,value,unit,prefix:'U',symbol:'box',model:'dynamic'});
export const controllerCatalog=[
 spec('uc3842','UC3842 · controlador PWM','Fuentes',2.5,'V referencia de FB'),spec('tl494','TL494 · controlador PWM','Fuentes',5,'V referencia'),spec('sg3525','SG3525 · controlador PWM','Fuentes',5.1,'V referencia'),
 spec('gatedriver','Excitador de medio puente','Fuentes',12,'V nominal'),spec('offline','Regulador de red con llave integrada','Fuentes',.45,'A límite'),
 spec('cd4046','CD4046 · PLL con VCO','Digitales',5,'V nominal'),spec('cd4047','CD4047 · astable y monoestable','Digitales',5,'V nominal'),
];
export const controllerTypes=Object.keys(controllerPins);
export const controllerLabels={uc3842:'UC3842',tl494:'TL494',sg3525:'SG3525',gatedriver:'MEDIO PUENTE',offline:'OFF-LINE',cd4046:'4046',cd4047:'4047'};
const known=new Map();
const defaults=type=>{let values=known.get(type);if(!values)known.set(type,values=Object.fromEntries(Object.entries(controllerDefinitions[type].fields).map(([key,f])=>[key,f.value])));return values;};

// ---- Timing --------------------------------------------------------------------------------
// Oscillators whose next edge is known: they do not need a number of steps in each cycle.
export const edgeOscillators=['cd4046','cd4047'];
export const controllerSwitching=['uc3842','tl494','sg3525','offline','cd4046','cd4047'];
// `between(kind,a,b)` gives the value connected from terminal a to b, or from a to anywhere.
export function controllerTiming(c,between){
 const C=(a,b)=>between('capacitor',a,b),R=(a,b)=>between('resistor',a,b);let f=null,extra={};
 switch(c.type){
 case 'uc3842':{const r=R(3),k=C(3);if(r&&k)f=1.72/(r*k);break;}
 case 'tl494':{const r=R(5),k=C(4);if(r&&k)f=1.1/(r*k);break;}
 case 'sg3525':{const r=R(5),k=C(4),fall=R(4,6)||0;if(r&&k)f=1/(k*(.7*r+3*fall));break;}
 case 'cd4046':{const k=C(4,5),r=R(6),low=R(7);if(k&&(r||low)){const base=low?1/(low*(k+3.2e-11)):0;extra={lowest:base};f=base+(r?1/(r*(k+3.2e-11)):0);}break;}
 case 'cd4047':{const r=R(1,2),k=C(0,2);if(r&&k)f=1/(4.4*r*k);break;}
 }
 return f&&Number.isFinite(f)?{frequency:Math.max(.01,Math.min(1e7,f)),...extra}:null;
}
const cycleAt=(time,frequency)=>Math.floor(time*frequency*(1+1e-14)+1e-9);
export const controllerFrequency=c=>(c.frequency??controllerDefinitions[c.type].fields.frequency.value)*(c.type==='cd4047'?2:1);
export function controllerEdges(c,prior,from){
 if(c.type==='cd4046'||c.type==='cd4047')return prior?.edge>from?[prior.edge]:[];
 const f=controllerFrequency(c),out=[(cycleAt(from,f)+1)/f];
 for(const key of ['onAt','offAt'])if(prior?.[key]>from)out.push(prior[key]);
 return out;
}

// An error amplifier of gain 1000 that gives its current through different resistances.
function amplifier(d,out,ground,plus,minus,{offset=0,top=5,source=5000,sink=150}){
 const gain=1000,wanted=gain*(offset+(plus===null?0:d.diff(plus,ground))-d.diff(minus,ground)),target=Math.max(0,Math.min(top,wanted)),g=1/(d.diff(out,ground)<target?source:sink);
 d.branch(out,ground,g,target===wanted?gain*offset:target);
 if(target===wanted){d.coupled(out,ground,minus,ground,g*gain);if(plus!==null)d.coupled(out,ground,plus,ground,-g*gain);}
}
const totem=(d,out,ground,rail,high,resistance)=>{if(high)d.branch(out,rail,1/resistance);else d.branch(out,ground,1/resistance);};

// Its supplies count as they were in the accepted step, and nothing else depends on the time.
function gateDriver(c,d){
 const {prior,dc}=d,[vcc,hin,lin,com,vb,ho,vs,lo]=[0,1,2,3,4,5,6,7],was=(p,n,limit)=>dc?d.over(p,n,limit):d.was(p,n,limit),a=d.over(hin,com,c.threshold),b=d.over(lin,com,c.threshold),low=c.inputMode===2?b&&!a:c.inputMode===1?!b:b,high=c.inputMode===2?a&&b:a,live=was(vcc,com,c.minimumSupply*(prior.live?.9:1)),floating=was(vb,vs,c.minimumSupply*(prior.floating?.9:1));
 d.next={live,floating};
 d.input(hin,com,1e5);d.input(lin,com,1e5);d.input(vcc,com);d.input(vb,vs,1e8);d.input(vs,com,1e9);
 d.consume(vcc,com,c.quiescentCurrent,live);
 totem(d,lo,com,vcc,live&&low,c.outputResistance);totem(d,ho,vs,vb,live&&floating&&high,c.outputResistance);
 d.voltage={p:ho,n:vs};d.currentPin=ho;d.meta={powered:live,active:high,outputs:[live&&low,live&&floating&&high]};
 return d.describe(2);
}
export function buildController(component,context){
 if(!Object.hasOwn(controllerDefinitions,component.type))return null;
 const c=complete(component,defaults),d=answer(c,floored(context));if(c.type==='gatedriver')return gateDriver(c,d);
 const {prior,dc,dt}=d,time=d.time||0;
 const accepted=!dc&&d.acceptedV?d.acceptedV:d.v,was=(p,n)=>(accepted[p]||0)-(accepted[n]||0);
 const f=controllerSwitching.includes(c.type)?controllerFrequency(c):0,period=f?1/f:0,cycle=f?cycleAt(time,f):0,start=cycle/f,fresh=prior.cycle!==cycle;
 const started=(vcc,ground)=>{const v=was(vcc,ground);return prior.on?v>c.offVoltage:v>=c.onVoltage;};
 switch(c.type){
 case 'uc3842':{
  const [comp,fb,cs,rc,ref,vcc,out,ground]=[0,1,2,3,4,5,6,7],on=started(vcc,ground);
  d.input(vcc,ground);d.input(fb,ground);d.input(cs,ground,1e6);d.voltage={p:out,n:ground};d.currentPin=out;
  if(!on){d.input(ref,ground,1e5);d.input(comp,ground,1e5);d.input(rc,ground,1e6);d.input(out,ground,1e4);d.current(vcc,ground,d.diff(vcc,ground)>1?.0003:0);d.next={on:false,cycle};d.meta={powered:false,active:false,dutyCycle:0};break;}
  d.output(ref,ground,5,vcc,.3);d.consume(vcc,ground,c.quiescentCurrent);amplifier(d,comp,ground,null,fb,{offset:c.value});
  const limit=v=>Math.max(0,Math.min(1,(v-1.4)/3)),idle=c.halfRate&&cycle%2===1,ends=start+.96*period;
  let offAt=fresh?(idle||limit(was(comp,ground))<=0?start:ends):prior.offAt,duty=prior.duty||0;
  if(!fresh&&prior.high&&was(cs,ground)>=limit(was(comp,ground)))offAt=Math.min(offAt,time);
  const high=!dc&&time<offAt-1e-6*period,phase=(time-start)*f;
  d.branch(rc,ground,.01,phase<.96?1.1+1.7*phase/.96:2.8-1.7*(phase-.96)/.04);
  totem(d,out,ground,vcc,high,c.outputResistance);if(d.brief){d.partial=true;break;}
  // The current ramp is nearly straight: its slope tells when it will reach the limit.
  const now=d.diff(cs,ground),top=limit(d.diff(comp,ground));let next=offAt;
  if(high){next=ends;if(now>=top)next=time;else if(prior.high&&!fresh&&now>prior.sense)next=Math.min(ends,time+(top-now)/(now-prior.sense)*dt);}
  if(prior.high&&!high)duty=(time-dt-(prior.start??start)+dt)*f;
  d.next={on,cycle,offAt:next,high,sense:now,start,duty:Math.max(0,Math.min(1,duty))};d.meta={powered:true,active:high,dutyCycle:d.next.duty/(c.halfRate?2:1),switchingFrequency:c.halfRate?f/2:f};break;
 }
 case 'tl494':{
  const [p1,m1,comp,dtc,ct,rt,ground,c1,p2,m2,ref,oc,vcc,c2,e2,e1]=[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15],on=started(vcc,ground);
  for(const i of [p1,m1,p2,m2,dtc,oc,vcc])d.input(i,ground,1e8);for(const [a,b]of [[c1,e1],[c2,e2]]){d.input(a,ground);d.input(b,ground);}
  d.voltage={p:c1,n:e1};d.currentPin=c1;
  if(!on){for(const i of [ref,comp,ct,rt])d.input(i,ground,1e5);d.next={on:false,cycle};d.meta={powered:false,active:false,dutyCycle:0};break;}
  d.output(ref,ground,5,vcc,.3);d.output(rt,ground,3.7,vcc,50);d.consume(vcc,ground,c.quiescentCurrent);
  // Either amplifier can raise COMP; only the 0.7 mA sink lowers it.
  // Each one has its bandwidth: within a step it moves in proportion to its input, not by its
  // whole gain. It lets go of COMP over some millivolts, so the solution never sits on a corner.
  const v=d.diff(comp,ground),gain=1000,k=dc?0:2*Math.PI*c.bandwidth*dt,amps=[[p1,m1],[p2,m2]].map(([p,n],i)=>{const slope=dc?gain:k/(1+k/gain),rest=dc?0:(prior.amps?.[i]??0)/(1+k/gain),wanted=rest+slope*d.diff(p,n),span=value=>Math.max(-.5,Math.min(4.5,value)),before=rest+slope*was(p,n);
   // Whether the output is at a limit comes from the accepted voltages, so that the law does not change within a step.
   const free=dc?span(wanted)===wanted:span(before)===before;return {p,n,slope,free,wanted:free?wanted:span(dc?wanted:before),held:span(wanted)};}),lead=amps[1].wanted>amps[0].wanted?amps[1]:amps[0],linear=lead.free;
  const width=.02,u=Math.max(-700,(lead.wanted-v)/width),share=.001/(1+Math.exp(-u)),given=.001*width*(u>40?u:Math.log1p(Math.exp(u))),follow=linear?share*lead.slope:0;
  d.branch(comp,ground,share);if(follow)d.coupled(comp,ground,lead.p,lead.n,-follow);d.current(comp,ground,-given-share*v+follow*d.diff(lead.p,lead.n));
  if(v>.2)d.current(comp,ground,.0007);else d.resistor(comp,ground,.2/.0007);
  const threshold=(a,b)=>Math.max(.03,(a-.7)/3,(b+.12)/3),onAt=!fresh&&prior.high?prior.onAt:start+period*threshold(was(comp,ground),was(dtc,ground)),high=!dc&&time>=onAt-1e-6*period&&onAt<start+.999*period,both=d.diff(oc,ground)<2;
  d.branch(ct,ground,.01,3*(time-start)*f);
  [[c1,e1],[c2,e2]].forEach(([a,b],k)=>{const v=d.diff(a,b);d.branch(a,b,high&&(both||cycle%2===k)&&v>.4?1/c.switchResistance:1e-9,high&&(both||cycle%2===k)&&v>.4?.4:0);});
  if(d.brief){d.partial=true;break;}
  d.next={on,cycle,high,amps:dc?undefined:amps.map(a=>a.held),onAt:high?onAt:start+period*threshold(d.diff(comp,ground),d.diff(dtc,ground))};
  if(d.next.onAt<=time&&!high)d.next.onAt=time+1e-6*period;
  d.meta={powered:true,active:high,dutyCycle:Math.max(0,1-(onAt-start)*f)*(both?1:.5),switchingFrequency:both?f:f/2};break;
 }
 case 'sg3525':{
  const [inv,ni,sync,osc,ct,rt,dis,ss,ref,vin,outb,vc,ground,outa,sd,comp]=[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15],on=started(vin,ground);
  for(const i of [inv,ni,vin,vc,sync,osc])d.input(i,ground,1e8);d.input(sd,ground,2e4);d.input(dis,ground,1e8);d.voltage={p:outa,n:ground};d.currentPin=outa;
  if(!on){for(const i of [ref,ct,rt,ss,comp,outa,outb])d.input(i,ground,1e5);d.next={on:false,cycle};d.meta={powered:false,active:false,dutyCycle:0};break;}
  d.output(ref,ground,c.value,vin,.3);d.output(rt,ground,3.7,vin,50);d.consume(vin,ground,c.quiescentCurrent);
  const stopped=was(sd,ground)>.8,v=d.diff(comp,ground),e=.001*d.diff(ni,inv);
  if(stopped)d.resistor(ss,ground,1000);else if(d.diff(ss,ground)<5)d.current(ss,ground,-5e-5);else d.branch(ss,ground,1e-3,5.05);d.input(ss,ground,1e8);
  if(Math.abs(e)<1e-4)d.coupled(comp,ground,inv,ni,.001);else d.current(comp,ground,-Math.sign(e)*1e-4);
  d.input(comp,ground,1e6);if(v>5)d.branch(comp,ground,.01,5);else if(v<0)d.branch(comp,ground,.01);
  const share=(a,b)=>Math.max(0,Math.min(1,(Math.min(a,b)-.9)/2.4)),ends=(a,b)=>start+.96*period*share(a,b),offAt=stopped?start:fresh?ends(was(comp,ground),was(ss,ground)):prior.high===false&&time>start?start:prior.offAt,high=!dc&&time<offAt-1e-6*period;
  d.branch(ct,ground,.01,.9+2.4*Math.min(1,(time-start)*f/.96));
  totem(d,outa,ground,vc,high&&cycle%2===0,c.outputResistance);totem(d,outb,ground,vc,high&&cycle%2===1,c.outputResistance);
  if(d.brief){d.partial=true;break;}
  d.next={on,cycle,high,offAt:high?Math.max(time,ends(d.diff(comp,ground),d.diff(ss,ground))):start};
  d.meta={powered:true,active:high,dutyCycle:.48*share(was(comp,ground),was(ss,ground)),switchingFrequency:f/2};break;
 }
 case 'offline':{
  const [bp,fb,drain,source]=[0,1,2,3],top=c.bypassVoltage,v=was(bp,source),on=prior.on?v>top*.84:v>=top-.05,wide=c.controlMode===2;
  d.input(drain,source,1e8);d.voltage={p:drain,n:source};d.currentPin=drain;
  // BP charges from the drain while the switch is open, and a shunt keeps it from rising.
  const across=d.diff(drain,source),swing=dc?0:c.outputCapacitance/dt;
  // The drain keeps some capacitance: with the switch open nothing else holds it.
  if(swing)d.branch(drain,source,swing,prior.drain??was(drain,source));
  const fill=!prior.high&&across>15;
  // The accepted voltage picks the law, so that it stays the same within a step.
  if(fill){if(top-v>.05)d.current(drain,bp,.004);else{d.current(drain,bp,.08*top);d.coupled(drain,bp,bp,source,-.08);}}
  d.input(bp,source,1e7);let shunt=0;if(d.diff(bp,source)>top)shunt=d.branch(bp,source,1/15,top);
  d.consume(bp,source,c.quiescentCurrent,on);
  let control=0;
  if(c.controlMode===0){const i=d.branch(fb,source,1/2000,1.5);control=i;}else if(c.controlMode===1){d.input(fb,source,1e7);if(d.diff(fb,source)>1.65)control=d.branch(fb,source,1/300,1.65);}else d.input(fb,source,1e7);
  if(dc||!on){d.branch(drain,source,1e-9);d.next={on:dc?false:on,cycle,high:false,control,shunt,drain:across};d.meta={powered:on,active:false,dutyCycle:0};break;}
  const skip=c.controlMode===0?(prior.control||0)<-.00024:c.controlMode===1?(prior.control||0)>4.9e-5:false,width=wide?Math.max(0,Math.min(c.maximumDuty,c.maximumDuty-160*Math.max(0,(prior.shunt||0)-.002))):c.maximumDuty,ends=start+width*period;
  // The drain capacitance empties through the switch at turn-on; the limit ignores that instant.
  let offAt=fresh?skip||width<.01?start:ends:prior.high&&!prior.seen?ends:prior.offAt;
  const seen=time-start>.02*period;if(!fresh&&prior.high&&prior.seen&&prior.current>=c.value)offAt=Math.min(offAt,time);
  const high=time<offAt-1e-6*period,i=d.branch(drain,source,high?1/c.switchResistance:1e-9);if(d.brief){d.partial=true;break;}let next=offAt;
  if(high){next=ends;if(!seen)next=Math.min(ends,start+.021*period);else if(i>=c.value)next=time;else if(prior.high&&prior.seen&&!fresh&&i>prior.current)next=Math.min(ends,time+(c.value-i)/(i-prior.current)*dt);}
  // A slow average of the control current stands for the internal filter.
  const blend=1-Math.exp(-dt*2*Math.PI*7000);
  d.next={on,cycle,high,seen,drain:across,offAt:next,current:i,control,shunt:(prior.shunt||0)+(shunt-(prior.shunt||0))*(wide?blend:1),spent:fresh?0:(prior.spent||0)+(high?dt:0),duty:fresh?(prior.spent||0)*f:prior.duty||0};
  d.meta={powered:true,active:high,dutyCycle:d.next.duty,switchCurrent:i,dissipatedPower:Math.min(i*i,c.value**2*1.5)*c.switchResistance};break;
 }
 case 'cd4046':{
  const [sig,cin,vcoin,inh,ca,cb,r1,r2,vdd,vss,pc1,pc2,pcp,vco,sf]=[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14],powered=d.over(vdd,vss,2.5),live=i=>d.overSpan(i,vss,vdd,.5);
  // Everything else comes from the accepted step.
  d.steady=dc?0:2;
  for(const i of [sig,cin,inh,vdd])d.input(i,vss);d.input(vcoin,vss,1e12);for(const i of [ca,cb,r1,r2])d.input(i,vss,1e8);d.voltage={p:vco,n:vss};d.currentPin=vco;
  if(!powered){for(const i of [pc1,pc2,pcp,vco,sf])d.input(i,vss);d.next={};d.meta={powered};break;}
  d.consume(vdd,vss,c.quiescentCurrent);
  const span=was(vdd,vss),half=i=>was(i,vss)>span/2,levels=[half(sig),half(cin)],before=prior.levels||levels,ups=levels.map((x,k)=>x&&!before[k]);let state=prior.state||0;
  if(!dc&&ups[0]!==ups[1])state=Math.max(-1,Math.min(1,state+(ups[0]?1:-1)));
  const base=c.lowest||0,rate=half(inh)?0:base+(c.frequency-base)*Math.max(0,Math.min(1,was(vcoin,vss)/Math.max(.1,span))),phase=dc?0:((prior.phase||0)+(prior.rate||0)*dt+1e-9)%1,high=phase<.5&&rate>0,edge=rate>0?time+((phase<.5?.5:1)-phase)/rate:null;
  totem(d,vco,vss,vdd,high,c.outputResistance);totem(d,pc1,vss,vdd,live(sig)!==live(cin),c.outputResistance);
  if(state)totem(d,pc2,vss,vdd,state>0,c.outputResistance);else d.input(pc2,vss);totem(d,pcp,vss,vdd,state===0,c.outputResistance);
  d.branch(sf,vss,1e-3);d.coupled(sf,vss,vcoin,vss,-1e-3);
  d.next={levels,state,phase,rate,edge};d.meta={powered,active:high,frequency:rate,switchingFrequency:rate};break;
 }
 default:{ // cd4047
  const [cc,cr,rc,astn,ast,minus,plus,rst,vdd,vss,osc,q,qn]=[0,1,2,3,4,5,6,7,8,9,10,11,12],powered=d.over(vdd,vss,2.5),span=was(vdd,vss),half=i=>was(i,vss)>span/2;
  for(const i of [cc,cr,rc,astn,ast,minus,plus,rst,vdd])d.input(i,vss);d.voltage={p:q,n:vss};d.currentPin=q;
  if(!powered){for(const i of [osc,q,qn])d.input(i,vss);d.next={};d.meta={powered};break;}
  d.consume(vdd,vss,c.quiescentCurrent);
  const free=half(ast)||!half(astn),levels=[half(minus),half(plus)],before=prior.levels||levels,fired=!dc&&(!before[1]&&levels[1]&&!levels[0]||before[0]&&!levels[0]&&levels[1]),pulse=2.48/(4.4*c.frequency);
  let phase=0,until=prior.until||0,high=false,ring=false,edge=null;
  if(half(rst))until=0;
  else if(free){phase=dc?0:prior.free?((prior.phase||0)+c.frequency*dt+1e-9)%1:0;high=phase<.5;ring=phase*2%1<.5;edge=time+(Math.floor(phase*4+1)/4-phase)/c.frequency;}
  else{if(fired)until=time+pulse;high=until>time+1e-12;ring=high;edge=high?until:null;}
  totem(d,q,vss,vdd,high,c.outputResistance);totem(d,qn,vss,vdd,!high,c.outputResistance);totem(d,osc,vss,vdd,ring,c.outputResistance);
  d.next={levels,free,phase,until,edge};d.meta={powered,active:high,frequency:free?c.frequency:null};d.steady=dc?0:2;
 }
 }
 return d.describe(d.steady);
}
