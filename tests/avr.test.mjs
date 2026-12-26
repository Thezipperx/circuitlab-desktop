// A board that runs a program written for its chip: the assembler, the cycles and the pins in the circuit.
import test from 'node:test';import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';import {buildProject} from '../dist/circuit-builder.mjs';import {assemble} from '../dist/avr/assembler.mjs';import {readHex,writeHex} from '../dist/avr/hex.mjs';import {compileForAvr} from '../dist/avr/c.mjs';
function edges(source,{language='asm',duration=1e-3,steps=1000}={}){
 const {project}=buildProject({name:'Chip',parts:[{type:'dc',ref:'V1',value:5,pins:['5V','GND']},{type:'arduino',ref:'U1',pins:{'5V':'5V',GND:'GND',D9:'P'}},{type:'resistor',ref:'R1',value:1000,pins:['P','GND']}]}),u=project.components.find(c=>c.ref==='U1'),r1=project.components.find(c=>c.ref==='R1').id;Object.assign(u,{language,firmware:source});
 const r=simulate(project,{mode:'transient',duration,steps,semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'zero',captureEvents:true}),out=[];let last=false;for(const f of r.series){const high=f.readings[r1].voltage>2.5;if(high!==last)out.push(f.time);last=high;}return out;
}
const PWM=`#include <avr/io.h>\n.global main\nmain:\n sbi _SFR_IO_ADDR(DDRB), 1\n ldi r16, (1<<COM1A1)|(1<<WGM10)\n sts TCCR1A, r16\n ldi r16, 64\n sts OCR1AL, r16\n ldi r16, (1<<WGM12)|(1<<CS10)\n sts TCCR1B, r16\n1: rjmp 1b\n`;
test('un PWM del temporizador 1 sale al circuito con el período y el ancho de la hoja de datos',()=>{const e=edges(PWM);assert.ok(Math.abs(e[12]-e[10]-16e-6)<2e-9);assert.ok(Math.abs(e[11]-e[10]-65*62.5e-9)<2e-9);});
test('lo ensamblado se guarda como .hex y corre igual',()=>{const {flash,size}=assemble(PWM,'arduino'),text=writeHex(flash,size);assert.equal(readHex(text).size,size);assert.deepEqual(edges(text,{language:'hex',duration:1e-4,steps:100}),edges(PWM,{duration:1e-4,steps:100}));});
test('un error de ensamblador dice en qué línea está',()=>{assert.throws(()=>assemble('nop\n ldi r3, 5\n','arduino'),/r16 a r31.*línea 2/);assert.throws(()=>assemble('jmp 0\n','attiny85'),/no tiene JMP/);});

// ---- C with the registers of the chip ----
const put='static int put(char c,FILE*f){loop_until_bit_is_set(UCSR0A,UDRE0);UDR0=c;return 0;}static FILE out=FDEV_SETUP_STREAM(put,0,_FDEV_SETUP_WRITE);\n';
function boardC(type,pins,parts,source,{duration,steps,events=true,...more}){
 const {project}=buildProject({name:'C',parts:[{type:'dc',ref:'V1',value:5,pins:['VCC','GND']},{type,ref:'U1',pins},...parts]}),u=project.components.find(c=>c.ref==='U1');Object.assign(u,{language:'c',firmware:source},more);
 const r=simulate(project,{mode:'transient',duration,steps,semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'zero',captureEvents:events}),id=ref=>project.components.find(c=>c.ref===ref).id;
 return {r,meta:r.readings[u.id].meta,edges(ref){const out=[];let last=null;for(const f of r.series){const h=f.readings[id(ref)].voltage>2.5;if(last!==null&&h!==last)out.push(f.time);last=h;}return out;}};
}
const uno={'5V':'VCC',GND:'GND'},load=(ref,node)=>({type:'resistor',ref,value:1000,pins:[node,'GND']});
test('C: temporizador, interrupción y espera dentro de un circuito',()=>{
 const q=boardC('arduino',{...uno,D9:'A',D8:'B',D2:'S'},[load('RA','A'),load('RB','B'),{type:'pulse',ref:'V2',value:5,frequency:1000,duty:.5,pins:['S','GND']}],`#include <avr/io.h>
#include <avr/interrupt.h>
#include <util/delay.h>
#include <stdio.h>
${put}volatile uint8_t n;ISR(INT0_vect){PORTB^=_BV(0);n++;}
int main(void){DDRB=_BV(1)|_BV(0);TCCR1A=_BV(COM1A1)|_BV(WGM10);OCR1A=64;TCCR1B=_BV(WGM12)|_BV(CS10);EICRA=_BV(ISC01)|_BV(ISC00);EIMSK=_BV(INT0);UBRR0=8;UCSR0B=_BV(TXEN0);stdout=&out;sei();_delay_ms(5);printf("n%d %d\\n",n,TCNT1H);for(;;);}`,{duration:.006,steps:600}),a=q.edges('RA'),b=q.edges('RB');
 assert.match(q.meta.serialOutput,/^n[45] 0/);assert.ok(Math.abs(a[12]-a[10]-16e-6)<2e-8);assert.ok([a[11]-a[10],a[12]-a[11]].some(w=>Math.abs(w-65/16e6)<2e-8));for(let i=1;i<b.length;i++)assert.ok(Math.abs(b[i]-b[i-1]-1e-3)<1e-6,b.join(" "));
});
test('C: la memoria del programa, la EEPROM y el reloj de la placa',()=>{
 const source=`#include <avr/io.h>
#include <avr/pgmspace.h>
#include <avr/eeprom.h>
#include <util/delay.h>
#include <stdio.h>
#include <util/setbaud.h>
${put}static const char m[] PROGMEM="flash";uint8_t EEMEM g=7;uint16_t EEMEM h;
int main(void){UBRR0=UBRR_VALUE;UCSR0A=USE_2X?_BV(U2X0):0;UCSR0B=_BV(TXEN0);stdout=&out;uint8_t v=eeprom_read_byte(&g);eeprom_update_byte(&g,v+1);eeprom_write_word(&h,1000+v);printf_P(PSTR("%S %d %u %c %d\\n"),m,v,eeprom_read_word(&h),pgm_read_byte(m+1),(int)UBRR0);for(;;);}`.replace('#include <util/setbaud.h>','#define BAUD 9600\n#include <util/setbaud.h>');
 assert.match(boardC('arduino',uno,[],source,{duration:.05,steps:20,events:false}).meta.serialOutput,/^flash 7 1007 l 103/);assert.match(boardC('arduino',uno,[],source,{duration:.05,steps:20,events:false,clock:8e6}).meta.serialOutput,/^flash 7 1007 l 51/);
 const missing=boardC('arduino',uno,[],'#include <avr/io.h>\n#include <avr/interrupt.h>\nint main(void){TCCR0B=1;TIMSK0=1;sei();for(;;);}',{duration:.001,steps:10,events:false});assert.match(missing.meta.runtimeError,/TIMER0_OVF.*ISR\(TIMER0_OVF_vect\)/);
});
test('C: los tiempos que se calculan se parecen a los de avr-gcc -Os',()=>{
 // Cycles that each part took compiled by avr-gcc 7.3, between two pulses in PC0.
 const cases=[['for(uint8_t i=0;i<100;i++)PORTB^=_BV(5);',603],['for(volatile uint16_t i=0;i<1000;i++);',21014],['for(int i=0;i<31;i++)for(int j=0;j<31-i;j++)if(d[j]>d[j+1]){int t=d[j];d[j]=d[j+1];d[j+1]=t;}',12364],['{long s=0;for(int i=1;i<100;i++)s+=100000L/i;vl=s;}',62264],['{float s=0;for(int i=1;i<50;i++)s+=1.0f/i;vf=s;}',31911],['{float s=1;for(int i=1;i<50;i++)s=s*1.01f+0.5f;vf=s;}',13046],['{uint32_t x=1;for(uint8_t i=0;i<100;i++){x^=x<<13;x^=x>>17;x^=x<<5;}vl=x;}',26614]];
 const {machine}=compileForAvr('#include <avr/io.h>\nvolatile long vl;volatile float vf;int d[32];int main(void){DDRC=1;for(int i=0;i<32;i++)d[i]=i*37%19;'+cases.map(([c])=>'PINC=1;'+c).join('\n')+'PINC=1;for(;;);}','arduino',{}),{units}=machine,port=units.ports.indexOf('C'),s=machine.start({watch:units.ports.map((_,p)=>p===port?1:0)}),marks=[];while(s.cycle<1e6&&!s.error){machine.run(s,1e6);if(s.stop)marks.push(s.edge??s.cycle);}
 const list=marks.slice(-cases.length-1);cases.forEach(([code,real],i)=>{const ours=list[i+1]-list[i];assert.ok(ours/real>.5&&ours/real<2,`${code}: ${ours} y son ${real}`);});
});
test('C: captura, reloj externo y cambios de pin, cada uno en su ciclo',()=>{
 const said=(pin,body,more={})=>boardC('arduino',{...uno,[pin]:'S'},[{type:'pulse',ref:'V2',value:5,frequency:1000,duty:more.duty||.5,pins:['S','GND']}],`#include <avr/io.h>
#include <avr/interrupt.h>
#include <util/delay.h>
#include <stdio.h>
${put}${body.replace('INI','UBRR0=0;UCSR0A=2;UCSR0B=8;stdout=&out')}`,{duration:.0125,steps:250,events:false}).meta.serialOutput.trim();
 assert.equal(said('D8','int main(void){INI;TCCR1B=_BV(ICES1)|_BV(CS10);uint16_t v[8];for(uint8_t i=0;i<8;i++){TIFR1=_BV(ICF1);while(!(TIFR1&_BV(ICF1)));v[i]=ICR1;}for(uint8_t i=1;i<8;i++)printf("%u ",v[i]-v[i-1]);for(;;);}'),Array(7).fill(16000).join(' '));
 const widths=said('D8','volatile uint16_t v[8];volatile uint8_t n;ISR(TIMER1_CAPT_vect){if(n<8)v[n++]=ICR1;TCCR1B^=_BV(ICES1);}int main(void){INI;TCCR1B=_BV(ICES1)|_BV(CS10);TIMSK1=_BV(ICIE1);sei();while(n<8);for(uint8_t i=1;i<8;i++)printf("%u ",v[i]-v[i-1]);for(;;);}',{duty:.3}).split(' ').map(Number);widths.forEach((w,i)=>assert.ok(Math.abs(w-(i%2?11200:4800))<=1,widths.join(' ')));
 assert.equal(said('D5','int main(void){INI;TCCR1B=7;_delay_ms(10.2);printf("%u",TCNT1);for(;;);}'),'10');assert.equal(said('D7','volatile uint8_t n;ISR(PCINT2_vect){n++;}int main(void){INI;PCICR=4;PCMSK2=128;sei();_delay_ms(10.2);printf("%u",n);for(;;);}'),'20');
});
