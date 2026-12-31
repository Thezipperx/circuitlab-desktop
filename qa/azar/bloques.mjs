// Una selección al azar de cada ejemplo se convierte en bloque y se vuelve a desarmar: todo tiene que medir lo mismo que antes, y
// entrar y salir del bloque no puede mover nada. Uso: node qa/azar/bloques.mjs [primero] [cantidad] [v, para ver los rechazos]
// Con GRANDES=1, sobre los dieciséis circuitos grandes, con hasta cuarenta partes por bloque.
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const D=process.env.DIST||path.resolve(import.meta.dirname,'../../dist'),im=f=>import(pathToFileURL(path.join(D,f)));
const {examples,loadExample}=await im('examples.mjs'),{simulate}=await im('engine.mjs'),{makeBlock,openBlock,enterBlock,wholeOf,planBlock}=await im('block-edits.mjs'),{validateProject}=await im('project.mjs');
let seed=Number(process.argv[2]||1);const many=Number(process.argv[3]||40),rnd=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};
const drawing=new Set(['ground','netlabel','note']);let made=0,refused=0,opened=0,refusedOpen=0,bad=0;const why={};
const meas=p=>{try{return simulate(p,{mode:'transient',duration:large?.0004:.002,steps:40,cables:'ideal'});}catch(e){return {error:e.message};}};
const large=!!process.env.GRANDES,read=id=>large?JSON.parse(fs.readFileSync(path.join(D,'circuitos',id+'.circuitlab'),'utf8')):loadExample(id),list=large?(await im('large-examples.mjs')).largeExamples:examples.filter(e=>!/^fw-|arduino|esp|pico/.test(e.id));
for(let k=0;k<many;k++){
 const e=list[Math.floor(rnd()*list.length)],p=validateProject(read(e.id)),parts=p.components.filter(c=>!drawing.has(c.type));if(parts.length<2)continue;
 const near=parts[Math.floor(rnd()*parts.length)],n=1+Math.floor(rnd()*Math.min(large?40:6,parts.length-1)),ids=new Set([...parts].sort((a,b)=>Math.hypot(a.x-near.x,a.y-near.y)-Math.hypot(b.x-near.x,b.y-near.y)).slice(0,n).map(c=>c.id));
 if(rnd()<.5)for(const c of p.components)if(drawing.has(c.type)&&rnd()<.4)ids.add(c.id);
 let b;try{b=makeBlock(p,ids,{name:'Prueba'});made++;}catch(err){refused++;why[err.message.slice(0,60)]=(why[err.message.slice(0,60)]||0)+1;if(process.argv[4])console.log(e.id,[...ids].map(i=>p.components.find(c=>c.id===i).ref).join(),err.stack.split('\n').slice(0,4).join(' | '));continue;}
 validateProject(JSON.parse(JSON.stringify(b.project)));
 const compare=(q,name,map)=>{const a=meas(p),c=meas(q);if(a.error||c.error){if(!!a.error!==!!c.error){bad++;console.log('DISTINTO',e.id,name,a.error,'//',c.error);}return;}
  // The last digits of the voltage of a large capacitor are a current: in a large circuit it is measured against the largest one that there is.
  let top=0;if(large)for(const row of a.series)for(const part of parts)top=Math.max(top,Math.abs(row.readings[part.id].current||0));
  for(const part of parts){const id=map(part.id);let w=0,at=0;for(const [i,row]of a.series.entries()){const u=row.readings[part.id],v=c.series[i]?.readings[id];if(!v){w=Infinity;break;}const d=Math.max(Math.abs(u.voltage-v.voltage)/(1e-6+Math.abs(u.voltage)),Math.abs((u.current||0)-(v.current||0))/(1e-7+1e-3*top+Math.abs(u.current||0)));if(d>w){w=d;at=i;}}if(w>1e-3){bad++;console.log('DISTINTO',e.id,name,part.ref,w.toExponential(2),at,JSON.stringify([a.series[at].readings[part.id].voltage,c.series[at]?.readings[id]?.voltage]));break;}}};
 compare(b.project,'bloque',id=>ids.has(id)?b.id+'/'+id:id);
 const inside=enterBlock(b.project,b.id),back=wholeOf(inside);if(JSON.stringify(back.components.map(c=>[c.id,c.x,c.y]))!==JSON.stringify(b.project.components.map(c=>[c.id,c.x,c.y]))||JSON.stringify(back.wires)!==JSON.stringify(b.project.wires)){bad++;console.log('ENTRAR Y SALIR',e.id);}
 let o;try{o=openBlock(b.project,b.id);opened++;}catch(err){refusedOpen++;why['abrir: '+err.message.slice(0,60)]=(why['abrir: '+err.message.slice(0,60)]||0)+1;if(process.argv[4])console.log('ABRIR',e.id,err.stack.split('\n').slice(0,4).join(' | '));continue;}
 const by=new Map(o.project.components.map(c=>[c.ref,c.id]));compare(o.project,'desarmado',id=>{const c=p.components.find(q=>q.id===id);return ids.has(id)?by.get(c.ref):id;});
}
console.log({made,refused,opened,refusedOpen,bad},why);
