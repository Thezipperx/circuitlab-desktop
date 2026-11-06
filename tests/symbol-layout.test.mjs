import {test} from 'node:test';
import assert from 'node:assert/strict';
import {catalog,makeComponent,pins} from '../dist/catalog.mjs';
import {extraPins,chipTypes} from '../dist/pin-layouts.mjs';
import {chipLayout,pinLabelBox,symbolBounds} from '../dist/symbol-layout.mjs';
import {componentBounds,labelLayout} from '../dist/labels.mjs';
import {symbol} from '../dist/symbols.mjs';
import {loadExample} from '../dist/examples.mjs';
import {validateProject} from '../dist/project.mjs';
import {simulate} from '../dist/engine.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
const inside=(a,b)=>a.x>=b.x-1e-9&&a.y>=b.y-1e-9&&a.x+a.w<=b.x+b.w+1e-9&&a.y+a.h<=b.y+b.h+1e-9;

test('Complete terminal names fit within chip bodies and opposing labels remain separated',()=>{
 for(const type of chipTypes){
  const layout=chipLayout(type),boxes=layout.labels.map(pinLabelBox),s=symbol(makeComponent(type,0,0));
  assert.equal(layout.labels.length,extraPins[type].length,type);
  for(const [i,box] of boxes.entries()){
   assert.ok(inside(box,layout.body),`${type}/${layout.labels[i].name} inside body`);
   assert.ok(layout.labels[i].fontSize>=9,`${type}: pin font readable`);
   assert.ok(s.includes(`data-pin-label="${i}"`));
   const full=extraPins[type][i].name,visible=full.replace(/[\u0300-\u036f]/gu,'');
   assert.ok(s.includes(`data-pin-name="${full}"`)&&s.includes(`>${visible}</text>`),'name unabridged');
   if(full!==visible)assert.ok(s.includes(`>${visible}</text><path d="M`),`${type}/${visible}: overbar drawn as a line`);
   for(let j=0;j<i;j++)assert.equal(overlap(box,boxes[j]),false,`${type}: ${layout.labels[i].name}/${layout.labels[j].name}`);
  }
  assert.match(s,/style="font:9px 'Courier New',monospace"/,'schematic CSS cannot enlarge pin text');
 }
});

test('Asymmetric ESP32 banks and LM317 adjustment terminal have correct body/lead geometry',()=>{
 const esp=chipLayout('esp32'),ys=extraPins.esp32.map(p=>p.y);
 near(esp.body.y,Math.min(...ys)-14);near(esp.body.y+esp.body.h,Math.max(...ys)+14);
 const lm=chipLayout('lm317');assert.deepEqual(lm.leads.map(p=>p.d),['M-60 0H-48','M60 0H48','M0 60V32']);
 assert.equal(lm.labels[2].anchor,'middle');assert.equal(lm.labels[2].name,'ADJ');
 assert.ok(inside(pinLabelBox(lm.labels[2]),lm.body));
 assert.ok(lm.body.h<80,'adjustment pin should be below a compact body');
});

test('Bodies and titles remain inside transformed selection and fit bounds at all quarter turns',()=>{
 for(const d of catalog)for(const rotation of [0,90,180,270]){
  const c={...makeComponent(d.type,310,270),rotation},local=symbolBounds(c),bounds=componentBounds(c),angle=rotation*Math.PI/180;
  for(const [x,y] of [[local.x,local.y],[local.x+local.w,local.y],[local.x,local.y+local.h],[local.x+local.w,local.y+local.h]]){
   const p={x:c.x+x*Math.cos(angle)-y*Math.sin(angle),y:c.y+x*Math.sin(angle)+y*Math.cos(angle),w:0,h:0};
   assert.ok(inside(p,bounds),`${d.type}/${rotation}: drawn bounds`);
  }
  for(const p of pins(c))assert.ok(inside({...p,w:0,h:0},bounds),`${d.type}/${rotation}: terminal`);
  const chip=chipLayout(d.type);if(chip)assert.ok(chip.title.y-chip.title.fontSize>=local.y,'title inside viewport');
  assert.doesNotMatch(symbol(c),/NaN|Infinity/);
 }
});

test('Bridge explicitly shows the four correct rectifying branches; optical input is an isolated LED',()=>{
 const bridge=symbol(makeComponent('bridge',0,0));
 const branches=[...bridge.matchAll(/data-bridge-diode="([0-3]):([0-3])"/g)].map(m=>[+m[1],+m[2]]);
 assert.deepEqual(branches,[[0,1],[2,1],[3,0],[3,2]]);
 assert.match(bridge,/M0 4C7 4 7 -4 0 -4/,'adjacent historical AC terminals require a clear crossover');
 const opto=symbol(makeComponent('optocoupler',0,0));
 assert.match(opto,/M-50 -20H-20V-13/);assert.match(opto,/M-20 3V20H-50/);
 assert.doesNotMatch(opto,/M-50 -20H-25V20H-50/,'input LED must not be shown bypassed by wire');
 assert.match(opto,/data-emitter-arrow/);assert.match(opto,/data-optical-isolation/);
 assert.match(symbol(makeComponent('hc14',0,0)),/data-schmitt-inverter/);
});

test('Legacy connected examples retain terminal positions, topology and electrical results after drawing/rotation',()=>{
 for(const type of ['arduino','esp32','lm317','bridge','optocoupler']){
  const p=validateProject(loadExample('component-'+type)),before=JSON.stringify(p),ps=p.components.map(c=>pins(c)),options={mode:'transient',duration:.001,steps:20,faults:false},result=simulate(p,options);
  for(const c of p.components){symbol(c);componentBounds(c);}labelLayout(p,result.readings);
  assert.equal(JSON.stringify(p),before,'rendering cannot mutate saved project');
  assert.deepEqual(p.components.map(c=>pins(c)),ps,'same connected terminal coordinates');
  const again=simulate(validateProject(JSON.parse(before)),options);assert.deepEqual(again.readings,result.readings);assert.deepEqual(again.topology.cp,result.topology.cp);
 }
});

test('External annotations avoid complete tall chip bodies and titles, including quarter-turn boards',()=>{
 for(const type of ['arduino','esp32','cd4017','hc595','hc165','lm317','hc14'])for(const rotation of [0,90,180,270]){
  const c={...makeComponent(type,350,350),rotation},p={components:[c],wires:[]},label=labelLayout(p)[c.id];
  assert.equal(overlap(label,componentBounds(c)),false,`${type}/${rotation}`);
 }
});
