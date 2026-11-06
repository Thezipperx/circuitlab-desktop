import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../dist/app.mjs',import.meta.url),'utf8').split('\n').find(l=>l.startsWith('function scheduleLive('));
test('A live firmware editor/Serial monitor continues simulation; other dialogs keep their existing pause semantics',()=>{for(const [open,firmware,expected]of [[false,false,1],[true,false,0],[true,true,1]]){const callbacks=[],runs=[],resets=[];const ctx=vm.createContext({liveMode:true,liveTimer:null,clearTimeout(){},setTimeout(fn){callbacks.push(fn);return callbacks.length;},$:id=>id==='dialog'?{open}:{querySelector:()=>firmware?{}:null},runSimulation:notify=>runs.push(notify),resetLiveClock:()=>resets.push(true)});vm.runInContext(source+'\nscheduleLive();',ctx);callbacks.shift()();assert.equal(runs.length,expected);if(expected)assert.equal(runs[0],false);else{assert.equal(resets.length,1);assert.equal(callbacks.length,1);}}});
