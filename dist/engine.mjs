import {nextMicrocontrollerEventTime,usesBus} from './microcontroller.mjs';
import {maximumCaptureSteps} from './sampling.mjs';
import {resistance} from './controls.mjs';
import {byType,pins,pinKey,gateTypes,format} from './catalog.mjs';
import {ratingsOf,advanceThermal} from './ratings.mjs';
import {wireCurrents} from './wire-current.mjs';
import {buildExtended} from './extended-models.mjs';
import {descriptorCurrents,settle,Moment} from './device-core.mjs';
import {boardSpecs} from './mcu-board.mjs';
import {nextProtocolEventTime,protocolFrameActive,stripSignalBounds} from './led-strips.mjs';
import {LinearSolver,SingularMatrixError,OutOfRangeError} from './solver.mjs';
import {chargedDiode,saturatedCurrent,fluxOf,diodeEvaluate,diodeParameters,diodeFamilies,bjtEvaluate,mosEvaluate,junctionLimit,criticalVoltage,thermalVoltage,saturationAt} from './semiconductors.mjs';
import {sourceWaveform,waveSourceTypes,pwlBreakpoints} from './sources.mjs';
import {proSequential} from './pro-devices.mjs';
import {supplySampled,opampDamping} from './supply-devices.mjs';
import {logicChips,logicSequential,seedLogic} from './logic-devices.mjs';
import {switchingTypes,switchingFrequency,switchingEdges} from './power-devices.mjs';
import {controllerTiming,controllerSwitching,edgeOscillators} from './converter-control.mjs';
import {copyData,sameData} from './values.mjs';
import {crossingMargins,changedOutput,delayedTypes,hastyTypes,triggered} from './crossings.mjs';
import {busTypes,nextBusEvent} from './bus-devices.mjs';
import {withCables,cableEffects} from './cables.mjs';
import {disturbance,disturbanceEdge,disturbanceStep,followed,reachOf} from './interference.mjs';
const referenceTypes=['dc','battery','ac','pulse','clock','logic','funcgen'];
// Horizontal and vertical wire segments, found by the row or column they lie on.
export function segmentIndex(wires){
 const rows=new Map(),columns=new Map(),put=(map,at,entry)=>{const list=map.get(at);if(list)list.push(entry);else map.set(at,[entry]);};
 for(const wire of wires)for(let i=1;i<wire.points.length;i++){const a=wire.points[i-1],b=wire.points[i];if(a.x===b.x)put(columns,a.x,{low:Math.min(a.y,b.y),high:Math.max(a.y,b.y),a,wire});else if(a.y===b.y)put(rows,a.y,{low:Math.min(a.x,b.x),high:Math.max(a.x,b.x),a,wire});}
 const none=[];
 return {touching(p,visit){for(const s of columns.get(p.x)||none)if(p.y>=s.low&&p.y<=s.high)visit(s);for(const s of rows.get(p.y)||none)if(p.x>=s.low&&p.x<=s.high)visit(s);}};
}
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
 if(at<0)at=components.findIndex(c=>referenceTypes.includes(c.type));
 if(at<0)at=terminals.findIndex(list=>list.length);
 if(at<0)throw Error('El esquema está vacío.');
 const refPin=grounds.length||components[at].type==='logic'?0:terminals[at].length>1?1:0,reference={automatic:!grounds.length,component:components[at].ref,terminal:refPin+1};
 for(const point of grounds)join(point,terminals[at][refPin]);
 if(ids.has('reference:'))join(ids.get('reference:'),terminals[at][refPin]);
 if(grounds.length&&ids.has('net:GND'))join(ids.get('net:GND'),grounds[0]);
 const ground=find(terminals[at][refPin]),nodes=[],nodeIndex=new Map([[ground,-1]]);
 for(let i=0;i<keys.length;i++){const root=find(i);if(!nodeIndex.has(root)){nodeIndex.set(root,nodes.length);nodes.push(keys[i]);}}
 const index=p=>{const i=ids.get(pinKey(p));return i===undefined?undefined:nodeIndex.get(find(i));};
 return {nodes,cp:Object.fromEntries(components.map((c,i)=>[c.id,terminals[i].map(t=>nodeIndex.get(find(t)))])),index,reference};
}
const voltageTypes=['dc','battery','ac','pulse','clock','logic','ammeter','funcgen','pwl',...gateTypes,'opamp','comparator'];
// Basic devices are stamped directly below. Avoid allocating extended-model
// contexts and dispatching six unrelated builders for each Newton iteration.
const basicTypes=new Set([...voltageTypes,'resistor','ldr','thermistor','fuse','lamp','pot','switch','button','capacitor','electrolytic','inductor','current','diode','schottky','led','zener','npn','pnp','nmos','pmos','voltmeter','ground','probe','netlabel','note','kicadpart','emi']);
// How a basic part enters the equations.
const partKinds=new Map(Object.entries({resistance:['resistor','ldr','thermistor','fuse','lamp'],pot:['pot'],switch:['switch','button'],capacitor:['capacitor','electrolytic'],inductor:['inductor'],current:['current'],diode:['diode','schottky','led'],zener:['zener'],bjt:['npn','pnp'],mos:['nmos','pmos'],voltmeter:['voltmeter'],open:['kicadpart']}).flatMap(([kind,types])=>types.map(type=>[type,kind])));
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
function resistanceEnergization(cs,top,history,devices){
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
   else if(['ac','pulse','clock','funcgen'].includes(c.type))active=dc?source(c,time,true)!==0:c.value!==0||(c.offset||0)!==0;
   else if(['pwl','threephase','cell','solarcell'].includes(c.type))active=true;
   // MCU value is a nominal rating. Its regulators/GPIO use energy from its
   // connected supply, whose real source or stored history is checked here.
   else if(gateTypes.includes(c.type)||['opamp','comparator','counter','mux','seven','adc','cd4017','hc595','hc165'].includes(c.type))active=(c.value||c.rail||0)>0;
   else if(c.type==='ohmmeter')active=c.id!==meter.id&&(c.testCurrent??.001)>0;
   else if(!dc&&['capacitor','electrolytic','inductor'].includes(c.type))active=Math.abs(history[c.id]||0)>1e-12;
   else if(!dc&&['relay','relay2','relaylatch','transformer','transformer2','motor','crystal','speaker','motorac','motor3ac','contactor','solenoid','actuator'].includes(c.type)){const state=devices[c.id]||{};active=(state.currents||[]).some(i=>Math.abs(i)>1e-12)||['coilCurrent','primaryCurrent','secondaryCurrent','omega','current','capacitorVoltage','parallelVoltage','velocity'].some(field=>Math.abs(state[field]||0)>1e-12);}
   let groups=electricalGroups(c,dc);
   if(c.type==='optocoupler'){const ns=top.cp[c.id],v=pin=>ns[pin]<0?0:x[ns[pin]]||0;active=(c.value||0)>0&&v(0)-v(1)>(c.forwardVoltage??1.2);groups=[ns.slice(2)];}
   if(['relay','contactor'].includes(c.type))groups=[top.cp[c.id].slice(0,2)];
   // Uncoupled windings cannot transfer stored energy to each other. Activity
   // in the primary must not invalidate a passive, zero-current secondary.
   if(!dc&&c.type==='transformer'&&c.coupling===0){const state=devices[c.id]||{};groups=groups.filter((_,i)=>Math.abs(state[i===0?'primaryCurrent':'secondaryCurrent']||0)>1e-12);}
   if(!active)continue;for(const ns of groups)for(let i=0;i<ns.length;i++)for(let j=i+1;j<ns.length;j++)if(ns[i]!==ns[j]&&(a.has(ns[i])&&b.has(ns[j])||a.has(ns[j])&&b.has(ns[i])))return true;
  }return false;
 };
}
function pulseHigh(time,frequency,duty){const cycles=time*frequency,tolerance=4*Number.EPSILON*Math.abs(cycles),whole=Math.round(cycles);if(Math.abs(cycles-whole)<=tolerance)return duty>0;let phase=cycles-Math.floor(cycles);if(Math.abs(phase-duty)<=tolerance)phase=duty;return phase<duty;}
function source(c,t,dc){if(c.type==='ammeter')return 0;if(waveSourceTypes.has(c.type))return sourceWaveform(c,t,dc);if(c.type==='ac')return (c.offset||0)+(dc?0:c.value*Math.sin(2*Math.PI*(c.frequency||100)*t+(c.phase||0)*Math.PI/180));if(['pulse','clock'].includes(c.type))return dc?0:(pulseHigh(t,c.frequency||100,c.duty??.5)?c.value:0);return c.value;}
// Seed only clock levels that ideal sources determine at the real initial time.
// No capacitor, inductor, latch or mechanical state is advanced by this probe.
function initialClockLevels(cs,top,devices,time){
 const known=new Map([[-1,0]]),sources=cs.filter(c=>['dc','battery','ac','pulse','clock','logic','ammeter','funcgen','pwl'].includes(c.type));
 for(let pass=0;pass<=sources.length;pass++){let changed=false;for(const c of sources){const ns=top.cp[c.id],[p,n]=c.type==='logic'?[ns[1],ns[0]]:ns,value=source(c,time,false);if(known.has(n)&&!known.has(p)){known.set(p,known.get(n)+value);changed=true;}else if(known.has(p)&&!known.has(n)){known.set(n,known.get(p)-value);changed=true;}}if(!changed)break;}
 const indicesByType={dff:{clock:1,ground:7,supply:6},counter:{clock:0,ground:3},adc:{clock:2,ground:3},cd4017:{clock:0,inhibit:1,ground:4,supply:3},hc595:{clock:1,latchClock:2,ground:6,supply:5},hc165:{clock:9,inhibit:10,ground:13,supply:12}};
 for(const c of cs){const ns=top.cp[c.id];if(!logicChips[c.type]?.step&&!logicChips[c.type]?.timing)continue;const n=logicChips[c.type].inputs.length,supply=known.get(ns[n]),base=known.get(ns[n+1]);if(supply===undefined||base===undefined||!(supply-base>.5))continue;devices[c.id]={...(devices[c.id]||{}),...seedLogic(c,k=>known.has(ns[k])?known.get(ns[k])-base>(supply-base)/2:undefined)};}
 for(const c of cs){const indices=indicesByType[c.type];if(!indices)continue;const ns=top.cp[c.id],clock=ns[indices.clock],ground=ns[indices.ground],supply=indices.supply===undefined?undefined:ns[indices.supply];if(!known.has(clock)||!known.has(ground)||supply!==undefined&&!known.has(supply))continue;const base=known.get(ground),rail=supply===undefined?c.value:known.get(supply)-base,level=pin=>rail>0&&known.get(ns[pin])-base>rail/2,seed={...(devices[c.id]||{}),clock:level(indices.clock)};
  for(const field of ['inhibit','latchClock'])if(indices[field]!==undefined&&known.has(ns[indices[field]]))seed[field]=level(indices[field]);
  if(c.type==='hc165'&&seed.inhibit!==undefined)seed.clock=seed.clock||seed.inhibit;devices[c.id]=seed;
 }
}
function iterationDamping(cs,top,x,candidate){
 const at=(vector,node)=>node<0?0:vector[node]||0;
 let damping=1;
 for(const c of cs){const ns=top.cp[c.id];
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
export function simulatedCount(components){let grounds=0;return components.filter(c=>!['note','netlabel','kicadpart'].includes(c.type)&&(c.type!=='ground'||!grounds++)).length;}
// Keeps a net held only by parts with no model from floating.
const OPEN_PART=1e-9;
// A schematic brought from KiCad may hold hundreds of nets between parts with no model. They
// stay out of the equations and have no reading.
function activeNodes(components,whole){
 const plain=x=>x.slice(0,whole.nodes.length);
 if(!components.some(c=>c.type==='kicadpart'))return {top:whole,expand:plain};
 const used=new Set(components.flatMap(c=>['kicadpart','netlabel','note','ground'].includes(c.type)?[]:whole.cp[c.id]));used.delete(-1);
 if(used.size===whole.nodes.length)return {top:whole,expand:plain};
 const kept=[...used].sort((a,b)=>a-b),position=new Map(kept.map((node,i)=>[node,i]));
 return {top:{...whole,nodes:kept.map(n=>whole.nodes[n]),cp:Object.fromEntries(Object.entries(whole.cp).map(([id,list])=>[id,list.map(n=>position.get(n)??-1)]))},expand:x=>{const all=Array(whole.nodes.length).fill(null);kept.forEach((node,i)=>{all[node]=x[i];});return all;}};
}
export function simulate(project,{mode='dc',duration=.02,steps=400,initialState=null,faults=true,automaticReference=true,captureEvents=false,compactCapture=false,resolutionWarning=null,integration='gear2',semiconductors='ideal',initialConditions='zero',temperature=27,initialGuess=null,linearize=false,timestep='fixed',onProgress=null}={}){if(!['fixed','adaptive'].includes(timestep))throw Error('Paso temporal desconocido');if(!Number.isFinite(temperature)||temperature<-55||temperature>175)throw Error('Usá una temperatura entre −55 y 175 °C.');if(!['gear2','trapezoidal','euler'].includes(integration))throw Error('Método de integración desconocido');if(!['ideal','physical'].includes(semiconductors))throw Error('Nivel de semiconductores desconocido');if(!['zero','op'].includes(initialConditions))throw Error('Condición inicial desconocida');if(!['dc','transient'].includes(mode))throw Error('Análisis desconocido');if(!Number.isFinite(duration)||duration<=0||duration>10)throw Error('La duración debe estar entre 0 y 10 segundos.');if(!Number.isInteger(steps)||steps<2||steps>maximumCaptureSteps)throw Error('Usá entre 2 y 64 000 muestras de captura.');if(simulatedCount(project.components)>400)throw Error('El motor admite hasta 400 componentes por circuito.');if(project.components.some(c=>typeof c.type!=='string'||!Object.hasOwn(byType,c.type)))throw Error('Componente desconocido');const unsupported=project.components.filter(c=>byType[c.type]?.model==='symbol'&&c.type!=='kicadpart');if(unsupported.length)throw Error(`Sin modelo de simulación: ${unsupported.map(c=>c.ref+' ('+c.name+')').join(', ')}. Podés usarlos en esquemas, pero retiralos para simular.`);const circuit=withCables(project),whole=topology(circuit,{automaticReference}),{top,expand}=activeNodes(circuit.components,whole),cs=withTiming(circuit.components,top).map(settle),N=top.nodes.length,vs=cs.filter(c=>voltageTypes.includes(c.type)),size=N+vs.length;const limits=new Map(cs.map(c=>[c,ratingsOf(c)])),dampedComponents=cs.filter(c=>dampedTypes.has(c.type)),plainDiodes=cs.filter(c=>['diode','schottky'].includes(c.type)),b=Array(size).fill(0),linear=new LinearSolver(size),physical=semiconductors==='physical',vt=thermalVoltage(temperature),homotopy={gmin:0,scale:1,stray:0,strayWorks:false,strayRun:0},diodeModels=new Map(),diodeOf=new Map(),junctions=Object.create(null),floatingNodes=new Set(),adaptive=timestep==='adaptive'&&mode==='transient',stateScale=Object.create(null);let gshunt=0,stepError=0,restless=-1;
 // Constant junction capacitances of the commercial part models.
 // The terminals of a board that share their net with another part: a serial port drives only those.
 const users=new Map();if(cs.some(c=>boardSpecs[c.type]))for(const c of cs)if(c.type!=='netlabel')for(const n of new Set(top.cp[c.id]))users.set(n,(users.get(n)||0)+1);
 const attachedTerminals=c=>boardSpecs[c.type]?top.cp[c.id].map(n=>n<0||users.get(n)>1):null;
 const parasitics=cs.filter(c=>c.type==='crystal').map(c=>({id:c.id+'#c0',c,a:0,b:1,value:c.parallelCapacitance??3e-12})).concat(physical?cs.flatMap(c=>{const cap=(suffix,a,b,value)=>value>0?[{id:c.id+'#'+suffix,c,a,b,value}]:[];if(['diode','schottky','led','zener'].includes(c.type))return cap('j',0,1,c.junctionCapacitance);if(['npn','pnp'].includes(c.type))return [...cap('be',1,2,c.cje),...cap('bc',1,0,c.cjc)];if(['nmos','pmos'].includes(c.type))return [...cap('gs',1,2,c.cgs),...cap('gd',1,0,c.cgd)];return [];}):[]);const voltageIndex=new Map(vs.map((c,i)=>[c,i])),hasSampled=cs.some(c=>sampledTypes.has(c.type));const stateKey=JSON.stringify({cp:top.cp,types:cs.map(c=>c.type),size});const resume=mode==='transient'&&initialState?.key===stateKey;const startTime=resume?initialState.time:0;const damage=Object.assign(Object.create(null),resume?structuredClone(initialState.damage||{}):{});const history=Object.assign(Object.create(null),resume?initialState.history:{}),devices=Object.assign(Object.create(null),resume?structuredClone(initialState.devices||{}):{}),series=[],warnings=[];if(resolutionWarning)warnings.push(resolutionWarning);const meterEnergized=resistanceEnergization(cs,top,history,devices);const get=(x,n)=>n<0?0:x[n]||0;let previous=resume?initialState.solution.slice():Array.isArray(initialGuess)&&initialGuess.length===size?initialGuess.slice():Array(size).fill(0);const integrator=Object.assign(Object.create(null),resume?structuredClone(initialState.integrator||{}):{});if(!resume)for(const c of cs)if(Number.isFinite(c.ic)&&c.ic!==0&&['capacitor','electrolytic','inductor'].includes(c.type))history[c.id]=c.type==='inductor'&&c.coreSaturation>0?fluxOf(c.ic,c.coreSaturation):c.ic;let restartIntegration=!resume,lastSourceTime=startTime;const outputDt=duration/steps;let dt=outputDt;if(!(outputDt>0))throw Error('Paso temporal fuera de rango.');if(mode==='transient'&&!resume)initialClockLevels(cs,top,devices,startTime);const savedGrid=resume?initialState.timeGrid:null,grid=savedGrid?.dt===outputDt&&Number.isFinite(savedGrid.origin)&&Number.isSafeInteger(savedGrid.ticks)&&savedGrid.ticks>=0&&Math.abs(savedGrid.origin+savedGrid.ticks*outputDt-startTime)<=4*Number.EPSILON*Math.max(1,Math.abs(startTime))?savedGrid:{origin:startTime,dt:outputDt,ticks:0};const sampleTime=i=>grid.origin+(grid.ticks+i)*outputDt,maxIterations=120+cs.filter(c=>gateTypes.includes(c.type)||byType[c.type].model==='dynamic').length;const protocolComponents=cs.filter(c=>['wscontroller','ws2812','ws2811'].includes(c.type)),protocolSources=protocolComponents.filter(c=>c.type==='wscontroller'),microcontrollers=cs.filter(c=>boardSpecs[c.type]),busParts=cs.filter(c=>busTypes.includes(c.type)),agendaMCU=microcontrollers.length>0&&(captureEvents||protocolComponents.length>0||busParts.length>0||microcontrollers.some(c=>usesBus(c,attachedTerminals(c)))),protocolMode=mode==='transient'&&(protocolComponents.length>0||agendaMCU||busParts.length>0),protocolReactive=protocolSources.length>0&&cs.some(c=>['capacitor','electrolytic','inductor','relay','transformer','motor','crystal','speaker','motorac','motor3ac','contactor','solenoid','actuator'].includes(c.type));const protocolInputs=protocolSources.length||agendaMCU?protocolInputsWithAgenda(cs,top):new Set();let protocolTime=startTime,protocolSteps=0,mcuSettlement=Infinity;const protocolLimit=100000;const samePins=(v,ns,x)=>{for(let i=0;i<ns.length;i++)if(v[i]!==(ns[i]<0?0:x[ns[i]]||0))return false;return true;};
const pinsAt=(ns,x)=>{const out=new Array(ns.length);for(let i=0;i<ns.length;i++)out[i]=get(x,ns[i]);return out;};
 // What every iteration asks about each part, worked out once.
 const parts=cs.map(c=>({c,ns:top.cp[c.id],attached:attachedTerminals(c),esr:c.esr>0&&['capacitor','electrolytic'].includes(c.type)?c.esr:0,core:c.type==='inductor'&&c.coreSaturation>0?c.coreSaturation:0,transit:physical&&c.transitTime>0?c.transitTime:0,stores:physical&&['npn','pnp'].includes(c.type)&&(c.transitTime>0||c.reverseTransitTime>0),delay:physical&&c.type==='comparator'&&c.delay>0?c.delay:0,kind:partKinds.get(c.type)||'other',extended:!basicTypes.has(c.type),physical:physical&&!calibratedTypes.has(c.type),events:wsReceivers.has(c.type)?protocolInputs.has(c.id):protocolSources.length>0,meter:c.type==='ohmmeter',sampled:sampledTypes.has(c.type),resistance:partKinds.get(c.type)==='resistance'?resistance(c):0,onResistance:limits.get(c).onResistance||.5,solution:null,acceptedV:null,answers:[null,null],luck:0,moving:0,emf:0}));
 // What comes from outside: a small capacitance from its source to the nodes and a voltage along the cables.
 const outside=mode==='transient'?cs.filter(c=>c.type==='emi'):[],noises=outside.filter(c=>followed(c,duration)),entry=noises.length?reachOf(noises,cs,top.cp,pins):{nodes:[],cables:new Map()},exposed=parts.filter(part=>entry.cables.has(part.c.id)).map(part=>({part,fields:entry.cables.get(part.c.id)}));let jumps=[];
 const expose=time=>{jumps=noises.map(c=>c.value*(disturbance(c,time)-disturbance(c,time-dt)));for(const {part,fields}of exposed)part.emf=fields.reduce((sum,f)=>sum+f.volts*disturbance(noises[f.index],time),0);};
 const device=(part,x,time,dc,holdSequential,sampleSolution)=>{
  if(!part.extended)return null;const {c,ns,answers}=part;
  // A model answers the same to the same: from one iteration to the next, and often from one step to the
  // next, most chips see nothing new.
  if(part.solution!==previous){part.solution=previous;if(part.acceptedV===null||!samePins(part.acceptedV,ns,previous))part.acceptedV=pinsAt(ns,previous);}
  // One answer is kept for each of the two phases of a step. A part that never repeats itself is only tried
  // now and then.
  const sampled=sampleSolution!==null&&part.sampled,slot=holdSequential?1:0,prior=devices[c.id],tried=part.luck>-24||(part.luck=(part.luck-1)%256)>-32;
  if(tried)for(let k=0;k<2;k++){
   const old=answers[k===0?slot:1-slot];if(old===null||old.dc!==dc||old.prior!==prior||old.acceptedV!==part.acceptedV)continue;const asked=old.context;
   if(asked.timed&&!(asked.clock===time&&asked.span===dt)||asked.phased&&(asked.held!==holdSequential||(sampled?asked.sample===null||!samePins(asked.sample,ns,sampleSolution):asked.sample!==null)))continue;
   if(samePins(old.v,ns,x)){part.luck=Math.min(8,Math.max(0,part.luck+3));return old.model;}
  }
  if(tried&&part.luck>-24)part.luck--;
  const v=pinsAt(ns,x),context=new Moment(v,part.acceptedV,prior||{},dc,part,temperature,agendaMCU,part.meter&&meterEnergized(c,time,dc,x),time,dt,holdSequential,sampled?pinsAt(ns,sampleSolution):null),model=buildExtended(c,context);
  // The voltage of a live net reaches an ohmmeter from outside its terminals.
  if(tried&&!part.meter)answers[slot]={v,model,context,dc,prior,acceptedV:part.acceptedV};return model;
 };const terminalNames=node=>cs.flatMap(c=>top.cp[c.id].map((n,i)=>n===node?c.ref+'.'+(i+1):null).filter(Boolean));
 // The free pole of a relay or the idle side of an isolator is not a mistake: nothing else is there.
 const unusedSide=node=>{const users=cs.filter(c=>top.cp[c.id].includes(node));return users.length===1&&top.cp[users[0].id].length>=4;};
 const diagnoseFloating=node=>{const out=Error('Circuito singular: nodo sin referencia en '+terminalNames(node).join(', ')+'. Conectá ese tramo al resto del circuito o a GND.');out.components=cs.filter(c=>top.cp[c.id].includes(node)).map(c=>c.id);return out;};
 const diagnoseSingular=error=>{const k=error.unknown-N,c=vs[k],same=c?vs.filter(o=>o!==c&&new Set([...top.cp[o.id].slice(0,2),...top.cp[c.id].slice(0,2)]).size<=2):[],names=[c?.ref,...same.map(o=>o.ref)].filter(Boolean),out=Error('Circuito singular: '+(names.length>1?names.join(' y ')+' son fuentes ideales en paralelo o forman un lazo sin resistencia.':(names[0]||'una fuente')+' queda en cortocircuito o forma un lazo de fuentes ideales.'));out.components=[c?.id,...same.map(o=>o.id)].filter(Boolean);return out;};
 // Discretizes y' as alpha*y+beta at the end of the current step. Gear-2 and the
 // trapezoidal rule are second order; both restart with Euler when no usable
 // history exists, and after an ideal source edge, where y' is discontinuous.
 const coefficients=(id,y1)=>{const h=dt,state=integrator[id];if(integration==='euler'||restartIntegration||!state)return {alpha:1/h,beta:-y1/h};if(integration==='trapezoidal')return {alpha:2/h,beta:-2*y1/h-state.slope};const r=h/state.step;if(!(r>.2&&r<2.4))return {alpha:1/h,beta:-y1/h};return {alpha:(1+2*r)/((1+r)*h),beta:(-(1+r)*y1+r*r/(1+r)*state.older)/h};};
 const accept=(id,y,{alpha,beta},weight=1)=>{const old=history[id]||0,state=integrator[id];if(adaptive){const scale=stateScale[id]=Math.max(stateScale[id]||0,Math.abs(y));if(state&&!restartIntegration){const predicted=old+(old-state.older)*dt/state.step;stepError=Math.max(stepError,weight*Math.abs(y-predicted)/(.02*Math.max(Math.abs(y),.05*scale)+1e-9));}}integrator[id]={older:old,step:dt,slope:alpha*y+beta};history[id]=y;};
 const sourceEdge=(a,b)=>{for(const c of cs)if(['pulse','clock'].includes(c.type)||['funcgen','isource'].includes(c.type)&&c.waveform===1){if(source(c,a,false)!==source(c,b,false))return true;}else if(adaptive&&['funcgen','isource'].includes(c.type)&&c.waveform===3){const f=c.frequency||100,o=(c.phase||0)/360+.5;if(Math.floor(a*f+o)!==Math.floor(b*f+o))return true;}for(const c of noises)if(disturbanceEdge(c,a,duration)<=b)return true;return false;};
 // A comparator does not answer at once: its decision walks from one end to the other and the output
 // changes at the middle, `delay` after the inputs cross. A shorter pulse does not get through.
 const decided=(c,wanted)=>{const old=history[c.id+'#d'],aim=wanted/(c.rail||12);return old===undefined?Math.sign(aim):Math.max(-1,Math.min(1,old+aim*dt/c.delay));},delayedOutput=s=>Math.max(-1,Math.min(1,s*20));
 const diodeModel=(forwardVoltage,seriesResistance,family,part=null)=>{const own=part&&diodeOf.get(part);if(own)return own;const id=forwardVoltage+'|'+seriesResistance+'|'+family+'|'+(part?.saturationCurrent||0)+'|'+(part?.ideality||0)+'|'+(part?.seriesResistance||0);let model=diodeModels.get(id);if(!model){model=diodeParameters({forwardVoltage,seriesResistance,temperature,...(diodeFamilies[family]||diodeFamilies.generic),...(part?.saturationCurrent>0?{saturationCurrent:part.saturationCurrent,ideality:part.ideality||1.8,seriesResistance:part.seriesResistance||seriesResistance}:{})});diodeModels.set(id,model);}if(part)diodeOf.set(part,model);return model;};
 const bjtParameters=c=>({betaForward:c.value,saturation:saturationAt(c.saturationCurrent??1e-14,temperature),betaReverse:c.reverseBeta??1,early:c.earlyVoltage??100,vt});
 const mosParameters=c=>({threshold:Math.abs(c.value),transconductance:c.transconductance??.1,lambda:c.lambda??.01});
 // A state that did not change stays the same object, and then the answer of its model is still good. One
 // that is always on the move is not compared every time.
 const kept=(part,next,prior)=>{if(prior===undefined||part.moving>0){part.moving--;return copyData(next);}if(sameData(next,prior))return prior;part.moving=6;return copyData(next);};
 // The accepted solution as each part sees it. Models with a state leave the next one in pendingDevices.
 const readExtended=(part,extended,x,dc,broken,pendingDevices)=>{const {c,ns}=part;const pinVoltages=ns.map(n=>get(x,n)),at=i=>i<0?0:pinVoltages[i],terminalCurrents=broken?ns.map(()=>0):descriptorCurrents(extended,pinVoltages);if(broken)for(let i=1;i<ns.length;i++){const leakage=(pinVoltages[0]-pinVoltages[i])*1e-10;terminalCurrents[0]+=leakage;terminalCurrents[i]-=leakage;}const reading={...(broken?{}:extended.meta),meta:broken?{}:extended.meta,voltage:at(extended.voltage.p)-at(extended.voltage.n),current:terminalCurrents[extended.currentPin]||0,power:terminalCurrents.reduce((sum,current,i)=>sum+pinVoltages[i]*current,0),node:pinVoltages[0],pinVoltages,terminalCurrents,referenceCurrent:-terminalCurrents.reduce((sum,current)=>sum+current,0)};if(!broken){const notes=Array.isArray(extended.meta.warnings)?extended.meta.warnings:typeof extended.meta.warnings==='string'?[extended.meta.warnings]:[];for(const note of [...notes,...(extended.meta.runtimeError?[extended.meta.runtimeError]:[])])if(typeof note==='string'&&note&&!warnings.includes(c.ref+': '+note))warnings.push(c.ref+': '+note);pendingDevices[c.id]=boardSpecs[c.type]?extended.next:kept(part,extended.next,devices[c.id]);}reading.effect=advanceThermal(c,reading,damage[c.id],dc?0:dt,faults,limits.get(c),restartIntegration);damage[c.id]=reading.effect;return reading;};
 // The current of a diode, with the one that its charge takes or gives, and the charge for the next step.
 const junctionCurrent=(part,v,law,dc)=>{
  if(!part.transit)return diodeEvaluate(v,law).current;const id=part.c.id+'#q';
  if(dc){const {current}=diodeEvaluate(v,law);history[id]=current;delete integrator[id];return current;}
  const k=coefficients(id,history[id]||0),e=chargedDiode(v,law,part.transit,k);accept(id,e.junction,k,Math.min(1,part.transit/dt));return e.current;
 };
 const read=(part,x,time,dc,holdSequential,sampleSolution,pendingDevices)=>{const {c,ns,kind}=part,p=ns[0],n=ns[1],z=ns[2],v=get(x,p)-get(x,n);let I=0;const broken=faults&&damage[c.id]?.failed,extended=device(part,x,time,dc,holdSequential,sampleSolution);if(extended)return readExtended(part,extended,x,dc,broken,pendingDevices);if(broken)I=v*1e-10;else if(kind==='resistance')I=(v-part.emf)/part.resistance;else if(kind==='switch')I=v*(c.value?1000:1e-12);else if(c.type==='current')I=c.value;else if(voltageIndex.has(c)){I=x[N+voltageIndex.get(c)];if(part.delay&&!dc){const id=c.id+'#d',rail=c.rail||12,s=decided(c,Math.max(-rail,Math.min(rail,c.value*(get(x,p)-get(x,n)))));accept(id,s,{alpha:1/dt,beta:-(history[id]??s)/dt},Math.min(1,c.delay/dt));}}else if(kind==='capacitor'){if(dc){I=0;history[c.id]=v;delete integrator[c.id];}else{const k=coefficients(c.id,history[c.id]||0);if(part.esr){I=c.value*(k.alpha*v+k.beta)/(1+k.alpha*c.value*part.esr);accept(c.id,v-part.esr*I,k);}else{I=c.value*(k.alpha*v+k.beta);accept(c.id,v,k);}}}else if(c.type==='inductor'){if(dc){I=v*1e6;history[c.id]=part.core?fluxOf(I,part.core):I;delete integrator[c.id];}else{const k=coefficients(c.id,history[c.id]||0);I=(v/c.value-k.beta)/k.alpha;accept(c.id,I,k);if(part.core)I=saturatedCurrent(I,part.core).current;}}else if(kind==='diode')I=physical?junctionCurrent(part,v,diodeModel(c.value,limits.get(c).onResistance||.5,c.type,c),dc):v>c.value?(v-c.value)/(limits.get(c).onResistance||.5):v*1e-10;else if(c.type==='zener'){const r=limits.get(c).onResistance||.5;I=physical?junctionCurrent(part,v,diodeModel(.7,r,'zener'),dc)-diodeEvaluate(-v,diodeModel(c.value,r,'zener')).current:(v>.7?(v-.7)/r:v*1e-10)-(-v>c.value?(-v-c.value)/r:-v*1e-10);}else if(c.type==='pot')I=(get(x,p)-get(x,z))/(c.value*Math.max(.001,Math.min(.999,c.position??.5)));else if(kind==='mos'){const s=c.type==='nmos'?1:-1;if(physical)I=s*mosEvaluate(s*(get(x,n)-get(x,z)),s*(get(x,p)-get(x,z)),mosParameters(c)).current;else{const over=s*(get(x,n)-get(x,z))-Math.abs(c.value);I=(get(x,p)-get(x,z))*(over>0?Math.min(10,over*.1):1e-10);}}else if(kind==='bjt'){const s=c.type==='npn'?1:-1;if(physical)I=s*bjtEvaluate(s*(get(x,n)-get(x,z)),s*(get(x,n)-get(x,p)),bjtParameters(c)).collector;else{const vbe=get(x,n)-get(x,z),vce=get(x,p)-get(x,z),on=s*vbe>.7,ib=on?(vbe-s*.7)/1000:vbe*1e-10,saturated=on&&c.value*s*ib>Math.max(0,s*vce)/.5;I=vce*1e-10+(on?saturated?2*vce:c.value*ib:0);}}
 const measuredVoltage=c.type==='logic'?-v:['npn','pnp','nmos','pmos'].includes(c.type)?get(x,p)-get(x,z):gateTypes.includes(c.type)||['opamp','comparator'].includes(c.type)?get(x,top.cp[c.id].at(-1)):v;const terminalCurrents=ns.map(()=>0);if(gateTypes.includes(c.type)||['opamp','comparator'].includes(c.type)){terminalCurrents[ns.length-1]=I;}else if(c.type==='logic'){terminalCurrents[0]=-I;terminalCurrents[1]=I;}else if(['npn','pnp'].includes(c.type)){const s=c.type==='npn'?1:-1,be=get(x,n)-get(x,z),ib=broken?0:physical?s*bjtEvaluate(s*be,s*(get(x,n)-get(x,p)),bjtParameters(c)).base:s*be>.7?(be-s*.7)/1000:be*1e-10;terminalCurrents[0]=I;terminalCurrents[1]=ib;terminalCurrents[2]=-I-ib;
  if(part.stores&&!broken){const e=bjtEvaluate(s*be,s*(get(x,n)-get(x,p)),bjtParameters(c));for(const [suffix,transit,current,other]of [['#f',c.transitTime,e.forward,2],['#r',c.reverseTransitTime,e.reverse,0]])if(transit>0){const id=c.id+suffix;if(dc){history[id]=current;delete integrator[id];continue;}const k=coefficients(id,history[id]||0),moved=s*transit*(k.alpha*current+k.beta);accept(id,current,k,Math.min(1,transit/dt));terminalCurrents[1]+=moved;terminalCurrents[other]-=moved;}I=terminalCurrents[0];}}else if(['nmos','pmos'].includes(c.type)){terminalCurrents[0]=I;terminalCurrents[2]=-I;}else if(c.type==='pot'){const pos=Math.max(.001,Math.min(.999,c.position??.5)),other=(get(x,n)-get(x,z))/(c.value*(1-pos));terminalCurrents[0]=I;terminalCurrents[1]=other;terminalCurrents[2]=-I-other;}else if(ns.length>1){terminalCurrents[0]=I;terminalCurrents[1]=-I;}
 if(broken){terminalCurrents.fill(0);for(let i=1;i<ns.length;i++){const leakage=(get(x,ns[0])-get(x,ns[i]))*1e-10;terminalCurrents[0]+=leakage;terminalCurrents[i]-=leakage;}I=terminalCurrents[c.type==='logic'?1:gateTypes.includes(c.type)||['opamp','comparator'].includes(c.type)?ns.length-1:0];}if(c.type==='emi'){const index=noises.indexOf(c),level=dc||index<0?0:c.value*disturbance(c,time);let sum=0;if(!dc)for(const e of entry.nodes)if(e.index===index){const taken=e.value/dt*(jumps[index]-get(x,e.node)+get(previous,e.node));sum+=taken;if(e.node===p)terminalCurrents[0]=-taken;}const out={voltage:level,current:sum,power:0,node:level,pinVoltages:[get(x,p)],terminalCurrents,referenceCurrent:-terminalCurrents[0]};out.effect=advanceThermal(c,out,damage[c.id],0,false,{});damage[c.id]=out.effect;return out;}const reading={voltage:measuredVoltage,current:I,power:broken?terminalCurrents.reduce((sum,current,i)=>sum+get(x,ns[i])*current,0):['pot','npn','pnp'].includes(c.type)?(get(x,p)-get(x,z))*terminalCurrents[0]+(get(x,n)-get(x,z))*terminalCurrents[1]:measuredVoltage*I,node:get(x,p),pinVoltages:ns.map(n=>get(x,n)),terminalCurrents,referenceCurrent:gateTypes.includes(c.type)||['opamp','comparator'].includes(c.type)?-terminalCurrents.reduce((sum,current)=>sum+current,0):0};
 reading.effect=advanceThermal(c,reading,damage[c.id],dc?0:dt,faults,limits.get(c),restartIntegration);damage[c.id]=reading.effect;return reading;};
 // Thresholds. A step that goes past a crossing is not accepted: another one ends right before it, and a
 // tiny one goes through. The result of the crossing then starts at its instant.
 const carriers=cs.filter(c=>c.type==='ac'||['funcgen','isource'].includes(c.type)&&[0,2,3].includes(c.waveform??0));
 // Too many cycles to follow each one: then only the oscillators are worth it.
 const few=carriers.reduce((n,c)=>n+duration*(c.frequency||100),0)<=20000;
 const watched=adaptive?parts.map(part=>({part,margins:crossingMargins(part.c)})).filter(w=>w.margins&&(few||w.part.c.type==='555')).map(w=>({...w,always:triggered(w.part.c),tries:[],jumps:[],found:[],skip:[],last:[],from:null,before:null})):[];
 // A clocked part sees what the others had one step before. A short step after each change makes a chain
 // of them settle at once, as nanoseconds are here, instead of one sample per stage.
 const clocked=cs.filter(c=>sampledTypes.has(c.type)&&!boardSpecs[c.type]&&!busTypes.includes(c.type)&&!wsReceivers.has(c.type)&&c.type!=='wscontroller'),chained=adaptive&&clocked.length>1,CHAIN=256;
 const locating=watched.length>0||chained||adaptive&&cs.some(c=>hastyTypes.has(c.type));
 let hurried=0;
 let soon=false,crossingWidth=0,landing=null,opened=resume,opening=null,crossed=false,delayed=false;
 const TRIES=20,JUMPS=3;
 const marginsAt=(w,from)=>{if(w.from!==previous){const old=w.before,elapsed=from-w.since;w.from=previous;w.since=from;w.last.length=0;w.before=w.margins(pinsAt(w.part.ns,previous),devices[w.part.c.id]||{});w.slope=old&&elapsed>0?w.before.map((m,i)=>(m-old[i])/elapsed):[];}return w.before;};
 const newSpan=(from,target)=>{hurried=0;for(const w of watched){w.tries.length=0;w.skip.length=0;}crossingWidth=Math.max((target-from)/1000,64*Number.EPSILON*Math.abs(target));if(!(landing>from))landing=null;if(!opened){opened=true;landing=opening=from+crossingWidth/2;}};
 // Null if the step can be accepted; otherwise the instant where it has to end.
 const shortened=(x,time,sampleSolution)=>{
  // Parts that switch on the frozen solution are judged on it: once they switch, feedback may take the
  // input back to where it was.
  let best=Infinity,found=null;crossed=delayed=false;
  for(const w of watched){
   if(faults&&damage[w.part.c.id]?.failed)continue;
   const before=marginsAt(w,time-dt),after=w.margins(pinsAt(w.part.ns,w.part.sampled&&sampleSolution||x),devices[w.part.c.id]||{});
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
     if(longer||time===landing){crossed=true;if(delayedTypes.has(w.part.c.type))delayed=true;}
     if(still&&Math.abs(a)>.1*Math.abs(b))w.jumps[i]=(w.jumps[i]||0)+1;else if(longer){w.found[i]=true;w.jumps[i]=0;}continue;
    }
    // An input that only ever jumps, as those between chips, is not worth more attempts.
    if(!w.always&&!w.found[i]&&w.jumps[i]>=JUMPS&&(w.jumps[i]=w.jumps[i]+1)%64)continue;
    if((w.tries[i]||0)>=TRIES)continue;
    w.last[i]={b,dt};
    // The slope of the last step tells where the crossing is when what follows it pushes the input away.
    const ramp=-a/(w.slope?.[i]*dt),secant=Math.abs(a)/(Math.abs(a)+Math.abs(b)),part=ramp>secant&&ramp<1&&!still?ramp:Math.min(secant,still?.125:1);if(part<best){best=part;found={w,i};}
   }
  }
  if(!found)return null;
  const from=time-dt,at=from+best*dt,edge=crossingWidth/4;found.w.tries[found.i]=(found.w.tries[found.i]||0)+1;
  if(at-edge>from+edge){landing=at+edge;return at-edge;}
  landing=null;return Math.min(at+edge,from+crossingWidth);
 };
 const run=(time,dc,physicalDt=outputDt)=>{dt=physicalDt;if(!dc&&noises.length)expose(time);const restarted=restartIntegration;if(!dc&&sourceEdge(lastSourceTime,time))restartIntegration=true;let x=previous.slice(),converged=false,sampleSolution=null,holdSequential=!dc&&hasSampled;const phases=holdSequential?2:1;
 // An iteration that runs away is a failed attempt, not the end: the recovery below may still solve it.
 let runaway=null;const newton=()=>{try{return iterate();}catch(error){if(!(error instanceof OutOfRangeError))throw error;runaway=error;return false;}};
 // Circuits with strong feedback can bounce between two states for ever. The last recovery walks
 // there in short steps instead.
 let stride=Infinity;
 const iterate=()=>{const attempts=stride<Infinity?Math.max(maxIterations,400):maxIterations;let older=null,bias=null,tries=0,quiet=false;for(let iter=0;iter<attempts;iter++){let limited=false;linear.clear();b.fill(0);const add=(r,col,v)=>{if(r>=0&&col>=0)linear.add(r,col,v);};const inject=(p,n,I)=>{if(p>=0)b[p]-=I;if(n>=0)b[n]+=I};const conduct=(p,n,g)=>{add(p,p,g);add(n,n,g);add(p,n,-g);add(n,p,-g)};const diode=(p,n,threshold,onResistance=.5,family='generic',part=null,held=null)=>{const v=(bias&&part?bias.get(part.id):undefined)??get(x,p)-get(x,n);if(physical){const law=diodeModel(threshold,onResistance,family,part),model=held&&!dc?chargedDiode(v,law,held.transit,coefficients(held.c.id+'#q',history[held.c.id+'#q']||0)):diodeEvaluate(v,law);conduct(p,n,model.conductance);inject(p,n,model.current-model.conductance*v);return;}const g=v>threshold?1/onResistance:1e-10;conduct(p,n,g);if(v>threshold)inject(p,n,-g*threshold);};for(const part of parts){const {c,ns,kind}=part,p=ns[0],n=ns[1],z=ns[2],v=get(x,p)-get(x,n);if(faults&&damage[c.id]?.failed){for(const other of ns.slice(1))conduct(p,other,1e-10);continue;}const extended=device(part,x,time,dc,holdSequential,sampleSolution);if(extended){const node=i=>i<0?-1:ns[i];for(const branch of extended.branches){const a=node(branch.p),z=node(branch.n);conduct(a,z,branch.g);inject(a,z,-branch.g*branch.emf);}for(const current of extended.currents)inject(node(current.p),node(current.n),current.current);for(const coupling of extended.couplings){const a=node(coupling.p),z=node(coupling.n),cp=node(coupling.cp),cn=node(coupling.cn);add(a,cp,coupling.g);add(a,cn,-coupling.g);add(z,cp,-coupling.g);add(z,cn,coupling.g);}continue;}if(kind==='resistance'){conduct(p,n,1/part.resistance);if(part.emf)inject(p,n,-part.emf/part.resistance);}else if(c.type==='pot'){const pos=Math.max(.001,Math.min(.999,c.position??.5));conduct(p,z,1/(c.value*pos));conduct(z,n,1/(c.value*(1-pos)));}else if(kind==='switch')conduct(p,n,c.value?1000:1e-12);else if(kind==='capacitor'){if(!dc){const k=coefficients(c.id,history[c.id]||0),share=part.esr?1/(1+k.alpha*c.value*part.esr):1;conduct(p,n,c.value*k.alpha*share);inject(p,n,c.value*k.beta*share);}}else if(c.type==='inductor'){if(dc)conduct(p,n,1e6);else{const k=coefficients(c.id,history[c.id]||0);if(part.core){const at=saturatedCurrent((v/c.value-k.beta)/k.alpha,part.core),g=at.slope/(c.value*k.alpha);conduct(p,n,g);inject(p,n,at.current-g*v);}else{conduct(p,n,1/(c.value*k.alpha));inject(p,n,-k.beta/k.alpha);}}}else if(c.type==='current')inject(p,n,c.value*homotopy.scale);else if(kind==='diode')diode(p,n,c.value,part.onResistance,c.type,c,part.transit?part:null);else if(c.type==='zener'){diode(p,n,.7,part.onResistance,'zener',null,part.transit?part:null);diode(n,p,c.value,part.onResistance,'zener');}else if(physical&&kind==='bjt'){
 // Ebers-Moll in NPN coordinates. Limit each junction against its last Newton
 // value, then stamp the linearization at the limited point.
 const s=c.type==='npn'?1:-1,model=bjtParameters(c),critical=criticalVoltage(model.saturation,vt),state=junctions[c.id]||(junctions[c.id]={vbe:.6,vbc:0}),vbe=junctionLimit(s*(get(x,n)-get(x,z)),state.vbe,vt,critical),vbc=junctionLimit(s*(get(x,n)-get(x,p)),state.vbc,vt,critical);state.vbe=vbe;state.vbc=vbc;
  // Still on its way to the voltage of the nodes: the nodes may stand still while it gets there.
  if(Math.abs(vbe-s*(get(x,n)-get(x,z)))>1e-6||Math.abs(vbc-s*(get(x,n)-get(x,p)))>1e-6)limited=true;
const e=bjtEvaluate(vbe,vbc,model);
 for(const [row,a,bb,constant]of [[p,e.dCollectorVbe,e.dCollectorVbc,s*(e.collector-e.dCollectorVbe*vbe-e.dCollectorVbc*vbc)],[n,e.dBaseVbe,e.dBaseVbc,s*(e.base-e.dBaseVbe*vbe-e.dBaseVbc*vbc)]]){add(row,n,a+bb);add(row,z,-a);add(row,p,-bb);add(z,n,-a-bb);add(z,z,a);add(z,p,bb);inject(row,z,constant);}
 // The charge of each junction follows its current: a saturated transistor takes time to let go.
 if(part.stores&&!dc)for(const [suffix,transit,current,slope,at,other]of [['#f',c.transitTime,e.forward,e.gForward,vbe,z],['#r',c.reverseTransitTime,e.reverse,e.gReverse,vbc,p]])if(transit>0){const k=coefficients(c.id+suffix,history[c.id+suffix]||0),g=transit*k.alpha*slope;conduct(n,other,g);inject(n,other,s*(transit*(k.alpha*current+k.beta)-g*at));}
}else if(physical&&kind==='mos'){
 const s=c.type==='nmos'?1:-1,vgs=s*(get(x,n)-get(x,z)),vds=s*(get(x,p)-get(x,z)),e=mosEvaluate(vgs,vds,mosParameters(c)),gm=e.dVgs,gds=e.dVds;add(p,n,gm);add(p,z,-gm-gds);add(p,p,gds);add(z,n,-gm);add(z,z,gm+gds);add(z,p,-gds);inject(p,z,s*(e.current-gm*vgs-gds*vds));
}else if(kind==='bjt'){const s=c.type==='npn'?1:-1,Vbe=s*(get(x,n)-get(x,z)),on=Vbe>.7,gb=on?1/1000:1e-10;conduct(n,z,gb);if(on){inject(n,z,-s*.7*gb);const ib=gb*(Vbe-.7),ce=s*(get(x,p)-get(x,z));if(c.value*ib>Math.max(0,ce)/.5)conduct(p,z,2);else {const beta=c.value;add(p,n,beta*gb);add(p,z,-beta*gb);add(z,n,-beta*gb);add(z,z,beta*gb);inject(p,z,-s*beta*gb*.7);}}conduct(p,z,1e-10);}else if(kind==='mos'){const s=c.type==='nmos'?1:-1,vgs=get(x,n)-get(x,z),vds=get(x,p)-get(x,z),over=s*vgs-Math.abs(c.value),g=over>0?Math.min(10,over*.1):1e-10,gm=over>0&&over<100?s*.1*vds:0;conduct(p,z,g);add(p,n,gm);add(p,z,-gm);add(z,n,-gm);add(z,z,gm);inject(p,z,-gm*vgs);}else if(c.type==='voltmeter')conduct(p,n,1e-12);else if(c.type==='emi')conduct(p,-1,1e-12);else if(c.type==='kicadpart')for(const node of ns)conduct(node,-1,OPEN_PART);}
 if(!dc)for(const j of parasitics){if(faults&&damage[j.c.id]?.failed)continue;const ns=top.cp[j.c.id],k=coefficients(j.id,history[j.id]||0);conduct(ns[j.a],ns[j.b],j.value*k.alpha);inject(ns[j.a],ns[j.b],j.value*k.beta);}
 if(!dc)for(const e of entry.nodes){const g=e.value/dt;conduct(e.node,-1,g);inject(e.node,-1,-g*(get(previous,e.node)+jumps[e.index]));}
 for(let i=0;i<vs.length;i++){const c=vs[i],ns=top.cp[c.id],k=N+i;if(faults&&damage[c.id]?.failed){add(k,k,1);b[k]=0;continue;}let p=ns[0],n=ns[1],value=source(c,time,dc)*homotopy.scale;if(c.type==='logic'){p=ns[1];n=ns[0];}if(gateTypes.includes(c.type)){const vals=ns.slice(0,-1).map(n=>get(x,n)>c.value/2);let out;switch(c.type){case 'and':out=vals.every(Boolean);break;case 'nand':out=!vals.every(Boolean);break;case 'or':out=vals.some(Boolean);break;case 'nor':out=!vals.some(Boolean);break;case 'xor':out=vals[0]!==vals[1];break;case 'xnor':out=vals[0]===vals[1];break;case 'not':out=!vals[0];break;default:out=vals[0];}value=out?c.value:0;p=ns.at(-1);n=-1;}else if(['opamp','comparator'].includes(c.type)){value=Math.max(-(c.rail||12),Math.min(c.rail||12,c.value*(get(x,ns[0])-get(x,ns[1]))));if(physical&&!dc&&c.delay>0&&c.type==='comparator')value=(c.rail||12)*delayedOutput(decided(c,value));p=ns[2];n=-1;}add(p,k,1);add(n,k,-1);add(k,p,1);add(k,n,-1);if(physical&&!dc&&c.type==='opamp'&&c.gbw>0){
 // One dominant pole, discretized implicitly: V(out) = a V(out)_prev + b (V+ - V-).
 const pole=dt*2*Math.PI*c.gbw/c.value,hold=1/(1+pole),gain=c.value*pole*hold,prior=get(previous,ns[2]),rail=c.rail||12,target=hold*prior+gain*(get(x,ns[0])-get(x,ns[1])),slew=c.slewRate>0?c.slewRate*dt:Infinity;
 if(Math.abs(target-prior)>slew)value=Math.max(-rail,Math.min(rail,prior+Math.sign(target-prior)*slew));else if(Math.abs(target)>rail)value=Math.sign(target)*rail;else{add(k,ns[0],-gain);add(k,ns[1],gain);value=hold*prior;}
}else if(c.type==='opamp'&&Math.abs(c.value*(get(x,ns[0])-get(x,ns[1])))<=(c.rail||12)){add(k,ns[0],-c.value);add(k,ns[1],c.value);value=0;}b[k]=value;}
 if(homotopy.stray)for(let i=0;i<N;i++){add(i,i,homotopy.stray);b[i]+=homotopy.stray*start[i];}
 const shunt=gshunt+homotopy.gmin;if(shunt>0)for(let i=0;i<N;i++)add(i,i,shunt);const candidate=linear.solveStamped(b);
 // When a bridge commutates, a diode that has to give way drags the gate drives with it. After a
 // few plain iterations, settle first which diodes conduct, with everything else in its place.
 if(iter>=5&&tries<8&&plainDiodes.length){const trial=new Map();let flips=false;for(const c of plainDiodes){const [p,n]=top.cp[c.id],was=bias?.get(c.id)??get(x,p)-get(x,n),now=get(candidate,p)-get(candidate,n);trial.set(c.id,now);if(was>.3!==now>.3&&Math.abs(now-was)>1)flips=true;}if(flips){bias=trial;tries++;continue;}}
 // A solution found with trial voltages still has to repeat itself with its own.
 if(bias)limited=true;bias=null;tries=0;let damping=iterationDamping(dampedComponents,top,x,candidate);if(stride<Infinity){let longest=0;for(let i=0;i<N;i++)longest=Math.max(longest,Math.abs(candidate[i]-x[i]));if(longest>stride)damping=Math.min(damping,stride/longest);}
 // Two pieces of a law can send the solution to each other for ever. Halving the jump lands
 // between them, and after a few halvings on the piece that holds the answer.
 else if(iter>=14&&older){let jump=0,back=0;for(let i=0;i<N;i++){jump=Math.max(jump,Math.abs(candidate[i]-x[i]));back=Math.max(back,Math.abs(candidate[i]-older[i]));}if(jump>1e-7&&back<.2*jump||jump>1e-3&&iter>=40)damping=Math.min(damping,.5);}
 if(iter>=12)older=x;const next=candidate;let delta=0;for(let i=0;i<size;i++){if(damping<1)next[i]=x[i]+damping*(next[i]-x[i]);delta=Math.max(delta,Math.abs(next[i]-x[i]));}
 if(iter===attempts-1){restless=0;for(let i=1;i<N;i++)if(Math.abs(next[i]-x[i])>Math.abs(next[restless]-x[restless]))restless=i;}x=next;if(damping===1&&!limited){if(delta<1e-7)return true;
 // High gain next to a high voltage leaves rounding noise above the absolute limit. Two rounds in a
 // row at that level mean that there is nothing left to correct.
 if(delta<1e-4){let largest=0;for(let i=0;i<size;i++)largest=Math.max(largest,Math.abs(x[i]));if(delta<2e-8*largest){if(quiet)return true;quiet=true;}else quiet=false;}else quiet=false;
 // The gain inside a chip multiplies that noise. After thirty rounds it does not get any smaller.
 if(iter>=30&&delta<2e-5)return true;}}return false;};
 // A plain Newton run solves almost everything. Otherwise recover in the same
 // order as SPICE: shunt a floating node, then gmin stepping, then source stepping.
 const start=x;
 const restart=()=>{x=start.slice();for(const id in junctions)delete junctions[id];};
 const guarded=()=>{try{return newton();}catch(error){if(!(error instanceof SingularMatrixError))throw error;if(error.unknown>=N)throw diagnoseSingular(error);if(!cs.some(c=>['capacitor','electrolytic'].includes(c.type)&&top.cp[c.id].includes(error.unknown))&&!unusedSide(error.unknown))throw diagnoseFloating(error.unknown);floatingNodes.add(error.unknown);gshunt=1e-12;restart();return newton();}};
 const walk=()=>{for(const step of [2,.25]){restart();stride=step;try{if(newton())return true;}finally{stride=Infinity;}}return false;};
 const stepping=()=>{for(let g=1e-2;g>=1e-13;g/=10){homotopy.gmin=g;const ok=newton();if(!ok)break;}homotopy.gmin=0;if(newton())return true;if(walk())return true;if(!dc)return false;restart();for(let k=1;k<=20;k++){homotopy.scale=k/20;const from=x.slice();if(newton())continue;x=from;stride=.25;const ok=newton();stride=Infinity;if(!ok){homotopy.scale=1;return false;}}homotopy.scale=1;return true;};
 // An island behind blocked junctions is held by leakages smaller than the rounding of its own
 // branches. One picofarad per node, only in the steps that need it, gives it a definite voltage.
 const held=()=>{if(dc)return false;restart();homotopy.stray=1e-12/dt;try{return homotopy.strayWorks=newton()||walk();}finally{homotopy.stray=0;}};
 // The island stays afloat for a while: the next steps go straight to what worked.
 const guess=()=>{if(homotopy.strayRun>0){homotopy.strayRun--;if(held())return true;restart();}if(guarded())return true;if(!homotopy.strayWorks||!held())return false;homotopy.strayRun=30;return true;};
 for(let phase=0;phase<phases;phase++){converged=guess();if(!converged){restart();try{converged=stepping();}finally{homotopy.gmin=0;homotopy.scale=1;}}
 if(!converged)converged=held();
 if(!converged){if(runaway)throw runaway;const near=restless<0?[]:cs.filter(c=>top.cp[c.id].includes(restless)),out=Error('El circuito no converge. Revisá realimentaciones y modelos no lineales; reducí el paso temporal.'+(near.length?' Ocurrió '+(dc?'':'en t = '+format(time,'s')+', ')+'cerca de '+near.slice(0,4).map(c=>c.ref).join(', ')+'.':''));out.components=near.map(c=>c.id);throw out;}if(holdSequential){sampleSolution=x.slice();holdSequential=false;}}
 if(watched.length&&!dc){const end=shortened(x,time,sampleSolution);if(end!==null&&end<time){restartIntegration=restarted;return {end};}}
 const readings=Object.create(null),pendingDevices=Object.create(null);for(const part of parts)readings[part.c.id]=read(part,x,time,dc,holdSequential,sampleSolution,pendingDevices);for(const j of parasitics){const r=readings[j.c.id],ns=top.cp[j.c.id],v=get(x,ns[j.a])-get(x,ns[j.b]);if(dc){history[j.id]=v;delete integrator[j.id];continue;}const k=coefficients(j.id,history[j.id]||0),i=j.value*(k.alpha*v+k.beta);accept(j.id,v,k);if(!r?.terminalCurrents)continue;r.terminalCurrents[j.a]+=i;r.terminalCurrents[j.b]-=i;if(j.a===0)r.current+=i;else if(j.b===0)r.current-=i;}
 const moved=chained&&clocked.some(c=>changedOutput(devices[c.id],pendingDevices[c.id]));
 Object.assign(devices,pendingDevices);previous=x;
 // A device that switches a capacitor abruptly asks for a fresh start: a second-order formula
 // would carry the old slope past the discontinuity.
 restartIntegration=Object.values(pendingDevices).some(next=>next?.restart===true);soon=locating&&(moved&&++hurried<=CHAIN||Object.values(pendingDevices).some(next=>next?.soon===true));lastSourceTime=time;return {time,nodes:expand(x),readings};};

 // Preserve every electrical protocol edge while retaining only the requested
 // output rows. Every accepted interval advances storage and thermal state by
 // its physical duration, never by a repeated visible-sample duration.
 const compactRow=row=>({...row,readings:Object.fromEntries(Object.entries(row.readings).map(([id,r])=>[id,{voltage:r.voltage,current:r.current,power:r.power,node:r.node,pinVoltages:r.pinVoltages,terminalCurrents:r.terminalCurrents,referenceCurrent:r.referenceCurrent,energy:r.effect?.energy}]))});
 const eventCaptureLimit=compactCapture?Math.min(32000,Math.max(1000,Math.floor(300000/Math.max(1,cs.length,N))-steps)):32000;
 let capturedEvents=0,captureLimited=false;
 const captureEvent=row=>{if(!captureEvents)return;if(capturedEvents>=eventCaptureLimit){captureLimited=true;return;}capturedEvents++;series.push({...compactRow(row),event:true});};
 // A spark or an edge from outside lasts less than a sample: the steps that follow it are kept too.
 const struck=noises.filter(c=>disturbanceEdge(c,0,duration)<Infinity);
 const strike=(row,from,to,last)=>{const shortest=struck.reduce((best,c)=>Math.min(best,disturbanceEdge(c,from,duration)-from),Infinity);if(to-from<2e-6&&shortest<2e-6)keepEdge(row,last);};
 // The rows on both sides of a crossing, so that the scope draws each edge at its instant. With more
 // edges than fit, none is kept: a trace that is exact only at the beginning would mislead.
 const edgeLimit=compactCapture?Math.min(8000,Math.max(1000,Math.floor(300000/Math.max(1,cs.length,N)))):32000;
 let edges=0,sharp=false;
 const settleEdge=(row,time,last,reset)=>{
  const arrived=time===landing&&time!==opening;
  if(crossed)restartIntegration=true;
  // What starts at the reset of a sawtooth may end before the next sample, and a part that answers one
  // step late needs a step to answer.
  if(reset||crossed&&delayed||soon)landing=time+crossingWidth/2;
  const wanted=crossed||arrived||sharp||landing>time&&landing-time<=crossingWidth;sharp=crossed;
  if(wanted)keepEdge(row,last);
 };
 const keepEdge=(row,last)=>{
  if(!captureEvents||edges>edgeLimit||last)return;
  if(++edges<=edgeLimit){series.push({...compactRow(row),event:true,edge:true});return;}
  let kept=0;for(const old of series)if(!old.edge)series[kept++]=old;series.length=kept;
 };
 // A bus or a sketch sets the pace of its own edges, not that of a timer or a filter beside it:
 // the local error of the capacitors and inductors shortens the steps here too.
 const paced=adaptive&&cs.some(c=>['capacitor','electrolytic','inductor'].includes(c.type));let pace=Infinity,shorter=Infinity;
 const runProtocolTo=target=>{let row=null,cut=Infinity;const span=target-protocolTime;if(locating)newSpan(protocolTime,target);if(paced)pace=Math.min(pace,span);
  while(protocolTime<target){const tolerance=16*Number.EPSILON*Math.max(1,Math.abs(protocolTime),Math.abs(target));let event=Infinity;
   for(const c of protocolComponents){if(faults&&damage[c.id]?.failed)continue;const next=nextProtocolEventTime(c,devices[c.id]||{},protocolTime,false);
    if(next!==Infinity&&(!Number.isFinite(next)||next<=protocolTime))throw Error('Agenda WS2812 inválida: el próximo evento debe estar en el futuro.');event=Math.min(event,next);}
   let mcuEvent=Infinity;if(agendaMCU)for(const c of microcontrollers){if(faults&&damage[c.id]?.failed)continue;mcuEvent=Math.min(mcuEvent,nextMicrocontrollerEventTime(c,devices[c.id]||{},protocolTime,false));}event=Math.min(event,mcuEvent,mcuSettlement);
   let busEvent=Infinity;for(const c of busParts)if(!(faults&&damage[c.id]?.failed))busEvent=Math.min(busEvent,nextBusEvent(c,devices[c.id],protocolTime));event=Math.min(event,busEvent);
   let next=target;if(event<=target+tolerance){const before=event-1e-9;next=Math.min(next,before>protocolTime+tolerance?before:event);}
   if(protocolReactive&&protocolSources.some(c=>!(faults&&damage[c.id]?.failed)&&protocolFrameActive(c,devices[c.id]||{},protocolTime))){
    // Refine threshold crossings more closely than a stable HIGH/LOW. A 50 ns
    // quantization alone can misclassify the 600 ns LOW following a ONE bit.
    const uncertain=protocolComponents.some(c=>{if(!wsReceivers.has(c.type))return false;const ns=top.cp[c.id],din=get(previous,ns[1])-get(previous,ns[2]);const bounds=stripSignalBounds(c);return din>bounds.low&&din<bounds.highLevel;});
    next=Math.min(next,protocolTime+(uncertain?10e-9:50e-9));
   }
   if(paced)next=Math.min(next,protocolTime+pace);
   next=Math.min(next,protocolTime+shorter,cut,landing>protocolTime?landing:Infinity);let reset=false;
   if(switchers.length||noises.length||(paced||watched.length)&&(periodic.length||watched.length&&few&&carriers.length)){const edge=nextEdge(protocolTime,next,1e-12);if(edge<next&&edge<=protocolTime+longestStep)reset=ramp;next=Math.min(next,protocolTime+longestStep,edge<Infinity?edge:next);}next=Math.min(next,protocolTime+resonantStep);
   if(Math.abs(next-target)<=tolerance)next=target;if(!(next>protocolTime))throw Error('Agenda WS2812 sin avance temporal.');
   if(++protocolSteps>(watched.length?10:1)*protocolLimit)throw Error(!protocolComponents.length?'Comunicación digital: se superó el límite de '+(watched.length?'1 000 000':'100 000')+' pasos internos. Reducí la duración de captura o hacé menos transferencias.':'Datos WS: se superó el límite de 100 000 pasos internos. Reducí la duración de captura, la frecuencia de tramas o la cantidad de píxeles.');
   stepError=0;const taken=next-protocolTime;try{const tried=run(next,false,taken);if(tried.end!==undefined){cut=tried.end;continue;}row=tried;cut=Infinity;}catch(error){
    // A failed step changes nothing yet, so retry it shorter, as between plain samples.
    cut=Infinity;
    if(taken<span/4096||taken<1e-12||/singular/i.test(error.message))throw error;shorter=taken/4;continue;
   }
   protocolTime=next;shorter=shorter*2<span?shorter*2:Infinity;
   if(paced){if(stepError>1)pace=Math.max(span/256,Math.min(pace,taken)/2);else if(stepError<.15&&taken>pace*.99)pace=Math.min(span,pace*2);}if(locating){if(crossed)pace=Math.min(pace,span/8);settleEdge(row,next,next>=target,reset);}if(struck.length)strike(row,next-taken,next,next>=target);
if(next>=mcuSettlement-tolerance)mcuSettlement=Infinity;if(Math.abs(next-mcuEvent)<=tolerance||Math.abs(next-busEvent)<=tolerance)mcuSettlement=next+1e-9;if(next<target&&next>=event-1e-9-tolerance)captureEvent(row);
  }return row;
 };
 // Local-error step control between output samples. Circuits made only of basic
 // elements can reject a step by restoring their small state; models with their
 // own memory shrink the next step instead, because their state is not cheap to undo.
 const switchers=mode==='transient'?cs.filter(c=>switchingTypes.has(c.type)):[],periodic=cs.filter(c=>['pulse','clock'].includes(c.type)||['funcgen','isource'].includes(c.type)&&[1,3].includes(c.waveform)),pwlTimes=cs.filter(c=>(c.type==='pwl'||c.type==='isource'&&c.waveform===9)&&!c.repeat).flatMap(c=>pwlBreakpoints(c));
 // Edges are approached from below: a backward method evaluates sources at the
 // end of the step, so landing on the edge would apply the new level too early.
 let ramp=false; // the edge found is the reset of a sawtooth
 const nextEdge=(from,to,guard)=>{let best=Infinity;ramp=false;const consider=(edge,reset=false)=>{if(edge>from+guard*1.5&&edge<best){best=edge;ramp=reset;}};for(const c of periodic){const f=c.frequency||100,offset=['funcgen','isource'].includes(c.type)?(c.phase||0)/360:0,first=Math.floor(from*f+offset);for(const cycle of [first,first+1,first+2])if(c.waveform===3&&c.type!=='pulse'&&c.type!=='clock')consider((cycle+.5-offset)/f,true);else for(const part of [0,c.duty??.5])consider((cycle+part-offset)/f);}
  // Between its peaks a carrier crosses a threshold at most once.
  if(watched.length&&few)for(const c of carriers)if(c.waveform!==3){const f=c.frequency||100,offset=(c.phase||0)/360,first=Math.floor(from*f+offset);for(const cycle of [first,first+1])for(const part of [.25,.75])consider((cycle+part-offset)/f);}for(const edge of pwlTimes)consider(edge);for(const c of noises)consider(disturbanceEdge(c,from+guard*1.5,duration));for(const c of switchers)for(const edge of switchingEdges(c,devices[c.id],from))consider(edge);return best<=to+guard?best-guard:Infinity;};
 // A switching converter needs several steps in each cycle, however far apart the samples are.
 // An oscillator starts from almost nothing: the steps have to follow the crystal before its amplitude
 // says so. In a longer capture its cycles are not to be seen, and it stays at rest beside its chip.
 const RESONANT_CYCLES=5000,cycles=switchers.reduce((n,c)=>n+duration*switchingFrequency(c),0),converters=switchers.filter(c=>!edgeOscillators.includes(c.type)),resonantStep=adaptive?Math.min(Infinity,...cs.filter(c=>c.type==='crystal'&&c.value*duration<=RESONANT_CYCLES).map(c=>1/(40*c.value)),...noises.map(c=>disturbanceStep(c,duration))):Infinity,longestStep=Math.min(resonantStep,converters.length?1/(Math.max(5,Math.min(16,400000/Math.max(1,cycles)))*Math.max(...converters.map(switchingFrequency))):Infinity);
 if(cycles>1e5)throw Error('La captura abarca '+Math.round(cycles)+' ciclos de conmutación: reducí la duración o la frecuencia del conversor.');
 const rollback=adaptive&&cs.every(c=>basicTypes.has(c.type));
 let subdivisions=resume&&initialState.subdivisions?initialState.subdivisions:adaptive||mode==='transient'&&cs.some(c=>switchingTypes.has(c.type))?16:1,lastAdvance=startTime,substeps=0;const substepBudget=250000;
 const advance=target=>{
  if(!adaptive&&!switchers.length&&!noises.length)return run(target,false);
  let time=lastAdvance,row=null,cut=Infinity;const span=target-time,tiny=span*1e-9;if(locating)newSpan(time,target);
  while(target-time>tiny){
   let next=Math.min(target,time+Math.min(span/subdivisions,longestStep));const guard=Math.min(span*1e-6,longestStep*1e-4),edge=nextEdge(time,next,guard),edgeHit=edge<Infinity;if(edgeHit)next=edge;else if(target-next<=tiny)next=target;
   const limit=Math.min(cut,landing>time?landing:Infinity),short=limit<next;if(short)next=limit;
   const saved=rollback?{history:{...history},integrator:{...integrator},damage:{...damage},previous,restart:restartIntegration,source:lastSourceTime}:null;
   const hit=edgeHit&&!short,reset=hit&&ramp;stepError=0;try{const tried=run(next,false,next-time);if(tried.end!==undefined){cut=tried.end;continue;}row=tried;cut=Infinity;}catch(error){
    cut=Infinity;
    // A failed step changes nothing yet, so retry it shorter, like SPICE.
    if(subdivisions>=4096||/singular/i.test(error.message))throw error;subdivisions*=4;continue;
   }substeps++;
   const refine=stepError>1&&subdivisions<256&&substeps<substepBudget&&!hit;
   if(refine&&saved){Object.assign(history,saved.history);for(const id in integrator)delete integrator[id];Object.assign(integrator,saved.integrator);Object.assign(damage,saved.damage);previous=saved.previous;restartIntegration=saved.restart;lastSourceTime=saved.source;subdivisions*=2;continue;}
   if(refine)subdivisions*=2;else if(stepError<.15&&subdivisions>1&&next-time>.99*span/subdivisions)subdivisions/=2;
   if(hit)subdivisions=Math.max(subdivisions,8);
   const last=target-next<=tiny;if(locating){if(crossed)subdivisions=Math.max(subdivisions,8);settleEdge(row,next,last,reset);}
   if(struck.length)strike(row,time,next,last);
   time=next;
  }
  lastAdvance=target;return row;
 };
 if(protocolMode&&protocolReactive)warnings.push('Datos WS: señal con elementos reactivos; resolución interna de hasta 50 ns durante los datos.');
 if(mode==='dc')series.push(run(0,true));else{if(!resume&&initialConditions==='op'){series.push(run(startTime,true));restartIntegration=true;}else series.push({time:startTime,...(!resume?{synthetic:true}:{}),nodes:expand(previous),readings:resume?initialState.readings:Object.fromEntries(cs.map(c=>[c.id,{voltage:0,current:0,power:0,node:0}]))});for(let i=1;i<=steps;i++){const row=protocolMode?runProtocolTo(sampleTime(i)):advance(sampleTime(i));series.push(compactCapture&&i<steps?compactRow(row):row);onProgress?.(i/steps,i*duration/steps,duration);}}if(captureLimited)warnings.push('Captura de eventos limitada a '+eventCaptureLimit+' flancos: reducí la base de tiempo para inspeccionar todos los pulsos.');const loose=[...floatingNodes].filter(n=>!unusedSide(n));if(loose.length)warnings.push('Nodo flotante (sin camino de continua a la referencia): '+loose.map(n=>terminalNames(n).join(', ')).join(' · ')+'. Se fijó con una conductancia de 1 pS.');const foreign=cs.filter(c=>c.type==='kicadpart'&&!c.inert).map(c=>c.ref);if(foreign.length)warnings.push('Sin modelo de simulación, quedan abiertas: '+foreign.slice(0,12).join(', ')+(foreign.length>12?' y '+(foreign.length-12)+' más':'')+'.');if(top.reference.automatic)warnings.push('Referencia automática: '+top.reference.component+' · terminal '+top.reference.terminal+' = 0 V (sin conexión a tierra física).');if(!physical&&cs.some(c=>['npn','pnp','nmos','pmos'].includes(c.type)))warnings.push('Transistores en nivel ideal: las protecciones usan límites genéricos editables.');for(const c of outside)if(!noises.includes(c))warnings.push(`${c.ref}: ${format(c.frequency,'Hz')} es demasiado rápido para una captura de ${format(duration,'s')}, así que ese ruido no se calculó. Reducí la duración.`);if(noises.length&&!entry.nodes.length&&!entry.cables.size)warnings.push(noises.map(c=>c.ref).join(', ')+': el ruido no llega a ningún nodo.');const cables=cableEffects(project,series,series.filter(r=>!r.synthetic));for(const [id,e]of cables)if(e.rms>e.limit)warnings.push(`Cable ${project.wires.findIndex(w=>w.id===id)+1}: ${format(Number(e.rms.toPrecision(3)),'A')} eficaces superan los ${format(Number(e.limit.toPrecision(2)),'A')} que admite su sección.`);const wireReadings=wireCurrents(project,series.at(-1).readings);// Ampacity is checked only for wires with a declared limit.
 const wireEffects=Object.fromEntries(project.wires.map(w=>cables.has(w.id)?[w.id,{...cables.get(w.id),cable:true,overloaded:cables.get(w.id).rms>cables.get(w.id).limit}]:[w.id,{current:wireReadings[w.id],limit:w.maxCurrent||null,overloaded:!!w.maxCurrent&&wireReadings[w.id]!==null&&wireReadings[w.id]>w.maxCurrent}]));return {series,readings:series.at(-1).readings,wireEffects,topology:whole,warnings,mode,duration,steps,startTime,integration,semiconductors,solverStats:{factorizations:linear.factorizations,reuses:linear.reuses,substeps},...(floatingNodes.size?{floatingNodes:[...floatingNodes]}:{}),...(linearize?{linearization:{matrix:linear.matrix().map(row=>Array.from(row)),size,nodes:N,cp:top.cp,solution:previous.slice(),sources:vs.map(c=>c.id),physical,temperature,shunt:gshunt}}:{}),...(compactCapture?{historyPointLimit:Math.max(2000,Math.min(96000,Math.floor(450000/Math.max(1,cs.length,N))))}:{}),...(resolutionWarning?{resolutionWarning}:{}),...(protocolMode?{protocol:{internalSteps:protocolSteps,capturedEvents,captureLimited,limit:protocolLimit,reactiveStep:protocolReactive?50e-9:null}}:{}),state:{key:stateKey,time:mode==='dc'?0:sampleTime(steps),...(mode==='transient'?{timeGrid:{origin:grid.origin,dt:outputDt,ticks:grid.ticks+steps},...(switchers.length?{subdivisions}:{})}:{}),history:{...history},integrator:{...integrator},devices,damage,solution:previous.slice(),readings:series.at(-1).readings}};}
export function checkCircuit(p){
 const issues=[];if(!p.components.length)return [{level:'error',message:'El esquema está vacío.'}];if(!p.components.some(c=>c.type==='ground'))issues.push({level:'warning',message:'Sin GND: se usará una referencia matemática automática de 0 V.'});
 const segments=segmentIndex(p.wires),holders=new Map();for(const c of p.components)for(const q of pins(c)){const k=pinKey(q);if(!holders.has(k))holders.set(k,new Set());holders.get(k).add(c.id);}
 const connected=(c,pt)=>{if(pt.key!==undefined||holders.get(pinKey(pt)).size>1)return true;let found=false;segments.touching(pt,()=>{found=true;});return found;};
 const foreign=p.components.filter(c=>c.type==='kicadpart'&&!c.inert);if(foreign.length)issues.push({level:'info',message:`${foreign.length===1?'1 parte importada no tiene':foreign.length+' partes importadas no tienen'} modelo de simulación: ${foreign.slice(0,8).map(c=>c.ref).join(', ')}${foreign.length>8?'…':''}`});
 for(const c of p.components){if(c.type!=='kicadpart'&&byType[c.type].model==='symbol')issues.push({level:'warning',message:c.ref+': símbolo sin modelo de simulación.'});const ps=pins(c),board=boardSpecs[c.type];
  // GPIOs, pulled-up RESET/EN and alternate board supply pins are optional.
  // Each MCU must still have one supply and one return physically connected.
  const required=board?[board.powerPins,board.groundPins].filter(group=>!group.some(i=>connected(c,ps[i]))).map(group=>group[0]):wsReceivers.has(c.type)?[0,1,2]:c.type==='rgbstrip'?[0,...([1,2,3].some(i=>connected(c,ps[i]))?[]:[1])]:ps.map((_,i)=>i);
  for(const i of required){if(['probe','emi'].includes(c.type)||c.ncPins?.includes(i))continue;if(!connected(c,ps[i]))issues.push({level:'warning',message:c.ref+': terminal '+(i+1)+' sin conectar.'});}
 }return issues;
}
function spicePrefix(c){if(['resistor','ldr','thermistor','fuse','lamp'].includes(c.type))return 'R';if(['capacitor','electrolytic'].includes(c.type))return 'C';if(c.type==='inductor')return 'L';if(['dc','battery','logic','ac','pulse','clock','ammeter','funcgen','pwl'].includes(c.type))return 'V';if(c.type==='current')return 'I';if(['diode','schottky','led','zener'].includes(c.type))return 'D';if(['npn','pnp'].includes(c.type))return 'Q';if(['nmos','pmos'].includes(c.type))return 'M';if(['opamp','vcvs'].includes(c.type))return 'E';if(c.type==='vccs')return 'G';if(c.type==='ccvs')return 'H';if(c.type==='cccs')return 'F';return null;}
function spiceIdentifiers(components){
 const entries=components.map(c=>({c,prefix:spicePrefix(c)})).filter(e=>e.prefix).map(e=>({...e,base:e.prefix+e.c.ref.replace(/[^A-Za-z0-9_]/g,'')}));
 const compare=(a,b)=>a<b?-1:a>b?1:0;entries.sort((a,b)=>compare(a.base.toLowerCase(),b.base.toLowerCase())||compare(a.base,b.base)||compare(a.c.id,b.c.id));
 const reserved=new Set(entries.map(e=>e.base.toLowerCase())),used=new Set(),ids=new Map();
 for(const {c,base}of entries){let id=base,suffix=2;while(used.has(id.toLowerCase())){do{id=base+'_'+suffix++;}while(reserved.has(id.toLowerCase())||used.has(id.toLowerCase()));}used.add(id.toLowerCase());ids.set(c.id,id);}return ids;
}
export function netlist(drawn){
 const project=withCables(drawn);
 const t=topology(project),ids=spiceIdentifiers(project.components),lines=['* '+project.name.replace(/[\r\n]/g,' '),'* CircuitLab Studio'],models=new Map(),model=(name,text)=>{models.set(name,text);return name;},node=n=>n<0?'0':String(n+1);
 for(const c of project.components){const ns=t.cp[c.id].map(n=>n<0?'0':String(n+1)).join(' '),id=ids.get(c.id),ref=c.ref.replace(/[^A-Za-z0-9_]/g,'');
  if(id&&id!==spicePrefix(c)+ref)lines.push('* '+id+' = '+c.ref+' ('+c.id+')');
  if(['resistor','ldr','thermistor','fuse','lamp'].includes(c.type))lines.push(id+' '+ns+' '+resistance(c));
  else if(['capacitor','electrolytic'].includes(c.type)){const [a,b]=ns.split(' ');if(c.esr>0)lines.push(id+' '+a+' '+id+'_X '+c.value,'R'+id+'_ESR '+id+'_X '+b+' '+c.esr);else lines.push(id+' '+ns+' '+c.value);}
  else if(c.type==='inductor')lines.push(id+' '+ns+' '+c.value+(c.coreSaturation>0?' ; el núcleo satura en '+c.coreSaturation+' A':''));
  else if(['dc','battery'].includes(c.type))lines.push(id+' '+ns+' DC '+c.value);
  else if(c.type==='logic')lines.push(id+' '+[...t.cp[c.id]].reverse().map(n=>n<0?'0':String(n+1)).join(' ')+' DC '+c.value);
  else if(c.type==='ac')lines.push(id+' '+ns+' SIN('+(c.offset||0)+' '+c.value+' '+(c.frequency||100)+' 0 0 '+(c.phase||0)+') AC 1');
  else if(['pulse','clock'].includes(c.type)){const period=1/(c.frequency||100);lines.push(id+' '+ns+' PULSE(0 '+c.value+' 0 1n 1n '+period*(c.duty??.5)+' '+period+')');}
  else if(c.type==='current')lines.push(id+' '+ns+' DC '+c.value);
  else if(c.type==='ammeter')lines.push(id+' '+ns+' 0');
  else if(['diode','schottky','led','zener'].includes(c.type)){const family=diodeFamilies[c.type],forward=c.type==='zener'?.7:c.value,{saturation}=diodeParameters({forwardVoltage:forward,seriesResistance:c.seriesResistance||.5,...family,...(c.saturationCurrent>0?{saturationCurrent:c.saturationCurrent,ideality:c.ideality||family.ideality}:{})}),name=model('D_'+(c.part||c.type+'_'+c.value).replace(/\W/g,'_'),'D(IS='+saturation.toExponential(4)+' N='+(c.ideality||family.ideality)+' RS='+(c.seriesResistance||.5)+(c.junctionCapacitance?' CJO='+c.junctionCapacitance:'')+(c.transitTime?' TT='+c.transitTime:'')+(c.type==='zener'?' BV='+c.value+' IBV=0.01':'')+')');lines.push(id+' '+ns+' '+name);}
  else if(['npn','pnp'].includes(c.type)){const [col,base,emitter]=t.cp[c.id].map(node),name=model('Q_'+(c.part||c.type+'_'+c.value).replace(/\W/g,'_'),c.type.toUpperCase()+'(BF='+c.value+' IS='+(c.saturationCurrent??1e-14)+' VAF='+(c.earlyVoltage??100)+(c.cje?' CJE='+c.cje:'')+(c.cjc?' CJC='+c.cjc:'')+(c.transitTime?' TF='+c.transitTime:'')+(c.reverseTransitTime?' TR='+c.reverseTransitTime:'')+')');lines.push([id,col,base,emitter,name].join(' '));}
  else if(['nmos','pmos'].includes(c.type)){const [drain,gate,source]=t.cp[c.id].map(node),name=model('M_'+(c.part||c.type+'_'+c.value).replace(/\W/g,'_'),c.type.toUpperCase()+'(LEVEL=1 VTO='+c.value+' KP='+(c.transconductance??.1)+' LAMBDA='+(c.lambda??.01)+(c.cgs?' CGSO='+c.cgs:'')+(c.cgd?' CGDO='+c.cgd:'')+')');lines.push([id,drain,gate,source,source,name].join(' '));}
  else if(c.type==='opamp'){const [plus,minus,out]=t.cp[c.id].map(node);lines.push([id,out,'0',plus,minus,c.value].join(' ')+' ; sin límites de salida');}
  else if(['vcvs','vccs'].includes(c.type)){const [cp,cn,p,n]=t.cp[c.id].map(node);lines.push([id,p,n,cp,cn,c.value].join(' '));}
  else if(['ccvs','cccs'].includes(c.type)){const [cp,cn,p,n]=t.cp[c.id].map(node),sense='V'+id+'_S';lines.push([sense,cp,cn,'0'].join(' '),[id,p,n,sense,c.value].join(' '));}
  else if(c.type==='funcgen'){const f=c.frequency||100,period=1/f,a=c.value,o=c.offset||0,shape=c.waveform??0;lines.push(id+' '+ns+' '+(shape===1?'PULSE('+(o-a)+' '+(o+a)+' 0 1n 1n '+period*(c.duty??.5)+' '+period+')':shape===2?'PULSE('+(o-a)+' '+(o+a)+' 0 '+period/2+' '+period/2+' 1n '+period+')':shape===3?'PULSE('+(o-a)+' '+(o+a)+' 0 '+period+' 1n 1n '+period+')':'SIN('+o+' '+a+' '+f+' 0 0 '+(c.phase||0)+')')+' AC 1');}
  else if(c.type==='pwl')lines.push(id+' '+ns+' PWL('+String(c.points).replace(/,\s+/g,' ')+')');
  else if(['ground','probe','voltmeter','netlabel','note'].includes(c.type))lines.push('* '+ref+' '+ns);
  else lines.push('* NO EXPORTADO: '+ref+' '+c.name+', agregar modelo SPICE compatible');
 }
 for(const [name,text]of models)lines.push('.model '+name+' '+text);lines.push('.op','.end');return lines.join('\n');
}
