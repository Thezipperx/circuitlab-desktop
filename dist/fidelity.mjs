// How close to reality a simulation gets. Nothing here changes the drawing: a level says which of the defects of real parts
// are taken into account, and how carefully each step is taken.
import {idealWires} from './cables.mjs';
import {withBlocks} from './blocks.mjs';

/** How much shorter than usual the error of a step has to be. */
export const ACCURACY={normal:1,fine:.1,finest:.01};
/** What each level turns on. The one called standard is what the program always did. */
export const fidelityLevels={
 ideal:{name:'Ideal',hint:'Para entender una idea: diodos y transistores con umbral fijo, cables perfectos y piezas que no se queman. Es el más rápido.',set:{semiconductors:'ideal',accuracy:'normal',typical:false,heating:false,cables:'ideal',faults:false}},
 standard:{name:'Estándar',hint:'Semiconductores con sus curvas, y cada pieza con los datos que tenga cargados. Sirve para casi todo.',set:{semiconductors:'physical',accuracy:'normal',typical:false,heating:false,cables:'drawn',faults:true}},
 detailed:{name:'Detallada',hint:'Las piezas genéricas tienen los defectos comunes de su tipo, los semiconductores cambian al calentarse y los pasos son más cortos.',set:{semiconductors:'physical',accuracy:'fine',typical:true,heating:true,cables:'drawn',faults:true}},
 full:{name:'Máxima',hint:'Además, un cable sin medidas cuenta como 10 cm de 0,22 mm², y los pasos son mucho más cortos. Puede tardar varias veces más.',set:{semiconductors:'physical',accuracy:'finest',typical:true,heating:true,cables:'all',faults:true}},
};
/** The level that has exactly these settings, or that of whoever chose them one by one. */
export const levelOf=settings=>Object.keys(fidelityLevels).find(id=>Object.entries(fidelityLevels[id].set).every(([key,value])=>settings[key]===value))||'custom';

const some=(value,...list)=>list.find(([most])=>value<=most)?.[1];
/** What a part of each type has when nobody says anything about it. */
const usual={
 diode:c=>(c.ratings?.maxCurrent??1)<=.3?{junctionCapacitance:4e-12,transitTime:1e-8}:{junctionCapacitance:3e-11,transitTime:1e-7},
 schottky:()=>({junctionCapacitance:1.1e-10}),
 zener:()=>({junctionCapacitance:1e-10,transitTime:2e-8}),
 led:()=>({junctionCapacitance:3e-11,transitTime:1e-8}),
 npn:()=>({cje:1e-11,cjc:5e-12,transitTime:4e-10,reverseTransitTime:3e-7}),
 nmos:c=>(c.transconductance??.1)<1?{cgs:5e-11,cgd:1e-11,bodyTransit:5e-9}:{cgs:1.5e-9,cgd:2e-10,bodyTransit:2e-8},
 comparator:()=>({delay:3e-7}),
 opamp:()=>({slewRate:5e5}),
 capacitor:c=>({esr:some(c.value,[1e-8,.1],[1e-6,.03],[Infinity,.01])}),
 // A loss factor of 0.1 at 120 Hz, as in a common one of 25 V.
 electrolytic:c=>({esr:.1/(2*Math.PI*120*c.value)}),
 // The wire of a coil: about 1 Ω for each mH.
 inductor:c=>({windingResistance:c.value/1e-3}),
};
usual.pnp=usual.npn;usual.pmos=usual.nmos;
/** A generic part with the defects that are common in its type. A commercial model already has its own. */
export function typicalPart(c){
 const own=usual[c.type];if(!own||c.part)return c;let next=null;
 for(const [key,value]of Object.entries(own(c)))if(!(c[key]>0))(next??={...c})[key]=value;
 return next||c;
}
/** A wire that nobody measured, for whoever wants every one of them to count. Only its resistance: its inductance would give an
 * ideal switch a spike that the capacitance of a real one does not allow. */
export const shortCable={length:.1,section:.22,kind:0,fast:0};

const made=new WeakMap();
/** The project that is calculated at a level: the same one when there is nothing to add. */
export function withFidelity(project,{typical=false,cables='drawn'}={},kept=false){
 if(!['ideal','drawn','all'].includes(cables))throw Error('Tratamiento de cables desconocido.');
 if(!typical&&cables==='drawn')return project;const key=(typical?'t':'')+cables,known=kept?made.get(project):null;if(known?.key===key)return known.result;
 const whole=withBlocks(project,{cables});let result=cables==='ideal'?idealWires(whole):whole;
 if(typical)result={...result,components:result.components.map(typicalPart)};
 if(cables==='all')result={...result,wires:result.wires.map(w=>w.cable?w:{...w,cable:shortCable})};
 if(kept)made.set(project,{key,result});return result;
}
