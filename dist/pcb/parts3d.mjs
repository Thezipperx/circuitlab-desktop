// Built-in 3D models. Each family is drawn from the footprint itself (pads, fabrication
// outline, the dimensions KiCad writes in the name), so a model fits every variant of its
// package and needs no file. Leads end on their pads by construction.
import {Mesh,bendPath,roundedRect} from './mesh3d.mjs';

const num=(text,re,fallback=0)=>{const m=re.exec(text);return m?Number(m[1].replace('p','.')):fallback;};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const box=(x0,y0,x1,y1)=>({x0,y0,x1,y1,w:x1-x0,h:y1-y0,cx:(x0+x1)/2,cy:(y0+y1)/2});
function extent(points){
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 for(const [x,y]of points){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}
 return x0===Infinity?null:box(x0,y0,x1,y1);
}
// A footprint in the frame of its model: y up the board, as seen with the part on top.
export function readPlan(fp){
 const sign=fp.layer==='B.Cu'?1:-1;
 const pads=fp.pads.filter(p=>p.type!=='np_thru_hole'&&p.layers.some(l=>l.endsWith('.Cu'))).map(p=>{
  const quarter=(((Math.round((p.angle-fp.rot)/90))%2)+2)%2===1,w=quarter?p.h:p.w,h=quarter?p.w:p.h;
  return {number:p.number,x:p.x,y:sign*p.y,w,h,long:Math.max(w,h),short:Math.min(w,h),through:p.type==='thru_hole',drill:p.drill?.w||p.drill||0};
 });
 const on=re=>{
  const out=[];
  for(const g of fp.graphics)if(re.test(g.layer)){
   if(g.kind==='circle'){out.push([g.c.x-g.r,sign*g.c.y],[g.c.x+g.r,sign*g.c.y],[g.c.x,sign*(g.c.y-g.r)],[g.c.x,sign*(g.c.y+g.r)]);continue;}
   for(const p of [g.a,g.b,g.m,...(g.pts||[])])if(p)out.push([p.x,sign*p.y]);
  }
  return extent(out);
 };
 const span=extent(pads.flatMap(p=>[[p.x-p.w/2,p.y-p.h/2],[p.x+p.w/2,p.y+p.h/2]]));
 const name=fp.lib.split(':').pop()||'',lib=fp.lib.split(':')[0]||'';
 return {id:fp.lib,name,lib,pads,fab:on(/\.Fab$/),court:on(/\.CrtYd$/),span,value:String(fp.value||''),ref:String(fp.ref||'')};
}
const body=plan=>plan.fab||plan.court||plan.span||box(-1,-1,1,1);
const order=plan=>plan.pads.slice().sort((a,b)=>String(a.number).localeCompare(String(b.number),undefined,{numeric:true}));
// The two ends of a two-terminal part, and the turn that lays it along x.
function ends(plan){
 const list=order(plan),a=list[0],b=list.at(-1);
 if(!a||a===b)return {cx:body(plan).cx,cy:body(plan).cy,angle:0,length:0};
 return {cx:(a.x+b.x)/2,cy:(a.y+b.y)/2,angle:Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI+0,length:Math.hypot(b.x-a.x,b.y-a.y),a,b};
}
// A flat prism whose outline lies in the x-z plane.
const inXZ=(b,outline,y0,y1)=>b.within([1,0,0,0,0,1,0,-1,0,0,0,0],()=>b.prism(outline,-y1,-y0));
// The meniscus of solder at the end of a terminal: rises from the pad to `h`.
function fillet(b,x,w,h,toe,dir){
 const curve=[];
 for(let i=0;i<=10;i++){const t=i/10;curve.push([x+dir*toe*Math.pow(t,1.5),h*Math.pow(1-t,1.7)]);}
 b.use('solder').ribbon(dir>0?curve:curve.slice().reverse(),-w/2,w/2);
 // Its two sides.
 for(const y of [-w/2,w/2])b.face([[x,y,0],...curve.map(([cx,cz])=>[cx,y,cz])],[0,Math.sign(y),0]);
}
function mark(b,x,y,z,w,h,options={}){(b.marks||=[]).push({x,y,z,w,h,...options});}
function pin1Dot(b,x,y,z,r=.28){
 b.use('charcoal').lathe(x,y,[[0,z-.012],[r*.82,z-.012],[r,z+.02]],{sides:16});
}
// A moulded body with its parting line and draft.
function moulded(b,r,z0,z1,{material='epoxy',draft=.07,corner=.05,top='epoxyTop'}={}){
 const h=z1-z0,mid=z0+h*.42,d=Math.min(draft,h*.25,r.w*.1,r.h*.1);
 const ring=(z,inset)=>{const c=Math.min(corner,(r.w-2*inset)/4,(r.h-2*inset)/4),x0=r.x0+inset,y0=r.y0+inset,x1=r.x1-inset,y1=r.y1-inset;return [[x0+c,y0,z],[x1-c,y0,z],[x1,y0+c,z],[x1,y1-c,z],[x1-c,y1,z],[x0+c,y1,z],[x0,y1-c,z],[x0,y0+c,z]];};
 b.use(material).loft([ring(z0,d*.8),ring(mid-.02,0),ring(mid+.02,0),ring(z1-.015,d)],{top:false});
 b.use(top).loft([ring(z1-.015,d),ring(z1,d+.02)],{bottom:false});
}
// A gull-wing lead, from the side of the body to the middle of its pad. Local +x is outwards.
function gull(b,pad,dirDegrees,reach,zExit,{width,thickness=.15,foot}={}){
 const t=thickness,f=foot||Math.max(.35,pad.long*.42),w=width||Math.max(.16,pad.short*.62),rise=zExit;
 const knee=Math.max(reach*.34,.05),drop=clamp(reach-f*.5-knee,.02,reach);
 const path=bendPath([[-reach-.05,0,rise],[-reach+knee,0,rise],[-reach+knee+drop,0,t/2],[f*.62,0,t/2]],Math.min(.22,rise*.4),4);
 b.at(pad.x,pad.y,0,()=>{
  b.use('tin').strip(path,w,t);
  b.use('solder').box(f*.62-.02,-w/2-.04,0,f*.62+.1,w/2+.04,t*.9,.03);
 },dirDegrees);
}
// Which way a pad leaves a rectangular body, and how far it is from it.
function outward(pad,r){
 const gaps=[[r.x0-pad.x,180],[pad.x-r.x1,0],[r.y0-pad.y,-90],[pad.y-r.y1,90]].sort((p,q)=>q[0]-p[0]);
 return {gap:gaps[0][0],angle:gaps[0][1]};
}
// A package with leads on its sides. Pads inside the outline are thermal pads, under the body.
function leaded(b,plan,{h=1.65,standoff=.1,thickness=.17,material='epoxy',exit,dot=true,draft=.09}={}){
 const r=body(plan);
 moulded(b,r,standoff,h,{material,draft});
 const zExit=exit??(standoff+(h-standoff)*.42);
 for(const pad of plan.pads){
  const {gap,angle}=outward(pad,r);
  if(gap<-pad.long*.42)continue;
  gull(b,pad,angle,Math.max(gap,.02),zExit,{thickness});
 }
 if(dot){const k=Math.min(.55,Math.min(r.w,r.h)*.18),p=order(plan)[0],x=p&&p.x<r.cx?r.x0+k+.12:r.x1-k-.12,y=p&&p.y>r.cy?r.y1-k-.12:r.y0+k+.12;pin1Dot(b,x,y,h,Math.min(.32,k*.6));}
 mark(b,r.cx,r.cy,h,r.w*.72,r.h*.5,{turn:r.h>r.w*1.1?90:0,text:'value'});
}
// Straight legs under a through-hole part.
function legs(b,plan,{z=.4,r=null,material='tin',below=2.2,square=false}={}){
 for(const p of plan.pads){
  if(!p.through)continue;
  const q=r??clamp(p.drill*.36,.2,.6);
  b.use(material);
  if(square)b.box(p.x-q,p.y-q,-below,p.x+q,p.y+q,z,.03);else b.cylinder(p.x,p.y,-below,z,q,{sides:10,bevel:.05});
 }
}
const hole=(b,x,y,z,r)=>b.use('cavity').cylinder(x,y,z-.2,z+.02,r,{sides:20});

// ---- passive chips -------------------------------------------------------------------
const chipHeights={'0201':.23,'0402':.35,'0603':.45,'0805':.5,'1206':.55,'1210':.55,'1806':.55,'1812':.55,'2010':.55,'2512':.55,'2816':.6,'4020':.6};
function chipFrame(b,plan,L,W,draw){
 const e=ends(plan);
 b.at(e.cx,e.cy,0,()=>draw(L||Math.max(.6,e.length*1.05),W||1),e.angle);
}
const metric=name=>{const m=/_(\d{2})(\d{2})Metric/.exec(name);return m?[Number(m[1])/10,Number(m[2])/10]:[0,0];};
function chipResistor(b,plan,imperial){
 const [L,W]=metric(plan.name),H=chipHeights[imperial]||.55;
 chipFrame(b,plan,L,W,(l,w)=>{
  const e=Math.min(.5,l*.2),g=.03;
  b.use('alumina').box(-l/2+e*.4,-w/2,g,l/2-e*.4,w/2,H*.72,.015);
  b.use('overcoat').box(-l/2+e*.86,-w/2+.03,H*.7,l/2-e*.86,w/2-.03,H,.035);
  b.use('tin');
  b.box(-l/2,-w/2-.012,g-.02,-l/2+e,w/2+.012,H*.92,.04);b.box(l/2-e,-w/2-.012,g-.02,l/2,w/2+.012,H*.92,.04);
  fillet(b,-l/2,w*.92,H*.62,Math.min(.4,l*.17),-1);fillet(b,l/2,w*.92,H*.62,Math.min(.4,l*.17),1);
  if(l>=1.5)mark(b,0,0,H,l*.5,w*.5,{text:'code',color:'#e8e8e4'});
 });
}
function chipCapacitor(b,plan,{material='ceramic',cap='nickel'}={}){
 const [L,W]=metric(plan.name);
 chipFrame(b,plan,L,W,(l,w)=>{
  const H=Math.min(w*.92,clamp(l*.5,.3,2.2)),e=Math.min(.55,l*.22);
  b.use(material).box(-l/2+e*.6,-w/2+.012,.03,l/2-e*.6,w/2-.012,H-.012,.05);
  b.use(cap);
  b.box(-l/2,-w/2,.01,-l/2+e,w/2,H,.07);b.box(l/2-e,-w/2,.01,l/2,w/2,H,.07);
  fillet(b,-l/2,w*.92,H*.56,Math.min(.4,l*.17),-1);fillet(b,l/2,w*.92,H*.56,Math.min(.4,l*.17),1);
 });
}
function chipLed(b,plan){
 const [L,W]=metric(plan.name),lens=ledLens(plan);
 chipFrame(b,plan,L,W,(l,w)=>{
  const H=clamp(w*.72,.35,.9),e=Math.min(.42,l*.2);
  b.use('white').box(-l/2+e*.5,-w/2,.02,l/2-e*.5,w/2,H*.5,.03);
  b.use(lens).box(-l/2+e*.8,-w/2+.03,H*.5,l/2-e*.8,w/2-.03,H,.1);
  b.use('gold');b.box(-l/2,-w/2,.01,-l/2+e,w/2,H*.42,.03);b.box(l/2-e,-w/2,.01,l/2,w/2,H*.42,.03);
  fillet(b,-l/2,w*.9,H*.3,.28,-1);fillet(b,l/2,w*.9,H*.3,.28,1);
 });
}
function ledLens(plan){
 const text=(plan.value+' '+plan.name).toLowerCase();
 if(/red|rojo|roja/.test(text))return 'lensRed';
 if(/green|verde/.test(text))return 'lensGreen';
 if(/blue|azul/.test(text))return 'lensBlue';
 if(/yellow|amarillo|amarilla|amber|ambar|naranja/.test(text))return 'lensYellow';
 if(/white|blanco|blanca/.test(text))return 'lensWhite';
 return 'lensRed';
}
function tantalum(b,plan,code,height){
 const L=Number(code.slice(0,2))/10,W=Number(code.slice(2,4))/10,H=height?height/10:W*.9;
 chipFrame(b,plan,L,W,(l,w)=>{
  const r=box(-l/2+.2,-w/2,l/2-.2,w/2);
  moulded(b,r,.08,H,{material:'tantalum',top:'tantalum',draft:.1,corner:.08});
  b.use('brown').box(-l/2+.34,-w/2+.12,H-.002,-l/2+.34+l*.15,w/2-.12,H+.02);
  for(const s of [-1,1]){b.use('tin').box(s>0?l/2-.55:-l/2,-w*.3,0,s>0?l/2:-l/2+.55,w*.3,.12,.02);fillet(b,s*l/2,w*.6,.35,.3,s);}
  mark(b,l*.06,0,H,l*.56,w*.5,{text:'value',color:'#3a2a10'});
 });
}
function smdElectrolytic(b,plan,D,H){
 const r=D/2,base=D+.3;
 const e=ends(plan);
 b.at(e.cx,e.cy,0,()=>{
  b.use('black').box(-base/2,-base/2,0,base/2,base/2,1.15,.1);
  for(const s of [-1,1])b.use('white').box(s>0?base/2-1:-base/2,-base/2+.1,1.145,s>0?base/2:-base/2+1,base/2-.1,1.17);
  b.use('aluminum').lathe(0,0,[[r*.98,1.1],[r,1.3],[r,1.32],[r*.965,1.45],[r,1.6],[r,H-.3],[r-.14,H-.08],[r-.3,H],[0,H]],{sides:36,painter:(a,z)=>z>H-.09&&Math.cos(a)<-.15?'sleeve':'aluminum'});
  for(const s of [-1,1]){b.use('tin').box(s>0?base/2-.2:-base/2-.5,-.3,0,s>0?base/2+.5:-base/2+.2,.3,.14,.03);fillet(b,s*(base/2+.5),.6,.26,.32,s);}
  vent(b,r*.82,H);
  mark(b,-r*.42,0,H,r*.92,r*.7,{text:'value',color:'#16171a',turn:0});
 },e.angle);
}
function vent(b,r,z){
 b.use('darkSteel');
 b.box(-r,-.035,z-.002,r,.035,z+.012);b.box(-.035,-r,z-.002,.035,r,z+.012);
}
function powerInductor(b,plan,height){
 const r=body(plan),h=height||Math.max(.9,Math.min(r.w,r.h)*.6);
 b.use('ferrite').box(r.x0,r.y0,.04,r.x1,r.y1,h*.9,Math.min(.25,h*.2));
 b.use('ferrite').lathe(r.cx,r.cy,[[Math.min(r.w,r.h)*.47,h*.86],[Math.min(r.w,r.h)*.45,h],[0,h]],{sides:32});
 for(const p of plan.pads){b.use('tin').box(p.x-p.w*.42,p.y-p.h*.42,0,p.x+p.w*.42,p.y+p.h*.42,.08,.02);}
 mark(b,r.cx,r.cy,h,r.w*.6,r.h*.4,{text:'value',color:'#c9cbce'});
}

// ---- diodes and small transistors ----------------------------------------------------
function smdDiode(b,plan,{h,standoff=.08,lead=.15}={}){
 const r=body(plan),e=ends(plan),H=h||Math.min(r.h*.74,2.3);
 moulded(b,r,standoff,H,{draft:.08});
 for(const pad of plan.pads){const {gap,angle}=outward(pad,r);gull(b,{...pad,long:Math.max(pad.long,.8)},angle,Math.max(gap,.02),H*.42,{thickness:lead,width:Math.min(pad.short*.66,r.h*.56)});}
 // KiCad numbers the cathode 1.
 const k=e.a;if(k){const left=k.x<r.cx,w=r.w*.13;b.use('sleeveStripe').box(left?r.x0+r.w*.12:r.x1-r.w*.12-w,r.y0+.09,H-.002,left?r.x0+r.w*.12+w:r.x1-r.w*.12,r.y1-.09,H+.02);}
 if(r.w>3)mark(b,r.cx+r.w*.07,r.cy,H,r.w*.5,r.h*.42,{text:'value'});
}
const melf=(b,plan,D)=>{
 const e=ends(plan),L=Math.max(e.length*.86,1.6);
 b.at(e.cx,e.cy,0,()=>b.aligned([-L/2,0,D/2],[1,0,0],[0,0,1],()=>{
  b.use('glass').rod([0,0,0],[L,0,0],D/2,{sides:16});
  for(const s of [0,L-.45]){b.use('tin').rod([s,0,0],[s+.45,0,0],D/2+.02,{sides:16});}
  b.use('black').rod([.5,0,0],[.62,0,0],D/2+.01,{sides:16});
 }),e.angle);
};
function sotTab(b,plan,{h}){
 const r=body(plan),big=plan.pads.slice().sort((p,q)=>q.w*q.h-p.w*p.h)[0];
 moulded(b,r,.08,h,{draft:.1});
 for(const pad of plan.pads){
  const {gap,angle}=outward(pad,r);
  if(pad===big){
   const s=Math.cos(angle*Math.PI/180),t=Math.sin(angle*Math.PI/180),half=(Math.abs(s)>.5?pad.h:pad.w)/2*.9,reach=Math.max(gap,0)+pad.long*.42,x0=Math.abs(s)>.5?(s>0?r.x1-.3:r.x0-reach+.2):pad.x-half,x1=Math.abs(s)>.5?(s>0?r.x1+reach-.2:r.x0+.3):pad.x+half,y0=Math.abs(s)>.5?pad.y-half:(t>0?r.y1-.3:r.y0-reach+.2),y1=Math.abs(s)>.5?pad.y+half:(t>0?r.y1+reach-.2:r.y0+.3);
   b.use('tin').box(x0,y0,0,x1,y1,.22,.03);
   continue;
  }
  gull(b,pad,angle,Math.max(gap,.02),h*.36,{thickness:.2});
 }
 mark(b,r.cx,r.cy,h,r.w*.7,r.h*.5,{text:'value',turn:r.h>r.w?90:0});
}
function feet(b,plan,r){
 for(const p of plan.pads){
  const {gap,angle}=outward(p,r);
  if(gap<-Math.max(p.long,.35)*1.1)continue;
  const s=Math.cos(angle*Math.PI/180),t=Math.sin(angle*Math.PI/180),L=Math.max(p.long*.5,.25),W=p.short*.72,side=Math.abs(s)>.5,x0=side?(s>0?r.x1-L:r.x0-.004):p.x-W/2,x1=side?(s>0?r.x1+.004:r.x0+L):p.x+W/2,y0=side?p.y-W/2:(t>0?r.y1-L:r.y0-.004),y1=side?p.y+W/2:(t>0?r.y1+.004:r.y0+L);
  b.use('tin').box(x0,y0,0,x1,y1,.14,.01);
 }
}
function noLeads(b,plan,{h=.85}={}){
 const r=body(plan);
 moulded(b,r,.03,h,{draft:.02,corner:.03});
 feet(b,plan,r);
 const k=Math.min(.42,Math.min(r.w,r.h)*.16);
 pin1Dot(b,r.x0+k+.1,r.y1-k-.1,h,k*.55);
 mark(b,r.cx,r.cy,h,r.w*.7,r.h*.46,{text:'value'});
}
function ballGrid(b,plan,{h=1.2}={}){
 const r=body(plan),gap=clamp(plan.pads[0]?.short*.5||.25,.12,.32),z=gap*1.3;
 b.use('pcbGreen').box(r.x0,r.y0,z,r.x1,r.y1,z+.3,.02);
 moulded(b,box(r.x0+.15,r.y0+.15,r.x1-.15,r.y1-.15),z+.3,h+z,{draft:.1});
 for(const p of plan.pads)b.use('solder').lathe(p.x,p.y,[[0,0],[gap*.7,0],[gap,z*.5],[gap*.7,z+.01],[0,z+.01]],{sides:10});
 pin1Dot(b,r.x0+.8,r.y1-.8,h+z,.35);
 mark(b,r.cx,r.cy,h+z,r.w*.66,r.h*.5,{text:'value'});
}

// ---- through hole semiconductors -----------------------------------------------------
function dip(b,plan){
 const r=body(plan),top=3.6,base=.55;
 moulded(b,r,base,top,{draft:.18,corner:.08});
 const rows=plan.pads.map(p=>p.x<r.cx?-1:1);
 plan.pads.forEach((p,i)=>{
  const s=rows[i],edge=s<0?r.x0:r.x1,z=base+.9;
  b.at(p.x,p.y,0,()=>{
   // Each pin is a stamped strip: shoulder, then the narrow part in the hole.
   const reach=Math.abs(p.x-edge);
   b.use('lead').strip(bendPath([[reach+.1,0,z],[.03,0,z],[.03,0,.8]],.2,4),1.5,.26,{caps:true});
   b.use('lead').box(-.13,-.25,-3.2,.19,.25,.82,.03);
  },s<0?0:180);
 });
 const firstAtTop=order(plan)[0];
 const notchY=firstAtTop&&firstAtTop.y>r.cy?r.y1:r.y0;
 const inward=notchY===r.y1?-1:1,moon=[];
 for(let i=0;i<=18;i++){const a=Math.PI*i/18;moon.push([r.cx+.62*Math.cos(a)*-inward,notchY-inward*.05+inward*.62*Math.sin(a),top+.02]);}
 b.use('cavity').face(moon,[0,0,1]);
 pin1Dot(b,r.x0+1,firstAtTop&&firstAtTop.y>r.cy?r.y1-1.3:r.y0+1.3,top,.42);
 mark(b,r.cx,r.cy,top,r.h*.7,r.w*.38,{text:'value',turn:90});
}
function to92(b,plan){
 const r=body(plan),pads=order(plan),x0=pads[0]?.x||0,x1=pads.at(-1)?.x||2.54,cx=(x0+x1)/2,R=2.4,top=8,bottom=3.2,flat=r.y0,yc=r.y1-R;
 const reach=Math.acos(clamp((flat-yc)/R,-1,1)),outline=[];
 // The round side faces up the board, the flat one down.
 for(let i=0;i<=22;i++){const a=-Math.PI/2+reach-2*reach*i/22;outline.push([cx+R*Math.cos(a),yc+R*Math.sin(a)]);}
 b.use('epoxy').prism(outline.reverse(),bottom,top,{bevel:.1});
 for(const p of plan.pads){
  const mid=(flat+r.y1)/2,x=p.x+(cx-p.x)*.45;
  b.use('tin').strip(bendPath([[p.x,p.y,-2.2],[p.x,p.y,1.2],[x,mid,2.4],[x,mid,bottom+.1]],.3,3),.42,.38,{side:norm3([p.y-mid||.0001,x-p.x||.0001,0])});
 }
 mark(b,cx,flat,(top+bottom)/2,3.4,1.2,{text:'value',face:'front'});
}
const norm3=v=>{const m=Math.hypot(...v)||1;return [v[1]/m*0+1,0,0];};
// TO-220 family, standing up or lying on its tab.
const powerSizes={'TO-220':{w:10.16,t:4.57,h:9.15,tab:1.27,total:15.8,hole:3.8,holeY:12.8},'TO-247':{w:15.9,t:5,h:20.9,tab:2,total:21,hole:3.6,holeY:15.6,solid:true},'TO-126':{w:8,t:3.2,h:11,tab:1.3,total:11,hole:3.2,holeY:7.9,solid:true},'TO-3P':{w:15.8,t:5,h:20,tab:1.8,total:21,hole:3.3,holeY:15.5,solid:true},'TO-264':{w:20,t:5,h:26,tab:2,total:26,hole:0,holeY:0,solid:true},'TO-251':{w:6.6,t:2.3,h:6.1,tab:.6,total:7,hole:0,holeY:0,solid:true},'TO-262':{w:10.2,t:4.5,h:9,tab:1.3,total:9.5,hole:0,holeY:0,solid:true}};
function powerPackage(b,plan,kind){
 const s=powerSizes[kind],pads=order(plan),lift=kind==='TO-126'?2.4:4,z0=lift,z1=z0+s.h,zt=z0+s.total;
 if(/Horizontal/.test(plan.name)){
  // Lying down: legs bend towards the board and the tab rests on it.
  const r=body(plan),up=/TabUp/.test(plan.name),y0=r.y0,y1=r.y1,padsLow=plan.pads[0]&&plan.pads[0].y<r.cy;
  const bodyEnd=padsLow?y0:y1,far=padsLow?y1:y0,moldEnd=bodyEnd+(far-bodyEnd)*.62;
  b.use('nickel').box(r.x0,Math.min(y0,y1),up?s.t-s.tab:0,r.x1,Math.max(y0,y1),up?s.t:s.tab,.04);
  moulded(b,box(r.x0,Math.min(bodyEnd,moldEnd),r.x1,Math.max(bodyEnd,moldEnd)),up?0:s.tab*.6,s.t,{draft:.1});
  if(s.hole)hole(b,r.cx,bodyEnd+(far-bodyEnd)*.81,up?s.t:s.tab,s.hole/2);
  for(const p of plan.pads)b.use('tin').strip(bendPath([[p.x,p.y,-2.2],[p.x,p.y,s.t*.42],[p.x,bodyEnd+Math.sign(far-bodyEnd)*.2,s.t*.42]],.5,5),.8,.45,{side:[1,0,0]});
  mark(b,r.cx,(bodyEnd+moldEnd)/2,s.t,r.w*.7,Math.abs(moldEnd-bodyEnd)*.3,{text:'value'});
  return;
 }
 // Standing: the metal tab is at the back, up the board.
 const r=body(plan),w=r.w,tab0=r.y1-s.tab;
 b.use('nickel').box(r.x0+(s.solid?.2:0),tab0,z0,r.x1-(s.solid?.2:0),r.y1,zt,.05);
 if(s.hole)b.use('cavity').rod([r.cx,tab0-.1,z0+s.holeY],[r.cx,r.y1+.02,z0+s.holeY],s.hole/2,{sides:20});
 const moldTop=s.solid?zt-.05:z1;
 b.use('epoxy');
 b.within([1,0,0,0,0,1,0,-1,0,0,0,0],()=>moulded(b,box(r.x0,z0,r.x1,moldTop),-tab0-.01,-r.y0,{draft:.1,corner:.1}));
 void pads;void w;
 const wide=kind==='TO-247'||kind==='TO-3P'?2:1.4;
 for(const p of plan.pads){
  b.use('tin').box(p.x-.42,p.y-.24,-2.4,p.x+.42,p.y+.24,z0*.5,.05);
  b.use('tin').box(p.x-wide/2,p.y-.24,z0*.5,p.x+wide/2,p.y+.24,z0+.3,.05);
 }
 mark(b,r.cx,r.y0,(z0+moldTop)/2,w*.72,s.h*.3,{text:'value',face:'front'});
}
function metalCan(b,plan,{d=9,h=6.5,window=false}={}){
 const r=body(plan);
 b.use('nickel').lathe(r.cx,r.cy,[[0,.4],[d/2+.5,.4],[d/2+.5,.9],[d/2,.95],[d/2,h-.2],[d/2-.15,h],[0,h]],{sides:32});
 if(window){
  b.use('cavity').cylinder(r.cx,r.cy,h-.02,h+.02,d*.33,{sides:24});
  b.use('gold').box(r.cx-d*.08,r.cy-d*.08,h+.02,r.cx+d*.08,r.cy+d*.08,h+.05);
  b.use('lensClear').lathe(r.cx,r.cy,[[d*.33,h+.02],[d*.3,h+.14],[0,h+.18]],{sides:24});
 }
 legs(b,plan,{z:.5,r:.24});
}

// ---- axial and radial parts ----------------------------------------------------------
const bandColors=['#16171a','#6b3a1e','#c8201f','#df7a1c','#e7c01f','#217a3c','#1c4fb0','#7a3db0','#8f9196','#ece9de'];
const bandFor=value=>{
 // Value to colour code, four bands.
 const m=/^\s*(\d+(?:[.,]\d+)?)\s*([RKkMmGg]?)(\d*)\s*(?:Ω|ohm)?/i.exec(String(value).replace(/R(?=\d)/i,'.').replace(/k(?=\d)/i,'.').replace(/M(?=\d)/,'.'));
 if(!m)return null;
 const suffix=/k/i.test(String(value))?1e3:/M/.test(String(value))?1e6:1,base=Number(m[1].replace(',','.'))*suffix;
 if(!Number.isFinite(base)||base<=0)return null;
 const exponent=Math.floor(Math.log10(base)),digits=Math.round(base/Math.pow(10,exponent-1));
 if(digits>=100)return [1,0,exponent];
 return [Math.floor(digits/10),digits%10,exponent-1];
};
function axialBody(b,L,D,{bands=null,material='beige',bone=true}={}){
 const r=D/2,cap=Math.min(L*.2,D*.62),neck=r*.86;
 const place=bands?bandAt(L,bands):null;
 const stripes=place?place.edges.filter(z=>z>cap*1.26&&z<L-cap*1.26).map(z=>[neck,z]):[];
 const profile=bone?[[0,0],[r*.72,0],[r*.96,L*.012],[r,cap*.45],[r*.98,cap*.92],[neck,cap*1.25],...stripes,[neck,L-cap*1.25],[r*.98,L-cap*.92],[r,L-cap*.45],[r*.96,L-L*.012],[r*.72,L],[0,L]]:[[0,0],[r*.8,0],[r,r*.25],[r,L-r*.25],[r*.8,L],[0,L]];
 b.use(material).lathe(0,0,profile,{sides:24,painter:place?((a,z)=>place(z)||material):null});
}
const bandAt=(L,bands)=>{
 const list=[];
 const at=[.3,.41,.52],w=L*.06;
 bands.slice(0,3).forEach((d,i)=>list.push({z:L*at[i],name:{rgb:hexRgb(bandColors[clamp(d,0,9)]),metal:0,rough:.38,alpha:1}}));
 list.push({z:L*.7,name:{rgb:[198,160,74],metal:1,rough:.34,alpha:1}});
 const find=z=>list.find(item=>Math.abs(z-item.z)<w/2)?.name;
 find.edges=list.flatMap(item=>[item.z-w/2,item.z+w/2]);
 return find;
};
const hexRgb=c=>{const v=parseInt(c.slice(1),16);return [v>>16&255,v>>8&255,v&255];};
function axial(b,plan,{L,D,vertical,material='beige',bands=null,bone=true,stripe=null,leadR=.3,draw=null}){
 const pads=order(plan),a=pads[0],c=pads.at(-1);
 if(!a||!c)return;
 const leadTin=(path,planeNormal)=>b.use('tin').wire(path,leadR,{side:planeNormal});
 if(vertical){
  // Stands on the first pad; the second lead comes back down beside it.
  const base=.8,top=base+L,dx=c.x-a.x,dy=c.y-a.y,len=Math.hypot(dx,dy)||1,ux=dx/len,uy=dy/len,side=[-uy,ux,0];
  b.at(a.x,a.y,base,()=>draw?draw(L):axialBody(b,L,D,{bands,material,bone}));
  if(stripe)b.use(stripe).lathe(a.x,a.y,[[D/2+.012,base+L*.68],[D/2+.012,base+L*.84]],{sides:24});
  leadTin([[a.x,a.y,-2.2],[a.x,a.y,base+.05]],[0,1,0]);
  leadTin(bendPath([[a.x,a.y,top-.05],[a.x,a.y,top+.9],[c.x,c.y,top+.9],[c.x,c.y,-2.2]],Math.min(.9,len*.4),6),side);
  return;
 }
 const e=ends(plan),z=D/2+.35,offset=-L/2;
 b.at(e.cx,e.cy,0,()=>{
  b.within([0,0,-1,0,1,0,1,0,0,offset,0,z],()=>{
   if(draw)draw(L);else axialBody(b,L,D,{bands,material,bone});
   if(stripe)b.use(stripe).lathe(0,0,[[D/2+.012,L*.09],[D/2+.012,L*.22]],{sides:24});
  });
  const half=e.length/2;
  leadTin(bendPath([[-half,0,-2.2],[-half,0,z],[-L/2+.1,0,z]],Math.min(1,z*.7),6),[0,1,0]);
  leadTin(bendPath([[L/2-.1,0,z],[half,0,z],[half,0,-2.2]],Math.min(1,z*.7),6),[0,1,0]);
 },e.angle);
}
const radialHeights={3:5,4:7,4.5:7,5:11,6.3:11,7.5:12,8:11.5,10:12.5,12.5:20,13:20,14:25,16:25,18:35.5,20:35,22:35,25:40};
function radial(b,plan,D,height){
 const r=D/2,H=height||radialHeights[D]||Math.round(D*1.6),span=plan.span,cx=span?span.cx:0,cy=span?span.cy:0;
 const minus=order(plan).at(-1),side=minus?Math.atan2(minus.y-cy,minus.x-cx):0;
 const groove=Math.max(1.1,D*.14),crimp=r*.965;
 const stripe=(a,z)=>{
  const d=Math.atan2(Math.sin(a-side),Math.cos(a-side));
  return Math.abs(d)<.5&&z>groove&&z<H-.3?'sleeveStripe':'sleeve';
 };
 b.use('rubber').cylinder(cx,cy,.25,.6,r*.92,{sides:32});
 b.use('sleeve').lathe(cx,cy,[[r*.86,.35],[r*.98,.4],[r,.6],[r,groove-.25],[crimp,groove],[r,groove+.25],[r,H-.4],[r*.985,H-.16],[r*.93,H-.03]],{sides:48,painter:stripe});
 b.use('aluminum').lathe(cx,cy,[[r*.93,H-.03],[r*.9,H-.05],[0,H-.05]],{sides:40});
 b.at(cx,cy,0,()=>vent(b,r*.72,H-.05));
 legs(b,plan,{z:.5,r:D>8?.4:.28});
 mark(b,cx,cy,H,0,0,{text:'value',wrap:{r:r+.01,z0:groove+.7,z1:H-.9,side:side+Math.PI},color:'#d7dade'});
}
function disc(b,plan,D,W,material='discCeramic'){
 const span=plan.span,cx=span?span.cx:0,cy=span?span.cy:0,z=D/2+.8,r=D/2,t=W/2;
 const pads=order(plan),angle=pads[1]?Math.atan2(pads.at(-1).y-pads[0].y,pads.at(-1).x-pads[0].x)*180/Math.PI:0;
 b.at(cx,cy,0,()=>{
  b.within([1,0,0,0,0,1,0,-1,0,0,0,z],()=>b.use(material).lathe(0,0,[[0,-t*.8],[r*.72,-t*.74],[r*.93,-t*.42],[r,0],[r*.93,t*.42],[r*.72,t*.74],[0,t*.8]],{sides:32}));
 },angle);
 for(const p of plan.pads)b.use('tin').wire(bendPath([[p.x,p.y,-2.2],[p.x,p.y,1.2],[p.x+(cx-p.x)*.22,p.y+(cy-p.y)*.22,2.4]],.5,3),.25,{side:[-(p.y-cy)||0,(p.x-cx)||1,0]});
}
function filmBox(b,plan,L,W,H,material='film'){
 const r=body(plan),h=H||Math.max(W*1.7,L*.56);
 b.at(r.cx,r.cy,0,()=>b.use(material).box(-r.w/2,-r.h/2,.3,r.w/2,r.h/2,h,.22));
 legs(b,plan,{z:.5,r:.28});
 mark(b,r.cx,r.cy,h,r.w*.76,r.h*.56,{text:'value',color:material==='film'?'#efe6d8':'#2c2e31'});
}
function ledRound(b,plan,D){
 const span=plan.span,cx=span?span.cx:0,cy=span?span.cy:0,r=D/2,lens=ledLens(plan),flange=r+.42,base=2.6,h=D>=9?13.9:D>=7?11.6:D>=5?9.2:5.6;
 const lamp=z=>{
  b.use(lens).lathe(0,0,[[0,z],[flange,z],[flange,z+.95],[r,z+1],[r,z+h-r-.2],[r*.96,z+h-r*.72],[r*.82,z+h-r*.3],[r*.5,z+h-r*.07],[0,z+h]],{sides:32});
  // The die cup and posts inside show through the lens.
  b.use('steel').cylinder(-.42,0,z+.3,z+2.4,.32,{sides:10});
  b.use('steel').box(.1,-.2,z+.3,.42,.2,z+1.8,.03);
 };
 if(/Horizontal/.test(plan.name)){
  // Bent at a right angle: it looks out along the board, Z above it and O from the pads.
  const O=num(plan.name,/_O(\d+(?:\.\d+)?)mm/),Z=num(plan.name,/_Z(\d+(?:\.\d+)?)mm/)||flange;
  b.within([1,0,0,0,0,1,0,-1,0,cx,cy-O,Z],()=>lamp(0));
  for(const p of plan.pads)b.use('tin').strip(bendPath([[p.x,p.y,-2.4],[p.x,p.y,Z],[p.x,cy-O+.1,Z]],.7,4),.5,.5,{side:[1,0,0]});
  return;
 }
 b.at(cx,cy,0,()=>lamp(base));
 for(const p of plan.pads)b.use('tin').box(p.x-.25,p.y-.25,-2.4,p.x+.25,p.y+.25,base+.3,.03);
}

// ---- connectors ----------------------------------------------------------------------
function headerPin(b,x,y,top,size,bottom=-3){
 const h=size/2;
 b.use('gold').box(x-h,y-h,bottom,x+h,y+h,top-h*.8,.03);
 b.use('gold').loft([[[x-h,y-h,top-h*.8],[x+h,y-h,top-h*.8],[x+h,y+h,top-h*.8],[x-h,y+h,top-h*.8]],[[x-h*.45,y-h*.45,top],[x+h*.45,y-h*.45,top],[x+h*.45,y+h*.45,top],[x-h*.45,y+h*.45,top]]],{bottom:false});
}
function pinHeader(b,plan,P){
 const k=P/2.54,size=clamp(.64*k,.3,.64),collar=2.54*k,top=8.5*k;
 if(/Horizontal/.test(plan.name))return pinHeaderAngled(b,plan,P,size);
 const smd=!plan.pads.some(p=>p.through);
 for(const p of plan.pads){
  const x=smd?(Math.abs(p.x)<P?p.x:p.x-Math.sign(p.x)*Math.max(0,Math.abs(p.x)-P/2)):p.x,y=p.y;
  b.use('black').box(x-P/2+.01,y-P/2+.01,smd?.3:0,x+P/2-.01,y+P/2-.01,(smd?.3:0)+collar,.16*k);
  headerPin(b,x,y,top,size,smd?.3:-3);
  if(smd){const s=Math.sign(p.x)||1;b.use('gold').box(Math.min(x,p.x+s*p.w*.4),p.y-size/2,0,Math.max(x,p.x+s*p.w*.4),p.y+size/2,.2,.02);}
 }
}
function pinHeaderAngled(b,plan,P,size){
 const k=P/2.54,r=body(plan),s=r.cx<(plan.span?.cx??0)?-1:1,columns=[...new Set(plan.pads.map(p=>Math.round(p.x*100)))].sort((a,c)=>s*(c-a)),collar=s>0?Math.min(r.x0,r.x1):Math.max(r.x0,r.x1),reach=collar+s*8.8*k;
 for(const p of plan.pads){
  const row=columns.indexOf(Math.round(p.x*100)),z=P/2+row*P;
  b.use('black').box(Math.min(collar,collar+s*P),p.y-P/2+.01,0,Math.max(collar,collar+s*P),p.y+P/2-.01,P*columns.length,.14*k);
  b.use('gold').strip(bendPath([[p.x,p.y,-3],[p.x,p.y,z],[reach,p.y,z]],.5*k,5),size,size,{side:[0,1,0]});
 }
}
function pinSocket(b,plan,P){
 const k=P/2.54,smd=!plan.pads.some(q=>q.through),rows=Number(/_(\d+)x\d+/.exec(plan.name)?.[1]||1);
 const h=/Horizontal/.test(plan.name)?0:({2.54:8.5,2:5.6,1.27:4.4,1:2.2}[P]||8.5*k)*(smd?.8:1);
 if(!h){
  const r=body(plan),s=r.cx<(plan.span?.cx??0)?-1:1,near=s<0?r.x1:r.x0,far=s<0?r.x0:r.x1,closest=Math.min(...plan.pads.map(q=>Math.abs(q.x-far)));
  for(const p of plan.pads){
   const z=rows>1&&Math.abs(p.x-far)>closest+P/2?P*1.5:P*.5;
   b.use('black').box(r.x0,p.y-P/2+.01,0,r.x1,p.y+P/2-.01,P*rows,.1*k);
   b.use('cavity').box(far-(s<0?.02:.03),p.y-.4*k,z-.4*k,far+(s<0?.03:.02),p.y+.4*k,z+.4*k);
   b.use('tin').strip(bendPath([[p.x,p.y,-3],[p.x,p.y,z],[near+s*.2,p.y,z]],.4*k,4),.5,.3);
  }
  return;
 }
 for(const p of plan.pads){
  b.use('black').box(p.x-P/2+.01,p.y-P/2+.01,0,p.x+P/2-.01,p.y+P/2-.01,h,.12*k);
  b.use('cavity').box(p.x-.42*k,p.y-.42*k,h-.1,p.x+.42*k,p.y+.42*k,h+.02);
  b.use('gold').box(p.x-.2*k,p.y-.32*k,h-.1,p.x+.2*k,p.y+.32*k,h-.02);
  if(p.through)b.use('tin').box(p.x-.25,p.y-.14,-3,p.x+.25,p.y+.14,.2,.02);
 }
}
// A rectangular wall with an open top, as connector housings have.
function shroud(b,r,z0,z1,wall,material,{floor=z0+1.2}={}){
 b.use(material);
 b.box(r.x0,r.y0,z0,r.x1,r.y1,floor,.05);
 b.box(r.x0,r.y0,z0,r.x0+wall,r.y1,z1,.05);b.box(r.x1-wall,r.y0,z0,r.x1,r.y1,z1,.05);
 b.box(r.x0+wall*.9,r.y0,z0,r.x1-wall*.9,r.y0+wall,z1,.05);b.box(r.x0+wall*.9,r.y1-wall,z0,r.x1-wall*.9,r.y1,z1,.05);
 b.use('cavity').box(r.x0+wall,r.y0+wall,floor-.02,r.x1-wall,r.y1-wall,floor+.02);
}
function boxHeader(b,plan){
 const r=body(plan),top=9;
 shroud(b,r,0,top,.75,'black',{floor:1.4});
 // The key slot in the long wall.
 const longY=r.w>r.h,mid=longY?r.cx:r.cy;
 b.use('cavity');
 if(longY)b.box(mid-2.2,r.y0-.002,4,mid+2.2,r.y0+.76,top+.02);else b.box(r.x0-.002,mid-2.2,4,r.x0+.76,mid+2.2,top+.02);
 for(const p of plan.pads)headerPin(b,p.x,p.y,top-.6,.64);
}
function wireConnector(b,plan,{h=7,material='nylon',wall=.55,pin='gold',size=.64}={}){
 const r=body(plan);
 if(/Horizontal|_S\d*B?-|-S_|Side/.test(plan.name)){
  b.use(material).box(r.x0,r.y0,0,r.x1,r.y1,h*.72,.08);
  b.use('cavity').box(r.x0+wall,r.y0-.03,wall,r.x1-wall,r.y0+.02,h*.72-wall);
  legs(b,plan,{square:true,r:size/2,material:pin,z:.8});
  return;
 }
 shroud(b,r,0,h,wall,material,{floor:1.4});
 for(const p of plan.pads){if(p.through)headerPin(b,p.x,p.y,h-.7,size);else{b.use('tin').box(p.x-p.w*.4,p.y-p.h*.4,0,p.x+p.w*.4,p.y+p.h*.4,.14,.02);}}
}
function terminalBlock(b,plan,P){
 const r=body(plan),h=blockHeights[plan.lib]||(/MKDS-3|MKDS-5|MKDS.*-7[.,]/.test(plan.name)?17.6:/MKDSN?-1,5/.test(plan.name)?10:clamp(P*2,6.5,12)),material=/Phoenix|MKDS|PT-/.test(plan.name)?'green':/bornier|Altech|Philmore/.test(plan.name)?'blue':'green',plastic=material;
 const horizontalRows=r.w>=r.h;
 b.use(plastic).box(r.x0,r.y0,0,r.x1,r.y1,h*.3,.1);
 const pads=order(plan);
 const front=r.y0,back=r.y1;
 pads.forEach((p,i)=>{
  const half=P/2,x0=horizontalRows?p.x-half+.05:r.x0,x1=horizontalRows?p.x+half-.05:r.x1,y0=horizontalRows?front:p.y-half+.05,y1=horizontalRows?back:p.y+half-.05;
  b.use(plastic).box(x0,y0,0,x1,y1,h,.14,{open:true});
  const cx=(x0+x1)/2,cy=horizontalRows?(front+back)/2+.5:(y0+y1)/2;
  // Screw at the bottom of its well, and the wire entry on the front.
  const s=Math.min(P*.36,2),well=1.5;
  b.use(plastic).plate(x0+.14,y0+.14,x1-.14,y1-.14,h,cx,cy,s+.16,{depth:well});
  b.use('nickel').lathe(cx,cy,[[0,h-well],[s,h-well],[s,h-well+.32],[s-.14,h-well+.44],[0,h-well+.44]],{sides:24});
  b.use('darkSteel').box(cx-s*.92,cy-.2,h-well+.42,cx+s*.92,cy+.2,h-well+.47);
  b.use('darkSteel').box(cx-.2,cy-s*.92,h-well+.42,cx+.2,cy+s*.92,h-well+.47);
  if(horizontalRows){
   b.use('cavity').box(cx-P*.33,front-.03,h*.3,cx+P*.33,front+.3,h*.72);
   b.use('nickel').box(cx-P*.28,front+.06,h*.4,cx+P*.28,front+.32,h*.62,.04);
  }
  void i;
 });
 legs(b,plan,{z:.5,square:true,r:.4});
}
function dsub(b,plan){
 const r=body(plan),h=12.5;
 b.use('shield').box(r.x0,r.y0,0,r.x1,r.y1,h,.2);
 legs(b,plan,{z:.5,r:.3});
 b.use('cavity').box(r.cx-r.w*.3,r.y0-.03,3,r.cx+r.w*.3,r.y0+.05,h-3);
}
function usbConnector(b,plan,size){
 const r=body(plan),[w,h]=size;
 const cx=r.cx,y0=r.y0,y1=r.y1,x0=cx-Math.min(w,r.w)/2,x1=cx+Math.min(w,r.w)/2,z0=.15,z1=z0+h;
 const front=(plan.court&&plan.court.y0<r.y0-.2)?y0:y0;
 b.use('shield').box(x0,y0,z0,x1,y1,z1,.3);
 b.use('cavity').box(x0+.3,front-.03,z0+.3,x1-.3,front+.08,z1-.3);
 b.use('black').box(cx-w*.3,front+.02,z0+h*.42,cx+w*.3,front+.1,z0+h*.58);
 for(const p of plan.pads){if(p.through)b.use('shield').box(p.x-.3,p.y-.3,-1.6,p.x+.3,p.y+.3,.4,.05);else b.use('tin').box(p.x-p.w*.36,p.y-p.h*.4,0,p.x+p.w*.36,p.y+p.h*.4,.12,.02);}
}
function barrelJack(b,plan){
 const r=body(plan),h=11;
 b.use('black').box(r.x0,r.y0,0,r.x1,r.y1,h,.3);
 const up=r.h>r.w,z=h*.56;
 if(up){b.use('black').rod([r.cx,r.y1-.1,z],[r.cx,r.y1+1.2,z],3.2,{sides:32});b.use('cavity').rod([r.cx,r.y1+1.18,z],[r.cx,r.y1+1.21,z],2.5,{sides:32});b.use('gold').rod([r.cx,r.y1+.2,z],[r.cx,r.y1+1.22,z],1,{sides:16});}
 legs(b,plan,{z:.5,square:true,r:.5});
}
function rj45(b,plan){
 const r=body(plan),h=13.5;
 b.use('shield').box(r.x0,r.y0,0,r.x1,r.y1,h,.2);
 b.use('cavity').box(r.cx-5.8,r.y0-.03,2,r.cx+5.8,r.y0+.04,h-2.6);
 legs(b,plan,{z:.5,r:.3});
}
function audioJack(b,plan){
 const r=body(plan),h=5;
 b.use('black').box(r.x0,r.y0,0,r.x1,r.y1,h,.2);
 b.use('black').rod([r.cx,r.y0+.1,h/2],[r.cx,r.y0-1.6,h/2],2.6,{sides:28});
 b.use('cavity').rod([r.cx,r.y0-1.58,h/2],[r.cx,r.y0-1.62,h/2],1.75,{sides:28});
 legs(b,plan,{z:.5,square:true,r:.4});
}

// ---- switches, trimmers, crystals, relays ----------------------------------------------
function tactile(b,plan){
 const r=plan.span?box(plan.span.cx-3,plan.span.cy-3,plan.span.cx+3,plan.span.cy+3):body(plan);
 b.use('black').box(r.x0,r.y0,.4,r.x1,r.y1,3.1,.08);
 b.use('steel').box(r.x0,r.y0,3.1,r.x1,r.y1,3.35,.03);
 b.use('black').lathe(r.cx,r.cy,[[0,3.3],[1.75,3.3],[1.75,4.9],[1.6,5.05],[0,5.05]],{sides:28});
 for(const p of plan.pads)b.use('tin').strip(bendPath([[p.x,p.y,-2.4],[p.x,p.y,.7],[r.cx+(p.x-r.cx)*.8,p.y,.7]],.3,3),.7,.25,{side:[0,1,0]});
}
function trimmer(b,plan){
 const r=body(plan),vertical=/Vertical|_W_|3296W|3266W/.test(plan.name),tall=vertical?10:4.8;
 b.use('blue').box(r.x0,r.y0,.3,r.x1,r.y1,tall,.12);
 const sx=r.x0+Math.min(1.6,r.w*.18),sy=r.cy;
 b.use('cavity').cylinder(sx,sy,tall-.4,tall+.02,1.15,{sides:20});
 b.use('brass').lathe(sx,sy,[[0,tall-.4],[1,tall-.4],[1,tall+.25],[.88,tall+.36],[0,tall+.36]],{sides:20});
 b.use('darkSteel').box(sx-.9,sy-.13,tall+.34,sx+.9,sy+.13,tall+.38);
 legs(b,plan,{z:.5,r:.25});
 mark(b,r.cx+r.w*.14,r.cy,tall,r.w*.56,r.h*.5,{text:'value',color:'#e7e9ec'});
}
function rotaryPot(b,plan){
 const r=body(plan);
 b.use('black').box(r.x0,r.y0,.4,r.x1,r.y1,6.4,.14);
 b.use('steel').lathe(r.cx,r.cy,[[0,6.4],[3.5,6.4],[3.5,12],[3.2,12.3],[0,12.3]],{sides:28});
 b.use('aluminum').lathe(r.cx,r.cy,[[0,12.3],[3,12.3],[3,20],[2.8,20.2],[0,20.2]],{sides:28});
 legs(b,plan,{z:.5,r:.3,square:true});
}
function crystalCan(b,plan){
 if(/Horizontal/.test(plan.name)){
  // Lying down: the can rests on the board and its legs go straight into it.
  const r=body(plan),d=Math.min(r.w,r.h);
  b.use('nickel').box(r.x0,r.y0,.1,r.x1,r.y1,d+.1,d*.3);
  legs(b,plan,{z:d*.5,r:.22});
  return;
 }
 const r=body(plan),span=plan.span,cx=span?span.cx:r.cx,cy=span?span.cy:r.cy,w=Math.min(r.w,11.2),t=Math.min(r.h,4.8),h=/HC49-4H|HC-49S|HC49-S/i.test(plan.name)?3.8:13;
 const outline=roundedRect(cx-w/2,cy-t/2,cx+w/2,cy+t/2,t/2-.1,6);
 b.use('nickel').prism(outline,.5,h,{bevel:.14});
 b.use('nickel').prism(roundedRect(cx-w/2-.2,cy-t/2-.2,cx+w/2+.2,cy+t/2+.2,t/2,6),.3,.75);
 legs(b,plan,{z:.5,r:.22});
 mark(b,cx,cy,h,w*.66,t*.5,{text:'value',color:'#2c2e31'});
}
function smdCan(b,plan,{h=.9}={}){
 const r=body(plan);
 b.use('alumina').box(r.x0,r.y0,.04,r.x1,r.y1,h*.45,.03);
 b.use('nickel').box(r.x0+.14,r.y0+.14,h*.45,r.x1-.14,r.y1-.14,h,.08);
 for(const p of plan.pads)b.use('gold').box(p.x-p.w*.42,p.y-p.h*.42,0,p.x+p.w*.42,p.y+p.h*.42,.05,.01);
 mark(b,r.cx,r.cy,h,r.w*.7,r.h*.5,{text:'value',color:'#2c2e31'});
}
function relay(b,plan){
 const r=body(plan),h=Math.max(10.5,Math.min(r.w,r.h)*.92+4);
 b.use(/SANYOU|SRD|Omron|G5/.test(plan.name)?'navy':'black').box(r.x0,r.y0,.4,r.x1,r.y1,h,.3);
 legs(b,plan,{z:.5,square:true,r:.28});
 mark(b,r.cx,r.cy,h,r.w*.72,r.h*.56,{text:'value',color:'#e7e9ec'});
}
function transformer(b,plan){
 const r=body(plan),h=Math.max(12,Math.min(r.w,r.h)*.8);
 b.use('darkSteel').box(r.x0,r.y0+r.h*.1,.3,r.x1,r.y1-r.h*.1,h*.86,.06);
 b.use('yellow').box(r.x0+r.w*.16,r.y0,.5,r.x1-r.w*.16,r.y1,h,.3);
 legs(b,plan,{z:.5,r:.3});
}
function buzzer(b,plan,D,h=9.5,c=plan.span||body(plan)){
 b.use('black').lathe(c.cx,c.cy,[[0,.4],[D/2,.4],[D/2,h-.5],[D/2-.4,h],[1.5,h],[1.5,h-.6]],{sides:36});
 b.use('cavity').cylinder(c.cx,c.cy,h-.9,h-.5,1.45,{sides:20});
 legs(b,plan,{z:.5,r:.25});
}
function powerModule(b,plan,{material='black',h=10}={}){
 const r=body(plan);
 b.use(material).box(r.x0,r.y0,.5,r.x1,r.y1,h,.2);
 legs(b,plan,{z:.6,r:.32});
 mark(b,r.cx,r.cy,h,r.w*.7,r.h*.5,{text:'value',color:'#dfe2e6'});
}
function heatsink(b,plan){
 const r=body(plan),h=num(plan.name,/_H(\d+(?:\.\d+)?)/)||Math.max(12,Math.min(r.w,r.h)*1.1),fins=Math.max(3,Math.floor(r.w/1.9));
 b.use('darkSteel').box(r.x0,r.y0,0,r.x1,r.y1,1.4,.05);
 for(let i=0;i<fins;i++){const x=r.x0+(r.w-1)*i/(fins-1);b.use('darkSteel').box(x,r.y0,1.3,x+1,r.y1,h,.08);}
}
function encoder(b,plan){
 const r=body(plan);
 b.use('darkSteel').box(r.x0,r.y0,.4,r.x1,r.y1,6.2,.1);
 b.use('steel').box(r.x0+.2,r.y0+.2,6.2,r.x1-.2,r.y1-.2,6.8,.1);
 b.use('brass').lathe(r.cx,r.cy,[[0,6.8],[3.5,6.8],[3.5,12],[3.3,12.2],[0,12.2]],{sides:28});
 b.use('steel').lathe(r.cx,r.cy,[[0,12.2],[3,12.2],[3,20],[2.8,20.2],[0,20.2]],{sides:28,painter:(a,z)=>z>14&&Math.sin(a)>.86?'brushed':'steel'});
 legs(b,plan,{z:.5,square:true,r:.3});
}
function moduleBoard(b,plan,{material='pcbGreen',z=null,t=1,draw=null}={}){
 const r=body(plan);
 z??=plan.pads.some(p=>p.through)?2.6:.05;
 b.use(material).box(r.x0,r.y0,z,r.x1,r.y1,z+t,.04);
 for(const p of plan.pads){
  if(!p.through){b.use('gold').box(p.x-p.w*.42,p.y-p.h*.42,0,p.x+p.w*.42,p.y+p.h*.42,z+.02,.01);continue;}
  b.use('black').box(p.x-1.27,p.y-1.27,0,p.x+1.27,p.y+1.27,z,.14);
  b.use('gold').box(p.x-.32,p.y-.32,-3,p.x+.32,p.y+.32,z+t+1.6,.03);
  b.use('gold').lathe(p.x,p.y,[[.6,z+t+.02],[.9,z+t+.02]],{sides:14});
 }
 if(draw)draw(r,z+t);
}
function picoDetails(b,r,z){
 const cx=r.cx,cy=r.cy;
 const chip=(x,y,w,h,t,m='epoxy')=>moulded(b,box(x-w/2,y-h/2,x+w/2,y+h/2),z,z+t,{material:m,draft:.05});
 chip(cx,cy,7,7,.9);
 b.use('shield').box(cx-3.8,r.y1-5.4,z,cx+3.8,r.y1+1.1,z+2.7,.2);
 b.use('cavity').box(cx-3.3,r.y1+1.09,z+.4,cx+3.3,r.y1+1.12,z+2.3);
 chip(cx+4,cy+9,4.5,5,1.2);
 b.use('white').box(cx-7.2,cy+13,z,cx-3.6,cy+17,z+.8,.1);
 b.use('steel').box(cx-6.6,cy+13.6,z+.8,cx-4.2,cy+16.4,z+1.5,.2);
 b.use('nickel').box(cx-2,cy-12.8,z,cx+2,cy-9.8,z+.8,.08);
}
function rfModule(b,plan){
 const r=body(plan),z=.02;
 b.use('pcbBlack').box(r.x0,r.y0,z,r.x1,r.y1,z+.8,.02);
 const can=box(r.x0+.4,r.y0+.4,r.x1-.4,r.y0+r.h*.72);
 b.use('shield').box(can.x0,can.y0,z+.8,can.x1,can.y1,z+3,.08);
 for(const p of plan.pads)b.use('gold').box(p.x-p.w*.42,p.y-p.h*.42,0,p.x+p.w*.42,p.y+p.h*.42,.06,.01);
 mark(b,can.cx,can.cy,z+3,can.w*.78,can.h*.5,{text:'value',color:'#2c2e31'});
}
// ---- more families --------------------------------------------------------------------
function plccLed(b,plan){
 const r=body(plan),h=clamp(Math.min(r.w,r.h)*.36,.9,1.9),rr=Math.min(r.w,r.h)*.4,lens=/WS28|SK68|RGB|APA/.test(plan.name)?'lensClear':ledLens(plan);
 b.use('white').box(r.x0,r.y0,.03,r.x1,r.y1,h,.08,{open:true});
 b.use('white').plate(r.x0+.08,r.y0+.08,r.x1-.08,r.y1-.08,h,r.cx,r.cy,rr,{depth:h*.55});
 b.use('aluminum').cylinder(r.cx,r.cy,h*.44,h*.45,rr,{sides:28});
 if(/WS28|SK68|APA/.test(plan.name)){b.use('black').box(r.cx-rr*.42,r.cy-rr*.5,h*.45,r.cx+rr*.12,r.cy+rr*.5,h*.5);for(const [dx,m]of [[.3,'lensRed'],[.48,'lensGreen'],[.66,'lensBlue']])b.use(m).box(r.cx+rr*dx-.06,r.cy-.1,h*.45,r.cx+rr*dx+.06,r.cy+.1,h*.52);}
 else b.use('gold').box(r.cx-.2,r.cy-.2,h*.45,r.cx+.2,r.cy+.2,h*.5);
 b.use(lens).cylinder(r.cx,r.cy,h*.5,h-.02,rr,{sides:28});
 for(const p of plan.pads){const {angle}=outward(p,r),c=Math.cos(angle*Math.PI/180),t=Math.sin(angle*Math.PI/180);b.use('tin').box(p.x-p.w*.42-Math.abs(c)*.1,p.y-p.h*.42-Math.abs(t)*.1,0,p.x+p.w*.42+Math.abs(c)*.1,p.y+p.h*.42+Math.abs(t)*.1,.14,.02);}
}
function sevenSegment(b,plan){
 const r=body(plan),h=8,digits=Math.max(1,Math.round(r.w/(r.h*.72)));
 b.use('charcoal').box(r.x0,r.y0,.4,r.x1,r.y1,h-.02,.1);
 b.use('black').box(r.x0+.2,r.y0+.2,h-.03,r.x1-.2,r.y1-.2,h,.04);
 const w=r.w/digits;
 for(let i=0;i<digits;i++){
  const cx=r.x0+w*(i+.5),sw=w*.42,sh=r.h*.31,t=Math.max(.5,w*.09),z0=h,z1=h+.015;
  b.use('red');
  for(const y of [sh,0,-sh])b.box(cx-sw/2,r.cy+y-t/2,z0,cx+sw/2,r.cy+y+t/2,z1);
  for(const x of [-sw/2-t*.4,sw/2+t*.4])for(const y of [sh/2,-sh/2])b.box(cx+x-t/2,r.cy+y-sh*.42,z0,cx+x+t/2,r.cy+y+sh*.42,z1);
  b.cylinder(cx+sw/2+t*1.2,r.cy-sh,z0,z1,t*.55,{sides:12});
 }
 legs(b,plan,{z:.5,r:.25});
}
function toroid(b,plan){
 const r=body(plan),c=plan.span||r,R=Math.min(r.w,r.h)/2*.72,tube=R*.42,vertical=/Vertical/.test(plan.name),profile=[];
 for(let i=0;i<=20;i++){const a=2*Math.PI*i/20;profile.push([R+Math.cos(a)*tube,tube+.5+Math.sin(a)*tube]);}
 const coil=a=>Math.floor(a*38/(2*Math.PI))%2?'copper':{rgb:[150,92,54],metal:1,rough:.34,alpha:1};
 void vertical;
 b.use('copper').lathe(c.cx,c.cy,profile,{sides:152,painter:a=>coil(a+Math.PI)});
 legs(b,plan,{z:.6,r:.32,material:'copper'});
}
function sma(b,plan){
 const c=plan.span||body(plan),r=body(plan);
 if(plan.pads.some(p=>p.through)||r.w<9){
  b.use('gold').box(c.cx-3.17,c.cy-3.17,0,c.cx+3.17,c.cy+3.17,1.6,.12);
  b.use('gold').lathe(c.cx,c.cy,[[0,1.6],[3.1,1.6],[3.1,3],[2.7,3.1],[2.7,9],[2.5,9.3],[1.7,9.3],[1.7,6]],{sides:32});
  b.use('white').lathe(c.cx,c.cy,[[1.65,9.1],[.5,9.1]],{sides:20});
  b.use('gold').cylinder(c.cx,c.cy,7,9.2,.46,{sides:12});
  legs(b,plan,{z:.4,r:.5,material:'gold'});
  return;
 }
 b.use('gold').box(r.x0,r.y0,0,r.x1,r.y1,2,.1);
}
function dipSwitch(b,plan){
 const r=body(plan),n=Math.max(1,num(plan.name,/x(\d+)/,plan.pads.length/2)),h=plan.pads.some(p=>p.through)?4.6:2.4,tall=r.h>r.w;
 b.use('red').box(r.x0,r.y0,.3,r.x1,r.y1,h,.1);
 for(let i=0;i<n;i++){
  const t=(i+.5)/n,x=tall?r.cx:r.x0+r.w*t,y=tall?r.y0+r.h*t:r.cy,sw=tall?r.w*.36:r.w/n*.42,sh=tall?r.h/n*.42:r.h*.36;
  b.use('cavity').box(x-sw,y-sh,h-.02,x+sw,y+sh,h+.02);
  b.use('white').box(x-sw*.8,y,h-.3,x+sw*.8,y+sh*.8,h+.25,.05);
 }
 plan.pads.forEach(p=>{if(p.through)b.use('tin').box(p.x-.3,p.y-.15,-2.4,p.x+.3,p.y+.15,.5,.03);else{const {gap,angle}=outward(p,r);gull(b,p,angle,Math.max(gap,.02),.7,{thickness:.2});}});
}
function slideSwitch(b,plan){
 const r=body(plan),h=clamp(Math.min(r.w,r.h)*.7,2.4,6);
 b.use('steel').box(r.x0,r.y0,.3,r.x1,r.y1,h,.08);
 b.use('black').box(r.cx-r.w*.14,r.cy-r.h*.28,h-.02,r.cx+r.w*.14,r.cy+r.h*.28,h+1.6,.12);
 plan.pads.forEach(p=>{if(p.through)b.use('tin').box(p.x-.3,p.y-.2,-2.4,p.x+.3,p.y+.2,.5,.03);else b.use('tin').box(p.x-p.w*.4,p.y-p.h*.4,0,p.x+p.w*.4,p.y+p.h*.4,.2,.03);});
}
function smdTactile(b,plan){
 const r=body(plan),h=clamp(Math.min(r.w,r.h)*.46,1.2,3.4),rr=Math.min(r.w,r.h)*.3;
 b.use('black').box(r.x0,r.y0,.05,r.x1,r.y1,h*.62,.06);
 b.use('steel').box(r.x0+.05,r.y0+.05,h*.62,r.x1-.05,r.y1-.05,h*.72,.04);
 b.use('black').lathe(r.cx,r.cy,[[0,h*.7],[rr,h*.7],[rr,h-.08],[rr-.1,h],[0,h]],{sides:24});
 for(const p of plan.pads)b.use('tin').box(p.x-p.w*.4,p.y-p.h*.4,0,p.x+p.w*.4,p.y+p.h*.4,.16,.03);
}
function bridge(b,plan){
 const r=body(plan),h=clamp(Math.min(r.w,r.h)*.72,3.6,14);
 b.use('black').box(r.x0,r.y0,.5,r.x1,r.y1,h,.28);
 legs(b,plan,{z:.6,r:.45});
 mark(b,r.cx,r.cy,h,r.w*.72,r.h*.4,{text:'value',color:'#dfe2e6'});
}
function chipArray(b,plan){
 const r=body(plan);
 b.use('alumina').box(r.x0,r.y0,.03,r.x1,r.y1,.38,.02);
 b.use('overcoat').box(r.x0+.05,r.y0+r.h*.2,.38,r.x1-.05,r.y1-r.h*.2,.45,.02);
 for(const p of plan.pads){const up=p.y>r.cy,y0=up?r.y1-r.h*.22:r.y0-.02,y1=up?r.y1+.02:r.y0+r.h*.22,w=Math.min(p.w*.6,.5);b.use('tin').box(p.x-w/2,y0,.01,p.x+w/2,y1,.42,.02);}
}
function shunt(b,plan){
 const r=body(plan),h=clamp(r.h*.3,.5,1.6);
 b.use('copper').box(r.x0,r.y0,.03,r.x1,r.y1,h*.32,.02);
 b.use('overcoat').box(r.x0+r.w*.2,r.y0+.02,h*.3,r.x1-r.w*.2,r.y1-.02,h,.06);
 for(const p of plan.pads)b.use('tin').box(p.x-p.w*.44,p.y-p.h*.44,0,p.x+p.w*.44,p.y+p.h*.44,.1,.02);
 mark(b,r.cx,r.cy,h,r.w*.5,r.h*.5,{text:'value',color:'#dfe2e6'});
}
function sipArray(b,plan){
 const r=body(plan),h=5;
 b.use('black').box(r.x0,r.y0,.4,r.x1,r.y1,h,.14);
 legs(b,plan,{z:.5,square:true,r:.26});
 mark(b,r.cx,r.y0,h*.55,r.w*.7,3,{text:'value',face:'front',color:'#dfe2e6'});
}
function fpc(b,plan){
 const r=body(plan),h=clamp(Math.min(r.w,r.h)*.36,1,2.4);
 b.use('cream').box(r.x0,r.y0,.05,r.x1,r.y1,h*.72,.05);
 b.use('black').box(r.x0+.2,r.cy,h*.68,r.x1-.2,r.y1,h,.08);
 for(const p of plan.pads)b.use('gold').box(p.x-p.w*.4,p.y-p.h*.42,0,p.x+p.w*.4,p.y+p.h*.42,.09,.01);
}
function coinHolder(b,plan){
 if(/AA/.test(plan.name))return cellHolder(b,plan);
 const r=body(plan),c=plan.span||r,R=Math.min(r.w,r.h)*.46,top=clamp(R*.62,2.6,9);
 b.use('black').box(r.x0,r.y0,.2,r.x1,r.y1,1.1,.12);
 b.use('steel').lathe(c.cx,c.cy,[[0,1.1],[R,1.1],[R,top-.1],[R-.1,top],[0,top]],{sides:40});
 legs(b,plan,{z:.5,r:.35});
}
// A holder for AA cells: a trough, with the cells lying in it.
function cellHolder(b,plan){
 const r=body(plan),long=r.w>=r.h,W=long?r.h:r.w,n=Math.max(1,Math.round(W/16)),D=13.8,z=D/2+.8;
 b.use('black').box(r.x0,r.y0,.2,r.x1,r.y1,D*.55,.3);
 for(let i=0;i<n;i++){
  const o=(i+.5)/n*W;
  b.use('aluminum').rod(long?[r.x0+2,r.y0+o,z]:[r.x0+o,r.y0+2,z],long?[r.x1-2,r.y0+o,z]:[r.x0+o,r.y1-2,z],D/2,{sides:32,caps:true});
 }
 legs(b,plan,{z:.5,r:.35});
}
function fuseHolder(b,plan){
 const r=body(plan),h=clamp(Math.min(r.w,r.h)*.8,5,12);
 b.use('black').box(r.x0,r.y0,.3,r.x1,r.y1,h,.3);
 b.use('white').lathe(r.cx,r.cy,[[0,h],[Math.min(r.w,r.h)*.3,h],[Math.min(r.w,r.h)*.3,h+1],[0,h+1]],{sides:24});
 legs(b,plan,{z:.5,r:.4});
}
// Whatever is left: a body from its outline, leads or legs from its pads.
// A body that narrows towards the top.
function taper(b,r,z0,z1,inset,{material='charcoal',corner=.3}={}){
 const ring=(z,d)=>{const c=Math.min(corner,(r.w-2*d)/4,(r.h-2*d)/4),x0=r.x0+d,y0=r.y0+d,x1=r.x1-d,y1=r.y1-d;return [[x0+c,y0,z],[x1-c,y0,z],[x1,y0+c,z],[x1,y1-c,z],[x1-c,y1,z],[x0+c,y1,z],[x0,y1-c,z],[x0,y0+c,z]];};
 b.use(material).loft([ring(z0,0),ring(z1,inset)],{bottom:false});
}
// A keyboard switch: housing through the plate, top housing and the cross of the stem.
function keySwitch(b,plan){
 const f=plan.fab||body(plan),r=box(f.cx-7,f.cy-7,f.cx+7,f.cy+7),stem={rgb:[176,38,34],metal:0,rough:.36,alpha:1};
 b.use('charcoal').box(r.x0,r.y0,.02,r.x1,r.y1,5,.25);
 b.use('charcoal').box(r.x0-.6,r.y0-.6,5,r.x1+.6,r.y1+.6,5.8,.18);
 taper(b,box(r.x0+.1,r.y0+.1,r.x1-.1,r.y1-.1),5.8,11.6,1,{corner:.6});
 b.use(stem).box(r.cx-2.1,r.cy-.6,11.2,r.cx+2.1,r.cy+.6,15.2,.1);
 b.use(stem).box(r.cx-.6,r.cy-2.1,11.2,r.cx+.6,r.cy+2.1,15.2,.1);
 b.use('charcoal').cylinder(r.cx,r.cy,-2.6,.02,1.9,{sides:20,bevel:.2});
 legs(b,plan,{z:.4,r:.42,material:'brass',below:2.4});
}
// A socket for a through-hole chip: frame around the rows, a contact in each opening.
function chipSocket(b,plan){
 const s=plan.span||body(plan),r=box(s.x0-1.3,s.y0-1.3,s.x1+1.3,s.y1+1.3),h=4;
 b.use('black').box(r.x0,r.y0,.3,r.x1,r.y1,h,.18);
 for(const p of plan.pads){
  b.use('cavity').box(p.x-.55,p.y-.55,h-.3,p.x+.55,p.y+.55,h+.02);
  b.use('gold').cylinder(p.x,p.y,h-.25,h+.04,.3,{sides:12});
 }
 legs(b,plan,{z:.5,r:.26});
}
// A PLCC: J leads curl under the sides of a square body.
function plcc(b,plan){
 const f=body(plan),r=box(f.x0+.45,f.y0+.45,f.x1-.45,f.y1-.45),h=4.2,z=1.8;
 moulded(b,r,.55,h,{draft:.14,corner:.12});
 for(const p of plan.pads){
  const {gap,angle}=outward(p,r),w=Math.min(.72,p.short*.78),edge=-gap;
  b.at(p.x,p.y,0,()=>b.use('tin').strip(bendPath([[edge-.06,0,z],[edge+.42,0,z],[edge+.42,0,.24],[edge-.28,0,.1]],.15,4),w,.2),angle);
 }
 const first=order(plan)[0];
 if(first)pin1Dot(b,first.x,first.y>r.cy?r.y1-1.5:r.y0+1.5,h,.5);
 mark(b,r.cx,r.cy,h,r.w*.64,r.h*.32,{text:'value'});
}
function plccSocket(b,plan){
 const r=body(plan),h=5,t=clamp(r.w*.12,1.6,3.4);
 b.use('black').box(r.x0,r.y0,.25,r.x1,r.y1,1.4,.1);
 for(const w of [[r.x0,r.y0,r.x1,r.y0+t],[r.x0,r.y1-t,r.x1,r.y1],[r.x0,r.y0+t,r.x0+t,r.y1-t],[r.x1-t,r.y0+t,r.x1,r.y1-t]])b.use('black').box(w[0],w[1],1.4,w[2],w[3],h,.08);
 legs(b,plan,{z:.5,r:.25});
 for(const p of plan.pads)if(!p.through)b.use('tin').box(p.x-p.w*.36,p.y-p.h*.36,0,p.x+p.w*.36,p.y+p.h*.36,.3,.02);
}
// A display on its carrier board: frame and panel, with header pins under it.
function displayModule(b,plan){
 const r=body(plan),name=plan.name,through=plan.pads.some(p=>p.through),z=through?2.6:.25,t=1.5;
 const dark=/OLED|SSD1306|ERM|TFT|eDIP|Noritake|EA_T123/.test(name),white=/^EA_DOG|^NHD-C/.test(name);
 const panel=dark?{rgb:[13,15,19],metal:0,rough:.1,alpha:1}:white?{rgb:[190,198,178],metal:0,rough:.14,alpha:1}:{rgb:[124,150,64],metal:0,rough:.16,alpha:1};
 b.use(/OLED|SSD1306/.test(name)?'pcbBlue':'pcbGreen').box(r.x0,r.y0,z,r.x1,r.y1,z+t,.05);
 const f=box(r.x0+r.w*.05,r.y0+r.h*.15,r.x1-r.w*.05,r.y1-r.h*.15),top=z+t+clamp(r.h*.14,1.4,7);
 b.use('darkSteel').box(f.x0,f.y0,z+t,f.x1,f.y1,top,.25);
 const g=box(f.x0+r.w*.035,f.y0+r.h*.06,f.x1-r.w*.035,f.y1-r.h*.06);
 b.use(panel).box(g.x0,g.y0,top-.2,g.x1,g.y1,top+.04,.03);
 // Character panels show their cells.
 const cells=/0420/.test(name)?[20,4]:/1602|LCD-016|LM16255/.test(name)?[16,2]:null;
 if(cells){
  const c=box(g.x0+g.w*.03,g.y0+g.h*.12,g.x1-g.w*.03,g.y1-g.h*.12),w=c.w/cells[0],h=c.h/cells[1];
  b.use({rgb:[104,128,52],metal:0,rough:.3,alpha:1});
  for(let i=0;i<cells[0];i++)for(let j=0;j<cells[1];j++)b.box(c.x0+w*(i+.08),c.y0+h*(j+.08),top+.04,c.x0+w*(i+.92),c.y0+h*(j+.92),top+.06);
 }
 for(const p of plan.pads){
  if(p.through){
   b.use('black').box(p.x-1.27,p.y-1.27,0,p.x+1.27,p.y+1.27,z,.14);
   b.use('gold').box(p.x-.32,p.y-.32,-3,p.x+.32,p.y+.32,z+t+.9,.03);
  }else b.use('tin').box(p.x-p.w*.36,p.y-p.h*.36,0,p.x+p.w*.36,p.y+p.h*.36,z,.02);
 }
}
// A bar of ten LEDs.
function barGraph(b,plan){
 const r=body(plan),h=8,along=r.h>r.w,n=10,L=along?r.h:r.w;
 b.use('charcoal').box(r.x0,r.y0,.4,r.x1,r.y1,h-.02,.1);
 b.use('black').box(r.x0+.2,r.y0+.2,h-.03,r.x1-.2,r.y1-.2,h,.04);
 b.use('red');
 for(let i=0;i<n;i++){
  const a=(i+.16)/n*L,c=(i+.84)/n*L;
  if(along)b.box(r.x0+r.w*.16,r.y0+a,h,r.x1-r.w*.16,r.y0+c,h+.02);
  else b.box(r.x0+a,r.y0+r.h*.16,h,r.x0+c,r.y1-r.h*.16,h+.02);
 }
 legs(b,plan,{z:.5,r:.25});
}
// Copper wound on a core, as a ring around the local z axis.
function woundRing(b,R,tube){
 const profile=[];
 for(let i=0;i<=20;i++){const a=2*Math.PI*i/20;profile.push([R+Math.cos(a)*tube,Math.sin(a)*tube]);}
 const dark={rgb:[150,92,54],metal:1,rough:.34,alpha:1};
 b.use('copper').lathe(0,0,profile,{sides:224,painter:a=>Math.floor((a+Math.PI)*56/(2*Math.PI))%2?'copper':dark});
}
// A choke: square ones lie on their base, narrow ones stand on edge.
function choke(b,plan){
 const r=body(plan),D=Math.max(r.w,r.h),t=Math.min(r.w,r.h),base=1.6;
 b.use('black').box(r.x0,r.y0,.3,r.x1,r.y1,base,.15);
 if(D-t<2.5){
  const tube=D*.16;
  b.at(r.cx,r.cy,base+tube,()=>woundRing(b,D*.3,tube));
 }else{
  const R=D*.3,tube=Math.min(D*.16,t*.4),z=base+R+tube;
  b.within(r.w>r.h?[1,0,0,0,0,1,0,-1,0,r.cx,r.cy,z]:[0,1,0,0,0,1,1,0,0,r.cx,r.cy,z],()=>woundRing(b,R,tube));
 }
 legs(b,plan,{z:.5,r:.35,material:'copper'});
}
// A coil in a square screening can, with its adjustable core.
function shieldedCoil(b,plan){
 const r=body(plan),h=clamp(Math.max(r.w,r.h)*1.05,6,16),k=Math.min(r.w,r.h)*.2;
 b.use('nickel').box(r.x0,r.y0,.4,r.x1,r.y1,h,.25);
 b.use('cavity').cylinder(r.cx,r.cy,h-.3,h+.02,k,{sides:20});
 b.use('ferrite').cylinder(r.cx,r.cy,h-.3,h+.04,k*.72,{sides:20});
 b.use('darkSteel').box(r.cx-k*.62,r.cy-.14,h+.04,r.cx+k*.62,r.cy+.14,h+.06);
 legs(b,plan,{z:.5,r:.3});
}
// A light-dependent resistor: the meander of the cell on a ceramic disc.
function ldr(b,plan){
 const r=body(plan),h=2.4,D=Math.min(r.w,r.h),m=D*.41,n=Math.max(5,Math.round(D/1.1));
 if(/_D\d/.test(plan.name))b.use('alumina').lathe(r.cx,r.cy,[[0,1],[D/2,1],[D/2,h-.2],[D/2-.2,h],[0,h]],{sides:36});
 else b.use('alumina').box(r.x0,r.y0,1,r.x1,r.y1,h,.2);
 b.use({rgb:[186,92,38],metal:0,rough:.4,alpha:1}).box(r.cx-m,r.cy-m,h,r.cx+m,r.cy+m,h+.02);
 b.use('darkSteel');
 for(let i=0;i<n;i++){const y=r.cy-m*.86+i*(m*1.72/(n-1));b.box(r.cx-m*.9+(i%2?m*.2:0),y-.08,h+.02,r.cx+m*.9-(i%2?0:m*.2),y+.08,h+.04);}
 legs(b,plan,{z:1.1,r:.24});
}
// A lens on the front or the back of a body.
function dome(b,x,y,z,R,material,toward){
 b.within([1,0,0,0,0,toward<0?1:-1,0,toward<0?-1:1,0,x,y,z],()=>b.use(material).lathe(0,0,[[R,0],[R*.92,R*.4],[R*.7,R*.72],[R*.38,R*.93],[0,R]],{sides:20}));
}
// Which side of a body has no pins: that is where parts like these look out.
const facing=(plan,r)=>(plan.span?.cy??r.cy)>=r.cy?-1:1;
// Optical parts. Small ones are a dark package with a clear window over the die; bigger
// ones are moulded, with a lens, a pair of windows, a slot or a port for the fibre.
function opto(b,plan){
 const r=body(plan),through=plan.pads.some(p=>p.through),k=Math.min(r.w,r.h),name=plan.name;
 if(!through){
  const h=clamp(k*.36,.5,2.6),w=k*.6;
  moulded(b,r,.03,h,{material:'charcoal',top:'charcoal',draft:.03,corner:.05});
  feet(b,plan,r);
  b.use('gold').box(r.cx-w*.22,r.cy-w*.22,h+.005,r.cx+w*.22,r.cy+w*.22,h+.03);
  b.use('lensClear').box(r.cx-w/2,r.cy-w/2,h,r.cx+w/2,r.cy+w/2,h+.1,.03);
  return;
 }
 if(/ITR9608|ITR1201/.test(name)){
  const h=clamp(k*1.6,6,12),long=r.w>=r.h,gap=clamp((long?r.w:r.h)*.24,2,4);
  b.use('black').box(r.x0,r.y0,.4,r.x1,r.y1,h*.36,.12);
  for(const t of long?[box(r.x0,r.y0,r.cx-gap/2,r.y1),box(r.cx+gap/2,r.y0,r.x1,r.y1)]:[box(r.x0,r.y0,r.x1,r.cy-gap/2),box(r.x0,r.cy+gap/2,r.x1,r.y1)])b.use('black').box(t.x0,t.y0,h*.36,t.x1,t.y1,h,.12);
 }else if(/TCRT|CNY70|ITR8307|SG105|LG206|KRC011|QSE|RPR/.test(name)){
  const h=clamp(k*1.1,4,9),c=k*.21;
  moulded(b,r,.35,h,{material:'black',top:'black',draft:.1,corner:.2});
  r.w>=r.h?[[r.cx-r.w*.24,r.cy,'lensBlue'],[r.cx+r.w*.24,r.cy,'charcoal']].forEach(([x,y,m])=>b.use(m).lathe(x,y,[[c,h],[c*.82,h+c*.42],[c*.4,h+c*.7],[0,h+c*.76]],{sides:20})):[[r.cx,r.cy-r.h*.24,'lensBlue'],[r.cx,r.cy+r.h*.24,'charcoal']].forEach(([x,y,m])=>b.use(m).lathe(x,y,[[c,h],[c*.82,h+c*.42],[c*.4,h+c*.7],[0,h+c*.76]],{sides:20}));
 }else if(/^Toshiba_TO|HFBR|AFBR/.test(name)){
  const h=clamp(k*.75,8,13),toward=facing(plan,r),y=toward<0?r.y0:r.y1;
  moulded(b,r,.4,h,{material:'black',top:'black',draft:.06,corner:.2});
  b.use('cavity').box(r.cx-Math.min(3,r.w*.3),y-.02,h*.3,r.cx+Math.min(3,r.w*.3),y+.02,h*.76);
 }else{
  const h=clamp(k*1.3,4,11),toward=facing(plan,r);
  moulded(b,r,.4,h,{material:'black',top:'black',draft:.1,corner:.2});
  dome(b,r.cx,toward<0?r.y0:r.y1,h*.55,Math.min(r.w,h)*.28,'charcoal',toward);
 }
 legs(b,plan,{z:.5,r:.24});
}
// Leads or not, as the pads say.
function surfacePart(b,plan,h){
 const r=body(plan),s=plan.span||r;
 if(plan.pads.length>=4&&(r.w<s.w||r.h<s.h))return leaded(b,plan,{h:h||1.6});
 return noLeads(b,plan,{h:h||clamp(Math.min(r.w,r.h)*.4,.8,3)});
}
function sensorPart(b,plan){
 const r=body(plan),k=Math.min(r.w,r.h),name=plan.name,through=plan.pads.some(p=>p.through);
 if(!through){
  if(/Sensor_(Audio|Pressure)/.test(plan.lib))return smdCan(b,plan,{h:clamp(k*.3,.9,2.5)});
  return surfacePart(b,plan,clamp(k*.3,.7,2.6));
 }
 // Gas sensors: a base with a mesh cap.
 if(/^MQ-|^TGS|LuminOX|^SPEC/.test(name)){
  const D=k*.92,h=clamp(D*.9,8,18);
  b.use('charcoal').lathe(r.cx,r.cy,[[0,.4],[D/2,.4],[D/2,h*.35],[0,h*.35]],{sides:36});
  b.use('brushed').lathe(r.cx,r.cy,[[D/2*.8,h*.35],[D/2*.8,h*.86],[D/2*.62,h],[0,h]],{sides:36});
  legs(b,plan,{z:.5,r:.3});
  return;
 }
 const vented=/DHT|AM2302/.test(name),h=/TabDown/.test(name)?7.7:/DHT11/.test(name)?15.5:/AM2302/.test(name)?25:/^LEM_/.test(name)?16.3:clamp(k*.7,3,12);
 // Current sensors with a window for the conductor.
 b.use(vented?(/AM2302/.test(name)?'white':'blue'):'black').box(r.x0,r.y0,.4,r.x1,r.y1,h,.3);
 if(/^LEM_/.test(name))b.use('cavity').cylinder(r.cx,r.cy,h-.3,h+.02,k*.26,{sides:32});
 if(vented){
  const nx=Math.max(3,Math.floor(r.w/1.6)),ny=Math.max(4,Math.floor(r.h/1.6));
  b.use('cavity');
  for(let i=0;i<nx;i++)for(let j=0;j<ny;j++){const x=r.x0+r.w*(i+.5)/nx,y=r.y0+r.h*(j+.5)/ny;b.box(x-r.w/nx*.3,y-r.h/ny*.18,h-.1,x+r.w/nx*.3,y+r.h/ny*.18,h+.02);}
 }else mark(b,r.cx,r.cy,h,r.w*.7,r.h*.42,{text:'value',color:'#dfe2e6'});
 legs(b,plan,{z:.5});
}
// Buzzers that are not a plain round can.
function anyBuzzer(b,plan){
 const r=body(plan),k=Math.min(r.w,r.h),through=plan.pads.some(p=>p.through),h=num(plan.name,/_H(\d+(?:\.\d+)?)mm/)||clamp(k*.55,2.4,10);
 if(Math.abs(r.w-r.h)<.6&&through)return buzzer(b,plan,k,h,r);
 moulded(b,r,through?.4:.03,h,{material:'black',top:'black',draft:.08,corner:.5});
 b.use('cavity').cylinder(r.cx,r.cy,h-.3,h+.02,k*.1,{sides:18});
 if(through)legs(b,plan,{z:.5,r:.25});else feet(b,plan,r);
}
// Trimmers for surface mount: a rotor with its slot on a ceramic base.
function smdTrimmer(b,plan){
 const r=body(plan),k=Math.min(r.w,r.h),h=clamp(k*.42,1.1,3.4),R=k*.38;
 moulded(b,r,.03,h*.62,{material:'white',top:'white',draft:.05,corner:.1});
 b.use('nickel').lathe(r.cx,r.cy,[[0,h*.62],[R,h*.62],[R,h-.1],[R-.1,h],[0,h]],{sides:28});
 b.use('darkSteel').box(r.cx-R*.8,r.cy-.14,h-.02,r.cx+R*.8,r.cy+.14,h+.02);
 feet(b,plan,r);
 legs(b,plan,{z:.4,r:.24});
}
// A crystal in a thin tube, standing or lying on the board.
function crystalTube(b,plan,D,L){
 const r=body(plan);
 if(!/Horizontal/.test(plan.name)){
  b.use('nickel').cylinder(r.cx,r.cy,.3,(L||D*2.4)+.3,D/2,{sides:20,bevel:.08});
  legs(b,plan,{z:.4,r:.13});
  return;
 }
 const z=D/2+.12,end=r.y0+L;
 b.use('nickel').rod([r.cx,r.y0,z],[r.cx,end,z],D/2,{sides:20,caps:true});
 for(const p of plan.pads){
  if(!p.through)continue;
  const x=r.cx+(p.x-r.cx)*.3,dx=x-p.x,dy=end-p.y;
  b.use('tin').wire(bendPath([[p.x,p.y,-1.8],[p.x,p.y,z],[x,end,z]],.3,3),.13,{side:[-dy,dx,0]});
 }
}
function bareElement(b,plan,W){
 const {a,b:c}=ends(plan),h=3.2;
 if(!a||!c)return;
 b.use('nickel').strip(bendPath([[a.x,a.y,-2.2],[a.x,a.y,h],[c.x,c.y,h],[c.x,c.y,-2.2]],.8,5),W,.6,{side:[0,1,0]});
}
function solderPin(b,plan,D,L){
 b.use('brass');
 for(const p of plan.pads){b.cylinder(p.x,p.y,-L*.37,L*.63,D/2,{sides:14,bevel:.12});b.cylinder(p.x,p.y,0,.4,D/2+.3,{sides:16,bevel:.06});}
}
// Single-in-line packages stand on edge; a few lie flat.
function sip(b,plan){
 const r=body(plan),name=plan.name,L=Math.max(r.w,r.h),flat=/Angled|eSIP-7F/.test(name);
 const h=flat?(/eSIP/.test(name)?2.1:5.6):/^SIP-?\d/.test(name)?7.7:/Sanyo/.test(name)?L*.66:/Sharp/.test(name)?31.6:/eSIP/.test(name)?11.4:/STK672/.test(name)?25:/^SLA/.test(name)?22.7:clamp(L*.5,7,30);
 moulded(b,r,flat?.1:.4,h,{draft:.1,corner:.12});
 legs(b,plan,{z:.5,r:.26});
 if(flat||r.h>r.w)mark(b,r.cx,r.cy,h,r.w*.7,r.h*.4,{text:'value'});
 else mark(b,r.cx,r.y0,h*.55,r.w*.7,Math.min(3,h*.3),{text:'value',face:'front'});
}
// A card socket: a thin shell, open at the end the card goes in.
function cardSocket(b,plan){
 const r=body(plan),name=plan.name,h=/^CF-/.test(name)?3.6:/^SD_/.test(name)?3:/SIM/.test(name)?1.4:1.7;
 b.use('shield').box(r.x0,r.y0,.06,r.x1,r.y1,h,.06);
 b.use('cavity').box(r.x0+.5,r.y0-.03,.3,r.x1-.5,r.y0+.06,h-.3);
 for(const p of plan.pads)b.use('tin').box(p.x-p.w*.38,p.y-p.h*.38,0,p.x+p.w*.38,p.y+p.h*.38,.14,.02);
 legs(b,plan,{z:.4,r:.3});
}
// A miniature coaxial socket: a plastic foot under a metal ring.
function microCoax(b,plan){
 const r=body(plan),R=Math.min(r.w,r.h)*.33,h=1.25;
 b.use('cream').box(r.x0,r.y0,.02,r.x1,r.y1,.5,.06);
 b.use('gold').lathe(r.cx,r.cy,[[R*.7,.5],[R,.5],[R,h],[R*.82,h],[R*.82,.6],[0,.6]],{sides:28});
 b.use('gold').cylinder(r.cx,r.cy,.6,h-.2,.2,{sides:10});
 for(const p of plan.pads)b.use('tin').box(p.x-p.w*.38,p.y-p.h*.38,0,p.x+p.w*.38,p.y+p.h*.38,.12,.02);
}
// A valve: socket, the electrodes and their glass envelope.
function valve(b,plan){
 const r=body(plan),D=clamp(Math.min(r.w,r.h),14,40),H=D*2.6,{cx,cy}=r;
 b.use('black').lathe(cx,cy,[[0,.3],[D/2+1.4,.3],[D/2+1.4,4],[D/2,4.4],[0,4.4]],{sides:40});
 b.use('darkSteel').box(cx-D*.24,cy-D*.12,H*.22,cx+D*.24,cy+D*.12,H*.72,.3);
 b.use('nickel').lathe(cx,cy,[[0,H*.76],[D*.34,H*.76],[D*.34,H*.78],[0,H*.78]],{sides:24});
 b.use('nickel').lathe(cx,cy,[[0,H*.17],[D*.34,H*.17],[D*.34,H*.19],[0,H*.19]],{sides:24});
 b.use({rgb:[214,226,232],metal:0,rough:.06,alpha:.22}).lathe(cx,cy,[[D/2-.4,4.4],[D/2,6],[D/2,H*.82],[D/2*.92,H*.92],[D/2*.6,H*.985],[.9,H*1.01],[.4,H*1.06],[0,H*1.06]],{sides:40});
 legs(b,plan,{z:.5,r:.5});
}
// A banana socket, on the board or lying along it.
function banana(b,plan){
 const r=body(plan),colour={R:'red',B:'black',G:'green',Y:'yellow',L:'blue',N:'brown'}[/FCR7350([A-Z])/.exec(plan.name)?.[1]]||'red';
 if(/Horizontal/.test(plan.name)){
  const z=Math.min(r.w/2,7),toward=facing(plan,r),end=toward<0?r.y0:r.y1,far=toward<0?r.y1:r.y0;
  b.use('black').box(r.x0,Math.min(end,far),.3,r.x1,Math.max(end,far),z*2,.3);
  b.use(colour).rod([r.cx,end,z],[r.cx,end+toward*2.4,z],Math.min(r.w,z*2)*.42,{sides:28,caps:true});
  b.use('cavity').rod([r.cx,end+toward*2.4,z],[r.cx,end+toward*2.44,z],2,{sides:20,caps:true});
 }else{
  const R=Math.min(r.w,r.h)/2;
  b.use(colour).lathe(r.cx,r.cy,[[0,.2],[R,.2],[R,3],[R*.72,3.4],[R*.66,11],[R*.6,11.4],[2,11.4],[2,10.4],[0,10.4]],{sides:32});
 }
 legs(b,plan,{z:.4,r:.6,material:'brass'});
}
function generic(b,plan){
 const r=body(plan),through=plan.pads.some(p=>p.through);
 if(through){
  const h=clamp(Math.min(r.w,r.h)*.8,3,12);
  b.use(/Sensor|Optical|Display/.test(plan.lib)?'charcoal':'black').box(r.x0,r.y0,.4,r.x1,r.y1,h,.2);
  legs(b,plan,{z:.5});
  mark(b,r.cx,r.cy,h,r.w*.7,r.h*.5,{text:'value',color:'#dfe2e6'});
  return;
 }
 return surfacePart(b,plan);
}

// ---- matching ------------------------------------------------------------------------
const P_=name=>num(name,/_P(\d+(?:\.\d+)?)mm/,2.54);
const diodeBodies={'DO-35':[3.8,1.7,'glass'],'DO-34':[3,1.6,'glass'],'DO-41':[5.2,2.7],'DO-15':[7.6,3.6],'DO-27':[9.5,5.3],'DO-201AD':[9.5,5.3],'DO-201AE':[9.5,5.3],'DO-201':[9.5,5.3],'A-405':[5.2,2.7],'P600':[9.1,9.1],'T-1':[3.2,2.6],'5W':[8.9,3.7],'DO-204AL':[5.2,2.7],'DO-204AC':[7.6,3.6],'5KP':[9.1,8.9],'5KPW':[9.1,8.9]};
const chipValueKey=plan=>/^(R|RN)_/.test(plan.name)?plan.value:'';
// Heights from KiCad's models, for lines of connectors that share a builder.
const blockHeights={'Connector_Phoenix_GMSTB':11,'Connector_Phoenix_MC':9.2,'Connector_Phoenix_MC_HighVoltage':9.2,'Connector_Phoenix_MSTB':12,'Connector_Phoenix_SPT':14.4,'TerminalBlock_Ningbo-Kagnex':16.8};
const connectorStyles={Connector_Stocko:{h:14,material:'nylon'},Connector_Samtec_HPM_THT:{h:14.5},Connector_AMASS:{h:16,material:'yellow'},Connector_DIN:{h:11.6}};
const molexHeights=[[/Micro-Fit/,9.4],[/Mini-Fit_Sr/,14],[/Mini-Fit/,11.6],[/Mega-Fit/,16],[/Nano-Fit/,8.3],[/CLIK-Mate/,4.2],[/SlimStack/,1.2],[/PicoBlade/,3.6],[/MicroClasp/,4.6],[/Pico-Clasp/,3.4],[/Pico-EZmate/,1.3],[/Picoflex/,4.2],[/Pico-Lock/,1.6],[/SPOX/,8.2],[/Micro-Latch/,5.4],[/KK-396/,12],[/KK/,9],[/Sabre/,14],[/Panelmate/,3.6],[/DuraClik/,4.4],[/_SL/,8.6]];
const families=[
 // Nothing to draw: holes, fiducials, test points, ties, wires soldered to the board.
 [p=>/^(MountingHole|Fiducial|NetTie|TestPoint|Symbol|Mounting_Wuerth|MountingEquipment|Jumper|Panelization|Calibration_Scale|Connector_Wire|Connector_PCBEdge)$/.test(p.lib)||/^(MountingHole|Fiducial|TestPoint|NetTie|SolderWire)/.test(p.name),null],
 [p=>/^R_Shunt|WSR\d|WSL\d|WSK\d|Kelvin/.test(p.name),(b,p)=>shunt(b,p)],
 [p=>/^R_Array_(Concave|Convex)|^R_Cat16/.test(p.name),(b,p)=>chipArray(b,p)],
 [p=>/^R_Array_SIP/.test(p.name),(b,p)=>sipArray(b,p)],
 [p=>/^LED_(WS28|SK68|APA|PLCC|RGB_PLCC|Cree|LiteOn|Osram|Avago|Kingbright|SMD)|^LED_RGB/.test(p.name)&&!/^LED_\d{4}/.test(p.name)||p.lib==='LED_SMD'&&!/_\d+Metric/.test(p.name),(b,p)=>plccLed(b,p),p=>ledLens(p)],
 [p=>p.lib==='Display_7Segment',(b,p)=>sevenSegment(b,p)],
 [p=>/^L_Toroid|Toroid|^L_CommonMode_Toroid|^L_CommonModeChoke/.test(p.name),(b,p)=>toroid(b,p)],
 [p=>/^(U\.FL|IPEX|W\.FL|MHF)/.test(p.name),(b,p)=>microCoax(b,p)],
 [p=>/^(SMA|BNC|SMB|MCX|Coaxial)/.test(p.name)||p.lib==='Connector_Coaxial',(b,p)=>sma(b,p)],
 [p=>/^SW_DIP/.test(p.name),(b,p)=>dipSwitch(b,p)],
 [p=>/^SW_Slide|^SW_SPDT|^SW_CuK|^SW_NKK|^SW_E-Switch|^SW_MEC|^SW_Lever|^SW_XKB|^SW_Hirose|^SW_Copal/.test(p.name)&&p.pads.some(q=>q.through),(b,p)=>slideSwitch(b,p)],
 [p=>p.lib==='Button_Switch_SMD',(b,p)=>smdTactile(b,p)],
 [p=>p.lib==='Button_Switch_THT',(b,p)=>tactile(b,p)],
 [p=>/^Diode_Bridge/.test(p.name),(b,p)=>bridge(b,p)],
 [p=>p.lib==='Connector_FFC-FPC'||/_FPC|^Hirose_FH|^Molex_.*FFC/.test(p.name),(b,p)=>fpc(b,p)],
 [p=>p.lib==='Battery',(b,p)=>coinHolder(b,p)],
 [p=>/^Fuse_(BelFuse|Bourns_MF-R)/.test(p.name),(b,p)=>{const r=body(p);filmBox(b,p,r.w,r.h,r.w*1.7,'filmYellow');}],
 [p=>/^Fuse[Hh]older|^Fuse_(Littelfuse|Blade|Schurter)|^Fuse_/.test(p.name)&&!/_\d+Metric/.test(p.name),(b,p)=>fuseHolder(b,p)],
 // Passive chips.
 [p=>/^R_(\d{4,5})_\d+Metric/.exec(p.name),(b,p,m)=>chipResistor(b,p,m[1])],
 [p=>/^C_(\d{4,5})_\d+Metric/.exec(p.name),(b,p)=>chipCapacitor(b,p)],
 [p=>/^L_(\d{4,5})_\d+Metric/.exec(p.name),(b,p)=>chipCapacitor(b,p,{material:'ferrite'})],
 [p=>/^Fuse_(\d{4})_\d+Metric/.exec(p.name),(b,p)=>chipCapacitor(b,p,{material:'white'})],
 [p=>/^LED_(\d{4})_\d+Metric/.exec(p.name),(b,p)=>chipLed(b,p)],
 [p=>/^D_(\d{4,5})_\d+Metric/.exec(p.name),(b,p,m)=>smdDiode(b,p,{h:m[1].length>4?.2:.6})],
 [p=>/^CP_EIA-(\d{4})-(\d{2})/.exec(p.name),(b,p,m)=>tantalum(b,p,m[1],Number(m[2]))],
 [p=>/^C(?:P)?_Elec_(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)/.exec(p.name),(b,p,m)=>smdElectrolytic(b,p,Number(m[1]),Number(m[2]))],
 [p=>p.lib.startsWith('Inductor_SMD')&&p.pads.length<=4,(b,p)=>powerInductor(b,p,num(p.name,/x(\d+(?:\.\d+)?)mm/))],
 // Diodes and small packages.
 [p=>/^D_SOD-(\d+)/.exec(p.name),(b,p,m)=>smdDiode(b,p,{h:{'123':1.15,'323':.9,'523':.6,'128':1.05}[m[1]]||1})],
 [p=>/^D_SM[ABC]\b|^D_SM[ABC]_|^D_SM[ABC]$/.test(p.name),(b,p)=>smdDiode(b,p,{h:2.3,lead:.22})],
 [p=>/^D_(Mini|Micro)?MELF/.exec(p.name),(b,p,m)=>melf(b,p,{Mini:1.5,Micro:1.1}[m[1]]||2.5)],
 [p=>/^(SOT-223|TO-252|TO-263|TO-268|TO-277|SOT-89|SOT-669|TO-269|Infineon_PG)/.exec(p.name),(b,p,m)=>sotTab(b,p,{h:{'SOT-223':1.7,'TO-252':2.3,'TO-263':4.5,'TO-268':4.8,'SOT-89':1.5}[m[1]]||2})],
 [p=>/^(TSOT|SOT-|SC-|SC70|SOT\d)/.exec(p.name),(b,p)=>leaded(b,p,{h:/SOT-(323|363|353)|SC-?70/.test(p.name)?.95:1.1,standoff:.06,thickness:.13,dot:p.pads.length>3})],
 // ICs.
 [p=>p.lib==='Package_SIP'&&p.fab,(b,p)=>sip(b,p)],
 [p=>(p.lib==='Package_DIP'||/^(DIP|PDIP)-\d/.test(p.name))&&p.pads.every(q=>q.through)&&p.fab,(b,p)=>dip(b,p)],
 [p=>p.lib==='Package_DIP',(b,p)=>leaded(b,p,{h:3.6,standoff:.3,thickness:.26})],
 [p=>/^(?:[A-Za-z0-9]+_)*?(HTQFP|HLQFP|EQFP|LQFP|TQFP|VQFP|PQFP|MQFP|QFP)/.exec(p.name),(b,p,m)=>leaded(b,p,{h:{LQFP:1.55,TQFP:1.15,HTQFP:1.1,VQFP:1,PQFP:body(p).w>16?3.4:2.1,MQFP:2.4}[m[1]]||1.55,thickness:.15})],
 [p=>/^(TSSOP|MSOP|VSSOP|TSOP|HTSSOP|HVSSOP|Texas_.*TSSOP|VSON)/.exec(p.name),(b,p)=>leaded(b,p,{h:1.1,thickness:.13})],
 [p=>/^(SSOP|QSOP|HSSOP)/.exec(p.name),(b,p)=>leaded(b,p,{h:1.75,thickness:.15})],
 [p=>/^(SOIC|SOP|SO-|HSOP|PSOP|SOJ)/.exec(p.name)||p.lib==='Package_SO',(b,p)=>leaded(b,p,{h:/SOIC-(1[68]|2[0-8])_7|W$|SO-/.test(p.name)?2.5:1.72,thickness:.2})],
 [p=>/^DirectFET/.test(p.name),(b,p)=>noLeads(b,p,{h:.62})],
 [p=>/^(QFN|DFN|VQFN|WQFN|UQFN|TQFN|VDFN|WDFN|UDFN|TDFN|HVQFN|SON|WSON|VSON|USON|UFQFPN|LFCSP|MLF|MLPQ|PQFN)/.exec(p.name)||/^(Package_DFN_QFN|Package_SON|Package_LGA)$/.test(p.lib),(b,p)=>noLeads(b,p,{h:/WQFN|WDFN|WSON/.test(p.name)?.75:/UQFN|UDFN|USON/.test(p.name)?.55:.9})],
 [p=>/^(BGA|LFBGA|TFBGA|FBGA|UFBGA|WLCSP|CSP|VFBGA|Xilinx|Altera|Lattice|MAPBGA)/.exec(p.name)||/^(Package_BGA|Package_CSP)$/.test(p.lib),(b,p)=>ballGrid(b,p,{h:/WLCSP|CSP/.test(p.name)?.5:1.2})],
 // Through-hole power and small signal.
 [p=>/^TO-92/.test(p.name),(b,p)=>to92(b,p)],
 [p=>/^(?:Fairchild_|PowerIntegrations_)?(TO-220|TO-218|TO-247|TO-126|TO-3P|TO-264|TO-251|TO-262)/.exec(p.name),(b,p,m)=>powerPackage(b,p,m[1]==='TO-218'?'TO-247':m[1])],
 [p=>/^SIPAK/.test(p.name),(b,p)=>powerPackage(b,p,'TO-251')],
 [p=>/^TO-(3|5|18|39|46|52|72|75|78|99|100)\b/.exec(p.name),(b,p,m)=>metalCan(b,p,m[1]==='3'?{d:22,h:9}:m[1]==='18'||m[1]==='46'||m[1]==='52'?{d:4.7,h:4.5}:{d:8.5,h:6.3})],
 // Axial and radial.
 [p=>/^R_Axial_Power_L(\d+(?:\.\d+)?)mm_W(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>axial(b,p,{L:Number(m[1]),D:Number(m[2]),vertical:false,material:'white',bone:false})],
 [p=>/^R_Axial.*_L(\d+(?:\.\d+)?)mm_D(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>axial(b,p,{L:Number(m[1]),D:Number(m[2]),vertical:/Vertical/.test(p.name),bands:bandFor(p.value),material:Number(m[1])>9?'white':'beige'}),p=>p.value],
 [p=>/^R_[A-Z]{2}\d+_L(\d+(?:p\d+)?)_D(\d+(?:p\d+)?)/.exec(p.name),(b,p,m)=>axial(b,p,{L:num(m[1],/(.+)/),D:num(m[2],/(.+)/),vertical:false,material:'white',bone:false,leadR:.42})],
 [p=>/^L_Axial_L(\d+(?:\.\d+)?)mm_D(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>axial(b,p,{L:Number(m[1]),D:Number(m[2]),vertical:/Vertical/.test(p.name),material:'green'})],
 [p=>/^C_Axial_L(\d+(?:\.\d+)?)mm_D(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>axial(b,p,{L:Number(m[1]),D:Number(m[2]),vertical:/Vertical/.test(p.name),material:'yellow',bone:false})],
 [p=>/^CP_Axial_L(\d+(?:\.\d+)?)mm_D(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>axial(b,p,{L:Number(m[1]),D:Number(m[2]),vertical:/Vertical/.test(p.name),material:'sleeveBlue',bone:false})],
 [p=>/^D_(DO-[\dA-Z]+|A-405|P600|T-1|5W|5KPW?)/.exec(p.name),(b,p,m)=>{const t=diodeBodies[m[1]]||[5.2,2.7];axial(b,p,{L:t[0],D:t[1],vertical:/Vertical/.test(p.name),material:t[2]||'black',bone:false,stripe:t[2]?'black':'sleeveStripe',leadR:t[1]>4?.6:.32});}],
 [p=>/^C(?:P)?_Radial_D(\d+(?:\.\d+)?)mm(?:_H(\d+(?:\.\d+)?)mm)?/.exec(p.name),(b,p,m)=>radial(b,p,Number(m[1]),Number(m[2])||0)],
 [p=>/^C_Disc_D(\d+(?:\.\d+)?)mm_W(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>disc(b,p,Number(m[1]),Number(m[2]))],
 [p=>/^C_Rect_L(\d+(?:\.\d+)?)mm_W(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>filmBox(b,p,Number(m[1]),Number(m[2]))],
 [p=>/^RV_Disc_D(\d+(?:\.\d+)?)mm_W(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>disc(b,p,Number(m[1]),Number(m[2]),'varistor')],
 [p=>/^L_Radial_D(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>radial(b,p,Number(m[1]),num(p.name,/_H(\d+(?:\.\d+)?)mm/)||Number(m[1])*.9)],
 [p=>/^LED_D(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>ledRound(b,p,Number(m[1])),p=>ledLens(p)],
 // Connectors.
 [p=>/^PinHeader_\d+x\d+/.test(p.name),(b,p)=>pinHeader(b,p,P_(p.name))],
 [p=>/^PinSocket_\d+x\d+/.test(p.name),(b,p)=>pinSocket(b,p,P_(p.name))],
 [p=>/^(IDC-Header|Box_Header|BoxHeader|IDC-Socket)/.test(p.name),(b,p)=>boxHeader(b,p)],
 [p=>/^JST_([A-Z]+)/.exec(p.name),(b,p,m)=>wireConnector(b,p,{h:{XH:7,PH:6,EH:6.8,SH:4.2,ZH:4.8,GH:4.5,VH:11,XA:9}[m[1]]||7,wall:m[1]==='SH'||m[1]==='GH'?.3:.55})],
 [p=>/^Molex_(KK|Micro|Mini|Pico|SL|CLIK|Nano)/.test(p.name)||p.lib==='Connector_Molex',(b,p)=>wireConnector(b,p,{h:molexHeights.find(([re])=>re.test(p.name))?.[1]||9})],
 [p=>p.lib==='Connector_Wuerth'||/^Harwin|^Hirose|^Samtec|^TE_/.test(p.name),(b,p)=>wireConnector(b,p,{h:6,material:'black',...connectorStyles[p.lib]})],
 [p=>/^TerminalBlock|^PhoenixContact_|^Phoenix/.test(p.name)||p.lib.startsWith('TerminalBlock')||p.lib.startsWith('Connector_Phoenix'),(b,p)=>terminalBlock(b,p,P_(p.name)||5.08)],
 [p=>/^DSUB-/.test(p.name)||p.lib==='Connector_Dsub',(b,p)=>dsub(b,p)],
 [p=>/^USB_(Micro|Mini)/.test(p.name),(b,p)=>usbConnector(b,p,[7.8,2.9])],
 [p=>/^USB_C/.test(p.name),(b,p)=>usbConnector(b,p,[8.9,3.2])],
 [p=>/^USB_A/.test(p.name),(b,p)=>usbConnector(b,p,[13.2,6.4])],
 [p=>/^USB_B/.test(p.name),(b,p)=>usbConnector(b,p,[12,11])],
 [p=>/^HDMI_Micro/.test(p.name),(b,p)=>usbConnector(b,p,[6.4,2.9])],
 [p=>/^HDMI/.test(p.name),(b,p)=>usbConnector(b,p,[14.2,5.9])],
 [p=>/^DVI-/.test(p.name),(b,p)=>dsub(b,p)],
 [p=>p.lib==='Connector_Card',(b,p)=>cardSocket(b,p)],
 [p=>/^BarrelJack/.test(p.name),(b,p)=>barrelJack(b,p)],
 [p=>/^RJ\d/.test(p.name)||p.lib==='Connector_RJ',(b,p)=>rj45(b,p)],
 [p=>p.lib==='Connector_Audio'||/^Jack_/.test(p.name),(b,p)=>audioJack(b,p)],
 // Switches and the rest.
 [p=>/^SW_PUSH|^SW_Tactile|^SW_TH_Tactile|^SW_Push_/.test(p.name),(b,p)=>tactile(b,p)],
 [p=>/^Potentiometer_Bourns_32|^Potentiometer_Bourns_3[0-9]|^Trimmer/.test(p.name)&&p.lib!=='Potentiometer_SMD',(b,p)=>trimmer(b,p)],
 [p=>p.lib==='Potentiometer_THT',(b,p)=>rotaryPot(b,p)],
 [p=>p.lib==='Rotary_Encoder'||/^RotaryEncoder|^Encoder/.test(p.name),(b,p)=>encoder(b,p)],
 [p=>/^Crystal_HC|^Crystal_AT310|^Crystal_C\d/.test(p.name),(b,p)=>crystalCan(b,p)],
 [p=>/^Crystal_SMD|^Oscillator_SMD|^Resonator_SMD/.test(p.name),(b,p)=>smdCan(b,p,{h:/Oscillator/.test(p.name)?1.2:.8})],
 [p=>/^Oscillator_DIP/.test(p.name),(b,p)=>{const r=body(p);b.use('nickel').box(r.x0,r.y0,.5,r.x1,r.y1,5.2,.5);legs(b,p,{z:.6,r:.24});}],
 [p=>/^Relay/.test(p.name)||p.lib.startsWith('Relay'),(b,p)=>relay(b,p)],
 [p=>p.lib.startsWith('Transformer'),(b,p)=>transformer(b,p)],
 [p=>/^Buzzer_(\d+)x/.exec(p.name),(b,p,m)=>buzzer(b,p,Number(m[1]))],
 [p=>p.lib.startsWith('Converter')||/^Converter/.test(p.name),(b,p)=>powerModule(b,p,{h:p.lib==='Converter_ACDC'?16:10.4})],
 [p=>p.lib==='Heatsink',(b,p)=>heatsink(b,p)],
 [p=>/^RaspberryPi_Pico/.test(p.name),(b,p)=>moduleBoard(b,p,{material:'pcbGreen',draw:(r,z)=>picoDetails(b,r,z)})],
 [p=>/^Arduino_(Nano|Micro)/.test(p.name),(b,p)=>moduleBoard(b,p,{material:'pcbBlue'})],
 [p=>/^Arduino|^CircuitLab_Arduino|Arduino_UNO/.test(p.name),(b,p)=>moduleBoard(b,p,{material:'pcbBlue',z:1})],
 [p=>/ESP32_DevKit|ESP32-DevKit|WEMOS|NodeMCU/.test(p.name),(b,p)=>moduleBoard(b,p,{material:'pcbBlack'})],
 [p=>p.lib==='Module',(b,p)=>moduleBoard(b,p,{material:'pcbGreen'})],
 [p=>p.lib.startsWith('Connector')&&p.pads.length>1,(b,p)=>wireConnector(b,p,{h:7,material:'black',...connectorStyles[p.lib]})],
 [p=>/^LED/.test(p.lib),(b,p)=>{const r=body(p);b.use(ledLens(p)).box(r.x0,r.y0,.5,r.x1,r.y1,/Horizontal/.test(p.name)?4:Math.max(8,Math.min(r.w,r.h)*1.5),.3);legs(b,p,{z:.6,r:.25});}],
 [p=>/^RF_(Antenna|Converter)$/.test(p.lib),(b,p)=>noLeads(b,p,{h:p.lib==='RF_Antenna'?1.3:.8})],
 [p=>p.lib.startsWith('RF_')||/^ESP(32)?-|^ESP32-|^nRF/.test(p.name),(b,p)=>rfModule(b,p)],
 // Smaller families, by library.
 [p=>p.lib==='Button_Switch_Keyboard',(b,p)=>keySwitch(b,p)],
 [p=>p.lib==='Socket',(b,p)=>chipSocket(b,p)],
 [p=>p.lib==='Package_LCC'&&/Socket/.test(p.name),(b,p)=>plccSocket(b,p)],
 [p=>p.lib==='Package_LCC'&&/PLCC/.test(p.name),(b,p)=>plcc(b,p)],
 [p=>p.lib==='Package_LCC',(b,p)=>noLeads(b,p,{h:1.7})],
 [p=>/^HDSM-/.test(p.name),(b,p)=>sevenSegment(b,p)],
 [p=>/^HDSP-48|^HLCP-J/.test(p.name),(b,p)=>barGraph(b,p)],
 [p=>p.lib==='Display',(b,p)=>displayModule(b,p)],
 [p=>/^Choke_|^L_CommonMode_|^L_Mount_|^L_SELF|^L_Wurth_WE-HCFT/.test(p.name),(b,p)=>choke(b,p)],
 [p=>/^L_Radial_L/.test(p.name),(b,p)=>shieldedCoil(b,p)],
 [p=>/^R_LDR/.test(p.name),(b,p)=>ldr(b,p)],
 [p=>/^LaserDiode/.test(p.name),(b,p)=>{const r=body(p),d=Math.min(r.w,r.h)-1;metalCan(b,p,{d,h:Math.max(3,d*.7),window:true});}],
 [p=>/^Finder_/.test(p.name),(b,p)=>relay(b,p)],
 [p=>p.lib==='OptoDevice',(b,p)=>opto(b,p)],
 [p=>p.lib.startsWith('Sensor'),(b,p)=>sensorPart(b,p)],
 [p=>p.lib==='Buzzer_Beeper',(b,p)=>anyBuzzer(b,p)],
 [p=>/^C_Trimmer/.test(p.name)||p.lib==='Potentiometer_SMD',(b,p)=>smdTrimmer(b,p)],
 [p=>/^Crystal_(?:DS\d+|Round)_D(\d+(?:\.\d+)?)mm(?:_L(\d+(?:\.\d+)?)mm)?/.exec(p.name),(b,p,m)=>crystalTube(b,p,Number(m[1]),Number(m[2])||0)],
 [p=>/^R_Axial_Shunt_L(\d+(?:\.\d+)?)mm_W(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>{axial(b,p,{L:Number(m[1]),D:Number(m[2]),vertical:false,material:'white',bone:false});legs(b,p,{z:Number(m[2])*.5,r:.3});}],
 [p=>/^R_Box_L(\d+(?:\.\d+)?)mm_W(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>filmBox(b,p,Number(m[1]),Number(m[2]),Number(m[2])*1.1,'white')],
 [p=>/^R_Radial_Power_L(\d+(?:\.\d+)?)mm_W(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>filmBox(b,p,Number(m[1]),Number(m[2]),Number(m[1])*1.9,'white')],
 [p=>/^R_Bare_Metal_Element_L\d+(?:\.\d+)?mm_W(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>bareElement(b,p,Number(m[1]))],
 [p=>/^CP_Radial_Tantal_D(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>disc(b,p,Number(m[1]),Number(m[1])*.62,'tantalum')],
 [p=>/^Pin_D(\d+(?:\.\d+)?)mm_L(\d+(?:\.\d+)?)mm/.exec(p.name),(b,p,m)=>solderPin(b,p,Number(m[1]),Number(m[2]))],
 [p=>p.lib==='Valve',(b,p)=>valve(b,p)],
 [p=>/^Banana/.test(p.name),(b,p)=>banana(b,p)],
 [p=>/^GDT_/.test(p.name),(b,p)=>melf(b,p,Math.min(body(p).w,body(p).h))],
 [p=>p.lib==='Filter',(b,p)=>{const k=Math.min(body(p).w,body(p).h);if(p.pads.filter(q=>q.through).length*2>p.pads.length)return powerModule(b,p,{h:clamp(k*.9,6,18)});if(/SAW/.test(p.name))return smdCan(b,p,{h:1.3});noLeads(b,p,{h:clamp(k*.3,.6,3)});}],
 [p=>p.lib==='Transistor_Power_Module',(b,p)=>powerModule(b,p,{h:12})],
 [p=>/^Resonator/.test(p.name)&&p.pads.some(q=>q.through),(b,p)=>{const r=body(p);filmBox(b,p,r.w,r.h,Math.max(8.5,r.w*1.1),'discCeramic');}],
 [p=>/^(Heraeus_TO-92|SOD-70)/.test(p.name),(b,p)=>to92(b,p)],
 [p=>/^(?:Analog_)?TO-(8|11|12|17|33|38|46)\b/.test(p.name),(b,p)=>{const r=body(p),d=Math.min(r.w,r.h)-1;metalCan(b,p,{d,h:Math.max(3,d*.62),window:/Window/.test(p.name)});}],
 [p=>p.lib==='Diode_SMD'&&p.pads.length<=3,(b,p)=>smdDiode(b,p)],
 [p=>/^(Package_|Diode_SMD|Inductor_SMD|Capacitor_SMD)/.test(p.lib)&&p.pads.every(q=>!q.through),(b,p)=>surfacePart(b,p,clamp(Math.min(body(p).w,body(p).h)*.3,.6,2.4))],
];

// Resistor code as printed on a chip, for the marking on its top.
export function chipCode(value){
 const m=/^\s*(\d+(?:[.,]\d+)?)\s*(R|K|k|M)?(\d*)/.exec(String(value));
 if(!m)return '';
 const unit=/k/i.test(m[2]||'')?1e3:m[2]==='M'?1e6:1,base=m[3]&&m[2]?Number(`${m[1]}.${m[3]}`):Number(m[1].replace(',','.')),ohms=base*unit;
 if(!Number.isFinite(ohms)||ohms<=0)return '';
 if(ohms<10)return ohms.toFixed(ohms<1?2:1).replace('.','R').replace(/^0R/,'R');
 const exponent=Math.floor(Math.log10(ohms))-1,digits=Math.round(ohms/Math.pow(10,exponent));
 return `${digits}${exponent}`;
}
// The built-in model of a footprint. `key` tells models apart so they can be shared.
export function partModel(fp){
 const plan=readPlan(fp);
 if(!plan.pads.length&&!plan.fab)return null;
 for(const [test,build,extra]of families){
  const match=test(plan);
  if(!match)continue;
  if(!build)return null;
  return {key:modelKey(plan,extra?extra(plan):chipValueKey(plan)&&''),plan,build:mesh=>build(mesh,plan,match)};
 }
 if(!plan.pads.length)return null;
 return {key:modelKey(plan,''),plan,generic:true,build:mesh=>generic(mesh,plan)};
}
const modelKey=(plan,extra)=>`${plan.id}|${plan.pads.length}|${Math.round(plan.pads.reduce((s,p,i)=>s+(p.x*3.1+p.y*7.3+p.w+p.h)*(i%7+1),0)*100)}|${extra||''}`;
export function buildModel(model){
 const mesh=new Mesh();
 model.build(mesh);
 const out=mesh.finish();
 out.marks=mesh.marks||[];
 return out;
}
// How many of a list of footprints have a model of their own.
export const hasOwnModel=fp=>{const m=partModel(fp);return !!m&&!m.generic;};
