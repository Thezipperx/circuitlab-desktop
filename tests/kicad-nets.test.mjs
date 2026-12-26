// Which pins are one net in a KiCad schematic. Each case says what KiCad 10 answered; where it is installed, it is asked again.
import test from 'node:test';
import assert from 'node:assert/strict';
import {importSchematic} from '../dist/kicad/schematic.mjs';
import {validateProject} from '../dist/project.mjs';
import {topology} from '../dist/engine.mjs';
import {resistor,supply,placed,sheet,inside,wire,bus,label,box,pin,at,tap,line,cli,kicadNets} from './kicad-fixture.mjs';

const L='label',G='global_label',H='hierarchical_label',libs=(...names)=>resistor+names.map(supply).join('');
let count=0;const vcc=(ref,name,x)=>placed('Device:R',ref,x,100)+placed('power:'+name,'#PWR0'+(++count),x,96.19,{value:name});
const root=(body,...supplies)=>({'r.kicad_sch':sheet(body,libs(...supplies))});
/** The main sheet and one or two inside it. */
const two=(main,one,other,...supplies)=>({...root(main,...supplies),'h.kicad_sch':inside('uno',one,libs(...supplies)),...(other?{'i.kicad_sch':inside('dos',other,libs(...supplies))}:{})});
const uno=(pins='')=>box('uno','h.kicad_sch',200,70,pins),dos=(pins='')=>box('dos','i.kicad_sch',60,70,pins),down=(ref,name,member)=>line()+label(H,name,80,80)+tap(ref,member,100);
const right=name=>pin(name,200,80),left=name=>pin(name,80,80,'right');

const CASES={
 // ---- a name joins what is in its sheet, and a global one joins every sheet ----
 'local y global en la misma hoja':[root(at('R1',L,'S',100)+at('R2',G,'S',150)),'R1=S R2=S'],
 'local y alimentación en la misma hoja':[root(at('R1',L,'VX',100)+vcc('R2','VX',150),'VX'),'R1=VX R2=VX'],
 'global y alimentación':[root(at('R1',G,'VX',100)+vcc('R2','VX',150),'VX'),'R1=VX R2=VX'],
 'jerárquica y local':[two(uno(),at('R1',H,'S',100)+at('R2',L,'S',150)),'R1=/uno/S R2=/uno/S'],
 'jerárquica y global':[two(uno(),at('R1',H,'S',100)+at('R2',G,'S',150)),'R1=S R2=S'],
 'local en una subhoja, global en la principal':[two(at('R1',G,'S',100)+uno(),at('R2',L,'S',150)),'R1=S R2=/uno/S'],
 'local en la principal, global en una subhoja':[two(at('R1',L,'S',100)+uno(),at('R2',G,'S',150)),'R1=/S R2=S'],
 'local en una subhoja, alimentación en la principal':[two(vcc('R1','VX',100)+uno(),at('R2',L,'VX',150),null,'VX'),'R1=VX R2=/uno/VX'],
 'jerárquica sin cable afuera':[two(at('R1',G,'S',100)+uno(right('S')),at('R2',H,'S',150)),'R1=S R2=/uno/S'],
 'el pin de una hoja no nombra redes afuera':[two(at('R1',L,'S',100)+uno(right('S')),at('R2',H,'S',150)),'R1=/S R2=/uno/S'],
 'dos subhojas con la misma local':[two(uno()+dos(),at('R1',L,'S',100),at('R2',L,'S',150)),'R1=/uno/S R2=/dos/S'],
 'local y global en la subhoja, y global afuera':[two(at('R1',G,'S',100)+uno(),at('R2',L,'S',150)+at('R3',G,'S',180)),'R1=S R2=S R3=S'],
 'dos pines de hoja unidos por un cable':[two(wire(80,80,200,80)+uno(right('A'))+dos(left('B')),at('R1',H,'A',100),at('R2',H,'B',100)),'R1=/dos/B R2=/dos/B'],
 // ---- names are what is written, and not how it looks ----
 'A1 y A_{1}':[root(at('R1',L,'A1',100)+at('R2',L,'A_{1}',150)),'R1=/A1 R2=/A_{1}'],
 'X y ~{X}':[root(at('R1',L,'X',100)+at('R2',L,'~{X}',150)),'R1=/X R2=/~{X}'],
 'sig y SIG':[root(at('R1',L,'sig',100)+at('R2',L,'SIG',150)),'R1=/sig R2=/SIG'],
 'una barra en el nombre':[root(at('R1',L,'A{slash}B',100)+at('R2',L,'A{slash}B',150)),'R1=/A{slash}B R2=/A{slash}B'],
 'GND y GNDA':[root(vcc('R1','GND',100)+vcc('R2','GNDA',150),'GND','GNDA'),'R1=GND R2=GNDA'],
 // ---- buses ----
 'un vector entra a una hoja':[two(line()+label(L,'D[0..3]',90,80)+tap('R1','D0',100)+tap('R2','D1',120)+uno(right('D[0..3]')),down('R3','D[0..3]','D0')+tap('R4','D1',120)),'R1=/D0 R2=/D1 R3=/D0 R4=/D1'],
 'una parte del vector: IO[4..7] con el pin IO[0..3]':[two(line()+label(L,'IO[4..7]',90,80)+tap('R1','IO4',100)+at('R2',L,'IO0',120)+uno(right('IO[0..3]')),down('R3','IO[0..3]','IO0')),'R1=/IO4 R2=/IO0 R3=/IO4'],
 'un bus sin etiqueta se llama como su pin':[two(line()+tap('R1','D0',100)+uno(right('D[0..3]')),down('R3','D[0..3]','D0')),'R1=/uno/D0 R3=/uno/D0'],
 'dos pines y un bus sin etiqueta':[two(line()+uno(right('A[0..3]'))+dos(left('B[0..3]')),down('R1','A[0..3]','A0'),down('R2','B[0..3]','B0')+tap('R3','B1',120)),'R1=/dos/B0 R2=/dos/B0 R3=/dos/B1'],
 'con dos pines manda el primero: cable A0':[two(line()+uno(right('A[0..3]'))+dos(left('B[0..3]'))+tap('R3','A0',120),down('R1','A[0..3]','A0'),down('R2','B[0..3]','B0')),'R1=/dos/B0 R2=/dos/B0 R3=/dos/B0'],
 'con dos pines manda el primero: cable B0':[two(line()+uno(right('A[0..3]'))+dos(left('B[0..3]'))+tap('R3','B0',120),down('R1','A[0..3]','A0'),down('R2','B[0..3]','B0')),'R1=/dos/B0 R2=/dos/B0 R3=/B0'],
 'con etiqueta manda ella':[two(line()+label(L,'Q[0..3]',100,80)+uno(right('A[0..3]'))+dos(left('B[0..3]')),down('R1','A[0..3]','A0'),down('R2','B[0..3]','B0')),'R1=/Q0 R2=/Q0'],
 'un bus global junta los cables locales de cada hoja':[two(line()+label(G,'D[0..3]',80,80)+tap('R1','D0',100)+box('uno','h.kicad_sch',220,70),line()+label(G,'D[0..3]',80,80)+tap('R2','D0',100)+tap('R3','D1',120)),'R1=D0 R2=D0 R3=D1'],
 'en un grupo cada uno se conoce por su nombre':[two(line()+label(L,'{A B}',90,80)+tap('R1','A',100)+tap('R2','B',120)+uno(right('{B A}')),down('R3','{B A}','A')+tap('R4','B',120)),'R1=/A R2=/B R3=/A R4=/B'],
 'un grupo con otro nombre adentro':[two(line()+label(L,'X{A B}',90,80)+tap('R1','X.A',100)+tap('R2','X.B',120)+uno(right('Y{A B}')),down('R3','Y{A B}','Y.A')+tap('R4','Y.B',120)),'R1=/X.A R2=/X.B R3=/X.A R4=/X.B'],
 'un vector al revés es el mismo':[two(line()+label(L,'D[3..0]',90,80)+tap('R1','D0',100)+tap('R2','D3',120)+uno(right('D[0..3]')),down('R3','D[0..3]','D0')+tap('R4','D3',120)),'R1=/D0 R2=/D3 R3=/D0 R4=/D3'],
 'un vector con barra':[two(line()+label(L,'~{CS}[0..3]',90,80)+tap('R1','~{CS}0',100)+tap('R2','CS0',120)+uno(right('~{CS}[0..3]')),down('R3','~{CS}[0..3]','~{CS}0')),'R1=/~{CS}0 R2=/CS0 R3=/~{CS}0'],
 'con el índice en subíndice no es un bus':[two(line()+label(L,'D_{[0..3]}',90,80)+tap('R1','D_{0}',100)+tap('R2','D0',120)+uno(right('D_{[0..3]}')),down('R3','D_{[0..3]}','D_{0}')),'R1=/D_{0} R2=/D0 R3=/uno/D_{0}'],
 'dos tramos con la misma etiqueta':[root(bus(80,80,130,80)+label(L,'D[0..3]',80,80)+tap('R1','D0',100)+bus(150,80,200,80)+label(L,'D[0..3]',150,80)+tap('R2','D0',170)+tap('R3','D1',190)),'R1=/D0 R2=/D0 R3=/D1'],
 'una entrada sin etiqueta no conecta':[root(line()+label(L,'D[0..3]',80,80)+placed('Device:R','R1',100,100)+wire(100,96.19,100,82.54)+tap('R2','D0',120)),'R2=/D0'],
 'dos nombres para un bus':[root(line()+label(L,'A[0..3]',80,80)+label(L,'B[0..3]',90,80)+tap('R1','A0',100)+tap('R2','B0',120)+tap('R3','B1',140)),'R1=/A0 R2=/A0 R3=/A1'],
 'un grupo con un vector':[two(line()+label(L,'{D[0..1] CK}',90,80)+tap('R1','D1',100)+tap('R2','CK',120)+uno(right('{CK D[0..1]}')),down('R3','{CK D[0..1]}','D1')+tap('R4','CK',120)),'R1=/D1 R2=/CK R3=/D1 R4=/CK'],
 'un pin más corto que el bus':[two(line()+label(L,'D[0..7]',90,80)+tap('R1','D0',100)+tap('R2','D5',120)+uno(right('D[0..3]')),down('R3','D[0..3]','D0')),'R1=/D0 R2=/D5 R3=/D0'],
 'un cable suelto con el nombre de un miembro':[two(line()+label(L,'D[0..3]',90,80)+at('R1',L,'D0',100)+uno(right('D[0..3]')),down('R3','D[0..3]','D0')),'R1=/D0 R3=/D0'],
 'jerárquica D[0..3] y global D0 en la misma hoja':[two(at('R1',G,'D0',100)+line(130,200)+label(L,'Q[0..3]',140,80)+tap('R2','Q0',150)+uno(right('D[0..3]')),down('R3','D[0..3]','D0')+at('R4',G,'D0',160)),'R1=D0 R2=D0 R3=D0 R4=D0'],
 'un vector que termina en letra o en signo':[two(line()+label(L,'TX[0..1]-',90,80)+tap('R1','TX1-',100)+uno(right('TX[0..1]-')),down('R3','TX[0..1]-','TX1-')),'R1=/TX1- R3=/TX1-'],
 'D[2..2] no es un bus':[two(line()+label(L,'D[2..2]',90,80)+tap('R1','D2',100)+uno(right('D[2..2]')),down('R3','D[2..2]','D2')),'R1=/D2 R3=/uno/D2'],
 'un grupo que entra sin su nombre':[two(line()+label(L,'USB{DP DM}',90,80)+tap('R1','USB.DP',100)+uno(right('{DP DM}')),down('R3','{DP DM}','DP')),'R1=/USB.DP R3=/USB.DP'],
 'un bus repartido en dos hojas':[two(line()+label(L,'D[0..7]',100,80)+tap('R3','D0',120)+uno(right('D[0..3]'))+dos(left('D[4..7]')),down('R1','D[0..3]','D0'),down('R2','D[4..7]','D4')),'R1=/D0 R2=/D0 R3=/D0'],
 'un vector que entra a un grupo':[two(line()+label(L,'{D[0..3] CK}',90,80)+tap('R1','D1',100)+uno(right('D[0..3]')),down('R3','D[0..3]','D1')),'R1=/D1 R3=/D1'],
 'un bus global con un pin de otro nombre':[two(line()+label(G,'D[0..3]',90,80)+at('R1',G,'D0',120)+uno(right('E[0..3]')),down('R3','E[0..3]','E0')),'R1=D0 R3=D0'],
 'una etiqueta de bus que no toca ningún bus':[two(line()+label(L,'D[0..3]',90,80)+tap('R1','D0',100)+uno(right('D[0..3]')),label(H,'D[0..3]',80,80)+at('R3',L,'D0',100)),'R1=/D0 R3=/D0'],
};
const open=files=>{const {warnings,summary,...p}=importSchematic(Object.entries(files).map(([name,text])=>({name,text})),'demo');return {p:validateProject(JSON.parse(JSON.stringify(p))),warnings,summary};};
const answers=said=>Object.fromEntries(said.split(' ').map(x=>x.split('=')));

test('las redes son las de KiCad, caso por caso (issue 13)',()=>{
 const wrong=[];
 for(const [name,[files,said]]of Object.entries(CASES)){
  const {p}=open(files),top=topology(p),nets=answers(said),node=ref=>top.cp[p.components.find(c=>c.ref===ref).id][0],refs=Object.keys(nets);
  for(const a of refs)for(const b of refs)if(a<b&&(nets[a]===nets[b])!==(node(a)===node(b)))wrong.push(`${name}: ${a} y ${b} ${nets[a]===nets[b]?'son la misma red en KiCad':'son redes distintas en KiCad'}`);
 }
 assert.deepEqual(wrong,[]);
});
test('y KiCad sigue contestando lo mismo',{skip:!cli},async()=>{
 const list=Object.entries(CASES),wrong=[];let next=0;
 await Promise.all(Array.from({length:6},async()=>{while(next<list.length){const [name,[files,said]]=list[next++],nets=await kicadNets(files),real=Object.keys(answers(said)).map(ref=>ref+'='+nets[ref+'.1']).join(' ');if(real!==said)wrong.push(`${name}: ${real} y no ${said}`);}}));
 assert.deepEqual(wrong,[]);
});
test('GND y 0 son la misma referencia para SPICE, y se avisa',()=>{
 const {p,warnings}=open(root(vcc('R1','GND',100)+vcc('R2','0',150),'GND','0')),top=topology(p);
 assert.equal(top.cp[p.components.find(c=>c.ref==='R1').id][0],-1);assert.equal(top.cp[p.components.find(c=>c.ref==='R2').id][0],-1);
 assert.ok(warnings.some(w=>/GND y 0 quedaron unidas/.test(w)));
});
test('una local que no llega a la global de otra hoja se avisa',()=>{
 const {warnings}=open(two(at('R1',G,'S',100)+uno(),at('R2',L,'S',150)));
 assert.ok(warnings.some(w=>/no une a la red global.*S en «uno»/.test(w)),warnings.join(' / '));
 assert.ok(!open(two(at('R1',G,'S',100)+uno(),at('R2',G,'S',150))).warnings.some(w=>/no une a la red/.test(w)));
});
