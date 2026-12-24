import {pathToFileURL} from 'node:url';
const old=process.argv[2];
const load=async base=>({simulate:(await import(pathToFileURL(base+'/engine.mjs').href)).simulate,examples:await import(pathToFileURL(base+'/examples.mjs').href),catalog:await import(pathToFileURL(base+'/catalog.mjs').href)});
const nw=await load(process.cwd()+'/dist'),od=await load(old);
const ladder=m=>{const cs=[],mk=m.catalog.makeComponent;let id=0;const add=(t,x,y,r,v)=>{const c={...mk(t,x,y,[]),id:'c'+(++id),ref:'X'+id,rotation:r};if(v!==undefined)c.value=v;cs.push(c);};add('ac',-100,0,0,5);for(let i=0;i<30;i++){add('resistor',i*100,0,0,1000);add('capacitor',i*100+50,50,90,1e-7);add('ground',i*100+50,130);}add('ground',-150,30);return {version:1,id:'t',name:'t',description:'',components:cs,wires:[]};};
const time=(f,n=3)=>{f();let best=Infinity;for(let i=0;i<n;i++){const t=performance.now();f();best=Math.min(best,performance.now()-t);}return best;};
const opts={mode:'transient',duration:.02,steps:2000,faults:false};
const a=time(()=>od.simulate(ladder(od),opts)),b=time(()=>nw.simulate(ladder(nw),opts));
console.log('Escalera RC 92 comp, 2000 pasos: 0.16',a.toFixed(0),'ms | 0.17',b.toFixed(0),'ms | x',(a/b).toFixed(2));
for(const id of ['rc','rectifier','component-555','component-npn']){const p1=od.examples.loadExample(id),p2=nw.examples.loadExample(id),o={mode:'transient',duration:.02,steps:400,faults:false};const x=time(()=>od.simulate(p1,o)),y=time(()=>nw.simulate(p2,o)),z=time(()=>nw.simulate(p2,{...o,semiconductors:'physical'}));console.log(id,'0.16',x.toFixed(1),'| 0.17 ideal',y.toFixed(1),'| 0.17 fisico',z.toFixed(1));}
