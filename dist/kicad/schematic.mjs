// Reads a KiCad schematic, every sheet of it, as a circuit to simulate. The drawing is kept as
// it is; each symbol gets the model it stands for, or stays open when it has none.
import {parseSexpr,find,findAll,unquote,numberOf,textOf} from './sexpr.mjs';
import {SCALE,px,plainText,effectsOf,placement,Drawing,readLibrarySymbol,unitPins,drawSymbol,drawField,drawLabel,drawSheetPin} from './draw.mjs';
import {recognizeOwn} from './own-symbols.mjs';
import {statedRatings} from './stated-ratings.mjs';
import {knownPart,pinName,recognize} from './symbols.mjs';
import {Nets,SheetNames,key,onSegment,netText,busAliases,sheetFinder} from './nets.mjs';
import {pins,makeComponent} from '../catalog.mjs';
import {boardSpecs} from '../mcu-board.mjs';
import {topology,simulatedCount} from '../engine.mjs';
import {readDeck} from '../spice-deck.mjs';
import {timesOf} from '../spice-import.mjs';
const PAPER={A5:[210,148],A4:[297,210],A3:[420,297],A2:[594,420],A1:[841,594],A0:[1189,841],A:[279.4,215.9],B:[431.8,279.4],C:[558.8,431.8],D:[863.6,558.8],E:[1117.6,863.6],USLetter:[279.4,215.9],USLegal:[355.6,215.9],USLedger:[431.8,279.4]};
const SHEET_GRAPHICS=new Set(['polyline','rectangle','circle','arc','bezier']);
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
/** A value may be written as another field of the same symbol: "${SIM.PARAMS}". */
const filled=(text,fields)=>String(text??'').replace(/\$\{([^{}]+)\}/g,(said,name)=>{const key=Object.keys(fields).find(k=>k.toUpperCase()===name.toUpperCase()&&k!=='Value');return key?fields[key]:said;});
// Walks one instance of a sheet. The same file used twice gives two sets of parts.
function readInstance(files,fileName,path,prefix,nets,out,meta,within=[]){
 const root=parseSexpr(files.get(fileName));
 if(root[0]!=='kicad_sch')throw Error('El archivo no es un esquema de KiCad.');
 const libs=libraries(root),rootUuid=textOf(root,'uuid'),here=path||'/'+rootUuid,segments=[],points=[],names=new SheetNames(nets,prefix,out.aliases);
 // Up to KiCad 6 the main sheet has what each use of a symbol is called.
 if(!path){const table=find(root,'symbol_instances');if(table)for(const entry of findAll(table,'path'))out.instances.set(unquote(entry[1]),{reference:textOf(entry,'reference'),unit:numberOf(entry,'unit'),value:textOf(entry,'value')});}
 const page={...pageHeader(root),file:fileName.split('/').pop(),names,name:meta.name,path:meta.path,order:meta.order,prefix,wires:segments,buses:[],entries:[],noConnects:[],labels:[],texts:[],textBoxes:[],graphics:[],boxes:[],symbols:[],powers:[],flags:[]};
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
   names.label(head,netText(unquote(item[1])),x,y);
   page.labels.push({kind:head,name,x,y,angle:Number(p[3]||0),shape:textOf(item,'shape',1,'passive'),effects:effectsOf(item),point:at(x,y)});
  }else if(head==='text'){
   const p=find(item,'at');
   if(p)page.texts.push({text:plainText(unquote(item[1])),x:Number(p[1]),y:Number(p[2]),angle:Number(p[3]||0),effects:effectsOf(item)});
  }else if(head==='text_box'){
   const p=find(item,'at'),s=find(item,'size');
   if(p&&s)page.textBoxes.push({text:plainText(unquote(item[1])),x:Number(p[1]),y:Number(p[2]),w:Number(s[1]),h:Number(s[2]),effects:effectsOf(item),node:item});
  }else if(SHEET_GRAPHICS.has(head))page.graphics.push(item);
  else if(head==='symbol'){
   const libId=textOf(item,'lib_id'),lib=libs.get(textOf(item,'lib_name'))||libs.get(libId);
   const p=find(item,'at'),x=Number(p[1]),y=Number(p[2]),rot=Number(p[3]||0),mirror=find(item,'mirror')?.[1],style=numberOf(item,'body_style',1,numberOf(item,'convert',1,1));
   const props=findAll(item,'property'),fields=fieldsOf(props);
   let reference=fields.Reference,unit=numberOf(item,'unit',1,1);
   const instances=find(item,'instances');
   if(instances)for(const project of findAll(instances,'project'))for(const entry of findAll(project,'path'))if(unquote(entry[1])===here){reference=textOf(entry,'reference')||reference;unit=numberOf(entry,'unit')||unit;}
   const use=instances?null:out.instances.get(here.slice(rootOf(here).length)+'/'+textOf(item,'uuid'));if(use){reference=use.reference||reference;unit=use.unit||unit;if(use.value&&!lib?.power)fields.Value=use.value;}
   if(fields.Value?.includes('${'))fields.Value=filled(fields.Value,fields);
   // The file has what each symbol is. Without that it cannot be drawn nor known, and the circuit is not whole.
   if(!lib){out.undefined.push({name:reference?.startsWith('#')?fields.Value||reference:reference||fields.Value||'un símbolo',libId,supply:!!reference?.startsWith('#')});continue;}
   const T=placement(rot,mirror);
   const pinsHere=unitPins(lib,unit,style).map(q=>{const [rx,ry]=T.point(q.x,q.y);return {...q,wx:x+rx,wy:y+ry};});
   for(const q of pinsHere)points.push([q.wx,q.wy]);
   const entry={lib,libId,x,y,rot,mirror,unit,style,props,fields,reference,pins:pinsHere,uuid:textOf(item,'uuid'),prefix,excluded:textOf(item,'exclude_from_sim',1,'no')==='yes'||textOf(item,'dnp',1,'no')==='yes'||/^(0|no?|false)$/i.test(fields['Sim.Enable']??fields.Spice_Netlist_Enabled??'yes')};
   if(lib.power){
    const powered=pinsHere.filter(q=>q.type==='power_in');
    for(const q of powered){const name=netText(fields.Value||q.name);nets.join(at(q.wx,q.wy),lib.local?names.local(name):names.global(name));out.labels.push({name:plainText(name),point:at(q.wx,q.wy),weight:4,power:true,local:lib.local});}
    (powered.length?page.powers:page.flags).push(entry);
    continue;
   }
   for(const q of pinsHere)if(q.type==='power_in'&&q.hidden){nets.join(at(q.wx,q.wy),names.global(netText(q.name)));out.labels.push({name:plainText(q.name),point:at(q.wx,q.wy),weight:3,power:true});}
   page.symbols.push(entry);
  }else if(head==='sheet'){
   const uuid=textOf(item,'uuid'),props=findAll(item,'property'),fields=fieldsOf(props);
   const wanted=fields.Sheetfile||fields['Sheet file']||'',{name:file,path:said,alike}=files.sheet(fileName,wanted),child=prefix+uuid+'/',name=plainText(fields.Sheetname||fields['Sheet name']||said);
   const pinList=[];
   for(const pin of findAll(item,'pin')){
    const q=find(pin,'at'),x=Number(q[1]),y=Number(q[2]);
    points.push([x,y]);
    names.pin(netText(unquote(pin[1])),x,y,child);
    pinList.push({name:plainText(unquote(pin[1])),shape:pin[2],x,y,angle:Number(q[3]||0),effects:effectsOf(pin),point:at(x,y)});
   }
   const s=find(item,'at'),size=find(item,'size');
   let order=out.pages.length+1;
   const instances=find(item,'instances');
   if(instances)for(const project of findAll(instances,'project'))for(const entry of findAll(project,'path'))if(unquote(entry[1])===here){const n=Number(textOf(entry,'page'));if(Number.isFinite(n)&&n>0)order=n;}
   page.boxes.push({x:Number(s[1]),y:Number(s[2]),w:Number(size[1]),h:Number(size[2]),props,pins:pinList,child});
   const chain=[...within,fileName];
   if(file===undefined||chain.includes(file))out.missing.push({name,file:said,why:file!==undefined?'inside':alike>1?'alike':'absent'});
   else readInstance(files,file,here+'/'+uuid,child,nets,out,{name,path:`${meta.path}${name}/`,order},chain);
  }
 }
 names.finish(segments,page.buses);
 page.labels.forEach((l,i)=>{l.bus=!!names.labels[i].bus;if(l.bus)return;points.push([l.x,l.y]);out.labels.push({name:l.name,point:l.point,weight:l.kind==='global_label'?3:l.kind==='label'?2:1});});
 // Anything landing inside a wire joins it.
 for(const [x,y]of points)for(const s of segments)if(onSegment(x,y,s))nets.join(at(x,y),at(s.ax,s.ay));
}
const rootOf=path=>'/'+path.split('/')[1];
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
// A library rescued by KiCad keeps the original one after the name: "R-Device".
function libraryName(id){
 const at=id.indexOf(':'),lib=at<0?'':id.slice(0,at),name=id.slice(at+1),m=/^(.+?)-((?:Device|device|Simulation_SPICE|pspice|LED|Diode|Switch|Timer|Relay|Comparator|74xx|4xxx|Transistor|Amplifier|Regulator|Reference|Connector|Triac|Isolator|Driver|Sensor|MCU|Jumper|Motor)\w*)(?:-rescue)?$/.exec(name);
 return m?[m[2],m[1]]:[lib,name];
}
// The libraries that come with KiCad whose name says something of what is in them.
export const STOCK=new Set(('4xxx 4xxx_IEEE 74xGxx 74xx 74xx_IEEE Amplifier_Audio Amplifier_Buffer Amplifier_Current Amplifier_Difference Amplifier_Instrumentation Amplifier_Operational Amplifier_Video Analog Analog_ADC Analog_DAC Analog_Switch Audio Auxiliary_Items '
 +'Battery_Management Buffer Comparator Connector Connector_Audio Connector_Generic Connector_Generic_MountingPin Connector_Generic_Shielded Converter_ACDC Converter_DCDC Converter_DCDC_Isolated Device Diode Diode_Bridge Diode_Laser Display_Character Display_Graphic '
 +'Driver Driver_Display Driver_FET Driver_LED Driver_Motor Filter Graphic Interface Interface_CAN_LIN Interface_CurrentLoop Interface_Expansion Interface_LineDriver Interface_UART Interface_USB Isolator Isolator_Analog Jumper LED Logic_LevelTranslator Logic_Programmable '
 +'MCU_Espressif MCU_Microchip_ATmega MCU_Microchip_ATtiny MCU_Module MCU_RaspberryPi Mechanical Memory_EEPROM Memory_EPROM Memory_Flash Memory_NVRAM Memory_RAM Memory_ROM Motor Oscillator Potentiometer_Digital Power_Management Power_Protection Power_Supervisor '
 +'Reference_Current Reference_Voltage Regulator_Controller Regulator_Current Regulator_Linear Regulator_SwitchedCapacitor Regulator_Switching Relay Relay_SolidState Sensor Sensor_Audio Sensor_Current Sensor_Distance Sensor_Energy Sensor_Gas Sensor_Humidity Sensor_Magnetic Sensor_Motion Sensor_Optical Sensor_Pressure Sensor_Proximity Sensor_Temperature Sensor_Touch Sensor_Voltage '
 +'Simulation_SPICE Switch Timer Timer_PLL Timer_RTC Transformer Transistor_Array Transistor_BJT Transistor_FET Transistor_FET_Other Transistor_IGBT Transistor_Power_Module Triac_Thyristor Valve').split(' '));
/** Whoever gathers the symbols of a project in a library of its own keeps where each one came from in its name:
 * "Mine:Amplifier_Operational_OP07" is "Amplifier_Operational:OP07". Returns the library and the name, or null. */
function gatheredName(lib,name){
 if(STOCK.has(lib))return null;
 for(let at=name.length-1;at>0;at--)if(/[_\-.]/.test(name[at])&&at<name.length-1&&STOCK.has(name.slice(0,at)))return [name.slice(0,at),name.slice(at+1)];
 return null;
}
// KiCad itself has symbols called "Transformer_1P_1S", "Relay_SPDT" or "LED_RGB": there the first word is part of the name.
const OWN_WORD=new Set(['Connector','Jumper','LED','Motor','Relay','Transformer']);
// Families whose part number says the library by itself: a private one may keep KiCad's name and nothing else ("MyBoard:G2RL-2").
const FAMILIES=[['Relay',/^(G2RL?-\d|G5(LE|NB|Q|V|L)|G6[A-Z]|FINDER-\d|JQC-|HF(3-\d|115F)|E[CE]2-\d|FRT5)/i],['Isolator',/^(ADUM\d|ISOW?[67]\d{3}|CA-IS\d|6N13\d|HCPL-?\d|HCNW\d|H11[AL]|SI86\d\d)/i]];
const familyLibrary=(lib,name)=>STOCK.has(lib)?null:FAMILIES.find(([,pattern])=>pattern.test(name))?.[0];
/** What a symbol is, also when its library is a private one. */
export function recognizeNamed(d,unit,end){
 const own=recognizeOwn(d,STOCK.has(d.lib));if(own)return own;
 const origin=gatheredName(d.lib,d.name);
 if(!origin){const lib=familyLibrary(d.lib,d.name);return lib&&recognize({...d,lib},unit,end)||recognize(d,unit,end);}
 const [lib,name]=origin,moved=()=>recognize({...d,lib,name},unit,end);
 return OWN_WORD.has(lib)&&!name.startsWith(lib)?recognize(d,unit,end)||moved():moved();
}
const short=text=>String(text||'').replace(/[\u0000-\u001f]+/g,' ').slice(0,300);
const pointOf=q=>q.symbol.prefix+key(q.wx,q.wy);
/** Symbols and the parts they are of. The units of a part share its reference; a symbol with no number yet, or with one that
 * is taken, is a part of its own: two of them must never pass for one. */
function gather(pages,notes){
 const devices=[],byName=new Map(),all=pages.flatMap(p=>p.symbols).filter(s=>s.reference&&!s.reference.startsWith('#')),pending=s=>/\?$/.test(s.reference),taken=new Set(all.filter(s=>!pending(s)).map(s=>s.reference)),last=new Map();
 const numbered=said=>{const base=said.replace(/\?+$/,'')||'U';let n=last.get(base)||0;do n++;while(taken.has(base+n));last.set(base,n);taken.add(base+n);return base+n;};
 for(const s of pages.flatMap(p=>p.symbols))for(const q of s.pins)q.symbol=s;
 for(const s of all){
  let d=pending(s)?null:(byName.get(s.reference)||[]).find(d=>!d.placed.has(s.unit));
  if(!d){
   const f=s.fields,own=find(s.lib.node,'property')?fieldsOf(findAll(s.lib.node,'property')):{},before=byName.get(s.reference)?.length||0;
   let reference=s.reference;
   if(pending(s)){notes.unnumbered.push(s.reference);reference=numbered(s.reference);}
   else if(before){notes.repeated.push(s.reference);reference=`${s.reference}_${before+1}`;}
   const [lib,name]=libraryName(s.libId);
   d={lib,name,value:plainText(f.Value||''),description:f.Description||own.Description||own.ki_description||'',reference,units:Math.max(1,s.lib.units),excluded:s.excluded,pins:[],placed:new Set(),
    sim:{device:f['Sim.Device']||'',type:f['Sim.Type']||'',params:f['Sim.Params']||'',pins:f['Sim.Pins']||'',primitive:f.Spice_Primitive||'',model:f.Spice_Model||'',sequence:f.Spice_Node_Sequence||''}};
   devices.push(d);if(!pending(s))byName.set(s.reference,[...(byName.get(s.reference)||[]),d]);
  }
  d.placed.add(s.unit);d.pins.push(...s.pins);s.device=d;
 }
 return devices;
}
// Finds the model of every symbol before any net gets its name: a part may take its supply from
// another of its units, and pins with one function are a single terminal.
function recognizeParts(pages,nets,notes,end){
 const devices=gather(pages,notes),models=new Map();
 const visibleFirst=(a,b)=>!!a.hidden-!!b.hidden;
 for(const d of devices)d.pins=[...new Map(d.pins.sort(visibleFirst).reverse().map(q=>[q.number,q])).values()].reverse();
 for(const page of pages)for(const s of page.symbols){
  const d=s.device;
  if(!d)continue;
  const model=recognizeNamed(d,{unit:s.unit,pins:s.pins.slice().sort(visibleFirst)},end);
  if(!model)continue;
  models.set(s,model);
  if(!model.type)continue;
  // Some libraries label a pin stacked on another terminal with the wrong name: its place rules.
  const taken=new Set(model.pins.map(n=>n===null?null:pointOf(d.pins.find(p=>p.number===n))));
  for(const number of model.pins){
   const q=number===null?null:d.pins.find(p=>p.number===number),name=q&&pinName(q.name);
   if(!name)continue;
   for(const other of q.symbol.pins)if(other!==q&&other.type!=='no_connect'&&pinName(other.name)===name&&!model.pins.includes(other.number)&&!taken.has(pointOf(other)))nets.join(pointOf(other),pointOf(q));
  }
 }
 return models;
}
// SPICE calls the reference 0. A sheet with neither 0 nor GND uses its most common return. A supply that is local to its sheet is a net of
// its own there: another one with the same name is the return of something else, and only one of them is the reference.
function groundNet(labels,nets,notes){
 const power=labels.filter(l=>l.power),zero=l=>l.name==='0'||l.name==='GND',netOf=l=>l.local?nets.find(l.point):l.name;let chosen=power.filter(l=>zero(l)&&!l.local);
 if(!chosen.length){
  const zeros=power.filter(zero),returns=zeros.length?zeros:labels.some(l=>l.name==='GND')?[]:power.filter(l=>/^[A-Z]*GND[A-Z]*$|^(VSS|0V|EARTH)$/i.test(l.name)),count=new Map();
  for(const l of returns)count.set(netOf(l),(count.get(netOf(l))||0)+1);if(!count.size)return null;
  const [most]=[...count].sort((a,b)=>b[1]-a[1])[0];chosen=returns.filter(l=>netOf(l)===most);
 }
 // KiCad keeps them apart, and its own simulator does not: both are the reference in SPICE.
 if(new Set(chosen.map(l=>nets.find(l.point))).size>1&&new Set(chosen.map(l=>l.name)).size>1)notes.ground=true;
 for(const l of chosen){nets.join(l.point,chosen[0].point);l.name='GND';l.weight=5;}return chosen[0].point;
}
// What the person has to know before trusting the simulation, one line per subject.
function importWarnings(project,expected,notes,powerNets){
 const list=(items,limit=10)=>items.slice(0,limit).join(', ')+(items.length>limit?` y ${items.length-limit} más`:''),out=[];
 const fed=new Set(),needed=new Set(),gives={dc:[0,1],battery:[0,1],ac:[0,1],pulse:[0,1],pwl:[0,1],solarcell:[0,1],regulator:[1],lm317:[1],regulatorneg:[1],bridge:[1,3],arduino:[1],tl431:[0],mains:[0,1,2],acdc:[2,3],dcdc:[2,3],buckmodule:[2,3],chargepump:[4],threephase:[0,1,2,3],...Object.fromEntries(Object.entries(boardSpecs).filter(([,b])=>b.regulator?.input!==undefined).map(([type,b])=>[type,b.powerPins.filter(i=>i!==b.regulator.input)]))};
 for(const c of project.components){
  if(['kicadpart','netlabel','ground','note'].includes(c.type))continue;
  (expected.get(c.id)||[]).forEach((net,i)=>{if(net)(gives[c.type]?.includes(i)?fed:needed).add(net);});
 }
 const loose=[...powerNets].filter(n=>n!=='GND'&&needed.has(n)&&!fed.has(n)),isReturn=n=>/GND|^VSS|^0V|^EARTH/i.test(n),dry=loose.filter(n=>!isReturn(n)),returns=loose.filter(isReturn);
 if(notes.missing.length)out.push(`Faltan hojas del proyecto, y lo que hay en ellas no se importó: ${list(notes.missing.map(m=>`«${m.name}» (${m.file}${m.why==='inside'?', que se incluye a sí misma':m.why==='alike'?': hay varias con ese nombre, dale a cada una su carpeta':''})`))}.`);
 if(notes.undefined.length)out.push(`El archivo no trae la definición de ${list([...new Set(notes.undefined.map(s=>`${s.name} (${s.libId})`))])}, y no se ${notes.undefined.length===1?'importó':'importaron'}: al circuito le falta esa parte. Guardalo otra vez con KiCad, con sus bibliotecas a mano, y volvé a abrirlo.`);
 if(notes.unnumbered.length)out.push(`Símbolos sin anotar en KiCad: ${notes.unnumbered.length} (${list([...new Set(notes.unnumbered)])}). Cada uno se tomó como una pieza aparte y se le puso un número.`);
 if(notes.repeated.length)out.push(`Referencias repetidas en el esquema: ${list([...new Set(notes.repeated)])}. Cada símbolo se tomó como una pieza aparte.`);
 if(notes.ground)out.push('GND y 0 quedaron unidas: para SPICE las dos son la referencia, aunque en KiCad sean redes distintas.');
 if(notes.apart.length)out.push(`Etiquetas locales que KiCad no une a la red global del mismo nombre, porque está en otra hoja: ${list(notes.apart)}.`);
 if(dry.length)out.push(`Alimentaciones sin fuente: ${list(dry)}. Agregá una fuente entre cada una y GND para que el circuito funcione.`);
 if(returns.length)out.push(`Masas que no se unen a GND en el esquema: ${list(returns)}. Unilas si comparten referencia.`);
 if(notes.open.length)out.push(`Sin modelo de simulación, quedan abiertas: ${list(notes.open,16)}.`);
 if(notes.unread.length)out.push(`No se pudo leer el valor, se usa uno por defecto: ${list(notes.unread)}.`);
 if(notes.generic.length)out.push(`Con parámetros genéricos del tipo: ${list(notes.generic)}.`);
 if(notes.ideal.length)out.push(`Sin alimentación en el esquema, se simulan como ideales: ${list(notes.ideal)}.`);
 if(notes.program.length)out.push(`Cargá el programa de: ${list(notes.program)}.`);
 if(notes.stuck.length)out.push(`Reguladores que se simulan siempre habilitados: ${list(notes.stuck)}.`);
 if(notes.cut.length)out.push(`Señales escritas solo mientras dura la simulación: ${list(notes.cut)}. Después quedan en su último valor.`);
 if(notes.unused.length)out.push(`Terminales que el modelo no usa: ${list(notes.unused)}.`);
 const size=simulatedCount(project.components);
 if(size>400)out.push(`Son ${size} componentes y el motor admite hasta 400: para simular, quedate con una parte del circuito.`);
 return out;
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
   // A terminal that goes by name needs a label on its net, not one at its own place.
   if(!groups.get(net).has(node)||p.key===undefined)groups.get(net).set(node,p);
   if(seen.has(node)&&seen.get(node)!==net)shorted++;
   seen.set(node,net);
  });
 }
 let added=0;
 for(const [net,nodes]of groups)if(nodes.size>1)for(const p of nodes.values())if(p.key===undefined){addLabel(net,p);added++;}
 return {added,shorted};
}
/** What the notes of the drawing ask the simulator for: how long, and at which temperature. */
function directives(pages){
 const said=pages.flatMap(p=>[...p.texts,...p.textBoxes]).map(t=>t.text).filter(t=>/^\s*\.[a-z]/im.test(t)).map(t=>t.slice(t.search(/^\s*\.[a-z]/im)));if(!said.length)return {simulation:null,end:.02};
 const deck=readDeck('KiCad\n'+said.join('\n')),asked=deck.commands.some(c=>c.name==='tran'),{simulation,end}=timesOf(deck.commands,deck,()=>{});return {simulation:asked?simulation:Number.isFinite(simulation?.temperature)?{temperature:simulation.temperature}:null,end};
}
export function importSchematic(sheets,name='Proyecto KiCad'){
 const files=new Map(sheets.map(s=>[s.name,s.text])),nets=new Nets(),found={pages:[],labels:[],aliases:busAliases(sheets),instances:new Map(),missing:[],undefined:[]};
 if(files.size<sheets.length)throw Error('Hay dos hojas con el mismo nombre: dale a cada una su carpeta, como la escribe KiCad.');
 files.sheet=sheetFinder(sheets.map(s=>s.name));
 readInstance(files,sheets[0].name,'','',nets,found,{name:'',path:'/',order:1});
 if(!found.pages.some(p=>p.symbols.length))throw Error(found.undefined.length?`El archivo no trae la definición de sus símbolos (${found.undefined[0].libId}). Abrilo y guardalo con KiCad, y probá otra vez.`:'El esquema no tiene componentes.');
 const notes={open:[],unread:[],generic:[],ideal:[],program:[],unused:[],stuck:[],cut:[],unnumbered:[],repeated:[],apart:[],missing:found.missing,undefined:found.undefined,ground:false},globals=new Set(found.pages.flatMap(p=>[...p.names.globals])),{simulation,end}=directives(found.pages);
 for(const p of found.pages)for(const name of new Set(p.names.labels.filter(l=>l.kind==='label'&&!l.bus&&globals.has(l.name)&&!p.names.globals.has(l.name)).map(l=>l.name)))notes.apart.push(`${plainText(name)}${p.name?` en «${p.name}»`:' en la hoja principal'}`);
 const models=recognizeParts(found.pages,nets,notes,end);
 const reference=groundNet(found.labels,nets,notes);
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
  return name;
 };
 if(reference)netName(reference); // the first one with that name keeps it
 const pages=found.pages.slice().sort((a,b)=>a.order-b.order);
 layoutPages(pages);
 const counts={parts:0,modelled:0};
 const flagged=new Set(found.pages.flatMap(p=>p.noConnects.map(([x,y])=>p.prefix+key(x,y)))),used=new Map();
 for(const page of found.pages)for(const s of page.symbols)for(const q of s.pins){const r=nets.find(pointOf(q));used.set(r,(used.get(r)||0)+1);}
 const report=(s,c,model,terminals)=>{
  if(model?.inert)return;
  counts.parts++;
  if(!model){notes.open.push(c.ref);return;}
  counts.modelled++;
  const name=c.part?`${c.ref} (${c.part})`:c.ref;
  if(model.unread)notes.unread.push(name);else if(model.generic)notes.generic.push(name);
  if(model.ideal)notes.ideal.push(c.ref);
  if(model.program)notes.program.push(c.ref);
  if(model.note)notes.stuck.push(c.ref);
  if(model.cut)notes.cut.push(`${c.ref} hasta los ${Number(model.cut.toPrecision(6))} s`);
  const names=new Set(terminals.filter(Boolean).map(q=>pinName(q.name)).filter(Boolean)),left=s.pins.filter(q=>!q.hidden&&q.type!=='no_connect'&&!terminals.some(t=>t?.number===q.number)&&!names.has(pinName(q.name))&&!flagged.has(pointOf(q))&&used.get(nets.find(pointOf(q)))>1);
  if(left.length)notes.unused.push(`${c.ref} (${left.slice(0,6).map(q=>plainText(q.name&&q.name!=='~'?q.name:q.number)).join(', ')}${left.length>6?'…':''})`);
 };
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
   const unitted=s.lib.units>1&&s.unit>0,reference=cleanRef(s.device?.reference);
   // Symbols without a part, such as logos, only belong to the drawing.
   if(!s.reference||s.reference.startsWith('#')){drawSymbol(s.lib,{unit:s.unit,style:s.style,rot:s.rot,mirror:s.mirror,origin:[s.x,s.y]},art);for(const q of s.props)drawField(art,q,{origin:[0,0],rot:s.rot,mirror:s.mirror});continue;}
   const model=models.get(s),device=s.device,hiddenSupply=q=>q.hidden&&(q.type==='power_in'||q.type==='no_connect');
   const terminals=model?.type?model.pins.map(n=>n===null?null:device.pins.find(q=>q.number===n)):[...new Map(s.pins.filter(q=>!hiddenSupply(q)).map(p=>[p.number,p])).values()];
   // Pins drawn elsewhere, or not drawn, reach their net by name.
   const away=q=>!q||model?.type&&(q.hidden||q.symbol!==s);
   const c=makeComponent(model?.type||'kicadpart',X(s.x),Y(s.y));
   c.ref=uniqueRef(unitted?cleanRef(device.reference+String.fromCharCode(64+s.unit)):reference);
   if(unitted)c.partOf=reference;
   const value=plainText(s.fields.Value||'').slice(0,40);
   if(value)c.part=value;
   c.padList=terminals.map(q=>(q?.number||'').slice(0,40));
   if(model?.type){Object.assign(c,model.props);const stated=statedRatings(c.type,s.fields.Value,/^[np](pn|np|mos)$/.test(c.type)?knownPart(c.type,s.fields.Value||'')?.part:undefined);if(stated)c.ratings={...stated,...c.ratings};}
   else{
    c.pinList=terminals.map(p=>(p.name&&p.name!=='~'?plainText(p.name):p.number).slice(0,20));
    if(model?.inert)c.inert=true;else if(!unitted)c.origin={lib:short(device.lib),name:short(device.name),about:short(device.description),types:terminals.map(p=>/^[a-z_]{1,20}$/.test(p.type)?p.type:'')};
   }
   report(s,c,model,terminals);
   const drawing=drawSymbol(s.lib,{unit:s.unit,style:s.style,rot:s.rot,mirror:s.mirror});
   for(const q of s.props){
    const field=unquote(q[1]);
    drawField(drawing,q,{origin:[s.x,s.y],rot:s.rot,mirror:s.mirror,key:field==='Reference'?'ref':field==='Value'?'value':undefined});
   }
   drawing.pins=terminals.map(q=>away(q)?[0,0]:[X(q.wx)-c.x,Y(q.wy)-c.y]);
   for(const [x,y]of drawing.pins)drawing.grow(x,y);
   const byName=terminals.flatMap((q,i)=>away(q)?[[i,q?netName(pointOf(q)):'']]:[]);
   if(byName.length)c.netPins=Object.fromEntries(byName);
   c.art=drawing.finish({tap:1});
   const unused=terminals.flatMap((q,i)=>!q||q.type==='no_connect'||!away(q)&&flags.has(key(q.wx,q.wy))?[i]:[]);
   if(unused.length)c.ncPins=unused;
   place(c,s.uuid);
   expected.set(c.id,terminals.map(q=>q?netName(pointOf(q)):null));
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
  for(const points of polylines(segments,here))wires.push({id:crypto.randomUUID(),points});
  const drawn=art.finish();
  page.record={name:page.name,file:page.file,path:page.path,paper:page.paper,x:page.x,y:page.y,w:Math.round(page.pw/SCALE),h:Math.round(page.ph/SCALE),title:page.title,date:page.date,rev:page.rev,company:page.company,comments:page.comments,parts:page.partCount,shapes:drawn.shapes,texts:drawn.texts,links};
 }
 const project={version:1,id:crypto.randomUUID(),name:String(name||'Proyecto KiCad').slice(0,100),description:'Importado de KiCad',components,wires,...(simulation?{simulation}:{}),pages:pages.map(p=>p.record)};
 const {shorted}=reconcile(project,expected,(net,p)=>{
  const d=new Drawing();
  d.text(0,-2,net,{size:8,h:'l',v:'b',key:'value'});
  d.grow(0,-10);d.grow(net.length*7,0);d.pins.push([0,0]);
  netPart(net,p.x,p.y,d.finish());
 });
 const warnings=importWarnings(project,expected,notes,new Set(found.labels.filter(l=>l.power).map(l=>netName(l.point))));
 if(shorted)warnings.unshift(`${shorted} ${shorted===1?'conexión queda unida':'conexiones quedan unidas'} por la posición de sus cables: revisalas antes de simular.`);
 const lost=notes.undefined.filter(s=>!s.supply).length;return {...project,warnings,summary:{...counts,parts:counts.parts+lost,open:notes.open.length+lost}};
}
