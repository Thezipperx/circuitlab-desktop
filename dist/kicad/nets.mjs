// Which points of a KiCad schematic are one net. The rules are those of KiCad's own netlist, which is what a board is
// made from: a name joins what is in the same sheet, a global one joins every sheet, and a bus carries names, not copper.
export const key=(x,y)=>`${Math.round(x*100)},${Math.round(y*100)}`;
export const onSegment=(x,y,s)=>{
 const dx=s.bx-s.ax,dy=s.by-s.ay,l=dx*dx+dy*dy;
 if(!l)return false;
 const t=((x-s.ax)*dx+(y-s.ay)*dy)/l;
 return t>=-1e-6&&t<=1+1e-6&&Math.abs(s.ax+t*dx-x)<.005&&Math.abs(s.ay+t*dy-y)<.005;
};
export class Nets{
 constructor(){this.parent=new Map();}
 find(a){if(!this.parent.has(a)){this.parent.set(a,a);return a;}let r=a;while(this.parent.get(r)!==r)r=this.parent.get(r);while(this.parent.get(a)!==r){const n=this.parent.get(a);this.parent.set(a,r);a=n;}return r;}
 join(a,b){this.parent.set(this.find(a),this.find(b));}
}
// A few characters are written as a word between braces. What only changes how a name is drawn, as the braces of A_{1},
// is part of the name: that net is not A1.
const ESCAPES={slash:'/',backslash:'\\',lt:'<',gt:'>',colon:':',dblquote:'"',space:' ',tab:' ',return:'\n'};
export const netText=raw=>String(raw??'').replace(/\{(slash|backslash|lt|gt|colon|dblquote|space|tab|return)\}/g,(_,k)=>ESCAPES[k]);

// ---- Buses -------------------------------------------------------------------------
const FORMATTED='[~_^]\\{[^{}\\[\\]]*\\}',VECTOR=new RegExp(`^((?:[^{}\\[\\]\\s]|${FORMATTED})*)\\[(\\d+)\\.\\.(\\d+)\\]([-+PN]*)$`),GROUP=new RegExp(`^((?:[^{}\\[\\]\\s]|${FORMATTED})*?)(?<![~_^])\\{((?:[^{}]|[~_^]\\{[^{}]*\\})*)\\}$`);
/** The nets of a bus from its name, or null: {vector, members:[{name, own}]}. `aliases` gives names to lists of them. */
export function busOf(text,aliases=new Map()){
 const vector=VECTOR.exec(text);
 if(vector){
  // Always from the lowest to the highest, however it was written.
  const [a,b]=[Number(vector[2]),Number(vector[3])].sort((p,q)=>p-q);if(a===b||b-a>4096)return null;
  return {vector:true,members:Array.from({length:b-a+1},(_,k)=>{const name=vector[1]+(a+k)+vector[4];return {name,own:name};})};
 }
 const group=GROUP.exec(text);if(!group)return null;
 const members=group[2].split(/[\s,]+/).filter(Boolean).flatMap(m=>aliases.get(m)||[m]).flatMap(m=>busOf(m,aliases)?.members.map(x=>x.name)||[m]);
 return {vector:false,members:members.map(own=>({name:(group[1]?group[1]+'.':'')+own,own}))};
}
/** The lists of members that a project gives a name to. */
export function busAliases(sheets){
 const out=new Map();
 for(const {text}of sheets)for(const m of text.matchAll(/\(bus_alias\s+"([^"]*)"\s+\(members\s+([^)]*)\)/g))out.set(netText(m[1]),[...m[2].matchAll(/"([^"]*)"/g)].map(x=>netText(x[1])));
 return out;
}
/** Two names of one bus: a vector goes by position, and in a group each member is known by its name. */
function pairMembers(a,b,join){
 if(a.vector&&b.vector)return void a.members.forEach((m,i)=>{if(b.members[i])join(i,i);});
 const at=new Map(b.members.map((m,i)=>[m.own,i]));a.members.forEach((m,i)=>{if(at.has(m.own))join(i,at.get(m.own));});
}

// ---- One sheet ---------------------------------------------------------------------
/** The names of an instance of a sheet. `prefix` tells it from the others, also from other uses of the same file. */
export class SheetNames{
 constructor(nets,prefix,aliases){Object.assign(this,{nets,prefix,aliases});this.globals=new Set();this.labels=[];this.pins=[];}
 at(x,y){return this.prefix+key(x,y);}
 local(name){return this.prefix+'L:'+name;}
 global(name){this.globals.add(name);return 'G:'+name;}
 /** What goes out to the sheet above by a name: only the pin of its box that has the same one. */
 static port(prefix,name,member=''){return prefix+'H:'+name+'\u0000'+member;}
 label(kind,name,x,y){this.labels.push({kind,name,x,y});}
 pin(name,x,y,child){this.pins.push({name,x,y,child});}
 finish(wires,buses){
  const {nets,prefix}=this,touches=(p,list)=>list.some(s=>onSegment(p.x,p.y,s)),lines=new Nets(),point=(x,y)=>key(x,y);
  for(const s of buses)lines.join(point(s.ax,s.ay),point(s.bx,s.by));
  const onLines=p=>{lines.find(point(p.x,p.y));for(const s of buses)if(onSegment(p.x,p.y,s))lines.join(point(p.x,p.y),point(s.ax,s.ay));};
  for(const s of buses){onLines({x:s.ax,y:s.ay});onLines({x:s.bx,y:s.by});}
  const named=new Map(),known=(item,scope)=>{
   const bus=busOf(item.name,this.aliases);if(!bus||!touches(item,buses)&&touches(item,wires))return false;
   item.bus=true;onLines(item);item.busOf=bus;item.scope=scope;return true;
  };
  for(const l of this.labels){
   if(known(l,l.kind==='global_label'?name=>this.global(name):name=>this.local(name)))continue;
   nets.join(this.at(l.x,l.y),l.kind==='global_label'?this.global(l.name):this.local(l.name));
   if(l.kind==='hierarchical_label')nets.join(this.at(l.x,l.y),SheetNames.port(prefix,l.name));
  }
  for(const p of this.pins)if(!known(p,null))nets.join(this.at(p.x,p.y),SheetNames.port(p.child,p.name));
  // Everything that names one bus, together.
  for(const item of [...this.labels,...this.pins])if(item.bus){const g=lines.find(point(item.x,item.y));if(!named.has(g))named.set(g,[]);named.get(g).push(item);}
  for(const items of named.values()){
   const first=(a,b)=>b.busOf.members.length-a.busOf.members.length||(a.name<b.name?-1:a.name>b.name?1:0),labels=items.filter(i=>i.kind).sort(first),pins=items.filter(i=>!i.kind).sort(first);
   // With no label of its own, the bus goes by the name of the pin it leaves from.
   if(!labels.length)pins[0].scope=name=>this.local(name);
   const main=labels.find(l=>l.kind==='global_label')||labels[0]||pins[0],tag=(item,i)=>item.scope(item.busOf.members[i].name),port=(item,i)=>SheetNames.port(item.kind?prefix:item.child,item.name,item.busOf.vector?i:item.busOf.members[i].own);
   for(const item of items){
    if(item!==main)pairMembers(main.busOf,item.busOf,(i,j)=>{nets.join(tag(main,i),item.scope?tag(item,j):port(item,j));});
    if(item.kind==='hierarchical_label'||item===main&&!item.kind)item.busOf.members.forEach((_,i)=>nets.join(tag(item,i),port(item,i)));
    if(item.kind==='global_label')item.busOf.members.forEach((_,i)=>tag(item,i));
   }
  }
  // In a sheet, a label joins the global one, or the supply, that has its name.
  for(const name of this.globals)nets.join(this.local(name),'G:'+name);
 }
}

// ---- Files -------------------------------------------------------------------------
const tidyPath=text=>{const out=[];for(const part of text.split('/')){if(part==='.'||part==='')continue;if(part==='..'&&out.length&&out.at(-1)!=='..')out.pop();else out.push(part);}return (text.startsWith('/')?'/':'')+out.join('/');};
/** Finds the file of a sheet as KiCad does, from the folder of the one that names it. `files` has them from the main sheet. */
export function sheetFinder(names){
 const base=name=>name.split('/').pop().toLowerCase(),listed=names.map(name=>({name,path:tidyPath(name.replaceAll('\\','/'))}));
 return (from,wanted)=>{
  const text=wanted.replaceAll('\\','/'),own=text.replace(/^\$[{(]KIPRJMOD[)}]\//,''),folder=from.replaceAll('\\','/').split('/').slice(0,-1).join('/'),path=tidyPath(own!==text||/^([A-Za-z]:)?\//.test(text)||!folder?own:folder+'/'+own);
  const exact=listed.find(f=>f.path===path)||listed.find(f=>f.path.toLowerCase()===path.toLowerCase());if(exact)return {name:exact.name,path};
  // Sheets given without their folders are known by their name, as long as only one has it.
  const alike=listed.filter(f=>base(f.path)===base(path));return {name:alike.length===1&&!alike[0].path.includes('/')?alike[0].name:undefined,path,alike:alike.length};
 };
}
