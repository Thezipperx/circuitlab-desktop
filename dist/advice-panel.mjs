// The tab that says with which real parts a circuit can be built. The calculation runs apart, without
// damages: a generic part that would burn has to say what it needed, not disappear.
import {useAdvice} from './part-advice.mjs';
import {ProgressEstimate,remainingText} from './run-progress.mjs';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const short=refs=>refs.length<=6?refs.join(', '):refs.slice(0,5).join(', ')+` y ${refs.length-5} más`;
/** Whether choosing this option changes the component: ideas in words have nothing to apply. */
export const usable=choice=>!!choice&&!!(choice.part||choice.ratings);

export class AdvicePanel{
 constructor({host,project,options,revision,apply,focus,notify,changed=()=>{},showList=()=>{},identify=()=>[],createWorker=()=>new Worker('./simulation-worker.mjs',{type:'module'})}){
  Object.assign(this,{host,project,options,revision,apply,focus,notify,changed,showList,identify,createWorker});
  this.advice=null;this.seen=null;this.worker=null;this.request=0;this.owner=null;
  host.addEventListener('click',e=>{
   const b=e.target.closest('button');if(!b)return;
   if(b.dataset.advice==='run')this.run();if(b.dataset.advice==='cancel')this.cancel();if(b.dataset.advice==='all')this.useAll();if(b.dataset.advice==='list')this.showList();
   if(b.dataset.block)this.focus((this.advice?.blocks||this.found)[b.dataset.block]?.ids||[]);
   if(b.dataset.focus)this.focus(this.advice.items[b.dataset.focus]?.ids||[]);if(b.dataset.tip)this.focus(this.advice.tips[b.dataset.tip].ids);
   if(b.dataset.use){const [item,option]=b.dataset.use.split(':').map(Number);this.use(this.advice.items[item],option);}
  });
  this.render();
 }
 get stale(){return !!this.advice&&this.seen!==this.revision();}
 shown(){this.refresh();this.render();}
 /** The circuit was edited, or another one was opened: what is on screen has to say so. */
 refresh(){
  if(!this.advice&&!this.worker&&!this.host.hidden&&this.namedAt!==this.revision())this.render();
  const id=this.project().id;if(this.owner!==id){this.finish();this.advice=this.failure=null;this.owner=id;this.render();}
  else if(this.advice&&this.drawnStale!==this.stale)this.render();
 }
 /** With options of its own, for an assistant, it answers with the advice; the tab shows it the same way. */
 run(asked=null){
  if(this.worker){if(asked)throw Error('Ya se está analizando el circuito.');return;}let options;try{options=asked||this.options();}catch(error){this.notify(error.message);return;}
  const answer=new Promise((resolve,reject)=>{this.answer={resolve,reject};});answer.catch(()=>{});
  const project=this.project(),id=++this.request,seen=this.revision(),estimate=new ProgressEstimate();this.owner=project.id;
  this.worker=this.createWorker();this.render();
  this.worker.onmessage=({data})=>{
   if(data.id!==id)return;
   const {answer}=this;if(data.progress!==undefined){estimate.add(data.progress,performance.now());const bar=this.host.querySelector('progress'),text=this.host.querySelector('.advice-progress');if(bar)bar.value=data.progress;if(text)text.textContent=[Math.floor(data.progress*100)+' %',remainingText(estimate.remaining())].filter(Boolean).join(' · ');return;}
   if(data.error)answer.reject(Error(data.error));else answer.resolve(data.advice);this.finish();
   if(data.error){this.failure=data.error;this.advice=null;}else{this.failure=data.advice?null:'La captura no tuvo mediciones para analizar.';this.advice=data.advice;this.seen=seen;}
   this.render();this.changed();
  };
  this.worker.onerror=()=>{this.answer.reject(Error('No se pudo analizar el circuito.'));this.finish();this.failure='No se pudo analizar el circuito.';this.render();};
  this.worker.postMessage({id,kind:'advice',project,options});return answer;
 }
 finish(){this.worker?.terminate();this.worker=null;this.answer?.reject(Error('Se cortó el análisis.'));}
 cancel(){this.finish();this.render();}
 // ---- What the suggestions do ----
 change(item,option){const wanted=item.parts[option],byId=new Map(this.project().components.map(c=>[c.id,c]));return item.ids.map(id=>byId.get(id)).filter(Boolean).map(c=>useAdvice(c,wanted));}
 use(item,option){
  if(!usable(item?.parts[option]))return;const parts=this.change(item,option);this.apply(parts);item.done=true;item.owned=item.parts[option].part;item.level=item.owned?'ok':item.level;item.verdict=item.owned?`${item.owned} en uso.`:'Límites aplicados.';
  this.seen=this.revision();this.notify(`${short(item.refs)}: ${item.parts[option].part||'límites reales aplicados'}.`);this.render();this.changed();
 }
 /** What can still be put in the circuit with a click. */
 get pending(){return this.advice.items.filter(i=>usable(i.parts[0])&&i.level!=='ok'&&!i.done);}
 useAll(){
  const items=this.pending,parts=items.flatMap(i=>this.change(i,0));if(!parts.length)return;
  this.apply(parts);for(const i of items){i.done=true;i.owned=i.parts[0].part;i.level=i.owned?'ok':i.level;i.verdict=i.owned?`${i.owned} en uso.`:'Límites aplicados.';}
  this.seen=this.revision();this.notify(`${parts.length} componentes con piezas reales. Simulá para comprobar que resisten.`);this.render();this.changed();
 }
 // ---- Drawing ----
 option(item,index,option){
  const label=option.part?`<b>${esc(option.part)}</b> ${esc(option.text)}`:esc(option.text);
  return usable(option)?`<button class="advice-part ${item.owned&&option.part===item.owned?'on':''}" data-use="${index}:${item.parts.indexOf(option)}" title="${option.part?'Usar esta pieza en '+esc(short(item.refs)):'Poner estos límites en '+esc(short(item.refs))}">${label}</button>`:`<span class="advice-part">${label}</span>`;
 }
 row(item,index){
  return `<article class="advice-row ${item.level}"><div><button class="advice-refs" data-focus="${index}" title="Mostrar en el esquema">${esc(short(item.refs))}</button><span>${esc([item.group?'':item.name,item.role].filter(Boolean).join(' · '))}</span>${item.seen.length?`<small>${item.seen.map(([k,v])=>`${esc(k)} <b>${esc(v)}</b>`).join(' · ')}</small>`:''}${item.verdict?`<em>${esc(item.verdict)}</em>`:''}</div><ul>${item.needs.map(n=>`<li>${esc(n.text)}</li>`).join('')}</ul><div class="advice-parts">${item.parts.map(p=>this.option(item,index,p)).join('')||'<span class="advice-part">Ninguna de las piezas comunes alcanza: buscá una con las características de al lado.</span>'}</div>${item.notes.length?`<p>${item.notes.map(esc).join('<br>')}</p>`:''}</article>`;
 }
 /** What is recognized from the connections alone, or was found in the capture. */
 blockList(blocks){return `<ul class="advice-blocks">${blocks.map((b,i)=>`<li><button data-block="${i}" title="Mostrar en el esquema">${esc(b.text)}</button></li>`).join('')}</ul>`;}
 render(){
  this.drawnStale=this.stale;const a=this.advice,run=(text,kind='')=>`<button class="advice-run ${kind}" data-advice="run">${text}</button>`;
  if(this.worker){this.host.innerHTML='<div class="advice-idle"><h3>Midiendo los esfuerzos de cada componente…</h3><progress max="1" value="0" aria-label="Avance del análisis"></progress><p class="advice-progress"></p><button class="advice-run" data-advice="cancel">Cancelar</button></div>';return;}
  if(!a){this.namedAt=this.revision();try{this.found=this.identify();}catch{this.found=[];}
   this.host.innerHTML=`<div class="advice-idle"><h3>¿Con qué piezas se arma este circuito?</h3><p>Simula el circuito, mide lo que soporta cada componente y recomienda piezas que se consiguen. Si ninguna alcanza, dice qué características hay que buscar.</p>${this.failure?`<p class="advice-failure">${esc(this.failure)}</p>`:''}${run('Analizar el circuito','primary')}${this.found.length?`<section><h3>En este circuito hay</h3>${this.blockList(this.found)}</section>`:''}</div>`;return;}
  const pending=this.pending.length;
  this.host.innerHTML=`<div class="advice"><aside><h3>${a.blocks.length?'En este circuito hay':'Componentes medidos'}</h3>${a.blocks.length?this.blockList(a.blocks):''}${this.stale?'<p class="advice-failure">El circuito cambió después de este análisis.</p>':''}${run('Volver a analizar',this.stale?'primary':'')}${pending?'<button class="advice-run" data-advice="all" title="Pone la primera opción de cada fila">Usar todas las sugeridas</button>':''}<button class="advice-run" data-advice="list" title="Todo lo que hace falta para armarlo">Lista de materiales</button><p class="advice-fine">Los márgenes son los habituales. Antes de comprar, confirmá con la hoja de datos.</p></aside><section>${a.tips.map((t,i)=>`<button class="advice-tip" data-tip="${i}">${esc(t.text)}</button>`).join('')}<header><span>Componente y esfuerzo medido</span><span>Tiene que tener</span><span>Se consigue como</span></header>${a.items.map((item,i)=>this.row(item,i)).join('')}</section></div>`;
 }
 /** What the properties of a component say about buying it. */
 card(c){
  if(!this.advice||this.stale||this.owner!==this.project().id)return '';
  const index=this.advice.items.findIndex(i=>i.ids.includes(c.id)),item=this.advice.items[index];if(!item)return '';
  return `<section class="advice-card ${item.level}"><b>Para armarlo</b><p>${item.needs.slice(0,3).map(n=>esc(n.text)).join('<br>')}</p>${item.parts.slice(0,2).map(p=>this.option(item,index,p)).join('')}<button class="advice-more" data-open-advice>Ver el análisis</button></section>`;
 }
}
