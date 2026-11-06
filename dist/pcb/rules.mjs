// Design rules and net classes, in the terms of a .kicad_pro file so they survive a
// round trip through KiCad. All lengths in mm.
export function defaultRules(){
 return {
  minClearance:.15,minTrackWidth:.15,minViaDiameter:.5,minViaAnnular:.1,minThroughHole:.2,minHoleClearance:.25,minHoleToHole:.25,minEdgeClearance:.3,minTextHeight:.8,minSilkClearance:0,
  classes:[{name:'Default',clearance:.2,trackWidth:.25,viaDiameter:.6,viaDrill:.3,nets:[]}],
  temperatureRise:20,copperOz:1,
 };
}
export function normalizeRules(value){
 const base=defaultRules();
 if(!value||typeof value!=='object')return base;
 const out={...base};
 for(const key of Object.keys(base))if(key!=='classes'&&Number.isFinite(value[key])&&value[key]>=0)out[key]=value[key];
 if(Array.isArray(value.classes)&&value.classes.length){
  out.classes=value.classes.slice(0,32).map((c,i)=>({
   name:typeof c?.name==='string'&&c.name?c.name.slice(0,40):i?`Clase ${i}`:'Default',
   clearance:Number.isFinite(c?.clearance)&&c.clearance>0?c.clearance:.2,trackWidth:Number.isFinite(c?.trackWidth)&&c.trackWidth>0?c.trackWidth:.25,
   viaDiameter:Number.isFinite(c?.viaDiameter)&&c.viaDiameter>0?c.viaDiameter:.6,viaDrill:Number.isFinite(c?.viaDrill)&&c.viaDrill>0?c.viaDrill:.3,
   nets:Array.isArray(c?.nets)?c.nets.filter(n=>typeof n==='string').slice(0,2000):[],
  }));
  if(out.classes[0].name!=='Default')out.classes[0].name='Default';
 }
 return out;
}
export function classOf(rules,net){
 if(net)for(let i=1;i<rules.classes.length;i++)if(rules.classes[i].nets.includes(net))return rules.classes[i];
 return rules.classes[0];
}
export const clearanceBetween=(rules,a,b)=>Math.max(classOf(rules,a).clearance,classOf(rules,b).clearance,rules.minClearance);

// IPC-2221 widths. A in square mils, thickness from the copper weight in oz/ft².
const MIL=.0254;
export function ipcCurrent(widthMm,{oz=1,rise=20,internal=false}={}){
 const area=(widthMm/MIL)*(oz*1.378);
 return (internal?.024:.048)*rise**.44*area**.725;
}
export function ipcWidth(current,{oz=1,rise=20,internal=false}={}){
 const area=(current/((internal?.024:.048)*rise**.44))**(1/.725);
 return area/(oz*1.378)*MIL;
}
// Resistance of a run of copper at 20 °C, in ohms.
export const trackResistance=(lengthMm,widthMm,oz=1)=>1.72e-8*(lengthMm/1000)/((widthMm/1000)*(oz*35e-6));
// Microstrip impedance by IPC-2141, the usual estimate for an outer layer.
export function microstripImpedance(widthMm,heightMm,{er=4.5,oz=1}={}){
 const t=oz*.035;
 return 87/Math.sqrt(er+1.41)*Math.log(5.98*heightMm/(.8*widthMm+t));
}
