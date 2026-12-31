// Optional exact-output audit against an untouched source checkout.
// node qa/compare-engine.mjs ../circuitlab-remoto-015 [part/parts] [--no-text]
// With --no-text only the numbers count: that is how a translated copy (qa/idioma/copia.mjs) is compared with the program.
// It lists every difference, instead of stopping at the first one, and ends with an error if there is any.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {examples,loadExample} from '../dist/examples.mjs';
import {simulate} from '../dist/engine.mjs';
if(!process.argv[2])throw Error('Pass the original CircuitLab project directory.');
const [part,parts]=(process.argv[3]||'1/1').split('/').map(Number);
if(!(part>=1&&part<=parts))throw Error('The part goes from 1/n to n/n.');
const original=await import(pathToFileURL(resolve(process.argv[2],'dist/engine.mjs')));
const noText=process.argv.includes('--no-text'),numbers=value=>typeof value==='string'?'':Array.isArray(value)?value.map(numbers):value instanceof Map?new Map([...value].map(([key,v])=>[key,numbers(v)])):value&&typeof value==='object'&&!ArrayBuffer.isView(value)&&!(value instanceof Set)?Object.fromEntries(Object.entries(value).map(([key,v])=>[key,numbers(v)])):value;
// The most events that are allowed is a setting, not a result.
const compute=(engine,project,options)=>{try{const result=engine(project,options);delete result.topology.index;delete result.protocol?.limit;return {result};}catch(error){return {error:error.message};}};
const chosen=examples.filter((_,i)=>i%parts===part-1);
let comparisons=0,different=0,errors=0;
const compare=(name,current,old)=>{
 if(noText){current=numbers(current);old=numbers(old);}
 comparisons++;if(old.error)errors++;if(isDeepStrictEqual(current,old))return;
 different++;const fields=current.result&&old.result?[...new Set([...Object.keys(old.result),...Object.keys(current.result)])].filter(key=>!isDeepStrictEqual(current.result[key],old.result[key])).join(', '):`${old.error||'ok'} -> ${current.error||'ok'}`;
 console.log(`different: ${name}: ${fields}`);
};
for(const example of chosen){
 const project=loadExample(example.id);
 for(const mode of ['dc','transient']){
  const options={mode,duration:Math.min(project.simulation?.duration||.02,.05),steps:40,faults:true,captureEvents:true,compactCapture:true};
  const old=compute(original.simulate,project,options),current=compute(simulate,project,options);
  compare(`${example.id} ${mode}`,current,old);
  if(mode==='transient'&&old.result&&current.result)compare(`${example.id} resumed`,compute(simulate,project,{...options,initialState:current.result.state}),compute(original.simulate,project,{...options,initialState:old.result.state}));
 }
}
console.log(`${comparisons-different} of ${comparisons} exact-output comparisons passed across ${chosen.length} examples (DC, transient and resumed state). ${errors} compared an expected error.`);
if(different)process.exitCode=1;
