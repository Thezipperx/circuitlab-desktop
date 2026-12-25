// Real parts that are easy to find, with the limits that decide whether each one fits. The figures are the
// usual ones of the datasheets; before building, the sheet of the maker has the last word.
const table=(names,rows)=>rows.map(row=>Object.fromEntries(names.split(' ').map((n,i)=>[n,row[i]]).filter(([,v])=>v!==undefined)));
// ---- Diodes: reverse voltage (V), average and surge current (A), recovery (s), drop (V) at the average current
const diodes=table('part vr io surge trr vf note',[
 ['1N4148',75,.15,1,4e-9,.9,'señal'],['BAV21',200,.2,1,5e-8,1,'señal'],
 ['1N4001',50,1,30,2e-6,1.05],['1N4004',400,1,30,2e-6,1.05],['1N4007',1000,1,30,2e-6,1.05],['1N5399',1000,1.5,50,2e-6,1.1],['1N5404',400,3,200,2e-6,1],['1N5408',1000,3,200,2e-6,1],['6A10',1000,6,400,2e-6,.95],
 ['UF4004',400,1,30,5e-8,1],['1N4937',600,1,30,2e-7,1.2],['UF4007',1000,1,30,7.5e-8,1.7],['MUR120',200,1,35,2.5e-8,.88],['UF5404',400,3,150,5e-8,1],['UF5408',1000,3,150,7.5e-8,1.7],['MUR460',600,4,110,5e-8,1.28],['MUR860',600,8,100,6e-8,1.5],['MUR1560',600,15,150,6e-8,1.5],['RHRP3060',600,30,325,4e-8,2.1],
 ['C3D06060A',600,6,60,1e-9,1.5,'carburo de silicio'],['C4D10120A',1200,10,70,1e-9,1.5,'carburo de silicio'],
]);
const schottky=table('part vr io surge vf',[
 ['BAT54',30,.2,.6,.4],['BAT46',100,.15,.75,.45],['1N5817',20,1,25,.45],['1N5819',40,1,25,.6],['SB160',60,1,30,.7],['SB1100',100,1,30,.79],['1N5822',40,3,80,.525],['SB360',60,3,80,.74],['SB3100',100,3,80,.79],['SB560',60,5,150,.67],['SB5100',100,5,150,.8],['MBR1045',45,10,150,.57],['MBR10100',100,10,150,.8],['MBR20100CT',100,20,150,.8],['MBR20200CT',200,20,150,.9],['MBR3045',45,30,200,.6],
]);
const bridges=table('part vr io surge',[['DB107',1000,1,30],['W10M',1000,1.5,40],['KBP310',1000,3,80],['GBU806',600,8,200],['KBU1010',1000,10,300],['KBPC2510',1000,25,300],['KBPC5010',1000,50,400]]).map(b=>({...b,trr:2e-6}));
// ---- Transistors: voltage (V), current and power that they stand (A, W), transition frequency (Hz) and how
// long they take to turn off (s): storage plus fall with a tenth of the collector current at the base, one way
// and the other. Where the sheet does not give it, it is the usual one of the family.
const npn=table('part vce ic p ft off note',[
 ['BC547B',45,.1,.5,3e8,5e-7],['2N3904',40,.2,.625,3e8,2.5e-7],['BC546B',65,.1,.5,3e8,5e-7],['2N2222A',40,.6,.5,3e8,2.85e-7],['BC337-40',45,.8,.625,1e8,5e-7],['2N5551',160,.6,.625,1e8,1e-6],['MPSA42',300,.5,.625,5e7,1.5e-6],['BD139',80,1.5,12.5,1.9e8,6e-7],['D44H11',80,10,50,5e7,6.4e-7,'conmutación rápida'],['TIP31C',100,3,40,3e6,2e-6],['TIP41C',100,6,65,3e6,1e-6],['2N3055',60,15,115,2.5e6,9e-6],['MJ15003',140,20,250,2e6,5e-6],['2SC5200',230,15,150,3e7,3e-6],['MJE13005',400,4,75,4e6,2.1e-6,'conmutación de red'],['MJE13007',400,8,80,4e6,2e-6,'conmutación de red'],
]);
const pnp=table('part vce ic p ft off',[
 ['BC557B',45,.1,.5,1.5e8,5e-7],['2N3906',40,.2,.625,2.5e8,3e-7],['BC556B',65,.1,.5,1.5e8,5e-7],['2N2907A',60,.6,.4,2e8,1.1e-7],['BC327-40',45,.8,.625,1e8,5e-7],['2N5401',150,.6,.625,1e8,1e-6],['MPSA92',300,.5,.625,5e7,1.5e-6],['BD140',80,1.5,12.5,1.6e8,6e-7],['D45H11',80,10,50,4e7,6.4e-7],['TIP32C',100,3,40,3e6,1e-6],['TIP42C',100,6,65,3e6,7e-7],['MJ2955',60,15,115,2.5e6,6e-6],['MJ15004',140,20,250,2e6,4e-6],['2SA1943',230,15,150,3e7,2e-6],
]);
const darlington=table('part vce ic p ft off',[['BC517',30,1,.625,2e8,1.5e-6],['TIP120',60,5,65,4e6,8.5e-6],['TIP122',100,5,65,4e6,8.5e-6],['MJ11016',120,30,200,4e6,5.5e-6]]);
// rds in ohms with `drive` volts at the gate; low, with 4.5 V; qg in coulombs; p on a heat sink
const nmos=table('part vds id rds drive low qg p',[
 ['2N7000',60,.2,5,10,5.3,8e-10,.4],['BS170',60,.5,5,10,undefined,8e-10,.83],['AO3400A',30,5.7,.0265,10,.032,7e-9,1.4],['IRLB8743',30,78,.0032,10,.0042,3.6e-8,140],['IRLB3034',40,195,.0017,10,.002,1.08e-7,375],
 ['IRLZ44N',55,47,.022,10,.025,4.8e-8,110],['IRFZ44N',55,49,.0175,10,undefined,6.3e-8,94],['IRF3205',55,110,.008,10,undefined,1.46e-7,200],['IRL540N',100,36,.044,10,.053,7.4e-8,140],['IRF540N',100,33,.044,10,undefined,7.1e-8,130],['IRFB4110',100,120,.0045,10,undefined,1.5e-7,370],
 ['IRF640N',200,18,.15,10,undefined,6.7e-8,150],['IRFB4227',200,65,.024,10,undefined,7e-8,330],['IRF740',400,10,.55,10,undefined,6.3e-8,125],['IRF840',500,8,.85,10,undefined,6.3e-8,125],['IRFP460',500,20,.27,10,undefined,2.1e-7,280],
 ['STP10NK60Z',600,10,.75,10,undefined,7e-8,115],['SPP20N60C3',650,20.7,.19,10,undefined,8.7e-8,208],['IPW60R041C6',650,77,.041,10,undefined,2.9e-7,481],['STW11NK90Z',900,9.2,.98,10,undefined,8e-8,200],['C2M0080120D',1200,36,.08,20,undefined,6.2e-8,192],
]);
const pmos=table('part vds id rds drive low qg p',[
 ['BS250',45,.23,14,10,undefined,1e-9,.83],['IRLML6402',20,3.7,.065,4.5,.065,8e-9,1.3],['AO3401A',30,4,.05,10,.06,1.4e-8,1.4],['IRF9Z34N',55,19,.1,10,undefined,3.5e-8,68],['IRF4905',55,74,.02,10,undefined,1.8e-7,200],['IRF9540N',100,23,.117,10,undefined,9.7e-8,140],['IRF9640',200,11,.5,10,undefined,4.4e-8,125],
]);
const igbt=table('part vce ic p vsat fmax',[['HGTG20N60A4D',600,40,290,1.8,1e5],['FGH40N60SFD',600,40,290,2.3,4e4],['IRG4PC50UD',600,27,200,1.65,4e4],['IKW15N120T2',1200,15,235,1.7,2e4],['IKW25N120H3',1200,25,326,2.05,1e5],['IKW40N120T2',1200,40,480,1.75,2e4]]);
const scr=table('part vdrm it igt',[['C106D',400,4,2e-4],['C106M',600,4,2e-4],['TYN612',600,12,.015],['BT151-800R',800,12,.015],['2N6509',800,25,.03],['BTW69-1200',1200,50,.08]]);
const triac=table('part vdrm it igt',[['MAC97A8',600,.6,.01],['BT136-600E',600,4,.01],['BT137-600E',600,8,.01],['BT138-600',600,12,.035],['BTA16-600B',600,16,.05],['BT139-800',800,16,.035],['BTA41-800B',800,40,.05]]);
const optotriac=table('part vdrm zero ift',[['MOC3021',400,0,.015],['MOC3052',600,0,.01],['MOC3041',400,1,.015],['MOC3063',600,1,.005]]);
const optocoupler=table('part vce speed note',[['PC817',80,1e4],['CNY17-3',70,2e4],['4N35',30,3e4],['6N137',5.5,5e6,'salida digital de 5 V']]);
// ---- Integrated circuits
const opamps=table('part gbw slew low high note',[
 ['MCP6002',1e6,6e5,1.8,6,'entra y sale de riel a riel'],['LM358',1e6,3e5,3,32,'trabaja hasta la masa'],['TLV2372',3e6,2.4e6,2.7,16,'riel a riel'],['TL072',3e6,1.3e7,10,36,'entrada JFET'],['NE5532',1e7,9e6,10,30,'bajo ruido'],['OPA2134',8e6,2e7,5,36,'audio'],['OPA2350',3.8e7,2.2e7,2.7,5.5,'riel a riel'],['LM318',1.5e7,7e7,10,40],['LT1364',7e7,1e9,5,36],['AD8056',3e8,1.4e9,8,12,'video'],
]);
const comparators=table('part delay low high note',[['LM393',1.3e-6,2,36,'colector abierto: necesita resistencia a VCC'],['LM311',2e-7,5,36,'colector abierto'],['TLV3501',4.5e-9,2.7,5.5]]);
const regulators=table('part drop current high',[['78L',1.7,.1,30],['AMS1117',1.1,.8,15],['LM2940',.5,1,26],['78',2,1,35],['LM350',2.5,3,35],['LM338',2.7,5,35],['LM317HV',2.5,1.5,60]]);
export const realParts={diode:diodes,schottky,bridge:bridges,npn,pnp,darlington,nmos,pmos,igbt,scr,triac,optotriac,optocoupler,opamp:opamps,opampsupply:opamps,comparator:comparators,regulator:regulators};
// What a gate that is only a function is bought as.
export const logicParts={and:'74HC08',or:'74HC32',not:'74HC04',nand:'74HC00',nor:'74HC02',xor:'74HC86',xnor:'CD4077',buffer:'74HC125',dff:'74HC74',jkff:'74HC73',dlatch:'74HC75',srlatch:'CD4043',counter:'74HC163',mux:'74HC153',seven:'CD4511',adc:'ADC0804',dac:'DAC0800'};
export const zenerName=(volts,watts)=>{
 if(volts>104){const v=Math.round(volts/10)*10;return v<=200?{value:v,part:`1N${5368+v/10}B`,watts:5}:null;}
 const values=[3.3,3.6,3.9,4.3,4.7,5.1,5.6,6.2,6.8,7.5,8.2,9.1,10,11,12,13,15,16,18,20,22,24,27,30,33,36,39,43,47,51,56,62,68,75,82,91,100],i=values.reduce((best,v,k)=>Math.abs(v-volts)<Math.abs(values[best]-volts)?k:best,0),v=values[i];
 if(Math.abs(v-volts)>volts*.06)return null;
 return {value:v,part:watts<=.2?`BZX55C${String(v).includes('.')?String(v).replace('.','V'):v+'V'}`.replace(/(\d)V$/,'$1'):watts<=.5?`1N${4728+i}A`:null,watts:watts<=.2?.5:watts<=.5?1:5};
};
/** The data of a part by its name, whatever its kind. */
const byName=new Map(Object.entries(realParts).flatMap(([kind,list])=>list.map(p=>[p.part,{...p,kind}])));
export const realPart=name=>byName.get(name)||null;

// ---- What the speed of a part is worth in its model ------------------------------------------------------
const round=v=>v>0?Number(v.toPrecision(3)):0;
/** The charge that a bipolar transistor keeps, from its transition frequency and the time it takes to turn off. */
export function storageOf({ft,off},beta=100){
 // Turning off with a tenth of the current: first the excess goes, then the current falls.
 const forward=1/(2*Math.PI*ft),fall=beta*forward*Math.log((.9+beta/10)/(.1+beta/10)),stored=Math.max(0,off-fall)/Math.log(2/(1+10/beta));
 return {transitTime:round(forward),reverseTransitTime:round(stored*(1+2/beta)-2*forward)};
}
/** Series resistance of an aluminium electrolytic at 100 kHz: the common ones and those of low ESR. */
export const electrolyticESR=(farads,low=false)=>round(Math.min(10,Math.max(.005,(low?1.3e-5:8e-5)/farads)));
/** The parameters that make the model of a component as slow as its part. */
export function speedOf(kind,data,component={}){
 if(kind==='npn'||kind==='pnp')return data.off?storageOf(data,Math.max(20,component.value||100)):{};
 if(kind==='darlington')return {storageTime:round((data.off||0)/3.7)}; // down to a tenth, from four times the current it needed
 // Recovered from half an ampere with one; a signal diode, from ten milliamperes with sixty. Silicon carbide has no charge to recover.
 if(kind==='diode')return {transitTime:/carburo/.test(data.note||'')?0:round(data.trr/(data.io<=.3?.2:Math.log(1.5)))};
 if(kind==='schottky')return {transitTime:0};
 if(kind==='bridge')return {transitTime:4.9e-6};
 // Four tenths of the gate charge move the drain; the rest, the gate itself.
 if(kind==='nmos'||kind==='pmos')return {cgs:round(.58*data.qg/data.drive),cgd:round(.42*data.qg/(.8*data.vds))};
 // At its highest frequency an IGBT loses in each turn off what its current and voltage are worth for 2/1000 of the cycle.
 if(kind==='igbt')return {tailTime:round(8e-3/data.fmax),tailShare:.25};
 if(kind==='optocoupler')return {responseTime:round(1/(2*Math.PI*data.speed))};
 if(kind==='comparator')return {delay:data.delay};
 return {};
}
