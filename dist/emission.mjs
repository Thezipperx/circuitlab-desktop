// Magnetic fields and radio waves from currents. Every source is a list of short straight wires, each with a current that
// has a size and a phase; one formula gives their field from next to them to many wavelengths away.
export const LIGHT=299792458,VACUUM=4e-7*Math.PI,ETA=VACUUM*LIGHT; // m/s, H/m and Ω
const SOFT=1e-8; // m²: a wire has some thickness, and its field an end

/** Straight pieces of current: metres, amperes, and who each one belongs to. */
export class Wires{
 constructor(){this.geometry=[];this.re=[];this.im=[];this.owner=[];}
 get count(){return this.re.length;}
 add(x1,y1,z1,x2,y2,z2,re,im=0,owner=0){if(!re&&!im||x1===x2&&y1===y2&&z1===z2)return;this.geometry.push(x1,y1,z1,x2,y2,z2);this.re.push(re);this.im.push(im);this.owner.push(owner);}
 /** The same in flat lists, quick to go over and to hand to the graphics card. */
 packed(){return {count:this.count,geometry:Float64Array.from(this.geometry),re:Float64Array.from(this.re),im:Float64Array.from(this.im),owner:Int32Array.from(this.owner)};}
}
/** The field H at a point, in A/m, as x, y and z with their real and imaginary parts. Close to a piece it is that of Biot and
 * Savart for a wire of its length; from afar, that of a short antenna, with its delay. `only` leaves the pieces of one owner. */
export function fieldAt(x,y,z,{count,geometry:g,re,im,owner},frequency=0,out=new Float64Array(6),only=-1){
 out.fill(0);const k=2*Math.PI*frequency/LIGHT;
 for(let i=0,o=0;i<count;i++,o+=6){
  if(only>=0&&owner[i]!==only)continue;
  const ax=x-g[o],ay=y-g[o+1],az=z-g[o+2],bx=x-g[o+3],by=y-g[o+4],bz=z-g[o+5],a=Math.sqrt(ax*ax+ay*ay+az*az+SOFT),b=Math.sqrt(bx*bx+by*by+bz*bz+SOFT),ab=a*b,s=(a+b)/(ab*(ab+ax*bx+ay*by+az*bz)*4*Math.PI),kr=k*(a+b)/2,c=Math.cos(kr),n=Math.sin(kr),p=c+kr*n,q=kr*c-n,R=(re[i]*p-im[i]*q)*s,I=(re[i]*q+im[i]*p)*s,cx=ay*bz-az*by,cy=az*bx-ax*bz,cz=ax*by-ay*bx;
  out[0]+=cx*R;out[1]+=cx*I;out[2]+=cy*R;out[3]+=cy*I;out[4]+=cz*R;out[5]+=cz*I;
 }
 return out;
}
/** The largest value that a field takes in a cycle, whatever its direction. */
export const strength=f=>{let a=0,b=0,c=0;for(let i=0;i<6;i+=2){a+=f[i]*f[i];b+=f[i+1]*f[i+1];c+=f[i]*f[i+1];}return Math.sqrt((a+b+Math.sqrt((a-b)**2+4*c*c))/2);};
/** The strength of the field in a rectangle at one height, row by row. */
export function fieldMap(wires,{x0,y0,x1,y1,z,nx,ny},frequency=0){const out=new Float32Array(nx*ny*6),f=new Float64Array(6);for(let j=0;j<ny;j++)for(let i=0;i<nx;i++)out.set(fieldAt(x0+(x1-x0)*(i+.5)/nx,y0+(y1-y0)*(j+.5)/ny,z,wires,frequency,f),(j*nx+i)*6);return out;}

// Directions all around, as a turntable and an antenna that goes up and down would try them.
const directions=[];for(let i=0;i<=8;i++){const polar=Math.PI*i/8,around=i%8?16:1;for(let j=0;j<around;j++)directions.push([Math.sin(polar)*Math.cos(2*Math.PI*j/16),Math.sin(polar)*Math.sin(2*Math.PI*j/16),Math.cos(polar)]);}
/** The electric field in V/m at a distance, in the direction where it is strongest, and that direction. From two wavelengths
 * away it is the magnetic one by 377 Ω. */
export function radiated({count,geometry:g,re,im},frequency,distance=3){
 const k=2*Math.PI*frequency/LIGHT;let best=0,where=null;
 for(const [ux,uy,uz]of directions){
  let xr=0,xi=0,yr=0,yi=0,zr=0,zi=0;for(let i=0,o=0;i<count;i++,o+=6){const dx=g[o+3]-g[o],dy=g[o+4]-g[o+1],dz=g[o+5]-g[o+2],w=k*(ux*(g[o]+g[o+3])+uy*(g[o+1]+g[o+4])+uz*(g[o+2]+g[o+5]))/2,c=Math.cos(w),s=Math.sin(w),R=re[i]*c-im[i]*s,I=re[i]*s+im[i]*c;xr+=dx*R;xi+=dx*I;yr+=dy*R;yi+=dy*I;zr+=dz*R;zi+=dz*I;}
  // Only what is across the direction travels.
  const ar=xr*ux+yr*uy+zr*uz,ai=xi*ux+yi*uy+zi*uz,e=k*ETA/(4*Math.PI*distance)*strength([xr-ar*ux,xi-ai*ux,yr-ar*uy,yi-ai*uy,zr-ar*uz,zi-ai*uz]);if(e>best){best=e;where=[ux,uy,uz];}
 }
 return {field:best,direction:where};
}
/** V/m as dBµV/m, and the other way round. */
export const decibels=v=>20*Math.log10(Math.max(v,1e-15)*1e6),volts=dB=>10**(dB/20)*1e-6;
/** What a device for homes may radiate, in dBµV/m with the quasi-peak detector, by the edges of its bands. */
export const LIMITS={
 fcc:{name:'FCC parte 15, clase B, a 3 m',distance:3,bands:[[30e6,88e6,40],[88e6,216e6,43.5],[216e6,960e6,46],[960e6,1e9,54]]},
 cispr:{name:'CISPR 32, clase B, a 10 m',distance:10,bands:[[30e6,230e6,30],[230e6,1e9,37]]},
 cispr3:{name:'CISPR 32, clase B, a 3 m',distance:3,bands:[[30e6,230e6,40],[230e6,1e9,47]]},
};
export const limitAt=(limit,f)=>limit.bands.find(([a,b])=>f>=a&&f<=b)?.[2]??null;

// ---- From a capture to its frequencies ----
/** The lowest frequency that a window of that many seconds tells apart from what does not change: two turns of it. */
export const lowest=span=>2/span;
/** What a signal made of straight stretches holds at a frequency, over a window that starts and ends softly: the size and the
 * phase of its cosine, or its mean at 0 Hz. The rows may be at any distance from each other: every stretch counts whole. */
export function component(times,values,frequency,from,to){
 // Where w(t)·x(t) is taken as straight between rows, long stretches are divided so that the window is followed too.
 const span=to-from,step=span/64,omega=2*Math.PI*frequency;let re=0,im=0,total=0,most=0,mean=0,flatRe=0,flatIm=0;const soft=t=>.5-.5*Math.cos(2*Math.PI*(t-from)/span),n=times.length;
 let i=0;while(i+1<n&&times[i+1]<=from)i++;
 for(;i+1<n&&times[i]<to;i++){
  const a=Math.max(from,times[i]),b=Math.min(to,times[i+1]),d=times[i+1]-times[i];if(!(b>a)||!(d>0))continue;const slope=(values[i+1]-values[i])/d,parts=Math.max(1,Math.ceil((b-a)/step));
  for(let p=0;p<parts;p++){
   const t1=a+(b-a)*p/parts,t2=a+(b-a)*(p+1)/parts,h=t2-t1,w1=soft(t1),w2=soft(t2),v1=values[i]+slope*(t1-times[i]),v2=values[i]+slope*(t2-times[i]),y1=w1*v1,y2=w2*v2;total+=(w1+w2)/2*h;mean+=(y1+y2)/2*h;most=Math.max(most,Math.abs(v1),Math.abs(v2));
   if(!omega)continue;
   // The integral of a straight stretch by e^(-jωt), from its middle.
   const m=(t1+t2)/2-from,x=omega*h/2,c=Math.cos(omega*m),s=Math.sin(omega*m),flat=Math.abs(x)<1e-3?1-x*x/6:Math.sin(x)/x,tilt=Math.abs(x)<1e-2?x/3*(1-x*x/10):(Math.sin(x)/x-Math.cos(x))/x,even=(y1+y2)/2*h*flat,odd=(y2-y1)/2*h*tilt,ones=(w1+w2)/2*h*flat,rise=(w2-w1)/2*h*tilt;
   re+=even*c-odd*s;im+=-even*s-odd*c;flatRe+=ones*c-rise*s;flatIm+=-ones*s-rise*c;
  }
 }
 if(!total)return [0,0];if(!omega)return [mean/total,0];
 // The window has some of every frequency close to zero, and what does not change shows up there times its mean: that goes away.
 // What is left of taking one large number from another one is nothing.
 const level=mean/total,a=2/total*(re-level*flatRe),b=2/total*(im-level*flatIm);return Math.hypot(a,b)<=1e-13*most?[0,0]:[a,b];
}
/** The transform of a list whose length is a power of two, in place. */
export function transform(re,im){
 const n=re.length;for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
 for(let size=2;size<=n;size*=2){const a=-2*Math.PI/size,half=size/2,wr=Math.cos(a),wi=Math.sin(a);for(let i=0;i<n;i+=size){let cr=1,ci=0;for(let k=0;k<half;k++){const p=i+k,q=p+half,xr=re[q]*cr-im[q]*ci,xi=re[q]*ci+im[q]*cr;re[q]=re[p]-xr;im[q]=im[p]-xi;re[p]+=xr;im[p]+=xi;const t=cr*wr-ci*wi;ci=cr*wi+ci*wr;cr=t;}}}
}
/** The frequencies where some signals have a peak, from the strongest one, up to `most` hertz. `weigh` says how much each one counts. */
export function peaks(times,signals,{from,to,most=Infinity,count=200,weigh=()=>1}={}){
 const bits=Math.min(17,Math.max(12,Math.ceil(Math.log2(2*Math.min(most,1e12)*(to-from))))),n=2**bits,dt=(to-from)/n,power=new Float64Array(n/2);
 // A few sums of all the signals with signs at random: no line of any of them is lost in every sum.
 let seed=7;const random=()=>(seed=seed*16807%2147483647)/2147483647;const sums=Math.min(4,signals.length);
 for(let k=0;k<sums;k++){
  const signs=signals.map(()=>signals.length>4?(random()<.5?-1:1)*(.5+random()):0);if(signals.length<=4)signs[k]=1;const re=new Float64Array(n),im=new Float64Array(n);let i=0;
  for(let j=0;j<n;j++){const t=from+(j+.5)*dt;while(i+2<times.length&&times[i+1]<=t)i++;const d=times[i+1]-times[i],s=d>0?(t-times[i])/d:0;let sum=0;for(let q=0;q<signals.length;q++){const v=signals[q];if(signs[q])sum+=signs[q]*(v[i]+s*(v[i+1]-v[i]));}re[j]=sum;}
  // Its mean goes away first: next to a signal of a few turns it would cover it.
  let mean=0;const soft=j=>.5-.5*Math.cos(2*Math.PI*(j+.5)/n);for(let j=0;j<n;j++)mean+=soft(j)*re[j];mean/=n/2;for(let j=0;j<n;j++)re[j]=soft(j)*(re[j]-mean);
  transform(re,im);for(let f=0;f<n/2;f++)power[f]+=re[f]*re[f]+im[f]*im[f];
 }
 const found=[],unit=1/(to-from);for(let f=1;f<n/2-1&&f*unit<=most;f++){
  if(!(power[f]>power[f-1]&&power[f]>=power[f+1]))continue;
  // Between two lines of the list, where the top of the peak is.
  const a=Math.log(power[f-1]+1e-300),b=Math.log(power[f]+1e-300),c=Math.log(power[f+1]+1e-300),shift=Math.max(-.5,Math.min(.5,.5*(a-c)/((a-2*b+c)||1))),frequency=(f+shift)*unit;found.push({frequency,size:Math.sqrt(power[f])*4/n*weigh(frequency)});
 }
 found.sort((a,b)=>b.size-a.size);const top=found[0]?.size||0;return found.filter(p=>p.size>top*1e-6).slice(0,count);
}
