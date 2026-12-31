// The blocks in the window: how one is made, the shelf where they are kept from one project to another, and the bar that says that what is
// on screen is the inside of one.
import {symbol} from './symbols.mjs';
import {icon} from './icons.mjs';
import {localBounds} from './labels.mjs';
import {format,makeComponent} from './catalog.mjs';
import {SIDES,argumentsOf,blocksIn,dressed,isBlock} from './blocks.mjs';
import {planBlock,makeBlock,openBlock,enterBlock,leaveBlock,updateBlocks,holdsItself,trailOf,wholeOf,freeName,nameTaken} from './block-edits.mjs';
import {validateInside} from './project.mjs';
import {searchable} from './library-ui.mjs';
const KEY='circuitlab-blocks',MOST=200,esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),plural=(n,one,many)=>`${n} ${n===1?one:many}`;
const sideOptions=(chosen,from=1)=>SIDES.map((name,i)=>i<from?'':`<option value="${i}" ${i===chosen?'selected':''}>${name}</option>`).join('');
const drawing=new Set(['ground','netlabel','note']),sizeOf=inside=>inside.components.filter(c=>!drawing.has(c.type)).length;
const same=(a,b)=>JSON.stringify([a.name,a.ports,a.components,a.wires,a.variables])===JSON.stringify([b.name,b.ports,b.components,b.wires,b.variables]);
/** The blocks kept on this computer, from the last one to the first. */
export class BlockShelf{
 constructor(storage=globalThis.localStorage){this.storage=storage;}
 list(){try{const kept=JSON.parse(this.storage.getItem(KEY)||'[]');return (Array.isArray(kept)?kept:[]).flatMap(b=>{try{return [validateInside(b)];}catch{return [];}});}catch{return [];}}
 keep(inside){const list=[inside,...this.list().filter(b=>b.id!==inside.id)].slice(0,MOST);this.storage.setItem(KEY,JSON.stringify(list));return inside;}
 forget(id){this.storage.setItem(KEY,JSON.stringify(this.list().filter(b=>b.id!==id)));}
 has(inside){const kept=this.list().find(b=>b.id===inside.id);return !kept?null:same(kept,inside)?'same':'other';}
}
export class BlocksUI{
 /** `api` gives the project and how to change it: {project, selected, group, put(next, selected), enter(next), place(component), toast, modal, close, refreshLibrary}. */
 constructor({document,api,shelf=new BlockShelf()}){Object.assign(this,{document,api,shelf,plan:null,gone:null});this.bar=null;}
 fail(error){this.api.toast(error.message);}
 /** On a large circuit it takes a few seconds: it is said before starting. */
 busy(text,work){if(this.api.project().components.length<200)return work();this.api.toast(text);setTimeout(work,60);}
 // ---- making one ----
 ask(ids=this.api.selection()){
  try{
   const project=this.api.project(),plan=planBlock(project,ids);this.plan={ids,ports:plan.ports.map(({name,side})=>({name,side})),parts:plan.parts.length};const name=freeName(project,'Bloque 1');
   this.api.modal('Convertir en bloque',`<div class="block-form"><p>${plan.parts.length===1?'La parte elegida pasa':`Las ${plan.parts.length} partes elegidas pasan`} a ser un componente tuyo, que podés copiar y usar en otros proyectos. Después se puede abrir para cambiarlo por dentro.</p><label class="field">Nombre<input id="block-name" maxlength="40" value="${esc(name)}" spellcheck="false" translate="no"></label>${this.plan.ports.length?`<h3>Terminales</h3><div class="block-ports">${this.plan.ports.map((p,i)=>`<div><input data-block-port="${i}" value="${esc(p.name)}" maxlength="24" aria-label="Nombre del terminal ${i+1}" spellcheck="false" translate="no"><select data-block-side="${i}" aria-label="Lado del terminal ${i+1}">${sideOptions(p.side)}</select></div>`).join('')}</div>`:'<p class="muted">No está unido a nada de afuera: el bloque no va a tener terminales.</p>'}<label class="check"><input type="checkbox" id="block-keep" checked> Guardarlo también en Mis bloques</label><p class="field-error" id="block-error" role="alert"></p><div class="dialog-actions"><button class="dialog-action" data-block-cancel>Cancelar</button><button class="dialog-action primary" data-block-make>Crear bloque</button></div></div>`,'block');
   const field=this.document.getElementById('block-name');field?.focus();field?.select();
  }catch(error){this.fail(error);}
 }
 make(){
  const $=id=>this.document.getElementById(id),form=this.document.querySelector('.block-form'),ports=this.plan.ports.map((p,i)=>({name:form.querySelector(`[data-block-port="${i}"]`).value,side:Number(form.querySelector(`[data-block-side="${i}"]`).value)}));
  try{
   const {project,id,inside}=makeBlock(this.api.project(),this.plan.ids,{name:$('block-name').value,ports}),keep=$('block-keep').checked;this.api.close();if(keep)this.store(inside,true);this.api.put(project,id);this.api.toast(`«${inside.name}» creado. Doble clic para abrirlo.`);
  }catch(error){$('block-error').textContent=error.message;}
 }
 store(inside,quiet=false){try{this.shelf.keep(inside);this.gone=null;this.api.refreshLibrary();if(!quiet)this.api.toast(`«${inside.name}» quedó en Mis bloques.`);}catch{this.api.toast('No hay lugar para guardar más bloques en esta computadora.');}}
 // ---- one that is on the drawing ----
 block(){return this.api.project().components.find(c=>c.id===this.api.selected()&&isBlock(c));}
 open(id=this.api.selected()){try{const next=enterBlock(this.api.project(),id);this.api.enter(next);}catch(error){this.fail(error);}}
 leave(){const project=this.api.project();if(!project.host)return;const block=project.host.block;this.api.enter(leaveBlock(project),block);}
 apart(id=this.api.selected()){this.busy('Desarmando el bloque…',()=>{try{const {project,ids}=openBlock(this.api.project(),id);this.api.put(project,ids);this.api.toast('Las partes del bloque volvieron al esquema.');}catch(error){this.fail(error);}});}
 /** This copy stops changing with the others. */
 single(id=this.api.selected()){const project=this.api.project();this.api.put({...project,components:project.components.map(c=>c.id===id?dressed(c,{...c.inside,id:crypto.randomUUID(),name:freeName(project,c.inside.name+' 2')}):c)},id);}
 rename(name){
  const c=this.block(),said=name.trim();if(!c||!said||said===c.inside.name)return;if(said.length>40)return this.api.toast('El nombre de un bloque lleva hasta 40 caracteres.');if(nameTaken(this.api.project(),said,c.inside.id)){this.api.redraw();return this.api.toast(`Ya hay un bloque ${said} en este circuito.`);}
  this.api.put(updateBlocks(this.api.project(),{...c.inside,name:said}),c.id);
 }
 copies(c){let n=0;const count=list=>{for(const q of list)if(isBlock(q)){if(q.inside.id===c.inside.id)n++;count(q.inside.components);}};count(this.api.project().components);return n;}
 /** What Propiedades says of a block, besides its reference and its place. `field(key, label)` draws a value. */
 properties(c,field){
  const own=argumentsOf(c),copies=this.copies(c),kept=this.shelf.has(c.inside);
  return `<label class="field">Nombre del bloque<input data-block-name value="${esc(c.inside.name)}" maxlength="40" spellcheck="false" translate="no"></label>${own.map(a=>field(a.key,a.name,a.value)).join('')}${own.length?'':'<p class="muted">Las variables que tenga adentro aparecen acá como valores, y cada copia puede tener los suyos.</p>'}<div class="block-actions"><button class="dialog-action" data-block-open>Abrir por dentro</button><button class="dialog-action" data-block-apart>Desarmar</button>${copies>1?`<button class="dialog-action" data-block-single title="Los cambios en las otras ${copies-1===1?'copia':'copias'} no la van a tocar">Separar de las otras copias</button>`:''}${kept==='same'?'':`<button class="dialog-action" data-block-store>${kept?'Actualizar en Mis bloques':'Guardar en Mis bloques'}</button>`}</div>${copies>1?`<p class="muted">Hay ${copies} copias: lo que cambies adentro vale para todas.</p>`:''}`;
 }
 /** A net label of the inside may be a terminal of the block. */
 portField(c){return this.api.project().host?`<label class="field">Terminal del bloque<select data-property="port" aria-label="Terminal del bloque">${sideOptions(c.port||0,0)}</select></label>`:'';}
 // ---- the shelf ----
 known(){const kept=this.shelf.list(),here=[...blocksIn(wholeOf(this.api.project()).components).values()];return {kept,here:here.filter(b=>!kept.some(k=>k.id===b.id))};}
 card(inside,mine){
  const c={...dressed(makeComponent('block',0,0),inside),ref:''},b=localBounds(c);
  return `<div class="library-item"><button class="component-card" data-place-block="${esc(inside.id)}" title="Colocar ${esc(inside.name)}"><svg viewBox="${b.x-8} ${b.y-8} ${b.w+16} ${b.h+16}">${symbol(c)}</svg><span><strong translate="no">${esc(inside.name)}</strong><small>${plural(sizeOf(inside),'parte','partes')} · ${plural(inside.ports.length,'terminal','terminales')}</small></span><span>+</span></button><div class="card-actions">${mine?`<button data-forget-block="${esc(inside.id)}" aria-label="Eliminar ${esc(inside.name)} de Mis bloques">Eliminar</button>`:`<button data-store-block="${esc(inside.id)}" aria-label="Guardar ${esc(inside.name)} en Mis bloques">Guardar</button>`}</div></div>`;
 }
 library(search=''){
  const {kept,here}=this.known(),wanted=searchable(search).trim(),fits=b=>!wanted||searchable(b.name).includes(wanted),mine=kept.filter(fits),others=here.filter(fits);
  return {count:mine.length+others.length,html:(this.gone?`<div class="empty">Eliminaste «<span translate="no">${esc(this.gone.name)}</span>».<button data-block-undo>Deshacer</button></div>`:'')+mine.map(b=>this.card(b,true)).join('')+(others.length?`<h3 class="shelf-head">Solo en este proyecto</h3>${others.map(b=>this.card(b,false)).join('')}`:'')+(kept.length+here.length?mine.length+others.length?'':'<div class="empty">Ningún bloque se llama así.</div>':'<div class="empty">Todavía no hiciste ninguno. Seleccioná varias partes con un recuadro y elegí «Convertir en bloque».</div>')};
 }
 find(id){const {kept,here}=this.known(),inside=kept.find(b=>b.id===id)||here.find(b=>b.id===id);if(!inside)return null;
  // One that was changed in this project and is still the old one on the shelf is another block here.
  const drawn=blocksIn(wholeOf(this.api.project()).components).get(id);if(drawn&&same(drawn,inside))return inside;const own=drawn?{...inside,id:crypto.randomUUID()}:inside;return {...own,name:freeName(this.api.project(),own.name,own.id)};}
 place(id){const inside=this.find(id);if(!inside)return;if(holdsItself(this.api.project(),inside))return this.api.toast('Un bloque no puede ir adentro de sí mismo.');this.api.place(dressed(makeComponent('block',0,0),inside));}
 // ---- the bar ----
 refresh(){
  const project=this.api.project(),bar=this.bar??=this.document.getElementById('block-bar');if(!bar)return;bar.hidden=!project.host;if(!project.host){this.shown='';return;}
  const trail=trailOf(project),copies=this.copiesOutside(project),at=project.host.project.components.find(c=>c.id===project.host.block),given=at?argumentsOf(at).filter(a=>at[a.key]!==undefined).map(a=>`${a.name} = ${format(a.value)}`):[],text=trail.join('\u0000')+copies+given;if(this.shown===text)return;this.shown=text;
  bar.innerHTML=`<span class="block-trail">${trail.map((name,i)=>`<span translate="no" class="${i===trail.length-1?'now':''}">${esc(name)}</span>`).join(icon('next'))}</span><small>${copies>1?`Por dentro. Lo que cambies vale para sus ${copies} copias.`:'Por dentro.'} Sus terminales son las etiquetas de red que lo digan en Propiedades.${given.length?` Lo que se mide es lo de <span translate="no">${esc(at.ref)}, con ${esc(given.slice(0,4).join(', '))}</span>.`:''}</small><button class="dialog-action primary" data-block-leave>Volver al circuito</button>`;
 }
 copiesOutside(project){let n=0;const count=list=>{for(const q of list)if(isBlock(q)){if(q.inside.id===project.host.inside)n++;count(q.inside.components);}};count(wholeOf(project).components);return n;}
 // ---- events ----
 click(target){
  const b=target.closest?.('button');if(!b)return false;const {dataset}=b,has=name=>Object.hasOwn(dataset,name);
  if(has('blockMake')){b.disabled=true;this.busy('Armando el bloque…',()=>{this.make();b.disabled=false;});}else if(has('blockCancel'))this.api.close();else if(has('blockOpen'))this.open();else if(has('blockApart'))this.apart();else if(has('blockSingle'))this.single();else if(has('blockLeave'))this.leave();
  else if(has('blockStore'))this.storeSelected();else if(has('storeBlock'))this.store([...blocksIn(wholeOf(this.api.project()).components).values()].find(i=>i.id===dataset.storeBlock));
  else if(has('forgetBlock')){this.gone=this.shelf.list().find(i=>i.id===dataset.forgetBlock);this.shelf.forget(dataset.forgetBlock);this.api.refreshLibrary();}else if(has('blockUndo')){this.shelf.keep(this.gone);this.gone=null;this.api.refreshLibrary();}
  else if(has('placeBlock'))this.place(dataset.placeBlock);else return false;return true;
 }
 storeSelected(){const c=this.block();if(c){this.store(c.inside);this.api.redraw();}}
}
