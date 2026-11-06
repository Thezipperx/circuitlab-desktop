// Floating analysis window: AC, DC sweep, parametric, Monte Carlo, Thévenin and
// operating point. Work runs in its own worker, so the editor never blocks and a
// long Monte Carlo can be cancelled.
import {Plot,resultCSV} from './plot.mjs';
import {availableOutputs,stimulusSources,sweepTargets} from './analysis.mjs';
import {topology} from './engine.mjs';
import {format,parseValue} from './catalog.mjs';

const tabs=[
 ['ac','Respuesta en frecuencia','Bode de magnitud y fase alrededor del punto de operación.'],
 ['dc','Barrido DC','Curva de transferencia o familia de curvas.'],
 ['parameter','Paramétrico','Compará varios valores de un componente.'],
 ['montecarlo','Monte Carlo','Efecto de las tolerancias sobre la respuesta.'],
 ['thevenin','Thévenin','Equivalente visto entre dos nodos.'],
 ['op','Punto de operación','Tensiones y corrientes en reposo.'],
];
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=(text,label)=>{try{return parseValue(text);}catch{throw Error(label+': valor inválido.');}};
const defaults={start:'10',stop:'1M',points:'200',dcStart:'0',dcStop:'10',dcPoints:'101',values:'1k, 2,2k, 4,7k, 10k',duration:'5m',steps:'400',runs:'50',tolR:'5',tolC:'10',tolL:'10'};

export class AnalysisPanel{
 constructor({host,project,simulation,notify,download,focusComponents,onOpenChange=()=>{}}){
  Object.assign(this,{host,project,simulation,notify,download,focusComponents,onOpenChange});
  this.tab='ac';this.form={...defaults};this.selected=null;this.result=null;this.running=false;this.worker=null;this.request=0;
  this.element=document.createElement('section');
  this.element.className='analysis-window';this.element.hidden=true;this.element.setAttribute('aria-label','Análisis');
  this.element.innerHTML=`<header class="analysis-head"><strong>Análisis</strong><span class="analysis-sub"></span><div><button type="button" data-win="max" aria-label="Maximizar análisis" title="Maximizar"><svg viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="10" rx="1"/></svg></button><button type="button" data-win="close" aria-label="Cerrar análisis" title="Cerrar"><svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div></header><nav class="analysis-tabs" role="tablist"></nav><div class="analysis-body"><form class="analysis-form" novalidate></form><div class="analysis-result"><div class="analysis-empty"></div><div class="analysis-plot" hidden></div><div class="analysis-html" hidden></div><div class="analysis-metrics" hidden></div><div class="analysis-warnings" hidden></div></div></div>`;
  host.append(this.element);
  this.formElement=this.element.querySelector('form');
  this.plot=new Plot(this.element.querySelector('.analysis-plot'));
  this.bind();this.renderTabs();
 }
 bind(){
  const el=this.element;
  el.querySelector('.analysis-tabs').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b)this.select(b.dataset.tab);});
  el.querySelector('[data-win=close]').onclick=()=>this.close();
  el.querySelector('[data-win=max]').onclick=()=>{el.classList.toggle('maximized');this.plot.draw();};
  this.formElement.addEventListener('submit',e=>{e.preventDefault();this.run();});
  this.formElement.addEventListener('input',e=>{if(e.target.name)this.form[e.target.name]=e.target.type==='checkbox'?e.target.checked:e.target.value;});
  this.formElement.addEventListener('change',e=>{if(e.target.dataset.rerender!==undefined){this.form[e.target.name]=e.target.value;this.renderForm();}if(e.target.dataset.output!==undefined)this.storeOutputs();});
  this.formElement.addEventListener('click',e=>{const a=e.target.closest('[data-action]');if(!a)return;if(a.dataset.action==='csv')this.exportCSV();if(a.dataset.action==='svg')this.exportSVG();if(a.dataset.action==='cancel')this.cancel();});
  const head=el.querySelector('.analysis-head');let drag=null;
  head.addEventListener('pointerdown',e=>{if(e.target.closest('button')||el.classList.contains('maximized'))return;const r=el.getBoundingClientRect(),b=this.host.getBoundingClientRect();drag={x:e.clientX,y:e.clientY,left:r.left-b.left,top:r.top-b.top};head.setPointerCapture(e.pointerId);});
  head.addEventListener('pointermove',e=>{if(!drag)return;const b=this.host.getBoundingClientRect(),r=el.getBoundingClientRect();el.style.left=Math.max(0,Math.min(b.width-r.width,drag.left+e.clientX-drag.x))+'px';el.style.top=Math.max(0,Math.min(b.height-48,drag.top+e.clientY-drag.y))+'px';el.style.right='auto';});
  head.addEventListener('pointerup',()=>{drag=null;});
 }
 get isOpen(){return !this.element.hidden;}
 open(tab){
  this.element.hidden=false;this.onOpenChange(true);
  if(tab)this.tab=tab;
  this.selected=null;this.renderTabs();this.renderForm();this.renderIdle();
 }
 close(){this.element.hidden=true;this.cancel();this.onOpenChange(false);}
 toggle(){if(this.isOpen)this.close();else this.open();}
 select(tab){this.tab=tab;this.result=null;this.renderTabs();this.renderForm();this.renderIdle();}
 // Component-driven entry points used by the schematic context menu.
 sweep(component,property='value'){this.open('parameter');const key=component+'|'+property,select=this.formElement.querySelector('[name=target]');if(select&&[...select.options].some(o=>o.value===key)){select.value=key;this.form.target=key;}}
 renderTabs(){
  this.element.querySelector('.analysis-tabs').innerHTML=tabs.map(([id,name,hint])=>`<button type="button" role="tab" data-tab="${id}" aria-selected="${id===this.tab}" title="${esc(hint)}">${esc(name)}</button>`).join('');
  this.element.querySelector('.analysis-sub').textContent=tabs.find(t=>t[0]===this.tab)[2];
 }
 field(name,label,hint=''){return `<label>${esc(label)}<input name="${name}" value="${esc(this.form[name]??'')}" autocomplete="off" spellcheck="false">${hint?`<small>${esc(hint)}</small>`:''}</label>`;}
 selectField(name,label,options,{rerender=false}={}){
  const current=this.form[name];
  return `<label>${esc(label)}<select name="${name}" ${rerender?'data-rerender':''}>${options.map(([value,text])=>`<option value="${esc(value)}" ${value===current?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
 }
 outputsField(multiple=true){
  const p=this.project(),all=availableOutputs(p,this.simulation()),key=o=>[o.kind,o.component,o.terminal??''].join('|');
  if(!all.length)return '<p class="analysis-note">Agregá componentes al circuito para elegir señales.</p>';
  if(!this.selected||!this.selected.some(k=>all.some(o=>key(o)===k)))this.selected=this.defaultOutputs(all).map(key);
  return `<fieldset class="analysis-outputs"><legend>${multiple?'Señales':'Señal'}</legend><div>${all.map(o=>`<label><input type="${multiple?'checkbox':'radio'}" name="output" data-output value="${esc(key(o))}" ${this.selected.includes(key(o))?'checked':''}>${esc(o.label)}</label>`).join('')}</div></fieldset>`;
 }
 // Prefer the component the example or user marked as the scope's channel B.
 defaultOutputs(all){
  const p=this.project(),ref=p.simulation?.channelB,c=p.components.find(item=>item.ref===ref),preferred=c&&(all.find(o=>o.kind==='drop'&&o.component===c.id)||this.outputOf(all,c));
  return [preferred||all.find(o=>o.kind==='node')||all[0]];
 }
 // The output terminal of an amplifier may be listed under another component of that net.
 outputOf(all,c){let cp;try{cp=topology(this.project(),this.simulation()).cp[c.id];}catch{return null;}const node=cp?.[c.type==='opamp'?2:0];return all.find(o=>o.kind==='node'&&o.node===node)||null;}
 storeOutputs(){this.selected=[...this.formElement.querySelectorAll('[data-output]:checked')].map(i=>i.value);}
 outputs(){
  const all=availableOutputs(this.project(),this.simulation()),key=o=>[o.kind,o.component,o.terminal??''].join('|');
  this.storeOutputs();
  return all.filter(o=>this.selected.includes(key(o)));
 }
 subAnalysis(){
  const kind=this.form.subType||'transient',sources=stimulusSources(this.project()).filter(c=>c.type!=='current');
  return `${this.selectField('subType','Analizar con',[['transient','Transitorio'],['ac','Respuesta en frecuencia'],['dc','Punto de operación']],{rerender:true})}${kind==='transient'?`<div class="analysis-pair">${this.field('duration','Duración')}${this.field('steps','Muestras')}</div>`:kind==='ac'?`${this.selectField('source','Estímulo',sources.map(c=>[c.id,c.ref+' · '+c.name]))}<div class="analysis-pair">${this.field('start','Desde (Hz)')}${this.field('stop','Hasta (Hz)')}</div>`:''}`;
 }
 renderForm(){
  const p=this.project(),targets=sweepTargets(p).map(t=>[t.component+'|'+t.property,t.label]),sources=stimulusSources(p).filter(c=>['ac','funcgen','dc','battery','current'].includes(c.type)),net=availableOutputs(p,this.simulation()).filter(o=>o.kind==='node').map(o=>[o.component+'|'+o.terminal,o.label]);
  if(!this.form.source||!sources.some(c=>c.id===this.form.source))this.form.source=(sources.find(c=>['ac','funcgen'].includes(c.type))||sources[0])?.id||'';
  if(!this.form.target||!targets.some(t=>t[0]===this.form.target))this.form.target=targets[0]?.[0]||'';
  if(!this.form.nodePositive||!net.some(n=>n[0]===this.form.nodePositive)){this.form.nodePositive=net[0]?.[0]||'';this.form.nodeNegative='';this.form.exclude='';this.theveninDefaults(p,net);}
  let body='';
  switch(this.tab){
   case 'ac':body=`${this.selectField('source','Estímulo (1 V de AC)',sources.map(c=>[c.id,c.ref+' · '+c.name]))}<div class="analysis-pair">${this.field('start','Desde (Hz)')}${this.field('stop','Hasta (Hz)')}</div>${this.field('points','Puntos')}${this.outputsField()}`;break;
   case 'dc':body=`${this.selectField('target','Barrer',targets)}<div class="analysis-pair">${this.field('dcStart','Desde')}${this.field('dcStop','Hasta')}</div><div class="analysis-pair">${this.field('dcPoints','Puntos')}${this.selectField('dcScale','Escala',[['linear','Lineal'],['log','Logarítmica']])}</div>${this.selectField('secondTarget','Segundo barrido (familia)',[['','Ninguno'],...targets],{rerender:true})}${this.form.secondTarget?`<div class="analysis-pair">${this.field('secondStart','Desde')}${this.field('secondStop','Hasta')}</div>${this.field('secondPoints','Curvas')}`:''}${this.outputsField()}`;break;
   case 'parameter':body=`${this.selectField('target','Parámetro',targets)}${this.field('values','Valores','Separados por punto y coma o coma con espacio: 1k, 2,2k')}${this.subAnalysis()}${this.outputsField(false)}`;break;
   case 'montecarlo':body=`${this.field('runs','Corridas')}<div class="analysis-triple">${this.field('tolR','R ±%')}${this.field('tolC','C ±%')}${this.field('tolL','L ±%')}</div>${this.selectField('distribution','Distribución',[['gaussian','Gaussiana (3σ = tolerancia)'],['uniform','Uniforme']])}${this.subAnalysis()}${this.outputsField(false)}`;break;
   case 'thevenin':body=`${this.selectField('nodePositive','Nodo positivo',net)}${this.selectField('nodeNegative','Nodo negativo',[['','Referencia (0 V)'],...net])}${this.selectField('exclude','Retirar carga',[['','Ninguna'],...p.components.filter(c=>!['ground','netlabel','probe'].includes(c.type)).map(c=>[c.id,c.ref+' · '+c.name])])}<p class="analysis-note">La resistencia sale del mismo jacobiano que resuelve el circuito. Con semiconductores es el valor de pequeña señal en ese punto.</p>`;break;
   default:body='<p class="analysis-note">Calcula todas las redes con capacitores abiertos e inductores en corto.</p>';
  }
  this.formElement.innerHTML=`<div class="analysis-fields">${body}</div><div class="analysis-actions"><button type="submit" class="analysis-run">${this.running?'Calculando…':'Calcular'}</button>${this.running?'<button type="button" data-action="cancel">Cancelar</button>':''}<button type="button" data-action="csv" ${this.exportable()?'':'disabled'}>CSV</button><button type="button" data-action="svg" ${this.exportable()?'':'disabled'}>SVG</button></div>`;
 }
 // Start from the two ends of the component the example marks as its load.
 theveninDefaults(p,net){
  const load=p.components.find(c=>c.ref===p.simulation?.channelA);
  if(!load)return;
  let cp;try{cp=topology(p,this.simulation()).cp;}catch{return;}
  if(cp[load.id]?.length!==2)return;
  const options=availableOutputs(p,this.simulation()).filter(o=>o.kind==='node'&&o.component!==load.id),find=node=>options.find(o=>o.node===node),a=find(cp[load.id][0]),b=find(cp[load.id][1]);
  if(a)this.form.nodePositive=a.component+'|'+a.terminal;
  if(b)this.form.nodeNegative=b.component+'|'+b.terminal;
  if(a&&(b||cp[load.id][1]<0))this.form.exclude=load.id;
 }
 exportable(){return !!this.result?.panels;}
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
   case 'dc':{const t=this.target(f.target),second=f.secondTarget?this.target(f.secondTarget):null;return {type:'dc',target:t,start:number(f.dcStart,'Desde'),stop:number(f.dcStop,'Hasta'),points:Math.round(number(f.dcPoints,'Puntos')),scale:f.dcScale||'linear',second:second?{...second,start:number(f.secondStart??'','Desde'),stop:number(f.secondStop??'','Hasta'),points:Math.round(number(f.secondPoints||'5','Curvas'))}:null,outputs:this.outputs(),simulation};}
   case 'parameter':{const values=String(f.values).split(/;|,\s+/).map(v=>v.trim()).filter(Boolean).map(v=>number(v,'Valores'));return {type:'parameter',target:this.target(f.target),values,analysis:this.analysisRequest(),outputs:this.outputs(),simulation};}
   case 'montecarlo':return {type:'montecarlo',runs:Math.round(number(f.runs,'Corridas')),tolerances:{resistor:number(f.tolR,'R')/100,capacitor:number(f.tolC,'C')/100,inductor:number(f.tolL,'L')/100},distribution:f.distribution||'gaussian',seed:1+Math.floor(Math.random()*1e6),analysis:this.analysisRequest(),outputs:this.outputs(),simulation};
   case 'thevenin':return {type:'thevenin',positive:this.anchor(f.nodePositive),negative:this.anchor(f.nodeNegative),exclude:f.exclude||null,simulation};
   default:return {type:'op',simulation};
  }
 }
 run(){
  let request;
  try{request=this.buildRequest();}catch(error){this.showError(error.message);return;}
  this.cancel();
  this.worker=new Worker('./simulation-worker.mjs',{type:'module'});
  const id=++this.request,project=this.project();
  this.running=true;this.renderForm();this.renderBusy();
  this.worker.onmessage=({data})=>{
   if(data.id!==id)return;
   this.finish();
   if(data.error){this.showError(data.error);if(data.components?.length)this.focusComponents(data.components);return;}
   this.result=data.result;this.renderResult();
  };
  this.worker.onerror=()=>{this.finish();this.showError('No se pudo ejecutar el análisis.');};
  this.worker.postMessage({id,kind:'analysis',project,request});
 }
 finish(){this.running=false;this.worker?.terminate();this.worker=null;this.renderForm();}
 cancel(){if(this.worker){this.worker.terminate();this.worker=null;this.running=false;if(this.isOpen){this.renderForm();this.renderIdle();}}}
 parts(){const q=s=>this.element.querySelector(s);return {empty:q('.analysis-empty'),plot:q('.analysis-plot'),html:q('.analysis-html'),metrics:q('.analysis-metrics'),warnings:q('.analysis-warnings')};}
 show(which){const parts=this.parts();for(const [name,el]of Object.entries(parts))el.hidden=!which.includes(name);return parts;}
 renderIdle(){const {empty}=this.show(['empty']);empty.innerHTML=`<p>${esc(tabs.find(t=>t[0]===this.tab)[2])}</p><span>Configurá el análisis y presioná Calcular.</span>`;}
 renderBusy(){const {empty}=this.show(['empty']);empty.innerHTML='<p>Calculando…</p><span>Podés seguir editando mientras tanto.</span>';}
 showError(message){const {empty}=this.show(['empty']);empty.innerHTML=`<p class="analysis-error">No se pudo calcular</p><span>${esc(message)}</span>`;}
 renderResult(){
  const r=this.result,warnings=r.warnings||[];
  if(r.type==='op')return this.renderOperatingPoint(r,warnings);
  if(r.type==='thevenin')return this.renderThevenin(r,warnings);
  const parts=this.show(['plot',...(r.metrics?.length?['metrics']:[]),...(warnings.length?['warnings']:[])]);
  this.plot.setData(r);
  parts.metrics.innerHTML=(r.metrics||[]).map(m=>`<div><span>${esc(m.label)}</span><b>${esc(m.value)}</b></div>`).join('');
  parts.warnings.innerHTML=warnings.slice(0,4).map(w=>`<p>${esc(w)}</p>`).join('');
 }
 renderOperatingPoint(r,warnings){
  const parts=this.show(['html',...(warnings.length?['warnings']:[])]);
  parts.html.innerHTML=`<div class="analysis-tables"><table><caption>Redes</caption><thead><tr><th>Red</th><th>Tensión</th></tr></thead><tbody>${r.nets.map(n=>`<tr><td>${esc(n.label)}</td><td>${esc(format(n.voltage,'V'))}</td></tr>`).join('')}</tbody></table><table><caption>Componentes</caption><thead><tr><th>Ref.</th><th>Tensión</th><th>Corriente</th><th>Potencia</th></tr></thead><tbody>${r.components.map(c=>`<tr><td title="${esc(c.name)}">${esc(c.ref)}</td><td>${esc(format(c.voltage,'V'))}</td><td>${esc(format(c.current,'A'))}</td><td>${esc(format(c.power,'W'))}</td></tr>`).join('')}</tbody></table></div>`;
  parts.warnings.innerHTML=warnings.slice(0,4).map(w=>`<p>${esc(w)}</p>`).join('');
 }
 renderThevenin(r,warnings){
  const parts=this.show(['html',...(warnings.length?['warnings']:[])]),open=Math.abs(r.resistance)>=1e11;
  parts.html.innerHTML=`<div class="analysis-cards"><div><span>Tensión de Thévenin</span><b>${esc(format(r.voltage,'V'))}</b></div><div><span>Resistencia de Thévenin</span><b>${open?'∞ (circuito abierto)':esc(format(r.resistance,'Ω'))}</b></div><div><span>Corriente de Norton</span><b>${open?'0 A':esc(format(r.norton,'A'))}</b></div><div><span>Potencia máxima transferible</span><b>${open?'0 W':esc(format(r.maximumPower,'W'))}</b><small>Con carga igual a RTH</small></div></div>`;
  parts.warnings.innerHTML=warnings.slice(0,4).map(w=>`<p>${esc(w)}</p>`).join('');
 }
 exportCSV(){if(this.result?.panels)this.download(resultCSV(this.result),'analisis.csv','text/csv');}
 exportSVG(){if(this.result?.panels)this.download(this.plot.exportSVG(),'analisis.svg','image/svg+xml');}
}
