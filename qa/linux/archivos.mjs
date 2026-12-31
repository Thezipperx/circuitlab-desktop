// What the desktop and the person do with files on Linux: a double click hands the program an address with spaces, a
// second one goes to the window that is open, and the dialog to save gives back the name as it was typed.
//   node qa/linux/archivos.mjs <carpeta> [--portal] [--idioma=es|en] -- <programa> [argumentos]
//
// With --portal the dialogs are those of the desktop, as in almost every distribution: they ask on their own before a file
// is replaced. Without a portal Electron draws them, and it is the program who has to ask.
//
// The dialogs are found by their title, so the language is chosen here: a new installation takes that of the system.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {loadExample} from '../../dist/examples.mjs';

const at=process.argv.indexOf('--'),options=process.argv.slice(2,at),portal=options.includes('--portal'),language=options.find(o=>o.startsWith('--idioma='))?.slice(9)??'es',out=path.resolve(process.argv[2]),[program,...args]=process.argv.slice(at+1),profile=fs.mkdtempSync(path.join(os.tmpdir(),'clab-archivos-')),folder=fs.mkdtempSync(path.join(os.tmpdir(),'mis circuitos ñ '));
const words=language==='es'?{}:JSON.parse(fs.readFileSync(new URL(`../../desktop/languages/${language}.json`,import.meta.url),'utf8')).texts,title=text=>language==='es'?text:words[text]??(()=>{throw Error(`«${text}» no está en ${language}.json`);})();
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(profile,'preferences.json'),JSON.stringify({language}));let bad=0;const wait=ms=>new Promise(r=>setTimeout(r,ms)),check=(what,ok,more='')=>{if(!ok)bad++;console.log(`${ok?'✔':'✖'} ${what}${ok?'':' · '+more}`);};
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
  const named=name=>(x('search','--onlyvisible','--name',title(name))||'').split('\n').filter(Boolean).at(-1),target=path.join(folder,'sin extension.circuitlab'),stored=()=>JSON.parse(fs.readFileSync(target,'utf8')).components.find(c=>c.ref==='R1').value;
  // Nothing is typed until the dialog is there: the first one of a machine that has just started can take some seconds, and
  // what is typed before goes to the window behind.
  const waits=[],shown=async name=>{const from=Date.now(),ok=await until(()=>named(name),20000);waits.push(Date.now()-from);if(!ok)check(`aparece «${title(name)}»`,false,'no apareció en 20 s');await wait(700);return ok;};
  // The dialog opens in the folder of the circuit: only the name is missing, and then its button is pressed.
  const saveAs=async(value,picture,name='sin extension')=>{
   await ask('schematic.set',{ref:'R1',values:{value}});x('windowactivate','--sync',window_);x('key','ctrl+shift+s');const there=await shown('Guardar circuito');shot(picture);if(!there)return;
   x('key','ctrl+a');x('type','--delay','60',name);await wait(800);x('key','Return');await wait(1000);const place=named('Guardar circuito');if(!place||portal)return;
   const g=Object.fromEntries((x('getwindowgeometry','--shell',place)||'').split('\n').map(l=>l.split('=')));x('mousemove',String(+g.X+ +g.WIDTH-50),String(+g.Y+ +g.HEIGHT-28));x('click','1');await wait(1000);
  };
  await saveAs(1234,'3-guardar');check('lo guardado sin extensión queda como .circuitlab',await until(()=>fs.existsSync(target),10000),fs.readdirSync(folder).join(', '));await wait(500);shot('4-guardado');
  if(fs.existsSync(target)){
   check('con el cambio adentro',stored()===1234);
   // The same name again: a dialog of Linux gives it back without its extension, so it is the program who has to ask.
   await saveAs(5678,'5-otra-vez');check('pregunta antes de reemplazar un archivo',await until(()=>named('Reemplazar el archivo'),8000),'no preguntó');shot('6-pregunta');
   x('key','Escape');await wait(1200);check('si la respuesta es no, queda como estaba',!named('Reemplazar el archivo')&&stored()===1234,String(stored()));
   await saveAs(5678,'7-la-tercera');await until(()=>named('Reemplazar el archivo'),8000);x('key','shift+Tab');await wait(300);shot('8-reemplazar');x('key','space');check('si es sí, lo reemplaza',await until(()=>stored()===5678,8000),String(stored()));await wait(500);
   // With its whole name, the dialogs of the desktop ask, and nobody else does; those of Electron say nothing.
   await saveAs(4321,'9-nombre-completo','sin extension.circuitlab');const ours=await until(()=>named('Reemplazar el archivo'),portal?2500:8000);shot('10-pregunta-completo');
   check(portal?'con el nombre completo pregunta el escritorio, y nadie más':'pregunta también con el nombre completo',ours!==portal&&stored()===5678,`${ours} ${stored()}`);
   if(portal)x('key','Return');else{x('key','shift+Tab');await wait(300);x('key','space');}check('y lo reemplaza si la respuesta es sí',await until(()=>stored()===4321,8000),String(stored()));if(portal)check('sin preguntar otra vez',!named('Reemplazar el archivo'));await wait(500);
   // To open, the path is typed. The button is pressed with the mouse: in the dialogs of Electron, Enter cancels (electron/electron#54670).
   const third=path.join(os.tmpdir(),'clab-abrir.circuitlab');fs.copyFileSync(two,third);x('windowactivate','--sync',window_);x('key','ctrl+o');await shown('Abrir circuito');shot('11-abrir');x('key','ctrl+l');await wait(500);x('key','ctrl+a');x('type','--delay','40',third);await wait(1000);
   if(portal)x('key','Return');else{const place=named('Abrir circuito'),g=Object.fromEntries((x('getwindowgeometry','--shell',place)||'').split('\n').map(l=>l.split('=')));x('mousemove',String(+g.X+ +g.WIDTH-50),String(+g.Y+ +g.HEIGHT-28));x('click','1');}
   check('abre el archivo elegido en el diálogo',await until(async()=>(await project())?.file===path.basename(third),10000),JSON.stringify(await project().catch(e=>e.message)));shot('12-abierto');
   if(!portal){x('windowactivate','--sync',window_);x('key','ctrl+o');await shown('Abrir circuito');x('key','ctrl+l');await wait(500);x('key','ctrl+a');x('type','--delay','40',one);await wait(1000);x('key','Return');const opened=await until(async()=>(await project())?.file===path.basename(one),4000);console.log('  con Enter, el diálogo de Electron '+(opened?'abre':named('Abrir circuito')?'sigue abierto':'se cancela'));shot('13-con-enter');
    // The first Escape may only close the names that it suggests.
    for(let n=0;n<5&&named('Abrir circuito');n++){x('windowactivate','--sync',named('Abrir circuito'));x('key','Escape');await wait(600);}check('el diálogo se cierra con Escape',!named('Abrir circuito'));}
  }
  console.log(`  los diálogos tardaron ${waits.join(', ')} ms en aparecer`);
  x('windowactivate','--sync',window_);x('key','ctrl+q');check('Ctrl+Q cierra la ventana',await until(()=>closed!==null,10000),'sigue abierta');
 }else console.log('sin xdotool: no se prueban los diálogos');
}finally{if(closed===null)app.kill();}
process.exit(bad?1:0);
