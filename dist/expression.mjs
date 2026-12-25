// Arithmetic expressions for behavioural sources and waveform math. Parsed into
// closures: the content security policy forbids eval, and user text must never
// reach anything but these operators and functions.

const functions={
 sin:Math.sin,cos:Math.cos,tan:Math.tan,asin:Math.asin,acos:Math.acos,atan:Math.atan,sinh:Math.sinh,cosh:Math.cosh,tanh:Math.tanh,
 exp:Math.exp,ln:Math.log,log:Math.log,log10:Math.log10,sqrt:Math.sqrt,abs:Math.abs,floor:Math.floor,ceil:Math.ceil,round:Math.round,sign:Math.sign,
 min:Math.min,max:Math.max,pow:Math.pow,atan2:Math.atan2,
 limit:(x,low,high)=>Math.max(low,Math.min(high,x)),
 u:x=>x>0?1:0,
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

/** The formula as a function of an object with its variables. Its `uses` says which ones it looks at. */
export function compileExpression(text,variables=[]){
 if(typeof text!=='string'||!text.trim()||text.length>300)throw Error('Escribí una expresión de hasta 300 caracteres.');
 const tokens=tokenize(text),known=new Set(variables),uses=new Set();let at=0;
 const peek=()=>tokens[at],take=()=>tokens[at++];
 const expect=token=>{if(take()!==token)throw Error('Falta «'+token+'» en la expresión.');};
 const primary=()=>{
  const token=take();
  if(token===undefined)throw Error('La expresión está incompleta.');
  if(token==='('){const inner=ternary();expect(')');return inner;}
  if(token==='-'){const inner=power();return made(s=>-inner(s),inner);}
  if(token==='+')return power();
  if(token==='!'){const inner=power();return made(s=>inner(s)?0:1,inner);}
  if(/^[\d.]/.test(token))return fixed(Number(token));
  if(/^[A-Za-z_]/.test(token)){
   if(peek()==='('){
    const fn=token==='if'?null:Object.hasOwn(functions,token)?functions[token]:undefined;
    if(fn===undefined)throw Error('Función desconocida: '+token+'.');
    take();const args=[];
    if(peek()!==')')do{args.push(ternary());}while(peek()===','&&take());
    expect(')');
    if(token==='if'){if(args.length!==3)throw Error('if necesita condición, valor si verdadero y valor si falso.');const [c,a,b]=args;return made(s=>c(s)?a(s):b(s),c,a,b);}
    return made(applied(fn,args),...args);
   }
   if(Object.hasOwn(constants,token))return fixed(constants[token]);
   if(known.has(token)){uses.add(token);return s=>s[token];}
   throw Error('Variable desconocida: '+token+'. Disponibles: '+variables.join(', ')+'.');
  }
  throw Error('Símbolo inesperado: '+token+'.');
 };
 const power=()=>{const base=primary();if(peek()==='^'||peek()==='**'){take();const exponent=power();return made(s=>Math.pow(base(s),exponent(s)),base,exponent);}return base;};
 const climb=minimum=>{
  let left=power();
  while(Object.hasOwn(binary,peek()??'')&&binary[peek()][0]>=minimum){
   const [precedence,joined]=binary[take()],a=left,b=climb(precedence+1);
   left=made(joined(a,b),a,b);
  }
  return left;
 };
 const ternary=()=>{const test=climb(1);if(peek()!=='?')return test;take();const a=ternary();expect(':');const b=ternary();return made(s=>test(s)?a(s):b(s),test,a,b);};
 const root=ternary();
 if(at<tokens.length)throw Error('Sobra «'+peek()+'» en la expresión.');
 root.uses=uses;return root;
}

const cache=new Map();
export function cachedExpression(text,variables){
 const key=variables.join(',')+'|'+text;
 if(!cache.has(key)){if(cache.size>128)cache.clear();cache.set(key,compileExpression(text,variables));}
 return cache.get(key);
}
