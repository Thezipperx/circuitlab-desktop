import test from 'node:test';
import assert from 'node:assert/strict';
import {DesktopSession} from '../dist/desktop-client.mjs';

function fixture(overrides={}){
 let project={id:'test',version:1,name:'Prueba',components:[],wires:[]};
 const documents=[],notifications=[],writes=[],exports=[];
 const api={setDocument:d=>documents.push(d),onCommand:()=>()=>{},signalReady(){},
  async saveProject(args){writes.push(args);return {name:'Prueba.circuitlab',path:'chosen-file'};},
  async openProject(){return {name:'Otro.json',path:'chosen-file',content:JSON.stringify({...project,name:'Otro'})};},
  async exportFile(args){exports.push(args);return {name:args.suggestedName};},...overrides};
 let archived=0;
 const session=new DesktopSession({api,project:()=>project,prepare:()=>true,load:p=>{session.beforeReplace();project=p;session.changed();},notify:n=>notifications.push(n),status(){},backup:()=>archived++,confirmReplace:()=>true});
 return {session,api,documents,notifications,writes,exports,project:()=>project,archived:()=>archived};
}
test('native save writes exact project and clears dirty only after success',async()=>{
 const f=fixture();f.project().name='Modificado';f.session.changed();assert.equal(f.session.dirty,true);
 assert.equal(await f.session.save(),true);assert.equal(JSON.parse(f.writes[0].content).name,'Modificado');assert.equal(f.session.dirty,false);
});
test('cancelled save keeps changes and cannot close the window',async()=>{
 const f=fixture({saveProject:async()=>null});f.project().name='Pendiente';f.session.changed();
 assert.equal(await f.session.command('save-and-close'),false);assert.deepEqual(f.documents.at(-1),{name:'Pendiente',dirty:true,closeReady:true});
});
test('successful save-and-close signals readiness only after disk write',async()=>{
 const f=fixture();assert.equal(await f.session.command('save-and-close'),true);assert.equal(f.documents.at(-1).closeReady,true);assert.equal(f.documents.at(-1).dirty,false);
});
test('changes made during asynchronous save remain dirty',async()=>{
 let finish;const f=fixture({saveProject:()=>new Promise(resolve=>finish=resolve)});
 const save=f.session.save();f.project().name='Editado durante guardado';finish({name:'Prueba.circuitlab'});await save;
 assert.equal(f.session.dirty,true);
});
test('opening a file archives the current circuit and preserves native path association',async()=>{
 const f=fixture();await f.session.open();assert.equal(f.project().name,'Otro');assert.equal(f.session.file.name,'Otro.json');assert.equal(f.session.dirty,false);assert.equal(f.archived(),1);assert.ok(!f.documents.some(d=>d.resetPath));
 f.session.beforeReplace();assert.equal(f.session.file,null);assert.equal(f.documents.at(-1).resetPath,true);
});
test('save as and exports use explicit dialog bridge operations',async()=>{
 const f=fixture();await f.session.save(true);assert.equal(f.writes[0].saveAs,true);
 await f.session.export('tiempo,V\n0,5','mediciones.csv','text/csv');assert.equal(f.exports[0].content,'tiempo,V\n0,5');
});
test('failed write reports error and leaves document dirty',async()=>{
 const f=fixture({saveProject:async()=>{throw Error('disco lleno');}});f.project().name='Pendiente';f.session.changed();assert.equal(await f.session.save(),false);assert.equal(f.session.dirty,true);assert.match(f.notifications.at(-1),/disco lleno/);
});
test('a file that cannot be opened leaves the window with the file of the circuit it still shows',async()=>{
 let content;const f=fixture({openProject:async()=>({name:'Otro.json',path:'otro',content})});content=JSON.stringify({...f.project(),name:'Otro'});await f.session.open();
 f.session.load=()=>{throw Error('no se entiende');};f.api.openProject=async()=>({name:'Roto.json',path:'roto',content});assert.equal(await f.session.open(),false);
 assert.equal(f.session.file.path,'otro');assert.equal(f.documents.at(-1).path,'otro');assert.match(f.notifications.at(-1),/No se pudo abrir: no se entiende/);
 const g=fixture({openProject:async()=>({name:'Roto.json',path:'roto',content:'{'})});assert.equal(await g.session.open(),false);assert.equal(g.session.file,null);assert.equal(g.documents.at(-1).resetPath,true);
});
test('una placa que cambia queda por guardar aunque el esquema sea el mismo (issue 42)',async()=>{
 let board={copper:{name:'A',outline:[60,40]}};const f=fixture(),written=()=>JSON.parse(f.writes.at(-1).content).pcb;f.session.board=()=>board;f.session.fullDocument=()=>({...f.project(),pcb:board});
 f.session.changed();assert.equal(f.session.dirty,true,'una placa nueva');await f.session.save();assert.equal(f.session.dirty,false);assert.equal(written().copper.name,'A');
 board={copper:{name:'B',outline:[70,30]}};f.session.changed();assert.equal(f.session.dirty,true);assert.equal(f.documents.at(-1).dirty,true,'la ventana pregunta antes de cerrar');await f.session.save();assert.equal(written().copper.name,'B');
 // The same one, read again from its file, is no change; and without it, it is.
 board=structuredClone(board);f.session.changed();assert.equal(f.session.dirty,false);board=undefined;f.session.changed();assert.equal(f.session.dirty,true);
 // One that arrives while the file is being written is not in it.
 let finish;f.api.saveProject=()=>new Promise(done=>{finish=done;});const saving=f.session.save();board={copper:{name:'C'}};finish({name:'x.circuitlab'});await saving;assert.equal(f.session.dirty,true);
});
test('lo que se edita mientras otro escribe el archivo sigue sin guardar',()=>{
 const f=fixture(),{document,ticket}=f.session.hand();assert.equal(document.name,'Prueba');f.project().name='Editado';assert.equal(f.session.wrote({name:'x.circuitlab',path:'x'},ticket),true);assert.equal(f.session.dirty,true);assert.equal(f.session.file.path,'x');
 f.session.wrote({name:'x.circuitlab',path:'x'},f.session.hand().ticket);assert.equal(f.session.dirty,false);
});
