// Which package each schematic component becomes, and which pad each of its pins
// lands on. Pins are listed in the order pins(c) returns them. `power` names the
// supply pads a symbol does not draw and `tie` joins pads the device joins inside.
const seq=count=>Array.from({length:count},(_,i)=>String(i+1));
const pkg=(id,pads,extra={})=>({id,pads,...extra});
const two=(...ids)=>ids.map(id=>pkg(id,['1','2']));

const R_SMD=['R_0805_2012Metric','R_0603_1608Metric','R_1206_3216Metric','R_0402_1005Metric','R_1210_3225Metric','R_2512_6332Metric'].map(n=>'Resistor_SMD:'+n);
const R_THT=['R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal','R_Axial_DIN0207_L6.3mm_D2.5mm_P7.62mm_Horizontal','R_Axial_DIN0204_L3.6mm_D1.6mm_P7.62mm_Horizontal','R_Axial_DIN0309_L9.0mm_D3.2mm_P12.70mm_Horizontal'].map(n=>'Resistor_THT:'+n);
const C_SMD=['C_0805_2012Metric','C_0603_1608Metric','C_1206_3216Metric','C_0402_1005Metric','C_1210_3225Metric'].map(n=>'Capacitor_SMD:'+n);
const C_THT=['C_Disc_D5.0mm_W2.5mm_P5.00mm','C_Disc_D7.5mm_W2.5mm_P5.00mm','C_Rect_L7.2mm_W3.0mm_P5.00mm_FKS2_FKP2_MKS2_MKP2'].map(n=>'Capacitor_THT:'+n);
const CP=['Capacitor_SMD:CP_Elec_6.3x5.4','Capacitor_THT:CP_Radial_D5.0mm_P2.00mm','Capacitor_THT:CP_Radial_D6.3mm_P2.50mm','Capacitor_THT:CP_Radial_D8.0mm_P3.50mm','Capacitor_THT:CP_Radial_D10.0mm_P5.00mm','Capacitor_THT:CP_Radial_D12.5mm_P5.00mm'];
const L=['Inductor_SMD:L_1210_3225Metric','Inductor_SMD:L_1206_3216Metric','Inductor_SMD:L_0805_2012Metric','Inductor_THT:L_Axial_L9.5mm_D4.0mm_P15.24mm_Horizontal_Fastron_SMCC'];
const D=['Diode_SMD:D_SOD-123','Diode_SMD:D_SOD-323','Diode_SMD:D_SMA','Diode_SMD:D_SMB','Diode_SMD:D_SMC','Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal','Diode_THT:D_DO-41_SOD81_P10.16mm_Horizontal','Diode_THT:D_DO-201AD_P15.24mm_Horizontal'];
const LED=['LED_SMD:LED_0805_2012Metric','LED_SMD:LED_0603_1608Metric','LED_SMD:LED_1206_3216Metric','LED_THT:LED_D3.0mm','LED_THT:LED_D5.0mm'];
const diode=(ids=D)=>ids.map(id=>pkg(id,['2','1']));
const term=count=>`TerminalBlock_Phoenix:TerminalBlock_Phoenix_MKDS-1,5-${count}-5.08_1x${String(count).padStart(2,'0')}_P5.08mm_Horizontal`;
const head=count=>`Connector_PinHeader_2.54mm:PinHeader_1x${String(count).padStart(2,'0')}_P2.54mm_Vertical`;
const wired=count=>[pkg(term(count),seq(count)),pkg(head(count),seq(count))];
const SOT23='Package_TO_SOT_SMD:SOT-23',TO92='Package_TO_SOT_THT:TO-92_Inline',TO220='Package_TO_SOT_THT:TO-220-3_Vertical',TO247='Package_TO_SOT_THT:TO-247-3_Vertical',SOT223='Package_TO_SOT_SMD:SOT-223-3_TabPin2',DPAK='Package_TO_SOT_SMD:TO-252-2';
const SOIC8='Package_SO:SOIC-8_3.9x4.9mm_P1.27mm',DIP8='Package_DIP:DIP-8_W7.62mm',SOIC14='Package_SO:SOIC-14_3.9x8.7mm_P1.27mm',DIP14='Package_DIP:DIP-14_W7.62mm',TSSOP14='Package_SO:TSSOP-14_4.4x5mm_P0.65mm',SOIC16='Package_SO:SOIC-16_3.9x9.9mm_P1.27mm',DIP16='Package_DIP:DIP-16_W7.62mm',TSSOP16='Package_SO:TSSOP-16_4.4x5mm_P0.65mm';
const ic8=(pads,extra)=>[pkg(SOIC8,pads,extra),pkg(DIP8,pads,extra)];
const ic14=(pads,extra)=>[pkg(SOIC14,pads,extra),pkg(TSSOP14,pads,extra),pkg(DIP14,pads,extra)];
const ic16=(pads,extra)=>[pkg(SOIC16,pads,extra),pkg(TSSOP16,pads,extra),pkg(DIP16,pads,extra)];
const logic14={power:{14:'VCC',7:'GND'}};
const logic16={power:{16:'VCC',8:'GND'}};
const opampPower={power:{8:'VCC',4:'VEE'}};
const bjt=[pkg(SOT23,['3','1','2']),pkg(TO92,['3','2','1']),pkg(TO220,['2','1','3'])];
const mos=[pkg(SOT23,['3','1','2']),pkg(DPAK,['2','1','3']),pkg(TO220,['2','1','3']),pkg(TO247,['2','1','3'])];

export const packages={
 resistor:two(...R_SMD,...R_THT),thermistor:two(...R_SMD,...R_THT),lamp:wired(2),
 capacitor:two(...C_SMD,...C_THT),electrolytic:two(...CP),inductor:two(...L),
 fuse:two('Fuse:Fuse_1206_3216Metric','Fuse:Fuse_0805_2012Metric'),
 ldr:two('OptoDevice:R_LDR_5.1x4.3mm_P3.4mm_Vertical'),varistor:two('Varistor:RV_Disc_D7mm_W3.4mm_P5mm'),
 pot:[pkg('Potentiometer_THT:Potentiometer_Bourns_3386P_Vertical',['1','3','2'])],
 crystal:two('Crystal:Crystal_HC49-4H_Vertical','Crystal:Crystal_HC49-U_Vertical'),
 diode:diode(),schottky:diode(),zener:diode(),tvs:diode(),diac:diode(D.slice(5)),
 led:diode(LED),photodiode:diode(['LED_THT:LED_D3.0mm','LED_THT:LED_D5.0mm']),
 phototransistor:[pkg('LED_THT:LED_D3.0mm',['1','2'])],
 npn:bjt,pnp:bjt,darlington:[pkg(TO220,['2','1','3'])],nmos:mos,pmos:mos,
 igbt:[pkg(TO247,['2','1','3']),pkg(TO220,['2','1','3'])],
 jfet:[pkg(SOT23,['1','3','2']),pkg(TO92,['1','3','2'])],
 scr:[pkg(TO220,['2','1','3'])],triac:[pkg(TO220,['2','1','3'])],
 regulator:[pkg(TO220,['1','3','2']),pkg(SOT223,['3','2','1']),pkg(DPAK,['1','3','2'])],
 lm317:[pkg(TO220,['3','2','1']),pkg(SOT223,['3','2','1'])],
 lm35:[pkg(TO92,['1','3','2'])],hallswitch:[pkg(TO92,['1','2','3'])],
 tl431:[pkg(SOT23,['1','2','3']),pkg(TO92,['3','1','2'])],
 opamp:ic8(['3','2','1'],opampPower),comparator:ic8(['3','2','1'],opampPower),
 lm393:ic8(['3','2','4','1'],{power:{8:'VCC'}}),inamp:ic8(['3','2','5','6'],{power:{7:'VCC',4:'VEE'}}),
 555:ic8(['1','2','3','4','8','7','6','5']),
 and:ic14(['1','2','3'],logic14),or:ic14(['1','2','3'],logic14),nand:ic14(['1','2','3'],logic14),xor:ic14(['1','2','3'],logic14),xnor:ic14(['1','2','3'],logic14),
 nor:ic14(['2','3','1'],logic14),not:ic14(['1','2'],logic14),buffer:ic14(['1','2'],logic14),
 hc00:ic14(['1','2','14','7','3']),hc86:ic14(['1','2','14','7','3']),hc14:ic14(['1','14','7','2']),
 dff:ic14(['2','3','4','1','5','6','14','7']),
 cd4017:ic16(['14','13','15','16','8','3','2','4','7','10','1','5','6','9','11','12']),
 hc595:ic16(['14','11','12','10','13','16','8','15','1','2','3','4','5','6','7','9']),
 hc165:ic16(['11','12','13','14','3','4','5','6','10','2','15','1','16','8','9','7']),
 l293d:ic16(['2','7','1','10','15','9','16','8','4','3','6','11','14'],{tie:{5:'4',12:'4',13:'4'}}),
 uln2003:ic16(['1','2','3','4','5','6','7','8','16','15','14','13','12','11','10','9']),
 cd4051:ic16(['13','14','15','12','1','5','2','4','3','11','10','9','6','16','8','7']),
 hc138:ic16(['1','2','3','6','8','15','14','13','12','11','10','9','7'],{power:{16:'VCC',4:'GND',5:'GND'}}),
 hc283:ic16(['5','3','14','12','6','2','15','11','7','8','4','1','13','10','9'],{power:{16:'VCC'}}),
 seven:ic16(['7','1','2','6','3','4','13','12','11','10','9','15','14'],{power:{16:'VCC',8:'GND',5:'GND'}}),
 optocoupler:[pkg('Package_DIP:DIP-4_W7.62mm',['1','2','4','3'])],
 bridge:[pkg('Package_DIP:DIP-4_W7.62mm',['1','4','2','3'])],
 relay:[pkg('Relay_THT:Relay_SPDT_SANYOU_SRD_Series_Form_C',['2','5','1','4','3'])],
 dip:[pkg('Package_DIP:DIP-6_W7.62mm',['1','6','2','5','3','4'])],
 button:[pkg('Button_Switch_THT:SW_PUSH_6mm',['1','2'])],
 buzzer:[pkg('Buzzer_Beeper:Buzzer_12x9.5RM7.6',['1','2'])],
 servo:[pkg(head(3),['2','3','1'])],
 arduino:[pkg('CircuitLab:Arduino_UNO_Carrier',seq(24))],esp32:[pkg('CircuitLab:ESP32_DevKit_Carrier',seq(31))],
};
for(const type of ['dc','battery','ac','pulse','pwl','funcgen','current','cell','solarcell','logic','clock','switch','motor','solenoid','actuator','motorac','speaker','connector'])packages[type]=wired(2);
for(const type of ['limitswitch','motor3ac'])packages[type]=wired(3);
for(const type of ['transformer','rgbstrip','ws2812','ws2811','threephase'])packages[type]=wired(4);
packages.wscontroller=wired(3);

// Parts that exist only in the schematic. Ammeters and the current path of a
// wattmeter stay as copper: they measure a wire.
export const virtualTypes=new Set(['ground','netlabel','note','probe','voltmeter','ammeter','ohmmeter','wattmeter','vcvs','vccs','ccvs','cccs','bsource','vswitch']);
export const shortedPins={ammeter:[[0,1]],wattmeter:[[0,1]]};

export function packageOptions(type,pinCount){
 const list=packages[type];
 if(list)return list;
 if(virtualTypes.has(type))return [];
 return pinCount>0?[pkg(head(Math.min(pinCount,40)),seq(pinCount),{generic:true})]:[];
}
// Chosen package of a component, with its pad map. A footprint picked by name from
// a KiCad library keeps the default map when its pin count still fits.
export function packageFor(c,pinCount){
 // Imported parts bring their own footprint and pad numbers.
 if(c.padList)return pkg(c.footprint||head(Math.min(c.padList.length,40)),c.padList,{generic:!c.footprint,...(c.hiddenPads?{power:c.hiddenPads}:{})});
 const options=packageOptions(c.type,pinCount);
 if(!options.length)return null;
 if(c.footprint){
  const known=options.find(o=>o.id===c.footprint);
  if(known)return known;
  return {...options[0],id:c.footprint,custom:true};
 }
 return options[0];
}
