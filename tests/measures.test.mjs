// What is measured is what happens in the circuit: cables, samples, stretches, temperature, analyses, distortion, spectrum and
// the currents of each terminal (issues 25 to 34).
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent} from '../dist/catalog.mjs';
import {simulate} from '../dist/engine.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {samplingPlan} from '../dist/sampling.mjs';
import {cableReadings} from '../dist/cable-ui.mjs';
import {harmonicDistortion,spectrum} from '../dist/measurements.mjs';
import {acAnalysis,noiseAnalysis,parameterSweep,monteCarlo,availableOutputs} from '../dist/analysis.mjs';
import {normalizeSimulation,temperatureOf} from '../dist/settings.mjs';
import {scopeTraces} from '../dist/scope.mjs';
import {editor as assistant} from './assistant-fixture.mjs';
import {editor} from './editor-fixture.mjs';
import {instrumentFixture} from './instrument-fixture.mjs';

const near=(a,b,room=1e-6,said='')=>assert.ok(Math.abs(a-b)<=room*Math.max(1,Math.abs(b)),`${said} ${a} ≠ ${b}`);
/** A circuit made of words, on an assistant that can run and analyse it. */
async function circuit(parts){const x=assistant(null);await x.run('project.build',{parts});return x;}
const resistor=(value,...pins)=>({type:'resistor',value,pins});

test('un cable con una derivación suma lo que pasa en cada tramo (issue 25)',()=>{
 const at=(type,ref,x,y,rotation,value)=>Object.assign(makeComponent(type,x,y,[]),{id:ref,ref,rotation,value}),p={version:1,id:'p',name:'línea',components:[at('dc','V1',300,300,90,12),at('resistor','R1',700,300,90,6),at('ground','GND1',300,380,0,0),at('resistor','R2',400,300,90,6)],wires:[{id:'ida',points:[{x:300,y:250},{x:700,y:250}],cable:{length:10,section:.5,kind:0,fast:0}},{id:'vuelta',points:[{x:300,y:350},{x:700,y:350}]}]};
 const r=simulate(p,{mode:'dc'}),effect=r.wireEffects.ida,far=r.readings.R1.voltage,i1=r.readings.R1.current,i2=r.readings.R2.current;
 near(effect.drop,12-far);near(effect.drop,.822,1e-3);near(effect.power,(i1+i2)**2*.0875+i1**2*.2625);near(effect.power,2.18,1e-3);near(effect.rms,i1+i2);assert.equal(effect.pieces,2);
 assert.match(cableReadings(p.wires[0],r),/queda en 2 tramos/);
 // With its inductance the drop is still the one between its ends.
 p.components[0]=Object.assign(at('ac','V1',300,300,90,12),{frequency:2e4});p.wires[0].cable.fast=1;const s=simulate(p,{mode:'transient',duration:2e-4,steps:2000,faults:false}),rows=s.series.filter(x=>!x.synthetic);let sum=0,time=0;rows.forEach((row,k)=>{if(!k)return;const d=row.readings.V1.voltage-row.readings.R1.voltage,dt=row.time-rows[k-1].time;sum+=d*d*dt;time+=dt;});near(s.wireEffects.ida.drop,Math.sqrt(sum/time),1e-6);
});

test('las muestras alcanzan para cualquier fuente, o se dice que no (issue 26)',async()=>{
 const run=async(source,duration)=>(await circuit([source,resistor(1000,'A','GND')])).run('simulation.run',{duration,signals:['A'],refs:['R1']});
 const current=await run({type:'isource',value:.001,frequency:20000,waveform:0,pins:['A','GND']},.02);near(current.signals[0].rms,Math.SQRT1_2,.005);near(current.signals[0].frequency,2e4,1e-3);near(current.parts[0].meanPower,5e-4,.01);
 const pulse=await run({type:'pulse',value:5,frequency:1000,duty:.99,pins:['A','GND']},.01);assert.equal(pulse.signals[0].min,0);near(pulse.signals[0].frequency,1000,1e-3);near(pulse.signals[0].duty,.99,2e-3);
 const plan=(type,fields,duration=.02,exact=true)=>samplingPlan({components:[makeComponent(type,0,0,[]),makeComponent('resistor',0,0,[])].map((c,i)=>i?c:Object.assign(c,fields))},{duration,exact});
 const sweep=plan('funcgen',{waveform:4,frequency:100,sweepFrequency:20000,sweepTime:.02});assert.equal(sweep.frequency,2e4);assert.ok(sweep.steps/sweep.duration>4*2e4);assert.equal(plan('funcgen',{waveform:4,frequency:100,sweepFrequency:20000,sweepTime:.02},.02,false).duration,.02,'un barrido se ve entero');
 for(const [type,fields]of [['pwl',{points:'0 0, 1u 5, 9u 5, 10u 0, 100u 0',repeat:1}],['isource',{waveform:9,points:'0 0, 1u 5, 9u 5, 10u 0, 100u 0',repeat:1}],['bsource',{expression:'5*sin(2*pi*50000*t)'}],['pulse',{frequency:1e4,duty:.02}]]){const p=plan(type,fields,.005);assert.ok(p.steps>=2000,type+' '+p.steps);assert.equal(p.limited,false,type);}
 const lost=plan('pulse',{frequency:1e5,duty:.999},.05);assert.equal(lost.limited,true);assert.match(lost.resolutionWarning,/Pedí una duración menor/);assert.equal(plan('pwl',{points:'0 0, 1 5'}).steps,400,'una rampa lenta no pide nada');
 const warned=await run({type:'pulse',value:5,frequency:1e5,duty:.999,pins:['A','GND']},.05);assert.ok(warned.warnings.some(w=>/no es confiable/.test(w)));
});

test('un tramo se mide solo en ese tramo, y las partes en su final (issue 27)',async()=>{
 const x=await circuit([{type:'ac',value:10,frequency:1000,pins:['A','GND']},{...resistor(1000,'A','GND'),ref:'R1'}]),run=more=>x.run('simulation.run',{duration:.01,steps:400,signals:['V(R1)'],refs:['R1'],...more});
 const tiny=await run({points:5,from:.000249999,to:.000250001});for(const key of ['min','max','final','rms'])near(tiny.signals[0][key],10,1e-3,key);assert.deepEqual([tiny.from,tiny.to],[.000249999,.000250001]);assert.equal(tiny.time.length,5);assert.match(tiny.note,/una sola muestra/);near(tiny.parts[0].voltage,10,1e-3);
 const between=await run({from:.0002501,to:.0002502});assert.match(between.note,/ninguna muestra/);near(between.signals[0].mean,10,2e-3);
 const quarter=await run({from:0,to:.00025});near(quarter.signals[0].final,10,1e-6);assert.deepEqual([quarter.parts[0].voltage,quarter.parts[0].current,quarter.parts[0].power],[10,.01,.1]);
});

test('0 °C es una temperatura (issue 28)',()=>{
 assert.deepEqual(['0','-1','36.5','36,5','','abc','500','-55'].map(temperatureOf),[0,-1,36.5,36.5,27,27,27,-55]);
 const e=editor();e.get('simulation-temperature').value='0';assert.equal(e.run('simulationOptions()').temperature,0);assert.equal(normalizeSimulation({temperature:0}).temperature,0);
});

const ac=async(parts,source,signals,start=1000,stop=2000)=>(await circuit(parts)).run('simulation.analyze',{type:'ac',source,start,stop,points:2,signals}),read=(r,i)=>r.panels.map(p=>p.traces[i].y[0]);
test('en AC, la corriente de una rama es una sola (issue 29)',async()=>{
 const diode=await ac([{type:'dc',value:5,pins:['A','GND'],ref:'V1'},{...resistor(1000,'A','B'),ref:'R1'},{type:'diode',pins:['B','GND'],ref:'D1'}],'V1',['I(D1)','I(R1)']);near(read(diode,0)[0],read(diode,1)[0],1e-6);assert.ok(read(diode,0)[0]>-61);
 const lossy=await ac([{type:'ac',value:1,pins:['A','GND'],ref:'V1'},{type:'capacitor',value:1e-6,esr:10,pins:['A','GND'],ref:'C1'}],'V1',['I(V1)','I(C1)'],1e5,2e5),[a,b]=[read(lossy,0),read(lossy,1)];near(a[0],b[0],1e-9);near(Math.abs(a[1]-b[1]),180,1e-6);
 const driven=await ac([{type:'current',value:.001,pins:['A','GND'],ref:'I1'},{...resistor(1000,'A','GND'),ref:'R1'}],'I1',['V(A)','I(R1)','I(I1)']);near(read(driven,0)[0],60,1e-6);near(read(driven,1)[0],0,1e-6);assert.deepEqual(read(driven,2),[0,0]);assert.match(driven.title,/estímulo 1 A en I1/);
 // What is beside a part does not count as its own, and every part of a chain has the same one.
 const beside=await ac([{type:'dc',value:5,pins:['A','GND'],ref:'V1'},{...resistor(1000,'A','B'),ref:'R1'},{type:'diode',pins:['B','GND'],ref:'D1'},{...resistor(50,'B','GND'),ref:'R2'}],'V1',['I(R1)','I(D1)','I(R2)']),sizes=[0,1,2].map(i=>10**(read(beside,i)[0]/20));near(sizes[0],sizes[1]+sizes[2],1e-6);assert.ok(sizes[2]>sizes[1]);
 for(const link of [{type:'inductor',value:1e-3},{type:'ferrite'},{type:'speaker'},{type:'relay',only:2},{type:'crystal'},{type:'lamp'},{type:'schottky'},{type:'switch',value:1}]){const {only,...part}=link;if(only)continue;const r=await ac([{type:'dc',value:5,pins:['A','GND'],ref:'V1'},{...resistor(100,'A','B'),ref:'R1'},{...part,pins:['B','GND'],ref:'X1'}],'V1',['I(R1)','I(X1)'],1e4,2e4);near(read(r,0)[0],read(r,1)[0],1e-6,part.type);near(read(r,0)[1],read(r,1)[1],1e-6,part.type);}
});
test('el ruido referido a una fuente de corriente es una corriente',()=>{
 const p=buildProject({parts:[{type:'current',value:.001,pins:['A','GND'],ref:'I1'},{...resistor(1000,'A','GND'),ref:'R1'}]}).project,i1=p.components.find(c=>c.ref==='I1'),output=availableOutputs(p).find(o=>o.kind==='node'),r=noiseAnalysis(p,{source:i1.id,start:100,stop:1000,points:5,output});
 assert.equal(r.panels[1].unit,'A/√Hz');near(r.panels[1].traces[0].y[0],r.panels[0].traces[0].y[0]/1000,1e-9);
});

const divider=[{type:'dc',value:10,pins:['A','GND'],ref:'V1'},{...resistor(1000,'A','B'),ref:'R1'},{...resistor(1000,'B','GND'),ref:'R2'}];
test('un barrido dice qué movió, en su unidad, y separa tensiones de corrientes (issue 30)',async()=>{
 const x=await circuit(divider),r=await x.run('simulation.analyze',{type:'parameter',analysis:{type:'dc'},target:'R1.value',values:[3000,1000,2000],signals:['V(B)','I(R2)']});
 assert.deepEqual([r.x.label,r.x.unit],['R1 · Valor','Ω']);assert.deepEqual(r.panels.map(p=>[p.unit,p.x,p.traces.map(t=>[t.name,t.y])]),[['V',[1000,2000,3000],[['V(B)',[5,3.33333,2.5]]]],['A',[1000,2000,3000],[['I(R2)',[.005,.00333333,.0025]]]]]);
 const direct=await x.run('simulation.analyze',{type:'dc',target:'R1.value',start:1000,stop:3000,points:3,signals:['V(B)','I(R2)']});assert.deepEqual(direct.panels.map(p=>p.traces.map(t=>t.y)),r.panels.map(p=>p.traces.map(t=>t.y)));assert.equal(direct.x.unit,'Ω');
 const slow=await x.run('simulation.analyze',{type:'parameter',analysis:{type:'transient',duration:.001,steps:50},target:'R1.value',values:[1000,2000],signals:['V(B)','I(R2)'],points:3});assert.deepEqual(slow.panels.map(p=>[p.unit,p.traces.map(t=>t.name)]),[['V',['V(B) · 1 kΩ','V(B) · 2 kΩ']],['A',['I(R2) · 1 kΩ','I(R2) · 2 kΩ']]]);
});
test('Monte Carlo da todas las salidas pedidas, por corrida (issue 30)',async()=>{
 const x=await circuit(divider),r=await x.run('simulation.analyze',{type:'montecarlo',runs:3,analysis:{type:'dc'},signals:['V(B)','I(R2)']});
 assert.deepEqual([r.x.label,r.x.unit],['Corrida','']);assert.deepEqual(r.panels.map(p=>[p.unit,p.x,p.traces.map(t=>[t.name,t.y.length])]),[['V',[1,2,3],[['V(B)',3]]],['A',[1,2,3],[['I(R2)',3]]]]);assert.ok(r.metrics.some(m=>/^I\(R2\) · media/.test(m.label)));
 const p=x.state.project,all=availableOutputs(p),outputs=['V(B)','I(R2)'].map(n=>all.find(o=>o.label===n)),t=monteCarlo(p,{runs:4,analysis:{type:'transient',duration:.001,steps:20},outputs});assert.deepEqual(t.panels.map(p=>[p.unit,p.overlay,p.traces.length]),[['V',true,4],['A',true,4]]);
});
test('una carga constante no baja a cero, y un punto solo no es una curva (issue 31)',async()=>{
 const x=await circuit([{type:'dc',value:5,pins:['A','GND']},{...resistor(1000,'A','GND'),ref:'R1'}]),ask={type:'parameter',analysis:{type:'transient',duration:.01,steps:400},values:[1000,2000],target:'R1.value',signals:['I(R1)']};
 assert.match(await x.refuse('simulation.analyze',{...ask,points:1}),/points debe ser un número entre 2/);const r=await x.run('simulation.analyze',{...ask,points:4});assert.deepEqual(r.panels[0].traces.map(t=>[t.min,t.max,t.y]),[[.005,.005,[.005,.005,.005,.005]],[.0025,.0025,[.0025,.0025,.0025,.0025]]]);
 const {project:p}=x.state,direct=parameterSweep(p,{target:{component:p.components.find(c=>c.ref==='R1').id,property:'value'},values:[1000],analysis:{type:'transient',duration:.01,steps:50},outputs:[availableOutputs(p).find(o=>o.label==='I(R1)')]});assert.ok(direct.panels[0].traces[0].y.every(v=>Math.abs(v-.005)<1e-12));
});

const wave=(count,long,f)=>{const t=Array.from({length:count},(_,i)=>i*long/(count-1));return [t,t.map(f)];},T=2*Math.PI;
test('la distorsión de una senoide es cero con cualquier cantidad de ciclos (issue 32)',()=>{
 for(const cycles of [2.6,3,3.5,4.1,5,10,20])assert.ok(harmonicDistortion(...wave(1024,cycles/1000,t=>.3+Math.sin(T*1000*t+.4)))<1e-4,cycles+' ciclos');
 for(const cycles of [3,3.7,8])near(harmonicDistortion(...wave(1500,cycles/1000,t=>Math.sin(T*1000*t)+.1*Math.sin(3*T*1000*t+1))),.1,1e-4);
 near(harmonicDistortion(...wave(4001,.005,t=>Math.sin(T*1000*t+.001)>=0?1:-1)),Math.sqrt([3,5,7,9].reduce((s,n)=>s+1/n**2,0)),2e-3);
 for(const flat of [()=>5,()=>0,t=>5+1e-15*Math.sin(T*1000*t)])assert.equal(harmonicDistortion(...wave(1024,.003,flat)),null);
});
test('sin fundamental no hay distorsión, y los armónicos se validan (issue 32)',async()=>{
 const x=await circuit([{type:'dc',value:5,pins:['A','GND']},resistor(1000,'A','GND')]),r=await x.run('simulation.analyze',{type:'fourier',fundamental:1000,signals:['V(A)']}),of=label=>r.metrics.find(m=>m.label===label).value;
 assert.deepEqual([of('Componente continua'),of('Fundamental'),of('THD')],['5 V','0 V','—']);assert.ok(r.panels[0].traces[0].y.every(v=>v===0));assert.ok(r.warnings.some(w=>/no está definida/.test(w)));assert.match(await x.refuse('simulation.analyze',{type:'fourier',fundamental:1000,harmonics:0,signals:['V(A)']}),/harmonics debe ser un número entre 1/);
});
test('el espectro de una captura larga no inventa tonos (issue 33)',()=>{
 const [t,v]=wave(60000,1,s=>Math.sin(T*3000*s)),s=spectrum(t,v);near(s.peak.frequency,3000,1e-4);near(s.peak.amplitude,1,.01);assert.ok(s.nyquist>29000);assert.ok(s.bins.filter(b=>Math.abs(b.frequency-3000)>20).every(b=>b.amplitude<.01));
});
test('el espectro del canal matemático sigue a su fórmula (issue 33)',()=>{
 const p=buildProject({parts:[{type:'ac',value:1,frequency:1000,pins:['A','GND'],ref:'V1'},{...resistor(1000,'A','GND'),ref:'R1'}]}).project,r=simulate(p,{mode:'transient',duration:.01,steps:2000}),v=p.components.find(c=>c.ref==='V1'),f=instrumentFixture(p,r,{a:v,b:v,view:'fft'});
 try{const peak=formula=>{f.get('scope-math').value='expression';f.get('measure-channel').value='M';f.get('scope-expression').value=formula;f.draw();return f.iv.cache.data.peak;};near(peak('A').amplitude,1,.01);near(peak('2*A').amplitude,2,.01);const square=peak('A*A');near(square.frequency,2000,.01);near(square.amplitude,.5,.02);}finally{f.finish();}
});
test('cada terminal tiene su corriente en el osciloscopio (issue 34)',async()=>{
 const x=await circuit([{type:'dc',value:5,pins:['A','GND']},{...resistor(1000,'A','GND'),ref:'R1'},{type:'npn',ref:'Q1',pins:['C','B','GND']},{type:'dc',value:5,pins:['C','GND']},{...resistor(1e4,'A','B')}]),p=x.state.project,r=simulate(p,{mode:'dc'}),part=ref=>p.components.find(c=>c.ref===ref);
 const {traces}=scopeTraces(r.series,[{name:'A',id:part('R1').id,quantity:'i1'},{name:'B',id:part('R1').id,quantity:'i2'},{name:'C',id:part('Q1').id,quantity:'i3'}],'none',{project:p,result:r});
 assert.deepEqual(traces.slice(0,2).map(t=>[t.label,t.unit,t.values.at(-1)]),[['I(R1.1)','A',.005],['I(R1.2)','A',-.005]]);assert.equal(traces[2].label,'I(Q1.E)');assert.ok(traces[2].values.at(-1)<0);assert.equal(normalizeSimulation({quantityB:'i2'}).quantityB,'i2');assert.equal(normalizeSimulation({quantityB:'i0'}).quantityB,'voltage');
});
test('la dispersión de Monte Carlo sale de los cortes sin redondear (issue 53)',async()=>{
 const seen=[];for(const points of [101,351]){
  const x=await circuit([{ref:'V1',type:'dc',value:1,pins:['A','GND']},{ref:'R1',...resistor(1000,'A','B'),tolerance:.01},{ref:'C1',type:'capacitor',value:1e-7,pins:['B','GND']}]),r=await x.run('simulation.analyze',{type:'montecarlo',runs:10,seed:7,tolerances:{resistor:0,capacitor:0},analysis:{type:'ac',source:'V1',start:1,stop:1e5,points},signals:['V(B)']}),said=/^([\d.]+) mHz$/.exec(r.metrics.find(m=>/desv/i.test(m.label)).value);seen.push(Number(said?.[1]));assert.ok(new Set(r.histogram).size>7,'cada corrida tiene su corte');
 }
 near(seen[0],38.15,2e-3);near(seen[1],39.71,2e-3);
 // In a sweep, each corner is still written with few digits.
 const x=await circuit([{ref:'V1',type:'dc',value:1,pins:['A','GND']},{ref:'R1',...resistor(1000,'A','B')},{ref:'C1',type:'capacitor',value:1e-7,pins:['B','GND']}]),r=await x.run('simulation.analyze',{type:'parameter',target:'R1.value',values:[1000,2000],analysis:{type:'ac',source:'V1',start:1,stop:1e6,points:301},signals:['V(B)']});assert.deepEqual(r.metrics.map(m=>m.value),['1.591 kHz','795.7 Hz']);
});
test('la tolerancia de una parte se lee como se escribió (issue 54)',async()=>{
 const x=await circuit([{ref:'I1',type:'current',value:.001,pins:['GND','A']},...[[.1,'A','B'],[.05,'B','C'],[1,'C','D'],[2.5,'D','GND']].map(([tolerance,...pins],i)=>({ref:'R'+(i+1),...resistor(500,...pins),tolerance}))]),{table}=await x.run('simulation.analyze',{type:'sensitivity',signals:['V(A)']});
 assert.deepEqual(Object.fromEntries(table.rows.map(r=>[r[0],r[2]])),{R1:'±0.1 %',R2:'±0.05 %',R3:'±1 %',R4:'±2.5 %'});
});
