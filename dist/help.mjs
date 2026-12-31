// The help: a list of topics on the left, the chosen one on the right, and a search over all of them.
import {catalog} from './catalog.mjs';
import {modelStatus,modelSummary,searchable} from './library-ui.mjs';
import {icon} from './icons.mjs';
import {thumbnail} from './thumbnail.mjs';
import {groups,topics} from './help-topics.mjs';
import {guides,ledCircuit} from './guides.mjs';
import {rich,plain,esc} from './rich-text.mjs';

export const topicList=groups.flatMap(([,ids])=>ids);
/** The topic that explains each tab of the bottom panel. */
export const topicOf={scope:'scope',readings:'scope',timed:'timed',analysis:'analysis',advice:'parts',board:'kicad',protocol:'protocol',problems:'trouble',log:'trouble'};

// ---- a topic, drawn ----
const flow=['Poné las piezas','Unilas con cables','Simulá','Medí y cambiá'];
const button=([label,kind,value])=>`<button type="button" class="dialog-action" data-help-do="${kind}" data-value="${esc(value)}">${kind==='guide'?icon('play'):''}<span>${esc(label)}</span></button>`;
function home(done){
 const led=ledCircuit(),loose={...led,wires:[]};
 const wave='<svg class="thumbnail" viewBox="0 0 120 70" aria-hidden="true"><path class="help-axis" d="M8 35H112M8 8V62"/><path class="help-wave" d="M8 35C16 5 26 5 34 35S52 65 60 35 78 5 86 35 104 65 112 35"/></svg>',play=`<span class="help-play">${icon('play')}</span>`,pictures=[thumbnail(loose),thumbnail(led),play,wave];
 return `<ol class="help-flow">${flow.map((name,i)=>`<li><span>${pictures[i]}</span><b>${i+1}. ${name}</b></li>`).join('')}</ol><h3>Guías paso a paso</h3><div class="help-guides">${guides.map(g=>`<button type="button" data-help-do="guide" data-value="${g.id}"><span class="help-guide-icon">${icon(g.icon)}</span><span><b>${esc(g.title)}</b><small>${esc(g.about)}</small></span><span class="help-guide-time">${done.has(g.id)?icon('check')+'Hecha':`${g.minutes} min`}</span></button>`).join('')}</div><h3>¿Qué querés hacer?</h3><div class="help-jumps">${[['build','Armar circuitos'],['scope','Medir señales'],['analysis','Analizar filtros y fuentes'],['firmware','Programar Arduino, ESP32 o Pico'],['kicad','Abrir proyectos de KiCad'],['trouble','Resolver problemas']].map(([id,name])=>`<button type="button" data-help-page="${id}"><span>${name}</span>${icon('next')}</button>`).join('')}</div>`;
}
/** The whole library, by category. */
const library=()=>[...new Set(catalog.map(c=>c.category))].map(name=>`<h3>${esc(name)}</h3><table class="help-table"><tbody>${catalog.filter(c=>c.category===name).map(c=>`<tr data-section="${esc(c.type)}"><th scope="row">${esc(c.name)}</th><td>${c.model==='symbol'?'Solo esquema':modelStatus(c)}</td><td>${esc(modelSummary(c))}</td></tr>`).join('')}</tbody></table>`).join('');
const draw={
 h:(t,i)=>`<h3 data-section="${i}">${esc(t)}</h3>`,p:t=>`<p>${rich(t)}</p>`,steps:list=>`<ol class="help-steps">${list.map(t=>`<li><span>${rich(t)}</span></li>`).join('')}</ol>`,
 list:rows=>`<dl class="help-list">${rows.map(([name,t])=>`<div><dt>${esc(name)}</dt><dd>${rich(t)}</dd></div>`).join('')}</dl>`,
 tip:t=>`<p class="help-note">${icon('info')}<span>${rich(t)}</span></p>`,warn:t=>`<p class="help-note warning">${icon('warning')}<span>${rich(t)}</span></p>`,
 faq:(rows,i)=>`<div class="help-faq">${rows.map(([q,a],k)=>`<details data-section="${i}-${k}"><summary><span>${esc(q)}</span>${icon('next')}</summary><p>${rich(a)}</p></details>`).join('')}</div>`,
 keys:rows=>`<table class="help-keys"><tbody>${rows.map(([key,t])=>`<tr><th scope="row">${key.split(' · ').map(k=>`<kbd>${esc(k)}</kbd>`).join(' ')}</th><td>${rich(t)}</td></tr>`).join('')}</tbody></table>`,
 map:rows=>`<figure class="help-map"><div><img src="./help/editor.png" alt="Ventana de CircuitLab Studio con cada zona numerada">${rows.map(([x,y],i)=>`<span style="left:${x}%;top:${y}%">${i+1}</span>`).join('')}</div><ol>${rows.map(([,,name,t])=>`<li><b>${esc(name)}</b><span>${rich(t)}</span></li>`).join('')}</ol></figure>`,
 img:(file,i,alt)=>`<figure><img src="${file}" alt="${esc(alt)}"><figcaption>${esc(alt)}</figcaption></figure>`,do:rows=>`<div class="help-actions">${rows.map(button).join('')}</div>`,models:library,
};
export function topicHtml(id,done=new Set()){
 const topic=topics[id]||topics.start,at=topicList.indexOf(topics[id]?id:'start'),next=topicList[at+1];
 return `<h2>${esc(topic.title)}</h2><p class="help-lead">${rich(topic.lead)}</p>${topic.body.map(([kind,value,more],i)=>kind==='home'?home(done):draw[kind](value,i,more)).join('')}${next&&id!=='start'?`<footer class="help-next"><button type="button" data-help-page="${next}"><small>Sigue</small><span>${esc(topics[next].title)}</span>${icon('next')}</button></footer>`:''}`;
}
const navHtml=page=>groups.map(([name,ids])=>`<div><h3>${esc(name)}</h3>${ids.map(id=>`<button type="button" data-help-page="${id}" ${id===page?'aria-current="page"':''}>${esc(topics[id].title)}</button>`).join('')}</div>`).join('');
/** The markup of the window with a topic open. */
export const helpContent=(page='start',done)=>`<div class="help"><aside><label class="help-search">${icon('search')}<input type="search" placeholder="Buscar en la ayuda…" aria-label="Buscar en la ayuda" autocomplete="off" spellcheck="false"></label><nav aria-label="Temas de la ayuda">${navHtml(topics[page]?page:'start')}</nav></aside><article class="help-page" tabindex="-1">${topicHtml(page,done)}</article></div>`;

// ---- search ----
const textOf=([kind,value,more])=>kind==='img'?more:kind==='do'||!value?'':typeof value==='string'?plain(value):value.map(row=>Array.isArray(row)?row.filter(x=>typeof x==='string').map(plain).join(': '):plain(row)).join(' ');
let index=null;
/** Each topic cut at its titles, so that a result opens where the words are. */
export function helpIndex(){
 if(index)return index;index=[];
 for(const id of topicList){
  const topic=topics[id];let part={topic:id,section:null,title:'',text:plain(topic.lead),names:[]},words=searchable(topic.words||'');const add=()=>index.push({...part,find:{topic:searchable(topic.title),title:searchable(part.title),text:searchable(part.text),names:part.names,words}});
  topic.body.forEach((block,i)=>{
   if(block[0]==='h'){add();part={topic:id,section:String(i),title:block[1],text:'',names:[]};}
   else if(block[0]==='faq'){add();for(const [k,[q,a]]of block[1].entries())index.push({topic:id,section:i+'-'+k,title:q,text:plain(a),find:{topic:searchable(topic.title),title:searchable(q),text:searchable(plain(a)),words:''}});part={topic:id,section:null,title:'',text:'',names:[]};}
   else{if(block[0]==='list')part.names.push(...block[1].map(([name])=>searchable(name)));part.text+=(part.text?' ':'')+textOf(block);}
  });
  if(part.text||part.title)add();
 }
 for(const g of guides)index.push({guide:g.id,topic:'start',section:null,title:g.title,text:g.about+' '+g.steps.map(s=>s.title).join('. '),find:{topic:'guia',title:searchable(g.title),text:searchable(g.about),words:''}});
 for(const c of catalog)index.push({topic:'components',section:c.type,title:c.name,text:modelSummary(c),find:{topic:'',title:searchable(c.name),text:searchable(c.type),words:''}});
 return index;
}
/** What answers to some words, best first: every word has to be there. */
export function searchHelp(query,limit=14){
 const words=searchable(query).trim().split(/\s+/).filter(Boolean);if(!words.length)return [];const found=[];
 for(const e of helpIndex()){
  let score=0,own=false;for(const w of words){const {topic,title,text,names,words:also}=e.find,here=title.startsWith(w)?12:title.includes(' '+w)?9:title.includes(w)?6:names?.some(n=>n.startsWith(w))?8:(' '+text.replace(/[^\p{L}\p{N}]/gu,' ')).includes(' '+w)?3:0,at=Math.max(here,topic.includes(w)?e.title?1:10:also.includes(w)?e.title?1:5:0);if(!at){score=0;break;}score+=at;own||=!!here||!e.title;}
  if(score&&own)found.push({...e,score:score-(e.topic==='components'?4:0)});
 }
 return found.sort((a,b)=>b.score-a.score).slice(0,limit);
}
/** A piece of the text around the first word found, with the words marked. */
export function excerpt(text,query,size=110){
 const words=searchable(query).trim().split(/\s+/).filter(Boolean),flat=searchable(text),same=flat.length===text.length,first=same?Math.min(...words.map(w=>{const i=flat.indexOf(w);return i<0?Infinity:i;})):Infinity;
 let from=first===Infinity?0:Math.max(0,first-38);if(from)from=text.indexOf(' ',from)+1;const cut=text.slice(from,from+size),end=from+size<text.length?'…':'';
 if(!same)return esc(cut)+end;
 const marks=[];for(const w of words)for(let i=flat.indexOf(w,from);i>=0&&i+w.length<=from+size;i=flat.indexOf(w,i+w.length))marks.push([i,i+w.length]);
 marks.sort((a,b)=>a[0]-b[0]);let out=from?'…':'',at=from;for(const [a,b]of marks){if(a<at)continue;out+=esc(text.slice(at,a))+'<mark>'+esc(text.slice(a,b))+'</mark>';at=b;}
 return out+esc(text.slice(at,from+size))+end;
}
const resultsHtml=query=>{const found=searchHelp(query);return found.length?`<section class="help-results" role="list">${found.map(r=>`<button type="button" role="listitem" ${r.guide?`data-help-do="guide" data-value="${r.guide}"`:`data-help-page="${r.topic}" ${r.section!==null?`data-help-section="${esc(r.section)}"`:''}`}><small>${r.guide?'Guía paso a paso':esc(topics[r.topic].title)}</small><b>${esc(r.title||topics[r.topic].title)}</b><span>${excerpt(r.text,query)}</span></button>`).join('')}</section>`:'<p class="help-none">Nada con esas palabras. Probá con una sola, o con otra parecida.</p>';};

// ---- the window ----
export class HelpWindow{
 /** `act(kind, value)` does what a button says: guide, example, pane or action. `done` gives the guides already finished. */
 constructor({document,modal,act,done=()=>new Set()}){
  Object.assign(this,{document,modal,act,done});this.page='start';const host=this.host=document.getElementById('dialog-content');
  host.addEventListener('click',e=>{
   const go=e.target.closest('[data-help-page]'),run=e.target.closest('[data-help-do]');
   if(run)this.act(run.dataset.helpDo,run.dataset.value);else if(go)this.show(go.dataset.helpPage,go.dataset.helpSection??null);
  });
  host.addEventListener('input',e=>{if(e.target.closest('.help-search'))this.search(e.target.value);});
  host.addEventListener('keydown',e=>{
   const field=e.target.closest('.help-search input'),results=[...host.querySelectorAll('.help-results button')];
   if(field&&e.key==='Escape'&&field.value){e.preventDefault();e.stopPropagation();field.value='';this.search('');return;}
   if(field&&e.key==='Enter'&&results[0]){e.preventDefault();results[0].click();return;}
   if(!results.length||!['ArrowDown','ArrowUp'].includes(e.key))return;const at=results.indexOf(e.target);if(at<0&&!field)return;
   e.preventDefault();const next=at+(e.key==='ArrowDown'?1:-1);(next<0?host.querySelector('.help-search input'):results[Math.min(next,results.length-1)]).focus();
  });
 }
 get isOpen(){return !!this.host.querySelector('.help')&&this.document.getElementById('dialog').open;}
 /** Without a topic it goes back to the last one chosen here; one opened from elsewhere is not kept. */
 open(page){
  if(this.isOpen){this.show(page||this.page);return;}const id=topics[page||this.page]?page||this.page:'start';
  this.modal('Ayuda',helpContent(id,this.done()),'help');this.host.querySelector('.help-search input').focus({preventScroll:true});this.reveal();
 }
 show(page,section=null){
  if(!this.isOpen){this.open(page);return;}
  this.page=topics[page]?page:'start';const article=this.host.querySelector('.help-page'),searching=!!this.host.querySelector('.help-search input').value;
  article.innerHTML=topicHtml(this.page,this.done());article.scrollTop=0;if(!searching)this.host.querySelector('.help nav').innerHTML=navHtml(this.page);this.reveal();
  const at=section===null?null:article.querySelector(`[data-section="${CSS.escape(section)}"]`);if(at){if(at.tagName==='DETAILS')at.open=true;at.scrollIntoView({block:at.tagName==='TR'?'center':'start'});at.classList.add('found');}
 }
 /** The chosen topic is always in sight in the list. */
 reveal(){this.host.querySelector('.help nav [aria-current]')?.scrollIntoView({block:'nearest'});}
 search(query){this.host.querySelector('.help nav').innerHTML=query.trim()?resultsHtml(query):navHtml(this.page);}
}
