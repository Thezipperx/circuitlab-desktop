// SPICE netlist import. A netlist has no geometry: the drawing is made here, as for a circuit made of words.
import {makeComponent} from './catalog.mjs';
import {drawParts} from './autodraw.mjs';
import {terminalNames} from './terminals.mjs';

const suffixes={t:1e12,g:1e9,meg:1e6,k:1e3,mil:2.54e-5,m:1e-3,u:1e-6,n:1e-9,p:1e-12,f:1e-15};
export function spiceNumber(text){
 const match=/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(meg|mil|[tgkmunpf])?[a-z]*$/i.exec(String(text).trim());
 if(!match)throw Error('Número SPICE inválido: '+text);
 return Number(match[1])*(match[2]?suffixes[match[2].toLowerCase()]:1);
}
function logicalLines(text){
 const lines=[];
 String(text).split(/\r?\n/).forEach((raw,index)=>{
  const line=raw.replace(/\s*;.*$/,'').trim();
  // The first line of a SPICE deck is always its title.
  if(!line||index===0)return;
  if(line.startsWith('*'))return;
  if(line.startsWith('+')&&lines.length)lines[lines.length-1]+=' '+line.slice(1).trim();
  else lines.push(line);
 });
 return lines;
}
const tokens=line=>line.replace(/[()=,]/g,' ').trim().split(/\s+/);
function parseModels(lines){
 const models=new Map();
 for(const line of lines){
  if(!/^\.model\s/i.test(line))continue;
  const [,name,kind,...rest]=tokens(line),params={};
  for(let i=0;i+1<rest.length;i+=2)params[rest[i].toLowerCase()]=spiceNumber(rest[i+1]);
  models.set(name.toLowerCase(),{kind:kind.toUpperCase(),params});
 }
 return models;
}
function sourceSpec(parts){
 const joined=parts.join(' ').toLowerCase();
 const list=name=>{const start=parts.findIndex(p=>p.toLowerCase()===name);return start<0?null:parts.slice(start+1).filter(p=>{try{spiceNumber(p);return true;}catch{return false;}}).map(spiceNumber);};
 const sine=list('sin');
 if(sine)return {type:'ac',value:sine[1]??1,offset:sine[0]??0,frequency:sine[2]||1000,phase:sine[5]||0};
 const pulse=list('pulse');
 if(pulse){const period=pulse[6]||1e-3,width=pulse[5]||period/2;return {type:'pulse',value:(pulse[1]??5)-(pulse[0]??0),frequency:1/period,duty:Math.min(.99,Math.max(.01,width/period))};}
 const start=parts.findIndex(p=>p.toLowerCase()==='pwl');
 if(start>=0){const values=parts.slice(start+1).filter(p=>{try{spiceNumber(p);return true;}catch{return false;}}),pairs=[];for(let i=0;i+1<values.length;i+=2)pairs.push(values[i]+' '+values[i+1]);return {type:'pwl',value:0,points:pairs.join(', '),repeat:0};}
 const dc=parts.findIndex(p=>p.toLowerCase()==='dc');
 const raw=dc>=0?parts[dc+1]:parts[0];
 let value=0;try{value=spiceNumber(raw);}catch{}
 return {type:joined?'dc':'dc',value};
}

export function importNetlist(text,name='Netlist importada'){
 const lines=logicalLines(text),models=parseModels(lines),items=[],skipped=[],taken=[];
 const safeNet=net=>net==='0'||/^gnd$/i.test(net)?'GND':String(net).replace(/[^\p{L}\p{N}_+\-.]/gu,'_').slice(0,24)||'N';
 /** A part with the name that the netlist gives it, if it can have it. */
 const add=(ref,type,nets,extra={})=>{const c=Object.assign(makeComponent(type,0,0,taken),extra);if(/^[A-Za-z][A-Za-z0-9_]{0,24}$/.test(ref)&&!taken.some(o=>o.ref===ref))c.ref=ref;taken.push(c);items.push({c,nets:nets.map(safeNet)});return c;};
 for(const line of lines){
  if(line.startsWith('.'))continue;
  const parts=tokens(line),ref=parts[0],kind=ref[0].toUpperCase();
  try{
   switch(kind){
    case 'R':add(ref,'resistor',parts.slice(1,3),{value:spiceNumber(parts[3])});break;
    case 'C':add(ref,'capacitor',parts.slice(1,3),{value:spiceNumber(parts[3])});break;
    case 'L':add(ref,'inductor',parts.slice(1,3),{value:spiceNumber(parts[3])});break;
    case 'V':{const spec=sourceSpec(parts.slice(3));add(ref,spec.type,parts.slice(1,3),spec);break;}
    case 'I':{const spec=sourceSpec(parts.slice(3));add(ref,'current',parts.slice(1,3),{value:spec.value});break;}
    case 'D':{const model=models.get(parts[3]?.toLowerCase())?.params||{};add(ref,model.bv?'zener':'diode',parts.slice(1,3),{...(model.bv?{value:model.bv}:{}),...(model.is?{saturationCurrent:model.is}:{}),...(model.n?{ideality:model.n}:{}),...(model.rs?{seriesResistance:model.rs}:{}),...(model.cjo?{junctionCapacitance:model.cjo}:{}),...(model.tt?{transitTime:model.tt}:{})});break;}
    case 'Q':{const model=models.get(parts[4]?.toLowerCase()),p=model?.params||{};add(ref,model?.kind==='PNP'?'pnp':'npn',parts.slice(1,4),{...(p.bf?{value:p.bf}:{}),...(p.is?{saturationCurrent:p.is}:{}),...(p.vaf?{earlyVoltage:p.vaf}:{}),...(p.cje?{cje:p.cje}:{}),...(p.cjc?{cjc:p.cjc}:{}),...(p.tf?{transitTime:p.tf}:{}),...(p.tr?{reverseTransitTime:p.tr}:{})});break;}
    case 'M':{const model=models.get(parts[5]?.toLowerCase()),p=model?.params||{},pmos=model?.kind==='PMOS';add(ref,pmos?'pmos':'nmos',parts.slice(1,4),{...(p.vto!==undefined?{value:p.vto}:{}),...(p.kp?{transconductance:p.kp}:{}),...(p.lambda!==undefined?{lambda:p.lambda}:{}),...(p.cgso?{cgs:p.cgso}:{}),...(p.cgdo?{cgd:p.cgdo}:{})});break;}
    case 'E':case 'G':{add(ref,kind==='E'?'vcvs':'vccs',[parts[3],parts[4],parts[1],parts[2]],{value:spiceNumber(parts[5])});break;}
    default:skipped.push(ref);
   }
  }catch{skipped.push(ref);}
 }
 if(!items.length)throw Error('No se encontraron componentes compatibles en la netlist.');
 const drawn=drawParts(items,{terminalName:(c,i)=>terminalNames(c)[i]}),components=[...items.map(i=>i.c),...drawn.components];
 if(!components.some(c=>c.type==='ground')){const c=makeComponent('ground',-100,100,components);components.push(c);}
 // The time that the netlist asks for is the one that the circuit opens with.
 let simulation={mode:'dc',duration:.02,steps:400,speed:'auto'};const tran=lines.find(l=>/^\.tran\s/i.test(l));
 if(tran)try{const duration=spiceNumber(tokens(tran)[2]);if(duration>0&&duration<=10)simulation={...simulation,mode:'transient',duration};}catch{}
 const project={version:1,id:crypto.randomUUID(),name,description:'Importado de una netlist SPICE.',components,wires:drawn.wires.map(({points})=>({id:crypto.randomUUID(),points})),simulation};
 return {project,skipped,labels:drawn.components.filter(c=>c.type==='netlabel').length};
}
