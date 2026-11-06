// Commercial part models. Values follow the SPICE models and datasheets that
// manufacturers publish for typical devices; `value` keeps each catalog field
// meaningful in the ideal level. Selecting a part writes these parameters onto
// the component, so a saved project stays self-contained.
const diode=(part,value,saturationCurrent,ideality,seriesResistance,junctionCapacitance,extra={})=>({part,value,saturationCurrent,ideality,seriesResistance,junctionCapacitance,...extra});
const bjt=(part,value,saturationCurrent,earlyVoltage,cje,cjc,transitTime)=>({part,value,saturationCurrent,earlyVoltage,cje,cjc,transitTime});
const mos=(part,value,transconductance,lambda,cgs,cgd)=>({part,value,transconductance,lambda,cgs,cgd});
const opamp=(part,value,rail,gbw,slewRate)=>({part,value,rail,gbw,slewRate});

export const partLibrary={
 diode:[diode('1N4148',.72,2.52e-9,1.752,.568,4e-12),diode('1N4007',.85,7.6e-9,1.9,.042,2.5e-11),diode('1N5408',.9,1.2e-8,1.8,.02,1e-10),diode('BAV99',.72,2.5e-9,1.75,.6,1.5e-12)],
 schottky:[diode('1N5819',.34,3.2e-8,1.04,.05,1.1e-10),diode('BAT54',.32,2e-7,1.05,1.5,1e-11),diode('SS34',.4,1e-6,1.1,.03,3e-10)],
 zener:[{part:'1N4733A',value:5.1},{part:'1N4728A',value:3.3},{part:'1N4742A',value:12},{part:'BZX55C15',value:15}],
 led:[{part:'LED rojo 5 mm',value:1.9,ratings:{color:'#ff3b30'}},{part:'LED verde 5 mm',value:2.1,ratings:{color:'#34c759'}},{part:'LED amarillo 5 mm',value:2,ratings:{color:'#ffcc00'}},{part:'LED azul 5 mm',value:3,ratings:{color:'#2f7bff'}},{part:'LED blanco 5 mm',value:3.1,ratings:{color:'#f4f6ff'}}],
 npn:[bjt('2N2222A',200,1.4e-14,74,2.2e-11,7.3e-12,4e-10),bjt('2N3904',220,6.7e-15,74,4.5e-12,3.6e-12,3e-10),bjt('BC547B',290,1.8e-14,63,1.1e-11,4.8e-12,4e-10),bjt('BC337',270,4e-14,90,3e-11,1.2e-11,6e-10),bjt('TIP31C',80,6e-13,100,1.8e-10,8e-11,2e-8)],
 pnp:[bjt('2N2907A',230,6.5e-14,116,2e-11,1.5e-11,5e-10),bjt('2N3906',180,1.4e-14,18,4.5e-12,4.5e-12,4e-10),bjt('BC557B',290,1e-14,52,1.2e-11,6e-12,6e-10),bjt('TIP32C',80,6e-13,100,1.8e-10,8e-11,2e-8)],
 nmos:[mos('2N7000',2.1,.32,.01,6e-11,1.5e-11),mos('BS170',2.1,.25,.01,6e-11,1.2e-11),mos('IRLZ44N',1.8,18,.01,2.4e-9,3e-10),mos('IRF540N',3.5,12,.008,1.8e-9,2.5e-10),mos('IRFZ44N',3,14,.008,1.5e-9,2.4e-10)],
 pmos:[mos('BS250',-2.3,.25,.01,6e-11,1.5e-11),mos('IRF9540N',-3.2,6,.008,1.2e-9,3e-10),mos('IRF4905',-3,10,.008,3.4e-9,5e-10)],
 opamp:[opamp('LM358',100000,13.5,1e6,3e5),opamp('LM741',200000,13,1e6,5e5),opamp('TL072',200000,13.5,3e6,1.3e7),opamp('NE5532',100000,13,1e7,9e6),opamp('OPA2134',1e6,13,8e6,2e7),opamp('LM324',100000,13.5,1.2e6,5e5)],
 regulator:[{part:'LM7805',value:5,dropout:2},{part:'LM7809',value:9,dropout:2},{part:'LM7812',value:12,dropout:2},{part:'LM7815',value:15,dropout:2},{part:'AMS1117-3.3',value:3.3,dropout:1.1},{part:'LM2940-5',value:5,dropout:.5}],
};
export const partsFor=type=>partLibrary[type]||[];
export const findPart=(type,part)=>partsFor(type).find(item=>item.part===part)||null;
// Numeric parameters a part may set, for import validation.
export const partFields=['saturationCurrent','ideality','seriesResistance','junctionCapacitance','cje','cjc','transitTime','cgs','cgd','slewRate'];
export function applyPart(component,name){
 const part=findPart(component.type,name);
 if(!part){const {part:_old,...rest}=component;return rest;}
 const {part:label,ratings,...fields}=part;
 return {...component,...fields,part:label,...(ratings?{ratings:{...component.ratings,...ratings}}:{})};
}
