import test from 'node:test';
import assert from 'node:assert/strict';
import {appendTrace} from '../dist/live.mjs';
import {simulate} from '../dist/engine.mjs';
import {loadExample} from '../dist/examples.mjs';
import {ratingsOf} from '../dist/ratings.mjs';
import {advanceThermal} from './reference-laws.mjs';
import {CurrentFlowView} from '../dist/current-flow.mjs';

function referenceAppend(previous,incoming,span,maxPoints=96000){
 maxPoints=Math.min(maxPoints,incoming.historyPointLimit||maxPoints);
 const end=incoming.state.time,start=Math.max(0,end-span),series=[...(previous?.series||[]),...incoming.series.slice(previous?1:0)].filter(s=>s.time>=start-1e-12),reduced=series.length>maxPoints?series.slice(-maxPoints):series;
 return {...incoming,series:reduced,startTime:start,duration:span,historyPartial:!!(series.length>maxPoints||(previous?.historyPartial&&reduced[0]?.time>start+1e-12))};
}
test('Live history keeps the exact consecutive window, duplicate event times and partial-history flag',()=>{
 let actual=null,expected=null;
 for(let batch=0;batch<80;batch++){
  const start=batch*.025,series=Array.from({length:26},(_,i)=>({time:start+i*.001,reading:i}));
  // Protocol captures can have duplicate times; retain their exact order.
  series.splice(9,0,{time:series[8].time,event:true,reading:-1});
  const incoming={series,state:{time:series.at(-1).time},historyPointLimit:batch%3===0?57:90};
  actual=appendTrace(actual,incoming,.14,70);expected=referenceAppend(expected,incoming,.14,70);assert.deepEqual(actual,expected);
  assert.equal(actual.series.at(-1),incoming.series.at(-1));
 }
});
test('Live history handles empty chunks and never mutates source arrays',()=>{
 for(const maxPoints of [0,1,2,2.5,-1,Infinity,96000])for(const prior of [null,{series:[]},{series:[{time:0},{time:.5},{time:1}],historyPartial:true}])for(const series of [[],[{time:1}],[{time:1},{time:1.1}]]){
  const incoming={series,state:{time:1.1}},before=structuredClone([prior,incoming]);
  assert.deepEqual(appendTrace(prior,incoming,.6,maxPoints),referenceAppend(prior,incoming,.6,maxPoints));assert.deepEqual([prior,incoming],before);
 }
});
test('Precomputed thermal limits preserve overload, failure and recovery behavior',()=>{
 for(const example of ['fault-led','fault-resistor','fault-fuse','component-electrolytic']){
  const project=loadExample(example);
  for(const c of project.components){const limits=ratingsOf(c);for(const enabled of [true,false])for(const dt of [0,1e-6,.2])for(const prior of [{},{heat:2,failed:true,reason:'Falla previa'}]){
   const reading={voltage:-30,current:2,power:40};assert.deepEqual(advanceThermal(c,reading,prior,dt,enabled,limits),advanceThermal(c,reading,prior,dt,enabled));
  }}
 }
});
test('Simulation refreshes changed ratings between live batches and leaves accepted state untouched',()=>{
 const project=loadExample('divider'),resistor=project.components[2],options={mode:'transient',duration:.02,steps:20};
 const first=simulate(project,options),snapshot=JSON.stringify(first.state);resistor.ratings={maxPower:.0001,thermalTime:.001};
 const next=simulate(project,{...options,initialState:first.state});assert.equal(next.readings[resistor.id].effect.failed,true);assert.equal(JSON.stringify(first.state),snapshot);
});
test('Disabling current animation avoids electrical graph traversal entirely',()=>{
 const layer={classList:{toggle(){}}},clock={cancelAnimationFrame(){},requestAnimationFrame(){throw Error('Disabled animation scheduled a frame');}},flow=new CurrentFlowView(layer,{clock,document:null,media:null});
 const project={get components(){throw Error('Disabled animation traversed components');},get wires(){throw Error('Disabled animation traversed wires');}};
 flow.update(project,{}, {enabled:false});assert.equal(flow.nodes.size,0);assert.equal(flow.frame,null);
});
