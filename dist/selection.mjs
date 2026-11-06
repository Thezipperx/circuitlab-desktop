// Pure operations on a set of selected components and wires. The editor owns the
// state; these functions only compute the next circuit, so they test without a DOM.
import {pins,makeComponent} from './catalog.mjs';
import {componentBounds} from './labels.mjs';
import {relocateWires,GRID} from './geometry.mjs';

const same=(a,b)=>a.x===b.x&&a.y===b.y;
const inside=(p,box)=>p.x>=box.x&&p.x<=box.x+box.w&&p.y>=box.y&&p.y<=box.y+box.h;
export const normalizeBox=(a,b)=>({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)});

// A left-to-right drag selects what is fully inside; right-to-left selects what
// it touches. CAD users rely on this distinction.
export function itemsInBox(project,box,{crossing=false}={}){
 const hits=new Set();
 for(const c of project.components){
  const b=componentBounds(c),overlaps=b.x<box.x+box.w&&b.x+b.w>box.x&&b.y<box.y+box.h&&b.y+b.h>box.y,contained=b.x>=box.x&&b.y>=box.y&&b.x+b.w<=box.x+box.w&&b.y+b.h<=box.y+box.h;
  if(crossing?overlaps:contained)hits.add(c.id);
 }
 for(const w of project.wires)if(crossing?w.points.some(p=>inside(p,box)):w.points.every(p=>inside(p,box)))hits.add(w.id);
 return hits;
}

// Wires between two selected components travel with them, even when unselected.
export function rigidWires(project,ids){
 const members=project.components.filter(c=>ids.has(c.id)),terminals=members.flatMap(pins),touches=p=>terminals.some(q=>same(p,q)),rigid=new Set();
 for(const w of project.wires)if(ids.has(w.id)||(touches(w.points[0])&&touches(w.points.at(-1))))rigid.add(w.id);
 return rigid;
}

export function translate(project,ids,dx,dy){
 const moved=new Set(project.components.filter(c=>ids.has(c.id)).map(c=>c.id)),rigid=rigidWires(project,ids);
 const before=project.components.filter(c=>moved.has(c.id)),oldPins=before.flatMap(pins);
 const components=project.components.map(c=>moved.has(c.id)?{...c,x:c.x+dx,y:c.y+dy}:c);
 const newPins=components.filter(c=>moved.has(c.id)).flatMap(pins),stationaryPins=components.filter(c=>!moved.has(c.id)).flatMap(pins);
 const carried=project.wires.filter(w=>rigid.has(w.id)).map(w=>({...w,points:w.points.map(p=>({x:p.x+dx,y:p.y+dy}))}));
 const others=project.wires.filter(w=>!rigid.has(w.id));
 const attached=relocateWires(others,oldPins,newPins,{stationaryPins});
 return {...project,components,wires:[...attached,...carried]};
}

// Rotates 90° around the centre of the selection, snapped to the grid.
export function rotateGroup(project,ids){
 const members=project.components.filter(c=>ids.has(c.id));
 if(!members.length)return project;
 const xs=members.map(c=>c.x),ys=members.map(c=>c.y),snap=v=>Math.round(v/GRID)*GRID,cx=snap((Math.min(...xs)+Math.max(...xs))/2),cy=snap((Math.min(...ys)+Math.max(...ys))/2);
 const turn=p=>({x:cx-(p.y-cy),y:cy+(p.x-cx)}),rigid=rigidWires(project,ids),oldPins=members.flatMap(pins);
 const components=project.components.map(c=>{if(!ids.has(c.id))return c;const q=turn(c);return {...c,x:q.x,y:q.y,rotation:((c.rotation||0)+90)%360};});
 const newPins=components.filter(c=>ids.has(c.id)).flatMap(pins),stationaryPins=components.filter(c=>!ids.has(c.id)).flatMap(pins);
 const carried=project.wires.filter(w=>rigid.has(w.id)).map(w=>({...w,points:w.points.map(turn)}));
 return {...project,components,wires:[...relocateWires(project.wires.filter(w=>!rigid.has(w.id)),oldPins,newPins,{stationaryPins}),...carried]};
}

export function removeItems(project,ids){
 return {...project,components:project.components.filter(c=>!ids.has(c.id)),wires:project.wires.filter(w=>!ids.has(w.id))};
}

export function copyItems(project,ids){
 const rigid=rigidWires(project,ids);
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
 const xs=members.map(c=>c.x),axis=(Math.min(...xs)+Math.max(...xs))/2,flip=p=>({...p,x:2*axis-p.x});
 const rigid=rigidWires(project,ids),oldPins=members.flatMap(pins);
 const components=project.components.map(c=>ids.has(c.id)?{...c,x:2*axis-c.x,mirror:!c.mirror,rotation:(360-(c.rotation||0))%360}:c);
 const newPins=components.filter(c=>ids.has(c.id)).flatMap(pins),stationaryPins=components.filter(c=>!ids.has(c.id)).flatMap(pins);
 const carried=project.wires.filter(w=>rigid.has(w.id)).map(w=>({...w,points:w.points.map(flip)}));
 return {...project,components,wires:[...relocateWires(project.wires.filter(w=>!rigid.has(w.id)),oldPins,newPins,{stationaryPins}),...carried]};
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
