// Frequency-domain and multi-run analyses built on top of the time-domain engine.
//
// Every analysis returns the same plain structure, so one plot component can
// draw all of them and the result can cross the worker boundary unchanged:
//   {type, x:{label,unit,scale}, panels:[{label,unit,traces:[{name,x,y}]}], metrics, warnings}

import {simulate,topology} from './engine.mjs';
import {LinearSolver,solveComplex} from './solver.mjs';
import {resistance} from './controls.mjs';
import {format,byType} from './catalog.mjs';

const TWO_PI=2*Math.PI;

export const sweepProperties={
 value:'Valor',frequency:'Frecuencia',position:'Posición',temperature:'Temperatura',illumination:'Iluminación',offset:'Offset',duty:'Ciclo de trabajo',
};
const notSweepable=new Set(['ground','probe','netlabel','voltmeter','ammeter','ohmmeter','switch','button','logic','dip','limitswitch']);

// Numeric properties of the circuit that a sweep can drive.
export function sweepTargets(project){
 const targets=[];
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

function withValue(project,component,property,value){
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
function reactivePatches(project,top,size){
 const patches=[],approximated=[];
 for(const c of project.components){
  const ns=top.cp[c.id];
  if(['capacitor','electrolytic'].includes(c.type))patches.push((re,im,w)=>stampAdmittance(re,im,size,ns[0],ns[1],0,w*c.value));
  else if(c.type==='inductor')patches.push((re,im,w)=>{stampAdmittance(re,im,size,ns[0],ns[1],-1e6,0);stampAdmittance(re,im,size,ns[0],ns[1],0,-1/(w*c.value));});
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
function opampPoles(project,top,lin){
 const voltageSources=new Map(lin.sources.map((id,i)=>[id,lin.nodes+i]));
 return project.components.filter(c=>c.type==='opamp'&&c.gbw>0&&voltageSources.has(c.id)).map(c=>({row:voltageSources.get(c.id),plus:top.cp[c.id][0],minus:top.cp[c.id][1],gain:c.value,gbw:c.gbw}));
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
 const op=simulate(project,{...simulation,mode:'dc',linearize:true}),lin=op.linearization,top=op.topology,{size,nodes}=lin;
 const {patches,approximated}=reactivePatches(project,top,size),poles=opampPoles(project,top,lin);
 const base=new Float64Array(size*size);
 for(let i=0;i<size;i++)base.set(lin.matrix[i],i*size);
 const branch=lin.sources.indexOf(stimulus.id),ns=top.cp[stimulus.id];
 if(branch<0&&stimulus.type!=='current')throw Error('Esa fuente no puede usarse como estímulo AC.');
 const frequency=sweepValues(start,stop,points,'log'),values=outputs.map(()=>({re:[],im:[]}));
 for(const f of frequency){
  const w=TWO_PI*f,re=base.slice(),im=new Float64Array(size*size),bRe=new Float64Array(size),bIm=new Float64Array(size);
  for(const patch of patches)patch(re,im,w);
  for(const pole of poles){
   // Row: V(out) - A(jw)(V+ - V-) = 0 with A(jw) = A0 / (1 + jw A0 / wGBW).
   const [gr,gi]=reciprocal(1,w*pole.gain/(TWO_PI*pole.gbw)),dr=pole.gain*(gr-1),di=pole.gain*gi;
   if(pole.plus>=0){re[pole.row*size+pole.plus]-=dr;im[pole.row*size+pole.plus]-=di;}
   if(pole.minus>=0){re[pole.row*size+pole.minus]+=dr;im[pole.row*size+pole.minus]+=di;}
  }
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
   const point=simulate(withValue(base,target.component,target.property,value),{...simulation,mode:'dc',faults:false,initialGuess:guess});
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

function runOnce(project,analysis,outputs,simulation){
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
 const op=simulate(network,{...simulation,mode:'dc',faults:false,linearize:true}),lin=op.linearization,top=op.topology;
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

export function runAnalysis(project,request){
 switch(request.type){
  case 'ac':return acAnalysis(project,request);
  case 'dc':return dcSweep(project,request);
  case 'parameter':return parameterSweep(project,request);
  case 'montecarlo':return monteCarlo(project,request);
  case 'thevenin':return thevenin(project,request);
  case 'op':return operatingPoint(project,request);
  default:throw Error('Análisis desconocido');
 }
}
