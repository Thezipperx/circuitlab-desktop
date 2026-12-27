// KiCad symbols of isolators, relays drawn by position, steppers, protection arrays, analog
// switches, converter controllers, and the parts that share a bus with a microcontroller.
const channelKey=text=>/\d/.test(text)?text:String(text.charCodeAt(0)-64);
const megabits=text=>{const m=/(\d+(?:\.\d+)?)\s*-?\s*([KMG])\s*-?B(?:IT)?S?\b/.exec(text);return m?Number(m[1])*{K:1,M:1024,G:1048576}[m[2]]:null;};

export function recognizeBus(h){
 const {own,all,name,value,lib,about,functional,match,numbered,readValue,number,d}=h,label=h.pinName;
 const text=about.toUpperCase(),names=new Map(functional.map(p=>[label(p.name),p.number]));
 // A pin by its whole name, or by one of the names it shares.
 const get=(...wanted)=>{for(const w of wanted)if(names.has(w))return names.get(w);for(const w of wanted)for(const p of functional)if(label(p.name).split(/[/|]/).map((s,i)=>i&&label(p.name).split('/')[i-1]===''?'/'+s:s).includes(w))return p.number;return null;};
 const need=(...pins)=>pins.every(p=>p!==null&&p!==undefined),range=(prefix,from,to)=>Array.from({length:to-from+1},(_,i)=>get(prefix+(from+i)));
 const elements=(type,pins,list,props={},extra={})=>match(type,pins,{elements:list,...props},extra),loose={generic:true};
 const vcc=()=>get('VCC','VDD','V+','+VS','VS','DVDD','AVDD','V+/VREF','VDD/VREF'),gnd=()=>get('GND','VSS','V-','AGND','DGND','AVSS','VSS/GND','PAD/VSS'),sda=()=>get('SDA','SDI/SDA','SDA/SDI'),scl=()=>get('SCL','SCL/SCLK','SCLK/SCL');

 // ---- Isolation
 if(lib==='Isolator'||/^Driver_FET/.test(lib)){
  const v1=get('VDD1','VCC1','VDDA','VDD1A'),v2=get('VDD2','VCC2','VDDB','VDD2A'),g1=get('GND1','GNDA'),g2=get('GND2','GNDB');
  if(lib==='Isolator'&&need(v1,v2,g1,g2)&&!/I2C|I²C|(?<!LOW[- ])POWER|GATE/.test(text)){
   const sides=new Map();
   for(const p of functional){const m=/^V?(IN|I|OUT|O)([A-F]|\d)$/.exec(label(p.name)),w=/^([AB])(\d)$/.exec(label(p.name));if(m){const q=sides.get(channelKey(m[2]))||{};q[m[1][0]==='I'?'from':'to']=p;sides.set(channelKey(m[2]),q);}else if(w){const q=sides.get('ch'+w[2])||{};q[p.type==='input'?'from':'to']=p;sides.set('ch'+w[2],q);}}
   const channels=[...sides.values()].filter(q=>q.from&&q.to);
   if(channels.length)return elements('digiso',[v1,g1,get('EN1','ENA'),v2,g2,get('EN2','ENB'),...channels.flatMap(q=>[q.from.number,q.to.number])],channels.map((q,i)=>['i',6+2*i,7+2*i,q.from.x<0?0:1]),/FAIL-SAFE LOW|DEFAULT LOW/.test(text)||/F(BD|DBQ|DW|C|D)?$/.test(name)&&/^ISO/.test(name)?{defaultLevel:0}:{});
  }
  const a=get('A','AN'),k=get('C','K','CA'),out=get('VO','OUT'),supply=get('VCC','VDD'),ground=get('GND','VEE','VSS');
  if(need(a,k,out,supply,ground)&&!/DUAL/.test(text)){
   const driver=/GATE DRIVE/.test(text)||ground===get('VEE'),kind=driver||/NON[ -]?INVERT/.test(text)?1:/INVERTING|TLP27(48|45)/.test(text+name)&&!/LSTTL/.test(text)?2:0;
   return match('logicopto',[a,k,supply,get('EN'),out,ground],{outputKind:kind,...(driver?{outputResistance:3,value:.005}:{})},{generic:!/^(6N137|HCPL-?(06|26)|TLP250|HCPL-3120|HCNW26|VO26)/.test(name)});
  }
  const h11=/^H11L/.test(name)&&numbered('1','2','6','5','4');if(h11)return match('logicopto',['1','2','6',null,'4','5'],{value:.0016,forwardVoltage:1.2});
  if(/^H11AA/.test(name)&&numbered('1','2','5','4'))return match('optoac',['1','2','5','4'],{value:/CTR\s*(\d+)/.test(text)?Number(/CTR\s*(\d+)/.exec(text)[1]):50});
  if(/^TLP13[017]/.test(name)&&numbered('1','3','5','4'))return match('optoac',['1','3','5','4'],{value:75});
  if(/^(6N13[56]|HCPL-?(45|050|25)0?[23])/.test(name)&&numbered('2','3','6','5'))return match('optocoupler',['2','3','6','5'],{value:/CTR\s*(\d+)/.test(text)?Number(/CTR\s*(\d+)/.exec(text)[1]):18});
  if(/^HCPL-22[01][12]$/.test(name)){const o=/2$/.test(name)?'6':'7';if(numbered('2','3','5',o,'8'))return match('logicopto',['2','3','8',null,o,'5'],{outputKind:1,value:.0016});}
 }

 // ---- Relays drawn as KiCad does: coil on the left, each pole with its common below, the
 // closed contact above on the left and the open one on the right
 if(lib==='Relay'){
  const spots=new Map();for(const p of functional)if(!/^(SH|SHIELD)$/.test(label(p.name))&&p.number!=='SH')if(!spots.has(p.x+','+p.y))spots.set(p.x+','+p.y,p);
  const list=[...spots.values()],up=list.length?Math.sign(list.reduce((m,p)=>p.y>m?p.y:m,-Infinity)):0,xs=[...new Set(list.map(p=>p.x))].sort((a,b)=>a-b),column=x=>list.filter(p=>p.x===x),coils=xs.filter(x=>column(x).length===2&&column(x)[0].y===-column(x)[1].y);
  const m=/(\d+(?:\.\d+)?)\s*V/.exec(value)||/(\d+(?:\.\d+)?)\s?V(?:DC)?\s*COIL/.exec(text)||/(?:SIL|DIP|MS|UMS)(\d\d)/.exec(value)||/-(\d+(?:\.\d+)?)T?NU/.exec(value),volts=m?Number(m[1]):null,props=volts>0&&volts<=240?{value:volts}:{},extra={generic:!(volts>0)},ordered=x=>{const [a,b]=column(x);return a.y*up>b.y*up?[a.number,b.number]:[b.number,a.number];};
  if(up&&coils.includes(xs[0])&&list.every(p=>Math.abs(p.y)===Math.abs(list[0].y))){
   const coil=ordered(xs[0]);
   if(/SPST/.test(text+name)&&list.length===4||/REED/.test(text)&&list.length===4||/^(G5Q-1A|TE_PCH|SANYOU_SRD_FORM_B)/.test(name)&&list.length===4){
    if(column(xs.at(-1)).length===2){const [top,bottom]=ordered(xs.at(-1)),closed=/OPENING|FORM_B|1B/.test(text+name);return match('relay',[...coil,bottom,closed?top:null,closed?null:top],props,extra);}
   }
   const second=coils.find(x=>x!==xs[0]&&/DUAL|TWO|DOUBL|2 COIL|DUAL-?COIL|BISTABLE|LATCH/.test(text)),rest=list.filter(p=>p.x!==xs[0]&&p.x!==second),commons=rest.filter(p=>p.y*up<0).sort((a,b)=>a.x-b.x),poles=[];
   for(const c of commons){const near=rest.filter(p=>p.y*up>0&&Math.abs(p.x-c.x)<4),nc=near.find(p=>p.x<c.x),no=near.find(p=>p.x>c.x);if(nc||no)poles.push(c.number,nc?.number??null,no?.number??null);}
   if(poles.length&&poles.filter(Boolean).length===rest.length){
    if(second!==undefined)return match('relaylatch',[...coil,...ordered(second),...poles],props,extra);
    if(/P[12]-|LATCH|BISTABLE/.test(name+text)&&!/NON-?LATCH/.test(text))return match('relaylatch',[...coil,null,null,...poles],props,extra);
    return match(poles.length===3?'relay':'relay2',[...coil,...poles],props,extra);
   }
  }
 }

 // ---- Movement, triggers, chokes and protection
 if(/^STEPPER_MOTOR_BIPOLAR/.test(name)&&numbered('1','2','3','4'))return match('stepper',['1','2','3','4'],{},loose);
 if(/^STEPPER_MOTOR_UNIPOLAR/.test(name)){const pins=numbered('1','2','3','4','5','6')||(numbered('1','2','3','4','5')?['1','2','3','4','2','5']:null);if(pins)return match('stepper6',pins,{},loose);}
 if(/UNIJUNCTION/.test(text)&&!/P-?TYPE|PUJT/.test(text+name)){
  const e=get('E'),b1=get('B1'),b2=get('B2');if(need(e,b1,b2))return match('ujt',[e,b2,b1],{},loose);
  const a=get('A'),g=get('G'),k=get('K');if(need(a,g,k))return match('put',[a,g,k],{},loose);
 }
 if(/COMMON.?MODE.?CHOKE|CHOKE_COMMON/.test(text+name)&&functional.length===4){
  const left=functional.filter(p=>p.x<0).sort((a,b)=>b.y-a.y),right=functional.filter(p=>p.x>0).sort((a,b)=>b.y-a.y),unit=/(\d+(?:\.\d+)?)\s*([NUMµ])H\b/.exec(text),L=readValue(d.value,'inductor')||(unit?Number(unit[1])*{N:1e-9,U:1e-6,'µ':1e-6,M:1e-3}[unit[2]]:null);
  if(left.length===2&&right.length===2)return match('transformer',[left[0],right[0],left[1],right[1]].map(p=>p.number),{value:1,windingResistance:.05,...(L>0?{primaryInductance:L}:{primaryInductance:1e-3})},L>0?{}:loose);
 }
 if(/^D_TVS/.test(name)){const a=get('A1'),b=get('A2'),c=get('COMMON');if(need(a,b,c))return elements('dualdiode',[a,b,c],[['y',0,2,15],['y',1,2,15]],{},loose);if(need(a,b))return match('tvs',[a,b],{},loose);}
 if(lib==='Power_Protection'&&/ESD|TVS|TRANSIENT|SURGE|SUPPRESS/.test(text)&&!/SWITCH|EMI FILTER|LINE TERMINATION/.test(text)){
  const standoff=/(\d+)V(\d)/.exec(name)||/(\d+(?:\.\d+)?)\s*V(?:RWM|\s*(?:STANDOFF|WORKING|REVERSE))/.exec(text)||/(\d+(?:\.\d+)?)\s*V\b/.exec(text),volts=standoff?1.25*Number(standoff[2]!==undefined&&/^\d$/.test(standoff[2])?`${standoff[1]}.${standoff[2]}`:standoff[1]):6.5,whole=n=>all.find(p=>label(p.name)===n)?.number??null;
  const ground=get('GND','VN','VSS','A')??whole('A')??whole('GND')??whole('VSS'),rail=get('VBUS','VP','VCC'),kathodes=functional.filter(p=>/^K\d*$/.test(label(p.name))).map(p=>p.number),lines=functional.filter(p=>/^(I\/?O\d*|IO_?\d+|D\d?[+-]|D\d|CH\d|IN)$/.test(label(p.name))).map(p=>p.number);
  if(ground&&kathodes.length)return elements('dualdiode',[ground,...kathodes],kathodes.map((_,i)=>['z',0,i+1,volts]),{},loose);
  if(ground&&lines.length&&rail)return elements('dualdiode',[ground,rail,...lines],[['z',0,1,Math.max(volts,6.5)],...lines.flatMap((_,i)=>[['d',0,i+2],['d',i+2,1]])],{},loose);
  if(ground&&lines.length)return elements('dualdiode',[ground,...lines],lines.map((_,i)=>['z',0,i+1,volts]),{},loose);
 }
 if(/^R_SHUNT/.test(name)&&numbered('1','2','3','4')){const v=readValue(d.value,'resistor');return elements('resnet',['1','4','2','3'],[['r',0,1],['r',0,2,1e-3],['r',1,3,1e-3]],v>0?{value:v}:{value:.01},v>0?{}:{unread:true});}
 if(/^R_NETWORK_DIVIDERS/.test(name)){const a=get('COM1'),b=get('COM2'),mid=functional.filter(p=>/^R\d+$/.test(label(p.name))).map(p=>p.number),v=readValue(d.value,'resistor');if(need(a,b)&&mid.length)return elements('resnet',[a,b,...mid],mid.flatMap((_,i)=>[['r',0,i+2],['r',i+2,1]]),v>0?{value:v}:{},v>0?{}:{unread:true});}

 // ---- Current amplifiers with two references
 if(lib==='Amplifier_Current'){
  const plus=get('+','+IN','IN+'),minus=get('-','-IN','IN-'),ref1=get('REF1','VREF1'),ref2=get('REF2','VREF2'),out=get('OUT','VOUT')??functional.find(p=>p.type==='output')?.number??null,vp=get('V+','VS','VCC'),vn=gnd();
  const gain=/^INA240A(\d)/.test(name)?[20,50,100,200][Number(/^INA240A(\d)/.exec(name)[1])-1]:{INA282:50,INA283:200,INA284:500,INA285:1000,INA286:100,AD8205:50,AD8206:20,AD8210:20,AD8216:3,AD8417:60,AD8418:20}[/^[A-Z]+\d+/.exec(name)?.[0]]??(/(\d+(?:\.\d+)?)\s*V\/V/.test(text)?Number(/(\d+(?:\.\d+)?)\s*V\/V/.exec(text)[1]):null);
  if(need(plus,minus,ref1,ref2,out,vp,vn))return match('inampsupply',[plus,minus,null,null,vp,vn,ref1,out,ref2],{value:gain??20,highHeadroom:.1,lowHeadroom:.02},{generic:!gain});
 }

 // ---- Analog switches whose contacts have no names in KiCad
 if(lib==='Analog_Switch'||['1G3157','3157'].includes(number)){
  const whole=(...wanted)=>wanted.map(n=>all.find(p=>label(p.name)===n)?.number).find(Boolean)??null,vp=whole('V+','VDD','VCC'),vn=whole('GND','VSS'),ohm=/(\d+(?:\.\d+)?)\s*(M)?OHM/.exec(text)||/(\d+(?:\.\d+)?)\s*Ω/.exec(text),on=ohm?{onResistance:Math.max(.01,Number(ohm[1])*(ohm[2]?.001:1))}:{};
  // Closed with the input low, closed with it high, input, common.
  const throws=/^(ADG419|DG419|MAX319)/.test(name)?[['2','8','6','1']]:/^(FSA3157|NC7SB3157|74LVC1G3157|SN74LVC1G3157|TS5A3157)/.test(name)?[['3','1','6','4']]:/^TS5A2315[79]/.test(name)?[['9','2','1','10'],['7','4','5','6']]:/^(MAX333|MAX394|ADG734|ADG334|ADG333)/.test(name)?[['4','2','1','3'],['7','9','10','8'],['14','12','11','13'],['17','19','20','18']]:[];
  for(const set of throws)if(numbered(...set)&&need(vp,vn))return match('analogspdt',[set[0],set[1],set[2],vp,vn,set[3]],{...on,threshold:.35});
  if(/^(DG413|MAX314|ADG413)/.test(name)&&need(vp,vn))for(const [pins,low]of [[['2','1','3'],0],[['7','8','6'],1],[['10','9','11'],1],[['15','16','14'],0]])if(numbered(...pins))return match('cd4066',[pins[0],pins[1],vp,vn,pins[2]],{...on,...(low?{activeLow:1}:{})});
  const inputs=range('S',1,8),selects=range('A',0,2),common=get('D'),en=get('EN','/EN');
  if(inputs.every(Boolean)&&selects.every(Boolean)&&need(common,vp,vn))return match('cd4067',[...inputs,...Array(8).fill(null),...selects,null,en,vp,whole('GND')??vn,common],{...on,inhibitLevel:en&&en===get('/EN')?1:0,...(en?{}:{inhibitLevel:1})});
  if(d.units>1&&own.length&&own.every(p=>/^(V[+-]|VL|VDD|VSS|VCC|GND|EP)$/.test(label(p.name))))return {inert:true};
 }

 // ---- Converter controllers
 if(/^(TL|UC|UCC|KA|LM|SG|NCP|CS|ISL)[123]?[8]?\d*/.test(name)&&/PWM|PULSE/.test(text)){
  const pins=[get('COMP','COMPENSATION'),get('FB','VFB','INV'),get('CS','ISENSE'),get('RC','RT/CT'),get('REF','VREF'),get('VCC','VDD'),get('OUT','OUTPUT'),get('GND')],kind=/^(?:UCC?|TL|KA|SG|NCP|CS|LM)[1-3]?[1238]8[04](\d)/.exec(name)||/^UCC[1238]80(\d)/.exec(name)||/[1238]84(\d)/.exec(name);
  if(pins.every(Boolean)&&kind){
   const n=Number(kind[1]),bicmos=/^UCC/.test(name)&&/80\d/.test(name),limits=bicmos?[[7.2,6.9],[9.4,7.4],[12.5,8.3],[4.1,3.6],[12.5,8.3],[4.1,3.6]][n]:n%2===0?[16,10]:[8.4,7.6];
   if(limits)return match('uc3842',pins,{onVoltage:limits[0],offVoltage:limits[1],halfRate:(bicmos?[1,4,5]:[4,5]).includes(n)?1:0});
  }
 }
 if(/^(TL494|KA7500|TL594|DBL494|MB3759)/.test(name)){const pins=numbered('1','2','3','4','5','6','7','8','16','15','14','13','12','11','10','9');if(pins)return match('tl494',pins);}
 if(/^(SG|UC|KA)[123]525/.test(name)){const pins=numbered('1','2','3','4','5','6','7','8','16','15','14','13','12','11','10','9');if(pins)return match('sg3525',pins);}
 if(lib==='Driver_FET'){
  const hin=get('HIN','HI','IN','IN_H'),bar=get('/LIN'),lin=bar??get('LIN','LI','IN_L'),sd=get('/SD'),vs=get('VS','HS'),vb=get('VB','HB','BST','BOOT'),ho=get('HO','DH'),lo=get('LO','DL'),com=get('COM','VSS','GND'),supply=get('VCC','VDD'),half=hin===get('IN')&&!lin;
  if(need(hin,vs,vb,ho,lo,com,supply)&&(lin||half&&(sd||/^IRS?2111/.test(name)))&&!get('HIN1','HO1'))return match('gatedriver',[supply,hin,lin??sd??supply,com,vb,ho,vs,lo],{inputMode:half?2:bar?1:0,minimumSupply:/^(HIP|LM510|MAX15|MIC4604)/.test(name)?6:8},loose);
 }
 if(/^Regulator_Switching|^Converter_ACDC/.test(lib)){
  const drain=get('D','DRAIN'),source=get('S','SOURCE'),limit={TNY263:.21,TNY264:.25,TNY265:.275,TNY266:.35,TNY267:.45,TNY268:.55,TNY274:.25,TNY275:.275,TNY276:.35,TNY277:.45,TNY278:.55,TNY279:.65,TNY280:.75,LNK302:.136,LNK304:.257,LNK305:.375,LNK306:.482,LNK3204:.257,LNK3205:.375,LNK3206:.482,TOP221:.25,TOP222:.5,TOP223:1,TOP224:1.5,TOP225:2,TOP226:2.5,TOP227:3}[/^(TNY\d{3}|LNK\d{3,4}|TOP\d{3})/.exec(name)?.[0]],props=limit?{value:limit}:{},extra={generic:!limit};
  if(need(drain,source)){
   if(/^TNY/.test(name)&&need(get('BP','BP/M'),get('EN','EN/UV')))return match('offline',[get('BP','BP/M'),get('EN','EN/UV'),drain,source],{...props,frequency:132000,controlMode:0},extra);
   if(/^LNK(30\d|32\d\d)/.test(name)&&need(get('BP','BP/M'),get('FB')))return match('offline',[get('BP','BP/M'),get('FB'),drain,source],{...props,frequency:66000,controlMode:1},extra);
   if(/^TOP/.test(name)&&get('C'))return match('offline',[get('C'),null,drain,source],{...props,value:limit??1,frequency:/^TOP(1|2[0-4])/.test(name)?100000:132000,controlMode:2,quiescentCurrent:.0012},extra);
  }
 }

 // ---- Oscillators of the CD4000 family
 if(number==='4046'){const pins=['14','3','9','5','6','7','11','12','16','8','2','13','1','4','10'];if(numbered(...pins))return match('cd4046',pins);}
 if(number==='4047'||/^4047/.test(name)){const pins=numbered('1','2','3','4','5','6','8','9','14','7','13','10','11');if(pins)return match('cd4047',pins);}
 if(/^4046/.test(name)&&numbered('14','3','9','5','6','7','11','12','16','8','2','13','1','4','10'))return match('cd4046',['14','3','9','5','6','7','11','12','16','8','2','13','1','4','10']);
 if(number==='386'){const inputs=own.filter(p=>p.type==='input'),out=own.find(p=>p.type==='output'),vp=all.find(p=>label(p.name)==='VCC'),vn=all.find(p=>label(p.name)==='GND');if(inputs.length===2&&out&&vp&&vn)return match('hc86',[...inputs.map(p=>p.number),vp.number,vn.number,out.number]);}

 // ---- Memories
 if(/^Memory_/.test(lib)){
  const size=megabits(text),cs=get('/CS','/CE','CS','/S'),so=get('SO','DO','MISO','Q','DO/IO1','SO/SIO1','SO/IO1'),si=get('SI','DI','MOSI','DI/IO0','SI/SIO0','SI/IO0'),sck=get('SCK','SCLK','CLK','C'),power=vcc(),ground=gnd();
  if(need(cs,so,si,sck,power,ground)&&!/^(93|M93|AT93|AT45|XTSD|CAT93)/.test(name)&&!/MICROWIRE|NAND|SD2/.test(text)){
   const kind=/FLASH/.test(text+lib.toUpperCase())?2:/SRAM|\bRAM\b/.test(text)&&!/FRAM|FERRO/.test(text)?1:0;
   return match('spimemory',[cs,so,get('/WP','/W'),ground,power,get('/HOLD','/HOLD//RESET'),sck,si],{memoryKind:kind,...(size?{size:Math.min(131072,Math.round(size))}:{}),...(/FRAM|FERRO/.test(text)?{writeTime:0}:{})},{generic:!size});
  }
  if(need(sda(),scl(),power,ground)){
   const bits=size??(Number(/24\D{0,3}C?S?(\d{2,4})/.exec(name)?.[1])||null);
   return match('i2ceeprom',[get('A0','E0'),get('A1','E1'),get('A2','E2'),ground,power,get('WP','/WC'),scl(),sda()],{...(bits?{size:Math.min(1024,Math.round(bits))}:{}),...(/FRAM|FERRO/.test(text)?{writeTime:0}:{})},{generic:!bits});
  }
  const line=(prefixes,n)=>functional.find(p=>prefixes.some(x=>label(p.name)===x+n))?.number??null,address=Array.from({length:15},(_,n)=>line(['A'],n)),data=Array.from({length:8},(_,n)=>line(['D','Q','DQ','IO','I/O'],n)),ce=get('/CE','/CS','/E'),oe=get('/OE','/G'),we=get('/WE','/W');
  if(data.every(Boolean)&&address.slice(0,11).every(Boolean)&&!line(['A'],15)&&!line(['A'],16)&&!line(['D','Q','DQ','IO','I/O'],8)&&need(ce,oe,power,ground))return match('parmemory',[...address,...data,ce,oe,we??power,power,ground],{writable:we?1:0});
 }

 // ---- Converters
 if(/^MCP3[02]0[48]/.test(name)){const pins=[...range('CH',0,7),get('VDD'),get('VREF'),get('AGND'),get('CLK'),get('DOUT'),get('DIN'),get('/CS','/CS/SHDN'),get('DGND')];if(need(...pins.slice(8)))return match('mcp3008',pins,{resolution:/^MCP32/.test(name)?1:0});}
 if(/^ADS1[01]1[345]/.test(name)&&need(sda(),scl(),vcc(),gnd(),get('AIN0')))return match('ads1115',[...range('AIN',0,3),get('ADDR'),vcc(),gnd(),sda(),scl(),get('ALERT','ALERT/RDY')],{resolution:/^ADS10/.test(name)?1:0});
 if(/^HX711/.test(name)){const pins=[get('INA+','INPA'),get('INA-','INNA'),get('INB+','INPB'),get('INB-','INNB'),get('AVDD','VCC','DVDD','VDD'),get('AGND','GND'),get('PD_SCK','SCK'),get('DOUT','DT')];if(need(...pins.slice(0,2),...pins.slice(4)))return match('hx711',pins);}
 if(/^MCP4[89][012][12]/.test(name)){
  const inner=/^MCP48/.test(name),power=get('VDD'),pins=[power,get('/CS'),get('SCK'),get('SDI'),get('/LDAC'),get('VSS','AVSS'),get('VREFA','VREF'),get('VOUTA','VA','VOUT'),get('VREFB'),get('VOUTB','VB'),get('/SHDN')??power];
  if(need(...pins.slice(0,6),pins[7])&&(inner||pins[6]))return match('mcp4922',pins,inner?{internalReference:2.048}:{});
 }
 if(/^MCP4725/.test(name)){const pins=[get('VDD'),get('VSS'),sda(),scl(),get('A0'),get('VOUT')];if(pins.every(Boolean))return match('mcp4725',pins);}

 // ---- Sensors, clocks and expanders
 if(/^(DS18B20|DS1822|MAX31820)/.test(name)&&!/PAR/.test(name)){const pins=[gnd(),get('DQ'),get('VDD')];if(pins.every(Boolean))return match('ds18b20',pins);}
 if(/^(DHT|CHT|AM230)/.test(name)){const pins=[get('VDD','VCC'),get('DATA','SDA','OUT'),gnd()];if(pins.every(Boolean))return match('dht',pins,{model:/11/.test(name)?0:1});}
 if(/^(LM75|TMP75|TMP102|TMP112|TMP1075|PCT2075|MCP980[0-3]|STLM75|DS1775|DS75)/.test(name)){const pins=[sda()??get('SDA'),scl()??get('SCLK'),get('OS','O.S.','ALERT','/ALERT'),gnd(),vcc()];if(need(pins[0],pins[1],pins[3],pins[4]))return match('i2ctemp',[...pins,get('A0','ADD0'),get('A1'),get('A2')],{resolution:/^(TMP|MCP980)/.test(name)?1:0});}
 if(/^(SI702[01]|HTU2|SHT2[015])/.test(name)&&need(vcc(),gnd(),sda(),scl()))return match('si7021',[vcc(),gnd(),sda(),scl()]);
 if(/^DS(1307|3231|3232)/.test(name)&&need(vcc(),gnd(),sda(),scl()))return match('rtc',[vcc(),gnd(),get('VBAT'),sda(),scl(),get('SQW','SQW/OUT','/INT/SQW')],{clockModel:/^DS1307/.test(name)?1:0});
 if(/^MPU-?6050/.test(name)&&need(vcc(),gnd(),sda(),scl()))return match('mpu6050',[vcc(),gnd(),get('AD0'),sda(),scl(),get('INT')]);
 if(/^PCF8574(?!\d)/.test(name)){const pins=[...range('A',0,2),sda(),scl(),get('/INT'),vcc(),gnd(),...range('P',0,7)];if(need(...pins.slice(3,5),...pins.slice(6)))return match('pcf8574',pins,{baseAddress:/^PCF8574A/.test(name)?1:0});}
 if(/^MCP23017/.test(name)){const pins=[sda(),scl(),...range('A',0,2),get('/RESET'),vcc(),gnd(),...range('GPA',0,7),...range('GPB',0,7)];if(need(pins[0],pins[1]??get('SCK'),...pins.slice(5)))return match('mcp23017',pins.map((p,i)=>i===1?p??get('SCK'):p));}
 return undefined;
}
