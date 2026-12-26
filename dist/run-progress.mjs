// Progress of a long calculation: how far it got, how long it still needs, and a way to stop it.
import {format} from './catalog.mjs';

// The pace of a circuit changes along the capture, so only the last seconds count for the estimate.
export class ProgressEstimate{
 constructor(window=10000){this.window=window;this.points=[];}
 add(fraction,now){this.points.push({fraction,now});while(this.points.length>2&&now-this.points[1].now>=this.window)this.points.shift();}
 remaining(){
  if(this.points.length<2)return null;
  const first=this.points[0],last=this.points.at(-1),done=last.fraction-first.fraction,taken=last.now-first.now;
  return done>0&&taken>=1500?(1-last.fraction)*taken/done:null;
 }
}
export function remainingText(ms){
 if(ms===null)return '';
 const seconds=ms/1000;if(seconds<5)return 'falta muy poco';
 const rounded=Math.round(seconds/5)*5;if(rounded<60)return `faltan unos ${rounded} s`;
 const minutes=Math.floor(rounded/60),rest=rounded%60;return `faltan unos ${minutes} min${rest?` ${rest} s`:''}`;
}
export class RunProgress{
 constructor({element,onCancel,now=()=>performance.now()}){
  Object.assign(this,{element,now,estimate:null,run:null});
  element.querySelector('button').onclick=()=>onCancel();
 }
 get visible(){return this.run!==null;}
 update({id,progress,time,duration}){
  if(this.run!==id){this.run=id;this.estimate=new ProgressEstimate();}
  this.estimate.add(progress,this.now());
  this.element.hidden=false;this.element.querySelector('progress').value=progress;
  this.element.querySelector('.run-progress-text').textContent=[Math.floor(progress*100)+' %',`${format(time,'s')} de ${format(duration,'s')}`,remainingText(this.estimate.remaining())].filter(Boolean).join(' · ');
 }
 hide(){this.run=null;this.estimate=null;if(!this.element.hidden)this.element.hidden=true;}
}
