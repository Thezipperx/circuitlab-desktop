import test from 'node:test';
import assert from 'node:assert/strict';
import {ScopeWindow,scopeWindowRect,scopeWindowState,scopeMinimizedRect} from '../dist/scope-window.mjs';

class Node{
 constructor(tag='div',document){this.tagName=tag.toUpperCase();this.document=document;this.children=[];this.attrs={};this.events={};this.classes=new Set();this.classList={add:(...names)=>names.forEach(name=>this.classes.add(name)),contains:name=>this.classes.has(name),toggle:(name,value)=>{const on=value??!this.classes.has(name);on?this.classes.add(name):this.classes.delete(name);return on;}};this.style={removeProperty:name=>delete this.style[name],setProperty:(name,value)=>this.style[name]=value};}
 set className(value){this.classes=new Set(value.split(' ').filter(Boolean));}
 get className(){return [...this.classes].join(' ');}
 get parentElement(){return this.parent;}
 get nextSibling(){return this.parent?.children[this.parent.children.indexOf(this)+1]||null;}
 append(...nodes){for(const node of nodes){node.parent?.remove(node);node.parent=this;this.children.push(node);}}
 remove(node){this.children=this.children.filter(child=>child!==node);node.parent=null;}
 insertBefore(node,before){node.parent?.remove(node);node.parent=this;const index=this.children.indexOf(before);this.children.splice(index<0?this.children.length:index,0,node);}
 setAttribute(name,value){this.attrs[name]=String(value);}
 matches(selector){return selector.split(',').some(item=>{item=item.trim();if(item.startsWith('.'))return this.classes.has(item.slice(1));if(item.startsWith('#'))return this.id===item.slice(1);if(item==='details[open]')return this.tagName==='DETAILS'&&this.open;return this.tagName===item.toUpperCase();});}
 querySelectorAll(selector){return this.children.flatMap(child=>[...(child.matches(selector)?[child]:[]),...child.querySelectorAll(selector)]);}
 querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
 closest(selector){return this.matches(selector)?this:this.parent?.closest(selector)||null;}
 contains(node){return node===this||this.children.some(child=>child.contains(node));}
 focus(){this.document.activeElement=this;}
 addEventListener(name,fn){(this.events[name]??=[]).push(fn);}
 setPointerCapture(id){this.captured=id;}
 fire(name,values={}){const event={target:this,button:0,pointerId:1,clientX:0,clientY:0,preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;},...values};for(const fn of this.events[name]||[])fn(event);return event;}
 getBoundingClientRect(){return this.box||{width:1280,height:720,top:62,left:0,bottom:782,right:1280};}
}
function fixture(saved,storageOptions={}){
 const values=new Map(saved?[['circuitlab-scope-window',typeof saved==='string'?saved:JSON.stringify(saved)]]:[]),doc={createElement:tag=>new Node(tag,doc),createComment:()=>new Node('comment',doc)};
 const make=(tag,cls,id)=>{const node=doc.createElement(tag);if(cls)node.className=cls;if(id)node.id=id;return node;};
 const board=make('div','workbench'),home=make('main','workspace'),section=make('section','instruments'),heading=make('div','instrument-heading'),title=make('div'),toggle=make('button','','scope-toggle'),tabs=make('div','instrument-tabs'),menu=make('details','scope-menu'),view=make('select','','scope-view'),body=make('div','scope-body'),trace=make('svg','','scope'),resizer=make('div','scope-resizer'),opener=make('button','','scope-window-open'),footer=make('footer','statusbar');
 doc.querySelector=selector=>board.matches(selector)?board:board.querySelector(selector);doc.getElementById=id=>board.id===id?board:board.querySelector('#'+id);doc.activeElement=opener;
 title.append(toggle);heading.append(title,tabs);tabs.append(view,menu);body.append(trace);section.append(heading,body);home.append(opener,resizer,section,footer);board.append(home);
 const events={},window={localStorage:{getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value),...storageOptions},addEventListener:(name,fn)=>events[name]=fn};let draws=0;
 const scope=new ScopeWindow({document:doc,window,onChange:()=>draws++});return {scope,section,home,board,resizer,opener,toggle,heading,tabs,view,trace,menu,doc,events,values,get draws(){return draws;}};
}

test('Stored geometry rejects nonfinite values and stays fully reachable on smaller screens',()=>{
 for(const bounds of [{width:1280,height:720},{width:390,height:640},{width:320,height:180},{width:1,height:1}]){
  for(const invalid of [null,{x:-900,y:Infinity,w:NaN,h:-42},{x:1e100,y:1e100,w:1e100,h:1e100}]){
   const r=scopeWindowRect(invalid,bounds);assert.ok(Object.values(r).every(Number.isFinite));assert.ok(r.w>0&&r.h>0);assert.ok(r.x>=0&&r.y>=0);assert.ok(r.x+r.w<=bounds.width+1e-8);assert.ok(r.y+r.h<=bounds.height+1e-8);
  }
 }
 assert.deepEqual(scopeWindowState(null,{width:1000,height:600}).mode,'floating');assert.equal(scopeWindowState({open:'true',maximized:1}).open,false);
});

test('Opening, minimizing and closing preserve the live DOM, signals and selected channel',()=>{
 const f=fixture();assert.equal(f.section.hidden,true);assert.equal(f.resizer.hidden,true);assert.equal(f.draws,0);assert.equal(f.section.parentElement,f.board);
 f.view.value='fft';f.trace.waveform=[1,0,1];f.opener.onclick();assert.equal(f.section.hidden,false);assert.equal(f.toggle.attrs['aria-expanded'],'true');assert.equal(f.doc.activeElement,f.toggle);
 f.opener.onclick();assert.equal(f.scope.state.minimized,true);assert.equal(f.draws,1);assert.equal(f.toggle.attrs['aria-expanded'],'false');
 f.opener.onclick();assert.equal(f.scope.state.minimized,false);assert.equal(f.view.value,'fft');assert.deepEqual(f.trace.waveform,[1,0,1]);assert.equal(f.section.querySelector('#scope'),f.trace);
 f.scope.buttons.close.onclick();assert.equal(f.section.hidden,true);assert.equal(f.doc.activeElement,f.opener);assert.equal(f.draws,2);
 f.scope.open({focus:false});assert.equal(f.section.querySelector('#scope'),f.trace);assert.equal(f.view.value,'fft');assert.equal(f.doc.activeElement,f.opener);
});

test('Docking and floating preserve the original workspace order and each window mode is persisted',()=>{
 const f=fixture();f.scope.open({focus:false});f.scope.dock();assert.equal(f.scope.state.mode,'docked');assert.equal(f.section.parentElement,f.home);assert.equal(f.section.nextSibling.className,'statusbar');assert.equal(f.resizer.hidden,false);assert.equal(f.section.style.width,undefined);
 f.scope.minimize();assert.equal(f.resizer.hidden,true);f.scope.open({focus:false});assert.equal(f.resizer.hidden,false);f.scope.dock();assert.equal(f.section.parentElement,f.board);assert.equal(f.resizer.hidden,true);
 const saved=JSON.parse(f.values.get('circuitlab-scope-window'));assert.equal(saved.mode,'floating');assert.equal(saved.open,true);assert.equal(f.tabs.parentElement,f.section);
});

test('Drag, resize, keyboard adjustment and maximization remain bounded and restore normal size',()=>{
 const f=fixture({open:true,rect:{x:100,y:100,w:600,h:400}}),r={...f.scope.state.rect};
 f.heading.fire('pointerdown',{clientX:100,clientY:100});f.heading.fire('pointermove',{clientX:9000,clientY:9000});f.heading.fire('pointerup');assert.equal(f.scope.state.rect.x,672);assert.equal(f.scope.state.rect.y,312);
 const before=f.scope.state.rect.x;f.heading.fire('pointerdown',{target:f.toggle});f.heading.fire('pointermove',{clientX:-900});assert.equal(f.scope.state.rect.x,before);
 f.scope.state.rect={...r};f.scope.grip.fire('pointerdown');f.scope.grip.fire('pointermove',{clientX:50,clientY:30});f.scope.grip.fire('lostpointercapture');assert.equal(f.scope.state.rect.w,650);assert.equal(f.scope.state.rect.h,430);
 f.heading.fire('keydown',{key:'ArrowLeft'});assert.equal(f.scope.state.rect.x,90);f.scope.grip.fire('keydown',{key:'ArrowDown',shiftKey:true});assert.equal(f.scope.state.rect.h,460);
 const normal={...f.scope.state.rect};f.scope.maximize();assert.equal(f.section.style.width,'1264px');f.heading.fire('pointerdown');f.heading.fire('pointermove',{clientX:100});assert.deepEqual(f.scope.state.rect,normal);f.scope.maximize();assert.deepEqual(f.scope.state.rect,normal);assert.equal(f.section.style.width,'650px');
 f.board.box={width:390,height:520};f.events.resize();const final=f.scope.state.rect;assert.ok(final.x+final.w<=390);assert.ok(final.y+final.h<=520);
});

test('Escape closes settings first, then returns focus to the opener; storage failures do not block use',()=>{
 const f=fixture('bad JSON',{getItem(){throw Error('blocked');},setItem(){throw Error('full');}});assert.doesNotThrow(()=>f.scope.open());f.menu.open=true;
 assert.equal(f.section.fire('keydown',{key:'Escape'}).stopped,true);assert.equal(f.menu.open,false);assert.equal(f.scope.state.open,true);
 f.section.fire('keydown',{key:'Escape'});assert.equal(f.scope.state.open,false);assert.equal(f.doc.activeElement,f.opener);assert.equal(f.section.fire('keydown',{key:'Delete'}).stopped,true);
});

test('Instrument settings use the available space above or below the moved window',()=>{
 const f=fixture();f.menu.open=true;f.menu.box={top:600,bottom:625};f.menu.fire('toggle');assert.equal(f.menu.style['--scope-menu-top'],'auto');assert.equal(f.menu.style['--scope-menu-bottom'],'calc(100% + 5px)');assert.equal(f.menu.style['--scope-menu-max-height'],'495px');
 f.menu.box={top:180,bottom:205};f.menu.fire('toggle');assert.equal(f.menu.style['--scope-menu-top'],'calc(100% + 5px)');assert.equal(f.menu.style['--scope-menu-bottom'],'auto');assert.equal(f.menu.style['--scope-menu-max-height'],'567px');
});

test('A minimized maximized scope can move without changing its restored window geometry',()=>{
 const f=fixture({open:true,rect:{x:100,y:100,w:600,h:400}}),normal={...f.scope.state.rect};
 f.scope.maximize();f.scope.minimize();assert.equal(f.scope.state.maximized,true);
 f.heading.fire('pointerdown',{clientX:20,clientY:20});f.heading.fire('pointermove',{clientX:170,clientY:240});f.heading.fire('pointerup');
 assert.equal(f.section.style.left,'158px');assert.equal(f.section.style.top,'228px');assert.equal(f.section.style.height,'40px');assert.deepEqual(f.scope.state.rect,normal);
 f.scope.open();assert.equal(f.section.style.width,'1264px');assert.equal(f.section.style.height,'704px');f.scope.maximize();assert.deepEqual(f.scope.state.rect,normal);
});

test('The compact bar can reach the bottom and right edges using its own dimensions',()=>{
 const f=fixture({open:true,rect:{x:100,y:100,w:600,h:400}});f.scope.minimize();const draws=f.draws;
 f.heading.fire('pointerdown');f.heading.fire('pointermove',{clientX:9000,clientY:9000});f.heading.fire('pointerup');
 assert.deepEqual(f.scope.state.minimizedRect,{x:952,y:672,w:320,h:40});assert.equal(f.draws,draws);
 const saved=JSON.parse(f.values.get('circuitlab-scope-window'));assert.deepEqual(saved.minimizedRect,f.scope.state.minimizedRect);
});

test('Dragging the minimized title suppresses restoration, but a tap still restores it',()=>{
 const f=fixture({open:true});f.scope.minimize();
 const press=f.heading.fire('pointerdown',{target:f.toggle,pointerType:'touch',clientX:100,clientY:100});assert.equal(press.prevented,undefined);assert.equal(f.heading.captured,undefined);assert.equal(f.toggle.captured,1);
 f.heading.fire('pointermove',{pointerType:'touch',clientX:100,clientY:150});
 f.heading.fire('lostpointercapture',{target:f.scope.buttons.minimize}); // unrelated capture must not end the drag
 const first=f.scope.state.minimizedRect.y;f.heading.fire('pointermove',{pointerType:'touch',clientX:100,clientY:180});assert.equal(f.scope.state.minimizedRect.y,first+30);
 f.heading.fire('pointerup',{pointerType:'touch'});f.toggle.onclick();assert.equal(f.scope.state.minimized,true);
 f.heading.fire('pointerdown',{target:f.toggle});f.heading.fire('pointerup');f.toggle.onclick();assert.equal(f.scope.state.minimized,false);
});

test('Minimized movement stays reachable after resizing to a phone and survives reload',()=>{
 const f=fixture({open:true,minimized:true,maximized:true,minimizedRect:{x:950,y:670}});
 f.board.box={width:390,height:520};f.events.resize();assert.deepEqual(f.scope.state.minimizedRect,{x:62,y:472,w:320,h:40});
 const saved=JSON.parse(f.values.get('circuitlab-scope-window')),g=fixture(saved);assert.deepEqual(g.scope.state.minimizedRect,saved.minimizedRect);
 for(const bounds of [{width:280,height:200},{width:1,height:1}]){
  const r=scopeMinimizedRect({x:Infinity,y:NaN,w:900,h:900},bounds);assert.ok(Object.values(r).every(Number.isFinite));assert.ok(r.x>=0&&r.y>=0);assert.ok(r.x+r.w<=bounds.width);assert.ok(r.y+r.h<=bounds.height);
 }
});

test('Window controls and resize handles do not start a minimized drag',()=>{
 const f=fixture({open:true,minimized:true});const before={...f.scope.state.minimizedRect},normal={...f.scope.state.rect};
 for(const button of Object.values(f.scope.buttons)){f.heading.fire('pointerdown',{target:button});f.heading.fire('pointermove',{clientX:80,clientY:80});f.heading.fire('pointerup');assert.deepEqual(f.scope.state.minimizedRect,before);}
 f.scope.grip.fire('pointerdown');f.scope.grip.fire('pointermove',{clientX:80,clientY:80});f.scope.grip.fire('pointerup');assert.deepEqual(f.scope.state.rect,normal);
});

test('The minimized title supports arrow movement and keyboard restoration after a drag',()=>{
 const f=fixture({open:true,minimized:true,maximized:true});const before={...f.scope.state.minimizedRect};
 f.heading.fire('keydown',{target:f.toggle,key:'ArrowDown'});assert.equal(f.scope.state.minimizedRect.y,before.y+10);
 f.heading.fire('pointerdown',{target:f.toggle});f.heading.fire('pointermove',{clientY:40});f.heading.fire('pointerup');
 f.toggle.onclick({detail:0});assert.equal(f.scope.state.minimized,false);assert.equal(f.scope.state.maximized,true);
});

test('A docked panel over the whole workbench gives its place back when it is minimized, detached or closed',()=>{
 const leave={minimize:s=>s.minimize(),detach:s=>s.dock(),close:s=>s.close(),restore:s=>s.toggleFull()};
 for(const [name,go]of Object.entries(leave)){
  const f=fixture({mode:'docked',open:true}),full=()=>f.board.classList.contains('dock-full');f.scope.toggleFull();assert.equal(full(),true,name);assert.equal(f.scope.buttons.maximize.attrs['aria-pressed'],'true');assert.match(f.scope.buttons.maximize.title,/^Restaurar/);
  go(f.scope);assert.equal(full(),false,name);assert.match(f.scope.buttons.maximize.title,/^Maximizar/);f.scope.open({focus:false});assert.equal(full(),false,name);
 }
 // In a window of its own, it is the window that is maximized.
 const f=fixture({mode:'floating',open:true});f.scope.toggleFull();assert.equal(f.board.classList.contains('dock-full'),false);
});
