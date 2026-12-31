// The help and the guides: every place they lead to exists, the search finds what it should, and a guide knows when a step is done.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {groups,topics} from '../dist/help-topics.mjs';
import {topicList,topicOf,topicHtml,helpContent,helpIndex,searchHelp,excerpt} from '../dist/help.mjs';
import {guides,ledLoop,ledCircuit,joined} from '../dist/guides.mjs';
import {placeCard,placeAway,GuideRecord} from '../dist/guide-tour.mjs';
import {rich,plain} from '../dist/rich-text.mjs';
import {examples} from '../dist/examples.mjs';
import {allExamples} from '../dist/examples-ui.mjs';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {validateProject} from '../dist/project.mjs';
import {simulate} from '../dist/engine.mjs';
const read=p=>fs.readFileSync(new URL('../dist/'+p,import.meta.url),'utf8'),texts=[];
const walk=x=>{if(typeof x==='string')texts.push(x);else if(Array.isArray(x))x.forEach(walk);else if(x&&typeof x==='object')Object.values(x).forEach(walk);};walk(topics);for(const g of guides)for(const s of g.steps)texts.push(s.title,s.text);

test('every topic is in the list once, and every place the help leads to exists',()=>{
 assert.equal(new Set(topicList).size,topicList.length);assert.deepEqual([...topicList].sort(),Object.keys(topics).sort());assert.ok(groups.every(([name,ids])=>name&&ids.length));
 const panes=[...read('dock.mjs').match(/const panes=\[(.*)\];/)[1].matchAll(/\['([a-z]+)'/g)].map(m=>m[1]),app=read('app.mjs'),worker=read('sw.js');
 assert.deepEqual(Object.keys(topicOf).sort(),[...panes].sort());for(const id of Object.values(topicOf))assert.ok(topics[id],id);
 for(const id of topicList)for(const [kind,value]of topics[id].body){
  if(kind==='do')for(const [label,what,where]of value){assert.ok(label);if(what==='guide')assert.ok(guides.some(g=>g.id===where),where);else if(what==='example')assert.ok(examples.some(e=>e.id===where),where);else if(what==='pane')assert.ok(panes.includes(where),where);else{assert.equal(what,'action');assert.match(app,new RegExp(`helpActions=(?=\\{).*['{,]${where}'?:`),where);}}
  if(kind==='img'){const file=value.slice(2);assert.ok(fs.existsSync(new URL('../dist/'+file,import.meta.url)),file);assert.ok(fs.existsSync(new URL('../dist/'+file.replace('.png','.en.png'),import.meta.url)),file+' en inglés');assert.ok(worker.includes(`'${value}'`),file);}
 }
 for(const t of texts)for(const [,id]of t.matchAll(/\]\(([a-z]+)\)/g))assert.ok(topics[id],id+' en «'+t.slice(0,50)+'»');
});
test('the marks of a text are closed and never reach the page',()=>{
 for(const t of texts){assert.equal((t.match(/\*\*/g)||[]).length%2,0,t);assert.equal((t.match(/`/g)||[]).length%2,0,t);assert.doesNotMatch(plain(t),/\*\*|`/,t);}
 assert.equal(rich('Escribí `{Rload}` y {Enter}, **ya** <b>'),'Escribí <code>{Rload}</code> y <kbd>Enter</kbd>, <b>ya</b> &lt;b&gt;');assert.match(rich('ver [Análisis](analysis)'),/data-help-page="analysis">Análisis</);
 for(const id of topicList){const html=topicHtml(id);assert.doesNotMatch(html,/undefined|\[object|NaN|\*\*/,id);assert.ok(html.includes('<h2>'),id);}
 assert.match(helpContent('scope'),/data-help-page="scope" aria-current="page"/);assert.match(helpContent('no-existe'),/data-help-page="start" aria-current="page"/);
 assert.match(topicHtml('start',new Set(['first'])),/Hecha/);assert.doesNotMatch(topicHtml('start'),/Hecha/);
});
test('the search needs every word, forgets accents, and opens where the words are',()=>{
 const first=q=>searchHelp(q)[0];
 assert.equal(first('cursores').topic,'scope');assert.equal(first('quemo').topic,'trouble');assert.equal(first('QUEMÓ').title,first('quemo').title);assert.equal(first('thevenin').topic,'analysis');assert.equal(first('74hc161').section,'hc161');assert.equal(first('variables del proyecto').topic,'values');
 assert.equal(first('primer circuito').guide,'first');assert.deepEqual(searchHelp('osciloscopio zanahoria'),[]);assert.deepEqual(searchHelp('  '),[]);assert.ok(searchHelp('e',5).length<=5);
 for(const e of helpIndex())if(e.section!==null)assert.ok(topicHtml(e.topic).includes(`data-section="${e.section}"`),e.topic+' '+e.section);
 assert.equal(excerpt('Dos de tiempo y dos de nivel','nivel'),'Dos de tiempo y dos de <mark>nivel</mark>');assert.equal(excerpt('a <b> c','b'),'a &lt;<mark>b</mark>&gt; c');
});
test('a title says what is under it, without an article in front, and the words of every day still lead there',()=>{
 const titles=[...groups.map(([name])=>name),...guides.flatMap(g=>[g.title,...g.steps.map(x=>x.title)])];for(const t of Object.values(topics)){titles.push(t.title);for(const [kind,value]of t.body)if(kind==='h')titles.push(value);else if(kind==='list'||kind==='faq')titles.push(...value.map(([name])=>name));}
 for(const t of titles)assert.doesNotMatch(t,/^(?:El|La|Los|Las|Un|Una|Unos|Unas) /,t);assert.equal(new Set(topicList.map(id=>topics[id].title)).size,topicList.length);
 for(const [words,topic]of [['ventana','window'],['no anda','trouble'],['se quemó','trouble'],['perdí un circuito','trouble'],['muy lento','trouble'],['parpadea','trouble'],['armar un circuito','build'],['cables reales','wires'],['simular','run'],['pcb','kicad'],['leer protocolo','protocol'],['asistente','assistants']])assert.equal(searchHelp(words)[0]?.topic,topic,words);
});
test('what the guides point at is in the window',()=>{
 const code=read('index.html')+fs.readdirSync(new URL('../dist',import.meta.url)).filter(f=>f.endsWith('.mjs')&&!f.startsWith('guide')).map(read).join('\n');
 for(const g of guides){assert.ok(g.title&&g.about&&g.minutes>0&&g.steps.length>3,g.id);assert.ok(!g.steps.at(-1).when,'el último paso de '+g.id+' solo se lee');
  for(const s of g.steps){assert.ok(!s.when||s.solve,`${g.id}: «${s.title}» tiene que poder hacerse solo`);for(const q of [s.at,...(s.clear||[])])if(typeof q==='string')for(const [,mark,name]of q.matchAll(/([#.])([a-z][\w-]*)/g))assert.ok(mark==='#'?code.includes(`id="${name}"`)||code.includes(`'${name}'`):new RegExp(`['" ]${name}['" ]`).test(code),q);}}
});
// The four parts anywhere, and wires between their terminals.
const loose=(turn={})=>{const list=[];for(const [type,x,y]of [['dc',0,0],['resistor',200,0],['led',400,0],['ground',0,200]])list.push(Object.assign(makeComponent(type,x,y,list),{rotation:turn[type]||0}));return {version:1,id:'g',name:'g',description:'',components:list,wires:[]};};
const wire=(p,a,i,b,j)=>{const of=t=>p.components.find(c=>c.type===t),s=pins(of(a))[i],e=pins(of(b))[j],lane=1000+p.wires.length*37;p.wires.push({id:'w'+p.wires.length,points:[s,{x:s.x,y:lane},{x:e.x,y:lane},e]});};
test('the first guide sees each joint, in either order, and an LED the wrong way round',()=>{
 const p=loose();assert.deepEqual(ledLoop(p).joined,[false,false,false]);assert.equal(ledLoop(p).ground,false);assert.equal(ledLoop({...p,components:p.components.slice(0,2)}).closed,false);
 wire(p,'dc',0,'resistor',0);assert.deepEqual(ledLoop(p).joined,[true,false,false]);wire(p,'resistor',1,'led',0);wire(p,'led',1,'dc',1);assert.equal(ledLoop(p).count,3);assert.equal(ledLoop(p).closed,false);wire(p,'ground',0,'dc',1);assert.equal(ledLoop(p).closed,true);
 const back=loose();wire(back,'dc',0,'resistor',1);wire(back,'resistor',0,'led',1);wire(back,'led',0,'dc',1);wire(back,'ground',0,'dc',1);assert.equal(ledLoop(back).count,3);assert.equal(ledLoop(back).reversed,true);assert.equal(ledLoop(back).closed,false);
 const other=loose();wire(other,'dc',0,'led',0);wire(other,'led',1,'resistor',0);wire(other,'resistor',1,'dc',1);wire(other,'ground',0,'dc',0);const loop=ledLoop(other);assert.equal(loop.first,false);assert.equal(loop.closed,true);
});
test('the circuit of the picture lights its LED, and the guide leaves anyone\'s like it',()=>{
 for(const p of [ledCircuit(),joined(loose({led:180,resistor:90}))]){assert.equal(ledLoop(validateProject(p)).closed,true);const led=p.components.find(c=>c.type==='led'),r=simulate(p,{mode:'transient',duration:.001,steps:5}).readings[led.id];assert.ok(r.current>.002,String(r.current));}
 const mine=loose(),done=joined(mine);assert.deepEqual(done.components.map(c=>c.id),mine.components.map(c=>c.id));assert.equal(new Set(done.wires.map(w=>w.id)).size,done.wires.length);
});
test('the card stays in the window, beside what it points at or away from what is needed',()=>{
 const card={width:328,height:200},room={width:1040,height:680},inside=p=>p.x>=10&&p.y>=10&&p.x+card.width<=room.width-10&&p.y+card.height<=room.height-10,touches=(p,r)=>p.x<r.x+r.width&&p.x+card.width>r.x&&p.y<r.y+r.height&&p.y+card.height>r.y;
 for(const target of [{x:0,y:0,width:40,height:680},{x:1000,y:4,width:36,height:30},{x:500,y:640,width:90,height:30},{x:400,y:300,width:100,height:40}])for(const side of ['right','left','top','bottom']){const p=placeCard(target,card,room,side);assert.ok(inside(p),JSON.stringify([target,side,p]));assert.ok(!touches(p,target),JSON.stringify([target,side,p]));}
 assert.equal(placeCard({x:0,y:0,width:1040,height:680},card,room),null);
 const circuit={x:300,y:90,width:500,height:260},p=placeAway([circuit],card,room,{top:90,bottom:32,lefts:[10,60]});assert.ok(inside(p));assert.ok(!touches(p,circuit));
});
test('which guides are done is remembered, and a broken note is not a problem',()=>{
 const kept=new Map(),storage={getItem:k=>kept.get(k)??null,setItem:(k,v)=>kept.set(k,v)},a=new GuideRecord(storage);assert.equal(a.done.size,0);assert.equal(a.welcomed,false);a.finish('first');a.welcome();
 const b=new GuideRecord(storage);assert.deepEqual([...b.done],['first']);assert.equal(b.welcomed,true);
 for(const bad of ['{','null','{"done":7}','{"done":["no-existe"]}']){kept.set('circuitlab-guides',bad);assert.equal(new GuideRecord(storage).done.size,0);}assert.equal(new GuideRecord(undefined).done.size,0);
 assert.ok(allExamples.length>300);
});
