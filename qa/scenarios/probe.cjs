// Hover readings and the extended scope measurements on a simulated circuit.
module.exports=async({js,shot,wait,mouse})=>{
 const out={};
 await js("document.getElementById('simulation-playback').value='single';document.getElementById('simulate-btn').click()");await wait(800);
 const at=sel=>js(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
 const hover=async p=>{mouse('mouseMove',p.x-2,p.y);await wait(120);mouse('mouseMove',p.x,p.y);await wait(250);return js("document.getElementById('probe-tip').hidden?'':document.getElementById('probe-tip').innerText");};
 out.pin=await hover(await at('#component-layer [data-pin]'));
 out.part=await hover(await at('#component-layer [data-id] [data-component-hit]'));
 await shot('40-lectura');
 await js("document.getElementById('scope-window-open').click();document.getElementById('quick-statistics').click()");await wait(500);
 out.stats=await js("document.getElementById('scope-measures').innerText");
 await shot('41-medidas');
 return out;
};
