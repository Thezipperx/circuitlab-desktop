// A board of KiCad: its copper, what it resists, the wires that take its measures, and the field of its currents.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {readCopper,validateCopper,padShapes,fromPolygon} from '../dist/kicad/board.mjs';
import {BoardTracks,ResistiveNet,sheetOf} from '../dist/kicad/tracks.mjs';
import {wiresFromBoard,terminalPads} from '../dist/kicad/board-wires.mjs';
import {BoardField,boardLinks} from '../dist/kicad/board-field.mjs';
import {answer,fineRun} from '../dist/board-worker.mjs';
import {BoardLink,BoardSession,boardNotes} from '../dist/board-link.mjs';
import {BoardPanel} from '../dist/board-panel.mjs';
import {importSchematic} from '../dist/kicad/schematic.mjs';
import {makeComponent,pins} from '../dist/catalog.mjs';
import {loadExample} from '../dist/examples.mjs';
import {StoredBoard} from '../dist/stored-board.mjs';
import {KicadImport} from '../dist/kicad/open.mjs';
import {validateProject} from '../dist/project.mjs';
import {simulate,topology} from '../dist/engine.mjs';
import {unpackResult,flowOf} from '../dist/packed-series.mjs';
import {withCables,idealWires,cableModel,cableLabels,trackLimit,MOST_CURRENT,TRACK} from '../dist/cables.mjs';
import {editCable} from '../dist/cable-ui.mjs';
import {radiated,strength,fieldAt,component,VACUUM} from '../dist/emission.mjs';
import {boardText,buckBoard} from './board-fixture.mjs';
import {demos} from './kicad-fixture.mjs';

const near=(a,b,part,what='')=>assert.ok(Math.abs(a-b)<=part*Math.abs(b)+1e-15,`${what} ${a} en vez de ${b}`),RHO=1.75e-8,SHEET=RHO/35e-6,pad=(b,ref,n='1')=>b.pads.findIndex(p=>p.ref===ref&&p.number===n);
const between=(b,...who)=>{const all=new BoardTracks(b),list=who.map(w=>pad(b,...w.split('.'))),{pads,network}=all.net(b.pads[list[0]].net);return network.between(list.map(i=>pads.get(i)));};
const dot=(ref,x,y,net,more)=>[ref,x,y,0,[['1',0,0,1,1,net,more]]],app={semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'op',faults:false};

test('el cobre de una placa se lee igual con los nombres de red de KiCad 10 y con los números de antes',()=>{
 const read=names=>readCopper(buckBoard({names}).text,'buck'),a=read(false),b=read(true);assert.equal(a.tracks.length,12);assert.equal(a.vias.length,4);assert.equal(a.pads.length,14);assert.equal(a.zones.length,1);
 for(const c of [a,b]){assert.deepEqual(c.layers.map(l=>l.name),['F.Cu','B.Cu']);near(c.layers[1].depth-c.layers[0].depth,1.545,.01);assert.equal(c.outline.length,4);}
 assert.deepEqual(a.pads.map(p=>[p.ref,p.number,p.x,p.y,a.nets[p.net]]),b.pads.map(p=>[p.ref,p.number,p.x,p.y,b.nets[p.net]]));
 // A part turned 90 degrees: its first pad, 2.5 mm to the left, goes below; y grows downwards.
 const j=a.pads[pad(a,'J1')];assert.deepEqual([j.x,j.y],[4,22.5]);assert.deepEqual(validateCopper(JSON.parse(JSON.stringify(a))),a);
 for(const [text,said]of [['(kicad_sch (version 1))',/no es una placa/],['(kicad_pcb (version 1) (net 0 ""',/incompleto/],['(kicad_pcb (version 1))',/no tiene capas/]])assert.throws(()=>readCopper(text),said);
 for(const bad of [{...a,tracks:[[0,0,1,1,.2,9,0]]},{...a,nets:[1]},{...a,zones:[{net:0,layer:0,area:1,pads:[99],vias:[],tracks:[],points:[[0,0],[1,0],[1,1]]}]},{version:2},null])assert.throws(()=>validateCopper(bad),/placa guardada/);
});
test('los arcos, los pads con forma propia y el paréntesis que faltaba en KiCad 8 también se leen',()=>{
 const own='(footprint "x" (layer "F.Cu") (at 20 10 90) (property "Reference" "U1") (pad "1" smd custom (at 0 0 90) (size 0.2 0.2) (layers "F.Cu") (net 1 "A") (teardrops (best_length_ratio 0.5) (curved_edges no)filter_ratio 0.9)) (primitives (gr_poly (pts (xy 0 -0.5) (xy 3 -0.5) (xy 3 0.5) (xy 0 0.5)) (width 0)))))'.replace('(at 20 10 90)','(at 20 18 90)'),b=readCopper(boardText({parts:[dot('A1',10,10,'A')],tracks:[[10,10,12,10,.5,'F.Cu','A']],extra:'(arc (start 12 10) (mid 13.4142 10.5858) (end 14 12) (width 0.5) (layer "F.Cu") (net 1)) (segment (start 14 12) (end 14 16) (width 0.5) (layer "F.Cu") (net 1)) (segment (start 14 16) (end 20 16) (width 0.5) (layer "F.Cu") (net 1)) '+own}));
 // The pad is a square of 0.2 mm with a tongue of 3 mm that goes up to where the track ends.
 const p=b.pads[pad(b,'U1')],shapes=padShapes(p);assert.equal(shapes.length,2);assert.equal(fromPolygon(20,16,shapes[1]),0);assert.ok(fromPolygon(23,18,shapes[1])>2);
 const arc=Math.PI/2*2,want=RHO*(2+arc+4+6)*1e3/(.5*.035);near(between(b,'A1','U1')[0][1],want,.02);
});
test('la resistencia entre pads es la de su cobre: en serie, en paralelo, por una vía y con una pista que termina en otra',()=>{
 const R=(l,w=1)=>RHO*l*1e3/(w*.035),line=boardText({parts:[dot('A',10,10,'N'),dot('B',40,10,'N')],tracks:[[10,10,30,10,1,'F.Cu','N'],[30,10,40,10,.25,'F.Cu','N']]});near(between(readCopper(line),'A','B')[0][1],R(20)+R(10,.25),1e-6);
 const both=boardText({parts:[dot('A',10,10,'N'),dot('B',40,10,'N')],tracks:[[10,10,40,10,1,'F.Cu','N'],[10,10,10,20,1,'F.Cu','N'],[10,20,40,20,1,'F.Cu','N'],[40,20,40,10,1,'F.Cu','N']]});near(between(readCopper(both),'A','B')[0][1],1/(1/R(30)+1/R(50)),1e-6);
 const via=boardText({parts:[dot('A',10,10,'N'),dot('B',40,10,'N','thru_hole circle')],tracks:[[10,10,25,10,1,'F.Cu','N'],[25,10,40,10,1,'B.Cu','N']],vias:[[25,10,.8,.4,'N']]});near(between(readCopper(via),'A','B')[0][1],R(30)+RHO*1.545e3/(Math.PI*.4*.02),1e-3);
 const tee=boardText({parts:[dot('A',10,10,'N'),dot('B',40,10,'N'),dot('C',20,30,'N')],tracks:[[10,10,40,10,1,'F.Cu','N'],[20,30,20,10.2,1,'F.Cu','N']]}),T=between(readCopper(tee),'A','B','C');near(T[0][1],R(30),1e-6);near(T[0][2],R(10)+R(19.8),.01);near(T[1][2],R(20)+R(19.8),.01);
 const apart=boardText({parts:[dot('A',10,10,'N'),dot('B',40,10,'N')],tracks:[[10,10,30,10,1,'F.Cu','N']]});assert.equal(between(readCopper(apart),'A','B')[0][1],Infinity);
});
test('un plano da la resistencia de la suma de imágenes, y una tira con un cuello, la de sus cuadros',()=>{
 const W=100,H=80,spots=[[20,20],[70,30],[50,65],[15,60]],b=readCopper(boardText({size:[W,H],parts:spots.map(([x,y],i)=>['P'+i,x,y,0,[['1',0,0,1,1,'G','smd circle']]]),zones:[['F.Cu','G',[[0,0],[W,0],[W,H],[0,H]]]]})),R=between(b,'P0','P1','P2','P3'),r=.5;
 const exact=(p,q)=>{const phi=(x,y)=>{let s=0;for(let m=-20;m<=20;m++)for(let k=-20;k<=20;k++)for(const sx of [1,-1])for(const sy of [1,-1])s-=Math.log(Math.hypot(x-sx*p[0]-2*m*W,y-sy*p[1]-2*k*H))-Math.log(Math.hypot(x-sx*q[0]-2*m*W,y-sy*q[1]-2*k*H));return s*SHEET/(2*Math.PI);};return phi(p[0]+r,p[1])-phi(q[0]+r,q[1]);};
 for(let i=0;i<4;i++)for(let j=0;j<i;j++)near(R[i][j],exact(spots[i],spots[j]),.06,`${i}–${j}`);
 const neck=readCopper(boardText({parts:[['A',.5,1,0,[['1',0,0,1,2,'G']]],['B',39.5,1,0,[['1',0,0,1,2,'G']]]],zones:[['F.Cu','G',[[0,0],[18,0],[18,.8],[22,.8],[22,0],[40,0],[40,2],[22,2],[22,1.2],[18,1.2],[18,2],[0,2]]]]}));near(between(neck,'A','B')[0][1],SHEET*(17+10+.9),.05);
 const {cells,links}=sheetOf({points:[[0,0],[10,0],[10,10],[0,10]],area:100});assert.ok(cells.length>300&&links.length>cells.length);
});
test('una red de resistencias se resuelve como manda Kirchhoff',()=>{
 // A bridge: 1 and 2 on one side, 3 and 4 on the other, 5 across.
 const n=new ResistiveNet(5,[{a:0,b:1,resistance:1},{a:0,b:2,resistance:2},{a:1,b:3,resistance:3},{a:2,b:3,resistance:4},{a:1,b:2,resistance:5}]);near(n.between([0,3])[0][1],2.394366,1e-6);assert.equal(n.clusters,2);const v=n.solve([1,0,0,-1,0]),f=n.flows(v);near(f[0]+f[1],1,1e-9);near(f[2]+f[3],1,1e-9);near(f[0]-f[2]-f[4],0,1e-9);
});
test('los cables toman la medida de sus pistas: exacta entre dos y entre tres pines, y sin cambiar las redes',()=>{
 for(const plane of [true,false]){
  const {project,text}=buckBoard({plane}),board=readCopper(text),{project:p,report}=wiresFromBoard(project,board),pads=terminalPads(project,board);validateProject(p);assert.deepEqual([report.wires,report.nets,report.apart,report.strange,report.missing],[13,3,[],[],[]]);
  // Again over what is already measured: the same.
  const twice=wiresFromBoard(p,board);assert.equal(twice.report.wires,13);twice.project.wires.forEach((w,i)=>{assert.equal(!!w.cable,!!p.wires[i].cable);if(w.cable)near(cableModel(w.cable).resistance,cableModel(p.wires[i].cable).resistance,.02);});
  const same=topology(idealWires(p)).cp;assert.deepEqual(same,topology(project).cp);
  // The resistance of the wires between every two pins of a net, next to that of the board.
  const real=withCables(p),top=topology(p),net=new ResistiveNet(top.nodes.length+1,real.components.filter(c=>c.wire).map(c=>({a:top.cp[c.id][0]+1,b:top.cp[c.id][1]+1,resistance:c.value}))),all=new BoardTracks(board),at=(ref,k)=>{const c=project.components.find(c=>c.ref===ref);return {node:top.cp[c.id][k]+1,pad:pads.get(c.id+':'+k)[0]};};
  for(const list of [[at('S1',3),at('D1',1),at('L1',0)],[at('L1',1),at('C1',0),at('R1',0)]]){const N=all.net(board.pads[list[0].pad].net),B=N.network.between(list.map(t=>N.pads.get(t.pad))),W=net.between(list.map(t=>t.node));for(let i=0;i<3;i++)for(let j=0;j<i;j++)near(W[i][j],B[i][j],.03,`${i}–${j}`);}
  const tracks=p.wires.filter(w=>w.cable);assert.ok(tracks.every(w=>w.cable.kind===TRACK&&w.cable.width>.4&&w.cable.width<60&&w.cable.length>=1e-5));assert.ok(tracks.some(w=>(w.cable.height>0)===plane));
 }
 const {project,text}=buckBoard(),odd=structuredClone(project);odd.components.find(c=>c.ref==='R1').ref='R9';const {report}=wiresFromBoard(odd,readCopper(text));assert.deepEqual(report.missing,['R9']);assert.match(boardNotes(report).join(' '),/No están en la placa: R9/);
});
test('lo más angosto de una pista limita su corriente, y con muchas etiquetas solo se ven las que entran',()=>{
 const cable={kind:TRACK,length:.03,width:1,thickness:.035,section:.035,height:0,fast:0};assert.ok(cableModel({...cable,narrow:.2}).limit<cableModel(cable).limit/3);
 const wires=Array.from({length:20},(_,i)=>({id:'w'+i,cable,points:i%2?[{x:0,y:i*4},{x:400,y:i*4}]:[{x:500+i*30,y:0},{x:500+i*30,y:40}]})),few=cableLabels(wires);assert.ok(few.size>0&&few.size<10&&[...few.keys()].every(k=>Number(k.slice(1))%2));assert.ok(cableLabels(wires,1,'w4').has('w4'));assert.equal(cableLabels(wires.slice(0,12)).size,12);
});
const capture=(p,field,duration=4e-4)=>{const s=unpackResult(simulate(p,{...app,mode:'transient',duration,steps:2000,captureEvents:true,compactCapture:true,packed:true}));field.use({times:Float64Array.from(s.series.map(r=>r.time)),flows:field.links.terminals.map(t=>flowOf(s.series,t.id,t.terminal))});return s;};
test('la corriente de la placa se cierra siempre, y su lazo radia lo que da su área',()=>{
 for(const plane of [true,false]){
  const {project,text}=buckBoard({plane}),f=new BoardField({board:readCopper(text),project});assert.deepEqual(f.links.parts.map(p=>p.ref),['S1','D1','L1','C1','R1']);assert.ok(f.board.pads[f.links.entries.get(f.board.nets.indexOf('VIN'))].ref==='J1');capture(project,f);
  for(const q of [0,5e4,3e7])for(const view of ['far','top'])for(const part of ['re','im']){const w=f.wires(q,{view}),s=[0,0,0];let all=0;for(let i=0;i<w.count;i++){const d=[0,1,2].map(k=>w.geometry[6*i+3+k]-w.geometry[6*i+k]);d.forEach((v,k)=>{s[k]+=v*w[part][i];});all+=Math.hypot(...d)*Math.abs(w[part][i]);}assert.ok(all===0||Math.hypot(...s)<1e-6*all||plane&&q===0,`${plane} ${q} ${view} ${part}: ${Math.hypot(...s)/all}`);}
  if(plane)continue;
  // 1 mA around a loop of 306 mm²: E = 1.316e-14·f²·A·I/r.
  const X=f.links.terminals.map(()=>[0,0]),at=(ref,k)=>f.links.terminals.findIndex(t=>f.links.parts[t.part].ref===ref&&t.terminal===k);for(const [ref,a,b]of [['S1',2,3],['D1',1,0]]){X[at(ref,a)]=[1e-3,0];X[at(ref,b)]=[-1e-3,0];}near(radiated(f.wires(3e7,{view:'far',values:X}),3e7,3).field,1.316e-14*9e14*306e-6*1e-3/3,.15);
 }
});
test('un plano de masa baja lo que radia, y se dice por qué piezas pasa esa corriente',()=>{
 const level=[true,false].map(plane=>{const {project,text}=buckBoard({plane}),board=answer({kind:'read',text,name:''}).board;assert.ok(board.tracks.length);const {terminals}=answer({kind:'links',project}),s=unpackResult(simulate(project,{...app,mode:'transient',duration:1e-3,steps:2000,captureEvents:true,compactCapture:true,packed:true})),r=answer({kind:'capture',times:Float64Array.from(s.series.map(q=>q.time)),flows:terminals.map(t=>flowOf(s.series,t.id,t.terminal))});
  const line=r.lines.find(l=>Math.abs(l.frequency/5e4-1)<.01),who=Object.fromEntries(line.through.map(t=>[t.name,t.current]));near(who.S1,who.conectores,1e-6);near(who.L1,who.C1,.01);assert.equal(r.heat.over.length,0);const top=Math.max(...r.heat.tracks);assert.ok(top>1&&top<1.6,`pista ${top}`);
  const e=answer({kind:'emission',project,options:{...app,initialState:s.state},limit:'fcc',edge:5e-9});assert.ok(e.most>2e8&&e.lines.length>80,`hasta ${e.most}, ${e.lines.length} rayas`);assert.deepEqual(e.worst.through.slice(0,3).map(t=>t.name).sort(),['D1','S1','conectores']);assert.ok(e.worst.over<0,`${e.worst.over} sobre el límite`);
  const near10=answer({kind:'share',x:31,y:17,h:10,frequency:line.frequency});assert.equal(near10.from[0].name,'L1');near(near10.from.reduce((a,b)=>a+b.share,0),1,.02);return e.worst.level;});
 assert.ok(level[0]<level[1]-6,`${level}`);const plan=fineRun([{frequency:1e3,size:3},{frequency:1e5,size:1},{frequency:3e5,size:.3}]);near(plan.duration,1e-5+2/120e3*1,.01);assert.equal(plan.steps,20000);
});
test('una pista angosta con mucha corriente se señala, con su valor eficaz',()=>{
 const text=boardText({parts:[dot('J1',5,10,'A','thru_hole circle'),['R1',30,10,0,[['1',-5,0,1,1,'A'],['2',5,0,1,1,'B']]],dot('J2',55,10,'B','thru_hole circle')],tracks:[[5,10,25,10,.2,'F.Cu','A'],[35,10,55,10,3,'F.Cu','B']]}),board=readCopper(text),p=validateProject({version:1,id:'x',name:'x',wires:[],components:[{id:'r',type:'resistor',ref:'R1',value:1,x:0,y:0,rotation:0,padList:['1','2']}]}),f=new BoardField({board,project:p}),n=2001;
 // 2 A of peak, 50 Hz: 1.414 A effective; a track of 0.2 mm stands 1 A.
 f.use({times:Float64Array.from({length:n},(_,i)=>i*4e-5),flows:[1,-1].map(s=>Float32Array.from({length:n},(_,i)=>s*2*Math.sin(2*Math.PI*50*i*4e-5)))});const {tracks,over}=f.heat();near(tracks[0],Math.SQRT2,2e-3);near(tracks[1],Math.SQRT2,2e-3);assert.deepEqual(over.map(o=>[o.track,o.net]),[[0,'A']]);assert.ok(over[0].limit<1.1);near(f.currents(50).tracks[0],2,5e-3);
 // Beside a long track, the field of a wire with 2 A.
 const h=2,w=f.wires(50,{view:'top'}),B=strength(fieldAt(15e-3,10e-3,-h*1e-3+.0175e-3,w,50))*VACUUM;near(B,2e-7*2/(h*1e-3),.15);
});
test('la placa viaja con el proyecto, sin entrar en su historia, y se abre con el esquema',async()=>{
 const {project,text}=buckBoard(),board=readCopper(text,'buck.kicad_pcb'),p=validateProject({...project,pcb:{copper:board}});assert.equal(p.pcb.copper.tracks.length,12);assert.throws(()=>validateProject({...project,pcb:{copper:{version:1}}}),/placa guardada/);
 const kept={},store={getItem:k=>kept[k]??null,setItem(k,v){kept[k]=v;},removeItem(k){delete kept[k];}},boards=new StoredBoard({storage:store});boards.load(p);assert.equal(p.pcb,undefined);assert.equal(boards.copper(p.id).name,'buck.kicad_pcb');assert.equal(boards.attach(p).pcb.copper.vias.length,4);const other=new StoredBoard({storage:store});other.restore(p);assert.equal(other.copper(p.id).tracks.length,12);
 // The thread, answered from here.
 const worker={postMessage(m){const {id,...asked}=structuredClone(m);queueMicrotask(()=>{try{this.onmessage({data:{id,result:answer(asked)}});}catch(e){this.onmessage({data:{id,error:e.message}});}});},terminate(){this.gone=true;}},link=new BoardLink({createWorker:()=>worker}),r=await link.read({text,name:'b'},project);assert.equal(r.report.wires,13);await assert.rejects(link.ask('map',{}),/Simulá el circuito/);const pending=link.ask('wires',{project});link.close();await assert.rejects(pending,/Se canceló/);assert.ok(worker.gone);
 const said=[];let opened;const k=new KicadImport({toast:t=>said.push(t),log:t=>said.push(t),load:q=>{opened=q;},readBoard:async(file,q)=>{if(file.text==='mala')throw Error('no se entiende');return {board,wires:q.wires,report:{wires:3,nets:2,error:0,apart:[],strange:[],missing:[]}};}}),sheets=[{name:'a.kicad_sch',text:'(kicad_sch (version 20250114) (uuid "u") (paper "A4") (lib_symbols (symbol "Device:R" (symbol "R_1_1" (pin passive line (at 0 3.81 270) (length 1) (name "~") (number "1")) (pin passive line (at 0 -3.81 90) (length 1) (name "~") (number "2"))))) (symbol (lib_id "Device:R") (at 100 100 0) (unit 1) (uuid "r") (property "Reference" "R1" (at 0 0 0)) (property "Value" "1k" (at 0 0 0))))'}];
 await k.importBundle({name:'x',sheets,board:{name:'x.kicad_pcb',text:'buena'}});assert.equal(opened.pcb.copper,board);assert.match(said.join('|'),/3 cables con las medidas de su pista/);await k.importBundle({name:'x',sheets,board:{name:'x.kicad_pcb',text:'mala'}});assert.equal(opened.pcb,undefined);assert.match(said.join('|'),/No se pudo leer la placa x\.kicad_pcb: no se entiende/);
});
test('una pista al lado de un plano que lleva casi toda la corriente no deja sin medidas a la placa',()=>{
 // Two halves of a plane, and a track with 1.1 millionths of the current: its limit comes to more than a cable can have.
 const p=twoParts(),board=readCopper(pairBoard()),pieces=[1e-3,1e-3,5e-4/1.1e-6].map((resistance,i)=>({a:0,b:1,resistance,length:40,width:1,from:0,...(i===2?{track:0}:{})})),network=new ResistiveNet(2,pieces),tracks={net:()=>({pins:new Map(board.pads.map((q,i)=>[i,q.x<25?0:1])),network,pieces}),above:()=>0};
 assert.ok(trackLimit(board.layers[0].thickness)/1.1e-6>MOST_CURRENT);
 const {project,report}=wiresFromBoard(p,board,{tracks});assert.equal(report.wires,1);assert.equal(project.wires[0].cable.limit,MOST_CURRENT);validateProject(project);
});
// With KiCad on this computer, its own boards: every net of a finished one is a single piece of copper, as its rules check says.
for(const [file,missing]of [['ecc83/ecc83-pp',0],['pic_programmer/pic_programmer',0],['interf_u/interf_u',0],['stickhub/StickHub',0],['royalblue54L_feather/RoyalBlue54L-Feather',0],['cm5_minima/CM5_MINIMA_3',0],['multichannel/multichannel_mixer-unrouted',148]]){
 const at=path.join(demos,file+'.kicad_pcb');test('ejemplo de KiCad: '+file,{skip:!fs.existsSync(at)&&'KiCad no está en esta máquina'},()=>{const b=readCopper(fs.readFileSync(at,'utf8')),all=new BoardTracks(b);let count=0;const touched=new Set(b.zones.filter(z=>!z.pads.length&&!z.vias.length&&!z.tracks.length).map(z=>z.net));b.nets.forEach((_,k)=>{if(k){const {network}=all.net(k);if(network.clusters)count+=network.clusters-1-(touched.has(k)?b.zones.filter(z=>z.net===k&&!z.pads.length&&!z.vias.length&&!z.tracks.length).length:0);}});assert.equal(count,missing);});
}
test('un asistente ve la placa, le toma las medidas, y mide el campo y la emisión',async()=>{
 const {editor}=await import('./assistant-fixture.mjs'),{BoardSession}=await import('../dist/board-link.mjs'),{project,text}=buckBoard();let copper=null,result=null;
 const worker={postMessage(m){const {id,...asked}=structuredClone(m);queueMicrotask(()=>{try{this.onmessage({data:{id,result:answer(asked)}});}catch(e){this.onmessage({data:{id,error:e.message}});}});},terminate(){}},x=editor('divider',state=>({board:Object.assign(new BoardSession({link:new BoardLink({createWorker:()=>worker}),project:()=>state.project,board:()=>copper,result:()=>result,options:()=>({...app,initialState:result?.state||null})}),{put:c=>{copper=c;}})}));
 assert.match(await x.refuse('board.describe'),/no tiene una placa/);await x.run('project.load',{project});const read=await x.run('board.load',{name:'buck.kicad_pcb',text});assert.deepEqual([read.tracks,read.wires],[12,13]);assert.equal(x.state.project.wires.filter(w=>w.cable).length,13);assert.match(await x.refuse('board.field'),/Simulá el circuito/);
 const s=unpackResult(simulate(x.state.project,{...app,mode:'transient',duration:.001,steps:2000,captureEvents:true,compactCapture:true,packed:true}));result=s;
 const d=await x.run('board.describe',{limit:3});assert.deepEqual([d.board,d.layers,d.size,d.overloaded],['buck.kicad_pcb',['F.Cu','B.Cu'],[60,40],0]);assert.equal(d.mostLoaded.length,3);assert.ok(d.mostLoaded[0].current/d.mostLoaded[0].limit>=d.mostLoaded[1].current/d.mostLoaded[1].limit);assert.ok(d.frequencies.some(f=>Math.abs(f.frequency/5e4-1)<.01));
 const top=await x.run('board.field');assert.equal(top.from[0].name,'L1');assert.ok(Math.hypot(top.x-31,top.y-17)<2&&top.field>1e-4);const away=await x.run('board.field',{x:5,y:35,height:20});assert.ok(away.field<top.field/20);assert.match(await x.refuse('board.field',{x:5}),/x e y/);assert.match(await x.refuse('board.field',{side:'left'}),/top o bottom/);
 // An open core lets more field out than a closed one.
 await x.run('schematic.set',{ref:'L1',values:{shield:1}});const open=await x.run('board.field');near(open.field/top.field,Math.sqrt(.35/.05),.05);await assert.rejects(x.run('schematic.set',{ref:'L1',values:{shield:9}}),/núcleo/);
 const e=await x.run('board.emission',{limit:'cispr3',lines:4});assert.equal(e.lines.length,4);assert.match(e.limit,/CISPR 32/);assert.ok(e.worst.over<0&&e.worst.through.some(t=>t.name==='D1'));assert.match(await x.refuse('board.emission',{limit:'otro'}),/fcc, cispr/);
 const w=await x.run('board.wires',{fast:true});assert.equal(w.wires,13);assert.ok(x.state.project.wires.filter(w=>w.cable).every(w=>w.cable.fast===1));
});
test('el campo es mayor en el mismo lugar con pocos puntos que con muchos',()=>{
 const {project,text}=buckBoard(),f=new BoardField({board:readCopper(text),project}),{terminals}=f.links;const s=simulate(project,{...app,mode:'transient',duration:1e-3,steps:1000,captureEvents:true}),rows=s.series.filter(r=>!r.synthetic);f.use({times:Float64Array.from(rows,r=>r.time),flows:terminals.map(t=>flowOf(rows,t.id,t.terminal))});
 const found=[[24,18],[60,45],[240,180]].map(([nx,ny])=>{const frame=f.frame(),map=f.map({frequency:5e4,nx,ny});let at=0,most=0;for(let i=0;i<nx*ny;i++){const v=strength(map.subarray(i*6,i*6+6));if(v>most){most=v;at=i;}}const near=[(frame.x1-frame.x0)/nx,(frame.y1-frame.y0)/ny],q=f.share({x:frame.x0+near[0]*(at%nx+.5),y:frame.y0+near[1]*(Math.floor(at/nx)+.5),frequency:5e4,near});assert.ok(q.field>=most*VACUUM*.9999);return q;});
 for(const q of found.slice(1)){near(q.field,found[0].field,1e-3);assert.ok(Math.hypot(q.x-found[0].x,q.y-found[0].y)<.1,`${q.x}, ${q.y}`);}
 // A point that somebody chose stays where it is.
 const own=f.share({x:5,y:35,frequency:5e4});assert.deepEqual([own.x,own.y],[5,35]);
});
test('cambiar algo mientras se mide la emisión no la pierde, y Cancelar no la empieza otra vez',async()=>{
 const {BoardPanel}=await import('../dist/board-panel.mjs'),said=[],drawn=[],asked=[];let finish,stop;const series=[1,2,3],known=()=>({capture:{lines:[]},series,emission:null}),session={known:known(),forget(){this.known={};},emission:async({limit,edge})=>{asked.push(limit+' '+edge);await new Promise((done,fail)=>{finish=done;stop=()=>fail(Error('Se canceló.'));});session.known.emission={lines:[1]};}};
 const panel=Object.assign(Object.create(BoardPanel.prototype),{view:'ondas',form:{limit:'fcc',edge:'5n',range:'3',wave:''},turn:0,session,link:{close:()=>stop()},fields(){},message:(text,action='')=>said.push(text+(action?' [botón]':'')),board:()=>({}),revision:()=>1,result:()=>({series}),project:()=>({components:[]}),load:async()=>{if(!session.known.capture)session.known=known();},ondas:async()=>drawn.push('ondas'),spectrum:()=>drawn.push('espectro'),paint(){},empty:{},plotHost:{},stage:{},facts:{}}),turn=()=>new Promise(r=>setTimeout(r,1));
 void panel.show();await turn();assert.deepEqual(said,['Midiendo la emisión…']);panel.form.range='10';void panel.show();await turn();assert.equal(said.at(-1),'Midiendo la emisión…');assert.equal(asked.length,1);finish();await turn();assert.deepEqual(drawn,['ondas']);
 // Another limit in the middle: what is shown at the end is of that one.
 session.known=known();void panel.show();await turn();panel.form.limit='cispr3';session.known.emission=null;void panel.show();await turn();finish();await turn();assert.deepEqual(asked.slice(1),['fcc 5e-9','cispr3 5e-9']);finish();await turn();assert.equal(drawn.length,2);
 session.known=known();void panel.show();await turn();const before=asked.length;panel.cancel();await turn();assert.equal(panel.running,false);assert.equal(said.at(-1),'Medí la emisión para ver las ondas. [botón]');await panel.show();assert.equal(asked.length,before);void panel.measure();await turn();assert.equal(asked.length,before+1);finish();await turn();assert.equal(drawn.length,3);
});

// ---- Two resistors with an ideal wire from one to the other, and the board where a track of 40 mm joins them ----
const twoParts=()=>{const [a,b]=[['R1',100],['R2',300]].map(([ref,x])=>({...makeComponent('resistor',x,100,[]),id:ref,ref,value:100,padList:['1','2'],rotation:0})),A=pins(a)[1],B=pins(b)[0];return validateProject({version:1,id:'dos',name:'Dos',components:[a,b],wires:[{id:'w',points:[{x:A.x,y:A.y},{x:B.x,y:B.y}]}]});};
const pairBoard=(more={})=>boardText({parts:[['R1',5,10,0,[['2',0,0,1,1,'N']]],['R2',45,10,0,[['1',0,0,1,1,'N']]]],tracks:[[5,10,45,10,.5,'F.Cu','N']],...more});
/** The thread, answered from here one turn later. */
const thread=()=>{const w={postMessage(m){const {id,...asked}=structuredClone(m);queueMicrotask(()=>{let data;try{data={id,result:structuredClone(answer(asked,()=>{}))};}catch(e){data={id,error:e.message};}w.onmessage({data});});},terminate(){}};return w;};
const steady=(p,b,I)=>{const f=new BoardField({board:b,project:p}),times=Float64Array.from([0,1e-3,2e-3,3e-3]);f.use({times,flows:f.links.terminals.map(t=>Float64Array.from(times,()=>t.id==='R1'?I:-I))});return f;};

test('una lectura que termina cuando ya hay otro circuito no toca a ninguno (issue 41)',async()=>{
 let project=twoParts(),opened=1;const boards=new StoredBoard({storage:{getItem:()=>null,setItem(){},removeItem(){}}}),link=new BoardLink({createWorker:thread}),read=link.read.bind(link),said=[];let release;
 link.read=async(...a)=>{const r=await read(...a);await new Promise(done=>{release=done;});return r;};const session=new BoardSession({link,project:()=>project,board:()=>boards.copper(project.id),place:()=>opened,result:()=>null,options:()=>({})});
 const panel=Object.assign(Object.create(BoardPanel.prototype),{link,session,project:()=>project,board:session.board,put:copper=>boards.put(project.id,{copper}),apply:wires=>{project={...project,wires};},choose:async()=>({name:'a.kicad_pcb',text:pairBoard()}),notify:t=>said.push(t),log:t=>said.push(t),message(){},show(){}}),waiting=async()=>{while(!release)await new Promise(r=>setTimeout(r,1));};
 let picking=panel.pick();await waiting();project={version:1,id:'otro',name:'Vacío',components:[],wires:[]};opened=2;release();await picking;assert.deepEqual(project.wires,[]);assert.equal(boards.copper('otro'),null);assert.equal(boards.copper('dos'),null);assert.match(said.join(' '),/Se abrió otro circuito/);
 // A copy of the same circuit, with the same identifier, is another one too.
 project=twoParts();release=null;picking=panel.pick();await waiting();project=twoParts();opened=3;release();await picking;assert.equal(project.wires[0].cable,undefined);assert.equal(boards.copper('dos'),null);
 // What is drawn in the meantime stays, and gets its measures as it is now.
 release=null;said.length=0;picking=panel.pick();await waiting();const [w]=project.wires;project={...project,wires:[{id:'w2',points:[w.points[0],{x:w.points[0].x,y:180},{x:w.points[1].x,y:180},w.points[1]]}]};release();await picking;assert.equal(project.wires.length,1);assert.equal(project.wires[0].id,'w2');near(cableModel(project.wires[0].cable).resistance,.04,1e-3);assert.equal(boards.copper('dos').name,'a.kicad_pcb');assert.match(said.join(' '),/Placa leída: un cable/);
});
test('mientras se lee otra placa, lo que se pregunta de la anterior va con ella',async()=>{
 const link=new BoardLink({createWorker:thread}),a=(await link.read({text:pairBoard(),name:'a'})).board,project=twoParts(),reading=link.read({text:pairBoard({tracks:[]}),name:'b'}),asked=link.ask('wires',{project},{board:a}),[{board:b},{report}]=await Promise.all([reading,asked]);assert.equal(b.tracks.length,0);assert.equal(report.wires,1,'las medidas son de la primera');
 assert.equal((await link.ask('wires',{project},{board:b})).report.wires,0);assert.equal((await link.ask('wires',{project},{board:a})).report.wires,1);
});
test('un cable deja de tener la medida de una pista que ya no está (issue 43)',()=>{
 const p=twoParts(),first=wiresFromBoard(p,readCopper(pairBoard())),none=readCopper(pairBoard({tracks:[]})),again=wiresFromBoard(first.project,none);near(cableModel(first.project.wires[0].cable).resistance,.04,1e-6);assert.equal(again.project.wires[0].cable,undefined);assert.equal(again.report.cleared,1);assert.deepEqual(again.report.apart,['R1.2 con R2.1']);assert.match(boardNotes(again.report).join('\n'),/^Ningún cable tomó medidas: en la placa no hay pistas entre sus pines[^]*Un cable volvió a ser ideal/);assert.deepEqual(again.project.wires,wiresFromBoard(p,none).project.wires);
 // Also when its parts are not on the new board at all.
 assert.equal(wiresFromBoard(first.project,readCopper(pairBoard({parts:[['X1',5,10,0,[['1',0,0,1,1,'N']]]],tracks:[]}))).project.wires[0].cable,undefined);
 // What a person wrote stays, and it is said. That is also how the projects of 0.35.0 come.
 const {board,...own}=first.project.wires[0].cable;assert.equal(board,1);const mine={...first.project,wires:[{...first.project.wires[0],cable:own}]},kept=wiresFromBoard(mine,none);assert.deepEqual(kept.project.wires[0].cable,own);assert.deepEqual(kept.report.kept,[1]);assert.match(boardNotes(kept.report).join('\n'),/El cable 1 sigue con la medida de pista que tenía/);
 const {cable}=first.project.wires[0];assert.equal(editCable(cable,'width','20 mil').board,undefined);assert.equal(editCable(cable,'fast',true).board,1);assert.equal(validateProject(JSON.parse(JSON.stringify(first.project))).wires[0].cable.board,1,'el archivo lo guarda');
});
test('una placa o un esquema cortados se rechazan en cualquier lugar (issue 44)',()=>{
 const sheet='(kicad_sch (version 20250114) (uuid "u") (paper "A4") (lib_symbols (symbol "Device:R" (symbol "R_1_1" (pin passive line (at 0 3.81 270) (length 1) (name "~") (number "1")) (pin passive line (at 0 -3.81 90) (length 1) (name "~") (number "2"))))) (symbol (lib_id "Device:R") (at 100 100 0) (unit 1) (uuid "r") (property "Reference" "R1" (at 0 0 0)) (property "Value" "1k" (at 0 0 0))) (junction (at 1 1)))';
 for(const [text,read]of [[pairBoard(),t=>readCopper(t)],[sheet,t=>importSchematic([{name:'a.kicad_sch',text:t}],'a')]]){
  read(text);read(text+'\n');let depth=0,cuts=0;for(let i=0;i<text.length;i++){if(text[i]==='(')depth++;else if(text[i]===')'&&--depth===1){cuts++;assert.throws(()=>read(text.slice(0,i+1)),/incompleto/,`cortado en ${i}`);}}assert.ok(cuts>=5);
 }
});
test('la placa que había sigue en su lugar si la nueva está cortada (issue 44)',async()=>{
 const {editor}=await import('./assistant-fixture.mjs');let copper=null;const x=editor(null,state=>{state.project=twoParts();return {board:Object.assign(new BoardSession({link:new BoardLink({createWorker:thread}),project:()=>state.project,board:()=>copper,result:()=>null,options:()=>({})}),{put:c=>{copper=c;}})};}),text=pairBoard();
 await x.run('board.load',{name:'a.kicad_pcb',text});const before=JSON.stringify(x.state.project.wires);assert.match(await x.refuse('board.load',{name:'b.kicad_pcb',text:text.slice(0,text.indexOf('(segment'))}),/incompleto/);assert.equal(copper.name,'a.kicad_pcb');assert.equal(copper.tracks.length,1);assert.equal(JSON.stringify(x.state.project.wires),before);assert.equal((await x.run('board.wires')).wires,1);
});
test('el cobre que se toca por el borde está unido (issue 45)',()=>{
 const square=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]],join=(a,b,more)=>between(readCopper(boardText({parts:[dot('A',...a,'N'),dot('B',...b,'N',more.through&&'thru_hole circle')],...more})),'A.1','B.1')[0][1];
 const track=edge=>join([5,10],[30,18],{tracks:[[5,10,20,10,1,'F.Cu','N']],zones:[['F.Cu','N',[[15,edge],[45,edge],[45,25],[15,25]]]]});near(track(10.1),track(10),1e-4);assert.equal(track(10.51),Infinity);
 // Along the middle of a long side, with no corner nearby: a track, one that only passes by, and a via.
 const zones=[['F.Cu','N',square(10,10,40,10)]];assert.ok(join([12,15],[45,25],{zones,tracks:[[45,25,30,25,.5,'F.Cu','N'],[30,25,30,20.2,.5,'F.Cu','N']]})<.05);assert.ok(join([12,15],[8,20.2],{zones,tracks:[[8,20.2,52,20.2,.5,'F.Cu','N']]})<.05);assert.equal(join([12,15],[8,20.35],{zones,tracks:[[8,20.35,52,20.35,.5,'F.Cu','N']]}),Infinity);
 assert.ok(join([12,15],[30,30],{zones,through:true,vias:[[30,20.3,.8,.4,'N']],tracks:[[30,20.3,30,30,.3,'B.Cu','N']]})<.05);
 // Two zones that cross without a corner of one inside of the other.
 assert.ok(join([6,20],[25,36],{zones:[['F.Cu','N',square(5,18,40,4)],['F.Cu','N',square(23,5,4,33)]]})<.02);
});
test('los pads de un mismo pin son una sola pieza, en cualquier orden (issue 46)',()=>{
 const board=swap=>{const list=[['2',0,0,1,1,'N'],['2',0,10,1,1,'N']];return readCopper(boardText({parts:[['R1',5,10,0,swap?list.reverse():list],['R2',45,10,0,[['1',0,0,1,1,'N']]]],tracks:[[5,10,45,10,.5,'F.Cu','N'],[5,10,5,20,.1,'F.Cu','N']]}));},p=twoParts(),seen=[false,true].map(swap=>{const b=board(swap),{cable}=wiresFromBoard(p,b).project.wires[0],f=steady(p,b,1),h=f.heat();return {cable,limit:cableModel(cable).limit,tracks:[...h.tracks],over:h.over.length,field:f.share({x:25,y:10,h:2}).field};});
 assert.deepEqual(seen[0].cable,seen[1].cable);near(cableModel(seen[0].cable).resistance,.04,1e-3);for(const s of seen){near(s.tracks[0],1,1e-4);assert.ok(s.tracks[1]<1e-4);assert.equal(s.over,0);}near(seen[0].field,seen[1].field,1e-9);
 // A pin that joins two tracks is the way from one to the other: nothing is apart, and its current goes in by both of its pads.
 const bridge=readCopper(boardText({parts:[['R1',25,20,0,[['2',-10,0,1,1,'N'],['2',10,0,1,1,'N'],['1',0,8,1,1,'M']]],['R2',5,20,0,[['1',0,0,1,1,'N'],['2',0,8,1,1,'M']]],dot('J1',55,20,'N','thru_hole circle'),dot('J2',55,28,'M','thru_hole circle')],tracks:[[5,20,15,20,.5,'F.Cu','N'],[35,20,55,20,.5,'F.Cu','N'],[5,28,25,28,.5,'F.Cu','M'],[25,28,55,28,.5,'F.Cu','M']]})),q=wiresFromBoard(p,bridge);assert.deepEqual(q.report.apart,[]);near(cableModel(q.project.wires[0].cable).resistance,.01,1e-2);
 // What goes around on the board closes, also inside of the parts.
 const f=new BoardField({board:bridge,project:p}),X=f.links.terminals.map(t=>[(t.id==='R1'?.3:.7)*(t.terminal===(t.id==='R1'?1:0)?1:-1),0]);for(const view of ['far','top']){const w=f.wires(3e7,{view,values:X}),sum=[0,0,0];let all=0;for(let i=0;i<w.count;i++){const d=[0,1,2].map(k=>w.geometry[6*i+3+k]-w.geometry[6*i+k]);d.forEach((v,k)=>{sum[k]+=v*w.re[i];});all+=Math.hypot(...d)*Math.abs(w.re[i]);}assert.ok(Math.hypot(...sum)<1e-6*all,`${view}: ${Math.hypot(...sum)/all}`);}
});
test('el límite de un cable es el de su pista, en la capa en la que está (issue 47)',()=>{
 const text=(layer,more={})=>boardText({parts:[['R1',5,10,0,[['2',0,0,1.5,1.5,'N','thru_hole circle']]],['R2',45,10,0,[['1',0,0,1.5,1.5,'N','thru_hole circle']]]],tracks:[[5,10,45,10,.5,layer,'N']],...more}).replace('(layer "B.Cu" (type "copper") (thickness 0.035))','(layer "B.Cu" (type "copper") (thickness 0.07))'),p=twoParts();
 for(const [layer,thick]of [['F.Cu',.035],['B.Cu',.07]]){const b=readCopper(text(layer)),{cable}=wiresFromBoard(p,b).project.wires[0];assert.deepEqual([cable.width,cable.thickness,cable.narrow],[.5,thick,undefined]);near(cableModel(cable).limit,trackLimit(.5*thick),1e-9);near(cableModel(cable).resistance,1.75e-8*.04/(.5e-3*thick*1e-3),1e-6);const I=trackLimit(.5*thick);assert.equal(steady(p,b,I*.99).heat().over.length,0);assert.equal(steady(p,b,I*1.01).heat().over.length,1);}
 // On two layers, the smallest section is the one that limits, whatever its width.
 const b=readCopper(text('F.Cu',{tracks:[[5,10,25,10,.5,'F.Cu','N'],[25,10,45,10,.4,'B.Cu','N']],vias:[[25,10,2,1.5,'N']]})),m=cableModel(wiresFromBoard(p,b).project.wires[0].cable);near(m.limit,trackLimit(.5*.035),1e-3);
});
test('una corriente que no cambia no tiene componentes a ninguna frecuencia (issue 48)',async()=>{
 const t=Float64Array.from({length:501},(_,i)=>i*1e-6),flat=t.map(()=>5e-3);for(const f of [1,700,1e3,2e3,3333,4e3,1e6])assert.deepEqual(component(t,flat,f,0,5e-4),[0,0]);near(component(t,flat,0,0,5e-4)[0],5e-3,1e-12);
 // Over a large mean, a small wave is what it is.
 near(Math.hypot(...component(t,t.map(x=>5+1e-3*Math.cos(2*Math.PI*1e4*x)),1e4,0,5e-4)),1e-3,1e-3);
 const {editor}=await import('./assistant-fixture.mjs');let copper=null,result=null;const x=editor(null,state=>{const p=loadExample('divider');for(const c of p.components)if(c.type==='resistor')c.padList=['1','2'];state.project=validateProject(p);return {result:()=>result,board:Object.assign(new BoardSession({link:new BoardLink({createWorker:thread}),project:()=>state.project,board:()=>copper,result:()=>result,options:()=>({})}),{put:c=>{copper=c;}})};});
 await x.run('board.load',{name:'d.kicad_pcb',text:pairBoard()});result=simulate(x.state.project,{mode:'transient',duration:.001,steps:1000,initialConditions:'op',captureEvents:true});assert.deepEqual((await x.run('board.describe')).frequencies,[]);const at=frequency=>x.run('board.field',{x:25,y:10,height:1,frequency});
 near((await at(0)).field,9.93751e-7,1e-4);for(const f of [1e3,2e3,4e3]){const r=await at(f);assert.equal(r.field,0);assert.deepEqual(r.from,[]);assert.equal(/no alcanzan para separar/.test(r.note||''),f<4e3,`${f} Hz`);}
});
test('la emisión se guarda como una tabla con su nombre',()=>{
 const saved=[],panel=Object.assign(Object.create(BoardPanel.prototype),{session:{known:{emission:{lines:[{frequency:3e7,level:21.5}]}}},download:(...a)=>saved.push(a),notify(){}});panel.save();const [[text,name,type]]=saved;assert.deepEqual([name,type],['emision.csv','text/csv']);assert.match(text,/30000000,.*,21\.5/);
});
test('una placa que se cambia mientras se mide se mide otra vez (issue 91)',async()=>{
 const text=w=>boardText({parts:[['R1',5,10,0,[['2',0,0,1,1,'N']]],['R2',45,10,0,[['1',0,0,1,1,'N']]]],tracks:[[5,10,45,10,w,'F.Cu','N']]}),project=validateProject({...loadExample('divider'),components:loadExample('divider').components.map(c=>c.type==='resistor'?{...c,padList:['1','2']}:c)});
 // Every answer comes a while later, in the order of the questions.
 const createWorker=()=>({postMessage(m){const {id,...asked}=structuredClone(m);setTimeout(()=>{let data;try{data={id,result:structuredClone(answer(asked,()=>{}))};}catch(e){data={id,error:e.message};}this.onmessage({data});},2);},terminate(){}});
 let copper=null,here=project;const session=new BoardSession({link:new BoardLink({createWorker}),project:()=>here,board:()=>copper,result:()=>null,options:()=>({})}),load=async width=>{const {board,wires}=await session.take({name:`${width}.kicad_pcb`,text:text(width)});copper=board;here={...here,wires};},measure=async()=>{const {wires}=await session.take();here={...here,wires};},width=()=>here.wires.filter(w=>w.cable).map(w=>w.cable.width);
 await load(.5);assert.deepEqual(width(),[.5]);await Promise.all([load(1),measure()]);assert.equal(copper.name,'1.kicad_pcb');assert.deepEqual(width(),[1]);await Promise.all([measure(),load(2)]);assert.deepEqual(width(),[2]);
});
test('una pista que cruza una zona angosta está unida a ella, en cualquier lugar (issue 92)',()=>{
 for(const d of [-.25,-.1,0,.13,.25])near(between(readCopper(boardText({parts:[dot('A1',5,10,'N'),dot('B1',10.25+d,18,'N')],tracks:[[5,10,20,10,.2,'F.Cu','N']],zones:[['F.Cu','N',[[10.15+d,5],[10.35+d,5],[10.35+d,25],[10.15+d,25]]]]})),'A1','B1')[0][1],.0299,.05,`a ${d} mm`);
 // At random, against the distance between the two shapes. What only just touches may be said either way.
 let seed=5;const rnd=(a,b)=>{seed=seed*16807%2147483647;return Number((a+(b-a)*seed/2147483647).toFixed(4));},far=([a,b,c,d],[e,f,g,h])=>{const cross=(p,q,r,s,t,u)=>Math.sign((r-p)*(u-q)-(s-q)*(t-p)),to=(x,y,p,q,r,s)=>{const u=r-p,v=s-q,t=Math.max(0,Math.min(1,((x-p)*u+(y-q)*v)/(u*u+v*v)));return Math.hypot(p+t*u-x,q+t*v-y);};return cross(a,b,c,d,e,f)!==cross(a,b,c,d,g,h)&&cross(e,f,g,h,a,b)!==cross(e,f,g,h,c,d)?0:Math.min(to(a,b,e,f,g,h),to(c,d,e,f,g,h),to(e,f,a,b,c,d),to(g,h,a,b,c,d));};let crossed=0;
 for(let k=0;k<300;k++){const w=rnd(.1,.4),a=rnd(0,3.14),L=rnd(2,15),[cx,cy]=[rnd(20,30),rnd(15,25)],[u,v]=[Math.cos(a),Math.sin(a)],strip=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([s,t])=>[cx+s*L/2*u-t*w/2*v,cy+s*L/2*v+t*w/2*u].map(x=>Number(x.toFixed(4)))),track=[rnd(12,38),rnd(8,32),rnd(12,38),rnd(8,32),rnd(.1,.4)],over=track[4]/2-Math.min(...strip.map((p,i)=>far(track,[...p,...strip[(i+1)%4]]))),touched=readCopper(boardText({tracks:[[...track,'F.Cu','N']],zones:[['F.Cu','N',strip]]})).zones[0].tracks.length>0;if(over>.01)crossed++;if(Math.abs(over)>.01)assert.equal(touched,over>0,`${track} y ${JSON.stringify(strip)}`);}
 assert.ok(crossed>40,String(crossed));
});
test('el campo no depende del orden de los pads en el archivo (issue 93)',()=>{
 const field=(order,ends)=>{const pads=[['1',0,0,1,1,'N'],['1',0,5,1,1,'N','smd rect_B'],['2',10,0,1,1,'M']],connector=[['1',0,0,1,1,'N'],['2',10,0,1,1,'M'],['3',14,3,1,1,'N']],text=boardText({parts:[['R1',5,10,0,order.map(i=>pads[i])],['J1',5,30,0,ends.map(i=>connector[i])]],tracks:[[5,10,5,30,.5,'F.Cu','N'],[15,10,15,30,.5,'F.Cu','M']]}).replace(/smd rect_B([^\n]*)\(layers "F\.Cu" "F\.Paste" "F\.Mask"\)/,'smd rect$1(layers "B.Cu" "B.Paste" "B.Mask")'),project=validateProject({version:1,id:'x',name:'x',components:[{...makeComponent('resistor',100,100,[]),id:'R1',ref:'R1',padList:['1','2'],rotation:0}],wires:[]}),f=new BoardField({board:readCopper(text),project}),times=Float64Array.from([0,1e-3,2e-3,3e-3]);
  f.use({times,flows:f.links.terminals.map(t=>Float64Array.from(times,()=>t.terminal===0?1:-1))});return ['top','bottom'].map(view=>f.share({x:10,y:10,h:1,view}).field);},[top,bottom]=field([0,1,2],[0,1,2]);
 // The body goes on the side where most of its pads are.
 near(top,128.77e-6,1e-3);assert.ok(bottom<top/2);for(const order of [[1,0,2],[2,1,0],[1,2,0]])for(const ends of [[0,1,2],[2,1,0]]){const again=field(order,ends);near(again[0],top,1e-9,`${order} y ${ends}`);near(again[1],bottom,1e-9);}
});
test('un cable admite lo que lleva hasta que se pasa la primera de sus pistas en paralelo (issue 94)',()=>{
 const [a,b]=[['R1',100],['R2',300]].map(([ref,x])=>({...makeComponent('resistor',x,100,[]),id:ref,ref,value:100,padList:['1','2'],rotation:0})),A=pins(a)[1],B=pins(b)[0],project=validateProject({version:1,id:'dos',name:'Dos',components:[a,b],wires:[{id:'w',points:[{x:A.x,y:A.y},{x:B.x,y:B.y}]}]}),hole=(ref,x,n)=>[ref,x,10,0,[[n,0,0,1.5,1.5,'N','thru_hole circle']]];
 const board=(...middles)=>readCopper(boardText({parts:[hole('R1',5,'2'),hole('R2',45,'1')],tracks:middles.flatMap((w,i)=>{const l=['F.Cu','B.Cu'][i];return [[5,10,24,10,.5,l,'N'],[24,10,26,10,w,l,'N'],[26,10,45,10,.5,l,'N']];})})),over=(b,I)=>{const f=new BoardField({board:b,project}),times=Float64Array.from([0,1e-3,2e-3,3e-3]);f.use({times,flows:f.links.terminals.map(t=>Float64Array.from(times,()=>t.id==='R1'?I:-I))});return f.heat().over.length;};
 for(const [middles,limit]of [[[.1,.5],1.3445],[[.1,.1],2*trackLimit(.1*.035)],[[.5,.5],2*trackLimit(.5*.035)],[[.1],trackLimit(.1*.035)]]){const b=board(...middles),{cable}=wiresFromBoard(project,b).project.wires[0],most=cableModel(cable).limit;near(most,limit,2e-3,String(middles));assert.equal(over(b,most*.995),0);assert.ok(over(b,most*1.005)>0);}
 // It goes with the measures that it came from: another length keeps it, and another width is another track.
 const {cable}=wiresFromBoard(project,board(.1,.5)).project.wires[0];assert.equal(cableModel(editCable(cable,'length','5 cm')).limit,cable.limit);assert.equal(editCable(cable,'width','1 mm').limit,undefined);assert.throws(()=>validateProject({...project,wires:[{...project.wires[0],cable:{...cable,limit:-1}}]}),/corriente que admite/);
});
