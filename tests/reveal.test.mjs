// The window has to appear even if Electron never says that it is ready, as it happens on Wayland.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
const {revealWhenReady}=createRequire(import.meta.url)('../desktop/reveal.cjs');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),fake=(grace=30)=>{const window=new EventEmitter(),shown=[];window.gone=false;window.isDestroyed=()=>window.gone;return {window,shown,loaded:revealWhenReady(window,announced=>shown.push(announced),grace)};};
test('la ventana aparece con el aviso de Electron, una sola vez',async()=>{
 const a=fake();a.window.emit('ready-to-show');assert.deepEqual(a.shown,[true]);a.loaded();a.window.emit('ready-to-show');await wait(60);assert.deepEqual(a.shown,[true]);
 const b=fake(200);b.loaded();await wait(10);assert.deepEqual(b.shown,[]);b.window.emit('ready-to-show');await wait(250);assert.deepEqual(b.shown,[true]);
});
test('y aparece igual si el aviso no llega nunca, o llega tarde',async()=>{
 const a=fake();await wait(60);assert.deepEqual(a.shown,[],'antes de cargar no hay nada que mostrar');a.loaded();await wait(60);assert.deepEqual(a.shown,[false]);a.window.emit('ready-to-show');assert.deepEqual(a.shown,[false]);
});
test('si se cerró antes, no se muestra',async()=>{const a=fake();a.loaded();a.window.gone=true;await wait(60);assert.deepEqual(a.shown,[]);});
