// A project stored by an earlier version, with a part of many pins, must open at startup.
// Then the same for simulating a project of symbols with no model.
const fs=require('node:fs');
const path=require('node:path');
module.exports=async({js,wait,size,shot})=>{
 await size(1500,920);
 const old={version:1,id:'old-import',name:'mini_lab_fuente',description:'Importado de KiCad',wires:[],components:[{type:'kicadpart',id:'part1',ref:'U7',x:300,y:300,rotation:0,value:0,pinList:Array.from({length:43},(_,i)=>'P'+i),padList:Array.from({length:43},(_,i)=>String(i+1)),part:'Pico'},{type:'netlabel',id:'lab1',ref:'N1',x:100,y:100,rotation:0,value:0,net:'VCC'}]};
 await js(`localStorage.setItem('circuitlab-current',${JSON.stringify(JSON.stringify(old))});window.onbeforeunload=null;`);
 const url=await js(`location.href`);
 await js(`window.addEventListener('beforeunload',e=>e.stopImmediatePropagation(),true);localStorage.setItem('circuitlab-current',${JSON.stringify(JSON.stringify(old))});location.reload()`).catch(()=>{});
 await wait(2500);
 const start={url,counts:await js(`document.getElementById('counts')?.textContent`),name:await js(`document.getElementById('project-name')?.value`),pcb:await js(`typeof circuitlabPcb`)};
 await shot('reopen-old');
 const base=process.env.QA_PROJECT;
 const read=f=>fs.existsSync(f)?fs.readFileSync(f,'utf8'):undefined;
 const sheets=[],seen=new Set();
 const visit=file=>{const k=path.resolve(file);if(seen.has(k))return;seen.add(k);const text=read(k);if(!text)return;sheets.push({name:path.basename(k),text});for(const m of text.matchAll(/\(property "Sheetfile" "([^"]+)"/g))visit(path.join(path.dirname(k),m[1]));};
 visit(base+'.kicad_sch');
 const bundle={name:path.basename(base),pro:read(base+'.kicad_pro'),pcb:read(base+'.kicad_pcb'),sheets};
 await js(`circuitlabPcb.importBundle(${JSON.stringify(bundle)}).catch(e=>{window.__error=String(e.stack||e);})`);
 await wait(2500);
 await js(`document.querySelector('[data-mode=schematic]').click()`);
 await wait(400);
 const t=await js(`(()=>{window.__t=performance.now();document.getElementById('simulate-btn').click();return 1})()`);
 await wait(6000);
 const sim={status:await js(`document.getElementById('status-text')?.textContent`),toast:await js(`document.getElementById('toast')?.textContent`),log:await js(`document.querySelector('[data-pane=log],#log-list')?.innerText?.slice(0,300)||''`)};
 await shot('reopen-sim');
 // Reload with the imported project stored: it comes back with its sheets.
 await js(`window.dispatchEvent(new Event('beforeunload'));`);
 await wait(300);
 await js(`location.reload()`).catch(()=>{});
 await wait(2500);
 const again={counts:await js(`document.getElementById('counts')?.textContent`),tabs:await js(`document.querySelectorAll('[data-page-tab]').length`),saved:await js(`(localStorage.getItem('circuitlab-current')||'').length`)};
 await shot('reopen-again');
 return {start,sim,again,error:await js(`window.__error||null`)};
};
