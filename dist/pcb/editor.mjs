// Interactive board editing: tools, selection, routing and undo. Works on the board
// model through whole-item replacement, so a snapshot for undo is just five arrays.
import {placeFootprint,flipFootprint,setFootprintField,setFieldStyle,setPadProperties,setAttr,makeSegment,makeVia,makeGraphic,makeText,makeZone,makeKeepout,readTrack,readZone,readGraphic,readFootprint,rotatePoint,normalizeAngle,zoneFills,netCode} from './model.mjs';
import {quote,number,find,replace} from './sexpr.mjs';
import {padRings,padCenter,padShapes,trackShape,viaShape,shapeDistance,shapeBounds,distanceToPoint,SpatialGrid,onLayer,graphicPoints,isThrough,pointSegment} from './geometry.mjs';
import {analyzeConnectivity,copperItems,copperLayers,connectedTracks} from './connectivity.mjs';
import {classOf,clearanceBetween} from './rules.mjs';
import {colorOf} from './render.mjs';
import {pointInRing} from './polygon.mjs';
import {fillAllZones,clearFills} from './zones.mjs';
import {instantiate} from './footprints.mjs';

const HISTORY=100;
export const grids=[.05,.1,.127,.25,.5,.635,1,1.27,2.54,5.08];
const near=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
// An arc from its center, a start that sets the radius and a point that sets where it ends.
// It takes the short way round, so a rounded corner is three clicks on the grid.
export function arcFrom(c,s,e){
 const r=near(c,s);
 if(r<1e-6||near(c,e)<1e-6)return null;
 const start=Math.atan2(s.y-c.y,s.x-c.x);
 let sweep=Math.atan2(e.y-c.y,e.x-c.x)-start;
 while(sweep<=-Math.PI)sweep+=2*Math.PI;
 while(sweep>Math.PI)sweep-=2*Math.PI;
 if(Math.abs(sweep)<1e-6)return null;
 const at=a=>({x:Math.round((c.x+r*Math.cos(a))*1e6)/1e6,y:Math.round((c.y+r*Math.sin(a))*1e6)/1e6});
 return {a:s,m:at(start+sweep/2),b:at(start+sweep),r,start,sweep};
}

export class BoardEditor{
 constructor({view,rules,notify=()=>{},changed=()=>{},selected=()=>{},status=()=>{},edit=()=>{},menu=()=>{},prompt=async()=>null,toolChanged=()=>{}}){
  Object.assign(this,{view,rules,notify,changed,selected,status,edit,menu,prompt,toolChanged});
  this.board=null;this.tool='select';this.layer='F.Cu';this.selection=new Set();this.undoStack=[];this.redoStack=[];this.grid=.635;this.cursor={x:0,y:0};this.snapped={x:0,y:0};this.hover=null;
  this.route=null;this.drag=null;this.band=null;this.draft=null;this.measure=null;this.placing=null;this.moving=null;this.links=null;this.markers=[];this.widthOverride=0;this.collisionMode='block';this.posture=false;this.pan=null;
  view.drawOverlay=(ctx)=>this.overlay(ctx);
 }
 setBoard(board,{keepView=false}={}){
  this.board=board;this.selection.clear();this.undoStack=[];this.redoStack=[];this.index=null;this.links=null;this.route=null;this.markers=[];
  this.view.setBoard(board);
  if(board&&!keepView)this.fit();
  this.refreshLinks();
  this.selected(this.selection);
 }
 get layers(){return this.board?copperLayers(this.board):['F.Cu','B.Cu'];}
 bounds(){
  const b=this.board;
  if(!b)return null;
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  const add=p=>{if(p.x<minX)minX=p.x;if(p.y<minY)minY=p.y;if(p.x>maxX)maxX=p.x;if(p.y>maxY)maxY=p.y;};
  for(const g of b.drawings)if(g.layer==='Edge.Cuts')for(const p of [g.a,g.b,g.m,g.c,...(g.pts||[])].filter(Boolean))add(p);
  for(const g of b.drawings)if(g.layer==='Edge.Cuts'&&g.kind==='circle'){add({x:g.c.x-g.r,y:g.c.y-g.r});add({x:g.c.x+g.r,y:g.c.y+g.r});}
  if(minX===Infinity){for(const fp of b.footprints)add(fp);for(const t of b.tracks)if(t.a){add(t.a);add(t.b);}}
  return minX===Infinity?{minX:0,minY:0,maxX:100,maxY:80}:{minX,minY,maxX,maxY};
 }
 fit(){this.view.fit(this.bounds());}

 // ---- undo --------------------------------------------------------------------
 snapshot(){const b=this.board;return {footprints:b.footprints,tracks:b.tracks,drawings:b.drawings,zones:b.zones,nets:b.nets.slice(),codes:new Map(b.netCodes)};}
 restore(s){const b=this.board;b.footprints=s.footprints;b.tracks=s.tracks;b.drawings=s.drawings;b.zones=s.zones;b.nets=s.nets.slice();b.netCodes=new Map(s.codes);}
 commit(before){
  this.undoStack.push(before);
  if(this.undoStack.length>HISTORY)this.undoStack.shift();
  this.redoStack=[];
  this.touched();
 }
 touched(){this.index=null;this.view.invalidate();this.refreshLinks();this.changed();}
 undo(){if(!this.board||!this.undoStack.length)return;if(this.route){this.cancelRoute();return;}this.redoStack.push(this.snapshot());this.restore(this.undoStack.pop());this.select([]);this.touched();}
 redo(){if(!this.board||!this.redoStack.length)return;this.undoStack.push(this.snapshot());this.restore(this.redoStack.pop());this.select([]);this.touched();}
 refreshLinks(only=null){if(this.board){this.links=analyzeConnectivity(this.board,{only});this.view.request();}}

 // ---- selection ---------------------------------------------------------------
 select(items,add=false){
  if(!add)this.selection.clear();
  for(const item of items)this.selection.add(item);
  this.selected(this.selection);this.view.request();
 }
 toggle(item){if(this.selection.has(item))this.selection.delete(item);else this.selection.add(item);this.selected(this.selection);this.view.request();}
 buildIndex(){
  const grid=new SpatialGrid(4),b=this.board;
  for(const fp of b.footprints){
   const box=this.footprintBox(fp);
   grid.insert({kind:'footprint',item:fp,box},box);
   for(const pad of fp.pads){for(const shape of padShapes(pad))grid.insert({kind:'pad',item:fp,pad,shape},shapeBounds(shape));}
  }
  for(const t of b.tracks){const shape=t.kind==='via'?viaShape(t):trackShape(t);grid.insert({kind:t.kind,item:t,shape},shapeBounds(shape));}
  for(const g of b.drawings){
   if(g.kind==='text'){const r=g.height*Math.max(g.text.length,1)*.5;grid.insert({kind:'text',item:g,x:g.x,y:g.y,r},{minX:g.x-r,minY:g.y-g.height,maxX:g.x+r,maxY:g.y+g.height});continue;}
   const {pts,closed}=graphicPoints(g);
   const shape={pts,r:Math.max(g.width,.05)/2,closed:false,closedOutline:closed};
   if(closed)shape.pts=[...pts,pts[0]];
   grid.insert({kind:'drawing',item:g,shape},shapeBounds(shape));
  }
  for(const z of b.zones)if(z.outline.length>2){const shape={pts:[...z.outline,z.outline[0]],r:.05};grid.insert({kind:'zone',item:z,shape},shapeBounds(shape));}
  this.index=grid;
 }
 footprintBox(fp){
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  const add=p=>{if(p.x<minX)minX=p.x;if(p.x>maxX)maxX=p.x;if(p.y<minY)minY=p.y;if(p.y>maxY)maxY=p.y;};
  for(const g of fp.graphics)if(g.layer.endsWith('.CrtYd'))for(const p of graphicPoints(g,fp).pts)add(p);
  if(minX===Infinity){for(const p of fp.pads){for(const ring of padRings(p))for(const q of ring)add(q);}add(fp);}
  return {minX,minY,maxX,maxY};
 }
 // Items under a point, best first.
 hits(p,tolerance){
  if(!this.index)this.buildIndex();
  const out=[],b={minX:p.x-tolerance,minY:p.y-tolerance,maxX:p.x+tolerance,maxY:p.y+tolerance},visible=this.view.visible;
  this.index.query(b,h=>{
   let score=0;
   if(h.kind==='via'){if(!visible.has('vias')||distanceToPoint(h.shape,p)>tolerance)return;score=1;}
   else if(h.kind==='segment'||h.kind==='arc'){
    if(!visible.has(h.item.layer)||distanceToPoint(h.shape,p)>tolerance)return;
    score=h.item.layer===this.layer?2:6;
   }else if(h.kind==='pad'){
    if(distanceToPoint(h.shape,p)>tolerance)return;
    const side=h.item.layer===this.layer;score=side?3:5;
   }else if(h.kind==='footprint'){
    const box=h.box;
    if(p.x<box.minX||p.x>box.maxX||p.y<box.minY||p.y>box.maxY)return;
    score=h.item.layer===this.layer?4:7;
   }else if(h.kind==='text'){
    if(Math.abs(p.x-h.x)>h.r||Math.abs(p.y-h.item.y)>h.item.height)return;
    score=8;
   }else if(h.kind==='drawing'){
    if(!visible.has(h.item.layer)||distanceToPoint(h.shape,p)>tolerance)return;
    score=h.item.layer==='Edge.Cuts'?9:8;
   }else if(h.kind==='zone'){
    if(distanceToPoint(h.shape,p)>tolerance)return;
    score=9;
   }
   out.push({...h,score});
  });
  return out.sort((a,c)=>a.score-c.score);
 }
 pick(p,tolerance=4/this.view.view.scale){return this.hits(p,tolerance)[0]||null;}

 // ---- snapping ----------------------------------------------------------------
 onGrid(p){const g=this.grid;return {x:Math.round(p.x/g)*g,y:Math.round(p.y/g)*g};}
 snap(p,{pads=true}={}){
  if(pads&&this.board){
   const tolerance=9/this.view.view.scale,hit=this.hits(p,tolerance).find(h=>h.kind==='pad'||h.kind==='via'||h.kind==='segment');
   if(hit?.kind==='pad')return padCenter(hit.pad);
   if(hit?.kind==='via')return {x:hit.item.x,y:hit.item.y};
   if(hit?.kind==='segment'){for(const end of [hit.item.a,hit.item.b])if(near(end,p)<tolerance)return {...end};}
  }
  return this.onGrid(p);
 }

 // ---- tools -------------------------------------------------------------------
 setTool(tool){
  if(this.route)this.finishRoute();
  this.tool=tool;this.draft=null;this.placing=tool==='place'?this.placing:null;this.measure=null;
  this.toolChanged(tool);this.view.request();
 }
 setLayer(name){
  if(this.route&&name.endsWith('.Cu')&&name!==this.route.layer){this.addRouteVia(name);return;}
  this.layer=name;this.view.active=name;this.view.invalidate();this.toolChanged(this.tool);
 }
 nextCopper(step=1){const list=this.layers,i=list.indexOf(this.layer);this.setLayer(list[((i<0?0:i)+step+list.length)%list.length]);}
 swapSide(){const list=this.layers;this.setLayer(this.layer===list[0]?list[list.length-1]:list[0]);}
 trackWidth(net){return this.widthOverride||Math.max(classOf(this.rules,net).trackWidth,this.rules.minTrackWidth);}
 viaOf(net){const c=classOf(this.rules,net);return {size:Math.max(c.viaDiameter,this.rules.minViaDiameter,c.viaDrill+2*this.rules.minViaAnnular),drill:Math.max(c.viaDrill,this.rules.minThroughHole)};}

 // ---- routing -----------------------------------------------------------------
 netAt(p,layer=this.layer){
  const hits=this.hits(p,6/this.view.view.scale);
  for(const h of hits){
   if(h.kind==='pad'&&onLayer(h.pad.layers,layer))return {net:h.pad.net,point:padCenter(h.pad),found:true,pad:h.pad};
   if(h.kind==='via')return {net:h.item.net,point:{x:h.item.x,y:h.item.y},found:true};
   if(h.kind==='segment'&&h.item.layer===layer){const point=near(h.item.a,p)<near(h.item.b,p)?h.item.a:h.item.b;return {net:h.item.net,point:near(point,p)<8/this.view.view.scale?{...point}:this.projectOn(h.item,p),found:true};}
  }
  return {net:'',point:this.onGrid(p),found:false};
 }
 projectOn(track,p){
  const {a,b}=track,dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy;
  const t=l?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/l)):0;
  return {x:a.x+t*dx,y:a.y+t*dy};
 }
 beginRoute(p){
  if(!this.layer.endsWith('.Cu'))this.setLayer(this.layers[0]);
  const start=this.netAt(p);
  this.route={net:start.net,layer:this.layer,width:this.trackWidth(start.net),points:[start.point],fixed:[],vias:[],preview:[],blocked:false,obstacles:this.routeObstacles(start.net)};
  this.status(`Ruteando ${start.net||'sin red'} · ${this.route.width} mm`);
  this.updateRoute();
 }
 routeObstacles(net){
  const grid=new SpatialGrid(4),items=copperItems(this.board).filter(i=>!net||i.net!==net);
  for(const item of items)grid.insert(item,item.bounds);
  for(const fp of this.board.footprints)for(const pad of fp.pads)if(pad.type==='np_thru_hole')for(const shape of padShapes(pad))grid.insert({shape,net:'',layers:this.layers,kind:'hole'},shapeBounds(shape));
  return grid;
 }
 clearOf(a,b,layer,radius,net,obstacles){
  const shape={pts:[a,b],r:radius};
  let free=true;
  const m=1;
  const box=shapeBounds(shape);
  obstacles.query({minX:box.minX-m,minY:box.minY-m,maxX:box.maxX+m,maxY:box.maxY+m},item=>{
   if(!item.layers.includes(layer))return;
   if(!net&&item.kind==='pad'&&!item.net)return;
   if(shapeDistance(shape,item.shape)<clearanceBetween(this.rules,net,item.net)-.0005){free=false;return false;}
  });
  return free;
 }
 // Two legs at 45 degrees from the last fixed point to the cursor.
 posturePoints(a,b){
  // Free angle: one straight leg to the cursor, whatever its direction.
  if(this.posture==='free')return [a,b];
  const dx=b.x-a.x,dy=b.y-a.y,ax=Math.abs(dx),ay=Math.abs(dy);
  if(ax<1e-6||ay<1e-6||Math.abs(ax-ay)<1e-6)return [a,b];
  const d=Math.min(ax,ay),sx=Math.sign(dx),sy=Math.sign(dy),diagonal={x:sx*d,y:sy*d};
  const mid=this.posture?{x:a.x+dx-diagonal.x,y:a.y+dy-diagonal.y}:{x:a.x+diagonal.x,y:a.y+diagonal.y};
  return [a,mid,b];
 }
 updateRoute(){
  const r=this.route;
  if(!r)return;
  const target=this.netAt(this.cursor,r.layer),same=target.found&&(target.net===r.net||!r.net);
  const end=same?target.point:this.snap(this.cursor,{pads:false}),start=r.points[r.points.length-1];
  const legs=this.posturePoints(start,end),out=[start];
  r.blocked=false;
  for(let i=0;i+1<legs.length;i++){
   const a=legs[i],b=legs[i+1];
   if(this.collisionMode==='block'&&!this.clearOf(a,b,r.layer,r.width/2,r.net,r.obstacles)){
    // Walk back along the leg to the last free spot.
    let lo=0,hi=1;
    for(let k=0;k<12;k++){const t=(lo+hi)/2,q={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};if(this.clearOf(a,q,r.layer,r.width/2,r.net,r.obstacles))lo=t;else hi=t;}
    if(lo>.001)out.push({x:a.x+(b.x-a.x)*lo,y:a.y+(b.y-a.y)*lo});
    r.blocked=true;
    break;
   }
   out.push(b);
  }
  r.preview=out;r.target=same&&!r.blocked?target:null;
  this.view.request();
 }
 fixRoute(){
  const r=this.route;
  if(!r||r.preview.length<2){return false;}
  for(let i=0;i+1<r.preview.length;i++){const a=r.preview[i],b=r.preview[i+1];if(near(a,b)>1e-4){r.fixed.push({a,b,layer:r.layer});r.points.push(b);}}
  if(r.target&&!r.net&&r.target.net){r.net=r.target.net;r.width=this.trackWidth(r.net);r.obstacles=this.routeObstacles(r.net);}
  const done=!!r.target;
  r.preview=[r.points[r.points.length-1]];
  if(done)this.finishRoute();else this.updateRoute();
  return true;
 }
 addRouteVia(layer){
  const r=this.route,p=r.points[r.points.length-1],{size,drill}=this.viaOf(r.net);
  const shape={pts:[p],r:size/2};
  if(this.collisionMode==='block'){
   let free=true;
   const box=shapeBounds(shape);
   r.obstacles.query({minX:box.minX-1,minY:box.minY-1,maxX:box.maxX+1,maxY:box.maxY+1},item=>{if(shapeDistance(shape,item.shape)<clearanceBetween(this.rules,r.net,item.net)-.0005){free=false;return false;}});
   if(!free){this.notify('No hay lugar para una vía aquí.');return;}
  }
  r.vias.push({x:p.x,y:p.y,size,drill});
  r.layer=layer;this.layer=layer;this.view.active=layer;this.view.invalidate();this.toolChanged(this.tool);this.updateRoute();
 }
 undoRouteStep(){
  const r=this.route;
  if(!r)return;
  if(r.fixed.length){r.fixed.pop();r.points.pop();this.updateRoute();}else this.cancelRoute();
 }
 finishRoute(){
  const r=this.route;
  if(!r)return;
  this.route=null;
  if(!r.fixed.length&&!r.vias.length){this.view.request();return;}
  const before=this.snapshot(),b=this.board;
  const added=r.fixed.map(s=>makeSegment(b,{a:s.a,b:s.b,width:r.width,layer:s.layer,net:r.net}));
  const vias=r.vias.map(v=>makeVia(b,{...v,net:r.net}));
  b.tracks=[...b.tracks,...added,...vias];
  this.commit(before);
  this.status(`Pista en ${r.net||'sin red'}: ${r.fixed.reduce((s,t)=>s+near(t.a,t.b),0).toFixed(2)} mm`);
 }
 cancelRoute(){this.route=null;this.view.request();}

 // ---- edits -------------------------------------------------------------------
 footprintsInSelection(){return [...this.selection].filter(i=>i.kind==='footprint');}
 replaceItems(map){
  const b=this.board;
  const swap=list=>list.map(i=>map.has(i)?map.get(i):i);
  b.footprints=swap(b.footprints);b.tracks=swap(b.tracks);b.drawings=swap(b.drawings);b.zones=swap(b.zones);
  const next=new Set();
  for(const item of this.selection)next.add(map.get(item)||item);
  this.selection=next;
 }
 moveBy(items,dx,dy){
  const map=new Map(),b=this.board;
  for(const item of items){
   if(item.locked)continue;
   if(item.kind==='footprint')map.set(item,placeFootprint(item,{x:item.x+dx,y:item.y+dy},b));
   else if(item.kind==='via'){const raw=structuredClone(item.raw),at=find(raw,'at');at[1]=number(item.x+dx);at[2]=number(item.y+dy);map.set(item,readTrack(raw,b));}
   else if(item.kind==='segment'||item.kind==='arc'){const raw=structuredClone(item.raw);for(const key of ['start','end','mid']){const n=find(raw,key);if(n){n[1]=number(Number(n[1])+dx);n[2]=number(Number(n[2])+dy);}}map.set(item,readTrack(raw,b));}
   else if(item.kind==='zone'){
    const raw=structuredClone(item.raw),walk=n=>{for(const c of n){if(!Array.isArray(c))continue;if(c[0]==='xy'){c[1]=number(Number(c[1])+dx);c[2]=number(Number(c[2])+dy);}else walk(c);}};
    walk(raw);map.set(item,readZone(raw,b));
   }else if(item.kind==='text'){const raw=structuredClone(item.raw),at=find(raw,'at');at[1]=number(item.x+dx);at[2]=number(item.y+dy);map.set(item,readGraphic(raw));}
   else{
    const raw=structuredClone(item.raw),walk=n=>{for(const c of n){if(!Array.isArray(c))continue;if(['start','end','mid','center','xy'].includes(c[0])){c[1]=number(Number(c[1])+dx);c[2]=number(Number(c[2])+dy);}else walk(c);}};
    walk(raw);map.set(item,readGraphic(raw));
   }
  }
  this.replaceItems(map);
 }
 applyMove(dx,dy){
  if(!dx&&!dy)return;
  const before=this.snapshot(),items=[...this.selection],copper=items.length&&items.every(i=>i.kind==='segment'||i.kind==='via');
  // Tracks stay joined: whatever ended where a moved track ended follows it.
  const ends=copper?items.flatMap(i=>i.kind==='via'?[{x:i.x,y:i.y,layer:null,net:i.net}]:[{...i.a,layer:i.layer,net:i.net},{...i.b,layer:i.layer,net:i.net}]):[];
  this.moveBy(items,dx,dy);
  if(copper)this.stretch(ends,dx,dy);
  this.commit(before);this.selected(this.selection);
 }
 stretch(ends,dx,dy){
  const b=this.board,map=new Map(),moved=this.selection;
  for(const t of b.tracks){
   if(t.kind!=='segment'||moved.has(t))continue;
   let raw=null;
   for(const key of ['start','end']){
    const p=key==='start'?t.a:t.b;
    if(!ends.some(e=>e.net===t.net&&(e.layer===null||e.layer===t.layer)&&near(e,p)<.001))continue;
    raw??=structuredClone(t.raw);
    const n=find(raw,key);n[1]=number(p.x+dx);n[2]=number(p.y+dy);
   }
   if(raw)map.set(t,readTrack(raw,b));
  }
  this.replaceItems(map);
 }
 duplicateSelection(){
  const parts=this.footprintsInSelection();
  if(!parts.length)return;
  const before=this.snapshot(),b=this.board,fresh=[];
  for(const fp of parts){
   const prefix=fp.ref.replace(/\d+$/,'')||'U',raw=structuredClone(fp.raw),renew=node=>{for(const item of node){if(!Array.isArray(item))continue;if(item[0]==='uuid')item[1]=quote(crypto.randomUUID());else if(item[0]!=='net')renew(item);}};
   renew(raw);
   for(let i=raw.length-1;i>0;i--)if(Array.isArray(raw[i])&&['path','sheetname','sheetfile'].includes(raw[i][0]))raw.splice(i,1);
   let copy=readFootprint(raw,b);
   copy=setFootprintField(copy,'Reference',this.nextReference(prefix),b);
   copy=placeFootprint(copy,{x:fp.x+2.54,y:fp.y+2.54},b);
   b.footprints=[...b.footprints,copy];fresh.push(copy);
  }
  this.commit(before);this.select(fresh);
 }
 copySelection(){this.clipboard=this.footprintsInSelection();if(this.clipboard.length)this.notify(`${this.clipboard.length} huellas copiadas`);}
 pasteSelection(){if(this.clipboard?.length){this.select(this.clipboard.filter(f=>this.board.footprints.includes(f)));this.duplicateSelection();}}
 alignSelection(how){
  const parts=this.footprintsInSelection();
  if(parts.length<2)return;
  const before=this.snapshot(),b=this.board,map=new Map(),xs=parts.map(f=>f.x),ys=parts.map(f=>f.y);
  const min=list=>Math.min(...list),max=list=>Math.max(...list);
  const sorted=(key)=>[...parts].sort((p,q)=>p[key]-q[key]);
  if(how==='left')for(const f of parts)map.set(f,placeFootprint(f,{x:min(xs)},b));
  if(how==='right')for(const f of parts)map.set(f,placeFootprint(f,{x:max(xs)},b));
  if(how==='top')for(const f of parts)map.set(f,placeFootprint(f,{y:min(ys)},b));
  if(how==='bottom')for(const f of parts)map.set(f,placeFootprint(f,{y:max(ys)},b));
  if(how==='spreadX'){const list=sorted('x'),step=(max(xs)-min(xs))/(list.length-1);list.forEach((f,i)=>map.set(f,placeFootprint(f,{x:min(xs)+step*i},b)));}
  if(how==='spreadY'){const list=sorted('y'),step=(max(ys)-min(ys))/(list.length-1);list.forEach((f,i)=>map.set(f,placeFootprint(f,{y:min(ys)+step*i},b)));}
  this.replaceItems(map);this.commit(before);this.selected(this.selection);
 }
 findReference(text){
  const q=text.trim().toLowerCase(),fp=this.board.footprints.find(f=>f.ref.toLowerCase()===q)||this.board.footprints.find(f=>f.ref.toLowerCase().startsWith(q)||f.value.toLowerCase().includes(q));
  if(!fp){this.notify('No se encontró '+text);return;}
  this.select([fp]);
  const box=this.footprintBox(fp),span=Math.max(box.maxX-box.minX,box.maxY-box.minY,8);
  this.view.fit({minX:fp.x-span,minY:fp.y-span,maxX:fp.x+span,maxY:fp.y+span},0);
 }
 rotateSelection(angle=90){
  const parts=this.footprintsInSelection();
  if(!parts.length)return;
  const before=this.snapshot(),b=this.board,map=new Map();
  const cx=parts.reduce((s,f)=>s+f.x,0)/parts.length,cy=parts.reduce((s,f)=>s+f.y,0)/parts.length;
  for(const fp of parts){
   if(fp.locked)continue;
   const p=parts.length>1?rotatePoint(fp.x-cx,fp.y-cy,angle):{x:0,y:0};
   map.set(fp,placeFootprint(fp,{x:parts.length>1?cx+p.x:fp.x,y:parts.length>1?cy+p.y:fp.y,rot:normalizeAngle(fp.rot+angle)},b));
  }
  this.replaceItems(map);this.commit(before);this.selected(this.selection);
 }
 flipSelection(){
  const parts=this.footprintsInSelection();
  if(!parts.length)return;
  const before=this.snapshot(),b=this.board,map=new Map();
  for(const fp of parts)if(!fp.locked)map.set(fp,flipFootprint(fp,b));
  this.replaceItems(map);this.commit(before);this.selected(this.selection);
 }
 deleteSelection(){
  if(!this.selection.size)return;
  const before=this.snapshot(),gone=this.selection,b=this.board,keep=i=>!gone.has(i)||i.locked;
  b.footprints=b.footprints.filter(keep);b.tracks=b.tracks.filter(keep);b.drawings=b.drawings.filter(keep);b.zones=b.zones.filter(keep);
  this.selection=new Set();
  this.commit(before);this.selected(this.selection);
 }
 selectConnected(){
  const track=[...this.selection].find(i=>i.kind==='segment'||i.kind==='via'||i.kind==='arc');
  if(track)this.select(connectedTracks(this.board,track));
 }
 setItem(item,fn){
  const before=this.snapshot(),next=fn(item,this.board);
  if(!next||next===item)return item;
  const map=new Map([[item,next]]);
  this.replaceItems(map);this.commit(before);this.selected(this.selection);
  return next;
 }
 setTrackProperty(item,prop,value){
  return this.setItem(item,(t,b)=>{
   const raw=structuredClone(t.raw);
   if(prop==='width')replace(raw,'width',['width',number(value)]);
   if(prop==='layer')replace(raw,'layer',['layer',quote(value)]);
   if(prop==='size')replace(raw,'size',['size',number(value)]);
   if(prop==='drill')replace(raw,'drill',['drill',number(value)]);
   if(prop==='net')replace(raw,'net',b.named?['net',quote(value)]:['net',String(netCode(b,value))]);
   // Exact ends of a segment, or the place of a via.
   if(prop==='start'||prop==='end'||prop==='at')replace(raw,prop,[prop,number(value.x),number(value.y)]);
   return readTrack(raw,b);
  });
 }
 // Replaces the outline with a rectangle around the parts.
 fitOutline(margin=3){
  const before=this.snapshot(),b=this.board;
  b.drawings=b.drawings.filter(g=>g.layer!=='Edge.Cuts');
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const fp of b.footprints){const box=this.footprintBox(fp);minX=Math.min(minX,box.minX);minY=Math.min(minY,box.minY);maxX=Math.max(maxX,box.maxX);maxY=Math.max(maxY,box.maxY);}
  if(minX===Infinity)return;
  const snap=v=>Math.round(v*2)/2;
  b.drawings=[...b.drawings,makeGraphic({kind:'rect',layer:'Edge.Cuts',width:.1,a:{x:snap(minX-margin),y:snap(minY-margin)},b:{x:snap(maxX+margin),y:snap(maxY+margin)}})];
  this.commit(before);
 }
 setRectangleSize(item,width,height){
  return this.setItem(item,g=>{
   const raw=structuredClone(g.raw),end=find(raw,'end');
   const sx=g.b.x>=g.a.x?1:-1,sy=g.b.y>=g.a.y?1:-1;
   end[1]=number(g.a.x+sx*width);end[2]=number(g.a.y+sy*height);
   return readGraphic(raw);
  });
 }
 // A field of the part (Reference, Value…): place relative to the part, angle, size,
 // layer, and whether it prints.
 setFieldText(fp,field,style){return this.setItem(fp,(f,b)=>setFieldStyle(f,field,style,b));}
 addDrawing(spec){
  const before=this.snapshot();
  this.board.drawings=[...this.board.drawings,makeGraphic(spec)];
  this.commit(before);
 }
 addText(spec){
  const before=this.snapshot();
  this.board.drawings=[...this.board.drawings,makeText(spec)];
  this.commit(before);
 }
 addZone(spec){
  const before=this.snapshot(),zone=makeZone(this.board,spec);
  this.board.zones=[...this.board.zones,zone];
  this.commit(before);
  return zone;
 }
 addKeepout(spec){
  const before=this.snapshot(),zone=makeKeepout(this.board,spec);
  this.board.zones=[...this.board.zones,zone];
  this.commit(before);
  return zone;
 }
 setPad(fp,pad,props,index=null){return this.setItem(fp,(f,b)=>setPadProperties(f,pad,props,b,index));}
 addVia(p){
  const hit=this.netAt(p),net=hit.net,{size,drill}=this.viaOf(net),before=this.snapshot();
  this.board.tracks=[...this.board.tracks,makeVia(this.board,{x:hit.found?hit.point.x:p.x,y:hit.found?hit.point.y:p.y,size,drill,net})];
  this.commit(before);
 }
 addFootprint(fp){
  const before=this.snapshot();
  this.board.footprints=[...this.board.footprints,fp];
  this.commit(before);
  return fp;
 }
 nextReference(prefix){
  const used=new Set(this.board.footprints.map(f=>f.ref));
  let n=1;
  while(used.has(prefix+n))n++;
  return prefix+n;
 }
 beginPlacing(id,node=null){
  const prefix=/^MountingHole/.test(id.split(':')[1]||'')?'H':/^Fiducial/.test(id.split(':')[1]||'')?'FID':/^TestPoint/.test(id.split(':')[1]||'')?'TP':/^(R_|R$)/.test(id.split(':')[1]||'')?'R':/^C/.test(id.split(':')[1]||'')?'C':/^(Pin|Term)/.test(id.split(':')[1]||'')?'J':'U';
  this.placing={id,node,prefix,rot:0,fp:instantiate(id,{ref:this.nextReference(prefix),node:node?structuredClone(node):null,board:this.board})};
  this.setTool('place');
 }
 fill(){
  if(!this.board.zones.length){this.notify('No hay zonas para rellenar.');return null;}
  const before=this.snapshot(),t=performance.now(),result=fillAllZones(this.board,this.rules);
  this.commit(before);
  this.notify(`${result.count} ${result.count===1?'zona rellenada':'zonas rellenadas'} en ${Math.round(performance.now()-t)} ms · ${result.area.toFixed(0)} mm²`);
  return result;
 }
 unfill(){const before=this.snapshot();clearFills(this.board);this.commit(before);}
 highlightNet(net){this.view.setNetFocus(this.view.netFocus?.name===net?null:net);}

 // ---- input -------------------------------------------------------------------
 worldOf(e){const r=this.view.overlay.getBoundingClientRect();return this.view.toWorld(e.clientX-r.left,e.clientY-r.top);}
 pointerDown(e){
  if(!this.board)return;
  this.view.overlay.setPointerCapture?.(e.pointerId);
  const p=this.worldOf(e);
  this.cursor=p;
  if(e.button===1||(e.button===0&&this.spaceHeld)){this.pan={x:e.clientX,y:e.clientY};return;}
  if(e.button===2){this.pendingContext={x:e.clientX,y:e.clientY};return;}
  if(e.button!==0)return;
  switch(this.tool){
   case 'select':this.selectDown(p,e);break;
   case 'route':if(!this.route)this.beginRoute(p);else this.fixRoute();break;
   case 'via':this.addVia(this.snap(p));break;
   case 'zone':case 'keepout':this.zoneClick(this.snap(p,{pads:false}));break;
   case 'line':case 'rect':case 'circle':case 'arc':this.drawClick(this.snap(p));break;
   case 'text':this.textClick(this.onGrid(p));break;
   case 'measure':this.measureClick(this.snap(p));break;
   case 'place':this.placeClick(this.onGrid(p));break;
  }
 }
 selectDown(p,e){
  if(this.moving){this.dropMoving();return;}
  const hit=this.pick(p),item=hit?.item;
  if(!item){
   if(!e.shiftKey&&!e.ctrlKey)this.select([]);
   this.band={from:p,to:p};
   return;
  }
  if(e.shiftKey||e.ctrlKey)this.toggle(item);
  else if(!this.selection.has(item))this.select([item]);
  this.drag={from:this.onGrid(p),raw:p,dx:0,dy:0,active:false};
 }
 pointerMove(e){
  if(!this.board)return;
  const p=this.worldOf(e);
  this.cursor=p;
  if(this.pan){this.view.pan(e.clientX-this.pan.x,e.clientY-this.pan.y);this.pan={x:e.clientX,y:e.clientY};return;}
  this.snapped=this.tool==='select'?this.onGrid(p):this.snap(p,{pads:this.tool!=='place'&&this.tool!=='text'});
  if(this.route)this.updateRoute();
  if(this.drag){
   const g=this.onGrid(p),dx=g.x-this.drag.from.x,dy=g.y-this.drag.from.y;
   if(!this.drag.active&&near(p,this.drag.raw)*this.view.view.scale>4)this.drag.active=true;
   if(this.drag.active){this.drag.dx=dx;this.drag.dy=dy;}
  }
  if(this.moving){const g=this.onGrid(p);this.moving.dx=g.x-this.moving.from.x;this.moving.dy=g.y-this.moving.from.y;}
  if(this.band)this.band.to=p;
  if(this.tool==='place'&&this.placing){const g=this.onGrid(p);this.placing.fp=placeFootprint(this.placing.fp,{x:g.x,y:g.y,rot:this.placing.rot},this.board);}
  this.hoverAt(p);
  this.view.request();
 }
 hoverAt(p){
  const hit=this.tool==='select'||this.tool==='route'?this.pick(p):null;
  const text=hit?describeHit(hit):'';
  this.status(null,{x:this.snapped.x,y:this.snapped.y,text,layer:this.layer});
 }
 pointerUp(e){
  if(!this.board)return;
  if(this.pan){this.pan=null;return;}
  if(this.pendingContext&&e.button===2){
   const at=this.pendingContext;this.pendingContext=null;
   const p=this.worldOf(e),hit=this.pick(p);
   if(this.route){this.finishRoute();return;}
   if(this.tool==='zone'||this.tool==='keepout'){this.closeZone();return;}
   if(this.tool!=='select'){this.setTool('select');return;}
   if(hit&&!this.selection.has(hit.item))this.select([hit.item]);
   this.menu(at,hit);
   return;
  }
  if(this.drag){
   const {dx,dy,active}=this.drag;
   this.drag=null;
   if(active)this.applyMove(dx,dy);
  }
  if(this.band){
   const {from,to}=this.band;
   this.band=null;
   if(near(from,to)*this.view.view.scale>3)this.selectBox(from,to,e.shiftKey||e.ctrlKey);
  }
  this.view.request();
 }
 selectBox(a,b,add){
  if(!this.index)this.buildIndex();
  // Left to right takes what is fully inside; right to left, whatever it touches.
  const inside=a.x<b.x,box={minX:Math.min(a.x,b.x),minY:Math.min(a.y,b.y),maxX:Math.max(a.x,b.x),maxY:Math.max(a.y,b.y)},found=new Set();
  const within=r=>r.minX>=box.minX&&r.maxX<=box.maxX&&r.minY>=box.minY&&r.maxY<=box.maxY;
  const touches=r=>r.minX<=box.maxX&&r.maxX>=box.minX&&r.minY<=box.maxY&&r.maxY>=box.minY;
  const test=inside?within:touches;
  for(const fp of this.board.footprints)if(test(this.footprintBox(fp)))found.add(fp);
  for(const t of this.board.tracks){
   if(t.kind!=='via'&&!this.view.visible.has(t.layer))continue;
   if(test(shapeBounds(t.kind==='via'?viaShape(t):trackShape(t))))found.add(t);
  }
  for(const g of this.board.drawings){const {pts}=g.kind==='text'?{pts:[{x:g.x,y:g.y}]}:graphicPoints(g);if(!pts.length||!this.view.visible.has(g.layer))continue;let r={minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity};for(const q of pts){r={minX:Math.min(r.minX,q.x),minY:Math.min(r.minY,q.y),maxX:Math.max(r.maxX,q.x),maxY:Math.max(r.maxY,q.y)};}if(test(r))found.add(g);}
  this.select([...found],add);
 }
 doubleClick(e){
  const p=this.worldOf(e);
  if(this.route){this.finishRoute();return;}
  if(this.tool==='zone'||this.tool==='keepout'){this.closeZone();return;}
  if(this.tool==='select'){const hit=this.pick(p);if(hit){this.select([hit.item]);this.edit(hit.item);}}
 }
 wheel(e){
  const r=this.view.overlay.getBoundingClientRect();
  if(e.shiftKey){this.view.pan(-e.deltaY,0);return;}
  if(e.ctrlKey&&!e.metaKey){this.view.pan(0,-e.deltaY);return;}
  this.view.zoomAt(e.clientX-r.left,e.clientY-r.top,Math.exp(-e.deltaY*.0016));
  if(this.route)this.updateRoute();
 }
 startMoving(){
  if(!this.selection.size)return;
  const from=this.onGrid(this.cursor);
  this.moving={from,dx:0,dy:0};
  this.status('Clic para soltar · Esc cancela');
 }
 dropMoving(){const {dx,dy}=this.moving;this.moving=null;this.applyMove(dx,dy);}
 zoneClick(p){
  if(!this.draft)this.draft={kind:this.tool,pts:[]};
  const pts=this.draft.pts;
  if(pts.length>2&&near(p,pts[0])<8/this.view.view.scale){this.closeZone();return;}
  pts.push(p);this.view.request();
 }
 closeZone(){
  const d=this.draft;
  this.draft=null;
  if(!d||d.pts.length<3){this.view.request();return;}
  this.onZoneDrawn?.(d.pts,d.kind);
 }
 drawClick(p){
  if(!this.draft){this.draft={kind:this.tool,a:p};return;}
  const {a,kind}=this.draft;
  if(kind==='line'){
   if(near(a,p)>1e-6){this.addDrawing({kind:'line',layer:this.drawLayer(),width:this.drawWidth(),a,b:p});this.draft={kind,a:p};}
   return;
  }
  if(kind==='arc'){
   if(!this.draft.b){if(near(a,p)>1e-6){this.draft.b=p;this.view.request();}return;}
   const arc=arcFrom(a,this.draft.b,p);
   this.draft=null;
   if(arc)this.addDrawing({kind:'arc',layer:this.drawLayer(),width:this.drawWidth(),a:arc.a,m:arc.m,b:arc.b});
   return;
  }
  this.draft=null;
  if(near(a,p)<1e-6)return;
  if(kind==='rect')this.addDrawing({kind:'rect',layer:this.drawLayer(),width:this.drawWidth(),a,b:p});
  else this.addDrawing({kind:'circle',layer:this.drawLayer(),width:this.drawWidth(),c:a,r:near(a,p)});
 }
 drawLayer(){return this.layer;}
 drawWidth(){return this.layer==='Edge.Cuts'?.1:this.layer.endsWith('.SilkS')?.15:.2;}
 async textClick(p){
  const text=await this.prompt('Texto en la placa','');
  if(!text)return;
  const back=this.layer.startsWith('B.');
  this.addText({text,x:p.x,y:p.y,layer:this.layer,height:1,thickness:.15,mirror:back});
 }
 measureClick(p){
  if(!this.measure||this.measure.done)this.measure={a:p,done:false};
  else{this.measure={a:this.measure.a,b:p,done:true};const d=near(this.measure.a,p);this.status(`Distancia ${d.toFixed(3)} mm · ΔX ${Math.abs(p.x-this.measure.a.x).toFixed(3)} · ΔY ${Math.abs(p.y-this.measure.a.y).toFixed(3)}`);}
  this.view.request();
 }
 placeClick(p){
  const s=this.placing;
  if(!s)return;
  // Placed on the board, not drawn in the schematic: KiCad's "not in schematic".
  const fp=setAttr(placeFootprint(s.fp,{x:p.x,y:p.y,rot:s.rot},this.board),'board_only',true,this.board);
  this.addFootprint(fp);
  s.fp=instantiate(s.id,{ref:this.nextReference(s.prefix),node:s.node?structuredClone(s.node):null,board:this.board,x:p.x,y:p.y,rot:s.rot});
 }
 key(e){
  if(!this.board)return false;
  const k=e.key.length===1?e.key.toLowerCase():e.key,ctrl=e.ctrlKey||e.metaKey,shift=e.shiftKey;
  if(ctrl){
   if(k==='z'&&!shift){this.undo();return true;}
   if(k==='y'||(k==='z'&&shift)){this.redo();return true;}
   if(k==='a'){this.select([...this.board.footprints,...this.board.tracks.filter(t=>t.kind==='via'||this.view.visible.has(t.layer))]);return true;}
   if(k==='b'){this.unfill();return true;}
   if(k==='d'){this.duplicateSelection();return true;}
   if(k==='c'){this.copySelection();return true;}
   if(k==='v'){this.pasteSelection();return true;}
   if(k==='f'){this.prompt('Buscar referencia o valor','').then(text=>{if(text)this.findReference(text);});return true;}
   return false;
  }
  switch(k){
   case 'Escape':
    if(this.route){this.cancelRoute();return true;}
    if(this.moving){this.moving=null;this.view.request();return true;}
    if(this.draft){this.draft=null;this.view.request();return true;}
    if(this.tool!=='select'){this.setTool('select');return true;}
    if(this.view.netFocus){this.view.setNetFocus(null);return true;}
    this.select([]);return true;
   case 'Delete':this.deleteSelection();return true;
   case 'Backspace':if(this.route){this.undoRouteStep();return true;}if(this.draft?.pts?.length){this.draft.pts.pop();this.view.request();return true;}this.deleteSelection();return true;
   case 'Enter':if(this.route){this.fixRoute();this.finishRoute();return true;}if(this.draft?.pts)this.closeZone();return true;
   case 'x':this.setTool('route');return true;
   case 'v':if(this.route){const list=this.layers;this.addRouteVia(this.route.layer===list[0]?list[list.length-1]:list[0]);}else this.setTool('via');return true;
   case 'm':this.startMoving();return true;
   case 'r':if(this.placing){this.placing.rot=normalizeAngle(this.placing.rot+90);this.placing.fp=placeFootprint(this.placing.fp,{rot:this.placing.rot},this.board);this.view.request();}else this.rotateSelection(shift?-90:90);return true;
   case 'f':if(this.placing){this.placing.fp=flipFootprint(this.placing.fp,this.board);this.view.request();}else this.flipSelection();return true;
   case 'e':{const item=[...this.selection][0];if(item)this.edit(item);return true;}
   case 'b':this.fill();return true;
   case 'u':this.selectConnected();return true;
   case 'w':{const widths=this.widthChoices();const i=widths.indexOf(this.route?.width??this.widthOverride);const next=widths[(i+(shift?-1:1)+widths.length)%widths.length];this.widthOverride=next;if(this.route){this.route.width=next;this.updateRoute();}this.status(`Ancho ${next} mm`);this.toolChanged(this.tool);return true;}
   case '/':this.posture=this.posture===false?true:this.posture===true?'free':false;this.status(this.posture==='free'?'Ángulo libre: un tramo recto hasta el cursor':'Tramos a 0° y 45°');if(this.route)this.updateRoute();this.toolChanged(this.tool);return true;
   case 'ArrowLeft':case 'ArrowRight':case 'ArrowUp':case 'ArrowDown':{
    if(!this.selection.size)return false;
    const step=shift?this.grid*5:this.grid;
    this.applyMove(k==='ArrowLeft'?-step:k==='ArrowRight'?step:0,k==='ArrowUp'?-step:k==='ArrowDown'?step:0);
    return true;
   }
   case 'PageUp':this.swapSide();return true;
   case 'PageDown':this.swapSide();return true;
   case '+':this.nextCopper(1);return true;
   case '-':this.nextCopper(-1);return true;
   case 'Home':this.fit();return true;
   case '`':case 'h':{const hit=this.pick(this.cursor);const net=hit?.pad?.net??hit?.item?.net;this.highlightNet(net||null);return true;}
   default:return false;
  }
 }
 widthChoices(){const set=new Set(this.rules.classes.map(c=>c.trackWidth));for(const v of [.15,.2,.25,.3,.4,.5,.8,1,1.5,2])if(v>=this.rules.minTrackWidth)set.add(v);return [...set].sort((a,b)=>a-b);}

 // ---- overlay -----------------------------------------------------------------
 overlay(ctx){
  const view=this.view,scale=view.view.scale,px=1/scale;
  if(view.showRatsnest&&this.links&&view.visible.has('ratsnest')){
   ctx.strokeStyle='#e8e8e8';ctx.lineWidth=px;ctx.globalAlpha=.7;ctx.beginPath();
   for(const w of this.links.airwires){ctx.moveTo(w.a.x,w.a.y);ctx.lineTo(w.b.x,w.b.y);}
   ctx.stroke();ctx.globalAlpha=1;
  }
  if(this.selection.size){
   const dx=(this.drag?.dx||0)+(this.moving?.dx||0),dy=(this.drag?.dy||0)+(this.moving?.dy||0);
   ctx.save();ctx.translate(dx,dy);
   ctx.strokeStyle='#ffffff';ctx.fillStyle='#ffffff';
   for(const item of this.selection){
    if(item.kind==='footprint'){
     ctx.globalAlpha=.9;ctx.lineWidth=1.4*px;const b=this.footprintBox(item);ctx.strokeRect(b.minX,b.minY,b.maxX-b.minX,b.maxY-b.minY);
     ctx.globalAlpha=.45;for(const pad of item.pads)for(const ring of padRings(pad)){ctx.beginPath();ring.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));ctx.closePath();ctx.fill();}
    }else if(item.kind==='via'){ctx.globalAlpha=.8;ctx.beginPath();ctx.arc(item.x,item.y,item.size/2,0,7);ctx.fill();}
    else if(item.kind==='segment'||item.kind==='arc'){ctx.globalAlpha=.8;ctx.lineWidth=item.width;ctx.beginPath();const pts=trackShape(item).pts;pts.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));ctx.stroke();}
    else if(item.kind==='zone'){ctx.globalAlpha=.9;ctx.lineWidth=2*px;ctx.beginPath();item.outline.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));ctx.closePath();ctx.stroke();}
    else if(item.kind==='text'){ctx.globalAlpha=.9;ctx.lineWidth=px;ctx.strokeRect(item.x-item.height,item.y-item.height,item.height*2,item.height*2);}
    else{const {pts,closed}=graphicPoints(item);ctx.globalAlpha=.9;ctx.lineWidth=Math.max(item.width,2*px);ctx.beginPath();pts.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));if(closed)ctx.closePath();ctx.stroke();}
   }
   ctx.restore();ctx.globalAlpha=1;
  }
  for(const m of this.markers){
   ctx.fillStyle=m.severity==='error'?'#ff5252':'#ffc14d';ctx.strokeStyle='#000';ctx.lineWidth=px;
   const r=6*px;ctx.beginPath();ctx.moveTo(m.x,m.y);ctx.lineTo(m.x+r,m.y-r*1.6);ctx.lineTo(m.x-r,m.y-r*1.6);ctx.closePath();ctx.fill();ctx.stroke();
  }
  if(this.focusMarker){const m=this.focusMarker;ctx.strokeStyle='#ffffff';ctx.lineWidth=2*px;ctx.beginPath();ctx.arc(m.x,m.y,16*px,0,7);ctx.stroke();}
  const r=this.route;
  if(r){
   ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=r.width;
   for(const s of r.fixed){ctx.strokeStyle=colorOf(s.layer);ctx.beginPath();ctx.moveTo(s.a.x,s.a.y);ctx.lineTo(s.b.x,s.b.y);ctx.stroke();}
   ctx.strokeStyle=colorOf(r.layer);ctx.globalAlpha=.9;ctx.beginPath();r.preview.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));ctx.stroke();ctx.globalAlpha=1;
   // Clearance halo around the free end.
   const end=r.preview[r.preview.length-1],gap=classOf(this.rules,r.net).clearance;
   ctx.strokeStyle=r.blocked?'#ff5252':'#ffffff66';ctx.lineWidth=px;ctx.beginPath();ctx.arc(end.x,end.y,r.width/2+gap,0,7);ctx.stroke();
   for(const v of r.vias){ctx.fillStyle='#c9c9c9';ctx.beginPath();ctx.arc(v.x,v.y,v.size/2,0,7);ctx.fill();ctx.fillStyle='#101214';ctx.beginPath();ctx.arc(v.x,v.y,v.drill/2,0,7);ctx.fill();}
  }
  if(this.band){
   const {from:a,to:b}=this.band,inside=a.x<b.x;
   ctx.lineWidth=px;ctx.strokeStyle=inside?'#4d9fff':'#57d38c';ctx.fillStyle=inside?'#4d9fff22':'#57d38c22';ctx.setLineDash(inside?[]:[6*px,4*px]);
   ctx.fillRect(a.x,a.y,b.x-a.x,b.y-a.y);ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);ctx.setLineDash([]);
  }
  const d=this.draft,c=this.snapped;
  if(d){
   ctx.strokeStyle=colorOf(this.layer);ctx.lineWidth=2*px;ctx.fillStyle='#ffffff22';ctx.beginPath();
   if(d.pts){d.pts.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));ctx.lineTo(c.x,c.y);ctx.stroke();}
   else if(d.kind==='line'){ctx.moveTo(d.a.x,d.a.y);ctx.lineTo(c.x,c.y);ctx.stroke();}
   else if(d.kind==='rect'){ctx.strokeRect(d.a.x,d.a.y,c.x-d.a.x,c.y-d.a.y);}
   else if(d.kind==='circle'){ctx.arc(d.a.x,d.a.y,near(d.a,c),0,7);ctx.stroke();}
   else if(d.kind==='arc'){if(!d.b){ctx.moveTo(d.a.x,d.a.y);ctx.lineTo(c.x,c.y);ctx.stroke();}else{const arc=arcFrom(d.a,d.b,c);if(arc){ctx.arc(d.a.x,d.a.y,arc.r,arc.start,arc.start+arc.sweep,arc.sweep<0);ctx.stroke();}}}
  }
  if(this.measure){
   const a=this.measure.a,b=this.measure.b||c,dist=near(a,b);
   ctx.strokeStyle='#ffe066';ctx.lineWidth=px;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
   ctx.save();ctx.fillStyle='#ffe066';ctx.font=`${12*px}px sans-serif`;ctx.fillText(dist.toFixed(3)+' mm',(a.x+b.x)/2+6*px,(a.y+b.y)/2-6*px);ctx.restore();
  }
  if(this.placing&&this.tool==='place'){
   ctx.fillStyle=colorOf(this.placing.fp.layer);ctx.globalAlpha=.7;
   for(const pad of this.placing.fp.pads)for(const ring of padRings(pad)){ctx.beginPath();ring.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));ctx.closePath();ctx.fill();}
   ctx.globalAlpha=1;ctx.strokeStyle='#ffffff';ctx.lineWidth=px;const b=this.footprintBox(this.placing.fp);ctx.strokeRect(b.minX,b.minY,b.maxX-b.minX,b.maxY-b.minY);
  }
  // Cursor.
  ctx.strokeStyle='#ffffff99';ctx.lineWidth=px;ctx.beginPath();const arm=12*px;ctx.moveTo(c.x-arm,c.y);ctx.lineTo(c.x+arm,c.y);ctx.moveTo(c.x,c.y-arm);ctx.lineTo(c.x,c.y+arm);ctx.stroke();
 }
}
function describeHit(h){
 if(h.kind==='pad')return `${h.item.ref} · pad ${h.pad.number} · ${h.pad.net||'sin red'}`;
 if(h.kind==='footprint')return `${h.item.ref} · ${h.item.value} · ${h.item.lib.split(':').pop()}`;
 if(h.kind==='segment'||h.kind==='arc')return `Pista · ${h.item.net||'sin red'} · ${h.item.width} mm · ${h.item.layer}`;
 if(h.kind==='via')return `Vía · ${h.item.net||'sin red'} · ${h.item.size}/${h.item.drill} mm`;
 if(h.kind==='zone')return `Zona · ${h.item.net||'sin red'}`;
 if(h.kind==='text')return `Texto · ${h.item.text}`;
 return `Gráfico · ${h.item.layer}`;
}
export {zoneFills,pointInRing,pointSegment,isThrough,readFootprint};
