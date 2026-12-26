// The programs that are written for the chip itself: in C with its registers, in assembler, or already compiled into a .hex.
import {chipOf} from './chips.mjs';
import {Machine} from './core.mjs';
import {Units} from './units.mjs';
import {assemble} from './assembler.mjs';
import {readHex} from './hex.mjs';
import {programFor} from '../chip-runner.mjs';
import {compileForAvr} from './c.mjs';

/** Joins what is in the memory of the program with its chip. */
export function machineFor(board,flash,{clock,...more}={}){
 const own=chipOf(board);if(!own)throw Error('Esa placa no tiene un microcontrolador AVR.');const chip=clock?{...own,clock}:own;return programFor(board,new Machine(chip,flash,new Units(chip)),more);
}
export function hashOf(text){let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
/** The program in the memory of its chip, ready to run beside the circuit. */
export function compileMachine(source,board,language,{clock,libraries=[]}={}){
 const chip=chipOf(board);if(!chip||!['c','asm','hex'].includes(language))throw Error('Esa placa no se programa de esa manera.');
 const text=String(source),identity=`${language}:${board}:${hashOf(text+libraries.map(l=>l.name+l.source).join())}:${text.length}:${clock||''}`;
 if(language==='c'){const {machine,program,used,room}=compileForAvr(text,board,{clock,libraries});return programFor(board,machine,{identity,language,source:text,ram:used,room,warnings:program.warnings,lineOf:pc=>machine.lineOf(pc)});}
 const built=language==='asm'?assemble(text,board,{clock}):readHex(text,chip.flash),{flash,size,lines,...more}=built;
 return machineFor(board,flash,{clock:clock||chip.clock,identity,language,size,source:text,...more,lines,lineOf:pc=>lines?.get(pc)??0});
}
const ledOf=board=>({attiny85:['B',1],arduinomega:['B',7],arduinomicro:['C',7]}[board]||['B',5]);
export const machineExamples={
c:board=>{const [letter,bit]=ledOf(board),pin=board==='attiny85'?'PB1':'D13';return `// LED en ${pin} (P${letter}${bit}), con los registros del chip.
#include <avr/io.h>
#include <util/delay.h>

#define LED P${letter}${bit}

int main(void)
{
    DDR${letter} |= (1 << LED);          // el pin es una salida

    while (1) {
        PORT${letter} ^= (1 << LED);     // cambia el pin
        _delay_ms(500);
    }
}
`;},
asm:board=>{const small=board==='attiny85',[letter,bit]=ledOf(board);return `; LED en ${small?'PB1':'D13'} (${'P'+letter+bit}), escrito para el chip mismo.
; Cada vuelta espera medio segundo contando ciclos.
.equ LED = ${bit}

.org 0
    rjmp inicio

inicio:
    ldi  r16, low(RAMEND)      ; la pila, al final de la memoria
    out  SPL, r16
    ldi  r16, high(RAMEND)
    out  SPH, r16
    sbi  DDR${letter}, LED            ; el pin es una salida

bucle:
    sbi  PIN${letter}, LED            ; escribir un 1 en PIN cambia la salida
    rcall espera
    rjmp bucle

; ${small?'800 000':'1 600 000'} vueltas de 5 ciclos son 0,5 s a ${small?8:16} MHz.
.equ VUELTAS = ${small?800000:1600000}
espera:
    ldi  r18, byte1(VUELTAS)
    ldi  r24, byte2(VUELTAS)
    ldi  r25, byte3(VUELTAS)
otra:
    subi r18, 1
    sbci r24, 0
    sbci r25, 0
    brne otra
    ret
`;},
};
