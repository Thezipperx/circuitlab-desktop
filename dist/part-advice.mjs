// From the stresses of a capture to what to buy. It recognizes the blocks of the circuit, measures what each
// component stood and applies the rule of its kind. When no known part does, the requirements are the answer.
import {format} from './catalog.mjs';
import {realPart,logicParts,speedOf} from './part-data.mjs';
import {measureStress,shareOf,worstOf,lasting} from './stress.mjs';
import {circuitKinds,antiparallel,reach,outputPin} from './circuit-kind.mjs';
import {rules,steps,fuses,q} from './part-rules.mjs';
import {findPart,withoutPart} from './parts.mjs';
import {topology} from './engine.mjs';
import {idealWires} from './cables.mjs';

/** How a transistor works: as a switch, in its linear zone, or not at all. */
export function transistorMode(m){
 if(!m||m.current.peak<1e-6)return 'off';
 const v=Math.max(m.across.peak,.5),i=m.current.peak,linear=shareOf(m,(u,w)=>Math.abs(w)>.08*i&&Math.abs(u)>Math.max(.12*v,.6));
 return linear>.35?'linear':'switch';
}
const amplifiers=new Set(['opamp','opampsupply','comparator']),twins=new Set(['diode','schottky','nmos','pmos','igbt','npn','pnp','darlington','scr','triac']);
// The output of an amplifier apart from its inputs: how much, how often and how fast it has to move. One that
// is too slow lets its inputs apart, and that difference, as many times as the feedback divides, is what it
// still owes: the requirements come from the output that the circuit asks for, not from the one it gets.
function watchOutput(result,c,m,gain){
 const pin=outputPin(c),supplied=c.type==='opampsupply',times=[],values=[];let owed=0,asked=0;
 for(const r of result.series){
  const v=!r.synthetic&&r.readings?.[c.id]?.pinVoltages;if(!v)continue;const top=supplied?v[2]:c.rail||12,bottom=supplied?v[3]:-top,wanted=gain?Math.max(bottom,Math.min(top,v[pin]+gain*(v[0]-v[1]))):v[pin];
  times.push(r.time);values.push(wanted);if(r.time>=m.times[m.from]){owed+=(wanted-v[pin])**2;asked+=wanted**2;}
 }
 const from=Math.max(0,times.findIndex(t=>t>=m.times[m.from])),seen=lasting(times,values,from);let slope=0;
 for(let k=Math.max(1,from);k<times.length;k++)if(times[k]-times[k-1]>1e-12)slope=Math.max(slope,Math.abs(values[k]-values[k-1])/(times[k]-times[k-1]));
 // A step of the calculation can look like a very steep edge: three times the slope of a sine is enough.
 return {...seen,short:asked>0?Math.sqrt(owed/asked):0,slope:seen.frequency?Math.min(slope,Math.PI*seen.frequency*seen.swing*3):0};
}
// The parts that are bought alike because they do the same work: each one is measured as the worst of them.
function families(project,graph,raw,measures){
 const out=new Map(),join=list=>{const sets=new Map();for(const c of list){if(!twins.has(c.type)||!measures.has(c.id))continue;const key=[c.type,c.value,c.part||''].join('|');if(!sets.has(key))sets.set(key,[]);sets.get(key).push(c);}for(const set of sets.values())if(set.length>1){const worst=worstOf(set.map(c=>measures.get(c.id)));for(const c of set)out.set(c.id,worst);}};
 for(const b of raw)if(['bridge','halfbridge','synchronous','center'].includes(b.kind))join(b.parts);
 join(project.components.filter(c=>['diode','schottky'].includes(c.type)&&antiparallel(graph,c)));return out;
}
/** Everything there is to say about the parts of a circuit after a transient capture, or null without one. */
export function adviseCircuit(project,result){
 const measures=measureStress(project,result);if(!measures.size)return null;
 const modes=c=>transistorMode(measures.get(c.id)),top=project.wires.some(w=>w.cable)?topology(idealWires(project)):result.topology,{graph,blocks,raw}=circuitKinds(project,top,measures,modes),alike=families(project,graph,raw,measures);
 const high=project.components.filter(c=>['ac','threephase','mains'].includes(c.type)&&c.value>=100),series=new Set(['fuse','ferrite','thermistor','inductor','switch','ammeter','connector','wattmeter']),lines=new Set(high.flatMap(c=>graph.of(c).flatMap(n=>[...reach(graph,n,series,8)])));
 const names=new Map(),gains=new Map(),outputs=new Map();for(const b of raw)if(b.kind==='opamp'){names.set(b.parts[0].id,b.name);gains.set(b.parts[0].id,b.gain);}
 for(const c of project.components)if(amplifiers.has(c.type)&&measures.has(c.id))outputs.set(measures.get(c.id),watchOutput(result,c,measures.get(c.id),/^(Seguidor|Amplificador|Sumador|Filtro)/.test(names.get(c.id)||'')?gains.get(c.id):0));
 const context={graph,modes,measures,names,gains,mains:high.length>0,line:Math.max(0,...project.components.filter(c=>['ac','funcgen','threephase','mains'].includes(c.type)).map(c=>c.frequency||0)),synchronous:new Set(raw.filter(b=>b.kind==='synchronous').flatMap(b=>b.parts.map(c=>c.id))),
  acrossMains:c=>{const [a,b]=graph.of(c);return high.length>0&&a!==b&&lines.has(a)&&lines.has(b);},output:m=>outputs.get(m)||{},slope:m=>outputs.get(m)?.slope||0};
 const items=[],logic=new Map(),groups=new Map();
 for(const c of project.components){
  if(Object.hasOwn(logicParts,c.type)){if(!logic.has(c.type))logic.set(c.type,[]);logic.get(c.type).push(c);continue;}
  const rule=Object.hasOwn(rules,c.type)&&rules[c.type],m=alike.get(c.id)||measures.get(c.id),advice=rule&&m?rule(c,m,context):null;if(!advice)continue;
  const owned=c.part&&(realPart(c.part)||findPart(c.type,c.part))?c.part:null,data=owned&&realPart(owned),{group,trouble,...rest}=advice,item={ids:[c.id],refs:[c.ref],type:c.type,name:c.name,...rest,...(group?{group,role:group,seen:[]}:{}),owned,level:'info'};
  // A part that was already chosen is checked against the same requirements.
  if(data){const missing=item.parts.some(p=>p.part===owned)?[]:missingNeeds(data,item.needs);item.level=missing.length?'warning':'ok';item.verdict=missing.length?`${owned} no alcanza. ${missing.map(explain).join(' ')}`:`${owned} alcanza.`;}
  if(trouble){item.level='warning';item.verdict=trouble;}
  // Several alike, as the diodes of a bridge, go together.
  const key=group||[c.type,owned,item.role,...item.needs.map(n=>n.text)].join('|'),old=groups.get(key);if(old){old.ids.push(c.id);old.refs.push(c.ref);}else{groups.set(key,item);items.push(item);}
 }
 for(const [type,list]of logic)items.push({ids:list.map(c=>c.id),refs:list.map(c=>c.ref),type,name:list[0].name,role:'Función lógica ideal',seen:[],needs:[{text:'La misma alimentación que el resto de la lógica'}],notes:[],parts:[{part:null,text:logicParts[type]+(logicParts[type].startsWith('74')?' a 5 V (74LVC a 3.3 V, CD4000 de 9 a 15 V)':'')}],owned:null,level:'info'});
 // What decides whether the circuit survives goes first.
 const order=['nmos','pmos','igbt','vswitch','npn','pnp','darlington','scr','triac','bridge','diode','schottky','zener','tvs','varistor','thermistor','regulator','regulatorneg','lm317','buckreg','boostreg','opamp','opampsupply','comparator','optocoupler','optotriac','relay','relay2','contactor','electrolytic','capacitor','inductor','transformer','transformer2','fuse','resistor','pot'],place=i=>(i.level==='warning'?-100:0)+(i.group?50:0)+(order.indexOf(i.type)+1||45);
 for(const i of items){const sorted=i.refs.map((r,k)=>[r,i.ids[k]]).sort((a,b)=>a[0].localeCompare(b[0],'es',{numeric:true}));i.refs=sorted.map(s=>s[0]);i.ids=sorted.map(s=>s[1]);}
 items.sort((a,b)=>place(a)-place(b)||a.refs[0].localeCompare(b.refs[0],'es',{numeric:true}));
 return {blocks:blocks.map(b=>({text:b.text,ids:b.parts.map(c=>c.id)})),items,tips:tips(project,graph,measures)};
}
// The figures of a part under the names that the requirements use.
const figures={'Tensión inversa':'vr','Corriente media':'io','Pico de arranque':'surge','VCE':'vce','Corriente de colector':'ic','Potencia':'p','VDS':'vds','Corriente de drenador':'id','Rds(on)':'rds','VDRM':'vdrm','Corriente eficaz':'it','Recuperación':'trr','Carga de puerta':'qg','Frecuencia de transición':'ft','Tiempo de corte':'off','Frecuencia de conmutación':'fmax','Frecuencia que pasa':'speed','Ganancia × ancho de banda':'gbw','Velocidad de respuesta':'slew','Retardo':'delay','Disparo':'igt'};
function missingNeeds(data,needs){return needs.flatMap(n=>{const have=data[figures[n.label]];if(have===undefined||n.value===undefined||(n.sign==='≥'?have>=n.value*.8:have<=n.value*1.25))return [];return [{...n,have}];});}
// What each shortage looks like in the circuit.
const broken='se perfora con la tensión que recibe',hot='se recalienta',less='a esa frecuencia amplifica menos de lo calculado',effects={'Tensión inversa':broken,VCE:broken,VDS:broken,VDRM:broken,'Corriente media':hot,'Corriente de colector':hot,'Corriente de drenador':hot,'Corriente eficaz':hot,'Potencia':hot,'Pico de arranque':'puede fallar al encender','Rds(on)':'cae más tensión de la cuenta y se calienta','Recuperación':'en cada ciclo conduce un momento al revés, con un pico de corriente que calienta a la llave','Tiempo de corte':'sigue conduciendo después de la orden de cortar: estira los pulsos y se calienta','Carga de puerta':'abre y cierra despacio, y se calienta en el camino','Frecuencia de conmutación':'en cada corte queda una cola de corriente con la tensión ya alta, y se calienta','Frecuencia que pasa':'la señal sale achicada o no pasa','Frecuencia de transición':less,'Ganancia × ancho de banda':less,'Velocidad de respuesta':'no llega a seguir la onda y la convierte en una rampa','Retardo':'responde tarde y se pierde los pulsos cortos','Disparo':'puede no dispararse'};
const explain=n=>{const say=v=>n.unit==='V/s'?`${Number((v/1e6).toPrecision(2))} V/µs`:q(v,n.unit);return `${n.label}: ${say(n.have)}, y hace falta ${say(n.value)} o ${n.sign==='≥'?'más':'menos'}${effects[n.label]?`; ${effects[n.label]}`:''}.`;};

// ---- What is missing in the circuit, more than what is badly chosen ------------------------------------
function tips(project,graph,measures){
 const out=[],list=project.components,guards=list.filter(c=>['diode','schottky','tvs','varistor','zener'].includes(c.type)),caps=list.filter(c=>['capacitor','electrolytic'].includes(c.type)&&c.value>=1e-8);
 for(const c of list){
  if(!['relay','relay2','solenoid','motor','contactor','relaylatch'].includes(c.type))continue;
  const [a,b]=graph.of(c),near=[...graph.at(a),...graph.at(b)],driver=near.find(q=>(['npn','pnp','nmos','pmos','darlington','igbt','npnbias','pnpbias'].includes(q.c.type)&&q.pin!==1||['switch','button'].includes(q.c.type)))?.c;
  const guarded=guards.some(d=>{const [p,n]=graph.of(d);return p===a&&n===b||p===b&&n===a;})||near.some(q=>['l293d','uln2003'].includes(q.c.type));
  if(driver&&!guarded){const peak=measures.get(driver.id)?.across.peak||0;out.push({ids:[c.id,driver.id],text:`${c.ref} no tiene un diodo en paralelo: al cortar, su bobina levanta la tensión${peak>40?` (acá, ${q(peak,'V')} en ${driver.ref})`:''} y daña la llave. Agregá un 1N4007 con el cátodo hacia el positivo.`});}
 }
 const chips=list.filter(c=>/^(hc\d|cd\d|lvc|arduino|esp|atmega|attiny|pico$|bluepill|555$)/.test(c.type));
 if(chips.length>1&&!caps.length)out.push({ids:chips.slice(0,12).map(c=>c.id),text:'Ningún integrado tiene capacitor de desacople: poné uno cerámico de 100 nF entre la alimentación y la masa de cada uno, bien cerca.'});
 const line=list.find(c=>['ac','mains'].includes(c.type)&&c.value>=100);
 if(line&&!list.some(c=>c.type==='fuse')){const i=steps(fuses,Math.max(.1,(measures.get(line.id)?.current.rms||0)*1.5))??32;out.push({ids:[line.id],text:`El circuito toma la red sin protección: agregá un fusible de ${q(i,'A')} y, si el equipo queda enchufado, un varistor de 275 V de alterna.`});}
 for(const c of list)if(['nmos','igbt'].includes(c.type)){
  const around=graph.at(graph.of(c)[1]).map(k=>k.c).filter(k=>k!==c),board=around.find(k=>/^(arduino|esp|atmega|attiny|pico$|bluepill)/.test(k.type));
  if(board&&!around.some(k=>k.type==='resistor'))out.push({ids:[c.id],text:`La puerta de ${c.ref} depende solo de ${board.ref}: una resistencia de 10 kΩ a masa la mantiene cortada mientras la placa arranca.`});
 }
 for(const c of list)if(c.type==='led'){const m=measures.get(c.id);if(m&&m.current.high>.05&&!graph.of(c).some(n=>n!==-1&&graph.at(n).some(k=>k.c.type==='resistor')))out.push({ids:[c.id],text:`${c.ref} no tiene resistencia en serie y recibe ${q(m.current.high,'A')}: agregale una para que no pase de 20 mA.`});}
 return out;
}

// ---- Using a part --------------------------------------------------------------------------------------
/** The component with the limits and, where they are known, the parameters of a real part. */
export function useAdvice(component,choice){
 const data=choice.part?realPart(choice.part):null,base=choice.part?withoutPart(component):component,out={...base,ratings:{...component.ratings,...choice.ratings},...choice.fields};if(!choice.part)return out;
 // As slow as the part is; its own model, where there is one, has the last word.
 if(data)Object.assign(out,speedOf(data.kind==='opamp'?'':data.kind,data,component));
 const limits=data?Object.fromEntries(Object.entries({maxReverse:data.vr,maxCurrent:data.io?data.io*1.6:data.ic??data.id??data.it,maxPower:data.io?Math.max(.5,data.io*(data.vf??1)*1.6):data.p,maxVoltage:data.vce??data.vds??data.vdrm}).filter(([,v])=>v)):{},model=findPart(component.type,choice.part);
 if(model){const {part,ratings,...fields}=model;Object.assign(out,fields,{ratings:{...out.ratings,...ratings,...limits}});}
 else{
  Object.assign(out.ratings,limits);const kind=data?.kind;
  // Without the model of the maker, the parameters come from the figures of the data sheet.
  if(kind==='diode'||kind==='schottky')Object.assign(out,{value:kind==='schottky'?.3:data.trr<1e-6?.8:.7,ideality:kind==='schottky'?1.05:1.8,seriesResistance:Number((.15*(data.vf??.8)/data.io).toPrecision(2)),junctionCapacitance:Number((2e-11*Math.max(1,data.io)).toPrecision(2))});
  if(kind==='nmos'||kind==='pmos'){const threshold=data.low?1.8:data.drive>15?3:3.5;Object.assign(out,{value:kind==='pmos'?-threshold:threshold,transconductance:Number((1/(data.rds*(data.drive-threshold))).toPrecision(3))});}
  if(kind==='igbt')out.saturationVoltage=data.vsat;if(kind==='scr'||kind==='triac')out.value=data.igt;if(kind==='opamp')Object.assign(out,{gbw:data.gbw,slewRate:data.slew});
  if(/^(LM78|LM79|AMS|LM29)/.test(choice.part))out.dropout=/^AMS/.test(choice.part)?1.1:/^LM29/.test(choice.part)?.5:2;
 }
 out.part=choice.part;return out;
}
