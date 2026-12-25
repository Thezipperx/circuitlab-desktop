// Circuits made of words: the parts, their values and the net of each terminal, without a drawing. Whoever has no
// mouse, an assistant or a script, builds and changes circuits with this, and reads them back in the same form.
import {makeComponent,pins,parseValue,byType,catalog,format} from './catalog.mjs';
import {topology as solved,segmentIndex} from './engine.mjs';
import {idealWires} from './cables.mjs';
import {validateProject,validateProperty,validateRating} from './project.mjs';
import {ratingDefaults} from './ratings.mjs';
import {modelDefinitions} from './model-definitions.mjs';
import {partsFor,findPart,valueChanged,realInputs} from './parts.mjs';
import {realParts,realPart} from './part-data.mjs';
import {useAdvice} from './part-advice.mjs';
import {boardSpecs} from './mcu-board.mjs';
import {validateFirmwareData} from './firmware-data.mjs';
import {compileSketch} from './sketch-compiler.mjs';
import {libraryItems} from './library-ui.mjs';
import {relocateWires,GRID} from './geometry.mjs';
import {componentBounds} from './labels.mjs';
import {terminalNames,terminalTag,chooseTerminals,findTerminal,terminalList,sharedName} from './terminals.mjs';
import {drawParts,netKinds,placeParts,wireParts} from './autodraw.mjs';

const drawing=new Set(['note','netlabel','ground']);
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;

// What the drawing joins: a real cable, with its resistance, joins as any other wire does.
const topology=project=>solved(idealWires(project));

// ---- Names of nets ----------------------------------------------------------------------------------------
const NET=/^[\p{L}\p{N}_+\-.]{1,24}$/u;
/** The name of a net as the drawing takes it. */
export function netName(text){
 const name=String(text).trim();if(name==='0'||/^(?:gnd|tierra|masa)$/i.test(name))return 'GND';
 if(!NET.test(name))throw Error(`«${name}» no sirve como nombre de red: usá hasta 24 letras, números, _ + - o punto.`);return name;
}
// _1 and R1.2 only serve to tell a net from the others: on the drawing they would say nothing.
const silent=name=>name.startsWith('_')||/^[A-Za-z]\w*\.\S+$/.test(name);
/** How each net is called: by its label, or by the first terminal that it joins. */
export function netNames(project,top=topology(project)){
 const names=new Map([[-1,'GND']]);
 for(const c of project.components)if(c.type==='netlabel'){const n=top.cp[c.id][0];if(!names.has(n))names.set(n,c.net||c.ref);}
 for(const c of project.components)for(const [i,name]of Object.entries(c.netPins||{})){const n=top.cp[c.id][i];if(name&&!silent(name)&&!names.has(n))names.set(n,name);}
 for(const c of project.components)if(!drawing.has(c.type))top.cp[c.id].forEach((n,i)=>{if(!names.has(n))names.set(n,terminalTag(c,i));});
 return names;
}

// ---- Parts ------------------------------------------------------------------------------------------------
export const defaults=c=>makeComponent(c.type,0,0,[]);
const TEXTS=new Set(['expression','points','contents','text']),PLACE=new Set(['x','y','rotation']);
/** What can be set in a part, besides its place. */
export const editable=c=>c.type==='kicadpart'?[]:[...new Set([...Object.entries({...defaults(c),...c}).filter(([k,v])=>!PLACE.has(k)&&k!=='programRevision'&&(typeof v==='number'||TEXTS.has(k)&&typeof v==='string')).map(([k])=>k),...(realInputs[c.type]||[]).map(([k])=>k)])];
const kinds=text=>libraryItems(catalog,{search:text,availability:'all'}).filter(c=>!drawing.has(c.type));
/** The type that was asked for, or an error with the closest ones and their terminals. */
export function partType(text){
 if(text==='note')return text;
 if(typeof text==='string'&&Object.hasOwn(byType,text)&&text!=='kicadpart'){if(drawing.has(text))throw Error(text==='ground'?'la tierra no es una parte: conectá los terminales a la red GND y se dibuja sola.':'los nombres de red no son partes: se dibujan solos con el nombre que llevan los terminales.');return text;}
 const words=String(text??'').split(/[\s_-]+/).filter(Boolean),found=[...new Set([String(text??''),...words].flatMap(w=>w?kinds(w):[]))].slice(0,6);
 // A part number is not a type, but it says which one it is.
 const numbers=[...byNumber(text)].filter(([,parts])=>parts.length).slice(0,3);if(numbers.length)throw Error(`«${text}» es una pieza: poné ${numbers.map(([c,parts])=>`type "${c.type}" con part "${parts[0]}" (terminales ${terminalNames(makeComponent(c.type,0,0,[])).join(' ')})`).join(', o ')}.`);
 throw Error(`no existe el tipo «${text}».${found.length?' Parecidos: '+found.map(c=>`${c.type} (${c.name}; ${terminalNames(makeComponent(c.type,0,0,[])).join(' ')})`).join(', ')+'.':' Buscalo con library.search.'}`);
}
/** The commercial parts that can take the place of a component, by name. */
export const commercial=type=>[...new Set([...partsFor(type).map(p=>p.part),...(realParts[type]||[]).map(p=>p.part)])];
const fits=(type,part)=>!!findPart(type,part)||(realParts[type]||[]).some(p=>p.part===realPart(part)?.part);
const number=(key,value,sample)=>typeof value==='string'&&typeof sample==='number'?Number(parseValue(value).toPrecision(15)):typeof value==='boolean'?Number(value):value;
/** Sets values of a component, its commercial model, its limits or its program; it is checked before it changes. */
export function setFields(c,fields){
 const next={...c},{part,ratings,firmware,serialInput,libraries,...values}=fields;
 if(part!==undefined){
  if(part===null||part===''){delete next.part;}
  else{if(!fits(c.type,part))throw Error(`no hay un ${part} de tipo ${c.type}.${commercial(c.type).length?' Hay: '+commercial(c.type).join(', ')+'.':' Ese tipo no tiene modelos comerciales.'}`);Object.assign(next,useAdvice(next,{part}));}
 }
 if(!byType[c.type])throw Error('no se puede cambiar.');
 const allowed=editable(next),sample=defaults(c);
 for(const [key,raw]of Object.entries(values)){
  if(!allowed.includes(key))throw Error(`no tiene la propiedad ${key}. Tiene: ${[...allowed,...(commercial(c.type).length?['part']:[]),...(boardSpecs[c.type]?['firmware']:[]),'ratings'].join(', ')}.`);
  let value;try{value=number(key,raw,sample[key]??next[key]??(TEXTS.has(key)?undefined:0));validateProperty(next,key,value);}catch(error){throw Error(`${key}: ${error.message}`);}
  const changed=key==='value'&&value!==next.value;next[key]=value;if(changed)valueChanged(next);
 }
 if(ratings!==undefined){
  const limits=Object.keys(ratingDefaults(c.type));if(!ratings||typeof ratings!=='object')throw Error('ratings debe ser un objeto, como {"maxPower":2}.');next.ratings={...next.ratings};
  for(const [key,raw]of Object.entries(ratings)){if(!limits.includes(key))throw Error(limits.length?`no tiene el límite ${key}. Tiene: ${limits.join(', ')}.`:'no tiene límites que ajustar.');const value=key==='color'?raw:number(key,raw,0);validateRating(key,value);next.ratings[key]=value;}
 }
 if(firmware!==undefined||libraries!==undefined||serialInput!==undefined){
  if(!boardSpecs[c.type])throw Error('no lleva programa: solo las placas y los microcontroladores.');
  if(libraries!==undefined)next.libraries=libraries;if(firmware!==undefined){compileSketch(String(firmware),c.type,{libraries:next.libraries||[]});next.firmware=String(firmware);next.serialInput='';next.programRevision=((c.programRevision||0)+1)%1e9;}
  if(serialInput!==undefined)next.serialInput=String(serialInput);
  // A project with more than a board admits could not be saved nor opened again.
  validateFirmwareData(next);
 }
 return next;
}
/** A part as it is asked for, {ref, type, value, pins, …}, with the net of each terminal. */
export function makePart(spec,existing=[]){
 if(!spec||typeof spec!=='object')throw Error('cada parte es un objeto {ref, type, value, pins}.');
 const {ref,type,pins:asked=spec.nets,nets:_nets,at,x=at?.[0],y=at?.[1],rotation,mirror,sheet,...fields}=spec,c=makeComponent(partType(type),0,0,existing);
 if(ref!==undefined){validateProperty(c,'ref',ref);if(existing.some(o=>o.ref===ref))throw Error('esa referencia ya está en uso.');c.ref=ref;}
 const made=setFields(c,fields),names=terminalNames(made),nets=names.map(()=>'');
 if(rotation!==undefined)validateProperty(made,'rotation',rotation),made.rotation=rotation;if(mirror)made.mirror=true;
 const place=x!==undefined||y!==undefined;if(place){if(![x,y].every(Number.isFinite))throw Error('su lugar son dos números, x e y.');made.x=Math.round(x/GRID)*GRID;made.y=Math.round(y/GRID)*GRID;}
 if(asked===undefined&&names.length&&type!=='note')throw Error(`falta pins: la red de cada terminal (${terminalList(made)}).`);
 if(Array.isArray(asked)){if(asked.length!==names.length)throw Error(`pins trae ${plural(asked.length,'red','redes')} y tiene ${plural(names.length,'terminal','terminales')}: ${terminalList(made)}.`);asked.forEach((net,i)=>{if(net!==null&&net!=='')nets[i]=netName(net);});}
 else if(asked)for(const [key,net]of Object.entries(asked))if(net!==null&&net!=='')for(const i of chooseTerminals(made,key))nets[i]=netName(net);
 return {c:made,nets,fixed:place,turned:rotation!==undefined,sheet:sheet===undefined?'':String(sheet)};
}
/** Several parts at once: every mistake is told together, so that they are mended in one go. */
function makeParts(list,existing){
 if(!Array.isArray(list)||!list.length)throw Error('parts debe ser una lista de partes {ref, type, value, pins}.');if(list.length>600)throw Error('Se pueden pedir hasta 600 partes por vez.');
 const items=[],taken=[...existing],wrong=[];list.forEach((spec,i)=>{try{const item=makePart(spec,taken);taken.push(item.c);items.push(item);}catch(error){const own=spec?.ref&&error.message.startsWith(spec.ref+' (')?spec.ref.length+1:0;wrong.push(`${spec?.ref||'parte '+(i+1)}: ${error.message.slice(own)}`);}});
 if(wrong.length)throw Error((wrong.length>1?wrong.length+' partes con problemas. ':'')+wrong.slice(0,12).join(' | ')+(wrong.length>12?` | y ${wrong.length-12} más.`:''));return items;
}

// ---- A whole circuit --------------------------------------------------------------------------------------
const title='Circuito sin título',newId=()=>crypto.randomUUID();
const wired=wires=>wires.map(({points})=>({id:newId(),points}));
const box=(components,wires)=>{const b=[Infinity,Infinity,-Infinity,-Infinity],add=(x,y)=>{b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);b[2]=Math.max(b[2],x);b[3]=Math.max(b[3],y);};for(const c of components){const a=componentBounds(c);add(a.x,a.y);add(a.x+a.w,a.y+a.h);}for(const w of wires)for(const p of w.points)add(p.x,p.y);return b;};
const shift=(components,wires,dx,dy)=>{for(const c of components){c.x+=dx;c.y+=dy;}for(const w of wires)w.points=w.points.map(p=>({x:p.x+dx,y:p.y+dy}));};
/** Whether the drawing joins what was asked for, and nothing else. */
function sameNets(items,project){
 const top=topology(project),node=new Map(),name=new Map();
 for(const {c,nets}of items)for(let i=0;i<nets.length;i++){const net=nets[i];if(!net)continue;const n=top.cp[c.id][i];if(node.has(net)&&node.get(net)!==n||name.has(n)&&name.get(n)!==net)return false;node.set(net,n);name.set(n,net);}
 return !node.has('GND')||node.get('GND')===-1;
}
/** Draws a circuit from its parts. The parts may be shared out among several sheets. */
export function buildProject({name=title,description='',parts,simulation}={}){
 const items=makeParts(parts,[]),sheets=[...new Set(items.map(i=>i.sheet))],components=[],wires=[],pages=[],byName=[];
 const places=new Map();for(const item of items)for(const net of item.nets)if(net){if(!places.has(net))places.set(net,new Set());places.get(net).add(item.sheet);}
 let x=0,y=0,tall=0;
 sheets.forEach((sheet,index)=>{
  const mine=items.filter(i=>i.sheet===sheet),drawn=drawParts(mine,{label:n=>places.get(n.name).size>1||!silent(n.name),terminalName:(c,i)=>terminalNames(c)[i]}),own=[...mine.map(i=>i.c),...drawn.components],lines=drawn.wires;byName.push(...drawn.byName);
  if(sheets.length>1){
   const b=box(own,lines),w=Math.max(1700,Math.ceil((b[2]-b[0]+360)/10)*10),h=Math.max(1100,Math.ceil((b[3]-b[1]+480)/10)*10);if(index&&index%3===0){x=0;y+=tall+120;tall=0;}
   shift(own,lines,Math.round((x+(w-b[2]+b[0])/2-b[0])/10)*10,Math.round((y+130-b[1])/10)*10);const label=sheet||'Hoja '+(index+1);
   pages.push({name:label,file:'',path:'/'+label,paper:'A3',x,y,w,h,title:label,date:new Date().toISOString().slice(0,10),rev:'1',company:'',comments:[],shapes:[],texts:[],links:[],parts:mine.length});x+=w+120;tall=Math.max(tall,h);
  }else if(!mine.some(i=>i.fixed)){const b=box(own,lines);shift(own,lines,Math.round((100-b[0])/10)*10,Math.round((100-b[1])/10)*10);}
  // Each sheet numbers its own names and grounds: together they need another number.
  for(const c of own)if(drawing.has(c.type)&&c.type!=='note'){let n=1;while(components.some(o=>o.ref===byType[c.type].prefix+n))n++;c.ref=byType[c.type].prefix+n;components.push(c);}else components.push(c);
  wires.push(...lines);
 });
 const project=validateProject({version:1,id:newId(),name:String(name).slice(0,100),description:String(description),components:tidyOrder(components),wires:wired(wires),...(simulation?{simulation}:{}),...(pages.length?{pages}:{})});
 if(!sameNets(items,project))throw Error('No se pudo dibujar el circuito sin mezclar redes. Probá sin fijar el lugar de las partes.');
 return {project,byName:[...new Set(byName)]};
}
const tidyOrder=list=>[...list.filter(c=>!drawing.has(c.type)),...list.filter(c=>drawing.has(c.type))];

/** The circuit in the form in which it can be asked for: each part with the net of its terminals. */
export function describeParts(project,refs){
 const top=topology(project),names=netNames(project,top),alone=new Map();for(const c of project.components)if(!drawing.has(c.type))for(const n of top.cp[c.id])alone.set(n,(alone.get(n)||0)+1);
 const named=new Set(project.components.filter(c=>c.type==='netlabel').map(c=>top.cp[c.id][0]));
 return project.components.filter(c=>!drawing.has(c.type)&&(!refs||refs.includes(c.ref))).map(c=>{
  const own=terminalNames(c),nets=top.cp[c.id].map(n=>n>=0&&alone.get(n)<2&&!named.has(n)?'':names.get(n)),sample=c.type==='kicadpart'?c:defaults(c),out={ref:c.ref,type:c.type};
  if(byType[c.type]?.model!=='symbol'&&(sample.value||c.value))out.value=Number(c.value.toPrecision(12));if(c.part)out.part=c.part;
  if(!c.part)for(const key of editable(sample))if(key!=='value'&&c[key]!==undefined&&c[key]!==sample[key])out[key]=c[key];
  if(!c.part&&c.ratings){const usual=ratingDefaults(c.type),own=Object.entries(c.ratings).filter(([k,v])=>k in usual&&v!==usual[k]);if(own.length)out.ratings=Object.fromEntries(own);}
  if(boardSpecs[c.type]&&c.firmware)out.program=plural(c.firmware.split('\n').length,'línea','líneas')+' · firmware.get';
  // Two terminals with one name go by their number, unless the name is that of a supply.
  const keyOf=(n,i)=>c.type==='kicadpart'?c.pinList?.[i]||String(i+1):own.indexOf(n)===own.lastIndexOf(n)||sharedName(n)?n:String(i+1);
  if(own.length<=3&&new Set(own).size===own.length&&nets.every(Boolean))out.pins=nets;else{out.pins={};own.forEach((n,i)=>{if(nets[i])out.pins[keyOf(n,i)]??=nets[i];});}
  return out;
 });
}

// ---- Changes to a circuit that has a drawing --------------------------------------------------------------
// Here each end of a real cable is a place of its own: what is joined to one is not joined to the other.
const symbolsOf=project=>project.components.filter(c=>c.type==='netlabel'||c.type==='ground');
/** The terminals grouped as they are joined, by the name of each one: what a change has to respect. */
function joints(project){const top=solved(project),out=new Map();for(const c of project.components)if(!drawing.has(c.type))top.cp[c.id].forEach((n,i)=>{out.set(c.id+':'+i,n);});return out;}
function sameJoints(before,after,joined=[],apart=[]){
 const parent=new Map(),find=k=>{while(parent.get(k)!==k)k=parent.get(k);return k;},left=new Set(apart),first=new Map();
 for(const k of after.keys())parent.set(k,k);for(const [k,n]of before)if(after.has(k)&&!left.has(k)){if(first.has(n))parent.set(find(k),find(first.get(n)));else first.set(n,k);}
 for(const [a,b]of joined)parent.set(find(a),find(b));const group=new Map(),node=new Map();
 for(const [k,n]of after){const g=find(k);if(group.has(g)&&group.get(g)!==n||node.has(n)&&node.get(n)!==g)return false;group.set(g,n);node.set(n,g);}return true;
}
/** Draws connections over a circuit that has a drawing. `links` says which terminals, {c, index}, come to each net;
 * `news` are parts to be added, {c, nets}. What each net already has stays as it is. */
function join(project,{news=[],links}){
 const top=solved(project),names=netNames(project,top),nodeOf=w=>top.index(w.points[0]),fresh=new Set(news.map(n=>n.c.id)),home=new Map([...names].map(([n,name])=>[name,n]));
 // The nets that come together, each one with what it is made of: wires, terminals and maybe already its name.
 const target=new Map(),pieces=new Map();
 for(const [net,ends]of links){
  const nodes=new Set(home.has(net)?[home.get(net)]:[]),list=[];for(const {c,index}of ends)if(fresh.has(c.id))list.push({wires:[],ends:[c.id+':'+index],named:false});else nodes.add(top.cp[c.id][index]);
  for(const n of nodes){target.set(n,net);list.unshift({node:n,wires:[],ends:[],named:n===home.get(net)&&(net==='GND'||project.components.some(c=>c.type==='netlabel'&&top.cp[c.id][0]===n))});}
  pieces.set(net,list);
 }
 const called=n=>target.get(n)??'='+names.get(n),wires=project.wires.map((w,i)=>{if(w.cable)return {net:'=cable'+i,points:w.points,inside:true};const n=nodeOf(w),line={net:called(n),points:w.points};pieces.get(target.get(n))?.find(p=>p.node===n)?.wires.push(line);return line;});
 const items=project.components.filter(c=>!drawing.has(c.type)).map(c=>({c,fixed:true,nets:top.cp[c.id].map((n,i)=>{pieces.get(target.get(n))?.find(p=>p.node===n)?.ends.push(c.id+':'+i);return called(n);})}));
 const all=[...items,...news,...symbolsOf(project).map(c=>({c,nets:[''],fixed:true}))],nets=netKinds(all);for(const net of nets.values())if(net.kind!=='ground')net.kind='wire';
 if(news.length)placeParts(all,nets,(c,i)=>terminalNames(c)[i],project.wires.flatMap(w=>w.points.slice(1).map((p,i)=>[w.points[i],p])));
 const drawn=wireParts(all,nets,{wires,pieces,skip:n=>n.name.startsWith('='),label:n=>!silent(n.name),components:[...project.components,...news.map(n=>n.c)]});if(drawn.failed.length)return null;
 return {...project,components:tidyOrder([...project.components,...news.map(n=>n.c),...drawn.components]),wires:[...project.wires,...wired(drawn.wires)]};
}
const copy=project=>({...project,components:project.components.map(c=>({...c})),wires:project.wires.map(w=>({...w,points:w.points.map(p=>({...p}))}))});
/** The net that a name stands for: one of the circuit, a new one, or that of a terminal, as in R1.2. */
function resolveNet(project,names,text){
 const at=String(text).indexOf('.');if(silent(String(text))&&at>0&&![...names.values()].includes(text)&&!project.components.some(c=>c.ref===String(text).slice(0,at)))throw Error(`No hay ninguna parte ${String(text).slice(0,at)} en el esquema.`);if(at>0&&project.components.some(c=>c.ref===String(text).slice(0,at)&&!drawing.has(c.type))){const {component,terminals}=findTerminal(project.components,text);return names.get(solved(project).cp[component.id][terminals[0]]);}
 return netName(text);
}
/** Adds parts to the circuit, next to what they connect to. A net may be new, one of the circuit, or a terminal. */
export function addParts(before,specs){
 const project=copy(before),names=netNames(project,solved(project)),news=makeParts(specs,project.components),top=solved(project),known=new Set(names.values());
 for(const item of news)item.nets=item.nets.map(net=>net?resolveNet(project,names,net):'');
 const ends=news.flatMap(item=>item.nets.flatMap((net,index)=>net?[{c:item.c,index,net}]:[])),links=new Map();for(const e of ends){if(!links.has(e.net))links.set(e.net,[]);links.get(e.net).push(e);}
 const next=join(project,{news,links}),checked=next&&validateProject(next);
 const first=new Map();for(const c of project.components)if(!drawing.has(c.type))top.cp[c.id].forEach((n,i)=>{if(!first.has(names.get(n)))first.set(names.get(n),c.id+':'+i);});
 const joined=[];for(const e of ends){const k=e.c.id+':'+e.index;if(known.has(e.net)&&first.has(e.net))joined.push([k,first.get(e.net)]);else if(first.has('new:'+e.net))joined.push([k,first.get('new:'+e.net)]);else first.set('new:'+e.net,k);}
 if(!checked||!sameJoints(joints(before),joints(checked),joined))throw Error('No se pudieron dibujar esas conexiones sin tocar otras. Fijá el lugar de las partes nuevas con at:[x,y], lejos de los cables.');
 return {project:checked,refs:news.map(n=>n.c.ref)};
}
/** Joins terminals, given as R1.2 or U1.OUT, with each other and with a net if one is given. */
export function connectPins(before,list,net){
 const project=copy(before),names=netNames(project,solved(project)),top=solved(project),found=list.flatMap(text=>{const {component,terminals}=findTerminal(project.components,text);return terminals.map(index=>({c:component,index,now:top.cp[component.id][index]}));});
 if(!found.length||found.length<2&&net===undefined)throw Error('Hacen falta dos terminales, o un terminal y una red.');
 const uses=new Map();for(const c of project.components)for(const n of top.cp[c.id])uses.set(n,(uses.get(n)||0)+1);
 // The net that already has the most stays; the rest come to it.
 const target=net!==undefined?resolveNet(project,names,net):names.get(found.reduce((a,b)=>(a.now===-1?Infinity:uses.get(a.now))>=(b.now===-1?Infinity:uses.get(b.now))?a:b).now),home=[...names].find(([,name])=>name===target)?.[0];
 const ends=[],seen=new Set();for(const e of found)if(e.now!==home&&!seen.has(e.now)){seen.add(e.now);ends.push({c:e.c,index:e.index,net:target});}
 if(!ends.length)return {project:before,net:target,already:true};
 const drawn=join(project,{links:new Map([[target,ends]])}),next=drawn&&validateProject(drawn),key=e=>e.c.id+':'+e.index,hold=found.find(e=>e.now===home),joined=ends.slice(1).map(e=>[key(e),key(ends[0])]);
 let anchor=hold?key(hold):null;if(!anchor&&home!==undefined)for(const c of project.components)if(!drawing.has(c.type))top.cp[c.id].forEach((n,i)=>{if(n===home)anchor??=c.id+':'+i;});if(anchor)joined.push([key(ends[0]),anchor]);
 if(!next||!sameJoints(joints(before),joints(next),joined))throw Error('No hay lugar para ese cable sin tocar otros. Mové una de las partes con schematic.move y probá de nuevo.');
 return {project:next,net:netNames(next,solved(next)).get(solved(next).cp[found[0].c.id][found[0].index])};
}

// ---- Taking away ------------------------------------------------------------------------------------------
const same=(a,b)=>a.x===b.x&&a.y===b.y;
/** Pulls out the wires that ended at some points and now end nowhere, as far as the next branch. */
function prune(project,points){
 let wires=project.wires.map(w=>({...w,points:[...w.points]})),components=project.components;const open=[...points];
 while(open.length){
  const p=open.pop(),holds=components.some(c=>pins(c).some(q=>q.key===undefined&&same(q,p))),through=[];segmentIndex(wires).touching(p,s=>{if(!through.includes(s.wire))through.push(s.wire);});
  // A label or a ground that was only there for this terminal goes with it.
  const orphans=components.filter(c=>['netlabel','ground'].includes(c.type)&&same(pins(c)[0],p));if(orphans.length&&!through.length&&components.filter(c=>pins(c).some(q=>q.key===undefined&&same(q,p))).length===orphans.length){components=components.filter(c=>!orphans.includes(c));continue;}
  if(holds||through.length!==1)continue;const wire=through[0],atStart=same(wire.points[0],p),atEnd=same(wire.points.at(-1),p);if(!atStart&&!atEnd)continue;
  const path=atStart?wire.points:[...wire.points].reverse(),others=wires.filter(w=>w!==wire),index=segmentIndex(others);
  // Along the wire, the first place where something else joins it is where the cut goes.
  const spots=[...others.flatMap(w=>w.points),...components.flatMap(c=>pins(c).filter(q=>q.key===undefined))];let cut=null;
  for(let i=1;i<path.length&&!cut;i++){const a=path[i-1],b=path[i],on=q=>a.x===b.x?q.x===a.x&&q.y>=Math.min(a.y,b.y)&&q.y<=Math.max(a.y,b.y):q.y===a.y&&q.x>=Math.min(a.x,b.x)&&q.x<=Math.max(a.x,b.x);
   const hits=spots.filter(q=>on(q)&&!same(q,p));if(i<path.length){let joins=false;index.touching(b,()=>{joins=true;});if(joins)hits.push(b);}if(hits.length){hits.sort((q,r)=>Math.abs(q.x-a.x)+Math.abs(q.y-a.y)-Math.abs(r.x-a.x)-Math.abs(r.y-a.y));cut={point:{x:hits[0].x,y:hits[0].y},rest:[{x:hits[0].x,y:hits[0].y},...path.slice(i)]};}}
  wires=wires.filter(w=>w!==wire);if(cut){const rest=cut.rest.filter((q,i,l)=>!i||!same(q,l[i-1]));if(rest.length>1){wires.push({...wire,points:rest});}open.push(cut.point);}else open.push(path.at(-1));
 }
 return {...project,components,wires};
}
const loose=project=>{const held=project.components.flatMap(c=>['netlabel','ground'].includes(c.type)?[]:pins(c).filter(p=>p.key===undefined)),index=segmentIndex(project.wires);return project.components.filter(c=>['netlabel','ground'].includes(c.type)).filter(c=>{const p=pins(c)[0];if(held.some(q=>same(q,p))||project.components.some(o=>o!==c&&pins(o).some(q=>q.key===undefined&&same(q,p))))return false;let on=false;index.touching(p,()=>{on=true;});return !on;});};
/** Takes parts out of the circuit with the wires that only went to them. */
export function removeParts(before,refs){
 const gone=refs.map(ref=>before.components.find(c=>c.ref===ref&&(!drawing.has(c.type)||c.type==='note'))||(()=>{throw Error(`No hay ninguna parte ${ref} en el esquema.`);})()),points=gone.flatMap(c=>pins(c).filter(p=>p.key===undefined).map(p=>({x:p.x,y:p.y}))),project=copy(before);
 const alone=new Set(loose(project).map(c=>c.id)),rest={...project,components:project.components.filter(c=>!gone.some(g=>g.id===c.id))};let next=prune(rest,points);const spare=new Set(loose(next).filter(c=>!alone.has(c.id)).map(c=>c.id));next={...next,components:next.components.filter(c=>!spare.has(c.id))};
 return {project:validateProject(next)};
}
/** Leaves terminals without a connection; what else their nets join stays joined. */
export function disconnectPins(before,list){
 let project=copy(before);const freed=[];
 for(const text of list){
  const {component,terminals}=findTerminal(project.components,text);
  for(const index of terminals){
   const c=project.components.find(o=>o.id===component.id),p=pins(c)[index],key=c.id+':'+index,was=joints(project);freed.push(key);
   if(p.key!==undefined){c.netPins={...c.netPins};delete c.netPins[index];if(!Object.keys(c.netPins).length)delete c.netPins;continue;}
   const beside=project.components.filter(o=>o!==c&&!['netlabel','ground'].includes(o.type)&&pins(o).some(q=>q.key===undefined&&same(q,p)));if(beside.length)throw Error(`${text} está apoyado en un terminal de ${beside[0].ref}: mové una de las dos partes.`);
   // The wires are cut as if the terminal were not there. If that parted the others, they are drawn again.
   const ghost={...project,components:project.components.filter(o=>o!==c)},cut=prune(ghost,[{x:p.x,y:p.y}]);let next={...cut,components:project.components.filter(o=>o===c||cut.components.includes(o))};
   let left=joints(next);const node=left.get(key);if([...left].some(([k,n])=>n===node&&k!==key)||!sameJoints(was,left,[],[key]))next=redraw(project,c,index);
   left=joints(next);if(!sameJoints(was,left,[],[key]))throw Error(`No se pudo soltar ${text} sin tocar el resto de su red.`);project=next;
  }
 }
 return {project:validateProject(project)};
}
/** Draws the net of a terminal again without it. */
function redraw(project,c,index){
 const top=solved(project),node=top.cp[c.id][index],name=netNames(project,top).get(node),wires=project.wires.filter(w=>w.cable||top.index(w.points[0])!==node),components=project.components.filter(o=>!(['netlabel','ground'].includes(o.type)&&top.cp[o.id][0]===node)),bare={...project,components,wires};
 const ends=components.flatMap(o=>drawing.has(o.type)?[]:top.cp[o.id].flatMap((n,i)=>n===node&&!(o===c&&i===index)&&pins(o)[i].key===undefined?[{c:o,index:i}]:[]));if(!ends.length)return bare;
 return join(bare,{links:new Map([[name,ends]])})||(()=>{throw Error('No hay lugar para volver a dibujar esa red.');})();
}

// ---- Moving and naming ------------------------------------------------------------------------------------
/** Moves or turns a part; its wires follow it. */
export function movePart(before,ref,{x,y,rotation,mirror}={}){
 const project=copy(before),c=project.components.find(o=>o.ref===ref&&(!drawing.has(o.type)||o.type==='note'));if(!c)throw Error(`No hay ninguna parte ${ref} en el esquema.`);
 const next={...c};for(const [key,value]of [['x',x],['y',y]])if(value!==undefined){if(!Number.isFinite(value))throw Error(`${key} debe ser un número.`);next[key]=Math.round(value/GRID)*GRID;}
 if(rotation!==undefined){validateProperty(next,'rotation',rotation);next.rotation=rotation;}if(mirror!==undefined){if(mirror)next.mirror=true;else delete next.mirror;}
 const wires=relocateWires(project.wires,pins(c),pins(next),{stationaryPins:project.components.filter(o=>o!==c).flatMap(pins)}),moved=validateProject({...project,components:project.components.map(o=>o===c?next:o),wires});
 if(!sameJoints(joints(before),joints(moved)))throw Error(`En ese lugar, ${ref} tocaría otros cables. Elegí uno más despejado.`);return {project:moved};
}
export function renamePart(before,ref,to){
 const c=before.components.find(o=>o.ref===ref&&!drawing.has(o.type));if(!c)throw Error(`No hay ninguna parte ${ref} en el esquema.`);validateProperty(c,'ref',to);if(before.components.some(o=>o.ref===to))throw Error(`La referencia ${to} ya está en uso.`);
 const simulation=before.simulation&&Object.fromEntries(Object.entries(before.simulation).map(([k,v])=>[k,/^channel[A-D]$/.test(k)&&v===ref?to:v]));
 return {project:validateProject({...before,components:before.components.map(o=>o===c?{...o,ref:to}:o),...(simulation?{simulation}:{})})};
}

// ---- The library ------------------------------------------------------------------------------------------
/** What there is to know of a type to use it: its terminals, what can be set and the commercial parts. */
export function describeType(type){
 const c=makeComponent(partType(type),0,0,[]),d=byType[type],definition=modelDefinitions[type],fields={};
 for(const key of editable(c)){if(key==='value')continue;const f=definition?.fields?.[key];const real=(realInputs[type]||[]).find(([k])=>k===key);fields[key]=real&&!f?{means:real[1],default:c[key]??0}:f?{means:f.label,default:c[key]??f.value,...(f.unit?{unit:f.unit}:{}),...(f.min>1e-300?{min:f.min}:{}),...(f.max<1e12?{max:f.max}:{})}:{default:c[key]};}
 return {type,name:d.name,category:d.category,...(definition?{about:definition.summary}:{}),simulated:d.model!=='symbol',terminals:terminalNames(c),...(d.model!=='symbol'&&(d.value||d.unit)?{value:{means:d.unit||'valor',default:d.value}}:{}),...(Object.keys(fields).length?{properties:fields}:{}),limits:ratingDefaults(type),...(commercial(type).length?{parts:commercial(type)}:{}),...(boardSpecs[type]?{program:'firmware: texto de un sketch de Arduino'}:{})};
}
export function searchTypes(text='',category){
 const found=kinds(text),numbers=byNumber(text),types=[...found,...numbers.keys()].filter((c,i,all)=>all.indexOf(c)===i&&(!category||c.category===category));
 return types.map(c=>({type:c.type,name:c.name,category:c.category,terminals:terminalNames(makeComponent(c.type,0,0,[])),...(c.value?{value:format(c.value,c.unit)}:{}),...(numbers.get(c)?.length?{parts:numbers.get(c)}:{}),...(c.model==='symbol'?{simulated:false}:{})}));
}
const bare=text=>String(text).toLowerCase().replace(/[^a-z0-9]/g,'');
/** The types that a part number belongs to, with the parts that match it: LM2596, 2n3904, IRF540N. */
function byNumber(text){
 const wanted=bare(text),out=new Map();if(wanted.length<3||!/\d/.test(wanted))return out;
 for(const c of catalog){const parts=commercial(c.type).filter(p=>{const own=bare(p);return own.includes(wanted)||own.length>3&&wanted.includes(own);});if(parts.length||bare(modelDefinitions[c.type]?.summary||'').includes(wanted))out.set(c,parts);}
 return out;
}
