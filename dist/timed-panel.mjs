// The tab that calculates a chosen time without running live: how long it lasts and what is moved meanwhile. The
// calculation has a thread of its own, so the circuit can be looked at and its values changed while it goes on.
import {icon} from './icons.mjs';
import {format,parseValue} from './catalog.mjs';
import {control} from './controls.mjs';
import {samplingPlan,LONGEST} from './sampling.mjs';
import {topology} from './engine.mjs';
import {ProgressEstimate,remainingText} from './run-progress.mjs';
import {TimedJob,actionProblem,changeable,changeOf,marksOf,movedParts,normalizeActions,readValue,valueBefore,valueText,MOST_ACTIONS} from './timed-run.mjs';
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=v=>format(v,'s');
// A setting that changes calculates again by itself only what takes as little as this.
const QUICK=2000;
const byHand=c=>!!control(c)||['switch','button','logic','dip','encoder','limitswitch'].includes(c.type);
/** What has to stay the same for the samples of a capture to be those of the circuit on screen. */
export function shapeOf(project,automaticReference){
 try{const {cp,nodes}=topology(project,{automaticReference});return JSON.stringify([project.components.map(c=>[c.id,c.type]),cp,nodes.length]);}catch{return '';}
}
const valuesOf=project=>JSON.stringify(project.components.map(({x,y,rotation,mirror,ref,...c})=>c));

export class TimedPanel{
 /** `project()` is the circuit; `duration()` and `setDuration(v)`, the time of the settings; `options()`, how it is calculated; `save(actions)` keeps them with undo;
  * `begin()` leaves the window ready, `show(result, note)` puts the capture on the oscilloscope, and `state(text)` says how it goes. */
 constructor({host,createWorker,now=()=>performance.now(),...api}){
  Object.assign(this,{api,createWorker,now,job:null,spent:Infinity,said:null,drafts:new Map()});
  this.element=document.createElement('section');this.element.className='timed-panel';this.element.setAttribute('aria-label','Simular por tiempo');host.append(this.element);
  this.element.innerHTML=`<form class="timed-form" novalidate><label>Duración<input name="duration" autocomplete="off" spellcheck="false" aria-label="Duración de la simulación"><small class="timed-error" role="status"></small></label><p class="timed-note">Se calcula todo ese tiempo sin correr en vivo, y al terminar se ve en el osciloscopio.</p><div class="timed-state" role="status" hidden><progress max="1" value="0" aria-label="Avance del cálculo"></progress><span></span></div><div class="timed-buttons"><button type="submit" class="timed-run">Calcular</button><button type="button" data-act="see" hidden>Ver la onda</button></div></form><div class="timed-actions"><header><b>Acciones programadas</b><span></span><button type="button" data-act="add">${icon('plus')}<span>Agregar acción</span></button></header><div class="timed-list"></div></div>`;
  this.q=s=>this.element.querySelector(s);this.form=this.q('form');this.list=this.q('.timed-list');
  this.form.addEventListener('submit',e=>{e.preventDefault();if(this.running)this.stop();else this.start();});
  this.form.duration.addEventListener('change',()=>this.takeDuration());
  this.element.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(!b)return;if(b.dataset.act==='add')this.add();if(b.dataset.act==='see')this.api.see();if(b.dataset.act==='remove')this.edit(l=>l.filter((_,i)=>i!==this.rowOf(b)));});
  this.list.addEventListener('change',e=>this.changeRow(e.target));
  this.render();
 }
 get running(){return this.job!==null;}
 get actions(){return normalizeActions(this.api.project().simulation?.actions);}
 rowOf(el){return Number(el.closest('[data-row]').dataset.row);}
 // ---- the list ----
 edit(change){this.drafts.clear();if(!this.running&&this.said?.seen)this.said={text:'Cambiaste las acciones: lo que se ve en el osciloscopio es de antes. Volvé a calcular.'};this.api.save(normalizeActions(change(this.actions)));this.render();}
 /** The parts that may change. A new action starts with the one chosen, if it is moved by hand, or with the first that is. */
 candidates(){return this.api.project().components.filter(c=>changeable(c).length);}
 add(id){
  const all=this.candidates(),chosen=all.find(c=>c.id===this.api.selected()),c=all.find(c=>c.id===id)||(chosen&&byHand(chosen)?chosen:all.find(byHand)||chosen||all[0]);if(!c)return this.api.notify('No hay piezas que se puedan cambiar en este circuito.');if(this.actions.length>=MOST_ACTIONS)return this.api.notify(`Se admiten hasta ${MOST_ACTIONS} acciones.`);
  const change=changeable(c)[0],before=this.actions.filter(a=>a.component===c.id&&a.property===change.property).sort((a,b)=>a.at-b.at).at(-1),duration=this.api.duration(),from=before?.at??0,middle=(from+duration)/2;
  // With as few figures as tell it from the one before and from the end.
  let at=NaN;for(let figures=3;figures<=9&&!(at>from&&at<duration);figures++)at=Number(middle.toPrecision(figures));if(!(at>from&&at<duration))return this.api.notify(`La última acción de ${c.ref} ya está casi al final: cambiá su momento o alargá la duración.`);
  this.edit(l=>[...l,{at,component:c.id,property:change.property,value:this.other(change,before?before.value:change.value)}]);
  this.list.querySelector(`[data-row="${this.actions.length-1}"] [name=at]`)?.focus();
 }
 /** A first value that is not the one it already has. */
 other(change,value){return change.options?(value+1)%change.options.length:change.unit==='%'?value>.5?.25:1:change.unit==='clics'?value+1:value?value/2:1;}
 changeRow(input){
  const i=this.rowOf(input),action=this.actions[i],c=this.api.project().components.find(c=>c.id===action?.component),{name}=input;if(!action)return;
  try{
   if(name==='component'){const next=this.api.project().components.find(c=>c.id===input.value),change=changeable(next)[0];this.edit(l=>l.with(i,{at:action.at,component:next.id,property:change.property,value:this.other(change,change.value)}));return;}
   if(name==='property'){const change=changeOf(c,input.value);this.edit(l=>l.with(i,{at:action.at,component:c.id,property:change.property,value:this.other(change,change.value)}));return;}
   const next={...action},text=input.value.trim();
   if(name==='at'){next.at=parseValue(text);if(!(next.at>=0&&next.at<=LONGEST))throw Error('Ese momento no vale.');}
   else if(name==='over'){next.over=text?parseValue(text):0;if(!(next.over>=0&&next.over<=LONGEST))throw Error('Ese tiempo no vale.');}
   else{const change=changeOf(c,action.property);if(name==='from'&&!text)delete next.from;else next[name]=change.options?Number(text):readValue(change,text);const wrong=actionProblem(this.api.project(),{...next,at:0},1);if(wrong)throw Error(wrong);}
   this.edit(l=>l.with(i,next));
  }catch(error){this.drafts.set(i+'|'+name,{text:input.value,error:error.message});this.render();this.list.querySelector(`[data-row="${i}"] [name=${name}]`)?.focus();}
 }
 // ---- how it looks ----
 row(action,i,project,duration,options){
  const c=project.components.find(c=>c.id===action.component),changes=changeable(c),change=c&&changeOf(c,action.property),all=this.actions,earlier=all.some((a,k)=>a.component===action.component&&a.property===action.property&&(a.at<action.at||a.at===action.at&&k<i)),wrong=actionProblem(project,action,duration),errors=[...this.drafts].filter(([key])=>key.startsWith(i+'|')).map(([,d])=>d.error);
  const box=(name,value,label,more='')=>{const d=this.drafts.get(i+'|'+name);return `<input name="${name}" value="${esc(d?d.text:value)}" ${d?'aria-invalid="true"':''} autocomplete="off" spellcheck="false" aria-label="${label}" ${more}>`;};
  const pick=(name,value,label,{blank=''}={})=>`<select name="${name}" aria-label="${label}">${blank}${change.options.map((o,k)=>`<option value="${k}" ${k===value?'selected':''}>${esc(o)}</option>`).join('')}</select>`;
  const now=change&&(earlier?valueText(change,valueBefore(project,all,i)):valueText(change,change.value));
  const start=!change?'':earlier?`<span class="timed-before" title="Donde está cuando empieza esta acción">${esc(now)}</span>`:change.options?`<span class="timed-before" title="Como está en el esquema">${esc(now)}</span>`:box('from',action.from===undefined?'':valueText(change,action.from),'Valor al empezar',`placeholder="${esc(now)}" title="Vacío: como está en el esquema"`);
  return `<div class="timed-row${wrong||errors.length?' wrong':''}" data-row="${i}"><div>${box('at',time(action.at),'Momento')}</div><div><select name="component" aria-label="Pieza">${c?'':'<option value="" selected>—</option>'}${options(action.component)}</select></div><div>${changes.length>1?`<select name="property" aria-label="Qué cambia">${changes.map(o=>`<option value="${o.property}" ${o.property===action.property?'selected':''}>${esc(o.label)}</option>`).join('')}</select>`:`<span class="timed-before">${esc(change?.label||'')}</span>`}</div><div>${start}</div><div>${!change?'':change.options?pick('value',action.value,'Valor nuevo'):box('value',valueText(change,action.value),'Valor nuevo')}</div><div>${change?.options?'<span class="timed-before">de golpe</span>':box('over',action.over?time(action.over):'','Cuánto tarda en llegar','placeholder="de golpe"')}</div><button type="button" data-act="remove" aria-label="Quitar la acción" title="Quitar la acción">${icon('close')}</button>${wrong||errors.length?`<p>${esc(errors[0]||wrong)}</p>`:''}</div>`;
 }
 render(){
  const project=this.api.project(),duration=this.api.duration(),actions=this.actions,all=this.candidates(),input=this.form.duration;
  if(!input.dataset.wrong&&input.value!==time(duration)&&this.element.ownerDocument.activeElement!==input)input.value=time(duration);
  const groups=[['Se mueven a mano',all.filter(byHand)],['Otras piezas',all.filter(c=>!byHand(c))]].filter(([,l])=>l.length),options=id=>groups.map(([name,l])=>`<optgroup label="${name}">${l.map(c=>`<option value="${c.id}" ${c.id===id?'selected':''}>${esc(c.ref+' · '+c.name)}</option>`).join('')}</optgroup>`).join('');
  // Whatever has the keyboard keeps it: the list is written again when one of its fields changes.
  const active=this.list.contains(document.activeElement)?[document.activeElement.closest('[data-row]')?.dataset.row,document.activeElement.name]:null;
  this.list.innerHTML=actions.length?`<div class="timed-row timed-head"><div>A los</div><div>Pieza</div><div>Qué cambia</div><div>De</div><div>A</div><div>Tarda</div><span></span></div>`+actions.map((a,i)=>this.row(a,i,project,duration,options)).join(''):`<div class="timed-empty"><p>Sin acciones, el circuito queda como está todo el tiempo.</p><span>Agregá una para mover un potenciómetro, cerrar una llave o cambiar una fuente en un momento exacto. Por ejemplo: a los 500 ms, RV1 de 100 % a 25 %.</span></div>`;
  if(active)this.list.querySelector(`[data-row="${active[0]}"] [name="${active[1]}"]`)?.focus();
  this.q('.timed-actions header span').textContent=actions.length?`${actions.length}`:'';this.sync();
 }
 sync(){
  const running=this.running,state=this.q('.timed-state');this.q('.timed-run').textContent=running?'Detener y ver':'Calcular';this.q('.timed-run').classList.toggle('stop',running);
  state.hidden=!running&&!this.said;state.classList.toggle('error',!running&&!!this.said?.error);state.querySelector('progress').hidden=!running;if(!running)state.querySelector('span').textContent=this.said?.text||'';
  this.q('[data-act=see]').hidden=running||!this.said?.seen;this.api.button?.(running);
 }
 takeDuration(){
  const input=this.form.duration,output=this.q('.timed-error');delete input.dataset.wrong;output.textContent='';input.removeAttribute('aria-invalid');
  // The field shows it rounded: untouched, the duration stays as it was.
  try{const v=input.value===time(this.api.duration())?this.api.duration():parseValue(input.value);if(!(v>0&&v<=LONGEST))throw Error('Usá una duración entre 0 y 3600 s.');if(v!==this.api.duration())this.api.setDuration(v);input.value=time(v);this.render();return true;}catch(error){input.dataset.wrong='1';input.setAttribute('aria-invalid','true');output.textContent=error.message;return false;}
 }
 /** The circuit was edited, or another one was opened. */
 refresh(){
  const project=this.api.project();if(this.owner!==project.id){if(this.running)this.job.drop('Se abrió otro proyecto: el cálculo del anterior se detuvo.');this.owner=project.id;this.said=null;this.drafts.clear();delete this.form.duration.dataset.wrong;}
  if(this.running&&shapeOf(project,this.asked.reference)!==this.asked.shape)this.job.drop('El circuito cambió: el cálculo se detuvo.');
  else if(!this.running&&this.said?.seen)this.said=null;
  clearTimeout(this.pending);this.pending=setTimeout(()=>{if(this.element.checkVisibility?.()!==false&&!this.drafts.size)this.render();},120);this.sync();
 }
 // ---- the calculation ----
 /** Whether the Simular of the window is for this tab. `asked` is false when it is a setting that changed and not a person. */
 takes(asked=true){
  if(!this.api.chosen())return false;if(this.running)return true;
  if(asked||this.spent<QUICK)this.start();else this.api.state('Cambió un ajuste: presioná Simular para calcular de nuevo');return true;
 }
 start(){this.run().catch(()=>{});}
 /** `chosen` are the actions to calculate with, when they are not those of the list. */
 run(chosen=null){
  if(this.running)return this.job.finished;let plan,run,project,actions;
  try{
   if(this.drafts.size)throw Error('Corregí la acción marcada antes de calcular.');if(!this.takeDuration())throw Error('Corregí la duración antes de calcular.');if(this.api.begin()===false)throw Error('Corregí el campo inválido antes de calcular.');
   project=structuredClone(this.api.project());actions=chosen||this.actions;const duration=this.api.duration(),wrong=actions.map(a=>actionProblem(project,a,duration)).find(Boolean);if(wrong)throw Error(wrong);
   plan=samplingPlan(project,{duration,steps:this.api.steps(),long:true,also:movedParts(project,actions)});run={duration:plan.duration,steps:plan.steps,samples:plan.steps,actions,options:this.api.options()};
  }catch(error){this.said={text:error.message,error:true};this.render();this.api.notify(error.message);const failed=Promise.reject(error);failed.catch(()=>{});return failed;}
  delete project.pcb;const started=this.now(),estimate=new ProgressEstimate(),reference=run.options.automaticReference??true;this.asked={reference,shape:shapeOf(project,reference),values:valuesOf(project),actions:JSON.stringify(this.actions)};this.said=null;
  const job=this.job=new TimedJob(this.createWorker(),project,run,{onProgress:data=>{if(this.job!==job)return;estimate.add(data.progress,this.now());this.heard={...data,left:estimate.remaining()};this.q('.timed-state progress').value=data.progress;this.q('.timed-state span').textContent=[Math.floor(data.progress*100)+' %',`${time(data.time)} de ${time(data.duration)}`,remainingText(this.heard.left)].filter(Boolean).join(' · ');this.api.progress(data);}});
  this.q('.timed-state progress').removeAttribute('value');this.q('.timed-state span').textContent='Calculando…';this.sync();this.api.state('Calculando…');
  // One that was cancelled may already have another in its place.
  const over=()=>{if(this.job!==job)return;this.job=null;this.heard=null;this.spent=this.now()-started;this.api.progress(null);};
  return job.finished=job.finished.then(result=>{
   over();const reach=result.duration*(1+1e-9);result.marks=marksOf(project,actions).filter(m=>m.time<reach);result.whole=true;if(plan.resolutionWarning)result.warnings=[...result.warnings,plan.resolutionWarning];
   const changed=[valuesOf(this.api.project())!==this.asked.values&&'los valores',JSON.stringify(this.actions)!==this.asked.actions&&'las acciones'].filter(Boolean).join(' y '),note=(result.stopped?`Detenido en ${time(result.duration)} de ${time(run.duration)}`:`${time(result.duration)} calculados`)+` en ${lasted(this.spent)}`+(changed?` · con ${changed} de antes de tus cambios`:'');
   this.said={text:note,seen:true};this.api.show(result,{note,run,project});this.sync();return result;
  },error=>{over();if(this.job)throw error;this.said={text:error.message,error:!error.dropped};this.sync();this.api.failed(error);throw error;});
 }
 /** Leaves it where it is, with what there is up to there. */
 stop(){this.job?.stop();}
 cancel(){if(!this.running)return;const {job}=this;this.job=null;this.heard=null;this.api.progress(null);job.drop();}
 status(){return this.running?{progress:Number((this.heard?.progress||0).toFixed(3)),...(this.heard?{time:Number(this.heard.time.toPrecision(4)),of:this.heard.duration,...(this.heard.left!==null?{remaining:remainingText(this.heard.left)}:{})}:{})}:null;}
}
const lasted=ms=>{const s=Math.max(1,Math.round(ms/1000));return s<60?`${s} s`:`${Math.floor(s/60)} min${s%60?` ${s%60} s`:''}`;};
