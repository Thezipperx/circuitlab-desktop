import {wireFlows} from './wire-current.mjs';

// Speed communicates relative intensity; it is not charge-carrier velocity.
export function flowSpeed(current,reference=.01){return Number.isFinite(current)&&reference>0?Math.min(100,90*Math.abs(current)/reference):0;}
// Screen size always exceeds the wire width, including when the camera zooms in.
export function flowMetrics(scale=1){
 scale=Number.isFinite(scale)&&scale>0?scale:1;
 const diameter=Math.max(4.5,Math.min(18,4*scale+2),2*scale+2.5),spacing=Math.max(24,diameter*3);
 return {diameter,stroke:diameter/scale,spacing:spacing/scale,arrow:Math.max(4,Math.min(7,4*scale))/scale,scale};
}
export function flowSegments(project,readings,direction='conventional',reference=.01){
 if(!readings)return [];
 const segments=[],sign=direction==='electrons'?-1:1;
 for(const segment of wireFlows(project,readings,{aggregate:true}))if(Number.isFinite(segment.current)&&Math.abs(segment.current)>1e-12)segments.push({...segment,current:segment.current*sign,speed:flowSpeed(segment.current,reference)});
 return segments;
}
export class CurrentFlowView{
 constructor(layer,{clock=globalThis,document=globalThis.document,media=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')}={}){
  this.layer=layer;this.clock=clock;this.document=document;this.media=media;this.nodes=new Map();this.frame=null;this.last=null;this.enabled=true;this.paused=false;
  document?.addEventListener('visibilitychange',()=>this.schedule());media?.addEventListener('change',()=>this.schedule());
 }
 update(project,readings,{enabled=true,paused=false,direction='conventional',scale=1}={}){
  this.enabled=enabled;this.paused=paused;const next=new Set(),metrics=flowMetrics(scale);
  if(!readings||this.project!==project){this.reference=0;this.project=project;}
  // The preference also removes the graph/current computation from live frames.
  const segments=enabled?flowSegments(project,readings,direction):[];
  this.reference=this.reference||0;for(const segment of segments)this.reference=Math.max(this.reference,Math.abs(segment.current));
  for(const segment of segments){
   const {id,from,to,current}=segment,key=JSON.stringify([id,from.x,from.y,to.x,to.y]);next.add(key);
   let node=this.nodes.get(key);
   if(!node){
    const path=this.document.createElementNS('http://www.w3.org/2000/svg','path'),arrow=this.document.createElementNS('http://www.w3.org/2000/svg','path');
    path.setAttribute('class','current-dots');path.setAttribute('d',`M${from.x} ${from.y}L${to.x} ${to.y}`);
    arrow.setAttribute('class','current-arrow');this.layer.append(path,arrow);node={path,arrow,phase:0};this.nodes.set(key,node);
   }
   const scaleChanged=node.scale!==metrics.scale,directionChanged=node.direction!==Math.sign(current);
   if(scaleChanged){if(node.spacing)node.phase=node.phase/node.spacing*metrics.spacing;node.spacing=metrics.spacing;node.path.setAttribute('stroke-width',String(metrics.stroke));node.path.setAttribute('stroke-dasharray',`0 ${metrics.spacing}`);node.path.setAttribute('stroke-dashoffset',String(node.phase));}
   node.speed=flowSpeed(current,this.reference)*Math.sign(current)/metrics.scale;
   if(node.current!==current){node.current=current;node.path.dataset.current=String(current);node.path.dataset.wire=id;}
   if(!scaleChanged&&!directionChanged)continue;
   node.scale=metrics.scale;node.direction=Math.sign(current);
   const dx=to.x-from.x,dy=to.y-from.y,length=Math.hypot(dx,dy),ux=dx/length*Math.sign(current),uy=dy/length*Math.sign(current),mx=(from.x+to.x)/2,my=(from.y+to.y)/2;
   const size=metrics.arrow;node.arrow.setAttribute('d',`M${mx-size*ux-.75*size*uy} ${my-size*uy+.75*size*ux}L${mx+.75*size*ux} ${my+.75*size*uy}L${mx-size*ux+.75*size*uy} ${my-size*uy-.75*size*ux}`);
  }
  for(const [key,node]of this.nodes)if(!next.has(key)){node.path.remove();node.arrow.remove();this.nodes.delete(key);}
  this.rest=this.nodes.size>400?66:this.nodes.size>150?40:0;this.layer.classList.toggle('flow-many',this.nodes.size>150);
  this.schedule();
 }
 schedule(){
  const animate=this.enabled&&!this.paused&&!this.document?.hidden&&!this.media?.matches&&this.nodes.size>0;
  this.layer.classList.toggle('flow-still',!animate);
  if(!animate){if(this.frame!==null)this.clock.cancelAnimationFrame(this.frame);this.frame=null;this.last=null;return;}
  if(this.frame!==null)return;
  this.frame=this.clock.requestAnimationFrame(time=>{
   this.frame=null;
   // Each frame draws the whole layer again. With hundreds of wires, a few less per second look the same.
   if(this.last!==null&&time-this.last<this.rest-4){this.schedule();return;}
   const elapsed=this.last===null?0:Math.max(0,Math.min(.1,(time-this.last)/1000));this.last=time;
   for(const node of this.nodes.values()){node.phase=(node.phase-node.speed*elapsed)%node.spacing;node.path.setAttribute('stroke-dashoffset',String(node.phase));}
   this.schedule();
  });
 }
}
