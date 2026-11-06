// Extended educational devices use pin-indexed Norton branches. Pin -1 is the
// implicit mathematical reference. Descriptors are pure during Newton iterations;
// `next` is accepted once per solved time step and serialized in state.devices.
export class Device {
 constructor(c,{v,prior={},dt,time,dc,holdSequential=false,sampleV=null,acceptedV=null}){Object.assign(this,{c,v,prior,dt,time,dc,holdSequential,sampleV,acceptedV});this.branches=[];this.currents=[];this.couplings=[];this.next={...prior};this.meta={};this.voltage={p:0,n:1};this.currentPin=0;}
 at(i){return i<0?0:this.v[i]||0;}
 diff(p,n){return this.at(p)-this.at(n);}
 branch(p,n,g,emf=0){this.branches.push({p,n,g,emf});return g*(this.diff(p,n)-emf);}
 resistor(p,n,resistance){return this.branch(p,n,1/resistance);}
 current(p,n,current){this.currents.push({p,n,current});return current;}
 coupled(p,n,cp,cn,g){this.couplings.push({p,n,cp,cn,g});return g*this.diff(cp,cn);}
 diode(p,n,threshold=.7,resistance=.5){const value=this.diff(p,n);return this.branch(p,n,value>threshold?1/resistance:1e-10,value>threshold?threshold:0);}
 input(pin,ground=-1,resistance=1e9){return this.resistor(pin,ground,resistance);}
 output(pin,ground,value,supply=null,resistance=50){const i=this.branch(pin,ground,1/resistance,value);if(supply!==null)this.current(supply,ground,Math.max(0,-i));return i;}
 describe(){return {branches:this.branches,currents:this.currents,couplings:this.couplings,next:this.next,meta:this.meta,voltage:this.voltage,currentPin:this.currentPin};}
}
export function descriptorCurrents(model,v){const currents=v.map(()=>0),at=i=>i<0?0:v[i]||0,put=(p,n,i)=>{if(p>=0)currents[p]+=i;if(n>=0)currents[n]-=i;};
 for(const b of model.branches)put(b.p,b.n,b.g*(at(b.p)-at(b.n)-b.emf));
 for(const b of model.currents)put(b.p,b.n,b.current);
 for(const b of model.couplings)put(b.p,b.n,b.g*(at(b.cp)-at(b.cn)));
 return currents;
}
