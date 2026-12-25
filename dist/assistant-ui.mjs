// The assistant that works in this window. While there is one, the status bar says so and what it is doing; from
// there the person can send it away, and connect another.
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const doing={'project.build':'arma un circuito','project.load':'abre un circuito','project.example':'abre un ejemplo','project.describe':'lee el circuito','project.new':'empieza un circuito','file.open':'abre un archivo','file.save':'guarda el circuito','file.export':'exporta un archivo','simulation.run':'simula','simulation.result':'mide','simulation.analyze':'analiza','simulation.parts':'elige piezas','view.capture':'mira la ventana','firmware.set':'programa una placa','firmware.load':'programa una placa'};
const groups={schematic:'edita el esquema',project:'trabaja en el circuito',simulation:'mide',view:'mira la ventana',firmware:'lee un programa',file:'usa un archivo',library:'busca un componente',edit:'deshace cambios'};
/** What the assistant is doing, in a few words. */
export const describeWork=command=>doing[command]||groups[String(command||'').split('.')[0]]||'trabaja';

export class AssistantView{
 constructor({document,modal,api,notify,copy=text=>navigator.clipboard.writeText(text)}){
  Object.assign(this,{document,modal,api,notify,copy});this.state={on:false};this.client=0;
  const status=document.querySelector('.statusbar');this.chip=document.createElement('button');this.chip.type='button';this.chip.id='assistant-chip';this.chip.hidden=true;this.chip.onclick=()=>this.open();status?.insertBefore(this.chip,status.children[1]||null);
  const content=document.getElementById('dialog-content');content?.addEventListener('click',e=>this.click(e));
  api.onAssistant(state=>this.update(state));
 }
 update(state){
  const before=this.state;this.state=state;
  // The channel may be open with nobody in it: the mark is for whoever has already asked for something.
  this.chip.hidden=!state.on||!state.seen;const busy=state.busy?.command;this.chip.classList.toggle('busy',!!busy);
  const text='Asistente'+(busy?': '+describeWork(busy):' conectado');if(this.chip.textContent!==text)this.chip.textContent=text;this.chip.title='Un asistente puede usar esta ventana · clic para ver opciones';
  if(state.on&&state.seen&&!before.seen)this.notify('Un asistente se conectó a esta ventana. Lo que haga se puede deshacer.');
  if(this.document.getElementById('assistant-state'))this.renderState();
 }
 async open(){this.setup=await this.api.assistantSetup();this.state={...this.state,...this.setup};this.modal('Conectar un asistente',`<div class="assistant-setup"><p id="assistant-state"></p><div id="assistant-clients"></div></div>`,'assistant');this.renderState();this.renderClients();}
 renderState(){
  const el=this.document.getElementById('assistant-state'),{on,refused,seen,done,last}=this.state;if(!el)return;
  const text=refused?'Cortaste el acceso: ningún asistente puede usar esta ventana hasta que lo permitas o la cierres.':on&&seen?`Hay un asistente conectado${done?`: hizo ${done} ${done===1?'pedido':'pedidos'}, el último «${last}»`:''}. Usa los mismos comandos que la interfaz y se puede deshacer lo que cambie.`:'Un asistente como Claude o Codex puede armar circuitos, simularlos y medirlos en esta ventana. Elegí el tuyo y copiá su configuración; la próxima vez que lo uses se conecta solo.';
  const html=`<span>${esc(text)}</span>${refused?'<button class="dialog-action" data-assistant="allow">Permitir de nuevo</button>':on&&seen?'<button class="dialog-action" data-assistant="refuse">Cortar el acceso</button>':''}`;if(el.innerHTML!==html)el.innerHTML=html;
 }
 renderClients(){
  const el=this.document.getElementById('assistant-clients'),{clients=[],needs}=this.setup||{};if(!el)return;
  if(needs==='node'){el.innerHTML='<div class="issue warning"><span class="issue-text">La versión portátil no puede atender a un asistente por sí sola. Usá la versión instalada, o instalá Node.js 18 o posterior y volvé a abrir esta ventana.</span></div>';return;}
  const c=clients[this.client]||clients[0];if(!c){el.innerHTML='';return;}
  el.innerHTML=`<div class="assistant-tabs" role="tablist" aria-label="Asistente">${clients.map((o,i)=>`<button type="button" role="tab" data-assistant-client="${i}" aria-selected="${o===c}">${esc(o.name)}</button>`).join('')}</div><div class="assistant-how"><p>${esc(c.where)}</p><button class="dialog-action primary" data-assistant="copy">Copiar</button></div><pre tabindex="0">${esc(c.text)}</pre>${this.setup.portable?'<p class="muted">Es la versión portátil: si movés el archivo a otra carpeta, copiá la configuración otra vez.</p>':''}`;
 }
 async click(e){
  const b=e.target.closest('[data-assistant],[data-assistant-client]');if(!b)return;
  if(b.dataset.assistantClient!==undefined){this.client=Number(b.dataset.assistantClient);this.renderClients();return;}
  const action=b.dataset.assistant;
  try{
   if(action==='copy'){await this.copy((this.setup.clients[this.client]||this.setup.clients[0]).text);this.notify('Configuración copiada.');}
   if(action==='refuse'||action==='allow'){this.state={...this.state,...await this.api.allowAssistant(action==='allow')};this.renderState();}
  }catch(error){this.notify(error.message);}
 }
}
