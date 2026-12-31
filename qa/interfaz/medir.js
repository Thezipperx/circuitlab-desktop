// Measures what is on the screen: what each control holds against its middle, the controls of a row against each other, and cut text.
(()=>{
 const out=[],ctx=document.createElement('canvas').getContext('2d'),seen=e=>e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&e.getClientRects().length,r1=v=>Math.round(v*10)/10;
 const name=e=>{let s=e.tagName.toLowerCase();if(e.id)s+='#'+e.id;else if(e.classList.length)s+='.'+[...e.classList].slice(0,2).join('.');const p=e.parentElement?.closest('[id],[class]');return (p&&!e.id?(p.id?'#'+p.id:'.'+[...p.classList].slice(0,1))+' ':'')+s;};
 const top=document.getElementById('dialog')?.open?document.getElementById('dialog'):document.body;
 const inside=e=>{for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){const s=getComputedStyle(p);if(/auto|scroll|hidden/.test(s.overflowX+s.overflowY)){const a=p.getBoundingClientRect(),b=e.getBoundingClientRect();if(b.bottom<a.top+1||b.top>a.bottom-1||b.right<a.left+1||b.left>a.right-1)return false;}}return true;};
 // The ink of a piece of text: letters stand between the line where they rest and the height of a capital; a sign, wherever it is drawn.
 const inkOf=(node,style)=>{const range=document.createRange();range.selectNodeContents(node);const rects=[...range.getClientRects()].filter(r=>r.width>0);if(!rects.length)return null;const text=node.textContent.trim();if(!text)return null;ctx.font=`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;const word=/[\p{L}\p{N}]/u.test(text),m=ctx.measureText(word?'H':text),box=rects[0],base=box.top+m.fontBoundingBoxAscent*(box.height/(m.fontBoundingBoxAscent+m.fontBoundingBoxDescent));
  return {top:base-m.actualBoundingBoxAscent,bottom:base+(word?0:m.actualBoundingBoxDescent),left:Math.min(...rects.map(r=>r.left)),right:Math.max(...rects.map(r=>r.right)),lines:new Set(rects.map(r=>Math.round(r.top))).size,word,text};};
 const pieces=e=>{const list=[],walk=document.createTreeWalker(e,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);while(walk.nextNode()){const n=walk.currentNode;if(n.nodeType===3){const p=n.parentElement;if(p.closest('svg')||!seen(p))continue;const ink=inkOf(n,getComputedStyle(p));if(ink)list.push(ink);}else if(n.tagName==='svg'&&seen(n)){const shapes=[...n.querySelectorAll('path,rect,circle,line,ellipse,polyline,polygon')].map(p=>p.getBoundingClientRect()).filter(r=>r.width||r.height);if(shapes.length)list.push({top:Math.min(...shapes.map(r=>r.top)),bottom:Math.max(...shapes.map(r=>r.bottom)),left:Math.min(...shapes.map(r=>r.left)),right:Math.max(...shapes.map(r=>r.right)),lines:1,svg:true,text:'[dibujo]'});}}return list;};
 for(const e of top.querySelectorAll('button,summary,kbd,[role=tab],.chip,.count,b,.live-label,.dialog-action,a')){
  if(!seen(e)||!inside(e))continue;const b=e.getBoundingClientRect(),s=getComputedStyle(e);if(b.width<8||b.height<8||b.height>60)continue;const list=pieces(e);if(!list.length||list.some(p=>p.lines>1))continue;if(new Set(list.map(p=>Math.round((p.top+p.bottom)/12))).size>2)continue;
  if(e.tagName==='B'&&(s.backgroundColor==='rgba(0, 0, 0, 0)'))continue;if(e.tagName==='A'&&s.display==='inline')continue;
  const mid=(b.top+b.bottom)/2,label=(e.textContent.trim()||e.getAttribute('aria-label')||e.title||'').slice(0,26);
  for(const p of list){const dy=(p.top+p.bottom)/2-mid;if(Math.abs(dy)>(p.word?1.05:.8))out.push(['vertical',name(e),label,p.text.slice(0,16),r1(dy)]);}
  const left=Math.min(...list.map(p=>p.left))-b.left,right=b.right-Math.max(...list.map(p=>p.right)),centred=s.textAlign==='center'&&!/flex|grid/.test(s.display)||/flex/.test(s.display)&&/center/.test(s.justifyContent)||s.display.includes('grid')&&/center/.test(s.justifyItems+s.placeItems);
  if(centred?Math.abs(left-right)>1.6:left<b.width&&right<30&&left<30&&Math.abs(left-right)>3&&s.backgroundColor!=='rgba(0, 0, 0, 0)')out.push(['horizontal',name(e),label,'',`${r1(left)} | ${r1(right)}`]);
 }
 // The controls that share a row.
 for(const row of top.querySelectorAll('*')){
  const s=getComputedStyle(row);if(!/flex/.test(s.display)||s.flexDirection.startsWith('column')||!seen(row)||!inside(row))continue;const kids=[...row.children].filter(k=>seen(k)&&k.getBoundingClientRect().width>0);if(kids.length<2)continue;
  const boxes=kids.map(k=>[k,k.getBoundingClientRect()]),lines=boxes.filter(([,b])=>Math.abs(b.top-boxes[0][1].top)<boxes[0][1].height);
  const controls=lines.filter(([k])=>/^(BUTTON|SELECT|INPUT|SUMMARY|DETAILS)$/.test(k.tagName)&&k.type!=='checkbox'&&k.type!=='range'),hs=[...new Set(controls.map(([,b])=>r1(b.height)))];if(hs.length>1)out.push(['altura',name(row),controls.map(([k,b])=>`${(k.id||k.className||k.tagName).toString().slice(0,18)}=${r1(b.height)}`).join(' '),'','']);
  const mids=controls.map(([,b])=>(b.top+b.bottom)/2);if(mids.length>1&&Math.max(...mids)-Math.min(...mids)>.6)out.push(['fila torcida',name(row),controls.map(([k,b])=>`${(k.id||k.className||k.tagName).toString().slice(0,18)}@${r1((b.top+b.bottom)/2)}`).join(' '),'','']);
 }
 for(const e of top.querySelectorAll('button,summary,label,th,td,h2,h3,h4,p,span,small,strong,b,select,li')){
  if(!seen(e)||!inside(e)||e.closest('svg'))continue;const s=getComputedStyle(e);if(e.scrollWidth>e.clientWidth+1&&e.clientWidth>0&&s.overflowX!=='visible'&&s.textOverflow!=='ellipsis'&&!/auto|scroll/.test(s.overflowX))out.push(['cortado',name(e),e.textContent.trim().slice(0,40),'',`${e.scrollWidth} en ${e.clientWidth}`]);
  if(e.tagName==='SELECT'){ctx.font=s.font;const text=e.selectedOptions[0]?.textContent||'',need=ctx.measureText(text).width+parseFloat(s.paddingLeft)+parseFloat(s.paddingRight)+(s.appearance==='none'?0:22);if(need>e.clientWidth+1)out.push(['cortado',name(e),text.slice(0,40),'',`${r1(need)} en ${e.clientWidth}`]);}
 }
 // Two texts one on top of the other.
 return out;
})()
