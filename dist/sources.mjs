// Time-domain stimulus shapes of the function generator.
export const waveSourceTypes=new Set(['funcgen']);
export const waveformNames=['Senoidal','Cuadrada','Triangular','Diente de sierra'];

// `value` is the peak amplitude around `offset`. Phase is in degrees.
export function sourceWaveform(c,time,dc=false){
 const offset=c.offset||0;
 if(dc)return offset;
 const amplitude=c.value,frequency=c.frequency||100,shape=c.waveform??0;
 const cycles=time*frequency+(c.phase||0)/360,position=cycles-Math.floor(cycles);
 switch(shape){
  case 1:return offset+(position<(c.duty??.5)?amplitude:-amplitude);
  case 2:return offset+amplitude*(position<.25?4*position:position<.75?2-4*position:4*position-4);
  case 3:return offset+amplitude*(position<.5?2*position:2*position-2);
  default:return offset+amplitude*Math.sin(2*Math.PI*cycles);
 }
}
