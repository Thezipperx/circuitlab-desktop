// A small picture of a circuit for the lists of examples and projects: symbols and wires, without words.
import {componentBounds} from './labels.mjs';
import {symbol,turnClass} from './symbols.mjs';
const inPage=(p,x,y)=>x>=p.x&&x<=p.x+p.w&&y>=p.y&&y<=p.y+p.h;
/** The markup of the picture. A project with sheets shows the one with the most wires. */
export function thumbnail(project){
 let parts=project.components.filter(c=>c.type!=='note'),wires=project.wires;
 if(project.pages?.length){
  const [page]=project.pages.map(p=>[p,wires.filter(w=>inPage(p,w.points[0].x,w.points[0].y)).length]).sort((a,b)=>b[1]-a[1])[0];
  parts=parts.filter(c=>inPage(page,c.x,c.y));wires=wires.filter(w=>inPage(page,w.points[0].x,w.points[0].y));
 }
 const boxes=parts.map(c=>componentBounds(c)),points=wires.flatMap(w=>w.points);
 if(!boxes.length&&!points.length)return '';
 const x0=Math.min(...boxes.map(b=>b.x),...points.map(p=>p.x))-14,y0=Math.min(...boxes.map(b=>b.y),...points.map(p=>p.y))-14,x1=Math.max(...boxes.map(b=>b.x+b.w),...points.map(p=>p.x))+14,y1=Math.max(...boxes.map(b=>b.y+b.h),...points.map(p=>p.y))+14;
 const path=wires.map(w=>w.points.map((p,i)=>`${i?'L':'M'}${p.x} ${p.y}`).join('')).join('');
 // The strokes keep their width on the screen however large the circuit is.
 const width=Math.max(1.8,Math.min(9,(x1-x0)/260));
 return `<svg class="thumbnail" viewBox="${x0} ${y0} ${x1-x0} ${y1-y0}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" style="--g-sym-w:${width.toFixed(1)}px"><path class="wire" d="${path}" fill="none" style="stroke-width:${width.toFixed(1)}px"/>${parts.map(c=>`<g class="component ${c.mirror?'mirrored':''} ${turnClass(c)}" transform="translate(${c.x},${c.y}) rotate(${c.rotation||0})${c.mirror?' scale(-1,1)':''}"><g class="symbol">${symbol(c)}</g></g>`).join('')}</svg>`;
}
