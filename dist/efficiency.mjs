// Where the power of a circuit goes: what comes in, what reaches the load and what each part turns into heat on the way. A converter is
// followed until one stretch is like the one before, and then measured along whole cycles.
import {simulate} from './engine.mjs';
import {withFidelity} from './fidelity.mjs';
import {withBlocks} from './blocks.mjs';
import {switchingTypes,switchingFrequency} from './power-devices.mjs';
import {measureStress} from './stress.mjs';
import {rowsOf as rowsIn,columnsOf,SYNTHETIC} from './packed-series.mjs';
import {format} from './catalog.mjs';
const SOURCES=new Set(['dc','battery','ac','pulse','clock','logic','funcgen','pwl','current','isource','mains','threephase','cell','solarcell']);
const RHYTHM=new Set(['ac','pulse','clock','funcgen','isource','mains','threephase']),STORES=new Set(['capacitor','electrolytic','inductor']),WOUND=new Set(['transformer','transformer2']);
// What is there to be fed, and what only may be: a resistor is the load of a power supply when nothing else is.
const LOADS=new Set(['lamp','bulb','led','motor','motorac','motor3ac','stepper','stepper6','servo','speaker','solenoid','actuator','rgbstrip','rgbled','ws2811','ws2812','buzzer','relay','relay2','contactor']),MAYBE=new Set(['resistor','pot']);
const SWITCHES=new Set(['nmos','pmos','npn','pnp','igbt','darlington','npnbias','pnpbias','nmosdep','vswitch','diode','schottky','zener','scr','triac']);
const silent=new Set(['ground','netlabel','note','probe','voltmeter','block','kicadpart']);
/** How often the circuit repeats itself, from its own sources: {period} of the slowest one, or nothing when nobody says. */
export function cycleOf(parts){
 const known=[];for(const c of parts){if(switchingTypes.has(c.type))known.push(switchingFrequency(c));else if(RHYTHM.has(c.type)&&(c.value!==0||c.type==='mains')&&!(['funcgen','isource'].includes(c.type)&&![0,1,2,3].includes(c.waveform??0)))known.push(c.frequency||(c.type==='mains'||c.type==='threephase'?50:100));}
 const list=[...new Set(known.filter(f=>f>0))].sort((a,b)=>a-b);return list.length?{period:1/list[0],fastest:list.at(-1),controlled:Math.min(...parts.filter(c=>switchingTypes.has(c.type)).map(switchingFrequency)),whole:!parts.some(c=>switchingTypes.has(c.type))&&list.every(f=>Math.abs(f/list[0]-Math.round(f/list[0]))<1e-6*f/list[0])}:null;
}
/** What the capacitors and the coils hold. */
function stored(parts,readings){
 let sum=0;for(const c of parts){const r=readings[c.id];if(!r||!STORES.has(c.type))continue;if(c.type==='inductor')sum+=c.value*r.current**2/2;else{const v=r.voltage-(c.esr>0?c.esr*r.current:0);sum+=c.value*v**2/2;}}return sum;
}
/** What is added up all along a stretch, from its samples as they come: the heat of a resistance inside a coil, a capacitor or a winding, by
 * its current, and what a switch takes while it is closed: a diode, with current the right way; a transistor, with little of the voltage
 * that it has to hold. That one is not known until the end, so what each voltage takes is kept apart, in steps of 1 %. */
class Sums{
 constructor(parts){
  this.span=0;this.at=null;this.list=parts.flatMap(c=>{
   const heat=(c.type==='inductor'?c.windingResistance:c.esr)||0,two=['diode','schottky','zener'].includes(c.type);
   if(STORES.has(c.type))return heat>0?[{c,R:heat,flows:null,before:[0],sum:0}]:[];
   if(WOUND.has(c.type))return [{c,R:c.windingResistance||0,flows:c.type==='transformer2'?[0,2,4]:[0,2],before:[0,0,0],sum:0}];
   return SWITCHES.has(c.type)?[{c,two,ends:c.type==='vswitch'?[2,3]:two?[0,1]:[0,2],before:null,most:0,shut:0,by:new Map()}]:[];
  });this.ids=this.list.map(e=>e.c.id);
 }
 take(piece){
  const columns=columnsOf(piece,this.ids),{time,flags,rows}=piece;
  for(let r=0;r<rows;r++){
   if(flags[r]&SYNTHETIC)continue;const dt=this.at===null?0:time[r]-this.at,first=this.at===null;this.at=time[r];this.span+=dt;
   for(let k=0;k<this.list.length;k++){
    const e=this.list[k],q=columns[k];
    if(e.before&&e.R!==undefined){for(let n=0;n<(e.flows?.length||1);n++){const a=e.before[n],b=e.flows?q.flow(e.flows[n],r):q.current(r);if(!first)e.sum+=(a*a+a*b+b*b)/3*dt;e.before[n]=b;}continue;}
    const v=q.pin(e.ends[0],r)-q.pin(e.ends[1],r),now={v,p:v*q.flow(e.ends[0],r)};e.most=Math.max(e.most,Math.abs(v));if(e.before&&dt>0){this.closed(e,e.before,dt/2);this.closed(e,now,dt/2);}e.before=now;
   }
  }
 }
 closed(e,{v,p},dt){if(e.two){if(v>0)e.shut+=p*dt;return;}const at=stepOf(Math.abs(v));e.by.set(at,(e.by.get(at)||0)+p*dt);}
 of(c){return this.list.find(e=>e.c===c);}
 heat(c){const e=this.of(c);return e&&this.span>0?e.R*e.sum/this.span:0;}
 conducted(c){const e=this.of(c);if(!e||!(this.span>0))return 0;let sum=e.shut;const top=stepOf(.12*e.most);for(const [at,energy]of e.by)if(at<=top)sum+=energy;return Math.max(0,sum/this.span);}
}
const stepOf=v=>v>0?Math.floor(Math.log2(v)*64):-1e6;
/** What the capacitors and the coils are still taking on their way to where they will end, at the highest voltage and current around: one that
 * has only begun to charge holds next to nothing, and yet the circuit is far from its final state. */
function drift(parts,now,from){
 let volts=0,amps=0,moved=0;for(const c of parts){const r=now[c.id];if(!r)continue;for(const v of r.pinVoltages||[])volts=Math.max(volts,Math.abs(v));if(c.type!=='inductor')amps=Math.max(amps,Math.abs(r.current||0));}
 for(const c of parts)if(STORES.has(c.type)&&now[c.id]&&from[c.id]){const a=from[c.id],b=now[c.id];moved+=c.type==='inductor'?c.value*Math.abs(b.current-a.current)*amps:c.value*Math.abs(b.voltage-a.voltage-(c.esr>0?c.esr*(b.current-a.current):0))*volts;}
 return moved;
}
const energyOf=r=>r?.effect?.energy??r?.energy??0;
// Each stretch goes in pieces of this many samples, which are looked at and let go: all those of a cycle of the mains with a converter behind
// it do not fit in memory. Between two of them, whoever is in a hurry can stop. The engine takes up to LONGEST at once.
const PIECE=250,LONGEST=60000,ENOUGH=Symbol('enough');
// A jump spreads over the step that ends in it, and a transistor loses in that step several times what it does, or almost nothing. With CLOSE
// samples in each period it does not matter; to get there and to wait until it settles, ROUGH is enough. Along a cycle much slower than what
// switches, the close look is taken only at LOOKS moments. A servo measures the width of its pulses, and with ROUGH it would go somewhere else.
const ROUGH=30,CLOSE=400,LOOKS=16;
/** Follows the circuit until it repeats itself and measures the mean power of each part. `patience` is for how many seconds of calculation it
 * may be followed, a third of them to look closely; one cycle is measured even if it takes longer, up to `most`. `onProgress` hears
 * how far it is, in seconds of the circuit.
 * {parts:[{id, ref, name, type, power, conduction, switching}], gained, time, period, cycles, settled, warnings} */
export function measurePower(project,{simulation={},longest=0,patience=15,most=Math.max(60,1.5*patience),onProgress=null}={}){
 const {typical,cables,duration:_,steps:__,...engine}=simulation,real=withBlocks(withFidelity(project,{typical,cables})),parts=real.components.filter(c=>!silent.has(c.type)),warnings=new Set(),options={...engine,faults:false,timestep:'adaptive',typical,cables};if(!parts.length)throw Error('El circuito está vacío.');
 const say=run=>{for(const w of run.warnings||[])warnings.add(w);return run;},named=(c,power,more={})=>({id:c.id,ref:c.ref,name:c.name,type:c.type,power,...more});
 let reached=0;const reach=time=>{if(time>reached){reached=time;onProgress?.(time);}};
 /** A stretch from a state. `look` gets each piece, how many samples there are up to it and the state there, and says whether that was enough. {state, readings, steps} of what was done. */
 const go=(state,duration,steps,each,look)=>{
  let done=0,left=null,readings=null;
  // The engine takes so many samples at once: a longer stretch goes in several runs.
  while(done<steps){
   const from=done,some=Math.min(steps-done,Math.floor(LONGEST/each)*each);
   try{const run=say(simulate(project,{...options,mode:'transient',duration:duration*some/steps,steps:some,initialState:state,packed:true,pieceSteps:each<some?each:0,onPiece:piece=>{done+=each;reach(piece.state.time);if(look(piece.series,done,piece.state)){left=say(piece).state;throw ENOUGH;}}}));done=from+some;({state,readings}=run);reach(state.time);if(look(run.series,done,state))break;}
   catch(error){if(error!==ENOUGH)throw error;return {state:left,readings:left.readings,steps:done};}
  }
  return {state,readings,steps:done};
 };
 const started=performance.now(),soon=started+2000/3*patience,late=started+1000*most;let cycle=cycleOf(parts),state=null,last=null,time=0;
 // Whoever makes its own rhythm, as an oscillator or a program, is listened to first. What is heard is not exactly its cycle, so two
 // stretches are not as alike as with a source.
 if(!cycle&&parts.some(c=>!['resistor','dc','battery','switch','button','pot','fuse','ammeter','lamp','current','led','diode','zener','schottky','capacitor','electrolytic','inductor'].includes(c.type))){
  const series=[],heard=go(null,project.simulation?.duration||.02,2000,100,piece=>{series.push(...rowsIn(piece));return performance.now()>soon;}),seen=[...measureStress(real,{series}).values()].filter(m=>m.voltageRhythm.frequency&&m.voltageRhythm.swing>.5).map(m=>m.voltageRhythm.frequency).sort((a,b)=>a-b);
  if(seen.length){const f=seen[Math.floor(seen.length/2)];cycle={period:1/f,fastest:seen.at(-1),whole:false,controlled:Infinity,heard:true};state=heard.state;last=heard;time=state.time;}
 }
 if(!cycle){
  const run=say(simulate(project,{...options,mode:'dc'}));return {parts:parts.map(c=>named(c,run.readings[c.id]?.power||0)),gained:0,time:0,period:0,cycles:0,settled:true,warnings:[...warnings]};
 }
 const wound=parts.filter(c=>WOUND.has(c.type)),{period}=cycle,alike=cycle.heard?.01:.002,ratio=cycle.fastest*period,inner=ratio>50,T=1/cycle.fastest,ids=parts.map(c=>c.id),rough=Math.max(wound.length?120:30,Math.ceil(ratio*ROUGH),...parts.map(c=>c.type==='servo'?CLOSE/2:0)),close=Math.ceil(ratio*CLOSE);
 const mean=(now,from,span)=>new Map(parts.map(c=>[c.id,(energyOf(now[c.id])-(from?energyOf(from[c.id]):0))/span]));let finer=1;
 // The state at the moments of the close look, with what each part had taken one period and three periods later, as this same calculation saw it.
 const shelf=[],note=piece=>{for(const w of shelf)while(w&&w.marks.length<2){const at=w.state.time+(w.marks.length?3:1)*T-T/1000,{time}=piece;if(!(time[time.length-1]>=at))break;const r=time.findIndex(t=>t>=at);w.marks.push(columnsOf(piece,ids).map(q=>q.energy(r)));}};
 // What a counter does repeats itself only after several cycles of its clock: how many, from what each part had taken at the end of each one.
 const repeats=log=>{
  const M=log.length-1,took=(k,c)=>log[k][c]-log[k-1][c];if(M<4)return 1;const spent=ids.reduce((s,_,c)=>s+(STORES.has(parts[c].type)?0:Math.max(0,log[M][c]-log[0][c])),0)/M;
  for(let N=1;N<=M/2;N++){let equal=true;for(let k=M;equal&&k>M-Math.min(M-N,2*N);k--)equal=parts.every((p,c)=>STORES.has(p.type)||Math.abs(took(k,c)-took(k-N,c))<=.01*spent);if(equal)return N;}return 1;
 };
 /** Some cycles, with `per` samples each. Past `soon` it stops at the end of one of them, and past `late`, wherever it is. */
 const follow=(cycles,per,soon,late)=>{
  for(;;){
   const count=per*finer,cuts=inner?LOOKS*Math.ceil(count/PIECE/LOOKS):Math.ceil(count/PIECE),samples=cuts>1?Math.ceil(count/cuts)*cuts:count,turns=Math.max(1,Math.min(cycles,Math.floor(LONGEST/samples))),each=cuts>1?samples/cuts:samples*Math.floor(PIECE/samples),sums=new Sums(parts),from=last?.readings,place=samples/LOOKS,log=[];
   try{
    if(inner&&turns===1&&state)shelf[0]={state,marks:[]};
    const run=go(state,turns*period,samples*turns,each,(piece,done,here)=>{
     sums.take(piece);if(inner){note(piece);const at=done-samples*(turns-1);if(at>=0&&at<samples&&at%place===0)shelf[at/place]={state:structuredClone(here),marks:[]};}
     else if(!cycle.heard){const {rows}=piece;let columns=null;for(let r=0;r<rows;r++)if((done-rows+1+r)%samples===0)log.push((columns??=columnsOf(piece,ids)).map(q=>q.energy(r)));if(log.length>1100)log.splice(0,log.length-1025);}
     const now=performance.now();return now>late||now>soon&&done%samples===0;
    }),whole=run.steps/samples,span=whole*period,N=repeats(log),M=log.length-1,entire=Math.floor(M/N)*N;
    return {...run,sums,cycles:whole,span,power:N>1?new Map(ids.map((id,c)=>[id,(log[M][c]-log[M-entire][c])/(entire*period)])):mean(run.readings,from,span),change:from?(stored(parts,run.readings)-stored(parts,from))/span:Infinity};
   }catch(error){if(!/no converge/.test(error.message)||finer>=64)throw error;finer*=8;}
  }
 };
 const wait=Number.isFinite(cycle.controlled)?Math.max(.002,300/cycle.controlled,3*period,...parts.map(c=>3*(c.softStart||0))):10*period,limit=time+(longest||Math.min(10,Math.max(2000*period,.2)));
 /** Longer and longer stretches, until each one takes the same as the one before and nothing is being stored. The last one stays in `last`. */
 const settle=(per,limit,ready,soon,late)=>{
  let cycles=1,before=null,steady=0;
  for(let first=true;first||time<limit&&performance.now()<soon;first=false){
   const from=last?.readings,now=follow(Math.min(cycles,Math.max(1,Math.floor((limit-time)/period)),Math.max(1,Math.floor(40000/Math.max(per,wound.length?200:60)))),per,soon,late),{span,change,power}=now;state=now.state;time+=span;
   const input=parts.reduce((s,c)=>s+(STORES.has(c.type)?0:Math.max(0,-power.get(c.id))),0),spent=parts.reduce((s,c)=>s+(STORES.has(c.type)?0:Math.max(0,power.get(c.id))),0);
   // A counter always takes the same, but each time by another of its outputs: every part has to repeat itself.
   const same=before!==null&&Math.abs(spent-before.spent)<=alike*Math.max(spent,1e-12)&&parts.every(c=>STORES.has(c.type)||Math.abs(power.get(c.id)-before.power.get(c.id))<=.01*Math.max(spent,1e-12)),still=Math.abs(change)<=.002*Math.max(input,1e-12)&&!!from&&drift(parts,now.readings,from)/span<=.02*Math.max(input,1e-12);last={...now,spent,still};before=last;
   steady=same&&still?steady+1:0;// A controller waits before it starts, and nothing moves while it does.
   if((steady>=2||steady&&now.cycles>=16||input<1e-12&&spent<1e-12)&&time>=ready)return true;cycles=Math.min(cycles*2,4096);
  }
  return false;
 };
 const settled=settle(rough,limit,time+wait,soon,late);let found=last,taken=new Map(found.power);const until=Math.max(performance.now(),soon)+1000/3*patience;
 // Once it is there, the same again with short steps: that is the measure. If there is no time for it to settle again, it is good if it is not far.
 if(settled&&!inner&&close>rough){const again=settle(close,2*time+wait,time+Math.min(wait,10*period),until,until);if(again||last.still&&last.cycles>=2&&Math.abs(last.spent-found.spent)<=.05*found.spent){found=last;taken=new Map(found.power);}}
 const {sums}=found,detail=new Sums(parts),looks=[];
 // With a cycle much slower than what switches there is no time for all of it: a few periods here and there say how much more, or less, each
 // switch takes than with the steps of before, and any other part if it is more than chance. When that differs more from one moment to another
 // than what a part takes, what it takes says it better.
 if(inner){
  const hurry=()=>performance.now()>until;
  // If there is no time for all of them, those that there are have to be apart.
  try{for(let k=0;k<LOOKS&&!hurry();k++){
   const w=shelf[k*5%LOOKS];if(w?.marks.length!==2)continue;const lead=go(w.state,T,CLOSE,PIECE,hurry);if(lead.steps<CLOSE)break;detail.at=null;
   const run=go(lead.state,2*T,2*CLOSE,PIECE,piece=>{detail.take(piece);return hurry();});if(run.steps<2*CLOSE)break;looks.push({close:mean(run.readings,lead.readings,2*T),rough:new Map(ids.map((id,i)=>[id,(w.marks[1][i]-w.marks[0][i])/(2*T)]))});
  }}catch(error){if(!/no converge/.test(error.message))throw error;}
  const average=list=>list.reduce((a,b)=>a+b,0)/list.length,apart=list=>{const m=average(list);return average(list.map(v=>(v-m)**2));};
  if(looks.length>=4)for(const c of parts){
   const own=taken.get(c.id);if(STORES.has(c.type)||WOUND.has(c.type)||!(own>0))continue;const seen=looks.map(l=>l.close.get(c.id)),less=looks.map(l=>l.close.get(c.id)-l.rough.get(c.id)),alone=apart(seen)<apart(less),sure=average(less)**2>9*apart(less)/(looks.length-1);
   if(alone||sure||SWITCHES.has(c.type)){const now=Math.max(0,alone?average(seen):own+average(less));taken.set(c.id,now);charge(taken,own-now);}
  }
 }
 // The equations of a transformer go in steps that take a little more than the heat of its windings: what is over does not exist, and it is
 // taken away from who gave it.
 for(const c of wound){const real=sums.heat(c),extra=(taken.get(c.id)||0)-real;if(extra>0&&charge(taken,extra))taken.set(c.id,real);}
 return {parts:parts.map(c=>{
  // What a capacitor or a coil keeps is not lost: only the heat of its resistance.
  if(STORES.has(c.type))return named(c,sums.heat(c));const own=taken.get(c.id)||0;if(!SWITCHES.has(c.type)||!(own>0))return named(c,own);
  const near=looks.length>=4,whole=near?looks.reduce((s,l)=>s+l.close.get(c.id),0)/looks.length:found.power.get(c.id),share=whole>0?Math.min(1,(near?detail:sums).conducted(c)/whole):1;return named(c,own,{conduction:own*share,switching:own*(1-share)});
 }),gained:Number.isFinite(found.change)?found.change:0,time,period,cycles:found.cycles,settled,warnings:[...warnings]};
}
/** What some part takes of less, whoever gives the most does not give. */
function charge(taken,less){let giver=null;for(const [id,power]of taken)if(power<(giver===null?0:taken.get(giver)))giver=id;if(giver===null)return false;taken.set(giver,taken.get(giver)+less);return true;}
/** What each part does: gives power, takes it as the load, or loses it. `loads` are the ones that somebody chose. */
export function rolesOf(parts,loads=null){
 const input=parts.reduce((s,p)=>s+Math.max(0,-p.power),0),takes=p=>p.power>.005*input,roles=new Map();for(const p of parts)roles.set(p.id,p.power<0?'source':'loss');
 if(loads){for(const id of loads)if(roles.get(id)==='loss')roles.set(id,'load');return roles;}
 // A battery that takes current is being charged: that is what it is all for.
 let chosen=parts.filter(p=>p.power>.05*input&&(LOADS.has(p.type)||SOURCES.has(p.type)&&!['pulse','clock','logic'].includes(p.type)));
 if(!chosen.length){const maybe=parts.filter(p=>MAYBE.has(p.type)&&takes(p)),most=Math.max(0,...maybe.map(p=>p.power));chosen=maybe.filter(p=>p.power>=.25*most);}
 for(const p of chosen)roles.set(p.id,'load');return roles;
}
/** The balance of a circuit with those roles: {input, output, loss, efficiency, rows}. */
export function balance(parts,roles,gained=0){
 const sum=role=>parts.reduce((s,p)=>s+(roles.get(p.id)===role?Math.abs(p.power):0),0),input=sum('source'),output=sum('load'),loss=sum('loss'),order={source:0,load:1,loss:2};
 return {input,output,loss,efficiency:input>0&&output>0?Math.min(1,output/(input-(Math.abs(gained)<.2*input?gained:0))):null,rows:parts.filter(p=>Math.abs(p.power)>1e-6*Math.max(input,1e-9)).map(p=>({...p,role:roles.get(p.id),share:input>0?Math.min(1,Math.abs(p.power)/input):0})).sort((a,b)=>order[a.role]-order[b.role]||Math.abs(b.power)-Math.abs(a.power))};
}
export const ROLES={source:'Entrada',load:'Carga',loss:'Pérdida'},percent=v=>v===null||!Number.isFinite(v)?'—':Number((v*100).toFixed(v>=.0995?1:2))+' %';
/** The figures of a balance, as the panel shows them. */
export function figures({input,output,loss,efficiency},{gained=0,time=0,period=0}={}){
 return [{label:'Entrada',value:format(input,'W')},{label:'Carga',value:format(output,'W')},{label:'Pérdidas',value:format(loss,'W')},{label:'Eficiencia',value:percent(efficiency)},...(Math.abs(gained)>.005*input&&input>0?[{label:'Se acumula',value:format(gained,'W')}]:[]),...(period?[{label:'Medido a los',value:format(time,'s')}]:[])];
}
const table=rows=>({head:['Componente','Papel','Potencia','De la entrada','Conducción','Conmutación'],rows:rows.map(r=>[r.ref,ROLES[r.role],format(Math.abs(r.power),'W'),percent(r.share),r.conduction===undefined?'':format(r.conduction,'W'),r.switching===undefined?'':format(r.switching,'W')])});
/** What has to be said of a balance; `at` is the value of what moves, when something does. */
function doubts(m,b,at=''){
 const out=[...m.warnings];if(!m.settled){const late=m.cycles<1?`Es un circuito largo de calcular: los números son los de sus primeros ${format(m.time,'s')}, menos que un ciclo entero, de ${format(m.period,'s')}. Con más tiempo de cálculo se lo sigue más.`:`El circuito todavía no se había estabilizado a los ${format(m.time,'s')}: los números son los de ese momento. Con más tiempo de cálculo se lo sigue más.`;out.push(at?`Con ${at}: ${late[0].toLowerCase()+late.slice(1)}`:late);}
 const left=b.input-b.output-b.loss-m.gained;if(b.input>0&&Math.abs(left)>.03*b.input)out.push(`Las cuentas no cierran por ${format(Math.abs(left),'W')}: hay partes que guardan energía o que toman la suya de un modelo ideal.`);
 if(!(b.input>0))out.push('Ninguna fuente entrega potencia.');else if(b.output===0)out.push('Ninguna parte parece la carga: elegila en la tabla.');return out;
}
/** Efficiency at one point, or against something that moves. It goes in pieces, one for each value. */
export function efficiencyPlan(project,{loads=null,target=null,values=null,longest=0,patience,onProgress,simulation={},put,describe=t=>t}={}){
 if(values&&(!target?.component||!target?.property))throw Error('Elegí qué parámetro variar.');if(values&&(values.length<2||values.length>40))throw Error('Usá entre 2 y 40 valores.');if(patience!==undefined&&!(patience>=1&&patience<=3600))throw Error('Tiempo de cálculo: usá entre 1 y 3600 segundos.');const list=values?[...values].sort((a,b)=>a-b):[null];
 return {count:list.length,run:k=>measurePower(list[k]===null?project:put(project,target,list[k]),{simulation,longest,patience,onProgress}),finish:results=>{
  if(!values){const [{parts,...measured}]=results;return withLoads({type:'efficiency',title:'Eficiencia y pérdidas',parts,measured},loads);}
  // The load is the same one all along: the one that it has in the middle.
  const middle=results[Math.floor(results.length/2)],chosen=loads||[...rolesOf(middle.parts)].filter(([,role])=>role==='load').map(([id])=>id),all=results.map(m=>balance(m.parts,rolesOf(m.parts,chosen),m.gained)),of=describe(target),line=(name,read)=>({name,x:list,y:all.map(read)}),best=all.reduce((m,b,i)=>(b.efficiency??-1)>(all[m].efficiency??-1)?i:m,0),said=v=>format(v,of.unit||'');
  return {type:'efficiency',title:'Eficiencia según '+(of.label||of.property),x:{label:of.label||of.property,unit:of.unit||'',scale:list[0]>0&&list.at(-1)/list[0]>=50?'log':'linear'},panels:[{label:'Eficiencia',unit:'%',traces:[line('Eficiencia',b=>b.efficiency===null?NaN:100*b.efficiency)]},{label:'Potencia',unit:'W',traces:[line('Entrada',b=>b.input),line('Carga',b=>b.output),line('Pérdidas',b=>b.loss)]}],
   metrics:[{label:'Mejor eficiencia',value:percent(all[best].efficiency)},{label:'Con',value:said(list[best])},{label:'Carga',value:middle.parts.filter(p=>chosen.includes(p.id)).map(p=>p.ref).join(', ')||'—'}],loads:chosen,warnings:[...new Set(results.flatMap((m,i)=>doubts(m,all[i],said(list[i]))))]};
 }};
}
/** The same result with another load, without calculating anything again. */
export function withLoads(result,loads){
 const roles=rolesOf(result.parts,loads),b=balance(result.parts,roles,result.measured.gained),{measured}=result;
 return {...result,loads:result.parts.filter(p=>roles.get(p.id)==='load').map(p=>p.id),metrics:figures(b,measured),table:table(b.rows),efficiency:b.efficiency,input:b.input,output:b.output,loss:b.loss,warnings:doubts({...measured,parts:result.parts},b)};
}
export const rowsOf=result=>balance(result.parts,rolesOf(result.parts,result.loads),result.measured.gained).rows;
