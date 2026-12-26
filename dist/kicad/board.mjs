// The copper of a KiCad board: its tracks, vias, pads and zones, with the net of each one. It is only read, to know what the
// tracks do to a circuit; nothing here draws or changes a board. What is not copper stays in KiCad's file.
import {parseSexpr,unquote,find,findAll,numberOf,textOf} from './sexpr.mjs';

/** The pieces of the file one by one: a board has millions of characters, and most of them are drawings and models. */
function* pieces(text,wanted){
 let i=text.indexOf('(')+1;if(!i||!/^\(kicad_pcb\b/.test(text.slice(i-1,i+12)))throw Error('El archivo no es una placa de KiCad.');
 const n=text.length;while(i<n){
  const c=text.charCodeAt(i);if(c===41)return;if(c!==40){if(c===34){i++;while(i<n&&text.charCodeAt(i)!==34){if(text.charCodeAt(i)===92)i++;i++;}}i++;continue;}
  let end=i+1;while(end<n&&text.charCodeAt(end)>32&&text.charCodeAt(end)!==41&&text.charCodeAt(end)!==40)end++;const name=text.slice(i+1,end);
  let depth=1,k=end;for(;k<n&&depth;k++){const q=text.charCodeAt(k);if(q===40)depth++;else if(q===41)depth--;else if(q===34){k++;while(k<n&&text.charCodeAt(k)!==34){if(text.charCodeAt(k)===92)k++;k++;}}}
  if(depth)throw Error('El archivo de la placa está incompleto.');
  if(wanted.has(name))yield [name,parseSexpr(text.slice(i,k))];i=k;
 }
 // Whole blocks and nothing after them: the file was cut between two of them.
 throw Error('El archivo de la placa está incompleto.');
}
const at=(node,name)=>{const p=find(node,name);return p?[Number(p[1]),Number(p[2])]:null;},fine=v=>Math.round(v*1e4)/1e4;
/** The points of an arc through three, close enough for its copper. */
function arcPoints([x1,y1],[xm,ym],[x2,y2]){
 const d=2*(x1*(ym-y2)+xm*(y2-y1)+x2*(y1-ym));if(Math.abs(d)<1e-9)return [[x1,y1],[x2,y2]];
 const a=x1*x1+y1*y1,b=xm*xm+ym*ym,c=x2*x2+y2*y2,cx=(a*(ym-y2)+b*(y2-y1)+c*(y1-ym))/d,cy=(a*(x2-xm)+b*(x1-x2)+c*(xm-x1))/d,r=Math.hypot(x1-cx,y1-cy),turn=v=>(v%(2*Math.PI)+2*Math.PI)%(2*Math.PI),from=Math.atan2(y1-cy,x1-cx),middle=turn(Math.atan2(ym-cy,xm-cx)-from),whole=turn(Math.atan2(y2-cy,x2-cx)-from),sweep=middle<=whole?whole:whole-2*Math.PI,count=Math.max(2,Math.ceil(Math.abs(sweep)/.35));
 return Array.from({length:count+1},(_,i)=>i===0?[x1,y1]:i===count?[x2,y2]:[cx+r*Math.cos(from+sweep*i/count),cy+r*Math.sin(from+sweep*i/count)]);
}
/** The same outline with fewer points: none of those left out was farther than `most` from the line that stays. */
function simpler(points,most=.05){
 if(points.length<8)return points;const keep=new Uint8Array(points.length);keep[0]=keep[points.length-1]=1;const pending=[[0,points.length-1]];
 while(pending.length){const [a,b]=pending.pop(),[ax,ay]=points[a],[bx,by]=points[b],dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy;let far=most,at=-1;for(let i=a+1;i<b;i++){const [x,y]=points[i],t=l?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/l)):0,d=Math.hypot(x-ax-t*dx,y-ay-t*dy);if(d>far){far=d;at=i;}}if(at>0){keep[at]=1;pending.push([a,at],[at,b]);}}
 return points.filter((_,i)=>keep[i]);
}
const inside=(x,y,points)=>{let hit=false;for(let i=0,j=points.length-1;i<points.length;j=i++){const [xi,yi]=points[i],[xj,yj]=points[j];if(yi>y!==yj>y&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)hit=!hit;}return hit;};
export const insidePolygon=inside;
/** Where along a segment the closest place to a point is, from 0 to 1, and how far. */
export function closest([x1,y1,x2,y2],x,y){const dx=x2-x1,dy=y2-y1,l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((x-x1)*dx+(y-y1)*dy)/l)):0;return [t,Math.hypot(x1+t*dx-x,y1+t*dy-y)];}
/** How far a point is from a polygon: nothing inside of it. */
export function fromPolygon(x,y,points){
 if(inside(x,y,points))return 0;let best=Infinity;for(let i=0,j=points.length-1;i<points.length;j=i++){const [ax,ay]=points[j],dx=points[i][0]-ax,dy=points[i][1]-ay,l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/l)):0;best=Math.min(best,Math.hypot(ax+t*dx-x,ay+t*dy-y));}return best;
}
/** Points all along an outline, and its middle: a spoke may cross a pad from side to side without a corner of either in the other. */
export const sampled=points=>[...points.flatMap(([x,y],i)=>{const [a,b]=points[(i+1)%points.length],count=Math.max(1,Math.min(40,Math.ceil(Math.hypot(a-x,b-y)/.1)));return Array.from({length:count},(_,k)=>[x+(a-x)*k/count,y+(b-y)*k/count]);}),[points.reduce((s,p)=>s+p[0],0)/points.length,points.reduce((s,p)=>s+p[1],0)/points.length]];
/** The outline of a pad on the board, and those of the drawings that some have added. A circle and an oval are close enough with 24 sides. */
export function padShapes({x,y,w,h,angle,round,more}){
 const a=angle*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a),r=Math.min(w,h)/2,own=round?Array.from({length:24},(_,i)=>{const t=(i+.5)*Math.PI/12,c=Math.cos(t),s=Math.sin(t);return [c*r+Math.sign(c)*(w/2-r),s*r+Math.sign(s)*(h/2-r)];}):[[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]];
 return [own.map(([u,v])=>[x+u*cos+v*sin,y-u*sin+v*cos]),...(more||[])];
}

/** Reads a board. Lengths are in millimetres, and `y` grows downwards, as in KiCad. */
export function readCopper(text,name=''){
 // Some versions of KiCad 8 left out a parenthesis in the teardrops, and KiCad reads those files all the same.
 if(text.includes(')filter_ratio'))text=text.replaceAll(')filter_ratio',')(filter_ratio');
 const wanted=new Set(['net','layers','setup','general','segment','arc','via','zone','footprint','module','gr_line','gr_rect','gr_arc','gr_circle','gr_poly']);
 const nets=[''],numbered=new Map([['0',0]]),named=new Map([['',0]]),layerOf=new Map(),layers=[],tracks=[],vias=[],pads=[],zones=[],outline=[],parts=[];let thickness=1.6,stack=null;
 // Up to KiCad 9 a net is a number with a name declared before; since KiCad 10 it is only its name.
 const netOf=node=>{const n=find(node,'net');if(!n)return 0;if(n.length>2||n[1]?.charCodeAt(0)===34||!numbered.has(n[1])){const said=unquote(n[2]??n[1]??'');if(!named.has(said)){named.set(said,nets.length);nets.push(said);}return named.get(said);}return numbered.get(n[1]);};
 const copper=node=>layerOf.get(textOf(node,'layer'));
 const track=(points,width,layer,net)=>{if(layer===undefined||!(width>0))return;for(let i=1;i<points.length;i++)tracks.push([fine(points[i-1][0]),fine(points[i-1][1]),fine(points[i][0]),fine(points[i][1]),fine(width),layer,net]);};
 const edge=(node,points)=>{if(textOf(node,'layer')==='Edge.Cuts')for(let i=1;i<points.length;i++)outline.push([fine(points[i-1][0]),fine(points[i-1][1]),fine(points[i][0]),fine(points[i][1])]);};
 /** A drawing that is part of a pad, as polygons in the coordinates of the pad. */
 const drawn=node=>{
  const kind=node[0],width=numberOf(node,'width')||numberOf(find(node,'stroke')||[],'width'),thick=points=>points.slice(1).map(([bx,by],i)=>{const [ax,ay]=points[i],l=Math.hypot(bx-ax,by-ay)||1,nx=-(by-ay)/l*width/2,ny=(bx-ax)/l*width/2;return [[ax+nx,ay+ny],[bx+nx,by+ny],[bx-nx,by-ny],[ax-nx,ay-ny]];});
  if(kind==='gr_poly'){const p=(find(node,'pts')||[]).slice(1).filter(Array.isArray).flatMap(q=>q[0]==='xy'?[[Number(q[1]),Number(q[2])]]:q[0]==='arc'?arcPoints(at(q,'start'),at(q,'mid'),at(q,'end')):[]);return p.length>2?[p]:[];}
  if(kind==='gr_rect'){const [a,b]=at(node,'start'),[c,d]=at(node,'end');return [[[a,b],[c,b],[c,d],[a,d]]];}
  if(kind==='gr_circle'){const [cx,cy]=at(node,'center'),[ex,ey]=at(node,'end'),r=Math.hypot(ex-cx,ey-cy)+width/2;return [Array.from({length:24},(_,i)=>[cx+r*Math.cos(i*Math.PI/12),cy+r*Math.sin(i*Math.PI/12)])];}
  if(!(width>0))return [];if(kind==='gr_line')return thick([at(node,'start'),at(node,'end')]);if(kind==='gr_arc'&&at(node,'mid'))return thick(arcPoints(at(node,'start'),at(node,'mid'),at(node,'end')));return [];
 };
 for(const [kind,node]of pieces(text,wanted)){
  if(kind==='net'){const said=unquote(node[2]??'');if(!named.has(said)){named.set(said,nets.length);nets.push(said);}numbered.set(node[1],named.get(said));}
  else if(kind==='general')thickness=numberOf(node,'thickness',1,1.6)||1.6;
  else if(kind==='layers'){const list=node.slice(1).filter(Array.isArray).map(l=>unquote(l[1])).filter(l=>/\.Cu$/.test(l)),depth=l=>l==='F.Cu'?-1:l==='B.Cu'?1e9:Number(/\d+/.exec(l)?.[0]||0);list.sort((a,b)=>depth(a)-depth(b)).forEach((l,i)=>{layerOf.set(l,i);layers.push({name:l});});}
  else if(kind==='setup')stack=find(node,'stackup')||null;
  else if(kind==='segment')track([at(node,'start'),at(node,'end')],numberOf(node,'width'),copper(node),netOf(node));
  else if(kind==='arc')track(arcPoints(at(node,'start'),at(node,'mid'),at(node,'end')),numberOf(node,'width'),copper(node),netOf(node));
  else if(kind==='via'){const [x,y]=at(node,'at'),between=(find(node,'layers')||[]).slice(1).map(l=>layerOf.get(unquote(l))).filter(l=>l!==undefined);vias.push([fine(x),fine(y),fine(numberOf(node,'size')),fine(numberOf(node,'drill')),Math.min(...between),Math.max(...between),netOf(node)]);}
  else if(kind==='zone'){
   const net=netOf(node);if(!net||find(node,'keepout'))continue;
   for(const fill of findAll(node,'filled_polygon')){const layer=copper(fill)??copper(node),points=(find(fill,'pts')||[]).slice(1).filter(Array.isArray).map(p=>[Number(p[1]),Number(p[2])]);if(layer!==undefined&&points.length>2)zones.push({net,layer,points});}
  }else if(kind==='footprint'||kind==='module'){
   const [x,y]=at(node,'at')||[0,0],turn=numberOf(node,'at',3),a=turn*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a),ref=unquote(findAll(node,'property').find(p=>unquote(p[1])==='Reference')?.[2]??findAll(node,'fp_text').find(p=>p[1]==='reference')?.[2]??''),part=parts.length;
   const place=([px,py])=>[x+px*cos+py*sin,y-px*sin+py*cos];
   for(const p of findAll(node,'pad')){
    const net=netOf(p),where=at(p,'at');if(!net||!where)continue;const [px,py]=place(where),names=(find(p,'layers')||[]).slice(1).map(unquote),on=layers.map((l,i)=>names.includes('*.Cu')||names.includes(l.name)||names.includes('F&B.Cu')&&(i===0||i===layers.length-1)?i:-1).filter(i=>i>=0);
    if(!on.length)continue;const angle=numberOf(p,'at',3),b=angle*Math.PI/180,spin=([u,v])=>[u*Math.cos(b)+v*Math.sin(b),v*Math.cos(b)-u*Math.sin(b)],off=find(find(p,'drill')||[],'offset'),[ox,oy]=off?spin([Number(off[1]),Number(off[2])]):[0,0],more=p[3]==='custom'?(find(p,'primitives')||[]).slice(1).filter(Array.isArray).flatMap(drawn).map(shape=>shape.map(q=>{const [u,v]=spin(q);return [fine(px+u),fine(py+v)];})):[];
    pads.push({ref,number:unquote(p[1]),x:fine(px+ox),y:fine(py+oy),w:fine(numberOf(p,'size',1)),h:fine(numberOf(p,'size',2)),angle,round:p[3]==='circle'||p[3]==='oval'?1:0,on,net,part,...(more.length?{more}:{})});
   }
   parts.push([ref,fine(x),fine(y)]);
  }else if(kind==='gr_line')edge(node,[at(node,'start'),at(node,'end')]);
  else if(kind==='gr_rect'){const [a,b]=at(node,'start'),[c,d]=at(node,'end');edge(node,[[a,b],[c,b],[c,d],[a,d],[a,b]]);}
  else if(kind==='gr_arc'){const mid=at(node,'mid');if(mid)edge(node,arcPoints(at(node,'start'),mid,at(node,'end')));}
  else if(kind==='gr_circle'){const [cx,cy]=at(node,'center'),[ex,ey]=at(node,'end'),r=Math.hypot(ex-cx,ey-cy);edge(node,Array.from({length:49},(_,i)=>[cx+r*Math.cos(i*Math.PI/24),cy+r*Math.sin(i*Math.PI/24)]));}
  else if(kind==='gr_poly'){const p=(find(node,'pts')||[]).slice(1).filter(Array.isArray).map(q=>[Number(q[1]),Number(q[2])]);if(p.length>2)edge(node,[...p,p[0]]);}
 }
 if(!layers.length)throw Error('La placa no tiene capas de cobre.');
 // How deep each layer is and how thick its copper: from the stackup, or evenly spread.
 let depth=0,seen=0,laminate=0,share=0;if(stack)for(const l of findAll(stack,'layer')){const said=unquote(l[1]),size=numberOf(l,'thickness'),i=layerOf.get(said);if(i!==undefined){Object.assign(layers[i],{depth:fine(depth+size/2),thickness:size||.035});seen++;}else if(/^dielectric/i.test(said)){laminate+=size*(numberOf(l,'epsilon_r',1,4.5)||4.5);share+=size;}if(seen||i!==undefined)depth+=size;}
 if(seen<layers.length)layers.forEach((l,i)=>Object.assign(l,{depth:layers.length>1?fine(thickness*i/(layers.length-1)):0,thickness:.035}));
 // What touches each island of a zone: a pad with thermal reliefs has the ends of its spokes inside.
 const islands=zones.map(z=>{
  const box=[Infinity,Infinity,-Infinity,-Infinity];for(const [x,y]of z.points){box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);}
  const near=(x,y,m)=>x>box[0]-m&&x<box[2]+m&&y>box[1]-m&&y<box[3]+m,cell=2,grid=new Map();z.points.forEach((p,i)=>{const k=Math.floor(p[0]/cell)+','+Math.floor(p[1]/cell);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(i);});
  // Its sides, by the squares that they go through, since a long one has no corner near most of what touches it; and by the rows that
  // they cross, which are the only ones that say whether a point is inside.
  const sides=new Map(),rows=new Map(),into=(map,k,side)=>{const list=map.get(k);if(list)list.push(side);else map.set(k,[side]);};
  z.points.forEach(([x,y],i)=>{
   const [u,v]=z.points[i?i-1:z.points.length-1],side=[x,y,u,v],count=Math.max(1,Math.ceil(Math.hypot(u-x,v-y)/(cell/2)));let last='';for(let s=0;s<=count;s++){const k=Math.floor((x+(u-x)*s/count)/cell)+','+Math.floor((y+(v-y)*s/count)/cell);if(k===last)continue;last=k;into(sides,k,side);}
   for(let r=Math.floor(Math.min(y,v)/cell),end=Math.floor(Math.max(y,v)/cell);r<=end;r++)into(rows,r,side);
  });
  const holds=(x,y)=>{let hit=false;const list=rows.get(Math.floor(y/cell));if(list)for(const [xi,yi,xj,yj]of list)if(yi>y!==yj>y&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)hit=!hit;return hit;};
  /** The sides that may be closer than `m` to a point. */
  const beside=(x,y,m)=>{const out=new Set(),r=m+cell/4;for(let gx=Math.floor((x-r)/cell);gx<=Math.floor((x+r)/cell);gx++)for(let gy=Math.floor((y-r)/cell);gy<=Math.floor((y+r)/cell);gy++)for(const side of sides.get(gx+','+gy)||[])out.add(side);return out;};
  const edges=(x,y,m)=>{for(const side of beside(x,y,m))if(closest(side,x,y)[1]<m)return true;return false;};
  /** The sides that may be closer than `m` to a segment. */
  const under=([a,b,c,d],m=0)=>{const count=Math.max(1,Math.ceil(Math.hypot(c-a,d-b)/cell)),found=new Set();for(let k=0;k<=count;k++)for(const side of beside(a+k/count*(c-a),b+k/count*(d-b),m+cell/2))found.add(side);return found;};
  /** Where along a segment the outline goes across it, in order. */
  const across=([a,b,c,d],list)=>{const dx=c-a,dy=d-b,out=[];for(const [x,y,u,v]of list){const wx=u-x,wy=v-y,k=dx*wy-dy*wx;if(Math.abs(k)<1e-12)continue;const s=((x-a)*wy-(y-b)*wx)/k,q=((x-a)*dy-(y-b)*dx)/k;if(s>=0&&s<=1&&q>=0&&q<=1)out.push(s);}return out.sort((p,q)=>p-q);};
  /** Where along a track its copper is over the zone, or over a side of its outline although the middle of the track never gets there. */
  const along=t=>{
   const m=t[4]/2-1e-3,found=under(t,m),[first,next=first]=across(t,found);
   // From where the outline is crossed for the first time to the second one, the track goes through the zone, however narrow it is there.
   if(first!==undefined){const s=(first+next)/2;return holds(t[0]+s*(t[2]-t[0]),t[1]+s*(t[3]-t[1]))?s:first;}
   // Of two segments that do not cross, the closest places are always at the end of one of them.
   let best=null,least=m;for(const side of found)for(const [s,d]of [[0,closest(side,t[0],t[1])[1]],[1,closest(side,t[2],t[3])[1]],closest(t,side[0],side[1]),closest(t,side[2],side[3])])if(d<least){least=d;best=s;}return best;
  };
  const around=(x,y,m,test)=>{for(let gx=Math.floor((x-m)/cell);gx<=Math.floor((x+m)/cell);gx++)for(let gy=Math.floor((y-m)/cell);gy<=Math.floor((y+m)/cell);gy++)for(const i of grid.get(gx+','+gy)||[])if(test(...z.points[i]))return true;return false;};
  const touch={pads:[],vias:[],tracks:[]};
  pads.forEach((p,i)=>{if(p.net!==z.net||!p.on.includes(z.layer))return;const m=p.more?Math.max(Math.hypot(p.w,p.h)/2,...p.more.flat().map(([x,y])=>Math.hypot(x-p.x,y-p.y))):Math.hypot(p.w,p.h)/2;if(!near(p.x,p.y,m))return;const shapes=padShapes(p);if(shapes.some(s=>sampled(s).some(([x,y])=>holds(x,y)))||around(p.x,p.y,m+.05,(x,y)=>shapes.some(s=>fromPolygon(x,y,s)<.02))||shapes.some(s=>s.some((q,k)=>{const side=[...q,...s[(k+1)%s.length]];return across(side,under(side)).length>0;})))touch.pads.push(i);});
  vias.forEach((v,i)=>{if(v[6]===z.net&&v[4]<=z.layer&&v[5]>=z.layer&&near(v[0],v[1],v[2])&&(holds(v[0],v[1])||around(v[0],v[1],v[2]/2+.05,(x,y)=>Math.hypot(x-v[0],y-v[1])<v[2]/2+.02)||edges(v[0],v[1],v[2]/2)))touch.vias.push(i);});
  // Of a track, its ends; or the first place where it goes over the zone, when both of them are outside. Its copper reaches half of its
  // width to each side.
  tracks.forEach((t,i)=>{const m=t[4]/2;if(t[6]!==z.net||t[5]!==z.layer||Math.max(t[0],t[2])+m<box[0]||Math.min(t[0],t[2])-m>box[2]||Math.max(t[1],t[3])+m<box[1]||Math.min(t[1],t[3])-m>box[3])return;const on=s=>{const x=t[0]+s*(t[2]-t[0]),y=t[1]+s*(t[3]-t[1]);return near(x,y,m)&&(holds(x,y)||around(x,y,m,(a,b)=>Math.hypot(a-x,b-y)<m));},ends=[0,1].filter(e=>on(e)||edges(t[2*e],t[2*e+1],m-1e-3));if(ends.length){for(const e of ends)touch.tracks.push([i,e]);return;}const count=Math.ceil(Math.hypot(t[2]-t[0],t[3]-t[1])/.5);for(let k=1;k<count;k++)if(on(k/count)){touch.tracks.push([i,fine(k/count)]);return;}const s=along(t);if(s!==null)touch.tracks.push([i,s===0||s===1?s:fine(s)]);});
  let area=0;for(let i=0,j=z.points.length-1;i<z.points.length;j=i++)area+=z.points[j][0]*z.points[i][1]-z.points[i][0]*z.points[j][1];
  return {net:z.net,layer:z.layer,area:fine(Math.abs(area)/2),...touch,points:simpler(z.points).map(p=>p.map(v=>Math.round(v*100)/100))};
 }).filter(z=>z.points.length>2);
 return {version:1,name,thickness,laminate:share?Math.round(laminate/share*100)/100:4.5,layers,nets,tracks,vias,pads,zones:islands,outline,parts};
}
/** The copper that a project keeps, checked: it may come from any file. */
export function validateCopper(c){
 const wrong=()=>{throw Error('La placa guardada en el proyecto no es válida.');},number=(v,low=-1e5,high=1e5)=>{if(typeof v!=='number'||!(v>=low&&v<=high))wrong();return v;},whole=(v,limit)=>{if(!Number.isInteger(v)||v<0||v>=limit)wrong();return v;},list=(v,most)=>{if(!Array.isArray(v)||v.length>most)wrong();return v;},text=(v,most)=>{if(typeof v!=='string'||v.length>most)wrong();return v;};
 if(!c||typeof c!=='object'||c.version!==1)wrong();
 const layers=list(c.layers,64).map(l=>({name:text(l?.name,60),depth:number(l.depth,0,100),thickness:number(l.thickness,.001,5)})),nets=list(c.nets,1e5).map(n=>text(n,400)),L=layers.length,N=nets.length;if(!L||!N)wrong();
 const tracks=list(c.tracks,4e5).map(t=>{if(list(t,7).length<7)wrong();return [number(t[0]),number(t[1]),number(t[2]),number(t[3]),number(t[4],1e-4,1000),whole(t[5],L),whole(t[6],N)];});
 const vias=list(c.vias,2e5).map(v=>{if(list(v,7).length<7||v[4]>v[5])wrong();return [number(v[0]),number(v[1]),number(v[2],0,100),number(v[3],0,100),whole(v[4],L),whole(v[5],L),whole(v[6],N)];}),shape=points=>{if(list(points,2e5).length<3)wrong();return points.map(p=>{if(list(p,2).length<2)wrong();return [number(p[0]),number(p[1])];});};
 const pads=list(c.pads,2e5).map(p=>({ref:text(p?.ref,200),number:text(p.number,60),x:number(p.x),y:number(p.y),w:number(p.w,0,1000),h:number(p.h,0,1000),angle:number(p.angle,-1e4,1e4),round:p.round?1:0,on:list(p.on,64).map(l=>whole(l,L)),net:whole(p.net,N),part:whole(p.part??0,1e6),...(p.more?{more:list(p.more,2000).map(shape)}:{})}));
 const zones=list(c.zones,5e4).map(z=>({net:whole(z?.net,N),layer:whole(z.layer,L),area:number(z.area,0,1e7),pads:list(z.pads,2e5).map(i=>whole(i,pads.length)),vias:list(z.vias,2e5).map(i=>whole(i,vias.length)),tracks:list(z.tracks,4e5).map(t=>{if(list(t,2).length<2)wrong();return [whole(t[0],tracks.length),number(t[1],0,1)];}),points:shape(z.points)}));
 return {version:1,name:text(c.name??'',200),thickness:number(c.thickness,.01,100),laminate:number(c.laminate,1,20),layers,nets,tracks,vias,pads,zones,outline:list(c.outline,2e5).map(l=>{if(list(l,4).length<4)wrong();return l.map(v=>number(v));}),parts:list(c.parts??[],1e5).map(p=>{if(list(p,3).length<3)wrong();return [text(p[0],200),number(p[1]),number(p[2])];})};
}
