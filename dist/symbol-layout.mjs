import {extraPins,chipTypes} from './pin-layouts.mjs';
import {knownLabels} from './known-components.mjs';
import {industrialLabels} from './industrial-devices.mjs';
import {ledStripLayout} from './led-strip-layout.mjs';
import {proLabels} from './pro-devices.mjs';
import {supplyLabels} from './supply-devices.mjs';
import {logicLabels} from './logic-devices.mjs';
import {arrayLabels} from './array-devices.mjs';
import {powerLabels} from './power-devices.mjs';
import {coupledLabels} from './coupled-devices.mjs';
import {controllerLabels} from './converter-control.mjs';
import {busLabels} from './bus-devices.mjs';
import {boardSpecs} from './mcu-board.mjs';

const chipNames={arduino:'UNO',esp32:'ESP32',dff:'D FF',counter:'CTR',mux:'MUX',display:'7 SEG','555':'NE555',seven:'BCD · 7 SEG',adc:'ADC',dac:'DAC'};
const pinFont=9;
// Pin positions belong to saved circuits. Only the body and label geometry may
// change; increasing the body width leaves all historical terminals in place.
export function chipLayout(type){
 if(!chipTypes.includes(type))return null;
 const rows=extraPins[type],adjustable=type==='lm317',ys=rows.map(p=>p.y),low=Math.min(...ys),high=Math.max(...ys),height=Math.max(60,high-low+28),middle=(low+high)/2;
 const body={x:-48,y:adjustable?-32:middle-height/2,w:96,h:adjustable?64:height};
 const labels=rows.map((p,index)=>({index,name:p.name,x:p.x===0?0:p.x<0?-42:42,y:p.x===0?body.y+body.h-9:p.y+3,fontSize:pinFont,anchor:p.x===0?'middle':p.x<0?'start':'end'}));
 const leads=rows.map((p,index)=>({index,d:p.x===0?`M${p.x} ${p.y}V${body.y+body.h}`:`M${p.x} ${p.y}H${p.x<0?body.x:body.x+body.w}`}));
 return {body,labels,leads,title:{text:chipNames[type]||knownLabels[type]||industrialLabels[type]||proLabels[type]||supplyLabels[type]||arrayLabels[type]||powerLabels[type]||coupledLabels[type]||controllerLabels[type]||busLabels[type]||logicLabels[type]||boardSpecs[type]?.label||type.toUpperCase(),x:0,y:body.y-8,fontSize:10}};
}

// Every character takes 0.6 em, with any of the fixed-width fonts. Combining overbars do not advance.
// The browser measures actual glyph bounds during visual QA as well.
export function pinLabelBox(label){
 const glyphs=Array.from(label.name).filter(c=>!/[\u0300-\u036f]/u.test(c)).length,width=glyphs*label.fontSize*.6;
 return {x:label.x-(label.anchor==='end'?width:label.anchor==='middle'?width/2:0),y:label.y-label.fontSize,w:width,h:label.fontSize+2};
}

// An upper estimate of the width of a text of 11 px.
export const textWidth=text=>Array.from(text).reduce((width,char)=>width+(/[WM@%—]/u.test(char)?11:/[ilI1 .·,:;'’]/u.test(char)?4:/[A-Z]/u.test(char)?8:7),0);
// The flag with the name of a net: as wide as the name, and level however it is turned. Seen from afar it
// grows with the other labels; on its side it cannot, since the pins of the chips are 20 units apart.
export function netFlag(c,scale=1){
 const turned=(c.rotation||0)%180!==0,s=Math.max(1,Math.min(scale,turned?1.1:1.9)),name=String(c.net||'').slice(0,16),size=12*s,width=Math.max(26*s,textWidth(name)*size/11+9*s),height=size+7*s;
 return {name,size,x:-(turned?height:width)/2,y:8-(turned?width:height),w:turned?height:width,h:turned?width:height};
}

export function symbolBounds(c,scale=1){
 if(c.art){const [x,y,w,h]=c.art.box;return {x,y,w,h};}
 const strip=ledStripLayout(c);if(strip)return strip.bounds;
 const layout=chipLayout(c.type);
 if(layout){const {body,title}=layout,ps=extraPins[c.type];return {x:Math.min(body.x-2,...ps.map(p=>p.x-6)),y:Math.min(body.y-2,title.y-title.fontSize-3,...ps.map(p=>p.y-6)),w:Math.max(body.x+body.w+2,...ps.map(p=>p.x+6))-Math.min(body.x-2,...ps.map(p=>p.x-6)),h:Math.max(body.y+body.h+2,...ps.map(p=>p.y+6))-Math.min(body.y-2,title.y-title.fontSize-3,...ps.map(p=>p.y-6))};}
 // Covers drawn strokes, terminal handles and inscriptions of non-chip symbols.
 // Rotation is applied later by componentBounds(), using all four corners.
 let box={x:-56,y:-37,w:112,h:74};
 if(c.type==='ground')box={x:-22,y:-36,w:44,h:52};
 else if(c.type==='probe')box={x:-10,y:-36,w:20,h:46};
 else if(c.type==='netlabel'){const flag=netFlag(c,scale);box={x:flag.x-3,y:flag.y-3,w:flag.w+6,h:39-flag.y};}
 else if(c.type==='note'){const rows=String(c.text||'').split(/\s*\|\s*/),size=c.fontSize||13,line=c.fontSize?size*1.2:17,width=Math.max(60,...rows.map(r=>r.length*size*.55));box={x:(c.align==='r'?-width:c.align==='c'?-width/2:0)-6,y:-size-3,w:width+12,h:rows.length*line+10};}
 else if(['npn','pnp','nmos','pmos','jfet','pjfet','bridge','igbt','darlington','tl431','npnbias','pnpbias','nmosdep','triode','pentode','tubediode','dpdt','transformer2'].includes(c.type))box={x:-56,y:-56,w:112,h:112};
 else if(c.type==='relay')box={x:-56,y:-66,w:112,h:103};
 else if(c.type==='contactor')box={x:-68,y:-100,w:136,h:207};
 else if(c.type==='motor3ac')box={x:-66,y:-40,w:132,h:80};
 else if(c.type==='limitswitch')box={x:-56,y:-42,w:112,h:84};
 else if(['regulator','regulatorneg','scr','triac'].includes(c.type))box={x:-56,y:-37,w:112,h:c.type.startsWith('regulator')?93:83};
 else if(c.type==='opampsupply')box={x:-66,y:-66,w:132,h:132};
 else if(c.type==='pot')box={x:-56,y:-37,w:112,h:83};
 else if(c.type==='ldr')box={x:-56,y:-44,w:112,h:81};
 else if(['opamp','comparator'].includes(c.type))box={x:-56,y:-42,w:112,h:84};
 else if(c.type==='threephase')box={x:-56,y:-42,w:112,h:79};
 else if(c.type==='rgbled')box={x:-56,y:-46,w:112,h:87};
 else if(c.type==='phototransistor')box={x:-56,y:-50,w:112,h:87};
 else if(['ujt','put','optoac'].includes(c.type))box={x:-66,y:-38,w:132,h:76};
 return box;
}
