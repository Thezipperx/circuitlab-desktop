// Built-in footprint library. Generated from package dimensions, under the same
// names KiCad uses, so a board made here keeps its meaning when opened there and
// "update from library" finds the part. The user's KiCad libraries, when present,
// are read directly and take precedence.
import {quote,number as n,stringify} from './sexpr.mjs';
import {readFootprint,placeFootprint,flipFootprint,setFootprintField,setFootprintProperty} from './model.mjs';

const uid=()=>crypto.randomUUID();
const SILK=.12,FAB=.1,COURT=.05;
const SMD=['F.Cu','F.Mask','F.Paste'],THT=['*.Cu','*.Mask'],NPTH=['*.Cu','*.Mask'];

class Builder{
 constructor(id,descr,tags,attr){this.id=id;this.descr=descr;this.tags=tags;this.attr=attr;this.pads=[];this.graphics=[];this.top=-2;this.bottom=2;this.body=null;}
 stroke(w){return ['stroke',['width',n(w)],['type','solid']];}
 tail(layer){return [['layer',quote(layer)],['uuid',quote(uid())]];}
 line(x1,y1,x2,y2,layer,w){this.graphics.push(['fp_line',['start',n(x1),n(y1)],['end',n(x2),n(y2)],this.stroke(w),...this.tail(layer)]);return this;}
 poly(points,layer,w){for(let i=0;i+1<points.length;i++)this.line(points[i][0],points[i][1],points[i+1][0],points[i+1][1],layer,w);return this;}
 rect(x0,y0,x1,y1,layer,w){this.graphics.push(['fp_rect',['start',n(x0),n(y0)],['end',n(x1),n(y1)],this.stroke(w),['fill','no'],...this.tail(layer)]);return this;}
 circle(cx,cy,r,layer,w){this.graphics.push(['fp_circle',['center',n(cx),n(cy)],['end',n(cx+r),n(cy)],this.stroke(w),['fill','no'],...this.tail(layer)]);return this;}
 arc(x0,y0,xm,ym,x1,y1,layer,w){this.graphics.push(['fp_arc',['start',n(x0),n(y0)],['mid',n(xm),n(ym)],['end',n(x1),n(y1)],this.stroke(w),...this.tail(layer)]);return this;}
 courtyard(x0,y0,x1,y1){this.top=Math.min(this.top,y0);this.bottom=Math.max(this.bottom,y1);return this.rect(x0,y0,x1,y1,'F.CrtYd',COURT);}
 fab(x0,y0,x1,y1){return this.rect(x0,y0,x1,y1,'F.Fab',FAB);}
 // Fabrication outline with the pin 1 corner cut, as IPC-7351 draws it.
 fabCorner(x0,y0,x1,y1,c=.8){return this.poly([[x0+c,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0+c],[x0+c,y0]],'F.Fab',FAB);}
 smd(number,x,y,w,h,{shape='roundrect',rr=.25,angle=0,layers=SMD}={}){
  const r=shape==='roundrect'?[['roundrect_rratio',n(rr)]]:[];
  this.pads.push(['pad',quote(number),'smd',shape,angle?['at',n(x),n(y),n(angle)]:['at',n(x),n(y)],['size',n(w),n(h)],['layers',...layers.map(quote)],...r,['uuid',quote(uid())]]);
  return this;
 }
 tht(number,x,y,w,h,drill,{shape='circle',rr=.25,oval=null}={}){
  const r=shape==='roundrect'?[['roundrect_rratio',n(rr)]]:[];
  const d=oval?['drill','oval',n(oval[0]),n(oval[1])]:['drill',n(drill)];
  this.pads.push(['pad',quote(number),'thru_hole',shape,['at',n(x),n(y)],['size',n(w),n(h)],d,['layers',...THT.map(quote)],['remove_unused_layers','no'],...r,['uuid',quote(uid())]]);
  return this;
 }
 npth(x,y,d){this.pads.push(['pad',quote(''),'np_thru_hole','circle',['at',n(x),n(y)],['size',n(d),n(d)],['drill',n(d)],['layers',...NPTH.map(quote)],['uuid',quote(uid())]]);return this;}
 finish(){
  const [lib,name]=this.id.split(':');
  const text=(field,value,x,y,layer,hidden)=>['property',quote(field),quote(value),['at',n(x),n(y),'0'],['layer',quote(layer)],...(hidden?[['hide','yes']]:[]),['uuid',quote(uid())],['effects',['font',['size','1','1'],['thickness',field==='Reference'?'0.15':'0.15']]]];
  const node=['footprint',quote(this.id),['layer','"F.Cu"'],['uuid',quote(uid())],['at','0','0'],['descr',quote(this.descr)],['tags',quote(this.tags)],
   text('Reference','REF**',0,this.top-.75,'F.SilkS',false),text('Value',name,0,this.bottom+.75,'F.Fab',false),
   text('Datasheet','',0,0,'F.Fab',true),text('Description','',0,0,'F.Fab',true),
   ['attr',...this.attr],...this.graphics,...this.pads,['embedded_fonts','no']];
  if(this.model!==null)node.push(['model',quote(`\${KICAD9_3DMODEL_DIR}/${lib}.3dshapes/${name}.step`),['offset',['xyz','0','0','0']],['scale',['xyz','1','1','1']],['rotate',['xyz','0','0','0']]]);
  return node;
 }
}

const families=new Map();
const define=(id,descr,tags,attr,fn,meta={})=>families.set(id,{id,descr,tags,attr,fn,...meta});

// ---- two-terminal chips ---------------------------------------------------------
function chip(id,descr,padW,padH,cx,hl,hw,cl,cw,{rr=.25,polar=false,body='chip',height=.5}={}){
 define(id,descr,'',['smd'],g=>{
  g.smd('1',-cx,0,padW,padH,{rr}).smd('2',cx,0,padW,padH,{rr}).fab(-hl,-hw,hl,hw).courtyard(-cl,-cw,cl,cw);
  const y=Math.max(hw,padH/2)+.11,x=cx-padW/2-.2;
  if(polar){g.poly([[hl,-y],[-cl,-y],[-cl,y],[hl,y]],'F.SilkS',SILK);}
  else if(x>.15){g.line(-x,-y,x,-y,'F.SilkS',SILK).line(-x,y,x,y,'F.SilkS',SILK);}
 },{body:{kind:body,l:2*hl,w:2*hw,h:height}});
}
const metric=[
 ['0402','1005',.54,.64,.51,.525,.27,.93,.47],['0603','1608',.8,.95,.825,.8,.4125,1.48,.73],['0805','2012',1.025,1.4,.9125,1,.625,1.68,.95],
 ['1206','3216',1.125,1.75,1.4625,1.6,.8,2.28,1.13],['1210','3225',1.125,2.65,1.4625,1.6,1.245,2.28,1.58],['2010','5025',1.225,2.65,2.3125,2.5,1.25,3.25,1.58],['2512','6332',1.225,3.35,2.9625,3.15,1.6,3.83,1.93],
];
for(const [imp,met,...v]of metric)chip(`Resistor_SMD:R_${imp}_${met}Metric`,`Resistor SMD ${imp} (${met} metric)`,...v,{rr:.25,height:.45});
const caps=[
 ['0402','1005',.56,.62,.48,.5,.25,.91,.46],['0603','1608',.9,.95,.775,.8,.4,1.48,.73],['0805','2012',1,1.45,.95,1,.625,1.7,.98],
 ['1206','3216',1.15,1.8,1.475,1.6,.8,2.3,1.15],['1210','3225',1.15,2.7,1.475,1.6,1.25,2.3,1.6],
];
for(const [imp,met,...v]of caps)chip(`Capacitor_SMD:C_${imp}_${met}Metric`,`Capacitor SMD ${imp} (${met} metric)`,...v,{body:'cap',height:.8});
chip('Inductor_SMD:L_0805_2012Metric','Inductor SMD 0805',.875,1.2,1.0625,1,.625,1.75,.85,{body:'cap',height:.8});
chip('Inductor_SMD:L_1206_3216Metric','Inductor SMD 1206',1.05,1.9,1.575,1.6,.8,2.28,1.2,{rr:.2,body:'cap',height:1});
chip('Inductor_SMD:L_1210_3225Metric','Inductor SMD 1210',1.25,2.65,1.4,1.6,1.25,2.28,1.58,{rr:.2,body:'cap',height:1.4});
chip('Fuse:Fuse_0805_2012Metric','Fuse SMD 0805',.975,1.4,.9375,1,.625,1.68,.95,{body:'cap',height:.7});
chip('Fuse:Fuse_1206_3216Metric','Fuse SMD 1206',1.25,1.75,1.4,1.6,.8,2.28,1.13,{rr:.2,body:'cap',height:.8});
chip('LED_SMD:LED_0603_1608Metric','LED SMD 0603',.875,.95,.7875,.8,.4,1.48,.73,{polar:true,body:'led',height:.6});
chip('LED_SMD:LED_0805_2012Metric','LED SMD 0805',.975,1.4,.9375,1,.6,1.68,.95,{polar:true,body:'led',height:.7});
chip('LED_SMD:LED_1206_3216Metric','LED SMD 1206',1.25,1.75,1.4,1.6,.8,2.28,1.13,{rr:.2,polar:true,body:'led',height:.8});
const diodes=[['D_SOD-123',.9,1.2,1.65,1.4,.9,2.35,1.15,.25,1.1],['D_SOD-323',.6,.45,1.05,.85,.65,1.6,.85,.25,.9],['D_SMA',2.5,1.8,2,2.3,1.5,3.5,1.75,.139,2.2],['D_SMB',2.5,2.3,2.15,2.3,2,3.65,2.25,.109,2.3],['D_SMC',3.3,2.5,3.4,3.55,3.1,4.9,3.35,.1,2.5]];
for(const [name,w,h,cx,hl,hw,cl,cw,rr,height]of diodes)chip('Diode_SMD:'+name,`Diode ${name.slice(2)}`,w,h,cx,hl,hw,cl,cw,{rr,polar:true,body:'diode',height});
define('Capacitor_SMD:CP_Elec_6.3x5.4','Electrolytic SMD 6.3x5.4','',['smd'],g=>{
 g.smd('1',-2.8,0,3.5,1.6,{rr:.156}).smd('2',2.8,0,3.5,1.6,{rr:.156}).courtyard(-4.8,-3.55,4.8,3.55).circle(0,0,3.15,'F.Fab',FAB);
 g.poly([[-3.3,-1],[-3.3,-2.2],[-2.2,-3.3],[3.3,-3.3],[3.3,-1]],'F.Fab',FAB).poly([[-3.3,1],[-3.3,2.2],[-2.2,3.3],[3.3,3.3],[3.3,1]],'F.Fab',FAB);
 g.poly([[3.41,-1.06],[3.41,-3.41],[-2.26,-3.41],[-3.41,-2.26],[-3.41,-1.06]],'F.SilkS',SILK).poly([[3.41,1.06],[3.41,3.41],[-2.26,3.41],[-3.41,2.26],[-3.41,1.06]],'F.SilkS',SILK);
},{body:{kind:'can',d:6.3,h:5.4}});

// ---- transistors and SMD packages ---------------------------------------------
define('Package_TO_SOT_SMD:SOT-23','SOT-23, 3 pins','',['smd'],g=>{
 g.smd('1',-.9375,-.95,1.475,.6).smd('2',-.9375,.95,1.475,.6).smd('3',.9375,0,1.475,.6).fabCorner(-.65,-1.45,.65,1.45,.325).courtyard(-1.93,-1.7,1.93,1.7);
 g.poly([[.76,-1.56],[-.76,-1.56]],'F.SilkS',SILK).poly([[-.76,1.56],[.76,1.56]],'F.SilkS',SILK).line(.76,-1.56,.76,-.61,'F.SilkS',SILK).line(.76,1.56,.76,.61,'F.SilkS',SILK);
},{body:{kind:'ic',l:1.3,w:2.9,h:1.1}});
for(const [pins,name]of [[5,'SOT-23-5'],[6,'SOT-23-6']])define('Package_TO_SOT_SMD:'+name,`SOT-23, ${pins} pins`,'',['smd'],g=>{
 g.smd('1',-1.1375,-.95,1.325,.6).smd('2',-1.1375,0,1.325,.6).smd('3',-1.1375,.95,1.325,.6);
 if(pins===5)g.smd('4',1.1375,.95,1.325,.6).smd('5',1.1375,-.95,1.325,.6);
 else g.smd('4',1.1375,.95,1.325,.6).smd('5',1.1375,0,1.325,.6).smd('6',1.1375,-.95,1.325,.6);
 g.fabCorner(-.8,-1.45,.8,1.45,.4).courtyard(-2.05,-1.7,2.05,1.7).line(-.91,1.56,.91,1.56,'F.SilkS',SILK).line(-.91,-1.56,.91,-1.56,'F.SilkS',SILK);
},{body:{kind:'ic',l:1.6,w:2.9,h:1.1}});
define('Package_TO_SOT_SMD:SOT-223-3_TabPin2','SOT-223, 3 pins, tab on pin 2','',['smd'],g=>{
 g.smd('1',-3.15,-2.3,2,1.5).smd('2',-3.15,0,2,1.5).smd('3',-3.15,2.3,2,1.5).smd('2',3.15,0,2,3.8).fabCorner(-1.85,-3.35,1.85,3.35,.9).courtyard(-4.4,-3.6,4.4,3.6);
 g.line(-1.91,-3.41,1.91,-3.41,'F.SilkS',SILK).line(-1.91,3.41,1.91,3.41,'F.SilkS',SILK).line(1.91,-3.41,1.91,-2.1,'F.SilkS',SILK).line(1.91,3.41,1.91,2.1,'F.SilkS',SILK);
},{body:{kind:'ic',l:3.7,w:6.7,h:1.7}});
define('Package_TO_SOT_SMD:TO-252-2','TO-252 (DPAK), 2 pins and tab','',['smd'],g=>{
 g.smd('1',-5.04,-2.28,2.2,1.2,{rr:.208}).smd('3',-5.04,2.28,2.2,1.2,{rr:.208}).smd('2',1.26,0,6.4,5.8,{rr:.05,layers:['F.Cu','F.Mask']});
 for(const [x,y]of [[-.415,-1.525],[-.415,1.525],[2.935,-1.525],[2.935,1.525]])g.smd('',x,y,3.05,2.75,{rr:.091,layers:['F.Paste']});
 g.fab(-2.86,-3.25,4.11,3.25).courtyard(-6.39,-3.5,4.71,3.5).line(-3.1,-3.45,3.11,-3.45,'F.SilkS',SILK).line(-3.1,3.45,3.11,3.45,'F.SilkS',SILK);
},{body:{kind:'ic',l:6.97,w:6.5,h:2.3}});

function gull(id,descr,pins,pitch,padX,padW,padH,hl,hw,cl,cw,height=1.5,rr=.25){
 define(id,descr,'',['smd'],g=>{
  const half=pins/2,y0=-(half-1)*pitch/2;
  for(let i=0;i<half;i++)g.smd(String(i+1),-padX,y0+i*pitch,padW,padH,{rr});
  for(let i=0;i<half;i++)g.smd(String(pins-i),padX,y0+i*pitch,padW,padH,{rr});
  g.fabCorner(-hl,-hw,hl,hw,Math.min(1,hl/2)).courtyard(-cl,-cw,cl,cw);
  const x=hl+.11,y=hw+.11;
  g.line(-x,-y,x,-y,'F.SilkS',SILK).line(-x,y,x,y,'F.SilkS',SILK);
  g.line(-x,-y,-padX-padW/2,-y,'F.SilkS',SILK);
 },{body:{kind:'ic',l:2*hl,w:2*hw,h:height}});
}
gull('Package_SO:SOIC-8_3.9x4.9mm_P1.27mm','SOIC-8, 3.9x4.9 mm',8,1.27,2.475,1.95,.6,1.95,2.45,3.7,2.7);
gull('Package_SO:SOIC-14_3.9x8.7mm_P1.27mm','SOIC-14, 3.9x8.7 mm',14,1.27,2.475,1.95,.6,1.95,4.325,3.7,4.58);
gull('Package_SO:SOIC-16_3.9x9.9mm_P1.27mm','SOIC-16, 3.9x9.9 mm',16,1.27,2.475,1.95,.6,1.95,4.95,3.7,5.2);
gull('Package_SO:SOIC-16W_7.5x10.3mm_P1.27mm','SOIC-16 wide, 7.5x10.3 mm',16,1.27,4.65,2.05,.6,3.75,5.15,5.93,5.4,2.4);
gull('Package_SO:TSSOP-14_4.4x5mm_P0.65mm','TSSOP-14, 4.4x5 mm',14,.65,2.8625,1.475,.4,2.2,2.5,3.85,2.75,1);
gull('Package_SO:TSSOP-16_4.4x5mm_P0.65mm','TSSOP-16, 4.4x5 mm',16,.65,2.8625,1.475,.4,2.2,2.5,3.85,2.75,1);

// ---- through hole --------------------------------------------------------------
function dip(pins,width=7.62){
 const name=`DIP-${pins}_W${width.toFixed(2)}mm`,half=pins/2,last=(half-1)*2.54,inset=width>10?.255:.635;
 define('Package_DIP:'+name,`${pins}-pin DIP, ${width} mm between rows`,'',['through_hole'],g=>{
  for(let i=0;i<half;i++)g.tht(String(i+1),0,i*2.54,1.6,1.6,.8,i?{}:{shape:'roundrect',rr:.15625});
  for(let i=0;i<half;i++)g.tht(String(pins-i),width,i*2.54,1.6,1.6,.8);
  g.poly([[inset+1,-1.27],[width-inset,-1.27],[width-inset,last+1.27],[inset,last+1.27],[inset,-.27],[inset+1,-1.27]],'F.Fab',FAB);
  g.courtyard(-1.06,-1.53,width+1.05,last+1.53);
  const xl=1.16,xr=width-1.16,m=width/2;
  g.poly([[m-1,-1.33],[xl,-1.33],[xl,last+1.33],[xr,last+1.33],[xr,-1.33],[m+1,-1.33]],'F.SilkS',SILK).arc(m-1,-1.33,m,-.33,m+1,-1.33,'F.SilkS',SILK);
 },{body:{kind:'dip',l:width-2*inset,w:last+2.54,h:3.3,cx:width/2,cy:last/2}});
}
for(const count of [4,6,8,14,16,18,20,24,28])dip(count);
for(const count of [24,28,40])dip(count,15.24);

function axial(id,descr,pitch,bodyL,bodyD,drill,pad,{polar=false,kind='axial'}={}){
 define(id,descr,'',['through_hole'],g=>{
  const a=(pitch-bodyL)/2,b=a+bodyL,r=bodyD/2,first=polar?{shape:'roundrect',rr:.15}:{};
  g.tht('1',0,0,pad,pad,drill,first).tht('2',pitch,0,pad,pad,drill).fab(a,-r,b,r).line(0,0,a,0,'F.Fab',FAB).line(pitch,0,b,0,'F.Fab',FAB).courtyard(-pad/2-.25,-r-.25,pitch+pad/2+.25,r+.25);
  const s=Math.max(a-.12,pad/2+.24);
  g.poly([[s,-r-.12],[pitch-s,-r-.12]],'F.SilkS',SILK).poly([[s,r+.12],[pitch-s,r+.12]],'F.SilkS',SILK);
  if(polar)g.line(a+bodyL*.15,-r,a+bodyL*.15,r,'F.Fab',FAB).line(a+bodyL*.15,-r-.12,a+bodyL*.15,r+.12,'F.SilkS',SILK);
 },{body:{kind,l:bodyL,d:bodyD,cx:pitch/2}});
}
axial('Resistor_THT:R_Axial_DIN0204_L3.6mm_D1.6mm_P7.62mm_Horizontal','Resistor axial DIN0204',7.62,3.6,1.6,.7,1.4);
axial('Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P7.62mm_Horizontal','Resistor axial DIN0207, 7.62 mm',7.62,6.3,2.5,.8,1.6);
axial('Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal','Resistor axial DIN0207, 10.16 mm',10.16,6.3,2.5,.8,1.6);
axial('Resistor_THT:R_Axial_DIN0309_L9.0mm_D3.2mm_P12.70mm_Horizontal','Resistor axial DIN0309, 12.7 mm',12.7,9,3.2,.8,1.6);
axial('Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal','Diode DO-35',7.62,4,2,.8,1.6,{polar:true,kind:'diodeAxial'});
axial('Diode_THT:D_DO-41_SOD81_P10.16mm_Horizontal','Diode DO-41',10.16,5.2,2.7,1.1,2.2,{polar:true,kind:'diodeAxial'});
axial('Diode_THT:D_DO-201AD_P15.24mm_Horizontal','Diode DO-201AD',15.24,9.5,5.2,1.6,3.2,{polar:true,kind:'diodeAxial'});
axial('Inductor_THT:L_Axial_L9.5mm_D4.0mm_P15.24mm_Horizontal_Fastron_SMCC','Inductor axial',15.24,9.5,4,1,2);
function disc(id,descr,pitch,w,t,drill=.8,pad=1.6){
 define(id,descr,'',['through_hole'],g=>{
  g.tht('1',0,0,pad,pad,drill).tht('2',pitch,0,pad,pad,drill);
  const x0=(pitch-w)/2,x1=x0+w,r=t/2;
  g.fab(x0,-r,x1,r).courtyard(Math.min(x0,-pad/2)-.25,-r-.25,Math.max(x1,pitch+pad/2)+.25,r+.25);
  g.line(x0-.12,-r-.12,x1+.12,-r-.12,'F.SilkS',SILK).line(x0-.12,r+.12,x1+.12,r+.12,'F.SilkS',SILK);
 },{body:{kind:'disc',l:w,t,h:Math.max(5,w),cx:pitch/2}});
}
disc('Capacitor_THT:C_Disc_D5.0mm_W2.5mm_P5.00mm','Ceramic disc 5 mm',5,5,2.5);
disc('Capacitor_THT:C_Disc_D7.5mm_W2.5mm_P5.00mm','Ceramic disc 7.5 mm',5,7.5,2.5,1,2);
disc('Capacitor_THT:C_Rect_L7.2mm_W3.0mm_P5.00mm_FKS2_FKP2_MKS2_MKP2','Film capacitor 7.2x3 mm',5,7.2,3);
function radial(diameter,pitch,drill=.8,pad=1.6){
 const name=`CP_Radial_D${diameter.toFixed(1)}mm_P${pitch.toFixed(2)}mm`;
 define('Capacitor_THT:'+name,`Electrolytic radial ${diameter} mm`,'',['through_hole'],g=>{
  const cx=pitch/2,r=diameter/2;
  g.tht('1',0,0,pad,pad,drill,{shape:'roundrect',rr:.15625}).tht('2',pitch,0,pad,pad,drill).circle(cx,0,r,'F.Fab',FAB).circle(cx,0,r+.12,'F.SilkS',SILK).courtyard(cx-r-.25,-r-.25,cx+r+.25,r+.25);
  g.line(-r+cx-1.6,-r*.85,-r+cx-.6,-r*.85,'F.SilkS',SILK).line(-r+cx-1.1,-r*.85-.5,-r+cx-1.1,-r*.85+.5,'F.SilkS',SILK);
 },{body:{kind:'can',d:diameter,h:Math.max(7,diameter*1.4),cx:pitch/2}});
}
radial(5,2);radial(6.3,2.5);radial(8,3.5);radial(10,5,1,2);radial(12.5,5,1.2,2.4);
for(const [name,d,cx]of [['LED_D3.0mm',3,1.27],['LED_D5.0mm',5,1.27]])define('LED_THT:'+name,`LED ${d} mm`,'',['through_hole'],g=>{
 g.tht('1',0,0,1.8,1.8,.9,{shape:'rect'}).tht('2',2.54,0,1.8,1.8,.9).circle(cx,0,d/2,'F.Fab',FAB).courtyard(cx-d/2-.71,-d/2-.71,cx+d/2+.32,d/2+.71);
 g.arc(cx+d/2+.2,-1,cx-d/2-.2+d+.4,0,cx+d/2+.2,1,'F.Fab',FAB);
 g.line(-.29,-d/2-.49,-.29,-1.08,'F.SilkS',SILK).line(-.29,d/2+.49,-.29,1.08,'F.SilkS',SILK);
},{body:{kind:'led',round:true,d,h:d+2,cx}});
define('Package_TO_SOT_THT:TO-92_Inline','TO-92 inline','',['through_hole'],g=>{
 g.tht('1',0,0,1.05,1.5,.75,{shape:'rect'}).tht('2',1.27,0,1.05,1.5,.75,{shape:'oval'}).tht('3',2.54,0,1.05,1.5,.75,{shape:'oval'});
 g.line(-.5,1.65,3.04,1.65,'F.Fab',FAB).arc(-.5,1.65,1.27,-2.48,3.04,1.65,'F.Fab',FAB).courtyard(-1.46,-2.73,4,2.01).line(-.53,1.85,3.07,1.85,'F.SilkS',SILK).arc(-.53,1.85,1.27,-2.6,3.07,1.85,'F.SilkS',SILK);
},{body:{kind:'to92',cx:1.27}});
function power(id,descr,pitch,padW,padH,drill,bx0,by0,bx1,by1,cx0,cy0,cx1,cy1,height){
 define(id,descr,'',['through_hole'],g=>{
  g.tht('1',0,0,padW,padH,drill,{shape:'rect'}).tht('2',pitch,0,padW,padH,drill,{shape:'oval'}).tht('3',2*pitch,0,padW,padH,drill,{shape:'oval'}).fab(bx0,by0,bx1,by1).courtyard(cx0,cy0,cx1,cy1).rect(bx0-.11,by0-.11,bx1+.11,by1+.11,'F.SilkS',SILK);
 },{body:{kind:'power',l:bx1-bx0,w:by1-by0,h:height,cx:(bx0+bx1)/2,cy:(by0+by1)/2}});
}
power('Package_TO_SOT_THT:TO-220-3_Vertical','TO-220 vertical',2.54,1.905,2,1.1,-2.46,-3.15,7.54,1.25,-2.71,-3.4,7.79,1.5,15);
power('Package_TO_SOT_THT:TO-247-3_Vertical','TO-247 vertical',5.45,2.5,4.5,1.5,-2.5,-2.33,13.4,2.7,-2.75,-2.58,13.65,2.95,20);
define('Crystal:Crystal_HC49-4H_Vertical','Crystal HC49-4H','',['through_hole'],g=>{
 g.tht('1',0,0,1.5,1.5,.8).tht('2',4.88,0,1.5,1.5,.8).fab(-3.085,-2.325,7.965,2.325).courtyard(-3.59,-2.83,8.47,2.83).rect(-3.195,-2.435,8.075,2.435,'F.SilkS',SILK);
},{body:{kind:'crystal',l:11,w:4.6,h:3.6,cx:2.44}});
define('Potentiometer_THT:Potentiometer_Bourns_3386P_Vertical','Trimmer 3386P','',['through_hole'],g=>{
 g.tht('1',0,0,1.44,1.44,.8).tht('2',2.54,-2.54,1.44,1.44,.8).tht('3',0,-5.08,1.44,1.44,.8).fab(-4.78,-7.305,4.75,2.225).courtyard(-5.03,-7.56,5,2.48).rect(-4.89,-7.415,4.86,2.335,'F.SilkS',SILK);
},{body:{kind:'box',l:9.5,w:9.5,h:4.8,cx:0,cy:-2.54,color:'blue'}});
define('Varistor:RV_Disc_D7mm_W3.4mm_P5mm','Varistor disc 7 mm','',['through_hole'],g=>{
 g.tht('1',0,0,1.6,1.6,.6).tht('2',5,1.3,1.6,1.6,.6).fab(-1,-1.05,6,2.35).courtyard(-1.25,-1.3,6.25,2.6).rect(-1,-1.05,6,2.35,'F.SilkS',SILK);
},{body:{kind:'disc',l:7,t:3.4,h:8,cx:2.5,cy:.65}});
define('OptoDevice:R_LDR_5.1x4.3mm_P3.4mm_Vertical','Photoresistor 5 mm','',['through_hole'],g=>{
 g.tht('1',0,0,1.5,1.5,.8).tht('2',3.4,0,1.5,1.5,.8).circle(1.7,0,2.55,'F.Fab',FAB).circle(1.7,0,2.67,'F.SilkS',SILK).courtyard(-1.1,-2.9,4.5,2.9);
},{body:{kind:'can',d:5.1,h:2.5,cx:1.7,color:'ceramic'}});
define('Button_Switch_THT:SW_PUSH_6mm','Tactile switch 6 mm','',['through_hole'],g=>{
 g.tht('1',0,0,2,2,1.1).tht('2',0,4.5,2,2,1.1).tht('1',6.5,0,2,2,1.1).tht('2',6.5,4.5,2,2,1.1).fab(.25,-.75,6.25,5.25).courtyard(-1.5,-1.5,8,6).rect(-.25,-1,6.75,5.5,'F.SilkS',SILK);
},{body:{kind:'box',l:6,w:6,h:3.5,cx:3.25,cy:2.25,color:'black'}});
define('Buzzer_Beeper:Buzzer_12x9.5RM7.6','Buzzer 12 mm','',['through_hole'],g=>{
 g.tht('1',0,0,2,2,1,{shape:'rect'}).tht('2',7.6,0,2,2,1).circle(3.8,0,6,'F.Fab',FAB).circle(3.8,0,6.1,'F.SilkS',SILK).courtyard(-2.45,-6.25,10.05,6.25);
},{body:{kind:'can',d:12,h:9.5,cx:3.8,color:'black'}});
define('Relay_THT:Relay_SPDT_SANYOU_SRD_Series_Form_C','Relay SPDT SRD','',['through_hole'],g=>{
 g.tht('1',0,0,3,3,1.3).tht('2',1.95,6.05,2.5,2.5,1).tht('3',14.15,6.05,3,3,1.3).tht('4',14.2,-6,3,3,1.3).tht('5',1.95,-5.95,2.5,2.5,1).fab(-1.3,-7.7,18.3,7.7).courtyard(-1.55,-7.95,18.55,7.95).rect(-1.4,-7.8,18.4,7.8,'F.SilkS',SILK);
},{body:{kind:'box',l:19.6,w:15.4,h:15.3,cx:8.5,cy:0,color:'blue'}});
for(const [d,m]of [[2.2,'M2'],[2.7,'M2.5'],[3.2,'M3'],[4.3,'M4']])define(`MountingHole:MountingHole_${d}mm_${m}`,`Mounting hole ${m}`,'',['exclude_from_pos_files','exclude_from_bom'],g=>{
 g.npth(0,0,d).circle(0,0,d/2+.25,'F.CrtYd',COURT);g.top=-d/2-.5;g.bottom=d/2+.5;g.model=null;
},{virtual:true});
define('TestPoint:TestPoint_Pad_D1.5mm','Test point 1.5 mm','',['exclude_from_pos_files','exclude_from_bom'],g=>{
 g.smd('1',0,0,1.5,1.5,{shape:'circle',layers:['F.Cu','F.Mask']}).circle(0,0,1,'F.CrtYd',COURT).circle(0,0,.95,'F.SilkS',SILK);g.model=null;
},{virtual:true});
define('Fiducial:Fiducial_1mm_Mask2mm','Fiducial','',['smd','exclude_from_bom'],g=>{
 g.pads.push(['pad',quote(''),'smd','circle',['at','0','0'],['size','1','1'],['layers','"F.Cu"','"F.Mask"'],['solder_mask_margin','0.5'],['uuid',quote(uid())]]);
 g.circle(0,0,1.25,'F.CrtYd',COURT).circle(0,0,1,'F.Fab',FAB);g.model=null;
},{virtual:true});

function header(rows,cols){
 const name=`PinHeader_${cols}x${String(rows).padStart(2,'0')}_P2.54mm_Vertical`;
 define('Connector_PinHeader_2.54mm:'+name,`Pin header ${cols}x${rows}, 2.54 mm`,'',['through_hole'],g=>{
  let number=1;
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){g.tht(String(number),c*2.54,r*2.54,1.7,1.7,1,number===1?{shape:'rect'}:{});number++;}
  const x1=(cols-1)*2.54+1.27,y1=(rows-1)*2.54+1.27;
  g.fab(-1.27,-1.27,x1,y1).courtyard(-1.77,-1.77,x1+.5,y1+.5);
  g.poly([[-1.38,0],[-1.38,-1.38],[0,-1.38]],'F.SilkS',SILK).poly([[-1.38,1.27],[-1.38,y1+.11],[x1+.11,y1+.11],[x1+.11,-1.38],[1.27,-1.38]],'F.SilkS',SILK);
 },{body:{kind:'header',cols,rows}});
}
for(let i=1;i<=40;i++)header(i,1);
for(let i=2;i<=20;i++)header(i,2);
for(const count of [2,3,4,5,6,8])define(`TerminalBlock_Phoenix:TerminalBlock_Phoenix_MKDS-1,5-${count}-5.08_1x${String(count).padStart(2,'0')}_P5.08mm_Horizontal`,`Terminal block ${count} ways, 5.08 mm`,'',['through_hole'],g=>{
 for(let i=0;i<count;i++)g.tht(String(i+1),i*5.08,0,2.6,2.6,1.3,i?{}:{shape:'roundrect',rr:.096});
 const x1=(count-1)*5.08+2.54;
 g.fab(-2.54,-5.2,x1,4.6).courtyard(-3.04,-5.71,x1+.51,5.1).rect(-2.66,-5.32,x1+.12,4.72,'F.SilkS',SILK);
},{body:{kind:'box',l:(count-1)*5.08+5.08,w:9.8,h:10,cx:(count-1)*2.54,cy:-.3,color:'green'}});

// Module carriers. Their pads are named after the module pins, in pin order.
function moduleCarrier(id,descr,columns,width,height,body){
 define(id,descr,'',['through_hole'],g=>{
  for(const column of columns){
   column.names.forEach((name,i)=>{g.tht(name,column.x,column.y+i*2.54,1.7,1.7,1,g.pads.length?{shape:'oval'}:{shape:'rect'});});
  }
  g.fab(body[0],body[1],body[0]+width,body[1]+height).courtyard(body[0]-.25,body[1]-.25,body[0]+width+.25,body[1]+height+.25).rect(body[0]-.12,body[1]-.12,body[0]+width+.12,body[1]+height+.12,'F.SilkS',SILK);
  g.model=null;
 },{body:{kind:'module',l:width,w:height,h:6,cx:body[0]+width/2,cy:body[1]+height/2}});
}
const seq=(from,to)=>Array.from({length:to-from+1},(_,i)=>String(from+i));
moduleCarrier('CircuitLab:Arduino_UNO_Carrier','Arduino Uno headers',[
 {x:0,y:0,names:seq(1,10)},{x:48.26,y:-13.97,names:seq(11,24)},
],53.34,68.58,[-3,-17]);
moduleCarrier('CircuitLab:ESP32_DevKit_Carrier','ESP32 DevKit 2x16 headers',[
 {x:0,y:0,names:seq(1,16)},{x:25.4,y:0,names:seq(17,31)},
],28,51,[-1.3,-5]);
define('CircuitLab:Generic_Pads','Generic pads','',['through_hole'],()=>{},{hidden:true});

export const footprintFamilies=()=>[...families.values()].filter(f=>!f.hidden);
export const hasFootprint=id=>families.has(id);
export function footprintBody(id){return families.get(id)?.body||null;}

// Fresh, unplaced footprint tree; uuids are new on every call.
export function buildFootprint(id){
 const family=families.get(id);
 if(!family)return null;
 const g=new Builder(id,family.descr,family.tags,family.attr);
 family.fn(g);
 return g.finish();
}
// A footprint read from a library file becomes one of the board: it gets an identity and a
// position, and drops the header the file had of its own.
export function boardFootprint(node){
 const raw=structuredClone(node);
 for(let i=raw.length-1;i>1;i--)if(Array.isArray(raw[i])&&['version','generator','generator_version'].includes(raw[i][0]))raw.splice(i,1);
 const has=name=>raw.some((item,i)=>i>0&&Array.isArray(item)&&item[0]===name);
 let at=raw.findIndex((item,i)=>i>0&&Array.isArray(item)&&item[0]==='layer');
 at=at<0?2:at+1;
 if(!has('uuid'))raw.splice(at,0,['uuid',quote(crypto.randomUUID())]);
 if(!has('at'))raw.splice(at+1,0,['at','0','0']);
 return raw;
}
export function instantiate(id,{ref='REF**',value='',x=0,y=0,rot=0,side='front',path='',node=null,board=null}={}){
 const raw=node?boardFootprint(node):buildFootprint(id);
 if(!raw)return null;
 let fp=readFootprint(raw,board);
 // KiCad gives every footprint on a board a Datasheet and a Description, empty if need be.
 if(node)for(const name of ['Datasheet','Description'])if(!Object.hasOwn(fp.properties,name))fp=setFootprintProperty(fp,name,'',board);
 if(side==='back')fp=flipFootprint(fp,board);
 fp=setFootprintField(fp,'Reference',ref,board);
 if(value)fp=setFootprintField(fp,'Value',value,board);
 fp=placeFootprint(fp,{x,y,rot},board);
 if(path){
  const copy=structuredClone(fp.raw),at=copy.findIndex(item=>Array.isArray(item)&&item[0]==='attr');
  copy.splice(at,0,['path',quote(path)]);
  fp=readFootprint(copy,board);
 }
 return fp;
}
export const footprintText=id=>stringify(buildFootprint(id));
