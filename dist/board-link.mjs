// The board of the project, seen from the window: what the thread that works with it answers, and how it is told.
/** Asks the thread, which starts with the first question. Without threads, as in a test, the same answers come from here. */
export class BoardLink{
 constructor({createWorker=()=>new Worker('./board-worker.mjs',{type:'module'})}={}){this.createWorker=createWorker;this.waiting=new Map();this.next=1;this.sent=null;}
 /** `progress` hears how far a long answer is, from 0 to 1. */
 ask(kind,data={},{board=null,progress=null,transfer=[]}={}){
  if(!this.worker){this.worker=this.createWorker();this.sent=null;this.worker.onmessage=({data:{id,result,error,progress}})=>{const w=this.waiting.get(id);if(!w)return;if(progress!==undefined){w.progress?.(progress);return;}this.waiting.delete(id);if(error!==undefined)w.reject(Error(error));else w.resolve(result);};this.worker.onerror=e=>{e.preventDefault?.();this.close('No se pudo trabajar con la placa: '+(e.message||'el hilo se detuvo'));};}
  return new Promise((resolve,reject)=>{const id=this.next++;this.waiting.set(id,{resolve,reject,progress});this.worker.postMessage({id,kind,...data,...(board&&board!==this.sent?{board}:{})},transfer);if(board)this.sent=board;});
 }
 /** Reads a file of KiCad. With a project, its wires come with the measures of the tracks. */
 async read(file,project=null){const answer=await this.ask('read',{text:file.text,name:file.name||'',...(project?{project}:{})});this.sent=answer.board;return answer;}
 /** Stops the thread; whoever was waiting hears why. */
 close(why='Se canceló.'){this.worker?.terminate();this.worker=null;this.sent=null;const list=[...this.waiting.values()];this.waiting.clear();for(const w of list)w.reject(Error(why));}
}
const some=(list,limit=8)=>list.slice(0,limit).join(', ')+(list.length>limit?` y ${list.length-limit} más`:''),many=(n,one,more)=>n===1?one:`${n} ${more}`;
/** What a person has to know about the wires that took the measures of the tracks: a line for each subject. */
export function boardNotes(report){
 if(report.large)return ['La placa se guardó con el proyecto. Los cables no tomaron las medidas de sus pistas porque el circuito tiene más piezas de las que admite el simulador.'];
 const out=[report.wires?`${many(report.wires,'Un cable tomó','cables tomaron')} las medidas de sus pistas, en ${many(report.nets,'una red','redes')}.${report.error>.1?` En las redes de muchos pines, como las de alimentación, el dibujo no une los pines por el mismo camino que la placa: ahí la resistencia entre dos pines se aparta ${Math.round(100*report.error)} % en promedio.`:''}`:'Ningún cable tomó medidas de la placa: sus pines no coinciden con los del esquema.'];
 if(report.apart.length)out.push(`En la placa ningún cobre une ${some(report.apart,4)}, que en el esquema son la misma red. En la simulación siguen unidos.`);
 if(report.strange.length)out.push(`En la placa están en otra red: ${some(report.strange)}. Puede ser de otra versión del esquema.`);
 if(report.missing.length)out.push(`No están en la placa: ${some(report.missing)}.`);
 return out;
}
