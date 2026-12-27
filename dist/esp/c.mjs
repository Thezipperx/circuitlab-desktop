// A program in C for an ESP32 with ESP-IDF: the compiler of dist/c with the sizes of these chips, their headers and the
// machine with FreeRTOS. What each instruction takes is about what the compiler of ESP-IDF makes of it, at 160 MHz.
import {OP} from '../c/machine.mjs';
import {Compiler} from '../c/compiler.mjs';
import {Preprocessor,fail} from '../c/tokens.mjs';
import {CLASS} from '../c/types.mjs';
import {headersOf,sources} from './headers.mjs';
import {natives} from './natives.mjs';
import {espChips} from './units.mjs';
import {EspCMachine,BASE,FUNCTIONS,KEPT,LASTING,ROOM} from './machine.mjs';

/** Cycles of an instruction. Only two of these chips know about decimals: the other one works them out with whole numbers. */
export const costs=soft=>(op,a,b,more)=>{
 const real=a===CLASS.f32,double=a===CLASS.f64,wide=a===CLASS.i64||a===CLASS.u64;
 switch(op){
  case OP.PUSH:case OP.PUSHK:case OP.POP:case OP.DUP:case OP.SWAP:case OP.TURN:return 0;case OP.LEA:case OP.PLUS:return .5;case OP.LDL:return more?.volatile?2:0;case OP.STL:return more?.volatile?2:.5;
  case OP.LDA:case OP.LD:return 2;case OP.STA:case OP.ST:return 1.5;case OP.ADD:case OP.SUB:return real?soft?55:2:double?75:wide?4:1;case OP.MUL:return real?soft?60:2:double?110:wide?9:1.5;case OP.DIV:case OP.MOD:return real?soft?160:35:double?420:wide?160:more?.by>0&&Number.isInteger(Math.log2(more.by))?2:11;
  case OP.AND:case OP.OR:case OP.XOR:case OP.SHL:case OP.SHR:case OP.NEG:case OP.NOT:return wide?3:1;case OP.LNOT:return 1;case OP.EQ:case OP.NE:case OP.LT:case OP.LE:case OP.GT:case OP.GE:return real?soft?35:3:double?40:wide?4:1;
  case OP.CAST:return a===b?0:double||b===CLASS.f64?45:real||b===CLASS.f32?soft?45:3:.3;case OP.JMP:return 1;case OP.JZ:case OP.JNZ:return 1.5;case OP.SWITCH:return 6;case OP.CALL:return 4;case OP.CALLI:return 6;case OP.RET:return 4;case OP.NATIVE:return 8;
  case OP.INC:return more?.local&&!more.volatile?.6:4.5;case OP.LDBF:return 3;case OP.STBF:return 5;case OP.COPY:case OP.ZERO:return 4;case OP.VA:case OP.ARG:return 4;
 }
 return 1;
};
const kits=new Map();
function kitOf(id,led){
 let kit=kits.get(id);if(kit)return kit;const headers=headersOf(espChips[id],led),where=new Map();
 // For who forgets an #include: where each name comes from.
 for(const [file,text]of Object.entries(headers)){if(/^(?:sys|strings|hal|esp_vfs_dev|driver\/(?:rtc_io|rmt_encoder)|rom|soc\/(?:gpio_num|adc_channel))/.test(file))continue;for(const m of text.matchAll(/^#define (\w+)|\b(\w+)\(|\}(\w+);|\b(\w+)(?==|,(?![^()]*\)))/gm)){const n=m[1]||m[2]||m[3]||m[4];if(!where.has(n)&&!n.startsWith('__'))where.set(n,file);}}
 kits.set(id,kit={headers,where,natives:natives()});return kit;
}
/** Compiles a program for the chip of a board. Returns its machine and what is to be told about it. */
export function compileForEsp(source,board,{libraries=[],led=2}={}){
 const chip=espChips[board],kit=kitOf(board,led),mine=new Map(libraries.map(l=>[l.name,l.source]));
 const radio=/^(?:esp_(?:wifi|bt|now|netif|event|http|https|mqtt|ble|gap|gatt|smartconfig)|lwip|mqtt|bt_|nimble|host\/ble|protocol_)/;
 const pre=new Preprocessor({headers:n=>{const text=mine.get(n)??kit.headers[n];if(text===undefined&&radio.test(n))fail(`${n}: la radio (Wi-Fi y Bluetooth) no se simula`,1);return text;},defines:{ESP_PLATFORM:1,IDF_VER:'"v5.3"',__XTENSA__:1,...(board==='esp32c3'?{__riscv:1}:{}),__GNUC__:13,__GNUC_MINOR__:2,__STDC__:1,__STDC_VERSION__:'201710L',__OPTIMIZE__:1,__SIZEOF_INT__:4,__CHAR_BIT__:8,F_CPU:'160000000UL'}});
 const target={types:{int:4,pointer:4,double:8,charSigned:false,aligned:true},memory:{data:BASE,flash:0x3f400000,eeprom:0,kept:KEPT,lasting:KEPT+LASTING},natives:kit.natives,functions:{at:FUNCTIONS,step:4},cost:costs(board==='esp32c3'),
  hint:name=>{const file=kit.where.get(name);return file?`: falta #include "${file}"`:/^(?:DDR|PORT|PIN)[A-L]$/.test(name)?': ese registro es de un AVR':'';},assembler};
 const compiler=new Compiler(pre.run(source),target),extra=text=>compiler.read(pre.run(text,'esp-idf').map(t=>({...t,header:'esp-idf'})));compiler.read();
 // What is written in C is only read when it is used, and that may ask for more. Its headers come with it.
 const given=new Set(),bring=name=>{const text=sources[name];if(!text||given.has(name))return false;given.add(name);for(const h of NEEDS)if(h[0].test(name))extra(h[1]);extra(text);return true;};
 for(let more=true;more;){more=false;for(const f of compiler.missing())if(bring(f.name))more=true;for(const [name,s]of compiler.scopes[0])if(s.kind==='var'&&s.pending&&s.used&&bring(name))more=true;}
 const main=compiler.functions.find(f=>f.name==='app_main'&&f.entry>=0);if(!main)fail(compiler.functions.some(f=>f.name==='setup')?'En ESP-IDF el programa empieza en app_main(): setup() y loop() son de Arduino. Elegí Arduino como lenguaje, o escribí void app_main(void)':compiler.functions.some(f=>f.name==='main')?'En ESP-IDF el programa empieza en void app_main(void), no en main()':'Falta la función app_main(): ahí empieza el programa',1);
 const program=compiler.finish(),used=program.memory.data.at-BASE;return {chip,machine:new EspCMachine(chip,program,kit.natives),program,used,room:ROOM};
}
// Drivers that lean on another one.
const NEEDS=[[/^led_strip_/,'#include <led_strip.h>\n'],[/^gpio_config$/,'#include <esp_log.h>\n'],[/^adc_oneshot_/,'#include <stdlib.h>\n#include <esp_log.h>\n'],[/^(?:__cali|dac_oneshot|i2c_|spi_)/,'#include <stdlib.h>\n'],[/^esp_adc_cal|^adc[12]_/,'#include <driver/adc.h>\n']];
function assembler(compiler,line,at){if(!/^(?:nop|memw|isync|_?nop\.n|fence)$/.test(line))return null;return {op:'code',type:compiler.types.void,at,emit:c=>{c.op.push(OP.NOP);c.a.push(0);c.b.push(0);c.cost.push(1);c.lines.push(at.line);}};}
export const espExample=(board,led)=>`// LED en GPIO${led}, con ESP-IDF.
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "esp_log.h"

#define LED GPIO_NUM_${led}

static const char *TAG = "ejemplo";

void app_main(void)
{
    gpio_reset_pin(LED);
    gpio_set_direction(LED, GPIO_MODE_OUTPUT);

    int nivel = 0;
    while (1) {
        nivel = !nivel;
        gpio_set_level(LED, nivel);
        ESP_LOGI(TAG, "LED %s", nivel ? "encendido" : "apagado");
        vTaskDelay(pdMS_TO_TICKS(500));
    }
}
`;
