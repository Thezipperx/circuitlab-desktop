// What a review of 0.37.0 found, each one as it was described. The values of the boards come from their own compiler and
// chip (avr-gcc and simavr with the Arduino core), and those of the analyses, from the time domain and from ngspice.
import test from 'node:test';
import assert from 'node:assert/strict';
import {simulate} from '../dist/engine.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {validateProject} from '../dist/project.mjs';
import {acAnalysis,noiseAnalysis} from '../dist/analysis.mjs';
import {compileSketch,advanceSketch} from '../dist/sketch-runtime.mjs';
import {statistics,pulseMetrics,spectrum} from '../dist/measurements.mjs';
import {fixed,exponent,general} from '../dist/values.mjs';
import {format} from '../dist/sketch-text.mjs';
import {TimedPanel} from '../dist/timed-panel.mjs';
import {valueText,readValue} from '../dist/timed-run.mjs';
import {helpContent} from '../dist/help.mjs';
import {terminalNames} from '../dist/terminals.mjs';
import {makeComponent} from '../dist/catalog.mjs';
import {editor} from './editor-fixture.mjs';

const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<=t*Math.max(1e-30,Math.abs(b)),`${a} != ${b}`);
const mk=parts=>validateProject(JSON.parse(JSON.stringify(buildProject({name:'x',parts}).project))),of=(p,ref)=>p.components.find(c=>c.ref===ref).id;
const R=(ref,value,a,b)=>({type:'resistor',ref,value,pins:[a,b]}),settings={timestep:'adaptive',semiconductors:'physical'};
const sketch=(source,board='arduino',{time=.05,...env}={})=>{const s=advanceSketch(compileSketch(source,board),null,{time,maxInstructions:100000,...env});assert.equal(s.error,null,JSON.stringify(s.error));return s;};
const setup=(body,more='')=>`${more}\nvoid setup(){Serial.begin(115200);${body}}\nvoid loop(){delay(1000);}`,out=(body,more,board)=>sketch(setup(body,more),board).serialOutput;

// ---- What a pin reads after another one was written ----
const written=(firmware,parts,pins,type='arduino')=>{
 const uno=type==='arduino',p=mk([{type:'dc',ref:'V1',value:uno?5:3.3,pins:['VCC','GND']},{type,ref:'U1',pins:{[uno?'5V':'3V3']:'VCC',GND:'GND',...pins}},...parts]);p.components.find(c=>c.ref==='U1').firmware=firmware;
 const meta=simulate(p,{...settings,mode:'transient',duration:.012,steps:600}).series.at(-1).readings[of(p,'U1')].meta;assert.equal(meta.runtimeError??null,null);return meta.serialOutput;
};
test('un teclado de matriz se lee con la fila que se acaba de activar, sin una pausa en el medio',()=>{
 const keys=(rows,columns)=>`const byte F[2]={${rows}},C[2]={${columns}};
void setup(){Serial.begin(115200);for(int f=0;f<2;f++){pinMode(F[f],OUTPUT);digitalWrite(F[f],HIGH);pinMode(C[f],INPUT_PULLUP);}delay(5);}
void loop(){for(int f=0;f<2;f++){digitalWrite(F[f],LOW);for(int c=0;c<2;c++)if(digitalRead(C[c])==LOW){Serial.print(f);Serial.print(",");Serial.println(c);}digitalWrite(F[f],HIGH);}delay(100);}`;
 const pressed=[R('S1',.1,'F1','C0'),R('RX',1e7,'F0','C1')];
 assert.equal(written(keys('2,3','4,5'),pressed,{D2:'F0',D3:'F1',D4:'C0',D5:'C1'}),'1,0\n');
 assert.equal(written(keys('18,19','21,22'),pressed,{GPIO18:'F0',GPIO19:'F1',GPIO21:'C0',GPIO22:'C1'},'esp32'),'1,0\n');
});
test('digitalRead y analogRead ven lo que la salida dejó en el circuito, y leer sin escribir no lleva tiempo',()=>{
 const text=written('void setup(){Serial.begin(115200);pinMode(4,INPUT_PULLUP);Serial.println(digitalRead(4));pinMode(2,OUTPUT);digitalWrite(2,HIGH);Serial.println(digitalRead(2));Serial.println(analogRead(A0));digitalWrite(2,LOW);Serial.println(analogRead(A0));}void loop(){delay(1000);}',[R('R1',1e4,'D2','A0'),R('R2',1e4,'A0','GND')],{D2:'D2',A0:'A0'}).trim().split('\n').map(Number);
 assert.deepEqual([text[0],text[1],text[3]],[1,1,0]);near(text[2],511,.01);
 const c=compileSketch(setup('for(int i=0;i<50;i++)digitalRead(3);unsigned long t=micros();analogWrite(9,10);for(int i=0;i<50;i++)digitalRead(3);Serial.println(micros()-t);analogWrite(9,20);t=micros();digitalRead(3);Serial.println(micros()-t);'));let s=null;for(let i=0;i<20;i++)s=advanceSketch(c,s,{time:i*1e-6,maxInstructions:100000});assert.equal(s.serialOutput,'1\n0\n');
});

// ---- Frequency response of coils ----
const amplitude=list=>(Math.max(...list)-Math.min(...list))/2;
/** The current that a source of 1 V sends through 1 Ω into a part, from the response and from the time domain. */
function through(type,frequency){
 const names=terminalNames(makeComponent(type,0,0,[])),p=mk([{type:'ac',ref:'V1',value:1,frequency,pins:['A','GND']},R('RS',1,'A','B'),{type,ref:'K1',pins:names.map((_,i)=>i===0?'B':i===1?'GND':'N'+i)},...names.slice(2).map((_,i)=>R('RX'+i,1e6,'N'+(i+2),'GND'))]);
 const r=acAnalysis(p,{source:of(p,'V1'),start:frequency,stop:frequency*1.001,points:2,outputs:[{kind:'current',component:of(p,'RS'),label:'I',unit:'A'}],simulation:settings});
 const span=40/frequency,run=simulate(p,{...settings,mode:'transient',duration:span,steps:6000,initialConditions:'op'}),last=run.series.filter(s=>s.time>span*.9).map(s=>s.readings[of(p,'RS')].current);
 return {response:10**(r.panels[0].traces[0].y[0]/20),wave:amplitude(last),warnings:r.warnings};
}
test('la respuesta en frecuencia cuenta las bobinas de relés, motores paso a paso y transformadores de tres devanados',()=>{
 for(const type of ['relay','relay2','relaylatch','stepper','stepper6']){const {response,wave,warnings}=through(type,1000);near(response,wave,.02);assert.equal(warnings.some(w=>/rotor quieto en K1/.test(w)),type.startsWith('stepper'));}
 // With the secondaries loaded, the primary passes the load seen through the ratio; without the coils it was a resistor.
 const p=mk([{type:'ac',ref:'V1',value:1,frequency:1000,pins:['A','GND']},R('RS',1,'A','B'),{type:'transformer2',ref:'T1',pins:['B','GND','C','GND','D','GND']},R('R1',1000,'C','GND'),R('R2',1000,'D','GND')]),ask={source:of(p,'V1'),start:1,stop:1e4,points:9,outputs:[{kind:'drop',component:of(p,'R1'),label:'V',unit:'V'}],simulation:settings},y=acAnalysis(p,ask).panels[0].traces[0].y.map(db=>10**(db/20));
 near(y[6],.0998,.002);
 // At a low frequency what is left is the magnetizing inductance against the resistances in series.
 const low=acAnalysis(p,{...ask,start:.001,stop:.0011,points:2}).panels[0].traces[0].y[0],w=2*Math.PI*.001;near(10**(low/20),.999*.1*w*10/Math.hypot(1.5,w*10),.01);
});
test('la respuesta en frecuencia del reductor tiene su capacitor y el ancho de banda de su lazo',()=>{
 const p=mk([{type:'dc',ref:'V1',value:24,pins:['I','GND']},{type:'buckmodule',ref:'U1',pins:['I','GND','O','GND','FB']},R('RA',3000,'O','FB'),R('RB',1000,'FB','GND'),R('RL',10,'O','GND'),{type:'ac',ref:'VX',value:1,frequency:1000,pins:['X','GND']},R('RX',100,'X','F2'),{type:'capacitor',ref:'CX',value:1e-3,pins:['F2','O']}]);
 const run=simulate(p,{...settings,mode:'transient',duration:.02,steps:2000,faults:false,initialConditions:'op'}),last=run.series.filter(s=>s.time>.016).map(s=>s.readings[of(p,'RL')].voltage);
 const r=acAnalysis(p,{source:of(p,'VX'),start:1000,stop:1001,points:2,outputs:[{kind:'drop',component:of(p,'RL'),label:'V',unit:'V'}],simulation:settings});near(10**(r.panels[0].traces[0].y[0]/20),amplitude(last),.03);
});

// ---- Noise ----
test('el canal de un JFET hace ruido, y las piezas sin ruido propio se avisan',()=>{
 const bench=(q,vg,vdd)=>{const p=mk([{type:'dc',ref:'VDD',value:vdd,pins:['VDD','GND']},{type:'dc',ref:'VG',value:vg,pins:['G','GND']},R('RD',1000,'VDD','D'),{...q,ref:'J1',pins:['D','G','GND']}]);return noiseAnalysis(p,{source:of(p,'VG'),start:900,stop:1100,points:3,output:{kind:'node',component:of(p,'RD'),terminal:1,label:'d',unit:'V'},simulation:settings});};
 // ngspice, NJF(VTO=-3 BETA=1m): 7.796083e-09.
 for(const [q,vg,vdd]of [[{type:'jfet',value:-3,idss:9e-3},-1,15],[{type:'pjfet',value:3,idss:9e-3},1,-15],[{type:'nmosdep',value:-3,idss:9e-3},-1,15]]){const r=bench(q,vg,vdd);near(r.panels[0].traces[0].y[1],7.796083e-9,1e-4);assert.ok(!r.warnings.some(w=>/ruido propio/.test(w)));}
 // With almost no voltage across it, the channel is a resistor.
 const k=1.380649e-23,near0=mk([{type:'dc',ref:'VG',value:0,pins:['G','GND']},R('RD',1e6,'GND','D'),{type:'jfet',ref:'J1',value:-3,idss:9e-3,pins:['D','G','GND']}]),r=noiseAnalysis(near0,{source:of(near0,'VG'),start:900,stop:1100,points:3,output:{kind:'node',component:of(near0,'RD'),terminal:1,label:'d',unit:'V'},simulation:settings});near(r.panels[0].traces[0].y[1],Math.sqrt(4*k*300.15*(1e6/(1+6e-3*1e6))),1e-3);
 const amp=mk([{type:'dc',ref:'VG',value:0,pins:['G','GND']},{type:'opamp',ref:'U1',value:1e5,pins:['G','O','O']},R('R1',1000,'O','GND')]),quiet=noiseAnalysis(amp,{source:of(amp,'VG'),start:900,stop:1100,points:3,output:{kind:'node',component:of(amp,'R1'),terminal:0,label:'o',unit:'V'},simulation:settings});assert.ok(quiet.warnings.some(w=>/no incluye el ruido propio de U1/.test(w)));
});

// ---- Measurements ----
test('las medidas aceptan dos muestras en el mismo instante, como las deja un microcontrolador',()=>{
 const times=[0,1,1,2,2,3,3,4,4],values=[0,0,5,5,0,0,5,5,0],s=statistics(times,values);near(s.mean,2.5);near(s.rms,5/Math.SQRT2);near(s.frequency,.5);near(pulseMetrics(times,values).duty,.5);
 assert.throws(()=>statistics([0,2,1],[1,2,3]),/tiempo/);assert.throws(()=>statistics([0,0],[1,2]),/tiempo/);
 const t=Array.from({length:2001},(_,i)=>i*5e-5),twice=t.flatMap(x=>[x,x]);near(spectrum(twice,twice.map(x=>Math.sin(2*Math.PI*50*x))).peak.frequency,50,1e-3);
});
test('la frecuencia y el ciclo útil no cuentan los cruces del rizado ni del ruido',()=>{
 const t=Array.from({length:4001},(_,i)=>i*2.5e-5),wave=f=>t.map(f),sine=(f,x)=>Math.sin(2*Math.PI*f*x);let seed=1;const noise=()=>((seed=seed*16807%2147483647)/2147483647-.5)*2;
 const ripple=wave(x=>5*sine(50,x)+.4*sine(2000,x));near(statistics(t,ripple).frequency,50,1e-3);near(pulseMetrics(t,ripple).duty,.5,.002);
 near(statistics(t,wave(x=>5*sine(50,x)+.1*noise())).frequency,50,.002);
 // Clean signals of any shape, and a ringing that dies out.
 for(const [f,wanted]of [[x=>5*sine(50,x)+3,50],[x=>x*1000%1<.05?5:0,1000],[x=>x*1000%1<.95?5:0,1000],[x=>x*200%1,200],[x=>sine(15,x),15],[x=>Math.exp(-x/.004)*sine(400,x),400]])near(statistics(t,wave(f)).frequency,wanted,.01);
 assert.equal(statistics(t,wave(x=>12*(1-Math.exp(-x/.002))+.02*noise())).frequency,null);
});

// ---- Sketches: pointers and arrays ----
test('p++ recorre un texto o un array, y *p++ da el elemento antes de avanzar',()=>{
 assert.equal(out('show("hola");char b[8];copy(b,"chau");Serial.println(b);int a[]={1,2,3};Serial.println(sum(a,3));byte q[]={1,0,5};Serial.println(third(q));','void show(const char*s){while(*s)Serial.print(*s++);--s;Serial.println(*s);}\nvoid copy(char*d,const char*s){while((*d++=*s++));}\nint sum(const int*p,int n){int t=0;while(n--)t+=*p++;return t;}\nint third(const byte*p){p++;return *++p;}'),'holaa\nchau\n6\n5\n');
 assert.equal(out('Serial.println(len("hola"));','int len(const char*p){int n=0;while(*p){p++;n++;}return n;}'),'4\n');
 const past=advanceSketch(compileSketch(setup('f("a");','void f(const char*p){p++;p++;p++;}')),null,{time:.01});assert.match(past.error.message,/sale del texto/);
});
test('pgm_read_byte(tabla + i) lee la tabla, también con ceros en el medio',()=>{
 assert.equal(out('for(int i=0;i<4;i++)Serial.print(pgm_read_byte(m+i));Serial.println(pgm_read_word(w+1));const char*p=PSTR("ok");char c;while((c=pgm_read_byte(p++)))Serial.print(c);Serial.println();Serial.println(all(w));','const byte m[] PROGMEM={7,0,9,200};const uint16_t w[] PROGMEM={300,400};\nlong all(const uint16_t*p){long t=0;for(int i=0;i<2;i++)t+=pgm_read_word(p++);return t;}'),'709200400\nok\n700\n');
});
test('un for de rango adentro de otro recorre cada fila de un array de dos dimensiones',()=>{
 assert.equal(out('for(auto&row:m){for(int v:row)Serial.print(v);Serial.print("|");}int t=0;for(auto&row:m)for(int v:row)t+=v;Serial.println(t);','int m[2][3]={{1,2,3},{4,5,6}};'),'123|456|21\n');
});

// ---- Sketches: what Verificar says ----
test('Verificar rechaza nombres sin declarar, repetidos y constantes que se cambian, aunque esa parte no se ejecute',()=>{
 for(const [body,more,message,line]of [['int temperatura=1;\nif(temperatuta>3){}','',/Variable no declarada: temperatuta/,3],['if(false){\nnada=1;}','',/Variable no declarada: nada/,3],['int a=1;\nint a=2;','',/Variable duplicada: a/,3],['k=2;','const int k=1;',/No se puede modificar la constante k/,2],['k[0]=2;','const int k[]={1};',/constante k/,2],['HIGH=0;','',/constante HIGH/,2],['p.z=1;','struct P{int x;};P p;',/Variable no declarada: p.z/,2]])
  assert.throws(()=>compileSketch(setup(body,more)),e=>message.test(e.message)&&e.line===line,body);
 // What is right goes on: shadows, later globals, constants of the board, parameters that point to constants.
 assert.equal(out('int a=1;{int a=2;Serial.print(a);}for(int a=5;a<6;a++)Serial.print(a);Serial.print(a);Serial.print(late());Serial.print(LED_BUILTIN);Serial.println(count(t));','int a=9;int late(){return later;}\nint later=7;const int t[]={3,4};int count(const int*p){p++;return *p;}'),'2517134\n');
});

// ---- Sketches: numbers ----
test('dividir un decimal por cero da inf o nan y el programa sigue; con enteros se detiene',()=>{
 const s=sketch(setup('float z=0;Serial.println(1/z);Serial.println(z/z);Serial.println(isnan(z/z));Serial.println(isinf(1/z));int n=z/z;Serial.println(n);Serial.println((long)(1/z));Serial.println(sqrt(-1.0));Serial.println(isnan(NAN));Serial.println(String(-1/z));'));
 assert.equal(s.serialOutput,'inf\nnan\n1\n1\n0\n-2147483648\nnan\n1\n-INF\n');assert.ok(s.notices.some(n=>/división por cero/.test(n)));
 assert.match(advanceSketch(compileSketch(setup('int z=0;Serial.println(1/z);')),null,{time:.01}).error.message,/División por cero/);
});
test('round() da un entero en las placas AVR, y print() dice ovf cuando el número no entra',()=>{
 assert.equal(out('Serial.println(round(5.4)/2);Serial.println(round(-2.5));Serial.println(round(2.5));Serial.println(lround(2.5));'),'2\n-3\n3\n3\n');
 assert.equal(out('Serial.println(round(5.4)/2);','','esp32'),'2.50\n');
 assert.equal(out('Serial.println(5e9);Serial.println(-5e9);Serial.println(4294967040.0);Serial.println(String(1e10));'),'ovf\novf\n4294967040.00\n10000000000.00\n');
 assert.equal(out('Serial.println(5e9);','','esp8266'),'5000000000.00\n');
});
test('printf redondea los empates al par, como la biblioteca de C',()=>{
 for(const [x,n,text]of [[.5,0,'0'],[1.5,0,'2'],[2.5,0,'2'],[.125,2,'0.12'],[.375,2,'0.38'],[.25,1,'0.2'],[2.675,2,'2.67'],[1e21,0,'1e+21'],[0,2,'0.00'],[1234.5,0,'1234']])assert.equal(fixed(x,n),text);
 assert.equal(exponent(2.5,0),'2e+0');assert.equal(exponent(1.25,1),'1.2e+0');assert.equal(exponent(1.35,1),'1.4e+0');assert.equal(general(1e-5,6),'1e-5');assert.equal(general(2.5,1),'2');assert.equal(general(100,6),'100');
 assert.equal(format('%.0f %.2f %.0e %g %g %f',[2.5,.125,2.5,1e-5,1e6,Infinity].map(value=>({value,type:'double'}))),'2 0.12 2e+00 1e-05 1e+06 inf');
});

// ---- The window ----
test('salir del campo Duración sin tocarlo no la redondea',()=>{
 let duration=1.23456,saved=0;const input={value:'1.235 s',dataset:{},removeAttribute(){},setAttribute(){}},panel=Object.assign(Object.create(TimedPanel.prototype),{form:{duration:input},q:()=>({textContent:''}),render(){},api:{duration:()=>duration,setDuration:v=>{duration=v;saved++;}}});
 assert.ok(panel.takeDuration());assert.equal(duration,1.23456);assert.equal(saved,0);input.value='2.5';assert.ok(panel.takeDuration());assert.equal(duration,2.5);assert.equal(input.value,'2.5 s');
});
test('los valores chicos de una acción se muestran con todas sus cifras',()=>{
 for(const [unit,value,text]of [['',.00045678,'0,00045678'],['%',.0000123,'0,00123 %'],['lx',.000123456,'0,000123456 lx'],['',.0004,'0,0004']]){assert.equal(valueText({unit},value),text);near(readValue({unit},text),value);}
});
test('Ctrl+D, Ctrl+Y y Ctrl+S funcionan con Bloq Mayús, y la ayuda nombra Por tiempo',()=>{
 for(const caps of [false,true]){const x=editor(),key=k=>caps?k.toUpperCase():k,before=x.ctx.project.components.length,done=[];x.ctx.selected=x.ctx.project.components.find(c=>c.type==='resistor').id;x.ctx.saveProject=()=>done.push('save');x.ctx.duplicateSelected=()=>done.push('duplicate');x.get('redo-btn').onclick=()=>done.push('redo');
  for(const k of ['d','y','s'])x.key(key(k),{ctrlKey:true});assert.deepEqual(done,['duplicate','redo','save']);assert.equal(x.ctx.project.components.length,before);x.key('S',{ctrlKey:true,shiftKey:true});assert.equal(done.length,3);}
 assert.doesNotMatch(helpContent('editor'),/Captura única/);assert.match(helpContent('editor'),/permite elegir Por tiempo/);
});
