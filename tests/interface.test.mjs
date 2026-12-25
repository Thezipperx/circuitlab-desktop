// The parts of the interface that can be checked without a window: the code editor, the examples and
// their pictures, the tabs of the sheets and the names of the files.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {paint,newLine} from '../dist/code-editor.mjs';import {allExamples,findExamples,exampleCategories,openExample} from '../dist/examples-ui.mjs';import {largeExamples,loadLargeExample} from '../dist/large-examples.mjs';import {thumbnail} from '../dist/thumbnail.mjs';import {PageView} from '../dist/pages.mjs';import {makeComponent} from '../dist/catalog.mjs';import {validateProject} from '../dist/project.mjs';
const text=html=>html.replace(/<\/?span[^>]*>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
const kinds=html=>[...html.matchAll(/<span class="code-(\w+)">([^<]*)<\/span>/g)].map(m=>[m[1],m[2]]);
test('the painted copy has exactly the text of the program, with its words marked',()=>{
 const source='#include <SPI.h>\n// a "b" <c>\nconst int N=0x1F; /* dos\nlíneas */ String s="x\\"y&"; char c=\'\\n\';\nvoid loop(){ if(digitalRead(A0)==HIGH) s+=1.5e3; }';
 assert.equal(text(paint(source)),source);
 const k=kinds(paint(source));for(const want of [['directive','#include'],['comment','// a "b" &lt;c&gt;'],['key','const'],['type','int'],['number','0x1F'],['comment','/* dos\nlíneas */'],['type','String'],['quote','"x\\"y&amp;"'],['quote',"'\\n'"],['key','if'],['call','digitalRead'],['value','A0'],['value','HIGH'],['number','1.5e3']])assert.ok(k.some(([a,b])=>a===want[0]&&b===want[1]),want.join(' '));
 // Unfinished texts and comments do not lose anything either.
 for(const broken of ['"abc','/* sin cerrar\nint x;',"'",'#','<b>&amp;','a\r\nb'])assert.equal(text(paint(broken)),broken);
});
test('Enter keeps the indentation, opens a block and puts its closing brace below',()=>{
 const at=(before,after='')=>newLine(before+after,before.length);
 assert.deepEqual(at('  int x;'),{insert:'\n  ',back:0});assert.deepEqual(at('void loop() {'),{insert:'\n  ',back:0});
 assert.deepEqual(at('  if (a) {','}'),{insert:'\n    \n  ',back:3});assert.deepEqual(at('  f(); // nota {'),{insert:'\n  ',back:0});
});
test('every example is found by its words and has a picture',async()=>{
 assert.equal(allExamples.length,new Set(allExamples.map(e=>e.id)).size);assert.equal(exampleCategories.reduce((n,c)=>n+findExamples('',c).length,0),allExamples.length);
 assert.ok(findExamples('puente rectificador').some(e=>e.id==='bridge-full'));assert.equal(findExamples('PUENTE rectificadór').length,findExamples('puente rectificador').length);assert.equal(findExamples('nada que ver xyz').length,0);
 for(const e of allExamples.filter(e=>!e.large)){const svg=thumbnail(await openExample(e.id));assert.match(svg,/^<svg class="thumbnail"/,e.id);assert.doesNotMatch(svg,/NaN|Infinity|undefined/,e.id);}
 assert.equal(thumbnail(validateProject({version:1,id:'a',name:'a',components:[],wires:[]})),'');
});
test('the large circuits are the files that come with the application',async()=>{
 const files=fs.readdirSync(new URL('../dist/circuitos/',import.meta.url)).map(f=>f.replace('.circuitlab','')).sort();assert.deepEqual(largeExamples.map(e=>e.id).sort(),files);
 const fetcher=async url=>({ok:true,text:async()=>fs.readFileSync(url,'utf8')});
 for(const e of largeExamples){const p=await loadLargeExample(e.id,fetcher);assert.equal(p.name,e.name);assert.equal(p.description.replace(/'/g,'’'),e.description);const svg=thumbnail(p);assert.match(svg,/<g class="component/);assert.ok(svg.length<9e5,e.id+' '+svg.length);}
 await assert.rejects(()=>loadLargeExample('../secreto',fetcher),/no existe/);await assert.rejects(()=>loadLargeExample(files[0],async()=>({ok:false})),/No se pudo leer/);
});
test('the tabs of the sheets show the open one and fade towards those that are left',()=>{
 const style=new Map(),buttons=[],tabs={style:{setProperty:(k,v)=>style.set(k,v)},scrollLeft:0,clientWidth:300,scrollWidth:900,addEventListener(){},querySelectorAll:()=>buttons,set innerHTML(html){buttons.length=0;for(const m of html.matchAll(/data-page-tab="(-?\d+)"/g))buttons.push({dataset:{pageTab:m[1]},attributes:{},setAttribute(k,v){this.attributes[k]=v;},scrollIntoView(){tabs.shown=m[1];}});}};
 let selected=0;const view=new PageView({layer:{innerHTML:'',addEventListener(){}},tabs,onSelect:()=>selected++}),[p]=JSON.parse(fs.readFileSync(new URL('../dist/circuitos/cargador-solar.circuitlab',import.meta.url))).pages,page=(name,parts)=>({...p,name,parts});
 view.update({id:'p',pages:[page('Tapa',0),page('Fuente',4),page('Placa',9)]});assert.equal(view.active,1,'the cover has no circuit');assert.equal(style.get('--fade-end'),'22px');assert.equal(style.get('--fade-start'),'0px');
 view.select(2);assert.equal(selected,1);assert.equal(tabs.shown,'2');assert.equal(buttons.find(b=>b.dataset.pageTab==='2').attributes['aria-selected'],'true');
 tabs.scrollLeft=600;view.fade();assert.equal(style.get('--fade-start'),'22px');assert.equal(style.get('--fade-end'),'0px');
});
test('los textos secundarios y las lecturas se leen en los dos temas',()=>{
 const css=fs.readFileSync(new URL('../dist/shell.css',import.meta.url),'utf8'),block=start=>{const i=css.indexOf(start);assert.ok(i>=0,start);return css.slice(i,css.indexOf('}',i));};
 const color=(text,name)=>{const m=new RegExp(`--ui-${name}:(#[0-9a-f]{6})`).exec(text);assert.ok(m,name);return m[1];};
 const light=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0),contrast=(a,b)=>{const [x,y]=[light(a),light(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05);};
 for(const theme of [block(':root{'),block(':root[data-theme=dark]{')])for(const text of ['ink','sub','muted','accent'])for(const ground of ['surface','panel'])assert.ok(contrast(color(theme,text),color(theme,ground))>=4.5,`${text} sobre ${ground}: ${contrast(color(theme,text),color(theme,ground)).toFixed(2)}`);
 assert.match(css,/\.reading strong\{color:var\(--ui-ink\)\}/);
});
