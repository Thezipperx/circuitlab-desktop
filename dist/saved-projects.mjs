export function readSavedProjects(storage){
 const raw=storage.getItem('circuitlab-projects');if(!raw)return [];
 let parsed;try{parsed=JSON.parse(raw);}catch{}
 const valid=p=>p&&typeof p.id==='string'&&typeof p.name==='string'&&Array.isArray(p.components)&&Array.isArray(p.wires);
 const list=Array.isArray(parsed)?parsed.filter(valid):[];
 if(!Array.isArray(parsed)||list.length!==parsed.length){try{storage.setItem('circuitlab-projects-recovery',raw);}catch{}}
 return list;
}
