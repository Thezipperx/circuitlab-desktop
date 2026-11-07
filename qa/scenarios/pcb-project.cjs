// Opens a KiCad project from disk exactly as Archivo → Abrir proyecto KiCad does.
//   QA_PROJECT=<path without extension> electron qa/visual-driver.cjs qa/scenarios/pcb-project.cjs
const fs=require('node:fs');
const path=require('node:path');
module.exports=async({js,shot,wait,size})=>{
 await size(1500,920);
 const base=process.env.QA_PROJECT,tag=process.env.QA_TAG||'proj';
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
 await wait(3500);
 const info=await js(`(()=>{const p=circuitlabPcb,b=p.board;const fills=b?b.zones.filter(z=>z.raw.some(n=>Array.isArray(n)&&n[0]==='filled_polygon')).length:0;return {error:window.__error,ms:window.__done,mode:document.body.dataset.mode,layers:b?.layers.map(l=>l.name).filter(n=>n.endsWith('.Cu')),parts:b?.footprints.length,tracks:b?.tracks.length,zones:b?.zones.length,filled:fills,open:p.editor.links?.open,visible:[...p.view.visible].join(' '),scale:p.view.view.scale,stats:document.querySelector('.pcb-stats')?.innerText?.replace(/\\n/g,' | ')}})()`);
 await shot(tag+'-1-pcb');
 await js(`document.querySelector('[data-mode="3d"]').click()`);
 await wait(4000);
 await shot(tag+'-2-3d');
 await js(`document.querySelector('[data-mode=schematic]').click()`);
 await wait(1500);
 await shot(tag+'-3-schematic');
 const sch=await js(`(()=>{const c=document.querySelectorAll('#component-layer .component').length;return {components:c,counts:document.getElementById('counts').textContent}})()`);
 return {info,sch,sheets:sheets.map(s=>s.name)};
};
