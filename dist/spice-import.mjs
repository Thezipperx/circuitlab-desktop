// SPICE netlist import. A netlist has no geometry, so parts go on a grid and
// their terminals connect through net labels, which keeps any topology readable.
import {makeComponent,pins} from './catalog.mjs';
import {applyPart} from './parts.mjs';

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
 const lines=logicalLines(text),models=parseModels(lines),project={version:1,id:crypto.randomUUID(),name,description:'Importado de una netlist SPICE.',components:[],wires:[]},skipped=[];
 let slot=0,labels=0;
 const place=()=>{const column=slot%5,row=Math.floor(slot/5);slot++;return {x:200+column*280,y:180+row*240};};
 const add=(type,at,extra={})=>{const c=makeComponent(type,at.x,at.y,project.components);Object.assign(c,extra);project.components.push(c);return c;};
 const safeNet=net=>String(net).replace(/[^\p{L}\p{N}_+\-.]/gu,'_').slice(0,24)||'N';
 const connect=(c,index,net,direction)=>{
  const point=pins(c)[index];
  if(net==='0'||/^gnd$/i.test(net)){add('ground',{x:point.x,y:point.y+30});return;}
  const offsets={up:[0,-20],down:[0,20],left:[-20,0],right:[20,0]},[dx,dy]=offsets[direction],end={x:point.x+dx,y:point.y+dy};
  const rotation={up:0,down:180,left:270,right:90}[direction],local={up:[0,-30],down:[0,30],left:[-30,0],right:[30,0]}[direction];
  add('netlabel',{x:end.x+local[0],y:end.y+local[1]},{net:safeNet(net),rotation});
  project.wires.push({id:crypto.randomUUID(),points:[{...point},end]});labels++;
 };
 const two=(type,nets,extra)=>{const c=add(type,place(),extra);connect(c,0,nets[0],'up');connect(c,1,nets[1],'up');return c;};
 for(const line of lines){
  if(line.startsWith('.'))continue;
  const parts=tokens(line),ref=parts[0],kind=ref[0].toUpperCase();
  try{
   switch(kind){
    case 'R':two('resistor',parts.slice(1,3),{value:spiceNumber(parts[3])});break;
    case 'C':two('capacitor',parts.slice(1,3),{value:spiceNumber(parts[3])});break;
    case 'L':two('inductor',parts.slice(1,3),{value:spiceNumber(parts[3])});break;
    case 'V':{const spec=sourceSpec(parts.slice(3));two(spec.type,parts.slice(1,3),spec);break;}
    case 'I':{const spec=sourceSpec(parts.slice(3));two('current',parts.slice(1,3),{value:spec.value});break;}
    case 'D':{const model=models.get(parts[3]?.toLowerCase())?.params||{};two(model.bv?'zener':'diode',parts.slice(1,3),{...(model.bv?{value:model.bv}:{}),...(model.is?{saturationCurrent:model.is}:{}),...(model.n?{ideality:model.n}:{}),...(model.rs?{seriesResistance:model.rs}:{}),...(model.cjo?{junctionCapacitance:model.cjo}:{}),...(model.tt?{transitTime:model.tt}:{})});break;}
    case 'Q':{const model=models.get(parts[4]?.toLowerCase()),p=model?.params||{},c=add(model?.kind==='PNP'?'pnp':'npn',place(),{...(p.bf?{value:p.bf}:{}),...(p.is?{saturationCurrent:p.is}:{}),...(p.vaf?{earlyVoltage:p.vaf}:{}),...(p.cje?{cje:p.cje}:{}),...(p.cjc?{cjc:p.cjc}:{}),...(p.tf?{transitTime:p.tf}:{}),...(p.tr?{reverseTransitTime:p.tr}:{})});connect(c,0,parts[1],'up');connect(c,1,parts[2],'left');connect(c,2,parts[3],'down');break;}
    case 'M':{const model=models.get(parts[5]?.toLowerCase()),p=model?.params||{},pmos=model?.kind==='PMOS',c=add(pmos?'pmos':'nmos',place(),{...(p.vto!==undefined?{value:p.vto}:{}),...(p.kp?{transconductance:p.kp}:{}),...(p.lambda!==undefined?{lambda:p.lambda}:{}),...(p.cgso?{cgs:p.cgso}:{}),...(p.cgdo?{cgd:p.cgdo}:{})});connect(c,0,parts[1],'up');connect(c,1,parts[2],'left');connect(c,2,parts[3],'down');break;}
    case 'E':case 'G':{const c=add(kind==='E'?'vcvs':'vccs',place(),{value:spiceNumber(parts[5])});connect(c,0,parts[3],'left');connect(c,1,parts[4],'left');connect(c,2,parts[1],'right');connect(c,3,parts[2],'right');break;}
    default:skipped.push(ref);
   }
  }catch{skipped.push(ref);}
 }
 if(!project.components.length)throw Error('No se encontraron componentes compatibles en la netlist.');
 if(!project.components.some(c=>c.type==='ground'))add('ground',{x:100,y:100});
 project.simulation={mode:'dc',duration:.02,steps:400,speed:'auto'};
 return {project,skipped,labels};
}
export {applyPart};
