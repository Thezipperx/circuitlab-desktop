import {icon} from './icons.mjs';
const storageKey='circuitlab-scope-window';
const finite=(value,fallback)=>typeof value==='number'&&Number.isFinite(value)?value:fallback;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

// Geometry is stored separately from circuit data and always checked against
// the currently available workbench, including after changing screen size.
export function scopeWindowRect(value={},bounds={width:1280,height:720}){
 const width=Math.max(1,finite(bounds.width,1280)),height=Math.max(1,finite(bounds.height,720));
 const margin=Math.min(8,width/4,height/4),availableWidth=width-2*margin,availableHeight=height-2*margin;
 const w=clamp(finite(value?.w,Math.min(760,availableWidth)),Math.min(460,availableWidth),availableWidth);
 const h=clamp(finite(value?.h,Math.min(420,availableHeight)),Math.min(340,availableHeight),availableHeight);
 return {x:clamp(finite(value?.x,width-w-margin),margin,width-w-margin),y:clamp(finite(value?.y,height-h-36),margin,height-h-margin),w,h};
}
export function scopeWindowState(value={},bounds){
 const rect=scopeWindowRect(value?.rect,bounds);
 return {mode:value?.mode==='docked'?'docked':'floating',open:value?.open===true,minimized:value?.minimized===true,maximized:value?.maximized===true,rect,minimizedRect:value?.minimizedRect?scopeMinimizedRect(value.minimizedRect,bounds):null};
}
export function scopeMinimizedRect(value={},bounds={width:1280,height:720}){
 const width=Math.max(1,finite(bounds.width,1280)),height=Math.max(1,finite(bounds.height,720)),margin=Math.min(8,width/4,height/4);
 const w=Math.min(320,width-2*margin),h=Math.min(40,height-2*margin);
 return {x:clamp(finite(value?.x,margin),margin,width-w-margin),y:clamp(finite(value?.y,margin),margin,height-h-margin),w,h};
}

export class ScopeWindow{
 constructor({document=globalThis.document,window=globalThis.window,onChange=()=>{},storageKey:key=storageKey,defaults={}}={}){
  this.full=false;this.document=document;this.window=window;this.onChange=onChange;this.storageKey=key;
  this.board=document.querySelector('.workbench');this.element=document.querySelector('.instruments');
  this.heading=this.element.querySelector('.instrument-heading');this.toggle=document.getElementById('scope-toggle');
  this.opener=document.getElementById('scope-window-open');this.resizer=document.querySelector('.scope-resizer');
  this.home=this.element.parentElement;this.anchor=document.createComment('Osciloscopio acoplado');this.home.insertBefore(this.anchor,this.element);
  this.element.id='scope-window';this.element.classList.add('scope-window');this.element.setAttribute('role','region');this.element.setAttribute('aria-labelledby','scope-toggle');
  this.heading.tabIndex=0;this.heading.setAttribute('aria-label','Mover osciloscopio con flechas; doble clic para maximizar');this.heading.title='Arrastrar para mover · doble clic para maximizar';
  const tools=this.element.querySelector('.instrument-tabs');tools.classList.add('scope-window-toolbar');this.element.insertBefore(tools,this.heading.nextSibling);
  this.controls=document.createElement('div');this.controls.className='scope-window-controls';this.heading.append(this.controls);
  this.buttons={};for(const [name,label,symbol]of [['dock','Acoplar osciloscopio','attach'],['minimize','Minimizar osciloscopio','minus'],['maximize','Maximizar osciloscopio','maximize'],['close','Cerrar osciloscopio','close']]){
   const button=document.createElement('button');button.type='button';button.id='scope-window-'+name;button.innerHTML=icon(symbol);button.title=label;button.setAttribute('aria-label',label);button.setAttribute('aria-controls','scope-window');this.controls.append(button);this.buttons[name]=button;
  }
  this.grip=document.createElement('div');this.grip.className='scope-window-resize';this.grip.tabIndex=0;this.grip.setAttribute('role','button');this.grip.setAttribute('aria-label','Redimensionar osciloscopio con las flechas');this.grip.title='Arrastrar para redimensionar · flechas para ajustar';this.element.append(this.grip);
  let saved={};try{saved=JSON.parse(window.localStorage.getItem(key)||'{}');}catch{}
  this.state=scopeWindowState({...defaults,...saved},this.bounds());
  this.opener.onclick=()=>{if(!this.state.open||this.state.minimized)this.open();else this.minimize();};
  this.toggle.onclick=event=>{if(this.skipToggleClick){this.skipToggleClick=false;if(event?.detail!==0){event?.preventDefault();return;}}this.state.minimized?this.open({focus:false}):this.minimize();};
  this.buttons.close.onclick=()=>this.close();this.buttons.minimize.onclick=()=>this.state.minimized?this.open({focus:false}):this.minimize();
  this.buttons.maximize.onclick=()=>this.maximize();this.buttons.dock.onclick=()=>this.dock();
  this.heading.addEventListener('dblclick',event=>{if(!event.target.closest('button,input,select,summary'))this.maximize();});
  this.bindPointer(this.heading,'move');this.bindPointer(this.grip,'resize');
  this.heading.addEventListener('keydown',event=>{if(event.target===this.heading||this.state.minimized&&event.target.closest('#scope-toggle'))this.adjust(event,'move');});
  this.grip.addEventListener('keydown',event=>this.adjust(event,'resize'));
  this.element.addEventListener('keydown',event=>{
   if(event.key==='Escape'&&!event.target.matches('input,select,textarea')){event.preventDefault();event.stopPropagation();const menus=[...this.element.querySelectorAll('details[open]')];if(menus.length){menus.forEach(menu=>menu.open=false);this.toggle.focus({preventScroll:true});}else this.close();}
   // Instrument keyboard interactions must never delete a selected component.
   if(['Delete','Backspace'].includes(event.key)&&!event.target.matches('input,select,textarea'))event.stopPropagation();
  });
  // Upwards it opens 38 px over its button, clear of the panel's own heading (.hud-popover in shell.css).
  for(const menu of this.element.querySelectorAll('.scope-menu'))menu.addEventListener('toggle',()=>{
   if(!menu.open)return;const r=menu.getBoundingClientRect(),board=this.board.getBoundingClientRect(),below=board.top+board.height-r.bottom-10,above=r.top-board.top-43,need=Math.max(240,(menu.querySelector?.('.hud-popover')?.scrollHeight||0)+4),down=below>=need||below>=above;
   menu.style.setProperty('--scope-menu-top',down?'calc(100% + 5px)':'auto');menu.style.setProperty('--scope-menu-bottom',down?'auto':'calc(100% + 5px)');menu.style.setProperty('--scope-menu-max-height',Math.max(40,Math.max(down?below:above,0))+'px');
  });
  this.resize=()=>{this.state.rect=scopeWindowRect(this.state.rect,this.bounds());this.apply();};
  window.addEventListener('resize',this.resize);
  if(window.ResizeObserver){this.observer=new window.ResizeObserver(this.resize);this.observer.observe(this.board);}
  this.apply();
 }
 bounds(){const r=this.board.getBoundingClientRect();return {width:r.width,height:r.height};}
 open({focus=true}={}){this.state.open=true;this.state.minimized=false;this.apply();if(focus)this.toggle.focus({preventScroll:true});}
 close(){const focused=this.element.contains(this.document.activeElement);this.state.open=false;this.closeMenus();this.apply();if(focused)this.opener.focus({preventScroll:true});}
 minimize(){this.state.open=true;this.state.minimized=!this.state.minimized;this.closeMenus();this.apply();this.toggle.focus({preventScroll:true});}
 maximize(){this.state.open=true;this.state.minimized=false;this.state.maximized=!this.state.maximized;this.state.mode='floating';this.closeMenus();this.apply();}
 dock(){this.state.mode=this.state.mode==='floating'?'docked':'floating';this.state.maximized=false;this.state.open=true;this.closeMenus();this.apply();}
 /** Docked, over the whole workbench or sharing it with the schematic. */
 toggleFull(){if(this.state.mode!=='docked')return;this.state.open=true;this.state.minimized=false;this.full=!this.full;this.closeMenus();this.apply();}
 closeMenus(){this.element.querySelectorAll('details[open]').forEach(menu=>menu.open=false);}
 apply({save=true}={}){
  const s=this.state,b=this.bounds(),floating=s.mode==='floating';
  // Out of the way, or in a window of its own, it gives the schematic its place back.
  this.full=this.full&&!floating&&s.open&&!s.minimized;this.board.classList.toggle('dock-full',this.full);const large=s.maximized||this.full;s.rect=scopeWindowRect(s.rect,b);
  const parent=floating?this.board:this.home;if(this.element.parentElement!==parent){if(floating)parent.append(this.element);else parent.insertBefore(this.element,this.anchor.nextSibling);}
  this.element.hidden=!s.open;this.element.classList.toggle('scope-floating',floating);this.element.classList.toggle('scope-minimized',s.minimized);this.element.classList.toggle('scope-maximized',s.maximized&&!s.minimized);
  this.board.classList.toggle('scope-open',s.open&&!s.minimized);this.resizer.hidden=floating||!s.open||s.minimized;
  const r=s.maximized?{x:8,y:8,w:Math.max(1,b.width-16),h:Math.max(1,b.height-16)}:s.rect;
  if(s.minimizedRect)s.minimizedRect=scopeMinimizedRect(s.minimizedRect,b);
  if(floating){const display=s.minimized?(s.minimizedRect=scopeMinimizedRect(s.minimizedRect||r,b)):r;Object.assign(this.element.style,{left:display.x+'px',top:display.y+'px',width:display.w+'px',height:display.h+'px'});}
  else{for(const property of ['left','top','width','height'])this.element.style.removeProperty(property);}
  this.toggle.setAttribute('aria-expanded',String(s.open&&!s.minimized));this.toggle.title=s.minimized?'Restaurar osciloscopio':'Minimizar osciloscopio';
  this.opener.setAttribute('aria-expanded',String(s.open&&!s.minimized));this.opener.setAttribute('aria-controls','scope-window');this.opener.setAttribute('aria-pressed',String(s.open&&!s.minimized));this.opener.title=s.open&&!s.minimized?'Minimizar osciloscopio':'Abrir osciloscopio';
  this.setButton('dock',floating?'Acoplar osciloscopio':'Separar osciloscopio',floating?'attach':'detach');this.setButton('minimize',s.minimized?'Restaurar osciloscopio':'Minimizar osciloscopio',s.minimized?'expand':floating?'minus':'collapse');this.setButton('maximize',large?'Restaurar tamaño del osciloscopio':'Maximizar osciloscopio',large?'restore':'maximize');
  this.buttons.maximize.setAttribute('aria-pressed',String(large));this.buttons.dock.setAttribute('aria-pressed',String(!floating));this.grip.hidden=!floating||s.minimized||s.maximized;
  if(save){try{this.window.localStorage.setItem(this.storageKey,JSON.stringify(s));}catch{}}
  if(s.open&&!s.minimized)this.onChange();
 }
 setButton(name,label,symbol){const button=this.buttons[name];button.title=label;button.setAttribute('aria-label',label);this.drawn??={};if(this.drawn[name]!==symbol){this.drawn[name]=symbol;button.innerHTML=icon(symbol);}}
 bindPointer(target,kind){
  let drag=null;
  target.addEventListener('pointerdown',event=>{
   const title=event.target.closest('#scope-toggle'),minimized=this.state.minimized;
   if(title)this.skipToggleClick=false;
   if(drag||event.button!==0||this.state.mode!=='floating'||this.state.maximized&&!minimized||kind==='resize'&&minimized||kind==='move'&&event.target.closest('button,input,select,summary')&&!(minimized&&title))return;
   drag={pointerId:event.pointerId,x:event.clientX,y:event.clientY,rect:{...(minimized?this.state.minimizedRect:this.state.rect)},minimized,title,capture:title||target,moved:false};drag.capture.setPointerCapture(event.pointerId);if(!title)event.preventDefault();
  });
  target.addEventListener('pointermove',event=>{if(!drag||event.pointerId!==drag.pointerId)return;const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
   if(this.state.minimized!==drag.minimized||this.state.mode!=='floating'){drag=null;return;}
   if(!drag.moved&&Math.hypot(dx,dy)<4)return;drag.moved=true;event.preventDefault();
   const next=kind==='move'?{...drag.rect,x:drag.rect.x+dx,y:drag.rect.y+dy}:{...drag.rect,w:drag.rect.w+dx,h:drag.rect.h+dy};
   if(drag.minimized)this.state.minimizedRect=scopeMinimizedRect(next,this.bounds());else this.state.rect=scopeWindowRect(next,this.bounds());this.apply({save:false});
  });
  const finish=event=>{if(!drag||event.pointerId!==drag.pointerId)return;if(drag.moved&&drag.title)this.skipToggleClick=true;drag=null;this.apply();};target.addEventListener('pointerup',finish);target.addEventListener('pointercancel',finish);target.addEventListener('lostpointercapture',event=>{if(drag&&event.target===drag.capture&&!drag.capture.hasPointerCapture?.(event.pointerId))finish(event);});
 }
 adjust(event,kind){
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)||this.state.mode!=='floating'||this.state.maximized&&!this.state.minimized||kind==='resize'&&this.state.minimized)return;
  event.preventDefault();event.stopPropagation();const amount=event.shiftKey?30:10,dx=event.key==='ArrowRight'?amount:event.key==='ArrowLeft'?-amount:0,dy=event.key==='ArrowDown'?amount:event.key==='ArrowUp'?-amount:0,r=this.state.minimized?this.state.minimizedRect:this.state.rect;
  const next=kind==='move'?{...r,x:r.x+dx,y:r.y+dy}:{...r,w:r.w+dx,h:r.h+dy};
  if(this.state.minimized)this.state.minimizedRect=scopeMinimizedRect(next,this.bounds());else this.state.rect=scopeWindowRect(next,this.bounds());this.apply();
 }
}
