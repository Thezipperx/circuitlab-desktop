// The curve of a part is the one that the calculation uses, and points of a datasheet give its parameters back.
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {byType,makeComponent,parseValue} from '../dist/catalog.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {validateProject} from '../dist/project.mjs';
import {simulate} from '../dist/engine.mjs';
import {runAnalysis,availableOutputs} from '../dist/analysis.mjs';
import {applyPart} from '../dist/parts.mjs';
import {hasCurve,curveOf,transferOf,curveValues,curveFields,curveHint,setCurveValue,fitCurve,leastSquares,readPoints,junctionOf} from '../dist/curves.mjs';
import {CurvePanel} from '../dist/curve-ui.mjs';
import {Plot} from '../dist/plot.mjs';

const near=(a,b,part,what='')=>assert.ok(Math.abs(a-b)<=part*Math.abs(b)+1e-15,`${what} ${a} en vez de ${b}`),app={semiconductors:'physical',faults:false,mode:'dc'};
const P=parts=>validateProject(buildProject({parts}).project),put=(p,ref,part)=>validateProject({...p,components:p.components.map(c=>c.ref===ref?{...c,...part,id:c.id,ref:c.ref,x:c.x,y:c.y,rotation:c.rotation}:c)}),read=(p,ref,o={})=>simulate(p,{...app,...o}).readings[p.components.find(c=>c.ref===ref).id];
const types=['diode','schottky','led','zener','npn','pnp','nmos','pmos','jfet','pjfet','thermistor','ldr','capacitor','electrolytic','inductor','opamp','varistor'],own=type=>({...makeComponent(type,0,0,[])});
/** Some points of a trace, away from its ends. */
const picks=(t,n=6)=>Array.from({length:n},(_,i)=>{const k=Math.round((.15+.8*i/(n-1))*(t.x.length-1));return [t.x[k],t.y[k]];});

test('cada tipo con curva la dibuja, con sus valores y con la forma de escribir sus puntos',()=>{
 for(const type of types){assert.ok(hasCurve(type),type);const c=own(type),data=curveOf(c),values=curveValues(c);assert.ok(data.title&&data.panels[0].traces.length>=1);for(const t of data.panels[0].traces){assert.equal(t.x.length,t.y.length);assert.ok(t.x.every(Number.isFinite)&&t.y.every(Number.isFinite),type);assert.ok(new Set(t.y).size>10,type+' es plana');}for(const key of curveFields(type))assert.ok(Number.isFinite(values[key]),`${type} ${key}`);assert.match(curveHint(type),/»/);}
 assert.ok(!hasCurve('resistor')&&!hasCurve('arduino')&&!hasCurve('constructor'));
});
test('la curva de un diodo es la del motor, a cualquier temperatura',()=>{
 for(const type of ['diode','schottky','led'])for(const [c,temperature]of [[own(type),27],[own(type),80],[{...own(type),saturationCurrent:1e-9,ideality:1.6,seriesResistance:.2},27]]){
  const p=put(P([{type:'dc',ref:'V1',value:1,pins:['A','GND']},{type,ref:'D1',pins:['A','GND']}]),'D1',c);for(const [v,i]of picks(curveOf(c,{temperature}).panels[0].traces[0]))near(read(put(p,'V1',{value:v}),'D1',{temperature}).current,i,1e-6,`${type} a ${v} V y ${temperature} °C`);
 }
 const z=own('zener'),p=put(P([{type:'dc',ref:'V1',value:1,pins:['A','GND']},{type:'zener',ref:'D1',pins:['GND','A']}]),'D1',z);for(const [v,i]of picks(curveOf(z).panels[0].traces[0]))near(-read(put(p,'V1',{value:v}),'D1').current,i,1e-6,`zener a ${v} V`);
});
test('las familias de los transistores son las del motor',()=>{
 for(const type of ['npn','pnp']){const s=type==='npn'?1:-1,c=applyPart(own(type),type==='npn'?'2N3904':'2N3906'),p=put(P([{type:'dc',ref:'V1',value:1,pins:['C','GND']},{type:'current',ref:'I1',value:1e-5,pins:['GND','B']},{type,ref:'Q1',pins:['C','B','GND']}]),'Q1',c);for(const t of curveOf(c).panels[0].traces.slice(1,4)){const ib=parseValue(/IB (.+) .?A$/.exec(t.name)?.[1]+/([munpµ]?)A$/.exec(t.name)[1]);for(const [v,i]of picks(t,4))near(s*read(put(put(p,'V1',{value:s*v}),'I1',{value:s*ib}),'Q1').current,i,2e-3,`${type} ${t.name} a ${v} V`);}}
 for(const type of ['nmos','pmos']){const s=type==='nmos'?1:-1,c=applyPart(own(type),type==='nmos'?'IRF540N':'IRF9540N'),p=put(P([{type:'dc',ref:'V1',value:1,pins:['D','GND']},{type:'dc',ref:'V2',value:1,pins:['G','GND']},{type,ref:'M1',pins:['D','G','GND']}]),'M1',c);for(const t of curveOf(c).panels[0].traces.slice(1)){const vgs=Number(/VGS ([\d.]+)/.exec(t.name)[1]);for(const [v,i]of picks(t,4))near(s*read(put(put(p,'V1',{value:s*v}),'V2',{value:s*vgs}),'M1').current,i,.02,`${type} ${t.name} a ${v} V`);}}
 for(const type of ['jfet','pjfet']){const s=type==='jfet'?1:-1,c=own(type),p=put(P([{type:'dc',ref:'V1',value:s*15,pins:['D','GND']},{type:'dc',ref:'V2',value:1,pins:['G','GND']},{type,ref:'J1',pins:['D','G','GND']}]),'J1',c);for(const [v,i]of picks(curveOf(c).panels[0].traces[0]))if(i>1e-6)near(Math.abs(read(put(p,'V2',{value:s*v}),'J1').current),i,.05,`${type} a ${v} V`);}
});
test('la impedancia y la ganancia dibujadas son las del análisis en frecuencia',()=>{
 const sim={...app};for(const [type,more]of [['electrolytic',{value:1e-4,esr:.8}],['capacitor',{value:1e-7,esr:.05}],['inductor',{value:1e-3,windingResistance:2}]]){
  const c={...own(type),...more},p=put(P([{type:'isource',ref:'I1',value:1,pins:['A','GND']},{type:'resistor',ref:'R1',value:1e9,pins:['A','GND']},{type,ref:'X1',pins:['A','GND']}]),'X1',c),out=availableOutputs(p).filter(o=>o.label==='V(A)');
  for(const [f,z]of picks(curveOf(c).panels[0].traces[0]))near(10**(runAnalysis(p,{type:'ac',source:p.components.find(q=>q.ref==='I1').id,start:f,stop:f*1.001,points:2,outputs:out,simulation:sim}).panels[0].traces[0].y[0]/20),z,.002,`${type} a ${f} Hz`);
 }
});
test('puntos de una curva conocida devuelven sus valores',()=>{
 const wide={diode:{saturationCurrent:3e-9,ideality:1.75,seriesResistance:.12},schottky:{saturationCurrent:2e-7,ideality:1.04,seriesResistance:.05},led:{saturationCurrent:1e-18,ideality:2.1,seriesResistance:4},jfet:{value:-3.2,idss:.012},pjfet:{value:2.2,idss:.004},thermistor:{value:4700,beta:3435},ldr:{value:8000,gamma:.85},capacitor:{value:2.2e-7,esr:.015},electrolytic:{value:4.7e-4,esr:.21},inductor:{value:3.3e-5,windingResistance:.08},opamp:{value:2e5,gbw:3e6},varistor:{value:390,exponent:22}};
 for(const [type,truth]of Object.entries(wide)){const c={...own(type),...truth},t=curveOf(c).panels[0].traces[0],rows=picks(t,7).filter(([,y])=>curveOf(c).panels[0].unit==='dB'||y>0),{component,error}=fitCurve(own(type),rows);assert.ok(error<1e-3,`${type}: ${error}`);for(const [key,value]of Object.entries(truth))near(component[key],value,.02,`${type} ${key}`);validateProject({version:1,id:'x',name:'x',components:[component],wires:[]});}
 {const c={...own('zener'),value:6.2,ratings:{onResistance:4}},t=curveOf(c).panels[0].traces[0],{component}=fitCurve(own('zener'),t.x.map((x,k)=>[x,t.y[k]]).filter(([,i])=>i>1e-4));near(component.value,6.2,.01);near(component.ratings.onResistance,4,.05);}
 {const c={...own('npn'),value:210,earlyVoltage:60};const ib=curveOf(c).panels[0].traces[2],most=parseValue(ib.name.replace(/^IB |A$/g,'').replace(' ','')),data=[2,5,9].map(v=>{const k=ib.x.reduce((b,x,i)=>Math.abs(x-v)<Math.abs(ib.x[b]-v)?i:b,0);return [ib.x[k],most,ib.y[k]];}),{component}=fitCurve(own('npn'),data);near(component.value,210,.01);near(component.earlyVoltage,60,.02);
  // With a single VCE, the Early voltage of the part stays; two columns are VBE and IC.
  assert.equal(fitCurve({...own('npn'),earlyVoltage:77},[data[0],data[0].map((v,i)=>i?v*2:v)]).component.earlyVoltage,77);const s=fitCurve(own('npn'),[[.65,.002],[.7,.0138]]).component;near(s.saturationCurrent,2.4e-14,.1);}
 for(const type of ['nmos','pmos']){const s=type==='nmos'?1:-1,c={...own(type),value:s*2.4,transconductance:.8,lambda:.02},rows=curveOf(c).panels[0].traces.slice(1).flatMap(t=>picks(t,4).map(([v,i])=>[s*Number(/VGS ([\d.]+)/.exec(t.name)[1]),s*v,s*i])),{component}=fitCurve(own(type),rows);near(component.value,s*2.4,.01,type);near(component.transconductance,.8,.03);near(component.lambda,.02,.4);const two=fitCurve(own(type),[3,4,5].map(v=>[s*v,s*.4*(v-2.4)**2])).component;near(two.value,s*2.4,.01);near(two.transconductance,.8,.05);}
});
test('con puntos medidos, que no son perfectos, el ajuste los sigue y dice a cuánto queda',()=>{
 // 1N4148, read by eye on a datasheet.
 const {component,error}=fitCurve(own('diode'),readPoints('# 1N4148\n0,6 V; 1 mA\n0,72 V; 10 mA\n0,8; 30m\n0,87 V; 50 mA\n1 V; 130 mA',parseValue));assert.ok(error<.15,`${error}`);assert.ok(component.ideality>1&&component.ideality<3&&component.seriesResistance<2);
 for(const [rows,said]of [[[],/al menos 3/],[[[.6,1e-3]],/al menos 3/],[[[.6,1e-3],[.7,1e-2],[.8]],/misma cantidad/],[[[.6,1e-3,1],[.7,1e-2,1],[.8,1,1]],/lleva 2 valores/],[[[.6,0],[.7,1e-2],[.8,1]],/mayores que cero/]])assert.throws(()=>fitCurve(own('diode'),rows),said);
 const r=leastSquares(([a,b])=>[1,2,3,4].map(x=>a*x+b-(2*x+1)),[0,0],[[-10,10],[-10,10]]);near(r.parameters[0],2,1e-6);near(r.parameters[1],1,1e-6);
});
test('los puntos se leen como se escriben o como salen de una tabla',()=>{
 const read=t=>readPoints(t,parseValue);assert.deepEqual(read('0,65 V; 10 mA\n\n# nota\n1; 1'),[[.65,.01],[1,1]]);assert.deepEqual(read('0.65\t10m'),[[.65,.01]]);assert.deepEqual(read('0.65, 10m'),[[.65,.01]]);assert.deepEqual(read('0,65 10m'),[[.65,.01]]);assert.deepEqual(read('5 V 10 mA'),[[5,.01]]);assert.deepEqual(read('85 °C; 1070 Ω\n100 kHz; 0,12 Ω'),[[85,1070],[1e5,.12]]);const [[a,b,d]]=read('5; 20 µA; 4 mA');near(a,5,1e-9);near(b,2e-5,1e-9);near(d,.004,1e-9);assert.throws(()=>read('1; 2\nuno; dos'),/Fila 2: no se entiende «uno»/);
});
test('el panel cambia un valor, ajusta y vuelve a lo que era',()=>{
 let part=applyPart(own('diode'),'1N4148'),said='';const panel=new CurvePanel({apply:next=>{if(next)part=next;},state:()=>({temperature:27,reading:null}),notify:t=>{said=t;}});panel.usual=own;const input=(key,value)=>({dataset:{curveField:key},value});
 assert.ok(panel.available(part)&&!panel.available(own('resistor')));for(const text of ['Corriente de saturación','Factor de idealidad','Volver a los datos del 1N4148'])assert.ok(panel.html(part).includes(text),text);
 assert.ok(panel.change(input('ideality','1.9'),part));assert.equal(part.ideality,1.9);const bad=input('ideality','-1');panel.change(bad,part);assert.equal(part.ideality,1.9);assert.match(said,/mayor que cero/);assert.equal(bad.value,'1.9');
 const host={querySelector:()=>({value:'0,6;1m\n0,7;8m\n0,8;30m\n0,9;80m'})},on=name=>({closest:s=>s===`[${name}]`?{}:null});assert.ok(panel.click(on('data-curve-fit'),part,host));assert.match(panel.html(part),/Listo: la curva pasa a/);assert.ok(panel.points.list.length===4);
 panel.click(on('data-curve-fit'),part,{querySelector:()=>({value:'0,6;1m'})});assert.match(panel.html(part),/al menos 3 puntos/);panel.click(on('data-curve-reset'),part,host);assert.deepEqual([part.ideality,part.part],[1.752,'1N4148']);
 // A generic one goes back to its voltage at 10 mA.
 let plain=own('diode');const other=new CurvePanel({apply:n=>{if(n)plain=n;},state:()=>({}),notify(){}});other.usual=own;other.change(input('seriesResistance','2'),plain);assert.equal(plain.seriesResistance,2);near(junctionOf(plain).rs,2,1e-9);assert.ok(plain.saturationCurrent>0);other.click(on('data-curve-reset'),plain,host);assert.deepEqual([plain.saturationCurrent,plain.value],[undefined,byType.diode.value]);
});
test('una parte puede tener su tolerancia y su coeficiente de temperatura',()=>{
 const p=P([{type:'dc',ref:'V1',value:10,pins:['A','GND']},{type:'resistor',ref:'R1',value:1000,pins:['A','B'],tolerance:1},{type:'resistor',ref:'R2',value:1000,pins:['B','GND'],temperatureCoefficient:3900}]),out=availableOutputs(p).filter(o=>o.label==='V(B)');
 near(read(p,'R2',{temperature:77}).voltage,10*1.195/2.195,1e-6);near(read(p,'R2').voltage,5,1e-9);
 const spread=project=>{const r=runAnalysis(project,{type:'montecarlo',runs:60,seed:4,tolerances:{resistor:.05},analysis:{type:'dc'},outputs:out,simulation:{...app}}),y=r.panels[0].traces[0].y;return Math.max(...y)-Math.min(...y);},tight=put(p,'R2',{...p.components.find(c=>c.ref==='R2'),tolerance:1});assert.ok(spread(tight)<spread(p)/2.5);
 const rows=runAnalysis(p,{type:'sensitivity',output:out[0],simulation:{...app}}).table.rows;assert.deepEqual(rows.map(r=>[r[0],r[2]]).sort(),[['R1','±1 %'],['R2','±5 %']]);
 assert.throws(()=>put(p,'R1',{...p.components.find(c=>c.ref==='R1'),tolerance:400}),/tolerancia va de/);
});
/** The panel over a part, as the editor uses it: what it leaves in the circuit and what it says. */
function panelOf(part,state={}){const x={part,said:[]};x.panel=new CurvePanel({apply:n=>{if(n)x.part=n;},state:()=>({temperature:27,reading:null,...state}),notify:t=>x.said.push(t)});x.panel.usual=own;x.change=(key,value)=>{const target={dataset:{curveField:key},value};x.panel.change(target,x.part);return target.value;};x.fit=text=>x.panel.click({closest:s=>s==='[data-curve-fit]'?{}:null},x.part,{querySelector:()=>({value:text})});return x;}
const valid=c=>validateProject({version:1,id:'x',name:'x',components:[{...c,rotation:0}],wires:[]});
test('la curva solo toma los valores que toma el proyecto (issue 55)',()=>{
 for(const [type,key,bad]of [['capacitor','esr','-1'],['capacitor','value','0'],['inductor','windingResistance','-3'],['nmos','lambda','-1'],['opamp','gbw','-5'],['jfet','value','2'],['zener','onResistance','1e13'],['varistor','exponent','1'],['npn','value','-20'],['electrolytic','value','-1u']]){const x=panelOf(own(type)),before=x.part,back=x.change(key,bad);assert.equal(x.part,before,`${type} ${key} ${bad}`);assert.equal(x.said.length,1,`${type} ${key}`);assert.equal(Number(back),Number(curveValues(before)[key].toPrecision(5)));valid(x.part);}
 // And those that it takes go in as before: no losses, an ideal amplifier, a P channel.
 for(const [type,key,good]of [['capacitor','esr','0'],['inductor','windingResistance','0'],['opamp','gbw','0'],['nmos','lambda','0'],['pmos','value','-3'],['jfet','value','-4']]){const x=panelOf(own(type));x.change(key,good);assert.deepEqual(x.said,[]);assert.equal(x.part[key],Number(good));valid(x.part);}
});
test('un punto por el que ninguna pieza puede pasar se explica, y no cambia nada (issue 56)',()=>{
 for(const [type,text,why]of [['capacitor','0; 1\n100; 0.5',/no deja pasar nada a 0 Hz/],['capacitor','-50; 1\n100; 0.5',/0 Hz/],['inductor','-1; 1\n100; 5',/no puede ser negativa/],['opamp','-1; 100\n1k; 60',/no puede ser negativa/],['ldr','0; 1M\n10; 20k',/luz de cada punto/],['thermistor','-300; 1M\n25; 10k',/273,15/],['diode','0; 1m\n0,6; 2m\n0,7; 10m',/tensión de cada punto/],['varistor','-5; 1m\n230; 10m',/tensión de cada punto/]]){const x=panelOf(own(type)),before=x.part;x.fit(text);assert.ok(x.panel.said.bad,type);assert.match(x.panel.said.text,why);assert.equal(x.part,before);assert.equal(x.panel.points,null);assert.match(x.panel.html(x.part),/fault-message/);}
 // At 0 Hz a coil is its wire: that point is good, and an axis of decades has no place for it.
 const coil=panelOf(own('inductor'));coil.fit('0; 0,4\n10k; 63');assert.ok(!coil.panel.said.bad);near(coil.part.windingResistance,.4,1e-3);near(coil.part.value,63/(2*Math.PI*1e4),1e-3);assert.deepEqual(coil.panel.data(coil.part).panels[0].traces.at(-1).x,[1e4]);
});
test('la impedancia que se dibuja es la que se calcula, con las pérdidas de la fidelidad (issue 57)',()=>{
 for(const [type,value,key,loss,said]of [['electrolytic',1e-4,'esr',.1/(2*Math.PI*120*1e-4),/una ESR de 1\.326 Ω/],['inductor',1e-3,'windingResistance',1,/una resistencia de bobinado de 1 Ω/]]){
  const c={...own(type),value},plain=panelOf(c),real=panelOf(c,{typical:true}),flat=x=>{const {y}=x.panel.data(x.part).panels[0].traces[0];return Math.min(...y);};assert.ok(flat(plain)<loss/100);near(flat(real),loss,2e-3,type);assert.match(real.panel.html(c),said);assert.doesNotMatch(plain.panel.html(c),/curve-note/);assert.equal(curveValues(c)[key],0);
  // What the part says of itself is what counts.
  const mine={...c,[key]:loss/4},x=panelOf(mine,{typical:true});near(flat(x),loss/4,2e-3);assert.doesNotMatch(x.panel.html(mine),/curve-note/);
 }
 // An ideal level does not calculate with these curves, and a part that heats up works on that of its temperature.
 assert.match(panelOf(own('diode'),{semiconductors:'ideal'}).panel.html(own('diode')),/semiconductores ideales/);assert.doesNotMatch(panelOf(own('ldr'),{semiconductors:'ideal'}).panel.html(own('ldr')),/semiconductores ideales/);
 const hot=curveOf(own('diode'),{temperature:27,reading:{voltage:.6,current:.02,temperature:85}}).panels[0].traces;assert.match(hot[0].name,/^85 /);assert.equal(hot.at(-1).name,'Punto de trabajo');
});
test('los puntos de transferencia de un transistor van en su propio eje (issue 58)',()=>{
 for(const [type,text,label,sign]of [['nmos','3; 0.05\n4; 0.2','VGS',1],['pmos','-3; -0.05\n-4; -0.2','VGS',-1],['npn','0.65; 0.002\n0.7; 0.0138','VBE',1],['pnp','-0.65; -0.002\n-0.7; -0.0138','VBE',-1]]){
  const x=panelOf(own(type));x.fit(text);assert.ok(!x.panel.said.bad,type+': '+x.panel.said.text);const out=x.panel.data(x.part);assert.match(out.x.label,/^V(DS|CE)$/);assert.ok(!out.panels[0].traces.some(t=>t.name==='Hoja de datos'),type);assert.match(x.panel.html(x.part),/data-curve-transfer/);
  const {x:axis,panels:[{traces:[law,points]}]}=transferOf(x.part,x.panel.points.list);assert.equal(axis.label,label);assert.deepEqual(points.x,text.split('\n').map(l=>Math.abs(parseFloat(l))));
  // The line goes through them.
  points.x.forEach((v,k)=>{let i=law.x.findIndex(q=>q>=v);const t=(v-law.x[i-1])/(law.x[i]-law.x[i-1]);near(law.y[i-1]+t*(law.y[i]-law.y[i-1]),points.y[k],.03,`${type} en ${v} V`);});assert.equal(Math.sign(x.part.value),type.endsWith('mos')?sign:1);
 }
 // With three columns they say their output voltage, and stay on the first curve.
 const x=panelOf(own('nmos'));x.fit('3; 5; 0.0525\n4; 5; 0.21\n4; 10; 0.22');assert.deepEqual(x.panel.data(x.part).panels[0].traces.at(-1).x,[5,5,10]);assert.doesNotMatch(x.panel.html(x.part),/data-curve-transfer/);const q=panelOf(own('pnp'));q.fit('-5; -10u; -1m\n-5; -20u; -2m');near(q.part.value,95.2,.02);assert.deepEqual(q.panel.points.list.map(p=>p.x),[5,5]);
});
test('la curva se vuelve a dibujar cuando cambia cómo se calcula (issue 57)',()=>{
 const line=readFileSync(new URL('../dist/app.mjs',import.meta.url),'utf8').split(/\r?\n/).find(l=>l.startsWith('function calculationChanged('));for(const propertyTab of ['curve','main']){let drawn=0;const ctx=vm.createContext({revision:0,liveMode:false,result:null,pending:null,liveState:null,liveTrace:null,liveShown:null,propertyTab,resetLiveClock(){},persist(){},drawScope(){},runSimulation(){},renderProperties(){drawn++;}});vm.runInContext(line+';calculationChanged({reset:true});',ctx);assert.equal(drawn,propertyTab==='curve'?1:0);}
});
test('dos gráficos a la vista no se recortan uno al otro',()=>{
 globalThis.ResizeObserver??=class{observe(){}};const host=()=>{const part=()=>({innerHTML:'',addEventListener(){},setAttribute(){}}),parts={'.plot-legend':part(),svg:part(),'.plot-tip':part()};return {querySelector:s=>parts[s]};};
 const [a,b]=[host(),host()].map(h=>{const p=new Plot(h,{small:true});p.setData(curveOf(own('diode')));return p.svg.innerHTML;}),name=t=>/<clipPath id="([^"]+)"/.exec(t)[1];assert.notEqual(name(a),name(b));for(const t of [a,b])assert.ok(t.includes(`url(#${name(t)})`));
});
test('el ajuste de un transistor sale del corte, o dice que no pudo (issue 84)',()=>{
 const law=(t,k,...points)=>points.map(v=>[v,k*(v-t)**2/2]),fits=(type,rows,value,k)=>{const {component,error}=fitCurve(own(type),rows);near(component.value,value,1e-3);near(component.transconductance,k,1e-3);assert.ok(error<1e-3,`${error}`);};
 // All the points under the threshold that the part had.
 fits('nmos',law(1,.1,1.25,1.5,1.75),1,.1);fits('pmos',law(1,.1,1.25,1.5,1.75).map(r=>r.map(v=>-v)),-1,.1);fits('nmos',law(.4,2,.5,.6,.7),.4,2);fits('nmos',law(4,20,4.5,5,6),4,20);
 fits('nmos',[1.2,1.4,1.7].flatMap(g=>[.1,1,5].map(d=>{const over=g-1;return [g,d,.1*(d<over?over*d-d*d/2:over*over/2)*(1+.02*d)];})),1,.1);
 const {component}=fitCurve({...own('jfet'),value:-.5,idss:.01},[-1,-2,-3].map(v=>[v,.02*(1-v/-4)**2]));near(component.value,-4,1e-3);near(component.idss,.02,1e-3);
 assert.throws(()=>fitCurve(own('nmos'),[[1,.01],[2,.001],[3,1e-6]]),/Ningún valor de esta pieza da esos puntos/);
});
