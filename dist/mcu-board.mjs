// Educational electrical board maps. Terminal indices of existing projects stay stable.
const unoNames=['5V','3V3','GND','RESET','A0','A1','A2','A3','A4/SDA','A5/SCL','D0/RX','D1/TX','D2','D3/PWM','D4','D5/PWM','D6/PWM','D7','D8','D9/PWM','D10/SS','D11/MOSI','D12/MISO','D13/SCK'];
const espNames=['3V3','GND','EN','VP/36','VN/39','IO34','IO35','IO32','IO33','IO25','IO26','IO27','IO23','IO22/SCL','TX0','RX0','IO21/SDA','IO19','IO18','IO5','IO17','IO16','IO4','IO2','IO0','IO12','IO13','IO14','IO15','5V','GND'];
const espGpio=[null,null,null,36,39,34,35,32,33,25,26,27,23,22,1,3,21,19,18,5,17,16,4,2,0,12,13,14,15,null,null];
export const boardPins={arduino:unoNames.map((name,index)=>({name,index,gpio:index>=10?index-10:index>=4?index+10:null})),esp32:espNames.map((name,index)=>({name,index,gpio:espGpio[index]}))};
for(const p of boardPins.arduino){const left=p.index<10;p.x=left?-60:60;p.y=(p.index-(left?0:10)-(left?9:13)/2)*20;}
for(const p of boardPins.esp32){if(p.index<24){p.x=p.index<12?-60:60;p.y=(p.index%12-5.5)*20;}else{p.x=p.index%2===0?-60:60;p.y=150+Math.floor((p.index-24)/2)*20;}}
export const boardSpecs={
 arduino:{name:'Arduino Uno',voltage:5,adcBits:10,pwmBits:8,gpios:Array.from({length:20},(_,i)=>i),analogPins:[14,15,16,17,18,19],pwmPins:[3,5,6,9,10,11],inputOnly:[],dacPins:[],powerPins:[0],groundPins:[2],resetPin:3,ledPin:13},
 esp32:{name:'ESP32 Dev Module (WROOM-32)',voltage:3.3,adcBits:12,pwmBits:8,gpios:espGpio.filter(Number.isInteger),analogPins:[0,2,4,12,13,14,15,25,26,27,32,33,34,35,36,39],pwmPins:espGpio.filter(p=>Number.isInteger(p)&&p<34),inputOnly:[34,35,36,39],dacPins:[25,26],powerPins:[0,29],groundPins:[1,30],resetPin:2,ledPin:2},
};
for(const [type,b] of Object.entries(boardSpecs)){b.gpioToTerminal=Object.fromEntries(boardPins[type].filter(p=>p.gpio!==null).map(p=>[p.gpio,p.index]));b.supplyTerminal=b.powerPins[0];b.groundTerminal=b.groundPins[0];b.resetTerminal=b.resetPin;}
export const defaultSketches={arduino:`// Arduino educativo: LED incorporado, D13.\nvoid setup() { pinMode(LED_BUILTIN, OUTPUT); }\nvoid loop() {\n  digitalWrite(LED_BUILTIN, HIGH);\n  delay(500);\n  digitalWrite(LED_BUILTIN, LOW);\n  delay(500);\n}\n`,esp32:`// ESP32 Dev Module educativo: LED en GPIO2.\nvoid setup() { pinMode(2, OUTPUT); }\nvoid loop() {\n  digitalWrite(2, HIGH);\n  delay(500);\n  digitalWrite(2, LOW);\n  delay(500);\n}\n`};
