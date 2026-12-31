// Abre cada ejemplo en la ventana en inglés y busca textos que hayan quedado en castellano, en cada ficha de Propiedades, en cada
// panel, en la ayuda y en las guías. Uso: node qa/idioma/ventana.mjs [desde] [hasta]. Con APP=<ejecutable> recorre el programa empaquetado.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {bookOf} from './textos.mjs';
const root=path.resolve(import.meta.dirname,'../..'),wait=ms=>new Promise(r=>setTimeout(r,ms)),profile=fs.mkdtempSync(path.join(os.tmpdir(),'circuitlab-ventana-')),port=9300+Math.floor(Math.random()*500);
fs.writeFileSync(path.join(profile,'preferences.json'),'{"language":"en"}');
const packed=process.env.APP,program=packed||path.join(root,'node_modules/electron/dist',process.platform==='win32'?'electron.exe':'electron'),child=spawn(program,[...(packed?[]:[root]),'--hidden','--automation','--user-data-dir='+profile,'--remote-debugging-port='+port],{stdio:'ignore',windowsHide:true});
try{
 const channel=path.join(profile,'automation.json');for(let i=0;i<150&&!fs.existsSync(channel);i++)await wait(200);const {url,token}=JSON.parse(fs.readFileSync(channel,'utf8'));
 const run=async(command,args={})=>{const answer=await (await fetch(url+'/run',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({command,args})})).json();if(!answer.ok)throw Error(answer.error);return answer.result;};
 const target=(await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t=>t.type==='page'),socket=new WebSocket(target.webSocketDebuggerUrl),waiting=new Map();let asked=0;await new Promise((done,fail)=>{socket.onopen=done;socket.onerror=fail;});
 socket.onmessage=e=>{const m=JSON.parse(e.data);waiting.get(m.id)?.(m);waiting.delete(m.id);};
 const page=async expression=>{const m=await new Promise(r=>{const id=++asked;waiting.set(id,r);socket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}));});if(m.result?.exceptionDetails)throw Error(m.result.exceptionDetails.exception?.description);return m.result.result.value;};
 const {texts}=bookOf('en'),english=new Set(Object.values(texts)),spanish=Object.entries(texts).filter(([text,other])=>other!==text&&text.length>2&&!/^\/|\{\d/.test(text)&&!english.has(text)).map(([text])=>text),found=new Map();
 await page(`globalThis.__spanish=new Set(${JSON.stringify(spanish)})`);
 const LOOK=`(()=>{const out=new Set(),check=(text,where)=>{text=(text||'').trim();if(text&&(__spanish.has(text)||/[áíóúñ¿¡«»]|é(?!venin)/i.test(text)||text.split(/ · |: |, |\\n/).some(t=>__spanish.has(t.trim()))))out.add(where+text.slice(0,140));};
  const all=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);while(all.nextNode()){if(!all.currentNode.parentElement.closest('script,style,textarea,pre,[translate=no]'))check(all.currentNode.textContent,'');}
  for(const e of document.querySelectorAll('[title],[aria-label],[placeholder]'))if(!e.closest('[translate=no]'))for(const key of ['title','aria-label','placeholder'])check(e.getAttribute(key),key+': ');return [...out];})()`;
 const look=async where=>{for(const text of await page(LOOK))if(!found.has(text)){found.set(text,where);console.log(where,'|',text);}};
 await wait(1000);await look('inicio');const ids=(await page("import('./examples-ui.mjs').then(m=>m.allExamples.map(e=>e.id))")).slice(Number(process.argv[2]||0),Number(process.argv[3]||1e4));let tabs=0;
 for(const id of ids){
  await run('project.example',{id});await run('simulation.run',{duration:1e-3}).catch(error=>{if(/[áéíóúñ]/.test(error.message))console.log(id,'|',error.message);});
  for(const part of (await page("[...document.querySelectorAll('#component-layer [data-id]')].map(e=>e.dataset.id)")).slice(0,30)){
   await page(`(()=>{const e=document.querySelector('#component-layer [data-id="${part}"]'),r=e.getBoundingClientRect(),o={bubbles:true,clientX:r.x+r.width/2,clientY:r.y+r.height/2,pointerId:1,isPrimary:true,pointerType:'mouse'};e.dispatchEvent(new PointerEvent('pointerdown',o));document.dispatchEvent(new PointerEvent('pointerup',o));})()`);
   const many=await page("document.querySelectorAll('#properties .property-tabs button').length");for(let i=0;i<Math.max(1,many);i++){if(many)await page(`document.querySelectorAll('#properties .property-tabs button')[${i}]?.click()`);await look(id);tabs++;}
  }
 }
 for(const pane of ['timed','analysis','advice','board','protocol','readings','problems','log']){await page(`document.querySelector('[data-pane="${pane}"]').click()`);await wait(150);await look('panel '+pane);}
 // La ayuda, tema por tema, y las guías de punta a punta, con «Hacelo por mí» donde haya algo que hacer.
 for(const id of await page("import('./help.mjs').then(m=>m.topicList)")){await page(`globalThis.circuitlabStudio.guide.help('${id}')`);await wait(80);await look('ayuda '+id);}
 await page("document.getElementById('dialog').close()");
 for(const id of await page("import('./guides.mjs').then(m=>m.guides.map(g=>g.id))")){
  await page(`globalThis.circuitlabStudio.guide.start('${id}')`);let left=60;
  for(;left&&await page("!!document.getElementById('guide-card')");left--){await wait(500);await look('guía '+id);await page("(()=>{const c=document.getElementById('guide-card');(c?.querySelector('[data-guide=solve]')||c?.querySelector('[data-guide=next]'))?.click();})()");await wait(900);}
  if(!left)throw Error('La guía '+id+' no termina.');
 }
 console.log(`${ids.length} ejemplos y ${tabs} fichas: ${found.size} textos en castellano.`);if(found.size)process.exitCode=1;
}finally{child.kill();await wait(800);fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:300});}
