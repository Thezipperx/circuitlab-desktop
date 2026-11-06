// Keep file state independent from the circuit editor and the simulation worker.
export class DesktopSession {
 constructor({api,project,document:fullDocument,prepare,load,notify,status,backup,confirmReplace,actions={}}){
  Object.assign(this,{api,project,fullDocument:fullDocument||project,prepare,load,notify,status,backup,confirmReplace,actions});
  this.boardDirty=false;
  this.baseline=this.serialize();this.file=null;this.dirty=false;this.opening=false;this.busy=false;
  this.unsubscribe=api.onCommand(command=>this.command(command));
  this.update();api.signalReady();
 }
 serialize(){return JSON.stringify(this.project(),null,2);}
 update(extra={}){this.api.setDocument({name:this.project().name,dirty:this.dirty,...extra});this.status(this.file?`${this.dirty?'Cambios sin guardar · ':'Guardado · '}${this.file.name}`:this.dirty?'Cambios sin guardar · copia local automática':'Copia local · guardá un archivo para compartir');}
 changed(){this.dirty=this.boardDirty||this.serialize()!==this.baseline;this.update();}
 // The board is compared by its edits, not by serializing it on every change.
 boardEdited(){this.boardDirty=true;this.dirty=true;this.update();}
 editing(){this.dirty=true;this.update();}
 beforeReplace(){
  this.backup();
  if(!this.opening){this.file=null;this.baseline='';this.dirty=true;this.update({resetPath:true});}
 }
 async save(saveAs=false){
  if(this.busy)return false;
  this.busy=true;
  try{
   if(this.prepare()===false)return false;
   const light=this.serialize(),content=JSON.stringify(this.fullDocument(),null,2);
   const result=await this.api.saveProject({content,suggestedName:this.project().name+'.circuitlab',saveAs});
   if(!result)return false;
   this.file=result;this.baseline=light;this.boardDirty=false;this.changed();
   this.notify('Proyecto guardado en '+result.name);return true;
  }catch(error){this.notify('No se pudo guardar: '+error.message);return false;}
  finally{this.busy=false;}
 }
 async open(){
  if(this.busy||!await this.confirmReplace(this.dirty))return false;
  this.busy=true;
  try{
   const file=await this.api.openProject();if(!file)return false;
   const next=JSON.parse(file.content);
   this.opening=true;
   try{this.load(next);}finally{this.opening=false;}
   this.file=file;this.baseline=this.serialize();this.dirty=false;this.boardDirty=false;this.update();
   this.notify('Proyecto abierto: '+file.name);return true;
  }catch(error){this.notify('No se pudo abrir: '+error.message);return false;}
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
   if(command==='open')return await this.open();
   if(command==='new'&&!await this.confirmReplace(this.dirty))return;
   return await this.actions[command]?.();
  }catch(error){this.notify(error.message);}
 }
}
