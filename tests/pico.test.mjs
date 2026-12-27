import test from 'node:test';
import assert from 'node:assert/strict';
import {compileProgram,languagesOf} from '../dist/firmware-languages.mjs';
import {advanceChip,serialAt} from '../dist/chip-runner.mjs';
import {assemblePio} from '../dist/pico/pioasm.mjs';

// Runs a program without a circuit: `volts` says what comes to each pin. What it answers is every change of its pins.
function run(firmware,time,{libraries=[],volts=()=>0,input='',most=2e5,marks=[]}={}){
 const p=compileProgram({type:'pico',language:'c',firmware,libraries}),edges=[];let r=null,t=0,last=null;
 for(let k=0;k<most;k++){r=advanceChip(p,r,{time:t,voltages:n=>volts(n,t,r)*1,attached:()=>true,referenceVoltage:3.3,serialInput:input});if(r.pins!==last){edges.push([t,r.pins]);last=r.pins;}if(r.halted||t>=time)break;
  // The circuit takes a step right after each change, and at those of its own signals.
  t=k%2?Math.max(t+1e-9,Math.min(time,r.event,...marks.filter(m=>m>t))):t+5e-10;}
 const on=(pins,n)=>pins[n].mode==='OUTPUT'&&pins[n].digital?1:0,flanks=n=>{const out=[];let old=0;for(const [at,pins]of edges){const v=on(pins,n);if(v!==old)out.push([at,v]);old=v;}return out;};
 return {r,edges,flanks,text:serialAt(p,r,t).replace(/\r/g,''),bus:(from,n)=>edges.map(([at,pins])=>[at,Array.from({length:n},(_,i)=>on(pins,from+i)<<i).reduce((a,b)=>a+b,0)])};
}
const near=(a,b,tolerance,what)=>assert.ok(Math.abs(a-b)<=tolerance,`${what||''} ${a} en vez de ${b}`);
const HEAD='#include <stdio.h>\n#include "pico/stdlib.h"\n#include "hardware/pio.h"\n#include "hardware/dma.h"\n#include "hardware/pwm.h"\n#include "hardware/adc.h"\n#include "hardware/i2c.h"\n#include "hardware/spi.h"\n';

test('La Pico se programa en Arduino y en C con su SDK',()=>assert.deepEqual(languagesOf('pico'),['arduino','c']));

test('pioasm: los programas del manual del RP2040 dan sus mismas instrucciones',()=>{
 const code=text=>assemblePio(text).programs[0].code.map(v=>v.toString(16).padStart(4,'0'));
 // As pioasm leaves them in the examples of the SDK.
 assert.deepEqual(code('.program squarewave\n set pindirs, 1\nagain:\n set pins, 1 [1]\n set pins, 0\n jmp again\n'),['e081','e101','e000','0001']);
 assert.deepEqual(code('.program ws2812\n.side_set 1\n.define public T1 2\n.define public T2 5\n.define public T3 3\n.wrap_target\nbitloop:\n out x, 1 side 0 [T3 - 1]\n jmp !x do_zero side 1 [T1 - 1]\ndo_one:\n jmp bitloop side 1 [T2 - 1]\ndo_zero:\n nop side 0 [T2 - 1]\n.wrap\n'),['6221','1123','1400','a442']);
 assert.deepEqual(code('.program uart_tx\n.side_set 1 opt\n pull side 1 [7]\n set x, 7 side 0 [7]\nbitloop:\n out pins, 1\n jmp x-- bitloop [6]\n'),['9fa0','f727','6001','0642']);
 assert.deepEqual(code('.program uart_rx\nstart:\n wait 0 pin 0\n set x, 7 [10]\nbitloop:\n in pins, 1\n jmp x-- bitloop [6]\n jmp pin good_stop\n irq 4 rel\n wait 1 pin 0\n jmp start\ngood_stop:\n push\n'),['2020','ea27','4001','0642','00c8','c014','20a0','0000','8020']);
 assert.throws(()=>code('.program a\n salta 3\n'),/no tiene la instrucción «salta»/);assert.throws(()=>code('.program a\n.side_set 1\n nop\n'),/Falta «side»/);
});

test('PIO: una onda cuadrada sale con los ciclos justos y con el divisor',()=>{
 const library={name:'onda.pio',source:'.program onda\n.wrap_target\n set pins, 1 [1]\n set pins, 0\n.wrap\n% c-sdk {\nstatic inline void onda_init(PIO pio, uint sm, uint offset, uint pin, float div) {\n    pio_gpio_init(pio, pin);\n    pio_sm_set_consecutive_pindirs(pio, sm, pin, 1, true);\n    pio_sm_config c = onda_program_get_default_config(offset);\n    sm_config_set_set_pins(&c, pin, 1);\n    sm_config_set_clkdiv(&c, div);\n    pio_sm_init(pio, sm, offset, &c);\n    pio_sm_set_enabled(pio, sm, true);\n}\n%}\n'};
 const go=div=>run(`${HEAD}#include "onda.pio.h"\nint main(){uint o=pio_add_program(pio0,&onda_program);onda_init(pio0,pio_claim_unused_sm(pio0,true),o,15,${div}f);while(1)tight_loop_contents();}`,8e-6+3e-6*Number(div),{libraries:[library]}).flanks(15);
 const f=go('1.0');near(f[1][0]-f[0][0],2/125e6,1e-10,'alto');near(f[2][0]-f[1][0],1/125e6,1e-10,'bajo');near(f[100][0]-f[0][0],150/125e6,1e-10,'50 períodos');
 const slow=go('2.5');near(slow[100][0]-slow[0][0],50*7.5/125e6,8.1e-9,'50 períodos con el divisor en 2,5');
});

test('PIO y DMA: dos canales encadenados repiten una tabla sin perder una muestra, a 62,5 MS/s',()=>{
 const {bus,r}=run(`${HEAD}
static uint16_t tabla[32] __attribute__((aligned(64)));
int main(){
  for(int i=0;i<32;i++)tabla[i]=i*33;
  const uint16_t code[]={pio_encode_out(pio_pins,10)|pio_encode_sideset(1,0),pio_encode_out(pio_null,6)|pio_encode_sideset(1,1)};
  const pio_program_t program={.instructions=code,.length=2,.origin=-1};
  uint o=pio_add_program(pio0,&program);
  for(int i=0;i<10;i++)pio_gpio_init(pio0,i);
  pio_gpio_init(pio0,11);
  pio_sm_set_consecutive_pindirs(pio0,0,0,10,true);pio_sm_set_consecutive_pindirs(pio0,0,11,1,true);
  pio_sm_config c=pio_get_default_sm_config();
  sm_config_set_out_pins(&c,0,10);sm_config_set_sideset(&c,1,false,false);sm_config_set_sideset_pins(&c,11);
  sm_config_set_wrap(&c,o,o+1);sm_config_set_out_shift(&c,true,true,32);sm_config_set_fifo_join(&c,PIO_FIFO_JOIN_TX);
  pio_sm_init(pio0,0,o,&c);
  int datos=dma_claim_unused_channel(true),control=dma_claim_unused_channel(true);
  static const void *inicio=tabla;
  dma_channel_config d=dma_channel_get_default_config(datos);
  channel_config_set_dreq(&d,pio_get_dreq(pio0,0,true));channel_config_set_chain_to(&d,control);
  dma_channel_configure(datos,&d,&pio0->txf[0],tabla,16,false);
  dma_channel_config k=dma_channel_get_default_config(control);channel_config_set_read_increment(&k,false);
  dma_channel_configure(control,&k,&dma_hw->ch[datos].al3_read_addr_trig,&inicio,1,true);
  pio_sm_set_enabled(pio0,0,true);
  while(true)tight_loop_contents();
}`,4e-5);
 assert.equal(r.error,undefined);
 // Read at each rising edge of the clock, as the latch of a converter would.
 const taken=[];let old=0;for(const [at,v]of bus(0,12)){const clock=v>>11&1;if(clock&&!old)taken.push([at,v&1023]);old=clock;}
 const from=taken.findIndex(([,v],i)=>v===0&&taken[i+1]?.[1]===33);assert.ok(from>=0&&taken.length>from+200);for(let i=0;i<200;i++){assert.equal(taken[from+i][1],i%32*33);near(taken[from+i][0]-taken[from][0],i*16e-9,1e-10);}
});

test('PIO: recibe por su cola, avisa con una interrupción y espera a un pin',()=>{
 const {text}=run(`${HEAD}#include "ancho.pio.h"
static volatile int veces;
static void llego(){while(!pio_sm_is_rx_fifo_empty(pio1,2)){printf("%lu\\n",(unsigned long)(0xffffffffu-pio_sm_get(pio1,2)));veces++;}}
int main(){
  uint o=pio_add_program(pio1,&ancho_program);pio_sm_config c=ancho_program_get_default_config(o);sm_config_set_in_pins(&c,3);sm_config_set_jmp_pin(&c,3);pio_gpio_init(pio1,3);
  pio_sm_init(pio1,2,o,&c);pio_set_irq0_source_enabled(pio1,pis_sm2_rx_fifo_not_empty,true);irq_set_exclusive_handler(PIO1_IRQ_0,llego);irq_set_enabled(PIO1_IRQ_0,true);pio_sm_set_enabled(pio1,2,true);
  while(veces<2)__wfi();printf("listo\\n");while(1);
}`,1e-3,{libraries:[{name:'ancho.pio',source:'.program ancho\n.wrap_target\n mov x, ~null\n wait 0 pin 0\n wait 1 pin 0\ncuenta:\n jmp x-- sigue\nsigue:\n jmp pin cuenta\n mov isr, x\n push\n.wrap\n'}],volts:(n,t)=>n===3&&(t>=1e-4&&t<1.1e-4||t>=3e-4&&t<3.2e-4)?3.3:0,marks:[1e-4,1.1e-4,3e-4,3.2e-4]});
 // Two instructions for each count: 10 µs are 625 of them at 125 MHz.
 const lines=text.trim().split('\n');assert.equal(lines[2],'listo');near(+lines[0],625,1);near(+lines[1],1250,1);
});

test('PWM: frecuencia, ciclo, doble pendiente y cambio al final del período',()=>{
 const {flanks}=run(`${HEAD}int main(){gpio_set_function(16,GPIO_FUNC_PWM);gpio_set_function(19,GPIO_FUNC_PWM);pwm_set_wrap(0,1249);pwm_set_gpio_level(16,250);pwm_set_enabled(0,true);
 pwm_config c=pwm_get_default_config();pwm_config_set_phase_correct(&c,true);pwm_config_set_wrap(&c,999);pwm_config_set_clkdiv(&c,2.0f);pwm_init(1,&c,true);pwm_set_gpio_level(19,250);sleep_us(95);pwm_set_gpio_level(16,500);while(1);}`,2e-4);
 const a=flanks(16),b=flanks(19);near(a[4][0]-a[2][0],1e-5,1e-10,'período');near(a[3][0]-a[2][0],2e-6,1e-10,'alto');const up=a.filter(([t,v])=>v&&t>1.2e-4)[0];near(a[a.indexOf(up)+1][0]-up[0],4e-6,1e-10,'alto nuevo');
 const rise=b.filter(([t,v])=>v&&t>5e-5);near(rise[1][0]-rise[0][0],32e-6,1e-9,'período doble');near(b[b.indexOf(rise[0])+1][0]-rise[0][0],8e-6,1e-9,'alto del doble');
});

test('SPI e I²C: los bits salen por los pines elegidos y vuelve lo que contestan',()=>{
 const {bus,text}=run(`${HEAD}int main(){uint b=spi_init(spi0,1000*1000);gpio_set_function(18,GPIO_FUNC_SPI);gpio_set_function(19,GPIO_FUNC_SPI);gpio_set_function(16,GPIO_FUNC_SPI);uint8_t t[2]={0xA5,0x3C},r[2]={0};int n=spi_write_read_blocking(spi0,t,r,2);printf("%u %d %02x %02x\\n",b,n,r[0],r[1]);
 i2c_init(i2c0,400*1000);gpio_set_function(4,GPIO_FUNC_I2C);gpio_set_function(5,GPIO_FUNC_I2C);gpio_pull_up(4);gpio_pull_up(5);n=i2c_write_blocking(i2c0,0x3c,t,2,false);printf("%d %d\\n",n,PICO_ERROR_GENERIC);while(1);}`,3e-4,{volts:(n,t,r)=>n===16?(r?.pins[19].digital?3.3:0):n===4||n===5?(r?.pins[n].mode==='OUTPUT'?0:3.3):0});
 assert.match(text,/^992063 2 a5 3c\n-1 -1\n$/);let old=0,word=0;for(const [,v]of bus(16,4)){const clock=v>>2&1;if(clock&&!old)word=word*2+(v>>3&1);old=clock;}assert.equal(word,0xa53c);
});

test('Conversor, temporizadores, alarmas e interrupciones de los pines',()=>{
 const {text,r}=run(`${HEAD}static volatile int n,p;static bool cada(repeating_timer_t*t){n++;return n<4;}static int64_t una(alarm_id_t id,void*q){*(int*)q=7;return 0;}static void toque(uint g,uint32_t e){p+=e==GPIO_IRQ_EDGE_FALL?10+g:100;}
 int main(){static int x;repeating_timer_t t;adc_init();adc_gpio_init(27);adc_select_input(1);printf("%d\\n",adc_read());add_repeating_timer_ms(-10,cada,NULL,&t);add_alarm_in_ms(25,una,&x,true);gpio_init(2);gpio_pull_up(2);gpio_set_irq_enabled_with_callback(2,GPIO_IRQ_EDGE_FALL,true,toque);uint64_t a=time_us_64();sleep_ms(60);printf("%d %d %d %lu\\n",n,x,p,(unsigned long)((time_us_64()-a)/1000));int c=getchar_timeout_us(0);printf("%c\\n",c);panic("fin %d",3);}`,.1,{input:'k',marks:[.03,.031],volts:(n,t)=>n===27?1.65:n===2?t>.03&&t<.031?0:3.3:0});
 assert.equal(text,'2048\n4 7 12 60\nk\n');assert.match(r.error.message,/panic.*fin 3/);
});

test('El reloj se cambia, y lo que no llega o no se simula lo dice',()=>{
 const {text,flanks}=run(`${HEAD}int main(){bool a=set_sys_clock_khz(250000,true);printf("%d %lu %lu\\n",a,(unsigned long)clock_get_hz(clk_sys),(unsigned long)clock_get_hz(clk_peri));gpio_init(7);gpio_set_dir(7,true);gpio_put(7,1);sleep_us(100);gpio_put(7,0);printf("%d\\n",set_sys_clock_khz(125001,false));while(1);}`,3e-4);
 assert.equal(text,'1 250000000 48000000\n0\n');const f=flanks(7);near(f[1][0]-f[0][0],1e-4,1e-7);
 const fails=(source,says,libraries)=>assert.throws(()=>compileProgram({type:'pico',language:'c',firmware:source,libraries}),says);
 fails('#include "pico/cyw43_arch.h"\nint main(){}',/radio/);fails('#include "a.pio.h"\nint main(){}',/Falta a\.pio\.h/);fails('int main(){gpio_init(1);}',/hardware\/gpio\.h/);fails('void setup(){}\nvoid loop(){}',/Arduino/);
 assert.match(run('#include "pico/stdlib.h"\nint main(){*(volatile int*)0=1;}',1e-4).r.error.message,/puntero nulo/);
});
