import {ScopeBar} from './scope-bar.mjs';
import {icon} from './icons.mjs';
// Bottom panel of the workspace. Instruments and results live here as tabs, next
// to the schematic instead of on top of it, and share one resizable height.
const panes=[['scope','Osciloscopio'],['timed','Por tiempo'],['analysis','Análisis'],['advice','Componentes reales'],['board','Placa'],['protocol','Protocolo'],['readings','Mediciones'],['problems','Problemas'],['log','Registro']];

export class Dock{
 constructor({section,scopeWindow,board,onShow=()=>{}}){
  Object.assign(this,{section,scopeWindow,board,onShow});
  this.active='scope';this.panes=new Map();
  const heading=section.querySelector('.instrument-heading'),toolbar=section.querySelector('.scope-window-toolbar');
  const scope=this.createPane('scope');
  const main=document.createElement('div');main.className='scope-main';
  main.append(toolbar,section.querySelector('.scope-body'));scope.append(main);
  this.scopeBar=new ScopeBar({main,toolbar,channels:section.querySelector('.scope-channels'),quick:section.querySelector('.scope-quick')});
  this.createPane('timed');
  this.createPane('analysis');
  this.createPane('advice');
  this.createPane('board');
  this.createPane('protocol');
  this.createPane('readings').append(section.querySelector('#readings-body'));
  this.createPane('problems').className+=' dock-list';
  this.createPane('log').className+=' dock-list';
  section.querySelector('#readings-body').hidden=false;
  this.nav=document.createElement('nav');this.nav.className='dock-tabs';this.nav.setAttribute('role','tablist');this.nav.setAttribute('aria-label','Panel inferior');
  this.nav.innerHTML=panes.map(([id,name])=>`<button type="button" role="tab" data-pane="${id}" aria-selected="${id==='scope'}">${name}<b hidden></b></button>`).join('');
  heading.prepend(this.nav);
  // Each tab has its page of the help.
  this.ask=document.createElement('button');this.ask.type='button';this.ask.id='dock-help';this.ask.title='Cómo se usa esta pestaña';this.ask.setAttribute('aria-label',this.ask.title);this.ask.innerHTML=icon('help');this.ask.addEventListener('click',()=>this.onHelp?.(this.active));scopeWindow.controls.prepend(this.ask);
  this.nav.addEventListener('click',e=>{const b=e.target.closest('[data-pane]');if(b)this.show(b.dataset.pane);});
  // In a narrow window the tabs do not all fit: the wheel goes through them, and the edge with more of them fades.
  this.nav.addEventListener('wheel',e=>{if(e.deltaX||this.nav.scrollWidth<=this.nav.clientWidth)return;this.nav.scrollLeft+=e.deltaY;e.preventDefault();},{passive:false});
  this.nav.addEventListener('scroll',()=>this.edges());if(globalThis.ResizeObserver)new ResizeObserver(()=>this.reveal()).observe(this.nav);
  // A click on the strip that does not hit a control collapses or restores it.
  heading.addEventListener('dblclick',e=>{if(this.docked&&!e.target.closest('button,select,input')){e.stopImmediatePropagation();this.toggleFull();}},true);
  scopeWindow.buttons.maximize.addEventListener('click',e=>{if(this.docked){e.stopImmediatePropagation();this.toggleFull();}},true);
  scopeWindow.opener.addEventListener('click',e=>{e.stopImmediatePropagation();this.togglePane('scope');},true);
  section.dataset.pane='scope';
 }
 get docked(){return this.scopeWindow.state.mode==='docked';}
 get collapsed(){const s=this.scopeWindow.state;return !s.open||s.minimized;}
 createPane(name){const pane=document.createElement('div');pane.className='dock-pane';pane.dataset.pane=name;this.section.append(pane);this.panes.set(name,pane);return pane;}
 pane(name){return this.panes.get(name);}
 edges(){const n=this.nav;n.classList.toggle('more-before',n.scrollLeft>1);n.classList.toggle('more-after',n.scrollLeft+n.clientWidth<n.scrollWidth-1);}
 /** The open tab is always in sight. */
 reveal(){
  const n=this.nav,tab=n.querySelector('[aria-selected=true]');if(tab&&n.scrollWidth>n.clientWidth){const from=tab.offsetLeft-n.offsetLeft-24,to=from+tab.offsetWidth+48;if(from<n.scrollLeft)n.scrollLeft=from;else if(to>n.scrollLeft+n.clientWidth)n.scrollLeft=to-n.clientWidth;}
  this.edges();
 }
 show(name){
  this.active=name;this.section.dataset.pane=name;this.board.dataset.dock=name;
  for(const b of this.nav.querySelectorAll('[data-pane]'))b.setAttribute('aria-selected',String(b.dataset.pane===name));
  if(this.collapsed)this.scopeWindow.open({focus:false});
  this.reveal();this.onShow(name);this.onPane?.(name);
 }
 /** A tab that only some circuits have. */
 offer(name,shown){const tab=this.nav.querySelector(`button[data-pane="${name}"]`);if(!tab||tab.hidden===!shown)return;tab.hidden=!shown;this.reveal();if(!shown&&this.active===name){const was=this.collapsed;this.show('scope');if(was)this.scopeWindow.minimize();}}
 togglePane(name){if(!this.collapsed&&this.active===name)this.scopeWindow.minimize();else this.show(name);}
 toggleFull(){this.scopeWindow.toggleFull();this.onShow(this.active);}
 badge(name,count,level=''){
  const b=this.nav.querySelector(`button[data-pane="${name}"] b`);
  if(!b)return;
  b.hidden=!count;b.textContent=count>99?'99+':String(count);b.dataset.level=level;
 }
}
