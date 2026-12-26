#include <avr/io.h>
#include <avr/pgmspace.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>
#include <stdbool.h>
static int put(char c,FILE*f){loop_until_bit_is_set(UCSR0A,UDRE0);UDR0=c;return 0;}
static FILE out=FDEV_SETUP_STREAM(put,NULL,_FDEV_SETUP_WRITE);
typedef struct punto{int x,y;}punto_t;
typedef struct{char nombre[8];punto_t p[2];union{uint32_t todo;uint8_t by[4];};unsigned a:3,b:5;int c:4;float f;}cosa;
enum color{ROJO,VERDE=5,AZUL,NEGRO=-2};
static const int tabla[]={1,2,3,[6]=7,8};static int m[3][4]={{1,2},{3,4,5,6},{[2]=9}};
static const char texto[] PROGMEM="en flash";static const uint16_t nums[] PROGMEM={100,2000,30000};
const char*const dias[]={"lunes","martes",0};
static cosa g={.nombre="uno",.p={{1,2},{.y=4}},.todo=0x11223344,.a=5,.b=17,.c=-3,.f=1.5f};
static int suma(int n,...){va_list a;int s=0;va_start(a,n);while(n--)s+=va_arg(a,int);va_end(a);return s;}
static long mixto(const char*t,...){va_list a;long s=0;va_start(a,t);for(;*t;t++)switch(*t){case 'i':s+=va_arg(a,int);break;case 'l':s+=va_arg(a,long);break;case 'd':s+=(long)va_arg(a,double);break;case 's':s+=strlen(va_arg(a,char*));break;}va_end(a);return s;}
static punto_t mas(punto_t a,punto_t b){punto_t r={a.x+b.x,a.y+b.y};a.x=99;return r;}
static int doble(int v){return 2*v;}static int menos(int v){return -v;}
typedef int(*fn_t)(int);static fn_t elige(bool b){return b?doble:menos;}static int aplica(int(*f)(int),int v){return f(v)+(*f)(1);}
static unsigned long fact(unsigned n){return n<2?1:n*fact(n-1);}
static int cuenta(void){static int n=10;return n++;}
static void inv(char*s){char*e=s+strlen(s)-1;while(s<e){char t=*s;*s++=*e;*e--=t;}}


#define MAX(a,b) ((a)>(b)?(a):(b))
#define STR(x) #x
#define XSTR(x) STR(x)
#define PEGA(a,b) a##b
int main(void){
 UBRR0=0;UCSR0A=_BV(U2X0);UCSR0B=_BV(TXEN0);stdout=&out;
 printf("tam %d %d %d %d %d %d\n",sizeof(int),sizeof(long),sizeof(cosa),sizeof(tabla),sizeof(m),sizeof g.p);
 printf("%d %d %d %d %d\n",tabla[2],tabla[5],tabla[6],tabla[7],(int)(sizeof tabla/sizeof*tabla));
 for(int i=0;i<3;i++){for(int j=0;j<4;j++)printf("%d,",m[i][j]);}printf("\n");
 printf("%s %d %d %d %lx %02x%02x a%u b%u c%d %.2f\n",g.nombre,g.p[0].y,g.p[1].x,g.p[1].y,g.todo,g.by[0],g.by[3],g.a,((cosa*)&g)->b,g.c,(double)g.f);
 g.a+=4;g.b=40;g.c=7;g.c++;g.by[1]=0xee;printf("%u %u %d %lx\n",g.a,(unsigned)((cosa*)&g)->b,g.c,g.todo);
 cosa h=g,*ph=&h;ph->p[1]=mas(ph->p[0],(punto_t){10,20});h.nombre[0]='U';printf("%s %s %d %d %d\n",g.nombre,h.nombre,h.p[1].x,(*ph).p[1].y,ph->p[0].x);
 printf("%d %ld\n",suma(4,1,2,3,-10),mixto("ildsi",1,100000L,2.9,"abc",-5));
 printf("%d %d %d\n",aplica(elige(true),5),aplica(elige(0),5),elige(ROJO)==menos);
 printf("%lu %d %d %d\n",fact(10),cuenta(),cuenta(),cuenta());
 char s[]="abcdef";inv(s);printf("%s %c %c %d\n",s,*(s+2),s[sizeof s-2],(int)(&s[4]-s));
 {char b[20];strcpy_P(b,texto);printf("%s %u %u %c\n",b,pgm_read_word(&nums[1]),pgm_read_word(nums+2),pgm_read_byte(&texto[3]));}
 for(const char*const*d=dias;*d;d++)printf("%s ",*d);printf("%d %d %d\n",AZUL,NEGRO,MAX(3,7));
 int i=5,j;j=i++ + ++i;printf("%d %d ",i,(i,i+1));j=i>3&&i<10||i==0;printf("%d %d\n",j,!i+!0);
 {int n=0;do{if(n==3){n++;continue;}if(n>6)break;n+=2;}while(n<100);printf("n%d ",n);for(n=0;;){if(++n>4)goto fin;}fin:printf("n%d\n",n);}
 for(int k=-1;k<6;k++)switch(k){case -1:printf("m");break;case 0:case 1:printf("a");case 2:printf("b");break;case 3 ... 4:printf("r");break;default:printf("d");}printf("\n");
 {uint8_t a=200,b=100;int8_t c=-100;uint8_t d=a+b;printf("%d %d %d %d %d\n",a+b,d,c-a,(uint8_t)(c-a),(int8_t)(a+b));}
 {unsigned u=40000;int v=-1;long l=-70000;printf("%d %u %ld %lu %d\n",u>v,u+v,l/3,(unsigned long)l%1000,(int)(l>>4));printf("%d %d %d %d\n",-7/2,-7%2,-7>>1,(int)((unsigned)-7>>1));}
 {long long q=123456789012LL;unsigned long long z=~0ULL;printf("%lx%08lx %lx\n",(unsigned long)(q*7>>32),(unsigned long)(q*7),(unsigned long)(z/3>>32));q=-q/1000;printf("%ld\n",(long)(q>>8));}
 {float f=1.0f/3;double d=2.5;printf("%.6f %.3f %d %d %ld\n",(double)f,d*f,(int)-2.9,(int)(d+.5),(long)1e6);printf("%d %d %d\n",f<d,f==0.33333334f,(int)(f*300));}
 printf("%s %s %d\n",XSTR(PEGA(1,2)+3),STR(a b),PEGA(1,2)+3);
 {int*p=malloc(6*sizeof*p);for(int k=0;k<6;k++)p[k]=k*k;int t=0;for(int*q=p;q<p+6;q++)t+=*q;free(p);printf("%d %d\n",t,(int)(p+6-(p+1)));}
 {volatile uint8_t*r=&DDRB;*r|=0x3f;PORTB=0x15;PORTB^=0xff;PORTB&=~(1<<2);PORTB|=1<<6;printf("%02x %02x\n",DDRB,PORTB);}
 {char b[80];sprintf(b,"[%5d|%-5d|%05d|%+d|%x|%X|%o|%c|%5s|%-5s|%.2s]",42,42,-42,42,255,255,8,65,"ab","ab","abc");printf("%s %d\n",b,strlen(b));printf("%d %s %d\n",strcmp("ab","ac"),strstr("hola mundo","mun"),atoi(" -123x"));}
 {uint32_t x=1;for(uint8_t k=0;k<31;k++)x=x<<1^(x&0x8?3:0);printf("%lx %lu\n",x,x%97);int32_t y=x;printf("%ld %ld\n",y>>5,y/-7);}
 {struct{uint8_t a;uint16_t b;}__attribute__((packed))w={1,0x0203};uint8_t*b=(uint8_t*)&w;printf("%d%d%d %d\n",b[0],b[1],b[2],sizeof w);}
 {int a[5]={5,3,1,4,2};for(int x=0;x<4;x++)for(int y=0;y<4-x;y++)if(a[y]>a[y+1]){int t=a[y];a[y]=a[y+1];a[y+1]=t;}for(int x=0;x<5;x++)printf("%d",a[x]);printf("\n");}
 printf("fin\n");for(;;);
}
