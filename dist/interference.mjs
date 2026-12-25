// What comes from outside the circuit: mains hum, the sparks of a motor, a switching supply nearby, a radio.
// It enters through the small capacitance between its source and each node, more the closer it is drawn, and
// as a voltage along the real cables. Nodes of low impedance barely notice it, as on the bench.
import {noiseAt} from './sources.mjs';
const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false,options=null)=>({label,value,unit,min,max,integer,...(options?{options}:{})});
export const interferenceKinds=['Zumbido de la red','Chispas de un motor o relé','Fuente conmutada cercana','Radio','Ruido de banda ancha'];
/** What is usual for each kind: volts and hertz of the source, farads to a node beside it, volts per metre of cable. */
export const interferencePresets=[
 {value:311,frequency:50,coupling:2e-12,cableField:.01},
 {value:200,frequency:1000,coupling:5e-13,cableField:.5},
 {value:325,frequency:65000,coupling:2e-13,cableField:.05},
 {value:10,frequency:2e5,coupling:2e-12,cableField:.2},
 {value:10,frequency:1e5,coupling:1e-12,cableField:.02},
];
export const interferenceDefinitions={emi:{summary:'Perturbación que llega de afuera. Suelta en el plano alcanza a todo el circuito por capacidades muy chicas, más cuanto más cerca se la dibuja, y a los cables reales según su largo. Conectada a un nodo, solo perturba ese nodo. Valor: tensión de pico de la fuente de ruido.',fields:{kind:field('Origen',0,'',0,interferenceKinds.length-1,true,interferenceKinds),frequency:field('Frecuencia (chispas: por segundo)',50,'Hz',.01,1e9),coupling:field('Capacidad hacia un nodo cercano',2e-12,'F',0,1e-9),cableField:field('Tensión inducida por metro de cable',.01,'V',0,1e4)}}};
export const interferencePins={emi:[{x:0,y:50,name:'ACOPLE'}]};
export const interferenceCatalog=[{type:'emi',name:'Ruido electromagnético externo',category:'Fuentes',value:311,unit:'V',prefix:'EMI',symbol:'emi',model:'dynamic',kind:0,frequency:interferencePresets[0].frequency,coupling:interferencePresets[0].coupling,cableField:interferencePresets[0].cableField}];

const SPARK=[0,1.5e-8,3e-8,5e-8,8e-8,1.2e-7,1.6e-7,2e-7,2.5e-7,3e-7,3.6e-7,4.4e-7,5.5e-7,7e-7,9e-7,1.2e-6,1.6e-6];
const sparkTime=(c,slot)=>(slot+.45+.4*noiseAt(slot))/c.frequency,random=slot=>noiseAt(slot*7+3);
const rise=c=>Math.min(4e-8,.05/c.frequency);
/** The waveform of the source, from −1 to 1. */
export function disturbance(c,t){
 const f=c.frequency,w=2*Math.PI*f*t;
 switch(c.kind??0){
  // Sparks at uneven times: a very steep front that rings and dies out in a microsecond.
  case 1:{let sum=0;const slot=Math.floor(t*f);for(const k of [slot-1,slot]){const s=t-sparkTime(c,k);if(s>0&&s<3e-6)sum+=(random(k)<0?-1:1)*(.6+.4*Math.abs(noiseAt(k*5+1)))*(1-Math.exp(-s/3e-8))*Math.exp(-s/3e-7)*Math.cos(2*Math.PI*3e6*s);}return sum;}
  case 2:{const r=rise(c)*f,p=t*f-Math.floor(t*f),d=.4;return p<r?p/r:p<d?1:p<d+r?1-(p-d)/r:0;}
  case 3:{const audio=Math.min(1000,f/20);return (1+.8*Math.sin(2*Math.PI*audio*t))/1.8*Math.sin(w);}
  case 4:{const x=2*f*t,k=Math.floor(x),p=x-k,s=p*p*(3-2*p);return noiseAt(k)*(1-s)+noiseAt(k+1)*s;}
  default:return (Math.sin(w)+.06*Math.sin(3*w)+.04*Math.sin(5*w)+.02*Math.sin(7*w))/1.05;
 }
}
// Each cycle of a carrier needs several steps. With too many of them the capture leaves the noise out: a
// step longer than its period would only see a random sample of it.
const perCycle=[40,0,0,12,10],CYCLES=6000,EVENTS=[0,SPARK.length,4,0,0];
export const followed=(c,duration)=>duration*c.frequency<=(EVENTS[c.kind??0]?60000/EVENTS[c.kind]:CYCLES);
export const disturbanceStep=(c,duration)=>perCycle[c.kind??0]&&followed(c,duration)?1/(perCycle[c.kind??0]*c.frequency):Infinity;
/** The next instant after `from` where the waveform bends. */
export function disturbanceEdge(c,from,duration){
 const kind=c.kind??0,f=c.frequency;if(!EVENTS[kind]||!followed(c,duration))return Infinity;
 const guard=Math.abs(from)*4e-16+1e-13;
 if(kind===1){for(let k=Math.floor(from*f)-1;;k++){const t=sparkTime(c,k);if(t<0)continue;if(from<t+SPARK.at(-1))for(const s of SPARK)if(t+s>from+guard)return t+s;}}
 const r=rise(c);for(let k=Math.floor(from*f);;k++)for(const s of [0,r,.4/f,.4/f+r])if(k/f+s>from+guard)return k/f+s;
}
const REACH=300,closeness=d=>1/(1+(d/REACH)**2);
const distance=(c,way)=>{let best=Infinity;for(let i=0;i<way.length;i++){const a=way[i],b=way[Math.min(i+1,way.length-1)],x=Math.max(Math.min(a.x,b.x),Math.min(Math.max(a.x,b.x),c.x)),y=Math.max(Math.min(a.y,b.y),Math.min(Math.max(a.y,b.y),c.y));best=Math.min(best,Math.hypot(c.x-x,c.y-y));}return best;};
/** Where each disturbance enters: farads to each node, and volts along each piece of real cable. */
export function reachOf(noises,components,cp,pins){
 const nodes=[],cables=new Map();
 noises.forEach((c,index)=>{
  const own=cp[c.id][0],joined=own>=0&&components.some(o=>o!==c&&!['netlabel','note'].includes(o.type)&&cp[o.id].includes(own));
  if(joined){nodes.push({node:own,index,value:c.coupling});return;}
  const near=new Map(),raise=(node,value)=>{if(node>=0&&node!==own)near.set(node,Math.max(near.get(node)||0,value));},extra=new Map();
  for(const o of components){
   if(o.type==='emi'||o.type==='note')continue;
   if(o.wire){if(!o.way)continue;const share=closeness(distance(c,o.way));if(!cables.has(o.id))cables.set(o.id,[]);cables.get(o.id).push({index,volts:c.cableField*o.loop*share});
    for(const node of cp[o.id])if(node>=0)extra.set(node,(extra.get(node)||0)+o.surface*share/2);continue;}
   pins(o).forEach((p,i)=>raise(cp[o.id][i],closeness(Math.hypot(c.x-p.x,c.y-p.y))));
  }
  for(const [node,share]of near)nodes.push({node,index,value:c.coupling*(share+(extra.get(node)||0))});
 });
 return {nodes:nodes.filter(n=>n.value>0),cables};
}
