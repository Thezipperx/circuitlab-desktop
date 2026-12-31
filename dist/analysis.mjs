// Frequency-domain and multi-run analyses built on top of the time-domain engine.
//
// Every analysis returns the same plain structure, so one plot component can
// draw all of them and the result can cross the worker boundary unchanged:
//   {type, x:{label,unit,scale}, panels:[{label,unit,traces:[{name,x,y}]}], metrics, warnings}

import {VARIABLE_TARGET,applyVariables,variablesOf} from './variables.mjs';
import {validateProperty} from './project.mjs';
import {simulate,topology} from './engine.mjs';
import {withCables} from './cables.mjs';
import {withFidelity} from './fidelity.mjs';
import {argumentsOf} from './blocks.mjs';
import {efficiencyPlan} from './efficiency.mjs';
import {LinearSolver,solveComplex} from './solver.mjs';
import {resistanceAt} from './controls.mjs';
import {ratingsOf} from './ratings.mjs';
import {format,byType,pins} from './catalog.mjs';
import {modelDefaults} from './model-definitions.mjs';
import {share} from './flat-circuit.mjs';
import {BUCK_GAIN} from './panel-devices.mjs';
import {saturatedCurrent,fluxOf,forwardLaw,bipolarLaw,channelLaw,bodyLaw,hasBody,diodeEvaluate,bjtEvaluate,GMIN} from './semiconductors.mjs';

const BOLTZMANN=1.380649e-23,CHARGE=1.602176634e-19;

const TWO_PI=2*Math.PI;

export const sweepProperties={
 value:'Valor',frequency:'Frecuencia',position:'Posición',temperature:'Temperatura',illumination:'Iluminación',offset:'Offset',duty:'Ciclo de trabajo',
};
const notSweepable=new Set(['ground','probe','netlabel','note','wattmeter','bsource','voltmeter','ammeter','ohmmeter','switch','button','logic','dip','limitswitch','encoder']);

// Numeric properties of the circuit that a sweep can drive.
export function sweepTargets(project){
 const values=variablesOf(project),targets=[{component:TEMPERATURE_TARGET,property:'temperature',label:'Temperatura del circuito',value:27,unit:'°C'},...(project.variables||[]).filter(v=>Object.hasOwn(values,v.name)).map(v=>({component:VARIABLE_TARGET,property:v.name,label:'Variable '+v.name,value:values[v.name],unit:''}))];
 for(const c of project.components){
  if(notSweepable.has(c.type))continue;if(c.type==='block'){for(const {key,name,value}of argumentsOf(c))targets.push({component:c.id,property:key,label:c.ref+' · '+name,value,unit:''});continue;}
  for(const [property,label] of Object.entries(sweepProperties))if(Number.isFinite(c[property])&&!(property==='value'&&byType[c.type]?.model==='symbol'))targets.push({component:c.id,property,label:c.ref+' · '+label,value:c[property],unit:property==='value'?String(c.unit||'').split(' ')[0]:property==='frequency'?'Hz':''});
 }
 return targets;
}

export function stimulusSources(project){
 return project.components.filter(c=>['ac','funcgen','dc','battery','pulse','clock','pwl','current','isource'].includes(c.type));
}
const givesCurrent=c=>['current','isource'].includes(c.type);
/** The branch that a stimulus drives, or -1 for one that pushes a current. A passive part excites nothing. */
function drivenBy(stimulus,lin){const branch=lin.sources.indexOf(stimulus.id);if(branch<0&&!givesCurrent(stimulus))throw Error(`${stimulus.ref} no puede ser el estímulo: elegí una fuente de tensión o de corriente.`);return branch;}
/** A target to sweep, with its name and its unit also when it only says which one it is. */
const described=(project,target)=>target?.component&&target.property&&(target.label===undefined||target.unit===undefined)?{...sweepTargets(project).find(t=>t.component===target.component&&t.property===target.property),...target}:target;

/** The circuit that the level of fidelity asks for, and the rest of the settings: from there on it is a circuit like any other. It is
 * asked for with the values already in their place, because the usual defects of a part go with what it is worth. */
const asReal=(project,{typical,cables,...simulation}={})=>[withFidelity(project,{typical,cables}),simulation];
/** What is joined to what in the circuit that is calculated: with a level where every wire counts, each terminal has its own voltage. */
export const realTopology=(project,simulation={})=>{const [real,{automaticReference=true}]=asReal(project,simulation);return topology(real,{automaticReference});};
// Default observation points: every net once, then the sources' current.
export function availableOutputs(project,simulation={}){
 let top;try{top=realTopology(project,simulation);}catch{return [];}
 const seen=new Set([-1]),outputs=[];
 for(const c of project.components){
  if(c.type==='ground')continue;
  top.cp[c.id].forEach((node,terminal)=>{
   if(seen.has(node))return;
   seen.add(node);
   // A net with a label is measured there, and with that name.
   const named=project.components.find(o=>o.type==='netlabel'&&top.cp[o.id][0]===node);
   outputs.push({kind:'node',component:(named||c).id,terminal:named?0:terminal,node,label:'V('+(named?.net||named?.ref||c.ref+'.'+(terminal+1))+')',unit:'V'});
  });
 }
 for(const c of project.components){
  if(['ground','probe','netlabel'].includes(c.type))continue;
  if(top.cp[c.id].length===2)outputs.push({kind:'drop',component:c.id,label:'V('+c.ref+')',unit:'V'});
  if(top.cp[c.id].length===2&&!['voltmeter','kicadpart'].includes(c.type))outputs.push({kind:'current',component:c.id,label:'I('+c.ref+')',unit:'A'});
 }
 return outputs;
}
export const TEMPERATURE_TARGET='__temperature';
function withValue(project,component,property,value){
 if(component===TEMPERATURE_TARGET)return {...project,sweepTemperature:value};
 if(component===VARIABLE_TARGET){const {project:next,problems}=applyVariables(project,{overrides:{[property]:value},check:(c,key,v)=>validateProperty(c,key,v)});if(problems.length)throw Error(`Con ${property} = ${value}, ${problems[0]}`);return next;}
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

const DIODES=['diode','schottky','led','zener'],BIPOLARS=['npn','pnp'],CHANNELS=['nmos','pmos'],FIELD_EFFECT=['jfet','pjfet','nmosdep'];
/** The temperature of a part: its own when it heats up, or that of the circuit. */
const heatOf=(readings,c,temperature)=>[...DIODES,...BIPOLARS,...CHANNELS].includes(c.type)&&Number.isFinite(readings[c.id]?.temperature)?readings[c.id].temperature:temperature;
/** The junction of a diode around the point where it works: its resistance in series, its conductance and the time that its charge takes. */
function junctionAround(c,reading,celsius){
 const {saturation,nvt,rs}=forwardLaw(c,ratingsOf(c).onResistance||.5,celsius),{current=0,voltage=0}=reading||{};return {rs,g:Math.max(0,(current-GMIN*voltage+saturation)/nvt),transit:c.transitTime||0};
}
/** The body diode of a MOSFET, the same way. Its voltage goes from the source to the drain. */
function bodyAround(c,reading,celsius){
 const s=c.type==='pmos'?-1:1,[vd=0,,vs=0]=reading?.pinVoltages||[],v=s*(vs-vd);if(!hasBody(c)||!(v>0))return null;
 const law=bodyLaw(c,celsius),{current}=diodeEvaluate(v,law);return {rs:law.rs,g:(current-GMIN*v+law.saturation)/law.nvt,transit:c.bodyTransit||0,current};
}
/** What it lets through at a frequency. Its charge is behind the resistance: however fast it goes, that one stays. */
const throughJunction=({rs,g,transit},w)=>{const b=g*w*transit,[dr,di]=reciprocal(1+rs*g,rs*b);return product(g,b,dr,di);};
// The coils of a part between its pins, each one with a resistance and an inductance: at rest only the first is there.
const COILS={relay:[[0,1]],relay2:[[0,1]],relaylatch:[[0,1],[2,3]],stepper:[[0,1],[2,3]],stepper6:[[0,1],[2,1],[3,4],[5,4]]};
/** The admittances of three coupled windings at a frequency, by rows: the inverse of R + jωM. */
function windingsAt({primaryInductance:lp,value,ratio2,coupling,windingResistance},w){
 const L=[lp,lp/value**2,lp/ratio2**2],columns=L.map((_,k)=>{const re=new Float64Array(9),im=new Float64Array(9),one=new Float64Array(3);for(let i=0;i<3;i++)for(let j=0;j<3;j++)im[3*i+j]=w*(i===j?L[i]:coupling*Math.sqrt(L[i]*L[j]));re[0]=re[4]=re[8]=windingResistance;one[k]=1;return solveComplex(re,im,one,new Float64Array(3),3);});
 return L.map((_,i)=>columns.map(q=>[q.re[i],q.im[i]]));
}
// Elements whose admittance depends on frequency. The DC Jacobian already holds
// their static part, which each patch removes before adding the complex value.
function reactivePatches(project,top,size,readings={},temperature=27,physical=true){
 const patches=[],approximated=[],still=[];let owner=null;const add=stamp=>patches.push(Object.assign(stamp,{part:owner}));
 for(const c of withCables(project).components){
  const ns=top.cp[c.id];owner=c.id;
  // As in the time domain, the semiconductors only have charges when they have their curves.
  if(physical&&DIODES.includes(c.type)&&(c.junctionCapacitance>0||c.transitTime>0)){
   const junction=junctionAround(c,readings[c.id],heatOf(readings,c,temperature)),still=junction.g/(1+junction.rs*junction.g),across=c.junctionCapacitance||0;
   add((re,im,w)=>{const [yr,yi]=junction.transit?throughJunction(junction,w):[still,0];stampAdmittance(re,im,size,ns[0],ns[1],yr-still,yi+w*across);});
  }
  if(physical&&BIPOLARS.includes(c.type)&&(c.cje>0||c.cjc>0||c.transitTime>0||c.reverseTransitTime>0)){
   // The charge of the base follows the current of each junction: that of the collector counts when it saturates.
   const s=c.type==='pnp'?-1:1,[vc,vb,ve]=readings[c.id]?.pinVoltages||[0,0,0],e=bjtEvaluate(s*(vb-ve),s*(vb-vc),bipolarLaw(c,heatOf(readings,c,temperature))),cbe=(c.cje||0)+(c.transitTime||0)*e.gForward,cbc=(c.cjc||0)+(c.reverseTransitTime||0)*e.gReverse;
   add((re,im,w)=>{stampAdmittance(re,im,size,ns[1],ns[2],0,w*cbe);stampAdmittance(re,im,size,ns[1],ns[0],0,w*cbc);});
  }
  if(physical&&CHANNELS.includes(c.type)&&(c.cgs>0||c.cgd>0))add((re,im,w)=>{stampAdmittance(re,im,size,ns[1],ns[2],0,w*(c.cgs||0));stampAdmittance(re,im,size,ns[1],ns[0],0,w*(c.cgd||0));});
  if(physical&&CHANNELS.includes(c.type)&&c.bodyTransit>0){
   const body=bodyAround(c,readings[c.id],heatOf(readings,c,temperature));
   if(body){const still=body.g/(1+body.rs*body.g);add((re,im,w)=>{const [yr,yi]=throughJunction(body,w);stampAdmittance(re,im,size,ns[2],ns[0],yr-still,yi);});}
  }
  if(['capacitor','electrolytic'].includes(c.type))add(c.esr>0?(re,im,w)=>{const [yr,yi]=reciprocal(c.esr,-1/(w*c.value));stampAdmittance(re,im,size,ns[0],ns[1],yr,yi);}:(re,im,w)=>stampAdmittance(re,im,size,ns[0],ns[1],0,w*c.value));
  else if(c.type==='inductor'){const slope=c.coreSaturation>0?saturatedCurrent(fluxOf(readings[c.id]?.current||0,c.coreSaturation),c.coreSaturation).slope:1,wire=c.windingResistance>0?c.windingResistance:0;add((re,im,w)=>{stampAdmittance(re,im,size,ns[0],ns[1],-(wire?1/wire:1e6),0);const [yr,yi]=wire?reciprocal(wire,w*c.value/slope):[0,-slope/(w*c.value)];stampAdmittance(re,im,size,ns[0],ns[1],yr,yi);});}
  else if(c.type==='ferrite')add((re,im,w)=>{const dc=c.dcResistance??.1,x=w*c.value/(TWO_PI*(c.cornerFrequency??3e7)),norm=c.value**2+x*x,[yr,yi]=reciprocal(dc+c.value*x*x/norm,c.value**2*x/norm);stampAdmittance(re,im,size,ns[0],ns[1],yr-1/dc,yi);});
  else if(c.type==='speaker')add((re,im,w)=>{stampAdmittance(re,im,size,ns[0],ns[1],-1/c.value,0);const [yr,yi]=reciprocal(c.value,w*(c.inductance??.0002));stampAdmittance(re,im,size,ns[0],ns[1],yr,yi);});
  else if(COILS[c.type]){
   const {windingResistance:r,inductance}={...modelDefaults(c.type),...c};if(/^stepper/.test(c.type))still.push(c.ref);
   add((re,im,w)=>{const [yr,yi]=reciprocal(r,w*inductance);for(const [p,n]of COILS[c.type])stampAdmittance(re,im,size,ns[p],ns[n],yr-1/r,yi);});
  }
  else if(c.type==='crystal')add((re,im,w)=>{
   const cm=c.motionalCapacitance??20e-15,L=1/((TWO_PI*c.value)**2*cm),[yr,yi]=reciprocal(c.seriesResistance??30,w*L-1/(w*cm));
   stampAdmittance(re,im,size,ns[0],ns[1],yr-1e-12,yi+w*(c.parallelCapacitance??3e-12));
  });
  else if(c.type==='transformer')add((re,im,w)=>{
   const r=c.windingResistance??1,lp=c.primaryInductance??1,ls=lp/c.value**2,m=(c.coupling??.999)*Math.sqrt(lp*ls);
   stampAdmittance(re,im,size,ns[0],ns[1],-1/r,0);stampAdmittance(re,im,size,ns[2],ns[3],-1/r,0);
   // Y = Z^-1 for Z = [[r+jwLp, jwM],[jwM, r+jwLs]].
   const [dr,di]=(()=>{const [ar,ai]=product(r,w*lp,r,w*ls),[br,bi]=product(0,w*m,0,w*m);return [ar-br,ai-bi];})(),[ir,ii]=reciprocal(dr,di);
   const [y11r,y11i]=product(r,w*ls,ir,ii),[y22r,y22i]=product(r,w*lp,ir,ii),[y12r,y12i]=product(0,-w*m,ir,ii);
   stampAdmittance(re,im,size,ns[0],ns[1],y11r,y11i);stampAdmittance(re,im,size,ns[2],ns[3],y22r,y22i);
   stampTransadmittance(re,im,size,ns[0],ns[1],ns[2],ns[3],y12r,y12i);stampTransadmittance(re,im,size,ns[2],ns[3],ns[0],ns[1],y12r,y12i);
  });
  else if(c.type==='transformer2'){
   const own={...modelDefaults(c.type),...c},r=own.windingResistance;
   add((re,im,w)=>windingsAt(own,w).forEach((row,i)=>row.forEach(([yr,yi],j)=>{
    if(i===j)stampAdmittance(re,im,size,ns[2*i],ns[2*i+1],yr-1/r,yi);else stampTransadmittance(re,im,size,ns[2*i],ns[2*i+1],ns[2*j],ns[2*j+1],yr,yi);
   })));
  }
  else if(c.type==='buckmodule'){
   // Its output capacitor and the integrator of its error, that at rest has the gain of the model and falls with the frequency.
   const {outputEsr,outputCapacitance,bandwidth,outputResistance}={...modelDefaults(c.type),...c},[,,out,back,fb]=ns,regulating=readings[c.id]?.meta?.regulating;
   add((re,im,w)=>{
    const [yr,yi]=reciprocal(outputEsr,-1/(w*outputCapacitance));stampAdmittance(re,im,size,out,back,yr,yi);if(!regulating)return;
    const [gr,gi]=reciprocal(1,w*BUCK_GAIN/(TWO_PI*bandwidth)),g=BUCK_GAIN/outputResistance;stampTransadmittance(re,im,size,out,back,fb,back,g*(gr-1),g*gi);
   });
  }
  else if(['motor','motorac','motor3ac','solenoid','actuator','contactor'].includes(c.type))approximated.push(c.ref);
 }
 return {patches,approximated,still};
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
   const g=1/(c.outputResistance??modelDefaults(c.type).outputResistance);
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

// What is behind an isolated supply hangs from the rest by almost nothing, and the rounding of its own branches is larger than that. As in
// the time domain, the equation of one of its nodes gives way to the sum of all of them, made only of what crosses the border.
function sumIslands(lin,top,patches,poles,re,im,w,scratch){
 if(!lin.islands)return;const {size,islands:{head,rows}}=lin,put=(nodes,stamp)=>{
  const inside=[...new Set(nodes)].filter(n=>n>=0);if(!inside.some(n=>head[n]>=0))return;stamp(scratch.re,scratch.im);
  const sums=new Map();for(const n of inside){const h=head[n]??-1;if(h>=0){if(!sums.has(h))sums.set(h,[new Float64Array(size),new Float64Array(size)]);const [a,b]=sums.get(h);for(let k=0;k<size;k++){a[k]+=scratch.re[n*size+k];b[k]+=scratch.im[n*size+k];}}scratch.re.fill(0,n*size,(n+1)*size);scratch.im.fill(0,n*size,(n+1)*size);}
  for(const [h,[a,b]]of sums)for(let k=0;k<size;k++){re[h*size+k]+=a[k];im[h*size+k]+=b[k];}
 };
 for(const [h,row]of Object.entries(rows)){re.set(row,h*size);im.fill(0,h*size,(+h+1)*size);}
 for(const patch of patches)put(top.cp[patch.part],(a,b)=>patch(a,b,w));for(const pole of poles)put(pole.rows.map(([row])=>row),(a,b)=>stampPoles([pole],a,b,size,w));
}
/** What enters the nodes, for those equations. */
const sumInto=(lin,b)=>{if(lin.islands)for(const h of Object.keys(lin.islands.rows)){let sum=0;lin.islands.head.forEach((at,i)=>{if(at===+h)sum+=b[i];});b[h]=sum;}return b;};
/** The other way: what each node hears from the answers of those equations. */
const spreadFrom=(lin,x)=>{if(lin.islands){const heads=x.slice();lin.islands.head.forEach((h,i)=>{if(h>=0)x[i]=(i===h?0:heads[i])+heads[h];});}return x;};
const blank=size=>({re:new Float64Array(size*size),im:new Float64Array(size*size)});

/** The current of a part, from what it puts in the equations by itself: its conductances at rest and what depends on the frequency. */
function branchCurrent(id,ns,lin,patches,{re,im},w,scratch){
 const own=lin.own[id];if(!own)return [0,0];const {size}=lin,from=own.node*size,mine=patches.filter(p=>p.part===id);for(const patch of mine)patch(scratch.re,scratch.im,w);
 let a=0,b=0;for(let k=0;k<size;k++){const gr=own.row[k]+scratch.re[from+k],gi=scratch.im[from+k];if(gr===0&&gi===0)continue;a+=gr*re[k]-gi*im[k];b+=gr*im[k]+gi*re[k];}
 for(const n of ns)if(n>=0){scratch.re.fill(0,n*size,(n+1)*size);scratch.im.fill(0,n*size,(n+1)*size);}
 return [own.sign*a,own.sign*b];
}
function complexOutput(output,project,top,lin,solution,w,{patches,stimulus,scratch}){
 const {re,im}=solution,at=(vector,node)=>node<0?0:vector[node];
 const c=project.components.find(item=>item.id===output.component);
 if(!c)return [0,0];
 const ns=top.cp[c.id];
 if(output.kind==='node')return [at(re,ns[output.terminal]),at(im,ns[output.terminal])];
 const [p,n]=c.type==='logic'?[ns[1],ns[0]]:ns,vr=at(re,p)-at(re,n),vi=at(im,p)-at(im,n);
 if(output.kind==='drop')return [vr,vi];
 const branch=lin.sources.indexOf(c.id);
 if(branch>=0)return [re[lin.nodes+branch],im[lin.nodes+branch]];
 // An ideal source of current does not move, unless it is the one that drives the circuit.
 if(givesCurrent(c))return [c.id===stimulus.id?1:0,0];
 return branchCurrent(c.id,ns,lin,patches,solution,w,scratch);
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

/** Where a response is the highest, and the frequencies on both sides where it has fallen 3 dB; NaN when it does not. */
export function corners(frequency,db){
 let peak=0;for(let i=1;i<db.length;i++)if(db[i]>db[peak])peak=i;const level=db[peak]-3.0103;let lower=NaN,upper=NaN;
 for(let i=peak;i>0;i--)if(db[i-1]<level&&db[i]>=level){lower=interpolateLog(frequency[i-1],frequency[i],db[i-1],db[i],level);break;}
 for(let i=peak;i<db.length-1;i++)if(db[i+1]<level&&db[i]>=level){upper=interpolateLog(frequency[i],frequency[i+1],db[i],db[i+1],level);break;}
 return {peak,lower,upper};
}
// Corner frequencies, peak and stability margins of one frequency response.
export function bodeMetrics(frequency,db,phase){
 const metrics=[];
 if(!db.length)return metrics;
 const {peak,lower,upper}=corners(frequency,db),reference=db[peak];
 const resonant=peak>0&&peak<db.length-1;
 metrics.push({label:resonant?'Ganancia máxima':'Ganancia en banda',value:reference.toFixed(2)+' dB'});
 if(resonant)metrics.push({label:'Frecuencia del máximo',value:format(frequency[peak],'Hz')});
 if(Number.isFinite(lower))metrics.push({label:'Corte inferior (−3 dB)',value:format(lower,'Hz')});
 if(Number.isFinite(upper))metrics.push({label:'Corte superior (−3 dB)',value:format(upper,'Hz')});
 for(let i=0;i<db.length-1;i++)if(db[i]>=0&&db[i+1]<0){
  const crossing=interpolateLog(frequency[i],frequency[i+1],db[i],db[i+1],0),t=Math.log(crossing/frequency[i])/Math.log(frequency[i+1]/frequency[i]),angle=phase[i]+t*(phase[i+1]-phase[i]);
  metrics.push({label:'Cruce de 0 dB',value:format(crossing,'Hz')});
  // Relative to the low-frequency phase, so an inverting stage does not read 180° high.
  metrics.push({label:'Margen de fase',value:(180+angle-phase[0]).toFixed(1)+'°'});
  break;
 }
 return metrics;
}

export function acAnalysis(drawn,{source,start=10,stop=1e6,points=200,outputs=[],simulation:asked={}}={}){
 const [project,simulation]=asReal(drawn,asked);
 if(!(start>0&&stop>start))throw Error('Definí una frecuencia inicial positiva y menor que la final.');
 if(!outputs.length)throw Error('Elegí al menos una señal de salida.');
 const stimulus=project.components.find(c=>c.id===source);
 if(!stimulus)throw Error('Elegí la fuente que excita el circuito.');
 const op=simulate(project,{...simulation,mode:'dc',linearize:true,own:outputs.filter(o=>o.kind==='current').map(o=>o.component)}),lin=op.linearization,top={...op.topology,cp:lin.cp},{size,nodes}=lin,scratch=lin.islands||outputs.some(o=>o.kind==='current')?blank(size):null;
 const {patches,approximated,still}=reactivePatches(project,top,size,op.readings,simulation.temperature,lin.physical),poles=opampPoles(project,top,lin,op.readings);
 const base=new Float64Array(size*size);
 for(let i=0;i<size;i++)base.set(lin.matrix[i],i*size);
 const branch=drivenBy(stimulus,lin),ns=top.cp[stimulus.id];
 const frequency=sweepValues(start,stop,points,'log'),values=outputs.map(()=>({re:[],im:[]}));
 for(const f of frequency){
  const w=TWO_PI*f,re=base.slice(),im=new Float64Array(size*size),bRe=new Float64Array(size),bIm=new Float64Array(size);
  for(const patch of patches)patch(re,im,w);
  stampPoles(poles,re,im,size,w);
  sumIslands(lin,top,patches,poles,re,im,w,scratch);
  if(branch>=0)bRe[nodes+branch]=1;
  else{if(ns[0]>=0)bRe[ns[0]]-=1;if(ns[1]>=0)bRe[ns[1]]+=1;}
  sumInto(lin,bRe);
  const solution=solveComplex(re,im,bRe,bIm,size);
  outputs.forEach((output,i)=>{const [a,b]=complexOutput(output,project,top,lin,solution,w,{patches,stimulus,scratch});values[i].re.push(a);values[i].im.push(b);});
 }
 const magnitude=[],phase=[];
 outputs.forEach((output,i)=>{
  const {re,im}=values[i],db=re.map((a,k)=>20*Math.log10(Math.max(Math.hypot(a,im[k]),1e-30)));
  magnitude.push({name:output.label,x:frequency,y:db});
  phase.push({name:output.label,x:frequency,y:unwrap(re.map((a,k)=>Math.atan2(im[k],a)*180/Math.PI))});
 });
 const warnings=[...op.warnings];
 if(approximated.length)warnings.push('Respuesta AC aproximada con el modelo estático de '+approximated.join(', ')+'.');
 if(still.length)warnings.push('Respuesta AC con el rotor quieto en '+still.join(', ')+'.');
 return {
  type:'ac',
  title:`Respuesta en frecuencia · estímulo 1 ${givesCurrent(stimulus)?'A':'V'} en ${stimulus.ref}`,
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

/** The same analysis in pieces that do not need each other: `count` says how many, `run` does one and `finish` puts all of them
 * together, in order. What comes out is the same on one thread and on several. */
const inOrder=plan=>plan.finish(Array.from({length:plan.count},(_,i)=>plan.run(i)));
export const dcSweep=(project,request)=>inOrder(dcPlan(project,request));
function dcPlan(project,{target,start,stop,points=101,scale='linear',second=null,outputs=[],simulation={}}={}){
 if(!target?.component||!target?.property||second&&(!second.component||!second.property))throw Error('Elegí qué valor barrer.');
 target=described(project,target);second=described(project,second);
 if(!outputs.length)throw Error('Elegí al menos una señal de salida.');
 const inner=sweepValues(start,stop,points,scale),outer=second?sweepValues(second.start,second.stop,second.points||5,'linear'):[null];
 // Each point starts from the one before it: a curve is one piece.
 const run=k=>{
  const level=outer[k],warnings=new Set(),base=level===null?project:withValue(project,second.component,second.property,level);
  const rows=outputs.map(()=>[]);let guess=null;
  for(const value of inner){
   const variant=withValue(base,target.component,target.property,value),point=simulate(variant,{...simulation,...temperatureOf(variant),mode:'dc',faults:false,initialGuess:guess});
   guess=point.state.solution;
   outputs.forEach((output,i)=>rows[i].push(readOutput(output,point.readings)));
   for(const w of point.warnings)warnings.add(w);
  }
  return {rows,warnings:[...warnings]};
 };
 return {count:outer.length,run,finish:runs=>{
  const traces=runs.flatMap(({rows},k)=>outputs.map((output,i)=>({name:output.label+(outer[k]===null?'':' · '+format(outer[k],second.unit||'')),x:inner,y:rows[i],unit:output.unit}))),warnings=new Set(runs.flatMap(r=>r.warnings));
  return {
  type:'dc',title:'Barrido DC',
  x:{label:target.label||target.property,unit:target.unit||'',scale},
  panels:panelsByUnit(traces,outputs),
  metrics:traces.length===1?scalarMetrics(traces[0]):[],
  warnings:[...warnings],
  };
 }};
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
  const [{traces:size}]=result.panels;return {x:size[0].x,columns:size.map(t=>t.y),metrics:size.map(t=>corners(t.x,t.y).upper),warnings:result.warnings};
 }
 if(analysis.type==='dc'){
  const point=simulate(project,{...simulation,mode:'dc',faults:false});
  const levels=outputs.map(o=>readOutput(o,point.readings));return {x:null,columns:levels.map(v=>[v]),metrics:levels,warnings:point.warnings};
 }
 const run=simulate(project,{...simulation,mode:'transient',duration:analysis.duration,steps:analysis.steps,faults:false,compactCapture:true});
 const rows=run.series.filter(s=>!s.event&&!s.synthetic);
 return {x:rows.map(s=>s.time),columns:outputs.map(o=>rows.map(s=>readOutput(o,s.readings))),metrics:outputs.map(o=>readOutput(o,run.readings)),warnings:run.warnings};
}
function axisFor(analysis){
 if(analysis.type==='ac')return {label:'Frecuencia',unit:'Hz',scale:'log'};
 return {label:'Tiempo',unit:'s',scale:'linear'};
}

export const parameterSweep=(project,request)=>inOrder(parameterPlan(project,request));
function parameterPlan(project,{target,values,analysis,outputs=[],simulation={}}={}){
 if(!target?.component||!target?.property)throw Error('Elegí qué parámetro variar.');
 if(!Array.isArray(values)||values.length<1||values.length>40)throw Error('Usá entre 1 y 40 valores.');
 if(!outputs.length)throw Error('Elegí al menos una señal de salida.');
 target=described(project,target);
 const ac=analysis.type==='ac',dc=analysis.type==='dc',several=outputs.length>1,name=(output,tag)=>(several?output.label+' · ':'')+tag;
 // At rest each value gives one point: together they are a curve against what was moved.
 const list=dc?[...values].sort((a,b)=>a-b):values,run=k=>runOnce(withValue(project,target.component,target.property,list[k]),analysis,outputs,simulation);
 return {count:list.length,run,finish:runs=>{
 const traces=[],summary=[],warnings=new Set(),levels=outputs.map(()=>[]);
 for(const [k,run]of runs.entries()){
  const tag=format(list[k],target.unit||'');for(const w of run.warnings||[])warnings.add(w);
  outputs.forEach((output,i)=>{
   if(dc)levels[i].push(run.columns[i][0]);else traces.push({name:name(output,tag),x:run.x,y:run.columns[i],unit:ac?'dB':output.unit});
   const level=run.metrics[i];if(!i||dc)summary.push({label:(ac?'Corte superior · ':dc?'':'Valor final · ')+name(output,tag),value:Number.isFinite(level)?format(level,ac?'Hz':output.unit):'—'});
  });
 }
 if(dc)outputs.forEach((output,i)=>traces.push({name:output.label,x:list,y:levels[i],unit:output.unit}));
 return {
  type:'parameter',title:'Barrido paramétrico de '+(target.label||target.property),
  x:dc?{label:target.label||target.property,unit:target.unit||'',scale:'linear'}:axisFor(analysis),
  panels:ac?[{label:'Magnitud',unit:'dB',traces}]:panelsByUnit(traces,outputs),
  metrics:summary,warnings:[...warnings],
 };
 }};
}

const DRAW=0x6D2B79F5;
/** Random numbers that repeat with their seed. `skip` starts after that many of them. */
function seededRandom(seed,skip=0){
 let state=(seed>>>0)+Math.imul(skip,DRAW)>>>0;
 return ()=>{state=state+DRAW>>>0;let t=state;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
}
function normal(random){
 // Box-Muller; 1-u keeps the logarithm finite.
 return Math.sqrt(-2*Math.log(1-random()))*Math.cos(TWO_PI*random());
}
const toleranceGroups={resistor:'resistor',pot:'resistor',capacitor:'capacitor',electrolytic:'capacitor',inductor:'inductor'};

export const monteCarlo=(project,request)=>inOrder(monteCarloPlan(project,request));
function monteCarloPlan(project,{runs=50,tolerances={resistor:.05,capacitor:.1,inductor:.1},distribution='gaussian',seed=1,analysis,outputs=[],simulation={}}={}){
 if(!Number.isInteger(runs)||runs<2||runs>500)throw Error('Usá entre 2 y 500 corridas.');
 if(!outputs.length)throw Error('Elegí al menos una señal de salida.');
 const ac=analysis.type==='ac',dc=analysis.type==='dc',several=outputs.length>1,toleranceOf=c=>{const group=toleranceGroups[c.type];return !group?0:c.tolerance>0?c.tolerance/100:tolerances[group]>0?tolerances[group]:0;};
 // Every run takes the same amount of random numbers: each one can be done without those before it.
 const draws=project.components.filter(toleranceOf).length*(distribution==='uniform'?1:2);
 const vary=(value,tolerance,random)=>{
  const factor=distribution==='uniform'?(2*random()-1):Math.max(-1,Math.min(1,normal(random)/3));
  return value*(1+tolerance*factor);
 };
 const run=k=>{const random=seededRandom(seed,k*draws);return runOnce({...project,components:project.components.map(c=>{const tolerance=toleranceOf(c);return tolerance?{...c,value:vary(c.value,tolerance,random)}:c;})},analysis,outputs,simulation);};
 return {count:runs,run,finish:results=>{
 const traces=outputs.map(()=>[]),metrics=outputs.map(()=>[]),warnings=new Set();
 for(const [run,result]of results.entries()){
  for(const w of result.warnings||[])warnings.add(w);
  outputs.forEach((_,i)=>{if(!dc)traces[i].push({name:'Corrida '+(run+1),x:result.x,y:result.columns[i]});metrics[i].push(result.metrics[i]);});
 }
 const what=ac?' (corte superior)':dc?'':' (valor final)',kind=unit=>ac?'Magnitud':unit==='A'?'Corriente':unit==='W'?'Potencia':'Tensión',figures=outputs.flatMap((output,i)=>{
  const valid=metrics[i].filter(Number.isFinite),unit=ac?'Hz':output.unit,name=several?output.label+' · ':'';if(!valid.length)return [];
  const mean=valid.reduce((sum,v)=>sum+v,0)/valid.length,deviation=Math.sqrt(valid.reduce((sum,v)=>sum+(v-mean)**2,0)/Math.max(1,valid.length-1));
  return [{label:name+(name?'media':'Media')+what,value:format(mean,unit)},{label:name+(name?'desvío estándar':'Desvío estándar'),value:format(deviation,unit)},{label:name+(name?'mínimo':'Mínimo'),value:format(Math.min(...valid),unit)},{label:name+(name?'máximo':'Máximo'),value:format(Math.max(...valid),unit)}];
 });
 return {
  type:'montecarlo',title:'Monte Carlo · '+runs+' corridas',
  // At rest a run is a point: what is drawn is how it changes from one run to the next.
  x:dc?{label:'Corrida',unit:'',scale:'linear'}:axisFor(analysis),
  panels:dc?panelsByUnit(outputs.map((o,i)=>({name:o.label,x:metrics[i].map((_,k)=>k+1),y:metrics[i],unit:o.unit})),outputs):outputs.map((o,i)=>({label:kind(o.unit)+(several?' · '+o.label:''),unit:ac?'dB':o.unit,traces:traces[i],overlay:true})),
  metrics:figures,
  histogram:metrics[0].filter(Number.isFinite),histogramUnit:ac?'Hz':outputs[0].unit,
  warnings:[...warnings],
 };
 }};
}

// ---- Port equivalents ------------------------------------------------------

// Thevenin equivalent seen between two nets. The resistance comes from the same
// Jacobian the DC solution converged on, so it is the small-signal value when
// the network contains non-linear devices.
// A load that is taken away leaves its terminals when the port is between them: that is what it saw, with the cables that reach it.
export function thevenin(project,{positive,negative=null,exclude=null,simulation={}}={}){
 const load=exclude?project.components.find(c=>c.id===exclude):null,stays=a=>load&&a?.component===load.id?{component:`${load.id}#${a.terminal}`,terminal:0}:a,left=load?[...new Set([positive,negative].filter(a=>a?.component===load.id).map(a=>a.terminal))].map(i=>({...byType.probe,id:`${load.id}#${i}`,ref:load.ref,x:load.x,y:load.y,rotation:0,ends:[pins(load)[i]]})):[];
 const network=load?{...project,components:[...project.components.filter(c=>c!==load),...left]}:project;positive=stays(positive);negative=stays(negative);
 const op=simulate(network,{...simulation,mode:'dc',faults:false,linearize:true}),lin=op.linearization,top={...op.topology,cp:lin.cp};
 const node=anchor=>anchor?top.cp[anchor.component]?.[anchor.terminal]??-1:-1,p=node(positive),n=node(negative);
 if(p===n)throw Error('Elegí dos nodos distintos.');
 const at=(x,i)=>i<0?0:x[i],voltage=at(lin.solution,p)-at(lin.solution,n);
 const solver=new LinearSolver(lin.size),b=new Array(lin.size).fill(0);
 if(p>=0)b[p]=1;
 if(n>=0)b[n]=-1;
 const z=solver.solve(lin.islands?lin.matrix.map((row,i)=>lin.islands.rows[i]||row):lin.matrix,sumInto(lin,b)),impedance=at(z,p)-at(z,n);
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

// Active parts whose noise is not in their models: the result says so instead of looking quieter than the circuit is.
const QUIET=new Set(['opamp','opampsupply','comparator','lm393','inamp','inampsupply','audioamp','tl431','lm317','regulator','regulatorneg','igbt','npnbias','pnpbias','dualdiode','rgbled','bridge','optocoupler','ujt','put','triode','pentode','tubediode']);
// Spectral density of every physical noise source at the operating point, each
// as a current between two nets, in A²/Hz: a number, or what it is at each angular frequency.
function noiseSources(project,top,readings,temperature,physical=true){
 const sources=[],size=(a,b)=>a*a+b*b;
 for(const c of project.components){
  // A thermistor is as hot as what it measures.
  const ns=top.cp[c.id],r=readings[c.id],kelvin=(c.type==='thermistor'?c.temperature??25:heatOf(readings,c,temperature))+273.15;
  if(['resistor','ldr','thermistor','fuse','lamp'].includes(c.type))sources.push({name:c.ref+' térmico',p:ns[0],n:ns[1],density:4*BOLTZMANN*kelvin/resistanceAt(c,temperature)});
  // The resistance inside of a capacitor or of a coil makes noise as any other one, and the rest of the part decides how much gets out.
  else if(['capacitor','electrolytic'].includes(c.type)){if(c.esr>0)sources.push({name:c.ref+' ESR',p:ns[0],n:ns[1],density:w=>4*BOLTZMANN*kelvin*c.esr/size(c.esr,1/(w*c.value))});}
  else if(c.type==='inductor'){if(c.windingResistance>0){const slope=c.coreSaturation>0?saturatedCurrent(fluxOf(r?.current||0,c.coreSaturation),c.coreSaturation).slope:1;sources.push({name:c.ref+' bobinado',p:ns[0],n:ns[1],density:w=>4*BOLTZMANN*kelvin*c.windingResistance/size(c.windingResistance,w*c.value/slope)});}}
  else if(c.type==='pot'){const a=c.value*share(c),b=c.value-a;sources.push({name:c.ref+' A–W',p:ns[0],n:ns[2],density:4*BOLTZMANN*kelvin/a},{name:c.ref+' W–B',p:ns[2],n:ns[1],density:4*BOLTZMANN*kelvin/b});}
  else if(DIODES.includes(c.type)&&physical&&r?.current>0){
   // Its noise starts in the junction, behind the resistance, and that one has its own.
   const junction=junctionAround(c,r,kelvin-273.15),{rs,g,transit}=junction,shot=2*CHARGE*r.current;sources.push({name:c.ref+' disparo',p:ns[0],n:ns[1],density:w=>shot/size(1+rs*g,rs*g*w*transit)},{name:c.ref+' térmico',p:ns[0],n:ns[1],density:w=>4*BOLTZMANN*kelvin*rs*size(...throughJunction(junction,w))});
  }
  else if(DIODES.includes(c.type))sources.push({name:c.ref+' disparo',p:ns[0],n:ns[1],density:2*CHARGE*Math.abs(r?.current||0)});
  else if(['npn','pnp'].includes(c.type)){const [ic,ib]=r?.terminalCurrents||[0,0];sources.push({name:c.ref+' colector',p:ns[0],n:ns[2],density:2*CHARGE*Math.abs(ic)},{name:c.ref+' base',p:ns[1],n:ns[2],density:2*CHARGE*Math.abs(ib)});}
  else if(['nmos','pmos'].includes(c.type)){
   // What goes through its body diode is not in the channel, and has the noise of any junction.
   const body=physical?bodyAround(c,r,kelvin-273.15):null,through=body?(c.type==='pmos'?-1:1)*body.current:0,id=Math.abs((r?.terminalCurrents?.[0]||0)+through),gm=2*Math.sqrt(Math.max(0,id*channelLaw(c,kelvin-273.15).transconductance/2));sources.push({name:c.ref+' canal',p:ns[0],n:ns[2],density:(8/3)*BOLTZMANN*kelvin*gm});
   if(through&&body.current>1e-12)sources.push({name:c.ref+' diodo de cuerpo',p:ns[2],n:ns[0],density:w=>2*CHARGE*body.current/size(1+body.rs*body.g,body.rs*body.g*w*body.transit)});
  }
  else if(FIELD_EFFECT.includes(c.type)){
   // The noise of the whole channel. When it saturates this is 8/3·kT·gm, and with no voltage across it, that of its resistance.
   const s=c.type==='pjfet'?-1:1,[vd,vg,vs]=(r?.pinVoltages||[0,0,0]).map(v=>s*v),cut=Math.abs(c.value),open=vg-Math.min(vd,vs)+cut,far=Math.max(0,1-Math.abs(vd-vs)/open),{idss}={...modelDefaults(c.type),...c};
   if(open>0)sources.push({name:c.ref+' canal',p:ns[0],n:ns[2],density:(8/3)*BOLTZMANN*kelvin*(2*idss/(cut*cut))*open*(1+far+far*far)/(1+far)});
  }
  else if(c.type==='darlington')sources.push({name:c.ref+' colector',p:ns[0],n:ns[2],density:2*CHARGE*Math.abs(r?.current||0)},{name:c.ref+' base',p:ns[1],n:ns[2],density:2*CHARGE*Math.abs(r?.meta?.baseCurrent||0)});
 }
 return sources.filter(s=>(typeof s.density==='function'||s.density>0)&&s.p!==s.n);
}

export function noiseAnalysis(drawn,{source,start=10,stop=1e6,points=120,output,simulation:asked={}}={}){
 const [project,simulation]=asReal(drawn,asked);
 if(!output||output.kind==='current')throw Error('Elegí una tensión de salida para el análisis de ruido.');
 if(!(start>0&&stop>start))throw Error('Definí una frecuencia inicial positiva y menor que la final.');
 const stimulus=project.components.find(c=>c.id===source);
 if(!stimulus)throw Error('Elegí la fuente que se refiere a la entrada.');
 const temperature=simulation.temperature??27,op=simulate(project,{...simulation,mode:'dc',faults:false,linearize:true}),lin=op.linearization,top={...op.topology,cp:lin.cp},{size,nodes}=lin;
 const {patches}=reactivePatches(project,top,size,op.readings,temperature,lin.physical),poles=opampPoles(project,top,lin,op.readings),generators=noiseSources(withCables(project),top,op.readings,temperature,lin.physical);
 if(!generators.length)throw Error('El circuito no tiene fuentes de ruido.');
 const base=new Float64Array(size*size),scratch=lin.islands?blank(size):null;for(let i=0;i<size;i++)base.set(lin.matrix[i],i*size);
 const branch=drivenBy(stimulus,lin),target=project.components.find(c=>c.id===output.component),ns=top.cp[target.id],outP=output.kind==='node'?ns[output.terminal]:ns[0],outN=output.kind==='node'?-1:ns[1];
 const frequency=sweepValues(start,stop,points,'log'),outputDensity=[],inputDensity=[],totals=new Map(generators.map(g=>[g.name,0])),before=new Array(generators.length).fill(0);
 const at=(v,i)=>i<0?0:v[i];
 for(let index=0;index<frequency.length;index++){
  const f=frequency[index],w=TWO_PI*f,re=base.slice(),im=new Float64Array(size*size);
  for(const patch of patches)patch(re,im,w);
  stampPoles(poles,re,im,size,w);
  sumIslands(lin,top,patches,poles,re,im,w,scratch);
  // Forward solve for the gain; adjoint solve for every source's transfer at once.
  const tr=new Float64Array(size*size),ti=new Float64Array(size*size);
  for(let i=0;i<size;i++)for(let j=0;j<size;j++){tr[j*size+i]=re[i*size+j];ti[j*size+i]=im[i*size+j];}
  const bRe=new Float64Array(size),bIm=new Float64Array(size);
  if(branch>=0)bRe[nodes+branch]=1;else{const sn=top.cp[stimulus.id];if(sn[0]>=0)bRe[sn[0]]-=1;if(sn[1]>=0)bRe[sn[1]]+=1;}
  sumInto(lin,bRe);const forward=solveComplex(re,im,bRe,bIm,size),gain=Math.hypot(at(forward.re,outP)-at(forward.re,outN),at(forward.im,outP)-at(forward.im,outN));
  const aRe=new Float64Array(size),aIm=new Float64Array(size);if(outP>=0)aRe[outP]+=1;if(outN>=0)aRe[outN]-=1; // both may be the same net
  const adjoint=solveComplex(tr,ti,aRe,aIm,size);spreadFrom(lin,adjoint.re);spreadFrom(lin,adjoint.im);
  let sum=0;
  for(const [k,g]of generators.entries()){const hr=at(adjoint.re,g.p)-at(adjoint.re,g.n),hi=at(adjoint.im,g.p)-at(adjoint.im,g.n),power=(typeof g.density==='function'?g.density(w):g.density)*(hr*hr+hi*hi);sum+=power;if(index)totals.set(g.name,totals.get(g.name)+.5*(power+before[k])*(f-frequency[index-1]));before[k]=power;}
  outputDensity.push(Math.sqrt(sum));inputDensity.push(gain>1e-15?Math.sqrt(sum)/gain:NaN);
 }
 let band=0;for(let i=1;i<frequency.length;i++)band+=.5*(outputDensity[i]**2+outputDensity[i-1]**2)*(frequency[i]-frequency[i-1]);
 const ranked=[...totals].sort((a,b)=>b[1]-a[1]).slice(0,3),sum=[...totals.values()].reduce((a,b)=>a+b,0)||1;
 const middle=Math.floor(frequency.length/2),quiet=project.components.filter(c=>QUIET.has(c.type)).map(c=>c.ref);
 return {
  type:'noise',title:'Densidad de ruido',
  x:{label:'Frecuencia',unit:'Hz',scale:'log'},
  panels:[{label:'Ruido en la salida',unit:'V/√Hz',scale:'log',traces:[{name:output.label,x:frequency,y:outputDensity}]},{label:'Ruido referido a la entrada',unit:givesCurrent(stimulus)?'A/√Hz':'V/√Hz',scale:'log',traces:[{name:'Entrada',x:frequency,y:inputDensity}]}],
  metrics:[{label:'Ruido total en la banda',value:format(Math.sqrt(band),'V')+' RMS'},{label:'Densidad en '+format(frequency[middle],'Hz'),value:format(outputDensity[middle],'V/√Hz')},...ranked.map(([name,value])=>({label:name,value:(value/sum*100).toFixed(1)+' %'}))],
  warnings:quiet.length?[...op.warnings,'El cálculo no incluye el ruido propio de '+quiet.join(', ')+'.']:op.warnings,
 };
}

// ---- Fourier ----------------------------------------------------------------

// Harmonics over whole periods of the settled waveform, like SPICE .four: a
// direct projection, so no window or leakage affects the reported distortion.
export function fourierAnalysis(project,{output,fundamental,harmonics=9,settle=5,cycles=5,samplesPerCycle=256,simulation={}}={}){
 if(!output)throw Error('Elegí una señal para el análisis de Fourier.');
 if(!(fundamental>0))throw Error('Definí la frecuencia fundamental.');
 if(!Number.isInteger(harmonics)||harmonics<1||harmonics>100)throw Error('Usá entre 1 y 100 armónicos.');
 if(!(settle>=0)||!(cycles>=1)||!(samplesPerCycle>=16))throw Error('Fourier necesita al menos un ciclo de 16 muestras.');
 const total=settle+cycles,steps=Math.min(30000,total*samplesPerCycle),run=simulate(project,{...simulation,initialConditions:'op',mode:'transient',duration:total/fundamental,steps,faults:false,compactCapture:true});
 const rows=run.series.filter(s=>!s.event&&!s.synthetic&&s.time>=settle/fundamental-1e-12),times=rows.map(s=>s.time),values=rows.map(s=>readOutput(output,s.readings)),span=times.at(-1)-times[0];
 if(values.length<16)throw Error('La captura es demasiado corta para Fourier.');
 const project_=(k,fn)=>{let sum=0;for(let i=1;i<values.length;i++){const a=values[i-1]*fn(TWO_PI*k*fundamental*times[i-1]),b=values[i]*fn(TWO_PI*k*fundamental*times[i]);sum+=(a+b)/2*(times[i]-times[i-1]);}return 2*sum/span;};
 const mean=project_(0,()=>1)/2,rowsOut=[];
 for(let k=1;k<=harmonics;k++){const a=project_(k,Math.cos),b=project_(k,Math.sin);rowsOut.push({harmonic:k,frequency:k*fundamental,amplitude:Math.hypot(a,b),phase:Math.atan2(a,b)*180/Math.PI});}
 // What is left of adding thousands of samples up is not a harmonic, and nothing can be compared with it.
 const room=1e-9*values.reduce((most,v)=>Math.max(most,Math.abs(v)),0);for(const h of rowsOut)if(h.amplitude<=room)Object.assign(h,{amplitude:0,phase:0});
 const base=rowsOut[0].amplitude,thd=base>0?Math.sqrt(rowsOut.slice(1).reduce((s,h)=>s+h.amplitude**2,0))/base:NaN,unit=output.unit||'V';
 return {
  type:'fourier',title:'Análisis de Fourier',
  x:{label:'Armónico',unit:'Hz',scale:'linear'},
  panels:[{label:'Amplitud',unit:unit,bars:true,traces:[{name:output.label,x:rowsOut.map(h=>h.frequency),y:rowsOut.map(h=>h.amplitude)}]}],
  metrics:[{label:'Componente continua',value:format(mean,unit)},{label:'Fundamental',value:format(base,unit)},{label:'THD',value:Number.isFinite(thd)?(thd*100).toFixed(3)+' %':'—'}],
  table:{head:['Armónico','Frecuencia','Amplitud','Relativa','Fase'],rows:rowsOut.map(h=>[h.harmonic,format(h.frequency,'Hz'),format(h.amplitude,unit),base>0?(h.amplitude/base*100).toFixed(2)+' %':'—',h.phase.toFixed(1)+'°'])},
  warnings:[...(base>0?[]:[`La señal no tiene componente en ${format(fundamental,'Hz')}: su distorsión no está definida.`]),...run.warnings],
 };
}

// ---- Sensitivity and worst case --------------------------------------------

const toleranceTypes={resistor:.05,pot:.05,capacitor:.1,electrolytic:.2,inductor:.1};
// Normalized sensitivity (dM/M)/(dp/p) of a DC output to every passive value,
// and the extreme result when all of them move the unfavourable way.
export const sensitivityAnalysis=(project,request)=>inOrder(sensitivityPlan(project,request));
function sensitivityPlan(project,{output,tolerances=null,measure='dc',frequency=1000,source=null,simulation={}}={}){
 if(!output)throw Error('Elegí una señal de salida.');
 const measureOf=candidate=>{
  if(measure==='ac'){const r=acAnalysis(candidate,{source,start:frequency,stop:frequency*1.0001,points:2,outputs:[output],simulation});return {value:r.panels[0].traces[0].y[0],warnings:r.warnings};}
  const point=simulate(candidate,{...simulation,mode:'dc',faults:false});return {value:readOutput(output,point.readings),warnings:point.warnings};
 };
 const step=.01,toleranceOf=c=>toleranceTypes[c.type]!==undefined&&c.tolerance>0?c.tolerance/100:tolerances?.[c.type]??toleranceTypes[c.type],moved=project.components.filter(c=>toleranceOf(c)!==undefined&&c.value>0);
 if(!moved.length)throw Error('El circuito no tiene resistencias, capacitores ni inductores que variar.');
 // First as it is, and then each part a little up and a little down.
 const run=k=>{if(!k)return measureOf(project);const c=moved[k-1>>1];return measureOf(withValue(project,c.id,'value',c.value*(k%2?1+step:1-step)));};
 return {count:1+2*moved.length,run,finish:results=>{
 const nominal=results[0].value,rows=[];
 for(const [k,c]of moved.entries()){
  const tolerance=toleranceOf(c),up=results[1+2*k].value,down=results[2+2*k].value,slope=(up-down)/(2*step);
  rows.push({ref:c.ref,value:format(c.value,String(c.unit||'')),tolerance,slope,sensitivity:Math.abs(nominal)>1e-15?slope/nominal:NaN,swing:Math.abs(slope)*tolerance});
 }
 rows.sort((a,b)=>b.swing-a.swing);
 const swing=rows.reduce((sum,r)=>sum+r.swing,0),unit=measure==='ac'?'dB':output.unit||'V',show=v=>measure==='ac'?v.toFixed(2)+' dB':format(v,unit);
 return {
  type:'sensitivity',
  metrics:[{label:'Nominal',value:show(nominal)},{label:'Peor caso mínimo',value:show(nominal-swing)},{label:'Peor caso máximo',value:show(nominal+swing)}],
  table:{head:['Componente','Valor','Tolerancia','Sensibilidad','Variación'],rows:rows.map(r=>[r.ref,r.value,'±'+Number((r.tolerance*100).toPrecision(3))+' %',Number.isFinite(r.sensitivity)?r.sensitivity.toFixed(3):'—','±'+show(r.swing).replace(/^-/,'')])},
  warnings:[...new Set(results.flatMap(r=>r.warnings))],
 };
 }};
}

const powerPlan=(project,request)=>efficiencyPlan(project,{...request,put:(p,t,v)=>withValue(p,t.component,t.property,v),describe:t=>described(project,t)});
const plans={efficiency:powerPlan,dc:dcPlan,parameter:parameterPlan,montecarlo:monteCarloPlan,sensitivity:sensitivityPlan};
/** The analysis in pieces, or nothing when it is a single calculation. */
export const planAnalysis=(project,request)=>Object.hasOwn(plans,request.type)?plans[request.type](project,request):null;
/** `onProgress` hears how far it is, in seconds of the circuit: only an efficiency, which follows it for long, says it. */
export function runAnalysis(project,request,{onProgress=null}={}){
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
  case 'efficiency':return inOrder(powerPlan(project,{...request,onProgress}));
  default:throw Error('Análisis desconocido');
 }
}
