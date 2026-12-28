// The headers of the Pico SDK, as a program includes them. The registers are where the chip has them; the functions that only
// set them up are written here in C, and are compiled when they are used.
import {headers as common,sources as shared} from '../c/library.mjs';

const list=(n,run,by='\n')=>Array.from({length:n},(_,i)=>run(i)).join(by);
const base={...common,
'pico/types.h':`#include <stdint.h>
#include <stddef.h>
#include <stdbool.h>
#include <assert.h>
typedef unsigned int uint; typedef uint64_t absolute_time_t; typedef uint64_t alarm_time_t;
`,
'pico/platform.h':`#include <pico/types.h>
#define __not_in_flash(g)
#define __not_in_flash_func(f) f
#define __no_inline_not_in_flash_func(f) f
#define __time_critical_func(f) f
#define __scratch_x(g)
#define __scratch_y(g)
#define __in_flash(...)
#define __uninitialized_ram(n) n
#define __force_inline inline
#define __noinline
#define __isr
#define __unused
#define __packed_aligned
#define __aligned(n) __attribute__((aligned(n)))
#define __after_data(g)
#define __STRING(x) #x
#define __breakpoint() panic("breakpoint")
#define __compiler_memory_barrier() ((void)0)
#define tight_loop_contents() ((void)0)
#define count_of(a) (sizeof(a)/sizeof((a)[0]))
#ifndef MAX
#define MAX(a,b) ((a)>(b)?(a):(b))
#define MIN(a,b) ((b)>(a)?(a):(b))
#endif
#define get_core_num() 0
#define __mul_instruction(a,b) ((a)*(b))
void panic(const char*f,...); void busy_wait_at_least_cycles(uint32_t n);
#define panic_unsupported() panic("not supported")
#define hard_assert(x) assert(x)
#define valid_params_if(...) ((void)0)
#define invalid_params_if(...) ((void)0)
`,
'pico/error.h':`enum pico_error_codes{PICO_OK=0,PICO_ERROR_NONE=0,PICO_ERROR_GENERIC=-1,PICO_ERROR_TIMEOUT=-2,PICO_ERROR_NO_DATA=-3,PICO_ERROR_NOT_PERMITTED=-4,PICO_ERROR_INVALID_ARG=-5,PICO_ERROR_IO=-6};
`,
'hardware/address_mapped.h':`#include <pico/platform.h>
typedef volatile uint32_t io_rw_32; typedef volatile uint32_t io_wo_32; typedef const volatile uint32_t io_ro_32; typedef volatile uint16_t io_rw_16; typedef volatile uint8_t io_rw_8; 
#define REG_ALIAS_XOR_BITS 0x1000
#define REG_ALIAS_SET_BITS 0x2000
#define REG_ALIAS_CLR_BITS 0x3000
#define hw_set_bits(p,m) (*(io_rw_32*)((uint32_t)(p)+0x2000)=(m))
#define hw_clear_bits(p,m) (*(io_rw_32*)((uint32_t)(p)+0x3000)=(m))
#define hw_xor_bits(p,m) (*(io_rw_32*)((uint32_t)(p)+0x1000)=(m))
#define hw_write_masked(p,v,m) hw_xor_bits(p,(*(p)^(v))&(m))
#define hw_set_alias_untyped(p) ((void*)((uint32_t)(p)+0x2000))
#define hw_clear_alias_untyped(p) ((void*)((uint32_t)(p)+0x3000))
`,
'pico/stdio.h':`#include <pico/types.h>
#include <stdio.h>
#include <pico/error.h>
#define stdio_init_all() true
#define stdio_usb_init() true
#define stdio_usb_connected() true
#define stdio_flush() ((void)0)
#define stdio_set_translate_crlf(d,v) ((void)0)
int getchar_timeout_us(uint32_t us); int putchar_raw(int c); int puts_raw(const char*s);
`,
'stdio.h':`#include <stddef.h>
#include <stdarg.h>
#define EOF (-1)
#define fflush(f) 0
#define setbuf(f,b) ((void)0)
int printf(const char*f,...); int vprintf(const char*f,va_list a); int puts(const char*s); int putchar(int c); int getchar(void); int sprintf(char*b,const char*f,...); int snprintf(char*b,size_t n,const char*f,...); int vsnprintf(char*b,size_t n,const char*f,va_list a); int sscanf(const char*s,const char*f,...);
`,
'pico/time.h':`#include <pico/types.h>
#include <hardware/timer.h>
typedef int32_t alarm_id_t; typedef int64_t(*alarm_callback_t)(alarm_id_t id,void*user_data); typedef struct repeating_timer repeating_timer_t; typedef bool(*repeating_timer_callback_t)(repeating_timer_t*t); struct repeating_timer{int64_t delay_us;alarm_id_t alarm_id;repeating_timer_callback_t callback;void*user_data;};
void sleep_us(uint64_t us); void sleep_ms(uint32_t ms); void sleep_until(absolute_time_t t);
alarm_id_t __alarm_in(int64_t us,alarm_callback_t f,void*arg,bool past); bool __repeat(int64_t us,repeating_timer_callback_t f,void*arg,repeating_timer_t*t); bool cancel_alarm(alarm_id_t id); bool cancel_repeating_timer(repeating_timer_t*t);
#define at_the_end_of_time 0x7fffffffffffffffULL
#define nil_time 0ULL
#define is_nil_time(t) ((t)==0)
#define get_absolute_time() time_us_64()
#define to_us_since_boot(t) (t)
#define to_ms_since_boot(t) ((uint32_t)((t)/1000))
#define from_us_since_boot(t) ((absolute_time_t)(t))
#define delayed_by_us(t,us) ((t)+(uint64_t)(us))
#define delayed_by_ms(t,ms) ((t)+1000ULL*(ms))
#define make_timeout_time_us(us) (time_us_64()+(uint64_t)(us))
#define make_timeout_time_ms(ms) (time_us_64()+1000ULL*(ms))
#define absolute_time_diff_us(a,b) ((int64_t)((b)-(a)))
#define time_reached(t) (time_us_64()>=(t))
#define best_effort_wfe_or_timeout(t) time_reached(t)
#define add_alarm_in_us(us,f,arg,past) __alarm_in(us,f,arg,past)
#define add_alarm_in_ms(ms,f,arg,past) __alarm_in(1000LL*(ms),f,arg,past)
#define add_alarm_at(t,f,arg,past) __alarm_in((int64_t)((t)-time_us_64()),f,arg,past)
#define add_repeating_timer_us(us,f,arg,t) __repeat(us,f,arg,t)
#define add_repeating_timer_ms(ms,f,arg,t) __repeat(1000LL*(ms),f,arg,t)
`,
'hardware/timer.h':`#include <hardware/address_mapped.h>
typedef struct{io_wo_32 timehw;io_wo_32 timelw;io_ro_32 timehr;io_ro_32 timelr;io_rw_32 alarm[4];io_rw_32 armed;io_ro_32 timerawh;io_ro_32 timerawl;}timer_hw_t;
#define timer_hw ((timer_hw_t*)0x40054000)
uint32_t time_us_32(void); uint64_t time_us_64(void); void busy_wait_us(uint64_t us); void busy_wait_us_32(uint32_t us); void busy_wait_ms(uint32_t ms);
void busy_wait_until(uint64_t t);
`,
'hardware/sync.h':`#include <hardware/address_mapped.h>
uint32_t save_and_disable_interrupts(void); void restore_interrupts(uint32_t s); void restore_interrupts_from_disabled(uint32_t s); void __wfi(void); void __wfe(void); void __sev(void);
#define __dmb() ((void)0)
#define __dsb() ((void)0)
#define __isb() ((void)0)
#define __nop() ((void)0)
#define __mem_fence_acquire() ((void)0)
#define __mem_fence_release() ((void)0)
#define disable_interrupts() ((void)save_and_disable_interrupts())
#define enable_interrupts() restore_interrupts(0)
`,
'hardware/irq.h':`#include <hardware/address_mapped.h>
enum irq_num{TIMER_IRQ_0,TIMER_IRQ_1,TIMER_IRQ_2,TIMER_IRQ_3,PWM_IRQ_WRAP,USBCTRL_IRQ,XIP_IRQ,PIO0_IRQ_0,PIO0_IRQ_1,PIO1_IRQ_0,PIO1_IRQ_1,DMA_IRQ_0,DMA_IRQ_1,IO_IRQ_BANK0,IO_IRQ_QSPI,SIO_IRQ_PROC0,SIO_IRQ_PROC1,CLOCKS_IRQ,SPI0_IRQ,SPI1_IRQ,UART0_IRQ,UART1_IRQ,ADC_IRQ_FIFO,I2C0_IRQ,I2C1_IRQ,RTC_IRQ};
#define PICO_DEFAULT_IRQ_PRIORITY 0x80
#define PICO_HIGHEST_IRQ_PRIORITY 0
#define PICO_LOWEST_IRQ_PRIORITY 0xff
#define PICO_SHARED_IRQ_HANDLER_DEFAULT_ORDER_PRIORITY 0x80
typedef void(*irq_handler_t)(void); void irq_set_exclusive_handler(uint n,irq_handler_t f); void irq_remove_handler(uint n,irq_handler_t f); void irq_set_enabled(uint n,bool on); bool irq_is_enabled(uint n);
void irq_add_shared_handler(uint n,irq_handler_t f,uint8_t order);
#define irq_set_priority(n,p) ((void)0)
#define irq_clear(n) ((void)0)
`,
'hardware/clocks.h':`#include <hardware/address_mapped.h>
#define KHZ 1000
#define MHZ 1000000
#define XOSC_MHZ 12
#define SYS_CLK_KHZ 125000
#define SYS_CLK_HZ 125000000
enum clock_index{clk_gpout0,clk_gpout1,clk_gpout2,clk_gpout3,clk_ref,clk_sys,clk_peri,clk_usb,clk_adc,clk_rtc}; typedef enum clock_index clock_handle_t;
uint32_t clock_get_hz(int c); bool set_sys_clock_hz(uint32_t hz,bool must);
#define set_sys_clock_khz(khz,must) set_sys_clock_hz((khz)*1000u,must)
#define set_sys_clock_48mhz() set_sys_clock_hz(48000000,true)
bool check_sys_clock_hz(uint32_t hz,uint*vco,uint*post1,uint*post2); bool check_sys_clock_khz(uint32_t khz,uint*vco,uint*post1,uint*post2);
`,
'hardware/vreg.h':`enum vreg_voltage{VREG_VOLTAGE_0_85=6,VREG_VOLTAGE_0_90,VREG_VOLTAGE_0_95,VREG_VOLTAGE_1_00,VREG_VOLTAGE_1_05,VREG_VOLTAGE_1_10,VREG_VOLTAGE_1_15,VREG_VOLTAGE_1_20,VREG_VOLTAGE_1_25,VREG_VOLTAGE_1_30,VREG_VOLTAGE_DEFAULT=11};
#define vreg_set_voltage(v) ((void)0)
`,
'pico/binary_info.h':`#define bi_decl(...)
#define bi_decl_if_func_used(...)
#define bi_program_description(...)
#define bi_1pin_with_name(...)
#define bi_2pins_with_func(...)
`,
'pico/unique_id.h':`#include <pico/types.h>
#define PICO_UNIQUE_BOARD_ID_SIZE_BYTES 8
`,
'pico/multicore.h':`#include <pico/types.h>
void multicore_launch_core1(void(*f)(void));
`,
'hardware/watchdog.h':`#include <pico/types.h>
#define watchdog_enable(ms,p) ((void)0)
#define watchdog_update() ((void)0)
#define watchdog_caused_reboot() false
#define watchdog_enable_caused_reboot() false
void watchdog_reboot(uint32_t pc,uint32_t sp,uint32_t ms);
`,
'hardware/resets.h':`#define reset_block(m) ((void)0)
#define unreset_block(m) ((void)0)
#define unreset_block_wait(m) ((void)0)
`,
// ---- Pins ----
'hardware/gpio.h':`#include <hardware/address_mapped.h>
#include <hardware/irq.h>
#define NUM_BANK0_GPIOS 30
enum gpio_function{GPIO_FUNC_XIP=0,GPIO_FUNC_SPI=1,GPIO_FUNC_UART=2,GPIO_FUNC_I2C=3,GPIO_FUNC_PWM=4,GPIO_FUNC_SIO=5,GPIO_FUNC_PIO0=6,GPIO_FUNC_PIO1=7,GPIO_FUNC_GPCK=8,GPIO_FUNC_USB=9,GPIO_FUNC_NULL=0x1f}; typedef enum gpio_function gpio_function_t;
#define GPIO_OUT 1
#define GPIO_IN 0
enum gpio_irq_level{GPIO_IRQ_LEVEL_LOW=1,GPIO_IRQ_LEVEL_HIGH=2,GPIO_IRQ_EDGE_FALL=4,GPIO_IRQ_EDGE_RISE=8}; typedef void(*gpio_irq_callback_t)(uint gpio,uint32_t event_mask); enum gpio_slew_rate{GPIO_SLEW_RATE_SLOW,GPIO_SLEW_RATE_FAST}; enum gpio_drive_strength{GPIO_DRIVE_STRENGTH_2MA,GPIO_DRIVE_STRENGTH_4MA,GPIO_DRIVE_STRENGTH_8MA,GPIO_DRIVE_STRENGTH_12MA};
void gpio_init(uint n); void gpio_set_function(uint n,int f); int gpio_get_function(uint n); void gpio_set_dir(uint n,bool out); bool gpio_get_dir(uint n); void gpio_put(uint n,bool v); bool gpio_get(uint n); bool gpio_get_out_level(uint n); void gpio_set_pulls(uint n,bool up,bool down); void gpio_set_input_enabled(uint n,bool on); uint32_t gpio_get_all(void); void __pins(int how,int dir,uint32_t v,uint32_t mask);
void gpio_set_irq_enabled(uint n,uint32_t what,bool on); void gpio_set_irq_callback(gpio_irq_callback_t f); uint32_t gpio_get_irq_event_mask(uint n); void gpio_acknowledge_irq(uint n,uint32_t what); void gpio_set_irq_enabled_with_callback(uint n,uint32_t what,bool on,gpio_irq_callback_t f); void gpio_init_mask(uint32_t m);
#define gpio_deinit(n) gpio_set_function(n,GPIO_FUNC_NULL)
#define gpio_is_dir_out(n) gpio_get_dir(n)
#define gpio_pull_up(n) gpio_set_pulls(n,true,false)
#define gpio_pull_down(n) gpio_set_pulls(n,false,true)
#define gpio_disable_pulls(n) gpio_set_pulls(n,false,false)
#define gpio_set_mask(m) __pins(1,0,m,0xffffffff)
#define gpio_clr_mask(m) __pins(2,0,m,0xffffffff)
#define gpio_xor_mask(m) __pins(3,0,m,0xffffffff)
#define gpio_put_masked(m,v) __pins(0,0,v,m)
#define gpio_put_all(v) __pins(0,0,v,0xffffffff)
#define gpio_set_dir_out_masked(m) __pins(1,1,m,0xffffffff)
#define gpio_set_dir_in_masked(m) __pins(2,1,m,0xffffffff)
#define gpio_set_dir_masked(m,v) __pins(0,1,v,m)
#define gpio_set_drive_strength(n,d) ((void)0)
#define gpio_set_slew_rate(n,r) ((void)0)
#define gpio_set_input_hysteresis_enabled(n,on) ((void)0)
`,
'hardware/structs/sio.h':`#include <hardware/address_mapped.h>
typedef struct{io_ro_32 cpuid;io_ro_32 gpio_in;io_ro_32 gpio_hi_in;uint32_t _pad0;io_rw_32 gpio_out;io_wo_32 gpio_set;io_wo_32 gpio_clr;io_wo_32 gpio_togl;io_rw_32 gpio_oe;io_wo_32 gpio_oe_set;io_wo_32 gpio_oe_clr;io_wo_32 gpio_oe_togl;}sio_hw_t;
#define sio_hw ((sio_hw_t*)0xd0000000)
`,
'hardware/structs/iobank0.h':`#include <hardware/address_mapped.h>
typedef struct{struct{io_ro_32 status;io_rw_32 ctrl;}io[30];}iobank0_hw_t;
#define iobank0_hw ((iobank0_hw_t*)0x40014000)
`,
'hardware/structs/padsbank0.h':`#include <hardware/address_mapped.h>
typedef struct{io_rw_32 voltage_select;io_rw_32 io[30];}padsbank0_hw_t;
#define padsbank0_hw ((padsbank0_hw_t*)0x4001c000)
`,
// ---- PIO ----
'hardware/structs/pio.h':`#include <hardware/address_mapped.h>
#define NUM_PIOS 2
#define NUM_PIO_STATE_MACHINES 4
#define PIO_INSTRUCTION_COUNT 32
typedef struct{io_rw_32 clkdiv;io_rw_32 execctrl;io_rw_32 shiftctrl;io_ro_32 addr;io_rw_32 instr;io_rw_32 pinctrl;}pio_sm_hw_t; typedef struct{io_rw_32 inte;io_rw_32 intf;io_ro_32 ints;}pio_irq_ctrl_hw_t;
typedef struct{io_rw_32 ctrl;io_ro_32 fstat;io_rw_32 fdebug;io_ro_32 flevel;io_wo_32 txf[4];io_ro_32 rxf[4];io_rw_32 irq;io_wo_32 irq_force;io_rw_32 input_sync_bypass;io_ro_32 dbg_padout;io_ro_32 dbg_padoe;io_ro_32 dbg_cfginfo;io_wo_32 instr_mem[32];pio_sm_hw_t sm[4];io_ro_32 intr;union{struct{io_rw_32 inte0;io_rw_32 intf0;io_ro_32 ints0;io_rw_32 inte1;io_rw_32 intf1;io_ro_32 ints1;};pio_irq_ctrl_hw_t irq_ctrl[2];};}pio_hw_t;
#define pio0_hw ((pio_hw_t*)0x50200000)
#define pio1_hw ((pio_hw_t*)0x50300000)
`,
'hardware/pio_instructions.h':`#include <pico/types.h>
enum pio_src_dest{pio_pins=0,pio_x=1,pio_y=2,pio_null=3,pio_pindirs=4,pio_exec_mov=4,pio_status=5,pio_pc=5,pio_isr=6,pio_osr=7,pio_exec_out=7};
#define pio_encode_delay(n) ((uint)(n)<<8)
#define pio_encode_sideset(c,v) ((uint)(v)<<(13u-(c)))
#define pio_encode_sideset_opt(c,v) (0x1000u|((uint)(v)<<(12u-(c))))
#define __pio_op(o,a,n) ((uint)(((o)<<13)|((a)<<5)|(n)))
#define pio_encode_jmp(a) __pio_op(0,0,a)
#define pio_encode_jmp_not_x(a) __pio_op(0,1,a)
#define pio_encode_jmp_x_dec(a) __pio_op(0,2,a)
#define pio_encode_jmp_not_y(a) __pio_op(0,3,a)
#define pio_encode_jmp_y_dec(a) __pio_op(0,4,a)
#define pio_encode_jmp_x_ne_y(a) __pio_op(0,5,a)
#define pio_encode_jmp_pin(a) __pio_op(0,6,a)
#define pio_encode_jmp_not_osre(a) __pio_op(0,7,a)
#define pio_encode_wait_gpio(p,n) __pio_op(1,((p)?4:0),n)
#define pio_encode_wait_pin(p,n) __pio_op(1,((p)?4:0)|1,n)
#define pio_encode_wait_irq(p,r,n) __pio_op(1,((p)?4:0)|2,((r)?16:0)|(n))
#define pio_encode_in(s,n) __pio_op(2,s,(n)&31)
#define pio_encode_out(d,n) __pio_op(3,d,(n)&31)
#define pio_encode_push(f,b) __pio_op(4,((f)?2:0)|((b)?1:0),0)
#define pio_encode_pull(e,b) __pio_op(4,4|((e)?2:0)|((b)?1:0),0)
#define pio_encode_mov(d,s) __pio_op(5,d,(s)&7)
#define pio_encode_mov_not(d,s) __pio_op(5,d,8|((s)&7))
#define pio_encode_mov_reverse(d,s) __pio_op(5,d,16|((s)&7))
#define pio_encode_irq_set(r,n) __pio_op(6,0,((r)?16:0)|(n))
#define pio_encode_irq_wait(r,n) __pio_op(6,1,((r)?16:0)|(n))
#define pio_encode_irq_clear(r,n) __pio_op(6,2,((r)?16:0)|(n))
#define pio_encode_set(d,v) __pio_op(7,d,v)
#define pio_encode_nop() pio_encode_mov(pio_y,pio_y)
`,
'hardware/pio.h':`#include <hardware/structs/pio.h>
#include <hardware/pio_instructions.h>
#include <hardware/gpio.h>
#include <hardware/dma.h>
typedef pio_hw_t*PIO; typedef struct{uint32_t clkdiv;uint32_t execctrl;uint32_t shiftctrl;uint32_t pinctrl;}pio_sm_config; typedef struct pio_program{const uint16_t*instructions;uint8_t length;int8_t origin;uint8_t pio_version;uint8_t used_gpio_ranges;}pio_program_t;
enum pio_fifo_join{PIO_FIFO_JOIN_NONE=0,PIO_FIFO_JOIN_TX=1,PIO_FIFO_JOIN_RX=2}; enum pio_mov_status_type{STATUS_TX_LESSTHAN=0,STATUS_RX_LESSTHAN=1}; enum pio_interrupt_source{pis_sm0_rx_fifo_not_empty,pis_sm1_rx_fifo_not_empty,pis_sm2_rx_fifo_not_empty,pis_sm3_rx_fifo_not_empty,pis_sm0_tx_fifo_not_full,pis_sm1_tx_fifo_not_full,pis_sm2_tx_fifo_not_full,pis_sm3_tx_fifo_not_full,pis_interrupt0,pis_interrupt1,pis_interrupt2,pis_interrupt3}; typedef enum pio_interrupt_source pio_interrupt_source_t;
#define pio0 pio0_hw
#define pio1 pio1_hw
#define pio_get_index(p) (((uint32_t)(p)>>20)&1)
#define PIO_NUM(p) pio_get_index(p)
#define pio_get_gpio_function(p) (GPIO_FUNC_PIO0+pio_get_index(p))
#define pio_gpio_init(p,n) gpio_set_function(n,pio_get_gpio_function(p))
#define pio_get_dreq(p,sm,tx) (8*pio_get_index(p)+((tx)?0:4)+(sm))
#define pio_get_irq_num(p,n) (PIO0_IRQ_0+2*pio_get_index(p)+(n))
extern uint32_t __pio_used[2]; extern uint8_t __pio_claimed[2]; void __pio_pins(PIO p,int dirs,uint32_t v,uint32_t mask);
${`pio_sm_config pio_get_default_sm_config(void); void sm_config_set_out_pins(pio_sm_config*c,uint base,uint n); void sm_config_set_out_pin_base(pio_sm_config*c,uint base); void sm_config_set_set_pins(pio_sm_config*c,uint base,uint n); void sm_config_set_in_pins(pio_sm_config*c,uint base); void sm_config_set_in_pin_base(pio_sm_config*c,uint base); void sm_config_set_sideset_pins(pio_sm_config*c,uint base); void sm_config_set_sideset(pio_sm_config*c,uint n,bool opt,bool dirs); void sm_config_set_clkdiv_int_frac(pio_sm_config*c,uint16_t n,uint8_t f); void sm_config_set_clkdiv(pio_sm_config*c,float d); void sm_config_set_wrap(pio_sm_config*c,uint target,uint wrap); void sm_config_set_jmp_pin(pio_sm_config*c,uint n); void sm_config_set_in_shift(pio_sm_config*c,bool right,bool on,uint n); void sm_config_set_out_shift(pio_sm_config*c,bool right,bool on,uint n); void sm_config_set_fifo_join(pio_sm_config*c,int j); void sm_config_set_mov_status(pio_sm_config*c,int sel,uint n);
void pio_sm_set_config(PIO p,uint sm,const pio_sm_config*c); bool pio_can_add_program(PIO p,const pio_program_t*g); uint pio_add_program(PIO p,const pio_program_t*g); bool pio_can_add_program_at_offset(PIO p,const pio_program_t*g,uint o); void pio_add_program_at_offset(PIO p,const pio_program_t*g,uint o); void pio_remove_program(PIO p,const pio_program_t*g,uint o); void pio_clear_instruction_memory(PIO p); void pio_sm_init(PIO p,uint sm,uint pc,const pio_sm_config*c); void pio_sm_set_enabled(PIO p,uint sm,bool on);
void pio_sm_put(PIO p,uint sm,uint32_t v); uint32_t pio_sm_get(PIO p,uint sm); void pio_sm_put_blocking(PIO p,uint sm,uint32_t v); uint32_t pio_sm_get_blocking(PIO p,uint sm); void pio_sm_drain_tx_fifo(PIO p,uint sm); void pio_sm_set_clkdiv(PIO p,uint sm,float d); void pio_sm_clear_fifos(PIO p,uint sm); void pio_sm_set_wrap(PIO p,uint sm,uint target,uint wrap); void pio_sm_set_consecutive_pindirs(PIO p,uint sm,uint base,uint n,bool out); void pio_sm_claim(PIO p,uint sm); int pio_claim_unused_sm(PIO p,bool must); void pio_set_irq0_source_enabled(PIO p,int s,bool on); void pio_set_irq1_source_enabled(PIO p,int s,bool on);`}
#define pio_sm_restart(p,sm) hw_set_bits(&(p)->ctrl,16u<<(sm))
#define pio_sm_clkdiv_restart(p,sm) hw_set_bits(&(p)->ctrl,256u<<(sm))
#define pio_clkdiv_restart_sm_mask(p,m) hw_set_bits(&(p)->ctrl,(uint32_t)(m)<<8)
#define pio_restart_sm_mask(p,m) hw_set_bits(&(p)->ctrl,(uint32_t)(m)<<4)
#define pio_enable_sm_mask_in_sync(p,m) hw_set_bits(&(p)->ctrl,((uint32_t)(m)<<8)|(m))
#define pio_set_sm_mask_enabled(p,m,on) ((p)->ctrl=((p)->ctrl&~(uint32_t)(m))|((on)?(m):0u))
#define pio_sm_exec(p,s_,i) ((p)->sm[s_].instr=(i))
#define pio_sm_is_exec_stalled(p,s_) (((p)->sm[s_].execctrl>>31)&1)
#define pio_sm_get_pc(p,s_) ((uint8_t)(p)->sm[s_].addr)
#define pio_sm_set_clkdiv_int_frac(p,s_,n,f) ((p)->sm[s_].clkdiv=((uint32_t)(n)<<16)|((uint32_t)(f)<<8))
#define pio_sm_is_tx_fifo_full(p,sm) (((p)->fstat>>(16+(sm)))&1)
#define pio_sm_is_tx_fifo_empty(p,sm) (((p)->fstat>>(24+(sm)))&1)
#define pio_sm_is_rx_fifo_full(p,sm) (((p)->fstat>>(sm))&1)
#define pio_sm_is_rx_fifo_empty(p,sm) (((p)->fstat>>(8+(sm)))&1)
#define pio_sm_get_tx_fifo_level(p,sm) (((p)->flevel>>(8*(sm)))&15)
#define pio_sm_get_rx_fifo_level(p,sm) (((p)->flevel>>(8*(sm)+4))&15)
#define pio_sm_set_pins(p,sm,v) __pio_pins(p,0,v,0xffffffff)
#define pio_sm_set_pins_with_mask(p,sm,v,m) __pio_pins(p,0,v,m)
#define pio_sm_set_pindirs_with_mask(p,sm,v,m) __pio_pins(p,1,v,m)
#define pio_interrupt_get(p,n) (((p)->irq>>(n))&1)
#define pio_interrupt_clear(p,n) ((p)->irq=1u<<(n))
#define pio_sm_unclaim(p,sm) (__pio_claimed[pio_get_index(p)]&=~(1u<<(sm)))
#define pio_sm_is_claimed(p,sm) ((__pio_claimed[pio_get_index(p)]>>(sm))&1)
#define pio_set_irqn_source_enabled(p,n,s_,on) ((n)?pio_set_irq1_source_enabled(p,s_,on):pio_set_irq0_source_enabled(p,s_,on))
`,
// ---- DMA ----
'hardware/structs/dma.h':`#include <hardware/address_mapped.h>
#define NUM_DMA_CHANNELS 12
typedef struct{io_rw_32 read_addr;io_rw_32 write_addr;io_rw_32 transfer_count;io_rw_32 ctrl_trig;io_rw_32 al1_ctrl;io_rw_32 al1_read_addr;io_rw_32 al1_write_addr;io_rw_32 al1_transfer_count_trig;io_rw_32 al2_ctrl;io_rw_32 al2_transfer_count;io_rw_32 al2_read_addr;io_rw_32 al2_write_addr_trig;io_rw_32 al3_ctrl;io_rw_32 al3_write_addr;io_rw_32 al3_transfer_count;io_rw_32 al3_read_addr_trig;}dma_channel_hw_t;
typedef struct{dma_channel_hw_t ch[12];uint32_t _pad0[64];io_rw_32 intr;io_rw_32 inte0;io_rw_32 intf0;io_rw_32 ints0;uint32_t _pad1;io_rw_32 inte1;io_rw_32 intf1;io_rw_32 ints1;io_rw_32 timer[4];io_wo_32 multi_channel_trigger;io_rw_32 sniff_ctrl;io_rw_32 sniff_data;uint32_t _pad2;io_ro_32 fifo_levels;io_wo_32 abort;}dma_hw_t;
#define dma_hw ((dma_hw_t*)0x50000000)
#define DMA_CH0_CTRL_TRIG_EN_BITS 1u
#define DMA_CH0_CTRL_TRIG_BUSY_BITS 0x1000000u
`,
'hardware/dma.h':`#include <hardware/structs/dma.h>
#include <hardware/irq.h>
enum dreq_num_rp2040{${list(8,i=>`DREQ_PIO0_${i<4?'TX':'RX'}${i&3}=${i}`,',')},${list(8,i=>`DREQ_PIO1_${i<4?'TX':'RX'}${i&3}=${i+8}`,',')},DREQ_SPI0_TX=16,DREQ_SPI0_RX,DREQ_SPI1_TX,DREQ_SPI1_RX,DREQ_UART0_TX,DREQ_UART0_RX,DREQ_UART1_TX,DREQ_UART1_RX,${list(8,i=>`DREQ_PWM_WRAP${i}=${24+i}`,',')},DREQ_ADC=36,DREQ_DMA_TIMER0=0x3b,DREQ_DMA_TIMER1,DREQ_DMA_TIMER2,DREQ_DMA_TIMER3,DREQ_FORCE=0x3f}; enum dma_channel_transfer_size{DMA_SIZE_8,DMA_SIZE_16,DMA_SIZE_32}; typedef struct{uint32_t ctrl;}dma_channel_config;
extern uint16_t __dma_claimed; extern uint8_t __dma_timers;
#define dma_channel_hw_addr(c) (&dma_hw->ch[c])
int dma_claim_unused_channel(bool must); int dma_claim_unused_timer(bool must); void dma_channel_claim(uint c); dma_channel_config dma_channel_get_default_config(uint c); dma_channel_config dma_get_channel_config(uint c); void channel_config_set_read_increment(dma_channel_config*c,bool on); void channel_config_set_write_increment(dma_channel_config*c,bool on); void channel_config_set_dreq(dma_channel_config*c,uint n); void channel_config_set_chain_to(dma_channel_config*c,uint n); void channel_config_set_transfer_data_size(dma_channel_config*c,int size); void channel_config_set_ring(dma_channel_config*c,bool write,uint bits); void channel_config_set_bswap(dma_channel_config*c,bool on); void channel_config_set_irq_quiet(dma_channel_config*c,bool on); void channel_config_set_high_priority(dma_channel_config*c,bool on); void channel_config_set_enable(dma_channel_config*c,bool on);
void dma_channel_set_config(uint c,const dma_channel_config*g,bool go); void dma_channel_configure(uint c,const dma_channel_config*g,volatile void*to,const volatile void*from,uint n,bool go); void dma_channel_set_read_addr(uint c,const volatile void*p,bool go); void dma_channel_set_write_addr(uint c,volatile void*p,bool go); void dma_channel_set_trans_count(uint c,uint32_t n,bool go); void dma_channel_wait_for_finish_blocking(uint c); void dma_channel_transfer_from_buffer_now(uint c,const volatile void*p,uint32_t n); void dma_channel_transfer_to_buffer_now(uint c,volatile void*p,uint32_t n); void dma_channel_set_irq0_enabled(uint c,bool on); void dma_channel_set_irq1_enabled(uint c,bool on); void dma_channel_cleanup(uint c);
#define dma_channel_unclaim(c) (__dma_claimed&=~(1u<<(c)))
#define dma_channel_start(c) (dma_hw->multi_channel_trigger=1u<<(c))
#define dma_start_channel_mask(m) (dma_hw->multi_channel_trigger=(m))
#define dma_channel_abort(c) (dma_hw->abort=1u<<(c))
#define dma_channel_is_busy(c) ((dma_hw->ch[c].al1_ctrl>>24)&1)
#define dma_channel_acknowledge_irq0(c) (dma_hw->ints0=1u<<(c))
#define dma_channel_acknowledge_irq1(c) (dma_hw->ints1=1u<<(c))
#define dma_channel_get_irq0_status(c) ((dma_hw->ints0>>(c))&1)
#define dma_channel_get_irq1_status(c) ((dma_hw->ints1>>(c))&1)
#define dma_timer_set_fraction(t,x,y) (dma_hw->timer[t]=((uint32_t)(x)<<16)|(y))
#define dma_get_timer_dreq(t) (DREQ_DMA_TIMER0+(t))
#define dma_set_irq0_channel_mask_enabled(m,on) ((on)?hw_set_bits(&dma_hw->inte0,m):hw_clear_bits(&dma_hw->inte0,m))
`,
// ---- PWM ----
'hardware/pwm.h':`#include <hardware/address_mapped.h>
#include <hardware/gpio.h>
#define NUM_PWM_SLICES 8
#define PWM_CHAN_A 0
#define PWM_CHAN_B 1
enum pwm_chan{__pwm_a,__pwm_b}; enum pwm_clkdiv_mode{PWM_DIV_FREE_RUNNING,PWM_DIV_B_HIGH,PWM_DIV_B_RISING,PWM_DIV_B_FALLING}; typedef struct{uint32_t csr;uint32_t div;uint32_t top;}pwm_config;
typedef struct{io_rw_32 csr;io_rw_32 div;io_rw_32 ctr;io_rw_32 cc;io_rw_32 top;}pwm_slice_hw_t; typedef struct{pwm_slice_hw_t slice[8];io_rw_32 en;io_rw_32 intr;io_rw_32 inte;io_rw_32 intf;io_ro_32 ints;}pwm_hw_t;
#define pwm_hw ((pwm_hw_t*)0x40050000)
#define pwm_gpio_to_slice_num(n) (((uint)(n)>>1)&7)
#define pwm_gpio_to_channel(n) ((uint)(n)&1)
pwm_config pwm_get_default_config(void); void pwm_config_set_phase_correct(pwm_config*c,bool on); void pwm_config_set_clkdiv(pwm_config*c,float d); void pwm_config_set_clkdiv_int_frac(pwm_config*c,uint8_t n,uint8_t f); void pwm_config_set_clkdiv_int(pwm_config*c,uint n); void pwm_config_set_wrap(pwm_config*c,uint16_t w); void pwm_config_set_output_polarity(pwm_config*c,bool a,bool b); void pwm_config_set_clkdiv_mode(pwm_config*c,int m); void pwm_init(uint s,pwm_config*c,bool go); void pwm_set_chan_level(uint s,uint ch,uint16_t v); void pwm_set_clkdiv(uint s,float d); void pwm_set_enabled(uint s,bool on); void pwm_set_phase_correct(uint s,bool on); void pwm_set_output_polarity(uint s,bool a,bool b); void pwm_set_irq_enabled(uint s,bool on);
#define pwm_set_wrap(s,w) (pwm_hw->slice[s].top=(uint16_t)(w))
#define pwm_set_both_levels(s,a,b) (pwm_hw->slice[s].cc=((uint32_t)(b)<<16)|(uint16_t)(a))
#define pwm_set_gpio_level(n,v) pwm_set_chan_level(pwm_gpio_to_slice_num(n),pwm_gpio_to_channel(n),v)
#define pwm_get_counter(s) ((uint16_t)pwm_hw->slice[s].ctr)
#define pwm_set_counter(s,v) (pwm_hw->slice[s].ctr=(uint16_t)(v))
#define pwm_set_clkdiv_int_frac(s,n,f) (pwm_hw->slice[s].div=((uint32_t)(n)<<4)|(f))
#define pwm_set_mask_enabled(m) (pwm_hw->en=(m))
#define pwm_clear_irq(s) (pwm_hw->intr=1u<<(s))
#define pwm_get_irq_status_mask() (pwm_hw->ints)
#define pwm_get_dreq(s) (24+(s))
`,
// ---- Converter and buses ----
'hardware/adc.h':`#include <hardware/address_mapped.h>
#define ADC_BASE_PIN 26
#define NUM_ADC_CHANNELS 5
#define ADC_TEMPERATURE_CHANNEL_NUM 4
#define adc_set_temp_sensor_enabled(on) ((void)0)
#define adc_set_clkdiv(d) ((void)0)
void adc_init(void); void adc_gpio_init(uint n); void adc_select_input(uint n); uint adc_get_selected_input(void); uint16_t adc_read(void);
`,
'hardware/uart.h':`#include <hardware/address_mapped.h>
#include <pico/error.h>
typedef struct uart_inst{uint32_t __n;}uart_inst_t; typedef enum{UART_PARITY_NONE,UART_PARITY_EVEN,UART_PARITY_ODD}uart_parity_t;
#define uart0 ((uart_inst_t*)0x40034000)
#define uart1 ((uart_inst_t*)0x40038000)
uint __uart_init(int n,uint baud); void __uart_format(int n,uint bits,uint stops,int parity); void __uart_write(int n,const uint8_t*p,size_t k); int __uart_state(int n,int what); int __uart_getc(int n); void __uart_drain(int n); void __uart_irq(int n,bool rx,bool tx); void uart_putc(uart_inst_t*u,char c); void uart_puts(uart_inst_t*u,const char*s); void uart_read_blocking(uart_inst_t*u,uint8_t*p,size_t k);
#define __uart_n(u) (((uint32_t)(u)-0x40034000)>>14)
#define uart_get_index(u) __uart_n(u)
#define uart_init(u,b) __uart_init(__uart_n(u),b)
#define uart_set_baudrate(u,b) __uart_init(__uart_n(u),b)
#define uart_deinit(u) ((void)0)
#define uart_set_format(u,b,s,p) __uart_format(__uart_n(u),b,s,p)
#define uart_set_hw_flow(u,a,b) ((void)0)
#define uart_set_fifo_enabled(u,on) ((void)0)
#define uart_set_translate_crlf(u,on) ((void)0)
#define uart_putc_raw(u,c) uart_putc(u,c)
#define uart_write_blocking(u,p,k) __uart_write(__uart_n(u),p,k)
#define uart_is_readable(u) __uart_state(__uart_n(u),0)
#define uart_is_writable(u) __uart_state(__uart_n(u),1)
#define uart_getc(u) ((char)__uart_getc(__uart_n(u)))
#define uart_tx_wait_blocking(u) __uart_drain(__uart_n(u))
#define uart_set_irq_enables(u,rx,tx) __uart_irq(__uart_n(u),rx,tx)
`,
'hardware/i2c.h':`#include <hardware/address_mapped.h>
#include <pico/time.h>
#include <pico/error.h>
typedef struct i2c_inst{uint32_t __n;}i2c_inst_t;
#define i2c0 ((i2c_inst_t*)0x40044000)
#define i2c1 ((i2c_inst_t*)0x40048000)
#define i2c_default i2c0
#define PICO_DEFAULT_I2C 0
#define PICO_DEFAULT_I2C_SDA_PIN 4
#define PICO_DEFAULT_I2C_SCL_PIN 5
#define __i2c_n(i) (((uint32_t)(i)-0x40044000)>>14)
#define i2c_hw_index(i) __i2c_n(i)
uint __i2c_init(int n,uint hz); int __i2c_move(int n,uint8_t a,void*p,size_t k,bool stay,int64_t us,bool reads);
#define i2c_init(i,hz) __i2c_init(__i2c_n(i),hz)
#define i2c_set_baudrate(i,hz) __i2c_init(__i2c_n(i),hz)
#define __i2c_left(t) ((t)>time_us_64()?(int64_t)((t)-time_us_64()):0LL)
#define i2c_deinit(i) ((void)0)
#define i2c_write_blocking(i,a,p,k,s) __i2c_move(__i2c_n(i),a,(void*)(p),k,s,-1,false)
#define i2c_read_blocking(i,a,p,k,s) __i2c_move(__i2c_n(i),a,(void*)(p),k,s,-1,true)
#define i2c_write_timeout_us(i,a,p,k,s,us) __i2c_move(__i2c_n(i),a,(void*)(p),k,s,us,false)
#define i2c_read_timeout_us(i,a,p,k,s,us) __i2c_move(__i2c_n(i),a,(void*)(p),k,s,us,true)
#define i2c_write_blocking_until(i,a,p,k,s,t) __i2c_move(__i2c_n(i),a,(void*)(p),k,s,__i2c_left(t),false)
#define i2c_read_blocking_until(i,a,p,k,s,t) __i2c_move(__i2c_n(i),a,(void*)(p),k,s,__i2c_left(t),true)
`,
'hardware/spi.h':`#include <hardware/address_mapped.h>
typedef struct spi_inst{uint32_t __n;}spi_inst_t; typedef enum{SPI_CPHA_0,SPI_CPHA_1}spi_cpha_t; typedef enum{SPI_CPOL_0,SPI_CPOL_1}spi_cpol_t; typedef enum{SPI_LSB_FIRST,SPI_MSB_FIRST}spi_order_t;
#define spi0 ((spi_inst_t*)0x4003c000)
#define spi1 ((spi_inst_t*)0x40040000)
#define spi_default spi0
#define PICO_DEFAULT_SPI_RX_PIN 16
#define PICO_DEFAULT_SPI_CSN_PIN 17
#define PICO_DEFAULT_SPI_SCK_PIN 18
#define PICO_DEFAULT_SPI_TX_PIN 19
#define __spi_n(i) (((uint32_t)(i)-0x4003c000)>>14)
#define spi_get_index(i) __spi_n(i)
uint __spi_init(int n,uint hz,bool keep); void __spi_format(int n,uint bits,int mode); int __spi_move(int n,const void*from,void*to,size_t k,int size,uint fill);
#define spi_init(i,hz) __spi_init(__spi_n(i),hz,false)
#define spi_set_baudrate(i,hz) __spi_init(__spi_n(i),hz,true)
#define spi_deinit(i) ((void)0)
#define spi_set_format(i,bits,cpol,cpha,order) __spi_format(__spi_n(i),bits,(cpol)*2+(cpha))
#define spi_is_busy(i) false
#define spi_write_blocking(i,p,k) __spi_move(__spi_n(i),p,(void*)0,k,1,0)
#define spi_read_blocking(i,v,p,k) __spi_move(__spi_n(i),(void*)0,p,k,1,v)
#define spi_write_read_blocking(i,p,q,k) __spi_move(__spi_n(i),p,q,k,1,0)
#define spi_write16_blocking(i,p,k) __spi_move(__spi_n(i),p,(void*)0,k,2,0)
#define spi_read16_blocking(i,v,p,k) __spi_move(__spi_n(i),(void*)0,p,k,2,v)
#define spi_write16_read16_blocking(i,p,q,k) __spi_move(__spi_n(i),p,q,k,2,0)
`,
};
base['pico/stdlib.h']=`#include <stdio.h>
#include <stdlib.h>
#include <pico/stdio.h>
#include <pico/time.h>
#include <hardware/gpio.h>
#include <hardware/uart.h>
#define PICO_DEFAULT_LED_PIN 25
#define PICO_DEFAULT_UART 0
#define PICO_DEFAULT_UART_TX_PIN 0
#define PICO_DEFAULT_UART_RX_PIN 1
#include <hardware/clocks.h>
#include <hardware/sync.h>
`;
for(const [name,from]of [['pico.h','pico/platform.h'],['pico/stdio_usb.h','pico/stdio.h'],['pico/sem.h','pico/types.h'],['hardware/structs/pwm.h','hardware/pwm.h'],['hardware/structs/timer.h','hardware/timer.h'],['pico/sync.h','hardware/sync.h'],['pico/float.h','math.h'],['pico/double.h','math.h'],['hardware/regs/addressmap.h','hardware/address_mapped.h'],['hardware/regs/dreq.h','hardware/dma.h'],['hardware/regs/intctrl.h','hardware/irq.h'],['hardware/regs/dma.h','hardware/structs/dma.h'],['hardware/pll.h','hardware/clocks.h'],['hardware/structs/clocks.h','hardware/clocks.h'],['pico/printf.h','stdio.h']])base[name]=base[from];
export const headers=base;
const field=(name,where,at,bits)=>`void ${name}{c->${where}=(c->${where}&~${'0x'+((2**bits-1)*2**at).toString(16)}u)|((uint32_t)(v)<<${at});}`;
/** What is written in C and only read when it is used. */
export const sources={...shared,
__pio_used:'uint32_t __pio_used[2];',__pio_claimed:'uint8_t __pio_claimed[2];',__dma_claimed:'uint16_t __dma_claimed;',__dma_timers:'uint8_t __dma_timers;',
gpio_set_irq_enabled_with_callback:'void gpio_set_irq_enabled_with_callback(uint n,uint32_t what,bool on,gpio_irq_callback_t f){gpio_set_irq_enabled(n,what,on);gpio_set_irq_callback(f);if(on)irq_set_enabled(IO_IRQ_BANK0,true);}',
gpio_init_mask:'void gpio_init_mask(uint32_t m){for(uint i=0;i<30;i++)if(m>>i&1)gpio_init(i);}',
pio_get_default_sm_config:'pio_sm_config pio_get_default_sm_config(void){pio_sm_config c={0,0,0,0};c.clkdiv=0x10000;c.execctrl=31u<<12;c.shiftctrl=0xc0000;return c;}',
sm_config_set_out_pins:'void sm_config_set_out_pins(pio_sm_config*c,uint base,uint n){c->pinctrl=(c->pinctrl&~0x3f0001fu)|(base<<0)|(n<<20);}',
sm_config_set_out_pin_base:field('sm_config_set_out_pin_base(pio_sm_config*c,uint v)','pinctrl',0,5),
sm_config_set_set_pins:'void sm_config_set_set_pins(pio_sm_config*c,uint base,uint n){c->pinctrl=(c->pinctrl&~0x1c0003e0u)|(base<<5)|(n<<26);}',
sm_config_set_in_pins:field('sm_config_set_in_pins(pio_sm_config*c,uint v)','pinctrl',15,5),sm_config_set_in_pin_base:field('sm_config_set_in_pin_base(pio_sm_config*c,uint v)','pinctrl',15,5),
sm_config_set_sideset_pins:field('sm_config_set_sideset_pins(pio_sm_config*c,uint v)','pinctrl',10,5),
sm_config_set_sideset:'void sm_config_set_sideset(pio_sm_config*c,uint n,bool opt,bool dirs){c->pinctrl=(c->pinctrl&~0xe0000000u)|(n<<29);c->execctrl=(c->execctrl&~0x60000000u)|((uint32_t)opt<<30)|((uint32_t)dirs<<29);}',
sm_config_set_clkdiv_int_frac:'void sm_config_set_clkdiv_int_frac(pio_sm_config*c,uint16_t n,uint8_t f){c->clkdiv=((uint32_t)n<<16)|((uint32_t)f<<8);}',
sm_config_set_clkdiv:'void sm_config_set_clkdiv(pio_sm_config*c,float d){uint32_t n=(uint32_t)d;uint32_t f=n?(uint32_t)((d-(float)n)*256.0f):0;c->clkdiv=(n<<16)|(f<<8);}',
sm_config_set_wrap:'void sm_config_set_wrap(pio_sm_config*c,uint target,uint wrap){c->execctrl=(c->execctrl&~0x1ff80u)|(target<<7)|(wrap<<12);}',
sm_config_set_jmp_pin:field('sm_config_set_jmp_pin(pio_sm_config*c,uint v)','execctrl',24,5),
sm_config_set_in_shift:'void sm_config_set_in_shift(pio_sm_config*c,bool right,bool on,uint n){c->shiftctrl=(c->shiftctrl&~0x1f50000u)|((uint32_t)right<<18)|((uint32_t)on<<16)|((n&31u)<<20);}',
sm_config_set_out_shift:'void sm_config_set_out_shift(pio_sm_config*c,bool right,bool on,uint n){c->shiftctrl=(c->shiftctrl&~0x3e0a0000u)|((uint32_t)right<<19)|((uint32_t)on<<17)|((n&31u)<<25);}',
sm_config_set_fifo_join:field('sm_config_set_fifo_join(pio_sm_config*c,int v)','shiftctrl',30,2),
sm_config_set_mov_status:'void sm_config_set_mov_status(pio_sm_config*c,int sel,uint n){c->execctrl=(c->execctrl&~0x1fu)|((uint32_t)sel<<4)|(n&15u);}',
pio_sm_set_config:'void pio_sm_set_config(PIO p,uint sm,const pio_sm_config*c){p->sm[sm].clkdiv=c->clkdiv;p->sm[sm].execctrl=c->execctrl;p->sm[sm].shiftctrl=c->shiftctrl;p->sm[sm].pinctrl=c->pinctrl;}',
__pio_find:'int __pio_find(PIO p,const pio_program_t*g){uint32_t used=__pio_used[pio_get_index(p)],mask=g->length>=32?0xffffffffu:(1u<<g->length)-1u;if(g->origin>=0)return g->origin+g->length<=32&&!(used&(mask<<g->origin))?g->origin:-1;for(int o=32-g->length;o>=0;o--)if(!(used&(mask<<o)))return o;return -1;}',
pio_can_add_program:'int __pio_find(PIO p,const pio_program_t*g);bool pio_can_add_program(PIO p,const pio_program_t*g){return __pio_find(p,g)>=0;}',
pio_can_add_program_at_offset:'bool pio_can_add_program_at_offset(PIO p,const pio_program_t*g,uint o){uint32_t mask=g->length>=32?0xffffffffu:(1u<<g->length)-1u;return (g->origin<0||g->origin==(int)o)&&o+g->length<=32&&!(__pio_used[pio_get_index(p)]&(mask<<o));}',
pio_add_program:'int __pio_find(PIO p,const pio_program_t*g);uint pio_add_program(PIO p,const pio_program_t*g){int o=__pio_find(p,g);if(o<0)panic("No program space");pio_add_program_at_offset(p,g,o);return o;}',
// A jump goes where the program has been put.
pio_add_program_at_offset:'void pio_add_program_at_offset(PIO p,const pio_program_t*g,uint o){uint32_t mask=g->length>=32?0xffffffffu:(1u<<g->length)-1u;if((g->origin>=0&&g->origin!=(int)o)||o+g->length>32||(__pio_used[pio_get_index(p)]&(mask<<o)))panic("No program space");for(uint i=0;i<g->length;i++){uint16_t w=g->instructions[i];p->instr_mem[o+i]=(w>>13)==0?w+o:w;}__pio_used[pio_get_index(p)]|=mask<<o;}',
pio_remove_program:'void pio_remove_program(PIO p,const pio_program_t*g,uint o){uint32_t mask=g->length>=32?0xffffffffu:(1u<<g->length)-1u;__pio_used[pio_get_index(p)]&=~(mask<<o);}',
pio_clear_instruction_memory:'void pio_clear_instruction_memory(PIO p){__pio_used[pio_get_index(p)]=0;for(uint i=0;i<32;i++)p->instr_mem[i]=i;}',
pio_sm_init:'void pio_sm_init(PIO p,uint sm,uint pc,const pio_sm_config*c){pio_sm_config d=pio_get_default_sm_config();pio_sm_set_enabled(p,sm,false);pio_sm_set_config(p,sm,c?c:&d);pio_sm_clear_fifos(p,sm);p->fdebug=0x01010101u<<sm;pio_sm_restart(p,sm);pio_sm_clkdiv_restart(p,sm);pio_sm_exec(p,sm,pio_encode_jmp(pc));}',
pio_sm_set_enabled:'void pio_sm_set_enabled(PIO p,uint sm,bool on){p->ctrl=(p->ctrl&~(1u<<sm))|((uint32_t)on<<sm);}',
pio_sm_drain_tx_fifo:'void pio_sm_drain_tx_fifo(PIO p,uint sm){uint i=p->sm[sm].shiftctrl&0x20000u?pio_encode_out(pio_null,32):pio_encode_pull(false,false);while(!pio_sm_is_tx_fifo_empty(p,sm))pio_sm_exec(p,sm,i);}',
pio_sm_set_clkdiv:'void pio_sm_set_clkdiv(PIO p,uint sm,float d){pio_sm_config c;sm_config_set_clkdiv(&c,d);p->sm[sm].clkdiv=c.clkdiv;}',
pio_sm_clear_fifos:'void pio_sm_clear_fifos(PIO p,uint sm){hw_xor_bits(&p->sm[sm].shiftctrl,0x80000000u);hw_xor_bits(&p->sm[sm].shiftctrl,0x80000000u);}',
pio_sm_set_wrap:'void pio_sm_set_wrap(PIO p,uint sm,uint target,uint wrap){p->sm[sm].execctrl=(p->sm[sm].execctrl&~0x1ff80u)|(target<<7)|(wrap<<12);}',
pio_sm_set_consecutive_pindirs:'void pio_sm_set_consecutive_pindirs(PIO p,uint sm,uint base,uint n,bool out){uint32_t m=0;for(uint i=0;i<n;i++)m|=1u<<((base+i)&31u);__pio_pins(p,1,out?m:0,m);}',
pio_sm_claim:'void pio_sm_claim(PIO p,uint sm){if(pio_sm_is_claimed(p,sm))panic("PIO SM %d already claimed",sm);__pio_claimed[pio_get_index(p)]|=1u<<sm;}',
pio_claim_unused_sm:'int pio_claim_unused_sm(PIO p,bool must){for(int i=0;i<4;i++)if(!pio_sm_is_claimed(p,i)){pio_sm_claim(p,i);return i;}if(must)panic("No PIO state machines are available");return -1;}',
pio_set_irq0_source_enabled:'void pio_set_irq0_source_enabled(PIO p,int s,bool on){if(on)hw_set_bits(&p->inte0,1u<<s);else hw_clear_bits(&p->inte0,1u<<s);}',pio_set_irq1_source_enabled:'void pio_set_irq1_source_enabled(PIO p,int s,bool on){if(on)hw_set_bits(&p->inte1,1u<<s);else hw_clear_bits(&p->inte1,1u<<s);}',
dma_claim_unused_channel:'int dma_claim_unused_channel(bool must){for(int i=0;i<12;i++)if(!(__dma_claimed>>i&1)){__dma_claimed|=1u<<i;return i;}if(must)panic("No DMA channels are available");return -1;}',dma_claim_unused_timer:'int dma_claim_unused_timer(bool must){for(int i=0;i<4;i++)if(!(__dma_timers>>i&1)){__dma_timers|=1u<<i;return i;}if(must)panic("No DMA timers are available");return -1;}',
dma_channel_claim:'void dma_channel_claim(uint c){if(__dma_claimed>>c&1)panic("DMA channel %d is already claimed",c);__dma_claimed|=1u<<c;}',
dma_channel_get_default_config:'dma_channel_config dma_channel_get_default_config(uint c){dma_channel_config g={0};g.ctrl=1u|(2u<<2)|(1u<<4)|(c<<11)|(0x3fu<<15);return g;}',dma_get_channel_config:'dma_channel_config dma_get_channel_config(uint c){dma_channel_config g;g.ctrl=dma_hw->ch[c].al1_ctrl&0xffffffu;return g;}',
...Object.fromEntries([['set_enable',0,1,'bool'],['set_high_priority',1,1,'bool'],['set_transfer_data_size',2,2,'int'],['set_read_increment',4,1,'bool'],['set_write_increment',5,1,'bool'],['set_chain_to',11,4,'uint'],['set_dreq',15,6,'uint'],['set_irq_quiet',21,1,'bool'],['set_bswap',22,1,'bool']].map(([n,at,bits,type])=>['channel_config_'+n,field(`channel_config_${n}(dma_channel_config*c,${type} v)`,'ctrl',at,bits)])),
channel_config_set_ring:'void channel_config_set_ring(dma_channel_config*c,bool write,uint bits){c->ctrl=(c->ctrl&~0x7c0u)|(bits<<6)|((uint32_t)write<<10);}',
dma_channel_set_config:'void dma_channel_set_config(uint c,const dma_channel_config*g,bool go){if(go)dma_hw->ch[c].ctrl_trig=g->ctrl;else dma_hw->ch[c].al1_ctrl=g->ctrl;}',
dma_channel_configure:'void dma_channel_configure(uint c,const dma_channel_config*g,volatile void*to,const volatile void*from,uint n,bool go){dma_hw->ch[c].read_addr=(uint32_t)from;dma_hw->ch[c].write_addr=(uint32_t)to;dma_hw->ch[c].transfer_count=n;dma_channel_set_config(c,g,go);}',
dma_channel_set_read_addr:'void dma_channel_set_read_addr(uint c,const volatile void*p,bool go){if(go)dma_hw->ch[c].al3_read_addr_trig=(uint32_t)p;else dma_hw->ch[c].read_addr=(uint32_t)p;}',dma_channel_set_write_addr:'void dma_channel_set_write_addr(uint c,volatile void*p,bool go){if(go)dma_hw->ch[c].al2_write_addr_trig=(uint32_t)p;else dma_hw->ch[c].write_addr=(uint32_t)p;}',dma_channel_set_trans_count:'void dma_channel_set_trans_count(uint c,uint32_t n,bool go){if(go)dma_hw->ch[c].al1_transfer_count_trig=n;else dma_hw->ch[c].transfer_count=n;}',
dma_channel_transfer_from_buffer_now:'void dma_channel_transfer_from_buffer_now(uint c,const volatile void*p,uint32_t n){dma_hw->ch[c].read_addr=(uint32_t)p;dma_hw->ch[c].al1_transfer_count_trig=n;}',dma_channel_transfer_to_buffer_now:'void dma_channel_transfer_to_buffer_now(uint c,volatile void*p,uint32_t n){dma_hw->ch[c].write_addr=(uint32_t)p;dma_hw->ch[c].al1_transfer_count_trig=n;}',
dma_channel_set_irq0_enabled:'void dma_channel_set_irq0_enabled(uint c,bool on){if(on)hw_set_bits(&dma_hw->inte0,1u<<c);else hw_clear_bits(&dma_hw->inte0,1u<<c);}',dma_channel_set_irq1_enabled:'void dma_channel_set_irq1_enabled(uint c,bool on){if(on)hw_set_bits(&dma_hw->inte1,1u<<c);else hw_clear_bits(&dma_hw->inte1,1u<<c);}',dma_channel_cleanup:'void dma_channel_cleanup(uint c){dma_hw->ch[c].al1_ctrl=0;dma_channel_set_irq0_enabled(c,false);dma_channel_set_irq1_enabled(c,false);dma_channel_abort(c);dma_channel_acknowledge_irq0(c);}',
pwm_get_default_config:'pwm_config pwm_get_default_config(void){pwm_config c={0,16,0xffff};return c;}',pwm_config_set_phase_correct:field('pwm_config_set_phase_correct(pwm_config*c,bool v)','csr',1,1),pwm_config_set_clkdiv_mode:field('pwm_config_set_clkdiv_mode(pwm_config*c,int v)','csr',4,2),pwm_config_set_clkdiv:'void pwm_config_set_clkdiv(pwm_config*c,float d){c->div=(uint32_t)(d*16.0f);}',pwm_config_set_clkdiv_int:'void pwm_config_set_clkdiv_int(pwm_config*c,uint n){c->div=n<<4;}',pwm_config_set_clkdiv_int_frac:'void pwm_config_set_clkdiv_int_frac(pwm_config*c,uint8_t n,uint8_t f){c->div=((uint32_t)n<<4)|f;}',pwm_config_set_wrap:'void pwm_config_set_wrap(pwm_config*c,uint16_t w){c->top=w;}',pwm_config_set_output_polarity:'void pwm_config_set_output_polarity(pwm_config*c,bool a,bool b){c->csr=(c->csr&~12u)|((uint32_t)a<<2)|((uint32_t)b<<3);}',
pwm_init:'void pwm_init(uint s,pwm_config*c,bool go){pwm_hw->slice[s].csr=0;pwm_hw->slice[s].ctr=0;pwm_hw->slice[s].cc=0;pwm_hw->slice[s].top=c->top;pwm_hw->slice[s].div=c->div;pwm_hw->slice[s].csr=c->csr|(go?1u:0u);}',
pwm_set_chan_level:'void pwm_set_chan_level(uint s,uint ch,uint16_t v){uint32_t w=pwm_hw->slice[s].cc;pwm_hw->slice[s].cc=ch?(w&0xffffu)|((uint32_t)v<<16):(w&0xffff0000u)|v;}',pwm_set_clkdiv:'void pwm_set_clkdiv(uint s,float d){pwm_hw->slice[s].div=(uint32_t)(d*16.0f);}',pwm_set_enabled:'void pwm_set_enabled(uint s,bool on){pwm_hw->slice[s].csr=(pwm_hw->slice[s].csr&~1u)|(on?1u:0u);}',pwm_set_phase_correct:'void pwm_set_phase_correct(uint s,bool on){pwm_hw->slice[s].csr=(pwm_hw->slice[s].csr&~2u)|(on?2u:0u);}',pwm_set_output_polarity:'void pwm_set_output_polarity(uint s,bool a,bool b){pwm_hw->slice[s].csr=(pwm_hw->slice[s].csr&~12u)|((uint32_t)a<<2)|((uint32_t)b<<3);}',pwm_set_irq_enabled:'void pwm_set_irq_enabled(uint s,bool on){pwm_hw->inte=(pwm_hw->inte&~(1u<<s))|((uint32_t)on<<s);}',
uart_putc:'void uart_putc(uart_inst_t*u,char c){uint8_t b=c;__uart_write(__uart_n(u),&b,1);}',uart_puts:'void uart_puts(uart_inst_t*u,const char*s){while(*s)uart_putc(u,*s++);}',uart_read_blocking:'void uart_read_blocking(uart_inst_t*u,uint8_t*p,size_t k){while(k--)*p++=(uint8_t)uart_getc(u);}',
};
