// The front panel of the oscilloscope, at the right of its screen: the knobs that a real one has. Each one turns
// with the wheel over it, dragging it up or down, or with the arrows, and goes back to where it starts with a double click.
import {icon} from './icons.mjs';
const parts=[
 ['volts','V/div','Escala vertical'],['height','Posición','Posición vertical'],['level','Nivel','Nivel de disparo'],
 ['time','s/div','Escala de tiempo'],['delay','Posición','Posición horizontal'],
];
const PULL=9,R=14,C=18,point=(angle,r)=>`${(C+r*Math.sin(angle)).toFixed(1)} ${(C-r*Math.cos(angle)).toFixed(1)}`,angleOf=turn=>turn*135*Math.PI/180;
const face=`<svg viewBox="0 0 36 36" aria-hidden="true"><path class="knob-marks" d="${Array.from({length:11},(_,i)=>{const a=angleOf(i/5-1);return `M${point(a,15.5)}L${point(a,17.5)}`;}).join('')}"/><circle cx="${C}" cy="${C}" r="${R-1.5}"/><path class="knob-hand" d=""/></svg>`;
export class ScopeKnobs{
 constructor({body,view=globalThis.document}){
  this.element=Object.assign(view.createElement('div'),{className:'scope-knobs'});this.element.setAttribute('role','group');this.element.setAttribute('aria-label','Perillas del osciloscopio');
  const knob=([id,label,name])=>`<div class="scope-dial" data-knob="${id}" role="slider" tabindex="0" aria-label="${name}" aria-valuemin="-100" aria-valuemax="100">${face}<span>${label}</span><b></b></div>`;
  this.element.innerHTML=`<section class="knobs-vertical"><h4>Vertical <em></em></h4>${parts.slice(0,2).map(knob).join('')}</section><section class="knobs-trigger"><h4>Disparo</h4>${knob(parts[2])}</section><section class="knobs-horizontal"><h4>Horizontal</h4>${parts.slice(3).map(knob).join('')}</section><section class="knobs-run"><button type="button" data-run="run"></button><button type="button" data-run="single">Única</button><button type="button" data-run="auto">Autoset</button></section>`;
  body.append(this.element);this.dials=new Map([...this.element.querySelectorAll('[data-knob]')].map(e=>[e.dataset.knob,e]));
  this.element.querySelector('.knobs-run').addEventListener('click',e=>{const b=e.target.closest('button');if(b)this.onRun?.(b.dataset.run);});
  for(const [id,e] of this.dials)this.bind(id,e);
 }
 bind(id,e){
  let from=null,turned=0,rest=0;const turn=steps=>{if(steps)this.onTurn?.(id,steps);};
  e.addEventListener('pointerdown',ev=>{if(ev.button!==0||e.getAttribute('aria-disabled')==='true')return;from=ev.clientY-ev.clientX;turned=0;e.setPointerCapture(ev.pointerId);e.focus({preventScroll:true});ev.preventDefault();});
  e.addEventListener('pointermove',ev=>{if(from===null)return;const now=Math.trunc((from-(ev.clientY-ev.clientX))/PULL);turn(now-turned);turned=now;});
  for(const type of ['pointerup','pointercancel'])e.addEventListener(type,()=>{from=null;});
  e.addEventListener('dblclick',()=>this.onPress?.(id));
  // A touchpad sends many small turns; a notch of a wheel is one step.
  e.addEventListener('wheel',ev=>{ev.preventDefault();const raw=-(ev.deltaY||ev.deltaX)*(ev.deltaMode===1?33:ev.deltaMode===2?100:1);if(Math.sign(raw)!==Math.sign(rest))rest=0;rest+=raw;if(Math.abs(rest)<50)return;turn(Math.sign(rest));rest=0;},{passive:false});
  e.addEventListener('keydown',ev=>{const steps={ArrowUp:1,ArrowRight:1,ArrowDown:-1,ArrowLeft:-1,PageUp:5,PageDown:-5}[ev.key];if(!steps&&ev.key!=='Enter')return;ev.preventDefault();ev.stopPropagation();if(steps)turn(steps);else this.onPress?.(id);});
 }
 update(dials,{running=false,waiting=false}={}){
  const {element}=this;element.classList.toggle('large',(element.parentElement?.clientHeight||0)>=290);element.querySelector('h4 em').textContent=dials.name;element.style.setProperty('--trace',dials.color||'');
  for(const [id,e] of this.dials){
   const d=dials[id],angle=angleOf(d.turn);e.setAttribute('aria-disabled',String(!d.on));e.setAttribute('aria-valuenow',String(Math.round(d.turn*100)));e.setAttribute('aria-valuetext',d.auto?'Auto, '+d.text:d.text);
   e.querySelector('.knob-hand').setAttribute('d',`M${point(angle,4)}L${point(angle,11)}`);const value=e.querySelector('b');if(value.textContent!==d.text)value.textContent=d.text;e.classList.toggle('automatic',!!d.auto);if(d.color)e.style.setProperty('--trace',d.color);
   const hint=!d.on?id==='level'?'Elegí un flanco en Disparo para usarla':'En pausa recorre la captura; con disparo, lo corre en la pantalla':`${e.getAttribute('aria-label')}: ${d.auto?'Auto · ':''}${d.text}. Rueda o arrastrar para girarla; doble clic: ${{volts:'automática',time:'automática',level:'a la mitad de la onda'}[id]||'al inicio'}.`;if(e.title!==hint)e.title=hint;
  }
  const [run,single]=element.querySelectorAll('.knobs-run button'),said=running?'Pausa':'Marcha';if(run.dataset.said!==said){run.dataset.said=said;run.innerHTML=icon(running?'pause':'play')+`<span>${said}</span>`;}run.classList.toggle('on',running);single.setAttribute('aria-pressed',String(waiting));
 }
}
