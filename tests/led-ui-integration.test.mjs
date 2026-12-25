import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {editor} from './editor-fixture.mjs';
import {makeComponent,pins,catalog} from '../dist/catalog.mjs';
import {ledStripLayout,stripLights} from '../dist/led-strip-layout.mjs';
import {symbol} from '../dist/symbols.mjs';
import {componentBounds,labelLayout} from '../dist/labels.mjs';
import {ratingsOf} from '../dist/ratings.mjs';
import {componentStress} from './reference-laws.mjs';
import {ledExamples,ledExample} from '../dist/led-examples.mjs';
import {examples,loadExample} from '../dist/examples.mjs';
import {validateProject} from '../dist/project.mjs';
import {simulate,checkCircuit} from '../dist/engine.mjs';
import {controllerPixelColors} from '../dist/led-strips.mjs';
import {deviceDetails,deviceVisual} from '../dist/device-ui.mjs';
const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
const inside=(a,b)=>a.x>=b.x-1e-8&&a.y>=b.y-1e-8&&a.x+a.w<=b.x+b.w+1e-8&&a.y+a.h<=b.y+b.h+1e-8;
function conserved(p,result){for(const row of result.series.filter(s=>!s.synthetic)){let power=0;const currents=Array(result.topology.nodes.length).fill(0);for(const c of p.components){const r=row.readings[c.id];power+=r.power;r.terminalCurrents.forEach((i,j)=>{const node=result.topology.cp[c.id][j];if(node>=0)currents[node]+=i;});}currents.forEach(i=>near(i,0));near(power,0,1e-6);}}

test('Editable strip length draws every physical LED, preserves wired terminals and complete rotated bounds',()=>{
 for(const type of ['rgbstrip','ws2812','ws2811']){
  const grouped=['rgbstrip','ws2811'].includes(type),c=makeComponent(type,250,250),original=pins(c),min=ledStripLayout({...c,ledCount:grouped?3:1});
  for(const ledCount of type==='rgbstrip'?[3,12,30,60,300]:type==='ws2811'?[3,36,60,120,360]:[1,12,16,120]){
   c.ledCount=ledCount;const l=ledStripLayout(c);assert.equal(l.cells.length,ledCount);assert.equal([...symbol(c).matchAll(/data-led-cell=/g)].length,ledCount);assert.deepEqual(pins(c),original);assert.ok(l.body.h>=min.body.h);
   for(const cell of l.cells)assert.ok(inside(cell,l.body));
   for(const rotation of [0,90,180,270]){c.rotation=rotation;const b=componentBounds(c),a=rotation*Math.PI/180;for(const [x,y]of [[l.bounds.x,l.bounds.y],[l.bounds.x+l.bounds.w,l.bounds.y+l.bounds.h]])assert.ok(inside({x:c.x+x*Math.cos(a)-y*Math.sin(a),y:c.y+x*Math.sin(a)+y*Math.cos(a),w:0,h:0},b));assert.doesNotMatch(symbol(c),/NaN|Infinity/);}c.rotation=0;
  }
 }
});
test('Strip lengths and transmitter colors are main properties; invalid length preserves state, undo and JSON',()=>{
 for(const type of ['rgbstrip','ws2812','ws2811','wscontroller']){const c=makeComponent(type,250,250),grouped=['rgbstrip','ws2811'].includes(type),original=c.ledCount,p={version:1,id:'ui-led-'+type,name:'LED',components:[c],wires:[]},x=editor({project:p,selected:c.id});x.ctx.renderProperties();assert.match(x.get('properties').innerHTML,/data-property="ledCount"/);assert.doesNotMatch(x.get('properties').innerHTML,/data-property="value"/);if(type==='wscontroller'){assert.match(x.get('properties').innerHTML,/Color fijo.*Barrido.*Arcoíris/);for(const key of ['protocol','red','green','blue','frameInterval'])assert.match(x.get('properties').innerHTML,new RegExp('data-property="'+key+'"'));}
  const before=JSON.stringify(x.ctx.project),bad=x.property('ledCount',grouped?'4':'121');bad.dataset.baseline=String(original);bad.emit('input');bad.emit('change');assert.equal(JSON.stringify(x.ctx.project),before);assert.equal(x.ctx.undoStack.length,0);
  const good=x.property('ledCount',grouped?'60':'16');good.dataset.baseline=String(original);good.emit('input');good.emit('change');assert.equal(x.ctx.project.components[0].ledCount,grouped?60:16);assert.equal(x.ctx.undoStack.length,1);assert.equal(validateProject(x.ctx.project).components[0].ledCount,grouped?60:16);x.key('z',{ctrlKey:true});assert.equal(x.ctx.project.components[0].ledCount,original);x.key('y',{ctrlKey:true});assert.equal(x.ctx.project.components[0].ledCount,grouped?60:16);
 }
});
test('All real LED examples survive JSON, are correctly wired, conserve current/power and remain undamaged',()=>{
 assert.ok(catalog.some(c=>c.type==='ws2811'));assert.ok(examples.length>=ledExamples.length);
 for(const e of ledExamples){assert.ok(examples.some(x=>x.id===e.id));const p=validateProject(JSON.parse(JSON.stringify(loadExample(e.id)))),r=simulate(p,{...p.simulation,faults:true});assert.deepEqual(checkCircuit(p),[],e.id);conserved(p,r);
  for(const c of p.components){assert.equal(r.readings[c.id].effect.failed,false,`${e.id}/${c.ref} failed`);assert.ok(r.readings[c.id].effect.stress<=1+1e-8,`${e.id}/${c.ref} overloaded`);}
  const strip=p.components.find(c=>['rgbstrip','ws2812','ws2811'].includes(c.type)),q=r.readings[strip.id];assert.ok(q.meta.pixelColors.some(rgb=>rgb.some(Boolean)),e.id+' actually lit');assert.match(deviceVisual(strip,q),/data-led-light=/);assert.ok(deviceDetails(strip,q).length>0);
  if(e.id==='component-rgbstrip'){near(q.current,.6);near(q.power,7.2);assert.equal(q.effect.reason,'');}
  if(['ws2812','ws2811'].includes(strip.type)){const tx=p.components.find(c=>c.type==='wscontroller'),expected=controllerPixelColors(tx,2),receivers=p.components.filter(c=>c.type===strip.type);assert.deepEqual(receivers.flatMap(c=>r.readings[c.id].latchedPixelColors),expected);for(const c of receivers)assert.equal(r.readings[c.id].frames,3);}
 }
});
test('Uno PWM RGB example preserves the actual firmware and produces three different mean currents',()=>{
 const p=validateProject(ledExample('led-rgb-uno-pwm')),uno=p.components.find(c=>c.type==='arduino'),strip=p.components.find(c=>c.type==='rgbstrip');assert.match(uno.firmware,/analogWrite\(10, 128\)/);const r=simulate(p,{...p.simulation,semiconductors:'ideal',faults:false}),rows=r.series.filter(s=>!s.synthetic),currents=[0,1,2].map(i=>rows.reduce((sum,s)=>sum+s.readings[strip.id].channelCurrents[i],0)/rows.length);near(currents[0],.1125);assert.ok(currents[0]>currents[1]&&currents[1]>currents[2]&&currents[2]>.005);assert.equal(r.readings[uno.id].runtimeError,null);
});
test('LED visual colors only follow accepted receiver readings, power loss and damage extinguish them',()=>{
 const c=makeComponent('ws2812',0,0),black=Array.from({length:12},()=>[0,0,0]),colors=black.map((v,i)=>i===3?[128,12,255]:v);assert.equal(stripLights(c,null),'');assert.doesNotMatch(stripLights(c,{meta:{pixelColors:black}}),/data-led-light/);assert.match(stripLights(c,{meta:{pixelColors:colors}}),/data-led-light="3".*rgb\(128,12,255\)/);assert.equal(stripLights(c,{meta:{pixelColors:colors},effect:{failed:true}}),'');assert.equal(deviceVisual(makeComponent('wscontroller',0,0),{meta:{txPixelColors:colors}}),'');
 const readings={meta:{pixelColors:black,frames:0,protocolError:'Pulso inválido',totalCurrent:.0072}};assert.ok(deviceDetails(c,readings).some(([name,value])=>name==='Diagnóstico DIN'&&value==='Pulso inválido'));
});
test('Nominal strip ratings follow actual LED count without false floating point overload, and preserve custom limits',()=>{
 for(const type of ['rgbstrip','ws2812','ws2811'])for(const n of type==='rgbstrip'?[3,30,300]:type==='ws2811'?[3,36,360]:[1,12,120]){const c={...makeComponent(type,0,0),ledCount:n},limits=ratingsOf(c),current=(type==='rgbstrip'?.02:type==='ws2811'?.0565/3:.0366)*n;near(limits.maxCurrent,current);const s=componentStress(c,{voltage:type==='ws2812'?5:12,current:current*(1+Number.EPSILON),power:limits.maxPower});assert.equal(s.reason,'');assert.equal(s.stress,1);assert.ok(componentStress(c,{voltage:12,current:current*1.01,power:0}).stress>1);c.ratings={maxCurrent:.001};assert.equal(ratingsOf(c).maxCurrent,.001);assert.equal(validateProject({version:1,id:'limit-test',name:'Limits',components:[c],wires:[]}).components[0].ratings.maxCurrent,.001);}
});
test('Variable strip annotations remain outside complete bodies and mention quantity/length',()=>{
 for(const type of ['rgbstrip','ws2812','ws2811','wscontroller'])for(const ledCount of type==='rgbstrip'?[3,300]:type==='ws2811'?[3,360]:[1,120]){const c={...makeComponent(type,200,200),ledCount},label=labelLayout({components:[c],wires:[]})[c.id],b=componentBounds(c);assert.ok(!(label.x<b.x+b.w&&label.x+label.w>b.x&&label.y<b.y+b.h&&label.y+label.h>b.y));assert.ok(label.lines.some(line=>line.includes(String(ledCount))));}
});
test('Offline cache contains every new renderer and electrical module dependency',()=>{
 const sw=readFileSync(new URL('../dist/sw.js',import.meta.url),'utf8');for(const file of ['symbol-layout.mjs','led-strip-layout.mjs','led-strips.mjs','led-examples.mjs']){assert.ok(existsSync(new URL('../dist/'+file,import.meta.url)));assert.ok(sw.includes("'./"+file+"'"),file);}
});
