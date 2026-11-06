import test from 'node:test';
import assert from 'node:assert/strict';
import {TouchNavigation} from '../dist/touch-navigation.mjs';

function fixture({draggable=true,pannable=false,batched=false,w=1000}={}){
 const listeners={},captured=new Set(),classes=new Set(),calls=[],frames=[];
 let view={x:100,y:200,w,h:w*.6};
 const element={classList:{add:n=>classes.add(n),remove:n=>classes.delete(n)},addEventListener:(n,fn)=>listeners[n]=fn,setPointerCapture:id=>captured.add(id),hasPointerCapture:id=>captured.has(id)};
 const navigation=new TouchNavigation(element,{
  getView:()=>view,setView:v=>{view=v;calls.push('view');},
  screenToWorld:e=>({x:view.x+(e.clientX-10)*view.w/500,y:view.y+(e.clientY-20)*view.h/300}),
  canDrag:()=>draggable,canPan:()=>pannable,scheduleFrame:fn=>batched?frames.push(fn):fn(),down:e=>calls.push(['down',e.pointerId,e.clientX,e.target]),move:e=>calls.push(['move',e.pointerId]),
  up:e=>calls.push(['up',e.pointerId]),cancel:()=>calls.push('cancel'),onNavigateEnd:()=>calls.push('end')
 });
 const fire=(type,id,x=100,y=100,extra={})=>{
  if(type==='pointerup'||type==='pointercancel'||type==='lostpointercapture')captured.delete(id);
  const e={pointerType:'touch',pointerId:id,button:0,clientX:x,clientY:y,target:element,
   preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;},...extra};
  listeners[type](e);return e;
 };
 return {navigation,element,calls,classes,fire,frame:()=>frames.splice(0).forEach(fn=>fn()),get view(){return view;}};
}

test('two fingers translate the view instead of editing underneath',()=>{
 const f=fixture(),initial={...f.view};f.fire('pointerdown',1,100,100);f.fire('pointerdown',2,200,100);
 assert.deepEqual(f.calls,[]);f.fire('pointermove',1,150,130);f.fire('pointermove',2,250,130);
 assert.ok(Math.abs(f.view.x-(initial.x-100))<1e-8);assert.ok(Math.abs(f.view.y-(initial.y-60))<1e-8);assert.equal(f.view.w,initial.w);
 assert.ok(!f.calls.some(c=>Array.isArray(c)));f.fire('pointerup',1);f.fire('pointerup',2);assert.equal(f.calls.at(-1),'end');assert.equal(f.classes.has('panning'),false);
});

test('pinch keeps the circuit point between the fingers anchored',()=>{
 const f=fixture();f.fire('pointerdown',1,100,100);f.fire('pointerdown',2,200,100);
 f.fire('pointermove',1,50,100);f.fire('pointermove',2,250,100);
 assert.equal(f.view.w,500);assert.equal(f.view.x,240);assert.equal(f.view.y,280);
 assert.equal(f.view.x+(150-10)*f.view.w/500,380);
});

test('pan and pinch combine and respect the existing zoom limits',()=>{
 const f=fixture({w:40});f.fire('pointerdown',1,100,100);f.fire('pointerdown',2,200,100);
 f.fire('pointermove',1,50,150);f.fire('pointermove',2,350,150);
 assert.equal(f.view.w,40);assert.ok(Math.abs(f.view.x-96)<1e-8);assert.ok(Math.abs(f.view.y-196)<1e-8);
 const g=fixture({w:1e8});g.fire('pointerdown',1,100,100);g.fire('pointerdown',2,300,100);g.fire('pointermove',2,200,100);assert.equal(g.view.w,1e8);
});

test('lifting one finger never starts component editing; both must be lifted',()=>{
 const f=fixture();f.fire('pointerdown',1);f.fire('pointerdown',2,200);f.fire('pointerup',2);
 const before={...f.view};f.fire('pointermove',1,300);assert.deepEqual(f.view,before);assert.deepEqual(f.calls,[]);
 f.fire('pointerup',1);f.fire('pointerdown',3);f.fire('pointerup',3);
 assert.deepEqual(f.calls.map(c=>Array.isArray(c)?c[0]:c),['end','down','up']);
});

test('single tap keeps its original target and executes only on release',()=>{
 const f=fixture(),target={pin:true};f.fire('pointerdown',1,100,100,{target});assert.deepEqual(f.calls,[]);
 f.fire('pointerup',1,102,102);assert.equal(f.calls[0][3],target);assert.deepEqual(f.calls.map(c=>c[0]),['down','up']);
});

test('one finger still drags components after the movement threshold',()=>{
 const f=fixture();f.fire('pointerdown',1);f.fire('pointermove',1,103);assert.deepEqual(f.calls,[]);
 f.fire('pointermove',1,110);f.fire('pointermove',1,120);f.fire('pointerup',1);
 assert.deepEqual(f.calls.map(c=>c[0]),['down','move','move','up']);assert.equal(f.calls[0][2],100);
});

test('second finger cancels an in-progress edit before navigating',()=>{
 const f=fixture();f.fire('pointerdown',1);f.fire('pointermove',1,120);f.fire('pointerdown',2,220);
 assert.equal(f.calls.at(-1),'cancel');f.fire('pointermove',2,240);f.fire('pointerup',1);f.fire('pointerup',2);
 assert.ok(!f.calls.some(c=>Array.isArray(c)&&c[0]==='up'));assert.equal(f.calls.at(-1),'end');
});

test('placement and wiring do not commit on a swipe or a two-finger gesture',()=>{
 const f=fixture({draggable:false});f.fire('pointerdown',1);f.fire('pointermove',1,130);f.fire('pointerup',1);assert.deepEqual(f.calls,[]);
 f.fire('pointerdown',2);f.fire('pointerdown',3,200);f.fire('pointerup',2);f.fire('pointerup',3);assert.deepEqual(f.calls,['end']);
 f.fire('pointerdown',4);f.fire('pointerup',4);assert.deepEqual(f.calls.slice(-2).map(c=>c[0]),['down','up']);
});

test('cancellation and lost capture cannot leave a stale drag',()=>{
 for(const type of ['pointercancel','lostpointercapture']){
  const f=fixture();f.fire('pointerdown',1);f.fire('pointermove',1,120);f.fire(type,1);
  assert.equal(f.calls.at(-1),'cancel');assert.equal(f.navigation.points.size,0);
  f.fire('pointermove',1,200);assert.equal(f.calls.at(-1),'cancel');
 }
 const f=fixture();f.fire('pointerdown',1);f.fire('pointercancel',1);assert.deepEqual(f.calls,[]);
});

test('transfer of implicit capture from a child does not cancel the SVG gesture',()=>{
 const f=fixture();f.fire('pointerdown',1);f.fire('lostpointercapture',1,100,100,{target:{child:true}});
 assert.equal(f.navigation.points.size,1);f.fire('pointerdown',2,200);f.fire('pointermove',2,220);assert.equal(f.calls.at(-1),'view');
});

test('three fingers and replacement of a finger rebase without jumps',()=>{
 const f=fixture();f.fire('pointerdown',1,100);f.fire('pointerdown',2,200);f.fire('pointermove',2,250);
 const before={...f.view};f.fire('pointerdown',3,300);assert.deepEqual(f.view,before);f.fire('pointerup',1);
 f.fire('pointermove',2,250);assert.deepEqual(f.view,before);f.fire('pointerup',2);f.fire('pointerup',3);assert.equal(f.calls.at(-1),'end');
});

test('mouse and pen events remain available to the existing editor',()=>{
 for(const pointerType of ['mouse','pen']){
  const f=fixture();const e=f.fire('pointerdown',1,100,100,{pointerType});assert.equal(e.prevented,undefined);assert.equal(e.stopped,undefined);assert.equal(f.navigation.points.size,0);
 }
});

test('one finger pans empty canvas without zooming or invoking editor actions',()=>{
 const f=fixture({pannable:true}),initial={...f.view};f.fire('pointerdown',1,100,100);f.fire('pointermove',1,103,100);assert.deepEqual(f.calls,[]);
 f.fire('pointermove',1,150,130);assert.equal(f.view.x,initial.x-100);assert.equal(f.view.y,initial.y-60);assert.equal(f.view.w,initial.w);assert.equal(f.view.h,initial.h);
 f.fire('pointerup',1);assert.equal(f.calls.at(-1),'end');assert.ok(!f.calls.some(c=>Array.isArray(c)));assert.equal(f.classes.has('panning'),false);
});

test('a background tap still selects, whereas a swipe during wiring or placement only pans',()=>{
 const f=fixture({pannable:true,draggable:false});f.fire('pointerdown',1);f.fire('pointerup',1);assert.deepEqual(f.calls.map(c=>c[0]),['down','up']);
 f.calls.length=0;f.fire('pointerdown',2);f.fire('pointermove',2,150);f.fire('pointerup',2);assert.deepEqual(f.calls,['view','end']);
});

test('joining a second finger during one-finger pan does not jump or cancel an edit',()=>{
 const f=fixture({pannable:true});f.fire('pointerdown',1,100);f.fire('pointermove',1,150);const before={...f.view};
 f.fire('pointerdown',2,250);assert.deepEqual(f.view,before);f.fire('pointermove',1,150);assert.deepEqual(f.view,before);assert.ok(!f.calls.includes('cancel'));
 f.fire('pointerup',2);f.fire('pointerup',1);assert.equal(f.calls.at(-1),'end');
});

test('small separation jitter during a two-finger pan leaves zoom unchanged',()=>{
 const f=fixture();f.fire('pointerdown',1,100,100);f.fire('pointerdown',2,200,100);
 f.fire('pointermove',1,110,103);f.fire('pointermove',2,214,105);assert.equal(f.view.w,1000);assert.equal(f.view.h,600);
 f.fire('pointermove',1,125,110);f.fire('pointermove',2,230,113);assert.equal(f.view.w,1000);
 f.fire('pointermove',2,270,113);assert.ok(f.view.w<1000);
});

test('pointer updates share one animation frame so a parallel swipe cannot pulse the zoom',()=>{
 const f=fixture({batched:true});f.fire('pointerdown',1,100,100);f.fire('pointerdown',2,200,100);
 f.fire('pointermove',1,150,130);f.fire('pointermove',2,250,130);assert.deepEqual(f.calls,[]);f.frame();
 assert.deepEqual(f.calls,['view']);assert.equal(f.view.w,1000);assert.equal(f.view.x,0);assert.equal(f.view.y,140);
 f.fire('pointermove',1,180,130);f.fire('pointermove',2,280,130);f.fire('pointerup',1);assert.equal(f.view.x,-60);assert.equal(f.view.w,1000);
 const before={...f.view};f.frame();assert.deepEqual(f.view,before);f.fire('pointerup',2);assert.equal(f.calls.at(-1),'end');
});

test('cancelled one-finger pan flushes the last frame and releases navigation',()=>{
 const f=fixture({pannable:true,batched:true});f.fire('pointerdown',1);f.fire('pointermove',1,150);f.fire('pointercancel',1);
 assert.equal(f.view.x,0);assert.equal(f.calls.at(-1),'end');assert.equal(f.navigation.points.size,0);f.frame();assert.equal(f.calls.at(-1),'end');
 f.fire('pointerdown',2);f.fire('pointerup',2);assert.equal(f.calls.at(-1)[0],'up');
});
