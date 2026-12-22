// KiCad schematics keep their drawing, their sheets and exactly their nets.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {importSchematic} from '../dist/kicad/schematic.mjs';
import {rootFirst} from '../dist/kicad/open.mjs';
import {recognize,readValue,spiceNumber,voltageIn} from '../dist/kicad/symbols.mjs';
import {parseSexpr,find,findAll,textOf} from '../dist/kicad/sexpr.mjs';
import {validateProject,validateProperty} from '../dist/project.mjs';
import {pins} from '../dist/catalog.mjs';
import {topology,checkCircuit,simulate} from '../dist/engine.mjs';
import {netView,signalChoice,normalizeAnchor} from '../dist/net-ui.mjs';
import {symbol} from '../dist/symbols.mjs';
import {pageMarkup,validateArt} from '../dist/art.mjs';
import {plainText,placement,drawLabel,effectsOf} from '../dist/kicad/draw.mjs';
import {componentBounds,labelLayout} from '../dist/labels.mjs';

const resistor=`(symbol "Device:R" (pin_numbers (hide yes)) (pin_names (offset 0)) (property "Reference" "R" (at 2.032 0 90)) (property "Value" "R" (at 0 0 90))
 (symbol "R_0_1" (rectangle (start -1.016 -2.54) (end 1.016 2.54) (stroke (width 0.254) (type default)) (fill (type none))))
 (symbol "R_1_1" (pin passive line (at 0 3.81 270) (length 1.27) (name "~" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27)))))
  (pin passive line (at 0 -3.81 90) (length 1.27) (name "~" (effects (font (size 1.27 1.27)))) (number "2" (effects (font (size 1.27 1.27)))))))`;
const chip=n=>`(symbol "Lib:BIG" (property "Reference" "U" (at 0 0 0)) (property "Value" "BIG" (at 0 0 0))
 (symbol "BIG_0_1" (rectangle (start -10 -${n*1.27+2}) (end 10 ${n*1.27+2}) (stroke (width 0.254) (type default)) (fill (type background))))
 (symbol "BIG_1_1" ${Array.from({length:n},(_,i)=>`(pin bidirectional line (at -12.54 ${(n/2-i)*2.54} 0) (length 2.54) (name "P${i+1}" (effects (font (size 1.27 1.27)))) (number "${i+1}" (effects (font (size 1.27 1.27)))))`).join(' ')}))`;
const dual=`(symbol "Amp:DUAL" (property "Reference" "U" (at 0 0 0)) (property "Value" "DUAL" (at 0 0 0))
 (symbol "DUAL_1_1" (pin input line (at -5.08 0 0) (length 2.54) (name "A" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27))))))
 (symbol "DUAL_2_1" (pin input line (at -5.08 0 0) (length 2.54) (name "B" (effects (font (size 1.27 1.27)))) (number "2" (effects (font (size 1.27 1.27))))))
 (symbol "DUAL_3_1" (pin power_in line (at 0 5.08 270) (length 2.54) (hide yes) (name "VCC" (effects (font (size 1.27 1.27)))) (number "8" (effects (font (size 1.27 1.27)))))))`;
const supply=`(symbol "power:VCC" (power) (property "Reference" "#PWR" (at 0 0 0)) (symbol "VCC_1_1" (pin power_in line (at 0 0 90) (length 0) (name "VCC" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27)))))))`;
const placed=(lib,ref,x,y,{rot=0,unit=1,value='10k',footprint=''}={})=>`(symbol (lib_id "${lib}") (at ${x} ${y} ${rot}) (unit ${unit}) (in_bom yes) (on_board yes) (uuid "${ref}-${unit}")
 (property "Reference" "${ref}" (at ${x+2} ${y} 0) (effects (font (size 1.27 1.27)) (justify left)))
 (property "Value" "${value}" (at ${x+2} ${y+2.54} 0) (effects (font (size 1.27 1.27)) (justify left)))
 (property "Footprint" "${footprint}" (at ${x} ${y} 0) (hide yes) (effects (font (size 1.27 1.27))))
 (instances (project "demo" (path "/root" (reference "${ref}") (unit ${unit})))))`;
const sheet=(body,libs=resistor,paper='A4')=>`(kicad_sch (version 20250114) (generator "eeschema") (uuid "root") (paper "${paper}") (title_block (title "Demo") (rev "A"))
 (lib_symbols ${libs}) ${body})`;
const wire=(ax,ay,bx,by)=>`(wire (pts (xy ${ax} ${ay}) (xy ${bx} ${by})) (stroke (width 0) (type default)) (uuid "w${ax}-${ay}-${bx}-${by}"))`;
// Notices and counts travel apart from the project; `open` returns both.
const open=sheets=>{const {warnings,summary,...project}=importSchematic(sheets,'demo');return {project:validateProject(JSON.parse(JSON.stringify(project))),warnings,summary};};
const load=(text,name='demo.kicad_sch')=>open([{name,text}]).project;
const part=(p,ref)=>p.components.find(c=>c.ref===ref);
const nodeOf=(p,top,ref,i)=>top.cp[part(p,ref).id][i];

test('un proyecto importado con más de 32 pines se dibuja y sus pines se pueden medir',()=>{
 assert.equal(normalizeAnchor({kind:'terminal',componentId:'a',terminal:39}).terminal,39);
 assert.throws(()=>normalizeAnchor({kind:'terminal',componentId:'a',terminal:1024}),/inválido/);
 const p=load(sheet(placed('Lib:BIG','U1',100,100),chip(40)));
 const u=part(p,'U1'),view=netView(p);
 assert.equal(pins(u).length,40);
 for(const [,terminal]of view.terminals)assert.doesNotThrow(()=>signalChoice({kind:'voltage',positive:{kind:'terminal',componentId:terminal.componentId,terminal:terminal.terminal},negative:{kind:'reference'}}));
});
test('hasta 1024 pines entran en un proyecto',()=>{
 const list=Array.from({length:1024},(_,i)=>'P'+i);
 assert.equal(validateProperty({type:'kicadpart'},'pinList',list).length,1024);
 assert.throws(()=>validateProperty({type:'kicadpart'},'pinList',[...list,'x']));
});
test('los cables siguen siendo cables y las piezas quedan donde estaban',()=>{
 const text=sheet(placed('Device:R','R1',100,100)+placed('Device:R','R2',120,100)+wire(100,96.19,120,96.19)+wire(100,103.81,120,103.81));
 const p=load(text),a=part(p,'R1'),b=part(p,'R2'),top=topology(p,{automaticReference:true});
 assert.equal(a.type,'resistor');
 assert.equal(p.wires.length,2);
 assert.equal(p.components.filter(c=>c.type==='netlabel').length,0,'ni una etiqueta inventada');
 assert.equal(nodeOf(p,top,'R1',0),nodeOf(p,top,'R2',0));
 assert.equal(nodeOf(p,top,'R1',1),nodeOf(p,top,'R2',1));
 assert.notEqual(nodeOf(p,top,'R1',0),nodeOf(p,top,'R1',1));
 assert.ok(Math.abs(b.x-a.x-20/.127)<=1,'misma distancia que en la hoja');
 assert.equal(pins(a)[0].y,p.wires[0].points[0].y);
});
test('cada pieza conserva su dibujo y sus textos',()=>{
 const p=load(sheet(placed('Device:R','R1',100,100,{value:'0R22 5W'}))),r=part(p,'R1'),markup=symbol(r);
 assert.equal(r.part,'0R22 5W');
 assert.ok(r.art.shapes.some(s=>s.d?.endsWith('Z')),'el cuerpo es el rectángulo del símbolo');
 assert.match(markup,/>R1</);assert.match(markup,/>0R22 5W</);
 const box=componentBounds({...r,x:0,y:0});
 assert.ok(box.h>=pins({...r,x:0,y:0}).reduce((h,q)=>Math.max(h,Math.abs(q.y)),0));
 assert.deepEqual(labelLayout(p,{},1)[r.id].lines,[],'sus anotaciones son parte del dibujo');
 assert.match(symbol({...r,ref:'R99'}),/>R99</);
});
test('las hojas no se pisan y cada una tiene su lugar',()=>{
 const child=sheet(placed('Device:R','R2',100,100)+'(hierarchical_label "SIG" (shape input) (at 100 96.19 180) (effects (font (size 1.27 1.27)) (justify right)) (uuid "h"))');
 const other=sheet(placed('Device:R','R3',100,100));
 const box=(uuid,name,file,y,order,pin='')=>`(sheet (at 20 ${y}) (size 30 10) (uuid "${uuid}") (property "Sheetname" "${name}" (at 20 ${y-1} 0) (effects (font (size 1.27 1.27)) (justify left bottom))) (property "Sheetfile" "${file}" (at 20 ${y+11} 0) (effects (font (size 1.27 1.27)) (justify left top))) ${pin} (instances (project "demo" (path "/root" (page "${order}")))))`;
 const root=sheet(placed('Device:R','R1',100,100)+wire(100,96.19,50,96.19)+box('s1','Uno','a.kicad_sch',30,2,'(pin "SIG" input (at 50 35 0) (uuid "p") (effects (font (size 1.27 1.27))))')+wire(50,96.19,50,35)+box('s2','Dos','b.kicad_sch',60,3));
 const p=open([{name:'root.kicad_sch',text:root},{name:'a.kicad_sch',text:child},{name:'b.kicad_sch',text:other}]).project;
 assert.equal(p.pages.length,3);
 assert.deepEqual(p.pages.map(q=>q.name),['','Uno','Dos']);
 for(let i=0;i<3;i++)for(let j=i+1;j<3;j++){const a=p.pages[i],b=p.pages[j];assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y,'páginas superpuestas');}
 const inside=(c,q)=>c.x>=q.x&&c.x<=q.x+q.w&&c.y>=q.y&&c.y<=q.y+q.h;
 assert.ok(inside(part(p,'R1'),p.pages[0]));assert.ok(inside(part(p,'R2'),p.pages[1]));assert.ok(inside(part(p,'R3'),p.pages[2]));
 assert.deepEqual(p.pages[0].links.map(l=>l.page),[1,2]);
 const top=topology(p,{automaticReference:true});
 assert.equal(nodeOf(p,top,'R1',0),nodeOf(p,top,'R2',0),'la jerarquía conecta por nombre de hoja');
 assert.match(pageMarkup(p.pages[0],0,3),/data-page-link="1"/);
});
test('una etiqueta y una etiqueta jerárquica iguales son la misma red en su hoja',()=>{
 const text=sheet(placed('Device:R','R1',100,100)+placed('Device:R','R2',150,100)+'(label "X" (at 100 96.19 0) (effects (font (size 1.27 1.27)) (justify left bottom)) (uuid "a"))(hierarchical_label "X" (shape input) (at 150 96.19 0) (effects (font (size 1.27 1.27))) (uuid "b"))');
 const p=load(text),top=topology(p,{automaticReference:true});
 assert.equal(nodeOf(p,top,'R1',0),nodeOf(p,top,'R2',0));
});
test('las unidades de una pieza son dibujos separados de la misma parte',()=>{
 const options={value:'LM358',footprint:'Package_SO:SOIC-8'};
 const p=load(sheet(placed('Amp:DUAL','U1',60,60,{unit:1,...options})+placed('Amp:DUAL','U1',100,60,{unit:2,...options}),dual));
 assert.equal(part(p,'U1A').partOf,'U1');assert.equal(part(p,'U1B').partOf,'U1');
 assert.deepEqual([part(p,'U1A').padList,part(p,'U1B').padList],[['1'],['2']]);
});
test('un pin marcado sin conexión no es un problema y las piezas sin modelo son una sola línea',()=>{
 const body=placed('Lib:BIG','U1',100,100)+placed('Lib:BIG','U2',160,100);
 const issues=checkCircuit(load(sheet('(no_connect (at 87.46 97.46) (uuid "n"))'+body,chip(2))));
 assert.equal(issues.filter(i=>/partes importadas no tienen/.test(i.message)).length,1);
 assert.equal(issues.filter(i=>/símbolo sin modelo/.test(i.message)).length,0);
 assert.equal(issues.filter(i=>/U1: terminal 1/.test(i.message)).length,0,'el pin con la cruz no se reporta');
 assert.equal(issues.filter(i=>/U2: terminal 1/.test(i.message)).length,1);
});
test('los cables diagonales se conectan con etiquetas y no cruzan redes',()=>{
 const p=load(sheet(placed('Device:R','R1',100,100)+placed('Device:R','R2',120,120)+wire(100,103.81,120,116.19)));
 const top=topology(p,{automaticReference:true});
 assert.equal(p.wires.length,0);
 assert.equal(nodeOf(p,top,'R1',1),nodeOf(p,top,'R2',0));
 assert.equal(p.pages[0].shapes.filter(s=>s.d).length,1,'la línea queda dibujada');
});
test('un cruce sin punto no conecta aunque un cable termine justo ahí',()=>{
 const text=sheet(placed('Device:R','R1',100,100)+placed('Device:R','R2',120,100)+wire(100,103.81,110,103.81)+wire(110,103.81,120,103.81)+wire(110,90,110,120));
 const p=load(text),top=topology(p,{automaticReference:true});
 assert.equal(p.wires.filter(w=>w.points.length===2).length,2,'los tramos en línea se unen en uno');
 const across=p.wires.find(w=>w.points[0].x===w.points[1].x),along=p.wires.find(w=>w!==across);
 assert.notEqual(top.index(across.points[0]),top.index(along.points[0]));
});
test('el texto de las hojas se puede editar como una nota',()=>{
 const p=load(sheet(placed('Device:R','R1',100,100)+'(text "Línea 1\\nLínea 2" (at 20 20 0) (effects (font (size 2 2)) (justify left top)) (uuid "t"))'));
 const note=p.components.find(c=>c.type==='note');
 assert.equal(note.text,'Línea 1 | Línea 2');
 assert.ok(note.fontSize>20&&note.fontSize<22);
 assert.equal(symbol(note).match(/<text/g).length,2);
 assert.equal(pins(note).length,0);
});
test('nombres de KiCad: barras, sobrelíneas y escapes',()=>{
 assert.equal(plainText('VPP{slash}MCLR'),'VPP/MCLR');
 assert.equal(plainText('~{RST}'),'R\u0305S\u0305T\u0305');
 assert.equal(plainText('V_{CC}'),'VCC');
});
test('los textos de un símbolo rotado no quedan cabeza abajo',()=>{
 const T=placement(180);
 assert.deepEqual(T.point(1,0).map(v=>v+0),[-1,0]);
 const label=drawLabel({kind:'global_label',name:'OUT',shape:'input',angle:180,effects:effectsOf(['label'])}).finish();
 assert.equal(label.texts[0].h,'r');
 assert.deepEqual(label.pins,[[0,0]]);
});
test('los dibujos importados se validan y nunca llegan crudos a la página',()=>{
 const art={shapes:[{d:'M0 0L10 10'}],texts:[{x:0,y:0,s:10,t:'<img src=x onerror=alert(1)>'}],pins:[],box:[0,0,10,10]};
 assert.doesNotThrow(()=>validateArt(art));
 assert.throws(()=>validateArt({...art,shapes:[{d:'M0 0"/><script>alert(1)</script>'}]}));
 assert.throws(()=>validateArt({...art,pins:[[0]]}));
 assert.throws(()=>validateArt({...art,texts:[{x:0,y:0,s:10,k:'otro'}]}));
 const markup=symbol({type:'kicadpart',ref:'U1',art});
 assert.doesNotMatch(markup,/<img/);assert.match(markup,/&lt;img/);
 assert.throws(()=>validateProject({version:1,id:'x',name:'x',components:[],wires:[],pages:[{x:0,y:0,w:0,h:10}]}));
});
test('guardar y abrir conserva hojas y dibujos',()=>{
 const p=load(sheet(placed('Device:R','R1',100,100)));
 const back=validateProject(JSON.parse(JSON.stringify(p)));
 assert.deepEqual(back.pages,p.pages);
 assert.deepEqual(part(back,'R1').art,part(p,'R1').art);
});
const kicad='C:/Users/Jeremias Varas/AppData/Local/Programs/KiCad/10.0';
const cli=path.join(kicad,'bin/kicad-cli.exe'),demos=path.join(kicad,'share/kicad/demos');
const available=fs.existsSync(cli);
const readSheets=file=>{const sheets=[],seen=new Set();const visit=p=>{const k=path.resolve(p);if(seen.has(k)||!fs.existsSync(k))return;seen.add(k);const text=fs.readFileSync(k,'utf8');sheets.push({name:path.basename(k),text});for(const m of text.matchAll(/\(property "Sheetfile" "([^"]+)"/g))visit(path.join(path.dirname(k),m[1]));};visit(file);return sheets;};
const ourNets=(project,known)=>{
 const top=topology(project),byNode=new Map();
 for(const c of project.components)(c.padList||[]).forEach((pad,i)=>{if(!pad)return;const pin=clean(c.partOf||c.ref)+'.'+pad,node=top.cp[c.id][i];known.add(pin);if(!byNode.has(node))byNode.set(node,new Set());byNode.get(node).add(pin);});
 return new Set([...byNode.values()].filter(s=>s.size>1).map(s=>[...s].sort().join(' ')));
};
const clean=r=>r.replace(/[^A-Za-z0-9_]/g,'_');
const kicadNets=(file,dir)=>{
 const out=path.join(dir,path.basename(file)+'.net');
 execFileSync(cli,['sch','export','netlist','--format','kicadsexpr','-o',out,file],{stdio:'pipe'});
 const net=parseSexpr(fs.readFileSync(out,'utf8')),nets=new Set();
 for(const n of findAll(find(net,'nets'),'net')){const nodes=[...new Set(findAll(n,'node').map(x=>clean(textOf(x,'ref'))+'.'+textOf(x,'pin')))].filter(x=>!x.startsWith('_')).sort();if(nodes.length)nets.add(nodes.join(' '));}
 return nets;
};
// A part that became a simulated model keeps the pins its model uses, and KiCad leaves out of its
// netlist the parts that are not on the board: only pins both sides have are compared.
const only=(nets,known)=>new Set([...nets].map(n=>n.split(' ').filter(pin=>known.has(pin))).filter(n=>n.length>1).map(n=>n.join(' ')));
for(const demo of ['ecc83/ecc83-pp.kicad_sch','pic_programmer/pic_programmer.kicad_sch','complex_hierarchy/complex_hierarchy.kicad_sch','video/video.kicad_sch','kit-dev-coldfire-xilinx_5213/kit-dev-coldfire-xilinx_5213.kicad_sch','openair-max/One-Air-Max.kicad_sch','tiny_tapeout/tinytapeout-demo.kicad_sch','stickhub/StickHub.kicad_sch','interf_u/interf_u.kicad_sch','cm5_minima/CM5_MINIMA_3.kicad_sch','royalblue54L_feather/RoyalBlue54L-Feather.kicad_sch','simulation/class-d/Class-D.kicad_sch','simulation/q17/Q17ng.kicad_sch'])
 test(`mismas redes que KiCad: ${path.basename(demo)}`,{skip:!available||!fs.existsSync(path.join(demos,demo))},()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clab-sch-')),file=path.join(demos,demo);
  try{
   const {project,summary}=open(readSheets(file)),known=new Set(),all=ourNets(project,known),full=kicadNets(file,dir),theirs=only(full,known),ours=only(all,new Set([...full].flatMap(n=>n.split(' '))));
   assert.ok(summary.parts>0&&theirs.size>5);
   assert.deepEqual([...ours].filter(x=>!theirs.has(x)),[]);
   assert.deepEqual([...theirs].filter(x=>!ours.has(x)),[]);
   assert.doesNotThrow(()=>simulate(project,{mode:'dc'}));
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
 });

// ---- parts that become simulated models ----------------------------------------------------
const pin=(name,number,x,y,type='passive')=>`(pin ${type} line (at ${x} ${y} 0) (length 2.54) (name "${name}") (number "${number}"))`;
const lib=(id,units,extra='')=>{const name=id.split(':')[1];return `(symbol "${id}" (property "Reference" "U" (at 0 0 0)) (property "Value" "${name}" (at 0 0 0)) ${extra} ${units.map((u,i)=>`(symbol "${name}_${i+1}_1" ${u})`).join(' ')})`;};
const power=(name,x,y,u)=>`(symbol (lib_id "power:${name}") (at ${x} ${y} 0) (unit 1) (uuid "${u}") (property "Reference" "#PWR${u}" (at 0 0 0)) (property "Value" "${name}" (at 0 0 0)) (instances (project "demo" (path "/root" (reference "#PWR${u}") (unit 1)))))`;
const powerLib=name=>`(symbol "power:${name}" (power) (property "Reference" "#PWR" (at 0 0 0)) (symbol "${name}_1_1" ${pin(name,1,0,0,'power_in')}))`;
const source=lib('Simulation_SPICE:VDC',[pin('+',1,0,5.08)+pin('-',2,0,-5.08)]);
test('los valores se leen como los escribe KiCad',()=>{
 for(const [text,kind,value]of [['4k7','resistor',4700],['0R22','resistor',.22],['10K 1%','resistor',1e4],['1M','resistor',1e6],['100n','capacitor',1e-7],['2u2','capacitor',2.2e-6],['1UF','capacitor',1e-6],['470uF/50V','capacitor',4.7e-4],['10uH','inductor',1e-5]])assert.ok(Math.abs(readValue(text,kind)/value-1)<1e-9,text);
 assert.equal(readValue('DNP','resistor'),null);
 assert.equal(spiceNumber('1Meg'),1e6);assert.equal(spiceNumber('1M'),1e-3,'en SPICE M es mili');
 assert.equal(voltageIn('BZX84C5V1'),5.1);
});
test('un amplificador no inversor de KiCad se simula al abrirlo',()=>{
 // LM358, ganancia 1 + 9k/1k, 0,5 V de entrada y 12 V de alimentación por símbolos de red.
 const amp=lib('Amplifier_Operational:LM358',[pin('','3',-7.62,2.54,'input').replace('name ""','name "+"')+pin('-',2,-7.62,-2.54,'input')+pin('',1,7.62,0,'output'),pin('+',5,-7.62,2.54,'input')+pin('-',6,-7.62,-2.54,'input')+pin('',7,7.62,0,'output'),pin('V+',8,-2.54,7.62,'power_in')+pin('V-',4,-2.54,-7.62,'power_in')]);
 const label=(n,x,y,u)=>`(label "${n}" (at ${x} ${y} 0) (effects (font (size 1.27 1.27))) (uuid "${u}"))`;
 const body=[
  placed('Simulation_SPICE:VDC','V1',50,50,{value:'12'}),power('+12V',50,44.92,1),power('GND',50,55.08,2),
  placed('Simulation_SPICE:VDC','V2',50,100,{value:'0.5'}),label('IN',50,94.92,'i1'),power('GND',50,105.08,3),
  placed('Amplifier_Operational:LM358','U1',100,100,{value:'LM358'}),placed('Amplifier_Operational:LM358','U1',150,100,{unit:3,value:'LM358'}),
  label('IN',92.38,97.46,'i2'),label('FB',92.38,102.54,'f1'),label('OUT',107.62,100,'o1'),power('+12V',147.46,92.38,4),power('GND',147.46,107.62,5),
  placed('Device:R','R1',200,100,{value:'9k'}),label('OUT',200,96.19,'o2'),label('FB',200,103.81,'f2'),
  placed('Device:R','R2',220,100,{value:'1k'}),label('FB',220,96.19,'f3'),power('GND',220,103.81,6)].join('\n');
 const {project,warnings,summary}=open([{name:'a.kicad_sch',text:sheet(body,resistor+source+amp+powerLib('+12V')+powerLib('GND'))}]);
 const u=project.components.find(c=>c.type==='opampsupply');
 assert.ok(u,'el operacional tiene modelo');assert.equal(u.partOf,'U1');
 assert.deepEqual(Object.values(u.netPins).sort(),['+12V','GND'],'la alimentación está en otra unidad del símbolo');
 assert.ok(project.components.find(c=>c.partOf==='U1'&&c.type==='kicadpart').inert,'la unidad de alimentación no cuenta como pieza sin modelo');
 assert.deepEqual([summary.modelled,summary.parts],[5,5]);
 assert.ok(!warnings.some(w=>/Sin modelo|sin fuente/.test(w)),warnings.join(' / '));
 const r=simulate(project,{mode:'dc'}),out=project.components.find(c=>c.net==='OUT');
 assert.ok(Math.abs(r.series[0].nodes[r.topology.cp[out.id][0]]-5)<.05);
});
test('una pieza sin modelo queda abierta, se avisa y el resto se simula',()=>{
 const body=placed('Simulation_SPICE:VDC','V1',50,50,{value:'10'})+placed('Device:R','R1',100,50,{value:'1k'})+placed('Lib:BIG','U1',160,50)+wire(50,44.92,100,44.92)+wire(100,44.92,100,46.19)+wire(50,55.08,100,55.08)+wire(100,55.08,100,53.81)+power('GND',50,55.08,1);
 const {project,warnings,summary}=open([{name:'a.kicad_sch',text:sheet(body,resistor+source+chip(3)+powerLib('GND'))}]);
 assert.deepEqual([summary.modelled,summary.parts],[2,3]);
 assert.ok(warnings.some(w=>/Sin modelo de simulación.*U1/.test(w)));
 const r=simulate(project,{mode:'dc'});
 assert.ok(Math.abs(Math.abs(r.readings[part(project,'R1').id].current)-.01)<1e-9);
 assert.ok(r.warnings.some(w=>/U1/.test(w)));
});
test('una alimentación sin fuente se avisa',()=>{
 const {warnings}=open([{name:'a.kicad_sch',text:sheet(placed('Device:R','R1',100,100)+power('+5V',100,96.19,1)+power('GND',100,103.81,2),resistor+powerLib('+5V')+powerLib('GND'))}]);
 assert.ok(warnings.some(w=>/sin fuente: \+5V\./.test(w)));
});
test('los pines se asignan por nombre, no por orden',()=>{
 const device=(lib,name,list,more={})=>({lib,name,value:name,description:'',reference:'Q1',units:1,sim:{device:'',type:'',params:'',pins:'',primitive:'',model:'',sequence:''},excluded:false,pins:list.map(([name,number,type='passive'])=>({name,number,type})),...more}),see=d=>recognize(d,{unit:1,pins:d.pins});
 const bjt=see(device('Transistor_BJT','BC547',[['C','1'],['B','2'],['E','3']]));
 assert.equal(bjt.type,'npn');assert.deepEqual(bjt.pins,['1','2','3']);
 const turned=see(device('Transistor_BJT','2N3904',[['E','1'],['B','2'],['C','3']]));
 assert.deepEqual(turned.pins,['3','2','1']);
 assert.equal(see(device('Connector','Conn_01x04',[['Pin_1','1'],['Pin_2','2']],{reference:'J1'})).inert,true);
 assert.equal(see(device('MCU_ST_STM32F4','STM32F407VGTx',[['PA0','1'],['PA1','2']],{reference:'U1'})),null);
});
test('los buses agrupados unen sus miembros',()=>{
 const wireTo=(name,ref,x,u)=>placed('Device:R',ref,x,100)+`(label "${name}" (at ${x} 96.19 0) (effects (font (size 1.27 1.27))) (uuid "${u}"))`;
 const child=sheet(wireTo('B.SDA','R2',100,'a')+wireTo('B.SCL','R3',140,'b')+'(bus (pts (xy 60 50) (xy 80 50)) (stroke (width 0) (type default)) (uuid "bus"))(label "B{SCL, SDA}" (at 60 50 0) (effects (font (size 1.27 1.27))) (uuid "bl"))(hierarchical_label "B{SCL, SDA}" (shape input) (at 80 50 0) (effects (font (size 1.27 1.27))) (uuid "bh"))');
 const box='(sheet (at 20 30) (size 30 10) (uuid "s1") (property "Sheetname" "Uno" (at 20 29 0)) (property "Sheetfile" "a.kicad_sch" (at 20 41 0)) (pin "B{SCL, SDA}" input (at 50 35 0) (uuid "p") (effects (font (size 1.27 1.27)))) (instances (project "demo" (path "/root" (page "2")))))';
 const root=sheet(wireTo('B.SDA','R1',100,'c')+box+'(bus (pts (xy 50 35) (xy 70 35)) (stroke (width 0) (type default)) (uuid "bus2"))(label "B{SCL, SDA}" (at 70 35 0) (effects (font (size 1.27 1.27))) (uuid "bl2"))');
 const {project:p}=open([{name:'root.kicad_sch',text:root},{name:'a.kicad_sch',text:child}]),top=topology(p);
 assert.equal(nodeOf(p,top,'R1',0),nodeOf(p,top,'R2',0));
 assert.notEqual(nodeOf(p,top,'R1',0),nodeOf(p,top,'R3',0));
});
test('entre varios archivos elegidos la hoja principal es la que nadie nombra',()=>{
 const a={name:'a.kicad_sch',text:'(property "Sheetfile" "sub/b.kicad_sch")'},b={name:'b.kicad_sch',text:''};
 assert.deepEqual(rootFirst([b,a]).map(s=>s.name),['a.kicad_sch','b.kicad_sch']);
});
