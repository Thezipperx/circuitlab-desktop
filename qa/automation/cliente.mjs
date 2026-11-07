// Small client for CircuitLab's automation server: reads automation.json from a profile and sends commands.
import fs from 'node:fs';
import path from 'node:path';
export async function connect(profile,{timeout=60000}={}){
 const file=path.join(profile,'automation.json'),until=Date.now()+timeout;
 while(!fs.existsSync(file)){if(Date.now()>until)throw Error('La app no abrió la automatización en '+profile);await new Promise(r=>setTimeout(r,250));}
 const info=JSON.parse(fs.readFileSync(file,'utf8'));
 const call=async(route,body)=>{
  const r=await fetch(info.url+route,{method:body?'POST':'GET',headers:{authorization:'Bearer '+info.token,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  return r.json();
 };
 return {
  info,
  commands:async()=>(await call('/commands')).result,
  run:async(command,args={})=>{const t=Date.now(),j=await call('/run',{command,args});if(!j.ok)throw Error(`${command}: ${j.error}`);return Object.assign(j.result??{},{});},
  try:async(command,args={})=>call('/run',{command,args}),
  batch:async(commands,options={})=>call('/batch',{commands,...options}),
 };
}
