// SPICE netlist import. A netlist has no geometry: the drawing is made here, as for a circuit made of words. What has no
// equivalent is told by its name, instead of being left out in silence or brought in as something else.
import {makeComponent} from './catalog.mjs';
import {drawParts} from './autodraw.mjs';
import {terminalNames} from './terminals.mjs';
import {compileExpression} from './expression.mjs';
import {partsFor} from './parts.mjs';
import {realParts} from './part-data.mjs';
import {setFields} from './circuit-builder.mjs';
import {readDeck,isNumber,plainFormula} from './spice-deck.mjs';
import {readSource,sourceParts,timesWave} from './spice-waves.mjs';
import {OPAMP} from './spice-export.mjs';
import {variableName,valueOf,MOST_VARIABLES} from './variables.mjs';
import {BOLTZMANN_OVER_CHARGE,channelAt,gainAt,junctionAt,saturationAt,thermalVoltage} from './semiconductors.mjs';
export {spiceNumber} from './spice-deck.mjs';

// What each model gives to a part, and what it says that has an effect and is not calculated here.
const DIODE={is:'saturationCurrent',n:'ideality',rs:'seriesResistance',cjo:'junctionCapacitance',cj0:'junctionCapacitance',cj:'junctionCapacitance',tt:'transitTime'};
const BIPOLAR={bf:'value',is:'saturationCurrent',vaf:'earlyVoltage',va:'earlyVoltage',cje:'cje',cjc:'cjc',tf:'transitTime',tr:'reverseTransitTime'};
const ASIDE={D:['ikf','isr','nbv'],Q:['rb','rc','re','ikf','ise','nf','nr','isc','ikr','itf'],M:['rd','rs','rg','gamma','theta','cbd','cbs','tox','vmax','rds','cjo'],J:['rd','rs','cgs','cgd','lambda','b']};
const NAMED={D:['diode','schottky','zener'],Q:['npn','pnp','darlington'],M:['nmos','pmos'],J:['jfet','pjfet']};
// How SPICE takes the threshold and the transconductance of a MOSFET from the temperature of its data to its own.
const gapAt=k=>1.16-7.02e-4*k*k/(k+1108),bendAt=k=>gapAt(k)-1.1150877*k/300.15-3*BOLTZMANN_OVER_CHARGE*k*Math.log(k/300.15);
function channelOf({vto,kp,phi=.6,power},sign,degrees,from){
 if(degrees===from)return {vto,kp};const k=degrees+273.15,k0=from+273.15,surface=(phi-bendAt(k0))*k/k0+bendAt(k);return {vto:power?vto:vto+.5*(gapAt(k0)-gapAt(k))+sign*.5*(surface-phi),kp:kp*(k/k0)**-1.5};
}
const LABEL=/^[\p{L}\p{N}_+\-.]{1,24}$/u,REF=/^[A-Za-z][A-Za-z0-9_]{0,24}$/;

export function importNetlist(text,name='Netlist importada'){
 const deck=readDeck(text,{whole:[OPAMP]}),{elements,commands}=deck,skipped=[...deck.skipped],notes=[...deck.notes],note=said=>{if(!notes.includes(said))notes.push(said);},items=[],taken=[],made=new Map();
 const {simulation,end}=timesOf(commands,deck,note);

 // ---- names: what is right as it is stays, and the rest makes room for it ----
 const reserved=new Set(elements.map(e=>e.ref).filter(ref=>REF.test(ref)).map(ref=>ref.toLowerCase())),used=new Set();
 const unique=(base,most,busy)=>{let said=base.slice(0,most);for(let n=2;busy(said);n++){const tail='_'+n;said=base.slice(0,most-tail.length)+tail;}return said;};
 const refOf=wanted=>{const base=wanted.replace(/[^A-Za-z0-9_]/g,'_').replace(/^[^A-Za-z]+/,'')||'P',ref=unique(base,25,said=>used.has(said.toLowerCase())||said!==wanted&&reserved.has(said.toLowerCase()));used.add(ref.toLowerCase());return ref;};
 let inner=0;const between=ref=>{const key='\u0000'+inner++;made.set(key,ref+'_'+'x');return key;};
 const add=(ref,type,keys,fields={})=>{const c={...makeComponent(type,0,0,taken),ref:refOf(ref),...fields};taken.push(c);const item={c,keys};items.push(item);return item;};

 // ---- parts ----
 const ends=(e,count)=>{if(e.plain.length<count)throw Error('le faltan terminales.');return e.plain.slice(0,count).map(e.net);};
 const times=e=>{const m=e.pairs.has('m')?e.number(e.pairs.get('m')):1;if(!(m>0))throw Error('su multiplicador M tiene que ser mayor que cero.');return m;},scale=e=>e.pairs.has('scale')?e.number(e.pairs.get('scale')):1;
 const sized=(e,...keys)=>{
  const options={value:true,atto:e.kind==='C'},given=keys.map(k=>e.pairs.get(k)).find(v=>v!==undefined);if(given!==undefined)return e.number(given,options);
  let failed=null;for(const word of e.plain.slice(2))try{return e.number(word,options);}catch(error){if(/^[{'"]/.test(word)||!failed)failed=error;}
  throw failed||Error('no trae su valor.');
 };
 const extra=(e,key)=>e.pairs.has(key)?e.number(e.pairs.get(key)):0;
 // The whole circuit is at one temperature here. An element with its own keeps the data that it has at that one.
 const celsius=simulation.temperature??27,options=commands.filter(c=>/^options?$|^opt$/.test(c.name)).flatMap(c=>c.words),nominal=params=>params?.tnom??(asked=>asked===undefined?27:deck.number(asked))(options.findLast(w=>w.key==='tnom')?.value),ownHeat=e=>e.pairs.has('temp')?e.number(e.pairs.get('temp')):e.pairs.has('dtemp')?celsius+e.number(e.pairs.get('dtemp')):celsius,apart=e=>{if(Math.abs(ownHeat(e)-celsius)>.5)note(`${e.ref}: tiene una temperatura propia de ${Number(ownHeat(e).toPrecision(6))} °C, y acá todo el circuito está a la misma.`);};
 /** The coefficients of a part, in its line or in its model, and the temperature at which its value is the one that it says. */
 const slopesOf=(e,kinds)=>{
  // What its line says goes before what its model does, TC as well as TC1.
  const model=e.plain.slice(2).map(w=>e.model(w)).find(m=>m&&kinds.test(m.kind))?.params||{},own=key=>e.pairs.has(key)?e.number(e.pairs.get(key)):undefined;
  // TC=a b gives both at once.
  const at=e.words.findIndex(w=>w.key==='tc'),beside=at<0?undefined:e.words[at+1];return {first:own('tc1')??own('tc')??model.tc1??model.tc??0,second:own('tc2')??(typeof beside==='string'&&isNumber(beside)?e.number(beside):undefined)??model.tc2??0,from:nominal(model)};
 };
 /** A resistor here has its value at 27 °C and changes in a straight line: the one that goes through what the netlist says. */
 const resistorOf=(e,value)=>{
  const {first,second,from}=slopesOf(e,/^(R|RES)$/),at=degrees=>value*(1+first*(degrees-from)),alone=e.pairs.has('temp'),here=at(alone?ownHeat(e):27+ownHeat(e)-celsius),ppm=alone?0:Number((first*value/here*1e6).toPrecision(12));
  if(second)note(`${e.ref}: su coeficiente de temperatura TC2 acá no se calcula.`);if(!(here>0)||Math.abs(ppm)>1e5)throw Error('su coeficiente de temperatura es demasiado grande.');return {value:Math.max(1e-6,first?Number(here.toPrecision(15)):value),...(ppm?{temperatureCoefficient:ppm}:{})};
 };
 /** Capacitors and coils do not change with the temperature here: they have the value of the one that the circuit is at. */
 const settled=(e,value,kinds)=>{const {first,second,from}=slopesOf(e,kinds),d=ownHeat(e)-from,part=1+first*d+second*d*d;if(part===1)return value;note(`${e.ref}: tiene el valor que le corresponde a ${Number(ownHeat(e).toPrecision(6))} °C, y acá no cambia con la temperatura.`);return Number((value*part).toPrecision(15));};
 /** The model of a semiconductor and the nodes before it: SPICE also takes a substrate, a body or an area. */
 const modelled=(e,least)=>{for(let i=least;i<e.plain.length;i++){const model=e.model(e.plain[i]);if(model)return {model,area:e.pairs.has('area')?e.number(e.pairs.get('area')):isNumber(e.plain[i+1])?e.number(e.plain[i+1]):1};}return {model:null,wanted:e.plain[Math.min(e.plain.length-1,least+(e.kind==='M'&&e.plain.length>4?1:0))],area:1};};
 const known=(e,wanted)=>{for(const type of NAMED[e.kind]){const part=[...partsFor(type),...(realParts[type]||[])].find(p=>p.part.toLowerCase()===String(wanted).toLowerCase());if(part)return {type,part:part.part};}return null;};
 function semiconductor(e,count,build){
  const keys=ends(e,count),{model,wanted,area}=modelled(e,count);
  if(!model){
   const own=known(e,wanted);if(own){const item=add(e.ref,own.type,keys);Object.assign(item.c,setFields(item.c,{part:own.part}));return;}
   throw Error(`falta su modelo${wanted===undefined?'':` ${wanted}: agregá su línea .model`}.`);
  }
  const {type,fields}=build(model.params,model.kind,area*times(e));add(e.ref,type,keys,fields);
  const aside=ASIDE[e.kind].filter(key=>model.params[key]!==undefined&&model.params[key]!==0&&!(['nf','nr'].includes(key)&&model.params[key]===1||key==='nbv'&&Math.abs(model.params.nbv-1.8)<1e-9));if(aside.length)note(`El modelo ${model.name} también trae ${aside.map(k=>k.toUpperCase()).join(', ')}, que acá no se calcula.`);
 }
 const tidy=v=>Number(v.toPrecision(12));
 /** Some data change here with the temperature in another way: they are left so that they are right at the one of the netlist. */
 const fitted=(e,own,moved)=>{if(Math.abs(moved/own-1)>1e-4)note(`${e.ref}: sus datos quedaron para los ${Number(celsius.toPrecision(6))} °C que pide la netlist. A otra temperatura van a cambiar como los de acá.`);return moved;};
 /** The saturation current that a junction has at 27 °C, from the one of its data at their own temperature. */
 const cold=(is,params,ideality)=>{const from=nominal(params);return Math.abs(from-27)<.01?is:Number((is/saturationAt(1,from,ideality)).toPrecision(12));};
 /** The voltage of a zener is that of its terminals at 10 mA. SPICE gives that of the junction, at the current that it says. */
 const zenerOf=({bv,ibv,rs},many)=>{
  const series=rs>0?rs/many:.5,nvt=1.8*thermalVoltage();let value=bv;if(ibv>0)for(let i=0;i<60;i++){const {reference}=junctionAt(value,series);value=Math.max(bv*.5,bv-nvt*Math.log(ibv*many/reference)+reference*series);}
  return {value:Number(value.toPrecision(6)),...(rs>0&&series!==.5?{ratings:{onResistance:series}}:{})};
 };
 /** SPICE moves the gain of a transistor with its XTB, which is zero if it is not given. */
 const gainOf=(e,{bf=100,xtb=0,...params})=>celsius===27&&nominal(params)===27?bf:fitted(e,bf,tidy(bf*((celsius+273.15)/(nominal(params)+273.15))**xtb/gainAt(1,celsius)));
 const taking=(map,params,many)=>{const out={};for(const [key,field]of Object.entries(map))if(params[key]>0&&Number.isFinite(params[key]))out[field]=params[key]*(['saturationCurrent','junctionCapacitance','cje','cjc'].includes(field)?many:field==='seriesResistance'?1/many:1);return out;};

 // ---- sources by formula, and those that follow a current ----
 const formulaSource=(ref,formula,[p,n],{current=false,inputs=[],dcValue}={})=>{
  if(formula.length>300)throw Error('su fórmula es demasiado larga.');compileExpression(formula,['v1','v2','t']);const straight=!current&&(n==='0'||!inputs.length),out=straight?p:between(ref),low=straight?n:'0',fields={expression:formula,...(dcValue===undefined?{}:{dcValue})};
  const item=add(straight?ref:ref+'_F','bsource',[inputs[0]??low,inputs[1]??low,out,low],fields);if(!straight)add(ref,current?'vccs':'vcvs',[out,'0',p,n],{value:1});return {item,at:straight?2:null};
 };
 const voltages=new Map(),meters=new Set();
 /** The two ends of a branch that carries the current of a source, to measure it there. `claim` says who is there now. */
 function sense(e,wanted){
  const at=voltages.get(e.same(wanted));if(!at)throw Error(`no está la fuente ${wanted}, por la que mide la corriente.`);if(at.at===null)throw Error(`no se puede medir la corriente de ${wanted}.`);
  if(meters.has(at.item)){meters.delete(at.item);items.splice(items.indexOf(at.item),1);taken.splice(taken.indexOf(at.item.c),1);used.delete(at.item.c.ref.toLowerCase());return {ends:at.item.keys,claim:item=>voltages.set(e.same(wanted),{item,at:1})};}
  const key=at.item.keys[at.at],middle=between(at.item.c.ref);at.item.keys[at.at]=middle;return {ends:at.at===1&&/^cc/.test(at.item.c.type)?[middle,key]:[key,middle],claim(){}};
 }
 const following=(e,type,wanted,out,value,ref=e.ref)=>{const {ends:control,claim}=sense(e,wanted),item=add(ref,type,[...control,...out],{value});claim(item);return item;};
 /** V(a), V(a,b) and I(Vx) in a formula become v1 and v2. */
 function behaviour(e,given){
  let formula=given.trim().replace(/^\{(.*)\}$|^'(.*)'$/s,(_,a,b)=>a??b);const nodes=[],signal=key=>{if(key==='0')return '0';let i=nodes.indexOf(key);if(i<0)i=nodes.push(key)-1;return '__s'+(i+1);},currents=new Map();
  formula=formula.replace(/\bi\s*\(\s*([^\s(),]+)\s*\)/gi,(_,wanted)=>{const low=wanted.toLowerCase();if(!currents.has(low)){const out=between(e.ref);following(e,'ccvs',wanted,[out,'0'],1,e.ref+'_I');currents.set(low,out);}return signal(currents.get(low));});
  formula=formula.replace(/\bv\s*\(\s*([^\s(),]+)\s*(?:,\s*([^\s(),]+)\s*)?\)/gi,(_,a,b)=>b===undefined?signal(e.net(a)):`(${signal(e.net(a))}-${signal(e.net(b))})`);
  if(nodes.length>2)throw Error('su fórmula usa más de dos tensiones.');
  const {formula:plain,names,known:has,param}=e.formula(formula);let out=plain.replace(/(?<![&|])([&|])(?![&|])/g,'$1$1').replace(/<>/g,'!=');
  // The voltages have a name of their own until the end: a parameter may be called v1, as well as t. Here e is always the number.
  for(const word of names)if(!['__s1','__s2','time','pi','e'].includes(word)){if(!has(word))throw Error(`no se entiende «${word}» en su fórmula.`);out=out.replace(new RegExp(`(?<![\\w.])${word}(?!\\w|\\s*\\()`,'g'),`(${param(word)})`);}
  out=out.replace(/\btime\b/g,'t').replace(/__s([12])/g,'v$1');
  // A source that changes with the temperature has here what it is worth at the one of the circuit.
  const {first,second,from}=slopesOf(e,/^$/);if(first||second){const d=ownHeat(e)-from,part=1+first*d+second*d*d;note(`${e.ref}: tiene el valor que le corresponde a ${Number(ownHeat(e).toPrecision(6))} °C, y acá no cambia con la temperatura.`);if(part!==1)out=`(${out})*${Number(part.toPrecision(15))}`;}
  return {formula:out,inputs:nodes};
 }
 const byFormula=(e,given,current)=>{const out=ends(e,2),{formula:plain,inputs}=behaviour(e,given),many=current?times(e):1,formula=many===1?plain:`(${plain})*${many}`;voltages.set(e.key,formulaSource(e.ref,formula,out,{current,inputs}));};
 /** The linear sources of several controls are as many sources: currents side by side, voltages one after the other. */
 function several(e,controls,out,build,current){
  const at=e.plain.findIndex(w=>/^poly$/i.test(w)),count=at<0?1:e.number(e.plain[at+1]),words=e.plain.slice(at<0?2:at+2),each=controls,rest=words.slice(each*count);let factors=rest.map(w=>e.number(w));
  if(at<0){if(factors.length<1)throw Error('le falta su ganancia.');factors=[0,factors[0]];}else if(factors.length===1&&count===1)factors=[0,factors[0]];
  if(factors.slice(count+1).some(Boolean))throw Error('su polinomio no es lineal.');if(current)factors=factors.map(f=>f*times(e));
  const [p,n]=out,used_=[];for(let i=0;i<count;i++)if(factors[i+1])used_.push({words:words.slice(each*i,each*i+each),factor:factors[i+1]});const steps=used_.length+(factors[0]?1:0);if(!steps)throw Error('su ganancia es cero.');
  let from=p;for(let i=0;i<steps;i++){const to=current||i===steps-1?n:between(e.ref),ref=i?`${e.ref}_${i+1}`:e.ref,ends_=current?[p,n]:[from,to];if(i<used_.length)build(used_[i],ends_,ref);else add(ref,current?'current':'dc',ends_,{value:factors[0]});from=to;}
 }
 const switched=(e,model,control,out)=>{const {params,kind}=model,both=params.von!==undefined&&params.voff!==undefined,middle=both?(params.von+params.voff)/2:params.vt??params.it??0,half=both?(params.von-params.voff)/2:params.vh??params.ih??0;if(both&&half<0)throw Error('se cierra al bajar la tensión, y eso no se puede importar.');if(!/^(V?SW|I?CSW|ISWITCH)/.test(kind))throw Error(`su modelo ${model.name} no es de un interruptor.`);add(e.ref,'vswitch',[...control,...out],{value:middle,hysteresis:2*Math.abs(half),onResistance:Math.max(1e-6,params.ron??1),offResistance:Math.min(1e12,params.roff??1e12)});};

 /** The diode between the body and the drain of a MOSFET. With the body on another net it does not join the source to the drain, and
  * without a saturation current it is not there. */
 const bodyOf=(e,p,power,many)=>{
  const at=e.plain.findIndex((w,i)=>i>=3&&e.model(w)),away=at>3&&e.net(e.plain[3])!==e.net(e.plain[2]);if(away||p.is===0)return {bodyDiode:1};
  const n=power&&p.n>0?p.n:1,is=cold(p.is??1e-14,p,n)*many;return {...(Math.abs(is/1e-14-1)>1e-9?{bodySaturation:tidy(is)}:{}),...(n!==1?{bodyIdeality:n}:{}),...(power&&p.rb>0?{bodyResistance:tidy(p.rb/many)}:{}),...(power&&p.tt>0?{bodyTransit:p.tt}:{})};
 };

 const readers={
  R(e){const value=sized(e,'r','resistance')*scale(e)/times(e);if(value===0){add(e.ref,'resistor',ends(e,2),{value:1e-6});return;}if(value<0)throw Error('una resistencia negativa no se puede importar.');apart(e);add(e.ref,'resistor',ends(e,2),resistorOf(e,value));},
  C(e){const value=settled(e,sized(e,'c','capacitance')*scale(e)*times(e),/^(C|CAP)$/);if(!(value>0))throw Error('su capacidad es cero.');const esr=extra(e,'rser'),ic=extra(e,'ic');add(e.ref,'capacitor',ends(e,2),{value,...(ic?{ic}:{}),...(esr>0?{esr}:{})}).charged=e.pairs.has('ic');},
  L(e){const value=settled(e,sized(e,'l','inductance')*scale(e)/times(e),/^(L|IND)$/);if(!(value>0))throw Error('su inductancia es cero.');const series=extra(e,'rser'),ic=extra(e,'ic'),[a,b]=ends(e,2),coupled=elements.some(o=>o.kind==='K'&&o.plain.some(n=>o.same(n)===e.key)),apart=series>0&&coupled,middle=apart?between(e.ref):b;made.set('coil:'+e.key,add(e.ref,'inductor',[a,middle],{value,...(ic?{ic}:{}),...(series>0&&!coupled?{windingResistance:series}:{})}));if(apart)add(e.ref+'_R','resistor',[middle,b],{value:series});},
  V(e){
   const out=ends(e,2),{random,cut,once,formula,...fields}=sourceParts(readSource(e.words.slice(2),e.number,end),false);if(random)note(`${e.ref}: su ruido es del mismo tipo, con otra secuencia.`);if(once)note(`${e.ref}: pide repetirse desde donde su señal termina, y no hay nada que repetir: va una sola vez.`);if(cut)note(`${e.ref}: su señal quedó escrita solo hasta los ${Number(end.toPrecision(6))} s que dura el análisis.`);
   if(formula)return void voltages.set(e.key,formulaSource(e.ref,formula,out,fields));
   // A source of zero volts is how SPICE measures a current.
   const meter=fields.type==='dc'&&fields.value===0,{type,...rest}=meter?{type:'ammeter'}:fields,item=add(e.ref,type,out,rest);if(meter)meters.add(item);voltages.set(e.key,{item,at:0});
  },
  I(e){const out=ends(e,2),{random,cut,once,formula,type,...fields}=sourceParts(timesWave(readSource(e.words.slice(2).filter(w=>w.key!=='m'),e.number,end),times(e)),true);if(random)note(`${e.ref}: su ruido es del mismo tipo, con otra secuencia.`);if(once)note(`${e.ref}: pide repetirse desde donde su señal termina, y no hay nada que repetir: va una sola vez.`);if(cut)note(`${e.ref}: su señal quedó escrita solo hasta los ${Number(end.toPrecision(6))} s que dura el análisis.`);if(formula)formulaSource(e.ref,formula,out,{current:true,...fields});else add(e.ref,type,out,fields);},
  D(e){semiconductor(e,2,(p,kind,many)=>{if(kind!=='D')throw Error('su modelo no es de un diodo.');if(p.is===undefined&&(p.ron!==undefined||p.vfwd!==undefined))throw Error('los diodos ideales de LTspice no se pueden importar.');apart(e);const {is=1e-14,n=1}=p,fields=taking(DIODE,{n,...p,is:cold(is,p,n)},many);return p.bv>0?{type:'zener',fields:{...fields,...zenerOf(p,many)}}:{type:'diode',fields};});},
  Q(e){semiconductor(e,3,(p,kind,many)=>{if(!/^(NPN|PNP|LPNP)$/.test(kind))throw Error('su modelo no es de un transistor bipolar.');apart(e);return {type:kind==='NPN'?'npn':'pnp',fields:{earlyVoltage:1e9,...taking(BIPOLAR,{...p,bf:gainOf(e,p),is:cold(p.is??1e-16,p,1)},many)}};});},
  M(e){
   const least=3;semiconductor(e,least,(p,kind,many)=>{
    const power=kind==='VDMOS';if(!power&&!/^[NP]MOS$/.test(kind))throw Error('su modelo no es de un MOSFET.');if(p.level>3)throw Error(`su modelo es de nivel ${p.level} y acá se calcula el de Shichman-Hodges.`);
    const channel=power?p.pchan?'pmos':'nmos':kind.toLowerCase(),size=key=>e.pairs.has(key)?e.number(e.pairs.get(key)):p[key]||1e-4,w=power?1:size('w'),l=power?1:size('l'),cgs=power?p.cgs:p.cgso*w,cgd=power?p.cgdmax??p.cgdmin:p.cgdo*w;
    // One at the temperature of its data does not change with that of the circuit: what it has is what it has to have there.
    const from=nominal(p),here=ownHeat(e),still=Math.abs(here-from)<.5,moved=channelAt({threshold:1,transconductance:1},celsius),given={vto:p.vto??p.vt0??0,kp:p.kp??(power?1:2e-5)},want=channelOf({...given,phi:p.phi,power},channel==='nmos'?1:-1,still?from:here,from);if(!still){apart(e);if(given.vto)fitted(e,given.vto,want.vto/moved.threshold);}
    return {type:channel,fields:{value:tidy(want.vto/moved.threshold),transconductance:tidy(want.kp*w/l*many/moved.transconductance),lambda:p.lambda??0,...(cgs>0?{cgs:cgs*many}:{}),...(cgd>0?{cgd:cgd*many}:{}),...bodyOf(e,p,power,many)}};
   });
  },
  J(e){semiconductor(e,3,(p,kind,many)=>{if(!/^[NP]JF$/.test(kind))throw Error('su modelo no es de un JFET.');const cut=p.vto??p.vt0??-2;if(!cut)throw Error('su tensión de corte es cero.');apart(e);return {type:kind==='NJF'?'jfet':'pjfet',fields:{value:kind==='NJF'?cut:-cut,idss:(p.beta??1e-4)*cut*cut*many}};});},
  E(e){const given=e.pairs.get('value')??e.pairs.get('vol')??e.plain[e.plain.findIndex(w=>/^value$/i.test(w))+1||-1];if(given!==undefined)return byFormula(e,given,false);if([...e.pairs.keys()].some(k=>['table','laplace','freq'].includes(k))||e.plain.some(w=>/^(table|laplace|freq)$/i.test(w)))throw Error('las tablas y las transferencias no se pueden importar.');const out=ends(e,2);several(e,2,out,({words,factor},[p,n],ref)=>add(ref,'vcvs',[...words.map(e.net),p,n],{value:factor}),false);},
  G(e){const given=e.pairs.get('value')??e.pairs.get('cur')??e.plain[e.plain.findIndex(w=>/^value$/i.test(w))+1||-1];if(given!==undefined)return byFormula(e,given,true);if([...e.pairs.keys()].some(k=>['table','laplace','freq'].includes(k))||e.plain.some(w=>/^(table|laplace|freq)$/i.test(w)))throw Error('las tablas y las transferencias no se pueden importar.');const out=ends(e,2);several(e,2,out,({words,factor},[p,n],ref)=>add(ref,'vccs',[...words.map(e.net),p,n],{value:factor}),true);},
  X(e){const keys=ends(e,3),{a:value=1e5,rail=12,gbw=1e6,slew=1e15}=Object.fromEntries([...e.pairs].map(([k,v])=>[k,e.number(v)]));add(e.ref,'opamp',keys,{value,rail,gbw:gbw>=1e12?0:gbw,...(slew<1e15?{slewRate:slew}:{})});},
  S(e){const keys=ends(e,4),{model}=modelled(e,4);if(!model)throw Error(`falta su modelo ${e.plain[4]??''}: agregá su línea .model.`);switched(e,model,keys.slice(2),keys.slice(0,2));},
 };
 // These need the voltage sources, or the coils, to be there already.
 const joined=new Set();
 const later={
  F(e){several(e,1,ends(e,2),({words,factor},out,ref)=>following(e,'cccs',words[0],out,factor,ref),true);},
  H(e){several(e,1,ends(e,2),({words,factor},out,ref)=>following(e,'ccvs',words[0],out,factor,ref),false);},
  W(e){const out=ends(e,2),{model}=modelled(e,3);if(!model)throw Error('falta su modelo: agregá su línea .model.');const seen=between(e.ref);following(e,'ccvs',e.plain[2],[seen,'0'],1,e.ref+'_I');switched(e,model,[seen,'0'],out);},
  B(e){const found=/(?:^|\s)([vi])\s*=\s*(.+?)(?:\s+(?:tc1|tc2|temp|dtemp|m|ic|tripdv|tripdt|rser|rpar|cpar)\s*=.*)?$/i.exec(e.line.replace(/^\S+\s+\S+\s+\S+/,''));if(!found||/\blaplace\s*=/i.test(e.line))throw Error('no se entiende su fórmula.');byFormula(e,found[2],found[1].toLowerCase()==='i');},
  K(e){
   if(joined.has(e))return;let names=e.plain.slice(0,-1).map(e.same);const k=e.number(e.plain.at(-1));
   // Three coils can also come two by two, in three lines with the same coupling.
   const others=elements.filter(o=>o.kind==='K'&&o!==e&&o.plain.length===3&&o.plain.slice(0,2).some(n=>names.includes(o.same(n))));if(others.length){const all=[...new Set([...names,...others.flatMap(o=>o.plain.slice(0,2).map(o.same))])];if(names.length!==2||all.length!==3||others.length!==2||others.some(o=>o.number(o.plain[2])!==k))throw Error('solo se pueden acoplar dos o tres bobinas, con el mismo acoplamiento entre todas.');names=all;for(const o of others)joined.add(o);}
   const coils=names.map(n=>made.get('coil:'+n));if(coils.length<2||coils.some(c=>!c))throw Error('no están todas las bobinas que acopla.');if(coils.length>3)throw Error('acopla más de tres bobinas.');if(!(k>0))throw Error('su acoplamiento tiene que ser mayor que cero.');
   const [one,...rest]=coils,first=one.c.value,most=coils.length===3?.99999:.999999;for(const c of coils){items.splice(items.indexOf(c),1);taken.splice(taken.indexOf(c.c),1);made.forEach((v,key)=>{if(v===c)made.delete(key);});}
   add(e.ref,coils.length===3?'transformer2':'transformer',coils.flatMap(c=>c.keys),{value:Math.sqrt(first/rest[0].c.value),...(rest[1]?{ratio2:Math.sqrt(first/rest[1].c.value)}:{}),primaryInductance:first,coupling:Math.min(most,k),windingResistance:1e-6,...Object.fromEntries(['primaryIc','secondaryIc','secondaryIc2'].flatMap((key,i)=>coils[i]?.c.ic?[[key,coils[i].c.ic]]:[]))});
   if(k>most)note(`${e.ref}: su acoplamiento de ${k} quedó en ${most}.`);
  },
 };
 /** What measures a current moves the source that it measures: if it fails half way, everything goes back to its place. */
 const saved=()=>{const lists=[items,taken].map(l=>[l,[...l]]),maps=[used,voltages,meters,made].map(m=>[m,[...m]]),ends=items.map(i=>[i,[...i.keys]]);return ()=>{for(const [list,was]of lists)list.splice(0,Infinity,...was);for(const [map,was]of maps){map.clear();for(const v of was)map instanceof Map?map.set(...v):map.add(v);}for(const [item,keys]of ends)item.keys=keys;};};
 for(const group of [readers,later])for(const e of elements){
  const read=group[e.kind];if(!read){if(group===readers&&!later[e.kind]){skipped.push(e.ref);note(`${e.ref}: no hay un equivalente para los elementos ${e.kind} de SPICE.`);}continue;}
  const count=items.length,undo=group===later?saved():()=>{items.length=Math.min(items.length,count);};try{read(e);}catch(error){undo();skipped.push(e.ref);note(`${e.ref}: ${error.message}`);}
 }
 if(!items.length)throw Error(!elements.length&&deck.library?.length?`La netlist solo define ${deck.library.slice(0,4).join(', ')}. Agregá una línea que lo use, como «X1 … ${deck.library[0]}».`:'No se encontraron componentes compatibles en la netlist.'+(notes.length?' '+notes[0]:''));

 // ---- nets: SPICE does not tell IN from in, and takes characters that a label does not. A name written in the netlist goes
 // before one that was made for the inside of a subcircuit ----
 const labels=new Map([['0','GND']]),busy=new Set(['gnd','tierra','masa']),keys=[...new Set(items.flatMap(i=>i.keys))].filter(key=>key!=='0'),said=key=>made.get(key)??deck.netText(key);
 for(const exact of [true,false])for(const key of exact?[...keys].sort((a,b)=>deck.inside(a)-deck.inside(b)):keys){const name_=said(key);if(labels.has(key)||exact!==(LABEL.test(name_)&&!busy.has(name_.toLowerCase())&&!made.has(key)))continue;const label=exact?name_:unique(name_.replace(/[^\p{L}\p{N}_+\-.]/gu,'_')||'N',24,s=>busy.has(s.toLowerCase()));labels.set(key,label);busy.add(label.toLowerCase());}
 for(const item of items)item.nets=item.keys.map(key=>labels.get(key));
 initial(deck.starts,items,note,simulation.initialConditions==='zero');

 const drawn=drawParts(items,{terminalName:(c,i)=>terminalNames(c)[i]}),components=[...items.map(i=>i.c),...drawn.components];
 if(!components.some(c=>c.type==='ground')){const c=makeComponent('ground',-100,100,components);components.push(c);}
 const project={version:1,id:crypto.randomUUID(),name,description:'Importado de una netlist SPICE.',components,wires:drawn.wires.map(({points})=>({id:crypto.randomUUID(),points})),simulation};
 const variables=variablesFrom(text,deck,items);if(variables.length)project.variables=variables;
 return {project,skipped,notes,labels:drawn.components.filter(c=>c.type==='netlabel').length};
}
const VALUED={R:['resistor',['r','resistance']],C:['capacitor',['c','capacitance']],L:['inductor',['l','inductance']],V:['dc',['dc']],I:['current',['dc']]};
/** The .param of the netlist as variables of the project, and the parts that took their value from them following them. What
 * would not be worth the same here, as in a part with a multiplier, keeps its number. */
function variablesFrom(text,deck,items){
 const list=[],values={},shown=new Map(),near=(a,b)=>Math.abs(a-b)<=1e-9*Math.max(Math.abs(a),Math.abs(b)),named=formula=>formula.replace(/(?<![\w.])[a-z_]\w*/g,word=>shown.get(word)??word);
 for(const {name}of deck.params){const written=new RegExp(`\\b(${name})\\s*=`,'i').exec(text)?.[1]??name;try{shown.set(name,variableName(written,[...shown.values()]));}catch{}}
 // They may be in any order: each one is written with the others when that gives the same number.
 for(const {name,worth}of deck.params)if(shown.has(name))try{values[shown.get(name)]=worth();}catch{shown.delete(name);}
 for(const {name,said}of deck.params){
  if(!shown.has(name)||list.length>=MOST_VARIABLES)continue;const own=shown.get(name),value=values[own],bare=said.trim().replace(/^[{'"](.*)[}'"]$/s,'$1');
  const formula=[bare,named(plainFormula(said))].find(t=>{try{return t.length<=300&&near(valueOf(t,values),value);}catch{return false;}});list.push({name:own,text:formula??String(value)});
 }
 const known=new Set(list.map(v=>v.name));if(!known.size)return [];
 for(const e of deck.elements){
  const [type,keys]=VALUED[e.kind]||[],c=type&&e.key===e.ref.toLowerCase()&&items.find(i=>i.c.ref===e.ref&&i.c.type===type)?.c;if(!c)continue;
  for(const word of [...keys.map(k=>e.pairs.get(k)),...e.plain.slice(2)]){
   if(word===undefined||!/^[{'"]/.test(word)&&!shown.has(word.toLowerCase()))continue;const formula=named(plainFormula(word));if(![...formula.matchAll(/[A-Za-z_]\w*/g)].some(m=>known.has(m[0])))continue;
   try{if(near(valueOf(formula,values),c.value)){c.formulas={value:formula};c.value=valueOf(formula,values);break;}}catch{}
  }
 }
 return list;
}
/** The analysis that the netlist asks for is the one that the circuit opens with. */
export function timesOf(commands,deck,note){
 const simulation={mode:'dc',duration:.02,steps:400,speed:'auto'},tran=commands.find(c=>c.name==='tran'),plain=(tran?.words||[]).filter(w=>typeof w==='string'),numbers=[];
 for(const w of plain)try{numbers.push(deck.number(w));}catch{break;}
 // With a single time, it is how long it lasts.
 const duration=numbers.length>1?numbers[1]:numbers[0],step=numbers.length>1?numbers[0]:0;let end=.02;
 if(duration>0){
  if(numbers.length>2&&numbers[2]>0)note(`La netlist guarda desde los ${Number(numbers[2].toPrecision(6))} s (TSTART), y acá la captura empieza en 0 s: también muestra lo de antes.`);
  const initialConditions=plain.some(w=>/^uic$/i.test(w))?'zero':'op';end=duration;if(duration<=10)Object.assign(simulation,{mode:'transient',duration,initialConditions,...(step>0?{steps:Math.max(400,Math.min(2000,Math.round(duration/step)))}:{})});
  else{Object.assign(simulation,{mode:'transient',duration:10,initialConditions});note(`La netlist pide ${duration} s y una captura llega a 10 s.`);}
 }
 const given=commands.find(c=>c.name==='temp')?.words||[],asked=given[0]??commands.filter(c=>/^options?$|^opt$/.test(c.name)).flatMap(c=>c.words).find(w=>w.key==='temp')?.value;
 if(asked!==undefined)try{
  const wanted=deck.number(asked),temperature=Math.min(175,Math.max(-55,wanted));simulation.temperature=temperature;if(temperature!==wanted)note(`La netlist pide una temperatura de ${wanted} °C y acá va de −55 a 175 °C: queda en ${temperature} °C.`);
  if(given.length>1)note(`La netlist pide varias temperaturas: queda la primera, ${temperature} °C.`);
 }catch{}
 return {simulation,end};
}
/** .ic V(node)=value: what the capacitors have between those nodes when it starts. With UIC the circuit starts from there, and a
 * capacitor with its own IC keeps it; without it the rest settles around them first, and only then they are let go. */
function initial(starts,items,note,uic){
 const asked=starts.filter(({key})=>key!=='0'),given=new Map([['0',0],...asked.map(({key,volts})=>[key,volts])]);
 const done=new Set();for(const {c,keys,charged}of asked.length?items:[]){
  if(c.type!=='capacitor')continue;const [p,n]=keys,known=keys.slice(0,2).filter(key=>key!=='0'&&given.has(key));if(!known.length||!uic&&!(given.has(p)&&given.has(n)))continue;
  for(const key of known)done.add(key);if(uic&&charged)continue;c.ic=(given.get(p)??0)-(given.get(n)??0);if(!uic)c.icHeld=1;
  // Between two nets the difference does not say where each one is.
  if(!uic&&p!=='0'&&n!=='0')c.icLevel=given.get(n);
 }
 for(const {name,key}of asked)if(!done.has(key))note(`No se pudo fijar V(${name}) al empezar: no hay un capacitor entre ese nodo y GND.`);
}
