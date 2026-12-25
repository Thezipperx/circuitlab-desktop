// Character displays with the HD44780 controller, the ones of almost every Arduino kit: with their parallel
// bus, or with the I2C board that is soldered behind them. The program talks to them bit by bit.
const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false,options=null)=>({label,value,unit,min,max,integer,...(options?{options}:{})});
const look={size:field('Tamaño',0,'',0,1,true,['16 × 2','20 × 4']),color:field('Color',0,'',0,1,true,['Verde, letras oscuras','Azul, letras claras'])};
export const lcdDefinitions={
 lcd1602:{summary:'Pantalla de caracteres con controlador HD44780 (LCD 1602 o 2004) y bus paralelo de 4 u 8 bits. Lee los datos cuando E baja. V0 regula el contraste: a masa se ve bien. RW va a masa: no contesta lecturas. A y K alimentan la luz de fondo, con su resistencia incluida.',fields:{...look,quiescentCurrent:field('Consumo sin luz',.001,'A',0)}},
 lcdi2c:{summary:'La misma pantalla de caracteres con la plaqueta PCF8574 para I2C ya soldada: solo cuatro cables. Incluye resistencias de 4,7 kΩ en SDA y SCL y el preset de contraste ya ajustado.',fields:{address:field('Dirección I2C',0,'',0,1,true,['0x27 (PCF8574)','0x3F (PCF8574A)']),...look,quiescentCurrent:field('Consumo sin luz',.002,'A',0)}},
};
const side=(x,names)=>names.map((name,i)=>({x,y:(i-(names.length-1)/2)*20,name}));
export const lcdPins={
 lcd1602:[...side(-200,['VSS','VDD','V0','RS','RW','E','A','K']),...side(200,['D0','D1','D2','D3','D4','D5','D6','D7'])],
 lcdi2c:side(-200,['GND','VCC','SDA','SCL']),
};
const spec=(type,name)=>({type,name,category:'Digitales',value:5,unit:'V nominal',prefix:'LCD',symbol:type,model:'dynamic'});
export const lcdCatalog=[spec('lcd1602','Pantalla LCD 16×2 (HD44780)'),spec('lcdi2c','Pantalla LCD 16×2 por I2C')];

// ---- The controller ------------------------------------------------------------------------------------
const blank=()=>Array(80).fill(32);
/** The controller as it wakes up: one line, eight wires and nothing to show yet. */
export const wakeLcd=()=>({ready:0,eight:1,half:null,lines:1,on:0,cursor:0,blink:0,step:1,slide:0,at:0,glyph:null,offset:0,text:blank(),dots:Array(64).fill(0)});
// With two lines the addresses jump from 0x27 to 0x40 and from 0x67 to 0.
const cell=(l,at)=>l.lines===1?at%80:(at&64?40:0)+(at&63)%40;
const advance=(l,by)=>{const k=(cell(l,l.at)+by+80)%80;return l.lines===1||k<40?k:k+24;};
function receive(l,rs,byte){
 if(rs){
  if(l.glyph!==null){const dots=l.dots.slice();dots[l.glyph]=byte&31;return {...l,dots,glyph:(l.glyph+l.step)&63};}
  const text=l.text.slice();text[cell(l,l.at)]=byte;return {...l,text,at:advance(l,l.step),offset:l.offset+(l.slide?l.step:0)};
 }
 if(byte&128)return {...l,at:byte&127,glyph:null};
 if(byte&64)return {...l,glyph:byte&63};
 if(byte&32)return {...l,ready:1,eight:byte&16?1:0,lines:byte&8?2:1,half:null};
 if(byte&16)return byte&8?{...l,offset:l.offset+(byte&4?-1:1)}:{...l,at:advance(l,byte&4?1:-1)};
 if(byte&8)return {...l,on:byte>>2&1,cursor:byte>>1&1,blink:byte&1};
 if(byte&4)return {...l,step:byte&2?1:-1,slide:byte&1};
 if(byte&2)return {...l,at:0,offset:0,glyph:null};
 return byte&1?{...l,text:blank(),at:0,offset:0,step:1,glyph:null}:l;
}
/** What the falling edge of E does with the eight wires of the bus; with four, a byte takes two edges. */
export function clockLcd(l,rs,bus){
 if(l.eight)return receive(l,rs,bus);
 return l.half===null?{...l,half:bus>>4}:receive({...l,half:null},rs,l.half*16+(bus>>4));
}
export const lcdSize=c=>c.size?{columns:20,rows:4}:{columns:16,rows:2};
/** The codes that are seen, row by row, and where the cursor is. */
export function lcdView(l,c){
 const {columns,rows}=lcdSize(c),wrap=k=>((k%40)+40)%40,start=r=>(r>1?columns:0),shown=[];let cursor=null;
 for(let r=0;r<rows;r++)shown.push(Array.from({length:columns},(_,k)=>!l.ready?r%2?32:255:!l.on||l.lines===1&&r%2?32:l.text[(r%2)*40+wrap(k+start(r)+l.offset)]));
 if(l.ready&&l.on&&(l.cursor||l.blink)){const at=cell(l,l.at);for(let r=0;r<rows;r++)for(let k=0;k<columns;k++)if((r%2)*40+wrap(k+start(r)+l.offset)===at)cursor={row:r,column:k};}
 return {rows:shown,cursor};
}
const special={0x5c:'¥',0x7e:'→',0x7f:'←',0xdf:'°',0xe4:'µ',0xf4:'Ω',0xff:'█',0xe1:'ä',0xef:'ö',0xf5:'ü',0xf7:'π',0xfd:'÷'};
export const lcdText=rows=>rows.map(row=>row.map(code=>special[code]||(code>=32&&code<127?String.fromCharCode(code):code<16?'▪':'?')).join(''));

// ---- The parts, for the family of the buses ------------------------------------------------------------
const bit=(line,from)=>{let v=0;for(let k=0;k<8;k++)if(line.now(from+k))v+=2**k;return v;};
const meta=(s,c)=>{const l=s.lcd||wakeLcd(),view=lcdView(l,c);return {screen:view.rows,dots:l.dots,cursor:view.cursor,underline:!!l.cursor,blinking:!!l.blink,contrast:s.contrast??1,light:s.light??0,lines:lcdText(view.rows)};};
const near=v=>Math.round(Math.max(0,Math.min(1,v))*20)/20;
export const lcdParts=(i2cSlave,pull)=>({
 lcd1602:{analog:true,rails:[1,0],lines:[3,4,5,8,9,10,11,12,13,14,15],
  step(c,s,line,at){
   s.lcd??=wakeLcd();s.contrast=near((at(1)-at(2)-2)/1.5);s.light=near((at(6)-at(7)-2.6)/1.8);
   if(line.fall(5)&&!line.now(4))s.lcd=clockLcd(s.lcd,line.now(3),bit(line,8));
  },
  drive(d){d.diode(6,7,3,100);d.resistor(2,0,5e4);},meta},
 lcdi2c:{rails:[1,0],lines:[2,3],
  step(c,s,line){
   s.lcd??=wakeLcd();
   i2cSlave(s,line,2,3,{match:a=>a===(c.address?63:39),read:()=>s.port??255,write(byte){
    // P0 is RS, P1 RW, P2 E, P3 the light, and the four high ones the data.
    if((s.port??0)&4&&!(byte&4)&&!(byte&2))s.lcd=clockLcd(s.lcd,s.port&1,s.port&240);s.port=byte;s.light=byte&8?1:0;}});
  },
  drive(d,c,s){pull(2,0)(d,c,s);d.resistor(2,1,4700);d.resistor(3,1,4700);if(s.light)d.consume(1,0,.02);},meta},
});

// ---- The drawing ---------------------------------------------------------------------------------------
// Five columns for each character from 0x20 on, with the top dot in the lowest bit.
const FONT='000000000000005f00000007000700147f147f14242a7f2a12231308646236495522500005030000001c2241000041221c0014083e081408083e080800503000000808080808006060000020100804023e5149453e00427f400042615149462141454b311814127f1027454545393c4a49493001710905033649494936064949291e003636000000563600000814224100141414141400412214080201510906324979413e7e1111117e7f494949363e414141227f4141221c7f494949417f090909013e4149497a7f0808087f00417f41002040413f017f081422417f404040407f020c027f7f0408107f3e4141413e7f090909063e4151215e7f09192946464949493101017f01013f4040403f1f2040201f3f4038403f63140814630708700807615149454300'+'7f414100'+'1512f81215'+'0041417f00'+'0402010204'+'4040404040'+'0001020400'+'2054545478'+'7f48444438'+'3844444420'+'384444487f'+'3854545418'+'087e090102'+'0c5252523e'+'7f08040478'+'00447d4000'+'2040443d00'+'7f10284400'+'00417f4000'+'7c04180478'+'7c08040478'+'3844444438'+'7c14141408'+'081414187c'+'7c08040408'+'4854545420'+'043f444020'+'3c4040207c'+'1c2040201c'+'3c4030403c'+'4428102844'+'0c5050503c'+'4464544c44'+'0008364100'+'00007f0000'+'0041360800'+'08082a1c08'+'081c2a0808';
const extra={0xdf:[0,7,5,7,0],0xe4:[124,32,32,16,60],0xf4:[92,98,2,98,92],0xff:[255,255,255,255,255],0xe1:[33,84,84,84,121],0xef:[56,69,68,69,56],0xf5:[61,64,64,33,124],0xf7:[68,60,4,124,68],0xfd:[8,8,42,8,8]};
/** The dots of a character: five columns, top dot first. The first sixteen codes are those of the program. */
export function glyphOf(code,dots=[]){
 if(code<16){const from=(code&7)*8;return Array.from({length:5},(_,x)=>Array.from({length:8},(_,y)=>(dots[from+y]||0)>>4-x&1?2**y:0).reduce((a,b)=>a+b,0));}
 if(extra[code])return extra[code];const k=(code-32)*10;
 return code>=32&&code<128?Array.from({length:5},(_,x)=>parseInt(FONT.slice(k+2*x,k+2*x+2),16)):[0,0,0,0,0];
}
const frames={lcd1602:{body:[-180,-84,360,168],glass:[-138,-54,276,108],left:-174,right:174},lcdi2c:{body:[-180,-64,360,128],glass:[-132,-50,298,100],left:-174}};
const f=v=>+v.toFixed(2),rect=([x,y,w,h],more='')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" ${more}/>`;
function cells(c){
 const {columns,rows}=lcdSize(c),[x,y,w,h]=frames[c.type].glass,wide=(w-14)/columns,dot=wide/6,tall=Math.min(dot*1.18,(h-10)/rows/9),high=tall*9.4,top=y+(h-rows*high+tall*1.4)/2;
 return {columns,rows,dot,tall,x:k=>x+7+k*wide+dot/2,y:r=>top+r*high};
}
/** The module without its text: board, glass and names of the terminals. */
export function lcdShape(c){
 const {body,glass}=frames[c.type],size=lcdSize(c),names=lcdPins[c.type].map(p=>{const left=p.x<0;return `<path d="M${p.x} ${p.y}H${left?body[0]:body[0]+body[2]}"/><text class="pin-name" x="${left?-174:174}" y="${p.y+3}" text-anchor="${left?'start':'end'}" stroke="none" fill="currentColor" font-size="9">${p.name}</text>`;}).join('');
 return rect(body,'rx="5" class="sym-tint"')+names+rect(glass,'rx="3"')+`<text x="${glass[0]+glass[2]/2}" y="5" text-anchor="middle" stroke="none" fill="currentColor" font-size="13" opacity=".8">LCD ${size.columns} × ${size.rows}</text>`;
}
const pictures=new Map();
/** The glass with what the program wrote. */
export function lcdPicture(c,m,time=0){
 if(!m?.screen)return '';const blink=m.blinking&&Math.floor(time/.4)%2===0,key=JSON.stringify([c.type,c.size,c.color,m.screen,m.dots,m.cursor,m.underline,blink,m.contrast,m.light,m.powered]);let out=pictures.get(key);if(out)return out;
 const g=cells(c),blue=!!c.color,glass=frames[c.type].glass,back=blue?(m.light>.1?'#2b62e0':'#27407c'):m.light>.1?'#b7d334':'#8f9f70',ink=blue?(m.light>.1?'#f3f7ff':'#7f93c2'):'#18240f';let boxes='',dots='';
 if(m.powered!==false)for(let r=0;r<g.rows;r++)for(let k=0;k<g.columns;k++){
  const x=g.x(k),y=g.y(r);boxes+=`M${f(x)} ${f(y)}h${f(5*g.dot)}v${f(8*g.tall)}h${f(-5*g.dot)}z`;
  const here=m.cursor?.row===r&&m.cursor.column===k,glyph=here&&blink?extra[0xff]:glyphOf(m.screen[r][k],m.dots);
  for(let i=0;i<5;i++){const column=glyph[i]|(here&&m.underline?128:0);for(let j=0;j<8;j++)if(column>>j&1)dots+=`M${f(x+i*g.dot)} ${f(y+(j+.5)*g.tall)}h${f(g.dot*.88)}`;}
 }
 out=`<g class="lcd-glass" pointer-events="none">${rect(glass,`rx="3" fill="${back}" stroke="currentColor" stroke-width="1.8"`)}<path d="${boxes}" fill="${ink}" stroke="none" opacity="${blue?.1:.07}"/><path d="${dots}" fill="none" stroke="${ink}" stroke-width="${f(g.tall*.88)}" stroke-linecap="butt" opacity="${f(m.contrast)}"/></g>`;
 if(pictures.size>60)pictures.clear();pictures.set(key,out);return out;
}
