// Una copia del programa en otro idioma, tal como la ve la ventana. Uso: node qa/idioma/copia.mjs en <carpeta> [--pruebas]
// Sirve para comparar los números del motor con qa/compare-engine.mjs y para correr las pruebas sobre la traducción.
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),{translateFile}=createRequire(import.meta.url)('../../desktop/language.cjs'),{bookFor}=createRequire(import.meta.url)('../../desktop/speech.cjs');
const [language,folder]=process.argv.slice(2),book=bookFor(language);if(!book||!folder)throw Error('Falta el idioma o la carpeta.');
fs.rmSync(path.join(folder,'dist'),{recursive:true,force:true});let changed=0,spent=0;
for(const item of fs.readdirSync(path.join(root,'dist'),{recursive:true,withFileTypes:true})){
 if(!item.isFile())continue;const from=path.join(item.parentPath,item.name),name=path.relative(path.join(root,'dist'),from).replaceAll('\\','/'),to=path.join(folder,'dist',name),bytes=fs.readFileSync(from);
 const start=performance.now(),said=translateFile(name,bytes,book,language);spent+=performance.now()-start;changed+=said!==bytes;fs.mkdirSync(path.dirname(to),{recursive:true});fs.writeFileSync(to,said);
}
for(const name of ['package.json','desktop','qa',...(process.argv.includes('--pruebas')?['tests']:[])])fs.cpSync(path.join(root,name),path.join(folder,name),{recursive:true});
console.log(`${changed} archivos traducidos en ${Math.round(spent)} ms.`);
