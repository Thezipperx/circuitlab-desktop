import test from 'node:test';
import assert from 'node:assert/strict';
import {channelRange} from '../dist/sampling.mjs';
import {sharedRanges,scopeTraces} from '../dist/scope.mjs';
import {panelGeometry} from '../dist/instrument.mjs';
import {loadExample} from '../dist/examples.mjs';
import {simulate} from '../dist/engine.mjs';

test('Auto leaves headroom for positive and negative peaks exactly on a grid division',()=>{
 for(const peak of [1e-6,.002,.5,5,10,100]){
  const range=channelRange([-peak,peak]);
  assert.ok(range.min<=-peak*1.1);assert.ok(range.max>=peak*1.1);
  assert.equal(range.min,-range.max);assert.equal(range.max-range.min,8*range.voltsPerDiv);
  const step=range.voltsPerDiv/10**Math.floor(Math.log10(range.voltsPerDiv));
  assert.ok([1,2,2.5,5,10].some(n=>Math.abs(step-n)<1e-9));
 }
});

test('Auto also pads one-sided pulses and DC readings while retaining the zero reference',()=>{
 for(const peak of [3e-6,.003,3,6,30]){
  const positive=channelRange([0,peak]),negative=channelRange([-peak,0]);
  assert.ok(positive.max>=peak*1.1);assert.ok(positive.min<0);
  assert.ok(negative.min<=-peak*1.1);assert.ok(negative.max>0);
  assert.deepEqual(channelRange([peak]),positive);assert.deepEqual(channelRange([-peak]),negative);
 }
});

test('The two channels share padding based on the larger peak, separately for volts and amps',()=>{
 const ranges=sharedRanges([{unit:'V',values:[-5,5]},{unit:'V',values:[-4,4]},{unit:'A',values:[-.002,.002]}]);
 assert.ok(ranges.V.min<-5&&ranges.V.max>5);assert.ok(ranges.A.min<-.002&&ranges.A.max>.002);
});

test('Manual scales and offsets retain their exact selected limits',()=>{
 assert.deepEqual(channelRange([-5,5],2.5),{min:-10,max:10,voltsPerDiv:2.5});
 assert.deepEqual(channelRange([-5,5],.5,2),{min:0,max:4,voltsPerDiv:.5});
 const r=sharedRanges([{unit:'V',values:[-20,20]},{unit:'A',values:[-2,2]}],2.5,1,.1);
 assert.deepEqual(r.V,{min:-9,max:11,voltsPerDiv:2.5});assert.deepEqual(r.A,{min:-.4,max:.4,voltsPerDiv:.1});
});

test('RC sine peaks remain inside the drawing clip on small and maximized phone plots',()=>{
 const project=loadExample('rc'),result=simulate(project,{mode:'transient',duration:.02,steps:400});
 const source=project.components.find(c=>c.type==='ac'),capacitor=project.components.find(c=>c.type==='capacitor');
 const {traces}=scopeTraces(result.series,[{id:source.id,quantity:'voltage'},{id:capacitor.id,quantity:'voltage'}],'none',{project,result});
 const ranges=sharedRanges(traces);
 for(const height of [70,160,620]){
  const g=panelGeometry(360,height,1,0);
  for(const trace of traces){const range=ranges[trace.unit];
   for(const value of trace.values){const y=g.top+g.height-(value-range.min)/(range.max-range.min)*g.height;
    assert.ok(y>g.top+1&&y<g.top+g.height-1,`${trace.name}: ${value} hits clip at ${height}px`);
   }
  }
 }
});

test('Empty and zero captures still produce a finite, useful Auto range',()=>{
 for(const values of [[],[0],[0,0]]){const r=channelRange(values);assert.ok(Object.values(r).every(Number.isFinite));assert.ok(r.min<0&&r.max>0);}
});
