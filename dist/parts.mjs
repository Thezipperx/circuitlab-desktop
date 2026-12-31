// Commercial part models. Values follow the SPICE models and datasheets that
// manufacturers publish for typical devices; `value` keeps each catalog field
// meaningful in the ideal level. Selecting a part writes these parameters onto
// the component, so a saved project stays self-contained.
// TF of the power transistors comes from their transition frequency, 1/(2π·fT).
const diode=(part,value,saturationCurrent,ideality,seriesResistance,junctionCapacitance,transitTime=0)=>({part,value,saturationCurrent,ideality,seriesResistance,junctionCapacitance,transitTime});
const bjt=(part,value,saturationCurrent,earlyVoltage,cje,cjc,transitTime,reverseTransitTime)=>({part,value,saturationCurrent,earlyVoltage,cje,cjc,transitTime,reverseTransitTime});
// What the body diode keeps while it conducts is the charge that its datasheet gives for its recovery, over the current of that test.
const mos=(part,value,transconductance,lambda,cgs,cgd,bodyTransit)=>({part,value,transconductance,lambda,cgs,cgd,...(bodyTransit?{bodyTransit}:{})});
const opamp=(part,value,rail,gbw,slewRate)=>({part,value,rail,gbw,slewRate});
const supplied=(part,value,gbw,slewRate,highHeadroom,lowHeadroom,quiescentCurrent)=>({part,value,gbw,slewRate,highHeadroom,lowHeadroom,quiescentCurrent});

export const partLibrary={
 diode:[diode('1N4148',.72,2.52e-9,1.752,.568,4e-12,2e-8),diode('1N4007',.85,7.6e-9,1.9,.042,2.5e-11,4.93e-6),diode('1N5408',.9,1.2e-8,1.8,.02,1e-10,4.93e-6),diode('BAV99',.72,2.5e-9,1.75,.6,1.5e-12,2e-8)],
 schottky:[diode('1N5819',.34,3.2e-8,1.04,.05,1.1e-10),diode('BAT54',.32,2e-7,1.05,1.5,1e-11),diode('SS34',.4,1e-6,1.1,.03,3e-10)],
 zener:[{part:'1N4733A',value:5.1},{part:'1N4728A',value:3.3},{part:'1N4742A',value:12},{part:'BZX55C15',value:15}],
 led:[{part:'LED rojo 5 mm',title:'LED rojo de 5 mm',value:1.9,ratings:{color:'#ff3b30'}},{part:'LED verde 5 mm',title:'LED verde de 5 mm',value:2.1,ratings:{color:'#34c759'}},{part:'LED amarillo 5 mm',title:'LED amarillo de 5 mm',value:2,ratings:{color:'#ffcc00'}},{part:'LED azul 5 mm',title:'LED azul de 5 mm',value:3,ratings:{color:'#2f7bff'}},{part:'LED blanco 5 mm',title:'LED blanco de 5 mm',value:3.1,ratings:{color:'#f4f6ff'}}],
 npn:[bjt('2N2222A',200,1.4e-14,74,2.2e-11,7.3e-12,4e-10,4.4e-7),bjt('2N3904',220,6.7e-15,74,4.5e-12,3.6e-12,3e-10,3.9e-7),bjt('BC547B',290,1.8e-14,63,1.1e-11,4.8e-12,4e-10,7.6e-7),bjt('BC337',270,4e-14,90,3e-11,1.2e-11,6e-10,7.6e-7),bjt('TIP31C',80,6e-13,100,1.8e-10,8e-11,2e-8,3.26e-6),bjt('BD139',120,2.5e-13,100,1.2e-10,2.5e-11,8.4e-10,5e-7),{...bjt('BCP56-16',160,8e-14,100,1.1e-10,1e-11,1.2e-9,5e-7),ratings:{maxVoltage:80,maxCurrent:1,maxPower:1.5}},{...bjt('TIP3055',45,9.7e-13,50,5.7e-10,2.8e-10,6.4e-8,1e-6),ratings:{maxVoltage:60,maxCurrent:15,maxPower:90}}],
 pnp:[bjt('2N2907A',230,6.5e-14,116,2e-11,1.5e-11,5e-10,1.7e-7),bjt('2N3906',180,1.4e-14,18,4.5e-12,4.5e-12,4e-10,4.7e-7),bjt('BC557B',290,1e-14,52,1.2e-11,6e-12,6e-10,7.6e-7),bjt('TIP32C',80,6e-13,100,1.8e-10,8e-11,2e-8,1.47e-6),bjt('BD140',120,2.5e-13,80,1.2e-10,3e-11,1e-9,5e-7),{...bjt('TIP2955',45,9.7e-13,50,5.7e-10,2.8e-10,6.4e-8,1e-6),ratings:{maxVoltage:60,maxCurrent:15,maxPower:90}}],
 nmos:[mos('2N7000',2.1,.32,.01,6e-11,1.5e-11),mos('BS170',2.1,.25,.01,6e-11,1.2e-11),mos('IRLZ44N',1.8,18,.01,2.4e-9,3e-10,8.4e-9),mos('IRF540N',3.5,12,.008,1.8e-9,2.5e-10,3.2e-8),mos('IRFZ44N',3,14,.008,1.5e-9,2.4e-10,6.8e-9)],
 pmos:[mos('BS250',-2.3,.25,.01,6e-11,1.5e-11),mos('IRF9540N',-3.2,6,.008,1.2e-9,3e-10,7.5e-8),mos('IRF4905',-3,10,.008,3.4e-9,5e-10,6e-9)],
 opamp:[opamp('LM358',100000,13.5,1e6,3e5),opamp('LM741',200000,13,1e6,5e5),opamp('TL072',200000,13.5,3e6,1.3e7),opamp('NE5532',100000,13,1e7,9e6),opamp('OPA2134',1e6,13,8e6,2e7),opamp('LM324',100000,13.5,1.2e6,5e5),opamp('OP07',4e5,13,6e5,3e5),opamp('LM6171',3e4,13.3,1e8,3.6e9)],
 // Swing limits: how close the output gets to V+ and V− with a light load.
 opampsupply:[supplied('LM358',1e5,1e6,3e5,1.5,.02,5e-4),supplied('LM324',1e5,1.2e6,5e5,1.5,.02,3e-4),supplied('LM741',2e5,1e6,5e5,1,1.5,1.7e-3),supplied('TL072',2e5,3e6,1.3e7,1.5,1.5,1.4e-3),supplied('NE5532',1e5,1e7,9e6,1.5,1.5,4e-3),supplied('OPA2134',1e6,8e6,2e7,1.2,.5,4e-3),supplied('MCP6001',4e5,1e6,6e5,.025,.025,1e-4),supplied('RC4558',2e5,3e6,1.7e6,1,1.5,1.8e-3),supplied('OP07',4e5,6e5,3e5,2,2,2.7e-3),supplied('LM6171',3e4,1e8,3.6e9,1.7,1.7,2.5e-3)],
 triode:[{part:'ECC83',value:100,exponent:1.4,kg1:1060,kp:600,kvb:300},{part:'ECC81',value:60,exponent:1.35,kg1:590,kp:300,kvb:300},{part:'ECC82',value:21.5,exponent:1.3,kg1:1180,kp:84,kvb:300},{part:'ECC88',value:33,exponent:1.3,kg1:216,kp:320,kvb:300}],
 // Fitted to the operating point each datasheet gives.
 pentode:[{part:'EL34',value:11,exponent:1.35,kg1:630,kp:60,kvb:24,kg2:1881},{part:'EL84',value:19,exponent:1.35,kg1:687,kp:120,kvb:24,kg2:2578},{part:'6L6GC',value:8.7,exponent:1.35,kg1:1642,kp:48,kvb:12,kg2:11313},{part:'KT88',value:8.8,exponent:1.35,kg1:811,kp:32,kvb:16,kg2:16367},{part:'6V6GT',value:9.8,exponent:1.35,kg1:2316,kp:41,kvb:12,kg2:10428},{part:'EF86',value:38,exponent:1.35,kg1:1902,kp:180,kvb:12,kg2:3014}],
 npnbias:[{part:'DTC114E',value:10000,baseEmitterResistance:10000},{part:'DTC143E',value:4700,baseEmitterResistance:4700},{part:'DTC124E',value:22000,baseEmitterResistance:22000},{part:'DTC144E',value:47000,baseEmitterResistance:47000},{part:'DTC143Z',value:4700,baseEmitterResistance:47000}],
 pnpbias:[{part:'DTA114E',value:10000,baseEmitterResistance:10000},{part:'DTA143E',value:4700,baseEmitterResistance:4700},{part:'DTA124E',value:22000,baseEmitterResistance:22000},{part:'DTA144E',value:47000,baseEmitterResistance:47000},{part:'DTA143Z',value:4700,baseEmitterResistance:47000}],
 inampsupply:[{part:'AD620',value:1,gainResistor:49400},{part:'INA128',value:1,gainResistor:50000},{part:'AD623',value:1,gainResistor:100000,highHeadroom:.2,lowHeadroom:.1},{part:'INA333',value:1,gainResistor:100000,highHeadroom:.05,lowHeadroom:.05}],
 buckreg:[{part:'LM2596-ADJ',value:1.23,frequency:150000,maxCurrent:4.5,switchResistance:.3,synchronous:0},{part:'LM2576-ADJ',value:1.23,frequency:52000,maxCurrent:5.8,switchResistance:.3,synchronous:0},{part:'MP1584',value:.8,frequency:500000,maxCurrent:4,switchResistance:.15,synchronous:0},{part:'MP2307',value:.925,frequency:340000,maxCurrent:5,switchResistance:.1,synchronous:1}],
 boostreg:[{part:'MT3608',value:.6,frequency:1200000,maxCurrent:4,switchResistance:.08},{part:'XL6009',value:1.25,frequency:400000,maxCurrent:4,switchResistance:.12},{part:'LM2577-ADJ',value:1.23,frequency:52000,maxCurrent:3,switchResistance:.2}],
 regulatorneg:[{part:'LM7905',value:5,dropout:2},{part:'LM7912',value:12,dropout:2},{part:'LM7915',value:15,dropout:2},{part:'LM337',value:1.25,dropout:2,quiescentCurrent:6.5e-5}],
 regulator:[{part:'LM7805',value:5,dropout:2},{part:'LM7809',value:9,dropout:2},{part:'LM7812',value:12,dropout:2},{part:'LM7815',value:15,dropout:2},{part:'AMS1117-3.3',value:3.3,dropout:1.1},{part:'LM2940-5',value:5,dropout:.5}],
};
export const partsFor=type=>partLibrary[type]||[];
/** A model as it is read. Files keep its name, which is the same in every language. */
export const partTitle=c=>c.part&&findPart(c.type,c.part)?.title||c.part||'';
// A part named by its value, such as "4k7" or "100n;50V", loses that name when the value
// changes; a commercial model or a manufacturer number keeps it.
export function valueChanged(component){
 if(component.part&&/^[\d.,+-]/.test(component.part)&&!/^(2N|2S|3N)/i.test(component.part)&&!findPart(component.type,component.part))delete component.part;
 return component;
}
export const findPart=(type,part)=>partsFor(type).find(item=>item.part===part)||null;
// What makes a part slow, or less than ideal. A generic component has none of it, so choosing another part
// starts from there.
export const slowFields=['junctionCapacitance','cje','cjc','transitTime','reverseTransitTime','cgs','cgd','bodyTransit','delay','storageTime','tailTime','responseTime'];
// Numeric parameters a part may set, for import validation.
export const partFields=['saturationCurrent','ideality','seriesResistance','slewRate','esr','coreSaturation','windingResistance','tolerance','shield','icHeld','bodyDiode','bodySaturation','bodyIdeality','bodyResistance',...slowFields];
/** How a coil is closed, and what part of its energy stays outside of it: that is the field that comes out of it. */
export const coilShields=[['Sin dato: semiblindado',.05],['Abierto, sin blindaje',.35],['Blindado',.01],['Toroidal',.003]];
/** What can be set by hand to make a component as real as it is wanted; zero, or nothing, is the ideal one. */
const charge=[['transitTime','Tiempo de tránsito: carga que guarda al conducir (s, 0 = corta al instante)','s']],esr=[['esr','Resistencia serie, ESR (Ω, 0 = ideal)','Ω']],gate=[['cgs','Capacidad puerta–fuente (F)','F'],['cgd','Capacidad puerta–drenador (F)','F'],['bodyDiode','Diodo de cuerpo, de la fuente al drenador','',['Con diodo de cuerpo, como todo MOSFET suelto','Sin diodo de cuerpo']],['bodyTransit','Recuperación del diodo de cuerpo: carga que guarda al conducir (s, 0 = corta al instante)','s']],base=[['transitTime','Tiempo de tránsito directo (s, 0 = ideal)','s'],['reverseTransitTime','Tiempo de tránsito inverso: demora en cortar (s, 0 = ideal)','s']];
const wait=[['delay','Retardo al empezar (s)','s']];
const core=[['shield','Núcleo: el campo que sale de la bobina','',coilShields.map(([name])=>name)]];
const kept=[['icHeld','Al empezar desde el punto de operación','',['Con la carga que resulte','Con su tensión inicial']]];
const spread=[['tolerance','Tolerancia (%, 0 = la que diga el análisis)','']];
export const realInputs={resistor:[['temperatureCoefficient','Coeficiente de temperatura (ppm/°C)',''],...spread],pot:spread,ac:wait,pulse:wait,clock:wait,funcgen:wait,isource:wait,pwl:wait,diode:charge,schottky:charge,zener:charge,npn:base,pnp:base,nmos:gate,pmos:gate,capacitor:[...esr,...kept,...spread],electrolytic:[...esr,...kept,...spread],inductor:[...spread,['windingResistance','Resistencia del bobinado (Ω, 0 = ideal)','Ω'],['coreSaturation','Corriente en que satura el núcleo (A, 0 = no satura)','A'],...core],transformer:core,comparator:[['delay','Retardo (s, 0 = al instante)','s']],opamp:[['slewRate','Velocidad de respuesta (V/s, 0 = sin límite)','']]};
/** What else says how a part behaves. Nobody has to write it: a commercial model or a netlist brings it, and without it the part
 * is the usual one for its value. */
const junction=[['saturationCurrent','Corriente de saturación (A)','A'],['ideality','Factor de idealidad',''],['seriesResistance','Resistencia serie (Ω)','Ω'],['junctionCapacitance','Capacidad de la juntura (F)','F']],bipolar=[['cje','Capacidad base–emisor (F)','F'],['cjc','Capacidad base–colector (F)','F']],body=[['bodySaturation','Corriente de saturación del diodo de cuerpo (A)','A'],['bodyIdeality','Factor de idealidad del diodo de cuerpo',''],['bodyResistance','Resistencia serie del diodo de cuerpo (Ω)','Ω']],resting=[['dcValue','Valor en el punto de operación',''],],charged=[['ic','Tensión inicial (V)','V'],['icLevel','Tensión inicial del segundo terminal respecto de GND, cuando empieza con la suya (V)','V']];
export const lawInputs={diode:junction,schottky:junction,zener:junction,led:junction,npn:bipolar,pnp:bipolar,nmos:body,pmos:body,capacitor:charged,electrolytic:charged,inductor:[['ic','Corriente inicial (A)','A']],...Object.fromEntries(['ac','pulse','clock','funcgen','isource','pwl','bsource'].map(type=>[type,resting]))};
export function withoutPart(component){const {part:_old,...rest}=component;for(const key of slowFields)delete rest[key];return rest;}
export function applyPart(component,name){
 const part=findPart(component.type,name);
 if(!part)return withoutPart(component);
 const {part:label,title:_title,ratings,...fields}=part;
 return {...withoutPart(component),...fields,part:label,...(ratings?{ratings:{...component.ratings,...ratings}}:{})};
}
