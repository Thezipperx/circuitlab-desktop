module.exports=async({js,shot,click,drag,key,wait})=>{
 const out={};
 await shot('01-inicio');
 await js("document.getElementById('simulate-btn').click()");await wait(1500);await shot('02-simulando');
 await js("document.getElementById('simulate-btn').click()");await wait(300);
 await js("document.getElementById('analysis-open').click()");await wait(200);
 await js("document.querySelector('.analysis-run').click()");await wait(1200);
 await shot('03-bode');
 out.metrics=await js("document.querySelector('.analysis-metrics').innerText+' | '+document.querySelector('.analysis-empty').innerText");
 return out;
};
