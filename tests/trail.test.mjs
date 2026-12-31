import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Trail,joinTrails,followed} from '../dist/trail.mjs';
import {simulate} from '../dist/engine.mjs';
import {loadExample} from '../dist/examples.mjs';
import {buildProject} from '../dist/circuit-builder.mjs';
import {validateProject} from '../dist/project.mjs';
import {busLines,findBuses} from '../dist/bus-finder.mjs';
import {linesToFollow} from '../dist/net-ui.mjs';
import {calculateTimed} from '../dist/timed-run.mjs';
import {DECODER,decode,textOfLane} from '../dist/protocols.mjs';
const physical={semiconductors:'physical',captureEvents:true,compactCapture:true},large=id=>validateProject(JSON.parse(readFileSync(new URL('../dist/circuitos/'+id+'.circuitlab',import.meta.url),'utf8')));

test('de una línea quieta quedan sus dos puntas, y un flanco sale de la última',()=>{
 const t=new Trail([{key:'a',at:['R1',0],from:null},{key:'b',at:['R1',1],from:['R2',0]}],{R1:[0,1],R2:[2,-1]});
 for(const [time,...v]of [[1,0,3,1],[2,.001,3,1],[3,.002,3,1],[4,5,3,1],[5,5,3,1],[6,5,3,1.5]])t.add(time,v);const out=t.finish();
 assert.deepEqual([...out.times],[1,3,4,5,6]);assert.deepEqual([...out.values[0]],[0,.002,5,5,5]);assert.deepEqual([...out.values[1]],[2,2,2,2,1.5]);assert.ok(out.whole);
 // A terminal that is not there, or whose node is not calculated, leaves its line out.
 assert.deepEqual(new Trail([{key:'x',at:['R9',0],from:null},{key:'y',at:['R1',1],from:null}],{R1:[0,1]},[0]).finish().keys,[]);
 const two=joinTrails([out,undefined,out]);assert.equal(two.times.length,10);assert.equal(followed({followed:two},['b']).values[0].length,10);assert.equal(followed({followed:two},['b','c']),null);assert.equal(followed({},['a']),null);assert.equal(followed({followed:{...out,whole:false}},['a']),null);
});
test('seguir unas líneas no cambia nada de lo que se calcula',()=>{
 for(const [id,duration]of [['component-uart',.01],['rc',.02],['component-uc3842',.001],['component-lcdi2c',.005]]){
  let p;try{p=loadExample(id);}catch{continue;}const follow=linesToFollow(p,busLines(p).map(l=>l.key)),lines=follow.length?follow:[{key:'k',at:[p.components.find(c=>c.type!=='ground').id,0],from:null}],o={...physical,mode:'transient',duration,steps:400},plain=simulate(p,o),{followed:trail,...rest}=simulate(p,{...o,follow:lines});
  assert.ok(trail.times.length>1,id);assert.ok(trail.times.every((t,i)=>!i||t>=trail.times[i-1]));const clean=r=>{const {index,...topology}=r.topology;return JSON.stringify({...r,topology});};assert.equal(clean(rest),clean(plain),id);
 }
});
test('en un circuito con miles de flancos se lee entero lo que se mandan sus placas',()=>{
 const p=large('anillo-de-seis-placas'),bus=findBuses(p).find(b=>b.protocol==='uart'&&b.lines.rx),keys=Object.values(bus.lines),r=simulate(p,{...physical,mode:'transient',duration:.09,steps:2000,packed:true,follow:busLines(p)}),wave=followed(r,keys);
 assert.ok(r.protocol.captureLimited,'la captura, sola, no guarda todos');const data=decode({...DECODER,protocol:'uart',lines:{tx:'A',rx:'B'}},wave.times,{A:wave.values[0],B:wave.values[1]});
 assert.equal(data.baud,115200);assert.ok(data.lanes.every(l=>l.frames.length>30&&l.frames.every(f=>!f.error)));assert.match(textOfLane(data.lanes[0]),/^235,550,767,\d+\n vuelta completa/);
});
test('una captura larga, que se calcula por tramos, sigue la línea de punta a punta',()=>{
 const p=buildProject({parts:[{ref:'V1',type:'pulse',value:5,frequency:50,pins:['A','GND']},{ref:'R1',type:'resistor',value:1000,pins:['A','GND']}]}).project,at=[p.components.find(c=>c.ref==='R1').id,0],follow=[{key:'a',at,from:null}];
 const r=calculateTimed(p,{duration:12,steps:4000,actions:[{at:5,component:p.components.find(c=>c.ref==='R1').id,property:'value',value:500}],options:{follow}}),{times,values:[v]}=followed(r,['a']);
 assert.ok(times[0]<.02&&times.at(-1)>11.99);let edges=0;for(let i=1;i<v.length;i++)if((v[i]>2.5)!==(v[i-1]>2.5))edges++;assert.ok(Math.abs(edges-1200)<=2,String(edges));
});
