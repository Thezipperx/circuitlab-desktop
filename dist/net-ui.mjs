import {topology} from './engine.mjs';
import {nodeAt} from './packed-series.mjs';
import {pins,pinKey as key} from './catalog.mjs';
import {terminalNames} from './terminals.mjs';
import {withFidelity} from './fidelity.mjs';
const on=(p,a,b)=>(a.x===b.x&&p.x===a.x&&p.y>=Math.min(a.y,b.y)&&p.y<=Math.max(a.y,b.y))||(a.y===b.y&&p.y===a.y&&p.x>=Math.min(a.x,b.x)&&p.x<=Math.max(a.x,b.x));
const views=new WeakMap();
// Two blocks with the same inside share the object: its number stands for all that it holds.
const insides=new WeakMap();let lastInside=0;const insideMark=c=>{if(!c.inside)return undefined;if(!insides.has(c.inside))insides.set(c.inside,++lastInside);return insides.get(c.inside);};
const geometrySignature=project=>JSON.stringify([project.components.map(c=>[c.id,c.type,c.x,c.y,c.rotation||0,c.ref,c.net||'',c.netPins,insideMark(c)]),project.wires.map(w=>[w.id,!!w.cable,w.points.map(p=>[p.x,p.y])])]);
function displayTopology(project){
 if(project.components.length)return topology(project);
 // The editor may contain only wires. An isolated, temporary reference lets the
 // engine build their real connectivity without inserting a component into the project.
 let x=0,y=0;for(const w of project.wires)for(const p of w.points){x=Math.max(x,p.x);y=Math.max(y,p.y);}
 const virtual={id:'__net_ui_reference__',type:'ground',ref:'REF',x:x+10,y:y+40,rotation:0};
 const top=topology({...project,components:[virtual]});top.cp=Object.fromEntries([]);top.reference={automatic:true,component:null,terminal:null};return top;
}
export function netView(project){
 if(!project||typeof project!=='object'||!Array.isArray(project.components)||!Array.isArray(project.wires))return null;
 const signature=geometrySignature(project),cached=views.get(project);if(cached?.signature===signature)return cached.view;
 let top;try{top=displayTopology(project);}catch{return null;}
 const wireNodes=new Map(project.wires.map(w=>[w.id,top.index(w.points[0])])),terminals=new Map(),candidates=new Map(),pinsAt=new Map(),horizontal=new Map(),vertical=new Map();
 const append=(map,k,value)=>{if(!map.has(k))map.set(k,[]);map.get(k).push(value);};
 for(const c of project.components)pins(c).forEach((p,i)=>{const entry={componentId:c.id,terminal:i,point:p,node:top.cp[c.id][i],drawn:!!c.art,label:!!c.art&&!c.art.tap};terminals.set(`${c.id}:${i}`,entry);if(p.key!==undefined){entry.connected=!!p.net;return;}candidates.set(key(p),p);append(pinsAt,key(p),entry);});
 for(const w of project.wires){for(const p of w.points)candidates.set(key(p),p);for(let i=1;i<w.points.length;i++){const a=w.points[i-1],b=w.points[i],segment={a,b,node:wireNodes.get(w.id),real:!!w.cable};if(a.y===b.y)append(horizontal,a.y,segment);else if(a.x===b.x)append(vertical,a.x,segment);}}
 const junctions=[];for(const p of candidates.values()){const incident=[...(horizontal.get(p.y)||[]),...(vertical.get(p.x)||[])].filter(({a,b})=>on(p,a,b)),localPins=pinsAt.get(key(p))||[],directions=new Set();for(const {a,b}of incident)for(const q of [a,b]){if(q.x<p.x)directions.add('L');if(q.x>p.x)directions.add('R');if(q.y<p.y)directions.add('U');if(q.y>p.y)directions.add('D');}
  for(const entry of localPins)entry.connected=localPins.length>1||incident.length>0;
  // Connected pins already draw the contact; corners and pure interior crossings have no dot.
  const solid=localPins.filter(e=>!e.label),branches=directions.size+(solid.length?1:0);if((!solid.length||solid.every(e=>e.drawn))&&branches>=3&&incident.every(s=>s.real||s.node===incident.find(q=>!q.real)?.node))junctions.push({...p});
 }
 const view={top,wireNodes,terminals,junctions};views.set(project,{signature,view});return view;
}
export function anchorNode(anchor,view){if(!view)return null;if(anchor.kind==='reference')return -1;if(anchor.kind==='wire')return view.wireNodes.get(anchor.wireId)??null;return view.terminals.get(`${anchor.componentId}:${anchor.terminal}`)?.node??null;}
export function netMembers(anchor,view){const node=anchorNode(anchor,view);return {node,wires:node===null?[]:[...view.wireNodes].filter(([,n])=>n===node).map(([id])=>id),terminals:node===null?[]:[...view.terminals].filter(([,p])=>p.node===node).map(([id])=>id)};}
export function signalMembers(signal,view){const positive=netMembers(signal.positive,view),negative=netMembers(signal.negative,view);return {positive,negative,wires:[...new Set([...positive.wires,...negative.wires])],terminals:[...new Set([...positive.terminals,...negative.terminals])]};}
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(id);
export function normalizeAnchor(anchor){if(!anchor||typeof anchor!=='object')throw Error('Punto de medición inválido');if(anchor.kind==='reference')return {kind:'reference'};if(anchor.kind==='wire'&&validId(anchor.wireId))return {kind:'wire',wireId:anchor.wireId};if(anchor.kind==='terminal'&&validId(anchor.componentId)&&Number.isInteger(anchor.terminal)&&anchor.terminal>=0&&anchor.terminal<1024)return {kind:'terminal',componentId:anchor.componentId,terminal:anchor.terminal};throw Error('Punto de medición inválido');}
export function normalizeSignal(signal){if(signal?.kind!=='voltage')throw Error('Señal inválida');return {kind:'voltage',positive:normalizeAnchor(signal.positive),negative:normalizeAnchor(signal.negative)};}
export function signalChoice(signal){return 'signal:'+JSON.stringify(normalizeSignal(signal));}
export function choiceSignal(choice){if(!choice.startsWith('signal:'))return null;return normalizeSignal(JSON.parse(choice.slice(7)));}
/** The voltages that a capture has to follow step by step, for whoever reads them as a bus: by terminals, which every way of calculating the
 * circuit knows. A line that has none stays out. */
export function linesToFollow(project,choices){
 const view=netView(project),at=node=>{for(const [id,nodes]of Object.entries(view.top.cp)){const i=nodes.indexOf(node);if(i>=0)return [id,i];}return undefined;};if(!view)return [];
 const end=anchor=>{const node=anchorNode(anchor,view);return node===null?undefined:anchor.kind==='terminal'?[anchor.componentId,anchor.terminal]:node<0?null:at(node);};
 return [...new Set(choices)].flatMap(key=>{const signal=key&&choiceSignal(key);if(!signal)return [];const a=end(signal.positive),b=end(signal.negative);return a===undefined||b===undefined?[]:[{key,at:a,from:b}];});
}
export function anchorLabel(anchor,project){if(anchor.kind==='reference')return project.components.some(c=>c.type==='ground')?'GND':'REF';if(anchor.kind==='wire'){const n=project.wires.findIndex(w=>w.id===anchor.wireId);return n<0?'Cable eliminado':'Cable '+(n+1);}const c=project.components.find(c=>c.id===anchor.componentId);return c?c.type==='netlabel'?c.net||c.ref:`${c.ref}.${pinLabel(c,anchor.terminal)}`:'Terminal eliminado';}
// The terminals of an integrated circuit or a board go by their names; those of a small part, by their numbers.
function pinLabel(c,i){const names=terminalNames(c);return names.length>3&&names[i]?names[i]:i+1;}
// A net with a name says enough on its own; a terminal also says what its voltage is taken from.
const namedNet=(anchor,project)=>anchor.kind==='terminal'&&project.components.some(c=>c.id===anchor.componentId&&c.type==='netlabel');
export function signalLabel(signal,project){const positive=anchorLabel(signal.positive,project);return signal.negative.kind==='reference'&&namedNet(signal.positive,project)?`V(${positive})`:`V(${positive}, ${anchorLabel(signal.negative,project)})`;}
function compatibleTopology(view,result){
 const expected=view.top,actual=result.topology;if(!actual||!Array.isArray(actual.nodes)||!actual.cp||actual.nodes.length!==expected.nodes.length)return false;
 const ids=Object.keys(expected.cp),covered=new Set();if(Object.keys(actual.cp).length!==ids.length)return false;
 for(const id of ids){if(!Object.hasOwn(actual.cp,id)||!Array.isArray(actual.cp[id])||actual.cp[id].length!==expected.cp[id].length)return false;for(let i=0;i<expected.cp[id].length;i++){const n=expected.cp[id][i];if(actual.cp[id][i]!==n)return false;if(n>=0)covered.add(n);}}
 // Terminal identities establish node indices even when their root coordinates moved.
 // Wire-only nodes have no terminal identity, so their root coordinates must still match.
 return expected.nodes.every((root,i)=>covered.has(i)||root===actual.nodes[i]);
}
const remapped=new WeakMap();
/** The nets of the inside of a block, in a result of the whole circuit: each one has the number of what its terminals are joined to. */
function insideView(drawn,result){
 const known=remapped.get(result.topology);if(known?.drawn===drawn)return known.view;
 const {cp}=result.topology,number=new Map();for(const [id,nodes]of Object.entries(drawn.top.cp))nodes.forEach((n,i)=>{const at=cp[id]?.[i];if(at!==undefined&&!number.has(n))number.set(n,at);});if(!drawn.top.reference?.automatic)number.set(-1,-1);
 const at=n=>n===undefined?undefined:number.get(n)??null,view={...drawn,top:{...drawn.top,nodes:result.topology.nodes,cp},wireNodes:new Map([...drawn.wireNodes].map(([id,n])=>[id,at(n)])),terminals:new Map([...drawn.terminals].map(([id,p])=>[id,{...p,node:at(p.node)}]))};
 remapped.set(result.topology,{drawn,view});return view;
}
/** The nets of the drawing with the numbers that they have in a result, or null when it is of another circuit. A simulation that
 * takes every wire as a real cable, or none, splits or joins nets that the drawing does not. */
export function resultView(project,result){
 const drawn=netView(project);if(!drawn||!result)return null;if(result.topology?.within!==undefined)return insideView(drawn,result);if(compatibleTopology(drawn,result))return drawn;
 const known=views.get(project),others=known.others??={};
 for(const cables of ['ideal','all']){const view=others[cables]??=netView(withFidelity(project,{cables}));if(view&&compatibleTopology(view,result))return view;}
 return null;
}
export function signalValues(signal,project,result,series=result?.series||[]){
 if(!result)return null;const view=resultView(project,result);if(!view)return null;
 const p=anchorNode(signal.positive,view),n=anchorNode(signal.negative,view);if(p===null||n===null)return null;
 const values=series.map(s=>nodeAt(s,p)-nodeAt(s,n));return values.every(Number.isFinite)?values:null;
}
