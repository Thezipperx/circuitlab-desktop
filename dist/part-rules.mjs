// One rule for each kind of component: from what it stood in a capture to what it needs and what to buy.
// The margins are the usual ones of a workshop, not those of a certified design.
import {format} from './catalog.mjs';
import {realParts,zenerName,electrolyticESR} from './part-data.mjs';
import {fluxOf} from './semiconductors.mjs';
import {freewheels,antiparallel,bootstrap,outputPin} from './circuit-kind.mjs';

// ---- Numbers -------------------------------------------------------------------------------------------
const volts=[20,30,40,50,60,75,100,150,200,250,300,400,500,600,650,800,900,1000,1200,1700,2500],amps=[.01,.02,.05,.1,.15,.2,.3,.5,1,1.5,2,3,4,5,6,8,10,15,20,25,30,40,50,75,100,150,200,300],watts=[.25,.5,1,2,3,5,10,15,25,50,100,200,300,500];
const electrolytics=[6.3,10,16,25,35,50,63,100,160,200,250,400,450,500],ceramics=[16,25,50,100,200,250,500,630,1000,2000,3000],varistors=[22,27,33,39,47,56,68,82,100,120,150,180,200,220,240,270,300,330,360,390,430,470,510,560,620,680,750,820,910];
export const fuses=[.1,.2,.315,.5,.63,1,1.25,1.6,2,2.5,3.15,4,5,6.3,8,10,12.5,16,20,25,32];
const standard=new Set([...volts,...amps,...watts,...electrolytics,...ceramics,...fuses,...varistors,275]);
export const steps=(list,v)=>list.find(x=>x>=v*(1-1e-9))??null;
const up=(list,v)=>steps(list,v)??Math.ceil(v/100)*100;
const two=v=>{if(!(Math.abs(v)>0)||standard.has(v))return v;const p=10**(Math.floor(Math.log10(Math.abs(v)))-1);return Math.round(v/p)*p;};
const down=v=>{if(!(v>0))return v;const p=10**Math.floor(Math.log10(v)),k=v/p;return (k>=5?5:k>=2?2:1)*p;};
/** A quantity as it is said in a shop: 1/4 W, 1000 V, two significant figures unless it is a standard value. */
export function q(v,unit){
 if(unit==='A'&&Math.abs(v)<1e-7)return '≈ 0 A';
 if(unit==='W'&&(v===.25||v===.5))return `1/${1/v} W`;
 const n=Number(two(v).toPrecision(4));return unit==='V'&&n>=1000&&n<1e4?`${Math.round(n)} V`:format(n,unit);
}
const speed=v=>`${Number((v/1e6).toPrecision(2))} V/µs`,times=v=>`${Number(v.toPrecision(2))}`;
const need=(label,sign,value,unit)=>({label,sign,value,unit,text:`${label} ${sign} ${unit===''?times(value):q(value,unit)}`}),say=text=>({text});

// The first options are those that exceed what is asked the least; between equals, the most common.
function pick(list,test,over,count=3){
 return list.map((p,order)=>({p,order})).filter(({p})=>test(p)).map(({p,order})=>({p,score:over(p).reduce((s,x)=>s+Math.max(0,Math.log2(x)),0)+order*.04})).sort((a,b)=>a.score-b.score).slice(0,count).map(x=>x.p);
}
const describe={
 diode:p=>`${p.vr} V · ${q(p.io,'A')}${p.trr<1e-6?' · '+q(p.trr,'s'):''}`,schottky:p=>`Schottky · ${p.vr} V · ${q(p.io,'A')} · caída ${q(p.vf,'V')}`,bridge:p=>`${p.vr} V · ${q(p.io,'A')}`,
 bjt:p=>`${p.vce} V · ${q(p.ic,'A')} · ${q(p.p,'W')}`,mos:p=>`${p.vds} V · ${q(p.id,'A')} · ${q(p.rds,'Ω')}`,igbt:p=>`${p.vce} V · ${q(p.ic,'A')} · hasta ${q(p.fmax,'Hz')}`,thyristor:p=>`${p.vdrm} V · ${q(p.it,'A')} · puerta ${q(p.igt,'A')}`,
};
const offer=(p,text)=>({part:p.part,text:text+(p.note?' · '+p.note:'')}),idea=(text,ratings,fields)=>({part:null,text,...(ratings?{ratings}:{}),...(fields?{fields}:{})});
// What a switch loses in its transitions, when it is what heats it.
const turning=(m,f)=>{const total=Math.max(0,m.power.mean),lost=total-Math.max(0,m.conduction);return f>1e3&&lost>.2&&lost>.4*total?[`De los ${q(total,'W')} que disipa, ${q(lost,'W')} se pierden al abrir y cerrar, no al conducir.`]:[];};
// A thermal estimate with the usual packages: what the case can shed alone, and the heat sink beyond that.
function heat(watts){
 if(watts<.4)return [];if(watts<1.2)return [`Disipa ${q(watts,'W')}: usá un encapsulado TO-220 o similar, tibio sin disipador.`];
 const sink=(125-45)/watts-2;return [sink>.3?`Disipa ${q(watts,'W')}: necesita un disipador de ${q(sink,'°C/W')} o menos.`:`Disipa ${q(watts,'W')}: un solo encapsulado no alcanza. Repartilo entre varios o cambiá la etapa.`];
}
// What never opened in the capture has to stand the voltage of its node when it does.
const closed=(m,seen)=>seen<1&&m.current.peak>1e-3?Math.max(m.pins[0].peak,m.pins.at(-1).peak):0,opened=v=>v>1?[`No se abrió en esta captura: conté con que al abrirse reciba ${q(v,'V')}.`]:[];
const idle='No condujo en esta captura: simulá el momento en que trabaja para conocer su corriente.';
const clean=c=>format(c.value,c.unit);

export const rules={
 // ---- Diodes ----
 diode(c,m,x){
  const reverse=Math.max(0,-m.across.min),mean=Math.max(0,m.current.mean),load=freewheels(x.graph,c),around=antiparallel(x.graph,c),lifted=around?null:bootstrap(x.graph,c),driver=around||lifted,own=Math.max(m.currentRhythm.frequency||0,m.voltageRhythm.frequency||0),f=driver?x.measures.get(driver.id)?.voltageRhythm.frequency||own:own||x.line,fast=f>(driver?1000:2000),mains=x.mains&&reverse>60;
  const open=closed(m,reverse),vr=Math.max(reverse,open)*(mains?1.5:1.3),io=Math.max(.02,mean*1.5,m.current.rms*.6),surge=m.surge,small=io<.12&&vr<=75&&surge<1,notes=opened(open);
  const role=around?'Deja volver la corriente alrededor de los transistores':lifted?'Carga el capacitor de bootstrap':load&&!fast?`Protege ${load.ref} al cortar (rueda libre)`:fast?`Conmuta a ${q(f,'Hz')}`:mains?'Rectifica la red':f&&mean>0?`Rectifica ${q(f,'Hz')}`:'Deja pasar la corriente en un solo sentido';
  const seen=[['Tensión inversa',q(reverse,'V')],['Corriente media',q(mean,'A')],['Pico',q(Math.max(0,m.current.max),'A')]],needs=[need('Tensión inversa','≥',up(volts,vr),'V'),need('Corriente media','≥',up(amps,io),'A')];
  const trr=fast?Math.max(2e-8,Math.min(2e-7,.01/f)):null;if(fast)needs.push(need('Recuperación','≤',down(trr),'s'));
  if(surge>5*Math.max(io,.05)&&surge>5){needs.push(need('Pico de arranque','≥',surge,'A'));if(surge>25)notes.push(`Al encender pasan ${q(surge,'A')}: una NTC o una resistencia en serie con la entrada cuida al diodo y al fusible.`);}
  if(around)notes.push(around.type==='igbt'?'Muchos IGBT ya lo traen adentro: fijate antes de agregarlo.':/mos/.test(around.type)?'El MOSFET ya tiene uno interno; el externo ayuda si se calienta.':'Los transistores bipolares no lo traen: hay que ponerlo.');
  const enough=p=>p.vr>=vr&&p.io>=io&&(surge>300||p.surge>=surge)&&(!fast||(p.trr??0)<=trr*1.05),over=p=>[p.vr/vr,p.io/io],parts=[];
  if(c.type==='schottky'||fast||reverse<35&&!small){parts.push(...pick(realParts.schottky,enough,over,2).map(p=>offer(p,describe.schottky(p))));if(parts.length&&fast)notes.push('Con tan poca tensión conviene un Schottky: cae menos y no tiene recuperación.');}
  parts.push(...pick(realParts.diode,p=>enough(p)&&(small||p.io>=1)&&(fast||p.trr>=1e-6||p.io<1),over,parts.length?1:3).map(p=>offer(p,describe.diode(p))));
  return {role,seen,needs,parts,notes};
 },
 schottky:(...a)=>rules.diode(...a),
 bridge(c,m,x){
  const dc=m.pins[1].max-Math.min(m.pins[3].min,m.pins[3].max),io=Math.abs(m.currents[1].mean),vr=dc*(x.mains?1.5:1.3),surge=Math.max(m.surge,m.currents[1].peak),f=m.voltageRhythm.frequency||0,trr=f>2000?Math.max(2e-8,Math.min(2e-7,.01/f)):null,notes=[],needs=[need('Tensión inversa','≥',up(volts,vr),'V'),need('Corriente media','≥',up(amps,io*1.5),'A')];
  if(surge>10*io&&surge>10){needs.push(need('Pico de arranque','≥',surge,'A'));if(surge>30)notes.push(`Al encender pasan ${q(surge,'A')}: agregá una NTC en serie con la entrada.`);}
  if(trr){needs.push(need('Recuperación','≤',down(trr),'s'));return {role:`Rectifica las dos mitades de la onda a ${q(f,'Hz')}`,seen:[['Tensión de salida',q(dc,'V')],['Corriente media',q(io,'A')],['Pico',q(surge,'A')]],needs,notes:['Los puentes comunes son para la red: a esta frecuencia hacen falta cuatro diodos rápidos.',...notes],parts:pick(realParts.diode,p=>p.vr>=vr&&p.io>=Math.max(1,io*.75)&&p.trr<=trr*1.05,p=>[p.vr/vr,p.io/(io||.1)]).map(p=>idea(`Cuatro ${p.part} · ${describe.diode(p)}`))};}
  return {role:'Rectifica las dos mitades de la onda',seen:[['Tensión de salida',q(dc,'V')],['Corriente media',q(io,'A')],['Pico',q(surge,'A')]],needs,notes,parts:pick(realParts.bridge,p=>p.vr>=vr&&p.io>=io*1.5&&(surge>400||p.surge>=surge),p=>[p.vr/vr,p.io/(io*1.5||.1)]).map(p=>offer(p,describe.bridge(p)))};
 },
 zener(c,m){
  const p=Math.max(0,m.power.mean),known=zenerName(c.value,p*2),works=-m.across.low>c.value*.9;
  return {role:works?`Fija ${clean(c)}`:'No llega a su tensión en esta captura',seen:[['Potencia',q(p,'W')],['Corriente',q(m.current.peak,'A')]],needs:[need('Tensión zener','=',c.value,'V'),need('Potencia','≥',up(watts,p*2),'W')],notes:known?[]:[`No hay un valor comercial de ${clean(c)}: poné el más cercano o dos en serie.`],parts:known?.part?[{part:known.part,text:`${q(known.value,'V')} · ${q(known.watts,'W')}`}]:known?[idea(`Serie 1N53xxB de ${q(known.value,'V')} y 5 W`)]:[]};
 },
 tvs(c,m){
  const peak=m.power.max,big=peak>500;return {role:'Recorta los picos de tensión',seen:[['Pico de potencia',q(peak,'W')],['Corriente',q(m.current.peak,'A')]],needs:[need('Tensión de ruptura','=',c.value,'V'),need('Pulso','≥',up(watts,peak*1.3),'W')],notes:[],parts:[idea(`${big?'1.5KE':'P6KE'}${Math.round(c.value)}CA · bidireccional de ${big?1500:600} W`)]};
 },
 led(c,m){
  const i=Math.max(0,m.current.rms);if(i<1e-6)return {role:'Apagado en esta captura',seen:[],needs:[say('Corriente habitual: de 2 a 20 mA')],notes:[],parts:[idea('Cualquier LED de 3 o 5 mm')]};
  return {role:'Indicador',seen:[['Corriente',q(i,'A')]],needs:[need('Corriente','≥',i,'A')],parts:[i<=.021?idea('Cualquier LED de 3 o 5 mm'):i<=.35?idea('LED de potencia de 1 W, con disipador',{maxCurrent:.35,maxPower:1.2}):idea('LED de potencia o COB, con disipador',{maxCurrent:up(amps,i*1.2),maxPower:up(watts,i*4)})],notes:i>.021&&i<=.05?['Un LED de 5 mm soporta 20 mA: aumentá su resistencia o usá uno de mayor corriente.']:i<5e-4?['Con tan poca corriente casi no se ve: bajá la resistencia.']:[]};
 },
 varistor(c,m){
  const run=Math.max(Math.abs(m.across.high),Math.abs(m.across.low)),v=steps(varistors,run*1.2)??910,code=v<100?`${v}0`:`${String(v).slice(0,2)}1`;
  return {role:'Absorbe los picos de tensión',seen:[['Tensión de trabajo',q(run,'V')],['Corriente de pico',q(m.current.peak,'A')]],needs:[need('Tensión a 1 mA','≥',v,'V'),need('Pulso','≥',Math.max(100,m.current.peak*1.5),'A')],notes:c.value<run*1.05?['Con su valor actual conduce en funcionamiento normal: subilo.']:[],parts:[idea(`${m.current.peak>1200?'20':m.current.peak>600?'14':'10'}D${code}K`)]};
 },
 thermistor(c,m){
  if(c.value>50||m.current.peak<.5)return {role:'Sensor de temperatura',group:'Sensores NTC',seen:[],needs:[need('Resistencia a 25 °C','=',c.value,'Ω')],notes:[],parts:[idea(`NTC de ${clean(c)}, β ${c.beta??3950}`)]};
  const i=m.current.rms*1.3,size=i<1?7:i<2?9:i<3?11:i<5?15:20;return {role:'Limita el pico de encendido',seen:[['Corriente eficaz',q(m.current.rms,'A')],['Pico',q(m.current.peak,'A')]],needs:[need('Resistencia en frío','=',c.value,'Ω'),need('Corriente continua','≥',up(amps,i),'A')],notes:['Trabaja caliente: dejale lugar alrededor.'],parts:[idea(`NTC ${Math.round(c.value)}D-${size}`)]};
 },
 // ---- Transistors ----
 npn(c,m,x){
  const vce=m.across.peak,ic=m.current.peak,p=Math.max(0,m.power.mean),f=m.voltageRhythm.frequency||0,mode=x.modes(c),ib=m.currents[1].peak,open=closed(m,vce),notes=opened(open);
  const vneed=Math.max(vce,open)*1.3,ineed=Math.max(.01,ic*1.5),pneed=Math.max(.05,p*2),fneed=mode==='linear'?f*300:0,off=mode==='switch'&&f>5e3?.1/f:Infinity,list=c.type==='darlington'?realParts.darlington:c.type==='pnp'?realParts.pnp:realParts.npn;
  const needs=[need('VCE','≥',up(volts,vneed),'V'),need('Corriente de colector','≥',up(amps,ineed),'A'),need('Potencia','≥',up(watts,pneed),'W')];
  if(ib>1e-9&&ic>1e-4&&mode==='switch')needs.push(need('Ganancia hFE','≥',Math.max(1,ic/ib),''));
  if(fneed>1e6)needs.push(need('Frecuencia de transición','≥',down(fneed),'Hz'));
  // Storage and fall can take a tenth of the cycle at most.
  if(off<Infinity)needs.push(need('Tiempo de corte','≤',off,'s'));
  if(mode==='off')notes.push(idle);
  if(mode==='switch'&&f>2e4)notes.push(`A ${q(f,'Hz')} un transistor bipolar tarda en cortar y se calienta: un MOSFET trabaja mejor.`);
  if(mode==='switch'&&ic>.5&&c.type!=='darlington')notes.push('Con esta corriente la ganancia real baja a 20 o 50: revisá que la base reciba lo suficiente, o usá un MOSFET o un Darlington.');
  return {role:mode==='linear'?'Amplifica (zona lineal)':mode==='switch'?`Llave${f?' a '+q(f,'Hz'):''}`:'Cortado',seen:[['VCE máxima',q(vce,'V')],['Corriente',q(ic,'A')],['Potencia media',q(p,'W')]],needs,notes:[...notes,...(mode==='switch'?turning(m,f):[]),...heat(p)],parts:pick(list,t=>t.vce>=vneed&&t.ic>=ineed&&t.p>=pneed&&t.ft>=fneed&&t.off<=off*1.02,t=>[t.vce/vneed,t.ic/ineed,t.p/pneed]).map(t=>offer(t,describe.bjt(t)))};
 },
 pnp:(...a)=>rules.npn(...a),darlington:(...a)=>rules.npn(...a),
 npnbias(c,m){const p=c.type==='pnpbias';return {role:'Llave con resistencias incluidas',seen:[['VCE máxima',q(m.across.peak,'V')],['Corriente',q(m.current.peak,'A')]],needs:[need('VCE','≥',up(volts,m.across.peak*1.3),'V'),need('Corriente de colector','≥',up(amps,m.current.peak*1.5),'A')],notes:m.current.peak>.1?['Los transistores con resistencias llegan a 100 mA: usá uno común con las resistencias afuera.']:[],parts:m.current.peak<=.1?[idea(`${p?'DTA':'DTC'}114 (${clean(c)} / ${format(c.baseEmitterResistance??c.value,'Ω')})`)]:[]};},
 pnpbias:(...a)=>rules.npnbias(...a),
 nmos(c,m,x){
  const p=c.type==='pmos',v=m.across.peak,peak=m.current.peak,rms=Math.max(m.current.rms,1e-6),f=m.voltageRhythm.frequency||0,mode=x.modes(c),drive=p?-m.control.min:m.control.max,loss=Math.max(0,m.power.mean),synchronous=x.synchronous.has(c.id),open=closed(m,v),notes=opened(open);
  const vneed=Math.max(v,open)*(x.mains&&v>100?1.4:1.3),ineed=Math.max(.02,peak*1.5),rds=mode!=='switch'?null:Math.max(5e-4,Math.min(1.5/(rms*rms),.03*Math.max(v,Math.min(drive,12),1)/Math.max(peak,1e-3))),fast=f>2e4,charge=fast?Math.min(5e-7,.02/f):null,logic=mode==='switch'&&drive>0&&drive<7;
  const needs=[need('VDS','≥',up(volts,vneed),'V'),need('Corriente de drenador','≥',up(amps,ineed),'A')];if(rds&&rds<100)needs.push(need('Rds(on)','≤',down(rds),'Ω'));if(charge)needs.push(need('Carga de puerta','≤',down(charge),'C'));
  if(logic)needs.push(say(`De nivel lógico: conduce del todo con ${q(drive,'V')} en la puerta`));if(mode==='linear')needs.push(need('Potencia','≥',up(watts,loss*2),'W'));
  if(mode==='off')notes.push(idle);if(logic&&drive<4)notes.push('Con menos de 4 V en la puerta pocos MOSFET conducen bien: buscá uno con Rds(on) garantizada a 2.5 V.');
  if(fast)notes.push('A esta frecuencia, manejá la puerta con un driver y una resistencia de 5 a 22 Ω.');if(v>650&&fast)notes.push('Por encima de 650 V convienen los de carburo de silicio.');
  const on=t=>logic?t.low:t.rds,test=t=>t.vds>=vneed&&t.id>=ineed&&(!logic||t.low!==undefined)&&(!rds||on(t)<=rds*1.02)&&(!charge||t.qg<=charge)&&t.p>=loss*(mode==='linear'?2:1);
  return {role:synchronous?`Rectificador sincrónico a ${q(f,'Hz')}`:mode==='linear'?'Trabaja en zona lineal':mode==='switch'?`Llave${f?' a '+q(f,'Hz'):''}`:'Cortado',seen:[['VDS máxima',q(v,'V')],['Corriente eficaz',q(rms,'A')],['Pico',q(peak,'A')],['En la puerta',q(drive,'V')]],needs,notes:[...notes,...(mode==='switch'?turning(m,f):[]),...heat(loss)],parts:pick(p?realParts.pmos:realParts.nmos,test,t=>[t.vds/vneed,t.id/ineed,fast?(t.qg/1e-8)**.5:1]).map(t=>offer(t,describe.mos({...t,rds:on(t)})))};
 },
 pmos:(...a)=>rules.nmos(...a),
 nmosdep(c,m){return {role:'Conduce sin tensión en la puerta',seen:[['VDS máxima',q(m.across.peak,'V')],['Corriente',q(m.current.peak,'A')]],needs:[need('VDS','≥',up(volts,m.across.peak*1.3),'V'),need('Corriente de drenador','≥',up(amps,m.current.peak*1.5),'A'),say('De empobrecimiento (depletion)')],notes:heat(Math.max(0,m.power.mean)),parts:m.current.peak<.02&&m.across.peak<380?[idea('LND150 · 500 V · 30 mA')]:m.current.peak<.1&&m.across.peak<300?[idea('DN2540 · 400 V · 120 mA')]:[]};},
 jfet(c,m){
  const p=c.type==='pjfet',i=c.idss??.005,list=p?[['J177',.01],['J175',.03]]:[['J201',.0006],['2N5457',.003],['BF245B',.01],['J112',.03]],near=[...list].sort((a,b)=>Math.abs(Math.log(a[1]/i))-Math.abs(Math.log(b[1]/i)));
  return {role:x2mode(m)?'Amplifica':'Fuente o llave de señal',seen:[['VDS máxima',q(m.across.peak,'V')],['Corriente',q(m.current.peak,'A')]],needs:[need('VDS','≥',up(volts,m.across.peak*1.3),'V'),need('IDSS','≈',i,'A'),say(`Tensión de corte cercana a ${clean(c).replace(' corte','')}`)],notes:['Los JFET varían mucho de uno a otro: medí el IDSS antes de soldarlo.'],parts:near.slice(0,2).map(([name,idss])=>idea(`${name} · IDSS típica ${q(idss,'A')}`))};
 },
 pjfet:(...a)=>rules.jfet(...a),
 igbt(c,m,x){
  const v=m.across.peak*(x.mains?1.4:1.3),i=m.current.peak*1.5,f=m.voltageRhythm.frequency||0;
  return {role:x.modes(c)==='off'?'Cortado':`Llave${f?' a '+q(f,'Hz'):''}`,seen:[['VCE máxima',q(m.across.peak,'V')],['Corriente',q(m.current.peak,'A')],['Potencia media',q(Math.max(0,m.power.mean),'W')]],needs:[need('VCE','≥',up(volts,v),'V'),need('Corriente de colector','≥',up(amps,i),'A'),...(f?[need('Frecuencia de conmutación','≥',f,'Hz')]:[])],notes:[...turning(m,f),...(f>4e4?['Arriba de 40 kHz suele convenir un MOSFET de superjuntura.']:[]),...heat(Math.max(0,m.power.mean))],parts:pick(realParts.igbt,t=>t.vce>=v&&t.ic>=i&&t.fmax>=f*.98,t=>[t.vce/v,t.ic/i]).map(t=>offer(t,describe.igbt(t)))};
 },
 triac(c,m){
  const v=m.across.peak*1.5,i=Math.max(.05,m.current.rms*1.5),gate=m.currents[2]?.peak||0,list=c.type==='scr'?realParts.scr:realParts.triac,parts=pick(list,t=>t.vdrm>=v&&t.it>=i&&(!gate||t.igt<=gate*1.05),t=>[t.vdrm/v,t.it/i]);
  return {role:c.type==='triac'?'Conecta la carga en las dos mitades de la onda':'Conduce desde el instante del disparo',seen:[['Tensión de pico',q(m.across.peak,'V')],['Corriente eficaz',q(m.current.rms,'A')],['Pulso de puerta',q(gate,'A')]],needs:[need('VDRM','≥',up(volts,v),'V'),need('Corriente eficaz','≥',up(amps,i),'A'),...(gate?[need('Disparo','≤',gate,'A')]:[])],notes:[...(!parts.length&&gate?['La puerta recibe poca corriente: buscá uno de disparo sensible o reforzá el pulso.']:[]),...(m.across.peak>100&&c.type==='triac'?['Agregá una red de 100 Ω y 100 nF en paralelo si la carga es un motor o una bobina.']:[]),...heat(Math.max(0,m.power.mean))],parts:parts.map(t=>offer(t,describe.thyristor(t)))};
 },
 scr:(...a)=>rules.triac(...a),
 optotriac(c,m){
  const v=Math.max(m.pins[2].peak,m.pins[3].peak)*1.4;
  return {role:'Dispara un triac desde un circuito aislado',seen:[['Corriente del LED',q(m.currents[0].peak,'A')]],needs:[need('VDRM','≥',up(volts,v),'V'),say(c.zeroCross?'Con detección de cruce por cero':'De disparo en cualquier fase (sin cruce por cero)')],notes:[],parts:realParts.optotriac.filter(t=>t.vdrm>=v&&!!t.zero===!!c.zeroCross).slice(0,2).map(t=>({part:t.part,text:`${t.vdrm} V · LED de ${q(t.ift,'A')}`}))};
 },
 optocoupler(c,m){
  const f=m.currentRhythm.frequency||0,v=Math.max(0,m.pins[2].max-m.pins[3].min);
  return {role:'Pasa la señal entre circuitos aislados',seen:[['Corriente del LED',q(m.currents[0].peak,'A')],...(f?[['Frecuencia',q(f,'Hz')]]:[])],needs:[need('VCE','≥',up(volts,v*1.3),'V'),need('CTR','≥',c.value,'%'),...(f>1e3?[need('Frecuencia que pasa','≥',f,'Hz')]:[])],notes:f>5e4?['Los de fototransistor no llegan a esta velocidad: usá uno con salida lógica.']:[],parts:realParts.optocoupler.filter(t=>t.speed>=f&&(t.vce>=v||t.note)).slice(0,2).map(t=>offer(t,`hasta ${q(t.speed,'Hz')}`))};
 },
 // An ideal switch is a transistor to be chosen.
 vswitch(c,m){
  const v=Math.max(m.across.peak,closed(m,m.across.peak))*1.3,i=m.current.peak*1.5,rms=Math.max(m.current.rms,1e-6),f=m.voltageRhythm.frequency||0,rds=Math.max(5e-4,Math.min(1.5/(rms*rms),.03*Math.max(m.across.peak,1)/Math.max(m.current.peak,1e-3)));
  return {role:`Llave ideal${f?' a '+q(f,'Hz'):''}`,seen:[['Tensión abierta',q(m.across.peak,'V')],['Corriente eficaz',q(rms,'A')],['Pico',q(m.current.peak,'A')]],needs:[need('VDS','≥',up(volts,v),'V'),need('Corriente de drenador','≥',up(amps,i),'A'),...(rds<100?[need('Rds(on)','≤',down(rds),'Ω')]:[])],notes:['Para armarlo, reemplazala por un MOSFET con su driver de puerta.'],parts:pick(realParts.nmos,t=>t.vds>=v&&t.id>=i&&t.rds<=rds*1.02,t=>[t.vds/v,t.id/i,f>2e4?(t.qg/1e-8)**.5:1]).map(t=>idea(`${t.part} · ${describe.mos(t)}`))};
 },
 // ---- Passive ----
 resistor(c,m){
  // `hottest` are the joules of the worst second: a resistor that limits an inrush works there, not later.
  const p=Math.max(0,m.power.mean),v=m.across.peak,start=m.hottest>2*Math.max(p,.1),rating=up(watts,Math.max(.01,p*2,m.hottest*1.5)),limit=rating<=.25?250:rating<=.5?350:500,notes=[];
  if(v>limit){const n=Math.ceil(v/limit);notes.push(`Soporta ${q(v,'V')}: usá ${n} iguales en serie de ${q(c.value/n,'Ω')}, porque una de ${q(rating,'W')} admite ${limit} V.`);}
  if(start)notes.push(`Al arrancar absorbe ${q(m.hottest,'J')} de golpe: tiene que ser de alambre o para pulsos.`);
  if(p>2)notes.push('Trabaja muy caliente: montala separada de la placa y de los electrolíticos.');
  return {role:'',group:rating<=.25&&!notes.length?'Resistencias comunes':null,seen:[['Potencia media',q(p,'W')],['Tensión',q(v,'V')]],needs:[need('Potencia','≥',rating,'W')],notes,parts:[idea(`${q(rating,'W')} · ${rating<=.5?'película de metal, 1 %':rating<=3?'óxido de metal':'de alambre'}`,{maxPower:rating})]};
 },
 pot(c,m){const p=Math.max(0,m.power.mean),rating=up(watts,Math.max(.1,p*2));return {role:'Ajuste',seen:[['Potencia',q(p,'W')]],needs:[need('Potencia','≥',rating,'W')],notes:[],parts:[idea(p<.1?'Preset o potenciómetro común':'Potenciómetro de alambre',{maxPower:rating})]};},
 capacitor(c,m,x){
  const v=m.across.peak,swing=m.across.high-m.across.low,ripple=m.current.rms,f=m.currentRhythm.frequency||m.voltageRhythm.frequency||0,electro=c.type==='electrolytic',mains=x.acrossMains(c),reversed=!electro&&m.across.max<.3&&m.across.min<-.5,oneWay=m.across.min>-.3&&m.across.max>.5||reversed,polar=electro||c.value>=4.7e-6&&oneWay,notes=[];let rating,kind,esr=null,fields=null,trouble=null;
  if(mains){rating=275;kind='polipropileno clase X2 de 275 V de alterna';notes.push('Va entre los hilos de la red: tiene que ser de seguridad, clase X2.');}
  else if(polar){
   const hot=f>1e4;rating=steps(electrolytics,v*1.25);kind=!electro&&c.value<=2.2e-5&&v<=25?'cerámico X7R o electrolítico':'electrolítico de aluminio, 105 °C';if(hot)kind+=', de baja ESR';
   const aluminium=/^electrolítico/.test(kind);if(aluminium)fields={esr:electrolyticESR(c.value,hot)};
   if(hot&&ripple>.05){
    // The ripple of a converter is the one of its series resistance: a hundredth of the voltage.
    esr=Math.max(.002,down(.01*Math.max(v,1)/Math.max(m.steadyPeak,.05)));const typical=electrolyticESR(c.value,true),many=Math.ceil(typical/esr/1.25);
    if(aluminium&&many>1&&many<=6)notes.push(`Uno de baja ESR de este valor anda por ${q(typical,'Ω')}: poné ${many} en paralelo o uno cerámico al lado.`);
    if(c.esr>esr*1.5&&swing>.02*Math.max(v,1))trouble=`Con ${q(c.esr,'Ω')} de ESR queda un rizado de ${q(swing,'V')}: hace falta uno de baja ESR.`;
   }if(reversed)notes.push('Si es electrolítico, el positivo va en el terminal 2.');if(!rating)notes.push('Tanta tensión se reparte entre dos o más electrolíticos en serie, cada uno con su resistencia en paralelo.');
  }else{rating=steps(ceramics,v*2);kind=c.value<=2e-9?'cerámico C0G':c.value>=4.7e-7&&!oneWay?'de película (no polarizado)':rating>=250?'de película de polipropileno':'cerámico X7R';}
  if(electro&&m.across.min<-.5)notes.push(`Recibe ${q(-m.across.min,'V')} al revés: un electrolítico se daña. Invertilo o usá uno no polarizado.`);
  const needs=[rating?need('Tensión','≥',rating,'V'):need('Tensión total','≥',v*1.25,'V'),say(`Tipo: ${kind}`)];if(ripple>.05)needs.push(need('Corriente de rizado','≥',ripple,'A'));if(esr)needs.push(need('ESR','≤',esr,'Ω'));
  const common=!notes.length&&rating&&rating<=50&&ripple<.05,ratings=rating?{maxVoltage:mains?400:rating}:null;
  return {role:mains?'Filtro de red':'',group:common?`Capacitores ${kind.startsWith('de película')?'de película':polar?'electrolíticos':'cerámicos'} de ${rating} V`:null,seen:[['Tensión máxima',q(v,'V')],['Ondulación',q(swing,'V')],['Corriente eficaz',q(ripple,'A')]],needs,notes,trouble,parts:[common?idea(kind[0].toUpperCase()+kind.slice(1),ratings,fields):idea([format(c.value,'F'),rating&&!mains?`${rating} V`:'',kind].filter(Boolean).join(' · '),ratings,fields)]};
 },
 electrolytic:(...a)=>rules.capacitor(...a),
 inductor(c,m){
  // A coil that saturates draws much more than the one it should be: what counts is the current of its flux.
  const saturated=c.coreSaturation>0&&m.current.peak>c.coreSaturation*1.05,peak=saturated?Math.abs(fluxOf(m.current.peak,c.coreSaturation)):m.current.peak,rms=m.current.rms,f=m.voltageRhythm.frequency||0,sat=peak*1.3,core=f>1e4?'núcleo de ferrita o de polvo':f>400?'núcleo de polvo de hierro':'núcleo laminado o de aire',dcr=.02*Math.max(m.across.peak,.1)/Math.max(rms,1e-3),energy=.5*c.value*sat*sat,rating=up(amps,sat);
  return {role:f>2000?`Guarda energía a ${q(f,'Hz')}`:'',trouble:saturated?`Se satura: su núcleo llega a ${q(c.coreSaturation,'A')} y la corriente salta a ${q(m.current.peak,'A')}.`:null,seen:[['Pico',q(m.current.peak,'A')],['Corriente eficaz',q(rms,'A')]],needs:[need('Corriente de saturación','≥',rating,'A'),need('Corriente eficaz','≥',up(amps,rms*1.2),'A'),need('Resistencia','≤',down(dcr),'Ω')],notes:energy>.01?['Guarda mucha energía: probablemente haya que bobinarlo a medida, con entrehierro.']:[],parts:[idea(`${format(c.value,'H')} · ${core}`,{maxCurrent:rating},{coreSaturation:rating})]};
 },
 ferrite(c,m){return {role:'Frena la alta frecuencia',seen:[['Corriente eficaz',q(m.current.rms,'A')]],needs:[need('Corriente','≥',up(amps,m.current.rms*1.5),'A'),say(`Impedancia de ${format(c.value,'Ω')} a 100 MHz`)],notes:[],parts:[idea('Cuenta de ferrita, tamaño 0805 o 1206')]};},
 transformer(c,m,x){
  const f=m.voltageRhythm.frequency||x.line||50,va=m.across.rms*m.current.rms;
  return {role:`Transfiere energía a ${q(f,'Hz')}`,seen:[['Primario',`${q(m.across.rms,'V')} · ${q(m.current.rms,'A')}`]],needs:[need('Potencia','≥',Math.max(.5,va*1.3),'VA'),say(`Relación de vueltas ${format(c.value,'')} a 1`),say(f>1000?'Núcleo de ferrita, con entrehierro si guarda energía':'Núcleo de hierro laminado o toroidal'),...(x.mains?[say('Aislación de 3 kV entre bobinados')]:[])],notes:[],parts:[]};
 },
 transformer2:(...a)=>rules.transformer(...a),
 fuse(c,m){
  // It has to let the start go by: what melts it is the heat that the current leaves in its own response time.
  const tau=c.ratings?.thermalTime??.05;let warm=0,worst=0;for(let k=1;k<m.times.length;k++){const heat=m.flow[k]**2;warm=heat+(warm-heat)*Math.exp((m.times[k-1]-m.times[k])/tau);worst=Math.max(worst,warm);}
  const i=Math.max(m.current.rms*1.5,Math.sqrt(worst*1.3)),r=steps(fuses,Math.max(i,.05))??Math.ceil(i),slow=m.surge>4*Math.max(m.current.rms,.02);return {role:'Protección',seen:[['Corriente eficaz',q(m.current.rms,'A')],['Pico de arranque',q(m.surge,'A')]],needs:[need('Corriente nominal','=',r,'A'),say(slow?'Retardado (T), por el pico de arranque':'Rápido (F)')],notes:[],parts:[idea(`Fusible ${slow?'T':'F'} ${q(r,'A')} · 250 V`,{maxCurrent:r})]};},
 // ---- Contacts and loads ----
 switch(c,m){const v=up(volts,Math.max(m.across.peak,closed(m,m.across.peak))*1.2),i=up(amps,m.current.peak*1.5);return {role:'',group:v<=30&&i<=.5?'Llaves y pulsadores comunes':null,seen:[['Tensión abierta',q(m.across.peak,'V')],['Corriente',q(m.current.peak,'A')]],needs:[need('Contactos','≥',v,'V'),need('Corriente','≥',i,'A')],notes:v>60?['En continua los contactos cortan mucho menos que en alterna: mirá la columna DC de la hoja de datos.']:[],parts:[]};},
 button:(...a)=>rules.switch(...a),
 relay(c,m){
  const poles={relay:[[2,3,4]],relay2:[[2,3,4],[5,6,7]],relaylatch:[[4,5,6],[7,8,9]],contactor:[[2,3],[4,5],[6,7],[8,9],[10,11]]}[c.type],used=poles.filter(p=>p.every(k=>m.pins[k])),contact=Math.max(.01,...used.flat().map(k=>m.currents[k].peak)),v=Math.max(1,...used.flatMap(([a,...rest])=>rest.map(b=>Math.max(m.pins[a].max-m.pins[b].min,m.pins[b].max-m.pins[a].min)))),coil=c.value,need10=contact*1.5,big=steps([9,12,18,25,32,40,65],need10)??100;
  const text=c.type==='contactor'?`Contactor de ${big} A (AC-3) con bobina de ${coil} V`:c.type==='relaylatch'?`Relé biestable de dos bobinas de ${coil} V`:need10<=1?`Relé de señal de ${coil} V${c.type==='relay2'?', doble inversor (HFD27)':''}`:c.type==='relay'&&need10<=10&&[5,9,12,24].includes(coil)?`SRD-${String(coil).padStart(2,'0')}VDC-SL-C · 10 A`:need10<=8?`Relé doble inversor de 8 A, bobina de ${coil} V (G2R-2)`:need10<=30?`Relé de 30 A, bobina de ${coil} V (T90)`:`Contactor de ${big} A`;
  return {role:'Conecta la carga con contactos aislados',seen:[['Bobina',`${q(m.across.peak,'V')} · ${q(m.current.peak,'A')}`],['Contactos',`${q(v,'V')} · ${q(contact,'A')}`]],needs:[need('Bobina','=',coil,'V'),need('Contactos','≥',up(volts,v),'V'),need('Corriente de contacto','≥',up(amps,need10),'A')],notes:v>50?['Los contactos cortan mucho menos en continua que en alterna: mirá la columna DC de la hoja de datos.']:[],parts:[idea(text)]};
 },
 relay2:(...a)=>rules.relay(...a),relaylatch:(...a)=>rules.relay(...a),contactor:(...a)=>rules.relay(...a),
 motor(c,m){return {role:'Carga',seen:[['Tensión',q(m.across.peak,'V')],['Corriente media',q(Math.abs(m.current.mean),'A')],['Arranque',q(Math.max(m.surge,m.current.peak),'A')]],needs:[need('Tensión nominal','≥',m.across.rms,'V'),say('La fuente y la llave tienen que dar la corriente de arranque')],notes:[],parts:[]};},
 solenoid(c,m){return {role:'Carga',seen:[['Tensión',q(m.across.peak,'V')],['Corriente',q(m.current.peak,'A')]],needs:[need('Tensión nominal','=',c.value,'V'),need('Corriente de la llave','≥',up(amps,m.current.peak*1.5),'A')],notes:[],parts:[]};},
 speaker(c,m){const p=Math.max(0,m.power.mean);return {role:'Carga',seen:[['Potencia media',q(p,'W')]],needs:[need('Impedancia','=',c.value,'Ω'),need('Potencia','≥',up(watts,p*1.5),'W')],notes:Math.abs(m.current.mean)>.05?['Recibe corriente continua, que lo calienta y corre el cono: agregá un capacitor en serie.']:[],parts:[]};},
 // ---- Supplies ----
 regulator(c,m){
  const negative=c.type==='regulatorneg',s=negative?-1:1,vin=s*m.pins[0].mean,high=s>0?m.pins[0].max:-m.pins[0].min,low=s>0?m.pins[0].low:-m.pins[0].high,adjustable=c.type==='lm317',vout=adjustable?m.pins[1].mean:Math.abs(c.value),i=Math.abs(m.currents[1].mean),drop=low-vout,p=Math.max(0,(vin-vout)*i),fixed=[5,6,8,9,12,15,18,24].includes(vout),short=drop<.3,notes=heat(p);
  if(p>4)notes.push(`Un convertidor reductor (LM2596) entregaría lo mismo perdiendo unos ${q(vout*i*.15,'W')}.`);if(short)notes.push(`La entrada baja hasta ${q(low,'V')}: no alcanza para mantener ${q(vout,'V')}. Subí la tensión o el capacitor de entrada.`);else if(drop<2)notes.push(`Quedan ${q(drop,'V')} entre entrada y salida: tiene que ser de baja caída (LDO).`);
  const list=realParts.regulator.filter(r=>r.current>=i*1.3&&r.high>=high*1.1&&(r.drop<=Math.max(drop,.4)||short)),tag=String(vout).padStart(2,'0'),name=r=>adjustable?{'78':'LM317',LM350:'LM350',LM338:'LM338',LM317HV:'LM317HV'}[r.part]:r.part==='78'?fixed?`LM${negative?'79':'78'}${tag}`:negative?'LM337':'LM317':r.part==='78L'?fixed&&`LM${negative?'79':'78'}L${tag}`:negative?null:r.part==='AMS1117'?[1.8,2.5,3.3,5].includes(vout)&&`AMS1117-${vout}`:r.part==='LM2940'?[5,8,12,15].includes(vout)&&`LM2940-${vout}`:r.part;
  return {role:`Entrega ${q(vout,'V')} estables`,seen:[['Entrada',q(vin,'V')],['Corriente',q(i,'A')],['Disipa',q(p,'W')]],needs:[need('Entrada máxima','≥',high*1.2,'V'),need('Corriente','≥',up(amps,i*1.3),'A'),...(short?[]:[need('Caída propia','≤',drop,'V')])],notes,parts:list.map(r=>({part:name(r)||null,text:`${q(adjustable&&r.part==='78'?1.5:r.current,'A')} · caída de ${q(r.drop,'V')}`})).filter(r=>r.part).slice(0,3)};
 },
 regulatorneg:(...a)=>rules.regulator(...a),lm317:(...a)=>rules.regulator(...a),
 buckreg(c,m){
  const boost=c.type==='boostreg',vin=m.pins[0].max,i=m.currents[3].peak,vsw=m.pins[3].max,list=boost?[['MT3608',28,4,1.2e6],['XL6009',60,4,4e5],['LM2577',65,3,5.2e4]]:[['MP1584',28,3,1.5e6],['LM2596',40,3,1.5e5],['XL4015',36,5,1.8e5],['LM2576',40,3,5.2e4]],near=list.filter(p=>p[1]>=(boost?vsw:vin)*1.1&&p[2]>=i).sort((a,b)=>Math.abs(Math.log(a[3]/c.frequency))-Math.abs(Math.log(b[3]/c.frequency)));
  return {role:boost?'Sube la tensión':'Baja la tensión conmutando',seen:[['Entrada',q(vin,'V')],['Corriente de la llave',q(i,'A')]],needs:[need(boost?'Tensión de la llave':'Entrada máxima','≥',(boost?vsw:vin)*1.2,'V'),need('Corriente de la llave','≥',up(amps,i*1.1),'A'),need('Frecuencia','≈',c.frequency,'Hz')],notes:near.length&&Math.abs(Math.log(near[0][3]/c.frequency))>.5?['Con otra frecuencia cambian la bobina y los capacitores: ajustá la frecuencia del modelo y volvé a simular.']:[],parts:near.slice(0,3).map(p=>idea(`${p[0]} · ${p[1]} V · ${p[2]} A · ${q(p[3],'Hz')}`))};
 },
 boostreg:(...a)=>rules.buckreg(...a),
 acdc(c,m){const i=Math.abs(m.currents[2].mean),p=c.value*i;return {role:'Fuente aislada desde la red',seen:[['Salida',`${q(c.value,'V')} · ${q(i,'A')}`]],needs:[need('Potencia','≥',up(watts,p*1.3),'W'),say('Aislación reforzada entre red y salida')],notes:[],parts:[idea(p*1.2<=3?`HLK-PM (3 W) de ${c.value} V`:p*1.2<=10?`HLK-10M (10 W) de ${c.value} V`:`Fuente cerrada de ${c.value} V y ${up(watts,p*1.3)} W (serie IRM o LRS)`)]};},
 dc(c,m){const i=Math.abs(m.current.mean),peak=m.current.peak;if(peak<1e-3)return null;const rating=up(amps,Math.max(i*1.3,peak*.8));return {role:'Alimentación',seen:[['Corriente media',q(i,'A')],['Pico',q(peak,'A')]],needs:[need('Tensión','=',c.value,'V'),need('Corriente','≥',rating,'A')],notes:[],parts:[idea(`Fuente de ${clean(c)} y ${q(rating,'A')}`)]};},
 battery(c,m){const i=Math.max(0,-m.current.mean);return {role:'Alimentación',seen:[['Consumo medio',q(i,'A')]],needs:[need('Tensión','=',c.value,'V'),say(i>1e-7?`Cada 1 Ah de capacidad dura ${format(Number(two(1/i).toPrecision(3)),'h')}`:'Casi no se descarga')],notes:[],parts:[]};},
 cell:(...a)=>rules.battery(...a),
 current(c,m){const i=Math.abs(c.value);return {role:'Fuente de corriente ideal',seen:[['Tensión entre terminales',q(m.across.peak,'V')]],needs:[need('Corriente','=',i,'A'),need('Tensión','≥',m.across.peak+3,'V')],notes:[],parts:[idea(i<=.01?'LM334 · hasta 10 mA':i<=1?`LM317 como fuente de corriente, con ${q(1.25/i,'Ω')} entre OUT y ADJ`:'Transistor de potencia con operacional y resistencia de medición')]};},
 // The ideal generator that drives a transistor is a control circuit to be made.
 pulse(c,m,x){
  const ends=x.graph.of(c),driven=ends.flatMap(n=>[n,...[...(n===-1?[]:x.graph.at(n))].filter(k=>k.c.type==='resistor').flatMap(k=>x.graph.of(k.c))]).flatMap(n=>n===-1?[]:x.graph.at(n)).filter(k=>k.pin===1&&['nmos','pmos','igbt','npn','pnp','darlington'].includes(k.c.type)).map(k=>k.c);if(!driven.length)return null;
  const f=c.frequency||0,floating=!ends.includes(-1),big=driven.some(d=>/mos|igbt/.test(d.type));
  return {role:`Señal de control a ${q(f,'Hz')}`,seen:[['Ancho de pulso',`${Math.round((c.duty??.5)*100)} %`]],needs:[need('Frecuencia','=',f,'Hz'),...(big&&f>2e4?[say('Salida para puertas: 1 A o más en cada flanco')]:[])],notes:floating?['Está referida a un nodo que sube y baja: hace falta un driver de lado alto, como el IR2104 o el IR2110.']:[],parts:[idea(f>=2e4?'TL494, SG3525 o UC3843; o el PWM de un microcontrolador':'555, o el PWM de un microcontrolador')]};
 },
 vcvs(c){return {role:`Amplificador ideal de ganancia ${format(c.value,'')}`,seen:[],needs:[need('Ganancia','=',c.value,'')],notes:[],parts:[idea(c.value<0?'Operacional en montaje inversor (R2 / R1)':'Operacional en montaje no inversor (1 + R2 / R1)')]};},
 // ---- Amplifiers ----
 opamp(c,m,x){
  const supplied=c.type==='opampsupply',pin=outputPin(c),out=m.pins[pin],rhythm=x.output(m),swing=Math.max(out.high-out.low,rhythm.swing||0),f=rhythm.frequency||0,slew=x.slope(m),gain=x.gains.get(c.id)||1,top=supplied?m.pins[2].mean:c.rail||12,bottom=supplied?m.pins[3].mean:-(c.rail||12),supply=top-bottom,gbw=Math.max(1e4,f*gain*10),sneed=slew*1.5,current=m.currents[pin].peak,near=supplied&&out.high>top-1.2&&swing>.1,ground=supplied&&out.low<bottom+1.2;
  const needs=[need('Ganancia × ancho de banda','≥',gbw,'Hz'),{...need('Velocidad de respuesta','≥',Math.max(1e4,sneed),'V/s'),text:`Velocidad de respuesta ≥ ${speed(Math.max(1e4,sneed))}`},say(Math.abs(top+bottom)<.05*supply?`Alimentación de ±${q(top,'V')}`:`Alimentación de ${q(supply,'V')}`)];if(near)needs.push(say('Salida de riel a riel'));
  return {role:x.names.get(c.id)||'',seen:[['Salida',q(out.high-out.low,'V')+' pico a pico'],...(f?[['Frecuencia',q(f,'Hz')]]:[]),['Ganancia',times(gain)]],needs,notes:[...(rhythm.short>.15?[`La salida se aparta un ${Math.round(Math.min(1,rhythm.short)*100)} % de la que pide el circuito${f?`: a ${q(f,'Hz')} no llega a seguir la señal`:''}.`]:[]),...(current>.02?[`Entrega ${q(current,'A')}: la mayoría no pasa de 20 mA; agregá un transistor a la salida.`]:[])],parts:pick(realParts.opamp,p=>p.gbw>=gbw&&p.slew>=sneed&&p.low<=supply*1.02&&p.high>=supply*.98&&(!near||/riel/.test(p.note))&&(!ground||/riel|masa/.test(p.note)),p=>[(p.gbw/gbw)**.3,(p.slew/Math.max(1e5,sneed))**.3]).map(p=>offer(p,`${q(p.gbw,'Hz')} · ${speed(p.slew)}`))};
 },
 opampsupply:(...a)=>rules.opamp(...a),
 comparator(c,m,x){const f=x.output(m).frequency||0,limit=f?.05/f:1e-5;return {role:x.names.get(c.id)||'Compara dos tensiones',seen:f?[['Frecuencia',q(f,'Hz')]]:[],needs:[need('Retardo','≤',down(Math.min(limit,1e-5)),'s')],notes:x.names.get(c.id)==='Comparador'?['Si las entradas son lentas o tienen ruido, agregale histéresis con una resistencia de la salida a la entrada +.']:[],parts:realParts.comparator.filter(p=>p.delay<=limit*1.3||p.part==='TLV3501').slice(0,2).map(p=>offer(p,q(p.delay,'s')))};},
};
// A JFET amplifies when its current moves without reaching zero.
const x2mode=m=>m.current.low>.05*m.current.high&&m.current.high-m.current.low>.05*m.current.high;
