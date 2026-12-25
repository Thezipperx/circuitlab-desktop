// Frequency-domain and multi-run analyses built on top of the time-domain engine.
//
// Every analysis returns the same plain structure, so one plot component can
// draw all of them and the result can cross the worker boundary unchanged:
//   {type, x:{label,unit,scale}, panels:[{label,unit,traces:[{name,x,y}]}], metrics, warnings}

import {simulate,topology} from './engine.mjs';
import {withCables} from './cables.mjs';
import {LinearSolver,solveComplex} from './solver.mjs';
import {resistance} from './controls.mjs';
import {format,byType} from './catalog.mjs';
import {saturatedCurrent,fluxOf,thermalVoltage} from './semiconductors.mjs';

const BOLTZMANN=1.380649e-23,CHARGE=1.602176634e-19;

const TWO_PI=2*Math.PI;

export const sweepProperties={
 value:'Valor',frequency:'Frecuencia',position:'Posición',temperature:'Temperatura',illumination:'Iluminación',offset:'Offset',duty:'Ciclo de trabajo',
};
const notSweepable=new Set(['ground','probe','netlabel','note','wattmeter','bsource','voltmeter','ammeter','ohmmeter','switch','button','logic','dip','limitswitch']);

// Numeric properties of the circuit that a sweep can drive.
export function sweepTargets(project){
 const targets=[{component:TEMPERATURE_TARGET,property:'temperature',label:'Temperatura del circuito',value:27,unit:'°C'}];
 for(const c of project.components){
  if(notSweepable.has(c.type))continue;
  for(const [property,label] of Object.entries(sweepProperties))if(Number.isFinite(c[property])&&!(property==='value'&&byType[c.type]?.model==='symbol'))targets.push({component:c.id,property,label:c.ref+' · '+label,value:c[property],unit:property==='value'?String(c.unit||'').split(' ')[0]:property==='frequency'?'Hz':''});
 }
 return targets;
}

export function stimulusSources(project){
 return project.components.filter(c=>['ac','funcgen','dc','battery','pulse','clock','current'].includes(c.type));
}

// Default observation points: every net once, then the sources' current.
export function availableOutputs(project,{automaticReference=true}={}){
 let top;try{top=topology(project,{automaticReference});}catch{return [];}
 const seen=new Set([-1]),outputs=[];
 for(const c of project.components){
  if(c.type==='ground')continue;
  top.cp[c.id].forEach((node,terminal)=>{
   if(seen.has(node))return;
   seen.add(node);
   const named=project.components.find(o=>o.type==='netlabel'&&top.cp[o.id][0]===node);
   outputs.push({kind:'node',component:c.id,terminal,node,label:'V('+(named?.net||named?.ref||c.ref+'.'+(terminal+1))+')',unit:'V'});
  });
 }
 for(const c of project.components){
  if(['ground','probe','netlabel'].includes(c.type))continue;
  if(top.cp[c.id].length===2)outputs.push({kind:'drop',component:c.id,label:'V('+c.ref+')',unit:'V'});
  if(acCurrentTypes.has(c.type))outputs.push({kind:'current',component:c.id,label:'I('+c.ref+')',unit:'A'});
 }
 return outputs;
}
const acCurrentTypes=new Set(['resistor','ldr','thermistor','fuse','lamp','capacitor','electrolytic','inductor','dc','battery','ac','funcgen','pulse','clock','ammeter','diode','schottky','led','zener']);

export const TEMPERATURE_TARGET='__temperature';
function withValue(project,component,property,value){
 if(component===TEMPERATURE_TARGET)return {...project,sweepTemperature:value};
 return {...project,components:project.components.map(c=>c.id===component?{...c,[property]:value}:c)};
}
export function sweepValues(start,stop,points,scale='linear'){
 if(!Number.isFinite(start)||!Number.isFinite(stop))throw Error('El barrido requiere extremos numéricos.');
 if(!Number.isInteger(points)||points<2||points>5000)throw Error('Usá entre 2 y 5000 puntos.');
 if(scale==='log'){
  if(!(start>0&&stop>0))throw Error('Un barrido logarítmico requiere extremos positivos.');
  const ratio=Math.log(stop/start)/(points-1);
  return Array.from({length:points},(_,i)=>start*Math.exp(ratio*i));
 }
 return Array.from({length:points},(_,i)=>start+(stop-start)*i/(points-1));
}

function readOutput(output,readings){
 const r=readings[output.component];
 if(!r)return 0;
 if(output.kind==='node')return r.pinVoltages?.[output.terminal]??0;
 if(output.kind==='current')return r.current;
 if(output.kind==='power')return r.power;
 return r.voltage;
}

// ---- AC small-signal -------------------------------------------------------

function stampAdmittance(re,im,size,p,n,yr,yi){
 if(p>=0){re[p*size+p]+=yr;im[p*size+p]+=yi;}
 if(n>=0){re[n*size+n]+=yr;im[n*size+n]+=yi;}
 if(p>=0&&n>=0){re[p*size+n]-=yr;im[p*size+n]-=yi;re[n*size+p]-=yr;im[n*size+p]-=yi;}
}
function stampTransadmittance(re,im,size,p,n,cp,cn,yr,yi){
 const put=(row,col,sign)=>{if(row>=0&&col>=0){re[row*size+col]+=sign*yr;im[row*size+col]+=sign*yi;}};
 put(p,cp,1);put(p,cn,-1);put(n,cp,-1);put(n,cn,1);
}
const reciprocal=(a,b)=>{const norm=a*a+b*b;return [a/norm,-b/norm];};
const product=(ar,ai,br,bi)=>[ar*br-ai*bi,ar*bi+ai*br];

// Elements whose admittance depends on frequency. The DC Jacobian already holds
// their static part, which each patch removes before adding the complex value.
function reactivePatches(project,top,size,readings={},temperature=27){
 const patches=[],approximated=[],vt=thermalVoltage(temperature);
 for(const c of withCables(project).components){
  const ns=top.cp[c.id];
  if((c.junctionCapacitance>0||c.transitTime>0)&&['diode','schottky','led','zener'].includes(c.type)){
   const forward=Math.max(0,readings[c.id]?.current||0),stored=(c.transitTime||0)*forward/((c.ideality||1.8)*vt),total=(c.junctionCapacitance||0)+stored;patches.push((re,im,w)=>stampAdmittance(re,im,size,ns[0],ns[1],0,w*total));
  }
  if(['npn','pnp'].includes(c.type)&&(c.cje>0||c.cjc>0||c.transitTime>0)){
   // Base charge adds tF·gm to the emitter junction at the bias point.
   const collector=Math.abs(readings[c.id]?.terminalCurrents?.[0]||0),cbe=(c.cje||0)+(c.transitTime||0)*collector/vt;
   patches.push((re,im,w)=>{stampAdmittance(re,im,size,ns[1],ns[2],0,w*cbe);stampAdmittance(re,im,size,ns[1],ns[0],0,w*(c.cjc||0));});
  }
  if(['nmos','pmos'].includes(c.type)&&(c.cgs>0||c.cgd>0))patches.push((re,im,w)=>{stampAdmittance(re,im,size,ns[1],ns[2],0,w*(c.cgs||0));stampAdmittance(re,im,size,ns[1],ns[0],0,w*(c.cgd||0));});
  if(['capacitor','electrolytic'].includes(c.type))patches.push(c.esr>0?(re,im,w)=>{const [yr,yi]=reciprocal(c.esr,-1/(w*c.value));stampAdmittance(re,im,size,ns[0],ns[1],yr,yi);}:(re,im,w)=>stampAdmittance(re,im,size,ns[0],ns[1],0,w*c.value));
  else if(c.type==='inductor'){const slope=c.coreSaturation>0?saturatedCurrent(fluxOf(readings[c.id]?.current||0,c.coreSaturation),c.coreSaturation).slope:1;patches.push((re,im,w)=>{stampAdmittance(re,im,size,ns[0],ns[1],-1e6,0);stampAdmittance(re,im,size,ns[0],ns[1],0,-slope/(w*c.value));});}
  else if(c.type==='ferrite')patches.push((re,im,w)=>{const dc=c.dcResistance??.1,x=w*c.value/(TWO_PI*(c.cornerFrequency??3e7)),norm=c.value**2+x*x,[yr,yi]=reciprocal(dc+c.value*x*x/norm,c.value**2*x/norm);stampAdmittance(re,im,size,ns[0],ns[1],yr-1/dc,yi);});
  else if(c.type==='speaker')patches.push((re,im,w)=>{stampAdmittance(re,im,size,ns[0],ns[1],-1/c.value,0);const [yr,yi]=reciprocal(c.value,w*(c.inductance??.0002));stampAdmittance(re,im,size,ns[0],ns[1],yr,yi);});
  else if(c.type==='relay')patches.push((re,im,w)=>{const r=c.windingResistance??400;stampAdmittance(re,im,size,ns[0],ns[1],-1/r,0);const [yr,yi]=reciprocal(r,w*(c.inductance??.5));stampAdmittance(re,im,size,ns[0],ns[1],yr,yi);});
  else if(c.type==='crystal')patches.push((re,im,w)=>{
   const cm=c.motionalCapacitance??20e-15,L=1/((TWO_PI*c.value)**2*cm),[yr,yi]=reciprocal(c.seriesResistance??30,w*L-1/(w*cm));
   stampAdmittance(re,im,size,ns[0],ns[1],yr-1e-12,yi+w*(c.parallelCapacitance??3e-12));
  });
  else if(c.type==='transformer')patches.push((re,im,w)=>{
   const r=c.windingResistance??1,lp=c.primaryInductance??1,ls=lp/c.value**2,m=(c.coupling??.999)*Math.sqrt(lp*ls);
   stampAdmittance(re,im,size,ns[0],ns[1],-1/r,0);stampAdmittance(re,im,size,ns[2],ns[3],-1/r,0);
   // Y = Z^-1 for Z = [[r+jwLp, jwM],[jwM, r+jwLs]].
   const [dr,di]=(()=>{const [ar,ai]=product(r,w*lp,r,w*ls),[br,bi]=product(0,w*m,0,w*m);return [ar-br,ai-bi];})(),[ir,ii]=reciprocal(dr,di);
   const [y11r,y11i]=product(r,w*ls,ir,ii),[y22r,y22i]=product(r,w*lp,ir,ii),[y12r,y12i]=product(0,-w*m,ir,ii);
   stampAdmittance(re,im,size,ns[0],ns[1],y11r,y11i);stampAdmittance(re,im,size,ns[2],ns[3],y22r,y22i);
   stampTransadmittance(re,im,size,ns[0],ns[1],ns[2],ns[3],y12r,y12i);stampTransadmittance(re,im,size,ns[2],ns[3],ns[0],ns[1],y12r,y12i);
  });
  else if(['motor','motorac','motor3ac','solenoid','actuator','contactor'].includes(c.type))approximated.push(c.ref);
 }
 return {patches,approximated};
}

// One dominant pole gives a real op-amp its finite gain-bandwidth product.
// Each pole lists the matrix rows that hold the static gain and the factor it has there. An
// amplifier biased against a rail has no gain in the matrix, so it has nothing to correct.
function opampPoles(project,top,lin,readings){
 const voltageSources=new Map(lin.sources.map((id,i)=>[id,lin.nodes+i])),poles=[];
 for(const c of project.components){
  if(!['opamp','opampsupply'].includes(c.type)||!(c.gbw>0))continue;
  const ns=top.cp[c.id],r=readings[c.id];
  if(!r||r.effect?.failed)continue;
  const pole={plus:ns[0],minus:ns[1],gain:c.value,gbw:c.gbw};
  if(c.type==='opamp'){
   const [plus,minus]=r.pinVoltages;
   if(voltageSources.has(c.id)&&Math.abs(c.value*(plus-minus))<=(c.rail||12))poles.push({...pole,rows:[[voltageSources.get(c.id),-1]]});
  }else if(r.meta.powered&&!r.meta.saturated){
   const g=1/c.outputResistance;
   poles.push({...pole,rows:[[ns[4],-g],[r.current<0?ns[2]:ns[3],g]]});
  }
 }
 return poles;
}
// Replaces A0 by A(jw) = A0 / (1 + jw A0 / wGBW) wherever the amplifier's gain was stamped.
function stampPoles(poles,re,im,size,w){
 for(const pole of poles){
  const [gr,gi]=reciprocal(1,w*pole.gain/(TWO_PI*pole.gbw)),dr=pole.gain*(gr-1),di=pole.gain*gi;
  for(const [row,factor]of pole.rows)if(row>=0)for(const [column,sign]of [[pole.plus,factor],[pole.minus,-factor]])if(column>=0){re[row*size+column]+=sign*dr;im[row*size+column]+=sign*di;}
 }
}

function complexOutput(output,project,top,lin,solution,w){
 const {re,im}=solution,at=(vector,node)=>node<0?0:vector[node];
 const c=project.components.find(item=>item.id===output.component);
 if(!c)return [0,0];
 const ns=top.cp[c.id];
 if(output.kind==='node')return [at(re,ns[output.terminal]),at(im,ns[output.terminal])];
 const vr=at(re,ns[0])-at(re,ns[1]),vi=at(im,ns[0])-at(im,ns[1]);
 if(output.kind==='drop')return [vr,vi];
 const branch=lin.sources.indexOf(c.id);
 if(branch>=0)return [re[lin.nodes+branch],im[lin.nodes+branch]];
 if(['resistor','ldr','thermistor','fuse','lamp'].includes(c.type)){const g=1/resistance(c);return [vr*g,vi*g];}
 if(['capacitor','electrolytic'].includes(c.type))return product(vr,vi,0,w*c.value);
 if(c.type==='inductor')return product(vr,vi,0,-1/(w*c.value));
 // Diodes: the small-signal conductance sits in the Jacobian diagonal path.
 const gd=Math.abs(lin.matrix[ns[0]]?.[ns[1]]??0);
 return [vr*gd,vi*gd];
}

function unwrap(phases){
 const out=[];let shift=0;
 for(let i=0;i<phases.length;i++){
  if(i){const step=phases[i]+shift-out[i-1];if(step>180)shift-=360;else if(step<-180)shift+=360;}
  out.push(phases[i]+shift);
 }
 return out;
}
function interpolateLog(f1,f2,y1,y2,target){
 if(y1===y2)return f1;
 return f1*Math.exp(Math.log(f2/f1)*(target-y1)/(y2-y1));
}

// Corner frequencies, peak and stability margins of one frequency response.
export function bodeMetrics(frequency,db,phase){
 const metrics=[];
 if(!db.length)return metrics;
 let peak=0;
 for(let i=1;i<db.length;i++)if(db[i]>db[peak])peak=i;
 const reference=db[peak],level=reference-3.0103;
 const resonant=peak>0&&peak<db.length-1;
 metrics.push({label:resonant?'Ganancia máxima':'Ganancia en banda',value:reference.toFixed(2)+' dB'});
 if(resonant)metrics.push({label:'Frecuencia del máximo',value:format(frequency[peak],'Hz')});
 for(let i=peak;i>0;i--)if(db[i-1]<level&&db[i]>=level){metrics.push({label:'Corte inferior (−3 dB)',value:format(interpolateLog(frequency[i-1],frequency[i],db[i-1],db[i],level),'Hz')});break;}
 for(let i=peak;i<db.length-1;i++)if(db[i+1]<level&&db[i]>=level){const corner=interpolateLog(frequency[i],frequency[i+1],db[i],db[i+1],level);metrics.push({label:'Corte superior (−3 dB)',value:format(corner,'Hz')});break;}
 for(let i=0;i<db.length-1;i++)if(db[i]>=0&&db[i+1]<0){
  const crossing=interpolateLog(frequency[i],frequency[i+1],db[i],db[i+1],0),t=Math.log(crossing/frequency[i])/Math.log(frequency[i+1]/frequency[i]),angle=phase[i]+t*(phase[i+1]-phase[i]);
  metrics.push({label:'Cruce de 0 dB',value:format(crossing,'Hz')});
  // Relative to the low-frequency phase, so an inverting stage does not read 180° high.
  metrics.push({label:'Margen de fase',value:(180+angle-phase[0]).toFixed(1)+'°'});
  break;
 }
 return metrics;
}

export function acAnalysis(project,{source,start=10,stop=1e6,points=200,outputs=[],simulation={}}={}){
 if(!(start>0&&stop>start))throw Error('Definí una frecuencia inicial positiva y menor que la final.');
 if(!outputs.length)throw Error('Elegí al menos una señal de salida.');
 const stimulus=project.components.find(c=>c.id===source);
 if(!stimulus)throw Error('Elegí la fuente que excita el circuito.');
 const op=simulate(project,{...simulation,mode:'dc',linearize:true}),lin=op.linearization,top={...op.topology,cp:lin.cp},{size,nodes}=lin;
 const {patches,approximated}=reactivePatches(project,top,size,op.readings,simulation.temperature),poles=opampPoles(project,top,lin,op.readings);
 const base=new Float64Array(size*size);
 for(let i=0;i<size;i++)base.set(lin.matrix[i],i*size);
 const branch=lin.sources.indexOf(stimulus.id),ns=top.cp[stimulus.id];
 if(branch<0&&stimulus.type!=='current')throw Error('Esa fuente no puede usarse como estímulo AC.');
 const frequency=sweepValues(start,stop,points,'log'),values=outputs.map(()=>({re:[],im:[]}));
 for(const f of frequency){
  const w=TWO_PI*f,re=base.slice(),im=new Float64Array(size*size),bRe=new Float64Array(size),bIm=new Float64Array(size);
  for(const patch of patches)patch(re,im,w);
  stampPoles(poles,re,im,size,w);
  if(branch>=0)bRe[nodes+branch]=1;
  else{if(ns[0]>=0)bRe[ns[0]]-=1;if(ns[1]>=0)bRe[ns[1]]+=1;}
  const solution=solveComplex(re,im,bRe,bIm,size);
  outputs.forEach((output,i)=>{const [a,b]=complexOutput(output,project,top,lin,solution,w);values[i].re.push(a);values[i].im.push(b);});
 }
 const magnitude=[],phase=[];
 outputs.forEach((output,i)=>{
  const {re,im}=values[i],db=re.map((a,k)=>20*Math.log10(Math.max(Math.hypot(a,im[k]),1e-30)));
  magnitude.push({name:output.label,x:frequency,y:db});
  phase.push({name:output.label,x:frequency,y:unwrap(re.map((a,k)=>Math.atan2(im[k],a)*180/Math.PI))});
 });
 const warnings=[...op.warnings];
 if(approximated.length)warnings.push('Respuesta AC aproximada con el modelo estático de '+approximated.join(', ')+'.');
 return {
  type:'ac',
  title:'Respuesta en frecuencia · estímulo 1 V en '+stimulus.ref,
  x:{label:'Frecuencia',unit:'Hz',scale:'log'},
  panels:[{label:'Magnitud',unit:'dB',traces:magnitude},{label:'Fase',unit:'°',traces:phase}],
  metrics:bodeMetrics(frequency,magnitude[0].y,phase[0].y),
  warnings,
 };
}

// ---- DC sweep --------------------------------------------------------------

function panelsByUnit(traces,outputs){
 const units=[...new Set(outputs.map(o=>o.unit))];
 return units.map(unit=>({label:unit==='A'?'Corriente':unit==='W'?'Potencia':'Tensión',unit,traces:traces.filter(t=>t.unit===unit)}));
}

export function dcSweep(project,{target,start,stop,points=101,scale='linear',second=null,outputs=[],simulation={}}={}){
 if(!target?.component||!target?.property)throw Error('Elegí qué valor barrer.');
 if(!outputs.length)throw Error('Elegí al menos una señal de salida.');
 const inner=sweepValues(start,stop,points,scale),outer=second?sweepValues(second.start,second.stop,second.points||5,'linear'):[null],traces=[],warnings=new Set();
 for(const level of outer){
  const base=level===null?project:withValue(project,second.component,second.property,level);
  const rows=outputs.map(()=>[]);let guess=null;
  for(const value of inner){
   const variant=withValue(base,target.component,target.property,value),point=simulate(variant,{...simulation,...temperatureOf(variant),mode:'dc',faults:false,initialGuess:guess});
   guess=point.state.solution;
   outputs.forEach((output,i)=>rows[i].push(readOutput(output,point.readings)));
   for(const w of point.warnings)warnings.add(w);
  }
  outputs.forEach((output,i)=>traces.push({name:output.label+(level===null?'':' · '+format(level,second.unit||'')),x:inner,y:rows[i],unit:output.unit}));
 }
 return {
  type:'dc',title:'Barrido DC',
  x:{label:target.label||target.property,unit:target.unit||'',scale},
  panels:panelsByUnit(traces,outputs),
  metrics:traces.length===1?scalarMetrics(traces[0]):[],
  warnings:[...warnings],
 };
}
function scalarMetrics(trace){
 let low=Infinity,high=-Infinity;
 for(const v of trace.y){low=Math.min(low,v);high=Math.max(high,v);}
 return [{label:'Mínimo',value:format(low,trace.unit||'')},{label:'Máximo',value:format(high,trace.unit||'')}];
}

// ---- Runs over several values ----------------------------------------------

const temperatureOf=variant=>Number.isFinite(variant.sweepTemperature)?{temperature:variant.sweepTemperature}:{};
function runOnce(project,analysis,outputs,baseSimulation){
 const simulation={...baseSimulation,...temperatureOf(project)};
 if(analysis.type==='ac'){
  const result=acAnalysis(project,{...analysis,outputs,simulation});
  return {x:result.panels[0].traces[0].x,columns:result.panels[0].traces.map(t=>t.y),metric:bodeUpperCorner(result.metrics)};
 }
 if(analysis.type==='dc'){
  const point=simulate(project,{...simulation,mode:'dc',faults:false});
  return {x:null,columns:outputs.map(o=>[readOutput(o,point.readings)]),metric:readOutput(outputs[0],point.readings)};
 }
 const run=simulate(project,{...simulation,mode:'transient',duration:analysis.duration,steps:analysis.steps,faults:false,compactCapture:true});
 const rows=run.series.filter(s=>!s.event);
 return {x:rows.map(s=>s.time),columns:outputs.map(o=>rows.map(s=>readOutput(o,s.readings))),metric:readOutput(outputs[0],run.readings)};
}
function bodeUpperCorner(metrics){
 const text=metrics.find(m=>m.label.startsWith('Corte superior'))?.value;
 if(!text)return NaN;
 const [number,unit]=text.split(' '),scale={GHz:1e9,MHz:1e6,kHz:1e3,Hz:1,mHz:1e-3}[unit];
 return Number(number)*(scale??1);
}
function axisFor(analysis){
 if(analysis.type==='ac')return {label:'Frecuencia',unit:'Hz',scale:'log'};
 return {label:'Tiempo',unit:'s',scale:'linear'};
}
const unitFor=(analysis,outputs)=>analysis.type==='ac'?'dB':outputs[0].unit;

export function parameterSweep(project,{target,values,analysis,outputs=[],simulation={}}={}){
 if(!target?.component||!target?.property)throw Error('Elegí qué parámetro variar.');
 if(!Array.isArray(values)||values.length<1||values.length>40)throw Error('Usá entre 1 y 40 valores.');
 if(!outputs.length)throw Error('Elegí al menos una señal de salida.');
 const traces=[],summary=[];
 for(const value of values){
  const run=runOnce(withValue(project,target.component,target.property,value),analysis,outputs,simulation),tag=format(value,target.unit||'');
  outputs.forEach((output,i)=>traces.push({name:(outputs.length>1?output.label+' · ':'')+tag,x:run.x||values,y:run.columns[i]}));
  summary.push({label:(analysis.type==='ac'?'Corte superior · ':'Valor final · ')+tag,value:Number.isFinite(run.metric)?format(run.metric,analysis.type==='ac'?'Hz':outputs[0].unit):'—'});
 }
 return {
  type:'parameter',title:'Barrido paramétrico de '+(target.label||target.property),
  x:axisFor(analysis),
  panels:[{label:analysis.type==='ac'?'Magnitud':outputs[0].unit==='A'?'Corriente':'Tensión',unit:unitFor(analysis,outputs),traces}],
  metrics:summary,warnings:[],
 };
}

function seededRandom(seed){
 let state=seed>>>0;
 return ()=>{state=state+0x6D2B79F5>>>0;let t=state;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
}
function normal(random){
 // Box-Muller; 1-u keeps the logarithm finite.
 return Math.sqrt(-2*Math.log(1-random()))*Math.cos(TWO_PI*random());
}
const toleranceGroups={resistor:'resistor',pot:'resistor',capacitor:'capacitor',electrolytic:'capacitor',inductor:'inductor'};

export function monteCarlo(project,{runs=50,tolerances={resistor:.05,capacitor:.1,inductor:.1},distribution='gaussian',seed=1,analysis,outputs=[],simulation={}}={}){
 if(!Number.isInteger(runs)||runs<2||runs>500)throw Error('Usá entre 2 y 500 corridas.');
 if(!outputs.length)throw Error('Elegí al menos una señal de salida.');
 const random=seededRandom(seed),traces=[],metrics=[];
 const vary=value=>tolerance=>{
  const factor=distribution==='uniform'?(2*random()-1):Math.max(-1,Math.min(1,normal(random)/3));
  return value*(1+tolerance*factor);
 };
 for(let run=0;run<runs;run++){
  const sample={...project,components:project.components.map(c=>{const group=toleranceGroups[c.type],tolerance=tolerances[group];return group&&tolerance>0?{...c,value:vary(c.value)(tolerance)}:c;})};
  const result=runOnce(sample,analysis,outputs,simulation);
  traces.push({name:'Corrida '+(run+1),x:result.x||[run],y:result.columns[0]});
  metrics.push(result.metric);
 }
 const valid=metrics.filter(Number.isFinite),unit=analysis.type==='ac'?'Hz':outputs[0].unit,name=analysis.type==='ac'?'corte superior':'valor final';
 const mean=valid.reduce((sum,v)=>sum+v,0)/Math.max(1,valid.length);
 const deviation=Math.sqrt(valid.reduce((sum,v)=>sum+(v-mean)**2,0)/Math.max(1,valid.length-1));
 return {
  type:'montecarlo',title:'Monte Carlo · '+runs+' corridas',
  x:axisFor(analysis),
  panels:[{label:analysis.type==='ac'?'Magnitud':outputs[0].unit==='A'?'Corriente':'Tensión',unit:unitFor(analysis,outputs),traces,overlay:true}],
  metrics:valid.length?[
   {label:'Media ('+name+')',value:format(mean,unit)},
   {label:'Desvío estándar',value:format(deviation,unit)},
   {label:'Mínimo',value:format(Math.min(...valid),unit)},
   {label:'Máximo',value:format(Math.max(...valid),unit)},
  ]:[],
  histogram:valid,histogramUnit:unit,
  warnings:[],
 };
}

// ---- Port equivalents ------------------------------------------------------

// Thevenin equivalent seen between two nets. The resistance comes from the same
// Jacobian the DC solution converged on, so it is the small-signal value when
// the network contains non-linear devices.
export function thevenin(project,{positive,negative=null,exclude=null,simulation={}}={}){
 if(exclude&&[positive?.component,negative?.component].includes(exclude))throw Error('Elegí los nodos con otro componente: el retirado no puede definirlos.');
 const network=exclude?{...project,components:project.components.filter(c=>c.id!==exclude)}:project;
 const op=simulate(network,{...simulation,mode:'dc',faults:false,linearize:true}),lin=op.linearization,top={...op.topology,cp:lin.cp};
 const node=anchor=>anchor?top.cp[anchor.component]?.[anchor.terminal]??-1:-1,p=node(positive),n=node(negative);
 if(p===n)throw Error('Elegí dos nodos distintos.');
 const at=(x,i)=>i<0?0:x[i],voltage=at(lin.solution,p)-at(lin.solution,n);
 const solver=new LinearSolver(lin.size),b=new Array(lin.size).fill(0);
 if(p>=0)b[p]=1;
 if(n>=0)b[n]=-1;
 const z=solver.solve(lin.matrix,b),impedance=at(z,p)-at(z,n);
 const open=Math.abs(impedance)>=1e11;
 return {
  type:'thevenin',
  voltage,resistance:impedance,
  norton:open?0:voltage/impedance,
  maximumPower:open||impedance<=0?0:voltage*voltage/(4*impedance),
  warnings:op.warnings,
 };
}

// Every net and component at the DC operating point, for the results table.
export function operatingPoint(project,{simulation={}}={}){
 const op=simulate(project,{...simulation,mode:'dc',faults:false});
 const nets=availableOutputs(project,simulation).filter(o=>o.kind==='node').map(o=>({label:o.label,voltage:readOutput(o,op.readings)}));
 const components=project.components.filter(c=>!['ground','probe','netlabel'].includes(c.type)).map(c=>{const r=op.readings[c.id];return {ref:c.ref,name:c.name,voltage:r?.voltage??0,current:r?.current??0,power:r?.power??0};});
 return {type:'op',nets,components,warnings:op.warnings};
}

// ---- Noise ------------------------------------------------------------------

// Spectral density of every physical noise source at the operating point, each
// as a current between two nets, in A²/Hz.
function noiseSources(project,top,readings,temperature){
 const kelvin=temperature+273.15,sources=[];
 for(const c of project.components){
  const ns=top.cp[c.id],r=readings[c.id];
  if(['resistor','ldr','thermistor','fuse','lamp'].includes(c.type))sources.push({name:c.ref+' térmico',p:ns[0],n:ns[1],density:4*BOLTZMANN*kelvin/resistance(c)});
  else if(c.type==='pot'){const a=c.value*(c.position??.5),b=c.value-a;sources.push({name:c.ref+' A–W',p:ns[0],n:ns[2],density:4*BOLTZMANN*kelvin/Math.max(a,1e-3)},{name:c.ref+' W–B',p:ns[2],n:ns[1],density:4*BOLTZMANN*kelvin/Math.max(b,1e-3)});}
  else if(['diode','schottky','led','zener'].includes(c.type))sources.push({name:c.ref+' disparo',p:ns[0],n:ns[1],density:2*CHARGE*Math.abs(r?.current||0)});
  else if(['npn','pnp'].includes(c.type)){const [ic,ib]=r?.terminalCurrents||[0,0];sources.push({name:c.ref+' colector',p:ns[0],n:ns[2],density:2*CHARGE*Math.abs(ic)},{name:c.ref+' base',p:ns[1],n:ns[2],density:2*CHARGE*Math.abs(ib)});}
  else if(['nmos','pmos'].includes(c.type)){const id=Math.abs(r?.terminalCurrents?.[0]||0),gm=2*Math.sqrt(Math.max(0,id*(c.transconductance??.1)/2));sources.push({name:c.ref+' canal',p:ns[0],n:ns[2],density:(8/3)*BOLTZMANN*kelvin*gm});}
 }
 return sources.filter(s=>s.density>0&&s.p!==s.n);
}

export function noiseAnalysis(project,{source,start=10,stop=1e6,points=120,output,simulation={}}={}){
 if(!output||output.kind==='current')throw Error('Elegí una tensión de salida para el análisis de ruido.');
 if(!(start>0&&stop>start))throw Error('Definí una frecuencia inicial positiva y menor que la final.');
 const stimulus=project.components.find(c=>c.id===source);
 if(!stimulus)throw Error('Elegí la fuente que se refiere a la entrada.');
 const temperature=simulation.temperature??27,op=simulate(project,{...simulation,mode:'dc',faults:false,linearize:true}),lin=op.linearization,top={...op.topology,cp:lin.cp},{size,nodes}=lin;
 const {patches}=reactivePatches(project,top,size,op.readings,temperature),poles=opampPoles(project,top,lin,op.readings),generators=noiseSources(project,top,op.readings,temperature);
 if(!generators.length)throw Error('El circuito no tiene fuentes de ruido.');
 const base=new Float64Array(size*size);for(let i=0;i<size;i++)base.set(lin.matrix[i],i*size);
 const branch=lin.sources.indexOf(stimulus.id),target=project.components.find(c=>c.id===output.component),ns=top.cp[target.id],outP=output.kind==='node'?ns[output.terminal]:ns[0],outN=output.kind==='node'?-1:ns[1];
 const frequency=sweepValues(start,stop,points,'log'),outputDensity=[],inputDensity=[],totals=new Map(generators.map(g=>[g.name,0]));
 const at=(v,i)=>i<0?0:v[i];
 for(let index=0;index<frequency.length;index++){
  const f=frequency[index],w=TWO_PI*f,re=base.slice(),im=new Float64Array(size*size);
  for(const patch of patches)patch(re,im,w);
  stampPoles(poles,re,im,size,w);
  // Forward solve for the gain; adjoint solve for every source's transfer at once.
  const tr=new Float64Array(size*size),ti=new Float64Array(size*size);
  for(let i=0;i<size;i++)for(let j=0;j<size;j++){tr[j*size+i]=re[i*size+j];ti[j*size+i]=im[i*size+j];}
  const bRe=new Float64Array(size),bIm=new Float64Array(size);
  if(branch>=0)bRe[nodes+branch]=1;else{const sn=top.cp[stimulus.id];if(sn[0]>=0)bRe[sn[0]]-=1;if(sn[1]>=0)bRe[sn[1]]+=1;}
  const forward=solveComplex(re,im,bRe,bIm,size),gain=Math.hypot(at(forward.re,outP)-at(forward.re,outN),at(forward.im,outP)-at(forward.im,outN));
  const aRe=new Float64Array(size),aIm=new Float64Array(size);if(outP>=0)aRe[outP]=1;if(outN>=0)aRe[outN]=-1;
  const adjoint=solveComplex(tr,ti,aRe,aIm,size);
  let sum=0;
  for(const g of generators){const hr=at(adjoint.re,g.p)-at(adjoint.re,g.n),hi=at(adjoint.im,g.p)-at(adjoint.im,g.n),power=g.density*(hr*hr+hi*hi);sum+=power;if(index)totals.set(g.name,totals.get(g.name)+power*(f-frequency[index-1]));}
  outputDensity.push(Math.sqrt(sum));inputDensity.push(gain>1e-15?Math.sqrt(sum)/gain:NaN);
 }
 let band=0;for(let i=1;i<frequency.length;i++)band+=.5*(outputDensity[i]**2+outputDensity[i-1]**2)*(frequency[i]-frequency[i-1]);
 const ranked=[...totals].sort((a,b)=>b[1]-a[1]).slice(0,3),sum=[...totals.values()].reduce((a,b)=>a+b,0)||1;
 const middle=Math.floor(frequency.length/2);
 return {
  type:'noise',title:'Densidad de ruido',
  x:{label:'Frecuencia',unit:'Hz',scale:'log'},
  panels:[{label:'Ruido en la salida',unit:'V/√Hz',scale:'log',traces:[{name:output.label,x:frequency,y:outputDensity}]},{label:'Ruido referido a la entrada',unit:'V/√Hz',scale:'log',traces:[{name:'Entrada',x:frequency,y:inputDensity}]}],
  metrics:[{label:'Ruido total en la banda',value:format(Math.sqrt(band),'V')+' RMS'},{label:'Densidad en '+format(frequency[middle],'Hz'),value:format(outputDensity[middle],'V/√Hz')},...ranked.map(([name,value])=>({label:name,value:(value/sum*100).toFixed(1)+' %'}))],
  warnings:op.warnings,
 };
}

// ---- Fourier ----------------------------------------------------------------

// Harmonics over whole periods of the settled waveform, like SPICE .four: a
// direct projection, so no window or leakage affects the reported distortion.
export function fourierAnalysis(project,{output,fundamental,harmonics=9,settle=5,cycles=5,samplesPerCycle=256,simulation={}}={}){
 if(!output)throw Error('Elegí una señal para el análisis de Fourier.');
 if(!(fundamental>0))throw Error('Definí la frecuencia fundamental.');
 const total=settle+cycles,steps=Math.min(30000,total*samplesPerCycle),run=simulate(project,{...simulation,initialConditions:'op',mode:'transient',duration:total/fundamental,steps,faults:false,compactCapture:true});
 const rows=run.series.filter(s=>!s.event&&!s.synthetic&&s.time>=settle/fundamental-1e-12),times=rows.map(s=>s.time),values=rows.map(s=>readOutput(output,s.readings)),span=times.at(-1)-times[0];
 if(values.length<16)throw Error('La captura es demasiado corta para Fourier.');
 const project_=(k,fn)=>{let sum=0;for(let i=1;i<values.length;i++){const a=values[i-1]*fn(TWO_PI*k*fundamental*times[i-1]),b=values[i]*fn(TWO_PI*k*fundamental*times[i]);sum+=(a+b)/2*(times[i]-times[i-1]);}return 2*sum/span;};
 const mean=project_(0,()=>1)/2,rowsOut=[];
 for(let k=1;k<=harmonics;k++){const a=project_(k,Math.cos),b=project_(k,Math.sin);rowsOut.push({harmonic:k,frequency:k*fundamental,amplitude:Math.hypot(a,b),phase:Math.atan2(a,b)*180/Math.PI});}
 const base=rowsOut[0].amplitude,thd=base>0?Math.sqrt(rowsOut.slice(1).reduce((s,h)=>s+h.amplitude**2,0))/base:NaN,unit=output.unit||'V';
 return {
  type:'fourier',title:'Análisis de Fourier',
  x:{label:'Armónico',unit:'Hz',scale:'linear'},
  panels:[{label:'Amplitud',unit:unit,bars:true,traces:[{name:output.label,x:rowsOut.map(h=>h.frequency),y:rowsOut.map(h=>h.amplitude)}]}],
  metrics:[{label:'Componente continua',value:format(mean,unit)},{label:'Fundamental',value:format(base,unit)},{label:'THD',value:Number.isFinite(thd)?(thd*100).toFixed(3)+' %':'—'}],
  table:{head:['Armónico','Frecuencia','Amplitud','Relativa','Fase'],rows:rowsOut.map(h=>[h.harmonic,format(h.frequency,'Hz'),format(h.amplitude,unit),base>0?(h.amplitude/base*100).toFixed(2)+' %':'—',h.phase.toFixed(1)+'°'])},
  warnings:run.warnings,
 };
}

// ---- Sensitivity and worst case --------------------------------------------

const toleranceTypes={resistor:.05,pot:.05,capacitor:.1,electrolytic:.2,inductor:.1};
// Normalized sensitivity (dM/M)/(dp/p) of a DC output to every passive value,
// and the extreme result when all of them move the unfavourable way.
export function sensitivityAnalysis(project,{output,tolerances=null,measure='dc',frequency=1000,source=null,simulation={}}={}){
 if(!output)throw Error('Elegí una señal de salida.');
 const measureOf=candidate=>{
  if(measure==='ac'){const r=acAnalysis(candidate,{source,start:frequency,stop:frequency*1.0001,points:2,outputs:[output],simulation});return r.panels[0].traces[0].y[0];}
  return readOutput(output,simulate(candidate,{...simulation,mode:'dc',faults:false}).readings);
 };
 const nominal=measureOf(project),rows=[];
 for(const c of project.components){
  const tolerance=tolerances?.[c.type]??toleranceTypes[c.type];
  if(tolerance===undefined||!(c.value>0))continue;
  const step=.01,up=measureOf(withValue(project,c.id,'value',c.value*(1+step))),down=measureOf(withValue(project,c.id,'value',c.value*(1-step))),slope=(up-down)/(2*step);
  rows.push({ref:c.ref,value:format(c.value,String(c.unit||'')),tolerance,slope,sensitivity:Math.abs(nominal)>1e-15?slope/nominal:NaN,swing:Math.abs(slope)*tolerance});
 }
 if(!rows.length)throw Error('El circuito no tiene resistencias, capacitores ni inductores que variar.');
 rows.sort((a,b)=>b.swing-a.swing);
 const swing=rows.reduce((sum,r)=>sum+r.swing,0),unit=measure==='ac'?'dB':output.unit||'V',show=v=>measure==='ac'?v.toFixed(2)+' dB':format(v,unit);
 return {
  type:'sensitivity',
  metrics:[{label:'Nominal',value:show(nominal)},{label:'Peor caso mínimo',value:show(nominal-swing)},{label:'Peor caso máximo',value:show(nominal+swing)}],
  table:{head:['Componente','Valor','Tolerancia','Sensibilidad','Variación'],rows:rows.map(r=>[r.ref,r.value,'±'+(r.tolerance*100).toFixed(0)+' %',Number.isFinite(r.sensitivity)?r.sensitivity.toFixed(3):'—','±'+show(r.swing).replace(/^-/,'')])},
  warnings:[],
 };
}

export function runAnalysis(project,request){
 switch(request.type){
  case 'noise':return noiseAnalysis(project,request);
  case 'fourier':return fourierAnalysis(project,request);
  case 'sensitivity':return sensitivityAnalysis(project,request);
  case 'ac':return acAnalysis(project,request);
  case 'dc':return dcSweep(project,request);
  case 'parameter':return parameterSweep(project,request);
  case 'montecarlo':return monteCarlo(project,request);
  case 'thevenin':return thevenin(project,request);
  case 'op':return operatingPoint(project,request);
  default:throw Error('Análisis desconocido');
 }
}
