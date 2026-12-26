import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {renewLayer} from '../dist/layer-renewal.mjs';
import {DotSheet,CurrentFlowView} from '../dist/current-flow.mjs';
import {followPage} from '../dist/page-state.mjs';

// The part of the page that the renewal uses: elements like <g a="1">…</g>, with text or others inside.
class Node{
 constructor(name,type=1){this.nodeName=name;this.nodeType=type;this.attrs=new Map();this.childNodes=[];this.nodeValue=null;this.writes=0;}
 get attributes(){return [...this.attrs].map(([name,value])=>({name,value}));}
 get lastChild(){return this.childNodes.at(-1)??null;}
 hasAttribute(n){return this.attrs.has(n);}getAttribute(n){return this.attrs.get(n)??null;}
 setAttribute(n,v){this.attrs.set(n,v);this.writes++;}removeAttribute(n){this.attrs.delete(n);this.writes++;}
 cloneNode(){return new Node(this.nodeName);}
 replaceWith(fresh){const list=this.parent.childNodes;list[list.indexOf(this)]=fresh;fresh.parent=this.parent;}
 set innerHTML(text){
  this.childNodes=[];const open=[this];
  for(const [,close,name,attrs,empty,value]of text.matchAll(/<(\/)?(\w+)([^>]*?)(\/)?>|([^<]+)/g)){
   if(close){open.pop();continue;}const node=value===undefined?new Node(name):Object.assign(new Node('#text',3),{nodeValue:value});
   for(const [,n,v]of (attrs||'').matchAll(/([\w-]+)="([^"]*)"/g))node.attrs.set(n,v);node.parent=open.at(-1);node.parent.childNodes.push(node);if(value===undefined&&!empty)open.push(node);
  }
 }
 get html(){return this.nodeType===3?this.nodeValue:`<${this.nodeName}${this.attributes.map(a=>` ${a.name}="${a.value}"`).join('')}>${this.childNodes.map(n=>n.html).join('')}</${this.nodeName}>`;}
}
const layer=pieces=>{const l=new Node('g');renewLayer(l,pieces);return l;},drawn=pieces=>{const l=new Node('g');l.innerHTML=pieces.join('');return l.html;};

test('A renewed layer says the same as one written again, and keeps the elements that did not change',()=>{
 const part=(id,volts,extra='')=>`<g class="component" data-id="${id}"><path d="M0 0"/><text x="1">${volts}</text>${extra}</g>`;
 const steps=[[part('a','1 V'),part('b','2 V')],[part('a','1 V'),part('b','3 V')],[part('a','1 V','<circle r="4"/>'),part('b','3 V')],[part('a','1 V').replace('component','component failed'),part('b','3 V')],[part('b','3 V')],[],[part('c','5 V')]];
 const l=layer(steps[0]),[a,b]=l.childNodes,path=b.childNodes[0];
 for(const pieces of steps){renewLayer(l,pieces);assert.equal(l.html,drawn(pieces));if(pieces===steps[1]){assert.equal(l.childNodes[0],a);assert.equal(l.childNodes[1],b);assert.equal(b.childNodes[0],path);assert.equal(a.writes+b.writes+path.writes,0);}}
});
test('A layer written by somebody else in between is written whole',()=>{
 const pieces=['<g a="1"/>','<g a="2"/>'],l=layer(pieces);l.innerHTML='<g a="9"/><g a="8"/>';renewLayer(l,pieces);assert.equal(l.html,drawn(pieces));
});

function sheet(){
 const calls=[],pen=new Proxy({},{get:(o,k)=>k in o?o[k]:(...args)=>{calls.push([k,...args]);},set:(o,k,v)=>{o[k]=v;calls.push([k,v]);return true;}});
 const s=new DotSheet({getContext:()=>pen,classList:{toggle(){}}});s.resize(200,100);s.view={x:0,y:0,w:200,h:100};return {s,calls,arcs:()=>calls.filter(c=>c[0]==='arc').map(c=>c.slice(1,4))};
}
test('The dots of the sheet are where the dashes of the wire would be',()=>{
 const wire={from:{x:10,y:20},to:{x:110,y:20},spacing:30,stroke:6};
 // A line of dashes moved by its offset: one falls where the length plus the offset is a multiple of the spacing.
 for(const [phase,places]of [[0,[10,40,70,100]],[10,[30,60,90]],[-10,[20,50,80,110]],[-40,[20,50,80,110]]]){const {s,arcs}=sheet();s.draw([{...wire,phase}]);assert.deepEqual(arcs(),places.map(x=>[x,20,3]));}
});
test('The sheet follows the fit of the schematic, leaves out what is not seen and goes under terminals and labels',()=>{
 const {s,calls,arcs}=sheet();s.view={x:100,y:0,w:100,h:100};s.covers={opacity:.8,points:[{x:120,y:20,r:3},{x:900,y:20,r:3}],labels:[{x:130,y:10,w:20,h:20},{x:900,y:0,w:9,h:9}]};
 s.draw([{from:{x:110,y:20},to:{x:130,y:20},phase:0,spacing:30,stroke:6},{from:{x:500,y:20},to:{x:600,y:20},phase:0,spacing:30,stroke:6}]);
 // 200 × 100 of screen for 100 × 100 of schematic: at scale 1, with 50 left over on each side.
 assert.deepEqual(calls.filter(c=>c[0]==='setTransform').at(-1).slice(1),[1,0,0,1,-50,-0]);
 assert.deepEqual(arcs(),[[110,20,3],[120,20,3]]);assert.deepEqual(calls.filter(c=>c[0]==='fillRect').map(c=>c.slice(1)),[[130,10,20,20]]);
 assert.ok(calls.findIndex(c=>c[1]==='destination-out')<calls.findIndex(c=>c[0]==='fillRect'));assert.equal(calls.at(-1)[1],'source-over');
});
test('With a sheet the wires are not written in each frame, and on pausing the dots stay where they were',()=>{
 const {s,calls}=sheet(),frames=[],classes=new Set(),layer={classList:{toggle:(c,on)=>on?classes.add(c):classes.delete(c)},append(){}},flow=new CurrentFlowView(layer,{sheet:s,document:null,media:null,clock:{requestAnimationFrame:f=>frames.push(f),cancelAnimationFrame(){}}});
 const writes=[];flow.nodes.set('w',{path:{setAttribute:(k,v)=>writes.push([k,v])},from:{x:0,y:0},to:{x:50,y:0},phase:0,spacing:30,stroke:6,speed:90});
 flow.schedule();frames.shift()(0);frames.shift()(50);assert.equal(writes.length,0);assert.ok(classes.has('flow-on-sheet'));const {phase}=flow.nodes.get('w');assert.equal(phase,-4.5);
 flow.paused=true;calls.length=0;flow.schedule();assert.deepEqual(writes,[['stroke-dashoffset','-4.5']]);assert.ok(!classes.has('flow-on-sheet'));assert.ok(calls.some(c=>c[0]==='clearRect'));assert.ok(!calls.some(c=>c[0]==='arc'));
});
test('The body says what is open, and no style asks it of the whole page',()=>{
 const classes=new Set(),body={classList:{toggle:(c,on)=>on?classes.add(c):classes.delete(c)}},heard=new Map(),progress={hidden:true},damage={hidden:false},dialogs=[];
 followPage(body,{progress,damage,dialogs},class{constructor(f){this.f=f;}observe(el){heard.set(el,this.f);}});assert.deepEqual([...classes],['damage-open']);
 progress.hidden=false;heard.get(progress)();damage.hidden=true;heard.get(damage)();dialogs.push({open:true});heard.get(body)();assert.deepEqual([...classes].sort(),['dialog-open','progress-open']);
 const dist=new URL('../dist/',import.meta.url);for(const file of readdirSync(dist).filter(f=>f.endsWith('.css')))assert.doesNotMatch(readFileSync(new URL(file,dist),'utf8'),/(body|canvas-wrap|#schematic):has\(/,file);
});
