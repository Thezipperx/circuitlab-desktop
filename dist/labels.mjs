import {resistance} from './controls.mjs';
import {pins,format} from './catalog.mjs';
import {symbolBounds,textWidth} from './symbol-layout.mjs';
import {cableLabel} from './cables.mjs';
const overlaps=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
/** What a component covers before it is placed, turned or mirrored: its drawing and its terminals. */
export function localBounds(c,scale=1){
 const b=symbolBounds(c,scale),ps=pins({...c,x:0,y:0,rotation:0,mirror:false}),x=Math.min(b.x,...ps.map(p=>p.x)),y=Math.min(b.y,...ps.map(p=>p.y));
 return {x,y,w:Math.max(b.x+b.w,...ps.map(p=>p.x))-x,h:Math.max(b.y+b.h,...ps.map(p=>p.y))-y};
}
export function componentBounds(c,scale=1){const local=symbolBounds(c,scale),b=c.mirror?{...local,x:-local.x-local.w}:local,angle=(c.rotation||0)*Math.PI/180,co=Math.cos(angle),si=Math.sin(angle),corners=[[b.x,b.y],[b.x+b.w,b.y],[b.x,b.y+b.h],[b.x+b.w,b.y+b.h]].map(([x,y])=>({x:c.x+x*co-y*si,y:c.y+x*si+y*co})),ps=[...corners,...pins(c)],xs=ps.map(p=>p.x),ys=ps.map(p=>p.y),x=Math.min(...xs),y=Math.min(...ys);return {x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y};}
function annotationLines(c,r){
 if(c.art)return r&&Number.isFinite(r.voltage)&&!['ground','netlabel'].includes(c.type)?[format(Math.abs(r.voltage)<1e-9?0:r.voltage,'V')]:[];
 const lines=[c.ref,c.type==='ground'?'GND':['npn','pnp'].includes(c.type)?'β = '+format(c.value):['switch','button'].includes(c.type)?c.value?'Cerrado':'Abierto':format(c.value,c.unit)];
 if(['opamp','opampsupply','comparator','inamp'].includes(c.type))lines[1]='A = '+format(c.value);
 if(c.type==='netlabel')lines[1]=c.net||'';
 if(c.part)lines[1]=c.part;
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
function annotationPosition(c,b,width,height,gap,bodies,placed,wireBoxes,anywhere=true){
 const choices=[{x:b.x+b.w+gap,y:c.y-height/2},{x:c.x-width/2,y:b.y-gap-height},{x:c.x-width/2,y:b.y+b.h+gap},{x:b.x-gap-width,y:c.y-height/2}],obstacles=[...bodies,...placed];
 const blocked=q=>obstacles.some(o=>overlaps(q,o));
 const score=(q,distance,side)=>wireBoxes.filter(o=>overlaps(q,o)).length*50+distance+side;
 let best=null;
 // Bodies and annotations are exclusions, not soft penalties. A high cable
 // count must never make a label over a chip cheaper than a clear position.
 // Next to the part first, sliding along each side; then a step away, and another.
 for(let away=0;away<4&&(away<2||!best||best.score>=50&&away<3);away++)for(const slide of [0,-1,1,-2,2])for(let side=0;side<choices.length;side++){
  const q={...choices[side],w:width,h:height},level=side===0||side===3,far=away===0?0:away===1?-gap*.55:(away-1)*28;
  if(level)q.x+=side===0?far:-far;else q.y+=side===1?-far:far;
  if(level)q.y+=slide*(height/2+3);else q.x+=slide*(width/2+3);
  if(blocked(q))continue;q.score=score(q,(away===1?5:away*20)+Math.abs(slide)*8,side);if(!best||q.score<best.score)best=q;
 }
 if(best||!anywhere)return best;
 // Dense layouts can occupy all twenty nearby positions. Follow each ray,
 // jumping past every intersecting obstacle. Each step moves monotonically
 // beyond at least one box, so the search terminates after at most N+1 jumps.
 for(let side=0;side<choices.length;side++){
  const q={...choices[side],w:width,h:height};
  for(let jumps=0;jumps<=obstacles.length;jumps++){
   const hits=obstacles.filter(o=>overlaps(q,o));if(!hits.length)break;
   if(side===0)q.x=Math.max(...hits.map(o=>o.x+o.w))+gap;
   else if(side===3)q.x=Math.min(...hits.map(o=>o.x))-gap-width;
   else if(side===1)q.y=Math.min(...hits.map(o=>o.y))-gap-height;
   else q.y=Math.max(...hits.map(o=>o.y+o.h))+gap;
  }
  if(blocked(q))continue;
  q.score=score(q,Math.abs(q.x-choices[side].x)+Math.abs(q.y-choices[side].y),side);
  if(!best||q.score<best.score)best=q;
 }
 return best;
}
export function labelLayout(project,readings={},scale=1){
 const map=Object.create(null),records=project.components.map(c=>{const r=Object.hasOwn(readings,c.id)?readings[c.id]:undefined,lines=annotationLines(c,r);return {c,lines,b:componentBounds(c,scale),width:lines.length?Math.max(...lines.map(textWidth))*scale+12*scale:0,height:lines.length?(lines.length*15+6)*scale:0};}),bodies=records.map(r=>r.b);
 const manual=r=>({x:r.c.x+r.c.labelOffset.x,y:r.c.y+r.c.labelOffset.y,w:r.width,h:r.height});
 const placed=[...records.filter(r=>r.c.labelOffset).map(manual),...project.wires.filter(w=>w.cable).map(w=>cableLabel(w,scale))],wireBoxes=project.wires.flatMap(w=>w.points.slice(1).map((p,i)=>{const a=w.points[i];return {x:Math.min(p.x,a.x)-2,y:Math.min(p.y,a.y)-2,w:Math.abs(p.x-a.x)+4,h:Math.abs(p.y-a.y)+4};}));
 for(const {c,lines,b,width,height} of records){
  if(!lines.length){map[c.id]={x:c.x,y:c.y,w:0,h:0,lines,scale};continue;}
  // Where there is no room next to the part, a smaller label there says more than a large one far away.
  let best=c.labelOffset?manual({c,width,height}):null,size=scale;
  const place=(factor,anywhere)=>annotationPosition(c,b,width*factor,height*factor,10*scale*factor,bodies,placed,wireBoxes,anywhere);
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
  map[c.id]={...best,lines,scale:size};if(!c.labelOffset)placed.push(best);
 }
 return map;
}
