// The signals of the independent sources, as SPICE writes them and as the sources of CircuitLab Studio have them.
import {parseValue} from './values.mjs';
import {parsePwl,sourceLevel} from './sources.mjs';
import {compileExpression} from './expression.mjs';

const TURN=2*Math.PI,tidy=v=>Number(v.toPrecision(15)),text=v=>String(tidy(v));
// "500u" instead of 0.0005, as long as it is exactly the same number.
const SHORT=[[1,''],[1e-3,'m'],[1e-6,'u'],[1e-9,'n'],[1e-12,'p'],[1e3,'k']];
const brief=v=>{let best=text(v);if(best.length>3)for(const [scale,suffix]of SHORT){const shown=text(v/scale)+suffix;if(shown.length<best.length&&!/e/.test(shown)&&parseValue(shown)===v)best=shown;}return best;};
const pairs=points=>points.map(([t,v])=>brief(t)+' '+brief(v)).join(', ');
const FUNCTIONS=new Set(['sin','sine','pulse','pwl','exp','sffm','am','trnoise','trrandom']),KINDS=new Set(['dc','ac','acmag','distof1','distof2']),MOST_POINTS=20000;

/** What the words of a source say: {dc, wave}. `end` is how long the analysis lasts, for what is left out. */
export function readSource(words,number,end){
 let dc,wave=null;const said=words.flatMap(w=>typeof w==='string'?[w]:['dc','ac','acmag'].includes(w.key)?[w.key,w.value]:[w]);
 for(let i=0;i<said.length;i++){
  const word=said[i];if(typeof word!=='string')continue;const name=word.toLowerCase();
  if(name==='dc'){dc=number(said[++i]);continue;}
  // The stimulus of an analysis in frequency is chosen when it is asked for.
  const rest=[];if(KINDS.has(name)||FUNCTIONS.has(name))while(i+1<said.length&&!(typeof said[i+1]==='string'&&(KINDS.has(said[i+1].toLowerCase())||FUNCTIONS.has(said[i+1].toLowerCase()))))rest.push(said[++i]);
  if(KINDS.has(name))continue;if(FUNCTIONS.has(name)){wave=read[name==='sine'?'sin':name](rest,number,end);continue;}
  if(dc===undefined){dc=number(word);continue;}throw Error(`no se entiende «${word}» en la fuente.`);
 }
 return {dc:dc??(wave?undefined:0),wave};
}
const numbers=(list,number)=>{const out=[];for(const w of list){if(typeof w!=='string')break;out.push(number(w));}return out;};
const read={
 sin(list,number,end){const [offset=0,amplitude=0,frequency,delay=0,damping=0,phase=0]=numbers(list,number);return {form:'sin',offset,amplitude,frequency:frequency||1/end,delay,damping,phase};},
 pulse(list,number,end){const [low=0,high=low,delay=0,rise=0,fall=0,width,period,count=0]=numbers(list,number);return {form:'pulse',low,high,delay,rise,fall,width:width===0&&!(rise+fall>0)?Infinity:width??Infinity,period:period||Infinity,count,end};},
 exp(list,number,end){const step=end/50,[low=0,high=0,rise=0,riseTime,fall,fallTime]=numbers(list,number);return {form:'exp',low,high,rise,riseTime:riseTime||step,fall:fall??rise+step,fallTime:fallTime||step};},
 sffm(list,number,end){const [offset=0,amplitude=0,frequency,index=0,signal]=numbers(list,number);return {form:'fm',offset,amplitude,frequency:frequency||1/end,index,signal:signal||1/end};},
 // Its order changed between versions of ngspice: before it was scale, offset, signal, carrier and delay.
 am(list,number,end){const n=numbers(list,number);if(n.length>5||n[4]>=1){const [offset=0,carrier=0,depth=0,signal,frequency,delay=0,turned=0,phase=0]=n;return {form:'am',offset,carrier,depth,signal:signal||5/end,frequency:frequency||500/end,delay,turned,phase};}const [scale=0,offset=0,signal,frequency,delay=0]=n;return {form:'am',offset:0,carrier:scale*offset,depth:scale,signal:signal||1/end,frequency:frequency||1/end,delay,turned:0,phase:0};},
 trnoise(list,number){const [size=0,step=0,,flicker=0]=numbers(list,number);if(!(step>0)||flicker)throw Error('ese ruido no se puede importar.');return {form:'noise',normal:true,size,step,offset:0};},
 trrandom(list,number){const [kind=1,step=0,,size=1,offset=0]=numbers(list,number);if(!(step>0)||![1,2].includes(kind))throw Error('ese ruido no se puede importar.');return {form:'noise',normal:kind===2,size,step,offset};},
 pwl(list,number,end){
  const words=[...list],points=[];let repeat=null,times=Infinity,delay=0;
  if(/^file$/i.test(words[0]?.key||words[0]))throw Error('sus puntos están en otro archivo.');
  if(/^repeat$/i.test(words[0])){words.shift();repeat=0;if(/^for$/i.test(words.shift()))times=number(words.shift());}
  while(typeof words[0]==='string'&&!/^endrepeat$/i.test(words[0])){const said=words.shift();let t=number(said);const v=number(words.shift()),last=points.at(-1);if(last&&said[0]==='+')t+=last[0];points.push([t,v]);}
  for(const w of words)if(w.key==='r'||w.key==='repeat'){const from=number(w.value);if(from>=0)repeat=from;}else if(w.key==='td')delay=number(w.value);
  if(!points.length)throw Error('la fuente PWL no trae puntos.');
  // Two values at the same instant are a jump: it takes next to nothing.
  for(let i=1;i<points.length;i++)if(!(points[i][0]>points[i-1][0])){if(points[i][0]<points[i-1][0]-1e-12*Math.abs(points[i-1][0]))throw Error('los tiempos de la fuente PWL no están en orden.');points[i][0]=points[i-1][0]+Math.max(1e-15,1e-9*(points.at(-1)[0]-points[0][0]));}
  return {form:'pwl',points,repeat,times,delay,end};
 },
};

/** The same signal, so many times as large. */
export function timesWave({dc,wave},k){
 if(k===1)return {dc,wave};const sized={sin:['offset','amplitude'],pulse:['low','high'],exp:['low','high'],fm:['offset','amplitude'],am:['offset','carrier','depth'],noise:['size','offset']}[wave?.form]||[],out=wave&&{...wave};
 for(const key of sized)out[key]*=k;if(wave?.form==='pwl')out.points=wave.points.map(([t,v])=>[t,v*k]);return {dc:dc===undefined?dc:dc*k,wave:out};
}

/** The parts that a signal takes: {type, …fields}, or {formula} when only a source by formula can do it. */
export function sourceParts({dc,wave},current){
 if(!wave)return {type:current?'current':'dc',value:dc};
 const {first,points,repeat,...made}=shape(wave,current);if(points?.length===1){if(dc===undefined||dc===first)return {type:current?'current':'dc',value:first};points.push([1,first]);}
 const out=points?{...made,type:current?'isource':'pwl',value:0,...(current?{waveform:9,offset:0}:{}),points:pairs(points),repeat:repeat?1:0}:made;
 // At rest SPICE takes the direct value and, if there is none, the signal at the first instant.
 const rest=dc??first,ours=out.formula?first:sourceLevel({...out,type:out.type==='isource'?'funcgen':out.type},0,true);if(Math.abs(ours-rest)>1e-12*Math.max(Math.abs(rest),Math.abs(ours)))out.dcValue=tidy(rest);
 return out;
}
const steady=value=>({points:[[0,value]],first:value});
function shape(w,current){
 const generator=current?'isource':'funcgen';
 switch(w.form){
  case 'sin':{
   const start=w.offset+w.amplitude*Math.sin(w.phase*Math.PI/180);if(!w.amplitude)return steady(w.offset);
   if(!w.damping)return {...(current?{type:'isource',waveform:0}:{type:'ac'}),value:w.amplitude,offset:w.offset,frequency:w.frequency,phase:tidy(w.phase-360*w.frequency*Math.min(0,w.delay)),...(w.delay>0?{delay:w.delay}:{}),first:start};
   const t=w.delay?`max(0,t-${text(w.delay)})`:'t';return {formula:`${text(w.offset)}+${text(w.amplitude)}*exp(-${text(w.damping)}*${t})*sin(${text(TURN*w.frequency)}*${t}+${text(w.phase*Math.PI/180)})`,first:start};
  }
  case 'exp':return {formula:`${text(w.low)}+${text(w.high-w.low)}*(1-exp(-max(0,t-${text(w.rise)})/${text(w.riseTime)}))+${text(w.low-w.high)}*(1-exp(-max(0,t-${text(w.fall)})/${text(w.fallTime)}))`,first:w.low};
  case 'fm':return {type:generator,waveform:7,value:w.amplitude,offset:w.offset,frequency:w.frequency,phase:0,modulationDepth:w.index,modulationFrequency:w.signal,first:w.offset};
  case 'am':{
   // Until it starts it gives nothing, not even its offset.
   const late=w.delay>0,turn=a=>a?`+${text(a*Math.PI/180)}`:'',t=late?`(t-${text(w.delay)})`:'t';
   if(w.carrier&&w.depth/w.carrier>=0&&!w.turned&&!(late&&(w.offset||w.phase)))return {type:generator,waveform:5,value:w.carrier,offset:w.offset,frequency:w.frequency,phase:tidy(w.phase),modulationDepth:w.depth/w.carrier,modulationFrequency:w.signal,...waiting(w.delay),first:w.offset+w.carrier*Math.sin(w.phase*Math.PI/180)};
   const signal=`${text(w.offset)}+(${text(w.carrier)}+${text(w.depth)}*sin(${text(TURN*w.signal)}*${t}${turn(w.turned)}))*sin(${text(TURN*w.frequency)}*${t}${turn(w.phase)})`;
   return {formula:late?`if(t<${text(w.delay)},0,${signal})`:signal,first:late?0:w.offset+(w.carrier+w.depth*Math.sin(w.turned*Math.PI/180))*Math.sin(w.phase*Math.PI/180)};
  }
  case 'noise':return {type:generator,waveform:w.normal?8:6,value:w.size,offset:w.offset,frequency:1/(2*w.step),phase:0,first:w.offset,random:true};
  case 'pwl':return pwl(w);
  default:return pulse(w,generator);
 }
}
const waiting=delay=>delay>0?{delay}:{};
function pwl({points,repeat,times,delay,end}){
 const first=points[0][1];if(points.length===1||points.every(p=>p[1]===first))return steady(first);
 if(repeat===null)return {points,first,...waiting(delay)};
 // From its last point on there is nothing to repeat.
 if(!(repeat<points.at(-1)[0]))return {points,first,once:true,...waiting(delay)};
 // What comes before the part that is repeated is a wait if nothing moves in it.
 const from=points.findIndex(p=>p[0]>=repeat),start=points[from][0];
 if(times===Infinity&&points.slice(0,from+1).every(p=>p[1]===first)){const own=points.slice(from).map(([t,v])=>[tidy(t-start),v]);return {points:repeat===0&&start>0?[[0,first],...points]:own,repeat:true,first,...waiting(tidy(delay+(repeat===0?0:start)))};}
 // Only from a point on, or a number of times: written out, as long as the analysis lasts.
 const period=points.at(-1)[0]-start,out=points.map(([t,v])=>[t+delay,v]),jump=Math.max(1e-15,1e-9*period);
 for(let n=1;n<times&&out.at(-1)[0]<end&&out.length<MOST_POINTS;n++)for(let i=from;i<points.length;i++){const t=points[i][0]+delay+n*period;if(i===from&&points[i][1]===out.at(-1)[1])continue;out.push([i===from?t+jump:t,points[i][1]]);}
 return {points:out,first,cut:times===Infinity||out.length>=MOST_POINTS};
}
function pulse({low,high,delay,rise,fall,width,period,count},generator){
 if(low===high)return steady(low);
 const on=width+(rise+fall)/2,whole=rise+width+fall,abrupt=rise+fall<=2e-3*Math.min(width,period-width),edge=1e-6*Math.min(width||Infinity,period,1e-3),back=period<Infinity?Math.max(0,-delay)%period:Math.max(0,-delay);
 const value=u=>u<=0?low:u<rise?low+(high-low)*u/rise:u<=rise+width?high:u<whole?high+(low-high)*(u-rise-width)/fall:low,first=back?value(back):low;
 if(period<Infinity&&!(count>0)){
  if(abrupt&&width<period){
   if(low===0&&!back&&generator==='funcgen')return {type:'pulse',value:high,frequency:tidy(1/period),duty:tidy(on/period),...waiting(delay),first};
   return {type:generator,waveform:1,value:tidy((high-low)/2),offset:tidy((high+low)/2),frequency:tidy(1/period),duty:tidy(on/period),phase:tidy(360*back/period),...waiting(delay),first};
  }
  // One period, from the point of it where the signal starts.
  const corners=[0,rise||edge,rise+width,whole+(fall?0:edge)].filter(u=>u<period),turned=[...new Set(corners.map(u=>(u-back+period)%period))].filter(t=>t>0).sort((a,b)=>a-b),at=t=>value((t+back)%period||(back?0:t));
  return {points:growing([[0,first],...turned.map(t=>[t,at(t)]),[period,back?first:value(period)]],period),repeat:true,...waiting(delay),first};
 }
 // One, or a few.
 const out=[[0,first]];for(let n=0;n<(count||1)&&out.length<MOST_POINTS;n++){const start=n*period||0;for(const [u,v]of [[0,low],[rise||edge,high],[rise+width,high],[whole+(fall?0:edge),low]])if(u<period&&Number.isFinite(u)&&start+u-back>0)out.push([start+u-back,v]);}
 return {points:growing(out,Math.min(period,1)),...waiting(delay),first,cut:out.length>=MOST_POINTS};
}
/** A formula drawn with straight lines for as long as the analysis lasts, or null when it moves too much for that. */
export function drawnFormula(formula,end){
 const compiled=compileExpression(formula,['v1','v2','t']),at=t=>compiled({v1:0,v2:0,t}),start=Array.from({length:65},(_,i)=>end*i/64).map(t=>[t,at(t)]),height=Math.max(...start.map(p=>Math.abs(p[1])),1e-12),points=[start[0]];
 const close=(a,b)=>[.25,.5,.75].every(k=>{const t=a[0]+(b[0]-a[0])*k;return Math.abs(at(t)-(a[1]+(b[1]-a[1])*k))<=5e-4*height;});
 const follow=(a,b,deep)=>{if(points.length>4000)return;if(deep>16||close(a,b)){points.push(b);return;}const t=(a[0]+b[0])/2,middle=[t,at(t)];follow(a,middle,deep+1);follow(middle,b,deep+1);};
 for(let i=1;i<start.length;i++)follow(start[i-1],start[i],0);
 return points.length>4000||points.some(p=>!Number.isFinite(p[1]))?null:pairs(points);
}
/** The points in order, without those that say nothing new. */
function growing(points,span){
 const out=[];for(const [t,v]of points){const last=out.at(-1);if(last&&t<=last[0]+1e-15){if(v===last[1])continue;out.push([last[0]+Math.max(1e-15,1e-9*span),v]);}else out.push([tidy(t),v]);}
 return out.filter((p,i)=>!i||i===out.length-1||p[1]!==out[i-1][1]||p[1]!==out[i+1][1]);
}

// ---- from CircuitLab Studio to SPICE -----------------------------------------------------------------------
const wrapped=(shift,period)=>{const t=shift%period;return t>0?t-period:t;};
/** Signals that are noise: the values that the simulation uses, one after the other. */
function drawn(c,time){
 const step=1/(2*(c.frequency||100)),wait=c.delay||0,count=Math.ceil((time-wait)/step);if(count>2000)return null;const points=[];
 for(let i=0;i<=Math.max(0,count);i++){const v=sourceLevel({...c,type:'funcgen',delay:0},(i+.5)*step,false),t=wait+i*step;if(i)points.push([t,points.at(-1)[1]],[t+step*1e-9,v]);else points.push([0,v]);}
 return points;
}
/** The text of a source after its nodes, or {formula} when SPICE has no signal like it. `time` is how long it is seen. */
export function writeSource(c,time){
 const f=c.frequency||100,period=1/f,a=c.value,o=c.offset||0,turns=(c.phase||0)/360,wait=c.delay>0?c.delay:0,now=wait?`max(0,time-${text(wait)})`:'time',edge=Math.min(1e-9,period*1e-3),rest=c.dcValue===undefined?'':`DC ${c.dcValue} `,w=2*Math.PI*f,said=v=>({text:rest+v}),flat=v=>said(rest?`PWL(0 ${v} 1 ${v})`:`DC ${v}`);
 const train=(low,high,on,shift)=>on<=0?flat(low):on>=1?flat(high):said(`PULSE(${text(low)} ${text(high)} ${text(wait||wrapped(-shift*period,period))} ${text(edge)} ${text(edge)} ${text(Math.max(edge*1e-3,on*period-edge))} ${text(period)})`);
 const line=(points,repeat)=>said(`PWL(${points.map(([t,v],i)=>(i&&i%6===0?'\n+ ':i?' ':'')+text(t)+' '+text(v)).join('')})${repeat===undefined||repeat===null?'':' r='+text(repeat)}`);
 const sine=()=>said(`SIN(${o} ${a} ${f} ${wait} 0 ${c.phase||0})`);if(c.type==='ac')return sine();
 if(c.type==='pulse'||c.type==='clock')return train(0,a,c.duty??.5,0);
 // After a wait, what is repeated goes from there on.
 const listed=add=>{let points=parsePwl(c.points).map(([t,v])=>[t,v+add]);if(c.repeat&&points[0][0]>0)points=[[0,points[0][1]],...points];return wait?line([[0,points[0][1]],...points.map(([t,v])=>[t+wait,v])],c.repeat?wait:null):line(points,c.repeat?0:null);};
 if(c.type==='pwl')return listed(0);
 switch(c.waveform??0){
  case 1:if(wait&&turns%1)return {formula:`${text(o)}+${text(a)}*(${text(f)}*${now}+${text(turns)}-floor(${text(f)}*${now}+${text(turns)})<${c.duty??.5} ? 1 : (-1))`};return train(o-a,o+a,c.duty??.5,turns);
  // A ramp that waits does it at its middle, and a train of SPICE at its lowest point.
  case 2:if(wait){const x=`(${text(f)}*${now}+${text(turns+.25)})`;return {formula:`${text(o)}+${text(a)}*(1-4*abs(${x}-floor(${x})-0.5))`};}return said(`PULSE(${text(o-a)} ${text(o+a)} ${text(wrapped(-(turns+.25)*period,period))} ${text(period/2)} ${text(period/2)} ${text(period*1e-9)} ${text(period)})`);
  case 3:if(wait){const x=`(${text(f)}*${now}+${text(turns+.5)})`;return {formula:`${text(o)}+${text(a)}*(2*(${x}-floor(${x}))-1)`};}return said(`PULSE(${text(o-a)} ${text(o+a)} ${text(wrapped(-(turns+.5)*period,period))} ${text(period*(1-2e-6))} ${text(period*1e-6)} ${text(period*1e-9)} ${text(period)})`);
  case 4:{const span=c.sweepTime||.01,rate=((c.sweepFrequency||10*f)-f)/span,local=`(${now}-${text(span)}*floor(${now}/${text(span)}))`;return {formula:`${text(o)}+${text(a)}*sin(${text(2*Math.PI)}*${local}*(${text(f)}+${text(rate/2)}*${local}))`};}
  case 5:return {formula:`${text(o)}+${text(a)}*(1+${text(c.modulationDepth??.5)}*sin(${text(2*Math.PI*(c.modulationFrequency||f/10))}*${now}))*sin(${text(w)}*${now}+${text(2*Math.PI*turns)})`};
  case 7:return {formula:`${text(o)}+${text(a)}*sin(${text(w)}*${now}+${text(2*Math.PI*turns)}+${text(c.modulationDepth??.5)}*sin(${text(2*Math.PI*(c.modulationFrequency||f/10))}*${now}))`};
  case 6:case 8:{const points=drawn(c,time);return points?line(points):{...said(`TRRANDOM(${c.waveform===8?2:1} ${text(period/2)} 0 ${a} ${o})`),random:true};}
  case 9:return listed(o);
  default:return sine();
 }
}
