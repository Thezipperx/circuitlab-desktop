// Sketches al azar, sin comportamiento indefinido. El mismo número da siempre el mismo sketch.
import {rng} from './programas.mjs';
// A sketch without anything undefined; the same text is C++ for the reference.
export function sketch(seed,avr=false){
 const r=rng(seed*104729+7),int=n=>Math.floor(r()*n),pick=l=>l[int(l.length)],chance=p=>r()<p;
 const IT=['int8_t','uint8_t','byte','short','unsigned short','int','unsigned int','long','unsigned long','uint16_t','int16_t','uint32_t','int32_t','bool','char','unsigned char'],T=()=>pick(IT);
 const lit=()=>pick([()=>String(int(10)),()=>String(int(300)),()=>'0x'+int(2**32).toString(16),()=>'-'+int(30000),()=>int(2**31)+'',()=>int(2**31)+'L',()=>int(60000)+'U',()=>int(2**32)+'UL',()=>"'"+String.fromCharCode(97+int(26))+"'",()=>'0x'+int(65536).toString(16),()=>'~'+int(99),()=>pick(['true','false']),()=>'0b'+int(256).toString(2)])();
 let n=0,out='';const globals=[];for(let i=0;i<6;i++){const t=T();out+=`${t} g${i}=(${T()})(${lit()});\n`;globals.push({e:'g'+i,b:t==='bool'});}
 for(let i=0;i<2;i++){const k=pick([2,4,8]),t=T();out+=`${t} a${i}[${k}]={${Array.from({length:1+int(k)},()=>`(${t})(${lit()})`).join(',')}};\n`;globals.push({e:`a${i}[I]`,n:k});}
 {const t=T();out+=`${t} m[3][2]={{(${t})(${lit()}),(${t})(${lit()})},{(${t})(${lit()}),1},{2,3}};\n`;globals.push({e:'m[I][J]',n:3,m:2});}
 out+=`float d0=${(r()*200-100).toFixed(2)};\nfloat d1=${(r()*20-10).toFixed(2)};\nstruct P{int8_t a;unsigned int b;long c;bool d;};\nP p={-5,40000u,-70000,true};\n`;for(const f of 'abcd')globals.push({e:'p.'+f});
 let scope=[...globals];const simple=()=>{const s=scope.filter(v=>!v.n);return chance(.6)?pick(s).e:String(int(50));};
 const place=v=>v.e.replace('[I]',()=>v.n?`[${v.n===3?`(unsigned int)(${simple()})%3`:`(${simple()})&${v.n-1}`}]`:'').replace('[J]',()=>`[(${simple()})&1]`);
 function expr(d=0){if(d>3||chance(.2))return chance(.65)?place(pick(scope)):lit();const a=()=>expr(d+1);
  return pick([()=>`(${a()}+${a()})`,()=>`(${a()}-${a()})`,()=>`(${a()}*${a()})`,()=>`(${a()}/((${a()})|1))`,()=>`(${a()}%((${a()})|1))`,()=>`(${a()}&${a()})`,()=>`(${a()}|${a()})`,()=>`(${a()}^${a()})`,()=>`((${a()})<<((${a()})&7))`,()=>`((${a()})>>((${a()})&7))`,()=>`(${a()}<${a()})`,()=>`(${a()}==${a()})`,()=>`(${a()}>=${a()})`,()=>`(${a()}&&${a()})`,()=>`(${a()}||${a()})`,()=>`(${a()}?${a()}:${a()})`,()=>`(${T()})(${a()})`,()=>`(-(${a()}))`,()=>`(~(${a()}))`,()=>`(!${a()})`,()=>`sizeof(${T()})`,()=>`max((long)(${simple()}),(long)(${simple()}))`,()=>`constrain((long)${simple()},-20L,90L)`,()=>`bitRead(${simple()},${int(8)})`,()=>`highByte(${simple()})`,()=>`lowByte(${simple()})`,()=>`map((long)(${simple()})&1023,0,1023,${int(50)},${100+int(200)})`,()=>`abs((long)(${simple()}))`,()=>`word((byte)(${simple()}),(byte)(${simple()}))`])();}
 function stmt(d,loop,ind){const p=' '.repeat(ind),lv=()=>place(pick(scope.filter(v=>!v.ro)));const k=r();
  if(k<.33)return `${p}${lv()}=${expr()};\n`;
  if(k<.5){const op=pick(['+=','-=','*=','&=','|=','^=','<<=','>>=','/=','%=']);const e=expr(1);return `${p}${lv()}${op}${/<<|>>/.test(op)?`(${e})&7`:op==='/='||op==='%='?`((${e})|1)`:e};\n`;}
  if(k<.6)return `${p}${pick(['++','--'])}${pick([...scope.filter(v=>!v.ro&&!v.n&&v.e!=='p.d'&&!v.b),{e:'p.c'}]).e.replace('[I]','[1]').replace('[J]','[0]')};\n`;
  if(k<.64)return `${p}X(${pick(scope.filter(v=>!v.ro&&!v.n&&v.e!=='p.d')).e}${pick(['++','--'])});\n`;
  if(d>2)return `${p}X(${expr()});\n`;
  if(k<.73)return `${p}if(${expr()}){\n${body(d+1,loop,ind+1)}${p}}${chance(.5)?`else{\n${body(d+1,loop,ind+1)}${p}}`:''}\n`;
  if(k<.81){const v='i'+n++;scope.push({e:v,ro:true});const b=body(d+1,true,ind+1);scope=scope.filter(q=>q.e!==v);return `${p}for(int ${v}=${int(3)};${v}<${2+int(5)};${v}++){\n${b}${p}}\n`;}
  if(k<.87){const c=[...new Set(Array.from({length:3},()=>int(8)))];return `${p}switch((${expr()})&7){\n${c.map(x=>`${p}case ${x}:\n${body(d+1,false,ind+1)}${chance(.6)?p+' break;\n':''}`).join('')}${p}default:\n${body(d+1,false,ind+1)}${p}}\n`;}
  if(k<.93){const v='l'+n++;scope.push({e:v,b:true});const b=body(d+1,loop,ind+1);scope=scope.filter(q=>q.e!==v);const t=T();return `${p}{${chance(.2)?'static ':''}${t} ${v}=(${t})(${lit()});\n${b}${p} X(${v});}\n`;}
  if(k<.95&&loop)return `${p}if(${expr(2)})${pick(['break','continue'])};\n`;
  return `${p}d${int(2)}=(float)(${pick(['d0','d1'])}*${(r()*2).toFixed(3)}f)+(int)(int8_t)(${expr(2)});\n`;}
 function body(d,loop,ind){return Array.from({length:1+int(3)},()=>stmt(d,loop,ind)).join('');}
 const keep=scope;for(let i=0;i<2;i++){scope=[...globals.filter(v=>!v.n),{e:'x',b:true},{e:'y',b:true}];out+=`${T()} h${i}(${T()} x,${T()} y){\n${body(1,false,1)} return ${expr()};\n}\n`;}scope=keep;
 out+='void setup(){\nSerial.begin(115200);\n';for(let i=0;i<9;i++){out+=stmt(0,false,1);if(chance(.3))out+=` X(h${int(2)}(${simple()},${simple()}));\n`;}
 for(const v of globals)out+=v.m?` for(int i=0;i<3;i++)for(int j=0;j<2;j++)X(m[i][j]);\n`:v.n?` for(int i=0;i<${v.n};i++)X(${v.e.replace('[I]','[i]')});\n`:` X(${v.e});\n`;
 out+=' X((long)(d0*10));X((long)(d1*10));\n Serial.println("fin");\n}\nvoid loop(){}\n';return out;
}
export const HEAD_SKETCH='int K=0;\nvoid X(long v){if(K++<150)Serial.println(v);}\n';
export const HEAD_CPP=`#include <stdint.h>
#include <stdio.h>
typedef uint8_t byte;typedef bool boolean;
#define max(a,b) ((a)>(b)?(a):(b))
#define constrain(a,l,h) ((a)<(l)?(l):((a)>(h)?(h):(a)))
#define bitRead(v,b) (((v)>>(b))&1)
#define highByte(w) ((uint8_t)((w)>>8))
#define lowByte(w) ((uint8_t)((w)&0xff))
#define abs(x) ((x)>0?(x):-(x))
static long map(long x,long a,long b,long c,long d){return (x-a)*(d-c)/(b-a)+c;}
static uint16_t word(byte h,byte l){return ((unsigned)h<<8)|l;}
struct S_{void begin(long){}void println(const char*t){printf("%s\\n",t);}void println(long v){printf("%ld\\n",v);}}Serial;
int K=0;void X(long v){if(K++<150)Serial.println(v);}
`;
