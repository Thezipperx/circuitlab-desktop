import {chipLayout} from './symbol-layout.mjs';
import {stripSymbol} from './led-strip-layout.mjs';
import {artMarkup} from './art.mjs';
import {format} from './catalog.mjs';
// The head follows the shaft, including at either end of the resistive track.
export function potWiperGeometry(position=.5){
 const t=Number.isFinite(position)?Math.max(0,Math.min(1,position)):.5,tip={x:-25+50*t,y:11};
 const length=Math.hypot(tip.x,tip.y-30),ux=tip.x/length,uy=(tip.y-30)/length;
 const base={x:tip.x-7*ux,y:tip.y-7*uy};
 return {tip,left:{x:base.x-3.5*uy,y:base.y+3.5*ux},right:{x:base.x+3.5*uy,y:base.y-3.5*ux}};
}
const pinLabel=p=>{const chars=[],bars=[];for(const ch of Array.from(p.name)){if(ch==='\u0305'){if(chars.length)bars[chars.length-1]=true}else chars.push(ch)}
 if(bars.some(Boolean))chars.forEach((_,i)=>{bars[i]=true});const n=chars.length,fs=p.fontSize,adv=fs*.6,w=n*adv,x0=p.anchor==='end'?p.x-w:p.anchor==='middle'?p.x-w/2:p.x,f=v=>+v.toFixed(2);
 let out=`<text data-pin-label="${p.index}" data-pin-name="${p.name}" x="${p.x}" y="${p.y}" text-anchor="${p.anchor}" stroke="none" fill="currentColor" font-size="${fs}" textLength="${f(w)}" lengthAdjust="spacing" style="font:${fs}px 'Courier New',monospace">${chars.join('')}</text>`;
 for(let i=0;i<n;){if(!bars[i]){i++;continue}let j=i;while(j+1<n&&bars[j+1])j++;out+=`<path d="M${f(x0+i*adv+.6)} ${f(p.y-fs*.84)}H${f(x0+(j+1)*adv-.6)}" stroke-width="1.1" stroke-linecap="butt"/>`;i=j+1}
 return out};
function importedSymbol(c){
 const list=c.pinList||[],half=Math.ceil(list.length/2),rows=Math.max(half,list.length-half,1),top=-Math.floor(rows/2)*20-14,height=(rows-1)*20+28,lead=[],names=[];
 list.forEach((name,i)=>{const left=i<half,y=left?(i-Math.floor(half/2))*20:(i-half-Math.floor((list.length-half)/2))*20;lead.push(`M${left?-60:60} ${y}H${left?-40:40}`);names.push(`<text x="${left?-36:36}" y="${y+3}" text-anchor="${left?'start':'end'}" font-size="8" stroke="none" fill="currentColor">${String(name).slice(0,8).replace(/[<&]/g,'')}</text>`);});
 return `<g class="sym" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="-40" y="${top}" width="80" height="${height}" rx="3"/><path d="${lead.join('')}"/>${names.join('')}</g>`;
}
export function symbol(c,reading){if(c.art)return artMarkup(c);if(c.type==='kicadpart')return importedSymbol(c);let s='';const line=d=>`<path d="${d}"/>`,text=(label,x=0,y=4,size=11)=>`<text x="${x}" y="${y}" text-anchor="middle" stroke="none" fill="currentColor" font-size="${size}" style="font:${size}px Arial,sans-serif">${label}</text>`;
const strip=stripSymbol(c);if(strip)return strip;
const layout=chipLayout(c.type);
if(layout){const {body,labels,leads,title}=layout;s=`<rect data-chip-body x="${body.x}" y="${body.y}" width="${body.w}" height="${body.h}" rx="3"/>`;for(const p of leads)s+=`<path data-pin-lead="${p.index}" d="${p.d}"/>`;for(const p of labels)s+=pinLabel(p);s+=text(title.text,title.x,title.y,title.fontSize);if(c.type==='555'){const nums=[1,2,3,4,8,7,6,5];s+=line(`M-6 ${body.y}A6 6 0 0 0 6 ${body.y}`);for(const l of labels)s+=text(nums[l.index],l.anchor==='start'?-54:54,l.y-6,7)}if(c.type==='display')s+='<g transform="translate(0,-2) scale(.5)">'+line('M-12 -25H12M-12 0H12M-12 25H12M-15 -22V-3M15 -22V-3M-15 3V22M15 3V22')+'</g>';if(c.type==='hc14')s+='<g data-schmitt-inverter>'+line('M-14 -20L18 0L-14 20ZM-9 -5H-4V4H2V-5H7M26 0H32')+'<circle cx="22" cy="0" r="4"/></g>';return `<g class="sym" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${s}</g>`;}
switch(c.type){
case 'fuse':s='<rect x="-25" y="-9" width="50" height="18"/>'+line('M-50 0H50');break;
case 'ldr':s=line('M-50 0H-25M25 0H50M-36 -36L-22 -22M-28 -23L-22 -22L-23 -28M-21 -40L-7 -26M-13 -27L-7 -26L-8 -32')+'<rect x="-25" y="-9" width="50" height="18"/>';break;
case 'thermistor':s='<rect x="-25" y="-9" width="50" height="18"/>'+line('M-50 0H-25M25 0H50M-18 20L18 -20H27')+text('t°',-30,28,9);break;
case 'relay':{const closed=reading?.meta?.closed;
 s=line('M-50 0H-26M26 0H50M-50 -60H-22M20.6 -60H50M20.6 -30H50')+'<path d="M-26 0a6.5 6.5 0 0 0 13 0a6.5 6.5 0 0 0 13 0a6.5 6.5 0 0 0 13 0a6.5 6.5 0 0 0 13 0" fill="none"/>'+`<path d="M0 -2V${closed?-43:-60}" stroke-dasharray="4 3" fill="none"/>`+line(`M-22 -60L${closed?'15.9 -31.6':'15.4 -60'}`)+'<circle cx="-22" cy="-60" r="2.2" fill="currentColor" stroke="none"/><circle cx="18" cy="-60" r="2.6" fill="none"/><circle cx="18" cy="-30" r="2.6" fill="none"/>';break;}
case 'transformer':s=line('M-50 -30H-22M-50 30H-22M50 -30H22M50 30H22M-22 -30C0 -30 0 -15 -22 -15C0 -15 0 0 -22 0C0 0 0 15 -22 15C0 15 0 30 -22 30M22 -30C0 -30 0 -15 22 -15C0 -15 0 0 22 0C0 0 0 15 22 15C0 15 0 30 22 30M-4 -35V35M4 -35V35');break;
case 'motor':s='<circle r="25"/>'+line('M-50 0H-25M25 0H50')+text('M',0,5,18)+text('DC',0,16,7);break;
case 'motorac':s='<circle r="25"/>'+line('M-50 0H-25M25 0H50')+text('M',0,5,18)+text('1~',0,17,9)+text('L',-42,-8,9)+text('N',42,-8,9);break;
case 'motor3ac':s='<circle r="29"/>'+line('M-60 -20H-32L-25 -15M-60 20H-32L-25 15M29 0H60')+text('M',0,5,18)+text('3~',0,20,10)+text('U',-48,-27,9)+text('V',-48,33,9)+text('W',47,-8,9);break;
case 'contactor':{
 const closed=reading?.meta?.closed===true; s='<rect x="-44" y="-95" width="88" height="196" rx="3"/>'+line('M-60 -80H-24M24 -80H60')+'<rect x="-24" y="-89" width="48" height="18"/>'+text('KM',0,-77,9)+text('A1',-47,-87,8)+text('A2',47,-87,8)+line('M0 -70V94').replace('<path ','<path stroke-dasharray="3 4" ');
 for(const [y,nc,left,right]of [[-40,false,'1L1','2T1'],[-10,false,'3L2','4T2'],[20,false,'5L3','6T3'],[60,false,'13','14'],[90,true,'21','22']]){const on=nc?!closed:closed;s+=line(`M-60 ${y}H-19M19 ${y}H60M-19 ${y}L17 ${on?y:y-11}`)+`<circle cx="-19" cy="${y}" r="2" fill="currentColor"/><circle cx="19" cy="${y}" r="2"/>`+text(left,-47,y-6,7)+text(right,47,y-6,7);}
 break;}
case 'solenoid':s=line('M-50 0H-27M27 0H50')+'<rect x="-27" y="-20" width="54" height="40"/>'+line('M-20 -16V16M-10 -16V16M0 -16V16M10 -16V16M20 -16V16M-32 25H28M28 19V31')+text('Y',0,-26,11);break;
case 'actuator':s='<rect x="-30" y="-18" width="44" height="36" rx="3"/>'+line('M-50 0H-30M14 0H50M14 -7H35V7H14')+text('M',-8,5,15)+text('↔',29,-13,14);break;
case 'limitswitch':{const pressed=c.value===1;s=line('M-50 0H-20M20 -20H50M20 20H50M0 -35V-16M-7 -35H7M-20 0L16 '+(pressed?'18':'-18'))+'<circle cx="-20" r="2.2" fill="currentColor"/><circle cx="20" cy="-20" r="2.6"/><circle cx="20" cy="20" r="2.6"/>'+text('NC',39,-26,8)+text('NO',39,33,8);break;}
case 'regulator':s='<rect x="-28" y="-24" width="56" height="48"/>'+line('M-50 0H-28M28 0H50M0 24V50')+text('7805',0,-6,10)+text('IN',-19,4,7)+text('OUT',17,4,7)+text('GND',0,19,7);break;
case 'crystal':s=line('M-50 0H-14M-14 -20V20M14 -20V20M14 0H50')+'<rect x="-7" y="-15" width="14" height="30"/>';break;
case 'pjfet':s='<circle r="27"/>'+line('M0 -50V-20H-12V20H0V50M-50 0H-12')+'<path d="M-13 -6L-25 0L-13 6Z" fill="currentColor"/>';break;
case 'opampsupply':s='<path d="M-30 -36L36 0L-30 36Z" class="sym-tint"/>'+line('M-60 -20H-30M-60 20H-30M36 0H60M0 -60V-19.6M0 60V19.6')+text('+',-21,-15,14)+text('−',-21,25,14)+text('V+',10,-44,8)+text('V−',10,50,8);break;
case 'regulatorneg':s='<rect x="-28" y="-24" width="56" height="48"/>'+line('M-50 0H-28M28 0H50M0 24V50')+text('−'+format(c.value,'V'),0,-9,9)+text('IN',-19,4,7)+text('OUT',17,4,7)+text('GND',0,19,7);break;
case 'ferrite':s=line('M-50 0H-22M22 0H50')+'<rect x="-22" y="-9" width="44" height="18" rx="8"/>'+line('M-9 14L9 -14');break;
case 'bulb':s='<circle r="24"/>'+line('M-50 0H-14L-9 -9L-3 9L3 -9L9 9L14 0H50');break;
case 'rgbled':s=['R','G','B'].map((n,i)=>{const y=i*30-30;return line(`M-50 ${y}H-10M10 ${y}H28`)+`<path class="sym-tint" d="M-10 ${y-9}V${y+9}L10 ${y}Z"/>`+line(`M10 ${y-9}V${y+9}`)+text(n,-30,y-5,9);}).join('')+line('M28 -30V30M28 0H50');break;
case 'dualdiode':{const mode=c.arrangement??0,tri=(x,y,right)=>`<path class="sym-tint" d="M${x-(right?8:-8)} ${y-8}V${y+8}L${x+(right?8:-8)} ${y}Z"/>`+line(`M${x+(right?8:-8)} ${y-8}V${y+8}`);s=line('M-50 -20H25V20H-50M25 0H50')+tri(-10,-20,mode!==1)+tri(-10,20,mode===0);break;}
case 'dpdt':{const on=Number(c.value)>=1;s=[-30,30].map(y=>line(`M-50 ${y}H-20M20 ${y-10}H50M20 ${y+10}H50M-20 ${y}L16 ${on?y+9:y-9}`)+`<circle cx="-20" cy="${y}" r="2.2" fill="currentColor"/><circle cx="20" cy="${y-10}" r="2.6"/><circle cx="20" cy="${y+10}" r="2.6"/>`).join('')+line('M-2 -30V30').replace('<path ','<path stroke-dasharray="4 3" ');break;}
case 'npnbias':case 'pnpbias':{const n=c.type==='npnbias';s='<circle r="30"/>'+line('M-50 0H-26M-10 0H-4M-4 -15V15M-4 -7L14 -20V-24M0 -50V-24H14M-4 7L14 20V24M0 50V24H14M-7 0V8M-7 19V24H0')+'<rect x="-26" y="-4" width="16" height="8"/><rect x="-10" y="8" width="6" height="11"/>'+`<path d="${n?'M14 20L6 18.5L10 13Z':'M-3 8L5 9L1.5 14.5Z'}" fill="currentColor"/>`;break;}
case 'nmosdep':s='<circle r="27"/>'+line('M-50 0H-14V-14V14M0 -50V-14H-8M0 50V14H-8M-8 0H0V14')+'<path d="M-8 -18V18" stroke-width="4"/><path d="M-8 0L0 -4V4Z" fill="currentColor"/>';break;
case 'triode':case 'pentode':{const p=c.type==='pentode';s='<circle r="30"/>'+line('M0 -50V-18M-14 -18H14M0 50V24M-12 24V18H12V22')+line(`M-50 ${p?10:0}H-14M-8 ${p?10:0}H-2M4 ${p?10:0}H10`)+(p?line('M50 -10H14M8 -10H2M-4 -10H-10'):'');break;}
case 'tubediode':s='<circle r="30"/>'+line('M0 -50V-14M-14 -14H14M0 50V20M-12 20V14H12V18');break;
case 'ssr':case 'optotriac':s='<rect x="-34" y="-34" width="68" height="68" rx="2"/>'+line('M-50 -20H-20V-8M-20 8V20H-50M-27 8H-13')+'<path class="sym-tint" d="M-27 -8H-13L-20 8Z"/>'+line('M-9 -5L-1 -5M-9 3L-1 3')+(c.type==='ssr'?line('M50 -20H18V-10M18 10V20H50M18 10L10 -8')+'<circle cx="18" cy="-10" r="2.2"/><circle cx="18" cy="10" r="2.2"/>':line('M50 -20H18V-9M18 9V20H50M8 -9H28M8 9H28')+'<path d="M8 -9H18L13 9Z" fill="currentColor"/><path d="M18 9H28L23 -9Z" fill="currentColor"/>');break;
case 'transformer2':s=line('M-50 -40H-20M-50 40H-20M50 -40H20M50 -10H20M50 10H20M50 40H20M-20 -40C2 -40 2 -20 -20 -20C2 -20 2 0 -20 0C2 0 2 20 -20 20C2 20 2 40 -20 40M20 -40C2 -40 2 -25 20 -25C2 -25 2 -10 20 -10M20 10C2 10 2 25 20 25C2 25 2 40 20 40M-3 -42V42M3 -42V42');break;
case 'isource':s='<circle r="24"/>'+line('M-50 0H-24M24 0H50M-14 0H8')+'<path d="M8 -5L16 0L8 5Z" fill="currentColor"/>'+line('M-10 14C-6 6 -3 6 0 14C3 22 6 22 10 14');break;
case 'jfet':s='<circle r="27"/>'+line('M0 -50V-20H-12V20H0V50M-50 0H-12')+'<path d="M-25 -6L-13 0L-25 6Z" fill="currentColor"/>';break;
case 'scr':s='<path d="M-15 -16L13 0L-15 16Z" fill="currentColor"/><path d="M13 -17V17" stroke-width="3.6" stroke-linecap="butt"/>'+line('M-50 0H-15M13 0H50M13 9L20 16V40');break;
case 'triac':s='<path d="M-18 -20V0L18 -10Z" fill="currentColor"/><path d="M18 0V20L-18 10Z" fill="currentColor"/><path d="M-18 -22V22M18 -22V22" stroke-width="3.6" stroke-linecap="butt"/>'+line('M-50 0H-18M18 0H50M10 17.8L20 29V40');break;
case 'bridge':{
 // AC1/AC2 y +/− conservan sus posiciones históricas; el camino − → AC2 salta sobre AC1 → +.
 const diode=(from,to,tri,bar)=>`<g data-bridge-diode="${from}:${to}"><path class="sym-tint" d="${tri}"/>${line(bar)}</g>`;
 s=line('M-50 0H-22M-8 0H50M0 50V22M0 8V4M0 -4V-50M0 4C7 4 7 -4 0 -4M0 -34H12M26 -34H38V0M0 34H-12M-26 34H-38V0')+diode(0,1,'M-22 -7V7L-8 0Z','M-8 -7V7')+diode(2,1,'M12 -41V-27L26 -34Z','M26 -41V-27')+diode(3,0,'M-12 27V41L-26 34Z','M-26 27V41')+diode(3,2,'M-7 22H7L0 8Z','M-7 8H7')+[[-38,0],[38,0],[0,-34],[0,34]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="2" fill="currentColor" stroke="none"/>`).join('')+text('~',-44,-6,11)+text('~',8,-45,11)+text('+',44,-6,11)+text('−',8,49,11);
 break;}
case 'optocoupler':s='<rect x="-32" y="-34" width="64" height="68" rx="2"/>'+line('M-50 -20H-20V-13M-27 -13H-13L-20 3ZM-28 3H-12M-20 3V20H-50M50 -20H26V-12L14 -5M50 20H26V12L14 5M14 -12V12M-10 -8H4M-10 4H4')+'<path data-optical-isolation d="M-3 -28V28" stroke-dasharray="3 4"/><path d="M10 -8L3.5 -11.5V-4.5Z" fill="currentColor" stroke="none"/><path d="M10 4L3.5 .5V7.5Z" fill="currentColor" stroke="none"/><path data-emitter-arrow d="M26 12L18.5 11.1L21.5 5.9Z" fill="currentColor" stroke="none"/>'+text('A',-42,-24,8)+text('K',-42,31,8)+text('C',42,-24,8)+text('E',42,31,8);break;
case 'speaker':s=line('M-50 0H-20M-20 -15H-5L17 -30V30L-5 15H-20ZM-5 -15V15M17 0H50');break;
case 'buzzer':s='<circle r="22"/>'+line('M-50 0H-22M22 0H50')+'<path d="M-6 -6H0L8 -13V13L0 6H-6Z"/>'+text('+',-14,-8,10);break;
case 'servo':s='<rect x="-28" y="-30" width="56" height="60" rx="3"/>'+line('M-50 -20H-28M-50 20H-28M28 0H50')+line('M-22 0A22 22 0 0 1 22 0ZM0 -22V-17M-15.6 -15.6L-12 -12M15.6 -15.6L12 -12')+text('M',0,23,11)+text('S',0,-34,10);break;
case 'connector':s=line('M-50 0H-10M10 0H50M-10 -13V13M-2 -13H10V13H-2')+'<circle cx="-4" r="3"/>';break;
case 'dip':s='<rect x="-30" y="-35" width="60" height="70"/>'+[-20,0,20].map(y=>{const closed=c.value&(1<<((y+20)/20));return line(`M-50 ${y}H-17.8M17.8 ${y}H50M-15 ${y}L${closed?'12.6 '+y:'12 '+(y-10)}`)+`<circle cx="-15" cy="${y}" r="2.2" fill="currentColor" stroke="none"/><circle cx="15" cy="${y}" r="2.4" fill="none"/>`}).join('');break;
}
if(s)return `<g class="sym" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${s}</g>`;
const dependent=inner=>line('M-50 -20H-30M-50 20H-30M50 -20H22V-14M50 20H22V14')+'<rect x="-30" y="-32" width="72" height="64" rx="3" stroke-dasharray="3 3" stroke-width="1" opacity=".55"/><path d="M22 -24L36 0L22 24L8 0Z"/>'+inner+'<circle cx="-30" cy="-20" r="2"/><circle cx="-30" cy="20" r="2"/>';
const leads='M-50 0H-22M22 0H50',arrows=(x=-16,y=-26)=>line(`M${x} ${y}l10 10M${x-3} ${y-2}l-2 8 8-2z M${x+12} ${y}l10 10`),diodeBody=(flip=false)=>flip?'<path d="M14 -14L-14 0L14 14Z" class="sym-tint"/>'+line('M-14 -14V14'):'<path d="M-14 -14L14 0L-14 14Z" class="sym-tint"/>'+line('M14 -14V14');
switch(c.symbol){
 case 'pwl':s='<circle r="24"/>'+line('M-50 0H-24M24 0H50M-15 8L-7 -8H3L12 8')+'';break;
 case 'threephase':s='<circle r="24"/>'+line('M-50 0H-24M50 -30H16V-18M50 0H24M50 30H16V18')+text('3~',0,5,13);break;
 case 'cell':s=line('M-50 0H-12M-12 -21V21M-3 -12V12M-3 0H8M36 0H50')+'<rect x="8" y="-6" width="28" height="12"/>';break;
 case 'solarcell':s=line('M-50 0H-14M14 0H50M-14 -20V20M-6 -12V12')+line('M14 0V0')+'<rect x="-14" y="-22" width="28" height="44" rx="2"/>'+line('M-14 -7H14M-14 7H14M0 -22V22');break;
 case 'varistor':s=line('M-50 0H-25M25 0H50M-32 16H-22L22 -16')+'<rect x="-25" y="-9" width="50" height="18"/>';break;
 case 'tvs':s=line('M-50 0H-26M26 0H50M-26 -14V14M26 -14V14M-26 0H26')+'<path d="M-26 0L-2 -12V12Z" class="sym-tint"/><path d="M26 0L2 -12V12Z" class="sym-tint"/>';break;
 case 'diac':s=line('M-50 0H-14M14 0H50M-14 -18V18M14 -18V18')+'<path d="M-14 -14L14 -4L-14 6Z" class="sym-tint"/><path d="M14 14L-14 4L14 -6Z" class="sym-tint"/>';break;
 case 'photodiode':s=line(leads)+diodeBody(true)+arrows(-18,-30);break;
 case 'phototransistor':s='<circle r="26"/>'+line('M-50 0H-22M50 0H22M-8 -14V14M-8 -5L22 -14M-8 5L22 14')+arrows(-30,-34);break;
 case 'igbt':s='<circle r="28"/>'+line('M0 -50V-16L-12 -8V8L0 16V50M-50 0H-19M-19 -14V14')+'<path d="M-6 12L2 18L0 8Z" fill="currentColor"/>';break;
 case 'darlington':s='<circle r="28"/>'+line('M0 -50V-12L-10 -4M0 50V16L-10 8M-50 0H-24M-24 -10V10M-24 0H-10M-10 -10V14')+'<path d="M-4 13L2 18L-1 10Z" fill="currentColor"/>';break;
 case 'tl431':s=line('M0 -50V-14M0 14V50M-50 0H-8M-14 -14H14')+'<path d="M-14 14H14L0 -14Z" class="sym-tint"/>'+line('M-14 -14L-14 -8M14 -14L14 -20');break;
 case 'bsource':s=line('M-50 -20H-30M-50 20H-30M50 -20H22V-14M50 20H22V14')+'<circle cx="22" r="15"/>'+text('B',22,5,13)+'<rect x="-30" y="-32" width="72" height="64" rx="3" stroke-dasharray="3 3" stroke-width="1" opacity=".55"/>'+'<circle cx="-30" cy="-20" r="2"/><circle cx="-30" cy="20" r="2"/>';break;
 case 'vswitch':s=line('M-50 -20H-30M-50 20H-30M50 -20H24M50 20H24M24 -20V-12M24 20V12M24 -12L10 8')+'<circle cx="24" cy="12" r="2.5"/><rect x="-30" y="-32" width="72" height="64" rx="3" stroke-dasharray="3 3" stroke-width="1" opacity=".55"/><circle cx="-30" cy="-20" r="2"/><circle cx="-30" cy="20" r="2"/>';break;
 case 'wattmeter':s='<circle r="24"/>'+line('M-50 -20H-22M-50 20H-22M50 -20H22M50 20H22')+text('W',0,5,15);break;
 case 'funcgen':s='<circle r="24"/>'+line('M-50 0H-24M24 0H50')+line(['M-15 0C-11 -16 -4 -16 0 0S11 16 15 0','M-14 8V-8H0V8H14V-8','M-15 8L-7 -8L7 8L15 -8','M-15 8L0 -8V8L15 -8V8'][c.waveform??0]||'M-15 0H15');break;
 case 'vcvs':s=dependent(line('M22 -7V-1M19 -4H25M19 6H25'));break;
 case 'ccvs':s=dependent(line('M22 -7V-1M19 -4H25M19 6H25')+line('M-30 -20V20'));break;
 case 'vccs':s=dependent(line('M22 -10V10M18 5L22 10L26 5'));break;
 case 'cccs':s=dependent(line('M22 -10V10M18 5L22 10L26 5')+line('M-30 -20V20'));break;
 case 'netlabel':s=line('M0 30V8')+'<path d="M-30 -20H30V8H-30Z"/>'+`<g transform="rotate(${-(c.rotation||0)} 0 -6)">${text(String(c.net||'').slice(0,8),0,-2,12)}</g>`;break;
 case 'note':{const size=c.fontSize||13,line=c.fontSize?size*1.2:17,anchor={c:'middle',r:'end'}[c.align];s=String(c.text||'').split(/\s*\|\s*/).map((row,i)=>`<text x="0" y="${i*line}"${anchor?` text-anchor="${anchor}"`:''} stroke="none" fill="currentColor" style="font:${size}px Arial,sans-serif">${row.replace(/[&<>]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[m]))}</text>`).join('');break;}
 case 'resistor':s=line('M-50 0H-25M25 0H50')+'<rect x="-25" y="-9" width="50" height="18"/>';break;
 case 'capacitor':s=line('M-50 0H-7M-7 -20V20M7 -20V20M7 0H50');if(c.type==='electrolytic')s+=line('M-25 -15H-15M-20 -20V-10');break;
case 'inductor':s=line('M-50 0H-26M26 0H50')+'<path d="M-26 0a6.5 10 0 0 1 13 0a6.5 10 0 0 1 13 0a6.5 10 0 0 1 13 0a6.5 10 0 0 1 13 0" fill="none"/>';break;
 case 'pot':{const {tip,left,right}=potWiperGeometry(c.position);s=line(`M-50 0H-25M25 0H50M0 40V30L${tip.x} ${tip.y}M${left.x} ${left.y}L${tip.x} ${tip.y}L${right.x} ${right.y}`)+'<rect x="-25" y="-9" width="50" height="18"/>';break;}
 case 'battery':s=line('M-50 0H-12M-12 -21V21M-3 -12V12M6 -21V21M15 -12V12M15 0H50');break;
 case 'source':s='<circle r="24"/>'+line('M-50 0H-24M24 0H50M-16 0H-6M-11 -5V5M6 0H16');break;
 case 'current':s='<circle r="24"/>'+line('M-50 0H-24M24 0H50M-13 0H13M6 -6L13 0L6 6');break;
 case 'ac':s='<circle r="24"/>'+line('M-50 0H-24M24 0H50M-15 0C-11 -16 -4 -16 0 0S11 16 15 0');break;
 case 'pulse':s='<circle r="24"/>'+line('M-50 0H-24M24 0H50M-16 8H-8V-8H8V8H16');break;
 case 'ground':s=line('M0 -30V0M-20 0H20M-13 7H13M-6 14H6');break;
 case 'diode':case 'led':s='<path class="sym-tint" d="M-15 -15L13 0L-15 15Z"/>'+line('M-50 0H-15M13 0H50');s+=line(c.type==='schottky'?'M7 -20H13V20H19':c.type==='zener'?'M7 -20L13 -15V15L19 20':'M13 -17V17');if(c.symbol==='led')s+=line('M0 -23L11 -34M5 -34H11V-28M16 -23L27 -34M21 -34H27V-28');break;
 case 'switch':s=line(`M-50 0H-20M20 0H50M-20 0L20 ${c.value?0:-18}`)+'<circle cx="-20" cy="0" r="3"/><circle cx="20" cy="0" r="3"/>';break;
 case 'npn':case 'pnp':s='<circle r="28"/>'+line('M0 -50V-23L-14 -10M-50 0H-14M-14 -17V17M-14 10L0 23V50')+(c.symbol==='npn'?'<path d="M0 23L-9 21L-3 15Z" fill="currentColor"/>':'<path d="M-14 10L-5 12L-11 18Z" fill="currentColor"/>');break;
 case 'mos':s='<circle r="28"/>'+line('M0 -50V-16H-12M-12 16H0V50M-50 0H-19M-19 -20V20M-12 -20V-12M-12 -4V4M-12 12V20M-12 0H0V16')+(c.type==='pmos'?'<path d="M-5 0L-12 -3.6V3.6Z" fill="currentColor"/>':'<path d="M-12 0L-5 -3.6V3.6Z" fill="currentColor"/>')+'<circle cx="0" cy="16" r="1.9" fill="currentColor" stroke="none"/>';break;
 case 'opamp':s='<path class="sym-tint" d="M-25 -35L35 0L-25 35Z"/>'+line('M-50 -20H-25M-50 20H-25M35 0H50M-18 -20H-8M-13 -25V-15M-18 20H-8');break;
 case 'gate':{const invert=['not','nand','nor','xnor'].includes(c.type),or=['or','nor','xor','xnor'].includes(c.type),single=['not','buffer'].includes(c.type);s=line(single?'M-50 0H-25':'M-50 -20H-21M-50 20H-21');s+=line(single?'M-25 -28L25 0L-25 28Z':or?'M-28 -32Q4 -32 30 0Q4 32 -28 32Q-5 0 -28 -32Z':'M-25 -32H0A32 32 0 0 1 0 32H-25Z').replace('<path ','<path class="sym-tint" ');if(['xor','xnor'].includes(c.type))s+=line('M-35 -32Q-12 0 -35 32');const right=single?25:or?30:32;if(invert)s+=`<circle cx="${right+5}" cy="0" r="5"/>`;s+=line(`M${right+(invert?10:0)} 0H50`);break;}
 case 'logic':s=line('M-50 0H-23M23 0H50')+'<rect x="-23" y="-17" width="46" height="34" rx="3"/>'+text(c.value?'1':'0');break;
 case 'meter':s='<circle r="24"/>'+line('M-50 0H-24M24 0H50')+text(c.type==='ammeter'?'A':c.type==='ohmmeter'?'Ω':'V',0,5);break;
 case 'probe':s=line('M0 -30V-8')+'<circle r="8"/>';break;
 case 'lamp':s='<circle r="24"/>'+line('M-50 0H-24M24 0H50M-17 -17L17 17M-17 17L17 -17');break;
 default:s='<rect x="-28" y="-25" width="56" height="50" rx="2"/>'+line('M-50 0H-28M28 0H50')+text(c.type.slice(0,7).toUpperCase());
}return `<g class="sym" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${s}</g>`;}
