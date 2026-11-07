// Schematic to board: the netlist of a project, and the update that applies it to a
// board. Footprints are matched by the component id kept in their schematic path,
// which is the same link KiCad uses between a symbol and its footprint.
import {topology} from '../engine.mjs';
import {pins,format} from '../catalog.mjs';
import {extraPins} from '../pin-layouts.mjs';
import {packageFor,virtualTypes,shortedPins} from './part-map.mjs';
import {instantiate,buildFootprint} from './footprints.mjs';
import {setFootprintField,setFootprintProperty,setPadNets,readFootprint,placeFootprint,createBoard,makeGraphic,defaultLayerNames,FORMAT_VERSION} from './model.mjs';
import {quote,number,parseSexpr} from './sexpr.mjs';

const pinName=(c,i)=>extraPins[c.type]?.[i]?.name||String(i+1);
const valueText=c=>c.part||(c.value!==undefined&&c.value!==''&&c.unit?format(c.value,c.unit):c.type==='netlabel'?c.net:String(c.value??c.name??''));

export function schematicNetlist(project){
 const top=topology(project,{automaticReference:true});
 const parent=new Map(),find=a=>{while(parent.has(a)&&parent.get(a)!==a)a=parent.get(a);return a;},join=(a,b)=>{const x=find(a),y=find(b);if(x!==y)parent.set(x,y);};
 for(const c of project.components)for(const [a,b]of shortedPins[c.type]||[])join(top.cp[c.id][a],top.cp[c.id][b]);
 const names=new Map(),rank=new Map(),hasGround=project.components.some(c=>c.type==='ground');
 // Labels outrank pins and the first label found names its net. Between pins, KiCad
 // prefers one with a name over a bare pad number, then the alphabetically first.
 const bare=name=>name.includes('-Pad');
 const propose=(node,name,weight)=>{
  const key=find(node),current=rank.get(key)??-1;
  if(current<weight||(weight===0&&current===0&&(bare(names.get(key))!==bare(name)?!bare(name):name<names.get(key)))){names.set(key,name);rank.set(key,weight);}
 };
 if(hasGround)propose(-1,project.components.find(c=>c.type==='ground'&&c.netName)?.netName||'GND',3);
 for(const c of project.components)if(c.type==='netlabel')propose(top.cp[c.id][0],String(c.netName||c.net||c.ref),find(top.cp[c.id][0])===find(-1)?4:2);
 const parts=[],skipped=[],warnings=[],pinsOn=new Map();
 for(const c of project.components){
  if(virtualTypes.has(c.type)){if(!['ground','netlabel','note'].includes(c.type))skipped.push(c.ref);continue;}
  for(const node of top.cp[c.id]||[])pinsOn.set(find(node),(pinsOn.get(find(node))||0)+1);
  if(c.offBoard)continue;
  const count=pins(c).length,choice=packageFor(c,count);
  if(!choice){skipped.push(c.ref);continue;}
  const nodes=top.cp[c.id]||[];
  parts.push({c,choice,nodes});
  if(choice.generic)warnings.push({ref:c.ref,text:`${c.ref} no tiene encapsulado físico: se usa un conector de ${count} pines.`});
 }
 // A part imported from KiCad keeps KiCad's pin names, and its pin alone on a net is
 // "unconnected", as KiCad calls it.
 for(const {c,choice,nodes}of parts)nodes.forEach((node,i)=>{
  const pad=String(choice.pads[i]??i+1),label=c.pinNames?.[i]||'';
  const alone=!!c.pinNames&&(pinsOn.get(find(node))===1||!!c.ncPins?.includes(i)),open=alone?'unconnected-(':'Net-(';
  propose(node,label?`${open}${c.ref}-${label}${alone&&!label.endsWith(`-Pad${pad}`)?`-Pad${pad}`:''})`:`${open}${c.partOf||c.ref}-Pad${pad})`,0);
 });
 const netOf=node=>names.get(find(node))||'';
 const out=[];
 const used=new Map();
 for(const {c,choice,nodes}of parts){
  const pads={};
  nodes.forEach((node,i)=>{const pad=choice.pads[i];if(pad!==undefined)pads[pad]=netOf(node);used.set(netOf(node),(used.get(netOf(node))||0)+1);});
  for(const [pad,net]of Object.entries(choice.power||{})){pads[pad]=net;}
  for(const [pad,to]of Object.entries(choice.tie||{}))pads[pad]=pads[to]??'';
  const supplies=Object.values(choice.power||{}).filter(n=>n!=='GND'&&!n.startsWith('unconnected-('));
  if(supplies.length&&!project.components.some(o=>o.type==='netlabel'&&(supplies.includes(o.net)||supplies.includes(o.netName))))warnings.push({ref:c.ref,text:`${c.ref} usa alimentación que el esquema no dibuja (${[...new Set(supplies)].join(', ')}). Agregá una etiqueta de red con ese nombre.`});
  out.push({id:c.id,ref:c.ref,value:valueText(c),footprint:choice.id,pads,x:c.x,y:c.y,rotation:c.rotation||0,type:c.type,pinNames:nodes.map((_,i)=>pinName(c,i)),generic:!!choice.generic,partOf:c.partOf,...(c.symbolFields?{fields:c.symbolFields}:{})});
 }
 // The units of one part share a single footprint.
 const heads=new Map();
 for(let i=0;i<out.length;i++){
  const part=out[i];
  if(!part.partOf)continue;
  const head=heads.get(part.partOf);
  if(!head){part.ref=part.partOf;heads.set(part.partOf,part);continue;}
  Object.assign(head.pads,part.pads);head.pinNames.push(...part.pinNames);if(!head.fields&&part.fields)head.fields=part.fields;
  out.splice(i--,1);
 }
 // A net on a single pad connects nothing and would only clutter the board.
 for(const part of out)for(const [pad,net]of Object.entries(part.pads))if((used.get(net)||0)<2&&!Object.values(packageFor(project.components.find(c=>c.id===part.id),0)?.power||{}).includes(net)&&!net.startsWith('GND')&&net.startsWith('Net-('))part.pads[pad]='';
 return {parts:out,skipped,warnings,nets:[...new Set(out.flatMap(p=>Object.values(p.pads)).filter(Boolean))].sort()};
}

const footprintLayerDefs=[[0,'F.Cu','signal'],[2,'B.Cu','signal'],[9,'F.Adhes','user','F.Adhesive'],[11,'B.Adhes','user','B.Adhesive'],[13,'F.Paste','user'],[15,'B.Paste','user'],[5,'F.SilkS','user','F.Silkscreen'],[7,'B.SilkS','user','B.Silkscreen'],[1,'F.Mask','user'],[3,'B.Mask','user'],[17,'Dwgs.User','user','User.Drawings'],[19,'Cmts.User','user','User.Comments'],[21,'Eco1.User','user','User.Eco1'],[23,'Eco2.User','user','User.Eco2'],[25,'Edge.Cuts','user'],[27,'Margin','user'],[31,'F.CrtYd','user','F.Courtyard'],[29,'B.CrtYd','user','B.Courtyard'],[35,'F.Fab','user'],[33,'B.Fab','user']];
export function layerDefinitions(copper=2,user=0){
 const rows=footprintLayerDefs.map(row=>row.slice());
 const inner=[];
 for(let i=1;i<=copper-2;i++)inner.push([2+2*i,`In${i}.Cu`,'signal']);
 rows.splice(1,0,...inner);
 for(let i=1;i<=Math.min(9,user);i++)rows.push([37+2*i,`User.${i}`,'user']);
 return rows;
}
export function newBoard({copper=2,thickness=1.6,userLayers=0}={}){
 const board=createBoard(),defs=layerDefinitions(copper,userLayers);
 board.version=FORMAT_VERSION;
 board.head=[
  ['version',String(FORMAT_VERSION)],['generator','"circuitlab"'],['generator_version','"1.0"'],
  ['general',['thickness',number(thickness)],['legacy_teardrops','no']],['paper','"A4"'],
  ['layers',...defs.map(([id,name,type,user])=>user?[String(id),quote(name),type,quote(user)]:[String(id),quote(name),type])],
  ['setup',['pad_to_mask_clearance','0'],['allow_soldermask_bridges_in_footprints','no'],['tenting','front','back']],
 ];
 board.layers=defs.map(([id,name,type,user])=>({id,name,type,user:user||''}));
 return board;
}

const SCALE=.06,ORIGIN=100;
// Courtyard of an unplaced footprint, to spread parts out without overlaps.
function extent(fp){
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 const add=(x,y)=>{x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);};
 for(const g of fp.graphics)if(g.layer.endsWith('.CrtYd')){if(g.kind==='rect'){add(g.a.x,g.a.y);add(g.b.x,g.b.y);}else if(g.kind==='circle'){add(g.c.x-g.r,g.c.y-g.r);add(g.c.x+g.r,g.c.y+g.r);}else if(g.a){add(g.a.x,g.a.y);add(g.b.x,g.b.y);}}
 for(const p of fp.pads){add(p.x-p.w/2,p.y-p.h/2);add(p.x+p.w/2,p.y+p.h/2);}
 return {x0,y0,x1,y1};
}
function spread(items){
 for(let round=0;round<200;round++){
  let moved=false;
  for(let i=0;i<items.length;i++)for(let j=i+1;j<items.length;j++){
   const a=items[i],b=items[j],gap=1.2;
   const ox=Math.min(a.x+a.e.x1,b.x+b.e.x1)-Math.max(a.x+a.e.x0,b.x+b.e.x0)+gap,oy=Math.min(a.y+a.e.y1,b.y+b.e.y1)-Math.max(a.y+a.e.y0,b.y+b.e.y0)+gap;
   if(ox<=0||oy<=0)continue;
   moved=true;
   if(ox<oy){const d=ox/2*(a.x<=b.x?1:-1);if(!a.fixed)a.x-=a.fixed?0:d;if(!b.fixed)b.x+=d;}
   else{const d=oy/2*(a.y<=b.y?1:-1);if(!a.fixed)a.y-=d;if(!b.fixed)b.y+=d;}
  }
  if(!moved)break;
 }
}

// Applies a netlist. `resolve(id)` may supply footprints from a KiCad library.
// KiCad writes sheet paths and pin names into its net names. A net that already exists
// on the board under one of those forms is the same net, not a rename.
const automaticName=name=>/^(Net-\(|unconnected-\(|N\d+$)/.test(name);
const bareName=name=>name.split('/').pop().replace(/[^\p{L}\p{N}_+\-.]/gu,'_');
function alignNets(board,netlist){
 const pads=new Map(),votes=new Map();
 for(const fp of board.footprints)for(const p of fp.pads)if(p.number&&p.net)pads.set(`${fp.ref}\0${p.number}`,p.net);
 for(const part of netlist.parts)for(const [pad,net]of Object.entries(part.pads)){
  const current=pads.get(`${part.ref}\0${pad}`);
  if(!net||!current)continue;
  if(!votes.has(net))votes.set(net,new Map());
  votes.get(net).set(current,(votes.get(net).get(current)||0)+1);
 }
 const names=new Map();
 for(const [net,count]of votes){
  const [best]=[...count].sort((a,b)=>b[1]-a[1])[0];
  if(best!==net&&((automaticName(net)&&automaticName(best))||bareName(best).slice(0,22)===bareName(net).replace(/_\d+$/,'').slice(0,22)))names.set(net,best);
 }
 const footprints=new Map(board.footprints.map(fp=>[fp.ref,fp]));
 return {
  parts:netlist.parts.map(part=>{
   const next=Object.fromEntries(Object.entries(part.pads).map(([pad,net])=>[pad,names.get(net)??net]));
   // A pad KiCad left unconnected by design keeps its marker, drawn on the sheet or not.
   for(const p of footprints.get(part.ref)?.pads||[])if(p.net?.startsWith('unconnected-(')&&!next[p.number])next[p.number]=p.net;
   return {...part,pads:next};
  }),
  nets:[...new Set(netlist.nets.map(net=>names.get(net)??net))],
 };
}
// The schematic netlist with automatic names matched to the ones already on the board, so
// a check compares connections and reports a name only where Update would change it.
export function boardNetlist(board,netlist){return board?{...netlist,...alignNets(board,netlist)}:netlist;}
export async function syncBoard(board,sourceNetlist,{resolve=null,removeOrphans=false}={}){
 const netlist={...sourceNetlist,...alignNets(board,sourceNetlist)};
 const byPath=new Map(),byRef=new Map();
 for(const fp of board.footprints){if(fp.path)byPath.set(fp.path.split('/').pop(),fp);if(fp.ref)byRef.set(fp.ref,fp);}
 const report={added:[],updated:[],renamed:[],orphans:[],footprintChanged:[],missing:[],nets:0};
 const next=[],seen=new Set(),pending=[];
 const nets=new Set(board.nets);
 for(const name of netlist.nets)if(!nets.has(name)){nets.add(name);board.nets.push(name);report.nets++;}
 for(const part of netlist.parts){
  let fp=byPath.get(part.id)||byRef.get(part.ref);
  if(fp&&fp.lib!==part.footprint&&part.footprint){
   const node=await resolveNode(part.footprint,resolve);
   if(node){
    const fresh=instantiate(part.footprint,{ref:part.ref,value:part.value,x:fp.x,y:fp.y,rot:fp.rot,side:fp.side,path:'/'+part.id,node,board});
    seen.add(fp);fp=fresh;report.footprintChanged.push(part.ref);
   }
  }
  if(fp){
   seen.add(fp);
   if(fp.ref!==part.ref){fp=setFootprintField(fp,'Reference',part.ref,board);report.renamed.push(part.ref);}
   if(fp.value!==part.value){fp=setFootprintField(fp,'Value',part.value,board);report.updated.push(part.ref);}
   // The symbol's own fields travel with it, as KiCad copies them.
   const withFields=symbolFields(fp,part,board);
   if(withFields!==fp){fp=withFields;if(!report.updated.includes(part.ref))report.updated.push(part.ref);}
   if(!fp.path){const copy=structuredClone(fp.raw),at=copy.findIndex(item=>Array.isArray(item)&&item[0]==='attr');copy.splice(at<0?copy.length:at,0,['path',quote('/'+part.id)]);fp=readFootprint(copy,board);}
   const before=fp.pads.map(p=>p.net).join('\u0000');
   fp=setPadNets(fp,padAssignment(fp,part),board);
   if(fp.pads.map(p=>p.net).join('\u0000')!==before&&!report.updated.includes(part.ref))report.updated.push(part.ref);
   next.push(fp);
   continue;
  }
  const node=await resolveNode(part.footprint,resolve);
  if(!node){report.missing.push({ref:part.ref,footprint:part.footprint});continue;}
  pending.push({part,node});
 }
 for(const fp of board.footprints)if(!seen.has(fp)){
  // Mounting holes and fiducials belong to the board, not to the schematic.
  if(!fp.path){next.push(fp);continue;}
  report.orphans.push(fp.ref);
  if(!removeOrphans)next.push(fp);
 }
 if(pending.length){
  const minX=Math.min(...pending.map(p=>p.part.x)),minY=Math.min(...pending.map(p=>p.part.y));
  const anchor=boardBox(board,next);
  const originX=anchor?anchor.x1+12:ORIGIN,originY=anchor?anchor.y0:ORIGIN;
  const items=pending.map(({part,node})=>{
   const fp=readFootprint(node,board),rot=normalizedRotation(part.rotation);
   const e=rotatedExtent(extent(fp),rot);
   return {part,node,rot,e,x:originX+(part.x-minX)*SCALE,y:originY+(part.y-minY)*SCALE};
  });
  spread(items);
  for(const item of items){
   const snap=v=>Math.round(v/.635)*.635;
   let fp=instantiate(item.part.footprint,{ref:item.part.ref,value:item.part.value,x:snap(item.x),y:snap(item.y),rot:item.rot,path:'/'+item.part.id,node:item.node,board});
   fp=symbolFields(setPadNets(fp,padAssignment(fp,item.part),board),item.part,board);
   next.push(fp);report.added.push(item.part.ref);
  }
 }
 // Parts keep their place in the file, so an update only shows what changed.
 const rank=new Map(board.footprints.map((fp,i)=>[fp.ref,i]));
 board.footprints=next.map((fp,i)=>[rank.get(fp.ref)??board.footprints.length+i,fp]).sort((x,y)=>x[0]-y[0]).map(([,fp])=>fp);
 return report;
}
const symbolFields=(fp,part,board)=>{for(const [name,value]of Object.entries(part.fields||{}))fp=setFootprintProperty(fp,name,value,board);return fp;};
const normalizedRotation=rotation=>{const r=((-(rotation||0))%360+360)%360;return r>180?r-360:r;};
function rotatedExtent(e,rot){
 const a=rot*Math.PI/180,c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a)),w=(e.x1-e.x0),h=(e.y1-e.y0),cx=(e.x0+e.x1)/2,cy=(e.y0+e.y1)/2;
 const nw=w*c+h*s,nh=w*s+h*c,rx=cx*Math.cos(a)+cy*Math.sin(a),ry=-cx*Math.sin(a)+cy*Math.cos(a);
 return {x0:rx-nw/2,x1:rx+nw/2,y0:ry-nh/2,y1:ry+nh/2};
}
function boardBox(board,footprints){
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 const add=p=>{x0=Math.min(x0,p.x);y0=Math.min(y0,p.y);x1=Math.max(x1,p.x);y1=Math.max(y1,p.y);};
 for(const g of board.drawings)if(g.layer==='Edge.Cuts'){for(const p of [g.a,g.b,g.m,g.c,...(g.pts||[])].filter(Boolean))add(p);}
 for(const fp of footprints)add(fp);
 return x0===Infinity?null:{x0,y0,x1,y1};
}
async function resolveNode(id,resolve){
 const local=resolve?await resolve(id):null;
 return local||buildFootprint(id);
}
// Pads named after the part map; a footprint with other numbers keeps pin order.
function padAssignment(fp,part){
 const numbers=[...new Set(fp.pads.map(p=>p.number).filter(Boolean))],entries=Object.entries(part.pads);
 if(entries.every(([pad])=>numbers.includes(pad))){const out={};for(const n of numbers)out[n]=part.pads[n]??'';return out;}
 const out={};
 numbers.forEach((n,i)=>{out[n]=entries[i]?.[1]??'';});
 return out;
}
// Rectangular outline around the parts, as a starting point for the board shape.
export function addOutline(board,margin=3){
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 for(const fp of board.footprints){
  const e=rotatedExtent(extent(fp),fp.rot);
  x0=Math.min(x0,fp.x+e.x0);y0=Math.min(y0,fp.y+e.y0);x1=Math.max(x1,fp.x+e.x1);y1=Math.max(y1,fp.y+e.y1);
 }
 if(x0===Infinity){x0=100;y0=100;x1=150;y1=140;margin=0;}
 const snap=v=>Math.round(v*2)/2;
 const a={x:snap(x0-margin),y:snap(y0-margin)},b={x:snap(x1+margin),y:snap(y1+margin)};
 board.drawings.push(makeGraphic({kind:'rect',layer:'Edge.Cuts',width:.1,a,b}));
 return {a,b};
}
export {defaultLayerNames,placeFootprint,parseSexpr};
