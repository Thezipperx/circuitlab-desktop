// Real 3D models of a board: finds them on disk through the desktop shell, converts what
// must be converted and remembers the result, so a project opens fast the second time.
import {readGlb,readVrml} from './models-io.mjs';

// A new version drops what older readers left: meshes do not get better by themselves.
const DATABASE='circuitlab-models',VERSION=2,STORE='meshes';
function openStore(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(DATABASE,VERSION);
  request.onupgradeneeded=()=>{const db=request.result;if(db.objectStoreNames.contains(STORE))db.deleteObjectStore(STORE);db.createObjectStore(STORE);};
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 });
}
const ask=(db,mode,fn)=>new Promise((resolve,reject)=>{const t=db.transaction(STORE,mode),r=fn(t.objectStore(STORE));t.oncomplete=()=>resolve(r?.result);t.onerror=()=>reject(t.error);});
const stamp=hit=>`${hit.path}|${hit.size}|${hit.time}`;

export class ModelSource{
 static available(desktop){return !!desktop?.modelsLocate;}
 constructor(desktop){this.desktop=desktop;}
 async load(files){
  const {found,converter}=await this.desktop.modelsLocate(files),out=new Map();
  let db=null;
  try{db=await openStore();}catch{}
  const missing=[];
  for(const hit of found){
   let mesh=null;
   if(db)try{mesh=await ask(db,'readonly',s=>s.get(stamp(hit)));}catch{}
   if(mesh)out.set(hit.file,mesh);else missing.push(hit);
  }
  const keep=async(hit,mesh)=>{
   if(!mesh||!mesh.position.length)return;
   out.set(hit.file,mesh);
   if(db)try{await ask(db,'readwrite',s=>s.put(mesh,stamp(hit)));}catch{}
  };
  // VRML is read here; everything else goes through KiCad.
  const convert=[];
  for(const hit of missing){
   if(!/\.wrl$/i.test(hit.path)){convert.push(hit);continue;}
   try{await keep(hit,readVrml(new TextDecoder().decode(await this.desktop.modelRead(hit.file))));}catch{}
  }
  if(convert.length&&converter){
   const result=await this.desktop.modelsConvert(convert.map(h=>h.file));
   if(result){
    const meshes=readGlb(new Uint8Array(result.glb));
    for(const [i,file]of result.files.entries()){
     const hit=convert.find(h=>h.file===file);
     await keep(hit,meshes.get('M'+i));
    }
   }
  }
  db?.close();
  return out;
 }
}
