import test from 'node:test';
import assert from 'node:assert/strict';
import {compileProgram} from '../dist/firmware-languages.mjs';
import {advanceChip,serialAt} from '../dist/chip-runner.mjs';
import {simulate} from '../dist/engine.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {compileSketch} from '../dist/sketch-compiler.mjs';
import {assemblePio} from '../dist/pico/pioasm.mjs';

// Each one is the program of an issue, with what a real board prints. They run without a circuit: every pin that is read is at 3.3 V.
const print=(type,firmware,{time=6e-3,libraries=[],volts=()=>3.3}={})=>{
 const p=compileProgram({type,language:'c',firmware,libraries});let r=null,t=0;
 for(let k=0;k<1e5;k++){r=advanceChip(p,r,{time:t,voltages:n=>volts(n,t,r),attached:()=>true,referenceVoltage:3.3,serialInput:''});if(r.halted||t>=time)break;t=k%2?Math.max(t+1e-9,Math.min(time,r.event)):t+5e-10;}
 return serialAt(p,r,t).replace(/\r/g,'').trimEnd();
};
const SDK=['stdlib','clocks','sync','pio','dma','pwm','adc','i2c','spi','uart'].map((n,i)=>`#include "${i?'hardware':'pico'}/${n}.h"\n`).join('');
const pico=(body,expected,more={})=>{const said=print('pico','#include <stdio.h>\n'+SDK+body,more);expected instanceof RegExp?assert.match(said,expected):assert.equal(said,expected);return said;};

test('Issue 197: un canal de DMA apagado a mitad de camino espera sin transferir',()=>pico(`
int main() {
    dma_timer_set_fraction(0,1,12500);
    uint32_t src=42;
    volatile uint32_t dst=0;
    dma_channel_config c=dma_channel_get_default_config(0);
    channel_config_set_dreq(&c,dma_get_timer_dreq(0));
    dma_channel_configure(0,&c,&dst,&src,1,true);
    channel_config_set_enable(&c,false);
    dma_channel_set_config(0,&c,false);
    sleep_ms(1);
    printf("%d %u\\n",dma_channel_is_busy(0),dst);
    return 0;
}`,'1 0'));

test('Issue 198: el temporizador del DMA se puede poner en marcha después del canal',()=>pico(`
int main() {
    dma_timer_set_fraction(0,0,12500);
    uint32_t src=42;
    volatile uint32_t dst=0;
    dma_channel_config c=dma_channel_get_default_config(0);
    channel_config_set_dreq(&c,dma_get_timer_dreq(0));
    dma_channel_configure(0,&c,&dst,&src,1,true);
    sleep_us(200);
    dma_timer_set_fraction(0,1,12500);
    sleep_ms(1);
    printf("%d %u\\n",dma_channel_is_busy(0),dst);
    return 0;
}`,'0 42'));

test('Issue 199: check_sys_clock_khz dice qué frecuencias se pueden y con qué valores',()=>pico(`
int main() {
    uint v=0,a=0,b=0;
    bool ok=check_sys_clock_khz(125000,&v,&a,&b);
    printf("%d %u %u %u\\n",ok,v,a,b);
    printf("%d %d\\n",check_sys_clock_khz(123457,&v,&a,&b),set_sys_clock_khz(123457,false));
    return 0;
}`,'1 1500000000 6 2\n0 0'));

test('Issue 200: busy_wait_until no espera una hora que ya pasó',()=>pico(`
int main() {
    absolute_time_t t=get_absolute_time();
    sleep_us(100);
    puts("before");
    busy_wait_until(t);
    puts("after");
    return 0;
}`,'before\nafter'));

test('Issue 201: __wfe sigue de largo si ya hubo un __sev',()=>pico(`
int main() {
    puts("before");
    __sev();
    __wfe();
    puts("after");
    return 0;
}`,'before\nafter'));

test('Issue 202: gpio_get_all no ve un pin con la entrada apagada',()=>pico(`
int main() {
    gpio_init(5);
    printf("%d ",gpio_get(5));
    gpio_set_input_enabled(5,false);
    printf("%d %u\\n",gpio_get(5),(gpio_get_all()>>5)&1);
    return 0;
}`,'1 0 0'));

test('Issue 203: los manejadores compartidos se llaman por su orden',()=>pico(`
volatile int order;
void lo(){pio_interrupt_clear(pio0,0);order=order*10+1;}
void hi(){pio_interrupt_clear(pio0,0);order=order*10+2;}
int main() {
    irq_add_shared_handler(PIO0_IRQ_0,lo,1);
    irq_add_shared_handler(PIO0_IRQ_0,hi,240);
    pio_set_irq0_source_enabled(pio0,pis_interrupt0,true);
    irq_set_enabled(PIO0_IRQ_0,true);
    pio0->irq_force=1;
    sleep_us(100);
    printf("%d\\n",order);
    return 0;
}`,'21'));

test('Issue 204: spi_init vuelve al formato de 8 bits',()=>pico(`
int main() {
    spi_init(spi0,1000000);
    gpio_set_function(18, GPIO_FUNC_SPI);
    gpio_set_function(19, GPIO_FUNC_SPI);
    spi_set_format(spi0,16,SPI_CPOL_0,SPI_CPHA_0,SPI_MSB_FIRST);
    spi_init(spi0,1000000);
    uint8_t b[8]={0};
    uint32_t t=time_us_32();
    int n=spi_write_blocking(spi0,b,8);
    printf("%d %u\\n", n, time_us_32()-t);
    return 0;
}`,'8 66'));

test('Issue 205: un programa de PIO con origen fijo solo entra en su lugar',()=>pico(`
int main() {
    static const uint16_t words[]={0xa042};
    static const pio_program_t prog={words,1,5};
    printf("%d %d\\n",pio_can_add_program_at_offset(pio0,&prog,5),pio_can_add_program_at_offset(pio0,&prog,0));
    return 0;
}`,'1 0'));

test('Issue 206: una instrucción forzada en el PIO reemplaza a la que esperaba',()=>pico(`
int main() {
    pio_sm_init(pio0,0,0,NULL);
    pio_sm_exec(pio0,0,pio_encode_pull(false,true));
    printf("%d ",pio_sm_is_exec_stalled(pio0,0));
    pio_sm_exec(pio0,0,pio_encode_nop());
    sleep_us(20);
    printf("%d %u\\n",pio_sm_is_exec_stalled(pio0,0),pio_sm_get_tx_fifo_level(pio0,0));
    return 0;
}`,'1 0 0'));

test('Issue 207: un PULL forzado termina con la máquina de estados detenida',()=>pico(`
int main() {
    pio_sm_init(pio0,0,0,NULL);
    pio_sm_exec(pio0,0,pio_encode_pull(false,true));
    printf("%d ",pio_sm_is_exec_stalled(pio0,0));
    pio_sm_put(pio0,0,42);
    sleep_us(20);
    printf("%d %u\\n",pio_sm_is_exec_stalled(pio0,0),pio_sm_get_tx_fifo_level(pio0,0));
    return 0;
}`,'1 0 0'));

test('Issue 208: el plazo de I²C vale para toda la operación',()=>pico(`
int main() {
    i2c_init(i2c0, 100000);
    gpio_set_function(4, GPIO_FUNC_I2C);
    gpio_set_function(5, GPIO_FUNC_I2C);
    uint8_t b=0;
    uint32_t t=time_us_32();
    int n=i2c_write_timeout_us(i2c0, 0x3c, &b, 1, false, 50);
    printf("%d %u\\n", n, time_us_32()-t);
    return 0;
}`,/^-2 (5\d|6\d)$/));

test('Issue 209: PWM_INTR anota los desbordes aunque la interrupción esté apagada',()=>pico(`
int main() {
    pwm_config c=pwm_get_default_config();
    pwm_config_set_wrap(&c,1249);
    pwm_init(0,&c,true);
    sleep_us(30);
    printf("%u\\n",pwm_hw->intr&1);
    return 0;
}`,'1'));

test('Issue 210: PWM_INTF fuerza la interrupción',()=>pico(`
int main() {
    pwm_hw->intf=1;
    printf("%u %u\\n",pwm_hw->intf,pwm_get_irq_status_mask());
    return 0;
}`,'1 1'));

test('Issue 211: adc_init vuelve a la entrada 0',()=>pico(`
int main() {
    adc_init();
    adc_select_input(2);
    printf("%u ",adc_get_selected_input());
    adc_init();
    printf("%u\\n",adc_get_selected_input());
    return 0;
}`,'2 0'));

test('Issue 212: la UART interrumpe cuando se vacía su cola de salida',()=>pico(`
volatile int called;
void tx(){called++;uart_set_irq_enables(uart0,false,false);}
int main() {
    uart_init(uart0,115200);
    gpio_set_function(0,GPIO_FUNC_UART);
    irq_set_exclusive_handler(UART0_IRQ,tx);
    irq_set_enabled(UART0_IRQ,true);
    uart_set_irq_enables(uart0,false,true);
    uart_puts(uart0,"0123456789ABCDEF01234567");
    sleep_ms(4);
    printf("%d\\n",called);
    return 0;
}`,'1'));

test('Issue 269: los alias atómicos borran solo las banderas pedidas',()=>pico(`
int main(void) {
  pio0->irq_force = 0x3;
  hw_set_bits(&pio0->irq, 1u);
  printf("irq=0x%lx\\n", (unsigned long)pio0->irq);
  return 0;
}`,'irq=0x2'));

test('Issue 272: dos copias de memoria por DMA avanzan a la vez, sin adelantarse',()=>pico(`
uint32_t src0[2048], dst0[2048], src1[4] = {1,2,3,4}, dst1[4] = {0};
int main(void) {
  for (int i = 0; i < 2048; i++) src0[i] = i + 1;
  dma_channel_config c0 = dma_channel_get_default_config(0);
  channel_config_set_transfer_data_size(&c0, DMA_SIZE_32);
  channel_config_set_read_increment(&c0, true);
  channel_config_set_write_increment(&c0, true);
  dma_channel_configure(0, &c0, dst0, src0, 2048, false);
  dma_channel_config c1 = dma_channel_get_default_config(1);
  channel_config_set_transfer_data_size(&c1, DMA_SIZE_32);
  channel_config_set_read_increment(&c1, true);
  channel_config_set_write_increment(&c1, true);
  dma_channel_configure(1, &c1, dst1, src1, 4, false);
  dma_start_channel_mask(0x3);
  sleep_us(2);
  printf("ch1_busy=%d dst1[3]=%lu dst0[2000]=%lu\\n",
         dma_channel_is_busy(1), (unsigned long)dst1[3], (unsigned long)dst0[2000]);
  return 0;
}`,'ch1_busy=0 dst1[3]=4 dst0[2000]=0'));

test('Issue 270: en el PIO se puede saltar a una etiqueta que empieza con pin',()=>{
 const code=text=>assemblePio('.program demo\n'+text).programs[0].code;
 assert.deepEqual(code('pin_loop:\n set pins, 1\n jmp pin_loop\n'),[0xe001,0]);assert.deepEqual(code('pin1:\n set pins, 1\n jmp pin1\n'),[0xe001,0]);
 assert.deepEqual(code('a:\n jmp pin a\n jmp pin, a\n jmp x-- a\n jmp !osre a\n'),[0xc0,0xc0,0x40,0xe0]);
});
test('Issue 271: las constantes públicas de antes del programa de PIO llegan a C',()=>pico('#include "test.pio.h"\nint main(void){printf("T1=%d\\n",T1);return 0;}','T1=2',{libraries:[{name:'test.pio',source:'.define public T1 2\n.program blink\n    set pins, 1 [T1]\n'}]}));

// The compiler of C is the same one for every chip.
test('Issue 261: los campos de 32 bits sin alinear se cambian en su lugar',()=>assert.equal(print('pico',`
#include <stdio.h>
#include <stdint.h>
struct __attribute__((packed)) P { uint8_t tag; int32_t val; };
int main(void) {
  struct P p = { 0xAA, 100 };
  p.val++;
  int ok = (p.val == 101);
  printf("tag=0x%02x val=%d ok=%d\\n", p.tag, (int)p.val, ok);
  return 0;
}`),'tag=0xaa val=101 ok=1'));

test('Issue 262: x++ y x-- en un campo de bits devuelven el valor anterior',()=>assert.equal(print('pico',`
#include <stdio.h>
int main(void) {
  struct { unsigned int x : 3; } s = { 7 };
  unsigned int a = s.x++;
  unsigned int b = s.x--;
  printf("a=%u b=%u\\n", a, b);
  return 0;
}`),'a=7 b=0'));

test('Issue 263: ++ y -- en un bool dan 0 o 1',()=>assert.equal(print('pico',`
#include <stdio.h>
#include <stdbool.h>
int main(void) {
  bool b = true;
  b++;
  bool c = false;
  c--;
  printf("b=%d eq=%d c=%d\\n", (int)b, (int)(b == true), (int)c);
  return 0;
}`),'b=1 eq=1 c=1'));

test('Issue 264: lo que no se inicializa después de una estructura queda en cero',()=>assert.equal(print('pico',`
#include <stdio.h>
struct Inner { int a; };
struct Outer { struct Inner in; int b; };
int main(void) {
  struct Inner x = { 42 };
  int sentinel = 0x12345678;
  struct Outer o = { x };
  struct Inner arr[3] = { x };
  printf("o.b=0x%x arr1=0x%x s=0x%x\\n", o.b, arr[1].a, sentinel);
  return 0;
}`),'o.b=0x0 arr1=0x0 s=0x12345678'));

test('Issue 265: vale el último valor que se le da a un lugar',()=>assert.equal(print('pico',`
#include <stdio.h>
void test(int x) {
  int a[2] = { [0] = 5, [0] = 0 };
  int b[2] = { [0] = x, [0] = 5 };
  printf("a0=%d b0=%d\\n", a[0], b[0]);
}
int main(void) { test(99); return 0; }`),'a0=0 b0=5'));

test('Issue 266: un arreglo extern se puede usar antes de definirlo',()=>assert.equal(print('pico',`
#include <stdio.h>
extern const int table[];
int first(void) { return table[0]; }
const int table[] = { 123, 456 };
int main(void) { printf("%d\\n", first()); return 0; }`),'123'));

test('Issue 267: un puntero puede llamar a una función de la biblioteca',()=>assert.equal(print('pico',`
#include <stdio.h>
#include <math.h>
int main(void) {
  double (*fn)(double) = sin;
  double y = fn(0.0);
  printf("%.2f\\n", y);
  return 0;
}`),'0.00'));

test('Issues 262, 265, 266 y 267: también en sus casos vecinos',()=>{
 assert.equal(print('pico',`#include <stdio.h>
#include <stdbool.h>
struct S{int i:3;bool b:1;unsigned long long w:40;};struct P{int a,b;};struct T{struct P p;int c;};
int main(void){struct S s={-4,true,0};int a=s.i--;int b=s.i;bool c=s.b++;bool d=s.b--;bool e=s.b;unsigned long long w=s.w--;printf("%d %d %d %d %d %llu %llx\\n",a,b,c,d,e,w,(unsigned long long)s.w);
 struct P x={1,2};struct T t={.p=x,.p.b=5,.c=7};char h[6]={"abc"};int z=9;int q[3]={[0 ... 2]=z,[1]=0};printf("%d %d %d %s %d %d %d\\n",t.p.a,t.p.b,t.c,h,q[0],q[1],q[2]);return 0;}`),'-4 3 1 1 0 0 ffffffffff\n1 5 7 abc 9 0 9');
 assert.equal(print('pico',`#include <stdio.h>
extern const char font[];typedef struct{const char*data;int n;}Font;static const Font f={font+1,2};extern int more[];int get(int i){return more[i];}int*at(void){return &more[1];}
const char font[]="xyz";int more[]={4,5,6};int main(void){printf("%s %d %d %d\\n",f.data,get(2),*at(),(int)(at()-more));return 0;}`),'yz 6 5 1');
 assert.equal(print('pico',`#include <stdio.h>
#include <math.h>
#include <string.h>
static double(*const t[])(double)={sqrt,fabs};int main(void){int(*say)(const char*,...)=printf;size_t(*len)(const char*)=strlen;say("%.1f %.1f %d %s\\n",t[0](9),t[1](-2),(int)len("hola"),"fin");say("solo\\n");return 0;}`),'3.0 2.0 4 fin\nsolo');
});
test('Issue 268: una precisión negativa en printf es como no ponerla',()=>assert.equal(print('pico','#include <stdio.h>\nint main(void){printf("%.*s|%.*f|%.*d\\n",-1,"hello",-1,3.14,-1,0);return 0;}'),'hello|3.140000|0'));

// These need a circuit around the chip: `parts` goes with the board, and what comes back is the voltage of each named node in time.
const board=(type,firmware,pins,parts,nodes,{duration,steps=500,supply=/^esp32/.test(type)?['3V3',3.3]:[type==='attiny85'?'VCC':'5V',5]})=>{
 const {project}=buildProject({name:'x',parts:[{type:'dc',ref:'V1',value:supply[1],pins:['V','GND']},{type,ref:'U1',pins:{[supply[0]]:'V',GND:'GND',...pins}},...parts,...nodes.map((n,i)=>({type:'resistor',ref:'RL'+i,value:10000,pins:[n,'GND']}))]}),u=project.components.find(c=>c.ref==='U1');Object.assign(u,{language:'c',firmware});
 const r=simulate(project,{mode:'transient',duration,steps,semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'zero',captureEvents:true}),id=n=>project.components.find(c=>c.ref==='RL'+n).id;
 return {r,text:(r.readings[u.id].meta.serialOutput||'').replace(/\r/g,'').trim(),of:n=>r.series.map(f=>[f.time,f.readings[id(n)].voltage])};
};
/** The part of the time that a node is high, from an instant on. */
const share=(points,from)=>{let on=0,all=0;for(let i=1;i<points.length;i++){const [t,v]=points[i],dt=t-points[i-1][0];if(points[i-1][0]<from)continue;all+=dt;if((v+points[i-1][1])/2>1.2)on+=dt;}return on/all;};
const last=points=>points.at(-1)[1],near=(a,b,by)=>assert.ok(Math.abs(a-b)<=by,`${a} en vez de ${b}`);

test('Issue 234: un pulso del LEDC que pasa el fin del período sigue en el siguiente',()=>{const c=`
#include "driver/ledc.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
void app_main(void) {
  ledc_timer_config_t tc = {
    .speed_mode = LEDC_LOW_SPEED_MODE, .duty_resolution = LEDC_TIMER_8_BIT,
    .timer_num = LEDC_TIMER_0, .freq_hz = 1000
  };
  ledc_timer_config(&tc);
  ledc_channel_config_t cc = {
    .gpio_num = 4, .speed_mode = LEDC_LOW_SPEED_MODE,
    .channel = LEDC_CHANNEL_0, .timer_sel = LEDC_TIMER_0,
    .duty = 128, .hpoint = 192
  };
  ledc_channel_config(&cc);
  vTaskDelay(pdMS_TO_TICKS(10));
}`;
 near(share(board('esp32',c,{IO4:'P'},[],['P'],{duration:.005}).of(0),.002),.5,.01);
});

test('Issue 235: después de reiniciar, un pin que sigue en alto se lee en alto',()=>{const c=`
#include <stdio.h>
#include "driver/gpio.h"
#include "esp_system.h"
void app_main(void) {
  int lvl = gpio_get_level(GPIO_NUM_4);
  printf("lvl=%d\\n", lvl);
  if (esp_reset_reason() != ESP_RST_SW) esp_restart();
}`;
 assert.equal(board('esp32',c,{IO4:'V'},[],['V'],{duration:.002,steps:100}).text.replace(/[^]*?lvl/,'lvl'),'lvl=1\nlvl=1');
});

test('Issue 236: los textos de los errores no ocupan memoria en cada llamada',()=>{const c=`
#include <stdio.h>
#include "esp_err.h"
#include "esp_system.h"
void app_main(void) {
  uint32_t before = esp_get_free_heap_size();
  for (int i = 0; i < 100; i++) (void)esp_err_to_name(ESP_OK);
  uint32_t after = esp_get_free_heap_size();
  printf("leaked=%lu\\n", (unsigned long)(before - after));
}`;
 assert.equal(print('esp32',c),'leaked=0');
});

test('Issue 237: I2C_NUM_AUTO toma el bus que está libre',()=>{const c=`
#include <stdio.h>
#include "driver/i2c_master.h"
void app_main(void) {
  i2c_master_bus_handle_t b0 = NULL, b1 = NULL;
  i2c_master_bus_config_t c0 = { .i2c_port = I2C_NUM_AUTO, .sda_io_num = 21, .scl_io_num = 22 };
  i2c_master_bus_config_t c1 = { .i2c_port = I2C_NUM_AUTO, .sda_io_num = 18, .scl_io_num = 19 };
  esp_err_t e0 = i2c_new_master_bus(&c0, &b0);
  esp_err_t e1 = i2c_new_master_bus(&c1, &b1);
  printf("e0=%d e1=%d\\n", (int)e0, (int)e1);
}`;
 assert.equal(print('esp32',c),'e0=0 e1=0');
 const busy=print('esp32',c.replace(/I2C_NUM_AUTO/g,'I2C_NUM_0'));assert.match(busy,/e0=0 e1=259/);assert.match(print('esp32',c.replace('printf(','i2c_master_bus_handle_t b2;printf("%d ",i2c_new_master_bus(&c0,&b2));printf(')),/^261 e0=0 e1=0/);
});

test('Issue 238: habilitar una alarma que ya pasó no la dispara',()=>{const c=`
#include <stdio.h>
#include "driver/timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
volatile int hits = 0;
bool isr(void *arg) { hits++; return false; }
void app_main(void) {
  timer_config_t cfg = {
    .divider = 80, .counter_dir = TIMER_COUNT_UP,
    .counter_en = TIMER_START, .alarm_en = TIMER_ALARM_DIS,
    .auto_reload = TIMER_AUTORELOAD_DIS
  };
  timer_init(TIMER_GROUP_0, TIMER_0, &cfg);
  timer_set_counter_value(TIMER_GROUP_0, TIMER_0, 0);
  timer_set_alarm_value(TIMER_GROUP_0, TIMER_0, 5000);
  timer_isr_callback_add(TIMER_GROUP_0, TIMER_0, isr, NULL, 0);
  vTaskDelay(pdMS_TO_TICKS(15));
  int before = hits;
  timer_set_alarm(TIMER_GROUP_0, TIMER_0, TIMER_ALARM_EN);
  vTaskDelay(pdMS_TO_TICKS(5));
  printf("before=%d after=%d\\n", before, hits);
}`;
 assert.equal(print('esp32',c,{time:.03}),'before=0 after=0');
});

test('Issue 239: cada dispositivo SPI empieza con el reloj en su reposo',()=>{const c=`
#include "driver/spi_master.h"
void app_main(void) {
  spi_bus_config_t bus = { .mosi_io_num=23, .miso_io_num=19, .sclk_io_num=18, .quadwp_io_num=-1, .quadhd_io_num=-1 };
  spi_bus_initialize(SPI2_HOST, &bus, SPI_DMA_CH_AUTO);
  spi_device_handle_t d0, d2;
  spi_device_interface_config_t c0 = { .clock_speed_hz=100000, .mode=0, .spics_io_num=5, .queue_size=1 };
  spi_device_interface_config_t c2 = { .clock_speed_hz=100000, .mode=2, .spics_io_num=17, .queue_size=1 };
  spi_bus_add_device(SPI2_HOST, &c0, &d0);
  spi_bus_add_device(SPI2_HOST, &c2, &d2);
  uint8_t tx = 0xAA;
  spi_transaction_t t = { .length=8, .tx_buffer=&tx };
  spi_device_transmit(d0, &t);
  spi_device_transmit(d2, &t);
}`;
 const {of}=board('esp32',c,{IO18:'K',IO17:'S'},[],['K','S'],{duration:5e-4}),k=of(0),s=of(1);let falls=0;for(let i=1;i<k.length;i++)if(s[i][1]<1.2&&k[i-1][1]>1.6&&k[i][1]<=1.6)falls++;assert.equal(falls,8);
});

test('Issue 240: el PWM de PB4 en el ATtiny85 arranca al escribir GTCCR al final',()=>{const c=`
#include <avr/io.h>
int main(void) {
  DDRB |= (1 << PB4);
  OCR1C = 255;
  OCR1B = 128;
  TCCR1 = (1 << CS10);
  GTCCR = (1 << PWM1B) | (1 << COM1B1);
  while (1);
}`;
 near(share(board('attiny85',c,{PB4:'P'},[],['P'],{duration:.002,steps:400}).of(0),.0005),.5,.02);
});

test('Issue 241: el ATtiny85 usa 2,56 V con y sin su capacitor',()=>{const c=`
#include <avr/io.h>
int main(void) {
  DDRB |= (1 << PB1);
  ADMUX = (1 << REFS2) | (1 << REFS1) | (1 << REFS0) | 1;
  ADCSRA = (1 << ADEN) | (1 << ADSC) | 6;
  while (ADCSRA & (1 << ADSC));
  if (ADC > 900) PORTB |= (1 << PB1);
  while (1);
}`;
 const go=code=>last(board('attiny85',code,{PB1:'P',PB2:'A'},[{type:'dc',ref:'V2',value:1.28,pins:['A','GND']}],['P'],{duration:.002,steps:100}).of(0));near(go(c),0,.05);near(go(c.replace('> 900','> 480 && ADC < 545')),5,.1);
});

test('Issue 273: el ATmega32U4 llega a sus canales ADC8 a ADC13',()=>{const c=`
#include <avr/io.h>
int main(void) {
  DDRB |= (1 << PB5);
  ADMUX = (1 << REFS0) | 0;
  ADCSRB = (1 << MUX5); // bit 5 en ATmega32U4 → selecciona ADC8 (D4)
  ADCSRA = (1 << ADEN) | (1 << ADSC) | 7;
  while (ADCSRA & (1 << ADSC));
  if (ADC > 400) PORTB |= (1 << PB5);
  while (1);
}`;
 near(last(board('arduinomicro',c,{D4:'A',A5:'GND',D9:'P'},[{type:'dc',ref:'V2',value:2.5,pins:['A','GND']}],['P'],{duration:.002,steps:100}).of(0)),5,.1);
});

// ---- Sketches of Arduino ----
/** What a sketch prints, in a board without anything else. */
const sketch=(firmware,{type='arduino',duration=.02,steps=100,parts=[],pins={},clock}={})=>{
 const {project}=buildProject({name:'x',parts:[{type:'dc',ref:'V1',value:/esp/.test(type)?3.3:5,pins:['V','GND']},{type,ref:'U1',pins:{[/esp/.test(type)?'3V3':['attiny85','atmega328'].includes(type)?'VCC':'5V']:'V',GND:'GND',...pins}},...parts]}),u=project.components.find(c=>c.type===type);Object.assign(u,{firmware,...(clock?{clock}:{})});
 const r=simulate(project,{mode:'transient',duration,steps,semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'zero',captureEvents:true}),{meta}=r.readings[u.id];assert.equal(meta.runtimeError??null,null);
 return {text:(meta.serialOutput||'').replace(/\r/g,'').trim(),r,of:ref=>{const {id}=project.components.find(c=>c.ref===ref);return r.series.map(f=>[f.time,f.readings[id].voltage]);}};
};
const says=(code,text,more)=>assert.equal(sketch(code,more).text,text),load=(ref,n)=>({type:'resistor',ref,value:10000,pins:[n,'GND']}),rises=points=>points.filter(([,v],i)=>i&&v>1.6&&points[i-1][1]<=1.6).length;

test('Issue 293: los límites de los enteros valen lo que dicen',()=>{const a=`
void setup() {
  Serial.begin(9600);
  Serial.println(LONG_MAX);
  Serial.println(UINT16_MAX);
  uint32_t m = UINT32_MAX;
  Serial.println(m);
  Serial.println(UINT32_MAX);
}
void loop() {}`;
 for(const type of ['arduino','esp32'])says(a,'2147483647\n65535\n4294967295\n4294967295',{type});
});

test('Issue 294: #if true es verdadero',()=>{const a=`
#define DEBUG true
void setup() {
  Serial.begin(9600);
  #if DEBUG
  Serial.println("ON");
  #else
  Serial.println("OFF");
  #endif
  #if true
  Serial.println("TRUE_OK");
  #else
  Serial.println("TRUE_FAIL");
  #endif
}
void loop() {}`;
 says(a,'ON\nTRUE_OK');
});

test('Issue 295: F_CPU es el reloj del chip desde el principio',()=>{const a=`
void setup() {
  Serial.begin(9600);
  Serial.println(F_CPU);
}
void loop() {}`,b=`
#if F_CPU == 8000000
#include <SoftwareSerial.h>
SoftwareSerial ss(3, 4);
#endif
void setup() {
  DDRB |= (1 << PB0);
  #if F_CPU == 8000000
  ss.begin(9600);
  #endif
}
void loop() {}`;
 says(a,'8000000',{type:'attiny85'});says(a,'16000000');says(a,'8000000',{type:'atmega328',clock:8e6});
 assert.ok(compileSketch(b,'attiny85',{clock:8e6}).onChip);
});

test('Issue 296: los temporizadores siguen después de noInterrupts() e interrupts()',()=>{const a=`
#include <TimerOne.h>
volatile int hits = 0;
void isr() { hits++; PINB = _BV(PB5); }
void setup() {
  Serial.begin(9600);
  DDRB |= _BV(DDB5);
  noInterrupts();
  Timer1.initialize(1000);
  Timer1.attachInterrupt(isr);
  interrupts();
  delay(5);
  Serial.println(hits);
}
void loop() {}`;
 for(const code of [a,a.replace('interrupts();\n  delay','SREG |= 0x80;\n  delay'),a.replace('interrupts();\n  delay','sei();\n  delay')])says(code,'5');
});

test('Issue 297: en el ESP32 los canales del LEDC no se confunden con los pines',()=>{const a=`
void setup() {
  ledcSetup(0, 5000, 8);
  ledcAttachPin(2, 0);   // GPIO 2 en canal 0
  ledcSetup(2, 1000, 8);
  ledcAttachPin(4, 2);   // GPIO 4 en canal 2
  ledcWrite(2, 128);     // debe escribir al canal 2 (IO4)
}
void loop() {}`,b=`
void setup() {
  ledcSetup(0, 5000, 8);
  ledcAttachPin(2, 0);
  ledcWriteTone(0, 1000);
}
void loop() {}`;
 const pins={IO2:'A',IO4:'B'},parts=[load('RA','A'),load('RB','B')],go=code=>sketch(code,{type:'esp32',pins,parts,duration:.005,steps:200}),top=p=>Math.max(...p.map(q=>q[1])),one=go(a);
 near(top(one.of('RA')),0,.01);near(top(one.of('RB')),3.3,.1);near(rises(go(b).of('RA')),5,1);near(rises(go('void setup(){ledcAttach(2,1000,8);ledcWrite(2,128);}void loop(){}').of('RA')),5,1);
});

test('Issue 298: REG++ devuelve el valor anterior',()=>{const a=`
void setup() {
  Serial.begin(9600);
  GPIOR0 = 5;
  int prev = GPIOR0++;
  Serial.print(prev); Serial.print(","); Serial.println(GPIOR0);
}
void loop() {}`;
 says(a,'5,6');says(a.replace('GPIOR0++','GPIOR0--'),'5,4');says(a.replace('GPIOR0++','++GPIOR0'),'6,6');
});

test('Issue 299: sizeof y las conversiones aceptan size_t, word y boolean',()=>{const a=`
void setup() {
  Serial.begin(9600);
  Serial.println(sizeof(size_t));
}
void loop() {}`,b=`
void setup() {
  int a = 1;
  boolean b = (boolean)!a;
}
void loop() {}`;
 says(a,'2');says(a,'4',{type:'esp32'});assert.ok(compileSketch(b,'arduino'));
 says('void setup(){Serial.begin(9600);int m=5;Serial.println((word)~m);Serial.println((boolean)!m);Serial.println((size_t)-1);Serial.println(sizeof(size_t*));}void loop(){}','65530\n0\n65535\n2');
 says('void setup(){Serial.begin(9600);char word[5]="hola";Serial.println(sizeof(word));int uint=7;Serial.println((uint)-1);}void loop(){}','5\n6');
});

test('Issue 300: en int &a = x, b = y solo a es una referencia',()=>{const a=`
void setup() {
  Serial.begin(9600);
  int x = 1, y = 2;
  int &a = x, b = y; // b es un int por valor, no una referencia
  b = 99;
  Serial.println(y);
}
void loop() {}`;
 says(a,'2');assert.ok(compileSketch('void setup() { int x = 1; int &a = x, b; } void loop() {}','arduino'));
});

test('Issue 301: for (auto x : {…}) toma el tipo de sus valores',()=>{const a=`
void setup() {
  Serial.begin(9600);
  for (auto f : {1.5, 2.5}) Serial.println(f);
}
void loop() {}`,b=`
void setup() {
  Serial.begin(9600);
  for (auto s : {"a", "b"}) Serial.println(s);
}
void loop() {}`;
 says(a,'1.50\n2.50');says(b,'a\nb');says(b.replace('{\"a\", \"b\"}','{1, 2}'),'1\n2');
});

test('Issue 302: strtol con base 0, memcpy a una variable e interrupciones por nivel bajo',()=>{const a=`
void setup() {
  Serial.begin(9600);
  Serial.println(strtol("0x1F", NULL, 0));
  int src = 42, dst = 0;
  memcpy(&dst, &src, sizeof(dst));
  Serial.println(dst);
}
void loop() {}`,b=`
volatile int hits = 0;
void isr() { hits++; }
void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT);
  attachInterrupt(digitalPinToInterrupt(2), isr, LOW);
  noInterrupts();
  delayMicroseconds(500);
  interrupts();
  Serial.println(hits);
}
void loop() {}`;
 says(a,'31\n42');
 says('void setup(){Serial.begin(9600);Serial.println(strtol("017",NULL,0));Serial.println(strtol("-25",NULL,0));Serial.println(strtol("0",NULL,0));byte b[4]={0x78,0x56,0x34,0x12};uint32_t n;memcpy(&n,b,4);Serial.println(n,HEX);float f=1.5;byte g[4];memcpy(g,&f,4);Serial.println(g[3]);int k[3]={1,2,3};memset(k,0xFF,4);Serial.println(k[1]);Serial.println(k[2]);}void loop(){}','15\n-25\n0\n12345678\n63\n-1\n3');
 const at=down=>({pins:{D2:'P'},parts:[{type:'pwl',ref:'V9',points:down,pins:['P','GND']}],duration:.004,steps:200});says(b,'0',at('0 0\n0.000359 0\n0.00036 5\n1 5'));
});

test('Issue 303: en un sketch con registros, tone() reemplaza al PWM y una interrupción no congela el programa',()=>{const a=`
void setup() {
  DDRB |= _BV(DDB5); // activa ejecución en SketchChip
  analogWrite(9, 128);
  tone(9, 1000);
}
void loop() {}`,b=`
#include <TimerOne.h>
volatile int hits = 0;
void isr() { hits++; }
void setup() {
  Serial.begin(9600);
  DDRB |= _BV(DDB5);
  Timer1.initialize(500);
  Timer1.attachInterrupt(isr);
  delay(2);
  int v = map(5, 0, 10, 0, 100);
  Serial.print(hits); Serial.print(","); Serial.println(v);
}
void loop() {}`;
 near(rises(sketch(a,{pins:{D9:'P'},parts:[load('RP','P')],duration:.005,steps:200}).of('RP')),5,1);assert.match(sketch(b).text,/^[34],50$/);
});
