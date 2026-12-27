import {mnemonics} from './avr/assembler.mjs';
// The editor of the sketches. The text stays in a textarea, with its own undo, selection and spelling of
// the system; a painted copy behind it shows the words in colour, and a margin numbers the lines.
const words={
 key:'if else while do for switch case default break continue return struct enum class typedef using const static volatile unsigned signed sizeof inline extern constexpr goto PROGMEM IRAM_ATTR',
 type:'void int long short float double bool boolean byte char word String auto size_t uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t Servo Stepper EEPROM SoftwareSerial OneWire DallasTemperature DHT LiquidCrystal LiquidCrystal_I2C Adafruit_SSD1306 SPISettings hw_timer_t Wire SPI Serial Serial1 Serial2 Serial3 Timer1 MsTimer2',
 value:'true false HIGH LOW INPUT OUTPUT INPUT_PULLUP INPUT_PULLDOWN LED_BUILTIN NULL nullptr PI TWO_PI HALF_PI RISING FALLING CHANGE HEX DEC BIN OCT SDA SCL MISO MOSI SCK SS A0 A1 A2 A3 A4 A5 A6 A7',
};
const kinds=new Map(Object.entries(words).flatMap(([kind,list])=>list.split(' ').map(w=>[w,kind])));
const token=/(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$(?![\s\S])))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(^[ \t]*#[ \t]*\w+)|(\b(?:0[xX][\da-fA-F]+|0[bB][01]+|\d+\.?\d*(?:[eE][+-]?\d+)?)[uUlLfF]*\b)|([A-Za-z_]\w*)/gm;
const escape=s=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
// C for a chip has its own words, and its registers and constants are told by how they are written.
const typesOfC=new Set('void int long short float double char unsigned signed _Bool bool struct union enum FILE'.split(' ')),keysOfC=new Set('if else while do for switch case default break continue return typedef const static volatile sizeof inline extern goto register ISR PROGMEM EEMEM IRAM_ATTR RTC_DATA_ATTR __attribute__'.split(' '));
const inC=word=>keysOfC.has(word)?'key':typesOfC.has(word)||/_t$/.test(word)?'type':/^(?:true|false|NULL)$/.test(word)||/^[A-Z][A-Z\d_]*[A-Z\d]$/.test(word)?'value':null;
const ofAssembler=/(;[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$(?![\s\S])))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])')|(^[ \t]*#[ \t]*\w+|\.[A-Za-z]\w*)|((?:\$|\b0[xX])[\da-fA-F]+\b|\b0[bB][01]+\b|\b\d+\b(?![fb]\b))|(^[ \t]*[A-Za-z_.$][\w.$]*(?=:))|([A-Za-z_]\w*)/gm;
const names=new Set(mnemonics);
function paintAssembler(source){
 let out='',from=0;for(const m of source.matchAll(ofAssembler)){const [text,comment,quote,directive,number,label,word]=m,low=word?.toLowerCase(),kind=comment?'comment':quote?'quote':directive?'directive':number?'number':label?'call':names.has(low)?'key':/^(?:r[12]?\d|r3[01]|[xyz])$/.test(low)?'type':/^(?:low|high|lo8|hi8|pm|byte[1-4]|page|_BV|_SFR_IO_ADDR)$/i.test(word)?'call':/^[A-Z][A-Z\d_]*[A-Z\d]$/.test(word)?'value':null;if(!kind)continue;out+=escape(source.slice(from,m.index))+`<span class="code-${kind}">${escape(text)}</span>`;from=m.index+text.length;}
 return out+escape(source.slice(from));
}
/** The text with its words wrapped by what they are: comment, text, number, type… */
export function paint(source,language='arduino'){
 if(language==='asm')return paintAssembler(source);if(language==='hex')return escape(source);const own=language==='c'?inC:word=>kinds.get(word);let out='',from=0;
 for(const m of source.matchAll(token)){
  const [text,comment,quote,directive,number,word]=m,kind=comment?'comment':quote?'quote':directive?'directive':number?'number':word?own(word)||(/^\s*\(/.test(source.slice(m.index+text.length,m.index+text.length+3))?'call':null):null;
  if(!kind)continue;
  out+=escape(source.slice(from,m.index))+`<span class="code-${kind}">${escape(text)}</span>`;from=m.index+text.length;
 }
 return out+escape(source.slice(from));
}
/** What Enter adds after the caret: the indentation of the line, and one step more after a brace. */
export function newLine(text,at){
 const line=text.slice(text.lastIndexOf('\n',at-1)+1,at),indent=/^[ \t]*/.exec(line)[0],open=/[{(\[]\s*$/.test(line.replace(/\/\/.*$/,'')),closes=text[at]==='}';
 return open?{insert:`\n${indent}  ${closes?`\n${indent}`:''}`,back:closes?indent.length+1:0}:{insert:'\n'+indent,back:0};
}

export class CodeEditor{
 constructor(area,language='arduino'){
  this.language=language;  const document=area.ownerDocument,box=document.createElement('div'),view=document.createElement('div');
  this.area=area;this.marked=null;box.className='code-editor';view.className='code-view';
  this.lines=document.createElement('pre');this.lines.className='code-lines';this.painted=document.createElement('pre');this.painted.className='code-paint';this.mark=document.createElement('div');this.mark.className='code-mark';this.mark.hidden=true;
  for(const e of [this.lines,this.painted,this.mark])e.setAttribute('aria-hidden','true');
  area.setAttribute('wrap','off');area.replaceWith(box);view.append(this.mark,this.painted,area);box.append(this.lines,view);this.box=box;
  area.addEventListener('input',()=>this.refresh());area.addEventListener('scroll',()=>this.follow());area.addEventListener('keydown',e=>this.key(e));
  this.refresh();
 }
 refresh(){
  const text=this.area.value,count=text.split('\n').length;
  // A very long text is shown as it is: to paint it would make each key wait.
  const plain=text.length>120000;this.box.classList.toggle('plain',plain);this.painted.innerHTML=plain?'':paint(text,this.language)+'\n';
  if(count!==this.count){this.count=count;this.lines.textContent=Array.from({length:count},(_,i)=>i+1).join('\n');}
  this.flag(null);this.follow();
 }
 follow(){
  const {scrollLeft:x,scrollTop:y}=this.area;
  this.painted.style.transform=`translate(${-x}px,${-y}px)`;this.lines.style.transform=`translateY(${-y}px)`;
  if(this.marked)this.mark.style.transform=`translateY(${(this.marked-1)*this.step()-y}px)`;
 }
 step(){return parseFloat(getComputedStyle(this.area).lineHeight)||20;}
 /** Marks the line of an error and brings it into view; null takes the mark away. */
 flag(line){
  this.marked=line&&line<=this.count?line:null;this.mark.hidden=!this.marked;
  if(!this.marked)return;
  const y=(this.marked-1)*this.step();if(y<this.area.scrollTop||y>this.area.scrollTop+this.area.clientHeight-3*this.step())this.area.scrollTop=Math.max(0,y-this.area.clientHeight/3);
  this.follow();
 }
 insert(text,back=0){
  // The command keeps the undo of the text area, which setRangeText would lose.
  const area=this.area;if(!area.ownerDocument.execCommand?.('insertText',false,text)){area.setRangeText(text,area.selectionStart,area.selectionEnd,'end');area.dispatchEvent(new Event('input',{bubbles:true}));}
  if(back)area.selectionStart=area.selectionEnd=area.selectionEnd-back;
 }
 // Changes whole lines: those that the selection touches.
 eachLine(change){
  const area=this.area,text=area.value,from=text.lastIndexOf('\n',area.selectionStart-1)+1,last=area.selectionEnd>area.selectionStart&&text[area.selectionEnd-1]==='\n'?area.selectionEnd-1:area.selectionEnd,end=text.indexOf('\n',last),to=end<0?text.length:end,rows=text.slice(from,to).split('\n'),next=change(rows).join('\n');
  area.setSelectionRange(from,to);this.insert(next);area.setSelectionRange(from,from+next.length);
 }
 key(e){
  const area=this.area,several=area.value.slice(area.selectionStart,area.selectionEnd).includes('\n');if(e.isComposing)return;
  if(e.key==='Tab'){
   e.preventDefault();
   if(e.shiftKey)this.eachLine(rows=>rows.map(r=>r.replace(/^( {1,2}|\t)/,'')));else if(several)this.eachLine(rows=>rows.map(r=>r?'  '+r:r));else this.insert('  ');
  }else if(e.key==='Enter'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();const {insert,back}=this.language==='asm'?{insert:'\n'+(/^[ \t]*/.exec(area.value.slice(area.value.lastIndexOf('\n',area.selectionStart-1)+1,area.selectionStart))[0]||(/:\s*$/.test(area.value.slice(area.value.lastIndexOf('\n',area.selectionStart-1)+1,area.selectionStart))?'    ':'')),back:0}:newLine(area.value,area.selectionStart);this.insert(insert,back);}
  else if(e.key==='}'&&!several){
   // A closing brace alone in its line goes back one step.
   const start=area.value.lastIndexOf('\n',area.selectionStart-1)+1,before=area.value.slice(start,area.selectionStart);
   if(/^\s{2,}$/.test(before)&&area.selectionStart===area.selectionEnd){e.preventDefault();area.setSelectionRange(area.selectionStart-2,area.selectionStart);this.insert('}');}
  }else if(e.key==='/'&&(e.ctrlKey||e.metaKey)){e.preventDefault();const mark=this.language==='asm'?'; ':'// ',has=this.language==='asm'?/^(\s*); ?/:/^(\s*)\/\/ ?/;this.eachLine(rows=>rows.every(r=>!r.trim()||has.test(r))?rows.map(r=>r.replace(has,'$1')):rows.map(r=>r.trim()?r.replace(/^(\s*)/,'$1'+mark):r));}
 }
}
