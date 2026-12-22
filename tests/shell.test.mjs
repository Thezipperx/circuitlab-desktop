// The frame, the offline file list and the board that old projects carry.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {validateProject} from '../dist/project.mjs';
import {loadExample} from '../dist/examples.mjs';
import {StoredBoard} from '../dist/stored-board.mjs';

const scripts=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?scripts(path.posix.join(dir,e.name)):/\.(mjs|cjs)$/.test(e.name)?[path.posix.join(dir,e.name)]:[]);
test('every script parses, also those only a window loads',()=>{
 // One process compiles them all: starting one per file took most of the time of the suite.
 const check=`const vm=require('vm'),fs=require('fs');for(const f of JSON.parse(process.argv[1])){const s=fs.readFileSync(f,'utf8');if(f.endsWith('.mjs'))new vm.SourceTextModule(s,{identifier:f});else vm.compileFunction(s,['exports','require','module','__filename','__dirname'],{filename:f});}`;
 const compile=files=>execFileSync(process.execPath,['--no-warnings','--experimental-vm-modules','-e',check,JSON.stringify(files)],{stdio:'pipe'});
 compile([...scripts('dist'),...scripts('desktop')]);
 const bad=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'circuitlab-')),'mal.mjs');fs.writeFileSync(bad,'const a=;');
 try{assert.throws(()=>compile([bad]),/SyntaxError/);}finally{fs.rmSync(path.dirname(bad),{recursive:true});}
});
test('every module exists and the offline copy lists all of them',()=>{
 const listed=new Set([.../FILES=\[([^\]]*)\]/.exec(fs.readFileSync('dist/sw.js','utf8'))[1].matchAll(/'\.\/([^']*)'/g)].map(m=>m[1]).filter(Boolean));
 for(const name of listed)assert.ok(fs.existsSync(path.join('dist',name)),'falta '+name);
 for(const file of scripts('dist')){
  assert.ok(listed.has(path.posix.relative('dist',file)),file+' no está en la copia sin conexión');
  for(const m of fs.readFileSync(file,'utf8').matchAll(/(?:from|import\()\s*'(\.[^']+)'/g))assert.ok(fs.existsSync(path.join(path.dirname(file),m[1])),`${file} importa ${m[1]}`);
 }
});
test('the frame has commands on top and tools on the left',()=>{
 const html=fs.readFileSync('dist/index.html','utf8'),main=html.slice(html.indexOf('<main'),html.indexOf('</main>'));
 assert.ok(html.indexOf('<div class="toolbar">')<html.indexOf('<div class="workbench'));
 assert.ok(!main.includes('class="toolbar"'));
 const rail=html.slice(html.indexOf('<nav class="tool-rail"'),html.indexOf('</nav>',html.indexOf('<nav class="tool-rail"')));
 for(const tool of ['select','wire','measure','pan'])assert.match(rail,new RegExp(`data-tool="${tool}"`));
 for(const id of ['undo-btn','redo-btn','copy-btn','rotate-btn','grid-btn','zoom-in','library-toggle','properties-toggle'])assert.equal(html.split(`id="${id}"`).length,2,id);
 assert.match(html,/href="\.\/shell\.css"/);
 assert.match(fs.readFileSync('dist/sw.js','utf8'),/\.\/shell\.css/);
});
test('the palette keeps readable contrast',()=>{
 const css=fs.readFileSync('dist/shell.css','utf8');
 const block=name=>{const at=css.indexOf(name),open=css.indexOf('{',at);return css.slice(open,css.indexOf('\n}',open));};
 const token=(text,name)=>new RegExp(`--${name}:(#[0-9a-f]{6})`).exec(text)?.[1];
 const lum=hex=>{const c=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];};
 const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
 for(const theme of [block(':root{'),block(':root[data-theme=dark]{')]){
  for(const [ink,paper,need]of [['ui-ink','ui-surface',7],['ui-ink','ui-panel',7],['ui-sub','ui-surface',4.5],['ui-sub','ui-frame',4.5],['ui-muted','ui-surface',4.5],['ui-on-accent','ui-accent',4.5],['ui-accent','ui-surface',4.5],['ui-chrome-text','ui-chrome',7],['ui-chrome-muted','ui-chrome',4.5]])assert.ok(ratio(token(theme,ink),token(theme,paper))>=need,`${ink} sobre ${paper}`);
 }
});

// ---- boards of earlier versions ----------------------------------------------------------
const board=n=>({board:'(kicad_pcb (version 20241229) (generator "circuitlab") '+n+')'});
const storage=()=>{const map=new Map();return {map,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};};
test('projects carry the board and reject a foreign one',()=>{
 const p=loadExample('rc');
 assert.equal(validateProject({...p,pcb:board('a')}).pcb.board,board('a').board);
 assert.throws(()=>validateProject({...p,pcb:{board:'(something else)'}}),/placa/);
 assert.equal(validateProject(p).pcb,undefined);
});
test('the board of an old project is kept out of the schematic and goes back into its file',()=>{
 const disk=storage(),boards=new StoredBoard({storage:disk}),one={...loadExample('rc'),id:'uno',pcb:board('a')},two={...loadExample('rc'),id:'dos'};
 boards.load(one);
 assert.equal(one.pcb,undefined);
 assert.equal(boards.attach(one).pcb.board,board('a').board);
 boards.load(two);
 assert.equal(boards.attach(two),two);
 assert.equal(disk.map.size,0,'la copia local es la del proyecto abierto');
 // Undoing back to the first project finds its board again.
 boards.keep('uno');
 assert.equal(boards.attach({id:'uno'}).pcb.board,board('a').board);
 // And so does the next session.
 const later=new StoredBoard({storage:disk});later.restore({id:'uno'});
 assert.deepEqual(later.attach({id:'uno'}).pcb,board('a'));
 const other=new StoredBoard({storage:disk});other.restore({id:'dos'});
 assert.equal(other.attach({id:'dos'}).pcb,undefined);
});
test('a board too large for the local copy says so instead of vanishing',()=>{
 const disk=storage(),warnings=[],boards=new StoredBoard({storage:disk});
 boards.load({id:'g',pcb:board('x'.repeat(5e6))});
 const later=new StoredBoard({storage:disk,warn:t=>warnings.push(t)});later.restore({id:'g'});
 assert.equal(warnings.length,1);assert.equal(later.attach({id:'g'}).pcb,undefined);
});
