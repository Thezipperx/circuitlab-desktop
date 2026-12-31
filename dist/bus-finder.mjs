// Where the serial buses of a circuit are, so that nobody has to look for the clock with a probe in the hand.
import {netView,signalChoice,linesToFollow} from './net-ui.mjs';
import {terminalNames} from './terminals.mjs';
import {boardSpecs,boardPins} from './mcu-board.mjs';
// A line over the name of a terminal, as in the CS of a memory, is a mark apart from its letters.
const words=name=>String(name).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().split(/[\s/(),·]+/).map(w=>w.replace(/^[~¬]/,'')),has=(name,list)=>words(name).some(w=>list.includes(w));
const CLOCK=['SCK','SCLK','CLK'],OUT=['MOSI','SDI','DI','DIN','SI'],BACK=['MISO','SDO','DO','DOUT','SO'],SELECT=['CS','SS','CE','NSS','CSN'];
/** {protocol, name, lines:{scl, sda…}}, each line with the choice that a channel of the oscilloscope takes. */
export function findBuses(project){
 const view=netView(project),found=[],seen=new Set();if(!view)return found;
 const nodeOf=(c,i)=>view.terminals.get(`${c.id}:${i}`)?.node??null,choice=(c,i)=>signalChoice({kind:'voltage',positive:{kind:'terminal',componentId:c.id,terminal:i},negative:{kind:'reference'}});
 const add=(protocol,name,lines)=>{const key=protocol+Object.values(lines).map(l=>l.node).join();if(seen.has(key))return;seen.add(key);found.push({protocol,name,lines:Object.fromEntries(Object.entries(lines).map(([k,l])=>[k,l.choice]))});};
 const line=(c,i)=>i<0?null:{node:nodeOf(c,i),choice:choice(c,i)},labels=new Set(project.components.filter(c=>['netlabel','note'].includes(c.type)).map(c=>c.id)),alone=(c,i)=>{const node=nodeOf(c,i);return node===null||[...view.terminals.values()].filter(t=>t.node===node&&!labels.has(t.componentId)).length<2;};
 const chips=project.components.filter(c=>!boardSpecs[c.type]&&!['netlabel','note','ground','hx711','kicadpart'].includes(c.type)&&!c.type.endsWith('ff'));
 for(const c of chips){
  const names=terminalNames(c),at=list=>names.findIndex(n=>has(n,list)),scl=at(['SCL']),sda=at(['SDA']);
  if(scl>=0&&sda>=0&&!alone(c,scl)){add('i2c',c.ref,{scl:line(c,scl),sda:line(c,sda)});continue;}
  const sck=at(CLOCK),out=at(OUT),back=at(BACK),cs=at(SELECT);if(sck<0||out<0&&back<0||cs<0||alone(c,sck))continue;
  add('spi',c.ref,Object.fromEntries([['sck',line(c,sck)],['mosi',line(c,out)],['miso',line(c,back)],['cs',line(c,cs)]].filter(([,l])=>l)));
 }
 for(const c of project.components.filter(c=>boardSpecs[c.type])){
  const spec=boardSpecs[c.type],text=String(c.firmware||''),terminal=pin=>pin===null||pin===undefined?-1:(boardPins[c.type]||[]).findIndex(p=>p.gpio===pin);
  (spec.uarts||[]).forEach(([rx,tx],n)=>{
   const out=terminal(tx),back=terminal(rx);if(out<0)return;
   // The program says whether it uses the port: its pins may be there for something else. Without a program, the wires do.
   const used=!alone(c,out)||back>=0&&!alone(c,back),spoken=n?new RegExp(`\\bSerial${n}\\b|\\buart${n}\\b|UART_NUM_${n}|UBRR${n}`).test(text):/\bSerial\.|\bprintf|\bputs\(|USART|UBRR|\buart0\b|UART_NUM_0|ESP_LOG/.test(text);if(text.trim()?!spoken:!used)return;
   // What a port sends is only worked out for a pin that goes somewhere.
   if(!used){found.loose??=c.ref;return;}
   const other=back>=0&&!alone(c,back)?{rx:line(c,back)}:{};add('uart',c.ref+(n?` · Serial${n}`:''),{tx:line(c,out),...other});
  });
 }
 return found;
}
const MOST=16;
/** The lines of the buses of a circuit, after those that somebody chose, for the engine to follow them step by step. */
export const busLines=(project,chosen=[])=>linesToFollow(project,[...chosen,...findBuses(project).flatMap(b=>Object.values(b.lines))]).slice(0,MOST);
