// Sketches that use the registers of their chip: Arduino goes through the same timers, converter and ports that they change.
import test from 'node:test';import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';import {buildProject} from '../dist/circuit-builder.mjs';import {compileProgram} from '../dist/firmware-languages.mjs';import {compileSketch} from '../dist/sketch-compiler.mjs';
function alone(source,time=.1,{type='arduino',...more}={}){const p=compileProgram({type,firmware:source,...more}),{units}=p,s=p.machine.start({watch:units.ports.map(()=>0)}),end=time*units.chip.clock;while(s.cycle<end&&!s.error){p.machine.run(s,Math.min(end,s.cycle+4e5));if(s.need!==null){const c=units.channel(s.need);units.sampled(s,c.pin?1+c.pin[1]*.5:c.volts??0,5);units.schedule(s);}}return {s,text:s.text.replaceAll('\r','').trim()};}
const says=(source,text,...more)=>{const q=alone(source,...more);assert.equal(q.s.error,null);assert.equal(q.text,text);};
const R=(ref,...pins)=>({type:'resistor',ref,value:1e4,pins});
function circuit(pins,parts,source,{duration=.02,steps=200,type='arduino'}={}){
 const {project}=buildProject({name:'Registros',parts:[{type:'dc',ref:'V1',value:type==='esp32'?3.3:5,pins:['VCC','GND']},{type,ref:'U1',pins:{[type==='esp32'?'3V3':type==='attiny85'?'VCC':'5V']:'VCC',GND:'GND',...pins}},...parts]}),u=project.components.find(c=>c.ref==='U1');u.firmware=source;const r=simulate(project,{mode:'transient',duration,steps,semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'zero',captureEvents:true}),half=type==='esp32'?1.65:2.5;
 return {r,text:r.readings[u.id].meta.serialOutput.replaceAll('\r','').trim(),meta:r.readings[u.id].meta,gaps(ref){const id=project.components.find(c=>c.ref===ref).id,e=[];let last=null;for(const f of r.series){const h=f.readings[id].voltage>half;if(last!==null&&h!==last)e.push(f.time*1e6);last=h;}return e.slice(1).map((x,i)=>x-e[i]);}};
}
const near=(list,wanted,e)=>{assert.ok(list.length>=wanted.length,`${list.length} flancos`);wanted.forEach((w,i)=>assert.ok(Math.abs(list[i]-w)<=e,`${list.slice(0,wanted.length).map(x=>x.toFixed(2))}`));};
test('Arduino y los registros ven el mismo chip',()=>{
 says('void setup(){Serial.begin(115200);analogWrite(9,64);analogWrite(6,200);Serial.println(TCCR1A,BIN);Serial.println(OCR1A);TCCR1B=TCCR1B&0b11111000|0x01;Serial.println(TCCR1B);digitalWrite(9,HIGH);Serial.println(TCCR1A);pinMode(13,OUTPUT);digitalWrite(13,HIGH);Serial.println(PORTB&DDRB,BIN);PORTB&=~_BV(PB5);Serial.println(digitalRead(13));}void loop(){}','10000001\n64\n1\n1\n100010\n0');
 // Another prescaler in the timer 0 changes the pace of millis(), and another one in the converter, what it takes.
 says('void setup(){Serial.begin(115200);unsigned long a=micros();delay(10);Serial.println(micros()-a);TCCR0B=(TCCR0B&0xF8)|2;}void loop(){Serial.println(millis()/100);delay(100);}','10000\n0\n1\n2\n3',.052);
 const {text}=alone('void setup(){Serial.begin(115200);analogRead(A0);unsigned long t=micros();int v=analogRead(A1);t=micros()-t;Serial.print(v);Serial.print(" ");Serial.print(t);ADCSRA=(ADCSRA&0xF8)|4;t=micros();analogRead(A1);t=micros()-t;Serial.print(" ");Serial.println(t);}void loop(){}'),[v,slow,fast]=text.split(' ').map(Number);assert.equal(v,307);assert.ok(slow>=104&&slow<=124&&fast>=13&&fast<=32,text);
 assert.equal(compileSketch('int PORTB=3;void setup(){PORTB++;}void loop(){}','arduino').onChip,undefined);
});
test('ISR, espera por una bandera, sueño y perro guardián',()=>{
 says('volatile unsigned int n;ISR(TIMER1_COMPA_vect){n++;}void setup(){Serial.begin(115200);cli();TCCR1A=0;TCCR1B=(1<<WGM12)|(1<<CS10);TCNT1=0;OCR1A=15999;TIMSK1|=(1<<OCIE1A);sei();}void loop(){delay(20);noInterrupts();unsigned int c=n;interrupts();if(c)Serial.println(c);while(1);}','21',.05); // the match that was waiting since Arduino started the timer counts too
 says('unsigned long t[5];void setup(){Serial.begin(115200);TCCR1A=0;TCCR1B=1;TCNT1=0;}void loop(){for(int i=0;i<5;i++){while(!(TIFR1&(1<<TOV1)));TIFR1=1<<TOV1;t[i]=micros();}for(int i=1;i<5;i++){Serial.print(t[i]-t[i-1]);Serial.print(" ");}while(1);}','4096 4096 4096 4096',.05);
 says('#include <avr/sleep.h>\nvolatile int n;ISR(WDT_vect){n++;}void setup(){Serial.begin(115200);WDTCSR=(1<<WDCE)|(1<<WDE);WDTCSR=(1<<WDIE)|(1<<WDP0);set_sleep_mode(SLEEP_MODE_PWR_DOWN);}void loop(){Serial.print(n);Serial.flush();sleep_mode();}','0123',.12);
 const wrong=alone('void setup(){TIMSK1=1;TCCR1B=1;}void loop(){}');assert.match(wrong.s.error,/TIMER1_OVF.*ISR\(TIMER1_OVF_vect\)/);
 for(const [source,what]of [['ISR(TIMER9_OVF_vect){}void setup(){}void loop(){}',/no tiene la interrupción/],['void f(int &x){}void setup(){f(PORTB);}void loop(){}',/es un registro/],['void setup(){DDRZ=1;}void loop(){}',null]]){if(what)assert.throws(()=>compileProgram({type:'arduino',firmware:source}),what);}
});
test('PWM, tonos, servos e interrupciones salen de los temporizadores del chip',()=>{
 const p=circuit({D9:'A',D5:'B'},[R('RA','A','GND'),R('RB','B','GND')],'void setup(){GPIOR0=1;analogWrite(9,64);analogWrite(5,64);}void loop(){}',{duration:.012});near(p.gaps('RA'),[512,1528,512,1528],.01);near(p.gaps('RB'),[260,764,260,764],.01);
 near(circuit({D8:'A'},[R('RA','A','GND')],'void setup(){GPIOR0=1;tone(8,1000);}void loop(){}',{duration:.006}).gaps('RA').slice(1),[500,500,500],.5);near(circuit({D9:'A'},[R('RA','A','GND')],'#include <Servo.h>\nServo s;void setup(){GPIOR0=1;s.attach(9);s.write(90);}void loop(){}',{duration:.045}).gaps('RA'),[1472,18528,1472],8);
 const q=circuit({D2:'S',D8:'A'},[{type:'pulse',ref:'V2',value:5,frequency:1000,duty:.5,pins:['S','GND']},R('RA','A','GND')],'volatile int n;void f(){PORTB^=1;n++;}void setup(){Serial.begin(115200);pinMode(8,OUTPUT);attachInterrupt(digitalPinToInterrupt(2),f,RISING);}void loop(){delay(10);Serial.println(n);while(1);}',{duration:.012});near(q.gaps('RA'),[1000,1000,1000,1000,1000],1);assert.match(q.text,/^(9|10)$/);
 near(circuit({PB1:'A'},[R('RA','A','GND')],'ISR(TIMER1_COMPA_vect){PORTB^=2;}void setup(){DDRB|=2;TCCR1=(1<<CTC1)|(1<<CS12);OCR1A=99;OCR1C=99;TIMSK|=1<<OCIE1A;}void loop(){}',{type:'attiny85',duration:.002}).gaps('RA'),[100,100,100],.5);
});
test('los puertos y las bibliotecas funcionan junto con los registros',()=>{
 assert.equal(circuit({'D0/RX':'X','D1/TX':'X'},[R('RA','X','GND')],'void setup(){GPIOR0=1;Serial.begin(9600);Serial.print("eco");}void loop(){static int n;if(Serial.available()){int c=Serial.read();if(n++<3)Serial.write(c-32);}}').text,'ecoECO');
 assert.equal(circuit({D10:'X',D11:'X'},[R('RA','X','GND')],'#include <SoftwareSerial.h>\nSoftwareSerial s(10,11);void setup(){GPIOR0=1;Serial.begin(115200);s.begin(9600);s.print("ok!");}void loop(){while(s.available())Serial.write(s.read());}').text,'ok!');
 assert.equal(circuit({'A4/SDA':'SDA','A5/SCL':'SCL'},[{type:'resistor',value:4700,pins:['SDA','VCC']},{type:'resistor',value:4700,pins:['SCL','VCC']},{type:'i2ctemp',pins:{SDA:'SDA',SCL:'SCL',GND:'GND',VCC:'VCC',A0:'GND',A1:'GND',A2:'GND'}}],'#include <Wire.h>\nvoid setup(){GPIOR0=1;Serial.begin(115200);Wire.begin();Wire.beginTransmission(0x48);Wire.write(0);Serial.print(Wire.endTransmission());Wire.requestFrom(0x48,2);Serial.print(" ");Serial.println(Wire.read());}void loop(){}').text,'0 25');
 says('#include <EEPROM.h>\nvoid setup(){Serial.begin(115200);EEPROM.write(5,77);EEAR=5;EECR|=_BV(EERE);Serial.println(EEDR);}void loop(){}','77');
});
test('un ESP32 mueve sus pines por registros',()=>{
 const q=circuit({IO4:'A',IO5:'S'},[R('RA','A','GND'),{type:'pulse',ref:'V2',value:3.3,frequency:1000,duty:.5,pins:['S','GND']}],'void setup(){pinMode(4,OUTPUT);pinMode(5,INPUT);Serial.begin(115200);for(int i=0;i<3;i++){GPIO.out_w1ts=(1<<4);REG_WRITE(GPIO_OUT_W1TC_REG,BIT(4));}GPIO.enable1_w1ts.val=2;GPIO.out1_w1ts.val=2;Serial.println((GPIO.out1.val>>1)&1);delayMicroseconds(5);}void loop(){if((GPIO.in>>5)&1)GPIO.out_w1ts=BIT4;else GPIO.out_w1tc=BIT4;}',{type:'esp32',duration:.004});assert.equal(q.text,'1');near(q.gaps('RA').slice(1,4),[.1,.1,.1],.002);near(q.gaps('RA').slice(-2),[500,500],1);
 assert.throws(()=>{const {meta}=circuit({},[],'void setup(){REG_WRITE(0x3ff5f000,1);}void loop(){}',{type:'esp32',duration:.001});if(meta.runtimeError)throw Error(meta.runtimeError);},/no se simula/);
});

// ---- One by one, what a sketch with registers did not do like the library of Arduino ----
const lines=q=>q.text.split('\n'),pwm=(body,more={})=>circuit({D9:'P'},[R('R1','P','GND')],`void setup(){${body}}void loop(){}`,{duration:.012,steps:600,...more});
test('lo que se imprime sale entero aunque estén llegando datos (issue 120)',()=>{
 const {project}=buildProject({name:'Serie',parts:[{type:'dc',ref:'V1',value:5,pins:['VCC','GND']},{type:'arduino',ref:'U1',pins:{'5V':'VCC',GND:'GND'}}]}),u=project.components.find(c=>c.ref==='U1');u.firmware='void setup(){Serial.begin(115200);GPIOR0=1;Serial.println("1234567890");Serial.println("fin");}void loop(){}';
 for(const serialInput of ['xx','x','']){u.serialInput=serialInput;const r=simulate(project,{mode:'transient',duration:.03,steps:300,semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'zero'});assert.equal(r.readings[u.id].meta.serialOutput.replaceAll('\r','').trim(),'1234567890\nfin',`con «${serialInput}»`);}
});
test('Serial.flush termina con las interrupciones cortadas (issue 121)',()=>says('void setup(){Serial.begin(115200);GPIOR0=1;noInterrupts();Serial.println("1234567890");Serial.flush();interrupts();Serial.println("fin");}void loop(){}','1234567890\nfin'));
test('cada chip tiene sus referencias del conversor (issue 122)',()=>{
 const q=circuit({A0:'S'},[{type:'dc',ref:'V2',value:1,pins:['S','GND']}],'void setup(){Serial.begin(115200);analogReference(INTERNAL1V1);Serial.println(analogRead(A0));Serial.println(ADMUX,HEX);analogReference(INTERNAL2V56);Serial.println(analogRead(A0));Serial.println(ADMUX,HEX);}void loop(){}',{type:'arduinomega'}),[a,b,c,d]=lines(q);near([+a,+c],[930,400],4);assert.deepEqual([b,d],['80','C0']);
});
test('la EEPROM tarda lo suyo, y micros() lo sabe (issues 123 y 124)',()=>{
 const run=body=>lines(circuit({},[],`#include <EEPROM.h>\nvoid setup(){Serial.begin(115200);TCCR1A=0;TCCR1B=2;TCNT1=0;unsigned long t=micros();for(int i=0;i<5;i++)${body};unsigned int ticks=TCNT1;unsigned long dt=micros()-t;Serial.println(ticks/2);Serial.println(dt);}void loop(){}`,{duration:.04,steps:400})).map(Number);
 // Each write waits for the one before it: five of them are four waits of 3.4 ms.
 const [a,b]=run('EEPROM.write(0,i)');near([a],[13600],250);near([a],[b],60);assert.ok(run('EEPROM.update(0,i)')[0]>13300);assert.ok(run('EEPROM.update(0,255)')[0]<100,'lo que ya está no se escribe');
});
test('analogReadResolution vale con registros (issue 125)',()=>{for(const more of ['GPIOR0=1;',''])near([Number(circuit({A0:'S'},[{type:'dc',ref:'V2',value:2.5,pins:['S','GND']}],`void setup(){Serial.begin(115200);${more}analogReadResolution(8);Serial.println(analogRead(A0));}void loop(){}`).text)],[128],1);});
test('avr/power.h apaga y prende cada módulo en su registro (issue 126)',()=>{
 says('#include <avr/power.h>\nvoid setup(){Serial.begin(115200);power_adc_disable();Serial.println(PRR,BIN);power_adc_enable();Serial.println(PRR,BIN);power_timer1_disable();power_spi_disable();Serial.println(PRR,HEX);}void loop(){}','1\n0\nC');
 says('#include <avr/power.h>\nvoid setup(){Serial.begin(115200);power_usart1_disable();power_timer3_disable();Serial.print(PRR0,HEX);Serial.print(" ");Serial.println(PRR1,HEX);}void loop(){}','0 9',.1,{type:'arduinomega'});
});
test('analogWriteResolution vale con registros, y analogWriteFreq se avisa (issue 127)',()=>{
 for(const more of ['GPIOR0=1;','']){const [on,off]=pwm(more+'analogWriteResolution(10);analogWrite(9,512);').gaps('R1').slice(2);assert.ok(Math.abs(Math.min(on,off)/(on+off)-.5)<.02,`${on} y ${off}`);}
 const q=pwm('GPIOR0=1;analogWriteFreq(1000);analogWrite(9,128);');assert.match(q.r.warnings.join('\n'),/analogWriteFreq/);
});
test('digitalToggle saca el pin del PWM, como digitalWrite (issue 128)',()=>{
 for(const more of ['GPIOR0=1;','']){const {project}=buildProject({name:'PWM',parts:[{type:'dc',ref:'V1',value:5,pins:['VCC','GND']},{type:'arduino',ref:'U1',pins:{'5V':'VCC',GND:'GND',D9:'P'}},R('R1','P','GND')]}),id=ref=>project.components.find(c=>c.ref===ref).id;project.components.find(c=>c.ref==='U1').firmware=`void setup(){${more}analogWrite(9,128);digitalToggle(9);}void loop(){}`;
  const r=simulate(project,{mode:'transient',duration:.012,steps:600,semiconductors:'physical',integration:'gear2',timestep:'adaptive',initialConditions:'zero',captureEvents:true}),level=r.series.at(-1).readings[id('R1')].voltage;assert.ok(level>4.5,`${more} ${level}`);assert.ok(r.series.filter(s=>s.time>.002).every(s=>s.readings[id('R1')].voltage>4.5),'queda quieto');}
});
