// The printed plan of an imported project, through the command palette.
const fs=require('node:fs');
const path=require('node:path');
module.exports=async({js,wait,size,shot,key,pdf,printShot})=>{
 await size(1500,920);
 const base=process.env.QA_PROJECT;
 const read=f=>fs.existsSync(f)?fs.readFileSync(f,'utf8'):undefined;
 const sheets=[],seen=new Set();
 const visit=file=>{const k=path.resolve(file);if(seen.has(k))return;seen.add(k);const text=read(k);if(!text)return;sheets.push({name:path.basename(k),text});for(const m of text.matchAll(/\(property "Sheetfile" "([^"]+)"/g))visit(path.join(path.dirname(k),m[1]));};
 visit(base+'.kicad_sch');
 const bundle={name:path.basename(base),pcb:read(base+'.kicad_pcb'),sheets};
 await js(`window.print=()=>{window.__printed=true};circuitlabPcb.importBundle(${JSON.stringify(bundle)}).catch(e=>{window.__error=String(e.stack||e);})`);
 await wait(2500);
 await js(`document.querySelector('[data-mode=schematic]').click()`);
 await wait(500);
 await js(`document.getElementById('palette-btn').click()`);
 await wait(250);
 const input=await js(`(()=>{const i=document.querySelector('dialog[open] input,.palette input,[data-palette] input');if(!i)return null;i.focus();i.value='plano';i.dispatchEvent(new Event('input',{bubbles:true}));return i.className||i.id})()`);
 await wait(250);
 const clicked=await js(`(()=>{const b=[...document.querySelectorAll('dialog[open] button,.palette button')].find(x=>/plano en PDF/.test(x.textContent));b?.click();return b?.textContent||null})()`);
 await wait(800);
 const sheetCount=await js(`document.querySelectorAll('#print-sheet section').length`);
 await pdf('print-plan');
 await printShot('print-plan');
 return {input,clicked,sheetCount,printed:await js(`!!window.__printed`),error:await js(`window.__error||null`)};
};
