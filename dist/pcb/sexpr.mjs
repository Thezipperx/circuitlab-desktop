// S-expressions as used by KiCad files. A list is a JS array whose first item is
// its name. Every atom stays a string holding the exact source token, quotes
// included, so an untouched file writes back with the same numbers it was read.

export function parseSexpr(text){
 const length=text.length,stack=[];
 let current=null,root=null,i=0;
 while(i<length){
  const code=text.charCodeAt(i);
  if(code===40){const list=[];if(current)current.push(list);else root=list;stack.push(current);current=list;i++;continue;}
  if(code===41){current=stack.pop();i++;continue;}
  if(code<=32){i++;continue;}
  let start=i;
  if(code===34){
   i++;
   while(i<length){const c=text.charCodeAt(i);if(c===92){i+=2;continue;}if(c===34)break;i++;}
   i++;
  }else{
   while(i<length){const c=text.charCodeAt(i);if(c<=32||c===40||c===41)break;i++;}
  }
  if(!current)throw Error('El archivo no es una expresión KiCad válida.');
  current.push(text.slice(start,i));
 }
 if(!root||stack.length>1)throw Error('El archivo KiCad está incompleto.');
 return root;
}

const escapes={n:'\n',t:'\t',r:'\r','"':'"','\\':'\\'};
export function unquote(atom){
 if(atom===undefined)return '';
 if(atom.charCodeAt(0)!==34)return atom;
 const body=atom.slice(1,-1);
 return body.includes('\\')?body.replace(/\\(.)/gs,(_,c)=>escapes[c]??c):body;
}
export function quote(value){
 return '"'+String(value).replace(/[\\"\n\r\t]/g,c=>({'\\':'\\\\','"':'\\"','\n':'\\n','\r':'\\r','\t':'\\t'}[c]))+'"';
}
// Trailing zeros only cost bytes: 1 nm is the resolution KiCad itself keeps.
export function number(value){
 const rounded=Math.round(value*1e6)/1e6;
 return Object.is(rounded,-0)?'0':String(rounded);
}

export const find=(node,name)=>{for(let i=1;i<node.length;i++){const item=node[i];if(Array.isArray(item)&&item[0]===name)return item;}return undefined;};
export const findAll=(node,name)=>{const out=[];for(let i=1;i<node.length;i++){const item=node[i];if(Array.isArray(item)&&item[0]===name)out.push(item);}return out;};
export const atom=(node,name,index=1)=>{const item=find(node,name);return item?.[index];};
export const numberOf=(node,name,index=1,fallback=0)=>{const value=atom(node,name,index);return value===undefined?fallback:Number(value);};
export const textOf=(node,name,index=1,fallback='')=>{const value=atom(node,name,index);return value===undefined?fallback:unquote(value);};
export const flag=(node,name)=>{const item=find(node,name);if(item)return item.length<2||item[1]==='yes';return node.includes(name);};
export const replace=(node,name,value)=>{for(let i=1;i<node.length;i++){const item=node[i];if(Array.isArray(item)&&item[0]===name){node[i]=value;return;}}node.push(value);};
export const remove=(node,name)=>{for(let i=node.length-1;i>0;i--){const item=node[i];if(Array.isArray(item)&&item[0]===name)node.splice(i,1);}};

// KiCad's own layout: one list per line, tab indented, atom-only lists inline and
// runs of coordinate pairs packed together.
export function stringify(node){
 const out=[];
 const write=(item,depth)=>{
  const pad='\t'.repeat(depth);
  let simple=true;
  for(let i=1;i<item.length;i++)if(Array.isArray(item[i])){simple=false;break;}
  if(simple){out.push(pad,'(',item.join(' '),')\n');return;}
  out.push(pad,'(',item[0]);
  let i=1;
  for(;i<item.length&&!Array.isArray(item[i]);i++)out.push(' ',item[i]);
  out.push('\n');
  while(i<item.length){
   const child=item[i];
   if(!Array.isArray(child)){out.push(pad,'\t',child,'\n');i++;continue;}
   if(child[0]==='xy'){
    let line=pad+'\t',count=0;
    while(i<item.length&&Array.isArray(item[i])&&item[i][0]==='xy'){
     const text='('+item[i].join(' ')+')';
     if(count&&line.length+text.length>99){out.push(line,'\n');line=pad+'\t';count=0;}
     line+=(count?' ':'')+text;count++;i++;
    }
    out.push(line,'\n');
    continue;
   }
   write(child,depth+1);i++;
  }
  out.push(pad,')\n');
 };
 write(node,0);
 return out.join('');
}
