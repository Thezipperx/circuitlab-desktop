// The board of a circuit that came from KiCad, as a tab of the bottom panel: what the simulation makes each track carry, the
// field around, the waves that leave and how they stand next to a limit. The board is only looked at: it is KiCad's.
import {Plot,resultCSV} from './plot.mjs';
import {format,parseValue} from './catalog.mjs';
import {FieldGpu} from './field-gpu.mjs';
import {strength,decibels,VACUUM,ETA,LIGHT,LIMITS} from './emission.mjs';
import {BoardSession,boardNotes} from './board-link.mjs';
import {trackLimit,MIL} from './cables.mjs';
import {ProgressEstimate,remainingText} from './run-progress.mjs';

const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),n=(v,unit)=>format(Number(v.toPrecision(3)),unit),percent=v=>(v>=.1?Math.round(100*v):Number((100*v).toPrecision(2)))+' %';
const VIEWS=[['corriente','Corriente en las pistas'],['campo','Campo magnético'],['ondas','Ondas alrededor'],['emision','Emisión radiada']],HINTS={corriente:'Cada pista según cuánto lleva de lo que admite su ancho (IPC-2221, 20 °C de aumento).',campo:'Lo que mediría una sonda chica sobre la placa. Hacé clic en un punto para saber qué piezas lo producen.',ondas:'El campo que se aleja de la placa a una frecuencia, por la distancia, para que se vea parejo.',emision:'Como en un ensayo: el mayor valor en todas las direcciones, con un receptor de 120 kHz. No incluye los cables que se conecten a la placa, que suelen ser lo que más irradia.'};
// One hue from what is hardly there to the most, and two with grey between them for what changes sign.
const BLUES=['#cce3fd','#b6d5f8','#9dc8f7','#84b9f3','#6aabf1','#519ced','#338ced','#257de0','#2370cd','#1b64be','#1757ac','#0f4a96','#0e3d7e'],hex=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
const table=stops=>{const list=stops.map(hex),out=new Uint8Array(256*3);for(let i=0;i<256;i++){const p=i/255*(list.length-1),k=Math.min(list.length-2,Math.floor(p)),f=p-k;for(let c=0;c<3;c++)out[i*3+c]=Math.round(list[k][c]+f*(list[k+1][c]-list[k][c]));}return out;};
const ramp=(isDark,surface)=>table([surface,...(isDark?BLUES.slice().reverse():BLUES)]),signed=isDark=>table(isDark?['#7ab4f5','#338ced','#1f5fa8','#383838','#a8413f','#eb6263','#f5a0a0']:['#1757ac','#338ced','#9dc8f7','#efefef','#f3aeae','#dc3c3d','#9c2324']);
const COPPER={light:['#b7483f','#3f6fae','#7a8a3a','#8a6db0','#a9793c','#4a8f8a'],dark:['#d0685e','#6192d0','#a3b45a','#ab8fd0','#c89a5c','#69b0aa']};

export class BoardPanel{
 /** `board` gives the copper of the circuit that is open, or null, and `place` which circuit that is; `apply` puts wires in it, and `put` another board. */
 constructor({host,link,project,board,place,revision,put,apply,result,options,choose,notify,log=()=>{},focus=()=>{},download=()=>{},gpu=new FieldGpu(),session=new BoardSession({link,project,board,place,result,options})}){
  Object.assign(this,{host,link,project,board,revision,put,apply,result,options,choose,notify,log,focus,download,gpu,session});this.view='corriente';this.form={frequency:'todas',height:'5',side:'top',limit:'fcc',edge:'5n',range:'3',animate:true};this.turn=0;
  this.element=document.createElement('section');this.element.className='analysis-window board-window';this.element.setAttribute('aria-label','Placa');
  this.element.innerHTML='<div class="analysis-body"><form class="analysis-form" novalidate></form><div class="analysis-result"><div class="analysis-empty board-empty"></div><div class="board-view" hidden><canvas class="board-canvas" tabindex="0" role="img"></canvas><div class="plot-tip board-tip" hidden></div><div class="board-scale" aria-hidden="true"></div></div><div class="analysis-plot board-plot" hidden></div><div class="analysis-metrics board-facts" aria-live="polite" hidden></div></div></div>';
  host.append(this.element);const q=s=>this.element.querySelector(s);Object.assign(this,{formElement:q('form'),empty:q('.board-empty'),stage:q('.board-view'),canvas:q('canvas'),tip:q('.board-tip'),scale:q('.board-scale'),plotHost:q('.board-plot'),facts:q('.board-facts')});this.plot=new Plot(this.plotHost);this.bind();this.fields();
 }
 get known(){return this.session.known;}
 bind(){
  this.formElement.addEventListener('submit',e=>e.preventDefault());
  this.formElement.addEventListener('change',e=>{const {name,type,value,checked}=e.target;if(!name)return;if(name==='view'){this.view=value;this.probe=null;this.reset();this.fields();this.show();return;}this.form[name]=type==='checkbox'?checked:value;if(name==='animate'){this.paint();return;}if(name==='limit'||name==='edge'||name==='range')this.reset();if(name==='limit'||name==='edge')this.known.emission=null;this.show();});
  this.formElement.addEventListener('click',e=>{const b=e.target.closest('[data-board]');if(b)this[b.dataset.board]();});
  this.empty.addEventListener('click',e=>{const b=e.target.closest('[data-board]');if(b)this[b.dataset.board]();});
  this.facts.addEventListener('click',e=>{const b=e.target.closest('[data-part]');if(b)this.focus([b.dataset.part]);});
  const {canvas}=this;let size='';const at=e=>{const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];};
  canvas.addEventListener('pointermove',e=>{const [x,y]=at(e);if(this.held){const [u,v]=this.held.at;if(Math.hypot(x-u,y-v)>3)this.held.moved=true;if(this.held.moved){this.zoom.x=this.held.x-(x-u)/this.place.k;this.zoom.y=this.held.y-(y-v)/this.place.k;this.paint();}return;}this.hover(x,y);});
  canvas.addEventListener('pointerleave',()=>{this.tip.hidden=true;});
  canvas.addEventListener('pointerdown',e=>{if(e.button||!this.place)return;this.zoom??={k:1,x:this.place.cx,y:this.place.cy};this.held={at:at(e),x:this.zoom.x,y:this.zoom.y};canvas.setPointerCapture(e.pointerId);});
  canvas.addEventListener('pointerup',e=>{const held=this.held;this.held=null;if(!held)return;if(held.moved)this.recompute();else if(this.view==='campo'){const [x,y]=this.under(...at(e));this.probe={x,y};this.show();}});
  canvas.addEventListener('dblclick',()=>{this.reset();this.show();});
  canvas.addEventListener('wheel',e=>{if(!this.place)return;e.preventDefault();const [x,y]=at(e),[u,v]=this.under(x,y),z=this.zoom||{k:1,x:this.place.cx,y:this.place.cy},k=Math.max(1,Math.min(40,z.k*(e.deltaY<0?1.25:.8)));this.zoom=k===1?null:{k,x:u-(u-z.x)*z.k/k,y:v-(v-z.y)*z.k/k};this.paint();this.recompute();},{passive:false});
  canvas.addEventListener('keydown',e=>{if(e.key!=='0'&&e.key!=='Escape')return;if(e.key==='Escape'){if(!this.zoom)return;e.preventDefault();e.stopPropagation();}this.reset();this.show();});
  new ResizeObserver(()=>{if(!this.visible())return;const now=canvas.clientWidth+'x'+canvas.clientHeight;if(now===size)return;size=now;this.paint();if(this.picture)this.recompute();}).observe(this.stage);
 }
 /** The colours of the place where the panel is: the bottom one is dark in both themes. */
 look(){const css=getComputedStyle(this.element),value=(name,other)=>css.getPropertyValue(name).trim()||other,surface=/^#[0-9a-f]{6}$/i.test(value('--ui-surface',''))?value('--ui-surface',''):'#191b1e',[r,g,b]=hex(surface);return {surface,dark:r*.3+g*.59+b*.11<128,ink:value('--ui-ink','#e8e9ec'),muted:value('--ui-muted','#8c9097'),font:value('--font','sans-serif')};}
 visible(){return this.element.checkVisibility?.()??true;}
 reset(){this.zoom=null;}
 recompute(){clearTimeout(this.later);this.later=setTimeout(()=>this.show(),180);}
 // ---- The form ----
 fields(){
  const {form,view,known}=this,option=(value,text,chosen)=>`<option value="${esc(value)}" ${String(chosen)===String(value)?'selected':''}>${esc(text)}</option>`,select=(name,label,list)=>`<label>${label}<select name="${name}">${list.map(([v,t])=>option(v,t,form[name])).join('')}</select></label>`,board=this.board();
  const lines=(known.capture?.lines||[]).slice(0,12).map(l=>[l.frequency,`${n(l.frequency,'Hz')} · ${n(l.through[0]?.current||0,'A')}`]),waves=(known.emission?.lines||[]).filter(l=>l.frequency>=3e7).sort((a,b)=>b.level-a.level).slice(0,12).map(l=>[l.frequency,`${n(l.frequency,'Hz')} · ${l.level.toFixed(0)} dBµV/m`]);
  const own={corriente:()=>select('frequency','Frecuencia',[['todas','Todas · valor eficaz'],['0','Continua'],...lines]),
   campo:()=>select('frequency','Frecuencia',[['todas','La más fuerte'],['0','Continua'],...lines])+`<div class="analysis-pair"><label>Altura (mm)<input name="height" value="${esc(form.height)}" autocomplete="off"></label>${select('side','Cara',[['top','De arriba'],['bottom','De abajo']])}</div>`,
   ondas:()=>select('wave','Frecuencia',waves.length?waves:[['','Se mide primero la emisión']])+select('range','Alcance',[['1','1 m'],['3','3 m'],['10','10 m'],['30','30 m']])+`<label class="cable-check"><input type="checkbox" name="animate" ${form.animate?'checked':''}><span>En movimiento</span></label>`,
   emision:()=>select('limit','Límite',Object.entries(LIMITS).map(([k,l])=>[k,l.name]))+`<label>Flanco más rápido (s)<input name="edge" value="${esc(form.edge)}" autocomplete="off"><small>El de las piezas reales: un flanco ideal irradiaría de más</small></label>`}[view]();
  this.formElement.innerHTML=`<div class="analysis-fields"><label>Ver<select name="view">${VIEWS.map(([v,t])=>option(v,t,view)).join('')}</select></label>${own}<p class="analysis-note">${HINTS[view]}</p>${board?`<p class="analysis-note board-about">${esc(board.name||'Placa')} · ${board.layers.length} capas · ${n(board.thickness,'mm')} · ${board.tracks.length} pistas</p>`:''}</div><div class="analysis-actions">${this.running?'<button type="button" data-board="cancel">Cancelar</button>':view==='emision'&&board?'<button type="button" class="analysis-run" data-board="measure">Medir emisión</button><button type="button" data-board="save">CSV</button>':board?'<button type="button" data-board="wires" title="Los cables del esquema vuelven a tomar la medida de sus pistas">Medidas a los cables</button><button type="button" data-board="pick" title="Lee otra vez la placa, por ejemplo después de cambiarla en KiCad">Actualizar…</button>':''}</div>`;
 }
 // ---- What there is to show ----
 /** The circuit changed, or it was simulated again. */
 refresh(){
  const board=this.board();this.offer?.(!!board||this.project().components.some(c=>c.padList));if(!this.visible())return;
  // Choosing a part or moving the drawing also draws again: only another circuit, another capture or another board matter here.
  const now=[this.revision(),this.result()?.series,board],same=this.seen&&now.every((v,i)=>v===this.seen[i]);if(same)return;const busy=performance.now()-(this.last||0)<(this.cost||0)*4+250;clearTimeout(this.soon);if(busy||this.loading){this.soon=setTimeout(()=>this.refresh(),400);return;}this.show();
 }
 message(text,action=''){this.stage.hidden=this.plotHost.hidden=this.facts.hidden=true;this.empty.hidden=false;this.empty.innerHTML=`<p>${esc(text)}</p>${action}`;}
 async show(){
  const turn=++this.turn,alive=()=>turn===this.turn,board=this.board();this.last=performance.now();this.seen=[this.revision(),this.result()?.series,board];
  if(!board){this.session.forget();this.fields();const kicad=this.project().components.some(c=>c.padList);this.message(kicad?'Este esquema de KiCad no tiene su placa.':'La placa viene con los proyectos de KiCad.',kicad?'<span>Con ella los cables toman la medida de sus pistas y se ve el campo que producen.</span><button type="button" class="dialog-action" data-board="pick">Elegir la placa…</button>':'<span>Abrí un esquema de KiCad desde Archivo: si tiene su .kicad_pcb al lado, se lee también.</span>');return;}
  try{
   this.loading=true;await this.load();if(!alive())return;this.cost=performance.now()-this.last;
   if(this.view==='emision'||this.view==='ondas'){if(!this.known.emission){const waves=this.view==='ondas',measure='<button type="button" class="dialog-action" data-board="measure">Medir emisión</button>';if(this.running)this.message('Midiendo la emisión…');else if(!this.known.capture)this.message('Simulá el circuito en el tiempo para saber qué irradia.');else if(waves&&this.stopped!==this.known.series)this.measure();else this.message(waves?'Medí la emisión para ver las ondas.':'Medí la emisión para ver el espectro.',waves?measure:'');return;}if(this.known.emission.still){this.message('Ninguna corriente cambia: este circuito no irradia.');return;}}
   if(this.view==='emision'){this.spectrum();return;}
   this.empty.hidden=true;this.plotHost.hidden=true;this.stage.hidden=false;await this[this.view](board,alive);if(alive())this.paint();
  }catch(error){if(alive()&&!/Se canceló/.test(error.message))this.message(error.message);}
  finally{if(alive())this.loading=false;}
 }
 /** Sends the thread what it needs of the last simulation, and keeps the chosen frequency if it is still there. */
 async load(){
  const before=this.known.capture,known=await this.session.load();if(known.capture===before&&this.drawn===known)return;this.drawn=known;
  if(!['todas','0'].includes(this.form.frequency)){const f=Number(this.form.frequency),same=known.capture?.lines.find(l=>Math.abs(l.frequency/f-1)<.01);this.form.frequency=same?String(same.frequency):'todas';}this.fields();
 }
 frequency(){const {frequency}=this.form,lines=this.known.capture?.lines||[];return frequency==='todas'?lines[0]?.frequency||0:Number(frequency);}
 fact(list){this.facts.hidden=!list.length;this.facts.innerHTML=list.map(([name,value])=>`<div><span>${esc(name)}</span><b>${value}</b></div>`).join('');}
 // ---- Each view ----
 async corriente(board,alive){
  const {capture}=this.known;this.picture=null;if(!capture){this.amounts=null;this.fact([['Simulación','Simulá el circuito para ver qué lleva cada pista']]);return;}
  const all=this.form.frequency==='todas',amounts=all?capture.heat:await this.link.ask('currents',{frequency:this.frequency()});if(!alive())return;this.amounts=amounts.tracks;this.holes=amounts.vias;
  this.load_=board.tracks.map((t,i)=>amounts.tracks[i]/trackLimit(t[4]*board.layers[t[5]].thickness));let most=0;this.load_.forEach((v,i)=>{if(v>this.load_[most])most=i;});this.peak=Math.max(1e-3,this.load_[most]||0);
  const t=board.tracks[most],over=capture.heat.over;this.fact(t&&amounts.tracks[most]>0?[...(all&&over.length?[[over.length===1?'⚠ Una pista lleva más de lo que admite':`⚠ ${over.length} pistas llevan más de lo que admiten`,`${esc(over[0].net)}: ${n(over[0].current,'A')} de ${n(over[0].limit,'A')}, con ${n(over[0].width/MIL,'mil')}`]]:[]),['La más exigida',`${esc(board.nets[t[6]]||'sin nombre')} · ${n(amounts.tracks[most],'A')} de ${n(amounts.tracks[most]/this.load_[most],'A')} (${percent(this.load_[most])})`]]:[['Corriente','Ninguna pista lleva corriente']]);
 }
 async field({area,...options},alive){
  const {wires,frame}=await this.link.ask('sources',options);if(!alive())return null;const {box,z,nx,ny}=area(frame);
  let map=await this.gpu.map(wires,{...box,z,nx,ny},options.frequency),size=[nx,ny];if(!alive())return null;
  // Without a graphics card that can, the thread does it with fewer points.
  if(!map){const k=Math.min(1,Math.sqrt(8000/(nx*ny)));size=[Math.max(8,Math.round(nx*k)),Math.max(8,Math.round(ny*k))];map=(await this.link.ask('map',{...options,box:Object.fromEntries(Object.entries(box).map(([key,v])=>[key,v*1e3])),nx:size[0],ny:size[1]})).map;if(!alive())return null;}
  return {map,nx:size[0],ny:size[1],box,wires:wires.count};
 }
 async campo(board,alive){
  if(!this.known.capture){this.picture=null;this.fact([['Simulación','Simulá el circuito para ver su campo']]);return;}
  let h;try{h=parseValue(this.form.height);}catch{h=NaN;}if(!(h>=.5&&h<=1000))throw Error('La altura va de 0.5 a 1000 mm.');
  const frequency=this.frequency(),view=this.form.side,z=(view==='bottom'?board.layers.at(-1).depth+h:board.layers[0].depth-h)*1e-3,area=()=>{const {x0,y0,x1,y1}=this.window(board),k=Math.min(2.4,520/this.canvas.clientWidth*1);const w=this.canvas.clientWidth||600,H=this.canvas.clientHeight||300;return {box:{x0:x0*1e-3,y0:y0*1e-3,x1:x1*1e-3,y1:y1*1e-3},z,nx:Math.max(32,Math.round(w*Math.min(1,k))),ny:Math.max(24,Math.round(H*Math.min(1,k)))};},picture=await this.field({frequency,view,h,area},alive);if(!picture)return;
  const {map,nx,ny}=picture,size=new Float32Array(nx*ny);let most=0,at=0;for(let i=0;i<size.length;i++){size[i]=strength(map.subarray(i*6,i*6+6))*VACUUM;if(size[i]>most){most=size[i];at=i;}}
  const {box}=picture,wide=(box.x1-box.x0)*1e3/nx,tall=(box.y1-box.y0)*1e3/ny,share=await this.link.ask('share',this.probe?{...this.probe,h,frequency,view}:{x:box.x0*1e3+wide*(at%nx+.5),y:box.y0*1e3+tall*(Math.floor(at/nx)+.5),h,frequency,view,near:[wide,tall]});if(!alive())return;const {x,y}=share;
  this.picture={...picture,size,most,unit:'T',mark:{x,y}};const who=share.from.filter(s=>Math.abs(s.share)>.02).slice(0,4).map(s=>`${s.part?`<button type="button" class="board-part" data-part="${esc(s.part)}">${esc(s.name)}</button>`:esc(s.name)} ${Math.round(100*s.share)} %`).join(' · ');
  this.fact([[frequency?'Frecuencia':'Corriente continua',n(frequency||0,'Hz')],[this.probe?'En el punto marcado':'Donde es mayor',`${n(share.field,'T')} · x ${x.toFixed(1)}, y ${y.toFixed(1)} mm`],['Lo producen',who||'—']]);
 }
 async ondas(board,alive){
  const lines=this.known.emission.lines,frequency=Number(this.form.wave)||[...lines].filter(l=>l.frequency>=3e7).sort((a,b)=>b.level-a.level)[0]?.frequency||lines.at(-1)?.frequency,line=lines.find(l=>l.frequency===frequency)||lines[0],R=Number(this.form.range);if(!line)throw Error('No hay nada que irradie en esa banda.');this.form.wave=String(line.frequency);this.fields();
  const area=frame=>{const w=this.canvas.clientWidth||600,H=this.canvas.clientHeight||300,k=2*R/Math.min(w,H)/(this.zoom?.k||1),cx=this.zoom?this.zoom.x*1e-3:(frame.x0+frame.x1)/2e3,cy=this.zoom?this.zoom.y*1e-3:(frame.y0+frame.y1)/2e3,f=Math.min(1,480/w);this.home={x:(frame.x0+frame.x1)/2,y:(frame.y0+frame.y1)/2};return {box:{x0:cx-k*w/2,y0:cy-k*H/2,x1:cx+k*w/2,y1:cy+k*H/2},z:board.layers[0].depth*1e-3,nx:Math.round(w*f),ny:Math.round(H*f)};},picture=await this.field({frequency:line.frequency,view:'far',h:0,fine:true,window:line.from,edge:this.edge(),area},alive);if(!picture)return;
  // Times the distance, a wave that spreads keeps its height; of its three directions, the one with the most of it.
  const {map,nx,ny,box}=picture,re=new Float32Array(nx*ny),im=new Float32Array(nx*ny),power=[0,0,0],cx=this.home.x*1e-3,cy=this.home.y*1e-3;for(let i=0;i<nx*ny;i++){const x=box.x0+(box.x1-box.x0)*(i%nx+.5)/nx-cx,y=box.y0+(box.y1-box.y0)*(Math.floor(i/nx)+.5)/ny-cy,r=Math.hypot(x,y);if(r>R*.3)for(let c=0;c<3;c++)power[c]+=(map[i*6+2*c]**2+map[i*6+2*c+1]**2)*r*r;}
  const c=power.indexOf(Math.max(...power)),far=[];for(let i=0;i<nx*ny;i++){const x=box.x0+(box.x1-box.x0)*(i%nx+.5)/nx-cx,y=box.y0+(box.y1-box.y0)*(Math.floor(i/nx)+.5)/ny-cy,r=Math.hypot(x,y);re[i]=map[i*6+2*c]*r;im[i]=map[i*6+2*c+1]*r;if(r>R*.3)far.push(Math.hypot(re[i],im[i]));}
  far.sort((a,b)=>a-b);this.picture={...picture,wave:{re,im},most:(far[Math.floor(far.length*.98)]||1e-30)*1.1,unit:'wave'};const long=LIGHT/line.frequency;
  this.fact([['Frecuencia',n(line.frequency,'Hz')],['Largo de onda',n(long,'m')],['Lo más fuerte a '+this.known.emission.rule.distance+' m',`${line.level.toFixed(1)} dBµV/m${line.over===null?'':line.over>0?` · ⚠ ${line.over.toFixed(1)} dB sobre el límite`:` · ${(-line.over).toFixed(1)} dB por debajo`}`]]);
 }
 edge(){try{const v=parseValue(this.form.edge);if(v>=0&&v<1)return v;}catch{}throw Error('El flanco va de 0 a 1 s, como 5n.');}
 async measure(){
  if(this.running||!this.known.capture){if(!this.running)this.message('Simulá el circuito en el tiempo para saber qué irradia.');return;}
  const watched=()=>this.view==='emision'||this.view==='ondas';this.stopped=null;try{
   const estimate=new ProgressEstimate(),asked=()=>this.form.limit+' '+this.form.edge;let now;this.edge();this.running=true;this.fields();this.message('Midiendo la emisión…');
   // Another limit chosen in the meantime only needs what was already heard.
   do{now=asked();await this.session.emission({limit:this.form.limit,edge:this.edge(),progress:p=>{estimate.add(p,performance.now());const left=remainingText(estimate.remaining());if(watched())this.message(`Midiendo la emisión · ${Math.floor(100*p)} %${left?' · '+left:''}`);}});}while(now!==asked());this.form.wave='';
  }catch(error){if(/Se canceló/.test(error.message))return;this.running=false;this.fields();if(watched())this.message(error.message);return;}
  this.running=false;this.fields();if(watched())this.show();
 }
 /** Whoever stops a measurement does not want it to begin again by itself, at least until there is another capture. */
 cancel(){this.stopped=this.result()?.series;this.link.close();this.session.forget();this.running=false;this.fields();this.show();}
 spectrum(){
  const e=this.known.emission,{lines,rule,worst}=e;this.stage.hidden=this.empty.hidden=true;this.plotHost.hidden=false;const edges=rule.bands.flatMap(([a,b,v])=>[[a,v],[Math.min(b,Math.max(e.most,a)),v]]).filter(([f])=>f<=Math.max(e.most,3e7));
  this.plot.setData({x:{label:'Frecuencia',unit:'Hz',scale:'log'},panels:[{label:`Campo eléctrico a ${rule.distance} m`,unit:'dBµV/m',traces:[{name:'Emisión',x:lines.map(l=>l.frequency),y:lines.map(l=>l.level),stems:true},...(edges.length>1?[{name:rule.name,x:edges.map(p=>p[0]),y:edges.map(p=>p[1])}]:[])]}]});
  const who=(worst?.through||[]).filter(t=>t.current>worst.through[0].current*.1).slice(0,4).map(t=>`${t.part?`<button type="button" class="board-part" data-part="${esc(t.part)}">${esc(t.name)}</button>`:esc(t.name)} ${n(t.current,'A')}`).join(' · ');
  this.fact(worst?[[worst.over>0?'⚠ Pasa el límite':'Lo más cerca del límite',`${worst.over>0?worst.over.toFixed(1)+' dB por encima':(-worst.over).toFixed(1)+' dB por debajo'}, a ${n(worst.frequency,'Hz')}`],['Esa corriente pasa por',who],['Medido',`${n(e.duration,'s')} en ${e.steps} pasos, hasta ${n(e.most,'Hz')}`]]:[['Medido',`Hasta ${n(e.most,'Hz')}: por debajo de los 30 MHz donde empiezan los límites`]]);
 }
 save(){const e=this.known.emission;if(!e?.lines){this.notify('Primero medí la emisión.');return;}this.download(resultCSV({x:{label:'Frecuencia',unit:'Hz'},panels:[{label:'Emisión',unit:'dBµV/m',traces:[{name:'Emisión',x:e.lines.map(l=>l.frequency),y:e.lines.map(l=>l.level)}]}]}),'emision.csv','text/csv');}
 // ---- Another board, and its measures again ----
 async pick(){
  const here=this.session.place(),file=await this.choose();if(!file)return;
  try{this.message('Leyendo la placa…');const {board,wires,report}=await this.session.take(file,{here});this.put(board);this.session.forget();if(wires)this.apply(wires);for(const line of boardNotes(report))this.log(line);this.notify(report.wires?`Placa leída: ${report.wires===1?'un cable':report.wires+' cables'} con las medidas de su pista.`:report.cleared?`Placa leída: ${report.cleared===1?'un cable volvió a ser ideal':report.cleared+' cables volvieron a ser ideales'}.`:'Placa leída.');}catch(error){this.notify('No se pudo leer la placa: '+error.message);}
  this.show();
 }
 async wires(){try{const {wires,report}=await this.session.take();if(wires)this.apply(wires);const notes=boardNotes(report);for(const line of notes)this.log(line);this.notify(notes[0].split('. ')[0]+'.');}catch(error){this.notify(error.message);}}
 // ---- The drawing ----
 /** The part of the board that is on the screen, in millimetres. */
 window(board){
  const w=this.canvas.clientWidth||600,h=this.canvas.clientHeight||300;let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;const take=(x,y)=>{x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);};
  if(board.outline.length)for(const [a,b,c,d]of board.outline){take(a,b);take(c,d);}else for(const p of board.pads)take(p.x,p.y);if(!(x1>x0))take(0,0),take(100,80);
  const k=Math.min(w/((x1-x0)*1.12),h/((y1-y0)*1.12))*(this.zoom?.k||1),room=(w-(x1-x0)*k)/2,aside=Math.max(0,Math.min(room-10,212-room)),cx=this.zoom?.x??(x0+x1)/2-aside/k,cy=this.zoom?.y??(y0+y1)/2; // to one side when the scale would cover it
  this.place={k,cx,cy,w,h};return {x0:cx-w/2/k,y0:cy-h/2/k,x1:cx+w/2/k,y1:cy+h/2/k};
 }
 under(x,y){const {k,cx,cy,w,h}=this.place;return [cx+(x-w/2)/k,cy+(y-h/2)/k];}
 paint(){
  const board=this.board();if(!board||this.stage.hidden)return;cancelAnimationFrame(this.frame);const {canvas}=this,ratio=Math.min(2,devicePixelRatio||1),w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
  if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);}
  const ctx=canvas.getContext('2d');ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);const waves=this.view==='ondas';
  if(waves){if(!this.picture)return;const {box}=this.picture,k=w/(box.x1-box.x0)*1e-3;this.place={k,cx:(box.x0+box.x1)*500,cy:(box.y0+box.y1)*500,w,h};}else this.window(board);
  if(this.picture)this.shade(ctx,w,h);this.copper(ctx,board,waves);this.legend();
  if(waves&&this.form.animate&&this.visible()&&!matchMedia('(prefers-reduced-motion: reduce)').matches)this.frame=requestAnimationFrame(()=>this.paint());
 }
 /** The colours of the field. */
 shade(ctx,w,h){
  const p=this.picture,{nx,ny,box}=p,image=p.image||=new ImageData(nx,ny),data=image.data,{dark:isDark,surface}=this.look(),colours=p.wave?signed(isDark):ramp(isDark,surface),still=!p.wave;
  if(!still||p.theme!==isDark){p.theme=isDark;const turn=p.wave?(this.form.animate?performance.now()/1000*Math.PI:0):0,c=Math.cos(turn),s=Math.sin(turn);for(let i=0;i<nx*ny;i++){const v=p.wave?.5+.5*Math.max(-1,Math.min(1,(p.wave.re[i]*c-p.wave.im[i]*s)/p.most)):Math.sqrt(p.size[i]/p.most),k=Math.max(0,Math.min(255,Math.round(v*255)))*3;data[4*i]=colours[k];data[4*i+1]=colours[k+1];data[4*i+2]=colours[k+2];data[4*i+3]=255;}
   p.sheet||=Object.assign(document.createElement('canvas'),{width:nx,height:ny});p.sheet.getContext('2d').putImageData(image,0,0);}
  const {k,cx,cy}=this.place,x=w/2+(box.x0*1e3-cx)*k,y=h/2+(box.y0*1e3-cy)*k;ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(p.sheet,x,y,(box.x1-box.x0)*1e3*k,(box.y1-box.y0)*1e3*k);
 }
 copper(ctx,board,small){
  const {k,cx,cy,w,h}=this.place,{dark:isDark,surface,ink,muted,font}=this.look(),faint=this.view!=='corriente',colours=COPPER[isDark?'dark':'light'],order=board.layers.map((_,i)=>i).reverse();
  ctx.save();ctx.translate(w/2-cx*k,h/2-cy*k);ctx.scale(k,k);ctx.lineCap='round';ctx.lineJoin='round';
  if(board.outline.length){ctx.beginPath();for(const [a,b,c,d]of board.outline){ctx.moveTo(a,b);ctx.lineTo(c,d);}ctx.strokeStyle=ink;ctx.globalAlpha=.75;ctx.lineWidth=1.2/k;ctx.stroke();}
  if(small){ctx.restore();return;}
  const field=!!this.picture,known=this.view==='corriente'&&this.amounts;
  for(const layer of order){
   ctx.globalAlpha=field?.1:.09;ctx.fillStyle=colours[layer%6];ctx.beginPath();for(const z of board.zones)if(z.layer===layer&&z.points.length>2){z.points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();}ctx.fill('evenodd');
   const widths=new Map();board.tracks.forEach((t,i)=>{if(t[5]!==layer||known&&this.amounts[i]>0)return;if(!widths.has(t[4]))widths.set(t[4],[]);widths.get(t[4]).push(t);});ctx.strokeStyle=faint&&field?ink:colours[layer%6];ctx.globalAlpha=field?.22:known?.22:.55;for(const [size,list]of widths){ctx.beginPath();for(const t of list){ctx.moveTo(t[0],t[1]);ctx.lineTo(t[2],t[3]);}ctx.lineWidth=Math.max(size,.7/k);ctx.stroke();}
  }
  if(known){
   // What carries current goes on top, from the least to the most demanded.
   const map=ramp(isDark,surface),list=[...this.amounts.keys()].filter(i=>this.amounts[i]>0).sort((a,b)=>this.load_[a]-this.load_[b]);ctx.globalAlpha=1;for(const i of list){const t=board.tracks[i],v=this.load_[i],c=Math.round(255*(.12+.88*Math.min(1,v)))*3;ctx.strokeStyle=v>1?'#dc3c3d':`rgb(${map[c]},${map[c+1]},${map[c+2]})`;ctx.lineWidth=Math.max(t[4],1.5/k);ctx.beginPath();ctx.moveTo(t[0],t[1]);ctx.lineTo(t[2],t[3]);ctx.stroke();}
  }
  ctx.globalAlpha=field?.35:.7;ctx.fillStyle=faint&&field?ink:muted;for(const p of board.pads){ctx.save();ctx.translate(p.x,p.y);ctx.rotate(-p.angle*Math.PI/180);ctx.beginPath();if(p.round)ctx.roundRect(-p.w/2,-p.h/2,p.w,p.h,Math.min(p.w,p.h)/2);else ctx.rect(-p.w/2,-p.h/2,p.w,p.h);ctx.fill();ctx.restore();}
  ctx.beginPath();for(const [x,y,size]of board.vias){ctx.moveTo(x+size/2,y);ctx.arc(x,y,size/2,0,7);}ctx.fill();ctx.restore();
  // The names of the parts that are simulated, where they fit.
  const parts=new Set(this.known.parts||[]),taken=[];ctx.font='600 10.5px '+font;ctx.textAlign='center';ctx.textBaseline='middle';for(const p of board.parts||[]){const ref=String(p[0]).replace(/[^A-Za-z0-9_]/g,'_');if(![...parts].some(q=>q===ref||q.startsWith(ref)&&/^[A-Z]$/.test(q.slice(ref.length))))continue;const own=board.pads.filter(q=>q.ref===p[0]),x=w/2+((own.length?own.reduce((s,q)=>s+q.x,0)/own.length:p[1])-cx)*k,y=h/2+((own.length?own.reduce((s,q)=>s+q.y,0)/own.length:p[2])-cy)*k,half=ctx.measureText(p[0]).width/2+3;if(taken.some(([a,b,c])=>Math.abs(a-x)<c+half&&Math.abs(b-y)<13))continue;taken.push([x,y,half]);ctx.globalAlpha=1;ctx.lineWidth=3;ctx.lineJoin='round';ctx.strokeStyle=surface;ctx.strokeText(p[0],x,y);ctx.fillStyle=ink;ctx.fillText(p[0],x,y);}
  const mark=this.view==='campo'&&this.picture?.mark;if(mark){const x=w/2+(mark.x-cx)*k,y=h/2+(mark.y-cy)*k;ctx.globalAlpha=1;for(const [size,colour]of [[4,surface],[1.6,ink]]){ctx.lineWidth=size;ctx.strokeStyle=colour;ctx.beginPath();ctx.arc(x,y,7,0,7);ctx.moveTo(x-12,y);ctx.lineTo(x-4,y);ctx.moveTo(x+4,y);ctx.lineTo(x+12,y);ctx.moveTo(x,y-12);ctx.lineTo(x,y-4);ctx.moveTo(x,y+4);ctx.lineTo(x,y+12);ctx.stroke();}}
 }
 legend(){
  const {dark:isDark,surface}=this.look(),p=this.picture,colours=this.view==='ondas'?signed(isDark):ramp(isDark,surface),bar=`linear-gradient(to right,${Array.from({length:9},(_,i)=>{const c=Math.round(i*255/8)*3;return `rgb(${colours[c]},${colours[c+1]},${colours[c+2]})`;}).join(',')})`,text=this.view==='corriente'?this.amounts?['0','de lo que admite','100 %']:null:p?p.unit==='T'?['0',n(p.most/4,'T'),n(p.most,'T')]:['−','campo × distancia','+']:null,key=JSON.stringify([text,isDark,this.view]);
  if(this.scaleKey===key)return;this.scaleKey=key;this.scale.hidden=!text;if(text)this.scale.innerHTML=`<i style="background:${bar}"></i><div><span>${esc(text[0])}</span><span>${esc(text[1])}</span><span>${esc(text[2])}</span></div>${this.view==='corriente'&&this.peak>1?'<div class="board-over"><b></b>Pasa de lo que admite</div>':''}`;
 }
 hover(x,y){
  const board=this.board();if(!board||!this.place)return;const [u,v]=this.under(x,y);let text='';
  if(this.view==='corriente'){let best=null;board.tracks.forEach((t,i)=>{const dx=t[2]-t[0],dy=t[3]-t[1],l=dx*dx+dy*dy,s=l?Math.max(0,Math.min(1,((u-t[0])*dx+(v-t[1])*dy)/l)):0,d=Math.hypot(t[0]+s*dx-u,t[1]+s*dy-v)-t[4]/2;if(d<3/this.place.k&&(!best||(this.amounts?.[i]||0)>(this.amounts?.[best.i]||0)||d<best.d&&!this.amounts))best={i,d,t};});if(best){const {t,i}=best,limit=trackLimit(t[4]*board.layers[t[5]].thickness);text=`<strong>${esc(board.nets[t[6]]||'sin nombre')}</strong><div class="plot-tip-row"><span>${esc(board.layers[t[5]].name)} · ${n(t[4]/MIL,'mil')}</span></div><div class="plot-tip-row"><span>Lleva</span><b>${this.amounts?n(this.amounts[i],'A'):'—'}</b></div><div class="plot-tip-row"><span>Admite</span><b>${n(limit,'A')}</b></div>`;}}
  else if(this.picture){const {box,nx,ny,size,wave}=this.picture,i=Math.floor((u*1e-3-box.x0)/(box.x1-box.x0)*nx),j=Math.floor((v*1e-3-box.y0)/(box.y1-box.y0)*ny);if(i>=0&&j>=0&&i<nx&&j<ny){if(size)text=`<strong>${n(size[j*nx+i],'T')}</strong><div class="plot-tip-row"><span>x ${u.toFixed(1)}, y ${v.toFixed(1)} mm</span></div>`;else{const r=Math.hypot(u-this.home.x,v-this.home.y)*1e-3,H=strength(this.picture.map.subarray((j*nx+i)*6,(j*nx+i)*6+6));if(r>.02)text=`<strong>${n(r,'m')}</strong><div class="plot-tip-row"><span>Campo</span><b>${decibels(H*ETA).toFixed(0)} dBµV/m</b></div>`;}}}
  this.tip.hidden=!text;if(!text)return;this.tip.innerHTML=text;const flip=x>this.place.w*.6;this.tip.style.left=flip?'':(x+14)+'px';this.tip.style.right=flip?(this.place.w-x+14)+'px':'';this.tip.style.top=Math.max(4,Math.min(this.place.h-70,y-10))+'px';
 }
}
