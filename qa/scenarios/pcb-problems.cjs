// What the design review says about an imported project.
const fs=require('node:fs');
const path=require('node:path');
module.exports=async({js,wait,size})=>{
 await size(1500,920);
 const base=process.env.QA_PROJECT;
 const read=f=>fs.existsSync(f)?fs.readFileSync(f,'utf8'):undefined;
 const sheets=[],seen=new Set();
 const visit=file=>{const key=path.resolve(file);if(seen.has(key))return;seen.add(key);const text=read(key);if(!text)return;sheets.push({name:path.basename(key),text});for(const m of text.matchAll(/\(property "Sheetfile" "([^"]+)"/g))visit(path.join(path.dirname(key),m[1]));};
 visit(base+'.kicad_sch');
 const bundle={name:path.basename(base),pro:read(base+'.kicad_pro'),pcb:read(base+'.kicad_pcb'),sheets};
 await js(`circuitlabPcb.importBundle(${JSON.stringify(bundle)}).catch(e=>{window.__error=String(e.stack||e);})`);
 await wait(2500);
 await js(`document.querySelector('[data-mode=schematic]').click()`);
 await wait(500);
 const tab=await js(`(()=>{const b=[...document.querySelectorAll('.instruments button,.instruments [role=tab]')].find(x=>/Problemas/.test(x.textContent));b?.click();return b?.textContent})()`);
 await wait(600);
 const text=await js(`document.querySelector('.instruments')?.innerText.slice(0,6000)`);
 // Time of a full render and of the channel lists.
 const timing=await js(`(()=>{const t=performance.now();document.getElementById('grid-btn').click();document.getElementById('grid-btn').click();return Math.round((performance.now()-t)/2);})()`);
 return {tab,timing,text};
};
