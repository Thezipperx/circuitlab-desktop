// KiCad schematics keep their drawing, their sheets and exactly their nets.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {importSchematic,exportSchematic} from '../dist/pcb/kicad-sch.mjs';
import {schematicNetlist,syncBoard} from '../dist/pcb/sync.mjs';
import {parseSexpr,find,findAll,textOf} from '../dist/pcb/sexpr.mjs';
import {readBoard,writeBoard} from '../dist/pcb/model.mjs';
import {validateProject,validateProperty} from '../dist/project.mjs';
import {pins} from '../dist/catalog.mjs';
import {topology,checkCircuit} from '../dist/engine.mjs';
import {netView,signalChoice,normalizeAnchor} from '../dist/net-ui.mjs';
import {symbol} from '../dist/symbols.mjs';
import {pageMarkup,validateArt} from '../dist/art.mjs';
import {plainText,placement,drawLabel,effectsOf} from '../dist/pcb/kicad-draw.mjs';
import {componentBounds,labelLayout} from '../dist/labels.mjs';
import {runDrc} from '../dist/pcb/drc.mjs';
import {normalizeRules} from '../dist/pcb/rules.mjs';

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
const load=(text,name='demo.kicad_sch')=>validateProject(importSchematic([{name,text}],'demo'));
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
 const p=validateProject(importSchematic([{name:'root.kicad_sch',text:root},{name:'a.kicad_sch',text:child},{name:'b.kicad_sch',text:other}],'demo'));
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
test('las unidades de una pieza son dibujos separados de una sola huella',()=>{
 const options={value:'LM358',footprint:'Package_SO:SOIC-8'};
 const p=load(sheet(placed('Amp:DUAL','U1',60,60,{unit:1,...options})+placed('Amp:DUAL','U1',100,60,{unit:2,...options}),dual));
 assert.equal(part(p,'U1A').partOf,'U1');assert.equal(part(p,'U1B').partOf,'U1');
 const list=schematicNetlist(p).parts.filter(q=>q.ref==='U1');
 assert.equal(list.length,1,'una sola huella');
 assert.deepEqual(Object.keys(list[0].pads).sort(),['1','2']);
});
test('los pines de alimentación ocultos llegan a la huella',()=>{
 const power='(symbol (lib_id "power:VCC") (at 10 10 0) (unit 1) (uuid "pw") (property "Reference" "#PWR01" (at 10 10 0) (hide yes)) (property "Value" "VCC" (at 10 8 0) (effects (font (size 1.27 1.27)))) (instances (project "demo" (path "/root" (reference "#PWR01") (unit 1)))))';
 const p=load(sheet(placed('Amp:DUAL','U1',60,60,{unit:3,value:'LM358',footprint:'Package_SO:SOIC-8'})+power,dual+supply));
 const u=part(p,'U1C');
 assert.equal(u.hiddenPads['8'],'VCC');
 assert.equal(pins(u).length,0);
 assert.equal(schematicNetlist(p).parts[0].pads['8'],'VCC');
});
test('lo que KiCad marca como fuera de placa no pide huella',()=>{
 const off=placed('Device:R','R9',100,100).replace('(on_board yes)','(on_board no)');
 const p=load(sheet(placed('Device:R','R1',60,100)+off));
 assert.equal(part(p,'R9').offBoard,true);
 assert.deepEqual(schematicNetlist(p).parts.map(q=>q.ref),['R1']);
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
test('actualizar la placa no renombra lo que KiCad ya nombró',async()=>{
 const fp=(ref,a,b)=>`(footprint "R:R" (layer "F.Cu") (uuid "${ref}") (at 10 10) (property "Reference" "${ref}" (at 0 0 0) (layer "F.SilkS") (uuid "a${ref}") (effects (font (size 1 1)))) (property "Value" "10k" (at 0 0 0) (layer "F.Fab") (uuid "b${ref}") (effects (font (size 1 1)))) (path "/root/${ref}-1") (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu") (net 1 "${a}") (uuid "c${ref}")) (pad "2" smd rect (at 2 0) (size 1 1) (layers "F.Cu") (net 2 "${b}") (uuid "d${ref}")))`;
 const text=`(kicad_pcb (version 20241229) (generator "pcbnew") (general (thickness 1.6)) (paper "A4") (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (25 "Edge.Cuts" user)) (setup) (net 0 "") (net 1 "/Hoja/VIN") (net 2 "Net-(R1-Pad2)") ${fp('R1','/Hoja/VIN','Net-(R1-Pad2)')} ${fp('R2','/Hoja/VIN','Net-(R1-Pad2)')})`;
 const labelled=sheet(placed('Device:R','R1',100,100,{footprint:'R:R'})+placed('Device:R','R2',120,100,{footprint:'R:R'})+wire(100,96.19,120,96.19)+wire(100,103.81,120,103.81)+'(label "VIN" (at 110 96.19 0) (effects (font (size 1.27 1.27)) (justify left bottom)) (uuid "l"))');
 const p=load(labelled),board=readBoard(text),before=writeBoard(board);
 const report=await syncBoard(board,schematicNetlist(p));
 assert.deepEqual([report.added,report.updated,report.orphans],[[],[],[]]);
 assert.equal(writeBoard(board),before);
});

test('las islas de un shunt Kelvin no son un corto en el DRC',()=>{
 const pads=(ties)=>`(kicad_pcb (version 20241229) (generator "pcbnew") (general (thickness 1.6)) (paper "A4") (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (25 "Edge.Cuts" user)) (setup) (net 0 "") (net 1 "A") (net 2 "B") (footprint "R:Shunt" (layer "F.Cu") (uuid "f") (at 10 10) ${ties} (property "Reference" "R1" (at 0 0 0) (layer "F.SilkS") (uuid "r") (effects (font (size 1 1)))) (property "Value" "0R05" (at 0 0 0) (layer "F.Fab") (uuid "v") (effects (font (size 1 1)))) (pad "1" smd rect (at 0 0) (size 2 2) (layers "F.Cu") (net 1 "A") (uuid "a")) (pad "2" smd rect (at 1 0) (size 2 2) (layers "F.Cu") (net 2 "B") (uuid "b"))))`;
 const shorts=text=>runDrc(readBoard(text),normalizeRules({})).filter(v=>v.type==='shorting_items').length;
 assert.equal(shorts(pads('')),1);
 assert.equal(shorts(pads('(net_tie_pad_groups "1,2")')),0);
});

const kicad='C:/Users/Jeremias Varas/AppData/Local/Programs/KiCad/10.0';
const cli=path.join(kicad,'bin/kicad-cli.exe'),demos=path.join(kicad,'share/kicad/demos');
const available=fs.existsSync(cli);
const readSheets=file=>{const sheets=[],seen=new Set();const visit=p=>{const k=path.resolve(p);if(seen.has(k)||!fs.existsSync(k))return;seen.add(k);const text=fs.readFileSync(k,'utf8');sheets.push({name:path.basename(k),text});for(const m of text.matchAll(/\(property "Sheetfile" "([^"]+)"/g))visit(path.join(path.dirname(k),m[1]));};visit(file);return sheets;};
const clean=r=>r.replace(/[^A-Za-z0-9_]/g,'_');
const kicadNets=(file,dir)=>{
 const out=path.join(dir,path.basename(file)+'.net');
 execFileSync(cli,['sch','export','netlist','--format','kicadsexpr','-o',out,file],{stdio:'pipe'});
 const net=parseSexpr(fs.readFileSync(out,'utf8')),nets=new Set();
 for(const n of findAll(find(net,'nets'),'net')){const nodes=[...new Set(findAll(n,'node').map(x=>clean(textOf(x,'ref'))+'.'+textOf(x,'pin')))].filter(x=>!x.startsWith('_')).sort();if(nodes.length>1)nets.add(nodes.join(' '));}
 return nets;
};
const ourNets=project=>{
 const byNet=new Map();
 for(const item of schematicNetlist(project).parts)for(const [pad,n]of Object.entries(item.pads)){if(!n)continue;if(!byNet.has(n))byNet.set(n,new Set());byNet.get(n).add(item.ref+'.'+pad);}
 return new Set([...byNet.values()].filter(s=>s.size>1).map(s=>[...s].sort().join(' ')));
};
for(const demo of ['ecc83/ecc83-pp.kicad_sch','pic_programmer/pic_programmer.kicad_sch','complex_hierarchy/complex_hierarchy.kicad_sch','video/video.kicad_sch','kit-dev-coldfire-xilinx_5213/kit-dev-coldfire-xilinx_5213.kicad_sch'])
 test(`mismas redes que KiCad: ${path.basename(demo)}`,{skip:!available},()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clab-sch-')),file=path.join(demos,demo);
  try{
   const project=validateProject(importSchematic(readSheets(file),'demo')),theirs=kicadNets(file,dir),ours=ourNets(project);
   assert.deepEqual([...ours].filter(x=>!theirs.has(x)),[]);
   assert.deepEqual([...theirs].filter(x=>!ours.has(x)),[]);
   // And the same after going back to KiCad.
   if(!demo.startsWith('video')&&!demo.startsWith('kit-dev')){
    const out=path.join(dir,'round.kicad_sch');
    fs.writeFileSync(out,exportSchematic(project,'round'));
    const back=kicadNets(out,dir);
    assert.deepEqual([...theirs].filter(x=>!back.has(x)),[]);
   }
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
 });

// ---- net names ------------------------------------------------------------------------
test('las redes llevan el nombre que les da KiCad',()=>{
 const local=(name,x,y,u)=>`(label "${name}" (at ${x} ${y} 0) (effects (font (size 1.27 1.27)) (justify left bottom)) (uuid "${u}"))`;
 const global=(name,x,y,u)=>`(global_label "${name}" (shape input) (at ${x} ${y} 0) (effects (font (size 1.27 1.27)) (justify left)) (uuid "${u}"))`;
 const body=[
  // A pin with a name beats a bare pad number; a pin alone is "unconnected".
  placed('Device:R','R1',100,100),placed('Lib:BIG','U1',150,100,{value:'BIG'}),
  wire(100,103.81,120,103.81),wire(120,103.81,120,97.46),wire(120,97.46,137.46,97.46),
  // A local label carries the sheet path, a global one does not.
  placed('Device:R','R2',200,100),placed('Device:R','R3',220,100),wire(200,96.19,220,96.19),wire(200,103.81,220,103.81),
  local('VIN',210,96.19,'l1'),global('VOUT',210,103.81,'g1'),
  // A local label joins the global net of the same name.
  placed('Device:R','R4',300,100),placed('Device:R','R5',340,100),local('VCC',300,96.19,'l2'),global('VCC',340,96.19,'g2'),
  // Units carry their letter when the pin has a name.
  placed('Amp:DUAL','U2',400,100,{unit:1,value:'DUAL'}),placed('Amp:DUAL','U2',400,130,{unit:2,value:'DUAL'}),placed('Device:R','R6',380,120),
  wire(394.92,100,380,100),wire(380,100,380,116.19),
 ].join('\n');
 const p=load(sheet(body,resistor+chip(2)+dual));
 const pads=Object.fromEntries(schematicNetlist(p).parts.map(q=>[q.ref,q.pads]));
 assert.deepEqual(pads.R1,{1:'unconnected-(R1-Pad1)',2:'Net-(U1-P1)'});
 assert.deepEqual(pads.U1,{1:'Net-(U1-P1)',2:'unconnected-(U1-P2-Pad2)'});
 assert.deepEqual([pads.R2,pads.R3],[{1:'/VIN',2:'VOUT'},{1:'/VIN',2:'VOUT'}]);
 assert.equal(pads.R4['1'],'VCC');
 assert.equal(pads.R5['1'],'VCC');
 assert.deepEqual(pads.U2,{1:'Net-(U2A-A)',2:'unconnected-(U2B-B-Pad2)'});
 assert.equal(pads.R6['1'],'Net-(U2A-A)');
});
test('el DRC compara conexiones: un nombre automático distinto no es un error',async()=>{
 const {loadExample}=await import('../dist/examples.mjs');
 const {newBoard,boardNetlist}=await import('../dist/pcb/sync.mjs');
 const project=loadExample('rc'),list=schematicNetlist(project),board=newBoard();
 await syncBoard(board,list);
 const renamed={...list,parts:list.parts.map(q=>({...q,pads:Object.fromEntries(Object.entries(q.pads).map(([pad,n])=>[pad,n.startsWith('Net-(')?n.replace(/\)$/,'-B)'):n]))}))};
 const mismatches=netlist=>runDrc(board,normalizeRules({}),{netlist}).filter(v=>v.type==='net_mismatch').length;
 assert.ok(mismatches(renamed)>0);
 assert.equal(mismatches(boardNetlist(board,renamed)),0);
 // A pad that really moved to another net is still reported.
 const moved={...list,parts:list.parts.map((q,i)=>i?q:{...q,pads:{...q.pads,1:q.pads['2']}})};
 assert.ok(mismatches(boardNetlist(board,moved))>0);
});
const kicadPadNames=(file,dir)=>{
 const out=path.join(dir,path.basename(file)+'.names.net');
 execFileSync(cli,['sch','export','netlist','--format','kicadsexpr','-o',out,file],{stdio:'pipe'});
 const names=new Map();
 for(const n of findAll(find(parseSexpr(fs.readFileSync(out,'utf8')),'nets'),'net'))for(const x of findAll(n,'node'))names.set(`${textOf(x,'ref')}-${textOf(x,'pin')}`,textOf(n,'name'));
 return names;
};
for(const demo of ['ecc83/ecc83-pp.kicad_sch','pic_programmer/pic_programmer.kicad_sch','complex_hierarchy/complex_hierarchy.kicad_sch','video/video.kicad_sch','openair-max/One-Air-Max.kicad_sch','tiny_tapeout/tinytapeout-demo.kicad_sch','stickhub/StickHub.kicad_sch','interf_u/interf_u.kicad_sch'])
 test(`mismos nombres de red que KiCad: ${path.basename(demo)}`,{skip:!available||!fs.existsSync(path.join(demos,demo))},()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clab-names-')),file=path.join(demos,demo);
  try{
   const theirs=kicadPadNames(file,dir),project=validateProject(importSchematic(readSheets(file),'demo')),wrong=[];
   for(const part of schematicNetlist(project).parts)for(const [pad,net]of Object.entries(part.pads)){const k=`${part.ref}-${pad}`;if(theirs.has(k)&&theirs.get(k)!==net)wrong.push(`${k}: ${net} · KiCad ${theirs.get(k)}`);}
   assert.deepEqual(wrong.slice(0,5),[]);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
 });
