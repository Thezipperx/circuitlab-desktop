// Design rule check. Reports by kind, with the place to look at and the items
// involved. Kinds keep the names KiCad uses so reports can be compared side by side.
import {copperItems,analyzeConnectivity} from './connectivity.mjs';
import {SpatialGrid,shapeDistance,shapeBounds,holeShape,graphicPoints,padCenter,fpPoint,trackPoints} from './geometry.mjs';
import {classOf,clearanceBetween,ipcWidth} from './rules.mjs';
import {pointInRing} from './polygon.mjs';
import {zoneFills} from './model.mjs';
import {find,unquote} from './sexpr.mjs';

// A footprint can tie pads on purpose, such as the sense legs of a Kelvin shunt.
const ties=new WeakMap();
function tied(fp,a,b){
 if(!ties.has(fp))ties.set(fp,(find(fp.raw,'net_tie_pad_groups')||[]).slice(1).map(group=>unquote(group).split(',').map(n=>n.trim())));
 return ties.get(fp).some(group=>group.includes(a)&&group.includes(b));
}

export const violationText={
 shorting_items:'Cortocircuito',clearance:'Separación insuficiente',track_width:'Pista demasiado angosta',via_diameter:'Vía demasiado chica',annular_width:'Anillo anular insuficiente',drill_out_of_range:'Taladro fuera de rango',hole_clearance:'Agujero demasiado cerca del cobre',hole_to_hole:'Agujeros demasiado cerca',copper_edge_clearance:'Cobre demasiado cerca del borde',courtyards_overlap:'Huellas superpuestas',unconnected_items:'Sin conectar',track_dangling:'Pista con extremo libre',via_dangling:'Vía sin conectar',invalid_outline:'Contorno de placa inválido',missing_outline:'Falta el contorno de placa',zone_unfilled:'Zona sin rellenar',track_current:'Pista angosta para la corriente simulada',keepout:'Cobre en zona prohibida',text_height:'Texto demasiado bajo',silk_over_copper:'Serigrafía sobre pad',missing_footprint:'Falta una huella del esquema',extra_footprint:'Huella que no está en el esquema',net_mismatch:'Red distinta a la del esquema',
};
const severityOf={shorting_items:'error',clearance:'error',track_width:'error',via_diameter:'error',annular_width:'error',drill_out_of_range:'error',hole_clearance:'error',hole_to_hole:'error',copper_edge_clearance:'error',courtyards_overlap:'error',unconnected_items:'error',invalid_outline:'error',missing_outline:'error',keepout:'error',missing_footprint:'error',net_mismatch:'error'};
const name=item=>item.kind==='pad'?`${item.fp.ref}-${item.owner.number}`:item.kind==='via'?'Vía':'Pista';
const fixed=v=>Number(v.toFixed(3));

// Closed loops of the Edge.Cuts layer, or the ends left open.
export function boardOutline(board){
 const pieces=[];
 const add=(g,fp)=>{
  if(g.kind==='text')return;
  const {pts,closed}=graphicPoints(g,fp);
  if(pts.length>1)pieces.push({pts:closed?[...pts,pts[0]]:pts,used:false});
 };
 for(const g of board.drawings)if(g.layer==='Edge.Cuts')add(g,null);
 for(const fp of board.footprints)for(const g of fp.graphics)if(g.layer==='Edge.Cuts')add(g,fp);
 const close=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<.01;
 const loops=[],open=[];
 for(const start of pieces){
  if(start.used)continue;
  start.used=true;
  const chain=[...start.pts];
  let grown=true;
  while(grown&&!close(chain[0],chain[chain.length-1])){
   grown=false;
   for(const piece of pieces){
    if(piece.used)continue;
    const head=piece.pts[0],tail=piece.pts[piece.pts.length-1],end=chain[chain.length-1];
    if(close(end,head)){chain.push(...piece.pts.slice(1));piece.used=true;grown=true;break;}
    if(close(end,tail)){chain.push(...piece.pts.slice(0,-1).reverse());piece.used=true;grown=true;break;}
   }
  }
  if(chain.length>3&&close(chain[0],chain[chain.length-1]))loops.push(chain.slice(0,-1));else open.push(chain[chain.length-1]);
 }
 return {loops,open,pieces};
}
function courtyards(board){
 const out=[];
 for(const fp of board.footprints){
  for(const [layer,side]of [['F.CrtYd','front'],['B.CrtYd','back']]){
   const parts=fp.graphics.filter(g=>g.layer===layer);
   if(!parts.length)continue;
   const shapes=parts.map(g=>graphicPoints(g,fp));
   const pts=shapes.flatMap(s=>s.pts);
   const closedShape=shapes.find(s=>s.closed);
   const shape=closedShape&&shapes.length===1?{pts:closedShape.pts,r:0,closed:true}:{pts:hull(pts),r:0,closed:true};
   if(shape.pts.length>2)out.push({fp,side,shape,bounds:shapeBounds(shape)});
  }
 }
 return out;
}
function hull(points){
 const p=[...points].sort((a,b)=>a.x-b.x||a.y-b.y);
 if(p.length<3)return p;
 const cross=(o,a,b)=>(a.x-o.x)*(b.y-o.y)-(a.y-o.y)*(b.x-o.x),lower=[],upper=[];
 for(const q of p){while(lower.length>1&&cross(lower.at(-2),lower.at(-1),q)<=0)lower.pop();lower.push(q);}
 for(const q of p.reverse()){while(upper.length>1&&cross(upper.at(-2),upper.at(-1),q)<=0)upper.pop();upper.push(q);}
 return lower.slice(0,-1).concat(upper.slice(0,-1));
}

export function runDrc(board,rules,{netlist=null,netCurrent=null,skip=new Set()}={}){
 const out=[];
 const add=(type,x,y,text,items=[],extra={})=>{if(!skip.has(type))out.push({type,severity:severityOf[type]||'warning',x,y,text,items,...extra});};
 const items=copperItems(board);
 const grid=new SpatialGrid(5);
 let widest=0;
 for(const c of rules.classes)widest=Math.max(widest,c.clearance);
 widest=Math.max(widest,rules.minClearance);
 items.forEach((item,i)=>{item.index=i;grid.insert(item,item.bounds);});
 const seen=new Set();
 for(const item of items){
  const b=item.bounds,m=widest;
  grid.query({minX:b.minX-m,minY:b.minY-m,maxX:b.maxX+m,maxY:b.maxY+m},other=>{
   if(other.index<=item.index)return;
   if(item.owner===other.owner)return;
   if(item.net&&item.net===other.net)return;
   if(!item.net&&!other.net&&item.fp&&item.fp===other.fp)return;
   if(item.fp&&item.fp===other.fp&&!item.net&&!other.net)return;
   if(item.fp&&item.fp===other.fp&&tied(item.fp,item.owner.number,other.owner.number))return;
   if(!item.layers.some(l=>other.layers.includes(l)))return;
   const need=clearanceBetween(rules,item.net,other.net),gap=shapeDistance(item.shape,other.shape);
   if(gap>=need-.0005)return;
   const key=item.owner===other.owner?'':`${Math.min(item.index,other.index)}:${Math.max(item.index,other.index)}`;
   if(seen.has(key))return;
   seen.add(key);
   const p=nearest(item,other),touching=gap<=0&&item.net&&other.net&&item.net!==other.net;
   add(touching?'shorting_items':'clearance',p.x,p.y,touching?`${name(item)} (${item.net}) toca ${name(other)} (${other.net})`:`${name(item)} a ${name(other)}: ${fixed(Math.max(gap,0))} mm, mínimo ${fixed(need)} mm`,[item.owner,other.owner]);
  });
 }
 for(const t of board.tracks){
  if(t.kind==='via'){
   if(t.size<rules.minViaDiameter-1e-6)add('via_diameter',t.x,t.y,`Vía de ${fixed(t.size)} mm, mínimo ${rules.minViaDiameter} mm`,[t]);
   if((t.size-t.drill)/2<rules.minViaAnnular-1e-6)add('annular_width',t.x,t.y,`Anillo de ${fixed((t.size-t.drill)/2)} mm, mínimo ${rules.minViaAnnular} mm`,[t]);
   if(t.drill<rules.minThroughHole-1e-6)add('drill_out_of_range',t.x,t.y,`Taladro de ${fixed(t.drill)} mm, mínimo ${rules.minThroughHole} mm`,[t]);
  }else if(t.width<rules.minTrackWidth-1e-6){
   const p=t.kind==='arc'?t.m:{x:(t.a.x+t.b.x)/2,y:(t.a.y+t.b.y)/2};
   add('track_width',p.x,p.y,`Pista de ${fixed(t.width)} mm, mínimo ${rules.minTrackWidth} mm`,[t]);
  }
 }
 // Holes against each other and against copper of other nets.
 const holes=[];
 for(const fp of board.footprints)for(const pad of fp.pads){
  const h=holeShape(pad);
  if(h){holes.push({shape:h,owner:pad,net:pad.net,bounds:shapeBounds(h),fp,label:`${fp.ref}-${pad.number}`,x:pad.wx,y:pad.wy});if(pad.type==='thru_hole'&&pad.drill.w<rules.minThroughHole-1e-6)add('drill_out_of_range',pad.wx,pad.wy,`Taladro de ${fixed(pad.drill.w)} mm en ${fp.ref}-${pad.number}`,[pad]);}
 }
 for(const t of board.tracks)if(t.kind==='via'){const shape={pts:[{x:t.x,y:t.y}],r:t.drill/2};holes.push({shape,owner:t,net:t.net,bounds:shapeBounds(shape),label:'Vía',x:t.x,y:t.y});}
 const hgrid=new SpatialGrid(5);
 holes.forEach((h,i)=>{h.index=i;hgrid.insert(h,h.bounds);});
 const reach=rules.minHoleToHole;
 for(const h of holes){
  const b=h.bounds;
  hgrid.query({minX:b.minX-reach,minY:b.minY-reach,maxX:b.maxX+reach,maxY:b.maxY+reach},other=>{
   if(other.index<=h.index||(h.fp&&h.fp===other.fp))return;
   const gap=shapeDistance(h.shape,other.shape);
   if(gap<rules.minHoleToHole-.0005)add('hole_to_hole',h.x,h.y,`${h.label} a ${other.label}: ${fixed(Math.max(gap,0))} mm`,[h.owner,other.owner]);
  });
  const hc=rules.minHoleClearance;
  grid.query({minX:b.minX-hc,minY:b.minY-hc,maxX:b.maxX+hc,maxY:b.maxY+hc},other=>{
   if(other.owner===h.owner||(h.net&&other.net===h.net))return;
   if(h.fp&&other.fp===h.fp)return;
   const gap=shapeDistance(h.shape,other.shape);
   if(gap<hc-.0005)add('hole_clearance',h.x,h.y,`${h.label} a ${name(other)}: ${fixed(Math.max(gap,0))} mm`,[h.owner,other.owner]);
  });
 }
 // Board outline and distance from copper to it.
 const outline=boardOutline(board);
 if(!outline.pieces.length)add('missing_outline',0,0,'Dibujá el contorno en la capa Edge.Cuts.');
 for(const p of outline.open)add('invalid_outline',p.x,p.y,'El contorno de la placa no cierra.');
 if(outline.pieces.length){
  const edges=[];
  for(const piece of outline.pieces)for(let i=0;i+1<piece.pts.length;i++){const shape={pts:[piece.pts[i],piece.pts[i+1]],r:0};edges.push({shape,bounds:shapeBounds(shape)});}
  const egrid=new SpatialGrid(5);
  for(const e of edges)egrid.insert(e,e.bounds);
  const m=rules.minEdgeClearance;
  for(const item of items){
   const b=item.bounds;
   if(item.fp&&item.fp.attrs.includes('board_only'))continue;
   let worst=Infinity;
   egrid.query({minX:b.minX-m,minY:b.minY-m,maxX:b.maxX+m,maxY:b.maxY+m},e=>{const gap=shapeDistance(item.shape,e.shape);if(gap<worst)worst=gap;});
   if(worst<m-.0005){const p=item.anchor;add('copper_edge_clearance',p.x,p.y,`${name(item)} a ${fixed(Math.max(worst,0))} mm del borde, mínimo ${m} mm`,[item.owner]);}
  }
 }
 // Courtyards on the same side.
 const yards=courtyards(board),ygrid=new SpatialGrid(10);
 yards.forEach((y,i)=>{y.index=i;ygrid.insert(y,y.bounds);});
 for(const y of yards){
  ygrid.query(y.bounds,other=>{
   if(other.index<=y.index||other.side!==y.side||other.fp===y.fp)return;
   if(shapeDistance(y.shape,other.shape)<=0)add('courtyards_overlap',(y.fp.x+other.fp.x)/2,(y.fp.y+other.fp.y)/2,`${y.fp.ref} y ${other.fp.ref} se superponen`,[y.fp,other.fp]);
  });
 }
 // Connectivity.
 const links=analyzeConnectivity(board);
 for(const w of links.airwires)add('unconnected_items',(w.a.x+w.b.x)/2,(w.a.y+w.b.y)/2,`Red ${w.net}: falta unir ${fixed(w.length)} mm`,[],{net:w.net,a:w.a,b:w.b});
 const endpoints=new Map();
 const key=(p,l)=>`${Math.round(p.x*200)},${Math.round(p.y*200)},${l}`;
 for(const t of board.tracks)if(t.kind!=='via'){for(const p of [t.a,t.b]){const k=key(p,t.layer);endpoints.set(k,(endpoints.get(k)||0)+1);}}
 for(const t of board.tracks){
  if(t.kind==='via')continue;
  for(const p of [t.a,t.b]){
   if(endpoints.get(key(p,t.layer))>1)continue;
   let held=false;
   grid.query({minX:p.x-.01,minY:p.y-.01,maxX:p.x+.01,maxY:p.y+.01},other=>{
    if(other.owner===t||!other.layers.includes(t.layer))return;
    if(other.net===t.net&&shapeDistance(other.shape,{pts:[p],r:t.width/2})<=0){held=true;return false;}
   });
   if(!held&&!insideFill(board,p,t.layer,t.net))add('track_dangling',p.x,p.y,`Extremo libre en la red ${t.net||'sin nombre'}`,[t]);
  }
 }
 for(const zone of board.zones){
  if(zone.keepout){
   for(const layer of zone.layers)for(const t of board.tracks){
    if(zone.keepout.tracks&&t.kind!=='via'&&t.layer===layer&&(pointInRing(t.a,zone.outline)||pointInRing(t.b,zone.outline)))add('keepout',t.a.x,t.a.y,'Pista dentro de una zona prohibida',[t]);
    if(zone.keepout.vias&&t.kind==='via'&&pointInRing({x:t.x,y:t.y},zone.outline))add('keepout',t.x,t.y,'Vía dentro de una zona prohibida',[t]);
   }
   continue;
  }
  if(zone.outline.length>2&&!zoneFills(zone).length)add('zone_unfilled',zone.outline[0].x,zone.outline[0].y,`Zona ${zone.net||'sin red'} en ${zone.layers.join(', ')}: rellená con B`,[zone]);
 }
 for(const g of board.drawings)if(g.kind==='text'&&g.layer.endsWith('.SilkS')&&g.height<rules.minTextHeight-1e-6)add('text_height',g.x,g.y,`Texto de ${fixed(g.height)} mm: la serigrafía pide al menos ${rules.minTextHeight} mm`,[g]);
 if(netCurrent)for(const t of board.tracks){
  if(t.kind==='via'||!t.net||!Number.isFinite(netCurrent[t.net]))continue;
  const inner=/^In\d/.test(t.layer),need=ipcWidth(netCurrent[t.net],{oz:rules.copperOz,rise:rules.temperatureRise,internal:inner});
  if(t.width<need-1e-6){const p={x:(t.a.x+t.b.x)/2,y:(t.a.y+t.b.y)/2};add('track_current',p.x,p.y,`Red ${t.net}: ${fixed(netCurrent[t.net])} A piden ${fixed(need)} mm y la pista tiene ${fixed(t.width)} mm (IPC-2221, +${rules.temperatureRise} °C)`,[t],{net:t.net});}
 }
 if(netlist){
  const byPath=new Map(board.footprints.filter(f=>f.path).map(f=>[f.path.split('/').pop(),f])),byRef=new Map(board.footprints.map(f=>[f.ref,f]));
  const known=new Set();
  for(const part of netlist.parts){
   const fp=byPath.get(part.id)||byRef.get(part.ref);
   if(!fp){add('missing_footprint',0,0,`${part.ref} está en el esquema y no en la placa`);continue;}
   known.add(fp);
   for(const pad of fp.pads){
    if(!pad.number||!Object.hasOwn(part.pads,pad.number))continue;
    if((part.pads[pad.number]||'')!==pad.net)add('net_mismatch',pad.wx,pad.wy,`${part.ref}-${pad.number}: placa ${pad.net||'sin red'}, esquema ${part.pads[pad.number]||'sin red'}`,[pad]);
   }
  }
  for(const fp of board.footprints)if(fp.path&&!known.has(fp))add('extra_footprint',fp.x,fp.y,`${fp.ref} ya no está en el esquema`,[fp]);
 }
 return out;
}
function insideFill(board,p,layer,net){
 for(const zone of board.zones){
  if(zone.net!==net)continue;
  for(const fill of zoneFills(zone))if(fill.layer===layer&&pointInRing(p,fill.points))return true;
 }
 return false;
}
function nearest(a,b){
 const pa=a.anchor,pb=b.anchor;
 return {x:(pa.x+pb.x)/2,y:(pa.y+pb.y)/2};
}
export {classOf,padCenter,fpPoint,trackPoints};
