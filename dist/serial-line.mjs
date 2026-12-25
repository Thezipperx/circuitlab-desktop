// The serial ports of the boards as they are on the wires: eight data bits, least significant first,
// between a low start bit and a high stop bit. A line that nobody is connected to costs nothing.
const FRAME=10;

export function beginPort(s,port,{baud,rx,tx},env){
 const wired=pin=>pin!==null&&pin!==undefined&&env.attached?.(pin)===true;
 endPort(s,port);
 // Two names of the same pins, as Serial and Serial1 in the STM32: the last one keeps them.
 for(const other in s.ports||{})if(s.ports[other].rx===rx&&s.ports[other].tx===tx)endPort(s,other);
 s.ports={...s.ports,[port]:{baud,rx:wired(rx)?rx:null,tx:wired(tx)?tx:null,queue:[],free:s.time,last:null,frame:null,received:0,broken:0}};
 if(wired(tx)){const pin=s.pins[tx];pin.mode='OUTPUT';pin.digital=1;pin.pwm=null;pin.tone=null;delete pin.dac;pin.uart={bit:1/baud,frames:[]};}
 listenPorts(s);
}
export function endPort(s,port){
 const p=s.ports?.[port];if(!p)return;
 if(p.tx!==null&&s.pins[p.tx].uart){delete s.pins[p.tx].uart;s.pins[p.tx].mode='INPUT';}
 delete s.ports[port];listenPorts(s);
}
export function listenPorts(s){s.listening=Object.values(s.ports||{}).some(p=>p.rx!==null);}
// Queues bytes behind those that are still going out. Returns until when the program has to wait for room.
export function sendBytes(s,port,bytes,room){
 const p=s.ports?.[port],line=p&&p.tx!==null?s.pins[p.tx].uart:null;if(!line)return 0;
 const length=FRAME*line.bit;
 for(const byte of bytes){const at=Math.max(s.time,p.free);line.frames.push({at,byte});p.free=at+length;}
 return p.free-room*length;
}
export const finished=(s,port)=>s.ports?.[port]?.tx!==null&&s.ports?.[port]?.free||0;

const bitOf=(byte,n)=>n===0?0:n>=9?1:byte>>n-1&1;
export function lineLevel({bit,frames},time){
 for(const {at,byte}of frames){const n=Math.floor((time-at)/bit+1e-6);if(n>=0&&n<FRAME)return bitOf(byte,n);}
 return 1;
}
// The next change of the line after a time, both in the time of the program.
export function nextLineEdge({bit,frames},after){
 for(const {at,byte}of frames){
  if(at+FRAME*bit<=after)continue;
  for(let n=0;n<FRAME;n++)if(at+n*bit>after&&(n===0||bitOf(byte,n)!==bitOf(byte,n-1)))return at+n*bit;
 }
 return Infinity;
}
// When the byte that is coming in will be complete: in the middle of its stop bit.
export function nextArrival(s){
 let next=Infinity;
 for(const p of Object.values(s.ports||{}))if(p.frame)next=Math.min(next,p.frame.at+(FRAME-.5)/p.baud);
 return next;
}
// Whether reading the lines at a time would leave everything as it is.
export function quietPorts(s,time,level){
 for(const port in s.ports){
  const p=s.ports[port];if(p.tx!==null){const line=s.pins[p.tx].uart;if(line?.frames.length&&line.frames[0].at+FRAME*line.bit<time-1e-9)return false;}
  if(p.rx!==null&&(p.frame||level(p.rx)!==p.last))return false;
 }
 return true;
}
// Reads the lines up to a time. The level only changes at this instant: before it, it was the last one.
export function receive(s,time,level){
 for(const port in s.ports){
  const p=s.ports[port];
  if(p.tx!==null){const line=s.pins[p.tx].uart;if(line?.frames.length&&line.frames[0].at+FRAME*line.bit<time-1e-9)line.frames=line.frames.filter(f=>f.at+FRAME*line.bit>=time-1e-9);}
  if(p.rx===null)continue;
  const now=level(p.rx);
  while(p.frame){
   const instant=p.frame.at+(p.frame.n+1.5)/p.baud;if(instant>time+1e-12)break;
   const high=instant<time-1e-12?p.last:now;
   if(p.frame.n<8){if(high)p.frame.byte|=1<<p.frame.n;p.frame.n++;continue;}
   // Without its stop bit it is not a byte: another speed, or a line that stayed low.
   if(high){const queue=port==='0'?s.serialQueue:p.queue;if(queue.length<256)queue.push(p.frame.byte);p.received++;}else p.broken++;
   p.frame=null;
  }
  if(!p.frame&&p.last===true&&!now)p.frame={at:time,byte:0,n:0};
  p.last=now;
 }
}
