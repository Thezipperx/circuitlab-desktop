// The characteristic of a part, as its datasheet draws it, and the way back: its parameters from points read on a datasheet.
// What is drawn is what the calculation uses: the same laws, with the same numbers.
import {format} from './catalog.mjs';
import {ratingsOf} from './ratings.mjs';
import {resistance} from './controls.mjs';
import {bjtEvaluate,mosEvaluate,diodeEvaluate,thermalVoltage,forwardLaw,reverseLaw,bipolarLaw,channelLaw} from './semiconductors.mjs';

const steps=(from,to,count)=>Array.from({length:count},(_,i)=>from+(to-from)*i/(count-1)),decades=(from,to,count)=>steps(Math.log(from),Math.log(to),count).map(Math.exp);
const line=(name,x,f)=>({name,x,y:x.map(f)}),sum=list=>list.reduce((a,b)=>a+b,0);
/** The round number just under another one: 1, 2, 2.5 or 5 and zeros. */
const round=v=>{const power=10**Math.floor(Math.log10(v)+1e-9);return [5,2.5,2,1].find(s=>s*power<=v*1.0001)*power;};
/** Where a function that grows takes a value. */
const inverse=(f,wanted,low,high)=>{for(let i=0;i<60;i++){const middle=(low+high)/2;if(f(middle)<wanted)low=middle;else high=middle;}return (low+high)/2;};

/** The three numbers of a junction, also when they come from its voltage at 10 mA. */
export function junctionOf(c,temperature=27){
 return forwardLaw(c,ratingsOf(c).onResistance||.5,temperature);
}
const junctionFields=c=>{const law=junctionOf(c);return {saturationCurrent:law.saturation,ideality:law.nvt/thermalVoltage(27),seriesResistance:law.rs};};
/** What goes through a zener backwards: its breakdown, and the leakage of the junction that is off. */
const backwards=(c,v,temperature=27)=>diodeEvaluate(v,reverseLaw(c,ratingsOf(c).onResistance||.5,temperature)).current-diodeEvaluate(-v,junctionOf(c,temperature)).current;
/** The collector current for a base current: the voltage of the base is the one that gives it. */
function collector(law,ib,vce){const vbe=inverse(v=>bjtEvaluate(v,v-vce,law).base,ib,-.5,2);return bjtEvaluate(vbe,vbe-vce,law).collector;}
const squeezed=(c,vgs)=>{const off=-Math.abs(c.value);return vgs<=off?0:c.idss*(1-vgs/off)**2;};
const amps=c=>ratingsOf(c).maxCurrent||.1;

/** What is wrong with a point, if something is: where its first value has to be, and why. */
const over=(limit,why,equal=false)=>([x])=>x>limit||equal&&x===limit?null:why,volts=over(0,'La tensión de cada punto tiene que ser mayor que cero.'),hertz=over(0,'La frecuencia no puede ser negativa.',true);

const V=['Tensión','V'],A=['Corriente','A'],Hz=['Frecuencia','Hz'],Z=['Impedancia','Ω'],axis=([label,unit],scale)=>({label,unit,...(scale?{scale}:{})});
const forward={
 title:'Corriente según la tensión directa',fields:['saturationCurrent','ideality','seriesResistance'],values:junctionFields,
 draw(c,temperature){const top=inverse(v=>diodeEvaluate(v,junctionOf(c,temperature)).current,amps(c)*1.2,0,60),x=steps(0,top,90),hot=temperature<90?100:27,at=t=>line(format(t,'°C'),x,v=>diodeEvaluate(v,junctionOf(c,t)).current);return {x:axis(V),y:axis(A),traces:[at(temperature),at(hot)]};},
 point:r=>[r.voltage,r.current],
 data:{hint:'Tensión y corriente de cada punto, por ejemplo «0,65 V; 10 mA».',columns:['V','A'],least:3,wrong:volts,
  start:c=>{const j=junctionFields(c);return [Math.log(j.saturationCurrent),j.ideality,Math.log(j.seriesResistance)];},limits:[[-60,-9],[.8,5],[-10,5]],
  apply:(c,[s,n,r])=>{const next={...c,saturationCurrent:Math.exp(s),ideality:n,seriesResistance:Math.exp(r)};next.value=inverse(v=>diodeEvaluate(v,junctionOf(next)).current,.01,0,60);return next;},predict:(c,[v])=>diodeEvaluate(v,junctionOf(c)).current,seen:row=>row[1]},
};
/** The points with the lowest and the highest voltage at their gate. */
const ends=rows=>{const list=[...rows].sort((a,b)=>Math.abs(a[0])-Math.abs(b[0]));return [list[0],list.at(-1)];};
const kinds={
 diode:forward,schottky:forward,led:forward,
 zener:{
  title:'Corriente según la tensión inversa',fields:['value','onResistance'],values:c=>({value:c.value,onResistance:ratingsOf(c).onResistance||.5}),
  draw(c,temperature){const top=inverse(v=>backwards(c,v,temperature),amps(c)*.2,0,2*c.value+20),x=steps(0,top,90),hot=temperature<90?100:27,at=t=>line(format(t,'°C'),x,v=>backwards(c,v,t));return {x:axis(V),y:axis(A),traces:[at(temperature),at(hot)]};},
  point:r=>[-r.voltage,-r.current],
  data:{hint:'Tensión inversa y corriente de cada punto, por ejemplo «5,1 V; 49 mA».',columns:['V','A'],least:2,wrong:volts,start:c=>[c.value,Math.log(ratingsOf(c).onResistance||.5)],limits:[[.5,1000],[-10,8]],apply:(c,[v,r])=>({...c,value:v,ratings:{...c.ratings,onResistance:Math.exp(r)}}),predict:(c,[v])=>backwards(c,v),seen:row=>row[1]},
 },
 npn:{
  title:'Corriente de colector según VCE',fields:['value','earlyVoltage','saturationCurrent'],values:c=>({value:c.value,earlyVoltage:c.earlyVoltage??100,saturationCurrent:c.saturationCurrent??1e-14}),
  draw(c,temperature){const law=bipolarLaw(c,temperature),each=round(amps(c)*.1/c.value),x=[...steps(0,1,40),...steps(1.2,10,30)];return {x:axis(['VCE','V']),y:axis(A),traces:[1,2,3,4,5].map(k=>line('IB '+format(each*k,'A'),x,v=>Math.max(0,collector(law,each*k,v))))};},
  point:r=>[Math.abs(r.pinVoltages?.[0]-r.pinVoltages?.[2]),Math.abs(r.current)],
  data:{hint:'Tres columnas, «VCE; IB; IC», ajustan la ganancia y el efecto Early. Dos, «VBE; IC», ajustan la corriente de saturación.',columns:['V','A','A'],least:2,
   two:{columns:['V','A'],start:c=>[Math.log(c.saturationCurrent??1e-14)],limits:[[-50,-9]],apply:(c,[s])=>({...c,saturationCurrent:Math.exp(s)}),predict:(c,[vbe])=>{const v=Math.abs(vbe);return bjtEvaluate(v,v-5,bipolarLaw(c)).collector;},seen:row=>Math.abs(row[1]),transfer:{title:'Corriente de colector según VBE, con VCE = 5 V',x:['VBE','V'],from:.4}},
   start:c=>[Math.log(c.value),Math.log(c.earlyVoltage??100)],limits:[[0,12],[.7,9]],apply:(c,[b,e])=>({...c,value:Math.exp(b),earlyVoltage:Math.exp(e)}),predict:(c,[vce,ib])=>collector(bipolarLaw(c),Math.abs(ib),Math.abs(vce)),seen:row=>Math.abs(row[2]),free:rows=>new Set(rows.map(r=>r[0])).size>1?2:1},
 },
 nmos:{
  title:'Corriente de drenador según VDS',fields:['value','transconductance','lambda'],values:c=>({value:c.value,transconductance:c.transconductance??.1,lambda:c.lambda??.01}),
  draw(c,temperature){const law=channelLaw(c,temperature),most=amps(c)*1.5,over=Math.min(10,Math.sqrt(2*most/law.transconductance)),x=steps(0,Math.max(2,over*1.6),80);return {x:axis(['VDS','V']),y:axis(A),traces:[0,1,2,3,4].map(k=>{const each=round(over/5),vgs=Number(((Math.floor(law.threshold/each+1e-9)+1+k)*each).toPrecision(6));return line('VGS '+format(vgs,'V'),x,v=>mosEvaluate(vgs,v,law).current);})};},
  point:r=>[Math.abs(r.voltage),Math.abs(r.current)],
  data:{hint:'Tres columnas, «VGS; VDS; ID», ajustan umbral, transconductancia y λ. Dos, «VGS; ID», la curva de transferencia en saturación.',columns:['V','V','A'],least:2,
   // Under its threshold a channel gives nothing, and from there no change says where to go: other starts come from the points. All
   // of them have current, so the threshold is under the lowest one, and the root of the current is a straight line from there.
   others:rows=>{const [least,most]=ends(rows),i=Math.abs(most[2]);return [.95,.8,.5,.2].map(part=>{const t=part*Math.abs(least[0]);return [t,Math.log(2*i/(Math.abs(most[0])-t)**2),Math.log(.01)];});},
   two:{columns:['V','A'],others:rows=>{const [least,most]=ends(rows),[v,w]=[least,most].map(r=>Math.abs(r[0])),[a,b]=[least,most].map(r=>Math.sqrt(Math.abs(r[1]))),slope=(b-a)/(w-v);return [...(slope>0?[[v-a/slope,Math.log(2*slope*slope)]]:[]),...[.95,.5].map(part=>[part*v,Math.log(2*b*b/(w-part*v)**2)])];},start:c=>[Math.abs(c.value),Math.log(c.transconductance??.1)],limits:[[.05,20],[-14,9]],apply:(c,[t,k])=>({...c,value:Math.sign(c.value||1)*t,transconductance:Math.exp(k)}),predict:(c,[vgs])=>{const l=channelLaw(c),over=Math.abs(vgs)-l.threshold;return over>0?l.transconductance*over*over/2:0;},seen:row=>Math.abs(row[1]),transfer:{title:'Corriente de drenador según VGS, en saturación',x:['VGS','V'],from:0}},
   start:c=>[Math.abs(c.value),Math.log(c.transconductance??.1),Math.log(Math.max(1e-4,c.lambda??.01))],limits:[[.05,20],[-14,9],[-12,0]],apply:(c,[t,k,l])=>({...c,value:Math.sign(c.value||1)*t,transconductance:Math.exp(k),lambda:Math.exp(l)}),predict:(c,[vgs,vds])=>mosEvaluate(Math.abs(vgs),Math.abs(vds),channelLaw(c)).current,seen:row=>Math.abs(row[2])},
 },
 jfet:{
  title:'Corriente de drenador según VGS',fields:['value','idss'],values:c=>({value:c.value,idss:c.idss}),
  draw(c){const off=-Math.abs(c.value);return {x:axis(['VGS','V']),y:axis(A),traces:[line('ID',steps(off*1.1,0,80),v=>squeezed(c,v))]};},
  data:{hint:'Tensión de puerta y corriente de drenador, por ejemplo «-1 V; 2,5 mA».',columns:['V','A'],least:2,others:rows=>{const most=Math.max(...rows.map(r=>Math.abs(r[0])))||1,i=Math.max(...rows.map(r=>Math.abs(r[1])));return [1.05,1.5,3].map(k=>[Math.log(k*most),Math.log(i)]);},start:c=>[Math.log(Math.abs(c.value)),Math.log(c.idss)],limits:[[-4,5],[-14,3]],apply:(c,[v,i])=>({...c,value:Math.sign(c.value||-1)*Math.exp(v),idss:Math.exp(i)}),predict:(c,[v])=>squeezed(c,-Math.abs(v)),seen:row=>Math.abs(row[1])},
 },
 thermistor:{
  title:'Resistencia según la temperatura',fields:['value','beta'],values:c=>({value:c.value,beta:c.beta??3950}),
  draw(c){return {x:axis(['Temperatura','°C']),y:axis(['Resistencia','Ω'],'log'),traces:[line('R',steps(-40,150,96),t=>resistance({...c,temperature:t}))]};},
  data:{hint:'Temperatura en °C y resistencia, por ejemplo «85; 1070».',columns:['°C','Ω'],least:2,wrong:over(-273.15,'No hay temperaturas por debajo de −273,15 °C.'),start:c=>[Math.log(c.value),c.beta??3950],limits:[[-3,18],[500,10000]],apply:(c,[r,b])=>({...c,value:Math.exp(r),beta:b}),predict:(c,[t])=>resistance({...c,temperature:t}),seen:row=>row[1]},
 },
 ldr:{
  title:'Resistencia según la luz',fields:['value','referenceLux','gamma'],values:c=>({value:c.value,referenceLux:c.referenceLux??100,gamma:c.gamma??.7}),
  draw(c){return {x:axis(['Iluminación','lx'],'log'),y:axis(['Resistencia','Ω'],'log'),traces:[line('R',decades(.1,1e4,90),l=>resistance({...c,illumination:l}))]};},
  data:{hint:'Luz en lux y resistencia, por ejemplo «100; 5k».',columns:['lx','Ω'],least:2,wrong:over(0,'La luz de cada punto tiene que ser mayor que cero.'),start:c=>[Math.log(c.value),c.gamma??.7],limits:[[-3,18],[.1,2]],apply:(c,[r,g])=>({...c,value:Math.exp(r),gamma:g}),predict:(c,[l])=>resistance({...c,illumination:l}),seen:row=>row[1]},
 },
 capacitor:{
  title:'Impedancia según la frecuencia',fields:['value','esr'],values:c=>({value:c.value,esr:c.esr??0}),
  draw(c){const middle=1/(2*Math.PI*c.value*Math.max(c.esr||0,.01));return {x:axis(Hz,'log'),y:axis(Z,'log'),traces:[line('|Z|',decades(middle/1e4,middle*30,90),f=>Math.hypot(c.esr||0,1/(2*Math.PI*f*c.value)))]};},
  data:{hint:'Frecuencia e impedancia, por ejemplo «100k; 0,12».',columns:['Hz','Ω'],least:2,wrong:over(0,'Un capacitor no deja pasar nada a 0 Hz, así que ahí su impedancia no tiene un valor. Usá puntos con frecuencia mayor que cero.'),start:c=>[Math.log(c.value),Math.log(c.esr||.1)],limits:[[-32,3],[-12,8]],apply:(c,[v,r])=>({...c,value:Math.exp(v),esr:Math.exp(r)}),predict:(c,[f])=>Math.hypot(c.esr||0,1/(2*Math.PI*f*c.value)),seen:row=>row[1]},
 },
 inductor:{
  title:'Impedancia según la frecuencia',fields:['value','windingResistance'],values:c=>({value:c.value,windingResistance:c.windingResistance??0}),
  draw(c){const middle=Math.max(c.windingResistance||0,.01)/(2*Math.PI*c.value);return {x:axis(Hz,'log'),y:axis(Z,'log'),traces:[line('|Z|',decades(middle/30,middle*1e4,90),f=>Math.hypot(c.windingResistance||0,2*Math.PI*f*c.value))]};},
  data:{hint:'Frecuencia e impedancia, por ejemplo «100k; 63».',columns:['Hz','Ω'],least:2,wrong:hertz,start:c=>[Math.log(c.value),Math.log(c.windingResistance||.1)],limits:[[-32,7],[-12,12]],apply:(c,[v,r])=>({...c,value:Math.exp(v),windingResistance:Math.exp(r)}),predict:(c,[f])=>Math.hypot(c.windingResistance||0,2*Math.PI*f*c.value),seen:row=>row[1]},
 },
 opamp:{
  title:'Ganancia a lazo abierto',fields:['value','gbw'],values:c=>({value:c.value,gbw:c.gbw??0}),
  draw(c){const x=decades(.1,1e8,90);return {x:axis(Hz,'log'),y:{label:'Ganancia',unit:'dB'},traces:[line('A',x,f=>20*Math.log10(c.value/Math.hypot(1,c.gbw>0?f*c.value/c.gbw:0)))]};},
  data:{hint:'Frecuencia y ganancia en dB, por ejemplo «10k; 40».',columns:['Hz','dB'],least:2,plain:true,wrong:hertz,start:c=>[Math.log(c.value),Math.log(c.gbw||1e6)],limits:[[2,20],[2,25]],apply:(c,[a,g])=>({...c,value:Math.exp(a),gbw:Math.exp(g)}),predict:(c,[f])=>20*Math.log10(c.value/Math.hypot(1,f*c.value/c.gbw)),seen:row=>row[1]},
 },
 varistor:{
  title:'Corriente según la tensión',fields:['value','exponent'],values:c=>({value:c.value,exponent:c.exponent??30}),
  draw(c){return {x:axis(V),y:axis(A,'log'),traces:[line('I',steps(c.value*.6,c.value*1.4,80),v=>1e-3*(v/c.value)**(c.exponent??30))]};},point:r=>[Math.abs(r.voltage),Math.abs(r.current)],
  data:{hint:'Tensión y corriente, por ejemplo «230 V; 10 mA».',columns:['V','A'],least:2,wrong:volts,start:c=>[Math.log(c.value),c.exponent??30],limits:[[0,10],[2,100]],apply:(c,[v,a])=>({...c,value:Math.exp(v),exponent:a}),predict:(c,[v])=>1e-3*(v/c.value)**c.exponent,seen:row=>row[1]},
 },
};
// A P channel is cut off with its gate above the source.
kinds.pjfet={...kinds.jfet,draw(c){const off=Math.abs(c.value);return {x:axis(['VGS','V']),y:axis(A),traces:[line('ID',steps(0,off*1.1,80),v=>squeezed(c,-v))]};},data:{...kinds.jfet.data,hint:'Tensión de puerta y corriente de drenador, por ejemplo «1 V; 2,5 mA».'}};
kinds.pnp=kinds.npn;kinds.pmos=kinds.nmos;kinds.electrolytic=kinds.capacitor;
/** Whether a type has a curve to look at. */
export const hasCurve=type=>Object.hasOwn(kinds,type);
/** The curve of a part for the plot, with where it was working in the last simulation: a part that heats up works on the curve of its own
 * temperature. */
export function curveOf(c,{temperature=27,reading=null}={}){
 const {title,draw,point}=kinds[c.type],{x,y,traces}=draw(c,Number.isFinite(reading?.temperature)?reading.temperature:temperature),at=reading&&point?point(reading):null;
 return {title,x,panels:[{label:y.label,unit:y.unit,scale:y.scale,traces:[...traces,...(at&&at.every(Number.isFinite)&&at[0]>=Math.min(...traces[0].x)&&at[0]<=Math.max(...traces[0].x)*1.0001&&(y.scale!=='log'||at[1]>0)?[{name:'Punto de trabajo',x:[at[0]],y:[at[1]],marks:true}]:[])]}]};
}
/** The curve that a datasheet gives with two columns for a transistor: its output against the voltage that drives it, next to its points. */
export function transferOf(c,points){
 const {predict,transfer:{title,x,from}}=kinds[c.type].data.two,most=Math.max(...points.map(p=>p.x)),least=Math.min(...points.map(p=>p.x)),room=.15*(most-least||most);
 return {title,x:axis(x),panels:[{label:A[0],unit:A[1],traces:[line('A 27 °C',steps(Math.max(from,least-2*room),most+room,60),v=>predict(c,[v])),{name:'Hoja de datos',x:points.map(p=>p.x),y:points.map(p=>p.y),marks:true}]}]};
}
/** The parameters that make the curve, with what each one is worth now. */
export const curveValues=c=>kinds[c.type].values(c);
export const curveFields=type=>kinds[type].fields;
export const curveHint=type=>kinds[type].data.hint;
/** One of those parameters, changed. The three of a junction go together: one without the others says nothing. */
export function setCurveValue(c,key,value){
 if(key==='onResistance')return {...c,ratings:{...c.ratings,onResistance:value}};
 return kinds[c.type]===forward?forward.data.apply(c,(v=>[Math.log(v.saturationCurrent),v.ideality,Math.log(v.seriesResistance)])({...junctionFields(c),[key]:value})):{...c,[key]:value};
}

// ---- From points to parameters ----
/** The values of `f`'s parameters that bring its results closest to zero: Levenberg and Marquardt, with limits. */
export function leastSquares(f,start,limits){
 const inside=p=>p.map((v,i)=>Math.max(limits[i][0],Math.min(limits[i][1],v))),cost=r=>sum(r.map(v=>v*v));let p=inside(start),r=f(p),best=cost(r),damp=1e-2;
 for(let round=0;round<200;round++){
  const J=p.map((v,i)=>{const h=1e-6*Math.max(1,Math.abs(v)),q=[...p];q[i]=v+h;const s=f(q);return s.map((x,k)=>(x-r[k])/h);}),n=p.length;let moved=false;
  for(let tries=0;tries<12;tries++){
   const M=p.map((_,i)=>p.map((_,j)=>sum(J[i].map((x,k)=>x*J[j][k]))*(i===j?1+damp:1)+(i===j?1e-15:0))),b=p.map((_,i)=>-sum(J[i].map((x,k)=>x*r[k])));
   for(let i=0;i<n;i++){let k=i;for(let j=i+1;j<n;j++)if(Math.abs(M[j][i])>Math.abs(M[k][i]))k=j;[M[i],M[k]]=[M[k],M[i]];[b[i],b[k]]=[b[k],b[i]];if(!M[i][i])continue;for(let j=i+1;j<n;j++){const g=M[j][i]/M[i][i];for(let q=i;q<n;q++)M[j][q]-=g*M[i][q];b[j]-=g*b[i];}}
   const d=new Array(n).fill(0);for(let i=n-1;i>=0;i--)d[i]=M[i][i]?(b[i]-sum(d.map((v,j)=>j>i?M[i][j]*v:0)))/M[i][i]:0;
   const q=inside(p.map((v,i)=>v+d[i])),s=f(q),c=cost(s);
   if(Number.isFinite(c)&&c<best){const gain=best-c;p=q;r=s;best=c;damp=Math.max(1e-12,damp/8);moved=gain>1e-12*best+1e-24;break;}
   damp*=6;
  }
  if(!moved)break;
 }
 return {parameters:p,error:Math.sqrt(best/r.length)};
}
/** The part whose curve goes through some points, and how far it is from them: a fraction, or dB where the axis has them. `on` says when
 * those points are of the transfer curve, and not of the one that is drawn. */
export function fitCurve(c,rows){
 const own=kinds[c.type].data;if(!rows.length)throw Error('Escribí al menos '+own.least+' puntos.');
 const count=rows[0].length;if(rows.some(r=>r.length!==count))throw Error('Todas las filas tienen que tener la misma cantidad de columnas.');
 const data=count===2&&own.two||own;if(count!==data.columns.length)throw Error(`Cada fila lleva ${data.columns.length} valores. ${own.hint}`);
 // Of a parameter that these points say nothing about, the one that the part has stays.
 const all=data.start(c),free=data.free?.(rows)??all.length,least=Math.min(data.least??own.least,free);if(rows.length<least)throw Error(`Hacen falta al menos ${least} puntos.`);
 const seen=rows.map(data.seen);if(!own.plain&&seen.some(v=>!(v>0)))throw Error('Los valores medidos tienen que ser mayores que cero.');const why=data.wrong&&rows.map(data.wrong).find(Boolean);if(why)throw Error(why);
 // What an exponential gives may be far below what was measured, and it still says where to go; a channel that is off says nothing.
 const put=p=>[...p,...all.slice(free)],floor=data.others?1e-9:1e-290;
 const off=p=>{const next=data.apply(c,put(p));return rows.map((row,i)=>{const v=data.predict(next,row);return own.plain?v-seen[i]:Math.log(Math.max(v,seen[i]*floor)/seen[i]);});};
 const tries=[all,...(data.others?.(rows)||[])].filter(p=>p.every(Number.isFinite)).map(p=>leastSquares(off,p.slice(0,free),data.limits.slice(0,free))).filter(t=>Number.isFinite(t.error)),{parameters,error}=tries.reduce((a,b)=>b.error<.999*a.error?b:a,tries[0]||{error:Infinity});
 // A hundred times away from the points is no curve through them.
 if(!Number.isFinite(error)||!own.plain&&error>Math.log(100))throw Error('Ningún valor de esta pieza da esos puntos. Revisá que estén en las unidades de la curva.');
 const component=data.apply(c,put(parameters));for(const [key,value]of Object.entries(component))if(typeof value==='number'&&value!==c[key]&&!['x','y'].includes(key))component[key]=Number(value.toPrecision(6));
 // Those of a transistor go on their own axis: the output one has another voltage, and two columns do not say it.
 return {component,error,unit:own.plain?'dB':'',...(data.transfer?{on:'transfer'}:{}),points:rows.map((row,i)=>({x:count===3&&c.type.endsWith('mos')?Math.abs(row[1]):count===3||data.transfer?Math.abs(row[0]):row[0],y:seen[i]}))};
}
/** Points from what a person writes or pastes from a table: a row each, with ; tabs, or spaces between values. */
export function readPoints(text,parse){
 return String(text).split(/\n/).map(l=>l.trim()).filter(l=>l&&!/^[#/]/.test(l)).map((l,i)=>{
  const cells=(/[;\t]/.test(l)?l.split(/[;\t]/):/,\s|\.\d*\w*\s*,|,.*\./.test(l)?l.split(','):l.replace(/(\d)\s+(?=[a-zµ°Ω%]+(?:\s|$))/gi,'$1').split(/\s+/)).map(t=>t.trim()).filter(Boolean);
  return cells.map(t=>{try{return parse(t.replace(/\s+/g,'').replace(/(?:V|A|Hz|Ω|ohms?|dB|lx|lux|°C|F|H)$/i,''));}catch{throw Error(`Fila ${i+1}: no se entiende «${t}».`);}});
 });
}
