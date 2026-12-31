import {countsCycles,nextMicrocontrollerEventTime,processorAt,usesBus} from './microcontroller.mjs';
import {maximumCaptureSteps,LONGEST} from './sampling.mjs';
import {resistanceAt} from './controls.mjs';
import {byType,pins,pinKey,gateTypes,format} from './catalog.mjs';
import {ratingsOf} from './ratings.mjs';
import {wireCurrents,wireGraph} from './wire-current.mjs';
import {settle} from './device-core.mjs';
import {FlatCircuit,voltageTypes,basicTypes} from './flat-circuit.mjs';
import {boardSpecs} from './mcu-board.mjs';
import {nextProtocolEventTime,protocolFrameActive,stripSignalBounds} from './led-strips.mjs';
import {LinearSolver,SingularMatrixError,OutOfRangeError} from './solver.mjs';
import {fluxOf,hasBody,thermalVoltage} from './semiconductors.mjs';
import {sourceLevel,startLevel,nextCorner,slopeStep,jumpsBack,cycleOf} from './sources.mjs';
import {proSequential} from './pro-devices.mjs';
import {supplySampled,opampDamping} from './supply-devices.mjs';
import {logicChips,logicSequential,seedLogic} from './logic-devices.mjs';
import {switchingTypes,switchingFrequency,switchingEdges} from './power-devices.mjs';
import {controllerTiming,controllerSwitching,edgeOscillators} from './converter-control.mjs';
import {Trail} from './trail.mjs';
import {crossingMargins,changedOutput,delayedTypes,hastyTypes,triggered} from './crossings.mjs';
import {busTypes,nextBusEvent} from './bus-devices.mjs';
import {panelEventTypes,nextPanelEvent} from './panel-devices.mjs';
import {withCables,cableEffects} from './cables.mjs';
import {Recorder,rowsOf,EVENT,EDGE,SYNTHETIC,PEAK,CROWDED,THIN} from './packed-series.mjs';
import {withFidelity,ACCURACY} from './fidelity.mjs';
import {disturbance,disturbanceEdge,disturbanceStep,followed,reachOf} from './interference.mjs';
const referenceTypes=['dc','battery','ac','pulse','clock','logic','funcgen'];
// Horizontal and vertical wire segments, found by the row or column they lie on.
export function segmentIndex(wires){
 const rows=new Map(),columns=new Map(),put=(map,at,entry)=>{const list=map.get(at);if(list)list.push(entry);else map.set(at,[entry]);};
 for(const wire of wires)for(let i=1;i<wire.points.length;i++){const a=wire.points[i-1],b=wire.points[i];if(a.x===b.x)put(columns,a.x,{low:Math.min(a.y,b.y),high:Math.max(a.y,b.y),a,wire});else if(a.y===b.y)put(rows,a.y,{low:Math.min(a.x,b.x),high:Math.max(a.x,b.x),a,wire});}
 const none=[];
 return {touching(p,visit){for(const s of columns.get(p.x)||none)if(p.y>=s.low&&p.y<=s.high)visit(s);for(const s of rows.get(p.y)||none)if(p.x>=s.low&&p.x<=s.high)visit(s);}};
}
const returnName=/^(?:[ADPS]?GND(?:[_-]?\w*)?|\w+[_-]GND|0V|VSS)$/i;
export function topology(project,{automaticReference=true}={}){
 const {components,wires}=withCables(project),ids=new Map(),keys=[],parent=[],points=[];
 const id=p=>{const k=pinKey(p);let i=ids.get(k);if(i===undefined){i=keys.length;ids.set(k,i);keys.push(k);parent.push(i);points.push(p);}return i;};
 const find=i=>{while(parent[i]!==i)i=parent[i]=parent[parent[i]];return i;};
 const join=(a,b)=>{parent[find(a)]=find(b);};
 // Terminals first, then wire vertices: this order numbers the nodes.
 const terminals=components.map(c=>pins(c).map(id));
 for(const w of wires)for(let i=0;i<w.points.length;i++){const p=id(w.points[i]);if(i)join(id(w.points[i-1]),p);}
 // A terminal or a vertex lying on a wire joins it. Pure crossings are not junctions.
 const segments=segmentIndex(wires);
 for(let i=0;i<points.length;i++)if(points[i].key===undefined)segments.touching(points[i],s=>join(i,id(s.a)));
 const labelled=new Map(),grounds=[];
 components.forEach((c,i)=>{if(c.type==='ground')grounds.push(terminals[i][0]);if(c.type!=='netlabel')return;const name=String(c.net||c.ref);if(labelled.has(name))join(labelled.get(name),terminals[i][0]);else labelled.set(name,terminals[i][0]);});
 for(const [name,point]of labelled){const named=ids.get('net:'+name);if(named!==undefined)join(named,point);}
 if(!grounds.length&&!automaticReference)throw Error('Agregá GND o activá la referencia automática.');
 let at=components.findIndex(c=>c.type==='ground');
 // Boards name their returns GND_P or AGND: the one with most labels is a better zero than a terminal of the first source.
 if(at<0){const uses=new Map();components.forEach((c,i)=>{if(c.type!=='netlabel'||!returnName.test(c.net||''))return;const u=uses.get(c.net);if(u)u.n++;else uses.set(c.net,{i,n:1});});at=[...uses.values()].reduce((best,u)=>u.n>best.n?u:best,{i:-1,n:0}).i;}
 if(at<0)at=components.findIndex(c=>referenceTypes.includes(c.type));
 if(at<0)at=terminals.findIndex(list=>list.length);
 if(at<0)throw Error('El esquema está vacío.');
 const refPin=grounds.length||components[at].type==='logic'?0:terminals[at].length>1?1:0,reference={automatic:!grounds.length,component:components[at].ref,terminal:refPin+1,...(components[at].type==='netlabel'?{net:String(components[at].net||components[at].ref)}:{})};
 for(const point of grounds)join(point,terminals[at][refPin]);
 if(ids.has('reference:'))join(ids.get('reference:'),terminals[at][refPin]);
 if(grounds.length&&ids.has('net:GND'))join(ids.get('net:GND'),grounds[0]);
 const ground=find(terminals[at][refPin]),nodes=[],nodeIndex=new Map([[ground,-1]]);
 for(let i=0;i<keys.length;i++){const root=find(i);if(!nodeIndex.has(root)){nodeIndex.set(root,nodes.length);nodes.push(keys[i]);}}
 const index=p=>{const i=ids.get(pinKey(p));return i===undefined?undefined:nodeIndex.get(find(i));};
 return {nodes,cp:Object.fromEntries(components.map((c,i)=>[c.id,terminals[i].map(t=>nodeIndex.get(find(t)))])),index,reference};
}
const calibratedTypes=new Set(['rgbstrip','ws2812','ws2811','wscontroller',...Object.keys(boardSpecs),'darlington']);
const dampedTypes=new Set(['opampsupply','regulator','lm317','lm35','l293d','uln2003','npnbias','pnpbias','buckreg',...Object.keys(boardSpecs).filter(t=>boardSpecs[t].regulator?.input)]);
const wsReceivers=new Set(['ws2812','ws2811']);
const sampledTypes=new Set(['ws2811','hc14','dff','counter','adc','cd4017','hc595','hc165',...Object.keys(boardSpecs),'wscontroller','ws2812',...proSequential,...supplySampled,...logicSequential,...busTypes]);
// Controllers set their frequency with the resistor and capacitor connected to them.
function withTiming(components,top){
 if(!components.some(c=>controllerSwitching.includes(c.type)))return components;
 const parts=components.filter(c=>['resistor','pot','capacitor','electrolytic'].includes(c.type));
 return components.map(c=>{
  if(!controllerSwitching.includes(c.type))return c;const ns=top.cp[c.id];
  const between=(kind,a,b)=>{let sum=0;for(const q of parts){const cap=q.type==='capacitor'||q.type==='electrolytic';if(cap!==(kind==='capacitor'))continue;const m=top.cp[q.id].slice(0,2);if(!m.includes(ns[a])||m[0]===m[1]||b!==undefined&&!m.includes(ns[b]))continue;const v=q.type==='pot'?q.value*(q.position??.5):q.value;sum+=cap?v:1/v;}return sum?kind==='capacitor'?sum:1/sum:null;};
  const timing=controllerTiming(c,between);return timing?{...c,...timing}:c;
 });
}
// A transmitter elsewhere in the diagram cannot certify an external GPIO
// signal. Follow passive signal paths and regenerated DOUT tails, avoiding
// shared power/ground rails when attributing the event-resolution diagnostic.
function protocolInputsWithAgenda(cs,top){
 const strips=cs.filter(c=>wsReceivers.has(c.type)),sources=cs.filter(c=>c.type==='wscontroller'||boardSpecs[c.type]),blocked=new Set([-1]);
 for(const c of [...strips,...sources]){const ns=top.cp[c.id];const board=boardSpecs[c.type];if(board){for(const i of [...board.powerPins,...board.groundPins])blocked.add(ns[i]);}else{blocked.add(ns[0]);blocked.add(ns[wsReceivers.has(c.type)?2:1]);}}
 const graph=new Map(),connect=(a,b)=>{if(blocked.has(a)||blocked.has(b))return;if(!graph.has(a))graph.set(a,new Set());if(!graph.has(b))graph.set(b,new Set());graph.get(a).add(b);graph.get(b).add(a);};
 for(const c of cs){const ns=top.cp[c.id];if(['resistor','ldr','thermistor','fuse','lamp','capacitor','electrolytic','inductor','diode','schottky','zener','led','connector','switch','button','pot'].includes(c.type))for(let i=1;i<ns.length;i++)connect(ns[0],ns[i]);else if(c.type==='dip')for(let i=0;i<3;i++)connect(ns[i*2],ns[i*2+1]);}
 const reachable=new Set(),pending=sources.flatMap(c=>boardSpecs[c.type]?Object.values(boardSpecs[c.type].gpioToTerminal).map(i=>top.cp[c.id][i]):[top.cp[c.id][2]]);
 while(pending.length){const node=pending.pop();if(blocked.has(node)||reachable.has(node))continue;reachable.add(node);for(const other of graph.get(node)||[])pending.push(other);for(const c of strips)if(top.cp[c.id][1]===node)pending.push(top.cp[c.id][3]);}
 return new Set(strips.filter(c=>reachable.has(top.cp[c.id][1])).map(c=>c.id));
}
// A source sharing only one attachment node with the measured branch cannot
// energize that branch. Check whether an active source bridges the two regions
// reachable from the meter terminals without passing through the other terminal.
function resistanceEnergization(cs,top,chargeOf,stateOf){
 const sourcePins=c=>{const ns=top.cp[c.id];return gateTypes.includes(c.type)||['opamp','comparator'].includes(c.type)?[ns.at(-1),-1]:['counter','mux','seven','adc','cd4017','hc595','hc165'].includes(c.type)?[...ns,-1]:ns;};
 const electricalGroups=(c,dc)=>{const ns=sourcePins(c);switch(c.type){case 'cd4051':return [ns.slice(0,9),ns.slice(9)];case 'contactor':return Array.from({length:6},(_,i)=>ns.slice(i*2,i*2+2));case 'relay':return [ns.slice(0,2),ns.slice(2)];case 'dip':return [ns.slice(0,2),ns.slice(2,4),ns.slice(4,6)];case 'optocoupler':return [ns.slice(0,2),ns.slice(2)];case 'transformer':return dc||(c.coupling??.999)===0?[ns.slice(0,2),ns.slice(2)]:[ns];default:return [ns];}};
 const regionsByMode=new Map();
 const regionsFor=dc=>{if(regionsByMode.has(dc))return regionsByMode.get(dc);const graph=new Map(),edges=(a,b)=>{if(!graph.has(a))graph.set(a,new Set());if(!graph.has(b))graph.set(b,new Set());graph.get(a).add(b);graph.get(b).add(a);};
  for(const c of cs){if(['ohmmeter','voltmeter','probe','ground'].includes(c.type))continue;for(const ns of electricalGroups(c,dc))for(let i=1;i<ns.length;i++)edges(ns[0],ns[i]);}
  const reach=(start,blocked)=>{const found=new Set([start]),pending=[start];while(pending.length){const n=pending.pop();for(const other of graph.get(n)||[])if(other!==blocked&&!found.has(other)){found.add(other);pending.push(other);}}return found;};
  const regions=new Map(cs.filter(c=>c.type==='ohmmeter').map(c=>{const [p,n]=top.cp[c.id];return [c.id,p===n?null:[reach(p,n),reach(n,p)]];}));regionsByMode.set(dc,regions);return regions;
 };
 return (meter,time,dc,x)=>{const region=regionsFor(dc).get(meter.id);if(!region)return false;const [a,b]=region;
  for(const c of cs){let active=false;
   if(['dc','battery','logic','current','isource'].includes(c.type))active=c.value!==0;
   else if(['ac','pulse','clock','funcgen'].includes(c.type))active=dc?sourceLevel(c,time,true)!==0:c.value!==0||(c.offset||0)!==0;
   else if(['pwl','threephase','mains','cell','solarcell'].includes(c.type))active=true;
   // MCU value is a nominal rating. Its regulators/GPIO use energy from its
   // connected supply, whose real source or stored history is checked here.
   else if(gateTypes.includes(c.type)||['opamp','comparator','counter','mux','seven','adc','cd4017','hc595','hc165'].includes(c.type))active=(c.value||c.rail||0)>0;
   else if(c.type==='ohmmeter')active=c.id!==meter.id&&(c.testCurrent??.001)>0;
   else if(!dc&&['capacitor','electrolytic','inductor'].includes(c.type))active=Math.abs(chargeOf(c))>1e-12;
   else if(!dc&&['relay','relay2','relaylatch','transformer','transformer2','motor','crystal','speaker','motorac','motor3ac','contactor','solenoid','actuator'].includes(c.type)){const state=stateOf(c);active=(state.currents||[]).some(i=>Math.abs(i)>1e-12)||['coilCurrent','primaryCurrent','secondaryCurrent','omega','current','capacitorVoltage','parallelVoltage','velocity'].some(field=>Math.abs(state[field]||0)>1e-12);}
   let groups=electricalGroups(c,dc);
   if(c.type==='optocoupler'){const ns=top.cp[c.id],v=pin=>ns[pin]<0?0:x[ns[pin]]||0;active=(c.value||0)>0&&v(0)-v(1)>(c.forwardVoltage??1.2);groups=[ns.slice(2)];}
   if(['relay','contactor'].includes(c.type))groups=[top.cp[c.id].slice(0,2)];
   // Uncoupled windings cannot transfer stored energy to each other. Activity
   // in the primary must not invalidate a passive, zero-current secondary.
   if(!dc&&c.type==='transformer'&&c.coupling===0){const state=stateOf(c);groups=groups.filter((_,i)=>Math.abs(state[i===0?'primaryCurrent':'secondaryCurrent']||0)>1e-12);}
   if(!active)continue;for(const ns of groups)for(let i=0;i<ns.length;i++)for(let j=i+1;j<ns.length;j++)if(ns[i]!==ns[j]&&(a.has(ns[i])&&b.has(ns[j])||a.has(ns[j])&&b.has(ns[i])))return true;
  }return false;
 };
}
// Seed only clock levels that ideal sources determine at the real initial time.
// No capacitor, inductor, latch or mechanical state is advanced by this probe.
function initialClockLevels(cs,top,devices,time){
 const known=new Map([[-1,0]]),sources=cs.filter(c=>['dc','battery','ac','pulse','clock','logic','ammeter','funcgen','pwl'].includes(c.type));
 for(let pass=0;pass<=sources.length;pass++){let changed=false;for(const c of sources){const ns=top.cp[c.id],[p,n]=c.type==='logic'?[ns[1],ns[0]]:ns,value=sourceLevel(c,time,false);if(known.has(n)&&!known.has(p)){known.set(p,known.get(n)+value);changed=true;}else if(known.has(p)&&!known.has(n)){known.set(n,known.get(p)-value);changed=true;}}if(!changed)break;}
 const indicesByType={dff:{clock:1,ground:7,supply:6},counter:{clock:0,ground:3},adc:{clock:2,ground:3},cd4017:{clock:0,inhibit:1,ground:4,supply:3},hc595:{clock:1,latchClock:2,ground:6,supply:5},hc165:{clock:9,inhibit:10,ground:13,supply:12}};
 for(const c of cs){const ns=top.cp[c.id];if(!logicChips[c.type]?.step&&!logicChips[c.type]?.timing)continue;const n=logicChips[c.type].inputs.length,supply=known.get(ns[n]),base=known.get(ns[n+1]);if(supply===undefined||base===undefined||!(supply-base>.5))continue;devices[c.id]={...(devices[c.id]||{}),...seedLogic(c,k=>known.has(ns[k])?known.get(ns[k])-base>(supply-base)/2:undefined)};}
 for(const c of cs){const indices=indicesByType[c.type];if(!indices)continue;const ns=top.cp[c.id],clock=ns[indices.clock],ground=ns[indices.ground],supply=indices.supply===undefined?undefined:ns[indices.supply];if(!known.has(clock)||!known.has(ground)||supply!==undefined&&!known.has(supply))continue;const base=known.get(ground),rail=supply===undefined?c.value:known.get(supply)-base,level=pin=>rail>0&&known.get(ns[pin])-base>rail/2,seed={...(devices[c.id]||{}),clock:level(indices.clock)};
  for(const field of ['inhibit','latchClock'])if(indices[field]!==undefined&&known.has(ns[indices[field]]))seed[field]=level(indices[field]);
  if(c.type==='hc165'&&seed.inhibit!==undefined)seed.clock=seed.clock||seed.inhibit;devices[c.id]=seed;
 }
}
function iterationDamping(parts,x,candidate){
 const at=(vector,node)=>node<0?0:vector[node]||0;
 let damping=1;
 for(const {c,ns}of parts){
  if(c.type==='npnbias'||c.type==='pnpbias'){const s=c.type==='npnbias'?1:-1,before=s*(at(x,ns[0])-at(x,ns[2])),after=s*(at(candidate,ns[0])-at(candidate,ns[2]));if(before>.02&&after<0)damping=Math.min(damping,before*.7/(before-after));}
  else if(c.type==='buckreg')damping=Math.min(damping,opampDamping({value:1000},c.value-at(x,ns[4])+at(x,ns[2]),c.value-at(candidate,ns[4])+at(candidate,ns[2])));
  else if(c.type==='opampsupply')damping=Math.min(damping,opampDamping(c,at(x,ns[0])-at(x,ns[1]),at(candidate,ns[0])-at(candidate,ns[1])));
  else if(['regulator','lm317','lm35','l293d'].includes(c.type)){
   const ground=c.type==='l293d'?8:c.type==='lm35'?1:2,sourcePin=c.type==='l293d'?7:0,before=at(x,ns[sourcePin])-at(x,ns[ground]),after=at(candidate,ns[sourcePin])-at(candidate,ns[ground]),low=c.type==='l293d'?0:c.type==='lm35'?.2:c.dropout??2,target=c.type==='l293d'?2*(c.saturationVoltage??1.2):c.type==='lm35'?c.value*(c.temperature??25):c.value,high=low+target;
   if(before<low&&after>high||before>high&&after<low)damping=Math.min(damping,(low+target/2-before)/(after-before));
  }else if(c.type==='uln2003'){
   const ground=ns[7],sat=c.saturationVoltage??.9;
   for(let channel=0;channel<7;channel++){
    const driven=at(x,ns[channel])-at(x,ground)>(c.inputThreshold??1.2),before=at(x,ns[8+channel])-at(x,ground),after=at(candidate,ns[8+channel])-at(candidate,ground);
    // Keep a Newton overshoot inside the active region while approaching it.
    // Near its boundary allow a full crossing, including externally forced
    // negative/zero VCE. Otherwise damping can falsely pin the answer at Vsat.
    if(driven&&before>sat+1e-8&&after<sat)damping=Math.min(damping,(sat+(before-sat)/2-before)/(after-before));
   }
  }else if(boardSpecs[c.type]?.regulator?.input){
   const board=boardSpecs[c.type],ground=ns[board.groundTerminal],feed=ns[board.regulator.input],rail=ns[board.supplyTerminal],before=at(x,feed)-at(x,ground),after=at(candidate,feed)-at(candidate,ground),target=v=>Math.min(3.3,Math.max(0,v-1)),gap=target(before)-(at(x,rail)-at(x,ground)),nextGap=target(after)-(at(candidate,rail)-at(candidate,ground));
   // VIN regulation and delivered current have different Jacobians on either
   // side of these boundaries. Resolve crossings without changing either law.
   if((before<4.3&&after>4.3||before>4.3&&after<4.3)||Math.abs(gap)>1e-8&&Math.abs(nextGap)>1e-8&&gap*nextGap<0)damping=Math.min(damping,.5);
  }
 }
 return damping;
}
// Drawing aids and parts with no model do not add work to the solver.
export function simulatedCount(components){let grounds=0;return components.filter(c=>!['note','netlabel','kicadpart','block'].includes(c.type)&&(c.type!=='ground'||!grounds++)).length;}
// A schematic brought from KiCad may hold hundreds of nets between parts with no model. They
// stay out of the equations and have no reading.
function activeNodes(components,whole){
 const plain=x=>{const out=new Array(whole.nodes.length);for(let i=0;i<out.length;i++)out[i]=x[i];return out;};
 // Nor does a wire that hangs from nothing.
 const foreign=components.some(c=>c.type==='kicadpart'),used=new Set(components.flatMap(c=>foreign&&['kicadpart','netlabel','note','ground'].includes(c.type)?[]:whole.cp[c.id]));used.delete(-1);
 if(used.size===whole.nodes.length)return {top:whole,expand:plain,active:null};
 const kept=[...used].sort((a,b)=>a-b),position=new Map(kept.map((node,i)=>[node,i]));
 return {active:kept,top:{...whole,nodes:kept.map(n=>whole.nodes[n]),cp:Object.fromEntries(Object.entries(whole.cp).map(([id,list])=>[id,list.map(n=>position.get(n)??-1)]))},expand:x=>{const all=Array(whole.nodes.length).fill(null);kept.forEach((node,i)=>{all[node]=x[i];});return all;}};
}
// What only depends on the drawing. Whoever asks several times for a project that it never changes, as the
// calculation of a live picture does, says so with `kept`, and then it is worked out once.
const setups=new WeakMap();
// Whoever asks for a time and waits for it gets the noise of outside followed for this many times more cycles.
const LONG_PURSUIT=200;
function setupOf(project,automaticReference,kept){
 const known=kept?setups.get(project):null;if(known?.automaticReference===automaticReference)return known;
 if(simulatedCount(project.components)>400)throw Error('El motor admite hasta 400 componentes por circuito.');if(project.components.some(c=>typeof c.type!=='string'||!Object.hasOwn(byType,c.type)))throw Error('Componente desconocido');
 const unsupported=project.components.filter(c=>byType[c.type]?.model==='symbol'&&c.type!=='kicadpart');if(unsupported.length)throw Error(`Sin modelo de simulación: ${unsupported.map(c=>c.ref+' ('+c.name+')').join(', ')}. Podés usarlos en esquemas, pero retiralos para simular.`);
 const circuit=withCables(project),whole=topology(circuit,{automaticReference}),{top,expand,active}=activeNodes(circuit.components,whole),cs=withTiming(circuit.components,top).map(settle),vs=cs.filter(c=>voltageTypes.includes(c.type)),size=top.nodes.length+vs.length;
 const setup={automaticReference,whole,top,expand,active,cs,vs,size,limits:cs.map(ratingsOf),stateKey:JSON.stringify({cp:top.cp,types:cs.map(c=>c.type),size}),wires:kept?wireGraph(project):undefined,moments:kept?new Map():null};
 if(kept)setups.set(project,setup);return setup;
}
/** What the wires of a circuit stood in the samples of a capture, and what there is to say of those that carried too much. */
export function cableReport(project,rows,readings,graph){
 const cables=rows.length&&project.wires.some(w=>w.cable)?cableEffects(project,rows,rows.filter(r=>!r.synthetic)):new Map(),overloads=[...cables].filter(([,e])=>e.rms>e.limit).map(([id,{rms,limit}])=>({id,rms,limit}));
 // Ampacity is checked only for wires with a declared limit.
 const flows=wireCurrents(project,readings,graph),wireEffects=Object.fromEntries(project.wires.map(w=>cables.has(w.id)?[w.id,{...cables.get(w.id),cable:true,overloaded:cables.get(w.id).rms>cables.get(w.id).limit}]:[w.id,{current:flows[w.id],limit:w.maxCurrent||null,overloaded:!!w.maxCurrent&&flows[w.id]!==null&&flows[w.id]>w.maxCurrent}]));
 return {wireEffects,overloads,warnings:overloads.map(o=>overloadText(project,o))};
}
export const overloadText=(project,{id,rms,limit},when='')=>`Cable ${project.wires.findIndex(w=>w.id===id)+1}${when}: ${format(Number(rms.toPrecision(3)),'A')} eficaces superan los ${format(Number(limit.toPrecision(2)),'A')} que admite su sección.`;
export function simulate(project,{mode='dc',duration=.02,steps=400,initialState=null,faults=true,automaticReference=true,captureEvents=false,compactCapture=false,resolutionWarning=null,integration='gear2',semiconductors='ideal',initialConditions='zero',temperature=27,initialGuess=null,linearize=false,own=[],timestep='fixed',accuracy='normal',heating=false,typical=false,cables:wiring='drawn',packed=false,kept=false,onProgress=null,long=false,jumped=false,pieceSteps=0,onPiece=null,lastResort=true,follow=null}={}){
 project=withFidelity(project,{typical,cables:wiring},kept);if(!Object.hasOwn(ACCURACY,accuracy))throw Error('Precisión desconocida');const finer=ACCURACY[accuracy];
 if(!['fixed','adaptive'].includes(timestep))throw Error('Paso temporal desconocido');if(!Number.isFinite(temperature)||temperature<-55||temperature>175)throw Error('Usá una temperatura entre −55 y 175 °C.');if(!['gear2','trapezoidal','euler'].includes(integration))throw Error('Método de integración desconocido');if(!['ideal','physical'].includes(semiconductors))throw Error('Nivel de semiconductores desconocido');if(!['zero','op'].includes(initialConditions))throw Error('Condición inicial desconocida');if(!['dc','transient'].includes(mode))throw Error('Análisis desconocido');if(!Number.isFinite(duration)||duration<=0||duration>(long?LONGEST:10))throw Error(`La duración debe estar entre 0 y ${long?LONGEST:10} segundos.`);if(!Number.isInteger(steps)||steps<2||steps>maximumCaptureSteps)throw Error('Usá entre 2 y 64 000 muestras de captura.');
 const setup=setupOf(project,automaticReference,kept),{whole,top,expand,active,size,limits,stateKey,wires,moments}=setup,N=top.nodes.length;
 // A capture starts with what its sources give at that instant. Their value at rest is for the operating point.
 const resting=mode==='transient'&&setup.cs.some(c=>c.dcValue!==undefined),cs=resting?setup.cs.map(c=>c.dcValue===undefined?c:{...c,dcValue:startLevel(c)}):setup.cs,vs=resting?cs.filter(c=>voltageTypes.includes(c.type)):setup.vs;
 const physical=semiconductors==='physical',adaptive=timestep==='adaptive'&&mode==='transient',floatingNodes=new Set(),warnings=[],series=[];if(resolutionWarning)warnings.push(resolutionWarning);
 // The terminals of a board that share their net with another part: a serial port drives only those.
 const users=new Map();if(cs.some(c=>boardSpecs[c.type]))for(const c of cs)if(c.type!=='netlabel')for(const n of new Set(top.cp[c.id]))users.set(n,(users.get(n)||0)+1);
 const attachedTerminals=c=>boardSpecs[c.type]?top.cp[c.id].map(n=>n<0||users.get(n)>1):null;
 // Where it starts: from rest, or from where another capture of the same circuit ended.
 const resume=mode==='transient'&&initialState?.key===stateKey,startTime=resume?initialState.time:0,saved=name=>Object.assign(Object.create(null),resume?kept?initialState[name]:structuredClone(initialState[name]||{}):{}),history=saved('history'),integrator=saved('integrator'),devices=saved('devices'),damage=saved('damage');
 if(!resume)for(const c of cs)if(Number.isFinite(c.ic)&&c.ic!==0&&['capacitor','electrolytic','inductor'].includes(c.type))history[c.id]=c.type==='inductor'&&c.coreSaturation>0?fluxOf(c.ic,c.coreSaturation):c.ic;
 const outputDt=duration/steps;if(!(outputDt>0))throw Error('Paso temporal fuera de rango.');
 if(mode==='transient'&&!resume)initialClockLevels(cs,top,devices,startTime);
 // The current that each winding starts with.
 if(!resume&&mode==='transient')for(const c of cs)if(['transformer','transformer2'].includes(c.type)&&(c.primaryIc||c.secondaryIc||c.secondaryIc2))devices[c.id]=c.type==='transformer'?{primaryCurrent:c.primaryIc||0,secondaryCurrent:c.secondaryIc||0}:{currents:[c.primaryIc||0,c.secondaryIc||0,c.secondaryIc2||0]};
 const savedGrid=resume?initialState.timeGrid:null,grid=savedGrid?.dt===outputDt&&Number.isFinite(savedGrid.origin)&&Number.isSafeInteger(savedGrid.ticks)&&savedGrid.ticks>=0&&Math.abs(savedGrid.origin+savedGrid.ticks*outputDt-startTime)<=4*Number.EPSILON*Math.max(1,Math.abs(startTime))?savedGrid:{origin:startTime,dt:outputDt,ticks:0},sampleTime=i=>grid.origin+(grid.ticks+i)*outputDt;
 const maxIterations=120+cs.filter(c=>gateTypes.includes(c.type)||byType[c.type].model==='dynamic').length;
 const isStrip=c=>wsReceivers.has(c.type),busy=cs.filter(c=>c.type==='wscontroller'||isStrip(c)),hasController=busy.some(c=>c.type==='wscontroller'),hasBus=cs.some(c=>busTypes.includes(c.type)),boards=cs.filter(c=>boardSpecs[c.type]);
 const agendaMCU=boards.length>0&&(captureEvents||busy.length>0||hasBus||boards.some(c=>usesBus(c,attachedTerminals(c)))),protocolMode=mode==='transient'&&(busy.length>0||agendaMCU||hasBus),protocolReactive=hasController&&cs.some(c=>['capacitor','electrolytic','inductor','relay','transformer','motor','crystal','speaker','motorac','motor3ac','contactor','solenoid','actuator'].includes(c.type)),protocolInputs=hasController||agendaMCU?protocolInputsWithAgenda(cs,top):new Set();
 // What every iteration asks about each part, worked out once.
 const parts=cs.map((c,i)=>({c,ns:top.cp[c.id],attached:attachedTerminals(c),esr:c.esr>0&&['capacitor','electrolytic'].includes(c.type)?c.esr:0,held:c.icHeld===1&&mode==='transient'&&initialConditions==='op'&&['capacitor','electrolytic'].includes(c.type)?c.ic||0:null,level:c.icHeld===1&&Number.isFinite(c.icLevel)?c.icLevel:null,core:c.type==='inductor'&&c.coreSaturation>0?c.coreSaturation:0,winding:c.type==='inductor'&&c.windingResistance>0?c.windingResistance:0,body:['nmos','pmos'].includes(c.type)&&hasBody(c),transit:!physical?0:['nmos','pmos'].includes(c.type)?hasBody(c)&&c.bodyTransit>0?c.bodyTransit:0:c.transitTime>0?c.transitTime:0,stores:physical&&['npn','pnp'].includes(c.type)&&(c.transitTime>0||c.reverseTransitTime>0),delay:physical&&c.type==='comparator'&&c.delay>0?c.delay:0,extended:!basicTypes.has(c.type),physical:physical&&!calibratedTypes.has(c.type),events:isStrip(c)?protocolInputs.has(c.id):hasController,meter:c.type==='ohmmeter',sampled:sampledTypes.has(c.type),resistance:resistanceAt(c,temperature),onResistance:limits[i].onResistance||.5,moving:0,emf:0}));
 const linear=new LinearSolver(size),flat=new FlatCircuit({parts,nodes:N,sources:vs,linear,physical,temperature,vt:thermalVoltage(temperature),integration,adaptive,faults,limits,followsEdges:agendaMCU,energized:(...at)=>meterEnergized(...at),warnings,moments,tolerance:.02*finer,heating}),{charges,wear}=flat;if(resume&&initialState.warmth)flat.warmFrom(initialState.warmth);
 parts.forEach((part,i)=>{const {id}=part.c;if(id in devices)part.state=devices[id];if(id in damage)wear.load(i,damage[id]);});charges.load(history,integrator);flat.watchFailures();
 const previous=flat.previous;if(resume)previous.set(initialState.solution);else if(Array.isArray(initialGuess)&&initialGuess.length===size)previous.set(initialGuess);
 const broken=part=>faults&&wear.failed[part.index]!==0,stateOf=part=>part.state||{},partsOf=choose=>parts.filter(part=>choose(part.c)),at=node=>node<0?0:previous[node];
 const partById=new Map(parts.map(part=>[part.c.id,part])),meterEnergized=resistanceEnergization(cs,top,c=>charges.value[flat.charge[partById.get(c.id).index]]||0,c=>stateOf(partById.get(c.id)));
 const protocolParts=partsOf(c=>c.type==='wscontroller'||isStrip(c)),protocolSources=partsOf(c=>c.type==='wscontroller'),microcontrollers=partsOf(c=>boardSpecs[c.type]),busParts=partsOf(c=>busTypes.includes(c.type)),panelParts=partsOf(c=>panelEventTypes.has(c.type)),dampedParts=partsOf(c=>dampedTypes.has(c.type)),plainDiodes=partsOf(c=>['diode','schottky'].includes(c.type)),chips=parts.filter(part=>part.extended);
 const hasSampled=cs.some(c=>sampledTypes.has(c.type));let restartIntegration=!resume||jumped,lastSourceTime=startTime,dt=outputDt;
 // What comes from outside: a small capacitance from its source to the nodes and a voltage along the cables.
 const outside=mode==='transient'?cs.filter(c=>c.type==='emi'):[],pursued=long?duration/LONG_PURSUIT:duration,noises=outside.filter(c=>followed(c,pursued)),entry=noises.length?reachOf(noises,cs,top.cp,pins):{nodes:[],cables:new Map()},exposed=parts.filter(part=>entry.cables.has(part.c.id)).map(part=>({part,fields:entry.cables.get(part.c.id)}));
 flat.expose(noises,entry.nodes,exposed);
 const expose=time=>{flat.jumps=noises.map(c=>c.value*(disturbance(c,time)-disturbance(c,time-dt)));for(const {part,fields}of exposed)part.emf=fields.reduce((sum,f)=>sum+f.volts*disturbance(noises[f.index],time),0);};
 const terminalNames=node=>cs.flatMap(c=>top.cp[c.id].map((n,i)=>n===node?c.ref+'.'+(i+1):null).filter(Boolean));
 // The free pole of a relay or the idle side of an isolator is not a mistake: nothing else is there.
 const unusedSide=node=>{const users=cs.filter(c=>top.cp[c.id].includes(node));return users.length===1&&top.cp[users[0].id].length>=4;};
 const diagnoseFloating=node=>{const out=Error('Circuito singular: nodo sin referencia en '+terminalNames(node).join(', ')+'. Conectá ese tramo al resto del circuito o a GND.');out.components=cs.filter(c=>top.cp[c.id].includes(node)).map(c=>c.id);return out;};
 const diagnoseSingular=error=>{const k=error.unknown-N,c=vs[k],same=c?vs.filter(o=>o!==c&&new Set([...top.cp[o.id].slice(0,2),...top.cp[c.id].slice(0,2)]).size<=2):[],names=[c?.ref,...same.map(o=>o.ref)].filter(Boolean),out=Error('Circuito singular: '+(names.length>1?names.join(' y ')+' son fuentes ideales en paralelo o forman un lazo sin resistencia.':(names[0]||'una fuente')+' queda en cortocircuito o forma un lazo de fuentes ideales.'));out.components=[c?.id,...same.map(o=>o.id)].filter(Boolean);return out;};
 // The sources that jump, and those that bend when the steps follow them.
 const jumping=cs.filter(c=>['pulse','clock'].includes(c.type)||['funcgen','isource'].includes(c.type)&&c.waveform===1),sawteeth=adaptive?cs.filter(c=>['funcgen','isource'].includes(c.type)&&c.waveform===3):[],lines=cs.filter(c=>c.type==='pwl'||c.type==='isource'&&c.waveform===9),jagged=lines.filter(jumpsBack);
 const sourceEdge=(a,b)=>{for(const c of jagged)if(cycleOf(c,a)!==cycleOf(c,b))return true;for(const c of jumping)if(sourceLevel(c,a,false)!==sourceLevel(c,b,false))return true;for(const c of sawteeth){const f=c.frequency||100,o=(c.phase||0)/360+.5,wait=c.delay>0?c.delay:0;if(Math.floor(Math.max(0,a-wait)*f+o)!==Math.floor(Math.max(0,b-wait)*f+o))return true;}for(const c of noises)if(disturbanceEdge(c,a,pursued)<=b)return true;return false;};
 // Thresholds. A step that goes past a crossing is not accepted: another one ends right before it, and a
 // tiny one goes through. The result of the crossing then starts at its instant.
 const carriers=cs.filter(c=>c.type==='ac'||['funcgen','isource'].includes(c.type)&&[0,2,3].includes(c.waveform??0));
 // Too many cycles to follow each one: then only the oscillators are worth it.
 const few=long||carriers.reduce((n,c)=>n+duration*(c.frequency||100),0)<=20000;
 const watched=adaptive?parts.map(part=>({part,margins:crossingMargins(part.c)})).filter(w=>w.margins&&(few||w.part.c.type==='555')).map(w=>({...w,always:triggered(w.part.c),tries:[],jumps:[],found:[],skip:[],last:[],era:-1,pins:null,state:null,before:null,slope:null})):[];
 // A clocked part sees what the others had one step before. A short step after each change makes a chain
 // of them settle at once, as nanoseconds are here, instead of one sample per stage.
 const clocked=partsOf(c=>sampledTypes.has(c.type)&&!boardSpecs[c.type]&&!busTypes.includes(c.type)&&!isStrip(c)&&c.type!=='wscontroller'),chained=adaptive&&clocked.length>1,CHAIN=256;
 const locating=watched.length>0||chained||adaptive&&cs.some(c=>hastyTypes.has(c.type));
 let hurried=0,soon=false,crossingWidth=0,landing=null,opened=resume,opening=null,crossed=false,delayed=false,marginsEra=-1,marginsTime=0,elapsed=0;
 const TRIES=20,JUMPS=3;
 const newSpan=(from,target)=>{hurried=0;for(const w of watched){w.tries.length=0;w.skip.length=0;}crossingWidth=Math.max((target-from)/1000,64*Number.EPSILON*Math.abs(target));if(!(landing>from))landing=null;if(!opened){opened=true;landing=opening=from+crossingWidth/2;}};
 // The distances of a part to its thresholds at the start of the step, and how fast they were moving.
 const refresh=w=>{
  w.era=flat.era;w.last.length=0;w.slope=null;const {part}=w,{state}=part;if(w.before!==null&&w.state===state&&flat.same(part,w.pins,previous))return;
  const old=w.before;w.pins=flat.pins(part);w.state=state;w.before=w.margins(w.pins,state||{});if(old&&elapsed>0)w.slope=w.before.map((m,i)=>(m-old[i])/elapsed);
 };
 // Null if the step can be accepted; otherwise the instant where it has to end.
 const shortened=(x,time)=>{
  // Parts that switch on the frozen solution are judged on it: once they switch, feedback may take the
  // input back to where it was.
  let best=Infinity,found=null;crossed=delayed=false;if(marginsEra!==flat.era){marginsEra=flat.era;const from=time-dt;elapsed=from-marginsTime;marginsTime=from;}
  for(const w of watched){
   const {part}=w;if(broken(part))continue;
   if(w.era!==flat.era)refresh(w);
   const y=part.sampled&&flat.sample||x;if(w.last.length===0&&flat.same(part,w.pins,y))continue; // it sees nothing new
   const {before}=w,after=w.margins(flat.pins(part,y),stateOf(part));
   for(let i=0;i<before.length;i++){
    const a=before[i],b=after[i],longer=w.last[i]; // the attempt from this same start that went too far
    if(longer&&a*b>0){
     // It did not get any closer: the input jumps later on, and what moves it has its own instant.
     // A ramp covers its share of the way even if crossing makes the input jump, as in an oscillator.
     if(!w.skip[i]&&Math.abs(b-a)<.1*Math.abs(a)*dt/longer.dt){w.skip[i]=true;w.jumps[i]=(w.jumps[i]||0)+1;}
     continue;
    }
    if(!(a*b<=0)||a===0||w.skip[i])continue;
    const still=longer&&Math.abs(b)>.5*Math.abs(longer.b); // it moved at the very beginning of the step
    if(dt<=crossingWidth){
     // Only what was looked for counts: the edges between chips have tiny steps of their own.
     if(longer||time===landing){crossed=true;if(delayedTypes.has(part.c.type))delayed=true;}
     if(still&&Math.abs(a)>.1*Math.abs(b))w.jumps[i]=(w.jumps[i]||0)+1;else if(longer){w.found[i]=true;w.jumps[i]=0;}continue;
    }
    // An input that only ever jumps, as those between chips, is not worth more attempts. But a part that answers
    // one step late has to see the jump right where the step starts, or its answer would wait for the whole step.
    if(!w.always&&!w.found[i]&&w.jumps[i]>=JUMPS&&(w.jumps[i]=w.jumps[i]+1)%64){if(!longer&&delayedTypes.has(part.c.type)){w.last[i]={b,dt};const share=.9*crossingWidth/dt;if(share<best){best=share;found={w,i};}}continue;}
    if((w.tries[i]||0)>=TRIES)continue;
    w.last[i]={b,dt};
    // The slope of the last step tells where the crossing is when what follows it pushes the input away.
    const ramp=-a/(w.slope?.[i]*dt),secant=Math.abs(a)/(Math.abs(a)+Math.abs(b)),share=ramp>secant&&ramp<1&&!still?ramp:Math.min(secant,still?.125:1);if(share<best){best=share;found={w,i};}
   }
  }
  if(!found)return null;
  const from=time-dt,end=from+best*dt,edge=crossingWidth/4;found.w.tries[found.i]=(found.w.tries[found.i]||0)+1;
  if(end-edge>from+edge){landing=end+edge;return end-edge;}
  landing=null;return Math.min(end+edge,from+crossingWidth);
 };
 // Newton's method from the approximation `x`. `restless` is the node that moved the most in a run that failed.
 const RESCUED=200;let lateRun=0,closing=false,lastChance=0,x=flat.room(),stride=Infinity,runaway=null,gshunt=0,gmin=0,strayWorks=false,strayRun=0,restless=-1;
 let spare=new Float64Array(parts.length).fill(NaN),other=spare.slice();
 const iterate=()=>{
  const attempts=stride<Infinity?Math.max(maxIterations,400):maxIterations;let older=null,trial=null,tries=0,quiet=false;flat.shunt=gshunt+gmin;
  for(let iter=0;iter<attempts;iter++){
   flat.trial=trial;let limited=flat.stamp(x);const next=linear.solveStamped(flat.b,flat.room(x,older));
   // When a bridge commutates, a diode that has to give way drags the gate drives with it. After a
   // few plain iterations, settle first which diodes conduct, with everything else in its place.
   if(iter>=5&&tries<8&&plainDiodes.length){
    const fresh=spare;let flips=false;
    for(const {index,ix:[p,n]}of plainDiodes){const was=trial===null?x[p]-x[n]:trial[index],now=next[p]-next[n];fresh[index]=now;if(was>.3!==now>.3&&Math.abs(now-was)>1)flips=true;}
    if(flips){trial=fresh;[spare,other]=[other,spare];tries++;continue;}
   }
   // A solution found with trial voltages still has to repeat itself with its own.
   if(trial!==null)limited=true;trial=null;tries=0;
   let damping=dampedParts.length?iterationDamping(dampedParts,x,next):1;
   if(stride<Infinity){if(closing&&iter>100)stride*=.95;let longest=0;for(let i=0;i<N;i++){const d=Math.abs(next[i]-x[i]);if(d>longest)longest=d;}if(longest>stride)damping=Math.min(damping,stride/longest);}
   // Two pieces of a law can send the solution to each other for ever. Halving the jump lands
   // between them, and after a few halvings on the piece that holds the answer.
   else if(iter>=14&&older){let jump=0,back=0;for(let i=0;i<N;i++){const d=Math.abs(next[i]-x[i]),e=Math.abs(next[i]-older[i]);if(d>jump)jump=d;if(e>back)back=e;}if(jump>1e-7&&back<.2*jump||jump>1e-3&&iter>=40)damping=Math.min(damping,.5);}
   if(iter>=12)older=x;
   let delta=0;if(damping<1)for(let i=0;i<size;i++)next[i]=x[i]+damping*(next[i]-x[i]);for(let i=0;i<size;i++){const d=Math.abs(next[i]-x[i]);if(d>delta)delta=d;}
   if(iter===attempts-1){restless=0;for(let i=1;i<N;i++)if(Math.abs(next[i]-x[i])>Math.abs(next[restless]-x[restless]))restless=i;}
   x=next;if(damping!==1||limited)continue;if(delta<1e-7)return true;
   // High gain next to a high voltage leaves rounding noise above the absolute limit. Two rounds in a
   // row at that level mean that there is nothing left to correct.
   if(delta<1e-4){let largest=0;for(let i=0;i<size;i++){const v=Math.abs(x[i]);if(v>largest)largest=v;}if(delta<2e-8*largest){if(quiet)return true;quiet=true;}else quiet=false;}else quiet=false;
   // The gain inside a chip multiplies that noise. After thirty rounds it does not get any smaller.
   // A part that floats behind an isolated supply does not either, but there it has a cure.
   if(iter>=30&&delta<2e-5){if(flat.islands===null&&flat.isolate())continue;return true;}
  }
  return false;
 };
 // An iteration that runs away is a failed attempt, not the end: the recovery below may still solve it.
 const newton=()=>{try{return iterate();}catch(error){if(!(error instanceof OutOfRangeError))throw error;runaway=error;return false;}};
 // A plain Newton run solves almost everything. Otherwise recover in the same
 // order as SPICE: shunt a floating node, then gmin stepping, then source stepping.
 const restart=()=>{x=flat.room();x.set(previous);flat.forgetJunctions();};
 const guarded=()=>{try{return newton();}catch(error){if(!(error instanceof SingularMatrixError))throw error;if(error.unknown>=N)throw diagnoseSingular(error);if(!cs.some(c=>['capacitor','electrolytic'].includes(c.type)&&top.cp[c.id].includes(error.unknown))&&!unusedSide(error.unknown))throw diagnoseFloating(error.unknown);floatingNodes.add(error.unknown);gshunt=1e-12;restart();return newton();}};
 // Circuits with strong feedback can bounce between two states for ever. The last recovery walks
 // there in short steps instead.
 const walk=()=>{for(const step of [2,.25]){restart();stride=step;try{if(newton())return true;}finally{stride=Infinity;}}return false;};
 // A chip that asks for more than its supply can give settles in the last millivolts, where its current fades: between with and
 // without it, every stride of the walk goes past that. Strides that get shorter and shorter end up there.
 const close=()=>{restart();closing=true;stride=1;try{return newton();}finally{closing=false;stride=Infinity;}};
 const stepping=()=>{for(let g=1e-2;g>=1e-13;g/=10){gmin=g;const ok=newton();if(!ok)break;}gmin=0;if(newton())return true;if(walk())return true;if(!flat.dc)return false;restart();for(let k=1;k<=20;k++){flat.scale=k/20;const from=x.slice();if(newton())continue;x=from;stride=.25;const ok=newton();stride=Infinity;if(!ok){flat.scale=1;return false;}}flat.scale=1;return true;};
 // The operating point of a circuit with several loops may need a finer way than one of a tenth at a time: each part of it
 // that fails goes back to the last solution and is walked in shorter steps. Only for what nothing above has solved.
 const descend=()=>{
  const stuck=restless;restart();gmin=1e-2;let good=null,last=gmin,ratio=10;
  for(let tries=0;tries<150;tries++){
   let ok=false;try{ok=newton();}catch(error){if(!(error instanceof SingularMatrixError))throw error;}
   if(ok){if(gmin===0)return true;good=x.slice();last=gmin;if(tries)ratio=Math.min(10,ratio**1.5);}
   else{ratio=ratio**.25;if(!good||ratio<1.0005)break;}
   x=flat.room();x.set(good);flat.forgetJunctions();gmin=last/ratio;if(gmin<1e-13)gmin=0;
  }
  restless=stuck;return false;
 };
 // An island behind blocked junctions is held by leakages smaller than the rounding of its own
 // branches. One picofarad per node, only in the steps that need it, gives it a definite voltage.
 const held=()=>{if(flat.dc)return false;restart();flat.stray=1e-12/dt;try{return strayWorks=newton()||walk();}finally{flat.stray=0;}};
 // The island stays afloat for a while: the next steps go straight to what worked.
 const guess=()=>{if(strayRun>0){strayRun--;if(held())return true;restart();}if(guarded())return true;if(flat.islands===null&&flat.isolate()){restart();if(guarded())return true;}if(!strayWorks||!held())return false;strayRun=30;return true;};
 // Solves the circuit at `time`, a step of `physicalDt` after the last accepted one, and accepts it. If the
 // step goes past a threshold it leaves everything as it was and returns the instant where it has to end.
 const run=(time,dc,physicalDt=outputDt)=>{
  dt=physicalDt;if(!dc&&noises.length)expose(time);const restarted=restartIntegration;if(!dc&&sourceEdge(lastSourceTime,time))restartIntegration=true;
  // Near the threshold of a supply that is dying, a chip that lets go lifts it and one that takes current sinks it: neither of
  // the two is a solution. A real one goes on and off; here it does so from one step to the next, only where nothing else works.
  if(flat.late&&(dc||--lateRun<0))flat.decideLate(false);
  flat.begin(time,dc,dt,restartIntegration);x=flat.room();x.set(previous);runaway=null;flat.sample=null;flat.hold=!dc&&hasSampled;
  for(let phase=flat.hold?0:1;phase<2;phase++){
   let converged=guess();if(!converged){restart();let lost=null;try{converged=stepping();}catch(error){if(!dc||!(error instanceof SingularMatrixError))throw error;lost=error;}finally{gmin=0;flat.scale=1;}
    if(!converged&&dc)try{converged=descend();}finally{gmin=0;}if(!converged&&lost)throw lost;}
   if(!converged)converged=held();
   // A shorter step comes first: only the shortest one, or one that cannot be shortened, gets here. The steps that follow it do too for a while.
   const last=lastResort&&(dc||lastChance);if(!converged&&last)converged=close();
   if(!converged&&last&&!dc&&!flat.late){flat.decideLate(true);lateRun=30;restart();converged=guess();if(!converged){restart();try{converged=stepping();}finally{gmin=0;flat.scale=1;}}if(!converged)converged=held()||close();}
   if(!converged){if(runaway)throw runaway;const near=restless<0?[]:cs.filter(c=>top.cp[c.id].includes(restless)),out=Error('El circuito no converge. Revisá realimentaciones y modelos no lineales; reducí el paso temporal.'+(near.length?' Ocurrió '+(dc?'':'en t = '+format(time,'s')+', ')+'cerca de '+near.slice(0,4).map(c=>c.ref).join(', ')+'.':''));out.components=near.map(c=>c.id);throw out;}
   if(flat.hold)flat.freeze(x);
  }
  if(watched.length&&!dc){const end=shortened(x,time);if(end!==null&&end<time){restartIntegration=restarted;return end;}}
  flat.read(x);
  let moved=false,fresh=false,hurry=false;
  if(chained)for(const part of clocked)if(part.next!==undefined&&part.next!==part.state&&changedOutput(part.state,part.next)){moved=true;break;}
  for(const {next}of chips)if(next!==undefined){if(next.restart===true)fresh=true;if(next.soon===true)hurry=true;}
  flat.settle();flat.accept(x);
  // A device that switches a capacitor abruptly asks for a fresh start: a second-order formula
  // would carry the old slope past the discontinuity.
  restartIntegration=fresh;soon=locating&&(moved&&++hurried<=CHAIN||hurry);lastSourceTime=time;return null;
 };
 // The last accepted step as a row of the capture: complete, or only what a trace needs.
 const fullReadings=()=>{const readings=Object.create(null);for(const part of parts)readings[part.c.id]=flat.reading(part);return readings;};
 const fullRow=()=>({time:lastSourceTime,nodes:expand(previous),readings:fullReadings()});
 const compactRow=()=>{const readings={};for(const part of parts)readings[part.c.id]=flat.compact(part);return {time:lastSourceTime,nodes:expand(previous),readings};};
 // Whoever asks for a packed trace gets its rows as columns of numbers, without an object for each reading.
 const recorder=packed&&mode==='transient'?new Recorder(cs.map(c=>c.id),whole.cp,whole.nodes.length,active,new Set(cs.filter(c=>c.type==='emi').map(c=>c.id))):null;
 const record=flags=>{if(recorder)recorder.add(lastSourceTime,flags,previous,flat.volts,flat.amps,flat.watts,flat.back,wear.energy,flat.flows);else series.push({...compactRow(),event:true,...(flags&EDGE?{edge:true}:{})});};
 // Preserve every electrical protocol edge while retaining only the requested
 // output rows. Every accepted interval advances storage and thermal state by
 // its physical duration, never by a repeated visible-sample duration.
 const eventCaptureLimit=long?Math.min(32000,Math.max(1000,steps)):compactCapture?Math.min(32000,Math.max(1000,Math.floor(300000/Math.max(1,cs.length,N))-steps)):32000;
 const trail=follow?.length&&mode==='transient'?new Trail(follow,whole.cp,active):null;if(trail&&resume)trail.add(startTime,previous);
 let capturedEvents=0,captureLimited=false;
 const captureEvent=()=>{if(!captureEvents)return;if(captureLimited)return;if(capturedEvents>=eventCaptureLimit){captureLimited=true;if(long)recorder?.drop(EVENT,EDGE);return;}capturedEvents++;record(EVENT);};
 // A spark or an edge from outside lasts less than a sample: the steps that follow it are kept too.
 const struck=noises.filter(c=>disturbanceEdge(c,0,pursued)<Infinity);
 // In a long capture they do not all fit, and the samples may fall always between them, or always at the same
 // point of a carrier. Like a scope that detects peaks, the highest and the lowest of each stretch are kept.
 const swift=captureEvents&&noises.some(c=>!struck.includes(c)&&disturbanceStep(c,pursued)<outputDt/2),felt=[...new Set(entry.nodes.map(n=>n.node))],level=()=>{let sum=0;for(const n of felt)sum+=previous[n];return sum;};
 const stretch=Math.max(1,Math.ceil(steps/2000));let peaks=null,struckAt=[],outdone=[],calm=null,before=0,jumps=0;
 const newStretch=()=>{peaks={hit:[1,-1].map(side=>({side,best:0,at:[]})),wave:[1,-1].map(side=>({side,best:-Infinity,at:[]}))};struckAt=[];outdone=[];jumps=0;};
 const peakTimes=()=>new Set([...peaks.hit,...peaks.wave].flatMap(p=>p.at));
 // Of more than two jumps, or of more than a cycle, those two peaks do not say how many there were: who measures a frequency has to know.
 const cyclesLost=swift&&noises.some(c=>!struck.includes(c)&&c.frequency*stretch*outputDt>1);
 const markPeaks=()=>{const at=peakTimes(),crowded=jumps>2,thin=cyclesLost||crowded&&edges>edgeLimit;if(!at.size)return;if(recorder)recorder.mark(stretchFrom,at,PEAK|(crowded?CROWDED:0)|(thin?THIN:0));else for(let r=series.length-1;r>=0&&series[r].time>stretchFrom;r--)if(series[r].event&&at.has(series[r].time))Object.assign(series[r],{peak:true},crowded&&{crowded},thin&&{thin});};
 let stretchFrom=startTime;if(noises.length)newStretch();
 const endStretch=()=>{
  markPeaks();const at=peakTimes(),gone=new Set([...outdone,...(edges>edgeLimit?struckAt:[])].filter(t=>!at.has(t)));
  if(gone.size){if(recorder)recorder.take(stretchFrom,gone);else{let from=series.length;while(from>0&&series[from-1].time>stretchFrom)from--;series.splice(from,Infinity,...series.slice(from).filter(row=>!row.event||!gone.has(row.time)));}}
  stretchFrom=lastSourceTime;newStretch();
 };
 const strike=(from,to,last)=>{
  const now=level();let kept=false,jumping=false;
  if(struck.length){
   const edge=struck.reduce((best,c)=>Math.min(best,disturbanceEdge(c,from,pursued)),Infinity),within=to-from<2e-6&&edge-from<2e-6;jumping=within;
   if(!within)calm=null;else if(!calm){calm={level:before,at:from};jumps++;}
   if(captureEvents&&!last&&(within||edge-to<Math.max(1e-9,outputDt*2e-6))){
    // The row before a jump makes its front steep: it does not count among those that have to fit.
    if(within&&edges<=edgeLimit)keepEdge(last);if(!within||edges>edgeLimit)record(EVENT|EDGE);struckAt.push(to);kept=true;
    if(within)for(const p of peaks.hit)if((now-calm.level)*p.side>p.best)Object.assign(p,{best:(now-calm.level)*p.side,at:[calm.at,to],rest:calm.level});
   }
   // Where it has died out ends the pulse: without that row it would be drawn as wide as the samples are apart.
   if(!within)for(const p of peaks.hit)if(p.rest!==undefined&&Math.abs(now-p.rest)<.1*p.best){if(!last&&captureEvents){if(!kept)record(EVENT|EDGE);kept=true;struckAt.push(to);p.at.push(to);}p.rest=undefined;}
  }
  if(swift)for(const p of peaks.wave)if(now*p.side>p.best){outdone.push(...p.at);p.best=now*p.side;p.at=last?[]:[to];if(!last&&!kept){kept=true;record(EVENT|EDGE);}}
  before=now;return jumping;
 };
 // The rows on both sides of a crossing, so that the scope draws each edge at its instant. With more
 // edges than fit, none is kept: a trace that is exact only at the beginning would mislead.
 const edgeLimit=compactCapture?Math.min(8000,Math.max(1000,Math.floor(300000/Math.max(1,cs.length,N)))):32000;
 let edges=0,sharp=false;
 const settleEdge=(time,last,reset)=>{
  const arrived=time===landing&&time!==opening;
  if(crossed)restartIntegration=true;
  // What starts at the reset of a sawtooth may end before the next sample, and a part that answers one
  // step late needs a step to answer.
  if(reset||crossed&&delayed||soon)landing=time+crossingWidth/2;
  const wanted=crossed||arrived||sharp||landing>time&&landing-time<=crossingWidth;sharp=crossed;
  if(wanted)keepEdge(last);
 };
 const keepEdge=last=>{
  if(!captureEvents||edges>edgeLimit||last)return;
  if(++edges<=edgeLimit){record(EVENT|EDGE);return;}
  if(noises.length)markPeaks();if(recorder){recorder.drop(EDGE,PEAK);return;}
  let kept=0;for(const old of series)if(!old.edge||old.peak){if(old.crowded)old.thin=true;series[kept++]=old;}series.length=kept;
 };
 // A bus or a sketch sets the pace of its own edges, not that of a timer or a filter beside it:
 // the local error of the capacitors and inductors shortens the steps here too.
 // Between two samples, a step is never shorter than this part of the way.
 const finest=finer<1?1024:256;
 const paced=adaptive&&cs.some(c=>['capacitor','electrolytic','inductor'].includes(c.type));// After a jump, how fast everything moves is not known yet: it starts with short steps.
 const cautious=64;let pace=jumped?outputDt/cautious:resume&&long&&initialState.pace||Infinity,shorter=Infinity;
 let protocolTime=startTime,protocolSteps=0,mcuSettlement=Infinity;const protocolLimit=protocolParts.length||watched.length?100000:400000;
 // A program written for its chip counts cycles: it has to see the edge of a source at its instant, not at the end of the step.
 const cycled=agendaMCU&&boards.some(countsCycles);
 const runProtocolTo=target=>{let cut=Infinity;if(long)protocolSteps=0;const span=target-protocolTime;if(locating)newSpan(protocolTime,target);if(paced)pace=Math.min(pace,span);
  while(protocolTime<target){const tolerance=16*Number.EPSILON*Math.max(1,Math.abs(protocolTime),Math.abs(target));let event=Infinity;
   for(const part of protocolParts){if(broken(part))continue;const next=nextProtocolEventTime(part.c,stateOf(part),protocolTime,false);
    if(next!==Infinity&&(!Number.isFinite(next)||next<=protocolTime))throw Error('Agenda WS2812 inválida: el próximo evento debe estar en el futuro.');event=Math.min(event,next);}
   let mcuEvent=Infinity;if(agendaMCU)for(const part of microcontrollers){if(broken(part))continue;mcuEvent=Math.min(mcuEvent,nextMicrocontrollerEventTime(part.c,stateOf(part),protocolTime,false));}event=Math.min(event,mcuEvent,mcuSettlement);
   let busEvent=Infinity;for(const part of busParts)if(!broken(part))busEvent=Math.min(busEvent,nextBusEvent(part.c,part.state,protocolTime));for(const part of panelParts)if(!broken(part))busEvent=Math.min(busEvent,nextPanelEvent(part.c,part.state,protocolTime));event=Math.min(event,busEvent);
   let next=target;if(event<=target+tolerance){const before=event-1e-9;next=Math.min(next,before>protocolTime+tolerance?before:event);}
   if(protocolReactive&&protocolSources.some(part=>!broken(part)&&protocolFrameActive(part.c,stateOf(part),protocolTime))){
    // Refine threshold crossings more closely than a stable HIGH/LOW. A 50 ns
    // quantization alone can misclassify the 600 ns LOW following a ONE bit.
    const uncertain=protocolParts.some(({c,ns})=>{if(!isStrip(c))return false;const din=at(ns[1])-at(ns[2]);const bounds=stripSignalBounds(c);return din>bounds.low&&din<bounds.highLevel;});
    next=Math.min(next,protocolTime+(uncertain?10e-9:50e-9));
   }
   if(paced)next=Math.min(next,protocolTime+pace);
   next=Math.min(next,protocolTime+shorter,cut,landing>protocolTime?landing:Infinity);if(lines.length)next=Math.min(next,protocolTime+sloping(protocolTime,span));let reset=false,struckEdge=Infinity;
   if(switchers.length||noises.length||lines.length||waiting.length||(paced||watched.length)&&(periodic.length||watched.length&&few&&carriers.length)){const edge=nextEdge(protocolTime,next,1e-12);if(edge<next&&edge<=protocolTime+longestStep)reset=ramp;next=Math.min(next,protocolTime+longestStep,edge<Infinity?edge:next);if(cycled)struckEdge=edge;}next=Math.min(next,protocolTime+resonantStep);
   if(Math.abs(next-target)<=tolerance)next=target;if(!(next>protocolTime))throw Error('Agenda WS2812 sin avance temporal.');
   if(++protocolSteps>(watched.length?10:1)*protocolLimit)throw Error(!protocolParts.length?'Comunicación digital: se superó el límite de '+(watched.length?'1 000 000':'400 000')+' pasos internos. Reducí la duración de captura o hacé menos transferencias.':'Datos WS: se superó el límite de 100 000 pasos internos. Reducí la duración de captura, la frecuencia de tramas o la cantidad de píxeles.');
   charges.error=0;const taken=next-protocolTime;try{const end=run(next,false,taken);if(end!==null){cut=end;continue;}cut=Infinity;}catch(error){
    // A failed step changes nothing yet, so retry it shorter, as between plain samples.
    cut=Infinity;
    if(/singular/i.test(error.message))throw error;if(taken<span/4096||taken<1e-12){if(!lastResort||lastChance)throw error;lastChance=RESCUED;shorter=taken;continue;}shorter=taken/4;continue;
   }
   if(lastChance)lastChance--;flat.warm(taken);protocolTime=next;trail?.add(next,previous);shorter=shorter*2<span?shorter*2:Infinity;
   if(paced){if(charges.error>1)pace=Math.max(span/finest,Math.min(pace,taken)/2);else if(charges.error<.15&&taken>pace*.99)pace=Math.min(span,pace*2);}if(locating){if(crossed)pace=Math.min(pace,span/8);settleEdge(next,next>=target,reset);}if(noises.length&&strike(next-taken,next,next>=target)&&paced)pace=Math.min(pace,Math.max(2e-6,span/4096));
   if(next>=mcuSettlement-tolerance)mcuSettlement=Infinity;if(Math.abs(next-mcuEvent)<=tolerance||Math.abs(next-busEvent)<=tolerance||next===struckEdge)mcuSettlement=next+1e-9;if(next<target&&next>=event-1e-9-tolerance)captureEvent();
  }
 };
 // Local-error step control between output samples. Circuits made only of basic
 // elements can reject a step by restoring their small state; models with their
 // own memory shrink the next step instead, because their state is not cheap to undo.
 const switchers=mode==='transient'?partsOf(c=>switchingTypes.has(c.type)):[],periodic=cs.filter(c=>['pulse','clock'].includes(c.type)||['funcgen','isource'].includes(c.type)&&[1,3].includes(c.waveform)),waiting=cs.filter(c=>c.delay>0&&(c.type==='ac'||['funcgen','isource'].includes(c.type)&&![1,3,9].includes(c.waveform)));
 // Edges are approached from below: a backward method evaluates sources at the
 // end of the step, so landing on the edge would apply the new level too early.
 let ramp=false; // the edge found is the reset of a sawtooth
 const nextEdge=(from,to,guard)=>{let best=Infinity;ramp=false;const consider=(edge,reset=false)=>{if(edge>from+guard*1.5&&edge<best){best=edge;ramp=reset;}};for(const c of periodic){const f=c.frequency||100,offset=['funcgen','isource'].includes(c.type)?(c.phase||0)/360:0,wait=c.delay>0?c.delay:0;if(from<wait){consider(wait);continue;}const first=Math.floor((from-wait)*f+offset);for(const cycle of [first,first+1,first+2])if(c.waveform===3&&c.type!=='pulse'&&c.type!=='clock')consider(wait+(cycle+.5-offset)/f,true);else for(const part of [0,c.duty??.5])consider(wait+(cycle+part-offset)/f);}for(const c of waiting)if(from<c.delay)consider(c.delay);
  // Between its peaks a carrier crosses a threshold at most once.
  if(watched.length&&few)for(const c of carriers)if(c.waveform!==3){const f=c.frequency||100,offset=(c.phase||0)/360,wait=c.delay>0?c.delay:0;if(from<wait)continue;const first=Math.floor((from-wait)*f+offset);for(const cycle of [first,first+1])for(const part of [.25,.75])consider(wait+(cycle+part-offset)/f);}for(const c of lines)consider(nextCorner(c,from+guard*1.5));for(const c of noises)consider(disturbanceEdge(c,from+guard*1.5,pursued));for(const part of switchers)for(const edge of switchingEdges(part.c,part.state,from))consider(edge);return best<=to+guard?best-guard:Infinity;};
 // A switching converter needs several steps in each cycle, however far apart the samples are.
 // An oscillator starts from almost nothing: the steps have to follow the crystal before its amplitude
 // says so. In a longer capture its cycles are not to be seen, and it stays at rest beside its chip.
 const RESONANT_CYCLES=5000,cycles=switchers.reduce((n,{c})=>n+duration*switchingFrequency(c),0),converters=switchers.map(({c})=>c).filter(c=>!edgeOscillators.includes(c.type)),resonantStep=adaptive?Math.min(Infinity,...cs.filter(c=>c.type==='crystal'&&c.value*duration<=RESONANT_CYCLES).map(c=>1/(40*c.value)),...noises.map(c=>disturbanceStep(c,pursued))):Infinity,longestStep=Math.min(resonantStep,converters.length?1/(Math.max(5,long?16:Math.min(16,400000/Math.max(1,cycles)))*Math.max(...converters.map(switchingFrequency))):Infinity);
 if(cycles>1e5&&!long)throw Error('La captura abarca '+Math.round(cycles)+' ciclos de conmutación: reducí la duración o la frecuencia del conversor.');
 const rollback=adaptive&&cs.every(c=>basicTypes.has(c.type)),undo=rollback?{charges:charges.copy(),wear:wear.copy(),previous:previous.slice(),restart:false,source:0}:null;
 let subdivisions=jumped&&adaptive?cautious:resume&&initialState.subdivisions?initialState.subdivisions:adaptive||mode==='transient'&&cs.some(c=>switchingTypes.has(c.type))?16:1,lastAdvance=startTime,substeps=0;const substepBudget=finer<1?1000000:250000;
 const sloping=(time,span)=>{let step=Infinity;for(const c of lines)step=Math.min(step,slopeStep(c,time+span*1e-6));return step;};
 const advance=target=>{
  if(!adaptive&&!switchers.length&&!noises.length){lastChance=1;run(target,false);flat.warm(outputDt);trail?.add(target,previous);return;}
  let time=lastAdvance,cut=Infinity;if(long)substeps=0;const span=target-time,tiny=span*1e-9;if(locating)newSpan(time,target);
  while(target-time>tiny){
   let next=Math.min(target,time+Math.min(span/subdivisions,longestStep,sloping(time,span)));const guard=Math.min(span*1e-6,longestStep*1e-4),edge=nextEdge(time,next,guard),edgeHit=edge<Infinity;if(edgeHit)next=edge;else if(target-next<=tiny)next=target;
   const limit=Math.min(cut,landing>time?landing:Infinity),short=limit<next;if(short)next=limit;
   if(undo){charges.copy(undo.charges);wear.copy(undo.wear);undo.previous.set(previous);undo.restart=restartIntegration;undo.source=lastSourceTime;}
   const hit=edgeHit&&!short,reset=hit&&ramp;charges.error=0;try{const end=run(next,false,next-time);if(end!==null){cut=end;continue;}cut=Infinity;}catch(error){
    cut=Infinity;
    // A failed step changes nothing yet, so retry it shorter, like SPICE.
    if(/singular/i.test(error.message))throw error;if(subdivisions>=4096){if(!lastResort||lastChance)throw error;lastChance=RESCUED;continue;}subdivisions*=4;continue;
   }if(lastChance)lastChance--;substeps++;
   const refine=charges.error>1&&subdivisions<finest&&substeps<substepBudget&&!hit;
   if(refine&&undo){charges.restore(undo.charges);wear.restore(undo.wear);flat.accept(undo.previous);flat.watchFailures();restartIntegration=undo.restart;lastSourceTime=undo.source;subdivisions*=2;continue;}
   if(refine)subdivisions*=2;else if(charges.error<.15&&subdivisions>1&&next-time>.99*span/subdivisions)subdivisions/=2;
   if(hit)subdivisions=Math.max(subdivisions,8);
   const last=target-next<=tiny;if(locating){if(crossed)subdivisions=Math.max(subdivisions,8);settleEdge(next,last,reset);}
   // What a jump leaves dies out in a time that is not known yet: it starts with short steps, that grow by themselves.
   if(noises.length&&strike(time,next,last)&&span>2e-6)subdivisions=Math.max(subdivisions,2**Math.min(12,Math.ceil(Math.log2(span/2e-6))));
   flat.warm(next-time);time=next;trail?.add(next,previous);
  }
  lastAdvance=target;
 };
 if(protocolMode&&protocolReactive)warnings.push('Datos WS: señal con elementos reactivos; resolución interna de hasta 50 ns durante los datos.');
 const sampled=complete=>{if(recorder)recorder.add(lastSourceTime,0,previous,flat.volts,flat.amps,flat.watts,flat.back,wear.energy,flat.flows);else series.push(complete?fullRow():compactRow());};
 // At rest each part has the temperature that its own power gives it, which changes that power: it is looked for in rounds.
 const settleHeat=time=>{run(time,true);for(let n=0;n<60&&flat.warmAtRest();n++)run(time,true);};
 const stateAt=(done,readings)=>{
  charges.save(history,integrator);for(const part of parts){const {id}=part.c;if(part.state!==undefined)devices[id]=part.state;damage[id]=readings[id].effect;}
  const solution=Array.from(previous.subarray(0,size));return {key:stateKey,time:mode==='dc'?0:sampleTime(done),...(mode==='transient'?{timeGrid:{origin:grid.origin,dt:outputDt,ticks:grid.ticks+done},...(switchers.length||long?{subdivisions}:{}),...(long&&pace<Infinity?{pace}:{})}:{}),history:{...history},integrator:{...integrator},devices,damage,solution,readings,...(flat.hot.length?{warmth:flat.warmth()}:{})};
 };
 // A long capture is handed over in pieces while it is calculated, each one with what is needed to go on from its end.
 // The calculation does not notice. The pieces and the state are to be copied before returning.
 const cabled=project.wires.some(w=>w.cable),handed=[];
 // What there is to say of the capture up to here, besides its cables.
 const notices=()=>{
  const said=[...warnings];
  if(captureLimited&&!long)said.push('Captura de eventos limitada a '+eventCaptureLimit+' flancos: reducí la base de tiempo para inspeccionar todos los pulsos.');
  const loose=[...floatingNodes].filter(n=>!unusedSide(n));if(loose.length)said.push('Nodo flotante (sin camino de continua a la referencia): '+loose.map(n=>terminalNames(n).join(', ')).join(' · ')+'. Se fijó con una conductancia de 1 pS.');
  const foreign=cs.filter(c=>c.type==='kicadpart'&&!c.inert).map(c=>c.ref);if(foreign.length)said.push('Sin modelo de simulación, quedan abiertas: '+foreign.slice(0,12).join(', ')+(foreign.length>12?' y '+(foreign.length-12)+' más':'')+'.');
  if(top.reference.automatic)said.push('Referencia automática: '+(top.reference.net||top.reference.component+' · terminal '+top.reference.terminal)+' = 0 V (sin conexión a tierra física).');
  if(!physical&&cs.some(c=>['npn','pnp','nmos','pmos'].includes(c.type)))said.push('Transistores en nivel ideal: las protecciones usan límites genéricos editables.');
  for(const c of outside)if(!noises.includes(c))said.push(`${c.ref}: ${format(c.frequency,'Hz')} es demasiado rápido para una captura de ${format(duration,'s')}, así que ese ruido no se calculó. Reducí la duración.`);
  if(noises.length&&!entry.nodes.length&&!entry.cables.size)said.push(noises.map(c=>c.ref).join(', ')+': el ruido no llega a ningún nodo.');
  // Heat that brings more current, and with it more heat, has no end that silicon stands.
  const lost=flat.hot.filter(h=>temperature+h.rise>=250).map(h=>h.part.c.ref);if(lost.length)said.push(`${lost.join(', ')}: el calor aumenta la corriente y la corriente, el calor, hasta pasar los 250 °C. Una pieza real se quema.`);
  return said;
 };
 const handPiece=done=>{const piece=recorder.finish();for(const name of ['pins','pinNodes','lone'])piece[name]=piece[name].slice();if(cabled)handed.push(structuredClone(piece));onPiece({series:piece,state:stateAt(done,fullReadings()),warnings:notices(),unevents:captureLimited,unedged:edges>edgeLimit});recorder.clear();};
 if(mode==='dc'){settleHeat(0);sampled(true);}
 else{
  if(!resume&&initialConditions==='op'){settleHeat(startTime);sampled(true);restartIntegration=true;}
  else{const readings=resume?initialState.readings:Object.fromEntries(cs.map(c=>[c.id,{voltage:0,current:0,power:0,node:0}]));if(recorder)recorder.addReadings(startTime,resume?0:SYNTHETIC,previous,readings);else series.push({time:startTime,...(!resume?{synthetic:true}:{}),nodes:expand(previous),readings});}
  before=level();
  for(let i=1;i<=steps;i++){if(protocolMode)runProtocolTo(sampleTime(i));else advance(sampleTime(i));sampled(!compactCapture||i===steps);if(noises.length&&(i%stretch===0||i===steps||onPiece&&i%pieceSteps===0))endStretch();if(onPiece&&i<steps&&i%pieceSteps===0)handPiece(i);onProgress?.(i/steps,i*duration/steps,duration);}
 }
 const captured=recorder?recorder.finish():series,passed=cabled?recorder?[...handed.flatMap(rowsOf),...rowsOf(captured)]:series:[],readings=recorder?fullReadings():series.at(-1).readings,{wireEffects,overloads,warnings:hot}=cableReport(project,passed,readings,wires);
 // What another capture needs to go on from here.
 const ending=stateAt(steps,readings);
 if(cycled)for(const c of boards){const cpu=processorAt(c,devices[c.id],sampleTime(steps)),{meta}=readings[c.id];if(cpu&&meta)meta.cpu=cpu;}
 const solution=Array.from(previous.subarray(0,size)),copied=()=>linear.matrix().map(row=>Array.from(row)),summed=linearize?copied():null,nodal=linearize?flat.nodal(previous)?.map(row=>Array.from(row)):null,matrix=nodal||summed;
 // Behind an isolated supply, the equation of a node may be the sum of all of them: whoever adds more to the equations needs to know which.
 const islands=nodal?{head:[...flat.islands.head.subarray(0,N)],rows:Object.fromEntries(flat.islands.heads.map(h=>[h,summed[h]]))}:null;
 // The small-signal current of a part: the row of its first node, or of the second when that one is the reference.
 const rows=linearize?Object.fromEntries(own.map(id=>{const part=partById.get(id),[a=-1,b=-1]=part?.ns||[],node=a>=0?a:b;return [id,part&&node>=0?{node,sign:a>=0?1:-1,row:flat.alone(part,previous)[node]}:null];})):null;
 return {series:captured,readings,wireEffects,topology:whole,warnings:[...notices(),...hot],mode,duration,steps,startTime,integration,semiconductors,solverStats:{factorizations:linear.factorizations,reuses:linear.reuses,substeps},...(floatingNodes.size?{floatingNodes:[...floatingNodes]}:{}),...(linearize?{linearization:{matrix,...(islands?{islands}:{}),...(own.length?{own:rows}:{}),size,nodes:N,cp:top.cp,solution:solution.slice(),sources:vs.map(c=>c.id),physical,temperature,shunt:gshunt}}:{}),...(compactCapture?{historyPointLimit:Math.max(2000,Math.min(96000,Math.floor(450000/Math.max(1,cs.length,N))))}:{}),...(resolutionWarning?{resolutionWarning}:{}),...(protocolMode?{protocol:{internalSteps:protocolSteps,capturedEvents,captureLimited,limit:protocolLimit,reactiveStep:protocolReactive?50e-9:null}}:{}),
  state:ending,...(trail?{followed:trail.finish()}:{}),...(long?{notices:notices(),overloads,unevents:captureLimited,unedged:edges>edgeLimit}:compactCapture&&edges>edgeLimit?{crowded:true}:{})};
}
/** What a check finds inside of a block. Its reference comes from outside, and its terminals are joined there. */
const insideIssues=c=>checkCircuit({components:c.inside.components,wires:c.inside.wires}).filter(i=>!/^Sin GND|vacío/.test(i.message));
export function checkCircuit(p){
 const issues=[];if(!p.components.length)return [{level:'error',message:'El esquema está vacío.'}];if(!p.components.some(c=>c.type==='ground'))issues.push({level:'warning',message:'Sin GND: se usará una referencia matemática automática de 0 V.'});
 const segments=segmentIndex(p.wires),holders=new Map();for(const c of p.components)for(const q of pins(c)){const k=pinKey(q);if(!holders.has(k))holders.set(k,new Set());holders.get(k).add(c.id);}
 const connected=(c,pt)=>{if(pt.key!==undefined||holders.get(pinKey(pt)).size>1)return true;let found=false;segments.touching(pt,()=>{found=true;});return found;};
 const foreign=p.components.filter(c=>c.type==='kicadpart'&&!c.inert);if(foreign.length)issues.push({level:'info',message:`${foreign.length===1?'1 parte importada no tiene':foreign.length+' partes importadas no tienen'} modelo de simulación: ${foreign.slice(0,8).map(c=>c.ref).join(', ')}${foreign.length>8?'…':''}`});
 for(const c of p.components){if(c.type!=='kicadpart'&&byType[c.type].model==='symbol')issues.push({level:'warning',message:c.ref+': símbolo sin modelo de simulación.'});const ps=pins(c),board=boardSpecs[c.type],named=i=>c.type==='block'?c.inside.ports[i].name:i+1;
  // GPIOs, pulled-up RESET/EN and alternate board supply pins are optional.
  // Each MCU must still have one supply and one return physically connected.
  const required=board?[board.powerPins,board.groundPins].filter(group=>!group.some(i=>connected(c,ps[i]))).map(group=>group[0]):wsReceivers.has(c.type)?[0,1,2]:c.type==='rgbstrip'?[0,...([1,2,3].some(i=>connected(c,ps[i]))?[]:[1])]:ps.map((_,i)=>i);
  for(const i of required){if(['probe','emi'].includes(c.type)||c.ncPins?.includes(i))continue;if(!connected(c,ps[i]))issues.push({level:'warning',message:c.ref+': terminal '+named(i)+' sin conectar.'});}
  if(c.type==='block')for(const issue of insideIssues(c))issues.push({...issue,message:`${c.ref}: por dentro, ${issue.message}`});
 }return issues;
}
