// Electrical rule check: mistakes a connectivity check cannot see. Each finding
// names the components involved so the interface can locate them.
import {topology,checkCircuit} from './engine.mjs';
import {idealWires} from './cables.mjs';
import {byType,pins} from './catalog.mjs';
import {withBlocks,outerId} from './blocks.mjs';

const idealSources=new Set(['dc','battery','ac','funcgen','pulse','clock','logic']);
const capacitive=new Set(['capacitor','electrolytic']);
const twoTerminal=new Set(['resistor','capacitor','electrolytic','inductor','diode','schottky','led','zener','fuse','lamp','ldr','thermistor']);

function dcNeighbours(project,top){
 // Nets joined by something that conducts direct current.
 const graph=new Map(),link=(a,b)=>{if(!graph.has(a))graph.set(a,new Set());if(!graph.has(b))graph.set(b,new Set());graph.get(a).add(b);graph.get(b).add(a);};
 for(const c of project.components){
  if(capacitive.has(c.type)||['ground','netlabel','probe','voltmeter','block'].includes(c.type))continue;
  const ns=top.cp[c.id];
  for(let i=1;i<ns.length;i++)link(ns[0],ns[i]);
 }
 return graph;
}
function reachable(graph,start){
 const seen=new Set([start]),pending=[start];
 while(pending.length){const node=pending.pop();for(const next of graph.get(node)||[])if(!seen.has(next)){seen.add(next);pending.push(next);}}
 return seen;
}

export function designReview(project,{automaticReference=true,readings=null}={}){
 const issues=checkCircuit(project).map(issue=>({...issue,components:componentFromMessage(issue.message,project)}));
 if(!project.components.length)return issues;
 let top;
 try{top=topology(idealWires(project),{automaticReference});}catch{return issues;}
 // The parts inside of a block are looked at like any other, and what is found there is shown on the block.
 project=withBlocks(project);const cs=project.components.filter(c=>c.type!=='block'),add=(level,message,...parts)=>issues.push({level,message,components:[...new Set(parts.map(c=>outerId(c.id)))]});

 for(const c of cs){
  const ns=top.cp[c.id];
  if(ns.length===2&&ns[0]===ns[1]&&(twoTerminal.has(c.type)||idealSources.has(c.type)))add(idealSources.has(c.type)?'error':'warning',c.ref+' tiene sus dos terminales en la misma red: está en cortocircuito.',c);
 }

 const sources=cs.filter(c=>idealSources.has(c.type));
 for(const led of cs.filter(c=>['led','diode','schottky'].includes(c.type))){
  const ns=top.cp[led.id],across=sources.find(s=>{const pair=top.cp[s.id];return (pair[0]===ns[0]&&pair[1]===ns[1])||(pair[0]===ns[1]&&pair[1]===ns[0]);});
  if(across)add('warning',led.ref+' está conectado directamente a '+across.ref+' sin resistencia que limite la corriente.',led,across);
 }
 for(const l of cs.filter(c=>c.type==='inductor')){
  const ns=top.cp[l.id],across=sources.find(s=>{const pair=top.cp[s.id];return (pair[0]===ns[0]&&pair[1]===ns[1])||(pair[0]===ns[1]&&pair[1]===ns[0]);});
  if(across)add('warning',l.ref+' queda en paralelo con '+across.ref+': en continua es un cortocircuito.',l,across);
 }

 const graph=dcNeighbours(project,top),grounded=reachable(graph,-1);
 const flagged=new Set();
 for(const c of cs){
  if(!capacitive.has(c.type))continue;
  for(const node of top.cp[c.id]){
   if(node<0||grounded.has(node)||flagged.has(node))continue;
   flagged.add(node);
   add('info','El nodo de '+c.ref+' no tiene camino de continua a la referencia: su tensión de reposo queda indefinida.',c);
  }
 }

 const counts=new Map();
 for(const c of cs)if(c.type==='netlabel'&&!c.within){const name=c.net||c.ref;counts.set(name,[...(counts.get(name)||[]),c]);}
 for(const [name,group]of counts)if(group.length===1&&!cs.some(c=>c.type!=='netlabel'&&top.cp[c.id].includes(top.cp[group[0].id][0])))add('warning','La etiqueta '+name+' no se conecta a nada.',group[0]);

 const symbolOnly=cs.filter(c=>byType[c.type]?.model==='symbol');
 if(symbolOnly.length)issues.sort((a,b)=>rank(a)-rank(b));

 if(readings)for(const c of cs){
  const r=readings[c.id];
  if(!r)continue;
  if(c.type==='electrolytic'&&r.voltage<-.5)add('warning',c.ref+' está polarizado al revés ('+r.voltage.toFixed(2)+' V).',c);
  if(c.type==='led'&&r.voltage<-.5)add('info',c.ref+' está en inversa y no enciende.',c);
 }
 return issues.sort((a,b)=>rank(a)-rank(b));
}
const rank=issue=>({error:0,warning:1,info:2})[issue.level]??3;

function componentFromMessage(message,project){
 const ref=/^(\S+?):/.exec(message)?.[1];
 const c=ref&&project.components.find(item=>item.ref===ref);
 return c?[c.id]:[];
}

export function issueFocus(project,ids){
 const points=project.components.filter(c=>ids.includes(c.id)).flatMap(c=>pins(c));
 if(!points.length)return null;
 const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
 return {x:(Math.min(...xs)+Math.max(...xs))/2,y:(Math.min(...ys)+Math.max(...ys))/2};
}
