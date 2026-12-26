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
// Moving hundreds of paths of the schematic makes the browser style and paint the whole of it in every frame. While they
// move, the dots go on a sheet of their own over the schematic, and only that sheet is painted again.
export class DotSheet{
 constructor(canvas){this.canvas=canvas;this.pen=canvas.getContext('2d');this.width=this.height=0;this.view=null;this.covers=null;}
 resize(width=this.width,height=this.height){
  const ratio=globalThis.devicePixelRatio||1,w=Math.round(width*ratio),h=Math.round(height*ratio);this.width=width;this.height=height;this.ratio=ratio;
  if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;}
 }
 /** Follows the size of its place and the colours of the page. `changed` draws it again. */
 follow(place,changed){
  const colour=()=>{this.color=getComputedStyle(this.canvas).color;};colour();this.resize(place.clientWidth,place.clientHeight);
  new ResizeObserver(()=>{this.resize(place.clientWidth,place.clientHeight);changed();}).observe(place);
  new MutationObserver(()=>{colour();changed();}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
 }
 clear(){this.pen.setTransform(1,0,0,1,0,0);this.pen.clearRect(0,0,this.canvas.width,this.canvas.height);}
 /** The dots of each segment, at the places where its line of dashes would have them. */
 draw(nodes){
  this.clear();const {pen,view,width,height,ratio,covers}=this;if(!view||!width||!height)return;
  // The same fit as the schematic: whole, and centred in what is left over.
  const scale=Math.min(width/view.w,height/view.h),left=view.x-(width/scale-view.w)/2,top=view.y-(height/scale-view.h)/2,right=left+width/scale,bottom=top+height/scale,k=scale*ratio;
  pen.setTransform(k,0,0,k,-left*k,-top*k);pen.fillStyle=this.color;pen.beginPath();
  for(const {from,to,phase,spacing,stroke}of nodes){
   const r=stroke/2;if(Math.max(from.x,to.x)<left-r||Math.min(from.x,to.x)>right+r||Math.max(from.y,to.y)<top-r||Math.min(from.y,to.y)>bottom+r)continue;
   const length=Math.hypot(to.x-from.x,to.y-from.y),ux=(to.x-from.x)/length,uy=(to.y-from.y)/length;
   for(let s=((-phase%spacing)+spacing)%spacing;s<=length;s+=spacing){const x=from.x+ux*s,y=from.y+uy*s;pen.moveTo(x+r,y);pen.arc(x,y,r,0,2*Math.PI);}
  }
  pen.fill();if(!covers)return;
  // Terminals, joints and labels are over the wires, and so over their dots.
  pen.globalCompositeOperation='destination-out';pen.fillStyle='#000';pen.beginPath();
  for(const {x,y,r}of covers.points){if(x<left-r||x>right+r||y<top-r||y>bottom+r)continue;pen.moveTo(x+r,y);pen.arc(x,y,r,0,2*Math.PI);}
  pen.fill();pen.globalAlpha=covers.opacity;for(const {x,y,w,h}of covers.labels)if(x<right&&x+w>left&&y<bottom&&y+h>top)pen.fillRect(x,y,w,h);
  pen.globalAlpha=1;pen.globalCompositeOperation='source-over';
 }
}
export class CurrentFlowView{
 constructor(layer,{sheet=null,clock=globalThis,document=globalThis.document,media=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')}={}){
  this.layer=layer;this.sheet=sheet;this.clock=clock;this.document=document;this.media=media;this.nodes=new Map();this.frame=null;this.last=null;this.enabled=true;this.paused=false;this.moving=false;
  document?.addEventListener('visibilitychange',()=>this.schedule());media?.addEventListener('change',()=>this.schedule());
 }
 update(project,readings,{enabled=true,paused=false,direction='conventional',scale=1,covers=null}={}){
  if(this.sheet){this.sheet.covers=covers;this.sheet.resize();this.sheet.canvas.style?.setProperty('--dot-scale',String(scale));}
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
    arrow.setAttribute('class','current-arrow');this.layer.append(path,arrow);node={path,arrow,phase:0,from,to};this.nodes.set(key,node);
   }
   const scaleChanged=node.scale!==metrics.scale,directionChanged=node.direction!==Math.sign(current);
   if(scaleChanged){if(node.spacing)node.phase=node.phase/node.spacing*metrics.spacing;node.spacing=metrics.spacing;node.stroke=metrics.stroke;node.path.setAttribute('stroke-width',String(metrics.stroke));node.path.setAttribute('stroke-dasharray',`0 ${metrics.spacing}`);node.path.setAttribute('stroke-dashoffset',String(node.phase));}
   node.speed=flowSpeed(current,this.reference)*Math.sign(current)/metrics.scale;
   if(node.current!==current){node.current=current;node.path.dataset.current=String(current);node.path.dataset.wire=id;}
   if(!scaleChanged&&!directionChanged)continue;
   node.scale=metrics.scale;node.direction=Math.sign(current);
   const dx=to.x-from.x,dy=to.y-from.y,length=Math.hypot(dx,dy),ux=dx/length*Math.sign(current),uy=dy/length*Math.sign(current),mx=(from.x+to.x)/2,my=(from.y+to.y)/2;
   const size=metrics.arrow;node.arrow.setAttribute('d',`M${mx-size*ux-.75*size*uy} ${my-size*uy+.75*size*ux}L${mx+.75*size*ux} ${my+.75*size*uy}L${mx-size*ux+.75*size*uy} ${my-size*uy-.75*size*ux}`);
  }
  for(const [key,node]of this.nodes)if(!next.has(key)){node.path.remove();node.arrow.remove();this.nodes.delete(key);}
  this.rest=this.nodes.size>400?66:this.nodes.size>150?40:0;this.layer.classList.toggle('flow-many',this.nodes.size>150);this.sheet?.canvas.classList.toggle('flow-many',this.nodes.size>150);
  this.schedule();this.paint();
 }
 /** Where the schematic is looked at. The dots go along with it in the same frame. */
 look(view){if(this.sheet){this.sheet.view=view;this.paint();}}
 paint(){if(this.sheet&&this.moving)this.sheet.draw(this.nodes.values());}
 /** Takes the dots to the sheet, or back to the schematic where they were. */
 move(moving){
  if(!this.sheet||this.moving===moving)return;this.moving=moving;this.layer.classList.toggle('flow-on-sheet',moving);if(moving)return;
  this.sheet.clear();for(const node of this.nodes.values())node.path.setAttribute('stroke-dashoffset',String(node.phase));
 }
 schedule(){
  const animate=this.enabled&&!this.paused&&!this.document?.hidden&&!this.media?.matches&&this.nodes.size>0;
  this.layer.classList.toggle('flow-still',!animate);this.move(animate);
  if(!animate){if(this.frame!==null)this.clock.cancelAnimationFrame(this.frame);this.frame=null;this.last=null;return;}
  if(this.frame!==null)return;
  this.frame=this.clock.requestAnimationFrame(time=>{
   this.frame=null;
   // Each frame draws the whole layer again. With hundreds of wires, a few less per second look the same.
   if(this.last!==null&&time-this.last<this.rest-4){this.schedule();return;}
   const elapsed=this.last===null?0:Math.max(0,Math.min(.1,(time-this.last)/1000));this.last=time;
   for(const node of this.nodes.values()){node.phase=(node.phase-node.speed*elapsed)%node.spacing;if(!this.moving)node.path.setAttribute('stroke-dashoffset',String(node.phase));}
   this.paint();
   this.schedule();
  });
 }
}
