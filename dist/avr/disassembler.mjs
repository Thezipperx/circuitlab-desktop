// The way back: from the memory of a chip to the text of its instructions, as Atmel writes them.
import {OP,nameOf,decode} from './core.mjs';

const FLAGS='cznvshti',plain=new Set(['NOP','RET','RETI','IJMP','EIJMP','ICALL','EICALL','SLEEP','WDR','SPM','BREAK']),near={LDXI:['ld','X+'],LDXD:['ld','-X'],LDX:['ld','X'],LDYI:['ld','Y+'],LDYD:['ld','-Y'],LDZI:['ld','Z+'],LDZD:['ld','-Z'],STXI:['st','X+'],STXD:['st','-X'],STX:['st','X'],STYI:['st','Y+'],STYD:['st','-Y'],STZI:['st','Z+'],STZD:['st','-Z']};
const pairs=new Set(['ADD','ADC','SUB','SBC','AND','OR','EOR','CP','CPC','CPSE','MOV','MUL','MULS','MULSU','FMUL','FMULS','FMULSU','MOVW']),bytes=new Set(['CPI','SUBI','SBCI','ORI','ANDI','LDI']),singles=new Set(['COM','NEG','SWAP','INC','DEC','ASR','LSR','ROR','PUSH','POP']);
const hex=(v,n=2)=>'0x'+v.toString(16).toUpperCase().padStart(n,'0'),bitOf=mask=>Math.log2(mask);
/** The names of the registers of a chip by their address in memory. */
export function registerNames(chip){const out=new Map();for(const [name,at]of Object.entries(chip.registers))if(!out.has(at)||/[LH]$/.test(name)&&chip.registers[name.slice(0,-1)]!==undefined)out.set(at,name);return out;}
/** One instruction: {text, words, name}. `labels` gives names to places of the program. */
export function instructionAt(code,i,{names=new Map(),labels=new Map()}={}){
 const name=nameOf(code.op[i]),a=code.a[i],b=code.b[i],low=name.toLowerCase(),place=k=>labels.get(k)??hex(k,4),io=at=>names.get(at)??hex(at-32),memory=at=>names.get(at)??hex(at,4),done=(text,words=1)=>({text,words,name});
 if(name==='BAD')return done('.dw '+hex(code.word?.(i)??0xffff,4));if(plain.has(name))return done(name==='SPM'&&code.word?.(i)===0x95f8?'spm Z+':low);
 if(pairs.has(name)){const twin={ADD:'lsl',ADC:'rol',AND:'tst',EOR:'clr'}[name];return a===b&&twin?done(`${twin} r${a}`):done(`${low} r${a}, r${b}`);}
 if(bytes.has(name))return done(`${low} r${a}, ${hex(b)}`);if(singles.has(name))return done(`${low} r${a}`);if(near[name]){const [op,p]=near[name];return done(op==='ld'?`ld r${a}, ${p}`:`st ${p}, r${a}`);}
 switch(name){
  case 'ADIW':case 'SBIW':return done(`${low} r${a}, ${b}`);
  case 'LDDZ':case 'LDDY':{const p=name[3];return done(b?`ldd r${a}, ${p}+${b}`:`ld r${a}, ${p}`);}case 'STDZ':case 'STDY':{const p=name[3];return done(b?`std ${p}+${b}, r${a}`:`st ${p}, r${a}`);}
  case 'LDS':return done(`lds r${a}, ${memory(b)}`,2);case 'STS':return done(`sts ${memory(b)}, r${a}`,2);
  case 'LPM0':return done('lpm');case 'ELPM0':return done('elpm');case 'LPM':case 'ELPM':return done(`${low} r${a}, Z`);case 'LPMI':case 'ELPMI':return done(`${low.slice(0,-1)} r${a}, Z+`);
  case 'IN':return done(`in r${a}, ${io(b)}`);case 'OUT':return done(`out ${io(b)}, r${a}`);
  case 'SBI':case 'CBI':case 'SBIC':case 'SBIS':return done(`${low} ${io(a)}, ${bitOf(b)}`);
  case 'BST':case 'BLD':case 'SBRC':case 'SBRS':return done(`${low} r${a}, ${bitOf(b)}`);
  case 'BSET':return done('se'+FLAGS[a]);case 'BCLR':return done('cl'+FLAGS[a]);
  case 'BRBS':return done(`${['brcs','breq','brmi','brvs','brlt','brhs','brts','brie'][bitOf(a)]} ${place(i+1+b)}`);case 'BRBC':return done(`${['brcc','brne','brpl','brvc','brge','brhc','brtc','brid'][bitOf(a)]} ${place(i+1+b)}`);
  case 'RJMP':case 'RCALL':return done(`${low} ${place(i+1+a)}`);case 'JMP':case 'CALL':return done(`${low} ${place(a)}`,2);
 }
 return done(low);
}
/** The code of a memory with its words at hand, as `instructionAt` takes it. */
export function codeOf(flash,machine){const code=machine?.code??decode(flash);return {...code,word:i=>flash[2*i]|flash[2*i+1]<<8};}
/** The whole program as text: each place with its words and its instruction, and a name for whatever is jumped to. */
export function listing(flash,size,chip,{most=4000}={}){
 const code=codeOf(flash),names=registerNames(chip),labels=new Map(),end=Math.min(size>>1,most),rows=[],first=/^r?jmp 0x([0-9A-F]+)$/.exec(instructionAt(code,0,{names}).text);
 if(first&&parseInt(first[1],16)>=chip.vectors.length*chip.vectorWords)chip.vectors.forEach((name,i)=>{if(i&&name!=='-'&&i*chip.vectorWords<end)labels.set(i*chip.vectorWords,`__vector_${name}`);});
 const found=new Set();for(let i=0;i<end;){const q=instructionAt(code,i,{names}),to=/(?:^|\s)(?:r?jmp|r?call|br\w\w)\s+0x([0-9A-F]{4})$/.exec(q.text);if(to)found.add(parseInt(to[1],16));i+=q.words;}
 for(const at of [...found].sort((a,b)=>a-b))if(!labels.has(at))labels.set(at,`L_${at.toString(16).toUpperCase().padStart(4,'0')}`);
 for(let i=0;i<end;){const q=instructionAt(code,i,{names,labels}),words=Array.from({length:q.words},(_,k)=>(flash[2*(i+k)]|flash[2*(i+k)+1]<<8).toString(16).toUpperCase().padStart(4,'0')).join(' ');if(labels.has(i))rows.push(`${labels.get(i)}:`);rows.push(`${i.toString(16).toUpperCase().padStart(4,'0')}  ${words.padEnd(9)}  ${q.text}`);i+=q.words;}
 if(size>>1>most)rows.push(`… y ${(size>>1)-most} palabras más`);return rows.join('\n');
}
export {OP};
