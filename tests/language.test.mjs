import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {missing,bookOf} from '../qa/idioma/textos.mjs';
import {mainProcess} from './main-fixture.mjs';
const require=createRequire(import.meta.url),{textsOf,translateCode,translatePage,translateFile,dictionary}=require('../desktop/language.cjs'),{bookFor,languageOf,LANGUAGES}=require('../desktop/speech.cjs');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),book=bookOf('en'),files=fs.readdirSync(path.join(root,'dist'),{recursive:true}).map(f=>f.replaceAll('\\','/')).filter(f=>/\.(mjs|js)$/.test(f));
const said=texts=>dictionary({texts}).say('x.mjs');

/** The code without its texts: what cannot change with the language. A template keeps its values, in any order. */
function bare(code){
 const all=textsOf(code),tops=all.filter(t=>!all.some(o=>o!==t&&o.start<=t.start&&o.end>=t.end));let out='',at=0;
 for(const t of tops){out+=code.slice(at,t.start)+(t.kind==='template'?'`'+t.holes.map(([a,b])=>bare(code.slice(a+2,b-1))).sort().join('¦')+'`':t.kind==='regex'?'/r/':"''");at=t.end;}
 return out+code.slice(at);
}

test('cada texto se traduce en su lugar, y el código de alrededor queda igual',()=>{
 const say=said({'Hola':'Hello','Hay {0} de {1}':'{1} has {0}','Guardar':'Save','un cable':'a wire','/^Hola (\\w+)$/':'/^Hello (\\w+)$/',' y ':' and '});
 assert.equal(translateCode("const a='Hola',b=\"Hola\",c=`Hola`;// Hola\n/* 'Hola' */",say),"const a='Hello',b=\"Hello\",c=`Hello`;// Hola\n/* 'Hola' */");
 assert.equal(translateCode("f(`Hay ${n===1?'un cable':x/2} de ${p}`)",say),"f(`${p} has ${n===1?'a wire':x/2}`)",'los valores pueden cambiar de orden, y lo de adentro también se traduce');
 assert.equal(translateCode("x.innerHTML=`<b title=\"Guardar\" class=\"Guardar\">Guardar</b>`",say),"x.innerHTML=`<b title=\"Save\" class=\"Guardar\">Guardar</b>`".replace('>Guardar<','>Guardar<'),'una clase no es un texto');
 assert.equal(translateCode("const r=/^Hola (\\w+)$/.test(t),d=a/b/c;",say),"const r=/^Hello (\\w+)$/.test(t),d=a/b/c;",'una división no es una expresión regular');
 assert.equal(translateCode("[a,b].join(' y ')+obj['y']",say),"[a,b].join(' and ')+obj['y']");
 assert.equal(translateCode("say('Hola\\n')",said({'Hola':"It's"})),"say('It\\'s\\n')");
 assert.equal(translatePage('<html lang="es"><button title="Guardar">Hola</button><script>const a="Hola"</script>',say,'en'),'<html lang="en"><button title="Save">Hello</button><script>const a="Hola"</script>');
});
test('un archivo puede decir una palabra a su manera, o dejarla como está',()=>{
 const own=dictionary({texts:{Par:'Pair'},files:{'motor.mjs':{Par:'Torque'},'datos.mjs':{Par:null}},quotes:['“','”']}),run=name=>translateFile(name,Buffer.from("const a='Par',b='«x»';"),own,'en').toString();
 assert.equal(run('otro.mjs'),"const a='Pair',b='“x”';");assert.equal(run('motor.mjs'),"const a='Torque',b='“x”';");assert.equal(run('datos.mjs'),"const a='Par',b='“x”';");
});
test('en el programa de una placa se traducen los comentarios y lo que escribe',()=>{
 const own=dictionary({programs:{'el pin es una salida':'the pin is an output','Hola, mundo!':'Hello, world!'}});
 assert.equal(translateFile('x.mjs',Buffer.from('const a=`pinMode(LED, OUTPUT); // el pin es una salida\\nlcd.print("Hola, mundo!");\\n`;'),own,'en').toString(),'const a=`pinMode(LED, OUTPUT); // the pin is an output\nlcd.print("Hello, world!");\n`;');
});
test('el inglés tiene todos los textos que se ven',()=>{
 const left=missing('en');assert.deepEqual(left.slice(0,5),[],`faltan ${left.length}: node qa/idioma/textos.mjs en --todo`);
});
test('cada traducción conserva los valores y las marcas de su texto, y no quedó en castellano',()=>{
 const holes=t=>[...t.matchAll(/\{\d+\}/g)].map(m=>m[0]).sort().join(),tags=t=>[...t.matchAll(/<\/?[a-z]+[^>]*>/g)].map(m=>m[0]).sort().join();
 for(const [text,other]of [...Object.entries(book.texts),...Object.values(book.files).flatMap(Object.entries),...Object.entries(book.programs)]){
  if(other===null||text.startsWith('/'))continue;assert.equal(holes(other),holes(text),text);assert.equal(tags(other),tags(text),text);assert.doesNotMatch(other.replace(/Thévenin|Ćuk/g,''),/[áéíóúñ¿¡]/i,text);assert.equal(/^\s*$/.test(other),false,text);
 }
 for(const [text,other]of Object.entries(book.texts))if(text.startsWith('/')&&other.startsWith('/')&&/\/[a-z]*$/.test(other))assert.doesNotThrow(()=>new RegExp(other.slice(1,other.lastIndexOf('/')),other.slice(other.lastIndexOf('/')+1)),text);
 for(const file of Object.keys(book.files))assert.ok(file==='desktop'||fs.existsSync(path.join(root,'dist',file)),file);
});
test('ningún archivo cambia fuera de sus textos, y sin diccionario no cambia nada',()=>{
 const own=bookFor('en'),none=dictionary({});
 for(const file of files){
  const bytes=fs.readFileSync(path.join(root,'dist',file)),code=bytes.toString();assert.equal(translateFile(file,bytes,none,'en'),bytes,file);
  const other=translateFile(file,bytes,own,'en').toString();if(other!==code)assert.equal(bare(other).replace(/[“”]/g,''),bare(code).replace(/[«»]/g,''),file);
 }
});
test('la copia en inglés abre los mismos circuitos y da los mismos números',async()=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'circuitlab-en-'));
 try{
  execFileSync(process.execPath,[path.join(root,'qa/idioma/copia.mjs'),'en',folder]);
  const from=(base,file)=>import(pathToFileURL(path.join(base,'dist',file)).href),both=async(file,use)=>[use(await from(root,file)),use(await from(folder,file))];
  const [a,b]=await both('examples.mjs',m=>m),[ea,eb]=await both('engine.mjs',m=>m.simulate),[ka,kb]=await both('circuit-kind.mjs',m=>m.circuitKinds),[ca,cb]=await both('catalog.mjs',m=>m),[sa,sb]=await both('project.mjs',m=>m.validateProject);
  assert.equal(b.examples.length,a.examples.length);assert.deepEqual(b.examples.map(e=>e.id),a.examples.map(e=>e.id));assert.equal(cb.byType.resistor.name,'Resistor');assert.equal(ca.byType.resistor.name,'Resistencia');
  const numbers=v=>typeof v==='string'?'':ArrayBuffer.isView(v)?[...v]:Array.isArray(v)?v.map(numbers):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,q])=>[k,numbers(q)])):v;
  for(const id of ['bridge-filtered','lab-ce-amp','component-counter','component-uc3842','mcu-uno-adc-pwm','lab-buck','limit-bjt','fw-avr-asm']){
   const p=sa(a.loadExample(id)),q=sb(JSON.parse(JSON.stringify(p))),options={duration:Math.min(p.simulation?.duration||.02,.02),steps:60},one=ea(p,options),two=eb(q,options);
   assert.deepEqual(numbers(two.series.at(-1)),numbers(one.series.at(-1)),id);
   const shape=(kinds,project,result)=>kinds(project,result.topology).blocks.map(x=>[x.kind,x.parts.length]);assert.deepEqual(shape(kb,q,two),shape(ka,p,one),id+' se reconoce igual');
  }
  // Un archivo guardado en un idioma se abre en el otro, con los nombres del que se habla.
  const p=sb({version:1,id:'x',name:'Mío',components:[{...ca.makeComponent('led',0,0),part:'LED rojo 5 mm'}],wires:[]});assert.equal(p.components[0].part,'LED rojo 5 mm');assert.equal(p.name,'Mío');assert.equal(sa(p).components[0].name,ca.byType.led.name);
 }finally{fs.rmSync(folder,{recursive:true,force:true});}
});
test('el idioma es el elegido o, si no hay uno, el del sistema',()=>{
 assert.deepEqual(['es-AR','es','en-US','pt-BR',''].map(system=>languageOf('auto',system)),['es','es','en','en','en']);assert.equal(languageOf('en','es-AR'),'en');assert.equal(languageOf('es','en-US'),'es');assert.equal(languageOf('fr','es'),'es');
 assert.deepEqual(LANGUAGES,['es','en']);assert.equal(bookFor('es'),null);assert.equal(bookFor('../x'),null);
});
test('al elegir el idioma cambian el menú y la ventana, el circuito sigue abierto y queda guardado',async()=>{
 const p=await mainProcess({preferences:'{"language":"es","otra":1}'});
 try{
  await p.api.signalReady();assert.ok(p.menu().includes('Guardar como…'));assert.deepEqual(await p.api.language(),{chosen:'es',active:'es'});
  await p.api.setDocument({name:'Mi filtro',dirty:true});assert.deepEqual(await p.api.language('en'),{chosen:'en',active:'en'});await p.settle();
  assert.ok(p.menu().includes('Save as…'));assert.equal(p.menu().includes('Guardar como…'),false);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(p.profile,'preferences.json'),'utf8')),{language:'en',otra:1});
  const back=await p.invoke('circuitlab:recovered');assert.equal(back.name,'Mi filtro');assert.equal(back.dirty,true);assert.equal(back.set,'language');
  assert.deepEqual(await p.api.language('xx'),{chosen:'en',active:'en'},'uno que no existe no cambia nada');await p.api.language('es');await p.settle();assert.ok(p.menu().includes('Guardar como…'));
 }finally{p.close();}
});
test('quien ya usaba el programa lo sigue viendo en castellano; uno nuevo lo ve en el idioma de su sistema',async()=>{
 const used=await mainProcess({locale:'en-US',before:profile=>fs.mkdirSync(path.join(profile,'Local Storage'))});try{assert.ok(used.menu().includes('Guardar como…'));}finally{used.close();}
 const fresh=await mainProcess({locale:'en-US'});try{assert.ok(fresh.menu().includes('Save as…'));}finally{fresh.close();}
 const here=await mainProcess({locale:'es-AR'});try{assert.ok(here.menu().includes('Guardar como…'));}finally{here.close();}
});
