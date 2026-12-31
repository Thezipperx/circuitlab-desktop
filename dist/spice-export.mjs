// The circuit as a SPICE netlist, for ngspice, KiCad or LTspice. Each part keeps its name and each net its label. What
// SPICE has no equivalent for is written as a comment that says so.
import {byType} from './catalog.mjs';
import {topology} from './engine.mjs';
import {resistance,resistanceAt} from './controls.mjs';
import {withCables} from './cables.mjs';
import {withFidelity} from './fidelity.mjs';
import {normalizeSimulation} from './settings.mjs';
import {ratingsOf} from './ratings.mjs';
import {share} from './flat-circuit.mjs';
import {diodeFamilies,gainAt,breakdownSlope,junctionAt,forwardLaw,channelLaw,hasBody,BODY} from './semiconductors.mjs';
import {parseExpression} from './expression.mjs';
import {writeSource} from './spice-waves.mjs';

const letters={R:['resistor','ldr','thermistor','fuse','lamp','switch','button','pot'],C:['capacitor','electrolytic'],L:['inductor'],V:['dc','battery','logic','ac','pulse','clock','ammeter','funcgen','pwl'],I:['current','isource'],D:['diode','schottky','led','zener'],Q:['npn','pnp'],M:['nmos','pmos'],J:['jfet','pjfet'],X:['opamp'],E:['vcvs'],G:['vccs'],H:['ccvs'],F:['cccs'],B:['bsource'],S:['vswitch'],K:['transformer','transformer2']};
const letterOf=new Map(Object.entries(letters).flatMap(([letter,types])=>types.map(type=>[type,letter])));
const CURVED=['diode','schottky','led','zener','npn','pnp','nmos','pmos'],silent=['ground','probe','voltmeter','netlabel','note','block'],plain=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'');
/** Names that SPICE does not confuse, which makes no difference between capital and small letters. */
class Names{
 constructor(busy=[]){this.used=new Set(busy.map(n=>n.toLowerCase()));}
 claim(base,avoid=null){let name=base,n=2;while(this.used.has(name.toLowerCase())||avoid?.has(name.toLowerCase()))name=base+'_'+n++;this.used.add(name.toLowerCase());return name;}
}
// An amplifier as it is calculated here: its gain, one pole, how fast it can move and how far. A charge that follows
// the input, held between two limits. Opened again it is an amplifier, and not its pieces.
export const OPAMP='CL_OPAMP';
const opamp=[`.subckt ${OPAMP} p n o A=100000 RAIL=12 GBW=1000000 SLEW=1e15`,'B1 0 x I=1e-9*min(max(6.283185307*{GBW}*V(p,n),-{SLEW}),{SLEW})','R1 x 0 {A/(6.283185307e-9*GBW)}','C1 x 0 1n','V1 u 0 {RAIL}','V2 d 0 {-RAIL}','D1 x u CL_LIMIT TEMP=27','D2 d x CL_LIMIT TEMP=27','E1 o 0 x 0 1','.model CL_LIMIT D(IS=1e-12 N=0.01)','.ends'];
const order=(a,b)=>a<b?-1:a>b?1:0;
/** The name of each part: its own if it starts with the letter that SPICE asks for, and that letter before it if not. */
function identifiers(components){
 const list=components.filter(c=>letterOf.has(c.type)).map(c=>{const letter=letterOf.get(c.type),ref=c.ref.replace(/[^A-Za-z0-9_]/g,'');return {c,base:letter+(ref[0]?.toUpperCase()===letter?ref.slice(1):ref)};});
 // The same whatever the order in which the parts were placed.
 list.sort((a,b)=>order(a.base.toLowerCase(),b.base.toLowerCase())||order(a.base,b.base)||order(a.c.id,b.c.id));
 const names=new Names(),reserved=new Set(list.map(e=>e.base.toLowerCase())),ids=new Map();
 for(const {c,base}of list)ids.set(c.id,names.used.has(base.toLowerCase())?names.claim(base,reserved):names.claim(base));
 return {ids,names,order:list.map(e=>e.c)};
}
/** How each net is called: by its label, or with a number. */
function nodeNames(project,top){
 const names=new Names(['0','gnd']),said=new Map([[-1,'0']]),take=(node,text)=>{const name=plain(String(text)).replace(/[^A-Za-z0-9_+\-.]/g,'_');if(node>=0&&!said.has(node)&&/[A-Za-z0-9]/.test(name))said.set(node,names.claim(/^gnd$/i.test(name)?name+'_1':name));};
 for(const c of project.components)if(c.type==='netlabel'&&!c.within)take(top.cp[c.id][0],c.net||c.ref);
 for(const c of project.components)for(const [i,net]of Object.entries(c.netPins||{}))if(net&&!/^_/.test(net))take(top.cp[c.id][i],net);
 for(const c of project.components)if(c.type==='netlabel'&&c.within)take(top.cp[c.id][0],c.ref);
 top.nodes.forEach((_,node)=>{if(!said.has(node))said.set(node,names.claim(String(node+1)));});
 return {node:n=>said.get(n),names};
}
/** A formula of ours as SPICE writes it, with the functions that it has. `names` says what each variable is. */
export function spiceFormula(text,names){
 const pairs=(name,args)=>args.length?args.reduceRight((rest,x)=>`${name}(${x},${rest})`):'0',calls={min:(...args)=>pairs('min',args),max:(...args)=>pairs('max',args),limit:(x,a,b)=>`min(max(${x},${a}),${b})`,atan2:(y,x)=>`(2*atan(${y}/(sqrt(${x}*${x}+${y}*${y})+${x})))`,round:x=>`floor(${x}+0.5)`,sign:x=>`sgn(${x})`,int:x=>`(sgn(${x})*floor(abs(${x})))`,arctan:x=>`atan(${x})`,pwr:(x,y)=>`(abs(${x})**${y})`,pwrs:(x,y)=>`(sgn(${x})*abs(${x})**${y})`,ternary_fcn:(c,a,b)=>`(${c} ? ${a} : ${b})`};
 const write=t=>{
  if(t.name!==undefined)return names[t.name];if(t.value!==undefined)return t.value<0?`(${t.value})`:String(t.value);
  const args=t.args.map(write),[a,b,c]=args;if(t.call)return calls[t.call]?.(...args)??`${t.call}(${args.join(',')})`;
  if(t.op==='?')return `(${a} ? ${b} : ${c})`;if(t.op==='^')return `(${a}**${b})`;if(t.op==='%')return `(${a}-${b}*sgn(${a}/${b})*floor(abs(${a}/${b})))`;
  return args.length===1?`(${t.op}${a})`:`(${a}${t.op}${b})`;
 };
 return write(parseExpression(text,Object.keys(names)).tree);
}

/** The circuit as it is calculated: with its real cables and, if the level of fidelity asks for them, the usual defects of its parts. */
const calculated=(project,{typical,cables}=normalizeSimulation(project.simulation))=>withCables(withFidelity(project,{typical,cables}));
/** The name that the netlist gives to each node of a circuit, by its number. */
export const spiceNodes=project=>{const whole=calculated(project),top=topology(whole),{node}=nodeNames(whole,top);return top.nodes.map((_,i)=>node(i));};
export function netlist(drawn){
 const settings=normalizeSimulation(drawn.simulation),celsius=settings.temperature,project=calculated(drawn,settings),top=topology(project),{ids,names,order:sorted}=identifiers(project.components),{node,names:nodes}=nodeNames(project,top),sim=settings,time=sim.duration;
 const lines=['* '+project.name.replace(/[\r\n]/g,' '),'* CircuitLab Studio'],models=new Names(),written=new Map(),missing=[],has=types=>project.components.some(c=>types.includes(c.type));
 for(const v of project.variables||[])lines.push(`* ${v.name} = ${v.text}`.replace(/\s+/g,' '));
 if(settings.semiconductors==='ideal'&&has(CURVED))lines.push('* El simulador los calcula como ideales, y acá los semiconductores van con sus curvas');
 if(settings.heating&&has(CURVED))lines.push(`* Lo que se calientan los semiconductores no se exporta: van todos a ${celsius} °C`);
 if(celsius!==27&&has(['nmos','pmos']))lines.push(`* El umbral y la transconductancia de cada MOSFET son los de ${celsius} °C, y TEMP=27 evita que se corrijan otra vez`);
 // Two parts share a model only when it says the same.
 const model=(name,text)=>{const base=name.replace(/\W/g,'_'),key=base.toLowerCase()+' '+text;if(!written.has(key))written.set(key,{name:models.claim(base),text});return written.get(key).name;};
 // The helpers of a part get their names after all the parts, so that none takes the name of one of them.
 const spare=new Map(sorted.map(c=>[c.id,{element:(prefix,tail)=>names.claim(prefix+ids.get(c.id)+tail),node:tail=>nodes.claim(ids.get(c.id)+tail)}]));
 const num=v=>String(Number(v.toPrecision(12)));let amplifiers=false;
 const said={
  R(c,id,[a,b,wiper],s){
   if(c.type==='pot')return [`${id} ${a} ${wiper} ${num(c.value*share(c))}`,`${s.element('R','_B')} ${wiper} ${b} ${num(c.value*(1-share(c)))}`];if(['switch','button'].includes(c.type))return [`${id} ${a} ${b} ${c.value?1e-3:1e12}`];
   const slope=(c.temperatureCoefficient||0)*1e-6;if(!slope)return [`${id} ${a} ${b} ${resistance(c)}`];
   // A coefficient that takes nearly all of it away gives another thing there, and even a negative resistance.
   return 1+slope*(celsius-27)<.01?[`* ${id}: a ${celsius} °C su coeficiente de temperatura no le deja nada, y va el 1 % que usa el simulador`,`${id} ${a} ${b} ${num(resistanceAt(c,celsius))}`]:[`${id} ${a} ${b} ${resistance(c)} TC=${num(slope)}`];
  },
  C(c,id,[a,b],s){const start=c.ic?` IC=${c.ic}`:'';if(!(c.esr>0))return [`${id} ${a} ${b} ${c.value}${start}`];const middle=s.node('_X');return [`${id} ${a} ${middle} ${c.value}${start}`,`${s.element('R','_ESR')} ${middle} ${b} ${c.esr}`];},
  L(c,id,[a,b],s){const wire=c.windingResistance>0,middle=wire?s.node('_X'):b;return [...(c.coreSaturation>0?[`* ${id}: el núcleo satura en ${c.coreSaturation} A, y eso no se exporta`]:[]),`${id} ${a} ${middle} ${c.value}${c.ic?` IC=${c.ic}`:''}`,...(wire?[`${s.element('R','_DCR')} ${middle} ${b} ${c.windingResistance}`]:[])];},
  V(c,id,at,s){
   const [p,n]=c.type==='logic'?[at[1],at[0]]:at;if(c.type==='ammeter')return [`${id} ${p} ${n} 0`];if(['dc','battery','logic'].includes(c.type))return [`${id} ${p} ${n} DC ${c.value}`];return source(c,id,p,n,s,'V');
  },
  I:(c,id,[p,n],s)=>c.type==='current'?[`${id} ${p} ${n} DC ${c.value}`]:source(c,id,p,n,s,'I'),
  D(c,id,[a,k]){
   // The voltage of a zener has what its resistance takes at that current; that of SPICE is the one of the junction alone.
   const zener=c.type==='zener',series=ratingsOf(c).onResistance||.5,{saturation,rs}=forwardLaw(c,series),ideality=c.saturationCurrent>0?c.ideality||1.8:diodeFamilies[c.type].ideality,back=zener&&junctionAt(c.value,series);
   return [`${id} ${a} ${k} ${model('D_'+(c.part||c.type+'_'+c.value),`D(IS=${num(saturation)} N=${ideality} RS=${rs}${c.junctionCapacitance?' CJO='+c.junctionCapacitance:''}${c.transitTime?' TT='+c.transitTime:''}${zener?` BV=${num(back.junction)} IBV=${num(back.reference)}${ideality===1.8?'':' NBV=1.8'}${celsius===27?'':` TCV=${num(-breakdownSlope(c.value))}`}`:''})`)}`];
  },
  // XTB moves both gains with the temperature, and in the simulator the one of the other way round stays at 1.
  Q:(c,id,[col,base,emitter])=>[`${id} ${col} ${base} ${emitter} ${model('Q_'+(c.part||c.type+'_'+c.value),`${c.type.toUpperCase()}(BF=${c.value}${celsius===27?'':' BR='+num(1/gainAt(1,celsius))} XTB=1.5 IS=${c.saturationCurrent??1e-14} VAF=${c.earlyVoltage??100}${c.cje?' CJE='+c.cje:''}${c.cjc?' CJC='+c.cjc:''}${c.transitTime?' TF='+c.transitTime:''}${c.reverseTransitTime?' TR='+c.reverseTransitTime:''})`)}`],
  // The capacitances of the gate are for the whole transistor: in SPICE they are for each metre of its width.
  // SPICE puts the body diode in the transistor itself, and only knows its saturation current. One with more data, or at another
  // temperature than that of the TEMP=27 of its line, goes apart.
  M(c,id,[drain,gate,from],s){
   const {threshold,transconductance}=channelLaw(c,celsius),body=hasBody(c),apart=body&&(celsius!==27||c.bodyIdeality>0||c.bodyResistance>0||c.bodyTransit>0),is=c.bodySaturation>0?c.bodySaturation:BODY.saturation,p=c.type==='pmos';
   return [...(apart?[`${s.element('D','_BODY')} ${p?drain:from} ${p?from:drain} ${model('DB_'+(c.part||c.type+'_'+c.value),`D(IS=${num(is)} N=${c.bodyIdeality>0?c.bodyIdeality:BODY.ideality} RS=${c.bodyResistance>0?c.bodyResistance:BODY.resistance}${c.bodyTransit>0?' TT='+c.bodyTransit:''})`)}`]:[]),`${id} ${drain} ${gate} ${from} ${from} ${model('M_'+(c.part||c.type+'_'+c.value),`${c.type.toUpperCase()}(LEVEL=1 VTO=${num(c.type==='pmos'?-threshold:threshold)} KP=${num(transconductance)} LAMBDA=${c.lambda??.01}${c.cgs?' CGSO='+c.cgs:''}${c.cgd?' CGDO='+c.cgd:''}${!body||apart?' IS=0':c.bodySaturation>0?' IS='+num(c.bodySaturation):''})`)} W=1 L=1${celsius===27?'':' TEMP=27'}`];
  },
  J(c,id,[drain,gate,from]){const cut=c.type==='jfet'?c.value:-c.value;return [`${id} ${drain} ${gate} ${from} ${model('J_'+(c.part||c.type+'_'+c.value),`${c.type==='jfet'?'NJF':'PJF'}(VTO=${cut} BETA=${num((c.idss??.005)/(cut*cut))})`)}`];},
  E:(c,id,[cp,cn,p,n])=>[`${id} ${p} ${n} ${cp} ${cn} ${c.value}`],
  X(c,id,[plus,minus,out]){amplifiers=true;return [`${id} ${plus} ${minus} ${out} ${OPAMP} A=${c.value} RAIL=${c.rail||12} GBW=${c.gbw>0?c.gbw:1e12} SLEW=${c.slewRate>0?c.slewRate:1e15}`];},
  G:(c,id,[cp,cn,p,n])=>[`${id} ${p} ${n} ${cp} ${cn} ${c.value}`],
  H:(c,id,at,s)=>following(c,id,at,s),F:(c,id,at,s)=>following(c,id,at,s),
  B(c,id,[a,b,p,n]){const v=x=>x===n?'0':n==='0'?`V(${x})`:x==='0'?`(-V(${n}))`:`V(${x},${n})`;return [...(c.dcValue===undefined?[]:[`* ${id}: en continua vale ${c.dcValue} V, y eso no se exporta`]),`${id} ${p} ${n} V=${spiceFormula(c.expression,{v1:v(a),v2:v(b),t:'time'})}`];},
  S(c,id,[cp,cn,a,b]){const band=c.hysteresis??.2;return [`${id} ${a} ${b} ${cp} ${cn} ${model('S_'+c.value,`SW(VT=${c.value} VH=${num(band/2)} RON=${c.onResistance??.01} ROFF=${c.offResistance??1e7})`)}`];},
  K(c,id,at,s){
   const first=c.primaryInductance,ratios=c.type==='transformer'?[c.value]:[c.value,c.ratio2],out=[],coils=[];
   [1,...ratios].forEach((ratio,i)=>{const coil=s.element('L','_'+(i+1)),middle=s.node('_'+(i+1));coils.push(coil);out.push(`${coil} ${at[2*i]} ${middle} ${num(first/ratio**2)}${[c.primaryIc,c.secondaryIc,c.secondaryIc2][i]?` IC=${[c.primaryIc,c.secondaryIc,c.secondaryIc2][i]}`:''}`,`${s.element('R','_'+(i+1))} ${middle} ${at[2*i+1]} ${c.windingResistance}`);});
   // Two by two: not every program takes three coils in a line.
   coils.forEach((a,i)=>coils.slice(i+1).forEach((b,j)=>out.push(`${i||j?s.element('K','_'+(i+j+1)):id} ${a} ${b} ${c.coupling}`)));return out;
  },
 };
 const following=(c,id,[cp,cn,p,n],s)=>{const seen=s.element('V','_S');return [`${seen} ${cp} ${cn} 0`,`${id} ${p} ${n} ${seen} ${c.value}`];};
 function source(c,id,p,n,s,unit){
  const {text,formula,random}=writeSource(c,time);
  if(formula){const helper=s.element('B','');return [`* ${id}: ${waves[c.waveform]}, escrita como fórmula`,`${helper} ${p} ${n} ${unit}=${formula}`];}
  // Not every ngspice can repeat a current: then it is a voltage, followed by a source of current.
  if(unit==='I'&&/ r=\S+$/.test(text)){const seen=s.node('_S');return [`${s.element('V','_S')} ${seen} 0 ${text}`,`${s.element('G','')} ${p} ${n} ${seen} 0 1`];}
  return [...(random?[`* ${id}: el ruido va a ser otro, del mismo tipo`]:[]),`${id} ${p} ${n} ${text} AC 1`];
 }
 for(const c of project.components){
  const id=ids.get(c.id),at=top.cp[c.id].map(node),ref=c.ref.replace(/[^A-Za-z0-9_]/g,'');
  if(silent.includes(c.type))continue;if(!id){missing.push(c.ref);lines.push(`* NO EXPORTADO: ${ref} ${byType[c.type]?.name??c.name}, agregar modelo SPICE compatible`);continue;}
  if(id!==ref&&id!==letterOf.get(c.type)+ref)lines.push(`* ${id} = ${c.ref} (${c.id})`);lines.push(...said[letterOf.get(c.type)](c,id,at,spare.get(c.id)));
 }
 for(const {name,text}of written.values())lines.push(`.model ${name} ${text}`);
 if(amplifiers)lines.push(...opamp);
 if(celsius!==27)lines.push('.temp '+celsius);
 // What a capacitor keeps while the rest settles goes by the voltage of its nodes.
 if(sim.mode==='transient'&&sim.initialConditions==='op')for(const c of project.components)if(c.icHeld===1&&['capacitor','electrolytic'].includes(c.type)&&ids.get(c.id)){const [a,b]=top.cp[c.id].map(node);if(a==='0'||b==='0')lines.push(`.ic V(${b==='0'?a:b})=${b==='0'?c.ic||0:-(c.ic||0)}`);else if(Number.isFinite(c.icLevel))lines.push(`.ic V(${a})=${Number(((c.ic||0)+c.icLevel).toPrecision(15))} V(${b})=${c.icLevel}`);else lines.push(`* ${ids.get(c.id)}: arranca con ${c.ic||0} V entre dos nodos, y eso .ic no lo dice`);}
 if(sim.mode==='transient')lines.push(`.tran ${num(time/(sim.steps>1?sim.steps:400))} ${num(time)} 0 ${num(time/(sim.steps>1?sim.steps:400))}${sim.initialConditions==='op'?'':' uic'}`);else lines.push('.op');
 lines.push('.end');return lines.join('\n');
}
const waves={1:'onda cuadrada',2:'onda triangular',3:'diente de sierra',4:'barrido de frecuencia',5:'modulación AM',7:'modulación FM'};
/** The parts that a netlist leaves out, by their names. */
export const leftOut=project=>project.components.filter(c=>!silent.includes(c.type)&&!letterOf.has(c.type)).map(c=>c.ref);
