// The settings of the program itself, which are not part of any circuit. For now one: whether the graphics card is used.
// On the desktop the main process keeps it, because it has to know before there is a window; in a browser it stays there.
const KEY='circuitlab-hardware-acceleration';
/** The same requests as the desktop, for a browser: there is no window of our own to draw, so nothing waits for a restart. */
export const browserAcceleration=(storage=localStorage)=>async wanted=>{
 if(typeof wanted==='boolean')storage.setItem(KEY,String(wanted));
 let stored=null;try{stored=storage.getItem(KEY);}catch{}
 const on=stored!=='false';return {wanted:on,active:on};
};
/** What is left to happen for the choice to be complete, in words. */
export const pendingRestart=({wanted,active})=>wanted===active?'':wanted
 ?'La placa de video se va a usar cuando cierres CircuitLab Studio y lo vuelvas a abrir.'
 :'El campo ya se calcula con el procesador. Para que la ventana también deje de usar la placa de video, cerrá CircuitLab Studio y volvé a abrirlo.';

export class AppSettings{
 /** `ask` gives {wanted, active}, and with a boolean it changes what is wanted. `apply` receives whether the card can be used now. */
 constructor({document,modal,ask,apply,notify,desktop=false,updates=null,language=null}){
  Object.assign(this,{document,modal,ask,apply,notify,desktop,updates,language});this.speech=null;this.state={wanted:true,active:true};this.choices=0;
  document.getElementById('dialog-content')?.addEventListener('change',e=>{if(e.target.id==='hardware-acceleration')return this.choose(e.target.checked);if(e.target.id==='language')return this.speak(e.target.value);if(e.target.id==='update-wanted')return this.updates?.choose(e.target.checked);});
  if(updates)document.getElementById('dialog-content')?.addEventListener('click',e=>{if(e.target.id==='update-check')return updates.check();});
 }
 use(state){this.state=state;this.apply(state.wanted&&state.active);}
 async load(){try{this.use(await this.ask());}catch{/* It stays as it comes: with the card. */}}
 async open(){
  await this.load();await this.updates?.load();try{this.speech=await this.language?.()??null;}catch{this.speech=null;}
  this.modal('Ajustes',`<div class="app-settings">${this.speech?`<label class="language-row" translate="no"><span>Idioma · Language</span><select id="language" aria-describedby="language-about">${[['auto','Igual que el sistema · Same as the system'],['es','Español'],['en','English']].map(([id,name])=>`<option value="${id}" ${id===this.speech.chosen?'selected':''}>${name}</option>`).join('')}</select></label><p id="language-about">La ventana se abre de nuevo con el mismo circuito. Tus nombres y tus notas quedan como los escribiste.</p><hr>`:''}<label class="cable-check"><input id="hardware-acceleration" type="checkbox" aria-describedby="hardware-about" ${this.state.wanted?'checked':''}><span>Aceleración por hardware</span></label><p id="hardware-about">Usa la placa de video para ${this.desktop?'dibujar la ventana y ':''}calcular el campo de la pestaña Placa. ${this.desktop?'Desactivala si la ventana parpadea, queda en negro o se ve mal, o para comparar.':'Desactivala si ese mapa se ve mal, o para comparar.'} Sin ella, el mapa del campo tiene menos puntos. La simulación y el osciloscopio se calculan siempre con el procesador.</p><p id="hardware-pending" class="app-settings-pending" role="status"></p>${this.updates?.html()||''}</div>`,'settings');
  this.tell();
 }
 tell(){const el=this.document.getElementById('hardware-pending');if(!el)return;el.textContent=pendingRestart(this.state);el.hidden=!el.textContent;}
 async speak(chosen){try{await this.language(chosen);}catch(error){this.notify('No se pudo guardar el ajuste: '+error.message);}}
 /** While a choice is being written there can be another one: only the last one says how the switch and the calculation stay. */
 async choose(wanted){
  const turn=++this.choices;let failure=null;try{this.state=await this.ask(wanted);}catch(error){failure=error;}
  if(turn!==this.choices)return;this.use(this.state);if(failure)this.notify('No se pudo guardar el ajuste: '+failure.message);
  const box=this.document.getElementById('hardware-acceleration');if(box)box.checked=this.state.wanted;this.tell();
 }
}
