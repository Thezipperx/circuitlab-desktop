// Canvas renderer. Geometry is turned into one Path2D per layer and stroke width,
// so panning and zooming only replay a few paths whatever the size of the board.
import {padRings,holeShape,trackPoints,graphicPoints,fpPoint,onLayer,isThrough,padCenter} from './geometry.mjs';
import {zoneFills} from './model.mjs';
import {textStrokes,readableAngle} from './strokefont.mjs';

export const layerColors={
 'F.Cu':'#c83434','B.Cu':'#4d7fc4','In1.Cu':'#7fc87f','In2.Cu':'#ce7d2c','In3.Cu':'#4fcbcb','In4.Cu':'#db6287','In5.Cu':'#a9c34d','In6.Cu':'#9a6ee0',
 'F.SilkS':'#f2eda1','B.SilkS':'#e8b2a7','F.Mask':'#d864ff','B.Mask':'#02ffee','F.Paste':'#b4a0a0','B.Paste':'#00c2c2','F.Adhes':'#845cc4','B.Adhes':'#0030c4',
 'F.Fab':'#afafaf','B.Fab':'#6a64db','F.CrtYd':'#ff26e2','B.CrtYd':'#26e9ff','Edge.Cuts':'#d0d2cd','Margin':'#ff26e2','Dwgs.User':'#c2c2c2','Cmts.User':'#5994dc','Eco1.User':'#b4dbd2','Eco2.User':'#d8c852',
};
export const colorOf=name=>layerColors[name]||'#9aa5ae';
const BACKGROUND="#101214",PAD_GOLD="#d3a93a",HOLE="#101214",VIA='#c9c9c9';

const ringInto=(path,ring)=>{path.moveTo(ring[0].x,ring[0].y);for(let i=1;i<ring.length;i++)path.lineTo(ring[i].x,ring[i].y);path.closePath();};
const lineInto=(path,pts,closed=false)=>{path.moveTo(pts[0].x,pts[0].y);for(let i=1;i<pts.length;i++)path.lineTo(pts[i].x,pts[i].y);if(closed)path.closePath();};
const circleInto=(path,x,y,r)=>{path.moveTo(x+r,y);path.arc(x,y,r,0,Math.PI*2);};

function holeInto(path,pad){
 const shape=holeShape(pad);
 if(!shape)return;
 if(shape.pts.length===1)circleInto(path,shape.pts[0].x,shape.pts[0].y,shape.r);
 else{const [a,b]=shape.pts,angle=Math.atan2(b.y-a.y,b.x-a.x);path.moveTo(a.x+shape.r*Math.cos(angle+Math.PI/2),a.y+shape.r*Math.sin(angle+Math.PI/2));path.arc(a.x,a.y,shape.r,angle+Math.PI/2,angle+Math.PI*1.5);path.arc(b.x,b.y,shape.r,angle-Math.PI/2,angle+Math.PI/2);path.closePath();}
}
export function fpTextStrokes(fp,t){
 const value=t.text.replace(/\$\{REFERENCE\}/g,fp.ref).replace(/\$\{VALUE\}/g,fp.value);
 const p=fpPoint(fp,t.x,t.y);
 return textStrokes(value,{x:p.x,y:p.y,angle:readableAngle(t.angle),height:t.height,width:t.width,justify:t.justify,mirror:t.mirror});
}
export function boardTextStrokes(t){return textStrokes(t.text,{x:t.x,y:t.y,angle:t.angle,height:t.height,width:t.width,justify:t.justify,mirror:t.mirror});}

class LayerCache{
 constructor(){this.strokes=new Map();this.fill=new Path2D();this.pads=new Path2D();this.zones=new Path2D();this.hasFill=false;this.hasPads=false;this.hasZones=false;}
 stroke(width){const key=Math.round(width*1000);let p=this.strokes.get(key);if(!p){p=new Path2D();this.strokes.set(key,p);}return p;}
}

export class BoardView{
 constructor(canvas,overlay){
  this.canvas=canvas;this.overlay=overlay;this.ctx=canvas.getContext('2d',{alpha:false});this.octx=overlay.getContext('2d');
  this.view={x:90,y:90,scale:8,flip:false};this.dpr=1;this.board=null;this.layers=new Map();this.dirty=true;this.visible=new Set();this.active='F.Cu';this.netFocus=null;this.contrast=false;this.showZones=true;this.showRatsnest=true;this.gridStep=.635;this.showGrid=true;this.drawOverlay=()=>{};this.frame=0;
 }
 setBoard(board){this.board=board;this.dirty=true;this.request();}
 invalidate(){this.dirty=true;this.request();}
 request(){if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.paint();});}
 resize(){
  const box=this.canvas.parentElement.getBoundingClientRect(),dpr=window.devicePixelRatio||1;
  const w=Math.max(1,Math.round(box.width*dpr)),h=Math.max(1,Math.round(box.height*dpr));
  for(const c of [this.canvas,this.overlay]){if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;}
  this.dpr=dpr;this.w=box.width;this.h=box.height;this.request();
 }
 toWorld(px,py){const v=this.view;return {x:v.flip?v.x+(this.w-px)/v.scale:v.x+px/v.scale,y:v.y+py/v.scale};}
 toScreen(x,y){const v=this.view;return {x:v.flip?this.w-(x-v.x)*v.scale:(x-v.x)*v.scale,y:(y-v.y)*v.scale};}
 zoomAt(px,py,factor){
  const before=this.toWorld(px,py),v=this.view;
  v.scale=Math.max(.5,Math.min(800,v.scale*factor));
  const after=this.toWorld(px,py);
  v.x+=before.x-after.x;v.y+=before.y-after.y;this.request();
 }
 pan(dx,dy){const v=this.view;v.x+=(v.flip?dx:-dx)/v.scale;v.y-=dy/v.scale;this.request();}
 fit(b,margin=.08){
  if(!b||!Number.isFinite(b.minX))return;
  const w=Math.max(b.maxX-b.minX,1),h=Math.max(b.maxY-b.minY,1),v=this.view;
  v.scale=Math.max(.5,Math.min(800,Math.min(this.w/(w*(1+2*margin)),this.h/(h*(1+2*margin)))));
  v.x=(b.minX+b.maxX)/2-this.w/v.scale/2;v.y=(b.minY+b.maxY)/2-this.h/v.scale/2;this.request();
 }
 layer(name){let l=this.layers.get(name);if(!l){l=new LayerCache();this.layers.set(name,l);}return l;}
 addDrawing(g,fp){
  if(g.kind==='text')return;
  const {pts,closed}=graphicPoints(g,fp);
  if(pts.length<2)return;
  const l=this.layer(g.layer);
  if(closed&&g.fill){ringInto(l.fill,pts);l.hasFill=true;}
  if(g.width>0||!g.fill)lineInto(l.stroke(g.width||.05),pts,closed);
 }
 rebuild(){
  const board=this.board;
  this.layers=new Map();this.through=new Path2D();this.holes=new Path2D();this.vias=new Path2D();this.viaHoles=new Path2D();this.zoneOutlines=new Map();
  if(!board)return;
  for(const fp of board.footprints){
   for(const g of fp.graphics)this.addDrawing(g,fp);
   for(const t of fp.texts){if(t.hidden)continue;const p=this.layer(t.layer).stroke(t.thickness);for(const run of fpTextStrokes(fp,t))lineInto(p,run);}
   for(const pad of fp.pads){
    const rings=padRings(pad);
    if(pad.type==='np_thru_hole'){holeInto(this.holes,pad);continue;}
    if(isThrough(pad)){for(const ring of rings)ringInto(this.through,ring);holeInto(this.holes,pad);}
    for(const name of pad.layers){
     if(name.startsWith('*.')||name==='F&B.Cu'){
      if(isThrough(pad)&&name==='*.Cu')continue;
      const list=name==='F&B.Cu'?['F.Cu','B.Cu']:['F','B'].map(side=>side+name.slice(1));
      for(const n of list){const l=this.layer(n);for(const ring of rings)ringInto(l.pads,ring);l.hasPads=true;}
     }else{const l=this.layer(name);for(const ring of rings)ringInto(l.pads,ring);l.hasPads=true;}
    }
   }
  }
  for(const g of board.drawings){
   if(g.kind==='text'){const p=this.layer(g.layer).stroke(g.thickness);for(const run of boardTextStrokes(g))lineInto(p,run);}
   else this.addDrawing(g,null);
  }
  for(const t of board.tracks){
   if(t.kind==='via'){circleInto(this.vias,t.x,t.y,t.size/2);circleInto(this.viaHoles,t.x,t.y,t.drill/2);continue;}
   lineInto(this.layer(t.layer).stroke(t.width),trackPoints(t));
  }
  for(const zone of board.zones){
   for(const fill of zoneFills(zone)){if(fill.points.length>2){const l=this.layer(fill.layer);ringInto(l.zones,fill.points);l.hasZones=true;}}
   for(const name of zone.layers){if(!zone.outline.length)continue;let p=this.zoneOutlines.get(name);if(!p){p=new Path2D();this.zoneOutlines.set(name,p);}lineInto(p,zone.outline,true);}
  }
 }
 drawLayer(ctx,name,alpha){
  const l=this.layers.get(name);
  const outline=this.zoneOutlines?.get(name);
  if(!l&&!outline)return;
  const color=colorOf(name);
  ctx.fillStyle=ctx.strokeStyle=color;
  const mask=name.endsWith('.Mask')||name.endsWith('.Paste');
  ctx.globalAlpha=(mask?.35:1)*alpha;
  if(l){
   if(l.hasZones&&this.showZones){ctx.globalAlpha=alpha*.62;ctx.fill(l.zones);ctx.globalAlpha=(mask?.35:1)*alpha;}
   if(l.hasFill)ctx.fill(l.fill);
   for(const [width,path]of l.strokes){ctx.lineWidth=width/1000;ctx.stroke(path);}
   if(l.hasPads)ctx.fill(l.pads);
  }
  if(outline){ctx.globalAlpha=.55*alpha;ctx.lineWidth=1.2/this.view.scale;ctx.setLineDash([5/this.view.scale,4/this.view.scale]);ctx.stroke(outline);ctx.setLineDash([]);}
  ctx.globalAlpha=1;
 }
 order(){
  const names=this.board?.layers.map(l=>l.name)??[];
  const copper=names.filter(n=>n.endsWith('.Cu')).reverse(),rest=names.filter(n=>!n.endsWith('.Cu')&&n!=='Edge.Cuts');
  const low=copper.filter(n=>n!==this.active);
  if(copper.includes(this.active))low.push(this.active);
  const tech=rest.filter(n=>n.startsWith('B.')).concat(rest.filter(n=>!n.startsWith('B.')));
  const activeTech=!copper.includes(this.active)&&this.active!=='Edge.Cuts';
  return {low,tech:activeTech?[...tech.filter(n=>n!==this.active),this.active]:tech};
 }
 apply(ctx){
  const v=this.view,s=v.scale*this.dpr;
  if(v.flip)ctx.setTransform(-s,0,0,s,this.w*this.dpr+v.x*s,-v.y*s);
  else ctx.setTransform(s,0,0,s,-v.x*s,-v.y*s);
 }
 drawGrid(ctx){
  const v=this.view;
  if(!this.showGrid)return;
  let step=this.gridStep;
  while(step*v.scale<9)step*=2;
  const a=this.toWorld(0,0),b=this.toWorld(this.w,this.h),x0=Math.floor(Math.min(a.x,b.x)/step)*step,x1=Math.max(a.x,b.x),y0=Math.floor(a.y/step)*step,y1=b.y;
  ctx.fillStyle='#37424c';
  const size=1.2/v.scale;
  for(let x=x0;x<=x1;x+=step)for(let y=y0;y<=y1;y+=step)ctx.fillRect(x-size/2,y-size/2,size,size);
 }
 paint(){
  if(this.dirty){this.rebuild();this.dirty=false;}
  const ctx=this.ctx;
  ctx.setTransform(1,0,0,1,0,0);
  ctx.fillStyle=BACKGROUND;ctx.fillRect(0,0,this.canvas.width,this.canvas.height);
  if(this.board){
   this.apply(ctx);
   this.drawGrid(ctx);
   ctx.lineCap='round';ctx.lineJoin='round';
   const focus=this.netFocus?.path;
   const dim=focus?.45:1;
   const {low,tech}=this.order();
   for(const name of low){
    if(!this.visible.has(name))continue;
    this.drawLayer(ctx,name,(this.contrast&&name!==this.active?.28:1)*dim);
   }
   if(this.visible.has('pads')){
    ctx.globalAlpha=dim;ctx.fillStyle=PAD_GOLD;ctx.fill(this.through);ctx.fillStyle=HOLE;ctx.globalAlpha=1;
   }
   if(this.visible.has('vias')){
    ctx.globalAlpha=dim;ctx.fillStyle=VIA;ctx.fill(this.vias);ctx.globalAlpha=1;ctx.fillStyle=HOLE;ctx.fill(this.viaHoles);
   }
   if(this.visible.has('pads')){ctx.fillStyle='#2b3640';ctx.fill(this.holes);ctx.strokeStyle='#607080';ctx.lineWidth=.8/this.view.scale;ctx.stroke(this.holes);}
   if(focus){
    ctx.fillStyle='#ffffff';ctx.strokeStyle='#ffffff';ctx.globalAlpha=.92;
    ctx.fill(focus.fill);for(const [width,path]of focus.strokes){ctx.lineWidth=width/1000;ctx.stroke(path);}
    ctx.globalAlpha=1;
   }
   for(const name of tech){if(this.visible.has(name))this.drawLayer(ctx,name,this.contrast&&name!==this.active?.25:.95);}
   if(this.visible.has('Edge.Cuts'))this.drawLayer(ctx,'Edge.Cuts',1);
  }
  this.paintOverlay();
 }
 paintOverlay(){
  const ctx=this.octx;
  ctx.setTransform(1,0,0,1,0,0);
  ctx.clearRect(0,0,this.overlay.width,this.overlay.height);
  if(!this.board)return;
  this.apply(ctx);
  ctx.lineCap='round';ctx.lineJoin='round';
  this.drawOverlay(ctx,this);
 }
 // Paths used to outline a set of items or a whole net.
 itemPath(items){
  const fill=new Path2D(),strokes=new Map();
  const stroke=width=>{const key=Math.round(width*1000);let p=strokes.get(key);if(!p){p=new Path2D();strokes.set(key,p);}return p;};
  for(const item of items){
   if(item.kind==='via')circleInto(fill,item.x,item.y,item.size/2);
   else if(item.kind==='segment'||item.kind==='arc')lineInto(stroke(item.width),trackPoints(item));
   else if(item.kind==='pad'||item.shape&&item.w){for(const ring of padRings(item.pad||item))ringInto(fill,ring);}
  }
  return {fill,strokes};
 }
 setNetFocus(name){
  if(!name||!this.board){this.netFocus=null;this.request();return;}
  const items=[];
  for(const t of this.board.tracks)if(t.net===name)items.push(t);
  for(const fp of this.board.footprints)for(const pad of fp.pads)if(pad.net===name)items.push(pad);
  this.netFocus={name,path:this.itemPath(items)};this.request();
 }
}
export {padCenter,onLayer};
