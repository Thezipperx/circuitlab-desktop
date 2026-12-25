// Recognizes the blocks of a circuit from its connections and from how its parts behaved in a capture:
// rectifiers, converters, amplifier stages… Each block has a name, its parts and what it handles.
import {format} from './catalog.mjs';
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
 for(let k=0;k<limit&&edge.length;k++){const next=[];for(const n of edge)for(const {c}of graph.at(n))if(through.has(c.type))for(const m of graph.of(c).slice(0,2))if(!seen.has(m)&&m!==undefined){seen.add(m);next.push(m);}edge=next;}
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
 const diodes=project.components.filter(c=>['diode','schottky'].includes(c.type)&&m.has(c.id)),node=d=>graph.of(d),slow=d=>!fast(m.get(d.id).currentRhythm.frequency||0);
 const sources=project.components.filter(c=>['ac','funcgen','threephase'].includes(c.type)),fed=new Set(sources.flatMap(s=>graph.of(s).flatMap(n=>n===-1?[]:[...reach(graph,n,passing)].filter(x=>x!==-1))));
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

function converters(project,graph,m,out,used){
 const power=c=>c.type==='vswitch'?graph.of(c).slice(2):[graph.of(c)[0],graph.of(c)[2]];
 const moving=project.components.filter(c=>isSwitch(c)&&m.has(c.id)&&(m.get(c.id).voltageRhythm.frequency||0)>100&&m.get(c.id).voltageRhythm.swing>1);
 // A MOSFET whose current goes from the source to the drain does the work of a diode.
 const synchronous=moving.filter(c=>c.type==='nmos'&&m.get(c.id).current.mean<-.02*m.get(c.id).current.peak&&graph.of(c).some(n=>graph.at(n).some(q=>['transformer','transformer2'].includes(q.c.type)&&q.pin>=2)));
 if(synchronous.length){out.push({kind:'synchronous',name:'Rectificación sincrónica',parts:synchronous,frequency:m.get(synchronous[0].id).voltageRhythm.frequency});synchronous.forEach(c=>used.add(c.id));}
 const switches=moving.filter(c=>!used.has(c.id));
 const diodes=project.components.filter(c=>['diode','schottky'].includes(c.type));
 const frequency=c=>m.get(c.id).voltageRhythm.frequency;
 // Two switches in series between a supply and its return make a leg; several legs, a bridge.
 const loaded=(n,pair)=>graph.at(n).some(q=>!pair.includes(q.c)&&!['diode','schottky'].includes(q.c.type)),coiled=n=>graph.at(n).some(q=>loads.has(q.c.type)||q.c.type==='motor3ac');
 const legs=[],inverters=[];for(const a of switches)for(const b of switches)if(a!==b){const [d1,s1]=power(a),[d2,s2]=power(b);if(a.type===b.type&&s1===d2&&s1!==-1&&d1!==s2&&loaded(s1,[a,b]))legs.push([a,b]);else if(a.type==='pmos'&&b.type==='nmos'&&d1===d2)(coiled(d1)?legs:inverters).push([a,b]);}
 for(const pair of inverters){out.push({kind:'inverter',name:'Inversor CMOS',parts:pair});pair.forEach(c=>used.add(c.id));}
 if(legs.length){
  const parts=[...new Set(legs.flat())],coil=project.components.some(c=>['transformer','transformer2'].includes(c.type));
  out.push({kind:'halfbridge',name:legs.length>=3?'Inversor trifásico':legs.length===2?(coil?'Convertidor de puente completo':'Puente completo'):(coil?'Convertidor de medio puente':'Medio puente'),parts,frequency:frequency(parts[0])});parts.forEach(c=>used.add(c.id));
 }
 for(const q of switches){
  if(used.has(q.id)||!fast(frequency(q)))continue;const ends=power(q);
  for(const sw of ends){
   const other=ends.find(n=>n!==sw),coils=graph.at(sw).map(x=>x.c).filter(c=>['inductor','ferrite'].includes(c.type)&&c.value>1e-7),winding=graph.at(sw).map(x=>x.c).find(c=>['transformer','transformer2'].includes(c.type)),catcher=diodes.filter(d=>graph.of(d).slice(0,2).includes(sw));
   let name=null,parts=[q];
   if(winding){name='Convertidor flyback o directo aislado';parts.push(winding);const side=graph.of(winding).slice(2);parts.push(...diodes.filter(d=>graph.of(d).some(n=>n!==-1&&side.includes(n))));}
   else if(coils.length&&catcher.length){
    const d=catcher[0],[a,k]=graph.of(d);
    // The switch joins the coil to the return: it lifts the voltage. It joins it to the input: it lowers it.
    // A diode that goes back to where the coil is fed only lets its current die out.
    const fed=graph.of(coils[0]).find(n=>n!==sw),freewheel=a===sw&&(fed===k||[...reach(graph,fed,new Set(['resistor','ammeter']),4)].includes(k));
    name=freewheel?null:a===sw&&k!==other?'Convertidor elevador (boost)':k===sw&&a!==other?'Convertidor reductor (buck)':null;if(name)parts.push(coils[0],d);
   }
   if(name){out.push({kind:'converter',name,parts,frequency:frequency(q)});parts.forEach(c=>used.add(c.id));break;}
  }
 }
}
function amplifiers(project,graph,m,out,used){
 for(const c of project.components){
  if(!['opamp','opampsupply','comparator'].includes(c.type)||!m.has(c.id))continue;
  const ns=graph.of(c),[plus,minus]=ns,output=ns[outputPin(c)],direct=output===minus,back=graph.between(minus,output,x=>['resistor','capacitor','electrolytic','pot'].includes(x.type)),forth=graph.between(plus,output,x=>['resistor','pot'].includes(x.type)),toGround=graph.at(minus).filter(q=>q.c.type==='resistor'&&!back.includes(q.c)).map(q=>q.c);
  const rf=back.find(x=>x.type==='resistor'),cf=back.find(x=>x.type!=='resistor'),grounded=toGround.find(r=>graph.of(r).includes(-1));
  let name=c.type==='comparator'?(forth.length?'Comparador con histéresis':'Comparador'):direct?'Seguidor de tensión':forth.length&&!back.length?'Comparador con histéresis':!back.length?'Comparador':cf&&!rf?'Integrador':grounded&&graph.at(plus).some(q=>q.c!==c)&&plus!==-1?'Amplificador no inversor':toGround.length>1?'Sumador inversor':cf?'Filtro activo inversor':'Amplificador inversor';
  const gain=direct?1:rf?1+rf.value/(1/toGround.reduce((s,r)=>s+1/r.value,0)||Infinity):1;
  out.push({kind:'opamp',name,parts:[c,...back,...toGround],gain});used.add(c.id);
 }
}
function thyristors(project,graph,m,out,used){
 for(const c of project.components)if(['triac','scr'].includes(c.type)&&m.has(c.id)){out.push({kind:'phase',name:c.type==='triac'?'Control de potencia en alterna con triac':'Rectificador controlado con SCR',parts:[c],low:true});used.add(c.id);}
}
// Pairs of transistors with a job of their own: mirrors, differential pairs and complementary outputs.
function pairs(project,graph,m,out,used,modes){
 const list=project.components.filter(c=>['npn','pnp','nmos','pmos'].includes(c.type)&&m.has(c.id)&&!used.has(c.id)),add=(name,parts)=>{out.push({kind:'pair',name,parts});parts.forEach(c=>used.add(c.id));};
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
// What the simplest circuits are: a divider or a filter of two parts.
function simple(project,graph,out){
 for(const c of project.components){
  if(c.type!=='resistor')continue;
  for(const [n,far]of [graph.of(c),[...graph.of(c)].reverse()]){
   if(n===-1||far===undefined||graph.at(n).length!==2)continue;const other=graph.at(n).find(q=>q.c!==c)?.c;if(!other||!graph.of(other).includes(-1))continue;
   if(other.type==='resistor'&&far!==-1&&graph.at(far).some(q=>['dc','battery','cell','ac','funcgen','pulse'].includes(q.c.type))){out.push({kind:'divider',name:`Divisor de tensión (salida ${format(Number((other.value/(other.value+c.value)*100).toPrecision(3)),'%')} de la entrada)`,parts:[c,other]});return;}
   if(['capacitor','electrolytic'].includes(other.type)&&far!==-1){out.push({kind:'filter',name:`Filtro RC pasa bajos de ${format(Number((1/(2*Math.PI*c.value*other.value)).toPrecision(3)),'Hz')}`,parts:[c,other]});return;}
  }
  const node=graph.of(c).includes(-1)&&graph.of(c).find(n=>n!==-1),cap=node!==false&&node!==undefined&&graph.at(node).length===2&&graph.at(node).find(q=>q.c!==c)?.c;
  if(cap&&['capacitor','electrolytic'].includes(cap.type)&&!graph.of(cap).includes(-1)){out.push({kind:'filter',name:`Filtro RC pasa altos de ${format(Number((1/(2*Math.PI*c.value*cap.value)).toPrecision(3)),'Hz')}`,parts:[cap,c]});return;}
 }
}
function stages(project,graph,m,out,used,modes){
 const parts={linear:[],load:[]};
 for(const c of project.components){
  if(!isSwitch(c)||c.type==='vswitch'||used.has(c.id)||!m.has(c.id))continue;
  const mode=modes(c);if(mode==='linear')parts.linear.push(c);
  else if(mode==='switch'){const load=graph.at(graph.of(c)[0]).map(q=>q.c).find(x=>['motor','relay','relay2','solenoid','lamp','bulb','led','contactor','stepper6','buzzer','speaker'].includes(x.type));parts.load.push([c,load]);}
 }
 const groups=new Map();for(const [c,load]of parts.load){const name=load?`Llave a transistor para ${{motor:'motor',relay:'relé',relay2:'relé',solenoid:'solenoide',lamp:'lámpara',bulb:'lámpara',led:'LED',contactor:'contactor',stepper6:'motor paso a paso',buzzer:'zumbador',speaker:'parlante'}[load.type]}`:'Llave a transistor';if(!groups.has(name))groups.set(name,[]);groups.get(name).push(c,...(load?[load]:[]));}
 for(const [name,list]of groups)out.push({kind:'switch',name,parts:[...new Set(list)]});
 for(const c of parts.linear){const [col,,em]=graph.of(c),resistive=graph.at(col).some(q=>q.c.type==='resistor');out.push({kind:'stage',name:/^(npn|pnp|darlington)$/.test(c.type)?(resistive&&em!==col?'Etapa amplificadora a transistor':'Seguidor de emisor'):'Etapa con transistor en zona lineal',parts:[c]});}
}
/** The blocks of a circuit, the largest ones first. `modes` says how each transistor works. */
export function circuitKinds(project,topology,measures,modes){
 const graph=circuitGraph(project,topology),out=[],used=new Set();
 converters(project,graph,measures,out,used);rectifiers(project,graph,measures,out,used);thyristors(project,graph,measures,out,used);amplifiers(project,graph,measures,out,used);pairs(project,graph,measures,out,used,modes);stages(project,graph,measures,out,used,modes);
 for(const c of project.components)if(['regulator','regulatorneg','lm317'].includes(c.type))out.push({kind:'regulator',name:'Regulador lineal',parts:[c]});
 for(const c of project.components)if(c.type==='555')out.push({kind:'timer',name:'Temporizador 555',parts:[c]});
 if(!out.length)simple(project,graph,out);
 // The same block several times is said once.
 const merged=new Map();for(const b of out){const old=merged.get(b.name);if(old){old.parts.push(...b.parts);old.count++;old.frequency??=b.frequency;}else merged.set(b.name,{...b,count:1});}
 return {graph,raw:out,blocks:[...merged.values()].map(b=>({...b,parts:[...new Set(b.parts)],text:(b.count>1?`${b.count} × `:'')+b.name+(b.frequency?` a ${format(Number(b.frequency.toPrecision(2)),'Hz')}`:'')}))};
}
export {diodeLike,loads};
