import {answer,complete} from './device-core.mjs';
import {modelDefaults} from './model-definitions.mjs';

const types=new Set(['dff','counter','mux','display','seven','adc','dac']);
const digitMasks=[0x3f,0x06,0x5b,0x4f,0x66,0x6d,0x7d,0x07,0x7f,0x6f];
const code4=value=>Number.isInteger(value)?Math.max(0,Math.min(15,value)):0;
const nominal=d=>Number.isFinite(d.c.value)?Math.max(0,d.c.value):5;
// These have an implicit supply, always the same: only their inputs count.
const high=(d,pin,ground,rail)=>rail>0&&d.over(pin,ground,rail/2);
const bits=code=>Array.from({length:4},(_,i)=>!!(code&(1<<i)));
const readCode=(d,pins,ground,rail)=>pins.reduce((code,pin,i)=>code+(high(d,pin,ground,rail)?1<<i:0),0);
const input=(d,pins,ground)=>pins.forEach(pin=>d.input(pin,ground));
// Sample all synchronous inputs from the common pre-event network solution.
// Physical output voltages/conductances continue to use the Newton candidate.
const sampledDiff=(d,p,n)=>{const v=d.sampleV||d.v;return (p<0?0:v[p]||0)-(n<0?0:v[n]||0);};
const sampledHigh=(d,p,n,rail)=>rail>0&&d.saw(p,n,rail/2);

// An unpowered explicit-supply output is high impedance, with finite leakage.
function output(d,pin,ground,value,powered,supply=null,control=null){
 if(!powered){d.input(pin,ground);return;}
 if(supply===null){d.output(pin,ground,value,null,d.c.outputResistance);return;}
 // Explicit supply outputs stamp their dependence on VCC/VREF into Newton's
 // matrix. Reading that voltage as a fixed emf makes weak supplies oscillate.
 const g=1/d.c.outputResistance,gain=control?.gain||0,reference=control?.pin??ground;
 const offset=value-gain*d.diff(reference,ground);
 d.branch(pin,ground,g,offset);
 if(gain)d.coupled(pin,ground,reference,ground,-g*gain);
 if(d.diff(pin,ground)<value){
  if(offset)d.current(supply,ground,g*offset);
  if(gain)d.coupled(supply,ground,reference,ground,g*gain);
  d.coupled(supply,ground,pin,ground,-g);
 }
}
function clock(d,pin,ground,rail){
 const level=sampledHigh(d,pin,ground,rail);
 // Recording the initial level prevents startup HIGH from inventing an edge.
 const rising=!d.dc&&!d.holdSequential&&d.prior.powered!==false&&d.prior.clock===false&&level;
 d.next.clock=level;
 return {level,rising};
}

function dff(d){
 const ground=7,supply=6,rail=Math.max(0,d.diff(supply,ground)),sampleRail=Math.max(0,sampledDiff(d,supply,ground)),powered=sampleRail>0;
 input(d,[0,1,2,3,supply],ground);
 const edge=clock(d,1,ground,sampleRail),activeHigh=!!d.c.asyncActiveHigh,preset=powered&&sampledHigh(d,2,ground,sampleRail)===activeHigh,clear=powered&&sampledHigh(d,3,ground,sampleRail)===activeHigh;
 let q=d.prior.q===true||d.prior.q===1;
 if(!d.holdSequential){if(!powered||clear)q=false;else if(preset)q=true;else if(edge.rising)q=sampledHigh(d,0,ground,sampleRail);}
 d.next.q=q;d.next.powered=powered;
 output(d,4,ground,q?rail:0,powered,supply,{pin:supply,gain:q?1:0});
 output(d,5,ground,q?0:rail,powered,supply,{pin:supply,gain:q?0:1});
 d.voltage={p:4,n:ground};d.currentPin=supply;
 d.meta={powered,implicitSupply:false,supplyVoltage:rail,q,qBar:powered&&!q,clock:edge.level,risingEdge:edge.rising,preset,clear,conflict:preset&&clear};
}

function counter(d){
 const ground=3,rail=nominal(d),powered=rail>0;
 input(d,[0,1,2],ground);
 const edge=clock(d,0,ground,rail),reset=powered&&sampledHigh(d,1,ground,rail),enabled=powered&&sampledHigh(d,2,ground,rail);
 let count=code4(d.prior.count);
 if(!d.holdSequential){if(!powered||reset)count=0;else if(edge.rising&&enabled)count=(count+1)&15;}
 d.next.count=count;d.next.powered=powered;
 const state=bits(count);
 state.forEach((bit,i)=>output(d,4+i,ground,bit?rail:0,powered));
 d.voltage={p:4,n:ground};d.currentPin=4;
 d.meta={powered,implicitSupply:true,supplyVoltage:rail,count,code:count,bits:state,clock:edge.level,risingEdge:edge.rising,reset,enabled};d.steady=2;
}

function mux(d){
 const ground=-1,rail=nominal(d),powered=rail>0;
 input(d,[0,1,2,3,4,5,7],ground);
 const selected=readCode(d,[4,5],ground,rail),enabled=powered&&!high(d,7,ground,rail),bit=enabled&&high(d,selected,ground,rail);
 output(d,6,ground,bit?rail:0,powered);
 d.voltage={p:6,n:ground};d.currentPin=6;
 d.meta={powered,implicitSupply:true,supplyVoltage:rail,selected,enabled,output:bit,outputVoltage:bit?rail:0};d.steady=2;
}

function display(d){
 const ground=-1,threshold=d.c.forwardVoltage,resistance=d.c.segmentResistance,segmentCurrents=[];d.voltage={p:0,n:ground};d.currentPin=0;
 if(d.brief){for(let pin=0;pin<8;pin++)d.diode(pin,ground,threshold,resistance);d.partial=true;return;}
 for(let pin=0;pin<8;pin++){
  d.diode(pin,ground,threshold,resistance);
  segmentCurrents.push(Math.max(0,(d.diff(pin,ground)-threshold)/resistance));
 }
 const brightness=segmentCurrents.map(current=>Math.min(1,current/.01)),segments=segmentCurrents.map(current=>current>0);
 const mask=segments.slice(0,7).reduce((mask,on,i)=>mask+(on?1<<i:0),0),digit=digitMasks.indexOf(mask);
 d.meta={powered:true,passive:true,active:segments.some(Boolean),segments,brightness,segmentCurrents,totalCurrent:segmentCurrents.reduce((sum,current)=>sum+current,0),maxBrightness:Math.max(...brightness),digit:digit<0?null:digit,forwardVoltage:threshold,segmentResistance:resistance};
}

function seven(d){
 const ground=-1,rail=nominal(d),powered=rail>0;
 input(d,[0,1,2,3,4,5],ground);
 const code=readCode(d,[0,1,2,3],ground,rail),blanked=!powered||!high(d,5,ground,rail),lampTest=powered&&!high(d,4,ground,rail);
 const mask=blanked?0:lampTest?0x7f:digitMasks[code]??0;
 const segments=Array.from({length:7},(_,i)=>!!(mask&(1<<i)));
 segments.forEach((on,i)=>output(d,6+i,ground,on?rail:0,powered));
 d.voltage={p:6,n:ground};d.currentPin=6;
 d.meta={powered,implicitSupply:true,supplyVoltage:rail,code,validBCD:code<10,blanked,lampTest,segments};d.steady=2;
}

function adc(d){
 const ground=3,rail=nominal(d),powered=rail>0,reference=sampledDiff(d,1,ground),value=sampledDiff(d,0,ground),referenceValid=reference>0;
 input(d,[0,1,2],ground);
 const edge=clock(d,2,ground,rail);let code=code4(d.prior.code);
 if(!d.holdSequential){if(!powered)code=0;else if(edge.rising&&referenceValid)code=Math.round(15*Math.max(0,Math.min(1,value/reference)));}
 d.next.code=code;d.next.powered=powered;
 const state=bits(code);
 state.forEach((bit,i)=>output(d,4+i,ground,bit?rail:0,powered));
 d.voltage={p:0,n:ground};d.currentPin=0;
 d.meta={powered,implicitSupply:true,supplyVoltage:rail,code,bits:state,clock:edge.level,risingEdge:edge.rising,inputVoltage:value,referenceVoltage:reference,referenceValid,overrange:referenceValid&&(value<0||value>reference),converted:powered&&edge.rising&&referenceValid};d.steady=d.frozen?2:1;
}

function dac(d){
 const ground=6,supply=7,rail=Math.max(0,d.diff(supply,ground)),powered=rail>0,reference=d.diff(5,ground);
 input(d,[0,1,2,3,5,supply],ground);
 const code=powered?readCode(d,[0,1,2,3],ground,rail):0,requested=code*reference/15,value=powered?Math.max(0,Math.min(rail,requested)):0;
 const control=requested>=rail?{pin:supply,gain:1}:{pin:5,gain:requested>0?code/15:0};
 output(d,4,ground,value,powered,supply,control);
 d.voltage={p:4,n:ground};d.currentPin=supply;if(d.brief){d.partial=true;return;}
 d.meta={powered,implicitSupply:false,supplyVoltage:rail,code,bits:bits(code),referenceVoltage:reference,referenceValid:reference>0,outputVoltage:value,clipped:powered&&(requested<0||requested>rail)};
}

const models={dff,counter,mux,display,seven,adc,dac};
export function buildDigital(c,context){
 if(!types.has(c.type))return null;
 const device=answer(complete(c,modelDefaults),context);
 models[c.type](device);
 return device.describe(device.steady);
}
