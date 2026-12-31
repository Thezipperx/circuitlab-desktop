// The tab that reads a serial bus: what is on the channels of the oscilloscope, byte by byte, with a list that can be saved.
import {format,parseValue} from './catalog.mjs';
import {PROTOCOLS,LINES,DECODER,BAUDS,normalizeDecoder,decodedRows,textOfLane} from './protocols.mjs';
import {findBuses} from './bus-finder.mjs';
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),MOST=1000;
const options=(list,value)=>list.map(([v,name])=>`<option value="${v}" ${String(v)===String(value)?'selected':''}>${name}</option>`).join('');

export class ProtocolPanel{
 /** `project()` is the circuit and `decoded()` what the oscilloscope read; `save(settings)` keeps them and draws again; `channels()` gives the signal
  * of each channel; `assign(choices)` puts signals on them; `look(start, duration)` takes the screen to a moment. */
 constructor({host,...api}){
  this.api=api;this.shown=null;this.turn=0;this.only='all';
  this.element=document.createElement('section');this.element.className='protocol-panel';this.element.setAttribute('aria-label','Leer un protocolo');host.append(this.element);
  this.element.innerHTML='<form class="protocol-form" novalidate></form><div class="protocol-read"><header></header><div class="protocol-text"></div><div class="protocol-list"></div></div>';
  this.form=this.element.querySelector('form');this.list=this.element.querySelector('.protocol-list');this.head=this.element.querySelector('header');this.text=this.element.querySelector('.protocol-text');
  this.form.addEventListener('submit',e=>e.preventDefault());this.form.addEventListener('change',e=>this.take(e.target));
  this.element.addEventListener('click',e=>{
   const b=e.target.closest('[data-act],[data-row]');if(!b)return;if(b.dataset.act==='find')this.find();if(b.dataset.act==='csv')this.csv();
   if(b.dataset.row!==undefined){const row=this.rows[Number(b.dataset.row)];if(row)this.api.look(row.time,Math.max(row.end-row.time,1e-9));}
  });
  this.head.addEventListener('change',e=>{if(e.target.name==='only'){this.only=e.target.value;this.shown=null;this.refresh();}});
  this.render();
 }
 get settings(){return normalizeDecoder(this.api.project().simulation?.decoder);}
 /** Whether the tab has something to do in this circuit. */
 useful(){if(this.settings||this.wanted)return true;const p=this.api.project();if(this.asked?.of!==p.components)this.asked={of:p.components,any:findBuses(p).length>0};return this.asked.any;}
 /** For whoever asks for it in a circuit where no bus was found. */
 open(){this.wanted=true;}
 take(input){
  const {name,value}=input;if(name==='protocol'){if(!value){this.save(null);return;}const kept=this.settings||{};this.save({...DECODER,threshold:kept.threshold??'auto',format:value==='uart'?'ascii':'hex',protocol:value,lines:this.guess(value)});return;}
  const next={...this.settings};
  try{
   if(name.startsWith('line-')){next.lines={...next.lines};if(value)next.lines[name.slice(5)]=value;else delete next.lines[name.slice(5)];}
   else if(name==='baud'||name==='threshold'){const text=value.trim();next[name]=!text||/^auto/i.test(text)?'auto':parseValue(text.replace(/\s*(baudios?|bauds?|bd|bps)$/i,''));if(name==='baud'&&next.baud!=='auto'&&!(next.baud>=1&&next.baud<=1e8))throw Error('La velocidad va de 1 a 100 M baudios.');}
   else if(name==='inverted')next.inverted=input.checked;else next[name]=['bits','stop','mode'].includes(name)?Number(value):value;
  }catch(error){this.api.notify(error.message);this.render();return;}
  this.save(next);
 }
 /** The channels in their order, for whoever changes the protocol without choosing again. */
 guess(protocol){const names=this.api.channels().filter(c=>c.id).map(c=>c.name),lines=LINES[protocol];return Object.fromEntries(lines.slice(0,protocol==='uart'?1:lines.length).flatMap(([key],i)=>names[i]?[[key,names[i]]]:[]));}
 save(settings){this.api.save(settings&&normalizeDecoder(settings));this.shown=null;this.render();}
 /** Puts a bus of the circuit on the channels. Asked again, the next one. */
 find(){
  const wanted=this.settings?.protocol,all=findBuses(this.api.project()),list=all.filter(b=>b.protocol===wanted).concat(all.filter(b=>b.protocol!==wanted));
  if(!list.length)return this.api.notify(all.loose?`El puerto serie de ${all.loose} no está conectado a nada, y así su onda no se calcula: poné una resistencia de 10 kΩ de TX a GND.`:'No se encontró un bus: hace falta una placa que use su puerto serie, o un chip con SCL y SDA, o con SCK y CS.');
  const last=this.found?.of===this.api.project().id?this.found.key:null,keys=list.map(b=>JSON.stringify(b.lines)),bus=list[(keys.indexOf(last)+1)%list.length];this.found={of:this.api.project().id,key:JSON.stringify(bus.lines)};
  const entries=Object.entries(bus.lines).slice(0,4);this.api.assign(entries.map(([,choice])=>choice));
  const kept=this.settings?.protocol===bus.protocol?this.settings:{...DECODER,format:bus.protocol==='uart'?'ascii':'hex'};this.save({...kept,protocol:bus.protocol,lines:Object.fromEntries(entries.map(([key],i)=>[key,'ABCD'[i]]))});
  this.api.notify(`${PROTOCOLS[bus.protocol]} de ${bus.name}${list.length>1?`. Hay ${list.length}: tocá otra vez para ver el siguiente`:''}.`);
 }
 render(){
  const s=this.settings,channels=this.api.channels(),field=(label,html,more='')=>`<label ${more}><span>${label}</span>${html}</label>`,select=(name,list,value,label)=>`<select name="${name}" aria-label="${label}">${options(list,value)}</select>`;
  const lines=s?LINES[s.protocol].map(([key,name,needed])=>field(name,select('line-'+key,[...(needed&&s.lines[key]?[]:[['',needed?'Elegí un canal':'No se usa']]),...channels.map(c=>[c.name,`${c.name} · ${esc(c.label)}`])],s.lines[key]||'',name))).join(''):'';
  const own=!s?'':s.protocol==='uart'?field('Velocidad',`<input name="baud" list="protocol-bauds" value="${s.baud==='auto'?'Automática':s.baud}" aria-label="Velocidad en baudios" autocomplete="off" spellcheck="false">`)+`<datalist id="protocol-bauds"><option value="${'Automática'}">${BAUDS.map(b=>`<option value="${b}">`).join('')}</datalist>`+field('Bits',select('bits',[5,6,7,8,9].map(n=>[n,n]),s.bits,'Bits de datos'))+field('Paridad',select('parity',[['none','Sin paridad'],['even','Par'],['odd','Impar']],s.parity,'Paridad'))+field('Parada',select('stop',[[1,'1 bit'],[2,'2 bits']],s.stop,'Bits de parada'))+`<label class="protocol-check"><input type="checkbox" name="inverted" ${s.inverted?'checked':''}><span>Señal invertida (RS-232)</span></label>`
   :s.protocol==='spi'?field('Modo',select('mode',[[0,'0 · reposo en bajo, lee al subir'],[1,'1 · reposo en bajo, lee al bajar'],[2,'2 · reposo en alto, lee al bajar'],[3,'3 · reposo en alto, lee al subir']],s.mode,'Modo de SPI'))+field('Bits',select('bits',[4,8,10,12,16,24,32].map(n=>[n,n]),s.bits,'Bits por palabra'))+field('Orden',select('order',[['msb','Primero el más alto'],['lsb','Primero el más bajo']],s.order,'Orden de los bits')):'';
  this.form.innerHTML=`${field('Protocolo',select('protocol',[['','No leer ninguno'],...Object.entries(PROTOCOLS)],s?.protocol||'','Protocolo'))}<button type="button" class="protocol-find" data-act="find" title="Busca en el circuito un puerto serie, un I²C o un SPI y lo pone en los canales">Buscar el bus en el circuito</button>${lines}${own}${s?field('Valores',select('format',[['hex','Hexadecimal'],['dec','Decimal'],['bin','Binario'],['ascii','Letras (ASCII)']],s.format,'Cómo mostrar los valores'))+field('Umbral',`<input name="threshold" value="${s.threshold==='auto'?'Automático':format(s.threshold,'V')}" aria-label="Tensión que separa el 0 del 1" autocomplete="off" spellcheck="false">`):''}`;
  this.refresh();
 }
 /** Shows what was read, when it is another thing. */
 refresh(){
  if(!this.api.visible())return;const s=this.settings,data=s?this.api.decoded():null;if(this.shown&&this.shown===data)return;this.shown=data;
  const rows=this.rows=data?decodedRows(data).filter(r=>this.only==='all'||(this.only==='data'?['address','data'].includes(r.what):r.error)):[],all=data?data.lanes.reduce((n,l)=>n+l.frames.filter(f=>['address','data'].includes(f.kind)).length,0):0,wrong=data?data.lanes.reduce((n,l)=>n+l.frames.filter(f=>f.error).length,0):0;
  this.head.innerHTML=!s?'':`<b>${all} ${all===1?'byte':s.protocol==='spi'&&s.bits!==8?'palabras':'bytes'}</b>${data?.baud?`<span>${data.baud} baudios${s.baud==='auto'?' (medidos)':''}</span>`:''}${wrong?`<span class="protocol-wrong">${wrong} con error</span>`:''}<span class="protocol-fill"></span><select name="only" aria-label="Qué filas mostrar">${options([['all','Todo'],['data','Solo los bytes'],['errors','Solo los errores']],this.only)}</select><button type="button" data-act="csv" ${rows.length?'':'disabled'}>Guardar CSV</button>`;
  const spoken=s?.protocol==='uart'&&data?data.lanes.map(l=>[l,textOfLane(l)]).filter(([,t])=>t.trim()):[];
  this.text.innerHTML=[...(data?.notes||[]).map(n=>`<p class="protocol-note">${esc(n)}</p>`),...spoken.map(([l,t])=>`<pre translate="no" aria-label="Texto del canal ${l.channel}">${data.lanes.length>1?`<b>${l.channel}</b> `:''}${esc(t.length>2000?'…'+t.slice(-2000):t)}</pre>`)].join('');
  this.list.innerHTML=!s?'<div class="protocol-empty"><p>Leé lo que dice un bus</p>Elegí UART, I²C o SPI y en qué canales están sus señales, o tocá «Buscar el bus en el circuito». Los bytes aparecen acá y sobre la onda.</div>'
   :!rows.length?`<div class="protocol-empty">${this.api.result()?this.only==='all'?'No se leyó ningún byte en lo que hay capturado.':'Nada que mostrar con ese filtro.':'Todavía no hay una captura: tocá Simular.'}</div>`
   :`<table><thead><tr><th>Tiempo</th>${data.lanes.length>1?'<th>Línea</th>':''}<th>Qué es</th><th>Hex</th><th>Decimal</th><th>Letra</th><th>Detalle</th></tr></thead><tbody>${rows.slice(0,MOST).map((r,i)=>`<tr data-row="${i}" class="${r.error?'wrong':['data','address'].includes(r.what)?'':'quiet'}" title="Ver este momento en la onda"><td>${format(r.time,'s',7)}</td>${data.lanes.length>1?`<td>${r.lane}</td>`:''}<td>${r.kind}</td><td>${r.hex||''}</td><td>${r.dec||''}</td><td translate="no">${esc(r.letter||'')}</td><td>${r.detail}</td></tr>`).join('')}</tbody></table>${rows.length>MOST?`<p class="protocol-note">Se muestran ${MOST} de ${rows.length} filas. El CSV las trae todas.</p>`:''}`;
 }
 csv(){
  const quote=v=>`"${String(v??'').replaceAll('"','""')}"`,rows=[['tiempo_s','fin_s','linea','que_es','hex','decimal','letra','detalle'],...this.rows.map(r=>[r.time,r.end,r.lane,r.kind,r.hex,r.dec,r.letter,r.detail])];
  this.api.download(rows.map(r=>r.map((v,i)=>i<2&&typeof v==='number'?v:quote(v)).join(',')).join('\n'),this.settings.protocol+'.csv','text/csv');
 }
}
