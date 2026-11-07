// Opens a KiCad project and photographs every sheet, large enough to read.
//   QA_PROJECT=<path without extension> QA_TAG=x electron qa/visual-driver.cjs qa/scenarios/pcb-sheets.cjs
const fs=require('node:fs');
const path=require('node:path');
module.exports=async({js,shot,wait,size})=>{
 await size(Number(process.env.QA_W)||1700,Number(process.env.QA_H)||1100);
 const base=process.env.QA_PROJECT,tag=process.env.QA_TAG||'sheet';
 const read=f=>fs.existsSync(f)?fs.readFileSync(f,'utf8'):undefined;
 const sheets=[],seen=new Set();
 const visit=file=>{
  const key=path.resolve(file);
  if(seen.has(key))return;
  seen.add(key);
  const text=read(key);
  if(!text)return;
  sheets.push({name:path.basename(key),text});
  for(const m of text.matchAll(/\(property "Sheetfile" "([^"]+)"/g))visit(path.join(path.dirname(key),m[1]));
 };
 visit(base+'.kicad_sch');
 const bundle={name:path.basename(base),pro:read(base+'.kicad_pro'),pcb:read(base+'.kicad_pcb'),sheets};
 await js(`window.__t=performance.now();circuitlabPcb.importBundle(${JSON.stringify(bundle)}).then(()=>{window.__done=performance.now()-window.__t;}).catch(e=>{window.__error=String(e.stack||e);})`);
 await wait(3000);
 await js(`document.querySelector('[data-mode=schematic]').click()`);
 await wait(800);
 // The instruments leave the canvas room to read the sheet.
 await js(`document.querySelector('button[aria-label="Minimizar osciloscopio"]')?.click()`);
 await js(`document.getElementById('library-toggle').click();document.getElementById('properties-toggle').click()`);
 await wait(500);
 const tabs=await js(`[...document.querySelectorAll('[data-page-tab]')].map(b=>b.dataset.pageTab)`);
 const info={error:await js(`window.__error||null`),ms:await js(`window.__done`),tabs};
 for(const t of tabs.filter(t=>t!=='-1')){
  await js(`document.querySelector('[data-page-tab="${t}"]').click()`);
  await wait(500);
  await shot(`${tag}-page${t}`);
 }
 info.problems=await js(`document.querySelector('[data-tab=problems] .badge,.dock-badge')?.textContent||null`);
 return info;
};
