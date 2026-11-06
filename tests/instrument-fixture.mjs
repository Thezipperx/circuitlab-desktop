import {readFileSync} from 'node:fs';
import {InstrumentView} from '../dist/instrument.mjs';
import {settingFields} from '../dist/settings.mjs';
const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
const unesc=s=>s.replaceAll('&quot;','"').replaceAll('&amp;','&').replaceAll('&#39;',"'");
function dom(){
 const nodes=new Map(),get=id=>{if(!nodes.has(id)){
  const select=html.match(new RegExp('<select[^>]*id="'+id+'"[^>]*>([\\s\\S]*?)</select>')),input=html.match(new RegExp('<input[^>]*id="'+id+'"[^>]*>'));
  const classes=new Set();
  const el={options:select?[...select[1].matchAll(/<option value="([^"]*)"([^>]*)>/g)].map(m=>({value:unesc(m[1]),selected:m[2].includes('selected'),hidden:false})):[],checked:!!input?.[0].includes('checked'),disabled:false,dataset:{},style:{},events:{},classList:{toggle(c,v){v===undefined?(classes.has(c)?classes.delete(c):classes.add(c)):v?classes.add(c):classes.delete(c);},add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c)},setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k];},addEventListener(k,v){this.events[k]=v;},closest(){return {querySelector:()=>({classList:{toggle(){}}})};},nextElementSibling:{style:{}},clientWidth:900,clientHeight:300,textContent:'',setPointerCapture(){},focus(){},getBoundingClientRect(){return {left:0,top:0,width:this.clientWidth,height:this.clientHeight};},querySelectorAll:()=>[],querySelector:()=>null};
  el.value=el.options.find(o=>o.selected)?.value||el.options[0]?.value||input?.[0].match(/value="([^"]*)"/)?.[1]||'';
  Object.defineProperty(el,'innerHTML',{get(){return this.markup||'';},set(s){this.markup=s;if(id==='channel-a'||id==='channel-b'){this.options=[...s.matchAll(/<option value="([^"]*)"/g)].map(m=>({value:unesc(m[1])}));this.value=this.options[0]?.value||'';}}});
  nodes.set(id,el);
 }return nodes.get(id);};for(const [,[id]] of Object.entries(settingFields))get(id);return {get,nodes};
}
function instrumentFixture(project,result,{a,b,view='time',quantityA='voltage',quantityB='voltage'}={}){
 const d=dom(),sources=project.components.filter(c=>['dc','ac','pulse','clock','current'].includes(c.type));
 d.get('channel-a').value=typeof a==='string'?a:(a||sources[0]||project.components[0]).id;
 d.get('channel-b').value=typeof b==='string'?b:(b||sources[1]||sources[0]||project.components[0]).id;
 d.get('quantity-a').value=quantityA;d.get('quantity-b').value=quantityB;d.get('scope-view').value=view;d.get('scope-statistics').checked=true;
 globalThis.document={getElementById:d.get};const iv=new InstrumentView(),context={project,result,liveMode:false};iv.draw(context);
 return {...d,iv,context,draw:()=>iv.draw(context),finish:()=>{delete globalThis.document;}};
}

export {instrumentFixture};
