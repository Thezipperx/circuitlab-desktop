// The shell in every view and both themes.
module.exports=async({js,shot,wait,size})=>{
 await size(1500,920);
 await js(`document.getElementById('properties-toggle').click()`);
 await wait(400);
 await shot('ui-schematic-light');
 await js(`document.querySelector('[data-mode=pcb]').click()`);await wait(300);
 await js(`document.querySelector('[data-new-do=schematic]').click()`);await wait(600);
 await js(`circuitlabPcb.autoroute()`);await wait(1200);
 await shot('ui-pcb-light');
 await js(`document.querySelector('[data-mode="3d"]').click()`);await wait(900);
 await shot('ui-3d-light');
 await js(`document.getElementById('theme-toggle').click()`);await wait(300);
 await js(`document.querySelector('[data-mode=pcb]').click()`);await wait(400);
 await shot('ui-pcb-dark');
 await js(`document.querySelector('[data-mode=schematic]').click()`);await wait(400);
 await shot('ui-schematic-dark');
 return await js(`(()=>{const t=document.querySelector('.toolbar'),r=document.querySelector('.tool-rail'),w=document.querySelector('.workbench');return {theme:document.documentElement.dataset.theme,toolbar:[t.scrollWidth,t.clientWidth,t.getBoundingClientRect().top],rail:r.getBoundingClientRect().width,workbench:[getComputedStyle(w).gridTemplateColumns,w.getBoundingClientRect().height],overflow:document.documentElement.scrollHeight-innerHeight}})()`);
};
