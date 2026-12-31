#include <avr/io.h>
#include <avr/sleep.h>
#include <avr/interrupt.h>
#include <stdio.h>
static int put(char c,FILE*f){while(!(UCSR0A&(1<<UDRE0)));UDR0=c;return 0;}static FILE out=FDEV_SETUP_STREAM(put,NULL,_FDEV_SETUP_WRITE);
struct S{unsigned a:10;unsigned b:16;unsigned long c:10;unsigned long d:20;long e:20;unsigned long f:32;unsigned long g:16;uint8_t h:4;int i:7;long long j:33;unsigned long long k:12;} s={5,7,5,9,-9,3,4,5,-6,-7,8};
struct Z{unsigned a:3;unsigned :0;char c;};struct Y{char a;unsigned long b:9;unsigned :0;};
int main(void){UCSR0B=1<<TXEN0;UBRR0=8;stdout=&out;
 printf("%d %d\n",(s.a-15)/2,s.a-10<0);printf("%d %d\n",s.b-10<0,s.c-10<0);printf("%d %d\n",s.d-10<0,s.e-10<0);printf("%ld\n",(long)(s.d-10));printf("%ld\n",(long)(s.e*100000L));printf("%ld\n",(long)(s.d<<18));printf("%ld\n",(long)(~s.d));printf("%ld\n",(long)(-s.d));
 printf("%d %d %d\n",s.f-10<0,s.g-10<0,s.h-10<0);printf("%d %d %d\n",s.i-10<0,s.j-10<0,s.k-10<0);printf("%d %d\n",(int)sizeof(struct Z),(int)sizeof(struct Y));
 s.d-=20;printf("%lu\n",(unsigned long)s.d);s.a/=2;s.a-=3;printf("%u\n",s.a);s.a--;printf("%u\n",s.a);s.d+=30;printf("%lu\n",(unsigned long)s.d);printf("%d\n",s.d>s.e);printf("%d\n",s.c>-1);
 printf("%lu\n",(unsigned long)(s.d*s.d*s.d*s.d*s.d*s.d));
 cli();sleep_enable();sleep_cpu();return 0;}
