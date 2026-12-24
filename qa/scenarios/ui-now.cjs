// The shell in both themes.
module.exports=async({js,shot,wait,size})=>{
 await size(1500,920);
 await js(`document.getElementById('properties-toggle').click()`);
 await wait(400);
 await shot('ui-schematic-light');
 await js(`document.getElementById('theme-toggle').click()`);await wait(300);
 await shot('ui-schematic-dark');
 return await js(`(()=>{const t=document.querySelector('.toolbar'),r=document.querySelector('.tool-rail'),w=document.querySelector('.workbench');return {theme:document.documentElement.dataset.theme,toolbar:[t.scrollWidth,t.clientWidth,t.getBoundingClientRect().top],rail:r.getBoundingClientRect().width,workbench:[getComputedStyle(w).gridTemplateColumns,w.getBoundingClientRect().height],overflow:document.documentElement.scrollHeight-innerHeight}})()`);
};
