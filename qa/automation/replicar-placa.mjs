// Rebuilds a KiCad board in CircuitLab using only automation commands, taking the original
// file as the specification, then compares the copy with the original.
// node qa/automation/replicar-placa.mjs <perfil de la app con --automation> <proyecto.kicad_pro> <carpeta de salida>
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {connect} from './cliente.mjs';
const root=new URL('../../dist/',import.meta.url).href;
const {readBoard,titleBlock}=await import(new URL('pcb/model.mjs',root).href);
const {find,findAll,unquote,numberOf}=await import(new URL('pcb/sexpr.mjs',root).href);

const [profile,pro,out]=process.argv.slice(2);
fs.mkdirSync(out,{recursive:true});
const pcbFile=pro.replace(/\.kicad_pro$/,'.kicad_pcb');
const original=readBoard(fs.readFileSync(pcbFile,'utf8'));
const cl=await connect(profile);
const steps=[];
const phase=async(name,fn)=>{const t=Date.now();let result,error;try{result=await fn();}catch(e){error=e.message;}const ms=Date.now()-t;steps.push({name,ms,result,error});console.log(`${name.padEnd(34)} ${String(ms).padStart(7)} ms ${error?'ERROR '+error:JSON.stringify(result).slice(0,240)}`);if(error)throw Error(name+': '+error);return result;};
const batch=async(name,commands)=>phase(name,async()=>{
 const r=await cl.batch(commands,{continueOnError:true}),failed=r.results.map((x,i)=>x.ok?null:{i,command:commands[i].command,args:JSON.stringify(commands[i].args).slice(0,160),error:x.error}).filter(Boolean);
 return {sent:commands.length,ok:r.results.filter(x=>x.ok).length,failed:failed.length,failures:failed.slice(0,8)};
});
const xy=p=>[p.x,p.y];

// 1. The schematic and the rules, without the board.
await phase('Abrir esquema y reglas',()=>cl.run('file.openKicad',{path:pro,board:false}));
// 2. A new two-layer board from the schematic: footprints with their nets.
const thickness=Number(find(find(original.head.find(h=>h[0]==='general')||['general'],'thickness')||[],'thickness')?.[1]||1.6);
await phase('Placa nueva desde el esquema',()=>cl.run('pcb.new',{copper:original.layers.filter(l=>l.name.endsWith('.Cu')).length,thickness,userLayers:original.layers.filter(l=>/^User\.\d$/.test(l.name)).length,fromSchematic:true}));
await phase('Rótulo de la placa',()=>cl.run('pcb.setup',{titleBlock:titleBlock(original)}));
// 3. The outline: the automatic rectangle goes, the original strokes come.
await phase('Borrar contorno automático',()=>cl.run('pcb.delete',{layer:'Edge.Cuts'}));
await batch('Textos de la placa',original.drawings.filter(g=>g.kind==='text').map(g=>({command:'pcb.text',args:{text:g.text,x:g.x,y:g.y,layer:g.layer,height:g.height,thickness:g.thickness,angle:g.angle,mirror:!!g.mirror,justify:(g.justify||[]).filter(w=>w!=='mirror').join(' ')}})));
await batch('Dibujar contorno y gráficos',original.drawings.filter(g=>g.kind!=='text').map(g=>({command:'pcb.draw',args:{kind:g.kind,layer:g.layer,width:g.width,...(g.a?{a:xy(g.a)}:{}),...(g.b?{b:xy(g.b)}:{}),...(g.m?{m:xy(g.m)}:{}),...(g.c?{c:xy(g.c),r:g.r}:{}),...(g.pts?{pts:g.pts.map(xy)}:{})}})));
// 4. Footprints that belong only to the board.
await batch('Colocar huellas solo de placa',original.footprints.filter(f=>!f.path).map(f=>({command:'pcb.placeFootprint',args:{lib:f.lib,ref:f.ref,value:f.value,x:f.x,y:f.y,rot:f.rot,side:f.layer}})));
// 5. Every footprint where the original has it, with its reference text.
const referenceOf=f=>{const p=findAll(f.raw,'property').find(q=>unquote(q[1])==='Reference');if(!p)return undefined;const at=find(p,'at'),effects=find(p,'effects');return {x:Number(at[1]),y:Number(at[2]),hidden:!!find(p,'hide')||!!(effects&&find(effects,'hide'))};};
const styleOf=(f,name)=>{const p=findAll(f.raw,'property').find(q=>unquote(q[1])===name);if(!p)return undefined;const at=find(p,'at'),fx=find(p,'effects'),font=fx&&find(fx,'font'),size=font&&find(font,'size'),th=font&&find(font,'thickness'),layer=unquote(find(p,'layer')?.[1]||'');return {x:Number(at?.[1]??0),y:Number(at?.[2]??0),angle:Number(at?.[3]??0),...(size?{size:Number(size[1])}:{}),...(th?{thickness:Number(th[1])}:{}),...(layer?{layer}:{}),justify:(find(fx||[],'justify')||[]).slice(1).filter(w=>w!=='mirror').join(' ')||'center',hidden:!!find(p,'hide')||!!(fx&&find(fx,'hide'))};};
await batch('Ubicar huellas y sus textos',original.footprints.map(f=>({command:'pcb.footprint',args:{ref:f.ref,x:f.x,y:f.y,rot:f.rot,side:f.layer,locked:!!f.locked,boardOnly:f.attrs.includes('board_only'),fields:Object.fromEntries(['Reference','Value'].map(n=>[n,styleOf(f,n)]).filter(([,v])=>v))}})));
const own=v=>Number.isFinite(v);
const indexOf=(f,p)=>f.pads.filter(q=>q.number===p.number).indexOf(p);
await batch('Ajustes propios de pads',[...new Map(original.footprints.flatMap(f=>f.pads.filter(p=>own(p.zoneConnect)||own(p.thermalGap)||own(p.thermalWidth)||own(p.clearance)).map(p=>[f.ref+'|'+p.number+'|'+indexOf(f,p),{command:'pcb.pad',args:{ref:f.ref,pad:p.number,index:indexOf(f,p),...(own(p.zoneConnect)?{zoneConnect:['none','thermal','solid','thru'][p.zoneConnect]}:{}),...(own(p.thermalGap)?{thermalGap:p.thermalGap}:{}),...(own(p.thermalWidth)?{thermalWidth:p.thermalWidth}:{}),...(own(p.clearance)?{clearance:p.clearance}:{})}}]))).values()]);
// 6. Copper: every segment and via exactly as in the original.
const segments=original.tracks.filter(t=>t.kind==='segment'),vias=original.tracks.filter(t=>t.kind==='via');
await batch('Rutear pistas',segments.map(t=>({command:'pcb.track',args:{points:[xy(t.a),xy(t.b)],layer:t.layer,width:t.width,net:t.net}})));
await batch('Agregar vías',vias.map(v=>({command:'pcb.via',args:{x:v.x,y:v.y,net:v.net,size:v.size,drill:v.drill}})));
// 7. Zones: copper pours and rule areas with their settings.
const zoneArgs=z=>{
 const fill=find(z.raw,'fill')||[],keep=find(z.raw,'keepout'),name=find(z.raw,'name');
 if(keep){const flag=k=>find(keep,k)?.[1]==='not_allowed';return {command:'pcb.keepout',args:{layers:z.layers,outline:z.outline.map(xy),tracks:flag('tracks'),vias:flag('vias'),copperpour:flag('copperpour'),pads:flag('pads'),footprints:flag('footprints'),name:name?unquote(name[1]):''}};}
 const connect=(find(z.raw,'connect_pads')||[]).slice(1).find(x=>!Array.isArray(x))||'thermal';
 return {command:'pcb.zone',args:{net:z.net,layers:z.layers,outline:z.outline.map(xy),clearance:z.clearance,minThickness:z.minThickness,priority:z.priority||0,connect,thermalGap:numberOf(fill,'thermal_gap',1,.5),thermalBridge:numberOf(fill,'thermal_bridge_width',1,.5),islands:find(fill,'island_removal_mode')?numberOf(fill,'island_removal_mode'):undefined,name:name?unquote(name[1]):'',fill:false}};
};
await batch('Zonas',original.zones.map(zoneArgs));
// 8. Fill, check, compare, save.
await phase('Rellenar zonas',()=>cl.run('pcb.fill'));
await phase('Conexiones',()=>cl.run('pcb.connectivity',{limit:20}));
const drc=await phase('DRC',()=>cl.run('pcb.drc',{limit:400}));
const compare=await phase('Comparar con la original',()=>cl.run('file.compareBoard',{path:pcbFile}));
await phase('Guardar copia',()=>cl.run('file.saveBoard',{path:path.join(out,path.basename(pcbFile).replace(/\.kicad_pcb$/,'_replica.kicad_pcb'))}));
await phase('Vista PCB',async()=>{await cl.run('view.mode',{mode:'pcb'});await cl.run('view.fit');return cl.run('view.capture',{path:path.join(out,'replica-pcb.png')});});
fs.writeFileSync(path.join(out,'replica-report.json'),JSON.stringify({steps,drc,compare},null,2));
console.log('\nInforme en',path.join(out,'replica-report.json'));
