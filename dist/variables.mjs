// The variables of a project: a name for a quantity that several parts share. A part keeps the formula that was written for it and,
// beside it, the number that it is worth now: whoever calculates only sees the number.
import {parseValue} from './values.mjs';
import {parseExpression,compileExpression} from './expression.mjs';
export const VARIABLE_TARGET='__variable',MOST_VARIABLES=100;
const NAME=/^[A-Za-z_][A-Za-z0-9_]{0,31}$/,TAKEN=new Set(['t','time','v1','v2','pi','e','if']),TEXTS=new Set(['expression','points']);
const isFunction=name=>{try{parseExpression(name+'(1,1,1)');return true;}catch(error){return !/desconocida/.test(error.message);}};
/** Checks a name and gives it back. `others` are the ones that there are. */
export function variableName(text,others=[]){
 const name=String(text??'').trim();if(!NAME.test(name))throw Error('El nombre de una variable lleva letras, números y _, y empieza con una letra.');
 if(TAKEN.has(name.toLowerCase())||isFunction(name))throw Error(`«${name}» ya es una constante o una función: elegí otro nombre.`);
 if(others.some(o=>o.toLowerCase()===name.toLowerCase()))throw Error(`Ya hay una variable ${others.find(o=>o.toLowerCase()===name.toLowerCase())}.`);return name;
}
const SCALE={G:1e9,meg:1e6,M:1e6,k:1e3,K:1e3,m:1e-3,u:1e-6,'µ':1e-6,n:1e-9,p:1e-12};
/** 2*10k as 2*10000: in a formula a number may have its prefix, also in the place of the point. */
const plain=text=>text.replaceAll('μ','µ').replace(/(?<![\w.])(\d+\.?\d*|\.\d+)(meg|[GMkKmuµnp])(\d*)(?![\w.(])/g,(_,a,prefix,b)=>b?a.includes('.')?_:String(Number((Number(a+'.'+b)*SCALE[prefix]).toPrecision(15))):String(Number((Number(a)*SCALE[prefix]).toPrecision(15))));
/** What a formula is worth with some variables: a name, a quantity as in any field, or an operation. */
export function valueOf(text,values={}){
 const said=String(text??'').trim();if(!said)throw Error('Falta el valor.');if(Object.hasOwn(values,said))return values[said];
 let number=null;try{number=parseValue(said);}catch{}if(number!==null)return number;
 if(said.length>300)throw Error('La fórmula admite hasta 300 caracteres.');
 const names=Object.keys(values);let run;try{run=compileExpression(plain(said),names);}catch(error){throw Error(error.message.replace(/ Disponibles: \.$/,'').replace(/^Variable desconocida: (\w+)\..*$/s,(_,n)=>`No hay una variable ${n}.${names.length?' Hay: '+names.slice(0,12).join(', ')+(names.length>12?'…':'')+'.':''}`));}
 const out=run(values);if(!Number.isFinite(out))throw Error('La fórmula no da un número.');return Number(out.toPrecision(15));
}
export const usesOf=text=>{const names=String(text).match(/[A-Za-z_]\w*/g)||[];return new Set(names);};
/** {values, errors}: each variable with its number, whatever the order in which they were written, or with what is wrong with it. */
export function solveVariables(list=[]){
 const by=new Map(list.map(v=>[v.name,v])),values={},errors={},busy=new Set();
 const solve=name=>{
  if(Object.hasOwn(values,name)||Object.hasOwn(errors,name))return;if(busy.has(name)){errors[name]='Depende de sí misma.';return;}busy.add(name);const known={};
  for(const used of usesOf(by.get(name).text))if(by.has(used)){solve(used);if(Object.hasOwn(errors,used)){errors[name]??=used===name?errors[used]:`Depende de ${used}, que no tiene valor.`;break;}known[used]=values[used];}
  if(!Object.hasOwn(errors,name))try{values[name]=valueOf(by.get(name).text,{...values,...known});}catch(error){errors[name]=error.message;}busy.delete(name);
 };
 for(const {name}of list)solve(name);for(const name of Object.keys(errors))delete values[name];return {values,errors};
}
export const variablesOf=project=>solveVariables(project?.variables).values;

// ---- in the parts ----
/** The formula that somebody wrote in a field, or null for a plain value: {Rload*2} or =Rload*2, and in a text any part between braces. */
export function formulaIn(key,text){
 const said=String(text??'').trim();if(TEXTS.has(key))return /\{[^{}]+\}/.test(said)?said:null;
 const m=/^\{([^{}]+)\}\s*(?:Ω|ohms?|V|A|F|H|Hz|s|W)?$/i.exec(said)||/^=\s*(.+)$/s.exec(said);return m?m[1].trim():null;
}
/** How it is shown in its field, and beside its part. */
export const formulaShown=(key,formula)=>TEXTS.has(key)?formula:`{${formula}}`;
/** What it is worth now: a number, or the text with its numbers in place. */
export const formulaValue=(key,formula,values)=>TEXTS.has(key)?formula.replace(/\{([^{}]+)\}/g,(_,inside)=>{const v=valueOf(inside,values);return key==='points'||v>=0?String(v):`(${v})`;}):valueOf(formula,values);
const same=(a,b)=>a===b||typeof a==='number'&&typeof b==='number'&&Math.abs(a-b)<=1e-12*Math.max(Math.abs(a),Math.abs(b));
/** Leaves a part with that formula in a property, or without any. */
export function putFormula(c,key,formula){
 if(formula!==null){c.formulas={...c.formulas,[key]:formula};return c;}
 if(c.formulas?.[key]===undefined)return c;const {[key]:_,...rest}=c.formulas;if(Object.keys(rest).length)c.formulas=rest;else delete c.formulas;return c;
}
/** Puts the value of each formula in its part. `check(c, key, value)` says whether a part takes it. Returns {project, changed, problems}. */
export function applyVariables(project,{overrides=null,check=()=>{}}={}){
 const list=(project.variables||[]).map(v=>overrides&&Object.hasOwn(overrides,v.name)?{name:v.name,text:String(overrides[v.name])}:v),{values,errors}=solveVariables(list),problems=Object.entries(errors).map(([name,text])=>`${name}: ${text}`);let changed=0;
 const components=project.components.map(c=>{
  if(!c.formulas)return c;let next=c;
  for(const [key,formula]of Object.entries(c.formulas))try{const v=formulaValue(key,formula,values);if(!same(v,next[key])){check({...next,[key]:v},key,v);next={...next,[key]:v};if(key==='value'&&next.part)next=renamed(next);changed++;}}catch(error){problems.push(`${c.ref}: ${error.message}`);}
  return next;
 });
 return {project:changed||overrides?{...project,components,...(overrides?{variables:list}:{})}:project,changed,problems,values};
}
// A part named by its value, as "4k7", loses that name with another one.
const renamed=c=>{if(!/^[\d.,+-]/.test(c.part)||/^(2N|2S|3N)/i.test(c.part))return c;const {part,...rest}=c;return rest;};
/** Takes away the formulas of the parts whose value was changed by hand: from then on they have that one. */
export function keepFormulas(project){
 if(!project.components.some(c=>c.formulas))return project;const values=variablesOf(project);
 for(const c of project.components)for(const [key,formula]of Object.entries(c.formulas||{})){let v;try{v=formulaValue(key,formula,values);}catch{v=undefined;}if(!same(v,c[key]))putFormula(c,key,null);}
 return project;
}
/** A part that comes from somewhere else, or from before: its formulas count with the variables of this project, and those that cannot leave their number. */
export function followVariables(project,c,check=()=>{}){
 if(!c.formulas)return c;const values=variablesOf(project);
 for(const [key,formula]of Object.entries(c.formulas))try{const v=formulaValue(key,formula,values);check({...c,[key]:v},key,v);if(!same(v,c[key])){c[key]=v;if(key==='value'&&c.part)Object.assign(c,renamed(c));}}catch{putFormula(c,key,null);}
 return c;
}
const renaming=(text,from,to)=>text.replace(/[A-Za-z_]\w*|\d[\w.]*/g,word=>word===from?to:word);
const inFormulas=(c,change)=>c.formulas?{...c,formulas:Object.fromEntries(Object.entries(c.formulas).map(([key,f])=>[key,TEXTS.has(key)?f.replace(/\{([^{}]+)\}/g,(_,inside)=>`{${change(inside)}}`):change(f)]))}:c;
/** The project with another list of variables. `from` is the one that changed its name to `to`; what depended on one that is no longer there keeps its number. */
export function withVariables(project,list,{from,to,check}={}){
 const before=variablesOf(project),names=new Set(list.map(v=>v.name)),lost=(project.variables||[]).filter(v=>v.name!==from&&!names.has(v.name)).map(v=>v.name);
 const change=text=>{let out=from?renaming(text,from,to):text;for(const name of lost)if(Object.hasOwn(before,name))out=renaming(out,name,before[name]<0?`(${before[name]})`:String(before[name]));return out;};
 const {variables:_,...rest}=project,variables=list.map(v=>({...v,text:change(v.text)})),components=project.components.map(c=>inFormulas(c,change));
 // A formula where nothing is left to follow is a plain number.
 for(const [i,c]of components.entries())if(c.formulas&&c!==project.components[i])for(const [key,f]of Object.entries(c.formulas))if(![...usesOf(f)].some(n=>names.has(n))&&[...usesOf(project.components[i].formulas[key])].some(n=>lost.includes(n)))putFormula(c,key,null);
 const {project:next,problems}=applyVariables({...rest,...(variables.length?{variables}:{}),components},{check});if(problems.length)throw Error(problems[0]);return next;
}
/** Which parts use a variable, directly or by another one. */
export function usedBy(project,name){
 const reach=new Set([name]);for(let grew=true;grew;){grew=false;for(const v of project.variables||[])if(!reach.has(v.name)&&[...usesOf(v.text)].some(n=>reach.has(n))){reach.add(v.name);grew=true;}}
 return project.components.filter(c=>Object.values(c.formulas||{}).some(f=>[...usesOf(f)].some(n=>reach.has(n))));
}

// ---- in a file ----
export function normalizeVariables(input){
 const out=[];for(const v of Array.isArray(input)?input.slice(0,MOST_VARIABLES):[])try{if(typeof v?.text==='string'&&v.text.trim()&&v.text.length<=300)out.push({name:variableName(v.name,out.map(o=>o.name)),text:v.text.trim()});}catch{}
 return out;
}
export function normalizeFormulas(input){
 if(!input||typeof input!=='object'||Array.isArray(input))return null;const out=Object.fromEntries(Object.entries(input).filter(([k,v])=>/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(k)&&typeof v==='string'&&v.trim()&&v.length<=2000).slice(0,60));return Object.keys(out).length?out:null;
}
