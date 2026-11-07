// The frame at smaller windows, and the dark instruments inside the light theme.
module.exports=async({js,shot,wait,size})=>{
 const out={};
 const measure=()=>js(`(()=>{const t=document.querySelector('.toolbar'),r=document.querySelector('.tool-rail'),h=document.querySelector('.header');const last=[...t.querySelectorAll('button,summary,select')].filter(e=>e.offsetParent).at(-1);return {w:innerWidth,toolbar:[t.scrollWidth,t.clientWidth],header:[h.scrollWidth,h.clientWidth],rail:[r.scrollHeight,r.clientHeight,r.getBoundingClientRect().width],lastRight:Math.round(last.getBoundingClientRect().right),canvas:Math.round(document.querySelector('.canvas-wrap').getBoundingClientRect().width)}})()`);
 await size(1500,920);
 await js(`circuitlabDock.show('analysis')`);await wait(400);
 await shot('ui-dock-analysis');
 await js(`circuitlabDock.show('scope')`);await wait(200);
 for(const [w,h]of [[1280,800],[1100,720],[900,640],[760,600]]){
  await size(w,h);await wait(450);
  out['schematic'+w]=await measure();
  await shot('ui-size-schematic-'+w);
 }
 await size(1280,800);await wait(300);
 await js(`document.querySelector('[data-mode=pcb]').click()`);await wait(300);
 await js(`document.querySelector('[data-new-do=schematic]').click()`);await wait(600);
 for(const [w,h]of [[1280,800],[1100,720],[900,640]]){
  await size(w,h);await wait(450);
  out['pcb'+w]=await measure();
  await shot('ui-size-pcb-'+w);
 }
 return out;
};
