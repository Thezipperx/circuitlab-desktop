// Board model. Every item keeps the KiCad S-expression it came from in `raw`;
// the other fields are a typed view of that tree. Editing means producing a new
// tree and re-reading it, so nothing a KiCad file contains is ever lost, native
// boards go through the same path, and undo can share unchanged items.
import {parseSexpr,stringify,unquote,quote,number,find,findAll,atom,numberOf,textOf,flag,replace,remove} from './sexpr.mjs';

export const FORMAT_VERSION=20241229;
const NAMED_NETS_VERSION=20250000;

export const defaultLayerNames=['F.Cu','B.Cu','F.Adhes','B.Adhes','F.Paste','B.Paste','F.SilkS','B.SilkS','F.Mask','B.Mask','Dwgs.User','Cmts.User','Eco1.User','Eco2.User','Edge.Cuts','Margin','F.CrtYd','B.CrtYd','F.Fab','B.Fab'];
export const isCopper=name=>name.endsWith('.Cu');
export const flipLayer=name=>name.startsWith('F.')?'B.'+name.slice(2):name.startsWith('B.')?'F.'+name.slice(2):name;

export const degrees=value=>value*Math.PI/180;
// KiCad's y axis points down and a positive angle turns counter-clockwise on screen.
export function rotatePoint(x,y,angle){
 if(!angle)return {x,y};
 const a=degrees(angle),c=Math.cos(a),s=Math.sin(a);
 return {x:x*c+y*s,y:-x*s+y*c};
}
export const normalizeAngle=a=>{let v=a%360;if(v<=-180)v+=360;if(v>180)v-=360;return Math.round(v*1e6)/1e6;};

const point=(node,name)=>{const item=find(node,name);return item?{x:Number(item[1]),y:Number(item[2])}:null;};
export const nodeId=node=>textOf(node,'uuid')||textOf(node,'tstamp')||'';
const newId=()=>crypto.randomUUID();

// A polygon outline flattens its arcs: `pts` may mix (xy) and (arc) entries.
function flattenPoints(pts){
 const out=[];
 for(let i=1;i<pts.length;i++){
  const item=pts[i];
  if(item[0]==='xy')out.push({x:Number(item[1]),y:Number(item[2])});
  else if(item[0]==='arc'){const a=point(item,'start'),m=point(item,'mid'),b=point(item,'end');out.push(...arcPoints(a,m,b));}
 }
 return out;
}
export function arcCenter(a,m,b){
 const d=2*(a.x*(m.y-b.y)+m.x*(b.y-a.y)+b.x*(a.y-m.y));
 if(Math.abs(d)<1e-12)return null;
 const a2=a.x*a.x+a.y*a.y,m2=m.x*m.x+m.y*m.y,b2=b.x*b.x+b.y*b.y;
 return {x:(a2*(m.y-b.y)+m2*(b.y-a.y)+b2*(a.y-m.y))/d,y:(a2*(b.x-m.x)+m2*(a.x-b.x)+b2*(m.x-a.x))/d};
}
export function arcPoints(a,m,b,step=.1){
 const c=arcCenter(a,m,b);
 if(!c)return [a,b];
 const r=Math.hypot(a.x-c.x,a.y-c.y),start=Math.atan2(a.y-c.y,a.x-c.x),middle=Math.atan2(m.y-c.y,m.x-c.x),end=Math.atan2(b.y-c.y,b.x-c.x);
 const wrap=v=>{let x=v;while(x<0)x+=2*Math.PI;while(x>=2*Math.PI)x-=2*Math.PI;return x;};
 const ccw=wrap(middle-start)<wrap(end-start),sweep=ccw?wrap(end-start):wrap(end-start)-2*Math.PI;
 const count=Math.max(4,Math.ceil(Math.abs(sweep)/Math.max(step,.02)));
 const out=[];
 for(let i=0;i<=count;i++){const t=start+sweep*i/count;out.push({x:c.x+r*Math.cos(t),y:c.y+r*Math.sin(t)});}
 out[0]={...a};out[count]={...b};
 return out;
}

function strokeWidth(node){
 const stroke=find(node,'stroke');
 if(stroke)return numberOf(stroke,'width',1,0);
 return numberOf(node,'width',1,0);
}
function readText(node,kind){
 const at=find(node,'at'),effects=find(node,'effects'),font=effects&&find(effects,'font'),size=font&&find(font,'size'),justify=effects&&find(effects,'justify');
 const textIndex=kind==='fp_text'?2:kind==='property'?2:1;
 return {
  kind:'text',raw:node,layer:textOf(node,'layer'),text:unquote(node[textIndex]),
  x:Number(at?.[1]||0),y:Number(at?.[2]||0),angle:Number(at?.[3]||0),
  height:Number(size?.[1]||1),width:Number(size?.[2]||1),thickness:font?numberOf(font,'thickness',1,.15):.15,
  bold:!!font&&flag(font,'bold'),italic:!!font&&flag(font,'italic'),
  justify:justify?justify.slice(1):[],mirror:!!justify?.includes('mirror'),
  hidden:flag(node,'hide')||(effects?flag(effects,'hide'):false),
  field:kind==='fp_text'?unquote(node[1]):kind==='property'?unquote(node[1]):'',
 };
}
export function readGraphic(node){
 const head=node[0],shape=head.replace(/^(gr|fp)_/,''),layer=textOf(node,'layer'),width=strokeWidth(node),fillValue=atom(node,'fill'),fill=fillValue==='yes'||fillValue==='solid',base={raw:node,layer,width,fill,uuid:nodeId(node)};
 switch(shape){
  case 'line':return {...base,kind:'line',a:point(node,'start'),b:point(node,'end')};
  case 'rect':return {...base,kind:'rect',a:point(node,'start'),b:point(node,'end')};
  case 'circle':{const c=point(node,'center'),e=point(node,'end');return {...base,kind:'circle',c,r:Math.hypot(e.x-c.x,e.y-c.y)};}
  case 'arc':{
   const a=point(node,'start'),m=point(node,'mid'),b=point(node,'end');
   if(m)return {...base,kind:'arc',a,m,b};
   // Files before version 6 store the centre and a sweep angle instead.
   const sweep=numberOf(node,'angle'),e=point(node,'end'),r=rotatePoint(e.x-a.x,e.y-a.y,-sweep/2),q=rotatePoint(e.x-a.x,e.y-a.y,-sweep);
   return {...base,kind:'arc',a:e,m:{x:a.x+r.x,y:a.y+r.y},b:{x:a.x+q.x,y:a.y+q.y}};
  }
  case 'poly':return {...base,kind:'poly',pts:flattenPoints(find(node,'pts')||['pts'])};
  case 'curve':{const pts=flattenPoints(find(node,'pts')||['pts']);return {...base,kind:'curve',pts};}
  case 'text':return {...readText(node,head),uuid:base.uuid};
  default:return null;
 }
}

function readDrill(node){
 const drill=find(node,'drill');
 if(!drill)return null;
 const out={oval:false,w:0,h:0,ox:0,oy:0};
 const values=[];
 for(let i=1;i<drill.length;i++){
  const item=drill[i];
  if(item==='oval')out.oval=true;
  else if(Array.isArray(item)){if(item[0]==='offset'){out.ox=Number(item[1]);out.oy=Number(item[2]);}}
  else values.push(Number(item));
 }
 out.w=values[0]||0;out.h=values[1]??out.w;
 return out;
}
function netName(node,board){
 const item=find(node,'net');
 if(!item)return '';
 if(item.length>=3)return unquote(item[2]);
 const value=item[1];
 if(value===undefined)return '';
 if(value.charCodeAt(0)===34)return unquote(value);
 return board?.netCodes?.get(Number(value))??'';
}
function readPad(node,fp,board){
 const at=find(node,'at'),size=find(node,'size'),x=Number(at?.[1]||0),y=Number(at?.[2]||0),angle=Number(at?.[3]||0),world=rotatePoint(x,y,fp.rot),options=find(node,'options'),primitives=find(node,'primitives');
 const layers=(find(node,'layers')||['layers']).slice(1).map(unquote);
 const pad={
  raw:node,number:unquote(node[1]),type:node[2],shape:node[3],x,y,angle,
  wx:fp.x+world.x,wy:fp.y+world.y,
  w:Number(size?.[1]||0),h:Number(size?.[2]||0),layers,drill:readDrill(node),
  net:netName(node,board),pinFunction:textOf(node,'pinfunction'),pinType:textOf(node,'pintype'),
  rratio:numberOf(node,'roundrect_rratio',1,.25),chamferRatio:numberOf(node,'chamfer_ratio',1,0),chamfer:(find(node,'chamfer')||['chamfer']).slice(1),
  delta:(()=>{const d=find(node,'rect_delta');return d?{x:Number(d[1]),y:Number(d[2])}:null;})(),
  offset:(()=>{const d=find(node,'drill'),o=d&&find(d,'offset');return o?{x:Number(o[1]),y:Number(o[2])}:{x:0,y:0};})(),
  clearance:numberOf(node,'clearance',1,NaN),maskMargin:numberOf(node,'solder_mask_margin',1,NaN),pasteMargin:numberOf(node,'solder_paste_margin',1,NaN),pasteRatio:numberOf(node,'solder_paste_margin_ratio',1,NaN),
  zoneConnect:numberOf(node,'zone_connect',1,NaN),thermalWidth:numberOf(node,'thermal_bridge_width',1,NaN),thermalGap:numberOf(node,'thermal_gap',1,NaN),
  anchor:options?atom(options,'anchor'):'',uuid:nodeId(node),
  primitives:primitives?primitives.slice(1).filter(Array.isArray).map(readGraphic).filter(Boolean):[],
 };
 return pad;
}
export function readFootprint(node,board=null){
 const at=find(node,'at'),fp={
  kind:'footprint',raw:node,lib:unquote(node[1]),uuid:nodeId(node),layer:textOf(node,'layer',1,'F.Cu'),
  x:Number(at?.[1]||0),y:Number(at?.[2]||0),rot:Number(at?.[3]||0),locked:flag(node,'locked'),
  ref:'',value:'',description:textOf(node,'descr'),tags:textOf(node,'tags'),path:textOf(node,'path'),
  attrs:(find(node,'attr')||['attr']).slice(1),properties:{},pads:[],graphics:[],texts:[],zones:[],models:[],
 };
 for(let i=1;i<node.length;i++){
  const item=node[i];
  if(!Array.isArray(item))continue;
  const head=item[0];
  if(head==='pad')fp.pads.push(readPad(item,fp,board));
  else if(head==='property'){
   const name=unquote(item[1]),value=unquote(item[2]);fp.properties[name]=value;
   if(name==='Reference')fp.ref=value;else if(name==='Value')fp.value=value;
   if(find(item,'at'))fp.texts.push(readText(item,'property'));
  }else if(head==='fp_text'){
   const text=readText(item,'fp_text');
   if(text.field==='reference')fp.ref=text.text;else if(text.field==='value')fp.value=text.text;
   fp.texts.push(text);
  }else if(head.startsWith('fp_')){const g=readGraphic(item);if(g)fp.graphics.push(g);}
  else if(head==='zone')fp.zones.push(item);
  else if(head==='model')fp.models.push({file:unquote(item[1]),raw:item});
 }
 fp.side=fp.layer==='B.Cu'?'back':'front';
 return fp;
}
export function readTrack(node,board=null){
 const head=node[0],base={raw:node,uuid:nodeId(node),net:netName(node,board),locked:flag(node,'locked')};
 if(head==='via'){
  const at=find(node,'at'),layers=(find(node,'layers')||['layers']).slice(1).map(unquote);
  return {...base,kind:'via',x:Number(at[1]),y:Number(at[2]),size:numberOf(node,'size'),drill:numberOf(node,'drill'),layers,viaType:node.includes('blind')?'blind':node.includes('micro')?'micro':'through'};
 }
 const a=point(node,'start'),b=point(node,'end'),layer=textOf(node,'layer'),width=numberOf(node,'width');
 if(head==='arc')return {...base,kind:'arc',a,m:point(node,'mid'),b,layer,width};
 return {...base,kind:'segment',a,b,layer,width};
}
export function readZone(node,board=null){
 const layers=[],single=textOf(node,'layer');
 if(single)layers.push(single);
 const many=find(node,'layers');if(many)layers.push(...many.slice(1).map(unquote));
 const polygon=find(node,'polygon'),fill=find(node,'fill'),connect=find(node,'connect_pads'),hatch=find(node,'hatch'),keepout=find(node,'keepout');
 return {
  kind:'zone',raw:node,uuid:nodeId(node),name:textOf(node,'name'),layers,
  net:textOf(node,'net_name')||netName(node,board),priority:numberOf(node,'priority',1,0),
  outline:polygon?flattenPoints(find(polygon,'pts')||['pts']):[],
  clearance:connect?numberOf(connect,'clearance',1,.25):.25,
  connect:connect&&connect[1]&&!Array.isArray(connect[1])?connect[1]:'thermal',
  minThickness:numberOf(node,'min_thickness',1,.25),
  thermalGap:fill?numberOf(fill,'thermal_gap',1,.5):.5,thermalBridge:fill?numberOf(fill,'thermal_bridge_width',1,.5):.5,
  filled:!!findAll(node,'filled_polygon').length,
  keepout:keepout?Object.fromEntries(keepout.slice(1).map(k=>[k[0],k[1]==='not_allowed'])):null,
  hatch:hatch?{style:hatch[1],pitch:Number(hatch[2])}:{style:'edge',pitch:.5},
 };
}
// Polygons of a zone as KiCad filled them, per layer. Parsed on demand.
export function zoneFills(zone){
 if(zone.fills)return zone.fills;
 const out=[];
 for(const item of findAll(zone.raw,'filled_polygon'))out.push({layer:textOf(item,'layer'),points:flattenPoints(find(item,'pts')||['pts'])});
 Object.defineProperty(zone,'fills',{value:out,enumerable:false});
 return out;
}

const header=['version','generator','generator_version','general','paper','page','title_block','layers','setup'];
export function createBoard(){
 return {kind:'board',version:FORMAT_VERSION,named:false,head:[],nets:[''],netCodes:new Map([[0,'']]),layers:[],footprints:[],tracks:[],drawings:[],zones:[],others:[]};
}

function readLayers(node){
 const out=[];
 for(let i=1;i<node.length;i++){
  const item=node[i];
  if(Array.isArray(item))out.push({id:Number(item[0]),name:unquote(item[1]),type:item[2],user:unquote(item[3]||'')});
 }
 return out;
}
export function readBoard(text){
 const root=parseSexpr(text);
 if(root[0]!=='kicad_pcb')throw Error('El archivo no es una placa de KiCad.');
 const board=createBoard();
 board.version=Number(atom(root,'version')||0);
 board.named=board.version>=NAMED_NETS_VERSION&&!findAll(root,'net').length;
 for(const item of findAll(root,'net')){const code=Number(item[1]),name=unquote(item[2]);board.netCodes.set(code,name);if(code&&!board.nets.includes(name))board.nets.push(name);}
 const seen=new Set(board.nets);
 for(let i=1;i<root.length;i++){
  const item=root[i];
  if(!Array.isArray(item))continue;
  const head=item[0];
  if(header.includes(head)||head==='property'){board.head.push(item);if(head==='layers')board.layers=readLayers(item);continue;}
  if(head==='net')continue;
  if(head==='footprint'||head==='module')board.footprints.push(readFootprint(item,board));
  else if(head==='segment'||head==='arc'||head==='via')board.tracks.push(readTrack(item,board));
  else if(head==='zone')board.zones.push(readZone(item,board));
  else if(head.startsWith('gr_')){const g=readGraphic(item);if(g)board.drawings.push(g);else board.others.push(item);}
  else board.others.push(item);
 }
 // KiCad 10 no longer lists nets: they exist where they are used.
 const add=name=>{if(name&&!seen.has(name)){seen.add(name);board.nets.push(name);}};
 for(const fp of board.footprints)for(const pad of fp.pads)add(pad.net);
 for(const t of board.tracks)add(t.net);
 for(const z of board.zones)add(z.net);
 return board;
}

export function netCode(board,name){
 if(!name)return 0;
 for(const [code,value]of board.netCodes)if(value===name)return code;
 let next=0;for(const code of board.netCodes.keys())next=Math.max(next,code);
 board.netCodes.set(next+1,name);
 if(!board.nets.includes(name))board.nets.push(name);
 return next+1;
}
export function netNode(board,name,withName=false){
 if(board.named)return ['net',quote(name)];
 const code=String(netCode(board,name));
 return withName?['net',code,quote(name)]:['net',code];
}

export function writeBoard(board){
 const out=['kicad_pcb',...board.head];
 if(!board.named){
  // Codes are written in order, so every net an item uses must already exist.
  for(const name of board.nets)netCode(board,name);
  for(const [code,name]of [...board.netCodes].sort((a,b)=>a[0]-b[0]))out.push(['net',String(code),quote(name)]);
 }
 for(const fp of board.footprints)out.push(fp.raw);
 for(const g of board.drawings)out.push(g.raw);
 for(const t of board.tracks)out.push(t.raw);
 for(const z of board.zones)out.push(z.raw);
 out.push(...board.others);
 return stringify(out);
}

// ---- items built here go through the same tree the reader understands -------

const strokeNode=(width,type='solid')=>['stroke',['width',number(width)],['type',type]];
export function makeSegment(board,{a,b,width,layer,net='',uuid=newId()}){
 return readTrack(['segment',['start',number(a.x),number(a.y)],['end',number(b.x),number(b.y)],['width',number(width)],['layer',quote(layer)],netNode(board,net),['uuid',quote(uuid)]],board);
}
export function makeVia(board,{x,y,size,drill,net='',layers=['F.Cu','B.Cu'],uuid=newId()}){
 return readTrack(['via',['at',number(x),number(y)],['size',number(size)],['drill',number(drill)],['layers',...layers.map(quote)],netNode(board,net),['uuid',quote(uuid)]],board);
}
export function makeGraphic({kind,layer,width=.1,fill=false,a,b,c,r,m,pts,uuid=newId()},prefix='gr'){
 const tail=[strokeNode(width),...(['rect','circle','poly'].includes(kind)?[['fill',fill?'yes':'no']]:[]),['layer',quote(layer)],['uuid',quote(uuid)]];
 const xy=p=>[number(p.x),number(p.y)];
 if(kind==='line')return readGraphic([prefix+'_line',['start',...xy(a)],['end',...xy(b)],...tail]);
 if(kind==='rect')return readGraphic([prefix+'_rect',['start',...xy(a)],['end',...xy(b)],...tail]);
 if(kind==='circle')return readGraphic([prefix+'_circle',['center',...xy(c)],['end',number(c.x+r),number(c.y)],...tail]);
 if(kind==='arc')return readGraphic([prefix+'_arc',['start',...xy(a)],['mid',...xy(m)],['end',...xy(b)],...tail]);
 if(kind==='poly')return readGraphic([prefix+'_poly',['pts',...pts.map(p=>['xy',...xy(p)])],...tail]);
 throw Error('Gráfico desconocido');
}
export function makeText({text,x,y,angle=0,layer,height=1,thickness=.15,mirror=false,uuid=newId()}){
 const justify=mirror?[['justify','mirror']]:[];
 return readGraphic(['gr_text',quote(text),['at',number(x),number(y),number(angle)],['layer',quote(layer)],['uuid',quote(uuid)],['effects',['font',['size',number(height),number(height)],['thickness',number(thickness)]],...justify]]);
}
export function makeZone(board,{net='',layers,outline,clearance=.25,minThickness=.25,priority=0,connect='thermal',thermalGap=.5,thermalBridge=.5,name='',uuid=newId()}){
 const connectNode=connect==='thermal'?['connect_pads',['clearance',number(clearance)]]:['connect_pads',connect,['clearance',number(clearance)]];
 return readZone(['zone',...(board.named?[['net',quote(net)]]:[netNode(board,net),['net_name',quote(net)]]),...(layers.length===1?[['layer',quote(layers[0])]]:[['layers',...layers.map(quote)]]),['uuid',quote(uuid)],...(name?[['name',quote(name)]]:[]),['hatch','edge','0.5'],...(priority?[['priority',String(priority)]]:[]),connectNode,['min_thickness',number(minThickness)],['filled_areas_thickness','no'],['fill','yes',['thermal_gap',number(thermalGap)],['thermal_bridge_width',number(thermalBridge)]],['polygon',['pts',...outline.map(p=>['xy',number(p.x),number(p.y)])]]],board);
}
// Removes stored fill polygons: they stop matching once the copper changes.
export function clearZoneFill(zone,board=null){
 const raw=structuredClone(zone.raw);
 remove(raw,'filled_polygon');
 return readZone(raw,board);
}

// ---- footprint edits --------------------------------------------------------

// Zones inside a footprint are stored in board coordinates, unlike everything else.
function mapZonePoints(node,transform){
 for(const zone of findAll(node,'zone')){
  const walk=item=>{for(let i=1;i<item.length;i++){const child=item[i];if(!Array.isArray(child))continue;if(child[0]==='xy'){const p=transform(Number(child[1]),Number(child[2]));child[1]=number(p.x);child[2]=number(p.y);}else walk(child);}};
  walk(zone);
 }
}
function patchAngles(node,delta){
 for(let i=1;i<node.length;i++){
  const item=node[i];
  if(!Array.isArray(item))continue;
  if(['pad','property','fp_text','fp_text_box'].includes(item[0])){
   const at=find(item,'at');
   if(at){const angle=normalizeAngle(Number(at[3]||0)+delta);if(angle)at[3]=number(angle);else at.length=3;}
  }
 }
}
// Moves the footprint to an absolute position and rotation.
export function placeFootprint(fp,{x=fp.x,y=fp.y,rot=fp.rot},board=null){
 const raw=structuredClone(fp.raw),at=find(raw,'at'),angle=normalizeAngle(rot),delta=angle-fp.rot;
 at[1]=number(x);at[2]=number(y);
 if(angle)at[3]=number(angle);else at.length=3;
 if(delta)patchAngles(raw,delta);
 mapZonePoints(raw,(px,py)=>{const local=rotatePoint(px-fp.x,py-fp.y,-fp.rot),world=rotatePoint(local.x,local.y,angle);return {x:x+world.x,y:y+world.y};});
 return readFootprint(raw,board);
}
// Mirrors every coordinate of a list across the x axis of the footprint, and swaps
// its layers, which is what turning the part over does.
function mirrorNode(node){
 for(let i=1;i<node.length;i++){
  const item=node[i];
  if(!Array.isArray(item)){continue;}
  const head=item[0];
  if(['start','end','mid','center','xy'].includes(head)){item[2]=number(-Number(item[2]));continue;}
  if(head==='at'&&node[0]!=='footprint'){item[2]=number(-Number(item[2]));if(item[3]!==undefined){const a=normalizeAngle(-Number(item[3]));if(a)item[3]=number(a);else item.length=3;}continue;}
  if(head==='offset'&&node[0]==='drill'){item[2]=number(-Number(item[2]));continue;}
  if(head==='rect_delta'){item[2]=number(-Number(item[2]));continue;}
  if(head==='chamfer'){for(let k=1;k<item.length;k++)item[k]=item[k].replace(/^(top|bottom)/,side=>side==='top'?'bottom':'top');continue;}
  if(head==='zone')continue;
  if(head==='layer'){item[1]=quote(flipLayer(unquote(item[1])));continue;}
  if(head==='layers'){for(let k=1;k<item.length;k++)item[k]=quote(flipLayer(unquote(item[k])));continue;}
  if(head==='effects'){const justify=find(item,'justify');if(justify){const at=justify.indexOf('mirror');if(at>0)justify.splice(at,1);else justify.push('mirror');}else item.push(['justify','mirror']);continue;}
  if(head==='model'||head==='font')continue;
  mirrorNode(item);
 }
}
// Turns a footprint over in place, as seen from above: left stays left.
export function flipFootprint(fp,board=null){
 const raw=structuredClone(fp.raw);
 mirrorNode(raw);
 mapZonePoints(raw,(px,py)=>({x:2*fp.x-px,y:py}));
 for(const zone of findAll(raw,'zone'))for(const item of [find(zone,'layer'),find(zone,'layers')])if(item)for(let k=1;k<item.length;k++)item[k]=quote(flipLayer(unquote(item[k])));
 const at=find(raw,'at'),rot=normalizeAngle(180-fp.rot);
 if(rot)at[3]=number(rot);else at.length=3;
 // Children stored absolute angles relative to the old orientation.
 patchAngles(raw,normalizeAngle(rot+fp.rot));
 return readFootprint(raw,board);
}
export function setFootprintField(fp,name,value,board=null){
 const raw=structuredClone(fp.raw);
 for(let i=1;i<raw.length;i++){
  const item=raw[i];
  if(Array.isArray(item)&&item[0]==='property'&&unquote(item[1])===name){item[2]=quote(value);return readFootprint(raw,board);}
  if(Array.isArray(item)&&item[0]==='fp_text'&&unquote(item[1])===name.toLowerCase()){item[2]=quote(value);return readFootprint(raw,board);}
 }
 raw.push(['property',quote(name),quote(value)]);
 return readFootprint(raw,board);
}
export function setPadNets(fp,assign,board){
 const raw=structuredClone(fp.raw);
 for(let i=1;i<raw.length;i++){
  const item=raw[i];
  if(!Array.isArray(item)||item[0]!=='pad')continue;
  const number_=unquote(item[1]);
  if(!Object.hasOwn(assign,number_))continue;
  const net=assign[number_];
  if(net)replace(item,'net',netNode(board,net,true));else remove(item,'net');
 }
 return readFootprint(raw,board);
}
export function setAttr(fp,name,enabled,board=null){
 const raw=structuredClone(fp.raw);
 let attr=find(raw,'attr');
 if(!attr&&enabled){attr=['attr'];raw.push(attr);}
 if(attr){const at=attr.indexOf(name);if(enabled&&at<0)attr.push(name);if(!enabled&&at>0)attr.splice(at,1);}
 return readFootprint(raw,board);
}
export const footprintFromText=(text,board=null)=>readFootprint(parseSexpr(text),board);
export const footprintToText=fp=>stringify(fp.raw);
