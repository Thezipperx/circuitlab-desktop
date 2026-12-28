export function interpolate(times,values,time){if(!times.length)return 0;if(time<=times[0])return values[0];if(time>=times.at(-1))return values.at(-1);let lo=0,hi=times.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(times[m]<=time)lo=m;else hi=m;}const f=(time-times[lo])/(times[hi]-times[lo]);return values[lo]+f*(values[hi]-values[lo]);}
export function cursorReadings(series,traces,t1,t2){const times=series.map(s=>s.time),dt=t2-t1;return {t1,t2,dt,inverse:Math.abs(dt)>1e-15?1/Math.abs(dt):null,channels:traces.map(t=>{const a=interpolate(times,t.values,t1),b=interpolate(times,t.values,t2);return {name:t.name,unit:t.unit,a,b,delta:b-a};})};}
/** Where a signal goes up through a level: the sample after each crossing. What rides on the signal, ripple or noise, makes it
 * go through several times; those are one crossing, the last, because in between it does not get a fifth of the way to its ends. */
function risings(values,level,min,max){
 const bottom=level-.2*(level-min),top=level+.2*(max-level),all=[],strong=[];let armed=values[0]<level,pending=0,seen=0;
 for(let i=1;i<values.length;i++){
  if(values[i-1]<level&&values[i]>=level){all.push(i);if(armed){pending=i;seen++;}}
  if(armed&&pending&&values[i]>=top){strong.push(pending);armed=false;pending=seen=0;}else if(values[i]<=bottom){armed=true;pending=seen=0;}
 }
 // The record may end before the signal gets to the top.
 if(pending&&seen===1)strong.push(pending);return {all,strong};
}
// Average over elapsed time, integrating each linear segment and its square.
// Two samples may share their time: a jump has both of its ends. Normalization preserves measurements whose squares would otherwise underflow.
// `thin` marks the samples that are the peaks kept of many pulses: what goes up at them does not say how often they came,
// unless it is a slower signal, with many of them in each cycle.
export function statistics(times,values,thin=null){
 if(!values.length)return null;
 if(times.length!==values.length||times.length>1&&times.at(-1)===times[0]||times.some((t,i)=>!Number.isFinite(t)||(i&&t<times[i-1]))||values.some(v=>!Number.isFinite(v)))throw Error('Las medidas requieren un registro de tiempo válido.');
 let min=Infinity,max=-Infinity;for(const value of values){min=Math.min(min,value);max=Math.max(max,value);}const scale=Math.max(Math.abs(min),Math.abs(max));
 if(values.length===1)return {mean:values[0],min,max,peakToPeak:0,rms:Math.abs(values[0]),frequency:null};
 const normalized=values.map(v=>scale?v/scale:0),duration=times.at(-1)-times[0];let area=0,squareArea=0;
 for(let i=1;i<times.length;i++){const weight=(times[i]-times[i-1])/duration,a=normalized[i-1],b=normalized[i];area+=weight*(a+b)/2;squareArea+=weight*(a*a+a*b+b*b)/3;}
 const mean=area*scale,rms=Math.sqrt(Math.max(0,squareArea))*scale,{all,strong}=risings(normalized,area,scale?min/scale:0,scale?max/scale:0),at=i=>times[i-1]+(times[i]-times[i-1])*(area-normalized[i-1])/(normalized[i]-normalized[i-1]);
 // What dies out soon after the start still has a frequency when it is regular.
 let crossings=strong.map(at);if(crossings.length<2){crossings=all.map(at);const gaps=crossings.slice(1).map((t,i)=>t-crossings[i]);if(gaps.length<2||Math.max(...gaps)>1.5*Math.min(...gaps))crossings=[];}
 const missed=!!thin&&strong.length>1&&strong.length>thin.reduce((n,t)=>n+(t?1:0),0)/8&&strong.filter(i=>thin[i]||thin[i-1]).length>strong.length/2;if(missed)crossings=[];
 const frequency=crossings.length>=2&&crossings.at(-1)>crossings[0]?(crossings.length-1)/(crossings.at(-1)-crossings[0]):null;
 return {mean,min,max,peakToPeak:max-min,rms,frequency:max-min<=scale*Number.EPSILON*32?null:frequency,...(missed?{missed}:{})};
}
// Edge and duty metrics of a repetitive signal, using 10-90 % crossing times. The duty is the share of the time that the
// signal spends above half way, over whole periods where there is one. `sampled` says that an edge has samples in
// between: without them it is faster than the capture can tell, and its time is only an upper limit.
export function pulseMetrics(times,values){
 if(times.length<8)return null;
 let low=Infinity,high=-Infinity;
 for(const v of values){if(v<low)low=v;if(v>high)high=v;}
 const span=high-low;if(!(span>Math.max(Math.abs(high),Math.abs(low))*1e-6))return null;
 const a=low+.1*span,b=low+.9*span,mid=low+.5*span,cross=(i,level)=>times[i-1]+(times[i]-times[i-1])*(level-values[i-1])/(values[i]-values[i-1]);
 const rises=risings(values,mid,low,high).strong;
 let rise=null,fall=null,lastLow=null,lastHigh=null,above=0,first=null,last=null,from=0;const sampled={rise:false,fall:false};
 for(let i=1;i<values.length;i++){
  const dt=times[i]-times[i-1],p=values[i-1]-mid,q=values[i]-mid;
  if(i===rises[0]||i===rises.at(-1)){last={time:cross(i,mid),above};first??=last;}
  above+=dt*(p>=0&&q>=0?1:p<0&&q<0?0:Math.max(p,q)/Math.abs(q-p));
  if(values[i-1]<a&&values[i]>=a){lastLow=cross(i,a);from=i;}
  if(values[i-1]<b&&values[i]>=b&&lastLow!==null&&rise===null){rise=cross(i,b)-lastLow;sampled.rise=i>from;}
  if(values[i-1]>b&&values[i]<=b){lastHigh=cross(i,b);from=i;}
  if(values[i-1]>a&&values[i]<=a&&lastHigh!==null&&fall===null){fall=cross(i,a)-lastHigh;sampled.fall=i>from;}
 }
 return {rise,fall,sampled,duty:last&&last.time>first.time?(last.above-first.above)/(last.time-first.time):above/(times.at(-1)-times[0])};
}
/** Solves a small symmetric system in place, or gives null if its equations say the same thing. */
function solveSmall(A,b){
 const n=b.length;
 for(let k=0;k<n;k++){
  let p=k;for(let i=k+1;i<n;i++)if(Math.abs(A[i][k])>Math.abs(A[p][k]))p=i;if(!(Math.abs(A[p][k])>1e-300))return null;
  if(p!==k){[A[p],A[k]]=[A[k],A[p]];[b[p],b[k]]=[b[k],b[p]];}
  for(let i=k+1;i<n;i++){const f=A[i][k]/A[k][k];if(f===0)continue;for(let j=k;j<n;j++)A[i][j]-=f*A[k][j];b[i]-=f*b[k];}
 }
 for(let k=n-1;k>=0;k--){for(let j=k+1;j<n;j++)b[k]-=A[k][j]*b[j];b[k]/=A[k][k];}
 return b;
}
/** Total harmonic distortion: the tone that stands out and its first harmonics, fitted together to the last cycles of the signal.
 * A spectrum of a few cycles takes the skirts of the tone for harmonics; this holds for any number of them, whole or not. */
export function harmonicDistortion(times,values,{harmonics=10}={}){
 if(times.length<64)return null;
 const {peak}=spectrum(times,values,{window:'hann',removeDC:true}),long=times.at(-1)-times[0];let top=0;for(const v of values)top=Math.max(top,Math.abs(v));
 if(!(peak.frequency>0)||!(peak.amplitude>1e-9*top)||long*peak.frequency<2.5)return null;
 let w=2*Math.PI*peak.frequency;const each=(times.length-1)/(long*peak.frequency),cycles=Math.min(long*peak.frequency,20,Math.max(3,1200/each)),begin=times.at(-1)-cycles/peak.frequency,first=Math.max(0,times.findIndex(t=>t>=begin*(1-1e-12))),stride=Math.max(1,Math.floor((times.length-first)/1200)),most=Math.min(harmonics,Math.floor(.45*each/stride));
 if(most<2)return null;
 const pick=[];for(let i=first;i<times.length;i+=stride)pick.push(i);const middle=(times[pick[0]]+times[pick.at(-1)])/2,half=(times[pick.at(-1)]-times[pick[0]])/2,count=2*most+1;let found=null;
 for(let round=0;round<4;round++){
  // With the frequency as one more unknown, what is left of the first guess goes away in two or three rounds.
  const size=count+(found?1:0),sums=new Float64Array(size*size),b=new Float64Array(size),row=new Float64Array(size);
  for(let k=0;k<pick.length;k++){
   const i=pick[k],t=times[i]-middle,step=(times[pick[Math.min(pick.length-1,k+1)]]-times[pick[Math.max(0,k-1)]])/2,weight=step*(1+Math.cos(Math.PI*t/half)),c=Math.cos(w*t),s=Math.sin(w*t);let ch=1,sh=0,slope=0;row[0]=1;
   for(let h=1;h<=most;h++){const next=ch*c-sh*s;sh=sh*c+ch*s;ch=next;row[2*h-1]=ch;row[2*h]=sh;if(found)slope+=h*(found[2*h]*ch-found[2*h-1]*sh);}
   if(found)row[count]=slope*t;
   for(let p=0;p<size;p++){const f=weight*row[p],from=p*size;b[p]+=f*values[i];for(let q=p;q<size;q++)sums[from+q]+=f*row[q];}
  }
  const A=Array.from({length:size},(_,p)=>Float64Array.from({length:size},(_,q)=>q<p?sums[q*size+p]:sums[p*size+q]));
  const next=solveSmall(A,b);if(!next)return null;const turn=found?next[count]:Infinity;if(found&&Math.abs(turn)<.2*w)w+=turn;found=next;if(Math.abs(turn)*half<1e-7)break;
 }
 const size=h=>Math.hypot(found[2*h-1],found[2*h]),tone=size(1);if(!(tone>1e-9*top))return null;
 let sum=0;for(let h=2;h<=most;h++)sum+=size(h)**2;return Math.sqrt(sum)/tone;
}
/** The cosines and the sines that a transform of `n` points goes through, once for each size. */
const turns=new Map();
function turnsOf(n){if(!turns.has(n)){const c=new Float64Array(n/2),s=new Float64Array(n/2);for(let k=0;k<n/2;k++){c[k]=Math.cos(2*Math.PI*k/n);s[k]=-Math.sin(2*Math.PI*k/n);}turns.set(n,{c,s});}return turns.get(n);}
const LONGEST=65536;
// One-sided peak amplitude spectrum, normalized by the window's coherent gain.
// Zero padding interpolates bins; recordResolution remains fs/sampleCount.
export function spectrum(times,values,{window='hann',removeDC=true}={}){
 if(times.length<16||values.length!==times.length)throw Error('FFT requiere al menos 16 muestras temporales.');
 // A wide capture must use its entire duration, and all of its samples: with fewer, what is faster than they can tell shows up
 // as a tone that is not there.
 const count=Math.min(LONGEST,times.length),ts=times,vs=values,dt=(ts.at(-1)-ts[0])/(count-1);if(!(dt>0)||!Number.isFinite(dt)||ts.some((t,i)=>!Number.isFinite(t)||(i&&t<ts[i-1]))||vs.some(v=>!Number.isFinite(v)))throw Error('FFT requiere un registro de tiempo válido.');
 const resampled=ts.length!==count||ts.some((t,i)=>Math.abs(t-(ts[0]+i*dt))>dt*1e-5),samples=resampled?Array.from({length:count},(_,i)=>interpolate(ts,vs,ts[0]+i*dt)):vs;
 const scale=samples.reduce((most,v)=>Math.max(most,Math.abs(v)),0),normalized=samples.map(v=>scale?v/scale:0),mean=removeDC?normalized.reduce((s,v)=>s+v,0)/count:0,n=(count<=4096?4:count<=16384?2:1)*2**Math.ceil(Math.log2(count)),re=new Float64Array(n),im=new Float64Array(n);let gain=0;
 for(let i=0;i<count;i++){const w=window==='hann'?.5-.5*Math.cos(2*Math.PI*i/count):1;gain+=w;re[i]=(normalized[i]-mean)*w;}
 for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];}}
 const {c:cosines,s:sines}=turnsOf(n);for(let size=2;size<=n;size*=2){const each=n/size;for(let base=0;base<n;base+=size)for(let k=0;k<size/2;k++){const c=cosines[k*each],s=sines[k*each],a=base+k,b=a+size/2,tr=c*re[b]-s*im[b],ti=s*re[b]+c*im[b];re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;}}
 const fs=1/dt,bins=Array.from({length:n/2+1},(_,k)=>{const amplitude=Math.hypot(re[k],im[k])*(k===0||k===n/2?1:2)/gain*scale;return {frequency:k*fs/n,amplitude,db:amplitude>0?20*Math.log10(amplitude):-Infinity};});
 // DC leakage is a window lobe, not another signal. Isolate AC for peak selection
 // while retaining the original one-sided DFT bins for display and export.
 const uniform=k=>Math.hypot(re[k],im[k])/gain;
 const candidates=[];for(let k=1;k<bins.length;k++)if(uniform(k)>=uniform(k-1)&&(k===bins.length-1||uniform(k)>=uniform(k+1)))candidates.push(k);
 let peak=candidates[0]||1;for(const k of candidates)if(bins[k].amplitude>bins[peak].amplitude)peak=k;
 // The neighbours of a tone are the skirts of the window. Without one, those of a tone in its place are nothing, and say nothing of where it is.
 const floor=.1*uniform(peak)||Number.MIN_VALUE,log=k=>Math.log(Math.max(uniform(k),floor));
 let shift=0;if(peak>0&&peak<bins.length-1){const a=log(peak-1),b=log(peak),c=log(peak+1);shift=Math.max(-.5,Math.min(.5,.5*(a-c)/(a-2*b+c)||0));}
 const corrected=peak>0&&peak<bins.length-1?bins[peak].amplitude*Math.exp(-.25*(log(peak-1)-log(peak+1))*shift):bins[peak].amplitude;
 let dominant={frequency:bins[peak].amplitude===0?0:(peak+shift)*fs/n,amplitude:corrected};
 if(!removeDC){const ac=spectrum(samples.map((_,i)=>ts[0]+i*dt),samples,{window,removeDC:true}).peak,dc=Math.abs(samples.reduce((s,v)=>s+v,0)/count);dominant=dc>=ac.amplitude?{frequency:0,amplitude:bins[0].amplitude}:ac;}
 return {bins,fs,nyquist:fs/2,sampleCount:count,fftSize:n,binWidth:fs/n,recordResolution:fs/count,resampled,peak:dominant};
}
