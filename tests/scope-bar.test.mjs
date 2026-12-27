import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {simulate} from '../dist/engine.mjs';
import {loadExample} from '../dist/examples.mjs';
import {channelTitle} from '../dist/scope-bar.mjs';
import {scopeChannels,scopeTraces} from '../dist/scope.mjs';
import {normalizeSimulation} from '../dist/settings.mjs';
import {panelGeometry} from '../dist/instrument.mjs';
import {instrumentFixture} from './instrument-fixture.mjs';
import vm from 'node:vm';
import {buildProject} from '../dist/circuit-builder.mjs';
import {validateProject} from '../dist/project.mjs';
import {captureSimulation,restoreSimulation} from '../dist/settings.mjs';
import {ScopeBar} from '../dist/scope-bar.mjs';
import {signalChoice} from '../dist/net-ui.mjs';
import {format} from '../dist/catalog.mjs';
const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
const of=(p,type)=>p.components.find(c=>c.type===type);

test('a signal says on its button which part it is and what is measured of it',()=>{
 const p=loadExample('rc'),c=of(p,'capacitor');
 assert.deepEqual(channelTitle({id:c.id,quantity:'current',available:true},p),{name:'C1',detail:'corriente'});
 assert.deepEqual(channelTitle({id:'x',quantity:'voltage',available:true,label:'V(R1.1, GND)'},p),{name:'V(R1.1, GND)',detail:''});
 assert.equal(channelTitle({id:'x',available:false},p).name,'No disponible');
});

test('the second signal can be hidden, and the operations do not take another one in its place',()=>{
 const p=loadExample('rc'),r=simulate(p,{mode:'transient',duration:.02,steps:100}),[v,c,res]=['ac','capacitor','resistor'].map(t=>of(p,t).id);
 const get=(values,off)=>id=>id==='channel-b-off'?{checked:off}:{value:values[id]??''},values={'channel-a':v,'channel-b':c,'channel-c':res};
 assert.deepEqual(scopeChannels(get(values,false)).map(x=>x.name),['A','B','C']);assert.deepEqual(scopeChannels(get(values,true)).map(x=>x.name),['A','C']);
 const both=scopeTraces(r.series,scopeChannels(get(values,false)),'subtract',{project:p,result:r}),alone=scopeTraces(r.series,scopeChannels(get(values,true)),'subtract',{project:p,result:r});
 assert.equal(both.traces.at(-1).name,'A−B');assert.equal(both.compatible,true);
 assert.equal(alone.compatible,false);assert.equal(alone.incompatibility,'unavailable');assert.deepEqual(alone.traces.map(t=>t.name),['A','C']);
 const reverse=scopeTraces(r.series,scopeChannels(get(values,false)),'reverse',{project:p,result:r}).traces.at(-1);
 for(const i of [3,40,99])assert.ok(Math.abs(reverse.values[i]-(both.traces[1].values[i]-both.traces[0].values[i]))<1e-12);
 // Saved with the circuit; the ones saved before show both.
 assert.equal(normalizeSimulation({hideB:true}).hideB,true);assert.equal(normalizeSimulation({}).hideB,false);
});

test('the plot has its times on the axis, does not repeat the names and puts the measures in a table',()=>{
 const p=loadExample('rc'),r=simulate(p,{mode:'transient',duration:.02,steps:200}),d=instrumentFixture(p,r,{a:of(p,'ac').id,b:of(p,'capacitor').id});
 try{
  d.context.chips=true;d.get('cursor-mode').value='time';d.draw();const svg=d.get('scope').innerHTML,table=d.get('scope-measures').innerHTML;
  for(const t of ['0 s','4 ms','8 ms','12 ms','16 ms','20 ms'])assert.ok(svg.includes('>'+t+'</text>'),t);
  assert.doesNotMatch(svg,/A · V/);assert.doesNotMatch(svg,/\/div/);assert.equal((svg.match(/>0 V</g)||[]).length,1);
  assert.match(table,/<th>T1 · 5 ms<\/th><th>T2 · 15 ms<\/th><th>Δ 10 ms · 100 Hz<\/th><th>RMS<\/th>/);assert.equal((table.match(/<tr>/g)||[]).length,3);
  // The rounding left by the calculation of a sine at its zero is a zero.
  assert.match(table,/>A<\/th><td>0 V<\/td><td>0 V<\/td><td>0 V<\/td>/);
  assert.deepEqual(d.iv.scales,{time:.002,V:2});
  // With two units there are two plots, and each one names its signals.
  d.get('quantity-b').value='current';d.draw();const two=d.get('scope').innerHTML;assert.equal((two.match(/scope-clip-\d"><rect/g)||[]).length,2);assert.match(two,/>A<\/text>/);assert.match(two,/>B<\/text>/);assert.equal((two.match(/>20 ms</g)||[]).length,1);
 }finally{d.finish();}
});

test('live, the axis, the cursors and the pointer count from the start of the window',()=>{
 const p=loadExample('rc'),r=simulate(p,{mode:'transient',duration:.02,steps:200}),late={...r,startTime:3,series:r.series.map(s=>({...s,time:s.time+3})),state:{...r.state,time:3.02}},d=instrumentFixture(p,late,{a:of(p,'ac').id,b:of(p,'capacitor').id});
 try{
  Object.assign(d.context,{chips:true,liveMode:true});d.get('cursor-mode').value='time';d.draw();
  assert.match(d.get('scope').innerHTML,/>0 s</);assert.match(d.get('scope-measures').innerHTML,/T1 · 5 ms/);
  d.get('cursor-mode').value='off';d.iv.hover={x:.5,y:.5};d.draw();assert.match(d.get('cursor-reading').textContent,/^t 10 ms · A /);
  // The record fills from the left: past its end there is nothing to read.
  d.context.result={...late,series:late.series.slice(0,100)};d.iv.hover={x:.9,y:.5};d.draw();assert.equal(d.get('cursor-reading').textContent,'');
 }finally{d.finish();}
});

test('in XY both signals keep the same scale and stay in the middle',()=>{
 const p=loadExample('rc'),r=simulate(p,{mode:'transient',duration:.02,steps:200}),d=instrumentFixture(p,r,{a:of(p,'ac').id,b:of(p,'resistor').id,view:'xy'});
 try{const svg=d.get('scope').innerHTML,labels=[...svg.matchAll(/text-anchor="end">(-?[\d.]+) V</g)].map(m=>+m[1]);assert.equal(labels[0],-labels.at(-1));}finally{d.finish();}
});

test('a plot without heading gives its place to the waves',()=>{
 const plain=panelGeometry(800,200,1,0),chips=panelGeometry(800,200,1,0,{heading:8,footing:16});assert.ok(chips.height>plain.height);
 for(const [h,n]of [[200,2],[110,2],[70,3]])for(let i=0;i<n;i++){const g=panelGeometry(800,h,n,i,{heading:17,footing:16});assert.ok(g.height>0);assert.ok(g.top>=i*h/n&&g.top+g.height<=(i+1)*h/n);}
});

test('each control of the oscilloscope is once in the page, and what changed place is still there',()=>{
 for(const id of ['channel-a','channel-b','channel-c','channel-d','quantity-a','quantity-d','channel-b-off','time-div','volts-a','amps-div','trigger-mode','trigger-source','trigger-level','quick-cursors','quick-statistics','scope-auto','channel-csv','scope-math','scope-expression','scope-layout','offset-a','cursor-mode','cursor-active','measure-channel','fft-window','fft-scale','fft-max','fft-dc','scope-statistics'])assert.equal(html.split(`id="${id}"`).length,2,id);
 assert.doesNotMatch(html,/channel-rail|data-channel-pick|scope-action="(signals|readings)"/);
});

// ---- What the oscilloscope says of a signal, and of an operation between them ----
const bench=(parts,options={})=>{const p=validateProject(buildProject({name:'Banco',parts}).project),r=simulate(p,{mode:'transient',duration:.01,steps:100,initialConditions:'zero',semiconductors:'physical',faults:false,...options});return {p,r,id:ref=>p.components.find(c=>c.ref===ref).id};},R=(ref,...pins)=>({type:'resistor',ref,value:1000,pins}),dc=(ref,value,...pins)=>({type:'dc',ref,value,pins});
const simple=()=>{const {p,r,id}=bench([dc('V1',5,'A','GND'),R('R1','A','GND')]);return {p,r,id,f:instrumentFixture(p,r,{a:id('V1'),b:id('R1'),quantityB:'current'})};},formula=(f,text)=>{f.get('scope-math').value='expression';f.get('scope-expression').value=text;f.draw();return f.iv.traces.find(t=>t.key==='M');};
test('una expresión se mide en la unidad que resulta de sus señales (issue 114)',()=>{
 const {f}=simple();try{
  for(const [text,unit]of Object.entries({'A*B':'W',B:'A','A/B':'Ω','B/A':'S','A*2+1':'V','A*A':'V²','sqrt(A*A)':'V','A^2/(A*B)':'Ω','A*B*t':'J','B*t/A':'F','A/B*t':'H','1/t':'Hz','A/t':'V/s','1/A':'1/V','sin(A)':'','A+B':'','max(A,0)':'V','A>2?A:0':'V','limit(B,-1,1)':'A','2*pi':'','A*(A>2)':'V','-A':'V','A%2':'V','pow(B,2)*A/B':'W'}))assert.equal(formula(f,text).unit,unit,text);
  formula(f,'A*B');assert.match(f.get('scope-measures').innerHTML,/<b>M<\/b> · [^<]*Media 25 mW/);
 }finally{f.finish();}
 // A power of a unit has no prefix: mV² would be (mV)².
 assert.equal(format(.025,'V²'),'0.025 V²');assert.equal(format(.025,'V·s'),'25 mV·s');assert.equal(format(.025,'V/s'),'25 mV/s');assert.equal(format(.5,'1/V'),'0.5 1/V');assert.equal(format(.05,'A/V²'),'50 mA/V²');
});
test('una fórmula se guarda entera (issue 115)',()=>{
 const long='A*0.01+'.repeat(17)+'A+1',{f}=simple();try{f.get('scope-expression').value=long;const kept=captureSimulation(f.get,[],{time:[.25,.75],level:[.35,.65]});assert.equal(kept.mathExpression,long);f.get('scope-expression').value='A';restoreSimulation(f.get,[],{time:[],level:[]},JSON.parse(JSON.stringify(kept)));assert.equal(f.get('scope-expression').value,long);}finally{f.finish();}
 // One that is too long to be worked out does not become another one that is not.
 const more='A+'.repeat(200)+'A';assert.equal(normalizeSimulation({mathExpression:more}).mathExpression,more);
});
test('donde una expresión no tiene valor no hay una medida de cero (issue 116)',()=>{
 const {f}=simple();try{
  for(const [text,why]of [['A/(B-B)',/no tiene un valor definido en ningún momento/],['sqrt(-A)',/no tiene un valor definido/],['pow(A)',/pow necesita 2 argumentos/],['A*D',/variable desconocida: D/]]){assert.equal(formula(f,text),undefined,text);assert.match(f.get('cursor-reading').textContent,why);assert.doesNotMatch(f.get('scope-measures').innerHTML,/<b>M<\/b>/);}
 }finally{f.finish();}
 // Only in part of the capture: the line stops there, and the figures are those of the rest.
 const {p,r,id}=bench([{type:'ac',ref:'V1',value:1,frequency:100,pins:['A','GND']},R('R1','A','GND')],{duration:.02,steps:200}),g=instrumentFixture(p,r,{a:id('V1'),b:id('R1')});try{
  const m=formula(g,'sqrt(A)');assert.ok(m.missing>80&&m.missing<120,String(m.missing));assert.match(g.get('cursor-reading').textContent,/ƒ sin valor en \d+ de 200 muestras/);const [line]=[...g.get('scope').innerHTML.matchAll(/data-trace="M" d="([^"]*)"/g)].map(q=>q[1]);assert.doesNotMatch(line,/NaN/);assert.ok(line.split('M').length>2);assert.match(g.get('scope-measures').innerHTML,/<b>M<\/b> · RMS \d/);
 }finally{g.finish();}
});
test('la fila que dibuja el arranque no es una medida (issue 117)',()=>{
 const {p,r,id,f}=simple();assert.equal(r.series[0].synthetic,true);try{
  f.get('cursor-mode').value='time';f.iv.positions.time=[0,.25];f.draw();assert.match(f.get('cursor-reading').textContent,/A: 5 V → 5 V · Δ 0 V · B: 5 mA → 5 mA/);f.get('cursor-mode').value='off';f.iv.hover={x:0,y:.5};f.draw();assert.match(f.get('cursor-reading').textContent,/^t 0 s · A 5 V · B 5 mA/);
  f.get('trigger-mode').value='rising';for(const level of ['2.5','0'])for(const mode of ['rising','falling']){f.get('trigger-mode').value=mode;f.get('trigger-level').value=level;assert.equal(f.iv.triggerWindow(f.iv.traces,0,.01).armed,false,`${mode} a ${level} V`);}
 }finally{f.finish();}
 let csv='';const line=readFileSync(new URL('../dist/app.mjs',import.meta.url),'utf8').split(/\r?\n/).find(l=>l.startsWith('function csvChannels(')),get=id=>({value:{'scope-math':'expression','scope-expression':'A/(B-0.005)'}[id]??''});vm.runInContext(line+';csvChannels();',vm.createContext({result:r,project:p,toast(){},$:get,instrument:{seen:({project,result})=>scopeTraces(result.series,[{name:'A',id:id('V1'),quantity:'voltage'},{name:'B',id:id('R1'),quantity:'current'}],get('scope-math').value,{project,result,expression:get('scope-expression').value}).traces},download:text=>{csv=text;}}));
 const [head,first,...rest]=csv.split('\n');assert.doesNotMatch(head,/undefined|\[\]/);assert.match(first,/^0\.0001,5,0\.005/);assert.equal(rest.length,99);
});
test('el disparo se va con su señal, y no pasa a otra (issue 118)',()=>{
 const {p,r,id}=bench([{type:'ac',ref:'V1',value:1,frequency:100,pins:['A','GND']},R('R1','A','GND'),dc('V2',5,'B','GND'),R('R2','B','GND')],{duration:.06,steps:600}),f=instrumentFixture(p,r,{a:id('V1'),b:id('V2')});try{
  Object.assign(f.get('trigger-mode'),{value:'rising'});f.get('trigger-source').value='B';f.get('trigger-level').value='0';f.draw();const armed=()=>f.iv.triggerWindow(f.iv.traces.filter(t=>t.available!==false),0,.06);assert.equal(armed().armed,false);
  const bar=Object.assign(Object.create(ScopeBar.prototype),{get:f.get,edit(){},set(prefix,value,name){f.get(prefix+name.toLowerCase()).value=value;}});bar.remove('B');f.draw();assert.equal(f.iv.traces.length,1);assert.deepEqual([f.get('trigger-mode').value,f.get('trigger-source').value,armed().armed],['off','A',false]);
  // Nor does it take the first one when what it had is not there.
  f.get('trigger-mode').value='rising';f.get('trigger-source').value='C';assert.equal(armed().armed,false);f.get('trigger-source').value='A';assert.equal(armed().armed,true);
 }finally{f.finish();}
});
test('entre A y B solo cuentan A y B (issue 119)',()=>{
 const {p,r,id}=bench([{type:'ac',ref:'V1',value:1,frequency:100,pins:['A','GND']},R('R1','A','GND'),dc('V2',5,'B','GND')]),gone=signalChoice({kind:'voltage',positive:{kind:'terminal',componentId:'borrada',terminal:0},negative:{kind:'reference'}}),run=(c,operation='sum',b=id('V2'))=>scopeTraces(r.series,[{name:'A',id:id('V1'),quantity:'voltage'},{name:'B',id:b,quantity:'voltage'},{name:'C',id:c,quantity:'voltage'}],operation,{project:p,result:r});
 for(const operation of ['sum','subtract','reverse']){const d=run(gone,operation);assert.equal(d.traces.find(t=>t.name==='C').available,false);assert.equal(d.compatible,true);assert.deepEqual(d.traces.at(-1).values,run(id('R1'),operation).traces.at(-1).values);}
 assert.equal(run(id('R1'),'sum',gone).incompatibility,'unavailable');
});
test('the choices of a signal fit under the top bar in a small window',()=>{
 const css=readFileSync(new URL('../dist/shell.css',import.meta.url),'utf8'),gap=+/\.scope-editor\.up\{[^}]*bottom:calc\(100% \+ (\d+)px\)/.exec(css)[1];
 const opened=(top,workTop=82,workBottom=680)=>{
  const up={},field={value:'',focus(){}},box=(a,b)=>({getBoundingClientRect:()=>({top:a,bottom:b,width:732})});
  const editor={hidden:true,dataset:{},style:{},offsetWidth:290,classList:{toggle:(n,on)=>{up[n]=on;}},querySelector:s=>s==='.scope-search'?field:null};
  const bar=Object.assign(Object.create(ScopeBar.prototype),{editor,toolbar:box(top,top+32),chips:{querySelectorAll:()=>[],querySelector:()=>({offsetLeft:108})},list(){},document:{body:{classList:{toggle(){}}},querySelector:()=>box(workTop,workBottom)}});
  bar.edit('B');return {up:up.up,height:parseFloat(editor.style.maxHeight)};
 };
 for(const top of [360,403,430,475,617]){const e=opened(top);assert.equal(e.up,true);assert.ok(top-gap-e.height>=82,`bar at ${top}`);}
 const low=opened(283,82,560);assert.equal(low.up,false);assert.ok(283+32+3+low.height<=560);
});
test('the scale of a signal stays inside its button',()=>{
 const css=readFileSync(new URL('../dist/shell.css',import.meta.url),'utf8');
 assert.match(css,/\.scope-chip\[data-chip\]\{flex-wrap:wrap;align-content:flex-start;overflow:hidden\}/);
});
