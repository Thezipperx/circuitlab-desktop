// Clicks the real buttons of the tool bar.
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
 await press('#properties-toggle');await wait(300);
 log.properties=await js(`document.querySelector('.inspector').getBoundingClientRect().width`);
 await press('#properties-toggle');await wait(300);
 return log;
};
