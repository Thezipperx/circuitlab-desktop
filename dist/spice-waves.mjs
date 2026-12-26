// The signals of the independent sources, as SPICE writes them and as the sources of CircuitLab Studio have them.
import {parseValue} from './values.mjs';
import {parsePwl,sourceLevel} from './sources.mjs';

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
 pulse(list,number,end){const [low=0,high=low,delay=0,rise=0,fall=0,width,period,count=0]=numbers(list,number);return {form:'pulse',low,high,delay,rise,fall,width:width||Infinity,period:period||Infinity,count,end};},
 exp(list,number,end){const step=end/50,[low=0,high=0,rise=0,riseTime,fall,fallTime]=numbers(list,number);return {form:'exp',low,high,rise,riseTime:riseTime||step,fall:fall??rise+step,fallTime:fallTime||step};},
 sffm(list,number,end){const [offset=0,amplitude=0,frequency,index=0,signal]=numbers(list,number);return {form:'fm',offset,amplitude,frequency:frequency||1/end,index,signal:signal||1/end};},
 // Its order changed between versions of ngspice: before it was scale, offset, signal, carrier and delay.
 am(list,number,end){const n=numbers(list,number);if(n.length>5||n[4]>=1){const [offset=0,carrier=0,depth=0,signal,frequency]=n;return {form:'am',offset,carrier,depth,signal,frequency};}const [scale=0,offset=0,signal,frequency]=n;if(n[4])throw Error('una modulación AM con retardo no se puede importar.');return {form:'am',offset:0,carrier:scale*offset,depth:scale,signal:signal||1/end,frequency:frequency||1/end};},
 trnoise(list,number){const [size=0,step=0,,flicker=0]=numbers(list,number);if(!(step>0)||flicker)throw Error('ese ruido no se puede importar.');return {form:'noise',normal:true,size,step,offset:0};},
 trrandom(list,number){const [kind=1,step=0,,size=1,offset=0]=numbers(list,number);if(!(step>0)||![1,2].includes(kind))throw Error('ese ruido no se puede importar.');return {form:'noise',normal:kind===2,size,step,offset};},
 pwl(list,number,end){
  const words=[...list],points=[];let repeat=null,times=Infinity,delay=0;
  if(/^file$/i.test(words[0]?.key||words[0]))throw Error('sus puntos están en otro archivo.');
  if(/^repeat$/i.test(words[0])){words.shift();repeat=0;if(/^for$/i.test(words.shift()))times=number(words.shift());}
  while(typeof words[0]==='string'&&!/^endrepeat$/i.test(words[0])){const said=words.shift();let t=number(said);const v=number(words.shift()),last=points.at(-1);if(last&&t<=last[0]&&said[0]==='+')t+=last[0];points.push([t,v]);}
  for(const w of words)if(w.key==='r'||w.key==='repeat'){const from=number(w.value);if(from>=0)repeat=from;}else if(w.key==='td')delay=number(w.value);
  if(!points.length)throw Error('la fuente PWL no trae puntos.');
  // Two values at the same instant are a jump: it takes next to nothing.
  for(let i=1;i<points.length;i++)if(!(points[i][0]>points[i-1][0])){if(points[i][0]<points[i-1][0]-1e-12*Math.abs(points[i-1][0]))throw Error('los tiempos de la fuente PWL no están en orden.');points[i][0]=points[i-1][0]+Math.max(1e-15,1e-9*(points.at(-1)[0]-points[0][0]));}
  return {form:'pwl',points,repeat,times,delay,end};
 },
};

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
   if(!w.damping&&w.delay<=0){const fields={value:w.amplitude,offset:w.offset,frequency:w.frequency,phase:tidy(w.phase-360*w.frequency*w.delay)};return {...(current?{type:'isource',waveform:0}:{type:'ac'}),...fields,first:start};}
   const t=w.delay?`max(0,t-${text(w.delay)})`:'t';return {formula:`${text(w.offset)}+${text(w.amplitude)}*${w.damping?`exp(-${text(w.damping)}*${t})*`:''}sin(${text(TURN*w.frequency)}*${t}+${text(w.phase*Math.PI/180)})`,first:start};
  }
  case 'exp':return {formula:`${text(w.low)}+${text(w.high-w.low)}*(1-exp(-max(0,t-${text(w.rise)})/${text(w.riseTime)}))+${text(w.low-w.high)}*(1-exp(-max(0,t-${text(w.fall)})/${text(w.fallTime)}))`,first:w.low};
  case 'fm':return {type:generator,waveform:7,value:w.amplitude,offset:w.offset,frequency:w.frequency,phase:0,modulationDepth:w.index,modulationFrequency:w.signal,first:w.offset};
  case 'am':return w.carrier&&w.depth/w.carrier>=0?{type:generator,waveform:5,value:w.carrier,offset:w.offset,frequency:w.frequency,phase:0,modulationDepth:w.depth/w.carrier,modulationFrequency:w.signal,first:w.offset}:{formula:`${text(w.offset)}+(${text(w.carrier)}+${text(w.depth)}*sin(${text(TURN*w.signal)}*t))*sin(${text(TURN*w.frequency)}*t)`,first:w.offset};
  case 'noise':return {type:generator,waveform:w.normal?8:6,value:w.size,offset:w.offset,frequency:1/(2*w.step),phase:0,first:w.offset,random:true};
  case 'pwl':return pwl(w);
  default:return pulse(w,generator);
 }
}
function pwl({points,repeat,times,delay,end}){
 const first=points[0][1];if(points.length===1||points.every(p=>p[1]===first))return steady(first);
 if(repeat===null)return {points:points.map(([t,v])=>[t+delay,v]),first};
 if(repeat===0&&!delay&&times===Infinity)return {points:points[0][0]>0?[[0,first],...points]:points,repeat:true,first};
 // Only from a point on, or a number of times: written out, as long as the analysis lasts.
 const from=points.findIndex(p=>p[0]>=repeat),period=points.at(-1)[0]-points[from][0],out=points.map(([t,v])=>[t+delay,v]),jump=Math.max(1e-15,1e-9*period);
 for(let n=1;n<times&&out.at(-1)[0]<end&&out.length<MOST_POINTS;n++)for(let i=from;i<points.length;i++){const t=points[i][0]+delay+n*period;if(i===from&&points[i][1]===out.at(-1)[1])continue;out.push([i===from?t+jump:t,points[i][1]]);}
 return {points:out,first,cut:out.at(-1)[0]<end&&out.length>=MOST_POINTS};
}
function pulse({low,high,delay,rise,fall,width,period,count,end},generator){
 if(low===high)return steady(low);
 const once=period===Infinity||count>0,on=width+(rise+fall)/2,whole=rise+width+fall,abrupt=rise+fall<=2e-3*Math.min(width,period-width);
 // The low level lasts until the pulse, also when it is seen as something that was always repeating.
 if(!once&&width<period&&(delay<0||delay<=period-whole*(1-1e-9))){
  if(abrupt){
   if(low===0&&!delay&&generator==='funcgen')return {type:'pulse',value:high,frequency:tidy(1/period),duty:tidy(on/period),first:0};
   return {type:generator,waveform:1,value:tidy((high-low)/2),offset:tidy((high+low)/2),frequency:tidy(1/period),duty:tidy(on/period),phase:tidy(-360*delay/period),first:low};
  }
  if(delay>=0&&delay+whole<=period*(1+1e-9)){const at=[[0,low],[delay,low],[delay+rise,high],[delay+rise+width,high],[delay+whole,low],[period,low]];return {points:growing(at,period),repeat:true,first:low};}
 }
 // One after another, or cut by the next: written out as long as they last.
 const out=[[0,low]],edge=1e-6*Math.min(width,period,1e-3),value=u=>u<=0?low:u<rise?low+(high-low)*u/rise:u<=rise+width?high:u<whole?high+(low-high)*(u-rise-width)/fall:low,pulses=once?count||1:Infinity;
 let n=0,start=delay;if(delay<0){n=Math.floor(-delay/period)||0;start=delay+n*period;if(!Number.isFinite(start))start=delay;out[0][1]=value(-start);}
 const first=out[0][1];
 for(;n<pulses&&start<=end&&out.length<MOST_POINTS;n++,start+=period){for(const [u,v]of [[0,low],[rise||edge,high],[rise+width,high],[whole+(fall?0:edge),low]])if(u<period&&Number.isFinite(u)&&start+u>0)out.push([start+u,v]);if(whole>period&&start+period>0)out.push([start+period-edge,value(period)]);if(!Number.isFinite(period))break;}
 return {points:growing(out,Math.min(period,1)),first,cut:out.length>=MOST_POINTS};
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
 const step=1/(2*(c.frequency||100)),count=Math.ceil(time/step);if(count>2000)return null;const points=[];
 for(let i=0;i<=count;i++){const v=sourceLevel({...c,type:'funcgen'},(i+.5)*step,false);if(i)points.push([i*step,points.at(-1)[1]],[i*step*(1+1e-9),v]);else points.push([0,v]);}
 return points;
}
/** The text of a source after its nodes, or {formula} when SPICE has no signal like it. `time` is how long it is seen. */
export function writeSource(c,time){
 const f=c.frequency||100,period=1/f,a=c.value,o=c.offset||0,turns=(c.phase||0)/360,edge=Math.min(1e-9,period*1e-3),rest=c.dcValue===undefined?'':`DC ${c.dcValue} `,w=2*Math.PI*f,said=v=>({text:rest+v}),flat=v=>said(rest?`PWL(0 ${v} 1 ${v})`:`DC ${v}`);
 const train=(low,high,on,shift)=>on<=0?flat(low):on>=1?flat(high):said(`PULSE(${text(low)} ${text(high)} ${text(wrapped(-shift*period,period))} ${text(edge)} ${text(edge)} ${text(Math.max(edge*1e-3,on*period-edge))} ${text(period)})`);
 const line=(points,repeat)=>said(`PWL(${points.map(([t,v],i)=>(i&&i%6===0?'\n+ ':i?' ':'')+text(t)+' '+text(v)).join('')})${repeat?' r=0':''}`);
 if(c.type==='ac')return said(`SIN(${o} ${a} ${f} 0 0 ${c.phase||0})`);
 if(c.type==='pulse'||c.type==='clock')return train(0,a,c.duty??.5,0);
 const listed=add=>{const points=parsePwl(c.points).map(([t,v])=>[t,v+add]);return line(c.repeat&&points[0][0]>0?[[0,points[0][1]],...points]:points,!!c.repeat);};
 if(c.type==='pwl')return listed(0);
 switch(c.waveform??0){
  case 1:return train(o-a,o+a,c.duty??.5,turns);
  case 2:return said(`PULSE(${text(o-a)} ${text(o+a)} ${text(wrapped(-(turns+.25)*period,period))} ${text(period/2)} ${text(period/2)} ${text(period*1e-9)} ${text(period)})`);
  case 3:return said(`PULSE(${text(o-a)} ${text(o+a)} ${text(wrapped(-(turns+.5)*period,period))} ${text(period*(1-2e-6))} ${text(period*1e-6)} ${text(period*1e-9)} ${text(period)})`);
  case 4:{const span=c.sweepTime||.01,rate=((c.sweepFrequency||10*f)-f)/span,local=`(time-${text(span)}*floor(time/${text(span)}))`;return {formula:`${text(o)}+${text(a)}*sin(${text(2*Math.PI)}*${local}*(${text(f)}+${text(rate/2)}*${local}))`};}
  case 5:return {formula:`${text(o)}+${text(a)}*(1+${text(c.modulationDepth??.5)}*sin(${text(2*Math.PI*(c.modulationFrequency||f/10))}*time))*sin(${text(w)}*time+${text(2*Math.PI*turns)})`};
  case 7:return {formula:`${text(o)}+${text(a)}*sin(${text(w)}*time+${text(2*Math.PI*turns)}+${text(c.modulationDepth??.5)}*sin(${text(2*Math.PI*(c.modulationFrequency||f/10))}*time))`};
  case 6:case 8:{const points=drawn(c,time);return points?line(points):{...said(`TRRANDOM(${c.waveform===8?2:1} ${text(period/2)} 0 ${a} ${o})`),random:true};}
  case 9:return listed(o);
  default:return said(`SIN(${o} ${a} ${f} 0 0 ${c.phase||0})`);
 }
}
