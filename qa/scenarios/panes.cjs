module.exports=async({js,shot,wait,printShot,size})=>{
 const out={};
 const open=id=>js(`globalThis.circuitlabStudio.api.openExample(${JSON.stringify(id)})`);
 const tab=async name=>{await js(`document.querySelector('.dock-tabs [data-pane=${name}]').click()`);await wait(250);};
 await open('lab-ce-amp');await wait(300);
 await js("document.getElementById('simulation-playback').value='single';document.getElementById('simulate-btn').click()");await wait(1200);
 await tab('readings');await shot('70-mediciones');
 await js("globalThis.circuitlabStudio.api.replace({...globalThis.circuitlabStudio.api.project(),components:globalThis.circuitlabStudio.api.project().components.filter(c=>c.ref!=='R5')});globalThis.circuitlabStudio.api.changed()");await wait(600);
 await tab('problems');await shot('71-problemas');out.problems=await js("document.querySelector('.dock-pane[data-pane=problems]').innerText.slice(0,160)");out.badge=await js("document.querySelector('.dock-tabs [data-pane=problems] b').textContent");
 await tab('log');await shot('72-registro');out.log=await js("document.querySelector('.dock-pane[data-pane=log]').innerText.slice(0,200)");
 await tab('scope');await js("document.getElementById('scope-window-dock').click()");await wait(400);await shot('73-flotante');await js("document.getElementById('scope-window-dock').click()");await wait(300);
 await js("document.getElementById('scope-window-minimize').click()");await wait(300);await shot('74-colapsado');await js("document.getElementById('scope-window-open').click()");await wait(300);
 out.reopened=await js("document.querySelector('.workbench').classList.contains('scope-open')");
 await open('lab-opamp-inverting');await wait(300);
 await js(`(()=>{let s=document.getElementById('print-sheet');if(!s){s=document.createElement('div');s.id='print-sheet';document.body.append(s);}s.innerHTML=globalThis.circuitlabStudio.sheetMarkup();})()`);await printShot('75-plano');
 return out;
};
