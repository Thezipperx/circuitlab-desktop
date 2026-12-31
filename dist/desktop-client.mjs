// Keep file state independent from the circuit editor and the simulation worker.
export class DesktopSession {
 /** `project` is the circuit on screen and `board` the one of its board, which travels beside it; `document` gives both, as they go to a file. */
 constructor({api,project,document:fullDocument,board=()=>null,prepare,load,notify,status,backup,keep=()=>{},confirmReplace,actions={}}){
  Object.assign(this,{api,project,board,fullDocument:fullDocument||project,prepare,load,notify,status,backup,keep,confirmReplace,actions});
  // The file of a circuit and what it holds go together. Another circuit has a record of its own, so that whatever ends later still
  // knows whose file it was.
  this.record={file:null,baseline:this.mark()};this.handed=null;this.dirty=false;this.opening=false;this.busy=false;
  this.unsubscribe=api.onCommand(command=>this.command(command));
  this.update();api.signalReady();
 }
 get file(){return this.record.file;}
 get baseline(){return this.record.baseline;}
 serialize(){return JSON.stringify(this.project(),null,2);}
 /** What a file holds at this moment, to know later whether something changed. */
 mark(){return {text:this.serialize(),board:this.board()||null};}
 /** Whether there is nothing left to save. The same board, read again, is no change. */
 saved(){
  const {text,board}=this.baseline||{},now=this.board()||null;if(text!==this.serialize())return false;if(board===now||!board||!now)return board===now;
  if(this.compared?.[0]!==board||this.compared[1]!==now)this.compared=[board,now,JSON.stringify(board)===JSON.stringify(now)];return this.compared[2];
 }
 update(extra={}){this.api.setDocument({name:this.project().name,dirty:this.dirty,...extra});this.status(this.file?`${this.dirty?'Cambios sin guardar · ':'Guardado · '}${this.file.name}`:this.dirty?'Cambios sin guardar · copia local automática':'Copia local · guardá un archivo para compartir');}
 changed(){this.dirty=!this.saved();this.update();}
 editing(){this.dirty=true;this.update();}
 beforeReplace(){
  this.backup();
  if(!this.opening){this.record={file:null,baseline:null};this.dirty=true;this.update({resetPath:true});}
 }
 /** The history went back to a circuit that had its own file, or none: Save has to write there again, or ask. */
 resume(record){this.record=record||{file:null,baseline:null};this.dirty=!this.saved();this.update(this.file?.path?{path:this.file.path}:{resetPath:true});}
 /** The window failed and was opened again: the circuit is the one that was on screen, and its file too. */
 recover({name,file=null,dirty=true,set}){
  if(set==='aside'){this.notify(`«${name}» quedó guardado en Proyectos.`);return;}
  this.record={file,baseline:dirty?null:this.mark()};this.dirty=dirty;this.update(file?.path?{path:file.path}:{});if(set==='language')return;this.notify(`Se recuperó «${this.project().name}» con sus últimos cambios.`);
 }
 /** The whole document, for whoever writes the file by another way, and a ticket for `wrote`: what is edited in the meantime is not in the
  * file, and the circuit that takes its place has nothing to do with it. Only to look at the document, there is no need for this. */
 hand(){this.handed={ticket:(this.handed?.ticket||0)+1,record:this.record,mark:this.mark()};return {document:this.fullDocument(),ticket:this.handed.ticket};}
 /** A file has what was handed over with that ticket or, without one, the circuit on screen. Returns whether it is that of the one on screen. */
 wrote(file,ticket){
  const {record,mark}=ticket!==undefined&&this.handed?.ticket===ticket?this.handed:{record:this.record,mark:this.mark()};Object.assign(record,{file,baseline:mark});
  if(record!==this.record)return false;this.changed();return true;
 }
 async save(saveAs=false){
  if(this.busy)return false;
  this.busy=true;
  try{
   if(this.prepare()===false)return false;
   const {record}=this,{name}=this.project(),mark=this.mark(),content=JSON.stringify(this.fullDocument(),null,2);
   const result=await this.api.saveProject({content,suggestedName:name+'.circuitlab',saveAs});
   if(!result)return false;
   // Another circuit may have taken its place while it was being written: that one is still without its file, or with its own.
   Object.assign(record,{file:result,baseline:mark});this.keep(JSON.parse(content),result.name);if(record!==this.record){this.notify(`«${name}» se guardó en ${result.name}.`);return true;}
   // While it was being written the history may have gone to another circuit and come back, and with it the file that this one had: the
   // window has to be told again which is its own.
   this.dirty=!this.saved();this.update(result.path?{path:result.path}:{});this.notify('Proyecto guardado en '+result.name);return true;
  }catch(error){this.notify('No se pudo guardar: '+error.message);return false;}
  finally{this.busy=false;}
 }
 /** `given` opens the file that the system handed over, instead of asking for one. */
 async open(given=false){
  if(this.busy||!await this.confirmReplace(this.dirty))return false;
  this.busy=true;
  try{
   const file=await this.api.openProject(given);if(!file)return false;
   const next=JSON.parse(file.content);
   this.opening=true;
   try{this.load(next);}finally{this.opening=false;}
   this.record={file,baseline:this.mark()};this.dirty=false;this.update({path:file.path});
   this.notify('Proyecto abierto: '+file.name);return true;
  }catch(error){
   // The circuit on screen is still the one before: so is its file.
   this.update(this.file?.path?{path:this.file.path}:{resetPath:true});this.notify('No se pudo abrir: '+error.message);return false;
  }
  finally{this.busy=false;}
 }
 async export(content,suggestedName,type){
  try{const file=await this.api.exportFile({content,suggestedName,type});if(file)this.notify('Archivo exportado: '+file.name);return !!file;}
  catch(error){this.notify('No se pudo exportar: '+error.message);return false;}
 }
 async command(command){
  try{
   if(command==='save'||command==='save-as')return await this.save(command==='save-as');
   if(command==='save-and-close'){const saved=await this.save();this.api.setDocument({name:this.project().name,dirty:!saved||this.dirty,closeReady:true});return saved;}
   if(command==='open'||command==='open-given')return await this.open(command==='open-given');
   if(command==='new'&&!await this.confirmReplace(this.dirty))return;
   return await this.actions[command]?.();
  }catch(error){this.notify(error.message);}
 }
}
