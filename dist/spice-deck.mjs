// Reads the text of a SPICE netlist: its lines, its parameters, its models and its subcircuits. What comes out are the
// elements of the main circuit, with every instance of a subcircuit opened and each node told apart from the others.
// Nothing here knows which parts CircuitLab Studio has.
import {compileExpression} from './expression.mjs';

// The last one is what the µ of a file written by an old program becomes when it is read as UTF-8.
const SCALE={t:1e12,g:1e9,meg:1e6,k:1e3,mil:2.54e-5,m:1e-3,u:1e-6,'µ':1e-6,'μ':1e-6,'\ufffd':1e-6,n:1e-9,p:1e-12,f:1e-15};
const PREFIX='meg|mil|[tgkmunpfµμ\ufffd]',DIGITS='(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?';
const NUMBER=new RegExp(`^([+-]?${DIGITS})(${PREFIX})?[a-zµμΩ°%]*$`,'i'),MIDDLE=new RegExp(`^(\\d+)(${PREFIX})(\\d{1,3})[a-zΩ]*$`,'i'),LITERAL=new RegExp(`(?<![\\w.])(${DIGITS})(${PREFIX})?[a-zµμ]*`,'gi');
const scaled=(digits,prefix)=>Number((Number(digits)*(prefix?SCALE[prefix.toLowerCase()]:1)).toPrecision(15));
/** A quantity as SPICE writes it: M is milli and MEG is mega. `value` also takes 4k7, and `atto` the a of 10aF, that in a
 * current would be an ampere. */
export function spiceNumber(text,{value=false,atto=false}={}){
 const word=String(text).trim(),middle=value&&MIDDLE.exec(word),match=NUMBER.exec(word);
 if(middle)return scaled(middle[1]+'.'+middle[3],middle[2]);if(!match)throw Error('Número SPICE inválido: '+text);
 return atto&&/[\d.]af?$/i.test(word)?Number(match[1])*1e-18:scaled(match[1],match[2]);
}
export const isNumber=(text,options)=>{try{spiceNumber(text,options);return true;}catch{return false;}};

// The rest of a line after ; or $ is a comment, with or without a space after it. PSpice calls some nodes $N_0001 and $G_DGND, and
// those stay. The versions of CircuitLab Studio before 0.34.4 put a ; between the points
// of a PWL source, inside its parentheses.
const uncommented=raw=>{const cut=/;|\s\$(?![NG]_\w)|\s\/\//i.exec(raw);if(!cut)return raw;const before=raw.slice(0,cut.index);return cut[0]===';'&&/\bpwl\s*\([^)]*$/i.test(before)&&raw.indexOf(')',cut.index)>0?raw.replaceAll(';',' '):before;};
/** Lines with their continuations joined and without comments. The first one is the title of the netlist. */
function logicalLines(text){
 const lines=[],[title='',...rest]=String(text).split(/\r\n|\r|\n/);
 // A library starts right away with a definition, and that is not a title.
 for(const raw of [/^\s*\.(?:subckt|model|param)\b/i.test(title)?title:'',...rest]){
  if(/^\s*\*/.test(raw))continue;const line=uncommented(raw).trim();if(!line)continue;
  if(line[0]==='+'||/^[\d.]/.test(line)&&/\bpwl\s*\([^)]*$/i.test(lines.at(-1)||'')){if(lines.length)lines[lines.length-1]+=' '+line.replace(/^\+/,'').trim();}else lines.push(line);
 }
 return {title:title.trim(),lines};
}
// Parentheses and commas only separate; what is between braces or quotes is one word.
const WORD=/\{[^{}]*\}|'[^']*'|"[^"]*"|=|[^\s(),={}'"]+/g;
/** The words of a line. Those with an equal sign are {key, value}. */
export function wordsOf(line){
 const found=line.match(WORD)||[],out=[];
 for(let i=0;i<found.length;i++)if(found[i+1]==='='){out.push({key:found[i].toLowerCase(),value:found[i+2]??''});i+=2;}else if(found[i]!=='=')out.push(found[i]);
 return out;
}
/** What comes after each name and its equal sign, with its spaces: "a = 1 + 2 b=3". */
function assignments(text){
 const starts=[...text.matchAll(/([A-Za-z_]\w*)\s*=(?!=)/g)].filter(m=>{const before=text.slice(0,m.index);return (before.match(/\{/g)||[]).length===(before.match(/\}/g)||[]).length&&!((before.match(/'/g)||[]).length%2)&&!/[<>=!]$/.test(before.trim());});
 return starts.map((m,i)=>[m[1].toLowerCase(),text.slice(m.index+m[0].length,starts[i+1]?.index).trim().replace(/,$/,'')]);
}
const bare=text=>/^\{(.*)\}$|^'(.*)'$|^"(.*)"$/s.exec(text.trim())?.slice(1).find(part=>part!==undefined)??text;
/** SPICE works out a^b^c from the left, and here the powers go from the right, as on paper: parentheses say which. */
export function fromTheLeft(text){
 if((text.match(/\^|\*\*/g)||[]).length<2)return text;const tokens=text.match(/(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-z_][\w.]*|\*\*|[^\s]/gi)||[];let i=0;
 const operand=()=>{const t=tokens[i++]??'';if(t==='('){const inside=group();i++;return `(${inside})`;}if(/^[a-z_]/i.test(t)&&tokens[i]==='('){i++;const inside=group();i++;return `${t}(${inside})`;}return t;};
 function group(){let out='';while(i<tokens.length&&tokens[i]!==')'){if(!/^[\w.(]/.test(tokens[i])){out+=tokens[i++];continue;}let left=operand(),many=0;while(tokens[i]==='^'||tokens[i]==='**'){const op=tokens[i++];let sign='';while(/^[-+!]$/.test(tokens[i]??''))sign+=tokens[i++];const right=sign+operand();left=`${many++?`(${left})`:left}${op}${right}`;}out+=left;}return out;}
 const out=group();return i<tokens.length?text:out;
}
/** The text of a formula in lower case and with plain numbers. */
export const plainFormula=text=>fromTheLeft(bare(text).toLowerCase().replace(LITERAL,(_,digits,prefix)=>String(scaled(digits,prefix))));
const namesIn=formula=>[...new Set([...formula.matchAll(/(?<![\w.])[a-z_]\w*(?!\w|\s*\()/g)].map(m=>m[0]))];

const block=(outer,nodes=[],branch=false)=>({outer,nodes,branch,lines:[],starts:[],params:new Map(),models:new Map(),subckts:new Map(),commands:[]});
// How many of the first words of an element are nodes.
const NODES={R:2,C:2,L:2,V:2,I:2,D:2,B:2,E:4,G:4,F:2,H:2,Q:3,J:3,M:4,S:4,W:2,T:4};
const LIMIT=5000;

/** {title, elements, skipped, notes, commands, starts}. `starts` are the voltages of .ic, each one with the net that it is about. Each element knows its name, its words and how to read them where it is.
 * The subcircuits named in `whole` are not opened: they come as elements X. */
export function readDeck(text,{whole=[]}={}){
 const {title,lines}=logicalLines(text),main=block(null),globals=new Set(),commands=[],skipped=[],notes=[],note=said=>{if(!notes.includes(said))notes.push(said);};
 let here=main,interactive=false;const choices=[];
 for(const line of lines){
  const word=line.split(/[\s(]/,1)[0].toLowerCase(),rest=line.slice(word.length).trim();
  if(interactive){if(word==='.endc')interactive=false;continue;}
  if(word==='.control'){interactive=true;note('El bloque .control trae órdenes para el programa, no partes: no se importó.');}
  // Each side of an .if is kept apart: which one counts is known when the parameters are.
  else if(word==='.if'){const item={choose:[]},inner=block(here,[],true);item.choose.push({test:rest,inner});here.lines.push(item);choices.push({item,outer:here});here=inner;}
  else if((word==='.elseif'||word==='.elif'||word==='.else')&&choices.length){const {item,outer}=choices.at(-1),also=word==='.else'?/^if\b(.*)$/i.exec(rest)?.[1]:rest,inner=block(outer,[],true);item.choose.push({test:also===undefined?null:also,inner});here=inner;}
  else if(word==='.endif'&&choices.length)here=choices.pop().outer;
  else if(word==='.subckt'){
   const list=wordsOf(rest),plain=list.filter(w=>typeof w==='string'&&!/^params:?$/i.test(w)),inner=block(here,plain.slice(1));if(!plain.length)continue;
   for(const w of list)if(typeof w!=='string')inner.params.set(w.key,w.value);here.subckts.set(plain[0].toLowerCase(),inner);here=inner;
  }
  else if(word==='.ends'){while(here.branch&&choices.length)here=choices.pop().outer;if(here.outer)here=here.outer;}
  else if(word==='.end'){if(here===main||here.branch)break;}
  else if(word==='.model'){const [name]=wordsOf(rest);if(typeof name==='string')here.models.set(name.toLowerCase(),rest);}
  else if(word==='.param'||word==='.params')for(const [name,value]of assignments(rest))here.params.set(name,value);
  else if(word==='.global')for(const name of wordsOf(rest))globals.add(String(name).toLowerCase());
  else if(['.include','.inc','.lib'].includes(word))note(`No se leyó el archivo que pide «${line.slice(0,80)}». Pegá su contenido dentro de la netlist.`);
  else if(word==='.func')note(`No se importó la función «${rest.slice(0,60)}».`);
  // What a net starts with, said inside of a subcircuit, is about the net of that name there, in each of its copies.
  else if(word==='.ic')for(const [,node,value]of rest.matchAll(/v\s*\(\s*([^\s()]+)\s*\)\s*=\s*(\{[^{}]*\}|'[^']*'|"[^"]*"|[^\s,]+)/gi))here.starts.push([node,value]);
  else if(word[0]==='.')(here.branch?here.commands:commands).push({name:word.slice(1),words:wordsOf(rest),text:rest});
  else here.lines.push(line);
 }

 // ---- parameters: those given to an instance, those of its subcircuit and those around it ----
 const scopeOf=(where,outer,given=new Map())=>({block:where,outer,given,known:new Map(),busy:new Set()});
 const known=(scope,name)=>{for(let s=scope;s;s=s.outer)if(s.given.has(name)||s.block.params.has(name))return true;return false;};
 function param(scope,name){
  for(let s=scope;s;s=s.outer){
   if(s.given.has(name))return s.given.get(name);if(!s.block.params.has(name))continue;if(s.known.has(name))return s.known.get(name);
   if(s.busy.has(name))throw Error(`el parámetro ${name} depende de sí mismo.`);s.busy.add(name);
   try{const value=worked(s.block.params.get(name),s);s.known.set(name,value);return value;}finally{s.busy.delete(name);}
  }
  throw Error(`falta el parámetro ${name}.`);
 }
 function worked(text,scope){
  const formula=plainFormula(text),names=namesIn(formula).filter(name=>known(scope,name)||!['pi','e'].includes(name)),values=Object.fromEntries(names.map(name=>[name,param(scope,name)])),value=compileExpression(formula,names)(values);
  if(!Number.isFinite(value))throw Error(`«${text}» no da un número.`);return value;
 }
 const number=(word,scope,options)=>{
  const text=String(word??'');if(!/^[{'"]/.test(text)){if(isNumber(text,options))return spiceNumber(text,options);if(!/^[A-Za-z_]\w*$/.test(text)||!known(scope,text.toLowerCase()))return spiceNumber(text,options);}
  return worked(text,scope);
 };
 const lookUp=(scope,kind,name)=>{for(let s=scope;s;s=s.outer){const found=s.block[kind].get(String(name).toLowerCase());if(found!==undefined)return {found,scope:s};}return null;};
 /** A model by its name: {name, kind, params}. What is not a number, as who made the part, is left out. */
 function modelOf(scope,name){
  const at=name===undefined?null:lookUp(scope,'models',name);if(!at)return null;
  const [own,kind='',...rest]=wordsOf(at.found),params={},base=/^ako:(.+)$/i.exec(String(kind)),from=base?modelOf(at.scope,base[1]):null,words=base&&typeof rest[0]==='string'?rest.slice(1):rest;
  for(const w of words)if(typeof w==='string')params[w.toLowerCase()]=true;else try{params[w.key]=number(w.value,at.scope);}catch{}
  return {name:own,kind:(from?.kind||String(kind)).toUpperCase(),params:{...from?.params,...params}};
 }

 // ---- .if, .elseif and .else: only one side counts ----
 /** The side whose condition holds, or null if none does or a condition cannot be worked out. */
 function chosen({choose},scope){
  for(const {test,inner}of choose){
   if(test===null)return inner;let holds;try{holds=worked(test.trim().replace(/(?<![&|])([&|])(?![&|])/g,'$1$1').replace(/<>/g,'!='),scope);}catch(error){note(`No se pudo calcular la condición «.if ${test.slice(0,60)}»: ${error.message} No se importó ninguna de sus ramas.`);return null;}
   if(holds)return inner;
  }
  return null;
 }
 // In the main circuit, what the chosen side defines counts for the whole netlist, as if the rest were not there.
 const settle=lines=>lines.flatMap(line=>{
  if(typeof line==='string')return [line];const inner=chosen(line,scopeOf(main,null));if(!inner)return [];
  for(const what of ['params','models','subckts'])for(const [name,value]of inner[what]){main[what].set(name,value);if(what==='subckts')value.outer=main;}commands.push(...inner.commands);main.starts.push(...inner.starts);return settle(inner.lines);
 });
 main.lines=settle(main.lines);

 // ---- the circuit, with its subcircuits opened ----
 // SPICE takes gnd! as any other net. Where there is no node 0, as in what a program for chips writes, it is the reference.
 const words=main.lines.map(line=>{const list=wordsOf(line).filter(w=>typeof w==='string'),kind=String(list[0])[0].toUpperCase();return kind==='X'?list.slice(1,-1):list.slice(1,1+(NODES[kind]??2));}).flat().map(w=>w.toLowerCase()),global=words.includes('gnd!')&&!words.some(w=>w==='0'||w==='gnd');
 if(global)note('La red gnd! quedó como tierra, porque la netlist no tiene nodo 0.');
 // Inside, the key of a net or of an element is its path, x1.m, as SPICE calls it: no name of the outside is written like that.
 const elements=[],starts=[],shown=new Map(),within=new Set(),seen=(key,name)=>{if(!shown.has(key))shown.set(key,name);return key;};
 // Several copies of a subcircuit side by side are as many of each part that has a current of its own.
 const COPIED='RCLDQMJIGFB';
 function open(scope,prefix,path,ports,depth,copies=1,given=0){
  // The side of an .if inside of a subcircuit goes by the parameters of each copy.
  const taken=(list,from)=>list.flatMap(line=>{if(typeof line==='string')return [[line,from]];const inner=chosen(line,from);if(!inner)return [];const at=scopeOf(inner,from);commands.push(...inner.commands);inside.push(...inner.starts.map(s=>[...s,at]));return taken(inner.lines,at);}),inside=[];
  const net=name=>{const low=String(name).toLowerCase();if(low==='0'||low==='gnd'||global&&low==='gnd!')return '0';if(ports.has(low))return ports.get(low);if(!path||globals.has(low))return seen(low,name);within.add(path+low);return seen(path+low,prefix+name);};
  for(const [line,scope_]of taken(scope.block.lines,scope)){
   const scope=scope_,[name,...words]=wordsOf(line);if(typeof name!=='string')continue;const ref=prefix+name,plain=words.filter(w=>typeof w==='string'),pairs=new Map(words.filter(w=>typeof w!=='string').map(w=>[w.key,w.value])),kind=name[0].toUpperCase();
   if(elements.length>=LIMIT)throw Error(`La netlist abre más de ${LIMIT} partes: es demasiado grande para dibujarla.`);
   if(kind!=='X'||plain.some(w=>whole.includes(w.toUpperCase()))){
    if(copies!==1&&COPIED.includes(kind)){const own=pairs.has('m')?number(pairs.get('m'),scope):1;if(given+pairs.has('m')>1)note('Hay multiplicadores M dentro de otros: acá se multiplican entre sí, y ngspice usa solo el de más afuera.');pairs.set('m',String(own*copies));}
    elements.push({ref,key:path+name.toLowerCase(),kind,line,words,plain,pairs,net,number:(word,options)=>number(word,scope,options),model:word=>modelOf(scope,word),formula:text=>{const formula=plainFormula(text);return {formula,names:namesIn(formula),known:word=>known(scope,word),param:word=>param(scope,word)};},same:word=>path+String(word).toLowerCase()});continue;}
   const list=plain.filter(w=>!/^params:?$/i.test(w)),wanted=list.pop(),at=wanted===undefined?null:lookUp(scope,'subckts',wanted);
   if(!at){skipped.push(ref);note(`${ref}: falta la definición de ${wanted??'su subcircuito'}. Pegala dentro de la netlist, desde .subckt hasta .ends.`);continue;}
   if(list.length!==at.found.nodes.length){skipped.push(ref);note(`${ref}: ${wanted} tiene ${at.found.nodes.length} terminales y se le dieron ${list.length}.`);continue;}
   if(depth>=20)throw Error(`El subcircuito ${wanted} se incluye a sí mismo.`);
   try{open(scopeOf(at.found,at.scope,new Map([...pairs].map(([key,value])=>[key,number(value,scope)]))),ref+'_',path+name.toLowerCase()+'.',new Map(at.found.nodes.map((node,i)=>[node.toLowerCase(),net(list[i])])),depth+1,...(pairs.has('m')&&!at.found.params.has('m')?[copies*number(pairs.get('m'),scope),given+1]:[copies,given]));}catch(error){if(/demasiado|a sí mismo/.test(error.message))throw error;skipped.push(ref);note(`${ref}: ${error.message}`);}
  }
  for(const [node,value,at=scope]of [...scope.block.starts,...inside])try{starts.push({name:prefix+node,key:net(node),volts:number(value,at)});}catch(error){note(`No se pudo leer con qué empieza V(${prefix+node}): ${error.message}`);}
 }
 const top=scopeOf(main,null);open(top,'','',new Map(),0);
 return {title,elements,skipped,notes,commands,starts,library:[...main.subckts.keys()],netText:key=>shown.get(key)??key,inside:key=>within.has(key),number:word=>number(word,top),params:[...main.params].map(([name,said])=>({name,said,worth:()=>param(top,name)}))};
}
