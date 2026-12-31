// La eficiencia de los 376 ejemplos y de los dieciséis circuitos grandes, cada uno en su proceso: ninguno puede fallar, pasarse de tiempo ni
// llenar la memoria. Con --corrido, además, cada ejemplo que se repite se calcula de corrido con pasos muy cortos, y se compara parte por parte.
// Uso: node qa/azar/eficiencia-ejemplos.mjs [--grandes | --corrido] [--a-la-vez=8] [ejemplo…]
import {spawn} from 'node:child_process';import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const D=path.resolve(import.meta.dirname,'../../dist'),im=f=>import(pathToFileURL(path.join(D,f))),args=process.argv.slice(2),flag=name=>args.includes('--'+name),SECONDS=100,MEGABYTES=700;
const read=async id=>{const file=path.join(D,'circuitos',id+'.circuitlab');return fs.existsSync(file)?(await im('project.mjs')).validateProject(JSON.parse(fs.readFileSync(file,'utf8'))):(await im('examples.mjs')).loadExample(id);};
const energy=r=>r?.effect?.energy??r?.energy??0,own=new Set(['capacitor','electrolytic','inductor','transformer','transformer2']);
/** The same circuit calculated on and on: first until it settles, and then for long, with 600 samples in each period. */
async function straight(p,o,m){
 const {simulate}=await im('engine.mjs'),{cycleOf}=await im('efficiency.mjs'),{withBlocks}=await im('blocks.mjs'),c=cycleOf(withBlocks(p).components),T=m.period,ratio=c?c.fastest*c.period:1;if(!m.settled||!T||ratio>20||m.time/T>5000)return null;
 let state=null;const run=(cycles,per)=>{let left=Math.round(cycles*per),r;while(left>0){const n=Math.min(left,40000);r=simulate(p,{...o,mode:'transient',faults:false,timestep:'adaptive',compactCapture:true,duration:n*T/per,steps:n,initialState:state});state=r.state;left-=n;}return r;};
 const a=run(Math.ceil(m.time/T),Math.ceil(60*ratio)),turns=c?.whole?120:200,b=run(turns,Math.ceil(600*ratio)),parts=p.components.filter(q=>!own.has(q.type)&&m.parts.some(x=>x.id===q.id)).map(q=>({ref:q.ref,real:(energy(b.readings[q.id])-energy(a.readings[q.id]))/(turns*T),said:m.parts.find(x=>x.id===q.id).power})),input=parts.reduce((s,q)=>s+Math.max(0,-q.real),0);
 return parts.map(q=>({...q,off:Math.abs(q.real-q.said)/input})).sort((x,y)=>y.off-x.off)[0];
}
if(args[0]==='uno'){
 const p=await read(args[1]),s=p.simulation||{},o={semiconductors:s.semiconductors,integration:s.integration,initialConditions:s.initialConditions},{measurePower}=await im('efficiency.mjs'),from=performance.now(),m=measurePower(p,{simulation:o}),ms=performance.now()-from,bad=m.parts.some(q=>!Number.isFinite(q.power));
 console.log(JSON.stringify({ms:Math.round(ms),mb:Math.round(process.resourceUsage().maxRSS/1024),settled:m.settled,bad,worst:args[2]?await straight(p,o,m):null}));process.exit();
}
const names=args.filter(a=>!a.startsWith('--')),ids=names.length?names:[...(flag('grandes')?[]:(await im('examples.mjs')).examples),...(flag('corrido')?[]:(await im('large-examples.mjs')).largeExamples)].map(e=>e.id),many=Number(args.find(a=>a.startsWith('--a-la-vez='))?.slice(11)||8),out=[];let next=0;
const one=id=>new Promise(done=>{let text='',wrong='';const child=spawn(process.execPath,['--max-old-space-size=4096',import.meta.filename,'uno',id,...(flag('corrido')?['si']:[])]),late=setTimeout(()=>child.kill(),(flag('corrido')?300:SECONDS*2)*1000);child.stdout.on('data',d=>text+=d);child.stderr.on('data',d=>wrong+=d);child.on('exit',()=>{clearTimeout(late);let r;try{r=JSON.parse(text);}catch{r={error:/out of memory/.test(wrong)?'se quedó sin memoria':/Error: .*/.exec(wrong)?.[0]||'no terminó'};}out.push({id,...r});done();});});
await Promise.all(Array.from({length:many},async()=>{while(next<ids.length)await one(ids[next++]);}));
const failed=out.filter(r=>r.error&&!(flag('corrido')&&r.error==='no terminó')||r.bad||r.ms>SECONDS*1000||r.mb>MEGABYTES&&!flag('corrido'));for(const r of failed)console.log('✖',r.id,r.error||`${r.ms} ms · ${r.mb} MB${r.bad?' · números inválidos':''}`);
console.log(`${out.length} circuitos · ${failed.length} fallas · ${out.filter(r=>r.settled===false).length} sin estabilizarse · el más lento, ${Math.round(Math.max(...out.map(r=>r.ms||0))/1000)} s · el de más memoria, ${Math.max(...out.map(r=>r.mb||0))} MB`);
if(flag('corrido')){const seen=out.filter(r=>r.worst).sort((a,b)=>b.worst.off-a.worst.off);console.log(`${seen.length} comparados con el cálculo de corrido · ${seen.filter(r=>r.worst.off<=.01).length} dentro del 1 % de la entrada en todas sus partes`);for(const r of seen.filter(r=>r.worst.off>.01))console.log(`  ${r.id} · ${r.worst.ref}: ${r.worst.real.toPrecision(4)} W de corrido, ${r.worst.said.toPrecision(4)} W medido (${(100*r.worst.off).toFixed(1)} %)`);}
process.exitCode=failed.length?1:0;
