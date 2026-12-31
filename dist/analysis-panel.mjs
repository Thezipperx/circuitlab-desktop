// Analysis tab of the bottom panel. Work runs in threads of its own, so the editor
// never blocks and a long Monte Carlo can be cancelled.
import {Plot,resultCSV} from './plot.mjs';
import {availableOutputs,realTopology,stimulusSources,sweepTargets} from './analysis.mjs';
import {format,parseValue} from './catalog.mjs';
import {AnalysisPool,cores,threadsFor} from './parallel.mjs';
import {ProgressEstimate,remainingText} from './run-progress.mjs';
import {ROLES,percent,rowsOf,withLoads} from './efficiency.mjs';

const groups=[
 ['Frecuencia',[['ac','Respuesta en frecuencia (Bode)'],['noise','Ruido']]],
 ['Continua',[['op','Punto de operación'],['dc','Barrido DC'],['thevenin','Thévenin / Norton']]],
 ['Tiempo',[['efficiency','Eficiencia y pérdidas'],['fourier','Fourier y THD']]],
 ['Variación',[['parameter','Paramétrico'],['montecarlo','Monte Carlo'],['sensitivity','Sensibilidad y peor caso']]],
];
const hints={efficiency:'Cuánta potencia entra, cuánta llega a la carga y en qué partes se pierde.',ac:'Magnitud y fase alrededor del punto de operación.',noise:'Densidad de ruido en la salida y referida a la entrada.',op:'Tensiones y corrientes en reposo.',dc:'Curva de transferencia o familia de curvas.',thevenin:'Equivalente visto entre dos nodos.',fourier:'Armónicos sobre períodos completos de la señal asentada.',parameter:'Compará varios valores de un parámetro.',montecarlo:'Efecto de las tolerancias sobre la respuesta.',sensitivity:'Qué componente pesa más y el extremo si todos se desvían.'};
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=(text,label)=>{try{return parseValue(text);}catch{throw Error(label+': valor inválido.');}};
const defaults={start:'10',stop:'1M',points:'200',dcStart:'0',dcStop:'10',dcPoints:'101',values:'1k, 2,2k, 4,7k, 10k',duration:'5m',steps:'400',runs:'50',tolR:'5',tolC:'10',tolL:'10',harmonics:'9',measure:'dc',frequency:'1k',fundamental:'1k',effStart:'1',effStop:'100',effPoints:'8',patience:'15'};

const THREADS='circuitlab-threads',stored=()=>{try{return localStorage.getItem(THREADS)||'';}catch{return '';}};
/** The sources that an analysis can move: neither a square one nor a clock has a small signal of its own. */
const stimuli=p=>stimulusSources(p).filter(c=>['ac','funcgen','dc','battery','pwl','current','isource'].includes(c.type));
export class AnalysisPanel{
 constructor({host,project,simulation,notify,download,focusComponents,show=()=>{},createWorker=()=>new Worker('./simulation-worker.mjs',{type:'module'})}){
  Object.assign(this,{host,project,simulation,notify,download,focusComponents,showPane:show});
  this.pool=new AnalysisPool({create:createWorker,limit:()=>threadsFor(this.form.threads)});
  this.tab='ac';this.form={...defaults,threads:stored()};this.selected=null;this.result=null;this.running=false;
  this.element=document.createElement('section');
  this.element.className='analysis-window';this.element.setAttribute('aria-label','Análisis');
  this.element.innerHTML=`<div class="analysis-body"><form class="analysis-form" novalidate></form><div class="analysis-result"><div class="analysis-empty"></div><div class="analysis-plot" hidden></div><div class="analysis-html" hidden></div><div class="analysis-metrics" hidden></div><div class="analysis-warnings" hidden></div></div></div>`;
  host.append(this.element);
  this.formElement=this.element.querySelector('form');
  this.plot=new Plot(this.element.querySelector('.analysis-plot'));
  this.bind();this.renderForm();this.renderIdle();
 }
 bind(){
  this.formElement.addEventListener('submit',e=>{e.preventDefault();this.run();});
  this.formElement.addEventListener('input',e=>{if(e.target.name&&e.target.name!=='analysisType')this.form[e.target.name]=e.target.type==='checkbox'?e.target.checked:e.target.value;});
  this.formElement.addEventListener('change',e=>{
   if(e.target.name==='analysisType'){this.select(e.target.value);return;}
   if(e.target.dataset.rerender!==undefined){this.form[e.target.name]=e.target.value;if(e.target.name==='against'&&e.target.value){const v=this.target(e.target.value).value;if(v)Object.assign(this.form,{effStart:format(v/5,''),effStop:format(v*5,'')});}this.renderForm();}
   if(e.target.dataset.output!==undefined)this.storeOutputs();
   if(e.target.name==='threads')try{localStorage.setItem(THREADS,e.target.value);}catch{}
  });
  this.formElement.addEventListener('click',e=>{const a=e.target.closest('[data-action]');if(!a)return;if(a.dataset.action==='csv')this.exportCSV();if(a.dataset.action==='svg')this.exportSVG();if(a.dataset.action==='cancel')this.cancel();if(a.dataset.action==='own-load'){this.loads=null;if(this.result?.parts)this.result=withLoads(this.result,null);this.renderForm();if(this.result)this.renderResult();}});
  this.element.querySelector('.analysis-html').addEventListener('click',e=>{const b=e.target.closest('[data-role]');if(b)this.toggleLoad(b.dataset.role);});
 }
 open(tab){this.showPane(tab);if(tab&&tab!==this.tab)this.select(tab);else this.shown();}
 // The circuit may have changed while the tab was hidden.
 shown(){this.selected=null;this.renderForm();if(!this.result&&!this.running)this.renderIdle();this.plot.draw();}
 /** The circuit was edited, or another one was opened. Of another one, neither the result nor the chosen signals
  * mean anything; of the same one, only the lists of the form may have changed. */
 refresh(id){
  if(this.owner!==id){this.owner=id;this.cancel();this.result=this.selected=this.loads=null;this.renderIdle();}
  clearTimeout(this.pending);this.pending=setTimeout(()=>{
   if(!this.element.checkVisibility())return;
   const fields=()=>this.formElement.querySelector('.analysis-fields'),top=fields()?.scrollTop||0,active=this.formElement.contains(document.activeElement)?document.activeElement.name:'';
   this.renderForm();fields().scrollTop=top;if(active)this.formElement.elements[active]?.focus?.();
  },250);
 }
 // What was being calculated is not what was chosen now: it stops.
 select(tab){this.cancel();this.tab=tab;this.result=null;this.renderForm();this.renderIdle();}
 // Component-driven entry point used by the schematic context menu.
 sweep(component,property='value'){this.open('parameter');const key=component+'|'+property,select=this.formElement.querySelector('[name=target]');if(select&&[...select.options].some(o=>o.value===key)){select.value=key;this.form.target=key;}}
 field(name,label,hint=''){return `<label>${esc(label)}<input name="${name}" value="${esc(this.form[name]??'')}" autocomplete="off" spellcheck="false">${hint?`<small>${esc(hint)}</small>`:''}</label>`;}
 selectField(name,label,options,{rerender=false}={}){
  const current=this.form[name];
  return `<label>${esc(label)}<select name="${name}" ${rerender?'data-rerender':''}>${options.map(([value,text])=>`<option value="${esc(value)}" ${value===current?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
 }
 outputsField(multiple=true,{voltageOnly=false}={}){
  const p=this.project(),key=o=>[o.kind,o.component,o.terminal??''].join('|'),all=availableOutputs(p,this.simulation()).filter(o=>!voltageOnly||o.kind!=='current');
  if(!all.length)return '<p class="analysis-note">Agregá componentes al circuito para elegir señales.</p>';
  if(!this.selected||!this.selected.some(k=>all.some(o=>key(o)===k)))this.selected=this.defaultOutputs(all).map(key);
  if(!multiple&&this.selected.length>1)this.selected=this.selected.slice(0,1);
  return `<fieldset class="analysis-outputs"><legend>${multiple?'Señales':'Señal'}</legend><div>${all.map(o=>`<label><input type="${multiple?'checkbox':'radio'}" name="output" data-output value="${esc(key(o))}" ${this.selected.includes(key(o))?'checked':''}>${esc(o.label)}</label>`).join('')}</div></fieldset>`;
 }
 /** How many cores a sweep takes: all of them, unless the computer is wanted for something else. */
 threadsField(){
  const most=cores();if(most<2)return '';const list=[...new Set([1,2,4,8,16,32].filter(n=>n<most))];
  return this.selectField('threads','Núcleos',[['',`Todos los libres (${most})`],...list.map(n=>[String(n),n===1?'1':String(n)])]);
 }
 // Prefer the component the example or user marked as the scope's channel B.
 defaultOutputs(all){
  const p=this.project(),ref=p.simulation?.channelB,c=p.components.find(item=>item.ref===ref),preferred=c&&(all.find(o=>o.kind==='drop'&&o.component===c.id)||this.outputOf(all,c));
  return [preferred||all.find(o=>o.kind==='node')||all[0]];
 }
 // The output terminal of an amplifier may be listed under another component of that net.
 outputOf(all,c){let cp;try{cp=realTopology(this.project(),this.simulation()).cp[c.id];}catch{return null;}const node=cp?.[c.type==='opamp'?2:0];return all.find(o=>o.kind==='node'&&o.node===node)||null;}
 storeOutputs(){this.selected=[...this.formElement.querySelectorAll('[data-output]:checked')].map(i=>i.value);}
 outputs(){
  const all=availableOutputs(this.project(),this.simulation()),key=o=>[o.kind,o.component,o.terminal??''].join('|');
  this.storeOutputs();
  return all.filter(o=>this.selected.includes(key(o)));
 }
 subAnalysis(){
  const kind=this.form.subType||'transient',sources=stimuli(this.project());
  return `${this.selectField('subType','Analizar con',[['transient','Transitorio'],['ac','Respuesta en frecuencia'],['dc','Punto de operación']],{rerender:true})}${kind==='transient'?`<div class="analysis-pair">${this.field('duration','Duración')}${this.field('steps','Muestras')}</div>`:kind==='ac'?`${this.selectField('source','Estímulo',sources.map(c=>[c.id,c.ref+' · '+c.name]))}<div class="analysis-pair">${this.field('start','Desde (Hz)')}${this.field('stop','Hasta (Hz)')}</div>`:''}`;
 }
 renderForm(){
  const p=this.project(),targets=sweepTargets(p).map(t=>[t.component+'|'+t.property,t.label]),sources=stimuli(p),net=availableOutputs(p,this.simulation()).filter(o=>o.kind==='node').map(o=>[o.component+'|'+o.terminal,o.label]),stimulus=sources.map(c=>[c.id,c.ref+' · '+c.name]);
  if(!this.form.source||!sources.some(c=>c.id===this.form.source))this.form.source=(sources.find(c=>['ac','funcgen'].includes(c.type))||sources[0])?.id||'';
  if(!this.form.target||!targets.some(t=>t[0]===this.form.target))this.form.target=(targets[1]||targets[0])?.[0]||'';
  if(!this.form.nodePositive||!net.some(n=>n[0]===this.form.nodePositive)){this.form.nodePositive=net[0]?.[0]||'';this.form.nodeNegative='';this.form.exclude='';this.theveninDefaults(p);}
  // What was taken out of the circuit cannot stay chosen: the list would show another thing.
  if(this.form.secondTarget&&!targets.some(t=>t[0]===this.form.secondTarget))this.form.secondTarget='';
  if(this.form.against&&!targets.some(t=>t[0]===this.form.against))this.form.against='';if(this.loads&&!this.loads.every(id=>p.components.some(c=>c.id===id)||id.includes('/')))this.loads=null;
  if(this.form.nodeNegative&&!net.some(n=>n[0]===this.form.nodeNegative))this.form.nodeNegative='';
  if(this.form.exclude&&!p.components.some(c=>c.id===this.form.exclude))this.form.exclude='';
  const tone=sources.find(c=>c.id===this.form.source)?.frequency;
  if(tone&&this.form.fundamental===defaults.fundamental)this.form.fundamental=String(tone);
  let body='';
  switch(this.tab){
   case 'ac':body=`${this.selectField('source','Estímulo (1 V de AC, o 1 A)',stimulus)}<div class="analysis-pair">${this.field('start','Desde (Hz)')}${this.field('stop','Hasta (Hz)')}</div>${this.field('points','Puntos')}${this.outputsField()}`;break;
   case 'noise':body=`${this.selectField('source','Referir a la entrada',stimulus)}<div class="analysis-pair">${this.field('start','Desde (Hz)')}${this.field('stop','Hasta (Hz)')}</div>${this.outputsField(false,{voltageOnly:true})}`;break;
   case 'dc':body=`${this.selectField('target','Barrer',targets)}<div class="analysis-pair">${this.field('dcStart','Desde')}${this.field('dcStop','Hasta')}</div><div class="analysis-pair">${this.field('dcPoints','Puntos')}${this.selectField('dcScale','Escala',[['linear','Lineal'],['log','Logarítmica']])}</div>${this.selectField('secondTarget','Segundo barrido (familia)',[['','Ninguno'],...targets],{rerender:true})}${this.form.secondTarget?`<div class="analysis-pair">${this.field('secondStart','Desde')}${this.field('secondStop','Hasta')}</div>${this.field('secondPoints','Curvas')}`:''}${this.outputsField()}`;break;
   case 'parameter':body=`${this.selectField('target','Parámetro',targets)}${this.field('values','Valores','Separados por punto y coma, o por coma y espacio')}${this.subAnalysis()}${this.outputsField()}${this.threadsField()}`;break;
   case 'montecarlo':body=`${this.field('runs','Corridas')}<div class="analysis-triple">${this.field('tolR','R ±%')}${this.field('tolC','C ±%')}${this.field('tolL','L ±%')}</div>${this.selectField('distribution','Distribución',[['gaussian','Gaussiana (3σ = tolerancia)'],['uniform','Uniforme']])}${this.subAnalysis()}${this.outputsField()}${this.threadsField()}`;break;
   case 'sensitivity':body=`${this.selectField('measure','Medir',[['dc','Valor de continua'],['ac','Ganancia a una frecuencia']],{rerender:true})}${this.form.measure==='ac'?`${this.selectField('source','Estímulo',stimulus)}${this.field('frequency','Frecuencia (Hz)')}`:''}${this.outputsField(false)}${this.threadsField()}`;break;
   case 'efficiency':body=`${this.selectField('against','Comparar',[['','Ninguna: un solo punto'],...targets],{rerender:true})}${this.form.against?`<div class="analysis-pair">${this.field('effStart','Desde')}${this.field('effStop','Hasta')}</div>${this.field('effPoints','Puntos')}`:''}${this.field('patience',this.form.against?'Tiempo de cálculo de cada punto (s)':'Tiempo de cálculo (s)','Con más tiempo, un circuito grande se sigue más')}${this.form.against?this.threadsField():''}<p class="analysis-note">El circuito se sigue hasta que cada ciclo es igual al anterior. ${this.loads?`Carga: <span translate="no">${esc(this.loads.map(id=>p.components.find(c=>c.id===id)?.ref).filter(Boolean).join(', ')||'ninguna')}</span>. <button type="button" class="link" data-action="own-load">Elegirla sola</button>`:'La carga se elige sola, y se puede cambiar en la tabla.'}</p>`;break;
   case 'fourier':body=`<div class="analysis-pair">${this.field('fundamental','Fundamental (Hz)')}${this.field('harmonics','Armónicos')}</div>${this.outputsField(false)}`;break;
   case 'thevenin':body=`${this.selectField('nodePositive','Nodo positivo',net)}${this.selectField('nodeNegative','Nodo negativo',[['','Referencia (0 V)'],...net])}${this.selectField('exclude','Retirar carga',[['','Ninguna'],...p.components.filter(c=>!['ground','netlabel','probe','note'].includes(c.type)).map(c=>[c.id,c.ref+' · '+c.name])])}<p class="analysis-note">Con semiconductores, RTH es el valor de pequeña señal en ese punto.</p>`;break;
   default:body='<p class="analysis-note">Capacitores abiertos e inductores en corto.</p>';
  }
  const choices=groups.map(([label,items])=>`<optgroup label="${label}">${items.map(([id,name])=>`<option value="${id}" ${id===this.tab?'selected':''}>${esc(name)}</option>`).join('')}</optgroup>`).join('');
  this.formElement.innerHTML=`<label class="analysis-kind">Análisis<select name="analysisType" aria-label="Tipo de análisis">${choices}</select><small>${esc(hints[this.tab])}</small></label><div class="analysis-fields">${body}</div><div class="analysis-actions"><button type="submit" class="analysis-run">${this.running?'Calculando…':'Calcular'}</button>${this.running?'<button type="button" data-action="cancel">Cancelar</button>':''}<button type="button" data-action="csv" ${this.sheet()?'':'disabled'}>CSV</button><button type="button" data-action="svg" ${this.exportable()?'':'disabled'}>SVG</button></div>`;
 }
 // Start from the two ends of the component the example marks as its load.
 theveninDefaults(p){
  const load=p.components.find(c=>c.ref===p.simulation?.channelA);
  if(!load)return;
  let cp;try{cp=realTopology(p,this.simulation()).cp;}catch{return;}
  if(cp[load.id]?.length!==2)return;
  const options=availableOutputs(p,this.simulation()).filter(o=>o.kind==='node'),find=node=>options.find(o=>o.node===node),a=find(cp[load.id][0]),b=find(cp[load.id][1]);
  if(a)this.form.nodePositive=a.component+'|'+a.terminal;
  if(b)this.form.nodeNegative=b.component+'|'+b.terminal;
  if(a&&(b||cp[load.id][1]<0))this.form.exclude=load.id;
 }
 exportable(){return !!this.result?.panels;}
 sheet(){return this.exportable()||!!this.result?.table;}
 target(value){const [component,property]=String(value).split('|'),t=sweepTargets(this.project()).find(x=>x.component===component&&x.property===property);if(!t)throw Error('Elegí un parámetro.');return t;}
 anchor(value){if(!value)return null;const [component,terminal]=value.split('|');return {component,terminal:Number(terminal)};}
 analysisRequest(){
  const f=this.form,kind=f.subType||'transient';
  if(kind==='ac')return {type:'ac',source:f.source,start:number(f.start,'Desde'),stop:number(f.stop,'Hasta'),points:121};
  if(kind==='dc')return {type:'dc'};
  return {type:'transient',duration:number(f.duration,'Duración'),steps:Math.min(4000,Math.round(number(f.steps,'Muestras')))};
 }
 buildRequest(){
  const f=this.form,simulation=this.simulation();
  switch(this.tab){
   case 'ac':return {type:'ac',source:f.source,start:number(f.start,'Desde'),stop:number(f.stop,'Hasta'),points:Math.round(number(f.points,'Puntos')),outputs:this.outputs(),simulation};
   case 'noise':return {type:'noise',source:f.source,start:number(f.start,'Desde'),stop:number(f.stop,'Hasta'),points:160,output:this.outputs()[0],simulation};
   case 'dc':{const t=this.target(f.target),second=f.secondTarget?this.target(f.secondTarget):null;return {type:'dc',target:t,start:number(f.dcStart,'Desde'),stop:number(f.dcStop,'Hasta'),points:Math.round(number(f.dcPoints,'Puntos')),scale:f.dcScale||'linear',second:second?{...second,start:number(f.secondStart??'','Desde'),stop:number(f.secondStop??'','Hasta'),points:Math.round(number(f.secondPoints||'5','Curvas'))}:null,outputs:this.outputs(),simulation};}
   case 'parameter':{const values=String(f.values).split(/;|,\s+/).map(v=>v.trim()).filter(Boolean).map(v=>number(v,'Valores'));return {type:'parameter',target:this.target(f.target),values,analysis:this.analysisRequest(),outputs:this.outputs(),simulation};}
   case 'montecarlo':return {type:'montecarlo',runs:Math.round(number(f.runs,'Corridas')),tolerances:{resistor:number(f.tolR,'R')/100,capacitor:number(f.tolC,'C')/100,inductor:number(f.tolL,'L')/100},distribution:f.distribution||'gaussian',seed:1+Math.floor(Math.random()*1e6),analysis:this.analysisRequest(),outputs:this.outputs(),simulation};
   case 'sensitivity':return {type:'sensitivity',output:this.outputs()[0],measure:f.measure||'dc',frequency:number(f.frequency,'Frecuencia'),source:f.source,simulation};
   case 'efficiency':{const patience=number(f.patience,'Tiempo de cálculo'),more={patience,...(this.loads?{loads:this.loads}:{})};if(!(patience>=1&&patience<=3600))throw Error('Tiempo de cálculo: usá entre 1 y 3600 segundos.');if(!f.against)return {type:'efficiency',simulation,...more};const from=number(f.effStart,'Desde'),to=number(f.effStop,'Hasta'),count=Math.round(number(f.effPoints,'Puntos'));if(!(count>=2&&count<=40))throw Error('Puntos: usá entre 2 y 40.');if(from===to)throw Error('Desde y Hasta tienen que ser distintos.');const apart=from>0&&to>0&&Math.max(from,to)/Math.min(from,to)>=20;return {type:'efficiency',target:this.target(f.against),values:Array.from({length:count},(_,k)=>Number((apart?from*(to/from)**(k/(count-1)):from+(to-from)*k/(count-1)).toPrecision(6))),simulation,...more};}
   case 'fourier':return {type:'fourier',output:this.outputs()[0],fundamental:number(f.fundamental,'Fundamental'),harmonics:Math.max(2,Math.min(30,Math.round(number(f.harmonics,'Armónicos')))),simulation};
   case 'thevenin':return {type:'thevenin',positive:this.anchor(f.nodePositive),negative:this.anchor(f.nodeNegative),exclude:f.exclude||null,simulation};
   default:return {type:'op',simulation};
  }
 }
 run(){
  let request;
  try{request=this.buildRequest();}catch(error){this.cancel();this.result=null;this.renderForm();this.showError(error.message);return;}
  this.start(request).catch(()=>{});
 }
 /** Calculates what an assistant asks for and leaves it on the tab, with the form saying what was asked. */
 compute(request){this.adopt(request);return this.start(request);}
 start(request){
  this.cancel();const own=this.current=Symbol(),estimate=new ProgressEstimate();
  this.running=true;this.result=null;this.renderForm();this.renderBusy();
  return this.pool.run(this.project(),request,{onProgress:state=>{if(this.current!==own)return;if(state.time!==undefined){this.renderReached(state.time);return;}estimate.add(state.done/state.count,performance.now());this.renderProgress(state,estimate.remaining());}}).then(result=>{
   if(this.current===own){this.finish();this.result=result;this.renderForm();this.renderResult();}return result;
  },error=>{
   // Whoever cut it already left the tab as it has to be.
   if(this.current===own){this.finish();this.showError(error.message);if(error.components?.length)this.focusComponents(error.components);}throw error;
  });
 }
 adopt(r){
  const f=this.form,p=this.project(),text=v=>String(v),put=(name,value)=>{if(value!==undefined&&value!==null)f[name]=text(value);},target=t=>t&&t.component+'|'+t.property,all=availableOutputs(p,this.simulation()),key=o=>[o.kind,o.component,o.terminal??''].join('|');
  this.tab=r.type;this.result=null;put('source',r.source);put('target',target(r.target));put('runs',r.runs);put('fundamental',r.fundamental);put('harmonics',r.harmonics);put('frequency',r.frequency);put('measure',r.measure);
  if(r.type==='dc'){put('dcStart',r.start);put('dcStop',r.stop);put('dcPoints',r.points);put('dcScale',r.scale);f.secondTarget=target(r.second)||'';put('secondStart',r.second?.start);put('secondStop',r.second?.stop);put('secondPoints',r.second?.points);}else{put('start',r.start);put('stop',r.stop);put('points',r.points);}
  if(r.type==='montecarlo'){const {tolerances:t={resistor:.05,capacitor:.1,inductor:.1}}=r,share=v=>String(Number((100*(v>0?v:0)).toPrecision(6)));Object.assign(f,{tolR:share(t.resistor),tolC:share(t.capacitor),tolL:share(t.inductor),distribution:r.distribution==='uniform'?'uniform':'gaussian'});}
  if(r.type==='efficiency'){put('patience',r.patience??15);f.against=target(r.target)||'';this.loads=r.loads||null;if(r.values){put('effStart',Math.min(...r.values));put('effStop',Math.max(...r.values));put('effPoints',r.values.length);}return;}
  if(r.values)f.values=r.values.join('; ');if(r.analysis){f.subType=r.analysis.type;put('duration',r.analysis.duration);put('steps',r.analysis.steps);put('start',r.analysis.start);put('stop',r.analysis.stop);}
  const same=o=>o&&all.find(q=>q.kind===o.kind&&(o.kind==='node'?q.node===o.node:q.component===o.component));if(r.type==='thevenin'){const a=same(r.positive),b=same(r.negative);if(a)f.nodePositive=a.component+'|'+a.terminal;f.nodeNegative=b?b.component+'|'+b.terminal:'';f.exclude=r.exclude||'';}
  const chosen=(r.outputs||[]).map(same).filter(Boolean);if(chosen.length)this.selected=chosen.map(key);
 }
 finish(){this.running=false;this.current=null;this.renderForm();}
 cancel(){if(!this.running)return;this.finish();this.pool.cancel();this.renderIdle();}
 parts(){const q=s=>this.element.querySelector(s);return {empty:q('.analysis-empty'),plot:q('.analysis-plot'),html:q('.analysis-html'),metrics:q('.analysis-metrics'),warnings:q('.analysis-warnings')};}
 show(which){const parts=this.parts();for(const [name,el]of Object.entries(parts))el.hidden=!which.includes(name);return parts;}
 renderIdle(){const {empty}=this.show(['empty']);empty.innerHTML=`<p>${esc(hints[this.tab])}</p><span>Configurá el análisis y presioná Calcular.</span>`;}
 renderBusy(){const {empty}=this.show(['empty']);empty.innerHTML='<p>Calculando…</p><span>Podés seguir editando mientras tanto.</span>';}
 /** How far a single long calculation is. */
 renderReached(time){const text=this.parts().empty.querySelector('span');if(text)text.textContent=`Van ${format(time,'s')} del circuito. Podés seguir editando mientras tanto.`;}
 renderProgress({done,count,threads},left){
  const text=this.parts().empty.querySelector('span');if(text)text.innerHTML=`<progress max="${count}" value="${done}" aria-label="Avance"></progress>${esc([`${done} de ${count}`,threads>1?`${threads} núcleos`:'',remainingText(left)].filter(Boolean).join(' · '))}`;
 }
 showError(message){const {empty}=this.show(['empty']);empty.innerHTML=`<p class="analysis-error">No se pudo calcular</p><span>${esc(message)}</span>`;}
 table({head,rows}){return `<table class="analysis-grid"><thead><tr>${head.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;}
 renderResult(){
  const r=this.result,warnings=r.warnings||[];
  if(r.type==='op')return this.renderOperatingPoint(r,warnings);
  if(r.type==='thevenin')return this.renderThevenin(r,warnings);
  if(r.type==='efficiency'&&r.parts)return this.renderEfficiency(r,warnings);
  const list=[...(r.panels?['plot']:[]),...(r.table?['html']:[]),...(r.metrics?.length?['metrics']:[]),...(warnings.length?['warnings']:[])],parts=this.show(list);
  if(r.panels)this.plot.setData(r);
  if(r.table)parts.html.innerHTML=this.table(r.table);
  parts.html.classList.toggle('analysis-side',!!r.panels&&!!r.table);
  parts.metrics.innerHTML=(r.metrics||[]).map(m=>`<div><span>${esc(m.label)}</span><b>${esc(m.value)}</b></div>`).join('');
  parts.warnings.innerHTML=warnings.slice(0,4).map(w=>`<p>${esc(w)}</p>`).join('');
 }
 /** What a part is for in the balance: the load, or one that only gets hot. */
 toggleLoad(id){const r=this.result;if(!r?.parts)return;this.loads=r.loads.includes(id)?r.loads.filter(o=>o!==id):[...r.loads,id];this.result=withLoads(r,this.loads);this.renderForm();this.renderResult();}
 renderEfficiency(r,warnings){
  const parts=this.show(['html','metrics',...(warnings.length?['warnings']:[])]),rows=rowsOf(r),most=Math.max(...rows.filter(q=>q.role==='loss').map(q=>q.share),1e-12),power=v=>v===undefined?'':esc(format(v,'W'));parts.html.classList.remove('analysis-side');
  parts.html.innerHTML=`<table class="analysis-grid efficiency"><thead><tr><th>Componente</th><th>Papel</th><th>Potencia</th><th>De la entrada</th><th class="bar">Pérdidas</th><th>Conduciendo</th><th>Al conmutar</th></tr></thead><tbody>${rows.map(q=>`<tr class="${q.role}"><td title="${esc(q.name||'')}" translate="no">${esc(q.ref)}</td><td>${q.role==='source'?ROLES.source:`<button type="button" class="link" data-role="${esc(q.id)}" title="${q.role==='load'?'Contarla como pérdida':'Contarla como carga'}">${ROLES[q.role]}</button>`}</td><td>${power(Math.abs(q.power))}</td><td>${esc(percent(q.share))}</td><td class="bar">${q.role==='loss'?`<i style="width:${Math.max(1,Math.round(100*q.share/most))}%"></i>`:''}</td><td>${power(q.conduction)}</td><td>${power(q.switching)}</td></tr>`).join('')}</tbody></table>`;
  parts.metrics.innerHTML=r.metrics.map(m=>`<div><span>${esc(m.label)}</span><b>${esc(m.value)}</b></div>`).join('');
  parts.warnings.innerHTML=warnings.slice(0,4).map(w=>`<p>${esc(w)}</p>`).join('');
 }
 renderOperatingPoint(r,warnings){
  const parts=this.show(['html',...(warnings.length?['warnings']:[])]);
  parts.html.classList.remove('analysis-side');
  parts.html.innerHTML=`<div class="analysis-tables"><table><caption>Redes</caption><thead><tr><th>Red</th><th>Tensión</th></tr></thead><tbody>${r.nets.map(n=>`<tr><td>${esc(n.label)}</td><td>${esc(format(n.voltage,'V'))}</td></tr>`).join('')}</tbody></table><table><caption>Componentes</caption><thead><tr><th>Ref.</th><th>Tensión</th><th>Corriente</th><th>Potencia</th></tr></thead><tbody>${r.components.map(c=>`<tr><td title="${esc(c.name)}">${esc(c.ref)}</td><td>${esc(format(c.voltage,'V'))}</td><td>${esc(format(c.current,'A'))}</td><td>${esc(format(c.power,'W'))}</td></tr>`).join('')}</tbody></table></div>`;
  parts.warnings.innerHTML=warnings.slice(0,4).map(w=>`<p>${esc(w)}</p>`).join('');
 }
 renderThevenin(r,warnings){
  const parts=this.show(['html',...(warnings.length?['warnings']:[])]),open=Math.abs(r.resistance)>=1e11;
  parts.html.classList.remove('analysis-side');
  parts.html.innerHTML=`<div class="analysis-cards"><div><span>Tensión de Thévenin</span><b>${esc(format(r.voltage,'V'))}</b></div><div><span>Resistencia de Thévenin</span><b>${open?'∞ (circuito abierto)':esc(format(r.resistance,'Ω'))}</b></div><div><span>Corriente de Norton</span><b>${open?'0 A':esc(format(r.norton,'A'))}</b></div><div><span>Potencia máxima transferible</span><b>${open?'0 W':esc(format(r.maximumPower,'W'))}</b><small>Con carga igual a RTH</small></div></div>`;
  parts.warnings.innerHTML=warnings.slice(0,4).map(w=>`<p>${esc(w)}</p>`).join('');
 }
 exportCSV(){
  const r=this.result;if(r?.panels)return this.download(resultCSV(r),'analisis.csv','text/csv');if(!r?.table)return;const cell=v=>'"'+String(v).replaceAll('"','""')+'"';
  // The powers go as plain numbers, for a spreadsheet to work with them.
  const rows=r.type==='efficiency'?[['Componente','Papel','Potencia (W)','De la entrada (%)','Conduciendo (W)','Al conmutar (W)'],...rowsOf(r).map(q=>[q.ref,ROLES[q.role],Math.abs(q.power),100*q.share,q.conduction??'',q.switching??''])]:[r.table.head,...r.table.rows];this.download(rows.map(row=>row.map(cell).join(',')).join('\n'),r.type==='efficiency'?'eficiencia.csv':'analisis.csv','text/csv');
 }
 exportSVG(){if(this.result?.panels)this.download(this.plot.exportSVG(),'analisis.svg','image/svg+xml');}
}
