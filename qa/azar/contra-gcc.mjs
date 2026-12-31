// Programas de C al azar: lo que escriben en un ESP32 simulado contra lo que escriben compilados con gcc de 32 bits.
// Uso: node qa/azar/contra-gcc.mjs [primero] [cantidad]. Usa el Ubuntu de WSL, con gcc y gcc-multilib.
import {program} from './programas.mjs';
import {compare,runAll} from './linux.mjs';
import {compileForEsp} from '../../dist/esp/c.mjs';
const first=Number(process.argv[2]||1),count=Number(process.argv[3]||300),list=Array.from({length:count},(_,i)=>[String(first+i),program(first+i)]);
const real=runAll(list.map(([name,source])=>[name,source.replace('void app_main(void)','int main(void)')]),'.c',['gcc -m32 -O0 -w -fwrapv -funsigned-char -malign-double -msse2 -mfpmath=sse','timeout 5']);
function onEsp(source,time=20){
 const {machine}=compileForEsp(source,'esp32'),s=machine.start({watch:machine.units.ports.map(()=>0)}),{units}=machine,send=units.send;let text='';
 units.send=function(state,port,bytes){if(port===0)text+=String.fromCharCode(...bytes);send.call(this,state,port,bytes);};
 while(s.cycle<time*160e6&&!s.error&&s.tasks.some(t=>t&&t.state!=='idle'))machine.run(s,s.cycle+1.6e6);
 units.send=send;return {text:text.replaceAll('\r',''),error:s.error};
}
compare(list,real,onEsp,'gcc');
