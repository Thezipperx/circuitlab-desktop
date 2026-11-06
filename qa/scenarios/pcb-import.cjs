// Opens a real KiCad demo through the same path the file dialog uses.
const fs=require('node:fs');
module.exports=async({js,shot,wait,size})=>{
 await size(1500,920);
 const base='C:/Users/Jeremias Varas/AppData/Local/Programs/KiCad/10.0/share/kicad/demos/';
 const file=process.env.QA_BOARD||'stickhub/StickHub.kicad_pcb';
 const pcb=fs.readFileSync(base+file,'utf8');
 const proFile=base+file.replace('.kicad_pcb','.kicad_pro');
 const pro=fs.existsSync(proFile)?fs.readFileSync(proFile,'utf8'):undefined;
 await js(`window.__t=performance.now();window.__bundle=${JSON.stringify({name:'demo',pcb,pro,sheets:[]})};circuitlabPcb.importBundle(window.__bundle).then(()=>{window.__done=performance.now()-window.__t;})`);
 await wait(2500);
 await shot('pcb-import-1');
 await js(`circuitlabPcb.layerPreset('copper')`);
 await wait(400);
 await shot('pcb-import-2');
 await js(`document.querySelector('[data-mode="3d"]').click()`);
 await wait(3000);
 await shot('pcb-import-3d');
 return await js(`({ms:window.__done,parts:circuitlabPcb.board.footprints.length,open:circuitlabPcb.editor.links.open})`);
};
