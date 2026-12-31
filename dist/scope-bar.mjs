import {icon} from './icons.mjs';
import {format} from './catalog.mjs';
import {scaleSteps} from './instrument.mjs';
// The controls of the oscilloscope around its plot. Above, what is being measured, with a button for each
// signal in use; below, the scales and the trigger. What is not in use stays out of sight, one click away.
const names=['A','B','C','D'],esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const quantities={voltage:'tensión',current:'corriente',din:'DIN',dout:'DOUT',data:'datos',aw:'A–W',wb:'W–B',iw:'corriente W'};
/** What a channel says on its button: the part and what is measured of it, or the signal between two points. */
export function channelTitle(trace,project){
 if(trace.available===false)return {name:'No disponible',detail:''};
 const c=project?.components.find(c=>c.id===trace.id);
 return c?{name:c.ref,detail:quantities[trace.quantity]||''}:{name:trace.label||trace.name,detail:''};
}
const plain=t=>t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
export class ScopeBar{
 constructor({main,toolbar,channels,quick,view=globalThis.document}){
  this.document=view;this.main=main;this.toolbar=toolbar;this.open=null;this.drawn='';this.filter='';
  const get=id=>view.getElementById(id),make=(tag,className,more={})=>Object.assign(view.createElement(tag),{className,...more});this.get=get;
  this.chips=make('div','scope-chips');this.chips.setAttribute('role','group');this.chips.setAttribute('aria-label','Señales del osciloscopio');
  this.editor=make('div','scope-editor',{hidden:true});this.foot=make('div','scope-foot');
  // The places go into the document first, so that what moves to them can always be found by its name.
  toolbar.prepend(this.chips);toolbar.append(this.editor);main.append(this.foot);
  // The lists of each channel keep the choice; the person sees them as one list that can be searched.
  main.append(channels);
  this.editor.innerHTML='<header><b></b><button type="button" class="scope-remove">Quitar</button></header><input type="search" class="scope-search" placeholder="Buscar una señal…" aria-label="Buscar una señal" autocomplete="off" spellcheck="false"><div class="scope-list" role="listbox" aria-label="Señales"></div><div class="scope-quantities" role="group" aria-label="Qué medir"></div><p class="scope-hint">También podés tocarla en el esquema.</p>';
  // What is used while measuring goes next to the settings, not under them.
  const menu=toolbar.querySelector('.scope-menu');for(const id of ['scope-single','quick-cursors','quick-statistics','quick-wheel','quick-knobs','scope-auto'])toolbar.insertBefore(get(id),menu);
  menu.querySelector('.scope-actions').addEventListener('click',e=>{if(e.target.closest('button'))menu.open=false;});
  // The vertical knobs are those of one channel: the one that is chosen here, on its button or on its wave.
  const knob=(id,label,text)=>{const l=make('label','scope-knob');l.innerHTML=`<span>${text}</span><select id="${id}" aria-label="${label}"></select>`;return l;},channel=get('measure-channel').closest('label');channel.classList.add('scope-of');
  get('time-div').closest('label').after(channel,knob('scope-vdiv','Escala vertical del canal','Escala'),knob('scope-coupling','Acople del canal','Acople'));
  get('scope-coupling').innerHTML='<option value="dc">CC</option><option value="ac">CA</option>';get('scope-coupling').title='CC muestra la señal completa. CA le quita su nivel continuo, para ver de cerca un rizado o un ruido.';
  get('scope-vdiv').addEventListener('change',e=>this.onScale?.(e.target.value==='auto'?'auto':Number(e.target.value)));get('scope-coupling').addEventListener('change',e=>this.onCoupling?.(e.target.value));
  this.foot.append(quick,get('cursor-reading'));main.insertBefore(get('scope-measures'),this.foot);
  this.chips.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.chip==='M'){menu.open=true;get('scope-math').focus();return;}if(b.dataset.ref){this.onReference?.(b.dataset.ref==='keep');return;}if(b.dataset.add!==undefined)this.add();else {this.onChannel?.(b.dataset.chip);this.edit(this.open===b.dataset.chip?null:b.dataset.chip);}});
  this.editor.addEventListener('click',e=>{
   const b=e.target.closest('button');if(!b)return;
   if(b.dataset.signal!==undefined)this.choose(b.dataset.signal);else if(b.dataset.quantity)this.set('quantity-',b.dataset.quantity);
   else if(b.classList.contains('scope-remove'))this.remove(this.open);
  });
  const search=this.editor.querySelector('.scope-search');search.addEventListener('input',()=>{this.filter=search.value;this.list();});
  this.editor.addEventListener('keydown',e=>{
   const rows=[...this.editor.querySelectorAll('[data-signal]')],at=rows.indexOf(view.activeElement);
   if(e.key==='Enter'&&e.target===search&&rows.length){e.preventDefault();this.choose(rows[0].dataset.signal);}
   if(['ArrowDown','ArrowUp'].includes(e.key)&&rows.length){e.preventDefault();const next=e.key==='ArrowDown'?at+1:at-1;if(next<0)search.focus();else rows[Math.min(next,rows.length-1)].focus();}
  });
  view.addEventListener('pointerdown',e=>{
   if(!this.open||this.editor.contains(e.target)||this.chips.contains(e.target))return;
   if(e.button===0&&this.onPick?.(this.open,e.target)){e.preventDefault();e.stopImmediatePropagation();}
   this.edit(null);
  },true);
  view.addEventListener('keydown',e=>{if(e.key!=='Escape'||!this.open)return;e.preventDefault();e.stopImmediatePropagation();const name=this.open;this.edit(null);this.chip(name)?.focus();},true);
 }
 chip(name){return this.chips.querySelector(`[data-chip="${name}"]`);}
 /** Sets a choice of the open channel as if it had been picked in its own list. */
 set(prefix,value,name=this.open){
  const e=this.get(prefix+name.toLowerCase());e.value=value;for(const type of ['input','change'])e.dispatchEvent(new Event(type,{bubbles:true}));this.list();
 }
 choose(value){this.set('channel-',value);}
 /** The free channel that the next signal takes, or null when the four are in use. */
 free(){return names.find(n=>n==='B'?this.get('channel-b-off').checked:n!=='A'&&!this.get('channel-'+n.toLowerCase()).value)||null;}
 add(){
  const name=this.free();if(!name)return;const select=this.get('channel-'+name.toLowerCase());
  if(name==='B')this.get('channel-b-off').checked=false;
  const used=names.filter(n=>n!==name).map(n=>this.get('channel-'+n.toLowerCase()).value),options=[...select.options].filter(o=>o.value),value=name==='B'&&select.value||(options.find(o=>!used.includes(o.value))||options[0])?.value||'';
  this.pending=name;this.set('channel-',value,name);
 }
 remove(name){
  if(!name||name==='A')return;this.edit(null);
  if(this.get('trigger-source').value===name){this.set('trigger-','A','source');this.set('trigger-','off','mode');}
  if(name==='B'){this.get('channel-b-off').checked=true;this.set('channel-',this.get('channel-b').value,name);}else this.set('channel-','',name);
 }
 /** Opens the choices of a channel next to its button, or closes them. */
 edit(name){
  this.open=name;this.editor.hidden=!name;this.document.body.classList.toggle('scope-picking',!!name);for(const b of this.chips.querySelectorAll('[data-chip]'))b.setAttribute('aria-expanded',String(b.dataset.chip===name));
  if(!name)return;
  const search=this.editor.querySelector('.scope-search');this.filter=search.value='';this.editor.dataset.channel=name;this.list();
  // Over the schematic if there is room there, so that the plot stays in sight while choosing.
  // It rests 38 px over the bar, clear of the panel's own heading (.scope-editor.up in shell.css).
  const chip=this.chip(name),bar=this.toolbar.getBoundingClientRect(),limit=this.document.querySelector('.workbench').getBoundingClientRect(),above=bar.top-limit.top-42,below=limit.bottom-bar.bottom-10,up=above>=230||above>below;
  this.editor.classList.toggle('up',up);this.editor.style.maxHeight=Math.max(150,Math.min(380,up?above:below))+'px';
  this.editor.style.left=Math.max(4,Math.min(bar.width-this.editor.offsetWidth-6,chip?.offsetLeft||0))+'px';
  search.focus({preventScroll:true});this.editor.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'});
 }
 list(){
  const name=this.open;if(!name)return;const held=this.document.activeElement?.dataset,again=held?.signal!==undefined?`[data-signal="${CSS.escape(held.signal)}"]`:held?.quantity?`[data-quantity="${held.quantity}"]`:null;const select=this.get('channel-'+name.toLowerCase()),quantity=this.get('quantity-'+name.toLowerCase()),wanted=plain(this.filter.trim()),e=this.editor;
  e.querySelector('header b').textContent='Señal '+name;e.querySelector('.scope-remove').hidden=name==='A';
  const row=o=>{const [first,...rest]=o.textContent.split(' · ');return `<button type="button" role="option" data-signal="${esc(o.value)}" aria-selected="${o.value===select.value}"><b>${esc(first)}</b> ${esc(rest.join(' · '))}</button>`;};
  const blocks=[...select.querySelectorAll('optgroup')].map(g=>({label:g.label.split(' · ')[0],rows:[...g.querySelectorAll('option')].filter(o=>!wanted||plain(o.textContent).includes(wanted))})).filter(b=>b.rows.length);
  const shown=blocks.map(b=>({...b,rows:b.rows.slice(0,200)}));
  e.querySelector('.scope-list').innerHTML=shown.map(b=>`<p>${esc(b.label)}</p>${b.rows.map(row).join('')}`).join('')||'<p>Ninguna señal con ese nombre.</p>';
  // What can be measured of it, in words. Between two points there is only a voltage.
  const choices=[...quantity.options].filter(o=>!o.hidden);
  e.querySelector('.scope-quantities').innerHTML=quantity.disabled?'':choices.map(o=>`<button type="button" data-quantity="${o.value}" aria-pressed="${o.value===quantity.value}">${esc(o.textContent.replace(/ \((V|A)\)$/,''))}</button>`).join('');
  // The lists are drawn again after each choice: the keyboard stays where it was.
  if(again)(e.querySelector(again)||e.querySelector('.scope-search')).focus({preventScroll:true});
 }
 update({traces,project,scales={},vertical={},moved=false,reference=null,keeps=false}){
  // An empty sheet has nothing to be missing.
  const html=(project?.components.length===0?[]:traces).map(t=>{const {name,detail}=channelTitle(t,project),key=t.key==='M'?'M':t.name,own=this.get('scope-view').value==='time'?vertical[key]:null;return `<button type="button" class="scope-chip ${key.toLowerCase()} ${t.available===false?'missing':''}${own?.active&&traces.length>1?' active':''}" data-chip="${key}" aria-haspopup="true" title="${esc(t.key==='M'?'Operación entre canales':(t.label||name)+(own?` · ${format(own.div,own.unit)}/div`:'')+' · clic para cambiarla')}"><b>${key==='M'?'ƒ':key}</b><span>${esc(t.key==='M'?t.label:name)}</span>${detail?`<small>${esc(detail)}</small>`:''}${own?`<em>${esc(format(own.div,own.unit))}<u>/div</u>${own.coupling==='ac'?' ~':''}</em>`:''}</button>`;}).join('')+(this.free()?`<button type="button" class="scope-add" data-add title="Agregar otra señal">${icon('plus')}<span>Señal</span></button>`:'')+this.reference(reference,keeps&&this.get('scope-view').value==='time');
  if(html!==this.drawn){
   const held=this.document.activeElement?.dataset?.chip;this.drawn=html;this.chips.innerHTML=html;
   for(const b of this.chips.querySelectorAll('[data-chip]'))b.setAttribute('aria-expanded',String(this.open===b.dataset.chip));if(held)this.chip(held)?.focus();
  }
  if(this.pending){const name=this.pending;this.pending=null;this.edit(name);}else if(this.open){const state=this.get('channel-'+this.open.toLowerCase()).value+'|'+this.get('quantity-'+this.open.toLowerCase()).disabled;if(state!==this.listed){this.listed=state;this.list();}}
  // Automatic scales say which one they chose; a scale that nobody uses does not show.
  const units=new Set(traces.filter(t=>t.available!==false).map(t=>t.unit)),get=this.get,view=get('scope-view').value,waves=view==='time',spectrum=view==='fft',cursors=get('cursor-mode').value;
  for(const [id,text,used]of [['time-div',scales.time,true],['volts-a',scales.V,!waves&&!spectrum&&(units.has('V')||!units.size)],['amps-div',scales.A,!waves&&!spectrum&&units.has('A')]]){
   const select=get(id),auto=[...select.options].find(o=>o.value==='auto'),label=text?`Auto · ${text}`:'Auto';if(auto&&auto.textContent!==label)auto.textContent=label;select.closest('label').hidden=!used;
  }
  // The trigger goes away with its signal: on another one, its level would mean something else.
  const source=get('trigger-source');if(!traces.some(t=>t.name===source.value)){source.value='A';get('trigger-mode').value='off';}
  // Each view shows only its own settings.
  const armed=waves&&get('trigger-mode').value!=='off',show=(id,on)=>{get(id).closest('label').hidden=!on;};show('trigger-mode',waves);show('trigger-source',armed);show('trigger-level',armed);if(get('trigger-run'))show('trigger-run',armed);for(const id of ['scope-single','quick-wheel','quick-knobs'])if(get(id))get(id).hidden=!waves;show('measure-channel',spectrum||waves);this.knobs(waves&&vertical);show('fft-scale',spectrum);get('quick-cursors').hidden=!waves;
  show('scope-expression',get('scope-math').value==='expression');show('cursor-active',cursors!=='off');for(const e of this.toolbar.querySelectorAll('.wave-option'))e.hidden=!waves;for(const e of this.toolbar.querySelectorAll('.fft-option'))e.hidden=!spectrum;
  for(const o of get('trigger-source').options)o.disabled=!traces.some(t=>t.name===o.value);
  get('scope-auto').hidden=['time-div','volts-a','amps-div'].every(id=>get(id).value==='auto')&&!Number(get('offset-a').value)&&!moved;
 }
 /** The wave that is kept in the background, with what had another value then, and the button that keeps one. */
 reference(own,time){
  if(!time)return '';if(!own)return '<button type="button" class="scope-add" data-ref="keep" title="Guarda la onda elegida, punteada en el fondo, para compararla con lo que cambies">'+icon('plus')+'<span>Ref</span></button>';
  const note=own.changes.slice(0,2).join(', ')+(own.changes.length>2?'…':'');return `<button type="button" class="scope-chip scope-ref" data-ref="drop" title="${esc(`Referencia de ${own.name}${own.changes.length?', con '+own.changes.join(', '):', igual que ahora'} · clic para quitarla`)}"><b>REF ${esc(own.name)}</b>${note?`<span>${esc(note)}</span>`:''}${icon('close')}</button>`;
 }
 /** The scale and the coupling of the chosen channel. */
 knobs(vertical){
  const {get}=this,[key,own]=Object.entries(vertical||{}).find(([,v])=>v.active)||[],scale=get('scope-vdiv'),coupling=get('scope-coupling');for(const e of [scale,coupling])e.closest('label').hidden=!own;if(!own)return;
  const channel=get('measure-channel');if(channel.value!==key)channel.value=key;
  if(this.document.activeElement!==coupling||coupling.value!==own.coupling)coupling.value=own.coupling;
  const say=v=>format(v,own.unit)+'/div',known=scaleSteps.some(v=>Math.abs(v-own.div)<=v*1e-9),steps=known||own.auto?scaleSteps:[...scaleSteps,own.div].sort((a,b)=>a-b),label='Auto · '+say(own.div),drawn=own.unit+'|'+steps.length+'|'+(own.auto?'':own.div*!known);
  if(scale.dataset.drawn!==drawn){scale.dataset.drawn=drawn;scale.innerHTML='<option value="auto"></option>'+steps.map(v=>`<option value="${v}">${esc(say(v))}</option>`).join('');}
  if(scale.options[0].textContent!==(own.auto?label:'Auto'))scale.options[0].textContent=own.auto?label:'Auto';scale.value=own.auto?'auto':String(steps.find(v=>Math.abs(v-own.div)<=v*1e-9));
 }
}
