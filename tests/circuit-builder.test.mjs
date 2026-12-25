// Circuits made of words: names of terminals, the automatic drawing, and the changes to a circuit that has one.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {catalog,makeComponent,pins} from '../dist/catalog.mjs';
import {terminalNames,terminalsOf,chooseTerminals,terminalTag} from '../dist/terminals.mjs';
import {buildProject,describeParts,addParts,connectPins,disconnectPins,removeParts,movePart,renamePart,setFields,describeType,searchTypes,netNames} from '../dist/circuit-builder.mjs';
import {componentBounds} from '../dist/labels.mjs';
import {topology,simulate,checkCircuit} from '../dist/engine.mjs';
import {examples,loadExample} from '../dist/examples.mjs';
import {validateProject} from '../dist/project.mjs';
import {importNetlist} from '../dist/spice-import.mjs';

const part=type=>makeComponent(type,0,0,[]),drawing=new Set(['ground','netlabel','note']);
/** The terminals of each net, to compare what two drawings join. */
const joined=p=>{const top=topology(p),nets=new Map();for(const c of p.components)if(!drawing.has(c.type))top.cp[c.id].forEach((n,i)=>{const k=n<0?'GND':n;if(!nets.has(k))nets.set(k,[]);nets.get(k).push(c.ref+':'+i);});return [...nets].map(([k,l])=>(k==='GND'?'GND ':'')+l.sort().join()).sort();};
const inverter=[{ref:'VP',type:'dc',value:15,pins:['V+','GND']},{ref:'VN',type:'dc',value:15,pins:['GND','V-']},{ref:'VS',type:'ac',value:'100m',frequency:1000,pins:['IN','GND']},{ref:'R1',type:'resistor',value:'1k',pins:['IN','N']},{ref:'R2',type:'resistor',value:'10k',pins:['N','OUT']},{ref:'U1',type:'opampsupply',part:'TL072',pins:{'IN+':'GND','IN-':'N','V+':'V+','V-':'V-',OUT:'OUT'}},{ref:'RL',type:'resistor',value:'10k',pins:['OUT','GND']}];

test('every terminal of the catalogue answers to its name, and only it',()=>{
 for(const {type}of catalog){const c=part(type),names=terminalNames(c);assert.equal(names.length,pins(c).length,type);
  names.forEach((name,i)=>{let found;try{found=chooseTerminals(c,name);}catch(error){assert.match(error.message,/usá su número/,`${type} ${name}`);return;}assert.ok(found.includes(i)&&found.every(k=>names[k]===name),`${type} ${name}`);assert.deepEqual(terminalsOf(c,terminalTag(c,i).split('.').slice(1).join('.')).includes(i),true,`${type} ${terminalTag(c,i)}`);});}
 const says=(type,...keys)=>keys.map(k=>terminalsOf(part(type),k).join('+'));
 assert.deepEqual(says('dff','Q','/Q','QN','q#','PRE'),['4','5','5','5','2']);assert.deepEqual(says('arduino','D13','SCK','13','A4','sda'),['23','23','','8','8']);
 assert.deepEqual(says('esp32','GPIO23','GND'),['12','1+30']);assert.deepEqual(says('seven','A','a'),['0','6']);assert.deepEqual(says('dc','+','-','−','2'),['0','1','1','1']);
 assert.throws(()=>chooseTerminals(part('hc85'),'A<B'),/9 o 16/);assert.throws(()=>chooseTerminals(part('npn'),'X'),/1 C, 2 B, 3 E/);
});
test('a circuit made of words is drawn, joins what it says and works as it should',()=>{
 const {project,byName}=buildProject({name:'Inversor',parts:inverter});assert.deepEqual(byName,[]);
 const top=topology(project),names=netNames(project),at=(ref,i)=>names.get(top.cp[project.components.find(c=>c.ref===ref).id][i]);
 assert.deepEqual([at('U1',0),at('U1',1),at('U1',4),at('R2',1),at('VN',0),at('VN',1)],['GND','N','OUT','OUT','GND','V-']);
 assert.deepEqual(checkCircuit(project).filter(i=>i.level!=='info'),[]);
 // Ten times larger and upside down.
 const r=simulate(project,{mode:'transient',duration:.002,steps:400}),out=top.cp[project.components.find(c=>c.ref==='RL').id][0],peak=Math.max(...r.series.map(s=>Math.abs(s.nodes[out])));assert.ok(Math.abs(peak-1)<.02,'pico '+peak);
 // No part is over another, and every wire goes along the grid.
 const boxes=project.components.filter(c=>c.type!=='netlabel').map(c=>[c.ref,componentBounds(c)]);
 for(const [a,p]of boxes)for(const [b,q]of boxes)if(a<b)assert.ok(p.x+p.w-4<=q.x||q.x+q.w-4<=p.x||p.y+p.h-4<=q.y||q.y+q.h-4<=p.y,`${a} sobre ${b}`);
 for(const w of project.wires)for(const p of w.points)assert.ok(p.x%10===0&&p.y%10===0);
});
test('all the mistakes of a request are told together, each with what to do',()=>{
 const bad=()=>buildProject({parts:[{ref:'R1',type:'resistencia',pins:['A','B']},{ref:'Q1',type:'npn',pins:['A','B']},{ref:'D1',type:'diode',part:'1N9999',pins:['A','B']},{ref:'C1',type:'capacitor',valor:1,pins:['A','GND']},{ref:'C1',type:'capacitor',pins:['A','GND']},{type:'ground',pins:['A']},{ref:'R9',type:'resistor',value:'mil',pins:['A','GND']},{ref:'R8',type:'resistor',pins:['A','red con espacios']}]});
 assert.throws(bad,error=>{for(const text of [/8 partes con problemas|7 partes con problemas/,/R1: no existe el tipo «resistencia».*resistor/,/Q1: pins trae 2 redes y tiene 3 terminales: 1 C, 2 B, 3 E/,/D1: no hay un 1N9999.*1N4148/,/C1: no tiene la propiedad valor/,/conectá los terminales a la red GND/,/R9: value: Valor inválido/,/R8: «red con espacios»/])assert.match(error.message,text);return true;});
 assert.throws(()=>buildProject({parts:[]}),/lista de partes/);
});
test('any example can be read as words and built again from them',()=>{
 const some=examples.filter((e,i)=>e.available!==false&&i%6===0&&!/^lab-cable/.test(e.id));assert.ok(some.length>50);
 for(const {id}of some){const p=loadExample(id),parts=describeParts(p).map(({program,part,...q})=>q),{project}=buildProject({name:id,parts});assert.deepEqual(joined(project),joined(p),id);}
});
test('a large circuit with its sheets keeps every connection',()=>{
 const p=validateProject(JSON.parse(fs.readFileSync(new URL('../dist/circuitos/fuente-conmutada-240w.circuitlab',import.meta.url),'utf8'))),parts=describeParts(p).map(({program,...q},i)=>({...q,sheet:'Hoja '+(1+Math.floor(i/40))})),{project}=buildProject({name:p.name,parts});
 assert.equal(project.pages.length,4);assert.deepEqual(joined(project),joined(p));
 for(const page of project.pages)assert.ok(project.components.some(c=>c.x>page.x&&c.x<page.x+page.w&&c.y>page.y&&c.y<page.y+page.h));
});
test('parts are added next to what they connect to, and only that changes',()=>{
 const before=loadExample('divider'),was=joined(before),r=before.components.find(c=>c.type==='resistor'),net=netNames(before).get(topology(before).cp[r.id][1]);
 const {project,refs}=addParts(before,[{type:'capacitor',value:'1u',pins:[r.ref+'.2','NUEVA']},{ref:'RX',type:'resistor',value:'2k2',pins:['NUEVA','GND']}]);
 const top=topology(project),of=(ref,i)=>top.cp[project.components.find(c=>c.ref===ref).id][i];assert.equal(of(refs[0],0),of(r.ref,1));assert.equal(of(refs[0],1),of('RX',0));assert.equal(of('RX',1),-1);assert.ok(net);
 assert.deepEqual(joined(removeParts(project,refs).project),was);assert.equal(before.components.length,loadExample('divider').components.length);
 assert.throws(()=>addParts(before,[{type:'resistor',pins:['R99.1','GND']}]),/R99|nombre de red/);
});
test('terminals are joined and let go one by one',()=>{
 const before=loadExample('rc'),{project,net}=connectPins(before,['R1.1','C1.1']);assert.ok(net);assert.equal(topology(project).cp[project.components.find(c=>c.ref==='R1').id].every((n,_,l)=>n===l[0]),true);
 assert.equal(connectPins(project,['R1.1','C1.1']).already,true);assert.throws(()=>connectPins(before,['R1.1']),/dos terminales/);assert.throws(()=>connectPins(before,['R1.7','C1.1']),/no tiene el terminal 7/);
 const free=disconnectPins(before,['R1.2']).project,top=topology(free),r=free.components.find(c=>c.ref==='R1'),c=free.components.find(c=>c.ref==='C1');assert.notEqual(top.cp[r.id][1],top.cp[c.id][0]);
 assert.deepEqual(joined(connectPins(free,['R1.2','C1.1']).project),joined(before));
});
test('random changes do what they say or refuse, and never touch another net',()=>{
 let seed=20261225;const random=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;},pick=l=>l[Math.floor(random()*l.length)],refusals=[];let done=0;
 for(const id of ['divider','rc','component-555','lab-ce-amp','bridge-full','component-arduino','component-l293d','logic'])for(let k=0;k<14;k++){
  const p=loadExample(id),parts=p.components.filter(c=>!drawing.has(c.type)),c=pick(parts),i=Math.floor(random()*terminalNames(c).length),pin=terminalTag(c,i),was=joined(p),rest=list=>list.map(l=>l.replace(/^GND /,'').split(',').filter(t=>t!==c.ref+':'+i).join()).filter(l=>l.includes(',')).sort();
  try{const a=addParts(p,[{type:'resistor',ref:'RZ',pins:[pin,'GND']}]).project;assert.deepEqual(joined(removeParts(a,['RZ']).project),was,id+' '+pin);done++;}catch(error){refusals.push(error.message);}
  try{assert.deepEqual(rest(joined(disconnectPins(p,[pin]).project)),rest(was),id+' '+pin);done++;}catch(error){refusals.push(error.message);}
  try{assert.deepEqual(joined(movePart(p,c.ref,{x:c.x+pick([-60,-20,40,100]),y:c.y+pick([-40,0,60])}).project),was);done++;}catch(error){refusals.push(error.message);}
 }
 assert.ok(done>280,`${done} cambios`);for(const text of refusals)assert.match(text,/tocar|lugar|espacio|apoyado/,text);
});
test('a part takes the name, the values and the model that it is given',()=>{
 const p=loadExample('rc'),renamed=renamePart({...p,simulation:{...p.simulation,channelA:'R1'}},'R1','RFILTRO').project;assert.ok(renamed.components.some(c=>c.ref==='RFILTRO'));assert.equal(renamed.simulation.channelA,'RFILTRO');assert.throws(()=>renamePart(p,'R1','C1'),/ya está en uso/);
 const q=setFields(part('npn'),{part:'2N3904',ratings:{maxPower:1}});assert.equal(q.part,'2N3904');assert.equal(q.ratings.maxPower,1);assert.throws(()=>setFields(part('npn'),{part:'IRF540N'}),/no hay un IRF540N de tipo npn/);assert.throws(()=>setFields(part('resistor'),{ratings:{maxVolts:1}}),/maxPower/);
 assert.throws(()=>setFields(part('arduino'),{firmware:'void setup( {}'}),/[Ll]ínea|esperaba/);assert.throws(()=>setFields(part('resistor'),{firmware:''}),/no lleva programa/);assert.equal(setFields(part('capacitor'),{esr:'20m'}).esr,.02);
});
test('the library says what is needed to use a type',()=>{
 const npn=describeType('npn');assert.deepEqual(npn.terminals,['C','B','E']);assert.ok(npn.parts.includes('2N3904')&&npn.limits.maxCurrent>0&&npn.properties.transitTime.means);
 assert.ok(searchTypes('comparador').some(t=>t.type==='comparator'));for(const {type}of catalog)if(!drawing.has(type))assert.ok(describeType(type).terminals,type);
});
test('a SPICE netlist opens as a schematic with wires',()=>{
 const {project,skipped}=importNetlist('Filtro\nV1 in 0 SIN(0 1 1k)\nR1 in out 1k\nC1 out 0 100n\nX1 a b algo\n.tran 1u 5m\n.end','Filtro');assert.deepEqual(skipped,['X1']);
 assert.deepEqual(project.components.filter(c=>!drawing.has(c.type)).map(c=>c.ref),['V1','R1','C1']);assert.ok(project.wires.length>=4);assert.equal(project.simulation.duration,.005);assert.equal(project.simulation.mode,'transient');assert.equal(joined(validateProject(project)).length,3);
});
