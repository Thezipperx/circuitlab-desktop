// The commands of the assistants for the programs of the boards, in all their languages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {editor,desktop} from './assistant-fixture.mjs';
import {simulate} from '../dist/engine.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {languageOfFile} from '../dist/firmware-languages.mjs';

const build=(run,type,power,V=5)=>run('project.build',{name:'Placa',parts:[{ref:'V1',type:'dc',value:V,pins:['VCC','GND']},{ref:'U1',type,pins:{[power]:'VCC',GND:'GND'}}]});
test('un programa se carga en su lenguaje y se dice cuánto ocupa',async()=>{
 const {state,run,refuse}=editor(),u=()=>state.project.components.find(c=>c.ref==='U1');await build(run,'arduino','5V');
 const own=await run('firmware.get',{ref:'U1'});assert.equal(own.language,'arduino');assert.deepEqual(own.languages,['arduino','c','asm','hex']);assert.equal(own.clock,16e6);
 const asm=await run('firmware.set',{ref:'U1',language:'asm'});assert.equal(asm.language,'asm');assert.equal(asm.size,34);assert.equal(u().language,'asm');
 const c=await run('firmware.set',{ref:'U1',language:'c',source:'#include <avr/io.h>\nstatic uint8_t t[40];\nint main(void)\n{\n  t[0] = PINB;\n  return t[0];\n}\n'});assert.equal(c.ram,40);assert.equal(c.lines,8);
 // Without a language it stays in the one that it has, and an error changes nothing.
 assert.match(await refuse('firmware.set',{ref:'U1',source:'int main(void)\n{\n  PORTX = 1;\n}'}),/PORTX.*línea 3/);assert.equal(u().language,'c');assert.match(u().firmware,/PINB/);
 const back=await run('firmware.set',{ref:'U1',language:'arduino',source:'void setup(){DDRB=32;PORTB=32;}\nvoid loop(){}'});assert.match(back.note,/registros/);assert.equal('language'in u(),false);assert.equal((await run('schematic.set',{ref:'U1',values:{language:'c'}})).values.language,'c');assert.match(u().firmware,/main/);
 assert.match(await refuse('firmware.set',{ref:'U1',language:'pascal',source:'x'}),/arduino, c, asm, hex/);assert.match(await refuse('firmware.set',{ref:'U1',language:'hex'}),/hace falta el programa/);assert.match(await refuse('firmware.set',{ref:'U1'}),/Falta source/);
 await run('firmware.set',{ref:'U1',clock:8e6});assert.equal(u().clock,8e6);assert.equal((await run('firmware.get',{ref:'U1'})).clock,8e6);
 await build(run,'esp32','3V3',3.3);assert.match(await refuse('firmware.set',{ref:'U1',language:'asm'}),/arduino, c/);assert.match(await refuse('firmware.set',{ref:'U1',clock:8e6}),/reloj/);assert.equal((await run('firmware.set',{ref:'U1',language:'c'})).language,'c');assert.match((await run('firmware.get',{ref:'U1'})).source,/app_main/);
});
test('las instrucciones de un programa y su .hex, y cómo quedó el procesador',async()=>{
 let result=null;const {state,run,refuse}=editor('rc',{result:()=>result}),play=()=>{result=simulate(state.project,{mode:'transient',duration:.002,steps:20,semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'zero'});};await build(run,'arduino','5V');assert.match(await refuse('firmware.listing',{ref:'U1'}),/Arduino/);
 await run('firmware.set',{ref:'U1',source:'  ldi r20, 0xA5\n  ldi r16, 1\n  out SMCR, r16\n  sei\n  sleep\nfin: rjmp fin\n',language:'asm'});
 const list=await run('firmware.listing',{ref:'U1'});assert.equal(list.size,12);assert.match(list.text,/^0000 {2}EA45 +ldi r20, 0xA5\n/);assert.match(list.text,/out SMCR, r16/);assert.deepEqual((({from,to,total})=>[from,to,total])(await run('firmware.listing',{ref:'U1',from:2,lines:2})),[2,3,7]);
 const {text}=await run('firmware.listing',{ref:'U1',format:'hex'});assert.match(text,/^:0C0000/);assert.equal((await run('firmware.set',{ref:'U1',language:'hex',source:text})).size,12);assert.match((await run('firmware.listing',{ref:'U1'})).text,/ldi r20, 0xA5/);
 assert.match(await refuse('firmware.processor',{ref:'U1'}),/simulation\.run/);play();
 const cpu=await run('firmware.processor',{ref:'U1'});assert.equal(cpu.registers.r20,0xA5);assert.equal(cpu.asleep,'reposo (idle)');assert.equal(cpu.flags,'I');assert.ok(Math.abs(cpu.cycles-32000)<=1,String(cpu.cycles));
 await run('firmware.set',{ref:'U1',language:'arduino',source:'void setup(){}\nvoid loop(){}'});play();assert.match((await run('firmware.processor',{ref:'U1'})).note,/no usa registros/);
});
test('en el escritorio, la extensión de un archivo dice su lenguaje',async()=>{
 assert.deepEqual(['a.ino','a.c','a.S','a.asm','a.hex','a.txt','a.cpp'].map(n=>languageOfFile(n,'int main(void){}')),['arduino','c','asm','asm','hex','arduino','arduino']);assert.equal(languageOfFile('a.c','void setup(){}\nvoid loop(){}'),'arduino');assert.equal(languageOfFile('a.txt',':00000001FF\n'),'hex');
 const d=await desktop({id:'component-arduino'}),at=name=>path.join(d.profileRoot,name),load=(name,text)=>{fs.writeFileSync(at(name),text);return d.command('firmware.load',{ref:'U1',path:at(name)});};
 try{
  assert.equal((await load('luz.S','#include <avr/io.h>\n.global main\nmain: sbi _SFR_IO_ADDR(DDRB), 5\nx: rjmp x\n')).result.language,'asm');const hex=await d.command('firmware.save',{ref:'U1',path:at('luz.hex')});assert.equal(hex.ok,true);assert.match(fs.readFileSync(at('luz.hex'),'utf8'),/^:/);assert.match((await d.command('firmware.save',{ref:'U1',path:at('luz.c')})).error,/\.asm, y también \.hex/);
  assert.equal((await d.command('firmware.load',{ref:'U1',path:at('luz.hex')})).result.language,'hex');assert.equal((await load('luz.c','#include <avr/io.h>\nint main(void) { DDRB = 32; return 0; }\n')).result.language,'c');assert.equal((await load('viejo.c','void setup() {}\nvoid loop() {}')).result.language,'arduino');
  assert.equal((await d.command('firmware.save',{ref:'U1',path:at('otro.ino')})).ok,true);assert.match(fs.readFileSync(at('otro.ino'),'utf8'),/void loop/);assert.match((await d.command('firmware.save',{ref:'U1',path:at('luz.c'),overwrite:true})).error,/es \.ino/);
 }finally{await d.close();}
});
test('un chip que duerme toma lo que dice su hoja de datos, desde el instante en que se duerme',()=>{
 const drawn=(type,language,firmware,{V=5,duration=.05,power,more={}}={})=>{const {project}=buildProject({name:'Sueño',parts:[{type:'dc',ref:'V1',value:V,pins:['VCC','GND']},{type,ref:'U1',language,firmware,...more,pins:{[power]:'VCC',GND:'GND'}}]}),v=project.components.find(c=>c.ref==='V1'),r=simulate(project,{mode:'transient',duration,steps:50,semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'zero',captureEvents:true}),e=[];let last=0;for(const f of r.series.slice(1)){const i=Math.abs(f.readings[v.id].current);if(Math.abs(i-last)>last*.05+1e-9)e.push([f.time*1e3,i]);last=i;}return e;};
 const near=(e,wanted)=>{assert.equal(e.length,wanted.length,JSON.stringify(e));wanted.forEach(([t,i],k)=>{assert.ok(Math.abs(e[k][0]-t)<.06,`${e[k][0]} ms`);assert.ok(Math.abs(e[k][1]-i)<i*.05,`${e[k][1]} A`);});};
 const c='#include <avr/io.h>\n#include <avr/interrupt.h>\n#include <avr/sleep.h>\n#include <avr/wdt.h>\n#include <util/delay.h>\n';
 near(drawn('attiny85','c',c+'ISR(WDT_vect) {}\nint main(void) { WDTCR = 1 << WDIE; set_sleep_mode(SLEEP_MODE_PWR_DOWN); sei(); for (;;) { _delay_ms(4); sleep_mode(); } }',{power:'VCC',duration:.03}),[[0,5e-3],[4,6.1e-6],[16,5e-3],[20,6.1e-6]]);
 near(drawn('atmega328','c',c+'int main(void) { set_sleep_mode(SLEEP_MODE_PWR_DOWN); sleep_enable(); _delay_ms(2); cli(); sleep_cpu(); return 0; }',{power:'VCC'}),[[0,1e-2],[2,1.1e-7]]);
 // The rest of a board goes on, and a program that ends does not sleep.
 near(drawn('arduino','arduino','#include <avr/sleep.h>\nvoid setup() { set_sleep_mode(SLEEP_MODE_PWR_DOWN); sleep_enable(); }\nvoid loop() { delay(5); noInterrupts(); sleep_cpu(); }',{power:'5V'}),[[0,1e-2],[5,1e-3]]);near(drawn('arduino','c',c+'int main(void) { return 0; }',{power:'5V'}),[[0,1e-2]]);
 near(drawn('esp32','c','#include "esp_sleep.h"\n#include "freertos/FreeRTOS.h"\n#include "freertos/task.h"\nvoid app_main(void) { vTaskDelay(1); esp_deep_sleep(20000); }',{power:'3V3',V:3.3}),[[0,.08],[10,1e-5],[30,.08],[40,1e-5]]);
});
test('un source nulo no borra el programa que hay (issue 78)',async()=>{
 const {run,refuse}=editor(),source='int main(void){return 1;}',now=async()=>(await run('firmware.get',{ref:'U1'})).source;await build(run,'arduino','5V');await run('firmware.set',{ref:'U1',language:'c',source});
 assert.match(await refuse('firmware.set',{ref:'U1',source:null}),/source|programa/);assert.equal(await now(),source);assert.match(await refuse('schematic.set',{ref:'U1',values:{firmware:null}}),/firmware|programa/);assert.equal(await now(),source);
 // With a language it is that of a new one, and that is asked for.
 assert.match((await run('firmware.set',{ref:'U1',source:null,language:'asm'})).language,/asm/);
});
test('el lenguaje de un .c sale de su código, y no de sus comentarios ni de sus textos (issue 79)',()=>{
 assert.equal(languageOfFile('control.c','/* Reemplaza a void setup() y void loop() */\n#include <avr/io.h>\nint main(void){DDRB=32;for(;;){PORTB=32;}}'),'c');assert.equal(languageOfFile('b.c','#include <avr/io.h>\nconst char*t="void setup() void loop()";// void setup() void loop()\nint main(void){}'),'c');assert.equal(languageOfFile('sketch.c','void setup(){}\nvoid loop(){}'),'arduino');
});
test('de una placa que no arranca se dice por qué no hay procesador (issue 80)',async()=>{
 let result=null;const {state,run}=editor('rc',{result:()=>result}),after=async V=>{await build(run,'arduino','5V',V);await run('firmware.set',{ref:'U1',language:'c',clock:8e6,source:'#include <avr/io.h>\nint main(void){DDRB=32;for(;;){PORTB=32;}}'});result=simulate(state.project,{mode:'transient',duration:.002,steps:20,semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'zero'});return run('firmware.processor',{ref:'U1'});};
 const low=await after(1);assert.match(low.note,/aliment|tensión/i);assert.doesNotMatch(low.note,/no usa registros/);const fine=await after(5);assert.ok(fine.cycles>15000,JSON.stringify(fine));
});
