// Real mouse and keyboard through the board editor.
module.exports=async({js,shot,click,drag,key,wait,size,mouse})=>{
 await size(1500,920);
 await js(`document.querySelector('[data-mode=pcb]').click()`);
 await wait(400);
 await js(`document.querySelector('[data-new-do=schematic]').click()`);
 await wait(700);
 const screen=(ref,pad)=>js(`(()=>{const p=circuitlabPcb,b=p.board,f=b.footprints.find(k=>k.ref==='${ref}'),q=${pad===undefined?'f':`f.pads.find(k=>k.number==='${pad}')`},r=p.view.overlay.getBoundingClientRect(),s=p.view.toScreen(q.wx??q.x,q.wy??q.y);return {x:Math.round(r.left+s.x),y:Math.round(r.top+s.y),net:q.net}})()`);
 const state=()=>js(`({tracks:circuitlabPcb.board.tracks.length,vias:circuitlabPcb.board.tracks.filter(t=>t.kind==='via').length,open:circuitlabPcb.editor.links.open,tool:circuitlabPcb.editor.tool,sel:circuitlabPcb.editor.selection.size,undo:circuitlabPcb.editor.undoStack.length,zones:circuitlabPcb.board.zones.length,mode:document.body.dataset.mode})`);
 const log={};
 log.start=await state();
 const a=await screen('R1','1'),b=await screen('V1','1');
 log.pads=[a,b];
 await click(a.x,a.y);await wait(100);
 log.selectedPart=await js(`[...circuitlabPcb.editor.selection].map(i=>i.ref)`);
 await key('Escape');
 // Route by hand: start on a pad, one corner, end on the other pad of the net.
 await key('x');await wait(50);
 log.tool=await state();
 await click(a.x,a.y);await wait(80);
 mouse('mouseMove',Math.round((a.x+b.x)/2),a.y);await wait(80);
 await click(Math.round((a.x+b.x)/2),a.y);await wait(80);
 mouse('mouseMove',b.x,b.y);await wait(120);
 await shot('pcb-int-1-routing');
 log.routeState=await js(`(()=>{const r=circuitlabPcb.editor.route;return r?{net:r.net,fixed:r.fixed.length,preview:r.preview.length,blocked:r.blocked,target:!!r.target}:null})()`);
 await click(b.x,b.y);await wait(120);
 log.routed=await state();
 await key('Escape');
 // Undo and redo.
 await key('z',['control']);await wait(80);
 log.undone=await state();
 await key('y',['control']);await wait(80);
 log.redone=await state();
 // Drag a part with the mouse.
 const c=await screen('C1');
 await drag(c.x,c.y,c.x+60,c.y-90);await wait(120);
 log.moved=await js(`(()=>{const f=circuitlabPcb.board.footprints.find(k=>k.ref==='C1');return {x:f.x,y:f.y,rot:f.rot,layer:f.layer}})()`);
 await key('r');await wait(100);
 await key('f');await wait(100);
 log.flipped=await js(`(()=>{const f=circuitlabPcb.board.footprints.find(k=>k.ref==='C1');return {rot:f.rot,layer:f.layer,inspector:document.querySelector('.pcb-title').textContent}})()`);
 await key('z',['control']);await key('z',['control']);await wait(120);
 await key('Escape');
 // Draw a zone on the back side.
 await js(`circuitlabPcb.editor.setLayer('B.Cu');circuitlabPcb.editor.setTool('zone')`);
 const box=await js(`(()=>{const p=circuitlabPcb,e=p.editor.bounds(),r=p.view.overlay.getBoundingClientRect(),a=p.view.toScreen(e.minX+1,e.minY+1),b=p.view.toScreen(e.maxX-1,e.maxY-1);return {x0:Math.round(r.left+a.x),y0:Math.round(r.top+a.y),x1:Math.round(r.left+b.x),y1:Math.round(r.top+b.y)}})()`);
 await click(box.x0,box.y0);await click(box.x1,box.y0);await click(box.x1,box.y1);await click(box.x0,box.y1);
 await wait(60);
 await key('Enter');await wait(250);
 log.zoneDialog=await js(`document.getElementById('dialog').open&&document.getElementById('dialog-title').textContent`);
 await js(`document.getElementById('zone-ok').click()`);
 await wait(500);
 log.zone=await state();
 await shot('pcb-int-2-zone');
 // Autoroute the rest, verify.
 await js(`circuitlabPcb.editor.setLayer('F.Cu');circuitlabPcb.autoroute()`);
 await wait(1800);
 await js(`circuitlabPcb.action('drc')`);
 await wait(300);
 log.final=await state();
 log.drc=await js(`circuitlabPcb.violations.map(v=>v.type+': '+v.text).slice(0,6)`);
 await shot('pcb-int-3-final');
 // Context menu.
 const d=await screen('R1');
 mouse('mouseMove',d.x,d.y);
 mouse('mouseDown',d.x,d.y,{button:'right'});await wait(20);mouse('mouseUp',d.x,d.y,{button:'right'});await wait(100);
 log.menu=await js(`[...document.querySelectorAll('.pcb-menu [data-menu]')].map(b=>b.dataset.menu)`);
 await key('Escape');
 await js(`document.querySelector('.pcb-menu')?.remove()`);
 // The document survives a save round trip through the validator.
 log.saved=await js(`(()=>{const doc=circuitlabPcb.attach({id:'x'});return {size:doc.pcb.board.length,rules:!!doc.pcb.rules}})()`);
 return log;
};
