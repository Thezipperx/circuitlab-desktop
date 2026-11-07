// Rebuilds a KiCad board in CircuitLab through the automation commands only, then checks the copy
// against the original the way a fabricator would see it: CircuitLab's own comparison, KiCad's DRC
// with schematic parity on both, and every Gerber layer and the drill file compared by content.
//
// node qa/automation/verificar-replica.mjs <proyecto.kicad_pro> <carpeta de salida> [--exe=CircuitLab.exe]
//
// The app starts hidden with a scratch profile, so the profile of the person using it is never touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../..');
const [project,outArg]=process.argv.slice(2).filter(a=>!a.startsWith('--'));
const exeArg=process.argv.find(a=>a.startsWith('--exe='))?.slice(6);
if(!project||!outArg){console.error('Uso: node qa/automation/verificar-replica.mjs <proyecto.kicad_pro> <carpeta de salida> [--exe=CircuitLab.exe]');process.exit(2);}
const out=path.resolve(outArg),source=path.dirname(path.resolve(project)),base=path.basename(project).replace(/\.kicad_pro$/,'');
const cli=[path.join(process.env.LOCALAPPDATA||'','Programs/KiCad/10.0/bin/kicad-cli.exe'),path.join(process.env.ProgramFiles||'','KiCad/10.0/bin/kicad-cli.exe'),'kicad-cli'].find(p=>p==='kicad-cli'||fs.existsSync(p));
fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out,{recursive:true});

// 1. CircuitLab, hidden, with its own profile and automation on.
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'circuitlab-replica-'));
const exe=exeArg||path.join(root,'node_modules/electron/dist/electron.exe');
const app=spawn(exe,[...(exeArg?[]:[root]),'--automation','--hidden','--user-data-dir='+profile],{stdio:'ignore'});
const node=(script,args)=>execFileSync(process.execPath,[path.join(here,script),...args],{encoding:'utf8',maxBuffer:64e6,stdio:['ignore','pipe','pipe']});
const summary={project:path.resolve(project)};
try{
 console.log('Rehaciendo la placa con comandos…');
 console.log(node('replicar-placa.mjs',[profile,path.resolve(project),path.join(out,'copia')]).trim());
 const report=JSON.parse(fs.readFileSync(path.join(out,'copia','replica-report.json'),'utf8'));
 summary.circuitlab={identical:report.compare.identical,drc:{errors:report.drc.errors,warnings:report.drc.warnings},seconds:Math.round(report.steps.reduce((s,x)=>s+x.ms,0)/100)/10};
}finally{app.kill();}

// 2. KiCad on both boards, each next to the same schematic and rules.
const copyProject=dir=>{fs.mkdirSync(dir,{recursive:true});for(const f of fs.readdirSync(source))if(/\.(kicad_sch|kicad_pro|kicad_dru|kicad_sym)$|^(fp|sym)-lib-table$/.test(f))fs.copyFileSync(path.join(source,f),path.join(dir,f));for(const lib of fs.readdirSync(source).filter(f=>f.endsWith('.pretty')))fs.cpSync(path.join(source,lib),path.join(dir,lib),{recursive:true});};
const original=path.join(out,'kicad','original'),replica=path.join(out,'kicad','copia');
copyProject(original);copyProject(replica);
fs.copyFileSync(path.join(source,base+'.kicad_pcb'),path.join(original,base+'.kicad_pcb'));
fs.copyFileSync(path.join(out,'copia',base+'_replica.kicad_pcb'),path.join(replica,base+'.kicad_pcb'));
summary.kicad={};
for(const [name,dir]of [['original',original],['copia',replica]]){
 const board=path.join(dir,base+'.kicad_pcb');
 execFileSync(cli,['pcb','drc','--format','json','--severity-all','--schematic-parity','--refill-zones','--save-board','-o',path.join(dir,'drc.json'),board],{stdio:'ignore'});
 const drc=JSON.parse(fs.readFileSync(path.join(dir,'drc.json'),'utf8'));
 summary.kicad[name]={violations:drc.violations.length,unconnected:(drc.unconnected_items||[]).length,parity:(drc.schematic_parity||[]).length};
 fs.mkdirSync(path.join(dir,'gerber'),{recursive:true});
 execFileSync(cli,['pcb','export','gerbers','-o',path.join(dir,'gerber')+path.sep,board],{stdio:'ignore'});
 execFileSync(cli,['pcb','export','drill','-o',path.join(dir,'gerber')+path.sep,board],{stdio:'ignore'});
}
// 3. Fabrication files, compared by what they draw.
const gerbers=execFileSync(process.execPath,['--max-old-space-size=8192',path.join(here,'comparar-gerber.mjs'),path.join(original,'gerber'),path.join(replica,'gerber')],{encoding:'utf8',maxBuffer:64e6});
const tally=/mismo contenido: (\d+) · distintas: (\d+)/.exec(gerbers);
const drill=f=>fs.readFileSync(f,'utf8').split('\n').filter(l=>!/CreationDate|DRILL file|FORMAT|GenerationSoftware/.test(l)).join('\n');
summary.gerber={same:Number(tally?.[1]),different:Number(tally?.[2]),drillIdentical:drill(path.join(original,'gerber',base+'.drl'))===drill(path.join(replica,'gerber',base+'.drl'))};
fs.writeFileSync(path.join(out,'gerber.txt'),gerbers);
fs.writeFileSync(path.join(out,'resumen.json'),JSON.stringify(summary,null,2));
console.log('\n'+gerbers.trim()+'\n');
console.log(JSON.stringify(summary,null,2));
fs.rmSync(profile,{recursive:true,force:true});
const ok=summary.circuitlab.identical&&summary.kicad.copia.violations===summary.kicad.original.violations&&summary.kicad.copia.unconnected===summary.kicad.original.unconnected&&summary.kicad.copia.parity===summary.kicad.original.parity&&!summary.gerber.different&&summary.gerber.drillIdentical;
console.log(ok?'\nLa copia es la misma placa.':'\nLa copia difiere: ver el informe.');
process.exitCode=ok?0:1;
