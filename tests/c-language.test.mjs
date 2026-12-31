// The compiler of C, against the real ones: the programs of tests/c-programs were compiled by avr-gcc 7.3 for the AVR, and by
// gcc for 32 bits, and here they have to write the same. The numbers and decimals are expressions made at random.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {compileForAvr} from '../dist/avr/c.mjs';import {compileForEsp} from '../dist/esp/c.mjs';import {Compiler} from '../dist/c/compiler.mjs';import {Preprocessor} from '../dist/c/tokens.mjs';
const file=n=>fs.readFileSync(new URL('./c-programs/'+n,import.meta.url),'utf8').replaceAll('\r','');
const onAvr=(source,board='arduino',most=3e7)=>{const {machine}=compileForAvr(source,board,{}),s=machine.start({watch:machine.units.ports.map(()=>0)});while(s.cycle<most&&!s.error&&!/fin\r?\n$/.test(s.text))machine.run(s,s.cycle+200000);return s;};
const onEsp=(source,board='esp32',time=60)=>{const {machine}=compileForEsp(source,board),s=machine.start({watch:machine.units.ports.map(()=>0)});let text='';const {units}=machine,send=units.send;units.send=function(s,n,b){if(n===0)text+=String.fromCharCode(...b);send.call(this,s,n,b);};while(s.cycle<time*160e6&&!s.error&&s.tasks.some(t=>t&&t.state!=='idle'))machine.run(s,s.cycle+1.6e6);s.all=text.replaceAll('\r','');return s;};
for(const name of ['language','fields','bitfields','numbers','decimals','rules']){
 test(`C en AVR, como avr-gcc: ${name}`,()=>assert.equal(onAvr(file(`avr-${name}.c`),/numbers|decimals/.test(name)?'arduinomega':'arduino').text.replaceAll('\r',''),file(`avr-${name}.txt`)));
 test(`C en 32 bits, como gcc: ${name}`,()=>assert.equal(onEsp(file(`esp-${name}.c`)).all,file(`esp-${name}.txt`)));
}
const main='void app_main(void)',said=body=>onEsp(`#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\n${body.replace(/\}$/,"printf(\"\\n\");}")}`).all.trim();
test('la biblioteca hace lo que dice el estándar',()=>{
 assert.equal(said(`${main}{char b[40]="  -42abc",*e;long v=strtol(b,&e,10);printf("%ld %s %d ",v,e,atoi("0x1f"));printf("%.3f %d ",strtod("2.5e-1x",&e),*e);char*t=strtok(strcpy(b,"uno,dos;;tres"),",;");while(t){printf("[%s]",t);t=strtok(NULL,",;");}}`),'-42 abc 0 0.250 120 [uno][dos][tres]');
 assert.equal(said(`static int por(const void*a,const void*b){return *(const int*)a-*(const int*)b;}${main}{int v[]={5,-3,9,0,2},k=9;qsort(v,5,sizeof*v,por);for(int i=0;i<5;i++)printf("%d ",v[i]);int*p=bsearch(&k,v,5,sizeof*v,por);printf("%d ",(int)(p-v));int a,b;char c[9];printf("%d %d %d %s",sscanf("12,ff hola","%d,%x %s",&a,&b,c),a,b,c);}`),'-3 0 2 5 9 4 3 12 255 hola');
 assert.equal(said(`${main}{printf("%05.1f|%-6s|%+d|%#x|%e|%g|%g|%lld|%c|%5.2s|%%",3.14159,"ab",7,255,12345.678,1e-5,1e10,-(1LL<<40),'z',"abc");}`),'003.1|ab    |+7|0xff|1.234568e+04|1e-05|1e+10|-1099511627776|z|   ab|%');
 assert.equal(said(`${main}{char*p=malloc(8),*q=malloc(8);strcpy(p,"hola");p=realloc(p,100);printf("%s %d ",p,p!=q);free(q);free(p);int*c=calloc(4,4);printf("%d ",c[3]);char b[8];printf("%d ",snprintf(b,sizeof b,"%d",123456789));printf("%s",b);}`),'hola 1 0 9 1234567');
});
test('el preprocesador arma lo mismo que cpp',()=>{
 const run=(text,headers={})=>new Preprocessor({headers:n=>headers[n]}).run(text).map(t=>t.k==='str'?JSON.stringify(String.fromCharCode(...t.v)):t.v).join(' ');
 assert.equal(run('#define F(x,...) f(x,##__VA_ARGS__)\nF(1) F(1,2,3)'),'f ( 1 ) f ( 1 , 2 , 3 )');assert.equal(run('#define A B\n#define B A 1\nA'),'A 1');assert.equal(run('#define S(x) #x\n#define X(x) S(x)\n#define N 4\nS(N) X(N) S(a  "b")'),'"N" "4" "a \\"b\\""');
 assert.equal(run('#if defined(Q) || 3*2>5 && !0\nsi\n#elif 1\nno\n#else\nno\n#endif'),'si');assert.equal(run('#include "a.h"\n#include "a.h"\nN',{'a.h':'#ifndef H\n#define H\n#define N 7\nuna\n#endif'}),'una 7');assert.equal(run('#define G(a,b) a##b\nG(x,1) G(,y) /* z\n */ fin // no'),'x1 y fin');
});
test('los errores dicen qué está mal y en qué línea',()=>{
 const wrong=(source,what,line)=>assert.throws(()=>compileForAvr(source,'arduino',{}),e=>{assert.match(e.message,what);if(line)assert.equal(e.line,line);return true;});
 wrong('int main(void){\n int a=1\n return a;}',/Se esperaba «;»/,3);wrong('int main(void){\n x=2;}',/No existe «x»/,2);wrong('int main(void){DDRB=1;}',/falta #include <avr\/io.h>/);wrong('#include <avr/io.h>\nint main(void){\n\n _delay_ms(5);}',/falta #include <util\/delay.h>/,4);
 wrong('void setup(){}void loop(){}',/empieza en main/);wrong('int f(int a){return a;}int main(void){f();}',/lleva 1 argumento/);wrong('int main(void){int a[2]={1,2,3};}',/Sobran valores/);wrong('int main(void){const int a=1;a=2;}',/constante/);wrong('struct s{int a;};int main(void){struct s q;q.b=1;}',/no tiene un campo «b»/);wrong('#include <noesta.h>\nint main(void){}',/No existe el archivo noesta.h/,1);
 wrong('int f(void);int main(void){f();}',/nadie la escribió/);wrong('#include <avr/interrupt.h>\nISR(TIMER9_COMPA_vect){}int main(void){}',/no tiene la interrupción/);wrong('char g[3000];int main(void){g[0]=1;}',/tiene 2048/);
});
test('un programa que se pierde se detiene con su línea',()=>{
 const stops=(source,what,line)=>{const s=onEsp(source);assert.match(s.error||'',what);if(line)assert.equal(s.failed,line);};
 stops(`${main}{\n int*p=0;\n *p=1;\n}`,/StoreProhibited.*nulo/,3);stops(`static int f(int n){return n?f(n+1)+1:0;}\n${main}{\n f(1);\n}`,/sin pila/);stops(`#include <stdlib.h>\n${main}{char*p=malloc(4);free(p);free(p);}`,/ya se había liberado/);stops(`${main}{volatile int a=0;\n a=5/a;}`,/dividió por cero/,2);stops(`#include <assert.h>\n${main}{assert(1==2);}`,/1\s?==\s?2/);
});

// ---- One by one, what was not like the real compilers ----
const printed={
 'un literal hexadecimal toma el primer tipo en el que entra (issue 68)':['printf("%d %d %d %d %d",(int)sizeof(0xFFFFFFFF),(int)sizeof(0x0FFFFFFFF),0xFFFFFFFF+1==0,0x0FFFFFFFF+1==0,-1<0xffffffff);','4 4 1 1 0'],
 'un caso se compara en el tipo de su switch, sin perder dígitos (issue 70)':['volatile unsigned v=4294967295U;switch(v){case -1:printf("a");break;default:printf("b");}volatile unsigned long long w=9007199254740993ULL;switch(w){case 9007199254740992ULL:printf("c");break;case 9007199254740993ULL:printf("d");}','ad'],
 'lo que está antes de ?: se calcula una sola vez (issue 71)':['volatile unsigned a=5;printf("%u ",(a++ ?: 2));printf("%u",a);','5 6'],
 'NaN es verdadero en una condición (issue 72)':['volatile double q=NAN;printf("%d %d %d %d",q?1:0,!q,q!=0,(_Bool)q);','1 0 1 1'],
 'fmin y fmax dejan de lado un NaN (issue 73)':['printf("%d %d %.0f %.0f",isnan(fmin(42.0,NAN)),isnan(fmax(NAN,42.0)),fmin(42.0,NAN),fmax(NAN,42.0));','0 0 42 42'],
 'rint y lrint redondean al par (issue 74)':['printf("%ld %ld %ld %ld",lrint(2.5),lrint(-2.5),(long)rint(2.5),(long)rint(-3.5));','2 -2 2 -4'],
 'sscanf entiende %i y los enteros de 64 bits (issue 75)':['int a=-1,b=-1,n=sscanf("0x10 012","%i %i",&a,&b);long long v=0;printf("%d %d %d ",n,a,b);n=sscanf("4294967297","%lld",&v);printf("%d %lld",n,v);','2 16 10 1 4294967297'],
 'strtoul y los suyos se quedan en el límite de su tipo (issue 76)':['printf("%lu %lld %llu",strtoul("4294967296",0,10),strtoll("9223372036854775808",0,10),strtoull("18446744073709551616",0,10));','4294967295 9223372036854775807 18446744073709551615'],
 'printf con precisión cero, con # y con %n (issue 77)':['int a=0;printf("[%.0d] [%#.3o] AB%nCD ",0,7u,&a);printf("%d",a);','[] [007] ABCD 11'],
};
for(const [name,[body,text]]of Object.entries(printed))test(name,()=>assert.equal(said(`#include <math.h>\n${main}{${body}}`),text));
test('#if calcula en 64 bits, con y sin signo (issue 69)',()=>{
 const taken=condition=>said(`#if ${condition}\n#define V 1\n#else\n#define V 0\n#endif\n${main}{printf("%d",V);}`);
 assert.deepEqual(['(1ULL << 40) & (1ULL << 40)','-1 < 1U','-1 < 1','0xFFFFFFFFFFFFFFFF == -1','(2 || 1/0) && 7/2 == 3'].map(taken),['1','0','1','1','1']);assert.throws(()=>said(`#if 1/0\n#endif\n${main}{}`),/cero/);
});
