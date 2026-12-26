#include <stdint.h>
#include <stddef.h>
#include <stdio.h>
#include <string.h>
#include <stdbool.h>
#ifdef __AVR__
#include <avr/io.h>
static int put(char c,FILE*f){loop_until_bit_is_set(UCSR0A,UDRE0);UDR0=c;return 0;}static FILE out=FDEV_SETUP_STREAM(put,0,_FDEV_SETUP_WRITE);
#endif
struct A{uint8_t a:3;uint16_t b:5;uint32_t c:9;uint8_t d;};struct B{uint8_t a:3;uint32_t b:30;uint16_t c:4;};struct C{int a:5;int :0;int b:3;unsigned c:1;char d;int32_t e:20;};
struct D{uint8_t x;uint32_t a:4;uint32_t b:12;uint16_t y;uint32_t c:17;}__attribute__((packed));struct E{uint32_t a:3;uint32_t b:31;uint8_t c:7;uint16_t d:11;}__attribute__((packed));
union F{struct{uint16_t lo:12;uint16_t hi:4;};uint16_t v;uint8_t b[2];};struct G{char c;double d;short s;long long q;char e;};struct H{char c;struct{short a;char b;}i[3];int*p;bool ok:1;bool no:1;enum{X=1,Y}e:4;};struct I{int64_t a:40;int64_t b:20;uint64_t c:13;};
static struct A ga={5,17,300,9};static struct B gb={1,0x2abcdef0,7};static struct C gc={-3,-2,1,'x',-100000};static struct D gd={1,2,3000,65000,100000};static struct E ge={5,0x7abcdef0,99,1500};static struct I gi={-123456789012LL,-400000,5000};
static void m(const char*n,const void*p,int k){const uint8_t*b=p;printf("%s %d:",n,k);for(int i=0;i<k;i++)printf("%02x",b[i]);printf("\n");}
#define M(v) m(#v,&v,(int)sizeof v)

#ifdef __AVR__
int main(void){UBRR0=0;UCSR0A=_BV(U2X0);UCSR0B=_BV(TXEN0);stdout=&out;
#else
void app_main(void){
#endif
 M(ga);M(gb);M(gc);M(gd);M(ge);M(gi);
 struct A a;memset(&a,0,sizeof a);a.a=9;a.b=33;a.c=1023;a.d=1;M(a);struct B b;memset(&b,255,sizeof b);b.b=0;b.a=2;b.c+=3;M(b);struct C c={0};c.a=15;c.b=5;c.c=3;c.e=-1;c.e-=5;c.d++;printf("%d %d %d %d\n",c.a,c.b,(int)c.c,(int)c.e);
 struct D d;memset(&d,0,sizeof d);d.b=0xabc;d.c=0x1ffff;d.a=~0;d.y=0x1234;M(d);printf("%lu %lu %lu\n",(unsigned long)d.a,(unsigned long)d.b,(unsigned long)d.c);struct E e;memset(&e,0,sizeof e);e.b=0x55555555;e.d=0x7ff;e.c=1;M(e);printf("%lu %u %u\n",(unsigned long)e.b,(unsigned)e.c,(unsigned)e.d);
 union F f;f.v=0xabcd;printf("%x %x %x\n",f.lo,f.hi,f.b[1]);f.hi=3;f.lo++;printf("%x\n",f.v);printf("%d %d %d %d\n",(int)sizeof(struct G),(int)offsetof(struct G,d),(int)offsetof(struct G,q),(int)sizeof(struct H));
 struct H h;memset(&h,0,sizeof h);h.ok=4;h.e=Y;h.i[2].a=-2;h.i[2].b=7;h.no=h.ok;printf("%d %d %d %d %d %d\n",h.ok,h.no,(int)h.e,h.i[2].a,h.i[2].b,(int)offsetof(struct H,p));
 struct I i=gi;i.a++;i.b--;i.c*=3;printf("%ld %ld %ld\n",(long)(i.a>>10),(long)i.b,(long)i.c);printf("%d %d %d\n",(int)sizeof(struct A),(int)sizeof(struct E),(int)sizeof(struct I));
 printf("fin\n");
#ifdef __AVR__
 for(;;);
#endif
}
