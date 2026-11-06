// Optional exact-output audit against an untouched source checkout.
// node qa/compare-engine.mjs ../circuitlab-remoto-015
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {examples,loadExample} from '../dist/examples.mjs';
import {simulate} from '../dist/engine.mjs';
if(!process.argv[2])throw Error('Pass the original CircuitLab project directory.');
const original=await import(pathToFileURL(resolve(process.argv[2],'dist/engine.mjs')));
const compute=(engine,project,options)=>{try{const result=engine(project,options);delete result.topology.index;return {result};}catch(error){return {error:error.message};}};
let comparisons=0;
for(const example of examples){
 const project=loadExample(example.id);
 for(const mode of ['dc','transient']){
  const options={mode,duration:Math.min(project.simulation?.duration||.02,.05),steps:40,faults:true,captureEvents:true,compactCapture:true};
  const old=compute(original.simulate,project,options),current=compute(simulate,project,options);
  assert.deepEqual(current,old,`${example.id} ${mode}: mismatch`);comparisons++;
  if(mode==='transient'&&old.result){
   const nextOld=compute(original.simulate,project,{...options,initialState:old.result.state}),nextCurrent=compute(simulate,project,{...options,initialState:current.result.state});
   assert.deepEqual(nextCurrent,nextOld,`${example.id} resumed: mismatch`);comparisons++;
  }
 }
}
console.log(`${comparisons} exact-output comparisons passed across ${examples.length} examples (DC, transient and resumed state, including expected errors).`);
