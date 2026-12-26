// The programs that are written for the chip itself: in assembler, or already compiled into a .hex file.
import {boardChips,chipOf} from './chips.mjs';
import {assemble} from './assembler.mjs';
import {readHex} from './hex.mjs';
import {machineFor} from './runner.mjs';

/** The ways of writing the program of a board: how each one is called and what its files are. */
export const languages={arduino:{name:'Arduino (C++)',file:'.ino'},asm:{name:'Ensamblador AVR',file:'.asm'},hex:{name:'Compilado (.hex)',file:'.hex'}};
export const languagesOf=board=>Object.hasOwn(boardChips,board)?['arduino','asm','hex']:['arduino'];
export const LONGEST={arduino:100000,asm:200000,hex:800000};
/** A clock that a chip can have: from the slow oscillator to what its crystal allows. */
export const clockLimits=board=>Object.hasOwn(boardChips,board)?{value:boardChips[board][1],min:32768,max:20e6}:null;

function hashOf(text){let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
/** The program in the memory of its chip, ready to run beside the circuit. */
export function compileMachine(source,board,language,clock){
 const chip=chipOf(board);if(!chip||!['asm','hex'].includes(language))throw Error('Esa placa no se programa de esa manera.');
 const text=String(source),built=language==='asm'?assemble(text,board):readHex(text,chip.flash),{flash,size,lines,...more}=built;
 return machineFor(board,flash,{clock:clock||chip.clock,identity:`${language}:${board}:${hashOf(text)}:${text.length}:${clock||''}`,language,size,source:text,...more,lines,lineOf:pc=>lines?.get(pc)??0});
}
export const machineExamples={
asm:board=>{const small=board==='attiny85',mega=board==='arduinomega',micro=board==='arduinomicro',[letter,bit]=small?['B',1]:mega?['B',7]:micro?['C',7]:['B',5];return `; LED en ${small?'PB1':'D13'} (${'P'+letter+bit}), escrito para el chip mismo.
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
