import {test} from 'node:test';
import assert from 'node:assert/strict';
import {catalog,makeComponent,pins} from '../dist/catalog.mjs';
import {extraPins,chipTypes} from '../dist/pin-layouts.mjs';
import {chipLayout,pinLabelBox,symbolBounds,netFlag} from '../dist/symbol-layout.mjs';
import {componentBounds,labelLayout} from '../dist/labels.mjs';
import {symbol,turnClass} from '../dist/symbols.mjs';
import {relayArms} from '../dist/symbol-shapes.mjs';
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
  assert.match(s,/style="font:9px Consolas,'Courier New',monospace"/,'schematic CSS cannot enlarge pin text');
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

// The strokes of a drawing: where each one starts and ends, following the commands of its paths.
function strokes(markup){
 const ends=[],points=[];
 for(const [tag,d]of markup.matchAll(/<path[^>]*? d="([^"]+)"[^>]*>/g)){
  let x=0,y=0,sx=0,sy=0;const mark=()=>points.push([x,y]);
  for(const [,command,body]of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)){
   const v=(body.match(/-?\d*\.?\d+/g)||[]).map(Number),size={M:2,L:2,H:1,V:1,C:6,Q:4,S:4,A:7}[command.toUpperCase()]||0;
   if(command==='Z'){x=sx;y=sy;mark();continue;}
   for(let i=0;i<v.length;i+=size){
    if(command==='M'&&i===0){ends.push([x,y]);[x,y]=[v[0],v[1]];sx=x;sy=y;ends.push([x,y]);}
    else if(command==='H')x=v[i];else if(command==='V')y=v[i];else if(command==='l'||command==='a'){x+=v[i+size-2];y+=v[i+size-1];}else{x=v[i+size-2];y=v[i+size-1];}
    mark();
   }
  }
  ends.push([x,y]);assert.ok(points.length,tag);
 }
 return {ends,points};
}
test('a line reaches every terminal, and nothing is drawn outside of the bounds',()=>{
 for(const d of catalog){
  if(d.type==='note')continue;
  for(const value of d.type==='switch'||d.type==='button'||d.type==='limitswitch'||d.type==='dpdt'?[0,1]:[d.value]){
   const c={...makeComponent(d.type,0,0),value},{ends,points}=strokes(symbol(c)),b=symbolBounds(c);
   for(const p of pins(c))assert.ok(ends.some(([x,y])=>Math.hypot(x-p.x,y-p.y)<.01),`${d.type}: terminal ${p.x},${p.y}`);
   for(const [x,y]of points)assert.ok(inside({x,y,w:0,h:0},b),`${d.type}: ${x},${y}`);
  }
 }
});

test('The bridge names each corner as its terminal; the dots of the transformers mark what goes up together',()=>{
 const bridge=symbol(makeComponent('bridge',0,0)),marks=Object.fromEntries([...bridge.matchAll(/x="(-?\d+)" y="(-?\d+)"[^>]*data-bridge-mark="(\d)">(.)</g)].map(m=>[m[3],{x:+m[1],y:+m[2],mark:m[4]}])),ps=pins(makeComponent('bridge',0,0));
 assert.deepEqual([0,1,2,3].map(i=>marks[i].mark),['~','+','~','−']);
 for(const [i,p]of ps.entries())assert.equal([0,1,2,3].sort((a,b)=>Math.hypot(ps[a].x-marks[i].x,ps[a].y-marks[i].y)-Math.hypot(ps[b].x-marks[i].x,ps[b].y-marks[i].y))[0],i,p.name);
 const rows=(type,nets,value)=>{const p={version:1,id:'t',name:'t',wires:[],components:[['ground',['0']],['ac',['A','0'],10],[type,nets,value],...['S1','S2'].filter(net=>nets.includes(net)).map(net=>['resistor',[net,'0'],1000])].map(([t,n,v],i)=>Object.assign(makeComponent(t,0,0),{id:'c'+i,ref:'X'+i,...(v===undefined?{}:{value:v}),netPins:Object.fromEntries(n.map((net,k)=>[k,net]))}))};return simulate(p,{mode:'transient',duration:.02,steps:400,faults:false}).series.map(q=>['c1','c3','c4'].map(id=>q.readings[id]?.voltage));};
 for(const [type,nets]of [['transformer',['A','0','S1','0']],['transformer2',['A','0','S1','0','S2','0']]]){
  assert.equal([...symbol(makeComponent(type,0,0)).matchAll(/r="2.2" fill="currentColor"/g)].length,nets.length/2);
  for(const row of rows(type,nets,2).slice(100))if(Math.abs(row[0])>3)for(const v of row.slice(1,nets.length/2))assert.equal(Math.sign(v),Math.sign(row[0]),type);
 }
 // The input of the optocoupler is an isolated LED.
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

test('Words stay readable however the part is turned; the net name undoes the turn by itself',()=>{
 const at=(type,rotation,mirror=false)=>({...makeComponent(type,0,0),rotation,mirror});
 assert.deepEqual([0,90,180,270].map(r=>turnClass(at('opamp',r))),['','turn-90','turn-180','turn-270']);assert.equal(turnClass(at('netlabel',90)),'');
 for(const [mirror,angle]of [[false,-90],[true,90]])assert.match(symbol(at('netlabel',90,mirror)),new RegExp(`rotate\\(${angle} 0 `));
 assert.match(symbol(at('dff',0)),/<g class="upright"><text[^>]*>CLR<\/text><path/);assert.match(symbol(at('note',180)),/<g class="upright">/);
 assert.equal(symbol(at('opamp',0)).match(/class="sign"/g).length,1);
});

test('The flag of a net is as wide as its name, fits the rows of a chip on its side, and grows with the zoom',()=>{
 const flag=(net,rotation,scale)=>netFlag({type:'netlabel',net,rotation},scale);
 assert.ok(flag('5V',0).w<flag('RESET_N',0).w);assert.equal(flag('A_LONG_NAME_OF_A_NET',0).name.length,16);
 for(const scale of [1,1.5,2.25])for(const rotation of [90,270]){const f=flag('MOSI',rotation,scale);assert.ok(f.w<=21,'rows are 20 apart');assert.ok(f.h>f.w);}
 assert.ok(flag('MOSI',0,2).size>1.8*flag('MOSI',0,1).size);
 for(const rotation of [0,90])for(const scale of [1,2]){const c={...makeComponent('netlabel',0,0),net:'SENSOR',rotation},f=netFlag(c,scale),b=symbolBounds(c,scale);assert.ok(inside(f,b));assert.ok(symbol(c,undefined,scale).includes('>SENSOR</text>'));}
});

test('External annotations avoid complete tall chip bodies and titles, including quarter-turn boards',()=>{
 for(const type of ['arduino','esp32','cd4017','hc595','hc165','lm317','hc14'])for(const rotation of [0,90,180,270]){
  const c={...makeComponent(type,350,350),rotation},p={components:[c],wires:[]},label=labelLayout(p)[c.id];
  assert.equal(overlap(label,componentBounds(c)),false,`${type}/${rotation}`);
 }
});
test('the arms of a relay rest on NC, go to NO, and what joins them moves with them',()=>{
 const ends=d=>[...d.matchAll(/M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)/g)].map(m=>m.slice(1).map(Number));
 for(const type of ['relay','relay2','relaylatch']){
  const c={...makeComponent(type,0,0,[]),x:0,y:0,rotation:0},of=name=>extraPins[type].filter(p=>p.name.startsWith(name)),rest=ends(relayArms(type,false)),work=ends(relayArms(type,true));
  assert.equal(rest.length,of('COM').length,type);
  rest.forEach((arm,i)=>{
   assert.deepEqual(arm.slice(0,2),work[i].slice(0,2),'the pivot does not move');
   assert.ok(Math.abs(arm[3]-of('NC')[i].y)<3&&Math.abs(work[i][3]-of('NO')[i].y)<3,`${type} ${arm} ${work[i]}`);
  });
  for(const closed of [false,true]){
   const drawn=symbol(c,{meta:{closed}}),dashed=[...drawn.matchAll(/<path d="([^"]+)" stroke-dasharray/g)].map(m=>m[1]).join(' '),arms=closed?work:rest;
   // The dashed line reaches every arm at some point between its ends.
   const points=[...dashed.matchAll(/([ML])(-?[\d.]+) (-?[\d.]+)/g)].map(m=>[+m[2],+m[3]]).concat([...dashed.matchAll(/M(-?[\d.]+) -?[\d.]+V(-?[\d.]+)/g)].map(m=>[+m[1],+m[2]]));
   for(const [x0,y0,x1,y1]of arms)assert.ok(points.some(([x,y])=>x>x0&&x<x1&&Math.abs(y-(y0+(x-x0)/(x1-x0)*(y1-y0)))<.6),`${type} ${closed} ${dashed}`);
  }
 }
});
