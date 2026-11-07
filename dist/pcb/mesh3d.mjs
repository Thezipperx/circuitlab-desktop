// Geometry for the 3D view, in millimetres, with x to the right, y up the board and z out
// of it: the frame KiCad uses for its models. Each vertex carries the material it is made
// of, so a whole part is one buffer.
const hex=c=>{const v=parseInt(c.slice(1),16);return [v>>16&255,v>>8&255,v&255];};
const material=(color,metal,rough,alpha=1)=>({rgb:hex(color),metal,rough,alpha});

export const MATERIALS={
 // Metals.
 tin:material('#d2d4d6',1,.34),solder:material('#c9ccd0',1,.24),nickel:material('#c2c4c5',1,.36),steel:material('#b0b5ba',1,.34),
 aluminum:material('#dcdee0',1,.4),brushed:material('#c8cbce',1,.5),gold:material('#e3b95a',1,.26),brass:material('#c8a659',1,.34),copper:material('#c7825a',1,.32),
 lead:material('#d8dadc',1,.3),shield:material('#c9cccf',1,.42),darkSteel:material('#55595e',1,.42),
 // Moulded plastics.
 epoxy:material('#191a1d',0,.5),epoxyTop:material('#1c1d21',0,.44),black:material('#17181a',0,.46),charcoal:material('#2a2c30',0,.5),grey:material('#74787e',0,.5),
 white:material('#e8e6df',0,.48),nylon:material('#e6dcc2',0,.46),cream:material('#ece4cf',0,.5),beige:material('#c9a97c',0,.55),
 green:material('#1a7a44',0,.4),darkGreen:material('#0f4f2c',0,.38),blue:material('#1f5fb0',0,.38),navy:material('#16305e',0,.36),red:material('#b02a2c',0,.38),orange:material('#d2691e',0,.42),yellow:material('#d9b12a',0,.4),brown:material('#6e4a2c',0,.5),
 // Ceramics and coatings.
 alumina:material('#e8e4da',0,.62),ceramic:material('#b4996f',0,.55),ceramicGrey:material('#8d8a82',0,.55),overcoat:material('#141518',0,.4),ferrite:material('#3b3d40',0,.62),
 sleeve:material('#1b1d21',0,.3),sleeveBlue:material('#1c3f7c',0,.3),sleeveStripe:material('#c8ccd1',0,.34),rubber:material('#101113',0,.7),
 tantalum:material('#c49a2a',0,.42),tantalumBlack:material('#1a1b1d',0,.42),glass:material('#c96a1f',0,.12,.82),
 discCeramic:material('#c8843c',0,.5),varistor:material('#1f4f9a',0,.44),film:material('#b5322e',0,.42),filmYellow:material('#d7b53c',0,.42),
 pcbGreen:material('#0e5a34',0,.34),pcbBlue:material('#124a8c',0,.34),pcbBlack:material('#15171a',0,.36),fr4:material('#b6a877',0,.7),
 // Clear and lit parts.
 lensRed:material('#e8261f',0,.14,.78),lensGreen:material('#2fd455',0,.14,.78),lensBlue:material('#2a6bff',0,.14,.78),lensYellow:material('#f2c01d',0,.14,.78),lensWhite:material('#f2f1e6',0,.12,.7),lensClear:material('#e7efe9',0,.1,.42),
 cavity:material('#08090a',0,.9),
};

const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const scale=(a,k)=>[a[0]*k,a[1]*k,a[2]*k];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>{const m=Math.hypot(a[0],a[1],a[2])||1;return [a[0]/m,a[1]/m,a[2]/m];};
const IDENTITY=[1,0,0,0,1,0,0,0,1,0,0,0];
// A frame is three axes and an origin.
const apply=(f,p)=>[f[0]*p[0]+f[3]*p[1]+f[6]*p[2]+f[9],f[1]*p[0]+f[4]*p[1]+f[7]*p[2]+f[10],f[2]*p[0]+f[5]*p[1]+f[8]*p[2]+f[11]];
const turn=(f,n)=>[f[0]*n[0]+f[3]*n[1]+f[6]*n[2],f[1]*n[0]+f[4]*n[1]+f[7]*n[2],f[2]*n[0]+f[5]*n[1]+f[8]*n[2]];
const compose=(a,b)=>{const col=i=>turn(a,[b[i],b[i+1],b[i+2]]),o=apply(a,[b[9],b[10],b[11]]);return [...col(0),...col(3),...col(6),...o];};

// Ear clipping: part outlines are small and simple.
export function triangulate(points){
 const n=points.length;
 if(n<3)return [];
 let area=0;
 for(let i=0;i<n;i++){const a=points[i],b=points[(i+1)%n];area+=a[0]*b[1]-b[0]*a[1];}
 const order=Array.from({length:n},(_,i)=>area>0?i:n-1-i),out=[];
 const inside=(p,a,b,c)=>{const s=(u,v,w)=>(v[0]-u[0])*(w[1]-u[1])-(v[1]-u[1])*(w[0]-u[0]);return s(a,b,p)>=0&&s(b,c,p)>=0&&s(c,a,p)>=0;};
 let guard=n*n+8;
 while(order.length>2&&guard-->0){
  let cut=false;
  for(let i=0;i<order.length;i++){
   const ia=order[(i+order.length-1)%order.length],ib=order[i],ic=order[(i+1)%order.length],a=points[ia],b=points[ib],c=points[ic];
   if((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])<=1e-12)continue;
   if(order.some(k=>k!==ia&&k!==ib&&k!==ic&&inside(points[k],a,b,c)))continue;
   out.push([ia,ib,ic]);order.splice(i,1);cut=true;break;
  }
  if(!cut)break;
 }
 return out;
}
// Rounds the corners of a path, so leads bend instead of folding.
export function bendPath(points,radius,steps=5){
 if(points.length<3||radius<=0)return points.map(p=>p.slice());
 const out=[points[0].slice()];
 for(let i=1;i<points.length-1;i++){
  const a=points[i-1],b=points[i],c=points[i+1],u=unit(sub(a,b)),v=unit(sub(c,b)),angle=Math.acos(Math.max(-1,Math.min(1,dot(u,v))));
  if(angle>3.1){out.push(b.slice());continue;}
  const reach=Math.min(radius/Math.tan(angle/2),Math.hypot(...sub(a,b))*.49,Math.hypot(...sub(c,b))*.49),r=reach*Math.tan(angle/2);
  const start=add(b,scale(u,reach)),end=add(b,scale(v,reach)),center=add(b,scale(unit(add(u,v)),r/Math.sin(angle/2)));
  for(let k=0;k<=steps;k++){
   const t=k/steps,q=unit(add(scale(sub(start,center),1-t),scale(sub(end,center),t)));
   out.push(add(center,scale(q,r)));
  }
 }
 out.push(points.at(-1).slice());
 return out;
}

export class Mesh{
 constructor(){this.position=[];this.normal=[];this.color=[];this.surface=[];this.index=[];this.clear=[];this.frame=IDENTITY;this.use('black');}
 use(name){const m=typeof name==='string'?MATERIALS[name]:name;if(!m)throw Error('Material desconocido: '+name);this.paint=m;return this;}
 // Draws fn inside a frame.
 within(frame,fn){const old=this.frame;this.frame=compose(old,frame);fn();this.frame=old;return this;}
 at(x,y,z,fn,degrees=0){const a=degrees*Math.PI/180,c=Math.cos(a),s=Math.sin(a);return this.within([c,s,0,-s,c,0,0,0,1,x,y,z],fn);}
 // Local x along `axis`: for parts lying down or standing on their side.
 aligned(origin,ex,ez,fn){const x=unit(ex),z=unit(sub(ez,scale(x,dot(ez,x)))),y=cross(z,x);return this.within([...x,...y,...z,...origin],fn);}
 vertex(p,n){
  const q=apply(this.frame,p),m=unit(turn(this.frame,n)),paint=this.paint;
  this.position.push(q[0],q[1],q[2]);this.normal.push(m[0],m[1],m[2]);
  this.color.push(paint.rgb[0],paint.rgb[1],paint.rgb[2],Math.round((paint.alpha??1)*255));
  this.surface.push(Math.round(paint.metal*255),Math.round(paint.rough*255),0,0);
  return this.position.length/3-1;
 }
 tri(a,b,c){((this.paint.alpha??1)<1?this.clear:this.index).push(a,b,c);}
 // A flat convex face, counter-clockwise from outside.
 face(points,normal){
  const n=normal||unit(cross(sub(points[1],points[0]),sub(points[2],points[0]))),ids=points.map(p=>this.vertex(p,n));
  for(let i=1;i+1<ids.length;i++)this.tri(ids[0],ids[i],ids[i+1]);
  return this;
 }
 box(x0,y0,z0,x1,y1,z1,bevel=0,{open=false}={}){
  const b=Math.min(bevel,(x1-x0)/2.2,(y1-y0)/2.2,(z1-z0)/2.2),middle=[(x0+x1)/2,(y0+y1)/2,(z0+z1)/2];
  const X=[x0,x0+b,x1-b,x1],Y=[y0,y0+b,y1-b,y1],Z=[z0,z0+b,z1-b,z1],P=(i,j,k)=>[X[i],Y[j],Z[k]];
  // Every facet faces away from the middle of the box.
  const facet=points=>{
   const n=unit(cross(sub(points[1],points[0]),sub(points[2],points[0]))),c=scale(points.reduce((p,q)=>add(p,q),[0,0,0]),1/points.length);
   return this.face(points,dot(n,sub(c,middle))<0?scale(n,-1):n);
  };
  for(const k of open?[0]:[0,3])facet([P(1,1,k),P(2,1,k),P(2,2,k),P(1,2,k)]);
  for(const i of [0,3])facet([P(i,1,1),P(i,2,1),P(i,2,2),P(i,1,2)]);
  for(const j of [0,3])facet([P(1,j,1),P(2,j,1),P(2,j,2),P(1,j,2)]);
  if(!b)return this;
  // Chamfers catch the light the way a real moulded edge does.
  const pairs=[[0,1],[3,2]];
  for(const [i,ii]of pairs)for(const [j,jj]of pairs){
   facet([P(i,jj,1),P(i,jj,2),P(ii,j,2),P(ii,j,1)]);
   for(const [k,kk]of pairs)facet([P(i,jj,kk),P(ii,j,kk),P(ii,jj,k)]);
  }
  for(const [k,kk]of pairs){
   for(const [i,ii]of pairs)facet([P(i,1,kk),P(i,2,kk),P(ii,2,k),P(ii,1,k)]);
   for(const [j,jj]of pairs)facet([P(1,j,kk),P(2,j,kk),P(2,jj,k),P(1,jj,k)]);
  }
  return this;
 }
 // Rings of equal length joined side by side, bottom to top. Used for moulded bodies.
 loft(rings,{bottom=true,top=true,smooth=false}={}){
  const n=rings[0].length;
  for(let r=0;r+1<rings.length;r++){
   const a=rings[r],b=rings[r+1];
   for(let i=0;i<n;i++){
    const j=(i+1)%n;
    if(smooth){
     const side=k=>{const p=(k+n-1)%n,q=(k+1)%n;return unit(cross(sub(a[q],a[p]),sub(b[k],a[k])));};
     const ids=[this.vertex(a[i],side(i)),this.vertex(a[j],side(j)),this.vertex(b[j],side(j)),this.vertex(b[i],side(i))];
     this.tri(ids[0],ids[1],ids[2]);this.tri(ids[0],ids[2],ids[3]);
    }else this.face([a[i],a[j],b[j],b[i]]);
   }
  }
  if(bottom)this.cap(rings[0],-1);
  if(top)this.cap(rings.at(-1),1);
  return this;
 }
 // A flat polygon closing a ring, facing up or down.
 cap(ring,side){
  const flat=ring.map(p=>[p[0],p[1]]),normal=[0,0,side],ids=ring.map(p=>this.vertex(p,normal));
  for(const [a,b,c]of triangulate(flat))side>0?this.tri(ids[a],ids[b],ids[c]):this.tri(ids[a],ids[c],ids[b]);
  return this;
 }
 // An outline extruded from z0 to z1.
 prism(outline,z0,z1,{bevel=0,top=true,bottom=true}={}){
  const ring=(z,inset)=>insetPolygon(outline,inset).map(([x,y])=>[x,y,z]);
  const rings=bevel?[ring(z0,bevel),ring(z0+bevel,0),ring(z1-bevel,0),ring(z1,bevel)]:[ring(z0,0),ring(z1,0)];
  return this.loft(rings,{top,bottom});
 }
 // A profile in the x-z plane carried along y, smooth along the curve.
 ribbon(profile,y0,y1){
  const normals=profile.map((p,i)=>{const a=profile[Math.max(0,i-1)],b=profile[Math.min(profile.length-1,i+1)],dx=b[0]-a[0],dz=b[1]-a[1],m=Math.hypot(dx,dz)||1;return [dz/m,0,-dx/m];});
  for(let i=0;i+1<profile.length;i++){
   const [ax,az]=profile[i],[bx,bz]=profile[i+1],na=normals[i],nb=normals[i+1];
   const ids=[this.vertex([ax,y0,az],na),this.vertex([bx,y0,bz],nb),this.vertex([bx,y1,bz],nb),this.vertex([ax,y1,az],na)];
   this.tri(ids[0],ids[1],ids[2]);this.tri(ids[0],ids[2],ids[3]);
  }
  return this;
 }
 // A flat rectangle with a round hole, for screws and sockets sunk into a body.
 plate(x0,y0,x1,y1,z,cx,cy,r,{depth=0,sides=28}={}){
  const corners=[[x1,y1],[x0,y1],[x0,y0],[x1,y0]].map(([x,y])=>Math.atan2(y-cy,x-cx)),angles=[];
  for(let i=0;i<sides;i++)angles.push(-Math.PI+2*Math.PI*i/sides);
  angles.push(...corners);
  angles.sort((a,b)=>a-b);
  const edge=a=>{
   const c=Math.cos(a),s=Math.sin(a);
   const tx=c>0?(x1-cx)/c:c<0?(x0-cx)/c:Infinity,ty=s>0?(y1-cy)/s:s<0?(y0-cy)/s:Infinity,t=Math.min(tx,ty);
   return [cx+c*t,cy+s*t,z];
  };
  for(let i=0;i<angles.length;i++){
   const a=angles[i],b=angles[(i+1)%angles.length];
   this.face([[cx+Math.cos(a)*r,cy+Math.sin(a)*r,z],edge(a),edge(b),[cx+Math.cos(b)*r,cy+Math.sin(b)*r,z]],[0,0,1]);
  }
  if(depth){
   for(let i=0;i<sides;i++){
    const a=2*Math.PI*i/sides,b=2*Math.PI*(i+1)/sides,na=[-Math.cos(a),-Math.sin(a),0],nb=[-Math.cos(b),-Math.sin(b),0];
    const p=(t,h)=>[cx+Math.cos(t)*r,cy+Math.sin(t)*r,h];
    const ids=[this.vertex(p(a,z),na),this.vertex(p(b,z),nb),this.vertex(p(b,z-depth),nb),this.vertex(p(a,z-depth),na)];
    this.tri(ids[0],ids[1],ids[2]);this.tri(ids[0],ids[2],ids[3]);
   }
  }
  return this;
 }
 // Turned around the z axis through (cx,cy). Sharp corners in the profile stay sharp.
 lathe(cx,cy,profile,{sides=28,painter=null}={}){
  const segments=[];
  for(let i=0;i+1<profile.length;i++){const a=profile[i],b=profile[i+1],dr=b[0]-a[0],dz=b[1]-a[1],m=Math.hypot(dr,dz);if(m>1e-9)segments.push({a,b,n:[dz/m,-dr/m]});}
  const blend=(p,q)=>p.n[0]*q.n[0]+p.n[1]*q.n[1]>.82?[(p.n[0]+q.n[0])/2,(p.n[1]+q.n[1])/2]:null;
  segments.forEach((s,i)=>{
   const na=(i&&blend(segments[i-1],s))||s.n,nb=(i+1<segments.length&&blend(s,segments[i+1]))||s.n;
   for(let k=0;k<sides;k++){
    const t0=2*Math.PI*k/sides,t1=2*Math.PI*(k+1)/sides,c0=Math.cos(t0),s0=Math.sin(t0),c1=Math.cos(t1),s1=Math.sin(t1);
    if(painter){const name=painter((t0+t1)/2,(s.a[1]+s.b[1])/2);if(name)this.use(name);}
    const p=(c,sn,q)=>[cx+c*q[0],cy+sn*q[0],q[1]],n=(c,sn,q)=>[c*q[0],sn*q[0],q[1]];
    const ids=[this.vertex(p(c0,s0,s.a),n(c0,s0,na)),this.vertex(p(c1,s1,s.a),n(c1,s1,na)),this.vertex(p(c1,s1,s.b),n(c1,s1,nb)),this.vertex(p(c0,s0,s.b),n(c0,s0,nb))];
    this.tri(ids[0],ids[1],ids[2]);this.tri(ids[0],ids[2],ids[3]);
   }
  });
  return this;
 }
 cylinder(cx,cy,z0,z1,r,{sides=24,bevel=0}={}){
  const b=Math.min(bevel,r*.4,(z1-z0)/2.2);
  return this.lathe(cx,cy,b?[[0,z0],[r-b,z0],[r,z0+b],[r,z1-b],[r-b,z1],[0,z1]]:[[0,z0],[r,z0],[r,z1],[0,z1]],{sides});
 }
 // A round bar between two points.
 rod(a,b,r,{sides=12,caps=true}={}){
  const axis=sub(b,a),length=Math.hypot(...axis);
  if(length<1e-9)return this;
  const z=unit(axis),seed=Math.abs(z[2])<.9?[0,0,1]:[1,0,0],x=unit(cross(seed,z)),y=cross(z,x);
  return this.within([...x,...y,...z,...a],()=>this.lathe(0,0,caps?[[0,0],[r,0],[r,length],[0,length]]:[[r,0],[r,length]],{sides}));
 }
 // A section carried along a path lying in a plane; `side` is that plane's normal.
 // Section points are [across the plane, along side].
 sweep(path,section,{side=[0,1,0],caps=true}={}){
  const n=section.length,rings=[];
  for(let i=0;i<path.length;i++){
   const back=i?unit(sub(path[i],path[i-1])):null,front=i+1<path.length?unit(sub(path[i+1],path[i])):null;
   const tangent=unit(add(back||front,front||back)),lift=unit(cross(tangent,side));
   rings.push({at:path[i],tangent,lift,stretch:back&&front?1/Math.max(.4,dot(back,tangent)):1});
  }
  const point=(r,q)=>add(r.at,add(scale(r.lift,q[0]*r.stretch),scale(side,q[1])));
  const normals=section.map((q,i)=>{const p=section[(i+1)%n],dx=p[0]-q[0],dy=p[1]-q[1],m=Math.hypot(dx,dy)||1;return [dy/m,-dx/m];});
  const round=n>6;
  const direction=(r,k)=>{const v=round?section[k]:normals[k],m=Math.hypot(v[0],v[1])||1;return unit(add(scale(r.lift,v[0]/m),scale(side,v[1]/m)));};
  for(let i=0;i+1<rings.length;i++){
   const a=rings[i],b=rings[i+1];
   for(let k=0;k<n;k++){
    const l=(k+1)%n,na=direction(a,k),nb=direction(b,k),ma=round?direction(a,l):na,mb=round?direction(b,l):nb;
    const ids=[this.vertex(point(a,section[k]),na),this.vertex(point(a,section[l]),ma),this.vertex(point(b,section[l]),mb),this.vertex(point(b,section[k]),nb)];
    this.tri(ids[0],ids[1],ids[2]);this.tri(ids[0],ids[2],ids[3]);
   }
  }
  if(caps)for(const [r,d]of [[rings[0],-1],[rings.at(-1),1]]){
   const normal=scale(r.tangent,d),ids=section.map(q=>this.vertex(point(r,q),normal));
   for(let i=1;i+1<ids.length;i++)this.tri(ids[0],ids[i],ids[i+1]);
  }
  return this;
 }
 // A flat strip of metal, as a lead is, along a path.
 strip(path,width,thickness,options){const w=width/2,t=thickness/2;return this.sweep(path,[[-t,-w],[-t,w],[t,w],[t,-w]],options);}
 wire(path,radius,options){const section=[];for(let i=0;i<10;i++){const a=2*Math.PI*i/10;section.push([Math.cos(a)*radius,Math.sin(a)*radius]);}return this.sweep(path,section,options);}
 // Pieces of finished geometry dropped in as they are: for models read from a file.
 merge(part){
  const base=this.position.length/3;
  for(let i=0;i<part.position.length;i++)this.position.push(part.position[i]);
  for(let i=0;i<part.normal.length;i++)this.normal.push(part.normal[i]);
  for(let i=0;i<part.color.length;i++)this.color.push(part.color[i]);
  for(let i=0;i<part.surface.length;i++)this.surface.push(part.surface[i]);
  for(let i=0;i<part.index.length;i++)this.index.push(part.index[i]+base);
  for(let i=0;i<(part.clear?.length||0);i++)this.clear.push(part.clear[i]+base);
  return this;
 }
 finish(){
  const position=Float32Array.from(this.position);
  let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
  for(let i=0;i<position.length;i+=3){const x=position[i],y=position[i+1],z=position[i+2];if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;if(z<z0)z0=z;if(z>z1)z1=z;}
  return {position,normal:Float32Array.from(this.normal),color:Uint8Array.from(this.color),surface:Uint8Array.from(this.surface),index:Uint32Array.from(this.index),clear:Uint32Array.from(this.clear),bounds:[x0,y0,z0,x1,y1,z1]};
 }
}
// Moves every edge of a counter-clockwise outline inwards. Enough for package bodies.
export function insetPolygon(points,d){
 if(!d)return points.map(p=>[p[0],p[1]]);
 const n=points.length;
 let area=0;
 for(let i=0;i<n;i++){const a=points[i],b=points[(i+1)%n];area+=a[0]*b[1]-b[0]*a[1];}
 const s=area>0?1:-1;
 return points.map((p,i)=>{
  const a=points[(i+n-1)%n],b=points[(i+1)%n];
  const u=[p[0]-a[0],p[1]-a[1]],v=[b[0]-p[0],b[1]-p[1]],lu=Math.hypot(...u)||1,lv=Math.hypot(...v)||1;
  const nu=[-u[1]/lu*s,u[0]/lu*s],nv=[-v[1]/lv*s,v[0]/lv*s],m=[nu[0]+nv[0],nu[1]+nv[1]],l=Math.hypot(...m)||1,k=d/Math.max(.35,(m[0]*nu[0]+m[1]*nu[1])/l);
  return [p[0]+m[0]/l*k,p[1]+m[1]/l*k];
 });
}
// A rectangle with rounded corners, counter-clockwise.
export function roundedRect(x0,y0,x1,y1,r,steps=4){
 const out=[],q=Math.min(r,(x1-x0)/2,(y1-y0)/2);
 for(const [cx,cy,start]of [[x1-q,y0+q,-90],[x1-q,y1-q,0],[x0+q,y1-q,90],[x0+q,y0+q,180]])
  for(let i=0;i<=steps;i++){const a=(start+90*i/steps)*Math.PI/180;out.push([cx+Math.cos(a)*q,cy+Math.sin(a)*q]);}
 return out;
}
