// 3D models: the geometry kit, the built-in library, and the files KiCad's models come in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {Mesh,MATERIALS,bendPath,triangulate,insetPolygon,roundedRect} from '../dist/pcb/mesh3d.mjs';
import {partModel,buildModel,readPlan,chipCode,hasOwnModel} from '../dist/pcb/parts3d.mjs';
import {readGlb,readVrml,modelEntries,footprintMatrix,placementMatrix,multiply,guessSurface} from '../dist/pcb/models-io.mjs';
import {footprintFamilies,instantiate} from '../dist/pcb/footprints.mjs';
import {readFootprint} from '../dist/pcb/model.mjs';
import {parseSexpr} from '../dist/pcb/sexpr.mjs';

const require=createRequire(import.meta.url);
const {modelCandidates,modelRoots,kicadCommands}=require('../desktop/security.cjs');
const finite=mesh=>[...mesh.position,...mesh.normal].every(Number.isFinite);
const point=(m,x,y,z)=>[m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14]];
const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
const footprint=(id,pads,extra='')=>readFootprint(parseSexpr(`(footprint "${id}" (layer "F.Cu") (at 10 20) ${extra} ${pads})`));

test('una caja con chaflanes queda cerrada y mira hacia afuera',()=>{
 const m=new Mesh().use('epoxy').box(-1,-2,0,1,2,1,.1).finish();
 assert.deepEqual(m.bounds.map(v=>Math.round(v*100)/100),[-1,-2,0,1,2,1]);
 assert.ok(finite(m));
 for(let i=0;i<m.index.length;i+=3){
  const k=m.index[i]*3,[x,y,z]=[m.position[k],m.position[k+1],m.position[k+2]-.5],[a,b,c]=[m.normal[k],m.normal[k+1],m.normal[k+2]];
  assert.ok(x*a+y*b+z*c>-1e-6,'una cara mira hacia adentro');
 }
});
test('un cuerpo torneado y un terminal doblado terminan donde deben',()=>{
 const round=new Mesh().use('tin').cylinder(0,0,0,2,1,{bevel:.1}).finish();
 near(round.bounds[3],1,.01);near(round.bounds[5],2,1e-6);
 const lead=new Mesh().use('tin').strip(bendPath([[0,0,1],[1,0,1],[1,0,0],[2,0,0]],.2),.4,.1).finish();
 assert.ok(finite(lead));
 near(lead.bounds[3],2,1e-6);near(lead.bounds[1],-.2,1e-6);near(lead.bounds[4],.2,1e-6);
});
test('un agujero en una placa deja ver el pozo',()=>{
 const m=new Mesh().use('green').plate(-2,-2,2,2,1,0,0,.5,{depth:.5}).finish();
 assert.ok(m.index.length>30);near(m.bounds[2],.5,1e-6);
 for(let i=0;i<m.position.length;i+=3)if(m.position[i+2]===1)assert.ok(Math.hypot(m.position[i],m.position[i+1])>=.499);
});
test('triangular, achicar y redondear contornos',()=>{
 const l=[[0,0],[2,0],[2,1],[1,1],[1,2],[0,2]];
 assert.equal(triangulate(l).length,4);
 assert.deepEqual(insetPolygon([[0,0],[2,0],[2,2],[0,2]],.5).map(p=>p.map(v=>Math.round(v*100)/100)),[[.5,.5],[1.5,.5],[1.5,1.5],[.5,1.5]]);
 assert.equal(roundedRect(0,0,2,1,.2,4).length,20);
});
test('cada material es válido y lo translúcido se dibuja aparte',()=>{
 for(const [name,m]of Object.entries(MATERIALS)){assert.equal(m.rgb.length,3,name);assert.ok(m.rough>=0&&m.rough<=1&&m.metal>=0&&m.metal<=1,name);}
 const m=new Mesh().use('lensRed').box(0,0,0,1,1,1).use('black').box(2,0,0,3,1,1).finish();
 assert.ok(m.clear.length>0&&m.index.length>0);
});
test('toda la biblioteca propia tiene modelo y sus patas llegan a los pads',()=>{
 let own=0,count=0;
 for(const {id}of footprintFamilies().flatMap(g=>g.items||[g])){
  const fp=instantiate(id,{ref:'U1',value:'X'});
  if(!fp)continue;
  count++;
  const model=partModel(fp);
  if(!model)continue;
  if(!model.generic)own++;
  const mesh=buildModel(model);
  assert.ok(mesh.position.length&&finite(mesh),id);
  const plan=readPlan(fp);
  for(const pad of plan.pads){
   assert.ok(pad.x>=mesh.bounds[0]-pad.long&&pad.x<=mesh.bounds[3]+pad.long,`${id}: pad fuera del modelo en x`);
   assert.ok(pad.y>=mesh.bounds[1]-pad.long&&pad.y<=mesh.bounds[4]+pad.long,`${id}: pad fuera del modelo en y`);
  }
 }
 assert.ok(count>100,'la biblioteca no se recorrió');
 assert.ok(own/count>.9,`solo ${own} de ${count} con modelo propio`);
});
test('el mismo modelo sirve en las dos caras: se arma como si estuviera arriba',()=>{
 const pads='(pad "1" smd rect (at -1 0.5) (size 1 1) (layers "F.Cu")) (pad "2" smd rect (at 1 0.5) (size 1 1) (layers "F.Cu"))';
 const top=readPlan(footprint('Resistor_SMD:R_0805_2012Metric',pads));
 const bottom=readPlan(readFootprint(parseSexpr(`(footprint "Resistor_SMD:R_0805_2012Metric" (layer "B.Cu") (at 10 20) ${pads.replace('at -1 0.5','at -1 -0.5').replace('at 1 0.5','at 1 -0.5').replaceAll('F.Cu','B.Cu')})`)));
 assert.deepEqual(top.pads.map(p=>[p.x,p.y]),bottom.pads.map(p=>[p.x,p.y]));
});
test('los modelos se comparten entre piezas iguales y distinguen lo que cambia',()=>{
 const a=instantiate('Resistor_SMD:R_0805_2012Metric',{ref:'R1',value:'10k'}),b=instantiate('Resistor_SMD:R_0805_2012Metric',{ref:'R2',value:'22k'});
 assert.equal(partModel(a).key,partModel(b).key);
 const led=(value)=>readFootprint(parseSexpr(`(footprint "LED_THT:LED_D5.0mm" (layer "F.Cu") (property "Value" "${value}" (at 0 0 0) (layer "F.Fab")) (pad "1" thru_hole rect (at 0 0) (size 2 2) (drill 1) (layers "*.Cu")) (pad "2" thru_hole circle (at 2.54 0) (size 2 2) (drill 1) (layers "*.Cu")))`));
 assert.notEqual(partModel(led('Rojo')).key,partModel(led('Verde')).key);
});
test('huellas sin cuerpo no piden modelo',()=>{
 assert.equal(partModel(footprint('MountingHole:MountingHole_3.2mm_M3','(pad "" np_thru_hole circle (at 0 0) (size 3.2 3.2) (drill 3.2) (layers "*.Cu"))')),null);
 assert.equal(partModel(footprint('Fiducial:Fiducial_1mm','(pad "" smd circle (at 0 0) (size 1 1) (layers "F.Cu"))')),null);
});
test('una huella desconocida igual tiene cuerpo',()=>{
 const m=partModel(footprint('Mio:Raro','(pad "1" thru_hole circle (at 0 0) (size 2 2) (drill 1) (layers "*.Cu")) (pad "2" thru_hole circle (at 5 0) (size 2 2) (drill 1) (layers "*.Cu"))'));
 assert.equal(m.generic,true);
 assert.ok(buildModel(m).position.length>0);
 assert.equal(hasOwnModel(footprint('Mio:Raro','(pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu"))')),false);
});
const holes=(...xy)=>xy.map(([x,y],i)=>`(pad "${i+1}" thru_hole circle (at ${x} ${y}) (size 1.8 1.8) (drill 1) (layers "*.Cu"))`).join(' ');
const outline=(x0,y0,x1,y1)=>`(fp_rect (start ${x0} ${y0}) (end ${x1} ${y1}) (stroke (width .1) (type solid)) (fill none) (layer "F.Fab"))`;
const shape=fp=>{const m=partModel(fp);assert.ok(m&&!m.generic,fp.lib);const mesh=buildModel(m);assert.ok(finite(mesh),fp.lib);return mesh;};
test('un LED acodado sale por el costado, a la altura que dice su nombre',()=>{
 const m=shape(footprint('LED_THT:LED_D5.0mm_Horizontal_O6.35mm_Z9.0mm',holes([0,0],[2.54,0])));
 near(m.bounds[1],-6.35-9.2,.01);
 near(m.bounds[5],9+2.92,.01);
});
test('un módulo de montaje superficial apoya en sus pads',()=>{
 const pads=outline(-10,-25,10,25)+'(pad "1" smd rect (at -9 -20) (size 2 1) (layers "F.Cu"))';
 assert.ok(shape(footprint('Module:RaspberryPi_Pico_SMD',pads)).bounds[2]>=-.01);
 assert.ok(shape(footprint('Module:RaspberryPi_Pico',outline(-10,-25,10,25)+holes([-9,-20]))).bounds[2]<-1,'el de agujeros atraviesa la placa');
});
test('la altura que importa sale del nombre o de la serie',()=>{
 const top=(id,fab,pads)=>shape(footprint(id,fab+pads)).bounds[5];
 near(top('Heatsink:Heatsink_AAVID_Extruded_531102B00000G_34.9x12.7mm_H38.1mm',outline(-17,-6,17,6),holes([0,0])),38.1,.01);
 near(top('Package_SIP:SIP-8_19x3mm_P2.54mm',outline(0,-1.5,19,1.5),holes([1,0],[3.54,0],[6.08,0])),7.7,.01);
 near(top('Connector_Molex:Molex_PicoBlade_53047-0210_1x02_P1.25mm_Vertical',outline(-1,-1,2,2),holes([0,0],[1.25,0])),3.6,.01);
 near(top('Connector_PinSocket_1.00mm:PinSocket_1x04_P1.00mm_Vertical',outline(-.5,-3.5,.5,.5),holes([0,0],[0,-1],[0,-2],[0,-3])),2.2,.05);
});
test('familias de la biblioteca: cada una con su forma',()=>{
 const key=shape(footprint('Button_Switch_Keyboard:SW_Cherry_MX_1.00u_PCB',outline(-8.89,-11.43,3.81,1.27)+holes([0,0],[-6.35,-2.54])));
 near(key.bounds[5],15.2,.01);
 near(key.bounds[3]-key.bounds[0],15.2,.01);
 const fab=outline(-8.82,-8.82,8.82,8.82),rim=Array.from({length:4},(_,i)=>`(pad "${i+1}" smd rect (at ${-1.27*i} 7.9) (size .6 1.9) (layers "F.Cu"))`).join(' ');
 const plcc=shape(footprint('Package_LCC:PLCC-44',fab+rim));
 assert.ok(plcc.bounds[4]<=8.82+.05,'las patas J no pasan el contorno');
 assert.ok(plcc.bounds[2]>=-.01&&plcc.bounds[5]>4,'apoya en la placa');
 assert.ok(shape(footprint('Valve:Valve_Noval_P',outline(-16,-3,1,13)+holes([0,0],[0,5]))).clear.length>0,'la ampolla es de vidrio');
 assert.ok(shape(footprint('Display:RC1602A',outline(-40,-42,44,2)+holes([0,0],[2.54,0]))).position.length>500);
});
test('el código impreso en una resistencia chip',()=>{
 assert.equal(chipCode('10k'),'103');
 assert.equal(chipCode('4k7'),'472');
 assert.equal(chipCode('220'),'221');
 assert.equal(chipCode('1M'),'105');
 assert.equal(chipCode('0R22'),'R22');
 assert.equal(chipCode('sin valor'),'');
});
test('los modelos de un footprint: ocultos, opacidad y colocación',()=>{
 const fp=footprint('X:Y','','(model "a.step" (hide yes) (offset (xyz 1 2 3))) (model "b.step" (opacity 0.5) (offset (xyz 1 2 3)) (scale (xyz 2 2 2)) (rotate (xyz 0 0 90)))');
 const list=modelEntries(fp);
 assert.deepEqual(list.map(m=>m.file),['b.step']);
 assert.deepEqual(list[0].offset,[1,2,3]);assert.equal(list[0].opacity,.5);
 // KiCad's rotations are negated: +90 about z sends x to -y.
 const q=point(placementMatrix(list[0]),1,0,0);
 near(q[0],1);near(q[1],2-2);near(q[2],3);
});
test('una pieza en la cara de abajo se da vuelta sin espejarse',()=>{
 const m=footprintMatrix({layer:'B.Cu',x:10,y:20,rot:0},1.6);
 const q=point(m,1,1,2);
 near(q[0],11);near(q[1],-20-1);near(q[2],-3.6);
 const t=footprintMatrix({layer:'F.Cu',x:10,y:20,rot:90},1.6);
 const r=point(t,1,0,1);
 near(r[0],10);near(r[1],-19);near(r[2],1);
 void multiply;
});
test('el color de un modelo dice de qué material es',()=>{
 assert.ok(guessSurface(.65,.64,.57)[0]>200,'gris claro: metal');
 assert.ok(guessSurface(.7,.45,.12)[0]>200,'dorado: metal');
 assert.equal(guessSurface(.02,.02,.02)[0],0);
 assert.equal(guessSurface(.05,.13,.5)[0],0);
});
test('VRML: formas, transformaciones, DEF y USE, en décimas de pulgada',()=>{
 const text=`#VRML V2.0 utf8
Shape { appearance Appearance { material DEF PINK Material { diffuseColor 1 0 1 shininess 0.5 } } geometry IndexedFaceSet { coord Coordinate { point [ 0 0 0, 1 0 0, 1 1 0, 0 1 0 ] } coordIndex [ 0, 1, 2, 3, -1 ] } }
Transform { translation 0 0 1 children [ Shape { appearance Appearance { material USE PINK } geometry IndexedFaceSet { coord Coordinate { point [ 0 0 0, 1 0 0, 0 1 0 ] } coordIndex [ 0, 1, 2, -1 ] } } ] }`;
 const m=readVrml(text);
 assert.equal(m.index.length/3,3);
 near(m.bounds[3],2.54,1e-5);near(m.bounds[5],2.54,1e-5);
 assert.deepEqual([...m.color.slice(0,3)],[255,0,255]);
});
test('VRML: caras casi paralelas se suavizan y las esquinas no',()=>{
 const m=readVrml(`Shape { geometry IndexedFaceSet { coord Coordinate { point [ 0 0 0, 1 0 0, 2 0 .2, 0 1 0, 1 1 0, 2 1 .2, 2 1 -5 ] } coordIndex [ 0 1 4 3 -1 1 2 5 4 -1 2 6 5 -1 ] } }`);
 const at=i=>[m.normal[i*3],m.normal[i*3+1],m.normal[i*3+2]];
 near(at(1)[0],at(4)[0],1e-5);
 assert.ok(Math.abs(at(1)[0])>.01,'el pliegue suave promedia sus normales');
});
function glb(json,binary){
 const text=Buffer.from(JSON.stringify(json)),pad=(4-text.length%4)%4,chunk=Buffer.concat([text,Buffer.alloc(pad,32)]),bin=Buffer.from(binary.buffer,binary.byteOffset,binary.byteLength);
 const head=Buffer.alloc(12);head.writeUInt32LE(0x46546C67,0);head.writeUInt32LE(2,4);head.writeUInt32LE(12+8+chunk.length+8+bin.length,8);
 const a=Buffer.alloc(8);a.writeUInt32LE(chunk.length,0);a.writeUInt32LE(0x4E4F534A,4);
 const b=Buffer.alloc(8);b.writeUInt32LE(bin.length,0);b.writeUInt32LE(0x004E4942,4);
 return new Uint8Array(Buffer.concat([head,a,chunk,b,bin]));
}
test('GLB: una malla por huella, en milímetros y con z hacia arriba',()=>{
 const positions=new Float32Array([0,0,0,.001,0,0,0,.002,0]),indices=new Uint16Array([0,1,2,0]);
 const binary=new Uint8Array(positions.byteLength+indices.byteLength);binary.set(new Uint8Array(positions.buffer),0);binary.set(new Uint8Array(indices.buffer),positions.byteLength);
 const json={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{children:[1,3]},{name:'M0',translation:[0,.0016,0],children:[2]},{mesh:0,name:'x'},{name:'M1',children:[4]},{mesh:0,translation:[.01,0,0],name:'y'}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0,mode:4}]}],materials:[{pbrMetallicRoughness:{baseColorFactor:[.65,.64,.57,1]}}],accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3'},{bufferView:1,componentType:5123,count:3,type:'SCALAR'}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],buffers:[{byteLength:42}]};
 const meshes=readGlb(glb(json,binary));
 assert.deepEqual([...meshes.keys()],['M0','M1']);
 const m=meshes.get('M0');
 near(m.bounds[3],1,1e-4);near(m.bounds[5],2,1e-4);near(m.bounds[2],0,1e-6);
 near(meshes.get('M1').bounds[0],10,1e-4);
 assert.ok(m.surface[0]>200,'gris: metal');
 assert.throws(()=>readGlb(new Uint8Array(32)),/GLB/);
});
test('GLB: las caras casi parejas se suavizan y las aristas quedan marcadas',()=>{
 // Three flat triangles on a shared corner: a slight fold, then a right angle.
 const positions=new Float32Array([0,0,0,.001,0,0,0,.001,0, 0,0,0,0,.001,0,-.001,0,.0002, 0,0,0,.001,0,0,0,0,.001]);
 const n=(x,y,z)=>{const l=Math.hypot(x,y,z);return [x/l,y/l,z/l];};
 const normals=new Float32Array([...n(0,0,1),...n(0,0,1),...n(0,0,1),...n(.2,0,1),...n(.2,0,1),...n(.2,0,1),...n(0,-1,0),...n(0,-1,0),...n(0,-1,0)]);
 const binary=new Uint8Array(positions.byteLength+normals.byteLength);binary.set(new Uint8Array(positions.buffer),0);binary.set(new Uint8Array(normals.buffer),positions.byteLength);
 const json={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'M0',mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1},mode:4}]}],accessors:[{bufferView:0,componentType:5126,count:9,type:'VEC3'},{bufferView:1,componentType:5126,count:9,type:'VEC3'}],bufferViews:[{buffer:0,byteOffset:0,byteLength:108},{buffer:0,byteOffset:108,byteLength:108}],buffers:[{byteLength:216}]};
 const m=readGlb(glb(json,binary)).get('M0'),at=i=>[...m.normal.slice(i*3,i*3+3)];
 assert.ok(at(0).every((v,k)=>Math.abs(v-at(3)[k])<1e-5),'el pliegue suave comparte su normal');
 assert.ok(Math.abs(at(0)[0])>.05,'y es el promedio de las dos caras');
 assert.ok(at(0).some((v,k)=>Math.abs(v-at(6)[k])>.5),'la arista a 90 grados no se toca');
});
test('los archivos de modelos solo salen de donde deben',()=>{
 const roots=[path.resolve('/kicad/3dmodels')],project=path.resolve('/proyecto');
 const ok=(file,want)=>assert.deepEqual(modelCandidates(file,project,roots),want);
 ok('${KIPRJMOD}/lib.3dshapes/a.wrl',[path.join(project,'lib.3dshapes','a.wrl')]);
 ok('${KICAD10_3DMODEL_DIR}/R.3dshapes/a.step',[path.join(roots[0],'R.3dshapes','a.step')]);
 ok('${KICAD7_3DMODEL_DIR}/R.3dshapes/a.STEP',[path.join(roots[0],'R.3dshapes','a.STEP')]);
 ok('$(KISYS3DMOD)/R.3dshapes/a.wrl',[path.join(roots[0],'R.3dshapes','a.wrl')]);
 ok('${KIPRJMOD}/../../secreto.step',[]);
 ok('${KICAD10_3DMODEL_DIR}/../../secreto.step',[]);
 ok('${HOME}/x.step',[]);
 ok('${KIPRJMOD}/a.exe',[]);
 ok(path.resolve('/otro/lado/a.step'),[]);
 ok(path.join(project,'a.step'),[path.join(project,'a.step')]);
 ok(123,[]);ok('a\0b.step',[]);
 assert.deepEqual(modelCandidates('${KIPRJMOD}/a.step',null,roots),[]);
});
test('los comandos y carpetas de KiCad salen de lugares fijos, no del PATH',()=>{
 const env={LOCALAPPDATA:path.resolve('/l'),ProgramFiles:path.resolve('/p'),PATH:path.resolve('/malo'),KICAD10_3DMODEL_DIR:path.resolve('/k')};
 assert.ok(kicadCommands(env).every(c=>!c.startsWith(path.resolve('/malo'))));
 assert.ok(modelRoots(env).includes(path.resolve('/k')));
 assert.ok(kicadCommands(env).some(c=>c.includes('10.0')));
});

const kicad='C:/Users/Jeremias Varas/AppData/Local/Programs/KiCad/10.0';
const cli=path.join(kicad,'bin/kicad-cli.exe'),available=fs.existsSync(cli);
test('los modelos propios miden lo mismo que los de KiCad',{skip:!available},()=>{
 const base=path.join(kicad,'share/kicad/footprints');
 const ids=['Resistor_SMD:R_0805_2012Metric','Capacitor_SMD:C_1206_3216Metric','Package_SO:SOIC-8_3.9x4.9mm_P1.27mm','Package_QFP:LQFP-48_7x7mm_P0.5mm','Package_DIP:DIP-8_W7.62mm','Package_TO_SOT_SMD:SOT-23','Connector_PinHeader_2.54mm:PinHeader_1x04_P2.54mm_Vertical'];
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clab-3d-'));
 try{
  const parts=ids.map((id,i)=>{
   const [lib,name]=id.split(':');
   return fs.readFileSync(path.join(base,lib+'.pretty',name+'.kicad_mod'),'utf8').replace(/\(footprint\s+"[^"]*"/,`(footprint "M:M${i}" (at 0 0)`).replace(/\(property\s+"Reference"\s+"[^"]*"/,`(property "Reference" "M${i}"`);
  });
  const board=path.join(dir,'b.kicad_pcb'),out=path.join(dir,'b.glb');
  fs.writeFileSync(board,`(kicad_pcb (version 20241229) (generator "circuitlab") (generator_version "1.0") (general (thickness 1.6)) (paper "A4") (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (5 "F.SilkS" user) (7 "B.SilkS" user) (1 "F.Mask" user) (3 "B.Mask" user) (13 "F.Paste" user) (15 "B.Paste" user) (25 "Edge.Cuts" user) (31 "F.CrtYd" user) (29 "B.CrtYd" user) (35 "F.Fab" user) (33 "B.Fab" user)) (setup (pad_to_mask_clearance 0)) (net 0 "") ${parts.join('\n')})`);
  execFileSync(cli,['pcb','export','glb','--force','--no-board-body','-o',out,board],{stdio:'pipe'});
  const meshes=readGlb(new Uint8Array(fs.readFileSync(out)),{placed:true});
  ids.forEach((id,i)=>{
   const node=parseSexpr(fs.readFileSync(path.join(base,id.split(':')[0]+'.pretty',id.split(':')[1]+'.kicad_mod'),'utf8'));
   node[1]=`"${id}"`;
   const mine=buildModel(partModel(readFootprint(node))).bounds,real=meshes.get('M'+i).bounds;
   for(const k of [0,1,3,4])assert.ok(Math.abs(mine[k]-real[k])<.5,`${id}: ${mine.map(v=>v.toFixed(2))} contra ${real.map(v=>v.toFixed(2))}`);
   assert.ok(Math.abs(mine[5]-(real[5]-1.615))<.6,`${id}: altura ${mine[5].toFixed(2)} contra ${(real[5]-1.615).toFixed(2)}`);
  });
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
