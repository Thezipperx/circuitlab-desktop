// The drawing of each component that is not an integrated circuit. All of them keep their terminals at the
// same places, since the wires of the saved circuits end there; lines never come closer than some pixels to
// each other, and what is behind goes first.
import {format} from './catalog.mjs';
import {lcdShape} from './character-lcd.mjs';
import {oledShape} from './oled-display.mjs';

// ---- Pieces -------------------------------------------------------------------------------------------
// What stays level however the part is turned: a sign, a letter in the middle, the shape of a wave.
const level=' class="sign"';
const n=v=>+v.toFixed(2);
export const line=(d,more='')=>`<path d="${d}"${more}/>`;
// One or two letters stay level when the part is turned; a longer name turns with it.
export const text=(label,x=0,y=4,size=11,more=/^.{1,2}$/u.test(label)?level:'')=>`<text x="${x}" y="${y}" text-anchor="middle" stroke="none" fill="currentColor" font-size="${size}" style="font:${size}px Arial,sans-serif"${more}>${label}</text>`;
const letter=(label,y,size)=>text(label,0,y,size,level),wave=d=>line(d,level);
const thick=d=>line(d,' stroke-width="3.2" stroke-linecap="butt"'),dashed=d=>line(d,' stroke-dasharray="4 3"');
const box=(x,y,w,h,rx=2)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`,circle=(r=24,x=0,y=0)=>`<circle cx="${x}" cy="${y}" r="${r}"/>`;
const dot=(x,y,r=2.2)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`,contact=(x,y)=>circle(2.7,x,y),tint=d=>`<path class="sym-tint" d="${d}"/>`;
const leads=x=>line(`M-50 0H${-x}M${x} 0H50`),plus=(x,y,s=4)=>line(`M${x-s} ${y}H${x+s}M${x} ${y-s}V${y+s}`),minus=(x,y,s=4)=>line(`M${x-s} ${y}H${x+s}`,level);
// An arrowhead with its tip at (x, y), for a line that comes from (x0, y0).
function head(x0,y0,x,y,size=7,more=''){
 const l=Math.hypot(x-x0,y-y0),u=(x-x0)/l,v=(y-y0)/l,w=size*.45;
 return `<path${more} d="M${n(x)} ${n(y)}L${n(x-size*u-w*v)} ${n(y-size*v+w*u)}L${n(x-size*u+w*v)} ${n(y-size*v-w*u)}Z" fill="currentColor" stroke-width=".8"/>`;
}
const arrow=(x0,y0,x,y,size=6)=>line(`M${x0} ${y0}L${n(x-(x-x0)*.25)} ${n(y-(y-y0)*.25)}`)+head(x0,y0,x,y,size);
const lightIn=(x,y)=>arrow(x-12,y-18,x,y)+arrow(x+4,y-18,x+16,y),lightOut=(x,y)=>arrow(x,y,x+11,y-14)+arrow(x+11,y,x+22,y-14);

// ---- Families -----------------------------------------------------------------------------------------
const resistive=box(-25,-9,50,18,1),slanted=label=>leads(25)+resistive+line('M-27 17H-18L18 -17')+text(label,28,-12,10,level);
const source=inner=>circle()+leads(24)+inner;
const rightDiode=tint('M-15 -15L13 0L-15 15Z')+line('M-50 0H-15M13 0H50');
// A source or a switch that another part of the circuit commands. The box goes behind.
const commanded=(inner,current=false)=>'<rect x="-30" y="-32" width="72" height="64" rx="3" stroke-dasharray="3 3" stroke-width="1"/>'+line('M-50 -20H-30M-50 20H-30')+(current?line('M-30 -20V20')+head(-30,-10,-30,5):contact(-30,-20)+contact(-30,20)+plus(-19,-20,3)+minus(-19,20,3))+inner;
const diamond=inner=>line('M50 -20H22V-15M50 20H22V15')+tint('M22 -15L35 0L22 15L9 0Z')+inner;
const volts=plus(22,-5,2.6)+minus(22,6,2.6),amps=line('M22 -8V3')+head(22,-8,22,9,6);
const bipolar=npn=>circle(28)+line('M-50 0H-13M-13 -7L0 -18V-50M-13 7L0 18V50')+thick('M-13 -16V16')+(npn?head(-13,7,-.6,17.5,8.5):head(0,18,-11.8,8,8.5));
const mosfet=(p,depletion=false)=>circle(28)+line('M-50 0H-19M-19 -17V17M0 -50V-14H-12M-12 14H0V50M-12 0H0V14')+(depletion?thick('M-12 -19V19'):line('M-12 -19V-9M-12 -5V5M-12 9V19'))+(p?head(-12,0,-2.5,0):head(0,0,-10.5,0))+dot(0,14,2);
const junction=p=>circle(27)+line('M0 -50V-12H-9M0 50V12H-9M-50 0H-9')+thick('M-9 -18V18')+(p?head(-12,0,-23,0,9):head(-25,0,-11,0,9));
// A transistor with its two resistors inside.
const digital=npn=>box(-37,-37,64,74,3)+line('M-50 0H-31M-13 0H4M-7 0V7M-7 23V29H0V50M0 29H16V18L4 7M4 -7L16 -18V-29H0V-50')+box(-31,-5,18,10,1)+box(-11.5,7,9,16,1)+thick('M4 -13V13')+dot(-7,0,2)+dot(0,29,2)+(npn?head(4,7,14.8,16.9):head(16,18,5.6,8.5));
const triangles=tint('M-14 -20L14 -10L-14 0Z')+tint('M14 0L-14 10L14 20Z')+line('M-50 0H-14M14 0H50M-14 -22V22M14 -22V22');
const amplifier=tint('M-32 -40L38 0L-32 40Z')+line('M-50 -20H-32M-50 20H-32M38 0H50')+plus(-22,-20)+minus(-22,20);
const tube=grids=>circle(30)+line('M0 -50V-18M-13 -18H13M0 50V18M-11 23V18H11V23')+grids;
const seriesDiode=(x,y,right)=>tint(right?`M${x-8} ${y-8}L${x+8} ${y}L${x-8} ${y+8}Z`:`M${x+8} ${y-8}L${x-8} ${y}L${x+8} ${y+8}Z`)+line(right?`M${x+8} ${y-8}V${y+8}`:`M${x-8} ${y-8}V${y+8}`);
const winding=(x,from,turns,side)=>{let d=`M${x} ${from}`,y=from;for(let i=0;i<turns;i++){const y2=y+(turns===2?15:turns===4&&from===-30?15:20);d+=`C${x+22*side} ${y} ${x+22*side} ${y2} ${x} ${y2}`;y=y2;}return line(d);};
const down=(x,y,size=8)=>tint(`M${x-size} ${y-size}H${x+size}L${x} ${y+size}Z`)+line(`M${x-size} ${y+size}H${x+size}`),up=(x,y,size=8)=>tint(`M${x-size} ${y+size}H${x+size}L${x} ${y-size}Z`)+line(`M${x-size} ${y-size}H${x+size}`);
const isolated=box(-34,-34,68,68)+line('M-50 -20H-20V-9M-20 7V20H-50')+down(-20,-1,7)+arrow(-9,-5,2,-5,5)+arrow(-9,4,2,4,5);
const push=closed=>{const y=closed?-5:-13;return line(`M-50 0H-19M19 0H50M-22 ${y}H22M0 ${y}V${y-11}M-8 ${y-11}H8`)+contact(-16,0)+contact(16,0);};
const standard=(value,series)=>[5,6,8,9,10,12,15,18,24].includes(value)?series+String(value).padStart(2,'0'):format(series==='79'?-value:value,'V');
const threeLegs=label=>box(-28,-24,56,48)+line('M-50 0H-28M28 0H50M0 24V50')+text(label,0,-8,10)+text('IN',-19,4,7)+text('OUT',17,4,7)+text('GND',0,19,7);
export const gateKinds={and:'and',nand:'and',or:'or',nor:'or',xor:'xor',xnor:'xor',not:'buffer',buffer:'buffer'},inverted=new Set(['nand','nor','xnor','not']);
/** The body of a gate, centred, from −35 to 50 at most. */
export function gateBody(type,single=gateKinds[type]==='buffer'){
 const kind=gateKinds[type],right=single?25:kind==='and'?32:30;
 return tint(single?'M-25 -28L25 0L-25 28Z':kind==='and'?'M-25 -32H0A32 32 0 0 1 0 32H-25Z':'M-28 -32Q4 -32 30 0Q4 32 -28 32Q-5 0 -28 -32Z')+(kind==='xor'?line('M-36 -32Q-13 0 -36 32'):'')+(inverted.has(type)?circle(5,right+5,0):'')+line(`M${right+(inverted.has(type)?10:0)} 0H50`);
}

// ---- Relays -------------------------------------------------------------------------------------------
// The coil is a box crossed by a stroke, with its wires on the long sides, and each changeover contact turns
// between the one where it rests (NC) and the one to which the coil takes it (NO): [pivot, NC, NO].
const relayContacts={relay:[[-16,-45,16,-60,-30]],relay2:[[4,-20,28,-30,-10],[4,20,28,10,30]],relaylatch:[[0,-20,26,-30,-10],[0,40,26,30,50]]};
const coil=(x,y,w,h)=>box(x-w/2,y-h/2,w,h,1)+line(`M${x-w/2} ${y+h/2}L${x+w/2} ${y-h/2}`),letterAt=(label,x,y,size)=>text(label,x,y,size,level);
const closedRelay=reading=>reading?.meta?.closed===true;
/** The arms of the contacts of a relay, from the pivot to the edge of the contact they touch. */
export function relayArms(type,closed){
 return (relayContacts[type]||[]).map(([x,y,x1,rest,work])=>{const goal=closed?work:rest,l=Math.hypot(x1-x,goal-y),k=(l-2.7)/l;return `M${x} ${y}L${n(x+(x1-x)*k)} ${n(y+(goal-y)*k)}`;}).join('');
}
const relayArm=(x,[px,py,x1,rest,work],closed)=>py+(x-px)/(x1-px)*((closed?work:rest)-py);
const poles=(type,reading)=>line(relayArms(type,closedRelay(reading)))+relayContacts[type].map(([x,y,x1,rest,work])=>dot(x,y)+contact(x1,rest)+contact(x1,work)).join('');
// What joins the arms, so that they move together.
const link=(type,x,reading)=>dashed('M'+relayContacts[type].map(p=>x+' '+n(relayArm(x,p,closedRelay(reading)))).join('L'));

// ---- Drawings: type → markup, or a function of the component and its reading ----------------------------
export const shapes={
 // Passive
 resistor:leads(25)+resistive,
 fuse:leads(25)+resistive+line('M-25 0H25'),
 ldr:leads(25)+resistive+lightIn(-6,-15),
 thermistor:slanted('t°'),varistor:slanted('U'),
 ferrite:leads(22)+box(-22,-9,44,18,8)+line('M-9 14L9 -14'),
 capacitor:line('M-50 0H-7M-7 -20V20M7 -20V20M7 0H50'),
 electrolytic:line('M-50 0H-7M-7 -20V20M7 -20V20M7 0H50')+plus(-20,-14),
 inductor:line('M-50 0H-26M26 0H50')+line('M-26 0a6.5 10 0 0 1 13 0a6.5 10 0 0 1 13 0a6.5 10 0 0 1 13 0a6.5 10 0 0 1 13 0'),
 crystal:line('M-50 0H-14M-14 -17V17M14 -17V17M14 0H50')+box(-7,-15,14,30,0),
 connector:line('M-50 0H-12M15 0H50M6 -9A9 9 0 0 1 6 9')+line('M-12 0H3',' stroke-width="5.5"'),

 // Sources and batteries
 dc:source(plus(-11,0,5)+minus(11,0,5)),
 battery:line('M-50 0H-12M-12 -21V21M-3 -12V12M6 -21V21M15 -12V12M15 0H50')+plus(-23,-14),
 cell:line('M-50 0H-12M-12 -21V21M-3 -12V12M-3 0H8M36 0H50')+box(8,-6,28,12,1)+plus(-23,-14),
 solarcell:line('M-50 0H-15M15 0H50')+box(-15,-22,30,44)+line('M-15 -7.5H15M-15 7.5H15M0 -22V22')+plus(-26,-13)+minus(26,-13),
 ac:source(wave('M-15 0C-11 -16 -4 -16 0 0S11 16 15 0')),
 pulse:source(wave('M-16 8H-8V-8H8V8H16')),
 pwl:source(wave('M-15 8L-7 -8H3L12 8')),
 funcgen:c=>source(wave(['M-15 0C-11 -16 -4 -16 0 0S11 16 15 0','M-14 8V-8H0V8H14V-8','M-15 8L-7 -8L7 8L15 -8','M-15 8L0 -8V8L15 -8V8'][c.waveform??0]||'M-15 0H15')),
 current:source(line('M-14 0H8')+head(-14,0,15,0,9)),
 isource:source(line('M-13 -7H8')+head(-13,-7,15,-7,8)+wave('M-11 9C-8 2 -3 2 0 9S8 16 11 9')),
 threephase:circle()+line('M-50 0H-24M50 -30H16V-18M50 0H24M50 30H16V18')+letter('3~',5,13)+text('N',-38,-5,8)+text('L1',38,-34,8)+text('L2',38,-4,8)+text('L3',38,26,8),
 mains:box(-34,-34,62,68,4)+line('M28 -20H50M28 0H50M28 20H50')+wave('M-26 0C-23 -10 -18 -10 -15 0S-7 10 -4 0')+text('L',19,-16,9)+text('N',19,4,9)+text('PE',16,24,9),
 ground:line('M0 -30V0M-20 0H20M-13 7H13M-6 14H6'),
 vcvs:commanded(diamond(volts)),vccs:commanded(diamond(amps)),ccvs:commanded(diamond(volts),true),cccs:commanded(diamond(amps),true),
 bsource:commanded(line('M50 -20H22V-14M50 20H22V14')+circle(14,22,0)+text('B',22,4.5,13,level)),
 vswitch:commanded(line('M50 -20H22V-11M50 20H22V11M22 -11L11 7')+dot(22,-11)+contact(22,11)),

 // Diodes and thyristors
 diode:rightDiode+line('M13 -17V17'),
 schottky:rightDiode+line('M6 -12V-17H13V17H20V12'),
 zener:rightDiode+line('M6 -20L13 -15V15L20 20'),
 led:rightDiode+line('M13 -17V17')+lightOut(-2,-19),
 photodiode:tint('M15 -15L-13 0L15 15Z')+line('M-50 0H-13M15 0H50M-13 -17V17')+lightIn(-4,-18),
 tvs:tint('M-24 -12L0 0L-24 12Z')+tint('M24 -12L0 0L24 12Z')+line('M-50 0H-24M24 0H50M-7 -19L0 -14V14L7 19'),
 diac:triangles,
 triac:triangles+line('M14 14L20 21V40'),
 scr:rightDiode+line('M13 -17V17M13 8L20 15V40'),
 rgbled:['R','G','B'].map((name,i)=>{const y=i*30-30;return line(`M-50 ${y}H-10M10 ${y}H32`)+tint(`M-10 ${y-9}V${y+9}L10 ${y}Z`)+line(`M10 ${y-9}V${y+9}`)+text(name,-31,y-5,9)+arrow(14,y-5,24,y-14,5);}).join('')+line('M32 -30V30M32 0H50'),
 dualdiode:c=>{const kind=c.arrangement??0;return line('M-50 -20H-18M-2 -20H25V20H-2M-18 20H-50M25 0H50')+seriesDiode(-10,-20,kind!==1)+seriesDiode(-10,20,kind===0);},
 // With both inputs on neighbouring sides four diodes would have to cross: the usual symbol says it better.
 bridge:tint('M-34 0L0 -34L34 0L0 34Z')+line('M-50 0H-34M34 0H50M0 -50V-34M0 34V50M-18 0H-8M8 0H18')+`<g data-bridge-output="3:1">${'<path d="M-8 -10L8 0L-8 10Z" fill="currentColor"/>'+line('M8 -10V10')}</g>`+[['0','~',-42,-6],['2','~',9,-39],['1','+',43,-5],['3','−',9,47]].map(([pin,mark,x,y])=>text(mark,x,y,13,` class="sign" data-bridge-mark="${pin}"`)).join(''),

 // Transistors
 npn:bipolar(true),pnp:bipolar(false),
 darlington:circle(30)+line('M-50 0H-22M-22 -4L-14 -11V-20H0M-22 4L-14 11H-8M-8 7L0 0V-50M-8 15L0 22V50')+thick('M-22 -9V9')+thick('M-8 1V21')+dot(0,-20,2)+head(-22,4,-14.4,10.6,5)+head(-8,15,-.4,21.6,6.5),
 npnbias:digital(true),pnpbias:digital(false),
 phototransistor:circle(27)+line('M-50 0H-24L-8 -10M8 -10L24 0H50')+thick('M-14 -10H14')+head(8,-10,22.5,-1,8)+arrow(-24,-46,-15,-29)+arrow(-9,-48,0,-31),
 igbt:circle(28)+line('M-50 0H-20M-20 -13V13M-12 -8L0 -18V-50M-12 8L0 18V50')+thick('M-12 -17V17')+head(-12,8,-.6,17.5,8.5),
 nmos:mosfet(false),pmos:mosfet(true),nmosdep:mosfet(false,true),
 jfet:junction(false),pjfet:junction(true),
 ujt:circle(27)+line('M-60 0H-22V-9L-4 1M2 -10H60M2 10H60')+thick('M2 -16V16')+head(-22,-9,.6,3.5,8)+text('E',-44,-5,8)+text('B2',45,-14,8)+text('B1',45,21,8),
 put:circle(28)+line('M-60 -10H-36V-34H0V-14M0 6V34H-36V10H-60M7 -14L15 -22H40V0H60')+tint('M-11 -14H11L0 6Z')+line('M-11 6H11')+text('A',-46,-15,8)+text('K',-46,21,8)+text('G',50,-5,8),
 triode:tube(line('M-50 0H-14M-8 0H-2M4 0H10')),
 pentode:tube(line('M-50 10H-14M-8 10H-2M4 10H10M50 -10H14M8 -10H2M-4 -10H-10')),
 tubediode:tube(''),
 tl431:line('M0 -50V-14M0 14V50M-50 0H-7M-15 -8V-14H15V-20')+tint('M-14 14H14L0 -14Z'),

 // Amplifiers
 opamp:amplifier,
 comparator:amplifier+wave('M-6 6H2V-6H10'),
 opampsupply:line('M0 -60V-21M0 60V21')+tint('M-36 -42L40 0L-36 42Z')+line('M-60 -20H-36M-60 20H-36M40 0H60')+plus(-25,-20)+minus(-25,20)+text('V+',12,-44,9)+text('V−',12,51,9),

 // Contacts
 switch:c=>line(`M-50 0H-20M20 0H50M-20 0L${c.value?'20 0':'17 -18'}`)+contact(-20,0)+contact(20,0),
 button:c=>push(!!c.value),
 dpdt:c=>{const on=Number(c.value)>=1;return dashed('M-2 -30V30')+[-30,30].map(y=>line(`M-50 ${y}H-20M20 ${y-10}H50M20 ${y+10}H50M-20 ${y}L17 ${on?y+9:y-9}`)+dot(-20,y)+contact(20,y-10)+contact(20,y+10)).join('');},
 // The knob, with its two contacts to the common one, and the button of its shaft.
 encoder:(c,reading)=>{const m=reading?.meta,turn=m?.clicks??c.value,down=!!c.pressed;return box(-34,-34,68,68,3)+line('M-50 -20H-34M-50 0H-34M-50 20H-34M50 -20H26V-9M50 20H26V9')+contact(26,-7)+contact(26,7)+line(down?'M21 -9V9M21 0H12':'M17 -9V9M17 0H12')+circle(14,-4,0)+`<g transform="rotate(${n(turn*18%360)} -4 0)">${line('M-4 -4V-11',' stroke-width="2.6"')}</g>`+text('A',-28,-22,8)+text('C',-28,3,8)+text('B',-28,29,8);},
 limitswitch:c=>{const pressed=c.value===1;return line(`M-50 0H-20M20 -20H50M20 20H50M0 -35V${pressed?6:-11}M-7 -35H7M-20 0L17 ${pressed?18:-18}`)+dot(-20,0)+contact(20,-20)+contact(20,20)+text('NC',39,-26,8)+text('NO',39,33,8);},
 dip:c=>box(-30,-35,60,70)+[-20,0,20].map((y,i)=>line(`M-50 ${y}H-15M18 ${y}H50M-15 ${y}L${c.value&1<<i?`13 ${y}`:`12 ${y-10}`}`)+dot(-15,y)+contact(15,y)).join(''),
 relay:(c,reading)=>box(-30,-76,60,100,3)+line('M-50 0H-10M10 0H50')+coil(0,0,20,30)+dashed(`M0 -15V${n(relayArm(0,relayContacts.relay[0],closedRelay(reading)))}`)+poles('relay',reading)+line('M-50 -60H-23V-45H-16M18.7 -60H50M18.7 -30H50')+text('COM',-40.5,-65.5,7.5)+text('NC',40.5,-65,8)+text('NO',40.5,-35,8)+text('A1',-40.5,-5,8)+text('A2',40.5,-5,8),
 relay2:(c,reading)=>box(-49,-46,98,92,3)+line('M-60 -30H-25V-8M-25 8V30H-60')+coil(-25,0,24,16)+line('M-60 -10H-43V-20H-28.5a3.5 3.5 0 0 1 7 0H4M-60 10H-43V20H-28.5a3.5 3.5 0 0 1 7 0H4M30.7 -30H60M30.7 -10H60M30.7 10H60M30.7 30H60')+dashed('M-13 0H16')+link('relay2',16,reading)+poles('relay2',reading)+text('A1',-37,-34,8)+text('A2',-37,41,8)+text('COM',-7,-25,7)+text('COM',-7,31,7)+text('NC',41,-34,8)+text('NO',41,-14,8)+text('NC',41,6,8)+text('NO',41,26,8),
 relaylatch:(c,reading)=>box(-49,-62,98,124,3)+line('M-60 -30H-44V-48H-28V-39M-28 -25V-10H-60M-60 10H-28V25M-28 39V48H-44V30H-60')+box(-41,-39,26,14,1)+box(-41,25,26,14,1)+letterAt('S',-28,-28.2,10)+letterAt('R',-28,35.8,10)+dashed('M-15 -32H-11V32H-15M-11 0H14')+link('relaylatch',14,reading)+poles('relaylatch',reading)+line('M60 -50H-5V-20H0M60 10H-5V40H0M28.7 -30H60M28.7 -10H60M28.7 30H60M28.7 50H60')+plus(-54,-36,2.6)+plus(-54,4,2.6)+text('COM',37,-54,7.5)+text('NC',39,-34,8)+text('NO',39,-14,8)+text('COM',37,6,7.5)+text('NC',39,26,8)+text('NO',39,46,8),
 contactor:(c,reading)=>{
  const closed=reading?.meta?.closed===true;
  return box(-44,-95,88,196,3)+dashed('M0 -70V94')+line('M-60 -80H-22M22 -80H60')+box(-22,-89,44,18)+text('KM',0,-77,9)+text('A1',-33,-84,8)+text('A2',33,-84,8)+[[-40,false,'1L1','2T1'],[-10,false,'3L2','4T2'],[20,false,'5L3','6T3'],[60,false,'13','14'],[90,true,'21','22']].map(([y,nc,left,right])=>{const on=nc?!closed:closed;return line(`M-60 ${y}H-17M19 ${y}H60M-17 ${y}L16 ${on?y:y-11}`)+dot(-17,y)+contact(17,y)+text(left,-32,y-4,8)+text(right,33,y-4,8);}).join('');
 },

 // Motors, sound and light
 motor:circle(25)+leads(25)+letter('M',6.5,19),
 motorac:circle(25)+leads(25)+text('M',0,5,18)+text('1~',0,17,9)+text('L',-42,-8,9)+text('N',42,-8,9),
 motor3ac:circle(29)+line('M-60 -20H-32L-25 -15M-60 20H-32L-25 15M29 0H60')+text('M',0,5,18)+text('3~',0,20,10)+text('U',-48,-27,9)+text('V',-48,33,9)+text('W',47,-8,9),
 solenoid:leads(27)+line('M0 -14V-25M-10 -25H10')+box(-27,-14,54,28)+line('M-19 8L-13 -8M-9 8L-3 -8M1 8L7 -8M11 8L17 -8'),
 actuator:leads(25)+box(-5,-29,10,15,1)+line('M-10 -29H10')+box(-25,-14,50,28,3)+letter('M',5.5,15)+arrow(20,-24,20,-35,5)+arrow(20,-28,20,-18,5),
 servo:box(-28,-30,56,60,3)+line('M-50 -20H-28M-50 20H-28M28 0H50M-22 0A22 22 0 0 1 22 0ZM0 -22V-17M-15.6 -15.6L-12 -12M15.6 -15.6L12 -12')+letter('M',22,13)+plus(-39,-28,3)+minus(-39,12,3)+text('PWM',40,-6,7),
 speaker:line('M-50 0H-20M17 0H50')+tint('M-20 -15H-5L17 -30V30L-5 15H-20Z')+line('M-5 -15V15'),
 buzzer:circle(22)+leads(22)+tint('M-6 -6H0L9 -13V13L0 6H-6Z')+plus(-13,-10,3),
 bulb:circle()+line('M-50 0H-14L-9 -9L-3 9L3 -9L9 9L14 0H50'),
 lamp:circle()+leads(24)+line('M-17 -17L17 17M-17 17L17 -17'),

 // Isolation and transformers. The dots mark the ends that go up together.
 transformer:line('M-50 -30H-22M-50 30H-22M50 -30H22M50 30H22M-4 -35V35M4 -35V35')+winding(-22,-30,4,1)+winding(22,-30,4,-1)+dot(-29,-23)+dot(29,-23),
 transformer2:line('M-50 -40H-20M-50 40H-20M50 -40H20M50 -10H20M50 10H20M50 40H20M-3 -42V42M3 -42V42')+winding(-20,-40,4,1)+winding(20,-40,2,-1)+winding(20,10,2,-1)+dot(-27,-33)+dot(27,-33)+dot(27,17),
 optocoupler:box(-34,-34,68,68)+line('M-50 -20H-20V-13M-20 3V20H-50M50 -20H26V-12L14 -5M50 20H26V12L14 5')+tint('M-28 -13H-12L-20 3Z')+line('M-28 3H-12')+thick('M14 -12V12')+`<g data-optical-isolation>${arrow(-9,-9,5,-9,5)+arrow(-9,1,5,1,5)}</g>`+head(14,5,25.2,11.5,7,' data-emitter-arrow')+text('A',-42,-24,8)+text('K',-42,31,8)+text('C',42,-24,8)+text('E',42,31,8),
 optoac:box(-40,-32,80,64)+line('M-60 -10H-34V-20H-14M-60 10H-34V20H-14M-28 -20V20M-13 -20V20M60 -10H30V-16L18 -6M60 10H30V16L18 6')+down(-28,0,6)+up(-13,0,6)+thick('M18 -13V13')+arrow(-3,-6,11,-6,5)+arrow(-3,4,11,4,5)+head(18,6,29.2,15.3,7)+text('C',52,-15,8)+text('E',52,21,8),
 ssr:isolated+line('M50 -20H18V-11M18 11V20H50M18 11L9 -8')+contact(18,-11)+dot(18,11),
 optotriac:isolated+line('M50 -20H18V-10M18 10V20H50M7 -10H29M7 10H29')+tint('M7 -10H18L12.5 10Z')+tint('M18 10H29L23.5 -10Z'),

 // Regulators and instruments
 regulator:c=>threeLegs(standard(c.value,'78')),regulatorneg:c=>threeLegs(standard(c.value,'79')),
 voltmeter:source(letter('V',5.5,15)),ammeter:source(letter('A',5.5,15)),ohmmeter:source(letter('Ω',5.5,15)),
 wattmeter:circle()+line('M-50 -20H-13.3M-50 20H-13.3M50 -20H13.3M50 20H13.3')+letter('W',5.5,15)+text('I',-38,4,10)+text('V',38,4,10),
 probe:line('M0 -30V-8')+circle(8),lcd1602:lcdShape,lcdi2c:lcdShape,oled:oledShape,
 emi:line('M0 50V-6')+dot(0,-6,3.4)+[11,20,29].map(r=>{const k=n(r*Math.SQRT1_2),a=n(-6-k),b=n(-6+k);return line(`M${k} ${a}A${r} ${r} 0 0 1 ${k} ${b}M${-k} ${a}A${r} ${r} 0 0 0 ${-k} ${b}`);}).join(''),
 logic:c=>line('M-50 0H-23M23 0H50')+box(-23,-17,46,34,3)+letter(c.value?'1':'0',5,14),
};
for(const type of Object.keys(gateKinds)){
 const kind=gateKinds[type];
 shapes[type]=line(kind==='buffer'?'M-50 0H-25':kind==='and'?'M-50 -20H-25M-50 20H-25':kind==='xor'?'M-50 -20H-29M-50 20H-29':'M-50 -20H-21M-50 20H-21')+gateBody(type);
}
// Types that share a drawing.
shapes.clock=shapes.pulse;
