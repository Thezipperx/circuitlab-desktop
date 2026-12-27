// Examples of the parts that share a bus with a microcontroller, of the converter controllers
// and of the isolated and moving parts, as net lists for device-examples.mjs.
import {boardPins} from './mcu-board.mjs';

// The Arduino Uno with some of its pins on named nets, and its sketch.
const uno=(map,firmware)=>['arduino',5,boardPins.arduino.map(p=>p.index===0?'VCC':p.index===2?'0':map[p.gpio]||''),{firmware:firmware.trim()+'\n'}];
const WIRE={18:'SDA',19:'SCL'},SPI={10:'CS',11:'MOSI',12:'MISO',13:'SCK'};
const wire=(setup,loop,before='')=>uno(WIRE,`#include <Wire.h>\n\n${before}void setup() {\n  Serial.begin(9600);\n  Wire.begin();\n${setup}}\n\nvoid loop() {\n${loop}}`);
const spi=(before,setup,loop,extra={})=>uno({...SPI,...extra},`#include <SPI.h>\n\n${before}void setup() {\n  Serial.begin(9600);\n  pinMode(10, OUTPUT);\n  digitalWrite(10, HIGH);\n  SPI.begin();\n  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));\n${setup}}\n\nvoid loop() {\n${loop}}`);

export function busExamples({E,run,R,V,C}){
 const lit=(value,frequency,net)=>['clock',value,[net,'0'],{frequency,duty:.5}],PULL=[R(4700,'VCC','SDA'),R(4700,'VCC','SCL')],power=V(5,'VCC'),strong={ratings:{maxCurrent:20,maxPower:200}};
 return {
  // ---- Displays
  lcd1602:()=>E('LCD 16×2 · hola y un contador','El sketch usa LiquidCrystal con cuatro cables de datos y arma cada texto con String. El potenciómetro ajusta el contraste.','0 VCC V0 RS 0 E VCC 0 - - - - D4 D5 D6 D7',[power,['pot',10000,['VCC','0','V0'],{position:.9}],uno({12:'RS',11:'E',5:'D4',4:'D5',3:'D6',2:'D7'},`
#include <LiquidCrystal.h>

LiquidCrystal lcd(12, 11, 5, 4, 3, 2);

void setup() {
  lcd.begin(16, 2);
  lcd.print("Hola, mundo!");
}

void loop() {
  String texto = "Van " + String(millis() / 1000.0, 1) + " s";
  lcd.setCursor(0, 1);
  lcd.print(texto);
  delay(100);
}`)],run(.6,{channelB:'device'})),
  oled:()=>E('OLED SSD1306 · voltímetro con barra','El sketch usa Adafruit_SSD1306: mide el potenciómetro en A0 y lo muestra en grande, con una barra. Cada cuadro son 1024 bytes por I2C: miralos en el osciloscopio.','0 VCC SCL SDA',[power,['pot',10000,['VCC','0','A0'],{position:.62}],uno({...WIRE,14:'A0'},`
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);

void setup() {
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
}

void loop() {
  int lectura = analogRead(A0);
  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println("Tension en A0");
  display.setTextSize(3);
  display.setCursor(0, 18);
  display.print(lectura * 5.0 / 1023.0, 2);
  display.print(" V");
  display.drawRect(0, 50, 128, 12, SSD1306_WHITE);
  display.fillRect(2, 52, map(lectura, 0, 1023, 0, 124), 8, SSD1306_WHITE);
  display.display();
  delay(200);
}`)],run(.12,{channelB:'device'})),
  encoder:()=>E('Encoder rotativo · contador','El sketch cuenta los clics con una interrupción y los manda por el puerto serie; el pulsador vuelve a cero. Gira solo a la derecha: poné 0 en Giro continuo y usá los botones de Propiedades.','A B 0 SW 0',[power,uno({2:'A',3:'B',4:'SW',13:'LED'},`
volatile int cuenta = 0;
int anterior = 0;

void giro() {
  // Al cerrarse A, B dice para qué lado va.
  if (digitalRead(3)) cuenta++;
  else cuenta--;
}

void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT_PULLUP);
  pinMode(3, INPUT_PULLUP);
  pinMode(4, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(2), giro, FALLING);
}

void loop() {
  if (!digitalRead(4)) cuenta = 0;
  if (cuenta != anterior) {
    anterior = cuenta;
    Serial.println(anterior);
  }
}`)],run(.5,{channelB:'last'}),{turning:12}),
  lcdi2c:()=>E('LCD por I2C · voltímetro','Con LiquidCrystal_I2C alcanzan dos cables. El sketch mide el potenciómetro en A0 y muestra la tensión: movelo mientras simula.','0 VCC SDA SCL',[power,['pot',10000,['VCC','0','A0'],{position:.4}],uno({...WIRE,14:'A0'},`
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.print("Tension en A0:");
}

void loop() {
  float volts = analogRead(A0) * 5.0 / 1023;
  lcd.setCursor(0, 1);
  lcd.print(volts, 2);
  lcd.print(" V ");
  delay(200);
}`)],run(.6,{channelB:'device'})),
  // ---- Isolation and movement
  digiso:()=>E('Aislador digital · dos masas','Una señal cruza en cada sentido entre un lado de 5 V y otro de 3,3 V que no comparten masa.','VCC 0 - V2 GI - A B D C',[power,['dc',3.3,['V2','GI']],R(1e6,'GI','0'),lit(5,10,'A'),['clock',3.3,['D','GI'],{frequency:5,duty:.5}],R(10000,'B','GI'),R(10000,'C','0')],run(.4,{channelB:'device'})),
  logicopto:()=>E('6N137 · señal lógica aislada','Un reloj enciende el LED con 390 Ω y la salida, de colector abierto, lo repite invertido con una resistencia de 1 kΩ.','A 0 VCC - OUT 0',[power,lit(5,1000,'CK'),R(390,'CK','A'),R(1000,'VCC','OUT')],run(.004,{channelB:'device'})),
  optoac:()=>E('H11AA1 · cruce por cero','La salida baja con las dos polaridades de una senoidal de 24 V y da un pulso corto en cada cruce por cero.','A 0 OUT 0',[power,['ac',24,['LINE','0'],{frequency:50}],R(4700,'LINE','A'),R(10000,'VCC','OUT')],run(.05,{channelB:'device'})),
  stepper:()=>E('Paso a paso bipolar · micropasos','Dos senoidales desfasadas 90° giran el eje de un motor de 200 pasos por vuelta: cada ciclo avanza cuatro pasos.','A 0 B 0',[['ac',5,['A','0'],{frequency:10,phase:90,...strong}],['ac',5,['B','0'],{frequency:10,...strong}]],run(.5,{channelB:'device'})),
  stepper6:()=>E('28BYJ-48 con ULN2003','El sketch energiza las bobinas de a dos, y el ULN2003 lleva cada extremo a masa.','P1 VCC P3 P2 VCC P4',[V(5,'VCC',strong),uno({8:'I1',9:'I2',10:'I3',11:'I4'},`
int paso = 0;

void setup() {
  for (int p = 8; p <= 11; p++) pinMode(p, OUTPUT);
}

void loop() {
  for (int i = 0; i < 4; i++) digitalWrite(8 + i, i == paso || i == (paso + 1) % 4);
  paso = (paso + 1) % 4;
  delay(4);
}`),['uln2003',5,['I1','I2','I3','I4','0','0','0','0','P1','P2','P3','P4','','','','VCC']]],run(.12,{channelB:'device'})),
  ujt:()=>E('Unijuntura · oscilador de relajación','El capacitor de 100 nF se carga con 10 kΩ hasta el disparo y se descarga por el emisor. En B1 aparece un pulso por ciclo.','E B2 B1',[V(12,'VCC'),R(10000,'VCC','E'),C(1e-7,'E','0'),R(470,'VCC','B2'),R(47,'B1','0')],run(.006,{steps:2000,channelB:'last'})),
  put:()=>E('PUT · oscilador lento','El divisor de la puerta fija el disparo en la mitad de la alimentación. El capacitor de 100 nF se carga con 470 kΩ.','A G K',[V(12,'VCC'),R(470000,'VCC','A'),C(1e-7,'A','0'),R(10000,'VCC','G'),R(10000,'G','0'),R(22,'K','0')],run(.2,{steps:2000,channelB:'last'})),
  // ---- Converter controllers
  uc3842:()=>E('UC3843 · elevador de 12 V a 18 V','Control por corriente: la llave se abre cuando la caída en 0,2 Ω alcanza lo que pide COMP. RT de 10 kΩ y CT de 1,8 nF dan 95 kHz.','COMP FB CS RC REF VCC G 0',[V(12,'VCC',strong),R(10000,'REF','RC'),C(1.8e-9,'RC','0'),['inductor',4.7e-5,['VCC','SW'],strong],['nmos',3,['SW','G','S'],{transconductance:20,...strong}],['resistor',.2,['S','0'],strong],R(1000,'S','CS'),C(1e-10,'CS','0'),['schottky',.4,['SW','OUT'],strong],['electrolytic',1e-4,['OUT','0'],{ic:12}],R(62000,'OUT','FB'),R(10000,'FB','0'),R(47000,'FB','X'),C(4.7e-9,'X','COMP'),['resistor',36,['OUT','0'],strong]],run(.004,{steps:800,channelB:'last'}),{onVoltage:8.4,offVoltage:7.6}),
  tl494:()=>E('TL494 · reductor de 12 V a 5 V','Los dos transistores internos trabajan juntos como llave. El primer amplificador compara la salida con REF.','OUT N COMP 0 CT RT 0 VCC 0 REF REF 0 VCC VCC SW SW',[V(12,'VCC',strong),R(12000,'RT','0'),C(1.8e-9,'CT','0'),R(4700,'REF','N'),C(1e-9,'REF','N'),R(120000,'N','COMP'),['schottky',.4,['0','SW']],['inductor',1e-3,['SW','OUT'],strong],['electrolytic',4.7e-5,['OUT','0']],['resistor',50,['OUT','0'],strong]],run(.004,{steps:800,channelB:'last'})),
  sg3525:()=>E('SG3525 · salidas para push-pull','El amplificador, conectado como seguidor, lleva a COMP la tensión del divisor y con ella el ancho de los pulsos. Las salidas alternan a 25 kHz tras el arranque suave.','COMP NI 0 - CT RT DIS SS REF VCC OB VCC 0 OA 0 COMP',[V(12,'VCC'),R(5600,'RT','0'),C(4.7e-9,'CT','0'),R(100,'CT','DIS'),R(12000,'REF','NI'),R(10000,'NI','0'),C(1e-8,'SS','0'),C(1e-9,'COMP','0'),R(1000,'OB','0'),R(1000,'OA','0')],run(.002,{steps:1000,channelB:'last'})),
  gatedriver:()=>E('Medio puente con bootstrap','Un solo reloj maneja las dos llaves en contrafase. El capacitor de 100 nF alimenta la puerta superior cuando la salida sube a 24 V.','VCC CK CK 0 VB HO SW LO',[V(12,'VCC'),V(24,'BUS',strong),lit(5,20000,'CK'),['diode',.7,['VCC','VB']],C(1e-7,'VB','SW'),['nmos',3,['BUS','HO','SW'],{transconductance:10,...strong}],['nmos',3,['SW','LO','0'],{transconductance:10,...strong}],['inductor',1e-3,['SW','OUT'],strong],['resistor',24,['OUT','0'],strong]],run(.0004,{steps:1000,channelB:'last'}),{inputMode:1}),
  offline:()=>E('Fuente flyback de red · 5 V aislados','Un regulador de la familia TinySwitch desde 155 V rectificados. El optoacoplador lleva EN a masa cuando la salida llega a 5 V, y esos ciclos se saltean.','BP EN D 0',[V(155,'BUS',strong),C(1e-7,'BP','0'),['transformer',20,['BUS','D','0','SA'],{primaryInductance:1e-3,coupling:.998,windingResistance:.05,ratings:{maxPower:50}}],['diode',.7,['D','CL'],{ratings:{maxCurrent:5,reverseVoltage:800}}],['zener',150,['BUS','CL'],{ratings:{maxPower:20,maxCurrent:5}}],['schottky',.4,['SA','OUT'],{ratings:{maxCurrent:20,reverseVoltage:100}}],['electrolytic',1.5e-4,['OUT','0'],strong],R(100,'OUT','LA'),['zener',3.9,['0','LK']],['optocoupler',100,['LA','LK','EN','0']],['resistor',10,['OUT','0'],strong]],run(.0016,{steps:320,channelB:'last'}),{ratings:{maxPower:20}}),
  cd4046:()=>E('CD4046 · PLL','El oscilador persigue a un reloj de 3 kHz. El comparador PC2 corrige la tensión de control hasta igualar frecuencia y fase.','SIG VCO CTL 0 CA CB R1 - VCC 0 - PC2 - VCO -',[power,lit(5,3000,'SIG'),C(1e-8,'CA','CB'),R(10000,'R1','0'),R(22000,'PC2','CTL'),R(4700,'CTL','Z'),C(1e-7,'Z','0')],run(.03,{steps:2000,channelB:'device'})),
  cd4047:()=>E('CD4047 · astable de 227 Hz','Con ASTABLE en alto oscila solo. R de 100 kΩ y C de 10 nF dan un período de 4,4 ms en Q, con ciclo del 50 %.','C1 R1 RC VCC VCC 0 0 0 VCC 0 - Q -',[power,R(100000,'R1','RC'),C(1e-8,'C1','RC'),R(10000,'Q','0')],run(.02,{steps:1000,channelB:'device'})),
  // ---- Converters
  mcp3008:()=>E('MCP3008 · leer un potenciómetro por SPI','El sketch pide el canal 0 en tres bytes y muestra el resultado de 10 bits en el monitor serie.','POT T1 0 0 0 0 0 0 VCC VCC 0 SCK MISO MOSI CS 0',[power,['pot',10000,['VCC','0','POT'],{position:.4}],V(1,'T1'),spi(`int leer(int canal) {\n  digitalWrite(10, LOW);\n  SPI.transfer(1);\n  byte alto = SPI.transfer((8 + canal) << 4);\n  byte bajo = SPI.transfer(0);\n  digitalWrite(10, HIGH);\n  return ((alto & 3) << 8) | bajo;\n}\n\n`,'','  Serial.print(leer(0));\n  Serial.print(" ");\n  Serial.println(leer(1));\n  delay(10);\n')],run(.03)),
  ads1115:()=>E('ADS1115 · 16 bits por I2C','Mide 1,2 V con un fondo de escala de 4,096 V: cada paso vale 125 µV.','IN 0 0 0 0 VCC 0 SDA SCL -',[power,V(1.2,'IN'),...PULL,wire('','  // Canal 0 contra masa, 4,096 V, una conversión a 860 por segundo.\n  Wire.beginTransmission(0x48);\n  Wire.write(1);\n  Wire.write(0xC3);\n  Wire.write(0xE3);\n  Wire.endTransmission();\n  delay(2);\n  Wire.beginTransmission(0x48);\n  Wire.write(0);\n  Wire.endTransmission();\n  Wire.requestFrom(0x48, 2);\n  int valor = Wire.read() << 8;\n  valor |= Wire.read();\n  Serial.println(valor * 0.000125, 4);\n  delay(10);\n')],run(.03)),
  hx711:()=>E('HX711 · celda de carga','Un puente de 350 Ω desequilibrado entrega unos milivoltios, y el sketch desplaza los 24 bits del resultado.','P M 0 0 VCC 0 SCK DT',[power,R(351,'VCC','M'),R(349,'M','0'),R(349,'VCC','P'),R(351,'P','0'),uno({3:'DT',4:'SCK'},`
long leer() {
  while (digitalRead(3)) delay(1);
  long v = 0;
  for (int i = 0; i < 24; i++) {
    digitalWrite(4, HIGH);
    delayMicroseconds(1);
    v = (v << 1) | digitalRead(3);
    digitalWrite(4, LOW);
    delayMicroseconds(1);
  }
  digitalWrite(4, HIGH);
  delayMicroseconds(1);
  digitalWrite(4, LOW);
  if (v & 0x800000L) v |= 0xFF000000L;
  return v;
}

void setup() {
  Serial.begin(9600);
  pinMode(4, OUTPUT);
  pinMode(3, INPUT);
}

void loop() {
  Serial.println(leer());
}`)],run(.2),{sampleRate:80}),
  mcp4922:()=>E('MCP4922 · rampa por SPI','El sketch escribe un código creciente de 12 bits y la salida A sube en escalones hasta VREF.','VCC CS SCK MOSI 0 0 VCC OUT 0 - VCC',[power,R(10000,'OUT','0'),spi('int codigo = 0;\n\n','','  digitalWrite(10, LOW);\n  SPI.transfer16(0x3000 | codigo);\n  digitalWrite(10, HIGH);\n  codigo = (codigo + 256) % 4096;\n  delay(1);\n')],run(.02,{channelB:'last'})),
  mcp4725:()=>E('MCP4725 · escalones por I2C','La salida alterna entre un cuarto y tres cuartos de la alimentación.','VCC 0 SDA SCL 0 OUT',[power,R(10000,'OUT','0'),...PULL,wire('','  escribir(1024);\n  delay(5);\n  escribir(3072);\n  delay(5);\n','void escribir(int codigo) {\n  Wire.beginTransmission(0x60);\n  Wire.write(codigo >> 8);\n  Wire.write(codigo & 255);\n  Wire.endTransmission();\n}\n\n')],run(.03)),
  // ---- Memories
  i2ceeprom:()=>E('24LC256 · guardar y leer','El sketch graba cuatro bytes, espera a que la memoria vuelva a contestar y los lee de nuevo.','0 0 0 0 VCC 0 SCL SDA',[power,...PULL,wire(`  Wire.beginTransmission(0x50);
  Wire.write(0);
  Wire.write(16);
  for (int i = 1; i <= 4; i++) Wire.write(i * 11);
  Wire.endTransmission();
  // Mientras graba no contesta su dirección.
  int intentos = 0;
  do_esperar(intentos);
  Wire.beginTransmission(0x50);
  Wire.write(0);
  Wire.write(16);
  Wire.endTransmission();
  Wire.requestFrom(0x50, 4);
  while (Wire.available()) Serial.println(Wire.read());
`,'  delay(1000);\n',`void do_esperar(int n) {
  Wire.beginTransmission(0x50);
  while (Wire.endTransmission() != 0) {
    delay(1);
    Wire.beginTransmission(0x50);
  }
}

`).map((x,i)=>i===3?{firmware:x.firmware.replace(/  int intentos = 0;\n/,'').replace('do_esperar(intentos)','esperar()').replace('void do_esperar(int n)','void esperar()')}:x)],run(.02)),
  spimemory:()=>E('25LC256 · memoria SPI','Habilita la escritura, graba dos bytes, consulta el estado hasta que termina y los vuelve a leer.','CS MISO VCC 0 VCC VCC SCK MOSI',[power,spi(`byte orden(int codigo) {
  digitalWrite(10, LOW);
  SPI.transfer(codigo);
  byte r = SPI.transfer(0);
  digitalWrite(10, HIGH);
  return r;
}

`,`  digitalWrite(10, LOW);
  SPI.transfer(6);
  digitalWrite(10, HIGH);
  digitalWrite(10, LOW);
  SPI.transfer(2);
  SPI.transfer16(300);
  SPI.transfer(77);
  SPI.transfer(88);
  digitalWrite(10, HIGH);
  while (orden(5) & 1) delay(1);
  digitalWrite(10, LOW);
  SPI.transfer(3);
  SPI.transfer16(300);
  Serial.println(SPI.transfer(0));
  Serial.println(SPI.transfer(0));
  digitalWrite(10, HIGH);
`,'  delay(1000);\n')],run(.01)),
  parmemory:()=>E('62256 como tabla de datos','Dos relojes recorren las cuatro primeras direcciones, cargadas con 01, 02, 04 y 08: la salida en alto se desplaza.','A B 0 0 0 0 0 0 0 0 0 0 0 0 0 D0 D1 D2 D3 - - - - 0 0 VCC VCC 0',[power,lit(5,20,'A'),lit(5,10,'B'),...[0,1,2,3].map(i=>R(10000,'D'+i,'0'))],run(.2,{channelB:'last'}),{contents:'01020408',writable:0}),
  // ---- Sensors
  ds18b20:()=>E('DS18B20 · temperatura por un hilo','El sketch busca el sensor, pide una conversión y espera los 94 ms que tarda con 9 bits.','0 DQ VCC',[power,R(4700,'VCC','DQ'),uno({2:'DQ'},`
#include <OneWire.h>
#include <DallasTemperature.h>

OneWire hilo(2);
DallasTemperature sensores(&hilo);

void setup() {
  Serial.begin(9600);
  sensores.begin();
  sensores.setResolution(9);
}

void loop() {
  sensores.requestTemperatures();
  Serial.println(sensores.getTempCByIndex(0));
  delay(1000);
}`)],run(.18),{value:23.5}),
  dht:()=>E('DHT22 · temperatura y humedad','El micro despierta al sensor y mide la duración de 40 pulsos en la misma línea.','VCC D 0',[power,R(10000,'VCC','D'),uno({2:'D'},`
#include <DHT.h>

DHT dht(2, DHT22);

void setup() {
  Serial.begin(9600);
  dht.begin();
}

void loop() {
  delay(20);
  Serial.println(dht.readTemperature());
  Serial.println(dht.readHumidity());
  delay(2000);
}`)],run(.05)),
  i2ctemp:()=>E('LM75 · temperatura por I2C','Dos bytes traen la temperatura con pasos de medio grado.','SDA SCL OS 0 VCC 0 0 0',[power,...PULL,R(10000,'VCC','OS'),wire('','  Wire.requestFrom(0x48, 2);\n  int v = Wire.read() << 8;\n  v |= Wire.read();\n  Serial.println(v / 256.0);\n  delay(20);\n')],run(.04)),
  si7021:()=>E('Si7021 · humedad y temperatura','Pide cada medición, espera a que termine y convierte los 16 bits con las fórmulas del fabricante.','VCC 0 SDA SCL',[power,...PULL,wire('','  Serial.println(medir(0xF3) * 175.72 / 65536 - 46.85);\n  Serial.println(medir(0xF5) * 125.0 / 65536 - 6);\n  delay(1000);\n','unsigned int medir(int orden) {\n  Wire.beginTransmission(0x40);\n  Wire.write(orden);\n  Wire.endTransmission();\n  delay(25);\n  Wire.requestFrom(0x40, 3);\n  unsigned int v = Wire.read() << 8;\n  return v | Wire.read();\n}\n\n')],run(.07)),
  rtc:()=>E('DS3231 · hora por I2C','Lee segundos, minutos y horas, que el reloj guarda en BCD. SQW late una vez por segundo.','VCC 0 - SDA SCL SQW',[power,...PULL,R(10000,'VCC','SQW'),wire('','  Wire.beginTransmission(0x68);\n  Wire.write(0);\n  Wire.endTransmission();\n  Wire.requestFrom(0x68, 3);\n  int s = decimal(Wire.read());\n  int m = decimal(Wire.read());\n  int h = decimal(Wire.read());\n  Serial.print(h);\n  Serial.print(":");\n  Serial.print(m);\n  Serial.print(":");\n  Serial.println(s);\n  delay(1000);\n','int decimal(int b) {\n  return (b >> 4) * 10 + (b & 15);\n}\n\n')],run(2.2,{steps:400})),
  mpu6050:()=>E('MPU6050 · inclinación','Despierta al sensor y calcula las aceleraciones en g.','VCC 0 0 SDA SCL -',[power,...PULL,wire('  Wire.beginTransmission(0x68);\n  Wire.write(0x6B);\n  Wire.write(0);\n  Wire.endTransmission();\n','  Wire.beginTransmission(0x68);\n  Wire.write(0x3B);\n  Wire.endTransmission(false);\n  Wire.requestFrom(0x68, 6);\n  for (int i = 0; i < 3; i++) {\n    int v = Wire.read() << 8;\n    v |= Wire.read();\n    Serial.println(v / 16384.0);\n  }\n  delay(20);\n')],run(.03),{accelerationX:.5,accelerationZ:.87}),
  hcsr04:()=>E('HC-SR04 · medir distancia','Un pulso en TRIG lanza el ultrasonido y pulseIn mide el eco: 58 µs por centímetro.','VCC TR EC 0',[power,uno({8:'TR',9:'EC'},`
void setup() {
  Serial.begin(9600);
  pinMode(8, OUTPUT);
  pinMode(9, INPUT);
}

void loop() {
  digitalWrite(8, HIGH);
  delayMicroseconds(10);
  digitalWrite(8, LOW);
  long us = pulseIn(9, HIGH);
  Serial.println(us * 0.0343 / 2);
  delay(20);
}`)],run(.06)),
  // ---- Port expanders
  pcf8574:()=>E('PCF8574 · más pines por I2C','P0 a P3 son salidas y mueven un 1; P4 lee una entrada.','0 0 0 SDA SCL - VCC 0 Q0 Q1 Q2 Q3 IN - - -',[power,...PULL,...[0,1,2,3].map(i=>R(100000,'Q'+i,'0')),lit(5,40,'IN'),wire('','  for (int i = 0; i < 4; i++) {\n    Wire.beginTransmission(0x20);\n    Wire.write(0xF0 | (1 << i));\n    Wire.endTransmission();\n    Wire.requestFrom(0x20, 1);\n    Serial.println((Wire.read() >> 4) & 1);\n    delay(5);\n  }\n')],run(.05)),
  mcp23017:()=>E('MCP23017 · 16 pines por I2C','El puerto A queda como salida y cuenta en binario.','SDA SCL 0 0 0 VCC VCC 0 A0 A1 A2 A3 - - - - - - - - - - - -',[power,...PULL,...[0,1,2,3].map(i=>R(10000,'A'+i,'0')),wire('  escribir(0x00, 0);\n','  escribir(0x12, cuenta);\n  cuenta++;\n  delay(3);\n','byte cuenta = 0;\n\nvoid escribir(int registro, int valor) {\n  Wire.beginTransmission(0x20);\n  Wire.write(registro);\n  Wire.write(valor);\n  Wire.endTransmission();\n}\n\n')],run(.05)),
 };
}
