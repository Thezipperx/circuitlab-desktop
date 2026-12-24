import {Device} from './device-core.mjs';
import {modelDefaults} from './model-definitions.mjs';
const types=new Set(['jfet','scr','triac','bridge','optocoupler','555','regulator']);
const outputCurrent=(d,p,n,target,supply,resistance)=>{
 const g=1/resistance,current=d.branch(p,n,g,target);
 if(supply!==null&&current<0){d.coupled(supply,n,p,n,-g);d.current(supply,n,g*target);}
 return current;
};
export function buildAnalog(component,context){
 if(!types.has(component.type))return null;
 const c={...modelDefaults(component.type),...component},d=new Device(c,context),{prior,dc}=d;
 switch(c.type){
 case 'jfet':{
  const forward=d.diff(0,2)>=0,p=forward?0:2,n=forward?2:0,vds=d.diff(p,n),vgs=d.diff(1,n),a=Math.max(0,vgs-c.value),beta=2*c.idss/(c.value*c.value),linear=vds<a;
  const current=(a>0?linear?beta*(a*vds-vds*vds/2):beta*a*a/2:0)+1e-10*vds,gd=(a>0&&linear?beta*(a-vds):0)+1e-10,gm=a>0?beta*(linear?vds:a):0;
  d.branch(p,n,gd);d.coupled(p,n,1,n,gm);d.current(p,n,current-gd*vds-gm*vgs);d.diode(1,2,.7,100);
  d.voltage={p:0,n:2};d.meta={region:a===0?'cutoff':linear?'ohmic':'saturation',drainCurrent:forward?current:-current};break;
 }
 case 'scr':case 'triac':{
  const triac=c.type==='triac',vak=d.diff(0,1),gate=d.diode(2,1,.7,c.gateResistance)-(triac?d.diode(1,2,.7,c.gateResistance):0),trigger=triac?Math.abs(gate)>=c.value:gate>=c.value;
  const forward=triac?Math.abs(vak)>.7:vak>.7,held=prior.on===true&&Math.abs(prior.mainCurrent||0)>=c.holdingCurrent,on=forward&&(trigger||held),polarity=triac&&vak<0?-1:1;
  const mainCurrent=d.branch(0,1,on?1/c.onResistance:1e-10,on?polarity*.7:0),latched=on&&Math.abs(mainCurrent)>=c.holdingCurrent;
  d.next={on:latched,mainCurrent};d.meta={active:on,latched,gateCurrent:gate,mainCurrent};break;
 }
 case 'bridge':{
  for(const [p,n]of [[0,1],[2,1],[3,0],[3,2]])d.diode(p,n,c.value,c.onResistance);
  d.voltage={p:1,n:3};d.meta={outputVoltage:d.diff(1,3),inputVoltage:d.diff(0,2)};break;
 }
 case 'optocoupler':{
  const ledCurrent=d.diode(0,1,c.forwardVoltage,c.seriesResistance),conducting=d.physical?ledCurrent>1e-6:d.diff(0,1)>c.forwardVoltage,ratio=c.value/100,target=conducting?Math.max(0,ledCurrent)*ratio:0,vce=d.diff(2,3),limited=target>Math.max(0,vce)*2;
  d.branch(2,3,1e-10);
  if(limited)d.branch(2,3,2);
  else if(target>0&&d.physical)d.current(2,3,target);
  else if(target>0){const gain=ratio/c.seriesResistance;d.coupled(2,3,0,1,gain);d.current(2,3,-gain*c.forwardVoltage);}
  d.voltage={p:2,n:3};d.currentPin=2;d.meta={active:conducting,ledCurrent,collectorCurrent:Math.min(target,Math.max(0,vce)*2),saturated:limited};break;
 }
 case 'regulator':{
  const supply=d.diff(0,2),target=Math.min(c.value,Math.max(0,supply-c.dropout)),g=1/c.outputResistance;
  if(target>0&&target<c.value){d.branch(1,2,g,-c.dropout);d.coupled(1,2,0,2,-g);if(d.diff(1,2)<target){d.branch(0,2,g,c.dropout);d.coupled(0,2,1,2,-g);}}
  else outputCurrent(d,1,2,target,0,c.outputResistance);
  d.consume(0,2,c.quiescentCurrent);d.voltage={p:1,n:2};d.currentPin=1;d.meta={regulated:supply>=c.value+c.dropout,outputVoltage:d.diff(1,2),inputVoltage:supply};break;
 }
 case '555':{
  const supply=d.diff(4,0),control=d.diff(7,0),resetVoltage=d.diff(3,0),acceptedSupply=!dc&&Number.isFinite(prior.supply)?prior.supply:supply,acceptedReset=!dc&&Number.isFinite(prior.resetVoltage)?prior.resetVoltage:resetVoltage,powered=acceptedSupply>.5,reset=acceptedReset<.7;
  d.resistor(4,7,10000);d.resistor(7,0,20000);for(const p of [1,3,6])d.input(p,0);
  // Compare accepted capacitor/input voltages in transient mode. This prevents
  // one implicit step from repeatedly switching its own discharge transistor.
  const trigger=!dc&&Number.isFinite(prior.trigger)?prior.trigger:d.diff(1,0),threshold=!dc&&Number.isFinite(prior.threshold)?prior.threshold:d.diff(6,0),level=!dc&&Number.isFinite(prior.control)?prior.control:control;
  // The first instant has no accepted voltages to compare: the output waits low for one step.
  let high=prior.high===true;if(!powered||reset||!dc&&!Number.isFinite(prior.threshold))high=false;else if(threshold>level)high=false;else if(trigger<level/2)high=true;
  if(high){const g=1/c.outputResistance;d.branch(2,0,g);d.coupled(2,0,4,0,-g);if(d.diff(2,0)<supply){d.branch(4,0,g);d.coupled(4,0,2,0,-g);}}
  else d.resistor(2,0,c.outputResistance);
  d.resistor(5,0,high?1e10:.5);d.consume(4,0,.005,powered);
  // How long the timing capacitor needs to reach the threshold that it is heading for.
  const goal=high?control-d.diff(6,0):control/2-d.diff(1,0),speed=dc||!Number.isFinite(prior.threshold)?0:(high?d.diff(6,0)-prior.threshold:d.diff(1,0)-prior.trigger)/d.dt;
  d.next={high,trigger:d.diff(1,0),threshold:d.diff(6,0),control,supply,resetVoltage,wait:powered&&goal*speed>0?goal/speed:null,turning:powered&&!dc&&(high?goal<0:goal>0)};d.voltage={p:2,n:0};d.currentPin=2;d.meta={active:high,powered,reset,lowerThreshold:control/2,upperThreshold:control,discharging:!high};break;
 }
 }
 return d.describe();
}
