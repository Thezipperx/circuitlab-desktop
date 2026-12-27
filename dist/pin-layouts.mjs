import {knownPins} from './known-components.mjs';
import {boardPins} from './mcu-board.mjs';
import {stripPins} from './led-strips.mjs';
import {industrialPins,industrialChipTypes} from './industrial-devices.mjs';
import {controlPins} from './control-devices.mjs';
import {proPins,proChipTypes} from './pro-devices.mjs';
import {supplyPins,supplyChipTypes} from './supply-devices.mjs';
import {logicPins,logicTypes} from './logic-devices.mjs';
import {arrayPins,arrayChipTypes} from './array-devices.mjs';
import {interferencePins} from './interference.mjs';
import {powerPins,powerChipTypes} from './power-devices.mjs';
import {panelPins,panelChipTypes} from './panel-devices.mjs';
import {coupledPins,coupledChipTypes} from './coupled-devices.mjs';
import {controllerPins,controllerTypes} from './converter-control.mjs';
import {busPins,busTypes} from './bus-devices.mjs';
const pin=(x,y,name)=>({x,y,name});
const chip=(left,right)=>[...left.map((name,i)=>pin(-60,(i-(left.length-1)/2)*20,name)),...right.map((name,i)=>pin(60,(i-(right.length-1)/2)*20,name))];
export const extraPins={
 relay:[pin(-50,0,'A1'),pin(50,0,'A2'),pin(-50,-60,'COM'),pin(50,-60,'NC'),pin(50,-30,'NO')],
 transformer:[pin(-50,-30,'P1'),pin(-50,30,'P2'),pin(50,-30,'S1'),pin(50,30,'S2')],
 motor:[pin(-50,0,'+'),pin(50,0,'−')],
 dff:chip(['D','CLK','PRE̅','CLR̅'],['Q','Q̅','VCC','GND']),
 counter:chip(['CLK','RESET','EN','GND'],['Q0','Q1','Q2','Q3']),
 mux:chip(['D0','D1','D2','D3','S0','S1'],['Y','EN̅']),
 display:chip(['a','b','c','d'],['e','f','g','dp']),
 arduino:chip(['5V','3V3','GND','RESET','A0','A1','A2','A3','A4/SDA','A5/SCL'],['D0/RX','D1/TX','D2','D3/PWM','D4','D5/PWM','D6/PWM','D7','D8','D9/PWM','D10/SS','D11/MOSI','D12/MISO','D13/SCK']),
 esp32:chip(['3V3','GND','EN','VP/36','VN/39','IO34','IO35','IO32','IO33','IO25','IO26','IO27'],['IO23','IO22/SCL','TX0','RX0','IO21/SDA','IO19','IO18','IO5','IO17','IO16','IO4','IO2']),
 '555':chip(['GND','TRIG','OUT','RESET'],['VCC','DISCH','THR','CTRL']),
 regulator:[pin(-50,0,'IN'),pin(50,0,'OUT'),pin(0,50,'GND')],
 crystal:[pin(-50,0,'1'),pin(50,0,'2')],
 jfet:[pin(0,-50,'D'),pin(-50,0,'G'),pin(0,50,'S')],
 scr:[pin(-50,0,'A'),pin(50,0,'K'),pin(20,40,'G')],
 triac:[pin(-50,0,'MT2'),pin(50,0,'MT1'),pin(20,40,'G')],
 bridge:[pin(-50,0,'AC1'),pin(50,0,'+'),pin(0,-50,'AC2'),pin(0,50,'−')],
 optocoupler:[pin(-50,-20,'A'),pin(-50,20,'K'),pin(50,-20,'C'),pin(50,20,'E')],
 speaker:[pin(-50,0,'+'),pin(50,0,'−')],buzzer:[pin(-50,0,'+'),pin(50,0,'−')],
 servo:[pin(-50,-20,'V+'),pin(-50,20,'GND'),pin(50,0,'PWM')],
 connector:[pin(-50,0,'1'),pin(50,0,'2')],
 dip:[pin(-50,-20,'1'),pin(50,-20,'1′'),pin(-50,0,'2'),pin(50,0,'2′'),pin(-50,20,'3'),pin(50,20,'3′')],
 seven:chip(['A','B','C','D','LT̅','BI̅'],['a','b','c','d','e','f','g']),
 adc:chip(['AIN','VREF','CLK','GND'],['D0','D1','D2','D3']),
 dac:chip(['D0','D1','D2','D3'],['OUT','VREF','GND','VCC']),
};
// Round rows to the shared editor grid; odd/even banks can have different lengths.
Object.assign(extraPins,knownPins,boardPins,stripPins,industrialPins,controlPins,proPins,supplyPins,arrayPins,powerPins,panelPins,coupledPins,controllerPins,busPins,logicPins,interferencePins);
for(const rows of Object.values(extraPins))for(const p of rows)p.y=Math.round(p.y/10)*10;
// These have a drawing of their own instead of a box with names.
const drawn=['ujt','put','optoac','lcd1602','lcdi2c','oled','relay2','relaylatch'];
export const chipTypes=['dff','counter','mux','display',...Object.keys(boardPins),'555','seven','adc','dac',...Object.keys(knownPins),...industrialChipTypes,...proChipTypes,...supplyChipTypes,...arrayChipTypes,...powerChipTypes,...panelChipTypes,...coupledChipTypes,...controllerTypes,...busTypes,...logicTypes].filter(type=>!drawn.includes(type));
