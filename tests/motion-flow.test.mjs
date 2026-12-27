import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {simulate} from '../dist/engine.mjs';
import {loadExample} from '../dist/examples.mjs';
import {wireFlows,wireCurrents} from '../dist/wire-current.mjs';
import {flowSegments,flowSpeed,flowMetrics,CurrentFlowView} from '../dist/current-flow.mjs';
import {potWiperGeometry,symbol} from '../dist/symbols.mjs';
import {animateSurface,animationLimit,installDialogMotion,installMenuMotion} from '../dist/ui-motion.mjs';
const near=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
function branch(){
 const components=[];for(const [type,x,y,value]of [['dc',0,0,10],['resistor',150,0,1000],['resistor',150,100,2000],['ground',50,230,0]]){const c=makeComponent(type,x,y,components);c.value=value;components.push(c);}
 return {components,wires:[{id:'feed',points:[{x:-50,y:0},{x:-50,y:-100},{x:100,y:-100},{x:100,y:100}]},{id:'return',points:[{x:200,y:0},{x:200,y:200},{x:50,y:200},{x:50,y:0}]}]};
}
test('Signed cable flow splits at interior component terminals and follows source polarity',()=>{
 const p=branch(),r=simulate(p,{mode:'dc',faults:false}),flows=wireFlows(p,r.readings);
 const trunk=flows.find(s=>s.id==='feed'&&s.from.x===100&&s.from.y===-100),leg=flows.find(s=>s.id==='feed'&&s.from.x===100&&s.from.y===0);
 near(trunk.current,.015);near(leg.current,.005);near(wireCurrents(p,r.readings).feed,.015);
 p.components[0].value=-10;const reversed=wireFlows(p,simulate(p,{mode:'dc',faults:false}).readings);
 flows.forEach((s,i)=>near(s.current,-reversed[i].current));
});
test('AC particles reverse with the calculated instantaneous current, independently of cable point order',()=>{
 const p=loadExample('divider'),source=p.components[0];source.type='ac';source.frequency=100;source.phase=0;source.offset=0;
 const r=simulate(p,{mode:'transient',duration:.01,steps:20,faults:false}),a=wireFlows(p,r.series[5].readings),b=wireFlows(p,r.series[15].readings);
 assert.ok(a.length>0);a.forEach((s,i)=>near(s.current,-b[i].current));
 const wire=p.wires[0],before=a.filter(s=>s.id===wire.id);wire.points.reverse();const after=wireFlows(p,r.series[5].readings).filter(s=>s.id===wire.id);
 const sorted=rows=>rows.toSorted((a,b)=>JSON.stringify(a.from).localeCompare(JSON.stringify(b.from))||JSON.stringify(a.to).localeCompare(JSON.stringify(b.to)));
 assert.deepEqual(sorted(after),sorted(before));
});
test('Ideal cable loops remain indeterminate and zero or absent readings show no particles',()=>{
 const p=branch();p.wires.push({...structuredClone(p.wires[0]),id:'parallel'});const r=simulate(p,{mode:'dc',faults:false});
 assert.ok(wireFlows(p,r.readings).filter(s=>['feed','parallel'].includes(s.id)).every(s=>s.current===null));
 assert.ok(flowSegments(p,r.readings).some(s=>s.id==='feed'));assert.ok(flowSegments(p,r.readings).every(s=>s.id!=='parallel'));
 const quiet=branch();quiet.components[0].value=0;assert.deepEqual(flowSegments(quiet,simulate(quiet,{mode:'dc'}).readings),[]);assert.deepEqual(flowSegments(quiet,null),[]);
});
test('Overlapping pot return draws one aggregate route, while genuine ideal loops omit only uncertain paths',()=>{
 const pot=loadExample('component-pot'),reading=simulate(pot,{mode:'dc',faults:false}).readings,flows=flowSegments(pot,reading);
 assert.equal(flows.length,wireFlows(pot,reading,{aggregate:true}).length);const common=flows.find(s=>s.from.x===500&&s.from.y===500&&s.to.x===700);near(common.current,reading[pot.components[0].id].current);
 const p=branch();p.wires.push({id:'loop',points:[{x:-50,y:0},{x:-100,y:0},{x:-100,y:-150},{x:100,y:-150},{x:100,y:-100}]});const r=simulate(p,{mode:'dc',faults:false}),segments=wireFlows(p,r.readings,{aggregate:true});
 assert.ok(segments.filter(s=>s.id==='loop').every(s=>s.current===null));near(segments.find(s=>s.from.x===100&&s.from.y===-100&&s.to.y===0).current,.015);assert.ok(flowSegments(p,r.readings).every(s=>s.id!=='loop'));
});
test('Electron view reverses direction without altering currents, relative speeds or protective readings',()=>{
 const p=branch();p.wires[0].id='__proto__';p.wires[1].id='constructor';const readings=simulate(p,{mode:'dc',faults:false}).readings,before=JSON.stringify(readings);
 const a=flowSegments(p,readings),b=flowSegments(p,readings,'electrons');a.forEach((s,i)=>{near(s.current,-b[i].current);near(s.speed,b[i].speed);});assert.equal(JSON.stringify(readings),before);
 assert.ok(Object.hasOwn(wireCurrents(p,readings),'__proto__'));assert.ok(flowSpeed(.01)>flowSpeed(.001));assert.equal(flowSpeed(0),0);assert.equal(flowSpeed(NaN),0);assert.ok(flowSpeed(1e6)<=100);
});
test('Cached visible topology accepts new readings and invalidates after moving or adding a cable',()=>{
 const p=branch();let readings=simulate(p,{mode:'dc',faults:false}).readings;const a=wireFlows(p,readings,{aggregate:true});p.components[0].value=20;readings=simulate(p,{mode:'dc',faults:false}).readings;wireFlows(p,readings,{aggregate:true}).forEach((s,i)=>near(s.current,2*a[i].current));
 p.wires.push({id:'stub',points:[{x:100,y:-100},{x:130,y:-100}]});const updated=wireFlows(p,readings,{aggregate:true});assert.equal(updated.length,a.length+1);near(updated.find(s=>s.id==='stub').current,0);
 p.wires.at(-1).points[1].x=170;assert.equal(wireFlows(p,readings,{aggregate:true}).find(s=>s.id==='stub').to.x,170);
});
class FakeNode{
 constructor(){this.attrs={};this.dataset={};this.children=[];this.classes=new Set();this.classList={toggle:(c,on)=>on?this.classes.add(c):this.classes.delete(c)};}
 setAttribute(k,v){this.attrs[k]=v;}append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
}
function view(){
 let id=0;const frames=new Map(),events={},doc={hidden:false,addEventListener:(event,fn)=>events[event]=fn,createElementNS:()=>new FakeNode()},media={matches:false,addEventListener:(event,fn)=>events.media=fn},clock={requestAnimationFrame:fn=>{frames.set(++id,fn);return id;},cancelAnimationFrame:id=>frames.delete(id)},layer=new FakeNode();
 const flow=new CurrentFlowView(layer,{clock,document:doc,media});return {flow,layer,frames,doc,media,events,tick(time){const callbacks=[...frames.values()];frames.clear();callbacks.forEach(fn=>fn(time));}};
}
test('Animation preserves phase across live renders, keeps one frame scheduled and freezes when paused',()=>{
 const p=branch(),r=simulate(p,{mode:'dc',faults:false}).readings,v=view();v.flow.update(p,r);assert.equal(v.frames.size,1);v.tick(0);v.tick(30);
 const dot=v.layer.children[0],phase=dot.attrs['stroke-dashoffset'];assert.ok(Number(phase)!==0);v.flow.update(p,r);assert.equal(v.layer.children[0],dot);assert.equal(dot.attrs['stroke-dashoffset'],phase);assert.equal(v.frames.size,1);
 v.flow.update(p,r,{paused:true});assert.equal(v.frames.size,0);assert.ok(v.layer.classes.has('flow-still'));v.flow.update(p,r,{enabled:false});assert.equal(v.layer.children.length,0);
});
test('Background and reduced-motion views stop scheduling work and retain static direction arrows',()=>{
 const p=branch(),v=view();v.flow.update(p,simulate(p,{mode:'dc',faults:false}).readings);v.doc.hidden=true;v.events.visibilitychange();assert.equal(v.frames.size,0);
 v.doc.hidden=false;v.events.visibilitychange();assert.equal(v.frames.size,1);v.media.matches=true;v.events.media();assert.equal(v.frames.size,0);assert.ok(v.layer.children.some(n=>n.attrs.class==='current-arrow'));v.media.matches=false;v.events.media();assert.equal(v.frames.size,1);
});
test('RC particles slow proportionally through charging instead of keeping a minimum speed',()=>{
 const p=loadExample('charge-real'),r=simulate(p,{mode:'transient',duration:5,steps:1000,faults:false}),v=view(),first=r.series[1];v.flow.update(p,first.readings);
 const key=[...v.flow.nodes.keys()][0],initial=Math.abs(v.flow.nodes.get(key).speed);near(initial,90);
 for(const time of [1,3,5]){const row=r.series.find(s=>Math.abs(s.time-time)<1e-9);v.flow.update(p,row.readings);const speed=Math.abs(v.flow.nodes.get(key).speed);near(speed/initial,Math.abs(row.readings[p.components[0].id].current/first.readings[p.components[0].id].current),1e-6);if(time===5)assert.ok(speed<1);}
 v.flow.update(p,null);v.flow.update(p,first.readings);near(Math.abs([...v.flow.nodes.values()][0].speed),initial);
});
test('Particles keep a visible screen diameter and clear spacing from distant to very close zoom',()=>{
 let previous=0;for(const scale of [.1,.25,.5,1,2,4,8,12]){const m=flowMetrics(scale);near(m.stroke*scale,m.diameter);assert.ok(m.diameter>=4.5&&m.diameter>2*scale);assert.ok(m.diameter>=previous);assert.ok(m.spacing*scale>=m.diameter*3);previous=m.diameter;}
 for(const invalid of [0,-1,NaN,Infinity])assert.deepEqual(flowMetrics(invalid),flowMetrics(1));
});
test('Zoom resizes existing particles without restarting phase or reversing their current',()=>{
 const p=branch(),readings=simulate(p,{mode:'dc',faults:false}).readings,v=view();v.flow.update(p,readings,{scale:.25});v.tick(0);v.tick(30);const dot=v.layer.children[0],node=[...v.flow.nodes.values()][0],phase=node.phase/node.spacing,current=dot.dataset.current;
 v.flow.update(p,readings,{scale:4});near(node.phase/node.spacing,phase);assert.equal(dot,v.layer.children[0]);assert.equal(dot.dataset.current,current);near(Number(dot.attrs['stroke-width'])*4,flowMetrics(4).diameter);near(Number(dot.attrs['stroke-dasharray'].split(' ')[1])*4,flowMetrics(4).spacing*4);assert.equal(v.frames.size,1);
});
test('Potentiometer head remains perpendicular to its shaft at extremes, intermediate positions and all rotations',()=>{
 const c=loadExample('component-pot').components.find(c=>c.type==='pot');
 for(const rotation of [0,90,180,270])for(const position of [0,.001,.1,.25,.5,.75,.9,.999,1]){
  c.rotation=rotation;c.position=position;const {tip,left,right}=potWiperGeometry(position),base={x:(left.x+right.x)/2,y:(left.y+right.y)/2};
  near(tip.x,-25+50*position);assert.ok(tip.y>9);near(Math.hypot(left.x-right.x,left.y-right.y),7);near((right.x-left.x)*tip.x+(right.y-left.y)*(tip.y-30),0);
  near(Math.hypot(tip.x-base.x,tip.y-base.y),7);assert.doesNotMatch(symbol(c),/NaN|Infinity/);assert.equal(pins(c).length,3);
 }
 assert.equal(potWiperGeometry(-10).tip.x,-25);assert.equal(potWiperGeometry(10).tip.x,25);assert.equal(potWiperGeometry(NaN).tip.x,0);
});
function animatedElement(){
 const animations=[];return {animations,animate(keyframes,options){let resolve,reject;const animation={keyframes,options,finished:new Promise((a,b)=>{resolve=a;reject=b;}),finish:()=>resolve(),cancel(){reject(Error('cancelled'));}};animations.push(animation);return animation;}};
}
const settled=async()=>{await Promise.resolve();await Promise.resolve();};
test('Exit lasts 100 ms, entry 120 ms, and cancelling a pending exit never invokes its finish',async()=>{
 const el=animatedElement();let done=0;const a=animateSurface(el,false,{enabled:true,finish:()=>done++});assert.equal(el.animations[0].options.duration,100);a.cancel();el.animations[0].finish();await settled();assert.equal(done,0);
 animateSurface(el,true,{enabled:true,finish:()=>done++});assert.equal(el.animations[1].options.duration,120);el.animations[1].finish();await settled();assert.equal(done,1);animateSurface(el,false,{enabled:false,finish:()=>done++});assert.equal(done,2);
});
test('Dialog retains modality until exit, reopening cancels stale close and Escape follows the same exit',async()=>{
 const dialog={...animatedElement(),open:false,events:{},showModal(){this.open=true;},close(value){this.open=false;this.returnValue=value;},addEventListener(event,fn){this.events[event]=fn;}};
 installDialogMotion(dialog);dialog.showModal();dialog.close('old');assert.ok(dialog.open);dialog.showModal();dialog.animations[1].finish();await settled();assert.ok(dialog.open);
 let prevented=false;dialog.events.cancel({preventDefault(){prevented=true;}});assert.ok(prevented);assert.ok(dialog.open);dialog.animations.at(-1).finish();await settled();assert.equal(dialog.open,false);
});
test('A dialog closes even if the window never paints, and a stale limit does not close it again',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const dialog={...animatedElement(),open:false,closes:0,showModal(){this.open=true;},close(){this.open=false;this.closes++;},addEventListener(){}};
 installDialogMotion(dialog);dialog.showModal();dialog.close();t.mock.timers.tick(animationLimit-1);assert.ok(dialog.open);t.mock.timers.tick(1);assert.equal(dialog.open,false);
 dialog.animations.at(-1).finish();await settled();assert.equal(dialog.closes,1);
 dialog.showModal();dialog.close();dialog.showModal();t.mock.timers.tick(animationLimit*2);assert.ok(dialog.open);
 dialog.close();dialog.animations.at(-1).finish();await settled();assert.equal(dialog.closes,2);dialog.showModal();t.mock.timers.tick(animationLimit*2);assert.ok(dialog.open);
});
test('Rapid menu close/reopen cancels stale native closure and completed close returns focus to summary',async()=>{
 const oldDetails=globalThis.HTMLDetailsElement,oldDoc=globalThis.document;
 class Details{get open(){return !!this.nativeOpen;}set open(value){this.nativeOpen=value;}}
 globalThis.HTMLDetailsElement=Details;const summary={events:{},addEventListener(name,fn){this.events[name]=fn;},focus(){this.focused=true;}},pop=animatedElement(),menu=new Details();
 menu.querySelector=selector=>selector==='summary'?summary:pop;menu.contains=()=>true;globalThis.document={activeElement:pop};
 try{installMenuMotion(menu);menu.open=true;menu.open=false;assert.equal(menu.nativeOpen,true);menu.open=true;pop.animations[1].finish();await settled();assert.equal(menu.nativeOpen,true);
  summary.events.click({preventDefault(){}});assert.equal(menu.open,false);pop.animations.at(-1).finish();await settled();assert.equal(menu.nativeOpen,false);assert.equal(summary.focused,true);
 }finally{globalThis.HTMLDetailsElement=oldDetails;globalThis.document=oldDoc;}
});
