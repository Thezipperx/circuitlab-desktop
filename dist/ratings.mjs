// Generic educational ratings. They are editable and are not device datasheets.
const resistors=['resistor','ldr','thermistor','pot'];
export function ratingDefaults(type){
 const common={thermalTime:1,maxTemperature:150};
 if(resistors.includes(type))return {...common,maxPower:.25};
 if(type==='led')return {...common,maxCurrent:.02,maxReverse:5,maxPower:.06,thermalTime:.5,color:'#ff5252'};
 if(type==='rgbstrip')return {...common,maxCurrent:.24,maxPower:2.88,maxVoltage:14.4,thermalTime:.5};
 if(type==='ws2811')return {...common,maxCurrent:.678,maxPower:8.136,maxVoltage:13.2,thermalTime:.5};
 if(type==='ws2812')return {...common,maxCurrent:.4392,maxPower:2.196,maxVoltage:5.3,thermalTime:.5};
 if(type==='wscontroller')return {...common,maxPower:.25,maxCurrent:.05,maxVoltage:5.3};
 if(['diode','schottky','zener'].includes(type))return {...common,maxCurrent:1,maxReverse:type==='zener'?100:50,maxPower:1,onResistance:.5};
 if(['npn','pnp','nmos','pmos'].includes(type))return {...common,maxPower:.625,maxCurrent:.2,maxVoltage:40};
 if(['capacitor','electrolytic'].includes(type))return {...common,maxVoltage:25};
 if(type==='inductor')return {...common,maxCurrent:1};
 if(type==='fuse')return {...common,maxCurrent:1,thermalTime:.05};
 if(type==='lamp')return {...common,maxPower:1};
 if(['switch','button','ammeter'].includes(type))return {...common,maxCurrent:1};
 if(['motorac','motor3ac'].includes(type))return {...common,maxPower:2500,maxCurrent:30,maxVoltage:650};
 if(type==='contactor')return {...common,maxPower:12,maxCurrent:.3,maxVoltage:30};
 if(type==='solenoid')return {...common,maxPower:30,maxCurrent:2,maxVoltage:30};
 if(type==='actuator')return {...common,maxPower:30,maxCurrent:3,maxVoltage:24};
 if(type==='limitswitch')return {...common,maxPower:2,maxCurrent:5,maxVoltage:250};
 if(['hc00','hc86','hc02','hc04','hc08','hc32','hc132','cd4050','cd4077'].includes(type))return {...common,maxPower:.5,maxCurrent:.05,maxVoltage:6};
 if(['cd4051','cd4066'].includes(type))return {...common,maxPower:.2,maxCurrent:.01,maxVoltage:20};
 if(type==='hallswitch')return {...common,maxPower:.2,maxCurrent:.02,maxVoltage:24};
 if(type==='relay')return {...common,maxPower:2,maxCurrent:.1,maxVoltage:30};
 if(type==='transformer')return {...common,maxPower:10,maxCurrent:2,maxVoltage:250};
 if(type==='motor')return {...common,maxPower:30,maxCurrent:3,maxVoltage:24};
 if(type==='speaker')return {...common,maxPower:2,maxCurrent:1};
 if(type==='buzzer')return {...common,maxPower:.5,maxCurrent:.1,maxVoltage:12};
 if(type==='servo')return {...common,maxPower:5,maxCurrent:1,maxVoltage:7};
 if(['connector','dip'].includes(type))return {...common,maxCurrent:1,maxPower:1};
 if(['jfet','pjfet','scr','triac'].includes(type)){const small=type.endsWith('jfet');return {...common,maxPower:small?.625:5,maxCurrent:small?.1:5,maxVoltage:100};}
 if(['rgbled','segdisplay'].includes(type))return {...common,maxCurrent:.03,maxReverse:5,thermalTime:.5};
 if(type==='dualdiode')return {...common,maxCurrent:.3,maxReverse:75};
 if(type==='resnet')return {...common,maxPower:.125};
 if(type==='dpdt')return {...common,maxCurrent:3};
 if(['npnbias','pnpbias'].includes(type))return {...common,maxPower:.25,maxCurrent:.1,maxVoltage:50};
 if(type==='nmosdep')return {...common,maxPower:1,maxCurrent:.5,maxVoltage:400};
 if(['triode','pentode','tubediode'].includes(type))return {...common,maxPower:type==='pentode'?25:3,maxCurrent:.25,maxVoltage:600,thermalTime:10,maxTemperature:250};
 if(['relay2','relaylatch'].includes(type))return {...common,maxPower:2,maxCurrent:.2,maxVoltage:30};
 if(['ssr','optotriac'].includes(type))return {...common,maxPower:1,maxCurrent:type==='ssr'?1:.1,maxVoltage:600};
 if(type==='transformer2')return {...common,maxPower:10,maxCurrent:3,maxVoltage:400};
 if(type==='inampsupply')return {...common,maxPower:.6,maxCurrent:.06};
 if(type==='audioamp')return {...common,maxPower:1.2,maxCurrent:1};
 if(['buckreg','boostreg'].includes(type))return {...common,maxPower:3,maxVoltage:60};
 if(type==='opampsupply')return {...common,maxPower:.6,maxCurrent:.06,maxVoltage:36};
 if(type==='ferrite')return {...common,maxCurrent:2};
 if(type==='bulb')return {...common,maxPower:10};
 if(type==='bridge')return {...common,maxPower:5,maxCurrent:2,maxVoltage:100};
 if(type==='optocoupler')return {...common,maxPower:.5,maxCurrent:.05,maxVoltage:50};
 if(['regulator','regulatorneg'].includes(type))return {...common,maxPower:1,maxCurrent:1,maxVoltage:30};
 if(type==='display')return {...common,maxPower:.6,maxCurrent:.02,maxReverse:5};
 if(['555','dff','counter','mux','seven','adc','dac'].includes(type))return {...common,maxPower:1,maxCurrent:.2,maxVoltage:15};
 return {};
}
export const ratingsOf=c=>({...ratingDefaults(c.type),...(c.type==='ws2811'?{maxCurrent:.0565*((c.ledCount??36)/3),maxPower:.678*((c.ledCount??36)/3)}:c.type==='rgbstrip'?{maxCurrent:.02*(c.ledCount??12),maxPower:.24*(c.ledCount??12)}:c.type==='ws2812'?{maxCurrent:.0366*(c.ledCount??12),maxPower:.183*(c.ledCount??12)}:c.type==='bulb'?{maxPower:2*(c.nominalPower??5)}:{}),...c.ratings});
export const ratingLabels={maxPower:'Potencia nominal (W)',maxCurrent:'Corriente máxima (A)',maxReverse:'Tensión inversa máxima (V)',maxVoltage:'Tensión máxima (V)',thermalTime:'Respuesta térmica (s)',maxTemperature:'Temperatura límite (°C)',onResistance:'Resistencia en conducción (Ω)',color:'Color del LED'};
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

/** The same law for all the parts of a circuit at once, as lists of numbers: every internal step goes through
 * it, and nearly none of them is looked at. `effect` gives what `advanceThermal` would give for one part. */
const LASTING=['heat','failed','energy','power','measured','past','warm','cause','reason'];
export class Wear{
 constructor(components,limits,enabled){
  const n=components.length,list=pick=>Float64Array.from(components,(c,i)=>pick(limits[i],c)||0);this.enabled=enabled;
  this.maxPower=list(q=>q.maxPower);this.maxCurrent=list(q=>q.maxCurrent);this.maxReverse=list(q=>q.maxReverse);this.maxVoltage=list(q=>q.maxVoltage);
  this.top=list(q=>q.maxTemperature||150);this.polar=Uint8Array.from(components,c=>c.type==='electrolytic');this.shines=components.map(c=>['led','lamp','bulb'].includes(c.type)?c.type:'');this.lit=new Float64Array(n);
  const times=limits.map(q=>q.thermalTime||1);this.times=[...new Set(times)];this.fades=new Float64Array(this.times.length).fill(1);this.group=Uint16Array.from(times,t=>this.times.indexOf(t));
  for(const name of ['heat','energy','power','past','warm','stress','volts','heating'])this[name]=new Float64Array(n);
  this.failed=new Uint8Array(n);this.measured=new Uint8Array(n);this.cause=Array(n).fill('');this.reason=Array(n).fill('');this.now=Array(n).fill('');
  this.dt=0;this.jump=false;
 }
 load(i,prior){this.heat[i]=prior.heat||0;this.failed[i]=prior.failed===true?1:0;this.energy[i]=prior.energy||0;this.measured[i]=prior.power===undefined?0:1;this.power[i]=prior.power||0;this.past[i]=prior.past||0;this.warm[i]=prior.warm||0;this.cause[i]=prior.cause||'';this.reason[i]=prior.reason||'';}
 copy(into=Object.fromEntries(LASTING.map(name=>[name,this[name].slice()]))){for(const name of LASTING){const from=this[name],to=into[name];if(Array.isArray(from))for(let i=0;i<from.length;i++)to[i]=from[i];else to.set(from);}return into;}
 restore(from){for(const name of LASTING){const to=this[name];if(Array.isArray(to))for(let i=0;i<to.length;i++)to[i]=from[name][i];else to.set(from[name]);}}
 begin(dt,jump){if(dt!==this.dt)for(let k=0;k<this.fades.length;k++)this.fades[k]=dt>0?Math.exp(-dt/this.times[k]):1;this.dt=dt;this.jump=jump;}
 /** `worked`, `carried` and `reverse` are the power, the current and the reverse voltage that the ratings speak of. */
 advance(i,voltage,current,power,worked,carried,reverse){
  let stress=0,reason='',volts=0,heating=0,cause='';
  let limit=this.maxPower[i];
  if(limit!==0){let ratio=(worked>0?worked:0)/limit;if(ratio>1&&ratio<1+1e-9)ratio=1;if(ratio>0){stress=heating=ratio;reason=cause='Potencia excedida';}}
  limit=this.maxCurrent[i];
  if(limit!==0){let ratio=Math.abs(carried)/limit;ratio*=ratio;if(ratio>1&&ratio<1+1e-9)ratio=1;if(ratio>stress){stress=ratio;reason='Corriente excedida';}if(ratio>heating){heating=ratio;cause='Corriente excedida';}}
  limit=this.maxReverse[i];
  if(limit!==0){let ratio=reverse/limit;if(ratio>1&&ratio<1+1e-9)ratio=1;if(ratio>stress){stress=ratio;reason='Tensión inversa excedida';}if(ratio>volts)volts=ratio;}
  limit=this.maxVoltage[i];
  if(limit!==0){let ratio=Math.abs(voltage)/limit;if(ratio>1&&ratio<1+1e-9)ratio=1;if(ratio>stress){stress=ratio;reason='Tensión excedida';}if(ratio>volts)volts=ratio;}
  if(this.polar[i]!==0&&voltage<-.5){let ratio=-voltage/.5;if(ratio>1&&ratio<1+1e-9)ratio=1;if(ratio>stress){stress=ratio;reason='Polaridad invertida';}if(ratio>volts)volts=ratio;}
  if(!(stress>1))reason='';
  const fade=this.fades[this.group[i]],before=this.heat[i],heat=this.enabled?stress+((before>0?before:0)-stress)*fade:0,past=1-(1-this.past[i])*fade;
  if(!Number.isFinite(power))power=0;
  this.energy[i]+=(this.jump||this.measured[i]===0?power:(this.power[i]+power)/2)*this.dt;this.power[i]=power;this.measured[i]=1;
  this.heat[i]=heat;this.past[i]=past;this.warm[i]=heating+(this.warm[i]-heating)*fade;this.stress[i]=stress;this.volts[i]=volts;this.heating[i]=heating;this.lit[i]=current;
  if(heating>1&&this.cause[i]!==cause)this.cause[i]=cause;
  if(this.now[i]!==reason)this.now[i]=reason;
  if(this.enabled&&(this.failed[i]!==0||heat>=1.02)){this.failed[i]=1;if(this.reason[i]==='')this.reason[i]=reason||'Daño térmico';}
  else{this.failed[i]=0;if(this.reason[i]!==reason)this.reason[i]=reason;}
 }
 effect(i,brightness=0){
  const heating=this.heating[i],volts=this.volts[i],past=this.past[i],settled=past>1e-13?this.warm[i]/past:heating,level=Math.max(settled,volts),failed=this.failed[i]===1,shines=this.shines[i];
  return {heat:this.heat[i],failed,energy:this.energy[i],power:this.power[i],past,warm:this.warm[i],level,cause:this.cause[i],warning:!(level>1)?'':volts>=settled?this.now[i]||'Tensión excedida':this.cause[i]||'Potencia excedida',stress:this.stress[i],reason:this.reason[i],temperature:25+this.heat[i]*(this.top[i]-25),
   glow:failed||shines===''?0:shines==='led'?Math.min(1,Math.max(0,this.lit[i])/.01):shines==='lamp'?Math.min(1,Math.max(0,this.power[i])/(this.maxPower[i]||1)):brightness};
 }
}
