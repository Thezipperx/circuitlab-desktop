// What the desktop and the person do with files on Linux: a double click hands the program an address with spaces, a
// second one goes to the window that is open, and the dialog to save gives back the name as it was typed.
//   node qa/linux/archivos.mjs <carpeta> -- <programa> [argumentos]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {loadExample} from '../../dist/examples.mjs';

const at=process.argv.indexOf('--'),out=path.resolve(process.argv[2]),[program,...args]=process.argv.slice(at+1),profile=fs.mkdtempSync(path.join(os.tmpdir(),'clab-archivos-')),folder=fs.mkdtempSync(path.join(os.tmpdir(),'mis circuitos ñ '));
fs.mkdirSync(out,{recursive:true});let bad=0;const wait=ms=>new Promise(r=>setTimeout(r,ms)),check=(what,ok,more='')=>{if(!ok)bad++;console.log(`${ok?'✔':'✖'} ${what}${ok?'':' · '+more}`);};
const file=(name,id)=>{const f=path.join(folder,name);fs.writeFileSync(f,JSON.stringify({...loadExample(id),name:id}));return f;},one=file('mi primer circuito.circuitlab','rc'),two=file('otro.circuitlab','led');
const start=(...more)=>spawn(program,[...args,'--user-data-dir='+profile,...more],{stdio:'ignore'}),app=start('--automation',pathToFileURL(one).href);let closed=null;app.on('exit',code=>{closed=code;});
const info=()=>{try{return JSON.parse(fs.readFileSync(path.join(profile,'automation.json'),'utf8'));}catch{return null;}},ask=async(command,given={})=>{const {url,token}=info(),r=await fetch(url+'/run',{method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify({command,args:given})});return r.json();};
const until=async(test,limit=30000)=>{const end=Date.now()+limit;while(Date.now()<end){try{if(await test())return true;}catch{}await wait(250);}return false;},project=async()=>(await ask('app.info')).result?.project;
const has=name=>spawnSync('which',[name]).status===0,x=(...list)=>spawnSync('xdotool',list,{encoding:'utf8',timeout:15000}).stdout?.trim(),shot=name=>has('import')&&spawnSync('import',['-window','root',path.join(out,name+'.png')]);
try{
 check('abre el archivo del doble clic, con espacios y eñe en su ruta',await until(async()=>(await project())?.file===path.basename(one)),JSON.stringify(await project().catch(e=>e.message)));await wait(1500);shot('1-abierto');
 start(pathToFileURL(two).href);check('el segundo va a la misma ventana',await until(async()=>(await project())?.file===path.basename(two),15000),JSON.stringify(await project().catch(e=>e.message)));
 if(has('xdotool')&&process.env.DISPLAY){
  const window_=x('search','--onlyvisible','--name','CircuitLab Studio').split('\n').at(-1);x('windowactivate','--sync',window_);await wait(500);
  x('key','alt+a');await wait(700);shot('2-menu');x('key','Escape');x('key','Escape');await wait(300);
  await ask('schematic.set',{ref:'R1',values:{value:1234}});x('windowactivate','--sync',window_);x('key','ctrl+shift+s');await wait(2500);shot('3-guardar');
  // The dialog opens in the folder of the circuit: only the name is missing, and then its button is pressed.
  const target=path.join(folder,'sin extension');x('key','ctrl+a');x('type','--delay','60','sin extension');await wait(800);x('key','Return');await wait(1000);
  if(!fs.existsSync(target+'.circuitlab')){const place=x('search','--onlyvisible','--name','Guardar circuito').split('\n').at(-1),g=Object.fromEntries((x('getwindowgeometry','--shell',place)||'').split('\n').map(l=>l.split('=')));x('mousemove',String(+g.X+ +g.WIDTH-50),String(+g.Y+ +g.HEIGHT-28));x('click','1');await wait(1000);}
  check('lo guardado sin extensión queda como .circuitlab',await until(()=>fs.existsSync(target+'.circuitlab'),10000),fs.readdirSync(folder).join(', '));await wait(500);shot('4-guardado');
  if(fs.existsSync(target+'.circuitlab'))check('con el cambio adentro',JSON.parse(fs.readFileSync(target+'.circuitlab','utf8')).components.find(c=>c.ref==='R1').value===1234);
  x('windowactivate','--sync',window_);x('key','ctrl+q');check('Ctrl+Q cierra la ventana',await until(()=>closed!==null,10000),'sigue abierta');
 }else console.log('sin xdotool: no se prueban los diálogos');
}finally{if(closed===null)app.kill();}
process.exit(bad?1:0);
