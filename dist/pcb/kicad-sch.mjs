// KiCad schematics, both ways. Export writes a self-contained sheet with its own
// embedded symbols. Import reads the sheets, resolves the nets from wires, labels and
// power symbols and rebuilds the circuit on CircuitLab's grid, joined by net labels.
import {parseSexpr,stringify,quote,number,unquote,find,findAll,textOf,numberOf} from './sexpr.mjs';
import {pins,makeComponent,byType} from '../catalog.mjs';
import {extraPins} from '../pin-layouts.mjs';
import {packageFor,virtualTypes,shortedPins} from './part-map.mjs';
import {schematicNetlist} from './sync.mjs';
import {format,parseValue} from '../catalog.mjs';

const SCALE=.127,PAGE_X=50,PAGE_Y=40,ROOT_VERSION=20250114;
const uid=()=>crypto.randomUUID();
const mm=px=>Math.round(px*SCALE*1e4)/1e4;
const shapes={
 resistor:[['rect',-1.016,-2.54,1.016,2.54]],
 capacitor:[['line',-2.032,-.762,2.032,-.762],['line',-2.032,.762,2.032,.762]],
 inductor:[['arc',0,-2.54,1.016,-1.905,0,-1.27],['arc',0,-1.27,1.016,-.635,0,0],['arc',0,0,1.016,.635,0,1.27],['arc',0,1.27,1.016,1.905,0,2.54]],
 diode:[['poly',[-1.27,-1.27],[1.27,-1.27],[0,1.27],[-1.27,-1.27]],['line',-1.27,1.27,1.27,1.27]],
};
const family={resistor:'resistor',thermistor:'resistor',ldr:'resistor',fuse:'resistor',varistor:'resistor',capacitor:'capacitor',electrolytic:'capacitor',inductor:'inductor',diode:'diode',schottky:'diode',zener:'diode',led:'diode',tvs:'diode',diac:'diode',photodiode:'diode'};
const stroke=(w=.254)=>['stroke',['width',number(w)],['type','default']];
const fillNone=['fill',['type','none']];
function graphic(item){
 const [kind,...v]=item;
 if(kind==='rect')return ['rectangle',['start',number(v[0]),number(v[1])],['end',number(v[2]),number(v[3])],stroke(),fillNone];
 if(kind==='line')return ['polyline',['pts',['xy',number(v[0]),number(v[1])],['xy',number(v[2]),number(v[3])]],stroke(),fillNone];
 if(kind==='arc')return ['arc',['start',number(v[0]),number(v[1])],['mid',number(v[2]),number(v[3])],['end',number(v[4]),number(v[5])],stroke(),fillNone];
 if(kind==='poly')return ['polyline',['pts',...v.map(p=>['xy',number(p[0]),number(p[1])])],stroke(),fillNone];
 return null;
}
// One library symbol per component type, drawn around the pins CircuitLab uses.
function librarySymbol(id,c,pinList,pads,power={}){
 const shape=shapes[family[c.type]];
 const positions=pinList.map(p=>({x:mm(p.x),y:-mm(p.y)}));
 let box=null;
 if(!shape){
  const xs=positions.map(p=>p.x),ys=positions.map(p=>p.y);
  box=[Math.min(...xs,0)+1.27,Math.min(...ys,0)-1.27,Math.max(...xs,0)-1.27,Math.max(...ys,0)+1.27];
  if(box[0]>box[2]-2.54){box[0]=-2.54;box[2]=2.54;}
  if(box[3]-box[1]<2.54){box[1]=-2.54;box[3]=2.54;}
 }
 const prop=(name,value,y,hide)=>['property',quote(name),quote(value),['at','0',number(y),'0'],['effects',['font',['size','1.27','1.27']],...(hide?[['hide','yes']]:[])]];
 const body=[`"${id}_0_1"`];
 const pinNodes=positions.map((p,i)=>{
  const angle=Math.abs(p.x)>=Math.abs(p.y)?(p.x<0?0:180):(p.y<0?90:270);
  const name=extraPins[c.type]?.[i]?.name||'';
  return ['pin','passive','line',['at',number(p.x),number(p.y),String(angle)],['length','2.54'],['name',quote(name.replace(/[̲̅]/g,'')||'~'),['effects',['font',['size','1.016','1.016']]]],['number',quote(pads[i]||String(i+1)),['effects',['font',['size','1.016','1.016']]]]];
 });
 // Supply pins the symbol does not draw: hidden power inputs join their net by name.
 Object.entries(power).forEach(([number_,net],i)=>pinNodes.push(['pin','power_in','line',['at',number(-5.08+i*2.54),'0','0'],['length','0'],['hide','yes'],['name',quote(net),['effects',['font',['size','1.016','1.016']]]],['number',quote(number_),['effects',['font',['size','1.016','1.016']]]]]));
 const art=shape?shape.map(graphic):[['rectangle',['start',number(box[0]),number(box[1])],['end',number(box[2]),number(box[3])],stroke(),['fill',['type','background']]]];
 return ['symbol',quote(`CircuitLab:${id}`),['pin_names',['offset','1.016']],['exclude_from_sim','no'],['in_bom','yes'],['on_board','yes'],prop('Reference',c.prefix||'U',-5,false),prop('Value',id,5,false),prop('Footprint','',0,true),prop('Datasheet','',0,true),prop('Description','',0,true),['symbol',quote(`${id}_0_1`),...art],['symbol',quote(`${id}_1_1`),...pinNodes],['embedded_fonts','no']];
}
export function exportSchematic(project,name){
 const root=uid(),symbols=new Map(),parts=[],wires=[],labels=[],powers=[],junctions=[];
 let minX=Infinity,minY=Infinity;
 for(const c of project.components){minX=Math.min(minX,c.x);minY=Math.min(minY,c.y);}
 const X=x=>PAGE_X+mm(x-(Number.isFinite(minX)?minX:0)),Y=y=>PAGE_Y+mm(y-(Number.isFinite(minY)?minY:0));
 const text=(value,x,y,hide)=>['effects',['font',['size','1.27','1.27']],...(hide?[['hide','yes']]:[])];
 const property=(field,value,x,y,hide=false)=>['property',quote(field),quote(value),['at',number(x),number(y),'0'],text(value,x,y,hide)];
 let powerIndex=0;
 const gndId='CircuitLab:GND';
 for(const c of project.components){
  if(c.type==='note'){labels.push(['text',quote(String(c.text||'')),['exclude_from_sim','no'],['at',number(X(c.x)),number(Y(c.y)),'0'],['effects',['font',['size','1.27','1.27']]],['uuid',quote(uid())]]);continue;}
  if(c.type==='netlabel'){const p=pins(c)[0];labels.push(['global_label',quote(String(c.net||c.ref)),['shape','input'],['at',number(X(p.x)),number(Y(p.y)),'0'],['effects',['font',['size','1.27','1.27']],['justify','left','bottom']],['uuid',quote(uid())]]);continue;}
  if(c.type==='ground'){
   const p=pins(c)[0],ref=`#PWR${String(++powerIndex).padStart(3,'0')}`;
   symbols.set(gndId,['symbol',quote(gndId),['power'],['pin_names',['offset','0']],['exclude_from_sim','no'],['in_bom','yes'],['on_board','yes'],['property','"Reference"','"#PWR"',['at','0','-6.35','0'],['effects',['font',['size','1.27','1.27']],['hide','yes']]],['property','"Value"','"GND"',['at','0','-3.81','0'],['effects',['font',['size','1.27','1.27']]]],['property','"Footprint"','""',['at','0','0','0'],['effects',['font',['size','1.27','1.27']],['hide','yes']]],['property','"Datasheet"','""',['at','0','0','0'],['effects',['font',['size','1.27','1.27']],['hide','yes']]],['property','"Description"','""',['at','0','0','0'],['effects',['font',['size','1.27','1.27']],['hide','yes']]],['symbol','"GND_0_1"',['polyline',['pts',['xy','0','0'],['xy','0','-1.27'],['xy','1.27','-1.27'],['xy','0','-2.54'],['xy','-1.27','-1.27'],['xy','0','-1.27']],stroke(0),fillNone]],['symbol','"GND_1_1"',['pin','power_in','line',['at','0','0','270'],['length','0'],['name','"GND"',['effects',['font',['size','1.27','1.27']]]],['number','"1"',['effects',['font',['size','1.27','1.27']]]]]],['embedded_fonts','no']]);
   powers.push(['symbol',['lib_id',quote(gndId)],['at',number(X(p.x)),number(Y(p.y)),'0'],['unit','1'],['exclude_from_sim','no'],['in_bom','yes'],['on_board','yes'],['dnp','no'],['uuid',quote(c.id)],property('Reference',ref,X(p.x),Y(p.y)+6.35,true),property('Value','GND',X(p.x),Y(p.y)+3.81),property('Footprint','',X(p.x),Y(p.y),true),property('Datasheet','',X(p.x),Y(p.y),true),property('Description','',X(p.x),Y(p.y),true),['pin','"1"',['uuid',quote(uid())]],['instances',['project',quote(name),['path',quote('/'+root),['reference',quote(ref)],['unit','1']]]]]);
   continue;
  }
  // Instruments in series are copper on the real circuit.
  for(const [a,b]of shortedPins[c.type]||[]){const q=pins(c);wires.push(['wire',['pts',['xy',number(X(q[a].x)),number(Y(q[a].y))],['xy',number(X(q[b].x)),number(Y(q[b].y))]],stroke(0),['uuid',quote(uid())]]);}
  if(virtualTypes.has(c.type))continue;
  const list=pins({...c,x:0,y:0,rotation:0,mirror:false}),choice=packageFor(c,list.length),pads=choice?.pads||list.map((_,i)=>String(i+1));
  const hidden={...choice?.power,...Object.fromEntries(Object.keys(choice?.tie||{}).map(k=>[k,'GND']))};
  const id=c.type+(c.footprint?'':'')+(choice?.id?'':'');
  const key=`CircuitLab:${id}`;
  if(!symbols.has(key))symbols.set(key,librarySymbol(id,byType[c.type]||c,list,pads,hidden));
  const rot=((c.rotation||0)%360+360)%360,value=c.part||(c.unit?format(c.value,c.unit):String(c.value??''));
  parts.push(['symbol',['lib_id',quote(key)],['at',number(X(c.x)),number(Y(c.y)),String((360-rot)%360)],...(c.mirror?[['mirror',rot%180?'x':'y']]:[]),['unit','1'],['exclude_from_sim','no'],['in_bom','yes'],['on_board','yes'],['dnp','no'],['fields_autoplaced','yes'],['uuid',quote(c.id)],property('Reference',c.ref,X(c.x),Y(c.y)-6),property('Value',value,X(c.x),Y(c.y)+6),property('Footprint',choice?.id||'',X(c.x),Y(c.y),true),property('Datasheet','',X(c.x),Y(c.y),true),property('Description','',X(c.x),Y(c.y),true),...[...pads,...Object.keys(hidden)].map(n=>['pin',quote(n),['uuid',quote(uid())]]),['instances',['project',quote(name),['path',quote('/'+root),['reference',quote(c.ref)],['unit','1']]]]]);
 }
 // Every net carries its name, so the board and the sheet agree on it in KiCad too.
 const named=new Set(['GND']);
 for(const part of schematicNetlist(project).parts){
  const c=project.components.find(k=>k.id===part.id),choice=packageFor(c,pins(c).length);
  pins(c).forEach((p,i)=>{
   const net=part.pads[choice.pads[i]];
   if(!net||named.has(net))return;
   named.add(net);
   labels.push(['global_label',quote(net),['shape','input'],['at',number(X(p.x)),number(Y(p.y)),'0'],['effects',['font',['size','1.27','1.27']],['justify','left','bottom']],['uuid',quote(uid())]]);
  });
 }
 const degree=new Map();
 const key=(x,y)=>`${x},${y}`;
 for(const w of project.wires){
  for(let i=1;i<w.points.length;i++){
   const a=w.points[i-1],b=w.points[i];
   wires.push(['wire',['pts',['xy',number(X(a.x)),number(Y(a.y))],['xy',number(X(b.x)),number(Y(b.y))]],stroke(0),['uuid',quote(uid())]]);
   for(const p of [a,b]){const k=key(p.x,p.y);degree.set(k,(degree.get(k)||0)+1);}
  }
 }
 for(const [k,n]of degree)if(n>2){const [x,y]=k.split(',').map(Number);junctions.push(['junction',['at',number(X(x)),number(Y(y))],['diameter','0'],['color','0','0','0','0'],['uuid',quote(uid())]]);}
 // A pin or a wire end landing inside a wire needs a junction to connect in KiCad too.
 const dots=new Set();
 const ends=[...project.components.flatMap(c=>pins(c)),...project.wires.flatMap(w=>[w.points[0],w.points.at(-1)])];
 for(const p of ends){
  for(const w of project.wires)for(let i=1;i<w.points.length;i++){
   const a=w.points[i-1],b=w.points[i],inside=(a.x===b.x&&p.x===a.x&&p.y>Math.min(a.y,b.y)&&p.y<Math.max(a.y,b.y))||(a.y===b.y&&p.y===a.y&&p.x>Math.min(a.x,b.x)&&p.x<Math.max(a.x,b.x));
   if(inside&&!dots.has(key(p.x,p.y))&&!(degree.get(key(p.x,p.y))>2)){dots.add(key(p.x,p.y));junctions.push(['junction',['at',number(X(p.x)),number(Y(p.y))],['diameter','0'],['color','0','0','0','0'],['uuid',quote(uid())]]);}
  }
 }
 const node=['kicad_sch',['version',String(ROOT_VERSION)],['generator','"circuitlab"'],['generator_version','"1.0"'],['uuid',quote(root)],['paper','"A3"'],['lib_symbols',...symbols.values()],...junctions,...wires,...labels,...parts,...powers,['sheet_instances',['path','"/"',['page','"1"']]],['embedded_fonts','no']];
 return stringify(node);
}

// ---- import ----------------------------------------------------------------------
const typeMap=[
 [/^R(_Small|_US|_Small_US)?$/,'resistor'],[/^(R_POT|POT|R_Potentiometer)/,'pot'],[/^C(_Small)?$/,'capacitor'],[/^(C_Polarized|CP)(_Small|_US)?\d*$/,'electrolytic'],[/^L(_Small|_Core.*)?$/,'inductor'],
 [/^(D_Zener|ZENER)/,'zener'],[/^D_Schottky/,'schottky'],[/^(D|D_Small|DIODE)$/,'diode'],[/^LED/,'led'],[/^(Q_NPN|NPN|BC54|BC8|2N3904|2N2222|MMBT3904)/,'npn'],[/^(Q_PNP|PNP|BC55|2N3906|MMBT3906)/,'pnp'],[/^(Q_NMOS|2N7|BSS138|IRF[0-9])/,'nmos'],[/^Q_PMOS/,'pmos'],[/^Fuse/,'fuse'],[/^Crystal/,'crystal'],[/^Battery/,'battery'],[/^SW_Push/,'button'],
];
const pinOrder={resistor:['1','2'],capacitor:['1','2'],electrolytic:['1','2'],inductor:['1','2'],fuse:['1','2'],diode:['2','1'],zener:['2','1'],schottky:['2','1'],led:['2','1'],crystal:['1','2'],button:['1','2'],battery:['1','2'],pot:['1','3','2']};
function symbolPins(lib){
 const out=[];
 const walk=node=>{for(const item of node){if(!Array.isArray(item))continue;if(item[0]==='pin'&&find(item,'at'))out.push({type:item[1],hidden:item.includes('hide')||(find(item,'hide')?.[1]??'no')==='yes',x:Number(find(item,'at')[1]),y:Number(find(item,'at')[2]),number:unquote(find(item,'number')?.[1]),name:unquote(find(item,'name')?.[1]),unit:Number(/_(\d+)_\d+"?$/.exec(node[1]||'')?.[1]||0)});else if(item[0]==='symbol')walk(item);}};
 walk(lib);
 return out;
}
const key=(x,y)=>`${Math.round(x*100)},${Math.round(y*100)}`;
class Nets{
 constructor(){this.parent=new Map();}
 find(a){if(!this.parent.has(a)){this.parent.set(a,a);return a;}let r=a;while(this.parent.get(r)!==r)r=this.parent.get(r);while(this.parent.get(a)!==r){const n=this.parent.get(a);this.parent.set(a,r);a=n;}return r;}
 join(a,b){this.parent.set(this.find(a),this.find(b));}
}
function libraries(root){
 const libs=new Map(),table=find(root,'lib_symbols');
 if(!table)return libs;
 const nodes=findAll(table,'symbol');
 for(const s of nodes)libs.set(unquote(s[1]),{pins:symbolPins(s),power:!!find(s,'power'),node:s});
 for(const s of nodes){
  const parent=find(s,'extends');
  if(!parent)continue;
  const id=unquote(s[1]),prefix=id.includes(':')?id.split(':')[0]+':':'',base=libs.get(prefix+unquote(parent[1]));
  if(base&&!libs.get(id).pins.length){libs.get(id).pins=base.pins;libs.get(id).power||=base.power;}
 }
 return libs;
}
// Walks one instance of a sheet. The same file used twice gives two sets of parts.
function readInstance(files,fileName,path,prefix,nets,out,depth=0){
 const text=files.get(fileName);
 if(text===undefined||depth>12)return;
 const root=parseSexpr(text);
 if(root[0]!=='kicad_sch')throw Error('El archivo no es un esquema de KiCad.');
 const libs=libraries(root),rootUuid=textOf(root,'uuid'),here=path||'/'+rootUuid,segments=[];
 const at=(x,y)=>prefix+key(x,y);
 const points=[];
 for(const item of root){
  if(!Array.isArray(item))continue;
  const head=item[0];
  if(head==='wire'){
   const pts=find(item,'pts'),ax=Number(pts[1][1]),ay=Number(pts[1][2]),bx=Number(pts[2][1]),by=Number(pts[2][2]);
   nets.join(at(ax,ay),at(bx,by));segments.push({ax,ay,bx,by});
  }else if(head==='junction'||head==='no_connect'){if(head==='junction'){const p=find(item,'at');points.push([Number(p[1]),Number(p[2])]);}}
  else if(head==='label'||head==='global_label'||head==='hierarchical_label'){
   const p=find(item,'at'),x=Number(p[1]),y=Number(p[2]),name=unquote(item[1]);
   points.push([x,y]);
   const tag=head==='global_label'?'G:'+name:head==='hierarchical_label'?prefix+'H:'+name:prefix+'L:'+name;
   nets.join(at(x,y),tag);
   out.labels.push({tag,name,point:at(x,y),weight:head==='global_label'?3:head==='label'?2:1});
  }else if(head==='symbol'){
   const libId=textOf(item,'lib_id'),lib=libs.get(libId);
   if(!lib)continue;
   const p=find(item,'at'),x=Number(p[1]),y=Number(p[2]),rot=Number(p[3]||0),mirror=find(item,'mirror')?.[1],unit=numberOf(item,'unit',1,1);
   const fields={};
   for(const q of findAll(item,'property'))fields[unquote(q[1])]=unquote(q[2]);
   let reference=fields.Reference;
   const instances=find(item,'instances');
   if(instances)for(const project of findAll(instances,'project'))for(const entry of findAll(project,'path'))if(unquote(entry[1])===here)reference=textOf(entry,'reference')||reference;
   const a=rot*Math.PI/180,cos=Math.round(Math.cos(a)),sin=Math.round(Math.sin(a));
   // KiCad rotates first and mirrors the result.
   const pinsHere=lib.pins.filter(q=>!q.unit||q.unit===unit).map(q=>{
    const px=q.x,py=-q.y;
    let rx=px*cos+py*sin,ry=-px*sin+py*cos;
    if(mirror==='x')ry=-ry;
    if(mirror==='y')rx=-rx;
    return {...q,wx:x+rx,wy:y+ry};
   });
   for(const q of pinsHere)points.push([q.wx,q.wy]);
   if(lib.power){for(const q of pinsHere){if(q.type!=='power_in')continue;const name=fields.Value||q.name,tag='G:'+name;nets.join(at(q.wx,q.wy),tag);out.labels.push({tag,name,point:at(q.wx,q.wy),weight:4});}continue;}
   for(const q of pinsHere)if(q.type==='power_in'&&q.hidden)nets.join(at(q.wx,q.wy),'G:'+q.name);
   out.symbols.push({libId,x,y,rot,fields,reference,pins:pinsHere,unit,prefix,sheet:depth});
  }else if(head==='sheet'){
   const uuid=textOf(item,'uuid'),fields={};
   for(const q of findAll(item,'property'))fields[unquote(q[1])]=unquote(q[2]);
   const file=(fields.Sheetfile||fields['Sheet file']||'').split(/[\\/]/).pop(),child=prefix+uuid+'/';
   for(const pin of findAll(item,'pin')){
    const q=find(pin,'at'),x=Number(q[1]),y=Number(q[2]);
    points.push([x,y]);
    nets.join(at(x,y),child+'H:'+unquote(pin[1]));
   }
   readInstance(files,file,here+'/'+uuid,child,nets,out,depth+1);
  }
 }
 // Anything landing inside a wire joins it.
 for(const [x,y]of points)for(const s of segments){
  const dx=s.bx-s.ax,dy=s.by-s.ay,l=dx*dx+dy*dy;
  if(!l)continue;
  const t=((x-s.ax)*dx+(y-s.ay)*dy)/l;
  if(t>=-1e-6&&t<=1+1e-6&&Math.abs(s.ax+t*dx-x)<.005&&Math.abs(s.ay+t*dy-y)<.005)nets.join(at(x,y),at(s.ax,s.ay));
 }
}
export function importSchematic(sheets,name='Proyecto KiCad'){
 const files=new Map(sheets.map(s=>[s.name,s.text])),nets=new Nets(),found={symbols:[],labels:[]};
 readInstance(files,sheets[0].name,'','',nets,found);
 if(!found.symbols.length)throw Error('El esquema no tiene componentes.');
 const named=new Map();
 for(const l of found.labels.sort((a,b)=>b.weight-a.weight||a.name.length-b.name.length)){const r=nets.find(l.point);if(!named.has(r))named.set(r,l.name);}
 // Labels are the only connection here, so two nets must never end up with one name.
 let automatic=0;
 const taken=new Map(),finalName=new Map();
 const safeName=text=>text.replace(/[^\p{L}\p{N}_+\-.]/gu,'_').slice(0,22)||'N';
 const netName=point=>{
  const r=nets.find(point);
  if(finalName.has(r))return finalName.get(r);
  const base=safeName(named.get(r)||`N${++automatic}`);
  let name=base,n=1;
  while(taken.has(name)&&taken.get(name)!==r)name=`${base}_${++n}`;
  taken.set(name,r);finalName.set(r,name);
  return name;
 };
 // Units of one part share a reference: they become a single component.
 const parts=new Map();
 for(const s of found.symbols){
  if(!s.reference||/\?$/.test(s.reference)||s.reference.startsWith('#'))continue;
  const k=s.reference;
  if(parts.has(k))parts.get(k).pins.push(...s.pins);else parts.set(k,{...s,pins:[...s.pins]});
 }
 const components=[],used=new Set();
 const cleanRef=ref=>{let out=ref.replace(/[^A-Za-z0-9_]/g,'_');if(!/^[A-Za-z]/.test(out))out='U'+out;return out.slice(0,24);};
 let labelIndex=0;
 const occupied=new Map();
 const scale=v=>Math.round(v/SCALE/10)*10;
 for(const part of parts.values()){
  let ref=cleanRef(part.reference),n=1;
  while(used.has(ref))ref=cleanRef(part.reference)+'_'+(++n);
  used.add(ref);
  const short=part.libId.split(':').pop(),hit=typeMap.find(([pattern])=>pattern.test(short));
  const order=hit?pinOrder[hit[1]]:null;
  const distinct=[...new Map(part.pins.map(p=>[p.number,p])).values()];
  const mapped=hit&&(order?order.every(number_=>distinct.some(p=>p.number===number_))&&distinct.length===order.length:false);
  const type=mapped?hit[1]:'kicadpart';
  const c=makeComponent(type,scale(part.x+(part.sheet?part.sheet*420:0)),scale(part.y));
  c.ref=ref;
  const value=part.fields.Value||'';
  if(type==='kicadpart'){c.pinList=distinct.map(p=>(p.name&&p.name!=='~'?p.name:p.number).slice(0,20));c.padList=distinct.map(p=>p.number);c.part=value.slice(0,40);}
  else{try{const v=parseValue(value);if(Number.isFinite(v)&&v>0)c.value=v;else c.part=value.slice(0,40);}catch{c.part=value.slice(0,40);}}
  if(part.fields.Footprint)c.footprint=part.fields.Footprint.slice(0,160);
  // Pins connect by position here: a part moves until none of its pins lands on
  // the pin of another net.
  const wanted=pins(c).map((_,i)=>{
   const number_=type==='kicadpart'?c.padList[i]:order[i],pin=distinct.find(q=>q.number===number_);
   return pin?netName(part.prefix+key(pin.wx,pin.wy)):null;
  });
  const x0=c.x,y0=c.y;
  for(let k=0;k<4000;k++){
   const ring=Math.ceil(Math.sqrt(k)),dx=((k*7)%(2*ring+1)-ring)*10,dy=((k*3)%(2*ring+1)-ring)*10;
   c.x=x0+(k?dx*2:0);c.y=y0+(k?dy*2:0);
   if(pins(c).every((p,i)=>{const seen=occupied.get(`${p.x},${p.y}`);return seen===undefined;}))break;
  }
  components.push(c);
  pins(c).forEach((p,i)=>{
   const net=wanted[i],spot=`${p.x},${p.y}`;
   occupied.set(spot,net||'');
   if(!net)return;
   labelIndex++;
   if(net==='GND'){const g=makeComponent('ground',p.x,p.y+30);g.ref=`GND${labelIndex}`;components.push(g);return;}
   const label=makeComponent('netlabel',p.x,p.y-30);
   label.net=net;label.ref=`N${labelIndex}`;
   components.push(label);
  });
 }
 return {version:1,id:crypto.randomUUID(),name:String(name||'Proyecto KiCad').slice(0,100),description:'Importado de KiCad',components,wires:[]};
}
