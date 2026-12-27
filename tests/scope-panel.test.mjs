import test from 'node:test';
import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {validateProject} from '../dist/project.mjs';
import {appendTrace,viewTrace,HISTORY} from '../dist/live.mjs';
import {normalizeSimulation} from '../dist/settings.mjs';
import {instrumentFixture} from './instrument-fixture.mjs';
const near=(a,b,d=1e-9)=>assert.ok(Math.abs(a-b)<=d,`${a} != ${b}`);
const pulses=(duration=.004)=>{
 const p=validateProject(buildProject({name:'Pulsos',parts:[{type:'pulse',ref:'V1',value:5,frequency:1000,pins:['IN','GND']},{type:'resistor',ref:'R1',value:1000,pins:['IN','OUT']},{type:'capacitor',ref:'C1',value:1e-7,pins:['OUT','GND']}]}).project),r=simulate(p,{mode:'transient',duration,steps:800}),id=ref=>p.components.find(c=>c.ref===ref).id,d=instrumentFixture(p,r,{a:id('V1'),b:id('C1')});
 d.context.chips=true;d.get('measure-channel').value='B';d.get('trigger-level').value='2.5';d.iv.bind(d.draw,()=>{});d.draw();return {...d,p,r};
};
const spot=(d,x,y,more={})=>({clientX:x,clientY:y,button:0,pointerId:1,deltaX:0,preventDefault(){},...more});
const inside=(d,x,y,more)=>{const f=d.iv.frame,g=f.panels[0].g;return spot(d,f.left+x*f.width,g.top+y*g.height,more);};
const scales=d=>{const f=d.iv.frame;return [f.duration,f.ranges.B.voltsPerDiv];};
/** The capture as it comes in live, up to a time: ten screens are kept and one is seen. */
const reached=(d,time,span)=>{const series=d.r.series.filter(s=>s.time<=time+1e-12),record=appendTrace(null,{...d.r,series,state:{time}},span*HISTORY);Object.assign(d.context,{record,result:viewTrace(record,span),liveMode:true});d.draw();};

test('la rueda cambia siempre el eje que dice la zona donde está el puntero',()=>{
 const d=pulses();try{
  const f=d.iv.frame,g=f.panels[0].g,volts=()=>spot(d,20,g.top+g.height/2,{deltaY:-100}),time=()=>spot(d,f.left+f.width/2,g.top+g.height+8,{deltaY:-100});
  for(const axis of ['x','y'])for(const shiftKey of [false,true])for(const ctrlKey of [false,true]){
   d.get('wheel-axis').value=axis;const told=(e,vertical)=>{d.iv.timebase('auto');d.iv.positions.vertical={};d.draw();const [t,v]=scales(d);d.iv.wheel({...e,shiftKey,ctrlKey});d.draw();const now=scales(d);assert.equal(now[1]<v,vertical,'V');assert.equal(now[0]<t,!vertical,'t');assert.match(d.get('scope').innerHTML,vertical?/↕ B · /:/↔ /);};
   told(volts(),true);told(time(),false);told(inside(d,.5,.5,{deltaY:-100}),(axis==='y')!==shiftKey);
  }
  // The place says it before turning.
  d.get('scope').onpointermove(volts());d.draw();assert.match(d.get('cursor-reading').textContent,/^Rueda: V\/div de B/);assert.equal(d.get('scope').style.cursor,'ns-resize');
  d.get('scope').onpointermove(time());assert.match(d.get('cursor-reading').textContent,/^Rueda: tiempo/);assert.equal(d.get('scope').style.cursor,'ew-resize');
 }finally{d.finish();}
});
test('la marca T de arriba corre el disparo en la pantalla, y el tiempo se cuenta desde él',()=>{
 const d=pulses(.008);try{
  d.get('trigger-mode').value='rising';d.draw();let f=d.iv.frame;near((f.moment.time-f.start)/f.duration,.1,1e-9);near(f.origin,f.moment.time);
  const svg=d.get('scope'),y=f.panels[0].g.top;assert.equal(d.iv.gripAt({x:f.moment.x,y}).kind,'moment');svg.onpointerdown(spot(d,f.moment.x,y));svg.onpointermove(spot(d,f.left+f.width*.503,y));svg.onpointerup();
  assert.equal(d.get('trigger-position').value,'50');f=d.iv.frame;near((f.moment.time-f.start)/f.duration,.5,1e-9);near(f.moment.time*1000,Math.round(f.moment.time*1000),.01);
 }finally{d.finish();}
 assert.equal(normalizeSimulation({triggerPosition:140}).triggerPosition,10);assert.equal(normalizeSimulation({triggerPosition:0,triggerRun:'normal'}).triggerPosition,0);
});
test('en Normal queda la última pantalla que disparó; antes de la primera, espera',()=>{
 const d=pulses(.02);try{
  d.get('trigger-mode').value='rising';d.get('trigger-run').value='normal';d.get('trigger-level').value='9';reached(d,.006,.004);assert.equal(d.iv.status,'waiting');assert.match(d.get('scope').innerHTML,/Esperando el disparo/);assert.doesNotMatch(d.get('scope').innerHTML,/data-trace="A"/);
  d.get('trigger-level').value='2.5';reached(d,.008,.004);assert.equal(d.iv.status,'triggered');const start=d.iv.frame.start;
  d.get('trigger-level').value='9';reached(d,.012,.004);assert.equal(d.iv.status,'waiting');near(d.iv.context.result.state.time,.008);assert.match(d.get('scope').innerHTML,/data-trace="A"/);
  // Pausing leaves it there, and from the start again there is nothing to hold.
  d.context.liveMode=false;d.draw();near(d.iv.context.result.state.time,.008);d.get('trigger-level').value='2.5';d.draw();near(d.iv.frame.start,start);
  d.get('trigger-level').value='9';reached(d,.005,.004);assert.match(d.get('scope').innerHTML,/Esperando el disparo/);
  d.get('trigger-run').value='auto';d.draw();assert.equal(d.iv.status,'free');assert.match(d.get('scope').innerHTML,/data-trace="A"/);
 }finally{d.finish();}
});
test('Única toma el primer flanco posterior a pedirla, y una sola vez',()=>{
 const d=pulses(.02);try{
  let caught=0;d.iv.onCaught=()=>{caught++;d.context.liveMode=false;};d.get('trigger-level').value='0';reached(d,.0062,.004);
  // Without a trigger it takes the one that suits the chosen signal.
  assert.equal(d.iv.arm(.0062),true);assert.equal(d.get('trigger-mode').value,'rising');assert.equal(d.get('trigger-source').value,'B');near(Number(d.get('trigger-level').value),2.5,.3);
  reached(d,.0066,.004);assert.equal(caught,0);assert.equal(d.iv.status,'waiting');reached(d,.0125,.004);assert.equal(caught,1);assert.ok(d.iv.caught.time>.0062&&d.iv.caught.time<.0095,String(d.iv.caught.time));
  d.draw();assert.equal(d.iv.status,'caught');near(d.iv.frame.moment.time,d.iv.caught.time);assert.equal(d.iv.single,null);
 }finally{d.finish();}
});
test('la vista general muestra qué parte de la captura se ve, y la recorre',()=>{
 const d=pulses(.02);try{
  assert.equal(d.iv.map,null);d.iv.timebase(.0002,.5);d.draw();assert.deepEqual(d.iv.map,{from:0,to:.02});const strip=d.get('scope-overview'),f=d.iv.frame;assert.match(strip.innerHTML,/scope-strip-window/);
  const x=t=>f.left+t/.02*f.width;strip.onpointerdown(spot(d,x(.004),10));near(d.iv.frame.start+d.iv.frame.duration/2,.004,2e-5);strip.onpointermove(spot(d,x(.006),10));near(d.iv.frame.start+d.iv.frame.duration/2,.006,2e-5);strip.onpointerup();
  d.get('scope-overview-on').checked=false;d.draw();assert.equal(d.iv.map,null);
 }finally{d.finish();}
});
test('la referencia queda en el fondo al cambiar un valor, y dice cuál tenía',()=>{
 const d=pulses(.008);try{
  d.get('trigger-mode').value='rising';d.draw();assert.equal(d.iv.keepReference(),true);const path=()=>d.get('scope').innerHTML.match(/scope-reference" d="([^"]*)"/)?.[1],wave=()=>d.get('scope').innerHTML.match(/data-trace="B" d="([^"]*)"/)[1];d.draw();const before=wave();assert.ok(path());
  assert.deepEqual(d.iv.referenceNote(),{name:'B',changes:[]});d.p.components.find(c=>c.ref==='R1').value=2200;const r=simulate(d.p,{mode:'transient',duration:.008,steps:800});d.context.result=r;d.draw();assert.notEqual(wave(),before);assert.ok(path());assert.match(d.iv.referenceNote().changes[0],/^R1 1 kΩ$/);
  // Another circuit has nothing to do with it.
  d.context.project={...d.p,id:'otro'};assert.equal(d.iv.referenceNote(),null);d.draw();assert.equal(path(),undefined);
 }finally{d.finish();}
});
test('cada perilla cambia lo suyo y vuelve a su inicio al presionarla',()=>{
 const d=pulses(.008);try{
  const say=()=>d.iv.dials();assert.equal(say().level.on,false);d.get('trigger-mode').value='rising';d.draw();
  const [t,v]=scales(d);d.iv.turn('volts',1);assert.ok(scales(d)[1]<v);assert.equal(say().volts.auto,false);d.iv.press('volts');assert.equal(scales(d)[1],v);assert.equal(say().volts.auto,true);
  const height=say().height.text;d.iv.turn('height',10);assert.notEqual(say().height.text,height);d.iv.press('height');assert.equal(say().height.text,height);
  d.iv.turn('level',5);assert.equal(d.get('trigger-level').value,'3');d.iv.press('level');near(Number(d.get('trigger-level').value),2.5);
  d.iv.turn('delay',5);assert.equal(d.get('trigger-position').value,'20');d.iv.press('delay');assert.equal(d.get('trigger-position').value,'10');
  d.iv.turn('time',1);assert.ok(scales(d)[0]<t);const start=d.iv.frame.start;d.iv.turn('delay',5);assert.ok(d.iv.frame.start>start);d.iv.press('time');near(scales(d)[0],t);
  let asked=0;d.context.liveMode=true;d.draw();d.iv.turn('time',1,{live:true,changed:()=>asked++});assert.equal(asked,1);
 }finally{d.finish();}
});
test('la lectura que no entra al pie se lee dentro de la pantalla, también en FFT y XY',()=>{
 const d=pulses();try{
  let added='';Object.assign(d.get('cursor-reading'),{scrollWidth:451,clientWidth:364});d.get('scope').insertAdjacentHTML=(_,html)=>{added=html;};
  for(const [view,said] of [['time',/B \d/],['fft',/Δf/],['xy',/^.*t .* · A /]]){added='';d.get('scope-view').value=view;d.iv.hover={x:.4,y:.5};d.draw();assert.match(added,said,view);assert.equal(d.get('cursor-reading').textContent,'');}
  // With nothing under the pointer the figures of the peak stay at the foot, and do not cover the spectrum.
  added='';d.get('scope-view').value='fft';d.iv.hover=null;d.draw();assert.equal(added,'');
 }finally{d.finish();}
});
test('en XY los dos ejes tienen las mismas divisiones, con números que no se tocan',()=>{
 const d=pulses();try{
  d.get('scope').clientHeight=200;d.get('scope-view').value='xy';d.draw();const {left,top,width,height}=d.iv.geom,html=d.get('scope').innerHTML,below=[...html.matchAll(/<text x="([^"]*)" y="([^"]*)"[^>]*>([^<]*)</g)].filter(m=>Number(m[2])>top+height+4);
  assert.deepEqual(below.map(m=>m[3]),['-1 V','1 V','3 V','5 V','7 V']);assert.equal(Number(below[0][1]),left);assert.equal([...html.matchAll(/scope-grid" d="M[^"]*V/g)].length,9);assert.ok(width<260);
 }finally{d.finish();}
});
