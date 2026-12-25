// Projects made with earlier versions may carry a board. It is not shown or edited here,
// but it belongs to the user: it stays out of the schematic and its undo history, and goes
// back into every file saved from that project.
const KEY='circuitlab-board',LOCAL_LIMIT=4e6;
export class StoredBoard{
 constructor({storage=globalThis.localStorage,warn=()=>{}}={}){this.boards=new Map();this.storage=storage;this.warn=warn;this.kept=undefined;}
 // Takes the board out of a project just loaded. Two copies of a project have the same id and may bring different
 // boards: the history puts back the one of the copy that it returns to.
 load(project){
  const board=project.pcb;
  delete project.pcb;
  if(board?.board)this.boards.set(project.id,board);else this.boards.delete(project.id);
  this.kept=undefined;
  this.keep(project.id);
 }
 of(id){return this.boards.get(id);}
 put(id,board){if(board)this.boards.set(id,board);else this.boards.delete(id);this.kept=undefined;this.keep(id);}
 attach(project){const board=this.boards.get(project.id);return board?{...project,pcb:board}:project;}
 // The local copy that survives a closed window, next to the schematic's own.
 keep(id){
  if(this.kept===id)return;
  this.kept=id;
  const board=this.boards.get(id);
  try{
   if(!board)this.storage.removeItem(KEY);
   else if(board.board.length<LOCAL_LIMIT)this.storage.setItem(KEY,JSON.stringify({id,...board}));
   else this.storage.setItem(KEY,JSON.stringify({id,tooLarge:true}));
  }catch{try{this.storage.setItem(KEY,JSON.stringify({id,tooLarge:true}));}catch{}}
 }
 restore(project){
  try{
   const saved=JSON.parse(this.storage.getItem(KEY)||'null');
   if(saved?.id!==project.id)return;
   if(typeof saved.board==='string'){const {id,...board}=saved;this.boards.set(id,board);this.kept=id;}
   else if(saved.tooLarge)this.warn('Este proyecto trae una placa que no entra en la copia local. Abrí su archivo original antes de guardar encima, para no perderla.');
  }catch{}
 }
}
