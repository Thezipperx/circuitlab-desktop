// Interactive SVG plot for analysis results: stacked panels sharing one x axis,
// linear or logarithmic, with a crosshair, zoom and a toggleable legend.
import {format} from './catalog.mjs';

// Fixed categorical order, validated for colour-vision deficiency. Series keep
// their slot when others are hidden, so colour always follows the entity.
const LIGHT=['#2a78d6','#eb6834','#1baf7a','#eda100','#e87ba4','#008300','#6250d6','#e34948'];
const DARK=['#3987e5','#d95926','#199e70','#c98500','#d55181','#008300','#9085e9','#e66767'];
// Plots live in the dark bottom panel in both application themes.
const isDark=()=>true;
export const seriesColor=index=>(isDark()?DARK:LIGHT)[index%8];

const esc=v=>String(v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

export function niceTicks(min,max,count=6,unit=''){
 if(!(max>min))return [min];
 const raw=(max-min)/count,power=10**Math.floor(Math.log10(raw)),degrees=[1,5,15,30,45,90,180],step=unit==='°'?degrees.find(s=>s>=raw)||360:[1,2,2.5,5,10].find(s=>s*power>=raw)*power,first=Math.ceil(min/step-1e-9)*step,ticks=[];
 for(let value=first;value<=max+step*1e-9;value+=step)ticks.push(Math.abs(value)<step*1e-9?0:value);
 return ticks;
}
export function logTicks(min,max){
 const major=[],minor=[];
 for(let e=Math.floor(Math.log10(min));e<=Math.ceil(Math.log10(max));e++){
  const decade=10**e;
  if(decade>=min*(1-1e-9)&&decade<=max*(1+1e-9))major.push(decade);
  for(let k=2;k<10;k++){const value=k*decade;if(value>min&&value<max)minor.push(value);}
 }
 return {major,minor};
}
/** What a mark of an axis says, with the digits that tell it from the next one. */
export function tickText(value,unit,step=0){
 if(/^dB/.test(unit)||unit==='°')return Number(value.toFixed(2))+'';
 const digits=step>0&&value?Math.max(4,Math.min(8,Math.ceil(Math.log10(Math.abs(value)/step)+1e-9)+1)):4;return format(value,'',digits).replace(/\s+$/,'')||'0';
}
export function dataRange(traces,hidden,xmin,xmax){
 let low=Infinity,high=-Infinity;
 traces.forEach((trace,index)=>{
  if(hidden.has(trace.name))return;
  for(let i=0;i<trace.y.length;i++){
   const x=trace.x[i],y=trace.y[i];
   if(x<xmin||x>xmax||!Number.isFinite(y))continue;
   if(y<low)low=y;
   if(y>high)high=y;
  }
 });
 if(!Number.isFinite(low))return {min:-1,max:1};
 // What only changes in the last digits of the calculation is a flat line.
 if(high-low<=1e-9*Math.max(Math.abs(low),Math.abs(high))){const pad=Math.abs(low)*.1||1;return {min:low-pad,max:high+pad};}
 const pad=(high-low)*.06;
 return {min:low-pad,max:high+pad};
}
function logRange(traces,hidden,xmin,xmax){
 let low=Infinity,high=0;
 for(const t of traces){if(hidden.has(t.name))continue;for(let i=0;i<t.y.length;i++){const x=t.x[i],y=t.y[i];if(x<xmin||x>xmax||!(y>0))continue;if(y<low)low=y;if(y>high)high=y;}}
 if(!(high>0))return {min:1e-12,max:1};
 return {min:10**Math.floor(Math.log10(low)),max:10**Math.ceil(Math.log10(high)+1e-9)};
}
function interpolateAt(trace,x){
 const xs=trace.x;
 if(x<=xs[0])return trace.y[0];
 if(x>=xs.at(-1))return trace.y.at(-1);
 let lo=0,hi=xs.length-1;
 while(hi-lo>1){const mid=(lo+hi)>>1;if(xs[mid]<=x)lo=mid;else hi=mid;}
 const t=(x-xs[lo])/(xs[hi]-xs[lo]);
 return trace.y[lo]+t*(trace.y[hi]-trace.y[lo]);
}

let made=0;
export class Plot{
 /** `small` is for a panel: less room around, and marks where they fit. */
 constructor(host,{small=false}={}){
  // Its own name in the document: another plot that is in it has areas of its own to clip to.
  this.name='plot-'+ ++made;this.small=small;this.host=host;this.data=null;this.hidden=new Set();this.zoom=null;this.hover=null;this.drag=null;
  host.innerHTML='<div class="plot-legend"></div><div class="plot-area"><svg class="plot-svg" tabindex="0" role="img"></svg><div class="plot-tip" hidden></div></div>';
  this.legend=host.querySelector('.plot-legend');this.svg=host.querySelector('svg');this.tip=host.querySelector('.plot-tip');
  this.legend.addEventListener('click',e=>{const b=e.target.closest('[data-series]');if(!b)return;const name=b.dataset.series;if(this.hidden.has(name))this.hidden.delete(name);else this.hidden.add(name);this.draw();});
  this.svg.addEventListener('pointermove',e=>this.onMove(e));
  this.svg.addEventListener('pointerleave',()=>{this.hover=null;if(!this.drag){this.tip.hidden=true;this.draw();}});
  this.svg.addEventListener('pointerdown',e=>{if(e.button!==0||!this.data)return;const p=this.local(e);if(!this.inside(p))return;this.drag={from:p.x,to:p.x};this.svg.setPointerCapture(e.pointerId);});
  this.svg.addEventListener('pointerup',()=>this.endDrag());
  this.svg.addEventListener('dblclick',()=>this.resetZoom());
  this.svg.addEventListener('wheel',e=>{if(!this.data)return;e.preventDefault();this.onWheel(e);},{passive:false});
  this.svg.addEventListener('keydown',e=>{if(e.key==='Escape'||e.key==='0')this.resetZoom();});
  new ResizeObserver(()=>this.draw()).observe(host);
 }
 setData(data){this.data=data;this.hidden=new Set();this.zoom=null;this.hover=null;this.tip.hidden=true;this.draw();}
 clear(){this.data=null;this.svg.innerHTML='';this.legend.innerHTML='';this.tip.hidden=true;}
 resetZoom(){this.zoom=null;this.draw();}
 local(e){const r=this.svg.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
 inside(p){const g=this.geom;return !!g&&p.x>=g.left&&p.x<=g.left+g.width&&p.y>=g.top&&p.y<=g.bottom;}
 bounds(){
  const traces=this.data.panels.flatMap(p=>p.traces);
  let min=Infinity,max=-Infinity;
  for(const t of traces)for(const x of t.x){if(x<min)min=x;if(x>max)max=x;}
  if(!(max>min))max=min+1;
  return this.data.panels.some(p=>p.bars)?this.paddedBounds(min,max):{min,max};
 }
 scaleX(){
  const log=this.data.x.scale==='log',range=this.zoom||this.bounds(),g=this.geom,a=log?Math.log10(range.min):range.min,b=log?Math.log10(range.max):range.max;
  return {range,log,to:x=>g.left+((log?Math.log10(x):x)-a)/(b-a)*g.width,from:px=>{const v=a+(px-g.left)/g.width*(b-a);return log?10**v:v;}};
 }
 onWheel(e){
  const scale=this.scaleX(),p=this.local(e),anchor=scale.from(clamp(p.x,this.geom.left,this.geom.left+this.geom.width)),factor=e.deltaY<0?.8:1.25,full=this.bounds();
  const {min,max}=scale.range;
  const next=scale.log?{min:anchor*(min/anchor)**factor,max:anchor*(max/anchor)**factor}:{min:anchor+(min-anchor)*factor,max:anchor+(max-anchor)*factor};
  this.zoom={min:Math.max(full.min,next.min),max:Math.min(full.max,next.max)};
  if(!(this.zoom.max>this.zoom.min))this.zoom=null;
  this.draw();
 }
 endDrag(){
  if(!this.drag)return;
  const {from,to}=this.drag;this.drag=null;
  if(Math.abs(to-from)>8){const s=this.scaleX(),a=s.from(Math.min(from,to)),b=s.from(Math.max(from,to));this.zoom={min:a,max:b};}
  this.draw();
 }
 onMove(e){
  if(!this.data)return;
  const p=this.local(e);
  if(this.drag){this.drag.to=clamp(p.x,this.geom.left,this.geom.left+this.geom.width);this.draw();return;}
  if(!this.inside(p)){this.hover=null;this.tip.hidden=true;this.draw();return;}
  this.hover=p.x;this.draw();
  const x=this.scaleX().from(p.x),rows=[];
  let index=0;
  for(const panel of this.data.panels){
   if(panel.overlay){rows.push(`<div class="plot-tip-row"><span>${esc(panel.traces.length)} corridas</span></div>`);index+=panel.traces.length;continue;}
   for(const trace of panel.traces){
    const slot=this.slot(trace,index++);
    if(this.hidden.has(trace.name)||trace.marks)continue;
    if(trace.stems){const log=this.data.x.scale==='log',far=v=>Math.abs(log?Math.log(v/x):v-x);let k=0;trace.x.forEach((v,i)=>{if(far(v)<far(trace.x[k]))k=i;});rows.push(`<div class="plot-tip-row"><i style="background:${seriesColor(slot)}"></i><span>${esc(trace.name)} a ${esc(format(trace.x[k],this.data.x.unit||''))}</span><b>${esc(this.value(trace.y[k],panel.unit))}</b></div>`);continue;}
    rows.push(`<div class="plot-tip-row"><i style="background:${seriesColor(slot)}"></i><span>${esc(trace.name)}</span><b>${esc(this.value(interpolateAt(trace,x),panel.unit))}</b></div>`);
   }
  }
  this.tip.innerHTML=`<strong>${esc(format(x,this.data.x.unit||''))}</strong>${rows.join('')}`;
  this.tip.hidden=false;
  const flip=p.x>this.geom.left+this.geom.width*.62;
  this.tip.style.left=flip?'':(p.x+14)+'px';this.tip.style.right=flip?(this.svg.clientWidth-p.x+14)+'px':'';this.tip.style.top=Math.max(4,p.y-10)+'px';
 }
 value(v,unit){return /^dB/.test(unit)||unit==='°'?v.toFixed(2)+' '+unit:format(v,unit);}
 slot(trace,index){return this.names.indexOf(trace.name)>=0?this.names.indexOf(trace.name):index;}
 draw(){
  if(!this.data)return;
  const {small}=this,W=Math.max(small?220:320,this.svg.clientWidth||640),H=Math.max(small?150:200,this.svg.clientHeight||360),panels=this.data.panels,count=panels.length;
  this.svg.setAttribute('viewBox',`0 0 ${W} ${H}`);
  const left=small?48:64,right=small?14:30,top=22,bottom=H-26,gap=34;
  this.geom={left,width:W-left-right,top,bottom,height:(bottom-top-gap*(count-1))/count};
  const scale=this.scaleX(),{range}=scale;
  this.names=[...new Set(panels.flatMap(p=>p.traces.map(t=>t.name)))];
  this.renderLegend();
  let out='';
  // Vertical grid belongs to the shared x axis.
  const xTicks=scale.log?logTicks(range.min,range.max):{major:niceTicks(range.min,range.max,Math.max(3,Math.floor(this.geom.width/110))),minor:[]};
  // Over many decades, only some of them have their number.
  const every=scale.log?Math.max(1,Math.ceil(xTicks.major.length*46/this.geom.width)):1;
  panels.forEach((panel,index)=>{
   const y0=top+index*(this.geom.height+gap),y1=y0+this.geom.height,logarithmic=panel.scale==='log',yr=logarithmic?logRange(panel.traces,this.hidden,range.min,range.max):panel.bars?{min:0,max:dataRange(panel.traces,this.hidden,range.min,range.max).max}:dataRange(panel.traces,this.hidden,range.min,range.max),ticks=logarithmic?logTicks(yr.min,yr.max).major:niceTicks(yr.min,yr.max,Math.max(3,Math.floor(this.geom.height/44)),panel.unit),toY=logarithmic?y=>y1-(Math.log10(Math.max(y,yr.min*1e-3))-Math.log10(yr.min))/(Math.log10(yr.max)-Math.log10(yr.min))*(y1-y0):y=>y1-(y-yr.min)/(yr.max-yr.min)*(y1-y0);
   for(const x of xTicks.minor)out+=`<path class="plot-grid minor" d="M${scale.to(x)} ${y0}V${y1}"/>`;
   for(const x of xTicks.major)out+=`<path class="plot-grid" d="M${scale.to(x)} ${y0}V${y1}"/>`;
   const apart=logarithmic?Math.max(1,Math.ceil(ticks.length*15/this.geom.height)):1;
   for(const [n,y]of ticks.entries()){out+=`<path class="plot-grid" d="M${left} ${toY(y)}H${left+this.geom.width}"/>${n%apart?'':`<text class="plot-label" x="${left-7}" y="${toY(y)+3.5}" text-anchor="end">${esc(tickText(y,panel.unit,logarithmic?0:ticks[1]-ticks[0]))}</text>`}`;}
   out+=`<text class="plot-title" x="${left}" y="${y0-7}">${esc(panel.label+(panel.unit?' ('+panel.unit+')':''))}</text>`;
   out+=`<clipPath id="${this.name}-clip-${index}"><rect x="${left}" y="${y0}" width="${this.geom.width}" height="${y1-y0}"/></clipPath><g clip-path="url(#${this.name}-clip-${index})">`;
   panel.traces.forEach((trace,i)=>{
    if(this.hidden.has(trace.name))return;
    const color=panel.overlay?seriesColor(0):seriesColor(this.slot(trace,i));
    if(trace.marks)trace.x.forEach((x,k)=>{if(Number.isFinite(trace.y[k]))out+=`<circle class="plot-dot" cx="${scale.to(x)}" cy="${toY(trace.y[k])}" r="4" fill="${color}"/>`;});
    // Lines of a spectrum: each one from the bottom to its height.
    else if(trace.stems)out+=`<path class="plot-line plot-stems" stroke="${color}" d="${trace.x.map((x,k)=>`M${scale.to(x).toFixed(1)} ${y1}V${Math.min(y1-1,toY(trace.y[k])).toFixed(1)}`).join('')}"/>`;
    else if(panel.bars)trace.x.forEach((x,k)=>{out+=`<rect class="plot-bar" x="${scale.to(x)-5}" y="${Math.min(toY(trace.y[k]),y1-1)}" width="10" height="${Math.max(1,y1-toY(trace.y[k]))}" rx="2" fill="${color}"/>`;});
    else out+=`<path class="plot-line" stroke="${color}" ${panel.overlay?'stroke-opacity=".28" stroke-width="1"':''} d="${this.path(trace,scale,toY)}"/>`;
    if(this.hover!==null&&!panel.overlay&&!trace.marks&&!trace.stems){const x=scale.from(this.hover),y=interpolateAt(trace,x);if(Number.isFinite(y))out+=`<circle class="plot-dot" cx="${this.hover}" cy="${toY(y)}" r="4" fill="${color}"/>`;}
   });
   out+='</g>';
   if(index===count-1)for(const [n,x]of xTicks.major.entries())if(n%every===0)out+=`<text class="plot-label" x="${scale.to(x)}" y="${bottom+15}" text-anchor="middle">${esc(format(x,this.data.x.unit||''))}</text>`;
  });
  if(this.hover!==null)out+=`<path class="plot-cross" d="M${this.hover} ${top}V${bottom}"/>`;
  if(this.drag)out+=`<rect class="plot-band" x="${Math.min(this.drag.from,this.drag.to)}" y="${top}" width="${Math.abs(this.drag.to-this.drag.from)}" height="${bottom-top}"/>`;
  this.svg.innerHTML=out;
  this.svg.setAttribute('aria-label',this.data.title||'Gráfico de análisis');
 }
 // Sparse spectra keep their bars readable with a margin on both ends.
 paddedBounds(min,max){const pad=(max-min)*.04||1;return {min:min-pad,max:max+pad};}
 path(trace,scale,toY){
  const {x,y}=trace,width=Math.max(1,this.geom.width);
  let d='',pen=false;
  // Min/max per pixel column preserves narrow peaks in dense traces.
  if(x.length>width*4){
   let column=null,low=Infinity,high=-Infinity,firstX=0;
   const flush=()=>{if(column===null)return;d+=(pen?'L':'M')+firstX.toFixed(2)+' '+toY(low).toFixed(2)+'L'+firstX.toFixed(2)+' '+toY(high).toFixed(2);pen=true;};
   for(let i=0;i<x.length;i++){
    if(!Number.isFinite(y[i]))continue;
    const px=scale.to(x[i]),key=Math.round(px);
    if(key!==column){flush();column=key;firstX=px;low=y[i];high=y[i];}
    else{low=Math.min(low,y[i]);high=Math.max(high,y[i]);}
   }
   flush();return d;
  }
  for(let i=0;i<x.length;i++){
   if(!Number.isFinite(y[i])){pen=false;continue;}
   d+=(pen?'L':'M')+scale.to(x[i]).toFixed(2)+' '+toY(y[i]).toFixed(2);pen=true;
  }
  return d;
 }
 renderLegend(){
  const overlay=this.data.panels.some(p=>p.overlay);
  if(overlay||this.names.length<2){this.legend.innerHTML='';this.legend.hidden=true;return;}
  this.legend.hidden=false;
  this.legend.innerHTML=this.names.slice(0,12).map((name,i)=>`<button type="button" data-series="${esc(name)}" aria-pressed="${!this.hidden.has(name)}"><i style="background:${seriesColor(i)}"></i>${esc(name)}</button>`).join('')+(this.names.length>12?`<span>+${this.names.length-12} más</span>`:'');
 }
 // Self-contained copy with resolved colours, for file export.
 exportSVG(){
  const W=this.svg.clientWidth||640,H=this.svg.clientHeight||360;
  const css='.plot-bar{stroke:none}.plot-grid{stroke:#dfe5ea;stroke-width:1;fill:none}.plot-grid.minor{stroke:#eef1f4}.plot-label{font:11px Arial,sans-serif;fill:#52514e}.plot-title{font:600 12px Arial,sans-serif;fill:#0b0b0b}.plot-line{fill:none;stroke-width:2;stroke-linejoin:round}.plot-dot,.plot-cross,.plot-band{display:none}';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><style>${css}</style><rect width="${W}" height="${H}" fill="#fff"/>${this.svg.innerHTML}</svg>`;
 }
}

// Long format keeps traces with different x grids in one valid CSV.
export function resultCSV(result){
 const quote=s=>'"'+String(s).replaceAll('"','""')+'"',rows=[[result.x.label+(result.x.unit?' ['+result.x.unit+']':''),'serie','magnitud','valor'].map(quote).join(',')];
 for(const panel of result.panels)for(const trace of panel.traces)trace.x.forEach((x,i)=>rows.push([x,quote(trace.name),quote(panel.label+(panel.unit?' ['+panel.unit+']':'')),trace.y[i]].join(',')));
 return rows.join('\n');
}
