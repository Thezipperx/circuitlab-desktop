// Close looks at a board in 3D, from several angles.
//   QA_PROJECT=<path without extension> QA_TAG=x electron qa/visual-driver.cjs qa/scenarios/pcb-3d-shots.cjs
const fs=require('node:fs');
const path=require('node:path');
module.exports=async({js,shot,wait,size})=>{
 await size(1800,1200);
 const base=process.env.QA_PROJECT,tag=process.env.QA_TAG||'look';
 const read=f=>fs.existsSync(f)?fs.readFileSync(f,'utf8'):undefined;
 const bundle={name:path.basename(base),pro:read(base+'.kicad_pro'),pcb:read(base+'.kicad_pcb'),sheets:[]};
 await js(`circuitlabPcb.importBundle(${JSON.stringify(bundle)}).catch(e=>{window.__error=String(e.stack||e);})`);
 await wait(2500);
 await js(`document.querySelector('[data-mode="3d"]').click()`);
 await wait(3500);
 await js(`document.querySelector('button[aria-label="Minimizar osciloscopio"]')?.click();document.getElementById('library-toggle').click();document.getElementById('properties-toggle').click()`);
 await wait(900);
 const view=(yaw,pitch,distance,x,y)=>js(`(()=>{const v=circuitlabPcb.view3d,c=v.center;v.framed=false;v.angle={yaw:${yaw},pitch:${pitch}};v.distance=${distance}||v.distance;v.target=[c[0]+(${x}||0),c[1]+(${y}||0),0];v.draw();return v.distance})()`);
 const list=JSON.parse(process.env.QA_VIEWS||'[[-0.5,0.85,0,0,0],[0.4,0.5,70,20,-10],[-0.9,0.6,60,-25,10],[0,1.55,0,0,0],[2.6,-0.7,0,0,0]]');
 let i=0;
 for(const [yaw,pitch,distance,x,y]of list){await view(yaw,pitch,distance,x,y);await wait(400);await shot(`${tag}-${++i}`);}
 return {error:await js(`window.__error||null`),groups:await js(`circuitlabPcb.view3d.groups.length`)};
};
