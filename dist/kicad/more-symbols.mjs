// Families whose terminals need more than a pin list: parts with several elements inside,
// relays with several poles, tubes, converters, wide logic and microcontroller modules.
import {logicChips} from '../logic-devices.mjs';
import {recognizeBus} from './bus-symbols.mjs';
import {boardPins,boardSpecs} from '../mcu-board.mjs';

const EMPTY_SKETCH='void setup() {\n}\n\nvoid loop() {\n}\n';
const byPart=new Map();
for(const r of Object.values(logicChips))byPart.set(r.part.replace(/^(74HC|74LS|CD)/,''),r);
// Same function and pinout under another number.
for(const [number,same]of Object.entries({4023:'10',4073:'11',4025:'27',332:'4075',4012:'20',13:'20',18:'20',40:'20',4082:'21',4068:'30','01':'03',26:'03',38:'03',39:'03','06':'05',16:'05',4528:'4538',4098:'4538',14528:'4538',14538:'4538',46:'47',246:'47',247:'47'}))byPart.set(number,byPart.get(same));
const plusNames=['VCC','VDD','V+','VS+','VCC+','+VS','VS','+V','V_S+'],groundNames=['GND','VSS','V-','VEE','AGND','PGND','SGND','0V'];
const num=text=>Number(String(text).replace(',','.'));

export function recognizeMore(h){
 const {d,own,all,name,value,lib,about,said,functional,named,pick,supply,match,part,numbered,pair,letters,readValue,voltageIn,number,pinName,outputVoltage}=h;
 const names=functional.map(p=>pinName(p.name)),has=(n,list=own)=>list.some(p=>p.number===n),ids=functional.map(p=>p.number);
 const text=about.toUpperCase(),is=pattern=>pattern.test(said);
 const elements=(type,pins,list,props={},extra={})=>match(type,pins,{elements:list,...props},extra);
 const resistor=()=>{const v=readValue(d.value,'resistor');return [v>0?{value:v}:{},v>0?{}:{unread:true}];};

 // ---- LEDs and diodes with several junctions
 if(/^(LED|Device|Diode|Diode_Laser)$/.test(lib)){
  if(/LASER/.test(said))return undefined;
  const led=lib==='LED'||/^LED/.test(name),colours=[['R',1.9,'red'],['G',2.8,'green'],['B',3,'blue']],one=n=>named([n],functional);
  if(led){
   const commonA=one('A'),commonK=one('K'),anodes=colours.map(([c])=>one(c+'A')??one('A'+c)),cathodes=colours.map(([c])=>one(c+'K')??one('K'+c)),plain=colours.map(([c])=>one(c));
   if(commonA&&(cathodes.every(Boolean)||plain.every(Boolean)))return match('rgbled',[...(cathodes.every(Boolean)?cathodes:plain),commonA],{commonAnode:1});
   if(commonK&&(anodes.every(Boolean)||plain.every(Boolean)))return match('rgbled',[...(anodes.every(Boolean)?anodes:plain),commonK],{commonAnode:0});
   if(anodes.every(Boolean)&&cathodes.every(Boolean)&&new Set([...anodes,...cathodes]).size===6)return elements('rgbled',[...anodes,...cathodes],colours.map(([,v,c],i)=>['l',i,i+3,v,c]));
   const a1=one('A1'),a2=one('A2'),k1=one('K1'),k2=one('K2');
   if(a1&&a2&&k1&&k2)return elements('rgbled',[a1,a2,k1,k2],[['l',0,2,2],['l',1,3,2]]);
   if(a1&&a2&&commonK)return elements('rgbled',[a1,a2,commonK],[['l',0,2,2],['l',1,2,2]]);
   if(k1&&k2&&commonA)return elements('rgbled',[k1,k2,commonA],[['l',2,0,2],['l',2,1,2]]);
   if(/^LED_DUAL_BIDIR/.test(name)&&pair)return elements('rgbled',pair,[['l',0,1,2],['l',1,0,2]]);
  }else{
   const drop=/SIC|SILICON CARBIDE/.test(said)||/^C\dD/.test(name)?1.3:/SCHOTTKY|^BA[ST](4|5|7|16)/.test(said)||/^BAT/.test(name)?.32:.7,joined=(pins,arrangement)=>match('dualdiode',pins,{value:drop,arrangement});
   const where=wanted=>functional.filter(p=>wanted.test(pinName(p.name))).map(p=>p.number),common=where(/^(COMMON|COM|C[AK]|K\d?A\d?|A\d?K\d?)$/)[0],A=where(/^(A\d?|ANODE)$/),K=where(/^(K\d?|CATHODE)$/);
   const dual=/DUAL|DOUBLE|QUAD|COMMON (ANODE|CATHODE)/.test(said)||/^(BAV|BAW|BAS|BAT)\d/.test(name),zener=/ZENER|\bTVS\b|SUPPRESS|ESD/.test(said);
   // Some symbols of KiCad's own library mislabel their pins; their name gives the order.
   const order=/_SERIES_([AKC]{3})(?!.*SPLIT)/.exec(name)?.[1];
   if(order&&!zener&&functional.length===3&&numbered('1','2','3'))return joined(['A','K','C'].map(l=>String(order.indexOf(l)+1)),2);
   const twin=/_COMMON(ANODE|CATHODE)_([AK]{3})(?!.*SPLIT)/.exec(name);
   if(twin&&!zener&&functional.length===3&&numbered('1','2','3')){const letter=twin[1]==='ANODE'?'A':'K',at=twin[2].indexOf(letter)+1;return joined([...['1','2','3'].filter(n=>n!==String(at)),String(at)],letter==='A'?1:0);}
   if(dual&&!zener&&functional.length===3){
    if(common&&A.length===1&&K.length===1)return joined([A[0],K[0],common],2);
    if(A.length===2&&(K.length===1||common))return joined([...A,K[0]??common],0);
    if(K.length===2&&(A.length===1||common))return joined([...K,A[0]??common],1);
    if(names.every(n=>!n)){
     const tail=/^BA[ST]\d+-0([456])/.exec(name)?.[1]||/^BAT\d+([ACS])/.exec(name)?.[1],kind=/COMMON.?ANODE/.test(text)||tail==='A'||tail==='6'||/^BAW56/.test(name)?1:/COMMON.?CATHODE/.test(text)||tail==='C'||tail==='5'||/^BAV70/.test(name)?0:/SERIES/.test(text)||tail==='S'||tail==='4'||/^BAV99/.test(name)?2:null,order=numbered('1','2','3')||numbered('1','3','4');
     if(kind!==null&&order)return joined(order,kind);
    }
   }
   // One half of a dual part drawn as two symbols.
   if(d.units>1&&!zener&&functional.length===2&&common){if(A.length===1)return match('diode',[A[0],common],{value:drop});if(K.length===1)return match('diode',[common,K[0]],{value:drop});}
  }
 }

 // ---- Resistor networks
 if(lib==='Device'||/^RN\d/.test(d.reference)){
  if(/^(R|C|L)_(45DEG|SMALL|SMALL_US|US)$/.test(name)&&pair){const kind={R:'resistor',C:'capacitor',L:'inductor'}[name[0]],v=readValue(d.value,kind);return match(kind,pair,v>0?{value:v}:{},v>0?{}:{unread:true});}
  const [props,extra]=resistor(),bus=named(['COMMON'],functional);
  if(/^R_NETWORK/.test(name)){
   if(bus){const rest=ids.filter(n=>n!==bus);return elements('resnet',[...rest,bus],rest.map((_,i)=>['r',i,rest.length]),props,extra);}
   if(functional.length===2)return match('resistor',ids,props,extra);
  }
  if(/^R_PACK/.test(name)){
   const pairs=new Map();functional.forEach((p,i)=>{const m=/^R(\d+)[._]?(1|2)$/.exec(names[i]);if(m)(pairs.get(m[1])||pairs.set(m[1],[]).get(m[1])).push(p.number);});
   const list=[...pairs.values()].filter(q=>q.length===2);
   if(list.length&&list.length*2===functional.length)return list.length===1?match('resistor',list[0],props,extra):elements('resnet',list.flat(),list.map((_,i)=>['r',2*i,2*i+1]),props,extra);
  }
  const coupled=/^L_.*COUPLED(?:_SMALL)?(?:_(\d)(\d)(\d)(\d))?/.exec(name);
  if(coupled&&functional.length===4){const order=coupled[1]?coupled.slice(1,5):['1','2','3','4'],v=readValue(d.value,'inductor');if(numbered(...order))return match('transformer',order,{value:1,...(v>0?{primaryInductance:v}:{})},v>0?{}:{unread:true});}
 }

 // ---- Transistors
 const digital=/DIGITAL|PRE-?BIAS|BIAS RESIST|\bBRT\b|_BRT/.test(said)||/^(DT[ACD]\d|PDT[ABCD]|MUN\d|RN\d{4})/.test(name),cbe=letters(['C','B','E']);
 if(digital&&cbe){
  const pnp=d.units>1&&/NPN.{0,4}PNP/.test(said)?h.unit.unit===2:/\bPNP\b|_PNP/.test(name+' '+text),ohms=[...about.matchAll(/(\d+(?:\.\d+)?)\s*k(\d*)/gi)].map(m=>Math.max(1,Number(m[2]?`${m[1]}.${m[2]}`:m[1])*1000)),bare=/NO_R2|NONE|WITHOUT A BASE-EMITTER/.test(said);
  return part(pnp?'pnpbias':'npnbias',cbe,ohms.length?{value:ohms[0],baseEmitterResistance:bare||!ohms[1]?1e9:ohms[1]}:bare?{baseEmitterResistance:1e9}:{},{generic:!ohms.length});
 }
 const dgs=letters(['D','G','S']);
 if(dgs&&/DEPLETION/.test(said)&&!/P-?CHANNEL|PMOS/.test(said)){const amps=/(\d+)MA IDS/.exec(text);return match('nmosdep',dgs,amps?{idss:Number(amps[1])/1000}:{},{generic:true});}
 if(/^Transistor/.test(lib)||lib==='Device'){
  const fet=pick([['DRAIN'],['INPUT','IN','GATE'],['SOURCE']],functional);if(fet)return match('nmos',fet,{},{generic:true});
  const c=named(['C'],functional),b=named(['B'],functional),e=named(['E'],functional);
  if(/DARLINGTON/.test(said)&&/NPN/.test(said)&&c&&b&&e)return match('darlington',[c,b,e],{},{generic:true});
 }

 // ---- Vacuum tubes: each unit is a section, and one is the heater.
 if(lib==='Valve'||h.tube){
  if(names.length>=2&&names.every(n=>/^F\d?$/.test(n))){
   const ohms=/^(ECC8[123]|12A[TUX]7)/.test(name)?42:/^(ECC88|6DJ8)/.test(name)?17:/^EL34/.test(name)?4.2:/^EL84/.test(name)?8.3:/^EF86/.test(name)?31.5:21,known=/^(ECC8[1238]|12A[TUX]7|6DJ8|EL34|EL84|EF86)/.test(name),limits={ratings:{maxPower:20}};
   if(ids.length===2)return match('resistor',ids,{value:ohms,...limits},{generic:!known});
   if(ids.length===3){const middle=named(['F2'],functional),ends=ids.filter(n=>n!==middle);return elements('resnet',[...ends,middle],[['r',0,2],['r',1,2]],{value:ohms,...limits},{generic:!known});}
  }
  const plate=named(['A','P','A1','A2'],functional),cathode=named(['K','K_G3','K,G3'],functional),g1=named(['G1','G'],functional),g2=named(['G2'],functional);
  if(plate&&cathode&&g1&&g2)return part('pentode',[plate,g1,cathode,g2]);
  if(plate&&cathode&&g1&&functional.length<=4&&!/EYE|HEPTODE/.test(said.replace(/TRIODE HEPTODE/,'')))return part('triode',[plate,g1,cathode]);
  if(functional.length===2&&plate&&cathode)return match('tubediode',[plate,cathode],{},{generic:true});
  return null;
 }

 // ---- LED displays, one digit or several
 if(lib==='Display_Character'){
  const segments=[],commons=[];let anode=null;
  functional.forEach((p,i)=>{
   const n=names[i].replace(/\./g,'');
   let m=/^(?:DIG(\d)_|(\d))?([A-G]|DPX?|P)$/.exec(n)||/^(?:DIG(\d)_)?()(DP)(?=\d$)/.exec(n);
   if(m){segments.push({pin:p.number,segment:m[3][0]==='D'&&m[3].length>1||m[3]==='P'?7:m[3].charCodeAt(0)-65,digit:m[1]||m[2]||/^DP(\d)$/.exec(n)?.[1]||''});return;}
   m=/^(?:DIG(\d)_)?(CA|CC|CK|COM)(?:_?(?:DIG|D)?_?(\d))?$/.exec(n);if(m){commons.push({pin:p.number,digit:m[1]||m[3]||''});if(m[2]==='CA')anode=true;else if(m[2]!=='COM')anode=false;}
  });
  anode??=/COMMON ANODE/.test(text)?true:/COMMON CATHODE/.test(text)?false:null;
  if(new Set(segments.map(s=>s.segment)).size>=7&&commons.length&&anode!==null&&!/16.?SEGMENT|OVERFLOW/.test(text)){
   const pins=[...segments,...commons].map(q=>q.pin),at=q=>pins.indexOf(q.pin),list=[],groups=new Map();
   for(const c of commons){if(groups.has(c.digit))list.push(['r',at(groups.get(c.digit)),at(c),1e-3]);else groups.set(c.digit,c);}
   for(const c of groups.values())for(const s of segments)if(!s.digit||!c.digit||s.digit===c.digit)list.push(anode?['l',at(c),at(s)]:['l',at(s),at(c)]);
   const colour=/BLUE|WHITE/.test(text)?3:/GREEN|YELLOW/.test(text)?2.1:1.8;
   return elements('segdisplay',pins,[...list.filter(e=>e[0]==='l'),...list.filter(e=>e[0]==='r')],{value:colour,commonAnode:anode?1:0});
  }
 }

 // ---- Relays, solid state relays and optotriacs
 if(lib==='Relay'||/^RELAY/.test(name)){
  const latching=/LATCHING|BISTABLE|LATCH\b/.test(said)&&!/NON-?LATCH|MONOSTABLE/.test(said),m=/(\d+(?:\.\d+)?)\s*V/.exec(value)||/(\d+(?:\.\d+)?)\s?V(?:DC)?\b(?! ?\/ ?\d)/.exec(text)||/-0?(05|06|09|12|24|48)(?:-|$)/.exec(value),volts=m?Number(m[1]):null,poles=[];
  let coil=numbered('A1','A2'),second=numbered('B1','B2');
  if(coil)for(const p of ['1','2','3','4']){const com=has(p+'1')?p+'1':has(p+'3')?p+'3':null,nc=has(p+'2')?p+'2':null,no=has(p+'4')?p+'4':null;if(com&&(nc||no))poles.push(com,nc,no);}
  else if(ids.length===8){
   const layout=numbered('1','12','4','3','5','9','10','8')||(/^(G6K|IM\d|FUJITSU_FTR-F1C)/.test(name)?numbered('1','8','3','2','4','6','7','5'):null)||(/^G5V-2/.test(name)?numbered('1','16','4','6','8','13','11','9'):null);
   if(layout){coil=layout.slice(0,2);poles.push(...layout.slice(2));}
  }else if(/SANYOU_SRD_FORM_A/.test(name)&&numbered('1','2','3','5')){coil=['2','5'];poles.push('1',null,'3');}
  if(coil&&poles.length&&!has('A3')){
   const props=volts>0&&volts<=240?{value:volts}:{},extra={generic:!(volts>0)};
   if(latching)return match('relaylatch',[...coil,...(second||[null,null]),...poles],props,extra);
   return match(poles.length===3?'relay':'relay2',[...coil,...poles],props,extra);
  }
 }
 if(lib==='Relay_SolidState'||lib==='Isolator'){
  const trigger=/IFT\s*(\d+(?:\.\d+)?)\s*MA/.exec(text),ohm=/(\d+(?:\.\d+)?)\s*(M)?OHM/.exec(text),n=ids.length,volts=trigger?{value:Number(trigger[1])/1000}:{};
  if(/TRIAC/.test(text)&&!/THYRISTOR BASED/.test(text)){const pins=/^S[12]\d\dS/.test(name)?numbered('3','4','1','2'):n===4||n===5?numbered('1','2','6','4')||numbered('1','3','6','4')||numbered('1','2','4','3'):n===7?numbered('2','3','8','6'):null;if(pins)return match('optotriac',pins,{...volts,...(/ZERO.?CROSS/.test(text)?{zeroCross:1}:{})},{generic:!trigger});}
  else if(lib==='Relay_SolidState'&&/MOSFET|SOLID.?STATE|OPTOMOS/.test(text)&&!/FORM.?C|1-FORM-B/.test(text)){const pins=n===4?numbered('1','2','4','3')||numbered('1','2','8','7')||numbered('3','4','6','5')||numbered('A1','A2','11','14'):n===5?numbered('1','2','6','4'):null;if(pins)return match('ssr',pins,ohm?{onResistance:Math.max(.001,Number(ohm[1])*(ohm[2]?.001:1))}:{},{generic:!ohm});}
  else if(/DARLINGTON/.test(text)&&/OPTOCOUPLER/.test(text)&&n===4){const pins=numbered('1','2','4','3')||numbered('1','3','6','4'),ctr=/CTR\s*(\d+)/.exec(text);if(pins)return match('optocoupler',pins,{value:ctr?Number(ctr[1]):1000});}
 }

 // ---- Switches and motors
 if(lib==='Switch'||/^SW_/.test(name)){
  const dip=/^SW_DIP_X(\d+)$/.exec(name);
  if(dip){const n=Number(dip[1]),pins=[];for(let i=1;i<=n;i++)pins.push(String(i),String(2*n+1-i));if(pins.every(q=>has(q)))return elements('dpdt',pins,Array.from({length:n},(_,i)=>['b',2*i,2*i+1,i]),{value:0});}
  if(/^SW_DPST$/.test(name)&&numbered('1','2','3','4'))return elements('dpdt',['1','2','3','4'],[['s',0,1,1],['s',2,3,1]],{value:0});
  if(/^SW_(PUSH|SLIDE)_DPDT$/.test(name)&&numbered('1','2','3','4','5','6'))return match('dpdt',['2','1','3','5','4','6'],{value:0});
  if(/^SW_(ROTARY_1X|SP\dT)/.test(name)){
   const live=functional.filter(p=>!/^(MP|SH)$/.test(p.number)),alone=live.filter(p=>live.filter(q=>Math.sign(q.x)===Math.sign(p.x)).length===1),common=live.find(p=>p.number==='C'||/^COMMON$/.test(pinName(p.name)))||(alone.length===1?alone[0]:null),rest=live.filter(p=>p!==common).sort((a,b)=>Number(a.number)-Number(b.number));
   if(common&&rest.length>1)return elements('dpdt',[common.number,...rest.map(p=>p.number)],rest.map((_,i)=>['s',0,i+1,i]),{value:0});
  }
  if(names.length===3&&['A','B','C'].every(n=>names.includes(n)))return match('limitswitch',pick([['B'],['A'],['C']]),{value:0});
  if(/^SW_MEC_5G$/.test(name)&&numbered('1','3'))return match('button',['1','3'],{value:0});
  if(pair&&functional.length===2)return match(/PUSH|B3F/.test(name)?'button':'switch',pair,{value:h.closed||/PUSH_OPEN|_NC$/.test(name)?1:0});
 }
 if(/^FAN/.test(name)){const pins=pick([['+'],['-']]),v=voltageIn(d.value);if(pins)return match('motor',pins,v>0?{value:v}:{},{generic:true});}
 if(/^MOTOR_AC$/.test(name)&&pair)return match('motorac',pair,{},{generic:true});

 // ---- Transformers
 if(lib==='Transformer'||/^TRANSFORMER/.test(name)){
  const sec=/(\d+(?:\.\d+)?)\s*V\b(?!A)/.exec(value),ratio=/(\d+(?:\.\d+)?)\s*V?(?:AC|CA)?\s*:\s*(?:\d\s*[X×*]\s*)?(\d+(?:\.\d+)?)/.exec(value)||(lib==='Transformer'?/\b(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)/.exec(about):null),r=ratio?num(ratio[1])/num(ratio[2]):/^TEZ/.test(name)&&sec?230/num(sec[1]):null,extra=r>0?{}:{unread:true};
  const left=functional.filter(p=>p.x<0).sort((a,b)=>b.y-a.y).map(p=>p.number),right=functional.filter(p=>p.x>0).sort((a,b)=>b.y-a.y).map(p=>p.number),drawn=lib==='Transformer'&&left.length===2&&left.length+right.length===functional.length;
  const two=/^TEZ.*D-2$/.test(name)?numbered('1','5','6','7','9','10'):pick([['AA'],['AB'],['SA'],['SB'],['SC'],['SD']])||(/^TRANSFORMER_1P_2S/.test(name)?numbered('1','2','3','4','5','6'):null),tapped=/^TRANSFORMER_1P_SS/.test(name)?pick([['AA'],['AB'],['SA'],['SC'],['SC'],['SB']])||numbered('1','2','3','4','4','5'):null,one=/^TRANSFORMER_1P_1S/.test(name)?pick([['AA'],['AB'],['SA'],['SB']])||numbered('1','2','3','4'):drawn&&right.length===2?[...left,...right]:null,middle=drawn&&right.length===3?[...left,right[0],right[1],right[1],right[2]]:null;
  // A small mains transformer loses some 15 % at full load in its windings, a large one 5 %: with its power written, that gives their resistance.
  const va=num(/(\d+(?:[.,]\d+)?)\s*VA\b/i.exec(value)?.[1]?.replace(',','.')),volts=num(ratio?.[2])/(middle?2:1),halves=one?1:2,loss=va<50?.15:va<200?.1:.05,wound=va>0&&volts>0&&num(ratio[1])>=100?{windingResistance:+(loss*halves*volts*volts/va).toPrecision(3),ratings:{maxPower:Math.max(10,2*loss*va),maxCurrent:Math.max(3,va/volts),thermalTime:60}}:{};
  if(two||tapped)return match('transformer2',two||tapped,{...(r>0?{value:r,ratio2:r}:{}),...wound},extra);
  if(middle)return match('transformer2',middle,{...(r>0?{value:2*r,ratio2:2*r}:{}),...wound},extra);
  if(one)return match('transformer',one,{value:r>0?r:1,...wound},extra);
 }

 // ---- Power conversion
 if(/^(Converter_|Regulator_Switch|Regulator_Linear)/.test(lib)){
  const find=(...list)=>named(list.flatMap(n=>[n,n.replace(/^(.)(.*)$/,(_,a,b)=>/[+-]/.test(a)?b+a:n)]),functional),range=/(\d+(?:\.\d+)?)\s*(?:-|TO|\.\.\.?)\s*(\d+(?:\.\d+)?)\s*V\b/.exec(text),amps=/(?:^|[^.\d])(\d+(?:\.\d+)?)\s*(M)?A\b/.exec(text),current=amps?Number(amps[1])*(amps[2]?.001:1):null;
  const vinPlus=find('+VIN')??named(['VIN','IN','VI'],functional),vinMinus=find('-VIN'),voutPlus=find('+VOUT','+VO')??named(['VOUT+','DC+'],functional),voutMinus=find('-VOUT','-VO')??named(['VOUT-','DC-'],functional),zero=named(['0V','COM','COMMON'],functional);
  const target=()=>{const dualOutput=/[±]\s*(\d+(?:\.\d+)?)\s*V/.exec(about);if(dualOutput)return Number(dualOutput[1]);const out=/(?:,|^|\s)\+?(\d+(?:[.V]\d+)?)\s*V?\s*(?:FIXED\s*)?OUTPUT/.exec(text)||/OUTPUT\s*(?:VOLTAGE)?\s*\+?(\d+(?:\.\d+)?)\s*V/.exec(text);return out?Number(out[1].replace('V','.')):outputVoltage(d);};
  const module=()=>{const v=target();return [{...(v>0?{value:v}:{}),...(current>0?{maxCurrent:current}:{})},v>0?{}:{unread:true}];};
  if(/^Converter_ACDC/.test(lib)){
   const ac=functional.filter(p=>/^(AC|L|N|AC\/?\(?[LN]\)?|L\/AC|VAC.*)$/.test(pinName(p.name))).map(p=>p.number),[props,extra]=module();
   if(ac.length===2&&voutPlus&&voutMinus)return match('acdc',[...ac,voutPlus,voutMinus],props,extra);
  }else if(/^Converter_DCDC|^Regulator_Switching/.test(lib)){
   const minimum=range&&Number(range[1])>=.5?{minimumInput:Number(range[1])}:/(\d+(?:[.V]\d+)?)\s*V?\s*INPUT/.test(text)?{minimumInput:.9*Number(/(\d+(?:[.V]\d+)?)\s*V?\s*INPUT/.exec(text)[1].replace('V','.'))}:{},[props,extra]=module();
   if(vinPlus&&vinMinus&&voutPlus&&voutMinus)return match('dcdc',[vinPlus,vinMinus,voutPlus,...(zero?[zero,voutMinus]:[voutMinus])],{...props,...minimum},extra);
   const ground=named(['GND','COM'],functional),out=named(['VOUT','OUT'],functional);
   if(vinPlus&&ground&&out&&functional.length===3&&/^Converter_DCDC/.test(lib))return match('dcdc',[vinPlus,ground,out,ground],{...props,...minimum,efficiency:.92},extra);
  }
  if(/^Regulator_Switching/.test(lib)){
   const up=/BOOST|STEP-?\s?UP/.test(text),down=/BUCK|STEP-?\s?DOWN|SIMPLE SWITCHER/.test(text),odd=/DUAL|TRIPLE|INVERT|BUCK-?BOOST|FLYBACK|OFFLINE|STEP-?UP.{0,6}(DOWN|\/)|MODULE|CONTROLLER/.test(text);
   const vin=named(['VIN','VI','IN','VCC','PVIN','VDD','VIN1'],functional),ground=named(['GND','VSS','PGND','AGND','SGND'],functional),sw=named(['SW','LX','VSW','PH','SWITCH','SW1','OUT'],functional),fb=named(['FB','VFB','ADJ','FB/VOUT','SENSE','VOS','VOUT','OUT'],functional.filter(p=>p.number!==sw)),en=named(['EN','RUN','/SHDN','CE','EN/UV','ENABLE','ON//OFF','/ON/OFF','S/S','EN/UVLO','SHDN'],functional);
   // The LM2596 and its family work with that pin low, whichever of its halves carries the bar.
   const said=en&&pinName(functional.find(p=>p.number===en).name),low=said==='/ON/OFF'||said==='SHDN'||said==='ON//OFF'&&/^LM2[56]/.test(name);
   if((up!==down)&&!odd&&vin&&ground&&sw&&fb){
    const hz=/(\d+(?:\.\d+)?)\s*([KM])HZ/.exec(text),fixed=/ADJ/.test(`${value} ${name}`)||/ADJUST/.test(text)&&!/FIXED/.test(text)?null:/FIXED|V OUTPUT/.test(text)?outputVoltage(d):/^(LM2[256]|XL|GL25|AP15|APE17|ADP|MAX5035|AAT|TPS62)/.test(name)?outputVoltage({...d,description:'',stated:d.description}):null,reference=/^(LM25|LM26|LM22|GL25|XL|AP15|APE17|AP3211|LT1|LT3|LM273|LM311)/.test(name)?1.235:/^(TPS62|PAM23|LTC3|MP2|RT8|AP6|TPS563|SY|ADP2108|AOZ)/.test(name)?.6:.8,limit=current>0?{maxCurrent:Math.max(.2,current*(up?1:1.5))}:{};
    return part(up?'boostreg':'buckreg',[vin,en??vin,ground,sw,fb],{...(low?{activeLow:1}:{}),...(fixed>0?{value:fixed}:knownReference(name)?{}:{value:reference}),...(hz?{frequency:Number(hz[1])*(hz[2]==='M'?1e6:1e3)}:{}),...limit,...(!up?{synchronous:/SYNCHRONOUS/.test(text)&&!/NON-?SYNCHRONOUS|ASYNCHRONOUS/.test(text)?1:0}:{})},{generic:!(fixed>0),...(en?{}:{note:'habilitado siempre'})});
   }
  }
 }
 if(lib==='Regulator_SwitchedCapacitor'&&/INVERT|VOLTAGE CONVERTER/.test(text)&&!/REGULATOR,|STEP/.test(text)){const pins=pick([['V+','IN','VIN'],['CAP+','CFLY+','C1+'],['CAP-','CFLY-','C1-'],['GND'],['VOUT','OUT','-VOUT']]);if(pins)return match('chargepump',pins,{},{generic:true});}

 // ---- Amplifiers
 const plus=named(['+','IN+','+IN','VIN+','RS+'],own),minus=named(['-','IN-','-IN','VIN-','RS-'],own),output=own.find(p=>/^(OUT|VOUT|VO)$/.test(pinName(p.name)))||own.find(p=>p.type==='output');
 if(plus&&minus&&output&&supply()){
  const [vp,vn]=supply(),rg=functional.filter(p=>/^R_?G\d?$/.test(pinName(p.name))).map(p=>p.number),refs=functional.filter(p=>/^V?REF\d?[AB]?$/.test(pinName(p.name))).map(p=>p.number),gain=/(\d+(?:\.\d+)?)\s*V\/V/.exec(text);
  if(lib==='Amplifier_Instrumentation'&&rg.length===2&&refs.length<=1){const inner=/1\s*\+\s*\(?(\d+(?:\.\d+)?)\s*K/.exec(text);return part('inampsupply',[plus,minus,...rg,vp,vn,refs[0]??vn,output.number],inner?{gainResistor:Number(inner[1])*1000}:{},{generic:!inner&&!/^(AD62[03]|INA12[89]|INA333|INA118|AD8221|AD8421)/.test(name)});}
  if(lib==='Amplifier_Current'&&refs.length<=1&&(gain||/^INA(180|181|185|4180|2180)/.test(name)))return match('inampsupply',[plus,minus,null,null,vp,vn,refs[0]??vn,output.number],{value:gain?Number(gain[1]):20,highHeadroom:.1,lowHeadroom:.02},{generic:!gain});
  if(lib==='Amplifier_Audio'){
   const g1=numbered('1','8');
   if(/^LM386/.test(name)&&g1)return match('audioamp',[plus,minus,'1','8',vp,vn,output.number]);
   if(/^(TDA20[2-6]\d|TDA72\d\d|STK4|LM1875|LM3886|LM3876|LM4766|LM4780|OPA54)/.test(name))return match('opampsupply',[plus,minus,vp,vn,output.number],{value:3e4,gbw:5e6,slewRate:8e6,highHeadroom:2.5,lowHeadroom:2.5,outputResistance:.1,quiescentCurrent:.05,ratings:{maxPower:25,maxCurrent:5}});
  }
 }

 // ---- Analog switches, one per unit: a control input and two or three contacts
 const rails=supply()||(()=>{const p=named(plusNames,all),g=named(groundNames,all);return p&&g?[p,g]:null;})();
 if(rails&&(lib==='Analog_Switch'||['66','1066'].includes(number))){
  const [vp]=rails,ground=named(['GND'],all)??rails[1],control=own.filter(p=>p.type==='input'),contacts=own.filter(p=>/^(passive|bidirectional|input_output|tri_state)$/.test(p.type)),on=/(\d+(?:\.\d+)?)\s*OHM/.exec(text);
  if(control.length===1&&contacts.length===2&&(number||/NORMALLY O(N|FF)/.test(text)))return match('cd4066',[contacts[0].number,control[0].number,vp,ground,contacts[1].number],{...(on?{onResistance:Number(on[1])}:{onResistance:10}),...(/NORMALLY ON/.test(text)?{activeLow:1}:{})});
 }
 if(number==='3157'&&rails&&numbered('1','3','4','6'))return match('analogspdt',['3','1','6',...rails,'4']);
 const muxes={4052:['cd4052','12,14,15,11,1,5,2,4,10,9,6,16,8,7,13,3'],4053:['cd4053','12,13,2,1,5,3,11,10,9,6,16,8,7,14,15,4'],4067:['cd4067','9,8,7,6,5,4,3,2,23,22,21,20,19,18,17,16,10,11,14,13,15,24,12,1']}[number];
 if(muxes){const pins=muxes[1].split(',');if(pins.every(n=>has(n,all))&&all.length===pins.length)return match(muxes[0],pins,/^74/.test(name)?{onResistance:70}:{});}

 // ---- Logic
 if(number||/^1?4\d{3}/.test(name)){
  const key=number||/^1?(4\d{3})/.exec(name)[1],cmos=/^4\d{3}$/.test(key)&&!/74/.test(name),family=cmos?{outputResistance:400,ratings:{maxVoltage:18}}:{};
  const inputs=own.filter(p=>p.type==='input'),outputs=own.filter(p=>/^(output|open_collector|tri_state|open_emitter)$/.test(p.type));
  if((key==='125'||key==='126')&&rails&&inputs.length===2&&outputs.length===1){const [enable,data]=inputs.slice().sort((a,b)=>Math.abs(a.x)-Math.abs(b.x));return match('hc'+key,[data.number,enable.number,...rails,outputs[0].number]);}
  if((key==='07'||key==='17'||key==='7014')&&rails&&inputs.length===1&&outputs.length===1)return match(key==='07'||/OPEN/.test(text)?'hc07':'cd4050',[inputs[0].number,...rails,outputs[0].number],key==='07'?{}:{outputResistance:50,ratings:{maxVoltage:6}});
  if(['37','28','1008'].includes(key)&&rails&&inputs.length===2&&outputs.length===1)return match({37:'hc00',28:'hc02',1008:'hc08'}[key],[...inputs.map(p=>p.number),...rails,outputs[0].number]);
  if(['74','79','80','175'].includes(key)&&rails&&/G/.test(name)){
   const D=named(['D'],own),C=named(['C','CLK','CP'],own),Q=named(['Q'],own),bar=named(['/Q'],own);
   if(D&&C&&(Q||bar)&&!named(['/OE'],own))return match('dff',[D,C,named(['/PRE'],own)??rails[0],named(['/CLR'],own)??rails[0],Q??null,bar??null,...rails]);
  }
  const r=byPart.get(key);
  if(r){
   if(!r.pads&&!r.padSets){if(r.type==='hc279')inputs.sort((a,b)=>/S/.test(pinName(b.name))-/S/.test(pinName(a.name)));if(rails&&r.inputs.length===inputs.length&&outputs.length===1)return match(r.type,[...inputs.map(p=>p.number),...rails,outputs[0].number],family);}
   else{
    // A numbered pinout is used only if every pin of the symbol agrees with it.
    const n=r.inputs.length,agrees=set=>set.every((q,i)=>{const p=all.find(x=>x.number===q);if(!p)return false;if(i===n)return plusNames.includes(pinName(p.name));if(i===n+1)return groundNames.includes(pinName(p.name));return i<n?p.type!=='output':p.type!=='input'||r.type==='cd4060';});
    const set=(r.padSets||[r.pads]).map(s=>s.split(',')).find(s=>s.slice(0,n).every(q=>has(q))&&s.slice(n+2).every(q=>has(q))&&agrees(s));
    // The outer end of the timing capacitor is ground inside the chip.
    const ends=r.timing?{'74HC123':['14','6'],'74HC221':['14','6'],'74LS121':['10','10'],CD4538:['1','15']}[r.part]:null,end=ends?.[Math.max(0,(r.padSets||[]).findIndex(s=>s===set?.join(',')))];if(set&&end&&all.some(p=>p.number===end))return match(r.type,[...set,end],family,['4528','4098','14528'].includes(key)?{generic:true}:{});
    if(set)return match(r.type,set,family,['4528','4098','14528'].includes(key)?{generic:true}:{});
   }
  }
 }

 // ---- Microcontrollers and their modules, by the names of their pins
 const boards=[[/^ARDUINO_?MEGA/,'arduinomega'],[/^ARDUINO_?(LEONARDO|MICRO)|^(SPARKFUN_)?PRO_?MICRO/,'arduinomicro'],[/^ATMEGA(48|88|168|328)(?!\d)/,'atmega328'],[/^ATTINY(25|45|85)/,'attiny85'],[/^(ESP-(07|12)|ESP-WROOM-02|WEMOS_D1|NODEMCU|ADAFRUIT_.*ESP8266|OLIMEX_MOD-WIFI-ESP8266)/,'esp8266'],[/(?:^|[_-])(?:RASPBERRYPI|RPI)_PICO/,'pico'],[/^STM32F103C|BLUE_?PILL/,'bluepill'],[/^ESP32-C3-(WROOM|DEVKIT|MINI)|^WEMOS_C3/,'esp32c3'],[/^ESP32-S3-(WROOM|DEVKIT|MINI)/,'esp32s3']];
 const board=boards.find(([p])=>p.test(name))?.[1];
 if(board){
  const tokens=p=>pinName(p.name).replace(/[()_]/g,'/').split('/').filter(Boolean),wanted=(q,index)=>{
   const spec=boardSpecs[board],own=q.name.toUpperCase().split(/[/=]/)[0];
   if(index===spec.supplyTerminal)return board==='pico'?['3V3','+3V3']:['3V3','+3V3','3.3V','3V','VDD','VCC','V+','5V','+5V'];
   if(spec.groundPins.includes(index))return ['GND','VSS'];
   if(index===spec.resetTerminal)return ['RESET','RST','NRST','RSTB','RUN','EN','CHIP_EN'];
   if(q.gpio===null)return {AVCC:['AVCC'],AREF:['AREF'],VIN:['5V','VBUS'],'5V':['5V'],VSYS:['VSYS'],'3V3':['3V3','+3V3','3.3V']}[own]||[own];
   const n=q.gpio,two=String(n).padStart(2,'0');
   if(['atmega328','attiny85','bluepill'].includes(board))return [own];
   if(board==='esp8266')return n===17?['A0','ADC','TOUT','A']:['GPIO'+n,'IO'+n,'GPIO-'+n,...(/^(WEMOS|NODEMCU)/.test(name)?[own]:[String(n)]),...(n===1?['TXD','TX']:n===3?['RXD','RX']:[])];
   if(board.startsWith('arduino'))return [own];
   return ['GPIO'+n,'IO'+n,'IO'+two,'GP'+n];
  };
  const resolved=boardPins[board].map((q,i)=>{for(const w of wanted(q,i)){const p=all.find(x=>tokens(x).includes(w));if(p)return p.number;}return null;});
  const spec=boardSpecs[board],gpio=boardPins[board].filter((q,i)=>q.gpio!==null&&resolved[i]!==null).length;
  if(resolved[spec.supplyTerminal]&&resolved[spec.groundTerminal]&&gpio>=Math.min(5,spec.gpios.length))return match(board,resolved,{firmware:EMPTY_SKETCH},{program:true});
 }
 return recognizeBus(h);
}
const knownReference=name=>/^(LM2596|LM2576|LM2577)-ADJ|^(MP1584|MP2307|MT3608|XL6009)/.test(name);
