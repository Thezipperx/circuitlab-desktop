import {zoomView} from './view-navigation.mjs';

const pair=points=>{
 const [a,b]=points;
 return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,distance:Math.hypot(a.x-b.x,a.y-b.y)};
};

// Keep the point between the fingers anchored while translating and scaling.
export function touchView(start,points,{zoom=true}={}){
 const current=pair(points);
 const factor=zoom&&start.pair.distance&&current.distance?start.pair.distance/current.distance:1;
 const next=zoomView(start.view,factor,start.anchor);
 const ratio=next.w/start.view.w;
 next.x-=(current.x-start.pair.x)*start.units.x*ratio;
 next.y-=(current.y-start.pair.y)*start.units.y*ratio;
 return next;
}

export class TouchNavigation{
 constructor(element,{getView,setView,screenToWorld,canDrag,canPan=()=>false,down,move,up,cancel,onNavigateEnd=()=>{},scheduleFrame=fn=>globalThis.requestAnimationFrame?requestAnimationFrame(fn):fn()}){
  this.element=element;this.callbacks={getView,setView,screenToWorld,canDrag,canPan,down,move,up,cancel,onNavigateEnd,scheduleFrame};
  this.points=new Map();this.pending=null;this.editing=false;this.navigating=false;this.start=null;
  this.framePending=false;this.frameVersion=0;
  for(const type of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture']){
   element.addEventListener(type,event=>this.handle(type,event),{capture:true,passive:false});
  }
 }
 singleStart(event){
  const world=this.callbacks.screenToWorld,anchor=world(event);
  return {kind:'single',view:{...this.callbacks.getView()},point:{x:event.clientX,y:event.clientY},units:{
   x:world({clientX:event.clientX+1,clientY:event.clientY}).x-anchor.x,
   y:world({clientX:event.clientX,clientY:event.clientY+1}).y-anchor.y
  }};
 }
 queueView(){
  if(this.framePending)return;
  this.framePending=true;const version=++this.frameVersion;
  this.callbacks.scheduleFrame(()=>{if(version===this.frameVersion)this.flushView();});
 }
 flushView(){
  if(!this.framePending)return;
  this.framePending=false;this.frameVersion++;
  if(!this.navigating||!this.start)return;
  const points=[...this.points.values()],s=this.start;
  if(s.kind==='single'){
   if(points.length!==1)return;
   this.callbacks.setView({...s.view,x:s.view.x-(points[0].x-s.point.x)*s.units.x,y:s.view.y-(points[0].y-s.point.y)*s.units.y});
  }else if(points.length>=2){
   const distance=pair(points).distance;
   if(Math.abs(distance-s.pair.distance)>=Math.max(12,s.pair.distance*.08))s.pinching=true;
   this.callbacks.setView(touchView(s,points,{zoom:s.pinching}));
  }
 }
 rebase(){
  if(this.points.size<2){this.start=null;return;}
  const p=pair([...this.points.values()]),world=this.callbacks.screenToWorld;
  const anchor=world({clientX:p.x,clientY:p.y});
  this.start={kind:'pair',pinching:false,view:{...this.callbacks.getView()},pair:p,anchor,units:{
   x:world({clientX:p.x+1,clientY:p.y}).x-anchor.x,
   y:world({clientX:p.x,clientY:p.y+1}).y-anchor.y
  }};
 }
 handle(type,event){
  if(event.pointerType!=='touch'||(type!=='pointerdown'&&!this.points.has(event.pointerId)))return;
  if(type==='lostpointercapture'&&(event.target!==this.element||this.element.hasPointerCapture?.(event.pointerId)))return;
  if(type==='pointerdown'&&event.button!==0)return;
  event.preventDefault();event.stopImmediatePropagation();
  const c=this.callbacks;
  if(type==='pointerdown'){
   this.flushView();
   this.points.set(event.pointerId,{x:event.clientX,y:event.clientY});
   this.element.setPointerCapture(event.pointerId);
   if(this.points.size===1&&!this.navigating)this.pending={event,draggable:c.canDrag(event),pannable:c.canPan(event),panStart:this.singleStart(event),moved:false};
   if(this.points.size>=2){
    if(this.editing)c.cancel();
    this.editing=false;this.pending=null;this.navigating=true;
    this.element.classList.add('panning');this.rebase();
   }
   return;
  }
  if(type==='pointermove'){
   this.points.set(event.pointerId,{x:event.clientX,y:event.clientY});
   if(this.navigating){if(this.start)this.queueView();return;}
   if(this.pending&&Math.hypot(event.clientX-this.pending.event.clientX,event.clientY-this.pending.event.clientY)>6){
    this.pending.moved=true;
    if(this.pending.pannable){this.start=this.pending.panStart;this.pending=null;this.navigating=true;this.element.classList.add('panning');this.queueView();return;}
    if(this.pending.draggable){c.down(this.pending.event);this.editing=true;this.pending=null;}
   }
   if(this.editing)c.move(event);
   return;
  }
  if(!this.navigating){
   if(type==='pointerup'){
    if(this.pending&&!this.pending.moved)c.down(this.pending.event);
    if(this.editing||this.pending&&!this.pending.moved)c.up(event);
   }else if(this.editing)c.cancel();
   this.pending=null;this.editing=false;
  }
  this.flushView();this.points.delete(event.pointerId);
  if(this.navigating){
   if(this.points.size)this.rebase();
   else{this.navigating=false;this.start=null;this.element.classList.remove('panning');c.onNavigateEnd();}
  }
 }
}
