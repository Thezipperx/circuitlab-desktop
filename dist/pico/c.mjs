// A program in C for the Raspberry Pi Pico with its SDK: the compiler of dist/c with the sizes of a Cortex-M0+, the headers of
// the SDK and the machine with the PIO and the DMA. What each instruction takes is about what arm-none-eabi-gcc makes of it.
import {OP} from '../c/machine.mjs';
import {Compiler} from '../c/compiler.mjs';
import {Preprocessor,fail} from '../c/tokens.mjs';
import {costs} from '../esp/c.mjs';
import {headers,sources} from './headers.mjs';
import {natives} from './natives.mjs';
import {picoChips} from './units.mjs';
import {headerOf,isPio} from './pioasm.mjs';
import {PicoMachine,DATA,RAM,FUNCTIONS,KEPT,ROOM} from './machine.mjs';

let kit=null;
/** For who forgets an #include: where each name comes from. */
function kitOf(){
 if(kit)return kit;const where=new Map();for(const [file,text]of Object.entries(headers)){if(/^(?:sys|strings|hardware\/(?:structs|regs))/.test(file))continue;for(const m of text.matchAll(/^#define (\w+)|\b(\w+)\(|\}(\w+);|\b(\w+)(?==|,(?![^()]*\)))/gm)){const n=m[1]||m[2]||m[3]||m[4];if(!where.has(n)&&!n.startsWith('__'))where.set(n,file);}}
 return kit={where,natives:natives()};
}
const ABSENT=[[/^(?:pico\/cyw43|cyw43|lwip|btstack|pico\/btstack)/,'la radio (Wi-Fi y Bluetooth) no se simula'],[/^(?:hardware\/(?:interp|flash|rtc|xosc|rosc)|pico\/(?:audio|scanvideo|util))/,'esa parte del SDK no se simula']];
/** The libraries of a board as headers. A file .pio becomes what pioasm would make of it. */
const own=(libraries,name)=>{const file=name.split('/').pop(),l=libraries.find(l=>l.name===file||l.name.endsWith('.pio')&&l.name+'.h'===file);return l&&(l.name.endsWith('.pio')||isPio(l.source)?headerOf(l.source,l.name):l.source);};
/** Compiles a program. Returns its machine and what is to be told about it. */
export function compileForPico(source,board,{libraries=[]}={}){
 const chip=picoChips[board],{where,natives}=kitOf();
 const pre=new Preprocessor({headers:n=>{const text=own(libraries,n)??headers[n];if(text===undefined)for(const [test,says]of ABSENT)if(test.test(n))fail(`${n}: ${says}`,1);if(text===undefined&&n.endsWith('.pio.h'))fail(`Falta ${n}: agregá ${n.slice(0,-2)} como biblioteca, y acá se ensambla`,1);return text;},defines:{PICO_BOARD:'"pico"',RASPBERRYPI_PICO:1,PICO_RP2040:1,PICO_ON_DEVICE:1,PICO_SDK_VERSION_MAJOR:2,PICO_SDK_VERSION_MINOR:1,PICO_SDK_VERSION_STRING:'"2.1.1"',__arm__:1,__ARM_ARCH_6M__:1,__GNUC__:13,__GNUC_MINOR__:2,__STDC__:1,__STDC_VERSION__:'201112L',__OPTIMIZE__:1,__SIZEOF_INT__:4,__CHAR_BIT__:8,NDEBUG:1}});
 const target={types:{int:4,pointer:4,double:8,charSigned:false,aligned:true},memory:{data:DATA,flash:0x10100000,eeprom:0,kept:KEPT,lasting:KEPT+4096},natives,functions:{at:FUNCTIONS,step:4},cost:costs(true),
  hint:name=>{const file=where.get(name);return file?`: falta #include "${file}"`:/^adc_(?:run|fifo|set_round)/.test(name)?': el conversor solo se simula de a una lectura, con adc_read()':/^multicore_|^mutex_|^sem_/.test(name)?': el segundo núcleo no se simula':/^(?:digitalWrite|pinMode|Serial|delay)$/.test(name)?': eso es de Arduino. Elegí Arduino como lenguaje, o usá gpio_put() y sleep_ms()':'';},assembler};
 const compiler=new Compiler(pre.run(source),target),extra=text=>compiler.read(pre.run(text,'pico-sdk').map(t=>({...t,header:'pico-sdk'})));compiler.read();
 const given=new Set(),bring=name=>{const text=sources[name];if(!text||given.has(name))return false;given.add(name);for(const h of NEEDS)if(h[0].test(name))extra(h[1]);extra(text);return true;};
 for(let more=true;more;){more=false;for(const f of compiler.missing())if(bring(f.name))more=true;for(const [name,s]of compiler.scopes[0])if(s.kind==='var'&&s.pending&&s.used&&bring(name))more=true;}
 if(!compiler.functions.some(f=>f.name==='main'&&f.entry>=0))fail(compiler.functions.some(f=>f.name==='setup')?'Con el SDK de la Pico el programa empieza en main(): setup() y loop() son de Arduino. Elegí Arduino como lenguaje, o escribí int main()':'Falta la función main(): ahí empieza el programa',1);
 const program=compiler.finish();return {chip,machine:new PicoMachine(chip,program,natives),program,used:program.memory.data.at-DATA,room:ROOM-(DATA-RAM)};
}
const NEEDS=[[/^pio_|^sm_config/,'#include <hardware/pio.h>\n'],[/^(?:dma_|channel_config)/,'#include <hardware/dma.h>\n'],[/^pwm_/,'#include <hardware/pwm.h>\n'],[/^uart_/,'#include <hardware/uart.h>\n']];
function assembler(compiler,line,at){if(!/^(?:nop|dmb|dsb|isb|sev|wfe|wfi)$/.test(line))return null;return {op:'code',type:compiler.types.void,at,emit:c=>{c.op.push(OP.NOP);c.a.push(0);c.b.push(0);c.cost.push(1);c.lines.push(at.line);}};}
export const picoExample=()=>`// El LED de la placa, con el SDK de la Pico.
#include <stdio.h>
#include "pico/stdlib.h"

int main() {
    stdio_init_all();
    gpio_init(PICO_DEFAULT_LED_PIN);
    gpio_set_dir(PICO_DEFAULT_LED_PIN, GPIO_OUT);

    bool encendido = false;
    while (true) {
        encendido = !encendido;
        gpio_put(PICO_DEFAULT_LED_PIN, encendido);
        printf("LED %s\\n", encendido ? "encendido" : "apagado");
        sleep_ms(500);
    }
}
`;
