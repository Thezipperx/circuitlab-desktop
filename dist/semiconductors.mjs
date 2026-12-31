// Physical semiconductor equations, used when a simulation selects the
// "físico" device level. The ideal level keeps the piecewise-linear models.
//
// Each function returns currents together with their exact derivatives, because
// Newton's method needs the true Jacobian to converge quadratically, and because
// that same Jacobian is the small-signal model reused by AC analysis.

export const BOLTZMANN_OVER_CHARGE=8.617333262e-5; // V/K
export const thermalVoltage=(celsius=27)=>BOLTZMANN_OVER_CHARGE*(celsius+273.15);

export const GMIN=1e-12;
const REFERENCE_KELVIN=300.15,BANDGAP=1.11,XTI=3;
// SPICE temperature law. The forward drop falls about 2 mV/K because Is rises
// much faster than the thermal voltage.
export function saturationAt(saturation,celsius=27,ideality=1){const kelvin=celsius+273.15;return saturation*(kelvin/REFERENCE_KELVIN)**(XTI/ideality)*Math.exp(BANDGAP/(ideality*BOLTZMANN_OVER_CHARGE)*(1/REFERENCE_KELVIN-1/kelvin));}

/** The gain of a bipolar transistor and the channel of a MOSFET at another temperature: the first grows, and the second opens
 * sooner and conducts less. */
export const gainAt=(beta,celsius=27)=>celsius===27?beta:beta*((celsius+273.15)/REFERENCE_KELVIN)**1.5;
export const channelAt=(channel,celsius=27)=>celsius===27?channel:{...channel,threshold:channel.threshold*(1-.0022*(celsius-27)),transconductance:channel.transconductance*((celsius+273.15)/REFERENCE_KELVIN)**-1.5};
/** The breakdown of a zener: under 5 V it falls with heat, and over it, it rises about 1 mV/K for each volt. */
export const breakdownSlope=voltage=>(voltage-5)*1e-3; // V/K
export const breakdownAt=(voltage,celsius=27)=>celsius===27?voltage:voltage+breakdownSlope(voltage)*(celsius-27);

// w such that w + ln(w) = x, i.e. the Wright omega function W(e^x). Evaluating
// the Lambert solution in the log domain never overflows, however large x is.
export function wrightOmega(x){
 if(x>700||x>1)return refineOmega(x-Math.log(Math.max(x,1)),x);
 if(x<-40)return Math.exp(x);
 return refineOmega(Math.exp(x)/(1+Math.exp(x)*.5),x);
}
function refineOmega(start,x){
 let w=Math.max(start,1e-300);
 for(let i=0;i<40;i++){
  const residual=w+Math.log(w)-x,step=residual*w/(1+w);
  let next=w-step;
  if(next<=0)next=w/2;
  if(Math.abs(next-w)<=1e-14*Math.max(next,1e-300)){w=next;break;}
  w=next;
 }
 return w;
}

/** The current at which the voltage of a diode is given, and how much of it stands in its junction. The voltage is that of the
 * terminals, so the ohmic drop is taken from it. Where the resistance would take a large part of it, as in the gate of a JFET,
 * the voltage is that of a smaller current: otherwise nothing would be left for the junction, which would conduct both ways. */
export function junctionAt(forwardVoltage,rs,referenceCurrent=.01){
 const share=referenceCurrent*rs/forwardVoltage,reference=share>.25?referenceCurrent*(.25/share)**2:referenceCurrent;return {reference,junction:Math.max(.05,forwardVoltage-reference*rs)};
}

// A junction that holds more than some 30 V has a saturation current smaller than any number of the computer. Its logarithm is
// one like any other, and it is all that the law needs.
const TINY=1e-290,logOver=({saturation,log},scale)=>saturation>TINY?Math.log(saturation/scale):log-Math.log(scale);

// Shockley diode with series resistance, solved in closed form:
//   I = Is(exp((V - I Rs)/(n Vt)) - 1)
//   I + Is = (n Vt / Rs) W((Is Rs / n Vt) exp((V + Is Rs) / n Vt))
// The current is bounded by (V / Rs) at high bias, so the iteration needs no
// voltage limiting and an overshooting Newton step cannot overflow.
export function diodeParameters({forwardVoltage,referenceCurrent=.01,ideality=1.8,seriesResistance=.5,temperature=27,saturationCurrent=0,given=27}){
 const rs=Math.max(seriesResistance,1e-4),nvt=ideality*thermalVoltage(temperature),{reference,junction}=junctionAt(forwardVoltage,rs,referenceCurrent);
 // `given` is the temperature at which the voltage is known.
 const turns=junction/(ideality*thermalVoltage(given)),base=saturationCurrent>0?saturationCurrent:reference/Math.expm1(turns),saturation=given===temperature?base:saturationAt(base,temperature,ideality);
 return {saturation,nvt,rs,...(saturation>TINY?{}:{log:Math.log(reference)-turns+(given===temperature?0:Math.log(saturationAt(1,temperature,ideality)))})};
}
function junctionLaw(voltage,model,rs){
 const {saturation,nvt}=model,scale=nvt/rs,argument=logOver(model,scale)+(voltage+saturation*rs)/nvt,w=wrightOmega(argument);
 return {current:scale*w-saturation,conductance:w/(rs*(1+w))};
}
export function diodeEvaluate(voltage,model){
 const {current,conductance}=junctionLaw(voltage,model,model.rs);
 return {current:current+GMIN*voltage,conductance:conductance+GMIN};
}

// The same law for many parts at once, and that of a junction that keeps a charge: `transit` times its current.
// It does not block until the charge is gone, which is what makes a rectifier slow. With dQ/dt = transit·(alpha·i +
// beta) the same closed form gives the current of the junction, and the terminals carry both.
//
// What does not change from one voltage to the next is worked out beforehand and kept in a stretch of `laws` that
// starts at `at`; the answer goes to `out`: current, conductance and, with charge, the current of the junction.
export const LAW=12;
export function setLaw(laws,at,model){
 const {saturation,nvt,rs}=model,scale=nvt/rs;laws[at]=scale;laws[at+1]=logOver(model,scale);laws[at+2]=saturation*rs;laws[at+3]=nvt;laws[at+4]=rs;laws[at+5]=saturation;
}
export function diodeInto(out,laws,at,voltage){
 const w=wrightOmega(laws[at+1]+(voltage+laws[at+2])/laws[at+3]);
 out[0]=laws[at]*w-laws[at+5]+GMIN*voltage;out[1]=w/(laws[at+4]*(1+w))+GMIN;
}
/** The charge of a junction in a step: alpha and beta are those of the integration formula. */
export function setCharge(laws,at,transit,alpha,beta){
 // Next to an edge the step is tiny and both terms are huge: the leakage stays out of the product.
 const grow=1+alpha*transit,longer=laws[at+4]*grow,scale=laws[at+3]/longer;
 laws[at+6]=scale;laws[at+7]=laws[at+5]>TINY?Math.log(laws[at+5]/scale):laws[at+1]+Math.log(laws[at]/scale);laws[at+8]=laws[at+5]*longer;laws[at+9]=longer;laws[at+10]=grow;laws[at+11]=beta*transit;
}
export function chargedInto(out,laws,at,voltage){
 const grow=laws[at+10],held=laws[at+11],w=wrightOmega(laws[at+7]+(voltage-laws[at+4]*held+laws[at+8])/laws[at+3]),junction=laws[at+6]*w-laws[at+5];
 out[0]=junction*grow+held+GMIN*voltage;out[1]=w/(laws[at+9]*(1+w))*grow+GMIN;out[2]=junction;
}

// The core of a coil stores a flux in proportion to the current up to a point; past it, the coil is worth a
// tenth. Both work on the current that the same flux would ask without saturation.
const KNEE=.05,LEFT=.1,START=1.05;
export function saturatedCurrent(flux,limit){
 const u=(Math.abs(flux)/limit-START)/KNEE,soft=u>40?u:Math.log1p(Math.exp(u)),more=1/LEFT-1;
 return {current:Math.sign(flux)*(Math.abs(flux)+limit*more*KNEE*soft),slope:1+more/(1+Math.exp(-u))};
}
export function fluxOf(current,limit){
 let flux=Math.min(Math.abs(current),limit*START);for(let i=0;i<50;i++){const e=saturatedCurrent(flux,limit),step=(e.current-Math.abs(current))/e.slope;flux-=step;if(Math.abs(step)<1e-14*limit)break;}
 return Math.sign(current)*flux;
}

// SPICE junction voltage limiting. It keeps the exponential of a transistor
// junction from jumping far past the value where it could be represented.
export function junctionLimit(next,old,vt,critical){
 if(next>critical&&Math.abs(next-old)>2*vt){
  if(old>0){
   const argument=1+(next-old)/vt;
   return argument>0?old+vt*Math.log(argument):critical;
  }
  return vt*Math.log(next/vt);
 }
 return next;
}
export const criticalVoltage=(saturation,vt)=>vt*Math.log(vt/(Math.SQRT2*saturation));

const safeExp=x=>x>80?Math.exp(80)*(1+x-80):Math.exp(x);

// Ebers-Moll transport model with the Early effect. Voltages are expressed for
// an NPN (a PNP is evaluated with both junction voltages negated).
export function bjtEvaluate(vbe,vbc,{saturation=1e-14,betaForward=100,betaReverse=1,early=100,vt=thermalVoltage()}){
 const ef=safeExp(vbe/vt),er=safeExp(vbc/vt);
 const forward=saturation*(ef-1),reverse=saturation*(er-1);
 const gf=saturation*ef/vt+GMIN,gr=saturation*er/vt+GMIN;
 const transport=forward-reverse;
 // Early factor uses VCE = VBE - VBC and is clamped so that saturation stays
 // smooth instead of reversing the sign of the collector current.
 const vce=vbe-vbc,base=1+vce/early,factor=base>.1?base:.1,slope=base>.1?1/early:0;
 const collector=transport*factor-reverse/betaReverse+GMIN*vce;
 const baseCurrent=forward/betaForward+reverse/betaReverse;
 return {
  collector,base:baseCurrent,forward,reverse,gForward:gf,gReverse:gr,
  dCollectorVbe:gf*factor+transport*slope+GMIN,
  dCollectorVbc:-gr*factor-transport*slope-gr/betaReverse-GMIN,
  dBaseVbe:gf/betaForward,
  dBaseVbc:gr/betaReverse,
 };
}

// Shichman-Hodges (SPICE level 1). A MOSFET is symmetric, so a negative VDS is
// evaluated with the terminals swapped. Voltages are expressed for an N channel.
export function mosEvaluate(vgs,vds,{threshold=2,transconductance=.1,lambda=.01}){
 const reversed=vds<0,effectiveVds=reversed?-vds:vds,effectiveVgs=reversed?vgs-vds:vgs,overdrive=effectiveVgs-threshold;
 let current=0,gm=0,gds=0;
 if(overdrive>0){
  const channel=1+lambda*effectiveVds;
  if(effectiveVds<overdrive){
   const shape=overdrive*effectiveVds-effectiveVds*effectiveVds/2;
   current=transconductance*shape*channel;
   gm=transconductance*effectiveVds*channel;
   gds=transconductance*((overdrive-effectiveVds)*channel+shape*lambda);
  }else{
   const shape=overdrive*overdrive/2;
   current=transconductance*shape*channel;
   gm=transconductance*overdrive*channel;
   gds=transconductance*shape*lambda;
  }
 }
 current+=GMIN*effectiveVds;gds+=GMIN;
 if(!reversed)return {current,dVgs:gm,dVds:gds,region:overdrive<=0?'corte':effectiveVds<overdrive?'triodo':'saturación'};
 // Id(vgs,vds) = -I(vgs-vds,-vds), so the chain rule swaps these derivatives.
 return {current:-current,dVgs:-gm,dVds:gm+gds,region:overdrive<=0?'corte':effectiveVds<overdrive?'triodo':'saturación'};
}

/** The junction of a diode forwards, at a temperature: the three numbers that it has, or those of its voltage at 10 mA. `rs` is its
 * resistance when it does not say another. A zener without numbers of its own has the junction of any silicon diode. */
export const forwardLaw=(c,rs=.5,temperature=27)=>diodeParameters({forwardVoltage:c.type==='zener'?.7:c.value,seriesResistance:rs,temperature,...(diodeFamilies[c.type]||diodeFamilies.generic),...(c.saturationCurrent>0?{saturationCurrent:c.saturationCurrent,ideality:c.ideality||1.8,seriesResistance:c.seriesResistance||rs}:{})});
/** That of a zener backwards: its voltage is known at each temperature. */
export const reverseLaw=(c,rs=.5,temperature=27)=>diodeParameters({forwardVoltage:breakdownAt(c.value,temperature),seriesResistance:rs,temperature,given:temperature,...diodeFamilies.zener});

/** The numbers of a bipolar transistor and of a MOSFET at a temperature. */
export const bipolarLaw=(c,temperature=27)=>({betaForward:gainAt(c.value,temperature),saturation:saturationAt(c.saturationCurrent??1e-14,temperature),betaReverse:c.reverseBeta??1,early:c.earlyVoltage??100,vt:thermalVoltage(temperature)});
export const channelLaw=(c,temperature=27)=>channelAt({threshold:Math.abs(c.value),transconductance:c.transconductance??.1,lambda:c.lambda??.01},temperature);
/** The diode that every MOSFET has inside, from its source to its drain: with the channel closed, it is what lets a current go
 * backwards. Without numbers of its own it is the one that SPICE gives to any MOSFET: 0.71 V at 10 mA, and some 0.9 V at 10 A. */
export const BODY={saturation:1e-14,ideality:1,resistance:1e-3,drop:.7};
export const hasBody=c=>c.bodyDiode!==1;
export const bodyLaw=(c,temperature=27)=>diodeParameters({forwardVoltage:BODY.drop,saturationCurrent:c.bodySaturation>0?c.bodySaturation:BODY.saturation,ideality:c.bodyIdeality>0?c.bodyIdeality:BODY.ideality,seriesResistance:c.bodyResistance>0?c.bodyResistance:BODY.resistance,temperature});

// Reference point of each diode family. The catalog value stays the forward
// voltage at this current, so existing parameters keep their meaning.
export const diodeFamilies={
 diode:{referenceCurrent:.01,ideality:1.8},
 schottky:{referenceCurrent:.01,ideality:1.05},
 led:{referenceCurrent:.01,ideality:2},
 zener:{referenceCurrent:.01,ideality:1.8},
 generic:{referenceCurrent:.01,ideality:1.6},
};
