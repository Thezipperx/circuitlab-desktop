// Board engine: polygons, model, footprints, schematic transfer, rules, routing and
// fabrication. Tests that compare against KiCad run only where it is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {parseSexpr,stringify,unquote,quote,number,find} from '../dist/pcb/sexpr.mjs';
import {readBoard,writeBoard,placeFootprint,flipFootprint,makeSegment,makeVia,makeZone,makeGraphic,zoneFills,rotatePoint,footprintFromText} from '../dist/pcb/model.mjs';
import {union,subtract,intersect,ringArea,groupRings,fracture,pointInRing} from '../dist/pcb/polygon.mjs';
import {padRings,shapeDistance,circleRing,capsuleRing} from '../dist/pcb/geometry.mjs';
import {footprintFamilies,buildFootprint,instantiate} from '../dist/pcb/footprints.mjs';
import {packages,packageFor,virtualTypes} from '../dist/pcb/part-map.mjs';
import {schematicNetlist,newBoard,syncBoard,addOutline} from '../dist/pcb/sync.mjs';
import {defaultRules,ipcCurrent,ipcWidth,classOf,normalizeRules} from '../dist/pcb/rules.mjs';
import {runDrc,boardOutline} from '../dist/pcb/drc.mjs';
import {analyzeConnectivity} from '../dist/pcb/connectivity.mjs';
import {fillAllZones,deflate,inflate} from '../dist/pcb/zones.mjs';
import {routingInput,autoroute} from '../dist/pcb/router.mjs';
import {fabricationFiles,zipFiles,bomCsv,placementCsv} from '../dist/pcb/fabrication.mjs';
import {rulesFromPro,projectFile} from '../dist/pcb/kicad-pro.mjs';
import {exportSchematic,importSchematic} from '../dist/pcb/kicad-sch.mjs';
import {textStrokes} from '../dist/pcb/strokefont.mjs';
import {catalog,pins,makeComponent} from '../dist/catalog.mjs';
import {loadExample,examples} from '../dist/examples.mjs';
import {validateProject} from '../dist/project.mjs';
import {parseGerber,bounds,rasterize,difference,parseDrill} from './helpers/gerber-raster.mjs';

const rect=(x,y,w,h)=>[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
const area=rings=>rings.reduce((s,r)=>s+ringArea(r),0);
const close=(a,b,tol=1e-3)=>assert.ok(Math.abs(a-b)<=tol,`${a} ≠ ${b}`);

test('S-expressions keep every token and survive a rewrite',()=>{
 const text='(a "x y" (b 1.50 -2) (c "q\\"uote") d)';
 const node=parseSexpr(text);
 assert.equal(node[0],'a');
 assert.equal(unquote(node[1]),'x y');
 assert.equal(node[2][1],'1.50');
 assert.equal(unquote(node[3][1]),'q"uote');
 assert.deepEqual(parseSexpr(stringify(node)),node);
 assert.equal(quote('a"b\n'),'"a\\"b\\n"');
 assert.equal(number(1.2345678),'1.234568');
 assert.equal(number(-1e-9),'0');
 assert.throws(()=>parseSexpr('(a (b'),/incompleto/);
});

test('polygon booleans give exact areas',()=>{
 close(area(union([rect(0,0,10,10),rect(5,5,10,10)])),175);
 close(area(union([rect(0,0,10,10),rect(10,0,10,10)])),200);
 close(area(intersect([rect(0,0,10,10)],[rect(5,5,10,10)])),25);
 close(area(subtract([rect(0,0,10,10)],[rect(2,2,2,2),rect(6,6,2,2)])),92);
 assert.equal(groupRings(subtract([rect(0,0,10,10)],[rect(2,2,2,2)]))[0].holes.length,1);
 // Opposite windings are still one solid in a union.
 close(area(union([rect(0,0,10,10),rect(5,0,10,10).reverse()])),150);
});

test('polygon sweep holds up on a random pile of shapes',()=>{
 let seed=99;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
 const tool=[];
 for(let i=0;i<150;i++){
  const x=rnd()*100,y=rnd()*100;
  tool.push(rnd()<.5?circleRing(x,y,.4+rnd()*3):capsuleRing({x,y},{x:x+rnd()*20-10,y:y+rnd()*20-10},.2+rnd()));
 }
 const groups=groupRings(subtract([rect(0,0,100,100)],tool));
 let wrong=0;
 for(let i=0;i<4000;i++){
  const p={x:rnd()*100,y:rnd()*100},expected=!tool.some(r=>pointInRing(p,r)),got=groups.some(g=>pointInRing(p,g.outer)&&!g.holes.some(h=>pointInRing(p,h)));
  if(expected!==got)wrong++;
 }
 assert.ok(wrong<=6,`${wrong} puntos mal clasificados`);
 const total=groups.reduce((s,g)=>s+ringArea(g.outer)+g.holes.reduce((t,h)=>t+ringArea(h),0),0),split=groups.reduce((s,g)=>s+ringArea(fracture(g)),0);
 close(total,split,.01);
});

test('growing and shrinking a shape moves its outline by the radius',()=>{
 close(area(deflate([rect(0,0,10,10)],1)),64,.2);
 const grown=area(inflate([rect(0,0,10,10)],1));
 assert.ok(grown>100+40&&grown<100+40+3.3,String(grown));
});

test('pads, rotation and flipping follow the file conventions',()=>{
 const fp=instantiate('Resistor_SMD:R_0805_2012Metric',{ref:'R1',value:'10k',x:100,y:50});
 assert.equal(fp.ref,'R1');assert.equal(fp.value,'10k');
 close(fp.pads[0].wx,100-.9125);close(fp.pads[1].wx,100+.9125);
 const turned=placeFootprint(fp,{rot:90});
 close(turned.pads[1].wy,50-.9125);close(turned.pads[1].wx,100);
 assert.equal(turned.pads[0].angle,90);
 const back=flipFootprint(fp);
 assert.equal(back.layer,'B.Cu');
 assert.deepEqual(back.pads[0].layers,['B.Cu','B.Mask','B.Paste']);
 close(back.pads[0].wx,100+.9125);
 const again=flipFootprint(back);
 assert.equal(again.layer,'F.Cu');
 close(again.pads[0].wx,fp.pads[0].wx);close(again.pads[0].wy,fp.pads[0].wy);
 const p=rotatePoint(1,0,90);close(p.x,0);close(p.y,-1);
});

test('new boards read back and nets stay in the table',()=>{
 const board=newBoard({copper:4});
 assert.deepEqual(board.layers.filter(l=>l.name.endsWith('.Cu')).map(l=>l.name),['F.Cu','In1.Cu','In2.Cu','B.Cu']);
 board.tracks.push(makeSegment(board,{a:{x:0,y:0},b:{x:5,y:0},width:.25,layer:'F.Cu',net:'GND'}));
 board.tracks.push(makeVia(board,{x:5,y:0,size:.6,drill:.3,net:'GND'}));
 const text=writeBoard(board),again=readBoard(text);
 assert.equal(again.tracks.length,2);
 assert.equal(again.tracks[0].net,'GND');assert.equal(again.tracks[1].net,'GND');
 assert.match(text,/\(net 1 "GND"\)/);
 assert.equal(writeBoard(again),text);
});

test('the footprint library covers every physical component',()=>{
 assert.ok(footprintFamilies().length>140);
 for(const f of footprintFamilies()){
  const node=buildFootprint(f.id),text=stringify(node),fp=footprintFromText(text);
  if(!f.virtual)assert.ok(fp.pads.length>0,f.id);
  for(const p of fp.pads)assert.ok(p.w>0&&p.h>0,f.id);
 }
 for(const item of catalog){
  if(virtualTypes.has(item.type))continue;
  const c=makeComponent(item.type,0,0),count=pins(c).length,choice=packageFor(c,count);
  if(!count)continue;
  assert.ok(choice,item.type);
  assert.equal(choice.pads.filter(Boolean).length,count,item.type);
  if(!choice.generic&&packages[item.type]){
   const fp=footprintFromText(stringify(buildFootprint(choice.id))),numbers=new Set(fp.pads.map(p=>p.number));
   for(const pad of [...choice.pads,...Object.keys(choice.power||{}),...Object.keys(choice.tie||{})])assert.ok(numbers.has(pad),`${item.type}: pad ${pad} en ${choice.id}`);
  }
 }
});

test('every example becomes a board, with net labels as net names',async()=>{
 for(const e of examples){
  const project=loadExample(e.id),list=schematicNetlist(project),board=newBoard(),report=await syncBoard(board,list);
  assert.equal(report.missing.length,0,e.id);
  assert.equal(board.footprints.length,list.parts.length,e.id);
  addOutline(board);
  readBoard(writeBoard(board));
 }
 const project=loadExample('rc'),list=schematicNetlist(project);
 assert.ok(list.nets.includes('GND'));
});

test('a second update keeps the placement and tracks what changed',async()=>{
 const project=loadExample('rc'),board=newBoard();
 await syncBoard(board,schematicNetlist(project));
 const r=board.footprints.find(f=>f.ref==='R1');
 const moved=placeFootprint(r,{x:r.x+5},board);
 board.footprints=board.footprints.map(f=>f===r?moved:f);
 const same=await syncBoard(board,schematicNetlist(project));
 assert.equal(same.added.length+same.updated.length+same.orphans.length,0);
 assert.equal(board.footprints.find(f=>f.ref==='R1').x,moved.x);
 const c=project.components.find(k=>k.ref==='R1');
 c.value=2200;
 const changed=await syncBoard(board,schematicNetlist(project));
 assert.deepEqual(changed.updated,['R1']);
 assert.match(board.footprints.find(f=>f.ref==='R1').value,/2/);
 project.components=project.components.filter(k=>k.ref!=='C1');
 const gone=await syncBoard(board,schematicNetlist(project));
 assert.deepEqual(gone.orphans,['C1']);
 await syncBoard(board,schematicNetlist(project),{removeOrphans:true});
 assert.equal(board.footprints.some(f=>f.ref==='C1'),false);
});

function testBoard(){
 const board=newBoard();
 board.nets.push('A','B');
 board.drawings.push(makeGraphic({kind:'rect',layer:'Edge.Cuts',width:.1,a:{x:0,y:0},b:{x:40,y:30}}));
 return board;
}
test('DRC finds shorts, clearance, edge and unconnected items',()=>{
 const rules=defaultRules(),board=testBoard();
 board.tracks.push(makeSegment(board,{a:{x:5,y:10},b:{x:30,y:10},width:.25,layer:'F.Cu',net:'A'}));
 board.tracks.push(makeSegment(board,{a:{x:5,y:10.3},b:{x:30,y:10.3},width:.25,layer:'F.Cu',net:'B'}));
 board.tracks.push(makeSegment(board,{a:{x:5,y:20},b:{x:30,y:20},width:.25,layer:'F.Cu',net:'A'}));
 board.tracks.push(makeSegment(board,{a:{x:20,y:15},b:{x:20,y:25},width:.25,layer:'F.Cu',net:'B'}));
 board.tracks.push(makeSegment(board,{a:{x:.1,y:5},b:{x:.1,y:8},width:.25,layer:'B.Cu',net:'A'}));
 const kinds=new Set(runDrc(board,rules).map(v=>v.type));
 for(const kind of ['clearance','shorting_items','copper_edge_clearance','unconnected_items','track_dangling'])assert.ok(kinds.has(kind),kind);
});
test('DRC checks widths, vias and the outline',()=>{
 const rules=defaultRules(),board=newBoard();
 board.tracks.push(makeSegment(board,{a:{x:5,y:10},b:{x:30,y:10},width:.05,layer:'F.Cu',net:''}));
 board.tracks.push(makeVia(board,{x:10,y:20,size:.4,drill:.35,net:''}));
 board.drawings.push(makeGraphic({kind:'line',layer:'Edge.Cuts',width:.1,a:{x:0,y:0},b:{x:40,y:0}}));
 const kinds=new Set(runDrc(board,rules).map(v=>v.type));
 for(const kind of ['track_width','via_diameter','annular_width','invalid_outline'])assert.ok(kinds.has(kind),kind);
 assert.equal(boardOutline(board).loops.length,0);
});
test('tracks narrower than the simulated current ask for are reported',()=>{
 const rules=defaultRules(),board=testBoard();
 board.tracks.push(makeSegment(board,{a:{x:5,y:10},b:{x:30,y:10},width:.25,layer:'F.Cu',net:'A'}));
 const list=runDrc(board,rules,{netCurrent:{A:3}}).filter(v=>v.type==='track_current');
 assert.equal(list.length,1);
 assert.match(list[0].text,/IPC-2221/);
 assert.equal(runDrc(board,rules,{netCurrent:{A:.1}}).filter(v=>v.type==='track_current').length,0);
});
test('IPC-2221 widths invert the current formula',()=>{
 for(const internal of [false,true]){
  const w=ipcWidth(2,{rise:20,internal});
  close(ipcCurrent(w,{rise:20,internal}),2,1e-6);
 }
 assert.ok(ipcWidth(1,{internal:true})>ipcWidth(1));
});
test('net classes resolve and normalize',()=>{
 const rules=normalizeRules({classes:[{name:'x'},{name:'Power',trackWidth:1,nets:['VCC']}],minClearance:'bad'});
 assert.equal(rules.classes[0].name,'Default');
 assert.equal(classOf(rules,'VCC').trackWidth,1);
 assert.equal(classOf(rules,'OTHER').name,'Default');
 assert.equal(rules.minClearance,defaultRules().minClearance);
});

test('a pour keeps clear of other nets and ties same-net pads',async()=>{
 const board=newBoard(),rules=defaultRules();
 board.nets.push('GND','SIG');
 const a=instantiate('Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal',{ref:'R1',x:10,y:10,board}),b=instantiate('Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal',{ref:'R2',x:10,y:20,board});
 const {setPadNets}=await import('../dist/pcb/model.mjs');
 board.footprints.push(setPadNets(a,{1:'GND',2:'SIG'},board),setPadNets(b,{1:'GND',2:'SIG'},board));
 board.drawings.push(makeGraphic({kind:'rect',layer:'Edge.Cuts',width:.1,a:{x:0,y:0},b:{x:40,y:30}}));
 board.zones.push(makeZone(board,{net:'GND',layers:['B.Cu'],outline:rect(1,1,38,28)}));
 assert.equal(analyzeConnectivity(board).airwires.filter(w=>w.net==='GND').length,1);
 fillAllZones(board,rules);
 const fills=zoneFills(board.zones[0]);
 assert.equal(fills.length,1);
 const copper=Math.abs(ringArea(fills[0].points));
 assert.ok(copper>900&&copper<38*28,String(copper));
 assert.equal(analyzeConnectivity(board).airwires.filter(w=>w.net==='GND').length,0);
 const drc=runDrc(board,rules).filter(v=>v.type==='shorting_items'||v.type==='clearance');
 assert.equal(drc.length,0);
 const roundTrip=readBoard(writeBoard(board));
 assert.equal(zoneFills(roundTrip.zones[0]).length,1);
});

test('the autorouter completes a board and respects the rules',async()=>{
 const project=loadExample('component-l293d'),board=newBoard(),rules=defaultRules();
 await syncBoard(board,schematicNetlist(project));
 addOutline(board,4);
 const input=routingInput(board,rules,{skipPlanes:false}),result=autoroute(input,{budget:30000});
 assert.equal(result.failed.length,0);
 for(const t of result.tracks)board.tracks.push(makeSegment(board,t));
 for(const v of result.vias)board.tracks.push(makeVia(board,v));
 const kinds=runDrc(board,rules).map(v=>v.type);
 assert.equal(kinds.filter(k=>k==='clearance'||k==='shorting_items'||k==='unconnected_items').length,0);
});
test('routing asks for a closed outline',()=>{
 assert.throws(()=>routingInput(newBoard(),defaultRules()),/contorno/);
});

test('fabrication files are complete and consistent',async()=>{
 const project=loadExample('component-l293d'),board=newBoard();
 await syncBoard(board,schematicNetlist(project));
 addOutline(board);
 const files=fabricationFiles(board,{name:'demo'});
 for(const name of ['demo-F_Cu.gbr','demo-B_Cu.gbr','demo-F_Mask.gbr','demo-B_Mask.gbr','demo-F_Paste.gbr','demo-F_Silkscreen.gbr','demo-Edge_Cuts.gbr','demo-PTH.drl','demo-NPTH.drl','demo-BOM.csv','demo-CPL.csv'])assert.ok(files.has(name),name);
 assert.match(files.get('demo-F_Cu.gbr'),/%TF\.FileFunction,Copper,L1,Top\*%/);
 assert.match(files.get('demo-F_Cu.gbr'),/M02\*\s*$/);
 const ops=parseGerber(files.get('demo-F_Cu.gbr'));
 assert.ok(ops.some(o=>o.kind==='flash')||ops.some(o=>o.kind==='region'));
 const holes=parseDrill(files.get('demo-PTH.drl')),expected=board.footprints.flatMap(f=>f.pads).filter(p=>p.type==='thru_hole').length;
 assert.equal(holes.length,expected);
 assert.ok(bomCsv(board).split('\n').length>2);
 assert.match(placementCsv(board),/^Ref,Val,Package,PosX,PosY,Rot,Side/);
 const zip=zipFiles(files);
 assert.equal(new DataView(zip.buffer).getUint32(0,true),0x04034b50);
 assert.equal(new DataView(zip.buffer).getUint16(zip.length-12,true),files.size);
});
test('board text is drawn with strokes',()=>{
 const strokes=textStrokes('R1',{x:10,y:10,height:1});
 assert.ok(strokes.length>=3);
 const right=textStrokes('A',{x:0,y:0,height:1,justify:['left']}).flat(),mirror=textStrokes('A',{x:0,y:0,height:1,justify:['left'],mirror:true}).flat();
 assert.ok(Math.max(...right.map(p=>p.x))>0);
 assert.ok(Math.min(...mirror.map(p=>p.x))<0);
});

test('projects carry the board and reject a foreign one',()=>{
 const p=loadExample('rc'),text=writeBoard(newBoard());
 const valid=validateProject({...p,pcb:{board:text,rules:defaultRules()}});
 assert.equal(valid.pcb.board,text);
 assert.throws(()=>validateProject({...p,pcb:{board:'(something else)'}}),/placa/);
 assert.equal(validateProject(p).pcb,undefined);
});
test('project settings round trip through .kicad_pro',()=>{
 const rules=defaultRules();
 rules.minClearance=.11;rules.classes.push({name:'Power',clearance:.3,trackWidth:.8,viaDiameter:1,viaDrill:.5,nets:['VIN']});
 const text=projectFile('demo',rules),back=rulesFromPro(text);
 assert.equal(back.minClearance,.11);
 assert.equal(back.classes.length,2);
 assert.equal(classOf(back,'VIN').trackWidth,.8);
 const merged=JSON.parse(projectFile('demo',rules,JSON.stringify({board:{design_settings:{keep:1}},extra:{a:1}})));
 assert.equal(merged.extra.a,1);assert.equal(merged.board.design_settings.keep,1);
});
test('schematic round trip keeps the circuit',()=>{
 const project=loadExample('component-l293d'),text=exportSchematic(project,'demo');
 assert.match(text,/^\(kicad_sch/);
 const back=validateProject(importSchematic([{name:'demo.kicad_sch',text}],'demo'));
 const original=schematicNetlist(project),imported=schematicNetlist(back);
 assert.equal(imported.parts.length,original.parts.length);
 const groups=list=>{const nets=new Map();for(const part of list.parts)for(const [pad,net]of Object.entries(part.pads)){if(!net)continue;if(!nets.has(net))nets.set(net,[]);nets.get(net).push(part.ref+'.'+pad);}return [...nets.values()].filter(n=>n.length>1).map(n=>[...new Set(n)].sort().join(' ')).sort();};
 assert.deepEqual(groups(imported),groups(original));
});

// ---- against KiCad -----------------------------------------------------------------
const roots=[process.env.KICAD_ROOT,path.join(process.env.LOCALAPPDATA||'','Programs','KiCad','10.0'),path.join(process.env.LOCALAPPDATA||'','Programs','KiCad','9.0')].filter(Boolean);
const kicad=roots.find(r=>fs.existsSync(path.join(r,'bin','kicad-cli.exe')));
const cli=kicad&&path.join(kicad,'bin','kicad-cli.exe');
const demo=name=>path.join(kicad,'share','kicad','demos',name);
const skip=kicad?false:'KiCad no está instalado';
const work=()=>fs.mkdtempSync(path.join(os.tmpdir(),'circuitlab-pcb-'));
const run=(...args)=>execFileSync(cli,args,{stdio:'pipe'});
const stripped=text=>text.split(/\r?\n/).filter(l=>!/CreationDate|ProjectId|Created by|GenerationSoftware/.test(l)).join('\n');

test('a board rewritten here plots the same Gerbers in KiCad',{skip,timeout:120000},()=>{
 const dir=work(),file=path.join(dir,'a.kicad_pcb'),again=path.join(dir,'b.kicad_pcb');
 fs.copyFileSync(demo('ecc83/ecc83-pp.kicad_pcb'),file);
 fs.writeFileSync(again,writeBoard(readBoard(fs.readFileSync(file,'utf8'))));
 fs.mkdirSync(path.join(dir,'ga'));fs.mkdirSync(path.join(dir,'gb'));
 run('pcb','export','gerbers','--no-protel-ext','-o',path.join(dir,'ga'),file);
 run('pcb','export','gerbers','--no-protel-ext','-o',path.join(dir,'gb'),again);
 const names=fs.readdirSync(path.join(dir,'ga')).filter(n=>n.endsWith('.gbr'));
 assert.ok(names.length>5);
 for(const n of names)assert.equal(stripped(fs.readFileSync(path.join(dir,'gb',n.replace(/^a/,'b')),'utf8')),stripped(fs.readFileSync(path.join(dir,'ga',n),'utf8')),n);
 fs.rmSync(dir,{recursive:true,force:true});
});
test('built-in footprints match the KiCad library pad for pad',{skip},()=>{
 const near=(a,b)=>Math.abs(a-b)<.0011;
 for(const family of footprintFamilies()){
  const [lib,name]=family.id.split(':'),file=path.join(kicad,'share','kicad','footprints',lib+'.pretty',name+'.kicad_mod');
  if(lib==='CircuitLab')continue;
  assert.ok(fs.existsSync(file),family.id);
  const ours=footprintFromText(stringify(buildFootprint(family.id))),theirs=footprintFromText(fs.readFileSync(file,'utf8'));
  const usable=list=>list.filter(p=>p.number!==''||p.type==='np_thru_hole');
  assert.equal(usable(ours.pads).length,usable(theirs.pads).length,family.id);
  for(const p of usable(ours.pads)){
   const q=usable(theirs.pads).find(k=>k.number===p.number&&near(k.x,p.x)&&near(k.y,p.y));
   assert.ok(q,`${family.id} pad ${p.number}`);
   assert.ok(near(q.w,p.w)&&near(q.h,p.h),`${family.id} pad ${p.number}`);
   assert.equal(q.drill?.w||0,p.drill?.w||0,`${family.id} pad ${p.number}`);
  }
 }
});
test('drills and copper match what KiCad plots',{skip,timeout:120000},()=>{
 const dir=work(),file=path.join(dir,'orig.kicad_pcb');
 fs.copyFileSync(demo('ecc83/ecc83-pp.kicad_pcb'),file);
 const board=readBoard(fs.readFileSync(file,'utf8')),ours=fabricationFiles(board,{name:'orig'});
 run('pcb','export','gerbers','--no-protel-ext','--disable-aperture-macros','--no-x2','-o',dir,file);
 run('pcb','export','drill','--format','excellon','--excellon-units','mm','--excellon-separate-th','-o',dir+path.sep,file);
 const theirs=fs.readdirSync(dir).find(n=>/-bottom_cu\.gbr$|-B_Cu\.gbr$/.test(n));
 const a=parseGerber(ours.get('orig-B_Cu.gbr')),b=parseGerber(fs.readFileSync(path.join(dir,theirs),'utf8')),box=bounds(b),d=difference(rasterize(a,box,.1),rasterize(b,box,.1));
 assert.ok((d.onlyA+d.onlyB)/d.both<.005,JSON.stringify(d));
 const holes=parseDrill(fs.readFileSync(path.join(dir,fs.readdirSync(dir).find(n=>n.endsWith('-PTH.drl'))),'utf8')),mine=parseDrill(ours.get('orig-PTH.drl'));
 assert.equal(mine.length,holes.length);
 for(const h of mine)assert.ok(holes.some(t=>Math.abs(t.x-h.x)<.002&&Math.abs(t.y-h.y)<.002&&Math.abs(t.d-h.d)<.002));
 fs.rmSync(dir,{recursive:true,force:true});
});
test('a routed board, schematic and project pass KiCad parity and DRC',{skip,timeout:120000},async()=>{
 const dir=work(),project=loadExample('component-hc138'),board=newBoard(),rules=defaultRules();
 await syncBoard(board,schematicNetlist(project));
 addOutline(board,4);
 const result=autoroute(routingInput(board,rules,{skipPlanes:false}),{budget:30000});
 for(const t of result.tracks)board.tracks.push(makeSegment(board,t));
 for(const v of result.vias)board.tracks.push(makeVia(board,v));
 fs.writeFileSync(path.join(dir,'demo.kicad_pcb'),writeBoard(board));
 fs.writeFileSync(path.join(dir,'demo.kicad_sch'),exportSchematic(project,'demo'));
 fs.writeFileSync(path.join(dir,'demo.kicad_pro'),projectFile('demo',rules));
 const out=path.join(dir,'drc.json');
 run('pcb','drc','--format','json','--units','mm','--schematic-parity','-o',out,path.join(dir,'demo.kicad_pcb'));
 const report=JSON.parse(fs.readFileSync(out,'utf8')),kinds=(report.violations||[]).map(v=>v.type);
 assert.equal(kinds.filter(k=>['clearance','shorting_items','hole_clearance'].includes(k)).length,0);
 assert.equal((report.unconnected_items||[]).length,0);
 assert.deepEqual((report.schematic_parity||[]).map(v=>v.description+' '+(v.items?.[0]?.description||'')).slice(0,8),[]);
 fs.rmSync(dir,{recursive:true,force:true});
});
test('imported schematics have the nets KiCad computes',{skip,timeout:120000},()=>{
 const dir=work();
 for(const file of ['ecc83/ecc83-pp.kicad_sch','complex_hierarchy/complex_hierarchy.kicad_sch','stickhub/StickHub.kicad_sch']){
  const sheets=[],seen=new Set();
  const visit=p=>{const k=path.resolve(p);if(seen.has(k)||!fs.existsSync(k))return;seen.add(k);const text=fs.readFileSync(k,'utf8');sheets.push({name:path.basename(k),text});for(const m of text.matchAll(/\(property "Sheetfile" "([^"]+)"/g))visit(path.join(path.dirname(k),m[1]));};
  visit(demo(file));
  const project=validateProject(importSchematic(sheets,'x')),out=path.join(dir,'n.net');
  run('sch','export','netlist','--format','kicadsexpr','-o',out,demo(file));
  const net=parseSexpr(fs.readFileSync(out,'utf8')),theirs=new Set();
  for(const n of find(net,'nets').slice(1)){const nodes=[...new Set(n.filter(x=>Array.isArray(x)&&x[0]==='node').map(x=>unquote(find(x,'ref')[1]).replace(/[^A-Za-z0-9_]/g,'_')+'.'+unquote(find(x,'pin')[1])))].sort();if(nodes.length>1)theirs.add(nodes.join(' '));}
  const byNet=new Map();
  for(const part of schematicNetlist(project).parts)for(const [pad,name]of Object.entries(part.pads)){if(!name)continue;if(!byNet.has(name))byNet.set(name,new Set());byNet.get(name).add(part.ref+'.'+pad);}
  const ours=[...byNet.values()].filter(n=>n.size>1).map(n=>[...n].sort().join(' '));
  assert.equal(ours.filter(n=>!theirs.has(n)).length,0,file);
  assert.equal([...theirs].filter(n=>!ours.includes(n)).length,0,file);
 }
 fs.rmSync(dir,{recursive:true,force:true});
});
test('every script parses, also those only a window loads',()=>{
 const scripts=['desktop/main.cjs','desktop/preload.cjs','desktop/security.cjs'];
 for(const dir of ['dist','dist/pcb'])for(const name of fs.readdirSync(dir))if(name.endsWith('.mjs'))scripts.push(path.join(dir,name));
 for(const file of scripts)execFileSync(process.execPath,['--check',file],{stdio:'pipe'});
});
test('the frame has commands on top and tools on the left',()=>{
 const html=fs.readFileSync('dist/index.html','utf8'),main=html.slice(html.indexOf('<main'),html.indexOf('</main>'));
 assert.ok(html.indexOf('<div class="toolbar">')<html.indexOf('<div class="workbench'));
 assert.ok(!main.includes('class="toolbar"'));
 const rail=html.slice(html.indexOf('<nav class="tool-rail"'),html.indexOf('</nav>',html.indexOf('<nav class="tool-rail"')));
 for(const tool of ['select','wire','measure','pan'])assert.match(rail,new RegExp(`data-tool="${tool}"`));
 for(const id of ['undo-btn','redo-btn','copy-btn','rotate-btn','grid-btn','zoom-in','library-toggle','properties-toggle'])assert.equal(html.split(`id="${id}"`).length,2,id);
 assert.match(html,/href="\.\/shell\.css"/);
 assert.match(fs.readFileSync('dist/sw.js','utf8'),/\.\/shell\.css/);
});
test('the palette keeps readable contrast',()=>{
 const css=fs.readFileSync('dist/shell.css','utf8');
 const block=name=>{const at=css.indexOf(name),open=css.indexOf('{',at);return css.slice(open,css.indexOf('\n}',open));};
 const token=(text,name)=>new RegExp(`--${name}:(#[0-9a-f]{6})`).exec(text)?.[1];
 const lum=hex=>{const c=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];};
 const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
 for(const theme of [block(':root{'),block(':root[data-theme=dark]{')]){
  for(const [ink,paper,need]of [['ui-ink','ui-surface',7],['ui-ink','ui-panel',7],['ui-sub','ui-surface',4.5],['ui-sub','ui-frame',4.5],['ui-muted','ui-surface',4.5],['ui-on-accent','ui-accent',4.5],['ui-accent','ui-surface',4.5],['ui-chrome-text','ui-chrome',7],['ui-chrome-muted','ui-chrome',4.5]])assert.ok(ratio(token(theme,ink),token(theme,paper))>=need,`${ink} sobre ${paper}`);
 }
});
test('a KiCad 10 board stays in its own format after edits',{skip,timeout:60000},async()=>{
 const dir=work(),file=path.join(dir,'a.kicad_pcb');
 fs.copyFileSync(demo('ecc83/ecc83-pp.kicad_pcb'),file);
 run('pcb','upgrade','--force',file);
 const board=readBoard(fs.readFileSync(file,'utf8'));
 assert.equal(board.named,true);
 const net=board.nets.find(Boolean);
 board.tracks.push(makeSegment(board,{a:{x:140,y:60},b:{x:145,y:60},width:.3,layer:'F.Cu',net}));
 board.tracks.push(makeVia(board,{x:145,y:60,size:.8,drill:.4,net}));
 board.zones.push(makeZone(board,{net,layers:['F.Cu'],outline:rect(150,60,4,4)}));
 const text=writeBoard(board);
 assert.doesNotMatch(text,/\(net \d+ "/);
 fs.writeFileSync(file,text);
 const out=path.join(dir,'d.json');
 run('pcb','drc','--format','json','-o',out,file);
 assert.ok(JSON.parse(fs.readFileSync(out,'utf8')).violations);
 const again=readBoard(text);
 assert.equal(again.tracks.at(-1).net,net);
 assert.equal(again.zones.at(-1).net,net);
 fs.rmSync(dir,{recursive:true,force:true});
});
test('padRings outlines match the sizes they were given',()=>{
 const fp=instantiate('Package_SO:SOIC-8_3.9x4.9mm_P1.27mm',{ref:'U1'});
 const rings=padRings(fp.pads[0]);
 close(Math.abs(ringArea(rings[0])),1.95*.6,.06);
 assert.ok(shapeDistance({pts:[{x:0,y:0}],r:1},{pts:[{x:3,y:0}],r:1})===1);
});
