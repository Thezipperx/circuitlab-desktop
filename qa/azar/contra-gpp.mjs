// Sketches al azar: lo que escriben en la simulación contra lo que escriben compilados, en un ESP32 (g++ de 32 bits) y en un
// Arduino Uno (avr-g++ y simavr). Uso: node qa/azar/contra-gpp.mjs [primero] [cantidad] [esp32|arduino]. Usa el Ubuntu de WSL.
import {sketch,HEAD_SKETCH,HEAD_CPP} from './sketches.mjs';
import {compare,runAll} from './linux.mjs';
import {advanceSketch,compileSketch} from '../../dist/sketch-runtime.mjs';
const first=Number(process.argv[2]||1),count=Number(process.argv[3]||300),board=process.argv[4]||'esp32',avr=board==='arduino',list=Array.from({length:count},(_,i)=>[String(first+i),sketch(first+i,avr)]);
const HEAD_AVR=HEAD_CPP.replace(/struct S_\{.*\}Serial;/,'static int put_(char c,FILE*){while(!(UCSR0A&(1<<UDRE0)));UDR0=c;return 0;}static FILE out_;struct S_{void begin(long){UCSR0B=1<<TXEN0;UBRR0=0;fdev_setup_stream(&out_,put_,NULL,_FDEV_SETUP_WRITE);stdout=&out_;}void println(const char*t){printf("%s\\n",t);}void println(long v){printf("%ld\\n",v);}}Serial;').replace('#include <stdio.h>','#include <stdio.h>\n#include <avr/io.h>\n#include <avr/sleep.h>\n#include <avr/interrupt.h>\n#undef abs').replace('#define abs','#undef abs\n#define abs');
const real=avr?runAll(list.map(([name,source])=>[name,HEAD_AVR+source+'int main(){setup();while(!(UCSR0A&(1<<UDRE0)));for(volatile long i=0;i<200;i++);cli();sleep_enable();sleep_cpu();}\n']),'.cpp',['avr-g++ -mmcu=atmega328p -fno-threadsafe-statics -fno-exceptions -O1 -w -fpermissive -fwrapv','timeout 20 simavr -m atmega328p -f 16000000'])
 :runAll(list.map(([name,source])=>[name,HEAD_CPP+source+'int main(){setup();}\n']),'.cpp',['gcc -x c++ -m32 -fno-threadsafe-statics -fno-exceptions -O0 -w -fpermissive -fwrapv -funsigned-char -msse2 -mfpmath=sse','timeout 5']);
// simavr termina cada línea con puntos y agrega colores: quedan solo los números y el final.
const clean=text=>avr?text.replace(/\x1b\[[0-9;]*m/g,'').split('\n').filter(line=>/^(-?\d+|fin)\.*$/.test(line)).map(line=>line.replace(/\.+$/,'')).join('\n')+'\n':text;
for(const one of real.values())one.out=clean(one.out);
function simulated(source){
 const program=compileSketch(HEAD_SKETCH+source,board);let state=null;
 for(let i=0;i<=100;i++){state=advanceSketch(program,state,{time:i/10});if(state.error||/fin\r?\n$/.test(state.serialOutput))break;}
 return {text:clean(state.serialOutput.replaceAll('\r','')),error:state.error};
}
compare(list,real,simulated,avr?'avr-g++':'g++');
