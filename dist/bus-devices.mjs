// Converters, memories, sensors and port expanders that talk over SPI, I2C, 1-Wire or their
// own pulse trains. Every bit travels as a voltage on the pins: the parts sample the lines
// that the circuit gives them and answer by driving their own terminals.
import {answer,complete} from './device-core.mjs';
import {sameData} from './values.mjs';
import {lcdDefinitions,lcdPins,lcdCatalog,lcdParts} from './character-lcd.mjs';
import {oledDefinitions,oledPins,oledCatalog,oledParts} from './oled-display.mjs';

const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false,options=null)=>({label,value,unit,min,max,integer,...(options?{options}:{})});
const pin=(x,y,name)=>({x,y,name});
const chip=(left,right)=>[...left.map((name,i)=>pin(-60,(i-(left.length-1)/2)*20,name)),...right.map((name,i)=>pin(60,(i-(right.length-1)/2)*20,name))];
const names=(prefix,from,to)=>Array.from({length:to-from+1},(_,i)=>prefix+(from+i));
const idle=amps=>({quiescentCurrent:field('Consumo',amps,'A',0)});
const any=(label,value,unit,min,max,integer=false)=>field(label,value,unit,min,max,integer);

export const busDefinitions={
 ...lcdDefinitions,...oledDefinitions,
 mcp3008:{summary:'Conversor A/D de 8 canales por SPI (MCP3004/3008 de 10 bits, MCP3204/3208 de 12). La referencia es VREF. Admite canales simples y pares diferenciales.',fields:{resolution:field('Resolución',0,'',0,1,true,['10 bits (MCP300x)','12 bits (MCP320x)']),...idle(.0004)}},
 ads1115:{summary:'Conversor A/D de 4 canales por I2C con ganancia programable (ADS1115 de 16 bits, ADS1015 de 12). ADDR elige la dirección 0x48 a 0x4B. Respeta el tiempo de conversión. Sin el comparador de ALERT.',fields:{resolution:field('Modelo',0,'',0,1,true,['ADS1115 (16 bits)','ADS1015 (12 bits)']),...idle(.00015)}},
 hx711:{summary:'Conversor A/D de 24 bits para celdas de carga. DOUT baja cuando hay un dato y PD_SCK lo desplaza; los pulsos 25 a 27 eligen canal y ganancia. La referencia es VCC.',fields:{sampleRate:field('Muestras por segundo',10,'Hz'),...idle(.0015)}},
 mcp4922:{summary:'Conversor D/A doble de 12 bits por SPI (MCP4921, MCP4922). La salida es VREF·código/4096, o el doble con el bit de ganancia. LDAC̅ en bajo la actualiza.',fields:{internalReference:field('Referencia interna (0 usa VREF)',0,'V',0,10),outputResistance:field('Resistencia de salida',1,'Ω'),...idle(.00035)}},
 mcp4725:{summary:'Conversor D/A de 12 bits por I2C, dirección 0x60 o 0x61 según A0. La salida es VDD·código/4096. Arranca en la mitad de la escala.',fields:{baseAddress:field('Dirección con A0 en bajo',96,'',8,118,true),outputResistance:field('Resistencia de salida',1,'Ω'),...idle(.0002)}},
 i2ceeprom:{summary:'Memoria EEPROM por I2C (24LC256 y toda la serie 24xx). Dirección 0x50 más A2 A1 A0. Escribe por páginas y no contesta durante los 5 ms de grabación. Lo grabado dura mientras corre la simulación.',fields:{size:field('Capacidad',256,'kbit',1,1024,true),writeTime:field('Tiempo de grabación',.005,'s',0),...idle(.0004)}},
 spimemory:{summary:'Memoria por SPI: EEPROM 25LC, SRAM 23LC o flash W25Q. Usa los comandos comunes de lectura, escritura, habilitación, estado e identificación. La flash solo baja bits: hay que borrar antes.',fields:{memoryKind:field('Tipo',0,'',0,2,true,['EEPROM (25LC)','SRAM (23LC)','Flash (W25Q)']),size:field('Capacidad',256,'kbit',1,131072,true),writeTime:field('Tiempo de grabación',.005,'s',0),...idle(.001)}},
 parmemory:{summary:'Memoria paralela de 32K × 8 (SRAM 62256, EEPROM 28C256, EPROM 27C256). CE̅ y OE̅ en bajo muestran el dato, y el flanco de subida de WE̅ lo guarda. Sin tiempos de acceso.',fields:{writable:field('Escritura',1,'',0,1,true,['No (ROM)','Sí']),outputResistance:field('Resistencia de salida',50,'Ω'),...idle(.001)}},
 ds18b20:{summary:'Sensor de temperatura 1-Wire DS18B20, con su identificación, el scratchpad con CRC y los 750 ms de conversión. DQ necesita una resistencia de 4,7 kΩ a la alimentación. Valor: temperatura.',fields:{serialNumber:field('Número de serie',1,'',1,281474976710655,true),conversionTime:field('Tiempo de conversión',.75,'s',0),...idle(.001)}},
 dht:{summary:'Sensor de temperatura y humedad DHT11 o DHT22. Contesta por un solo hilo cuando el micro lo despierta. Valor: temperatura.',fields:{model:field('Modelo',1,'',0,1,true,['DHT11','DHT22']),humidity:any('Humedad relativa',55,'%',0,100),...idle(.001)}},
 i2ctemp:{summary:'Sensor de temperatura I2C (LM75, TMP102), dirección 0x48 más A2 A1 A0. OS es de colector abierto y baja al superar el umbral. Valor: temperatura.',fields:{resolution:field('Formato',0,'',0,1,true,['LM75 (0,5 °C)','TMP102 (0,0625 °C)']),...idle(.0003)}},
 si7021:{summary:'Sensor de temperatura y humedad I2C (Si7021, HTU21D, SHT21), dirección 0x40, con byte de verificación. Valor: temperatura.',fields:{humidity:any('Humedad relativa',55,'%',0,100),...idle(.0002)}},
 rtc:{summary:'Reloj de tiempo real I2C (DS3231, DS1307), dirección 0x68, con registros en BCD y salida de 1 Hz en SQW. Avanza con el tiempo simulado. Valor: temperatura del DS3231.',fields:{clockModel:field('Modelo',0,'',0,1,true,['DS3231','DS1307']),startYear:any('Año inicial',2025,'',2000,2099,true),startMonth:any('Mes inicial',1,'',1,12,true),startDay:any('Día inicial',1,'',1,31,true),startHour:any('Hora inicial',12,'',0,23,true),startMinute:any('Minuto inicial',0,'',0,59,true),...idle(.0002)}},
 mpu6050:{summary:'Acelerómetro y giróscopo I2C MPU6050, dirección 0x68 o 0x69 según AD0. Arranca dormido: hay que escribir 0 en el registro 0x6B. Valor: temperatura.',fields:{accelerationX:any('Aceleración X',0,'g',-16,16),accelerationY:any('Aceleración Y',0,'g',-16,16),accelerationZ:any('Aceleración Z',1,'g',-16,16),rotationX:any('Giro X',0,'°/s',-2000,2000),rotationY:any('Giro Y',0,'°/s',-2000,2000),rotationZ:any('Giro Z',0,'°/s',-2000,2000),...idle(.0039)}},
 pcf8574:{summary:'Expansor de 8 entradas y salidas por I2C. Dirección 0x20 (0x38 en la versión A) más A2 A1 A0. Un 1 deja el pin como entrada con una corriente débil hacia arriba; INT̅ avisa los cambios.',fields:{baseAddress:field('Versión',0,'',0,1,true,['PCF8574 (0x20)','PCF8574A (0x38)']),outputResistance:field('Resistencia de salida en bajo',40,'Ω'),...idle(.00004)}},
 mcp23017:{summary:'Expansor de 16 entradas y salidas por I2C, dirección 0x20 más A2 A1 A0, con sentido, pull-ups y polaridad por pin. Sin interrupciones.',fields:{outputResistance:field('Resistencia de salida',60,'Ω'),...idle(.001)}},
 hcsr04:{summary:'Sensor de distancia por ultrasonido. Un pulso de 10 µs en TRIG lanza la medición y ECHO queda en alto lo que tarda el eco. Valor: distancia.',fields:{...idle(.002)}},
};
const I2C=['SDA','SCL'],A3=['A0','A1','A2'];
export const busPins={
 ...lcdPins,...oledPins,
 mcp3008:chip(names('CH',0,7),['VDD','VREF','AGND','CLK','DOUT','DIN','CS̅','DGND']),
 ads1115:chip([...names('AIN',0,3),'ADDR'],['VDD','GND','SDA','SCL','ALERT']),
 hx711:chip(['INA+','INA−','INB+','INB−'],['VCC','GND','SCK','DOUT']),
 mcp4922:chip(['VDD','CS̅','SCK','SDI','LDAC̅','VSS'],['VREFA','VOUTA','VREFB','VOUTB','SHDN̅']),
 mcp4725:chip(['VDD','VSS','SDA','SCL','A0'],['VOUT']),
 i2ceeprom:chip([...A3,'VSS'],['VCC','WP','SCL','SDA']),
 spimemory:chip(['CS̅','SO','WP̅','VSS'],['VCC','HOLD̅','SCK','SI']),
 parmemory:chip(names('A',0,14),[...names('D',0,7),'CE̅','OE̅','WE̅','VCC','GND']),
 ds18b20:chip(['GND','DQ','VDD'],[]),dht:chip(['VDD','DATA','GND'],[]),
 i2ctemp:chip([...I2C,'OS','GND'],['VCC',...A3]),si7021:chip(['VDD','GND'],I2C),
 rtc:chip(['VCC','GND','VBAT'],[...I2C,'SQW']),mpu6050:chip(['VCC','GND','AD0'],[...I2C,'INT']),
 pcf8574:chip([...A3,...I2C,'INT̅','VDD','VSS'],names('P',0,7)),
 mcp23017:chip([...I2C,...A3,'RST̅','VDD','VSS'],[...names('GPA',0,7),...names('GPB',0,7)]),
 hcsr04:chip(['VCC','TRIG','ECHO','GND'],[]),
};
const spec=(type,name,category,value,unit)=>({type,name,category,value,unit,prefix:'U',symbol:'box',model:'dynamic'});
const blank=item=>({...item,contents:''});
export const busCatalog=[
 ...lcdCatalog,...oledCatalog,
 spec('mcp3008','MCP3008 · ADC de 8 canales SPI','Conversores',5,'V nominal'),spec('ads1115','ADS1115 · ADC de 4 canales I2C','Conversores',5,'V nominal'),spec('hx711','HX711 · ADC para celda de carga','Conversores',5,'V nominal'),
 spec('mcp4922','MCP4922 · DAC doble SPI','Conversores',5,'V nominal'),spec('mcp4725','MCP4725 · DAC I2C','Conversores',5,'V nominal'),
 blank(spec('i2ceeprom','24LC256 · EEPROM I2C','Memorias',5,'V nominal')),blank(spec('spimemory','25LC256 · memoria SPI','Memorias',5,'V nominal')),blank(spec('parmemory','62256 · memoria paralela 32K × 8','Memorias',5,'V nominal')),
 spec('ds18b20','DS18B20 · temperatura 1-Wire','Sensores',25,'°C'),spec('dht','DHT22 · temperatura y humedad','Sensores',25,'°C'),spec('i2ctemp','LM75 · temperatura I2C','Sensores',25,'°C'),spec('si7021','Si7021 · temperatura y humedad I2C','Sensores',25,'°C'),
 spec('mpu6050','MPU6050 · acelerómetro y giróscopo','Sensores',25,'°C'),spec('hcsr04','HC-SR04 · distancia por ultrasonido','Sensores',50,'cm'),
 spec('rtc','DS3231 · reloj de tiempo real','Digitales',25,'°C'),spec('pcf8574','PCF8574 · expansor de 8 pines I2C','Digitales',5,'V nominal'),spec('mcp23017','MCP23017 · expansor de 16 pines I2C','Digitales',5,'V nominal'),
];
export const busTypes=Object.keys(busPins);
export const busLabels={mcp3008:'MCP3008',ads1115:'ADS1115',hx711:'HX711',mcp4922:'MCP4922',mcp4725:'MCP4725',i2ceeprom:'24LC256',spimemory:'25LC256',parmemory:'62256',ds18b20:'DS18B20',dht:'DHT',i2ctemp:'LM75',si7021:'Si7021',rtc:'RTC',mpu6050:'MPU6050',pcf8574:'PCF8574',mcp23017:'MCP23017',hcsr04:'HC-SR04'};
const known=new Map();
const defaults=type=>{let values=known.get(type);if(!values)known.set(type,values=Object.fromEntries(Object.entries(busDefinitions[type].fields).map(([key,f])=>[key,f.value])));return values;};

// ---- Bus slaves ------------------------------------------------------------------------------
const bcd=n=>Math.floor(n/10)*16+n%10,unbcd=b=>(b>>4)*10+(b&15);
const crc=(bytes,poly,reflected)=>{let c=0;for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=reflected?c&1?c>>1^poly:c>>1:c&128?(c<<1^poly)&255:c<<1;}return c;};
const word=n=>[n>>8&255,n&255];
// One I2C slave. `s.bus` is its position in the frame; `device` answers byte by byte.
function i2cSlave(s,line,sda,scl,device){
 const b=s.bus={phase:'idle',bits:0,shift:0,out:0,pull:false,acking:false,...s.bus},data=line.now(sda),clock=line.now(scl);
 if(clock&&line.before(scl)&&line.fall(sda)){Object.assign(b,{phase:'address',bits:0,shift:0,pull:false,acking:false});return;}
 if(clock&&line.before(scl)&&line.rise(sda)){if(b.phase!=='idle')device.stop?.(b.phase);Object.assign(b,{phase:'idle',pull:false,acking:false});return;}
 if(b.phase==='idle'||b.phase==='ignore')return;
 if(line.rise(scl)){
  if(b.phase==='read'){if(b.bits===9)b.more=!data;}
  else if(b.bits<8){b.shift=b.shift*2+(data?1:0);b.bits++;}
 }else if(line.fall(scl)){
  const next=()=>{b.out=device.read?device.read()&255:255;b.bits=1;b.pull=!(b.out&128);};
  if(b.phase==='read'){
   if(b.bits<8){b.pull=!(b.out>>7-b.bits&1);b.bits++;}
   else if(b.bits===8){b.pull=false;b.bits=9;b.more=false;}
   else if(b.more)next();else{b.phase='ignore';b.pull=false;}
  }else if(b.acking){
   b.acking=false;b.pull=false;b.bits=0;
   if(b.phase==='address'&&b.shift&1){b.phase='read';b.shift=0;next();}else{b.phase='write';b.shift=0;}
  }else if(b.bits===8){
   const ok=b.phase==='address'?device.match(b.shift>>1)&&device.begin?.(b.shift&1)!==false:device.write?device.write(b.shift)!==false:true;
   if(ok){b.acking=true;b.pull=true;}else{b.phase='ignore';b.pull=false;}
  }
 }
}
// Register file with an address pointer that advances, as most I2C sensors have.
const registers=(s,read,write)=>({begin:rw=>{if(!rw)s.first=true;},write:byte=>{if(s.first){s.pointer=byte;s.first=false;}else{write?.(s.pointer,byte);s.pointer=s.pointer+1&255;}},read:()=>{const v=read(s.pointer||0);s.pointer=(s.pointer||0)+1&255;return v;}});
// One SPI slave in modes 0 and 3: samples on the rising edge and shifts on the falling one.
function spiSlave(s,line,cs,sck,si,device){
 if(line.now(cs)){if(line.rise(cs))device.end?.(s.count||0);s.count=0;s.out=null;return;}
 if(line.fall(cs)||s.count===undefined){s.count=0;s.shift=0;s.out=null;device.start?.();}
 if(line.rise(sck)){s.shift=((s.shift||0)*2+(line.now(si)?1:0))%65536;s.count++;device.bit?.(s.count,line.now(si));}
 else if(line.fall(sck)&&s.count)s.out=device.next?device.next(s.count):null;
}
const contentAt=(c,at)=>{const t=c.contents;if(!t)return 255;const pair=t.slice(2*at,2*at+2);return pair.length===2?parseInt(pair,16):255;};
export function validateContents(value){if(typeof value!=='string'||value.length>131072||value.length%2||!/^[0-9a-fA-F]*$/.test(value))throw Error('Contenido inválido: escribí bytes en hexadecimal, hasta 64 KB.');return value;}

const memory=(c,s)=>({get:at=>s.cells?.[at]??contentAt(c,at),put:(at,byte)=>{s.cells={...s.cells,[at]:byte};}});
function rtcSeconds(c,s,time){return (s.base??Date.UTC(c.startYear,c.startMonth-1,c.startDay,c.startHour,c.startMinute)/1000)+time-(s.since??0);}
function rtcRegister(c,s,time,at){
 const now=Math.floor(rtcSeconds(c,s,time)+1e-6),t=new Date(now*1000);
 switch(at){case 0:return bcd(t.getUTCSeconds());case 1:return bcd(t.getUTCMinutes());case 2:return bcd(t.getUTCHours());case 3:return t.getUTCDay()+1;case 4:return bcd(t.getUTCDate());case 5:return bcd(t.getUTCMonth()+1);case 6:return bcd(t.getUTCFullYear()-2000);}
 if(c.clockModel===0&&(at===17||at===18)){const q=Math.round(c.value*4);return at===17?q>>2&255:(q&3)<<6;}
 return s.regs?.[at]??0;
}
function rtcWrite(c,s,time,at,byte){
 if(at>6){s.regs={...s.regs,[at]:byte};return;}
 const now=rtcSeconds(c,s,time),t=new Date(Math.floor(now+1e-6)*1000),v=unbcd(at===0?byte&127:at===2?byte&63:byte);
 [()=>t.setUTCSeconds(v),()=>t.setUTCMinutes(v),()=>t.setUTCHours(v),()=>{},()=>t.setUTCDate(v),()=>t.setUTCMonth(v-1),()=>t.setUTCFullYear(2000+v)][at]();
 s.base=t.getTime()/1000;s.since=time;
}
// Waveform of a DHT answer: instants from the start where the line changes, low first.
function dhtBits(c){
 const h=Math.round(c.humidity*10),t=Math.round(Math.abs(c.value)*10),b=c.model===1?[...word(h),t>>8&127|(c.value<0?128:0),t&255]:[Math.round(c.humidity),0,Math.max(0,Math.round(c.value)),0];
 b.push(b.reduce((x,y)=>x+y,0)&255);return b.flatMap(v=>Array.from({length:8},(_,k)=>v>>7-k&1));
}
const dhtTimes=bits=>{const out=[3e-5,1.1e-4,1.9e-4];for(const b of bits){out.push(out.at(-1)+5e-5);out.push(out.at(-1)+(b?7e-5:2.6e-5));}out.push(out.at(-1)+5e-5);return out;};

const oneWireRom=c=>{const id=[0x28],n=BigInt(Math.round(c.serialNumber));for(let k=0n;k<6n;k++)id.push(Number(n>>8n*k&255n));id.push(crc(id,0x8c,true));return id;};
const bitsOf=bytes=>bytes.flatMap(b=>Array.from({length:8},(_,k)=>b>>k&1));
function oneWire(c,s,line,dq,time){
 s.low=!!s.low&&time<(s.until??0)-1e-12;if(!s.low)s.until=null;
 if(s.presence&&time>=s.presence-1e-12){s.low=true;s.until=s.presence+1.2e-4;s.quiet=s.until+1e-6;s.presence=null;}
 if(line.fall(dq)){
  s.fell=time;
  if(!(time<=(s.quiet??-1))&&s.tx?.length){const [bit,...rest]=s.tx;s.tx=rest;if(!bit){s.low=true;s.until=time+3e-5;}s.sent=true;if(!rest.length)s.after=true;}
  else if(!(time<=(s.quiet??-1))&&s.mode==='status'){if(time<(s.ready??0)){s.low=true;s.until=time+3e-5;}s.sent=true;}
  return;
 }
 if(!line.rise(dq)||time<=(s.quiet??-1))return;
 const held=time-(s.fell??time);
 if(held>=4e-4){Object.assign(s,{presence:time+3e-5,mode:'rom',rx:[],tx:null,sent:false,after:false,low:false});return;}
 const rom=oneWireRom(c);
 if(s.sent){
  s.sent=false;
  if(s.after){s.after=false;if(s.mode==='search')s.rx=[];else if(s.mode!=='status')s.mode='idle';}
  return;
 }
 const bit=held<3e-5?1:0;
 if(s.mode==='search'){
  const ids=bitsOf(rom);if(bit!==ids[s.index]){s.mode='idle';return;}
  s.index++;if(s.index>=64){s.mode='idle';return;}
  s.tx=[ids[s.index],1-ids[s.index]];return;
 }
 if(!['rom','match','function','scratch'].includes(s.mode))return;
 s.rx=[...(s.rx||[]),bit];const byte=k=>s.rx.slice(8*k,8*k+8).reduce((n,b,i)=>n+(b<<i),0);
 if(s.mode==='match'){if(s.rx.length===64){s.mode=rom.every((b,k)=>byte(k)===b)?'function':'idle';s.rx=[];}return;}
 if(s.mode==='scratch'){if(s.rx.length===24){s.limits=[byte(0),byte(1),byte(2)];s.mode='idle';}return;}
 if(s.rx.length<8)return;
 const command=byte(0);s.rx=[];
 if(s.mode==='rom'){
  if(command===0xcc)s.mode='function';else if(command===0x55)s.mode='match';else if(command===0x33){s.mode='send';s.tx=bitsOf(rom);}
  else if(command===0xf0){s.mode='search';s.index=0;const ids=bitsOf(rom);s.tx=[ids[0],1-ids[0]];}else s.mode='idle';
  return;
 }
 const [high,low,config]=s.limits||[75,70,127];
 if(command===0x44){s.ready=time+c.conversionTime/2**(3-(config>>5&3));s.pending=c.value;s.mode='status';}
 else if(command===0xbe){
  const step=2**(3-(config>>5&3)),done=s.ready!==undefined&&time>=s.ready,value=done?s.pending:s.kept??85;if(done)s.kept=s.pending;
  const raw=Math.round(value*16/step)*step&65535,bytes=[raw&255,raw>>8,high,low,config,255,12,16];s.mode='send';s.tx=bitsOf([...bytes,crc(bytes,0x8c,true)]);
 }else if(command===0x4e){s.mode='scratch';}
 else if(command===0xb4){s.mode='send';s.tx=[1];}
 else s.mode='idle';
}

// ---- Behaviour of each part --------------------------------------------------------------------
// rails: supply and ground. lines: terminals sampled as logic levels. step: moves the state on
// each accepted instant. drive: what the part does electrically with that state.
const pull=(sda,g)=>(d,c,s)=>{if(s.bus?.pull)d.resistor(sda,g,20);};
const SPAN=[6.144,4.096,2.048,1.024,.512,.256,.256,.256];
const GAIN=[128,32,64];
const parts={
 mcp3008:{rails:[8,15],lines:[11,13,14],
  step(c,s,line,at){
   const bits=c.resolution?12:10;
   spiSlave(s,line,14,11,13,{start(){s.from=0;s.code=null;},
    bit(n,v){if(!s.from){if(v)s.from=n;return;}if(n-s.from===5){const setup=s.shift>>1&15,single=setup>>3,ch=setup&7,plus=at(ch),minus=single?at(10):at(ch^1),ref=at(9)-at(10);s.code=ref>0?Math.max(0,Math.min(2**bits-1,Math.floor((plus-minus)/ref*2**bits))):0;s.channel=ch;}},
    next(n){const k=n-s.from;if(!s.from||k<5)return null;if(k===5)return 0;const place=bits-1-(k-6);return place>=0?s.code>>place&1:0;}});
  },
  drive(d,c,s){for(let i=0;i<8;i++)d.input(i,15,1e9);d.resistor(9,10,33000);d.resistor(10,15,1);tri(d,12,15,8,s.out,100);},meta:s=>({code:s.code??0,channel:s.channel??0})},
 mcp4922:{analog:true,rails:[0,5],lines:[1,2,3,4,10],
  step(c,s,line){
   spiSlave(s,line,1,2,3,{end(n){if(n===16)s.held={...s.held,[s.shift>>15]:s.shift&16383};}});
   if(!line.now(4)&&s.held)s.shown={...s.shown,...s.held};
  },
  drive(d,c,s){for(const [ref,out,k]of [[6,7,0],[8,9,1]]){d.resistor(ref,5,165000);const w=s.shown?.[k],on=w!==undefined&&w&4096&&d.diff(10,5)>=d.diff(0,5)/2;if(!on){d.input(out,5,5e5);continue;}const ratio=(w&4095)/4096*(w&8192?1:2),g=1/c.outputResistance,top=d.diff(0,5)-.01;if(c.internalReference){d.output(out,5,Math.min(top,ratio*c.internalReference),0,c.outputResistance);continue;}if(ratio*d.diff(ref,5)>top)d.output(out,5,top,0,c.outputResistance);else{const i=d.branch(out,5,g);d.coupled(out,5,ref,5,-g*ratio);const net=i-g*ratio*d.diff(ref,5);if(net<0)d.current(0,5,-net);}}},meta:s=>({codes:[0,1].map(k=>(s.shown?.[k]??0)&4095)})},
 mcp4725:{rails:[0,1],lines:[2,3,4],
  step(c,s,line){
   i2cSlave(s,line,2,3,{match:a=>a===c.baseAddress+(line.now(4)?1:0),begin(rw){s.index=0;s.reading=rw;},
    write(byte){const k=s.index++;if(k===0){s.fast=byte<64;s.first=byte;return;}if(s.fast){if(k%2===1)s.code=(s.first&15)*256+byte;else s.first=byte;}else if((k-1)%2===0)s.high=byte;else s.code=s.high*16+(byte>>4);},
    read(){const code=s.code??2048;return [192,code>>4,(code&15)<<4,code>>8,code&255][s.index++%5];}});
  },
  drive(d,c,s){pull(2,1)(d,c,s);const ratio=(s.code??2048)/4096,g=1/c.outputResistance;d.branch(5,1,g);d.coupled(5,1,0,1,-g*ratio);if(d.decide(()=>g*(d.diff(5,1)-0)-g*ratio*d.diff(0,1)<0)){d.coupled(0,1,0,1,g*ratio);d.coupled(0,1,5,1,-g);}},meta:s=>({code:s.code??2048})},
 ads1115:{rails:[5,6],lines:[7,8],
  step(c,s,line,at,time){
   s.follows=(s.follows||[0,1,2,3]).filter((k,_,l)=>l.length===1||Math.abs(at(4)-at([6,5,7,8][k]))<.5);const address=0x48+(s.follows[0]??0);
   const rates=c.resolution?[128,250,490,920,1600,2400,3300,3300]:[8,16,32,64,128,250,475,860];
   s.config??=0x0583;
   const convert=()=>{const mux=s.config>>12&7,[p,n]=mux<4?[[0,1],[0,3],[1,3],[2,3]][mux]:[mux-4,null],span=SPAN[s.config>>9&7],v=at(p)-(n===null?at(6):at(n)),steps=c.resolution?2048:32768;s.result=Math.max(-steps,Math.min(steps-1,Math.round(v/span*steps)))*(c.resolution?16:1);};
   if(s.done!==null&&s.done!==undefined&&time>=s.done-1e-12){convert();s.done=s.config&256?null:s.done+Math.max(1,Math.ceil((time-s.done)*rates[s.config>>5&7]))/rates[s.config>>5&7];}
   i2cSlave(s,line,7,8,{match:a=>a===address,begin(rw){s.index=0;if(!rw)s.first=true;},
    write(byte){if(s.first){s.register=byte&3;s.first=false;return;}if(s.index++%2===0)s.high=byte;else if(s.register===1){const w=s.high*256+byte;s.config=w&32767;if(!(w&256)||w&32768)s.done=time+1/rates[w>>5&7];}},
    read(){const w=s.register===1?s.config|(s.done&&s.config&256?0:32768):s.register===2?0x8000:s.register===3?0x7fff:(s.result||0)&65535;return word(w)[s.index++%2];}});
  },
  drive(d,c,s){for(let i=0;i<5;i++)d.input(i,6,1e8);d.input(9,6);pull(7,6)(d,c,s);},meta:s=>({code:s.result??0})},
 hx711:{rails:[4,5],lines:[6],
  step(c,s,line,at,time){
   if(s.ready===undefined)s.ready=time+4/c.sampleRate;s.pulses??=0;s.select??=1;
   if(line.now(6)){if(line.rise(6))s.up=time;else if(time-(s.up??time)>6e-5)Object.assign(s,{asleep:true});}
   if(s.asleep){if(line.fall(6))Object.assign(s,{asleep:false,pulses:0,select:1,ready:time+4/c.sampleRate});return;}
   if(s.ready!==null&&time>=s.ready-1e-12){const [p,n]=s.select===2?[2,3]:[0,1],ref=at(4)-at(5);s.code=ref>0?Math.max(-8388608,Math.min(8388607,Math.round((at(p)-at(n))*GAIN[s.select-1]/ref*16777216))):0;s.ready=null;s.pulses=0;}
   if(line.rise(6)&&s.ready===null){s.pulses++;if(s.pulses<=24)s.bit=(s.code&16777215)>>24-s.pulses&1;else s.bit=1;s.last=time;}
   if(line.fall(6)&&s.pulses>=25){s.select=Math.min(3,s.pulses-24);s.chosen=time;}
   if(s.pulses>=25&&s.chosen&&time>s.chosen+2e-5){s.ready=(Math.floor(time*c.sampleRate)+1)/c.sampleRate;s.pulses=0;s.chosen=null;}
  },
  edge:s=>[s.ready,s.chosen&&s.chosen+2.1e-5],
  drive(d,c,s){for(let i=0;i<4;i++)d.input(i,5,1e9);tri(d,7,5,4,s.asleep||s.ready!==null&&s.ready!==undefined||!s.pulses&&s.ready===undefined?1:s.pulses?s.bit:0,100);},meta:s=>({code:s.code??0})},
 i2ceeprom:{rails:[4,3],lines:[0,1,2,5,6,7],
  step(c,s,line,at,time){
   const total=c.size*128,wide=c.size>16,block=wide?1:Math.max(1,total/256),page=c.size>=512?128:c.size>=128?64:c.size>=32?32:c.size>2?16:8,base=80+(line.now(0)?1:0)+(line.now(1)?2:0)+(line.now(2)?4:0),store=memory(c,s);
   i2cSlave(s,line,7,6,{match:a=>!(time<(s.busy??0))&&(wide||block===1?a===base:(a&~(block-1))===(base&~(block-1))),
    begin(rw){if(!rw){s.index=0;s.buffer=[];}s.block=wide?0:(s.bus.shift>>1)%block;},
    write(byte){const k=s.index++;if(wide&&k===0){s.high=byte;return;}if(k===(wide?1:0)){s.at=((wide?s.high*256:s.block*256)+byte)%total;return;}s.buffer=[...s.buffer,byte].slice(-page);s.over=(s.over||0)+1;},
    read(){const byte=store.get(s.at||0);s.at=((s.at||0)+1)%total;return byte;},
    stop(){if(s.buffer?.length&&s.bus.phase==='write'){if(!line.now(5)){const start=Math.floor(s.at/page)*page,cells={...s.cells},skip=Math.max(0,(s.over||0)-page);s.buffer.forEach((b,k)=>{cells[start+(s.at-start+skip+k)%page]=b;});s.cells=cells;s.at=start+(s.at-start+s.over)%page;s.busy=time+c.writeTime;}s.buffer=[];}s.over=0;}});
  },drive:pull(7,3),meta:s=>({written:Object.keys(s.cells||{}).length})},
 spimemory:{rails:[4,3],lines:[0,2,5,6,7],
  step(c,s,line,at,time){
   const total=c.size*128,flash=c.memoryKind===2,ram=c.memoryKind===1,wide=flash||total>65536?3:total>512?2:1,page=flash?256:c.size>=512?128:c.size>=128?64:c.size>=32?32:16,store=memory(c,s),busy=time<(s.busy??0);
   if(!line.now(5))return;
   spiSlave(s,line,0,6,7,{start(){Object.assign(s,{command:null,at:0,reply:null,buffer:[]});},
    bit(n){
     if(n%8)return;const byte=s.shift&255,k=n/8-1;
     if(k===0){s.command=byte;if(busy&&byte!==5){s.command=null;return;}if(byte===6)s.enabled=true;else if(byte===4)s.enabled=false;else if(byte===5)s.reply='status';else if(byte===0x9f&&flash)s.reply='id';else if((byte===0xc7||byte===0x60)&&flash)s.erase='all';return;}
     if(s.command===1&&k===1&&(s.enabled||ram)){s.status=byte&0xfc;s.enabled=false;}
     const address=wide;if(k<=address){s.at=(s.at*256+byte)%(2**(8*wide));if(k===address){s.at%=total;if(s.command===3)s.reply='data';if(flash&&(s.command===0x20||s.command===0xd8))s.erase=s.command===0x20?4096:65536;}return;}
     if(s.command===2){if(ram)store.put((s.at+k-address-1)%total,byte);else s.buffer=[...s.buffer,byte];}
    },
    next(n){
     const k=Math.floor(n/8),bit=7-n%8;if(!s.reply||k<1)return null;let byte;
     if(s.reply==='status')byte=(s.status||0)|(busy?1:0)|(s.enabled?2:0);
     else if(s.reply==='id')byte=[0xef,0x40,Math.max(16,Math.round(Math.log2(total)))][(k-1)%3];
     else byte=k>wide?store.get((s.at+k-1-wide)%total):0;
     return byte>>bit&1;
    },
    end(n){
     if(n%8===0&&s.enabled&&(s.command===2&&s.buffer.length||s.erase)){
      if(s.erase){const from=s.erase==='all'?0:Math.floor(s.at/s.erase)*s.erase,to=s.erase==='all'?total:from+s.erase,cells=Object.fromEntries(Object.entries(s.cells||{}).filter(([a])=>a<from||a>=to));if(c.contents)for(let a=from;a<Math.min(to,c.contents.length/2);a++)cells[a]=255;s.cells=cells;}
      else{const start=Math.floor(s.at/page)*page,cells={...s.cells};s.buffer.slice(-page).forEach((b,k)=>{const a=start+(s.at-start+Math.max(0,s.buffer.length-page)+k)%page;cells[a]=flash?store.get(a)&b:b;});s.cells=cells;}
      s.enabled=false;s.busy=time+c.writeTime;
     }
     s.erase=null;s.reply=null;s.command=null;
    }});
  },drive(d,c,s){d.resistor(2,4,1e6);d.resistor(5,4,1e6);tri(d,1,3,4,s.out,50);},meta:s=>({written:Object.keys(s.cells||{}).length})},
 parmemory:{rails:[26,27],lines:Array.from({length:26},(_,i)=>i),
  step(c,s,line){const read=(from,n)=>{let v=0;for(let k=0;k<n;k++)if(line.now(from+k))v+=2**k;return v;};
   if(s.write&&(line.now(25)||line.now(23))){if(c.writable)memory(c,s).put(s.write.at,s.write.byte);}
   s.write=!line.now(25)&&!line.now(23)?{at:read(0,15),byte:read(15,8)}:null;},
  drive(d,c,s,live){let at=0;for(let k=0;k<15;k++)if(live(k))at+=2**k;const show=!live(23)&&!live(24)&&live(25),byte=show?memory(c,s).get(at):null;for(let k=0;k<8;k++)tri(d,15+k,27,26,show?byte>>k&1:null,c.outputResistance);},meta:s=>({written:Object.keys(s.cells||{}).length})},
 ds18b20:{rails:[2,0],lines:[1],step(c,s,line,at,time){oneWire(c,s,line,1,time);},edge:s=>[s.presence,s.until],drive(d,c,s){if(s.low)d.resistor(1,0,20);},meta:(s,c)=>({temperature:c.value})},
 dht:{rails:[0,2],lines:[1],
  step(c,s,line,at,time){
   if(s.start!==undefined&&s.start!==null){const times=dhtTimes(s.bits),k=times.filter(t=>s.start+t<=time+1e-12).length;s.low=k%2===1&&k<times.length;s.edge=k<times.length?s.start+times[k]:null;if(k>=times.length)s.start=null;return;}
   if(line.fall(1))s.fell=time;
   else if(line.rise(1)&&s.fell!==undefined&&time-s.fell>=(c.model===1?.0008:.016)){s.start=time;s.bits=dhtBits(c);s.edge=time+3e-5;}
  },edge:s=>[s.edge],drive(d,c,s){d.resistor(1,0,1e5);if(s.low)d.resistor(1,2,25);},meta:(s,c)=>({temperature:c.value,humidity:c.humidity})},
 i2ctemp:{rails:[4,3],lines:[0,1,5,6,7],
  step(c,s,line){
   const fine=c.resolution===1,raw=()=>fine?Math.round(c.value*16)*16:Math.round(c.value*2)*128;s.regs??={1:fine?0x60a0:0,2:75*256,3:80*256};
   i2cSlave(s,line,0,1,{match:a=>a===72+(line.now(5)?1:0)+(line.now(6)?2:0)+(line.now(7)?4:0),begin(rw){s.index=0;if(!rw)s.first=true;},
    write(byte){if(s.first){s.register=byte&3;s.first=false;return;}if(s.register===1&&!fine)s.regs={...s.regs,1:byte*256};else if(s.index++%2===0)s.high=byte;else if(s.register)s.regs={...s.regs,[s.register]:s.high*256+byte};},
    read(){const w=(s.register?s.regs[s.register]:raw())&65535;return word(w)[s.index++%2];}});
   s.hot=c.value>(s.regs[3]<<16>>24);
  },drive(d,c,s){pull(0,3)(d,c,s);if(s.hot)d.resistor(2,3,50);},meta:(s,c)=>({temperature:c.value})},
 si7021:{rails:[0,1],lines:[2,3],
  step(c,s,line,at,time){
   i2cSlave(s,line,2,3,{match:a=>a===64,begin(rw){s.index=0;return !(rw&&time<(s.done??0));},
    write(byte){const heat=byte===0xe3||byte===0xf3,wet=byte===0xe5||byte===0xf5;if(heat||wet){const raw=Math.round(heat?(c.value+46.85)/175.72*65536:(c.humidity+6)/125*65536)&0xfffc,w=word(raw);s.reply=[...w,crc(w,0x31,false)];s.done=byte>0xf0?time+.02:0;}else if(byte===0xe7)s.reply=[0x3a];else if(byte===0xfe)s.reply=null;},
    read(){return s.reply?.[s.index++]??255;}});
  },drive:pull(2,1),meta:(s,c)=>({temperature:c.value,humidity:c.humidity})},
 rtc:{rails:[0,1],lines:[3,4],
  step(c,s,line,at,time){i2cSlave(s,line,3,4,{match:a=>a===104,...registers(s,k=>rtcRegister(c,s,time,k),(k,b)=>rtcWrite(c,s,time,k,b))});
   const second=rtcSeconds(c,s,time),fraction=second-Math.floor(second+1e-9);s.beat=fraction<.5-1e-9;s.edge=time+(s.beat?.5:1)-fraction;},
  edge:s=>[s.edge],drive(d,c,s){d.input(2,1,1e8);pull(3,1)(d,c,s);if(!s.beat)d.resistor(5,1,50);else d.input(5,1);},meta:(s,c,time)=>{const t=new Date(Math.floor(rtcSeconds(c,s,time)+1e-6)*1000);return {clock:t.toISOString().slice(0,19).replace('T',' ')};}},
 mpu6050:{rails:[0,1],lines:[2,3,4],
  step(c,s,line){
   const regs=()=>s.regs||{},read=k=>{
    if(k===0x75)return 0x68;if(k===0x6b)return regs()[k]??0x40;
    if(k>=0x3b&&k<=0x48){if((regs()[0x6b]??0x40)&0x40)return 0;const n=k-0x3b>>1,accel=16384/2**(regs()[0x1c]>>3&3),turn=131/2**(regs()[0x1b]>>3&3),v=[c.accelerationX*accel,c.accelerationY*accel,c.accelerationZ*accel,(c.value-36.53)*340,c.rotationX*turn,c.rotationY*turn,c.rotationZ*turn][n];return word(Math.max(-32768,Math.min(32767,Math.round(v)))&65535)[(k-0x3b)%2];}
    if(k===0x3a)return 1;return regs()[k]??0;};
   i2cSlave(s,line,3,4,{match:a=>a===104+(line.now(2)?1:0),...registers(s,read,(k,b)=>{s.regs={...s.regs,[k]:b};})});
  },drive(d,c,s){pull(3,1)(d,c,s);tri(d,5,1,0,0,100);},meta:(s,c)=>({temperature:c.value})},
 pcf8574:{rails:[6,7],lines:[0,1,2,3,4,8,9,10,11,12,13,14,15],
  step(c,s,line){
   s.port??=255;const pins=()=>Array.from({length:8},(_,k)=>line.now(8+k)?2**k:0).reduce((a,b)=>a+b,0);s.seen??=pins();
   i2cSlave(s,line,3,4,{match:a=>a===(c.baseAddress?56:32)+(line.now(0)?1:0)+(line.now(1)?2:0)+(line.now(2)?4:0),write(byte){s.port=byte;s.seen=null;},read(){return s.seen=pins();}});
   s.changed=s.seen!==null&&pins()!==s.seen;
  },drive(d,c,s){pull(3,7)(d,c,s);for(let k=0;k<8;k++)if((s.port??255)>>k&1)d.resistor(8+k,6,50000);else d.resistor(8+k,7,c.outputResistance);if(s.changed)d.resistor(5,7,50);else d.input(5,7);},meta:s=>({code:s.port??255})},
 mcp23017:{rails:[6,7],lines:[0,1,2,3,4,5,...Array.from({length:16},(_,i)=>8+i)],
  step(c,s,line){
   if(!line.now(5)){for(const k of Object.keys(s))delete s[k];return;}
   s.regs??={0:255,1:255};const port=k=>Array.from({length:8},(_,b)=>line.now(8+8*k+b)?2**b:0).reduce((x,y)=>x+y,0);
   i2cSlave(s,line,0,1,{match:a=>a===32+(line.now(2)?1:0)+(line.now(3)?2:0)+(line.now(4)?4:0),...registers(s,at=>{const k=at%22;if(k>=18&&k<20)return port(k-18)^(s.regs[2+k-18]||0);return s.regs[k]||0;},(at,byte)=>{const k=at%22;s.regs={...s.regs,[k>=18&&k<20?k+2:k]:byte};})});
  },drive(d,c,s){pull(0,7)(d,c,s);d.resistor(5,6,1e6);const r=s.regs||{0:255,1:255};for(let i=0;i<16;i++){const k=i>>3,b=i%8;if((r[k]??255)>>b&1){if((r[12+k]||0)>>b&1)d.resistor(8+i,6,1e5);else d.input(8+i,7);}else tri(d,8+i,7,6,(r[20+k]||0)>>b&1,c.outputResistance);}},meta:s=>({codes:[s.regs?.[20]||0,s.regs?.[21]||0]})},
 hcsr04:{rails:[0,3],lines:[1],
  step(c,s,line,at,time){
   if(s.end&&time>=s.end-1e-12)Object.assign(s,{start:null,end:null});
   if(line.rise(1))s.up=time;else if(line.fall(1)&&!s.end&&time-(s.up??time)>=5e-6){s.start=time+4.5e-4;s.end=s.start+(c.value>=2&&c.value<=400?c.value*2/34300:.038);}
   s.high=!!s.end&&time>=s.start-1e-12;
  },edge:s=>[s.start,s.end],drive(d,c,s){d.input(1,3,1e5);tri(d,2,3,0,s.high?1:0,100);},meta:(s,c)=>({distance:c.value})},
};
Object.assign(parts,lcdParts(i2cSlave,pull),oledParts(i2cSlave,pull));
function tri(d,out,g,supply,level,resistance){if(level===null||level===undefined)d.input(out,g);else if(level)d.branch(out,supply,1/resistance);else d.branch(out,g,1/resistance);}

// Next instant, after `from`, when the part acts on its own.
export function nextBusEvent(c,prior,from){
 const list=parts[c.type].edge?.(prior||{})||[];let best=Infinity;
 for(const t of list)if(Number.isFinite(t)&&t>from+1e-12&&t<best)best=t;return best;
}
const solved=new WeakMap();
// Parts that only answer to their lines: while none of these moves, a state that did not change once does not
// change again.
const answering=new Set(['mcp3008','mcp4725','parmemory','i2ctemp','mpu6050','pcf8574','mcp23017','oled']),resting=new WeakMap();
function answered(p,component,c,d,vs,g){
 const {prior}=d;if(!d.saw(vs,g,1.7))return {};
 const before=prior.levels||{},levels={};let moved=false;for(const i of p.lines){levels[i]=d.sawSpan(i,g,vs,before[i]?.4:.6);if(levels[i]!==before[i])moved=true;}
 if(!moved&&resting.get(component)===prior)return prior;
 const s={...prior},line={now:i=>levels[i],before:i=>before[i],rise:i=>before[i]===false&&levels[i],fall:i=>before[i]===true&&!levels[i]};
 if(s.bus)s.bus={...s.bus};p.step(c,s,line,i=>(d.sampleV||d.v)[i]||0);s.levels=levels;
 if(moved||!sameData(s,prior))return s;resting.set(component,prior);return prior;
}
export function buildBus(component,context){
 const p=parts[component.type];if(!p)return null;
 const c=complete(component,defaults),d=answer(c,context),[vs,g]=p.rails,{prior}=d,powered=d.over(vs,g,d.dc?1.7:d.was(vs,g,1.7)?1:2.2); // as the last accepted step left it, unless the supply jumps: on one that rises slowly the load of the chip would turn it off again
 let s=prior;const still=answering.has(component.type);
 if(still){if(!d.dc&&!d.holdSequential)s=answered(p,component,c,d,vs,g);}
 else if(!d.dc&&!d.holdSequential){
  // The levels of one instant give one new state, however many times the solver asks.
  const v=d.sampleV||d.v,old=solved.get(component);
  if(old&&old.prior===prior&&old.time===d.time&&old.v.length===v.length&&old.v.every((x,i)=>x===v[i]))s=old.s;
  else{
   const span=(v[vs]||0)-(v[g]||0);
   if(!(span>1.7))s={};
   else{
    s={...prior};const before=prior.levels||{},levels={};for(const i of p.lines)levels[i]=(v[i]||0)-(v[g]||0)>span*(before[i]?.4:.6);
    const line={now:i=>levels[i],before:i=>before[i],rise:i=>before[i]===false&&levels[i],fall:i=>before[i]===true&&!levels[i]};
    if(s.bus)s.bus={...s.bus};p.step(c,s,line,i=>v[i]||0,d.time);s.levels=levels;
   }
   solved.set(component,{prior,time:d.time,v:v.slice(),s});
  }
 }
 d.next=s;
 busPins[c.type].forEach((_,i)=>{if(i!==g)d.input(i,g,1e9);});
 p.always?.(d,c); d.consume(vs,g,c.quiescentCurrent,powered);if(powered){p.drive(d,c,s,i=>d.overSpan(i,g,vs,.5));}
 d.voltage={p:vs,n:g};d.currentPin=vs;d.meta={powered,...(p.meta?.(s,c,still?0:d.time||0)||{})};
 // Its state comes from the frozen levels, and it drives its terminals as that state says.
 return d.describe(p.analog?0:2);
}
