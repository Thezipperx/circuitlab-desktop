// Programas de C al azar, sin comportamiento indefinido: mezclan los tipos, los campos de bits, los punteros y las cuentas en los que
// un compilador se equivoca sin avisar. El mismo número da siempre el mismo programa.
export function rng(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
export function program(seed,main='void app_main(void)'){
 const r=rng(seed*7919+13),int=n=>Math.floor(r()*n),pick=l=>l[int(l.length)],chance=p=>r()<p;
 const IT=['signed char','unsigned char','short','unsigned short','int','unsigned','long long','unsigned long long','_Bool','char'],FT=['float','double'],T=()=>pick(IT);
 const lit=()=>pick([()=>String(int(10)),()=>String(int(300)),()=>'0x'+int(2**31).toString(16)+'u',()=>'-'+int(40000),()=>int(2**31)+'',()=>int(2**31)+'LL',()=>"'"+String.fromCharCode(97+int(26))+"'",()=>'0x'+int(65536).toString(16),()=>'~'+int(99),()=>'0x8000000000000000ULL'])();
 let out='#include <stdio.h>\n#include <string.h>\n#include <stdint.h>\n#include <stddef.h>\n';let n=0;
 // structs
 const structs=[];for(let i=0;i<3;i++){const f=[],k=2+int(5);for(let j=0;j<k;j++){const w=r(),name='f'+j;if(w<.4){const t=pick(['int','unsigned char','short','signed char','unsigned short','unsigned','unsigned','long long','unsigned long long']),most={'int':32,'unsigned':32,'unsigned char':8,'short':16,'signed char':8,'unsigned short':16,'long long':64,'unsigned long long':64}[t];f.push({name,t,bits:1+int(most)});if(chance(.2))f.push({name:null,t,bits:int(5)});}else if(w<.55)f.push({name,t:T(),arr:2+int(3)});else if(w<.65&&structs.length)f.push({name,t:'struct '+pick(structs).name,st:true});else f.push({name,t:T()});}
  const union=chance(.12),s={name:'S'+i,f,packed:chance(.2),union};if(union)for(const q of f)if(q.t==='_Bool')q.t='char';if(union&&f.some(q=>q.st))s.union=false;structs.push(s);out+=`${s.union?'union':'struct'} ${s.name}{${f.map(q=>`${q.t}${q.name?' '+q.name:''}${q.bits!==undefined?':'+q.bits:''}${q.arr?`[${q.arr}]`:''};`).join('')}}${s.packed?'__attribute__((packed))':''};\n`;out=out.replaceAll(`struct ${s.name} `,`${s.union?'union':'struct'} ${s.name} `);}
 const kind=s=>s.union?'union ':'struct ';for(const s of structs)for(const q of s.f)if(q.st){q.s=structs.find(o=>'struct '+o.name===q.t);q.t=kind(q.s)+q.s.name;}out=out.split('\n').map(l=>{for(const s of structs)if(s.union)l=l.replaceAll('struct '+s.name+' ','union '+s.name+' ');return l;}).join('\n');
 const vars=[];// {e, t, w}
 const fields=(base,s,d=0)=>s.f.filter(q=>q.name).flatMap(q=>q.st?(d<2?fields(base+'.'+q.name,q.s,d+1):[]):q.arr?[{e:`${base}.${q.name}[I]`,n:q.arr}]:[{e:`${base}.${q.name}`,bits:q.bits}]);
 const globals=[];for(let i=0;i<6;i++){const t=T();globals.push({e:'g'+i});out+=`${t} g${i}=${lit()};\n`;}
 for(let i=0;i<2;i++){const t=T(),k=pick([2,3,4,8]);globals.push({e:`a${i}[I]`,n:k});out+=`${t} a${i}[${k}]={${Array.from({length:1+int(k)},()=>lit()).join(',')}};\n`;}
 {const t=T();globals.push({e:'m[I][J]',n:3,m:2});out+=`${t} m[3][2]={{${lit()},${lit()}},{${lit()}},[2]={[1]=${lit()}}};\n`;}
 structs.forEach((s,i)=>{const own=s.f.filter(q=>q.name&&!q.st&&!q.arr);out+=`${kind(s)}${s.name} s${i}${own.length&&!s.union?`={.${own.at(-1).name}=${lit()}${own.length>1?`,.${own[0].name}=${lit()}`:''}}`:''};\n`;globals.push(...fields('s'+i,s));});
 for(let i=0;i<2;i++){out+=`${pick(FT)} d${i}=${(r()*200-100).toFixed(2)};\n`;}
 let scope=[...globals];
 const place=v=>v.e.replace('[I]',v.n?`[${v.n===3?`(unsigned)(${simple()})%3`:`(${simple()})&${v.n===8?7:v.n===4?3:1}`}]`:'').replace('[J]',()=>`[(${simple()})&1]`);
 function simple(){const s=scope.filter(v=>!v.n);return chance(.6)&&s.length?pick(s).e:String(int(50));}
 function expr(d=0){if(d>3||chance(.2))return chance(.65)?place(pick(scope)):lit();const a=()=>expr(d+1);
  return pick([()=>`(${a()}+${a()})`,()=>`(${a()}-${a()})`,()=>`(${a()}*${a()})`,()=>`(${a()}/((${a()})|1))`.replace('|1))','|1))'),()=>{const x=a();return `(${x}%((unsigned)(${a()})|1u))`;},()=>`(${a()}&${a()})`,()=>`(${a()}|${a()})`,()=>`(${a()}^${a()})`,()=>`((${a()})<<((${a()})&7))`,()=>`((${a()})>>((${a()})&7))`,()=>`(${a()}<${a()})`,()=>`(${a()}==${a()})`,()=>`(${a()}>=${a()})`,()=>`(${a()}&&${a()})`,()=>`(${a()}||${a()})`,()=>`(${a()}?${a()}:${a()})`,()=>`(${T()})(${a()})`,()=>`(-(${a()}))`,()=>`(~(${a()}))`,()=>`(!${a()})`,()=>`(int)sizeof(${pick(structs.map(s=>kind(s)+s.name))})`,()=>`(${a()},${a()})`,()=>`(+(${a()}))`])();}
 const guard=e=>e;
 function stmt(d,loop,ind){const p=' '.repeat(ind),lv=()=>place(pick(scope.filter(v=>!v.ro)));const k=r();
  if(k<.33)return `${p}${lv()}=${expr()};\n`;
  if(k<.5){const op=pick(['+=','-=','*=','&=','|=','^=','<<=','>>=','/=','%=']);const e=expr(1);return `${p}${lv()}${op}${/<<|>>/.test(op)?`(${e})&7`:op==='/='?`((${e})|1)`:op==='%='?`((unsigned)(${e})|1u)`:e};\n`;}
  if(k<.58)return `${p}${pick(['++','--'])}${lv()};\n`;if(k<.63)return `${p}${pick(scope.filter(v=>!v.ro&&!v.n)).e}=${place(pick(scope))}${pick(['++','--'])};\n`.replace(/^(\s*)(.+?)=(.+?)(\+\+|--);/,(m,s,l,q,o)=>l===q?`${s}${l}${o};`:`${s}{long long z=${q}${o};X(z);}`);
  if(d>2)return `${p}X(${expr()});\n`;
  if(k<.73)return `${p}if(${expr()}){\n${body(d+1,loop,ind+1)}${p}}${chance(.5)?`else{\n${body(d+1,loop,ind+1)}${p}}`:''}\n`;
  if(k<.81){const v='i'+n++;scope.push({e:v,ro:true});const b=body(d+1,true,ind+1);scope=scope.filter(q=>q.e!==v);return `${p}for(int ${v}=${int(3)};${v}<${2+int(5)};${v}++){\n${b}${p}}\n`;}
  if(k<.87){const c=[...new Set(Array.from({length:3},()=>int(8)))];return `${p}switch((${expr()})&7){\n${c.map((x,i)=>`${p}case ${x}:\n${body(d+1,false,ind+1)}${chance(.6)?p+' break;\n':''}`).join('')}${p}default:\n${body(d+1,false,ind+1)}${p}}\n`;}
  if(k<.92){const v='l'+n++,t=T();const b=()=>{scope.push({e:v});const x=body(d+1,loop,ind+1);scope=scope.filter(q=>q.e!==v);return x;};return `${p}{${chance(.2)?'static ':''}${t} ${v}=${lit()};\n${b()}${p} X(${v});}\n`;}
  if(k<.95&&loop)return `${p}if(${expr(2)})${pick(['break','continue'])};\n`;
  if(k<.975){const i=int(structs.length);return `${p}{${kind(structs[i])}${structs[i].name} t=s${i},*q=&t;*q=s${i};s${i}=f${i}(*q);}\n`;}
  return `${p}d${int(2)}=(${pick(FT)})(${pick(['d0','d1'])}*${(r()*2).toFixed(3)}+(int)(short)(${expr(2)}));\n`;}
 function body(d,loop,ind){return Array.from({length:1+int(3)},()=>stmt(d,loop,ind)).join('');}
 out+='static unsigned long long H=1469598103934665603ULL;static int K;\nstatic void X(long long v){H=(H^(unsigned long long)v)*1099511628211ULL;if(K++<60)printf("%lld\\n",v);}\n';
 structs.forEach((s,i)=>{const own=fields('p',s).filter(v=>!v.n);out+=`${kind(s)}${s.name} f${i}(${kind(s)}${s.name} p){${own.length?`${pick(own).e}+=${lit()};`:''}return p;}\n`;});
 const save=scope;for(let i=0;i<2;i++){const t=T(),a=T(),b=T();scope=[...globals.filter(v=>!v.n).map(v=>({...v})),{e:'x'},{e:'y'}];out+=`${t} h${i}(${a} x,${b} y){\n${body(1,false,1)} return ${expr()};\n}\n`;}scope=save;
 out+=`${main}{\n ${structs.map((s,i)=>`X(sizeof s${i});`).join('')}\n`;for(let i=0;i<9;i++){out+=stmt(0,false,1);if(chance(.3))out+=` {long long z=h${int(2)}(${simple()},${simple()});X(z);}\n`;}
 for(const v of globals)out+=v.m?` for(int i=0;i<3;i++)for(int j=0;j<2;j++)X(m[i][j]);\n`:v.n?` for(int i=0;i<${v.n};i++)X(${v.e.replace('[I]','[i]')});\n`:` X(${v.e});\n`;
 out+=' printf("%.6g %.9g\\n",(double)d0,(double)d1);printf("%llx fin\\n",H);\n}\n';return out.replace(/-(?=-\d)/g,'- ');
}
