// Recognizes the blocks of a circuit from its connections and from how its parts behaved in a capture:
// rectifiers, converters, amplifier stages… Each block has a name, its parts and what it handles.
import {format} from './catalog.mjs';
import {boardSpecs} from './mcu-board.mjs';
import {Shapes,amplifierShapes,oscillatorShapes,transistorShapes,stageName,multiplierShapes,limiterShapes,ledShapes,bridgeShapes,seriesShapes,filterShapes,plainShapes,chipShapes,logicShapes,boardShapes} from './topologies.mjs';
const loads=new Set(['relay','relay2','relaylatch','motor','solenoid','actuator','inductor','contactor','stepper','stepper6','speaker','transformer','transformer2','ferrite']);
const diodeLike=new Set(['diode','schottky','zener','led']);
/** Who is connected to each node, without the measuring instruments. */
export function circuitGraph(project,topology){
 const nodes=new Map(),of=c=>topology.cp[c.id]||[];
 for(const c of project.components){if(['ground','netlabel','note','probe','voltmeter','kicadpart'].includes(c.type))continue;of(c).forEach((n,pin)=>{if(n===undefined||n===null)return;if(!nodes.has(n))nodes.set(n,[]);nodes.get(n).push({c,pin});});}
 const at=n=>nodes.get(n)||[],between=(a,b,test)=>at(a).filter(q=>test(q.c)&&of(q.c).slice(0,2).includes(b)&&a!==b).map(q=>q.c);
 return {of,at,between};
}
// From a node through the parts that only pass the current on, up to a certain distance.
export function reach(graph,start,through,limit=6){
 const seen=new Set([start]);let edge=[start];
 for(let k=0;k<limit&&edge.length;k++){const next=[];for(const n of edge)if(n!==-1||k===0)for(const {c}of graph.at(n))if(through.has(c.type))for(const m of /^transformer/.test(c.type)?graph.of(c):graph.of(c).slice(0,2))if(!seen.has(m)&&m!==undefined){seen.add(m);next.push(m);}edge=next;}
 return seen;
}
/** The terminal of the output of an amplifier: the ones with supply have it after V+ and V−. */
export const outputPin=c=>c.type==='opampsupply'?4:2;
const passing=new Set(['resistor','fuse','inductor','ferrite','thermistor','switch','ammeter','wattmeter','transformer','transformer2','connector']);
const fast=f=>f>2000;

/** The transistor that a diode lets the current of the load go around, connected the other way. */
export function antiparallel(graph,d){
 const [a,k]=graph.of(d);return graph.at(k).map(q=>q.c).find(c=>isSwitch(c)&&c.type!=='vswitch'&&(()=>{const p=graph.of(c);return /^(p|pnp)/.test(c.type)?p[2]===k&&p[0]===a:p[0]===k&&p[2]===a;})())||null;
}
/** The transistor whose gate supply a diode recharges on each cycle, through a capacitor that goes up with it. */
export function bootstrap(graph,d){
 const k=graph.of(d)[1];
 for(const {c}of graph.at(k))if(['capacitor','electrolytic'].includes(c.type)){const s=graph.of(c).find(n=>n!==k);if(s===undefined||s===-1)continue;const up=graph.at(s).find(q=>['nmos','igbt','npn'].includes(q.c.type)&&q.pin===2);if(up)return up.c;}
 return null;
}
function rectifiers(project,graph,m,out,used){
 const diodes=project.components.filter(c=>['diode','schottky'].includes(c.type)&&!used.has(c.id)&&(m.has(c.id)||!m.size)),node=d=>graph.of(d),slow=d=>!fast(m.get(d.id)?.currentRhythm.frequency||0);
 const sources=project.components.filter(c=>['ac','funcgen','threephase','mains'].includes(c.type)),fed=new Set(sources.flatMap(s=>graph.of(s).flatMap(n=>n===-1?[]:[...reach(graph,n,passing)].filter(x=>x!==-1))));
 const filter=(plus,minus)=>graph.between(plus,minus,c=>['capacitor','electrolytic'].includes(c.type)&&c.value>=1e-6);
 for(const c of project.components)if(c.type==='bridge'){const [,p,,n]=graph.of(c),caps=filter(p,n);out.push({kind:'bridge',name:'Rectificador de onda completa con puente'+(caps.length?' y filtro':''),parts:[c,...caps],low:true});used.add(c.id);}
 // Legs: the diodes that end in the same positive node, and those that start in the same negative one.
 const by=(list,key)=>{const map=new Map();for(const d of list){const k=node(d)[key];if(!map.has(k))map.set(k,[]);map.get(k).push(d);}return map;};
 const free=diodes.filter(d=>slow(d)&&!antiparallel(graph,d)&&!bootstrap(graph,d)),plus=by(free,1),minus=by(free,0);
 for(const [p,top]of plus)for(const [n,bottom]of minus){
  if(p===n)continue;const legs=top.map(d=>[d,bottom.find(b=>node(b)[1]===node(d)[0])]).filter(([,b])=>b);if(legs.length<2)continue;
  const parts=legs.flat();if(parts.some(d=>used.has(d.id)))continue;parts.forEach(d=>used.add(d.id));const caps=filter(p,n);
  out.push({kind:'bridge',name:(legs.length===3?'Rectificador trifásico':'Rectificador de onda completa en puente')+(caps.length?' con filtro':''),parts:[...parts,...caps],low:true});
 }
 for(const [p,top]of plus){
  const alternate=top.filter(d=>!used.has(d.id)&&fed.has(node(d)[0]));
  if(alternate.length===2){alternate.forEach(d=>used.add(d.id));const caps=graph.at(p).map(q=>q.c).filter(c=>c.type==='electrolytic');out.push({kind:'center',name:'Rectificador de onda completa con punto medio'+(caps.length?' y filtro':''),parts:[...alternate,...caps],low:true});}
 }
 for(const d of free)if(!used.has(d.id)&&(fed.has(node(d)[0])||fed.has(node(d)[1]))&&!freewheels(graph,d)){
  used.add(d.id);const caps=[...graph.at(node(d)[1]),...graph.at(node(d)[0])].map(q=>q.c).filter(c=>c.type==='electrolytic'||c.type==='capacitor'&&c.value>=1e-6);
  out.push({kind:'half',name:'Rectificador de media onda'+(caps.length?' con filtro':''),parts:[d,...new Set(caps)],low:true});
 }
}
/** The load whose current a diode keeps going when it is cut. */
export function freewheels(graph,d){
 const [a,k]=graph.of(d);return graph.between(a,k,c=>loads.has(c.type))[0]||null;
}
const isSwitch=c=>['nmos','pmos','npn','pnp','igbt','darlington','npnbias','pnpbias','nmosdep','vswitch'].includes(c.type);

// How a transistor is commanded when nobody measured it: by the clock at its gate, straight or through a driver.
const paced=new Set(['pulse','clock']),drivers=new Set(['gatedriver','uc3842','tl494','sg3525','offline','555','cd4047']);
function command(project,graph,c){
 const start=graph.of(c)[c.type==='vswitch'?0:1],seen=new Set([start]);let edge=[start],controlled=false;
 for(let k=0;k<4;k++){const next=[];for(const n of edge)if(n!==-1)for(const {c:q}of graph.at(n)){if(paced.has(q.type))return {frequency:q.frequency||100,swing:q.value};if(drivers.has(q.type)||boardSpecs[q.type])controlled=true;if(['resistor','gatedriver','not','buffer','hc04','hc14','diode'].includes(q.type))for(const o of graph.of(q))if(o!==undefined&&!seen.has(o)){seen.add(o);next.push(o);}}edge=next;}
 return {frequency:null,swing:controlled?5:0,controlled};
}
function converters(project,graph,m,out,used,s){
 const power=c=>c.type==='vswitch'?graph.of(c).slice(2):[graph.of(c)[0],graph.of(c)[2]];
 const rhythms=new Map(project.components.filter(isSwitch).map(c=>{const seen=m.get(c.id)?.voltageRhythm;return [c.id,seen?.frequency?seen:m.size&&!seen?{}:command(project,graph,c)];}));
 const moving=project.components.filter(c=>isSwitch(c)&&!used.has(c.id)&&(rhythms.get(c.id).controlled||(rhythms.get(c.id).frequency||0)>100&&rhythms.get(c.id).swing>1));
 // A MOSFET whose current goes from the source to the drain does the work of a diode. Without a measure: one at
 // the secondary of a transformer that others feed.
 const driven=(t,own)=>graph.of(t).slice(0,2).some(n=>n!==-1&&!s.quiet(n)&&[...reach(graph,n,new Set(['capacitor','inductor','ammeter']),2)].some(x=>x!==-1&&graph.at(x).some(q=>q.c!==own&&isSwitch(q.c)&&q.pin!==1)));
 const synchronous=moving.filter(c=>c.type==='nmos'&&(m.has(c.id)?m.get(c.id).current.mean<-.02*m.get(c.id).current.peak:true)&&graph.of(c).some(n=>!s.stiff(n)&&graph.at(n).some(q=>['transformer','transformer2'].includes(q.c.type)&&q.pin>=2&&(m.has(c.id)||driven(q.c,c)))));
 if(synchronous.length){out.push({kind:'synchronous',name:'Rectificación sincrónica',parts:synchronous,frequency:rhythms.get(synchronous[0].id).frequency});synchronous.forEach(c=>used.add(c.id));}
 const switches=moving.filter(c=>!used.has(c.id));
 const diodes=project.components.filter(c=>['diode','schottky'].includes(c.type));
 // The clock that commands it says it better than its edges.
 const frequency=c=>{const seen=rhythms.get(c.id).frequency,set=m.size?command(project,graph,c).frequency:null;return set&&seen&&Math.abs(seen/set-1)<.1?set:seen;},quick=c=>rhythms.get(c.id).controlled||fast(frequency(c));
 // Two switches in series between a supply and its return make a leg; several legs, a bridge.
 const coiled=n=>n!==-1&&graph.at(n).some(q=>loads.has(q.c.type)||q.c.type==='motor3ac'),loaded=(n,pair)=>graph.at(n).some(q=>!pair.includes(q.c)&&!['diode','schottky'].includes(q.c.type));
 // A motor or a coil between them tells a bridge even when nothing moves yet.
 const legs=[],inverters=[],still=project.components.filter(c=>isSwitch(c)&&c.type!=='vswitch'&&!used.has(c.id)&&!switches.includes(c)&&power(c).some(coiled));for(const a of [...switches,...still])for(const b of [...switches,...still])if(a!==b){const [d1,s1]=power(a),[d2,s2]=power(b);if(a.type===b.type&&s1===d2&&s1!==-1&&d1!==s2&&loaded(s1,[a,b]))legs.push([a,b]);else if((a.type==='pmos'&&b.type==='nmos'||a.type==='pnp'&&b.type==='npn')&&d1===d2&&d1!==-1&&(a.type==='pmos'||coiled(d1)))(coiled(d1)?legs:inverters).push([a,b]);}
 for(const pair of inverters){out.push({kind:'inverter',name:'Inversor CMOS',parts:pair});pair.forEach(c=>used.add(c.id));}
 if(legs.length){
  const parts=[...new Set(legs.flat())],coil=project.components.some(c=>['transformer','transformer2'].includes(c.type));
  const mids=legs.map(([a,b])=>a.type===b.type?power(a)[1]:power(a)[0]),motor=mids.length===2&&graph.between(mids[0],mids[1],c=>['motor','solenoid','actuator'].includes(c.type))[0];
  // One leg, a coil and a capacitor lower the voltage; with the coil on the side of the source, they lift it.
  const coil1=mids.length===1&&graph.at(mids[0]).map(q=>q.c).find(c=>c.type==='inductor'),end=coil1&&graph.of(coil1).find(n=>n!==mids[0]),up=coil1&&s.quiet(end)&&end!==-1&&!s.quiet(power(legs[0][0])[0])&&!s.quiet(power(legs[0][0])[1]),down=coil1&&end!==-1&&!s.quiet(end)&&graph.between(end,-1,c=>['capacitor','electrolytic'].includes(c.type)).length;
  if(coil1&&(up||down))parts.push(coil1);
  out.push({kind:'halfbridge',name:motor?'Puente H para motor':up?'Convertidor elevador sincrónico':down?'Convertidor reductor sincrónico':legs.length>=3?'Inversor trifásico':legs.length===2?(coil?'Convertidor de puente completo':'Puente completo'):(coil?'Convertidor de medio puente':'Medio puente'),parts,frequency:frequency(parts[0])});parts.forEach(c=>used.add(c.id));
 }
 for(const q of switches){
  if(used.has(q.id)||!quick(q))continue;const ends=power(q);
  for(const sw of ends){
   if(s.stiff(sw))continue;const other=ends.find(n=>n!==sw),coils=graph.at(sw).map(x=>x.c).filter(c=>['inductor','ferrite'].includes(c.type)&&c.value>1e-7),winding=graph.at(sw).map(x=>x.c).find(c=>['transformer','transformer2'].includes(c.type)),catcher=diodes.filter(d=>graph.of(d).slice(0,2).includes(sw));
   let name=null,parts=[q];
   if(winding){
    parts.push(winding);const ns=graph.of(winding),side=ns.slice(2),rest=diodes.filter(d=>graph.of(d).some(n=>n!==-1&&side.includes(n))),mate=switches.find(o=>o!==q&&!used.has(o.id)&&power(o).some(n=>n!==sw&&n!==other&&ns.includes(n))&&power(o).includes(other));parts.push(...rest);
    if(mate){name='Convertidor push-pull';parts.push(mate);}
    else{
     // The energy goes across while the transistor conducts, or after: the dots and the diode say which.
     const pull=(ns[1]===sw?1:-1)*(s.quiet(other)&&!(s.rails.get(other)>0)?1:-1),d=rest.find(d=>side.slice(0,2).some(n=>n!==-1&&graph.of(d).includes(n))),at=d&&side[0]!==-1&&graph.of(d).includes(side[0])?[side[0],1]:[side[1],-1],push=d?(graph.of(d)[0]===at[0]?1:-1)*at[1]:0;
     name=!d?'Convertidor aislado con transformador':pull*push>0?'Convertidor directo (forward)':'Convertidor flyback';
    }
   }
   else if(coils.length&&catcher.length){
    const d=catcher[0],[a,k]=graph.of(d);
    // The switch joins the coil to the return: it lifts the voltage. It joins it to the input: it lowers it.
    // A diode that goes back to where the coil is fed only lets its current die out.
    const fed=graph.of(coils[0]).find(n=>n!==sw),freewheel=a===sw&&(fed===k||[...reach(graph,fed,new Set(['resistor','ammeter']),4)].includes(k));
    name=freewheel?null:a===sw&&k!==other?'Convertidor elevador (boost)':k===sw&&a!==other?(s.quiet(fed)&&!s.quiet(a)?'Convertidor inversor (buck-boost)':'Convertidor reductor (buck)'):null;if(name)parts.push(coils[0],d);
   }
   else if(coils.length)for(const c of graph.at(sw).map(x=>x.c).filter(c=>['capacitor','electrolytic'].includes(c.type))){
    // A capacitor hands the energy over to a second coil.
    const y=graph.of(c).find(n=>n!==sw);if(y===undefined||s.quiet(y))continue;const second=graph.at(y).map(x=>x.c).find(c=>c.type==='inductor'),d=diodes.find(d=>graph.of(d).slice(0,2).includes(y));if(!second||!d)continue;
    name=graph.of(second).includes(-1)?'Convertidor SEPIC':graph.of(d).includes(-1)?'Convertidor Ćuk':null;if(name){parts.push(coils[0],c,second,d);break;}
   }
   if(name){out.push({kind:'converter',name,parts,frequency:frequency(q)});parts.forEach(c=>used.add(c.id));break;}
  }
 }
}
function thyristors(project,graph,m,out,used){
 for(const c of project.components)if(['triac','scr'].includes(c.type)&&(m.has(c.id)||!m.size)){out.push({kind:'phase',name:graph.at(graph.of(c)[2]).some(q=>q.c.type==='diac')?'Atenuador (dimmer) con triac y diac':c.type==='triac'?'Control de potencia en alterna con triac':project.components.some(q=>['ac','threephase','mains'].includes(q.type))?'Rectificador controlado con SCR':'Llave con SCR',parts:[c,...graph.at(graph.of(c)[2]).map(q=>q.c).filter(q=>q.type==='diac')],low:true});used.add(c.id);}
}
// Pairs of transistors with a job of their own: mirrors, differential pairs and complementary outputs.
function pairs(project,graph,m,out,used,modes){
 const list=project.components.filter(c=>['npn','pnp','nmos','pmos'].includes(c.type)&&(m.has(c.id)||!m.size)&&!used.has(c.id)),add=(name,parts)=>{out.push({kind:'pair',name,parts});parts.forEach(c=>used.add(c.id));};
 // Each emitter may have a small resistor of its own.
 const near=(n,limit=1000)=>new Set([n,...(n===-1?[]:graph.at(n)).filter(q=>q.c.type==='resistor'&&q.c.value<=limit).flatMap(q=>graph.of(q.c))]),shared=(a,b,limit)=>{const mine=near(a,limit);return [...near(b,limit)].some(n=>mine.has(n));};
 for(const a of list){
  const [c1,b1,e1]=graph.of(a);if(used.has(a.id))continue;
  if(c1===b1){const twins=list.filter(b=>b!==a&&b.type===a.type&&graph.of(b)[1]===b1&&shared(e1,graph.of(b)[2]));if(twins.length){add('Espejo de corriente',[a,...twins]);continue;}}
  const b=list.find(b=>{if(b===a||used.has(b.id)||modes(a)!=='linear'||modes(b)!=='linear')return false;const [c2,b2,e2]=graph.of(b);return b.type===a.type&&b2!==b1&&c2!==c1&&[...near(e1)].some(n=>n!==-1&&near(e2).has(n));});
  if(b){add('Par diferencial',[a,b]);continue;}
  const other=a.type==='npn'&&list.find(b=>{if(b.type!=='pnp'||used.has(b.id)||graph.of(b)[0]===c1)return false;const mine=near(e1,10);mine.delete(-1);return [...near(graph.of(b)[2],10)].some(n=>mine.has(n));});
  if(other)add('Salida en contrafase (clase B o AB)',[a,other]);
 }
}
function stages(project,graph,m,out,used,modes,s){
 // While its capacitors charge, an amplifier looks like a switch. How it is fed tells them apart.
 const expected=likely(s,graph);
 const parts={linear:[],load:[]};
 for(const c of project.components){
  if(!isSwitch(c)||c.type==='vswitch'||used.has(c.id)||m.size&&!m.has(c.id))continue;
  const mode=expected(c)==='linear'?'linear':modes(c);if(mode==='linear')parts.linear.push(c);
  else if(mode==='switch'){const load=graph.at(graph.of(c)[0]).map(q=>q.c).find(x=>['motor','relay','relay2','solenoid','lamp','bulb','led','contactor','stepper6','buzzer','speaker'].includes(x.type));parts.load.push([c,load]);}
 }
 const groups=new Map();for(const [c,load]of parts.load){const name=load?`Llave a transistor para ${{motor:'motor',relay:'relé',relay2:'relé',solenoid:'solenoide',lamp:'lámpara',bulb:'lámpara',led:'LED',contactor:'contactor',stepper6:'motor paso a paso',buzzer:'zumbador',speaker:'parlante'}[load.type]}`:'Llave a transistor';if(!groups.has(name))groups.set(name,[]);groups.get(name).push(c,...(load?[load]:[]));}
 for(const [name,list]of groups)out.push({kind:'switch',name,parts:[...new Set(list)]});
 for(const c of [...parts.linear,...project.components.filter(c=>['triode','pentode','jfet','pjfet'].includes(c.type)&&!used.has(c.id))]){
  const name=stageName(s,c);if(name)out.push({kind:'stage',name:name+({triode:' con triodo',pentode:' con pentodo'}[c.type]||''),parts:[c]});
  else if(isSwitch(c)&&!s.quiet(graph.of(c)[0]))out.push({kind:'stage',name:'Etapa con transistor en zona lineal',parts:[c]});
 }
}
// What several blocks make together.
function systems(blocks,graph){
 // The regulator that takes what the rectifier gives.
 const supply=blocks.filter(b=>['bridge','center','half'].includes(b.kind)).flatMap(b=>b.parts.filter(c=>c.type!=='electrolytic'&&c.type!=='capacitor').map(c=>({b,out:c.type==='bridge'?graph.of(c)[1]:graph.of(c)[1]}))).map(({b,out})=>({b,r:out===-1?null:blocks.find(r=>r.kind==='regulator'&&/^Regulador/.test(r.name)&&[...reach(graph,out,passing,2)].includes(graph.of(r.parts[0])[0]))})).find(x=>x.r);
 const has=test=>blocks.some(b=>test.test(b.name)),rectifies=has(/^Rectificador (de|tri)/),out=[];
 if(rectifies&&has(/^Inversor trifásico/))out.push('Variador de frecuencia trifásico');
 else if(has(/^(Medio puente|Puente completo)/)&&has(/ntegrador/)&&has(/^Comparador/))out.push('Amplificador clase D');
 else if(rectifies&&has(/^Convertidor (?!DC)|^(Medio|Puente) (puente|completo)/))out.push('Fuente conmutada desde la red');
 
 return [...out.map(name=>({kind:'system',name,parts:[]})),...(supply?[{kind:'supply',name:'Fuente de alimentación lineal regulada',parts:[...supply.b.parts,...supply.r.parts]}]:[])];
}
const order=['system','supply','converter','halfbridge','board','inverter','synchronous','bridge','center','half','phase','shape','opamp','comparator','pair','stage','switch','timer','regulator','module','logic'];
/** How a transistor would work, from its place in the circuit alone. */
const likely=(s,graph)=>c=>{const ctl=graph.of(c)[1],name=stageName(s,c);return name&&(/(base|compuerta) común/.test(name)||s.at(ctl,q=>['capacitor','electrolytic'].includes(q.type)).some(e=>!s.quiet(e.far))||graph.at(ctl).some(q=>['ac','funcgen'].includes(q.c.type)))?'linear':'switch';};
/** The blocks of a circuit, the largest ones first. `modes` says how each transistor works. Without a capture,
 * the connections alone tell almost everything. */
export function circuitKinds(project,topology,measures=new Map(),modes=null){
 const graph=circuitGraph(project,topology),s=new Shapes(project,topology,graph),{out,used}=s;modes??=likely(s,graph);
 multiplierShapes(s);converters(project,graph,measures,out,used,s);amplifierShapes(s);limiterShapes(s);rectifiers(project,graph,measures,out,used);thyristors(project,graph,measures,out,used);
 oscillatorShapes(s);transistorShapes(s);pairs(project,graph,measures,out,used,modes);stages(project,graph,measures,out,used,modes,s);
 bridgeShapes(s);boardShapes(s);chipShapes(s);logicShapes(s);seriesShapes(s);filterShapes(s);
 if(!out.some(b=>b.kind!=='module'))plainShapes(s);
 if(!out.some(b=>b.kind==='board')&&(!out.length||project.components.length<60))ledShapes(s);
 // The same block several times is said once. Two that only differ in their figures are the same block.
 const merged=new Map(),shown=out.filter(b=>!b.hidden);for(const b of [...systems(shown,graph),...shown]){const key=b.name.replace(/( \(|: | de [\d.,]+ | a [\d.,−-]+ ).*$/,''),old=merged.get(key);if(old){old.parts.push(...b.parts);old.count++;old.frequency??=b.frequency;if(old.name!==b.name)old.name=key;}else merged.set(key,{...b,count:1});}
 const rank=b=>b.minor?99:order.indexOf(b.kind),blocks=[...merged.values()].map((b,i)=>[b,i]).sort(([a,i],[b,j])=>rank(a)-rank(b)||i-j).map(([b])=>b);
 return {graph,raw:out,blocks:blocks.map(b=>({...b,parts:[...new Set(b.parts)],text:(b.count>1?`${b.count} × `:'')+b.name+(b.frequency?` a ${format(Number(b.frequency.toPrecision(2)),'Hz')}`:'')}))};
}
export {diodeLike,loads};
