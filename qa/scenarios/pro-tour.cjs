module.exports=async({js,shot,wait,size})=>{
 const out={};
 await shot('50-inicio');
 await js("document.getElementById('simulation-playback').value='single';document.getElementById('simulate-btn').click()");await wait(800);await shot('51-simulado');
 out.scope=await js("[...document.querySelectorAll('.dock-tabs button')].map(b=>b.innerText).join(' | ')");
 await js("document.getElementById('analysis-open').click()");await wait(300);await js("document.querySelector('.analysis-run').click()");await wait(1000);await shot('52-analisis');
 return out;
};
