// The sheets of a KiCad project, and what each of its symbols is worth, are the ones of the drawing (issues 12, 14 and 18).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {importSchematic} from '../dist/kicad/schematic.mjs';
import {readValue} from '../dist/kicad/symbols.mjs';
import {validateProject} from '../dist/project.mjs';
import {simulate,topology} from '../dist/engine.mjs';
import {resistor,supply,twoPins,placed,sheet,inside,wire,label,box,pin,cli,kicadNets} from './kicad-fixture.mjs';
import {mainProcess} from './main-fixture.mjs';

const open=sheets=>{const {warnings,summary,...p}=importSchematic(sheets,'demo');return {p:validateProject(JSON.parse(JSON.stringify(p))),warnings,summary};};
const as=files=>Object.entries(files).map(([name,text])=>({name,text})),values=p=>Object.fromEntries(p.components.filter(c=>c.type==='resistor').map(c=>[c.ref,c.value]).sort());
const R=(ref,value,x=100,more={})=>placed('Device:R',ref,x,100,{value,...more});

// ---- sheets --------------------------------------------------------------------------------
const twins={'raiz.kicad_sch':sheet(R('R1','10k')+box('uno','a/channel.kicad_sch',200,50)+box('dos','b/channel.kicad_sch',200,90)),'a/channel.kicad_sch':inside('uno',R('R2','1k')),'b/channel.kicad_sch':inside('dos',R('R3','2k'))};
test('dos hojas con el mismo nombre en carpetas distintas son dos hojas (issue 12)',()=>{
 const {p,warnings,summary}=open(as(twins));assert.deepEqual(values(p),{R1:1e4,R2:1e3,R3:2e3});assert.equal(p.pages.length,3);assert.equal(summary.parts,3);assert.deepEqual(warnings,[]);
 // Written with the bars of Windows, from the folder of the sheet that names it, and from the one of the project.
 const deep={'raiz.kicad_sch':sheet(box('uno','a\\\\one.kicad_sch',200,50)),'a/one.kicad_sch':inside('uno',R('R1','1k')+box('dos','../b/two.kicad_sch',200,50).replace('(path "/root"','(path "/root/uno"')+box('tres','${KIPRJMOD}/c/three.kicad_sch',200,90)),'b/two.kicad_sch':inside('uno/dos',R('R2','2k')),'c/three.kicad_sch':inside('uno/tres',R('R3','3k'))};
 assert.deepEqual(values(open(as(deep)).p),{R1:1e3,R2:2e3,R3:3e3});
});
test('una hoja que falta se dice por su nombre',()=>{
 const alone=open([as(twins)[0]]);assert.deepEqual(values(alone.p),{R1:1e4});assert.match(alone.warnings.join('\n'),/Faltan hojas del proyecto.*«uno» \(a\/channel\.kicad_sch\), «dos» \(b\/channel\.kicad_sch\)/);
 // Given without their folders: with one it can only be that, and with two there is no telling.
 const one={'raiz.kicad_sch':twins['raiz.kicad_sch'].replace('b/channel','b/other'),'channel.kicad_sch':twins['a/channel.kicad_sch'],'other.kicad_sch':twins['b/channel.kicad_sch']};assert.deepEqual(values(open(as(one)).p),{R1:1e4,R2:1e3,R3:2e3});
 const [first,a,b]=as(twins);assert.throws(()=>importSchematic([first,{...a,name:'channel.kicad_sch'},{...b,name:'channel.kicad_sch'}],'x'),/dos hojas con el mismo nombre/);
 assert.match(open([first,{...a,name:'x/channel.kicad_sch'},{...b,name:'y/channel.kicad_sch'}]).warnings.join('\n'),/hay varias con ese nombre/);
 const loop=open(as({'raiz.kicad_sch':sheet(R('R1','1k')+box('uno','raiz.kicad_sch',200,50))}));assert.match(loop.warnings.join('\n'),/se incluye a sí misma/);assert.deepEqual(values(loop.p),{R1:1e3});
});
test('el escritorio junta cada hoja con su carpeta, y la página dice las que faltan',async()=>{
 const main=await mainProcess(),folder=path.join(main.profile,'placa'),put=(name,text)=>{const f=path.join(folder,name);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text);return f;};
 try{
  for(const [name,text]of Object.entries(twins))put(name,text);main.answers.push(path.join(folder,'raiz.kicad_sch'));const bundle=await main.api.openKicad();
  assert.deepEqual(bundle.sheets.map(s=>s.name),['raiz.kicad_sch','a/channel.kicad_sch','b/channel.kicad_sch']);assert.deepEqual(values(open(bundle.sheets).p),{R1:1e4,R2:1e3,R3:2e3});
  fs.rmSync(path.join(folder,'b/channel.kicad_sch'));main.answers.push(path.join(folder,'raiz.kicad_sch'));const less=open((await main.api.openKicad()).sheets);assert.match(less.warnings.join('\n'),/Faltan hojas.*«dos»/);assert.deepEqual(values(less.p),{R1:1e4,R2:1e3});
  // The one beside the folder of the project, and the one written from it.
  put('raiz.kicad_sch',sheet(box('uno','../comun/x.kicad_sch',200,50)+box('dos','${KIPRJMOD}/a/channel.kicad_sch',200,90)));fs.mkdirSync(path.join(main.profile,'comun'));fs.writeFileSync(path.join(main.profile,'comun','x.kicad_sch'),inside('uno',R('R7','7k')));
  main.answers.push(path.join(folder,'raiz.kicad_sch'));const more=(await main.api.openKicad()).sheets;assert.deepEqual(more.map(s=>s.name),['raiz.kicad_sch','../comun/x.kicad_sch','a/channel.kicad_sch']);assert.deepEqual(open(more).warnings,[]);
 }finally{main.close();}
});
/** One file used by two boxes. Up to KiCad 6 the main sheet says what each symbol is called in each of them. */
function shared(old){
 const id=n=>'aaaaaaaa-0000-4000-8000-00000000000'+n,[main,one,other,nine,own,file]=[1,2,3,4,5,6].map(id),used=(where,ref,value='1k')=>`(path "${where}" (reference "${ref}") (unit 1)${old?` (value "${value}") (footprint "")`:''})`,part=(ref,value,uuid,x,uses)=>R(ref,value,x,{uuid,instances:false}).replace(/\)$/,old?')':` (instances (project "demo" ${uses.join(' ')})))`),version=text=>old?text.replace('(version 20250114)','(version 20211123)').replace('(generator "eeschema")','(generator eeschema)'):text;
 const boxes=[box(one,'c.kicad_sch',200,50,pin('IN',200,60)),box(other,'c.kicad_sch',200,90,pin('IN',200,100))].join('').replaceAll('(path "/root"',`(path "/${main}"`);
 const list=old?`(sheet_instances (path "/" (page "1")) (path "/${one}" (page "2")) (path "/${other}" (page "3"))) (symbol_instances ${used('/'+nine,'R9','9k')} ${used(`/${one}/${own}`,'R1')} ${used(`/${other}/${own}`,'R2')})`:'';
 return {'r.kicad_sch':version(sheet(part('R9','9k',nine,60,[used('/'+main,'R9')])+boxes+label('label','A',200,60)+label('label','B',200,100)+list,resistor,main)),'c.kicad_sch':version(sheet(part('R1','1k',own,100,[used(`/${main}/${one}`,'R1'),used(`/${main}/${other}`,'R2')])+label('hierarchical_label','IN',100,96.19),resistor,file))};
}
test('una hoja usada dos veces trae dos juegos de piezas, también de KiCad 6',async()=>{
 for(const old of [false,true]){
  const files=shared(old),{p,warnings}=open(as(files)),top=topology(p),node=ref=>top.cp[p.components.find(c=>c.ref===ref).id][0];
  assert.deepEqual(values(p),{R1:1e3,R2:1e3,R9:9e3},old?'KiCad 6':'KiCad 10');assert.notEqual(node('R1'),node('R2'));assert.deepEqual(warnings,[]);
  if(cli){const nets=await kicadNets(files);assert.deepEqual([nets['R1.1'],nets['R2.1']],['/A','/B']);}
 }
});

// ---- values --------------------------------------------------------------------------------
test('cada valor se lee como lo escribe el dibujo (issue 14)',()=>{
 const read={resistor:{'1 MΩ':1e6,'1MΩ':1e6,'4,7 kΩ':4700,'1.5 kΩ':1500,'10 k 1%':1e4,'1 m':1e-3,'1 Meg':1e6,'47 K':47e3,'1,000':1000,'10,000':1e4,'1,5':1.5,'0,100':.1,'1.000':1,'1.000,5':1000.5,'1,234.5':1234.5,'1.000.000':1e6,'2,200k':2.2e6,'1 000':1000,'4k7':4700,'R22':.22,'0R22 5W':.22,'10k±1%':1e4,'1e3':1000,'10 kohms':1e4,'100 5W':100,'100/5W':100,'470 1/4W':470,'1/4W 10k':1e4,'33 R0805':33,'R1206_10K_1%_0.25W_100PPM':1e4,'0805 10K':1e4,'1k0-0603':1000,'2512 0.01':.01,'1206':1206,R1206:null,'0603':null,'10 5%':10,'0R':0,'5 %':null,'2x10k':null,'1,2,3':null,NC:null,LM358:null,'2N3904':null},
  capacitor:{'10 uF':1e-5,'100 nF':1e-7,'4.7 µF':4.7e-6,'4,7 μF':4.7e-6,'22 pF':2.2e-11,'22 P':2.2e-11,'100nf':1e-7,'1,000uF':1e-3,'2 200 uF':2.2e-3,'0,1uF':1e-7,'10 uF 16 V':1e-5,'100 nF X7R':1e-7,'CC1206_100NF_50V_10%_X7R':1e-7,'0402/100n':1e-7,'10 uF/25V':1e-5,'1 F':1,'4n7':4.7e-9,'100':null,'104':null,'2 x 10uF':null},
  inductor:{'10 uH':1e-5,'4.7 µH':4.7e-6,'1 mh':1e-3,'10uh':1e-5,'2u2':2.2e-6,'2mH2':2.2e-3,'10 uH 3 A':1e-5,'600R@100MHz':null}};
 for(const [kind,list]of Object.entries(read))for(const [text,value]of Object.entries(list))assert.equal(readValue(text,kind),value,`${kind} «${text}»`);
 assert.deepEqual(values(open([{name:'r.kicad_sch',text:sheet(R('R1','1 MΩ',60)+R('R2','4,7 kΩ',80)+R('R3','1.5 kΩ',100)+R('R4','1,000',120))}]).p),{R1:1e6,R2:4700,R3:1500,R4:1000});
});
test('dos símbolos sin anotar son dos piezas, y se avisa (issue 14)',()=>{
 const {p,warnings,summary}=open([{name:'r.kicad_sch',text:sheet(R('R?','1k',100)+R('R?','2k',150)+R('R1','3k',200))}]),top=topology(p),nodes=p.components.filter(c=>c.type==='resistor').flatMap(c=>top.cp[c.id]);
 assert.deepEqual(values(p),{R1:3e3,R2:1e3,R3:2e3});assert.equal(new Set(nodes).size,6,'ninguna comparte nodos con otra');assert.equal(summary.parts,3);assert.match(warnings.join('\n'),/sin anotar en KiCad: 2 \(R\?\)/);
});
test('dos piezas con la misma referencia no se mezclan, y las unidades de una sí van juntas',()=>{
 const {p,warnings}=open([{name:'r.kicad_sch',text:sheet(R('R1','1k',100)+R('R1','2k',150))}]);assert.deepEqual(values(p),{R1:1e3,R1_2:2e3});assert.match(warnings.join('\n'),/Referencias repetidas.*R1/);
 const pinOf=(name,number,x,y,type='input')=>`(pin ${type} line (at ${x} ${y} 0) (length 2.54) (name "${name}") (number "${number}"))`,dual=`(symbol "Amplifier_Operational:LM358" (property "Reference" "U" (at 0 0 0)) (property "Value" "LM358" (at 0 0 0)) (symbol "LM358_1_1" ${pinOf('+',3,-7.62,2.54)+pinOf('-',2,-7.62,-2.54)+pinOf('',1,7.62,0,'output')}) (symbol "LM358_2_1" ${pinOf('+',5,-7.62,2.54)+pinOf('-',6,-7.62,-2.54)+pinOf('',7,7.62,0,'output')}) (symbol "LM358_3_1" ${pinOf('V+',8,-2.54,7.62,'power_in')+pinOf('V-',4,-2.54,-7.62,'power_in')}))`,U=(ref,unit,x)=>placed('Amplifier_Operational:LM358',ref,x,100,{unit,value:'LM358'});
 const many=open([{name:'r.kicad_sch',text:sheet(U('U1',1,60)+U('U1',2,100)+U('U1',3,140)+U('U1',1,180),resistor+dual)}]);
 assert.deepEqual(many.p.components.filter(c=>c.partOf).map(c=>[c.ref,c.partOf]).sort(),[['U1A','U1'],['U1B','U1'],['U1C','U1'],['U1_2A','U1_2']]);assert.match(many.warnings.join('\n'),/repetidas/);
});
test('un valor escrito como otro campo del símbolo se lee de él',()=>{
 const {p}=open([{name:'r.kicad_sch',text:sheet(R('R1','${POTENCIA_Y_VALOR}',100,{fields:{Potencia_y_valor:'2.2k 1W'}}))}]);assert.deepEqual(values(p),{R1:2200});assert.equal(p.components.find(c=>c.ref==='R1').part,'2.2k 1W');
});

// ---- sources -------------------------------------------------------------------------------
const libs=resistor+twoPins('Simulation_SPICE:V','V')+twoPins('Simulation_SPICE:I','I')+supply('GND');let grounds=0;const ground=x=>placed('power:GND','#PWR0'+(++grounds),x,103.81,{value:'GND'});
/** The voltage on a resistor of 1 Ω, or the one a source of voltage puts there. */
function wave(kind,value,fields,times,note='.tran 2u 4m'){
 const {p,warnings}=open([{name:'r.kicad_sch',text:sheet(placed('Simulation_SPICE:'+kind,kind+'1',50,100,{value,fields})+label('label','OUT',50,96.19)+ground(50)+R('R1','1')+label('label','OUT',100,96.19)+ground(100)+`(text "${note}" (at 20 20 0) (effects (font (size 1.27 1.27))) (uuid "t"))`,libs)}]);
 assert.ok(!warnings.some(w=>/Sin modelo/.test(w)),warnings.join('\n'));const s=p.simulation,r=simulate(p,{mode:'transient',duration:s.duration,steps:2000,semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'op',faults:false}),c=p.components.find(c=>c.ref==='R1'),[a,b]=r.topology.cp[c.id],at=(row,n)=>n<0?0:row.nodes[n];
 return times.map(t=>{const row=r.series[Math.round(t/s.duration*2000)];return Number(((at(row,a)-at(row,b))).toFixed(3));});
}
const pulse='y1=0 y2=5 td=2m tr=1u tf=1u tw=0.5m per=1m',V=(type,params)=>({'Sim.Device':'V','Sim.Type':type,'Sim.Params':params}),I=(type,params)=>({'Sim.Device':'I','Sim.Type':type,'Sim.Params':params}),spice=model=>({'Sim.Device':'SPICE','Sim.Params':`type=\\"V\\" model=\\"${model}\\" lib=\\"\\"`});
test('un pulso espera todo su retardo antes de empezar (issue 18)',()=>{
 const times=[.25e-3,1.25e-3,1.75e-3,2.25e-3,2.75e-3,3.25e-3,3.75e-3],expected=[0,0,0,5,0,5,0];
 assert.deepEqual(wave('V','5',V('PULSE',pulse),times),expected);assert.deepEqual(wave('V','5',spice('PULSE(0 5 2m 1u 1u 0.5m 1m)'),times),expected);assert.deepEqual(wave('V','1',{Spice_Primitive:'V',Spice_Model:'PULSE(0 5 2m 1u 1u 0.5m 1m)'},times),expected);
 assert.deepEqual(wave('V','5',V('PULSE',pulse.replace('td=2m','td=0.5m')+' np=2'),times),[0,0,5,0,0,0,0]);
 // A current goes in by its positive end, as in SPICE.
 assert.deepEqual(wave('I','5',I('PULSE',pulse.replace('y1=0','y1=1')),times),[-1,-1,-1,-5,-1,-5,-1]);
});
test('las otras señales de KiCad dan lo que dice su fórmula',()=>{
 const times=[.1e-3,.4e-3,1.15e-3,1.9e-3,3.3e-3],near=(got,f,room=.02)=>got.forEach((v,i)=>assert.ok(Math.abs(v-f(times[i]))<room,`en ${times[i]}: ${v} y no ${f(times[i])}`)),T=2*Math.PI,after=(t,d)=>Math.max(0,t-d);
 near(wave('V','V',V('SIN','dc=1 ampl=2 f=1k td=0.3m phase=30'),times),t=>1+2*Math.sin(T*1e3*after(t,3e-4)+Math.PI/6));
 for(const [kind,fields,sign]of [['V',V,1],['I',I,-1]]){near(wave(kind,'x',fields('SIN','dc=1 ampl=2 f=1k td=0.3m theta=700'),times),t=>sign*(1+2*Math.exp(-700*after(t,3e-4))*Math.sin(T*1e3*after(t,3e-4))));near(wave(kind,'x',fields('EXP','y1=1 y2=4 td1=0.5m tau1=0.2m td2=1.5m tau2=0.4m'),times),t=>sign*(1+3*(1-Math.exp(-after(t,5e-4)/2e-4))-3*(1-Math.exp(-after(t,1.5e-3)/4e-4))));}
 near(wave('V','V',V('AM','vo=0 vmo=1 vma=0.5 fm=500 fc=5k td=1m'),times),t=>t<1e-3?0:(1+.5*Math.sin(T*500*(t-1e-3)))*Math.sin(T*5e3*(t-1e-3)));
 near(wave('V','V',V('SFFM','vo=0.5 va=1 fc=5k mdi=2 fm=500'),times),t=>.5+Math.sin(T*5e3*t+2*Math.sin(T*500*t)));near(wave('V','V',V('PWL','pwl=\\"0 0 1m 5 2m 0\\"'),times),t=>t<1e-3?5e3*t:Math.max(0,10-5e3*t));
 for(const [value,volts]of [['3,3',3.3],['5 V',5],['DC 3',3],['12V',12],['5m',.005],['1,000',1000]])assert.deepEqual(wave('V',value,V('DC',''),[1e-3]),[volts],value);
 // Only with its signal written, KiCad knows it by its reference.
 near(wave('V','SINE(0 1.5 1k 0 0 0 0)',{},times),t=>1.5*Math.sin(T*1e3*t));assert.deepEqual(wave('V','9',{},[1e-3]),[9]);
});
test('la nota .tran del dibujo dice cuánto dura la simulación',()=>{
 const text=note=>[{name:'r.kicad_sch',text:sheet(R('R1','1k')+`(text "${note}" (at 20 20 0) (effects (font (size 1.27 1.27))) (uuid "t"))`)}];
 assert.deepEqual([open(text('.tran 1u 10m')).p.simulation.mode,open(text('.tran 1u 10m')).p.simulation.duration],['transient',.01]);assert.equal(open(text('.tran 10p 150n\\n.options temp=60')).p.simulation.temperature,60);assert.equal(open(text('nota cualquiera')).p.simulation?.duration,open(text('.ac dec 10 1 1Meg')).p.simulation?.duration);
});

// ---- What each symbol is worth in its place ----
const pinOf=(name,number,x,y,type='input')=>`(pin ${type} line (at ${x} ${y} 0) (length 2.54) (name "${name}") (number "${number}"))`,LM358=`(symbol "Amplifier_Operational:LM358" (property "Reference" "U" (at 0 0 0)) (property "Value" "LM358" (at 0 0 0)) (symbol "LM358_1_1" ${pinOf('+',3,-7.62,2.54)+pinOf('-',2,-7.62,-2.54)+pinOf('~',1,7.62,0,'output')}) (symbol "LM358_2_1" ${pinOf('+',5,-7.62,2.54)+pinOf('-',6,-7.62,-2.54)+pinOf('~',7,7.62,0,'output')}))`;
test('cada uso de una hoja dice qué unidad es su símbolo, también en KiCad 6 (issue 129)',async()=>{
 const id=n=>'bbbbbbbb-0000-4000-8000-00000000000'+n,[main,one,other,own,file]=[1,2,3,4,5].map(id),labels=label('label','IN',92.38,97.46)+label('label','INV',92.38,102.54)+label('label','OUT',107.62,100);
 for(const old of [false,true]){
  const amp=placed('Amplifier_Operational:LM358','U1',100,100,{value:'LM358',uuid:own,instances:false}).replace(/\)$/,old?')':` (instances (project "demo" (path "/${main}/${one}" (reference "U1") (unit 1)) (path "/${main}/${other}" (reference "U2") (unit 2)))))`)+labels,table=old?`(sheet_instances (path "/" (page "1")) (path "/${one}" (page "2")) (path "/${other}" (page "3"))) (symbol_instances (path "/${one}/${own}" (reference "U1") (unit 1) (value "LM358") (footprint "")) (path "/${other}/${own}" (reference "U2") (unit 2) (value "LM358") (footprint "")))`:'',boxes=(box(one,'amp.kicad_sch',40,40)+box(other,'amp.kicad_sch',40,80)).replaceAll('(path "/root"',`(path "/${main}"`),version=text=>old?text.replace('(version 20250114)','(version 20211123)').replace('(generator "eeschema")','(generator eeschema)'):text,files={'demo.kicad_sch':version(sheet(boxes+table,resistor,main)),'amp.kicad_sch':version(sheet(amp,LM358,file))};
  const {p}=open(as(files));assert.deepEqual(p.components.filter(c=>/^U/.test(c.ref)).map(c=>[c.ref,c.partOf,c.padList.join()]),[['U1A','U1','3,2,1'],['U2B','U2','5,6,7']],old?'KiCad 6':'KiCad 10');
  if(cli){const nets=await kicadNets(files);assert.deepEqual(Object.keys(nets).sort(),['U1.1','U1.2','U1.3','U2.5','U2.6','U2.7']);}
 }
});
test('los números de Sim.Params se leen como los de Value, o se avisa (issue 130)',()=>{
 const read=(lib,letter,value,fields)=>{const {p,warnings}=open([{name:'r.kicad_sch',text:sheet(placed(lib,letter+'1',100,100,{value,fields}),twoPins(lib,letter))}]);return {c:p.components.find(c=>c.ref===letter+'1'),warnings};};
 for(const [text,value]of Object.entries({'10µF':1e-5,'10uF':1e-5,'2,2uF':2.2e-6,'4n7':4.7e-9,'0.00001':1e-5,'1e-6':1e-6})){assert.equal(read('Device:C','C',text,{'Sim.Device':'C','Sim.Params':`c=${text}`}).c.value,value,text);}
 for(const [text,value]of Object.entries({'10µA':1e-5,'2,5mA':2.5e-3,'1e-3':1e-3,'0.5':.5}))assert.equal(read('Simulation_SPICE:I','I','I',{'Sim.Device':'I','Sim.Type':'DC','Sim.Params':`dc=${text}`}).c.value,value,text);
 const odd=read('Simulation_SPICE:V','V','V',{'Sim.Device':'V','Sim.Type':'DC','Sim.Params':'dc=cinco'});assert.equal(odd.c.type,'dc');assert.match(odd.warnings.join('\n'),/No se pudo leer el valor.*V1/);
});
test('la corriente de un fusible y la potencia de una lámpara, con coma o sin ella (issue 131)',()=>{
 const read=(lib,letter,value)=>open([{name:'r.kicad_sch',text:sheet(placed(lib,letter+'1',100,100,{value}),twoPins(lib,letter))}]).p.components.find(c=>c.ref===letter+'1');
 for(const [text,amps]of Object.entries({'0,25 A':.25,'0.25A':.25,'250mA':.25,'3,15A':3.15,'T0,5A 250V':.5,'1/2A':.5,'.5A':.5,'T2AL250V':2,'5x20 2A':2}))assert.equal(read('Device:Fuse','F',text).ratings?.maxCurrent,amps,text);
 for(const [text,watts,volts]of [['12V 0,5 W',.5,12],['12V 500mW',.5,12],['12V 5W',5,12],['6,3V 1.5W',1.5,6.3]]){const c=read('Device:Lamp','LA',text);assert.deepEqual([c.nominalPower,c.value],[watts,volts],text);}
});
test('los retornos locales de dos hojas no se juntan al elegir la referencia (issue 132)',async()=>{
 for(const name of ['VSS','AGND','GND','VX']){
  const local=supply(name).replace('(power)','(power local)'),part=(ref,where)=>inside(where,placed('Device:R',ref,100,100)+placed('power:'+name,'#PWR0'+ref.slice(1),100,96.19,{value:name}),resistor+local),files={'demo.kicad_sch':sheet(box('uno','uno.kicad_sch',40,40)+box('dos','dos.kicad_sch',40,80)),'uno.kicad_sch':part('R1','uno'),'dos.kicad_sch':part('R2','dos')},{p}=open(as(files)),top=topology(p),node=ref=>top.cp[p.components.find(c=>c.ref===ref).id][0];
  assert.notEqual(node('R1'),node('R2'),name);if(name!=='VX')assert.equal(p.components.filter(c=>c.type==='ground').length,1);if(cli){const nets=await kicadNets(files);assert.deepEqual([nets['R1.1'],nets['R2.1']],[`/uno/${name}`,`/dos/${name}`]);}
 }
 // The one that is for the whole project is the reference, whoever comes first.
 const own=supply('GND').replace('(power)','(power local)'),{p}=open(as({'demo.kicad_sch':sheet(box('uno','uno.kicad_sch',40,40)+R('R2','1k',150)+placed('power:GND','#PWR02',150,96.19,{value:'GND'}),resistor+supply('GND')),'uno.kicad_sch':inside('uno',placed('Device:R','R1',100,100)+placed('power:GND','#PWR01',100,96.19,{value:'GND'}),resistor+own)})),top=topology(p),node=ref=>top.cp[p.components.find(c=>c.ref===ref).id][0];assert.equal(node('R2'),-1);assert.notEqual(node('R1'),-1);
});
test('un símbolo sin su definición se avisa y cuenta entre los que faltan (issue 133)',()=>{
 const {p,warnings,summary}=open([{name:'r.kicad_sch',text:sheet(R('R1','1k')+placed('Device:C','C1',110,100,{value:'10u'})+placed('power:GND','#PWR01',100,103.81,{value:'GND'}))}]);assert.deepEqual(values(p),{R1:1000});assert.equal(warnings.length,1);assert.match(warnings[0],/no trae la definición de C1 \(Device:C\), GND \(power:GND\)/);assert.deepEqual(summary,{parts:2,modelled:1,open:1});
 assert.throws(()=>open([{name:'r.kicad_sch',text:sheet(placed('Device:C','C1',110,100,{value:'10u'}))}]),/no trae la definición de sus símbolos \(Device:C\)/);
});
