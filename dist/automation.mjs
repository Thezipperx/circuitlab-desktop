// Commands for an assistant or a script. Each one does what a control of the interface
// does, through the same code, and names that control in `ui`; a command whose control
// does not exist yet says so in `gap`, so the list doubles as an inventory of what the
// editor can and cannot do. Arguments and results are plain JSON.
import {schematicNetlist,syncBoard} from './pcb/sync.mjs';
import {readBoard,writeBoard,placeFootprint,flipFootprint,setFootprintField,readFootprint,makeSegment,makeVia,readZone,setAttr,zoneConnectName,titleBlock,setTitleBlock,setUserLayers} from './pcb/model.mjs';
import {instantiate} from './pcb/footprints.mjs';
import {normalizeRules} from './pcb/rules.mjs';
import {compareBoards} from './pcb/compare.mjs';
import {copperLayers} from './pcb/connectivity.mjs';
import {padCenter,onLayer} from './pcb/geometry.mjs';
import {find,remove} from './pcb/sexpr.mjs';

export const AUTOMATION_VERSION=1;

const workspace=()=>{const w=globalThis.circuitlabPcb;if(!w)throw Error('El editor de placas no está listo.');return w;};
const boardOf=w=>{if(!w.board)w.ensureBoard?.();if(!w.board)throw Error('No hay placa. Creá una con pcb.new o abrí un proyecto KiCad.');return w.board;};
const fail=text=>{throw Error(text);};
const isNum=v=>typeof v==='number'&&Number.isFinite(v);
const num=(v,name,{min=-1e6,max=1e6}={})=>{if(!isNum(v)||v<min||v>max)fail(`${name} debe ser un número entre ${min} y ${max}.`);return v;};
const opt=(v,name,limits)=>v===undefined?undefined:num(v,name,limits);
const point=(p,name)=>{const v=Array.isArray(p)?{x:p[0],y:p[1]}:p;if(!v||!isNum(v.x)||!isNum(v.y))fail(`${name} debe ser un punto {x,y} o [x,y] en mm.`);return {x:v.x,y:v.y};};
const points=(list,name,min=2)=>{if(!Array.isArray(list)||list.length<min||list.length>5000)fail(`${name} necesita entre ${min} y 5000 puntos.`);return list.map((p,i)=>point(p,`${name}[${i}]`));};
const text=(v,name,max=255)=>{if(typeof v!=='string'||v.length>max)fail(`${name} debe ser texto de hasta ${max} caracteres.`);return v;};
const copper=(b,layer)=>{const list=copperLayers(b);if(!list.includes(layer))fail(`Capa de cobre desconocida: ${layer}. Hay: ${list.join(', ')}.`);return layer;};
const anyLayer=(b,layer)=>{if(!b.layers.some(l=>l.name===layer))fail(`Capa desconocida: ${layer}.`);return layer;};
const footprintByRef=(b,ref)=>b.footprints.find(f=>f.ref===ref)||fail(`No hay ninguna huella ${ref}.`);
const round=v=>Math.round(v*1e4)/1e4;
const plainPoint=p=>({x:round(p.x),y:round(p.y)});

// The net under a point, as the routing tool finds it: a pad on that layer, a via, or the
// end of a track.
function netAt(b,p,layer){
 for(const fp of b.footprints)for(const pad of fp.pads){
  if(!onLayer(pad.layers,layer))continue;
  const c=padCenter(pad);
  if(Math.hypot(c.x-p.x,c.y-p.y)<=Math.max(.001,Math.min(pad.w,pad.h)/2))return pad.net;
 }
 for(const t of b.tracks){
  if(t.kind==='via'){if(Math.hypot(t.x-p.x,t.y-p.y)<=t.size/2)return t.net;continue;}
  if(t.layer!==layer)continue;
  for(const q of [t.a,t.b])if(Math.hypot(q.x-p.x,q.y-p.y)<=.001)return t.net;
 }
 return '';
}
function stats(w){
 const b=w.board;
 if(!b)return null;
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 for(const g of b.drawings)if(g.layer==='Edge.Cuts')for(const p of [g.a,g.b,g.m,...(g.pts||[]),...(g.c?[{x:g.c.x-g.r,y:g.c.y-g.r},{x:g.c.x+g.r,y:g.c.y+g.r}]:[])].filter(Boolean)){x0=Math.min(x0,p.x);y0=Math.min(y0,p.y);x1=Math.max(x1,p.x);y1=Math.max(y1,p.y);}
 w.editor.refreshLinks?.();
 return {width:x0===Infinity?0:round(x1-x0),height:x0===Infinity?0:round(y1-y0),copperLayers:copperLayers(b),footprints:b.footprints.length,segments:b.tracks.filter(t=>t.kind==='segment').length,arcs:b.tracks.filter(t=>t.kind==='arc').length,vias:b.tracks.filter(t=>t.kind==='via').length,zones:b.zones.length,drawings:b.drawings.length,nets:b.nets.filter(Boolean).length,unrouted:w.editor.links?.open??0};
}
// Text fields weigh more than the rest of a footprint together, so they come only when asked for.
const textStyle=t=>{const align=(t.justify||[]).filter(w=>w!=='mirror');return {x:t.x,y:t.y,angle:t.angle,size:t.height,layer:t.layer,hidden:t.hidden,...(align.length?{justify:align.join(' ')}:{})};};
const footprintInfo=(fp,{pads=false,texts=false}={})=>({ref:fp.ref,value:fp.value,lib:fp.lib,x:round(fp.x),y:round(fp.y),rot:fp.rot,side:fp.layer,locked:!!fp.locked,fromSchematic:!!fp.path,boardOnly:fp.attrs.includes('board_only'),
 ...(texts?{fields:Object.fromEntries(fp.texts.filter(t=>t.field).map(t=>[t.field,textStyle(t)]))}:{}),
 ...(pads?{pads:fp.pads.map(p=>({number:p.number,net:p.net,zoneConnect:zoneConnectName(p.zoneConnect),...plainPoint(padCenter(p))}))}:{})});
const fieldStyle=(style,name)=>{
 if(!style||typeof style!=='object')fail(`${name} debe ser un objeto {x, y, angle, size, thickness, layer, hidden}.`);
 const out={};
 for(const k of ['x','y','angle'])if(style[k]!==undefined)out[k]=num(style[k],`${name}.${k}`);
 for(const k of ['size','thickness'])if(style[k]!==undefined)out[k]=num(style[k],`${name}.${k}`,{min:.01,max:50});
 if(style.size!==undefined&&style.thickness===undefined)out.thickness=Math.round(style.size*150)/1000;
 if(style.layer!==undefined)out.layer=text(style.layer,`${name}.layer`,40);
 if(style.hidden!==undefined)out.hidden=!!style.hidden;
 if(style.justify!==undefined){const words=(Array.isArray(style.justify)?style.justify:String(style.justify).split(/s+/)).filter(Boolean);if(words.some(w=>!['left','right','center','top','bottom'].includes(w)))fail(name+'.justify admite left, right, center, top y bottom.');out.justify=words.filter(w=>w!=='center').join(' ');}
 return out;
};
// Edits go through the editor so that each one is a step of the undo history, as from the panel.
const edit=(w,item,fn)=>w.editor.setItem(item,fn);

const commands={};
const define=(name,spec)=>{commands[name]={name,...spec};};

// ---- general -------------------------------------------------------------------------
define('help',{summary:'Lista los comandos con sus parámetros y el control de la interfaz que hace lo mismo.',ui:'Ayuda',params:{name:'texto · opcional, un comando'},
 run:({name}={})=>name?describe(commands[name]||fail(`No existe el comando ${name}.`)):Object.values(commands).map(describe)});
define('app.info',{summary:'Estado: vista, proyecto abierto y resumen de la placa.',ui:'Barra de estado y panel Placa',params:{},
 run:()=>{const w=workspace(),p=w.api.project();return {automation:AUTOMATION_VERSION,mode:w.mode,project:{name:p.name,components:p.components.length,pages:p.pages?.length||1},board:stats(w)};}});
define('view.mode',{summary:'Cambia de vista: schematic, pcb o 3d.',ui:'Selector Esquema · PCB · 3D (F6, F7, F8)',params:{mode:'schematic | pcb | 3d'},
 run:async({mode})=>{if(!['schematic','pcb','3d'].includes(mode))fail('mode debe ser schematic, pcb o 3d.');await workspace().setMode(mode);return {mode};}});
define('view.refresh',{summary:'Actualiza paneles, contadores y lienzo con el estado actual.',ui:'Se actualiza solo al editar',params:{},
 run:async()=>{
  const w=workspace();
  if(w.mode!=='schematic'&&w.board){w.view.resize();w.updateCounts();w.renderInspector();w.renderDock();w.view.paint();}
  // Two frames, so what the panels now hold is on screen.
  await new Promise(resolve=>{const done=setTimeout(resolve,500);requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(done);resolve();}));});
  return {mode:w.mode};
 }});
define('view.fit',{summary:'Encuadra la placa entera o las huellas indicadas.',ui:'Inicio · Buscar referencia (Ctrl+F)',params:{refs:'lista de referencias · opcional'},
 run:({refs}={})=>{const w=workspace(),b=boardOf(w);w.view.resize();if(refs?.length){w.editor.select(refs.map(r=>footprintByRef(b,r)));if(refs.length===1)w.editor.findReference(refs[0]);}else w.editor.fit();return {fitted:refs?.length||'placa'};}});

// ---- project ---------------------------------------------------------------------------
define('project.importKicad',{summary:'Abre un proyecto KiCad ya leído: esquema, reglas del .kicad_pro y, si viene, la placa.',ui:'Archivo → Abrir proyecto KiCad',params:{bundle:'{name, pro, pcb, sheets:[{name,text}]}'},
 run:async({bundle})=>{
  if(!bundle||typeof bundle!=='object'||!Array.isArray(bundle.sheets))fail('bundle debe traer name, sheets y opcionalmente pro y pcb.');
  const w=workspace();await w.importBundle(bundle);
  const p=w.api.project();
  return {project:p.name,components:p.components.length,pages:p.pages?.length||1,board:stats(w),rules:{classes:w.rules.classes.map(c=>c.name)}};
 }});
define('schematic.netlist',{summary:'Partes del esquema con su huella y la red de cada pad, como las recibe la placa.',ui:'PCB → Actualizar (vista previa)',params:{refs:'lista de referencias · opcional',limit:'cantidad máxima de partes · opcional'},
 run:({refs,limit}={})=>{
  const list=schematicNetlist(workspace().api.project()),chosen=refs?.length?list.parts.filter(p=>refs.includes(p.ref)):list.parts;
  const parts=limit===undefined?chosen:chosen.slice(0,num(limit,'limit',{min:1,max:100000}));
  return {total:chosen.length,parts:parts.map(p=>({ref:p.ref,value:p.value,footprint:p.footprint,pads:p.pads})),nets:list.nets.length,skipped:list.skipped,warnings:list.warnings.map(w=>w.text)};
 }});

// ---- board -------------------------------------------------------------------------------
define('pcb.new',{summary:'Crea una placa nueva, vacía o con las huellas del esquema ya conectadas.',ui:'PCB → Nueva placa (desde el esquema o en blanco); las capas de usuario, en el panel Placa',params:{copper:'2 | 4 | 6 · capas de cobre',thickness:'mm · espesor',userLayers:'0 a 9 · capas User.1…',fromSchematic:'boolean · por defecto true'},
 run:async({copper=2,thickness=1.6,userLayers=0,fromSchematic=true}={})=>{
  if(![2,4,6].includes(copper))fail('copper debe ser 2, 4 o 6.');num(thickness,'thickness',{min:.2,max:6});num(userLayers,'userLayers',{min:0,max:9});
  const w=workspace();
  if(w.mode==='schematic')await w.setMode('pcb');
  await w.create(fromSchematic?'schematic':'blank',{copper,thickness,userLayers});
  return stats(w);
 }});
define('pcb.setup',{summary:'Rótulo de la placa (título, fecha, revisión, empresa, comentarios) y cantidad de capas de usuario.',ui:'Panel Placa → Rótulo y Capas',gap:'El panel edita el primer comentario; los otros ocho, solo desde aquí.',
 params:{titleBlock:'{title, date, rev, company, comments:[…]} · opcional',userLayers:'0 a 9 · opcional'},
 run:({titleBlock:block,userLayers}={})=>{
  const w=workspace(),b=boardOf(w);
  if(block!==undefined){
   if(!block||typeof block!=='object')fail('titleBlock debe ser un objeto.');
   const next={};for(const k of ['title','date','rev','company'])if(block[k]!==undefined)next[k]=text(block[k],`titleBlock.${k}`,200);
   if(block.comments!==undefined){if(!Array.isArray(block.comments)||block.comments.length>9)fail('titleBlock.comments admite hasta 9 textos.');next.comments=block.comments.map((c,i)=>text(c,`titleBlock.comments[${i}]`,200));}
   setTitleBlock(b,next);
  }
  if(userLayers!==undefined){setUserLayers(b,num(userLayers,'userLayers',{min:0,max:9}));w.resetLayers();w.renderSide?.();}
  if(block!==undefined||userLayers!==undefined)w.markDirty();
  return {titleBlock:titleBlock(b),userLayers:b.layers.filter(l=>/^User\.\d$/.test(l.name)).length};
 }});
define('pcb.info',{summary:'Tamaño, capas y cantidad de huellas, pistas, vías, zonas, redes y conexiones sin rutear.',ui:'Panel Placa',params:{},run:()=>stats(workspace())||fail('No hay placa.')});
define('pcb.rules',{summary:'Lee o cambia las reglas de diseño y las clases de red.',ui:'Panel Reglas',params:{set:'objeto con las reglas a cambiar · opcional (minClearance, minTrackWidth, classes…)'},
 run:({set}={})=>{
  const w=workspace();
  if(set){if(typeof set!=='object')fail('set debe ser un objeto.');w.rules=normalizeRules({...w.rules,...set});w.editor.rules=w.rules;if(w.board)w.markDirty();}
  return w.rules;
 }});
define('pcb.update',{summary:'Actualiza la placa desde el esquema: agrega huellas, cambia valores y redes.',ui:'PCB → Actualizar → Aplicar',params:{removeOrphans:'boolean · quita las huellas que ya no están en el esquema'},
 run:async({removeOrphans=false}={})=>{
  const w=workspace(),b=boardOf(w),ed=w.editor,list=schematicNetlist(w.api.project()),before=ed.snapshot();
  const report=await syncBoard(b,list,{resolve:id=>w.resolveFootprint(id),removeOrphans:!!removeOrphans});
  ed.commit(before);ed.select([]);
  return {added:report.added.length,updated:report.updated.length,renamed:report.renamed.length,footprintChanged:report.footprintChanged.length,orphans:report.orphans,missing:report.missing,newNets:report.nets};
 }});
define('pcb.footprints',{summary:'Huellas de la placa con posición, rotación y lado; si se piden, la red de cada pad y sus textos.',ui:'Panel Huellas y panel de la huella',
 params:{refs:'lista de referencias · opcional',keys:'datos a devolver · opcional, por ejemplo ["ref","x","y","rot","side"]',pads:'boolean · red y conexión a zonas de cada pad',texts:'boolean · lugar y estilo de cada campo de texto',limit:'cantidad máxima · opcional'},
 run:({refs,keys,pads=false,texts=false,limit}={})=>{
  const b=boardOf(workspace());
  let list=(refs?.length?refs.map(r=>footprintByRef(b,r)):b.footprints).map(f=>footprintInfo(f,{pads:!!pads,texts:!!texts}));
  if(keys!==undefined){if(!Array.isArray(keys)||!keys.length||keys.some(k=>typeof k!=='string'))fail('keys debe ser una lista de nombres, como ["ref","x","y"].');list=list.map(f=>Object.fromEntries(keys.filter(k=>k in f).map(k=>[k,f[k]])));}
  return limit===undefined?list:list.slice(0,num(limit,'limit',{min:1,max:100000}));
 }});
define('pcb.footprint',{summary:'Cambia una huella: posición, rotación, lado, valor, bloqueo, «no está en el esquema» y cómo se imprimen sus textos.',
 ui:'Panel de la huella: X, Y, Rotación, Lado, Valor, Bloqueada, No está en el esquema, Texto de referencia (X, Y, Ángulo, Tamaño, Capa, Alineación, Mostrar) y Mostrar el valor',
 gap:'El panel edita la posición y el estilo del texto de referencia; de los demás campos solo muestra u oculta el valor.',
 params:{ref:'referencia',x:'mm',y:'mm',rot:'grados',side:'F.Cu | B.Cu',value:'texto',locked:'boolean',boardOnly:'boolean',fields:'{Reference:{x, y, angle, size, thickness, layer, hidden, justify}, Value:{…}, …} · posición relativa, ángulo en la placa, justify «left», «right» o «center»',reference:'atajo de fields.Reference'},
 run:({ref,x,y,rot,side,value,locked,boardOnly,fields,reference})=>{
  const w=workspace(),b=boardOf(w);
  let fp=footprintByRef(b,text(ref,'ref',40));
  if(side!==undefined&&side!==fp.layer){if(!['F.Cu','B.Cu'].includes(side))fail('side debe ser F.Cu o B.Cu.');fp=edit(w,fp,(f,bd)=>flipFootprint(f,bd));}
  if(x!==undefined||y!==undefined||rot!==undefined)fp=edit(w,fp,(f,bd)=>placeFootprint(f,{x:opt(x,'x')??f.x,y:opt(y,'y')??f.y,rot:opt(rot,'rot',{min:-360,max:360})??f.rot},bd));
  if(value!==undefined)fp=edit(w,fp,(f,bd)=>setFootprintField(f,'Value',text(value,'value',200),bd));
  if(locked!==undefined&&!!locked!==!!fp.locked)fp=edit(w,fp,(f,bd)=>{const raw=structuredClone(f.raw);remove(raw,'locked');const at=raw.indexOf('locked');if(at>0)raw.splice(at,1);if(locked)raw.splice(2,0,['locked','yes']);return readFootprint(raw,bd);});
  if(boardOnly!==undefined&&!!boardOnly!==fp.attrs.includes('board_only'))fp=edit(w,fp,(f,bd)=>setAttr(f,'board_only',!!boardOnly,bd));
  const styles={...(reference?{Reference:reference}:{}),...(fields||{})};
  for(const [name,style]of Object.entries(styles))fp=w.editor.setFieldText(fp,text(name,'field',100),fieldStyle(style,name));
  const info=footprintInfo(fp),edited=Object.keys(styles).map(n=>[n,fp.texts.find(t=>t.field===n)]).filter(([,t])=>t);
  if(edited.length)info.fields=Object.fromEntries(edited.map(([n,t])=>[n,textStyle(t)]));
  return info;
 }});
define('pcb.pad',{summary:'Cambia cómo un pad se une a las zonas de cobre y su alivio térmico, por encima de la zona y de la clase de red.',
 ui:'Panel de la huella → tabla Pads → Zona',gap:'El panel elige la conexión; la separación, el ancho de los rayos y la separación propia del pad solo se fijan desde aquí.',
 params:{ref:'referencia',pad:'número de pad',index:'entero · opcional, cuál de los pads con ese número (0 es el primero); sin él cambian todos',zoneConnect:'inherit | thermal | solid | thru | none',thermalGap:'mm, o null para heredar',thermalWidth:'mm, o null para heredar',clearance:'mm, o null para heredar'},
 run:({ref,pad,index,zoneConnect,thermalGap,thermalWidth,clearance})=>{
  const w=workspace(),b=boardOf(w),fp=footprintByRef(b,text(ref,'ref',40));
  const value=(v,name)=>v===undefined||v===null?v:num(v,name,{min:0,max:10});
  const next=w.editor.setPad(fp,text(String(pad),'pad',16),{zoneConnect,thermalGap:value(thermalGap,'thermalGap'),thermalWidth:value(thermalWidth,'thermalWidth'),clearance:value(clearance,'clearance')},index===undefined?null:num(index,'index',{min:0,max:1000}));
  return {ref:next.ref,pads:next.pads.filter(p=>p.number===String(pad)).map(p=>({number:p.number,net:p.net,zoneConnect:zoneConnectName(p.zoneConnect)}))};
 }});
define('pcb.placeFootprint',{summary:'Coloca una huella de librería que no viene del esquema, como un agujero de montaje. Queda marcada «no está en el esquema».',ui:'Panel Huellas → elegir → clic en la placa (R rota, F voltea)',
 params:{lib:'Librería:Huella',ref:'referencia · opcional',value:'texto · opcional',x:'mm',y:'mm',rot:'grados',side:'F.Cu | B.Cu',boardOnly:'boolean · por defecto true'},
 run:async({lib,ref,value,x,y,rot=0,side='F.Cu',boardOnly=true})=>{
  const w=workspace(),b=boardOf(w);
  if(typeof lib!=='string'||!/^[^:]+:[^:]+$/.test(lib))fail('lib debe tener la forma Librería:Huella.');
  const node=await w.resolveFootprint(lib);
  const prefix=/^MountingHole/.test(lib.split(':')[1])?'H':/^Fiducial/.test(lib.split(':')[1])?'FID':/^TestPoint/.test(lib.split(':')[1])?'TP':'U';
  const name=ref?text(ref,'ref',40):w.editor.nextReference(prefix);
  if(b.footprints.some(f=>f.ref===name))fail(`Ya hay una huella ${name}.`);
  let fp=instantiate(lib,{ref:name,node:node?structuredClone(node):null,board:b,x:num(x,'x'),y:num(y,'y'),rot:num(rot,'rot',{min:-360,max:360})});
  fp=placeFootprint(fp,{x,y,rot},b);
  if(value!==undefined)fp=setFootprintField(fp,'Value',text(value,'value',200),b);
  if(side==='B.Cu')fp=flipFootprint(fp,b);
  if(boardOnly)fp=setAttr(fp,'board_only',true,b);
  w.editor.addFootprint(fp);
  return {...footprintInfo(fp),fromLibrary:!!node};
 }});
define('pcb.track',{summary:'Agrega una pista por los puntos dados. Sin red, toma la del pad, vía o pista donde empieza o termina.',
 ui:'Herramienta Rutear (X): clic en cada vértice, / alterna 45° y ángulo libre, W cambia el ancho; el panel de la pista fija ancho, capa, red y los extremos exactos',
 params:{points:'[[x,y], …] en mm, al menos dos',layer:'capa de cobre',width:'mm · opcional, el de la clase de red',net:'red · opcional'},
 run:({points:list,layer='F.Cu',width,net})=>{
  const w=workspace(),b=boardOf(w),pts=points(list,'points');copper(b,layer);
  const name=net!==undefined?text(net,'net'):netAt(b,pts[0],layer)||netAt(b,pts[pts.length-1],layer);
  const size=width===undefined?w.editor.trackWidth(name):num(width,'width',{min:.01,max:20});
  const ed=w.editor,before=ed.snapshot(),added=[];
  for(let i=0;i+1<pts.length;i++)if(Math.hypot(pts[i+1].x-pts[i].x,pts[i+1].y-pts[i].y)>1e-6)added.push(makeSegment(b,{a:pts[i],b:pts[i+1],width:size,layer,net:name}));
  b.tracks=[...b.tracks,...added];ed.commit(before);
  return {segments:added.length,net:name,width:size,layer};
 }});
define('pcb.via',{summary:'Agrega una vía pasante. Sin red, toma la de lo que haya debajo.',ui:'Herramienta Vía (V) y panel de la vía (X, Y, diámetro, taladro, red)',params:{x:'mm',y:'mm',net:'red · opcional',size:'mm · opcional',drill:'mm · opcional'},
 run:({x,y,net,size,drill})=>{
  const w=workspace(),b=boardOf(w),p={x:num(x,'x'),y:num(y,'y')},layers=copperLayers(b);
  const name=net!==undefined?text(net,'net'):netAt(b,p,layers[0])||netAt(b,p,layers[layers.length-1]);
  const d=w.editor.viaOf(name),ed=w.editor,before=ed.snapshot();
  const via=makeVia(b,{...p,size:opt(size,'size',{min:.05,max:20})??d.size,drill:opt(drill,'drill',{min:.05,max:20})??d.drill,net:name,layers:[layers[0],layers[layers.length-1]]});
  b.tracks=[...b.tracks,via];ed.commit(before);
  return {net:name,size:via.size,drill:via.drill};
 }});
define('pcb.zone',{summary:'Agrega una zona de cobre y la rellena.',ui:'Herramienta Zona de cobre: clic en cada vértice y diálogo (red, capa, separación, ancho mínimo, conexión, prioridad, separación térmica, ancho de los rayos, islas, nombre)',
 gap:'El diálogo elige una capa o todas; una zona en un grupo de capas a elección solo se crea desde aquí.',
 params:{net:'red',layers:'["F.Cu"] o "all"',outline:'[[x,y], …]',clearance:'mm',minThickness:'mm',priority:'entero',connect:'thermal | yes | thru_hole_only | no',thermalGap:'mm',thermalBridge:'mm',islands:'0 siempre quitar · 1 nunca · 2 por área',name:'texto',fill:'boolean · por defecto true'},
 run:({net='',layers=['F.Cu'],outline,clearance=.2,minThickness=.25,priority=0,connect='thermal',thermalGap=.5,thermalBridge=.5,islands,name='',fill=true})=>{
  const w=workspace(),b=boardOf(w),pts=points(outline,'outline',3);
  const list=layers==='all'?copperLayers(b):(Array.isArray(layers)?layers:[layers]).map(l=>copper(b,l));
  if(!['thermal','yes','thru_hole_only','no'].includes(connect))fail('connect debe ser thermal, yes, thru_hole_only o no.');
  let zone=w.editor.addZone({net:text(net,'net'),layers:list,outline:pts,clearance:num(clearance,'clearance',{min:0,max:10}),minThickness:num(minThickness,'minThickness',{min:.01,max:10}),priority:num(priority,'priority',{min:0,max:1000}),connect,thermalGap:num(thermalGap,'thermalGap',{min:0,max:10}),thermalBridge:num(thermalBridge,'thermalBridge',{min:0,max:10}),name:text(name,'name',100)});
  if(islands!==undefined)zone=edit(w,zone,(z,bd)=>{const raw=structuredClone(z.raw),node=find(raw,'fill');if(node){remove(node,'island_removal_mode');node.push(['island_removal_mode',String(num(islands,'islands',{min:0,max:2}))]);}return readZone(raw,bd);});
  const result=fill?w.editor.fill():null;
  return {net,layers:list,filled:!!result};
 }});
define('pcb.keepout',{summary:'Agrega una zona prohibida para pistas, vías, relleno, pads o huellas.',ui:'Herramienta Zona prohibida y su diálogo (capas, sin pistas, sin vías, sin relleno, sin pads, sin huellas, nombre)',
 params:{layers:'["F.Cu"] o "all"',outline:'[[x,y], …]',tracks:'boolean',vias:'boolean',copperpour:'boolean',pads:'boolean',footprints:'boolean',name:'texto'},
 run:({layers=['F.Cu'],outline,tracks=true,vias=true,copperpour=true,pads=false,footprints=false,name=''})=>{
  const w=workspace(),b=boardOf(w),pts=points(outline,'outline',3);
  const list=layers==='all'?copperLayers(b):(Array.isArray(layers)?layers:[layers]).map(l=>copper(b,l));
  w.editor.addKeepout({layers:list,outline:pts,tracks:!!tracks,vias:!!vias,copperpour:!!copperpour,pads:!!pads,footprints:!!footprints,name:text(name,'name',100)});
  return {layers:list};
 }});
define('pcb.draw',{summary:'Dibuja una línea, rectángulo, círculo, arco o polígono en cualquier capa, también el contorno (Edge.Cuts).',ui:'Herramientas Línea, Rectángulo, Círculo y Arco (centro, inicio y fin)',gap:'No hay herramienta de polígono relleno.',
 params:{kind:'line | rect | circle | arc | poly',layer:'capa',width:'mm',a:'punto',b:'punto',c:'centro (círculo)',r:'radio (círculo)',m:'punto medio (arco)',pts:'puntos (polígono)',fill:'boolean'},
 run:({kind,layer,width,a,b:end,c,r,m,pts,fill=false})=>{
  const w=workspace(),b=boardOf(w);anyLayer(b,layer);
  const spec={kind,layer,width:width===undefined?(layer==='Edge.Cuts'?.1:layer.endsWith('.SilkS')?.15:.2):num(width,'width',{min:0,max:20}),fill:!!fill};
  if(kind==='line'||kind==='rect'){spec.a=point(a,'a');spec.b=point(end,'b');}
  else if(kind==='circle'){spec.c=point(c,'c');spec.r=num(r,'r',{min:.001,max:1e4});}
  else if(kind==='arc'){spec.a=point(a,'a');spec.m=point(m,'m');spec.b=point(end,'b');}
  else if(kind==='poly')spec.pts=points(pts,'pts',3);
  else fail('kind debe ser line, rect, circle, arc o poly.');
  w.editor.addDrawing(spec);
  return {kind,layer};
 }});
define('pcb.text',{summary:'Escribe un texto en la placa.',ui:'Herramienta Texto',gap:'La herramienta no pide altura, grosor ni ángulo.',params:{text:'texto',x:'mm',y:'mm',layer:'capa',height:'mm',thickness:'mm',angle:'grados',mirror:'boolean · por defecto, en las capas inferiores',justify:'left, right, top, bottom o vacío (centrado)'},
 run:({text:value,x,y,layer='F.SilkS',height=1,thickness=.15,angle=0,mirror,justify=''})=>{
  const w=workspace(),b=boardOf(w);anyLayer(b,layer);
  w.editor.addText({text:text(value,'text',500),x:num(x,'x'),y:num(y,'y'),layer,height:num(height,'height',{min:.1,max:50}),thickness:num(thickness,'thickness',{min:.01,max:10}),angle:num(angle,'angle',{min:-360,max:360}),mirror:mirror===undefined?layer.startsWith('B.'):!!mirror,justify:text(String(justify),'justify',40)});
  return {layer};
 }});
define('pcb.delete',{summary:'Borra huellas por referencia, o todo lo dibujado en una capa (por ejemplo el contorno).',ui:'Seleccionar y Supr',params:{refs:'lista de referencias',layer:'capa de dibujos a vaciar'},
 run:({refs,layer})=>{
  const w=workspace(),b=boardOf(w),items=[];
  if(refs)for(const r of refs)items.push(footprintByRef(b,r));
  if(layer)items.push(...b.drawings.filter(g=>g.layer===layer));
  if(!items.length)fail('No hay nada que borrar con esos datos.');
  w.editor.select(items);w.editor.deleteSelection();
  return {deleted:items.length};
 }});
define('pcb.outline',{summary:'Reemplaza el contorno por un rectángulo alrededor de las huellas.',ui:'Panel Placa → Contorno ajustado',params:{margin:'mm'},
 run:({margin=3}={})=>{const w=workspace();boardOf(w);w.editor.fitOutline(num(margin,'margin',{min:0,max:100}));return stats(w);}});
define('pcb.fill',{summary:'Rellena todas las zonas de cobre.',ui:'Rellenar (B)',params:{},run:()=>{const w=workspace();boardOf(w);const r=w.editor.fill();return r?{zones:r.count,area:round(r.area)}:{zones:0};}});
define('pcb.unfill',{summary:'Vacía el relleno de las zonas.',ui:'Ctrl+B',params:{},run:()=>{const w=workspace();boardOf(w);w.editor.unfill();return {ok:true};}});
define('pcb.drc',{summary:'Corre el DRC: reglas de diseño, conexiones y coincidencia con el esquema.',ui:'DRC',params:{limit:'cantidad máxima de violaciones a listar'},
 run:({limit=200}={})=>{
  const w=workspace();boardOf(w);w.runDrc();
  const list=w.violations,byType={};
  for(const v of list)byType[v.type]=(byType[v.type]||0)+1;
  return {errors:list.filter(v=>v.severity==='error').length,warnings:list.filter(v=>v.severity!=='error').length,byType,violations:list.slice(0,num(limit,'limit',{min:0,max:10000})).map(v=>({type:v.type,severity:v.severity,text:v.text,x:round(v.x||0),y:round(v.y||0)}))};
 }});
define('pcb.connectivity',{summary:'Conexiones que faltan rutear, por red.',ui:'Líneas de conexión y «Sin conectar» en el panel Placa',params:{limit:'cantidad máxima a listar'},
 run:({limit=100}={})=>{
  const w=workspace();boardOf(w);w.editor.refreshLinks();
  const links=w.editor.links||{open:0,airwires:[]},byNet={};
  for(const a of links.airwires||[])byNet[a.net||'']=(byNet[a.net||'']||0)+1;
  return {unrouted:links.open,byNet,airwires:(links.airwires||[]).slice(0,limit).map(a=>({net:a.net,a:a.a&&plainPoint(a.a),b:a.b&&plainPoint(a.b)}))};
 }});
define('pcb.undo',{summary:'Deshace el último cambio de la placa.',ui:'Ctrl+Z',params:{},run:()=>{workspace().editor.undo();return {ok:true};}});
define('pcb.redo',{summary:'Rehace el último cambio deshecho.',ui:'Ctrl+Y',params:{},run:()=>{workspace().editor.redo();return {ok:true};}});
define('pcb.export',{summary:'Devuelve la placa en formato .kicad_pcb.',ui:'Exportar → Placa KiCad',params:{},run:()=>({text:writeBoard(boardOf(workspace()))})});
define('pcb.compare',{summary:'Compara la placa abierta con otra (.kicad_pcb): huellas, pistas, vías, zonas, dibujos y redes.',ui:null,gap:'No hay comparación de placas en la interfaz.',params:{text:'contenido de la placa de referencia'},
 run:({text:value})=>compareBoards(boardOf(workspace()),readBoard(text(value,'text',64e6)))});

function describe(c){return {name:c.name,summary:c.summary,ui:c.ui||null,...(c.gap?{gap:c.gap}:{}),params:c.params};}

export async function runCommand(name,args={}){
 const c=commands[name];
 if(!c)return {ok:false,error:`No existe el comando ${name}. Usá help para ver la lista.`};
 try{return {ok:true,result:await c.run(args??{})};}
 catch(error){return {ok:false,error:error?.message||String(error)};}
}
export const commandList=()=>Object.values(commands).map(describe);

export function installAutomation(target=globalThis){
 target.circuitlab={version:AUTOMATION_VERSION,commands:commandList,run:runCommand,
  async batch(list,{continueOnError=false}={}){const out=[];for(const step of list||[]){const r=await runCommand(step.command,step.args);out.push(r);if(!r.ok&&!continueOnError)break;}return out;}};
 return target.circuitlab;
}
