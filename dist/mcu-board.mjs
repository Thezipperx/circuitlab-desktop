// Educational electrical board maps. Terminal indices of existing projects stay stable.
const unoNames=['5V','3V3','GND','RESET','A0','A1','A2','A3','A4/SDA','A5/SCL','D0/RX','D1/TX','D2','D3/PWM','D4','D5/PWM','D6/PWM','D7','D8','D9/PWM','D10/SS','D11/MOSI','D12/MISO','D13/SCK'];
const espNames=['3V3','GND','EN','VP/36','VN/39','IO34','IO35','IO32','IO33','IO25','IO26','IO27','IO23','IO22/SCL','TX0','RX0','IO21/SDA','IO19','IO18','IO5','IO17','IO16','IO4','IO2','IO0','IO12','IO13','IO14','IO15','5V','GND'];
const espGpio=[null,null,null,36,39,34,35,32,33,25,26,27,23,22,1,3,21,19,18,5,17,16,4,2,0,12,13,14,15,null,null];
export const boardPins={arduino:unoNames.map((name,index)=>({name,index,gpio:index>=10?index-10:index>=4?index+10:null})),esp32:espNames.map((name,index)=>({name,index,gpio:espGpio[index]}))};
for(const p of boardPins.arduino){const left=p.index<10;p.x=left?-60:60;p.y=(p.index-(left?0:10)-(left?9:13)/2)*20;}
for(const p of boardPins.esp32){if(p.index<24){p.x=p.index<12?-60:60;p.y=(p.index%12-5.5)*20;}else{p.x=p.index%2===0?-60:60;p.y=150+Math.floor((p.index-24)/2)*20;}}
// Boards added later. Each terminal is "name" or "name=GPIO number used by the sketch".
const numbered=(prefix,from,to,offset=0)=>Array.from({length:to-from+1},(_,i)=>`${prefix}${from+i}=${from+i+offset}`);
const layouts={
 arduinomega:[['5V','3V3','GND','RESET',...numbered('A',0,15,54),...numbered('D',0,17)],numbered('D',18,53)],
 arduinomicro:[['5V','3V3','GND','RESET',...numbered('A',0,5,18)],numbered('D',0,13)],
 atmega328:[['VCC','GND','RESET','AVCC','AREF','PC0/A0=14','PC1/A1=15','PC2/A2=16','PC3/A3=17','PC4/A4=18','PC5/A5=19','PB6=20','PB7=21'],['PD0/D0=0','PD1/D1=1','PD2/D2=2','PD3/D3=3','PD4/D4=4','PD5/D5=5','PD6/D6=6','PD7/D7=7','PB0/D8=8','PB1/D9=9','PB2/D10=10','PB3/D11=11','PB4/D12=12','PB5/D13=13']],
 attiny85:[['VCC','GND','RESET'],['PB0=0','PB1=1','PB2=2','PB3=3','PB4=4']],
 esp8266:[['3V3','GND','RST','VIN','A0=17','D0/16=16','D1/5=5','D2/4=4','D3/0=0'],['D4/2=2','D5/14=14','D6/12=12','D7/13=13','D8/15=15','TX/1=1','RX/3=3']],
 pico:[['3V3','GND','RUN','VSYS','GP26/A0=26','GP27/A1=27','GP28/A2=28',...numbered('GP',0,7)],numbered('GP',8,22)],
 bluepill:[['3V3','GND','NRST','5V',...numbered('PA',0,15)],[...numbered('PB',0,1,16),...numbered('PB',3,15,16),'PC13=45','PC14=46','PC15=47']],
 esp32c3:[['3V3','GND','EN','5V',...numbered('IO',0,5)],[...numbered('IO',6,10),...numbered('IO',18,21)]],
 esp32s3:[['3V3','GND','EN','5V',...numbered('IO',0,16)],[...numbered('IO',17,21),...numbered('IO',35,48)]],
};
for(const [type,banks]of Object.entries(layouts)){
 let index=0;
 boardPins[type]=banks.flatMap((bank,side)=>bank.map((text,row)=>{const [name,gpio]=text.split('=');return {name,index:index++,gpio:gpio===undefined?null:Number(gpio),x:side?60:-60,y:(row-(bank.length-1)/2)*20};}));
}
const span=(from,to)=>Array.from({length:to-from+1},(_,i)=>from+i),gpiosOf=type=>boardPins[type].map(p=>p.gpio).filter(Number.isInteger),analog=(first,count)=>Object.fromEntries(span(0,count-1).map(n=>['A'+n,first+n]));
// `avr` boards have 16-bit integers and measure against their supply; `ledc` ones offer the
// ESP32 PWM functions. analogNames are the A0… constants, and analogRead(0) means A0 there.
const avr={voltage:5,adcBits:10,pwmBits:8,inputOnly:[],dacPins:[],powerPins:[0],groundPins:[2],resetPin:3,avr:true,resistance:25,consumption:.01,regulator:{output:1},pwmFrequency:490};
const arm={voltage:3.3,pwmBits:8,inputOnly:[],dacPins:[],powerPins:[0,3],groundPins:[1],resetPin:2,resistance:40,consumption:.03,regulator:{input:3},pwmFrequency:1000};
export const boardSpecs={
 arduino:{name:'Arduino Uno',voltage:5,adcBits:10,pwmBits:8,gpios:Array.from({length:20},(_,i)=>i),analogPins:[14,15,16,17,18,19],pwmPins:[3,5,6,9,10,11],inputOnly:[],dacPins:[],powerPins:[0],groundPins:[2],resetPin:3,ledPin:13,avr:true,resistance:25,consumption:.01,regulator:{output:1},pwmFrequency:490,fastPwm:[5,6],analogNames:analog(14,6),label:'UNO',light:'L · D13'},
 esp32:{name:'ESP32 Dev Module (WROOM-32)',voltage:3.3,adcBits:12,pwmBits:8,gpios:espGpio.filter(Number.isInteger),analogPins:[0,2,4,12,13,14,15,25,26,27,32,33,34,35,36,39],pwmPins:espGpio.filter(p=>Number.isInteger(p)&&p<34),inputOnly:[34,35,36,39],dacPins:[25,26],powerPins:[0,29],groundPins:[1,30],resetPin:2,ledPin:2,ledc:true,resistance:40,consumption:.08,regulator:{input:29},pwmFrequency:490,analogNames:{},label:'ESP32',light:'GPIO2'},
 arduinomega:{...avr,name:'Arduino Mega 2560',label:'MEGA',gpios:gpiosOf('arduinomega'),analogPins:span(54,69),analogNames:analog(54,16),pwmPins:[...span(2,13),44,45,46],fastPwm:[4,13],ledPin:13,light:'L · D13',consumption:.05},
 arduinomicro:{...avr,name:'Arduino Leonardo / Micro',label:'MICRO',gpios:gpiosOf('arduinomicro'),analogPins:span(18,23),analogNames:analog(18,6),pwmPins:[3,5,6,9,10,11,13],fastPwm:[3,11],ledPin:13,light:'L · D13',consumption:.03},
 atmega328:{...avr,name:'ATmega328P',label:'ATmega328',gpios:gpiosOf('atmega328'),analogPins:span(14,19),analogNames:analog(14,6),pwmPins:[3,5,6,9,10,11],fastPwm:[5,6],groundPins:[1],resetPin:2,regulator:null,linked:[3],ledPin:13,light:'D13 (PB5)'},
 attiny85:{...avr,name:'ATtiny85',label:'ATtiny85',gpios:span(0,4),analogPins:[2,3,4],analogNames:{A1:2,A2:4,A3:3},pwmPins:[0,1,4],fastPwm:[],groundPins:[1],resetPin:2,regulator:null,ledPin:1,light:'PB1',consumption:.005},
 esp8266:{...arm,name:'ESP8266 (NodeMCU, D1 mini)',label:'ESP8266',adcBits:10,gpios:gpiosOf('esp8266'),analogPins:[17],analogNames:{A0:17},inputOnly:[17],pwmPins:[0,1,2,3,4,5,12,13,14,15,16],ledPin:2,light:'GPIO2',consumption:.07},
 pico:{...arm,name:'Raspberry Pi Pico',label:'PICO',adcBits:10,gpios:[...gpiosOf('pico'),25],analogPins:[26,27,28],analogNames:analog(26,3),pwmPins:[...span(0,22),25,...span(26,28)],ledPin:25,light:'GP25'},
 bluepill:{...arm,name:'STM32F103 (Blue Pill)',label:'STM32F103',adcBits:10,gpios:gpiosOf('bluepill'),analogPins:[...span(0,7),16,17],analogNames:{...analog(0,8),A8:16,A9:17,...Object.fromEntries(boardPins.bluepill.filter(p=>p.gpio!==null).map(p=>[p.name,p.gpio]))},pwmPins:[...span(0,3),6,7,...span(8,11),15,16,17,...span(19,25)],ledPin:45,light:'PC13'},
 esp32c3:{...arm,name:'ESP32-C3',label:'ESP32-C3',ledc:true,adcBits:12,gpios:gpiosOf('esp32c3'),analogPins:span(0,4),analogNames:analog(0,5),pwmPins:gpiosOf('esp32c3'),ledPin:8,light:'GPIO8',consumption:.06},
 esp32s3:{...arm,name:'ESP32-S3',label:'ESP32-S3',ledc:true,adcBits:12,gpios:gpiosOf('esp32s3'),analogPins:span(1,20),analogNames:analog(1,20),pwmPins:gpiosOf('esp32s3'),ledPin:48,light:'GPIO48',consumption:.08},
};
// Pins of the buses, [SDA, SCL] and [SS, MOSI, MISO, SCK], and the ones behind each interrupt
// number. Without a list, the interrupt has the number of its pin.
const buses={arduino:[[18,19],[10,11,12,13],[2,3]],atmega328:[[18,19],[10,11,12,13],[2,3]],arduinomega:[[20,21],[53,51,50,52],[2,3,21,20,19,18]],arduinomicro:[[2,3],null,[3,2,0,1,7]],attiny85:[[0,2],[3,1,0,2],[2]],esp32:[[21,22],[5,23,19,18]],esp8266:[[4,5],[15,13,12,14]],pico:[[4,5],[17,19,16,18]],bluepill:[[23,22],[4,7,6,5]],esp32c3:[[8,9],[7,6,5,4]],esp32s3:[[8,9],[10,11,13,12]]};
for(const [type,[i2c,spi,interrupts]]of Object.entries(buses))Object.assign(boardSpecs[type],{i2c,spi,...(interrupts?{interrupts}:{})});
// Serial ports, [RX, TX]. Serial goes through USB where it has no pins; the others can be moved in begin().
const usb=[null,null],uarts={arduino:[[0,1]],atmega328:[[0,1]],arduinomega:[[0,1],[19,18],[17,16],[15,14]],arduinomicro:[usb,[0,1]],attiny85:[usb],esp32:[[3,1],[26,27],[16,17]],esp8266:[[3,1],[null,2]],pico:[usb,[1,0],[5,4]],bluepill:[[10,9],[10,9],[3,2],[27,26]],esp32c3:[[20,21],[18,19]],esp32s3:[[44,43],[15,16],[19,20]]};
for(const [type,list]of Object.entries(uarts))boardSpecs[type].uarts=list;
boardSpecs.esp8266.pinNames=Object.fromEntries([16,5,4,0,2,14,12,13,15].map((gpio,n)=>['D'+n,gpio]));
for(const [type,b] of Object.entries(boardSpecs)){b.gpioToTerminal=Object.fromEntries(boardPins[type].filter(p=>p.gpio!==null).map(p=>[p.gpio,p.index]));b.supplyTerminal=b.powerPins[0];b.groundTerminal=b.groundPins[0];b.resetTerminal=b.resetPin;}
export const defaultSketches={arduino:`// Arduino: LED incorporado, D13.\nvoid setup() { pinMode(LED_BUILTIN, OUTPUT); }\nvoid loop() {\n  digitalWrite(LED_BUILTIN, HIGH);\n  delay(500);\n  digitalWrite(LED_BUILTIN, LOW);\n  delay(500);\n}\n`,esp32:`// ESP32 Dev Module: LED en GPIO2.\nvoid setup() { pinMode(2, OUTPUT); }\nvoid loop() {\n  digitalWrite(2, HIGH);\n  delay(500);\n  digitalWrite(2, LOW);\n  delay(500);\n}\n`};
const PICO_NOTE='También se programa en C con el SDK de la Pico: interrupciones, PWM, I²C, SPI, PIO y DMA, con sus tiempos.';
const MEGA_NOTE='No incluye bibliotecas ajenas a las API soportadas.',CHIP_NOTE='También ejecuta programas para el chip mismo: C con registros, ensamblador y .hex, con sus ciclos, y sketches que usan registros.',IDF_NOTE='También se programa en C con ESP-IDF, con FreeRTOS y sus controladores.';
export const addedBoards=Object.keys(layouts);
for(const type of addedBoards)defaultSketches[type]=`// ${boardSpecs[type].name}: LED en ${boardSpecs[type].light}.\nvoid setup() { pinMode(LED_BUILTIN, OUTPUT); }\nvoid loop() {\n  digitalWrite(LED_BUILTIN, HIGH);\n  delay(500);\n  digitalWrite(LED_BUILTIN, LOW);\n  delay(500);\n}\n`;
// What a chip takes from its supply while it sleeps, from the data sheets: idle by its clock, in A/Hz, and stopped. A development
// board keeps what the rest of it takes. For an ESP32 they are those of its module, without the USB of a development board.
const sleepers={arduino:{chip:.009},arduinomega:{chip:.02,idle:3.4e-10},arduinomicro:{chip:.015,idle:2.5e-10},atmega328:{},attiny85:{},esp32:{light:8e-4,deep:1e-5},esp32c3:{light:1.3e-4,deep:5e-6},esp32s3:{light:2.4e-4,deep:8e-6}};
/** What its makers call each level of sleep. An ESP32 has two. */
export const sleepName=(level,esp=false)=>esp?level>2?'sueño profundo (deep sleep)':'sueño liviano (light sleep)':['','reposo (idle)','sin ruido para el ADC','apagado (power-down)','ahorro (power-save)'][level]||'espera (standby)';
/** The current of a board whose chip sleeps, from what it takes awake. `level` is 1 for idle, 2 without the clock of its units, and more for the deeper ones. */
export function sleepCurrent(type,level,awake,{clock=16e6,guarded=false}={}){
 const b=sleepers[type];if(!b||!level)return awake;if(b.deep)return Math.min(awake,level>2?b.deep:b.light);
 const idle=clock*(b.idle||1.5e-10),rest=b.chip?Math.max(0,awake-b.chip):0;return Math.min(awake,rest+(level===1?idle:level===2?idle*.4:level>6?2e-4:1e-7)+(guarded&&level>2?6e-6:0));
}
const about={arduinomega:'54 pines digitales, 16 entradas analógicas y 15 PWM.',arduinomicro:'ATmega32U4 a 5 V, con 6 entradas analógicas y 7 PWM. Sin USB.',atmega328:'El chip del Arduino Uno suelto: los pines siguen la numeración de Arduino. AVCC está unido a VCC.',attiny85:'Cinco pines utilizables, con PWM en 0, 1 y 4, y ADC en A1, A2 y A3. No tiene puerto serie: Serial solo se ve en el monitor; para conectar usá SoftwareSerial.',esp8266:'GPIO de 3,3 V y una entrada analógica de 10 bits, con el divisor de la placa hasta 3,3 V. Sin Wi-Fi.',pico:'RP2040 a 3,3 V con ADC en GP26 a GP28. El LED de la placa es GP25. En C con el SDK tiene además PIO y DMA. Sin el segundo núcleo.',bluepill:'STM32F103 con nombres PA0, PB1 o PC13 en el sketch. ADC en PA0 a PA7, PB0 y PB1.',esp32c3:'GPIO de 3,3 V, ADC de 12 bits en IO0 a IO4 y PWM LEDC. Sin Wi-Fi ni Bluetooth.',esp32s3:'GPIO de 3,3 V, ADC de 12 bits en IO1 a IO20 y PWM LEDC. Sin Wi-Fi ni Bluetooth.'};
const limit=(label,value,unit,min=Number.MIN_VALUE)=>({label,value,unit,min,max:1e12,integer:false});
export const boardDefinitions=Object.fromEntries(addedBoards.map(type=>[type,{summary:`${boardSpecs[type].name}. ${about[type]} Ejecuta sketches con sintaxis Arduino. ${boardSpecs[type].avr?CHIP_NOTE:boardSpecs[type].ledc?IDF_NOTE:type==='pico'?PICO_NOTE:MEGA_NOTE}`,fields:{...(boardSpecs[type].avr?{clock:{label:'Reloj del chip (C, ensamblador, .hex y registros)',value:type==='attiny85'?8e6:16e6,unit:'Hz',min:32768,max:20e6,integer:false}}:{}),outputResistance:limit('Resistencia de salida GPIO',boardSpecs[type].resistance,'Ω'),quiescentCurrent:limit(boardSpecs[type].avr||boardSpecs[type].ledc?'Consumo propio, despierto':'Consumo en reposo',boardSpecs[type].consumption,'A',0)}}]));
export const boardCatalog=addedBoards.map(type=>({type,name:boardSpecs[type].name,category:'Microcontroladores',symbol:'box',value:boardSpecs[type].voltage,unit:'V',prefix:'U'}));
