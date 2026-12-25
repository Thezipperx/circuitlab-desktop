// The sheets of an imported project sit side by side on the canvas. This keeps their
// drawing behind the circuit and offers one tab per sheet.
import {pageMarkup} from './art.mjs';

export class PageView{
 constructor({layer,tabs,onSelect}){
  this.layer=layer;this.tabs=tabs;this.onSelect=onSelect;this.pages=null;this.signature='';this.active=-1;
  tabs.addEventListener('click',e=>{const b=e.target.closest('[data-page-tab]');if(b)this.select(Number(b.dataset.pageTab));});
  // The tabs scroll with the wheel and fade where there are more.
  tabs.addEventListener('wheel',e=>{if(!e.deltaX&&tabs.scrollWidth>tabs.clientWidth){tabs.scrollLeft+=e.deltaY;e.preventDefault();}},{passive:false});
  tabs.addEventListener('scroll',()=>this.fade());
  layer.addEventListener('dblclick',e=>{const link=e.target.closest('[data-page-link]');if(link)this.select(Number(link.dataset.pageLink));});
 }
 select(index){this.active=index;this.markTabs();this.onSelect();}
 markTabs(){
  for(const b of this.tabs.querySelectorAll('[data-page-tab]')){const on=Number(b.dataset.pageTab)===this.active;b.setAttribute('aria-selected',String(on));if(on)b.scrollIntoView?.({block:'nearest',inline:'center',behavior:'smooth'});}
  this.fade();
 }
 fade(){
  const t=this.tabs;if(!t.style?.setProperty)return;const before=t.scrollLeft>2,after=t.scrollLeft+t.clientWidth<t.scrollWidth-2;
  t.style.setProperty('--fade-start',before?'22px':'0px');t.style.setProperty('--fade-end',after?'22px':'0px');
 }
 update(project){
  const pages=project.pages||[],signature=JSON.stringify(pages.map(p=>[p.name,p.x,p.y,p.w,p.h]))+project.id;
  if(signature===this.signature&&pages.length===this.pages?.length){this.pages=pages;return;}
  const same=this.signature.endsWith(project.id)&&this.pages?.length===pages.length;
  this.pages=pages;this.signature=signature;
  this.layer.innerHTML=pages.map((p,i)=>pageMarkup(p,i,pages.length)).join('');
  // A cover sheet with nothing but boxes is not where the work is.
  if(!same)this.active=pages.length?Math.max(0,pages.findIndex(p=>p.parts>0)):-1;
  this.tabs.hidden=pages.length<2;
  const label=p=>p.name||'Raíz';
  this.tabs.innerHTML=pages.length<2?'':`<button data-page-tab="-1" role="tab" aria-selected="${this.active<0}" title="Todas las hojas">Todas</button>`+pages.map((p,i)=>`<button data-page-tab="${i}" role="tab" aria-selected="${i===this.active}" title="${esc(label(p))}">${esc(label(p))}</button>`).join('');
  this.fade();
 }
 // Where the view goes: the open sheet, or all of them.
 area(project){
  this.update(project);
  const pages=this.pages;
  if(!pages.length)return null;
  if(pages[this.active])return pages[this.active];
  const x=Math.min(...pages.map(p=>p.x)),y=Math.min(...pages.map(p=>p.y));
  return {x,y,w:Math.max(...pages.map(p=>p.x+p.w))-x,h:Math.max(...pages.map(p=>p.y+p.h))-y};
 }
}
const esc=text=>String(text).replace(/[&<>"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]));
// A rectangle fitted to the canvas with a small margin.
export function viewOf(area,box){
 const ratio=box.width/box.height,margin=Math.max(area.w,area.h)*.015;
 const x0=area.x-margin,y0=area.y-margin,w0=area.w+2*margin,h0=area.h+2*margin;
 const w=Math.max(w0,h0*ratio),h=w/ratio;
 return {x:x0+(w0-w)/2,y:y0+(h0-h)/2,w,h};
}
