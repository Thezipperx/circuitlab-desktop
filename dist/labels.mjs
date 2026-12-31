import {resistance} from './controls.mjs';
import {pins,format} from './catalog.mjs';
import {partTitle} from './parts.mjs';
import {symbolBounds,textWidth} from './symbol-layout.mjs';
import {cableLabels} from './cables.mjs';
import {frameBoxes} from './art.mjs';
const overlaps=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
/** What a component covers before it is placed, turned or mirrored: its drawing and its terminals. */
export function localBounds(c,scale=1){
 const b=symbolBounds(c,scale),ps=pins({...c,x:0,y:0,rotation:0,mirror:false}),x=Math.min(b.x,...ps.map(p=>p.x)),y=Math.min(b.y,...ps.map(p=>p.y));
 return {x,y,w:Math.max(b.x+b.w,...ps.map(p=>p.x))-x,h:Math.max(b.y+b.h,...ps.map(p=>p.y))-y};
}
export function componentBounds(c,scale=1){const local=symbolBounds(c,scale),b=c.mirror?{...local,x:-local.x-local.w}:local,angle=(c.rotation||0)*Math.PI/180,co=Math.cos(angle),si=Math.sin(angle),corners=[[b.x,b.y],[b.x+b.w,b.y],[b.x,b.y+b.h],[b.x+b.w,b.y+b.h]].map(([x,y])=>({x:c.x+x*co-y*si,y:c.y+x*si+y*co})),ps=[...corners,...pins(c)],xs=ps.map(p=>p.x),ys=ps.map(p=>p.y),x=Math.min(...xs),y=Math.min(...ys);return {x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y};}
function annotationLines(c,r){
 if(c.type==='block')return r?.effect?.failed?['DAÑADO']:[];
 if(c.art)return r&&Number.isFinite(r.voltage)&&!['ground','netlabel'].includes(c.type)?[format(Math.abs(r.voltage)<1e-9?0:r.voltage,'V')]:[];
 const lines=[c.ref,c.type==='ground'?'GND':['npn','pnp'].includes(c.type)?'β = '+format(c.value):['switch','button'].includes(c.type)?c.value?'Cerrado':'Abierto':format(c.value,c.unit)];
 if(['opamp','opampsupply','comparator','inamp'].includes(c.type))lines[1]='A = '+format(c.value);
 if(c.type==='netlabel')lines[1]=c.net||'';
 if(c.part)lines[1]=partTitle(c);else if(c.formulas?.value!==undefined&&lines[1])lines[1]=(c.formulas.value.length>14?c.formulas.value.slice(0,13)+'…':c.formulas.value)+' = '+lines[1].replace(/^[βA] = /,'');
 if(c.type==='bsource')lines[1]=String(c.expression).slice(0,18);
 if(c.type==='pwl')lines[1]='PWL';
 if(c.type==='rgbstrip')lines[1]=`${c.ledCount??12} LED · ${Number(((c.ledCount??12)/60).toFixed(3))} m`;
 if(c.type==='ws2811')lines[1]=`${c.ledCount??36} LED · ${(c.ledCount??36)/3} píxeles`;
 if(c.type==='ws2812')lines[1]=`${c.ledCount??12} píxeles`;
 if(c.type==='wscontroller')lines[1]=`${c.ledCount??12} píxeles · ${['Color fijo','Barrido','Arcoíris'][c.pattern??1]||'Color fijo'}`;
 if(['ldr','thermistor'].includes(c.type)){lines[1]=format(resistance(c),'Ω');lines.push(c.type==='ldr'?(c.illumination??100)+' lx':(c.temperature??25)+' °C');}
 if(r&&c.type==='pot'){const v=r.pinVoltages||[0,0,0];lines.push('A–W '+format(v[0]-v[2],'V'),'W–B '+format(v[2]-v[1],'V'));}
 const shown=r&&Math.abs(r.voltage)<1e-9?0:r?.voltage;if(r&&c.type!=='pot'&&c.type!=='ground'&&format(shown,'V')!==lines[1])lines.push(format(shown,'V'));
 if(r?.effect?.failed)lines.push('DAÑADO');return lines;
}
const apart=(a,b)=>Math.hypot(Math.max(b.x-a.x-a.w,a.x-b.x-b.w,0),Math.max(b.y-a.y-a.h,a.y-b.y-b.h,0));
// Boxes filed by the area of the sheet they are in, so that each place is only compared with what is near it.
class Boxes{
 constructor(list=[]){this.cells=new Map();this.query=0;for(const box of list)this.add(box);}
 around(q,visit){for(let i=Math.floor(q.x/AREA),e=Math.floor((q.x+q.w)/AREA);i<=e;i++)for(let j=Math.floor(q.y/AREA),f=Math.floor((q.y+q.h)/AREA);j<=f;j++)if(visit(i*100003+j))return true;return false;}
 add(box){const entry={box,seen:0};this.around(box,key=>{const list=this.cells.get(key);if(list)list.push(entry);else this.cells.set(key,[entry]);});}
 /** Whether some box that shares an area with q passes the test; each one is asked once. */
 some(q,test){const id=++this.query;return this.around(q,key=>{const list=this.cells.get(key);if(list)for(const e of list)if(e.seen!==id){e.seen=id;if(test(e.box))return true;}return false;});}
 hits(q){const out=[];this.some(q,o=>{if(overlaps(q,o))out.push(o);return false;});return out;}
}
const AREA=160;
function annotationPosition(c,b,width,height,gap,{taken,wires,named},anywhere=true){
 const choices=[{x:b.x+b.w+gap,y:c.y-height/2},{x:c.x-width/2,y:b.y-gap-height},{x:c.x-width/2,y:b.y+b.h+gap},{x:b.x-gap-width,y:c.y-height/2}];
 const blocked=q=>taken.some(q,o=>overlaps(q,o));
 // Closer to another part than to its own, a label seems to belong to that one.
 const foreign=q=>{const own=apart(q,b)-1e-6;return own>0&&named.some({x:q.x-own,y:q.y-own,w:q.w+2*own,h:q.h+2*own},o=>o!==b&&apart(q,o)<own);};
 const crossed=q=>{let n=0;wires.some(q,o=>{if(overlaps(q,o))n++;return false;});return n;};
 let best=null;
 // The cheapest reasons come first: what already costs more than the best place is not looked at any further.
 const consider=(q,cost)=>{if(best&&cost>=best.score||blocked(q))return;cost+=crossed(q)*50;if(best&&cost>=best.score)return;if(foreign(q))cost+=70;if(!best||cost<best.score){q.score=cost;best=q;}};
 // Bodies and annotations are exclusions, not soft penalties. A high cable
 // count must never make a label over a chip cheaper than a clear position.
 // Next to the part first, sliding along each side; then a step away, and another.
 for(let away=0;away<4&&(away<2||!best||best.score>=50&&away<3);away++)for(const slide of [0,-1,1,-2,2])for(let side=0;side<choices.length;side++){
  const q={...choices[side],w:width,h:height},level=side===0||side===3,far=away===0?0:away===1?-gap*.55:(away-1)*28;
  if(level)q.x+=side===0?far:-far;else q.y+=side===1?-far:far;
  if(level)q.y+=slide*(height/2+3);else q.x+=slide*(width/2+3);
  consider(q,(away===1?5:away*20)+Math.abs(slide)*8+side);
 }
 if(best||!anywhere)return best;
 // Dense layouts can occupy all twenty nearby positions. Follow each ray,
 // jumping past every intersecting obstacle. Each step moves monotonically
 // beyond at least one box, so the search ends.
 for(let side=0;side<choices.length;side++){
  const q={...choices[side],w:width,h:height};
  for(let jumps=0;jumps<=5000;jumps++){
   const hits=taken.hits(q);if(!hits.length)break;
   if(side===0)q.x=Math.max(...hits.map(o=>o.x+o.w))+gap;
   else if(side===3)q.x=Math.min(...hits.map(o=>o.x))-gap-width;
   else if(side===1)q.y=Math.min(...hits.map(o=>o.y))-gap-height;
   else q.y=Math.max(...hits.map(o=>o.y+o.h))+gap;
  }
  consider(q,Math.abs(q.x-choices[side].x)+Math.abs(q.y-choices[side].y)+side);
 }
 return best;
}
// The places of the last drawings. While a simulation runs only the figures change, and the labels stay still.
const kept=new Map();
export function labelLayout(project,readings={},scale=1){
 const records=project.components.map(c=>{const r=Object.hasOwn(readings,c.id)?readings[c.id]:undefined,lines=annotationLines(c,r);return {c,lines,width:lines.length?(Math.ceil((Math.max(...lines.map(textWidth))+4)/12)*12+8)*scale:0,height:lines.length?(lines.length*15+6)*scale:0};});
 const signature=JSON.stringify([scale,records.map(({c,width,height})=>[c.id,c.type,c.x,c.y,c.rotation,c.mirror,c.net,c.text,c.fontSize,c.ledCount,c.size,c.labelOffset,width,height,c.art?1:0]),project.wires.map(w=>[w.points,w.cable]),(project.pages||[]).map(p=>[p.x,p.y,p.w,p.h])]),known=kept.get(signature),map=Object.create(null);
 if(known){for(const {c,lines}of records)map[c.id]={...known[c.id],lines};kept.delete(signature);kept.set(signature,known);return map;}
 for(const r of records)r.b=componentBounds(r.c,scale);
 const manual=r=>({x:r.c.x+r.c.labelOffset.x,y:r.c.y+r.c.labelOffset.y,w:r.width,h:r.height});
 const taken=new Boxes([...records.map(r=>r.b),...records.filter(r=>r.c.labelOffset).map(manual),...cableLabels(project.wires,scale).values(),...(project.pages||[]).flatMap(frameBoxes)]),wires=new Boxes(project.wires.flatMap(w=>w.points.slice(1).map((p,i)=>{const a=w.points[i];return {x:Math.min(p.x,a.x)-2,y:Math.min(p.y,a.y)-2,w:Math.abs(p.x-a.x)+4,h:Math.abs(p.y-a.y)+4};}))),named=new Boxes(records.filter(r=>r.lines.length&&!['ground','netlabel','note'].includes(r.c.type)).map(r=>r.b)),sheet={taken,wires,named};
 for(const {c,lines,b,width,height} of records){
  if(!lines.length){map[c.id]={x:c.x,y:c.y,w:0,h:0,lines,scale};continue;}
  // Where there is no room next to the part, a smaller label there says more than a large one far away.
  let best=c.labelOffset?manual({c,width,height}):null,size=scale;
  const place=(factor,anywhere)=>annotationPosition(c,b,width*factor,height*factor,10*scale*factor,sheet,anywhere);
  if(!best){
   let smallest=1;
   for(const [factor,cost]of [[1,0],[.82,14],[.68,30]]){
    if(factor<1&&scale*factor<.95)break;smallest=factor;
    const q=place(factor,false);
    if(q&&(!best||q.score+cost<best.score)){best={...q,score:q.score+cost};size=scale*factor;}
    if(best&&best.score<14)break;
   }
   if(!best){best=place(smallest,true);size=scale*smallest;}
  }
  map[c.id]={...best,lines,scale:size};if(!c.labelOffset)taken.add(best);
 }
 kept.set(signature,map);if(kept.size>6)kept.delete(kept.keys().next().value);
 return {...map};
}
