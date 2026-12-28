// The board of the project, seen from the window: what the thread that works with it answers, and how it is told.
import {flowOf} from './packed-series.mjs';
/** Asks the thread, which starts with the first question. Without threads, as in a test, the same answers come from here. */
export class BoardLink{
 constructor({createWorker=()=>new Worker('./board-worker.mjs',{type:'module'})}={}){this.createWorker=createWorker;this.waiting=new Map();this.next=1;this.sent=null;}
 /** `progress` hears how far a long answer is, from 0 to 1. */
 ask(kind,data={},{board=null,progress=null,transfer=[]}={}){
  if(!this.worker){this.worker=this.createWorker();this.sent=null;this.worker.onmessage=({data:{id,result,error,progress}})=>{const w=this.waiting.get(id);if(!w)return;if(progress!==undefined){w.progress?.(progress);return;}this.waiting.delete(id);if(error!==undefined)w.reject(Error(error));else w.resolve(result);};this.worker.onerror=e=>{e.preventDefault?.();this.close('No se pudo trabajar con la placa: '+(e.message||'el hilo se detuvo'));};}
  return new Promise((resolve,reject)=>{const id=this.next++;this.waiting.set(id,{resolve,reject,progress});this.worker.postMessage({id,kind,...data,...(board&&board!==this.sent?{board}:{})},transfer);if(board)this.sent=board;});
 }
 /** Reads a file of KiCad. With a project, its wires come with the measures of the tracks. */
 async read(file,project=null){
  // From here on the thread has another board: whoever asks about the one of before has to send it again.
  const asked=this.ask('read',{text:file.text,name:file.name||'',...(project?{project}:{})}),reading=this.sent={},answer=await asked;if(this.sent===reading)this.sent=answer.board;return answer;
 }
 /** Stops the thread; whoever was waiting hears why. */
 close(why='Se canceló.'){this.worker?.terminate();this.worker=null;this.sent=null;const list=[...this.waiting.values()];this.waiting.clear();for(const w of list)w.reject(Error(why));}
}
/** The board of the circuit that is open and what its last simulation does in it. The thread is told only what changed. */
export class BoardSession{
 /** Each one gives what there is now: the circuit, the copper of its board or null, which circuit it is among those that were opened, the
  * last result and the options to go on from it. */
 constructor({link,project,board,place=()=>project().id,result,options}){Object.assign(this,{link,project,board,place,result,options});this.known={};}
 forget(){this.known={};}
 /** What there is to know: `terminals` and `parts` on the board, and `capture` if the last simulation was in time. */
 async load(){
  const board=this.board();if(!board){this.known={};return this.known;}const project=this.project(),text=JSON.stringify(project.components.map(c=>[c.id,c.ref,c.partOf,c.type,c.value,c.shield,c.padList]));
  if(this.known.board!==board||this.known.text!==text){const known=this.known={board,text};known.linked=this.link.ask('links',{project},{board}).then(({terminals,parts})=>{Object.assign(known,{terminals,parts});});}
  // Whoever asks in the meantime waits for the same answer, and one that failed is asked for again.
  const {known}=this;try{await known.linked;}catch(error){if(this.known===known)this.known={};throw error;}
  if(this.known!==known)return this.load();
  const result=this.result(),rows=result?.mode==='transient'?result.series.filter(r=>!r.synthetic):null;if(!known.terminals)return known;
  if(!rows||rows.length<3||!known.terminals.length){known.capture=known.series=known.emission=null;return known;}if(known.series!==result.series){
   known.series=result.series;known.emission=null;known.captured=this.link.ask('capture',{times:Float64Array.from(rows,r=>r.time),flows:known.terminals.map(t=>flowOf(rows,t.id,t.terminal))},{board}).then(capture=>{if(known.series===result.series)known.capture=capture;});
  }
  try{await known.captured;}catch(error){if(known.series===result.series)known.series=null;throw error;}return known;
 }
 ask(kind,data){return this.link.ask(kind,data,{board:this.board()});}
 /** Reads another board for this circuit or, without a file, measures its wires again on the one that it has. That takes a while and
  * nobody has to wait: what was edited in the meantime is measured again, also when it was the board, and a circuit that took its
  * place is left alone. */
 async take(file=null,{here=this.place(),fast=0}={}){
  const drawn=()=>{const {components,wires}=this.project();return JSON.stringify([components,wires]);},still=()=>{if(this.place()!==here)throw Error('Se abrió otro circuito mientras tanto. No se cambió nada.');};still();
  let seen=drawn(),answer=file?await this.link.read(file,this.project()):{board:this.board(),...await this.link.ask('wires',{project:this.project(),fast},{board:this.board()})};still();
  while(answer.wires&&(seen!==drawn()||!file&&answer.board!==this.board())){
   const board=file?answer.board:this.board();if(!board)throw Error('El circuito ya no tiene una placa. No se cambió nada.');
   seen=drawn();answer={...answer,board,...await this.link.ask('wires',{project:this.project(),fast},{board})};still();
  }
  return answer;
 }
 /** What the board radiates next to a limit; it goes on from the last simulation. */
 async emission({limit='fcc',edge=5e-9,progress=null}={}){
  const known=await this.load();if(!known.capture)throw Error('Simulá el circuito en el tiempo para saber qué irradia.');const key=limit+' '+edge;if(known.emission?.key===key)return known.emission;
  const answer=await this.link.ask('emission',{project:this.project(),options:this.options(),limit,edge},{board:this.board(),progress});known.emission={...answer,key};return known.emission;
 }
}
const some=(list,limit=8)=>list.slice(0,limit).join(', ')+(list.length>limit?` y ${list.length-limit} más`:''),many=(n,one,more)=>n===1?one:`${n} ${more}`;
/** What a person has to know about the wires that took the measures of the tracks: a line for each subject. */
export function boardNotes(report){
 if(report.large)return ['La placa se guardó con el proyecto. Los cables no tomaron las medidas de sus pistas porque el circuito tiene más piezas de las que admite el simulador.'];
 const out=[report.wires?`${many(report.wires,'Un cable tomó','cables tomaron')} las medidas de sus pistas, en ${many(report.nets,'una red','redes')}.${report.error>.1?` En las redes de muchos pines, como las de alimentación, el dibujo no une los pines por el mismo camino que la placa: ahí la resistencia entre dos pines se aparta ${Math.round(100*report.error)} % en promedio.`:''}`:report.apart.length?'Ningún cable tomó medidas: en la placa no hay pistas entre sus pines.':'Ningún cable tomó medidas de la placa: sus pines no coinciden con los del esquema.'];
 if(report.cleared)out.push(`${many(report.cleared,'Un cable volvió','cables volvieron')} a ser ${report.cleared===1?'ideal':'ideales'}: la placa ya no tiene la pista que ${report.cleared===1?'le':'les'} daba su medida.`);
 if(report.kept?.length)out.push(`${report.kept.length===1?'El cable':'Los cables'} ${some(report.kept)} ${report.kept.length===1?'sigue':'siguen'} con la medida de pista que ${report.kept.length===1?'tenía':'tenían'}, porque esta placa no da otra. Si ya no vale, ${report.kept.length===1?'volvelo ideal':'volvelos ideales'} en Propiedades.`);
 if(report.apart.length)out.push(`En la placa ningún cobre une ${some(report.apart,4)}, que en el esquema son la misma red. En la simulación siguen unidos.`);
 if(report.strange.length)out.push(`En la placa están en otra red: ${some(report.strange)}. Puede ser de otra versión del esquema.`);
 if(report.missing.length)out.push(`No están en la placa: ${some(report.missing)}.`);
 return out;
}
