// KiCad schematics, both ways. Export writes a self-contained sheet with its own
// embedded symbols. Import keeps the design as it was drawn: every sheet in its own page,
// the original symbols, wires and labels, and the nets resolved the way KiCad does.
import {parseSexpr,stringify,quote,number,unquote,find,findAll,textOf,numberOf} from './sexpr.mjs';
import {pins,makeComponent,byType} from '../catalog.mjs';
import {extraPins} from '../pin-layouts.mjs';
import {packageFor,virtualTypes,shortedPins} from './part-map.mjs';
import {schematicNetlist} from './sync.mjs';
import {format,parseValue} from '../catalog.mjs';
import {topology} from '../engine.mjs';
import {SCALE,px,plainText,effectsOf,placement,Drawing,readLibrarySymbol,unitPins,drawSymbol,drawField,drawLabel,drawSheetPin} from './kicad-draw.mjs';

const PAGE_X=50,PAGE_Y=40,ROOT_VERSION=20250114;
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
// The drawing of an imported part, back in KiCad's library coordinates.
function artGraphics(art){
 const out=[];
 for(const s of art.shapes){
  const line=stroke(s.w?mm(s.w):0),fill=s.f===1?['fill',['type','outline']]:s.f===2?['fill',['type','background']]:fillNone;
  if(s.c){out.push(['circle',['center',number(mm(s.c[0])),number(-mm(s.c[1]))],['radius',number(mm(s.c[2]))],line,fill]);continue;}
  const values=(s.d.match(/-?[\d.]+/g)||[]).map(Number),pts=[];
  for(let i=0;i+1<values.length;i+=2)pts.push([values[i],values[i+1]]);
  if(s.d.includes('Z'))pts.push(pts[0]);
  if(pts.length>1)out.push(['polyline',['pts',...pts.map(p=>['xy',number(mm(p[0])),number(-mm(p[1]))])],line,fill]);
 }
 for(const t of art.texts)if(t.t){
  const size=number(mm(t.s));
  out.push(['text',quote(t.t),['at',number(mm(t.x)),number(-mm(t.y)),t.r?'900':'0'],['effects',['font',['size',size,size]],...(t.h&&t.h!=='c'?[['justify',t.h==='l'?'left':'right']]:[])]]);
 }
 return out;
}
// One library symbol per component type, drawn around the pins CircuitLab uses. A part
// with a drawing of its own gets a symbol of its own.
function librarySymbol(id,c,pinList,pads,power={},source=null,unit=1){
 const art=source?.art,shape=art?null:shapes[family[c.type]];
 const positions=pinList.map(p=>({x:mm(p.x),y:-mm(p.y)}));
 let box=null;
 if(!shape){
  const xs=positions.map(p=>p.x),ys=positions.map(p=>p.y);
  box=[Math.min(...xs,0)+1.27,Math.min(...ys,0)-1.27,Math.max(...xs,0)-1.27,Math.max(...ys,0)+1.27];
  if(box[0]>box[2]-2.54){box[0]=-2.54;box[2]=2.54;}
  if(box[3]-box[1]<2.54){box[1]=-2.54;box[3]=2.54;}
 }
 const prop=(name,value,y,hide)=>['property',quote(name),quote(value),['at','0',number(y),'0'],['effects',['font',['size','1.27','1.27']],...(hide?[['hide','yes']]:[])]];
 const pinNodes=positions.map((p,i)=>{
  const angle=Math.abs(p.x)>=Math.abs(p.y)?(p.x<0?0:180):(p.y<0?90:270);
  const name=source?.pinList?.[i]||extraPins[c.type]?.[i]?.name||'';
  return ['pin','passive','line',['at',number(p.x),number(p.y),String(angle)],['length',art?'0':'2.54'],['name',quote(name.replace(/[̲̅]/g,'')||'~'),['effects',['font',['size','1.016','1.016']]]],['number',quote(pads[i]||String(i+1)),['effects',['font',['size','1.016','1.016']]]]];
 });
 // Supply pins the symbol does not draw: hidden power inputs join their net by name.
 // A hidden no-connect pin goes back as one, and KiCad gives it the same "unconnected" name.
 Object.entries(power).forEach(([number_,net],i)=>{const stub=net.startsWith('unconnected-(');pinNodes.push(['pin',stub?'no_connect':'power_in','line',['at',number(-5.08+i*2.54),'0','0'],['length','0'],['hide','yes'],['name',quote(stub?'NC':net),['effects',['font',['size','1.016','1.016']]]],['number',quote(number_),['effects',['font',['size','1.016','1.016']]]]]);});
 const body=art?artGraphics(art):shape?shape.map(graphic):[['rectangle',['start',number(box[0]),number(box[1])],['end',number(box[2]),number(box[3])],stroke(),['fill',['type','background']]]];
 const drawn=['symbol',quote(`${id}_${unit}_1`),...body,...pinNodes];
 if(unit>1)return drawn;
 return ['symbol',quote(`CircuitLab:${id}`),...(art?[['pin_numbers',['hide','yes']],['pin_names',['offset','0'],['hide','yes']]]:[['pin_names',['offset','1.016']]]),['exclude_from_sim','no'],['in_bom','yes'],['on_board','yes'],prop('Reference',c.prefix||'U',-5,false),prop('Value',id,5,false),prop('Footprint','',0,true),prop('Datasheet','',0,true),prop('Description','',0,true),drawn,['embedded_fonts','no']];
}
export function exportSchematic(project,name){
 const root=uid(),symbols=new Map(),units=new Map(),parts=[],wires=[],labels=[],powers=[],junctions=[];
 let minX=Infinity,minY=Infinity;
 for(const c of project.components){minX=Math.min(minX,c.x);minY=Math.min(minY,c.y);}
 const X=x=>PAGE_X+mm(x-(Number.isFinite(minX)?minX:0)),Y=y=>PAGE_Y+mm(y-(Number.isFinite(minY)?minY:0));
 const text=(value,x,y,hide)=>['effects',['font',['size','1.27','1.27']],...(hide?[['hide','yes']]:[])];
 const fieldAt=(c,field,dy)=>{const t=c.art?.texts.find(q=>q.k===field);return t?[X(c.x+t.x),Y(c.y+t.y)]:[X(c.x),Y(c.y)+dy];};
 const property=(field,value,x,y,hide=false)=>['property',quote(field),quote(value),['at',number(x),number(y),'0'],text(value,x,y,hide)];
 let powerIndex=0;
 const gndId='CircuitLab:GND';
 for(const c of project.components){
  if(c.type==='note'){labels.push(['text',quote(String(c.text||'').replace(/\s*\|\s*/g,'\n')),['exclude_from_sim','no'],['at',number(X(c.x)),number(Y(c.y)),'0'],['effects',['font',['size','1.27','1.27']]],['uuid',quote(uid())]]);continue;}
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
  const own=c.art||c.type==='kicadpart',id=own?`${c.type}_${c.partOf||c.ref}`:c.type;
  const key=`CircuitLab:${id}`,unit=c.partOf?(units.get(c.partOf)||0)+1:1,reference=c.partOf||c.ref;
  if(c.partOf)units.set(c.partOf,unit);
  if(!symbols.has(key))symbols.set(key,librarySymbol(id,byType[c.type]||c,list,pads,hidden,own?c:null));
  else if(unit>1){const node=symbols.get(key);node.splice(node.length-1,0,librarySymbol(id,byType[c.type]||c,list,pads,hidden,c,unit));}
  const rot=((c.rotation||0)%360+360)%360,value=c.part||(c.unit?format(c.value,c.unit):String(c.value??''));
  parts.push(['symbol',['lib_id',quote(key)],['at',number(X(c.x)),number(Y(c.y)),String((360-rot)%360)],...(c.mirror?[['mirror',rot%180?'x':'y']]:[]),['unit',String(unit)],['exclude_from_sim','no'],['in_bom',c.symbolFields&&Object.hasOwn(c.symbolFields,'exclude_from_bom')?'no':'yes'],['on_board',c.offBoard?'no':'yes'],['dnp',c.symbolFields&&Object.hasOwn(c.symbolFields,'dnp')?'yes':'no'],['fields_autoplaced','yes'],['uuid',quote(c.id)],property('Reference',reference,...fieldAt(c,'ref',-6)),property('Value',value,...fieldAt(c,'value',6)),property('Footprint',choice?.id||'',X(c.x),Y(c.y),true),property('Datasheet',c.symbolFields?.Datasheet||'',X(c.x),Y(c.y),true),property('Description',c.symbolFields?.Description||'',X(c.x),Y(c.y),true),...Object.entries(c.symbolFields||{}).filter(([k])=>!['Datasheet','Description','exclude_from_bom','dnp'].includes(k)).map(([k,v])=>property(k,v,X(c.x),Y(c.y),true)),...[...pads,...Object.keys(hidden)].map(n=>['pin',quote(n),['uuid',quote(uid())]]),['instances',['project',quote(name),['path',quote('/'+root),['reference',quote(reference)],['unit',String(unit)]]]]]);
 }
 // Every net carries its name, so the board and the sheet agree on it in KiCad too.
 const named=new Set(['GND']);
 for(const part of schematicNetlist(project).parts){
  const c=project.components.find(k=>k.id===part.id),choice=packageFor(c,pins(c).length);
  pins(c).forEach((p,i)=>{
   const net=part.pads[choice.pads[i]];
   // KiCad names a lone pin by itself; a label there would only add an ERC warning.
   if(!net||named.has(net)||net.startsWith('unconnected-('))return;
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
 // Sheets side by side need more room than any standard paper.
 const wide=project.pages?.length>1,paper=wide?['paper','"User"',number(Math.max(...project.pages.map(p=>mm(p.x+p.w)))+2*PAGE_X),number(Math.max(...project.pages.map(p=>mm(p.y+p.h)))+2*PAGE_Y)]:['paper','"A3"'];
 const node=['kicad_sch',['version',String(ROOT_VERSION)],['generator','"circuitlab"'],['generator_version','"1.0"'],['uuid',quote(root)],paper,['lib_symbols',...symbols.values()],...junctions,...wires,...labels,...parts,...powers,['sheet_instances',['path','"/"',['page','"1"']]],['embedded_fonts','no']];
 return stringify(node);
}

// ---- import ----------------------------------------------------------------------
const typeMap=[
 [/^R(_Small|_US|_Small_US)?$/,'resistor'],[/^(R_POT|POT|R_Potentiometer)/,'pot'],[/^C(_Small)?$/,'capacitor'],[/^(C_Polarized|CP)(_Small|_US)?\d*$/,'electrolytic'],[/^L(_Small|_Core.*)?$/,'inductor'],
 [/^(D_Zener|ZENER)/,'zener'],[/^D_Schottky/,'schottky'],[/^(D|D_Small|DIODE)$/,'diode'],[/^LED/,'led'],[/^(Q_NPN|NPN|BC54|BC8|2N3904|2N2222|MMBT3904)/,'npn'],[/^(Q_PNP|PNP|BC55|2N3906|MMBT3906)/,'pnp'],[/^(Q_NMOS|2N7|BSS138|IRF[0-9])/,'nmos'],[/^Q_PMOS/,'pmos'],[/^Fuse/,'fuse'],[/^Crystal/,'crystal'],[/^Battery/,'battery'],[/^SW_Push/,'button'],
];
const pinOrder={resistor:['1','2'],capacitor:['1','2'],electrolytic:['1','2'],inductor:['1','2'],fuse:['1','2'],diode:['2','1'],zener:['2','1'],schottky:['2','1'],led:['2','1'],crystal:['1','2'],button:['1','2'],battery:['1','2'],pot:['1','3','2']};
const PAPER={A5:[210,148],A4:[297,210],A3:[420,297],A2:[594,420],A1:[841,594],A0:[1189,841],A:[279.4,215.9],B:[431.8,279.4],C:[558.8,431.8],D:[863.6,558.8],E:[1117.6,863.6],USLetter:[279.4,215.9],USLegal:[355.6,215.9],USLedger:[431.8,279.4]};
const SHEET_GRAPHICS=new Set(['polyline','rectangle','circle','arc','bezier']);
const key=(x,y)=>`${Math.round(x*100)},${Math.round(y*100)}`;
// ---- KiCad's net names -------------------------------------------------------------
// The same rules KiCad applies, so a board made from the sheet carries the names KiCad
// would give it: the strongest driver of each net names it (global label, power symbol,
// local label, hierarchical label, sheet pin, then a pin); local names carry the sheet
// path; a net named after a pin prefers a pin with a name and then the alphabetically
// first one; a pin alone on its net is "unconnected".
const netText=s=>String(s??'').replace(/[\r\n]/g,'').replace(/\//g,'{slash}');
const unitLetter=unit=>{let s='',n=unit;do{n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}while(n>0);return s;};
const shownPinName=q=>q.name&&q.name!=='~'?q.name:'';
// What follows the reference in a pin's net name: "A", "GPIO0", or "GND-Pad3" when
// another pin of the unit has the same name. Empty for a pin known only by its number.
function pinLabel(s,q){
 const name=shownPinName(q);
 if(!name||name===q.number)return '';
 const multiple=s.pins.some(p=>p!==q&&shownPinName(p)===name&&p.number!==q.number);
 return netText(name)+(multiple?`-Pad${netText(q.number)}`:'');
}
function pinNetName(s,q,alone){
 const open=alone||q.type==='no_connect'?'unconnected-(':'Net-(',label=pinLabel(s,q),pad=`-Pad${netText(q.number)}`;
 if(label)return `${open}${s.reference}${s.lib.units>1?unitLetter(s.unit):''}-${label}${open==='unconnected-('&&!label.endsWith(pad)?pad:''})`;
 return `${open}${s.reference}${pad})`;
}
const PRIORITY={pin:1,sheetPin:2,hierarchical:3,local:4,localPower:5,power:6,global:7};
function kicadNetNames(found,nets){
 const drivers=new Map(),pinCount=new Map();
 const add=(root,d)=>{if(!drivers.has(root))drivers.set(root,[]);drivers.get(root).push(d);};
 for(const d of [...found.labels,...found.drivers])if(d.priority)add(nets.find(d.point),d);
 for(const page of found.pages)for(const s of [...page.symbols,...page.flags])for(const q of s.pins){const r=nets.find(s.prefix+key(q.wx,q.wy));pinCount.set(r,(pinCount.get(r)||0)+1);}
 for(const page of found.pages)for(const s of page.symbols){
  if(!s.reference||s.reference.startsWith('#')||s.offBoard)continue;
  for(const q of s.pins){
   if(q.type==='power_in'&&q.hidden)continue;
   const r=nets.find(s.prefix+key(q.wx,q.wy));
   add(r,{priority:PRIORITY.pin,full:pinNetName(s,q,pinCount.get(r)===1),depth:0});
  }
 }
 const better=(a,b)=>{
  if(a.priority!==b.priority)return a.priority>b.priority;
  if(a.priority>=PRIORITY.hierarchical&&a.depth!==b.depth)return a.depth<b.depth;
  if(!!a.power!==!!b.power)return !!a.power;
  const la=a.full.includes('-Pad'),lb=b.full.includes('-Pad');
  if(la!==lb)return lb;
  return a.full<b.full;
 };
 const names=new Map();
 for(const [root,list]of drivers){let best=list[0];for(const d of list)if(better(d,best))best=d;names.set(root,best.full);}
 return names;
}
class Nets{
 constructor(){this.parent=new Map();}
 find(a){if(!this.parent.has(a)){this.parent.set(a,a);return a;}let r=a;while(this.parent.get(r)!==r)r=this.parent.get(r);while(this.parent.get(a)!==r){const n=this.parent.get(a);this.parent.set(a,r);a=n;}return r;}
 join(a,b){this.parent.set(this.find(a),this.find(b));}
}
function libraries(root){
 const libs=new Map(),table=find(root,'lib_symbols');
 if(!table)return libs;
 const nodes=findAll(table,'symbol');
 for(const s of nodes)libs.set(unquote(s[1]),readLibrarySymbol(s));
 for(const s of nodes){
  const parent=find(s,'extends');
  if(!parent)continue;
  const id=unquote(s[1]),prefix=id.includes(':')?id.split(':')[0]+':':'',base=libs.get(prefix+unquote(parent[1])),own=libs.get(id);
  if(!base)continue;
  if(!own.pins.length)own.pins=base.pins;
  if(!own.items.length)own.items=base.items;
  own.units||=base.units;own.power||=base.power;own.local||=base.local;
  if(!own.names){own.showNames=base.showNames;own.nameOffset=base.nameOffset;}
  if(!find(s,'pin_numbers'))own.showNumbers=base.showNumbers;
 }
 return libs;
}
function pageHeader(root){
 const node=find(root,'paper'),id=node?unquote(node[1]):'A4',block=find(root,'title_block')||[];
 let [pw,ph]=id==='User'&&node?[Number(node[2]),Number(node[3])]:PAPER[id]||PAPER.A4;
 if(node?.includes('portrait'))[pw,ph]=[ph,pw];
 return {paper:id,pw,ph,title:plainText(textOf(block,'title')),date:textOf(block,'date'),rev:textOf(block,'rev'),company:plainText(textOf(block,'company')),comments:findAll(block,'comment').map(c=>plainText(unquote(c[2])))};
}
const fieldsOf=props=>Object.fromEntries(props.map(q=>[unquote(q[1]),unquote(q[2])]));
const onSegment=(x,y,s)=>{
 const dx=s.bx-s.ax,dy=s.by-s.ay,l=dx*dx+dy*dy;
 if(!l)return false;
 const t=((x-s.ax)*dx+(y-s.ay)*dy)/l;
 return t>=-1e-6&&t<=1+1e-6&&Math.abs(s.ax+t*dx-x)<.005&&Math.abs(s.ay+t*dy-y)<.005;
};
// Walks one instance of a sheet. The same file used twice gives two sets of parts.
function readInstance(files,fileName,path,prefix,nets,out,meta,depth=0){
 const text=files.get(fileName);
 if(text===undefined||depth>12)return;
 const root=parseSexpr(text);
 if(root[0]!=='kicad_sch')throw Error('El archivo no es un esquema de KiCad.');
 const libs=libraries(root),rootUuid=textOf(root,'uuid'),here=path||'/'+rootUuid,segments=[],points=[];
 const page={...pageHeader(root),file:fileName,name:meta.name,path:meta.path,order:meta.order,prefix,wires:segments,buses:[],entries:[],noConnects:[],labels:[],texts:[],textBoxes:[],graphics:[],boxes:[],symbols:[],powers:[],flags:[]};
 out.pages.push(page);
 const at=(x,y)=>prefix+key(x,y);
 for(const item of root){
  if(!Array.isArray(item))continue;
  const head=item[0];
  if(head==='wire'||head==='bus'){
   const pts=find(item,'pts'),ax=Number(pts[1][1]),ay=Number(pts[1][2]),bx=Number(pts[2][1]),by=Number(pts[2][2]);
   if(head==='bus'){page.buses.push({ax,ay,bx,by});continue;}
   nets.join(at(ax,ay),at(bx,by));segments.push({ax,ay,bx,by});
  }else if(head==='junction'){const p=find(item,'at');points.push([Number(p[1]),Number(p[2])]);}
  else if(head==='no_connect'){const p=find(item,'at');page.noConnects.push([Number(p[1]),Number(p[2])]);}
  else if(head==='bus_entry'){const p=find(item,'at'),s=find(item,'size');page.entries.push({x:Number(p[1]),y:Number(p[2]),dx:Number(s?.[1]||0),dy:Number(s?.[2]||0)});}
  else if(head==='label'||head==='global_label'||head==='hierarchical_label'){
   const p=find(item,'at'),x=Number(p[1]),y=Number(p[2]),name=plainText(unquote(item[1]));
   points.push([x,y]);
   // Inside a sheet a hierarchical label and a local one with the same name are one net.
   const tag=head==='global_label'?'G:'+name:prefix+'L:'+name;
   nets.join(at(x,y),tag);
   page.labels.push({kind:head,name,x,y,angle:Number(p[3]||0),shape:textOf(item,'shape',1,'passive'),effects:effectsOf(item),point:at(x,y)});
   const global=head==='global_label';
   out.labels.push({tag,name,point:at(x,y),weight:global?3:head==='label'?2:1,priority:global?PRIORITY.global:head==='label'?PRIORITY.local:PRIORITY.hierarchical,full:(global?'':meta.path)+netText(unquote(item[1])),depth});
  }else if(head==='text'){
   const p=find(item,'at');
   if(p)page.texts.push({text:plainText(unquote(item[1])),x:Number(p[1]),y:Number(p[2]),angle:Number(p[3]||0),effects:effectsOf(item)});
  }else if(head==='text_box'){
   const p=find(item,'at'),s=find(item,'size');
   if(p&&s)page.textBoxes.push({text:plainText(unquote(item[1])),x:Number(p[1]),y:Number(p[2]),w:Number(s[1]),h:Number(s[2]),effects:effectsOf(item),node:item});
  }else if(SHEET_GRAPHICS.has(head))page.graphics.push(item);
  else if(head==='symbol'){
   const libId=textOf(item,'lib_id'),lib=libs.get(textOf(item,'lib_name'))||libs.get(libId);
   if(!lib)continue;
   const p=find(item,'at'),x=Number(p[1]),y=Number(p[2]),rot=Number(p[3]||0),mirror=find(item,'mirror')?.[1],unit=numberOf(item,'unit',1,1),style=numberOf(item,'body_style',1,numberOf(item,'convert',1,1));
   const props=findAll(item,'property'),fields=fieldsOf(props);
   let reference=fields.Reference;
   const instances=find(item,'instances');
   if(instances)for(const project of findAll(instances,'project'))for(const entry of findAll(project,'path'))if(unquote(entry[1])===here)reference=textOf(entry,'reference')||reference;
   const T=placement(rot,mirror);
   const pinsHere=unitPins(lib,unit,style).map(q=>{const [rx,ry]=T.point(q.x,q.y);return {...q,wx:x+rx,wy:y+ry};});
   for(const q of pinsHere)points.push([q.wx,q.wy]);
   const entry={lib,libId,x,y,rot,mirror,unit,style,props,fields,reference,pins:pinsHere,uuid:textOf(item,'uuid'),prefix,offBoard:textOf(item,'on_board',1,'yes')==='no',outOfBom:textOf(item,'in_bom',1,'yes')==='no',dnp:textOf(item,'dnp',1,'no')==='yes'};
   if(lib.power){
    const powered=pinsHere.filter(q=>q.type==='power_in');
    for(const q of powered){const name=fields.Value||q.name,tag=(lib.local?prefix+'L:':'G:')+name;nets.join(at(q.wx,q.wy),tag);out.labels.push({tag,name,point:at(q.wx,q.wy),weight:4,priority:lib.local?PRIORITY.localPower:PRIORITY.power,full:(lib.local?meta.path:'')+netText(name),depth,power:true});}
    (powered.length?page.powers:page.flags).push(entry);
    continue;
   }
   for(const q of pinsHere)if(q.type==='power_in'&&q.hidden){nets.join(at(q.wx,q.wy),'G:'+q.name);out.drivers.push({point:at(q.wx,q.wy),priority:PRIORITY.power,full:netText(q.name),depth});}
   page.symbols.push(entry);
  }else if(head==='sheet'){
   const uuid=textOf(item,'uuid'),props=findAll(item,'property'),fields=fieldsOf(props);
   const file=(fields.Sheetfile||fields['Sheet file']||'').split(/[\\/]/).pop(),child=prefix+uuid+'/',name=plainText(fields.Sheetname||fields['Sheet name']||file);
   const pinList=[];
   for(const pin of findAll(item,'pin')){
    const q=find(pin,'at'),x=Number(q[1]),y=Number(q[2]);
    points.push([x,y]);
    nets.join(at(x,y),child+'L:'+plainText(unquote(pin[1])));
    out.drivers.push({point:at(x,y),priority:PRIORITY.sheetPin,full:meta.path+netText(unquote(pin[1])),depth});
    pinList.push({name:plainText(unquote(pin[1])),shape:pin[2],x,y,angle:Number(q[3]||0),effects:effectsOf(pin),point:at(x,y)});
   }
   const s=find(item,'at'),size=find(item,'size');
   let order=out.pages.length+1;
   const instances=find(item,'instances');
   if(instances)for(const project of findAll(instances,'project'))for(const entry of findAll(project,'path'))if(unquote(entry[1])===here){const n=Number(textOf(entry,'page'));if(Number.isFinite(n)&&n>0)order=n;}
   page.boxes.push({x:Number(s[1]),y:Number(s[2]),w:Number(size[1]),h:Number(size[2]),props,pins:pinList,child});
   readInstance(files,file,here+'/'+uuid,child,nets,out,{name,path:`${meta.path}${name}/`,order},depth+1);
  }
 }
 // Anything landing inside a wire joins it.
 for(const [x,y]of points)for(const s of segments)if(onSegment(x,y,s))nets.join(at(x,y),at(s.ax,s.ay));
 for(const l of page.labels)l.bus=page.buses.some(s=>onSegment(l.x,l.y,s));
 joinBuses(page,nets,prefix,out,depth);
}
// A bus carries names, not copper: members match by position in every name it goes by,
// whether that is a label here or a sheet pin leading to another page.
function joinBuses(page,nets,prefix,out,depth){
 if(!page.buses.length)return;
 const groups=new Nets(),id=i=>'b'+i;
 page.buses.forEach((a,i)=>page.buses.forEach((b,j)=>{if(i<j&&(onSegment(a.ax,a.ay,b)||onSegment(a.bx,a.by,b)||onSegment(b.ax,b.ay,a)||onSegment(b.bx,b.by,a)))groups.join(id(i),id(j));}));
 const groupAt=(x,y)=>{const i=page.buses.findIndex(s=>onSegment(x,y,s));return i<0?null:groups.find(id(i));};
 const vector=name=>{const m=/^(.*)\[(\d+)\.\.(\d+)\]$/.exec(name);if(!m)return null;const a=Number(m[2]),b=Number(m[3]),step=a<=b?1:-1;return Array.from({length:Math.abs(b-a)+1},(_,k)=>m[1]+(a+k*step));};
 const aliases=new Map(),add=(group,scope,names)=>{if(group===null||!names)return;if(!aliases.has(group))aliases.set(group,[]);aliases.get(group).push(names.map(n=>scope+n));};
 for(const l of page.labels)if(l.bus)add(groupAt(l.x,l.y),l.kind==='global_label'?'G:':prefix+'L:',vector(l.name));
 // Each member of a labelled bus is named by that label, as strongly as the label itself.
 for(const l of page.labels){
  if(!l.bus)continue;
  const global=l.kind==='global_label',priority=global?PRIORITY.global:l.kind==='label'?PRIORITY.local:PRIORITY.hierarchical;
  for(const member of vector(l.name)||[])out.drivers.push({point:(global?'G:':prefix+'L:')+member,priority,full:(global?'':page.path)+netText(member),depth});
 }
 for(const box of page.boxes)for(const pin of box.pins)add(groupAt(pin.x,pin.y),box.child+'L:',vector(pin.name));
 for(const list of aliases.values())for(let i=1;i<list.length;i++)list[0].forEach((tag,k)=>{if(list[i][k])nets.join(tag,list[i][k]);});
}
// Wires end to end become one polyline, broken wherever something else connects.
function polylines(segments,stops){
 const id=(x,y)=>`${x},${y}`,seen=new Set(),ends=new Map(),edges=[];
 for(const [ax,ay,bx,by]of segments){
  const k=ax<bx||ax===bx&&ay<by?`${ax},${ay},${bx},${by}`:`${bx},${by},${ax},${ay}`;
  if(seen.has(k))continue;
  seen.add(k);
  const edge={a:{x:ax,y:ay},b:{x:bx,y:by},used:false};
  edges.push(edge);
  for(const p of [edge.a,edge.b]){const n=id(p.x,p.y);if(!ends.has(n))ends.set(n,[]);ends.get(n).push(edge);}
 }
 const through=p=>{const n=id(p.x,p.y);return ends.get(n).length===2&&!stops.has(n);};
 const straight=(a,b,c)=>(a.x===b.x&&b.x===c.x)||(a.y===b.y&&b.y===c.y);
 const walk=(edge,from)=>{
  const points=[from];
  let at=from,current=edge;
  while(current){
   current.used=true;
   const next=at===current.a||(at.x===current.a.x&&at.y===current.a.y)?current.b:current.a;
   // A vertex touching another wire would connect to it: only corners stay.
   if(points.length>1&&straight(points.at(-2),points.at(-1),next))points.pop();
   points.push(next);
   at=next;
   current=through(next)?ends.get(id(next.x,next.y)).find(e=>!e.used):null;
  }
  return points;
 };
 const out=[];
 for(const edge of edges)if(!edge.used&&!through(edge.a))out.push(walk(edge,edge.a));
 for(const edge of edges)if(!edge.used&&!through(edge.b))out.push(walk(edge,edge.b));
 for(const edge of edges)if(!edge.used)out.push(walk(edge,edge.a));
 return out;
}
function layoutPages(pages){
 const columns=Math.ceil(Math.sqrt(pages.length)),gap=300,size=v=>Math.ceil(v/SCALE/10)*10;
 const widths=[],heights=[];
 pages.forEach((p,i)=>{const c=i%columns,r=Math.floor(i/columns);widths[c]=Math.max(widths[c]||0,size(p.pw));heights[r]=Math.max(heights[r]||0,size(p.ph));});
 pages.forEach((p,i)=>{
  const c=i%columns,r=Math.floor(i/columns);
  p.x=widths.slice(0,c).reduce((a,b)=>a+b+gap,0);
  p.y=heights.slice(0,r).reduce((a,b)=>a+b+gap,0);
 });
}
// Positions are the connection here, and a label may be all that is left where KiCad
// relied on something else. Every pin must end up on the net KiCad says it is on.
function reconcile(project,expected,addLabel){
 const top=topology(project,{automaticReference:true}),groups=new Map(),seen=new Map();
 let shorted=0;
 for(const c of project.components){
  const nets=expected.get(c.id);
  if(!nets)continue;
  pins(c).forEach((p,i)=>{
   const net=nets[i],node=top.cp[c.id][i];
   if(!net)return;
   if(!groups.has(net))groups.set(net,new Map());
   if(!groups.get(net).has(node))groups.get(net).set(node,p);
   if(seen.has(node)&&seen.get(node)!==net)shorted++;
   seen.set(node,net);
  });
 }
 let added=0;
 for(const [net,nodes]of groups)if(nodes.size>1)for(const p of nodes.values()){addLabel(net,p);added++;}
 return {added,shorted};
}
export function importSchematic(sheets,name='Proyecto KiCad'){
 const files=new Map(sheets.map(s=>[s.name,s.text])),nets=new Nets(),found={pages:[],labels:[],drivers:[]};
 readInstance(files,sheets[0].name,'','',nets,found,{name:'',path:'/',order:1});
 if(!found.pages.some(p=>p.symbols.length))throw Error('El esquema no tiene componentes.');
 // In KiCad a local or hierarchical label joins the global label or power net that has its name.
 const tags=[...nets.parent.keys()],globals=new Set(tags.filter(k=>k.startsWith('G:')).map(k=>k.slice(2)));
 for(const k of tags){const i=k.indexOf('L:');if(i>=0&&globals.has(k.slice(i+2)))nets.join(k,'G:'+k.slice(i+2));}
 const kicad=kicadNetNames(found,nets),kicadByName=new Map();
 const named=new Map();
 for(const l of found.labels.sort((a,b)=>b.weight-a.weight||a.name.length-b.name.length)){const r=nets.find(l.point);if(!named.has(r))named.set(r,l.name);}
 // Labels join nets by name across sheets, so two nets must never end up with one name.
 let automatic=0;
 const taken=new Map(),finalName=new Map();
 const safeName=text=>plainText(text).replace(/[^\p{L}\p{N}_+\-.]/gu,'_').slice(0,22)||'N';
 const netName=point=>{
  const r=nets.find(point);
  if(finalName.has(r))return finalName.get(r);
  const base=safeName(named.get(r)||`N${++automatic}`);
  let name=base,n=1;
  while(taken.has(name)&&taken.get(name)!==r)name=`${base}_${++n}`;
  taken.set(name,r);finalName.set(r,name);
  if(kicad.has(r))kicadByName.set(name,kicad.get(r));
  return name;
 };
 const pages=found.pages.slice().sort((a,b)=>a.order-b.order);
 layoutPages(pages);
 const components=[],wires=[],expected=new Map(),refs=new Set(),ids=new Set();
 const uniqueRef=base=>{let ref=base,n=1;while(refs.has(ref))ref=`${base}_${++n}`.slice(0,25);refs.add(ref);return ref;};
 const cleanRef=ref=>{let out=String(ref||'U').replace(/[^A-Za-z0-9_]/g,'_');if(!/^[A-Za-z]/.test(out))out='U'+out;return out.slice(0,22);};
 const sequence=new Map();
 const nextRef=prefix=>{let n=sequence.get(prefix)||0,ref;do{ref=`${prefix}${++n}`;}while(refs.has(ref));sequence.set(prefix,n);refs.add(ref);return ref;};
 const place=(c,uuid)=>{if(uuid&&/^[A-Za-z0-9_-]{1,80}$/.test(uuid)&&!ids.has(uuid))c.id=uuid;ids.add(c.id);components.push(c);return c;};
 const netPart=(net,x,y,art)=>{
  const ground=net==='GND',c=makeComponent(ground?'ground':'netlabel',x,y);
  c.ref=nextRef(ground?'GND':'N');
  if(!ground)c.net=net;
  // The name KiCad gives the net, when the sheet's own label cannot carry it.
  const full=kicadByName.get(net);
  if(full&&full!==(ground?'GND':net))c.netName=full;
  c.art={...art,net};
  expected.set(c.id,[net]);
  return place(c);
 };
 for(const page of pages){
  const X=v=>page.x+Math.round(v/SCALE),Y=v=>page.y+Math.round(v/SCALE),P=(x,y)=>[px(x),px(y)],art=new Drawing(),first=components.length;
  const addNote=(text,x,y,angle,e)=>{
   if(!text.trim())return;
   const rows=text.replace(/\|/g,'¦').split('\n'),size=Math.round(px(e.size)*13.6)/10,line=size*1.2,vertical=Math.round(angle/90)%2!==0;
   const c=makeComponent('note',X(x),Y(y));
   c.ref=nextRef('TXT');c.text=rows.join(' | ').slice(0,2000);c.fontSize=size;
   if(e.h!=='l')c.align=e.h;
   const shift=e.v==='t'?size*.8:e.v==='b'?-(rows.length-1)*line:size*.34-(rows.length-1)*line/2;
   if(vertical){c.rotation=270;c.x+=Math.round(shift);}else c.y+=Math.round(shift);
   place(c);
  };
  const flags=new Set(page.noConnects.map(([x,y])=>key(x,y)));
  for(const s of page.symbols){
   const unitted=s.lib.units>1&&s.unit>0,reference=cleanRef(s.reference);
   // Symbols without a part, such as logos, only belong to the drawing.
   if(!s.reference||s.reference.startsWith('#')){drawSymbol(s.lib,{unit:s.unit,style:s.style,rot:s.rot,mirror:s.mirror,origin:[s.x,s.y]},art);for(const q of s.props)drawField(art,q,{origin:[0,0],rot:s.rot,mirror:s.mirror});continue;}
   const short=s.libId.split(':').pop().replace(/^Device_/,''),hit=typeMap.find(([pattern])=>pattern.test(short)),order=hit?pinOrder[hit[1]]:null;
   const hiddenSupply=q=>q.hidden&&(q.type==='power_in'||q.type==='no_connect');
   const distinct=[...new Map(s.pins.filter(q=>!hiddenSupply(q)).map(p=>[p.number,p])).values()];
   const mapped=!!order&&order.every(n=>distinct.some(p=>p.number===n))&&distinct.length===order.length;
   const type=mapped?hit[1]:'kicadpart',terminals=mapped?order.map(n=>distinct.find(p=>p.number===n)):distinct;
   const c=makeComponent(type,X(s.x),Y(s.y));
   c.ref=uniqueRef(unitted?cleanRef(s.reference+String.fromCharCode(64+s.unit)):reference);
   if(unitted)c.partOf=reference;
   if(s.offBoard)c.offBoard=true;
   const value=plainText(s.fields.Value||'').slice(0,40);
   if(value)c.part=value;
   if(type==='kicadpart'){c.pinList=terminals.map(p=>(p.name&&p.name!=='~'?plainText(p.name):p.number).slice(0,20));c.padList=terminals.map(p=>p.number);}
   else{try{const v=parseValue(value);if(Number.isFinite(v)&&v>0)c.value=v;}catch{}}
   if(s.fields.Footprint)c.footprint=s.fields.Footprint.slice(0,160);
   // The rest of the symbol's fields (MPN, LCSC, Datasheet…) go to the footprint, as KiCad copies them.
   // A symbol left out of the BOM or not fitted reaches the footprint as an empty field, as in KiCad's netlist.
   const extra=[...Object.entries(s.fields).filter(([k])=>k&&!['Reference','Value','Footprint'].includes(k)),...(s.outOfBom?[['exclude_from_bom','']]:[]),...(s.dnp?[['dnp','']]:[])].slice(0,64);
   if(extra.length)c.symbolFields=Object.fromEntries(extra.map(([k,v])=>[k.slice(0,100).replace(/[\u0000-\u001f]/g,' '),String(v??'').slice(0,2000)]));
   c.pinNames=terminals.map(q=>pinLabel(s,q));
   // Hidden supply pins join their net by name; hidden no-connect pins stay alone, under
   // the "unconnected" name KiCad gives them.
   const supplies=s.pins.filter(q=>q.hidden&&q.type==='power_in'),stubs=s.pins.filter(q=>q.hidden&&q.type==='no_connect');
   const supplyName=q=>{const point=s.prefix+key(q.wx,q.wy);return kicad.get(nets.find(point))||netName(point);};
   if(supplies.length||stubs.length)c.hiddenPads=Object.fromEntries([...supplies.map(q=>[q.number,supplyName(q)]),...stubs.map(q=>[q.number,pinNetName(s,q,true)])]);
   const drawing=drawSymbol(s.lib,{unit:s.unit,style:s.style,rot:s.rot,mirror:s.mirror});
   for(const q of s.props){
    const field=unquote(q[1]);
    drawField(drawing,q,{origin:[s.x,s.y],rot:s.rot,mirror:s.mirror,key:field==='Reference'?'ref':field==='Value'?'value':undefined});
   }
   drawing.pins=terminals.map(q=>[X(q.wx)-c.x,Y(q.wy)-c.y]);
   for(const [x,y]of drawing.pins)drawing.grow(x,y);
   c.art=drawing.finish({tap:1});
   const unused=terminals.flatMap((q,i)=>q.type==='no_connect'||flags.has(key(q.wx,q.wy))?[i]:[]);
   if(unused.length)c.ncPins=unused;
   place(c,s.uuid);
   expected.set(c.id,terminals.map(q=>netName(s.prefix+key(q.wx,q.wy))));
  }
  page.partCount=components.length-first;
  for(const s of page.powers){
   const q=s.pins.find(p=>p.type==='power_in'),net=netName(s.prefix+key(q.wx,q.wy)),x=X(s.x),y=Y(s.y);
   const drawing=drawSymbol(s.lib,{unit:s.unit,style:s.style,rot:s.rot,mirror:s.mirror});
   for(const prop of s.props)if(unquote(prop[1])==='Value')drawField(drawing,prop,{origin:[s.x,s.y],rot:s.rot,mirror:s.mirror,key:'value',keep:true});
   drawing.pins=[[X(q.wx)-x,Y(q.wy)-y]];
   drawing.grow(...drawing.pins[0]);
   netPart(net,x,y,drawing.finish({tap:1}));
  }
  for(const l of page.labels){
   if(l.bus){drawLabel({...l,name:plainText(l.name),origin:P(l.x,l.y),fixed:true},art);continue;}
   netPart(netName(l.point),X(l.x),Y(l.y),drawLabel({...l,name:plainText(l.name)}).finish());
  }
  for(const t of page.texts)addNote(t.text,t.x,t.y,t.angle,t.effects);
  for(const t of page.textBoxes){art.graphic(['rectangle',['start',String(t.x),String(t.y)],['end',String(t.x+t.w),String(t.y+t.h)],...t.node.filter(n=>Array.isArray(n)&&(n[0]==='stroke'||n[0]==='fill'))],P);addNote(t.text,t.x+1,t.y+1,0,{...t.effects,h:'l',v:'t'});}
  // The drawing behind the circuit.
  for(const g of page.graphics)art.graphic(g,P);
  for(const s of page.flags){drawSymbol(s.lib,{unit:s.unit,style:s.style,rot:s.rot,mirror:s.mirror,origin:[s.x,s.y]},art);for(const q of s.props)drawField(art,q,{origin:[0,0],rot:s.rot,mirror:s.mirror});}
  for(const s of page.buses)art.path([P(s.ax,s.ay),P(s.bx,s.by)],{w:3.2});
  for(const e of page.entries)art.path([P(e.x,e.y),P(e.x+e.dx,e.y+e.dy)],{w:1.4});
  for(const [x,y]of page.noConnects){const [a,b]=P(x,y),k=px(.6);art.path([[a-k,b-k],[a+k,b+k]],{w:1.4});art.path([[a-k,b+k],[a+k,b-k]],{w:1.4});}
  const links=[];
  for(const box of page.boxes){
   const [x,y]=P(box.x,box.y),w=px(box.w),h=px(box.h),target=pages.findIndex(p=>p.prefix===box.child);
   art.path([[x,y],[x+w,y],[x+w,y+h],[x,y+h]],{w:2.2,closed:true});
   if(target>=0)links.push({x,y,w,h,page:target});
   for(const q of box.props){const field=unquote(q[1]);if(field==='Sheetname'||field==='Sheet name')drawField(art,q,{origin:[0,0]});else if(field==='Sheetfile'||field==='Sheet file')drawField(art,q,{origin:[0,0],prefix:'Archivo: '});}
   for(const pin of box.pins)netPart(netName(pin.point),X(pin.x),Y(pin.y),drawSheetPin({...pin,name:plainText(pin.name)}).finish());
  }
  // Wires, broken at every pin so that each one ends where a part does.
  const segments=[];
  for(const s of page.wires){
   const ax=X(s.ax),ay=Y(s.ay),bx=X(s.bx),by=Y(s.by);
   if(ax===bx&&ay===by)continue;
   // Wires here are orthogonal: a diagonal one stays as a line, and the check below
   // gives its two ends the same label.
   if(ax!==bx&&ay!==by)art.path([P(s.ax,s.ay),P(s.bx,s.by)],{w:1.6});else segments.push([ax,ay,bx,by]);
  }
  const here=new Set();
  for(const c of components.slice(first))for(const p of pins(c))here.add(`${p.x},${p.y}`);
  for(const points of polylines(segments,here))wires.push({id:uid(),points});
  const drawn=art.finish();
  page.record={name:page.name,file:page.file,path:page.path,paper:page.paper,x:page.x,y:page.y,w:Math.round(page.pw/SCALE),h:Math.round(page.ph/SCALE),title:page.title,date:page.date,rev:page.rev,company:page.company,comments:page.comments,parts:page.partCount,shapes:drawn.shapes,texts:drawn.texts,links};
 }
 const project={version:1,id:crypto.randomUUID(),name:String(name||'Proyecto KiCad').slice(0,100),description:'Importado de KiCad',components,wires,pages:pages.map(p=>p.record)};
 const {shorted}=reconcile(project,expected,(net,p)=>{
  const d=new Drawing();
  d.text(0,-2,net,{size:8,h:'l',v:'b',key:'value'});
  d.grow(0,-10);d.grow(net.length*7,0);d.pins.push([0,0]);
  netPart(net,p.x,p.y,d.finish());
 });
 if(shorted)project.warnings=[`${shorted} ${shorted===1?'conexión queda unida':'conexiones quedan unidas'} por la posición de sus cables: revisá el ERC.`];
 return project;
}
