// Opens KiCad schematics, from the desktop dialog or from files chosen in a browser, with the board of the project if it has one.
import {boardNotes} from '../board-link.mjs';
export class KicadImport{
 /** `readBoard(file,project)` gives the copper of a board, and the wires of the project with the measures of its tracks. */
 constructor({desktop=null,toast,log=()=>{},load,readBoard=null}){Object.assign(this,{desktop,toast,log,load,readBoard});}
 async open(given=false){
  try{
   const bundle=this.desktop?.openKicad?await this.desktop.openKicad(given):await this.chooseFiles();
   if(bundle)await this.importBundle(bundle);
  }catch(error){this.toast('No se pudo abrir el esquema: '+error.message);}
 }
 chooseFiles(){
  return new Promise((resolve,reject)=>{
   const input=document.createElement('input');input.type='file';input.multiple=true;input.accept='.kicad_sch,.kicad_pcb';
   input.oncancel=()=>resolve(null);
   input.onchange=async()=>{
    try{
     const sheets=[];let board;
     for(const file of input.files)if(file.name.endsWith('.kicad_sch'))sheets.push({name:file.name,text:await file.text()});else if(file.name.endsWith('.kicad_pcb'))board={name:file.name,text:await file.text()};
     resolve(sheets.length?{sheets:rootFirst(sheets),...(board?{board}:{})}:null);
    }catch(error){reject(error);}
   };
   input.click();
  });
 }
 async importBundle(bundle){
  if(!bundle.sheets?.length)throw Error('Ese proyecto no tiene esquema (.kicad_sch).');
  const {importSchematic}=await import('./schematic.mjs');
  const name=bundle.name||bundle.sheets[0].name.replace(/\.[^.]+$/,''),{warnings=[],summary,...project}=importSchematic(bundle.sheets,name);
  let tracks='';
  if(bundle.board?.text&&this.readBoard){
   // Without its board the circuit opens all the same.
   try{
    const {board,wires,report}=await this.readBoard(bundle.board,project);project.pcb={copper:board};if(wires)project.wires=wires;
    summary.board={tracks:board.tracks.length,wires:report.wires||0};if(report.wires)tracks=` · ${report.wires===1?'un cable':report.wires+' cables'} con las medidas de su pista`;warnings.push(...boardNotes(report));
   }catch(error){warnings.push(`No se pudo leer la placa ${bundle.board.name||''}: ${error.message}`);}
  }
  this.load(project);
  for(const warning of warnings)this.log(warning,'warning');
  this.toast(`Esquema abierto: ${name} · ${summary.modelled} de ${summary.parts} partes con modelo${tracks}${warnings.length?` · ${warnings.length===1?'1 aviso':warnings.length+' avisos'} en el Registro`:''}`);
  return {...summary,...(warnings.length?{warnings}:{})};
 }
}
// Among files picked together the main sheet is the one no other sheet names.
export function rootFirst(sheets){
 const named=new Set(sheets.flatMap(s=>[...s.text.matchAll(/\(property "Sheet ?file" "([^"]+)"/g)].map(m=>m[1].split(/[\\/]/).pop())));
 const root=sheets.find(s=>!named.has(s.name))||sheets[0];
 return [root,...sheets.filter(s=>s!==root)];
}
