// What each component had to stand during a capture: extremes, averages and frequencies, terminal by
// terminal. The averages leave out the first half, where the circuit is still starting.
const line=()=>({max:-Infinity,min:Infinity,high:-Infinity,low:Infinity,sum:0,square:0});
function add(q,v,w){if(v>q.max)q.max=v;if(v<q.min)q.min=v;if(w>0){if(v>q.high)q.high=v;if(v<q.low)q.low=v;}q.sum+=v*w;q.square+=v*v*w;}
// `high` and `low` are the extremes once the circuit runs; `max` and `min`, those of the whole capture.
const close=(q,span)=>({max:q.max,min:q.min,high:span?q.high:q.max,low:span?q.low:q.min,peak:Math.max(Math.abs(q.max),Math.abs(q.min)),mean:span?q.sum/span:0,rms:span?Math.sqrt(q.square/span):0});
/** Rising crossings of the middle of a signal, with a quarter of its swing as hysteresis. */
export function rhythm(times,values,from=0){
 let max=-Infinity,min=Infinity;for(let i=from;i<values.length;i++){if(values[i]>max)max=values[i];if(values[i]<min)min=values[i];}
 const swing=max-min,low=min+swing*.35,high=min+swing*.65;let up=null,first=null,last=null,count=0,time=0;
 if(!(swing>0))return {frequency:null,swing:0,count:0};
 for(let i=from;i<values.length;i++){
  if(values[i]>high){if(up===false){count++;first??=times[i];last=times[i];}up=true;}else if(values[i]<low)up=false;
  time=times[i];
 }
 return {frequency:count>1?(count-1)/(last-first):null,swing,count,time};
}
// A capture with two or three cycles has too few of them in its second half: if the signal is still as large,
// the whole capture tells its frequency.
export function lasting(times,values,from){
 const late=rhythm(times,values,from);if(late.frequency||!(late.count>0))return late;const whole=rhythm(times,values,1);
 return late.swing>.6*whole.swing?{...late,frequency:whole.frequency}:late;
}
// The terminals between which a component works, where they are not the first and the last of three.
const ends={vswitch:[2,3],ssr:[2,3],optotriac:[2,3],optocoupler:[0,1],relay:[0,1],regulator:[0,1],regulatorneg:[0,1],threephase:[0,1],opamp:[2,-1]};
/** Measures every component of a transient result. Returns a map by id; empty without a capture. */
export function measureStress(project,result){
 const rows=(result?.series||[]).filter(r=>!r.synthetic&&r.readings),out=new Map();if(rows.length<3)return out;
 const times=rows.map(r=>r.time),n=rows.length,start=times[0],end=times[n-1],half=start+(end-start)/2,from=times.findIndex(t=>t>=half);
 for(const c of project.components){
  const sample=rows[n-1].readings[c.id];if(!sample?.pinVoltages?.length)continue;
  const pins=sample.pinVoltages.length,[one,other]=ends[c.type]||(pins===3?[0,2]:[0,1]),v=Array.from({length:pins},line),i=Array.from({length:pins},line),early=line(),across=line(),control=line(),power=line(),closed=[],wave=new Float64Array(n),flow=new Float64Array(n);let span=0,slope=0,early2=0;
  for(let k=0;k<n;k++){
   const r=rows[k].readings[c.id];if(!r?.pinVoltages)continue;
   const u=r.pinVoltages,q=r.terminalCurrents||[],steady=k>=from,w=steady?((times[Math.min(n-1,k+1)]??end)-times[Math.max(from,k-1)])/2:0;
   const d=(u[one]||0)-(u[other]||0),e=q[one]||0;wave[k]=d;flow[k]=e;
   let p=0;for(let t=0;t<pins;t++){const a=u[t]||0,b=q[t]||0;add(v[t],a,w);add(i[t],b,w);p+=a*b;}
   add(across,d,w);if(pins>2)add(control,(u[1]||0)-(u[2]||0),w); // gate to source, base to emitter
   add(power,p,w);span+=w;if(w>0)closed.push([Math.abs(d),p*w]);
   if(!steady)add(early,Math.abs(e),0);else if(Math.abs(e)>early2)early2=Math.abs(e);
   if(k&&times[k]>times[k-1]){const s=Math.abs(d-wave[k-1])/(times[k]-times[k-1]);if(s>slope)slope=s;}
  }
  // The mean power comes from every step of the calculation: an edge may be over between two samples. What a
  // switch takes while it is closed, with little voltage, tells its conduction from its transitions.
  const spent=k=>{const r=rows[k].readings[c.id];return r?.energy??r?.effect?.energy;},E=spent(n-1)-spent(from),total=close(power,span),reach=.12*Math.max(...closed.map(x=>x[0]),0);
  if(Number.isFinite(E)&&end>times[from])total.mean=E/(end-times[from]);const conduction=span?closed.reduce((sum,[v,e])=>v<=reach?sum+e:sum,0)/span:0;
  // The hottest second: what it took at the start counts too, and fades as the part cools down.
  let warmth=0,hottest=0,past=null;for(let k=0;k<n;k++){const e=spent(k);if(!Number.isFinite(e))continue;if(past){warmth=warmth*Math.exp(past.t-times[k])+Math.max(0,e-past.e);hottest=Math.max(hottest,warmth);}else hottest=warmth=Math.max(0,e);past={t:times[k],e};}
  out.set(c.id,{across:close(across,span),power:total,conduction,hottest,control:close(control,span),pins:v.map(q=>close(q,span)),currents:i.map(q=>close(q,span)),current:close(i[one],span),surge:Math.max(0,early.max),steadyPeak:early2,slope,voltageRhythm:lasting(times,wave,from),currentRhythm:lasting(times,flow,from),wave,flow,times,from});
 }
 return out;
}
// The worst of several parts that will be bought as one: the diodes of a bridge, the switches of an inverter.
const larger=(a,b)=>Math.abs(b)>Math.abs(a)?b:a,both=(a,b)=>({max:Math.max(a.max,b.max),min:Math.min(a.min,b.min),high:Math.max(a.high,b.high),low:Math.min(a.low,b.low),peak:Math.max(a.peak,b.peak),mean:larger(a.mean,b.mean),rms:Math.max(a.rms,b.rms)}),quicker=(a,b)=>(b.frequency||0)>(a.frequency||0)?b:a;
export function worstOf(list){
 return list.reduce((a,b)=>({...(b.current.peak>a.current.peak?b:a),across:both(a.across,b.across),power:both(a.power,b.power),conduction:Math.max(a.conduction,b.conduction),hottest:Math.max(a.hottest,b.hottest),control:both(a.control,b.control),current:both(a.current,b.current),pins:a.pins.map((p,i)=>both(p,b.pins[i])),currents:a.currents.map((p,i)=>both(p,b.currents[i])),surge:Math.max(a.surge,b.surge),steadyPeak:Math.max(a.steadyPeak,b.steadyPeak),slope:Math.max(a.slope,b.slope),voltageRhythm:quicker(a.voltageRhythm,b.voltageRhythm),currentRhythm:quicker(a.currentRhythm,b.currentRhythm)}));
}
/** The share of the time in which a condition on the samples holds, from the second half on. */
export function shareOf(m,test){
 let on=0,span=0;const {times,wave,flow,from}=m;for(let k=Math.max(1,from);k<times.length;k++){const w=times[k]-times[k-1];span+=w;if(test(wave[k],flow[k]))on+=w;}
 return span?on/span:0;
}
