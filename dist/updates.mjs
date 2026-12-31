// The notice of a newer version: a line over the schematic that can be closed, and a switch in Ajustes. The desktop process asks and keeps
// what was chosen; nothing is downloaded from here.
export class UpdateNotice{
 /** `ask` talks to the desktop process: with nothing it gives the state, a boolean changes the switch and 'check', 'skip' and 'open' do that. */
 constructor({document,ask,on=()=>{},notify}){
  Object.assign(this,{document,ask,notify});this.state=null;this.closed=false;this.element=document.getElementById('update-notice');
  this.element?.addEventListener('click',e=>{const b=e.target.closest('[data-update]');if(b)void this.act(b.dataset.update);});
  on(state=>this.tell(state));
 }
 tell(state){this.state=state;const shown=!!state?.told&&!this.closed;if(!this.element)return;this.element.hidden=!shown;if(shown)this.element.querySelector('span').textContent=`Hay una versión nueva: CircuitLab Studio ${state.latest}.`;}
 async act(what){
  if(what==='later')this.closed=true;else try{const state=await this.ask(what);if(what==='open')this.closed=true;else this.state=state;}catch(error){this.notify(error.message);}
  this.tell(what==='skip'?{...this.state,told:false}:this.state);
 }
 // ---- in Ajustes ----
 html(){const s=this.state||{wanted:true};return `<hr><label class="cable-check"><input id="update-wanted" type="checkbox" aria-describedby="update-about" ${s.wanted?'checked':''}><span>Avisar cuando haya una versión nueva</span></label><p id="update-about">Una vez por día le pregunta a GitHub cuál es la última. No envía ningún dato tuyo ni de tus circuitos, y no descarga ni instala nada.</p><div class="update-row"><button type="button" class="dialog-action" id="update-check">Buscar ahora</button><span id="update-found" role="status">${this.said(s)}</span></div>`;}
 said({current,latest,checked}){return latest?`Hay una versión nueva: ${latest}. Tenés la ${current}.`:checked?`Tenés la última: ${current}.`:current?`Tenés la versión ${current}.`:'';}
 async load(){try{this.state=await this.ask();}catch{/* Without an answer it stays as it comes. */}}
 async choose(wanted){try{this.state=await this.ask(wanted);}catch(error){this.notify('No se pudo guardar el ajuste: '+error.message);}const box=this.document.getElementById('update-wanted');if(box&&this.state)box.checked=this.state.wanted;}
 async check(){
  const button=this.document.getElementById('update-check'),said=text=>{const el=this.document.getElementById('update-found');if(el)el.textContent=text;};if(button)button.disabled=true;said('Buscando…');
  try{this.state=await this.ask('check');said(this.said(this.state));if(this.state.latest){this.closed=false;this.tell(this.state);}}catch{said('No se pudo preguntar. Revisá la conexión y probá de nuevo.');}
  const now=this.document.getElementById('update-check');if(now)now.disabled=false;
 }
}
