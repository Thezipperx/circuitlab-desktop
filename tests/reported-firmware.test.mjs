import test from 'node:test';
import assert from 'node:assert/strict';
import {compileProgram} from '../dist/firmware-languages.mjs';
import {advanceChip,serialAt} from '../dist/chip-runner.mjs';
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
