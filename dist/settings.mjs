import {parseValue} from './catalog.mjs';
import {settingValue} from './setting-inputs.mjs';
import {normalizeSignal,signalChoice,choiceSignal} from './net-ui.mjs';
import {terminalQuantity} from './scope.mjs';
import {LONGEST} from './sampling.mjs';
import {normalizeDecoder} from './protocols.mjs';
// One schema for imports, presets and every visible instrument control.
const volts=[1e-6,2e-6,5e-6,1e-5,2e-5,5e-5,.0001,.0002,.0005,.001,.002,.005,.01,.02,.05,.1,.2,.5,1,2,2.5,5,10,20,50,100];
const time=Array.from({length:10},(_,i)=>[1,2,5].map(n=>n*10**(i-9))).flat().filter(n=>n<=1);
const amps=[1e-6,1e-5,.0001,.001,.002,.005,.01,.02,.05,.1,.2,.5,1,2,5,10];
export const settingFields={timestep:['timestep-mode','enum','adaptive',['adaptive','fixed']],temperature:['simulation-temperature','number',27],triggerMode:['trigger-mode','enum','off',['off','rising','falling']],hideB:['channel-b-off','boolean',false],triggerSource:['trigger-source','enum','A',['A','B','C','D']],triggerLevel:['trigger-level','number',0],triggerRun:['trigger-run','enum','auto',['auto','normal']],triggerPosition:['trigger-position','number',10],quantityC:['quantity-c','enum','voltage',['voltage','current','aw','wb','iw','din','dout','data']],quantityD:['quantity-d','enum','voltage',['voltage','current','aw','wb','iw','din','dout','data']],integration:['integration-method','enum','gear2',['gear2','trapezoidal','euler']],semiconductors:['semiconductor-level','enum','physical',['physical','ideal']],initialConditions:['initial-conditions','enum','zero',['zero','op']],playback:['simulation-playback','enum','live',['live','single']],duration:['duration','number',.02],steps:['steps','number',400],mode:['analysis','enum','transient',['transient','dc']],speed:['live-speed','enum','auto',['auto','0.001','0.01','0.1','1','10']],timeDiv:['time-div','scale','auto',time],voltsA:['volts-a','scale','auto',volts],voltsB:['volts-b','scale','auto',volts],ampsDiv:['amps-div','scale','auto',amps],offsetA:['offset-a','number',0],offsetB:['offset-b','number',0],quantityA:['quantity-a','enum','voltage',['voltage','current','aw','wb','iw','din','dout','data']],quantityB:['quantity-b','enum','voltage',['voltage','current','aw','wb','iw','din','dout','data']],math:['scope-math','enum','none',['none','sum','subtract','reverse','expression']],link:['scope-link','boolean',false],layout:['scope-layout','enum','together',['together','separate']],view:['scope-view','enum','time',['time','xy','fft']],cursorMode:['cursor-mode','enum','off',['off','time','level','both']],cursorActive:['cursor-active','enum','0',['0','1']],measureChannel:['measure-channel','enum','B',['A','B','C','D','M']],fftWindow:['fft-window','enum','hann',['hann','rectangular']],fftScale:['fft-scale','enum','linear',['linear','db']],fftMax:['fft-max','frequency','auto'],fftDC:['fft-dc','boolean',true],statistics:['scope-statistics','boolean',false],faults:['faults-toggle','boolean',true],accuracy:['accuracy-mode','enum','normal',['normal','fine','finest']],cables:['cable-mode','enum','drawn',['ideal','drawn','all']],typical:['typical-toggle','boolean',false],heating:['heating-toggle','boolean',false],automaticReference:['automatic-reference','boolean',true]};
/** The temperature written in its field: zero is one of them, and what is not a temperature is the usual one. */
export function temperatureOf(text){let v;try{v=parseValue(text);}catch{v=NaN;}return v>=-55&&v<=175?v:27;}
// What happens during a capture of a chosen time: see timed-run.mjs.
const finite=(v,low,high)=>Number.isFinite(v)&&v>=low&&v<=high;
export const MOST_ACTIONS=200;
/** The actions of a saved project. `from` is where the property is when the capture starts; `over`, how long it takes to get there. */
export function normalizeActions(list){
 if(!Array.isArray(list))return [];
 return list.filter(a=>a&&typeof a==='object'&&finite(a.at,0,3600)&&typeof a.component==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(a.component)&&typeof a.property==='string'&&/^[A-Za-z]{1,40}$/.test(a.property)&&finite(a.value,-1e12,1e12)).slice(0,MOST_ACTIONS)
  .map(a=>({at:a.at,component:a.component,property:a.property,value:a.value,...(finite(a.over,0,3600)&&a.over>0?{over:a.over}:{}),...(finite(a.from,-1e12,1e12)?{from:a.from}:{})}));
}
/** The scale, the position and the coupling of each channel that has its own. */
export function normalizeVertical(input){
 const out={};for(const key of ['A','B','C','D','M']){
  const v=input&&typeof input==='object'&&Object.hasOwn(input,key)?input[key]:null;if(!v||typeof v!=='object')continue;
  const one={unit:typeof v.unit==='string'?v.unit.slice(0,24):'V',scale:Number.isFinite(v.scale)&&v.scale>=1e-12&&v.scale<=1e12?v.scale:'auto',center:Number.isFinite(v.center)&&Math.abs(v.center)<=1e15?v.center:0};if(one.scale==='auto'&&Number.isFinite(v.shift)&&v.shift&&Math.abs(v.shift)<=100)one.shift=v.shift;if(v.coupling==='ac')one.coupling='ac';out[key]=one;
 }
 return out;
}
export function normalizeSimulation(input={}){
 const out={};for(const [key,[,type,fallback,allowed]] of Object.entries(settingFields)){const v=input[key];
  if(type==='enum')out[key]=allowed.includes(v)||key.startsWith('quantity')&&terminalQuantity(v)!==null?v:fallback;
  else if(type==='scale')out[key]=v==='auto'||(typeof v==='string'&&allowed.some(n=>Math.abs(n-Number(v))<=Math.abs(n)*1e-12))?v:fallback;
  else if(type==='boolean')out[key]=typeof v==='boolean'?v:fallback;
  else if(type==='frequency'){try{out[key]=typeof v==='string'&&(v==='auto'||parseValue(v)>0)?v:fallback;}catch{out[key]=fallback;}}
  else out[key]=Number.isFinite(v)&&Math.abs(v)<=1e12?v:fallback;
 }
 if(!(out.duration>0&&out.duration<=LONGEST))out.duration=.02;if(!Number.isInteger(out.steps)||out.steps<2||out.steps>2000)out.steps=400;
 const actions=normalizeActions(input.actions);if(actions.length)out.actions=actions;const decoder=normalizeDecoder(input.decoder);if(decoder)out.decoder=decoder;
 // One that is too long to be worked out stays as it was written: cut, it would be another formula.
 out.mathExpression=typeof input.mathExpression==='string'&&input.mathExpression?input.mathExpression.slice(0,4000):'A*B';
 if(!(out.triggerPosition>=0&&out.triggerPosition<=100))out.triggerPosition=10;
 if(!(out.temperature>=-55&&out.temperature<=175))out.temperature=27;
 for(const key of ['channelA','channelB','channelC','channelD'])out[key]=typeof input[key]==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,24}$/.test(input[key])?input[key]:'';
 for(const key of ['signalA','signalB','signalC','signalD'])if(input[key]!==undefined)out[key]=normalizeSignal(input[key]);
 const vertical=normalizeVertical(input.vertical);if(Object.keys(vertical).length)out.vertical=vertical;
 out.cursors={};for(const key of ['time','level'])out.cursors[key]=Array.isArray(input.cursors?.[key])&&input.cursors[key].length===2&&input.cursors[key].every(n=>Number.isFinite(n)&&n>=0&&n<=1)?[...input.cursors[key]]:key==='time'?[.25,.75]:[.35,.65];
 return out;
}
/** The settings that say how close to reality the calculation gets, as they are on screen. */
export const fidelityOf=get=>({semiconductors:get('semiconductor-level')?.value||undefined,accuracy:get('accuracy-mode')?.value||undefined,cables:get('cable-mode')?.value||undefined,typical:get('typical-toggle')?.checked===true,heating:get('heating-toggle')?.checked===true});
export function captureSimulation(get,components,positions,previous={}){
 const out={...previous};for(const [key,[id,type]] of Object.entries(settingFields)){const el=get(id),value=settingValue(el);try{out[key]=type==='boolean'?el.checked:type==='number'?parseValue(value):value;}catch{}}
 const expression=get('scope-expression')?.value;if(expression)out.mathExpression=expression;
 for(const suffix of ['a','b','c','d']){const key=suffix.toUpperCase(),choice=get('channel-'+suffix)?.value||'';out['channel'+key]=components.find(c=>c.id===choice)?.ref||'';const signal=choiceSignal(choice);if(signal)out['signal'+key]=signal;else delete out['signal'+key];}
 out.cursors=structuredClone(positions);out.vertical=structuredClone(positions.vertical||{});return normalizeSimulation(out);
}
export function restoreSimulation(get,components,positions,input){
 const out=normalizeSimulation(input);for(const [key,[id,type]] of Object.entries(settingFields)){const el=get(id);if(type==='boolean')el.checked=out[key];else{const value=String(out[key]);if(key.startsWith('quantity')&&terminalQuantity(value)!==null&&el.options&&![...el.options].some(o=>o.value===value))el.innerHTML+=`<option value="${value}" data-terminal>Corriente del terminal ${value.slice(1)} (A)</option>`;el.value=type==='scale'&&value!=='auto'?[...el.options].find(o=>Number(o.value)===Number(value))?.value||'auto':value;}}
 if(get('scope-expression')&&typeof out.mathExpression==='string')get('scope-expression').value=out.mathExpression;
 for(const suffix of ['a','b','c','d']){const key=suffix.toUpperCase(),c=components.find(c=>c.ref===out['channel'+key]);if(['c','d'].includes(suffix)&&!c&&!out['signal'+key]&&get('channel-'+suffix))get('channel-'+suffix).value='';if(out['signal'+key]){const el=get('channel-'+suffix),choice=signalChoice(out['signal'+key]);if(![...el.options].some(o=>o.value===choice))el.innerHTML+=`<option value="${choice.replaceAll('&','&amp;').replaceAll('"','&quot;')}">Punto de medición guardado</option>`;el.value=choice;}else if(c)get('channel-'+suffix).value=c.id;}
 positions.vertical=structuredClone(out.vertical||{});positions.time=[...out.cursors.time];positions.level=[...out.cursors.level];get('duration').disabled=get('steps').disabled=out.mode==='dc';return out;
}
