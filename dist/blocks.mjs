// A block is a part that somebody made with a piece of a circuit. It carries that piece inside, with its own drawing, and its terminals are
// the net labels of that drawing that say so. For the calculation it gives way to its parts; the drawing does not change.
import {pins} from './catalog.mjs';
import {topology} from './engine.mjs';
import {withCables,idealWires} from './cables.mjs';
import {applyVariables,solveVariables} from './variables.mjs';
/** On which side of the box each terminal is. A label with 0 is only a name for the inside. */
export const SIDES=['Solo un nombre de adentro','A la izquierda','A la derecha','Arriba','Abajo'];
export const MOST_DEPTH=8,MOST_TERMINALS=128,ARGUMENT='arg_';
export const PORT_NAME=/^[\p{L}\p{N}_+\-.]{1,24}$/u;
const drawing=new Set(['ground','netlabel','note']);
export const isBlock=c=>c?.type==='block';

// ---- how it looks ----
const place=(list,step)=>list.map((_,i)=>(i-(list.length-1)/2)*step);
/** The box of a block, with its name and that of its terminals. */
export function blockArt({name,ports}){
 const at=ports.map((p,i)=>({...p,i})),side=n=>at.filter(p=>p.side===n),[left,right,top,bottom]=[1,2,3,4].map(side),long=list=>Math.max(0,...list.map(p=>p.name.length))*5.2,rows=Math.max(left.length,right.length,1);
 const half=Math.max(40,Math.ceil((long(left)+long(right)+(left.length&&right.length?18:10))/20)*10,...[top,bottom].map(list=>Math.ceil(list.length*Math.max(24,long(list)+8)/20)*10)),up=(rows-1)*10+20+(top.length?10:0),down=(rows-1)*10+20+(bottom.length?10:0),places=Array(ports.length);
 const shapes=[{d:`M${-half} ${-up}L${half} ${-up}L${half} ${down}L${-half} ${down}Z`,w:1.8,f:2},{d:`M${-half+4} ${-up+4}L${half-4} ${-up+4}L${half-4} ${down-4}L${-half+4} ${down-4}Z`,w:.6}],texts=[{x:-half,y:-up-8,s:8,k:'ref',h:'l'},{x:-half,y:down+9,s:7,t:name,h:'l'}];
 const pin=(p,x,y,ex,ey,text)=>{places[p.i]=[x,y];shapes.push({d:`M${x} ${y}L${ex} ${ey}`,w:1.8});texts.push({...text,s:6,t:p.name});};
 place(left,20).forEach((y,i)=>pin(left[i],-half-20,y,-half,y,{x:-half+7,y,h:'l'}));place(right,20).forEach((y,i)=>pin(right[i],half+20,y,half,y,{x:half-7,y,h:'r'}));
 const across=list=>place(list,Math.max(20,Math.ceil((long(list)+8)/20)*20));across(top).forEach((x,i)=>pin(top[i],x,-up-20,x,-up,{x,y:-up+11,h:'c'}));across(bottom).forEach((x,i)=>pin(bottom[i],x,down+20,x,down,{x,y:down-11,h:'c'}));
 return {shapes,texts,pins:places,box:[-half-20,-up-20,2*half+40,up+down+40],tap:1};
}
/** The terminals that the labels of a drawing give. Those that there were keep their place: what measures the third one still does. */
export function portsOf(components,known=[]){
 const found=new Map();for(const c of components)if(c.type==='netlabel'&&c.port>0){const name=String(c.net||c.ref);if(!found.has(name))found.set(name,{name,side:c.port,x:c.x,y:c.y});}
 const kept=known.filter(p=>found.has(p.name)).map(({name})=>({name,side:found.get(name).side})),had=new Set(kept.map(p=>p.name)),order=(a,b)=>a.side-b.side||(a.side<3?a.y-b.y||a.x-b.x:a.x-b.x||a.y-b.y);
 return [...kept,...[...found.values()].filter(p=>!had.has(p.name)).sort(order).map(({name,side})=>({name,side}))];
}
/** A block with that inside: its box, its terminals and its name come from there. */
export const dressed=(c,inside)=>({...c,inside,art:blockArt(inside)});

// ---- its values ----
/** What can be set in a block from outside: the variables that it has inside, with the value that each one has when nothing is said. */
export function argumentsOf(c){const {values}=solveVariables(c.inside?.variables);return (c.inside?.variables||[]).filter(v=>Object.hasOwn(values,v.name)).map(v=>({key:ARGUMENT+v.name,name:v.name,usual:values[v.name],value:c[ARGUMENT+v.name]??values[v.name]}));}
const overridesOf=c=>{const out={};for(const v of c.inside?.variables||[])if(c[ARGUMENT+v.name]!==undefined)out[v.name]=c[ARGUMENT+v.name];return Object.keys(out).length?out:null;};
/** The inside of a block with the values that it has from outside; `check` says whether each part takes its own. */
export function insideOf(c,check){
 const {components,wires,variables}=c.inside,inner={components,wires,...(variables?{variables}:{})},overrides=overridesOf(c);if(!overrides)return inner;
 const {project,problems}=applyVariables(inner,{overrides,...(check?{check}:{})});if(check&&problems.length)throw Error(problems[0]);return project;
}

// ---- for the calculation ----
const opened=new WeakMap();
/** The parts of the inside of a block, opened too, and which of them share a net. It is worked out once for each set of values. */
function openedOf(c,cables){
 const key=(cables==='ideal'?'i':'')+JSON.stringify(overridesOf(c)),known=opened.get(c.inside)||new Map();opened.set(c.inside,known);let done=known.get(key);if(done)return done;
 const inner=insideOf(c),drawn=withCables(cables==='ideal'?idealWires(withBlocks(inner,{cables})):inner),parts=drawn.components.some(q=>q.type!=='note')?drawn:null,top=parts&&topology(parts);
 if(known.size>=64)known.delete(known.keys().next().value);known.set(key,done={parts:drawn.components,top});return done;
}
/** The project with each block next to what it has inside: its parts keep their own data, and their terminals are on the nets of the block. */
export function withBlocks(project,{cables='drawn'}={}){
 if(!project.components.some(c=>c.type==='block'&&!c.taps))return project;
 const refs=new Set(project.components.map(c=>c.ref)),called=base=>{let name=base,n=2;while(refs.has(name))name=base+'_'+n++;refs.add(name);return name;};
 return {...project,components:project.components.flatMap(c=>{
  if(c.type!=='block'||c.taps)return [c];const {parts,top}=openedOf(c,cables),ground=!!top&&!top.reference.automatic,name=n=>`\u0001${c.id}:${n}`,on=n=>n===-1&&ground?{key:'reference:'}:{key:'net:'+name(n)},hidden=[],ports=new Map(),taps=[];
  const labels=new Map();for(const q of parts)if(q.type==='netlabel'&&q.within===undefined&&!labels.has(q.net||q.ref))labels.set(String(q.net||q.ref),top.cp[q.id][0]);
  pins(c).forEach((p,k)=>{const n=labels.get(c.inside.ports[k].name),own={id:`${c.id}/:${k}`,ref:`${c.ref}_${c.inside.ports[k].name}`,value:0,unit:'',rotation:0,x:c.x,y:c.y,ends:[p],within:c.id};if(n===undefined)return;if(!ports.has(n))ports.set(n,k);hidden.push(n===-1&&ground?{...own,type:'ground'}:{...own,type:'netlabel',net:name(n)});});
  if(ground)hidden.push({id:`${c.id}/:gnd`,type:'ground',ref:c.ref+'_GND',value:0,unit:'',rotation:0,x:c.x,y:c.y,ends:[{key:'reference:'}],within:c.id});
  for(const q of parts){
   if(drawing.has(q.type))continue;const {netPins,...own}=q,nodes=top.cp[q.id],id=`${c.id}/${q.id}`;if(q.within===undefined)nodes.forEach((n,t)=>{if(ports.has(n))taps.push([id,t,ports.get(n)]);});
   hidden.push({...own,id,ref:called(`${c.ref}_${q.ref}`),ends:nodes.map(on),within:q.within===undefined?c.id:`${c.id}/${q.within}`,...(q.taps?{taps:q.taps.map(([other,t,k])=>[`${c.id}/${other}`,t,k])}:{})});
  }
  return [{...c,taps},...hidden];
 })};
}
/** The same drawing with its blocks closed: what they join inside is not a connection of the drawing. */
export const closed=project=>project.components.some(c=>c.type==='block'&&!c.taps)?{...project,components:project.components.map(c=>c.type==='block'&&!c.taps?{...c,taps:[]}:c)}:project;
/** How many parts a circuit has with its blocks opened. */
export const partCount=components=>components.reduce((n,c)=>n+(c.type==='block'?1+partCount(c.inside?.components||[]):1),0);
/** Of a part of the inside of a block, the block of the drawing that has it; of any other, itself. */
export const outerId=id=>String(id).split('/')[0];
/** Every different block of a circuit, those that are inside of others too, by the identity of what they have inside. */
export function blocksIn(components,found=new Map()){for(const c of components)if(c.type==='block'&&c.inside){if(!found.has(c.inside.id))found.set(c.inside.id,c.inside);blocksIn(c.inside.components,found);}return found;}
/** The circuit with every part that has to be bought: those of a block, once for each time that it is there. */
export const boughtParts=project=>project.components.some(isBlock)?{...project,components:withBlocks(project).components.filter(c=>c.type!=='block'&&!String(c.id).includes('/:'))}:project;
/** What a property is worth: that of a value of a block that nobody changed is the one that it has inside. */
export const worthOf=(c,key)=>c[key]??(key.startsWith(ARGUMENT)?argumentsOf(c).find(a=>a.key===key)?.usual:undefined);
