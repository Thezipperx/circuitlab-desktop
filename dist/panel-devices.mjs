// What goes on the front and the back of an instrument: the knob that is turned without end, the inlet of the mains and the
// ready-made converter that feeds the rest and lets another circuit say how much.
import {answer,complete,floored} from './device-core.mjs';

const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false,options=null)=>({label,value,unit,min,max,integer,...(options?{options}:{})});
const pin=(x,y,name)=>({x,y,name});
/** How much the regulator of the buck module multiplies its error at rest. */
export const BUCK_GAIN=1e4;
export const panelDefinitions={
 encoder:{summary:'Encoder rotativo mecánico con pulsador (EC11, KY-040). A y B se unen a C en cuadratura: en cada punto de reposo los dos están abiertos, y un clic los recorre a los dos. Hacia la derecha cierra A primero. Giralo con los botones junto a la parte, o los de Propiedades, mientras simula. Valor: posición, en clics. Sin rebotes.',fields:{pressed:field('Pulsador',0,'',0,1,true,['Suelto','Apretado']),clickTime:field('Lo que tarda un clic',.02,'s',1e-6,10),turning:field('Giro continuo (negativo: a la izquierda)',0,'clics/s',-1e5,1e5),contactResistance:field('Resistencia de contacto',.1,'Ω')}},
 mains:{summary:'Entrada de la red eléctrica: fase, neutro y tierra. El neutro está unido a la tierra en la instalación, así que una fuga a tierra hace circular corriente. En el punto de operación vale 0 V: usá el análisis transitorio. Valor: tensión eficaz.',fields:{frequency:field('Frecuencia',50,'Hz',1,1000),phaseAngle:field('Fase',0,'°',-360,360),sourceResistance:field('Resistencia de la línea',.5,'Ω'),earthResistance:field('Resistencia entre neutro y tierra',1,'Ω')}},
 buckmodule:{summary:'Módulo reductor ya armado (XL4016 y parecidos) con la realimentación FB a la vista: regula la salida para que FB quede en la tensión del valor. Incluye su bobina, su diodo y su capacitor de salida, limita la corriente y no puede absorberla. IN− y OUT− están unidos. Es el promedio de cada ciclo: sin rizado de conmutación. Para verlo, armalo con el regulador reductor.',fields:{maxCurrent:field('Límite de corriente',6,'A'),minimumInput:field('Entrada mínima',8,'V'),dropout:field('Caída mínima entre entrada y salida',.8,'V',0),efficiency:field('Rendimiento',.92,'',.05,1),bandwidth:field('Ancho de banda del lazo, de FB a la salida',20000,'Hz',1,1e7),outputCapacitance:field('Capacitor de salida',4.7e-4,'F'),outputEsr:field('ESR del capacitor',.05,'Ω'),outputResistance:field('Resistencia de salida',.05,'Ω'),quiescentCurrent:field('Consumo en vacío',.003,'A',0)}},
};
export const panelPins={
 encoder:[pin(-50,-20,'A'),pin(-50,20,'B'),pin(-50,0,'C'),pin(50,-20,'S1'),pin(50,20,'S2')],
 mains:[pin(50,-20,'L'),pin(50,0,'N'),pin(50,20,'PE')],
 buckmodule:[pin(-60,-20,'IN+'),pin(-60,20,'IN−'),pin(60,-20,'OUT+'),pin(60,20,'OUT−'),pin(60,0,'FB')],
};
const spec=(type,name,category,value,unit,prefix,symbol='box')=>({type,name,category,value,unit,prefix,symbol,model:'dynamic'});
export const panelCatalog=[
 spec('encoder','Encoder rotativo con pulsador','Control',0,'clics','SW','encoder'),
 spec('mains','Entrada de red eléctrica','Fuentes',220,'V eficaces','J','mains'),
 spec('buckmodule','Módulo reductor con FB (XL4016)','Fuentes',1.25,'V en FB','U'),
];
export const panelChipTypes=['buckmodule'];
export const panelLabels={buckmodule:'BUCK · FB'};
const known=new Map();
const defaults=type=>{let values=known.get(type);if(!values)known.set(type,values=Object.fromEntries(Object.entries(panelDefinitions[type].fields).map(([key,f])=>[key,f.value])));return values;};

// ---- The encoder: four quarters for each click ---------------------------------------------------------
/** Where the shaft is at a moment, in quarters of a click, and how fast it goes. */
function shaftAt(c,prior,time){
 // What it turned by itself stays when it stops, at the next resting place: the position asked for counts from there.
 const asked=4*c.value;if(c.turning){const turn=(prior.turn??asked)+4*c.turning*(time-(prior.since??time)),rest=(turn-Math.sign(c.turning)*1e-6)/4;return {turn,rate:4*c.turning,extra:4*(c.turning>0?Math.ceil(rest):Math.floor(rest))-asked};}
 const extra=prior.extra||0,goal=asked+extra;
 const from=prior.turn??goal,way=Math.sign(goal-from),rate=way*4/c.clickTime,turn=from+rate*(time-(prior.since??time));
 return way*(goal-turn)>0?{turn,rate,extra}:{turn:goal,rate:0,extra};
}
// A quarter begins when it is reached, whatever the last digit says.
const quarterOf=(turn,rate)=>rate<0?Math.ceil(turn-1e-6):Math.floor(turn+1e-6);
/** The contacts that a quarter closes: none, A, both, B. */
export const encoderContacts=quarter=>{const q=((quarter%4)+4)%4;return {a:q===1||q===2,b:q===2||q===3};};
/** The next instant in which the encoder moves a contact by itself. */
export function nextPanelEvent(c,prior,from){
 if(c.type!=='encoder')return Infinity;const p=prior||{},own=complete(c,defaults),{turn,rate}=shaftAt(own,p,from);if(!rate)return Infinity;
 return from+Math.max(1e-9,((rate>0?quarterOf(turn,rate)+1:quarterOf(turn,rate)-1)-turn)/rate);
}
export const panelEventTypes=new Set(['encoder']);

export function buildPanel(component,context){
 if(!Object.hasOwn(panelDefinitions,component.type))return null;
 const c=complete(component,defaults),d=answer(c,floored(context)),{prior,dc}=d;
 switch(c.type){
 case 'encoder':{
  const {turn,rate,extra}=dc?{turn:prior.turn??4*c.value,rate:0,extra:prior.extra||0}:shaftAt(c,prior,d.time),{a,b}=encoderContacts(quarterOf(turn,rate)),g=1/c.contactResistance;
  const open=1e-9,through=d.branch(0,2,a?g:open);d.branch(1,2,b?g:open);d.branch(3,4,c.pressed?g:open);d.input(2,-1,1e12);d.input(4,-1,1e12);
  d.voltage={p:0,n:2};d.currentPin=0;d.next={turn,...(dc?{}:{since:d.time}),...(extra?{extra}:{})};
  d.meta={contactA:a,contactB:b,pressed:!!c.pressed,clicks:turn/4,through};return d.describe(1);
 }
 case 'mains':{
  const emf=dc?0:Math.SQRT2*c.value*Math.sin(2*Math.PI*c.frequency*d.time+c.phaseAngle*Math.PI/180);
  d.branch(0,1,1/c.sourceResistance,emf);const leak=d.resistor(1,2,c.earthResistance);
  d.voltage={p:0,n:1};d.currentPin=0;d.meta={earthCurrent:leak};return d.describe(1);
 }
 case 'buckmodule':{
  const [input,ground,out,back,fb]=[0,1,2,3,4],dt=d.dt,supply=d.diff(input,ground),before=!dc&&d.acceptedV?d.acceptedV[input]-d.acceptedV[ground]:supply,top=Math.max(0,before-c.dropout),was=!dc&&d.acceptedV?d.acceptedV[out]-d.acceptedV[back]:0;
  const on=dc?supply>=c.minimumInput:before>=c.minimumInput*(prior.on?.9:1);
  d.resistor(ground,back,.001);d.input(input,ground,1e7);d.input(fb,back,1e8);d.input(out,back,1e6);d.consume(input,ground,c.quiescentCurrent,on);
  // Its output capacitor, with its series resistance.
  let charge=0;if(!dc){const gc=1/(c.outputEsr+dt/c.outputCapacitance);charge=(prior.charge??0);const ic=d.branch(out,back,gc,charge);charge+=ic*dt/c.outputCapacitance;}else charge=d.diff(out,back);
  // The error drives an integrator; what it asks for reaches the output through a resistance, only outwards. While the
  // output cannot follow, the integrator waits just beyond it, as the compensation of the real one does.
  const gain=dc?BUCK_GAIN:Math.min(3,2*Math.PI*c.bandwidth*dt),past=dc?0:Math.max(Math.min(prior.drive??0,top),was-1),g=1/c.outputResistance,high=dc?Math.max(0,supply-c.dropout):top;
  let drive=0,current=0,regulating=false;
  if(on){
   const wanted=()=>past+gain*(c.value-d.diff(fb,back));
   const settled=()=>Math.abs(c.value-d.diff(fb,back))<.03*c.value; // at rest there is no last step to start from: first it goes to where the feedback, if it is a divider, comes to the reference
   const law=()=>{const w=wanted(),i=g*(Math.min(high,Math.max(0,w))-d.diff(out,back));return i<=0?0:i>c.maxCurrent?3:w>=high?2:1;};
   // Near the reference it regulates, unless regulating has just shown that it would go past a limit, and as long as that one holds.
   const near=last=>{const w=wanted(),i=g*(w-d.diff(out,back));return last===1?i<-1e-6?0:i>c.maxCurrent*(1+1e-6)?3:w>high?2:1:last===0?w<=d.diff(out,back)?0:1:last===3||last===2?law()===last?last:w>=high?law():1:1;};
   const side=d.follow(last=>dc&&settled()?near(last):dc&&d.diff(out,back)>high?4:law());
   drive=Math.min(high,Math.max(0,wanted()));
   if(side===3){d.current(back,out,c.maxCurrent);current=c.maxCurrent;drive=Math.min(drive,d.diff(out,back)+c.maxCurrent*c.outputResistance);}
   else if(side===4)d.branch(out,back,g,d.diff(fb,back)>0?Math.min(high,d.diff(out,back)*c.value/d.diff(fb,back)):0);
   else if(side===2)current=-d.branch(out,back,g,high);
   else if(side===1){regulating=true;current=-(d.branch(out,back,g,past+gain*c.value)+d.coupled(out,back,fb,back,g*gain));}
  }
  const taken=dc?Math.max(0,current*d.diff(out,back))/c.efficiency:prior.power||0;
  if(on&&taken)d.current(input,ground,taken/Math.max(dc?supply:before,c.minimumInput*.5));
  const power=on?Math.max(0,current*d.diff(out,back))/c.efficiency:0,smooth=dc?power:(prior.power||0)+(power-(prior.power||0))*-Math.expm1(-dt/2e-5);
  d.voltage={p:out,n:back};d.currentPin=out;d.next={on,drive,charge,power:smooth};
  d.meta={powered:on,active:current>0,regulating,limiting:current>=c.maxCurrent*(1-1e-9),outputVoltage:d.diff(out,back),outputCurrent:current,inputPower:taken,feedback:d.diff(fb,back),dissipatedPower:Math.max(0,taken*(1-c.efficiency))};return d.describe(0);
 }
 }
}
