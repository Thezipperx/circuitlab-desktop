// Variable length changes only the body; saved electrical terminals stay fixed.
const types=new Set(['rgbstrip','ws2812','ws2811','wscontroller']);
const terminals={rgbstrip:[[-60,-30,'V+'],[-60,-10,'R'],[-60,10,'G'],[-60,30,'B']],ws2812:[[-60,-30,'VDD'],[-60,-10,'DIN'],[-60,30,'GND'],[60,-10,'DOUT']],ws2811:[[-60,-30,'12V'],[-60,-10,'DIN'],[-60,30,'GND'],[60,-10,'DOUT']],wscontroller:[[-60,-20,'VDD'],[-60,20,'GND'],[60,0,'DATA']]};
export function ledStripLayout(c){
 if(!types.has(c.type))return null;
 const grouped=['rgbstrip','ws2811'].includes(c.type),count=Math.max(1,Math.min(c.type==='rgbstrip'?300:c.type==='ws2811'?360:120,Math.round(Number.isFinite(c.ledCount)?c.ledCount:c.type==='ws2811'?36:12))),controller=c.type==='wscontroller',columns=grouped?9:8,rows=Math.ceil(count/columns);
 const body={x:-48,y:controller?-34:-44,w:96,h:controller?68:94+rows*15},title={text:controller?'WS TX':c.type==='rgbstrip'?'RGB · 12 V':c.type==='ws2811'?'WS2811 · 12 V':'WS2812B V5',x:0,y:body.y-8,fontSize:10};
 const labels=terminals[c.type].map(([x,y,name],index)=>({index,name,x:x<0?-42:42,y:y+3,fontSize:9,anchor:x<0?'start':'end'}));
 const leads=terminals[c.type].map(([x,y],index)=>({index,d:`M${x} ${y}H${x<0?-48:48}`}));
 const cells=controller?[]:Array.from({length:count},(_,index)=>({index,x:-(columns-1)*(grouped?10:11)/2+(index%columns)*(grouped?10:11)-4,y:52+Math.floor(index/columns)*15,w:8,h:8}));
 const bounds={x:-66,y:title.y-title.fontSize-3,w:132,h:body.y+body.h+2-(title.y-title.fontSize-3)};
 return {body,title,labels,leads,cells,bounds,count,columns};
}
const text=(s,x,y,size=10,anchor='middle')=>`<text x="${x}" y="${y}" text-anchor="${anchor}" fill="currentColor" stroke="none" style="font:${size}px Arial,sans-serif">${s}</text>`;
export function stripSymbol(c){
 const l=ledStripLayout(c);if(!l)return '';
 const {body,title,labels,leads,cells,count,columns}=l;
 let s=`<rect data-strip-body x="${body.x}" y="${body.y}" width="${body.w}" height="${body.h}" rx="4"/>`;
 s+=leads.map(p=>`<path data-pin-lead="${p.index}" d="${p.d}"/>`).join('');
 s+=labels.map(p=>`<text data-pin-label="${p.index}" x="${p.x}" y="${p.y}" text-anchor="${p.anchor}" fill="currentColor" stroke="none" style="font:9px Consolas,'Courier New',monospace">${p.name}</text>`).join('');
 s+=text(title.text,title.x,title.y,title.fontSize);
 if(c.type==='wscontroller')s+='<path d="M-32 7H-26V-7H-18V7H-10V-7H-2V7H4"/>'+text('800 kbit/s',-2,25,8);
 else {
  s+=text(c.type==='rgbstrip'?`${count} LED · ${(count/60).toLocaleString('es',{maximumFractionDigits:2})} m`:c.type==='ws2811'?`${count} LED · ${count/3} píxeles`:`${count} píxeles`,0,47,9);
  s+=cells.map(p=>`<g data-led-cell="${p.index}"><rect x="${p.x}" y="${p.y}" width="8" height="8" rx="1" fill="#d5d8d2" stroke="#8b938d" stroke-width=".7"/><rect x="${p.x+2}" y="${p.y+2}" width="4" height="4" rx="1" fill="#424b47" stroke="none"/></g>`).join('');
  if(['rgbstrip','ws2811'].includes(c.type))s+=cells.filter(p=>p.index%3===2&&p.index+1<count&&(p.index+1)%columns!==0).map(p=>`<path data-cut-after="${p.index}" d="M${p.x+9} ${p.y-2}V${p.y+10}" stroke-dasharray="1 2" stroke-width=".6"/>`).join('');
  else s+=cells.filter(p=>p.index%columns===columns-1).map(p=>`<path d="M${p.x+1} ${p.y+12}H${p.x+6}L${p.x+4} ${p.y+10}M${p.x+6} ${p.y+12}L${p.x+4} ${p.y+14}" stroke-width=".6" opacity=".65"/>`).join('');
 }
 return `<g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${s}</g>`;
}
export function stripLights(c,reading){
 if(!['rgbstrip','ws2812','ws2811'].includes(c.type)||reading?.effect?.failed)return '';
 const colors=reading?.meta?.pixelColors;if(!Array.isArray(colors))return '';
 const l=ledStripLayout(c),s=l.cells.map(p=>{const color=(colors[p.index]||[0,0,0]).map(v=>Math.max(0,Math.min(255,Math.round(Number.isFinite(v)?v:0))));if(!color.some(Boolean))return '';return `<rect data-led-light="${p.index}" x="${p.x+1}" y="${p.y+1}" width="6" height="6" rx="1.5" fill="rgb(${color.join(',')})" stroke="none"/>`;}).join('');
 return `<g class="device-state" pointer-events="none">${s}</g>`;
}
