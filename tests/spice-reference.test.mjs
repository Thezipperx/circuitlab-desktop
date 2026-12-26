// The same netlist here and in ngspice: what is imported gives what it gave there, and what is exported gives there what
// it gives here. Skipped where ngspice is not installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ngspice,version} from './ngspice.mjs';
import {importNetlist} from '../dist/spice-import.mjs';
import {netlist,leftOut,spiceNodes,spiceFormula} from '../dist/spice-export.mjs';
import {compileExpression} from '../dist/expression.mjs';
import {simulate} from '../dist/engine.mjs';
import {validateProject} from '../dist/project.mjs';
import {normalizeSimulation} from '../dist/settings.mjs';
import {examples,loadExample} from '../dist/examples.mjs';

const only={skip:!ngspice&&'no está instalado ngspice'},deck=text=>'Prueba\n'+text+'\n.end';
const run=(p,more={})=>{const s=p.simulation;return simulate(p,{mode:s.mode==='transient'?'transient':'dc',duration:s.duration,steps:s.steps,initialConditions:s.initialConditions,semiconductors:'physical',integration:'gear2',timestep:'adaptive',temperature:27,faults:false,...more});};
/** How far each node of ours is from the reference, as a part of what it moves. An edge can be a little before or after. */
function apart(p,result,value,nodes=null){
 const s=p.simulation,moves=s.mode==='transient',slack=s.duration/800,rows=moves?result.series.filter(r=>!r.synthetic&&r.time>0&&r.time<s.duration*.998):result.series.slice(-1),out={};
 spiceNodes(p).forEach((name,k)=>{if(nodes&&!nodes.includes(name.toLowerCase()))return;let sum=0,low=Infinity,high=-Infinity;for(const r of rows){const t=moves?r.time:undefined,near=moves?[value(name,t),value(name,Math.max(0,t-slack)),value(name,t+slack)]:[value(name)],a=Math.min(...near),b=Math.max(...near),v=r.nodes[k],d=v<a?a-v:v>b?v-b:0;sum+=d*d;low=Math.min(low,near[0]);high=Math.max(high,near[0]);}out[name]=Math.sqrt(sum/rows.length)/Math.max(high-low,Math.abs(high),Math.abs(low),1e-2);});
 return out;
}
// Some copies of ngspice come without POLY, the old ones cannot repeat a current, and one gives up on a bridge that floats.
const brings=(reference,key)=>!/MIF-ERROR|unknown parameter \(r\)|Timestep too small|singular/i.test(reference[key].log)||Object.values(reference[key].vectors)[0]?.length>2;

test(`las fuentes que se importan dan la misma señal que en ngspice${version?' ('+version+')':''}`,only,async()=>{
 const signals=['PULSE(2 5 0 1n 1n 0.5m 1m)','PULSE(0 5 0.2m 0.1m 0.1m 0.3m 1m)','PULSE(0 5 0.2m 1u 1u 0.3m)','PULSE(0 5 0 1n 1n 0.2m 0.5m 2)','PULSE(-1 1 -0.25m 0.5m 0.5m 1p 1m)','PULSE(5 -1 0.1m 1n 1n 0.3m 1m)','PULSE(0 5 1.2m 10u 10u 0.1m 0.25m)','PULSE(0 5 0.8m 1n 1n 0.4m 1m)','SIN(1 2 1k)','SIN(1 2 1k 0.3m 500 30)','SIN(0 2 2k 0.5m)','DC 1 SIN(0 2 1k)','SIN(0 2 1k 0 0 90)','PWL(0 0 0.5m 5 1M 1)','PWL(0 0 0.5m 5 1m 0) r=0','PWL(0 0 0.2m 1 0.5m 5) r=0.2m td=0.1m','PWL(0.5m 3 1m 5)','EXP(0 5 0.2m 0.1m 1m 0.2m)','SFFM(0 1 5k 2 1k)','DC 5','3','AC 1 0 SIN(0 1 1k)','DC 2 AC 1 PULSE(0 5 0 1n 1n 0.5m 1m)'],decks={};
 for(const kind of ['V','I'])for(const signal of signals)for(const how of ['.tran 2u 2m 0 2u','.op'])decks[`${kind} ${signal} ${how}`]=deck(`${kind}1 a 0 ${signal}\nR1 a 0 1\n${how}`);
 // ngspice 45 takes the two frequencies of SFFM the other way round. Without modulation, it is the carrier that is seen.
 const reference=await ngspice({...decks,order:deck('V1 a 0 SFFM(0 1 5k 0 1k)\nR1 a 0 1\n.tran 2u 2m 0 2u')}),usual=Math.abs(reference.order.value('a',5e-5)-1)<.05;
 for(const [key,text]of Object.entries(decks)){if(!brings(reference,key)||/SFFM/.test(key)&&!usual)continue;const {project,skipped,notes}=importNetlist(text),p=validateProject(project);assert.deepEqual(skipped,[],key);assert.equal(notes.length,/ r=0\.2m/.test(key)?1:0,key+': '+notes);for(const [node,error]of Object.entries(apart(p,run(p),reference[key].value,['a'])))assert.ok(error<2e-3,`${key}: ${node} se aparta ${(error*100).toFixed(3)} %`);}
});
const circuits={
 'diodos y rectificador':['b','V1 a 0 SIN(0 10 50)\nD1 a b DM\nR1 b 0 1k\nC1 b 0 10u\n.model DM D(IS=1e-14 RS=.5 N=1)\n.tran 20u 40m uic',2e-3],
 'NPN con sustrato y área':['c b','VCC vcc 0 12\nRB vcc b 470k\nRC vcc c 1k\nQ1 c b 0 0 QX 2\n.model QX NPN(BF=150 IS=1e-14)\n.op',2e-3],
 // The Early effect takes here the voltage between collector and emitter, as books do.
 'PNP con efecto Early':['c','VCC vcc 0 12\nRB b 0 470k\nRC c 0 1k\nQ1 c b vcc QP\n.model QP PNP(BF=80 IS=1e-14 VAF=50)\n.op',1.5e-2],
 'MOSFET con su ancho y su largo':['d','VDD v 0 10\nVG g 0 3\nRD v d 1k\nM1 d g 0 0 MM W=100u L=2u\n.model MM NMOS(VTO=1 KP=100u LAMBDA=0.02)\n.op',2e-3],
 'JFET':['d s','VDD v 0 15\nRD v d 2k\nRS s 0 500\nRG g 0 1meg\nJ1 d g s JN\n.model JN NJF(VTO=-3 BETA=1m)\n.op',2e-3],
 'subcircuitos con parámetros':['out','.param base=2k\nV1 in 0 10\nX1 in out DIV r1=3k\nX2 out 0 CAR\nRL out 0 1meg\n.subckt DIV a b PARAMS: r1=1k r2={2*r1}\nR1 a m {r1}\nR2 m b {r2}\nR3 b 0 {r2/2}\n.ends\n.subckt CAR p q\nR1 p n {base}\nXI n q UNO\n.ends\n.subckt UNO p q\nR1 p q {base*1.5}\n.ends\n.op',1e-4],
 'fuentes controladas':['e g h f','V1 a 0 2\nR1 a x 1k\nVS x 0 0\nE1 e 0 a 0 -3\nRe e 0 1k\nG1 0 g a 0 2m\nRg g 0 1k\nH1 h 0 VS 500\nRh h 0 1k\nF1 0 f VS 4\nF2 0 f VS 1\nF3 0 f V1 2\nRf f 0 1k\n.op',1e-3],
 'fuentes por fórmula':['o p q r s','V1 a 0 3\nV2 b 0 4\nB1 o 0 V=V(a)*V(b)+1\nRo o 0 1k\nB2 0 p I=V(a,b)*1m\nRp p 0 1k\nE3 q 0 VALUE={sqrt(V(a)*V(a)+V(b)*V(b))}\nRq q 0 1k\nVm c 0 0\nRm a c 1k\nB4 r 0 V=I(Vm)*1000\nRr r 0 1k\nB5 s b V=2*V(a)\nRs s 0 1k\n.op',1e-3],
 'interruptor con histéresis':['o','V1 a 0 PULSE(0 5 0 1u 1u 0.5m 1m)\nV2 v 0 12\nR1 v o 100\nS1 o 0 a 0 SW1\n.model SW1 SW(VT=2.5 VH=0.5 RON=1 ROFF=1meg)\n.tran 2u 3m 0 2u uic',2e-3],
 'bobinas acopladas':['s','V1 a 0 SIN(0 10 1k)\nR1 a p 10\nL1 p 0 10m\nL2 s 0 40m\nK1 L1 L2 0.98\nR2 s 0 1k\n.tran 1u 4m 0 1u uic',2e-3],
 'cargas iniciales':['a b','C1 a 0 1u IC=5\nR1 a 0 1k\nL1 b 0 10m IC=0.1\nR2 b 0 10\n.tran 5u 5m uic',2e-3],
 // The macromodel that manufacturers publish for an amplifier.
 'macromodelo de un 741':['o x','VCC p 0 15\nVEE n 0 -15\nV1 i 0 SIN(0 0.5 1k)\nR1 x 0 1k\nR2 o x 9k\nRL o 0 2k\nX1 i x p n o UA741\n.subckt UA741 1 2 3 4 5\nC1 11 12 4.664E-12\nC2 6 7 20.00E-12\nDC 5 53 DX\nDE 54 5 DX\nDLP 90 91 DX\nDLN 92 90 DX\nDP 4 3 DX\nEGND 99 0 POLY(2) (3,0) (4,0) 0 .5 .5\nFB 7 99 POLY(5) VB VC VE VLP VLN 0 10.61E6 -10E6 10E6 10E6 -10E6\nGA 6 0 11 12 137.7E-6\nGCM 0 6 10 99 2.574E-9\nIEE 10 4 DC 10.16E-6\nHLIM 90 0 VLIM 1K\nQ1 11 2 13 QX\nQ2 12 1 14 QX\nR2 6 9 100.0E3\nRC1 3 11 7.957E3\nRC2 3 12 7.957E3\nRE1 13 10 2.740E3\nRE2 14 10 2.740E3\nREE 10 99 19.69E6\nRO1 8 5 150\nRO2 7 99 150\nRP 3 4 18.11E3\nVB 9 0 DC 0\nVC 3 53 DC 2.600\nVE 54 4 DC 2.600\nVLIM 7 8 DC 0\nVLP 91 0 DC 25\nVLN 0 92 DC 25\n.MODEL DX D(IS=800.0E-18)\n.MODEL QX NPN(IS=800.0E-18 BF=62.50)\n.ENDS\n.tran 5u 2m 0 5u',2e-3],
};
test('los circuitos que se importan dan las mismas tensiones que en ngspice',only,async()=>{
 const reference=await ngspice(Object.fromEntries(Object.entries(circuits).map(([key,[,text]])=>[key,deck(text)])));let compared=0;
 for(const [key,[nodes,text,most]]of Object.entries(circuits)){if(!brings(reference,key))continue;compared++;const {project,skipped}=importNetlist(deck(text)),p=validateProject(project);assert.deepEqual(skipped,[],key);const found=apart(p,run(p),reference[key].value,nodes.split(' '));assert.equal(Object.keys(found).length,nodes.split(' ').length,key);for(const [node,error]of Object.entries(found))assert.ok(error<most,`${key}: ${node} se aparta ${(error*100).toFixed(3)} %`);}
 assert.ok(compared>=Object.keys(circuits).length-1);
});
// Why these are not the same there, and how much they may differ: a core that saturates is not exported, an island of
// blocked diodes floats, the ringing of a tank depends on the step, and the edges of a converter ring.
const loose={'limit-coil':.05,'bridge-filtered':.5,'lab-lc-tank':.12,'limit-bjt':.03,'lab-buck':.03};
test('los ejemplos que se exportan enteros dan en ngspice lo mismo que acá, y al abrirlos otra vez también',{...only,timeout:240000},async()=>{
 const list=[],decks={};for(const {id}of examples){const p=loadExample(id);if(leftOut(p).length||!p.components.some(c=>!['ground','note','netlabel'].includes(c.type)))continue;p.simulation=normalizeSimulation(p.simulation||{});p.simulation.steps=Math.max(1000,p.simulation.steps);list.push([id,p]);decks[id]=netlist(p).replace(/\n\.(tran|op)/,'\n.options reltol=1e-4 abstol=1e-10 vntol=1e-7 method=gear maxord=2\n.$1');}
 assert.ok(list.length>=77,'se exportan enteros '+list.length);const reference=await ngspice(decks),wrong=[];let compared=0;
 for(const [id,p]of list){
  const ours=run(p);if(brings(reference,id)&&++compared)for(const [node,error]of Object.entries(apart(p,ours,reference[id].value)))if(!(error<(loose[id]??.01)))wrong.push(`${id}: en ngspice ${node} se aparta ${(error*100).toFixed(2)} %`);
  const {project,skipped}=importNetlist(netlist(p)),q=validateProject(project);if(skipped.length)wrong.push(`${id}: al abrirlo faltan ${skipped}`);q.simulation=normalizeSimulation({...q.simulation,steps:p.simulation.steps});const again=run(q),at=new Map(spiceNodes(q).map((n,i)=>[n.toLowerCase(),i])),times=again.series.map(r=>r.time);
  const value=(node,t)=>{const k=at.get(node.toLowerCase());if(t===undefined)return again.series.at(-1).nodes[k];let low=0,high=times.length-1;while(high-low>1){const middle=(low+high)>>1;if(times[middle]<=t)low=middle;else high=middle;}const a=again.series[low],b=again.series[high];return a.nodes[k]+(b.nodes[k]-a.nodes[k])*Math.max(0,Math.min(1,(t-a.time)/(b.time-a.time||1)));};
  for(const [node,error]of Object.entries(apart(p,ours,value)))if(!(error<(loose[id]??.005)))wrong.push(`${id}: al abrirlo ${node} se aparta ${(error*100).toFixed(2)} %`);
 }
 assert.deepEqual(wrong,[]);assert.ok(compared>=list.length-2,'se compararon '+compared);
});
test('una fórmula vale lo mismo escrita para SPICE',only,async()=>{
 const values={v1:3.7,v2:-2.3,t:0},formulas=['limit(v1*2,-1,1)','if(v1>v2,3,v2)','v1>0&&v2<5?v1^2:-v2','v1<0||v2!=2','atan2(v1,v2)','atan2(-v1,2)','round(v1)+round(-2.6)','v1%2','v2%2','sign(v2)*max(v1,v2)','v1**2-2^3','-v1^2','!(v1>5)','exp(v2)+ln(v1)+log10(v1)','abs(v2)*sqrt(v1)-tanh(v1)','int(v2)+floor(v2)+ceil(v2)','pwr(v2,2)+uramp(v2)+u(v1)','sin(v1)*cos(v2)+min(v1,v2,1)'];
 const reference=await ngspice(Object.fromEntries(formulas.map(f=>[f,deck(`V1 a 0 ${values.v1}\nV2 b 0 ${values.v2}\nB1 o 0 V=${spiceFormula(f,{v1:'V(a)',v2:'V(b)',t:'time'})}\nR1 o 0 1k\n.op`)])));
 for(const f of formulas){const wanted=compileExpression(f,['v1','v2','t'])(values),there=reference[f].value('o');assert.ok(Math.abs(wanted-there)<1e-6*Math.max(1,Math.abs(wanted)),`${f}: ${wanted} acá y ${there} en ngspice`);}
});
