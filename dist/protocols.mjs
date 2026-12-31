// What a serial bus says, read from its waves: UART, I²C and SPI. It works on the samples of any capture, as the decoder of an
// oscilloscope does, and knows nothing about the circuit: what the wave does not say is not made up.
export const PROTOCOLS={uart:'UART (serie)',i2c:'I²C',spi:'SPI'};
export const BAUDS=[300,600,1200,2400,4800,9600,14400,19200,28800,31250,38400,57600,74880,115200,230400,250000,460800,500000,921600,1e6,2e6];
/** The settings that a decoder has when nobody says anything. */
export const DECODER={protocol:'',threshold:'auto',format:'hex',lines:{},baud:'auto',bits:8,parity:'none',stop:1,inverted:false,mode:0,order:'msb'};
/** The lines of each protocol: which one has to be there and which one may not. */
export const LINES={uart:[['tx','Datos',true],['rx','Otros datos',false]],i2c:[['scl','SCL (reloj)',true],['sda','SDA (datos)',true]],spi:[['sck','SCK (reloj)',true],['mosi','MOSI',false],['miso','MISO',false],['cs','CS (selección)',false]]};
const one=(value,list,usual)=>list.includes(value)?value:usual,whole=(value,low,high,usual)=>Number.isInteger(value)&&value>=low&&value<=high?value:usual;
/** The settings of a saved project. */
export function normalizeDecoder(input){
 if(!input||typeof input!=='object'||!Object.hasOwn(PROTOCOLS,input.protocol))return null;const names=LINES[input.protocol].map(([key])=>key);
 return {protocol:input.protocol,threshold:Number.isFinite(input.threshold)&&Math.abs(input.threshold)<=1e6?input.threshold:'auto',format:one(input.format,['hex','dec','bin','ascii'],'hex'),lines:Object.fromEntries(names.flatMap(key=>['A','B','C','D'].includes(input.lines?.[key])?[[key,input.lines[key]]]:[])),
  baud:Number.isFinite(input.baud)&&input.baud>=1&&input.baud<=1e8?input.baud:'auto',bits:whole(input.bits,input.protocol==='uart'?5:4,input.protocol==='uart'?9:32,8),parity:one(input.parity,['none','even','odd'],'none'),stop:one(input.stop,[1,2],1),inverted:input.inverted===true,mode:whole(input.mode,0,3,0),order:one(input.order,['msb','lsb'],'msb')};
}

// ---- From a wave to levels ----
/** A wave as a level that changes: {level, edges:[{time, level}]}, or null if it does not move enough to have two. Each edge is
 * where it crosses the threshold, and to change again it has to go some way past it. */
export function levelsOf(times,values,{threshold='auto',inverted=false}={}){
 let low=Infinity,high=-Infinity;for(const v of values){if(v<low)low=v;if(v>high)high=v;}
 const swing=high-low,middle=threshold==='auto'?(low+high)/2:threshold;if(!(swing>0)||threshold==='auto'&&swing<.3)return Number.isFinite(low)?{level:(threshold==='auto'?low>1:low>threshold)!==inverted,edges:[],still:true}:null;
 const margin=Math.min(swing*.1,Math.abs(high-middle)*.5||swing*.1,Math.abs(middle-low)*.5||swing*.1);let level=values[0]>middle;const first=level,edges=[];
 for(let i=1;i<values.length;i++){
  if(level?values[i]>=middle-margin:values[i]<=middle+margin)continue;
  // Back to where it went through the threshold: a slow edge takes several samples to go past the margin.
  let k=i;while(k>1&&(level?values[k-1]<middle:values[k-1]>middle))k--;const a=values[k-1],b=values[k];
  level=!level;edges.push({time:a===b?times[k]:times[k-1]+(times[k]-times[k-1])*(middle-a)/(b-a),level:level!==inverted});
 }
 return {level:first!==inverted,edges,still:!edges.length};
}
/** The level of a line at an instant, just before anything that happens then. */
export function levelAt({level,edges},time){let a=0,b=edges.length;while(a<b){const m=a+b>>1;if(edges[m].time<time)a=m+1;else b=m;}return a?edges[a-1].level:level;}

// ---- UART ----
// How far the edges of a line are from the marks of a bit time, as a part of it. A bit time that is right leaves them all on a mark.
function misfit(widths,bit){let worst=0,bad=0,seen=0;for(const w of widths){const n=w/bit;if(n>11)continue;seen++;const off=Math.abs(n-Math.max(1,Math.round(n)));if(off>worst)worst=off;if(off>.3)bad++;}return {worst,bad:seen?bad/seen:1};}
/** The speed that explains the edges of a line, in bauds: a usual one if it is near, or the one that it has. */
export function baudOf({edges}){
 const widths=edges.slice(1).map((e,i)=>e.time-edges[i].time).filter(w=>w>0);if(!widths.length)return null;const sorted=[...widths].sort((a,b)=>a-b),least=sorted[Math.floor(sorted.length*.02)];
 for(const n of [1,2,3,4]){
  const exact=n/least,near=BAUDS.map(b=>[Math.abs(b/exact-1),b]).sort((a,b)=>a[0]-b[0])[0];
  for(const baud of near[0]<.04?[near[1],exact]:[exact]){const {bad}=misfit(widths,1/baud);if(bad<.02&&(n===1||near[0]<.04))return baud===near[1]?baud:Number(baud.toPrecision(4));}
 }
 return near(1/least);
}
const near=exact=>{const b=BAUDS.find(b=>Math.abs(b/exact-1)<.04);return b??Number(exact.toPrecision(4));};
function uartFrame(line,at,{bit,bits,parity,stop,order}){
 const read=k=>levelAt(line,at+(k+.5)*bit),frame={kind:'data',start:at,value:0,bits},ones=[];
 for(let k=0;k<bits;k++){const on=read(k+1);ones.push(on);if(on)frame.value+=2**(order==='msb'?bits-1-k:k);}
 let k=bits+1;if(parity!=='none'){const on=read(k++),sum=ones.filter(Boolean).length+(on?1:0);if(sum%2!==(parity==='odd'?1:0))frame.error='paridad';}
 let whole=true;for(let n=0;n<stop;n++)whole&&=read(k+n);if(!whole){const silent=!ones.some(Boolean)&&!read(k);Object.assign(frame,silent?{kind:'break',error:'corte'}:{error:'parada'});}
 frame.end=at+(k+stop)*bit;frame.last=at+(k+.5)*bit;return frame;
}
/** The bytes of a line, {frames, baud}. `from` is where the capture starts: if it starts in the middle of a byte, it looks for where they begin. */
export function decodeUart(line,{baud='auto',bits=8,parity='none',stop=1,order='lsb'}={},from=0){
 const speed=baud==='auto'?baudOf(line):baud;if(!speed||line.still)return {frames:[],baud:speed};
 const options={bit:1/speed,bits,parity,stop,order},{bit}=options,length=(bits+1+(parity==='none'?0:1)+stop)*bit,falls=line.edges.filter(e=>!e.level).map(e=>e.time),last=line.edges.at(-1).time;
 // A program that sends as soon as it opens its port, at the very start, leaves no rest before the first start bit: it is one if
 // the line goes up after a whole number of bits.
 if(!line.level&&from<bit/10){const n=(line.edges[0].time-from)/bit;if(n<bits+1.5&&n>.9&&Math.abs(n-Math.round(n))<.03&&!uartFrame(line,from,options).error)falls.unshift(from);}
 const run=(first,most=Infinity)=>{const frames=[];let i=first;while(i<falls.length&&frames.length<most){const f=uartFrame(line,falls[i],options);frames.push(f);let after=f.last;if(f.kind==='break'){const up=line.edges.find(e=>e.level&&e.time>falls[i]);if(!up)break;f.end=Math.max(f.end,up.time);after=up.time;}while(i<falls.length&&falls[i]<after)i++;}return frames;};
 let start=0;
 // Nobody knows whether the first edge is a start bit unless the line was at rest before it.
 if(falls.length&&(from>0||line.level===false)&&falls[0]>from&&falls[0]-from<length-bit){
  let best=Infinity;for(let i=0;i<falls.length&&falls[i]<=falls[0]+length;i++){const wrong=run(i,12).filter(f=>f.error).length;if(wrong<best){best=wrong;start=i;}}
 }
 // What was still going on when the capture ended is not a byte yet.
 return {frames:run(start).filter(f=>f.end-bit<=Math.max(last,line.until??last)+bit/2).map(({last:_,...f})=>f),baud:speed};
}

// ---- I²C ----
/** Its bytes with what goes around them: start, restart, address with read or write, data, acknowledge and stop. */
export function decodeI2c(scl,sda){
 // A chip may change the data together with the clock, and then one of them seems to go first by a hair. The data belongs to the
 // clock that sees it: it changes after a fall and before a rise.
 const widths=scl.edges.slice(1).map((e,i)=>e.time-scl.edges[i].time).sort((a,b)=>a-b),together=(widths[Math.floor(widths.length/2)]||0)*.05;let near=0;
 const placed=sda.edges.map(e=>{while(near+1<scl.edges.length&&Math.abs(scl.edges[near+1].time-e.time)<=Math.abs(scl.edges[near].time-e.time))near++;const c=scl.edges[near];return {...e,clock:false,at:c&&Math.abs(c.time-e.time)<=together?c.time:e.time,after:c?c.level?0:2:1};});
 const events=[...scl.edges.map(e=>({...e,clock:true,at:e.time,after:1})),...placed].sort((a,b)=>a.at-b.at||a.after-b.after||a.time-b.time);
 let clock=scl.level,data=sda.level,open=false,reading=false,frame=null,count=0,first=true,failed=false;const frames=[];
 const close=time=>{if(frame&&count>1)frames.push({kind:frame.kind,start:frame.start,end:time,value:frame.value,bits:Math.min(8,count),error:'incompleto'});frame=null;count=0;};
 for(const e of events){
  if(!e.clock){
   const was=data;data=e.level;if(!clock||was===data)continue;
   if(!data){const again=open;close(e.time);frames.push({kind:again?'restart':'start',start:e.time,end:e.time});open=first=true;}
   else if(open){close(e.time);frames.push({kind:'stop',start:e.time,end:e.time});open=false;}
   continue;
  }
  clock=e.level;if(!open)continue;
  if(clock){if(!frame)frame={kind:first?'address':'data',start:e.time,value:0};if(count<8)frame.value=frame.value*2+(data?1:0);else frame.ack=!data;count++;}
  else if(count===9){const {kind,start,value,ack}=frame;if(kind==='address')reading=!!(value&1);frames.push(kind==='address'?{kind,start,end:e.time,value:value>>1,read:reading,raw:value,bits:7,ack}:{kind,start,end:e.time,value,bits:8,ack,...(reading?{taken:true}:{})});frame=null;count=0;first=false;}
 }
 return {frames};
}

// ---- SPI ----
/** The words of a selection, those that go out and those that come back at the same time. Without CS, a long silence of the clock starts over. */
export function decodeSpi({sck,mosi=null,miso=null,cs=null},{mode=0,bits=8,order='msb'}={}){
 const rising=mode===0||mode===3,ticks=sck.edges.filter(e=>e.level===rising).map(e=>e.time),frames=[];
 const gaps=ticks.slice(1).map((t,i)=>t-ticks[i]).sort((a,b)=>a-b),usual=gaps[Math.floor(gaps.length/2)]||0;let word=null,before=null;
 const end=time=>{if(word?.count)frames.push({kind:'data',start:word.start,end:time,bits:word.count,...(mosi?{mosi:word.out}:{}),...(miso?{miso:word.in}:{}),error:'incompleto'});word=null;};
 const marks=cs?cs.edges.map(e=>({time:e.time,select:!e.level})):[],events=[...ticks.map(time=>({time})),...marks].sort((a,b)=>a.time-b.time||(b.select===undefined?0:1)-(a.select===undefined?0:1));let selected=cs?!cs.level:true;
 for(const e of events){
  if(e.select!==undefined){end(before??e.time);selected=e.select;before=null;frames.push({kind:selected?'select':'release',start:e.time,end:e.time});continue;}
  if(!selected)continue;if(!cs&&word?.count&&before!==null&&usual&&e.time-before>4*usual)end(before+usual/2);
  word??={start:e.time,count:0,out:0,in:0};const place=order==='msb'?null:2**word.count,add=(value,line)=>{const on=line&&levelAt(line,e.time)?1:0;return place===null?value*2+on:value+on*place;};
  word.out=add(word.out,mosi);word.in=add(word.in,miso);word.count++;before=e.time;
  if(word.count===bits){frames.push({kind:'data',start:word.start,end:e.time+(usual||0)/2,bits,...(mosi?{mosi:word.out}:{}),...(miso?{miso:word.in}:{})});word=null;}
 }
 return {frames};
}

// ---- All of them, from the channels of an oscilloscope ----
/** {lanes:[{name, frames}], notes, baud}. `signals` gives the values of each channel by its letter. */
export function decode(settings,times,signals){
 const s={...DECODER,...settings},notes=[],lines={},missing=[];
 for(const [key,name,needed]of LINES[s.protocol]||[]){const values=signals[s.lines[key]];if(!values){if(needed||s.lines[key])missing.push(name.replace(/ \(.*/,''));continue;}lines[key]=levelsOf(times,values,{threshold:s.threshold,inverted:s.protocol==='uart'&&s.inverted});if(lines[key])lines[key].until=times.at(-1);}
 if(s.protocol==='spi'&&!lines.mosi&&!lines.miso&&!missing.length)missing.push('MOSI o MISO');
 if(missing.length)return {lanes:[],notes:[`Falta elegir el canal de ${missing.join(' y ')}.`]};
 if(s.protocol==='uart'){
  const lanes=[];let baud=null;for(const key of ['tx','rx'])if(lines[key]){const r=decodeUart(lines[key],{...s,order:'lsb'},times[0]);baud??=r.baud;lanes.push({name:lines.rx&&lines.tx?key==='tx'?'1':'2':'UART',channel:s.lines[key],frames:r.frames,baud:r.baud});if(lines[key].still)notes.push(`El canal ${s.lines[key]} no cambia: no hay nada para leer.`);}
  const wrong=lanes.reduce((n,l)=>n+l.frames.filter(f=>f.error).length,0),all=lanes.reduce((n,l)=>n+l.frames.length,0);if(all&&wrong>all/3)notes.push('Muchos bytes no cierran: revisá la velocidad, la paridad o si la señal está invertida.');return {lanes,notes,baud};
 }
 if(s.protocol==='i2c'){if(lines.scl.still||lines.sda.still)notes.push(`${lines.scl.still?'SCL':'SDA'} no cambia: no hay nada para leer.`);return {lanes:[{name:'I²C',frames:lines.scl.still?[]:decodeI2c(lines.scl,lines.sda).frames}],notes};}
 if(lines.sck.still)notes.push('SCK no cambia: no hay nada para leer.');const {frames}=decodeSpi(lines,s),marks=frames.filter(f=>f.kind!=='data');
 return {lanes:[['mosi','MOSI'],['miso','MISO']].filter(([key])=>lines[key]).map(([key,name])=>({name,channel:s.lines[key],frames:frames.filter(f=>f.kind==='data').map(f=>({kind:'data',start:f.start,end:f.end,bits:f.bits,value:f[key],...(f.error?{error:f.error}:{})})).concat(marks).sort((a,b)=>a.start-b.start)})),notes};
}

// ---- In words ----
const pad=(value,bits,base,each)=>value.toString(base).toUpperCase().padStart(Math.ceil(bits/each),'0'),NAMES={0:'NUL',7:'BEL',8:'BS',9:'TAB',10:'LF',13:'CR',27:'ESC',32:'␠',127:'DEL'};
export const letterOf=value=>NAMES[value]??(value>32&&value<127||value>160&&value<256?String.fromCharCode(value):'');
/** A value as it was asked for. What has no letter is given in hexadecimal. */
export function valueText(value,bits,format='hex'){return format==='dec'?String(value):format==='bin'?pad(value,bits,2,1):format==='ascii'&&letterOf(value)?letterOf(value):'0x'+pad(value,bits,16,4);}
/** What a frame says in the lane, from the longest to the shortest: the drawing takes the one that fits. */
export function frameTexts(f,format){
 switch(f.kind){
  case 'start':return ['S'];case 'restart':return ['Sr'];case 'stop':return ['P'];case 'select':case 'release':return [''];case 'break':return ['CORTE','!'];
  case 'address':{const v=valueText(f.value,7,format==='ascii'?'hex':format),way=f.read?'R':'W',end=f.ack===false?' NACK':f.ack?' ACK':'';return [`${v} ${way}${end}`,`${v}${way}`,v];}
  default:{const v=valueText(f.value,f.bits,format);return f.error?[`${v} !`,'!']:f.ack===undefined?[v]:[`${v} ${f.ack?'ACK':'NACK'}`,v];}
 }
}
const WHY={paridad:'la paridad no coincide',parada:'falta el bit de parada',corte:'la línea quedó en cero más de un byte',incompleto:'se cortó antes de terminar'},KINDS={start:'Inicio',restart:'Inicio repetido',stop:'Fin',select:'Selección',release:'Fin de la selección',address:'Dirección',data:'Dato',break:'Corte'};
/** The rows of the table and of the CSV: {time, end, lane, kind, value, hex, dec, letter, detail}. */
export function decodedRows({lanes}){
 return lanes.flatMap(lane=>lane.frames.map(f=>({time:f.start,end:f.end,lane:lane.name,kind:KINDS[f.kind],what:f.kind,...(f.value===undefined?{}:{value:f.value,hex:valueText(f.value,f.bits,'hex'),dec:String(f.value),letter:f.kind==='data'?letterOf(f.value):''}),error:f.error||null,
  detail:[f.read===undefined?'':f.read?'lectura':'escritura',f.ack===undefined?'':f.ack?'ACK':f.kind==='address'?'NACK: nadie respondió':f.taken?'NACK: es el último que pide':'NACK: no lo aceptó',f.error?WHY[f.error]:''].filter(Boolean).join(' · ')}))).sort((a,b)=>a.time-b.time||(a.lane<b.lane?-1:1));
}
/** The letters of a UART one after the other, as a serial monitor would show them. */
export const textOfLane=lane=>lane.frames.filter(f=>f.kind==='data'&&!f.error).map(f=>f.value===10||f.value===9||f.value>31&&f.value!==127?String.fromCharCode(f.value):'').join('');
