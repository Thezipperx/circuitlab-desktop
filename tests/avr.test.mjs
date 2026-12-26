// A board that runs a program written for its chip: the assembler, the cycles and the pins in the circuit.
import test from 'node:test';import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';import {buildProject} from '../dist/circuit-builder.mjs';import {assemble} from '../dist/avr/assembler.mjs';import {readHex,writeHex} from '../dist/avr/hex.mjs';
function edges(source,{language='asm',duration=1e-3,steps=1000}={}){
 const {project}=buildProject({name:'Chip',parts:[{type:'dc',ref:'V1',value:5,pins:['5V','GND']},{type:'arduino',ref:'U1',pins:{'5V':'5V',GND:'GND',D9:'P'}},{type:'resistor',ref:'R1',value:1000,pins:['P','GND']}]}),u=project.components.find(c=>c.ref==='U1'),r1=project.components.find(c=>c.ref==='R1').id;Object.assign(u,{language,firmware:source});
 const r=simulate(project,{mode:'transient',duration,steps,semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'zero',captureEvents:true}),out=[];let last=false;for(const f of r.series){const high=f.readings[r1].voltage>2.5;if(high!==last)out.push(f.time);last=high;}return out;
}
const PWM=`#include <avr/io.h>\n.global main\nmain:\n sbi _SFR_IO_ADDR(DDRB), 1\n ldi r16, (1<<COM1A1)|(1<<WGM10)\n sts TCCR1A, r16\n ldi r16, 64\n sts OCR1AL, r16\n ldi r16, (1<<WGM12)|(1<<CS10)\n sts TCCR1B, r16\n1: rjmp 1b\n`;
test('un PWM del temporizador 1 sale al circuito con el período y el ancho de la hoja de datos',()=>{const e=edges(PWM);assert.ok(Math.abs(e[12]-e[10]-16e-6)<2e-9);assert.ok(Math.abs(e[11]-e[10]-65*62.5e-9)<2e-9);});
test('lo ensamblado se guarda como .hex y corre igual',()=>{const {flash,size}=assemble(PWM,'arduino'),text=writeHex(flash,size);assert.equal(readHex(text).size,size);assert.deepEqual(edges(text,{language:'hex',duration:1e-4,steps:100}),edges(PWM,{duration:1e-4,steps:100}));});
test('un error de ensamblador dice en qué línea está',()=>{assert.throws(()=>assemble('nop\n ldi r3, 5\n','arduino'),/r16 a r31.*línea 2/);assert.throws(()=>assemble('jmp 0\n','attiny85'),/no tiene JMP/);});
