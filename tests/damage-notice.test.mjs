import test from 'node:test';
import assert from 'node:assert/strict';
import {damagedParts,damageText,DamageNotice} from '../dist/damage-notice.mjs';
const project={components:[{id:'a',ref:'R1'},{id:'b',ref:'D1'}]},broken={failed:true,reason:'Corriente excedida'};
test('the damage comes from the result, or from a paused run that lost it',()=>{
 assert.deepEqual(damagedParts(project,null,null),[]);
 assert.deepEqual(damagedParts(project,{readings:{a:{effect:{failed:false}},b:{effect:broken}}},null),[{ref:'D1',reason:'Corriente excedida'}]);
 assert.deepEqual(damagedParts(project,null,{damage:{a:broken}}).map(p=>p.ref),['R1']);
 assert.deepEqual(damagedParts(project,{readings:{}},{damage:{a:broken}}),[]);
});
test('the notice names a few parts and counts the rest',()=>{
 const text=(...refs)=>damageText(refs.map(ref=>({ref,reason:'Tensión excedida'})));
 assert.deepEqual(text('D1'),{title:'D1 se dañó',detail:'Tensión excedida'});
 assert.equal(text('D1','R2').title,'D1 y R2 se dañaron');
 assert.equal(text('A1','A2','A3','A4').title,'A1, A2, A3 y A4 se dañaron');
 assert.equal(text('A1','A2','A3','A4','A5').title,'A1, A2, A3 y 2 piezas más se dañaron');
});
test('the notice shows with the damage, repairs on click and hides without it',()=>{
 const nodes={button:{},b:{},'.damage-reason':{}},element={hidden:true,querySelector:s=>nodes[s]};let parts=[],repaired=0;
 const notice=new DamageNotice({element,parts:()=>parts,onRepair:()=>repaired++});notice.refresh();assert.equal(element.hidden,true);
 parts=[{ref:'D1',reason:'Corriente excedida'}];notice.refresh();assert.equal(element.hidden,false);assert.equal(nodes.b.textContent,'D1 se dañó');
 nodes.button.onclick();assert.equal(repaired,1);parts=[];notice.refresh();assert.equal(element.hidden,true);
});
