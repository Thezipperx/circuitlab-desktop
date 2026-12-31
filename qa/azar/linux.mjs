// Compila y corre muchos programas en el Ubuntu de WSL, todos a la vez, y devuelve lo que escribió cada uno.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
/** `sources` es [[nombre, código]…] y `command` dice cómo se compila {} y cómo se corre: [compilar, correr]. */
export function runAll(sources,ending,[compile,run]){
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'circuitlab-azar-'));
 try{
  for(const [name,text]of sources)fs.writeFileSync(path.join(folder,name+ending),text);
  fs.writeFileSync(path.join(folder,'go.sh'),`cd "$(dirname "$0")"\nls *${ending} | sed "s/\\${ending}$//" | xargs -P "$(nproc)" -I{} sh -c '${compile} {}${ending} -o /tmp/azar_{} 2>{}.err && ${run} /tmp/azar_{} > {}.out 2>&1; echo $? > {}.rc; rm -f /tmp/azar_{}'\n`);
  const there='/mnt/'+folder.replaceAll('\\','/').replace(/^([A-Z]):/,(_,d)=>d.toLowerCase());execFileSync('wsl',['-d',process.env.DISTRO||'Ubuntu-24.04','--','bash',there+'/go.sh'],{env:{...process.env,MSYS_NO_PATHCONV:'1'}});
  const read=(name,end)=>{try{return fs.readFileSync(path.join(folder,name+end),'utf8');}catch{return '';}};
  return new Map(sources.map(([name])=>[name,{code:Number(read(name,'.rc')),out:read(name,'.out').replaceAll('\r',''),errors:read(name,'.err')}]));
 }finally{fs.rmSync(folder,{recursive:true,force:true});}
}
/** Lo que escribió el compilador de verdad contra lo que escribe el programa. `run(código)` da {text, error}. */
export function compare(list,real,run,tool){
 let same=0,refused=0;const different=[],skipped=[];
 for(const [name,source]of list){
  const {code,out,errors}=real.get(name);if(code||/ error: /.test(errors)){skipped.push(name);continue;}
  try{const {text,error}=run(source);if(text===out){same++;continue;}const a=out.split('\n'),b=text.split('\n'),k=a.findIndex((line,i)=>line!==b[i]);different.push([name,`línea ${k}: ${tool} ${a[k]} · acá ${b[k]}`,error?JSON.stringify(error).slice(0,200):'']);}
  // Lo que el compilador de acá dice que no admite no es una diferencia.
  catch(error){if(/partido en más de 8 bytes/.test(error.message)){refused++;continue;}different.push([name,'no compila: '+error.message,error.line?(source.split('\n')[error.line-1]||'').trim().slice(0,140):'']);}
 }
 console.log(`${same} iguales a ${tool}, ${different.length} distintos, ${skipped.length} que ${tool} no corre y ${refused} que acá no se admiten.`);for(const line of different.slice(0,40))console.log(...line);if(different.length)process.exitCode=1;
}
