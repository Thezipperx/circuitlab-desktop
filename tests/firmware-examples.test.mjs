// The examples that are programmed for the chip itself do what they say.
import test from 'node:test';
import assert from 'node:assert/strict';
import {simulate,checkCircuit} from '../dist/engine.mjs';
import {examples,loadExample} from '../dist/examples.mjs';
import {firmwareExamples} from '../dist/firmware-examples.mjs';
import {helpContent} from '../dist/help.mjs';
import {normalizeSimulation} from '../dist/settings.mjs';
import {validateProject} from '../dist/project.mjs';

const run=(id,more={})=>{
 const p=loadExample(id),r=simulate(p,{...normalizeSimulation(p.simulation),...more,captureEvents:true}),of=ref=>p.components.find(c=>c.ref===ref),u=p.components.find(c=>c.firmware),{meta}=r.readings[u.id];
 assert.equal(meta.runtimeError,null,id);assert.deepEqual(r.warnings,[],id);assert.deepEqual(p.components.filter(c=>r.readings[c.id].effect?.failed).map(c=>c.ref),[]);
 const mean=(ref,what,from=0)=>{const id=of(ref).id;let q=0,t=0;for(let i=1;i<r.series.length;i++){const a=r.series[i-1],b=r.series[i];if(a.time<from)continue;q+=(a.readings[id][what]+b.readings[id][what])/2*(b.time-a.time);t+=b.time-a.time;}return q/t;};
 return {p,r,meta,mean,text:meta.serialOutput.replaceAll('\r','')};
};
const near=(value,wanted,e)=>assert.ok(Math.abs(value-wanted)<=Math.abs(wanted)*e,`${value} y no ${wanted}`);
test('cada uno se guarda, se abre y no tiene terminales sueltos',()=>{
 for(const {id}of firmwareExamples){const p=loadExample(id);assert.equal(examples.find(e=>e.id===id).category,'Microcontroladores');assert.deepEqual(checkCircuit(p),[],id);const back=validateProject(JSON.parse(JSON.stringify(p))),u=back.components.find(c=>c.firmware);assert.equal(u.language,p.components.find(c=>c.firmware).language);assert.deepEqual(normalizeSimulation(p.simulation).steps,p.simulation.steps);}
 const page=helpContent('chip');for(const [,id]of page.matchAll(/data-help-do="example" data-value="([^"]+)"/g))assert.ok(examples.some(e=>e.id===id),id);assert.match(page,/ESP-IDF/);
});
test('hacen lo que dicen',()=>{
 // The duty follows the potentiometer: 65 % of 12 V, once the converter has read it.
 near(run('fw-avr-pwm').mean('LA1','voltage',4e-4),12*.65,.04);
 const asm=run('fw-avr-asm');near(asm.mean('D1','voltage'),1.99/4,.02);assert.equal(asm.meta.asleep,1);
 const beacon=run('fw-avr-sleep'),low=beacon.r.series.filter(f=>f.time>.03&&f.time<.4).map(f=>Math.abs(f.readings[beacon.p.components.find(c=>c.ref==='BT1').id].current));near(Math.max(...low),6.1e-6,.05);near(beacon.mean('BT1','current'),-1.85e-4,.05);assert.equal(beacon.meta.asleep,3);
 const tasks=run('fw-esp-tasks');assert.match(tasks.text,/^I \(0\) brillo: lectura 24\d\d, brillo 60 %\nI \(20\) brillo/);near(tasks.mean('R1','voltage',.021),1.131*.6,.05);assert.deepEqual(tasks.meta.cpu.tasks.map(t=>t.name).sort(),['iluminar','leer']);
 assert.match(run('fw-esp-i2c').text,/31\.5 grados/);
 const own=run('fw-uno-registers'),swing=ref=>{const id=own.p.components.find(c=>c.ref===ref).id,v=own.r.series.filter(f=>f.time>.025).map(f=>f.readings[id].voltage);return Math.max(...v)-Math.min(...v);};assert.ok(swing('C1')<.02,String(swing('C1')));assert.ok(swing('C2')>.3,String(swing('C2')));
 // 62.5 million samples each second over a table of 64: 976.5625 kHz, on the ladder and its capacitor.
 const wave=run('fw-pico-dds'),out=wave.p.components.find(c=>c.ref==='C1').id,late=wave.r.series.filter(f=>f.time>1.3e-5),v=late.map(f=>f.readings[out].voltage),ups=late.flatMap((f,k)=>k&&v[k-1]<1.65&&v[k]>=1.65?[f.time]:[]);near((ups.at(-1)-ups[0])/(ups.length-1),64/62.5e6,.01);assert.ok(ups.length>1);near(Math.max(...v)-Math.min(...v),3.3*254/256/Math.hypot(1,2*Math.PI*976562.5*1000*47e-12),.03);
});
