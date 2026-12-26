import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {AppSettings,browserAcceleration,pendingRestart} from '../dist/app-settings.mjs';
import {FieldGpu} from '../dist/field-gpu.mjs';
import {mainProcess} from './main-fixture.mjs';

/** The dialog, with what is looked for in it. */
function page(){
 const nodes={'dialog-content':{addEventListener:(_,fn)=>{nodes.change=fn;}},'hardware-acceleration':{id:'hardware-acceleration',checked:true},'hardware-pending':{}};
 return {nodes,document:{getElementById:id=>nodes[id]},press:checked=>{nodes['hardware-acceleration'].checked=checked;return nodes.change({target:nodes['hardware-acceleration']});}};
}
test('sin preferencias, o con unas que no se entienden, se usa la placa de video',async()=>{
 for(const preferences of [null,'{roto','[]','null','{"hardwareAcceleration":"no"}']){const p=await mainProcess({preferences});try{assert.equal(p.software(),false);assert.deepEqual(await p.api.hardwareAcceleration(),{wanted:true,active:true});}finally{p.close();}}
});
test('desactivarla queda guardado, y la ventana la deja en el arranque siguiente',async()=>{
 const p=await mainProcess({preferences:'{"otra":1}'});let saved;
 try{assert.deepEqual(await p.api.hardwareAcceleration(false),{wanted:false,active:true});assert.equal(p.software(),false);saved=fs.readFileSync(path.join(p.profile,'preferences.json'),'utf8');assert.deepEqual(JSON.parse(saved),{otra:1,hardwareAcceleration:false});}finally{p.close();}
 const next=await mainProcess({preferences:saved});
 try{assert.equal(next.software(),true);assert.deepEqual(await next.api.hardwareAcceleration(),{wanted:false,active:false});assert.deepEqual(await next.api.hardwareAcceleration(true),{wanted:true,active:false});}finally{next.close();}
});
test('el menú abre los ajustes',async()=>{const p=await mainProcess();try{await p.api.signalReady();await p.press('Ajustes…');assert.deepEqual(p.sent.at(-1),['circuitlab:command','settings']);}finally{p.close();}});
test('el campo deja la placa de video en el momento, y vuelve a ella solo si la ventana la tiene',async()=>{
 const p=page(),used=[];let state={wanted:true,active:true};
 const s=new AppSettings({document:p.document,modal(){},notify(){},desktop:true,apply:on=>used.push(on),ask:async v=>{if(typeof v==='boolean')state={...state,wanted:v};return state;}});
 await p.press(false);assert.equal(used.at(-1),false);assert.match(p.nodes['hardware-pending'].textContent,/cerrá CircuitLab Studio/);
 await p.press(true);assert.equal(used.at(-1),true);assert.equal(p.nodes['hardware-pending'].hidden,true);
 state={wanted:false,active:false};await s.load();await p.press(true);assert.equal(used.at(-1),false);assert.match(p.nodes['hardware-pending'].textContent,/se va a usar/);
});
test('si no se puede guardar, lo dice y el interruptor vuelve a como estaba',async()=>{
 const p=page(),said=[];new AppSettings({document:p.document,modal(){},notify:t=>said.push(t),apply(){},ask:async()=>{throw Error('disco lleno');}});
 await p.press(false);assert.equal(p.nodes['hardware-acceleration'].checked,true);assert.match(said[0],/disco lleno/);
});
test('en un navegador se recuerda ahí y no espera a nada',async()=>{
 const kept=new Map(),ask=browserAcceleration({getItem:k=>kept.get(k)??null,setItem:(k,v)=>kept.set(k,v)});
 assert.deepEqual(await ask(),{wanted:true,active:true});assert.equal(pendingRestart(await ask(false)),'');assert.deepEqual(await ask(),{wanted:false,active:false});
});
test('sin permiso, el campo no toca la placa de video, y con él la vuelve a probar',async()=>{
 let asked=0;const gpu=new FieldGpu({canvas:{getContext:()=>{asked++;return null;}}});gpu.enabled=false;
 assert.equal(await gpu.map({},{}),null);assert.equal(asked,0);gpu.enabled=true;assert.equal(gpu.available(),false);assert.equal(asked,1);
});
