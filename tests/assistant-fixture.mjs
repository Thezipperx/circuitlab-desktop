// CircuitLab Studio as an assistant sees it, without a window: the real commands over a circuit in memory, the
// real channel of the desktop process and the real MCP server.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {installAutomation,runCommand} from '../dist/automation.mjs';
import {loadExample} from '../dist/examples.mjs';
import {validateProject} from '../dist/project.mjs';
import {KicadImport} from '../dist/kicad/open.mjs';
const require=createRequire(import.meta.url),{createAutomation}=require('../desktop/automation.cjs'),{atomicWrite,readProjectFile}=require('../desktop/security.cjs');

/** An editor without a window: a circuit, its history and the KiCad reader. `more` adds what a window would have. */
export function editor(id='rc',more={}){
 const state={project:id?loadExample(id):null,undo:[],redo:[],target:{},saved:null},keep=()=>{state.undo.push(JSON.stringify(state.project));state.redo=[];};
 const load=p=>{keep();state.project=validateProject(p);},move=(from,to,steps)=>{let n=0;while(n<steps&&from.length){to.push(JSON.stringify(state.project));state.project=JSON.parse(from.pop());n++;}return n;};
 const host={project:()=>state.project,result:()=>null,kicad:new KicadImport({toast(){},load}),load,edit:change=>{keep();change();},replace:p=>{keep();state.project=p;},undo:n=>move(state.undo,state.redo,n),redo:n=>move(state.redo,state.undo,n),saved:file=>{state.saved=file;},...(typeof more==='function'?more(state):more)};
 installAutomation(host,state.target);
 const run=async(name,args)=>{const reply=await runCommand(name,args);if(!reply.ok)throw Error(reply.error);return JSON.parse(JSON.stringify(reply.result));},refuse=async(name,args)=>{const reply=await runCommand(name,args);if(reply.ok)throw Error(name+' no falló.');return reply.error;};
 return {state,run,refuse};
}
export const folder=()=>fs.mkdtempSync(path.join(os.tmpdir(),'clab-auto-'));
/** The desktop process, with a page that is the editor above. */
export async function desktop({id='rc',more,slow=null,options={}}={}){
 const {state,run}=editor(id,more),profileRoot=folder(),listeners=[],app={getVersion:()=>'9.9.9',on:(event,fn)=>listeners.push([event,fn])},log=[];let file=null,quits=0;
 // Drawing a frame needs a window; the rest of the commands do not.
 globalThis.requestAnimationFrame??=fn=>setTimeout(fn,0);
 const web={isDestroyed:()=>false,executeJavaScript:async code=>{log.push(code.slice(0,90));if(slow)await slow(code);return JSON.parse(JSON.stringify(await new Function('globalThis','return '+code)(state.target)??null));},invalidate(){},capturePage:async()=>({toPNG:()=>Buffer.from('png'),getSize:()=>({width:2,height:1})}),printToPDF:async()=>Buffer.from('%PDF-1.7')};
 const automation=createAutomation({app,window:()=>({webContents:web}),ready:Promise.resolve(),readKicadBundle:async()=>({sheets:[]}),readFile:readProjectFile,atomicWrite,profileRoot,currentFile:{get:()=>file,set:f=>{file=f;}},quit:()=>{quits++;}});
 const info=await automation.serve(0,options);
 const ask=async(route,{token=info.token,body,headers={}}={})=>{const r=await fetch(info.url+route,{method:body?'POST':'GET',headers:{...(token?{authorization:'Bearer '+token}:{}),'content-type':'application/json',...headers},body:body&&JSON.stringify(body)});return {status:r.status,...await r.json()};};
 return {state,run,info,profileRoot,automation,ask,log,web,command:(command,args)=>ask('/run',{body:{command,args}}),file:()=>file,quits:()=>quits,close:async()=>{for(const [e,fn]of listeners)if(e==='will-quit')fn();await automation.stop();}};
}
/** An assistant that speaks with the MCP server through its input and output. */
export function assistant(profile,{env={}}={}){
 const child=spawn(process.execPath,[path.resolve('desktop/mcp.cjs')],{stdio:['pipe','pipe','pipe'],env:{...process.env,CIRCUITLAB_PROFILE:profile,...env}}),waiting=new Map(),lines=[];let buffer='',n=0;
 child.stdout.on('data',d=>{buffer+=d;let i;while((i=buffer.indexOf('\n'))>=0){const m=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1);lines.push(m);if(m.id!==undefined&&waiting.has(m.id)){waiting.get(m.id)(m);waiting.delete(m.id);}}});
 const write=message=>child.stdin.write((typeof message==='string'?message:JSON.stringify(message))+'\n'),send=(id,method,params)=>new Promise(resolve=>{waiting.set(id,resolve);write({jsonrpc:'2.0',id,method,...(params===undefined?{}:{params})});});
 const rpc=(method,params)=>send(++n,method,params),modern={'io.modelcontextprotocol/protocolVersion':'2026-07-28','io.modelcontextprotocol/clientCapabilities':{}};
 return {child,write,send,rpc,lines,call:(name,args)=>rpc('tools/call',{name,arguments:args}),modern:(method,params={},meta={})=>rpc(method,{...params,_meta:{...modern,...params._meta,...meta}}),
  value:reply=>JSON.parse(reply.result.content[0].text),until:async(test,limit=4000)=>{const end=Date.now()+limit;while(!test()){if(Date.now()>end)throw Error('No llegó lo que se esperaba.');await new Promise(r=>setTimeout(r,10));}},
  close:()=>new Promise(resolve=>{if(child.exitCode!==null)return resolve(child.exitCode);child.once('exit',resolve);child.stdin.end();})};
}
