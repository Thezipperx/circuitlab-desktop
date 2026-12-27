// Circuits whose boards are programmed for the chip itself: C with registers, assembler, ESP-IDF and sketches with registers.
import {buildProject} from './circuit-builder.mjs';
import {terminalNames} from './terminals.mjs';

const play=(duration,steps,...signals)=>({mode:'transient',duration,steps,speed:'auto',channelA:signals[0],...(signals[1]?{channelB:signals[1]}:{})});
const chopper=`// PWM de 20 kHz con el temporizador 1, y un potenciómetro que cambia el ciclo.
// El conversor avisa con una interrupción cada vez que termina una lectura.
#include <avr/io.h>
#include <avr/interrupt.h>
#include <avr/sleep.h>

#define TOPE 799                    // 16 MHz / 800 = 20 kHz

ISR(ADC_vect)
{
    uint16_t lectura = ADC;                       // 0 a 1023
    OCR1A = (uint32_t)lectura * TOPE / 1023;      // ciclo útil
}

int main(void)
{
    DDRB |= (1 << PB1);                           // OC1A, el pin 9 de Arduino
    TCCR1A = (1 << COM1A1) | (1 << WGM11);        // PWM rápido con tope en ICR1
    TCCR1B = (1 << WGM13) | (1 << WGM12) | (1 << CS10);
    ICR1 = TOPE;

    ADMUX = (1 << REFS0);                         // referencia: AVCC; canal 0
    ADCSRA = (1 << ADEN) | (1 << ADATE) | (1 << ADIE)
           | (1 << ADPS2) | (1 << ADPS1) | (1 << ADPS0);
    ADCSRA |= (1 << ADSC);                        // lee sin parar

    set_sleep_mode(SLEEP_MODE_IDLE);
    sei();
    while (1)
        sleep_mode();                             // todo lo hacen los periféricos
}
`;
const runner=`; Un LED encendido que corre de PB0 a PB3. El temporizador 1 interrumpe cada
; 50 ms y el resto del tiempo el chip descansa.
.include "tn85def.inc"

.def luz   = r16
.def aux   = r17

.org 0
    rjmp inicio
.org OC1Aaddr
    rjmp paso

inicio:
    ldi  aux, low(RAMEND)
    out  SPL, aux
    ldi  aux, 0b00001111        ; PB0 a PB3 son salidas
    out  DDRB, aux
    ldi  luz, 0b00000001
    out  PORTB, luz

    ; 8 MHz / 4096 = 1953 Hz: 98 cuentas son 50 ms
    ldi  aux, 97
    out  OCR1A, aux
    out  OCR1C, aux
    ldi  aux, (1<<CTC1) | (1<<CS13) | (1<<CS12) | (1<<CS10)
    out  TCCR1, aux
    ldi  aux, 1<<OCIE1A
    out  TIMSK, aux
    ldi  aux, 1<<SE             ; al dormir, solo se detiene el procesador
    out  MCUCR, aux
    sei

espera:
    sleep
    rjmp espera

paso:
    lsl  luz                    ; una posición más
    sbrc luz, 4                 ; al pasar de PB3 vuelve a empezar
    ldi  luz, 0b00000001
    out  PORTB, luz
    reti
`;
const beacon=`// Baliza a pila: un destello corto y el chip se apaga hasta que lo despierta
// su perro guardián. Mirá la corriente de la pila: 6 uA dormido.
#include <avr/io.h>
#include <avr/interrupt.h>
#include <avr/sleep.h>
#include <avr/wdt.h>
#include <util/delay.h>

ISR(WDT_vect) { }                   // solo hace falta para despertar

int main(void)
{
    DDRB = (1 << PB0);
    ACSR |= (1 << ACD);             // comparador apagado

    WDTCR = (1 << WDCE) | (1 << WDE);
    WDTCR = (1 << WDIE) | (1 << WDP2) | (1 << WDP0);    // cada medio segundo
    set_sleep_mode(SLEEP_MODE_PWR_DOWN);
    sei();

    while (1) {
        PORTB |= (1 << PB0);
        _delay_ms(15);
        PORTB &= ~(1 << PB0);
        sleep_mode();
    }
}
`;
const tasks=`// Dos tareas de FreeRTOS: una lee el potenciómetro y la otra pone el brillo del
// LED. Se hablan con una cola.
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/queue.h"
#include "driver/ledc.h"
#include "esp_adc/adc_oneshot.h"
#include "esp_log.h"

#define LED       GPIO_NUM_18
#define CANAL_ADC ADC_CHANNEL_6         // GPIO34

static const char *TAG = "brillo";
static QueueHandle_t lecturas;

static void leer(void *arg)
{
    adc_oneshot_unit_handle_t adc;
    adc_oneshot_unit_init_cfg_t unidad = { .unit_id = ADC_UNIT_1 };
    ESP_ERROR_CHECK(adc_oneshot_new_unit(&unidad, &adc));
    adc_oneshot_chan_cfg_t canal = { .atten = ADC_ATTEN_DB_12, .bitwidth = ADC_BITWIDTH_12 };
    ESP_ERROR_CHECK(adc_oneshot_config_channel(adc, CANAL_ADC, &canal));

    while (1) {
        int valor;
        ESP_ERROR_CHECK(adc_oneshot_read(adc, CANAL_ADC, &valor));
        xQueueSend(lecturas, &valor, portMAX_DELAY);
        vTaskDelay(pdMS_TO_TICKS(20));
    }
}

static void iluminar(void *arg)
{
    ledc_timer_config_t reloj = {
        .speed_mode = LEDC_LOW_SPEED_MODE, .timer_num = LEDC_TIMER_0,
        .duty_resolution = LEDC_TIMER_12_BIT, .freq_hz = 1000, .clk_cfg = LEDC_AUTO_CLK,
    };
    ledc_timer_config(&reloj);
    ledc_channel_config_t canal = {
        .gpio_num = LED, .speed_mode = LEDC_LOW_SPEED_MODE, .channel = LEDC_CHANNEL_0,
        .timer_sel = LEDC_TIMER_0, .duty = 0, .hpoint = 0,
    };
    ledc_channel_config(&canal);

    int valor;
    while (xQueueReceive(lecturas, &valor, portMAX_DELAY)) {
        ledc_set_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, valor);
        ledc_update_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0);
        ESP_LOGI(TAG, "lectura %d, brillo %d %%", valor, valor * 100 / 4095);
    }
}

void app_main(void)
{
    lecturas = xQueueCreate(4, sizeof(int));
    xTaskCreate(leer, "leer", 3072, NULL, 5, NULL);
    xTaskCreate(iluminar, "iluminar", 3072, NULL, 4, NULL);
}
`;
const thermometer=`// Un sensor LM75 en el bus I2C, con el controlador de ESP-IDF 5.
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/i2c_master.h"
#include "driver/gpio.h"
#include "esp_log.h"

#define ALARMA GPIO_NUM_4               // LED: más de 30 grados

static const char *TAG = "lm75";

void app_main(void)
{
    i2c_master_bus_config_t bus_cfg = {
        .i2c_port = I2C_NUM_0, .sda_io_num = GPIO_NUM_21, .scl_io_num = GPIO_NUM_22,
        .clk_source = I2C_CLK_SRC_DEFAULT, .glitch_ignore_cnt = 7,
    };
    i2c_master_bus_handle_t bus;
    ESP_ERROR_CHECK(i2c_new_master_bus(&bus_cfg, &bus));

    i2c_device_config_t sensor_cfg = {
        .dev_addr_length = I2C_ADDR_BIT_LEN_7, .device_address = 0x48, .scl_speed_hz = 100000,
    };
    i2c_master_dev_handle_t sensor;
    ESP_ERROR_CHECK(i2c_master_bus_add_device(bus, &sensor_cfg, &sensor));

    gpio_set_direction(ALARMA, GPIO_MODE_OUTPUT);
    while (1) {
        uint8_t registro = 0, dato[2];
        esp_err_t error = i2c_master_transmit_receive(sensor, &registro, 1, dato, 2, 100);
        if (error == ESP_OK) {
            float grados = (int16_t)(dato[0] << 8 | dato[1]) / 256.0f;
            ESP_LOGI(TAG, "%.1f grados", grados);
            gpio_set_level(ALARMA, grados > 30);
        } else {
            ESP_LOGE(TAG, "el sensor no contesta: %s", esp_err_to_name(error));
        }
        vTaskDelay(pdMS_TO_TICKS(20));
    }
}
`;
const fastPwm=`// Un sketch común que además toca un registro: el temporizador 1 pasa de 490 Hz a
// 31 kHz. Los dos filtros son iguales; el de D9 deja una tensión casi continua.
void setup() {
  pinMode(9, OUTPUT);
  pinMode(3, OUTPUT);
  TCCR1B = (TCCR1B & 0b11111000) | 0x01;    // sin divisor: 16 MHz / 510
  analogWrite(9, 128);
  analogWrite(3, 128);
  Serial.begin(115200);
}

void loop() {
  Serial.print("D9 filtrada: ");
  Serial.println(analogRead(A0) * 5.0 / 1023);
  Serial.print("D3 filtrada: ");
  Serial.println(analogRead(A1) * 5.0 / 1023);
  delay(5);
}
`;
const waveform=`// Un generador de señal con el SDK de C: el PIO saca una muestra de 8 bits cada 16 ns y dos
// canales de DMA repiten la tabla. El procesador queda libre: el lazo principal no hace nada.
#include "pico/stdlib.h"
#include "hardware/pio.h"
#include "hardware/dma.h"
#include "muestras.pio.h"

#define D0 0                    // GPIO0 a GPIO7, a la escalera R-2R
#define RELOJ 8
#define PUNTOS 64               // 62,5 MS/s / 64 = 977 kHz

static const uint8_t seno[PUNTOS] __attribute__((aligned(4))) = {
    128, 140, 152, 164, 176, 187, 198, 208, 217, 226, 233, 240, 245, 249, 252, 254,
    254, 254, 252, 249, 245, 240, 233, 226, 217, 208, 198, 187, 176, 164, 152, 140,
    128, 115, 103,  91,  79,  68,  57,  47,  38,  29,  22,  15,  10,   6,   3,   1,
      0,   1,   3,   6,  10,  15,  22,  29,  38,  47,  57,  68,  79,  91, 103, 115
};
static const void *inicio = seno;

int main() {
    PIO pio = pio0;
    uint sm = pio_claim_unused_sm(pio, true);
    muestras_init(pio, sm, pio_add_program(pio, &muestras_program), D0, RELOJ);

    int datos = dma_claim_unused_channel(true), control = dma_claim_unused_channel(true);
    // Cuatro muestras por palabra, al ritmo que pide el PIO; al terminar, dispara al otro canal.
    dma_channel_config c = dma_channel_get_default_config(datos);
    channel_config_set_dreq(&c, pio_get_dreq(pio, sm, true));
    channel_config_set_chain_to(&c, control);
    dma_channel_configure(datos, &c, &pio->txf[sm], seno, PUNTOS / 4, false);
    // El otro le vuelve a escribir la dirección de la tabla, y con eso lo arranca de nuevo.
    c = dma_channel_get_default_config(control);
    channel_config_set_read_increment(&c, false);
    dma_channel_configure(control, &c, &dma_hw->ch[datos].al3_read_addr_trig, &inicio, 1, true);

    pio_sm_set_enabled(pio, sm, true);
    while (true) tight_loop_contents();
}
`;
const samples=`; Los datos cambian con el reloj en bajo; un latch los tomaría al subir.
.program muestras
.side_set 1
.wrap_target
    out pins, 8     side 0
    nop             side 1
.wrap

% c-sdk {
static inline void muestras_init(PIO pio, uint sm, uint offset, uint dato, uint reloj) {
    pio_sm_config c = muestras_program_get_default_config(offset);
    for (uint n = 0; n < 8; n++) pio_gpio_init(pio, dato + n);
    pio_gpio_init(pio, reloj);
    sm_config_set_out_pins(&c, dato, 8);
    sm_config_set_sideset_pins(&c, reloj);
    sm_config_set_out_shift(&c, true, true, 32);
    sm_config_set_fifo_join(&c, PIO_FIFO_JOIN_TX);
    pio_sm_set_consecutive_pindirs(pio, sm, dato, 8, true);
    pio_sm_set_consecutive_pindirs(pio, sm, reloj, 1, true);
    pio_sm_init(pio, sm, offset, &c);
}
%}
`;
const all=[
 ['fw-avr-pwm','ATmega328P en C · PWM de 20 kHz por registros','El temporizador 1 genera el PWM y el conversor, con su interrupción, le pone el ciclo del potenciómetro. Un MOSFET atenúa la lámpara de 12 V.',()=>({parts:[
   {ref:'V1',type:'dc',value:5,pins:['VCC','GND']},{ref:'V2',type:'dc',value:12,pins:['12V','GND']},{ref:'RV1',type:'pot',value:'10k',position:.35,pins:['VCC','GND','_CICLO']},
   {ref:'U1',type:'atmega328',language:'c',firmware:chopper,pins:{VCC:'VCC',GND:'GND','PC0/A0':'_CICLO','PB1/D9':'_PWM'}},{ref:'R1',type:'resistor',value:100,pins:['_PWM','_G']},{ref:'R2',type:'resistor',value:'10k',pins:['_G','GND']},{ref:'Q1',type:'nmos',part:'IRLZ44N',pins:['_LAMPARA','_G','GND']},{ref:'LA1',type:'lamp',value:24,pins:['12V','_LAMPARA']}],simulation:play(1e-3,1000,'R2','LA1')})],
 ['fw-avr-asm','ATtiny85 en ensamblador · LED que corre','Una interrupción del temporizador 1 cada 50 ms corre la luz de PB0 a PB3; el resto del tiempo el procesador duerme. En Código se ven sus instrucciones y se exporta el .hex.',()=>({parts:[
   {ref:'V1',type:'dc',value:5,pins:['VCC','GND']},{ref:'U1',type:'attiny85',language:'asm',firmware:runner,pins:{VCC:'VCC',GND:'GND',PB0:'_L0',PB1:'_L1',PB2:'_L2',PB3:'_L3'}},
   ...[0,1,2,3].flatMap(i=>[{ref:'R'+(i+1),type:'resistor',value:330,pins:['_L'+i,'_K'+i]},{ref:'D'+(i+1),type:'led',pins:['_K'+i,'GND']}])],simulation:play(.8,800,'D1','D2')})],
 ['fw-avr-sleep','ATtiny85 a pila · baliza que duerme','Destella 15 ms y se apaga medio segundo. La corriente de la pila pasa de miliamperes a 6 µA: en Medidas está la media, que es la que dice cuánto dura.',()=>({parts:[
   {ref:'BT1',type:'battery',value:3,pins:['VCC','GND']},{ref:'U1',type:'attiny85',language:'c',clock:1e6,quiescentCurrent:.0005,firmware:beacon,pins:{VCC:'VCC',GND:'GND',PB0:'_LUZ'}},{ref:'R1',type:'resistor',value:220,pins:['_LUZ','_A']},{ref:'D1',type:'led',pins:['_A','GND']}],simulation:{...play(1.2,1200,'BT1','D1'),quantityA:'current'}})],
 ['fw-esp-tasks','ESP32 con ESP-IDF · dos tareas y una cola','Una tarea de FreeRTOS lee el potenciómetro con el ADC y otra pone el brillo del LED con LEDC. Se hablan con una cola, y los mensajes salen por el monitor serie.',()=>({parts:[
   {ref:'V1',type:'dc',value:3.3,pins:['3V3','GND']},{ref:'RV1',type:'pot',value:'10k',position:.4,pins:['3V3','GND','_BRILLO']},{ref:'U1',type:'esp32',language:'c',firmware:tasks,pins:{'3V3':'3V3',GND:'GND',IO34:'_BRILLO',IO18:'_LED'}},{ref:'R1',type:'resistor',value:220,pins:['_LED','_A']},{ref:'D1',type:'led',pins:['_A','GND']}],simulation:play(.05,2000,'RV1','R1')})],
 ['fw-esp-i2c','ESP32 con ESP-IDF · sensor LM75 por I²C','Lee la temperatura con el controlador i2c_master de ESP-IDF 5 y enciende el LED al pasar los 30 °C: cambiala en Propiedades del LM75. En el osciloscopio están los bits de SDA y SCL.',()=>({parts:[
   {ref:'V1',type:'dc',value:3.3,pins:['3V3','GND']},{ref:'U1',type:'esp32',language:'c',firmware:thermometer,pins:{'3V3':'3V3',GND:'GND','IO21/SDA':'_SDA','IO22/SCL':'_SCL',IO4:'_LED'}},{ref:'R1',type:'resistor',value:'4k7',pins:['3V3','_SDA']},{ref:'R2',type:'resistor',value:'4k7',pins:['3V3','_SCL']},{ref:'R4',type:'resistor',value:'10k',pins:['3V3','_OS']},
   {ref:'U2',type:'i2ctemp',value:31.5,pins:{SDA:'_SDA',SCL:'_SCL',OS:'_OS',VCC:'3V3',GND:'GND',A0:'GND',A1:'GND',A2:'GND'}},{ref:'R3',type:'resistor',value:220,pins:['_LED','_A']},{ref:'D1',type:'led',pins:['_A','GND']}],simulation:play(.0012,1000,'U2','U2')}),{signalA:['U2','SDA'],signalB:['U2','SCL']}],
 ['fw-uno-registers','Arduino Uno · un sketch con registros','TCCR1B lleva el PWM de D9 a 31 kHz, mientras D3 sigue en 490 Hz. Con filtros iguales, compará el rizado de las dos salidas.',()=>({parts:[
   {ref:'V1',type:'dc',value:5,pins:['VCC','GND']},{ref:'U1',type:'arduino',firmware:fastPwm,pins:{'5V':'VCC',GND:'GND','D9/PWM':'_PWM9','D3/PWM':'_PWM3',A0:'FILTRO9',A1:'FILTRO3'}},{ref:'R1',type:'resistor',value:'4k7',pins:['_PWM9','FILTRO9']},{ref:'C1',type:'capacitor',value:'1u',pins:['FILTRO9','GND']},{ref:'R2',type:'resistor',value:'4k7',pins:['_PWM3','FILTRO3']},{ref:'C2',type:'capacitor',value:'1u',pins:['FILTRO3','GND']}],simulation:play(.03,2000,'C1','C2')})],
 ['fw-pico-dds','Raspberry Pi Pico con su SDK · seno de 1 MHz con PIO y DMA','El PIO saca 62,5 millones de muestras por segundo a una escalera R-2R de 8 bits y el DMA repite la tabla sin usar el procesador. El programa del PIO está en su propia pestaña, muestras.pio.',()=>({parts:[
   {ref:'V1',type:'dc',value:3.3,pins:['3V3','GND']},{ref:'U1',type:'pico',language:'c',firmware:waveform,libraries:[{name:'muestras.pio',source:samples}],pins:{'3V3':'3V3',GND:'GND',...Object.fromEntries([0,1,2,3,4,5,6,7].map(n=>['GP'+n,'_D'+n])),GP8:'_RELOJ'}},
   {ref:'R1',type:'resistor',value:'2k',pins:['_N0','GND']},...[0,1,2,3,4,5,6,7].flatMap(n=>[{ref:'R'+(2*n+2),type:'resistor',value:'2k',pins:['_D'+n,n<7?'_N'+n:'SALIDA']},...(n<7?[{ref:'R'+(2*n+3),type:'resistor',value:'1k',pins:['_N'+n,n<6?'_N'+(n+1):'SALIDA']}]:[])]),
   {ref:'C1',type:'capacitor',value:'47p',pins:['SALIDA','GND']}],simulation:play(1.6e-5,2000,'C1')}),{signalB:['U1','GP7']}],
];
export const firmwareExamples=all.map(([id,name,description,circuit,signals={}])=>({id,name,description,category:'Microcontroladores',available:true,build:()=>{
 const {project}=buildProject({name,description,...circuit()});
 // The voltage of a terminal, for the oscilloscope.
 for(const [key,[ref,pin]]of Object.entries(signals)){const c=project.components.find(c=>c.ref===ref);project.simulation[key]={kind:'voltage',positive:{kind:'terminal',componentId:c.id,terminal:terminalNames(c).indexOf(pin)},negative:{kind:'reference'}};}
 return project;
}}));
