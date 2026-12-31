// What is open on the page, as classes of the body. The style sheets asked it with `body:has(…)`, and with a live
// picture the browser went over the whole schematic again after every reading to answer.
/** Keeps the classes up to date: `progress`, `damage` and `block` are elements, and `dialogs` the list of those of the page. */
export function followPage(body,{progress,damage,block,dialogs},Observer=globalThis.MutationObserver){
 const follow=(el,options,name,open)=>{const update=()=>{body.classList.toggle(name,open());};new Observer(update).observe(el,{attributes:true,...options});update();};
 follow(progress,{attributeFilter:['hidden']},'progress-open',()=>!progress.hidden);
 follow(damage,{attributeFilter:['hidden']},'damage-open',()=>!damage.hidden);
 if(block)follow(block,{attributeFilter:['hidden']},'block-open',()=>!block.hidden);
 // Some dialogs are made later on.
 follow(body,{attributeFilter:['open'],subtree:true},'dialog-open',()=>[...dialogs].some(d=>d.open));
}
