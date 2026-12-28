// The library of C that every chip has: texts, numbers, memory and mathematics. The headers are written as such; what they
// declare is done here with the memory of the program, and takes about the time that the chip would need.
import {Halt} from './machine.mjs';
import {fixed,exponent,general} from '../values.mjs';

export const headers={
'stdint.h':`typedef signed char int8_t; typedef unsigned char uint8_t; typedef short int16_t; typedef unsigned short uint16_t;
#ifdef __AVR__
typedef long int32_t; typedef unsigned long uint32_t; typedef int intptr_t; typedef unsigned int uintptr_t;
#else
typedef int int32_t; typedef unsigned int uint32_t; typedef int intptr_t; typedef unsigned int uintptr_t;
#endif
typedef long long int64_t; typedef unsigned long long uint64_t; typedef long long intmax_t; typedef unsigned long long uintmax_t;
typedef int8_t int_least8_t; typedef uint8_t uint_least8_t; typedef int16_t int_least16_t; typedef uint16_t uint_least16_t; typedef int32_t int_least32_t; typedef uint32_t uint_least32_t; typedef int8_t int_fast8_t; typedef uint8_t uint_fast8_t; typedef int int_fast16_t; typedef unsigned int uint_fast16_t; typedef int32_t int_fast32_t; typedef uint32_t uint_fast32_t;
#define INT8_MAX 127
#define INT8_MIN (-128)
#define UINT8_MAX 255
#define INT16_MAX 32767
#define INT16_MIN (-32767-1)
#define UINT16_MAX 65535U
#define INT32_MAX 2147483647L
#define INT32_MIN (-2147483647L-1)
#define UINT32_MAX 4294967295UL
#define INT64_MAX 9223372036854775807LL
#define INT64_MIN (-9223372036854775807LL-1)
#define UINT64_MAX 18446744073709551615ULL
#define INT8_C(x) (x)
#define UINT8_C(x) (x)
#define UINT16_C(x) (x##U)
#define UINT32_C(x) (x##UL)
#define UINT64_C(x) (x##ULL)
#define INT64_C(x) (x##LL)
`,
'inttypes.h':`#include <stdint.h>
#define PRId8 "d"
#define PRIu8 "u"
#define PRIx8 "x"
#define PRId16 "d"
#define PRIu16 "u"
#define PRIx16 "x"
#define PRId32 "ld"
#define PRIi32 "li"
#define PRIu32 "lu"
#define PRIx32 "lx"
#define PRIX32 "lX"
#define PRId64 "lld"
#define PRIu64 "llu"
#define PRIx64 "llx"
`,
'stddef.h':`typedef unsigned int size_t; typedef int ptrdiff_t; typedef int wchar_t;
#define NULL ((void*)0)
#define offsetof(t,m) __builtin_offsetof(t,m)
`,
'stdbool.h':`#define bool _Bool
#define true 1
#define false 0
#define __bool_true_false_are_defined 1
`,
'stdarg.h':`typedef unsigned int va_list;
`,
'limits.h':`#define CHAR_BIT 8
#define SCHAR_MIN (-128)
#define SCHAR_MAX 127
#define UCHAR_MAX 255
#define SHRT_MIN (-32767-1)
#define SHRT_MAX 32767
#define USHRT_MAX 65535U
#ifdef __AVR__
#define CHAR_MIN (-128)
#define CHAR_MAX 127
#define INT_MAX 32767
#define UINT_MAX 65535U
#else
#define CHAR_MIN 0
#define CHAR_MAX 255
#define INT_MAX 2147483647
#define UINT_MAX 4294967295U
#endif
#define INT_MIN (-INT_MAX-1)
#define LONG_MAX 2147483647L
#define LONG_MIN (-LONG_MAX-1)
#define ULONG_MAX 4294967295UL
#define LLONG_MAX 9223372036854775807LL
#define ULLONG_MAX 18446744073709551615ULL
`,
'float.h':`#define FLT_MAX 3.40282347e+38F
#define FLT_MIN 1.17549435e-38F
#define FLT_EPSILON 1.19209290e-07F
#define FLT_DIG 6
`,
'string.h':`#include <stddef.h>
size_t strlen(const char*s); char*strcpy(char*d,const char*s); char*strncpy(char*d,const char*s,size_t n); char*strcat(char*d,const char*s); char*strncat(char*d,const char*s,size_t n);
int strcmp(const char*a,const char*b); int strncmp(const char*a,const char*b,size_t n); int strcasecmp(const char*a,const char*b); int strncasecmp(const char*a,const char*b,size_t n); char*strchr(const char*s,int c); char*strrchr(const char*s,int c); char*strstr(const char*s,const char*w); size_t strspn(const char*s,const char*w); size_t strcspn(const char*s,const char*w); char*strpbrk(const char*s,const char*w); char*strtok(char*s,const char*m); char*strtok_r(char*s,const char*m,char**p); size_t strnlen(const char*s,size_t n); size_t strlcpy(char*d,const char*s,size_t n); size_t strlcat(char*d,const char*s,size_t n); char*strdup(const char*s); char*strlwr(char*s); char*strupr(char*s); char*strrev(char*s);
void*memcpy(void*d,const void*s,size_t n); void*memmove(void*d,const void*s,size_t n); void*memset(void*d,int v,size_t n); int memcmp(const void*a,const void*b,size_t n); void*memchr(const void*s,int c,size_t n);
char*strerror(int e);
`,
'strings.h':`#include <string.h>
`,
'ctype.h':`int isalpha(int c); int isdigit(int c); int isalnum(int c); int isspace(int c); int isupper(int c); int islower(int c); int ispunct(int c); int isprint(int c); int isgraph(int c); int iscntrl(int c); int isxdigit(int c); int isblank(int c); int toupper(int c); int tolower(int c);
`,
'stdlib.h':`#include <stddef.h>
int abs(int v); long labs(long v); int atoi(const char*s); long atol(const char*s); double atof(const char*s); long strtol(const char*s,char**e,int b); unsigned long strtoul(const char*s,char**e,int b); long long strtoll(const char*s,char**e,int b); unsigned long long strtoull(const char*s,char**e,int b); double strtod(const char*s,char**e); float strtof(const char*s,char**e);
void*malloc(size_t n); void*calloc(size_t n,size_t s); void*realloc(void*p,size_t n); void free(void*p); int rand(void); void srand(unsigned int s); long random(void); void srandom(unsigned long s); void abort(void); void exit(int c);
char*itoa(int v,char*s,int b); char*utoa(unsigned int v,char*s,int b); char*ltoa(long v,char*s,int b); char*ultoa(unsigned long v,char*s,int b); char*dtostrf(double v,signed char w,unsigned char p,char*s); char*dtostre(double v,char*s,unsigned char p,unsigned char f);
void __swap(char*a,char*b,size_t n); void qsort(void*b,size_t n,size_t s,int(*f)(const void*,const void*)); void*bsearch(const void*k,const void*b,size_t n,size_t s,int(*f)(const void*,const void*));
typedef struct{int quot;int rem;}div_t; typedef struct{long quot;long rem;}ldiv_t; div_t div(int a,int b); ldiv_t ldiv(long a,long b);
#ifdef __AVR__
#define RAND_MAX 0x7FFF
#else
#define RAND_MAX 0x7FFFFFFF
#endif
#define EXIT_SUCCESS 0
#define EXIT_FAILURE 1
`,
'math.h':`double sin(double x); double cos(double x); double tan(double x); double asin(double x); double acos(double x); double atan(double x); double atan2(double y,double x); double sinh(double x); double cosh(double x); double tanh(double x); double exp(double x); double exp2(double x); double log(double x); double log10(double x); double log2(double x); double pow(double x,double y); double sqrt(double x); double cbrt(double x); double hypot(double x,double y); double floor(double x); double ceil(double x); double round(double x); double trunc(double x); double fabs(double x); double fmod(double x,double y); double fmin(double x,double y); double fmax(double x,double y); double ldexp(double x,int e); double modf(double x,double*i); double frexp(double x,int*e); double square(double x); long lround(double x); long lrint(double x); double rint(double x); double nearbyint(double x); double copysign(double x,double y); int isnan(double x); int isinf(double x); int isfinite(double x); int signbit(double x);
float sinf(float x); float cosf(float x); float tanf(float x); float asinf(float x); float acosf(float x); float atanf(float x); float atan2f(float y,float x); float expf(float x); float logf(float x); float log10f(float x); float log2f(float x); float powf(float x,float y); float sqrtf(float x); float floorf(float x); float ceilf(float x); float roundf(float x); float truncf(float x); float fabsf(float x); float fmodf(float x,float y); float fminf(float x,float y); float fmaxf(float x,float y); long lroundf(float x); long lrintf(float x); float rintf(float x); float hypotf(float x,float y); float cbrtf(float x); float tanhf(float x);
#define M_PI 3.14159265358979323846
#define M_PI_2 1.57079632679489661923
#define M_PI_4 0.78539816339744830962
#define M_E 2.7182818284590452354
#define M_SQRT2 1.41421356237309504880
#define M_LN2 0.69314718055994530942
#define M_LN10 2.30258509299404568402
#define NAN (__nan())
#define INFINITY (__infinity())
#define HUGE_VAL (__infinity())
double __nan(void); double __infinity(void);
`,
'assert.h':`void __assert_failed(const char*t,int l);
#ifdef NDEBUG
#define assert(e) ((void)0)
#else
#define assert(e) ((e)?(void)0:__assert_failed(#e,__LINE__))
#endif
`,
'errno.h':`extern int errno;
#define EDOM 33
#define ERANGE 34
#define ENOMEM 12
#define EINVAL 22
`,
};
headers['sys/types.h']=headers['stddef.h'];
/** What nobody calls until it is used, written in C. */
export const sources={
qsort:`void qsort(void*b,size_t n,size_t s,int(*f)(const void*,const void*)){char*a=(char*)b;for(size_t g=n/2;g>0;g/=2)for(size_t i=g;i<n;i++)for(size_t j=i;j>=g&&f(a+(j-g)*s,a+j*s)>0;j-=g)__swap(a+j*s,a+(j-g)*s,s);}`,
bsearch:`void*bsearch(const void*k,const void*b,size_t n,size_t s,int(*f)(const void*,const void*)){size_t lo=0,hi=n;while(lo<hi){size_t m=(lo+hi)/2;const char*p=(const char*)b+m*s;int c=f(k,p);if(!c)return(void*)p;if(c<0)hi=m;else lo=m+1;}return NULL;}`,
div:`div_t div(int a,int b){div_t r;r.quot=a/b;r.rem=a%b;return r;}`,
errno:'int errno;',
ldiv:`ldiv_t ldiv(long a,long b){ldiv_t r;r.quot=a/b;r.rem=a%b;return r;}`,
};

// ---- Formats -----------------------------------------------------------------------------------------------------
const bits=(v,n,signed)=>typeof v==='bigint'?signed?BigInt.asIntN(n,v):BigInt.asUintN(n,v):signed?BigInt.asIntN(n,BigInt(Math.trunc(Number.isFinite(v)?v:0))):BigInt.asUintN(n,BigInt(Math.trunc(Number.isFinite(v)?v:0)));
/** The text of a format with its values, as printf writes it. `next` gives the next value. */
export function formatted(vm,s,text,next){
 const wordBits=vm.wordBits,avr=wordBits===16,part=/%([-+ #0]*)(\*|\d+)?(?:\.(\*|\d+)?)?(hh|h|ll|l|z|t|j|L|q)?([^]?)/g;let out='',from=0,m;
 while(m=part.exec(text)){
  out+=text.slice(from,m.index);from=part.lastIndex;const [all,flags,w,p,length,kind]=m;if(all==='%%'){out+='%';continue;}
  // The library of the AVR stops at what it does not know, and nothing else comes out.
  if(avr&&(w==='*'||p==='*'||length&&!/^[hl]/.test(length)||length==='ll'||!kind||!'diouxXcspfFeEgGS'.includes(kind))){vm.note(s,`printf: la biblioteca del AVR no admite «${all}», y ahí corta el texto.`);return out;}if(!kind)continue;
  if(!'diouxXcspfFeEgGnS'.includes(kind)){out+=kind.padStart(w==='*'?Number(next()):+w||0);continue;}
  let left=flags.includes('-'),width=w==='*'?Number(next()):w?+w:0;if(width<0){left=true;width=-width;}const dot=/\./.test(all.slice(0,-1)),asked=dot?p==='*'?Number(next()):p?+p:0:null,precision=asked<0?null:asked,v=next();
  if(v===undefined){out+='?';vm.note(s,`printf: «${all}» no tiene su valor.`);continue;}
  const n=length==='ll'||length==='q'||length==='j'?64:length==='l'?32:wordBits,short=avr?n:length==='hh'?8:length==='h'?16:n,none=!avr&&precision===0,plus=flags.includes('+')?'+':flags.includes(' ')?' ':'';let sign='',body='';
  if('di'.includes(kind)){if(typeof v==='number'&&!Number.isInteger(v)){vm.note(s,`printf: «${all}» espera un entero y recibe un decimal.`);}if(typeof v==='number'&&n===16&&(v>65535||v<-32768))vm.note(s,`printf: «${all}» solo ve 16 bits: para un número de 32 usá %ld.`);const x=bits(v,short,true);sign=x<0n?'-':plus;body=x||!none?String(x<0n?-x:x):'';if(precision!==null)body=body.padStart(precision,'0');}
  else if('ouxX'.includes(kind)){if(typeof v==='number'&&n===16&&v>65535)vm.note(s,`printf: «${all}» solo ve 16 bits: para un número de 32 usá %l${kind}.`);const x=bits(v,short,false);if(avr&&kind==='u')sign=plus;body=x||!none?x.toString(kind==='o'?8:kind==='u'?10:16):'';if(kind==='X')body=body.toUpperCase();if(precision!==null)body=body.padStart(precision,'0');
   // In octal the mark is a zero in front, if there is not one already.
   if(flags.includes('#'))if(kind==='o'){if(body[0]!=='0')body='0'+body;}else if(x&&kind!=='u')sign='0'+kind;}
  else if(kind==='c')body=String.fromCharCode(Number(v)&255);
  else if(kind==='s'||kind==='S'){const at=Number(v);body=at?vm.text(s,at):'(null)';if(precision!==null)body=body.slice(0,precision);}
  else if(kind==='p')body='0x'+Number(v).toString(16);else if(kind==='n'){const at=length==='hh'?1:length==='h'?3:length==='l'?5:n===64?7:vm.intKind,k=encode(out).length;vm.write(s,at,Number(v),at===7?BigInt(k):k);continue;}
  else{
   const x=Number(v);if(vm.noFloats?.(s)){out+='?'.padStart(width);continue;}
   if(!Number.isFinite(x)){body=Number.isNaN(x)?'nan':'inf';if(kind<'a')body=body.toUpperCase();sign=x<0?'-':plus;}
   else{const y=Math.abs(x),d=precision??6;sign=x<0||Object.is(x,-0)?'-':plus;const e=z=>z.replace(/e([+-])(\d)$/,'e$10$2');
    // The library of the AVR takes an exact half away from zero, as JavaScript does.
    const plain=avr?(z,n)=>z.toFixed(n):fixed,powers=avr?(z,n)=>z.toExponential(n):exponent;
    if(/f/i.test(kind))body=plain(y,Math.min(100,d));else if(/e/i.test(kind))body=e(powers(y,Math.min(100,d)));else body=e(general(y,d,flags.includes('#'),{plain,powers}));if(kind<'a')body=body.toUpperCase();}
  }
  const zero=flags.includes('0')&&!left&&!/^(?:inf|nan)$/i.test(body)&&!(precision!==null&&'diouxX'.includes(kind))&&kind!=='s'&&kind!=='c',room=width-sign.length-body.length;out+=left?sign+body+' '.repeat(Math.max(0,room)):zero?sign+'0'.repeat(Math.max(0,room))+body:' '.repeat(Math.max(0,room))+sign+body;
 }
 return out+text.slice(from);
}
/** The value of a text in a type of so many bits: what does not fit is left at the end of it, and errno says so. */
const beyond=(vm,s,most)=>{const at=vm.program.symbols.get('errno')?.at;if(at!==undefined)vm.write(s,vm.intKind,at,34);return most;};
const signedIn=(vm,s,v,bits)=>{const most=(1n<<BigInt(bits-1))-1n;return v>most?beyond(vm,s,most):v<-most-1n?beyond(vm,s,-most-1n):v;},plainIn=(vm,s,v,bits)=>{const most=(1n<<BigInt(bits))-1n;return (v<0n?-v:v)>most?beyond(vm,s,most):BigInt.asUintN(bits,v);};
const encode=text=>[...new TextEncoder().encode(text)];
const listOf=list=>{let i=0;return ()=>list[i++];},listed=(vm,s,ap)=>{const f=s.v.R[(ap>>6)-1];let i=ap&63;return ()=>f?.extra?.[i++];};
export const formatOf=(vm,s,at,values)=>formatted(vm,s,vm.text(s,at),listOf(values)),formatFrom=(vm,s,at,ap)=>formatted(vm,s,vm.text(s,at),listed(vm,s,ap));

// ---- Memory that is asked for ------------------------------------------------------------------------------------
// The blocks are kept beside the memory: [place, size] in their order. Writing out of one does not break the others.
export function allocate(vm,s,n){
 if(!(n>0))n=1;n=Math.ceil(n/vm.heapStep)*vm.heapStep;let at=vm.heapFrom(s),i=0;const blocks=s.heap||[];
 for(;i<blocks.length;i++){if(blocks[i][0]-at>=n+vm.heapStep)break;at=blocks[i][0]+blocks[i][1]+vm.heapStep;}
 if(at+n>vm.heapEnd(s))return 0;s.heap=[...blocks.slice(0,i),[at,n],...blocks.slice(i)];vm.grow?.(s,at+n);return at;
}
const sizeOf=(s,at)=>s.heap?.find(b=>b[0]===at)?.[1]??0;
function release(vm,s,at){if(!at)return;if(!sizeOf(s,at))throw new Halt('free() recibió algo que malloc() no dio, o que ya se había liberado');s.heap=s.heap.filter(b=>b[0]!==at);}

// ---- What the headers declare ------------------------------------------------------------------------------------
const kinds={isalpha:/[A-Za-z]/,isdigit:/\d/,isalnum:/[A-Za-z0-9]/,isspace:/[ \t\n\v\f\r]/,isupper:/[A-Z]/,islower:/[a-z]/,ispunct:/[!-/:-@[-`{-~]/,isprint:/[ -~]/,isgraph:/[!-~]/,iscntrl:/[\x00-\x1f\x7f]/,isxdigit:/[0-9A-Fa-f]/,isblank:/[ \t]/};
const maths={sin:Math.sin,cos:Math.cos,tan:Math.tan,asin:Math.asin,acos:Math.acos,atan:Math.atan,atan2:Math.atan2,sinh:Math.sinh,cosh:Math.cosh,tanh:Math.tanh,exp:Math.exp,exp2:x=>2**x,log:Math.log,log10:Math.log10,log2:Math.log2,pow:Math.pow,sqrt:Math.sqrt,cbrt:Math.cbrt,hypot:Math.hypot,floor:Math.floor,ceil:Math.ceil,round:x=>{const a=Math.abs(x),n=Math.floor(a);return Math.sign(x)*(a-n>=.5?n+1:n);},trunc:Math.trunc,fabs:Math.abs,fmod:(x,y)=>x%y,fmin:(x,y)=>x!==x?y:y!==y?x:Math.min(x,y),fmax:(x,y)=>x!==x?y:y!==y?x:Math.max(x,y),
 // To the nearest one and, half way, to the even one.
 rint:x=>{const r=Math.round(x);return Math.abs(x-Math.trunc(x))===.5&&r%2?r-1:r;}};
/** Every native has the machine, the state and its arguments. `cycles` is what it takes in the chip, for its arguments. */
export function library(){
 const out=new Map(),add=(name,run)=>out.set(name,run),busy=(vm,s,n)=>vm.busy(s,n),byte=(vm,s,at)=>vm.byte(s,at);
 for(const [name,test]of Object.entries(kinds))add(name,(vm,s,c)=>c>=0&&c<256&&test.test(String.fromCharCode(c))?1:0);
 const signed=(vm,b)=>vm.charSigned?b<<24>>24:b,length=(vm,s,at,most=65535)=>{let n=0;while(n<most&&byte(vm,s,at+n))n++;return n;};
 add('toupper',(vm,s,c)=>c>=97&&c<=122?c-32:c);add('tolower',(vm,s,c)=>c>=65&&c<=90?c+32:c);
 for(const [name,run]of Object.entries(maths)){const slow=/^(floor|ceil|round|trunc|fabs|fmin|fmax|rint)$/.test(name)?60:name==='sqrt'?480:1700;add(name,(vm,s,...x)=>{busy(vm,s,slow*vm.floatPace);return run(...x);});add(name+'f',(vm,s,...x)=>{busy(vm,s,slow*Math.min(1,vm.floatPace));return Math.fround(run(...x));});}
 add('square',(vm,s,x)=>x*x);add('copysign',(vm,s,x,y)=>(y<0||Object.is(y,-0)?-1:1)*Math.abs(x));add('ldexp',(vm,s,x,e)=>x*2**e);add('nearbyint',(vm,s,x)=>maths.rint(x));
 // A number that does not fit in a long is left at its end; the library of the AVR leaves all of them at the lowest.
 const asLong=(vm,x)=>x>=-2147483648&&x<=2147483647?x:vm.wordBits>16&&x>0?2147483647:-2147483648;for(const [n,f]of [['lround','round'],['lrint','rint']])for(const end of ['','f'])add(n+end,(vm,s,x)=>asLong(vm,maths[f](x)));
 add('isnan',(vm,s,x)=>+Number.isNaN(x));add('isinf',(vm,s,x)=>x===Infinity?1:x===-Infinity?-1:0);add('isfinite',(vm,s,x)=>+Number.isFinite(x));add('signbit',(vm,s,x)=>+(x<0||Object.is(x,-0)));add('__nan',()=>NaN);add('__infinity',()=>Infinity);
 add('modf',(vm,s,x,at)=>{const i=Math.trunc(x);vm.write(s,vm.doubleKind,at,i);return x-i;});add('frexp',(vm,s,x,at)=>{const e=x&&Number.isFinite(x)?Math.floor(Math.log2(Math.abs(x)))+1:0;vm.write(s,vm.intKind,at,e);return x/2**e;});
 add('abs',(vm,s,x)=>Math.abs(x));add('labs',(vm,s,x)=>Math.abs(x)|0);
 // Texts and bytes.
 add('strlen',(vm,s,a)=>{const n=length(vm,s,a);busy(vm,s,5*n);return n;});add('strnlen',(vm,s,a,most)=>length(vm,s,a,most));
 const copy=(vm,s,to,from,n)=>{busy(vm,s,8*n*vm.pace);vm.put(s,to,vm.bytes(s,from,n));};
 add('strcpy',(vm,s,d,a)=>{copy(vm,s,d,a,length(vm,s,a)+1);return d;});add('strncpy',(vm,s,d,a,n)=>{const k=length(vm,s,a,n);copy(vm,s,d,a,k);for(let i=k;i<n;i++)vm.write(s,0,d+i,0);return d;});
 add('strcat',(vm,s,d,a)=>{copy(vm,s,d+length(vm,s,d),a,length(vm,s,a)+1);return d;});add('strncat',(vm,s,d,a,n)=>{const at=d+length(vm,s,d),k=length(vm,s,a,n);copy(vm,s,at,a,k);vm.write(s,0,at+k,0);return d;});
 add('strlcpy',(vm,s,d,a,n)=>{const all=length(vm,s,a);if(n){const k=Math.min(all,n-1);copy(vm,s,d,a,k);vm.write(s,0,d+k,0);}return all;});add('strlcat',(vm,s,d,a,n)=>{const at=length(vm,s,d,n),all=length(vm,s,a),k=Math.max(0,Math.min(all,n-at-1));copy(vm,s,d+at,a,k);if(at<n)vm.write(s,0,d+at+k,0);return at+all;});
 const compare=(vm,s,a,b,most,fold=c=>c)=>{for(let i=0;i<most;i++){const x=fold(byte(vm,s,a+i)),y=fold(byte(vm,s,b+i));if(x!==y||!x){busy(vm,s,9*i);return x-y;}}return 0;},low=c=>c>=65&&c<=90?c+32:c;
 add('strcmp',(vm,s,a,b)=>compare(vm,s,a,b,65535));add('strncmp',(vm,s,a,b,n)=>compare(vm,s,a,b,n));add('strcasecmp',(vm,s,a,b)=>compare(vm,s,a,b,65535,low));add('strncasecmp',(vm,s,a,b,n)=>compare(vm,s,a,b,n,low));
 add('strchr',(vm,s,a,c)=>{for(let i=a;;i++){const b=byte(vm,s,i);if(b===(c&255))return i;if(!b)return 0;}});add('strrchr',(vm,s,a,c)=>{let last=0;for(let i=a;;i++){const b=byte(vm,s,i);if(b===(c&255))last=i;if(!b)return last;}});
 const has=(vm,s,w,b)=>{for(let i=w;;i++){const c=byte(vm,s,i);if(!c)return false;if(c===b)return true;}},span=(vm,s,a,w,want)=>{let n=0;for(;;n++){const b=byte(vm,s,a+n);if(!b||has(vm,s,w,b)!==want)return n;}};
 add('strspn',(vm,s,a,w)=>span(vm,s,a,w,true));add('strcspn',(vm,s,a,w)=>span(vm,s,a,w,false));add('strpbrk',(vm,s,a,w)=>{const n=span(vm,s,a,w,false);return byte(vm,s,a+n)?a+n:0;});
 add('strstr',(vm,s,a,w)=>{const x=vm.bytes(s,a,length(vm,s,a)),y=vm.bytes(s,w,length(vm,s,w));busy(vm,s,10*x.length);for(let i=0;i+y.length<=x.length;i++)if(y.every((c,k)=>x[i+k]===c))return a+i;return 0;});
 const piece=(vm,s,a,w)=>{if(!a)return [0,0];a+=span(vm,s,a,w,true);if(!byte(vm,s,a))return [0,0];const n=span(vm,s,a,w,false);if(byte(vm,s,a+n)){vm.write(s,0,a+n,0);return [a,a+n+1];}return [a,0];};
 add('strtok',(vm,s,a,w)=>{const [r,rest]=piece(vm,s,a||s.token||0,w);s.token=rest;return r;});add('strtok_r',(vm,s,a,w,p)=>{const k=vm.pointerKind,[r,rest]=piece(vm,s,a||vm.read(s,k,p),w);vm.write(s,k,p,rest);return r;});
 add('strdup',(vm,s,a)=>{const n=length(vm,s,a)+1,at=allocate(vm,s,n);if(at)copy(vm,s,at,a,n);return at;});for(const [name,f]of [['strlwr',c=>low(c)],['strupr',c=>c>=97&&c<=122?c-32:c]])add(name,(vm,s,a)=>{for(let i=a;byte(vm,s,i);i++)vm.write(s,0,i,f(byte(vm,s,i)));return a;});add('strrev',(vm,s,a)=>{vm.put(s,a,vm.bytes(s,a,length(vm,s,a)).reverse());return a;});
 add('memcpy',(vm,s,d,a,n)=>{copy(vm,s,d,a,n);return d;});add('memmove',(vm,s,d,a,n)=>{copy(vm,s,d,a,n);return d;});add('memset',(vm,s,d,v,n)=>{busy(vm,s,4*n*vm.pace);vm.put(s,d,new Uint8Array(n).fill(v));return d;});add('memcmp',(vm,s,a,b,n)=>{for(let i=0;i<n;i++){const x=byte(vm,s,a+i)-byte(vm,s,b+i);if(x)return x;}return 0;});add('memchr',(vm,s,a,c,n)=>{for(let i=0;i<n;i++)if(byte(vm,s,a+i)===(c&255))return a+i;return 0;});add('__swap',(vm,s,a,b,n)=>{busy(vm,s,12*n*vm.pace);const x=vm.bytes(s,a,n),y=vm.bytes(s,b,n);vm.put(s,a,y);vm.put(s,b,x);});add('strerror',(vm,s,e)=>0);
 // From texts to numbers and back.
 const whole=(vm,s,at,end,base)=>{const text=vm.text(s,at,80);let i=/^\s*/.exec(text)[0].length;const neg=text[i]==='-';if(/[+-]/.test(text[i]||''))i++;if((base===16||!base)&&/^0x[\da-f]/i.test(text.slice(i))){i+=2;base=16;}else if(!base)base=text[i]==='0'?8:10;let v=0n,k=i;for(;k<text.length;k++){const d=parseInt(text[k],36);if(!(d<base))break;v=v*BigInt(base)+BigInt(d);}if(end)vm.write(s,vm.pointerKind,end,k>i?at+k:at);busy(vm,s,60*k*vm.pace);return neg?-v:v;};
 // Those of the AVR go round instead.
 for(const [name,bits]of [['atoi',0],['atol',32]])add(name,(vm,s,a)=>{const v=whole(vm,s,a,0,10);return Number(vm.wordBits>16?signedIn(vm,s,v,32):BigInt.asIntN(bits||16,v));});
 add('strtol',(vm,s,a,e,b)=>Number(signedIn(vm,s,whole(vm,s,a,e,b),32)));add('strtoul',(vm,s,a,e,b)=>Number(plainIn(vm,s,whole(vm,s,a,e,b),32)));add('strtoll',(vm,s,a,e,b)=>signedIn(vm,s,whole(vm,s,a,e,b),64));add('strtoull',(vm,s,a,e,b)=>plainIn(vm,s,whole(vm,s,a,e,b),64));
 const real=(vm,s,at,end)=>{const text=vm.text(s,at,80),m=/^\s*[+-]?(?:\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|inf|nan)/i.exec(text);if(end)vm.write(s,vm.pointerKind,end,at+(m?m[0].length:0));busy(vm,s,1200*vm.floatPace);return m?Number(m[0].replace(/inf/i,'Infinity')):0;};add('atof',(vm,s,a)=>real(vm,s,a,0));add('strtod',real);add('strtof',real);
 const based=(v,b)=>(b===10||v>=0?v:v+2**32).toString(b);add('itoa',(vm,s,v,a,b)=>{busy(vm,s,300*vm.pace);vm.putText(s,a,b!==10&&v<0?(v+2**vm.wordBits).toString(b):v.toString(b));return a;});for(const n of ['utoa','ltoa','ultoa'])add(n,(vm,s,v,a,b)=>{busy(vm,s,600*vm.pace);vm.putText(s,a,based(v,b));return a;});
 add('dtostrf',(vm,s,v,w,p,a)=>{busy(vm,s,1800*vm.floatPace);const t=Number.isFinite(v)?v.toFixed(p):Number.isNaN(v)?'NAN':v<0?'-INF':'INF';vm.putText(s,a,w<0?t.padEnd(-w):t.padStart(w));return a;});add('dtostre',(vm,s,v,a,p)=>{vm.putText(s,a,v.toExponential(p).replace(/e([+-])(\d)$/,'e$10$2'));return a;});
 const write=(vm,s,at,text,room)=>{busy(vm,s,(400+60*text.length)*vm.pace);return vm.putText(s,at,text,room);};
 add('sprintf',(vm,s,a,f,...v)=>write(vm,s,a,formatOf(vm,s,f,v)));add('snprintf',(vm,s,a,n,f,...v)=>write(vm,s,a,formatOf(vm,s,f,v),n));add('vsprintf',(vm,s,a,f,ap)=>write(vm,s,a,formatFrom(vm,s,f,ap)));add('vsnprintf',(vm,s,a,n,f,ap)=>write(vm,s,a,formatFrom(vm,s,f,ap),n));add('sscanf',(vm,s,a,f,...to)=>scanned(vm,s,vm.text(s,a),vm.text(s,f),to));
 // Memory and the rest.
 add('malloc',(vm,s,n)=>{busy(vm,s,100*vm.pace);return allocate(vm,s,n);});add('calloc',(vm,s,n,k)=>{const at=allocate(vm,s,n*k);if(at)vm.put(s,at,new Uint8Array(n*k));busy(vm,s,(100+4*n*k)*vm.pace);return at;});add('free',(vm,s,a)=>{busy(vm,s,80*vm.pace);release(vm,s,a);});
 add('realloc',(vm,s,a,n)=>{if(!a)return allocate(vm,s,n);const old=sizeOf(s,a),at=allocate(vm,s,n);if(at){copy(vm,s,at,a,Math.min(old,n));release(vm,s,a);}return at;});
 // The series of each library, so that a program gives the same numbers as in the chip.
 const chance=(s,most)=>{s.random=(s.random||1)*16807%2147483647;return s.random%most;};add('rand',(vm,s)=>{busy(vm,s,700*vm.pace);if(vm.wordBits===16)return chance(s,32768);const x=BigInt.asUintN(64,(s.series??1n)*6364136223846793005n+1n);s.series=x;return Number(x>>32n&0x7fffffffn);});add('random',(vm,s)=>chance(s,2147483647));for(const n of ['srand','srandom'])add(n,(vm,s,v)=>{s.random=v%2147483647||123459876;s.series=BigInt(v);});
 for(const n of ['abort','exit'])add(n,(vm,s)=>vm.ended(s));add('__assert_failed',(vm,s,t,l)=>{throw new Halt(`No se cumple assert(${vm.text(s,t)}) en la línea ${l}`);});
 return out;
}
/** sscanf, with what is used of it: how many values it read, or −1 when the text ends before the first one. */
const DIGITS={d:/^[+-]?\d+/,x:/^[+-]?(?:0x(?=[\da-f]))?[\da-f]+/i,o:/^[+-]?[0-7]+/};
function scanned(vm,s,text,format,to){
 let i=0,read=0,used=0;const skip=()=>{while(/\s/.test(text[i]||''))i++;},over=()=>read||(i>=text.length?-1:0);
 for(const [all,omit,width,length='',letter]of format.matchAll(/%(\*?)(\d*)(hh|h|ll|l|q|j|z|t)?([dioxXuscfeEgGnp%]|\[\^?\]?[^\]]*\])|\s+|[^%\s]+/g)){
  if(letter===undefined){if(/^\s/.test(all)){skip();continue;}for(const c of all){if(text[i]!==c)return over();i++;}continue;}
  const kind=letter.length>1?'[':({X:'x',p:'x',u:'d',E:'f',e:'f',G:'f',g:'f'}[letter]||letter),wide=/^(?:ll|q|j)$/.test(length),bits=length==='hh'?8:length==='h'?16:length==='l'?32:wide?64:vm.wordBits;
  const put=v=>{const w=BigInt.asUintN(bits,v);vm.write(s,{8:0,16:2,32:4,64:6}[bits],to[used++],wide?w:Number(w));};
  if(kind==='n'){if(!omit)put(BigInt(encode(text.slice(0,i)).length));continue;}if(kind!=='c'&&kind!=='[')skip();const rest=text.slice(i,i+(+width||4096));
  if(kind==='%'){if(rest[0]!=='%')return over();i++;continue;}
  // %i sees by itself in what base a number is.
  const base=kind!=='i'?kind:/^[+-]?0x[\da-f]/i.test(rest)?'x':/^[+-]?0/.test(rest)?'o':'d',set=letter.slice(1,-1),not=set[0]==='^';
  const got=(DIGITS[base]||(kind==='f'?/^[+-]?(?:(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|inf(?:inity)?|nan)/i:kind==='s'?/^\S+/:kind==='c'?new RegExp(`^[^]{${width||1}}`):new RegExp(`^[${not?'^':''}${set.slice(+not).replace(/[\\\]\[^]/g,'\\$&')}]+`))).exec(rest)?.[0];
  if(!got)return over();i+=got.length;if(omit)continue;read++;
  if(kind==='s'||kind==='c'||kind==='['){vm.put(s,to[used++],kind==='c'?encode(got):[...encode(got),0]);continue;}if(kind==='f'){vm.write(s,length==='l'?vm.doubleKind:8,to[used++],Number(got.replace(/inf.*/i,'Infinity')));continue;}
  // What does not fit is left at the end of its type, as strtol() and strtoul() do; in the AVR it goes round.
  const [,minus,digits]=/^([+-]?)(?:0x)?(.*)$/i.exec(got),n=BigInt((base==='x'?'0x':base==='o'?'0o':'')+digits),v=minus==='-'?-n:n,most=wide?64:32;put(vm.wordBits===16?v:letter==='d'||letter==='i'?signedIn(vm,s,v,most):plainIn(vm,s,v,most));
 }
 return read;
}
