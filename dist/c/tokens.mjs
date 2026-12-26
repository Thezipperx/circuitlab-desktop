// C, first part: from the text of a program to its tokens, with the preprocessor already applied. The headers of the chip
// come as text, like those of any compiler; the ones that a board brings with it are looked for before.
export const fail=(message,at=1)=>{const line=typeof at==='number'?at:at?.line??1,file=typeof at==='object'?at?.file:null,e=Error(`${message} (${file?file+', ':''}línea ${line})`);e.line=line;throw e;};

const OPS=['...','<<=','>>=','->','++','--','<<','>>','<=','>=','==','!=','&&','||','+=','-=','*=','/=','%=','&=','|=','^=','##'];
const ESCAPES={n:10,r:13,t:9,a:7,b:8,f:12,v:11,e:27,'\\':92,"'":39,'"':34,'?':63};
const MOST=200000;

/** The characters of a text between quotes, as bytes. */
function unquote(text,at){
 const out=[];for(let i=1;i<text.length-1;i++){
  if(text[i]!=='\\'){const code=text.codePointAt(i);if(code<128)out.push(code);else{for(const b of new TextEncoder().encode(String.fromCodePoint(code)))out.push(b);if(code>65535)i++;}continue;}
  const rest=text.slice(i+1),hex=/^x([\da-fA-F]+)/.exec(rest),octal=/^[0-7]{1,3}/.exec(rest);
  if(hex){out.push(parseInt(hex[1],16)&255);i+=hex[0].length;}else if(octal){out.push(parseInt(octal[0],8)&255);i+=octal[0].length;}else{const c=ESCAPES[rest[0]];if(c===undefined)fail(`Secuencia de escape desconocida: \\${rest[0]}`,at);out.push(c);i++;}
 }
 return out;
}
const PART=/([A-Za-z_]\w*)|(\.?\d(?:[eEpP][+-]|[\w.])*)|("(?:\\.|[^"\\])*")|('(?:\\.|[^'\\])*')|(\s+)|(.)/gsy;
/** The tokens of a piece of text. Each one remembers whether there was a space before. */
export function lex(text,line,file=null){
 const out=[];PART.lastIndex=0;let space=false,m;
 while(PART.lastIndex<text.length&&(m=PART.exec(text))){
  const at={line,...(file?{file}:{})},put=(k,v,more)=>{out.push({k,v,space,...at,...more});space=false;};
  if(m[5]!==undefined)space=true;else if(m[1]!==undefined){const last=out.at(-1);
   // u8"…" and L'…' are the same text here.
   if(/^(?:u8|u|U|L)$/.test(m[1])&&/["']/.test(text[PART.lastIndex]||'')){void last;continue;}put('id',m[1]);}
  else if(m[2]!==undefined)put('num',m[2]);else if(m[3]!==undefined)put('str',unquote(m[3],at));
  else if(m[4]!==undefined){const v=unquote(m[4],at);if(!v.length)fail('Un carácter entre comillas no puede estar vacío',at);put('chr',v.length===1?v[0]:v.reduce((n,b)=>n<<8|b,0),{raw:m[4]});}
  else{const at0=m.index,op=OPS.find(o=>text.startsWith(o,at0))||m[6];if(!'{}()[];,?:.+-*/%=!~<>|&^#'.includes(op[0]))fail(op==='"'||op==="'"?'Falta cerrar las comillas':`Carácter inesperado: ${op}`,at);PART.lastIndex=at0+op.length;put('op',op);}
 }
 return out;
}
// Comments become spaces and a line that ends in a backslash goes on in the next one.
function linesOf(source,file){
 let out='',i=0;const text=source.replace(/\r/g,'');
 while(i<text.length){
  const c=text[i];if(c==='"'||c==="'"){let k=i+1;while(k<text.length&&text[k]!==c&&text[k]!=='\n')k+=text[k]==='\\'?2:1;out+=text.slice(i,k+1);i=k+1;continue;}
  if(text.startsWith('//',i)){while(i<text.length&&text[i]!=='\n'){if(text[i]==='\\'&&text[i+1]==='\n')i++;i++;}continue;}
  if(text.startsWith('/*',i)){const end=text.indexOf('*/',i+2);if(end<0)fail('Comentario sin cerrar',{line:text.slice(0,i).split('\n').length,file});out+=text.slice(i,end+2).replace(/[^\n]/g,' ');i=end+2;continue;}
  out+=c;i++;
 }
 const rows=out.split('\n'),list=[];for(let n=0;n<rows.length;n++){const line=n+1;let row=rows[n];while(/\\\s*$/.test(row)&&n+1<rows.length)row=row.replace(/\\\s*$/,' ')+rows[++n];list.push([row,line]);}
 return list;
}
// ---- The arithmetic of #if: whole numbers of 64 bits, each one with its sign or without it ----
/** A value, and whether it has no sign. */
export const wide=(v,plain=false)=>[plain?BigInt.asUintN(64,v):BigInt.asIntN(64,v),plain],truth=v=>wide(v?1n:0n);
const shifted=(v,n)=>n>63n?0n:n>=0n?v<<n:n<-63n?v<0n?-1n:0n:v>>-n;
/** What an operator makes of two of them, or null when it divides by zero. */
export function counted(op,[a,p],[b,q]){
 if(op==='<<'||op==='>>')return wide(shifted(a,op==='<<'?b:-b),p);const u=p||q,[x]=wide(a,u),[y]=wide(b,u);if((op==='/'||op==='%')&&!y)return null;
 switch(op){case '|':return wide(x|y,u);case '^':return wide(x^y,u);case '&':return wide(x&y,u);case '+':return wide(x+y,u);case '-':return wide(x-y,u);case '*':return wide(x*y,u);case '/':return wide(x/y,u);case '%':return wide(x%y,u);case '==':return truth(x===y);case '!=':return truth(x!==y);case '<':return truth(x<y);case '>':return truth(x>y);case '<=':return truth(x<=y);case '>=':return truth(x>=y);}
}
const spell=t=>t.k==='str'?JSON.stringify(String.fromCharCode(...t.v)):t.k==='chr'?t.raw:t.v;

export class Preprocessor{
 /** `headers` gives the text of a header by its name, or undefined; `defines` are macros that exist from the start. */
 constructor({headers=()=>undefined,defines={}}={}){this.headers=headers;this.macros=new Map();this.once=new Set();this.open=[];this.included=new Set();this.count=0;for(const [name,text]of Object.entries(defines))this.macros.set(name,{params:null,body:lex(String(text),1)});}
 run(source,file=null){
  const out=[],levels=[];let pending=[];const on=()=>levels.every(l=>l.on),flush=()=>{for(const t of this.expand(pending))out.push(t);pending=[];if(out.length>MOST)fail('El programa es demasiado largo',out.at(-1));};
  for(const [text,line]of linesOf(source,file)){
   const at={line,file},m=/^\s*#\s*(\w*)\s*(.*?)\s*$/s.exec(text);if(!m){if(on())for(const t of lex(text,line,file))pending.push(t);continue;}
   const [,word,rest]=m;
   if(word==='if'||word==='ifdef'||word==='ifndef'){flush();const outer=on(),yes=outer&&(word==='if'?this.condition(rest,at):this.macros.has(/^\w*/.exec(rest)[0])===(word==='ifdef'));levels.push({on:yes,done:yes||!outer,line});continue;}
   if(word==='elif'||word==='else'){const l=levels.at(-1);if(!l)fail(`#${word} sin un #if`,at);flush();if(word==='else'){l.on=!l.done;l.done=true;}else{l.on=false;if(!l.done){l.on=levels.slice(0,-1).every(q=>q.on)&&this.condition(rest,at);l.done=l.on;}}continue;}
   if(word==='endif'){if(!levels.pop())fail('#endif sin un #if',at);flush();continue;}
   if(!on())continue;
   if(word==='define'){
    const d=/^([A-Za-z_]\w*)(\(([^)]*)\))?\s*(.*)$/s.exec(rest);if(!d)fail('No se entiende el #define',at);flush();
    const params=d[2]===undefined?null:d[3].split(',').map(p=>p.trim()).filter(Boolean);let more=null;if(params?.length&&/\.\.\.$/.test(params.at(-1))){more=params.pop().replace(/\.\.\.$/,'').trim()||'__VA_ARGS__';}
    this.macros.set(d[1],{params,more,body:lex(d[4],line,file)});continue;
   }
   if(word==='undef'){flush();this.macros.delete(rest.trim());continue;}
   if(word==='include'){flush();const q=/^[<"]([^>"]+)[>"]/.exec(rest)||/^[<"]([^>"]+)[>"]/.exec(this.expand(lex(rest,line,file)).map(spell).join(''));if(!q)fail('No se entiende el #include',at);for(const t of this.include(q[1],at))out.push(t);continue;}
   if(word==='error')fail(rest.replace(/^"|"$/g,'')||'#error',at);if(['pragma','warning','line','ident',''].includes(word)){if(word==='pragma'&&/^once\b/.test(rest)&&file)this.once.add(file);continue;}
   fail(`Directiva desconocida: #${word}`,at);
  }
  if(levels.length)fail('Falta un #endif',{line:levels.at(-1).line,file});flush();return out;
 }
 include(name,at){
  if(this.included.has(name))return [];const text=this.headers(name);if(text===undefined)fail(`No existe el archivo ${name} para esta placa`,at);if(this.open.includes(name))return [];
  this.included.add(name);this.open.push(name);try{return this.run(text,name).map(t=>({...t,line:at.line,file:at.file,header:name}));}finally{this.open.pop();}
 }
 condition(text,at){
  const list=[],raw=lex(text,at.line,at.file);for(let i=0;i<raw.length;i++){const t=raw[i];if(t.v==='defined'&&t.k==='id'){const wrapped=raw[i+1]?.v==='(',name=raw[i+(wrapped?2:1)]?.v;list.push({k:'num',v:this.macros.has(name)?'1':'0'});i+=wrapped?3:1;}else if(t.v==='__has_include'){while(i<raw.length&&raw[i].v!==')')i++;list.push({k:'num',v:'0'});}else list.push(t);}
  const tokens=this.expand(list);let i=0,dead=0;const is=v=>tokens[i]?.k==='op'&&tokens[i].v===v,wrong=()=>fail('No se entiende la condición del #if',at);
  const levels=[['||'],['&&'],['|'],['^'],['&'],['==','!='],['<','>','<=','>='],['<<','>>'],['+','-'],['*','/','%']];
  // What is not looked at, as what comes after a false &&, may be wrong.
  const aside=(skip,run)=>{if(skip)dead++;try{return run();}finally{if(skip)dead--;}},joined=(op,a,b)=>counted(op,a,b)??(dead?wide(0n,a[1]||b[1]):fail('División por cero en el #if',at));
  const number=t=>{const m=/^(0[xX][\da-fA-F]+|0[bB][01]+|0[0-7]*|[1-9]\d*)([uU]?(?:ll?|LL?)?[uU]?)$/.exec(t.v);if(!m)fail(/^(?:\d+\.|\.\d|\d+[eE])/.test(t.v)?`Un #if solo compara números enteros: ${t.v}`:`Número mal escrito: ${t.v}`,at);const v=BigInt(/^0\d/.test(m[1])?'0o'+m[1].slice(1):m[1]);return wide(v,/u/i.test(m[2])||v>=1n<<63n);};
  const primary=()=>{const t=tokens[i++];if(!t)wrong();if(t.k==='num')return number(t);if(t.k==='chr')return wide(BigInt(t.v));if(t.k==='id'){if(is('(')){let level=0;do{if(is('('))level++;if(is(')'))level--;i++;}while(level&&i<tokens.length);}return truth(t.v==='true');}
   if(t.v==='('){const v=ternary();if(!is(')'))wrong();i++;return v;}if(t.v==='!')return truth(!primary()[0]);if(t.v==='+')return primary();if(t.v==='-'||t.v==='~'){const [v,u]=primary();return wide(t.v==='-'?-v:~v,u);}return wrong();};
  const level=n=>{if(n===levels.length)return primary();let a=level(n+1);while(tokens[i]?.k==='op'&&levels[n].includes(tokens[i].v)){const op=tokens[i++].v;if(n<2){const known=!!a[0]===(op==='||'),[b]=aside(known,()=>level(n+1));a=truth(known?a[0]:b);}else a=joined(op,a,level(n+1));}return a;};
  const ternary=()=>{const q=level(0),[v]=q;if(!is('?'))return q;i++;const a=aside(!v,ternary);if(!is(':'))wrong();i++;const b=aside(!!v,ternary);return wide((v?a:b)[0],a[1]||b[1]);};
  const [v]=ternary();if(i<tokens.length)wrong();return v!==0n;
 }
 // Replaces the macros of a list of tokens. A macro does not come up again inside itself.
 expand(tokens,hidden=null){
  const out=[];
  for(let i=0;i<tokens.length;i++){
   const t=tokens[i];if(t.k!=='id'||hidden?.has(t.v)){out.push(t);continue;}
   if(t.v==='__LINE__'){out.push({...t,k:'num',v:String(t.line)});continue;}if(t.v==='__FILE__'){out.push({...t,k:'str',v:[...'programa.c'].map(c=>c.charCodeAt(0))});continue;}if(t.v==='__COUNTER__'){out.push({...t,k:'num',v:String(this.count++)});continue;}
   const m=this.macros.get(t.v);if(!m){out.push(t);continue;}let body=m.body;
   if(m.params){
    if(tokens[i+1]?.v!=='('||tokens[i+1].k!=='op'){out.push(t);continue;}
    const args=[[]];let level=0,k=i+1;for(;;k++){const q=tokens[k];if(!q)fail(`Falta cerrar el paréntesis de ${t.v}`,t);if(q.k==='op'){if('([{'.includes(q.v)){if(level++)args.at(-1).push(q);continue;}if(')]}'.includes(q.v)){if(!--level)break;args.at(-1).push(q);continue;}if(q.v===','&&level===1&&(!m.more||args.length<=m.params.length)){args.push([]);continue;}}args.at(-1).push(q);}
    i=k;if(args.length===1&&!args[0].length&&!m.params.length&&!m.more)args.length=0;const extra=m.more?args.length>m.params.length?args.pop():[]:null;if(args.length!==m.params.length)fail(`${t.v} lleva ${m.params.length} argumentos; hay ${args.length}`,t);
    const names=[...m.params,...(m.more?[m.more]:[])],values=[...args,...(m.more?[extra]:[])],full=values.map(()=>null),valueOf=(n,raw)=>raw?values[n]:full[n]??=this.expand(values[n],hidden);
    const list=[];for(let j=0;j<body.length;j++){
     const q=body[j],n=q.k==='id'?names.indexOf(q.v):-1,next=body[j+1],pasted=next?.v==='##'&&next.k==='op',after=body[j-1]?.v==='##'&&body[j-1].k==='op';
     if(q.k==='op'&&q.v==='#'&&next?.k==='id'&&names.includes(next.v)){const text=values[names.indexOf(next.v)].map((z,x)=>(x&&z.space?' ':'')+spell(z)).join('');list.push({...q,k:'str',v:[...new TextEncoder().encode(text)]});j++;continue;}
     // , ##__VA_ARGS__ takes its comma away when nothing comes.
     if(q.v==='##'&&q.k==='op'){if(list.at(-1)?.v===','&&next?.v===m.more){if(!extra.length)list.pop();continue;}list.push(q);continue;}
     if(n<0){list.push(q);continue;}const v=valueOf(n,pasted||after&&!(list.at(-1)?.v===','));if(!v.length&&(pasted||after)){list.push({k:'none',v:''});continue;}for(const z of v)list.push(z);
    }
    body=list;
   }
   // Two tokens that are joined make another one.
   if(body.some(q=>q.v==='##'&&q.k==='op')){const list=[];for(let j=0;j<body.length;j++){if(body[j].v==='##'&&body[j].k==='op'&&list.length&&j+1<body.length){const a=list.pop(),b=body[++j],text=spell(a)+spell(b);for(const z of text?lex(text,t.line,t.file):[])list.push(z);}else list.push(body[j]);}body=list;}
   const inner=this.expand(body.filter(q=>q.k!=='none').map((q,n)=>({...q,line:t.line,file:t.file,header:t.header,space:n?q.space:t.space})),new Set([...hidden||[],t.v]));
   // What comes out may be the name of a macro whose arguments are still ahead.
   const last=inner.at(-1);if(last?.k==='id'&&!hidden?.has(last.v)&&last.v!==t.v&&this.macros.get(last.v)?.params&&tokens[i+1]?.v==='('){inner.pop();for(const q of inner)out.push(q);tokens=[last,...tokens.slice(i+1)];i=-1;continue;}
   for(const q of inner)out.push(q);if(out.length>MOST)fail('El programa es demasiado largo',t);
  }
  return out;
 }
}
