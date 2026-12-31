import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createRequire} from 'node:module';
import {UpdateNotice} from '../dist/updates.mjs';
import {AppSettings} from '../dist/app-settings.mjs';
import {mainProcess} from './main-fixture.mjs';
const {createUpdates,latestVersion,newer,pageOf}=createRequire(import.meta.url)('../desktop/updates.cjs');
const DAY=24*3600e3;
/** GitHub, made here: what it answers, what it was asked and with which data. */
async function github(answer,work){const asked=[],server=http.createServer((q,r)=>{asked.push({url:q.url,headers:q.headers,method:q.method});const {status=200,body}=typeof answer==='function'?answer():answer;r.writeHead(status,{'content-type':'application/json'});r.end(typeof body==='string'?body:JSON.stringify(body));});await new Promise(r=>server.listen(0,'127.0.0.1',r));try{return await work(`http://127.0.0.1:${server.address().port}`,asked);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}}
const kept=(start={})=>{let now={...start};return {read:()=>now,write:async change=>{now=JSON.parse(JSON.stringify({...now,...change}));},get value(){return now;}};};

test('una versión es más nueva por sus números, no por sus letras',()=>{
 for(const [a,b,is]of [['0.38.1','0.38.0',true],['v0.40.0','0.38.9',true],['0.38.10','0.38.9',true],['1.0.0','0.99.99',true],['0.38.0','0.38.0',false],['0.37.2','0.38.0',false],['0.39.0-beta','0.38.0',false],['nada','0.38.0',false],[undefined,'0.38.0',false]])assert.equal(newer(a,b),is,`${a} · ${b}`);
 assert.equal(pageOf('0.39.0'),'https://github.com/Thezipperx/circuitlab-desktop/releases/tag/v0.39.0');
});
test('pregunta una vez por día, sin decir quién es ni qué versión tiene',async()=>{
 await github({body:{tag_name:'v0.39.0',draft:false,prerelease:false,html_url:'https://malo.example/'}},async(address,asked)=>{
  let time=1e12;const store=kept(),told=[],opened=[],make=()=>createUpdates({version:'0.38.0',fetch,address,...store,read:store.read,write:store.write,tell:s=>told.push(s),open:u=>opened.push(u),now:()=>time});
  await make().start();assert.equal(asked.length,1);assert.equal(told.length,1);assert.equal(told[0].latest,'0.39.0');assert.equal(asked[0].method,'GET');assert.equal(asked[0].headers['user-agent'],'CircuitLab-Studio');assert.ok(!JSON.stringify(asked[0]).includes('0.38'));assert.equal(asked[0].headers.cookie,undefined);assert.equal(asked[0].headers.authorization,undefined);
  time+=DAY/2;await make().start();assert.equal(asked.length,1,'el mismo día no vuelve a preguntar');assert.equal(told.length,2,'pero lo que ya sabe lo dice');time+=DAY;const u=make();await u.start();assert.equal(asked.length,2);
  u.open();assert.deepEqual(opened,['https://github.com/Thezipperx/circuitlab-desktop/releases/tag/v0.39.0']);
  await u.skip();await make().start();assert.equal(told.length,3,'la que se omitió no se vuelve a anunciar');assert.equal((await make().check()).told,true,'salvo que alguien la busque');
 });
});
test('apagado no pregunta nada; al encenderlo, sí',async()=>{
 await github({body:{tag_name:'v0.38.0'}},async(address,asked)=>{const store=kept({updates:false,otra:1}),u=createUpdates({version:'0.38.0',fetch,address,read:store.read,write:store.write});await u.start();assert.equal(asked.length,0);assert.equal(u.state().wanted,false);await u.check();assert.equal(asked.length,1,'buscar a mano funciona igual');assert.equal(u.state().latest,null);await u.choose(true);assert.equal(store.value.updates,true);assert.equal(store.value.otra,1);});
});
test('sin conexión, o con una respuesta rara, no molesta; a mano, dice que no pudo',async()=>{
 for(const answer of [{status:404,body:{}},{status:500,body:'x'},{body:'<html>'},{body:{tag_name:'v0.39.0',prerelease:true}},{body:{tag_name:'v0.39.0',draft:true}},{body:{tag_name:'última'}},{body:'null'},{body:'x'.repeat(1.2e6)}])await github(answer,async address=>{const store=kept(),told=[],u=createUpdates({version:'0.38.0',fetch,address,read:store.read,write:store.write,tell:s=>told.push(s)});await u.start();assert.equal(told.length,0);assert.equal(store.value.updateChecked,undefined);await assert.rejects(u.check());});
 const store=kept(),u=createUpdates({version:'0.38.0',fetch:async()=>{throw Error('sin red');},read:store.read,write:store.write});await u.start();await assert.rejects(u.check(),/sin red/);await assert.rejects(latestVersion(async()=>{throw Error('sin red');}));
});
test('lo que se anunció deja de anunciarse cuando ya es la versión que se tiene',()=>{const store=kept({updateSeen:'0.39.0'}),at=version=>createUpdates({version,fetch,read:store.read,write:store.write}).state();assert.equal(at('0.38.0').told,true);assert.equal(at('0.39.0').told,false);assert.equal(at('0.40.0').latest,null);});
const page=()=>{const made={};return {made,getElementById:id=>made[id]??=Object.assign({id,hidden:true,textContent:'',disabled:false,checked:false,listeners:{},span:{textContent:''},addEventListener(type,fn){this.listeners[type]=fn;},querySelector(){return this.span;}})};};
test('el aviso se cierra, se omite y abre la página; en Ajustes se apaga y se busca',async()=>{
 const document=page(),asked=[],notes=[];let later;const state={wanted:true,current:'0.38.0',latest:'0.39.0',told:true,checked:1},n=new UpdateNotice({document,ask:async v=>{asked.push(v);return typeof v==='boolean'?{...state,wanted:v}:state;},on:fn=>{later=fn;},notify:t=>notes.push(t)}),bar=document.made['update-notice'],press=what=>bar.listeners.click({target:{closest:()=>({dataset:{update:what}})}});
 assert.equal(bar.hidden,true);later(state);assert.equal(bar.hidden,false);assert.match(bar.span.textContent,/0\.39\.0/);await press('later');assert.equal(bar.hidden,true);later(state);assert.equal(bar.hidden,true,'cerrado, no vuelve en la misma sesión');
 n.closed=false;later(state);await n.act('skip');assert.equal(bar.hidden,true);n.closed=false;later(state);await n.act('open');assert.deepEqual(asked,['skip','open']);assert.equal(bar.hidden,true);
 let html='';const settings=new AppSettings({document,modal:(_t,h)=>{html=h;},ask:async()=>({wanted:true,active:true}),apply(){},notify(){},desktop:true,updates:n});await settings.open();assert.match(html,/id="update-wanted" type="checkbox"[^>]*checked/);assert.match(html,/Hay una versión nueva: 0\.39\.0\. Tenés la 0\.38\.0\./);assert.match(html,/No envía ningún dato tuyo/);
 await n.choose(false);assert.equal(document.made['update-wanted'].checked,false);await n.check();assert.match(document.made['update-found'].textContent,/0\.39\.0/);n.ask=async()=>{throw Error('x');};await n.check();assert.match(document.made['update-found'].textContent,/Revisá la conexión/);assert.equal(document.made['update-check'].disabled,false);
});
test('el proceso de escritorio guarda lo elegido junto con lo demás, y sin instalar no pregunta',async()=>{
 const p=await mainProcess({preferences:'{"hardwareAcceleration":false}'});try{await p.settle();const s=await p.invoke('circuitlab:updates',null);assert.deepEqual([s.wanted,s.latest,s.checked],[true,null,null]);await Promise.all([p.invoke('circuitlab:updates',false),p.api.hardwareAcceleration(true)]);assert.equal((await p.invoke('circuitlab:updates',null)).wanted,false);
  const fs=await import('node:fs'),path=await import('node:path');assert.deepEqual(JSON.parse(fs.readFileSync(path.join(p.profile,'preferences.json'),'utf8')),{hardwareAcceleration:true,updates:false});}finally{await p.close?.();}
});
