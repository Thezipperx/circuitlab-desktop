import test from 'node:test';
import assert from 'node:assert/strict';
import {simulate,netlist,checkCircuit} from '../dist/engine.mjs';
import {makeComponent,catalog} from '../dist/catalog.mjs';
import {loadExample,examples} from '../dist/examples.mjs';
import {validateProject} from '../dist/project.mjs';
import {compileExpression} from '../dist/expression.mjs';
import {parsePwl,sourceWaveform} from '../dist/sources.mjs';
import {applyPart,partLibrary,findPart} from '../dist/parts.mjs';
import {saturationAt,diodeParameters,diodeEvaluate} from '../dist/semiconductors.mjs';
import {acAnalysis,fourierAnalysis,noiseAnalysis,sensitivityAnalysis,parameterSweep,dcSweep,TEMPERATURE_TARGET} from '../dist/analysis.mjs';

let serial=0;
const part=(type,x,y,extra={})=>({...makeComponent(type,x,y,[]),id:'q'+(++serial),ref:'Q'+serial,...extra});
function chain(list){
 const components=list.map(([type,extra],i)=>part(type,i*100,0,extra));
 components.push(part('ground',-50,30),part('ground',list.length*100-50,30));
 return {version:1,id:'t',name:'t',description:'',components,wires:[]};
}
const near=(a,b,t)=>assert.ok(Math.abs(a-b)<=t,`${a} no está a ${t} de ${b}`);

test('Expresiones: precedencia, funciones, condicionales y errores claros',()=>{
 const f=(text,vars={})=>compileExpression(text,Object.keys(vars))(vars);
 assert.equal(f('1+2*3'),7);assert.equal(f('2^3^2'),512);assert.equal(f('-2^2'),-4);assert.equal(f('(1+2)*3'),9);
 near(f('sin(pi/2)'),1,1e-12);assert.equal(f('limit(v1,0,5)',{v1:9}),5);assert.equal(f('if(v1>0,1,2)',{v1:-1}),2);assert.equal(f('v1>0?3:4',{v1:1}),3);assert.equal(f('max(1,2,3)'),3);
 assert.throws(()=>compileExpression('foo(1)',[]),/desconocida/);assert.throws(()=>compileExpression('v9',['v1']),/Variable desconocida/);assert.throws(()=>compileExpression('1+',[]),/incompleta/);assert.throws(()=>compileExpression('1 2',[]),/Sobra/);assert.throws(()=>compileExpression('process.exit()',[]),/Variable desconocida|Sobra|Expresión/);
});

test('PWL interpola, repite y rechaza tiempos decrecientes',()=>{
 const c={type:'pwl',points:'0 0, 1m 5, 2m 5, 3m 0',repeat:0};
 near(sourceWaveform(c,.0005),2.5,1e-12);near(sourceWaveform(c,.0015),5,1e-12);near(sourceWaveform(c,.01),0,1e-12);
 near(sourceWaveform({...c,repeat:1},.0035),2.5,1e-9);
 assert.throws(()=>parsePwl('1m 0, 1m 1'),/crecientes/);assert.throws(()=>parsePwl('0 0'),/dos puntos/);
});

test('Generador produce chirp, AM y ruido reproducible',()=>{
 const base={value:1,frequency:100,offset:0,phase:0};
 assert.equal(sourceWaveform({...base,waveform:6},.1234),sourceWaveform({...base,waveform:6},.1234));
 assert.ok(Math.abs(sourceWaveform({...base,waveform:6},.1))<=1);
 near(sourceWaveform({...base,waveform:5,modulationDepth:1,modulationFrequency:1},.0025),sourceWaveform({...base,waveform:0},.0025)*(1+Math.sin(2*Math.PI*.0025)),1e-9);
 assert.ok(Number.isFinite(sourceWaveform({...base,waveform:4,sweepFrequency:1000,sweepTime:.01},.005)));
});

test('Paso adaptativo resuelve una resonancia que el paso fijo no ve',()=>{
 const build=()=>chain([['dc',{value:1}],['resistor',{value:.5}],['inductor',{value:1e-6}],['capacitor',{value:1e-9}]]);
 const f0=1/(2*Math.PI*Math.sqrt(1e-15)),duration=40/f0,steps=97,peak=timestep=>{const p=build(),c=p.components[3];return Math.max(...simulate(p,{mode:'transient',duration,steps,faults:false,timestep}).series.slice(1).map(s=>Math.abs(s.readings[c.id].voltage)));};
 const fixed=peak('fixed'),adaptive=peak('adaptive');
 assert.ok(adaptive>1.5,'adaptativo '+adaptive);
 assert.ok(fixed<1.25,'fijo '+fixed);
});

test('Paso adaptativo alinea los flancos y no cambia un RC bien resuelto',()=>{
 const p=chain([['pulse',{value:1,frequency:1000,duty:.5}],['resistor',{value:1000}],['capacitor',{value:1e-7}]]),c=p.components[2],options={mode:'transient',duration:.001,steps:50,faults:false};
 const r=simulate(p,{...options,timestep:'adaptive'});
 near(Math.abs(r.series.at(25).readings[c.id].voltage),1-Math.exp(-.0005/1e-4),.01);
 assert.ok(r.solverStats.substeps>=50);
});

test('Temperatura: la caída de un diodo baja cerca de 2 mV/K',()=>{
 const at=temperature=>{const model=diodeParameters({forwardVoltage:.7,ideality:1.5,seriesResistance:.5,temperature});let lo=0,hi=1;for(let i=0;i<60;i++){const mid=(lo+hi)/2;if(diodeEvaluate(mid,model).current<.001)lo=mid;else hi=mid;}return lo;};
 const slope=(at(77)-at(27))/50;
 assert.ok(slope<-.0012&&slope>-.003,'pendiente '+slope);
 assert.ok(saturationAt(1e-14,127)>saturationAt(1e-14,27)*100);
});

test('Barrido de temperatura corre sobre el circuito',()=>{
 const p=chain([['dc',{value:-5}],['resistor',{value:1000}],['diode',{}]]),[,,d]=p.components;
 const r=dcSweep(p,{target:{component:TEMPERATURE_TARGET,property:'temperature',label:'T',unit:'°C'},start:-25,stop:125,points:4,outputs:[{kind:'drop',component:d.id,label:'Vd',unit:'V'}],simulation:{semiconductors:'physical'}}),[t]=r.panels[0].traces;
 assert.ok(t.y[0]>t.y.at(-1));
});

test('Op-amp físico: el ancho de banda limita también el transitorio',()=>{
 const follower=extra=>{const u=part('opamp',0,0,{value:1e5,rail:12,...extra}),v=part('pulse',-200,-20,{value:1,frequency:1000,duty:.5}),wires=[{id:'a',points:[{x:-150,y:-20},{x:-50,y:-20}]},{id:'b',points:[{x:50,y:0},{x:50,y:60},{x:-80,y:60},{x:-80,y:20},{x:-50,y:20}]}];return {p:{version:1,id:'f',name:'f',description:'',components:[u,v,part('ground',-250,10)],wires},u};};
 const rise=extra=>{const {p,u}=follower(extra);return simulate(p,{mode:'transient',duration:2e-5,steps:400,faults:false,semiconductors:'physical'}).series.find(s=>s.time>=2e-6).readings[u.id].voltage;};
 const slow=rise({gbw:1e5}),fast=rise({gbw:1e8});
 near(Math.abs(fast),1,.02);
 near(Math.abs(slow),1-Math.exp(-2*Math.PI*1e5*2e-6),.08);
 const slew=rise({gbw:1e8,slewRate:1e5});near(Math.abs(slew),.2,.03);
});

test('Partes comerciales: aplicar, conservar y exportar',()=>{
 const q=applyPart(makeComponent('npn',0,0,[]),'2N3904');
 assert.equal(q.part,'2N3904');assert.equal(q.value,220);assert.ok(q.cjc>0);
 const generic=applyPart(q,'');assert.equal(generic.part,undefined);
 const led=applyPart(makeComponent('led',0,0,[]),'LED azul 5 mm');assert.equal(led.ratings.color,'#2f7bff');
 for(const [type,parts] of Object.entries(partLibrary))for(const item of parts)assert.ok(findPart(type,item.part),item.part);
 const p=loadExample('lab-ce-amp');p.components=p.components.map(c=>c.type==='npn'?applyPart(c,'2N3904'):c);
 const saved=validateProject(JSON.parse(JSON.stringify(p))),again=saved.components.find(c=>c.type==='npn');
 assert.equal(again.part,'2N3904');assert.equal(again.transitTime,3e-10);
 assert.match(netlist(saved),/\.model Q_2N3904 NPN\(BF=220.*CJE=.*TF=/);
});

test('Las capacitancias de juntura limitan la respuesta en frecuencia',()=>{
 const p=loadExample('lab-ce-amp'),source=p.components.find(c=>c.type==='ac'),load=p.components.find(c=>c.value===100000),out=[{kind:'drop',component:load.id,label:'Vo',unit:'V'}];
 const options={source:source.id,start:1e3,stop:1e9,points:61,outputs:out,simulation:{semiconductors:'physical'}};
 const ideal=acAnalysis(p,options).panels[0].traces[0].y.at(-1);
 const real={...p,components:p.components.map(c=>c.type==='npn'?applyPart(c,'2N3904'):c)},rolled=acAnalysis(real,options).panels[0].traces[0].y.at(-1);
 assert.ok(rolled<ideal-20,`${rolled} vs ${ideal}`);
});

test('Junturas también actúan en el transitorio y conservan KCL',()=>{
 const p=chain([['ac',{value:1,frequency:1e6}],['resistor',{value:1000}],['diode',{junctionCapacitance:1e-9,saturationCurrent:1e-9,ideality:1.8,seriesResistance:.5}]]),[,,d]=p.components;
 const r=simulate(p,{mode:'transient',duration:4e-6,steps:400,faults:false,semiconductors:'physical'}),rd=r.readings[d.id];
 near(rd.terminalCurrents[0],-rd.terminalCurrents[1],1e-12);
 assert.ok(Math.abs(rd.current)>1e-6);
});

test('Ruido térmico de un divisor coincide con 4kTR',()=>{
 const p=chain([['ac',{value:1}],['resistor',{value:1000}],['resistor',{value:1000}]]),[source,,r2]=p.components,res=noiseAnalysis(p,{source:source.id,start:100,stop:1e4,points:20,output:{kind:'drop',component:r2.id,label:'Vo',unit:'V'}});
 const expected=Math.sqrt(4*1.380649e-23*300.15*500);
 near(res.panels[0].traces[0].y[5],expected,expected*1e-3);
 near(res.panels[1].traces[0].y[5],2*expected,2*expected*1e-3);
});

test('Ruido integrado de un RC tiende a kT/C',()=>{
 const p=chain([['ac',{value:1}],['resistor',{value:1000}],['capacitor',{value:1e-9}]]),[source,,c]=p.components,res=noiseAnalysis(p,{source:source.id,start:1,stop:1e10,points:900,output:{kind:'drop',component:c.id,label:'Vo',unit:'V'}}),total=Number(res.metrics[0].value.split(' ')[0]);
 near(total,Math.sqrt(1.380649e-23*300.15/1e-9)*1e6,.1);
});

test('Fourier separa armónicos y calcula THD de una cuadrada',()=>{
 const p=chain([['funcgen',{value:1,frequency:1000,waveform:1,duty:.5}],['resistor',{value:1000}]]),[v]=p.components,res=fourierAnalysis(p,{output:{kind:'drop',component:v.id,label:'V',unit:'V'},fundamental:1000,harmonics:7,settle:1,cycles:4,samplesPerCycle:1000});
 const y=res.panels[0].traces[0].y;
 near(y[0],4/Math.PI,.01);near(y[1],0,.01);near(y[2],4/(3*Math.PI),.01);
 const thd=parseFloat(res.metrics.find(m=>m.label==='THD').value);near(thd,Math.sqrt(1/9+1/25+1/49)*100,1);
});

test('Sensibilidad de un divisor y su peor caso',()=>{
 const p=chain([['dc',{value:-10}],['resistor',{value:1000}],['resistor',{value:1000}]]),[,,r2]=p.components,res=sensitivityAnalysis(p,{output:{kind:'drop',component:r2.id,label:'Vo',unit:'V'}});
 assert.equal(res.table.rows.length,2);
 near(Math.abs(Number(res.table.rows[0][3])),.5,.01);near(Math.abs(Number(res.table.rows[1][3])),.5,.01);
 const min=parseFloat(res.metrics[1].value),max=parseFloat(res.metrics[2].value);near(Math.abs(max-min),.5,.02);
});

test('Comportamiento eléctrico de los dispositivos nuevos',()=>{
 const run=(id,o={})=>{const p=loadExample(id);return {p,r:simulate(p,{...p.simulation,mode:p.simulation.mode||'transient',faults:false,...o})};};
 {const {p,r}=run('component-tl431');near(r.readings[p.components.find(c=>c.type==='tl431').id].voltage,2.495,.01);}
 {const {p,r}=run('component-igbt',{duration:.0007});const q=p.components.find(c=>c.type==='igbt');assert.ok(r.series.some(s=>s.readings[q.id]?.voltage<3));assert.ok(r.series.some(s=>s.readings[q.id]?.voltage>20));}
 {const {p,r}=run('component-varistor');const d=p.components.find(c=>c.type==='varistor'),peak=Math.max(...r.series.slice(1).map(s=>Math.abs(s.readings[d.id].voltage)));assert.ok(peak<260&&peak>170,'pico '+peak);}
 {const {p,r}=run('component-solarcell');const v=r.readings[p.components.find(c=>c.type==='solarcell').id].voltage;assert.ok(v>12&&v<17.1,'V '+v);}
 {const {p,r}=run('component-cell');near(r.readings[p.components.find(c=>c.type==='cell').id].voltage,12/1.05,.01);}
 {const {p,r}=run('component-threephase');const load=p.components.filter(c=>c.type==='resistor'),sum=load.reduce((s,c)=>s+r.readings[c.id].current,0);near(sum,0,1e-3);}
 {const {p,r}=run('component-wattmeter',{duration:.1,steps:2000});const w=r.readings[p.components.find(c=>c.type==='wattmeter').id];near(w.meta.meanPower,.5,.02);}
 {const {p,r}=run('component-bsource');const load=p.components.find(c=>c.type==='resistor'),peak=Math.max(...r.series.slice(1).map(s=>Math.abs(s.readings[load.id].voltage)));assert.ok(peak>.8&&peak<=1.01,'pico '+peak);}
 {const {p,r}=run('component-vswitch');const load=p.components.find(c=>c.type==='resistor'),values=r.series.slice(1).map(s=>Math.abs(s.readings[load.id].voltage));assert.ok(Math.max(...values)>11.9);assert.ok(Math.min(...values)<.01);}
 {const {p,r}=run('component-lm393');const u=p.components.find(c=>c.type==='lm393'),values=r.series.slice(1).map(s=>s.readings[u.id].voltage);assert.ok(Math.max(...values)>4.5);assert.ok(Math.min(...values)<.3);}
});

test('Lógica secuencial nueva: JK invierte, latches retienen, decodificador y sumador',()=>{
 const samples=(id,type,pin,o={})=>{const p=loadExample(id),c=p.components.find(x=>x.type===type),r=simulate(p,{mode:'transient',duration:p.simulation.duration,steps:400,faults:false,...o});return r.series.slice(1).map(s=>s.readings[c.id].pinVoltages[pin]);};
 const edges=v=>{let n=0;for(let i=1;i<v.length;i++)if((v[i]>2.5)!==(v[i-1]>2.5))n++;return n;};
 assert.ok(edges(samples('component-jkff','jkff',4))>=3);
 assert.ok(edges(samples('component-srlatch','srlatch',3))>=2);
 assert.ok(edges(samples('component-dlatch','dlatch',3))>=2);
 const decoder=samples('component-hc138','hc138',5);assert.ok(decoder.some(v=>v<1)&&decoder.some(v=>v>4));
 const sum=loadExample('component-hc283'),c=sum.components.find(x=>x.type==='hc283'),r=simulate(sum,{mode:'transient',duration:.05,steps:50,faults:false}).readings[c.id];
 assert.ok(Number.isInteger(r.meta.sum));assert.ok(r.meta.sum===8||r.meta.sum===9,'suma '+r.meta.sum);
});

test('Convertidores conmutados alcanzan la tensión esperada',()=>{
 const run=(id,duration)=>{const p=loadExample(id),load=p.components.find(c=>c.type==='resistor'),r=simulate(p,{mode:'transient',duration,steps:3000,faults:false,semiconductors:'physical',timestep:'adaptive'});return r.series.slice(-300).reduce((s,x)=>s+Math.abs(x.readings[load.id].voltage),0)/300;};
 const buck=run('lab-buck',.012);assert.ok(buck>10.5&&buck<13.5,'buck '+buck);
 const boost=run('lab-boost',.012);assert.ok(boost>19&&boost<25.5,'boost '+boost);
});

test('Todos los ejemplos corren con paso adaptativo y modelos físicos',()=>{
 for(const e of examples){
  const p=loadExample(e.id);
  assert.doesNotThrow(()=>simulate(p,{mode:'transient',duration:p.simulation?.duration??.02,steps:Math.min(p.simulation?.steps??200,200),faults:true,semiconductors:'physical',timestep:'adaptive'}),e.id);
 }
});

test('Cada componente del catálogo tiene ejemplo válido y sin terminales libres',()=>{
 for(const c of catalog){const e=examples.find(x=>x.type===c.type);assert.ok(e,c.type);const p=validateProject(loadExample(e.id));if(['wscontroller'].includes(c.type))continue;assert.deepEqual(checkCircuit(p).filter(i=>i.level==='error'),[],c.type);}
});
