// The hover reading must follow a live simulation while the pointer stays still.
module.exports=async({js,wait,mouse,shot})=>{
 const at=sel=>js(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
 const tip=()=>js("(()=>{const t=document.getElementById('probe-tip');return getComputedStyle(t).display==='none'?'(oculto)':t.innerText.split(String.fromCharCode(10)).join(' ');})()");
 await js("document.getElementById('simulation-playback').value='live';document.getElementById('simulate-btn').click()");
 await wait(600);
 const p=await at('#component-layer [data-id] [data-component-hit]');
 mouse('mouseMove',p.x-2,p.y);await wait(100);mouse('mouseMove',p.x,p.y);await wait(300);
 const still=[];
 for(let i=0;i<6;i++){still.push(await tip());await wait(250);}
 await shot('42-lectura-en-vivo');
 await js("document.getElementById('simulate-btn').click()");await wait(300);
 const paused=[await tip()];await wait(400);paused.push(await tip());
 // A dialog over the canvas must hide the reading, not leave it stale.
 await js("document.getElementById('simulate-btn').click()");await wait(300);
 await js("document.getElementById('help-btn').click()");await wait(400);
 const covered=await tip();
 await js("document.getElementById('dialog').close()");await js("document.getElementById('simulate-btn').click()");
 const distinct=new Set(still).size;
 return {still,distinct,updates:distinct>=4,paused,pausedStable:paused[0]===paused[1],covered};
};
