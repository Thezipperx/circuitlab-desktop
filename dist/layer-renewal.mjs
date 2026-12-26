// A live picture draws the same circuit again several times per second, and from one time to the next almost
// everything stays the same. Of a layer drawn in pieces, only those that say something else are read again, and of
// them only what is different is written: the browser does not have to style and place again the rest.
const drawn=new WeakMap();
/** Turns `node` into `fresh`, touching only what is different. Returns the one that stays. */
export function renewNode(node,fresh){
 if(node.nodeType!==fresh.nodeType||node.nodeName!==fresh.nodeName||node.childNodes.length!==fresh.childNodes.length){node.replaceWith(fresh);return fresh;}
 if(node.nodeType!==1){if(node.nodeValue!==fresh.nodeValue)node.nodeValue=fresh.nodeValue;return node;}
 for(const {name}of [...node.attributes])if(!fresh.hasAttribute(name))node.removeAttribute(name);
 for(const {name,value}of fresh.attributes)if(node.getAttribute(name)!==value)node.setAttribute(name,value);
 const now=[...node.childNodes],next=[...fresh.childNodes];for(let i=0;i<now.length;i++)renewNode(now[i],next[i]);
 return node;
}
/** Leaves in `layer` the same as `layer.innerHTML=pieces.join('')`. Each piece is one element. */
export function renewLayer(layer,pieces){
 const before=drawn.get(layer);
 // Whoever writes the layer in the usual way leaves other nodes in it.
 if(before&&before.pieces.length===pieces.length&&before.nodes.at(-1)===(layer.lastChild??undefined)){
  const changed=[];pieces.forEach((piece,i)=>{if(piece!==before.pieces[i])changed.push(i);});if(!changed.length)return;
  const fresh=layer.cloneNode(false);fresh.innerHTML=changed.map(i=>pieces[i]).join('');
  [...fresh.childNodes].forEach((node,k)=>{const i=changed[k];before.nodes[i]=renewNode(before.nodes[i],node);});before.pieces=pieces;return;
 }
 layer.innerHTML=pieces.join('');drawn.set(layer,{pieces,nodes:[...layer.childNodes]});
}
