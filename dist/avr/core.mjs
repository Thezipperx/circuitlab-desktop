// The processor of an AVR: it runs machine code, instruction by instruction and with the cycles that each one takes. What it
// remembers is a plain object, so that a step of the circuit that has to be taken again finds it as it was; the timers, the
// converter and the rest of the chip are in units.mjs, behind the addresses where the program looks for them.
const names='NOP MOVW MULS MULSU FMUL FMULS FMULSU CPC SBC ADD CPSE CP SUB ADC AND EOR OR MOV CPI SBCI SUBI ORI ANDI LDDZ LDDY STDZ STDY LDS STS LDZI LDZD LPM LPMI ELPM ELPMI LDYI LDYD LDX LDXI LDXD POP STZI STZD STYI STYD STX STXI STXD PUSH COM NEG SWAP INC ASR LSR ROR BSET BCLR RET RETI SLEEP WDR LPM0 ELPM0 SPM IJMP EIJMP ICALL EICALL DEC JMP CALL ADIW SBIW CBI SBIC SBI SBIS MUL IN OUT RJMP RCALL LDI BRBS BRBC BLD BST SBRC SBRS BREAK BAD'.split(' ');
export const OP=Object.fromEntries(names.map((n,i)=>[n,i]));
/** The name of an instruction by its number. */
export const nameOf=n=>names[n];

/** Turns the words of a program into what the loop reads: for each address, the instruction and its two operands. */
export function decode(flash,words=flash.length>>1){
 const op=new Uint8Array(words+2).fill(OP.BAD),a=new Int32Array(words+2),b=new Int32Array(words+2),long=new Uint8Array(words+2),word=i=>i<words?flash[2*i]|flash[2*i+1]<<8:0xffff;
 for(let i=0;i<words;i++){
  const w=word(i),d=w>>4&31,r=w&15|w>>5&16,D=16+(w>>4&15),K=w&15|w>>4&0xf0,q=w&7|w>>7&0x18|w>>8&0x20,put=(name,x=0,y=0)=>{op[i]=OP[name];a[i]=x;b[i]=y;},two=(name,x,y)=>{put(name,x,y);long[i]=1;};
  switch(w>>12){
   case 0:if(w===0)put('NOP');else if(w>>8===1)put('MOVW',(w>>4&15)*2,(w&15)*2);else if(w>>8===2)put('MULS',D,16+(w&15));
    else if(w>>8===3)put(['MULSU','FMUL','FMULS','FMULSU'][w>>6&2|w>>3&1],16+(w>>4&7),16+(w&7));else if(w>>10)put(['','CPC','SBC','ADD'][w>>10],d,r);break;
   case 1:put(['CPSE','CP','SUB','ADC'][w>>10&3],d,r);break;
   case 2:put(['AND','EOR','OR','MOV'][w>>10&3],d,r);break;
   case 3:put('CPI',D,K);break;case 4:put('SBCI',D,K);break;case 5:put('SUBI',D,K);break;case 6:put('ORI',D,K);break;case 7:put('ANDI',D,K);break;
   case 8:case 10:put(w&0x200?w&8?'STDY':'STDZ':w&8?'LDDY':'LDDZ',d,q);break;
   case 9:{
    const low=w&15;
    if((w&0xfe00)===0x9000){const n=['LDS','LDZI','LDZD',,'LPM','LPMI','ELPM','ELPMI',,'LDYI','LDYD',,'LDX','LDXI','LDXD','POP'][low];if(low===0)two('LDS',d,word(i+1));else if(n)put(n,d);}
    else if((w&0xfe00)===0x9200){const n=['STS','STZI','STZD',,,,,,,'STYI','STYD',,'STX','STXI','STXD','PUSH'][low];if(low===0)two('STS',d,word(i+1));else if(n)put(n,d);}
    else if((w&0xfe00)===0x9400){
     if(low===8){const f=w>>4&31;if(f<8)put('BSET',f);else if(f<16)put('BCLR',f-8);else{const n=['RET','RETI',,,,,,,'SLEEP','BREAK','WDR',,'LPM0','ELPM0','SPM','SPM'][f-16];if(n)put(n);}}
     else if(w===0x9409)put('IJMP');else if(w===0x9419)put('EIJMP');else if(w===0x9509)put('ICALL');else if(w===0x9519)put('EICALL');
     else if((low&14)===12)two('JMP',(w>>3&0x3e|w&1)*65536+word(i+1));else if((low&14)===14)two('CALL',(w>>3&0x3e|w&1)*65536+word(i+1));
     else{const n=['COM','NEG','SWAP','INC',,'ASR','LSR','ROR',,,'DEC'][low];if(n)put(n,d);}
    }else if((w&0xff00)===0x9600)put('ADIW',24+(w>>4&3)*2,w&15|w>>2&48);else if((w&0xff00)===0x9700)put('SBIW',24+(w>>4&3)*2,w&15|w>>2&48);
    else if((w&0xfc00)===0x9800)put(['CBI','SBIC','SBI','SBIS'][w>>8&3],32+(w>>3&31),1<<(w&7));else put('MUL',d,r);break;}
   case 11:put(w&0x800?'OUT':'IN',d,32+(w&15|w>>5&48));break;
   case 12:case 13:put(w>>12===12?'RJMP':'RCALL',(w&0xfff)<<20>>20);break;
   case 14:put('LDI',D,K);break;
   case 15:if(w&0x800){if(!(w&8))put(['BLD','BST','SBRC','SBRS'][w>>9&3],d,1<<(w&7));}else put(w&0x400?'BRBC':'BRBS',1<<(w&7),(w>>3&127)<<25>>25);break;
  }
 }
 return {op,a,b,long,words,turns:waits({op,a,b,words})};
}
/** The loops that only count down to let time go by, as those of _delay_ms(): by the address of their branch, the registers
 * of the count and the cycles of a turn. */
function waits({op,a,b,words}){
 const found=new Map();
 for(let i=1;i<words;i++){
  if(op[i]!==OP.BRBC||a[i]!==2||b[i]>-2||b[i]<-5)continue;const from=i+1+b[i],n=i-from;let regs=null;
  if(n===1&&op[from]===OP.DEC)regs=[a[from]];else if(n===1&&op[from]===OP.SBIW&&b[from]===1)regs=[a[from],a[from]+1];
  else if(op[from]===OP.SUBI&&b[from]===1){regs=[a[from]];for(let k=from+1;k<i;k++){if(op[k]!==OP.SBCI||b[k]!==0||regs.includes(a[k])){regs=null;break;}regs.push(a[k]);}}
  if(regs)found.set(i,{regs,cycles:n+2+(op[from]===OP.SBIW?1:0)});
 }
 return found;
}

const C=1,Z=2,N=4,V=8,S=16,H=32,T=64,I=128;
/** Signs that depend on the others: N xor V. */
const sign=f=>f&N?f&V?f:f|S:f&V?f|S:f;
const added=(x,y,r)=>{const h=x&y|y&~r|~r&x;return (r&255?0:Z)|(r&128?N:0)|(h&8?H:0)|(h&128?C:0)|((x&y&~r|~x&~y&r)&128?V:0);};
const taken=(x,y,r)=>{const h=~x&y|y&r|r&~x;return (r&255?0:Z)|(r&128?N:0)|(h&8?H:0)|(h&128?C:0)|((x&~y&~r|~x&y&r)&128?V:0);};
const logic=r=>r&128?N|S:r?0:Z;
/** After moving the bits to the right: the one that fell out goes to the carry. */
const turned=(f,r,c)=>{const n=r&128?N:0;return f&~(S|V|N|Z|C)|sign((r?0:Z)|n|c|(n?c?0:V:c?V:0));};

/** A program in a chip. It does not change while it runs: all that changes is in the state that is given to it. */
export class Machine{
 constructor(chip,flash,units){
  this.chip=chip;this.flash=flash;this.code=decode(flash);this.wide=!!chip.wide;this.size=chip.ram+1;this.units=units;this.edge=chip.wide||chip.ram>0x8ff?0x200:0x100;
  this.reads=new Array(this.edge);this.writes=new Array(this.edge);units?.install(this);
 }
 /** The state of a chip that was just turned on. */
 start(more={}){const s={m:new Uint8Array(this.size),pc:0,cycle:0,sreg:0,asleep:false,check:0,next:Infinity,stop:false,error:null};s.m[0x5d]=this.chip.ram&255;s.m[0x5e]=this.chip.ram>>8;this.units?.start(s,more);return s;}
 /** Another state that is worth the same and can go its own way. */
 copy(s){const c={...s,m:s.m.slice()};this.units?.copy(c);return c;}
 load(s,at){if(at===0x5f)return s.sreg;if(at<this.edge&&this.reads[at])return this.reads[at](s,at);return at<this.size?s.m[at]:0;}
 store(s,at,v){if(at===0x5f){if(v&I&&!(s.sreg&I))s.check=2;s.sreg=v;return;}if(at<this.edge&&this.writes[at]){this.writes[at](s,v,at);return;}if(at<this.size)s.m[at]=v;}
 push(s,v){const m=s.m,sp=m[0x5d]|m[0x5e]<<8;if(sp<this.size)m[sp]=v;const n=sp-1&0xffff;m[0x5d]=n&255;m[0x5e]=n>>8;}
 pop(s){const m=s.m,sp=(m[0x5d]|m[0x5e]<<8)+1&0xffff;m[0x5d]=sp&255;m[0x5e]=sp>>8;return sp<this.size?m[sp]:0;}
 pushed(s,pc){this.push(s,pc&255);this.push(s,pc>>8&255);if(this.wide)this.push(s,pc>>16);}
 popped(s){let pc=this.wide?this.pop(s)<<16:0;pc|=this.pop(s)<<8;return pc|this.pop(s);}
 /** Leaves the program for one of the interrupts. */
 interrupt(s,vector){this.units?.taken(s,vector);this.pushed(s,s.pc);s.sreg&=~I;s.pc=vector*this.chip.vectorWords;s.cycle+=this.wide?5:4;s.asleep=false;}
 /** Takes a loop that waits as far as something else happens, or to its last turn. */
 hurry(s,at,cycle,until){
  const {regs,cycles}=this.code.turns.get(at),{m}=s;let left=0;for(let i=regs.length-1;i>=0;i--)left=left*256+m[regs[i]];
  const turns=Math.min(left-1,Math.floor((Math.min(until,s.next)-cycle)/cycles)-1);if(turns<1)return cycle;
  left-=turns;for(const r of regs){m[r]=left%256;left=Math.floor(left/256);}return cycle+turns*cycles;
 }
 /** Runs until a cycle, or until some unit asks to stop because a pin changed or it needs something from outside.
  * The numbers of the cases are those of the names above: with names the engine would compare them one by one. */
 run(s,until){
  const {op,a,b,long,words,turns}=this.code,{m}=s,{edge,size,wide,flash}=this;let {pc,cycle,sreg}=s;s.stop=false;
  while(cycle<until&&!s.stop){
   if(cycle>=s.next){s.pc=pc;s.cycle=cycle;s.sreg=sreg;this.units.serve(s);({pc,cycle,sreg}=s);if(s.stop)break;}
   if(s.check&&--s.check===0&&sreg&I||s.asleep){
    const v=sreg&I?this.units.pending(s):0;if(v){s.pc=pc;s.cycle=cycle;s.sreg=sreg;this.interrupt(s,v);({pc,cycle,sreg}=s);continue;}
    // Asleep: time goes straight to what may wake it. With the interrupts off, nothing does but a reset.
    if(s.asleep){cycle=Math.min(until,Math.max(cycle+1,Math.ceil(s.next)));continue;}
   }
   // Up to here nothing outside the processor has anything to do. Whoever touches it from inside cuts this short.
   let limit=s.check?cycle+1:Math.min(until,s.next);
   do{
    const x=a[pc],y=b[pc],at=pc++;cycle++;
    switch(op[at]){
     case 0/*NOP*/:break;
     case 1/*MOVW*/:m[x]=m[y];m[x+1]=m[y+1];break;
     case 2/*MULS*/:{const p=(m[x]<<24>>24)*(m[y]<<24>>24)&0xffff;m[0]=p;m[1]=p>>8;sreg=sreg&~(C|Z)|p>>15|(p?0:Z);cycle++;}break;
     case 3/*MULSU*/:{const p=(m[x]<<24>>24)*m[y]&0xffff;m[0]=p;m[1]=p>>8;sreg=sreg&~(C|Z)|p>>15|(p?0:Z);cycle++;}break;
     case 4/*FMUL*/:{const p=m[x]*m[y],q=p<<1&0xffff;m[0]=q;m[1]=q>>8;sreg=sreg&~(C|Z)|p>>15&1|(q?0:Z);cycle++;}break;
     case 5/*FMULS*/:{const p=(m[x]<<24>>24)*(m[y]<<24>>24)&0xffff,q=p<<1&0xffff;m[0]=q;m[1]=q>>8;sreg=sreg&~(C|Z)|p>>15|(q?0:Z);cycle++;}break;
     case 6/*FMULSU*/:{const p=(m[x]<<24>>24)*m[y]&0xffff,q=p<<1&0xffff;m[0]=q;m[1]=q>>8;sreg=sreg&~(C|Z)|p>>15|(q?0:Z);cycle++;}break;
     case 7/*CPC*/:{const l=m[x],k=m[y],f=taken(l,k,l-k-(sreg&C));sreg=sreg&(I|T)|sign(f&~Z|f&Z&sreg);}break;
     case 8/*SBC*/:{const l=m[x],k=m[y],r=l-k-(sreg&C),f=taken(l,k,r);m[x]=r;sreg=sreg&(I|T)|sign(f&~Z|f&Z&sreg);}break;
     case 9/*ADD*/:{const l=m[x],k=m[y],r=l+k;m[x]=r;sreg=sreg&(I|T)|sign(added(l,k,r));}break;
     case 10/*CPSE*/:if(m[x]===m[y]){const n=1+long[pc];pc+=n;cycle+=n;}break;
     case 11/*CP*/:{const l=m[x],k=m[y];sreg=sreg&(I|T)|sign(taken(l,k,l-k));}break;
     case 12/*SUB*/:{const l=m[x],k=m[y],r=l-k;m[x]=r;sreg=sreg&(I|T)|sign(taken(l,k,r));}break;
     case 13/*ADC*/:{const l=m[x],k=m[y],r=l+k+(sreg&C);m[x]=r;sreg=sreg&(I|T)|sign(added(l,k,r));}break;
     case 14/*AND*/:{const r=m[x]&m[y];m[x]=r;sreg=sreg&~(S|V|N|Z)|logic(r);}break;
     case 15/*EOR*/:{const r=m[x]^m[y];m[x]=r;sreg=sreg&~(S|V|N|Z)|logic(r);}break;
     case 16/*OR*/:{const r=m[x]|m[y];m[x]=r;sreg=sreg&~(S|V|N|Z)|logic(r);}break;
     case 17/*MOV*/:m[x]=m[y];break;
     case 18/*CPI*/:{const l=m[x];sreg=sreg&(I|T)|sign(taken(l,y,l-y));}break;
     case 19/*SBCI*/:{const l=m[x],r=l-y-(sreg&C),f=taken(l,y,r);m[x]=r;sreg=sreg&(I|T)|sign(f&~Z|f&Z&sreg);}break;
     case 20/*SUBI*/:{const l=m[x],r=l-y;m[x]=r;sreg=sreg&(I|T)|sign(taken(l,y,r));}break;
     case 21/*ORI*/:{const r=m[x]|y;m[x]=r;sreg=sreg&~(S|V|N|Z)|logic(r);}break;
     case 22/*ANDI*/:{const r=m[x]&y;m[x]=r;sreg=sreg&~(S|V|N|Z)|logic(r);}break;
     case 23/*LDDZ*/:cycle++;{const p=(m[30]|m[31]<<8)+y&0xffff;if(p>=edge&&p<size)m[x]=m[p];else{s.cycle=cycle;s.sreg=sreg;m[x]=this.load(s,p);}}break;
     case 24/*LDDY*/:cycle++;{const p=(m[28]|m[29]<<8)+y&0xffff;if(p>=edge&&p<size)m[x]=m[p];else{s.cycle=cycle;s.sreg=sreg;m[x]=this.load(s,p);}}break;
     case 25/*STDZ*/:cycle++;{const p=(m[30]|m[31]<<8)+y&0xffff;if(p>=edge&&p<size)m[p]=m[x];else{s.cycle=cycle;s.sreg=sreg;this.store(s,p,m[x]);cycle=s.cycle;sreg=s.sreg;limit=0;}}break;
     case 26/*STDY*/:cycle++;{const p=(m[28]|m[29]<<8)+y&0xffff;if(p>=edge&&p<size)m[p]=m[x];else{s.cycle=cycle;s.sreg=sreg;this.store(s,p,m[x]);cycle=s.cycle;sreg=s.sreg;limit=0;}}break;
     case 27/*LDS*/:pc++;cycle++;{const p=y;if(p>=edge&&p<size)m[x]=m[p];else{s.cycle=cycle;s.sreg=sreg;m[x]=this.load(s,p);}}break;
     case 28/*STS*/:pc++;cycle++;{const p=y;if(p>=edge&&p<size)m[p]=m[x];else{s.cycle=cycle;s.sreg=sreg;this.store(s,p,m[x]);cycle=s.cycle;sreg=s.sreg;limit=0;}}break;
     case 29/*LDZI*/:{const w=m[30]|m[31]<<8;cycle++;{const p=w;if(p>=edge&&p<size)m[x]=m[p];else{s.cycle=cycle;s.sreg=sreg;m[x]=this.load(s,p);}}m[30]=w+1;m[31]=w+1>>8;}break;
     case 30/*LDZD*/:{const w=(m[30]|m[31]<<8)-1&0xffff;cycle++;m[30]=w;m[31]=w>>8;{const p=w;if(p>=edge&&p<size)m[x]=m[p];else{s.cycle=cycle;s.sreg=sreg;m[x]=this.load(s,p);}}}break;
     case 31/*LPM*/:m[x]=flash[m[30]|m[31]<<8]??255;cycle+=2;break;
     case 32/*LPMI*/:{const w=m[30]|m[31]<<8;m[x]=flash[w]??255;m[30]=w+1;m[31]=w+1>>8;cycle+=2;}break;
     case 33/*ELPM*/:m[x]=flash[m[30]|m[31]<<8|m[0x5b]<<16]??255;cycle+=2;break;
     case 34/*ELPMI*/:{const w=m[30]|m[31]<<8|m[0x5b]<<16;m[x]=flash[w]??255;m[30]=w+1;m[31]=w+1>>8;m[0x5b]=w+1>>16;cycle+=2;}break;
     case 35/*LDYI*/:{const w=m[28]|m[29]<<8;cycle++;{const p=w;if(p>=edge&&p<size)m[x]=m[p];else{s.cycle=cycle;s.sreg=sreg;m[x]=this.load(s,p);}}m[28]=w+1;m[29]=w+1>>8;}break;
     case 36/*LDYD*/:{const w=(m[28]|m[29]<<8)-1&0xffff;cycle++;m[28]=w;m[29]=w>>8;{const p=w;if(p>=edge&&p<size)m[x]=m[p];else{s.cycle=cycle;s.sreg=sreg;m[x]=this.load(s,p);}}}break;
     case 37/*LDX*/:cycle++;{const p=m[26]|m[27]<<8;if(p>=edge&&p<size)m[x]=m[p];else{s.cycle=cycle;s.sreg=sreg;m[x]=this.load(s,p);}}break;
     case 38/*LDXI*/:{const w=m[26]|m[27]<<8;cycle++;{const p=w;if(p>=edge&&p<size)m[x]=m[p];else{s.cycle=cycle;s.sreg=sreg;m[x]=this.load(s,p);}}m[26]=w+1;m[27]=w+1>>8;}break;
     case 39/*LDXD*/:{const w=(m[26]|m[27]<<8)-1&0xffff;cycle++;m[26]=w;m[27]=w>>8;{const p=w;if(p>=edge&&p<size)m[x]=m[p];else{s.cycle=cycle;s.sreg=sreg;m[x]=this.load(s,p);}}}break;
     case 40/*POP*/:cycle++;m[x]=this.pop(s);break;
     case 41/*STZI*/:{const w=m[30]|m[31]<<8,v=m[x];cycle++;m[30]=w+1;m[31]=w+1>>8;{const p=w;if(p>=edge&&p<size)m[p]=v;else{s.cycle=cycle;s.sreg=sreg;this.store(s,p,v);cycle=s.cycle;sreg=s.sreg;limit=0;}}}break;
     case 42/*STZD*/:{const w=(m[30]|m[31]<<8)-1&0xffff,v=m[x];cycle++;m[30]=w;m[31]=w>>8;{const p=w;if(p>=edge&&p<size)m[p]=v;else{s.cycle=cycle;s.sreg=sreg;this.store(s,p,v);cycle=s.cycle;sreg=s.sreg;limit=0;}}}break;
     case 43/*STYI*/:{const w=m[28]|m[29]<<8,v=m[x];cycle++;m[28]=w+1;m[29]=w+1>>8;{const p=w;if(p>=edge&&p<size)m[p]=v;else{s.cycle=cycle;s.sreg=sreg;this.store(s,p,v);cycle=s.cycle;sreg=s.sreg;limit=0;}}}break;
     case 44/*STYD*/:{const w=(m[28]|m[29]<<8)-1&0xffff,v=m[x];cycle++;m[28]=w;m[29]=w>>8;{const p=w;if(p>=edge&&p<size)m[p]=v;else{s.cycle=cycle;s.sreg=sreg;this.store(s,p,v);cycle=s.cycle;sreg=s.sreg;limit=0;}}}break;
     case 45/*STX*/:cycle++;{const p=m[26]|m[27]<<8;if(p>=edge&&p<size)m[p]=m[x];else{s.cycle=cycle;s.sreg=sreg;this.store(s,p,m[x]);cycle=s.cycle;sreg=s.sreg;limit=0;}}break;
     case 46/*STXI*/:{const w=m[26]|m[27]<<8,v=m[x];cycle++;m[26]=w+1;m[27]=w+1>>8;{const p=w;if(p>=edge&&p<size)m[p]=v;else{s.cycle=cycle;s.sreg=sreg;this.store(s,p,v);cycle=s.cycle;sreg=s.sreg;limit=0;}}}break;
     case 47/*STXD*/:{const w=(m[26]|m[27]<<8)-1&0xffff,v=m[x];cycle++;m[26]=w;m[27]=w>>8;{const p=w;if(p>=edge&&p<size)m[p]=v;else{s.cycle=cycle;s.sreg=sreg;this.store(s,p,v);cycle=s.cycle;sreg=s.sreg;limit=0;}}}break;
     case 48/*PUSH*/:cycle++;this.push(s,m[x]);break;
     case 49/*COM*/:{const r=~m[x]&255;m[x]=r;sreg=sreg&~(S|V|N|Z)|logic(r)|C;}break;
     case 50/*NEG*/:{const l=m[x],r=-l;m[x]=r;sreg=sreg&(I|T)|sign(taken(0,l,r));}break;
     case 51/*SWAP*/:m[x]=m[x]>>4|m[x]<<4;break;
     case 52/*INC*/:{const r=m[x]+1&255;m[x]=r;sreg=sreg&~(S|V|N|Z)|sign((r?0:Z)|(r&128?N:0)|(r===128?V:0));}break;
     case 53/*ASR*/:{const l=m[x],r=l>>1|l&128;m[x]=r;sreg=turned(sreg,r,l&1);}break;
     case 54/*LSR*/:{const l=m[x],r=l>>1;m[x]=r;sreg=turned(sreg,r,l&1);}break;
     case 55/*ROR*/:{const l=m[x],r=l>>1|(sreg&C)<<7;m[x]=r;sreg=turned(sreg,r,l&1);}break;
     case 56/*BSET*/:if(x===7){if(!(sreg&I)){s.check=2;limit=0;}}sreg|=1<<x;break;
     case 57/*BCLR*/:sreg&=~(1<<x);break;
     case 58/*RET*/:pc=this.popped(s);cycle+=wide?4:3;break;
     case 59/*RETI*/:pc=this.popped(s);cycle+=wide?4:3;sreg|=I;s.check=2;limit=0;break;
     case 60/*SLEEP*/:s.cycle=cycle;s.sreg=sreg;if(this.units?.sleeps(s))s.asleep=true;limit=0;break;
     case 61/*WDR*/:s.cycle=cycle;s.sreg=sreg;this.units?.calm(s);limit=0;break;
     case 62/*LPM0*/:m[0]=flash[m[30]|m[31]<<8]??255;cycle+=2;break;
     case 63/*ELPM0*/:m[0]=flash[m[30]|m[31]<<8|m[0x5b]<<16]??255;cycle+=2;break;
     case 64/*SPM*/:break;
     case 65/*IJMP*/:pc=m[30]|m[31]<<8;cycle++;break;
     case 66/*EIJMP*/:pc=m[30]|m[31]<<8|m[0x5c]<<16;cycle++;break;
     case 67/*ICALL*/:this.pushed(s,pc);cycle+=wide?3:2;pc=m[30]|m[31]<<8;break;
     case 68/*EICALL*/:this.pushed(s,pc);cycle+=3;pc=m[30]|m[31]<<8|m[0x5c]<<16;break;
     case 69/*DEC*/:{const r=m[x]-1&255;m[x]=r;sreg=sreg&~(S|V|N|Z)|sign((r?0:Z)|(r&128?N:0)|(r===127?V:0));}break;
     case 70/*JMP*/:pc=x;cycle+=2;if(x===at&&!s.check){const idle=Math.min(until,s.next);if(idle>cycle+6)cycle+=Math.floor((idle-cycle)/3)*3;}break;
     case 71/*CALL*/:this.pushed(s,pc+1);cycle+=wide?4:3;pc=x;break;
     case 72/*ADIW*/:{const l=m[x]|m[x+1]<<8,r=l+y&0xffff;m[x]=r;m[x+1]=r>>8;sreg=sreg&~(S|V|N|Z|C)|sign((r?0:Z)|(r&0x8000?N:0)|(~l&r&0x8000?V:0)|(l&~r&0x8000?C:0));cycle++;}break;
     case 73/*SBIW*/:{const l=m[x]|m[x+1]<<8,r=l-y&0xffff;m[x]=r;m[x+1]=r>>8;sreg=sreg&~(S|V|N|Z|C)|sign((r?0:Z)|(r&0x8000?N:0)|(l&~r&0x8000?V:0)|(~l&r&0x8000?C:0));cycle++;}break;
     case 74/*CBI*/:cycle++;s.cycle=cycle;s.sreg=sreg;if(!this.units?.bit(s,x,y,false))this.store(s,x,this.load(s,x)&~y);cycle=s.cycle;limit=0;break;
     case 75/*SBIC*/:s.cycle=cycle;s.sreg=sreg;if(!(this.load(s,x)&y)){const n=1+long[pc];pc+=n;cycle+=n;}break;
     case 76/*SBI*/:cycle++;s.cycle=cycle;s.sreg=sreg;if(!this.units?.bit(s,x,y,true))this.store(s,x,this.load(s,x)|y);cycle=s.cycle;limit=0;break;
     case 77/*SBIS*/:s.cycle=cycle;s.sreg=sreg;if(this.load(s,x)&y){const n=1+long[pc];pc+=n;cycle+=n;}break;
     case 78/*MUL*/:{const p=m[x]*m[y];m[0]=p;m[1]=p>>8;sreg=sreg&~(C|Z)|p>>15|(p?0:Z);cycle++;}break;
     case 79/*IN*/:s.cycle=cycle;s.sreg=sreg;m[x]=this.load(s,y);break;
     case 80/*OUT*/:s.cycle=cycle;s.sreg=sreg;this.store(s,y,m[x]);cycle=s.cycle;sreg=s.sreg;limit=0;break;
     case 81/*RJMP*/:pc+=x;cycle++;
      // A program that waits here for ever, or for an interrupt, does not have to be run turn by turn.
      if(x===-1&&!s.check){const idle=Math.min(until,s.next);if(idle>cycle+4)cycle+=Math.floor((idle-cycle)/2)*2;}break;
     case 82/*RCALL*/:this.pushed(s,pc);cycle+=wide?3:2;pc+=x;break;
     case 83/*LDI*/:m[x]=y;break;
     case 84/*BRBS*/:if(sreg&x){pc+=y;cycle++;}break;
     case 85/*BRBC*/:if(!(sreg&x)){pc+=y;cycle++;if(x===2&&y<-1&&!s.check&&turns.has(at))cycle=this.hurry(s,at,cycle,until);}break;
     case 86/*BLD*/:m[x]=sreg&T?m[x]|y:m[x]&~y;break;
     case 87/*BST*/:sreg=m[x]&y?sreg|T:sreg&~T;break;
     case 88/*SBRC*/:if(!(m[x]&y)){const n=1+long[pc];pc+=n;cycle+=n;}break;
     case 89/*SBRS*/:if(m[x]&y){const n=1+long[pc];pc+=n;cycle+=n;}break;
     case 90/*BREAK*/:break;
     default:pc=at;cycle--;s.error=at>=words?'el programa se fue más allá de su final':`instrucción desconocida en 0x${(2*at).toString(16)}`;s.stop=true;limit=0;
    }
    if(pc<0||pc>words){const all=this.chip.flash>>1;pc=(pc%all+all)%all;}
   }while(cycle<limit);
  }
  s.pc=pc;s.cycle=cycle;s.sreg=sreg;return s;
 }
}
