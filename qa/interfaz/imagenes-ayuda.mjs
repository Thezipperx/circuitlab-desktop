// Saca de nuevo las imágenes de la ayuda, en los dos idiomas: la ventana entera y el osciloscopio con su tabla.
// Uso, desde la carpeta del proyecto: node qa/interfaz/imagenes-ayuda.mjs
import {open} from './app.mjs';import fs from 'node:fs';
for(const lang of ['es','en']){const a=await open({lang,theme:'light',w:1440,h:900,scale:1}),ev=x=>a.page.eval(x),ext=lang==='es'?'':'.en';
 await ev("globalThis.circuitlabStudio.closeWelcome()");await a.run('project.example',{id:'bridge-full'});await a.wait(500);await ev("(()=>{const st=document.createElement('style');st.textContent='#assistant-chip,#toast{display:none!important}';document.head.append(st);document.getElementById('fit-btn').click();document.getElementById('simulate-btn').click();})()");await a.wait(5200);await a.pick('V1');await a.wait(400);
 const save=async(name,rect)=>{const cap=()=>a.evalMain(`require('electron').BrowserWindow.getAllWindows()[0].webContents.capturePage(${rect?JSON.stringify(rect):''}).then(i=>i.toPNG().toString('base64'))`);await cap();await a.wait(120);const b=await cap();fs.writeFileSync(name,Buffer.from(b,'base64'));console.log(name,fs.statSync(name).size);};
 await save(`dist/help/editor${ext}.png`);
 await a.click('#simulate-btn',400);await ev("(()=>{document.querySelector('.workbench').style.setProperty('--scope-height','400px');const s=document.getElementById('time-div');s.value='auto';s.dispatchEvent(new Event('change',{bubbles:true}));if(document.getElementById('quick-statistics').getAttribute('aria-pressed')!=='true')document.getElementById('quick-statistics').click();document.getElementById('scope-auto').click();})()");await a.wait(700);
 const r=await a.rect('.instruments',0);await save(`dist/help/scope${ext}.png`,{x:r.x,y:r.y+1,width:r.width,height:r.height-1});await a.close();}
process.exit();
