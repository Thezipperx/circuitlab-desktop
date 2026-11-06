import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent,pins,byType,catalog} from '../dist/catalog.mjs';
import {validateProject,validateProperty} from '../dist/project.mjs';
import {buildLedStrip,controllerDataLevel,controllerPixelColors,nextProtocolEventTime,protocolFrameActive} from '../dist/led-strips.mjs';
import {descriptorCurrents} from '../dist/device-core.mjs';
import {simulate} from '../dist/engine.mjs';
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}; tolerance ${t}`);
function network(){const p={version:1,id:'led-network',name:'LED electrical test',components:[],wires:[]},nets=new Map();const add=(type,names,value,extra={})=>{const j=p.components.length,c=makeComponent(type,1000+j*10000,1000+j*10000,p.components);Object.assign(c,extra);if(value!==undefined)c.value=value;p.components.push(c);pins(c).forEach((point,i)=>{const name=names[i];if(name===null)return;if(!nets.has(name))nets.set(name,-1000-nets.size*100);const x=c.x+(point.x<c.x?-1:1)*(300+i*20),y=nets.get(name);p.wires.push({id:'w'+j+'_'+i,points:[point,{x,y:point.y},{x,y},{x:-1000,y}]});});return c;};return {p,add};}
function conserved(p,r){for(const row of r.series.filter(row=>!row.synthetic)){const sums=Array(r.topology.nodes.length).fill(0);let power=0;for(const c of p.components){const q=row.readings[c.id];assert.ok(Number.isFinite(q.power));power+=q.power;q.terminalCurrents.forEach((current,i)=>{const n=r.topology.cp[c.id][i];if(n>=0)sums[n]+=current;});}sums.forEach(current=>near(current,0,1e-7));near(power,0,1e-6);}}
function sample(c,prior,time,din=0,rail=5,extra={}){const v=[rail,din,0,0];return buildLedStrip(c,{v,acceptedV:v,sampleV:v,prior,dt:1e-7,time,dc:false,protocolEvents:true,...extra});}
const bits=colors=>colors.flatMap(([r,g,b])=>[g,r,b].flatMap(byte=>Array.from({length:8},(_,i)=>byte>>(7-i)&1)));
function send(c,colors,start=0,prior={},options={}){let state=sample(c,prior,start,0).next;state=sample(c,state,start+.0003,0).next;let at=start+.000301;for(const bit of bits(colors)){state=sample(c,state,at,options.highVoltage??5).next;state=sample(c,state,at+(bit?.65:.3)*1e-6,0).next;at+=1.25e-6;}state=sample(c,state,at+.000301,0).next;return {state,reading:sample(c,state,at+.000302,0).meta,time:at+.000302};}

test('LED models have fixed rotated pins, bounded integer lengths and validated JSON parameters',()=>{
 assert.equal(catalog.filter(c=>['rgbstrip','ws2812','wscontroller'].includes(c.type)).length,3);
 for(const type of ['rgbstrip','ws2812','wscontroller']){const c=makeComponent(type,0,0);assert.equal(byType[type].model,'dynamic');const original=pins(c);for(const ledCount of type==='rgbstrip'?[3,300]:[1,120]){c.ledCount=ledCount;for(const rotation of [0,90,180,270]){c.rotation=rotation;const p=validateProject({version:1,id:'pin-test',name:'Pins',components:[c],wires:[]});assert.equal(p.components[0].ledCount,ledCount);c.rotation=0;assert.deepEqual(pins(c),original);}}for(const n of [0,-1,1.5,NaN,Infinity,type==='rgbstrip'?301:121])assert.throws(()=>validateProperty(c,'ledCount',n));}
 const rgb=makeComponent('rgbstrip',0,0);assert.throws(()=>validateProperty(rgb,'ledCount',4),/grupos de tres/);const tx=makeComponent('wscontroller',0,0);tx.ledCount=120;assert.throws(()=>validateProperty(tx,'frameInterval',.001),/intervalo/);for(const key of ['red','green','blue'])for(const value of [-1,256,.5])assert.throws(()=>validateProperty(tx,key,value));
 const imported={version:1,id:'bad-led-json',name:'Import',components:[{...rgb,ledCount:4}],wires:[]};assert.throws(()=>validateProject(imported),/grupos de tres/);
});

test('RGB twelve-volt strip follows independent series LED/resistor load lines and conservation',()=>{
 for(const ledCount of [3,12,60,300])for(const voltage of [-12,0,9,12,15]){const f=network();f.add('dc',['v','g'],voltage);f.add('ground',['g']);const strip=f.add('rgbstrip',['v','g','g','g'],12,{ledCount}),r=simulate(f.p,{mode:'dc',faults:false}),q=r.readings[strip.id],groups=ledCount/3;
  const expected=[Math.max(0,(voltage-6)/300*groups),Math.max(0,(voltage-9)/150*groups),Math.max(0,(voltage-9)/150*groups)];expected.forEach((current,i)=>near(q.meta.channelCurrents[i],current));near(q.current,expected.reduce((a,b)=>a+b,0),1e-7);if(voltage===12){near(q.current,.02*ledCount);near(q.power,.24*ledCount);assert.deepEqual(q.meta.pixelColors,Array.from({length:ledCount},()=>[255,255,255]));}if(voltage<=0)assert.ok(q.meta.pixelColors.every(pixel=>pixel.every(value=>value===0)));conserved(f.p,r);
 }
});

test('RGB open returns stay dark, unequal returns select actual channels and NMOS loads affect voltage',()=>{
 for(const returns of [['g',null,null],[null,'g',null],[null,null,'g']]){const f=network();f.add('dc',['v','g'],12);f.add('ground',['g']);const s=f.add('rgbstrip',['v',...returns],12,{ledCount:60}),r=simulate(f.p,{faults:false}),q=r.readings[s.id];q.meta.channelCurrents.forEach((current,i)=>near(current,returns[i]==='g'?.4:0));conserved(f.p,r);}
 const f=network();f.add('dc',['v','g'],12);f.add('dc',['gate','g'],5);f.add('ground',['g']);const s=f.add('rgbstrip',['v','red','g','g'],12,{ledCount:18});f.add('nmos',['red','gate','g'],2);const r=simulate(f.p,{faults:false});near(r.readings[s.id].meta.channelCurrents[0],6/(50+1/.3));assert.ok(r.readings[s.id].pinVoltages[1]>.3);conserved(f.p,r);
});

test('WS controller emits exact GRB/MSB pulse edges from one physical data pin',()=>{
 const c=makeComponent('wscontroller',0,0);Object.assign(c,{ledCount:1,pattern:0,red:1,green:128,blue:85});const expected=bits([[1,128,85]]);let at=0;
 expected.forEach((bit,i)=>{const rise=nextProtocolEventTime(c,{},at);near(rise,.0003+i*1.25e-6,1e-12);assert.equal(controllerDataLevel(c,{},rise),true);const fall=nextProtocolEventTime(c,{},rise);near(fall-rise,(bit?.65:.3)*1e-6,1e-12);assert.equal(controllerDataLevel(c,{},fall),false);at=fall;});near(nextProtocolEventTime(c,{},at),.1003,1e-12);assert.equal(protocolFrameActive(c,{},.0003),true);assert.equal(protocolFrameActive(c,{},.001),false);assert.equal(nextProtocolEventTime(c,{},0,true),Infinity);
 const rail=5,data=rail*1000/1025,v=[rail,0,data],q=buildLedStrip(c,{v,acceptedV:v,sampleV:v,prior:{powered:true,origin:0},dt:1e-9,time:.0003,dc:false}),currents=descriptorCurrents(q,v);near(currents[0],.001+rail/1025);near(currents[2],-rail/1025);near(currents.reduce((a,b)=>a+b,0),0);assert.ok(!q.currents.length&&!q.couplings.length,'passive drivers introduce no energy source');
});

test('WS decodes known words, including 120 pixels, and computes nominal electrical current',()=>{
 for(const colors of [[[0,0,0]],[[255,0,0]],[[0,255,0]],[[0,0,255]],[[255,255,255]],[[128,64,32]],Array.from({length:120},(_,i)=>[i,255-i,(i*37)%256])]){const c=makeComponent('ws2812',0,0);c.ledCount=colors.length;const {state,reading}=send(c,colors);assert.equal(state.frames,1);assert.equal(state.frameValid,true);assert.equal(state.error,null);assert.deepEqual(state.latchedPixelColors,colors);assert.deepEqual(reading.pixelColors,colors);const expected=colors.length*.0006+colors.flat().reduce((a,b)=>a+b/255*.012,0);near(reading.totalCurrent,expected);assert.equal(state.pendingBits.length,0);assert.ok(JSON.stringify(state).length<12000,'receiver state is bounded');assert.equal(nextProtocolEventTime(c,state,.01),Infinity);}
});

test('Receiver latches after LOW reset, preserves untouched pixels and rejects malformed/incomplete frames',()=>{
 const c=makeComponent('ws2812',0,0);c.ledCount=3;let result=send(c,[[10,20,30],[40,50,60],[70,80,90]]);result=send(c,[[255,0,0]],result.time+.001,result.state);assert.equal(result.state.frames,2);assert.deepEqual(result.state.latchedPixelColors,[[255,0,0],[40,50,60],[70,80,90]]);
 const before=structuredClone(result.state);let s=sample(c,before,result.time+.001,0).next;s=sample(c,s,result.time+.001301,5).next;s=sample(c,s,result.time+.0013011,0).next;s=sample(c,s,result.time+.0017,0).next;assert.equal(s.frames,2);assert.deepEqual(s.latchedPixelColors,before.latchedPixelColors);assert.equal(s.frameValid,false);assert.match(s.error,/HIGH/);
 let incomplete=sample(c,{},0,0).next;incomplete=sample(c,incomplete,.000301,5).next;incomplete=sample(c,incomplete,.0003013,0).next;incomplete=sample(c,incomplete,.0007,0).next;assert.equal(incomplete.frames,0);assert.match(incomplete.error,/incompleta/);
});

test('Invalid input levels cannot fabricate a successful frame, and initial HIGH invents no edge',()=>{
 const c=makeComponent('ws2812',0,0);c.ledCount=1;const attenuated=send(c,[[255,255,255]],0,{}, {highVoltage:2.5});assert.equal(attenuated.state.frames,0);assert.deepEqual(attenuated.state.latchedPixelColors,[[0,0,0]]);let s=sample(c,{},0,5).next;s=sample(c,s,.0000003,0).next;s=sample(c,s,.0004,0).next;assert.equal(s.frames,0);assert.deepEqual(s.latchedPixelColors,[[0,0,0]]);
 const outOfRange=send(c,[[255,255,255]],0,{}, {highVoltage:6});assert.equal(outOfRange.state.frames,0);assert.match(outOfRange.state.error,/rango/);
});

test('Brief analog edge crossings do not announce a persistent indeterminate DIN level',()=>{
 const c=makeComponent('ws2812',0,0);c.ledCount=1;let q=sample(c,{},0,0);q=sample(c,q.next,.000301,1.5);assert.deepEqual(q.meta.warnings,[]);q=sample(c,q.next,.00030105,1.5);assert.deepEqual(q.meta.warnings,[]);q=sample(c,q.next,.0003012,1.5);assert.ok(q.meta.warnings.some(s=>s.includes('indeterminado')));q=sample(c,q.next,.0003013,5);assert.deepEqual(q.meta.warnings,[]);
});

test('WS accepted state is immutable during Newton, survives JSON and clears on power loss or length change',()=>{
 const c=makeComponent('ws2812',0,0);c.ledCount=1;const result=send(c,[[64,128,255]]),saved=JSON.parse(JSON.stringify(result.state)),old=JSON.stringify(saved),a=sample(c,saved,result.time+.001,5),b=sample(c,saved,result.time+.001,5);assert.deepEqual(a,b);assert.equal(JSON.stringify(saved),old);const held=sample(c,saved,result.time+.001,5,5,{holdSequential:true});assert.deepEqual(held.next,saved);assert.equal(JSON.stringify(saved),old);const off=sample(c,saved,result.time+.001,0,0);assert.equal(off.next.powered,false);assert.deepEqual(off.meta.pixelColors,[[0,0,0]]);c.ledCount=2;const changed=sample(c,saved,result.time+.001,0);assert.equal(changed.next.frames,0);assert.deepEqual(changed.next.latchedPixelColors,[[0,0,0],[0,0,0]]);
});

test('DOUT regenerates only the tail, uses the accepted prefix count and conserves driver power',()=>{
 const c=makeComponent('ws2812',0,0);c.ledCount=1;const initial=sample(c,{},0,0).next;const prior={...initial,powered:true,synced:true,bitsReceived:24},out=5*1000/1025,v=[5,5,0,out],q=buildLedStrip(c,{v,acceptedV:[5,0,0,0],sampleV:[5,0,0,0],prior,dt:1e-9,time:.001,dc:false,holdSequential:true,protocolEvents:true}),currents=descriptorCurrents(q,v);assert.equal(q.meta.doutEnabled,true);near(currents[3],-5/1025);near(currents.reduce((a,b)=>a+b,0),0);assert.ok(!q.currents.length&&!q.couplings.length);const prefix=buildLedStrip(c,{v:[5,5,0,0],prior:{...prior,bitsReceived:23},dt:1e-9,time:.001,dc:false,holdSequential:true});assert.equal(prefix.meta.doutEnabled,false);near(descriptorCurrents(prefix,[5,5,0,0])[3],0);
});

test('WS DC reads an actual powered standby device while stopping protocol reception',()=>{
 const c=makeComponent('ws2812',0,0);c.ledCount=10;const q=sample(c,{},0,0,5,{dc:true});assert.equal(q.meta.powered,true);assert.equal(q.meta.dcProtocolStopped,true);assert.equal(q.meta.frames,0);assert.deepEqual(q.meta.pixelColors,Array.from({length:10},()=>[0,0,0]));near(descriptorCurrents(q,[5,0,0,0])[0],.006);assert.equal(q.next.powered,false,'DC leaves the transient receiver unstarted');const off=sample(c,{},0,0,0,{dc:true});assert.equal(off.meta.powered,false);
});

test('Controller patterns are bounded, change the transmitted pixel and enforce frame timing',()=>{
 const c=makeComponent('wscontroller',0,0);Object.assign(c,{ledCount:4,red:10,green:20,blue:30});assert.deepEqual(controllerPixelColors(c,0),[[10,20,30],[0,0,0],[0,0,0],[0,0,0]]);assert.deepEqual(controllerPixelColors(c,3),[[0,0,0],[0,0,0],[0,0,0],[10,20,30]]);c.pattern=2;const rainbow=controllerPixelColors(c,0);assert.deepEqual(rainbow[0],[255,0,0]);assert.ok(rainbow.flat().every(v=>Number.isInteger(v)&&v>=0&&v<=255));assert.throws(()=>validateProperty(c,'pattern',3));
 const v=[5,0,0],a=buildLedStrip(c,{v,acceptedV:v,sampleV:v,prior:{},dt:.01,time:0,dc:false}),old=JSON.stringify(a.next),b=buildLedStrip(c,{v,acceptedV:v,sampleV:v,prior:a.next,dt:.01,time:.01,dc:false});assert.equal(JSON.stringify(a.next),old);assert.equal(b.next.origin,0);assert.equal(b.meta.txPixelColors.length,4);const off=buildLedStrip(c,{v:[0,0,0],acceptedV:[0,0,0],sampleV:[0,0,0],prior:b.next,dt:.01,time:.02,dc:false});assert.equal(off.next.powered,false);const on=buildLedStrip(c,{v,acceptedV:v,sampleV:v,prior:off.next,dt:.01,time:.03,dc:false});assert.equal(on.next.origin,.03);
});
