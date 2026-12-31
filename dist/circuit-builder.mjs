// Circuits made of words: the parts, their values and the net of each terminal, without a drawing. Whoever has no
// mouse, an assistant or a script, builds and changes circuits with this, and reads them back in the same form.
import {makeComponent,pins,parseValue,byType,catalog,format} from './catalog.mjs';
import {topology as joinedBy,segmentIndex} from './engine.mjs';
import {idealWires} from './cables.mjs';
import {validateProject,validateProperty,validateRating,validateInside} from './project.mjs';
import {ARGUMENT,argumentsOf,blocksIn,closed,dressed} from './blocks.mjs';
import {ratingDefaults} from './ratings.mjs';
import {modelDefinitions,percentOf} from './model-definitions.mjs';
import {partsFor,findPart,valueChanged,realInputs,lawInputs} from './parts.mjs';
import {realParts,realPart} from './part-data.mjs';
import {formulaIn,formulaShown,formulaValue,putFormula,withVariables,variablesOf,variableName} from './variables.mjs';
import {useAdvice} from './part-advice.mjs';
import {ownElements,validateElements} from './array-devices.mjs';
import {boxArt} from './art.mjs';
import {boardSpecs} from './mcu-board.mjs';
import {validateFirmwareData} from './firmware-data.mjs';
import {compileProgram,firstProgram,languageOf,languagesOf} from './firmware-languages.mjs';
import {libraryItems} from './library-ui.mjs';
import {relocateWires,GRID} from './geometry.mjs';
import {componentBounds} from './labels.mjs';
import {terminalNames,terminalTag,terminalKey,chooseTerminals,findTerminal,terminalList} from './terminals.mjs';
import {drawParts,netKinds,placeParts,wireParts} from './autodraw.mjs';

const drawing=new Set(['note','netlabel','ground']);
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;

// What the drawing joins: a real cable, with its resistance, joins as any other wire does.
const solved=project=>joinedBy(closed(project)),topology=project=>solved(idealWires(project));

// ---- Names of nets ----------------------------------------------------------------------------------------
const NET=/^[\p{L}\p{N}_+\-.]{1,24}$/u;
/** The name of a net as the drawing takes it. */
export function netName(text){
 const name=String(text).trim();if(name==='0'||/^(?:gnd|tierra|masa)$/i.test(name))return 'GND';
 if(!NET.test(name))throw Error(`«${name}» no sirve como nombre de red: usá hasta 24 letras, números, _ + - o punto.`);return name;
}
// _1 and R1.2 only serve to tell a net from the others: on the drawing they would say nothing.
const silent=name=>name.startsWith('_')||/^[A-Za-z]\w*\.\S+$/.test(name);
/** How each net is called: by its label, or by the first terminal that it joins. The reference that the calculation chooses
 * when there is no ground is a net like any other. */
export function netNames(project,top=topology(project)){
 const names=new Map(top.reference?.automatic?[]:[[-1,'GND']]);
 for(const c of project.components)if(c.type==='netlabel'){const n=top.cp[c.id][0];if(!names.has(n))names.set(n,c.net||c.ref);}
 for(const c of project.components)for(const [i,name]of Object.entries(c.netPins||{})){const n=top.cp[c.id][i];if(name&&!silent(name)&&!names.has(n))names.set(n,name);}
 for(const c of project.components)if(!drawing.has(c.type))top.cp[c.id].forEach((n,i)=>{if(names.has(n))return;const tag=terminalTag(c,i);names.set(n,[...names.values()].includes(tag)?`${c.partOf||c.ref}.#${i+1}`:tag);});
 return names;
}
/** Every name written on the drawing and the net that it is on: a net that came from two may have both. */
export function netLabels(project,top=topology(project)){
 const out=new Map(),add=(name,n)=>{if(name&&!out.has(name))out.set(name,n);};
 for(const c of project.components)if(c.type==='netlabel')add(c.net||c.ref,top.cp[c.id][0]);
 for(const c of project.components)for(const [i,name]of Object.entries(c.netPins||{}))if(!silent(name))add(name,top.cp[c.id][i]);
 return out;
}

// ---- Parts ------------------------------------------------------------------------------------------------
export const defaults=c=>makeComponent(c.type,0,0,[]);
const TEXTS=new Set(['expression','points','contents','text']),PLACE=new Set(['x','y','rotation']);
/** What can be set in a part, besides its place: what its type has, and what makes it real. A part that was of another type may
 * still carry something of it, which does nothing. */
export const editable=c=>c.type==='kicadpart'?[]:c.type==='block'?argumentsOf(c).map(a=>a.key):[...new Set([...Object.entries({...(TEXTS.has('text')&&c.text!==undefined?{text:c.text}:{}),...defaults(c)}).filter(([k,v])=>!PLACE.has(k)&&k!=='programRevision'&&(typeof v==='number'||TEXTS.has(k)&&typeof v==='string')).map(([k])=>k),...Object.entries(modelDefinitions[c.type]?.fields||{}).filter(([k,f])=>typeof f.value==='number'||typeof c[k]==='number').map(([k])=>k),...[...(realInputs[c.type]||[]),...(lawInputs[c.type]||[])].map(([k])=>k)])];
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
const number=(key,value,sample,percent=null)=>typeof value==='string'&&typeof sample==='number'?Number(parseValue(value,{percent}).toPrecision(15)):typeof value==='boolean'?Number(value):value;
/** The variables of a project as they are asked for, {Rload:"100"}: those that say null go away. */
export function setVariables(project,wanted){
 if(!wanted||typeof wanted!=='object'||Array.isArray(wanted))throw Error('Las variables van como {nombre: valor}, por ejemplo {"Rload":"100"}.');
 const list=(project.variables||[]).map(v=>({...v}));
 for(const [name,raw]of Object.entries(wanted)){
  const at=list.findIndex(v=>v.name===name);if(raw===null){if(at<0)throw Error(`No hay una variable ${name}.`);list.splice(at,1);continue;}
  if(typeof raw!=='string'&&!Number.isFinite(raw)||String(raw).trim()===''||String(raw).length>300)throw Error(`${name}: el valor es un número o una cuenta con otras variables, como "2*Rload".`);
  const text=String(raw).trim();if(at<0){variableName(name,list.map(v=>v.name));list.push({name,text});}else list[at].text=text;
 }
 if(list.length>100)throw Error('Un proyecto admite hasta 100 variables.');return withVariables(project,list,{check:(c,key,v)=>validateProperty(c,key,v)});
}
/** The values of a block by the name that they have inside, together or on their own. */
function blockValues(c,{values,...rest}){
 if(values!==undefined&&(!values||typeof values!=='object'))throw Error('values debe ser un objeto con los valores del bloque.');const known=argumentsOf(c).map(a=>a.name);
 return Object.fromEntries(Object.entries({...values,...rest}).map(([key,v])=>{const name=key.startsWith(ARGUMENT)?key.slice(ARGUMENT.length):key;if(!known.includes(name))throw Error(`el bloque ${c.inside.name} no tiene el valor ${name}.${known.length?' Tiene: '+known.join(', ')+'.':' No tiene ninguno.'}`);return [ARGUMENT+name,v];}));
}
/** Sets values of a component, its commercial model, its limits or its program; it is checked before it changes. A value may be
 * a formula with the variables of the project, as "{2*Rload}". */
export function setFields(c,fields,variables={}){
 const next={...c},{part,ratings,firmware,language,serialInput,libraries,...given}=fields,values=c.type==='block'?blockValues(c,given):given;
 if(part!==undefined){
  if(part===null||part===''){delete next.part;}
  else{if(!fits(c.type,part))throw Error(`no hay un ${part} de tipo ${c.type}.${commercial(c.type).length?' Hay: '+commercial(c.type).join(', ')+'.':' Ese tipo no tiene modelos comerciales.'}`);Object.assign(next,useAdvice(next,{part}));for(const key of Object.keys(next.formulas||{}))if(next[key]!==c[key])putFormula(next,key,null);}
 }
 if(!byType[c.type])throw Error('no se puede cambiar.');
 const allowed=editable(next),sample=defaults(c);
 const checks=[];for(const [key,raw]of Object.entries(values).sort(([a],[b])=>(b==='value')-(a==='value'))){
  if(!allowed.includes(key))throw Error(`no tiene la propiedad ${key}. Tiene: ${[...allowed,...(commercial(c.type).length?['part']:[]),...(boardSpecs[c.type]?['firmware','language']:[]),'ratings'].join(', ')}.`);
  let value;const formula=typeof raw==='string'&&!['contents','text'].includes(key)?formulaIn(key,raw):null;if(formula!==null)try{value=formulaValue(key,formula,variables);}catch(error){throw Error(`${key}: ${error.message}`);}else try{value=number(key,raw,sample[key]??next[key]??(TEXTS.has(key)?undefined:0),percentOf(next.type,key));}catch(error){throw Error(`${key}: ${error.message}`);}
  const changed=key==='value'&&value!==next.value;next[key]=value;if(changed)valueChanged(next);putFormula(next,key,formula);checks.push(key);
 }
 // Some values have to agree with others: they are looked at when all of them are in their place, in whatever order they came.
 for(const key of checks)try{validateProperty(next,key,next[key]);}catch(error){throw Error(`${key}: ${error.message}`);}
 if(ratings!==undefined){
  const limits=Object.keys(ratingDefaults(c.type));if(!ratings||typeof ratings!=='object')throw Error('ratings debe ser un objeto, como {"maxPower":2}.');next.ratings={...next.ratings};
  for(const [key,raw]of Object.entries(ratings)){if(!limits.includes(key))throw Error(limits.length?`no tiene el límite ${key}. Tiene: ${limits.join(', ')}.`:'no tiene límites que ajustar.');const value=key==='color'?raw:number(key,raw,0);validateRating(key,value);next.ratings[key]=value;}
 }
 if(firmware!==undefined||libraries!==undefined||serialInput!==undefined||language!==undefined){
  if(!boardSpecs[c.type])throw Error('no lleva programa: solo las placas y los microcontroladores.');
  if(libraries!==undefined)next.libraries=libraries;// Another language without a program starts with the example of that language.
  if(firmware===null&&language===undefined)throw Error('hace falta el programa: firmware no puede ser null.');const changed=language!==undefined&&language!==languageOf(c);if(changed){next.language=language;validateFirmwareData({...next,firmware:undefined});if(language==='arduino')delete next.language;}
  if(firmware!==undefined||changed){next.firmware=String(firmware??firstProgram(c.type,languageOf(next)));if(changed&&firmware===undefined&&!next.firmware)throw Error('hace falta el programa: firmware.');compileProgram(next);next.serialInput='';next.programRevision=((c.programRevision||0)+1)%1e9;}
  if(serialInput!==undefined)next.serialInput=String(serialInput);
  // A project with more than a board admits could not be saved nor opened again.
  validateFirmwareData(next);
 }
 return next;
}
/** Gives a part the elements that it has inside, [kind, from, to, value], and the names of the terminals that they go between:
 * a shunt with four of them is not the network of eight resistors of the library. */
function setElements(c,elements,terminals){
 if(!ownElements.has(c.type))throw Error(`no lleva elements. Los llevan: ${[...ownElements].join(', ')}.`);if(elements===undefined)throw Error('terminals va junto con elements.');
 validateElements(elements);const count=Math.max(c.type==='digiso'?6:0,...elements.flatMap(e=>[e[1]+1,e[2]+1])),names=terminals??Array.from({length:count},(_,i)=>String(i+1));
 if(!Array.isArray(names)||names.length<count||names.length>1024||names.some(n=>typeof n!=='string'||n.length>40))throw Error(`terminals debe ser la lista de los nombres de sus terminales, al menos ${count}.`);
 return {...c,elements:elements.map(e=>e.slice()),padList:names.slice(),art:boxArt(names)};
}
/** A block with that inside, or like the one of that name that the circuit already has. */
function blockPart(asked,existing,blocks=[]){
 if(asked&&typeof asked==='object')return dressed(makeComponent('block',0,0,existing),asked.ports?asked:validateInside(asked));
 const known=[...blocks,...blocksIn(existing).values()],found=known.find(b=>b.name===asked)||known.find(b=>b.name.toLowerCase()===String(asked).toLowerCase());if(!found)throw Error(`no hay un bloque «${asked??''}».${known.length?' Hay: '+known.map(b=>b.name).join(', ')+'.':''}`);return dressed(makeComponent('block',0,0,existing),found);
}
/** A part as it is asked for, {ref, type, value, pins, …}, with the net of each terminal. */
export function makePart(spec,existing=[],variables={},blocks=[]){
 if(!spec||typeof spec!=='object')throw Error('cada parte es un objeto {ref, type, value, pins}.');
 const {ref,type,pins:asked=spec.nets,nets:_nets,at,x=at?.[0],y=at?.[1],rotation,mirror,sheet,marked,elements,terminals,inside,block,...fields}=spec,c=type==='block'?blockPart(inside??block,existing,blocks):makeComponent(partType(type),0,0,existing);
 if(ref!==undefined){validateProperty(c,'ref',ref);if(existing.some(o=>o.ref===ref))throw Error('esa referencia ya está en uso.');c.ref=ref;}
 const set=setFields(c,fields,variables),made=elements===undefined&&terminals===undefined?set:setElements(set,elements,terminals),names=terminalNames(made),nets=names.map(()=>'');
 if(marked!==undefined)made.part=String(marked).slice(0,40);
 if(mirror!==undefined&&typeof mirror!=='boolean')throw Error('mirror debe ser true o false.');
 if(asked!==undefined&&(asked===null||typeof asked!=='object'))throw Error('pins debe ser una lista de redes, como ["IN","GND"], o un objeto {terminal: red}.');
 for(const net of asked?Object.values(asked):[])if(net!==null&&typeof net!=='string'&&net!==0&&!net?.component)throw Error(`en pins, cada red es un texto, y no ${JSON.stringify(net)}.`);
 if(rotation!==undefined)validateProperty(made,'rotation',rotation),made.rotation=rotation;if(mirror)made.mirror=true;
 const place=x!==undefined||y!==undefined;if(place){if(![x,y].every(Number.isFinite))throw Error('su lugar son dos números, x e y.');made.x=Math.round(x/GRID)*GRID;made.y=Math.round(y/GRID)*GRID;}
 if(asked===undefined&&names.length&&type!=='note')throw Error(`falta pins: la red de cada terminal (${terminalList(made)}).`);
 if(Array.isArray(asked)){if(asked.length!==names.length)throw Error(`pins trae ${plural(asked.length,'red','redes')} y tiene ${plural(names.length,'terminal','terminales')}: ${terminalList(made)}.`);asked.forEach((net,i)=>{if(net!==null&&net!=='')nets[i]=net?.component?net:netName(net);});}
 else if(asked)for(const [key,net]of Object.entries(asked))if(net!==null&&net!=='')for(const i of chooseTerminals(made,key))nets[i]=netName(net);
 return {c:made,nets,fixed:place,turned:rotation!==undefined,sheet:sheet===undefined?'':String(sheet)};
}
/** Several parts at once: every mistake is told together, so that they are mended in one go. */
function makeParts(list,existing,variables,blocks=[]){
 if(!Array.isArray(list)||!list.length)throw Error('parts debe ser una lista de partes {ref, type, value, pins}.');if(list.length>600)throw Error('Se pueden pedir hasta 600 partes por vez.');
 const items=[],taken=[...existing],wrong=[];list.forEach((spec,i)=>{try{const item=makePart(spec,taken,variables,blocks);taken.push(item.c);items.push(item);}catch(error){const own=spec?.ref&&error.message.startsWith(spec.ref+' (')?spec.ref.length+1:0;wrong.push(`${spec?.ref||'parte '+(i+1)}: ${error.message.slice(own)}`);}});
 if(wrong.length)throw Error((wrong.length>1?wrong.length+' partes con problemas. ':'')+wrong.slice(0,12).join(' | ')+(wrong.length>12?` | y ${wrong.length-12} más.`:''));return items;
}

// ---- A whole circuit --------------------------------------------------------------------------------------
const title='Circuito sin título',newId=()=>crypto.randomUUID();
const wired=wires=>wires.map(({points})=>({id:newId(),points}));
const box=(components,wires)=>{const b=[Infinity,Infinity,-Infinity,-Infinity],add=(x,y)=>{b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);b[2]=Math.max(b[2],x);b[3]=Math.max(b[3],y);};for(const c of components){const a=componentBounds(c);add(a.x,a.y);add(a.x+a.w,a.y+a.h);}for(const w of wires)for(const p of w.points)add(p.x,p.y);return b;};
const shift=(components,wires,dx,dy)=>{for(const c of components){c.x+=dx;c.y+=dy;}for(const w of wires)w.points=w.points.map(p=>({x:p.x+dx,y:p.y+dy}));};
/** What the drawing joins that was not asked for, or nothing. */
function mixed(items,project){
 const top=topology(project),node=new Map(),name=new Map(),uses=new Map();for(const c of project.components)for(const n of top.cp[c.id]||[])uses.set(n,(uses.get(n)||0)+1);
 for(const {c,nets}of items)for(let i=0;i<nets.length;i++){const net=nets[i];if(!net)continue;const n=top.cp[c.id][i];if(node.has(net)&&node.get(net)!==n)return `${net} queda en dos partes`;if(name.has(n)&&name.get(n)!==net)return `${net} se une a ${name.get(n)}`;node.set(net,n);name.set(n,net);}
 // A terminal that goes nowhere has to be alone.
 for(const {c,nets}of items)for(let i=0;i<nets.length;i++)if(!nets[i]&&uses.get(top.cp[c.id][i])>1)return `${c.ref}.${terminalKey(c,i,top.cp[c.id])}, que no va a ninguna red, toca ${name.get(top.cp[c.id][i])||'otro terminal'}`;
 return node.has('GND')&&(node.get('GND')!==-1||top.reference?.automatic)?'GND queda sin su símbolo':null;
}
/** Draws a circuit from its parts. The parts may be shared out among several sheets. */
export function buildProject({name=title,description='',parts,simulation,variables,blocks,known=[]}={}){
 const defined=[...known,...(blocks===undefined?[]:defineBlocks(blocks,known))];
 const {variables:own=[]}=variables===undefined?{}:setVariables({components:[]},variables),items=makeParts(parts,[],variablesOf({variables:own}),defined),sheets=[...new Set(items.map(i=>i.sheet))],components=[],wires=[],pages=[],byName=[];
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
 const project=validateProject({version:1,id:newId(),name:String(name).slice(0,100),description:String(description),components:tidyOrder(components),wires:wired(wires),...(simulation?{simulation}:{}),...(pages.length?{pages}:{}),...(own.length?{variables:own}:{})});
 const wrong=items.some(i=>i.c.type!=='note')&&mixed(items,project);if(wrong)throw Error(`No se pudo dibujar el circuito sin mezclar redes: ${wrong}. ${items.some(i=>i.fixed)?'Separá las partes, o no fijes su lugar.':'Probá con menos partes por hoja.'}`);
 return {project,byName:[...new Set(byName)]};
}
const tidyOrder=list=>[...list.filter(c=>!drawing.has(c.type)),...list.filter(c=>drawing.has(c.type))];

/** What a part has before anything is set in it: that of its type, or that of its commercial model. */
const starts=new Map();
function startOf(c){
 if(c.type==='kicadpart')return c;const key=c.type+'|'+(c.part&&fits(c.type,c.part)?c.part:'');if(!starts.has(key))starts.set(key,key.endsWith('|')?defaults(c):setFields(defaults(c),{part:c.part}));return starts.get(key);
}
const SHORT=1200;
/** The circuit in the form in which it can be asked for: each part with the net of its terminals. A long program does not come
 * unless it is asked for with `programs`. */
export function describeParts(project,refs,{programs=false}={}){
 const top=topology(project),names=netNames(project,top),alone=new Map();for(const c of project.components)if(!drawing.has(c.type))for(const n of top.cp[c.id])alone.set(n,(alone.get(n)||0)+1);
 const ground=top.reference?.automatic?null:-1,named=new Set(project.components.filter(c=>c.type==='netlabel').map(c=>top.cp[c.id][0]));
 return project.components.filter(c=>!drawing.has(c.type)&&(!refs||refs.includes(c.ref))).map(c=>{
  const own=terminalNames(c),nets=top.cp[c.id].map(n=>n!==ground&&alone.get(n)<2&&!named.has(n)?'':names.get(n)),sample=startOf(c),out={ref:c.ref,type:c.type};
  if(byType[c.type]?.model!=='symbol'&&(sample.value||c.value)){const short=Number(c.value.toPrecision(12));out.value=Math.abs(short-c.value)<=4e-16*Math.abs(c.value)?short:c.value;if(c.formulas?.value)out.value=formulaShown('value',c.formulas.value);}// What is written on a part that is not of the library, as the values of a drawing from KiCad, is only a mark.
  if(c.part)out[c.type==='kicadpart'||fits(c.type,c.part)?'part':'marked']=c.part;
  if(c.type==='block'){out.block=c.inside.name;const own=argumentsOf(c).filter(a=>c[a.key]!==undefined);if(own.length)out.values=Object.fromEntries(own.map(a=>[a.name,c.formulas?.[a.key]?formulaShown(a.key,c.formulas[a.key]):a.value]));}
  else if(c.type!=='kicadpart'){
   for(const key of new Set([...editable(sample),...editable(c)]))if(key!=='value'){const now=c[key]??defaults(c)[key];if(now!==undefined&&now!==(sample[key]??defaults(c)[key])||c.formulas?.[key])out[key]=c.formulas?.[key]?formulaShown(key,c.formulas[key]):now;}
   const usual={...ratingDefaults(c.type),...sample.ratings},own=Object.entries({...ratingDefaults(c.type),...c.ratings}).filter(([k,v])=>k in usual&&v!==usual[k]);if(own.length)out.ratings=Object.fromEntries(own);
  }
  if(c.elements&&ownElements.has(c.type)){out.elements=c.elements.map(e=>e.slice());if(c.padList?.length)out.terminals=c.padList.slice();}
  if(boardSpecs[c.type]&&(programs||long(c)<=SHORT)){if(c.language)out.language=c.language;if(c.firmware&&c.firmware!==sample.firmware)out.firmware=c.firmware;if(c.libraries?.length)out.libraries=c.libraries;if(c.serialInput)out.serialInput=c.serialInput;}
  const keyOf=(n,i)=>c.type==='kicadpart'?c.pinList?.[i]||String(i+1):terminalKey(c,i,top.cp[c.id]);
  if(own.length<=3&&new Set(own).size===own.length&&nets.every(Boolean)&&c.type!=='block')out.pins=nets;else{out.pins={};own.forEach((n,i)=>{if(nets[i])out.pins[keyOf(n,i)]??=nets[i];});}
  return out;
 });
}
const long=c=>JSON.stringify([c.firmware||'',c.libraries||[],c.serialInput||'']).length;
/** Every block of a circuit by its name: its terminals, the values that it takes and what it has inside, in the form in which it is asked for. */
export function describeBlocks(project){
 return Object.fromEntries([...blocksIn(project.components).values()].map(b=>[b.name,{terminals:Object.fromEntries(b.ports.map(p=>[p.name,SIDE_NAMES[p.side]])),...(b.variables?{variables:Object.fromEntries(b.variables.map(v=>[v.name,v.text]))}:{}),parts:describeParts({components:b.components,wires:b.wires})}]));
}
const SIDE_NAMES=['','izquierda','derecha','arriba','abajo'];
/** Blocks that somebody describes in words, {name: {parts, terminals, variables}}. One may use another that comes before it, or one that is known. */
export function defineBlocks(wanted,known=[]){
 if(!wanted||typeof wanted!=='object'||Array.isArray(wanted))throw Error('blocks debe ser {nombre: {parts, terminals}}.');const made=[...known];
 for(const [name,spec]of Object.entries(wanted)){
  if(!spec||!Array.isArray(spec.parts))throw Error(`${name}: hacen falta sus partes, en parts.`);if(!name.trim()||name.length>40)throw Error('El nombre de un bloque lleva hasta 40 caracteres.');
  const {project}=buildProject({name,parts:spec.parts,variables:spec.variables,known:made}),given=spec.terminals??[],list=Array.isArray(given)?given.map((net,i)=>[net,i<Math.ceil(given.length/2)?1:2]):Object.entries(given).map(([net,side])=>{const at=SIDE_NAMES.indexOf(String(side).toLowerCase());if(at<1)throw Error(`${name}: el lado de ${net} debe ser ${SIDE_NAMES.slice(1).join(', ')}.`);return [net,at];});
  const top=topology(project),labels=netLabels(project,top),names=netNames(project,top),components=project.components.map(c=>({...c}));
  for(const [net,side]of list){
   const label=netName(net);if(label==='GND')throw Error(`${name}: GND ya es la tierra de todo el circuito, no hace falta como terminal.`);let own=components.filter(c=>c.type==='netlabel'&&c.net===label);
   if(!own.length){const node=labels.get(label)??[...names].find(([,n])=>n===label)?.[0],c=components.find(c=>!drawing.has(c.type)&&top.cp[c.id].includes(node)),p=c&&pins(c)[top.cp[c.id].indexOf(node)];if(!p)throw Error(`${name}: ninguna parte llega a la red ${label}.`);own=[{...makeComponent('netlabel',p.x,p.y-30,components),net:label}];components.push(...own);}
   for(const c of own)c.port=side;
  }
  made.push(validateInside({id:newId(),name:name.trim(),ports:list.map(([net,side])=>({name:netName(net),side})),components,wires:project.wires,variables:project.variables}));
 }
 return made.slice(known.length);
}
/** The boards whose program was left out of a description, for being long. */
export const longPrograms=project=>project.components.filter(c=>boardSpecs[c.type]&&c.firmware&&long(c)>SHORT).map(c=>({ref:c.ref,lines:c.firmware.split('\n').length}));

// ---- Changes to a circuit that has a drawing --------------------------------------------------------------
// Here each end of a real cable is a place of its own: what is joined to one is not joined to the other.
const symbolsOf=project=>project.components.filter(c=>c.type==='netlabel'||c.type==='ground');
/** The terminals grouped as they are joined, by the name of each one: what a change has to respect. */
function joints(project,join=topology){const top=join(project),out=new Map();for(const c of project.components)if(!drawing.has(c.type))top.cp[c.id].forEach((n,i)=>{out.set(c.id+':'+i,n);});return out;}
function sameJoints(before,after,joined=[],apart=[]){
 const parent=new Map(),find=k=>{while(parent.get(k)!==k)k=parent.get(k);return k;},left=new Set(apart),first=new Map();
 for(const k of after.keys())parent.set(k,k);for(const [k,n]of before)if(after.has(k)&&!left.has(k)){if(first.has(n))parent.set(find(k),find(first.get(n)));else first.set(n,k);}
 for(const [a,b]of joined)parent.set(find(a),find(b));const group=new Map(),node=new Map();
 for(const [k,n]of after){const g=find(k);if(group.has(g)&&group.get(g)!==n||node.has(n)&&node.get(n)!==g)return false;group.set(g,n);node.set(n,g);}return true;
}
/** Draws connections over a circuit that has a drawing. `links` says which terminals, {c, index}, come to each net;
 * `news` are parts to be added, {c, nets}. What each net already has stays as it is. */
function join(project,{news=[],links}){
 const top=topology(project),names=netNames(project,top),nodeOf=w=>top.index(w.points[0]),fresh=new Set(news.map(n=>n.c.id)),home=new Map([...netLabels(project,top),...[...names].map(([n,name])=>[name,n])]);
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
 if(text?.component)return names.get(topology(project).cp[text.component][text.terminal]);
 const at=String(text).indexOf('.');if(silent(String(text))&&at>0&&![...names.values()].includes(text)&&!project.components.some(c=>c.ref===String(text).slice(0,at)))throw Error(`No hay ninguna parte ${String(text).slice(0,at)} en el esquema.`);if(at>0&&project.components.some(c=>c.ref===String(text).slice(0,at)&&!drawing.has(c.type))){const {component,terminals}=findTerminal(project.components,text);return names.get(topology(project).cp[component.id][terminals[0]]);}
 // A net that came from two answers to both names.
 const name=netName(text),node=netLabels(project,topology(project)).get(name);return node===undefined?name:names.get(node);
}
/** Adds parts to the circuit, next to what they connect to. A net may be new, one of the circuit, or a terminal. */
export function addParts(before,specs,blocks=[]){
 // On an empty sheet there is nothing to go next to: it is drawn as a new circuit.
 if(!before.components.some(c=>c.type!=='note')){const {project}=buildProject({name:before.name,description:before.description,parts:specs,known:blocks,...(before.variables?{variables:Object.fromEntries(before.variables.map(v=>[v.name,v.text]))}:{})}),refs=project.components.filter(c=>!drawing.has(c.type)||c.type==='note').map(c=>c.ref);return {project:validateProject({...before,...project,id:before.id,components:[...before.components,...project.components]}),refs};}
 const wanted=Array.isArray(specs)?[...new Set(specs.map(s=>s?.sheet===undefined?'':String(s.sheet)))]:[''];if(wanted.some(Boolean))return addOnSheets(before,specs,wanted,blocks);
 const project=copy(before),names=netNames(project,topology(project)),news=makeParts(specs,project.components,variablesOf(project),blocks),top=topology(project),known=new Set(names.values());
 for(const item of news)item.nets=item.nets.map(net=>net?resolveNet(project,names,net):'');
 const ends=news.flatMap(item=>item.nets.flatMap((net,index)=>net?[{c:item.c,index,net}]:[])),links=new Map();for(const e of ends){if(!links.has(e.net))links.set(e.net,[]);links.get(e.net).push(e);}
 const next=join(project,{news,links}),checked=next&&validateProject(next);
 const first=new Map();for(const c of project.components)if(!drawing.has(c.type))top.cp[c.id].forEach((n,i)=>{if(!first.has(names.get(n)))first.set(names.get(n),c.id+':'+i);});
 const joined=[];for(const e of ends){const k=e.c.id+':'+e.index;if(known.has(e.net)&&first.has(e.net))joined.push([k,first.get(e.net)]);else if(first.has('new:'+e.net))joined.push([k,first.get('new:'+e.net)]);else first.set('new:'+e.net,k);}
 if(!checked||!sameJoints(joints(before),joints(checked),joined))throw Error('No se pudieron dibujar esas conexiones sin tocar otras. Fijá el lugar de las partes nuevas con at:[x,y], lejos de los cables.');
 return {project:checked,refs:news.map(n=>n.c.ref)};
}
/** The same, each part on the sheet that it asks for: there it goes next to what it connects to, and what is on other sheets
 * is reached by its name. */
function addOnSheets(before,specs,wanted,blocks){
 const pages=before.pages||[];if(!pages.length)throw Error('El circuito tiene una sola hoja: sacá sheet, o armalo en varias con project.build.');
 const pageOf=name=>pages.find((p,i)=>p.name===name||String(i+1)===name)||(()=>{throw Error(`No existe la hoja ${name}. Hay: ${pages.map(p=>p.name).join(', ')}.`);})();wanted.filter(Boolean).forEach(pageOf);
 // All of them have their reference before any is drawn: the next free one is that of the whole circuit.
 const made=makeParts(specs,before.components,variablesOf(before),blocks),refs=made.map(i=>i.c.ref);let project=before;
 for(const name of wanted){
  const own=specs.map((s,i)=>({...s,ref:refs[i]})).filter(s=>(s.sheet===undefined?'':String(s.sheet))===name).map(({sheet,...s})=>s);if(!name){project=addParts(project,own,blocks).project;continue;}
  const page=pageOf(name),on=p=>p.x>=page.x&&p.x<=page.x+page.w&&p.y>=page.y&&p.y<=page.y+page.h,top=topology(project),names=netNames(project,top),labelled=new Set(netLabels(project,top).values()),here={...project,components:project.components.filter(on),wires:project.wires.filter(w=>on(w.points[0]))},mine=new Set(here.components.flatMap(c=>top.cp[c.id]));
  // The nets of other sheets come by their name, which has to be written there.
  const resolved=own.map(spec=>{
   const nets=makePart(spec,project.components).nets.map(net=>{if(!net)return null;const said=resolveNet(project,names,net),node=[...names].find(([,n])=>n===said)?.[0];if(node===undefined||node===-1&&said==='GND')return said;if(mine.has(node)){const c=here.components.find(c=>!drawing.has(c.type)&&top.cp[c.id].includes(node));return c?`${c.ref}.${terminalTag(c,top.cp[c.id].indexOf(node)).split('.').slice(1).join('.')}`:said;}if(!labelled.has(node))throw Error(`${said} está en otra hoja y no tiene nombre: dáselo con schematic.connect y un net, y usá ese nombre.`);return said;});return {...spec,pins:nets};
  });
  const alone=here.components.some(c=>!drawing.has(c.type))?addParts(here,resolved):buildProject({parts:resolved});
  const old=new Set(here.components.map(c=>c.id)),lines=new Set(here.wires.map(w=>w.id)),parts=alone.project.components.filter(c=>!old.has(c.id)),wires=alone.project.wires.filter(w=>!lines.has(w.id));fitOn(page,here,parts,wires);
  // Each sheet numbers its own names and grounds: together they need another number.
  const used=new Set(project.components.map(c=>c.ref));for(const c of parts)if(drawing.has(c.type)&&c.type!=='note'){let n=1;while(used.has(byType[c.type].prefix+n))n++;c.ref=byType[c.type].prefix+n;used.add(c.ref);}
  const next=validateProject({...project,components:tidyOrder([...project.components,...parts]),wires:[...project.wires,...wires]}),spoiled=mixed(parts.filter(c=>!drawing.has(c.type)).map(c=>({c,nets:makePart(resolved.find(s=>s.ref===c.ref),[]).nets.map(net=>net&&resolveNet(project,names,net))})),next);
  if(spoiled||!sameJoints(joints(project),new Map([...joints(next)].filter(([k])=>!parts.some(c=>k.startsWith(c.id+':'))))))throw Error(`No se pudieron dibujar esas partes en la hoja ${page.name}${spoiled?': '+spoiled:''}. Fijá su lugar con at:[x,y].`);
  project=next;
 }
 return {project,refs};
}
/** Moves what was just drawn to a free place of its sheet, if it came out of it or was drawn apart from the rest. */
function fitOn(page,here,parts,wires){
 if(!parts.length)return;const b=box(parts,wires),free=20,inside=(dx,dy)=>b[0]+dx>=page.x+free&&b[1]+dy>=page.y+free&&b[2]+dx<=page.x+page.w-free&&b[3]+dy<=page.y+page.h-free;
 const taken=[...here.components.map(c=>{const a=componentBounds(c);return [a.x,a.y,a.x+a.w,a.y+a.h];}),...here.wires.flatMap(w=>w.points.slice(1).map((p,i)=>[Math.min(p.x,w.points[i].x),Math.min(p.y,w.points[i].y),Math.max(p.x,w.points[i].x),Math.max(p.y,w.points[i].y)]))],clear=(dx,dy)=>!taken.some(t=>t[0]<b[2]+dx+free&&t[2]>b[0]+dx-free&&t[1]<b[3]+dy+free&&t[3]>b[1]+dy-free);
 // What is wired to something of the sheet is where it has to be.
 const held=new Set(here.wires.flatMap(w=>w.points.map(p=>p.x+','+p.y)).concat(here.components.flatMap(c=>pins(c).map(p=>p.x+','+p.y))));if(inside(0,0)&&(wires.some(w=>w.points.some(p=>held.has(p.x+','+p.y)))||clear(0,0)))return;
 for(let y=page.y+free;y+b[3]-b[1]<=page.y+page.h-free;y+=20)for(let x=page.x+free;x+b[2]-b[0]<=page.x+page.w-free;x+=20){const dx=Math.ceil((x-b[0])/10)*10,dy=Math.ceil((y-b[1])/10)*10;if(inside(dx,dy)&&clear(dx,dy)){shift(parts,wires,dx,dy);return;}}
 throw Error(`No queda lugar en la hoja ${page.name}: fijá el lugar con at:[x,y], o usá otra.`);
}
/** Joins terminals, given as R1.2 or U1.OUT, with each other and with a net if one is given. */
export function connectPins(before,list,net){
 const project=copy(before),names=netNames(project,topology(project)),top=topology(project),found=list.flatMap(text=>{const {component,terminals}=findTerminal(project.components,text);return terminals.map(index=>({c:component,index,now:top.cp[component.id][index]}));});
 if(!found.length||found.length<2&&net===undefined)throw Error('Hacen falta dos terminales, o un terminal y una red.');
 const uses=new Map();for(const c of project.components)for(const n of top.cp[c.id])uses.set(n,(uses.get(n)||0)+1);
 // The net that already has the most stays; the rest come to it.
 const target=net!==undefined?resolveNet(project,names,net):names.get(found.reduce((a,b)=>(a.now===-1?Infinity:uses.get(a.now))>=(b.now===-1?Infinity:uses.get(b.now))?a:b).now),home=[...names].find(([,name])=>name===target)?.[0];
 const ends=[],seen=new Set();for(const e of found)if(e.now!==home&&!seen.has(e.now)){seen.add(e.now);ends.push({c:e.c,index:e.index,net:target});}
 if(!ends.length)return {project:before,net:target,already:true};
 const drawn=join(project,{links:new Map([[target,ends]])}),next=drawn&&validateProject(drawn),key=e=>e.c.id+':'+e.index,hold=found.find(e=>e.now===home),joined=ends.slice(1).map(e=>[key(e),key(ends[0])]);
 let anchor=hold?key(hold):null;if(!anchor&&home!==undefined)for(const c of project.components)if(!drawing.has(c.type))top.cp[c.id].forEach((n,i)=>{if(n===home)anchor??=c.id+':'+i;});if(anchor)joined.push([key(ends[0]),anchor]);
 if(!next||!sameJoints(joints(before),joints(next),joined))throw Error('No hay lugar para ese cable sin tocar otros. Mové una de las partes con schematic.move y probá de nuevo.');
 const after=topology(next),node=after.cp[found[0].c.id][found[0].index],called=netNames(next,after).get(node),said=net===undefined||String(net).includes('.')?called:netName(net),others=[...new Set([called,...[...netLabels(next,after)].filter(([,n])=>n===node).map(([name])=>name)])].filter(name=>name!==said&&!silent(name));
 return {project:next,net:said,...(others.length?{alsoCalled:others}:{})};
}

// ---- Taking away ------------------------------------------------------------------------------------------
const same=(a,b)=>a.x===b.x&&a.y===b.y,reach=path=>path.reduce((sum,p,i)=>i?sum+Math.abs(p.x-path[i-1].x)+Math.abs(p.y-path[i-1].y):0,0);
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
  wires=wires.filter(w=>w!==wire);if(cut){const rest=cut.rest.filter((q,i,l)=>!i||!same(q,l[i-1]));
   // What is left of a real cable keeps its share of the copper.
   if(rest.length>1)wires.push({...wire,points:rest,...(wire.cable?{cable:{...wire.cable,length:Math.max(.001,wire.cable.length*reach(rest)/reach(path))}}:{})});open.push(cut.point);}else open.push(path.at(-1));
 }
 return {...project,components,wires};
}
const loose=project=>{const held=project.components.flatMap(c=>['netlabel','ground'].includes(c.type)?[]:pins(c).filter(p=>p.key===undefined)),index=segmentIndex(project.wires);return project.components.filter(c=>['netlabel','ground'].includes(c.type)).filter(c=>{const p=pins(c)[0];if(held.some(q=>same(q,p))||project.components.some(o=>o!==c&&pins(o).some(q=>q.key===undefined&&same(q,p))))return false;let on=false;index.touching(p,()=>{on=true;});return !on;});};
export const pruneAt=prune;
/** Takes parts out of the circuit with the wires that only went to them. */
export function removeParts(before,refs){
 const gone=refs.map(ref=>before.components.find(c=>c.ref===ref&&(!drawing.has(c.type)||c.type==='note'))||(()=>{throw Error(`No hay ninguna parte ${ref} en el esquema.`);})()),points=gone.flatMap(c=>pins(c).filter(p=>p.key===undefined).map(p=>({x:p.x,y:p.y}))),project=copy(before);
 const alone=new Set(loose(project).map(c=>c.id)),rest={...project,components:project.components.filter(c=>!gone.some(g=>g.id===c.id))};let next=prune(rest,points);const spare=new Set(loose(next).filter(c=>!alone.has(c.id)).map(c=>c.id));next={...next,components:next.components.filter(c=>!spare.has(c.id))};
 return {project:validateProject(next)};
}
/** Leaves terminals without a connection; what else their nets join stays joined. */
export function disconnectPins(before,list){
 let project=copy(before);
 for(const text of list){
  const {component,terminals}=findTerminal(project.components,text);
  for(const index of terminals){
   const c=project.components.find(o=>o.id===component.id),p=pins(c)[index],key=c.id+':'+index,was=joints(project,solved),wasIdeal=joints(project);
   if(p.key!==undefined){c.netPins={...c.netPins};delete c.netPins[index];if(!Object.keys(c.netPins).length)delete c.netPins;continue;}
   const beside=project.components.filter(o=>o!==c&&!['netlabel','ground'].includes(o.type)&&pins(o).some(q=>q.key===undefined&&same(q,p)));if(beside.length)throw Error(`${text} está apoyado en un terminal de ${beside[0].ref}: mové una de las dos partes.`);
   // Free is that nothing touches it any more, not even a real cable, and that the rest stays as it was.
   const free=next=>{const ideal=idealWires(next),top=solved(ideal),node=top.cp[c.id][index],left=joints(ideal);return !ideal.components.some(o=>(top.cp[o.id]||[]).some((n,i)=>n===node&&!(o.id===c.id&&i===index)))&&sameJoints(wasIdeal,left,[],[key])&&sameJoints(was,joints(next,solved),[],[key]);};
   // The wires are cut as if the terminal were not there. If that parted the others, they are drawn again, or taken around it when
   // some of them is a real cable: a new one would not have its length.
   const ghost={...project,components:project.components.filter(o=>o!==c)},cut=prune(ghost,[{x:p.x,y:p.y}]);let next={...cut,components:project.components.filter(o=>o===c||cut.components.includes(o))};
   if(!free(next)){const cables=segmentIndex(project.wires.filter(w=>w.cable));let real=false;cables.touching(p,()=>{real=true;});next=real?null:redraw(project,c,index);if(!next||!free(next))next=detour(project,p,free);}
   if(!next)throw Error(`No se pudo soltar ${text} sin tocar el resto de su red${project.wires.some(w=>w.cable)?', que tiene cables reales':''}. Mové esa parte con schematic.move y probá de nuevo.`);project=next;
  }
 }
 return {project:validateProject(project)};
}
/** The path of a wire that went through a point, now through another one beside it, or null if there is no way. */
function sidestep(points,p,q){
 const at=points.findIndex((b,i)=>same(b,p)||i>0&&(points[i-1].x===b.x&&b.x===p.x&&(p.y-points[i-1].y)*(p.y-b.y)<0||points[i-1].y===b.y&&b.y===p.y&&(p.x-points[i-1].x)*(p.x-b.x)<0));if(at<0)return points;
 const before=points.slice(0,at),after=points.slice(same(points[at],p)?at+1:at),v={x:Math.sign(q.x-p.x),y:Math.sign(q.y-p.y)},far=Math.abs(q.x-p.x)+Math.abs(q.y-p.y);
 // From one of its neighbours to the new place, without going through the old one.
 const way=a=>{const u={x:Math.sign(a.x-p.x),y:Math.sign(a.y-p.y)},long=Math.abs(a.x-p.x)+Math.abs(a.y-p.y);if(u.x&&u.y)return null;if(u.x===v.x&&u.y===v.y)return long>far?[]:null;if(u.x===-v.x&&u.y===-v.y)return null;const s=Math.min(long,20);return [{x:p.x+u.x*s,y:p.y+u.y*s},{x:p.x+u.x*s+v.x*far,y:p.y+u.y*s+v.y*far}];};
 const one=before.length?way(before.at(-1)):[],two=after.length?way(after[0]):[];if(!one||!two)return null;
 const path=[...before,...one,q,...[...two].reverse(),...after].filter((r,i,l)=>!i||!same(r,l[i-1]));return path.length>1?path:null;
}
/** Takes what meets at a terminal around it, to the first place beside it where nothing else is in the way. */
function detour(project,p,free){
 for(const far of [20,30,40,10,60])for(const [dx,dy]of [[0,-1],[0,1],[-1,0],[1,0]]){
  const q={x:p.x+dx*far,y:p.y+dy*far},wires=project.wires.map(w=>{const points=sidestep(w.points,p,q);return points===w.points?w:points&&{...w,points};});if(wires.includes(null))continue;
  const next={...project,wires,components:project.components.map(o=>['netlabel','ground'].includes(o.type)&&same(pins(o)[0],p)?{...o,x:o.x+q.x-p.x,y:o.y+q.y-p.y}:o)};if(free(next))return next;
 }
 return null;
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
 if(mirror!==undefined&&typeof mirror!=='boolean')throw Error('mirror debe ser true o false.');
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
 for(const key of editable(c)){if(key==='value')continue;const f=definition?.fields?.[key];const real=(realInputs[type]||[]).find(([k])=>k===key),law=(lawInputs[type]||[]).find(([k])=>k===key);if(law&&!f&&c[key]===undefined){fields[key]={means:law[1],optional:true};continue;}fields[key]=real&&!f?{means:real[1],default:c[key]??0,...(real[3]?{options:Object.fromEntries(real[3].map((name,i)=>[i,name]))}:{})}:f?{means:f.label,default:c[key]??f.value,...(f.unit?{unit:f.unit}:{}),...(f.min>1e-300?{min:f.min}:{}),...(f.max<1e12?{max:f.max}:{})}:{default:c[key]};}
 return {type,name:d.name,category:d.category,...(definition?{about:definition.summary}:{}),simulated:d.model!=='symbol',terminals:terminalNames(c),...(d.model!=='symbol'&&(d.value||d.unit)?{value:{means:d.unit||'valor',default:d.value}}:{}),...(Object.keys(fields).length?{properties:fields}:{}),limits:ratingDefaults(type),...(commercial(type).length?{parts:commercial(type)}:{}),...(boardSpecs[type]?{program:'firmware: texto del programa',languages:languagesOf(type)}:{})};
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
