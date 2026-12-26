#include <avr/io.h>
#include <stdint.h>
#include <stdio.h>
static int put(char c,FILE*f){loop_until_bit_is_set(UCSR0A,UDRE0);UDR0=c;return 0;}static FILE out=FDEV_SETUP_STREAM(put,0,_FDEV_SETUP_WRITE);
static uint16_t n;static void h(uint32_t v){fputc("0123456789abcdef"[v>>28],stdout);v<<=4;for(uint8_t i=0;i<7;i++,v<<=4)fputc("0123456789abcdef"[v>>28&15],stdout);}
static void p(uint64_t v){h(v>>32);h(v);fputc(++n%8?32:10,stdout);}static void pf(float f){union{float f;uint32_t u;}q={f};h(q.u);fputc(++n%8?32:10,stdout);}
volatile int8_t v0;volatile uint8_t v1;volatile int16_t v2;volatile uint16_t v3;volatile int32_t v4;volatile uint32_t v5;volatile int64_t v6;volatile uint64_t v7;volatile int8_t v8;volatile uint8_t v9;volatile int16_t v10;volatile uint16_t v11;volatile int32_t v12;volatile uint32_t v13;volatile int64_t v14;volatile uint64_t v15;volatile int8_t v16;volatile uint8_t v17;volatile int16_t v18;volatile uint16_t v19;volatile int32_t v20;volatile uint32_t v21;volatile int64_t v22;volatile uint64_t v23;
volatile float f0,f1,f2;
static void t0(void){
 v11=55872U;v14|=(~((int32_t)-1L<<((uint64_t)127ULL&31)));v0++;p((uint16_t)v7);
 p((uint16_t)((uint32_t)v5));
 p((int32_t)((uint16_t)((((int32_t)v7)*v9)/((!(-v21))|1))));
 p((uint8_t)((v1%(v8|1))?(((uint32_t)3768904390UL?v16:v14)|v4):((v16==(uint8_t)2)<=((uint32_t)2UL-(int64_t)2LL))));
 --v14;p(((int32_t)(v17-(v12^v22))));
 v17=2;v14-=((int16_t)(!v4));p((((v21+v18)&(v6^v14))&((v17+v4)>>((-v18)&31))));
 v14+=(((uint32_t)2UL>>(v12&31))%(((uint8_t)(uint32_t)2147483648UL)|1));p(((-v21)!=(v15<=(int8_t)-128)));
 p((!((~(-v0))*((v16||v12)>=(v7||(uint16_t)0U)))));
 p((int64_t)v22);
 p((-(v22|v16)));
 v21=2147483648UL;p((((((int64_t)9223372036854775807LL&v15)<<((v5==(uint32_t)2147483648UL)&63))/(((v7/((uint64_t)18446744073709551615ULL|1))*((uint8_t)0>>(v8&15)))|1))&(((int8_t)v9)?(!((uint64_t)v21)):((uint32_t)2UL%((~v14)|1)))));
 p((!(((uint8_t)(v3||v20))/(((v21!=(uint32_t)4294967295UL)%((-v5)|1))|1))));
 p(((-(-v21))-(v21<<((int8_t)1&31))));
 p((((v23%(v16|1))==(v14-(int8_t)1))^((v17^v10)%((v14>>(v21&63))|1))));
 v9&=(-(v23%(v20|1)));p((uint16_t)(((v4*v11)+(!(uint32_t)2UL))%(v18|1)));
 v3=1U;p(((uint64_t)(v9<=v10)));
 v4&=(uint32_t)2147483647UL;--v23;p(((int8_t)v19));
 v12++;p(((int32_t)-1247610743L?(v8|v4):(v0<<(v20&15))));
 p((((!v21)+(v13<<(v3&31)))||(((uint64_t)v11)>>((-v23)&63))));
 p(((v4<=v10)/((v11<v19)|1)));
}
static void t1(void){
 v20=202L;p((uint16_t)(((int64_t)((int8_t)v11))^((v15%(v17|1))%((v0*(uint8_t)203)|1))));
 v17+=(~((int32_t)v22));--v4;p((int8_t)((((v19-(uint8_t)2)>(v0>>(v0&15)))&((!(uint64_t)0ULL)^v18))||((~(~v13))&&((v22>=v17)!=(-(int16_t)(-32767-1))))));
 v1^=v11;p((uint16_t)(((~v4)-(v2&&(uint64_t)2289695989893516464ULL))^(~((int64_t)v21))));
 p((uint32_t)((int32_t)((v9||v10)%(((int16_t)32767-v20)|1))));
 p((int32_t)((~v15)&(v4&v12)));
 v23=0ULL;p((((-v4)?((v10!=v20)>>((v7>>(v16&63))&15)):((int32_t)(-2147483647L-1)-(int16_t)-1))%((((v9^v13)||(!(int32_t)45L))>>(((uint8_t)(int32_t)1179074940L)&15))|1)));
 p(((uint64_t)((v4%(v3|1))*(v15<<(v13&63)))));
 p((-((v6-(uint32_t)1UL)>>(((uint32_t)0UL<=v12)&63))));
 p((int32_t)(((~v0)|(v19*v4))<=(((int16_t)0==v10)+((uint32_t)2602931186UL/(v8|1)))));
 p((-(-((uint64_t)(-(uint64_t)1ULL)))));
 v12=-1L;v10&=(-((int16_t)v21));p((uint32_t)(!(v14%(v5|1))));
 v3++;p(((uint64_t)(!v15)));
 p(((~(v10<<(v4&15)))-((v15<<(v7&63))%(v9|1))));
 p(v20);
 p((uint32_t)(v14-((int16_t)(-32767-1)&&(uint8_t)1)));
 v11=0U;v15*=v18;p(((~((v21|v13)>>((v22*(uint16_t)0U)&31)))/((-v15)|1)));
 p((int64_t)(v13?v16:(v8+v16)));
 v10++;p((uint8_t)(((uint64_t)703423820393657830ULL?v3:v9)-(v1^v6)));
 p((int32_t)(((v9+v10)<<((-v12)&15))<<(((v10/(v19|1))<<((v5-v19)&15))&15)));
 p(((v20>>(v4&31))||(-v14)));
}
static void t2(void){
 v0=2;p((uint16_t)(!(v23<<(v17&63))));
 v2&=(v1<<((~v0)&15));p((uint32_t)((~v15)/((v15?((uint8_t)2&&v0):(v8<=v7))|1)));
 v23+=(~((uint8_t)128>>(v20&15)));p((uint64_t)(((!(v1*v21))<<(((-v10)<<((v19*v11)&15))&15))>=(((uint8_t)(v7|v11))+v20)));
 p(((!(uint32_t)98UL)&((~v18)||((int8_t)-1!=(uint8_t)16))));
 v6*=((!(uint8_t)214)>>(((int16_t)(-32767-1)>=(int16_t)1)&15));p((uint16_t)(v7?v20:(!v18)));
 v19=0U;p((int64_t)((v1+v7)%((!(int8_t)-84)|1)));
 p((-(~(v12<=v0))));
 p((uint8_t)(((v4<=(uint8_t)128)|(v15?(uint32_t)2UL:(int64_t)80LL))*((int8_t)127&(uint64_t)9223372036854775808ULL)));
 p((!(v5|v4)));
 v2^=((-(uint64_t)9223372036854775808ULL)>>((v18&(uint32_t)2147483647UL)&63));p((uint64_t)((v10-v16)>=(v1^(int16_t)0)));
 v3=32768U;p((int16_t)(~((v11%(v6|1))*(~v6))));
 v8*=(~(v2%((int8_t)0|1)));p(v2);
 p(((v10-((v17*(uint32_t)812915276UL)*v23))>>(((v23||(v19<v6))>=v6)&63)));
 p(((-(!v11))?((((uint64_t)2ULL==(int8_t)-1)<<((v12^v12)&15))+v9):((-(v9*v21))*((v18*v10)>=(v19+v10)))));
 p((int8_t)(((int8_t)((uint32_t)2147483648UL&&v8))-((v12&v9)<((int8_t)-24<<(v5&15)))));
 v4=239L;p(((uint32_t)((uint64_t)0ULL?(v0?(uint64_t)3273826356631720891ULL:v6):(v3<<((int64_t)1LL&15)))));
 p((uint8_t)((uint64_t)((uint32_t)v0)));
 p(((v10<<((~v12)&15))?(((v3<<((int8_t)1&15))>>((v10-v5)&15))/((~((int32_t)0L-v17))|1)):(((int32_t)-1L?(-(uint32_t)2147483647UL):((uint8_t)255-(int8_t)2))|v22)));
 p((int64_t)(!(v17*v10)));
 p(v22);
}
static void t3(void){
 v1=0;p((uint64_t)(((-((int8_t)v9))/(((~v3)>=(v2<<(v9&15)))|1))>>(((((int32_t)1L&&v12)&&(v17+v18))*(-(v12-v18)))&15)));
 p(((((uint16_t)v1)|v14)/((int64_t)47LL|1)));
 p((uint16_t)((v1*(uint8_t)181)%((v16|(uint8_t)126)|1)));
 p((((int64_t)v10)/((((int32_t)2147483647L&v8)?((!v7)&&(!v11)):(uint16_t)55192U)|1)));
 --v17;p(((!((int8_t)v21))<=((int8_t)-88%(((uint32_t)2UL^v18)|1))));
 v4=0L;v10++;p(((!((v9<<(v9&15))-(v16||v7)))>=(uint16_t)10147U));
 p((!(((v22>>(v15&63))>>((v13-v15)&63))<((v1&&v22)*(v14/(v5|1))))));
 p(v11);
 p((~((v18||v17)<<(((uint32_t)2147483648UL*v8)&15))));
 v5*=v14;p(((v15?v13:v15)==(v2%(v3|1))));
 v5=248UL;p((int16_t)(~(!(-(v9/(v9|1))))));
 v0|=(v19^v18);p((int16_t)((~v8)<<((~v19)&15)));
 p(((uint8_t)(-(v0/((uint64_t)9223372036854775807ULL|1)))));
 p((((!v20)*((uint8_t)v8))-(((int32_t)v5)|(v15||v5))));
 v3^=(((uint16_t)30523U?v8:v19)^(v19%(v17|1)));p((int32_t)(((v7>v6)-(v2&v18))+((v10&v4)-(~v8))));
 v19=2U;v6++;p(((v8>>((-v17)&15))+((int64_t)(v1-v5))));
 p((uint16_t)(((uint64_t)2ULL%(v8|1))+(int64_t)9223372036854775807LL));
 v5+=(v0%((~v16)|1));p((int32_t)((uint64_t)((v4/((v9||(uint64_t)9223372036854775807ULL)|1))*(((uint64_t)278847375089163986ULL/(v13|1))<<(((int64_t)v4)&63)))));
 p((int8_t)(((v9<=v21)|(v1%(v7|1)))+((~v13)+(-v7))));
 p((v21^(int32_t)-14678245L));
}
static void t4(void){
 v21=2UL;p((int32_t)((v20&&(v19<<(v1&15)))>>((((int8_t)v3)+(v17+(int64_t)234335521409478799LL))&15)));
 v18++;p((uint8_t)(((int32_t)(v11-(int8_t)-128))%(((-v23)>>((~v11)&63))|1)));
 p((((uint8_t)2?(uint64_t)2ULL:v18)>=(int64_t)1LL));
 p((uint16_t)(v14-(v8!=v13)));
 v8+=((-v19)%(((int8_t)-1-(int16_t)(-32767-1))|1));p((uint16_t)57110U);
 v13=1UL;p(((v17-v15)>=((uint32_t)2147483647UL!=v12)));
 p(((((int16_t)(-32767-1)>>((uint16_t)100U&15))&((int16_t)v13))?(((int8_t)v5)>>(((v11&v23)&((int32_t)(-2147483647L-1)?v3:v16))&15)):((!(v3*v19))<((~(uint64_t)9223372036854775808ULL)%(((uint32_t)(int64_t)199LL)|1)))));
 p((uint16_t)32767U);
 --v21;p((int32_t)(((v11||(int64_t)0LL)&(v10<<(v2&15)))/(v8|1)));
 p((uint64_t)((((uint64_t)v15)*(!(v7<<(v20&63))))/(((uint64_t)1ULL==(~(v21&(int32_t)2147483647L)))|1)));
}
int main(void){UBRR0=0;UCSR0A=_BV(U2X0);UCSR0B=_BV(TXEN0);stdout=&out;
 v0=-1; v1=2; v2=1; v3=8359U; v4=1L; v5=2147483648UL; v6=156LL; v7=9223372036854775808ULL; v8=0; v9=0; v10=-1; v11=12U; v12=0L; v13=2147483648UL; v14=0LL; v15=9223372036854775808ULL; v16=103; v17=255; v18=1; v19=1U; v20=-1L; v21=2UL; v22=2471748181162869670LL; v23=1ULL;
 f0=1.5f;f1=-0.25f;f2=333.3f;
 t0(); t1(); t2(); t3(); t4();
 printf("fin\n");for(;;);
}
