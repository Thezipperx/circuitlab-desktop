// What a circuit keeps from one step to the next: the voltage of its capacitors, the flux of its coils and the
// charge of its junctions. They are lists of numbers with one place for each quantity.
//
// Discretizes y' as alpha*y+beta at the end of the current step. Gear-2 and the trapezoidal rule are second
// order; both restart with Euler when no usable history exists, and after an ideal source edge, where y' is
// discontinuous.
const KEPT=['value','known','older','step','slope','moving'];
export class Charges{
 /** `tolerance` is how far, as a fraction, a value may be from where it was heading before the step is too long. */
 constructor(ids,method,adaptive,tolerance=.02){
  const n=ids.length,list=()=>new Float64Array(n);this.ids=ids;this.method=method;this.adaptive=adaptive;this.tolerance=tolerance;
  this.value=list();this.known=new Uint8Array(n); // y at the last step, if there was one
  this.older=list();this.step=list();this.slope=list();this.moving=new Uint8Array(n); // and how it got there
  this.alpha=list();this.beta=list();this.largest=list();
  this.dt=0;this.restarted=true;this.error=0;
 }
 /** From the saved state of another capture, by identifier. */
 load(history,integrator){
  this.ids.forEach((id,i)=>{
   if(Object.hasOwn(history,id)&&history[id]!==undefined){this.value[i]=history[id];this.known[i]=1;}
   const past=Object.hasOwn(integrator,id)?integrator[id]:null;if(past){this.older[i]=past.older;this.step[i]=past.step;this.slope[i]=past.slope;this.moving[i]=1;}
  });
 }
 /** And back. `history` and `integrator` keep what else they had. */
 save(history,integrator){
  this.ids.forEach((id,i)=>{
   if(this.known[i])history[id]=this.value[i];
   if(this.moving[i])integrator[id]={older:this.older[i],step:this.step[i],slope:this.slope[i]};else delete integrator[id];
  });
 }
 copy(into=Object.fromEntries(KEPT.map(name=>[name,this[name].slice()]))){for(const name of KEPT)into[name].set(this[name]);return into;}
 restore(from){for(const name of KEPT)this[name].set(from[name]);}
 /** The formula of each quantity for a step of `dt`. */
 begin(dt,restart){
  const {value,older,step,slope,moving,alpha,beta,method}=this,n=value.length,plain=restart||method==='euler',half=method==='trapezoidal';
  this.dt=dt;this.restarted=restart;
  let before=0,usable=false,gain=0,now=0,past=0; // nearly all come from a step of the same length
  for(let i=0;i<n;i++){
   const y=value[i];
   if(plain||moving[i]===0){alpha[i]=1/dt;beta[i]=-y/dt;continue;}
   if(half){alpha[i]=2/dt;beta[i]=-2*y/dt-slope[i];continue;}
   if(step[i]!==before){before=step[i];const r=dt/before;usable=r>.2&&r<2.4;gain=(1+2*r)/((1+r)*dt);now=1+r;past=r*r/(1+r);}
   if(usable){alpha[i]=gain;beta[i]=(-now*y+past*older[i])/dt;}else{alpha[i]=1/dt;beta[i]=-y/dt;}
  }
 }
 /** The value at the end of the step. `weight` says how much its error matters. */
 accept(i,y,weight=1,alpha=this.alpha[i],beta=this.beta[i]){
  const {dt}=this,old=this.value[i];
  if(this.adaptive){
   const size=Math.abs(y);let largest=this.largest[i];if(size>largest)this.largest[i]=largest=size;
   if(this.moving[i]!==0&&!this.restarted){
    const predicted=old+(old-this.older[i])*dt/this.step[i],error=weight*Math.abs(y-predicted)/(this.tolerance*Math.max(size,.05*largest)+1e-9);
    if(error>this.error)this.error=error;
   }
  }
  this.older[i]=old;this.step[i]=dt;this.slope[i]=alpha*y+beta;this.value[i]=y;this.known[i]=this.moving[i]=1;
 }
 /** A value at rest: there was no step before it. */
 rest(i,y){this.value[i]=y;this.known[i]=1;this.moving[i]=0;}
}
