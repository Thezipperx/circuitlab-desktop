// Clicks the real buttons of both bars in every view.
module.exports=async({js,click,key,wait,size,shot,mouse})=>{
 await size(1500,920);
 const at=selector=>js(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),w:r.width}})()`);
 const press=async selector=>{const p=await at(selector);await click(p.x,p.y);await wait(120);};
 const log={};
 // Schematic tools.
 await press('[data-tool=wire]');
 log.wire=await js(`document.querySelector('.tool.active')?.dataset.tool`);
 await press('[data-tool=measure]');
 log.measure=await js(`document.querySelector('.tool.active')?.dataset.tool`);
 await press('[data-tool=pan]');
 log.pan=await js(`document.querySelector('.tool.active')?.dataset.tool`);
 await key('v');await wait(80);
 log.select=await js(`document.querySelector('.tool.active')?.dataset.tool`);
 const before=await js(`document.querySelectorAll('#component-layer .component').length`);
 await press('[data-place=netlabel]');
 const canvas=await at('#schematic');
 mouse('mouseMove',canvas.x+250,canvas.y-160);await wait(100);
 await click(canvas.x+250,canvas.y-160);await wait(200);
 await key('Escape');await wait(100);
 log.placed=[before,await js(`document.querySelectorAll('#component-layer .component').length`)];
 await press('#undo-btn');
 log.undone=await js(`document.querySelectorAll('#component-layer .component').length`);
 await press('#library-toggle');await wait(300);
 log.libraryClosed=await js(`document.querySelector('.library').getBoundingClientRect().width`);
 log.canvasLeft=await js(`document.querySelector('.canvas-wrap').getBoundingClientRect().left`);
 await press('#library-toggle');await wait(300);
 // Board.
 await js(`document.querySelector('[data-mode=pcb]').click()`);await wait(300);
 await js(`document.querySelector('[data-new-do=schematic]').click()`);await wait(600);
 for(const tool of ['route','via','zone','keepout','line','rect','circle','text','measure','select']){
  await press(`[data-pcb-tool=${tool}]`);
  log['pcb-'+tool]=await js(`circuitlabPcb.editor.tool+':'+document.querySelector('.rail-pcb [aria-pressed=true]')?.dataset.pcbTool`);
 }
 await press('[data-pcb-do=parts]');await wait(300);
 log.parts=await js(`[!document.querySelector('[data-body=parts]').hidden,document.activeElement.matches('[data-part-search]')]`);
 await js(`document.querySelector('.pcb-side [data-side=layers]').click()`);
 const zoom=await js(`circuitlabPcb.view.view.scale`);
 await press('[data-pcb-do=zoom-in]');
 log.zoom=[zoom,await js(`circuitlabPcb.view.view.scale`)];
 await press('[data-pcb-do=fit]');
 await press('#properties-toggle');await wait(300);
 log.properties=await js(`document.querySelector('.inspector').getBoundingClientRect().width`);
 await press('#properties-toggle');await wait(300);
 // 3D.
 await js(`document.querySelector('[data-mode="3d"]').click()`);await wait(900);
 for(const view of ['top','bottom','iso']){
  await press(`[data-view3d=${view}]`);
  log['view-'+view]=await js(`circuitlabPcb.view3d.angle.pitch`);
 }
 await shot('ui-3d-iso');
 await js(`(()=>{const s=document.querySelector('[data-view3d-mask]');s.value='Azul';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait(500);
 log.mask=await js(`circuitlabPcb.view3d.mask`);
 await press('[data-view3d-parts]');
 log.partsShown=await js(`circuitlabPcb.view3d.parts`);
 await shot('ui-3d-blue');
 return log;
};
