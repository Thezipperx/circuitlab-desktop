import test from 'node:test';
import assert from 'node:assert/strict';
import {spectrum,statistics,cursorReadings} from '../dist/measurements.mjs';
import {resizeView,layoutSizes} from '../dist/workspace.mjs';
import {loadExample} from '../dist/examples.mjs';
import {simulate} from '../dist/engine.mjs';
import {netlist} from '../dist/spice-export.mjs';
import {validateProject} from '../dist/project.mjs';
import {samplingPlan} from '../dist/sampling.mjs';
import {tracePath} from '../dist/trace-path.mjs';
const close=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,`${a} ≠ ${b}`);
test('Two time cursors interpolate both channels, preserve signed deltas and handle zero interval',()=>{const series=[{time:0},{time:1},{time:2}],traces=[{name:'A',unit:'V',values:[0,5,10]},{name:'B',unit:'A',values:[2,1,0]}];const r=cursorReadings(series,traces,.5,1.5);close(r.dt,1);close(r.inverse,1);close(r.channels[0].a,2.5);close(r.channels[0].delta,5);close(r.channels[1].delta,-1);assert.equal(cursorReadings(series,traces,1,1).inverse,null);});
test('Hann and rectangular FFT recover a coherent sinusoid in peak volts',()=>{const ts=Array.from({length:1024},(_,i)=>i/1024),vs=ts.map(t=>3*Math.sin(2*Math.PI*64*t));for(const window of ['hann','rectangular']){const s=spectrum(ts,vs,{window});close(s.bins.find(b=>b.frequency===64).amplitude,3);close(s.peak.frequency,64,.01);close(s.recordResolution,1);close(s.nyquist,512);}});
test('FFT DC and Nyquist bins are not doubled, two-tone peaks retain amplitude',()=>{const ts=Array.from({length:256},(_,i)=>i/256),dc=spectrum(ts,ts.map(()=>5),{removeDC:false,window:'rectangular'});close(dc.bins[0].amplitude,5);const ny=spectrum(ts,ts.map((_,i)=>2*(-1)**i),{window:'rectangular'});close(ny.bins.at(-1).amplitude,2);const two=spectrum(ts,ts.map(t=>4*Math.sin(2*Math.PI*16*t)+Math.sin(2*Math.PI*40*t)));close(two.bins.find(b=>b.frequency===16).amplitude,4);close(two.bins.find(b=>b.frequency===40).amplitude,1);});
test('FFT removes mean and handles irregular live records with explicit resampling',()=>{const ts=Array.from({length:400},(_,i)=>i/400+(i>0&&i<399?.0001*Math.sin(i):0)),s=spectrum(ts,ts.map(t=>7+2*Math.sin(2*Math.PI*20*t)));assert.equal(s.resampled,true);close(s.peak.frequency,20,.15);assert.ok(s.bins[0].amplitude<.01);close(s.recordResolution,1);assert.throws(()=>spectrum([0],[1]),/16/);assert.throws(()=>spectrum(Array(16).fill(0),Array(16).fill(0)),/tiempo/);});
test('Automatic measurements integrate a complete record for RMS, mean, peak-to-peak and period',()=>{const ts=Array.from({length:1001},(_,i)=>i/1000),s=statistics(ts,ts.map(t=>2+3*Math.sin(2*Math.PI*10*t)));close(s.mean,2);close(s.rms,Math.sqrt(4+4.5),.001);close(s.peakToPeak,6);close(s.frequency,10);assert.equal(statistics(ts,ts.map(()=>5)).frequency,null);});
test('Layout resize rejects collapsed areas and keeps the schematic center finite',()=>{const view={x:100,y:200,w:1000,h:600};assert.equal(resizeView(view,0,500),null);assert.equal(resizeView({...view,h:Infinity},700,500),null);const r=resizeView(view,800,400);close(r.y+r.h/2,500);close(r.h,500);assert.ok(Object.values(r).every(Number.isFinite));const s=layoutSizes({library:9999,properties:-20,scope:9999},1280,720);assert.equal(s.library,440);assert.equal(s.properties,240);assert.equal(s.scope,450);});
test('Lissajous fixture roundtrips phase, creates quadrature sine waves and exports SPICE phase',()=>{const p=validateProject(loadExample('lissajous')),sources=p.components.filter(c=>c.type==='ac');assert.equal(sources[1].phase,90);const r=simulate(p,{mode:'transient',duration:.02,steps:400,faults:false});for(const s of r.series.slice(1)){const a=s.readings[sources[0].id].voltage,b=s.readings[sources[1].id].voltage;close(a*a+b*b,25,1e-6);}assert.match(netlist(p),/SIN\(0 5 100 0 0 90\)/);});

test('Automatic spectral acquisition resolves a real 100 kHz, 5 V source and narrows its window lobe',()=>{
 const p=loadExample('component-ac'),v=p.components.find(c=>c.type==='ac');v.frequency=100000;v.value=5;
 const plan=samplingPlan(p,{spectrum:true}),r=simulate(p,{mode:'transient',...plan,faults:false}),rows=r.series.filter(s=>!s.synthetic),times=rows.map(s=>s.time),values=rows.map(s=>s.readings[v.id].voltage),fft=spectrum(times,values);
 close(plan.duration,32/100000);assert.equal(plan.steps,2000);close(fft.peak.frequency,100000,5);close(fft.peak.amplitude,5,.002);close(fft.recordResolution,3125);assert.ok(fft.binWidth<fft.recordResolution);
 const broad=fft.bins.filter(b=>b.amplitude>.05*fft.peak.amplitude);assert.ok(broad.at(-1).frequency-broad[0].frequency<15000);
 close(samplingPlan(p,{timePerDiv:1e-6,spectrum:true}).duration,1e-5,1e-12);assert.equal(samplingPlan(p,{mode:'dc',spectrum:true}).frequency,0);
});
test('FFT estimates off-bin peaks from measured samples rather than configured source frequency',()=>{
 for(const frequency of [98765.43,102345.67]){const times=Array.from({length:2000},(_,i)=>i*32e-5/2000),fft=spectrum(times,times.map(t=>2*Math.sin(2*Math.PI*frequency*t+.7)));
  close(fft.peak.frequency,frequency,5);close(fft.peak.amplitude,2,.002);}
 assert.throws(()=>spectrum(Array.from({length:16},(_,i)=>i),Array(16).fill(NaN)),/tiempo/);
});
test('Curve rendering preserves every sample, monotone bounds and digital straight segments',()=>{
 const times=[0,.1,.3,.9,1],values=[0,2,4,4.8,5],path=tracePath(times,values,x=>x,x=>x),segments=[...path.matchAll(/C([\d.e+-]+) ([\d.e+-]+) ([\d.e+-]+) ([\d.e+-]+) ([\d.e+-]+) ([\d.e+-]+)/g)];assert.equal(segments.length,4);
 segments.forEach((s,i)=>{close(Number(s[5]),times[i+1],.0001);close(Number(s[6]),values[i+1],.0001);for(const at of [2,4])assert.ok(Number(s[at])>=values[i]&&Number(s[at])<=values[i+1]);});
 assert.equal(tracePath([0,1,2],[0,5,0],x=>x,x=>x,{linear:true}),'M0 0L1 5L2 0');assert.equal(tracePath([],[],x=>x,x=>x),'');
});
test('two samples of the same instant never break the trace',()=>{
 for(const [times,values]of [[[0,1,1,2,3],[0,2,2,3,1]],[[0,0,1,2],[5,5,4,3]],[[0,1,2,2],[1,2,4,4]],[[0,1,1,2],[0,1,3,2]]]){const d=tracePath(times,values,t=>58+t*10,v=>100-v*10);assert.doesNotMatch(d,/NaN|Infinity/);assert.equal(d.match(/[MLC]/g).length,times.length);}
});
