// Logic families 74xx and CD4000 written as one table: each row says what a chip does with
// its input levels and, for sequential ones, how its state moves. Every part has explicit
// supply terminals. `pads` are the standard package pins: inputs, VCC, GND, outputs.
import {Device,complete} from './device-core.mjs';
import {poweredOutput} from './supply-devices.mjs';

const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false)=>({label,value,unit,min,max,integer});
const words=text=>text?text.split(' '):[];
const names=(prefix,from,to)=>Array.from({length:to-from+1},(_,i)=>prefix+(from+i)).join(' ');
const num=(i,from,count)=>{let n=0;for(let k=0;k<count;k++)if(i[from+k])n+=2**k;return n;};
const bits=(n,count)=>Array.from({length:count},(_,k)=>Math.floor(n/2**k)%2===1);
const z=count=>Array(count).fill(null);
const all=(i,n=i.length)=>i.slice(0,n).every(Boolean),any=(i,n=i.length)=>i.slice(0,n).some(Boolean);
const SEGMENTS=[0x3f,0x06,0x5b,0x4f,0x66,0x6d,0x7d,0x07,0x7f,0x6f];

const rows={};
// part, function, inputs, outputs and what they do. `demo` drives the example: c, d and e are
// clocks from fast to slow, 0 and 1 are fixed levels.
const add=(type,part,name,inputs,outputs,rule,extra={})=>{rows[type]={type,part,name,inputs:words(inputs),outputs:words(outputs),rule,demo:'cde1111111111111111111'.slice(0,words(inputs).length),...extra};};

// ---- Gates, one section each -------------------------------------------------------------
const ABC='A B C',ABCD='A B C D',EIGHT='A B C D E F G H';
add('hc10','74HC10','NAND de 3 entradas',ABC,'Y',i=>[!all(i)],{section:'1/3'});
add('hc11','74HC11','AND de 3 entradas',ABC,'Y',i=>[all(i)],{section:'1/3'});
add('hc27','74HC27','NOR de 3 entradas',ABC,'Y',i=>[!any(i)],{section:'1/3'});
add('cd4075','CD4075','OR de 3 entradas',ABC,'Y',i=>[any(i)],{section:'1/3'});
add('hc20','74HC20','NAND de 4 entradas',ABCD,'Y',i=>[!all(i)],{section:'1/2'});
add('hc21','74HC21','AND de 4 entradas',ABCD,'Y',i=>[all(i)],{section:'1/2'});
add('cd4002','CD4002','NOR de 4 entradas',ABCD,'Y',i=>[!any(i)],{section:'1/2',demo:'cde0'});
add('cd4072','CD4072','OR de 4 entradas',ABCD,'Y',i=>[any(i)],{section:'1/2',demo:'cde0'});
add('hc30','74HC30','NAND de 8 entradas',EIGHT,'Y',i=>[!all(i)]);
add('cd4078','CD4078','NOR de 8 entradas',EIGHT,'Y',i=>[!any(i)],{demo:'cde00000'});
add('hc03','74HC03','NAND de colector abierto','A B','Y',i=>[!all(i)],{section:'1/4',open:true});
add('hc05','74HC05','inversor de colector abierto','A','Y',i=>[!i[0]],{section:'1/6',open:true});
add('hc07','74HC07','buffer de colector abierto','A','Y',i=>[i[0]],{section:'1/6',open:true});
add('hc09','74HC09','AND de colector abierto','A B','Y',i=>[all(i)],{section:'1/4',open:true});
add('hc125','74HC125','buffer de tres estados','A OE̅','Y',i=>[i[1]?null:i[0]],{section:'1/4',demo:'ce'});
add('hc126','74HC126','buffer de tres estados, OE alto','A OE','Y',i=>[i[1]?i[0]:null],{section:'1/4',demo:'ce'});

// ---- Bus drivers and registers ------------------------------------------------------------
const A8=names('A',0,7),B8=names('B',0,7),D8=names('D',0,7),Q8=names('Q',0,7),Y8=names('Y',0,7),DEMO8='cde10101';
const driver=(invert,low)=>i=>[...i.slice(1,5).map(v=>i[0]?null:v!==invert),...i.slice(6,10).map(v=>i[5]!==low?null:v!==invert)];
const PADS_DRIVER='1,2,4,6,8,19,11,13,15,17,20,10,18,16,14,12,9,7,5,3',DRIVER_IN='1OE̅ 1A0 1A1 1A2 1A3 2OE̅ 2A0 2A1 2A2 2A3',DRIVER_OUT='1Y0 1Y1 1Y2 1Y3 2Y0 2Y1 2Y2 2Y3';
add('hc240','74HC240','8 inversores de tres estados',DRIVER_IN,DRIVER_OUT,driver(true,false),{pads:PADS_DRIVER,demo:'0cde10cd01'});
add('hc241','74HC241','8 buffers de tres estados, OE complementarios',DRIVER_IN.replace('2OE̅','2OE'),DRIVER_OUT,driver(false,true),{pads:PADS_DRIVER,demo:'0cde11cd01'});
add('hc244','74HC244','8 buffers de tres estados',DRIVER_IN,DRIVER_OUT,driver(false,false),{pads:PADS_DRIVER,demo:'0cde10cd01'});
const PADS_FLOW='1,19,2,3,4,5,6,7,8,9,20,10,18,17,16,15,14,13,12,11';
add('hc540','74HC540','8 inversores de tres estados','OE̅1 OE̅2 '+A8,Y8,i=>i.slice(2).map(v=>i[0]||i[1]?null:!v),{pads:PADS_FLOW,demo:'00'+DEMO8});
add('hc541','74HC541','8 buffers de tres estados','OE̅1 OE̅2 '+A8,Y8,i=>i.slice(2).map(v=>i[0]||i[1]?null:v),{pads:PADS_FLOW,demo:'00'+DEMO8});
const six=(invert,split)=>i=>i.slice(2).map((v,k)=>(split?i[k<4?0:1]:i[0]||i[1])?null:v!==invert),PADS_SIX='1,15,2,4,6,10,12,14,16,8,3,5,7,9,11,13',IN_SIX='OE̅1 OE̅2 '+names('A',0,5),OUT_SIX=names('Y',0,5);
add('hc365','74HC365','6 buffers de tres estados',IN_SIX,OUT_SIX,six(false,false),{pads:PADS_SIX,demo:'00cde101'});
add('hc366','74HC366','6 inversores de tres estados',IN_SIX,OUT_SIX,six(true,false),{pads:PADS_SIX,demo:'00cde101'});
add('hc367','74HC367','4 + 2 buffers de tres estados',IN_SIX,OUT_SIX,six(false,true),{pads:PADS_SIX,demo:'00cde101'});
add('hc368','74HC368','4 + 2 inversores de tres estados',IN_SIX,OUT_SIX,six(true,true),{pads:PADS_SIX,demo:'00cde101'});
// A transceiver has no fixed outputs: its rule gives both sides, and the idle one is released.
add('hc245','74HC245','transceptor de 8 bits','DIR OE̅',A8+' '+B8,(i,s,o)=>i[1]?z(16):i[0]?[...z(8),...o.slice(0,8)]:[...o.slice(8),...z(8)],{pads:'1,19,20,10,2,3,4,5,6,7,8,9,18,17,16,15,14,13,12,11',readsOutputs:true,demo:'10'});
const PADS_273='1,11,3,4,7,8,13,14,17,18,20,10,2,5,6,9,12,15,16,19',PADS_573='1,11,2,3,4,5,6,7,8,9,20,10,19,18,17,16,15,14,13,12';
const loads=(s,i,go)=>go?num(i,2,8):s;
add('hc273','74HC273','registro de 8 bits con borrado','CLR̅ CLK '+D8,Q8,(i,s)=>bits(s,8),{step:(s,i,rise)=>i[0]?loads(s,i,rise(1)):0,pads:PADS_273,demo:'1cde101010'});
add('hc377','74HC377','registro de 8 bits con habilitación','E̅ CLK '+D8,Q8,(i,s)=>bits(s,8),{step:(s,i,rise)=>loads(s,i,rise(1)&&!i[0]),pads:PADS_273,demo:'0cde101010'});
for(const [type,part,pads]of [['hc373','74HC373',PADS_273],['hc573','74HC573',PADS_573]])add(type,part,'latch de 8 bits de tres estados','OE̅ LE '+D8,Q8,(i,s)=>i[0]?z(8):bits(i[1]?num(i,2,8):s,8),{step:(s,i)=>loads(s,i,i[1]),pads,demo:'0ecd101010'});
for(const [type,part,pads]of [['hc374','74HC374',PADS_273],['hc574','74HC574',PADS_573]])add(type,part,'registro de 8 bits de tres estados','OE̅ CLK '+D8,Q8,(i,s)=>i[0]?z(8):bits(s,8),{step:(s,i,rise)=>loads(s,i,rise(1)),pads,demo:'0cde101010'});
add('hc174','74HC174','6 flip-flops D','CLR̅ CLK '+names('D',0,5),names('Q',0,5),(i,s)=>bits(s,6),{step:(s,i,rise)=>!i[0]?0:rise(1)?num(i,2,6):s,pads:'1,9,3,4,6,11,13,14,16,8,2,5,7,10,12,15',demo:'1cde1010'});
add('hc175','74HC175','4 flip-flops D con salidas complementarias','CLR̅ CLK '+names('D',0,3),names('Q',0,3)+' Q̅0 Q̅1 Q̅2 Q̅3',(i,s)=>[...bits(s,4),...bits(s,4).map(v=>!v)],{step:(s,i,rise)=>!i[0]?0:rise(1)?num(i,2,4):s,pads:'1,9,4,5,12,13,16,8,2,7,10,15,3,6,11,14',demo:'1cde10'});
add('hc259','74HC259','latch direccionable de 8 bits','A B C D G̅ CLR̅',Q8,(i,s)=>bits(s,8),{step:(s,i)=>{const at=2**num(i,0,3),on=Math.floor(s/at)%2===1;if(!i[4])return i[5]?s+(i[3]-on)*at:i[3]?at:0;return i[5]?s:0;},pads:'1,2,3,13,14,15,16,8,4,5,6,7,9,10,11,12',demo:'cde101'});

// ---- Selectors, decoders and arithmetic ---------------------------------------------------
add('hc151','74HC151','multiplexor de 8 a 1','D0 D1 D2 D3 D4 D5 D6 D7 A B C G̅','Y W̅',i=>{const v=!i[11]&&i[num(i,8,3)];return [v,!v];},{pads:'4,3,2,1,15,14,13,12,11,10,9,7,16,8,5,6',demo:'01011010cde0'});
const pick4=(i,first,select)=>i[first+num(i,select,2)];
add('hc153','74HC153','doble multiplexor de 4 a 1','A B 1G̅ 1C0 1C1 1C2 1C3 2G̅ 2C0 2C1 2C2 2C3','1Y 2Y',i=>[!i[2]&&pick4(i,3,0),!i[7]&&pick4(i,8,0)],{pads:'14,2,1,6,5,4,3,15,10,11,12,13,16,8,7,9',demo:'cd0010101010'});
const two=(invert,idle)=>i=>[0,1,2,3].map(k=>i[1]?idle:i[(i[0]?6:2)+k]!==invert),PADS_157='1,15,2,5,11,14,3,6,10,13,16,8,4,7,9,12',IN_157='S G̅ '+names('A',0,3)+' '+names('B',0,3),Y4=names('Y',0,3);
add('hc157','74HC157','4 multiplexores de 2 a 1',IN_157,Y4,two(false,false),{pads:PADS_157,demo:'c001011010'});
add('hc158','74HC158','4 multiplexores de 2 a 1, inversores',IN_157,Y4,two(true,true),{pads:PADS_157,demo:'c001011010'});
add('hc257','74HC257','4 multiplexores de 2 a 1 de tres estados',IN_157.replace('G̅','OE̅'),Y4,two(false,null),{pads:PADS_157,demo:'c001011010'});
const one=(n,count,level=true)=>Array.from({length:count},(_,k)=>(k===n)===level);
add('hc139','74HC139','decodificador de 2 a 4','G̅ A B','Y̅0 Y̅1 Y̅2 Y̅3',i=>one(i[0]?-1:num(i,1,2),4,false),{section:'1/2',padSets:['1,2,3,16,8,4,5,6,7','15,14,13,16,8,12,11,10,9'],demo:'0cd'});
add('hc154','74HC154','decodificador de 4 a 16','A B C D G̅1 G̅2',names('Y̅',0,15),i=>one(i[4]||i[5]?-1:num(i,0,4),16,false),{pads:'23,22,21,20,18,19,24,12,1,2,3,4,5,6,7,8,9,10,11,13,14,15,16,17',demo:'cde000'});
add('hc238','74HC238','decodificador de 3 a 8, activo alto','A B C G1 G̅2A G̅2B',Y8,i=>one(i[3]&&!i[4]&&!i[5]?num(i,0,3):-1,8),{pads:'1,2,3,6,4,5,16,8,15,14,13,12,11,10,9,7',demo:'cde100'});
add('hc42','74HC42','decodificador BCD a decimal','A B C D',names('Y̅',0,9),i=>one(num(i,0,4),10,false),{pads:'15,14,13,12,16,8,1,2,3,4,5,6,7,9,10,11',demo:'cde0'});
add('cd4028','CD4028','decodificador BCD a decimal','A B C D',names('Y',0,9),i=>one(num(i,0,4),10),{pads:'10,13,12,11,16,8,3,14,2,15,1,6,7,4,9,5',demo:'cde0'});
add('hc148','74HC148','codificador de prioridad de 8 a 3',names('I̅',0,7)+' EI̅','A̅0 A̅1 A̅2 GS̅ EO̅',i=>{if(i[8])return Array(5).fill(true);const top=i.slice(0,8).lastIndexOf(false);return top<0?[true,true,true,true,false]:[...bits(7-top,3),false,true];},{pads:'10,11,12,13,1,2,3,4,5,16,8,9,7,6,14,15',demo:'111ced110'});
add('hc147','74HC147','codificador de prioridad decimal',names('I̅',1,9),'A̅ B̅ C̅ D̅',i=>bits(15-(i.lastIndexOf(false)+1),4),{pads:'11,12,13,1,2,3,4,5,10,16,8,9,7,6,14',demo:'11cde1111'});
add('hc85','74HC85','comparador de 4 bits','A0 A1 A2 A3 B0 B1 B2 B3 A<B A=B A>B','A>B A=B A<B',i=>{const a=num(i,0,4),b=num(i,4,4);return a>b?[true,false,false]:a<b?[false,false,true]:i[9]?[false,true,false]:[!i[8],false,!i[10]];},{pads:'10,12,13,15,9,11,14,1,2,3,4,16,8,5,6,7',demo:'cde01100010'});
add('hc688','74HC688','comparador de igualdad de 8 bits','G̅ '+names('P',0,7)+' '+names('Q',0,7),'P=Q̅',i=>[i[0]||num(i,1,8)!==num(i,9,8)],{pads:'1,2,4,6,8,11,13,15,17,3,5,7,9,12,14,16,18,20,10,19',demo:'0c1010101'+'11010101'});
add('hc280','74HC280','generador de paridad de 9 bits','A B C D E F G H I','PAR IMPAR',i=>{const odd=i.filter(Boolean).length%2===1;return [!odd,odd];},{pads:'8,9,10,11,12,13,1,2,4,14,7,5,6',demo:'cde000000'});
add('hc47','74LS47','decodificador BCD para ánodo común','A B C D LT̅ BI̅ RBI̅','a̅ b̅ c̅ d̅ e̅ f̅ g̅',i=>{const n=num(i,0,4),mask=!i[5]?0:!i[4]?127:n===0&&!i[6]?0:SEGMENTS[n]??0;return bits(mask,7).map(on=>!on);},{open:true,pads:'7,1,2,6,3,4,5,16,8,13,12,11,10,9,15,14',demo:'cde0111'});

// ---- Counters ------------------------------------------------------------------------------
const Q4='QA QB QC QD';
add('hc90','74LS90','contador de décadas','CKA CKB R01 R02 R91 R92',Q4,(i,s)=>[s%2===1,...bits(s>>1,3)],{step:(s,i,rise,fall)=>{if(i[4]&&i[5])return 9;if(i[2]&&i[3])return 0;let a=s%2,b=s>>1;if(fall(0))a^=1;if(fall(1))b=(b+1)%5;return a+2*b;},pads:'14,1,2,3,6,7,5,10,12,9,8,11',demo:'cd0000'});
add('hc93','74LS93','contador binario de 4 bits','CKA CKB R01 R02',Q4,(i,s)=>bits(s,4),{step:(s,i,rise,fall)=>{if(i[2]&&i[3])return 0;let a=s%2,b=s>>1;if(fall(0))a^=1;if(fall(1))b=(b+1)%8;return a+2*b;},pads:'14,1,2,3,5,10,12,9,8,11',demo:'cd00'});
const LOADED='CLR̅ CLK A B C D ENP LOAD̅ ENT',PADS_161='1,2,3,4,5,6,7,9,10,16,8,14,13,12,11,15';
const loadable=(top,async)=>({step:(s,i,rise)=>{if(async&&!i[0])return 0;if(!rise(1))return s;if(!i[0])return 0;if(!i[7])return num(i,2,4);return i[6]&&i[8]?(s>=top?0:s+1):s;},pads:PADS_161,demo:'1c0000111'});
for(const [type,part,top,async,name]of [['hc160','74HC160',9,true,'contador de décadas con carga'],['hc161','74HC161',15,true,'contador de 4 bits con carga'],['hc162','74HC162',9,false,'contador de décadas, borrado sincrónico'],['hc163','74HC163',15,false,'contador de 4 bits, borrado sincrónico']])add(type,part,name,LOADED,Q4+' RCO',(i,s)=>[...bits(s,4),i[8]&&s===top],loadable(top,async));
for(const [type,part,top]of [['hc190','74HC190',9],['hc191','74HC191',15]])add(type,part,(top===9?'contador de décadas':'contador de 4 bits')+' reversible','A B C D CTEN̅ D/U̅ LOAD̅ CLK',Q4+' MAX RCO̅',(i,s)=>{const end=i[5]?s===0:s===top;return [...bits(s,4),end,!(end&&!i[4]&&!i[7])];},{step:(s,i,rise)=>!i[6]?num(i,0,4):rise(7)&&!i[4]?i[5]?(s===0?top:s-1):(s>=top?0:s+1):s,pads:'15,1,10,9,4,5,11,14,16,8,3,2,6,7,12,13',demo:'0000001c'});
for(const [type,part,top]of [['hc192','74HC192',9],['hc193','74HC193',15]])add(type,part,(top===9?'contador de décadas':'contador de 4 bits')+' con dos relojes','A B C D UP DOWN LOAD̅ CLR',Q4+' CO̅ BO̅',(i,s)=>[...bits(s,4),!(s===top&&!i[4]),!(s===0&&!i[5])],{step:(s,i,rise)=>i[7]?0:!i[6]?num(i,0,4):rise(4)&&i[5]?(s>=top?0:s+1):rise(5)&&i[4]?(s===0?top:s-1):s,pads:'15,1,10,9,5,4,11,14,16,8,3,2,6,7,12,13',demo:'0000c110'});
add('hc393','74HC393','contador binario de 4 bits','CLK CLR',Q4,(i,s)=>bits(s,4),{section:'1/2',step:(s,i,rise,fall)=>i[1]?0:fall(0)?(s+1)%16:s,padSets:['1,2,14,7,3,4,5,6','13,12,14,7,11,10,9,8'],demo:'c0'});
add('hc390','74HC390','contador de décadas','CKA CLR CKB',Q4,(i,s)=>bits(s,4),{section:'1/2',step:(s,i,rise,fall)=>{if(i[1])return 0;let a=s%2,b=s>>1;if(fall(0))a^=1;if(fall(2))b=(b+1)%5;return a+2*b;},padSets:['1,2,4,16,8,3,5,6,7','15,14,12,16,8,13,11,10,9'],demo:'c0d'});
const ripple=(type,part,stages,list,pads)=>add(type,part,`contador binario de ${stages} etapas`,'CLK RST',list.map(n=>'Q'+n).join(' '),(i,s)=>{const b=bits(s,stages);return list.map(n=>b[n-1]);},{step:(s,i,rise,fall)=>i[1]?0:fall(0)?(s+1)%2**stages:s,pads,demo:'f0'});
ripple('cd4020','CD4020',14,[1,4,5,6,7,8,9,10,11,12,13,14],'10,11,16,8,9,7,5,4,6,13,12,14,15,1,2,3');
ripple('cd4024','CD4024',7,[1,2,3,4,5,6,7],'1,2,14,7,12,11,9,6,5,4,3');
ripple('cd4040','CD4040',12,[1,2,3,4,5,6,7,8,9,10,11,12],'10,11,16,8,9,7,6,5,3,2,4,13,12,14,15,1');
add('cd4060','CD4060','contador de 14 etapas con oscilador','CLK RST','φ̅ φ Q4 Q5 Q6 Q7 Q8 Q9 Q10 Q12 Q13 Q14',(i,s)=>{const b=bits(s,14);return [!i[0]||i[1],i[0]&&!i[1],...[4,5,6,7,8,9,10,12,13,14].map(n=>b[n-1])];},{step:(s,i,rise,fall)=>i[1]?0:fall(0)?(s+1)%16384:s,pads:'11,12,16,8,10,9,7,5,4,6,14,13,15,1,2,3',demo:'f0'});
for(const [type,part,top]of [['cd4518','CD4518',9],['cd4520','CD4520',15]])add(type,part,top===9?'contador BCD':'contador binario de 4 bits','CLK EN RST',names('Q',1,4),(i,s)=>bits(s,4),{section:'1/2',step:(s,i,rise,fall)=>i[2]?0:rise(0)&&i[1]||fall(1)&&!i[0]?(s>=top?0:s+1):s,padSets:['1,2,7,16,8,3,4,5,6','9,10,15,16,8,11,12,13,14'],demo:'c10'});
for(const [type,part,top]of [['cd4510','CD4510',9],['cd4516','CD4516',15]])add(type,part,(top===9?'contador BCD':'contador binario')+' reversible','CLK CIN̅ U/D̅ PE RST P1 P2 P3 P4',names('Q',1,4)+' CO̅',(i,s)=>[...bits(s,4),!(!i[1]&&(i[2]?s===top:s===0))],{step:(s,i,rise)=>i[4]?0:i[3]?num(i,5,4):rise(0)&&!i[1]?i[2]?(s>=top?0:s+1):(s===0?top:s-1):s,pads:'15,5,10,1,9,4,12,13,3,16,8,6,11,14,2,7',demo:'c01000000'});
add('cd4029','CD4029','contador reversible binario o BCD','CLK CIN̅ U/D̅ B/D̅ PE J1 J2 J3 J4',names('Q',1,4)+' CO̅',(i,s)=>[...bits(s,4),!(!i[1]&&(i[2]?s===(i[3]?15:9):s===0))],{step:(s,i,rise)=>{const top=i[3]?15:9;return i[4]?num(i,5,4):rise(0)&&!i[1]?i[2]?(s>=top?0:s+1):(s===0?top:s-1):s;},pads:'15,5,10,9,1,4,12,13,3,16,8,6,11,14,2,7',demo:'c01100000'});
add('cd4022','CD4022','contador Johnson de 8 salidas','CLK INH RST',names('Q',0,7)+' CO',(i,s)=>[...one(s,8),s<4],{step:(s,i,rise,fall)=>i[2]?0:rise(0)&&!i[1]||fall(1)&&i[0]?(s+1)%8:s,pads:'14,13,15,16,8,2,1,3,7,11,4,5,10,12',demo:'c00'});

// ---- Shift registers -----------------------------------------------------------------------
add('hc164','74HC164','registro de desplazamiento serie-paralelo','A B CLR̅ CLK',Q8,(i,s)=>bits(s,8),{step:(s,i,rise)=>!i[2]?0:rise(3)?(s*2)%256+(i[0]&&i[1]?1:0):s,pads:'1,2,9,8,14,7,3,4,5,6,10,11,12,13',demo:'e11c'});
add('hc194','74HC194','registro de desplazamiento bidireccional','CLR̅ SR A B C D SL S0 S1 CLK',Q4,(i,s)=>bits(s,4),{step:(s,i,rise)=>!i[0]?0:!rise(9)?s:i[7]&&i[8]?num(i,2,4):i[7]?(s*2)%16+(i[1]?1:0):i[8]?Math.floor(s/2)+(i[6]?8:0):s,pads:'1,2,3,4,5,6,7,9,10,11,16,8,15,14,13,12',demo:'1e0000010c'});
add('cd4015','CD4015','registro de desplazamiento de 4 bits','D CLK RST',names('Q',1,4),(i,s)=>bits(s,4),{section:'1/2',step:(s,i,rise)=>i[2]?0:rise(1)?(s*2)%16+(i[0]?1:0):s,padSets:['7,9,6,16,8,5,4,3,10','15,1,14,16,8,13,12,11,2'],demo:'ec0'});
for(const [type,part,async]of [['cd4014','CD4014',false],['cd4021','CD4021',true]])add(type,part,'registro paralelo-serie de 8 bits'+(async?', carga asincrónica':''),names('P',1,8)+' SER CLK P/S̅','Q6 Q7 Q8',(i,s)=>bits(s,8).slice(5),{step:(s,i,rise)=>i[10]&&(async||rise(9))?num(i,0,8):rise(9)&&!i[10]?(s*2)%256+(i[8]?1:0):s,pads:'7,6,5,4,13,14,15,1,11,10,9,16,8,2,12,3',demo:'010110100ce'});
add('cd4094','CD4094','registro de desplazamiento con latch','STR D CLK OE',names('Q',1,8)+' QS QS′',(i,s)=>{const held=Math.floor(s/256)%256,shift=s%256;return [...(i[3]?bits(i[0]?shift:held,8):z(8)),shift>=128,s>=65536];},{step:(s,i,rise,fall)=>{let shift=s%256,held=Math.floor(s/256)%256,late=s>=65536;const last=shift>=128;if(rise(2))shift=(shift*2)%256+(i[1]?1:0);if(fall(2))late=last;if(i[0])held=shift;return shift+256*held+(late?65536:0);},pads:'1,2,3,15,16,8,4,5,6,7,14,13,12,11,9,10',demo:'1ec1'});

// ---- Flip-flops, latches and one-shots ------------------------------------------------------
const pair=(i,s)=>[s===1,s!==1],jk=(s,j,k)=>j&&k?1-s:j?1:k?0:s;
add('hc73','74HC73','flip-flop JK con borrado','J CLK K CLR̅','Q Q̅',pair,{section:'1/2',step:(s,i,rise,fall)=>!i[3]?0:fall(1)?jk(s,i[0],i[2]):s,padSets:['14,1,3,2,4,11,12,13','7,5,10,6,4,11,9,8'],demo:'1c11'});
add('hc107','74HC107','flip-flop JK con borrado','J CLK K CLR̅','Q Q̅',pair,{section:'1/2',step:(s,i,rise,fall)=>!i[3]?0:fall(1)?jk(s,i[0],i[2]):s,padSets:['1,12,4,13,14,7,3,2','8,9,11,10,14,7,5,6'],demo:'1c11'});
const both=(i,s,set,clear)=>set&&clear?[true,true]:set?[true,false]:clear?[false,true]:pair(i,s);
add('hc109','74HC109','flip-flop JK̅ con preset y borrado','J CLK K̅ PRE̅ CLR̅','Q Q̅',(i,s)=>both(i,s,!i[3],!i[4]),{section:'1/2',step:(s,i,rise)=>!i[4]?0:!i[3]?1:rise(1)?jk(s,i[0],!i[2]):s,padSets:['2,4,3,5,1,16,8,6,7','14,12,13,11,15,16,8,10,9'],demo:'1c011'});
add('hc112','74HC112','flip-flop JK con preset y borrado','J CLK K PRE̅ CLR̅','Q Q̅',(i,s)=>both(i,s,!i[3],!i[4]),{section:'1/2',step:(s,i,rise,fall)=>!i[4]?0:!i[3]?1:fall(1)?jk(s,i[0],i[2]):s,padSets:['3,1,2,4,15,16,8,5,6','11,13,12,10,14,16,8,9,7'],demo:'1c111'});
add('cd4027','CD4027','flip-flop JK con SET y RESET','J CLK K SET RESET','Q Q̅',(i,s)=>both(i,s,i[3],i[4]),{section:'1/2',step:(s,i,rise)=>i[4]?0:i[3]?1:rise(1)?jk(s,i[0],i[2]):s,padSets:['6,3,5,7,4,16,8,1,2','10,13,11,9,12,16,8,15,14'],demo:'1c100'});
const four=(set,clear)=>(s,i)=>{let out=s;for(let k=0;k<4;k++){const at=2**k,on=Math.floor(out/at)%2===1,S=i[2*k]===set,R=i[2*k+1]===set;if(S&&(clear||!R)){if(!on)out+=at;}else if(R&&on)out-=at;}return out;};
add('cd4043','CD4043','4 latches SR de tres estados','S1 R1 S2 R2 S3 R3 S4 R4 OE',names('Q',1,4),(i,s)=>i[8]?bits(s,4):z(4),{step:four(true,true),pads:'4,3,6,7,12,11,14,15,5,16,8,2,9,10,1',demo:'cd0010011'});
add('cd4044','CD4044','4 latches S̅R̅ de tres estados','S̅1 R̅1 S̅2 R̅2 S̅3 R̅3 S̅4 R̅4 OE',names('Q',1,4),(i,s)=>i[8]?bits(s,4):z(4),{step:four(false,false),pads:'3,4,7,6,11,12,15,14,5,16,8,13,9,10,1',demo:'cd1101101'});
add('hc279','74LS279','latch S̅R̅','S̅ R̅','Q',(i,s)=>[s===1||!i[0]],{section:'1/4',step:(s,i)=>!i[0]?1:!i[1]?0:s,demo:'cd'});
// One-shots: the timing capacitor is emptied by the trigger and charges through the external
// resistor; the pulse ends when it reaches the threshold.
add('hc123','74HC123','monoestable redisparable','A̅ B CLR̅ RC','Q Q̅',(i,s)=>pair(i,s?1:0),{section:'1/2',timing:{pin:3,threshold:.36},trigger:(i,rise,fall)=>i[2]&&(fall(0)&&i[1]||rise(1)&&!i[0]||rise(2)&&i[1]&&!i[0]),reset:i=>!i[2],padSets:['1,2,3,15,16,8,13,4','9,10,11,7,16,8,5,12'],demo:'0c1r'});
add('cd4538','CD4538','monoestable de precisión','A B̅ RST̅ RC','Q Q̅',(i,s)=>pair(i,s?1:0),{section:'1/2',timing:{pin:3,threshold:.632},trigger:(i,rise,fall)=>i[2]&&(rise(0)&&i[1]||fall(1)&&!i[0]),reset:i=>!i[2],padSets:['4,5,3,2,16,8,6,7','12,11,13,14,16,8,10,9'],demo:'c11r'});

// ---- Less common functions --------------------------------------------------------------------
const pick=(i,from,count,select)=>i[from+num(i,select,count)];
add('hc251','74HC251','multiplexor 8 a 1 de tres estados','D0 D1 D2 D3 D4 D5 D6 D7 A B C OE̅','Y W̅',i=>i[11]?z(2):[pick(i,0,3,8),!pick(i,0,3,8)],{pads:'4,3,2,1,15,14,13,12,11,10,9,7,16,8,5,6',demo:'01001011cde0'});
const twoFour=(i,live)=>[2,7].map((from,k)=>{const v=i[from+num(i,0,2)];return live(i[k?11:6],v);});
add('hc253','74HC253','doble multiplexor 4 a 1 de tres estados','A B 1C0 1C1 1C2 1C3 1G̅ 2C0 2C1 2C2 2C3 2G̅','1Y 2Y',i=>twoFour(i,(off,v)=>off?null:v),{pads:'14,2,6,5,4,3,1,10,11,12,13,15,16,8,7,9',demo:'cd010101100e'});
add('hc352','74LS352','doble multiplexor 4 a 1 inversor','A B 1C0 1C1 1C2 1C3 1G̅ 2C0 2C1 2C2 2C3 2G̅','1Y̅ 2Y̅',i=>twoFour(i,(off,v)=>off||!v),{pads:'14,2,6,5,4,3,1,10,11,12,13,15,16,8,7,9',demo:'cd0101011000'});
add('hc258','74HC258','4 multiplexores 2 a 1 inversores de tres estados','S 1A 1B 2A 2B 3A 3B 4A 4B OE̅','1Y̅ 2Y̅ 3Y̅ 4Y̅',i=>[0,1,2,3].map(k=>i[9]?null:!i[1+2*k+(i[0]?1:0)]),{pads:'1,2,3,5,6,14,13,11,10,15,16,8,4,7,12,9',demo:'c01de10010'});
add('hc173','74HC173','registro de 4 bits de tres estados','OE̅1 OE̅2 CLK E̅1 E̅2 D0 D1 D2 D3 CLR',names('Q',0,3),(i,s)=>i[0]||i[1]?z(4):bits(s,4),{step:(s,i,rise)=>i[9]?0:rise(2)&&!i[3]&&!i[4]?num(i,5,4):s,pads:'1,2,7,9,10,14,13,12,11,15,16,8,3,4,5,6',demo:'00c00de100'});
add('hc590','74HC590','contador de 8 bits con registro','OE̅ CLR̅ CE̅ CPC CPR',names('Q',0,7)+' RCO̅',(i,s)=>[...(i[0]?z(8):bits(Math.floor(s/256),8)),!(s%256===255&&!i[2])],{step:(s,i,rise)=>{const count=s%256,held=rise(4)?count:Math.floor(s/256);return held*256+(!i[1]?0:rise(3)&&!i[2]?(count+1)%256:count);},pads:'14,10,12,11,13,16,8,15,1,2,3,4,5,6,7,9',demo:'010cc'});
add('hc594','74HC594','registro de desplazamiento con latch borrable','SER SRCLK SRCLR̅ RCLK RCLR̅','QA QB QC QD QE QF QG QH QH′',(i,s)=>[...bits(Math.floor(s/256),8),s%256>=128],{step:(s,i,rise)=>{const shift=s%256,held=!i[4]?0:rise(3)?shift:Math.floor(s/256);return held*256+(!i[2]?0:rise(1)?(shift*2)%256+(i[0]?1:0):shift);},pads:'14,11,10,12,13,16,8,15,1,2,3,4,5,6,7,9',demo:'ec1c1'});
add('hc166','74HC166','registro paralelo-serie de 8 bits','SER A B C D E F G H INH CLK CLR̅ LD̅','QH',(i,s)=>[s>=128],{step:(s,i,rise)=>!i[11]?0:!rise(10)||i[9]?s:i[12]?(s*2)%256+(i[0]?1:0):num(i,1,8),pads:'1,2,3,4,5,10,11,12,14,6,7,9,15,16,8,13',demo:'0101100100c1e'});
add('hc195','74HC195','registro de desplazamiento de 4 bits con JK̅','CLR̅ J K̅ P0 P1 P2 P3 LD̅ CLK','Q0 Q1 Q2 Q3 Q̅3',(i,s)=>[...bits(s,4),s<8],{step:(s,i,rise)=>!i[0]?0:!rise(8)?s:!i[7]?num(i,3,4):(s*2)%16+(i[1]&&i[2]?1:!i[1]&&!i[2]?0:i[1]?1-s%2:s%2),pads:'1,2,3,4,5,6,7,9,10,16,8,15,14,13,12,11',demo:'1ee00001c'});
for(const [type,part,low]of [['hc137','74HC137',true],['hc237','74HC237',false]])add(type,part,'decodificador 3 a 8 con latch'+(low?', salidas bajas':''),'A0 A1 A2 LE̅ E̅1 E2',Y8,(i,s)=>{const at=i[3]?s:num(i,0,3);return Array.from({length:8},(_,k)=>(k===at&&!i[4]&&i[5])!==low);},{step:(s,i)=>i[3]?s:num(i,0,3),pads:'1,2,3,4,5,6,16,8,15,14,13,12,11,10,9,7',demo:'cde001'});
for(const [type,part,open]of [['hc155','74LS155',false],['hc156','74LS156',true]])add(type,part,'doble decodificador 2 a 4'+(open?' de colector abierto':''),'A B 1C 1G̅ 2C̅ 2G̅','1Y̅0 1Y̅1 1Y̅2 1Y̅3 2Y̅0 2Y̅1 2Y̅2 2Y̅3',i=>[0,1,2,3,4,5,6,7].map(k=>!(k%4===num(i,0,2)&&(k<4?i[2]&&!i[3]:!i[4]&&!i[5]))),{open,pads:'13,3,1,2,14,15,16,8,7,6,5,4,9,10,11,12',demo:'cde0e0'});
for(const [type,part,top]of [['hc168','74LS168',10],['hc169','74HC169',16]])add(type,part,(top===10?'contador de décadas':'contador binario')+' reversible sincrónico','U/D̅ CLK A B C D ENP̅ LD̅ ENT̅','QA QB QC QD RCO̅',(i,s)=>[...bits(s,4),!(!i[8]&&(i[0]?s===top-1:s===0))],{step:(s,i,rise)=>!rise(1)?s:!i[7]?num(i,2,4)%16:i[6]||i[8]?s:i[0]?(s+1)%top:(s+top-1)%top,pads:'1,2,3,4,5,6,7,9,10,16,8,14,13,12,11,15',demo:'1c0000010'});
add('hc181','74LS181','unidad aritmética y lógica de 4 bits','A0 A1 A2 A3 B0 B1 B2 B3 S0 S1 S2 S3 M Cn','F0 F1 F2 F3 A=B P̅ G̅ Cn+4',i=>{const p=[],g=[];for(let k=0;k<4;k++){const a=i[k],b=i[4+k];p.push(a||b&&i[8]||!b&&i[9]);g.push(a&&!b&&i[10]||a&&b&&i[11]);}const sum=num(p,0,4)+num(g,0,4),total=sum+(i[13]?0:1),f=i[12]?p.map((x,k)=>x===g[k]):bits(total%16,4);return [...f,f.every(Boolean),!p.every(Boolean),!(sum>15),!(total>15)];},{pads:'2,23,21,19,1,22,20,18,6,5,4,3,8,7,24,12,9,10,11,13,14,15,17,16',demo:'cde0110010010 1'.replace(' ','')});
add('hc378','74HC378','registro de 6 bits con habilitación','E̅ D0 D1 D2 D3 D4 D5 CLK',names('Q',0,5),(i,s)=>bits(s,6),{step:(s,i,rise)=>rise(7)&&!i[0]?num(i,1,6):s,pads:'1,3,4,6,11,13,14,9,16,8,2,5,7,10,12,15',demo:'0de1010c'});
add('hc145','74LS145','decodificador BCD a decimal de colector abierto','A B C D',names('Y̅',0,9),i=>Array.from({length:10},(_,k)=>k!==num(i,0,4)),{open:true,pads:'15,14,13,12,16,8,1,2,3,4,5,6,7,9,10,11',demo:'cde0'});
add('hc670','74HC670','archivo de 4 registros de 4 bits','D1 D2 D3 D4 RA RB WA WB GR̅ GW̅','Q1 Q2 Q3 Q4',(i,s)=>i[8]?z(4):bits(Math.floor(s/16**num(i,4,2)),4),{step:(s,i)=>{if(i[9])return s;const at=16**num(i,6,2);return s+(num(i,0,4)-Math.floor(s/at)%16)*at;},pads:'15,1,2,3,5,4,14,13,11,12,16,8,10,9,7,6',demo:'cde1000000'});
add('cd4543','CD4543','BCD a 7 segmentos con latch y fase','LD A B C D PH BL','a b c d e f g',(i,s)=>{const n=i[0]?num(i,1,4):s,on=i[6]||n>9?0:SEGMENTS[n];return bits(on,7).map(v=>v!==i[5]);},{step:(s,i)=>i[0]?num(i,1,4):s,pads:'1,5,3,2,4,6,7,16,8,9,10,11,12,13,15,14',demo:'1cde000'});
add('cd4033','CD4033','contador de décadas a 7 segmentos','CLK INH RBI LT RST','CO RBO a b c d e f g',(i,s)=>{const dark=s===0&&!i[2];return [s<5,!dark,...bits(i[3]?127:dark?0:SEGMENTS[s],7)];},{step:(s,i,rise)=>i[4]?0:rise(0)&&!i[1]?(s+1)%10:s,pads:'1,2,3,14,15,16,8,5,4,10,12,13,9,11,6,7',demo:'c0100'});
add('hc121','74LS121','monoestable no redisparable','A̅1 A̅2 B RC','Q Q̅',(i,s)=>pair(i,s?1:0),{timing:{pin:3,threshold:.5},once:true,trigger:(i,rise,fall)=>rise(2)&&(!i[0]||!i[1])||i[2]&&(fall(0)&&i[1]||fall(1)&&i[0]||fall(0)&&fall(1)),reset:()=>false,pads:'3,4,5,11,14,7,6,1',demo:'00cr'});
add('hc221','74HC221','monoestable con borrado','A̅ B CLR̅ RC','Q Q̅',(i,s)=>pair(i,s?1:0),{section:'1/2',timing:{pin:3,threshold:.5},once:true,trigger:(i,rise,fall)=>i[2]&&(fall(0)&&i[1]||rise(1)&&!i[0]||rise(2)&&i[1]&&!i[0]),reset:i=>!i[2],padSets:['1,2,3,15,16,8,13,4','9,10,11,7,16,8,5,12'],demo:'0c1r'});
// Open-collector versions of common gates.
for(const [type,part,name,inputs,rule,section]of [['hc33','74LS33','NOR','A B',i=>!any(i),'1/4'],['hc136','74LS136','XOR','A B',i=>i[0]!==i[1],'1/4'],['hc12','74LS12','NAND de 3 entradas',ABC,i=>!all(i),'1/3'],['hc15','74LS15','AND de 3 entradas',ABC,i=>all(i),'1/3'],['hc22','74LS22','NAND de 4 entradas',ABCD,i=>!all(i),'1/2']])add(type,part,name+' de colector abierto',inputs,'Y',i=>[rule(i)],{section,open:true});
// Gates whose function depends on how they are wired.
for(const [type,part,rule]of [['lvc1g57','74LVC1G57',([a,b,c])=>c?b:!a],['lvc1g58','74LVC1G58',([a,b,c])=>!(c?b:!a)],['lvc1g97','74LVC1G97',([a,b,c])=>c?a:b],['lvc1g98','74LVC1G98',([a,b,c])=>!(c?a:b)]])add(type,part,'compuerta configurable','IN0 IN1 IN2','Y',i=>[rule(i)],{pads:'3,1,6,5,2,4'});

export const logicChips=rows;
export const logicTypes=Object.keys(rows);
export const logicSequential=logicTypes.filter(t=>rows[t].step||rows[t].timing);
const isCmos=r=>r.part.startsWith('CD');
const about=r=>{
 const parts=[`${r.section?`Una sección (${r.section}) del ${r.part}: ${r.name}`:`${r.part}: ${r.name}`}, con VCC/GND explícitos.`];
 if(r.open)parts.push('Salida de colector abierto: necesita una resistencia a la alimentación.');
 else if(/tres estados/.test(r.name)||r.type==='hc245')parts.push('Con la habilitación inactiva la salida queda en alta impedancia.');
 if(r.timing)parts.push('Conectá el capacitor entre RC y GND, y la resistencia entre RC y VCC: ellos fijan la duración del pulso.');
 if(r.type==='cd4060')parts.push('φ̅ y φ permiten armar el oscilador RC alrededor de CLK.');
 parts.push('Sin retardos de propagación.');return parts.join(' ');
};
export const logicDefinitions=Object.fromEntries(Object.values(rows).map(r=>[r.type,{summary:about(r),fields:{outputResistance:field('Resistencia de salida',isCmos(r)?400:50,'Ω'),quiescentCurrent:field('Consumo en reposo',.00001,'A',0)}}]));
const pin=(x,y,name)=>({x,y,name});
const chip=(left,right)=>[...left.map((name,i)=>pin(-60,(i-(left.length-1)/2)*20,name)),...right.map((name,i)=>pin(60,(i-(right.length-1)/2)*20,name))];
export const logicPins=Object.fromEntries(Object.values(rows).map(r=>[r.type,chip([...r.inputs,'VCC','GND'],r.outputs)]));
export const logicLabels=Object.fromEntries(Object.values(rows).map(r=>[r.type,r.section?`${r.part.replace('CD','')} · ${r.section}`:r.part]));
export const logicCatalog=Object.values(rows).map(r=>({type:r.type,name:`${r.part} · ${r.name}${r.section?` (${r.section})`:''}`,category:'Digitales',value:5,unit:'V nominal',prefix:'U',symbol:'box',model:'dynamic'}));
const known=new Map();
const defaults=type=>{let values=known.get(type);if(!values)known.set(type,values=Object.fromEntries(Object.entries(logicDefinitions[type].fields).map(([key,f])=>[key,f.value])));return values;};

// The capacitor of a monostable is empty at this part of the supply. The switch that empties it has to
// win against the smallest timing resistor in use, about 1 kΩ.
export const DISCHARGED=.004;
const DISCHARGE=1;
// An asynchronous clear or load leaves the same state whatever it was before. A clock edge at the very
// instant of its release does not count: the real part needs a recovery time.
const still=()=>false,forced=(r,levels)=>r.step(0,levels,still,still)===r.step(1,levels,still,still);
function stepped(r,state,levels,before,rise,fall){
 const next=r.step(state,levels,rise,fall);
 return next!==state&&before.length&&forced(r,before)&&!forced(r,levels)?r.step(state,levels,still,still):next;
}
export function buildLogic(component,context){
 if(!Object.hasOwn(rows,component.type))return null;
 const r=rows[component.type],c=complete(component,defaults),d=new Device(c,context),n=r.inputs.length,s=n,g=n+1,first=n+2,{prior,dc}=d;
 const rail=Math.max(0,d.diff(s,g)),powered=rail>.5,live=Array.from({length:n},(_,k)=>d.diff(k,g)>rail/2);
 let state=prior.state||0,discharging=prior.discharging||false;
 // State moves on the solution frozen before this instant, so that chained parts see the
 // levels their neighbours had before the edge.
 if((r.step||r.timing)&&!d.holdSequential){
  const v=d.sampleV||d.v,at=i=>(v[i]||0)-(v[g]||0),span=at(s),levels=Array.from({length:n},(_,k)=>at(k)>span/2),before=prior.levels||[];
  const rise=k=>!dc&&before[k]===false&&levels[k],fall=k=>!dc&&before[k]===true&&!levels[k];
  if(!(span>.5)){state=0;discharging=false;}
  else if(r.timing){
   const charge=at(r.timing.pin);
   if(r.reset(levels)){state=0;discharging=false;}
   else if((!r.once||!state)&&r.trigger(levels,rise,fall)){state=1;discharging=true;}
   else if(discharging&&charge<span*DISCHARGED)discharging=false;
   else if(state&&!discharging&&charge>span*r.timing.threshold)state=0;
  }else state=stepped(r,state,levels,before,rise,fall);
  d.next={state,levels:span>.5?levels:[],...(r.timing?{discharging,restart:discharging||!!prior.discharging}:{})};
 }
 for(let k=0;k<n;k++)d.input(k,g);
 d.input(s,g);
 d.consume(s,g,c.quiescentCurrent,powered);
 // The step that ends the discharge still belongs to it.
 if(r.timing&&(discharging||prior.discharging))d.resistor(r.timing.pin,g,DISCHARGE);
 const out=powered?r.rule(live,state,r.readsOutputs?r.outputs.map((_,k)=>d.diff(first+k,g)>rail/2):null):z(r.outputs.length);
 out.forEach((level,k)=>{
  if(level===null)d.input(first+k,g);
  else if(r.open){if(level)d.input(first+k,g,1e9);else d.resistor(first+k,g,c.outputResistance);}
  else poweredOutput(d,first+k,g,s,level);
 });
 // Terminals beyond the outputs are ground inside the package.
 for(let k=first+r.outputs.length;k<d.v.length;k++)d.resistor(k,g,1);
 d.voltage={p:first,n:g};d.currentPin=s;d.meta={powered,implicitSupply:false,supplyVoltage:rail,outputs:out,...(r.step?{count:state}:{})};
 return d.describe();
}
// Levels at the initial instant, so that the first edge is not lost.
export function seedLogic(component,level){
 const r=rows[component.type];
 return {levels:r.inputs.map((_,k)=>level(k))};
}
