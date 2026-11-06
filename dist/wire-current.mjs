import {pins,gateTypes} from './catalog.mjs';
const key=p=>`${p.x},${p.y}`;
const visualGraphs=new WeakMap();
const on=(p,a,b)=>(a.x===b.x&&p.x===a.x&&p.y>=Math.min(a.y,b.y)&&p.y<=Math.max(a.y,b.y))||(a.y===b.y&&p.y===a.y&&p.x>=Math.min(a.x,b.x)&&p.x<=Math.max(a.x,b.x));
// KCL on each physical wire tree. Parallel loops have indeterminate current
// with ideal wires and are reported as unknown instead of inventing a split.
export function wireFlows(project,readings={}, {aggregate=false}={}){
 const points=new Map(),injection=new Map(),physical=new Set();let adj=new Map(),edges=[],reference=null,referenceInjection=0;
 for(const c of project.components){const reading=Object.hasOwn(readings,c.id)?readings[c.id]:null;
  pins(c).forEach((p,i)=>{const k=key(p);points.set(k,p);injection.set(k,(injection.get(k)||0)-(reading?.terminalCurrents?.[i]||0));});
  const implicit=gateTypes.includes(c.type)||['opamp','comparator'].includes(c.type),exchange=Number.isFinite(reading?.referenceCurrent)?reading.referenceCurrent:implicit?-(reading?.terminalCurrents||[]).reduce((sum,current)=>sum+current,0):0;referenceInjection-=exchange;
 }
 const signature=aggregate?JSON.stringify([project.components.map(c=>[c.id,c.type,c.x,c.y,c.rotation]),project.wires.map(w=>[w.id,w.points])]):null,cached=aggregate?visualGraphs.get(project):null;
 if(cached?.signature===signature){adj=cached.adj;edges=cached.edges;reference=cached.reference;for(const edge of edges)edge.current=null;}
 else{
 for(const w of project.wires)for(const p of w.points)points.set(key(p),p);
 for(const w of project.wires)for(let i=1;i<w.points.length;i++){const a=w.points[i-1],b=w.points[i],split=[...points.values()].filter(p=>on(p,a,b)).sort((p,q)=>a.x===b.x?p.y-q.y:p.x-q.x);
  for(let j=1;j<split.length;j++){const x=key(split[j-1]),y=key(split[j]);if(x===y)continue;const identity=x+';'+y;if(aggregate&&physical.has(identity))continue;physical.add(identity);const edge={x,y,id:w.id,from:split[j-1],to:split[j],current:null};edges.push(edge);for(const [u,v]of [[x,y],[y,x]]){if(!adj.has(u))adj.set(u,[]);adj.get(u).push({v,edge});}}
 }
 // GND symbols share an ideal reference even when their drawn returns are apart.
 // Implicitly powered outputs exchange current with that same reference, rather
 // than with an unrelated input return. Virtual links are never visible cables.
 const grounds=[...new Set(project.components.filter(c=>c.type==='ground').map(c=>key(pins(c)[0])))];
 const automatic=project.components.find(c=>['dc','battery','ac','pulse','clock','logic','funcgen'].includes(c.type))||project.components.find(c=>pins(c).length);
 const contacts=grounds.length?grounds:automatic?[key(pins(automatic)[automatic.type==='logic'?0:pins(automatic).length>1?1:0])]:[];
 if(contacts.length){reference=Symbol('reference');for(const x of contacts){const edge={x,y:reference,virtual:true,current:null};edges.push(edge);for(const [u,v]of [[x,reference],[reference,x]]){if(!adj.has(u))adj.set(u,[]);adj.get(u).push({v,edge});}}}
 if(aggregate)visualGraphs.set(project,{signature,adj,edges,reference});
 }
 if(reference!==null)injection.set(reference,referenceInjection);
 aggregateCurrents(adj,injection);
 return edges.filter(e=>!e.virtual).map(({id,from,to,current})=>({id,from,to,current}));
}
// Coincident drawing segments represent one visible route. True geometric loops
// remain unknown; their attached branches can still be calculated by KCL.
function aggregateCurrents(adj,injection){
 const discovered=new Map(),low=new Map(),sums=new Map();let time=0;
 for(const root of adj.keys()){
  if(discovered.has(root))continue;
  discovered.set(root,++time);low.set(root,time);sums.set(root,injection.get(root)||0);
  const stack=[{u:root,index:0}];
  while(stack.length){
   const frame=stack.at(-1),{u,parent,parentEdge}=frame,neighbors=adj.get(u);
   if(frame.index<neighbors.length){
    const {v,edge}=neighbors[frame.index++];if(edge===parentEdge)continue;
    if(discovered.has(v)){low.set(u,Math.min(low.get(u),discovered.get(v)));continue;}
    discovered.set(v,++time);low.set(v,time);sums.set(v,injection.get(v)||0);stack.push({u:v,parent:u,parentEdge:edge,index:0});
   }else{
    stack.pop();if(parent===undefined)continue;
    sums.set(parent,sums.get(parent)+sums.get(u));low.set(parent,Math.min(low.get(parent),low.get(u)));
    if(low.get(u)>discovered.get(parent))parentEdge.current=u===parentEdge.x?sums.get(u):-sums.get(u);
   }
  }
 }
}
export function wireCurrents(project,readings){
 const output=Object.create(null);
 for(const {id,current}of wireFlows(project,readings)){
  if(current===null)output[id]=null;
  else if(output[id]!==null)output[id]=Math.max(output[id]||0,Math.abs(current));
 }
 return output;
}
