// Los textos del programa que una persona lee y el diccionario todavía no tiene. Uso: node qa/idioma/textos.mjs [en] [--archivos] [--todo]
// Un texto del código puede ser un identificador, un color o una clase de la página: acá se decide cuáles son castellano.
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),{keysOf}=createRequire(import.meta.url)('../../desktop/language.cjs');
/** Lo que no se traduce: lo que solo lee un asistente, y los programas de las placas. */
export const SKIPPED=new Set(['automation.mjs','sw.js','sketch-library.mjs','lcd-library.mjs','oled-library.mjs','theme.js','esp/headers.mjs','pico/headers.mjs']);
const STOP=/(?:^|[^\p{L}])(?:de|del|la|las|el|los|un|una|unos|unas|en|con|sin|por|para|que|se|al|es|son|su|sus|más|menos|como|si|cuando|desde|hasta|entre|sobre|cada|todo|toda|todos|todas|este|esta|ese|esa|hay|ya|también|solo|ni|muy|otro|otra|está|no|y|o|lo|le|a|tu|te)(?=$|[^\p{L}])/iu,MARK=/[áéíóúñü¿¡«»]/i;
const CODE=/(?:void setup|void loop|#include|int main|app_main|\.org |\brjmp\b|^\s*(?:#define|import |export ))|;\s*\n.*;\s*\n/;
export const files=()=>fs.readdirSync(path.join(root,'dist'),{recursive:true}).map(f=>f.replaceAll('\\','/')).filter(f=>/\.(mjs|js|html)$/.test(f)&&!SKIPPED.has(f)).sort();
const words=text=>text.replace(/<[^>]*>|\{\d+\}/g,' ').match(/\p{L}{2,}/gu)||[];
/** Todos los textos castellanos, con los archivos en que están: Map(texto → [archivo]). */
export function spanish({omit=new Set()}={}){
 const found=new Map(),maybe=new Map(),vocabulary=new Map(),put=(map,key,file)=>{if(!map.has(key))map.set(key,new Set());map.get(key).add(file);};
 for(const file of files())for(const {key,kind}of keysOf(fs.readFileSync(path.join(root,'dist',file),'utf8'),file.endsWith('.html'))){
  if(omit.has(key)||/\n|;$|^#|^\/\/|^; /.test(key)&&CODE.test(key))continue;const plain=key.replace(/<[^>]*>|\{\d+\}/g,' ');
  if(kind==='regex'){if(MARK.test(key)&&/\p{L}{4}/u.test(key)&&!/\\p\{L\}/.test(key))put(maybe,key,file);continue;}
  const list=words(plain),sure=MARK.test(plain)||list.length>1&&STOP.test(plain)&&!/^[a-z-]+(?: [a-z-]+)*$/.test(plain.trim())||/^[a-záéíóúñ]+ (?:de|del|en|por|con|sin|para|la|el) /.test(plain.trim());
  if(sure){put(found,key,file);if(MARK.test(plain)||list.length>2)for(const w of list)if(w.length>2)vocabulary.set(w.toLowerCase(),(vocabulary.get(w.toLowerCase())||0)+1);}else if(list.length)put(maybe,key,file);
 }
 // Los circuitos que trae el programa: su nombre, sus hojas y sus notas.
 for(const name of fs.readdirSync(path.join(root,'dist/circuitos'))){const p=JSON.parse(fs.readFileSync(path.join(root,'dist/circuitos',name),'utf8'));for(const text of [p.name,p.description,...(p.pages||[]).map(q=>q.name),...p.components.filter(c=>c.type==='note').map(c=>c.text)])if(text&&/\p{L}/u.test(text))put(found,text,'circuitos/'+name);}
 // Lo que dice el proceso de escritorio está marcado en su código.
 for(const file of ['main','security','assistant','updates'])for(const m of fs.readFileSync(path.join(root,'desktop',file+'.cjs'),'utf8').matchAll(/\bsay\('((?:[^'\\]|\\.)*)'\)/g))if(/\p{L}/u.test(m[1]))put(found,m[1].replaceAll('\\n','\n').trim(),'desktop');
 // Lo corto es castellano si todas sus palabras están en los textos largos.
 for(const [key,where]of maybe){if(key.startsWith('/')&&key.length>4&&/\/[a-z]*$/.test(key)){found.set(key,where);continue;}const list=words(key);if(list.length&&list.every(w=>vocabulary.has(w.toLowerCase())||w.length<3)&&list.some(w=>w.length>3)&&!/^[a-z]+(?:-[a-z]+)+$/.test(key))found.set(key,where);}
 return found;
}
export const bookOf=language=>{const at=path.join(root,'desktop','languages',language+'.json');return fs.existsSync(at)?JSON.parse(fs.readFileSync(at,'utf8')):{texts:{},files:{},omit:[]};};
/** Lo que una persona lee dentro de los programas de ejemplo: sus comentarios y lo que escriben. */
export function programs(){
 const found=new Map();for(const file of files())for(const {key,kind}of keysOf(fs.readFileSync(path.join(root,'dist',file),'utf8'),file.endsWith('.html'))){if(kind==='regex'||!/\n|;$|\/\/|^; /.test(key))continue;
  for(const m of key.matchAll(/(?:\/\/ ?|(?:^|\s); ?)([^\n]*[^\s])|"((?:[^"\\\n]|\\.)+)"/gm)){const text=m[1]??m[2];if(MARK.test(text)||STOP.test(text)&&words(text).length>1)found.set(text,file);}}
 return found;
}
/** Los que faltan en un idioma. Una traducción no necesita estar en `files` si la palabra se dice igual en todos lados. */
export function missing(language){
 const {texts,files:own,programs:written={},omit=[]}=bookOf(language),out=[];for(const [key,file]of programs())if(!Object.hasOwn(written,key)&&!Object.hasOwn(texts,key))out.push({key,files:[file]});
 for(const [key,where]of spanish({omit:new Set(omit)}))for(const file of where)if(!Object.hasOwn(texts,key)&&!(own[file]&&(Object.hasOwn(own[file],key)||own[file]['*']===null))){out.push({key,files:[...where]});break;}return out;}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const language=process.argv[2]?.startsWith('-')?'en':process.argv[2]||'en',list=missing(language);
 if(process.argv.includes('--archivos')){const by=new Map();for(const {key,files:[f]}of list){const e=by.get(f)||[0,0];e[0]++;e[1]+=key.length;by.set(f,e);}for(const [f,[n,c]]of [...by].sort((a,b)=>b[1][1]-a[1][1]))console.log(f.padEnd(34),String(n).padStart(5),String(c).padStart(8));}
 console.log(`Faltan ${list.length} textos, ${list.reduce((n,t)=>n+t.key.length,0)} letras.`);if(process.argv.includes('--todo'))for(const {key,files:f}of list)console.log(f[0]+'\t'+JSON.stringify(key));
}
