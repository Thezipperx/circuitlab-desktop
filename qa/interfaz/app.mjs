// Abre el programa oculto, con un perfil que se borra, en un idioma, un tema, un tamaño y una escala; mide y fotografía cualquier parte.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'../..'),program=path.join(root,'node_modules/electron/dist',process.platform==='win32'?'electron.exe':'electron');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function cdp(url){const ws=new WebSocket(url);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});let n=0;const waiting=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){waiting.get(m.id)?.(m);waiting.delete(m.id);}};
 const send=(method,params={})=>new Promise(r=>{const id=++n;waiting.set(id,r);ws.send(JSON.stringify({id,method,params}));});
 return {send,eval:async(expression,extra={})=>{const m=await Promise.race([send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,...extra}),wait(60000).then(()=>({error:{message:'sin respuesta en 60 s'}}))]);if(m.error)throw Error(m.error.message);if(m.result.exceptionDetails)throw Error(m.result.exceptionDetails.exception?.description||m.result.exceptionDetails.text);return m.result.result.value;}};}
async function start({lang,args=[]}){
 const port=9400+Math.floor(Math.random()*400),profile=fs.mkdtempSync(path.join(os.tmpdir(),'circuitlab-interfaz-'));fs.writeFileSync(path.join(profile,'preferences.json'),JSON.stringify({language:lang}));
 const child=spawn(program,['--inspect='+(port+500),root,'--hidden','--automation','--user-data-dir='+profile,'--remote-debugging-port='+port,...args],{stdio:['ignore','pipe','pipe'],windowsHide:true});let log='';child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d);
 const file=path.join(profile,'automation.json');for(let i=0;i<150&&!fs.existsSync(file);i++)await wait(200);const info=JSON.parse(fs.readFileSync(file,'utf8'));
 const run=async(command,args={})=>{const r=await fetch(info.url+'/run',{method:'POST',headers:{Authorization:'Bearer '+info.token},body:JSON.stringify({command,args})}),j=await r.json();if(!j.ok)throw Error(command+': '+j.error);return j.result;};
 const list=await (await fetch(`http://127.0.0.1:${port}/json`)).json(),page=await cdp(list.find(t=>t.type==='page').webSocketDebuggerUrl);
 const mains=await (await fetch(`http://127.0.0.1:${port+500}/json`)).json(),main=await cdp(mains[0].webSocketDebuggerUrl);
 return {run,page,main,child,profile,log:()=>log,wait,evalMain:e=>main.eval(e,{includeCommandLineAPI:true}),close:async()=>{child.kill();await wait(800);try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:300});}catch{/* Windows a veces lo suelta más tarde. */}}};
}
export async function open({lang='es',theme='light',w=1440,h=900,scale=1,out=null}={}){
 const a=await start({lang,args:['--force-device-scale-factor='+scale]});await a.wait(700);
 await a.evalMain(`require('electron').BrowserWindow.getAllWindows()[0].setContentSize(${w},${h})`);await a.page.eval(`(()=>{const b=document.getElementById('theme-toggle'),dark=()=>document.documentElement.dataset.theme==='dark';if(dark()!==${theme==='dark'})b.click();})()`);await a.wait(500);
 await a.page.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await a.page.eval("(()=>{const s=document.createElement('style');s.textContent='*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}::view-transition-group(*){animation:none!important}';document.head.append(s);})()");
 const AUDIT=fs.readFileSync(path.join(import.meta.dirname,'medir.js'),'utf8');a.found=new Map();a.audit=async where=>{for(const row of await a.page.eval(AUDIT)){const k=row.join(' · ');if(!a.found.has(k))a.found.set(k,where);}};
 a.tag=`${lang}-${theme}-${w}`;
 a.settle=async(ms=250)=>{await a.run('view.refresh');await a.wait(ms);};
 a.rect=async(sel,pad=8)=>a.page.eval(`(()=>{const e=typeof ${JSON.stringify(sel)}==='string'?[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.checkVisibility()&&e.getBoundingClientRect().width):null;if(!e)return null;const r=e.getBoundingClientRect(),x=Math.max(0,Math.floor(r.x-${pad})),y=Math.max(0,Math.floor(r.y-${pad}));return {x,y,width:Math.min(innerWidth,Math.ceil(r.right+${pad}))-x,height:Math.min(innerHeight,Math.ceil(r.bottom+${pad}))-y};})()`);
 a.snap=async(name,what=null,pad=8)=>{await a.settle();await a.audit(name).catch(e=>console.log('audit',e.message.slice(0,200)));const r=typeof what==='string'?await a.rect(what,pad):what;if(typeof what==='string'&&!r){console.log('no está',name,what);return;}
  if(!out)return;
  // Una ventana oculta entrega el cuadro anterior: el primero no sirve.
  await a.evalMain("require('electron').BrowserWindow.getAllWindows()[0].webContents.capturePage().then(i=>i.getSize().width)");await a.wait(500);
  const b=await a.evalMain(`require('electron').BrowserWindow.getAllWindows()[0].webContents.capturePage(${r?JSON.stringify(r):''}).then(i=>i.toPNG().toString('base64'))`);fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(b,'base64'));};
 a.click=async(sel,ms=250)=>{const ok=await a.page.eval(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.checkVisibility());if(!e)return false;e.click();return true;})()`);if(!ok)console.log('sin clic',sel);await a.wait(ms);return ok;};
 a.pick=async(ref,ms=300)=>{const ok=await a.page.eval(`(()=>{const c=[...document.querySelectorAll('#component-layer [data-id]')].find(e=>e.textContent.includes(${JSON.stringify(ref)}));if(!c)return false;const r=c.getBoundingClientRect(),o={bubbles:true,clientX:r.x+r.width/2,clientY:r.y+r.height/2,pointerId:1,isPrimary:true,pointerType:'mouse'};c.dispatchEvent(new PointerEvent('pointerdown',o));document.dispatchEvent(new PointerEvent('pointerup',o));return true;})()`);if(!ok)console.log('sin parte',ref);await a.wait(ms);};
 return a;
}
