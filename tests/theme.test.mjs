import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../dist/theme.js',import.meta.url),'utf8');
function page(storage){
 const root={dataset:{}},meta={},events={},button={attrs:{},events:{},setAttribute(key,value){this.attrs[key]=value;},addEventListener(name,fn){this.events[name]=fn;}};let ready=false;
 const document={documentElement:root,querySelector:()=>meta,getElementById:()=>ready?button:null,addEventListener(name,fn){events[name]=fn;}};
 vm.runInNewContext(source,{document,localStorage:storage});return {root,meta,button,start(){ready=true;events.DOMContentLoaded();}};
}
test('Theme is restored before the button exists and switching persists across a fresh page load',()=>{
 const values=new Map([['circuitlab-theme','dark']]),storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)},p=page(storage);
 assert.equal(p.root.dataset.theme,'dark');assert.equal(p.meta.content,'#142432');p.start();assert.equal(p.button.attrs['aria-pressed'],'true');assert.equal(p.button.attrs['aria-label'],'Activar tema claro');assert.match(p.button.innerHTML,/<circle/);
 p.button.events.click();assert.equal(p.root.dataset.theme,'light');assert.equal(values.get('circuitlab-theme'),'light');assert.equal(p.button.attrs['aria-pressed'],'false');assert.equal(p.button.attrs['aria-label'],'Activar tema oscuro');assert.equal(page(storage).root.dataset.theme,'light');
 p.button.events.click();assert.equal(page(storage).root.dataset.theme,'dark');
});
test('Invalid or inaccessible theme storage falls back to light and still permits switching',()=>{
 for(const storage of [{getItem:()=>'<injected>',setItem(){}},{getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}}]){
  const p=page(storage);assert.equal(p.root.dataset.theme,'light');p.start();assert.doesNotThrow(()=>p.button.events.click());assert.equal(p.root.dataset.theme,'dark');
 }
});
