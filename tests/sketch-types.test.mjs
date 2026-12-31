// The types of an expression in a sketch, which decide whether a division has decimals and whether a comparison has a sign. What
// is expected here is what avr-g++ and gcc for 32 bits write.
import test from 'node:test';import assert from 'node:assert/strict';
import {compileSketch,advanceSketch} from '../dist/sketch-runtime.mjs';
const said=(body,board='arduino',before='')=>{const p=compileSketch(`${before}\nvoid setup(){Serial.begin(115200);${body}\nSerial.println("fin");}\nvoid loop(){delay(1000);}`,board);let s=null;for(let i=0;i<=80;i++){s=advanceSketch(p,s,{time:i/20});if(s.error||/fin\r?\n$/.test(s.serialOutput))break;}if(s.error)throw Error(JSON.stringify(s.error));return s.serialOutput.replaceAll('\r','').trim().split('\n').slice(0,-1).join(' ');};
const show=(...list)=>list.map(e=>`Serial.println(${e});`).join('');

test('the type of a ? b : c is that of both sides, whichever is chosen',()=>{
 for(const board of ['arduino','esp32'])assert.equal(said(`volatile bool f=true;float k=2.5;byte b=7;${show('(f?1:2.5)/2*10','(f?1:k)/2','(f?b:k)/2','(f?-1:1u)>0','(!f?2.5:1)/2','f?1:millis()*0+5','(f?-1:millis())>5')}`,board),'5.00 0.50 3.50 1 0.50 1 1');
 // Two sides of the same type stay as they are: a letter is still a letter, and a text a text.
 assert.equal(said(`volatile bool f=true;char c='x';${show("f?'a':'b'","f?c:'b'",'f?"si":"no"','String(f?"si":"no")+"!"','f?String("uno"):"dos"','(f?7:8)/2')}`),'a x si si! uno 3');
});
test('it is known through variables, structures, arrays, functions and other ? :',()=>{
 const before='struct P{float x;int n;};P p={1.5,3};float t[2]={.5,2};float mitad(int v){return v/2.0;}int entera(){return 3;}auto g=2.5;';
 assert.equal(said(`volatile bool f=true;auto a=1.5;${show('(f?1:p.x)/2','(f?p.n:p.x)/2','(f?1:t[1])/2','(f?3:mitad(4))/2','(f?entera():4)/2','(f?1:a)/2','(f?1:g)/2','(f?1:(f?2:.5))/2','(f?1:(float)2)/2','(f?1:sqrt(4))/2')}`,'esp32',before),'0.50 1.50 0.50 1.50 1 0.50 0.50 0.50 0.50 0.50');
});
test('char has a sign in the AVR and does not in the chips of 32 bits',()=>{
 const body='char c=Serial.read();Serial.println(c==-1?"igual":"distinto");char d=200;Serial.println((int)d);char v[3]="\\xe9";Serial.println((int)v[0]);int8_t e=200;Serial.println(e);Serial.println((int)\'\\xff\');signed char h=200;Serial.println((int)h);';
 assert.equal(said(body),'igual -56 -23 -56 -1 -56');for(const board of ['esp32','esp32c3','esp8266','pico','bluepill'])assert.equal(said(body,board),'distinto 200 233 -56 255 -56',board);
 // Each board keeps its own rule while several run by turns.
 const p=['arduino','esp32'].map(b=>compileSketch('char c=0;void setup(){Serial.begin(9600);}void loop(){c=200;Serial.println((int)c);delay(100);}',b)),s=[null,null];for(let i=1;i<=6;i++)p.forEach((q,k)=>{s[k]=advanceSketch(q,s[k],{time:i/10});});
 assert.ok(!s[0].serialOutput.replace(/-56\r?\n/g,''));assert.ok(!s[1].serialOutput.replace(/200\r?\n/g,''));
});
test('sizeof has no sign, and bitRead keeps the type of what it reads',()=>{
 for(const board of ['arduino','esp32'])assert.equal(said(show('-1<sizeof(int)','-1<sizeof("hola")','(int)sizeof(long)','(int)sizeof(char)','bitRead(5u,0)-2>0','bitRead(5,0)-2>0','bitRead(-1,3)','bitRead(0x80000000UL,31)'),board),'0 0 4 1 1 0 1 1',board);
});
test('a text in an array of bytes leaves values from 0 to 255',()=>{
 assert.equal(said('byte b[4]="\\xe9";Serial.println(b[0]);'),'233');
});
