const sourceTypes=['ac','pulse','clock','funcgen','threephase'],converters=['buckreg','boostreg','uc3842','tl494','sg3525','offline'];
export const maximumCaptureSteps=64000;
const DEFAULT_DURATION=.02;
/** `exact`: the duration was asked for as it is, even if it is the usual one. */
export function samplingPlan(project,{duration=DEFAULT_DURATION,steps=400,timePerDiv=null,mode='transient',spectrum=false,exact=false}={}){
 if(!Number.isFinite(duration)||duration<=0||duration>10)throw Error('La duración debe estar entre 0 y 10 segundos.');
 if(!Number.isInteger(steps)||steps<2||steps>2000)throw Error('Usá entre 2 y 2000 muestras.');
 if(mode==='dc')return {duration,steps,frequency:0,adjusted:false};
 const frequency=Math.max(0,...project.components.filter(c=>sourceTypes.includes(c.type)).map(c=>c.frequency||100));
 let span=timePerDiv===null?duration:timePerDiv*10;
 if(!Number.isFinite(span)||span<=0||span>10)throw Error('La base temporal debe mostrar una ventana de hasta 10 segundos.');
 const requestedSpan=span;let adjusted=false;
 // A spectrum needs a longer record than the time view's four-cycle preview.
 if(spectrum&&timePerDiv===null&&frequency){span=Math.min(10,32/frequency);return {duration:span,steps:2000,frequency,adjusted:span!==requestedSpan,requestedSpan,timePerDiv:span/10,spectral:true};}
 // Four cycles make a good first view of a fast source, but a duration that was chosen stays:
 // the start of a drive lasts much longer than its carrier.
 if(frequency&&span*frequency*64>2000&&timePerDiv===null&&duration===DEFAULT_DURATION&&!exact){span=4/frequency;adjusted=true;}
 // The noise from outside sets the detail, not the time that is looked at.
 const outside=Math.max(0,...project.components.filter(c=>c.type==='emi'&&![1,2].includes(c.kind)).map(c=>c.frequency||0));
 // Whoever asks for a time and reads numbers, not a drawing, needs to see every cycle of a converter.
 const pace=exact?Math.max(0,...project.components.filter(c=>converters.includes(c.type)).map(c=>c.frequency||0)):0;
 const count=Math.max(steps,Math.ceil(span*frequency*64),Math.min(maximumCaptureSteps,Math.ceil(span*pace*16)),Math.min(maximumCaptureSteps,Math.ceil(span*outside*10)),64);
 const captureLimit=Math.min(maximumCaptureSteps,Math.max(2000,Math.floor(300000/Math.max(1,project.components.length))));
 // Sixteen samples per cycle still draw its shape.
 const limited=count>captureLimit&&captureLimit<Math.max(16*span*frequency,8*span*pace);
 return {duration:span,steps:Math.min(captureLimit,count),frequency,adjusted,limited,requestedSpan,timePerDiv:span/10,
  ...(limited?{resolutionWarning:'Resolución temporal limitada: reducí s/div para distinguir los pulsos rápidos. La velocidad de dibujo se cambia en Simulación.'}:{})};
}
export function niceDivision(v){
 if(!(v>0))return 1;
 const decade=10**Math.floor(Math.log10(v));
 return ([1,2,2.5,5,10].find(n=>n*decade>=v*(1-1e-12))||10)*decade;
}
export function channelRange(values,voltsPerDiv=null,offset=0){
 if(voltsPerDiv!==null){if(!Number.isFinite(voltsPerDiv)||voltsPerDiv<=0||!Number.isFinite(offset))throw Error('Escala vertical inválida');return {min:offset-voltsPerDiv*2,max:offset+voltsPerDiv*2,voltsPerDiv};}
 let rawLo=0,rawHi=0;for(const value of values){rawLo=Math.min(rawLo,value);rawHi=Math.max(rawHi,value);}const noise=Math.max(Math.abs(rawLo),Math.abs(rawHi))*1e-6;
 const lo=Math.abs(rawLo)<=noise?0:rawLo,hi=Math.abs(rawHi)<=noise?0:rawHi;
 // Leave space for the stroke at peaks, including exact engineering steps.
 // The zero goes on one of the three lines: the middle, unless the signal is much larger to one side.
 const bipolar=lo<0&&hi>0,scale=below=>niceDivision(Math.max(-lo*1.1/below,hi*1.1/(4-below),1e-6));
 let below=bipolar?2:lo<0?3:1,division=scale(below);if(bipolar)for(const other of [1,3])if(scale(other)<division*.999){below=other;division=scale(other);}
 return {min:-below*division,max:(4-below)*division,voltsPerDiv:division};
}
