// The window of the examples: a grid of cards with a picture of each circuit, by category and by words.
// The pictures are drawn as they come into view.
import {examples,loadExample} from './examples.mjs';
import {largeExamples,loadLargeExample} from './large-examples.mjs';
import {thumbnail} from './thumbnail.mjs';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const plain=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
export const allExamples=[...examples.map(e=>({...e,category:e.category||'Prácticas',large:false})),...largeExamples.map(e=>({...e,large:true}))];
const words=new Map(allExamples.map(e=>[e.id,plain([e.name,e.description,e.category,e.type||''].join(' '))]));
/** The examples of a category, or all of them, that have every word. */
export const findExamples=(text='',category='')=>{const wanted=plain(text).split(/\s+/).filter(Boolean);return allExamples.filter(e=>(!category||e.category===category)&&wanted.every(w=>words.get(e.id).includes(w)));};
export const openExample=async id=>{const e=allExamples.find(x=>x.id===id);return e?.large?loadLargeExample(id):loadExample(id);};
const first=['Prácticas','Circuitos grandes','Análisis','Microcontroladores'];
export const exampleCategories=[...new Set([...first,...allExamples.map(e=>e.category)])];

export class ExamplesWindow{
 constructor({document,modal,load,notify}){Object.assign(this,{document,modal,load,notify});this.pictures=new Map();this.category='';}
 element(id){return this.document.getElementById(id);}
 show(){
  this.modal('Ejemplos',`<div class="examples"><div class="examples-filters"><input id="example-search" type="search" placeholder="Buscar entre ${allExamples.length} circuitos…" aria-label="Buscar ejemplo" autocomplete="off"><div class="example-tabs" role="group" aria-label="Categorías">${['',...exampleCategories].map(c=>`<button data-example-category="${esc(c)}" aria-pressed="${c===this.category}">${esc(c||'Todos')} <i>${findExamples('',c).length}</i></button>`).join('')}</div></div><div class="example-grid" id="example-grid"></div></div>`,'wide');
  this.watcher?.disconnect();
  this.watcher=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(rows=>{for(const row of rows)if(row.isIntersecting){this.watcher.unobserve(row.target);this.draw(row.target);}},{root:this.element('dialog-content'),rootMargin:'200px'});
  this.element('example-search').addEventListener('input',()=>this.fill());
  this.element('dialog-content').querySelector('.example-tabs').addEventListener('click',e=>{const b=e.target.closest('[data-example-category]');if(!b)return;this.category=b.dataset.exampleCategory;for(const x of b.parentElement.children)x.setAttribute('aria-pressed',String(x===b));this.fill();});
  this.element('example-grid').addEventListener('click',e=>{const b=e.target.closest('[data-open-example]');if(b)this.open(b.dataset.openExample);});
  this.fill();this.element('example-search').focus();
 }
 fill(){
  const list=findExamples(this.element('example-search').value,this.category),grid=this.element('example-grid');
  grid.innerHTML=list.map(e=>`<button class="example-card" data-open-example="${esc(e.id)}"><span class="example-picture" data-picture="${esc(e.id)}"></span><b>${esc(e.name)}</b><span class="example-text">${esc(e.description)}</span><small>${esc(e.category)}${e.large?' · en vivo; completo, en unos '+esc(e.time):e.available===false?' · solo esquema':''}</small></button>`).join('')||'<p class="empty">Ningún ejemplo tiene esas palabras. Probá con el nombre de un componente.</p>';
  this.element('dialog-content').scrollTop=0;
  for(const spot of grid.querySelectorAll('[data-picture]'))if(this.watcher)this.watcher.observe(spot);
 }
 async draw(spot){
  const id=spot.dataset.picture;
  try{if(!this.pictures.has(id))this.pictures.set(id,thumbnail(await openExample(id)));spot.innerHTML=this.pictures.get(id);}catch{spot.textContent='Sin vista previa';}
 }
 async open(id){try{const project=await openExample(id);this.load(project);this.element('dialog').close();}catch(error){this.notify(error.message);}}
}
