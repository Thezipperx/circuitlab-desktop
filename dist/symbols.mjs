import {chipLayout,netFlag} from './symbol-layout.mjs';
import {stripSymbol} from './led-strip-layout.mjs';
import {artMarkup} from './art.mjs';
import {shapes,line,text,gateBody} from './symbol-shapes.mjs';
// The head follows the shaft, including at either end of the resistive track.
export function potWiperGeometry(position=.5){
 const t=Number.isFinite(position)?Math.max(0,Math.min(1,position)):.5,tip={x:-25+50*t,y:11};
 const length=Math.hypot(tip.x,tip.y-30),ux=tip.x/length,uy=(tip.y-30)/length;
 const base={x:tip.x-7*ux,y:tip.y-7*uy};
 return {tip,left:{x:base.x-3.5*uy,y:base.y+3.5*ux},right:{x:base.x+3.5*uy,y:base.y-3.5*ux}};
}
export const pinFace="Consolas,'Courier New',monospace";
// The name of a terminal. What has a combining overbar gets a line above, which every font draws alike.
function pinLabel(p){
 const chars=[],bars=[];
 for(const ch of p.name)if(ch==='\u0305')bars[Math.max(0,chars.length-1)]=true;else chars.push(ch);
 if(bars.some(Boolean))chars.forEach((_,i)=>{bars[i]=true;});
 const count=chars.length,size=p.fontSize,step=size*.6,width=count*step,x0=p.anchor==='end'?p.x-width:p.anchor==='middle'?p.x-width/2:p.x,f=v=>+v.toFixed(2);
 let bar='';const name=`<text data-pin-label="${p.index}" data-pin-name="${p.name}" x="${p.x}" y="${p.y}" text-anchor="${p.anchor}" stroke="none" fill="currentColor" font-size="${size}" textLength="${f(width)}" lengthAdjust="spacing" style="font:${size}px ${pinFace}">${chars.join('')}</text>`;
 for(let i=0;i<count;){
  if(!bars[i]){i++;continue;}
  let j=i;while(j+1<count&&bars[j+1])j++;
  bar+=`<path d="M${f(x0+i*step+.6)} ${f(p.y-size*.84)}H${f(x0+(j+1)*step-.6)}" stroke-width="1.1" stroke-linecap="butt"/>`;i=j+1;
 }
 return bar?`<g class="upright">${name}${bar}</g>`:name;
}
function importedSymbol(c){
 const list=c.pinList||[],half=Math.ceil(list.length/2),rows=Math.max(half,list.length-half,1),top=-Math.floor(rows/2)*20-14,height=(rows-1)*20+28,lead=[],names=[];
 list.forEach((name,i)=>{const left=i<half,y=left?(i-Math.floor(half/2))*20:(i-half-Math.floor((list.length-half)/2))*20;lead.push(`M${left?-60:60} ${y}H${left?-40:40}`);names.push(`<text x="${left?-36:36}" y="${y+3}" text-anchor="${left?'start':'end'}" font-size="8" stroke="none" fill="currentColor">${String(name).slice(0,8).replace(/[<&]/g,'')}</text>`);});
 return `<g class="sym" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="-40" y="${top}" width="80" height="${height}" rx="3"/><path d="${lead.join('')}"/>${names.join('')}</g>`;
}
// Integrated circuits that are a single gate show which one.
const gatesInChips={and:['hc08','hc09','hc11','hc15','hc21','cd4081'],nand:['hc00','hc03','hc10','hc12','hc20','hc22','hc30','hc132','cd4011','cd4093'],or:['hc32','cd4071','cd4072','cd4075'],nor:['hc02','hc27','hc33','cd4001','cd4002','cd4078'],xor:['hc86','hc136','cd4070'],xnor:['cd4077'],not:['hc04','hc05','cd4069'],buffer:['hc07','hc125','hc126','cd4050']};
const chipGate=Object.fromEntries(Object.entries(gatesInChips).flatMap(([kind,types])=>types.map(type=>[type,kind])));
function chipSymbol(c,{body,labels,leads,title}){
 let s=`<rect data-chip-body x="${body.x}" y="${body.y}" width="${body.w}" height="${body.h}" rx="3"/>`;
 for(const p of leads)s+=`<path data-pin-lead="${p.index}" d="${p.d}"/>`;
 for(const p of labels)s+=pinLabel(p);
 s+=text(title.text,title.x,title.y,title.fontSize);
 if(c.type==='555'){const numbers=[1,2,3,4,8,7,6,5];s+=line(`M-6 ${body.y}A6 6 0 0 0 6 ${body.y}`);for(const l of labels)s+=text(numbers[l.index],l.anchor==='start'?-52.5:52.5,l.y-6.5,7);}
 if(c.type==='display')s+='<g transform="translate(0,-2) scale(.5)">'+line('M-12 -25H12M-12 0H12M-12 25H12M-15 -22V-3M15 -22V-3M-15 3V22M15 3V22')+'</g>';
 if(c.type==='hc14')s+='<g data-schmitt-inverter>'+line('M-14 -20L18 0L-14 20ZM-9 -5H-4V4H2V-5H7M26 0H32')+'<circle cx="22" cy="0" r="4"/></g>';
 if(chipGate[c.type]){const out=labels.find(l=>l.anchor==='end'),y=out.y-3;s+=`<g data-chip-gate="${chipGate[c.type]}" transform="translate(6,${y}) scale(.42)" stroke-width="3.6">${gateBody(chipGate[c.type]).replace(/H50"/,'H46"')}</g>`;}
 return s;
}
const escape=t=>String(t).replace(/[&<>]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[m]));
function potentiometer(c){
 const {tip,left,right}=potWiperGeometry(c.position);
 return line(`M-50 0H-25M25 0H50M0 40V30L${tip.x} ${tip.y}M${left.x} ${left.y}L${tip.x} ${tip.y}L${right.x} ${right.y}`)+'<rect x="-25" y="-9" width="50" height="18" rx="1"/>';
}
// The name of a net stays level however the label is turned.
function netLabel(c,scale){
 const {name,size,x,y,w,h}=netFlag(c,scale),middle=y+h/2,f=v=>+v.toFixed(2);
 return line('M0 30V8')+`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="2"/><g transform="rotate(${(c.mirror?1:-1)*(c.rotation||0)} 0 ${f(middle)})">${text(escape(name),0,f(middle+size*.35),f(size))}</g>`;
}
function note(c){
 const size=c.fontSize||13,step=c.fontSize?size*1.2:17,anchor={c:'middle',r:'end'}[c.align];
 return '<g class="upright">'+String(c.text||'').split(/\s*\|\s*/).map((row,i)=>`<text x="0" y="${i*step}"${anchor?` text-anchor="${anchor}"`:''} stroke="none" fill="currentColor" style="font:${size}px Arial,sans-serif">${escape(row)}</text>`).join('')+'</g>';
}
/** The class with which the style keeps the words of a turned component from reading upside down, and its
    signs and central letters level. */
export function turnClass(c){
 const angle=((c.rotation||0)%360+360)%360;
 return !angle||c.art||c.type==='netlabel'?'':`turn-${angle}`;
}
/** The drawing of a component around its own origin, with its state if there is a reading. */
export function symbol(c,reading,scale=1){
 if(c.art)return artMarkup(c);
 if(c.type==='kicadpart')return importedSymbol(c);
 const strip=stripSymbol(c);if(strip)return strip;
 const layout=chipLayout(c.type),shape=shapes[c.type];
 const inside=layout?chipSymbol(c,layout):c.type==='pot'?potentiometer(c):c.type==='netlabel'?netLabel(c,scale):c.type==='note'?note(c):typeof shape==='function'?shape(c,reading):shape??line('M-50 0H-28M28 0H50')+'<rect x="-28" y="-25" width="56" height="50" rx="2"/>'+text(escape(String(c.type).slice(0,7).toUpperCase()));
 return `<g class="sym" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inside}</g>`;
}
