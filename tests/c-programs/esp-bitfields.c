#include <stdio.h>
#include <stdint.h>
/* A bit field that fits in an int takes part in an operation as an int, whatever its type says; a longer one, with its own bits. */
struct S{unsigned a:10;unsigned b:32;unsigned long c:10;unsigned long long d:40;long long e:40;unsigned long long f:32;unsigned long long g:16;uint8_t h:4;int i:7;long long j:33;unsigned long long k:12;_Bool l:1;} s={5,7,5,9,-9,3,4,5,-6,-7,8,1};
struct Z{unsigned a:3;unsigned :0;};struct __attribute__((packed)) Y{unsigned a:3;unsigned :0;};struct X{char a;long long :0;};struct __attribute__((packed)) W{unsigned a:3;unsigned short :0;};
static unsigned long long x(unsigned long long v){return v;}
void app_main(void){
 printf("%d %d %d\n",(s.a-15)/2,s.a-10<0,s.a>-1);printf("%d %d %d\n",s.b-10<0,s.c-10<0,s.b>-1);printf("%d %d %d\n",s.d-10<0,s.e-10<0,s.d>-1);
 printf("%lld %lld\n",(long long)(s.d-10),(long long)(s.e*1000000000LL));printf("%llu %llu\n",x(s.d<<37),x(s.d*s.d*s.d*s.d*s.d*s.d*s.d*s.d*s.d*s.d*s.d*s.d*s.d));printf("%llu %llu\n",x(~s.d),x(-s.d));
 printf("%d %d %d\n",s.f-10<0,s.g-10<0,s.h-10<0);printf("%d %d %d %d\n",s.i-10<0,s.j-10<0,s.k-10<0,s.l-2<0);printf("%d %d %d %d\n",(int)sizeof(struct Z),(int)sizeof(struct Y),(int)sizeof(struct X),(int)sizeof(struct W));
 s.d-=20;printf("%llu\n",x(s.d));s.a/=2;s.a-=3;printf("%u\n",s.a);s.a--;printf("%u\n",s.a);s.d+=30;printf("%llu %d\n",x(s.d),s.d>s.e);
 s.e=s.a-2000;printf("%lld %d\n",(long long)s.e,s.e<s.a);s.d^=(0x8000000000000000ULL&&s.a);printf("%llu\n",x(s.d));printf("%d\n",(1?s.a:0u)-2000<0);
 switch(s.i-0u?s.a:s.b){case 1022:printf("si\n");break;default:printf("no\n");}
}
