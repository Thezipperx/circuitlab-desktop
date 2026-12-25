export function interpolate(times,values,time){if(!times.length)return 0;if(time<=times[0])return values[0];if(time>=times.at(-1))return values.at(-1);let lo=0,hi=times.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(times[m]<=time)lo=m;else hi=m;}const f=(time-times[lo])/(times[hi]-times[lo]);return values[lo]+f*(values[hi]-values[lo]);}
export function cursorReadings(series,traces,t1,t2){const times=series.map(s=>s.time),dt=t2-t1;return {t1,t2,dt,inverse:Math.abs(dt)>1e-15?1/Math.abs(dt):null,channels:traces.map(t=>{const a=interpolate(times,t.values,t1),b=interpolate(times,t.values,t2);return {name:t.name,unit:t.unit,a,b,delta:b-a};})};}
// Average over elapsed time, integrating each linear segment and its square.
// Normalization preserves measurements whose squares would otherwise underflow.
export function statistics(times,values){
 if(!values.length)return null;
 if(times.length!==values.length||times.some((t,i)=>!Number.isFinite(t)||(i&&t<=times[i-1]))||values.some(v=>!Number.isFinite(v)))throw Error('Las medidas requieren un registro de tiempo válido.');
 let min=Infinity,max=-Infinity;for(const value of values){min=Math.min(min,value);max=Math.max(max,value);}const scale=Math.max(Math.abs(min),Math.abs(max));
 if(values.length===1)return {mean:values[0],min,max,peakToPeak:0,rms:Math.abs(values[0]),frequency:null};
 const normalized=values.map(v=>scale?v/scale:0),duration=times.at(-1)-times[0];let area=0,squareArea=0;
 for(let i=1;i<times.length;i++){const weight=(times[i]-times[i-1])/duration,a=normalized[i-1],b=normalized[i];area+=weight*(a+b)/2;squareArea+=weight*(a*a+a*b+b*b)/3;}
 const mean=area*scale,rms=Math.sqrt(Math.max(0,squareArea))*scale,crossings=[];
 for(let i=1;i<values.length;i++)if(normalized[i-1]<area&&normalized[i]>=area&&normalized[i]!==normalized[i-1])crossings.push(times[i-1]+(times[i]-times[i-1])*(area-normalized[i-1])/(normalized[i]-normalized[i-1]));
 const frequency=crossings.length>=2?(crossings.length-1)/(crossings.at(-1)-crossings[0]):null;
 return {mean,min,max,peakToPeak:max-min,rms,frequency:max-min<=scale*Number.EPSILON*32?null:frequency};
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
 let rise=null,fall=null,lastLow=null,lastHigh=null,above=0,first=null,last=null,from=0;const sampled={rise:false,fall:false};
 for(let i=1;i<values.length;i++){
  const dt=times[i]-times[i-1],p=values[i-1]-mid,q=values[i]-mid;
  if(p<0&&q>=0){last={time:cross(i,mid),above};first??=last;}
  above+=dt*(p>=0&&q>=0?1:p<0&&q<0?0:Math.max(p,q)/Math.abs(q-p));
  if(values[i-1]<a&&values[i]>=a){lastLow=cross(i,a);from=i;}
  if(values[i-1]<b&&values[i]>=b&&lastLow!==null&&rise===null){rise=cross(i,b)-lastLow;sampled.rise=i>from;}
  if(values[i-1]>b&&values[i]<=b){lastHigh=cross(i,b);from=i;}
  if(values[i-1]>a&&values[i]<=a&&lastHigh!==null&&fall===null){fall=cross(i,a)-lastHigh;sampled.fall=i>from;}
 }
 return {rise,fall,sampled,duty:last&&last.time>first.time?(last.above-first.above)/(last.time-first.time):above/(times.at(-1)-times[0])};
}
// Total harmonic distortion from the first ten harmonics of the dominant tone.
export function harmonicDistortion(times,values,{harmonics=10}={}){
 if(times.length<64)return null;
 const s=spectrum(times,values,{window:'hann',removeDC:true}),f0=s.peak.frequency;
 if(!(f0>0)||s.peak.amplitude<=0||(times.at(-1)-times[0])*f0<3)return null;
 const near=frequency=>{const center=frequency/s.binWidth,span=Math.max(2,Math.round(2*s.recordResolution/s.binWidth));let best=0;for(let k=Math.max(1,Math.round(center)-span);k<=Math.min(s.bins.length-1,Math.round(center)+span);k++)best=Math.max(best,s.bins[k].amplitude);return best;};
 const fundamental=near(f0);let sum=0;
 for(let h=2;h<=harmonics&&h*f0<s.nyquist;h++)sum+=near(h*f0)**2;
 return fundamental>0?Math.sqrt(sum)/fundamental:null;
}
// One-sided peak amplitude spectrum, normalized by the window's coherent gain.
// Zero padding interpolates bins; recordResolution remains fs/sampleCount.
export function spectrum(times,values,{window='hann',removeDC=true}={}){
 if(times.length<16||values.length!==times.length)throw Error('FFT requiere al menos 16 muestras temporales.');
 // A wide capture must use its entire duration: taking only the last 4096
 // points silently changes frequency resolution and hides earlier activity.
 const count=Math.min(4096,times.length),ts=times,vs=values,dt=(ts.at(-1)-ts[0])/(count-1);if(!(dt>0)||!Number.isFinite(dt)||ts.some((t,i)=>!Number.isFinite(t)||(i&&t<=ts[i-1]))||vs.some(v=>!Number.isFinite(v)))throw Error('FFT requiere un registro de tiempo válido.');
 const resampled=ts.length!==count||ts.some((t,i)=>Math.abs(t-(ts[0]+i*dt))>dt*1e-5),samples=resampled?Array.from({length:count},(_,i)=>interpolate(ts,vs,ts[0]+i*dt)):vs;
 const scale=Math.max(...samples.map(Math.abs)),normalized=samples.map(v=>scale?v/scale:0),mean=removeDC?normalized.reduce((s,v)=>s+v,0)/count:0,n=4*2**Math.ceil(Math.log2(count)),re=new Float64Array(n),im=new Float64Array(n);let gain=0;
 for(let i=0;i<count;i++){const w=window==='hann'?.5-.5*Math.cos(2*Math.PI*i/count):1;gain+=w;re[i]=(normalized[i]-mean)*w;}
 for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];}}
 for(let size=2;size<=n;size*=2){const angle=-2*Math.PI/size;for(let base=0;base<n;base+=size)for(let k=0;k<size/2;k++){const c=Math.cos(angle*k),s=Math.sin(angle*k),a=base+k,b=a+size/2,tr=c*re[b]-s*im[b],ti=s*re[b]+c*im[b];re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;}}
 const fs=1/dt,bins=Array.from({length:n/2+1},(_,k)=>{const amplitude=Math.hypot(re[k],im[k])*(k===0||k===n/2?1:2)/gain*scale;return {frequency:k*fs/n,amplitude,db:amplitude>0?20*Math.log10(amplitude):-Infinity};});
 // DC leakage is a window lobe, not another signal. Isolate AC for peak selection
 // while retaining the original one-sided DFT bins for display and export.
 const uniform=k=>Math.hypot(re[k],im[k])/gain;
 const candidates=[];for(let k=1;k<bins.length;k++)if(uniform(k)>=uniform(k-1)&&(k===bins.length-1||uniform(k)>=uniform(k+1)))candidates.push(k);
 let peak=candidates[0]||1;for(const k of candidates)if(bins[k].amplitude>bins[peak].amplitude)peak=k;
 const log=k=>Math.log(uniform(k)||Number.MIN_VALUE);
 let shift=0;if(peak>0&&peak<bins.length-1){const a=log(peak-1),b=log(peak),c=log(peak+1);shift=Math.max(-.5,Math.min(.5,.5*(a-c)/(a-2*b+c)||0));}
 const corrected=peak>0&&peak<bins.length-1?bins[peak].amplitude*Math.exp(-.25*(log(peak-1)-log(peak+1))*shift):bins[peak].amplitude;
 let dominant={frequency:bins[peak].amplitude===0?0:(peak+shift)*fs/n,amplitude:corrected};
 if(!removeDC){const ac=spectrum(samples.map((_,i)=>ts[0]+i*dt),samples,{window,removeDC:true}).peak,dc=Math.abs(samples.reduce((s,v)=>s+v,0)/count);dominant=dc>=ac.amplitude?{frequency:0,amplitude:bins[0].amplitude}:ac;}
 return {bins,fs,nyquist:fs/2,sampleCount:count,fftSize:n,binWidth:fs/n,recordResolution:fs/count,resampled,peak:dominant};
}
