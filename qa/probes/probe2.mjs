import {simulate} from '../../dist/engine.mjs';
import {examples,loadExample} from '../../dist/examples.mjs';
let ok=0,fail=[],diff=[];const t0=performance.now();
for(const e of examples){if(e.available===false)continue;const p=loadExample(e.id);let a,b;
 const o={mode:'transient',duration:p.simulation?.duration??.02,steps:Math.min(p.simulation?.steps??400,400),faults:true,captureEvents:false};
 try{a=simulate(p,{...o,semiconductors:'ideal'});}catch(err){fail.push([e.id,'ideal',err.message.slice(0,80)]);continue;}
 try{b=simulate(p,{...o,semiconductors:'physical'});ok++;
  for(const c of p.components){const x=a.readings[c.id],y=b.readings[c.id];if(!x||!y)continue;const d=Math.abs(x.voltage-y.voltage),m=Math.max(Math.abs(x.voltage),Math.abs(y.voltage),1);if(d/m>.35)diff.push(e.id+':'+c.ref+' '+x.voltage.toFixed(3)+' vs '+y.voltage.toFixed(3));}
 }catch(err){fail.push([e.id,'physical',err.message.slice(0,100)]);}
}
console.log('ok physical',ok,'fail',fail.length,'ms',Math.round(performance.now()-t0));console.log(fail.slice(0,20));console.log('diffs',diff.length,diff.slice(0,40));
