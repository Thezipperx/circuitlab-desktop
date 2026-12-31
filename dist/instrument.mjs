import {tracePath} from './trace-path.mjs';
import {settingValue} from './setting-inputs.mjs';
import {format,parseValue,byType} from './catalog.mjs';
import {scopeTraces,scopeChannels,channelNames,traceRanges,selectedTrace,digitalTrace} from './scope.mjs';
import {channelRange,niceDivision,DIVISIONS} from './sampling.mjs';
import {decode,frameTexts,normalizeDecoder} from './protocols.mjs';
import {followed} from './trail.mjs';
import {cursorReadings,interpolate,statistics,spectrum,pulseMetrics,harmonicDistortion} from './measurements.mjs';
const $=id=>document.getElementById(id), clamp=v=>Math.max(0,Math.min(1,v)),tidy=(v,span)=>Math.abs(v)<span*1e-9?0:v;
const text=(x,y,s,color='#c0c3ca',anchor='start',size=10)=>`<text x="${x}" y="${y}" fill="${color}" font-size="${size}" text-anchor="${anchor}">${s}</text>`;
/** The digits that tell a mark of an axis from the next one. */
const digitsFor=(value,step)=>value&&step>0?Math.max(4,Math.min(9,Math.ceil(Math.log10(Math.abs(value)/step)+1e-9)+2)):4;
const tickTime=(range,i,unit,parts=10)=>{const step=(range.max-range.min)/parts,v=tidy(Number((range.min+i*step).toPrecision(12)),step*parts);return format(v,unit,digitsFor(v,step));};
/** The place of each panel. With the names of the signals outside of the plot, a single one needs no heading. */
export function panelGeometry(W,H,count,index,{heading=20,footing=10}={}){const slot=H/count,top=Math.min(heading,slot*.48),bottom=Math.min(footing,slot*(footing>10?.2:.12));return {left:58,top:index*slot+top,width:W-76,height:slot-top-bottom};}
const decades=(from,to,steps=[1,2,5])=>Array.from({length:to-from+1},(_,i)=>steps.map(n=>Number(`${n}e${from+i}`))).flat();
/** The positions of the knobs, as on the bench: 1, 2 and 5 of each decade. */
export const timeSteps=decades(-9,0).filter(v=>v<=1),scaleSteps=decades(-6,3).filter(v=>v<=1000);
/** The next position of a knob, towards more detail with a negative direction. */
export function nextStep(steps,current,direction){return direction<0?steps.findLast(v=>v<current*(1-1e-9)):steps.find(v=>v>current*(1+1e-9));}
/** A window of time over a record: whole inside of it, or from its start if it is longer. */
export function windowWithin(start,duration,from,to){return duration>=to-from?from:Math.max(from,Math.min(to-duration,start));}
/** The room that a mark has until the next thing of its lane. */
const beside=(frames,i)=>{const f=frames[i],other=frames[f.kind==='stop'?i-1:i+1];return other?Math.abs((f.kind==='stop'?other.end:other.start)-f.start)+(other.end-other.start):0;};
const GRAB=8,LANE=18,escaped=s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const setField=(id,value)=>{const el=$(id);el.value=String(value);if(el.dataset?.confirmedValue!==undefined)el.dataset.confirmedValue=el.value;};
const edges=['rising','falling'];
/** A level with the digits that it needs to stay where it was put: a wave of millivolts over some volts asks for more. */
const levelWithin=(value,span)=>{for(let digits=3;digits<15;digits++){const v=Number(value.toPrecision(digits));if(Math.abs(v-value)<=span*.02)return v;}return value;};
/** Whether a signal between two values goes through a level in the direction of the trigger. */
const crosses=(mode,level,low,high)=>mode==='falling'?level>=low&&level<high:level>low&&level<=high;
export class InstrumentView {
 constructor(){this.scales={};this.positions={time:[.25,.75],level:[.35,.65],vertical:{}};this.hover=null;this.drag=null;this.cache=null;this.full=new WeakMap();this.bare=new WeakMap();this.view=null;this.frame=null;this.shown={};this.turned=0;this.zone=null;this.badge=null;this.single=null;this.caught=null;this.screen=null;this.status=null;this.reference=null;}
 /** Whether somebody moved what is seen away from the automatic one. */
 get moved(){return !!this.view||Object.values(this.positions.vertical||{}).some(v=>typeof v.scale==='number'||v.shift);}
 bind(redraw,wheel,persist=()=>{},acquire=()=>{}){this.redraw=redraw;this.persist=persist;const svg=$('scope');svg.setAttribute('tabindex','0');
  for(const id of ['scope-view','cursor-mode','cursor-active','measure-channel','fft-window','fft-scale','fft-max','fft-dc','scope-statistics','scope-link'])$(id).addEventListener('change',()=>{this.hover=null;if(id==='cursor-mode')this.recoverCursors();if(id==='scope-view'){$('scope-tab').onclick();acquire();}redraw();persist();});
  svg.onpointerdown=e=>{if(e.button!==0||$('scope-view').value!=='time')return;const grip=this.gripAt(this.pixel(e));if(!grip)return;
   if(grip.cursor)$('cursor-active').value=String(grip.active);if(grip.trace&&grip.kind==='channel')$('measure-channel').value=grip.trace.key;
   const f=this.frame,at=this.pixel(e);this.zone=null;this.drag={...grip,from:at,start:f.start,range:grip.trace&&f.ranges[grip.trace.key],shift:grip.trace&&this.automatic(grip.trace)?this.positions.vertical?.[grip.trace.key]?.shift||0:null,axis:grip.kind==='channel'?null:grip.kind};svg.setPointerCapture(e.pointerId);svg.focus({preventScroll:true});svg.style.outline='none';e.preventDefault();redraw();};
  svg.onpointermove=e=>{const p=this.point(e);if(this.drag)this.dragTo(this.pixel(e));else if($('scope-view').value==='time'){const at=this.pixel(e),grip=this.gripAt(at);this.zone=grip&&grip.kind!=='pan'?null:this.zoneAt(at);this.hover=this.zone?null:p;svg.style.cursor=this.zone==='volts'?'ns-resize':this.zone==='time'?'ew-resize':grip?.shape||'default';}else{this.zone=null;this.hover=p;svg.style.cursor='';}redraw();};
  svg.onpointerup=svg.onpointercancel=()=>{if(this.drag)persist();this.drag=null;};svg.onpointerleave=()=>{if(!this.drag){this.hover=this.zone=null;redraw();}};
  svg.onkeydown=e=>{svg.style.outline='';const mode=$('cursor-mode').value,across=['ArrowLeft','ArrowRight'].includes(e.key),key=mode==='both'?across?'time':'level':mode;if($('scope-view').value!=='time'||mode==='off'||key==='level'&&!this.active()||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();const a=Number($('cursor-active').value);this.positions[key][a]=clamp(this.positions[key][a]+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)*(e.shiftKey?.001:.01));redraw();persist();};
  svg.onwheel=e=>{e.preventDefault();if($('scope-view').value==='time')wheel(e);};
  this.bindOverview($('scope-overview'),redraw);
  // The drawing has the size of its place: when a table opens under it, it is drawn again instead of squeezed.
  if(globalThis.ResizeObserver)new ResizeObserver(()=>{if(svg.clientWidth&&(Math.max(240,svg.clientWidth)!==this.W||Math.max(70,svg.clientHeight)!==this.H))redraw();}).observe(svg);
 }
 pixel(e){const r=$('scope').getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
 point(e){const r=$('scope').getBoundingClientRect(),g=this.geom;return {x:clamp((e.clientX-r.left-g.left)/g.width),y:clamp((e.clientY-r.top-g.top)/g.height)};}
 /** The channel that the vertical controls move: the chosen one, or the first that there is. */
 active(){return selectedTrace(this.traces||[],$('measure-channel').value)||(this.traces||[]).find(t=>t.available!==false)||null;}
 panelOf(key){return this.frame?.panels.find(p=>p.keys.includes(key))||null;}
 heightOf(key,value){const p=this.panelOf(key),r=this.frame.ranges[key];return p.g.top+p.g.height-(value-r.min)/(r.max-r.min)*p.g.height;}
 /** The numbers of an axis: over them the wheel turns that knob, whichever it turns over the waves. */
 zoneAt({x,y}){const f=this.frame;if(!f||!this.context?.result||!this.context.chips)return null;const last=f.panels.at(-1)?.g;return x<f.left?'volts':last&&y>last.top+last.height?'time':null;}
 /** What is under the pointer: a cursor, the level of the trigger, a wave or its zero, or the screen itself. */
 gripAt({x,y}){
  const f=this.frame;if(!f)return null;const {left,width}=f,near=(a,b)=>Math.abs(a-b)<=GRAB;
  const panel=f.panels.find(p=>y>=p.g.top-GRAB&&y<=p.g.top+p.g.height+GRAB);if(!panel||x<left-GRAB||x>left+width+16)return null;
  if(f.moment&&panel===f.panels[0]&&y<=panel.g.top+7&&near(x,f.moment.x))return {kind:'moment',shape:'ew-resize'};
  // The mark of a wave takes little room, and a cursor can be taken anywhere along its line.
  for(const m of f.marks)if(panel.keys.includes(m.key)&&x<=m.x+15&&x>=m.x-2&&near(y,m.y))return {kind:'channel',trace:this.traces.find(t=>t.key===m.key),shape:'ns-resize'};
  if(f.cursors.time)for(const i of [1,0])if(near(x,left+this.positions.time[i]*width))return {kind:'time',cursor:true,active:i,shape:'ew-resize'};
  if(f.cursors.level&&panel===f.levelPanel)for(const i of [1,0])if(near(y,panel.g.top+this.positions.level[i]*panel.g.height))return {kind:'level',cursor:true,active:i,shape:'ns-resize'};
  if(f.trigger&&panel.keys.includes(f.trigger.key)&&x>left+width-22&&near(y,f.trigger.y))return {kind:'trigger',trace:f.trigger.trace,shape:'ns-resize'};
  const time=f.start+(x-left)/width*f.duration,last=this.times.at(-1);let best=null;
  if(time>=this.times[0]&&time<=last)for(const key of panel.keys){const t=this.traces.find(t=>t.key===key),v=interpolate(this.times,t.values,time),d=Math.abs(this.heightOf(key,v)-y);if(d<=GRAB&&(!best||d<best.d-1||key===this.active()?.key&&d<best.d+1))best={d,trace:t};}
  if(best)return {kind:'channel',trace:best.trace,shape:'grab'};
  return this.still()?{kind:'pan',shape:'grab'}:null;
 }
 /** A capture that does not move: it can be gone over. */
 still(){const {result,liveMode}=this.context||{};return !!result&&!liveMode&&result.mode!=='dc'&&result.duration>0;}
 dragTo(at){
  const d=this.drag,f=this.frame,panel=d.trace?this.panelOf(d.trace.key):f.levelPanel;
  if(d.kind==='time'){this.positions.time[d.active]=clamp((at.x-f.left)/f.width);return;}
  if(d.kind==='level'){if(panel)this.positions.level[d.active]=clamp((at.y-panel.g.top)/panel.g.height);return;}
  // In what is already captured the screen goes with the mark; while it is being captured, the mark says where the next one goes.
  if(d.kind==='moment'){const part=clamp((at.x-f.left)/f.width),near=Math.round(part*10)/10;if(this.view)this.look(f.moment.time-part*f.duration,f.duration);else setField('trigger-position',Math.round(100*(Math.abs(part-near)<.012?near:part)));return;}
  if(!panel&&d.kind!=='pan')return;
  if(d.kind==='trigger'){const r=f.ranges[d.trace.key],v=r.max-clamp((at.y-panel.g.top)/panel.g.height)*(r.max-r.min);setField('trigger-level',levelWithin(v,r.voltsPerDiv));return;}
  const dx=at.x-d.from.x,dy=at.y-d.from.y;if(!d.axis){if(Math.max(Math.abs(dx),Math.abs(dy))<4)return;d.axis=Math.abs(dx)>Math.abs(dy)&&this.still()?'pan':'channel';}
  if(d.axis==='pan'){if(Math.abs(dx)>2||this.view)this.look(d.start-dx/f.width*f.duration,f.duration);return;}
  // In automatic only its place is chosen: the scale goes on following the wave, which is not lost when it changes.
  if(d.shift!==null){this.setVertical(d.trace,{shift:Math.round((d.shift+dy/panel.g.height*DIVISIONS)*10)/10});return;}
  const r=d.range,fine=r.voltsPerDiv/10,center=Math.round(((r.min+r.max)/2+dy/panel.g.height*(r.max-r.min))/fine)*fine;this.setVertical(d.trace,{scale:r.voltsPerDiv,center});
 }
 /** Looks at another stretch of a capture that is already there. The cursors stay on their instants. */
 look(start,duration,parts=1000){
  const f=this.frame;if(!f||!this.still())return false;const [from,to]=this.extent(),fine=duration/parts,zero=f.origin||0,at=zero+Math.round((windowWithin(start,duration,from,to)-zero)/fine)*fine;
  this.positions.time=this.positions.time.map(p=>(f.start+p*f.duration-at)/duration);this.view={result:this.context.result,start:at,duration,origin:f.origin};f.start=at;f.duration=duration;return true;
 }
 extent(){const {result}=this.context,record=this.context.record||result;return [Math.max(record.startTime||0,record.series[0].time),Math.max(record.series.at(-1).time,(result.startTime||0)+result.duration)];}
 /** Turns the knob of the time to a scale, around a point of the screen. False when the capture does not reach. */
 timebase(value,x=.5,time=null){
  if($('scope-view').value!=='time'||!this.still()||!this.frame)return false;
  if(value==='auto'){const f=this.frame,{result}=this.context;if(this.view){const home=this.homeWindow(result);this.positions.time=this.positions.time.map(p=>(f.start+p*f.duration-home.start)/home.duration);}this.view=null;return true;}
  const duration=Number(value)*10,[from,to]=this.extent();if(!(duration>0)||duration>(to-from)*(1+1e-9)&&!this.context.record?.state?.key)return false;
  const f=this.frame;return this.look((time??f.start+x*f.duration)-x*duration,duration,200);
 }
 /** What is seen of a capture when nobody is looking closer: with a trigger, the window around it. */
 homeWindow(result){
  const {series,times,traces}=this;this.series=result.series;this.times=this.series.map(s=>s.time);this.traces=this.signals(this.series).traces;this.couple(result);
  const home=this.triggerWindow(this.traces.filter(t=>t.available!==false),result.startTime||0,result.duration);Object.assign(this,{series,times,traces});return home;
 }
 /** Whether the scale of a channel follows its wave, instead of being one that somebody chose. */
 automatic(t){const own=this.positions.vertical?.[t.key],common=t.unit==='V'?$('volts-a').value:t.unit==='A'?$('amps-div').value:'auto';return own?.unit===t.unit?own.scale==='auto':common==='auto';}
 setVertical(trace,{scale,center,coupling,shift}={}){
  const all=this.positions.vertical??={},list=$('scope-link').checked?this.traces.filter(t=>t.available!==false&&t.unit===trace.unit):[trace];
  for(const t of list){const own=all[t.key]?.unit===t.unit?all[t.key]:{unit:t.unit,scale:'auto',center:0,...(all[t.key]?.coupling?{coupling:all[t.key].coupling}:{})};
   if(scale!==undefined){own.scale=scale;delete own.shift;}if(shift!==undefined){if(shift)own.shift=shift;else delete own.shift;}if(center!==undefined)own.center=Number(center.toPrecision(9));if(coupling==='ac')own.coupling='ac';else if(coupling==='dc')delete own.coupling;all[t.key]=own;}
 }
 /** Lets the level of a channel through, or not. Its scale and its place stay, as on the bench, while the wave can still be seen with them. */
 setCoupling(trace,coupling){
  const list=$('scope-link').checked?this.traces.filter(t=>t.available!==false&&t.unit===trace.unit):[trace],levels={...this.levelsOf(this.context.result),...(list.some(t=>t.key==='M')?this.levelsOf(this.context.result,true):{})},now=t=>this.positions.vertical?.[t.key]?.coupling||'dc';
  const lost=list.filter(t=>{
   const r=this.frame?.ranges[t.key];if(!r||now(t)===coupling||this.automatic(t))return false;const shift=(levels[t.key]||0)*(coupling==='ac'?-1:1);let lo=Infinity,hi=-Infinity;for(const v of t.values){if(v<lo)lo=v;if(v>hi)hi=v;}
   return !(lo+shift>=r.min&&hi+shift<=r.max)||coupling==='ac'&&hi-lo<r.voltsPerDiv/2;
  });
  this.setVertical(trace,{coupling});this.settle=list.map(t=>t.key);for(const t of lost)this.positions.vertical[t.key].scale='auto';
 }
 /** Changes the volts of each division leaving in its place the value at a height of the screen: 0 is the top and 1 the bottom. */
 scaleVertical(trace,scale,y=.5){
  if(scale==='auto'){this.setVertical(trace,{scale});return;}const r=this.frame?.ranges[trace.key];if(!r){this.setVertical(trace,{scale,center:0});return;}
  const value=r.max-y*(r.max-r.min),fine=scale/10;this.setVertical(trace,{scale,center:Math.round((value+(y-.5)*DIVISIONS*scale)/fine)*fine});
 }
 wheel(e,{live=false,changed=()=>{}}={}){
  const f=this.frame;if(!f)return;const at=this.pixel(e),x=clamp((at.x-f.left)/f.width),zone=this.zoneAt(at)||(at.x<f.left?'volts':null),beside=zone==='volts';
  // The numbers of an axis turn their own knob. Over the waves it is the one that was chosen, and the other one with Shift.
  const vertical=zone?beside:($('wheel-axis')?.value==='y')!==!!e.shiftKey;
  // With Shift the browser gives the turn of the wheel as if it were horizontal.
  if(!e.shiftKey&&!e.ctrlKey&&!beside&&Math.abs(e.deltaX||0)>Math.abs(e.deltaY||0)){if(this.still()){this.look(f.start+e.deltaX/f.width*f.duration,f.duration);this.redraw?.();}return;}
  const raw=(e.deltaY||e.deltaX||0)*(e.deltaMode===1?33:e.deltaMode===2?100:1);if(!raw)return;
  // A touchpad sends many small turns: each step of a knob takes about half a notch of a wheel.
  const now=e.timeStamp||0;if(Math.sign(raw)!==Math.sign(this.turned)||now-this.turnedAt>250)this.turned=0;this.turnedAt=now;this.turned+=raw;if(Math.abs(this.turned)<50)return;const direction=Math.sign(this.turned);this.turned=0;
  // Up and down, what stays in its place is the wave at the instant of the pointer: turning the knob does not lose it.
  if(vertical){
   const panel=f.panels.find(p=>at.y>=p.g.top&&at.y<=p.g.top+p.g.height)||f.panels[0],chosen=this.active(),trace=panel.keys.includes(chosen?.key)?chosen:this.traces.find(t=>t.key===panel.keys[0]);if(!trace)return;
   const next=nextStep(scaleSteps,f.ranges[trace.key].voltsPerDiv,direction);if(next){const time=f.start+x*f.duration,there=!beside&&time>=this.times[0]&&time<=this.times.at(-1),y=there?(this.heightOf(trace.key,interpolate(this.times,trace.values,time))-panel.g.top)/panel.g.height:.5;this.scaleVertical(trace,next,y>=0&&y<=1?y:clamp((at.y-panel.g.top)/panel.g.height));this.say(at,`↕ ${trace.key==='M'?'ƒ':trace.name} · ${format(next,trace.unit)}/div`);this.redraw?.();this.persist?.();}return;
  }
  const next=nextStep(timeSteps,f.duration/10,direction);if(!next)return;const told=()=>this.say(at,`↔ ${format(next,'s')}/div`);
  if(!live&&direction>0&&this.still()){const [from,to]=this.extent();if(this.view&&f.duration>=(to-from)*(1-1e-9))return;}
  if(live||!this.timebase(next,x,this.held(at,x))){$('time-div').value=this.option(next);told();changed();return;}
  $('time-div').value=this.option(next);told();this.redraw?.();this.persist?.();
 }
 /** Says for a moment, next to the pointer, which axis changed and what it has now. */
 say(at,text){this.badge={...at,text,until:Date.now()+1100};clearTimeout(this.quiet);this.quiet=setTimeout(()=>{this.badge=null;this.redraw?.();},1150);this.quiet?.unref?.();}
 /** The instant that a turn of the wheel leaves in its place. A narrow peak takes less than a point of the screen: the one beside
 * the pointer is taken, and it stays while the wheel turns without moving the pointer. */
 held(at,x){
  const f=this.frame,kept=this.anchor;if(kept&&kept.result===this.context.result&&Math.abs(kept.x-at.x)<=1&&Math.abs(kept.time-f.start-x*f.duration)<f.duration/50)return kept.time;
  let time=f.start+x*f.duration;const trace=this.active(),r=trace&&f.ranges[trace.key],reach=4/f.width*f.duration;
  if(r&&time>=this.times[0]&&time<=this.times.at(-1)){const here=interpolate(this.times,trace.values,time);let most=(r.max-r.min)*.1,best=null;this.times.forEach((t,i)=>{if(Math.abs(t-time)>reach)return;const d=Math.abs(trace.values[i]-here);if(d>most){most=d;best=t;}});if(best!==null)time=best;}
  this.anchor={x:at.x,time,result:this.context.result};return time;
 }
 option(value){return [...$('time-div').options].find(o=>Math.abs(Number(o.value)-value)<=value*1e-9)?.value||'auto';}
 /** A few words in the middle of the screen, over its axes. */
 notice(words){const g=this.geom,x=g.left+g.width/2,y=g.top+g.height/2,w=words.length*6.2+26;return `<g class="scope-notice"><rect x="${x-w/2}" y="${y-13}" width="${w}" height="26" rx="6" fill="#16181c" stroke="#33363d"/>${text(x,y+4,words,'#b3b7bf','middle',11)}</g>`;}
 /** Cursors that were left out of the screen come back to it. */
 recoverCursors(){for(const [key,back]of [['time',[.25,.75]],['level',[.35,.65]]])if(this.positions[key].some(p=>!(p>=0&&p<=1)))this.positions[key]=back;}
 draw(context){context=this.steady(context);this.context=context;this.marks=null;const {result,project,liveMode}=context;if(this.view&&(liveMode||this.view.result!==result||$('scope-view').value!=='time'))this.view=null;const svg=$('scope'),W=Math.max(240,svg.clientWidth||720),H=Math.max(70,svg.clientHeight||160);
  svg.setAttribute('viewBox',`0 0 ${W} ${H}`);this.W=W;this.H=H;this.geom={left:58,top:20,width:W-76,height:H-(context.chips?36:30)};this.series=this.view?this.stretch(context.detail?.seriesFor(result,this.view.start,this.view.duration)||(context.record||result).series):result?.series||[];this.times=this.series.map(s=>s.time);
  const data=this.signals(this.series);this.traces=data.traces;if($('scope-view').value==='time')this.couple(result);
  const mode=$('scope-view').value;$('scope-view').closest('.instrument-tabs').querySelector('.scope-menu').classList.toggle('fft-active',mode==='fft');$('cursor-mode').disabled=$('cursor-active').disabled=mode!=='time';
  svg.setAttribute('aria-label',mode==='xy'?'Gráfico XY de Lissajous':mode==='fft'?'Espectro de amplitud FFT':'Osciloscopio temporal con cursores');
  this.aside='';let out='',reading='';try{({out,reading}=mode==='xy'?this.xy():mode==='fft'?this.fft():this.time());}catch(err){out=text(W/2,H/2,err.message,'#e7ba66','middle');reading='';}
  if(!result)out+=this.notice('Ejecutá la simulación');
  if(!data.compatible&&$('scope-math').value!=='none'){const missing=['A','B'].filter(name=>!data.traces.some(t=>t.name===name&&t.available!==false));reading=data.incompatibility==='expression'?'Expresión: '+data.expressionError[0].toLowerCase()+data.expressionError.slice(1):data.incompatibility==='unavailable'?`Operación no disponible: ${missing.length===1?'la señal '+missing[0]+' no está disponible':'las señales '+missing.join(' y ')+' no están disponibles'}.`:'Operación no disponible: A y B tienen unidades distintas.';}
  svg.innerHTML=out;const holes=data.traces.find(t=>t.missing)?.missing,note=(holes?`ƒ sin valor en ${holes} de ${this.realIndices().length} muestras`:'')||result?.resolutionWarning&&(liveMode&&this.context.chips?'Pocos puntos por ciclo: elegí un s/div menor.':result.resolutionWarning)||(result?.historyPartial?'Historial parcial: se conservan muestras consecutivas recientes sin alterar su frecuencia.':'')||(result?.protocol?.captureLimited||result?.whole&&result.unedged?(result.whole?'Acercate para ver todos los pulsos.':'Captura parcial: reducí s/div para ver todos los pulsos.'):'');const line=[reading,note].filter(Boolean).join(' · '),place=$('cursor-reading');place.textContent=line;place.title=[line,this.aside].filter(Boolean).join(' · '); // whole, when it does not fit
  // Beside many controls there is no room for the values under the pointer: then they go inside the screen.
  if(context.chips&&reading&&(mode==='time'||this.hover)&&place.scrollWidth>place.clientWidth+1){const g=mode==='time'&&this.frame?.panels.at(-1)?.g||this.geom,w=line.length*5.7+12,right=Math.min(this.W-4,Math.max(g.left+g.width-4,w+4)),y=mode==='time'?g.top+g.height-5:g.top+(mode==='fft'?-3:19);place.textContent='';svg.insertAdjacentHTML('beforeend',`<g class="scope-badge"><rect x="${right-w}" y="${y-15}" width="${w}" height="18" rx="4" fill="#0f1216" opacity=".86"/>${text(right-w/2,y-2,line,'#d5d9e0','middle',10.5)}</g>`);}
  this.trouble=data.incompatibility==='expression'&&result?data.expressionError:holes?`No tiene un valor definido en ${holes} de las ${this.realIndices().length} muestras: ahí la curva se corta.`:'';const axis=svg.nextElementSibling;axis.style.marginLeft=this.geom.left+'px';axis.style.marginRight=(W-this.geom.left-this.geom.width)+'px';
  this.measures();this.overview();
  if(context.detail){if(this.view){const {start,duration}=this.view,[from,to]=this.extent();context.detail.want({project,result,start,duration,from,to:Math.min(to,(context.record||result).series.at(-1).time),count:this.times.reduce((n,t)=>n+(t>=start&&t<=start+duration),0)});}else context.detail.stop();}
  // What the single shot was waiting for is on the screen.
  if(this.single&&this.caught?.result===result&&liveMode){this.single=null;this.onCaught?.();}
 }
 /** The samples of the stretch that is being looked at, with the one before and the one after. */
 stretch(series){
  const {start,duration}=this.view,find=time=>{let a=0,b=series.length;while(a<b){const m=(a+b)>>>1;if(series[m].time<time)a=m+1;else b=m;}return a;};
  return series.slice(Math.max(0,find(start)-1),Math.min(series.length,find(start+duration)+1));
 }
 /** The probes that are in AC, whose level does not get to the operation either. */
 coupled(){return $('scope-view').value==='time'?channelNames.filter(name=>this.positions.vertical?.[name]?.coupling==='ac'):[];}
 /** The probes as they come, and the operation with what each one lets through. */
 signals(series){
  const {project,result}=this.context,math=$('scope-math').value,ac=math!=='none'&&result?this.coupled():[],all=ac.length?this.levelsOf(result):null;
  return scopeTraces(series,scopeChannels($),math,{project,result,expression:$('scope-expression')?.value,...(all?{levels:Object.fromEntries(ac.map(name=>[name,all[name]??0]))}:{})});
 }
 /** The signals of a capture as they are on the screen, to take them somewhere else. */
 seen(context){
  const before=this.context,own=this.traces;this.context={...before,...context};
  try{this.traces=this.signals(context.result.series).traces;if($('scope-view').value==='time')this.couple(context.result);return this.traces.filter(t=>t.available!==false);}finally{this.context=before;this.traces=own;}
 }
 /** What a channel in AC does not let through: its level, which does not change on looking closer. */
 couple(result){
  let levels=null;for(const t of this.traces){if(this.positions.vertical?.[t.key]?.coupling!=='ac'||t.available===false)continue;t.coupling='ac';if(t.key!=='M')levels??=this.levelsOf(result);
   const level=t.level=(t.key==='M'?this.levelsOf(result,true):levels)[t.key]??0;t.values=t.values.map(v=>v-level);}
 }
 /** The level of each signal, from all that is kept of it and not only from what is seen: a piece of a slow wave is not a level.
  * In live, a faster scale keeps less time than before; the level goes on from the one there was, as in a capacitor in series. */
 levelsOf(result,math=false){
  const record=this.context.record||result,series=record?.series||[],slot=math?'keptMath':'kept',key=this.signalsKey()+(math?this.coupled():''),kept=this[slot];if(kept?.series===series&&kept.key===key)return kept.levels;
  const to=series.at(-1)?.time??0,span=to-(series[0]?.time??0),follows=(this.context.liveMode||record!==result)&&kept?.key===key&&to>=kept.to;if(follows&&to-kept.to<span/20)return kept.levels;
  const {means}=math?this.whole(series):this.probes(series),slow=follows&&span<kept.span*.9,part=slow?Math.min(1,(to-kept.to)/kept.span):1,levels=slow?Object.fromEntries(Object.entries(means).map(([k,v])=>[k,kept.levels[k]===undefined?v:kept.levels[k]+(v-kept.levels[k])*part])):means;
  this[slot]={series,key,to,span:slow?kept.span:span,levels};return levels;
 }
 /** What the bus on the channels says in all that is captured, or null if none is being read. Where the capture left out pulses, the
  * stretch that is being looked at, which has them all, is the one that is read. */
 decoded(){
  const {project,result,record}=this.context||{},settings=normalizeDecoder(project?.simulation?.decoder);if(!settings||!result||result.mode==='dc'||this.context.blank)return null;
  // The lines of a bus are followed apart, whole. Live, or with others chosen later, there is what the capture has.
  const used=Object.values(settings.lines),ids=scopeChannels($).filter(c=>used.includes(c.name)),all=!record||record===result?followed(result,ids.map(c=>c.id)):null;
  const partial=!all&&!!(result.protocol?.captureLimited||result.crowded||result.whole&&result.unedged),series=partial&&this.view?this.series:(record||result).series,key=JSON.stringify(settings)+this.signalsKey(),kept=this.read?.series===series&&this.read.key===key?this.read:null;if(kept)return kept.data;
  if(all){const data=decode(settings,all.times,Object.fromEntries(ids.map((c,k)=>[c.name,all.values[k]])));data.format=settings.format;this.read={series,key,data};return data;}
  const rows=series.filter(s=>!s.synthetic),{traces}=series.length?scopeTraces(series,scopeChannels($),'none',{project,result}):{traces:[]},real=series.flatMap((s,i)=>s.synthetic?[]:[i]);
  const data=decode(settings,rows.map(s=>s.time),Object.fromEntries(traces.filter(t=>t.available!==false).map(t=>[t.name,real.map(i=>t.values[i])])));
  if(partial)data.notes.push(this.view?'La captura no guardó todos los pulsos: se lee solo el tramo que estás viendo.':'La captura no guardó todos los pulsos y puede faltar algo: volvé a simular, y se guardan enteras las líneas que se leen.');
  data.format=settings.format;this.read={series,key,data};return data;
 }
 /** The bytes over the waves, one lane for each line. A byte that is too narrow for its value is only a mark. */
 lanes(data,{start,duration,left,width}){
  const at=t=>left+(t-start)/duration*width,edge=v=>Math.max(left,Math.min(left+width,v));let out='';
  data.lanes.forEach((lane,k)=>{
   const y=5+k*LANE,color=this.traces.find(t=>t.name===lane.channel)?.color||'#8ab4f8';let solid=null;const bar=()=>{if(solid)out+=`<rect x="${solid[0].toFixed(1)}" y="${y+3}" width="${Math.max(1,solid[1]-solid[0]).toFixed(1)}" height="${LANE-9}" fill="${solid[2]?'#ff7b72':color}" opacity=".55"/>`;solid=null;};
   out+=text(left-6,y+11,lane.name,color,'end',9.5);
   for(const [i,f]of lane.frames.entries()){
    if(f.end<start||f.start>start+duration)continue;const a=edge(at(f.start)),b=edge(at(f.end)),wide=b-a;
    if(f.start===f.end){bar();const label=frameTexts(f,data.format)[0];out+=`<path d="M${a.toFixed(1)} ${y}v${LANE-3}" stroke="${f.kind==='stop'||f.kind==='release'?'#f2a65a':'#7ee2a8'}" stroke-width="1.4"/>`+(label&&width/duration*(beside(lane.frames,i)||duration)>16?text(a+(f.kind==='stop'?-3:3),y+11,label,'#aeb4be',f.kind==='stop'?'end':'start',9):'');continue;}
    if(wide<5){if(solid&&a-solid[1]<2&&solid[2]===!!f.error)solid[1]=b;else{bar();solid=[a,b,!!f.error];}continue;}
    bar();const say=frameTexts(f,data.format).find(t=>t.length*5.7+6<=wide),tone=f.error?'#ff7b72':f.kind==='address'?'#e7ba66':color;
    out+=`<g class="scope-frame"><rect x="${(a+.5).toFixed(1)}" y="${y+.5}" width="${(wide-1).toFixed(1)}" height="${LANE-4}" rx="3" fill="${tone}" fill-opacity=".16" stroke="${tone}" stroke-width="1"/>${say?text((a+b)/2,y+11,escaped(say),'#e8ebf0','middle',9.5):''}<title>${escaped(frameTexts(f,data.format)[0])}</title></g>`;
   }
   bar();
  });
  return out;
 }
 signalsKey(){return [...scopeChannels($).map(c=>c.name+c.id+c.quantity),$('scope-math').value,$('scope-expression')?.value].join('|');}
 /** The signals of a whole capture: their means, and what the automatic scales take into account. */
 whole(series){
  const key=this.signalsKey()+this.coupled(),kept=this.full.get(series);if(kept?.key===key)return kept;
  const made={key,...this.gathered(series,this.signals(series).traces)};this.full.set(series,made);return made;
 }
 /** The same for the probes alone, which do not depend on what each one lets through. */
 probes(series){
  const key=this.signalsKey(),kept=this.bare.get(series);if(kept?.key===key)return kept;
  const made={key,...this.gathered(series,scopeTraces(series,scopeChannels($),'none',{project:this.context.project,result:this.context.result}).traces)};this.bare.set(series,made);return made;
 }
 gathered(series,all){
  const real=series.flatMap((s,i)=>s.synthetic?[]:[i]),means={};
  for(const t of all){if(t.available===false)continue;t.values=real.map(i=>t.values[i]);const kept=t.missing?real.filter((_,k)=>!Number.isNaN(t.values[k])):null;
   // Two instants of the same time weigh nothing: the mean is the area over the time.
   const times=(kept||real).map(i=>series[i].time),values=kept?t.values.filter(v=>!Number.isNaN(v)):t.values;let area=0;for(let i=1;i<values.length;i++)area+=(times[i]-times[i-1])*(values[i]+values[i-1])/2;const long=times.at(-1)-times[0];means[t.key]=long>0?area/long:values[0]??0;}
  return {traces:all,means};
 }
 // The figures of each signal under the plot: what the cursors mark and the automatic measures.
 measures(){
  const host=$('scope-measures'),automatic=$('scope-statistics').checked,marks=this.context.chips?this.marks:null;host.hidden=!this.context.result||!automatic&&!marks;if(host.hidden)return;
  // Until something triggers there is nothing to measure, as there is nothing on the screen.
  if(this.context.blank){host.innerHTML=`<table><thead><tr><th></th><th>RMS</th><th>Pico a pico</th><th>Media</th></tr></thead><tbody>${this.traces.filter(t=>t.available!==false).map(t=>`<tr><th style="color:${t.color}">${t.key==='M'?'ƒ':t.name}</th><td>—</td><td>—</td><td>—</td></tr>`).join('')}</tbody></table>`;return;}
  const real=this.realIndices(),rows=this.traces.filter(t=>t.available!==false).map(t=>{
   const indices=t.missing?real.filter(i=>!Number.isNaN(t.values[i])):real,times=indices.map(i=>this.times[i]),values=indices.map(i=>t.values[i]),s=statistics(times,values,indices.map(i=>!!this.series[i].thin));if(!s)return null;
   // Next to the swing of the signal, the last digits of the calculation are a zero.
   const say=v=>format(Math.abs(v)<s.peakToPeak*1e-6?0:v,t.unit),mark=marks?.channels.find(c=>c.name===t.name),cells=mark?[['En T1',say(mark.a)],['En T2',say(mark.b)],['Diferencia',say(mark.delta)]]:[];
   if(automatic){
    cells.push(['RMS',format(s.rms,t.unit)],['pp',format(s.peakToPeak,t.unit)],['Media',this.context.chips?say(s.mean):format(s.mean,t.unit)]);
    if(s.missed)cells.push(['f','acercate para medirla']);
    if(s.frequency){const p=pulseMetrics(times,values);let thd=null;try{thd=harmonicDistortion(times,values);}catch{}cells.push(['f',format(s.frequency,'Hz')]);if(p){cells.push(['Ciclo',(p.duty*100).toFixed(1)+' %']);for(const [name,edge]of [['tr','rise'],['tf','fall']])if(p[edge]!==null)cells.push([name,(p.sampled[edge]?'':'< ')+format(p[edge],'s')]);}if(thd!==null)cells.push(['THD',(thd*100).toFixed(2)+' %']);}
   }
   return {trace:t,cells};
  }).filter(Boolean);
  if(!this.context.chips){host.innerHTML=rows.map(({trace:t,cells})=>`<span style="color:${t.color}"><b>${t.name}</b> · ${cells.map(c=>c.join(' ')).join(' · ')}</span>`).join('');return;}
  const order=['En T1','En T2','Diferencia','RMS','pp','Media','f','Ciclo','tr','tf','THD'],heads={pp:'Pico a pico',f:'Frecuencia','Ciclo':'Ciclo útil',tr:'Subida',tf:'Bajada',...(marks?{'En T1':'T1 · '+format(marks.t1,'s'),'En T2':'T2 · '+format(marks.t2,'s'),'Diferencia':'Δ '+format(marks.dt,'s')+(marks.inverse===null?'':' · '+format(marks.inverse,'Hz'))}:{})},columns=order.filter(k=>rows.some(r=>r.cells.some(c=>c[0]===k)));
  host.innerHTML=`<table><thead><tr><th></th>${columns.map(k=>`<th>${heads[k]||k}</th>`).join('')}</tr></thead><tbody>${rows.map(({trace:t,cells})=>`<tr><th style="color:${t.color}">${t.key==='M'?'ƒ':t.name}</th>${columns.map(k=>`<td>${cells.find(c=>c[0]===k)?.[1]??'—'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
 }
 realIndices(){return this.series.flatMap((s,i)=>s.synthetic?[]:[i]);}
 /** The signals without the row that only says where the drawing starts: nothing was measured there. */
 measured(traces){const real=this.realIndices(),pick=list=>real.length===this.times.length?list:real.map(i=>list[i]);return {times:pick(this.times),traces:traces.map(t=>({...t,values:pick(t.values)}))};}
 axes(xrange,yrange,{xunit='s',yunit='V',ticks=false,rows=DIVISIONS,cols=10,ycolor='#c0c3ca',screen=false}={}){const g=this.geom,right=g.left+g.width,bottom=g.top+g.height,small=g.width<260;let out='';
  // In a small screen, as many numbers as fit without touching.
  const longest=ticks&&small?Math.max(...Array.from({length:cols/2+1},(_,i)=>tickTime(xrange,i*2,xunit,cols).length)):0,step=!small||g.width/cols*2>longest*5.6+6?2:cols/2;
  for(let i=0;i<=cols;i++){out+=`<path class="scope-grid" d="M${g.left+i*g.width/cols} ${g.top}V${bottom}"/>`;if(xunit==='Hz'&&(this.context?.chips||i>0&&i<cols&&i!==cols/2)&&(g.width>=650||i%2===0))out+=text(g.left+i*g.width/cols,bottom+10,format(xrange.min+i*(xrange.max-xrange.min)/cols,xunit),'#9fa3ac',i===cols?'end':this.context?.chips&&i===0?'start':'middle',9);else if(ticks&&i%step===0)out+=text(g.left+i*g.width/cols,Math.min(bottom+12,this.H-2),tickTime(xrange,i,xunit,cols),'#9fa3ac',i===cols?'end':small&&i===0?'start':'middle',9.5);}
  const row=g.height/rows,value=i=>tidy(yrange.max-i*(yrange.max-yrange.min)/rows,yrange.max-yrange.min),each=row>=15?1:rows%2?1:row*2>=11?2:rows/2;
  for(let i=0;i<=rows;i++)out+=`<path class="scope-grid" d="M${g.left} ${g.top+i*row}H${right}"/>`+(i%each===0&&(g.height>=45||i===rows/2)?text(g.left-6,g.top+i*row+3,format(value(i),yunit,digitsFor(value(i),(yrange.max-yrange.min)/rows)),ycolor,'end',g.height<45?9:10):'');
  if(screen){
   // The two axes of the screen, with five marks in each division.
   const cx=g.left+g.width/2,cy=g.top+g.height/2;let ticks='';for(let i=1;i<50;i++)ticks+=`M${(g.left+i*g.width/50).toFixed(1)} ${(cy-2).toFixed(1)}v4`;if(row>=12)for(let i=1;i<rows*5;i++)ticks+=`M${(cx-2).toFixed(1)} ${(g.top+i*row/5).toFixed(1)}h4`;
   out+=`<path class="scope-axes" d="M${cx} ${g.top}V${bottom}M${g.left} ${cy}H${right}${ticks}"/>`;
  }
  const zero=bottom+yrange.min/(yrange.max-yrange.min)*g.height,labelled=this.context?.chips&&g.height>=45&&Array.from({length:rows+1},(_,i)=>i).some(i=>i%each===0&&Math.abs(g.top+i*row-zero)<2);if(zero>=g.top&&zero<=bottom)out+=`<path class="zero-reference" d="M${g.left} ${zero}H${right}" stroke="#acb0b9" stroke-dasharray="5 4"/>`+(g.height>=24&&!labelled&&!screen?text(g.left+4,Math.max(g.top+10,zero-4),'0 '+yunit):'');
  $('axis-start').textContent=format(xrange.min,xunit);$('axis-mid').textContent=format((xrange.min+xrange.max)/2,xunit);$('axis-end').textContent=format(xrange.max,xunit);
  return out;
 }
 /** Where in the screen the trigger goes, from 0 to 1. */
 place(){const el=$('trigger-position'),v=el?Number(settingValue(el)):NaN;return Number.isFinite(v)?clamp(v/100):.1;}
 // Places the latest trigger crossing where its mark is, 10 % into the window unless it was moved. The window is half as
 // long as the record, which the capture doubles while a trigger is armed. A single shot takes the first crossing after it was asked for.
 triggerWindow(active,start,duration){
  const mode=$('trigger-mode')?.value,source=active.find(t=>t.name===($('trigger-source')?.value||'A')),times=this.times,first=this.series[0]?.synthetic?2:1;
  if(!edges.includes(mode)||!source||times.length<4||this.context.result?.whole)return {start,duration,armed:false};
  const span=duration/2,place=this.place(),end=Math.min(start+duration,times.at(-1)),level=Number(settingValue($('trigger-level')))||0,values=source.values,rising=mode==='rising',result=this.context.result,key=[mode,source.name,level].join('|');
  const at=time=>({start:Math.max(start,time-span*place),duration:span,armed:true,level,source,time});if(this.caught?.result===result&&this.caught.key===key)return at(this.caught.time);
  const single=this.context.replay?null:this.single;let found=null;
  for(let i=times.length-1;i>=first;i--){
   if(times[i]+span*(1-place)>end)continue;
   const a=values[i-1],b=values[i];
   if(rising?a<level&&b>=level:a>level&&b<=level){
    const t=times[i-1]+(times[i]-times[i-1])*(level-a)/(b-a);
    if(!single)return at(t);if(t<=single.from)break;found=t;
   }
  }
  if(found!==null){this.caught={result,key,time:found};return at(found);}
  return {start:end-span,duration:span,armed:false,level,source};
 }
 /** In Normal, and while a single shot waits, the last screen that triggered stays until there is another one. */
 steady(context){
  const {result,liveMode}=context,on=!!result&&!!context.chips&&$('scope-view').value==='time'&&edges.includes($('trigger-mode')?.value),key=context.project?.id+'|'+$('time-div').value;this.status=null;
  if(!on||!this.single&&$('trigger-run')?.value!=='normal'){this.screen=null;return context;}
  if(this.screen&&(this.screen.key!==key||this.screen.last.state?.time>result.state?.time))this.screen=null;
  const shown=()=>this.screen?.result?{...context,result:this.screen.result,record:this.screen.record,replay:true}:{...context,blank:true};
  // Pausing does not change what is seen.
  if(!liveMode)return this.screen?.result&&this.screen.last===result&&this.screen.result!==result?shown():context;
  if(this.single&&this.single.from>result.state?.time)this.single.from=-1;
  this.context=context;this.series=result.series;this.times=this.series.map(s=>s.time);this.traces=this.signals(this.series).traces;this.couple(result);
  if(this.triggerWindow(this.traces.filter(t=>t.available!==false),result.startTime||0,result.duration).armed){this.screen={key,result,record:context.record,last:result};return context;}
  if(this.screen)this.screen.last=result;this.status='waiting';return shown();
 }
 /** Gets the trigger ready for a single shot. True when the capture changes because of it. */
 arm(from=-1){
  const mode=$('trigger-mode'),fresh=!edges.includes(mode.value),chosen=this.active(),{result,record,blank}=this.context||{};
  if(fresh){mode.value='rising';if(chosen&&chosen.key!=='M')$('trigger-source').value=chosen.name;}
  const [low,high]=this.reach();if(high>low&&!crosses(mode.value,this.level(),low,high))this.centerLevel();
  this.single={from};this.caught=null;this.screen=fresh||!result||blank?null:{key:this.context.project?.id+'|'+$('time-div').value,result,record,last:result};return fresh;
 }
 disarm(){this.single=null;}
 level(){return Number(settingValue($('trigger-level')))||0;}
 /** Between which values the signal of the trigger moves. The row that only says where the drawing starts is not one of them. */
 reach(source=(this.traces||[]).find(t=>t.name===$('trigger-source')?.value&&t.available!==false)){let low=Infinity,high=-Infinity;if(source&&this.context?.result)source.values.forEach((v,i)=>{if(this.series[i]?.synthetic)return;if(v<low)low=v;if(v>high)high=v;});return [low,high];}
 /** The level to the middle of the wave, as on pressing its knob. */
 centerLevel(){const [low,high]=this.reach();if(high>=low){const v=(low+high)/2;setField('trigger-level',Math.abs(v)<(high-low)*1e-3?0:levelWithin(v,high-low));}}
 triggerLevel(active){const source=active.find(t=>t.name===($('trigger-source')?.value||'A'));return edges.includes($('trigger-mode')?.value)&&source?{source,level:this.level()}:{};}
 time(){this.frame=null;const {result,project,liveMode}=this.context;let duration=result?.duration||.02,start=result?.startTime||0;
  const active=this.traces.filter(t=>t.available!==false),chips0=!!this.context.chips;const trigger=result?this.view?{start:this.view.start,duration:this.view.duration,...this.triggerLevel(active)}:this.triggerWindow(active,start,duration):{start,duration};start=trigger.start;duration=trigger.duration;if(!this.view)this.base={result,time:trigger.armed?trigger.time:start,armed:!!trigger.armed};const base=this.base?.result===result?this.base:{time:start,armed:false},blank=!!this.context.blank;if(trigger.source&&chips0&&!this.status)this.status=liveMode?trigger.armed?'triggered':'free':this.caught?.result===result?'caught':null;if(!active.length&&result)return {out:text(this.W/2,this.H/2,'Señal no disponible','#e7ba66','middle'),reading:'Elegí otro punto de medición.'};const chosen=this.active();
  // Going back to screens from before, the automatic scale takes in what happened there.
  const basis=this.view?this.whole(this.captureSeen().series).traces.filter(t=>t.available!==false).map(t=>{const now=active.find(a=>a.key===t.key);return {...t,coupling:now?.coupling,level:now?.level,values:now?.coupling==='ac'?t.values.map(v=>v-now.level):t.values};}):active;
  const drawn=!this.view&&this.series[0]?.synthetic?1:0,forRange=basis.map(t=>({...t,values:t.values.slice(drawn)}));
  if(liveMode&&!project.components.some(c=>['ac','pulse','clock','funcgen'].includes(c.type)))for(const t of forRange)if(t.unit==='V'&&t.coupling!=='ac'&&['capacitor','electrolytic'].includes(project.components.find(c=>c.id===t.id)?.type))t.values.push(0,...project.components.filter(c=>['dc','battery'].includes(c.type)).map(c=>c.value));
  // What is left of a flat level without it are the last digits of the calculation: they are not a signal.
  for(const t of forRange)if(t.level)t.values.push(-1e-3*Math.abs(t.level),1e-3*Math.abs(t.level));
  // The reference is there to be compared: an automatic scale leaves room for it.
  const saved=result&&this.referenceFor(active);if(saved?.own)forRange.find(t=>t.key===saved.trace.key)?.values.push(saved.low,saved.high);
  if(!result)forRange.forEach(t=>t.values=[-5,5]);
  const fixed=id=>$(id).value==='auto'?null:Number($(id).value),ranges=traceRanges(forRange,this.positions.vertical,{volts:fixed('volts-a'),amps:fixed('amps-div'),offset:Number(settingValue($('offset-a')))||0});
  // On another coupling the wave has another height: the place that was chosen gives way so that it is seen whole.
  if(this.settle){for(const t of forRange){const own=this.positions.vertical?.[t.key],r=ranges[t.key];if(!this.settle.includes(t.key)||!own?.shift)continue;let lo=Infinity,hi=-Infinity;for(const v of t.values){if(v<lo)lo=v;if(v>hi)hi=v;}if(!(hi>=lo))continue;
   const div=r.voltsPerDiv,shift=Math.min(own.shift+Math.floor((lo-r.min)/div*10)/10,Math.max(own.shift+Math.ceil((hi-r.max)/div*10)/10,own.shift)),by=(shift-own.shift)*div;if(shift)own.shift=Number(shift.toFixed(1));else delete own.shift;ranges[t.key]={...r,min:r.min+by,max:r.max+by};}this.settle=null;}
  let unmet='';if(result&&trigger.source&&!trigger.armed&&!this.view&&this.context.chips&&!blank){const [lo,hi]=this.reach(trigger.source);if(!crosses($('trigger-mode').value,trigger.level,lo,hi))unmet=`Sin disparo: ${trigger.source.name} no ${hi<trigger.level||lo>trigger.level?'llega a':'cruza'} ${format(trigger.level,trigger.source.unit)}`;}
  const panels=$('scope-layout').value==='separate'?active.map(t=>[t]):[...new Set(active.map(t=>t.unit))].map(u=>active.filter(t=>t.unit===u));
  const selected=selectedTrace(this.traces,$('measure-channel').value),chips=!!this.context.chips,cursorMode=$('cursor-mode').value,leveled=cursorMode==='both'?chosen:selected,levelPanel=panels.findIndex(items=>items.includes(leveled)),named=!chips||panels.length>1,margins=chips?{heading:named?17:8,footing:16}:{},origin=this.view?this.view.origin:trigger.armed&&chips?trigger.time:chips&&(liveMode||result?.startTime>0)?start:0;this.scales={time:duration/10,...Object.fromEntries(active.toReversed().map(t=>[t.unit,ranges[t.key].voltsPerDiv]))};this.shown=Object.fromEntries(active.map(t=>[t.key,{unit:t.unit,div:ranges[t.key].voltsPerDiv,auto:!(this.positions.vertical?.[t.key]?.unit===t.unit&&typeof this.positions.vertical[t.key].scale==='number'),coupling:t.coupling||'dc',active:t===chosen}]));let out='';
  this.frame={start,duration,origin,left:58,width:this.W-76,ranges,panels:[],marks:[],trigger:null,moment:null,cursors:{time:['time','both'].includes(cursorMode),level:['level','both'].includes(cursorMode)&&!!leveled},levelPanel:null};
  // The bytes of a bus take some room over the waves, unless there is nearly none.
  const bus=result?this.decoded():null,room=bus?.lanes.length&&this.H>120+LANE*bus.lanes.length?LANE*bus.lanes.length+4:0;if(room)out+=this.lanes(bus,{start,duration,left:58,width:this.W-76});
  panels.forEach((items,index)=>{const main=items.includes(chosen)?chosen:items[0],range=ranges[main.key],mixed=items.some(t=>ranges[t.key].min!==range.min||ranges[t.key].max!==range.max),g=panelGeometry(this.W,this.H-room,panels.length,index,margins);g.top+=room;const compact=g.height<45;this.geom=g;
   const at={keys:items.map(t=>t.key),g};this.frame.panels.push(at);if(index===levelPanel)this.frame.levelPanel=at;const dyOf=t=>{const r=ranges[t.key];return v=>g.top+g.height-(v-r.min)/(r.max-r.min)*g.height;};
   out+=this.axes({min:start-origin,max:start-origin+duration},range,{yunit:main.unit,ticks:chips&&index===panels.length-1,screen:chips,ycolor:mixed?main.color:undefined})+(!chips?text(this.W-18,g.top-(compact?3:7),format(range.voltsPerDiv,items[0].unit)+'/div','#c0c3ca','end',compact?9:10):'');
   out+=`<defs><clipPath id="scope-clip-${index}"><rect x="${g.left}" y="${g.top}" width="${g.width}" height="${g.height}"/></clipPath></defs>`;
   if(saved&&items.includes(saved.trace)){const own=this.reference;out+=`<path class="scope-reference" d="${tracePath(own.times,own.values,time=>g.left+(base.time+time-start)/duration*g.width,dyOf(saved.trace),{linear:own.linear})}" clip-path="url(#scope-clip-${index})" fill="none" stroke="#c9ced8" stroke-width="1.4" stroke-dasharray="6 4" opacity=".75"/>`;}
   // Where the trigger is in time, over the screen. In a stretch that does not have it, at the side where it was left.
   if(chips&&index===0&&trigger.source&&result&&(!this.view||base.armed)){const part=!this.view&&!trigger.armed?this.place():(base.time-start)/duration,x=g.left+clamp(part)*g.width;this.frame.moment={x,time:base.time};out+=`<path class="scope-mark" data-moment d="M${x-6} ${g.top-7.5}h12v8l-6 5.5l-6 -5.5z" fill="${trigger.source.color}"${part<0||part>1?' opacity=".45"':''}/>`+text(x,g.top+1,'T','#14171b','middle',9);}
   if(trigger.source&&items.includes(trigger.source)){const y=Math.max(g.top,Math.min(g.top+g.height,dyOf(trigger.source)(trigger.level)));this.frame.trigger={key:trigger.source.key,trace:trigger.source,y};if(unmet)out+=text(g.left+g.width-6,y<g.top+16?y+13:y-5,unmet,trigger.source.color,'end');out+=`<path class="trigger-level" d="M${g.left} ${y}H${g.left+g.width}" stroke="${trigger.source.color}" stroke-dasharray="2 5" opacity=".7"/>`+(chips?`<path class="scope-mark" d="M${g.left+g.width+1} ${y}l5 -6h9v12h-9z" fill="${trigger.source.color}"/>`+text(g.left+g.width+10,y+3.5,'T','#14171b','middle',9):text(g.left+g.width-2,y-3,'T','#e2e4e7','end',10));}
   if(!blank)items.forEach((t,i)=>{const digital=t.key==='M'?this.traces.slice(0,2).every(trace=>digitalTrace(trace,project)):digitalTrace(t,project);let d=tracePath(this.times,t.values,time=>g.left+(time-start)/duration*g.width,dyOf(t),{linear:digital});if(this.series.length===1)d+=`H${g.left+g.width}`;out+=`<path class="scope-trace" style="color:${t.color}" data-trace="${t.name}" d="${d}" clip-path="url(#scope-clip-${index})" fill="none" stroke="${t.color}" stroke-width="1.7"/>`+(named?text(g.left+i*(chips?18:70),g.top-(compact?3:5),chips?(t.key==='M'?'ƒ':t.name):t.name+' · '+t.unit,t.color,'start',compact?9:chips?11:10):'');});
   // What was moved during the capture, at its instant.
   if(!blank)out+=this.moments(result?.marks,start,duration,g,index===0);
   // The zero of each channel, on the left: an arrow at the edge says that it is out of the screen.
   if(chips&&result)items.forEach(t=>{const zero=dyOf(t)(0),y=Math.max(g.top+5,Math.min(g.top+g.height-5,zero)),beside=this.frame.marks.filter(m=>at.keys.includes(m.key)&&Math.abs(m.y-y)<11).length,x=g.left+1+beside*14,out0=zero<g.top-1?'l6 -5l6 5v5h-12z':zero>g.top+g.height+1?'l6 5l6 -5v-5h-12z':'v-5h8l4 5l-4 5h-8z';this.frame.marks.push({key:t.key,x,y});
    out+=`<path class="scope-mark" data-zero="${t.key}" d="M${x} ${y}${out0}" fill="${t.color}"/>`+text(x+5,y+3.2,t.key==='M'?'ƒ':t.name,'#14171b','middle',8.5);});
   const inside=f=>f>=0&&f<=1,color=i=>i?'#ecbd75':'#e2e4e7';
   if(this.frame.cursors.time)this.positions.time.forEach((f,i)=>{if(!inside(f))return;const x=g.left+f*g.width;out+=`<path data-cursor="T${i+1}" d="M${x} ${g.top}V${g.top+g.height}" stroke="${color(i)}" stroke-dasharray="4 3"/>`+text(f>.95?x-4:x+4,g.top+12,'T'+(i+1),color(i),f>.95?'end':'start');});
   if(this.frame.cursors.level&&index===levelPanel)this.positions.level.forEach((f,i)=>{if(!inside(f))return;const y=g.top+f*g.height,v=range.max-f*(range.max-range.min);out+=`<path data-cursor="Y${i+1}" d="M${g.left} ${y}h${g.width}" stroke="${color(i)}" stroke-dasharray="4 3"/>`+(chips?text(g.left+g.width-6,y<g.top+14?y+11:y-4,'Y'+(i+1)+' '+format(v,leveled.unit),color(i),'end'):text(g.left+4,y-4,'Y'+(i+1)));});
  });
  if(blank)out+=text(this.frame.left+this.frame.width/2,this.H/2-12,'Esperando el disparo…','#c0c3ca','middle',12);
  if(this.zone){const g=this.zone==='volts'?this.frame.panels[0].g:this.frame.panels.at(-1).g,volts=this.zone==='volts';out+=`<rect class="scope-zone" x="${volts?1:this.frame.left-14}" y="${volts?g.top-7:g.top+g.height+1}" width="${volts?this.frame.left-5:this.frame.width+28}" height="${volts?this.H-g.top-6:14}" rx="4" fill="#6ba6ff" opacity=".16"/>`;}
  if(this.badge&&this.badge.until>Date.now()){const {text:said,x,y}=this.badge,w=said.length*6.6+16,left=Math.max(4,Math.min(this.W-w-4,x+14)),top=y<30?y+12:y-28;out+=`<g class="scope-badge"><rect x="${left}" y="${top}" width="${w}" height="20" rx="5" fill="#0f1216" stroke="#6ba6ff" opacity=".94"/>${text(left+w/2,top+13.8,said,'#e6eaf0','middle',11)}</g>`;}
  // Pointer geometry for levels is the selected panel; time spans the full chart.
  const whole=chips?{left:58,top:margins.heading,width:this.W-76,height:this.H-margins.heading-margins.footing}:{left:58,top:20,width:this.W-76,height:this.H-30};this.geom=cursorMode==='level'&&levelPanel>=0?panelGeometry(this.W,this.H,panels.length,levelPanel,margins):whole;
  let reading='';const mode=cursorMode;
  const measured=result?this.measured(active):null,marks=result&&!blank&&this.frame.cursors.time?this.atCursors(measured,start,duration):null;
  // The table under the plot has a column for each cursor; without it, they go in one line.
  if(marks&&chips)this.marks={...marks,t1:tidy(marks.t1-origin,duration),t2:tidy(marks.t2-origin,duration)};
  if(marks&&!chips)reading=`T1 ${format(marks.t1,'s')} · T2 ${format(marks.t2,'s')} · Δt ${format(marks.dt,'s')} · 1/|Δt| ${marks.inverse===null?'—':format(marks.inverse,'Hz')} · `+marks.channels.map(t=>`${t.name}: ${format(t.a,t.unit)} → ${format(t.b,t.unit)} · Δ ${format(t.delta,t.unit)}`).join(' · ');
  if(result&&['level','both'].includes(mode)){if(leveled){const r=ranges[leveled.key],v=this.positions.level.map(f=>r.max-f*(r.max-r.min)),selected=leveled;reading+=chips?`${selected.key==='M'?'ƒ':selected.name} · ΔY ${format(v[1]-v[0],selected.unit)}`:`${reading?' · ':''}${selected.name} · Y1 ${format(v[0],selected.unit)} · Y2 ${format(v[1],selected.unit)} · Δ ${format(v[1]-v[0],selected.unit)}`;}else reading='El canal de medición no está disponible.';}
  else if(!marks&&result&&!blank&&this.hover&&!(chips&&start+this.hover.x*duration>this.times.at(-1)+duration*1e-6)){const t=start+this.hover.x*duration;reading='t '+format(tidy(t-origin,duration),'s')+' · '+measured.traces.map(c=>c.name+' '+format(interpolate(measured.times,c.values,t),c.unit)).join(' · ');const x=58+this.hover.x*(this.W-76);out+=`<path d="M${x} ${whole.top}V${whole.top+whole.height}" stroke="#e2e4e7" stroke-dasharray="3 3"/>`;}
  else if(!marks&&liveMode&&result)reading=chips?'':'t '+format(result.state.time,'s')+(this.context.liveLag?' · cálculo limitado':'');
  if(this.zone)reading=this.zone==='volts'?`Rueda: V/div de ${chosen?chosen.key==='M'?'ƒ':chosen.name:'la señal'}`:'Rueda: tiempo por división';
  if(this.view&&!reading){const count=this.series.reduce((n,s)=>n+(s.time>=start&&s.time<=start+duration),0);if(this.context.detail?.busy)reading='Calculando más detalle…';else if(!count&&(start>=this.times.at(-1)||start+duration<=this.times[0]))reading='En este tramo no hay nada capturado';else if(count<40)reading=`${count} ${count===1?'muestra':'muestras'} en pantalla: para más detalle, seguí la simulación con esta escala`;}
  $('time-scale').textContent=format(duration/10,'s')+' / div';return {out,reading};
 }
 /** The actions of a capture of a chosen time: a line at each one, and over the first panel what it was. */
 moments(marks,start,duration,g,named){
  let out='';const ends=[];for(const m of marks||[]){
   const from=(m.time-start)/duration,to=(m.time+m.over-start)/duration;if(to<0||from>1)continue;const x=g.left+clamp(from)*g.width,until=g.left+clamp(to)*g.width;
   if(m.over)out+=`<rect x="${x}" y="${g.top}" width="${until-x}" height="${g.height}" fill="#8fb8ff" opacity=".09"/>`;if(from>=0)out+=`<path class="scope-moment" d="M${x} ${g.top}V${g.top+g.height}" stroke="#8fb8ff" stroke-dasharray="3 3" opacity=".85"/>`;
   // Each name goes on the first line where there is room for it, and none is written over another.
   const wide=m.label.length*6.3+8,left=x+wide>g.left+g.width?x-wide:x,row=[0,1,2].find(k=>!(ends[k]>left));if(!named||row===undefined)continue;ends[row]=left+wide;out+=text(left+4,g.top+g.height-6-13*row,m.label,'#a9c8ff');
  }return out;
 }
 /** What is kept of the capture where the screen is: going back to screens from before, all that there is. */
 captureSeen(){
  const {result,record}=this.context,v=this.view,from=result.startTime||0,slack=v?v.duration*1e-6:0;return v&&(v.start<from-slack||v.start+v.duration>from+result.duration+slack)&&record||result;
 }
 /** The cursors read what is on the screen and, out of it, the capture: looking closer does not change what they say. */
 atCursors(measured,start,duration){
  const [t1,t2]=this.positions.time.map(f=>start+f*duration),marks=cursorReadings(measured.times.map(time=>({time})),measured.traces,t1,t2),outside=[t1,t2].map(t=>!!this.view&&(t<start||t>start+duration));
  if(outside.includes(true)){
   const {series}=this.context.record||this.context.result,times=series.filter(s=>!s.synthetic).map(s=>s.time),{traces}=this.whole(series);
   marks.channels.forEach((c,i)=>{const t=measured.traces[i],values=traces.find(x=>x.key===t.key)?.values;if(!values?.length)return;['a','b'].forEach((k,n)=>{if(outside[n])c[k]=interpolate(times,values,n?t2:t1)-(t.level||0);});c.delta=c.b-c.a;});
  }
  return marks;
 }
 /** Keeps the chosen wave as it is on the screen, to compare it with the next ones. */
 keepReference(){
  const t=this.active(),{result,project}=this.context||{};if(!t||!result||!this.base||this.context.blank)return false;
  const {series}=this.captureSeen(),{traces}=this.whole(series),full=traces.find(x=>x.key===t.key),times=series.filter(s=>!s.synthetic).map(s=>s.time-this.base.time);if(!full||times.length<2)return false;
  let low=Infinity,high=-Infinity;const values=full.values.map(v=>{const own=v-(t.level||0);if(own<low)low=own;if(own>high)high=own;return own;});if(!(high>=low))return false;
  this.reference={key:t.key,name:t.key==='M'?'ƒ':t.name,unit:t.unit,times,values,low,high,linear:t.key!=='M'&&digitalTrace(t,project),project:project.id,parts:new Map(project.components.map(c=>[c.ref,[c.value,c.frequency]]))};return true;
 }
 /** The wave that lends its scale to the reference: its own channel, or another one of the same unit. */
 referenceFor(active){const own=this.reference;if(!own||own.project!==this.context.project?.id)return null;const same=active.find(t=>t.key===own.key&&t.unit===own.unit),trace=same||active.find(t=>t.unit===own.unit);return trace?{trace,own:!!same,low:own.low,high:own.high}:null;}
 /** What had another value when the reference was kept: it is what the two waves compare. */
 referenceNote(){
  const own=this.reference,project=this.context?.project;if(!own||own.project!==project?.id)return null;
  const changes=project.components.flatMap(c=>{const was=own.parts.get(c.ref);return !was?[]:was[0]!==c.value?[`${c.ref} ${format(was[0],byType[c.type]?.unit||'')}`]:was[1]!==c.frequency&&Number.isFinite(was[1])?[`${c.ref} ${format(was[1],'Hz')}`]:[];});return {name:own.name,changes};
 }
 /** The whole capture over the screen, with the stretch that is being looked at. */
 overview(){
  const svg=$('scope-overview');if(!svg)return;const f=this.frame,time=$('scope-view').value==='time',[from,to]=f&&time&&this.still()&&this.context.chips?this.extent():[0,0],on=$('scope-overview-on')?.checked!==false&&to>from&&f.duration<(to-from)*.98&&($('scope-body')?.clientHeight||0)>=130;
  if(on!==!!this.map)on?svg.removeAttribute('hidden'):svg.setAttribute('hidden','');this.map=on?{from,to}:null;if(!on){this.strip=null;return;}
  const record=this.context.record||this.context.result,H=28,key=[this.W,this.signalsKey(),from,to,...this.traces.map(t=>t.key+(t.level||0))].join('|');
  if(this.strip?.series!==record.series||this.strip.key!==key){
   const times=record.series.filter(s=>!s.synthetic).map(s=>s.time),drawn=this.whole(record.series).traces.filter(t=>t.available!==false).map(t=>({...t,level:this.traces.find(x=>x.key===t.key)?.level||0})),units={};
   for(const t of drawn){const u=units[t.unit]??={low:Infinity,high:-Infinity};for(const v of t.values){if(v-t.level<u.low)u.low=v-t.level;if(v-t.level>u.high)u.high=v-t.level;}}
   const x=v=>f.left+(v-from)/(to-from)*f.width;let out=`<rect class="scope-strip" x="${f.left}" y="1" width="${f.width}" height="${H-2}" rx="3"/>`;
   for(const t of drawn){const {low,high}=units[t.unit],span=high-low||1;out+=`<path d="${tracePath(times,t.values,x,v=>H-5-(v-t.level-low)/span*(H-10)-(high>low?0:(H-10)/2),{linear:true})}" fill="none" stroke="${t.color}" stroke-width="1"/>`;}
   this.strip={series:record.series,key,out};
  }
  const x=v=>f.left+clamp((v-from)/(to-from))*f.width,a=x(f.start),b=Math.max(a+5,x(f.start+f.duration));svg.setAttribute('viewBox',`0 0 ${this.W} ${H}`);
  svg.innerHTML=this.strip.out+`<path class="scope-strip-out" d="M${f.left} 1H${a}V${H-1}H${f.left}zM${b} 1H${f.left+f.width}V${H-1}H${b}z"/><rect class="scope-strip-window" x="${a}" y="1" width="${b-a}" height="${H-2}" rx="2"/>`;
 }
 bindOverview(svg,redraw){
  if(!svg)return;let held=null;const time=e=>{const r=svg.getBoundingClientRect(),f=this.frame;return this.map.from+(e.clientX-r.left-f.left)/f.width*(this.map.to-this.map.from);};
  const move=start=>{const f=this.frame;this.look(start,f.duration);redraw();};
  svg.onpointerdown=e=>{if(e.button!==0||!this.map)return;const at=time(e),f=this.frame,inside=at>=f.start&&at<=f.start+f.duration;held=inside?at-f.start:f.duration/2;svg.setPointerCapture(e.pointerId);svg.focus({preventScroll:true});e.preventDefault();if(!inside)move(at-held);};
  svg.onpointermove=e=>{if(held!==null&&this.map)move(time(e)-held);};svg.onpointerup=svg.onpointercancel=()=>{if(held!==null)this.persist?.();held=null;};
  svg.onkeydown=e=>{const step={ArrowLeft:-.1,ArrowRight:.1,PageUp:-1,PageDown:1}[e.key];if(!step||!this.map)return;e.preventDefault();e.stopPropagation();move(this.frame.start+step*this.frame.duration);};
  svg.onwheel=e=>{e.preventDefault();if(!this.map)return;const f=this.frame,next=nextStep(timeSteps,f.duration/10,Math.sign(e.deltaY||e.deltaX));if(!next||e.deltaY>0&&f.duration>=(this.map.to-this.map.from)*(1-1e-9))return;if(this.timebase(next,.5)){$('time-div').value=this.option(next);redraw();this.persist?.();}};
 }
 /** What each knob of the panel says: its value, how far it is turned from -1 to 1, and whether it does something now. */
 dials(){
  const f=this.frame,time=$('scope-view').value==='time',t=this.active(),r=f?.ranges[t?.key],off={text:'—',turn:0,on:false};if(!f||!time||!r||!this.context?.result)return {volts:off,height:off,time:off,delay:off,level:off,name:t?.key==='M'?'ƒ':t?.name||''};
  const own=this.positions.vertical?.[t.key],turned=(steps,v)=>(steps.findIndex(s=>s>=v*(1-1e-9))/(steps.length-1))*2-1,middle=(r.min+r.max)/2,up=-middle/r.voltsPerDiv,div=v=>`${v<-.05?'−':v>.05?'+':''}${Math.abs(v).toFixed(1).replace('.0','')} div`,source=(this.traces||[]).find(x=>x.name===$('trigger-source')?.value&&x.available!==false),armed=edges.includes($('trigger-mode').value)&&source,s=armed&&f.ranges[source.key];
  const [from,to]=this.extent(),still=this.still(),room=to-from-f.duration,pans=still&&(this.view||room>f.duration*.02&&!armed);
  return {name:t.key==='M'?'ƒ':t.name,color:t.color,volts:{text:format(r.voltsPerDiv,t.unit),auto:this.automatic(t),turn:-turned(scaleSteps,r.voltsPerDiv),on:true},height:{text:div(up),turn:clamp((up+5)/10)*2-1,on:true},
   time:{text:format(f.duration/10,'s'),auto:$('time-div').value==='auto',turn:-turned(timeSteps,f.duration/10),on:true},
   delay:pans?{text:format(tidy(f.start-f.origin,f.duration),'s'),turn:room>0?clamp((f.start-from)/room)*2-1:0,on:true}:armed?{text:Math.round(this.place()*100)+' %',turn:this.place()*2-1,on:true}:off,
   level:armed?{text:format(this.level(),source.unit),color:source.color,turn:clamp((this.level()-s.min)/(s.max-s.min))*2-1,on:true}:off};
 }
 /** Turns a knob of the panel some steps, clockwise with a positive number: more detail in the scales, up or to the right in the places. */
 turn(knob,steps,{live=false,changed=()=>{}}={}){
  const d=this.dials(),f=this.frame,t=this.active();if(!d[knob]?.on||!steps)return;const r=f.ranges[t.key],count=Math.abs(steps),sign=Math.sign(steps);
  if(knob==='volts'){let v=r.voltsPerDiv;for(let i=0;i<count;i++)v=nextStep(scaleSteps,v,-sign)||v;if(v!==r.voltsPerDiv)this.scaleVertical(t,v);}
  if(knob==='height'){if(this.automatic(t))this.setVertical(t,{shift:Math.round(((this.positions.vertical?.[t.key]?.shift||0)-steps*.1)*10)/10});else this.setVertical(t,{scale:r.voltsPerDiv,center:Math.round(((r.min+r.max)/2-steps*r.voltsPerDiv/10)/(r.voltsPerDiv/10))*(r.voltsPerDiv/10)});}
  if(knob==='time'){
   let v=f.duration/10;for(let i=0;i<count;i++)v=nextStep(timeSteps,v,-sign)||v;if(v===f.duration/10)return;const x=f.moment?(f.moment.x-f.left)/f.width:.5,[from,to]=this.extent();
   if(!live&&sign<0&&this.still()&&this.view&&f.duration>=(to-from)*(1-1e-9))return;
   const reached=!live&&this.timebase(v,x>0&&x<1?x:.5);$('time-div').value=this.option(v);if(!reached){changed();return;}
  }
  if(knob==='delay'){if(this.view||!edges.includes($('trigger-mode').value))this.look(f.start+steps*f.duration/50,f.duration);else setField('trigger-position',Math.round(clamp(this.place()+steps/50)*100));}
  if(knob==='level'){const s=f.ranges[f.trigger?.key]||r,fine=s.voltsPerDiv/10;setField('trigger-level',Number((Math.round((this.level()+steps*fine)/fine)*fine).toPrecision(6)));}
  this.redraw?.();this.persist?.();
 }
 /** Pressing a knob leaves it where it starts: automatic, in the middle, or at half of the wave. */
 press(knob,{live=false,changed=()=>{}}={}){
  const t=this.active();if(!this.dials()[knob]?.on)return;
  if(knob==='volts')this.setVertical(t,{scale:'auto'});if(knob==='height')this.setVertical(t,this.automatic(t)?{shift:0}:{scale:this.frame.ranges[t.key].voltsPerDiv,center:0});
  if(knob==='time'){$('time-div').value='auto';if(live||!this.timebase('auto')){changed();return;}}
  if(knob==='delay'){if(this.view)this.look(this.base?.armed?this.base.time-this.place()*this.frame.duration:this.extent()[0],this.frame.duration);else setField('trigger-position',10);}
  if(knob==='level')this.centerLevel();this.redraw?.();this.persist?.();
 }
 xy(){const a=this.traces[0],b=this.traces.find(t=>t.name==='B');if(!b||a.available===false||b.available===false)throw Error('XY necesita dos señales disponibles.');const range=trace=>{const scale=$(trace.unit==='A'?'amps-div':'volts-a').value;return channelRange(trace.values.length?trace.values:[-5,5],scale==='auto'?null:Number(scale),trace.unit==='V'?Number(settingValue($('offset-a')))||0:0);},rx=range(a),ry=range(b);
  // Equal scale per pixel for matching units keeps a quadrature sine circular.
  const size=Math.max(40,Math.min(this.W-95,this.H-35));this.geom={left:(this.W-size)/2,top:20,width:size,height:size};const g=this.geom;
  if(a.unit===b.unit){const span=Math.max(rx.max-rx.min,ry.max-ry.min),step=span/DIVISIONS;for(const r of [rx,ry])if(r.max-r.min<span){const min=Math.round(((r.min+r.max-span)/2)/step)*step;r.min=Math.min(r.min,Math.max(r.max-span,min));r.max=r.min+span;}}
  let out=this.axes(rx,ry,{xunit:a.unit,yunit:b.unit,ticks:!!this.context.chips,cols:this.context.chips?DIVISIONS:10})+text(g.left,g.top-7,'X: A · '+a.unit,a.color)+text(g.left+g.width,g.top-7,'Y: B · '+b.unit,b.color,'end');
  const dx=v=>g.left+(v-rx.min)/(rx.max-rx.min)*g.width,dy=v=>g.top+g.height-(v-ry.min)/(ry.max-ry.min)*g.height;
  const indices=this.realIndices();
  out+=`<defs><clipPath id="scope-xy-clip"><rect x="${g.left}" y="${g.top}" width="${g.width}" height="${g.height}"/></clipPath></defs><path class="scope-trace" data-trace="XY" d="${indices.map((i,k)=>{const v=a.values[i];return `${k?'L':'M'}${dx(v)} ${dy(b.values[i])}`;}).join(' ')}" clip-path="url(#scope-xy-clip)" fill="none" stroke="#4bd3b6" stroke-width="1.7"/>`;
  let reading='';if(this.hover&&indices.length){let best=indices[0],distance=Infinity;for(const i of indices){const d=((a.values[i]-rx.min)/(rx.max-rx.min)-this.hover.x)**2+((ry.max-b.values[i])/(ry.max-ry.min)-this.hover.y)**2;if(d<distance){best=i;distance=d;}}out+=`<circle cx="${dx(a.values[best])}" cy="${dy(b.values[best])}" r="4" fill="#ecbd75" clip-path="url(#scope-xy-clip)"/>`;reading=`t ${format(this.times[best],'s')} · A ${format(a.values[best],a.unit)} · B ${format(b.values[best],b.unit)}`;}
  $('time-scale').textContent='XY';return {out,reading};
 }
 fft(){const trace=selectedTrace(this.traces,$('measure-channel').value),window=$('fft-window').value,removeDC=$('fft-dc').checked;
  if(!this.context.result)return {out:'',reading:''};if(!trace)throw Error('Señal no disponible para FFT.');if(trace.missing)throw Error('La expresión no tiene un valor definido en toda la captura: no hay un espectro.');const decibel=trace.unit==='V'?'dBV':trace.unit==='A'?'dBA':'dB';
  const key=[trace.name,...this.traces.map(t=>t.id+':'+t.quantity),$('scope-math').value,$('scope-expression')?.value,window,removeDC].join('|');
  if(this.cache?.series!==this.series||this.cache.key!==key)this.cache={series:this.series,key,data:spectrum(this.realIndices().map(i=>this.times[i]),this.realIndices().map(i=>trace.values[i]),{window,removeDC})};const data=this.cache.data;
  const known=Math.max(0,...this.context.project.components.map(c=>c.frequency||0));let max=settingValue($('fft-max')).trim().toLowerCase()==='auto'?Math.min(data.nyquist,niceDivision(Math.max(known*3,data.peak.frequency*3,data.recordResolution*6)/10)*10):parseValue(settingValue($('fft-max')));if(!(max>0)||!Number.isFinite(max))throw Error('Frecuencia máxima inválida.');max=Math.min(max,data.nyquist);
  const bins=data.bins.filter(b=>b.frequency<=max),each=Math.ceil(bins.length/2000),shown=each<2?bins:Array.from({length:Math.ceil(bins.length/each)},(_,i)=>bins.slice(i*each,(i+1)*each).reduce((best,b)=>b.amplitude>best.amplitude?b:best)),db=$('fft-scale').value==='db',peakDb=Math.max(...shown.map(b=>b.db)),dbTop=Number.isFinite(peakDb)?Math.ceil(peakDb/20)*20:0,r=db?{min:Math.min(-100,dbTop-100),max:dbTop}:channelRange([0,...shown.map(b=>b.amplitude)]);if(!db){const amplitude=Math.max(...shown.map(b=>b.amplitude));r.min=0;r.max=amplitude>0?DIVISIONS*niceDivision(amplitude/DIVISIONS||amplitude):1;}
  const g=this.geom,unit=db?decibel:trace.unit;let out=this.axes({min:0,max},r,{xunit:'Hz',yunit:unit,rows:db?(r.max-r.min)/20:DIVISIONS})+text(g.left,g.top-7,'FFT · '+trace.name,trace.color);
  const dx=f=>g.left+f/max*g.width,dy=v=>g.top+g.height-(v-r.min)/(r.max-r.min)*g.height;
  out+=`<path class="scope-trace" data-trace="FFT" d="${shown.map((b,i)=>`${i?'L':'M'}${dx(b.frequency)} ${dy(Math.max(r.min,db?b.db:b.amplitude))}`).join(' ')}" fill="none" stroke="${trace.color}" stroke-width="1.6"/>`;
  if(data.peak.frequency>0&&data.peak.frequency<=max){out+=`<path class="fft-peak" d="M${dx(data.peak.frequency)} ${g.top}V${g.top+g.height}" stroke="#acb0b9" stroke-dasharray="3 4"/>`+text(dx(data.peak.frequency)+5,g.top+12,format(data.peak.frequency,'Hz'),trace.color);}
  let reading=`Pico ${format(data.peak.frequency,'Hz')} · ${format(data.peak.amplitude,trace.unit)} · Δf ${format(data.recordResolution,'Hz')} · Nyquist ${format(data.nyquist,'Hz')}`;this.aside=data.resampled?'Remuestreado a intervalos iguales':'';
  if(this.hover){const target=this.hover.x*max,b=bins.reduce((p,c)=>Math.abs(c.frequency-target)<Math.abs(p.frequency-target)?c:p,bins[0]);out+=`<path d="M${dx(b.frequency)} ${g.top}v${g.height}" stroke="#e2e4e7" stroke-dasharray="3 3"/>`;reading=`Pico ${format(data.peak.frequency,'Hz')} · Cursor ${format(b.frequency,'Hz')} · ${format(b.amplitude,trace.unit)} · ${b.db===-Infinity?'−∞ '+decibel:format(b.db,decibel)} · Δf ${format(data.recordResolution,'Hz')}`;}
  $('time-scale').textContent='FFT';return {out,reading};
 }
}
