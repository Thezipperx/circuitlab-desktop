// What broke in the simulated circuit, over the schematic, with the way to repair it and run it again.

/** The damaged parts: those of the last result or, while there is none, those that a paused run still keeps. */
export function damagedParts(project,result,state){
 const effectOf=id=>result?(Object.hasOwn(result.readings,id)?result.readings[id]?.effect:null):state?.damage?.[id];
 return project.components.flatMap(c=>{const effect=effectOf(c.id);return effect?.failed?[{ref:c.ref,reason:effect.reason||'Daño térmico'}]:[];});
}
export function damageText(parts){
 const refs=parts.map(p=>p.ref),reasons=[...new Set(parts.map(p=>p.reason))];
 if(parts.length===1)return {title:`${refs[0]} se dañó`,detail:reasons[0]};
 const named=refs.length>4?refs.slice(0,3):refs.slice(0,-1),last=refs.length>4?`${refs.length-3} piezas más`:refs.at(-1);
 return {title:`${named.join(', ')} y ${last} se dañaron`,detail:reasons.join(' · ')};
}
export class DamageNotice{
 constructor({element,onRepair,parts}){
  Object.assign(this,{element,parts,shown:''});
  element.querySelector('button').onclick=()=>onRepair();
 }
 // A live run draws many times per second: the notice only changes when the damage does.
 refresh(){
  const parts=this.parts(),{title,detail}=parts.length?damageText(parts):{title:'',detail:''},key=title+'|'+detail;
  if(key===this.shown)return;this.shown=key;
  if(parts.length){this.element.querySelector('b').textContent=title;this.element.querySelector('.damage-reason').textContent=detail;}
  this.element.hidden=!parts.length;
 }
}
