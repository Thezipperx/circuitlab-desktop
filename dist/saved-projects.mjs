// The local copies of the projects. Each project keeps several, each one with its date: a copy never takes the place of another
// one that says something else. When there is no room left, the ones that go first are old copies of a project that has newer ones.
export const PROJECTS='circuitlab-projects',MOST=12;
const valid=p=>p&&typeof p.id==='string'&&typeof p.name==='string'&&Array.isArray(p.components)&&Array.isArray(p.wires);
export function readSavedProjects(storage){
 const raw=storage.getItem(PROJECTS);if(!raw)return [];
 let parsed;try{parsed=JSON.parse(raw);}catch{}
 const list=Array.isArray(parsed)?parsed.filter(valid):[];
 if(!Array.isArray(parsed)||list.length!==parsed.length){try{storage.setItem('circuitlab-projects-recovery',raw);}catch{}}
 return list;
}
/** Those that an earlier version left have no name of their own, and there was one for each project. */
export const copyKey=copy=>copy.copyId||copy.id;
const when=copy=>Date.parse(copy.savedAt)||0,newestFirst=(a,b)=>when(b)-when(a);
// What makes a copy another one. How the oscilloscope is set is not a reason to keep two.
const said=({copyId,savedAt,reason,file,boardIn,pcb,simulation,...circuit})=>JSON.stringify([circuit,simulation?.actions||[]]);
// The copies of a project with the same board keep it once, in the newest of them.
function unfold(list){const at=new Map(list.map(c=>[copyKey(c),c]));return list.map(({boardIn,...copy})=>{const pcb=boardIn===undefined?undefined:at.get(boardIn)?.pcb;return pcb?{...copy,pcb}:copy;});}
function fold(list){
 const holders=new Map();for(const copy of [...list].sort(newestFirst))if(copy.pcb){const text=JSON.stringify(copy.pcb),known=holders.get(copy.id)||[],same=known.find(k=>k.text===text);if(same)same.users.add(copy);else holders.set(copy.id,[...known,{text,key:copyKey(copy),users:new Set()}]);}
 return list.map(copy=>{const holder=(holders.get(copy.id)||[]).find(k=>k.users.has(copy));if(!holder)return copy;const {pcb,...rest}=copy;return {...rest,boardIn:holder.key};});
}
/** The projects, from the last one that was touched, each one with its copies from the newest. */
export function projectGroups(list){
 const groups=new Map();for(const copy of unfold(list))groups.set(copy.id,[...(groups.get(copy.id)||[]),copy]);
 return [...groups.values()].map(copies=>{copies.sort(newestFirst);return {id:copies[0].id,name:copies[0].name,copies};}).sort((a,b)=>newestFirst(a.copies[0],b.copies[0]));
}
// Of too many copies, the one that says the least goes: that with the least time between the one before it and the one after.
function thinned(list,id){
 for(;;){
  const copies=list.filter(c=>c.id===id).sort(newestFirst);if(copies.length<=MOST)return list;
  let least=null;for(let i=1;i<copies.length-1;i++){const gap=when(copies[i-1])-when(copies[i+1]);if(!least||gap<least.gap)least={gap,copy:copies[i]};}
  list=list.filter(c=>c!==least.copy);
 }
}
/** Writes the list, letting go of old copies if it does not fit. Returns how many. */
function write(storage,list){
 for(let gone=0;;){
  try{storage.setItem(PROJECTS,JSON.stringify(fold(list)));return gone;}catch(error){
   const newest=new Set(projectGroups(list).map(g=>copyKey(g.copies[0]))),old=list.filter(c=>!newest.has(copyKey(c))).sort((a,b)=>when(a)-when(b));if(!old.length)throw error;
   const out=new Set(old.slice(0,Math.ceil(old.length/4)));gone+=out.size;list=list.filter(c=>!out.has(c));
  }
 }
}
let turn=0;const newKey=now=>now.getTime().toString(36)+'-'+(turn++).toString(36)+Math.random().toString(36).slice(2,8);
/** Keeps a copy of a project: {gone, board}. `reason` is why: it was `saved`, another one took its `place`, or it was on screen
 * in a `crash`. `board` is false when the project had one and only the circuit fitted. */
export function keepCopy(storage,project,{reason='saved',file='',now=new Date()}={}){
 const list=unfold(readSavedProjects(storage)),text=said(project),same=list.filter(c=>c.id===project.id).sort(newestFirst).find(c=>said(c)===text);
 const copy={...project,copyId:same?copyKey(same):newKey(now),savedAt:now.toISOString(),reason:same?.reason==='saved'?'saved':reason,...(file||same?.file?{file:file||same.file}:{})};
 const next=thinned([...list.filter(c=>c!==same),copy],project.id);
 try{return {gone:write(storage,next),board:true};}catch(error){if(!copy.pcb)throw error;const {pcb,...light}=copy;return {gone:write(storage,next.map(c=>c===copy?light:c)),board:false};}
}
/** One of the copies, as a project that can be opened, or null. */
export function copyOf(storage,key){
 const copy=unfold(readSavedProjects(storage)).find(c=>copyKey(c)===key);if(!copy)return null;const {copyId,savedAt,reason,file,...project}=copy;return project;
}
/** Takes copies out and returns them whole, for whoever changes their mind. */
export function removeCopies(storage,keys){
 const list=unfold(readSavedProjects(storage)),out=list.filter(c=>keys.includes(copyKey(c)));storage.setItem(PROJECTS,JSON.stringify(fold(list.filter(c=>!out.includes(c)))));return out;
}
export function returnCopies(storage,copies){
 const list=unfold(readSavedProjects(storage)),had=new Set(list.map(copyKey));return write(storage,[...list,...copies.filter(c=>!had.has(copyKey(c)))]);
}
