// Writes the command reference of AUTOMATIZACION.md from the command registry itself, so the
// document always lists what the app accepts. node qa/automation/documentar.mjs
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {commandList} from '../../dist/automation.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const require=createRequire(import.meta.url);
const {createAutomation}=require(path.join(root,'desktop/automation.cjs'));
// The commands that also touch files live in the desktop process: ask it for them with a stand-in window.
const web={isDestroyed:()=>false,executeJavaScript:async()=>({ok:true,result:[]})};
const host=await createAutomation({app:{getVersion:()=>'',on(){}},window:()=>({webContents:web}),ready:Promise.resolve(),readKicadBundle:async()=>({}),atomicWrite:async()=>{},profileRoot:root}).list();
const all=[...host,...commandList()];
const cell=v=>String(v??'').replace(/\|/g,'\\|').replace(/\n/g,' ');
const groups=new Map();
for(const c of all){const g=c.name.split('.')[0];if(!groups.has(g))groups.set(g,[]);groups.get(g).push(c);}
const title={file:'Archivos',project:'Proyecto',library:'Biblioteca',schematic:'Esquema',blocks:'Bloques propios',edit:'Deshacer',simulation:'Simulación',firmware:'Programas de las placas',board:'Placa de KiCad',view:'Vista',app:'Estado',help:'Ayuda'};
let md='';
for(const g of [...Object.keys(title).filter(g=>groups.has(g)),...[...groups.keys()].filter(g=>!title[g])]){
 const list=groups.get(g);
 md+=`\n### ${title[g]||g}\n\n| Comando | Qué hace | Control de la interfaz | Parámetros |\n|---|---|---|---|\n`;
 for(const c of list){
  const params=Object.entries(c.params||{}).map(([k,v])=>`\`${k}\`: ${cell(v)}`).join('<br>')||'—';
  md+=`| \`${c.name}\` | ${cell(c.summary)} | ${c.ui?cell(c.ui):'—'}${c.gap?`<br>*Sin control:* ${cell(c.gap)}`:''} | ${params} |\n`;
 }
}
const file=path.join(root,'AUTOMATIZACION.md'),start='<!-- comandos:inicio -->',end='<!-- comandos:fin -->';
const doc=fs.readFileSync(file,'utf8');
if(!doc.includes(start)||!doc.includes(end))throw Error('AUTOMATIZACION.md no tiene los marcadores de la tabla.');
fs.writeFileSync(file,doc.slice(0,doc.indexOf(start)+start.length)+'\n'+md+'\n'+doc.slice(doc.indexOf(end)));
console.log(`${all.length} comandos documentados en AUTOMATIZACION.md`);
