#include <avr/io.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <errno.h>
#define RINT lrint
static int put(char c,FILE*f){loop_until_bit_is_set(UCSR0A,UDRE0);UDR0=c;return 0;}
static FILE out=FDEV_SETUP_STREAM(put,NULL,_FDEV_SETUP_WRITE);
/* The rules that changed in 0.35.2, with what the real compilers print next to it. */
#define ES(...) printf(__VA_ARGS__),printf("\n")
#if (1ULL << 40) & (1ULL << 40)
#define ALTO 1
#else
#define ALTO 0
#endif
#if -1 < 1U
#define MENOR 1
#else
#define MENOR 0
#endif
#if (0 && 1/0) || (1 || 1/0) && 0x7fffffffffffffff+1ULL == 9223372036854775808ULL
#define CORTO 1
#else
#define CORTO 0
#endif
#if -7/2 == -3 && -7%2 == -1 && (-8>>1) == -4 && ~0 == -1 && ~0U > 0 && (1 ? -1 : 0U) > 0 && 'a' == 97 && 0x10 == 020 && 0b101 == 5
#define CUENTAS 1
#else
#define CUENTAS 0
#endif
#if 5 - 3 - 1 == 1 && (3 > 2 > 1) == 0 && (1 << 2 + 1) == 8 && !(4 & 2 == 2) == 1 && 10 % 4 * 3 == 6
#define ORDEN 1
#else
#define ORDEN 0
#endif
static int veces;static int cuenta(int v){veces++;return v;}
static const char*cual(long long v){switch(v){case -1:return "menos uno";case 9007199254740992LL:return "par";case 9007199254740993LL:return "impar";case 5000000000LL ... 5000000009LL:return "rango";default:return "otro";}}
static const char*corta(unsigned char v){switch(v){case 200:return "200";case 'a' ... 'z':return "letra";case -1:return "nunca";case 0:return "cero";}return "otro";}
static const char*palabra(unsigned v){switch(v){case -1:return "todos";case 1 ... 9:return "digito";case 32768u:return "medio";default:return "otro";}}
static void lee(const char*t,const char*f){long a=-9;int n=sscanf(t,f,&a);ES("%s|%s: %d %ld",t,f,n,a);}
static void reglas(void){
 ES("pre %d %d %d %d %d",ALTO,MENOR,CORTO,CUENTAS,ORDEN);
 ES("hex %d %d %d %d %d %d",(int)sizeof(0xF),(int)sizeof(0xFFFF),(int)sizeof(0x0FFFF),(int)sizeof(0xFFFFFFFF),(int)sizeof(0xABCDE),(int)sizeof(0x0ABCDE));
 ES("hex %d %d %d",0xFFFF+1==0,-1<0xffff,0xffffffff+1==0);
 volatile long long w=-1;ES("%s",cual(w));w=9007199254740993LL;ES("%s",cual(w));w=9007199254740992LL;ES("%s",cual(w));w=5000000003LL;ES("%s",cual(w));w=5000000010LL;ES("%s",cual(w));
 volatile unsigned char c=200;ES("%s",corta(c));c='k';ES("%s",corta(c));c=255;ES("%s",corta(c));c=0;ES("%s",corta(c));
 volatile unsigned u=-1;ES("%s",palabra(u));u=9;ES("%s",palabra(u));u=10;ES("%s",palabra(u));u=32768u;ES("%s",palabra(u));
 volatile int a=5;int r=a++?:2;ES("%d %d",r,a);a=0;r=a++?:7;ES("%d %d",r,a);veces=0;r=cuenta(0)?:cuenta(3);ES("%d %d",r,veces);r=cuenta(4)?:cuenta(3);ES("%d %d",r,veces);
 volatile unsigned char b=250;long l=b++?:-1L;ES("%ld %d",l,b);double d=cuenta(2)?:.5;ES("%d",(int)(d*10));cuenta(0)?:cuenta(1);ES("%d",veces);const char*p=0;ES("%s",p?:"nada");
 volatile float q=NAN,z=0,m=-0.0f,i=INFINITY;ES("nan %d %d %d %d %d",q?1:0,!q,q!=0,(_Bool)q,q&&1);ES("nan %d %d %d",q||0,z?1:0,m?1:0);ES("nan %d %d %d %d",i?1:0,!i,(_Bool)i,(_Bool)z);if(q)ES("si");else ES("no");r=0;while(q&&r<3)r++;ES("%d",r);
 ES("min %d %d %d %d",(int)fmin(42,q),(int)fmax(q,42),(int)fmin(3,-4),(int)fmax(3,-4));ES("min %d %d",isnan(fmin(q,q))!=0,isnan(fmax(q,q))!=0);
 {static const float v[]={2.5f,-2.5f,.5f,-.5f,1.5f,-1.5f,3.5f,2.4f,-2.6f,1e6f,.49f};for(unsigned k=0;k<sizeof v/sizeof*v;k++){volatile float x=v[k];ES("red %ld %ld %ld",lrint(x),lround(x),(long)RINT(x));}}
 lee("0x10","%li");lee("012","%li");lee("-0x1f","%li");lee("08","%li");lee("0","%li");lee("77","%lo");lee("ff","%lx");lee("0xFf","%lx");lee("-12x","%ld");lee("+7","%ld");lee("","%ld");lee("   ","%ld");lee("x","%ld");lee("12345","%3ld");lee("a5","a%ld");lee("b5","a%ld");lee("99%","%ld%%");lee("4000000000","%lu");
 {int x=-1,y=-1;char s[12]="",t[12]="";ES("%d",sscanf("0x10 012","%i %i",&x,&y));ES("%d %d",x,y);ES("%d",sscanf("uno,dos","%[a-z],%s",s,t));ES("%s %s",s,t);ES("%d",sscanf("ab]c-d","%[]abc]%[^d]",s,t));ES("%s %s",s,t);ES("%d",sscanf("12 34","%*d %d",&x));ES("%d",x);signed char h=0;short g=0;ES("%d",sscanf("300 70000","%hhd %hd",&h,&g));ES("%d %d",h,g);float f=0;ES("%d",sscanf("-2.5e1","%f",&f));ES("%d",(int)f);}
 ES("%ld",strtol("2147483648",0,10));ES("%ld",strtol("-2147483649",0,10));ES("%lu",strtoul("4294967296",0,10));ES("%lu",strtoul("-1",0,10));ES("%lu",strtoul("4294967295",0,0));ES("%ld",strtol("-0x80000000",0,0));ES("%ld",strtol("zz",0,36));
 {char*e;long v=strtol("0xg",&e,16);ES("%ld %c",v,*e);v=strtol("  +15k",&e,0);ES("%ld %c",v,*e);v=strtol("nada",&e,10);ES("%ld %c",v,*e);errno=0;v=strtol("99999999999",0,10);ES("%ld %d",v,errno);errno=0;strtoul("77",0,10);ES("%d",errno);}
 ES("[%5d] [%-5d] [%05d] [%+d] [% d]",42,42,42,42,42);ES("[%o] [%#o] [%#x] [%#X] [%#o] [%#x]",8,8,255,255,0,0);ES("[%#5o] [%-#6x] [%#06x]",8,255,255);
}
int main(void){UBRR0L=0;UCSR0A=1<<U2X0;UCSR0B=1<<TXEN0;stdout=&out;reglas();
 ES("%d %ld",atoi("40000"),atol("4294967297"));ES("%ld",lrint(3e9));
 printf("fin\n");for(;;);}
