// Where the power of a circuit goes: what comes in, what reaches the load and what each part turns into heat on the way. A converter is
// followed until one stretch is like the one before, and then measured along whole cycles.
import {simulate} from './engine.mjs';
import {withFidelity} from './fidelity.mjs';
import {withBlocks} from './blocks.mjs';
import {switchingTypes,switchingFrequency} from './power-devices.mjs';
import {measureStress} from './stress.mjs';
import {readingAt} from './packed-series.mjs';
import {format} from './catalog.mjs';
const SOURCES=new Set(['dc','battery','ac','pulse','clock','logic','funcgen','pwl','current','isource','mains','threephase','cell','solarcell']);
const RHYTHM=new Set(['ac','pulse','clock','funcgen','isource','mains','threephase']),STORES=new Set(['capacitor','electrolytic','inductor']);
// What is there to be fed, and what only may be: a resistor is the load of a power supply when nothing else is.
const LOADS=new Set(['lamp','bulb','led','motor','motorac','motor3ac','stepper','stepper6','servo','speaker','solenoid','actuator','rgbstrip','rgbled','ws2811','ws2812','buzzer','relay','relay2','contactor']),MAYBE=new Set(['resistor','pot']);
const SWITCHES=new Set(['nmos','pmos','npn','pnp','igbt','darlington','npnbias','pnpbias','nmosdep','vswitch','diode','schottky','zener','scr','triac']);
const silent=new Set(['ground','netlabel','note','probe','voltmeter','block','kicadpart']);
/** How often the circuit repeats itself, from its own sources: {period} of the slowest one, or nothing when nobody says. */
export function cycleOf(parts){
 const known=[];for(const c of parts){if(switchingTypes.has(c.type))known.push(switchingFrequency(c));else if(RHYTHM.has(c.type)&&(c.value!==0||c.type==='mains')&&!(['funcgen','isource'].includes(c.type)&&![0,1,2,3].includes(c.waveform??0)))known.push(c.frequency||(c.type==='mains'||c.type==='threephase'?50:100));}
 const list=[...new Set(known.filter(f=>f>0))].sort((a,b)=>a-b);return list.length?{period:1/list[0],fastest:list.at(-1),controlled:parts.some(c=>switchingTypes.has(c.type)),whole:!parts.some(c=>switchingTypes.has(c.type))&&list.every(f=>Math.abs(f/list[0]-Math.round(f/list[0]))<1e-6*f/list[0])}:null;
}
/** What the capacitors and the coils hold. */
function stored(parts,readings){
 let sum=0;for(const c of parts){const r=readings[c.id];if(!r||!STORES.has(c.type))continue;if(c.type==='inductor')sum+=c.value*r.current**2/2;else{const v=r.voltage-(c.esr>0?c.esr*r.current:0);sum+=c.value*v**2/2;}}return sum;
}
/** What a switch takes while it is closed: a diode, with current the right way; a transistor, with little of the voltage that it has to hold. */
function conducted(c,rows,span){
 const two=['diode','schottky','zener'].includes(c.type),ends=c.type==='vswitch'?[2,3]:two?[0,1]:[0,2],line=rows.map(r=>{const q=readingAt(r,c.id),v=(q?.pinVoltages?.[ends[0]]||0)-(q?.pinVoltages?.[ends[1]]||0),i=q?.terminalCurrents?.[ends[0]]||0;return {t:r.time,v,p:v*i};}),most=line.reduce((m,s)=>Math.max(m,Math.abs(s.v)),0),shut=s=>two?s.v>0:Math.abs(s.v)<=.12*most;
 let sum=0;for(let k=1;k<line.length;k++){const a=line[k-1],b=line[k];sum+=((shut(a)?a.p:0)+(shut(b)?b.p:0))/2*(b.t-a.t);}return Math.max(0,sum/span);
}
const heatOf=(c,rows,span)=>{const R=(c.type==='inductor'?c.windingResistance:c.esr)||0;let sum=0;if(R>0)for(let k=1;k<rows.length;k++){const a=readingAt(rows[k-1],c.id)?.current||0,b=readingAt(rows[k],c.id)?.current||0;sum+=(a*a+a*b+b*b)/3*(rows[k].time-rows[k-1].time);}return R*sum/span;};
/** The heat of the windings of a transformer, by their currents. Its equations go in steps that take a little more than that: what is
 * over does not exist, and it is taken away from who gave it. */
function copperOf(c,rows,span){
 const R=c.windingResistance||0,pins=c.type==='transformer2'?[0,2,4]:[0,2];let sum=0;
 for(let k=1;k<rows.length;k++){const a=readingAt(rows[k-1],c.id)?.terminalCurrents||[],b=readingAt(rows[k],c.id)?.terminalCurrents||[];for(const p of pins){const i=a[p]||0,j=b[p]||0;sum+=(i*i+i*j+j*j)/3*(rows[k].time-rows[k-1].time);}}
 return R*sum/span;
}
/** What the capacitors and the coils are still taking on their way to where they will end, at the highest voltage and current around: one that
 * has only begun to charge holds next to nothing, and yet the circuit is far from its final state. */
function drift(parts,now,from){
 let volts=0,amps=0,moved=0;for(const c of parts){const r=now[c.id];if(!r)continue;for(const v of r.pinVoltages||[])volts=Math.max(volts,Math.abs(v));if(c.type!=='inductor')amps=Math.max(amps,Math.abs(r.current||0));}
 for(const c of parts)if(STORES.has(c.type)&&now[c.id]&&from[c.id]){const a=from[c.id],b=now[c.id];moved+=c.type==='inductor'?c.value*Math.abs(b.current-a.current)*amps:c.value*Math.abs(b.voltage-a.voltage-(c.esr>0?c.esr*(b.current-a.current):0))*volts;}
 return moved;
}
const energyOf=r=>r?.effect?.energy??r?.energy??0;
/** Follows the circuit until it repeats itself and measures the mean power of each part. {parts:[{id, ref, name, type, power, conduction, switching}], gained, time, period, settled, warnings} */
export function measurePower(project,{simulation={},longest=0,patience=12000}={}){
 const {typical,cables,duration:_,steps:__,...engine}=simulation,real=withBlocks(withFidelity(project,{typical,cables})),parts=real.components.filter(c=>!silent.has(c.type)),warnings=new Set(),options={...engine,faults:false,timestep:'adaptive'};if(!parts.length)throw Error('El circuito está vacío.');
 const say=run=>{for(const w of run.warnings||[])warnings.add(w);return run;},named=(c,power,more={})=>({id:c.id,ref:c.ref,name:c.name,type:c.type,power,...more});
 let cycle=cycleOf(parts);
 // Whoever makes its own rhythm, as an oscillator or a program, is listened to first.
 if(!cycle){
  const own=parts.some(c=>!['resistor','dc','battery','switch','button','pot','fuse','ammeter','lamp','current','led','diode','zener','schottky','capacitor','electrolytic','inductor'].includes(c.type)),listen=own?say(simulate(project,{...simulation,faults:false,mode:'transient',duration:project.simulation?.duration||.02,steps:2000,timestep:'adaptive'})):null;
  if(listen){const seen=[...measureStress(real,listen).values()].filter(m=>m.voltageRhythm.frequency&&m.voltageRhythm.swing>.5).map(m=>m.voltageRhythm.frequency).sort((a,b)=>a-b);if(seen.length){const f=seen[Math.floor(seen.length/2)];cycle={period:1/f,fastest:seen.at(-1),whole:false};}}
 }
 if(!cycle){
  const run=say(simulate(project,{...options,typical,cables,mode:'dc'}));return {parts:parts.map(c=>named(c,run.readings[c.id]?.power||0)),gained:0,time:0,period:0,cycles:0,settled:true,warnings:[...warnings]};
 }
 const wound=parts.filter(c=>c.type==='transformer'||c.type==='transformer2'),{period}=cycle,ratio=cycle.fastest*period,pace=Math.min(20000,Math.max(wound.length?200:60,Math.ceil(ratio*24))),run=(state,cycles,per=pace,extra={})=>say(simulate(project,{...options,typical,cables,mode:'transient',duration:cycles*period,steps:Math.max(2,Math.round(per*cycles)),initialState:state,compactCapture:true,...extra}));
 const wait=cycle.controlled?Math.max(.002,300*period,...parts.map(c=>3*(c.softStart||0))):10*period,limit=longest||Math.min(10,Math.max(2000*period,.2)),started=performance.now();let state=null,time=0,cycles=1,before=null,settled=false,last=null,gained=0,steady=0,taken=new Map(),measured=0;
 while(time<limit&&performance.now()-started<patience){
  // Coarse while it only has to get there: the steps of the calculation are the ones that it needs.
  const from=last?.readings,most=Math.max(1,Math.floor((limit-time)/period)),turns=Math.min(cycles,most,Math.max(1,Math.floor(40000/pace))),now=run(state,turns,Math.min(pace,Math.max(wound.length?120:30,Math.ceil(ratio*8))));state=now.state;time+=turns*period;
  const span=turns*period,power=new Map(parts.map(c=>[c.id,(energyOf(now.readings[c.id])-(from?energyOf(from[c.id]):0))/span])),input=parts.reduce((s,c)=>s+(STORES.has(c.type)?0:Math.max(0,-power.get(c.id))),0),change=from?(stored(parts,now.readings)-stored(parts,from))/span:Infinity;gained=Number.isFinite(change)?change:0;measured=turns;
  for(const c of parts)taken.set(c.id,power.get(c.id));
  const spent=parts.reduce((s,c)=>s+(STORES.has(c.type)?0:Math.max(0,power.get(c.id))),0),same=before!==null&&Math.abs(spent-before)<=.002*Math.max(spent,1e-12),still=Math.abs(change)<=.002*Math.max(input,1e-12)&&!!from&&drift(parts,now.readings,from)/span<=.02*Math.max(input,1e-12);last=now;before=spent;
  steady=same&&still?steady+1:0;// A controller waits before it starts, and nothing moves while it does.
  if((steady>=2||steady&&turns>=16||input<1e-12&&spent<1e-12)&&time>=wait){settled=true;break;}cycles=Math.min(cycles*2,4096);
 }
 // The power is that of the last stretch, which is long. A couple of cycles looked at closely say how much of it goes while each switch is closed.
 const fine=Math.min(8000,Math.max(400,pace*4)),end=run(state,2,fine,{compactCapture:false}),span=2*period,rows=end.series.filter(r=>!r.synthetic);
 // When everything repeats itself, those two cycles are also the best measure of all.
 if(cycle.whole){for(const c of parts)taken.set(c.id,(energyOf(end.readings[c.id])-energyOf(last.readings[c.id]))/span);gained=(stored(parts,end.readings)-stored(parts,last.readings))/span;measured=2;}
 for(const c of wound){const real=copperOf(c,rows,span),extra=(taken.get(c.id)||0)-real,giver=parts.reduce((m,p)=>(taken.get(p.id)||0)<(taken.get(m?.id)||0)?p:m,null);if(!(extra>0)||!giver)continue;taken.set(c.id,real);taken.set(giver.id,taken.get(giver.id)+extra);}
 return {parts:parts.map(c=>{
  // What a capacitor or a coil keeps is not lost: only the heat of its resistance.
  if(STORES.has(c.type))return named(c,heatOf(c,rows,span));const own=taken.get(c.id)||0;if(!SWITCHES.has(c.type)||!(own>0))return named(c,own);
  const whole=(energyOf(end.readings[c.id])-energyOf(last.readings[c.id]))/span,share=whole>0?Math.min(1,conducted(c,rows,span)/whole):1;return named(c,own,{conduction:own*share,switching:own*(1-share)});
 }),gained,time,period,cycles:measured,settled,warnings:[...warnings]};
}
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
function doubts(m,b){
 const out=[...m.warnings];if(!m.settled)out.push(`El circuito todavía no se había estabilizado a los ${format(m.time,'s')}: los números son los de ese momento.`);
 const left=b.input-b.output-b.loss-m.gained;if(b.input>0&&Math.abs(left)>.03*b.input)out.push(`Las cuentas no cierran por ${format(Math.abs(left),'W')}: hay partes que guardan energía o que toman la suya de un modelo ideal.`);
 if(!(b.input>0))out.push('Ninguna fuente entrega potencia.');else if(b.output===0)out.push('Ninguna parte parece la carga: elegila en la tabla.');return out;
}
/** Efficiency at one point, or against something that moves. It goes in pieces, one for each value. */
export function efficiencyPlan(project,{loads=null,target=null,values=null,longest=0,simulation={},put,describe=t=>t}={}){
 if(values&&(!target?.component||!target?.property))throw Error('Elegí qué parámetro variar.');if(values&&(values.length<2||values.length>40))throw Error('Usá entre 2 y 40 valores.');const list=values?[...values].sort((a,b)=>a-b):[null];
 return {count:list.length,run:k=>measurePower(list[k]===null?project:put(project,target,list[k]),{simulation,longest}),finish:results=>{
  if(!values){const [{parts,...measured}]=results;return withLoads({type:'efficiency',title:'Eficiencia y pérdidas',parts,measured},loads);}
  // The load is the same one all along: the one that it has in the middle.
  const middle=results[Math.floor(results.length/2)],chosen=loads||[...rolesOf(middle.parts)].filter(([,role])=>role==='load').map(([id])=>id),all=results.map(m=>balance(m.parts,rolesOf(m.parts,chosen),m.gained)),of=describe(target),line=(name,read)=>({name,x:list,y:all.map(read)}),best=all.reduce((m,b,i)=>(b.efficiency??-1)>(all[m].efficiency??-1)?i:m,0),said=v=>format(v,of.unit||'');
  return {type:'efficiency',title:'Eficiencia según '+(of.label||of.property),x:{label:of.label||of.property,unit:of.unit||'',scale:list[0]>0&&list.at(-1)/list[0]>=50?'log':'linear'},panels:[{label:'Eficiencia',unit:'%',traces:[line('Eficiencia',b=>b.efficiency===null?NaN:100*b.efficiency)]},{label:'Potencia',unit:'W',traces:[line('Entrada',b=>b.input),line('Carga',b=>b.output),line('Pérdidas',b=>b.loss)]}],
   metrics:[{label:'Mejor eficiencia',value:percent(all[best].efficiency)},{label:'Con',value:said(list[best])},{label:'Carga',value:middle.parts.filter(p=>chosen.includes(p.id)).map(p=>p.ref).join(', ')||'—'}],loads:chosen,warnings:[...new Set(results.flatMap((m,i)=>doubts(m,all[i]).map(w=>w.startsWith('El circuito todavía')?`Con ${said(list[i])}: ${w[0].toLowerCase()+w.slice(1)}`:w)))]};
 }};
}
/** The same result with another load, without calculating anything again. */
export function withLoads(result,loads){
 const roles=rolesOf(result.parts,loads),b=balance(result.parts,roles,result.measured.gained),{measured}=result;
 return {...result,loads:result.parts.filter(p=>roles.get(p.id)==='load').map(p=>p.id),metrics:figures(b,measured),table:table(b.rows),efficiency:b.efficiency,input:b.input,output:b.output,loss:b.loss,warnings:doubts({...measured,parts:result.parts},b)};
}
export const rowsOf=result=>balance(result.parts,rolesOf(result.parts,result.loads),result.measured.gained).rows;
