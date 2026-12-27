const timings={duration:120,easing:'cubic-bezier(.2,.7,.3,1)'};
export const animationLimit=300;
export function motionEnabled(){return !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;}
export function animateSurface(el,opening,{enabled=motionEnabled(),finish=()=>{}}={}){
 if(!enabled||!el?.animate){finish();return {cancel(){}};}
 const animation=el.animate(opening?[{opacity:0,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}]:[{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(3px)'}],{...timings,duration:opening?120:100,fill:'both'});
 // An animation only advances while the window paints. With the computer overloaded or the window covered it can stay
 // halfway, so a timer ends it as well: what was asked to close closes, with or without its movement.
 let ended=false;const end=()=>{if(ended)return;ended=true;clearTimeout(late);finish();animation.cancel();},late=setTimeout(end,animationLimit);
 animation.finished.then(end,()=>{});
 return {cancel(){ended=true;clearTimeout(late);animation.cancel();}};
}
// All existing close paths (X, backdrop, Escape and actions) share one exit.
export function installDialogMotion(dialog){
 const show=dialog.showModal.bind(dialog),close=dialog.close.bind(dialog);let motion=null,closing=false;
 dialog.showModal=()=>{motion?.cancel();closing=false;if(!dialog.open)show();motion=animateSurface(dialog,true);};
 dialog.close=value=>{if(!dialog.open||closing)return;motion?.cancel();closing=true;motion=animateSurface(dialog,false,{finish:()=>{closing=false;close(value);}});};
 dialog.addEventListener('cancel',event=>{event.preventDefault();dialog.close();});
}
export function installMenuMotion(menu){
 const descriptor=Object.getOwnPropertyDescriptor(HTMLDetailsElement.prototype,'open'),pop=menu.querySelector('.hud-popover');let motion=null,intended=descriptor.get.call(menu);
 Object.defineProperty(menu,'open',{get:()=>intended,set:open=>{
  open=!!open;if(open===intended)return;intended=open;motion?.cancel();
  if(open){descriptor.set.call(menu,true);motion=animateSurface(pop,true);}
  else motion=animateSurface(pop,false,{finish:()=>{descriptor.set.call(menu,false);if(menu.contains(document.activeElement))menu.querySelector('summary').focus({preventScroll:true});}});
 }});
 menu.querySelector('summary').addEventListener('click',event=>{event.preventDefault();menu.open=!menu.open;});
}
let panelMotions=[];
export function animatePanels(board,change){
 panelMotions.forEach(m=>m.cancel());panelMotions=[];
 const regions=[['library-open','.library'],['properties-open','.inspector'],['scope-open','.instruments']];
 const old=regions.map(([name,selector])=>({name,element:board.querySelector(selector),open:board.classList.contains(name)}));
 for(const item of old)item.rect=item.element.getBoundingClientRect();
 change();
 for(const item of old){const open=board.classList.contains(item.name);if(open===item.open)continue;
  if(open)panelMotions.push(animateSurface(item.element,true));
  else if(motionEnabled()){const clone=item.element.cloneNode(true),r=item.rect;clone.removeAttribute('id');clone.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));clone.setAttribute('aria-hidden','true');clone.inert=true;clone.classList.add('motion-ghost');Object.assign(clone.style,{position:'fixed',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px',visibility:'visible',margin:'0',minHeight:'0',zIndex:'35',pointerEvents:'none'});document.body.append(clone);const motion=animateSurface(clone,false,{finish:()=>clone.remove()});panelMotions.push({cancel(){motion.cancel();clone.remove();}});}
 }
}
