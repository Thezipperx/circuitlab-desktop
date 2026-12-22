// S-expressions as used by KiCad files. A list is a JS array whose first item is
// its name. Every atom stays a string holding the exact source token, quotes
// included.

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

export const find=(node,name)=>{for(let i=1;i<node.length;i++){const item=node[i];if(Array.isArray(item)&&item[0]===name)return item;}return undefined;};
export const findAll=(node,name)=>{const out=[];for(let i=1;i<node.length;i++){const item=node[i];if(Array.isArray(item)&&item[0]===name)out.push(item);}return out;};
const atom=(node,name,index=1)=>{const item=find(node,name);return item?.[index];};
export const numberOf=(node,name,index=1,fallback=0)=>{const value=atom(node,name,index);return value===undefined?fallback:Number(value);};
export const textOf=(node,name,index=1,fallback='')=>{const value=atom(node,name,index);return value===undefined?fallback:unquote(value);};
export const flag=(node,name)=>{const item=find(node,name);if(item)return item.length<2||item[1]==='yes';return node.includes(name);};
