// Shows a guide over the window: a card with what to do and a frame around where to do it. The window underneath keeps working, since
// the person does each step on it; the guide only looks at whether it has been done. What it points at may move, be hidden or be
// inside a dialog, so its place is looked up all the time while a guide is open.
import {icon} from './icons.mjs';
import {thumbnail} from './thumbnail.mjs';
import {rich,esc} from './rich-text.mjs';
import {guides,ledCircuit} from './guides.mjs';
const KEY='circuitlab-guides',GAP=14,EDGE=10,LOOK=140,PRAISE=950;

/** Which guides have been finished, and whether the welcome has been closed. */
export class GuideRecord{
 constructor(storage){this.storage=storage;let kept=null;try{kept=JSON.parse(storage?.getItem(KEY));}catch{}this.done=new Set(Array.isArray(kept?.done)?kept.done.filter(id=>guides.some(g=>g.id===id)):[]);this.welcomed=kept?.welcomed===true;}
 save(){try{this.storage?.setItem(KEY,JSON.stringify({done:[...this.done],welcomed:this.welcomed}));}catch{/* It is only a mark. */}}
 finish(id){this.done.add(id);this.save();}
 welcome(){if(this.welcomed)return;this.welcomed=true;this.save();}
}

const clamp=(v,most)=>Math.max(EDGE,Math.min(v,most-EDGE)),over=(a,b)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
/** Where a card of this size goes beside what it points at: on the side asked for if it fits, or on the first one where it does. */
export function placeCard(target,card,room,side='right'){
 const middleX=target.x+target.width/2-card.width/2,middleY=target.y+target.height/2-card.height/2;
 const spots={right:[target.x+target.width+GAP,middleY],left:[target.x-card.width-GAP,middleY],bottom:[middleX,target.y+target.height+GAP],top:[middleX,target.y-card.height-GAP]};
 const fits=([x,y],s)=>s==='right'?x+card.width<=room.width-EDGE:s==='left'?x>=EDGE:s==='bottom'?y+card.height<=room.height-EDGE:y>=EDGE;
 const good=[side,'right','left','bottom','top'].find(s=>fits(spots[s],s));if(!good)return null;
 const [x,y]=spots[good];return {x:clamp(x,room.width-card.width),y:clamp(y,room.height-card.height),side:good};
}
/** Where it covers the least of what the person needs: `clear` are those places, the first ones more important. */
export function placeAway(clear,card,room,{top=EDGE,bottom=EDGE,lefts=[EDGE]}={}){
 let best=null;const xs=[...lefts,room.width-card.width-EDGE],ys=[room.height-card.height-bottom,top];
 for(const y of ys)for(const x of xs){const box={x:clamp(x,room.width-card.width),y:clamp(y,room.height-card.height),width:card.width,height:card.height},cost=clear.reduce((sum,r,i)=>sum+over(box,r)*(clear.length-i),0);if(!best||cost<best.cost)best={x:box.x,y:box.y,cost,side:'away'};}
 return best;
}

export class GuideTour{
 /** `tools` is what a step may ask of the window; `help` opens a topic of the help. */
 constructor({document,tools,record,help=()=>{},onChange=()=>{}}){Object.assign(this,{document,tools,record,help,onChange});this.guide=null;this.at=0;}
 get open(){return !!this.guide;}
 build(){
  if(this.card)return;const make=(tag,id)=>{const e=this.document.createElement(tag);e.id=id;e.setAttribute('popover','manual');return e;};
  this.ring=make('div','guide-ring');this.ring.setAttribute('aria-hidden','true');
  this.card=make('section','guide-card');this.card.setAttribute('role','dialog');this.card.setAttribute('aria-live','polite');
  this.card.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const act=b.dataset.guide;if(b.dataset.helpPage){this.help(b.dataset.helpPage);return;}if(act==='stop')this.stop();else if(act==='next')this.go(this.at+1);else if(act==='back')this.go(this.at-1);else if(act==='solve')this.solve();else if(act==='more'){this.stop();this.help('start');}});
  // The keys of the editor would otherwise act on the circuit while the card has the focus.
  this.card.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();this.stop();}if(e.key!=='Tab')e.stopPropagation();});
 }
 start(id){
  const guide=guides.find(g=>g.id===id);if(!guide)return;this.stop();this.build();this.record.welcome();this.guide=guide;this.onChange();this.go(0);
  this.timer=setInterval(()=>this.look(),LOOK);
 }
 stop(){if(!this.guide)return;clearInterval(this.timer);clearTimeout(this.leaving);this.leaving=null;this.guide=null;this.shown='';for(const e of [this.ring,this.card]){try{e.hidePopover();}catch{}e.remove();}this.onChange();}
 step(){return this.guide?.steps[this.at];}
 go(to){
  if(!this.guide)return;clearTimeout(this.leaving);this.leaving=null;
  if(to>=this.guide.steps.length){this.record.finish(this.guide.id);this.stop();return;}
  this.at=Math.max(0,to);const step=this.step();if(this.at===this.guide.steps.length-1)this.record.finish(this.guide.id);
  try{step.begin?.(this.tools);}catch(error){console.error(error);}
  // A step that was already done when it came up waits for the person to go on.
  this.waits=!!step.when&&!this.test(step);this.shown='';this.look();
  if(!step.when)this.card.querySelector('[data-guide=next]')?.focus({preventScroll:true});
 }
 test(step){try{return !!step.when(this.tools);}catch{return false;}}
 solve(){const step=this.step();if(!step?.solve)return;try{Promise.resolve(step.solve(this.tools)).catch(error=>console.error(error)).then(()=>this.look());}catch(error){console.error(error);}}
 /** What the card says now. */
 html(done){
  const {guide,at}=this,step=this.step(),last=at===guide.steps.length-1,checks=step.checks?.(this.tools)||[],hint=step.hint?.(this.tools)||'',waiting=this.waits&&!done;
  return `<header><span>${esc(guide.title)}</span><span class="guide-count">${at+1} de ${guide.steps.length}</span><button type="button" class="guide-close" data-guide="stop" aria-label="Salir de la guía" title="Salir de la guía">${icon('close')}</button></header><h3>${this.waits&&done?icon('check'):''}${esc(step.title)}</h3><p>${rich(step.text)}</p>${step.picture?`<div class="guide-picture">${thumbnail(ledCircuit())}</div>`:''}${checks.length?`<ul>${checks.map(([text,ok])=>`<li class="${ok?'done':''}">${ok?icon('check'):'<span class="guide-open"></span>'}<span>${rich(text)}</span></li>`).join('')}</ul>`:''}${hint?`<p class="guide-hint">${icon('warning')}<span>${rich(hint)}</span></p>`:''}<footer><span class="guide-dots" aria-hidden="true">${guide.steps.map((_,i)=>`<span class="${i<at?'past':i===at?'now':''}"></span>`).join('')}</span>${at?'<button type="button" class="dialog-action" data-guide="back">Atrás</button>':''}${waiting?step.solve?'<button type="button" class="dialog-action" data-guide="solve">Hacelo por mí</button>':'<button type="button" class="dialog-action" data-guide="next">Saltear</button>':last?'<button type="button" class="dialog-action" data-guide="more">Más guías</button><button type="button" class="dialog-action primary" data-guide="next">Terminar</button>':`<button type="button" class="dialog-action primary" data-guide="next">${at?'Siguiente':'Empezar'}</button>`}</footer>`;
 }
 box(e){if(!e?.isConnected||e.checkVisibility&&!e.checkVisibility())return null;const r=e.getBoundingClientRect();return r.width&&r.height?{x:r.x,y:r.y,width:r.width,height:r.height}:null;}
 target(){const {at}=this.step();try{return this.box(typeof at==='function'?at(this.tools):at?this.document.querySelector(at):null);}catch{return null;}}
 look(){
  const step=this.step();if(!step)return;const done=!!step.when&&this.test(step);
  if(this.waits&&done&&!this.leaving)this.leaving=setTimeout(()=>this.go(this.at+1),PRAISE);
  const html=this.html(done);if(html!==this.shown){const held=this.document.activeElement?.dataset?.guide;this.card.innerHTML=html;this.card.setAttribute('aria-label','Guía: '+this.guide.title);this.shown=html;if(held&&this.card.contains(this.document.activeElement)===false&&this.waits===false)this.card.querySelector(`[data-guide="${held}"]`)?.focus({preventScroll:true});}
  // What is outside of an open dialog does not take clicks: the card goes into it.
  const open=[...this.document.querySelectorAll('dialog[open]')].at(-1),host=open||this.document.body;
  for(const e of [this.ring,this.card])if(e.parentElement!==host||!e.matches(':popover-open')){try{if(e.isConnected&&e.matches(':popover-open'))e.hidePopover();}catch{}host.append(e);e.showPopover?.();}
  this.locate();
 }
 locate(){
  const step=this.step(),find=q=>this.box(this.document.querySelector(q)),room={width:this.document.documentElement.clientWidth,height:this.document.documentElement.clientHeight},spot=this.target(),size={width:this.card.offsetWidth,height:this.card.offsetHeight},sheet=find('#schematic');
  const put=(e,s)=>{const css=`left:${Math.round(s.x)}px;top:${Math.round(s.y)}px`+(s.width?`;width:${Math.round(s.width)}px;height:${Math.round(s.height)}px`:'');if(e.dataset.place!==css){e.dataset.place=css;e.style.cssText=css;}};
  // Beside what it points at; or out of the way, when the whole drawing is needed.
  const away=()=>placeAway([spot===null||step.at?spot:null,find('#component-layer'),...(step.clear||[]).map(find)].filter(Boolean),size,room,{top:(sheet?.y||0)+EDGE,bottom:32,lefts:[EDGE,(sheet?.x||0)+16]});
  const middle=step.side==='middle'&&sheet&&{x:sheet.x+(sheet.width-size.width)/2,y:Math.max(EDGE,sheet.y+(sheet.height-size.height)/2)},place=middle||(step.side!=='away'&&spot&&placeCard(spot,size,room,step.side))||away();
  put(this.card,place);this.ring.hidden=!spot;this.ring.classList.toggle('calm',!!step.when);
  if(spot){const pad=4,left=Math.max(2,spot.x-pad),top=Math.max(2,spot.y-pad);put(this.ring,{x:left,y:top,width:Math.min(room.width-2,spot.x+spot.width+pad)-left,height:Math.min(room.height-2,spot.y+spot.height+pad)-top});}
 }
}
