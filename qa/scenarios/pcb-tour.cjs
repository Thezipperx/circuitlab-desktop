// Full path through the board editor: schematic to placed, routed and verified board.
module.exports=async({js,shot,click,key,wait,size})=>{
 await size(1500,920);
 await js(`document.querySelector('[data-mode=pcb]').click()`);
 await wait(500);
 await shot('pcb-00-empty');
 await js(`document.querySelector('[data-new-do=schematic]').click()`);
 await wait(800);
 await shot('pcb-01-created');
 const info=await js(`({mode:document.body.dataset.mode,board:!!circuitlabPcb.board,parts:circuitlabPcb.board?.footprints.length,open:circuitlabPcb.editor.links?.open,counts:document.getElementById('counts').textContent,status:document.getElementById('status-text').textContent})`);
 await js(`circuitlabPcb.autoroute()`);
 await wait(2500);
 await shot('pcb-02-routed');
 await js(`document.querySelector('[data-pcb-do=drc]').click()`);
 await wait(500);
 await shot('pcb-03-drc');
 await js(`circuitlabDock?.show?.('fab')`);
 await wait(300);
 await shot('pcb-04-fab');
 await js(`document.querySelector('[data-mode="3d"]').click()`);
 await wait(1500);
 await shot('pcb-05-3d');
 const after=await js(`({open:circuitlabPcb.editor.links?.open,violations:circuitlabPcb.violations.length,tracks:circuitlabPcb.board.tracks.length})`);
 return {info,after};
};
