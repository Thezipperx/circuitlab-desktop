// The editor of the sketches. The text stays in a textarea, with its own undo, selection and spelling of
// the system; a painted copy behind it shows the words in colour, and a margin numbers the lines.
const words={
 key:'if else while do for switch case default break continue return struct enum class typedef using const static volatile unsigned signed sizeof inline extern constexpr goto PROGMEM IRAM_ATTR',
 type:'void int long short float double bool boolean byte char word String auto size_t uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t Servo Stepper EEPROM SoftwareSerial OneWire DallasTemperature DHT LiquidCrystal LiquidCrystal_I2C SPISettings hw_timer_t Wire SPI Serial Serial1 Serial2 Serial3 Timer1 MsTimer2',
 value:'true false HIGH LOW INPUT OUTPUT INPUT_PULLUP INPUT_PULLDOWN LED_BUILTIN NULL nullptr PI TWO_PI HALF_PI RISING FALLING CHANGE HEX DEC BIN OCT SDA SCL MISO MOSI SCK SS A0 A1 A2 A3 A4 A5 A6 A7',
};
const kinds=new Map(Object.entries(words).flatMap(([kind,list])=>list.split(' ').map(w=>[w,kind])));
const token=/(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$(?![\s\S])))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(^[ \t]*#[ \t]*\w+)|(\b(?:0[xX][\da-fA-F]+|0[bB][01]+|\d+\.?\d*(?:[eE][+-]?\d+)?)[uUlLfF]*\b)|([A-Za-z_]\w*)/gm;
const escape=s=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
/** The text with its words wrapped by what they are: comment, text, number, type… */
export function paint(source){
 let out='',from=0;
 for(const m of source.matchAll(token)){
  const [text,comment,quote,directive,number,word]=m,kind=comment?'comment':quote?'quote':directive?'directive':number?'number':word?kinds.get(word)||(/^\s*\(/.test(source.slice(m.index+text.length,m.index+text.length+3))?'call':null):null;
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
 constructor(area){
  const document=area.ownerDocument,box=document.createElement('div'),view=document.createElement('div');
  this.area=area;this.marked=null;box.className='code-editor';view.className='code-view';
  this.lines=document.createElement('pre');this.lines.className='code-lines';this.painted=document.createElement('pre');this.painted.className='code-paint';this.mark=document.createElement('div');this.mark.className='code-mark';this.mark.hidden=true;
  for(const e of [this.lines,this.painted,this.mark])e.setAttribute('aria-hidden','true');
  area.setAttribute('wrap','off');area.replaceWith(box);view.append(this.mark,this.painted,area);box.append(this.lines,view);this.box=box;
  area.addEventListener('input',()=>this.refresh());area.addEventListener('scroll',()=>this.follow());area.addEventListener('keydown',e=>this.key(e));
  this.refresh();
 }
 refresh(){
  const text=this.area.value,count=text.split('\n').length;
  this.painted.innerHTML=paint(text)+'\n';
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
  }else if(e.key==='Enter'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();const {insert,back}=newLine(area.value,area.selectionStart);this.insert(insert,back);}
  else if(e.key==='}'&&!several){
   // A closing brace alone in its line goes back one step.
   const start=area.value.lastIndexOf('\n',area.selectionStart-1)+1,before=area.value.slice(start,area.selectionStart);
   if(/^\s{2,}$/.test(before)&&area.selectionStart===area.selectionEnd){e.preventDefault();area.setSelectionRange(area.selectionStart-2,area.selectionStart);this.insert('}');}
  }else if(e.key==='/'&&(e.ctrlKey||e.metaKey)){e.preventDefault();this.eachLine(rows=>rows.every(r=>!r.trim()||/^\s*\/\//.test(r))?rows.map(r=>r.replace(/^(\s*)\/\/ ?/,'$1')):rows.map(r=>r.trim()?r.replace(/^(\s*)/,'$1// '):r));}
 }
}
