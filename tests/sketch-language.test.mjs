// The language of the sketches: what common Arduino programs use, with the results of a real board.
import test from 'node:test';import assert from 'node:assert/strict';
import {compileSketch,advanceSketch} from '../dist/sketch-runtime.mjs';import {simulate} from '../dist/engine.mjs';import {makeComponent} from '../dist/catalog.mjs';import {boardPins,boardSpecs} from '../dist/mcu-board.mjs';
const run=(source,{board='arduino',input='',time=1,steps=40,libraries,voltages}={})=>{const program=compileSketch(/void\s+loop\s*\(/.test(source)?source:source+'\nvoid loop(){}',board,{libraries});let s=null;for(let i=0;i<=steps;i++)s=advanceSketch(program,s,{time:time*i/steps,serialInput:input,voltages});return s;};
const out=(source,options)=>{const s=run(source,options);assert.equal(s.error,null,JSON.stringify(s.error)+' '+source);return s.serialOutput;};
const setup=(body,before='')=>`${before}\nvoid setup(){${body}}`;
const fails=(source,pattern,options)=>{let message='';try{message=run(source,options).error?.message??'';}catch(e){message=e.message;}assert.match(message,pattern,source);};

test('switch falls through, finds its default anywhere and leaves the loop around it alone',()=>{
 assert.equal(out(setup('for(int m=0;m<5;m++){switch(m){case 1:Serial.print("a");case 2:Serial.print("b");break;default:Serial.print("-");break;case 3:Serial.print("c");}}')),'-abbc-');
 assert.equal(out(setup("for(int i=0;i<4;i++){switch(i){case 1:continue;case 2:{int x=i*2;Serial.print(x);break;}}Serial.print(i);}")),'0423');
 assert.equal(out(setup("char c='b';switch(c){case 'a':case 'b':Serial.print(1);}switch(9){}switch(2){case 1:Serial.print(2);}")),'1');
});
test('do while, range for, commas and nested breaks',()=>{
 assert.equal(out(setup('int i=0;do{i++;if(i==2)continue;if(i==5)break;Serial.print(i);}while(i<9);Serial.print("|");do Serial.print(i--);while(i>3);')),'134|54');
 assert.equal(out(setup('for(int&x:v)x*=2;for(int x:v)Serial.print(x);for(byte b:{7,8})Serial.print(b);String s="ab";for(char c:s){Serial.print(c);Serial.print(".");}for(int x:v){if(x==4)continue;if(x==6)break;Serial.print(x);}','int v[]={1,2,3,4};')),'246878a.b.2');
 assert.equal(out(setup('int a,b;for(a=0,b=9;a<b;a+=2,b--);Serial.print(a);Serial.print(b);')),'66');
});
test('enumerations, aliases of types and prototypes with default values',()=>{
 assert.equal(out('enum Modo:uint8_t{A,B=4,C};enum class Luz{Roja,Verde};typedef unsigned long ulong_t;using Real=float;typedef enum{UNO=1,DOS}Num;Modo m=C;Luz l=Luz::Verde;Num n=DOS;ulong_t t=70000;Real r=1.5;int suma(int a,int b=10,int c=100);'+setup('Serial.print(m);Serial.print(l==Luz::Verde);Serial.print(n);Serial.print(Modo::B);Serial.print(t);Serial.print(r,1);Serial.print(suma(1));Serial.print(suma(1,2));m=(Modo)4;Serial.print(m==B);')+'int suma(int a,int b,int c){return a+b+c;}'),'5124700001.51111031');
 assert.equal(out('int f(int a){return 1;}int f(int a,int b){return 2;}'+setup('Serial.print(f(0));Serial.print(f(0,0));')),'12');
});
test('structures: fields, copies, arrays, nested, by value, by reference and by pointer',()=>{
 const P='struct Punto{int x;int y=7;};struct Linea{Punto a,b;char nombre[6];float largo;};';
 assert.equal(out(P+'Punto p={1};Punto q;Punto l[3]={{1,2},{3},{5,6}};Punto m[2]={9,8,7,6};'+setup('q=p;q.x+=4;Serial.print(p.x);Serial.print(q.x);Serial.print(q.y);Serial.print(l[1].y);l[2]=q;Serial.print(l[2].x);Serial.print(m[1].x);q={3,4};Serial.print(q.x*q.y);')),'157757'+'12');
 assert.equal(out(P+'Linea k={{1,2},{3,4},"abc",2.5};void mover(Punto&p,int d){p.x+=d;}void doble(Punto*p){p->x*=2;(*p).y=0;}int area(Punto p){p.x*=p.y;return p.x;}int total(Punto v[],int n){int s=0;for(int i=0;i<n;i++)s+=v[i].x;return s;}Punto v[3]={{1,1},{2,2},{3,3}};'+setup('mover(k.b,10);Serial.print(k.b.x);Serial.print(k.nombre);Serial.print(area(k.a));Serial.print(k.a.x);mover(v[1],5);doble(&v[2]);Serial.print(v[1].x);Serial.print(v[2].x);Serial.print(v[2].y);Serial.print(total(v,3));for(Punto&q:v)q.y=1;Serial.print(v[0].y+v[1].y+v[2].y);Serial.print(sizeof(v)/sizeof(v[0]));Serial.print(sizeof(Punto));')),'13abc21'+'760'+'14334');
 assert.equal(out('struct Boton{const int pin;bool antes;unsigned long t;String nombre;}b[]={{2,false,0,"arriba"},{3,true,5,"abajo"}};const int N=sizeof(b)/sizeof(b[0]);'+setup('for(int i=0;i<N;i++){b[i].t+=100;b[i].nombre.toUpperCase();Serial.print(b[i].nombre+b[i].t+b[i].antes);Serial.print(b[i].nombre.length());}')),'ARRIBA1000'+'6ABAJO1051'+'5');
 assert.equal(out('struct S{int v[3];char t[2][4];};S s={{1,2,3},{"ab","cd"}};S z[2];'+setup('z[1].v[2]=s.v[1]*5;Serial.print(z[1].v[2]);Serial.print(z[0].v[2]);Serial.print(s.t[1]);')),'100cd');
});
test('pointers and references reach the variables of the caller',()=>{
 assert.equal(out('void cambiar(int*a,int*b){int t=*a;*a=*b;*b=t;}void llenar(byte*d,int n){for(int i=0;i<n;i++)d[i]=i+1;}void mas(long&x){x++;}int suma(const int v[],int n){int s=0;while(n--)s+=v[n];return s;}byte d[6];int v[]={1,2,3,4};long g=5;'+setup('int a=1,b=2;cambiar(&a,&b);Serial.print(a);Serial.print(b);cambiar(&v[0],&v[3]);Serial.print(v[0]);llenar(&d[2],3);llenar(d+4,1);for(byte x:d)Serial.print(x);mas(g);Serial.print(g);int&r=v[1];r=50;Serial.print(v[1]);Serial.print(suma(v,4));Serial.print(suma(&v[2],2));{long g=8;mas(g);Serial.print(g);}Serial.print(g);')),'2140012'+'10650584'+'96'.replace('96','')+'96');
 fails(setup('f(3);','void f(const int&x){x=1;}'),/constante/);
});
test('String: its methods, its sums and its conversions',()=>{
 assert.equal(out(setup('String s="ab";s+=\'c\';s+=3;s+=2.5;s+="z";s+=String(1.0/3,4);s+=true;Serial.print(s);Serial.print(s.length());')),'abc32.50z0.33331'+'16');
 assert.equal(out(setup('String s="uno,dos,tres";int i=s.indexOf(\',\');Serial.print(s.substring(0,i));Serial.print(s.indexOf(",",i+1));Serial.print(s.lastIndexOf(\',\'));Serial.print(s.substring(i+1));Serial.print(s.indexOf("x"));')),'uno77dos,tres-1');
 assert.equal(out(setup('String s="Hola mundo";s.replace("mundo","vos");s.setCharAt(0,\'h\');s[1]=\'O\';s.remove(4,1);Serial.print(s);s.remove(3);Serial.print(s);s.concat(12);Serial.print(s);Serial.print(s.charAt(2));Serial.print(s[9-8]);s="";Serial.print(s.isEmpty());')),'hOlavoshOlhOl12lO1');
 assert.equal(out(setup('Serial.print(String("45abc").toInt());Serial.print(String("x").toInt());Serial.print(String("-2.5e1").toFloat());Serial.print(String(255,BIN));Serial.print(String(255,HEX));Serial.print(String(\'A\'));Serial.print(String(65));Serial.print(String(3.14159,3));Serial.print(String(-7));')),'450-25.0011111111ffA653.142-7');
 assert.equal(out(setup('String a="Abc",b="abc";Serial.print(a==b);Serial.print(a.equalsIgnoreCase(b));Serial.print(a!=b);Serial.print(a<b);Serial.print(b=="abc");Serial.print(a.equals("Abc"));Serial.print(b.startsWith("ab"));Serial.print(b.endsWith("c"));Serial.print(b.compareTo(a)>0);')),'011111111');
 assert.equal(out('String nombres[3]={"a","bb"};String junta(const String&x,String y){y+="!";return x+"-"+y;}'+setup('String k="q";Serial.print(junta("p",k));Serial.print(k);nombres[2]=junta(nombres[0],nombres[1]);Serial.print(nombres[2]);Serial.print(String("a,b").substring(2).length());Serial.print((String)"v="+5+\';\');')),'p-q!qa-bb!1v=5;');
 fails(setup('int x=3;x.length();'),/necesita un String/);fails(setup('String s="a";int x=s*2;'),/cadena/);fails(setup('Serial.print("a"+"b");'),/no se suman/);
});
test('texts in arrays of char, and the functions of string.h',()=>{
 assert.equal(out(setup('char b[12]="hola";strcat(b," vos");Serial.print(b);Serial.print(strlen(b));b[4]=0;Serial.print(b);strcpy(b,"abcdefgh");Serial.print(b+5);Serial.print(strcmp(b,"abd")<0);Serial.print(strncmp(b,"abx",2)==0);Serial.print(sizeof(b));strncpy(b,"12345",3);Serial.print(b);')),'hola vos8holafgh1112123');
 assert.equal(out(setup('char l[]="t=21,h=40";char*p=strtok(l,",");while(p!=NULL){Serial.print(p);Serial.print("/");p=strtok(NULL,",");}if(strstr("ERROR 5","ERR"))Serial.print("si");if(!strchr("abc",\'z\'))Serial.print("no");Serial.print(atoi("42x")+1);Serial.print(atof("1.5")*2,1);Serial.print(strtol("ff",NULL,16));')),'t=21/h=40/sino433.0255');
 assert.equal(out('char dias[][4]={"lun","mar"};const char*meses[]={"ene","feb"};void ver(const char*t){while(*t){Serial.print(*t);break;}Serial.print(t);}void llenar(char*d){strcpy(d,"xy");}'+setup('Serial.print(dias[1]);Serial.print(dias[0][2]);Serial.print(meses[1]);ver("pq");ver(dias[0]);char z[4];llenar(z);Serial.print(z);llenar(dias[1]);Serial.print(dias[1]);String s=z;Serial.print(s+dias[0]);s.toCharArray(z,3);Serial.print(z);')),'marnfebppqllunxyxyxylunxy');
 // On a board == compares the addresses: the program works, and is told why it is never true.
 const s=run(setup('char b[4]="on";Serial.print(b=="on");Serial.print("n="+3);'));assert.equal(s.serialOutput,'0');assert.equal(s.notices.length,2);assert.match(s.notices.join(),/strcmp.*String/);
});
test('printf writes as each board does',()=>{
 const f=setup('char b[60];sprintf(b,"%5d|%-5d|%05d|%+d|%x|%X|%o|%c|%s|%.2s|%%|%u",42,42,-42,7,255,255,8,\'k\',"txt","abc",3u);Serial.print(b);');
 for(const board of ['arduino','esp32'])assert.equal(out(f,{board}),'   42|42   |-0042|+7|ff|FF|10|k|txt|ab|%|3');
 assert.equal(out(setup('Serial.printf("%.2f %8.3f %-6.1f| %e %g\\n",3.14159,-2.5,1.25,12345.678,0.5);'),{board:'esp32'}),'3.14   -2.500 1.3   | 1.234568e+04 0.5\n');
 const uno=run(setup('char b[30];snprintf(b,30,"%d %ld %f",70000L,70000L,1.5);Serial.print(b);char c[6];snprintf(c,6,"%s","demasiado");Serial.print(c);dtostrf(3.14159,7,2,b);Serial.print(b);itoa(255,b,2);Serial.print(b);'));
 assert.equal(uno.serialOutput,'4464 70000 ?demas   3.1411111111');assert.equal(uno.notices.length,2);
 fails(setup('char b[9];sprintf(b,"%d");'),/Faltan valores/);
});
test('the preprocessor: macros, conditions for each board and the lines of the errors',()=>{
 assert.equal(out('#define SUMA(a,b) ((a)+(b))\n#define CUAD(x) ((x)*(x))\n#define N 3\n#define LEER digitalRead(2)\n#define MAL 1+1\n#define VACIO\n'+setup('Serial.print(SUMA(1,SUMA(N,2)));Serial.print(CUAD(N+1));Serial.print(LEER);Serial.print(MAL*2);VACIO')),'61603');
 const who='#if defined(ESP32) && !defined(NADA)\n#define P 1\n#elif defined(__AVR_ATmega2560__)\n#define P 2\n#elif ARDUINO >= 100 && (P0 || 1)\n#define P 3\n#else\n#error nunca\n#endif\n#ifndef P\n#define P 9\n#endif\n#undef Q\n'+setup('Serial.print(P);');
 assert.deepEqual(['esp32s3','arduinomega','arduino','pico'].map(board=>out(who,{board})),['1','2','3','3']);
 assert.equal(out('#include "Mia.h"\n'+setup('Serial.print(TRES);Serial.print(mitad(9));'),{libraries:[{name:'Mia.h',source:'#ifndef MIA\n#define MIA\n#define TRES \\\n 3\nint mitad(int x){return x/2;}\n#endif'}]}),'34');
 // Neither a library nor a line cut in two moves the lines of the sketch.
 const s=run('#include "Mia.h"\n#define A \\\n 1\nvoid setup(){\n int v[2];\n v[A+1]=0;\n}',{libraries:[{name:'Mia.h',source:'int a;\nint b;\nint c;'}]});assert.equal(s.error.line,6);
 for(const [text,pattern]of [['#ifdef A\n',/#endif/],['#else\n',/sin #if/],['#define F(x\n',/#define/],['#error basta\n',/basta/],['#include <Nada.h>\n',/no cargada/]])fails(text+setup(''),pattern);
});
test('arrays of two dimensions',()=>{
 assert.equal(out('byte t[4][3]={{1,2,3},{4},{7,8,9}};const int F=2,C=2;int m[F][C]={1,2,3,4};bool tablero[3][3];int fila(byte f[],int n){int s=0;for(int i=0;i<n;i++)s+=f[i];return s;}'+setup('Serial.print(t[0][2]);Serial.print(t[1][1]);Serial.print(t[3][0]);Serial.print(m[1][0]);tablero[2][1]=true;Serial.print(tablero[2][1]+tablero[1][2]);Serial.print(fila(t[2],3));Serial.print(sizeof(t));Serial.print(sizeof(t[0]));Serial.print(sizeof(t)/sizeof(t[0]));')),'3003124'+'1234');
 fails(setup('t[1][3]=0;','byte t[2][3];'),/fuera del array/);fails(setup('t[2][0]=0;','byte t[2][3];'),/fuera del array/);
});
test('mathematics, bits, wide integers and casts written as functions',()=>{
 assert.equal(out(setup('Serial.print(log(100.0)/log(10),2);Serial.print(sq(3)+sq(1.5));Serial.print(atan2(1,-1),4);Serial.print(fmod(7.5,2),1);Serial.print(degrees(PI));Serial.print(hypot(3,4),0);Serial.print(int(7.9)+byte(300)+long(2));')),'2.0011.252.35621.5180.00553');
 assert.equal(out(setup('byte b=0;bitSet(b,7);bitSet(b,0);bitClear(b,7);bitWrite(b,3,HIGH);bitWrite(b,0,0);Serial.print(b);Serial.print(B101);Serial.print(0x1F);Serial.print(word(1,2));uint64_t w=5000000000ULL;w+=1;Serial.print((unsigned long)(w/1000));long long q=-3;Serial.print((int)(q*2));Serial.print(~q==2);')),'85312585000000-61');
 assert.equal(out(setup("Serial.print(isDigit('5'));Serial.print(isAlpha('5'));Serial.print(isSpace(' '));Serial.print((char)toupper('q'));Serial.print(isUpperCase('Q'));")),'101Q1');
 // The usual formula of a thermistor of 10 kΩ and B = 3950 at half the supply gives 25 °C.
 assert.equal(out(setup('int a=analogRead(A0);float r=10000.0*a/(1023-a);float t=1.0/(log(r/10000.0)/3950.0+1/298.15)-273.15;Serial.print(t,1);'),{voltages:{14:2.5}}),'25.0');
});
test('data in flash and texts with F()',()=>{
 assert.equal(out('#include <avr/pgmspace.h>\nconst byte t[] PROGMEM={9,8,7};const char m0[] PROGMEM="cero";const char m1[] PROGMEM="uno";const char*const lista[] PROGMEM={m0,m1};'+setup('Serial.print(pgm_read_byte(&t[2]));Serial.print(pgm_read_byte(t+1));char b[8];strcpy_P(b,(char*)pgm_read_word(&(lista[1])));Serial.print(b);Serial.print(F("fin"));').replace('t+1','&t[1]')),'78unofin');
});
test('a port reads lines, waits its time and searches',()=>{
 const loop='void setup(){Serial.begin(9600);Serial.setTimeout(20);}void loop(){if(Serial.available()){String c=Serial.readStringUntil(\'\\n\');c.trim();int i=c.indexOf(\'=\');if(i>0){Serial.print(c.substring(0,i)+":"+c.substring(i+1).toInt()*2+" ");}else if(c=="fin")Serial.print("listo");else Serial.print("?"+c);}}';
 assert.equal(out(loop,{input:'luz=12\r\nvel = 7\nfin\nxx'}),'luz:24 vel :14 listo?xx');
 assert.equal(out('void setup(){Serial.setTimeout(5);if(Serial.find("OK"))Serial.print(Serial.readString());if(!Serial.find("NO"))Serial.print("-");}',{input:'..OOK resto'}),' resto-');
});
test('a text is found wherever it begins, and each port waits its own time (issue 36)',()=>{
 const find=(text,input)=>out(`void setup(){Serial.begin(9600);Serial.setTimeout(5);Serial.print(Serial.find("${text}"));Serial.print(",");Serial.print(Serial.read());}void loop(){}`,{input});
 // The same as looking for it in the whole text.
 for(const [text,input]of [['AAB','AAAB!'],['AAB','AAB!'],['1112','11112x'],['ABABAC','ABABABAC.'],['ABAB','ABAABAB?'],['AABAAC','AABAABAAC;'],['XY','ZZZ'],['A','A'],['ABC','ABABAB']]){const at=input.indexOf(text),next=at<0?-1:input.charCodeAt(at+text.length)||-1;assert.equal(find(text,input),`${at<0?0:1},${next}`,text+' en '+input);}
 let seed=3;const letters=n=>Array.from({length:n},()=>'AB'[(seed=seed*1103515245+12345&0x7fffffff)>>16&1]).join('');for(let n=0;n<40;n++){const text=letters(2+n%5),input=letters(12)+'C',at=input.indexOf(text);assert.equal(find(text,input),at<0?'0,-1':'1,'+input.charCodeAt(at+text.length),text+' en '+input);}
 const wait=(before,after)=>out(`void setup(){Serial.begin(9600);Serial1.begin(9600);${before}${after}Serial.println(millis());}void loop(){}`,{board:'arduinomega',time:.3}).trim();
 assert.equal(wait('Serial.setTimeout(5);Serial1.setTimeout(90);','Serial.readString();'),'5');assert.equal(wait('Serial.setTimeout(5);Serial1.setTimeout(90);','Serial1.readString();'),'90');assert.equal(wait('Serial1.setTimeout(20);Serial.setTimeout(7);','Serial1.readString();Serial.readString();'),'27');
 assert.equal(out('#include <SoftwareSerial.h>\nSoftwareSerial a(2,3);SoftwareSerial b(4,5);void setup(){Serial.begin(9600);a.begin(9600);b.begin(9600);a.setTimeout(6);b.setTimeout(40);a.readString();Serial.print(millis());}void loop(){}',{time:.3}),'6');
});
test('all that is written for a program waits for it (issue 36)',()=>{
 for(const count of [4095,4096,8191])assert.equal(out('void setup(){Serial.begin(9600);Serial.print(Serial.available());Serial.print(",");Serial.print(Serial.read());}void loop(){}',{input:'A'+'B'.repeat(count)}),`${count+1},65`);
});
test('what is not there says so, and says what to use',()=>{
 for(const [text,pattern]of [['class A{};'+setup(''),/usá struct/],['struct A{int f(){return 1;}};'+setup(''),/estructuras con funciones/],[setup('goto a;'),/goto/],[setup('int*p=new int;'),/no está disponible|punteros/],[setup('int v[2][2][2];'),/dos dimensiones/],['struct P{int x;};P f(){P p;return p;}'+setup(''),/referencia/],[setup('nada();'),/no compatible: nada/],[setup('String s;s.nada();'),/no compatible: s.nada/],[setup('Serial.leer();'),/no compatible: Serial.leer/]])fails(text,pattern);
 fails(setup('char b[3];b="ab";'),/strcpy/);fails(setup('char b[4]="demasiado";'),/Array inválido/);
});
test('a turn of loop() that only looks at texts is not repeated, and misses nothing',()=>{
 const body=extra=>`String cmd="on";int n=0;char b[8]="x";unsigned long t=0;void setup(){pinMode(8,OUTPUT);}void loop(){${extra}String s=cmd+"!";if(s.startsWith("on")&&strcmp(b,"x")==0&&millis()-t>=10){t=millis();n++;Serial.print(n);if(n==5)cmd.toUpperCase();if(n==7)strcpy(b,"y");}}`;
 const quiet=run(body('')),busy=run(body('static int k=0;k++;'));assert.equal(quiet.serialOutput,'12345');assert.equal(busy.serialOutput,quiet.serialOutput);assert.ok(quiet.steps<busy.steps/10);
});

test('an advance leaves the state before it as it was, with a port that is sending',()=>{
 const program=compileSketch('String t="ab";int v[3];void setup(){Serial.begin(9600);analogWrite(3,9);tone(4,500);}void loop(){t+="c";v[1]++;Serial.print(t);delay(2);}'),env=time=>({time,attached:()=>true,voltages:()=>5});
 let s=advanceSketch(program,null,env(0));for(let i=1;i<30;i++){const before=JSON.stringify(s),next=advanceSketch(program,s,env(i*1e-3));assert.equal(JSON.stringify(s),before);assert.equal(JSON.stringify(advanceSketch(program,JSON.parse(before),env(i*1e-3))),JSON.stringify(next));s=next;}
 assert.equal(s.error,null);assert.ok(s.pins[1].uart.frames.length>3);
});

// ---- Libraries on the pins ----
const c=(type,ref,value,nets,more={})=>Object.assign(makeComponent(type,0,0,[]),{id:ref,ref,value,netPins:Object.fromEntries(nets.map((n,i)=>[i,n]).filter(n=>n[1])),...more});
const uno=(map,firmware)=>c('arduino','U1',5,boardPins.arduino.map((p,i)=>({0:'V5',2:'GND',3:'RST'})[i]??map[p.gpio]??''),{firmware});
const circuit=(...parts)=>({version:1,id:'p',name:'p',wires:[],components:[c('ground','GND',0,['GND']),c('dc','V1',5,['V5','GND']),...parts]});
test('Servo sends a pulse for each angle, without a broken one when it changes',()=>{
 const p=circuit(c('resistor','R0',100,['V5','RST']),c('resistor','R1',1e4,['S','GND']),uno({9:'S'},'#include <Servo.h>\nServo m;\nvoid setup(){Serial.begin(9600);m.attach(9,1000,2000);m.write(0);delay(31);m.write(180);delay(20);m.write(90);Serial.print(m.read());Serial.print(m.attached());Serial.print(m.readMicroseconds());delay(25);m.detach();}\nvoid loop(){}'));
 const r=simulate(p,{mode:'transient',duration:.12,steps:1200,timestep:'adaptive',captureEvents:true}),i=r.topology.cp.R1[0],widths=[];let up=null;
 for(let k=1;k<r.series.length;k++){const a=r.series[k-1].nodes[i]>2.5,b=r.series[k].nodes[i]>2.5;if(!a&&b)up=r.series[k].time;if(a&&!b&&up!==null)widths.push([Math.round(up*1e3),Math.round((r.series[k].time-up)*1e6)]);}
 assert.equal(r.readings.U1.meta.runtimeError,null);assert.equal(r.readings.U1.meta.serialOutput,'9011500');
 assert.deepEqual(widths,[[0,1000],[20,1000],[40,2000],[60,1500]]);
});
test('EEPROM keeps numbers and structures through a reset',()=>{
 const p=circuit(c('clock','CK',5,['K','GND'],{frequency:25,duty:.5}),c('resistor','R0',100,['K','RST']),uno({},'#include <EEPROM.h>\nstruct Ajuste{int nivel;float k;char nombre[5];};\nvoid setup(){Serial.begin(9600);Ajuste a;byte veces=EEPROM.read(100);if(veces==255)veces=0;EEPROM.get(10,a);if(veces){Serial.print(a.nivel);Serial.print(a.k,2);Serial.print(a.nombre);}else{a={1234,2.5};strcpy(a.nombre,"abc");EEPROM.put(10,a);}EEPROM.update(100,veces+1);Serial.print(veces+1);Serial.print(EEPROM.length());}\nvoid loop(){}'));
 const r=simulate(p,{mode:'transient',duration:.05,steps:500,timestep:'adaptive',captureEvents:true});assert.equal(r.readings.U1.meta.runtimeError,null);assert.equal(r.readings.U1.meta.serialOutput,'12342.50abc21024');
});
test('Stepper turns its coils in order, at its speed',()=>{
 const s=run('#include <Stepper.h>\nStepper m(200,8,9,10,11);\nvoid setup(){m.setSpeed(60);m.step(3);Serial.print(millis());m.step(-1);Serial.print(" ");Serial.print(millis());}');
 assert.equal(s.error,null);assert.equal(s.serialOutput,'15 20');assert.deepEqual([8,9,10,11].map(p=>s.pins[p].digital),[0,1,0,1]);
});
