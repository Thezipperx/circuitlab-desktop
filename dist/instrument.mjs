import {tracePath} from './trace-path.mjs';
import {settingValue} from './setting-inputs.mjs';
import {format,parseValue} from './catalog.mjs';
import {scopeTraces,scopeChannels,traceRanges,selectedTrace,digitalTrace} from './scope.mjs';
import {channelRange,niceDivision,DIVISIONS} from './sampling.mjs';
import {cursorReadings,interpolate,statistics,spectrum,pulseMetrics,harmonicDistortion} from './measurements.mjs';
const $=id=>document.getElementById(id), clamp=v=>Math.max(0,Math.min(1,v)),tidy=(v,span)=>Math.abs(v)<span*1e-9?0:v;
const text=(x,y,s,color='#c0c3ca',anchor='start',size=10)=>`<text x="${x}" y="${y}" fill="${color}" font-size="${size}" text-anchor="${anchor}">${s}</text>`;
/** The digits that tell a mark of an axis from the next one. */
const digitsFor=(value,step)=>value&&step>0?Math.max(4,Math.min(9,Math.ceil(Math.log10(Math.abs(value)/step)+1e-9)+2)):4;
const tickTime=(range,i,unit)=>{const step=(range.max-range.min)/10,v=tidy(range.min+i*step,step*10);return format(v,unit,digitsFor(v,step));};
/** The place of each panel. With the names of the signals outside of the plot, a single one needs no heading. */
export function panelGeometry(W,H,count,index,{heading=20,footing=10}={}){const slot=H/count,top=Math.min(heading,slot*.48),bottom=Math.min(footing,slot*(footing>10?.2:.12));return {left:58,top:index*slot+top,width:W-76,height:slot-top-bottom};}
const decades=(from,to,steps=[1,2,5])=>Array.from({length:to-from+1},(_,i)=>steps.map(n=>Number(`${n}e${from+i}`))).flat();
/** The positions of the knobs, as on the bench: 1, 2 and 5 of each decade. */
export const timeSteps=decades(-9,0).filter(v=>v<=1),scaleSteps=decades(-6,3).filter(v=>v<=1000);
/** The next position of a knob, towards more detail with a negative direction. */
export function nextStep(steps,current,direction){return direction<0?steps.findLast(v=>v<current*(1-1e-9)):steps.find(v=>v>current*(1+1e-9));}
/** A window of time over a record: whole inside of it, or from its start if it is longer. */
export function windowWithin(start,duration,from,to){return duration>=to-from?from:Math.max(from,Math.min(to-duration,start));}
const GRAB=8;
export class InstrumentView {
 constructor(){this.scales={};this.positions={time:[.25,.75],level:[.35,.65],vertical:{}};this.hover=null;this.drag=null;this.cache=null;this.view=null;this.frame=null;this.shown={};this.turned=0;}
 /** Whether somebody moved what is seen away from the automatic one. */
 get moved(){return !!this.view||Object.values(this.positions.vertical||{}).some(v=>typeof v.scale==='number'||v.shift);}
 bind(redraw,wheel,persist=()=>{},acquire=()=>{}){this.redraw=redraw;this.persist=persist;const svg=$('scope');svg.setAttribute('tabindex','0');
  for(const id of ['scope-view','cursor-mode','cursor-active','measure-channel','fft-window','fft-scale','fft-max','fft-dc','scope-statistics','scope-link'])$(id).addEventListener('change',()=>{this.hover=null;if(id==='cursor-mode')this.recoverCursors();if(id==='scope-view'){$('scope-tab').onclick();acquire();}redraw();persist();});
  svg.onpointerdown=e=>{if(e.button!==0||$('scope-view').value!=='time')return;const grip=this.gripAt(this.pixel(e));if(!grip)return;
   if(grip.cursor)$('cursor-active').value=String(grip.active);if(grip.trace&&grip.kind==='channel')$('measure-channel').value=grip.trace.key;
   const f=this.frame,at=this.pixel(e);this.drag={...grip,from:at,start:f.start,range:grip.trace&&f.ranges[grip.trace.key],shift:grip.trace&&this.automatic(grip.trace)?this.positions.vertical?.[grip.trace.key]?.shift||0:null,axis:grip.kind==='channel'?null:grip.kind};svg.setPointerCapture(e.pointerId);svg.focus({preventScroll:true});svg.style.outline='none';e.preventDefault();redraw();};
  svg.onpointermove=e=>{const p=this.point(e);if(this.drag)this.dragTo(this.pixel(e));else{this.hover=p;if($('scope-view').value==='time')svg.style.cursor=this.gripAt(this.pixel(e))?.shape||'default';else svg.style.cursor='';}redraw();};
  svg.onpointerup=svg.onpointercancel=()=>{if(this.drag)persist();this.drag=null;};svg.onpointerleave=()=>{if(!this.drag){this.hover=null;redraw();}};
  svg.onkeydown=e=>{svg.style.outline='';const mode=$('cursor-mode').value,across=['ArrowLeft','ArrowRight'].includes(e.key),key=mode==='both'?across?'time':'level':mode;if($('scope-view').value!=='time'||mode==='off'||key==='level'&&!this.active()||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();const a=Number($('cursor-active').value);this.positions[key][a]=clamp(this.positions[key][a]+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)*(e.shiftKey?.001:.01));redraw();persist();};
  svg.onwheel=e=>{e.preventDefault();if($('scope-view').value==='time')wheel(e);};
  // The drawing has the size of its place: when a table opens under it, it is drawn again instead of squeezed.
  if(globalThis.ResizeObserver)new ResizeObserver(()=>{if(svg.clientWidth&&(Math.max(240,svg.clientWidth)!==this.W||Math.max(70,svg.clientHeight)!==this.H))redraw();}).observe(svg);
 }
 pixel(e){const r=$('scope').getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
 point(e){const r=$('scope').getBoundingClientRect(),g=this.geom;return {x:clamp((e.clientX-r.left-g.left)/g.width),y:clamp((e.clientY-r.top-g.top)/g.height)};}
 /** The channel that the vertical controls move: the chosen one, or the first that there is. */
 active(){return selectedTrace(this.traces||[],$('measure-channel').value)||(this.traces||[]).find(t=>t.available!==false)||null;}
 panelOf(key){return this.frame?.panels.find(p=>p.keys.includes(key))||null;}
 heightOf(key,value){const p=this.panelOf(key),r=this.frame.ranges[key];return p.g.top+p.g.height-(value-r.min)/(r.max-r.min)*p.g.height;}
 /** What is under the pointer: a cursor, the level of the trigger, a wave or its zero, or the screen itself. */
 gripAt({x,y}){
  const f=this.frame;if(!f)return null;const {left,width}=f,near=(a,b)=>Math.abs(a-b)<=GRAB;
  const panel=f.panels.find(p=>y>=p.g.top-GRAB&&y<=p.g.top+p.g.height+GRAB);if(!panel||x<left-GRAB||x>left+width+16)return null;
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
  if(!panel&&d.kind!=='pan')return;
  if(d.kind==='trigger'){const r=f.ranges[d.trace.key],v=r.max-clamp((at.y-panel.g.top)/panel.g.height)*(r.max-r.min),el=$('trigger-level');el.value=String(Number(v.toPrecision(3)));if(el.dataset?.confirmedValue!==undefined)el.dataset.confirmedValue=el.value;return;}
  const dx=at.x-d.from.x,dy=at.y-d.from.y;if(!d.axis){if(Math.max(Math.abs(dx),Math.abs(dy))<4)return;d.axis=Math.abs(dx)>Math.abs(dy)&&this.still()?'pan':'channel';}
  if(d.axis==='pan'){if(Math.abs(dx)>2||this.view)this.look(d.start-dx/f.width*f.duration,f.duration);return;}
  // In automatic only its place is chosen: the scale goes on following the wave, which is not lost when it changes.
  if(d.shift!==null){this.setVertical(d.trace,{shift:Math.round((d.shift+dy/panel.g.height*DIVISIONS)*10)/10});return;}
  const r=d.range,fine=r.voltsPerDiv/10,center=Math.round(((r.min+r.max)/2+dy/panel.g.height*(r.max-r.min))/fine)*fine;this.setVertical(d.trace,{scale:r.voltsPerDiv,center});
 }
 /** Looks at another stretch of a capture that is already there. The cursors stay on their instants. */
 look(start,duration,parts=1000){
  const f=this.frame;if(!f||!this.still())return false;const [from,to]=this.extent(),fine=duration/parts,at=Math.round(windowWithin(start,duration,from,to)/fine)*fine;
  this.positions.time=this.positions.time.map(p=>(f.start+p*f.duration-at)/duration);this.view={result:this.context.result,start:at,duration,origin:f.origin};f.start=at;f.duration=duration;return true;
 }
 extent(){const {result}=this.context,record=this.context.record||result;return [Math.max(record.startTime||0,record.series[0].time),Math.max(record.series.at(-1).time,(result.startTime||0)+result.duration)];}
 /** Turns the knob of the time to a scale, around a point of the screen. False when the capture does not reach. */
 timebase(value,x=.5,time=null){
  if($('scope-view').value!=='time'||!this.still()||!this.frame)return false;
  if(value==='auto'){const f=this.frame,{result}=this.context;if(this.view){const at=result.startTime||0;this.positions.time=this.positions.time.map(p=>(f.start+p*f.duration-at)/result.duration);}this.view=null;return true;}
  const duration=Number(value)*10,[from,to]=this.extent();if(!(duration>0)||duration>(to-from)*(1+1e-9)&&!this.context.record?.state?.key)return false;
  const f=this.frame;return this.look((time??f.start+x*f.duration)-x*duration,duration,200);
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
  const list=$('scope-link').checked?this.traces.filter(t=>t.available!==false&&t.unit===trace.unit):[trace],levels=this.levelsOf(this.context.result),now=t=>this.positions.vertical?.[t.key]?.coupling||'dc';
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
  const f=this.frame;if(!f)return;const at=this.pixel(e),x=clamp((at.x-f.left)/f.width),beside=at.x<f.left,vertical=e.shiftKey||e.ctrlKey||beside;
  // With Shift the browser gives the turn of the wheel as if it were horizontal.
  if(!vertical&&Math.abs(e.deltaX||0)>Math.abs(e.deltaY||0)){if(this.still()){this.look(f.start+e.deltaX/f.width*f.duration,f.duration);this.redraw?.();}return;}
  const raw=(e.deltaY||e.deltaX||0)*(e.deltaMode===1?33:e.deltaMode===2?100:1);if(!raw)return;
  // A touchpad sends many small turns: each step of a knob takes about half a notch of a wheel.
  const now=e.timeStamp||0;if(Math.sign(raw)!==Math.sign(this.turned)||now-this.turnedAt>250)this.turned=0;this.turnedAt=now;this.turned+=raw;if(Math.abs(this.turned)<50)return;const direction=Math.sign(this.turned);this.turned=0;
  // Up and down, what stays in its place is the wave at the instant of the pointer: turning the knob does not lose it.
  if(vertical){
   const panel=f.panels.find(p=>at.y>=p.g.top&&at.y<=p.g.top+p.g.height)||f.panels[0],chosen=this.active(),trace=panel.keys.includes(chosen?.key)?chosen:this.traces.find(t=>t.key===panel.keys[0]);if(!trace)return;
   const next=nextStep(scaleSteps,f.ranges[trace.key].voltsPerDiv,direction);if(next){const time=f.start+x*f.duration,there=!beside&&time>=this.times[0]&&time<=this.times.at(-1),y=there?(this.heightOf(trace.key,interpolate(this.times,trace.values,time))-panel.g.top)/panel.g.height:.5;this.scaleVertical(trace,next,y>=0&&y<=1?y:clamp((at.y-panel.g.top)/panel.g.height));this.redraw?.();this.persist?.();}return;
  }
  const next=nextStep(timeSteps,f.duration/10,direction);if(!next)return;
  if(!live&&direction>0&&this.still()){const [from,to]=this.extent();if(this.view&&f.duration>=(to-from)*(1-1e-9))return;}
  if(live||!this.timebase(next,x,this.held(at,x))){$('time-div').value=this.option(next);changed();return;}
  $('time-div').value=this.option(next);this.redraw?.();this.persist?.();
 }
 /** The instant that a turn of the wheel leaves in its place. A narrow peak takes less than a point of the screen: the one beside
 * the pointer is taken, and it stays while the wheel turns without moving the pointer. */
 held(at,x){
  const f=this.frame,kept=this.anchor;if(kept&&kept.result===this.context.result&&Math.abs(kept.x-at.x)<=1&&Math.abs(kept.time-f.start-x*f.duration)<f.duration/50)return kept.time;
  let time=f.start+x*f.duration;const trace=this.active(),r=trace&&f.ranges[trace.key],reach=4/f.width*f.duration;
  if(r&&time>=this.times[0]&&time<=this.times.at(-1)){const here=interpolate(this.times,trace.values,time);let most=(r.max-r.min)*.1,best=null;this.times.forEach((t,i)=>{if(Math.abs(t-time)>reach)return;const d=Math.abs(trace.values[i]-here);if(d>most){most=d;best=t;}});if(best!==null)time=best;}
  this.anchor={x:at.x,time,result:this.context.result};return time;
 }
 option(value){return [...$('time-div').options].find(o=>Math.abs(Number(o.value)-value)<=value*1e-9)?.value||'auto';}
 /** Cursors that were left out of the screen come back to it. */
 recoverCursors(){for(const [key,back]of [['time',[.25,.75]],['level',[.35,.65]]])if(this.positions[key].some(p=>!(p>=0&&p<=1)))this.positions[key]=back;}
 draw(context){this.context=context;this.marks=null;const {result,project,liveMode}=context;if(this.view&&(liveMode||this.view.result!==result||$('scope-view').value!=='time'))this.view=null;const svg=$('scope'),W=Math.max(240,svg.clientWidth||720),H=Math.max(70,svg.clientHeight||160);
  svg.setAttribute('viewBox',`0 0 ${W} ${H}`);this.W=W;this.H=H;this.geom={left:58,top:20,width:W-76,height:H-(context.chips?36:30)};this.series=this.view?this.stretch(context.detail?.seriesFor(result,this.view.start,this.view.duration)||(context.record||result).series):result?.series||[];this.times=this.series.map(s=>s.time);
  const channels=scopeChannels($),data=scopeTraces(this.series,channels,$('scope-math').value,{project,result,expression:$('scope-expression')?.value});this.traces=data.traces;if($('scope-view').value==='time')this.couple(result);
  const mode=$('scope-view').value;$('scope-view').closest('.instrument-tabs').querySelector('.scope-menu').classList.toggle('fft-active',mode==='fft');$('cursor-mode').disabled=$('cursor-active').disabled=mode!=='time';
  svg.setAttribute('aria-label',mode==='xy'?'Gráfico XY de Lissajous':mode==='fft'?'Espectro de amplitud FFT':'Osciloscopio temporal con cursores');
  this.aside='';let out='',reading='';try{({out,reading}=mode==='xy'?this.xy():mode==='fft'?this.fft():this.time());}catch(err){out=text(W/2,H/2,err.message,'#e7ba66','middle');reading='';}
  if(!result)out+=text(W/2,H/2-10,'Ejecutá la simulación','#989ca5','middle');
  if(!data.compatible&&$('scope-math').value!=='none'){const missing=['A','B'].filter(name=>!data.traces.some(t=>t.name===name&&t.available!==false));reading=data.incompatibility==='expression'?'Expresión: '+data.expressionError[0].toLowerCase()+data.expressionError.slice(1):data.incompatibility==='unavailable'?`Operación no disponible: ${missing.length===1?'la señal '+missing[0]+' no está disponible':'las señales '+missing.join(' y ')+' no están disponibles'}.`:'Operación no disponible: A y B tienen unidades distintas.';}
  svg.innerHTML=out;const holes=data.traces.find(t=>t.missing)?.missing,note=(holes?`ƒ sin valor en ${holes} de ${this.realIndices().length} muestras`:'')||result?.resolutionWarning&&(liveMode&&this.context.chips?'Pocos puntos por ciclo: elegí un s/div menor.':result.resolutionWarning)||(result?.historyPartial?'Historial parcial: se conservan muestras consecutivas recientes sin alterar su frecuencia.':'')||(result?.protocol?.captureLimited?'Captura parcial: reducí s/div para ver todos los pulsos.':'');const line=[reading,note].filter(Boolean).join(' · '),place=$('cursor-reading');place.textContent=line;place.title=[line,this.aside].filter(Boolean).join(' · '); // whole, when it does not fit
  this.trouble=data.incompatibility==='expression'&&result?data.expressionError:holes?`No tiene un valor definido en ${holes} de las ${this.realIndices().length} muestras: ahí la curva se corta.`:'';const axis=svg.nextElementSibling;axis.style.marginLeft=this.geom.left+'px';axis.style.marginRight=(W-this.geom.left-this.geom.width)+'px';
  this.measures();
  if(context.detail){if(this.view){const {start,duration}=this.view,[from,to]=this.extent();context.detail.want({project,result,start,duration,from,to:Math.min(to,(context.record||result).series.at(-1).time),count:this.times.reduce((n,t)=>n+(t>=start&&t<=start+duration),0)});}else context.detail.stop();}
 }
 /** The samples of the stretch that is being looked at, with the one before and the one after. */
 stretch(series){
  const {start,duration}=this.view,find=time=>{let a=0,b=series.length;while(a<b){const m=(a+b)>>>1;if(series[m].time<time)a=m+1;else b=m;}return a;};
  return series.slice(Math.max(0,find(start)-1),Math.min(series.length,find(start+duration)+1));
 }
 /** What a channel in AC does not let through: its level, which does not change on looking closer. */
 couple(result){
  let levels=null;for(const t of this.traces){if(this.positions.vertical?.[t.key]?.coupling!=='ac'||t.available===false)continue;levels??=this.levelsOf(result);t.coupling='ac';
   const level=t.level=levels[t.key]??0;t.values=t.values.map(v=>v-level);}
 }
 /** The level of each signal, from all that is kept of it and not only from what is seen: a piece of a slow wave is not a level.
  * In live, a faster scale keeps less time than before; the level goes on from the one there was, as in a capacitor in series. */
 levelsOf(result){
  const record=this.context.record||result,series=record?.series||[],key=this.signalsKey(),kept=this.kept;if(kept?.series===series&&kept.key===key)return kept.levels;
  const to=series.at(-1)?.time??0,span=to-(series[0]?.time??0),follows=(this.context.liveMode||record!==result)&&kept?.key===key&&to>=kept.to;if(follows&&to-kept.to<span/20)return kept.levels;
  const {means}=this.whole(series),slow=follows&&span<kept.span*.9,part=slow?Math.min(1,(to-kept.to)/kept.span):1,levels=slow?Object.fromEntries(Object.entries(means).map(([k,v])=>[k,kept.levels[k]===undefined?v:kept.levels[k]+(v-kept.levels[k])*part])):means;
  this.kept={series,key,to,span:slow?kept.span:span,levels};return levels;
 }
 signalsKey(){return [...scopeChannels($).map(c=>c.name+c.id+c.quantity),$('scope-math').value,$('scope-expression')?.value].join('|');}
 /** The signals of a whole capture: their means, and what the automatic scales take into account. */
 whole(series){
  const key=this.signalsKey();
  if(this.full?.series!==series||this.full.key!==key){
   const all=scopeTraces(series,scopeChannels($),$('scope-math').value,{project:this.context.project,result:this.context.result,expression:$('scope-expression')?.value}).traces,real=series.flatMap((s,i)=>s.synthetic?[]:[i]),means={};
   for(const t of all){if(t.available===false)continue;t.values=real.map(i=>t.values[i]);const kept=t.missing?real.filter((_,k)=>!Number.isNaN(t.values[k])):null;
    // Two instants of the same time weigh nothing: the mean is the area over the time.
    const times=(kept||real).map(i=>series[i].time),values=kept?t.values.filter(v=>!Number.isNaN(v)):t.values;let area=0;for(let i=1;i<values.length;i++)area+=(times[i]-times[i-1])*(values[i]+values[i-1])/2;const long=times.at(-1)-times[0];means[t.key]=long>0?area/long:values[0]??0;}
   this.full={series,key,traces:all,means};
  }
  return this.full;
 }
 // The figures of each signal under the plot: what the cursors mark and the automatic measures.
 measures(){
  const host=$('scope-measures'),automatic=$('scope-statistics').checked,marks=this.context.chips?this.marks:null;host.hidden=!this.context.result||!automatic&&!marks;if(host.hidden)return;
  const real=this.realIndices(),rows=this.traces.filter(t=>t.available!==false).map(t=>{
   const indices=t.missing?real.filter(i=>!Number.isNaN(t.values[i])):real,times=indices.map(i=>this.times[i]),values=indices.map(i=>t.values[i]),s=statistics(times,values);if(!s)return null;
   // Next to the swing of the signal, the last digits of the calculation are a zero.
   const say=v=>format(Math.abs(v)<s.peakToPeak*1e-6?0:v,t.unit),mark=marks?.channels.find(c=>c.name===t.name),cells=mark?[['En T1',say(mark.a)],['En T2',say(mark.b)],['Diferencia',say(mark.delta)]]:[];
   if(automatic){
    cells.push(['RMS',format(s.rms,t.unit)],['pp',format(s.peakToPeak,t.unit)],['Media',this.context.chips?say(s.mean):format(s.mean,t.unit)]);
    if(s.frequency){const p=pulseMetrics(times,values);let thd=null;try{thd=harmonicDistortion(times,values);}catch{}cells.push(['f',format(s.frequency,'Hz')]);if(p){cells.push(['Ciclo',(p.duty*100).toFixed(1)+' %']);for(const [name,edge]of [['tr','rise'],['tf','fall']])if(p[edge]!==null)cells.push([name,(p.sampled[edge]?'':'< ')+format(p[edge],'s')]);}if(thd!==null)cells.push(['THD',(thd*100).toFixed(2)+' %']);}
   }
   return {trace:t,cells};
  }).filter(Boolean);
  if(!this.context.chips){host.innerHTML=rows.map(({trace:t,cells})=>`<span style="color:${t.color}"><b>${t.name}</b> · ${cells.map(c=>c.join(' ')).join(' · ')}</span>`).join('');return;}
  const order=['En T1','En T2','Diferencia','RMS','pp','Media','f','Ciclo','tr','tf','THD'],heads={pp:'Pico a pico',f:'Frecuencia',Ciclo:'Ciclo útil',tr:'Subida',tf:'Bajada',...(marks?{'En T1':'T1 · '+format(marks.t1,'s'),'En T2':'T2 · '+format(marks.t2,'s'),Diferencia:'Δ '+format(marks.dt,'s')+(marks.inverse===null?'':' · '+format(marks.inverse,'Hz'))}:{})},columns=order.filter(k=>rows.some(r=>r.cells.some(c=>c[0]===k)));
  host.innerHTML=`<table><thead><tr><th></th>${columns.map(k=>`<th>${heads[k]||k}</th>`).join('')}</tr></thead><tbody>${rows.map(({trace:t,cells})=>`<tr><th style="color:${t.color}">${t.key==='M'?'ƒ':t.name}</th>${columns.map(k=>`<td>${cells.find(c=>c[0]===k)?.[1]??'—'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
 }
 realIndices(){return this.series.flatMap((s,i)=>s.synthetic?[]:[i]);}
 /** The signals without the row that only says where the drawing starts: nothing was measured there. */
 measured(traces){const real=this.realIndices(),pick=list=>real.length===this.times.length?list:real.map(i=>list[i]);return {times:pick(this.times),traces:traces.map(t=>({...t,values:pick(t.values)}))};}
 axes(xrange,yrange,{xunit='s',yunit='V',ticks=false,rows=DIVISIONS,ycolor='#c0c3ca',screen=false}={}){const g=this.geom,right=g.left+g.width,bottom=g.top+g.height;let out='';
  for(let i=0;i<=10;i++){out+=`<path class="scope-grid" d="M${g.left+i*g.width/10} ${g.top}V${bottom}"/>`;if(xunit==='Hz'&&(this.context?.chips||i>0&&i<10&&i!==5)&&(g.width>=650||i%2===0))out+=text(g.left+i*g.width/10,bottom+10,format(xrange.min+i*(xrange.max-xrange.min)/10,xunit),'#9fa3ac',i===10?'end':'middle',9);else if(ticks&&i%(g.width<260?5:2)===0)out+=text(g.left+i*g.width/10,Math.min(bottom+12,this.H-2),tickTime(xrange,i,xunit),'#9fa3ac',i===10?'end':'middle',9.5);}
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
 // Places the latest trigger crossing 10 % into a window half as long as the
 // record, which the capture doubles while a trigger is armed.
 triggerWindow(active,start,duration){
  const mode=$('trigger-mode')?.value,source=active.find(t=>t.name===($('trigger-source')?.value||'A')),times=this.times,first=this.series[0]?.synthetic?2:1;
  if(!['rising','falling'].includes(mode)||!source||times.length<4)return {start,duration,armed:false};
  const span=duration/2,end=Math.min(start+duration,times.at(-1)),level=Number(settingValue($('trigger-level')))||0,values=source.values,rising=mode==='rising';
  for(let i=times.length-1;i>=first;i--){
   if(times[i]+span*.9>end)continue;
   const a=values[i-1],b=values[i];
   if(rising?a<level&&b>=level:a>level&&b<=level){
    const t=times[i-1]+(times[i]-times[i-1])*(level-a)/(b-a);
    return {start:Math.max(start,t-span*.1),duration:span,armed:true,level,source,time:t};
   }
  }
  return {start:end-span,duration:span,armed:false,level,source};
 }
 triggerLevel(active){const source=active.find(t=>t.name===($('trigger-source')?.value||'A'));return ['rising','falling'].includes($('trigger-mode')?.value)&&source?{source,level:Number(settingValue($('trigger-level')))||0}:{};}
 time(){this.frame=null;const {result,project,liveMode}=this.context;let duration=result?.duration||.02,start=result?.startTime||0;
  const active=this.traces.filter(t=>t.available!==false);const trigger=result?this.view?{start:this.view.start,duration:this.view.duration,...this.triggerLevel(active)}:this.triggerWindow(active,start,duration):{start,duration};start=trigger.start;duration=trigger.duration;if(!active.length&&result)return {out:text(this.W/2,this.H/2,'Señal no disponible','#e7ba66','middle'),reading:'Elegí otro punto de medición.'};const chosen=this.active();
  // Going back to screens from before, the automatic scale takes in what happened there.
  const back=this.view&&(start<(result.startTime||0)-duration*1e-6||start+duration>(result.startTime||0)+result.duration+duration*1e-6),basis=this.view?this.whole((back&&this.context.record||result).series).traces.filter(t=>t.available!==false).map(t=>{const now=active.find(a=>a.key===t.key);return {...t,coupling:now?.coupling,level:now?.level,values:now?.coupling==='ac'?t.values.map(v=>v-now.level):t.values};}):active;
  const drawn=!this.view&&this.series[0]?.synthetic?1:0,forRange=basis.map(t=>({...t,values:t.values.slice(drawn)}));
  if(liveMode&&!project.components.some(c=>['ac','pulse','clock','funcgen'].includes(c.type)))for(const t of forRange)if(t.unit==='V'&&t.coupling!=='ac'&&['capacitor','electrolytic'].includes(project.components.find(c=>c.id===t.id)?.type))t.values.push(0,...project.components.filter(c=>['dc','battery'].includes(c.type)).map(c=>c.value));
  // What is left of a flat level without it are the last digits of the calculation: they are not a signal.
  for(const t of forRange)if(t.level)t.values.push(-1e-3*Math.abs(t.level),1e-3*Math.abs(t.level));
  if(!result)forRange.forEach(t=>t.values=[-5,5]);
  const fixed=id=>$(id).value==='auto'?null:Number($(id).value),ranges=traceRanges(forRange,this.positions.vertical,{volts:fixed('volts-a'),amps:fixed('amps-div'),offset:Number(settingValue($('offset-a')))||0});
  // On another coupling the wave has another height: the place that was chosen gives way so that it is seen whole.
  if(this.settle){for(const t of forRange){const own=this.positions.vertical?.[t.key],r=ranges[t.key];if(!this.settle.includes(t.key)||!own?.shift)continue;let lo=Infinity,hi=-Infinity;for(const v of t.values){if(v<lo)lo=v;if(v>hi)hi=v;}if(!(hi>=lo))continue;
   const div=r.voltsPerDiv,shift=Math.min(own.shift+Math.floor((lo-r.min)/div*10)/10,Math.max(own.shift+Math.ceil((hi-r.max)/div*10)/10,own.shift)),by=(shift-own.shift)*div;if(shift)own.shift=Number(shift.toFixed(1));else delete own.shift;ranges[t.key]={...r,min:r.min+by,max:r.max+by};}this.settle=null;}
  let unmet='';if(result&&trigger.source&&!trigger.armed&&!this.view&&this.context.chips){let lo=Infinity,hi=-Infinity;for(const v of trigger.source.values){if(v<lo)lo=v;if(v>hi)hi=v;}if(hi<trigger.level||lo>trigger.level)unmet=`Sin disparo: ${trigger.source.name} no llega a ${format(trigger.level,trigger.source.unit)}`;}
  const panels=$('scope-layout').value==='separate'?active.map(t=>[t]):[...new Set(active.map(t=>t.unit))].map(u=>active.filter(t=>t.unit===u));
  const selected=selectedTrace(this.traces,$('measure-channel').value),chips=!!this.context.chips,cursorMode=$('cursor-mode').value,leveled=cursorMode==='both'?chosen:selected,levelPanel=panels.findIndex(items=>items.includes(leveled)),named=!chips||panels.length>1,margins=chips?{heading:named?17:8,footing:16}:{},origin=this.view?this.view.origin:chips&&(liveMode||result?.startTime>0||trigger.armed)?start:0;this.scales={time:duration/10,...Object.fromEntries(active.toReversed().map(t=>[t.unit,ranges[t.key].voltsPerDiv]))};this.shown=Object.fromEntries(active.map(t=>[t.key,{unit:t.unit,div:ranges[t.key].voltsPerDiv,auto:!(this.positions.vertical?.[t.key]?.unit===t.unit&&typeof this.positions.vertical[t.key].scale==='number'),coupling:t.coupling||'dc',active:t===chosen}]));let out='';
  this.frame={start,duration,origin,left:58,width:this.W-76,ranges,panels:[],marks:[],trigger:null,cursors:{time:['time','both'].includes(cursorMode),level:['level','both'].includes(cursorMode)&&!!leveled},levelPanel:null};
  panels.forEach((items,index)=>{const main=items.includes(chosen)?chosen:items[0],range=ranges[main.key],mixed=items.some(t=>ranges[t.key].min!==range.min||ranges[t.key].max!==range.max),g=panelGeometry(this.W,this.H,panels.length,index,margins),compact=g.height<45;this.geom=g;
   const at={keys:items.map(t=>t.key),g};this.frame.panels.push(at);if(index===levelPanel)this.frame.levelPanel=at;const dyOf=t=>{const r=ranges[t.key];return v=>g.top+g.height-(v-r.min)/(r.max-r.min)*g.height;};
   out+=this.axes({min:start-origin,max:start-origin+duration},range,{yunit:main.unit,ticks:chips&&index===panels.length-1,screen:chips,ycolor:mixed?main.color:undefined})+(!chips?text(this.W-18,g.top-(compact?3:7),format(range.voltsPerDiv,items[0].unit)+'/div','#c0c3ca','end',compact?9:10):'');
   out+=`<defs><clipPath id="scope-clip-${index}"><rect x="${g.left}" y="${g.top}" width="${g.width}" height="${g.height}"/></clipPath></defs>`;
   if(trigger.source&&items.includes(trigger.source)){const y=Math.max(g.top,Math.min(g.top+g.height,dyOf(trigger.source)(trigger.level)));this.frame.trigger={key:trigger.source.key,trace:trigger.source,y};if(unmet)out+=text(g.left+g.width-6,y<g.top+16?y+13:y-5,unmet,trigger.source.color,'end');out+=`<path class="trigger-level" d="M${g.left} ${y}H${g.left+g.width}" stroke="${trigger.source.color}" stroke-dasharray="2 5" opacity=".7"/>`+(chips?`<path class="scope-mark" d="M${g.left+g.width+1} ${y}l5 -6h9v12h-9z" fill="${trigger.source.color}"/>`+text(g.left+g.width+10,y+3.5,'T','#14171b','middle',9):text(g.left+g.width-2,y-3,'T','#e2e4e7','end',10));}
   items.forEach((t,i)=>{const digital=t.key==='M'?this.traces.slice(0,2).every(trace=>digitalTrace(trace,project)):digitalTrace(t,project);let d=tracePath(this.times,t.values,time=>g.left+(time-start)/duration*g.width,dyOf(t),{linear:digital});if(this.series.length===1)d+=`H${g.left+g.width}`;out+=`<path class="scope-trace" style="color:${t.color}" data-trace="${t.name}" d="${d}" clip-path="url(#scope-clip-${index})" fill="none" stroke="${t.color}" stroke-width="1.7"/>`+(named?text(g.left+i*(chips?18:70),g.top-(compact?3:5),chips?(t.key==='M'?'ƒ':t.name):t.name+' · '+t.unit,t.color,'start',compact?9:chips?11:10):'');});
   // The zero of each channel, on the left: an arrow at the edge says that it is out of the screen.
   if(chips&&result)items.forEach(t=>{const zero=dyOf(t)(0),y=Math.max(g.top+5,Math.min(g.top+g.height-5,zero)),beside=this.frame.marks.filter(m=>at.keys.includes(m.key)&&Math.abs(m.y-y)<11).length,x=g.left+1+beside*14,out0=zero<g.top-1?'l6 -5l6 5v5h-12z':zero>g.top+g.height+1?'l6 5l6 -5v-5h-12z':'v-5h8l4 5l-4 5h-8z';this.frame.marks.push({key:t.key,x,y});
    out+=`<path class="scope-mark" data-zero="${t.key}" d="M${x} ${y}${out0}" fill="${t.color}"/>`+text(x+5,y+3.2,t.key==='M'?'ƒ':t.name,'#14171b','middle',8.5);});
   const inside=f=>f>=0&&f<=1,color=i=>i?'#ecbd75':'#e2e4e7';
   if(this.frame.cursors.time)this.positions.time.forEach((f,i)=>{if(!inside(f))return;const x=g.left+f*g.width;out+=`<path data-cursor="T${i+1}" d="M${x} ${g.top}V${g.top+g.height}" stroke="${color(i)}" stroke-dasharray="4 3"/>`+text(f>.95?x-4:x+4,g.top+12,'T'+(i+1),color(i),f>.95?'end':'start');});
   if(this.frame.cursors.level&&index===levelPanel)this.positions.level.forEach((f,i)=>{if(!inside(f))return;const y=g.top+f*g.height,v=range.max-f*(range.max-range.min);out+=`<path data-cursor="Y${i+1}" d="M${g.left} ${y}h${g.width}" stroke="${color(i)}" stroke-dasharray="4 3"/>`+(chips?text(g.left+g.width-6,y<g.top+14?y+11:y-4,'Y'+(i+1)+' '+format(v,leveled.unit),color(i),'end'):text(g.left+4,y-4,'Y'+(i+1)));});
  });
  // Pointer geometry for levels is the selected panel; time spans the full chart.
  const whole=chips?{left:58,top:margins.heading,width:this.W-76,height:this.H-margins.heading-margins.footing}:{left:58,top:20,width:this.W-76,height:this.H-30};this.geom=cursorMode==='level'&&levelPanel>=0?panelGeometry(this.W,this.H,panels.length,levelPanel,margins):whole;
  let reading='';const mode=cursorMode;
  const measured=result?this.measured(active):null,marks=result&&this.frame.cursors.time?cursorReadings(measured.times.map(time=>({time})),measured.traces,...this.positions.time.map(f=>start+f*duration)):null;
  // The table under the plot has a column for each cursor; without it, they go in one line.
  if(marks&&chips)this.marks={...marks,t1:tidy(marks.t1-origin,duration),t2:tidy(marks.t2-origin,duration)};
  if(marks&&!chips)reading=`T1 ${format(marks.t1,'s')} · T2 ${format(marks.t2,'s')} · Δt ${format(marks.dt,'s')} · 1/|Δt| ${marks.inverse===null?'—':format(marks.inverse,'Hz')} · `+marks.channels.map(t=>`${t.name}: ${format(t.a,t.unit)} → ${format(t.b,t.unit)} · Δ ${format(t.delta,t.unit)}`).join(' · ');
  if(result&&['level','both'].includes(mode)){if(leveled){const r=ranges[leveled.key],v=this.positions.level.map(f=>r.max-f*(r.max-r.min)),selected=leveled;reading+=chips?`${selected.key==='M'?'ƒ':selected.name} · ΔY ${format(v[1]-v[0],selected.unit)}`:`${reading?' · ':''}${selected.name} · Y1 ${format(v[0],selected.unit)} · Y2 ${format(v[1],selected.unit)} · Δ ${format(v[1]-v[0],selected.unit)}`;}else reading='El canal de medición no está disponible.';}
  else if(!marks&&result&&this.hover&&!(chips&&start+this.hover.x*duration>this.times.at(-1)+duration*1e-6)){const t=start+this.hover.x*duration;reading='t '+format(tidy(t-origin,duration),'s')+' · '+measured.traces.map(c=>c.name+' '+format(interpolate(measured.times,c.values,t),c.unit)).join(' · ');const x=58+this.hover.x*(this.W-76);out+=`<path d="M${x} ${whole.top}V${whole.top+whole.height}" stroke="#e2e4e7" stroke-dasharray="3 3"/>`;}
  else if(!marks&&liveMode&&result)reading=chips?'':'t '+format(result.state.time,'s')+(this.context.liveLag?' · cálculo limitado':'');
  if(this.view&&!reading){const count=this.series.reduce((n,s)=>n+(s.time>=start&&s.time<=start+duration),0);if(this.context.detail?.busy)reading='Calculando más detalle…';else if(!count&&(start>=this.times.at(-1)||start+duration<=this.times[0]))reading='En este tramo no hay nada capturado';else if(count<40)reading=`${count} ${count===1?'muestra':'muestras'} en pantalla: para más detalle, seguí la simulación con esta escala`;}
  $('time-scale').textContent=format(duration/10,'s')+' / div';return {out,reading};
 }
 xy(){const a=this.traces[0],b=this.traces.find(t=>t.name==='B');if(!b||a.available===false||b.available===false)throw Error('XY necesita dos señales disponibles.');const range=trace=>{const scale=$(trace.unit==='A'?'amps-div':'volts-a').value;return channelRange(trace.values.length?trace.values:[-5,5],scale==='auto'?null:Number(scale),trace.unit==='V'?Number(settingValue($('offset-a')))||0:0);},rx=range(a),ry=range(b);
  // Equal scale per pixel for matching units keeps a quadrature sine circular.
  const size=Math.max(40,Math.min(this.W-95,this.H-35));this.geom={left:(this.W-size)/2,top:20,width:size,height:size};const g=this.geom;
  if(a.unit===b.unit){const span=Math.max(rx.max-rx.min,ry.max-ry.min),step=span/DIVISIONS;for(const r of [rx,ry])if(r.max-r.min<span){const min=Math.round(((r.min+r.max-span)/2)/step)*step;r.min=Math.min(r.min,Math.max(r.max-span,min));r.max=r.min+span;}}
  let out=this.axes(rx,ry,{xunit:a.unit,yunit:b.unit,ticks:!!this.context.chips})+text(g.left,g.top-7,'X: A · '+a.unit,a.color)+text(g.left+g.width,g.top-7,'Y: B · '+b.unit,b.color,'end');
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
