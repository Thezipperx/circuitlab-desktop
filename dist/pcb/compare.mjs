// Compares two boards item by item: what one has and the other lacks, and what differs
// in what both have. It is how a copy is checked against its reference, by a person or by
// an assistant driving the editor, and it reads only the shared board model.
import {find,findAll,unquote,textOf} from './sexpr.mjs';
import {padCenter} from './geometry.mjs';
import {titleBlock} from './model.mjs';

const round=(v,d=4)=>{const f=10**d,r=Math.round(Number(v)*f)/f;return Object.is(r,-0)?0:r;};
const pt=p=>`${round(p.x)},${round(p.y)}`;
const angle=a=>{let v=round(Number(a)||0,3)%360;if(v<=-180)v+=360;if(v>180)v-=360;return v;};
const sample=(list,n=12)=>list.slice(0,n);

// A segment is the same whichever end it is written from.
const segmentKey=t=>{const [a,b]=[pt(t.a),pt(t.b)].sort();return `${t.layer}|${round(t.width)}|${t.net}|${a}|${b}`;};
const arcKey=t=>{const [a,b]=[pt(t.a),pt(t.b)].sort();return `${t.layer}|${round(t.width)}|${t.net}|${a}|${b}|${pt(t.m||{x:0,y:0})}`;};
const viaLayers=v=>(find(v.raw,'layers')||[]).slice(1).map(unquote).join('+');
const viaKey=v=>`${pt(v)}|${round(v.size)}|${round(v.drill)}|${v.net}|${viaLayers(v)}`;
const zoneSettings=z=>{
 const fill=find(z.raw,'fill')||[],keep=find(z.raw,'keepout');
 const num=(node,name)=>{const n=node&&find(node,name);return n?round(n[1]):null;};
 return {net:z.net,layers:z.layers.join('+'),keepout:keep?keep.slice(1).map(k=>`${k[0]}=${k[1]}`).join(' '):'',priority:z.priority||0,clearance:round(z.clearance),minThickness:round(z.minThickness),
  connect:(find(z.raw,'connect_pads')||[]).slice(1).filter(x=>!Array.isArray(x)).join(' ')||'thermal',thermalGap:num(fill,'thermal_gap'),thermalBridge:num(fill,'thermal_bridge_width'),
  islands:num(fill,'island_removal_mode')??0,hatch:fill.includes('hatched')?'hatched':'solid',name:textOf(z.raw,'name')};
};
const zoneKey=z=>{const s=zoneSettings(z);return `${s.net}|${s.layers}|${s.keepout?'keepout':'copper'}|${z.outline.map(pt).join(' ')}`;};
const graphicKey=g=>{
 const pts=g.kind==='circle'?[pt(g.c),round(g.r)]:g.kind==='text'?[pt(g),JSON.stringify(g.text)]:[g.a&&pt(g.a),g.m&&pt(g.m),g.b&&pt(g.b),...(g.pts||[]).map(pt)].filter(Boolean);
 // A line or an arc drawn the other way round is the same stroke.
 if((g.kind==='line'||g.kind==='arc')&&pts.length>=2&&pts[0]>pts[pts.length-1])pts.reverse();
 return `${g.layer}|${g.kind}|${round(g.width??0)}|${pts.join(' ')}`;
};
function match(ours,theirs,key){
 const pool=new Map();
 for(const item of theirs){const k=key(item);if(!pool.has(k))pool.set(k,[]);pool.get(k).push(item);}
 const missing=[],extra=[],pairs=[];
 for(const item of ours){const k=key(item),list=pool.get(k);if(list?.length)pairs.push([item,list.shift()]);else extra.push(item);}
 for(const list of pool.values())missing.push(...list);
 return {pairs,missing,extra};
}
// What a footprint carries besides its position: fields, pads and drawings, so that a
// footprint taken from a different library version shows up as different.
function footprintDetail(fp){
 const fields={};
 for(const p of findAll(fp.raw,'property')){
  const at=find(p,'at'),hidden=!!find(p,'hide')||!!(find(p,'effects')&&find(find(p,'effects'),'hide'));
  fields[unquote(p[1])]={value:unquote(p[2]),at:at?`${round(at[1],3)},${round(at[2],3)},${angle(at[3]||0)}`:'',hidden};
 }
 // Pad settings that override the zone and the class count too: they change the copper.
 const own=v=>Number.isFinite(v)?round(v,3):'';
 const pads=fp.pads.map(p=>`${p.number}|${p.type}|${p.shape}|${round(p.x,3)},${round(p.y,3)}|${round(p.w,3)}x${round(p.h,3)}|zona ${own(p.zoneConnect)}|alivio ${own(p.thermalGap)}/${own(p.thermalWidth)}|sep ${own(p.clearance)}|máscara ${own(p.maskMargin)}|pasta ${own(p.pasteMargin)}/${own(p.pasteRatio)}`).sort();
 const drawings={};
 for(const g of fp.graphics||[])drawings[g.layer]=(drawings[g.layer]||0)+1;
 return {fields,pads,drawings,attr:(find(fp.raw,'attr')||[]).slice(1).sort().join(' ')};
}

export function compareBoards(ours,theirs){
 const out={};
 // Footprints, by reference.
 const byRef=new Map(theirs.footprints.map(f=>[f.ref,f]));
 const placed=[],moved=[],padNets=[],libraries=[],fieldDiffs=[],padDiffs=[],other=[];
 for(const fp of ours.footprints){
  const ref=byRef.get(fp.ref);
  if(!ref)continue;
  byRef.delete(fp.ref);placed.push(fp.ref);
  const dx=round(fp.x-ref.x),dy=round(fp.y-ref.y),drot=angle(fp.rot-ref.rot);
  if(dx||dy||drot||fp.layer!==ref.layer)moved.push({ref:fp.ref,dx,dy,drot,side:fp.layer===ref.layer?'':`${fp.layer}≠${ref.layer}`});
  if(fp.lib!==ref.lib)libraries.push({ref:fp.ref,ours:fp.lib,theirs:ref.lib});
  const nets=new Map(ref.pads.map(p=>[`${p.number}@${pt(padCenter(p))}`,p.net]));
  for(const p of fp.pads){const k=`${p.number}@${pt(padCenter(p))}`;if(nets.has(k)&&nets.get(k)!==p.net)padNets.push({ref:fp.ref,pad:p.number,ours:p.net,theirs:nets.get(k)});}
  const a=footprintDetail(fp),b=footprintDetail(ref);
  for(const name of new Set([...Object.keys(a.fields),...Object.keys(b.fields)])){
   const x=a.fields[name],y=b.fields[name];
   if(JSON.stringify(x)!==JSON.stringify(y))fieldDiffs.push({ref:fp.ref,field:name,ours:x||null,theirs:y||null});
  }
  if(a.pads.join()!==b.pads.join())padDiffs.push({ref:fp.ref,ours:a.pads.filter(p=>!b.pads.includes(p)).slice(0,4),theirs:b.pads.filter(p=>!a.pads.includes(p)).slice(0,4)});
  if(JSON.stringify(a.drawings)!==JSON.stringify(b.drawings)||a.attr!==b.attr||!!fp.locked!==!!ref.locked)other.push({ref:fp.ref,drawings:JSON.stringify(a.drawings)===JSON.stringify(b.drawings)?'':'distintos',attr:a.attr===b.attr?'':`${a.attr}≠${b.attr}`,locked:!!fp.locked===!!ref.locked?'':`${!!fp.locked}≠${!!ref.locked}`});
 }
 const extraRefs=ours.footprints.filter(f=>!placed.includes(f.ref)).map(f=>f.ref);
 out.footprints={reference:theirs.footprints.length,matched:placed.length,missing:[...byRef.keys()],extra:extraRefs,moved:sample(moved,20),movedCount:moved.length,library:sample(libraries),libraryCount:libraries.length,padNets:sample(padNets),padNetCount:padNets.length,fields:sample(fieldDiffs,20),fieldCount:fieldDiffs.length,pads:sample(padDiffs),padCount:padDiffs.length,other:sample(other),otherCount:other.length};
 // Copper.
 const describeTrack=t=>({layer:t.layer,width:t.width,net:t.net,a:t.a,b:t.b});
 for(const [name,kind,key,describe]of [['segments','segment',segmentKey,describeTrack],['arcs','arc',arcKey,describeTrack],['vias','via',viaKey,v=>({x:v.x,y:v.y,size:v.size,drill:v.drill,net:v.net,layers:viaLayers(v)})]]){
  const r=match(ours.tracks.filter(t=>t.kind===kind),theirs.tracks.filter(t=>t.kind===kind),key);
  out[name]={reference:r.pairs.length+r.missing.length,matched:r.pairs.length,missing:r.missing.length,extra:r.extra.length,missingSample:sample(r.missing.map(describe)),extraSample:sample(r.extra.map(describe))};
 }
 // Zones: the same outline on the same layers and net, then every setting.
 {
  const r=match(ours.zones,theirs.zones,zoneKey),settings=[];
  for(const [a,b]of r.pairs){const x=zoneSettings(a),y=zoneSettings(b);for(const k of Object.keys(y))if(x[k]!==y[k])settings.push({zone:`${y.net||'(sin red)'} ${y.layers}`,setting:k,ours:x[k],theirs:y[k]});}
  out.zones={reference:theirs.zones.length,matched:r.pairs.length,missing:r.missing.map(z=>zoneSettings(z)),extra:r.extra.map(z=>zoneSettings(z)),settings};
 }
 {
  const r=match(ours.drawings,theirs.drawings,graphicKey);
  out.drawings={reference:theirs.drawings.length,matched:r.pairs.length,missing:r.missing.map(graphicKey),extra:r.extra.map(graphicKey)};
 }
 // Nets in use on either board.
 const used=b=>new Set([...b.footprints.flatMap(f=>f.pads.map(p=>p.net)),...b.tracks.map(t=>t.net),...b.zones.map(z=>z.net)].filter(Boolean));
 const na=used(ours),nb=used(theirs);
 out.nets={reference:nb.size,ours:na.size,missing:sample([...nb].filter(n=>!na.has(n)),20),extra:sample([...na].filter(n=>!nb.has(n)),20)};
 // Setup: the title block and the layer table.
 const layers=b=>b.layers.map(l=>`${l.id} ${l.name} ${l.type}`).join(', ');
 const ta=JSON.stringify(titleBlock(ours)),tb=JSON.stringify(titleBlock(theirs));
 out.setup={titleBlock:ta===tb?'igual':{ours:titleBlock(ours),theirs:titleBlock(theirs)},layers:layers(ours)===layers(theirs)?'igual':{ours:layers(ours),theirs:layers(theirs)}};
 const f=out.footprints;
 out.identical=out.setup.titleBlock==='igual'&&out.setup.layers==='igual'&&!f.missing.length&&!f.extra.length&&!f.movedCount&&!f.libraryCount&&!f.padNetCount&&!f.fieldCount&&!f.padCount&&!f.otherCount
  &&['segments','arcs','vias'].every(k=>!out[k].missing&&!out[k].extra)&&!out.zones.missing.length&&!out.zones.extra.length&&!out.zones.settings.length&&!out.drawings.missing.length&&!out.drawings.extra.length;
 return out;
}
