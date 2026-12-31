import {icon} from './icons.mjs';
import {guides} from './guides.mjs';
import {topicList} from './help.mjs';
import {topics} from './help-topics.mjs';
import {changeable} from './timed-run.mjs';
import {materialPages} from './materials.mjs';
// Editor layer on top of the schematic: group selection, context menu, command
// palette, live probes, voltage colouring and rule checks. It talks to the app
// only through the `api` object, and listens in the capture phase so the base
// single-item editor keeps working whenever a group is not involved.
import {catalog,byType,format} from './catalog.mjs';
import {allExamples,openExample} from './examples-ui.mjs';
import {netView,resultView,signalChoice} from './net-ui.mjs';
import {searchable} from './library-ui.mjs';
import {designReview} from './design-rules.mjs';
import {allItems,alignItems,copyItems,distributeItems,itemsInBox,mirrorGroup,normalizeBox,pasteItems,removeItems,renumber,rotateGroup,translate} from './selection.mjs';
import {applyPart,partsFor} from './parts.mjs';
import {importNetlist} from './spice-import.mjs';
import {netlist,leftOut} from './spice-export.mjs';
import {GRID} from './geometry.mjs';
import {followVariables} from './variables.mjs';
import {validateProperty} from './project.mjs';
import {isBlock,outerId} from './blocks.mjs';

const $=id=>document.getElementById(id);
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const SVG='http://www.w3.org/2000/svg';
// Numerical residue around a zero crossing should not read as a measurement.
const reading=(value,unit,floor=1e-9)=>format(Math.abs(value)<floor?0:value,unit);
const inField=e=>!!e.target?.matches?.('input,select,textarea,[contenteditable="true"]');
const stop=e=>{e.preventDefault();e.stopImmediatePropagation();};


export function rankCommands(items,query,limit=40){
 const tokens=searchable(query).trim().split(/\s+/).filter(Boolean);
 if(!tokens.length)return items.filter(i=>i.group==='Acciones').slice(0,limit);
 const order={'En el circuito':0,'Acciones':1,'Componentes':2,'Ejemplos':3,'Ayuda':4},scored=[];
 for(const item of items){
  const text=searchable(item.label+' '+(item.keywords||''));
  if(!tokens.every(t=>text.includes(t)))continue;
  const label=searchable(item.label).replace(/^colocar /,'');
  scored.push({item,group:order[item.group]??3,match:label.startsWith(tokens[0])?0:label.includes(' '+tokens[0])?1:2});
 }
 // Groups stay contiguous so each heading appears once.
 return scored.sort((a,b)=>a.group-b.group||a.match-b.match).slice(0,limit).map(s=>s.item);
}

// Falstad's convention: green above the reference, red below, neutral at zero.
export function voltageColor(voltage,scale){
 if(!(scale>0))return null;
 const t=Math.max(-1,Math.min(1,voltage/scale)),amount=Math.round(Math.sqrt(Math.abs(t))*100);
 if(amount<4)return null;
 return `color-mix(in srgb,${t>0?'var(--volt-positive)':'var(--volt-negative)'} ${amount}%,var(--volt-neutral))`;
}

export class Studio{
 constructor(api){
  this.api=api;this.group=new Set();this.clip=null;this.gesture=null;this.lastPoint=null;this.tipFrame=0;this.scales=new WeakMap();
  this.voltageColors=(()=>{try{return localStorage.getItem('circuitlab-voltage-colors')!=='false';}catch{return true;}})();
  this.layer=document.createElementNS(SVG,'g');this.layer.id='studio-layer';this.layer.setAttribute('pointer-events','none');$('world').append(this.layer);
  this.tip=document.createElement('div');this.tip.id='probe-tip';this.tip.hidden=true;$('canvas-wrap').append(this.tip);
  this.menu=document.createElement('div');this.menu.id='context-menu';this.menu.hidden=true;this.menu.setAttribute('role','menu');document.body.append(this.menu);
  this.empty=document.createElement('div');this.empty.id='empty-state';this.empty.hidden=true;$('canvas-wrap').append(this.empty);
  this.buildPalette();this.bindPointer();this.bindKeyboard();this.bindButtons();this.bindLibraryDrag();this.bindEmptyState();
  const toggle=$('voltage-colors-toggle');if(toggle){toggle.checked=this.voltageColors;toggle.onchange=()=>this.setVoltageColors(toggle.checked);}
  this.history=[];this.buildCategorySelect();this.bindParts();
  $('mirror-btn').onclick=()=>this.mirrorSelection();
 }
 buildCategorySelect(){
  const select=document.createElement('select');select.id='category-select';select.setAttribute('aria-label','Categoría');
  select.innerHTML=[...new Set(catalog.map(c=>c.category))].map(name=>`<option value="${esc(name)}">${esc(name)} (${catalog.filter(c=>c.category===name).length})</option>`).join('');
  select.value=this.api.category();select.onchange=()=>this.api.setCategory(select.value);
  const filters=document.querySelector('.library-filters');filters.append(select);
 }
 // The part selector is added to the inspector here, so the generic property
 // form stays unaware of commercial models.
 bindParts(){
  $('properties').addEventListener('change',e=>{
   if(!e.target.matches?.('[data-part]'))return;
   e.stopImmediatePropagation();
   const id=this.api.selected(),project=this.api.project(),next=project.components.map(c=>c.id===id?applyPart(c,e.target.value):c);
   this.api.snapshot();this.api.replace({...project,components:next});this.api.changed();
  },true);
 }
 decorateInspector(){
  const host=$('properties'),c=this.api.project().components.find(item=>item.id===this.api.selected()),parts=c?partsFor(c.type):[];
  host.querySelector('.part-field')?.remove();
  if(!parts.length||!host.querySelector('.property-tabs'))return;
  const label=document.createElement('label');label.className='part-field';
  label.innerHTML=`Modelo<select data-part aria-label="Modelo comercial"><option value="">Genérico</option>${parts.map(p=>`<option value="${esc(p.part)}" ${p.part===c.part?'selected':''}>${esc(p.title||p.part)}</option>`).join('')}</select>`;
  host.querySelector('.property-tabs').before(label);
 }
 // ---- selection ----
 idle(){return this.api.tool()==='select'&&!this.api.busy();}
 setGroup(ids){
  this.group=new Set(ids);
  if(this.group.size===1){const [only]=this.group;this.group.clear();this.api.select(only);}
  else if(this.group.size>1)this.api.select(null);
  this.api.render();
 }
 clearGroup(){if(this.group.size){this.group.clear();this.drawSelection();this.api.render();}}
 items(){return this.group.size?new Set(this.group):this.api.selected()?new Set([this.api.selected()]):new Set();}
 apply(next,ids=this.group){this.api.snapshot();this.api.replace(next);this.group=new Set(ids);if(this.group.size===1){const [only]=this.group;this.group.clear();this.api.select(only);}this.api.changed();}
 removeSelection(){const ids=this.items();if(!ids.size)return;const next=removeItems(this.api.project(),ids);this.api.select(null);this.apply(next,[]);}
 rotateSelection(){try{this.apply(rotateGroup(this.api.project(),this.group));}catch(error){this.api.toast(error.message);}}
 mirrorSelection(){const ids=this.items();if(!ids.size)return this.api.toast('Seleccioná un componente para espejarlo.');try{this.apply(mirrorGroup(this.api.project(),ids),this.group.size?this.group:[]);}catch(error){this.api.toast(error.message);}}
 alignSelection(mode){try{this.apply(mode==='x'||mode==='y'?distributeItems(this.api.project(),this.group,mode):alignItems(this.api.project(),this.group,mode));}catch(error){this.api.toast(error.message);}}
 copySelection(){const ids=this.items();if(!ids.size)return false;this.clip=copyItems(this.api.project(),ids);const paste=$('paste-btn');if(paste)paste.disabled=false;this.api.toast(ids.size+' elementos copiados · Ctrl+V para pegar');return true;}
 pasteSelection(at=null){if(!this.clip)return;const {project,ids}=pasteItems(this.api.project(),this.clip,at),here=new Set(ids);for(const c of project.components)if(here.has(c.id))followVariables(project,c,validateProperty);this.apply(project,ids);}
 duplicateSelection(){if(this.copySelectionQuietly())this.pasteSelection();}
 copySelectionQuietly(){const ids=this.items();if(!ids.size)return false;this.clip=copyItems(this.api.project(),ids);const paste=$('paste-btn');if(paste)paste.disabled=false;return true;}
 nudge(dx,dy){const ids=this.items();if(!ids.size)return;try{this.apply(translate(this.api.project(),ids,dx,dy),this.group.size?this.group:[]);}catch(error){this.api.toast(error.message);}}
 // ---- pointer ----
 bindPointer(){
  const wrap=$('canvas-wrap');
  wrap.addEventListener('pointerdown',e=>this.onPointerDown(e),true);
  window.addEventListener('pointermove',e=>this.onPointerMove(e));
  window.addEventListener('pointerup',e=>this.onPointerUp(e));
  $('schematic').addEventListener('pointermove',e=>{this.lastPoint=this.api.toWorld(e);this.hover={x:e.clientX,y:e.clientY};this.queueTip(e);});
  $('schematic').addEventListener('pointerleave',()=>{this.hover=null;this.tip.hidden=true;});
  $('schematic').addEventListener('contextmenu',e=>{e.preventDefault();this.openMenu(e);});
  document.addEventListener('pointerdown',e=>{if(!this.menu.hidden&&!this.menu.contains(e.target))this.closeMenu();});
  this.menu.addEventListener('click',e=>{const b=e.target.closest('[data-menu]');if(!b)return;const action=this.menuActions[Number(b.dataset.menu)];this.closeMenu();action?.run();});
 }
 onPointerDown(e){
  if(e.button!==0||e.pointerType==='touch'||!this.idle()||!e.target.closest?.('#schematic')||e.altKey)return;
  const t=e.target,pin=t.closest('[data-pin]'),knob=t.closest('[data-knob],[data-label],[data-contact]'),item=t.closest('[data-id]')||t.closest('[data-wire]'),id=item?.dataset.id||item?.dataset.wire;
  if(pin||knob){if(!e.shiftKey)this.clearGroup();return;}
  if(e.shiftKey&&id){
   stop(e);const next=new Set(this.group);
   if(!next.size&&this.api.selected())next.add(this.api.selected());
   if(next.has(id))next.delete(id);else next.add(id);
   this.setGroup(next);return;
  }
  if(id&&this.group.has(id)){
   stop(e);
   this.gesture={type:'move',start:this.api.toWorld(e),base:this.api.project(),original:JSON.stringify(this.api.project()),dx:0,dy:0};
   return;
  }
  if(id){this.clearGroup();return;}
  stop(e);
  this.gesture={type:'box',start:this.api.toWorld(e),moved:false,additive:e.shiftKey};
 }
 onPointerMove(e){
  const g=this.gesture;if(!g)return;
  const p=this.api.toWorld(e);
  if(g.type==='box'){
   g.moved=g.moved||Math.hypot(p.x-g.start.x,p.y-g.start.y)>4;
   g.end=p;this.drawBox(g);
  }else if(g.type==='move'){
   const dx=Math.round((p.x-g.start.x)/GRID)*GRID,dy=Math.round((p.y-g.start.y)/GRID)*GRID;
   if(dx===g.dx&&dy===g.dy)return;
   try{this.api.replaceLive(translate(g.base,this.group,dx,dy));g.dx=dx;g.dy=dy;}catch{/* keep the last valid routing while dragging */}
  }
 }
 onPointerUp(e){
  const g=this.gesture;if(!g)return;this.gesture=null;this.layer.querySelector('.marquee')?.remove();
  if(g.type==='box'){
   if(!g.moved){this.api.clickBackground();this.clearGroup();return;}
   const ids=itemsInBox(this.api.project(),normalizeBox(g.start,g.end),{crossing:g.end.x<g.start.x});
   this.setGroup(ids);
  }else if(g.dx||g.dy){this.api.snapshot(g.original);this.api.changed();}
 }
 drawBox(g){
  let box=this.layer.querySelector('.marquee');
  if(!box){box=document.createElementNS(SVG,'rect');box.setAttribute('class','marquee');this.layer.append(box);}
  const b=normalizeBox(g.start,g.end);
  box.classList.toggle('crossing',g.end.x<g.start.x);
  for(const [k,v]of [['x',b.x],['y',b.y],['width',b.w],['height',b.h]])box.setAttribute(k,v);
 }
 drawSelection(){
  for(const el of this.layer.querySelectorAll('.group-mark'))el.remove();
  document.querySelectorAll('.multi-selected').forEach(el=>el.classList.remove('multi-selected'));
  for(const id of this.group){
   const el=document.querySelector(`#component-layer [data-id="${CSS.escape(id)}"],#wire-layer [data-wire="${CSS.escape(id)}"]`);
   el?.classList.add('multi-selected');
  }
 }
 /** What is not in the circuit any more, because it was undone or another one was opened, is not selected either. */
 keepGroup(){
  if(!this.group.size)return;const {components,wires}=this.api.project(),here=new Set([...components,...wires].map(item=>item.id));
  for(const id of this.group)if(!here.has(id))this.group.delete(id);if(this.group.size<2)this.group.clear();
 }
 // ---- rendering hook ----
 afterRender(){
  this.keepGroup();
  this.drawSelection();this.paintVoltages();this.renderGroupInspector();this.decorateInspector();this.refreshTip();this.scheduleProblems();
  const select=$('category-select');if(select)select.value=this.api.category();
  const project=this.api.project();
  this.empty.hidden=project.components.length>0||project.wires.length>0||!!this.guide?.open();if(this.welcomeCard&&project.id!==this.welcomeCard.dataset.project)this.closeWelcome();
  const chip=$('engine-chip');if(chip)chip.textContent=this.api.engineLabel();
 }
 renderGroupInspector(){
  if(this.group.size<2)return;
  const project=this.api.project(),count=project.components.filter(c=>this.group.has(c.id)).length,wires=this.group.size-count;
  $('properties').innerHTML=`<div class="group-panel"><div class="selected-card"><div><strong>${this.group.size} elementos</strong><span>${count} componentes · ${wires} cables</span></div></div><div class="align-grid" aria-label="Alinear">${[['left','alignLeft','Alinear a la izquierda'],['center','alignCenter','Centrar en horizontal'],['right','alignRight','Alinear a la derecha'],['top','alignTop','Alinear arriba'],['middle','alignMiddle','Centrar en vertical'],['bottom','alignBottom','Alinear abajo']].map(([mode,name,title])=>`<button data-align="${mode}" title="${title}" aria-label="${title}">${icon(name)}</button>`).join('')}</div><div class="group-actions"><button class="dialog-action" data-align="x">Distribuir ↔</button><button class="dialog-action" data-align="y">Distribuir ↕</button><button class="dialog-action" data-group="rotate">Rotar 90°</button><button class="dialog-action" data-group="mirror">Espejar</button><button class="dialog-action" data-group="duplicate">Duplicar</button><button class="dialog-action" data-group="delete">Eliminar</button><button class="dialog-action wide" data-group="block">Convertir en bloque…</button></div></div>`;
  // Its buttons are of this drawing and go away with it: the panel keeps what it does with a single element.
  $('properties').querySelector('.group-panel').addEventListener('click',e=>{const b=e.target.closest('[data-group],[data-align]');if(!b)return;e.stopPropagation();if(b.dataset.align)return this.alignSelection(b.dataset.align);const action=b.dataset.group;if(action==='rotate')this.rotateSelection();if(action==='mirror')this.mirrorSelection();if(action==='duplicate')this.duplicateSelection();if(action==='delete')this.removeSelection();if(action==='block')globalThis.circuitlabBlocks?.ask();});
 }
 setVoltageColors(enabled){this.voltageColors=enabled;try{localStorage.setItem('circuitlab-voltage-colors',String(enabled));}catch{}const toggle=$('voltage-colors-toggle');if(toggle)toggle.checked=enabled;this.api.render();}
 voltageScale(result){
  const cached=this.scales.get(result);if(cached)return cached;
  let scale=0;const rows=result.series,step=Math.max(1,Math.floor(rows.length/200));
  for(let i=0;i<rows.length;i+=step)for(const v of rows[i].nodes||[])if(Math.abs(v)>scale)scale=Math.abs(v);
  this.scales.set(result,scale);return scale;
 }
 paintVoltages(){
  const result=this.api.result(),paths=document.querySelectorAll('#wire-layer .wire');
  if(!this.voltageColors||!result?.series?.length){for(const p of paths)p.style.stroke='';return;}
  const view=resultView(this.api.project(),result),row=result.series.at(-1),scale=this.voltageScale(result);
  for(const path of paths){
   if(path.classList.contains('overloaded')||path.classList.contains('selected')){path.style.stroke='';continue;}
   const node=view?.wireNodes.get(path.parentElement.dataset.wire),voltage=node===-1?0:row.nodes?.[node];
   path.style.stroke=Number.isFinite(voltage)?voltageColor(voltage,scale)||'':'';
  }
 }
 // ---- probe tooltip ----
 queueTip(e){
  if(this.gesture||this.tipFrame)return;
  const {clientX,clientY,target}=e;
  this.tipFrame=requestAnimationFrame(()=>{this.tipFrame=0;this.showTip(clientX,clientY,target);});
 }
 // A still pointer fires no events, and each render replaces the hovered nodes:
 // ask what is under it now, so the reading follows a live simulation.
 refreshTip(){
  if(!this.hover||this.gesture||this.tipFrame)return;
  this.tipFrame=requestAnimationFrame(()=>{
   this.tipFrame=0;
   if(!this.hover)return;
   const {x,y}=this.hover,target=document.elementFromPoint(x,y);
   if(target?.closest('#schematic'))this.showTip(x,y,target);else this.tip.hidden=true;
  });
 }
 showTip(x,y,target){
  const result=this.api.result();
  if(!result||this.api.busy()){this.tip.hidden=true;return;}
  const html=this.tipContent(target,result);
  if(!html){this.tip.hidden=true;return;}
  const box=$('canvas-wrap').getBoundingClientRect();
  this.tip.innerHTML=html;this.tip.hidden=false;
  const flip=x-box.left>box.width-200;
  this.tip.style.left=flip?'':(x-box.left+14)+'px';this.tip.style.right=flip?(box.right-x+14)+'px':'';this.tip.style.top=Math.max(4,y-box.top+14)+'px';
 }
 tipContent(target,result){
  const project=this.api.project(),view=resultView(project,result),row=result.series.at(-1),voltageAt=node=>node===-1?0:row.nodes?.[node];
  const pin=target.closest?.('[data-pin]');
  if(pin){
   const [id,index]=pin.dataset.pin.split(':'),c=project.components.find(item=>item.id===id),node=view?.terminals.get(pin.dataset.pin)?.node,v=voltageAt(node);
   return c&&Number.isFinite(v)?`<b>${esc(c.ref)}.${Number(index)+1}</b><span>${esc(reading(v,'V'))}</span>`:'';
  }
  const wire=target.closest?.('[data-wire]');
  if(wire){
   const node=netView(project)?.wireNodes.get(wire.dataset.wire),v=voltageAt(view?.wireNodes.get(wire.dataset.wire)),current=result.wireEffects?.[wire.dataset.wire]?.current;
   return Number.isFinite(v)?`<b>Red ${node===-1?'de referencia':node+1}</b><span>${esc(reading(v,'V'))}</span>${Number.isFinite(current)?`<span>${esc(reading(current,'A',1e-12))}</span>`:''}`:'';
  }
  const part=target.closest?.('[data-id]');
  if(part){
   const c=project.components.find(item=>item.id===part.dataset.id),r=result.readings?.[part.dataset.id];
   if(!c||!r||['ground','netlabel','probe'].includes(c.type))return '';
   return `<b>${esc(c.ref)}</b><span>${esc(reading(r.voltage,'V'))}</span><span>${esc(reading(r.current,'A',1e-12))}</span><span>${esc(reading(r.power,'W',1e-12))}</span>`;
  }
  return '';
 }
 // ---- context menu ----
 openMenu(e){
  const part=e.target.closest('[data-id]'),wire=e.target.closest('[data-wire]'),id=part?.dataset.id||wire?.dataset.wire,api=this.api,click=name=>()=>$(name).click();
  const groupTarget=id&&this.group.has(id);
  if(id&&!groupTarget){this.clearGroup();api.select(id);api.render();}
  const items=[];
  if(this.group.size>1&&(groupTarget||!id)){
   items.push({label:'Rotar selección',key:'R',run:()=>this.rotateSelection()},{label:'Espejar selección',key:'X',run:()=>this.mirrorSelection()},{label:'Duplicar selección',key:'Ctrl+D',run:()=>this.duplicateSelection()},{label:'Copiar selección',key:'Ctrl+C',run:()=>this.copySelection()},{label:'Convertir en bloque…',key:'Ctrl+G',run:()=>globalThis.circuitlabBlocks?.ask()},{separator:true},{label:'Eliminar selección',key:'Supr',danger:true,run:()=>this.removeSelection()});
  }else if(part){
   const c=api.project().components.find(item=>item.id===id),sweepable=Number.isFinite(c?.value)&&!['ground','netlabel','probe','voltmeter','ammeter','ohmmeter','block'].includes(c.type);
   items.push({label:'Propiedades',run:()=>api.openProperties()},{label:'Rotar',key:'R',run:click('rotate-btn')},{label:'Espejar',key:'X',run:()=>this.mirrorSelection()},{label:'Duplicar',key:'Ctrl+D',run:click('duplicate-btn')},{label:'Copiar',key:'Ctrl+C',run:click('copy-btn')},{separator:true},{label:'Medir en canal A',run:()=>api.measure('A',id,'voltage')},{label:'Medir en canal B',run:()=>api.measure('B',id,'voltage')},{label:'Corriente en canal B',run:()=>api.measure('B',id,'current')});
   if(isBlock(c))items.unshift({label:'Abrir por dentro',run:()=>globalThis.circuitlabBlocks?.open(id)},{label:'Desarmar el bloque',run:()=>globalThis.circuitlabBlocks?.apart(id)},{separator:true});else if(!['ground','netlabel','note'].includes(c?.type))items.push({label:'Convertir en bloque…',key:'Ctrl+G',run:()=>globalThis.circuitlabBlocks?.ask()});
   if(sweepable)items.push({label:'Barrer este valor…',run:()=>api.sweep(id)});
   if(api.schedule&&changeable(c).length)items.push({label:'Programar un cambio…',run:()=>api.schedule(id)});
   items.push({separator:true},{label:'Eliminar',key:'Supr',danger:true,run:click('delete-btn')});
  }else if(wire){
   const choice=signalChoice({kind:'voltage',positive:{kind:'wire',wireId:id},negative:{kind:'reference'}});
   items.push({label:'Medir tensión en canal A',run:()=>api.measure('A',choice,'voltage')},{label:'Medir tensión en canal B',run:()=>api.measure('B',choice,'voltage')},{separator:true},{label:'Eliminar cable',key:'Supr',danger:true,run:click('delete-btn')});
  }else{
   const at=api.toWorld(e);
   if(this.clip)items.push({label:'Pegar aquí',key:'Ctrl+V',run:()=>this.pasteSelection(at)});
   items.push({label:'Agregar componente…',key:'Ctrl+K',run:()=>this.openPalette('')},{label:'Seleccionar todo',key:'Ctrl+A',run:()=>this.setGroup(allItems(api.project()))},{label:'Encuadrar esquema',run:click('fit-btn')},{separator:true},{label:'Análisis…',run:()=>api.openAnalysis()},{label:'Verificar esquema',run:click('erc-btn')});
  }
  this.menuActions=items;
  this.menu.innerHTML=items.map((item,i)=>item.separator?'<i></i>':`<button type="button" role="menuitem" data-menu="${i}" class="${item.danger?'danger':''}"><span>${esc(item.label)}</span>${item.key?`<kbd>${esc(item.key)}</kbd>`:''}</button>`).join('');
  this.menu.hidden=false;
  const {width,height}=this.menu.getBoundingClientRect();
  this.menu.style.left=Math.min(e.clientX,innerWidth-width-8)+'px';this.menu.style.top=Math.min(e.clientY,innerHeight-height-8)+'px';
  this.menu.querySelector('button')?.focus();
 }
 closeMenu(){this.menu.hidden=true;}
 // ---- keyboard ----
 bindKeyboard(){
  document.addEventListener('keydown',e=>{
   const key=e.key.toLowerCase(),ctrl=e.ctrlKey||e.metaKey;
   if(ctrl&&key==='k'){stop(e);this.openPalette('');return;}
   if(!this.menu.hidden&&key==='escape'){stop(e);this.closeMenu();return;}
   if(!this.menu.hidden&&(key==='arrowdown'||key==='arrowup')){stop(e);const list=[...this.menu.querySelectorAll('button')],at=list.indexOf(document.activeElement);list[(at+(key==='arrowdown'?1:list.length-1))%list.length]?.focus();return;}
   if($('dialog').open||$('palette')?.open||inField(e)||e.target.closest?.('.analysis-window'))return;
   if(ctrl&&key==='a'){stop(e);this.setGroup(allItems(this.api.project()));return;}
   if(ctrl&&key==='x'){stop(e);if(this.copySelectionQuietly())this.removeSelection();return;}
   if(ctrl&&key==='v'&&this.clip){stop(e);this.pasteSelection(this.lastPoint);return;}
   if(!ctrl&&e.key===' '){stop(e);$('simulate-btn').click();return;}
   if(!ctrl&&e.key==='?'){stop(e);this.showShortcuts();return;}
   if(ctrl&&key==='g'){stop(e);const c=!this.group.size&&this.api.project().components.find(q=>q.id===this.api.selected());if(isBlock(c)&&e.shiftKey)globalThis.circuitlabBlocks?.apart();else globalThis.circuitlabBlocks?.ask();return;}
   if(!ctrl&&key==='x'&&(this.group.size||this.api.selected())){stop(e);this.mirrorSelection();return;}
   if(!ctrl&&key.startsWith('arrow')&&(this.group.size||this.api.selected())&&!e.target.closest?.('[data-knob]')){stop(e);const step=e.shiftKey?GRID*5:GRID;this.nudge(key==='arrowleft'?-step:key==='arrowright'?step:0,key==='arrowup'?-step:key==='arrowdown'?step:0);return;}
   if(this.group.size<2)return;
   if(key==='delete'||key==='backspace'){stop(e);this.removeSelection();}
   else if(key==='r'&&!ctrl){stop(e);this.rotateSelection();}
   else if(ctrl&&key==='c'){stop(e);this.copySelection();}
   else if(ctrl&&key==='d'){stop(e);this.duplicateSelection();}
   else if(key==='escape'){this.clearGroup();}
  },true);
 }
 // The toolbar and native menu reach the editor through these same buttons.
 bindButtons(){
  const intercept=(id,action)=>$(id).addEventListener('click',e=>{if(this.group.size>1){stop(e);action();}},true);
  intercept('rotate-btn',()=>this.rotateSelection());intercept('delete-btn',()=>this.removeSelection());intercept('copy-btn',()=>this.copySelection());intercept('duplicate-btn',()=>this.duplicateSelection());
  $('paste-btn').addEventListener('click',e=>{if(this.clip){stop(e);this.pasteSelection(this.lastPoint);}},true);
  $('erc-btn').addEventListener('click',e=>{stop(e);this.showReview();},true);
  $('palette-btn')?.addEventListener('click',()=>this.openPalette(''));
  // Parts everyone reaches for, one click from the tool rail.
  for(const button of document.querySelectorAll('[data-place]')){button.innerHTML=icon(button.dataset.place);button.setAttribute('aria-label',button.title);button.addEventListener('click',()=>this.api.place(button.dataset.place));}
  $('dialog-content').addEventListener('click',e=>{const b=e.target.closest('[data-locate]');if(b){$('dialog').close();this.flag(b.dataset.locate.split(','));return;}if(e.target.closest('#export-pdf')){$('dialog').close();this.exportSheet();}if(e.target.closest('#import-spice')){$('dialog').close();this.importSpice();}});
 }
 showReview(){
  const issues=designReview(this.api.project(),{automaticReference:this.api.automaticReference(),readings:this.api.result()?.readings||null}),sign=level=>icon(['error','info'].includes(level)?level:'warning');
  this.api.modal('Verificación del esquema',issues.length?issues.map(i=>`<div class="issue ${i.level}">${sign(i.level)}<span class="issue-text">${esc(i.message)}</span>${i.components?.length?`<button class="dialog-action" data-locate="${esc(i.components.join(','))}">Ubicar</button>`:''}</div>`).join(''):'<div class="all-good">'+icon('check')+'<b>Sin problemas: conexiones completas, sin cortocircuitos ni nodos sin referencia.</b><p class="muted">Revisa conectividad, lazos de fuentes, LED sin limitación y polaridad cuando hay una simulación reciente.</p></div>');
 }
 // Selects and centres components, for rule checks and simulation errors.
 flag(ids){
  // What happens inside of a block is shown on it.
  if(!this.api.project().host)ids=[...new Set(ids.map(outerId))];
  const known=ids.filter(id=>this.api.project().components.some(c=>c.id===id));
  if(!known.length)return;
  if(known.length===1){this.group.clear();this.api.select(known[0]);}else{this.group=new Set(known);this.api.select(null);}
  this.api.center(known);this.api.render();
 }
 showShortcuts(){this.guide?.help('keys');}
 // ---- command palette ----
 commands(){
  const click=id=>()=>$(id).click(),api=this.api,action=(label,run,key='',keywords='')=>({group:'Acciones',label,run,key,keywords});
  return [
   action('Simular o pausar',click('simulate-btn'),'Espacio','run iniciar'),action('Abrir osciloscopio',click('scope-window-open'),'','scope señales'),
   action('Análisis: respuesta en frecuencia',()=>api.openAnalysis('ac'),'','bode ac filtro ganancia fase'),action('Análisis: eficiencia y pérdidas',()=>api.openAnalysis('efficiency'),'','rendimiento potencia calor convertidor fuente conmutada consumo'),action('Análisis: ruido',()=>api.openAnalysis('noise'),'','noise densidad'),action('Análisis: Fourier y THD',()=>api.openAnalysis('fourier'),'','armonicos distorsion'),action('Análisis: sensibilidad y peor caso',()=>api.openAnalysis('sensitivity'),'','tolerancia worst case'),action('Análisis: barrido DC',()=>api.openAnalysis('dc'),'','curva transferencia iv'),action('Análisis: paramétrico',()=>api.openAnalysis('parameter'),'','step valores'),action('Análisis: Monte Carlo',()=>api.openAnalysis('montecarlo'),'','tolerancia'),action('Análisis: Thévenin',()=>api.openAnalysis('thevenin'),'','norton equivalente'),action('Análisis: punto de operación',()=>api.openAnalysis('op'),'','polarización tensiones'),
   action('Leer un protocolo: UART, I²C o SPI',()=>$('protocol-open').click(),'','serie serial uart i2c spi bus decodificar decoder analizador lógico bytes'),
   action('Recomendar componentes reales',()=>globalThis.circuitlabDock?.show('advice'),'','comprar piezas transistor diodo sugerencias materiales'),action('Usar cables reales en todo el circuito',()=>globalThis.circuitlabCables?.({length:1,section:.5,kind:0,fast:0}),'','resistencia caída largo sección'),action('Usar cables ideales en todo el circuito',()=>globalThis.circuitlabCables?.(null),'','sin resistencia'),action('Verificar esquema',click('erc-btn'),'','erc reglas errores'),action('Ejemplos',click('examples-btn')),action('Proyectos',click('projects-btn'),'','abrir importar'),action('Exportar circuito',click('export-btn'),'','svg json spice netlist'),action('Lista de materiales',click('bom-btn'),'','bom'),
   action('Exportar plano en PDF',()=>this.exportSheet(),'','imprimir informe lámina print'),action('Abrir esquema de KiCad…',()=>globalThis.circuitlabKicad?.open(),'','kicad importar kicad_sch'),action('Importar netlist SPICE…',()=>this.importSpice(),'','cir sp abrir'),action('Copiar netlist SPICE',()=>this.copyNetlist(),'','cir exportar'),action('Renumerar referencias',()=>this.renumberAll(),'','ordenar designadores'),action('Encuadrar esquema',click('fit-btn'),'','zoom'),action('Mostrar u ocultar cuadrícula',click('grid-btn')),action('Cambiar tema claro/oscuro',click('theme-toggle'),'','dark'),action((this.voltageColors?'Ocultar':'Mostrar')+' colores de tensión en cables',()=>this.setVoltageColors(!this.voltageColors),'','voltaje'),
   action('Convertir la selección en bloque…',()=>globalThis.circuitlabBlocks?.ask(),'Ctrl+G','subcircuito componente propio reutilizar agrupar'),action('Mis bloques',()=>{$('collection').value='blocks';$('collection').onchange();},'','biblioteca propia componentes guardados'),...(api.project().host?[action('Volver al circuito',()=>globalThis.circuitlabBlocks?.leave(),'','salir del bloque')]:[]),action('Variables del proyecto',()=>{this.clearGroup();api.select(null);api.openProperties();$('properties').querySelector('[data-new-name]')?.focus();},'','parámetros param constantes fórmula nombre valor compartido'),action('Seleccionar todo',()=>this.setGroup(allItems(api.project())),'Ctrl+A'),...(globalThis.circuitlabAssistant?[action('Conectar un asistente…',()=>globalThis.circuitlabAssistant.open(),'','claude codex mcp inteligencia artificial automatizar')]:[]),action('Ajustes…',()=>globalThis.circuitlabSettings?.open(),'','preferencias configuración aceleración por hardware placa de video gpu'),action('Atajos de teclado',()=>this.showShortcuts(),'?','ayuda teclas'),action('Ayuda',click('help-btn')),
   ...api.project().components.filter(c=>!['ground','note'].includes(c.type)).map(c=>({group:'En el circuito',label:'Ir a '+c.ref+' · '+c.name,keywords:(c.part||'')+' '+c.ref,run:()=>this.flag([c.id])})),
   ...catalog.map(c=>({group:'Componentes',label:'Colocar '+c.name,keywords:[c.type,c.category,c.symbol].join(' '),type:c.type,run:()=>api.place(c.type)})),
   ...guides.map(g=>({group:'Ayuda',label:'Guía: '+g.title,keywords:'ayuda tutorial paso a paso aprender '+g.about,run:()=>this.guide?.start(g.id)})),...topicList.map(id=>({group:'Ayuda',label:'Ayuda: '+topics[id].title,keywords:'como se usa '+topics[id].words,run:()=>this.guide?.help(id)})),
   ...allExamples.map(e=>({group:'Ejemplos',label:e.name,keywords:'ejemplo circuito '+e.category+' '+e.description,run:()=>e.large?openExample(e.id).then(p=>api.loadProject(p)).catch(error=>api.toast(error.message)):api.openExample(e.id)})),
  ];
 }
 buildPalette(){
  const d=document.createElement('dialog');d.id='palette';d.setAttribute('aria-label','Buscar comandos');
  d.innerHTML='<input id="palette-input" placeholder="Buscar comandos, componentes o ejemplos…" aria-label="Buscar" autocomplete="off" spellcheck="false"><div id="palette-list" role="listbox"></div><footer><span><kbd>↑</kbd><kbd>↓</kbd> elegir</span><span><kbd>Enter</kbd> ejecutar</span><span><kbd>Esc</kbd> cerrar</span></footer>';
  document.body.append(d);this.palette=d;
  const input=d.querySelector('input'),list=d.querySelector('#palette-list');
  input.addEventListener('input',()=>this.renderPalette(input.value));
  input.addEventListener('keydown',e=>{
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();this.paletteIndex=(this.paletteIndex+(e.key==='ArrowDown'?1:this.paletteResults.length-1))%Math.max(1,this.paletteResults.length);this.markPalette();}
   if(e.key==='Enter'){e.preventDefault();this.runPalette(this.paletteIndex);}
  });
  list.addEventListener('click',e=>{const b=e.target.closest('[data-index]');if(b)this.runPalette(Number(b.dataset.index));});
  list.addEventListener('pointermove',e=>{const b=e.target.closest('[data-index]');if(b&&Number(b.dataset.index)!==this.paletteIndex){this.paletteIndex=Number(b.dataset.index);this.markPalette();}});
  d.addEventListener('click',e=>{if(e.target===d)d.close();});
 }
 openPalette(query){this.allCommands=this.commands();const input=$('palette-input');input.value=query;if(!this.palette.open)this.palette.showModal();this.renderPalette(query);input.focus();input.select();}
 renderPalette(query){
  this.paletteResults=rankCommands(this.allCommands,query);this.paletteIndex=0;let last=null;
  $('palette-list').innerHTML=this.paletteResults.map((item,i)=>{const head=item.group!==last?`<h3>${esc(item.group)}</h3>`:'';last=item.group;return `${head}<button type="button" role="option" data-index="${i}"><span>${esc(item.label)}</span>${item.key?`<kbd>${esc(item.key)}</kbd>`:''}</button>`;}).join('')||'<p class="palette-empty">Sin resultados.</p>';
  this.markPalette();
 }
 markPalette(){for(const b of $('palette-list').querySelectorAll('[data-index]')){const on=Number(b.dataset.index)===this.paletteIndex;b.classList.toggle('active',on);b.setAttribute('aria-selected',String(on));if(on)b.scrollIntoView({block:'nearest'});}}
 runPalette(index){const item=this.paletteResults[index];if(!item)return;this.palette.close();item.run();}
 // ---- bottom panel: problems and log ----
 scheduleProblems(){clearTimeout(this.problemTimer);this.problemTimer=setTimeout(()=>this.refreshProblems(),350);}
 refreshProblems(){
  const dock=globalThis.circuitlabDock;if(!dock)return;
  let issues=[];const drawn=this.api.project().components.length>0;if(drawn)try{issues=designReview(this.api.project(),{automaticReference:this.api.automaticReference(),readings:this.api.result()?.readings||null});}catch{}
  const errors=issues.filter(i=>i.level==='error').length,warnings=issues.filter(i=>i.level==='warning').length;
  dock.badge('problems',errors+warnings,errors?'error':warnings?'warning':'');
  const pane=dock.pane('problems');
  if(dock.active!=='problems'&&pane.childElementCount)return;
  pane.innerHTML=issues.length?issues.map(i=>`<button type="button" class="dock-row ${i.level}" data-locate-problem="${esc((i.components||[]).join(','))}"><i></i><span>${esc(i.message)}</span></button>`).join(''):`<p class="dock-empty">${drawn?'Sin problemas en el esquema.':'Acá aparece lo que haya para corregir en el circuito.'}</p>`;
  pane.onclick=e=>{const b=e.target.closest('[data-locate-problem]');if(b?.dataset.locateProblem)this.flag(b.dataset.locateProblem.split(','));};
 }
 logMessage(level,text){
  const dock=globalThis.circuitlabDock;if(!dock)return;
  const time=new Date().toLocaleTimeString('es-AR',{hourCycle:'h23'}),last=this.history[0];
  if(last?.text===text&&last.level===level){last.time=time;last.count=(last.count||1)+1;}else this.history.unshift({level,text,time});
  this.history.length=Math.min(this.history.length,200);
  dock.pane('log').innerHTML=this.history.map(e=>`<div class="dock-row ${e.level}"><i></i><time>${e.time}</time><span>${esc(e.text)}${e.count>1?' (×'+e.count+')':''}</span></div>`).join('');
 }
 simulationDone(result,request){
  if(request.options?.displaySpan)return;
  const stats=result.solverStats||{},mode=result.mode==='dc'?'Punto de operación':'Transitorio de '+format(result.duration,'s');
  this.logMessage('info',mode+' · '+(result.steps||1)+' muestras'+(stats.substeps?' · '+stats.substeps+' pasos internos':'')+' · '+stats.factorizations+' factorizaciones, '+stats.reuses+' reutilizadas');
  for(const warning of result.warnings||[])this.logMessage('warning',warning);
 }
 // ---- exchange ----
 importSpice(){
  const input=document.createElement('input');input.type='file';input.accept='.cir,.sp,.spice,.net,.txt';
  input.onchange=async()=>{try{const file=input.files[0];if(!file)return;if(file.size>500000)throw Error('La netlist supera 500 kB.');const {project,skipped,notes}=importNetlist(await file.text(),file.name.replace(/\.[^.]+$/,'').slice(0,100));this.api.loadProject(project);for(const note of notes)this.logMessage('warning',note);this.api.toast(project.components.length+' elementos importados'+(skipped.length?' · sin importar: '+skipped.slice(0,6).join(', ')+(skipped.length>6?` y ${skipped.length-6} más`:''):'')+(notes.length?' · los motivos están en el Registro':''));}catch(error){this.api.toast(error.message);}};
  input.click();
 }
 async copyNetlist(){const out=leftOut(this.api.project());try{await navigator.clipboard.writeText(netlist(this.api.project()));this.api.toast('Netlist copiada.'+(out.length?' Sin equivalente en SPICE: '+out.slice(0,6).join(', ')+(out.length>6?` y ${out.length-6} más`:'')+'.':''));}catch{this.api.download(netlist(this.api.project()),'circuito.cir');}}
 renumberAll(){this.apply(renumber(this.api.project()),[]);this.api.toast('Referencias renumeradas.');}
 sheetMarkup(area){
  const project=this.api.project(),art=$('schematic').cloneNode(true),title=esc(project.name),today=new Date().toLocaleDateString('es-AR');
  art.removeAttribute('id');art.setAttribute('class','sheet-art');art.querySelector('#flow-layer')?.remove();art.querySelector('#preview-layer')?.remove();art.querySelector('#studio-layer')?.remove();art.querySelector('#grid-background')?.remove();
  art.querySelectorAll('.selection,.variable-knob').forEach(el=>el.remove());art.querySelectorAll('.wire').forEach(el=>{el.style.stroke='#000';});art.querySelectorAll('.component,.component-label').forEach(el=>el.style.color='#000');art.querySelectorAll('.wire-hit').forEach(el=>el.remove());
  // Each sheet is cut to its own frame: the others are beside it on the canvas.
  const box=a=>[a.x,a.y,a.w,a.h].join(' '),inside=art.innerHTML,drawing=(a,kind='')=>`<svg class="sheet-art ${kind}" viewBox="${box(a)}" preserveAspectRatio="xMidYMid meet"><svg x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}" viewBox="${box(a)}">${inside}</svg></svg>`;
  const pages=project.pages||[],lists=materialPages(project),first=pages.length||1,frame='<div class="sheet-frame"></div>',block=n=>`<table class="title-block"><tr><td colspan="3"><b>${title}</b></td></tr><tr><td>Fecha: ${today}</td><td>Hoja ${n} de ${first+lists.length}</td><td>CircuitLab Studio</td></tr></table>`;
  return (pages.length?pages.map(p=>`<section class="page-sheet">${drawing(p,'page-art')}</section>`).join(''):`<section>${frame}${drawing(area)}${block(1)}</section>`)
   +lists.map((rows,k)=>`<section>${frame}<h2>Lista de materiales${k?' (continuación)':''}</h2><table class="report materials"><thead><tr><th>Referencias</th><th>Componente</th><th>Valor</th><th>Cant.</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.refs.join(', '))}</td><td>${esc(r.name)}</td><td>${esc(r.value)}</td><td>${r.refs.length}</td></tr>`).join('')}</tbody></table>${block(first+k+1)}</section>`).join('');
 }
 /** Leaves the sheet that is printed ready, out of sight. */
 prepareSheet(){
  const markup=this.api.atNaturalSize(area=>this.sheetMarkup(area));let sheet=$('print-sheet');if(!sheet){sheet=document.createElement('div');sheet.id='print-sheet';document.body.append(sheet);}
  sheet.innerHTML=markup;
 }
 async exportSheet(){
  const native=globalThis.circuitlabDesktop?.exportPdf;
  try{
   this.prepareSheet();
   if(native){const saved=await native({suggestedName:(this.api.project().name||'circuito').replace(/[^\p{L}\p{N} _-]/gu,'').trim()+'.pdf'});if(saved)this.api.toast('PDF guardado: '+saved.name);}
   else window.print();
  }catch(error){this.api.toast(error.message);}
 }
 // ---- library drag to canvas ----
 bindLibraryDrag(){
  const list=$('component-list');let drag=null;
  list.addEventListener('pointerdown',e=>{const card=e.target.closest('[data-component]');if(card&&e.button===0&&e.pointerType==='mouse')drag={type:card.dataset.component,x:e.clientX,y:e.clientY,active:false};});
  window.addEventListener('pointermove',e=>{
   if(!drag)return;
   if(!drag.active&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>6){drag.active=true;this.api.place(drag.type);document.body.classList.add('dragging-part');}
   if(drag.active)this.api.previewAt(e);
  });
  window.addEventListener('pointerup',e=>{
   if(!drag)return;const active=drag.active;drag=null;document.body.classList.remove('dragging-part');
   if(!active)return;
   const box=$('canvas-wrap').getBoundingClientRect();
   if(e.clientX>=box.left&&e.clientX<=box.right&&e.clientY>=box.top&&e.clientY<=box.bottom)this.api.dropAt(e);else this.api.cancelPlacing();
  });
 }
 // ---- the first steps ----
 bindEmptyState(){
  this.empty.addEventListener('click',e=>{const b=e.target.closest('[data-empty]');if(!b)return;const action=b.dataset.empty;if(action==='palette')$('search').focus();else if(action==='examples')$('examples-btn').click();else if(action==='guides')this.guide.help('start');else if(action==='guide')this.guide.start('first');else this.api.openExample(action);});
 }
 /** What an empty sheet offers. After the first guide, the others take its place. */
 welcome(){
  const known=this.guide.record.done.has('first'),card=(action,name,title,text)=>`<button type="button" data-empty="${action}"><span class="start-icon">${icon(name)}</span><b>${title}</b><span>${text}</span></button>`;
  this.empty.innerHTML=`<h2>Empezá tu circuito</h2><p>Arrastrá una pieza desde Componentes, o elegí por dónde empezar.</p><div class="start-cards">${known?card('guides','help','Guías','Medir, analizar, programar'):card('guide','led','Tu primer circuito','Guía paso a paso · 3 min')}${card('palette','search','Buscar una pieza','Por nombre o por número')}${card('examples','folder','Ver ejemplos',`${allExamples.length} circuitos para simular`)}</div><p class="start-from"><span>O partí de</span>${[['lab-rc-bode','Filtro RC'],['divider','Divisor'],['lab-ce-amp','Amplificador'],['lab-opamp-inverting','Op-amp']].map(([id,name])=>`<button type="button" class="link" data-empty="${id}">${name}</button>`).join('')}</p>`;
  const p=this.api.project();this.empty.hidden=p.components.length>0||p.wires.length>0||this.guide.open();if(this.guide.open())this.closeWelcome(false);
 }
 /** The first time there is a circuit on the screen already: a card beside it says how to begin, without getting in the way. */
 offerWelcome(first){
  this.welcome();if(!first||this.guide.record.welcomed)return;const room=()=>{if(this.welcomeCard)this.api.beside(332);};this.welcomeRoom=new ResizeObserver(room);setTimeout(()=>this.welcomeRoom?.observe($('canvas-wrap')),60);const e=this.welcomeCard=document.createElement('section');e.id='welcome';e.setAttribute('aria-label','Bienvenida');e.dataset.project=this.api.project().id;
  e.innerHTML=`<button type="button" class="welcome-close" data-welcome="close" aria-label="Cerrar la bienvenida">${icon('close')}</button><h2>Te damos la bienvenida</h2><p>Este es un circuito de ejemplo: tocá <b>Simular</b> y mirá qué pasa. O empezá por una guía, que te acompaña sobre esta misma ventana.</p><button type="button" class="welcome-main" data-welcome="first">${icon('led')}<span><b>Tu primer circuito</b><small>Prender un LED, desde cero · 3 min</small></span></button><button type="button" class="welcome-main" data-welcome="window">${icon('panels')}<span><b>Recorrer paneles y herramientas</b><small>Para qué sirve cada zona · 1 min</small></span></button><p class="welcome-foot">Las guías quedan en <button type="button" class="link" data-welcome="help">Ayuda</button></p>`;
  e.addEventListener('click',ev=>{const b=ev.target.closest('[data-welcome]');if(!b)return;const what=b.dataset.welcome;this.closeWelcome();if(what==='help')this.guide.help('start');else if(what!=='close')this.guide.start(what);});
  $('canvas-wrap').append(e);$('canvas-wrap').classList.add('welcoming');
 }
 closeWelcome(seen=true){if(!this.welcomeCard)return;const same=this.welcomeCard.dataset.project===this.api.project().id;this.welcomeRoom?.disconnect();this.welcomeRoom=null;this.welcomeCard.remove();this.welcomeCard=null;$('canvas-wrap').classList.remove('welcoming');if(seen)this.guide.record.welcome();if(same)this.api.beside(0);}
}
export const paletteTypes=()=>catalog.filter(c=>byType[c.type]).length;
