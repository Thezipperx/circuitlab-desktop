// The same netlist in ngspice, the open reference. Where it is not installed, `ngspice` is null and the comparisons are
// skipped. On Windows only its console program will do: the other one opens a window and waits.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFile,spawnSync} from 'node:child_process';

const PROGRAM=process.platform==='win32'?'ngspice_con':'ngspice',found=spawnSync(PROGRAM,['--version'],{encoding:'utf8',timeout:20000,windowsHide:true});
export const version=found.error?null:/ngspice-[\d.]+/.exec(found.stdout+found.stderr)?.[0]||null;
const run=(args,cwd)=>new Promise(resolve=>execFile(PROGRAM,args,{cwd,maxBuffer:1<<26,timeout:120000,windowsHide:true},(error,out,err)=>resolve(out+err+(error?.killed?' (tardó demasiado)':''))));
/** The vectors of a binary file of results, by name and in lower case. Of what is complex, as an AC analysis gives, its size. */
function readRaw(data){
 const mark=data.indexOf('Binary:');if(mark<0)return {};
 const start=data.indexOf('\n',mark)+1,head=data.subarray(0,mark).toString('latin1').replaceAll('\r',''),count=Number(/No\. Variables:\s*(\d+)/.exec(head)[1]),points=Number(/No\. Points:\s*(\d+)/.exec(head)[1]),wide=/Flags:.*complex/.test(head)?2:1,vectors={};
 // With an error in the netlist, all it writes are its constants.
 if(/Plotname: constants/i.test(head))return {};
 head.slice(head.indexOf('\nVariables:\n')+12).trim().split('\n').slice(0,count).forEach((line,k)=>{const values=vectors[line.trim().split(/\s+/)[1].toLowerCase()]=new Array(points);for(let i=0;i<points;i++){const at=start+8*wide*(i*count+k);values[i]=wide>1?Math.hypot(data.readDoubleLE(at),data.readDoubleLE(at+8)):data.readDoubleLE(at);}});
 return vectors;
}
/** Runs netlists, {name: text}, and gives {name: {vectors, log, value(node, time)}}. */
export const ngspice=!version?null:async decks=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'clab-ngspice-')),names=Object.keys(decks),out={};let next=0;
 const work=async()=>{while(next<names.length){const i=next++,raw=path.join(folder,i+'.raw');fs.writeFileSync(path.join(folder,i+'.cir'),decks[names[i]]);const log=await run(['-b','-r',i+'.raw',i+'.cir'],folder),vectors=fs.existsSync(raw)?readRaw(fs.readFileSync(raw)):{};out[names[i]]={vectors,log,value:(node,time)=>valueAt(vectors,node,time,log)};}};
 try{await Promise.all(Array.from({length:Math.min(names.length,os.availableParallelism())},work));}finally{fs.rmSync(folder,{recursive:true,force:true});}
 return out;
};
/** A node as it was at an instant, between the two points around it; without a time, the last one. */
function valueAt(vectors,node,time,log){
 const values=vectors[node.toLowerCase()]??vectors[`v(${node.toLowerCase()})`],at=vectors.time;if(!values)throw Error('ngspice no tiene '+node+'. Tiene: '+Object.keys(vectors).slice(0,20).join(' ')+'\n'+log.slice(-600));
 if(time===undefined||!at)return values.at(-1);let low=0,high=at.length-1;if(time<=at[0])return values[0];if(time>=at[high])return values[high];while(high-low>1){const middle=(low+high)>>1;if(at[middle]<=time)low=middle;else high=middle;}
 return values[low]+(values[high]-values[low])*(time-at[low])/(at[high]-at[low]||1);
}
