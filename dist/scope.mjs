import {channelRange,waveRange} from './sampling.mjs';
import {readingAt} from './packed-series.mjs';
/** The current of one terminal is `i` and its number: i2 is the one that goes in by the second. */
export const terminalQuantity=quantity=>{const m=/^i([1-9]\d{0,3})$/.exec(quantity||'');return m?Number(m[1])-1:null;};
export function measure(reading,quantity='voltage'){
 if(!reading)return 0;
 const terminal=terminalQuantity(quantity);if(terminal!==null)return reading.terminalCurrents?.[terminal]||0;
 if(quantity==='din')return (reading.pinVoltages?.[1]||0)-(reading.pinVoltages?.[2]||0);
 if(quantity==='dout')return (reading.pinVoltages?.[3]||0)-(reading.pinVoltages?.[2]||0);
 if(quantity==='data')return (reading.pinVoltages?.[2]||0)-(reading.pinVoltages?.[1]||0);
 if(quantity==='aw')return (reading.pinVoltages?.[0]||0)-(reading.pinVoltages?.[2]||0);
 if(quantity==='wb')return (reading.pinVoltages?.[2]||0)-(reading.pinVoltages?.[1]||0);
 if(quantity==='iw')return reading.terminalCurrents?.[2]||0;
 return reading[quantity]||0;
}
export const measurementUnit=q=>['current','iw'].includes(q)||terminalQuantity(q)!==null?'A':'V';
const extendedMeasurement={relay:[0,1,0],transformer:[2,3,0],motor:[0,1,0],ohmmeter:[0,1,0],crystal:[0,1,0],speaker:[0,1,0],buzzer:[0,1,0],servo:[0,1,0],connector:[0,1,0],dip:[0,1,0],jfet:[0,2,0],scr:[0,1,0],triac:[0,1,0],bridge:[1,3,0],optocoupler:[2,3,2],regulator:[1,2,1],'555':[2,0,2],dff:[4,7,6],counter:[4,3,4],mux:[6,-1,6],display:[0,-1,0],seven:[6,-1,6],adc:[0,3,0],dac:[4,6,7]};
// What the voltage and the current of a part with more than two terminals are of, as its model gives them: between which two
// terminals, and by which one. -1 is the reference.
const readBetween=new Map(Object.entries({
 'cd4017':[5,4,3],
 'hc595':[7,6,5],
 'hc165':[14,13,12],
 'hc14 hc04 cd4050':[3,2,1],
 'lm317':[1,2,0],
 'l293d':[9,10,7],
 'lm35 hallswitch':[2,1,0],
 'uln2003':[8,7,8],
 'ws2812 ws2811 igbt darlington tl431 pjfet dualdiode npnbias pnpbias nmosdep triode pentode encoder ujt put dht':[0,2,0],
 'hc00 hc86 hc02 hc08 hc32 cd4077 hc132':[4,3,2],
 'cd4051':[8,14,8],
 'vcvs vccs ccvs cccs bsource vswitch ssr optotriac transformer2 dcdc acdc buckmodule optoac offline':[2,3,2],
 'threephase rgbled hcsr04':[0,3,0],
 'lm393 srlatch dlatch buckreg boostreg':[3,2,3],
 'inamp':[3,-1,3],
 'wattmeter':[2,3,0],
 'jkff chargepump i2ceeprom spimemory i2ctemp':[4,3,4],
 'hc138 analogspdt':[5,4,5],
 'hc283':[10,9,10],
 'opampsupply':[4,-1,4],
 'cd4066':[0,4,0],
 'regulatorneg':[1,2,1],
 'resnet segdisplay':[0,8,0],
 'cd4052':[14,12,14],
 'cd4053':[13,11,13],
 'cd4067':[23,22,23],
 'inampsupply':[7,-1,7],
 'audioamp':[6,5,6],
 'digiso':[7,4,7],
 'logicopto hx711':[4,5,4],
 'uc3842 pcf8574 mcp23017':[6,7,6],
 'tl494':[7,15,7],
 'sg3525':[13,12,13],
 'gatedriver ads1115':[5,6,5],
 'cd4046':[13,9,13],
 'cd4047':[11,9,11],
 'lcd1602 lcdi2c oled':[1,0,1],
 'mcp3008':[8,15,8],
 'mcp4922':[0,5,0],
 'parmemory':[26,27,26],
 'ds18b20':[2,0,2],
}).flatMap(([types,pins])=>types.split(' ').map(type=>[type,pins])));
/** The same for any part, or undefined for one that is read between its first two terminals. */
function measuredPins({type}){
 if(extendedMeasurement[type])return extendedMeasurement[type];if(readBetween.has(type))return readBetween.get(type);
 const board=boardSpecs[type],chip=logicChips[type];
 return board?[board.supplyTerminal,board.groundTerminal,board.supplyTerminal]:chip?[chip.inputs.length+2,chip.inputs.length+1,chip.inputs.length]:undefined;
}
const digitalOutputs={wscontroller:[2],ws2812:[3],ws2811:[3],cd4017:[5,6,7,8,9,10,11,12,13,14,15],hc595:[7,8,9,10,11,12,13,14,15],hc165:[14,15],hc14:[3],dff:[4,5],counter:[4,5,6,7],mux:[6],seven:[6,7,8,9,10,11,12],adc:[4,5,6,7],'555':[2]};
const digitalTypes=['wscontroller','cd4017','hc595','hc165','hc14','dff','counter','mux','seven','555','pulse','clock','logic','and','or','not','xor','nand','nor','xnor','buffer','comparator'];
export function digitalTrace(trace,project){
 if(trace.key==='M')return false;
 const signal=choiceSignal(trace.id||'');
 if(!signal)return digitalTypes.includes(project.components.find(c=>c.id===trace.id)?.type);
 const view=netView(project);if(!view)return false;
 const nodes=[signal.positive,signal.negative].map(a=>anchorNode(a,view));
 // A source's differential waveform is digital even on an analog return net.
 if(nodes.every(n=>n!==null)&&project.components.some(c=>{if(!['pulse','clock','logic'].includes(c.type))return false;const [p,n]=view.top.cp[c.id];return nodes[0]===p&&nodes[1]===n||nodes[0]===n&&nodes[1]===p;}))return true;
 const driven=new Set(project.components.flatMap(c=>{const ns=view.top.cp[c.id];if(digitalOutputs[c.type])return digitalOutputs[c.type].map(i=>ns[i]);if(!digitalTypes.includes(c.type))return [];return [c.type==='logic'?ns[1]:['pulse','clock'].includes(c.type)?ns[0]:ns.at(-1)];}));
 return nodes.some(n=>n!==null&&n!==-1&&driven.has(n))&&nodes.every(n=>n!==null&&(n===-1||driven.has(n)));
}
export const channelNames=['A','B','C','D'];
// Only A is always there. B stays unless it was hidden, which is not the same as having no signal: a new
// circuit chooses one for it.
export function scopeChannels(get){return channelNames.map(name=>({name,id:get('channel-'+name.toLowerCase())?.value||'',quantity:get('quantity-'+name.toLowerCase())?.value||'voltage'})).filter((c,i)=>i===0||(i===1?!get('channel-b-off')?.checked:c.id));}
/** The signals of the probes and their operation. `levels` has what the probes in AC do not let through: the operation is made with
 * what is seen of them. */
export function scopeTraces(series,channels,operation='none',context={}){
 const colors=['#4bd3b6','#e7ba66','#6cb6ff','#f08bb4'],mathColor='#bb9bff';
 const traces=channels.map((c,i)=>{const signal=choiceSignal(c.id||'');const values=signal?signalValues(signal,context.project,context.result,series):series.map(s=>measure(readingAt(s,c.id),c.quantity));const available=signal?context.result?values!==null:!!context.project&&[signal.positive,signal.negative].every(a=>anchorNode(a,netView(context.project))!==null):!context.project||context.project.components.some(component=>component.id===c.id);const name=c.name||(i?'B':'A');return {...c,name,key:name,color:colors[channelNames.indexOf(name)],unit:signal?'V':measurementUnit(c.quantity),label:signal?signalLabel(signal,context.project):context.project?componentSignalLabel(c,context.project):'',available,values:available?values||[]:[]};});
 const {levels}=context,through=t=>levels?.[t.key]===undefined?t:{...t,values:t.values.map(v=>v-levels[t.key])};
 // Only the two that take part count: another probe may point to something that is not there any more.
 const second=traces.find(t=>t.name==='B'),incompatibility=!second?.available||!traces[0].available?'unavailable':traces[0].unit!==second.unit?'units':null,compatible=incompatibility===null;
 if(operation==='expression'){
  try{
   const present=traces.filter(t=>t.available).map(through),fn=compileExpression(context.expression||'A',[...present.map(t=>t.name),'t']),short=incomplete(fn.tree),length=Math.max(0,...present.map(t=>t.values.length)),values=Array.from({length},(_,i)=>{const scope={t:series[i]?.time??0};for(const t of present)scope[t.name]=t.values[i]??0;const y=fn(scope);return Number.isFinite(y)?y:NaN;});
   if(short)throw Error(`${short.name} necesita ${short.needs} ${short.needs===1?'argumento':'argumentos'}.`);
   // Where it has no value it is not zero: there is nothing there, neither to draw nor to measure.
   const missing=values.reduce((n,v,i)=>n+(Number.isNaN(v)&&!series[i]?.synthetic),0),real=values.length-(series[0]?.synthetic?1:0);if(missing&&missing===real)throw Error('No tiene un valor definido en ningún momento: divide por cero, o pide la raíz o el logaritmo de lo que no lo tiene.');
   traces.push({name:'M',key:'M',label:context.expression||'A',unit:unitOf(fn.tree,{...Object.fromEntries(present.map(t=>[t.name,t.unit])),t:'s'}),color:mathColor,available:true,values,...(missing?{missing}:{})});
   return {traces,compatible:true,incompatibility:null};
  }catch(error){return {traces,compatible:false,incompatibility:'expression',expressionError:error.message};}
 }
 if(operation!=='none'&&compatible){const a=through(traces[0]).values,b=through(second).values,[first,last]=operation==='reverse'?[second,traces[0]]:[traces[0],second];traces.push({name:operation==='sum'?'A+B':operation==='subtract'?'A−B':'B−A',key:'M',label:`(${first.label||first.name}) ${operation==='sum'?'+':'−'} (${last.label||last.name})`,unit:traces[0].unit,color:mathColor,available:true,values:a.map((v,i)=>operation==='sum'?v+b[i]:operation==='subtract'?v-b[i]:b[i]-v)});}
 return {traces,compatible,incompatibility};
}
export function selectedTrace(traces,selection){const trace=selection==='M'?traces.find(t=>t.key==='M'):channelNames.includes(selection)?traces.find(t=>t.name===selection):null;return trace?.available===false?null:trace||null;}
export function componentSignalLabel(channel,project){const c=project.components.find(c=>c.id===channel.id);if(!c)return 'Señal no disponible';const terminal=terminalQuantity(channel.quantity);if(terminal!==null)return `I(${c.ref}.${terminalNames(c)[terminal]===undefined?terminal+1:terminalTag(c,terminal).slice(c.ref.length+1)})`;if(['din','dout','data'].includes(channel.quantity)){const [p,n]=channel.quantity==='data'?[2,1]:[channel.quantity==='din'?1:3,2];return `V(${c.ref}.${p+1} ${channel.quantity.toUpperCase()}, ${c.ref}.${n+1} GND)`;}const output=['opamp','comparator','and','or','not','nand','nor','xor','xnor','buffer'].includes(c.type);const across=output?undefined:measuredPins(c);if(across&&channel.quantity==='current')return `I(${c.ref}.${across[2]+1})`;if(across&&channel.quantity==='voltage'){const [p,n]=across;return `V(${c.ref}.${p+1}, ${n<0?'REF':c.ref+'.'+(n+1)})`;}if(channel.quantity==='current')return `I(${c.ref}.${output?'salida':c.type==='logic'?2:1})`;if(channel.quantity==='iw')return `I(${c.ref}.W)`;if(['aw','wb'].includes(channel.quantity))return `V(${c.ref}.${channel.quantity==='aw'?'A, '+c.ref+'.W':'W, '+c.ref+'.B'})`;if(output)return `V(${c.ref}.salida, REF)`;if(c.type==='probe')return `V(${c.ref}.1, REF)`;if(c.type==='logic')return `V(${c.ref}.2, ${c.ref}.1)`;return `V(${c.ref}.1, ${c.ref}.${['npn','pnp','nmos','pmos'].includes(c.type)?3:2})`;}
export function sharedRanges(traces,scale=null,offset=0,currentScale=null){const values=function*(unit){for(const t of traces)if(t.unit===unit)yield* t.missing||t.key==='M'?t.values.filter(Number.isFinite):t.values;};return Object.fromEntries([...new Set(traces.map(t=>t.unit))].map(unit=>[unit,channelRange(values(unit),unit==='A'?currentScale:unit==='V'?scale:null,unit==='V'?offset:0)]));}
import {choiceSignal,signalValues,signalLabel,anchorNode,netView} from './net-ui.mjs';
import {compileExpression,incomplete,unitOf} from './expression.mjs';
import {terminalNames,terminalTag} from './terminals.mjs';
import {boardSpecs} from './mcu-board.mjs';
import {logicChips} from './logic-devices.mjs';
/** The range of each signal on the screen, by its key. Each channel has its own scale and position once somebody moves it; those
 * in automatic share one for each unit, so that they can be compared, and `shift` says how many divisions each one was moved. `common` is the scale of a circuit saved with a single one. */
export function traceRanges(traces,vertical={},{volts=null,amps=null,offset=0}={}){
 const out={},groups=new Map();
 for(const t of traces){
  const own=vertical[t.key],common=t.unit==='V'?volts:t.unit==='A'?amps:null;
  if(own?.unit===t.unit&&typeof own.scale==='number'){out[t.key]=channelRange([],own.scale,own.center||0);continue;}
  if(common!==null&&own?.scale!=='auto'){out[t.key]=channelRange([],common,t.unit==='V'?offset:0);continue;}
  const group=t.unit+(t.coupling==='ac'?' ~':'');if(!groups.has(group))groups.set(group,[]);groups.get(group).push(t);
 }
 for(const list of groups.values()){const range=waveRange(list.flatMap(t=>t.missing||t.key==='M'?t.values.filter(Number.isFinite):t.values));for(const t of list){const shift=vertical[t.key]?.unit===t.unit&&vertical[t.key].shift*range.voltsPerDiv||0;out[t.key]=shift?{...range,min:range.min+shift,max:range.max+shift}:range;}}
 return out;
}
