// Keep first, last and extrema in each screen column, so a dense capture
// becomes an envelope instead of skipping narrow pulses or building huge SVGs.
export function traceIndices(times,values,dx){
 if(times.length<2048)return times.map((_,i)=>i);
 const indices=[];let column=null,first=0,last=0,minimum=0,maximum=0;
 const flush=()=>indices.push(...[...new Set([first,minimum,maximum,last])].sort((a,b)=>a-b));
 for(let i=0;i<times.length;i++){
  const next=Math.floor(dx(times[i]));
  if(next!==column){if(column!==null)flush();column=next;first=last=minimum=maximum=i;}
  else{last=i;if(values[i]<values[minimum])minimum=i;if(values[i]>values[maximum])maximum=i;}
 }
 if(column!==null)flush();return indices;
}
// Shape-preserving cubic segments pass through the displayed samples.
export function tracePath(times,values,dx,dy,{linear=false}={}){
 if(!times.length)return '';
 // Where a signal has no value its line stops, and it starts again after that.
 if(values.some(Number.isNaN)){let out='';for(let i=0;i<values.length;){if(Number.isNaN(values[i])){i++;continue;}let end=i;while(end<values.length&&!Number.isNaN(values[end]))end++;out+=tracePath(times.slice(i,end),values.slice(i,end),dx,dy,{linear});i=end;}return out;}
 const indices=traceIndices(times,values,dx);
 if(indices.length<times.length){times=indices.map(i=>times[i]);values=indices.map(i=>values[i]);linear=true;}
 const f=v=>Number(v.toFixed(4)),point=i=>`${f(dx(times[i]))} ${f(dy(values[i]))}`;
 let d='M'+point(0);if(times.length===1)return d;
 if(linear)return d+times.slice(1).map((_,j)=>'L'+point(j+1)).join('');
 const slopes=times.slice(1).map((t,i)=>(values[i+1]-values[i])/(t-times[i])),m=times.map((_,i)=>{
  if(i===0)return slopes[0];if(i===times.length-1)return slopes.at(-1);
  // Two samples of the same instant have no slope between them, nor do they lend one to their neighbours.
  const a=slopes[i-1],b=slopes[i];if(!Number.isFinite(a)||!Number.isFinite(b)||a*b<=0)return 0;
  const h0=times[i]-times[i-1],h1=times[i+1]-times[i],w0=2*h1+h0,w1=h1+2*h0;
  return (w0+w1)/(w0/a+w1/b);
 });
 for(let i=0;i<slopes.length;i++){
  const h=times[i+1]-times[i],s=slopes[i];
  if(!Number.isFinite(s)||h<=0){d+='L'+point(i+1);continue;}
  // Bound tangents so even irregular records and sharp edges cannot overshoot.
  let a=s?m[i]/s:0,b=s?m[i+1]/s:0;const norm=Math.hypot(a,b);if(norm>3){a*=3/norm;b*=3/norm;}
  d+=`C${f(dx(times[i]+h/3))} ${f(dy(values[i]+a*s*h/3))} ${f(dx(times[i+1]-h/3))} ${f(dy(values[i+1]-b*s*h/3))} ${point(i+1)}`;
 }
 return d;
}
