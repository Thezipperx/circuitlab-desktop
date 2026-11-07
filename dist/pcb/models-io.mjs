// Real 3D models. KiCad's own files arrive as GLB (kicad-cli does the STEP conversion) or
// as VRML, which is simple enough to read here. Both end as the meshes of mesh3d.mjs, in
// millimetres, in the frame the footprint places them in.
import {find,numberOf,flag} from './sexpr.mjs';

// ---- how a footprint places a model --------------------------------------------------
const xyz=(node,name,fallback)=>{
 const item=node&&find(node,name),v=item&&find(item,'xyz');
 return v?[Number(v[1]),Number(v[2]),Number(v[3])]:fallback;
};
export function modelEntries(fp){
 return fp.models.map(m=>({
  file:m.file,hidden:flag(m.raw,'hide'),opacity:numberOf(m.raw,'opacity',1,1),
  offset:xyz(m.raw,'offset',xyz(m.raw,'at',[0,0,0])),scale:xyz(m.raw,'scale',[1,1,1]),rotate:xyz(m.raw,'rotate',[0,0,0]),
 })).filter(m=>!m.hidden&&m.opacity>.02);
}
// Column-major 4x4 matrices.
export const identity=()=>[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
export function multiply(a,b){
 const o=new Array(16).fill(0);
 for(let c=0;c<4;c++)for(let r=0;r<4;r++){let s=0;for(let k=0;k<4;k++)s+=a[k*4+r]*b[c*4+k];o[c*4+r]=s;}
 return o;
}
export const translation=(x,y,z)=>[1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1];
export const scaling=(x,y,z)=>[x,0,0,0,0,y,0,0,0,0,z,0,0,0,0,1];
export function rotation(axis,degrees){
 const a=degrees*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
 if(axis==='x')return [1,0,0,0,0,c,s,0,0,-s,c,0,0,0,0,1];
 if(axis==='y')return [c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1];
 return [c,s,0,0,-s,c,0,0,0,0,1,0,0,0,0,1];
}
// Where a footprint sits on the board. A part on the back turns over about the x axis.
export function footprintMatrix(fp,thickness){
 const back=fp.layer==='B.Cu';
 let m=multiply(translation(fp.x,-fp.y,back?-thickness:0),rotation('z',fp.rot));
 if(back)m=multiply(m,rotation('x',180));
 return m;
}
// KiCad's order: offset, then rotations about z, y and x, negated, then scale.
export function placementMatrix(entry){
 const [ox,oy,oz]=entry.offset,[rx,ry,rz]=entry.rotate,[sx,sy,sz]=entry.scale;
 let m=translation(ox,oy,oz);
 m=multiply(m,rotation('z',-rz));m=multiply(m,rotation('y',-ry));m=multiply(m,rotation('x',-rx));
 return multiply(m,scaling(sx,sy,sz));
}

// ---- materials -----------------------------------------------------------------------
// A model file only says colour. Pins and cans are grey or gold, plastics are the rest.
const toSrgb=c=>Math.round(255*Math.pow(Math.max(0,Math.min(1,c)),1/2.2));
export function guessSurface(r,g,b){
 const top=Math.max(r,g,b),low=Math.min(r,g,b),spread=top-low;
 const light=(r+g+b)/3;
 if(light>.28&&spread<.09)return [230,86];                                 // Tin, steel, aluminium.
 if(r>.45&&g>.3&&b<.45*r&&spread<.72&&r>g&&g>b&&light>.34)return [235,74];   // Gold, brass, copper.
 if(light<.05)return [0,110];                                               // Black epoxy.
 return [0,118];
}

// ---- GLB -----------------------------------------------------------------------------
const nodeMatrix=n=>{
 if(n.matrix)return n.matrix;
 const t=n.translation||[0,0,0],[x,y,z,w]=n.rotation||[0,0,0,1],s=n.scale||[1,1,1];
 const m=[1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w),0,2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w),0,2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y),0,t[0],t[1],t[2],1];
 for(let c=0;c<3;c++)for(let r=0;r<3;r++)m[c*4+r]*=s[c];
 return m;
};
const componentTypes={5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array};
const componentCount={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16};
// Splits a GLB exported by kicad-cli into one mesh per top level node, by node name.
export function readGlb(bytes,{placed=false}={}){
 const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(data.getUint32(0,true)!==0x46546C67)throw Error('El archivo no es un GLB.');
 const jsonLength=data.getUint32(12,true),json=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+jsonLength)));
 const binStart=20+jsonLength+8,bin=bytes.subarray(binStart);
 const read=index=>{
  const a=json.accessors[index],view=json.bufferViews[a.bufferView],Type=componentTypes[a.componentType],count=a.count*componentCount[a.type];
  const start=(view.byteOffset||0)+(a.byteOffset||0),raw=bin.slice(start,start+count*Type.BYTES_PER_ELEMENT);
  return new Type(raw.buffer,raw.byteOffset,count);
 };
 const out=new Map();
 const collect=(index,parent,name)=>{
  const node=json.nodes[index];
  // Top level nodes are the footprints: their own placement does not count.
  const own=name||placed?multiply(parent,nodeMatrix(node)):parent,label=name||node.name;
  if(node.mesh!==undefined&&label){
   if(!out.has(label))out.set(label,emptyMesh());
   const mesh=out.get(label);
   for(const primitive of json.meshes[node.mesh].primitives)appendPrimitive(mesh,primitive,own,json,read);
  }
  for(const child of node.children||[])collect(child,own,label);
 };
 for(const root of json.scenes[json.scene||0].nodes){
  const top=json.nodes[root];
  if(top.name)collect(root,identity(),null);
  else for(const child of top.children||[])collect(child,identity(),null);
 }
 return new Map([...out].map(([k,v])=>[k,packMesh(smoothCreases(v))]));
}
// Curved bodies often arrive as strips of flat faces. Faces of one colour meeting at less
// than about 35 degrees are one surface, and share their normals; real edges stay sharp.
function smoothCreases(mesh){
 const {position:p,normal:n,color:c}=mesh,count=p.length/3;
 if(count>3e6)return mesh;
 const groups=new Map(),out=n.slice();
 for(let i=0;i<count;i++){
  const key=`${Math.round(p[i*3]*1e3)},${Math.round(p[i*3+1]*1e3)},${Math.round(p[i*3+2]*1e3)},${c[i*4]},${c[i*4+1]},${c[i*4+2]}`,list=groups.get(key);
  if(list)list.push(i);else groups.set(key,[i]);
 }
 for(const list of groups.values()){
  if(list.length<2)continue;
  for(const i of list){
   let x=0,y=0,z=0;
   for(const j of list)if(n[i*3]*n[j*3]+n[i*3+1]*n[j*3+1]+n[i*3+2]*n[j*3+2]>.82){x+=n[j*3];y+=n[j*3+1];z+=n[j*3+2];}
   const l=Math.hypot(x,y,z)||1;
   out[i*3]=x/l;out[i*3+1]=y/l;out[i*3+2]=z/l;
  }
 }
 mesh.normal=out;
 return mesh;
}
const emptyMesh=()=>({position:[],normal:[],color:[],surface:[],index:[],clear:[]});
function appendPrimitive(mesh,primitive,matrix,json,read){
 if(primitive.mode!==undefined&&primitive.mode!==4)return;
 const material=json.materials?.[primitive.material]?.pbrMetallicRoughness,factor=material?.baseColorFactor||[.6,.6,.6,1];
 const p=read(primitive.attributes.POSITION),n=primitive.attributes.NORMAL!==undefined?read(primitive.attributes.NORMAL):null,index=primitive.indices!==undefined?read(primitive.indices):null;
 const surface=guessSurface(factor[0],factor[1],factor[2]),boost=surface[0]?1.22:1;
 const color=[toSrgb(factor[0]*boost),toSrgb(factor[1]*boost),toSrgb(factor[2]*boost),Math.round((factor[3]??1)*255)];
 const base=mesh.position.length/3,m=matrix;
 for(let i=0;i<p.length;i+=3){
  const x=p[i],y=p[i+1],z=p[i+2],wx=m[0]*x+m[4]*y+m[8]*z+m[12],wy=m[1]*x+m[5]*y+m[9]*z+m[13],wz=m[2]*x+m[6]*y+m[10]*z+m[14];
  // glTF is y up in metres: back to z up in millimetres.
  mesh.position.push(wx*1000,-wz*1000,wy*1000);
  if(n){
   const a=n[i],b=n[i+1],c=n[i+2],nx=m[0]*a+m[4]*b+m[8]*c,ny=m[1]*a+m[5]*b+m[9]*c,nz=m[2]*a+m[6]*b+m[10]*c,l=Math.hypot(nx,ny,nz)||1;
   mesh.normal.push(nx/l,-nz/l,ny/l);
  }else mesh.normal.push(0,0,1);
  mesh.color.push(...color);mesh.surface.push(surface[0],surface[1],0,0);
 }
 const target=color[3]<250?mesh.clear:mesh.index;
 if(index)for(let i=0;i<index.length;i++)target.push(base+index[i]);
 else for(let i=0;i<p.length/3;i++)target.push(base+i);
}
function packMesh(mesh){
 const position=Float32Array.from(mesh.position);
 return {position,normal:Float32Array.from(mesh.normal),color:Uint8Array.from(mesh.color),surface:Uint8Array.from(mesh.surface),index:Uint32Array.from(mesh.index),clear:Uint32Array.from(mesh.clear),bounds:boundsOf(position)};
}
export function boundsOf(position){
 let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
 for(let i=0;i<position.length;i+=3){const x=position[i],y=position[i+1],z=position[i+2];if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;if(z<z0)z0=z;if(z>z1)z1=z;}
 return [x0,y0,z0,x1,y1,z1];
}

// ---- VRML ----------------------------------------------------------------------------
// KiCad's .wrl files: Shapes with IndexedFaceSets, inside Transforms, sometimes DEF/USE.
function tokenize(text){
 const out=[],re=/"(?:[^"\\]|\\.)*"|[{}\[\],]|[^\s{}\[\],]+/g;
 const clean=text.replace(/#[^\n]*/g,' ');
 let m;
 while((m=re.exec(clean)))if(m[0]!==',')out.push(m[0]);
 return out;
}
function parseNode(t,state){
 const type=t.list[t.at++],node={type,fields:{}};
 if(t.list[t.at]!=='{')return node;
 t.at++;
 while(t.at<t.list.length&&t.list[t.at]!=='}'){
  const field=t.list[t.at++];
  node.fields[field]=parseValue(t,state);
 }
 t.at++;
 return node;
}
function parseValue(t,state){
 const token=t.list[t.at];
 if(token==='['){
  t.at++;
  const items=[];
  while(t.at<t.list.length&&t.list[t.at]!==']'){
   const v=t.list[t.at];
   if(/^[-+.\d]/.test(v)){items.push(Number(v));t.at++;}else items.push(parseValue(t,state));
  }
  t.at++;
  return items;
 }
 if(token==='DEF'){const name=t.list[t.at+1];t.at+=2;const node=parseValue(t,state);state.defs.set(name,node);return node;}
 if(token==='USE'){t.at+=2;return state.defs.get(t.list[t.at-1]);}
 if(/^[-+.\d]/.test(token)){
  const values=[];
  while(/^[-+.\d]/.test(t.list[t.at]||''))values.push(Number(t.list[t.at++]));
  return values;
 }
 if(/^(TRUE|FALSE|NULL)$/.test(token)||token.startsWith('"')){t.at++;return token;}
 return parseNode(t,state);
}
const INCH=2.54; // VRML models count in tenths of an inch.
export function readVrml(text){
 const t={list:tokenize(text),at:0},state={defs:new Map()},roots=[];
 while(t.at<t.list.length){
  const token=t.list[t.at];
  if(token==='DEF'){const name=t.list[t.at+1];t.at+=2;const node=parseNode(t,state);state.defs.set(name,node);roots.push(node);}
  else if(token==='USE'){t.at+=2;roots.push(state.defs.get(t.list[t.at-1]));}
  else if(/^[A-Z]/.test(token))roots.push(parseNode(t,state));
  else t.at++;
 }
 const mesh=emptyMesh();
 const walk=(node,matrix)=>{
  if(!node||typeof node!=='object')return;
  if(Array.isArray(node)){for(const n of node)walk(n,matrix);return;}
  if(node.type==='Transform'||node.type==='Group'){
   let m=matrix;
   const f=node.fields;
   if(f.translation)m=multiply(m,translation(...f.translation));
   if(f.rotation){const [x,y,z,a]=f.rotation,l=Math.hypot(x,y,z)||1,u=x/l,v=y/l,w=z/l,c=Math.cos(a),s=Math.sin(a),k=1-c;m=multiply(m,[c+u*u*k,v*u*k+w*s,w*u*k-v*s,0,u*v*k-w*s,c+v*v*k,w*v*k+u*s,0,u*w*k+v*s,v*w*k-u*s,c+w*w*k,0,0,0,0,1]);}
   if(f.scale)m=multiply(m,scaling(...f.scale));
   walk(f.children,m);
   return;
  }
  if(node.type==='Shape')appendShape(mesh,node,matrix);
 };
 walk(roots,identity());
 return packMesh(mesh);
}
function appendShape(mesh,shape,m){
 const geometry=shape.fields.geometry;
 if(!geometry||geometry.type!=='IndexedFaceSet')return;
 const material=shape.fields.appearance?.fields?.material?.fields||{},diffuse=material.diffuseColor||[.6,.6,.6],shininess=material.shininess?.[0]??.2,transparency=material.transparency?.[0]??0;
 const coords=geometry.fields.coord?.fields?.point||[],index=geometry.fields.coordIndex||[];
 const color=[toSrgb(Math.pow(diffuse[0],2.2)),toSrgb(Math.pow(diffuse[1],2.2)),toSrgb(Math.pow(diffuse[2],2.2)),Math.round((1-transparency)*255)];
 const metal=guessSurface(Math.pow(diffuse[0],2.2),Math.pow(diffuse[1],2.2),Math.pow(diffuse[2],2.2))[0],rough=Math.round(255*Math.max(.14,.62-shininess*.5));
 const at=i=>{const x=coords[i*3]*INCH,y=coords[i*3+1]*INCH,z=coords[i*3+2]*INCH;return [m[0]*x+m[4]*y+m[8]*z+m[12]*INCH,m[1]*x+m[5]*y+m[9]*z+m[13]*INCH,m[2]*x+m[6]*y+m[10]*z+m[14]*INCH];};
 const faces=[];
 let face=[];
 for(const i of index){if(i<0){if(face.length>=3)faces.push(face);face=[];}else face.push(i);}
 if(face.length>=3)faces.push(face);
 const target=color[3]<250?mesh.clear:mesh.index,points=coords.length?new Map():null;
 const normalOf=p=>{const a=[p[1][0]-p[0][0],p[1][1]-p[0][1],p[1][2]-p[0][2]],b=[p[2][0]-p[0][0],p[2][1]-p[0][1],p[2][2]-p[0][2]],n=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],l=Math.hypot(...n)||1;return [n[0]/l,n[1]/l,n[2]/l];};
 const spot=q=>`${Math.round(q[0]*1e4)},${Math.round(q[1]*1e4)},${Math.round(q[2]*1e4)}`;
 const solved=faces.map(list=>{const p=list.map(at),n=normalOf(p);for(const q of p){const k=spot(q);if(!points.has(k))points.set(k,[]);points.get(k).push(n);}return {p,n};});
 for(const {p,n}of solved){
  const base=mesh.position.length/3;
  for(const q of p){
   // Faces meeting at less than about 35 degrees belong to one curved surface.
   let x=0,y=0,z=0;
   for(const m of points.get(spot(q)))if(m[0]*n[0]+m[1]*n[1]+m[2]*n[2]>.82){x+=m[0];y+=m[1];z+=m[2];}
   const l=Math.hypot(x,y,z)||1;
   mesh.position.push(...q);mesh.normal.push(x/l,y/l,z/l);mesh.color.push(...color);mesh.surface.push(metal,rough,0,0);
  }
  for(let i=1;i+1<p.length;i++)target.push(base,base+i,base+i+1);
 }
}

