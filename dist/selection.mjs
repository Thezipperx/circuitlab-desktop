// Pure operations on a set of selected components and wires. The editor owns the
// state; these functions only compute the next circuit, so they test without a DOM.
import {pins,makeComponent} from './catalog.mjs';
import {componentBounds} from './labels.mjs';
import {relocateWires,GRID} from './geometry.mjs';
import {segmentIndex,topology} from './engine.mjs';

const same=(a,b)=>a.x===b.x&&a.y===b.y;
const inside=(p,box)=>p.x>=box.x&&p.x<=box.x+box.w&&p.y>=box.y&&p.y<=box.y+box.h;
/** Whether a straight stretch of wire goes through a box, with its corners outside too. */
function crosses(a,b,box){
 let from=0,to=1;for(const [p,d,low,high]of [[a.x,b.x-a.x,box.x,box.x+box.w],[a.y,b.y-a.y,box.y,box.y+box.h]]){if(!d){if(p<low||p>high)return false;continue;}const one=(low-p)/d,two=(high-p)/d;from=Math.max(from,Math.min(one,two));to=Math.min(to,Math.max(one,two));}
 return from<=to;
}
export const normalizeBox=(a,b)=>({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)});

// A left-to-right drag selects what is fully inside; right-to-left selects what
// it touches. CAD users rely on this distinction.
export function itemsInBox(project,box,{crossing=false}={}){
 const hits=new Set();
 for(const c of project.components){
  const b=componentBounds(c),overlaps=b.x<box.x+box.w&&b.x+b.w>box.x&&b.y<box.y+box.h&&b.y+b.h>box.y,contained=b.x>=box.x&&b.y>=box.y&&b.x+b.w<=box.x+box.w&&b.y+b.h<=box.y+box.h;
  if(crossing?overlaps:contained)hits.add(c.id);
 }
 for(const w of project.wires)if(crossing?w.points.some((p,i)=>i>0&&crosses(w.points[i-1],p,box)):w.points.every(p=>inside(p,box)))hits.add(w.id);
 return hits;
}

const at=p=>p.x+','+p.y,placed=c=>pins(c).filter(p=>p.key===undefined);
/** The wires that go along with the parts of a selection: those that join them to each other, straight or through more wires, and
 * the selected ones that hang from nothing that stays. A wire that goes to something that stays is stretched instead.
 * One that was not selected and has more hanging from it than what moves stays where it is: that way less is drawn again.
 * With only wires selected, they are what moves. `all` is for a copy, where nothing is drawn again. */
export function rigidWires(project,ids,{all=false}={}){
 const members=project.components.filter(c=>ids.has(c.id));if(!members.length)return new Set(project.wires.filter(w=>ids.has(w.id)).map(w=>w.id));
 const held=new Set(members.flatMap(placed).map(at)),still=project.components.filter(c=>!ids.has(c.id)).flatMap(placed),kept=new Set(still.map(at)),index=segmentIndex(project.wires);
 // Which wires touch each other, and where.
 const near=new Map(project.wires.map(w=>[w,new Map()])),meet=(a,b,p)=>{if(a===b)return;for(const [one,other]of [[a,b],[b,a]]){const list=near.get(one);if(list.has(other))list.get(other).push(p);else list.set(other,[p]);}};
 for(const w of project.wires)for(const p of w.points)index.touching(p,s=>meet(w,s.wire,p));
 // Of all of them, those with an end that something that stays holds are left out, and then those that hung from them.
 const left=new Set(project.wires),supported=(w,end)=>{if(held.has(at(end)))return true;let others=false,along=false;index.touching(end,s=>{if(s.wire!==w){others=true;along||=left.has(s.wire);}});return along||!others&&!kept.has(at(end));};
 for(const queue=[...project.wires];queue.length;){const w=queue.pop();if(!left.has(w)||supported(w,w.points[0])&&supported(w,w.points.at(-1)))continue;left.delete(w);queue.push(...near.get(w).keys());}
 const on=new Map(),touch=(p,name)=>index.touching(p,s=>{if(left.has(s.wire)){if(!on.has(s.wire))on.set(s.wire,{held:new Set(),still:new Set()});on.get(s.wire)[name].add(at(p));}});
 for(const c of members)for(const p of placed(c))touch(p,'held');for(const p of still)touch(p,'still');
 const rigid=new Set(),seen=new Set();
 for(const first of left){
  if(seen.has(first))continue;seen.add(first);const piece=[first],moving=new Set(),staying=new Set();let chosen=false;
  for(const w of piece){chosen||=ids.has(w.id);for(const p of on.get(w)?.held||[])moving.add(p);for(const p of on.get(w)?.still||[])staying.add(p);for(const [other,points]of near.get(w)){if(left.has(other)){if(!seen.has(other)){seen.add(other);piece.push(other);}}else for(const p of points)staying.add(at(p));}}
  for(const p of moving)staying.delete(p);if(chosen||moving.size>1&&(all||staying.size<=moving.size))for(const w of piece)rigid.add(w.id);
 }
 return rigid;
}
/** Where what goes along touches what stays, besides its terminals: the connection has to follow it from there. */
function joints(project,ids,rigid){
 const held=new Set(project.components.filter(c=>ids.has(c.id)).flatMap(placed).map(at)),carried=project.wires.filter(w=>rigid.has(w.id)),others=project.wires.filter(w=>!rigid.has(w.id)),along=segmentIndex(carried),stay=segmentIndex(others),found=new Map();
 const look=(index,p)=>{let touched=false;index.touching(p,()=>{touched=true;});if(touched&&!held.has(at(p)))found.set(at(p),{x:p.x,y:p.y});};
 if(!carried.length)return [];for(const w of others)for(const p of w.points)look(along,p);for(const w of carried)for(const p of w.points)look(stay,p);for(const c of project.components)if(!ids.has(c.id))for(const p of placed(c))look(along,p);
 return [...found.values()];
}
/** The point of some wires that is closest to another one. */
function closest(wires,p){
 let best=null,far=Infinity;const fit=(v,a,b)=>Math.max(Math.min(a,b),Math.min(Math.max(a,b),v));
 for(const w of wires)for(let i=1;i<w.points.length;i++){const a=w.points[i-1],b=w.points[i],q={x:fit(p.x,a.x,b.x),y:fit(p.y,a.y,b.y)},d=Math.abs(q.x-p.x)+Math.abs(q.y-p.y);if(d<far){far=d;best=q;}}
 return best;
}
/** Where a joint goes when the wire under it moves: along that wire, so that what hangs from it stays straight if it can. */
function slide(p,old,moved,dx,dy){
 for(const w of old)for(let i=1;i<w.points.length;i++){const a=w.points[i-1],b=w.points[i];
  if(a.y===b.y&&p.y===a.y&&(p.x-a.x)*(p.x-b.x)<0)return closest(moved,{x:p.x,y:p.y+dy});
  if(a.x===b.x&&p.x===a.x&&(p.y-a.y)*(p.y-b.y)<0)return closest(moved,{x:p.x+dx,y:p.y});}
 return null;
}
/** Moves a selection as one thing: `part` says where each component goes and `turn` where each point does. What joined it to the rest
 * is drawn again, and `joint` says where on the wires that moved. */
function carry(project,ids,part,turn,joint=()=>null){
 const rigid=rigidWires(project,ids),members=project.components.filter(c=>ids.has(c.id)),points=joints(project,ids,rigid),components=project.components.map(c=>ids.has(c.id)?part(c):c);
 const old=project.wires.filter(w=>rigid.has(w.id)),carried=old.map(w=>({...w,points:w.points.map(turn)})),stationaryPins=components.filter(c=>!ids.has(c.id)).flatMap(pins);
 const attached=relocateWires(project.wires.filter(w=>!rigid.has(w.id)),[...members.flatMap(placed),...points],[...components.filter(c=>ids.has(c.id)).flatMap(placed),...points.map(p=>joint(p,old,carried)||turn(p))],{stationaryPins,obstacles:carried}),next={...project,components,wires:[...attached,...carried]};
 if(!keeps(project,next))throw Error('No hay espacio para conservar las conexiones. Mové la selección a una zona más despejada.');
 return next;
}
/** A path without the corners that are none, and without going and coming back. */
function tidyPath(points){
 const out=[];for(const p of points){out.push(p);for(let n=out.length;n>1&&same(out[n-1],out[n-2])||n>2&&(out[n-3].x===out[n-2].x&&out[n-2].x===out[n-1].x||out[n-3].y===out[n-2].y&&out[n-2].y===out[n-1].y);n=out.length)out.splice(same(out[n-1],out[n-2])?n-1:n-2,1);}
 return out;
}
/** Whether everything that was joined still is. */
function keeps(before,after){
 const nodes=project=>{try{return topology(project).cp;}catch{return {};}},was=nodes(before),is=nodes(after),there=new Map();
 for(const id of Object.keys(was))for(const [i,node]of was[id].entries()){const now=is[id]?.[i];if(!there.has(node))there.set(node,now);else if(there.get(node)!==now)return false;}
 return true;
}
/** Moves wires alone. What held their ends stays, so each one keeps them and takes the rest of its path along. */
function shiftWires(project,ids,dx,dy){
 const chosen=project.wires.filter(w=>ids.has(w.id)),others=project.wires.filter(w=>!ids.has(w.id)),index=segmentIndex(others),stationaryPins=project.components.flatMap(pins),kept=new Set(project.components.flatMap(placed).map(at)),turn=p=>({...p,x:p.x+dx,y:p.y+dy});
 if(!chosen.length)return project;const touched=(list,p)=>{let hit=false;list.touching(p,()=>{hit=true;});return hit;},free=new Set();
 // From an end that is held, first across the wire and then along it.
 const jog=(end,next)=>{const to=turn(end);if(!kept.has(at(end))&&!touched(index,end)){free.add(at(to));return [];}return [end,end.y===next.y?{x:end.x,y:to.y}:{x:to.x,y:end.y}];};
 const carried=chosen.map(w=>{const points=tidyPath([...jog(w.points[0],w.points[1]),...w.points.map(turn),...jog(w.points.at(-1),w.points.at(-2)).reverse()]);return points.length>1?{...w,points}:w;}),along=segmentIndex(carried);
 // What touches them along the way goes with them.
 const loose=joints(project,ids,ids).filter(p=>!touched(along,p)),attached=loose.length?relocateWires(others,loose,loose.map(p=>slide(p,chosen,carried,dx,dy)||closest(carried,turn(p))),{stationaryPins,obstacles:carried}):others,next={...project,wires:[...attached,...carried]};
 // A wire that is moved alone is not meant to join anything else, unless it is with an end that was loose.
 const top=topology(project),old=new Map(project.wires.map(w=>[w.id,w])),node=w=>top.index((old.get(w.id)||w).points[0]),stay=segmentIndex(attached),apart=(p,a,b)=>{if(a!==undefined&&b!==undefined&&a!==b&&!free.has(at(p)))throw Error('Ahí ese cable tocaría otra conexión.');};
 for(const w of carried)for(const p of w.points){stay.touching(p,s=>apart(p,node(w),node(s.wire)));along.touching(p,s=>apart(p,node(w),node(s.wire)));}
 for(const w of others)for(const p of w.points)along.touching(p,s=>apart(p,node(s.wire),node(w)));for(const c of project.components)for(const p of placed(c))along.touching(p,s=>apart(p,node(s.wire),top.index(p)));
 if(keeps(project,next))return next;
 // Two that met at a point that stays do not leave it together: one at a time, each one follows the other.
 if(chosen.length>1)return chosen.reduce((p,w)=>shiftWires(p,new Set([w.id]),dx,dy),project);
 throw Error('No hay espacio para conservar las conexiones de ese cable.');
}

export function translate(project,ids,dx,dy){
 if(!project.components.some(c=>ids.has(c.id)))return shiftWires(project,ids,dx,dy);
 return carry(project,ids,c=>({...c,x:c.x+dx,y:c.y+dy}),p=>({...p,x:p.x+dx,y:p.y+dy}),(p,old,moved)=>slide(p,old,moved,dx,dy));
}

// Rotates 90° around the centre of the selection, snapped to the grid.
export function rotateGroup(project,ids){
 const members=project.components.filter(c=>ids.has(c.id));
 if(!members.length)return project;
 const xs=members.map(c=>c.x),ys=members.map(c=>c.y),snap=v=>Math.round(v/GRID)*GRID,cx=snap((Math.min(...xs)+Math.max(...xs))/2),cy=snap((Math.min(...ys)+Math.max(...ys))/2);
 const turn=p=>({...p,x:cx-(p.y-cy),y:cy+(p.x-cx)});
 return carry(project,ids,c=>({...turn(c),rotation:((c.rotation||0)+90)%360}),turn);
}

export function removeItems(project,ids){
 return {...project,components:project.components.filter(c=>!ids.has(c.id)),wires:project.wires.filter(w=>!ids.has(w.id))};
}

export function copyItems(project,ids){
 const rigid=rigidWires(project,ids,{all:true});for(const w of project.wires)if(ids.has(w.id))rigid.add(w.id);
 return {components:structuredClone(project.components.filter(c=>ids.has(c.id))),wires:structuredClone(project.wires.filter(w=>rigid.has(w.id)))};
}

// Places a copy, with new identities and references, centred on `at` when given.
export function pasteItems(project,clip,at=null){
 const points=[...clip.components.map(c=>({x:c.x,y:c.y})),...clip.wires.flatMap(w=>w.points)];
 if(!points.length)return {project,ids:new Set()};
 const xs=points.map(p=>p.x),ys=points.map(p=>p.y),snap=v=>Math.round(v/GRID)*GRID;
 const dx=at?snap(at.x-(Math.min(...xs)+Math.max(...xs))/2):40,dy=at?snap(at.y-(Math.min(...ys)+Math.max(...ys))/2):40;
 const components=[...project.components],ids=new Set();
 for(const c of clip.components){
  const fresh=makeComponent(c.type,c.x+dx,c.y+dy,components),copy={...structuredClone(c),id:fresh.id,ref:fresh.ref,x:c.x+dx,y:c.y+dy};
  components.push(copy);ids.add(copy.id);
 }
 const wires=[...project.wires];
 for(const w of clip.wires){const id=crypto.randomUUID();wires.push({...structuredClone(w),id,points:w.points.map(p=>({x:p.x+dx,y:p.y+dy}))});ids.add(id);}
 return {project:{...project,components,wires},ids};
}

export const allItems=project=>new Set([...project.components.map(c=>c.id),...project.wires.map(w=>w.id)]);

// Reflects across the vertical axis through the selection. A reflection reverses
// the rotation direction, so each component also takes the opposite angle.
export function mirrorGroup(project,ids){
 const members=project.components.filter(c=>ids.has(c.id));
 if(!members.length)return project;
 const xs=members.map(c=>c.x),sum=Math.min(...xs)+Math.max(...xs),flip=p=>({...p,x:sum-p.x});
 return carry(project,ids,c=>({...flip(c),mirror:!c.mirror,rotation:(360-(c.rotation||0))%360}),flip);
}

// Moves each selected component to a shared edge or centre line.
export function alignItems(project,ids,mode){
 const members=project.components.filter(c=>ids.has(c.id));
 if(members.length<2)return project;
 const xs=members.map(c=>c.x),ys=members.map(c=>c.y),snap=v=>Math.round(v/GRID)*GRID;
 const target={left:Math.min(...xs),right:Math.max(...xs),center:snap((Math.min(...xs)+Math.max(...xs))/2),top:Math.min(...ys),bottom:Math.max(...ys),middle:snap((Math.min(...ys)+Math.max(...ys))/2)}[mode];
 const horizontal=['left','right','center'].includes(mode);
 let next=project;
 for(const c of members){const delta=target-(horizontal?c.x:c.y);if(delta)next=translate(next,new Set([c.id]),horizontal?delta:0,horizontal?0:delta);}
 return next;
}

// Equal spacing between the first and last selected component along one axis.
export function distributeItems(project,ids,axis='x'){
 const members=project.components.filter(c=>ids.has(c.id)).sort((a,b)=>a[axis]-b[axis]);
 if(members.length<3)return project;
 const first=members[0][axis],gap=(members.at(-1)[axis]-first)/(members.length-1);
 let next=project;
 members.forEach((c,i)=>{const delta=Math.round((first+gap*i-c[axis])/GRID)*GRID;if(delta)next=translate(next,new Set([c.id]),axis==='x'?delta:0,axis==='y'?delta:0);});
 return next;
}

// References in reading order, keeping each prefix.
export function renumber(project){
 const groups=new Map();
 for(const c of project.components){const prefix=/^[A-Za-z]+/.exec(c.ref)?.[0]||'X';if(!groups.has(prefix))groups.set(prefix,[]);groups.get(prefix).push(c);}
 const refs=new Map();
 for(const [prefix,list]of groups)[...list].sort((a,b)=>a.y-b.y||a.x-b.x).forEach((c,i)=>refs.set(c.id,prefix+(i+1)));
 return {...project,components:project.components.map(c=>({...c,ref:refs.get(c.id)}))};
}
