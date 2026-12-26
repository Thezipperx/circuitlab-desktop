// The file and the board go with their circuit when the history crosses from one to another (issues 1, 15 and 17).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {editor} from './editor-fixture.mjs';
import {mainProcess} from './main-fixture.mjs';
import {DesktopSession} from '../dist/desktop-client.mjs';
import {OpenDocuments} from '../dist/open-documents.mjs';
import {StoredBoard} from '../dist/stored-board.mjs';
import {loadExample} from '../dist/examples.mjs';
import {readCopper} from '../dist/kicad/board.mjs';
import {boardText} from './board-fixture.mjs';

const plain=x=>JSON.parse(JSON.stringify(x)),named=(id,name,more={})=>({...plain(loadExample(id)),id:id+'-prueba',name,...more});
/** The editor, the session and the desktop process together, with files on disk. */
async function program({accept=()=>true,...options}={}){
 const main=await mainProcess(options),e=editor({project:named('rc','Inicial')}),notes=[],{ctx}=e;
 ctx.boards=new StoredBoard({storage:{getItem:()=>null,setItem(){},removeItem(){}}});
 const session=new DesktopSession({api:main.api,project:()=>ctx.project,document:()=>ctx.boards.attach(ctx.project),board:()=>ctx.boards.of(ctx.project.id),prepare:()=>true,load:p=>ctx.changeProject(p),notify:t=>notes.push(t),status(){},backup(){},confirmReplace:dirty=>!dirty||accept()});
 ctx.desktopSession=session;ctx.documents=new OpenDocuments({boards:ctx.boards,session:()=>session,entries:()=>[...ctx.undoStack,...ctx.redoStack]});await main.settle();
 const file=(name,project)=>{const f=path.join(main.profile,name);fs.writeFileSync(f,JSON.stringify(project));return f;},read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
 const go=async(label,...answers)=>{main.answers.push(...answers);await main.press(label);},undo=()=>{ctx.$('undo-btn').onclick();return main.settle();},redo=()=>{ctx.$('redo-btn').onclick();return main.settle();},change=name=>{ctx.snapshot();ctx.project.name=name;session.changed();};
 return {main,e,ctx,session,notes,file,read,go,undo,redo,change,name:()=>ctx.project.name};
}

test('deshacer más allá de una apertura devuelve también el archivo de ese circuito',async()=>{
 const p=await program(),A=p.file('A.circuitlab',named('rc','Circuito A')),B=p.file('B.circuitlab',named('divider','Circuito B')),before=fs.readFileSync(B,'utf8');
 await p.go('Abrir…',A);await p.go('Abrir…',B);assert.equal(p.name(),'Circuito B');assert.match(p.main.window.title,/Circuito B/);
 await p.undo();assert.equal(p.name(),'Circuito A');assert.equal(p.session.file.name,'A.circuitlab');assert.equal(p.session.dirty,false);
 p.change('Circuito A corregido');await p.go('Guardar');
 assert.equal(fs.readFileSync(B,'utf8'),before,'el archivo de B no se toca');assert.equal(p.read(A).name,'Circuito A corregido');assert.deepEqual(p.main.asked.map(([t])=>t),['Abrir circuito','Abrir circuito']);
});
test('rehacer vuelve al otro circuito con el suyo, y cada uno se guarda en su lugar',async()=>{
 const p=await program(),A=p.file('A.circuitlab',named('rc','Circuito A')),B=p.file('B.circuitlab',named('divider','Circuito B'));
 await p.go('Abrir…',A);p.change('A editado');await p.go('Guardar');p.change('A otra vez');await p.go('Abrir…',B);p.change('B editado');
 await p.undo();await p.undo();assert.equal(p.name(),'A otra vez');assert.equal(p.session.dirty,true,'lo que no se guardó sigue sin guardar');
 await p.redo();await p.redo();assert.equal(p.name(),'B editado');assert.equal(p.session.file.name,'B.circuitlab');await p.go('Guardar');assert.deepEqual([p.read(A).name,p.read(B).name],['A editado','B editado']);
 for(let n=0;n<3;n++)await p.undo();assert.equal(p.name(),'A editado');assert.equal(p.session.dirty,false);await p.go('Guardar');assert.deepEqual([p.read(A).name,p.read(B).name],['A editado','B editado']);
});
test('un circuito que no tenía archivo pregunta dónde guardarse',async()=>{
 const p=await program(),A=p.file('A.circuitlab',named('rc','Circuito A')),N=path.join(p.main.profile,'nuevo.circuitlab'),before=fs.readFileSync(A,'utf8');
 p.change('Sin archivo');await p.go('Abrir…',A);await p.undo();assert.equal(p.name(),'Sin archivo');assert.equal(p.session.file,null);await p.go('Guardar',N);
 assert.equal(fs.readFileSync(A,'utf8'),before);assert.equal(p.read(N).name,'Sin archivo');assert.equal(p.main.asked.at(-1)[0],'Guardar circuito');
});
test('la página solo puede volver a un archivo que se eligió en esta sesión',async()=>{
 const p=await program(),A=p.file('A.circuitlab',named('rc','Circuito A')),other=p.file('ajeno.circuitlab',named('divider','Ajeno')),before=fs.readFileSync(other,'utf8');await p.go('Abrir…',A);
 await p.main.api.setDocument({name:'x',dirty:false,path:other});await p.go('Guardar',null);assert.equal(p.main.asked.at(-1)[0],'Guardar circuito');assert.equal(fs.readFileSync(other,'utf8'),before);
 for(const path of [7,{},'../A.circuitlab'])await p.main.api.setDocument({name:'x',dirty:false,path});await p.go('Guardar',null);assert.equal(p.main.asked.at(-1)[0],'Guardar circuito');
});
test('dos copias con el mismo identificador conservan cada una su placa',async()=>{
 const board=n=>({pcb:{board:`(kicad_pcb (version ${n}))`}}),p=await program(),A=p.file('A.circuitlab',named('rc','Copia A',board(20221018))),B=p.file('B.circuitlab',named('rc','Copia B',board(20240108))),kept=()=>p.ctx.boards.attach(p.ctx.project).pcb?.board;
 await p.go('Abrir…',A);await p.go('Abrir…',B);assert.match(kept(),/20240108/);await p.undo();assert.equal(p.name(),'Copia A');assert.match(kept(),/20221018/);await p.go('Guardar');assert.match(p.read(A).pcb.board,/20221018/);assert.match(p.read(B).pcb.board,/20240108/);
 await p.redo();assert.match(kept(),/20240108/);await p.undo();assert.match(kept(),/20221018/);
 // One without a board does not take that of its copy.
 const C=p.file('C.circuitlab',named('rc','Copia C'));await p.go('Abrir…',C);assert.equal(kept(),undefined);await p.undo();assert.match(kept(),/20221018/);await p.redo();assert.equal(kept(),undefined);
});
test('decir que no a un archivo del explorador no lo deja pendiente',async()=>{
 let answer=false;const p=await program({accept:()=>answer}),A=p.file('A.circuitlab',named('rc','Circuito A')),B=p.file('B.circuitlab',named('divider','Circuito B')),C=p.file('C.circuitlab',named('led','Circuito C'));
 await p.go('Abrir…',A);p.change('A con cambios');await p.main.second(B);assert.equal(p.name(),'A con cambios');
 answer=true;await p.go('Abrir…',C);assert.equal(p.name(),'Circuito C');assert.deepEqual(p.main.asked.map(([,v])=>path.basename(v)),['A.circuitlab','C.circuitlab']);
 // And when the answer is yes, it opens with no dialog.
 await p.main.second(B);assert.equal(p.name(),'Circuito B');assert.equal(p.main.asked.length,2);assert.equal(p.session.file.name,'B.circuitlab');
});
test('un archivo que se abre al arrancar no pregunta nada, y uno de KiCad tampoco queda pendiente',async()=>{
 const folder=fs.mkdtempSync(path.join(process.env.TEMP||'/tmp','clab-doc-')),B=path.join(folder,'B.circuitlab');fs.writeFileSync(B,JSON.stringify(named('divider','Circuito B')));
 const p=await program({argv:[B]});await p.main.settle();assert.equal(p.name(),'Circuito B');assert.deepEqual(p.main.asked,[]);
 assert.equal(await p.main.api.openProject(true),null);assert.equal(await p.main.api.openKicad(true),null);assert.deepEqual(p.main.asked,[]);
});
test('el historial olvida los circuitos a los que ya no puede volver',()=>{
 const boards=new StoredBoard({storage:{getItem:()=>null,setItem(){},removeItem(){}}});let entries=[];const d=new OpenDocuments({boards,entries:()=>entries}),project={id:'a',name:'a'};
 for(let n=0;n<200;n++){entries.push(d.leave('a')(project));entries=entries.slice(-80);}assert.ok(d.known.size<=81,String(d.known.size));
 const step=d.step(entries.at(-1),project);assert.equal(step.crosses,true);assert.equal(step.next.$document,undefined);assert.deepEqual(step.next,project);
});
test('cada circuito recuerda si su placa está guardada, también al deshacer (issue 42)',async()=>{
 const copper=name=>({copper:readCopper(boardText({parts:[['R1',5,10,0,[['1',0,0,1,1,'N']]]]}),name)}),p=await program(),A=p.file('A.circuitlab',named('rc','Circuito A')),B=p.file('B.circuitlab',named('divider','Circuito B')),put=name=>{p.ctx.boards.put(p.ctx.project.id,copper(name));p.session.changed();};
 await p.go('Abrir…',A);assert.equal(p.session.dirty,false);put('una');assert.equal(p.session.dirty,true);await p.go('Guardar');assert.equal(p.session.dirty,false);assert.equal(p.read(A).pcb.copper.name,'una');put('otra');
 await p.go('Abrir…',B);assert.equal(p.session.dirty,false);await p.undo();assert.equal(p.name(),'Circuito A');assert.equal(p.ctx.boards.copper(p.ctx.project.id).name,'otra');assert.equal(p.session.dirty,true,'su placa nueva no está en el archivo');
 await p.go('Guardar');assert.equal(p.read(A).pcb.copper.name,'otra');assert.equal(p.session.dirty,false);await p.redo();assert.equal(p.name(),'Circuito B');assert.equal(p.session.dirty,false);
});
test('un guardado que termina tarde es del circuito que se guardó, y no del que está en pantalla (issue 110)',async()=>{
 const p=await program(),A=p.file('A.circuitlab',named('rc','Circuito A')),B=path.join(p.main.profile,'B.circuitlab'),require=createRequire(import.meta.url),fsp=require('node:fs/promises'),{rename}=fsp;let go;await p.go('Abrir…',A);p.change('A corregido');
 fsp.rename=(...names)=>new Promise((done,fail)=>{go=()=>rename(...names).then(done,fail);});
 try{const saving=p.session.save();while(!go)await new Promise(r=>setTimeout(r,2));p.ctx.changeProject(named('divider','Circuito B'));fsp.rename=rename;go();await saving;await p.main.settle();}finally{fsp.rename=rename;}
 assert.equal(p.name(),'Circuito B');assert.equal(p.session.file,null);assert.equal(p.session.dirty,true);assert.match(p.notes.at(-1),/«A corregido» se guardó en A\.circuitlab/);assert.equal(p.read(A).name,'A corregido');
 // The first time that it is saved, it asks where.
 await p.go('Guardar',B);assert.equal(p.main.asked.at(-1)[0],'Guardar circuito');assert.deepEqual([p.read(A).name,p.read(B).name],['A corregido','Circuito B']);
 // And the one of before knows that its file has what it had.
 await p.undo();assert.equal(p.name(),'A corregido');assert.equal(p.session.file.name,'A.circuitlab');assert.equal(p.session.dirty,false);p.change('A otra vez');await p.go('Guardar');assert.deepEqual([p.read(A).name,p.read(B).name],['A otra vez','Circuito B']);
});
test('elegir dónde guardar mientras cambia el circuito no confunde los archivos (issue 110)',async()=>{
 const p=await program(),N=path.join(p.main.profile,'nuevo.circuitlab');p.change('Sin archivo');const saving=p.go('Guardar',N);p.ctx.changeProject(named('divider','Otro'));await saving;await p.main.settle();
 assert.equal(p.read(N).name,'Sin archivo');assert.equal(p.name(),'Otro');assert.equal(p.session.file,null);await p.go('Guardar',null);assert.equal(p.main.asked.at(-1)[0],'Guardar circuito');assert.equal(p.read(N).name,'Sin archivo');
});
test('mirar el documento no cambia lo que está guardado (issue 111)',async()=>{
 const p=await program(),A=p.file('A.circuitlab',named('divider','Circuito A')),{session,ctx}=p,value=v=>{ctx.project.components.find(c=>c.type==='resistor').value=v;session.changed();},{hand}=session;await p.go('Abrir…',A);value(1000);
 // An assistant that asked for the file of A, and then opens B by its path.
 const taken=session.hand();assert.equal(taken.document.name,'Circuito A');ctx.changeProject({...plain(ctx.project),name:'Circuito B'});value(2000);assert.equal(session.wrote({name:'B.circuitlab',path:'B'}),true);assert.equal(session.dirty,false);value(1000);assert.equal(session.dirty,true);value(2000);assert.equal(session.dirty,false);
 // What was being written of A when it left is of A.
 assert.equal(session.wrote({name:'A2.circuitlab',path:'A2'},taken.ticket),false);assert.equal(session.file.name,'B.circuitlab');await p.undo();assert.equal(session.file.name,'A2.circuitlab');assert.equal(typeof hand,'function');
});
