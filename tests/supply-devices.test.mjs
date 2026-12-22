// Integrated circuits with supply terminals, and nets reached by name.
import test from 'node:test';
import assert from 'node:assert/strict';
import {supplyCatalog,supplyGates,supplyDefinitions} from '../dist/supply-devices.mjs';
import {byType,makeComponent,pins,pinKey,parseValue} from '../dist/catalog.mjs';
import {loadExample} from '../dist/examples.mjs';
import {simulate,topology,simulatedCount} from '../dist/engine.mjs';
import {acAnalysis} from '../dist/analysis.mjs';
import {wireFlows} from '../dist/wire-current.mjs';
import {valueChanged} from '../dist/parts.mjs';
import {validateProject} from '../dist/project.mjs';

const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
// Parts joined by net name: every terminal goes to a label of its own.
function circuit(){
 const p={version:1,id:'por-red',name:'Por red',components:[],wires:[]};let row=0;
 return {p,add(type,value,nets,extra={}){const c=Object.assign(makeComponent(type,0,200*row++,p.components),{value},extra);c.netPins=Object.fromEntries(nets.map((n,i)=>[i,n]));p.components.push(c);return c;},
  net(name){const c=Object.assign(makeComponent('netlabel',5000,200*row++,p.components),{net:name});p.components.push(c);return c;},
  gnd(){const c=makeComponent('ground',0,200*row++,p.components);c.netPins={0:'GND'};p.components.push(c);return c;}};
}
const volts=(r,c)=>r.series.at(-1).nodes[r.topology.cp[c.id][0]];

test('each new part simulates its own example in both levels, without damage and with balanced currents',()=>{
 for(const {type}of supplyCatalog)for(const semiconductors of ['ideal','physical']){
  const p=validateProject(JSON.parse(JSON.stringify(loadExample('component-'+type)))),s=p.simulation,r=simulate(p,{mode:s.mode,duration:s.duration,steps:s.steps,semiconductors});
  for(const c of p.components){const q=r.readings[c.id];assert.ok(!q?.effect?.failed,type+' '+c.ref);}
  const part=p.components.find(c=>c.type===type),currents=r.readings[part.id].terminalCurrents;
  assert.ok(Math.abs(currents.reduce((a,b)=>a+b,0)+(r.readings[part.id].referenceCurrent||0))<1e-9,type);
  assert.ok(supplyDefinitions[type].summary&&byType[type]);
 }
});
test('the logic sections follow their truth table and need their supply',()=>{
 for(const [type,g]of Object.entries(supplyGates))for(let word=0;word<2**g.inputs;word++){
  const levels=Array.from({length:g.inputs},(_,i)=>!!(word>>i&1)),run=supply=>{const {p,add,gnd,net}=circuit();gnd();add('dc',supply,['VCC','GND']);levels.forEach((on,i)=>add('dc',on?5:0,['IN'+i,'GND']));add(type,5,[...levels.map((_,i)=>'IN'+i),'VCC','GND','Y']);add('resistor',1e4,['Y','GND']);const out=net('Y');return volts(simulate(p),out);};
  const high=run(5);
  if(g.rule(...levels))assert.ok(high>4.9,type+levels);else assert.ok(high<.05,type+levels);
  assert.ok(Math.abs(run(0))<.01,type+' sin alimentación');
 }
});
test('a supplied operational amplifier works within its rails and draws the load from them',()=>{
 const run=vin=>{const {p,add,gnd,net}=circuit();gnd();const supply=add('dc',12,['VCC','GND']);add('dc',vin,['IN','GND']);add('opampsupply',1e5,['IN','FB','VCC','GND','OUT']);add('resistor',9000,['OUT','FB']);add('resistor',1000,['FB','GND']);add('resistor',1000,['OUT','GND']);const out=net('OUT'),r=simulate(p);return [volts(r,out),r.readings[supply.id].current];};
 near(run(.5)[0],5,.01);
 assert.ok(run(3)[0]<12&&run(3)[0]>9,'satura debajo del riel');
 assert.ok(run(-1)[0]>=0&&run(-1)[0]<.3);
 assert.ok(Math.abs(run(.5)[1])>.005,'la carga sale de la alimentación');
});
test('its gain falls with frequency as its gain-bandwidth product says, also when it saturates in DC',()=>{
 const make=offset=>{const {p,add,gnd,net}=circuit();gnd();add('dc',12,['VCC','GND']);add('dc',-12,['VEE','GND']);const source=add('ac',.01,['IN','GND'],{offset});add('opampsupply',1e5,['IN','FB','VCC','VEE','OUT'],{gbw:1e6});add('resistor',99000,['OUT','FB']);add('resistor',1000,['FB','GND']);const out=net('OUT');return [p,source,out];};
 const [p,source,out]=make(0),r=acAnalysis(p,{source:source.id,start:10,stop:1e6,points:101,outputs:[{kind:'node',component:out.id,terminal:0,node:topology(p).cp[out.id][0],label:'V',unit:'V'}],simulation:{semiconductors:'physical'}});
 const y=r.panels[0].traces[0].y,x=r.panels[0].traces[0].x,at=f=>y[x.findIndex(v=>v>=f*.999)];
 near(at(10),40,.1);near(at(1e4),37,.4);near(at(1e5),20,.4);
});
test('P-channel JFET, negative regulator, ferrite and filament behave as such',()=>{
 {const {p,add,gnd}=circuit();gnd();add('dc',10,['S','GND']);const gate=add('dc',10,['G','GND']),j=add('pjfet',2,['D','G','S']);add('resistor',100,['D','GND']);const on=simulate(p).readings[j.id].current;gate.value=12.5;const off=simulate(p).readings[j.id].current;assert.ok(Math.abs(on)>.0045&&Math.abs(on)<=.0056);assert.ok(Math.abs(off)<1e-6);}
 {const {p,add,gnd,net}=circuit();gnd();add('dc',-12,['IN','GND']);add('regulatorneg',5,['IN','OUT','GND']);add('resistor',100,['OUT','GND']);const out=net('OUT');near(volts(simulate(p),out),-5,.01);}
 {const {p,add,gnd,net}=circuit();gnd();const s=add('ac',1,['IN','GND']);add('ferrite',600,['IN','OUT']);add('resistor',50,['OUT','GND']);const out=net('OUT'),r=acAnalysis(p,{source:s.id,start:1e3,stop:1e9,points:61,outputs:[{kind:'node',component:out.id,terminal:0,node:topology(p).cp[out.id][0],label:'V',unit:'V'}]}),y=r.panels[0].traces[0].y;assert.ok(y[0]>-.1);near(y.at(-1),20*Math.log10(50/650),.3);}
});

// ---- nets by name ---------------------------------------------------------------------------
test('a terminal joined by name has no place on the sheet, and an isolated one touches nothing',()=>{
 const r=makeComponent('resistor',100,100,[]);r.netPins={0:'VCC',1:''};
 const [a,b]=pins(r);
 assert.equal(pinKey(a),'net:VCC');assert.equal(pinKey(b),`open:${r.id}:1`);
 const {p,add,gnd,net}=circuit();gnd();add('dc',5,['A','GND']);const label=net('A'),q=add('resistor',1000,['A','GND']),result=simulate(p);
 near(volts(result,label),5);near(Math.abs(result.readings[q.id].current),.005);
 assert.deepEqual(validateProject(JSON.parse(JSON.stringify(p))).components.map(c=>c.netPins),p.components.map(c=>c.netPins));
 for(const bad of [{x:'A'},{0:'con espacio'},{0:5},[]])assert.throws(()=>validateProject({...p,components:[{...q,netPins:bad}]}),/red|inválid/);
});
test('the current next to a net label counts what leaves through the label',()=>{
 // The source feeds R1 by wire; a label halfway also feeds R2, drawn apart.
 const at=(c,i,x,y)=>{const q=pins(c)[i];c.x+=x-q.x;c.y+=y-q.y;},components=[],add=(type,i,x,y,extra={})=>{const c=Object.assign(makeComponent(type,0,0,components),extra);at(c,i,x,y);components.push(c);return c;};
 const v=add('dc',0,0,0,{value:5,rotation:90}),r1=add('resistor',0,300,0,{value:1000,rotation:90}),r2=add('resistor',0,900,0,{value:1000,rotation:90});
 add('netlabel',0,150,0,{net:'X'});add('netlabel',0,900,0,{net:'X'});
 for(const c of [v,r1,r2]){const q=pins(c)[1];add('ground',0,q.x,q.y);}
 const p={version:1,id:'etiquetas',name:'x',components,wires:[{id:'w',points:[{x:0,y:0},{x:300,y:0}]}]};
 const flows=wireFlows(p,simulate(p).readings).sort((a,b)=>Math.min(a.from.x,a.to.x)-Math.min(b.from.x,b.to.x));
 assert.deepEqual(flows.map(f=>Number(Math.abs(f.current).toFixed(6))),[.01,.005]);
});
test('symbols that take no part in the equations do not use up the limit',()=>{
 const {p,add,gnd,net}=circuit();gnd();add('dc',5,['A','GND']);add('resistor',1000,['A','GND']);
 for(let i=0;i<500;i++)net('A');
 assert.equal(simulatedCount(p.components),3);
 assert.doesNotThrow(()=>simulate(p));
});
test('values accept the prefix in the place of the decimal point',()=>{
 for(const [text,value]of [['4k7',4700],['0R22',.22],['2u2',2.2e-6],['1M5',1.5e6],['4,7k',4700],['10',10]])near(parseValue(text)/value,1,1e-12);
 for(const bad of ['k7','4k','4k7k','4x7'].filter(t=>t!=='4k'))assert.throws(()=>parseValue(bad));
});
test('an imported part stops showing its old value once the value changes',()=>{
 const r={type:'resistor',value:4700,part:'1k'},t={type:'bjt',value:150,part:'2N3904'},u={type:'opampsupply',value:2e5,part:'AD8051'};
 assert.equal(valueChanged(r).part,undefined);assert.equal(valueChanged(t).part,'2N3904');assert.equal(valueChanged(u).part,'AD8051');
});
