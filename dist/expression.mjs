// Arithmetic expressions for behavioural sources and waveform math. Parsed into
// closures: the content security policy forbids eval, and user text must never
// reach anything but these operators and functions.

const functions={
 sin:Math.sin,cos:Math.cos,tan:Math.tan,asin:Math.asin,acos:Math.acos,atan:Math.atan,sinh:Math.sinh,cosh:Math.cosh,tanh:Math.tanh,
 exp:Math.exp,ln:Math.log,log:Math.log,log10:Math.log10,sqrt:Math.sqrt,abs:Math.abs,floor:Math.floor,ceil:Math.ceil,round:Math.round,sign:Math.sign,
 min:Math.min,max:Math.max,pow:Math.pow,atan2:Math.atan2,
 limit:(x,low,high)=>Math.max(low,Math.min(high,x)),
 u:x=>x>0?1:0,uramp:x=>Math.max(0,x),
 // As SPICE calls them.
 int:Math.trunc,nint:Math.round,sgn:Math.sign,arctan:Math.atan,pwr:(x,y)=>Math.abs(x)**y,pwrs:(x,y)=>Math.sign(x)*Math.abs(x)**y,ternary_fcn:(c,a,b)=>c?a:b,
};
const constants={pi:Math.PI,e:Math.E};
// Each operator makes its own closure: a source by formula is worked out several times in every iteration.
const binary={
 '||':[1,(a,b)=>s=>a(s)||b(s)?1:0],'&&':[2,(a,b)=>s=>a(s)&&b(s)?1:0],
 '==':[3,(a,b)=>s=>a(s)===b(s)?1:0],'!=':[3,(a,b)=>s=>a(s)!==b(s)?1:0],'<':[4,(a,b)=>s=>a(s)<b(s)?1:0],'<=':[4,(a,b)=>s=>a(s)<=b(s)?1:0],'>':[4,(a,b)=>s=>a(s)>b(s)?1:0],'>=':[4,(a,b)=>s=>a(s)>=b(s)?1:0],
 '+':[5,(a,b)=>s=>a(s)+b(s)],'-':[5,(a,b)=>s=>a(s)-b(s)],'*':[6,(a,b)=>s=>a(s)*b(s)],'/':[6,(a,b)=>s=>a(s)/b(s)],'%':[6,(a,b)=>s=>a(s)%b(s)],
};
const applied=(fn,args)=>{const [a,b,c]=args;return args.length===1?s=>fn(a(s)):args.length===2?s=>fn(a(s),b(s)):args.length===3?s=>fn(a(s),b(s),c(s)):s=>fn(...args.map(arg=>arg(s)));};
// What has no variables is worked out once, here.
const still=new WeakSet(),fixed=value=>{const node=()=>value;still.add(node);return node;};
const made=(node,...parts)=>parts.every(part=>still.has(part))?fixed(node(null)):node;

function tokenize(text){
 const tokens=[],pattern=/\s*(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|[A-Za-z_][A-Za-z0-9_]*|\|\||&&|==|!=|<=|>=|\*\*|[-+*/%^(),<>?:!])/y;
 let index=0;
 while(index<text.length){
  pattern.lastIndex=index;
  const match=pattern.exec(text);
  if(!match){if(!text.slice(index).trim())break;throw Error('Expresión inválida cerca de «'+text.slice(index,index+8)+'».');}
  tokens.push(match[1]);index=pattern.lastIndex;
 }
 return tokens;
}

/** The formula as a tree of {value}, {name}, {call, args} and {op, args}. `uses` says which variables it looks at. */
export function parseExpression(text,variables=[]){
 if(typeof text!=='string'||!text.trim()||text.length>300)throw Error('Escribí una expresión de hasta 300 caracteres.');
 const tokens=tokenize(text),known=new Set(variables),uses=new Set();let at=0;
 const peek=()=>tokens[at],take=()=>tokens[at++];
 const expect=token=>{if(take()!==token)throw Error('Falta «'+token+'» en la expresión.');};
 const primary=()=>{
  const token=take();
  if(token===undefined)throw Error('La expresión está incompleta.');
  if(token==='('){const inner=ternary();expect(')');return inner;}
  if(token==='-')return {op:'-',args:[power()]};
  if(token==='+')return power();
  if(token==='!')return {op:'!',args:[power()]};
  if(/^[\d.]/.test(token))return {value:Number(token)};
  if(/^[A-Za-z_]/.test(token)){
   if(peek()==='('){
    if(token!=='if'&&!Object.hasOwn(functions,token))throw Error('Función desconocida: '+token+'.');
    take();const args=[];
    if(peek()!==')')do{args.push(ternary());}while(peek()===','&&take());
    expect(')');
    if(token==='if'&&args.length!==3)throw Error('if necesita condición, valor si verdadero y valor si falso.');
    return token==='if'?{op:'?',args}:{call:token,args};
   }
   if(known.has(token)){uses.add(token);return {name:token};}
   if(Object.hasOwn(constants,token))return {value:constants[token]};
   throw Error('Variable desconocida: '+token+'. Disponibles: '+variables.join(', ')+'.');
  }
  throw Error('Símbolo inesperado: '+token+'.');
 };
 const power=()=>{const base=primary();if(peek()==='^'||peek()==='**'){take();return {op:'^',args:[base,power()]};}return base;};
 const climb=minimum=>{
  let left=power();
  while(Object.hasOwn(binary,peek()??'')&&binary[peek()][0]>=minimum){const op=take();left={op,args:[left,climb(binary[op][0]+1)]};}
  return left;
 };
 const ternary=()=>{const test=climb(1);if(peek()!=='?')return test;take();const a=ternary();expect(':');return {op:'?',args:[test,a,ternary()]};};
 const tree=ternary();
 if(at<tokens.length)throw Error('Sobra «'+peek()+'» en la expresión.');
 return {tree,uses};
}
function closure(tree){
 if(tree.name!==undefined){const {name}=tree;return s=>s[name];}
 if(tree.value!==undefined)return fixed(tree.value);
 const args=tree.args.map(closure),[a,b,c]=args;
 if(tree.call)return made(applied(functions[tree.call],args),...args);
 if(tree.op==='?')return made(s=>a(s)?b(s):c(s),a,b,c);if(tree.op==='^')return made(s=>Math.pow(a(s),b(s)),a,b);
 if(args.length===1)return made(tree.op==='!'?s=>a(s)?0:1:s=>-a(s),a);
 return made(binary[tree.op][1](a,b),a,b);
}
/** The formula as a function of an object with its variables. */
export function compileExpression(text,variables=[]){const {tree,uses}=parseExpression(text,variables),root=closure(tree);root.uses=uses;root.tree=tree;return root;}

/** The first function that has fewer arguments than it needs, with how many those are: what comes out of it is not a number. */
export function incomplete(tree){
 const least=name=>['min','max'].includes(name)?1:functions[name].length;if(tree.call&&tree.args.length<least(tree.call))return {name:tree.call,needs:least(tree.call)};
 for(const part of tree.args||[]){const found=incomplete(part);if(found)return found;}return null;
}

// ---- What a formula is measured in ----
// Every unit is a power of the volt, the ampere and the second. A number has none, and takes that of what it is added to.
const NAMED={V:[1,0,0],A:[0,1,0],s:[0,0,1],W:[1,1,0],'Ω':[1,-1,0],S:[-1,1,0],J:[1,1,1],C:[0,1,1],Wb:[1,0,1],F:[-1,1,1],H:[1,-1,1],Hz:[0,0,-1]};
const NUMBER=null,MIXED=false,keeps=new Set(['abs','floor','ceil','round','int','nint','uramp','min','max','limit']);
const together=(a,b)=>a===MIXED||b===MIXED?MIXED:a===NUMBER?b:b===NUMBER||a.every((v,i)=>v===b[i])?a:MIXED;
const times=(a,b,way)=>{if(a===MIXED||b===MIXED)return MIXED;const out=[0,1,2].map(i=>(a?.[i]||0)+way*(b?.[i]||0));return out.some(Boolean)?out:NUMBER;};
const raised=(a,k)=>a===NUMBER||a===MIXED?a:!Number.isFinite(k)?MIXED:k===0?NUMBER:a.map(v=>v*k);
function dimensionOf(tree,units){
 if(tree.name!==undefined)return NAMED[units[tree.name]]||NUMBER;if(tree.value!==undefined)return NUMBER;
 const {call,op,args}=tree,of=i=>dimensionOf(args[i],units),power=()=>{const k=closure(args[1]);return raised(of(0),still.has(k)?k(null):NaN);};
 if(call)return keeps.has(call)?args.map((_,i)=>of(i)).reduce(together,NUMBER):call==='sqrt'?raised(of(0),.5):['pow','pwr','pwrs'].includes(call)?power():call==='ternary_fcn'?together(of(1),of(2)):NUMBER;
 if(op==='?')return together(of(1),of(2));if(op==='^')return power();if(op==='*'||op==='/')return times(of(0),of(1),op==='*'?1:-1);
 return op==='+'||op==='-'||op==='%'?args.length===1?of(0):together(of(0),of(1)):NUMBER;
}
const POWERS={1:'',2:'²',3:'³',4:'⁴'},written=(unit,k)=>k===.5?'√'+unit:unit+(POWERS[k]??'^'+Number(k.toPrecision(3)));
/** The unit of a formula from those of its variables: nothing for a plain number, and also for a sum of things that cannot be added. */
export function unitOf(tree,units){
 const own=dimensionOf(tree,units);if(!own)return '';const known=Object.keys(NAMED).find(name=>NAMED[name].every((v,i)=>v===own[i]));if(known)return known;
 const part=sign=>['V','A','s'].flatMap((unit,i)=>own[i]*sign>0?[written(unit,own[i]*sign)]:[]),above=part(1),below=part(-1);
 return (above.join('·')||'1')+(below.length?'/'+(below.length>1?`(${below.join('·')})`:below[0]):'');
}

const cache=new Map();
export function cachedExpression(text,variables){
 const key=variables.join(',')+'|'+text;
 if(!cache.has(key)){if(cache.size>128)cache.clear();cache.set(key,compileExpression(text,variables));}
 return cache.get(key);
}
