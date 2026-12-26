// A project may carry a board: the copper of the one that it was imported with from KiCad, or a whole one made with an
// earlier version. It stays out of the schematic and its undo history, and goes back into every file saved from that project.
const KEY='circuitlab-board',LOCAL_LIMIT=4e6;
export class StoredBoard{
 constructor({storage=globalThis.localStorage,warn=()=>{}}={}){this.boards=new Map();this.storage=storage;this.warn=warn;this.kept=undefined;}
 // Takes the board out of a project just loaded. Two copies of a project have the same id and may bring different
 // boards: the history puts back the one of the copy that it returns to.
 load(project){
  const board=project.pcb;
  delete project.pcb;
  if(board?.board||board?.copper)this.boards.set(project.id,board);else this.boards.delete(project.id);
  this.kept=undefined;
  this.keep(project.id);
 }
 of(id){return this.boards.get(id);}
 /** The copper of the board of a project, if it has one. */
 copper(id){return this.boards.get(id)?.copper||null;}
 put(id,board){if(board)this.boards.set(id,board);else this.boards.delete(id);this.kept=undefined;this.keep(id);}
 attach(project){const board=this.boards.get(project.id);return board?{...project,pcb:board}:project;}
 // The local copy that survives a closed window, next to the schematic's own.
 keep(id){
  if(this.kept===id)return;
  this.kept=id;
  const board=this.boards.get(id);
  try{
   if(!board){this.storage.removeItem(KEY);return;}
   const text=(board.board?.length||0)<LOCAL_LIMIT?JSON.stringify({id,...board}):'';
   this.storage.setItem(KEY,text&&text.length<LOCAL_LIMIT?text:JSON.stringify({id,tooLarge:true}));
  }catch{try{this.storage.setItem(KEY,JSON.stringify({id,tooLarge:true}));}catch{}}
 }
 restore(project){
  try{
   const saved=JSON.parse(this.storage.getItem(KEY)||'null');
   if(saved?.id!==project.id)return;
   if(typeof saved.board==='string'||saved.copper){const {id,...board}=saved;this.boards.set(id,board);this.kept=id;}
   else if(saved.tooLarge)this.warn('Este proyecto trae una placa que no entra en la copia local. Abrí su archivo original antes de guardar encima, para no perderla.');
  }catch{}
 }
}
