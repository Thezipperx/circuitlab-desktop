import {answer,complete} from './device-core.mjs';
import {modelDefaults} from './model-definitions.mjs';
import {buildIndustrial} from './industrial-devices.mjs';
const types=new Set(['relay','transformer','motor','ohmmeter','crystal','speaker','buzzer','servo','connector','dip']);
export function buildElectromechanical(component,context){
 if(!types.has(component.type))return buildIndustrial(component,context);
 const c=complete(component,modelDefaults),d=answer(c,context),{prior,dc}=d,dt=['ohmmeter','buzzer','connector','dip'].includes(c.type)?0:Math.max(1e-15,d.dt||1e-6);let steady=0;
 switch(c.type){
 case 'relay':{const g=1/(c.windingResistance+(dc?0:c.inductance/dt)),emf=dc?0:-c.inductance/dt*(prior.coilCurrent||0),i=d.branch(0,1,g,emf);
  // Contact decisions use accepted coil current in transient mode. In a
  // self-interrupting NC circuit, switching against Newton's own candidate
  // would repeatedly energize/de-energize the coil within the same sample.
  const drive=Math.abs(dc?i:prior.coilCurrent||0)*c.windingResistance,captured=prior.closed?drive>c.value*c.dropout:drive>=c.value*c.pickup;d.resistor(2,3,captured?1e10:c.contactResistance);d.resistor(2,4,captured?c.contactResistance:1e10);if(!dc)steady=1;d.next={closed:captured,coilCurrent:i};d.meta={closed:captured,coilCurrent:i,dissipatedPower:c.windingResistance*i*i+d.diff(2,captured?4:3)**2/c.contactResistance};break;}
 case 'transformer':{const lp=c.primaryInductance,ls=lp/c.value**2,m=c.coupling*Math.sqrt(lp*ls),a=c.windingResistance+(dc?0:lp/dt),b=dc?0:m/dt,z=c.windingResistance+(dc?0:ls/dt),det=a*z-b*b,gp=z/det,gs=a/det,gm=-b/det;const ep=dc?0:(lp*(prior.primaryCurrent||0)+m*(prior.secondaryCurrent||0))/dt,es=dc?0:(m*(prior.primaryCurrent||0)+ls*(prior.secondaryCurrent||0))/dt;d.branch(0,1,gp);d.branch(2,3,gs);d.coupled(0,1,2,3,gm);d.coupled(2,3,0,1,gm);d.current(0,1,gp*ep+gm*es);d.current(2,3,gm*ep+gs*es);d.input(1,-1,1e12);d.input(3,-1,1e12);steady=1;const ip=gp*(d.diff(0,1)+ep)+gm*(d.diff(2,3)+es),is=gm*(d.diff(0,1)+ep)+gs*(d.diff(2,3)+es);d.next={primaryCurrent:ip,secondaryCurrent:is};d.voltage={p:2,n:3};d.meta={primaryCurrent:ip,secondaryCurrent:is,ratio:c.value,primaryVoltage:d.diff(0,1),secondaryVoltage:d.diff(2,3),dissipatedPower:c.windingResistance*(ip*ip+is*is)};break;}
 case 'motor':{const oldOmega=dc?0:prior.omega||0,direction=Math.sign(oldOmega||d.diff(0,1)),den=c.friction+(dc?0:c.inertia/dt),drive=(dc?0:c.inertia/dt*oldOmega)-c.loadTorque*direction,base=c.windingResistance+(dc?0:c.inductance/dt),memory=dc?0:-c.inductance/dt*(prior.current||0),re=base+c.backEmf*c.backEmf/den,emf=c.backEmf*drive/den+memory;
  let i=(d.diff(0,1)-emf)/re,omega=(drive+c.backEmf*i)/den;const stalled=oldOmega===0&&direction*omega<0||oldOmega*omega<0;if(stalled){omega=0;i=d.branch(0,1,1/base,memory);}else d.branch(0,1,1/re,emf);
  const rotationAngle=dc?(prior.rotationAngle||0):((prior.rotationAngle||0)+omega*dt)%(2*Math.PI);d.next={current:i,omega,rotationAngle};d.meta={rotationAngle,rpm:omega*60/(2*Math.PI),torque:c.backEmf*i,backEmf:c.backEmf*omega,stalled,mechanicalPower:c.backEmf*i*omega,dissipatedPower:c.windingResistance*i*i+c.friction*omega*omega};break;}
 case 'ohmmeter':{d.input(0,1,1e12);d.current(1,0,c.testCurrent);const voltage=d.diff(0,1),valid=!context.poweredCircuit&&voltage>=-1e-9&&Math.abs(voltage)<1000;d.meta={resistance:valid?Math.max(0,voltage/c.testCurrent):null,valid,reason:context.poweredCircuit?'Red energizada: desconectá las fuentes para medir resistencia.':valid?'':'Circuito abierto o fuera del rango de medida.'};break;}
 case 'crystal':{
  steady=1;const cm=c.motionalCapacitance,w0=2*Math.PI*c.value,L=1/(w0*w0*cm),r=c.seriesResistance,v=d.diff(0,1),i0=prior.current||0,q0=prior.capacitorVoltage||0,v0=prior.parallelVoltage||0,a=r/(2*L);let i,q;
  if(dc){i=d.branch(0,1,1e-12);q=v;}
  else if(w0*dt<1.5&&a<w0){
   // The exact answer of the series arm to a voltage that changes in a straight line within the step. An
   // integration formula would add losses far larger than those of the crystal, and no oscillator would start.
   const wd=Math.sqrt(w0*w0-a*a),decay=Math.exp(-a*dt),cos=decay*Math.cos(wd*dt),sin=decay*Math.sin(wd*dt)/wd,g=w0*dt<1e-3?dt/(2*L)*(1-2*a*dt/3):cm*(1-cos-a*sin)/dt,memory=i0*(cos-a*sin)-(q0-v0)*sin/L-g*v0;
   d.branch(0,1,g);d.current(0,1,memory);i=g*v+memory;
   const slope=(v-v0)/dt,x=i0-cm*slope,y=q0-v0+r*cm*slope;q=v-r*cm*slope+y*cos+(x/cm+a*y)*sin;
  }else{const g=1/(r+L/dt+dt/cm);i=d.branch(0,1,g,q0-L/dt*i0);q=q0+dt/cm*i;}
  d.next={current:i,capacitorVoltage:q,parallelVoltage:v};d.meta={resonance:c.value,excited:Math.abs(i)>1e-8,dissipatedPower:r*i*i};break;}
 case 'speaker':{const g=1/(c.value+(dc?0:c.inductance/dt)),i=d.branch(0,1,g,dc?0:-c.inductance/dt*(prior.current||0));steady=1;d.next={current:i};d.meta={active:Math.abs(i)>.001,excitation:Math.min(1,Math.abs(i)*c.value),dissipatedPower:c.value*i*i};break;}
 case 'buzzer':{const active=d.over(0,1,c.value*.5);steady=2;d.resistor(0,1,active?c.windingResistance:1e10);d.meta={active,frequency:c.frequency};break;}
 case 'servo':{const supply=d.diff(0,1),high=d.diff(2,1)>Math.max(.1,supply/2),powered=d.over(0,1,c.value*.5);let target=prior.target??90,rise=prior.rise,pulse=prior.pulseWidth??null;if(!powered)rise=undefined;if(!dc&&powered&&prior.powered===true&&prior.high===false&&high)rise=d.time;if(!dc&&powered&&prior.powered===true&&prior.high===true&&!high&&Number.isFinite(rise)){pulse=d.time-rise;if(pulse>=c.minimumPulse*.5&&pulse<=c.maximumPulse*1.5)target=180*Math.max(0,Math.min(1,(pulse-c.minimumPulse)/(c.maximumPulse-c.minimumPulse)));}const angle=powered?dc?(prior.angle??90):target+((prior.angle??90)-target)*Math.exp(-dt/c.responseTime):(prior.angle??90),moving=powered&&Math.abs(target-angle)>.5;d.input(2,1);d.consume(0,1,c.idleCurrent+(moving?c.movingCurrent:0),powered);d.next={high:powered&&high,powered,rise,target,angle,pulseWidth:pulse};d.meta={powered,angle,target,pulseWidth:pulse,moving};d.voltage={p:0,n:1};break;}
 case 'connector':d.resistor(0,1,c.contactResistance);d.meta={connected:true};steady=2;break;
 case 'dip':for(let i=0;i<3;i++)d.resistor(i*2,i*2+1,c.value&(1<<i)?c.contactResistance:1e10);d.meta={bits:Array.from({length:3},(_,i)=>!!(c.value&(1<<i)))};steady=2;break;
 }
 return d.describe(steady);
}

