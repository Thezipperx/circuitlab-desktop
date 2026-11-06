// Minimal Gerber and Excellon reader for tests: enough of RS-274X to rasterize what
// KiCad and CircuitLab write, so two sets of files can be compared by area.
export function parseGerber(text){
 const ops=[],apertures=new Map();
 let scale=1e-6,current=null,x=0,y=0,region=null,dark=true;
 const statements=text.replace(/\r?\n/g,'').split('*').map(s=>s.replace(/^%+/,'').replace(/%+$/,''));
 for(const raw of statements){
  const s=raw.trim();
  if(!s||s.startsWith('G04')||s.startsWith('TF')||s.startsWith('TA')||s.startsWith('TO')||s.startsWith('TD'))continue;
  let m;
  if((m=/^FSLAX(\d)(\d)Y/.exec(s))){scale=10**-Number(m[2]);continue;}
  if((m=/^ADD(\d+)([A-Z]),?(.*)$/.exec(s))){const p=m[3].split('X').map(Number);apertures.set(Number(m[1]),{type:m[2],p});continue;}
  if(s==='G36'){region=[];continue;}
  if(s==='G37'){if(region&&region.length>2)ops.push({kind:'region',pts:region,dark});region=null;continue;}
  if(s==='LPD'){dark=true;continue;}
  if(s==='LPC'){dark=false;continue;}
  if((m=/^D(\d+)$/.exec(s))&&Number(m[1])>=10){current=apertures.get(Number(m[1]));continue;}
  if((m=/^(?:G0?1)?(?:X(-?\d+))?(?:Y(-?\d+))?(?:I-?\d+)?(?:J-?\d+)?D0?([123])$/.exec(s))){
   const nx=m[1]!==undefined?Number(m[1])*scale:x,ny=m[2]!==undefined?Number(m[2])*scale:y,d=Number(m[3]);
   if(region){if(d===2){if(region.length>2)ops.push({kind:'region',pts:region,dark});region=[{x:nx,y:ny}];}else region.push({x:nx,y:ny});}
   else if(d===1)ops.push({kind:'line',a:{x,y},b:{x:nx,y:ny},ap:current,dark});
   else if(d===3)ops.push({kind:'flash',x:nx,y:ny,ap:current,dark});
   x=nx;y=ny;
  }
 }
 return ops;
}
export function bounds(ops){
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 const add=(x,y)=>{if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;};
 for(const o of ops){if(o.kind==='region')for(const p of o.pts)add(p.x,p.y);else if(o.kind==='line'){add(o.a.x,o.a.y);add(o.b.x,o.b.y);}else add(o.x,o.y);}
 return {minX,minY,maxX,maxY};
}
export function rasterize(ops,box,step){
 const w=Math.ceil((box.maxX-box.minX)/step)+1,h=Math.ceil((box.maxY-box.minY)/step)+1,grid=new Uint8Array(w*h);
 const set=(i,j,v)=>{if(i>=0&&j>=0&&i<w&&j<h)grid[j*w+i]=v;};
 const px=x=>(x-box.minX)/step,py=y=>(y-box.minY)/step;
 const capsule=(a,b,r,v)=>{
  const i0=Math.floor(px(Math.min(a.x,b.x)-r)),i1=Math.ceil(px(Math.max(a.x,b.x)+r)),j0=Math.floor(py(Math.min(a.y,b.y)-r)),j1=Math.ceil(py(Math.max(a.y,b.y)+r)),dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy;
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
   const x=box.minX+i*step,y=box.minY+j*step;
   let t=l?((x-a.x)*dx+(y-a.y)*dy)/l:0;t=t<0?0:t>1?1:t;
   if((x-a.x-t*dx)**2+(y-a.y-t*dy)**2<=r*r)set(i,j,v);
  }
 };
 const box2=(cx,cy,sx,sy,v)=>{for(let j=Math.ceil(py(cy-sy/2));j<=Math.floor(py(cy+sy/2));j++)for(let i=Math.ceil(px(cx-sx/2));i<=Math.floor(px(cx+sx/2));i++)set(i,j,v);};
 const region=(pts,v)=>{
  let y0=Infinity,y1=-Infinity;
  for(const p of pts){if(p.y<y0)y0=p.y;if(p.y>y1)y1=p.y;}
  for(let j=Math.ceil(py(y0));j<=Math.floor(py(y1));j++){
   const y=box.minY+j*step,xs=[];
   for(let k=0,m=pts.length-1;k<pts.length;m=k++){const a=pts[k],b=pts[m];if((a.y>y)!==(b.y>y))xs.push(a.x+(y-a.y)*(b.x-a.x)/(b.y-a.y));}
   xs.sort((p,q)=>p-q);
   for(let k=0;k+1<xs.length;k+=2)for(let i=Math.ceil(px(xs[k]));i<=Math.floor(px(xs[k+1]));i++)set(i,j,v);
  }
 };
 for(const o of ops){
  const v=o.dark?1:0;
  if(o.kind==='region')region(o.pts,v);
  else{
   const ap=o.ap;
   if(!ap)continue;
   if(o.kind==='line')capsule(o.a,o.b,(ap.p[0]||0)/2,v);
   else if(ap.type==='C')capsule({x:o.x,y:o.y},{x:o.x,y:o.y},ap.p[0]/2,v);
   else if(ap.type==='R')box2(o.x,o.y,ap.p[0],ap.p[1],v);
   else if(ap.type==='O'){const [w,hh]=ap.p,r=Math.min(w,hh)/2,dx=Math.max(0,w/2-r),dy=Math.max(0,hh/2-r);capsule({x:o.x-dx,y:o.y-dy},{x:o.x+dx,y:o.y+dy},r,v);}
  }
 }
 return {grid,w,h};
}
export function difference(a,b){
 let onlyA=0,onlyB=0,both=0;
 for(let i=0;i<a.grid.length;i++){if(a.grid[i]&&b.grid[i])both++;else if(a.grid[i])onlyA++;else if(b.grid[i])onlyB++;}
 return {onlyA,onlyB,both};
}
export function parseDrill(text){
 const tools=new Map(),holes=[];
 let tool=0;
 for(const line of text.split(/\r?\n/)){
  let m;
  if((m=/^T(\d+)C([\d.]+)/.exec(line))){tools.set(Number(m[1]),Number(m[2]));continue;}
  if((m=/^T(\d+)$/.exec(line))){tool=Number(m[1]);continue;}
  if((m=/^X(-?[\d.]+)Y(-?[\d.]+)(?:G85X-?[\d.]+Y-?[\d.]+)?$/.exec(line)))holes.push({x:Number(m[1]),y:Number(m[2]),d:tools.get(tool)});
 }
 return holes;
}
