// The board side of the application: mode switch, panels and file operations. The
// schematic stays untouched; both views share the header, the dock and the project.
import {readBoard,writeBoard,zoneFills,readZone,readFootprint,readGraphic,setFootprintField,placeFootprint,flipFootprint,makeSegment,makeVia,footprintFromText,setAttr,zoneConnectName,titleBlock,setTitleBlock,setUserLayers} from './model.mjs';
import {BoardView,colorOf} from './render.mjs';
import {BoardEditor,grids} from './editor.mjs';
const maskNames=['Verde','Azul','Rojo','Negro','Blanco','Púrpura'];
import {schematicNetlist,boardNetlist,newBoard,syncBoard,addOutline} from './sync.mjs';
import {footprintFamilies,buildFootprint,hasFootprint} from './footprints.mjs';
import {packageOptions,virtualTypes} from './part-map.mjs';
import {defaultRules,normalizeRules,classOf,ipcWidth,ipcCurrent,trackResistance,microstripImpedance} from './rules.mjs';
import {runDrc,violationText} from './drc.mjs';
import {routingInput} from './router.mjs';
import {fabricationFiles,zipFiles,boardStats,bomCsv,placementCsv} from './fabrication.mjs';
import {copperLayers} from './connectivity.mjs';
import {rulesFromPro,projectFile} from './kicad-pro.mjs';
import {pins} from '../catalog.mjs';
import {trackPoints} from './geometry.mjs';
import {parseSexpr,quote,replace,remove} from './sexpr.mjs';
import {icon} from '../icons.mjs';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fixed=(v,d=3)=>Number(Number(v).toFixed(d));
const railTools=[
 ['select','Seleccionar · Esc'],['route','Rutear pista · X'],['via','Agregar vía · V'],null,
 ['zone','Zona de cobre'],['keepout','Zona prohibida'],null,
 ['line','Línea'],['rect','Rectángulo'],['circle','Círculo'],['arc','Arco · centro, inicio y fin'],['text','Texto'],null,
 ['measure','Medir'],
];

export class PcbWorkspace{
 constructor(api){
  this.api=api;this.mode='schematic';this.rules=defaultRules();this.board=null;this.pro=null;this.boardText=null;this.dirty=false;this.violations=[];this.drcFilter='';this.netFilter='';this.libraries=null;
  this.build();
 }
 $(selector){return document.querySelector(selector);}
 build(){
  const wrap=this.$('.canvas-wrap'),header=this.$('.project-title');
  document.body.dataset.mode='schematic';
  const toggle=document.createElement('div');
  toggle.className='mode-switch';toggle.setAttribute('role','tablist');toggle.setAttribute('aria-label','Vista del proyecto');
  toggle.innerHTML=[['schematic','Esquema'],['pcb','PCB'],['3d','3D']].map(([id,name])=>`<button type="button" role="tab" data-mode="${id}" aria-selected="${id==='schematic'}">${name}</button>`).join('');
  header.after(toggle);
  toggle.addEventListener('click',e=>{const b=e.target.closest('[data-mode]');if(b)this.setMode(b.dataset.mode);});
  this.toggle=toggle;
  this.stage=document.createElement('div');this.stage.className='pcb-stage';this.stage.hidden=true;
  this.stage.innerHTML='<canvas class="pcb-board"></canvas><canvas class="pcb-overlay" tabindex="0" aria-label="Editor de placa"></canvas><div class="pcb-empty" hidden></div>';
  wrap.append(this.stage);
  const [base,overlay]=this.stage.querySelectorAll('canvas');
  this.view=new BoardView(base,overlay);
  this.view.visible=new Set();
  this.editor=new BoardEditor({view:this.view,rules:this.rules,notify:t=>this.api.toast(t),changed:()=>this.boardChanged(),selected:()=>this.renderInspector(),status:(t,info)=>this.status(t,info),edit:()=>this.focusInspector(),menu:(at,hit)=>this.contextMenu(at,hit),prompt:(title,value)=>this.prompt(title,value),toolChanged:()=>this.syncToolbar()});
  this.editor.onZoneDrawn=(pts,kind)=>this.zoneDialog(pts,kind);
  overlay.addEventListener('pointerdown',e=>{overlay.focus({preventScroll:true});this.editor.pointerDown(e);});
  overlay.addEventListener('pointermove',e=>this.editor.pointerMove(e));
  overlay.addEventListener('pointerup',e=>this.editor.pointerUp(e));
  overlay.addEventListener('dblclick',e=>this.editor.doubleClick(e));
  overlay.addEventListener('wheel',e=>{e.preventDefault();this.editor.wheel(e);},{passive:false});
  overlay.addEventListener('contextmenu',e=>e.preventDefault());
  new ResizeObserver(()=>{if(this.mode==='pcb')this.view.resize();this.view3d?.resize();}).observe(this.stage);
  this.buildSide();this.buildToolbar();this.buildInspector();this.buildDock();
  window.addEventListener('keydown',e=>{const mode={F6:'schematic',F7:'pcb',F8:'3d'}[e.key];if(mode&&!e.ctrlKey&&!e.altKey){e.preventDefault();this.setMode(mode);}},true);
  window.addEventListener('keydown',e=>this.keydown(e),true);
  window.addEventListener('keyup',e=>{if(e.key===' ')this.editor.spaceHeld=false;},true);
  for(const [id,action]of [['undo-btn',()=>this.editor.undo()],['redo-btn',()=>this.editor.redo()],['export-btn',()=>this.api.dock.show('fab')],['copy-btn',()=>this.editor.copySelection()],['paste-btn',()=>this.editor.pasteSelection()],['cut-btn',()=>{}],['delete-btn',()=>this.editor.deleteSelection()],['rotate-btn',()=>this.editor.rotateSelection()]])document.getElementById(id)?.addEventListener('click',e=>{if(this.mode!=='schematic'){e.stopImmediatePropagation();action();}},true);
 }
 keydown(e){
  if(this.mode==='schematic'||document.getElementById('dialog').open)return;
  const target=e.target;
  if(target.matches?.('input,select,textarea,[contenteditable="true"]')){if(e.key==='Escape')target.blur();return;}
  if(document.getElementById('palette')?.open)return;
  if((e.ctrlKey||e.metaKey)&&['k','s','o','n'].includes(e.key.toLowerCase()))return;
  if(this.mode==='3d')return;
  if(e.key===' '){this.editor.spaceHeld=true;e.preventDefault();return;}
  if(this.editor.key(e)){e.preventDefault();e.stopImmediatePropagation();}
 }

 // ---- mode ----------------------------------------------------------------------
 async setMode(mode){
  if(mode===this.mode)return;
  if(mode!=='schematic')this.ensureBoard();
  this.mode=mode;
  document.body.dataset.mode=mode;
  for(const b of this.toggle.querySelectorAll('button'))b.setAttribute('aria-selected',String(b.dataset.mode===mode));
  this.stage.hidden=mode==='schematic';
  this.api.dock.setMode(mode==='schematic'?'schematic':'pcb');
  this.api.setGridLabel(mode==='schematic'?'':`Grilla ${this.editor.grid} mm`);
  if(mode!=='schematic'){
   this.view.resize();
   this.renderSide();this.renderInspector();this.syncToolbar();this.updateCounts();this.renderEmpty();
   if(this.board&&!this.fitted){this.editor.fit();this.fitted=true;}
  }else this.api.restoreStatus();
  // Reports do not need to share the window with a 3D view.
  const dock=this.api.dock;
  if(mode==='3d'&&!dock.collapsed){this.dockWasOpen=true;dock.scopeWindow.minimize();}
  else if(mode!=='3d'&&this.dockWasOpen){this.dockWasOpen=false;dock.scopeWindow.open({focus:false});}
  if(mode==='3d')await this.show3d();else this.hide3d();
  if(mode==='pcb')this.view.overlay.focus({preventScroll:true});
  window.dispatchEvent(new Event('resize'));
 }
 ensureBoard(){
  if(this.board||!this.boardText)return;
  try{this.setBoard(readBoard(this.boardText),{dirty:false});}
  catch(error){this.api.toast('No se pudo leer la placa: '+error.message);this.boardText=null;}
 }
 setBoard(board,{dirty=true}={}){
  this.board=board;this.fitted=false;this.view3dStale=true;
  this.editor.rules=this.rules;
  this.resetLayers();
  this.editor.setBoard(board);
  this.fitted=this.mode!=='schematic';
  if(dirty)this.markDirty();
  this.renderSide();this.renderEmpty();this.renderDock();this.updateCounts();this.syncToolbar();
 }
 resetLayers(){
  const names=this.board?.layers.map(l=>l.name)??[];
  this.view.visible=new Set([...names.filter(n=>!/Adhes|Eco|Margin|Cmts|Dwgs|\.Paste|\.Mask/.test(n)),'pads','vias','ratsnest']);
  this.editor.layer=this.view.active=names.includes('F.Cu')?'F.Cu':names[0]||'F.Cu';
 }
 boardChanged(){
  this.markDirty();this.view3dStale=true;this.updateCounts();
  if(this.api.dock.active==='nets')this.renderNets();
  if(this.api.dock.active==='fab')this.renderFab();
  if(!this.editor.selection.size){clearTimeout(this.inspectorTimer);this.inspectorTimer=setTimeout(()=>this.renderInspector(),150);}
 }
 markDirty(){this.dirty=true;this.boardText=null;this.api.boardEdited?.();this.autosave();}
 updateCounts(){
  if(this.mode==='schematic')return;
  const b=this.board,open=this.editor.links?.open??0;
  this.api.setCounts(b?`${b.footprints.length} huellas · ${b.tracks.filter(t=>t.kind!=='via').length} pistas · ${b.tracks.filter(t=>t.kind==='via').length} vías · ${open} sin conectar`:'Sin placa');
  this.api.dock.badge('nets',open,open?'warning':'');
 }
 status(text,info){
  if(this.mode==='schematic')return;
  if(text)this.api.setStatus(text);
  if(info){
   this.api.setCoord(`X ${info.x.toFixed(3)} · Y ${info.y.toFixed(3)} mm`);
   if(info.text!==undefined)this.api.setStatus(info.text||this.toolHint());
  }
 }
 toolHint(){return {select:'Clic selecciona · arrastrá para mover · doble clic edita',route:'Clic en un pad o pista para empezar · V agrega vía · / alterna 45° y ángulo libre · W cambia el ancho',via:'Clic coloca una vía',zone:'Clic agrega vértices · doble clic cierra',keepout:'Clic agrega vértices · doble clic cierra',line:'Clic en cada punto · Esc termina',rect:'Dos clics definen el rectángulo',circle:'Centro y radio',arc:'Clic en el centro, en el inicio y en el final del arco',text:'Clic para ubicar el texto',measure:'Dos clics miden la distancia',place:'Clic coloca · R rota · F voltea · Esc termina'}[this.editor.tool]||'';}

 // ---- left panel ----------------------------------------------------------------
 buildSide(){
  const side=document.createElement('div');side.className='pcb-side';
  side.innerHTML=`<div class="pcb-tabs" role="tablist"><button type="button" data-side="layers" aria-selected="true">Capas</button><button type="button" data-side="parts" aria-selected="false">Huellas</button></div><div class="pcb-side-body" data-body="layers"></div><div class="pcb-side-body" data-body="parts" hidden></div>`;
  this.$('.library').append(side);
  this.side=side;
  side.addEventListener('click',e=>{
   const tab=e.target.closest('[data-side]');
   if(tab){for(const b of side.querySelectorAll('[data-side]'))b.setAttribute('aria-selected',String(b===tab));for(const body of side.querySelectorAll('[data-body]'))body.hidden=body.dataset.body!==tab.dataset.side;if(tab.dataset.side==='parts')this.renderParts();return;}
   const eye=e.target.closest('[data-eye]');
   if(eye){this.setVisible(eye.dataset.eye,!this.view.visible.has(eye.dataset.eye));return;}
   const row=e.target.closest('[data-layer]');
   if(row){this.editor.setLayer(row.dataset.layer);this.view.visible.add(row.dataset.layer);this.renderLayers();return;}
   const preset=e.target.closest('[data-preset]');
   if(preset)this.layerPreset(preset.dataset.preset);
   const part=e.target.closest('[data-part]');
   if(part)this.placeFootprint(part.dataset.part);
  });
  side.addEventListener('change',e=>{
   const box=e.target.closest('[data-view]');
   if(!box)return;
   const name=box.dataset.view;
   if(name==='zones'){this.view.showZones=box.checked;this.view.request();}
   else if(name==='contrast'){this.view.contrast=box.checked;this.view.request();}
   else if(name==='flip'){this.view.view.flip=box.checked;this.view.request();}
   else if(name==='grid'){this.view.showGrid=box.checked;this.view.request();}
   else this.setVisible(name,box.checked);
  });
  side.addEventListener('input',e=>{if(e.target.matches('[data-part-search]')){this.partQuery=e.target.value;this.renderPartList();}});
 }
 setVisible(name,on){if(on)this.view.visible.add(name);else this.view.visible.delete(name);this.view.request();this.renderLayers();}
 layerPreset(name){
  const all=this.board?.layers.map(l=>l.name)??[],keep=new Set(['pads','vias','ratsnest']);
  for(const n of all){
   const copper=n.endsWith('.Cu');
   if(name==='all'||(name==='copper'&&(copper||n==='Edge.Cuts'))||(name==='front'&&(n.startsWith('F.')||n==='Edge.Cuts'))||(name==='back'&&(n.startsWith('B.')||n==='Edge.Cuts')))keep.add(n);
  }
  this.view.visible=keep;this.view.request();this.renderLayers();
 }
 renderSide(){this.renderLayers();if(!this.side.querySelector('[data-body=parts]').hidden)this.renderParts();}
 renderLayers(){
  const body=this.side.querySelector('[data-body=layers]');
  const names=this.board?.layers.map(l=>l.name)??[];
  const friendly={'F.Cu':'Cobre superior','B.Cu':'Cobre inferior','F.SilkS':'Serigrafía sup.','B.SilkS':'Serigrafía inf.','F.Mask':'Máscara sup.','B.Mask':'Máscara inf.','F.Paste':'Pasta sup.','B.Paste':'Pasta inf.','F.Fab':'Fabricación sup.','B.Fab':'Fabricación inf.','F.CrtYd':'Patio sup.','B.CrtYd':'Patio inf.','Edge.Cuts':'Contorno','Margin':'Margen','Dwgs.User':'Dibujos','Cmts.User':'Comentarios','Eco1.User':'Eco 1','Eco2.User':'Eco 2','F.Adhes':'Adhesivo sup.','B.Adhes':'Adhesivo inf.'};
  const row=n=>`<div class="pcb-layer${n===this.editor.layer?' active':''}" data-layer="${n}" role="button" tabindex="0"><i style="background:${colorOf(n)}"></i><span>${friendly[n]||n}</span><small>${n}</small><button type="button" data-eye="${n}" aria-pressed="${this.view.visible.has(n)}" aria-label="Ver ${n}" title="Mostrar u ocultar">${this.view.visible.has(n)?'◉':'○'}</button></div>`;
  const checks=[['pads','Pads'],['vias','Vías'],['zones','Rellenos'],['ratsnest','Conexiones sin rutear'],['grid','Cuadrícula'],['contrast','Contraste por capa'],['flip','Vista desde abajo']];
  const on=k=>k==='zones'?this.view.showZones:k==='contrast'?this.view.contrast:k==='flip'?this.view.view.flip:k==='grid'?this.view.showGrid:this.view.visible.has(k);
  body.innerHTML=`<div class="pcb-presets"><button type="button" data-preset="all">Todo</button><button type="button" data-preset="copper">Cobre</button><button type="button" data-preset="front">Frente</button><button type="button" data-preset="back">Dorso</button></div><div class="pcb-layer-list">${names.map(row).join('')}</div><h3>Objetos</h3><div class="pcb-checks">${checks.map(([k,t])=>`<label><input type="checkbox" data-view="${k}"${on(k)?' checked':''}> ${t}</label>`).join('')}</div>`;
 }
 async loadLibraries(){
  if(this.libraries!==null)return;
  this.libraries=[];
  const api=this.api.desktop;
  if(!api?.footprintLibraries)return;
  try{this.libraries=await api.footprintLibraries();}catch{this.libraries=[];}
 }
 async renderParts(){
  const body=this.side.querySelector('[data-body=parts]');
  if(!body.dataset.ready){
   body.dataset.ready='1';
   body.innerHTML=`<label class="search pcb-search"><span>⌕</span><input data-part-search placeholder="Buscar huella…" aria-label="Buscar huella"></label><div class="pcb-part-list"></div><p class="pcb-note" data-lib-note></p>`;
  }
  this.renderPartList();
  await this.loadLibraries();
  const note=body.querySelector('[data-lib-note]');
  note.textContent=this.libraries.length?`${this.libraries.length} librerías de KiCad disponibles`:'Librería interna. Con KiCad instalado se suman sus huellas.';
  this.renderPartList();
 }
 renderPartList(){
  const list=this.side.querySelector('.pcb-part-list');
  if(!list)return;
  const q=(this.partQuery||'').trim().toLowerCase(),words=q.split(/\s+/).filter(Boolean);
  const match=text=>words.every(w=>text.includes(w));
  const items=footprintFamilies().filter(f=>match((f.id+' '+f.descr).toLowerCase()));
  const groups=new Map();
  for(const f of items.slice(0,q?120:60)){const [lib,name]=f.id.split(':');if(!groups.has(lib))groups.set(lib,[]);groups.get(lib).push({id:f.id,name,descr:f.descr});}
  let html='';
  for(const [lib,rows]of groups)html+=`<h4>${esc(lib)}</h4>`+rows.map(r=>`<button type="button" class="pcb-part" data-part="${esc(r.id)}" title="${esc(r.descr)}"><span>${esc(r.name)}</span></button>`).join('');
  if(q&&this.libraries?.length){
   const libs=this.libraries.filter(l=>match(l.toLowerCase())).slice(0,14);
   if(libs.length)html+='<h4>Librerías de KiCad</h4>'+libs.map(l=>`<button type="button" class="pcb-part" data-kicad-lib="${esc(l)}"><span>${esc(l)}</span></button>`).join('');
  }
  list.innerHTML=html||'<p class="pcb-note">Sin resultados.</p>';
  list.onclick=async e=>{
   const b=e.target.closest('[data-kicad-lib]');
   if(!b)return;
   const names=await this.api.desktop.footprintList(b.dataset.kicadLib);
   list.innerHTML=`<h4>${esc(b.dataset.kicadLib)}</h4>`+names.slice(0,300).map(n=>`<button type="button" class="pcb-part" data-part="${esc(b.dataset.kicadLib+':'+n)}"><span>${esc(n)}</span></button>`).join('');
  };
 }
 async placeFootprint(id){
  if(!this.board)return;
  if(hasFootprint(id)){this.editor.beginPlacing(id);this.view.overlay.focus();return;}
  try{const text=await this.api.desktop.footprintRead(id);const node=parseSexpr(text);node[1]=`"${id}"`;this.editor.beginPlacing(id,node);this.view.overlay.focus();}
  catch(error){this.api.toast('No se pudo leer la huella: '+error.message);}
 }

 // ---- toolbar -------------------------------------------------------------------
 buildToolbar(){
  const rail=this.$('.tool-rail'),tools=document.createElement('div'),views=document.createElement('div');
  tools.className='rail-group rail-pcb';
  tools.innerHTML=railTools.map(item=>item?`<button type="button" class="tool" data-pcb-tool="${item[0]}" title="${item[1]}" aria-label="${item[1]}">${icon(item[0])}</button>`:'<i></i>').join('')+`<i></i><button type="button" class="tool" data-pcb-do="parts" title="Colocar huella" aria-label="Colocar huella">${icon('footprint')}</button>`;
  views.className='rail-group rail-3d';
  views.innerHTML=[['top','Vista superior','viewTop'],['bottom','Vista inferior','viewBottom'],['iso','Vista isométrica','viewIso']].map(([id,name,art])=>`<button type="button" class="tool" data-view3d="${id}" title="${name}" aria-label="${name}">${icon(art)}</button>`).join('');
  rail.append(tools,views);
  this.rail=rail;
  const bar=document.createElement('div');bar.className='pcb-toolbar';
  const command=(id,name,art)=>`<button type="button" class="tool" data-pcb-do="${id}" title="${name}" aria-label="${name}">${icon(art)}</button>`;
  bar.innerHTML=`${command('undo','Deshacer · Ctrl+Z','undo')}${command('redo','Rehacer · Ctrl+Y','redo')}<i></i>
<label class="pcb-field" title="Capa activa · Re Pág cambia de lado"><span>Capa</span><select data-pcb="layer"></select></label>
<label class="pcb-field" title="Ancho de pista · W cambia"><span>Ancho</span><select data-pcb="width"></select></label>
<label class="pcb-field" title="Cuadrícula"><span>Grilla</span><select data-pcb="grid">${grids.map(g=>`<option value="${g}">${g} mm</option>`).join('')}</select></label><i></i>
<button type="button" class="pcb-action" data-pcb-do="sync" title="Actualizar placa desde el esquema">Actualizar</button>
<button type="button" class="pcb-action" data-pcb-do="route" title="Autorutear las redes abiertas">Autorutear</button>
<button type="button" class="pcb-action" data-pcb-do="fill" title="Rellenar zonas · B">Rellenar</button>
<button type="button" class="pcb-action" data-pcb-do="drc" title="Verificar reglas de diseño">DRC</button>
<span class="pcb-spacer"></span>
${command('zoom-out','Alejar','zoomOut')}${command('zoom-in','Acercar','zoomIn')}${command('fit','Ajustar a la placa · Inicio','fit')}`;
  const view=document.createElement('div');view.className='pcb-3d-toolbar';
  view.innerHTML=`<label class="pcb-check"><input type="checkbox" data-view3d-parts checked> Componentes</label><label class="pcb-check" title="Usar los modelos 3D de KiCad cuando estén disponibles"><input type="checkbox" data-view3d-files checked> Modelos KiCad</label><label class="pcb-check"><input type="checkbox" data-view3d-shadows checked> Sombras</label><label class="pcb-field"><span>Máscara</span><select data-view3d-mask>${maskNames.map(k=>`<option>${k}</option>`).join('')}</select></label><label class="pcb-field" title="Acabado de las pistas sin soldar"><span>Acabado</span><select data-view3d-finish><option>ENIG</option><option>HASL</option><option>OSP</option></select></label><button type="button" class="pcb-action" data-view3d-capture title="Guardar una imagen de esta vista">Imagen</button>`;
  const toolbar=this.$('.toolbar'),end=toolbar.querySelector('.panel-toggles.end');
  toolbar.insertBefore(bar,end);toolbar.insertBefore(view,end);
  this.bar=bar;
  const pick=e=>{
   const t=e.target.closest('[data-pcb-tool]');
   if(t){if(!this.board)return;this.editor.setTool(t.dataset.pcbTool);this.view.overlay.focus();return;}
   const a=e.target.closest('[data-pcb-do]');
   if(a)this.action(a.dataset.pcbDo);
  };
  rail.addEventListener('click',e=>{
   pick(e);
   const b=e.target.closest('[data-view3d]');
   if(b)this.view3d?.preset(b.dataset.view3d);
  });
  bar.addEventListener('click',pick);
  bar.addEventListener('change',e=>{
   const name=e.target.dataset.pcb,value=e.target.value;
   if(name==='layer')this.editor.setLayer(value);
   if(name==='width'){this.editor.widthOverride=Number(value);if(this.editor.route){this.editor.route.width=Number(value)||this.editor.trackWidth(this.editor.route.net);this.editor.updateRoute();}}
   if(name==='grid'){this.editor.grid=Number(value);this.view.gridStep=Number(value);this.view.request();this.api.setGridLabel(`Grilla ${value} mm`);}
   this.view.overlay.focus();
  });
  view.addEventListener('change',e=>{
   if(e.target.matches('[data-view3d-parts]'))this.view3d?.showParts(e.target.checked);
   if(e.target.matches('[data-view3d-mask]'))this.view3d?.setMask(e.target.value);
   if(e.target.matches('[data-view3d-finish]'))this.view3d?.setFinish(e.target.value);
   if(e.target.matches('[data-view3d-files]'))this.view3d?.setFiles(e.target.checked);
   if(e.target.matches('[data-view3d-shadows]'))this.view3d?.setShadows(e.target.checked);
  });
  view.addEventListener('click',async e=>{
   if(!e.target.closest('[data-view3d-capture]')||!this.view3d)return;
   const blob=await this.view3d.capture();
   this.api.download(await blob.arrayBuffer(),(this.api.project().name||'placa')+'-3d.png','image/png');
  });
 }
 syncToolbar(){
  if(!this.bar)return;
  for(const b of this.rail.querySelectorAll('[data-pcb-tool]'))b.setAttribute('aria-pressed',String(b.dataset.pcbTool===this.editor.tool));
  const layer=this.bar.querySelector('[data-pcb=layer]'),width=this.bar.querySelector('[data-pcb=width]'),grid=this.bar.querySelector('[data-pcb=grid]');
  const names=this.board?.layers.map(l=>l.name)??[];
  layer.innerHTML=names.map(n=>`<option${n===this.editor.layer?' selected':''}>${n}</option>`).join('');
  width.innerHTML=`<option value="0">Clase</option>`+this.editor.widthChoices().map(w=>`<option value="${w}"${w===this.editor.widthOverride?' selected':''}>${w} mm</option>`).join('');
  grid.value=String(this.editor.grid);
  this.renderLayersActive();
  this.api.setStatus(this.toolHint());
 }
 renderLayersActive(){if(!this.side)return;for(const row of this.side.querySelectorAll('[data-layer]'))row.classList.toggle('active',row.dataset.layer===this.editor.layer);}
 action(name){
  if(name==='sync')return this.syncDialog();
  if(!this.board)return;
  if(name==='fill'){this.editor.fill();return;}
  if(name==='drc'){this.api.dock.show('drc');this.runDrc();return;}
  if(name==='route')return this.autoroute();
  if(name==='undo')this.editor.undo();
  if(name==='redo')this.editor.redo();
  if(name==='fit')this.editor.fit();
  if(name==='zoom-in'||name==='zoom-out')this.view.zoomAt(this.view.w/2,this.view.h/2,name==='zoom-in'?1.35:1/1.35);
  if(name==='parts'){this.side.querySelector('[data-side=parts]').click();this.api.showLibrary();this.side.querySelector('[data-part-search]')?.focus();}
 }

 // ---- empty state and creation --------------------------------------------------
 renderEmpty(){
  const box=this.stage.querySelector('.pcb-empty');
  box.hidden=!!this.board;
  if(this.board)return;
  const hasParts=this.api.project().components.some(c=>!virtualTypes.has(c.type));
  box.innerHTML=`<div class="pcb-card"><h2>Placa de circuito impreso</h2><p>${hasParts?'El esquema tiene componentes listos para pasar a una placa.':'El esquema está vacío. Podés empezar una placa en blanco o abrir un proyecto de KiCad.'}</p><div class="pcb-card-row"><label>Capas de cobre<select data-new="copper"><option value="2">2</option><option value="4">4</option><option value="6">6</option></select></label><label>Espesor (mm)<input data-new="thickness" type="number" step="0.1" min="0.4" max="3.2" value="1.6"></label></div><div class="pcb-card-actions"><button type="button" class="primary" data-new-do="schematic"${hasParts?'':' disabled'}>Crear desde el esquema</button><button type="button" data-new-do="blank">Placa en blanco</button><button type="button" data-new-do="kicad">Abrir proyecto KiCad…</button></div></div>`;
  box.onclick=e=>{const b=e.target.closest('[data-new-do]');if(b)this.create(b.dataset.newDo);};
 }
 async create(kind,options={}){
  if(kind==='kicad')return this.openKicad();
  const box=this.stage.querySelector('.pcb-empty');
  const copper=Number(options.copper??box?.querySelector('[data-new=copper]')?.value??2),thickness=Number(options.thickness??box?.querySelector('[data-new=thickness]')?.value)||1.6;
  const board=newBoard({copper,thickness,userLayers:Number(options.userLayers)||0});
  if(kind==='schematic'){
   const list=schematicNetlist(this.api.project());
   const report=await syncBoard(board,list,{resolve:id=>this.resolveFootprint(id)});
   addOutline(board,4);
   this.setBoard(board);
   this.reportSync(report,list);
  }else{addOutline(board);this.setBoard(board);}
 }
 // The real footprint from KiCad's libraries or the project's own comes first; the built-in
 // drawing of a common package is the fallback when KiCad is not installed.
 async resolveFootprint(id){
  if(!this.api.desktop?.footprintRead)return null;
  try{const node=parseSexpr(await this.api.desktop.footprintRead(id));node[1]=`"${id}"`;return node;}catch{return null;}
 }
 reportSync(report,list){
  const parts=[];
  if(report.added.length)parts.push(`${report.added.length} huellas nuevas`);
  if(report.updated.length)parts.push(`${report.updated.length} actualizadas`);
  if(report.footprintChanged.length)parts.push(`${report.footprintChanged.length} cambiadas de encapsulado`);
  if(report.orphans.length)parts.push(`${report.orphans.length} sin esquema`);
  this.api.toast(parts.length?parts.join(' · '):'La placa ya coincide con el esquema.');
  for(const w of list.warnings)this.api.log?.(w.text,'warning');
  for(const m of report.missing)this.api.log?.(`Sin huella: ${m.ref} (${m.footprint})`,'error');
  if(list.skipped.length)this.api.log?.(`Sin encapsulado físico, no pasan a la placa: ${list.skipped.join(', ')}`);
 }
 async syncDialog(){
  if(!this.board){this.renderEmpty();return;}
  const list=schematicNetlist(this.api.project());
  // Dry run on a copy of the arrays shows what would change.
  const trial={...this.board,footprints:this.board.footprints.slice(),nets:this.board.nets.slice(),netCodes:new Map(this.board.netCodes)};
  const report=await syncBoard(trial,list,{resolve:id=>this.resolveFootprint(id)});
  const line=(title,items)=>items.length?`<p><b>${title}:</b> ${items.slice(0,40).map(esc).join(', ')}${items.length>40?'…':''}</p>`:'';
  const empty=!report.added.length&&!report.updated.length&&!report.orphans.length&&!report.footprintChanged.length&&!report.renamed.length;
  this.api.dialog('Actualizar placa desde el esquema',`${empty?'<p>La placa ya coincide con el esquema.</p>':line('Nuevas',report.added)+line('Con cambios',report.updated)+line('Encapsulado cambiado',report.footprintChanged)+line('Renombradas',report.renamed)+line('Ya no están en el esquema',report.orphans)}${list.warnings.map(w=>`<p class="muted">${esc(w.text)}</p>`).join('')}${list.skipped.length?`<p class="muted">Sin encapsulado físico: ${esc(list.skipped.join(', '))}</p>`:''}${empty?'':`<label class="pcb-check"><input type="checkbox" id="sync-remove"> Quitar las huellas que ya no están en el esquema</label><div class="dialog-actions"><button class="primary" id="sync-apply">Aplicar</button></div>`}`);
  document.getElementById('sync-apply')?.addEventListener('click',async()=>{
   const removeOrphans=document.getElementById('sync-remove').checked,before=this.editor.snapshot();
   const result=await syncBoard(this.board,list,{resolve:id=>this.resolveFootprint(id),removeOrphans});
   this.editor.commit(before);this.reportSync(result,list);this.api.closeDialog();
  });
 }

 // ---- inspector -----------------------------------------------------------------
 buildInspector(){
  const box=document.createElement('div');box.className='pcb-inspector';
  this.$('.inspector').prepend(box);
  this.inspector=box;
  box.addEventListener('change',e=>this.inspectorChange(e));
  box.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('input')){e.target.blur();}});
  box.addEventListener('click',e=>{const b=e.target.closest('[data-do]');if(b)this.inspectorAction(b.dataset.do);});
 }
 focusInspector(){this.inspector.querySelector('input,select')?.focus();}
 field(label,name,value,{type='text',step,options,readonly}={}){
  if(options)return `<label class="pcb-prop"><span>${label}</span><select data-prop="${name}">${options.map(o=>{const [v,t]=Array.isArray(o)?o:[o,o];return `<option value="${esc(v)}"${String(v)===String(value)?' selected':''}>${esc(t)}</option>`;}).join('')}</select></label>`;
  return `<label class="pcb-prop"><span>${label}</span><input data-prop="${name}" type="${type}"${step?` step="${step}"`:''} value="${esc(value)}"${readonly?' readonly':''}></label>`;
 }
 renderInspector(){
  if(!this.inspector||this.mode==='schematic')return;
  const items=[...this.editor.selection],b=this.board;
  if(!b){this.inspector.innerHTML='<h2 class="pcb-title">Placa</h2><p class="pcb-note">Sin placa todavía.</p>';return;}
  if(!items.length){
   const s=boardStats(b);
   this.inspector.innerHTML=`<h2 class="pcb-title">Placa</h2><dl class="pcb-stats"><dt>Tamaño</dt><dd>${fixed(s.width,2)} × ${fixed(s.height,2)} mm</dd><dt>Capas de cobre</dt><dd>${s.layers}</dd><dt>Huellas</dt><dd>${s.footprints}</dd><dt>Pistas</dt><dd>${s.tracks}</dd><dt>Vías</dt><dd>${s.vias}</dd><dt>Agujeros</dt><dd>${s.holes} en ${s.tools} diámetros</dd><dt>Redes</dt><dd>${b.nets.filter(Boolean).length}</dd><dt>Sin conectar</dt><dd>${this.editor.links?.open??0}</dd></dl><div class="pcb-buttons"><button type="button" data-do="outline" title="Reemplaza el contorno por un rectángulo alrededor de las huellas">Ajustar contorno</button></div>${this.setupFields()}`;
   return;
  }
  if(items.length>1){
   const parts=items.filter(i=>i.kind==='footprint').length;
   this.inspector.innerHTML=`<h2 class="pcb-title">${items.length} objetos</h2><p class="pcb-note">${parts} huellas, ${items.length-parts} otros.</p><div class="pcb-buttons"><button type="button" data-do="rotate">Rotar 90°</button><button type="button" data-do="flip">Voltear</button><button type="button" data-do="duplicate">Duplicar</button><button type="button" data-do="delete">Eliminar</button></div>${parts>1?'<h3 class="pcb-sub">Alinear</h3><div class="pcb-buttons"><button type="button" data-do="left">Izquierda</button><button type="button" data-do="right">Derecha</button><button type="button" data-do="top">Arriba</button><button type="button" data-do="bottom">Abajo</button><button type="button" data-do="spreadX">Repartir X</button><button type="button" data-do="spreadY">Repartir Y</button></div>':''}`;
   return;
  }
  const item=items[0];
  this.current=item;
  if(item.kind==='footprint'){
   const c=this.api.project().components.find(k=>item.path&&item.path.endsWith(k.id));
   const options=c?packageOptions(c.type,pins(c).length).map(o=>[o.id,o.id.split(':').pop()]):[];
   if(c&&!options.some(o=>o[0]===item.lib))options.unshift([item.lib,item.lib.split(':').pop()]);
   const reference=item.texts.find(t=>t.field==='Reference'||t.field==='reference');
   const zoneChoices=[['inherit','Heredada'],['thermal','Térmica'],['solid','Sólida'],['thru','Solo THT'],['none','Ninguna']];
   const count={},nets=item.pads.filter(p=>p.number).map(p=>{const index=count[p.number]=(count[p.number]??-1)+1,mode=zoneConnectName(p.zoneConnect);return `<tr><td>${esc(p.number)}</td><td>${esc(p.net||'—')}</td><td><select data-prop="padzone" data-pad="${esc(p.number)}" data-index="${index}" aria-label="Conexión del pad ${esc(p.number)} a las zonas">${zoneChoices.map(([v,l])=>`<option value="${v}"${v===mode?' selected':''}>${l}</option>`).join('')}</select></td></tr>`;}).join('');
   const valueText=item.texts.find(t=>t.field==='Value'||t.field==='value'),face=item.layer==='B.Cu'?'B':'F',textLayers=[[face+'.SilkS','Serigrafía'],[face+'.Fab','Fabricación']];
   this.inspector.innerHTML=`<h2 class="pcb-title">${esc(item.ref)}</h2>${this.field('Referencia','ref',item.ref)}${this.field('Valor','value',item.value)}${this.field('X (mm)','x',fixed(item.x),{type:'number',step:.1})}${this.field('Y (mm)','y',fixed(item.y),{type:'number',step:.1})}${this.field('Rotación','rot',fixed(item.rot,2),{type:'number',step:90})}${this.field('Lado','side',item.layer,{options:[['F.Cu','Superior'],['B.Cu','Inferior']]})}${options.length?this.field('Encapsulado','footprint',item.lib,{options}):`<p class="pcb-note">${esc(item.lib)}</p>`}<label class="pcb-check"><input type="checkbox" data-prop="locked"${item.locked?' checked':''}> Bloqueada</label>${reference?`<h3 class="pcb-sub">Texto de referencia</h3>${this.field('X (mm)','refx',fixed(reference.x),{type:'number',step:.25})}${this.field('Y (mm)','refy',fixed(reference.y),{type:'number',step:.25})}${this.field('Ángulo','refangle',fixed(reference.angle,2),{type:'number',step:90})}${this.field('Tamaño (mm)','refsize',fixed(reference.height),{type:'number',step:.1})}${this.field('Capa','reflayer',reference.layer,{options:textLayers})}${this.field('Alineación','refjustify',reference.justify.includes('left')?'left':reference.justify.includes('right')?'right':'center',{options:[['left','Izquierda'],['center','Centro'],['right','Derecha']]})}<label class="pcb-check"><input type="checkbox" data-prop="refshow"${reference.hidden?'':' checked'}> Mostrar en serigrafía</label>`:''}${valueText?`<label class="pcb-check"><input type="checkbox" data-prop="valshow"${valueText.hidden?'':' checked'}> Mostrar el valor</label>`:''}<label class="pcb-check"><input type="checkbox" data-prop="boardonly"${item.attrs.includes('board_only')?' checked':''}> No está en el esquema</label>${nets?`<h3 class="pcb-sub">Pads</h3><div class="pcb-table-wrap"><table class="pcb-table"><thead><tr><th>Pad</th><th>Red</th><th>Zona</th></tr></thead><tbody>${nets}</tbody></table></div>`:''}<div class="pcb-buttons"><button type="button" data-do="rotate">Rotar</button><button type="button" data-do="flip">Voltear</button>${c?'<button type="button" data-do="schematic">Ver en esquema</button>':''}</div>`;
  }else if(item.kind==='segment'||item.kind==='arc'){
   const pts=trackPoints(item);let length=0;for(let i=1;i<pts.length;i++)length+=Math.hypot(pts[i].x-pts[i-1].x,pts[i].y-pts[i-1].y);
   const oz=this.rules.copperOz,capacity=ipcCurrent(item.width,{oz,rise:this.rules.temperatureRise,internal:/^In/.test(item.layer)});
   this.inspector.innerHTML=`<h2 class="pcb-title">Pista</h2>${this.field('Red','net',item.net,{options:['',...b.nets.filter(Boolean)]})}${this.field('Ancho (mm)','width',item.width,{type:'number',step:.05})}${this.field('Capa','layer',item.layer,{options:copperLayers(b)})}${item.kind==='segment'?this.field('Inicio X','ax',fixed(item.a.x,4),{type:'number',step:.05})+this.field('Inicio Y','ay',fixed(item.a.y,4),{type:'number',step:.05})+this.field('Fin X','bx',fixed(item.b.x,4),{type:'number',step:.05})+this.field('Fin Y','by',fixed(item.b.y,4),{type:'number',step:.05}):''}<dl class="pcb-stats"><dt>Largo</dt><dd>${fixed(length,3)} mm</dd><dt>Resistencia</dt><dd>${fixed(trackResistance(length,item.width,oz)*1000,2)} mΩ</dd><dt>Corriente</dt><dd>${fixed(capacity,2)} A (+${this.rules.temperatureRise} °C)</dd></dl><div class="pcb-buttons"><button type="button" data-do="connected">Toda la pista</button><button type="button" data-do="net">Resaltar red</button></div>`;
  }else if(item.kind==='via'){
   this.inspector.innerHTML=`<h2 class="pcb-title">Vía</h2>${this.field('Red','net',item.net,{options:['',...b.nets.filter(Boolean)]})}${this.field('X (mm)','vx',fixed(item.x,4),{type:'number',step:.05})}${this.field('Y (mm)','vy',fixed(item.y,4),{type:'number',step:.05})}${this.field('Diámetro (mm)','size',item.size,{type:'number',step:.05})}${this.field('Taladro (mm)','drill',item.drill,{type:'number',step:.05})}<dl class="pcb-stats"><dt>Anillo</dt><dd>${fixed((item.size-item.drill)/2)} mm</dd></dl>`;
  }else if(item.kind==='zone'){
   const fills=zoneFills(item);
   this.inspector.innerHTML=`<h2 class="pcb-title">${item.keepout?'Zona prohibida':'Zona de cobre'}</h2>${item.keepout?'':this.field('Red','net',item.net,{options:['',...b.nets.filter(Boolean)]})}<dl class="pcb-stats"><dt>Capas</dt><dd>${esc(item.layers.join(', '))}</dd><dt>Separación</dt><dd>${item.clearance} mm</dd><dt>Ancho mínimo</dt><dd>${item.minThickness} mm</dd><dt>Prioridad</dt><dd>${item.priority}</dd><dt>Relleno</dt><dd>${fills.length?fills.length+' polígonos':'Sin rellenar'}</dd></dl><div class="pcb-buttons"><button type="button" data-do="fill">Rellenar</button><button type="button" data-do="delete">Eliminar</button></div>`;
  }else if(item.kind==='text'){
   this.inspector.innerHTML=`<h2 class="pcb-title">Texto</h2>${this.field('Contenido','text',item.text)}<dl class="pcb-stats"><dt>Capa</dt><dd>${esc(item.layer)}</dd><dt>Altura</dt><dd>${item.height} mm</dd></dl><div class="pcb-buttons"><button type="button" data-do="delete">Eliminar</button></div>`;
  }else{
   this.inspector.innerHTML=`<h2 class="pcb-title">${item.layer==='Edge.Cuts'?'Contorno':'Gráfico'}</h2>${item.kind==='rect'?this.field('Ancho (mm)','rw',fixed(Math.abs(item.b.x-item.a.x)),{type:'number',step:.5})+this.field('Alto (mm)','rh',fixed(Math.abs(item.b.y-item.a.y)),{type:'number',step:.5}):''}<dl class="pcb-stats"><dt>Capa</dt><dd>${esc(item.layer)}</dd><dt>Trazo</dt><dd>${item.width} mm</dd></dl><div class="pcb-buttons"><button type="button" data-do="delete">Eliminar</button></div>`;
  }
 }
 async inspectorChange(e){
  if(e.target.dataset.setup){this.setupChange(e.target);return;}
  const prop=e.target.dataset.prop,item=this.current;
  if(!prop||!item)return;
  const ed=this.editor,num=Number(e.target.value),value=e.target.value;
  if(item.kind==='footprint'){
   if(prop==='ref')ed.setItem(item,(f,b)=>setFootprintField(f,'Reference',value,b));
   if(prop==='value')ed.setItem(item,(f,b)=>setFootprintField(f,'Value',value,b));
   if(prop==='x'&&Number.isFinite(num))ed.setItem(item,(f,b)=>placeFootprint(f,{x:num},b));
   if(prop==='y'&&Number.isFinite(num))ed.setItem(item,(f,b)=>placeFootprint(f,{y:num},b));
   if(prop==='rot'&&Number.isFinite(num))ed.setItem(item,(f,b)=>placeFootprint(f,{rot:num},b));
   if(prop==='side'&&value!==item.layer)ed.setItem(item,(f,b)=>flipFootprint(f,b));
   if(prop==='refx'&&Number.isFinite(num))ed.setFieldText(item,'Reference',{x:num});
   if(prop==='refy'&&Number.isFinite(num))ed.setFieldText(item,'Reference',{y:num});
   if(prop==='refshow')ed.setFieldText(item,'Reference',{hidden:!e.target.checked});
   if(prop==='refangle'&&Number.isFinite(num))ed.setFieldText(item,'Reference',{angle:num});
   if(prop==='refsize'&&num>0)ed.setFieldText(item,'Reference',{size:num,thickness:Math.round(num*150)/1000});
   if(prop==='reflayer')ed.setFieldText(item,'Reference',{layer:value});
   if(prop==='refjustify')ed.setFieldText(item,'Reference',{justify:[value==='center'?'':value,...(item.texts.find(t=>t.field==='Reference'||t.field==='reference')?.justify||[]).filter(w=>w==='top'||w==='bottom')].join(' ')});
   if(prop==='valshow')ed.setFieldText(item,'Value',{hidden:!e.target.checked});
   if(prop==='boardonly')ed.setItem(item,(f,b)=>setAttr(f,'board_only',e.target.checked,b));
   if(prop==='padzone')ed.setPad(item,e.target.dataset.pad,{zoneConnect:value},Number(e.target.dataset.index)||0);
   if(prop==='locked')ed.setItem(item,(f,b)=>{const raw=structuredClone(f.raw);remove(raw,'locked');const at=raw.indexOf('locked');if(at>0)raw.splice(at,1);if(e.target.checked)raw.splice(2,0,['locked','yes']);return readFootprint(raw,b);});
   if(prop==='footprint'){
    const c=this.api.project().components.find(k=>item.path&&item.path.endsWith(k.id));
    if(c){this.api.setComponentFootprint(c.id,value);const list=schematicNetlist(this.api.project());const before=ed.snapshot();await syncBoard(this.board,list,{resolve:id=>this.resolveFootprint(id)});ed.commit(before);ed.select([]);}
   }
  }else if(item.kind==='segment'||item.kind==='arc'||item.kind==='via'){
   if(['ax','ay','bx','by'].includes(prop)){if(!Number.isFinite(num))return;const end={...(prop[0]==='a'?item.a:item.b)};end[prop[1]]=num;ed.setTrackProperty(item,prop[0]==='a'?'start':'end',end);return;}
   if(prop==='vx'||prop==='vy'){if(!Number.isFinite(num))return;ed.setTrackProperty(item,'at',{x:prop==='vx'?num:item.x,y:prop==='vy'?num:item.y});return;}
   if(['width','size','drill'].includes(prop)&&!(num>0))return;
   ed.setTrackProperty(item,prop,['width','size','drill'].includes(prop)?num:value);
  }else if(item.kind==='zone'&&prop==='net'){
   ed.setItem(item,(z,b)=>{const raw=structuredClone(z.raw);if(b.named)replace(raw,'net',['net',quote(value)]);else{const code=b.netCodes;let n=0;for(const [k,v]of code)if(v===value)n=k;replace(raw,'net',['net',String(n)]);replace(raw,'net_name',['net_name',quote(value)]);}return readZone(raw,b);});
  }else if(item.kind==='rect'&&(prop==='rw'||prop==='rh')&&num>0){
   const width=prop==='rw'?num:Math.abs(item.b.x-item.a.x),height=prop==='rh'?num:Math.abs(item.b.y-item.a.y);
   ed.setRectangleSize(item,width,height);
  }else if(item.kind==='text'&&prop==='text'){
   ed.setItem(item,t=>{const raw=structuredClone(t.raw);raw[1]=quote(value);return readGraphic(raw);});
  }
 }
 // Title block and user layers, in the board panel.
 setupFields(){
  const t=titleBlock(this.board),users=this.board.layers.filter(l=>/^User\.\d$/.test(l.name)).length;
  const input=(label,key,value,extra='')=>`<label class="pcb-prop"><span>${label}</span><input data-setup="${key}" value="${esc(value)}"${extra}></label>`;
  return `<h3 class="pcb-sub">Rótulo</h3>${input('Título','title',t.title,' maxlength="200"')}${input('Revisión','rev',t.rev,' maxlength="60"')}${input('Fecha','date',t.date,' maxlength="40"')}${input('Empresa','company',t.company,' maxlength="120"')}${input('Comentario','comment1',t.comments[0]||'',' maxlength="200"')}<h3 class="pcb-sub">Capas</h3>${input('Capas de usuario','users',users,' type="number" min="0" max="9" step="1"')}`;
 }
 setupChange(target){
  const key=target.dataset.setup,value=target.value;
  try{
   if(key==='users'){setUserLayers(this.board,Number(value)||0);this.resetLayers();this.renderSide();}
   else if(key==='comment1'){const c=titleBlock(this.board).comments.slice();c[0]=value.trim();setTitleBlock(this.board,{comments:c});}
   else setTitleBlock(this.board,{[key]:value.trim()});
   this.markDirty();
  }catch(error){this.api.toast(error.message);this.renderInspector();}
 }
 inspectorAction(name){
  const ed=this.editor;
  if(name==='outline')ed.fitOutline();
  if(name==='rotate')ed.rotateSelection();
  if(name==='flip')ed.flipSelection();
  if(name==='delete')ed.deleteSelection();
  if(name==='connected')ed.selectConnected();
  if(name==='duplicate')ed.duplicateSelection();
  if(['left','right','top','bottom','spreadX','spreadY'].includes(name))ed.alignSelection(name);
  if(name==='fill')ed.fill();
  if(name==='net')ed.highlightNet(this.current?.net);
  if(name==='schematic'){const c=this.api.project().components.find(k=>this.current?.path?.endsWith(k.id));if(c){this.setMode('schematic');this.api.focusComponent(c.id);}}
 }
 contextMenu(at,hit){
  document.querySelector('.pcb-menu')?.remove();
  const menu=document.createElement('div');menu.className='pcb-menu';menu.setAttribute('role','menu');
  const item=hit?.item,rows=[];
  if(item){
   rows.push(['move','Mover','M']);
   if(item.kind==='footprint')rows.push(['rotate','Rotar','R'],['flip','Voltear','F']);
   rows.push(['props','Propiedades','E']);
   const net=hit.pad?.net??item.net;
   if(item.kind==='segment'||item.kind==='via')rows.push(['connected','Seleccionar toda la pista','U']);
   if(net)rows.push(['net','Resaltar red','H']);
   rows.push(['delete','Eliminar','Supr']);
   menu.dataset.net=net||'';
  }else rows.push(['fit','Ajustar a la placa','Inicio'],['fill','Rellenar zonas','B'],['drc','Verificar DRC','']);
  menu.innerHTML=rows.map(([id,text,key])=>`<button type="button" role="menuitem" data-menu="${id}"><span>${text}</span><kbd>${key}</kbd></button>`).join('');
  menu.style.left=at.x+'px';menu.style.top=at.y+'px';
  document.body.append(menu);
  const close=()=>{menu.remove();window.removeEventListener('pointerdown',away,true);};
  const away=e=>{if(!menu.contains(e.target))close();};
  window.addEventListener('pointerdown',away,true);
  menu.addEventListener('click',e=>{
   const b=e.target.closest('[data-menu]');
   if(!b)return;
   const id=b.dataset.menu,ed=this.editor;
   close();
   if(id==='move')ed.startMoving();
   else if(id==='rotate')ed.rotateSelection();
   else if(id==='flip')ed.flipSelection();
   else if(id==='props')this.focusInspector();
   else if(id==='connected')ed.selectConnected();
   else if(id==='net')ed.highlightNet(menu.dataset.net);
   else if(id==='delete')ed.deleteSelection();
   else this.action(id);
  });
 }
 prompt(title,value){
  return new Promise(resolve=>{
   this.api.dialog(title,`<label class="pcb-prop wide"><span>Texto</span><input id="pcb-prompt" value="${esc(value)}"></label><div class="dialog-actions"><button class="primary" id="pcb-prompt-ok">Aceptar</button></div>`);
   const input=document.getElementById('pcb-prompt');input.focus();
   const done=()=>{const v=input.value;this.api.closeDialog();resolve(v);};
   document.getElementById('pcb-prompt-ok').onclick=done;
   input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();done();}};
  });
 }
 zoneDialog(pts,kind){
  const copper=copperLayers(this.board),nets=this.board.nets.filter(Boolean),guess=nets.find(n=>/^(GND|VSS|0V)$/i.test(n))||'';
  const c=classOf(this.rules,guess);
  if(kind==='keepout'){
   this.api.dialog('Zona prohibida',`<label class="pcb-prop wide"><span>Capas</span><select id="zone-layer">${copper.map(l=>`<option${l===this.editor.layer?' selected':''}>${l}</option>`).join('')}<option value="*">Todas</option></select></label><div class="pcb-checks"><label><input type="checkbox" id="k-tracks" checked> Sin pistas</label><label><input type="checkbox" id="k-vias" checked> Sin vías</label><label><input type="checkbox" id="k-pour" checked> Sin relleno</label><label><input type="checkbox" id="k-pads"> Sin pads</label><label><input type="checkbox" id="k-footprints"> Sin huellas</label></div><label class="pcb-prop wide"><span>Nombre</span><input id="k-name" type="text" maxlength="100"></label><div class="dialog-actions"><button class="primary" id="zone-ok">Crear</button></div>`);
   document.getElementById('zone-ok').onclick=()=>{
    const value=document.getElementById('zone-layer').value,layers=value==='*'?copper:[value];
    const on=id=>document.getElementById(id).checked;
    this.editor.addKeepout({layers,outline:pts,tracks:on('k-tracks'),vias:on('k-vias'),copperpour:on('k-pour'),pads:on('k-pads'),footprints:on('k-footprints'),name:document.getElementById('k-name').value.trim().slice(0,100)});
    this.api.closeDialog();
   };
   return;
  }
  this.api.dialog('Zona de cobre',`<label class="pcb-prop wide"><span>Red</span><select id="zone-net"><option value="">Sin red</option>${nets.map(n=>`<option${n===guess?' selected':''}>${esc(n)}</option>`).join('')}</select></label><label class="pcb-prop wide"><span>Capa</span><select id="zone-layer">${copper.map(l=>`<option${l===this.editor.layer?' selected':''}>${l}</option>`).join('')}<option value="*">Todas</option></select></label><label class="pcb-prop wide"><span>Separación (mm)</span><input id="zone-clear" type="number" step="0.05" value="${c.clearance}"></label><label class="pcb-prop wide"><span>Ancho mínimo (mm)</span><input id="zone-min" type="number" step="0.05" value="0.25"></label><label class="pcb-prop wide"><span>Conexión a pads</span><select id="zone-connect"><option value="thermal">Alivio térmico</option><option value="yes">Sólida</option><option value="thru_hole_only">Alivio solo en THT</option><option value="no">Sin conexión</option></select></label><label class="pcb-prop wide"><span>Prioridad</span><input id="zone-priority" type="number" min="0" step="1" value="0"></label><label class="pcb-prop wide"><span>Separación térmica (mm)</span><input id="zone-tgap" type="number" step="0.05" min="0" value="0.5"></label><label class="pcb-prop wide"><span>Ancho de los rayos (mm)</span><input id="zone-tbridge" type="number" step="0.05" min="0.05" value="0.5"></label><label class="pcb-prop wide"><span>Islas</span><select id="zone-islands"><option value="0">Quitar siempre</option><option value="1">Conservar</option></select></label><label class="pcb-prop wide"><span>Nombre</span><input id="zone-name" type="text" maxlength="100"></label><div class="dialog-actions"><button class="primary" id="zone-ok">Crear y rellenar</button></div>`);
  document.getElementById('zone-ok').onclick=()=>{
   const v=id=>document.getElementById(id).value,layer=v('zone-layer');
   this.editor.addZone({net:v('zone-net'),layers:layer==='*'?copper:[layer],outline:pts,clearance:Number(v('zone-clear'))||.2,minThickness:Number(v('zone-min'))||.25,priority:Number(v('zone-priority'))||0,connect:v('zone-connect'),thermalGap:Number.isFinite(parseFloat(v('zone-tgap')))?Math.max(0,parseFloat(v('zone-tgap'))):.5,thermalBridge:parseFloat(v('zone-tbridge'))>0?parseFloat(v('zone-tbridge')):.5,islands:Number(v('zone-islands'))||0,name:v('zone-name').trim().slice(0,100)});
   this.api.closeDialog();
   this.editor.fill();
   this.editor.setTool('select');
  };
 }

 // ---- dock ----------------------------------------------------------------------
 buildDock(){
  const dock=this.api.dock;
  dock.addPane('drc','DRC','pcb');dock.addPane('nets','Redes','pcb');dock.addPane('rules','Reglas','pcb');dock.addPane('fab','Fabricación','pcb');
  for(const id of ['drc','nets','rules','fab'])dock.pane(id).classList.add('pcb-pane');
  dock.pane('drc').addEventListener('click',e=>{
   const row=e.target.closest('[data-violation]');
   if(row){this.gotoViolation(this.violations[Number(row.dataset.violation)]);return;}
   if(e.target.closest('[data-drc-run]'))this.runDrc();
   const kind=e.target.closest('[data-drc-kind]');
   if(kind){this.drcFilter=this.drcFilter===kind.dataset.drcKind?'':kind.dataset.drcKind;this.renderDrc();}
  });
  dock.pane('nets').addEventListener('click',e=>{const row=e.target.closest('[data-net]');if(row)this.editor.highlightNet(row.dataset.net);});
  dock.pane('nets').addEventListener('input',e=>{if(e.target.matches('[data-net-search]')){this.netFilter=e.target.value;this.renderNets(true);}});
  dock.pane('nets').addEventListener('change',e=>{
   const select=e.target.closest('[data-net-class]');
   if(!select)return;
   const net=select.dataset.netClass;
   for(const c of this.rules.classes)c.nets=c.nets.filter(n=>n!==net);
   const target=this.rules.classes.find(c=>c.name===select.value);
   if(target&&target!==this.rules.classes[0])target.nets.push(net);
   this.markDirty();
  });
  dock.pane('rules').addEventListener('change',e=>this.rulesChange(e));
  dock.pane('rules').addEventListener('click',e=>this.rulesClick(e));
  dock.pane('rules').addEventListener('input',e=>{if(e.target.closest('.pcb-calc'))this.renderCalc();});
  dock.pane('fab').addEventListener('click',e=>{const b=e.target.closest('[data-fab]');if(b)this.fabAction(b.dataset.fab);});
  dock.onPane=name=>{if(name==='drc')this.renderDrc();if(name==='nets')this.renderNets();if(name==='rules')this.renderRules();if(name==='fab')this.renderFab();};
 }
 renderDock(){const name=this.api.dock.active;if(this.mode==='schematic')return;this.api.dock.onPane?.(name);}
 netCurrents(){
  const result=this.api.lastResult?.();
  if(!result)return null;
  const readings=result.readings||result.series?.at(-1)?.readings;
  if(!readings)return null;
  const out={},list=boardNetlist(this.board,schematicNetlist(this.api.project()));
  for(const part of list.parts){
   const i=Math.abs(readings[part.id]?.current??0);
   if(!Number.isFinite(i)||i<=0)continue;
   for(const net of Object.values(part.pads))if(net&&net!=='GND')out[net]=Math.max(out[net]||0,i);
  }
  return Object.keys(out).length?out:null;
 }
 runDrc(){
  if(!this.board)return;
  const t=performance.now();
  let netlist=null;
  if(this.board.footprints.some(f=>f.path)&&this.api.project().components.some(c=>this.board.footprints.some(f=>f.path?.endsWith(c.id))))netlist=boardNetlist(this.board,schematicNetlist(this.api.project()));
  this.violations=runDrc(this.board,this.rules,{netlist,netCurrent:this.netCurrents()});
  this.drcTime=performance.now()-t;this.drcFilter='';
  this.editor.markers=this.violations.filter(v=>v.x||v.y);
  this.view.request();this.renderDrc();
  const errors=this.violations.filter(v=>v.severity==='error').length;
  this.api.dock.badge('drc',this.violations.length,errors?'error':this.violations.length?'warning':'');
 }
 renderDrc(){
  const pane=this.api.dock.pane('drc'),list=this.violations;
  if(!this.board){pane.innerHTML='<p class="pcb-note">Sin placa.</p>';return;}
  const groups=new Map();
  for(const v of list)groups.set(v.type,(groups.get(v.type)||0)+1);
  const errors=list.filter(v=>v.severity==='error').length;
  const rows=list.map((v,i)=>({v,i})).filter(({v})=>!this.drcFilter||v.type===this.drcFilter).slice(0,400);
  pane.innerHTML=`<div class="pcb-pane-head"><button type="button" class="primary" data-drc-run>Ejecutar DRC</button><span>${this.drcTime===undefined?'Sin verificar':list.length?`${errors} errores · ${list.length-errors} advertencias · ${Math.round(this.drcTime)} ms`:`Sin problemas · ${Math.round(this.drcTime)} ms`}</span></div><div class="pcb-drc"><div class="pcb-kinds">${[...groups].sort((a,b)=>b[1]-a[1]).map(([k,n])=>`<button type="button" data-drc-kind="${k}" aria-pressed="${this.drcFilter===k}"><span>${esc(violationText[k]||k)}</span><b>${n}</b></button>`).join('')}</div><div class="pcb-violations">${rows.map(({v,i})=>`<button type="button" class="pcb-violation ${v.severity}" data-violation="${i}"><i></i><span>${esc(v.text)}</span></button>`).join('')}</div></div>`;
 }
 gotoViolation(v){
  if(!v)return;
  const view=this.view;
  if(v.x||v.y){
   const span=Math.max(6,160/view.view.scale);
   view.fit({minX:v.x-span/2,minY:v.y-span/2,maxX:v.x+span/2,maxY:v.y+span/2},0);
   this.editor.focusMarker={x:v.x,y:v.y};
   clearTimeout(this.markerTimer);this.markerTimer=setTimeout(()=>{this.editor.focusMarker=null;view.request();},1800);
  }
  if(v.net)this.view.setNetFocus(v.net);
  const items=(v.items||[]).filter(i=>i?.kind&&['footprint','segment','via','arc','zone'].includes(i.kind)&&this.isLive(i));
  if(items.length)this.editor.select(items);
 }
 isLive(item){const b=this.board;return b.tracks.includes(item)||b.footprints.includes(item)||b.zones.includes(item);}
 renderNets(keepInput=false){
  const pane=this.api.dock.pane('nets'),b=this.board;
  if(!b){pane.innerHTML='<p class="pcb-note">Sin placa.</p>';return;}
  const stats=new Map(),current=this.netCurrents()||{};
  const row=n=>{if(!stats.has(n))stats.set(n,{pads:0,length:0,vias:0,narrow:Infinity});return stats.get(n);};
  for(const fp of b.footprints)for(const p of fp.pads)if(p.net)row(p.net).pads++;
  for(const t of b.tracks){
   if(!t.net)continue;
   const s=row(t.net);
   if(t.kind==='via'){s.vias++;continue;}
   const pts=trackPoints(t);
   for(let i=1;i<pts.length;i++)s.length+=Math.hypot(pts[i].x-pts[i-1].x,pts[i].y-pts[i-1].y);
   s.narrow=Math.min(s.narrow,t.width);
  }
  const open=new Map();
  for(const w of this.editor.links?.airwires??[])open.set(w.net,(open.get(w.net)||0)+1);
  const q=this.netFilter.toLowerCase();
  const rows=[...stats].filter(([n])=>!q||n.toLowerCase().includes(q)).sort((a,c)=>a[0].localeCompare(c[0],undefined,{numeric:true})).slice(0,500);
  const classes=this.rules.classes.map(c=>c.name);
  const body=rows.map(([n,s])=>`<tr data-net="${esc(n)}"><td>${esc(n)}</td><td><select data-net-class="${esc(n)}" aria-label="Clase de ${esc(n)}">${classes.map(c=>`<option${classOf(this.rules,n).name===c?' selected':''}>${esc(c)}</option>`).join('')}</select></td><td>${s.pads}</td><td>${s.length?fixed(s.length,2):'—'}</td><td>${s.vias||'—'}</td><td>${Number.isFinite(s.narrow)?s.narrow:'—'}</td><td>${open.get(n)||'—'}</td><td>${current[n]?fixed(current[n],3)+' A':'—'}</td></tr>`).join('');
  const table=`<table class="pcb-table wide"><thead><tr><th>Red</th><th>Clase</th><th>Pads</th><th>Largo (mm)</th><th>Vías</th><th>Ancho mín.</th><th>Sin unir</th><th>I sim.</th></tr></thead><tbody>${body}</tbody></table>`;
  if(keepInput&&pane.querySelector('[data-net-table]')){pane.querySelector('[data-net-table]').innerHTML=table;return;}
  pane.innerHTML=`<div class="pcb-pane-head"><input data-net-search placeholder="Filtrar redes…" aria-label="Filtrar redes" value="${esc(this.netFilter)}"><span>${stats.size} redes</span></div><div data-net-table class="pcb-scroll">${table}</div>`;
 }
 renderRules(){
  const pane=this.api.dock.pane('rules'),r=this.rules;
  const num=(key,label,step=.01)=>`<label class="pcb-prop"><span>${label}</span><input type="number" step="${step}" min="0" data-rule="${key}" value="${r[key]}"></label>`;
  pane.innerHTML=`<div class="pcb-rules"><section><h3>Mínimos del fabricante</h3>${num('minClearance','Separación (mm)')}${num('minTrackWidth','Ancho de pista (mm)')}${num('minViaDiameter','Diámetro de vía (mm)')}${num('minViaAnnular','Anillo anular (mm)')}${num('minThroughHole','Taladro (mm)')}${num('minHoleToHole','Agujero a agujero (mm)')}${num('minHoleClearance','Agujero a cobre (mm)')}${num('minEdgeClearance','Cobre al borde (mm)')}</section><section class="pcb-classes"><h3>Clases de red</h3><table class="pcb-table wide"><thead><tr><th>Clase</th><th>Separación</th><th>Pista</th><th>Vía</th><th>Taladro</th><th></th></tr></thead><tbody>${r.classes.map((c,i)=>`<tr><td><input data-class="${i}" data-field="name" value="${esc(c.name)}"${i?'':' readonly'}></td>${['clearance','trackWidth','viaDiameter','viaDrill'].map(f=>`<td><input type="number" step="0.01" min="0" data-class="${i}" data-field="${f}" value="${c[f]}"></td>`).join('')}<td>${i?`<button type="button" data-class-remove="${i}" aria-label="Quitar clase">×</button>`:''}</td></tr>`).join('')}</tbody></table><button type="button" data-class-add>Agregar clase</button><h3>Corriente</h3>${num('copperOz','Cobre (oz/ft²)',.5)}${num('temperatureRise','Aumento admitido (°C)',1)}</section><section class="pcb-calc"><h3>Calculadora</h3><label class="pcb-prop"><span>Corriente (A)</span><input type="number" step="0.1" min="0" data-calc="current" value="1"></label><label class="pcb-prop"><span>Ancho de pista (mm)</span><input type="number" step="0.05" min="0" data-calc="width" value="0.25"></label><label class="pcb-prop"><span>Altura al plano (mm)</span><input type="number" step="0.05" min="0" data-calc="height" value="1.5"></label><dl class="pcb-stats" data-calc-out></dl></section></div>`;
  this.renderCalc();
 }
 renderCalc(){
  const pane=this.api.dock.pane('rules'),v=name=>Number(pane.querySelector(`[data-calc=${name}]`)?.value)||0,r=this.rules;
  const out=pane.querySelector('[data-calc-out]');
  if(!out)return;
  const opts={oz:r.copperOz,rise:r.temperatureRise},external=ipcWidth(v('current'),opts),internal=ipcWidth(v('current'),{...opts,internal:true});
  out.innerHTML=`<dt>Ancho externo</dt><dd>${fixed(external,3)} mm</dd><dt>Ancho interno</dt><dd>${fixed(internal,3)} mm</dd><dt>Admite</dt><dd>${fixed(ipcCurrent(v('width'),opts),2)} A</dd><dt>Impedancia</dt><dd>${fixed(microstripImpedance(v('width'),v('height'),{oz:r.copperOz}),1)} Ω</dd>`;
 }
 rulesChange(e){
  const t=e.target,r=this.rules;
  if(t.dataset.rule){const v=Number(t.value);if(Number.isFinite(v)&&v>=0){r[t.dataset.rule]=v;this.markDirty();}}
  if(t.dataset.class!==undefined){const c=r.classes[Number(t.dataset.class)],f=t.dataset.field;if(f==='name'){if(t.value)c.name=t.value.slice(0,40);}else{const v=Number(t.value);if(v>0)c[f]=v;}this.markDirty();this.syncToolbar();}
  this.renderCalc();
 }
 rulesClick(e){
  if(e.target.closest('[data-class-add]')){const base=this.rules.classes[0];this.rules.classes.push({...base,name:`Clase ${this.rules.classes.length}`,nets:[]});this.markDirty();this.renderRules();}
  const b=e.target.closest('[data-class-remove]');
  if(b){this.rules.classes.splice(Number(b.dataset.classRemove),1);this.markDirty();this.renderRules();}
 }
 renderFab(){
  const pane=this.api.dock.pane('fab'),b=this.board;
  if(!b){pane.innerHTML='<p class="pcb-note">Sin placa.</p>';return;}
  const s=boardStats(b),unfilled=b.zones.filter(z=>!z.keepout&&!zoneFills(z).length).length,open=this.editor.links?.open??0,errors=this.violations.filter(v=>v.severity==='error').length;
  const check=(ok,text)=>`<li class="${ok?'ok':'bad'}">${text}</li>`;
  pane.innerHTML=`<div class="pcb-fab"><section><h3>Antes de fabricar</h3><ul class="pcb-checklist">${check(s.width>0,s.width>0?`Contorno de ${fixed(s.width,2)} × ${fixed(s.height,2)} mm`:'Falta el contorno de la placa')}${check(!open,open?`${open} conexiones abiertas`:'Todas las redes conectadas')}${check(!unfilled,unfilled?`${unfilled} zonas sin rellenar`:'Zonas rellenadas')}${check(this.drcTime!==undefined&&!errors,this.drcTime===undefined?'DRC sin ejecutar':errors?`${errors} errores de DRC`:'DRC sin errores')}</ul></section><section><h3>Salidas</h3><div class="pcb-fab-actions"><button type="button" class="primary" data-fab="gerber">Gerber y taladro (ZIP)</button><button type="button" data-fab="bom">Lista de materiales</button><button type="button" data-fab="cpl">Posiciones (pick and place)</button><button type="button" data-fab="kicad">Proyecto KiCad…</button><button type="button" data-fab="pcb">Archivo .kicad_pcb</button><button type="button" data-fab="png">Imagen de la placa (PNG)</button></div></section><section><h3>Placa</h3><dl class="pcb-stats"><dt>Capas</dt><dd>${s.layers}</dd><dt>Agujeros</dt><dd>${s.holes} en ${s.tools} diámetros</dd><dt>Huellas SMD</dt><dd>${s.smd} de ${s.footprints}</dd></dl></section></div>`;
 }
 partNames(){
  const out=new Map();
  for(const c of this.api.project().components)if(c.part)out.set(c.ref,c.part);
  return out;
 }
 async fabAction(kind){
  const b=this.board,name=this.api.project().name||'placa',safe=name.replace(/[^\p{L}\p{N}_.-]+/gu,'_');
  if(kind==='gerber'){
   const files=fabricationFiles(b,{name:safe,parts:this.partNames()});
   await this.api.download(zipFiles(files),`${safe}-fabricacion.zip`,'zip');
  }else if(kind==='bom')await this.api.download(bomCsv(b,this.partNames()),`${safe}-BOM.csv`,'text/csv');
  else if(kind==='cpl')await this.api.download(placementCsv(b),`${safe}-CPL.csv`,'text/csv');
  else if(kind==='pcb')await this.api.download(this.serialize(),`${safe}.kicad_pcb`,'kicad_pcb');
  else if(kind==='kicad')await this.saveKicad();
  else if(kind==='png'){
   this.view.paint();
   const blob=await new Promise(resolve=>this.view.canvas.toBlob(resolve,'image/png'));
   await this.api.download(await blob.arrayBuffer(),`${safe}-placa.png`,'image/png');
  }
 }

 // ---- autorouter ----------------------------------------------------------------
 async autoroute(){
  if(this.router){this.router.terminate();this.router=null;this.setRouting(null);this.api.toast('Autoruteo cancelado.');return;}
  let input;
  try{input=routingInput(this.board,this.rules,{skipPlanes:true});}
  catch(error){this.api.toast(error.message);return;}
  if(!input.jobs.length&&!input.stitches.length){this.api.toast('No hay redes abiertas para rutear.');return;}
  const worker=new Worker(new URL('./router-worker.mjs',import.meta.url),{type:'module'});
  this.router=worker;
  this.setRouting(`0 de ${input.jobs.length}`);
  worker.onmessage=({data})=>{
   if(data.progress){this.setRouting(`${data.progress.done} de ${data.progress.total}`);return;}
   worker.terminate();this.router=null;this.setRouting(null);
   if(data.error){this.api.toast('Autoruteo: '+data.error);return;}
   const r=data.result,before=this.editor.snapshot(),b=this.board;
   b.tracks=[...b.tracks,...r.tracks.map(t=>makeSegment(b,t)),...r.vias.map(v=>makeVia(b,v))];
   this.editor.commit(before);
   if(b.zones.some(z=>!z.keepout))this.editor.fill();
   this.api.toast(`Ruteadas ${r.routed} de ${r.total} redes · ${r.tracks.length} tramos · ${r.vias.length} vías`);
   if(r.failed.length)this.api.log?.(`Autoruteo incompleto: ${r.failed.join(', ')}`,'warning');
  };
  worker.onerror=e=>{worker.terminate();this.router=null;this.setRouting(null);this.api.toast('Autoruteo: '+e.message);};
  worker.postMessage({input,options:{}});
 }
 setRouting(text){const b=this.bar.querySelector('[data-pcb-do=route]');b.textContent=text?`Cancelar (${text})`:'Autorutear';b.classList.toggle('busy',!!text);}

 // ---- 3D ------------------------------------------------------------------------
 async show3d(){
  if(!this.board)return;
  if(!this.view3d){
   const {Board3D}=await import('./view3d.mjs');
   const box=document.createElement('div');box.className='pcb-3d';this.stage.append(box);
   const {ModelSource}=await import('./models-source.mjs');
   const source=ModelSource.available(this.api.desktop)?new ModelSource(this.api.desktop):null;
   this.view3d=new Board3D(box,{notify:t=>this.api.toast(t),models:source,status:t=>{if(t)this.api.setStatus(t);else this.api.restoreStatus();}});
   // Without the desktop shell there are no files to read.
   this.$('[data-view3d-files]').closest('label').hidden=!source;
  }
  this.view3d.host.hidden=false;
  this.view3d.resize();
  if(this.view3dStale){this.view3d.setBoard(this.board);this.view3dStale=false;}
  this.view3d.start();
 }
 hide3d(){if(this.view3d){this.view3d.host.hidden=true;this.view3d.stop();}}

 // ---- project -------------------------------------------------------------------
 afterRender(){if(this.mode!=='schematic'){this.updateCounts();this.api.setStatus(this.toolHint());}}
 selectAll(){if(this.board)this.editor.select([...this.board.footprints,...this.board.tracks]);}
 serialize(){return this.board?writeBoard(this.board):this.boardText;}
 // The board travels with the project file but stays out of the schematic undo stack.
 document(){
  const text=this.serialize();
  return text?{board:text,rules:this.rules,...(this.pro?{pro:this.pro}:{})}:null;
 }
 attach(project){const doc=this.document();return doc?{...project,pcb:doc}:project;}
 load(project){
  const pcb=project.pcb;
  this.board=null;this.boardText=pcb?.board||null;this.rules=normalizeRules(pcb?.rules);this.pro=pcb?.pro||null;this.editor.rules=this.rules;this.dirty=false;this.violations=[];this.drcTime=undefined;this.editor.markers=[];
  this.api.dock.badge('drc',0);
  delete project.pcb;
  if(this.mode!=='schematic'){this.ensureBoard();if(!this.board){this.editor.setBoard(null);this.view.setBoard(null);}this.renderEmpty();this.renderSide();this.renderInspector();this.renderDock();this.updateCounts();}
  else{this.editor.board=null;this.view.board=null;}
 }
 async openKicad(){
  const api=this.api.desktop;
  if(!api?.openKicad){this.openKicadWeb();return;}
  try{
   const bundle=await api.openKicad();
   if(bundle)await this.importBundle(bundle);
  }catch(error){this.api.toast('No se pudo abrir: '+error.message);}
 }
 openKicadWeb(){
  const input=document.createElement('input');input.type='file';input.multiple=true;input.accept='.kicad_pcb,.kicad_pro,.kicad_sch';
  input.onchange=async()=>{
   const bundle={name:'',sheets:[]};
   for(const f of input.files){
    const text=await f.text(),base=f.name.replace(/\.[^.]+$/,'');
    if(f.name.endsWith('.kicad_pcb')){bundle.pcb=text;bundle.name=base;}
    else if(f.name.endsWith('.kicad_pro'))bundle.pro=text;
    else if(f.name.endsWith('.kicad_sch'))bundle.sheets.push({name:f.name,text});
   }
   await this.importBundle(bundle);
  };
  input.click();
 }
 async importBundle(bundle){
  const {importSchematic}=await import('./kicad-sch.mjs');
  let project=null;
  if(bundle.sheets?.length){try{project=importSchematic(bundle.sheets,bundle.name);for(const warning of project.warnings||[])this.api.log?.(warning);}catch(error){this.api.toast('Esquema no importado: '+error.message);}}
  // A board alone starts a project of its own: it has nothing to do with the open sheet.
  project??=bundle.pcb?{version:1,id:crypto.randomUUID(),name:String(bundle.name||'Proyecto KiCad').slice(0,100),description:'Importado de KiCad',components:[],wires:[]}:null;
  // A schematic that cannot be shown must never cost the board.
  if(project){
   try{this.api.replaceProject(project);}
   catch(error){
    this.api.toast('Esquema no importado: '+error.message);
    this.api.log?.('Esquema no importado: '+error.message);
    try{this.api.replaceProject({version:1,id:crypto.randomUUID(),name:String(bundle.name||'Proyecto KiCad').slice(0,100),description:'',components:[],wires:[]});}catch{}
   }
  }
  if(bundle.pro){this.rules=normalizeRules(rulesFromPro(bundle.pro));this.pro=bundle.pro;this.editor.rules=this.rules;}
  if(bundle.pcb){
   const board=readBoard(bundle.pcb);
   this.setBoard(board);
   if(this.mode==='schematic')await this.setMode('pcb');
   this.renderEmpty();
   this.api.toast(`Proyecto abierto: ${bundle.name} · ${board.footprints.length} huellas`);
  }else if(project)this.api.toast(`Esquema abierto: ${bundle.name}`);
 }
 async saveKicad(){
  const {exportSchematic}=await import('./kicad-sch.mjs');
  const project=this.api.project(),name=(project.name||'proyecto').replace(/[^\p{L}\p{N}_-]+/gu,'_');
  const files={[`${name}.kicad_pro`]:projectFile(name,this.rules,this.pro),[`${name}.kicad_sch`]:exportSchematic(project,name)};
  if(this.board)files[`${name}.kicad_pcb`]=this.serialize();
  const api=this.api.desktop;
  if(api?.saveKicad){
   try{const result=await api.saveKicad({name,files});if(result)this.api.toast(`Proyecto KiCad guardado en ${result.folder}`);}
   catch(error){this.api.toast('No se pudo guardar: '+error.message);}
  }else await this.api.download(zipFiles(new Map(Object.entries(files))),`${name}-kicad.zip`,'zip');
 }
 commands(){
  const entry=(label,run,keywords='',key='')=>({group:'Placa',label,run,keywords,key});
  const list=[
   entry('Ver esquema',()=>this.setMode('schematic'),'schematic vista','F6'),
   entry('Ver placa',()=>this.setMode('pcb'),'pcb board layout','F7'),
   entry('Ver placa en 3D',()=>this.setMode('3d'),'3d render modelo','F8'),
   entry('Abrir proyecto KiCad…',()=>this.openKicad(),'kicad importar kicad_pcb kicad_sch'),
   entry('Exportar proyecto KiCad…',()=>this.saveKicad(),'kicad exportar kicad_pro'),
  ];
  if(this.board||this.boardText)list.push(
   entry('Actualizar placa desde el esquema',()=>{this.setMode('pcb');this.syncDialog();},'netlist update sincronizar'),
   entry('Autorutear',()=>{this.setMode('pcb');this.autoroute();},'autorouter ruteo'),
   entry('Rellenar zonas',()=>this.editor.fill(),'pour planos cobre','B'),
   entry('Verificar reglas de diseño (DRC)',()=>{this.setMode('pcb');this.action('drc');},'drc errores'),
   entry('Exportar Gerber y taladro',()=>this.fabAction('gerber'),'fabricacion gerber drill excellon zip'),
   entry('Exportar lista de materiales de la placa',()=>this.fabAction('bom'),'bom csv'),
   entry('Exportar posiciones',()=>this.fabAction('cpl'),'pick place cpl montaje'),
  );
  return list;
 }
 // Footprint choice in the properties of a schematic component.
 decorateInspector(host,c){
  const options=packageOptions(c.type,pins(c).length);
  if(!options.length)return;
  const label=document.createElement('label');label.className='part-field footprint-field';
  const custom=c.footprint&&!options.some(o=>o.id===c.footprint)?[{id:c.footprint}]:[];
  label.innerHTML=`Huella<select data-footprint aria-label="Huella del componente">${[...options,...custom].map(o=>`<option value="${esc(o.id)}"${o.id===(c.footprint||options[0].id)?' selected':''}>${esc(o.id.split(':').pop())}</option>`).join('')}</select>`;
  label.querySelector('select').addEventListener('change',e=>this.api.setComponentFootprint(c.id,e.target.value===options[0].id?'':e.target.value));
  const onBoard=(this.board||this.boardText)&&this.mode==='schematic';
  if(onBoard){
   const go=document.createElement('button');go.type='button';go.className='footprint-go';go.textContent='Ver en la placa';
   go.addEventListener('click',async e=>{e.preventDefault();await this.setMode('pcb');const fp=this.board?.footprints.find(f=>f.path?.endsWith(c.id)||f.ref===c.ref);if(fp)this.editor.findReference(fp.ref);else this.api.toast(`${c.ref} todavía no está en la placa.`);});
   label.append(go);
  }
  host.querySelector('.property-tabs').before(label);
 }
 // Boards survive a closed window, like the schematic does. A board with its copper
 // fills runs to a few megabytes, which is about what browser storage holds.
 autosave(){
  clearTimeout(this.autosaveTimer);
  this.autosaveTimer=setTimeout(()=>{
   try{
    const items=this.board?this.board.tracks.length+this.board.footprints.length*20:0;
    if(items>40000){localStorage.removeItem('circuitlab-board');return;}
    const text=this.serialize();
    if(text&&text.length<4e6)localStorage.setItem('circuitlab-board',JSON.stringify({id:this.api.project().id,board:text,rules:this.rules}));
    else localStorage.removeItem('circuitlab-board');
   }catch{try{localStorage.removeItem('circuitlab-board');}catch{}}
  },800);
 }
 restore(project){
  try{
   const saved=JSON.parse(localStorage.getItem('circuitlab-board')||'null');
   if(saved?.id===project.id&&typeof saved.board==='string'){this.boardText=saved.board;this.rules=normalizeRules(saved.rules);this.editor.rules=this.rules;}
  }catch{}
 }
}
export {buildFootprint,footprintFromText};
