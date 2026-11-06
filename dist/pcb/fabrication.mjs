// Manufacturing output: RS-274X with X2 attributes, Excellon, BOM, placement, ZIP.
// Gerber y grows upwards, the board's grows downwards: y is negated here, as KiCad does.
import {padRings,onLayer,holeShape,isThrough,trackPoints,graphicPoints,padCenter} from './geometry.mjs';
import {rotatePoint,zoneFills} from './model.mjs';
import {fpTextStrokes,boardTextStrokes} from './render.mjs';
import {copperLayers} from './connectivity.mjs';
import {boardOutline} from './drc.mjs';
import {numberOf} from './sexpr.mjs';

const coord=v=>String(Math.round(v*1e6));
const ax=x=>'X'+coord(x),ay=y=>'Y'+coord(-y);
const stamp=()=>new Date().toISOString().replace(/\.\d+Z$/,'Z');

class GerberWriter{
 constructor(attributes){this.apertures=new Map();this.body=[];this.attributes=attributes;this.polarity='D';this.current=0;}
 aperture(template){
  let code=this.apertures.get(template);
  if(!code){code=10+this.apertures.size;this.apertures.set(template,code);}
  if(code!==this.current){this.body.push(`D${code}*`);this.current=code;}
 }
 round(width){this.aperture(`C,${Math.max(width,.001).toFixed(6)}`);}
 flash(x,y){this.body.push(`${ax(x)}${ay(y)}D03*`);}
 line(points,closed=false){
  if(points.length<2)return;
  this.body.push(`${ax(points[0].x)}${ay(points[0].y)}D02*`);
  for(let i=1;i<points.length;i++)this.body.push(`${ax(points[i].x)}${ay(points[i].y)}D01*`);
  if(closed)this.body.push(`${ax(points[0].x)}${ay(points[0].y)}D01*`);
 }
 region(points){
  if(points.length<3)return;
  this.body.push('G36*',`${ax(points[0].x)}${ay(points[0].y)}D02*`);
  for(let i=1;i<points.length;i++)this.body.push(`${ax(points[i].x)}${ay(points[i].y)}D01*`);
  this.body.push(`${ax(points[0].x)}${ay(points[0].y)}D01*`,'G37*');
 }
 finish(){
  const head=[...this.attributes,'%FSLAX46Y46*%','%MOMM*%','%LPD*%','G01*'];
  for(const [template,code]of this.apertures)head.push(`%ADD${code}${template}*%`);
  return [...head,...this.body,'M02*',''].join('\n');
 }
}
function header(board,fileFunction,polarity='Positive'){
 return ['%TF.GenerationSoftware,CircuitLab,Studio,1.0*%',`%TF.CreationDate,${stamp()}*%`,`%TF.FileFunction,${fileFunction}*%`,`%TF.FilePolarity,${polarity}*%`];
}
const axisAligned=angle=>{const a=((angle%180)+180)%180;return a===0?0:a===90?90:null;};
function padFlash(g,pad,expand){
 const a=axisAligned(pad.angle),c=padCenter(pad),w=pad.w+2*expand,h=pad.h+2*expand;
 if(w<=0||h<=0)return;
 if(pad.shape==='circle'){g.aperture(`C,${w.toFixed(6)}`);g.flash(c.x,c.y);return;}
 if(a!==null&&(pad.shape==='rect'&&expand<=0||pad.shape==='oval')){
  const [sx,sy]=a===90?[h,w]:[w,h];
  g.aperture(`${pad.shape==='rect'?'R':'O'},${sx.toFixed(6)}X${sy.toFixed(6)}`);g.flash(c.x,c.y);return;
 }
 for(const ring of padRings(pad,expand))g.region(ring);
}
function drawGraphic(g,item,fp=null){
 const {pts,closed}=graphicPoints(item,fp);
 if(pts.length<2)return;
 if(closed&&item.fill)g.region(pts);
 if(item.width>0){g.round(item.width);g.line(pts,closed);}
 else if(!item.fill){g.round(.05);g.line(pts,closed);}
}
function drawLayerArt(g,board,layer){
 for(const fp of board.footprints){
  for(const item of fp.graphics)if(item.layer===layer)drawGraphic(g,item,fp);
  for(const t of fp.texts){
   if(t.layer!==layer||t.hidden)continue;
   g.round(t.thickness);
   for(const run of fpTextStrokes(fp,t))g.line(run);
  }
 }
 for(const item of board.drawings){
  if(item.layer!==layer)continue;
  if(item.kind==='text'){g.round(item.thickness);for(const run of boardTextStrokes(item))g.line(run);}
  else drawGraphic(g,item);
 }
}
function copperGerber(board,layer,index,total){
 const position=index===0?'Top':index===total-1?'Bot':'Inr';
 const g=new GerberWriter(header(board,`Copper,L${index+1},${position}`));
 for(const zone of board.zones){
  if(zone.keepout)continue;
  for(const fill of zoneFills(zone))if(fill.layer===layer)g.region(fill.points);
 }
 for(const t of board.tracks){
  if(t.kind==='via')continue;
  if(t.layer===layer){g.round(t.width);g.line(trackPoints(t));}
 }
 for(const t of board.tracks){
  if(t.kind!=='via')continue;
  if(t.viaType==='through'||t.layers.includes(layer)){g.aperture(`C,${t.size.toFixed(6)}`);g.flash(t.x,t.y);}
 }
 drawLayerArt(g,board,layer);
 for(const fp of board.footprints)for(const pad of fp.pads){
  if(pad.type==='np_thru_hole'||!onLayer(pad.layers,layer))continue;
  padFlash(g,pad,0);
 }
 return g.finish();
}
const setupValue=(board,name)=>{const setup=board.head.find(h=>h[0]==='setup');return setup?numberOf(setup,name,1,NaN):NaN;};
const firstNumber=(...values)=>values.find(Number.isFinite)??0;
const footprintValue=(fp,name)=>numberOf(fp.raw,name,1,NaN);
function maskGerber(board,side,clearance){
 const layer=side==='F'?'F.Mask':'B.Mask';
 const g=new GerberWriter(header(board,`Soldermask,${side==='F'?'Top':'Bot'}`,'Negative'));
 for(const fp of board.footprints)for(const pad of fp.pads){
  if(!onLayer(pad.layers,layer))continue;
  padFlash(g,pad,firstNumber(pad.maskMargin,footprintValue(fp,'solder_mask_margin'),clearance||NaN,setupValue(board,'pad_to_mask_clearance')));
 }
 drawLayerArt(g,board,layer);
 return g.finish();
}
function pasteGerber(board,side){
 const layer=side==='F'?'F.Paste':'B.Paste';
 const g=new GerberWriter(header(board,`Paste,${side==='F'?'Top':'Bot'}`));
 for(const fp of board.footprints)for(const pad of fp.pads){
  if(!onLayer(pad.layers,layer)||isThrough(pad))continue;
  const margin=firstNumber(pad.pasteMargin,footprintValue(fp,'solder_paste_margin'),setupValue(board,'pad_to_paste_clearance'));
  const ratio=firstNumber(pad.pasteRatio,footprintValue(fp,'solder_paste_margin_ratio'),footprintValue(fp,'solder_paste_ratio'),setupValue(board,'pad_to_paste_clearance_ratio'));
  const shrink=margin+ratio*Math.min(pad.w,pad.h);
  padFlash(g,pad,shrink);
 }
 drawLayerArt(g,board,layer);
 return g.finish();
}
function artGerber(board,layer,fileFunction){
 const g=new GerberWriter(header(board,fileFunction));
 drawLayerArt(g,board,layer);
 return g.finish();
}

// Excellon. Plated and unplated holes go to separate files, as boardhouses expect.
function drillFile(board,plated){
 const tools=new Map();
 const add=(diameter,hole)=>{const key=diameter.toFixed(3);if(!tools.has(key))tools.set(key,[]);tools.get(key).push(hole);};
 for(const fp of board.footprints)for(const pad of fp.pads){
  const shape=holeShape(pad);
  if(!shape)continue;
  if((pad.type==='thru_hole')!==plated)continue;
  add(shape.r*2,shape.pts.length===2?{a:shape.pts[0],b:shape.pts[1]}:{x:pad.wx,y:pad.wy});
 }
 if(plated)for(const t of board.tracks)if(t.kind==='via')add(t.drill,{x:t.x,y:t.y});
 const n=v=>Number(v.toFixed(4));
 const lines=['M48',`; DRILL file {CircuitLab Studio} date ${stamp()}`,'; FORMAT={-:-/ absolute / metric / decimal}',`; #@! TF.GenerationSoftware,CircuitLab,Studio,1.0`,`; #@! TF.FileFunction,${plated?'Plated':'NonPlated'},1,${copperLayers(board).length},${plated?'PTH':'NPTH'}`,'FMAT,2','METRIC'];
 const order=[...tools.keys()].sort((a,b)=>Number(a)-Number(b));
 order.forEach((key,i)=>lines.push(`T${i+1}C${key}`));
 lines.push('%','G90','G05');
 order.forEach((key,i)=>{
  lines.push(`T${i+1}`);
  for(const h of tools.get(key)){
   if(h.a)lines.push(`X${n(h.a.x)}Y${n(-h.a.y)}G85X${n(h.b.x)}Y${n(-h.b.y)}`);
   else lines.push(`X${n(h.x)}Y${n(-h.y)}`);
  }
 });
 lines.push('T0','M30','');
 return {text:lines.join('\n'),count:order.reduce((s,k)=>s+tools.get(k).length,0),tools:order.length};
}
const csv=rows=>rows.map(r=>r.map(v=>{const s=String(v??'');return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;}).join(',')).join('\r\n')+'\r\n';
function bomRows(board,parts=new Map()){
 const groups=new Map();
 for(const fp of board.footprints){
  if(fp.attrs.includes('exclude_from_bom')||fp.ref.startsWith('REF'))continue;
  const key=fp.value+'\u0000'+fp.lib,row=groups.get(key)||{value:fp.value,footprint:fp.lib,refs:[],mpn:parts.get(fp.ref)||''};
  row.refs.push(fp.ref);groups.set(key,row);
 }
 const natural=(a,b)=>a.localeCompare(b,undefined,{numeric:true});
 const rows=[...groups.values()].sort((a,b)=>natural(a.refs.sort(natural)[0],b.refs.sort(natural)[0]));
 return rows;
}
export function bomCsv(board,parts){
 return csv([['Referencias','Cantidad','Valor','Huella','Modelo'],...bomRows(board,parts).map(r=>[r.refs.join(' '),r.refs.length,r.value,r.footprint.split(':').pop(),r.mpn])]);
}
function origin(board){
 const o=boardOutline(board);
 let x=Infinity,y=-Infinity;
 for(const loop of o.loops)for(const p of loop){if(p.x<x)x=p.x;if(p.y>y)y=p.y;}
 return Number.isFinite(x)?{x,y}:{x:0,y:0};
}
export function placementCsv(board){
 const o=origin(board),rows=[['Ref','Val','Package','PosX','PosY','Rot','Side']];
 const list=board.footprints.filter(f=>!f.attrs.includes('exclude_from_pos_files')&&(f.attrs.includes('smd')||f.pads.some(p=>p.type==='smd'))).sort((a,b)=>a.ref.localeCompare(b.ref,undefined,{numeric:true}));
 for(const fp of list)rows.push([fp.ref,fp.value,fp.lib.split(':').pop(),(fp.x-o.x).toFixed(4),(o.y-fp.y).toFixed(4),(((fp.rot%360)+360)%360).toFixed(4),fp.layer==='B.Cu'?'bottom':'top']);
 return csv(rows);
}

// All files of a fabrication package, keyed by name.
export function fabricationFiles(board,{name='placa',maskClearance=0,parts}={}){
 const safe=String(name).replace(/[^\p{L}\p{N}_.-]+/gu,'_')||'placa',files=new Map();
 const layers=copperLayers(board);
 const ext=layer=>layer==='F.Cu'?'F_Cu':layer==='B.Cu'?'B_Cu':layer.replace('.','_');
 layers.forEach((layer,i)=>files.set(`${safe}-${ext(layer)}.gbr`,copperGerber(board,layer,i,layers.length)));
 for(const side of ['F','B']){
  files.set(`${safe}-${side}_Mask.gbr`,maskGerber(board,side,maskClearance));
  files.set(`${safe}-${side}_Paste.gbr`,pasteGerber(board,side));
  files.set(`${safe}-${side}_Silkscreen.gbr`,artGerber(board,side+'.SilkS',`Legend,${side==='F'?'Top':'Bot'}`));
 }
 files.set(`${safe}-Edge_Cuts.gbr`,artGerber(board,'Edge.Cuts','Profile,NP'));
 files.set(`${safe}-PTH.drl`,drillFile(board,true).text);
 files.set(`${safe}-NPTH.drl`,drillFile(board,false).text);
 files.set(`${safe}-BOM.csv`,bomCsv(board,parts));
 files.set(`${safe}-CPL.csv`,placementCsv(board));
 return files;
}
export function boardStats(board){
 const o=boardOutline(board);
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(const loop of o.loops)for(const p of loop){if(p.x<minX)minX=p.x;if(p.x>maxX)maxX=p.x;if(p.y<minY)minY=p.y;if(p.y>maxY)maxY=p.y;}
 const pth=drillFile(board,true),npth=drillFile(board,false);
 return {width:Number.isFinite(minX)?maxX-minX:0,height:Number.isFinite(minX)?maxY-minY:0,layers:copperLayers(board).length,footprints:board.footprints.length,tracks:board.tracks.filter(t=>t.kind!=='via').length,vias:board.tracks.filter(t=>t.kind==='via').length,holes:pth.count+npth.count,tools:pth.tools+npth.tools,smd:board.footprints.filter(f=>f.attrs.includes('smd')).length};
}

// ---- ZIP (stored) ---------------------------------------------------------------
const crcTable=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
function crc32(bytes){let c=~0;for(let i=0;i<bytes.length;i++)c=crcTable[(c^bytes[i])&255]^(c>>>8);return (~c)>>>0;}
export function zipFiles(files){
 const encoder=new TextEncoder(),chunks=[],central=[];
 let offset=0;
 const now=new Date(),time=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1),date=((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
 const word=(view,at,v)=>view.setUint16(at,v,true),long=(view,at,v)=>view.setUint32(at,v,true);
 for(const [name,content]of files){
  const data=typeof content==='string'?encoder.encode(content):content,path=encoder.encode(name),crc=crc32(data);
  const head=new DataView(new ArrayBuffer(30));
  long(head,0,0x04034b50);word(head,4,20);word(head,6,0x0800);word(head,8,0);word(head,10,time);word(head,12,date);long(head,14,crc);long(head,18,data.length);long(head,22,data.length);word(head,26,path.length);word(head,28,0);
  chunks.push(new Uint8Array(head.buffer),path,data);
  const dir=new DataView(new ArrayBuffer(46));
  long(dir,0,0x02014b50);word(dir,4,20);word(dir,6,20);word(dir,8,0x0800);word(dir,10,0);word(dir,12,time);word(dir,14,date);long(dir,16,crc);long(dir,20,data.length);long(dir,24,data.length);word(dir,28,path.length);long(dir,42,offset);
  central.push(new Uint8Array(dir.buffer),path);
  offset+=30+path.length+data.length;
 }
 const size=central.reduce((s,c)=>s+c.length,0),end=new DataView(new ArrayBuffer(22));
 long(end,0,0x06054b50);word(end,8,files.size);word(end,10,files.size);long(end,12,size);long(end,16,offset);
 const parts=[...chunks,...central,new Uint8Array(end.buffer)],out=new Uint8Array(parts.reduce((s,c)=>s+c.length,0));
 let at=0;
 for(const c of parts){out.set(c,at);at+=c.length;}
 return out;
}
export {rotatePoint};
