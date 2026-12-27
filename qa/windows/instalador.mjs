// Instala la versión anterior, trabaja con ella, la actualiza con el instalador nuevo mientras está abierta, y desinstala.
// Cambia los programas instalados del usuario: solo corre en una máquina de prueba de GitHub.
import fs from 'node:fs';import path from 'node:path';import {spawn,spawnSync,execFileSync} from 'node:child_process';
const [before,version,out='salida-windows']=process.argv.slice(2);
if(process.platform!=='win32'||!process.env.GITHUB_ACTIONS)throw Error('Este guion instala y desinstala CircuitLab Studio: solo corre en GitHub.');
fs.mkdirSync(out,{recursive:true});let bad=0;const wait=ms=>new Promise(r=>setTimeout(r,ms));
const check=(ok,text)=>{console.log((ok?'✔ ':'✖ ')+text);if(!ok)bad++;return ok;};
const ps=code=>execFileSync('powershell',['-NoProfile','-Command',code],{encoding:'utf8'}).trim();
const installer=v=>path.resolve('release',`CircuitLab-Studio-${v}-Instalador-x64.exe`);
const entries=()=>JSON.parse(ps(`ConvertTo-Json -Compress @(Get-ChildItem HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall,HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall,HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall -ErrorAction SilentlyContinue|Get-ItemProperty|Where-Object DisplayName -like 'CircuitLab*'|Select-Object DisplayName,DisplayVersion,UninstallString,InstallLocation,PSPath)`)||'[]');
const running=()=>Number(ps(`@(Get-Process 'CircuitLab Studio' -ErrorAction SilentlyContinue).Count`));
const links=()=>[path.join(ps(`[Environment]::GetFolderPath('Desktop')`),'CircuitLab Studio.lnk'),path.join(process.env.APPDATA,'Microsoft/Windows/Start Menu/Programs/CircuitLab Studio.lnk')];
const target=link=>ps(`(New-Object -ComObject WScript.Shell).CreateShortcut('${link}').TargetPath`);
const profile=path.join(process.env.APPDATA,'CircuitLab Desktop');
const wizard=(exe,name,...more)=>{const r=spawnSync('powershell',['-NoProfile','-ExecutionPolicy','Bypass','-File','qa/windows/asistente.ps1','-Exe',exe,'-Salida',path.resolve(out),'-Nombre',name,...more],{encoding:'utf8',timeout:300000});console.log(r.stdout+r.stderr);return r;};
// ---- el programa instalado, por el protocolo de depuración ----
async function open(exe){
 const child=spawn(exe,['--remote-debugging-port=9333'],{detached:true,stdio:'ignore'});let page;
 for(let n=0;n<120&&!page;n++){await wait(500);page=await fetch('http://127.0.0.1:9333/json').then(r=>r.json()).then(l=>l.find(x=>x.type==='page'&&/index|circuitlab/i.test(x.url+x.title))).catch(()=>null);}
 if(!page)throw Error('La ventana no apareció.');
 const socket=new WebSocket(page.webSocketDebuggerUrl),waiting=new Map();let id=0;await new Promise((ok,no)=>{socket.onopen=ok;socket.onerror=no;});
 socket.onmessage=e=>{const m=JSON.parse(e.data);waiting.get(m.id)?.(m);waiting.delete(m.id);};
 const send=(method,params={})=>new Promise(r=>{waiting.set(++id,r);socket.send(JSON.stringify({id,method,params}));});
 const run=async expression=>{const m=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(m.result?.exceptionDetails)throw Error(m.result.exceptionDetails.exception?.description||'error en la página');return m.result.result.value;};
 for(let n=0;n<60&&!await run(`document.readyState==='complete'&&!!document.getElementById('examples-btn')?.onclick`);n++)await wait(500);
 return {child,run,picture:async name=>fs.writeFileSync(path.join(out,name+'.png'),Buffer.from((await send('Page.captureScreenshot')).result.data,'base64')),shut:()=>socket.close()};
}
const about=app=>app.run(`(async()=>({name:document.getElementById('project-name')?.value,parts:document.querySelectorAll('#components [data-id],[data-id]').length,saved:JSON.parse(localStorage.getItem('circuitlab-projects')||'[]').map(p=>p.name),mark:localStorage.getItem('prueba-del-instalador')}))()`);
const example=async(app,id)=>{await app.run(`document.getElementById('examples-btn').click()`);await wait(700);await app.run(`document.querySelector('[data-open-example="${id}"]').click()`);await wait(2500);return app.run(`!document.getElementById('dialog').open`);};

check(entries().length===0,'la máquina empieza sin CircuitLab');
console.log(`\n== instalar la ${before}`);
check(spawnSync(installer(before),['/S'],{timeout:240000}).status===0,'el instalador anterior termina bien');
let [entry]=entries();check(entry?.DisplayVersion===before,'figura en Aplicaciones con su versión: '+JSON.stringify(entry));
const exe=target(links()[0]);check(fs.existsSync(exe),'el acceso directo abre '+exe);
let app=await open(exe);check(await example(app,'lissajous'),'se abre un ejemplo');
await app.run(`localStorage.setItem('prueba-del-instalador','sigue')`);await wait(4000);
const old=await about(app);console.log('antes de actualizar:',JSON.stringify(old));await app.picture('app-anterior');

console.log(`\n== actualizar a la ${version} con el programa abierto`);
check(running()>0,'el programa sigue abierto');app.shut();
const up=wizard(installer(version),'actualizar','-SinAbrir');check(up.status===0,'el asistente llega al final');
const now=entries();check(now.length===1&&now[0].DisplayVersion===version,'queda una sola entrada, con la versión nueva: '+JSON.stringify(now));
await wait(2000);check(running()===0,'el programa anterior quedó cerrado');
for(const link of links())check(fs.existsSync(link)&&fs.existsSync(target(link)),'acceso directo: '+link);
const fresh=target(links()[0]);check(ps(`(Get-Item '${fresh}').VersionInfo.ProductVersion`).startsWith(version),'el ejecutable instalado es el nuevo');
app=await open(fresh);const kept=await about(app);console.log('después de actualizar:',JSON.stringify(kept));
check(kept.mark==='sigue','se conservan los datos guardados');check(kept.name===old.name,'vuelve a abrir el circuito en el que se estaba trabajando');
check(await example(app,'fault-led'),'la versión nueva abre un ejemplo');await app.picture('app-nueva');app.shut();
ps(`Get-Process 'CircuitLab Studio' -ErrorAction SilentlyContinue|ForEach-Object{[void]$_.CloseMainWindow()}`);await wait(4000);
if(running())ps(`Stop-Process -Name 'CircuitLab Studio' -Force`);await wait(1500);

console.log('\n== desinstalar');
const remover=now[0].UninstallString.match(/^"([^"]+)"/)?.[1];
check(wizard(remover,'desinstalar').status===0,'el desinstalador llega al final');await wait(3000);
check(entries().length===0,'ya no figura en Aplicaciones');check(!fs.existsSync(fresh),'no queda el programa');
for(const link of links())check(!fs.existsSync(link),'no queda el acceso directo '+path.basename(path.dirname(link)));
check(fs.existsSync(profile),'los proyectos y ajustes de la persona se conservan');

console.log(`\n== instalar la ${version} desde cero`);
check(wizard(installer(version),'instalar','-SinAbrir').status===0,'el asistente llega al final');
check(entries()[0]?.DisplayVersion===version,'queda instalada');app=await open(target(links()[0]));check((await about(app)).mark==='sigue','al reinstalar vuelven los datos');app.shut();
console.log(bad?`\n${bad} comprobaciones fallaron`:'\nTodo bien');process.exit(bad?1:0);
