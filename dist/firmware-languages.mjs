// The languages in which the program of a board can be written, and who turns each one into something that runs. A board that
// says nothing has a sketch of Arduino; the others are for the chip itself.
import {boardSpecs,defaultSketches} from './mcu-board.mjs';
import {boardChips,chipOf} from './avr/chips.mjs';
import {SketchChip} from './avr/sketch.mjs';
import {compileSketch} from './sketch-compiler.mjs';
import {compileMachine,hashOf,machineExamples} from './avr/program.mjs';
import {compileForEsp,espExample} from './esp/c.mjs';
import {espChips} from './esp/units.mjs';
import {compileForPico,picoExample} from './pico/c.mjs';
import {picoChips} from './pico/units.mjs';
import {programFor} from './chip-runner.mjs';
import {isHex,readHex} from './avr/hex.mjs';
import {assemble} from './avr/assembler.mjs';

const isAvr=type=>Object.hasOwn(boardChips,type),isEsp=type=>Object.hasOwn(espChips,type),isPico=type=>Object.hasOwn(picoChips,type);
export const languages={
 arduino:{name:()=>'Arduino (C++)',file:'.ino',longest:100000},
 c:{name:type=>isAvr(type)?'C con registros (avr-libc)':isPico(type)?'C con el SDK de la Pico':'C con ESP-IDF',file:'.c',longest:200000},
 asm:{name:()=>'Ensamblador AVR',file:'.asm',longest:200000},
 hex:{name:()=>'Compilado (.hex)',file:'.hex',longest:800000},
};
/** Which of them a board takes, the one of Arduino first. */
export const languagesOf=type=>!Object.hasOwn(boardSpecs,type)?[]:isAvr(type)?['arduino','c','asm','hex']:isEsp(type)||isPico(type)?['arduino','c']:['arduino'];
export const languageOf=c=>languagesOf(c.type).includes(c.language)?c.language:'arduino';
/** The language of a program that comes from a file, by its name and by what it says: a sketch may be kept as a .c. */
export function languageOfFile(name,text){
 const end=(/\.\w+$/.exec(name)?.[0]||'').toLowerCase();if(/^\.(hex|ihx|ihex)$/.test(end)||isHex(text))return 'hex';if(/^\.(asm|s)$/.test(end))return 'asm';
  // What comments and texts say is no code. A program with its own main() is C, whatever its functions are called.
 const code=String(text).replace(/\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g,' ');
 return end==='.c'&&!(/\bvoid\s+setup\s*\(/.test(code)&&/\bvoid\s+loop\s*\(/.test(code)&&!/\bmain\s*\(/.test(code))?'c':'arduino';
}
/** The memory of a chip as a program in assembler or a compiled one leaves it: {flash, size}. */
export const imageOf=(type,language,source,clock)=>language==='asm'?assemble(source,type,{clock}):readHex(source,chipOf(type).flash);
/** The clock of the chip of a board, for the programs that count its cycles. */
export const clockOf=c=>isAvr(c.type)?c.clock||boardChips[c.type][1]:null;
/** What a board runs while nobody has written another thing. */
export const firstProgram=(type,language='arduino')=>language==='arduino'?defaultSketches[type]:isPico(type)?language==='c'?picoExample():'':isEsp(type)?language==='c'?espExample(type,boardSpecs[type].ledPin):'':machineExamples[language]?.(type)??'';
/** Turns the program of a board into what runs. It tells, with its line, what is wrong with it. */
export function compileProgram(c){
 const language=languageOf(c),source=c.firmware??firstProgram(c.type,language);if(language==='arduino'){
  const sketch=compileSketch(source,c.type,{libraries:c.libraries||[],clock:clockOf(c)});if(!sketch.onChip)return sketch;
  // With registers, it is the chip that runs it.
  const chip={...chipOf(c.type),clock:clockOf(c)};return programFor(c.type,new SketchChip(chip,sketch),{...sketch,identity:`chip:${chip.clock}:${sketch.identity}`,language});
 }
 if(source.length>languages[language].longest)throw Error('Programa inválido: máximo '+languages[language].longest+' caracteres.');
 const libraries=c.libraries||[];if(!isEsp(c.type)&&!isPico(c.type))return compileMachine(source,c.type,language,{clock:c.clock,libraries});
 const {machine,program,used,room}=isPico(c.type)?compileForPico(source,c.type,{libraries}):compileForEsp(source,c.type,{libraries,led:boardSpecs[c.type].ledPin}),text=source+libraries.map(l=>l.name+l.source).join();
 return programFor(c.type,machine,{identity:`c:${c.type}:${hashOf(text)}:${text.length}`,language,source,ram:used,room,warnings:program.warnings,lineOf:pc=>machine.lineOf(pc)});
}
