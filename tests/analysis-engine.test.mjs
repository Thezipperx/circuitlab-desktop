import test from 'node:test';
import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';
import {makeComponent} from '../dist/catalog.mjs';
import {acAnalysis,bodeMetrics,dcSweep,monteCarlo,operatingPoint,parameterSweep,sweepValues,thevenin} from '../dist/analysis.mjs';
import {runAnalysis,availableOutputs} from '../dist/analysis.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {diodeEvaluate,diodeParameters,wrightOmega} from '../dist/semiconductors.mjs';
import {LinearSolver,solveComplex} from '../dist/solver.mjs';

let serial=0;
const part=(type,x,y,extra={})=>({...makeComponent(type,x,y,[]),id:'p'+(++serial),ref:'X'+serial,...extra});
// Two-terminal parts in a row share pins at x = 100k + 50. Both ends are grounded.
function chain(list){
 const components=list.map(([type,extra],i)=>part(type,i*100,0,extra));
 components.push(part('ground',-50,30),part('ground',list.length*100-50,30));
 return {version:1,id:'t',name:'t',description:'',components,wires:[]};
}
const near=(a,b,tolerance)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} no está a ${tolerance} de ${b}`);

test('Gear-2 conserva la energía de un RLC de alto Q mucho mejor que Euler',()=>{
 const run=integration=>{
  const p=chain([['dc',{value:1}],['resistor',{value:.001}],['inductor',{value:1e-3}],['capacitor',{value:1e-6}]]),c=p.components[3],period=2*Math.PI*Math.sqrt(1e-9);
  const series=simulate(p,{mode:'transient',duration:20*period,steps:1280,faults:false,integration}).series.slice(-64).map(s=>Math.abs(Math.abs(s.readings[c.id].voltage)-1));
  return Math.max(...series);
 };
 assert.ok(run('euler')<.01,'Euler amortigua artificialmente');
 assert.ok(run('gear2')>.9);
 assert.ok(run('trapezoidal')>.97);
});

test('La integración de segundo orden converge con pendiente dos',()=>{
 const error=(steps,integration)=>{
  const p=chain([['dc',{value:1}],['resistor',{value:1000}],['capacitor',{value:1e-6}]]),c=p.components[2];
  const rows=simulate(p,{mode:'transient',duration:.005,steps,faults:false,integration}).series.slice(1);
  return Math.max(...rows.map(s=>Math.abs(Math.abs(s.readings[c.id].voltage)-(1-Math.exp(-s.time/.001)))));
 };
 assert.ok(error(100,'gear2')/error(400,'gear2')>8);
 assert.ok(error(100,'euler')/error(400,'euler')<5);
});

test('La integración continúa igual al reanudar una captura en lotes',()=>{
 const p=chain([['ac',{value:5,frequency:1000}],['resistor',{value:100}],['capacitor',{value:1e-6}]]),c=p.components[2],options={mode:'transient',faults:false};
 const whole=simulate(p,{...options,duration:.004,steps:400});
 const first=simulate(p,{...options,duration:.002,steps:200}),second=simulate(p,{...options,duration:.002,steps:200,initialState:first.state});
 near(second.readings[c.id].voltage,whole.readings[c.id].voltage,1e-9);
});

test('Las condiciones iniciales cargan capacitor e inductor',()=>{
 const p=chain([['capacitor',{value:1e-6,ic:5}],['inductor',{value:1e-3}]]),c=p.components[0],period=2*Math.PI*Math.sqrt(1e-9);
 const rows=simulate(p,{mode:'transient',duration:period/2,steps:200,faults:false}).series;
 near(rows.at(1).readings[c.id].voltage,5,.05);
 near(rows.at(-1).readings[c.id].voltage,-5,.05);
});

test('Arranque desde el punto de operación elimina el transitorio de polarización',()=>{
 const p=chain([['dc',{value:10}],['resistor',{value:1000}],['capacitor',{value:1e-6}]]),c=p.components[2];
 const rows=simulate(p,{mode:'transient',duration:.001,steps:50,faults:false,initialConditions:'op'}).series;
 near(Math.abs(rows[0].readings[c.id].voltage),10,1e-3);
 near(Math.abs(rows.at(-1).readings[c.id].voltage),10,1e-3);
});

test('Wright omega resuelve su ecuación en todo el rango',()=>{
 for(const x of [-30,-5,0,1,10,100,1000,1e5]){const w=wrightOmega(x);near(w+Math.log(w),x,1e-9*Math.max(1,Math.abs(x)));}
});

test('Diodo físico cumple Shockley con su resistencia serie',()=>{
 const model=diodeParameters({forwardVoltage:.7,referenceCurrent:.01,ideality:1.8,seriesResistance:.5});
 near(diodeEvaluate(.7,model).current,.01,1e-6);
 const {current,conductance}=diodeEvaluate(.65,model),h=1e-6;
 near(conductance,(diodeEvaluate(.65+h,model).current-diodeEvaluate(.65-h,model).current)/(2*h),1e-6);
 assert.ok(current>0);
 assert.ok(Number.isFinite(diodeEvaluate(1000,model).current));
 near(diodeEvaluate(-5,model).current,-model.saturation,1e-10);
});

test('Diodo físico resuelve 5 V y 1 kΩ con caída realista',()=>{
 const p=chain([['dc',{value:-5}],['resistor',{value:1000}],['diode',{}]]),d=p.components[2],r=simulate(p,{mode:'dc',faults:false,semiconductors:'physical'}).readings[d.id];
 assert.ok(r.voltage>.6&&r.voltage<.72,'Vf '+r.voltage);
 near(r.current,(5-r.voltage)/1000,1e-5);
});

test('BJT físico en emisor común queda polarizado con β y Vbe esperados',()=>{
 const q=part('npn',0,0,{value:100}),components=[q,part('ground',0,80),part('resistor',0,-100,{value:1000,rotation:90}),part('dc',0,-200,{value:-12,rotation:90}),part('ground',0,-220),part('resistor',-100,0,{value:470000}),part('dc',-200,0,{value:-5.7}),part('ground',-250,30)];
 const r=simulate({version:1,id:'b',name:'b',description:'',components,wires:[]},{mode:'dc',faults:false,semiconductors:'physical'}).readings[q.id],[ic,ib]=r.terminalCurrents;
 assert.ok(ic/ib>95&&ic/ib<125,'beta '+ic/ib);
 near(r.pinVoltages[1]-r.pinVoltages[2],.62,.06);
 near(r.pinVoltages[0],12-1000*ic,1e-6);
});

test('MOSFET físico sigue la ecuación cuadrática en saturación',()=>{
 const m=part('nmos',0,0,{value:2,transconductance:.1,lambda:0}),components=[m,part('ground',0,80),part('resistor',0,-100,{value:1,rotation:90}),part('dc',0,-200,{value:-10,rotation:90}),part('ground',0,-220),part('dc',-100,0,{value:-4}),part('ground',-150,30)];
 const r=simulate({version:1,id:'m',name:'m',description:'',components,wires:[]},{mode:'dc',faults:false,semiconductors:'physical'}).readings[m.id];
 near(r.terminalCurrents[0],.5*.1*2**2,1e-6);
});

test('Nodos solo capacitivos se resuelven con aviso y fuentes en paralelo se nombran',()=>{
 const p=chain([['dc',{value:5}],['capacitor',{}],['capacitor',{}]]),r=simulate(p,{mode:'dc'});
 assert.ok(r.warnings.some(w=>/Nodo flotante/.test(w)));
 const q=chain([['dc',{value:5}],['dc',{value:-5}]]);
 assert.throws(()=>simulate(q,{mode:'dc'}),e=>/singular/.test(e.message)&&e.components.length===2);
});

test('LU reutiliza la factorización de un circuito lineal',()=>{
 const p=chain([['ac',{value:1,frequency:1000}],['resistor',{value:1000}],['capacitor',{value:1e-6}]]),stats=simulate(p,{mode:'transient',duration:.002,steps:200,faults:false}).solverStats;
 assert.ok(stats.factorizations<10,'factorizaciones '+stats.factorizations);
 assert.ok(stats.reuses>180);
 const solver=new LinearSolver(2);
 assert.deepEqual(solver.solve([[2,0],[0,4]],[2,4]),[1,1]);
 assert.deepEqual(solver.solve([[2,0],[0,4]],[4,8]),[2,2]);
 assert.equal(solver.factorizations,1);
});

test('solveComplex resuelve un sistema 2×2 complejo',()=>{
 // (1+j)a + b = 1 ; a + (1-j)b = 0 has a = (1-j)/(1), b = -1 for this system.
 const re=new Float64Array([1,1,1,1]),im=new Float64Array([1,0,0,-1]),x=solveComplex(re,im,new Float64Array([1,0]),new Float64Array(2),2);
 const r1=x.re[0]-x.im[0]+x.re[1],i1=x.re[0]+x.im[0]+x.im[1];near(r1,1,1e-12);near(i1,0,1e-12);
});

test('AC de un filtro RC coincide con la función de transferencia analítica',()=>{
 const p=chain([['ac',{value:5}],['resistor',{value:1000}],['capacitor',{value:1e-6}]]),[source,r,c]=p.components;
 const out={kind:'drop',component:c.id,label:'V(C)',unit:'V'},res=acAnalysis(p,{source:source.id,start:1,stop:1e6,points:121,outputs:[out]});
 const [magnitude]=res.panels[0].traces,[phase]=res.panels[1].traces,fc=1/(2*Math.PI*1e-3);
 magnitude.x.forEach((f,i)=>{const expected=-10*Math.log10(1+(f/fc)**2);near(magnitude.y[i],expected,1e-3);});
 phase.x.forEach((f,i)=>near(Math.abs(phase.y[i]),Math.abs(Math.atan(f/fc)*180/Math.PI),.02+Math.abs(phase.y[0])));
 const corner=res.metrics.find(m=>/superior/.test(m.label));
 assert.ok(corner&&/159/.test(corner.value),corner?.value);
});

test('AC de un RLC serie resuena donde predice 1/(2π√LC)',()=>{
 const p=chain([['ac',{value:1}],['inductor',{value:1e-3}],['capacitor',{value:1e-6}],['resistor',{value:10}]]),[source,,,r]=p.components;
 const res=acAnalysis(p,{source:source.id,start:100,stop:1e5,points:801,outputs:[{kind:'drop',component:r.id,label:'V(R)',unit:'V'}]}),[trace]=res.panels[0].traces;
 const peak=trace.y.indexOf(Math.max(...trace.y));
 near(trace.x[peak],5032.9,60);near(trace.y[peak],0,.01);
});

test('AC de transformador conserva la relación de espiras',()=>{
 const v=part('ac',0,0,{value:1}),t=part('transformer',200,0,{value:2,coupling:.9999,windingResistance:.001}),load=part('resistor',400,0,{value:1e6,rotation:90}),g1=part('ground',-100,100),g2=part('ground',300,100);
 const wires=[{id:'a',points:[{x:-50,y:0},{x:-50,y:-30},{x:150,y:-30}]},{id:'b',points:[{x:50,y:0},{x:50,y:60},{x:150,y:60},{x:150,y:30}]},{id:'c',points:[{x:50,y:60},{x:-100,y:60},{x:-100,y:70}]},{id:'d',points:[{x:250,y:-30},{x:400,y:-30},{x:400,y:-50}]},{id:'e',points:[{x:250,y:30},{x:300,y:30},{x:300,y:70}]},{id:'f',points:[{x:400,y:50},{x:400,y:70},{x:300,y:70}]}];
 const res=acAnalysis({version:1,id:'x',name:'x',description:'',components:[v,t,load,g1,g2],wires},{source:v.id,start:1000,stop:2000,points:3,outputs:[{kind:'drop',component:load.id,label:'V',unit:'V'}]});
 near(res.panels[0].traces[0].y[0],20*Math.log10(.5),.05);
});

test('Amplificador con ganancia finita muestra el GBW en AC',()=>{
 const u=part('opamp',0,0,{value:1e5,gbw:1e6,rail:15}),vin=part('ac',-200,-20,{value:1}),gin=part('ground',-250,10),gfb=part('ground',100,80);
 const wires=[{id:'a',points:[{x:-150,y:-20},{x:-50,y:-20}]},{id:'b',points:[{x:50,y:0},{x:50,y:60},{x:-80,y:60},{x:-80,y:20},{x:-50,y:20}]},{id:'c',points:[{x:-250,y:-20},{x:-250,y:-20+0}]}];
 wires.pop();
 const p={version:1,id:'o',name:'o',description:'',components:[u,vin,part('ground',-250,10),gfb],wires};
 const res=acAnalysis(p,{source:vin.id,start:1e3,stop:1e8,points:101,outputs:[{kind:'node',component:u.id,terminal:2,label:'Vo',unit:'V'}]}),[trace]=res.panels[0].traces;
 near(trace.y[0],0,.01);
 const corner=interpolate(trace,-3.0103);near(corner/1e6,1,.05);
});
function interpolate(trace,level){for(let i=1;i<trace.y.length;i++)if(trace.y[i]<level)return trace.x[i-1]*(trace.x[i]/trace.x[i-1])**((level-trace.y[i-1])/(trace.y[i]-trace.y[i-1]));return NaN;}

test('Métricas de Bode encuentran cruce y margen de fase',()=>{
 const f=[1,10,100,1000],m=bodeMetrics(f,[20,20,0.1,-20],[0,-45,-90,-135]);
 assert.ok(m.some(x=>x.label==='Margen de fase'));
});

test('Barrido DC recorre una curva y la familia de curvas de una resistencia',()=>{
 const p=chain([['dc',{value:0}],['resistor',{value:1000}],['resistor',{value:1000}]]),[v,,r2]=p.components;
 const res=dcSweep(p,{target:{component:v.id,property:'value',label:'V1',unit:'V'},start:0,stop:10,points:11,outputs:[{kind:'drop',component:r2.id,label:'V(R2)',unit:'V'}]});
 const [trace]=res.panels[0].traces;assert.equal(trace.y.length,11);near(Math.abs(trace.y.at(-1)),5,1e-9);
 const family=dcSweep(p,{target:{component:v.id,property:'value',label:'V1',unit:'V'},start:0,stop:10,points:5,second:{component:r2.id,property:'value',start:1000,stop:3000,points:3,unit:'Ω'},outputs:[{kind:'drop',component:r2.id,label:'V(R2)',unit:'V'}]});
 assert.equal(family.panels[0].traces.length,3);
 near(Math.abs(family.panels[0].traces[2].y.at(-1)),7.5,1e-9);
});

test('Barrido paramétrico compara transitorios',()=>{
 const p=chain([['dc',{value:1}],['resistor',{value:1000}],['capacitor',{value:1e-6}]]),[,r,c]=p.components;
 const res=parameterSweep(p,{target:{component:r.id,property:'value',label:'R',unit:'Ω'},values:[1000,2000],analysis:{type:'transient',duration:.001,steps:100},outputs:[{kind:'drop',component:c.id,label:'V(C)',unit:'V'}]}),[fast,slow]=res.panels[0].traces;
 assert.ok(Math.abs(fast.y.at(-1))>Math.abs(slow.y.at(-1)));
});

test('Monte Carlo es reproducible con semilla y dispersa el corte',()=>{
 const build=()=>chain([['ac',{value:1}],['resistor',{value:1000}],['capacitor',{value:1e-6}]]),p=build(),[source,,c]=p.components;
 const options={runs:30,seed:7,tolerances:{resistor:.05,capacitor:.1},analysis:{type:'ac',source:source.id,start:10,stop:1e4,points:61},outputs:[{kind:'drop',component:c.id,label:'V',unit:'V'}]};
 const a=monteCarlo(p,options),b=monteCarlo(p,options);
 assert.deepEqual(a.histogram,b.histogram);
 const spread=new Set(a.histogram.map(v=>v.toFixed(0)));assert.ok(spread.size>5);
 const mean=a.histogram.reduce((s,v)=>s+v,0)/a.histogram.length;near(mean,159,8);
});

test('Thévenin de un divisor devuelve Vth y Rth',()=>{
 const p=chain([['dc',{value:-12}],['resistor',{value:1000}],['resistor',{value:3000}]]),[,r1]=p.components,res=thevenin(p,{positive:{component:r1.id,terminal:1},negative:null});
 near(Math.abs(res.voltage),9,1e-6);near(res.resistance,750,.01);near(Math.abs(res.norton),.012,1e-6);near(res.maximumPower,81/3000,1e-6);
});

test('Punto de operación lista redes y componentes',()=>{
 const p=chain([['dc',{value:10}],['resistor',{value:1000}],['resistor',{value:1000}]]),res=operatingPoint(p);
 assert.ok(res.nets.length>=2);
 assert.ok(res.components.some(c=>Math.abs(Math.abs(c.current)-.005)<1e-9));
});

test('sweepValues genera escalas lineales y logarítmicas válidas',()=>{
 assert.deepEqual(sweepValues(0,10,3),[0,5,10]);
 const log=sweepValues(1,100,3,'log');near(log[1],10,1e-9);
 assert.throws(()=>sweepValues(0,10,3,'log'),/positivos/);
});

// ---- Noise, sensitivity and the port of a load ----
const bench=parts=>buildProject({name:'Banco',parts}).project,current=(ref,value,...pins)=>({type:'current',ref,value,pins}),R=(ref,value,...pins)=>({type:'resistor',ref,value,pins}),of=(p,ref)=>p.components.find(c=>c.ref===ref).id,output=(p,label)=>availableOutputs(p).find(o=>o.label===label),real={semiconductors:'physical'};
test('una red no tiene ruido respecto de sí misma (issue 85)',()=>{
 const p=bench([current('I1',1e-3,'A','GND'),R('R1',1e3,'A','GND'),R('R2',1e3,'A','A')]),run=label=>runAnalysis(p,{type:'noise',source:of(p,'I1'),start:1,stop:1e6,points:5,output:output(p,label),simulation:real});
 assert.deepEqual([...run('V(R2)').panels[0].traces[0].y],[0,0,0,0,0]);assert.equal(run('V(R2)').metrics[0].value,'0 V RMS');near(run('V(R1)').panels[0].traces[0].y[2],Math.sqrt(4*1.380649e-23*300.15*1e3),1e-12);
});
test('la parte de cada uno en el ruido sale de la misma cuenta que el total (issue 86)',()=>{
 const p=bench([current('I1',1e-3,'A','GND'),R('R1',1e3,'A','GND'),{type:'capacitor',ref:'C1',value:1e-6,esr:10,pins:['A','GND']}]),run=points=>runAnalysis(p,{type:'noise',source:of(p,'I1'),start:1,stop:20000,points,output:output(p,'V(R1)'),simulation:real}),share=r=>Object.fromEntries(r.metrics.slice(2).map(m=>[m.label,Number(m.value.replace(' %',''))]));
 assert.deepEqual(share(run(10)),{'R1 térmico':60.8,'C1 ESR':39.2});
 // By trapezoids over the curve of the total, as anyone could do from the graph.
 const r=run(160),{x,y}=r.panels[0].traces[0];let whole=0,part=0;const own=f=>{const g=10/(100+(1/(2*Math.PI*f*1e-6))**2);return g/(g+1e-3);};for(let i=1;i<x.length;i++){const h=(x[i]-x[i-1])/2;whole+=h*(y[i]**2+y[i-1]**2);part+=h*(y[i]**2*own(x[i])+y[i-1]**2*own(x[i-1]));}near(share(r)['C1 ESR'],100*part/whole,.06);
});
test('Sensibilidad cuenta lo que avisan sus corridas (issue 87)',()=>{
 const p=bench([{type:'dc',ref:'V1',value:12,pins:['VCC','GND']},{type:'npn',ref:'Q1',value:150,pins:['VCC','B','GND']},{type:'dc',ref:'V2',value:.7,pins:['B','GND']},R('R1',1e3,'VCC','GND')]),hot={semiconductors:'physical',heating:true},request={output:output(p,'I(V1)'),simulation:hot},r=runAnalysis(p,{type:'sensitivity',...request});
 assert.equal(r.warnings.filter(w=>/Q1.*250 °C/.test(w)).length,1);assert.deepEqual(runAnalysis(p,{type:'sensitivity',...request,simulation:real}).warnings,[]);
});
test('el equivalente que ve una carga lleva los cables que le llegan (issue 89)',()=>{
 const full={semiconductors:'physical',cables:'all',typical:true},seen=(parts,ref,simulation)=>{const p=bench(parts),id=of(p,ref),r=thevenin(p,{positive:{component:id,terminal:0},negative:{component:id,terminal:1},exclude:id,simulation}),at=value=>simulate({...p,components:p.components.map(c=>c.id===id?{...c,value}:c)},{mode:'dc',faults:false,...simulation}).readings[id],[a,b]=[at(100),at(1e4)],ohms=(a.voltage-b.voltage)/(b.current-a.current);
  // Two other loads in the same place say the same line.
  near(r.resistance,ohms,1e-6*ohms+1e-9);near(r.voltage,a.voltage+a.current*ohms,1e-6);return r;};
 const r=seen([{type:'dc',ref:'V1',value:.4,pins:['A','GND']},R('R1',1,'A','GND')],'R1',full);near(r.resistance,.0238636,1e-6);near(r.norton,16.7619,1e-3);
 for(const simulation of [real,full])seen([{type:'dc',ref:'V1',value:10,pins:['A','GND']},R('R1',1e3,'A','B'),R('R2',2e3,'B','GND'),R('R3',3e3,'A','C'),R('R4',1e3,'C','GND'),R('RL',470,'B','C')],'RL',simulation);
});
test('una parte pasiva no puede ser el estímulo del ruido ni de la respuesta en frecuencia (issue 90)',()=>{
 const p=bench([current('I1',1e-3,'A','GND'),R('R1',1e3,'A','GND')]),ask={source:of(p,'R1'),start:1e3,stop:2e3,points:2,simulation:real};for(const more of [{type:'noise',output:output(p,'V(R1)')},{type:'ac',outputs:[output(p,'V(R1)')]}])assert.throws(()=>runAnalysis(p,{...ask,...more}),/R1 no puede ser el estímulo/);
 assert.equal(runAnalysis(p,{...ask,type:'noise',source:of(p,'I1'),output:output(p,'V(R1)')}).panels[1].unit,'A/√Hz');
});
