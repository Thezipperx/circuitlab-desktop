// The headers of avr-libc for each chip, and what they declare. The registers are what they are in the compiler: places of the
// memory, so that a program may point to them, pass them to a function or read them in a row.
import {Halt} from '../c/machine.mjs';
import {library,headers as common,sources as shared,formatFrom} from '../c/library.mjs';

const pairs=(chip,n)=>chip.registers[n+'L']!==undefined||['ADC','ADCW','SP'].includes(n);
/** <avr/io.h>: the registers, the bits and the interrupts of a chip. */
function io(chip){
 const out=['#include <avr/sfr_defs.h>'];for(const [name,at]of Object.entries(chip.registers))out.push(`#define ${name} (*(volatile ${pairs(chip,name)?'uint16_t':'uint8_t'}*)0x${at.toString(16)})`);
 for(const [name,v]of Object.entries(chip.bits))if(name.length>1)out.push(`#define ${name} ${v}`);'CZNVSHTI'.split('').forEach((n,i)=>out.push(`#define SREG_${n} ${i}`));
 chip.vectors.forEach((name,i)=>{if(!i||name==='-')return;for(const n of chip.small&&/^TIMER\d_/.test(name)?[name,name.replace('TIMER','TIM')]:name==='WDT'&&chip.small?[name,'WATCHDOG']:[name])out.push(`#define ${n}_vect __vector_${i}`,`#define ${n}_vect_num ${i}`);});
 out.push(`#define RAMSTART 0x${chip.ramStart.toString(16)}`,`#define RAMEND 0x${chip.ram.toString(16)}`,`#define E2END 0x${(chip.eeprom-1).toString(16)}`,`#define FLASHEND 0x${(chip.flash-1).toString(16)}`,`#define SPM_PAGESIZE ${chip.flash>32768?256:chip.small?64:128}`,`#define _VECTORS_SIZE ${chip.vectors.length*chip.vectorWords*2}`);return out.join('\n')+'\n';
}
const headers={
...common,
'avr/sfr_defs.h':`#include <stdint.h>
#include <stddef.h>
#define _BV(bit) (1 << (bit))
#define _SFR_IO8(a) (*(volatile uint8_t*)((a)+0x20))
#define _SFR_IO16(a) (*(volatile uint16_t*)((a)+0x20))
#define _SFR_MEM8(a) (*(volatile uint8_t*)(a))
#define _SFR_MEM16(a) (*(volatile uint16_t*)(a))
#define _SFR_BYTE(s) (s)
#define _SFR_WORD(s) (s)
#define _MMIO_BYTE(a) (*(volatile uint8_t*)(a))
#define _SFR_MEM_ADDR(s) ((uint16_t)&(s))
#define _SFR_IO_ADDR(s) ((uint16_t)&(s)-0x20)
#define _SFR_ADDR(s) _SFR_MEM_ADDR(s)
#define bit_is_set(s,b) ((s) & _BV(b))
#define bit_is_clear(s,b) (!((s) & _BV(b)))
#define loop_until_bit_is_set(s,b) do { } while (bit_is_clear(s,b))
#define loop_until_bit_is_clear(s,b) do { } while (bit_is_set(s,b))
`,
'avr/interrupt.h':`#include <avr/io.h>
void __builtin_avr_sei(void); void __builtin_avr_cli(void);
#define sei() __builtin_avr_sei()
#define cli() __builtin_avr_cli()
#define reti() return
#define ISR_BLOCK
#define ISR_NOBLOCK
#define ISR_NAKED
#define ISR(vector,...) void vector(void)
#define SIGNAL(vector) void vector(void)
#define EMPTY_INTERRUPT(vector) void vector(void) {}
`,
'avr/builtins.h':`void __builtin_avr_sei(void); void __builtin_avr_cli(void); void __builtin_avr_sleep(void); void __builtin_avr_wdr(void); void __builtin_avr_nop(void); unsigned char __builtin_avr_swap(unsigned char b); void __builtin_avr_delay_cycles(unsigned long n);
`,
'avr/cpufunc.h':`#include <avr/builtins.h>
#define _NOP() __builtin_avr_nop()
#define _MemoryBarrier() ((void)0)
`,
'avr/pgmspace.h':`#include <stddef.h>
#include <stdint.h>
#define __ATTR_PROGMEM__ __attribute__((__progmem__))
#define PROGMEM __ATTR_PROGMEM__
#define PGM_P const char *
#define PGM_VOID_P const void *
#define PSTR(s) (__builtin_pstr(s))
uint8_t __pgm8(const void*a); uint16_t __pgm16(const void*a); uint32_t __pgm32(const void*a); float __pgmf(const void*a); void*__pgmp(const void*a);
#define pgm_read_byte(a) __pgm8((const void*)(a))
#define pgm_read_word(a) __pgm16((const void*)(a))
#define pgm_read_dword(a) __pgm32((const void*)(a))
#define pgm_read_float(a) __pgmf((const void*)(a))
#define pgm_read_ptr(a) __pgmp((const void*)(a))
#define pgm_read_byte_near(a) pgm_read_byte(a)
#define pgm_read_word_near(a) pgm_read_word(a)
#define pgm_read_dword_near(a) pgm_read_dword(a)
#define pgm_read_float_near(a) pgm_read_float(a)
#define pgm_read_ptr_near(a) pgm_read_ptr(a)
#define pgm_get_far_address(v) ((uint32_t)(uint16_t)&(v))
#define pgm_read_byte_far(a) pgm_read_byte((uint16_t)(a))
#define pgm_read_word_far(a) pgm_read_word((uint16_t)(a))
size_t strlen_P(PGM_P s); char*strcpy_P(char*d,PGM_P s); char*strncpy_P(char*d,PGM_P s,size_t n); char*strcat_P(char*d,PGM_P s); int strcmp_P(const char*a,PGM_P b); int strncmp_P(const char*a,PGM_P b,size_t n); int strcasecmp_P(const char*a,PGM_P b); char*strstr_P(const char*s,PGM_P w); void*memcpy_P(void*d,const void*s,size_t n); int memcmp_P(const void*a,const void*b,size_t n);
`,
'avr/eeprom.h':`#include <avr/io.h>
#include <stddef.h>
#define EEMEM __attribute__((section(".eeprom")))
#define eeprom_is_ready() bit_is_clear(EECR, EEPE)
#define eeprom_busy_wait() do {} while (!eeprom_is_ready())
static inline uint8_t eeprom_read_byte(const uint8_t*p){eeprom_busy_wait();EEAR=(uint16_t)p;EECR|=_BV(EERE);return EEDR;}
static inline void eeprom_write_byte(uint8_t*p,uint8_t v){eeprom_busy_wait();EEAR=(uint16_t)p;EEDR=v;uint8_t s=SREG;SREG=s&0x7f;EECR|=_BV(EEMPE);EECR|=_BV(EEPE);SREG=s;}
static inline void eeprom_update_byte(uint8_t*p,uint8_t v){if(eeprom_read_byte(p)!=v)eeprom_write_byte(p,v);}
static inline void eeprom_read_block(void*d,const void*s,size_t n){for(size_t i=0;i<n;i++)((uint8_t*)d)[i]=eeprom_read_byte((const uint8_t*)s+i);}
static inline void eeprom_write_block(const void*s,void*d,size_t n){while(n--)eeprom_write_byte((uint8_t*)d+n,((const uint8_t*)s)[n]);}
static inline void eeprom_update_block(const void*s,void*d,size_t n){while(n--)eeprom_update_byte((uint8_t*)d+n,((const uint8_t*)s)[n]);}
static inline uint16_t eeprom_read_word(const uint16_t*p){uint16_t v;eeprom_read_block(&v,p,2);return v;}
static inline uint32_t eeprom_read_dword(const uint32_t*p){uint32_t v;eeprom_read_block(&v,p,4);return v;}
static inline float eeprom_read_float(const float*p){float v;eeprom_read_block(&v,p,4);return v;}
static inline void eeprom_write_word(uint16_t*p,uint16_t v){eeprom_write_block(&v,p,2);}
static inline void eeprom_write_dword(uint32_t*p,uint32_t v){eeprom_write_block(&v,p,4);}
static inline void eeprom_write_float(float*p,float v){eeprom_write_block(&v,p,4);}
static inline void eeprom_update_word(uint16_t*p,uint16_t v){eeprom_update_block(&v,p,2);}
static inline void eeprom_update_dword(uint32_t*p,uint32_t v){eeprom_update_block(&v,p,4);}
static inline void eeprom_update_float(float*p,float v){eeprom_update_block(&v,p,4);}
`,
'util/delay.h':`#include <stdint.h>
void __delay_cycles_f(double c); void _delay_loop_1(uint8_t n); void _delay_loop_2(uint16_t n);
#define _delay_ms(t) __delay_cycles_f((double)(t)*((F_CPU)/1000.0))
#define _delay_us(t) __delay_cycles_f((double)(t)*((F_CPU)/1000000.0))
`,
'util/atomic.h':`#include <avr/interrupt.h>
#define ATOMIC_FORCEON 1
#define ATOMIC_RESTORESTATE 0
#define NONATOMIC_FORCEOFF 1
#define NONATOMIC_RESTORESTATE 0
#define ATOMIC_BLOCK(type) for(uint8_t __s=SREG,__d=(cli(),1);__d;__d=0,SREG=(type)?(uint8_t)(__s|0x80):__s)
#define NONATOMIC_BLOCK(type) for(uint8_t __s=SREG,__d=(sei(),1);__d;__d=0,SREG=(type)?(uint8_t)(__s&0x7f):__s)
`,
'avr/wdt.h':`#include <avr/io.h>
#include <avr/interrupt.h>
void __builtin_avr_wdr(void);
#define wdt_reset() __builtin_avr_wdr()
#define WDTO_15MS 0
#define WDTO_30MS 1
#define WDTO_60MS 2
#define WDTO_120MS 3
#define WDTO_250MS 4
#define WDTO_500MS 5
#define WDTO_1S 6
#define WDTO_2S 7
#define WDTO_4S 8
#define WDTO_8S 9
#ifdef WDTCSR
#define __WDTREG WDTCSR
#else
#define __WDTREG WDTCR
#endif
static inline void wdt_enable(const uint8_t v){uint8_t s=SREG,n=(uint8_t)((v&8?_BV(WDP3):0)|_BV(WDE)|(v&7));SREG=s&0x7f;wdt_reset();__WDTREG=_BV(WDCE)|_BV(WDE);__WDTREG=n;SREG=s;}
static inline void wdt_disable(void){uint8_t s=SREG;SREG=s&0x7f;wdt_reset();MCUSR&=~_BV(WDRF);__WDTREG=_BV(WDCE)|_BV(WDE);__WDTREG=0;SREG=s;}
`,
'avr/power.h':`#include <avr/io.h>
#define __POWER(r,b) do{ (r) |= _BV(b); }while(0)
#define __POWERUP(r,b) do{ (r) &= (uint8_t)~_BV(b); }while(0)
#ifndef PRR
#define PRR PRR0
#endif
#define power_adc_disable() __POWER(PRR,PRADC)
#define power_adc_enable() __POWERUP(PRR,PRADC)
#define power_timer0_disable() __POWER(PRR,PRTIM0)
#define power_timer0_enable() __POWERUP(PRR,PRTIM0)
#define power_timer1_disable() __POWER(PRR,PRTIM1)
#define power_timer1_enable() __POWERUP(PRR,PRTIM1)
#define power_timer2_disable() __POWER(PRR,PRTIM2)
#define power_timer2_enable() __POWERUP(PRR,PRTIM2)
#define power_spi_disable() __POWER(PRR,PRSPI)
#define power_spi_enable() __POWERUP(PRR,PRSPI)
#define power_twi_disable() __POWER(PRR,PRTWI)
#define power_twi_enable() __POWERUP(PRR,PRTWI)
#define power_usart0_disable() __POWER(PRR,PRUSART0)
#define power_usart0_enable() __POWERUP(PRR,PRUSART0)
#define power_all_disable() do{ PRR=0xff; }while(0)
#define power_all_enable() do{ PRR=0; }while(0)
typedef enum{clock_div_1=0,clock_div_2=1,clock_div_4=2,clock_div_8=3,clock_div_16=4,clock_div_32=5,clock_div_64=6,clock_div_128=7,clock_div_256=8}clock_div_t;
static inline void clock_prescale_set(clock_div_t d){uint8_t s=SREG;SREG=s&0x7f;CLKPR=_BV(CLKPCE);CLKPR=(uint8_t)d;SREG=s;}
#define clock_prescale_get() ((clock_div_t)(CLKPR&15))
`,
'util/twi.h':`#include <avr/io.h>
#define TW_START 0x08
#define TW_REP_START 0x10
#define TW_MT_SLA_ACK 0x18
#define TW_MT_SLA_NACK 0x20
#define TW_MT_DATA_ACK 0x28
#define TW_MT_DATA_NACK 0x30
#define TW_MT_ARB_LOST 0x38
#define TW_MR_ARB_LOST 0x38
#define TW_MR_SLA_ACK 0x40
#define TW_MR_SLA_NACK 0x48
#define TW_MR_DATA_ACK 0x50
#define TW_MR_DATA_NACK 0x58
#define TW_ST_SLA_ACK 0xA8
#define TW_ST_DATA_ACK 0xB8
#define TW_ST_DATA_NACK 0xC0
#define TW_ST_LAST_DATA 0xC8
#define TW_SR_SLA_ACK 0x60
#define TW_SR_GCALL_ACK 0x70
#define TW_SR_DATA_ACK 0x80
#define TW_SR_DATA_NACK 0x88
#define TW_SR_GCALL_DATA_ACK 0x90
#define TW_SR_GCALL_DATA_NACK 0x98
#define TW_SR_STOP 0xA0
#define TW_NO_INFO 0xF8
#define TW_BUS_ERROR 0x00
#define TW_STATUS_MASK 0xF8
#define TW_STATUS (TWSR & TW_STATUS_MASK)
#define TW_READ 1
#define TW_WRITE 0
`,
'util/setbaud.h':`#ifndef BAUD
#error "Antes de <util/setbaud.h> hace falta #define BAUD con la velocidad"
#endif
#ifndef BAUD_TOL
#define BAUD_TOL 2
#endif
#undef USE_2X
#define UBRR_VALUE (((F_CPU) + 8UL * (BAUD)) / (16UL * (BAUD)) - 1UL)
#if 100 * (F_CPU) > (16 * ((UBRR_VALUE) + 1)) * (100 * (BAUD) + (BAUD) * (BAUD_TOL))
#define USE_2X 1
#elif 100 * (F_CPU) < (16 * ((UBRR_VALUE) + 1)) * (100 * (BAUD) - (BAUD) * (BAUD_TOL))
#define USE_2X 1
#else
#define USE_2X 0
#endif
#if USE_2X
#undef UBRR_VALUE
#define UBRR_VALUE (((F_CPU) + 4UL * (BAUD)) / (8UL * (BAUD)) - 1UL)
#endif
#define UBRRL_VALUE (UBRR_VALUE & 0xff)
#define UBRRH_VALUE (UBRR_VALUE >> 8)
`,
'util/crc16.h':`#include <stdint.h>
static inline uint16_t _crc16_update(uint16_t c,uint8_t d){c^=d;for(uint8_t i=0;i<8;++i){if(c&1)c=(c>>1)^0xA001;else c=(c>>1);}return c;}
static inline uint16_t _crc_xmodem_update(uint16_t c,uint8_t d){c=c^((uint16_t)d<<8);for(uint8_t i=0;i<8;i++){if(c&0x8000)c=(c<<1)^0x1021;else c<<=1;}return c;}
static inline uint8_t _crc8_ccitt_update(uint8_t c,uint8_t d){uint8_t v=c^d;for(uint8_t i=0;i<8;i++){if(v&0x80){v<<=1;v^=7;}else v<<=1;}return v;}
static inline uint8_t _crc_ibutton_update(uint8_t c,uint8_t d){c=c^d;for(uint8_t i=0;i<8;i++){if(c&1)c=(c>>1)^0x8C;else c>>=1;}return c;}
`,
'util/parity.h':`static inline unsigned char parity_even_bit(unsigned char v){v^=v>>4;v^=v>>2;v^=v>>1;return v&1;}
`,
'stdio.h':`#include <stdint.h>
#include <stddef.h>
#include <stdarg.h>
struct __file{char*buf;unsigned char unget;uint8_t flags;int size;int len;int(*put)(char,struct __file*);int(*get)(struct __file*);void*udata;};
typedef struct __file FILE;
extern FILE*__iob[3];
#define stdin (__iob[0])
#define stdout (__iob[1])
#define stderr (__iob[2])
#define EOF (-1)
#define _FDEV_ERR (-1)
#define _FDEV_EOF (-2)
#define _FDEV_SETUP_READ 1
#define _FDEV_SETUP_WRITE 2
#define _FDEV_SETUP_RW 3
#define FDEV_SETUP_STREAM(p,g,f) {.put=p,.get=g,.flags=f,.udata=0}
#define fdev_setup_stream(s,p,g,f) do{(s)->put=p;(s)->get=g;(s)->flags=f;(s)->udata=0;}while(0)
#define fdev_set_udata(s,u) do{(s)->udata=u;}while(0)
#define fdev_get_udata(s) ((s)->udata)
FILE*fdevopen(int(*p)(char,FILE*),int(*g)(FILE*));
int fputc(int c,FILE*s); int fputs(const char*t,FILE*s); int puts(const char*t); int fgetc(FILE*s); char*fgets(char*b,int n,FILE*s); int printf(const char*f,...); int fprintf(FILE*s,const char*f,...); int vprintf(const char*f,va_list a); int vfprintf(FILE*s,const char*f,va_list a); size_t fwrite(const void*p,size_t n,size_t k,FILE*s);
int sprintf(char*b,const char*f,...); int snprintf(char*b,size_t n,const char*f,...); int vsprintf(char*b,const char*f,va_list a); int vsnprintf(char*b,size_t n,const char*f,va_list a); int sscanf(const char*b,const char*f,...);
int printf_P(const char*f,...); int fprintf_P(FILE*s,const char*f,...); int sprintf_P(char*b,const char*f,...); int snprintf_P(char*b,size_t n,const char*f,...); int puts_P(const char*t); int fputs_P(const char*t,FILE*s);
int __print_start(const char*f,va_list a); int __print_next(int k,int i); void __print_end(int k); void __no_output(void);
#define putc(c,s) fputc(c,s)
#define putchar(c) fputc(c,stdout)
#define getc(s) fgetc(s)
#define getchar() fgetc(stdin)
#define ferror(s) ((s)->flags&16)
#define feof(s) ((s)->flags&32)
#define fflush(s) 0
`,
};
headers['avr/sleep.h']=`#include <avr/io.h>
void __builtin_avr_sleep(void);
#ifdef SMCR
#define __SLEEPREG SMCR
#define __SLEEPMASK (_BV(SM0)|_BV(SM1)|_BV(SM2))
#define SLEEP_MODE_IDLE 0
#define SLEEP_MODE_ADC _BV(SM0)
#define SLEEP_MODE_PWR_DOWN _BV(SM1)
#define SLEEP_MODE_PWR_SAVE (_BV(SM0)|_BV(SM1))
#define SLEEP_MODE_STANDBY (_BV(SM1)|_BV(SM2))
#define SLEEP_MODE_EXT_STANDBY (_BV(SM0)|_BV(SM1)|_BV(SM2))
#else
#define __SLEEPREG MCUCR
#define __SLEEPMASK (_BV(SM0)|_BV(SM1))
#define SLEEP_MODE_IDLE 0
#define SLEEP_MODE_ADC _BV(SM0)
#define SLEEP_MODE_PWR_DOWN _BV(SM1)
#endif
#define set_sleep_mode(m) do{__SLEEPREG=((__SLEEPREG&(uint8_t)~__SLEEPMASK)|(m));}while(0)
#define sleep_enable() do{__SLEEPREG|=_BV(SE);}while(0)
#define sleep_disable() do{__SLEEPREG&=(uint8_t)~_BV(SE);}while(0)
#define sleep_cpu() __builtin_avr_sleep()
#define sleep_mode() do{sleep_enable();sleep_cpu();sleep_disable();}while(0)
#define sleep_bod_disable() ((void)0)
`;
headers['compat/twi.h']=headers['util/twi.h'];headers['avr/delay.h']=headers['util/delay.h'];headers['util/delay_basic.h']=headers['util/delay.h'];headers['avr/signal.h']=headers['avr/interrupt.h'];headers['avr/version.h']='';headers['avr/fuse.h']='';headers['avr/lock.h']='';

/** Written in C, and only there when somebody uses it. */
const sources={
...shared,
__iob:`FILE*__iob[3];`,
fdevopen:`FILE*fdevopen(int(*p)(char,FILE*),int(*g)(FILE*)){static FILE f;f.put=p;f.get=g;f.flags=(p?2:0)|(g?1:0);if(g&&!stdin)stdin=&f;if(p&&!stdout)stdout=&f;if(p&&!stderr)stderr=&f;return &f;}`,
fputc:`int fputc(int c,FILE*s){if(!s)__no_output();if(!(s->flags&2))return EOF;s->len++;return s->put((char)c,s)?EOF:c;}`,
fputs:`int fputs(const char*t,FILE*s){while(*t)if(fputc(*t++,s)==EOF)return EOF;return 0;}`,
puts:`int puts(const char*t){return fputs(t,stdout)||fputc('\\n',stdout)==EOF?EOF:0;}`,
fputs_P:`int fputs_P(const char*t,FILE*s){char c;while((c=__pgm8(t++)))if(fputc(c,s)==EOF)return EOF;return 0;}`,
puts_P:`int puts_P(const char*t){return fputs_P(t,stdout)||fputc('\\n',stdout)==EOF?EOF:0;}`,
fwrite:`size_t fwrite(const void*p,size_t n,size_t k,FILE*s){for(size_t i=0;i<n*k;i++)if(fputc(((const char*)p)[i],s)==EOF)return i/n;return k;}`,
fgetc:`int fgetc(FILE*s){if(!s||!(s->flags&1))return EOF;return s->get(s);}`,
fgets:`char*fgets(char*b,int n,FILE*s){int i=0;while(i<n-1){int c=fgetc(s);if(c<0){if(!i)return NULL;break;}b[i++]=c;if(c=='\\n')break;}b[i]=0;return b;}`,
vfprintf:`int vfprintf(FILE*s,const char*f,va_list a){int k=__print_start(f,a),i=0,c;while((c=__print_next(k,i))>=0){fputc(c,s);i++;}__print_end(k);return i;}`,
vprintf:`int vprintf(const char*f,va_list a){return vfprintf(stdout,f,a);}`,
printf:`int printf(const char*f,...){va_list a;va_start(a,f);return vfprintf(stdout,f,a);}`,
fprintf:`int fprintf(FILE*s,const char*f,...){va_list a;va_start(a,f);return vfprintf(s,f,a);}`,
printf_P:`int printf_P(const char*f,...){va_list a;va_start(a,f);return vfprintf(stdout,f,a);}`,
fprintf_P:`int fprintf_P(FILE*s,const char*f,...){va_list a;va_start(a,f);return vfprintf(s,f,a);}`,
};

function natives(){
 const out=library(),add=(name,run)=>out.set(name,run);
 add('__builtin_avr_sei',(vm,s)=>{if(!(s.sreg&128))s.check=2;s.sreg|=128;s.cycle++;});add('__builtin_avr_cli',(vm,s)=>{s.sreg&=~128;s.cycle++;});
 add('__builtin_avr_nop',(vm,s)=>{s.cycle++;});add('__builtin_avr_swap',(vm,s,b)=>(b>>4|b<<4)&255);add('__builtin_avr_wdr',(vm,s)=>{s.cycle++;vm.units.calm(s);});
 add('__builtin_avr_sleep',(vm,s)=>{s.cycle++;if(vm.units.sleeps(s))s.asleep=true;s.again=true;});
 for(const n of ['__delay_cycles_f','__builtin_avr_delay_cycles'])add(n,(vm,s,c)=>vm.busy(s,Math.max(1,Math.round(c))));add('_delay_loop_1',(vm,s,n)=>vm.busy(s,3*(n||256)));add('_delay_loop_2',(vm,s,n)=>vm.busy(s,4*(n||65536)));
 const flash=kind=>(vm,s,at)=>{s.cycle+=3;if(!(at>=vm.flashAt&&at<vm.flashAt+vm.flash.length))vm.note(s,'pgm_read lee la memoria del programa, y lo que se le pasó no está en PROGMEM.');return vm.fromFlash(kind,at);};
 add('__pgm8',flash(0));add('__pgm16',flash(2));add('__pgm32',flash(4));add('__pgmf',flash(8));add('__pgmp',flash(2));
 for(const n of ['strlen','strcpy','strncpy','strcat','strcmp','strncmp','strcasecmp','strstr','memcpy','memcmp','sprintf','snprintf'])out.set(n+'_P',out.get(n));
 // The text of a printf is worked out at once, and then it goes out letter by letter through the function of the program.
 add('__print_start',(vm,s,f,a)=>{const text=formatFrom(vm,s,f,a),list=s.prints||[],k=list.findIndex(q=>q===null),bytes=new TextEncoder().encode(text);vm.busy(s,300+30*bytes.length);if(k<0){s.prints=[...list,bytes];return list.length;}s.prints=list.map((q,i)=>i===k?bytes:q);return k;});
 add('__print_next',(vm,s,k,i)=>{s.cycle+=8;return s.prints?.[k]?.[i]??-1;});add('__print_end',(vm,s,k)=>{s.prints=s.prints.map((q,i)=>i===k?null:q);});
 add('__no_output',()=>{throw new Halt('printf no tiene por dónde salir: antes hace falta stdout = &… con FDEV_SETUP_STREAM, o fdevopen()');});
 return out;
}
const kits=new Map();
/** Everything that a program in C for a chip can include and call. */
export function kitOf(chip){
 let kit=kits.get(chip.id);if(kit)return kit;const own={...headers,'avr/io.h':io(chip)};
 // For who forgets an #include: where each name comes from.
 const where=new Map();for(const [file,text]of Object.entries(own)){if(/^(?:compat|avr\/(?:delay|signal)|sys|util\/delay_basic|strings)/.test(file))continue;for(const m of text.matchAll(/^#define (\w+)|\b(\w+)\(/gm)){const n=m[1]||m[2];if(!where.has(n)&&!n.startsWith('__'))where.set(n,file);}}
 kits.set(chip.id,kit={headers:own,sources,natives:natives(),where});return kit;
}
