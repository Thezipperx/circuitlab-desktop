// The inside of a block on screen while the whole circuit is calculated: what each part of the inside measured, under the identity that it
// has on the drawing that is being looked at.
import {pathOf} from './block-edits.mjs';
import {wireCurrents} from './wire-current.mjs';
const drawing=new Set(['ground','netlabel','note']);
/** A result of the whole document as one of the inside that is on screen. */
export function insideResult(result,project){
 const path=pathOf(project);if(!path.length||!result)return result;const own=path.join('/'),head=own+'/',away=id=>String(id).startsWith(head)?id.slice(head.length):'/'+id,mine=o=>Object.fromEntries(Object.entries(o||{}).flatMap(([id,v])=>id.startsWith(head)?[[id.slice(head.length),v]]:[]));
 const rows=result.series?.packed?{...result.series,ids:result.series.ids.map(away)}:result.series?.map(row=>({...row,readings:mine(row.readings)})),cp=mine(result.topology.cp),readings=mine(result.readings),block=result.readings[own],ports=project.host.project.components.find(c=>c.id===project.host.block)?.inside.ports||[];
 // What comes in through a terminal of the block comes out of its label, as from a source, and the wires of the inside carry it.
 const labels=new Map(),nodes=result.topology.cp[own]||[],told=new Set();for(const c of project.components){
  if(!drawing.has(c.type)||c.type==='note')continue;const k=c.type==='netlabel'&&c.port>0?ports.findIndex(p=>p.name===(c.net||c.ref)):-1,v=k>=0?block?.pinVoltages?.[k]??0:0,I=k>=0&&!told.has(k)?block?.terminalCurrents?.[k]??0:0;told.add(k);
  labels.set(c.id,k>=0?nodes[k]:undefined);readings[c.id]??={voltage:v,current:0,power:0,node:v,pinVoltages:[v],terminalCurrents:[-I]};
 }
 for(const [id,node]of labels)if(node!==undefined)cp[id]=[node];
 let currents={};try{currents=wireCurrents(project,readings);}catch{/* a drawing that cannot be followed has no currents */}
 return {...result,series:rows,readings,topology:{nodes:result.topology.nodes,cp,reference:result.topology.reference,within:own},wireEffects:Object.fromEntries(project.wires.map(w=>[w.id,{current:currents[w.id]??null,limit:w.maxCurrent||null,overloaded:!!w.maxCurrent&&(currents[w.id]??0)>w.maxCurrent}]))};
}
