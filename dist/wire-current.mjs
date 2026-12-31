import {pins,pinKey as key,gateTypes} from './catalog.mjs';
import {withCables} from './cables.mjs';
const on=(p,a,b)=>(a.x===b.x&&p.x===a.x&&p.y>=Math.min(a.y,b.y)&&p.y<=Math.max(a.y,b.y))||(a.y===b.y&&p.y===a.y&&p.x>=Math.min(a.x,b.x)&&p.x<=Math.max(a.x,b.x));
/** The wires of a drawing: what joins what, and in which order the currents add up. None of it depends on the
 * measurements, so it is worked out once.
 *
 * KCL on each physical wire tree. Parallel loops have indeterminate current with ideal wires and are reported
 * as unknown instead of inventing a split. With `aggregate`, coincident drawing segments represent one visible
 * route; true geometric loops remain unknown, and their attached branches can still be calculated by KCL. */
class WireGraph{
 constructor(drawn,aggregate){
  // The parts of a block are not on the drawing: what they take goes into its terminals. Its hidden labels say which of these are one net.
  const whole=withCables(drawn),project={...whole,components:whole.components.filter(c=>!c.within||c.type==='netlabel'||c.type==='ground')},points=new Map(),physical=new Set(),adj=new Map(),edges=[];let reference=null;
  this.terminals=project.components.map(c=>({id:c.id,implicit:gateTypes.includes(c.type)||['opamp','comparator'].includes(c.type),pins:pins(c).map(p=>{const k=key(p);if(k!=='reference:'&&p.key===undefined)points.set(k,p);return k;})}));
  for(const w of project.wires)for(const p of w.points)points.set(key(p),p);
  // Only points on the line of a segment can split it.
  const byX=new Map(),byY=new Map(),file=(map,at,p)=>{if(map.has(at))map.get(at).push(p);else map.set(at,[p]);};
  for(const p of points.values()){file(byX,p.x,p);file(byY,p.y,p);}
  const join=(x,y,edge)=>{edges.push(edge);for(const [u,v]of [[x,y],[y,x]]){if(!adj.has(u))adj.set(u,[]);adj.get(u).push({v,edge});}};
  for(const w of project.wires)for(let i=1;i<w.points.length;i++){const a=w.points[i-1],b=w.points[i],split=((a.x===b.x?byX.get(a.x):byY.get(a.y))||[]).filter(p=>on(p,a,b)).sort((p,q)=>a.x===b.x?p.y-q.y:p.x-q.x);
   for(let j=1;j<split.length;j++){const x=key(split[j-1]),y=key(split[j]);if(x===y)continue;const identity=x+';'+y;if(aggregate&&physical.has(identity))continue;physical.add(identity);join(x,y,{x,y,id:w.id,from:split[j-1],to:split[j]});}
  }
  // GND symbols share an ideal reference even when their drawn returns are apart.
  // Implicitly powered outputs exchange current with that same reference, rather
  // than with an unrelated input return. Virtual links are never visible cables.
  const linked=new Set(),link=(x,y)=>{if(typeof y==='string'){if(linked.has(x+';'+y))return;linked.add(x+';'+y);}join(x,y,{x,y,virtual:true});};
  const grounds=[...new Set(project.components.filter(c=>c.type==='ground').map(c=>key(pins(c)[0])))];
  const automatic=project.components.find(c=>['dc','battery','ac','pulse','clock','logic','funcgen'].includes(c.type))||project.components.find(c=>pins(c).length);
  const contacts=grounds.length?grounds:automatic?[key(pins(automatic)[automatic.type==='logic'?0:pins(automatic).length>1?1:0])]:[];
  if(contacts.length){reference=Symbol('reference');for(const x of new Set(contacts))link(x,reference);}
  // Labels with one name are one net, wherever they are drawn.
  const named=new Set(project.components.flatMap(c=>c.netPins?Object.values(c.netPins).filter(Boolean):[]));
  const labels=project.components.filter(c=>c.type==='netlabel').map(c=>[String(c.net||c.ref),key(pins(c)[0])]);
  if(named.has('GND')&&reference!==null&&grounds.length)link('net:GND',reference);
  for(const [name,point]of labels)if(named.has(name)||labels.some(([other,at])=>other===name&&at!==point))link(point,'net:'+name);
  // From here on, numbers: each point has its place in a list of currents.
  const place=new Map();for(const u of adj.keys())place.set(u,place.size);this.size=place.size;this.reference=reference===null?-1:place.get(reference);
  for(const t of this.terminals)t.places=t.pins.map(k=>k==='reference:'?-2:place.get(k)??-1);
  this.segments=edges.map((e,i)=>({...e,index:i})).filter(e=>!e.virtual).map(({id,from,to,index})=>({id,from,to,index}));this.edges=edges.length;
  // A real cable is a part of the calculation: its own current is known, whatever the shape of the circuit.
  this.ways=project.components.filter(c=>c.way).map(c=>({part:c.id,wire:c.wire,way:c.way}));
  this.steps=this.order(adj,place,new Map(edges.map((e,i)=>[e,i])));
 }
 // The currents add up from the ends of each tree to its root: from which point to which, and through which edge
 // if it is not part of a loop.
 order(adj,place,number){
  const discovered=new Map(),low=new Map(),steps=[];let time=0;
  for(const root of adj.keys()){
   if(discovered.has(root))continue;
   discovered.set(root,++time);low.set(root,time);
   const stack=[{u:root,index:0}];
   while(stack.length){
    const frame=stack.at(-1),{u,parent,parentEdge}=frame,neighbors=adj.get(u);
    if(frame.index<neighbors.length){
     const {v,edge}=neighbors[frame.index++];if(edge===parentEdge)continue;
     if(discovered.has(v)){low.set(u,Math.min(low.get(u),discovered.get(v)));continue;}
     discovered.set(v,++time);low.set(v,time);stack.push({u:v,parent:u,parentEdge:edge,index:0});
    }else{
     stack.pop();if(parent===undefined)continue;
     low.set(parent,Math.min(low.get(parent),low.get(u)));
     steps.push(place.get(u),place.get(parent),low.get(u)>discovered.get(parent)?number.get(parentEdge):-1,u===parentEdge.x?1:-1);
    }
   }
  }
  return Int32Array.from(steps);
 }
 flows(readings){
  const sums=new Float64Array(this.size),current=new Float64Array(this.edges).fill(NaN),{steps}=this;let returned=0;
  for(const {id,implicit,places}of this.terminals){
   const reading=Object.hasOwn(readings,id)?readings[id]:null,flows=reading?.terminalCurrents;
   for(let i=0;i<places.length;i++){const at=places[i],I=flows?.[i]||0;if(at>=0)sums[at]-=I;else if(at===-2)returned-=I;}
   returned-=Number.isFinite(reading?.referenceCurrent)?reading.referenceCurrent:implicit?-(flows||[]).reduce((sum,I)=>sum+I,0):0;
  }
  if(this.reference>=0)sums[this.reference]=returned;
  for(let k=0;k<steps.length;k+=4){const u=steps[k],edge=steps[k+2];sums[steps[k+1]]+=sums[u];if(edge>=0)current[edge]=steps[k+3]>0?sums[u]:-sums[u];}
  const flows=this.segments.map(({id,from,to,index})=>({id,from,to,current:Number.isNaN(current[index])?null:current[index]}));
  for(const {part,wire,way}of this.ways){const I=(Object.hasOwn(readings,part)&&readings[part]?.terminalCurrents?.[0])||0;for(let i=1;i<way.length;i++)flows.push({id:wire,from:way[i-1],to:way[i],current:I});}
  return flows;
 }
}
/** The graph of a drawing that will not change, for whoever asks for its currents several times. */
export const wireGraph=drawn=>new WireGraph(drawn,false);
const visualGraphs=new WeakMap();
export function wireFlows(drawn,readings={}, {aggregate=false}={}){
 if(!aggregate)return new WireGraph(drawn,false).flows(readings);
 const signature=JSON.stringify([withCables(drawn).components.map(c=>[c.id,c.type,c.x,c.y,c.rotation,c.mirror,c.net,c.netPins,c.within&&c.ends]),drawn.wires.map(w=>[w.id,w.points,!!w.cable])]);let known=visualGraphs.get(drawn);
 if(known?.signature!==signature)visualGraphs.set(drawn,known={signature,graph:new WireGraph(drawn,true)});
 return known.graph.flows(readings);
}
export function wireCurrents(project,readings,graph=wireGraph(project)){
 const output=Object.create(null);
 for(const {id,current}of graph.flows(readings)){
  if(current===null)output[id]=null;
  else if(output[id]!==null)output[id]=Math.max(output[id]||0,Math.abs(current));
 }
 return output;
}
