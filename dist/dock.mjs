// Bottom panel of the workspace. Instruments and results live here as tabs, next
// to the schematic instead of on top of it, and share one resizable height.
const panes=[['scope','Osciloscopio'],['analysis','Análisis'],['readings','Mediciones'],['problems','Problemas'],['log','Registro']];

export class Dock{
 constructor({section,scopeWindow,board,onShow=()=>{}}){
  Object.assign(this,{section,scopeWindow,board,onShow});
  this.active='scope';this.panes=new Map();
  const heading=section.querySelector('.instrument-heading'),toolbar=section.querySelector('.scope-window-toolbar');
  const scope=this.createPane('scope');
  const side=document.createElement('div');side.className='scope-side';
  const main=document.createElement('div');main.className='scope-main';
  side.append(section.querySelector('.channel-rails'),section.querySelector('.scope-quick'));
  main.append(toolbar,section.querySelector('.scope-body'));
  scope.append(side,main);
  this.createPane('analysis');
  this.createPane('readings').append(section.querySelector('#readings-body'));
  this.createPane('problems').className+=' dock-list';
  this.createPane('log').className+=' dock-list';
  section.querySelector('#readings-body').hidden=false;
  this.nav=document.createElement('nav');this.nav.className='dock-tabs';this.nav.setAttribute('role','tablist');this.nav.setAttribute('aria-label','Panel inferior');
  this.nav.innerHTML=panes.map(([id,name])=>`<button type="button" role="tab" data-pane="${id}" data-mode="${id==='log'?'both':'schematic'}" aria-selected="${id==='scope'}">${name}<b hidden></b></button>`).join('');
  heading.prepend(this.nav);
  this.nav.addEventListener('click',e=>{const b=e.target.closest('[data-pane]');if(b)this.show(b.dataset.pane);});
  // A click on the strip that does not hit a control collapses or restores it.
  heading.addEventListener('dblclick',e=>{if(this.docked&&!e.target.closest('button,select,input')){e.stopImmediatePropagation();this.toggleFull();}},true);
  scopeWindow.buttons.maximize.addEventListener('click',e=>{if(this.docked){e.stopImmediatePropagation();this.toggleFull();}},true);
  scopeWindow.opener.addEventListener('click',e=>{e.stopImmediatePropagation();this.togglePane('scope');},true);
  section.dataset.pane='scope';
 }
 get docked(){return this.scopeWindow.state.mode==='docked';}
 get collapsed(){const s=this.scopeWindow.state;return !s.open||s.minimized;}
 // Panes of another view of the project stay registered, out of sight.
 addPane(id,label,mode){
  const pane=this.createPane(id),button=document.createElement('button');
  button.type='button';button.setAttribute('role','tab');button.dataset.pane=id;button.dataset.mode=mode;button.setAttribute('aria-selected','false');button.hidden=true;button.innerHTML=`${label}<b hidden></b>`;
  this.nav.insertBefore(button,this.nav.querySelector('[data-pane=log]'));
  return pane;
 }
 setMode(mode){
  this.mode=mode;
  const remembered=this.remember??={};
  remembered[this.currentMode||'schematic']=this.active;
  this.currentMode=mode;
  let visible=false;
  for(const b of this.nav.querySelectorAll('[data-pane]')){b.hidden=!(b.dataset.mode===mode||b.dataset.mode==='both');if(!b.hidden&&b.dataset.pane===this.active&&b.dataset.mode!=='both')visible=true;}
  const next=visible?this.active:remembered[mode]||(mode==='pcb'?'drc':'scope');
  const collapsed=this.collapsed;
  this.active=next;this.section.dataset.pane=next;this.board.dataset.dock=next;
  for(const b of this.nav.querySelectorAll('[data-pane]'))b.setAttribute('aria-selected',String(b.dataset.pane===next));
  if(!collapsed)this.onShow(next);
  this.onPane?.(next);
 }
 createPane(name){const pane=document.createElement('div');pane.className='dock-pane';pane.dataset.pane=name;this.section.append(pane);this.panes.set(name,pane);return pane;}
 pane(name){return this.panes.get(name);}
 show(name){
  this.active=name;this.section.dataset.pane=name;this.board.dataset.dock=name;
  for(const b of this.nav.querySelectorAll('[data-pane]'))b.setAttribute('aria-selected',String(b.dataset.pane===name));
  if(this.collapsed)this.scopeWindow.open({focus:false});
  this.onShow(name);this.onPane?.(name);
 }
 togglePane(name){if(!this.collapsed&&this.active===name)this.scopeWindow.minimize();else this.show(name);}
 toggleFull(){this.board.classList.toggle('dock-full');const full=this.board.classList.contains('dock-full');this.scopeWindow.buttons.maximize.setAttribute('aria-pressed',String(full));this.onShow(this.active);}
 badge(name,count,level=''){
  const b=this.nav.querySelector(`button[data-pane="${name}"] b`);
  if(!b)return;
  b.hidden=!count;b.textContent=count>99?'99+':String(count);b.dataset.level=level;
 }
}
