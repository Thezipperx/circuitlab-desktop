import test from 'node:test';
import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';
import {loadExample} from '../dist/examples.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {validateProject} from '../dist/project.mjs';
import {waveRange} from '../dist/sampling.mjs';
import {nextStep,scaleSteps,timeSteps,windowWithin} from '../dist/instrument.mjs';
import {captureSimulation,restoreSimulation,normalizeSimulation} from '../dist/settings.mjs';
import {appendTrace,viewTrace,HISTORY} from '../dist/live.mjs';
import {instrumentFixture} from './instrument-fixture.mjs';
const near=(a,b,d=1e-9)=>assert.ok(Math.abs(a-b)<=d,`${a} != ${b}`);
const rc=()=>{const p=loadExample('rc'),r=simulate(p,{mode:'transient',duration:.02,steps:400}),id=type=>p.components.find(c=>c.type===type).id,d=instrumentFixture(p,r,{a:id('ac'),b:id('capacitor')});d.context.chips=true;d.iv.bind(d.draw,()=>{});d.draw();return {...d,p,r};};
const supply=()=>{const p=validateProject(buildProject({name:'5 V',parts:[{type:'dc',ref:'V1',value:5,pins:['A','GND']},{type:'ac',ref:'V2',value:.02,frequency:100,pins:['B','A']},{type:'resistor',ref:'R1',value:1000,pins:['B','GND']}]}).project),r=simulate(p,{mode:'transient',duration:.05,steps:1000}),id=ref=>p.components.find(c=>c.ref===ref).id,d=instrumentFixture(p,r,{a:id('V1'),b:id('R1')});d.context.chips=true;d.get('measure-channel').value='B';d.iv.bind(d.draw,()=>{});d.draw();return {...d,p,r};};
// The place of a point of the screen, from 0 to 1, as the pointer gives it.
const at=(d,x,y,more={})=>{const f=d.iv.frame,g=f.panels[0].g;return {button:0,clientX:f.left+x*f.width,clientY:g.top+y*g.height,preventDefault(){},pointerId:1,...more};};
const turn=(d,x,y,deltaY,more={})=>d.iv.wheel({...at(d,x,y),deltaY,deltaX:0,...more});

test('en pausa la rueda acerca donde está el puntero, sin volver a simular',()=>{
 const d=rc();try{
  let calls=0;for(const x of [.7,.7,.2]){const f=d.iv.frame,time=f.start+x*f.duration,before=f.duration;d.iv.wheel({...at(d,x,.5),deltaY:-100,deltaX:0},{changed:()=>calls++});d.draw();const now=d.iv.frame;assert.ok(now.duration<before);near(now.start+x*now.duration,time,now.duration/300);}
  assert.equal(calls,0);assert.equal(Number(d.get('time-div').value),d.iv.frame.duration/10);assert.ok(d.iv.series.length<d.r.series.length);
  // All the way out, the whole capture is there again.
  for(let i=0;i<8;i++){turn(d,.5,.5,100);d.draw();}assert.ok(d.iv.frame.duration>=.02);near(d.iv.frame.start,0,1e-4);
  d.iv.timebase('auto');d.draw();near(d.iv.frame.duration,.02);
 }finally{d.finish();}
});
test('acercarse a un pico más angosto que un punto de la pantalla lo deja bajo el puntero',()=>{
 const p=validateProject(buildProject({name:'Pico',parts:[{type:'pwl',ref:'V1',value:1,points:'0 0, 0.01 0, 0.01005 5, 0.0101 0, 0.02 0',pins:['A','GND']},{type:'resistor',ref:'R1',value:1000,pins:['A','GND']}]}).project),r=simulate(p,{mode:'transient',duration:.02,steps:400,captureEvents:true,timestep:'adaptive'}),id=ref=>p.components.find(c=>c.ref===ref).id,d=instrumentFixture(p,r,{a:id('V1'),b:id('R1')});
 try{d.context.chips=true;d.draw();const x=.5+5/d.iv.frame.width;for(let i=0;i<10;i++){turn(d,x,.5,-100);d.draw();}const f=d.iv.frame,at=(.01005-f.start)/f.duration;assert.ok(f.duration<=1e-4);assert.ok(Math.abs(at-x)<.02,String(at));}finally{d.finish();}
});
test('en vivo la rueda cambia la escala de lo que se captura',()=>{
 const d=rc();try{d.context.liveMode=true;d.draw();let calls=0;d.iv.wheel({...at(d,.5,.5),deltaY:-100,deltaX:0},{live:true,changed:()=>calls++});assert.equal(calls,1);assert.equal(Number(d.get('time-div').value),.001);assert.equal(d.iv.view,null);}finally{d.finish();}
});
test('una continua queda en el medio de la pantalla, con el cero a la vista',()=>{
 for(const v of [5,-5,12,3.3,.4]){const r=waveRange([v,v*1.01,v*.99]);near((r.min+r.max)/2,v,r.voltsPerDiv/10);assert.ok(r.min<0&&r.max>0,String(v));}
 // What starts from zero or goes through it keeps the zero on a line.
 assert.deepEqual(waveRange([0,5]),{min:-1,max:7,voltsPerDiv:1});assert.equal(waveRange([-5,5]).min,-8);
 const d=supply();try{const {min,max}=d.iv.frame.ranges.A;near((min+max)/2,5);}finally{d.finish();}
});
test('con Shift se acerca la señal elegida sin perderla, también si el navegador da el giro como horizontal',()=>{
 const d=supply();try{
  for(let i=0;i<7;i++){turn(d,.4,.1,0,{deltaX:-100,shiftKey:true});d.draw();}
  const {ranges}=d.iv.frame;assert.equal(ranges.B.voltsPerDiv,.01);assert.ok(ranges.B.min<4.98&&ranges.B.max>5.02);assert.equal(ranges.A.voltsPerDiv,2);
  d.get('scope-link').checked=true;turn(d,.4,.1,-100,{shiftKey:true});d.draw();assert.equal(d.iv.frame.ranges.A.voltsPerDiv,.005);
 }finally{d.finish();}
});
test('el acople CA quita el nivel continuo de esa señal y no de la otra',()=>{
 const d=supply();try{
  d.iv.setVertical(d.iv.traces[1],{coupling:'ac'});d.draw();const [a,b]=d.iv.traces;near(a.values[50],5,1e-6);assert.ok(Math.max(...b.values)<.0205&&Math.min(...b.values.slice(1))>-.0205);assert.equal(d.iv.frame.ranges.B.voltsPerDiv,.01);
  // Looking closer does not take away another mean.
  const time=.0125,read=()=>{const i=d.iv.times.findIndex(t=>t>=time);return d.iv.traces[1].values[i];},whole=read();for(let i=0;i<3;i++){turn(d,.25,.5,-100);d.draw();}near(read(),whole,1e-9);
 }finally{d.finish();}
});
test('los cursores marcan tiempo y nivel a la vez, se arrastran y siguen a su instante al acercarse',()=>{
 const d=rc();try{
  d.get('cursor-mode').value='both';d.draw();const svg=d.get('scope').innerHTML;for(const name of ['T1','T2','Y1','Y2'])assert.ok(svg.includes(`data-cursor="${name}"`),name);assert.match(d.get('scope-measures').innerHTML,/T1 · 5 ms/);assert.match(d.get('cursor-reading').textContent,/ΔY/);
  const s=d.get('scope');s.onpointerdown(at(d,.25,.05));s.onpointermove(at(d,.4,.05));s.onpointerup();near(d.iv.positions.time[0],.4,1e-9);
  s.onpointerdown(at(d,.9,.35));s.onpointermove(at(d,.9,.2));s.onpointerup();near(d.iv.positions.level[0],.2,1e-9);
  turn(d,.4,.5,-100);d.draw();const f=d.iv.frame;near(f.start+d.iv.positions.time[0]*f.duration,.008,1e-9);
  d.iv.positions.time=[-2,3];d.iv.recoverCursors();assert.deepEqual(d.iv.positions.time,[.25,.75]);
 }finally{d.finish();}
});
test('arrastrar una onda la mueve a ella sola, y la pantalla recorre el tiempo',()=>{
 const d=rc();try{
  const s=d.get('scope'),zero=d.iv.frame.marks.find(m=>m.key==='A'),shared=d.iv.frame.ranges.B,g=d.iv.frame.panels[0].g,div=g.height/8;
  s.onpointerdown({button:0,clientX:zero.x+4,clientY:zero.y,preventDefault(){},pointerId:1});s.onpointermove({clientX:zero.x+4,clientY:zero.y+2*div});s.onpointerup();d.draw();
  near(d.iv.frame.ranges.A.max,shared.max+2*shared.voltsPerDiv,1e-6);assert.deepEqual(d.iv.frame.ranges.B,shared);assert.equal(d.get('measure-channel').value,'A');
  for(let i=0;i<2;i++){turn(d,.5,.5,-100);d.draw();}const before=d.iv.frame.start,long=d.iv.frame.duration;s.onpointerdown(at(d,.5,.99));s.onpointermove(at(d,.6,.99));s.onpointerup();d.draw();near(d.iv.frame.start,before-.1*long,long/500);
 }finally{d.finish();}
});
test('en pausa se puede volver a pantallas anteriores',()=>{
 const p=loadExample('rc'),span=.005;let trace=null,state=null;for(let i=0;i<4;i++){const r=simulate(p,{mode:'transient',duration:span,steps:100,...(state?{initialState:state}:{})});state=r.state;trace=appendTrace(trace,r,span*HISTORY);}
 const seen=viewTrace(trace,span),id=t=>p.components.find(c=>c.type===t).id,d=instrumentFixture(p,seen,{a:id('ac'),b:id('capacitor')});near(seen.duration,span);near(seen.startTime,.015,1e-9);
 try{Object.assign(d.context,{chips:true,record:trace});d.draw();d.iv.look(.002,span);d.draw();assert.ok(d.iv.times[0]<=.002&&d.iv.times.at(-1)>=.007);near(d.iv.frame.start,.002,1e-5);assert.equal(d.iv.timebase('0.002'),true);d.draw();near(d.iv.frame.duration,.02);}finally{d.finish();}
});
test('la escala, la posición y el acople de cada canal se guardan con el circuito',()=>{
 const d=rc();try{
  const positions={time:[.25,.75],level:[.35,.65],vertical:{A:{unit:'V',scale:.02,center:5,coupling:'ac'},B:{unit:'A',scale:'auto',center:0}}},kept=captureSimulation(d.get,[],positions),back={time:[],level:[]};
  assert.deepEqual(kept.vertical,positions.vertical);restoreSimulation(d.get,[],back,JSON.parse(JSON.stringify(kept)));assert.deepEqual(back.vertical,positions.vertical);
  assert.equal(normalizeSimulation({}).vertical,undefined);assert.equal(normalizeSimulation({vertical:{A:null,Z:{scale:1},B:'x'}}).vertical,undefined);assert.equal(normalizeSimulation({vertical:{A:{scale:-1}}}).vertical.A.scale,'auto');
  // Opening another circuit does not leave it the scales of this one.
  restoreSimulation(d.get,[],back,{});assert.deepEqual(back.vertical,{});
 }finally{d.finish();}
});
test('las perillas van de 1, 2 y 5, y una ventana no se sale de la captura',()=>{
 assert.equal(nextStep(scaleSteps,2.5,-1),2);assert.equal(nextStep(scaleSteps,2.5,1),5);assert.equal(nextStep(timeSteps,1,1),undefined);assert.equal(nextStep(timeSteps,1e-9,-1),undefined);
 assert.equal(windowWithin(-1,2,0,10),0);assert.equal(windowWithin(9,2,0,10),8);assert.equal(windowWithin(3,20,0,10),0);
});
test('mover una señal en automático elige su lugar y no fija la escala de ese momento',()=>{
 const d=supply();try{
  const B=()=>d.iv.traces[1],s=d.get('scope'),pull=y=>{const m=d.iv.frame.marks.find(m=>m.key==='B'),div=d.iv.frame.panels[0].g.height/8;s.onpointerdown({button:0,clientX:m.x+4,clientY:m.y,preventDefault(){},pointerId:1});s.onpointermove({clientX:m.x+4,clientY:m.y+y*div});s.onpointerup();d.draw();};
  d.iv.setCoupling(B(),'ac');d.draw();const small=d.iv.frame.ranges.B.voltsPerDiv,zero=()=>{const r=d.iv.frame.ranges.B;return r.max/r.voltsPerDiv;},before=zero();pull(2);near(zero(),before+2,.06);assert.equal(d.iv.shown.B.auto,true);assert.equal(d.iv.moved,true);
  // A wave a thousand times larger: the scale follows it, and it stays where it was put.
  const large={...d.r,series:d.r.series.map(x=>({...x,readings:Object.fromEntries(Object.entries(x.readings).map(([k,v])=>[k,{...v,voltage:(v.voltage-5)*1000+5}]))}))};
  d.context.result=large;d.draw();assert.ok(d.iv.frame.ranges.B.voltsPerDiv>100*small);near(zero(),before+2,.06);
  assert.equal(normalizeSimulation({vertical:d.iv.positions.vertical}).vertical.B.shift,d.iv.positions.vertical.B.shift);
  d.iv.setVertical(B(),{scale:'auto'});d.draw();near(zero(),before,1e-9);
 }finally{d.finish();}
});
test('una señal sin nada que ver no se amplía hasta los últimos dígitos del cálculo',()=>{
 assert.equal(waveRange([0,1e-13,-1e-13]).voltsPerDiv,1);
 const d=supply();try{d.iv.setCoupling(d.iv.traces[0],'ac');d.draw();assert.ok(d.iv.frame.ranges.A.voltsPerDiv>=1e-3);}finally{d.finish();}
});
test('cambiar el acople deja la escala elegida si la onda se sigue viendo, y si no vuelve al automático',()=>{
 const d=supply();try{
  const B=()=>d.iv.traces[1];d.iv.setVertical(B(),{scale:.01,center:5});d.draw();d.iv.setCoupling(B(),'ac');d.draw();assert.equal(d.iv.shown.B.auto,true);
  d.iv.setVertical(B(),{scale:.01,center:0});d.draw();d.iv.setCoupling(B(),'dc');d.draw();assert.equal(d.iv.shown.B.auto,true);const {min,max}=d.iv.frame.ranges.B;assert.ok(min<4.98&&max>5.02);
 }finally{d.finish();}
 const e=rc();try{const B=()=>e.iv.traces[1];e.iv.setVertical(B(),{scale:2,center:1});e.draw();e.iv.setCoupling(B(),'ac');e.draw();assert.deepEqual(e.iv.positions.vertical.B,{unit:'V',scale:2,center:1,coupling:'ac'});}finally{e.finish();}
});
test('en vivo, acercarse a una onda con acople CA no la aplana',()=>{
 const p=loadExample('rc'),id=t=>p.components.find(c=>c.type===t).id,step=(state,duration)=>simulate(p,{mode:'transient',duration,steps:200,...(state?{initialState:state}:{})});
 let r=step(null,.04),trace=appendTrace(null,r,.2);const d=instrumentFixture(p,trace,{a:id('ac'),b:id('capacitor')});
 try{
  const show=span=>{const seen=viewTrace(trace,span);Object.assign(d.context,{result:seen,record:trace,liveMode:true,chips:true});d.draw();};d.iv.setVertical(d.iv.traces[0],{coupling:'ac'});show(.02);const level=d.iv.traces[0].level;assert.ok(Math.abs(level)<.1);
  // A fast screen of a slow wave: what is seen is a piece of it, far from its mean.
  let far=0;for(let i=0;i<12;i++){r=step(r.state,.0002);trace=appendTrace(trace,r,.0002*HISTORY);show(.0002);far=Math.max(far,Math.abs(d.iv.traces[0].values.at(-1)));}
  assert.ok(far>1,String(far));assert.ok(Math.abs(d.iv.traces[0].level-level)<.4,String(d.iv.traces[0].level));
 }finally{d.finish();}
});
test('la marca de una señal se puede tomar aunque un cursor pase por encima',()=>{
 const d=rc();try{d.get('cursor-mode').value='both';d.draw();const m=d.iv.frame.marks[0],g=d.iv.frame.panels[0].g;d.iv.positions.level[0]=(m.y-g.top)/g.height;d.draw();assert.equal(d.iv.gripAt({x:m.x+4,y:m.y}).kind,'channel');assert.equal(d.iv.gripAt({x:m.x+300,y:m.y}).kind,'level');}finally{d.finish();}
});
test('los ejes horizontales de FFT y XY llevan todos sus números dentro del gráfico',()=>{
 const d=rc();try{
  const said=()=>[...d.get('scope').innerHTML.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map(m=>m[1]);
  d.get('scope-view').value='fft';d.get('fft-max').value='1000';d.draw();for(const n of ['0 Hz','500 Hz','1 kHz'])assert.ok(said().includes(n),n+' '+said());assert.doesNotMatch(d.get('cursor-reading').textContent,/remuestreado/i);
  d.get('scope-view').value='xy';d.draw();const g=d.iv.geom,labels=[...d.get('scope').innerHTML.matchAll(/<text x="[^"]*" y="([^"]*)"/g)].filter(m=>Number(m[1])>g.top+g.height+4);assert.ok(labels.length>=3);
 }finally{d.finish();}
});
test('un disparo que la señal no alcanza lo dice',()=>{
 const d=rc();try{d.get('trigger-mode').value='rising';d.get('trigger-level').value='99';d.draw();assert.match(d.get('scope').innerHTML,/Sin disparo: A no llega a 99 V/);d.get('trigger-level').value='1';d.draw();assert.doesNotMatch(d.get('scope').innerHTML,/Sin disparo/);}finally{d.finish();}
});
test('al cambiar el acople, la onda movida se corre lo justo para verse entera',()=>{
 const d=supply();try{const B=()=>d.iv.traces[1];for(const shift of [-3,3]){d.iv.setVertical(B(),{scale:'auto',shift});d.draw();d.iv.setCoupling(B(),'ac');d.draw();const r=d.iv.frame.ranges.B,v=B().values.slice(1);assert.ok(Math.max(...v)<=r.max&&Math.min(...v)>=r.min,JSON.stringify(r));assert.ok(Math.sign(d.iv.positions.vertical.B.shift)===Math.sign(shift));d.iv.setCoupling(B(),'dc');d.draw();}}finally{d.finish();}
});
