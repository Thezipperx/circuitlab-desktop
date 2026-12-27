// Drawings brought from other tools. A part keeps the exact look it has in its source:
// outlines as paths and circles, text as strings, terminals as offsets. All of this came
// from a file the user opened, so it is checked field by field on load and escaped when
// it reaches the page.
import {format} from './catalog.mjs';

const MM=1/.127;
const FONT=1.36; // KiCad sizes text by glyph height, the browser by em.
const finite=(v,limit=2e5)=>Number.isFinite(v)&&Math.abs(v)<=limit;
const clean=(value,limit)=>typeof value==='string'&&value.length<=limit;
const esc=text=>String(text).replace(/[&<>"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]));
const round=v=>Math.round(v*10)/10;

function validShape(s){
 if(!s||typeof s!=='object')throw Error('Dibujo inválido.');
 const out={};
 if(s.d!==undefined){if(!clean(s.d,200000)||!/^[MLZ0-9 .-]*$/.test(s.d))throw Error('Dibujo inválido.');out.d=s.d;}
 else if(Array.isArray(s.c)&&s.c.length===3&&s.c.every(v=>finite(v))&&s.c[2]>=0)out.c=s.c.slice();
 else throw Error('Dibujo inválido.');
 if(s.w!==undefined){if(!finite(s.w,100)||s.w<0)throw Error('Dibujo inválido.');out.w=s.w;}
 if(s.f!==undefined){if(![0,1,2].includes(s.f))throw Error('Dibujo inválido.');out.f=s.f;}
 if(s.q)out.q=1;
 return out;
}
function validText(t){
 if(!t||typeof t!=='object'||!finite(t.x)||!finite(t.y)||!finite(t.s,500)||t.s<=0)throw Error('Texto inválido.');
 const out={x:t.x,y:t.y,s:t.s};
 if(t.k!==undefined){if(!['ref','value'].includes(t.k))throw Error('Texto inválido.');out.k=t.k;}
 if(t.k===undefined||t.t!==undefined){if(!clean(t.t,2000))throw Error('Texto inválido.');out.t=t.t;}
 if(t.h!==undefined){if(!['l','c','r'].includes(t.h))throw Error('Texto inválido.');out.h=t.h;}
 if(t.v!==undefined){if(!['t','c','b'].includes(t.v))throw Error('Texto inválido.');out.v=t.v;}
 if(t.r)out.r=1;
 if(t.b)out.b=1;
 if(t.i)out.i=1;
 return out;
}
function validDrawing(art,out){
 if(!art||typeof art!=='object')throw Error('Dibujo inválido.');
 const shapes=art.shapes||[],texts=art.texts||[];
 if(!Array.isArray(shapes)||shapes.length>20000||!Array.isArray(texts)||texts.length>8000)throw Error('Dibujo inválido.');
 out.shapes=shapes.map(validShape);
 out.texts=texts.map(validText);
 return out;
}
export function validateArt(art){
 const out=validDrawing(art,{});
 if(!Array.isArray(art.pins)||art.pins.length>1024||art.pins.some(p=>!Array.isArray(p)||p.length!==2||!finite(p[0])||!finite(p[1])))throw Error('Dibujo inválido.');
 out.pins=art.pins.map(p=>[p[0],p[1]]);
 if(!Array.isArray(art.box)||art.box.length!==4||art.box.some(v=>!finite(v)))throw Error('Dibujo inválido.');
 out.box=art.box.slice();
 if(clean(art.net,64))out.net=art.net;
 if(art.tap)out.tap=1;
 return out;
}
const pageText=(value,limit=200)=>typeof value==='string'?value.slice(0,limit):'';
export function validatePages(list){
 if(list===undefined)return undefined;
 if(!Array.isArray(list)||list.length>256)throw Error('Hojas del proyecto inválidas.');
 return list.map(p=>{
  if(!p||typeof p!=='object'||!finite(p.x)||!finite(p.y)||!finite(p.w)||!finite(p.h)||p.w<=0||p.h<=0)throw Error('Hoja del proyecto inválida.');
  const out={name:pageText(p.name,120),file:pageText(p.file),path:pageText(p.path,400),paper:pageText(p.paper,12),x:p.x,y:p.y,w:p.w,h:p.h,title:pageText(p.title),date:pageText(p.date,40),rev:pageText(p.rev,40),company:pageText(p.company),comments:(Array.isArray(p.comments)?p.comments:[]).slice(0,9).map(c=>pageText(c)),parts:Number.isInteger(p.parts)&&p.parts>=0?p.parts:0};
  validDrawing(p,out);
  out.links=(Array.isArray(p.links)?p.links:[]).slice(0,256).map(l=>{
   if(!l||!finite(l.x)||!finite(l.y)||!finite(l.w)||!finite(l.h)||!Number.isInteger(l.page)||l.page<0||l.page>=list.length)throw Error('Hoja del proyecto inválida.');
   return {x:l.x,y:l.y,w:l.w,h:l.h,page:l.page};
  });
  return out;
 });
}

const fills=['none','currentColor','var(--g-body)'];
function shapeMarkup(s){
 const width=Math.max(s.w||0,1.2),style=`fill="${fills[s.f||0]}" stroke-width="${width}"${s.q?` stroke-dasharray="${round(width*4)} ${round(width*3)}"`:''}`;
 if(s.c)return `<circle cx="${s.c[0]}" cy="${s.c[1]}" r="${s.c[2]}" ${style}/>`;
 return `<path d="${s.d}" ${style}/>`;
}
const anchors={l:'start',c:'middle',r:'end'};
// Text stays readable however the part was turned after it was imported.
function textMarkup(t,content,turn=0,flip=false){
 const wanted=t.s*FONT,size=wanted<8?10:round(wanted),lines=String(content).split('\n'),height=size*1.2;
 const first=t.v==='t'?size*.8:t.v==='b'?-(lines.length-1)*height-size*.08:size*.34-(lines.length-1)*height/2;
 const angle=(t.r?-90:0)-turn,move=`translate(${t.x} ${t.y})${flip?' scale(-1 1)':''}${angle?` rotate(${angle})`:''}${wanted<8?` scale(${Math.round(wanted/size*1000)/1000})`:''}`;
 const body=lines.length===1?esc(lines[0]):lines.map((line,i)=>`<tspan x="0" dy="${i?round(height):0}">${esc(line)}</tspan>`).join('');
 return `<text transform="${move}" y="${round(first)}" text-anchor="${anchors[t.h||'c']}" style="font-size:${size}px"${t.b?' font-weight="700"':''}${t.i?' font-style="italic"':''}>${body}</text>`;
}
// A label reads as it did in its sheet until its net is renamed here.
const netText=(c,t)=>t.t!==undefined&&c.art.net===(c.net??'GND')?t.t:c.net??'GND';
const fieldText=(c,t)=>t.k==='ref'?c.ref:t.k==='value'?(['netlabel','ground'].includes(c.type)?netText(c,t):c.part||format(c.value,c.unit)):t.t;
export function artMarkup(c){
 const art=c.art,turn=c.rotation||0;
 return `<g class="art">${art.shapes.map(shapeMarkup).join('')}${art.texts.map(t=>textMarkup(t,fieldText(c,t),turn,!!c.mirror)).join('')}</g>`;
}
/** A plain box for a part whose terminals are its own, half of them on each side, with the look of one brought from elsewhere. */
export function boxArt(names){
 const half=Math.ceil(names.length/2),rows=Math.max(half,1),top=-Math.floor(rows/2)*20-14,bottom=top+(rows-1)*20+28,shapes=[{d:`M-40 ${top}L40 ${top}L40 ${bottom}L-40 ${bottom}Z`,w:1.8,f:2}],texts=[{x:0,y:top-8,s:8,k:'ref'},{x:0,y:bottom+9,s:7,k:'value'}],pins=[];
 names.forEach((name,i)=>{const side=i<half?-1:1,y=(i%half-Math.floor(rows/2))*20;pins.push([side*60,y]);shapes.push({d:`M${side*60} ${y}L${side*40} ${y}`,w:1.8});if(name)texts.push({x:side*36,y,s:6,t:name.slice(0,8),h:side<0?'l':'r'});});
 return {shapes,texts,pins,box:[-60,top-16,120,bottom-top+32],tap:1};
}
export const artBounds=art=>({x:art.box[0],y:art.box[1],w:art.box[2],h:art.box[3]});

// ---- pages --------------------------------------------------------------------------
const frameText=(x,y,text,size,anchor='start',weight='')=>`<text x="${round(x)}" y="${round(y)}" font-size="${size}" text-anchor="${anchor}"${weight?` font-weight="${weight}"`:''}>${esc(text)}</text>`;
function zoneMarks(p,margin){
 const inner=2*MM,x0=margin,y0=margin,x1=p.w-margin,y1=p.h-margin,cols=Math.max(1,Math.round((x1-x0)/(50*MM))),rows=Math.max(1,Math.round((y1-y0)/(50*MM)));
 let lines='',text='';
 for(let i=0;i<cols;i++){
  const a=x0+(x1-x0)*i/cols,b=x0+(x1-x0)*(i+1)/cols,mid=(a+b)/2;
  if(i)lines+=`M${round(a)} ${round(y0)}V${round(y0+inner)}M${round(a)} ${round(y1-inner)}V${round(y1)}`;
  text+=frameText(mid,y0+inner*.78,String(i+1),11,'middle')+frameText(mid,y1-inner*.22,String(i+1),11,'middle');
 }
 for(let i=0;i<rows;i++){
  const a=y0+(y1-y0)*i/rows,b=y0+(y1-y0)*(i+1)/rows,mid=(a+b)/2,letter=String.fromCharCode(65+i%26);
  if(i)lines+=`M${round(x0)} ${round(a)}H${round(x0+inner)}M${round(x1-inner)} ${round(a)}H${round(x1)}`;
  text+=frameText(x0+inner/2,mid+4,letter,11,'middle')+frameText(x1-inner/2,mid+4,letter,11,'middle');
 }
 return {lines,text};
}
function titleBlock(p,margin,index,total){
 const R=p.w-margin-2*MM,B=p.h-margin-2*MM,L=R-110*MM,T=B-32*MM,y=mm=>B-mm*MM,size=12;
 const lines=`M${round(L)} ${round(T)}H${round(R)}M${round(L)} ${round(T)}V${round(B)}M${round(L)} ${round(y(16.4))}H${round(R)}M${round(L)} ${round(y(10.4))}H${round(R)}M${round(L)} ${round(y(6.4))}H${round(R)}M${round(L)} ${round(y(3.2))}H${round(R)}M${round(L+20*MM)} ${round(y(6.4))}V${round(y(3.2))}M${round(R-22*MM)} ${round(y(6.4))}V${round(B)}`;
 const pad=2*MM;
 let text=frameText(L+pad,y(.8),'CircuitLab Studio',size)+frameText(R-20*MM,y(.8),`Id: ${index+1}/${total}`,size)+frameText(L+pad,y(4),`Tamaño: ${p.paper||'—'}`,size)+frameText(L+21*MM,y(4),`Fecha: ${p.date}`,size)+frameText(R-20*MM,y(4),`Rev: ${p.rev}`,size,'start','700')+frameText(L+pad,y(7.4),`Título: ${p.title}`,17,'start','700')+frameText(L+pad,y(11.4),`Archivo: ${p.file}`,size)+frameText(L+pad,y(13.8),`Hoja: ${p.path||'/'}`,size);
 if(p.company)text+=frameText(L+pad,y(17.4),p.company,size,'start','700');
 p.comments.forEach((c,i)=>{if(c)text+=frameText(L+pad,y(20.4+i*3),c,size);});
 return {lines,text};
}
/** The edges of a sheet and its title block, where nothing else should be written. */
export function frameBoxes(p){
 const edge=12*MM,w=110*MM,h=32*MM;
 return [{x:p.x,y:p.y,w:edge,h:p.h},{x:p.x+p.w-edge,y:p.y,w:edge,h:p.h},{x:p.x,y:p.y,w:p.w,h:edge},{x:p.x,y:p.y+p.h-edge,w:p.w,h:edge},{x:p.x+p.w-edge-w,y:p.y+p.h-edge-h,w,h}];
}
export function pageMarkup(p,index,total){
 const margin=10*MM,inner=2*MM,zones=zoneMarks(p,margin),block=titleBlock(p,margin,index,total);
 const r=(a,b)=>`<rect x="${round(a)}" y="${round(a)}" width="${round(b)}" height="${round(p.h-2*a)}"/>`;
 const links=p.links.map(l=>`<rect class="page-link" data-page-link="${l.page}" x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}"/>`).join('');
 return `<g class="page" data-page="${index}" transform="translate(${p.x} ${p.y})"><g class="page-frame">${r(margin,p.w-2*margin)}${r(margin+inner,p.w-2*(margin+inner))}<path d="${zones.lines}${block.lines}"/></g><g class="page-title">${zones.text}${block.text}</g><g class="art">${p.shapes.map(shapeMarkup).join('')}${p.texts.map(t=>textMarkup(t,t.t)).join('')}</g>${links}</g>`;
}
