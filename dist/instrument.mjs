import {tracePath} from './trace-path.mjs';
import {settingValue} from './setting-inputs.mjs';
import {format,parseValue} from './catalog.mjs';
import {scopeTraces,scopeChannels,sharedRanges,selectedTrace,digitalTrace} from './scope.mjs';
import {channelRange,niceDivision} from './sampling.mjs';
import {cursorReadings,interpolate,statistics,spectrum,pulseMetrics,harmonicDistortion} from './measurements.mjs';
const $=id=>document.getElementById(id), clamp=v=>Math.max(0,Math.min(1,v)),tidy=(v,span)=>Math.abs(v)<span*1e-9?0:v;
const text=(x,y,s,color='#c0c3ca',anchor='start',size=10)=>`<text x="${x}" y="${y}" fill="${color}" font-size="${size}" text-anchor="${anchor}">${s}</text>`;
/** The place of each panel. With the names of the signals outside of the plot, a single one needs no heading. */
export function panelGeometry(W,H,count,index,{heading=20,footing=10}={}){const slot=H/count,top=Math.min(heading,slot*.48),bottom=Math.min(footing,slot*(footing>10?.2:.12));return {left:58,top:index*slot+top,width:W-76,height:slot-top-bottom};}
export class InstrumentView {
 constructor(){this.scales={};this.positions={time:[.25,.75],level:[.35,.65]};this.hover=null;this.drag=null;this.cache=null;}
 bind(redraw,wheel,persist=()=>{},acquire=()=>{}){this.redraw=redraw;this.persist=persist;const svg=$('scope');svg.setAttribute('tabindex','0');
  for(const id of ['scope-view','cursor-mode','cursor-active','measure-channel','fft-window','fft-scale','fft-max','fft-dc','scope-statistics'])$(id).addEventListener('change',()=>{this.hover=null;if(id==='scope-view'){$('scope-tab').onclick();acquire();}redraw();persist();});
  svg.onpointerdown=e=>{if(e.button!==0||$('scope-view').value!=='time'||$('cursor-mode').value==='off')return;const mode=$('cursor-mode').value;if(mode==='level'&&!selectedTrace(this.traces,$('measure-channel').value))return;const p=this.point(e),f=mode==='time'?p.x:p.y,positions=this.positions[mode];let active=Number($('cursor-active').value);const near=positions.findIndex(v=>Math.abs(v-f)<.035);if(near!==-1)active=near;$('cursor-active').value=String(active);this.drag={mode,active};positions[active]=clamp(f);svg.setPointerCapture(e.pointerId);svg.focus({preventScroll:true});e.preventDefault();redraw();};
  svg.onpointermove=e=>{const p=this.point(e);if(this.drag){const {mode,active}=this.drag;this.positions[mode][active]=clamp(mode==='time'?p.x:p.y);}else this.hover=p;redraw();};
  svg.onpointerup=svg.onpointercancel=()=>{if(this.drag)persist();this.drag=null;};svg.onpointerleave=()=>{if(!this.drag){this.hover=null;redraw();}};
  svg.onkeydown=e=>{const mode=$('cursor-mode').value;if($('scope-view').value!=='time'||mode==='off'||mode==='level'&&!selectedTrace(this.traces,$('measure-channel').value)||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();const a=Number($('cursor-active').value);this.positions[mode][a]=clamp(this.positions[mode][a]+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)*(e.shiftKey?.001:.01));redraw();persist();};
  svg.onwheel=e=>{e.preventDefault();if($('scope-view').value==='time')wheel(e);};
 }
 point(e){const r=$('scope').getBoundingClientRect(),g=this.geom;return {x:clamp((e.clientX-r.left-g.left)/g.width),y:clamp((e.clientY-r.top-g.top)/g.height)};}
 draw(context){this.context=context;this.marks=null;const {result,project,liveMode}=context,svg=$('scope'),W=Math.max(240,svg.clientWidth||720),H=Math.max(70,svg.clientHeight||160);
  svg.setAttribute('viewBox',`0 0 ${W} ${H}`);this.W=W;this.H=H;this.geom={left:58,top:20,width:W-76,height:H-30};this.series=result?.series||[];this.times=this.series.map(s=>s.time);
  const channels=scopeChannels($),data=scopeTraces(this.series,channels,$('scope-math').value,{project,result,expression:$('scope-expression')?.value});this.traces=data.traces;
  const mode=$('scope-view').value;$('scope-view').closest('.instrument-tabs').querySelector('.scope-menu').classList.toggle('fft-active',mode==='fft');$('cursor-mode').disabled=$('cursor-active').disabled=mode!=='time';
  svg.setAttribute('aria-label',mode==='xy'?'Gráfico XY de Lissajous':mode==='fft'?'Espectro de amplitud FFT':'Osciloscopio temporal con cursores');
  let out='',reading='';try{({out,reading}=mode==='xy'?this.xy():mode==='fft'?this.fft():this.time());}catch(err){out=text(W/2,H/2,err.message,'#e7ba66','middle');reading='';}
  if(!result)out+=text(W/2,H/2-10,'Ejecutá la simulación','#989ca5','middle');
  if(!data.compatible&&$('scope-math').value!=='none'){const missing=['A','B'].filter(name=>!data.traces.some(t=>t.name===name&&t.available!==false));reading=data.incompatibility==='expression'?'Expresión: '+data.expressionError[0].toLowerCase()+data.expressionError.slice(1):data.incompatibility==='unavailable'?`Operación no disponible: ${missing.length===1?'la señal '+missing[0]+' no está disponible':'las señales '+missing.join(' y ')+' no están disponibles'}.`:'Operación no disponible: A y B tienen unidades distintas.';}
  svg.innerHTML=out;const holes=data.traces.find(t=>t.missing)?.missing,note=(holes?`ƒ sin valor en ${holes} de ${this.realIndices().length} muestras`:'')||result?.resolutionWarning&&(liveMode&&this.context.chips?'Pocos puntos por ciclo: elegí un s/div menor.':result.resolutionWarning)||(result?.historyPartial?'Historial parcial: se conservan muestras consecutivas recientes sin alterar su frecuencia.':'')||(result?.protocol?.captureLimited?'Captura parcial: reducí s/div para ver todos los pulsos.':'');const line=[reading,note].filter(Boolean).join(' · '),place=$('cursor-reading');place.textContent=line;place.title=line; // whole, when it does not fit
  this.trouble=data.incompatibility==='expression'&&result?data.expressionError:holes?`No tiene un valor definido en ${holes} de las ${this.realIndices().length} muestras: ahí la curva se corta.`:'';const axis=svg.nextElementSibling;axis.style.marginLeft=this.geom.left+'px';axis.style.marginRight=(W-this.geom.left-this.geom.width)+'px';
  this.measures();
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
 axes(xrange,yrange,{xunit='s',yunit='V',ticks=false}={}){const g=this.geom,right=g.left+g.width,bottom=g.top+g.height;let out='';
  for(let i=0;i<=10;i++){out+=`<path class="scope-grid" d="M${g.left+i*g.width/10} ${g.top}V${bottom}"/>`;if(xunit==='Hz'&&i>0&&i<10&&i!==5&&(g.width>=650||i%2===0))out+=text(g.left+i*g.width/10,bottom+10,format(xrange.min+i*(xrange.max-xrange.min)/10,xunit),'#9fa3ac','middle',9);else if(ticks&&i%2===0)out+=text(g.left+i*g.width/10,Math.min(bottom+12,this.H-2),format(tidy(xrange.min+i*(xrange.max-xrange.min)/10,xrange.max-xrange.min),xunit),'#9fa3ac','middle',9.5);}
  for(let i=0;i<=4;i++)out+=`<path class="scope-grid" d="M${g.left} ${g.top+i*g.height/4}H${right}"/>`+(g.height>=45||i===2?text(g.left-6,g.top+i*g.height/4+3,format(yrange.max-i*(yrange.max-yrange.min)/4,yunit),'#c0c3ca','end',g.height<45?9:10):'');
  const zero=bottom+yrange.min/(yrange.max-yrange.min)*g.height;const labelled=this.context?.chips&&g.height>=45&&[0,1,2,3,4].some(i=>Math.abs(g.top+i*g.height/4-zero)<2);if(zero>=g.top&&zero<=bottom)out+=`<path class="zero-reference" d="M${g.left} ${zero}H${right}" stroke="#acb0b9" stroke-dasharray="5 4"/>`+(g.height>=24&&!labelled?text(g.left+4,Math.max(g.top+10,zero-4),'0 '+yunit):'');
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
 time(){const {result,project,liveMode}=this.context;let duration=result?.duration||.02,start=result?.startTime||0;
  const active=this.traces.filter(t=>t.available!==false);const trigger=result?this.triggerWindow(active,start,duration):{start,duration};start=trigger.start;duration=trigger.duration;if(!active.length&&result)return {out:text(this.W/2,this.H/2,'Señal no disponible','#e7ba66','middle'),reading:'Elegí otro punto de medición.'};const forRange=active.map(t=>({...t,values:t.values.slice()}));
  if(liveMode&&!project.components.some(c=>['ac','pulse','clock','funcgen'].includes(c.type)))for(const t of forRange)if(t.unit==='V'&&['capacitor','electrolytic'].includes(project.components.find(c=>c.id===t.id)?.type))t.values.push(...project.components.filter(c=>['dc','battery'].includes(c.type)).map(c=>c.value));
  if(!result)forRange.forEach(t=>t.values=[-5,5]);
  const ranges=sharedRanges(forRange,$('volts-a').value==='auto'?null:Number($('volts-a').value),Number(settingValue($('offset-a')))||0,$('amps-div').value==='auto'?null:Number($('amps-div').value));
  const panels=$('scope-layout').value==='separate'?active.map(t=>[t]):[...new Set(active.map(t=>t.unit))].map(u=>active.filter(t=>t.unit===u));
  const selected=selectedTrace(this.traces,$('measure-channel').value),levelPanel=panels.findIndex(items=>items.includes(selected)),chips=!!this.context.chips,named=!chips||panels.length>1,margins=chips?{heading:named?17:8,footing:16}:{},origin=chips&&liveMode?start:0;this.scales={time:duration/10,...Object.fromEntries(Object.entries(ranges).map(([unit,r])=>[unit,r.voltsPerDiv]))};let out='';
  panels.forEach((items,index)=>{const range=ranges[items[0].unit],g=panelGeometry(this.W,this.H,panels.length,index,margins),compact=g.height<45;this.geom=g;
   const dy=v=>g.top+g.height-(v-range.min)/(range.max-range.min)*g.height;
   out+=this.axes({min:start-origin,max:start-origin+duration},range,{yunit:items[0].unit,ticks:chips&&index===panels.length-1})+(!chips?text(this.W-18,g.top-(compact?3:7),format(range.voltsPerDiv,items[0].unit)+'/div','#c0c3ca','end',compact?9:10):'');
   out+=`<defs><clipPath id="scope-clip-${index}"><rect x="${g.left}" y="${g.top}" width="${g.width}" height="${g.height}"/></clipPath></defs>`;
   if(trigger.source&&items.includes(trigger.source)){const y=dy(trigger.level);out+=`<path class="trigger-level" d="M${g.left} ${y}H${g.left+g.width}" stroke="${trigger.source.color}" stroke-dasharray="2 5" opacity=".7"/>`+text(g.left+g.width-2,y-3,'T','#e2e4e7','end',10);}
   items.forEach((t,i)=>{const digital=t.key==='M'?this.traces.slice(0,2).every(trace=>digitalTrace(trace,project)):digitalTrace(t,project);let d=tracePath(this.times,t.values,time=>g.left+(time-start)/duration*g.width,dy,{linear:digital});if(this.series.length===1)d+=`H${g.left+g.width}`;out+=`<path class="scope-trace" style="color:${t.color}" data-trace="${t.name}" d="${d}" clip-path="url(#scope-clip-${index})" fill="none" stroke="${t.color}" stroke-width="1.7"/>`+(named?text(g.left+i*(chips?18:70),g.top-(compact?3:5),chips?(t.key==='M'?'ƒ':t.name):t.name+' · '+t.unit,t.color,'start',compact?9:chips?11:10):'');});
   const mode=$('cursor-mode').value;if(mode==='time')this.positions.time.forEach((f,i)=>{const x=g.left+f*g.width;out+=`<path data-cursor="T${i+1}" d="M${x} ${g.top}V${g.top+g.height}" stroke="${i?'#ecbd75':'#e2e4e7'}" stroke-dasharray="4 3"/>`+text(x+4,g.top+12,'T'+(i+1),i?'#ecbd75':'#e2e4e7');});
   if(mode==='level'&&index===levelPanel)this.positions.level.forEach((f,i)=>{const y=g.top+f*g.height;out+=`<path data-cursor="Y${i+1}" d="M${g.left} ${y}h${g.width}" stroke="${i?'#ecbd75':'#e2e4e7'}" stroke-dasharray="4 3"/>`+text(g.left+4,y-4,'Y'+(i+1));});
  });
  // Pointer geometry for levels is the selected panel; time spans the full chart.
  const whole=chips?{left:58,top:margins.heading,width:this.W-76,height:this.H-margins.heading-margins.footing}:{left:58,top:20,width:this.W-76,height:this.H-30};this.geom=$('cursor-mode').value==='level'&&levelPanel>=0?panelGeometry(this.W,this.H,panels.length,levelPanel,margins):whole;
  let reading='';const mode=$('cursor-mode').value;
  const measured=result?this.measured(active):null,marks=result&&mode==='time'?cursorReadings(measured.times.map(time=>({time})),measured.traces,...this.positions.time.map(f=>start+f*duration)):null;
  // The table under the plot has a column for each cursor; without it, they go in one line.
  if(marks&&chips)this.marks={...marks,t1:tidy(marks.t1-origin,duration),t2:tidy(marks.t2-origin,duration)};
  if(marks&&!chips)reading=`T1 ${format(marks.t1,'s')} · T2 ${format(marks.t2,'s')} · Δt ${format(marks.dt,'s')} · 1/|Δt| ${marks.inverse===null?'—':format(marks.inverse,'Hz')} · `+marks.channels.map(t=>`${t.name}: ${format(t.a,t.unit)} → ${format(t.b,t.unit)} · Δ ${format(t.delta,t.unit)}`).join(' · ');
  else if(result&&mode==='level'){if(selected){const r=ranges[selected.unit],v=this.positions.level.map(f=>r.max-f*(r.max-r.min));reading=`${selected.name} · Y1 ${format(v[0],selected.unit)} · Y2 ${format(v[1],selected.unit)} · Δ ${format(v[1]-v[0],selected.unit)}`;}else reading='El canal de medición no está disponible.';}
  else if(result&&this.hover&&!(chips&&start+this.hover.x*duration>this.times.at(-1)+duration*1e-6)){const t=start+this.hover.x*duration;reading='t '+format(tidy(t-origin,duration),'s')+' · '+measured.traces.map(c=>c.name+' '+format(interpolate(measured.times,c.values,t),c.unit)).join(' · ');const x=58+this.hover.x*(this.W-76);out+=`<path d="M${x} ${whole.top}V${whole.top+whole.height}" stroke="#e2e4e7" stroke-dasharray="3 3"/>`;}
  else if(liveMode&&result)reading=chips?'':'t '+format(result.state.time,'s')+(this.context.liveLag?' · cálculo limitado':'');
  $('time-scale').textContent=format(duration/10,'s')+' / div';return {out,reading};
 }
 xy(){const a=this.traces[0],b=this.traces.find(t=>t.name==='B');if(!b||a.available===false||b.available===false)throw Error('XY necesita dos señales disponibles.');const range=trace=>{const scale=$(trace.unit==='A'?'amps-div':'volts-a').value;return channelRange(trace.values.length?trace.values:[-5,5],scale==='auto'?null:Number(scale),trace.unit==='V'?Number(settingValue($('offset-a')))||0:0);},rx=range(a),ry=range(b);
  // Equal scale per pixel for matching units keeps a quadrature sine circular.
  const size=Math.max(40,Math.min(this.W-95,this.H-35));this.geom={left:(this.W-size)/2,top:20,width:size,height:size};const g=this.geom;
  if(a.unit===b.unit){const span=Math.max(rx.max-rx.min,ry.max-ry.min),step=span/4;for(const r of [rx,ry])if(r.max-r.min<span){const min=Math.round(((r.min+r.max-span)/2)/step)*step;r.min=Math.min(r.min,Math.max(r.max-span,min));r.max=r.min+span;}}
  let out=this.axes(rx,ry,{xunit:a.unit,yunit:b.unit})+text(g.left,g.top-7,'X: A · '+a.unit,a.color)+text(g.left+g.width,g.top-7,'Y: B · '+b.unit,b.color,'end');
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
  const bins=data.bins.filter(b=>b.frequency<=max),each=Math.ceil(bins.length/2000),shown=each<2?bins:Array.from({length:Math.ceil(bins.length/each)},(_,i)=>bins.slice(i*each,(i+1)*each).reduce((best,b)=>b.amplitude>best.amplitude?b:best)),db=$('fft-scale').value==='db',peakDb=Math.max(...shown.map(b=>b.db)),dbTop=Number.isFinite(peakDb)?Math.ceil(peakDb/20)*20:0,r=db?{min:Math.min(-100,dbTop-100),max:dbTop}:channelRange([0,...shown.map(b=>b.amplitude)]);if(!db){const amplitude=Math.max(...shown.map(b=>b.amplitude));r.min=0;r.max=amplitude>0?4*niceDivision(amplitude/4||amplitude):1;}
  const g=this.geom,unit=db?decibel:trace.unit;let out=this.axes({min:0,max},r,{xunit:'Hz',yunit:unit})+text(g.left,g.top-7,'FFT · '+trace.name,trace.color);
  const dx=f=>g.left+f/max*g.width,dy=v=>g.top+g.height-(v-r.min)/(r.max-r.min)*g.height;
  out+=`<path class="scope-trace" data-trace="FFT" d="${shown.map((b,i)=>`${i?'L':'M'}${dx(b.frequency)} ${dy(Math.max(r.min,db?b.db:b.amplitude))}`).join(' ')}" fill="none" stroke="${trace.color}" stroke-width="1.6"/>`;
  if(data.peak.frequency>0&&data.peak.frequency<=max){out+=`<path class="fft-peak" d="M${dx(data.peak.frequency)} ${g.top}V${g.top+g.height}" stroke="#acb0b9" stroke-dasharray="3 4"/>`+text(dx(data.peak.frequency)+5,g.top+12,format(data.peak.frequency,'Hz'),trace.color);}
  let reading=`Pico ${format(data.peak.frequency,'Hz')} · ${format(data.peak.amplitude,trace.unit)} · Δf ${format(data.recordResolution,'Hz')} · Nyquist ${format(data.nyquist,'Hz')}${data.resampled?' · remuestreado':''}`;
  if(this.hover){const target=this.hover.x*max,b=bins.reduce((p,c)=>Math.abs(c.frequency-target)<Math.abs(p.frequency-target)?c:p,bins[0]);out+=`<path d="M${dx(b.frequency)} ${g.top}v${g.height}" stroke="#e2e4e7" stroke-dasharray="3 3"/>`;reading=`Pico ${format(data.peak.frequency,'Hz')} · Cursor ${format(b.frequency,'Hz')} · ${format(b.amplitude,trace.unit)} · ${b.db===-Infinity?'−∞ '+decibel:format(b.db,decibel)} · Δf ${format(data.recordResolution,'Hz')}`;}
  $('time-scale').textContent='FFT';return {out,reading};
 }
}
