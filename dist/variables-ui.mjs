// The variables of the project, in Propiedades when nothing is selected: their names, what each one is worth and who follows it.
import {icon} from './icons.mjs';
import {format} from './catalog.mjs';
import {MOST_VARIABLES,variableName,solveVariables,withVariables,usedBy,formulaIn,formulaShown,formulaValue,variablesOf} from './variables.mjs';
import {validateProperty} from './project.mjs';
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const PLAIN=new Set(['ref','net','text','contents','color']);
/** What the field of a property shows, {text, same}: its formula or its value, and below it what that is worth or the same value written in full. */
export function fieldValue(key,value,unit='',c=null){
 const formula=c?.formulas?.[key],short=key==='value'||unit&&(/e/.test(String(value))||value&&Math.abs(value)<1e-3)?format(value,unit):String(value);
 if(formula!==undefined)return {text:formulaShown(key,formula),same:'= '+(typeof value==='number'?format(value,unit):value)};
 return {text:short,same:unit?[...new Set([format(value,unit),value+' '+unit])].filter((_,i,l)=>l.length>1).join(' = '):''};
}
/** What was typed in a field as a formula, {formula, value}, or null for anything else. */
export function readFormula(project,key,text){
 const formula=PLAIN.has(key)?null:formulaIn(key,text);return formula===null?null:{formula,value:formulaValue(key,formula,variablesOf(project))};
}
const check=(c,key,value)=>validateProperty(c,key,value);
export class VariablesPanel{
 /** `apply(next)` puts the changed project in place, as one step of the history. */
 constructor({project,apply,root}){Object.assign(this,{project,apply,root,drafts:new Map(),adding:{name:'',text:'',error:''}});}
 list(){return this.project().variables||[];}
 forget(){this.drafts.clear();this.adding={name:'',text:'',error:''};}
 worth(v,solved){
  const {values,errors}=solved,parts=usedBy(this.project(),v.name).map(c=>c.ref),who=parts.length?parts.slice(0,6).join(', ')+(parts.length>6?` y ${parts.length-6} más`:''):'sin usar';
  return errors[v.name]?`<small class="field-error">${esc(errors[v.name])}</small>`:`<small>= ${esc(format(values[v.name],''))} · <span translate="no">${esc(who)}</span></small>`;
 }
 html(){
  const inside=!!this.project().host,title=inside?'Valores del bloque':'Variables del proyecto',solved=solveVariables(this.list()),rows=this.list().map(v=>{const d=this.drafts.get(v.name);return `<div class="variable" data-variable="${esc(v.name)}"><input data-variable-name value="${esc(d?.name??v.name)}" aria-label="Nombre de la variable" spellcheck="false" translate="no"><input data-variable-text value="${esc(d?.text??v.text)}" aria-label="Valor de ${esc(v.name)}" spellcheck="false" translate="no"><button data-variable-remove title="Eliminar" aria-label="Eliminar ${esc(v.name)}">${icon('close')}</button><div class="variable-worth">${d?.error?`<small class="field-error" role="status">${esc(d.error)}</small>`:this.worth(v,solved)}</div></div>`;}).join('');
  return `<section class="variables" aria-label="${title}"><h3>${title}</h3><p class="muted">${inside?'Cada una aparece en Propiedades del bloque, y cada copia puede darle su propio valor.':'Un nombre para un valor que comparten varias partes.'} En el campo de una parte escribí <code translate="no">{Rload}</code>, o una cuenta como <code translate="no">{2*Rload}</code>.</p>${rows}${this.list().length<MOST_VARIABLES?`<div class="variable variable-new"><input data-new-name value="${esc(this.adding.name)}" placeholder="Nombre" aria-label="Nombre de la variable nueva" spellcheck="false" translate="no"><input data-new-text value="${esc(this.adding.text)}" placeholder="Valor" aria-label="Valor de la variable nueva" spellcheck="false" translate="no"><button data-variable-add title="Agregar variable" aria-label="Agregar variable">${icon('plus')}</button><div class="variable-worth">${this.adding.error?`<small class="field-error" role="status">${esc(this.adding.error)}</small>`:''}</div></div>`:''}</section>`;
 }
 /** Draws the list again, without losing the place where somebody is writing. */
 draw(focus){
  const box=this.root().querySelector('.variables');if(!box)return;const active=box.contains(document.activeElement)?document.activeElement:null,row=active?.closest('.variable')?.dataset.variable,kind=['data-variable-name','data-variable-text','data-new-name','data-new-text','data-variable-remove','data-variable-add'].find(k=>active?.hasAttribute(k));
  box.outerHTML=this.html();const at=focus||(kind?{row,kind}:null);if(!at)return;const next=this.root().querySelector('.variables'),place=at.row===undefined?next:[...next.querySelectorAll('.variable')].find(r=>r.dataset.variable===at.row),el=place?.querySelector(`[${at.kind}]`);el?.focus();
 }
 put(list,options){this.apply(withVariables(this.project(),list,{...options,check}));}
 /** What is written in a row takes effect; false when it cannot. */
 commit(name){
  const v=this.list().find(o=>o.name===name),d=this.drafts.get(name);if(!v||!d)return true;const to=(d.name??v.name).trim(),text=(d.text??v.text).trim();if(to===v.name&&text===v.text){this.drafts.delete(name);return true;}
  try{
   if(to!==name)variableName(to,this.list().filter(o=>o!==v).map(o=>o.name));if(!text)throw Error('Falta el valor.');if(text.length>300)throw Error('La fórmula admite hasta 300 caracteres.');
   const list=this.list().map(o=>o===v?{...o,name:to,text}:o);this.drafts.delete(name);
   try{this.put(list,to!==name?{from:name,to}:{});}catch(error){this.drafts.set(name,d);throw error;}return true;
  }catch(error){d.error=error.message;return false;}
 }
 add(){
  const {name,text}=this.adding;if(!name.trim()&&!text.trim())return true;
  try{const own=variableName(name,this.list().map(v=>v.name));if(!text.trim())throw Error('Falta el valor.');this.put([...this.list(),{name:own,text:text.trim()}]);this.adding={name:'',text:'',error:''};return true;}catch(error){this.adding.error=error.message;return false;}
 }
 /** Everything that is half written, before saving or simulating. */
 commitAll(){let fine=true;for(const name of [...this.drafts.keys()])fine=this.commit(name)&&fine;if(this.adding.name.trim()&&this.adding.text.trim())fine=this.add()&&fine;this.draw();return fine;}
 // ---- events ----
 input(el){
  const row=el.closest?.('.variable');if(!row)return false;
  if(el.hasAttribute('data-new-name')||el.hasAttribute('data-new-text')){this.adding[el.hasAttribute('data-new-name')?'name':'text']=el.value;this.adding.error='';return true;}
  const name=row.dataset.variable;if(name===undefined)return false;this.drafts.set(name,{...this.drafts.get(name),[el.hasAttribute('data-variable-name')?'name':'text']:el.value,error:''});return true;
 }
 change(el){
  const row=el.closest?.('.variable');if(!row)return false;const name=row.dataset.variable;if(name===undefined)return true;
  this.input(el);const to=this.drafts.get(name)?.name?.trim(),active=document.activeElement,kind=active?.closest?.('.variable')===row?['data-variable-name','data-variable-text','data-variable-remove'].find(k=>active.hasAttribute(k)):null;
  const done=this.commit(name);this.draw(kind?{row:done&&to||name,kind}:undefined);return true;
 }
 key(e){
  const row=e.target.closest?.('.variable');if(!row||!e.target.matches('input'))return false;const name=row.dataset.variable;
  if(e.key==='Enter'){e.preventDefault();if(name===undefined){const done=this.add();this.draw(done?{kind:'data-new-name'}:undefined);}else this.change(e.target);return true;}
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(name===undefined)this.adding={name:'',text:'',error:''};else this.drafts.delete(name);this.draw();return true;}
  return false;
 }
 click(el){
  const button=el.closest?.('[data-variable-add],[data-variable-remove]');if(!button)return false;
  if(button.hasAttribute('data-variable-add')){const done=this.add();this.draw({kind:done||!this.adding.name.trim()?'data-new-name':'data-new-text'});return true;}
  const name=button.closest('.variable').dataset.variable;try{this.drafts.delete(name);this.put(this.list().filter(v=>v.name!==name));}catch(error){this.drafts.set(name,{error:error.message});}this.draw();return true;
 }
}
