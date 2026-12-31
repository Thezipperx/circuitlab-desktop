// What is done with blocks on a drawing: making one out of a selection, taking it apart, and working on its inside. Each of these gives the
// next circuit, and checks that every terminal is still joined to what it was.
import {pins,makeComponent} from './catalog.mjs';
import {topology} from './engine.mjs';
import {idealWires} from './cables.mjs';
import {componentBounds} from './labels.mjs';
import {copyItems} from './selection.mjs';
import {relocateWires,GRID} from './geometry.mjs';
import {addParts,connectPins,removeParts,pruneAt,netNames} from './circuit-builder.mjs';
import {validateProject,validateProperty,validateInside} from './project.mjs';
import {variablesOf,putFormula,usesOf} from './variables.mjs';
import {ARGUMENT,PORT_NAME,blocksIn,closed,dressed,insideOf,isBlock,portsOf,withBlocks} from './blocks.mjs';
const drawing=new Set(['ground','netlabel','note']),snap=v=>Math.round(v/GRID)*GRID,check=(c,key,v)=>validateProperty(c,key,v);
const nets=project=>topology(closed(idealWires(project))),grounded=top=>!top.reference.automatic;
const tag=(c,i)=>`${c.ref}.#${i+1}`,shell=(p,name='Bloque')=>({version:1,id:'bloque',name,components:p.components,wires:p.wires,...(p.variables?{variables:p.variables}:{})});
const boundsOf=list=>{const boxes=list.map(c=>componentBounds(c)),x=Math.min(...boxes.map(b=>b.x)),y=Math.min(...boxes.map(b=>b.y));return {x,y,w:Math.max(...boxes.map(b=>b.x+b.w))-x,h:Math.max(...boxes.map(b=>b.y+b.h))-y};};
/** Which terminals are together once every block is open, to compare a circuit with what comes out of it. `called` gives the name of each part. */
function groups(project,called){const whole=withBlocks(idealWires(project),{cables:'ideal'}),top=topology(whole),of=new Map();for(const c of whole.components)if(!drawing.has(c.type)&&c.type!=='block'){const name=called(c.id);if(name!==null)top.cp[c.id].forEach((n,i)=>{const key=n===-1&&grounded(top)?'gnd':n;if(!of.has(key))of.set(key,[]);of.get(key).push(name+':'+i);});}return [...of].map(([key,list])=>(key==='gnd'?'gnd|':'')+list.sort().join()).sort().join(';');}

/** Names a terminal where it is: with a wire if there is room for one, and if not with the label on the terminal itself. */
function named(project,c,i,label){
 try{return connectPins(project,[tag(c,i)],label).project;}catch(error){
  const own=project.components.find(q=>q.id===c.id),p=own&&pins(own)[i];if(!p||p.key!==undefined)throw error;
  return {...project,components:[...project.components,label==='GND'?makeComponent('ground',p.x,p.y+30,project.components):{...makeComponent('netlabel',p.x,p.y-30,project.components),net:label}]};
 }
}

/** Whether another block of the document has that name: in words, a block is known by it. */
export const nameTaken=(project,name,id)=>[...blocksIn(wholeOf(project).components).values()].some(b=>b.id!==id&&b.name.toLowerCase()===name.toLowerCase());
/** That name, or the first one like it that is free. */
export function freeName(project,name,id){const m=/^(.*\S) (\d{1,3})$/.exec(name),base=m?m[1]:name;let out=name;for(let n=m?Number(m[2])+1:2;nameTaken(project,out,id);n++)out=base.slice(0,40-String(n).length-1)+' '+n;return out;}

/** A real cable that had to be drawn again keeps its length and its section: the wire that takes its place on the same net has them. */
function recabled(before,after){
 const here=new Set(after.wires.map(w=>w.id)),lost=before.wires.filter(w=>w.cable&&!here.has(w.id));if(!lost.length)return after;
 const was=nets(before),now=nets(after),had=new Set(before.wires.map(w=>w.id)),of=new Map(),given=new Map();for(const c of before.components)if(now.cp[c.id]&&!isBlock(c))was.cp[c.id].forEach((n,i)=>{if(!of.has(n))of.set(n,now.cp[c.id][i]);});
 for(const w of lost){const n=of.get(was.index(w.points[0])),to=n===undefined?null:after.wires.find(q=>!q.cable&&!had.has(q.id)&&!given.has(q.id)&&now.index(q.points[0])===n);if(to)given.set(to.id,w.cable);}
 return given.size?{...after,wires:after.wires.map(w=>given.has(w.id)?{...w,cable:{...given.get(w.id)}}:w)}:after;
}

// ---- making one ----
/** The terminals that a block made with a selection would have: the nets that also go to what stays outside. {ports:[{name, side, node}], parts} */
export function planBlock(project,ids){
 const members=project.components.filter(c=>ids.has(c.id)),parts=members.filter(c=>!drawing.has(c.type));if(!parts.length)throw Error('Seleccioná al menos una parte para armar un bloque.');
 const top=nets(project),names=netNames(project,top),box=boundsOf(parts),middle={x:box.x+box.w/2,y:box.y+box.h/2},rest=project.components.filter(c=>!ids.has(c.id)),nodes=new Map();
 // The ground is the same one inside, unless a real cable takes the current back to it: then that way back is one more terminal.
 const inner=new Set(copyItems(project,ids).wires.map(w=>w.id)),back=grounded(top)&&project.wires.some(w=>w.cable&&!inner.has(w.id)&&top.index(w.points[0])===-1);
 for(const c of parts)pins(c).forEach((p,i)=>{const n=top.cp[c.id][i];if(n===-1&&grounded(top)&&!back)return;if(!nodes.has(n))nodes.set(n,{node:n,inside:[],outside:[]});nodes.get(n).inside.push({c,i,p});});
 for(const c of rest)pins(c).forEach((p,i)=>{const at=nodes.get(top.cp[c.id][i]);if(at&&c.type!=='note')at.outside.push({c,i,p});});
 const labelled=new Map();for(const c of project.components)if(c.type==='netlabel'&&!labelled.has(top.cp[c.id][0]))labelled.set(top.cp[c.id][0],c.net);
 const ports=[...nodes.values()].filter(n=>n.outside.length).map(n=>{
  const mean=(list,k)=>list.reduce((s,e)=>s+(e.p[k]??middle[k]),0)/list.length,far=n.outside.filter(e=>e.p.key===undefined),from=far.length?far:n.inside,dx=mean(from,'x')-middle.x,name=n.node===-1&&back?'RET':labelled.get(n.node),supply=/^(?:\+?\d+V\d*|V(?:CC|DD|IN|BAT|BUS)\w*)$/i.test(name||''),below=n.node===-1&&back||/^(?:[ADP]?GND\w*|V(?:SS|EE))$/i.test(name||'');
  return {node:n.node,name:name||'',side:supply?3:below?4:dx<0?1:2,y:mean(n.inside,'y'),x:mean(n.inside,'x'),inside:n.inside,outside:n.outside};
 }).sort((a,b)=>a.side-b.side||(a.side<3?a.y-b.y||a.x-b.x:a.x-b.x));
 // The names of the drawing stay; the rest are IN and OUT when there is one on each side, or numbers.
 const used=new Set(ports.map(p=>p.name.toLowerCase())),free=(base,alone)=>{let name=alone&&!used.has(base.toLowerCase())?base:null,n=1;while(!name){const next=(alone?base:'P')+n++;if(!used.has(next.toLowerCase()))name=next;}used.add(name.toLowerCase());return name;},open=side=>ports.filter(p=>p.side===side&&!p.name),plain=open(1).length===1&&open(2).length===1;
 for(const p of ports)if(!p.name)p.name=free(p.side===1?'IN':'OUT',plain);
 return {ports,parts,members,names,top};
}
/** Puts a block in the place of a selection. `ports` changes the names and the sides that planBlock gave, by their order. */
export function makeBlock(project,ids,{name,ports:wanted,id=crypto.randomUUID()}={}){
 const said=String(name??'').trim();if(!said||said.length>40)throw Error('Poné un nombre de hasta 40 caracteres para el bloque.');if(nameTaken(project,said,id))throw Error(`Ya hay un bloque ${said} en este circuito: poné otro nombre.`);
 const {ports,parts,members,top}=planBlock(project,ids);if(wanted){if(wanted.length!==ports.length)throw Error(`El bloque tiene ${ports.length} terminales.`);wanted.forEach((w,i)=>Object.assign(ports[i],{name:String(w.name??ports[i].name).trim(),side:Number(w.side??ports[i].side)}));}
 const seen=new Set();for(const p of ports){if(!PORT_NAME.test(p.name))throw Error(`«${p.name}» no sirve como nombre de terminal: usá hasta 24 letras, números, _ + - o punto.`);if(/^(?:gnd|0|tierra|masa)$/i.test(p.name))throw Error('GND ya es la tierra de todo el circuito: poné otro nombre a ese terminal.');if(seen.has(p.name.toLowerCase()))throw Error(`Dos terminales del bloque se llaman ${p.name}.`);if(![1,2,3,4].includes(p.side))throw Error('Cada terminal va de un lado del bloque.');seen.add(p.name.toLowerCase());}
 // ---- the inside: the same drawing, and each net that was joined from outside joined again, by a wire or by its name ----
 const clip=copyItems(project,new Set([...ids].filter(i=>!members.some(c=>c.id===i&&(c.type==='netlabel'||c.type==='ground')))));
 // What the parts took from the variables of the project comes in through the block, under the same name.
 const values=variablesOf(project),used=[...new Set(clip.components.flatMap(c=>Object.values(c.formulas||{}).flatMap(f=>[...usesOf(f)])))].filter(v=>Object.hasOwn(values,v)),variables=used.map(v=>({name:v,text:String(values[v])}));
 let inner=shell({...clip,...(variables.length?{variables}:{})},said),box=boundsOf(clip.components.filter(c=>!drawing.has(c.type)));const nameOf=new Map(ports.map(p=>[p.node,p.name])),mine=new Set(parts.map(c=>c.id)),kept=new Set([...seen,'gnd']);
 const pieces=()=>{const now=nets(inner),of=new Map();for(const c of inner.components)if(mine.has(c.id))now.cp[c.id].forEach((n,i)=>{const node=top.cp[c.id][i];if(!of.has(node))of.set(node,new Map());if(!of.get(node).has(n))of.get(node).set(n,{c,i});});return of;};
 for(const node of [...pieces().keys()]){
  const list=[...pieces().get(node).values()],own=project.components.find(c=>c.type==='netlabel'&&top.cp[c.id][0]===node)?.net,ground=node===-1&&grounded(top)&&!nameOf.has(node);let label=ground?'GND':nameOf.get(node);
  if(!label&&list.length<2&&!(own&&members.some(c=>c.type==='netlabel'&&top.cp[c.id][0]===node)))continue;
  if(!label){label=own||'N1';for(let n=2;kept.has(label.toLowerCase());n++)label=(own||'N')+n;kept.add(label.toLowerCase());}
  for(const {c,i}of list)inner=named(inner,c,i,label);
 }
 for(const p of ports)if(!inner.components.some(c=>c.type==='netlabel'&&c.net===p.name)){const q=p.inside[0];inner={...inner,components:[...inner.components,{...makeComponent('netlabel',pins(q.c)[q.i].x,pins(q.c)[q.i].y-30,inner.components),net:p.name}]};}
 inner={...inner,components:inner.components.map(c=>{const p=c.type==='netlabel'&&ports.find(p=>p.name===c.net);return p?{...c,port:p.side}:c;})};
 const centre={x:snap(box.x+box.w/2),y:snap(box.y+box.h/2)},home=q=>({...q,x:q.x-centre.x,y:q.y-centre.y}),inside=validateInside({id,name:said,ports,components:inner.components.map(home),wires:inner.wires.map(w=>({...w,points:w.points.map(home)})),...(variables.length?{variables}:{})});
 // ---- the outside: the parts go, and the block comes to what they were joined to ----
 const place=ports.map(p=>{const far=p.outside.find(e=>!drawing.has(e.c.type));return far?{component:far.c.id,terminal:far.i}:p.node===-1&&grounded(top)?'GND':p.outside.find(e=>e.c.type==='netlabel')?.c.net;}),refs=members.filter(c=>!drawing.has(c.type)||c.type==='note').map(c=>c.ref),stay=withoutParts(project,refs,ids),spec=at=>({type:'block',inside,rotation:0,...(at?{at}:{}),pins:place.map(net=>net??null)});
 let next=null,failed=null;for(const at of [...roomNear(stay,inside,centre),null])try{const tried=addParts(stay,[spec(at)]).project,c=tried.components.find(q=>isBlock(q)&&!stay.components.some(o=>o.id===q.id));next={project:tried,c};break;}catch(error){failed=error;}
 if(!next)throw failed||Error('No hay lugar para el bloque.');
 const made=next.project.components.find(c=>c.id===next.c.id);for(const v of used)putFormula(made,ARGUMENT+v,v),made[ARGUMENT+v]=values[v];
 const own=new Map(clip.components.map(c=>[c.id,c.id]));if(groups(project,i=>i)!==groups(next.project,i=>{const last=String(i).split('/');return last[0]===made.id?own.get(last[1])!==undefined?last.slice(1).join('/'):i:i;}))throw Error('No se pudo armar el bloque sin cambiar alguna conexión. Mové las partes para separarlas del resto y probá de nuevo.');
 return {project:recabled(project,next.project),id:made.id,inside};
}
/** The circuit without some parts, their labels and their notes, and without the wires that only went to them. */
function withoutParts(project,refs,ids){
 const gone=project.components.filter(c=>ids.has(c.id)&&['netlabel','ground'].includes(c.type)),out=refs.length?removeParts(project,refs).project:project,left=out.components.filter(c=>!gone.some(g=>g.id===c.id)),points=gone.filter(g=>out.components.some(c=>c.id===g.id)).flatMap(c=>pins(c));
 // A label that names a net of the rest stays: without it, that net would come apart.
 const top=nets(project),needed=gone.filter(g=>out.components.some(c=>c.id===g.id)&&left.some(c=>c.type!=='note'&&top.cp[c.id]?.includes(top.cp[g.id][0])));if(needed.length)return validateProject(withoutStrays(out,project));
 return validateProject(withoutStrays(pruneAt({...out,components:left},points.map(p=>({x:p.x,y:p.y}))),project));
}
/** Takes away the wires that hang from nothing now and hung from something before. */
function withoutStrays(project,before){
 const hanging=p=>{const top=topology({...idealWires(p),components:[...p.components,makeComponent('ground',99990,99990)]}),held=new Set(p.components.filter(c=>c.type!=='note').flatMap(c=>top.cp[c.id]));return new Set(p.wires.filter(w=>!held.has(top.index(w.points[0]))).map(w=>w.id));},had=hanging(before),now=hanging(project);
 return now.size?{...project,wires:project.wires.filter(w=>!now.has(w.id)||had.has(w.id))}:project;
}
/** The free places for a block that are closest to a point, where it covers no part and no wire. */
function roomNear(project,inside,{x,y}){
 const box=componentBounds(dressed({...makeComponent('block',0,0),x:0,y:0},inside)),others=project.components.filter(c=>c.type!=='note').map(c=>componentBounds(c)),lines=project.wires.flatMap(w=>w.points.slice(1).map((p,i)=>boxOf({components:[],wires:[{points:[w.points[i],p]}]}))),found=[];
 const spots=[];for(let dx=-300;dx<=300;dx+=20)for(let dy=-300;dy<=300;dy+=20)spots.push([dx,dy,Math.hypot(dx,dy)]);spots.sort((a,b)=>a[2]-b[2]);
 for(const [dx,dy]of spots){const b={x:x+dx+box.x-6,y:y+dy+box.y-6,w:box.w+12,h:box.h+12},over=o=>o.x<b.x+b.w&&o.x+o.w>b.x&&o.y<b.y+b.h&&o.y+o.h>b.y;if(others.some(over)||lines.some(over))continue;found.push([x+dx,y+dy]);if(found.length>=6)break;}
 return found;
}

// ---- taking it apart ----
/** Puts the parts of a block back on the drawing, joined to what the block was. Gives {project, ids}. */
export function openBlock(project,blockId){
 const c=project.components.find(q=>q.id===blockId);if(!isBlock(c))throw Error('Elegí un bloque.');
 const top=nets(project),inner=insideOf(c,check),own=nets(inner.components.some(q=>q.type!=='note')?inner:{...inner,components:[makeComponent('ground',0,0)]}),parts=inner.components.filter(q=>!drawing.has(q.type));
 // Each terminal with something of the outside that is on the same net, and what was joined to it inside.
 const ports=c.inside.ports.map((p,k)=>{const n=top.cp[c.id][k],label=inner.components.find(q=>q.type==='netlabel'&&q.net===p.name),node=own.cp[label.id][0],other=project.components.filter(q=>q.id!==c.id&&q.type!=='note').flatMap(q=>pins(q).flatMap((_,i)=>top.cp[q.id][i]===n?[{q,i}]:[]));return {name:p.name,n,node,inside:parts.flatMap(q=>pins(q).flatMap((_,i)=>own.cp[q.id][i]===node?[{q,i}]:[])),far:other.find(e=>!drawing.has(e.q.type))||other[0],k};});
 const without=removeParts(project,[c.ref]).project,taken=new Set(without.components.map(q=>q.ref)),names=new Map(),ids=new Map(),fresh=(ref,prefix)=>{let name=ref,n=1;if(taken.has(name)){while(taken.has(prefix+n))n++;name=prefix+n;}taken.add(name);return name;};
 const variables=new Set((c.inside.variables||[]).map(v=>v.name)),portNames=new Set(c.inside.ports.map(p=>p.name)),labelled=new Set(without.components.filter(q=>q.type==='netlabel').map(q=>q.net));
 const called=net=>{if(!names.has(net)){let name=labelled.has(net)||portNames.has(net)?`${c.ref}_${net}`.slice(0,24):net;for(let n=2;labelled.has(name);n++)name=`${c.ref}_${net}`.slice(0,21)+n;labelled.add(name);names.set(net,name);}return names.get(net);};
 const moved=inner.components.map(q=>{const id=crypto.randomUUID();ids.set(q.id,id);const {port,...out}={...structuredClone({...q,inside:undefined}),id,ref:fresh(q.ref,byPrefix(q))};if(q.inside)out.inside=q.inside;else delete out.inside;if(q.type==='netlabel')out.net=called(q.net);for(const [key,f]of Object.entries(out.formulas||{}))if([...usesOf(f)].some(v=>variables.has(v)))putFormula(out,key,null);if(out.netPins)out.netPins=Object.fromEntries(Object.entries(out.netPins).map(([k,net])=>[k,net&&called(net)]));return out;}),wires=inner.wires.map(w=>({...structuredClone(w),id:crypto.randomUUID()}));
 // On its own place if it fits there, and if not under the whole drawing.
 const place=(dx,dy)=>({components:moved.map(q=>({...q,x:q.x+dx,y:q.y+dy})),wires:wires.map(w=>({...w,points:w.points.map(p=>({x:p.x+dx,y:p.y+dy}))}))}),size=boxOf({components:moved,wires}),all=boxOf(without),spots=[[c.x,c.y]];if(all)spots.push([snap(all.x+all.w+120-size.x),snap(all.y-size.y)],[snap(all.x-size.x),snap(all.y+all.h+120-size.y)]);
 let joined=null;for(const [dx,dy]of spots){
  const put=place(dx,dy),b=boxOf(put);if(all&&(without.components.some(q=>meets(componentBounds(q),b))||without.wires.some(w=>meets(boxOf({components:[],wires:[w]}),b))))continue;
  joined=join({...without,components:[...without.components,...put.components],wires:[...without.wires,...put.wires]},ports,ids,called);if(joined)break;
 }
 if(!joined)throw Error('No hay lugar para las partes del bloque. Separá un poco el resto y probá de nuevo.');
 const back=new Map([...ids].map(([from,to])=>[to,`${c.id}/${from}`]));if(groups(project,i=>i)!==groups(joined,i=>{const [first,...rest]=String(i).split('/');return [back.get(first)??first,...rest].join('/');}))throw Error('No se pudo desarmar el bloque sin cambiar alguna conexión.');
 return {project:recabled(project,joined),ids:new Set([...ids.values()].filter(id=>joined.components.some(q=>q.id===id)))};
}
const byPrefix=q=>/^[A-Za-z]+/.exec(q.prefix||q.ref)?.[0]||'P',meets=(a,b)=>a.x<b.x+b.w+20&&a.x+a.w+20>b.x&&a.y<b.y+b.h+20&&a.y+a.h+20>b.y;
function boxOf({components,wires}){const xs=[],ys=[];for(const c of components){const b=componentBounds(c);xs.push(b.x,b.x+b.w);ys.push(b.y,b.y+b.h);}for(const w of wires)for(const p of w.points){xs.push(p.x);ys.push(p.y);}if(!xs.length)return null;const x=Math.min(...xs),y=Math.min(...ys);return {x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y};}
/** The label of each terminal keeps the name that it had inside; what was outside takes it too, or a wire. */
function join(project,ports,ids,called){
 try{
  let next=validateProject(project);
  for(const p of ports){
   const label=called(p.name),find=e=>next.components.find(q=>q.id===(ids.get(e.q.id)??e.q.id)),name=e=>drawing.has(e.q.type)?null:tag(find(e),e.i);
   // Two terminals of the block on one net of outside, or one that is not joined to anything, may already be as they have to be.
   if(!p.far)continue;const far=p.far.q.type==='ground'?'GND':p.far.q.type==='netlabel'?p.far.q.net:name(p.far),inside=p.inside[0];
   const part=!drawing.has(p.far.q.type);if(!inside){if(part)next=named(next,find(p.far),p.far.i,label);continue;}
   if(!part){next=named(next,find(inside),inside.i,far);continue;}
   try{next=connectPins(next,[name(inside),far]).project;}catch{next=named(named(next,find(p.far),p.far.i,label),find(inside),inside.i,label);}
  }
  // The names that only told the block its own terminals are not needed any more.
  const spare=new Set(ports.filter(p=>p.inside.length).map(p=>called(p.name))),top=nets(next),before=groups(next,i=>i),told=next.components.filter(q=>q.type==='netlabel'&&spare.has(q.net)),without=list=>{const tried=pruneAt({...next,components:next.components.filter(q=>!list.includes(q))},list.map(c=>{const p=pins(c)[0];return {x:p.x,y:p.y};}));if(groups(tried,i=>i)!==before)return false;next=tried;return true;};
  // All of them at once, and if one was needed, one by one.
  if(told.length&&!without(told))for(const c of told)without([c]);
  return validateProject(next);
 }catch{return null;}
}

// ---- its inside ----
const swapIn=(project,inside)=>{const swap=c=>{if(!isBlock(c))return c;if(c.inside.id===inside.id)return argued(dressed(c,inside));const inner=c.inside.components.map(swap);return inner.some((q,i)=>q!==c.inside.components[i])?dressed(c,{...c.inside,components:inner}):c;},components=project.components.map(swap);return components.some((c,i)=>c!==project.components[i])?{...project,components}:project;};
const samePorts=(a,b)=>a.length===b.length&&a.every((p,i)=>p.name===b[i].name&&p.side===b[i].side);
/** What is joined to what on the drawing alone, by the name of each terminal: which blocks join them inside does not count. */
function joints(project){const top=topology(closed(idealWires(project))),out=new Map();for(const c of project.components)if(!drawing.has(c.type))top.cp[c.id].forEach((n,i)=>out.set(c.id+':'+(isBlock(c)?c.inside.ports[i].name:i),n===-1&&grounded(top)?'gnd':n));return out;}
/** Whether every terminal that there was is joined to the same as before, and those that are new to nothing. */
function follows(before,after){
 const now=joints(after),was=joints(before),of=new Map(),back=new Map();for(const [key,n]of was){const m=now.get(key);if(m===undefined)continue;if(of.has(n)&&of.get(n)!==m||back.has(m)&&back.get(m)!==n)return false;of.set(n,m);back.set(m,n);}
 const others=new Map();for(const [key,m]of now)if(!was.has(key)){if(back.has(m)||others.has(m))return false;others.set(m,key);}return true;
}
/** The same drawing with a block of other terminals in the place of one: its wires follow it, or they are drawn again. */
function regrown(project,c,inside){
 const next=argued(dressed(c,inside)),old=pins(c),now=pins(next),put=wires=>({...project,wires,components:project.components.map(q=>q.id===c.id?next:q)}),same=(a,b)=>a.x===b.x&&a.y===b.y;
 const pairs=c.inside.ports.flatMap((p,i)=>{const k=inside.ports.findIndex(q=>q.name===p.name);return k>=0&&!same(old[i],now[k])?[[old[i],now[k]]]:[];}),gone=c.inside.ports.flatMap((p,i)=>inside.ports.some(q=>q.name===p.name)?[]:[old[i]]);
 try{const wires=pairs.length?relocateWires(project.wires,pairs.map(p=>p[0]),pairs.map(p=>p[1]),{stationaryPins:[...project.components.filter(q=>q.id!==c.id).flatMap(q=>pins(q).filter(p=>p.key===undefined)),...old.filter(p=>!pairs.some(([a])=>a===p)&&!gone.includes(p))]}):project.wires,tried=put(wires);if(follows(project,tried))return tried;}catch{/* another way */}
 // Taken away and brought back to what each terminal was joined to.
 const top=topology(closed(idealWires(project))),place=inside.ports.map(p=>{
  const i=c.inside.ports.findIndex(q=>q.name===p.name);if(i<0)return null;const n=top.cp[c.id][i],far=project.components.filter(q=>q.id!==c.id&&q.type!=='note').flatMap(q=>pins(q).flatMap((_,k)=>top.cp[q.id][k]===n?[{q,k}]:[])),part=far.find(e=>!drawing.has(e.q.type));
  return n===-1&&grounded(top)?'GND':part?{component:part.q.id,terminal:part.k}:far.length?far[0].q.net:null;
 }),stay=removeParts(project,[c.ref]).project,back=made=>({...made,components:made.components.map(q=>isBlock(q)&&!stay.components.some(o=>o.id===q.id)?{...next,x:q.x,y:q.y,rotation:q.rotation,...(q.mirror?{mirror:true}:{})}:q)});
 const free=roomNear(stay,inside,c);for(const at of [[c.x,c.y],...free,null])try{const tried=back(addParts(stay,[{type:'block',inside,rotation:c.rotation,...(c.mirror?{mirror:true}:{}),...(at?{at}:{}),pins:place}]).project);if(follows(project,tried))return tried;}catch{/* another place */}
 // With no room for wires, the names join them.
 const all=boxOf(stay)||{x:0,y:0,w:0,h:0},[x,y]=free[0]||[snap(all.x+all.w+300),c.y];Object.assign(next,{x,y});let tried={...stay,components:[...stay.components,next]};inside.ports.forEach((p,k)=>{const net=place[k];if(!net)return;const name=net.component?'N_'+c.ref+'_'+p.name:net;if(net.component)tried=named(tried,tried.components.find(q=>q.id===net.component),net.terminal,name);const at=pins(next)[k];tried={...tried,components:[...tried.components,name==='GND'?makeComponent('ground',at.x,at.y+30,tried.components):{...makeComponent('netlabel',at.x,at.y-30,tried.components),net:name}]};});return tried;
}
const grown=new WeakMap();
/** The circuit where every block with that identity has that inside. What was wired to a terminal stays joined to it, wherever it goes. */
export function updateBlocks(project,inside){
 const changed=project.components.filter(c=>isBlock(c)&&c.inside.id===inside.id&&!samePorts(c.inside.ports,inside.ports));if(!changed.length)return swapIn(project,inside);
 // It only depends on the terminals: while the inside is edited, it is worked out once for each set of them.
 const key=inside.id+JSON.stringify(inside.ports),known=grown.get(project)||new Map();grown.set(project,known);let done=known.get(key);
 if(!done){done=recabled(project,changed.reduce((p,c)=>regrown(p,p.components.find(q=>q.id===c.id),inside),project));known.set(key,done);}return swapIn(done,inside);
}
/** A block without the values of the variables that its inside does not have any more. */
function argued(c){const known=new Set((c.inside.variables||[]).map(v=>ARGUMENT+v.name)),out={...c};for(const key of Object.keys(out))if(key.startsWith(ARGUMENT)&&!known.has(key)){delete out[key];}if(out.formulas){out.formulas={...out.formulas};for(const key of Object.keys(out.formulas))if(key.startsWith(ARGUMENT)&&!known.has(key))delete out.formulas[key];if(!Object.keys(out.formulas).length)delete out.formulas;}return out;}
/** The inside of a block as the circuit on screen. `host` remembers where it came from: the whole document is always the one outside. */
export function enterBlock(project,blockId){
 const c=project.components.find(q=>q.id===blockId);if(!isBlock(c))throw Error('Elegí un bloque.');const {components,wires,variables,name}=c.inside;
 return {version:1,id:project.id,name,description:c.inside.about||'',components:structuredClone(components),wires:structuredClone(wires),...(variables?{variables:structuredClone(variables)}:{}),...(project.simulation?{simulation:insideSettings(project.simulation)}:{}),host:{project,block:c.id,inside:c.inside.id}};
}
// The channels of the oscilloscope speak of the parts outside.
const insideSettings=settings=>{const out={...settings};for(const key of Object.keys(out))if(/^(?:channel|signal)[A-D]$/.test(key))delete out[key];return out;};
/** The inside that is on screen, as it goes into its block. */
export function insideNow(project){
 const was=project.host.project.components.find(c=>c.id===project.host.block)?.inside||{ports:[]},ports=portsOf(project.components,was.ports);
 return {id:project.host.inside,name:freeName(project.host.project,project.name.trim().slice(0,40)||was.name||'Bloque',project.host.inside),ports,components:project.components,wires:project.wires,...(project.variables?.length?{variables:project.variables}:{}),...(project.description?{about:project.description.slice(0,300)}:{})};
}
/** The circuit outside, with what was done inside in every block of the same kind. */
export function leaveBlock(project){return project.host?updateBlocks(project.host.project,insideNow(project)):project;}
/** The whole document, whatever is on screen. */
export function wholeOf(project){let p=project;while(p?.host)p=leaveBlock(p);return p;}
/** The way to the inside that is on screen: the blocks that it is in, from the outside. */
export function pathOf(project){const out=[];for(let p=project;p.host;p=p.host.project)out.unshift(p.host.block);return out;}
/** The names of the circuits that the one on screen is in, from the outside. */
export function trailOf(project){const out=[project.name];for(let p=project.host?.project;p;p=p.host?.project)out.unshift(p.name);return out;}
/** The inside of an inside cannot hold the block that it belongs to. */
export function holdsItself(project,inside){const own=new Set();for(let p=project;p.host;p=p.host.project)own.add(p.host.inside);const has=list=>list.some(c=>isBlock(c)&&(own.has(c.inside.id)||has(c.inside.components)));return own.has(inside.id)||has(inside.components);}
