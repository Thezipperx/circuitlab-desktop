// The small graphic display of almost every kit: 128 × 64 or 128 × 32 dots, white or blue, with its SSD1306 controller
// on the I2C bus. The program sends it commands and bytes of eight dots, as to the real one.
const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false,options=null)=>({label,value,unit,min,max,integer,...(options?{options}:{})});
export const oledDefinitions={
 oled:{summary:'Pantalla OLED gráfica de 0,96″ con controlador SSD1306 por I2C. Entiende sus comandos: modos de direccionamiento, ventanas de columnas y páginas, espejado, desplazamiento de la línea inicial, inversión y contraste. Como en el módulo real, no se ve nada hasta activar la bomba de carga (0x8D, 0x14) y encenderla (0xAF). Sin el desplazamiento automático.',fields:{size:field('Tamaño',0,'',0,1,true,['128 × 64','128 × 32']),address:field('Dirección I2C',0,'',0,1,true,['0x3C','0x3D']),screenColor:field('Color',0,'',0,2,true,['Blanco','Azul','Amarillo y azul']),pullUp:field('Resistencias a VCC en SDA y SCL (0 = no tiene)',4700,'Ω',0),quiescentCurrent:field('Consumo con la pantalla negra',.0015,'A',0)}},
};
export const oledPins={oled:['GND','VCC','SCL','SDA'].map((name,i)=>({x:-130,y:i*20-30,name}))};
export const oledCatalog=[{type:'oled',name:'Pantalla OLED 128×64 (SSD1306)',category:'Digitales',value:3.3,unit:'V nominal',prefix:'OLED',symbol:'oled',model:'dynamic'}];

// ---- The controller ------------------------------------------------------------------------------------
const WIDE=128,PAGES=8,EMPTY='\0'.repeat(WIDE*PAGES);
/** The controller after a reset. The memory is a text, one character for each byte: it is not copied while nobody writes on it. */
export const wakeOled=()=>({ram:EMPTY,on:0,pump:0,contrast:127,invert:0,all:0,flipX:0,flipY:0,start:0,shift:0,rows:64,mode:2,column:0,page:0,left:0,right:WIDE-1,top:0,bottom:PAGES-1,command:null,args:[]});
// How many bytes follow each command that has them.
const following=code=>({0x20:1,0x21:2,0x22:2,0x26:6,0x27:6,0x29:5,0x2a:5,0x81:1,0x8d:1,0xa3:2,0xa8:1,0xd3:1,0xd5:1,0xd9:1,0xda:1,0xdb:1})[code]||0;
/** One byte of command. */
export function commandOled(o,byte){
 if(o.command===null){
  if(following(byte))return {...o,command:byte,args:[]};
  if(byte<0x10)return {...o,column:o.column&0x70|byte};
  if(byte<0x20)return {...o,column:o.column&15|(byte&7)<<4};
  if(byte>=0x40&&byte<0x80)return {...o,start:byte&63};
  if(byte>=0xb0&&byte<0xb8)return {...o,page:byte&7};
  switch(byte){case 0xa0:case 0xa1:return {...o,flipX:byte&1};case 0xa4:case 0xa5:return {...o,all:byte&1};case 0xa6:case 0xa7:return {...o,invert:byte&1};case 0xae:case 0xaf:return {...o,on:byte&1};}
  return (byte&0xf0)===0xc0?{...o,flipY:byte>>3&1}:o;
 }
 const args=[...o.args,byte],{command}=o;if(args.length<following(command))return {...o,args};
 const [a,b]=args,done={...o,command:null,args:[]};
 switch(command){
  case 0x20:return {...done,mode:a&3};
  case 0x21:return {...done,left:a&127,right:b&127,column:a&127};
  case 0x22:return {...done,top:a&7,bottom:b&7,page:a&7};
  case 0x81:return {...done,contrast:a};
  case 0x8d:return {...done,pump:a>>2&1};
  case 0xa8:return {...done,rows:Math.max(16,(a&63)+1)};
  case 0xd3:return {...done,shift:a&63};
 }
 return done;
}
/** One byte of dots, with the top one in the lowest bit, and the step to the next place. */
export function drawOled(o,byte){
 // The mirror is applied as the bytes arrive: what was already written stays where it is.
 const at=o.page*WIDE+(o.flipX?WIDE-1-o.column:o.column),ram=o.ram.charCodeAt(at)===byte?o.ram:o.ram.slice(0,at)+String.fromCharCode(byte)+o.ram.slice(at+1);let {column,page}=o;
 if(o.mode===1){if(page===o.bottom){page=o.top;column=column===o.right?o.left:column+1&127;}else page=page+1&7;}
 else if(o.mode===0){if(column===o.right){column=o.left;page=page===o.bottom?o.top:page+1&7;}else column=column+1&127;}
 else column=column+1&127;
 return {...o,ram,column,page};
}
export const oledRows=c=>c.size?32:64;
/** What is seen: a function that says whether a dot is lit. The glass is mounted for the usual mirrors, 0xA1 and 0xC8. */
export function oledView(o,c){
 const rows=Math.min(oledRows(c),o.rows);if(!o.on||!o.pump)return ()=>false;
 return (x,y)=>{if(y>=rows)return false;if(o.all)return true;const row=((o.flipY?y:rows-1-y)+o.start+o.shift)&63;return !!(o.ram.charCodeAt((row>>3)*WIDE+WIDE-1-x)>>(row&7)&1)!==!!o.invert;};
}
let counted=null; // the last memory whose dots were counted, by rows
/** How much of the glass is lit: only the rows that it shows count. */
const litShare=(o,c)=>{
 if(!o.on||!o.pump)return 0;const rows=Math.min(oledRows(c),o.rows),share=rows/oledRows(c);if(o.all)return share;
 if(counted?.ram!==o.ram){const each=new Uint16Array(64);for(let i=0;i<o.ram.length;i++)for(let b=o.ram.charCodeAt(i),k=0;b;b>>=1,k++)each[(i/WIDE|0)*8+k]+=b&1;counted={ram:o.ram,each};}
 let n=0;for(let y=0;y<rows;y++)n+=counted.each[(y+o.start+o.shift)&63];return (o.invert?rows*WIDE-n:n)/(WIDE*oledRows(c));
};

// ---- The part, for the family of the buses -------------------------------------------------------------
export const oledParts=(i2cSlave,pull)=>({
 oled:{rails:[1,0],lines:[2,3],
  step(c,s,line){
   s.oled??=wakeOled();
   i2cSlave(s,line,3,2,{match:a=>a===(c.address?61:60),begin(rw){if(!rw)s.control=null;},read:()=>s.oled.on?0:64,
    // A control byte says whether commands or dots follow it: one alone, with Co, or all until the end.
    write(byte){if(s.control===null||s.control===undefined){s.control=byte;return;}s.oled=s.control&64?drawOled(s.oled,byte):commandOled(s.oled,byte);if(s.control&128)s.control=null;}});
  },
  always(d,c){if(c.pullUp>0){d.resistor(3,1,c.pullUp);d.resistor(2,1,c.pullUp);}},
  drive(d,c,s){pull(3,0)(d,c,s);if(s.oled){const share=litShare(s.oled,c);if(share)d.consume(1,0,share*(.004+.018*s.oled.contrast/255));}},
  meta(s,c){const o=s.oled||wakeOled();return {oled:o,lit:litShare(o,c)};}},
});

// ---- The drawing ---------------------------------------------------------------------------------------
const BODY=[-100,-56,208,112],DOT=1.25,f=v=>+v.toFixed(2);
const glassOf=c=>{const h=oledRows(c)*DOT;return [-60,-h/2-3,WIDE*DOT+6,h+6];};
const rect=([x,y,w,h],more='')=>`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" ${more}/>`;
/** The module without its picture. */
export function oledShape(c){
 return rect(BODY,'rx="5" class="sym-tint"')+oledPins.oled.map(p=>`<path d="M${p.x} ${p.y}H${BODY[0]}"/><text class="pin-name" x="-95" y="${p.y+3}" text-anchor="start" stroke="none" fill="currentColor" font-size="9">${p.name}</text>`).join('')+rect(glassOf(c),'rx="3"')+`<text x="23" y="5" text-anchor="middle" stroke="none" fill="currentColor" font-size="13" opacity=".8">OLED 128 × ${oledRows(c)}</text>`;
}
const pictures=new Map(),inks=['#f4f8ff','#5fc6ff','#5fc6ff'];
/** The glass with what the program drew. */
export function oledPicture(c,m){
 const o=m.oled,key=[c.size,c.screenColor,m.powered,o.on,o.pump,o.contrast,o.invert,o.all,o.flipY,o.start,o.shift,o.rows,o.ram].join();let out=pictures.get(key);if(out)return out;
 const glass=glassOf(c),lit=m.powered===false?()=>false:oledView(o,c),left=glass[0]+3,top=glass[1]+3;let upper='',lower='';
 for(let y=0;y<oledRows(c);y++)for(let x=0;x<WIDE;x++){if(!lit(x,y))continue;const from=x;while(x+1<WIDE&&lit(x+1,y))x++;const run=`M${f(left+from*DOT)} ${f(top+(y+.5)*DOT)}h${f((x-from+1)*DOT)}`;if(c.screenColor===2&&y<16)upper+=run;else lower+=run;}
 // The eye sees little difference between contrasts.
 const ink=(d,color)=>d?`<path d="${d}" fill="none" stroke="${color}" stroke-width="${DOT}" stroke-linecap="butt" opacity="${f(.55+.45*o.contrast/255)}"/>`:'';
 out=`<g class="lcd-glass" pointer-events="none">${rect(glass,'rx="3" fill="#07090d" stroke="currentColor" stroke-width="1.8"')}${ink(upper,'#ffd84a')}${ink(lower,inks[c.screenColor]||inks[0])}</g>`;
 if(pictures.size>40)pictures.clear();pictures.set(key,out);return out;
}
/** The picture inside the box of a symbol that came with its own drawing, level whatever the turn of the part. */
export function oledOnArt(c,m){
 const boxes=c.art.shapes.filter(s=>/^[ML\d\s.,Z-]+$/.test(s.d||'')).map(({d})=>{const n=(d.match(/-?[\d.]+/g)||[]).map(Number),xs=n.filter((_,i)=>!(i%2)),ys=n.filter((_,i)=>i%2);return [Math.min(...xs),Math.min(...ys),Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys)];}).sort((a,b)=>b[2]*b[3]-a[2]*a[3]);
 const box=boxes[0];if(!box||!(box[2]*box[3]>0))return '';
 const [gx,gy,gw,gh]=glassOf(c),turn=c.rotation||0,[w,h]=turn%180?[box[3],box[2]]:[box[2],box[3]],scale=Math.min((w-6)/gw,(h-6)/gh);if(scale<=0)return '';
 return `<g transform="translate(${f(box[0]+box[2]/2)} ${f(box[1]+box[3]/2)})${c.mirror?' scale(-1 1)':''} rotate(${-turn}) scale(${scale.toFixed(4)}) translate(${f(-gx-gw/2)} ${f(-gy-gh/2)})">${oledPicture(c,m)}</g>`;
}
/** The glass alone, to be looked at from near. */
export function oledClose(c,m){const [x,y,w,h]=glassOf(c);return `<svg class="reading-picture" viewBox="${f(x-1)} ${f(y-1)} ${f(w+2)} ${f(h+2)}" role="img" aria-label="Lo que muestra ${String(c.ref).replace(/[&<>"]/g,'')}">${oledPicture(c,m)}</svg>`;}
