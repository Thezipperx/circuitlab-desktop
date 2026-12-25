// The laws of the engine written for one part at a time, as they read in a book. The engine has them as lists of
// numbers for all the parts at once: the tests compare it with these.
import {ratingsOf} from '../dist/ratings.mjs';
import {wrightOmega} from '../dist/semiconductors.mjs';

export function componentStress(c,r,limit=ratingsOf(c)){
 // Heat needs time and forgives a short pulse; a voltage does not.
 let stress=0,reason='',volts=0,heating=0,cause='';
 const check=(ratio,message,voltage=false)=>{if(ratio>1&&ratio<1+1e-9)ratio=1;if(ratio>stress){stress=ratio;reason=message;}if(voltage)volts=Math.max(volts,ratio);else if(ratio>heating){heating=ratio;cause=message;}};
 if(limit.maxPower)check(Math.max(0,Number.isFinite(r.dissipatedPower)?r.dissipatedPower:r.elementPower??r.power)/limit.maxPower,'Potencia excedida');
 if(limit.maxCurrent)check((Math.abs(r.elementCurrent??r.current)/limit.maxCurrent)**2,'Corriente excedida');
 if(limit.maxReverse)check((r.elementReverse??Math.max(0,-r.voltage))/limit.maxReverse,'Tensión inversa excedida',true);
 if(limit.maxVoltage)check(Math.abs(r.voltage)/limit.maxVoltage,'Tensión excedida',true);
 if(c.type==='electrolytic'&&r.voltage<-.5)check(-r.voltage/.5,'Polaridad invertida',true);
 return {stress,reason:stress>1?reason:'',volts,heating,cause:heating>1?cause:''};
}
// `energy` adds up what the part took in every internal step, also between two samples; `jump` marks a step
// that starts at an edge, where the power before it says nothing.
export function advanceThermal(c,r,prior={},dt=0,enabled=true,limit=ratingsOf(c),jump=false){
 const load=componentStress(c,r,limit),fade=dt>0?Math.exp(-dt/(limit.thermalTime||1)):1;
 const heat=enabled?load.stress+(Math.max(0,prior.heat||0)-load.stress)*fade:0;
 const failed=enabled&&(prior.failed===true||heat>=1.02);
 // `level` is where it is heading: the average of the heating so far, as its thermal response weighs it, or the
 // voltage of this instant. A resistor that takes short pulses is not in danger because one is passing now.
 const past=1-(1-(prior.past||0))*fade,warm=load.heating+((prior.warm||0)-load.heating)*fade,settled=past>1e-13?warm/past:load.heating,level=Math.max(settled,load.volts),cause=load.cause||prior.cause||'';
 const power=Number.isFinite(r.power)?r.power:0;
 return {heat,failed,energy:(prior.energy||0)+(jump||prior.power===undefined?power:(prior.power+power)/2)*dt,power,past,warm,level,cause,warning:!(level>1)?'':load.volts>=settled?load.reason||'Tensión excedida':cause||'Potencia excedida',stress:load.stress,reason:failed?(prior.reason||load.reason||'Daño térmico'):load.reason,temperature:25+heat*((limit.maxTemperature||150)-25),glow:failed?0:c.type==='led'?Math.min(1,Math.max(0,r.current)/.01):c.type==='lamp'?Math.min(1,Math.max(0,r.power)/(limit.maxPower||1)):c.type==='bulb'?r.meta?.brightness||0:0};
}

const GMIN=1e-12;
// A junction that conducts keeps a charge, `transit` times its current, and does not block until it is
// gone: that is what makes a rectifier slow. With dQ/dt = transit·(alpha·i + beta) the same closed form
// gives the current of the junction, and the terminals carry both.
export function chargedDiode(voltage,model,transit,{alpha,beta}){
 // Next to an edge the step is tiny and both terms are huge: the leakage stays out of the product.
 const grow=1+alpha*transit,held=beta*transit,rs=model.rs*grow,{saturation,nvt}=model,scale=nvt/rs,w=wrightOmega(Math.log(saturation/scale)+(voltage-model.rs*held+saturation*rs)/nvt),current=scale*w-saturation,conductance=w/(rs*(1+w));
 return {current:current*grow+held+GMIN*voltage,conductance:conductance*grow+GMIN,junction:current};
}

/** The currents that the branches, the currents and the couplings of a model take from its pins. */
export function descriptorCurrents(model,v){const currents=v.map(()=>0),at=i=>i<0?0:v[i]||0,put=(p,n,i)=>{if(p>=0)currents[p]+=i;if(n>=0)currents[n]-=i;};
 for(const b of model.branches)put(b.p,b.n,b.g*(at(b.p)-at(b.n)-b.emf));
 for(const b of model.currents)put(b.p,b.n,b.current);
 for(const b of model.couplings)put(b.p,b.n,b.g*(at(b.cp)-at(b.cn)));
 return currents;
}
