// The program editor with its languages: sketches, C, assembler and compiled programs. The page is a substitute; the rest is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import {FirmwareEditor} from '../dist/firmware-ui.mjs';
import {paint} from '../dist/code-editor.mjs';
import {makeComponent} from '../dist/catalog.mjs';
import {simulate} from '../dist/engine.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {assemble} from '../dist/avr/assembler.mjs';
import {writeHex} from '../dist/avr/hex.mjs';
import {listing} from '../dist/avr/disassembler.mjs';
import {chipOf} from '../dist/avr/chips.mjs';
import {firstProgram} from '../dist/firmware-languages.mjs';

const plain=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');
function page(...types){
 const nodes=new Map(),listeners=new Map(),applied=[],saved=[],created=[];let result=null,html='';
 const node=id=>{const n={id,value:'',textContent:'',innerHTML:'',hidden:false,open:false,dataset:{},isConnected:true,classes:new Set(),classList:{toggle:(c,on)=>on?n.classes.add(c):n.classes.delete(c),contains:c=>n.classes.has(c)},setAttribute(){},addEventListener(type,fn){listeners.set(type,[...(listeners.get(type)||[]),fn]);},click(){},parentElement:{before(){}}};nodes.set(id,n);return n;};
 for(const id of ['dialog','dialog-title','dialog-content'])node(id);nodes.get('dialog').open=true;
 // What the dialog would hold: a node for each id of its text.
 const fill=text=>{html=text;for(const id of [...nodes.keys()])if(id.startsWith('firmware-'))nodes.delete(id);for(const [,id]of text.matchAll(/id="(firmware-[\w-]+)"/g))node(id);nodes.get('firmware-source').value=plain(/<textarea id="firmware-source"[^>]*>([\s\S]*?)<\/textarea>/.exec(text)[1]);};
 Object.defineProperty(nodes.get('dialog-content'),'innerHTML',{set:fill,get:()=>html});
 const p={id:'p1',components:types.map((type,i)=>({...makeComponent(type,0,0,[]),id:'m'+i,ref:'U'+(i+1)}))};
 const document={getElementById:id=>nodes.get(id)||null,createElement:()=>{const n=node('created-'+created.length);created.push(n);return n;}};
 const editor=new FirmwareEditor({document,project:()=>p,selected:()=>null,modal:(title,text)=>fill(text),result:()=>result,notify(){},download:(text,name)=>saved.push({text,name}),
  apply(id,source=null,input=null,extra={}){applied.push({id,source,input,extra});const c=p.components.find(c=>c.id===id);if(source!==null)c.firmware=source;if(input!==null)c.serialInput=input;Object.assign(c,extra);if(c.language===undefined)delete c.language;}});
 editor.open();const get=id=>nodes.get(id);
 return {editor,p,applied,saved,created,get,html:()=>html,see:r=>{result=r;editor.refresh();},
  click:id=>editor.click({target:{closest:()=>({id,dataset:{},isConnected:true})}}),choose:l=>{for(const f of listeners.get('change'))f({target:{id:'firmware-language',value:l}});},board:id=>{for(const f of listeners.get('change'))f({target:{id:'firmware-board',value:id}});},
  write:t=>{get('firmware-source').value=t;},says:()=>get('firmware-diagnostic').textContent,wrong:()=>get('firmware-diagnostic').classes.has('error'),languages:()=>[...html.matchAll(/<option value="(arduino|c|asm|hex)"/g)].map(m=>m[1])};
}
test('cada placa ofrece sus lenguajes y dice cómo se alimenta y qué hace cada pin',()=>{
 const uno=page('arduino');assert.deepEqual(uno.languages(),['arduino','c','asm','hex']);assert.match(uno.html(),/8–13 son PB0–PB5/);assert.match(uno.html(),/Alimentá 5V y GND; RESET/);
 const esp=page('esp32');assert.deepEqual(esp.languages(),['arduino','c']);assert.match(esp.html(),/C con ESP-IDF/);assert.match(esp.html(),/3V3 y GND \(o 5V/);assert.match(esp.html(),/Solo entrada: 34–36, 39/);
 const pico=page('pico');assert.deepEqual(pico.languages(),['arduino','c']);assert.match(pico.html(),/C con el SDK de la Pico/);assert.match(pico.html(),/o VSYS/);assert.doesNotMatch(pico.html(),/ESP32/);
 assert.match(page('arduinomega').html(),/22–29 son PA0–PA7, 30–37 son PC7–PC0/);assert.match(page('attiny85').html(),/Alimentá VCC y GND/);
});
test('cambiar de lenguaje no toca la placa hasta programarla, y cada uno guarda su borrador',()=>{
 const f=page('arduino');f.write('void setup(){} void loop(){delay(7);}');f.choose('c');assert.equal(f.get('firmware-source').value,firstProgram('arduino','c'));assert.equal(f.applied.length,0);
 f.write('int main(void){return 3;}');f.choose('asm');f.choose('c');assert.match(f.get('firmware-source').value,/return 3/);f.choose('arduino');assert.match(f.get('firmware-source').value,/delay\(7\)/);
 f.choose('c');f.editor.program();assert.equal(f.p.components[0].language,'c');assert.match(f.p.components[0].firmware,/return 3/);assert.match(f.says(),/Programa cargado/);
 f.choose('arduino');f.editor.program();assert.equal('language'in f.p.components[0],false);assert.match(f.p.components[0].firmware,/delay\(7\)/);
});
test('verificar dice cuánto ocupa el programa, o qué está mal y dónde',()=>{
 const f=page('arduino','esp32');f.choose('c');f.editor.verify();assert.match(f.says(),/Verificación correcta: 0 bytes de variables, de 2\.048/);f.write('#include <avr/io.h>\nint main(void)\n{\n PORTX=1;\n}');f.editor.program();assert.match(f.says(),/PORTX.*línea 4/);assert.equal(f.wrong(),true);assert.equal(f.applied.length,0);
 f.choose('asm');f.editor.verify();assert.match(f.says(),/34 bytes de programa, de 32\.768/);assert.equal(f.wrong(),false);f.write('  ldi r3, 1');f.editor.verify();assert.equal(f.wrong(),true);
 f.choose('hex');f.editor.program();assert.equal(f.wrong(),true);assert.equal(f.applied.length,0);
 f.choose('arduino');f.write('void setup(){DDRB=32;TCCR1B=1;}void loop(){}');f.editor.verify();assert.match(f.says(),/registros: corre sobre el chip/);
 f.board('m1');f.choose('c');f.editor.program();assert.equal(f.p.components[1].language,'c');assert.equal(f.p.components[0].language,undefined);
});
test('un archivo se abre en su lenguaje, y el ensamblador se exporta como .hex',async()=>{
 const f=page('arduino','esp8266'),{flash,size}=assemble(firstProgram('arduino','asm'),'arduino'),hex=writeHex(flash,size),give=async(name,text)=>{const p=f.click('firmware-open');await p;const input=f.created.at(-1);input.files=[{name,size:text.length,text:async()=>text}];await input.onchange();};
 await give('parpadeo.hex',hex);assert.equal(f.editor.shown,'hex');assert.match(f.says(),/parpadeo\.hex abierto/);f.editor.program();assert.equal(f.p.components[0].language,'hex');
 await give('luz.S','.global main\nmain:\n  rjmp main\n');assert.equal(f.editor.shown,'asm');await give('luz.c','int main(void){}');assert.equal(f.editor.shown,'c');await give('luz.ino','void setup(){}\r\nvoid loop(){}');assert.equal(f.editor.shown,'arduino');assert.doesNotMatch(f.get('firmware-source').value,/\r/);
 await give('roto.hex',hex.replace('0C','0D'));assert.equal(f.wrong(),true);assert.equal(f.editor.shown,'arduino');
 f.choose('asm');f.write(firstProgram('arduino','asm'));await f.click('firmware-export');assert.deepEqual(f.saved.at(-1),{text:hex,name:'U1.hex'});await f.click('firmware-download');assert.equal(f.saved.at(-1).name,'U1.asm');
 f.board('m1');await give('luz.c','int main(void){}');assert.match(f.says(),/no se programa con archivos \.c/);await give('luz.ino','void setup(){}void loop(){}');assert.equal(f.editor.shown,'arduino');
});
test('una cabecera se comprueba en el lenguaje en que se escribe',()=>{
 const f=page('arduino');f.choose('c');f.editor.addLibrary(f.p.components[0],{name:'luz.h',source:'#include <avr/io.h>\nstatic inline void luz(void) { PORTB ^= 1 << PB5; }'});assert.equal(f.p.components[0].libraries.length,1);
 assert.throws(()=>f.editor.addLibrary(f.p.components[0],{name:'mal.h',source:'static void mal(void) { nada = 1; }'}),/nada/);assert.equal(f.p.components[0].libraries.length,1);
});
test('el panel del procesador muestra los registros, el sueño y las tareas',()=>{
 const run=(type,language,firmware,power)=>{const {project}=buildProject({name:'Panel',parts:[{type:'dc',ref:'V1',value:type==='esp32'?3.3:5,pins:['VCC','GND']},{type,ref:'U1',language,firmware,pins:{[power]:'VCC',GND:'GND'}}]});return simulate(project,{mode:'transient',duration:.02,steps:20,semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'zero'}).readings[project.components.find(c=>c.ref==='U1').id];};
 const show=(type,language,firmware,power)=>{const f=page(type);if(language!=='arduino')f.p.components[0].language=language;f.p.components[0].firmware=firmware;f.editor.show('m0');f.get('firmware-cpu').open=true;f.see({readings:{m0:run(type,language,firmware,power)}});assert.equal(f.get('firmware-cpu').hidden,false);return f.get('firmware-cpu-data').innerHTML;};
 const asm=show('arduino','asm','  ldi r20, 0xA5\n  ldi r16, 1\n  out SMCR, r16\n  sei\n  sleep\nx: rjmp x\n','5V');assert.match(asm,/<b>r20<\/b>A5/);assert.match(asm,/dormido: reposo/);assert.match(asm,/<span class="on">I<\/span>/);
 const esp=show('esp32','c','#include "freertos/FreeRTOS.h"\n#include "freertos/task.h"\nvoid otra(void *p)\n{\n  for (;;) vTaskDelay(5);\n}\nvoid app_main(void)\n{\n  xTaskCreate(otra, "luz", 2048, NULL, 4, NULL);\n}\n','3V3');assert.match(esp,/<td>luz<\/td><td>4<\/td><td>espera<\/td><td>5<\/td>/);
 assert.match(show('arduino','arduino','void setup(){PORTB=1;}\nvoid loop(){}','5V'),/ciclos · activo/);
 const f=page('arduino');f.see({readings:{m0:run('arduino','arduino','void setup(){}void loop(){}','5V')}});assert.equal(f.get('firmware-cpu').hidden,true);assert.equal(f.get('firmware-serial').textContent,'Sin salida todavía.');
});
test('el texto se pinta con las palabras de su lenguaje, y un programa se lista con sus saltos',()=>{
 assert.equal(paint('ldi r16, 0x1F ; uno','asm'),'<span class="code-key">ldi</span> <span class="code-type">r16</span>, <span class="code-number">0x1F</span> <span class="code-comment">; uno</span>');
 assert.match(paint('uint8_t a = PORTB;','c'),/code-type">uint8_t<.*code-value">PORTB</);assert.equal(paint(':00000001FF','hex'),':00000001FF');assert.match(paint('digitalWrite(13,HIGH);'),/code-call">digitalWrite<.*code-value">HIGH</);
 const {flash,size}=assemble(firstProgram('arduino','asm'),'arduino'),rows=listing(flash,size,chipOf('arduino')).split('\n');assert.ok(rows.some(r=>/^0005 {2}9A25 {6}\s*sbi DDRB, 5$/.test(r)));assert.ok(rows.includes('L_0009:'));assert.doesNotMatch(rows.join(),/__vector/);
});
test('un borrador es de su circuito y del programa sobre el que se escribió (issue 98)',()=>{
 const f=page('arduino'),source=()=>f.get('firmware-source').value,swap=firmware=>{f.p.components[0]={...f.p.components[0],firmware,language:'c'};};f.choose('c');f.write('int main(void){return 3;}');f.editor.program();
 // Another copy of the project, with the same identifiers and a program of its own.
 swap('int main(void){return 9;}');f.editor.open();assert.match(source(),/return 9/);f.editor.program();assert.match(f.p.components[0].firmware,/return 9/);
 // What was written and not loaded stays with its program: it does not hide another one, and it comes back with its own.
 f.write('int main(void){return 10;}');f.editor.open();assert.match(source(),/return 10/);assert.match(f.says(),/sin programar/);swap('int main(void){return 11;}');f.editor.open();assert.match(source(),/return 11/);assert.doesNotMatch(f.says(),/sin programar/);swap('int main(void){return 9;}');f.editor.open();assert.match(source(),/return 10/);
 // With the same program too, when it is another of the circuits that were opened.
 let place=1;f.editor.place=()=>place;f.editor.open();f.write('int main(void){return 12;}');place=2;f.editor.open();assert.match(source(),/return 9/);place=1;f.editor.open();assert.match(source(),/return 12/);
 f.editor.program();assert.equal([...f.editor.drafts.values()].some(list=>[...list.values()].some(t=>/return 12/.test(t))),false,'programado, ya no es un borrador');
});
