// Keep file state independent from the circuit editor and the simulation worker.
export class DesktopSession {
 /** `project` is the circuit on screen and `board` the one of its board, which travels beside it; `document` gives both, as they go to a file. */
 constructor({api,project,document:fullDocument,board=()=>null,prepare,load,notify,status,backup,confirmReplace,actions={}}){
  Object.assign(this,{api,project,board,fullDocument:fullDocument||project,prepare,load,notify,status,backup,confirmReplace,actions});
  this.baseline=this.mark();this.file=null;this.dirty=false;this.opening=false;this.busy=false;
  this.unsubscribe=api.onCommand(command=>this.command(command));
  this.update();api.signalReady();
 }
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
  if(!this.opening){this.file=null;this.baseline=null;this.dirty=true;this.update({resetPath:true});}
 }
 /** The history went back to a circuit that had its own file, or none: Save has to write there again, or ask. */
 resume(file,baseline){this.file=file;this.baseline=baseline;this.dirty=!this.saved();this.update(file?.path?{path:file.path}:{resetPath:true});}
 /** The whole document, for whoever writes the file by another way: `wrote` says that it is done, and what was edited in the meantime is not in it. */
 hand(){this.handed=this.mark();return this.fullDocument();}
 wrote(file){this.file=file;this.baseline=this.handed||this.mark();this.handed=null;this.changed();}
 async save(saveAs=false){
  if(this.busy)return false;
  this.busy=true;
  try{
   if(this.prepare()===false)return false;
   const mark=this.mark(),content=JSON.stringify(this.fullDocument(),null,2);
   const result=await this.api.saveProject({content,suggestedName:this.project().name+'.circuitlab',saveAs});
   if(!result)return false;
   this.file=result;this.baseline=mark;this.changed();
   this.notify('Proyecto guardado en '+result.name);return true;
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
   this.file=file;this.baseline=this.mark();this.dirty=false;this.update();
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
