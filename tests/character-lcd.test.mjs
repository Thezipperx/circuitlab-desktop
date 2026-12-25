import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent} from '../dist/catalog.mjs';
import {simulate} from '../dist/engine.mjs';
import {boardPins} from '../dist/mcu-board.mjs';
import {wakeLcd,clockLcd,lcdView,lcdText,glyphOf,lcdPicture} from '../dist/character-lcd.mjs';
import {deviceVisual,deviceDetails} from '../dist/device-ui.mjs';

// ---- El controlador, sin circuito ----
const wide=(l,...bytes)=>bytes.reduce((s,b)=>clockLcd(s,b>>8&1,b&255),l),say=text=>[...text].map(ch=>256+ch.charCodeAt(0)),lines=(l,size=0)=>lcdText(lcdView(l,{size}).rows);
const on=(...more)=>wide(wakeLcd(),0x38,0x0c,0x01,0x06,...more);
test('recién alimentada muestra la primera fila llena, y vacía después de iniciarla',()=>{
 assert.deepEqual(lines(wakeLcd()),['█'.repeat(16),' '.repeat(16)]);assert.deepEqual(lines(on()),[' '.repeat(16),' '.repeat(16)]);
 assert.deepEqual(lines(wide(on(),...say('Hola'),0x08)),[' '.repeat(16),' '.repeat(16)],'apagada no muestra lo que guarda');
});
test('cada fila tiene sus direcciones y el cursor salta de una a otra',()=>{
 const l=on(...say('Uno'),0xc0,...say('Dos'),0x80+14,...say('fin'));assert.deepEqual(lines(l),['Uno           fi','Dos'.padEnd(16)]);
 const end=wide(on(),0x80+0x27,...say('ab'));assert.equal(lines(end)[1][0],'b');assert.equal(end.at,0x41);
 const four=on(...say('A'),0x80+0x14,...say('C'),0x80+0x54,...say('D'));assert.deepEqual(lines(four,1).map(t=>t[0]),['A',' ','C','D']);
});
test('escribe hacia atrás, se desplaza y vuelve con Home',()=>{
 assert.equal(lines(wide(on(),0x04,0x80+4,...say('abc')))[0].trim(),'cba');
 const moved=on(...say('abcd'),0x18,0x18);assert.equal(lines(moved)[0].trimEnd(),'cd');assert.equal(lines(wide(moved,0x02))[0].trimEnd(),'abcd');
 assert.equal(lcdView(on(0x0e,...say('ab'),0x10),{}).cursor.column,1);
});
test('con cuatro cables un byte llega en dos mitades',()=>{
 let l=wakeLcd();for(const half of [3,3,3,2])l=clockLcd(l,0,half<<4);assert.equal(l.eight,0);
 const send=(rs,byte)=>{l=clockLcd(l,rs,byte&240);l=clockLcd(l,rs,(byte&15)<<4);};send(0,0x28);send(0,0x0c);for(const ch of 'Ok')send(1,ch.charCodeAt(0));
 assert.equal(lines(l)[0].trimEnd(),'Ok');assert.equal(l.lines,2);
});
test('los caracteres propios salen con sus puntos',()=>{
 const l=on(0x40+8,...[4,14,31,4,4,4,4,0].map(b=>256+b),0x80,257);assert.deepEqual(glyphOf(1,l.dots),[4,2+4,1+2+4+8+16+32+64,2+4,4]);
 assert.deepEqual(glyphOf('A'.charCodeAt(0)),[0x7e,0x11,0x11,0x11,0x7e]);assert.equal(lcdText([[223,244,65]])[0],'°ΩA');
});

// ---- Con un Arduino que la maneja ----
const at=(type,ref,nets,value,more={})=>Object.assign(makeComponent(type,0,0,[]),{id:ref,ref,value,netPins:Object.fromEntries(nets.map((n,i)=>[i,n]))},more);
const uno=(map,firmware)=>at('arduino','U1',boardPins.arduino.map(p=>p.index===0?'VCC':p.index===2?'GND':map[p.gpio]||''),5,{firmware});
const run=(parts,duration=.12)=>{const r=simulate({version:1,id:'p',name:'p',wires:[],components:[at('ground','G',['GND'],0),at('dc','V1',['VCC','GND'],5),...parts]},{mode:'transient',duration,steps:200,timestep:'adaptive',semiconductors:'physical',captureEvents:true,compactCapture:true});assert.equal(r.readings.U1.meta.runtimeError||'','');return r;};
const four={12:'RS',11:'E',5:'D4',4:'D5',3:'D6',2:'D7'},screen=(more={},v0='GND',rw='GND')=>at('lcd1602','LCD1',['GND','VCC',v0,'RS',rw,'E','VCC','GND',...['D0','D1','D2','D3'].map(n=>more.eight?n:''),'D4','D5','D6','D7'],5,more);
const program=(declare,setup)=>`#include <LiquidCrystal.h>\nLiquidCrystal lcd(${declare});\nvoid setup() {\n${setup}\n}\nvoid loop() {}\n`;
test('LiquidCrystal muestra textos, números, caracteres y String',()=>{
 const r=run([screen(),uno(four,program('12, 11, 5, 4, 3, 2',`  byte cara[8] = {0, 10, 10, 0, 17, 14, 0, 0};
  lcd.createChar(2, cara);
  lcd.begin(16, 2);
  lcd.createChar(3, cara);
  lcd.print("nada"); // sin ubicar el cursor va a la memoria de dibujos, como en la real
  lcd.setCursor(0, 0);
  lcd.print("T="); lcd.print(23.456, 1); lcd.print((char)223); lcd.print('C'); lcd.write(' '); lcd.write(byte(2));
  lcd.setCursor(0, 1);
  String n = "n="; n += 42; lcd.print(n); lcd.print(255, HEX); lcd.write(" ok");`))],.2),m=r.readings.LCD1.meta;
 assert.deepEqual(m.lines,['T=23.5°C ▪      ','n=42FF ok       ']);assert.equal(m.screen[0][9],2);assert.deepEqual(glyphOf(2,m.dots),[16,32+6,32,32+6,16]);assert.equal(m.contrast,1);assert.equal(m.light,1);
});
test('acepta las cuatro formas del constructor y las pantallas de 20 × 4',()=>{
 const write='  lcd.begin(16, 2);\n  lcd.print("Listo");',text=(map,declare,part)=>run([part,uno(map,program(declare,write))]).readings.LCD1.meta.lines[0].trimEnd();
 assert.equal(text({...four,10:'RW'},'12, 10, 11, 5, 4, 3, 2',screen({},'GND','RW')),'Listo');
 const eight={...four,9:'D0',8:'D1',7:'D2',6:'D3'};assert.equal(text(eight,'12, 11, 9, 8, 7, 6, 5, 4, 3, 2',screen({eight:true})),'Listo');
 assert.equal(text({...eight,10:'RW'},'12, 10, 11, 9, 8, 7, 6, 5, 4, 3, 2',screen({eight:true},'GND','RW')),'Listo');
 const big=run([screen({size:1}),uno(four,program('12, 11, 5, 4, 3, 2','  lcd.begin(20, 4);\n  for (int r = 0; r < 4; r++) { lcd.setCursor(r, r); lcd.print(r); }'))]);assert.deepEqual(big.readings.LCD1.meta.lines.map(t=>t.trimEnd()),['0',' 1','  2','   3']);
});
test('la versión I2C contesta en su dirección y enciende la luz cuando se lo piden',()=>{
 const sketch=address=>`#include <Wire.h>\n#include <LiquidCrystal_I2C.h>\nLiquidCrystal_I2C lcd(${address}, 16, 2);\nvoid setup() {\n  lcd.init();\n  lcd.backlight();\n  lcd.setCursor(3, 1);\n  lcd.print("I2C");\n}\nvoid loop() {}\n`,go=address=>run([at('lcdi2c','LCD1',['GND','VCC','SDA','SCL'],5),uno({18:'SDA',19:'SCL'},sketch(address))]).readings.LCD1;
 const good=go('0x27');assert.equal(good.meta.lines[1],'   I2C          ');assert.equal(good.meta.light,1);assert.ok(good.current>.02,'la luz consume');
 const wrong=go('0x3F');assert.equal(wrong.meta.lines[0],'█'.repeat(16));assert.equal(wrong.meta.light,0);assert.ok(wrong.current<.01);
});
test('el dibujo muestra los puntos, el contraste y la luz',()=>{
 const c=makeComponent('lcd1602',0,0,[]),r=run([screen(),uno(four,program('12, 11, 5, 4, 3, 2','  lcd.begin(16, 2);\n  lcd.print("Hola");'))]).readings.LCD1,svg=deviceVisual(c,{...r,time:0});
 assert.match(svg,/lcd-glass/);assert.match(svg,/#b7d334/);assert.match(svg,/opacity="1"/);assert.ok(svg.match(/h2\.\d+M/g).length>40);assert.deepEqual(deviceDetails(c,r).slice(0,2),[['Fila 1','Hola'],['Fila 2','—']]);
 const pale=run([screen({},'VCC'),uno(four,program('12, 11, 5, 4, 3, 2','  lcd.begin(16, 2);\n  lcd.print("Hola");'))]).readings.LCD1;assert.match(deviceVisual(c,{...pale,time:0}),/opacity="0"/);assert.ok(deviceDetails(c,pale).some(([k,v])=>k==='Contraste'&&/V0 hacia masa/.test(v)));
 assert.equal(lcdPicture(c,null),'');
});
