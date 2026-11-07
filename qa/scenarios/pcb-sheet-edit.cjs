// Works on an imported sheet with the mouse: select, drag, undo, tabs, printing.
const fs=require('node:fs');
const path=require('node:path');
module.exports=async({js,shot,click,drag,key,wait,size,mouse,printShot})=>{
 await size(1500,920);
 const base=process.env.QA_PROJECT;
 const read=f=>fs.existsSync(f)?fs.readFileSync(f,'utf8'):undefined;
 const sheets=[],seen=new Set();
 const visit=file=>{const k=path.resolve(file);if(seen.has(k))return;seen.add(k);const text=read(k);if(!text)return;sheets.push({name:path.basename(k),text});for(const m of text.matchAll(/\(property "Sheetfile" "([^"]+)"/g))visit(path.join(path.dirname(k),m[1]));};
 visit(base+'.kicad_sch');
 const bundle={name:path.basename(base),pro:read(base+'.kicad_pro'),pcb:read(base+'.kicad_pcb'),sheets};
 await js(`circuitlabPcb.importBundle(${JSON.stringify(bundle)}).catch(e=>{window.__error=String(e.stack||e);})`);
 await wait(2500);
 await js(`document.querySelector('[data-mode=schematic]').click()`);
 await wait(500);
 await js(`document.querySelector('[data-page-tab="2"]').click()`);
 await wait(400);
 const log={error:await js(`window.__error||null`)};
 const compAt=ref=>js(`(()=>{const g=[...document.querySelectorAll('#component-layer .component')].find(x=>x.getAttribute('aria-label').startsWith(${JSON.stringify(ref+' ')}));const r=g.querySelector('[data-component-hit]').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),w:r.width,h:r.height,id:g.dataset.id}})()`);
 const wires=`document.querySelectorAll('#wire-layer [data-wire]').length`;
 const p=await compAt('R14');
 log.target=p;
 await click(p.x,p.y);await wait(250);
 log.selected=await js(`document.querySelector('.component.selected')?.getAttribute('aria-label')`);
 log.inspector=await js(`document.getElementById('properties').innerText.slice(0,160)`);
 await shot('edit-1-selected');
 const before=await js(wires);
 const pos0=await compAt('R14');
 await drag(p.x,p.y,p.x+60,p.y+24);await wait(350);
 const pos1=await compAt('R14');
 log.moved=[Math.round(pos1.x-pos0.x),Math.round(pos1.y-pos0.y)];
 log.wires=[before,await js(wires)];
 await shot('edit-2-moved');
 await key('Control+z');await wait(250);
 await js(`document.getElementById('undo-btn').click()`);await wait(300);
 const pos2=await compAt('R14');
 log.undone=[Math.round(pos2.x-pos0.x),Math.round(pos2.y-pos0.y)];
 // Rotate an imported part.
 await click(pos2.x,pos2.y);await wait(150);
 await js(`document.getElementById('rotate-btn').click()`);await wait(250);
 await shot('edit-3-rotated');
 await js(`document.getElementById('undo-btn').click()`);await wait(250);
 // Double click on a sheet box of the cover opens that sheet.
 await js(`document.querySelector('[data-page-tab="0"]').click()`);await wait(300);
 const box=await js(`(()=>{const r=document.querySelector('[data-page-link="3"]').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
 await js(`document.querySelector('[data-page-link="3"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);await wait(300);
 log.opened=await js(`document.querySelector('.page-tabs [aria-selected=true]')?.textContent`);
 // All sheets.
 await js(`document.querySelector('[data-page-tab="-1"]').click()`);await wait(300);
 await shot('edit-4-all');
 // Dark theme.
 await js(`document.querySelector('[data-page-tab="4"]').click()`);await wait(300);
 await js(`document.documentElement.dataset.theme='dark'`);await wait(300);
 await shot('edit-5-dark');
 await js(`document.documentElement.dataset.theme='light'`);await wait(200);
 // Printing.
 await js(`(()=>{let s=document.getElementById('print-sheet');return !!s})()`);
 return log;
};
