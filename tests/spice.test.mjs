// SPICE netlists in and out: the same connections, the same values and the same signals (issues 7 to 11 and 35).
import test from 'node:test';
import assert from 'node:assert/strict';
import {importNetlist,spiceNumber} from '../dist/spice-import.mjs';
import {netlist,leftOut,spiceFormula} from '../dist/spice-export.mjs';
import {simulate} from '../dist/engine.mjs';
import {validateProject} from '../dist/project.mjs';
import {makeComponent} from '../dist/catalog.mjs';
import {loadExample} from '../dist/examples.mjs';
import {compileExpression} from '../dist/expression.mjs';

const APP={semiconductors:'physical',faults:false},near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<=e*Math.max(1,Math.abs(b)),`${a} ≠ ${b}`);
const open=text=>{const {project,...rest}=importNetlist(text);return {...rest,p:validateProject(project)};},part=(p,ref)=>p.components.find(c=>c.ref===ref);
const rest=(p,ref='R1')=>simulate(p,{mode:'dc',...APP}).readings[part(p,ref).id].voltage;
/** The voltage of a part at some instants. */
function during(p,ref,times,{duration=Math.max(...times)*1.0001,steps=1000}={}){const r=simulate(p,{mode:'transient',duration,steps,timestep:'adaptive',...APP}),id=part(p,ref).id;return times.map(t=>{const i=r.series.findIndex(s=>s.time>=t-1e-15),a=r.series[Math.max(0,i-1)],b=r.series[i];return a.readings[id].voltage+(b.readings[id].voltage-a.readings[id].voltage)*(t-a.time)/(b.time-a.time||1);});}
const parts=p=>p.components.filter(c=>!['ground','netlabel'].includes(c.type)).map(c=>c.ref+':'+c.type).join(' ');
const bench=(...list)=>({version:1,id:'banco',name:'Banco',components:list.map(([type,ref,more],i)=>({...makeComponent(type,100+i*200,100,[]),ref,...more})),wires:[]});
const elements=text=>text.split('\n').filter(l=>/^[A-Z]/.test(l)).map(l=>l.split(' ')[0]);

test('las redes son las de la netlist: sin distinguir mayúsculas y sin juntar nombres parecidos (issue 7)',()=>{
 for(const text of ['Prueba 1\nV1 IN 0 DC 10\nR1 in out 1k\nR2 out 0 1k\n.end','Prueba 2\nV1 a/b 0 10\nR1 a/b a_b 1k\nR2 a_b 0 1k\n.end',`Prueba 3\nV1 ${'n'.repeat(24)}a 0 10\nR1 ${'n'.repeat(24)}a ${'N'.repeat(24)}b 1k\nR2 ${'n'.repeat(24)}b 0 1k\n.end`,'Prueba 4\nV1 (a,GND) 10\nR1 a b:1 1k\nR2 b:1 gnd 1k\n.end']){const {p,skipped}=open(text);assert.deepEqual(skipped,[]);near(rest(p,'R2'),5);}
 const {p}=open('Nombres\nV1 a/b 0 10\nR1 a/b a_b 1k\nR2 a_b OUT 1k\nR3 out 0 1k\n.end'),names=new Set(p.components.filter(c=>c.type==='netlabel').map(c=>c.net));assert.ok(names.has('a_b')&&names.has('a_b_2')&&names.has('OUT')&&!names.has('out'),[...names].join(' '));
 // A node that is called as our ground is not it.
 near(rest(open('Masa\nV1 masa 0 10\nR1 masa b 1k\nR2 b 0 1k\n.end').p,'R2'),5);
});
test('solo entra lo que está en el circuito: ni un subcircuito sin usar ni las órdenes de .control (issue 8)',()=>{
 const base='Divisor\nV1 a 0 10\nR1 a b 1k\nR2 b 0 1k\n';
 for(const more of ['.subckt dummy x y\nR3 b 0 1k\n.ends dummy\n','.control\nrun\ndisplay\n.endc\n']){const {p,skipped}=open(base+more+'.end');assert.equal(parts(p),'V1:dc R1:resistor R2:resistor');assert.deepEqual(skipped,[]);near(rest(p,'R2'),5);}
 assert.match(open(base+'.control\nrun\n.endc\n.end').notes.join(),/\.control/);
 // What is used comes in, with its own names and its parameters.
 const {p,skipped}=open('Con subcircuitos\n.param base=2k\nV1 i 0 8\nXA i o PAR\nX2 o 0 CARGA r=4k\n.subckt UNO p q\nR1 p q {base}\n.ends\n.subckt PAR a b\nXU a n UNO\nXV n b UNO\n.ends PAR\n.subckt CARGA a b r=1k\nR1 a b {r}\n.ends\n.end');
 assert.deepEqual(skipped,[]);assert.equal(parts(p),'V1:dc XA_XU_R1:resistor XA_XV_R1:resistor X2_R1:resistor');near(rest(p,'X2_R1'),4);
 // And what is missing is told.
 const lost=open(base+'X1 a b LM358\n.end');assert.deepEqual(lost.skipped,['X1']);assert.match(lost.notes.join(),/X1.*LM358/);assert.throws(()=>importNetlist('Biblioteca\n.subckt LM358 1 2 3\nR1 1 2 1k\n.ends\n.end'),/solo define lm358/i);
 assert.throws(()=>open('Sin fin\nX1 a 0 S\n.subckt S a b\nX1 a b S\n.ends\n.end'),/a sí mismo/);
});
test('cada fuente conserva sus niveles, sus tiempos y su tipo (issue 9)',()=>{
 const source=(line,more='')=>open(`Fuente de prueba\n${line}\nR1 a 0 1k\n${more}.end`).p,values=(p,times,wanted,e=2e-3)=>during(p,'R1',times).forEach((v,i)=>near(v,wanted[i],e));
 values(source('V1 a 0 PULSE(2 5 0 1n 1n 0.5m 1m)'),[1e-4,7.5e-4,1.1e-3,1.75e-3],[5,2,5,2]);values(source('V1 a 0 PULSE(0 5 0.2m 0.1m 0.1m 0.3m 1m)'),[1e-4,2.5e-4,4e-4,6.5e-4,9e-4,1.25e-3],[0,2.5,5,2.5,0,2.5]);
 values(source('V1 a 0 PULSE(0 5 0.2m 1u 1u 0.3m)'),[1e-4,4e-4,6e-4,1.4e-3],[0,5,0,0]);values(source('V1 a 0 PULSE(1 4 1.2m 10u 10u 0.1m 0.25m)','.tran 1u 2m\n'),[1e-4,1.1e-3,1.25e-3,1.4e-3,1.5e-3],[1,1,4,1,4]);
 const sine=t=>-Math.sin(2000*Math.PI*t);values(source('I1 a 0 SIN(0 1m 1k)'),[1e-4,2.5e-4,7.5e-4],[1e-4,2.5e-4,7.5e-4].map(sine),1e-3);
 values(source('V1 a 0 PWL(0 0 1M 5)'),[5e-4,1e-3],[2.5,5]);values(source('V1 a 0 PWL(0 0 0.5m 5 1m 0) r=0'),[2.5e-4,1.5e-3],[2.5,5]);values(source('V1 a 0 PWL REPEAT FOREVER (0 0 0.5m 5 1m 0) ENDREPEAT'),[2.5e-4,1.5e-3],[2.5,5]);
 values(source('V1 a 0 SIN(1 2 1k 0.3m 500 30)'),[1e-4,5e-4],[2,1+2*Math.exp(-500*2e-4)*Math.sin(2000*Math.PI*2e-4+Math.PI/6)]);values(source('V1 a 0 EXP(0 5 0.2m 0.1m 1m 0.2m)'),[1e-4,3e-4],[0,5*(1-Math.exp(-1))]);
 // At rest it gives its direct value; without one, its signal at the first instant.
 for(const [line,v]of [['V1 a 0 DC 1 SIN(0 2 1k)',1],['V1 a 0 PULSE(2 5 0 1n 1n 0.5m 1m)',2],['V1 a 0 SIN(0 2 1k 0 0 90)',2],['V1 a 0 PWL(0 3 1m 5)',3],['V1 a 0 5 AC 1',5],['V1 a 0 AC 1 0 DC=4',4],['V1 a 0 SIN(1 1 1k 1m) DC 7',7]])near(rest(source(line)),v);
 // But a capture starts with the signal and not with that value.
 near(during(source('V1 a 0 DC 1 SIN(0 2 1k)'),'R1',[2.5e-4])[0],2,1e-3);const op=simulate(source('V1 a 0 DC 1 PULSE(0 5 1m 1u 1u 1m 4m)'),{mode:'transient',duration:1e-3,steps:10,initialConditions:'op',timestep:'adaptive',...APP});near(op.series[0].nodes[0],0);
 near(rest(source('V1 a 0 DC {vval}','.param vval=5\n')),5);near(rest(source("V1 a 0 'doble*1.5'",'.param simple=2 doble = {2*simple}\n')),6);
 const lost=open('Sin parámetro\nV1 a 0 DC {vval}\nR1 a 0 1k\n.end');assert.deepEqual(lost.skipped,['V1']);assert.match(lost.notes.join(),/V1.*vval/);
});
test('el tiempo, el arranque y la temperatura son los que pide la netlist',()=>{
 const sim=more=>open(`T\nV1 a 0 5\nR1 a b 1k\nC1 b 0 1u\n${more}\n.end`).p.simulation;
 let s=sim('.tran 10u 5m uic');assert.deepEqual([s.mode,s.duration,s.steps,s.initialConditions],['transient',.005,500,'zero']);s=sim('.tran 5m');assert.deepEqual([s.duration,s.initialConditions],[.005,'op']);assert.equal(sim('.temp 60').temperature,60);assert.equal(sim('.op').mode,'dc');
 assert.equal(part(open('IC\nR1 a 0 1k\nC1 a 0 1u\n.ic V(a)=3\n.tran 10u 1m uic\n.end').p,'C1').ic,3);
});
test('los números de SPICE: M es mili, y también 4k7, µ y los de LTspice',()=>{
 for(const [text,value]of [['1M',1e-3],['2MEG',2e6],['10pF',1e-11],['4.7µ',4.7e-6],['4.7\ufffd',4.7e-6],['1mil',2.54e-5],['.5',.5],['1e-3',1e-3],['5Volt',5]])assert.equal(spiceNumber(text),value,text);
 assert.equal(spiceNumber('4k7',{value:true}),4700);assert.throws(()=>spiceNumber('4k7'));assert.equal(spiceNumber('1A'),1);assert.equal(spiceNumber('10aF',{atto:true}),1e-17);assert.throws(()=>spiceNumber('2N3904',{value:true}));
});
test('una pieza sin su modelo se reconoce por su nombre, y si no se conoce se dice',()=>{
 const {p,skipped,notes}=open('Piezas\nV1 a 0 12\nR1 a c 1k\nR2 a b 470k\nQ1 c b 0 2N3904\nD1 0 c 1N4148\nQ2 c b 0 INVENTADO\n.end');assert.deepEqual([part(p,'Q1').part,part(p,'D1').part],['2N3904','1N4148']);assert.deepEqual(skipped,['Q2']);assert.match(notes.join(),/Q2.*INVENTADO/);
 const mos=part(open('MOS\nM1 d g 0 0 MM W=100u L=2u M=2\nR1 d 0 1k\n.model MM NMOS(VTO=1 KP=100u CGSO=1n)\n.end').p,'M1');near(mos.transconductance,.01);near(mos.cgs,2e-13,1e-20);
 const aside=open('Q\nQ1 c b 0 QX\nR1 c b 1k\n.model QX NPN(BF=150 IS=1e-14 RB=10 IKF=0.3)\n.end');assert.match(aside.notes.join(),/QX.*RB, IKF/);
});
test('dos partes con modelos distintos no lo comparten, y ningún nombre se repite (issue 10)',()=>{
 const {p}=open('Dos diodos\nV1 a 0 5\nD1 a 0 DM1\nD2 a 0 DM2\nD3 a 0 DM1\n.model DM1 D(IS=1e-14 RS=1)\n.model DM2 D(IS=1e-12 RS=10)\n.end'),text=netlist(p),models=new Map([...text.matchAll(/^\.model (\S+) (.*)$/gm)].map(m=>[m[1],m[2]])),of=ref=>new RegExp(`^${ref} \\S+ \\S+ (\\S+)$`,'m').exec(text)[1];
 assert.equal(models.size,2);assert.match(models.get(of('D1')),/IS=1e-14 .*RS=1\)/);assert.match(models.get(of('D2')),/IS=1e-12 .*RS=10\)/);assert.equal(of('D1'),of('D3'));
 const back=open(text).p;for(const ref of ['D1','D2'])for(const key of ['saturationCurrent','ideality','seriesResistance'])near(part(back,ref)[key],part(p,ref)[key],1e-9);
 for(const list of [[['capacitor','C1',{esr:3}],['resistor','CC1_ESR',{value:200}],['resistor','RC1_ESR',{value:200}]],[['ccvs','H1'],['dc','HH1_S'],['dc','VH1_S'],['cccs','h1'],['dc','vH1_S_2']],[['transformer','T1'],['resistor','KT1_1'],['resistor','RKT1_1'],['funcgen','V1',{waveform:4}],['bsource','BV1'],['bsource','V1b']]]){const ids=elements(netlist(bench(...list)));assert.equal(new Set(ids.map(i=>i.toLowerCase())).size,ids.length,ids.join(' '));}
 // The names of the drawing stay as they are.
 assert.deepEqual(elements(netlist(bench(['resistor','R1'],['led','LED1'],['fuse','F1'],['opamp','U1']))).slice(0,4),['R1','DLED1','RF1','XU1']);
});
test('las formas de onda salen con su señal, y vuelven a entrar iguales (issue 11)',()=>{
 const text=(type,more)=>netlist({...bench([type,'V1',more],['resistor','R1']),simulation:{mode:'transient',duration:.004,steps:400}}),line=t=>t.split('\n').filter(l=>/^(?:B?[VI]1|\+)/.test(l)).join('').replace(/\+/g,'');
 const said=[0,1,2,3,4,5,6,7,8].map(waveform=>line(text('funcgen',{value:2,frequency:1000,waveform})));assert.equal(new Set(said).size,9,'cada forma de onda dice algo distinto');assert.match(said[4],/time/);assert.match(said[6],/PWL/);
 // Joined to a resistor, exported, opened again and measured.
 const wired=c=>validateProject({version:1,id:'g',name:'g',components:[{...makeComponent(c.type,100,100,[]),ref:'V1',...c},{...makeComponent('resistor',300,100,[]),ref:'R1'},{...makeComponent('ground',100,200,[]),ref:'GND1'}],wires:[{id:'a',points:[{x:50,y:100},{x:50,y:60},{x:250,y:60},{x:250,y:100}]},{id:'b',points:[{x:150,y:100},{x:150,y:170}]},{id:'c',points:[{x:350,y:100},{x:350,y:170},{x:100,y:170}]}],simulation:{mode:'transient',duration:.004,steps:800}});
 const times=[1.3e-4,4.1e-4,7.7e-4,1.21e-3,2.63e-3,3.9e-3],same=(c,e=2e-3)=>{const p=wired(c),{p:q,skipped}=open(netlist(p));assert.deepEqual(skipped,[]);const a=during(p,'R1',times,{duration:.004,steps:2000}),b=during(q,'R1',times,{duration:.004,steps:2000});a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<=e*(1+Math.abs(v)),`${c.type} ${c.waveform??''}: ${v} ≠ ${b[i]} a ${times[i]} s`));return q;};
 for(const waveform of [0,1,2,3,4,5,6,7,8])for(const type of ['funcgen','isource'])for(const delay of [0,3.3e-4])same({delay,type,value:type==='isource'?.002:2,offset:type==='isource'?.0005:.5,frequency:1000,phase:waveform<4?40:0,waveform,duty:.3,sweepFrequency:5000,sweepTime:.003,modulationFrequency:300,modulationDepth:.4});
 for(const delay of [0,6e-4]){same({type:'pulse',value:-3,frequency:700,duty:.25,delay});same({type:'ac',value:2,offset:1,frequency:900,phase:-50,delay});same({type:'pwl',points:'0 1, 0.3m 4, 0.5m 1',repeat:1,delay});same({type:'isource',waveform:9,points:'0 1m, 0.3m 4m, 0.5m 1m',repeat:1,delay});}
 for(const points of ['0 0; 1m 5; 2m 0','0 0\n1m 5\n2m 0','0 0, 1m 5, 2m 0'])for(const repeat of [0,1]){const q=same({type:'pwl',points,repeat});assert.equal(part(q,'V1').repeat,repeat);assert.equal(part(q,'V1').points,'0 0, 1m 5, 2m 0');}
 // The files that the previous versions wrote open too.
 near(during(open('Vieja\nV1 a 0 PWL(0 0; 1m 5; 2m 0)\nR1 a 0 1k\n.end').p,'R1',[5e-4])[0],2.5);near(during(open('Vieja\nV1 a 0 PWL(0 0\n1m 5\n2m 0)\nR1 a 0 1k\n.end').p,'R1',[5e-4])[0],2.5);
});
test('lo que no tiene equivalente queda anotado, y lo que se exporta conserva su arranque',()=>{
 const p=bench(['resistor','R1'],['555','U1'],['arduino','U2'],['capacitor','C1',{ic:4}],['inductor','L1',{ic:.1,coreSaturation:2}],['switch','SW1',{value:0}],['pot','RV1',{value:1000,position:.25}]);assert.deepEqual(leftOut(p),['U1','U2']);const text=netlist(p);assert.equal(text.match(/NO EXPORTADO/g).length,2);assert.match(text,/^C1 .* IC=4$/m);assert.match(text,/satura en 2 A[^\n]*\nL1 .* IC=0\.1$/m);assert.match(text,/^RSW1 .* 1000000000000$/m);assert.match(text,/^RV1 \S+ \S+ 250$/m);
 const amp=loadExample('lab-opamp-inverting'),back=open(netlist(amp)).p,own=c=>[c.type,c.value,c.rail,c.gbw];assert.deepEqual(own(back.components.find(c=>c.type==='opamp')),own(amp.components.find(c=>c.type==='opamp')));
 assert.match(netlist({...p,simulation:{mode:'transient',duration:.01,steps:500}}),/\n\.tran 0\.00002 0\.01 0 0\.00002 uic\n\.end$/);assert.match(netlist({...p,simulation:{mode:'dc'}}),/\n\.op\n\.end$/);
});
test('las fórmulas se escriben con las funciones que tiene SPICE',()=>{
 for(const text of ['limit(v1*2,-1,1)','if(v1>v2,3,v2)','v1>0&&v2<5?v1^2:-v2','atan2(v1,v2)+round(2.6)','-v1%3','sign(v1)*max(v1,v2)','v1**2-2^3*t'])assert.equal(typeof spiceFormula(text,{v1:'V(a)',v2:'V(b)',t:'time'}),'string');
 assert.equal(spiceFormula('limit(v1,-1,1)+2*t',{v1:'V(a)',v2:'V(b)',t:'time'}),'(min(max(V(a),(-1)),1)+(2*time))');assert.equal(compileExpression('int(2.7)+pwr(-2,2)+uramp(-1)+sgn(-3)')({}),5);
});
test('una PWL repetida vale lo mismo al empezar cada período (issue 35)',()=>{
 const p=open('PWL\nV1 a 0 PWL(0 0 1m 5) r=0\nR1 a 0 1k\n.end').p,r=simulate(p,{mode:'transient',duration:.004,steps:16}),id=part(p,'R1').id,at=k=>r.series[k].readings[id].voltage;
 assert.equal(new Set([4,8,12,16].map(at)).size,1,[4,8,12,16].map(at).join(' '));near(at(4),0);for(const k of [2,6,10,14])near(at(k),2.5);
 // Its corners are respected however far apart the samples are.
 const narrow=open('PWL\nV1 a 0 PWL(0 0 10u 5 20u 5 30u 0 1m 0) r=0\nR1 a b 1k\nC1 b 0 1u\n.end').p,charge=steps=>simulate(narrow,{mode:'transient',duration:.01,steps,timestep:'adaptive'}).series.at(-1).readings[part(narrow,'C1').id].voltage;assert.ok(Math.abs(charge(20)/charge(5000)-1)<.025,charge(20)+' ≠ '+charge(5000));
});
test('un interruptor controlado abre y cierra a tiempo, sean cuantas sean las muestras',()=>{
 const p=loadExample('lab-buck'),load=p.components.find(c=>c.type==='resistor').id,out=steps=>{const r=simulate(p,{mode:'transient',duration:.004,steps,timestep:'adaptive',...APP}),late=r.series.filter(s=>s.time>.0036);return late.reduce((sum,s)=>sum+s.readings[load].voltage,0)/late.length;};
 // 11.855 V in ngspice, and 14.6 V here with 400 samples before.
 for(const steps of [400,2000])near(Math.abs(out(steps)),11.855,4e-3);
});
test('lo de adentro de un subcircuito no se confunde con lo de afuera (issue 39)',()=>{
 const div='.subckt div a b\nR1 a m 1k\nR2 m b 1k\n.ends\n.op\n.end',{p,skipped,notes}=open('Interno\nV1 IN 0 10\nX1 IN 0 div\nR3 X1_m 0 1k\n'+div);assert.deepEqual([skipped,notes],[[],[]]);near(rest(p,'X1_R2'),5);near(rest(p,'R3'),0);
 // The name that was written stays, and the one that is made gives way. Its path, as SPICE writes it, is the inner node.
 const labels=new Set(p.components.filter(c=>c.type==='netlabel').map(c=>c.net));assert.ok(labels.has('X1_m')&&labels.has('X1_m_2'));const top=simulate(p,{mode:'dc',...APP}),at=net=>top.readings[p.components.find(c=>c.net===net).id].pinVoltages[0];near(at('X1_m'),0);near(at('X1_m_2'),5);
 near(rest(open('Ruta\nV1 IN 0 10\nX1 IN 0 div\nR3 x1.M 0 1k\n'+div).p,'R3'),10/3);
 // The same for two instances whose names add up to the same one, with the sources that they measure.
 const nested=open('Anidados\nV1 IN 0 10\nX1 IN 0 outer\nX1_X2 IN 0 inner k=3k\n.subckt outer a b\nX2 a b inner k=1k\n.ends\n.subckt inner a b k=1k\nR1 a m 1k\nV1 m k 0\nR2 k b {k}\nF1 0 q V1 1000\nR3 q 0 1\n.ends\n.op\n.end');assert.deepEqual(nested.skipped,[]);
 const found=nested.p.components.filter(c=>/^X1_X2_R3/.test(c.ref)).map(c=>simulate(nested.p,{mode:'dc',...APP}).readings[c.id].voltage).sort((a,b)=>a-b);near(found[0],2.5,1e-4);near(found[1],5,1e-4);
});
test('la netlist lleva la temperatura, los coeficientes y la fidelidad con los que se calcula (issue 40)',()=>{
 const wired=(list,simulation)=>({...bench(...list),simulation}),R=more=>['resistor','R1',{value:1000,...more}],text=(list,simulation)=>netlist(wired(list,simulation));
 assert.match(text([R({temperatureCoefficient:10000})],{temperature:127}),/^R1 \S+ \S+ 1000 TC=0\.01$/m);assert.match(text([R({temperatureCoefficient:10000})],{temperature:127,mode:'dc'}),/\n\.temp 127\n\.op\n\.end$/);
 // At 27 °C nothing is said of the temperature, and the coefficient of a part is still one of its data.
 const plain=text([R({temperatureCoefficient:-50})],{});assert.match(plain,/1000 TC=-0\.00005$/m);assert.doesNotMatch(plain,/\.temp/);assert.doesNotMatch(text([R()],{}),/TC=/);
 // One that would be left with nothing goes with what the simulator uses, and says so.
 assert.match(text([R({temperatureCoefficient:-12000})],{temperature:127}),/\* R1: a 127 °C [^\n]*\nR1 \S+ \S+ 10$/m);
 assert.match(text([['nmos','M1',{value:2,transconductance:.1}],['pmos','M2',{value:2}]],{temperature:77}),/VTO=1\.78 KP=[\d.]+ LAMBDA[\s\S]*VTO=-1\.78 [\s\S]*\.temp 77/);
 // The usual defects and the short cables that a level adds are part of the circuit that is calculated.
 const cap=['electrolytic','C1',{value:1e-4}];assert.doesNotMatch(text([cap],{}),/ESR/);assert.match(text([cap],{typical:true}),/^RC1_ESR \S+ \S+ 1\.32/m);assert.match(text([['diode','D1']],{heating:true}),/\* Lo que se calientan/);assert.match(text([['diode','D1']],{semiconductors:'ideal'}),/\* El simulador los calcula como ideales/);
});
test('los coeficientes y la temperatura propia de una netlist entran o se avisan',()=>{
 const {p,notes}=open('Coeficientes\nI1 0 a 1m\nR1 a 0 1k TC1=0.01\nR2 b 0 1k TC=0.002\nR3 c 0 1k RM\nR4 d 0 1k TC1=1m TC2=1u\nR5 e 0 1k TEMP=60\nD1 f 0 DM TEMP=27\n.model RM R(TC1=3m)\n.model DM D(IS=1e-14)\n.temp 77\n.op\n.end');assert.equal(p.simulation.temperature,77);assert.deepEqual(['R1','R2','R3','R4','R5'].map(r=>part(p,r).temperatureCoefficient),[10000,2000,3000,1000,undefined]);
 assert.equal(notes.length,3);assert.match(notes.join('\n'),/R4: su coeficiente de temperatura TC2/);assert.match(notes.join('\n'),/R5: tiene una temperatura propia de 60 °C/);assert.match(notes.join('\n'),/D1: tiene una temperatura propia de 27 °C/);
 // What we write comes back as it was, at any temperature.
 for(const temperature of [-20,27,100]){
  const list=[['resistor','R1',{value:470,temperatureCoefficient:3900}],['zener','D1',{value:12,ratings:{onResistance:7}}],['nmos','M1',{value:2,transconductance:.1}],['pmos','M2',{value:-3}],['npn','Q1',{value:150}]],p={...bench(...list),simulation:{temperature}},back=open(netlist(p));assert.deepEqual([back.skipped,back.notes],[[],[]]);
  for(const [,ref,data]of list){const c=part(back.p,ref);for(const [key,value]of Object.entries(data))if(key==='ratings')near(c.ratings.onResistance,7);else near(c[key],value,1e-9);}
 }
});
test('un diodo con tensión de ruptura conserva su caída directa',()=>{
 // A Schottky rectifier with BV comes in as a zener: forwards it is still a Schottky.
 const {p}=open('Schottky\nV1 A 0 5\nR1 A B 470\nD1 B 0 S\nV2 E 0 60\nR2 E F 1k\nD2 0 F S\n.model S D(IS=390n RS=0.115 N=1.05 BV=40 IBV=10u)\n.op\n.end'),r=simulate(p,{mode:'dc',...APP});near(r.readings[part(p,'D1').id].voltage,.27700,1e-3);near(-r.readings[part(p,'D2').id].voltage,40.36,5e-3);
});

// ---- Temperatures, multipliers and how it starts ----
const probe=q=>q.p.components.find(c=>c.type==='netlabel'&&c.net.toUpperCase()==='A').id,resting=text=>{const q=open('Prueba\n'+text+'\n.op\n.end');return {...q,v:simulate(q.p,{mode:'dc',...APP,temperature:q.p.simulation.temperature}).readings[probe(q)].pinVoltages[0]};};
const settling=text=>{const q=open('Prueba\n'+text+'\n.end'),s=q.p.simulation,r=simulate(q.p,{mode:'transient',duration:s.duration,steps:s.steps,initialConditions:s.initialConditions,timestep:'adaptive',integration:'gear2',...APP});return {...q,from:r.series.find(x=>!x.synthetic&&x.time>=0).readings[probe(q)].pinVoltages[0],v:r.series.at(-1).readings[probe(q)].pinVoltages[0]};};
test('cada dato vale lo que dice a su temperatura nominal, TNOM (issue 81)',()=>{
 const R='I1 0 A 1m\nR1 A 0 1k ';for(const [text,volts]of [[R+'TC=0.001\n.options TNOM=127\n.temp 127',1],[R+'RTR\n.model RTR R(TC1=0.001 TNOM=127)\n.temp 127',1],[R+'TC=0.001\n.options TNOM=77\n.temp 127',1.05],[R+'TC=0.001\n.options TNOM=127',.9],[R+'RTR\n.model RTR R(TC1=0.001 TNOM=77)\n.options tnom=127\n.temp 127',1.05]]){const q=resting(text);near(q.v,volts,1e-6);assert.deepEqual(q.notes,[],text);}
 // The coefficient that is left is the one of the same straight line from 27 °C.
 const q=resting(R+'TC=0.001\n.options TNOM=77');near(part(q.p,'R1').value,950,1e-12);near(part(q.p,'R1').temperatureCoefficient,1e6*.001/.95,1e-9);
});
test('TC con dos valores es TC1 y TC2 (issue 82)',()=>{
 const said=['TC=0.001 0.0001','TC1=0.001 TC2=0.0001'].map(tc=>resting(`I1 0 A 1m\nR1 A 0 1k ${tc}\n.temp 127`));for(const q of said){near(q.v,1.1,1e-6);assert.equal(q.notes.length,1);assert.match(q.notes[0],/R1.*TC2/);}
 // A capacitor and a coil do not change here with the temperature: they have the value of the one of the netlist.
 const c=resting('V1 A 0 1\nC1 A 0 1u TC1=0.001 TC2=0.00001\nL1 A B 1m TC1=0.005\nR1 B 0 1k\n.temp 127');near(part(c.p,'C1').value,1.2e-6,1e-12);near(part(c.p,'L1').value,1.5e-3,1e-12);assert.equal(c.notes.length,2);assert.match(c.notes.join('\n'),/C1.*127 °C[\s\S]*L1/);
});
test('una temperatura que no entra se cambia por la más cercana, y se dice (issue 83)',()=>{
 for(const [asked,used]of [[210,175],[-65,-55]]){const q=resting(`I1 0 A 1m\nR1 A 0 1k TC=0.001\n.temp ${asked}`);assert.equal(q.p.simulation.temperature,used);assert.equal(q.notes.length,1);assert.match(q.notes[0],new RegExp(`${asked} °C.*queda en ${used} °C`));}
 assert.match(resting('I1 0 A 1m\nR1 A 0 1k\n.temp 60 85').notes.join('\n'),/varias temperaturas.*60 °C/);
});
test('SCALE y M valen en todo lo que los tiene, también dentro de un subcircuito (issues 112 y 113)',()=>{
 const S='.subckt s a b\nR1 a b 1k\n.ends\n';for(const [text,volts]of [['V1 n 0 1\nR1 n A 1k scale=3\nR2 A 0 1k',.25],['V1 n 0 1\nR1 n A 1k scale=3 m=2\nR2 A 0 1k',.4],['I1 0 A 1m m=3\nR1 A 0 1k',3],['V1 n 0 1\nG1 0 A n 0 1m m=3\nR1 A 0 1k',3],['V1 n 0 1\nR1 n 0 1k\nF1 A 0 V1 2 m=3\nR2 A 0 1k',6],['B1 0 A i=1m m=3\nR1 A 0 1k',3],["V1 n 0 1\nG1 0 A cur='V(n)*1m' m=3\nR1 A 0 1k",3],[S+'I1 0 A 1m\nX1 A 0 s m=2',.5],['.param k=4\n'+S+'I1 0 A 1m\nX1 A 0 s m={k}',.25],['.subckt s a\nI1 0 a 1m\n.ends\nX1 A s m=2\nR1 A 0 1k',2],['.subckt s a b m=5\nR1 a b {m*1k}\n.ends\nI1 0 A 1m\nX1 A 0 s m=2',2]]){const q=resting(text);near(q.v,volts,1e-5);assert.deepEqual(q.notes,[],text);}
 near(part(open('T\nC1 a 0 1u scale=2 m=3\nL1 a 0 1m scale=4 m=2\n.op\n.end').p,'C1').value,6e-6,1e-12);near(part(open('T\nL1 a 0 1m scale=4 m=2\n.op\n.end').p,'L1').value,2e-3,1e-12);
 for(const [wave,volts]of [['SIN(1m 2m 1k)',9],['PWL(0 1m 100u 2m)',6],['PULSE(1m 2m 10u 1u 1u 500u 1m)',6]])near(settling(`I1 0 A ${wave} m=3\nR1 A 0 1k\n.tran 1u 250u`).v,volts,1e-3);
 assert.match(resting(S+'.subckt t a b\nX1 a b s m=3\n.ends\nI1 0 A 1m\nX1 A 0 t m=2').notes.join('\n'),/M dentro de otros/);
});
test('.ic fija la tensión con la que empieza, con UIC y sin UIC (issue 134)',()=>{
 for(const [text,first,end]of [['C1 A 0 1u\nR1 A 0 1k\n.ic V(A)=1\n.tran 1u 1m',1,.367879],['C1 A 0 1u IC=3\nR1 A 0 1k\n.ic V(A)=1\n.tran 1u 1m uic',2.997,1.103638],['C1 A 0 1u IC=3\nR1 A 0 1k\n.ic V(A)=1\n.tran 1u 1m',1,.367879],['C1 A 0 1u IC=3\nR1 A 0 1k\n.tran 1u 1m',0,0],['C1 A 0 1u IC=0\nR1 A 0 1k\n.ic V(A)=1\n.tran 1u 1m uic',0,0],['V1 n 0 5\nR1 n A 1k\nC1 A 0 1u\n.ic V(A)=0\n.tran 1u 1m',0,3.160603],['C1 A B 1u\nR1 A 0 1k\nR2 B 0 1k\n.ic V(A)=3 V(B)=1\n.tran 1u 1m uic',.9995,.606531],['V1 n 0 5\nR1 n A 1k\nC1 A 0 1u\nR2 A B 1k\nC2 B 0 1u\n.ic V(A)=1\n.tran 1u 1m',1,2.943853]]){const q=settling(text);near(q.from,first,1e-3);near(q.v,end,1e-3);assert.deepEqual(q.notes,[],text);}
 // It is written the same way, and it comes back.
 const text=netlist(open('T\nV1 n 0 5\nR1 n A 1k\nC1 A 0 1u\n.ic V(A)=2\n.tran 1u 1m\n.end').p);assert.match(text,/\n\.ic V\(A\)=2\n\.tran [^\n]*[^c]\n/);near(settling(text.split('\n').filter(l=>!/^(\*|\.end)/.test(l)).join('\n')).from,2,1e-3);
});
test('TSTART se dice, porque la captura empieza en cero (issue 135)',()=>{const q=open('T\nV1 A 0 PWL(0 0 1m 10)\nR1 A 0 1k\n.tran 1u 1m 500u\n.end');assert.match(q.notes.join('\n'),/0\.0005 s \(TSTART\)/);assert.equal(q.p.simulation.duration,.001);assert.deepEqual(open('T\nV1 A 0 1\nR1 A 0 1k\n.tran 1u 1m 0 1u\n.end').notes,[]);});
test('las potencias seguidas se calculan de izquierda a derecha, como en SPICE (issue 136)',()=>{
 for(const [text,ohms]of [['2**3**2',64],['2^3^2',64],['2**(3**2)',512],['-2**2+5',1],['2**-1**2+1',1.25],['2*3^2^1^2',162]])near(resting(`I1 0 A 1\nR1 A 0 {${text}}`).v,ohms,1e-9);
 near(resting('.param x=2**3**2\nI1 0 A 1\nR1 A 0 {x}').v,64,1e-9);for(const text of ['V(x)^3^2','V(x)**3**2','2*V(x)^3^2/2'])near(resting(`V1 x 0 2\nB1 A 0 v=${text}\nR1 A 0 1k`).v,64,1e-5);
 // What is written is the formula of here, with its parentheses, and it comes back the same.
 assert.equal(spiceFormula('v1^2^3',{v1:'V(a)',v2:'V(b)',t:'time'}),'(V(a)**(2**3))');
});
