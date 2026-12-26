// Opens KiCad schematics, from the desktop dialog or from files chosen in a browser.
export class KicadImport{
 constructor({desktop=null,toast,log=()=>{},load}){Object.assign(this,{desktop,toast,log,load});}
 async open(given=false){
  try{
   const bundle=this.desktop?.openKicad?await this.desktop.openKicad(given):await this.chooseFiles();
   if(bundle)await this.importBundle(bundle);
  }catch(error){this.toast('No se pudo abrir el esquema: '+error.message);}
 }
 chooseFiles(){
  return new Promise((resolve,reject)=>{
   const input=document.createElement('input');input.type='file';input.multiple=true;input.accept='.kicad_sch';
   input.oncancel=()=>resolve(null);
   input.onchange=async()=>{
    try{
     const sheets=[];
     for(const file of input.files)if(file.name.endsWith('.kicad_sch'))sheets.push({name:file.name,text:await file.text()});
     resolve(sheets.length?{sheets:rootFirst(sheets)}:null);
    }catch(error){reject(error);}
   };
   input.click();
  });
 }
 async importBundle(bundle){
  if(!bundle.sheets?.length)throw Error('Ese proyecto no tiene esquema (.kicad_sch).');
  const {importSchematic}=await import('./schematic.mjs');
  const name=bundle.name||bundle.sheets[0].name.replace(/\.[^.]+$/,''),{warnings=[],summary,...project}=importSchematic(bundle.sheets,name);
  this.load(project);
  for(const warning of warnings)this.log(warning,'warning');
  this.toast(`Esquema abierto: ${name} · ${summary.modelled} de ${summary.parts} partes con modelo${warnings.length?` · ${warnings.length===1?'1 aviso':warnings.length+' avisos'} en el Registro`:''}`);
  return {...summary,...(warnings.length?{warnings}:{})};
 }
}
// Among files picked together the main sheet is the one no other sheet names.
export function rootFirst(sheets){
 const named=new Set(sheets.flatMap(s=>[...s.text.matchAll(/\(property "Sheet ?file" "([^"]+)"/g)].map(m=>m[1].split(/[\\/]/).pop())));
 const root=sheets.find(s=>!named.has(s.name))||sheets[0];
 return [root,...sheets.filter(s=>s!==root)];
}
