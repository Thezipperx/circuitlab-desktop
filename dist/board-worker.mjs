// The long work with a board, in a thread of its own: reading the file of KiCad, what its tracks do in the circuit, and the
// field that the currents of a simulation make around it. It keeps the last board, so that nobody has to send it twice.
import {readCopper} from './kicad/board.mjs';
import {BoardTracks} from './kicad/tracks.mjs';
import {wiresFromBoard} from './kicad/board-wires.mjs';
import {BoardField,boardLinks,LISTEN} from './kicad/board-field.mjs';
import {simulate,simulatedCount} from './engine.mjs';
import {rowsOf,flowOf} from './packed-series.mjs';
const LIMIT=400; // parts that the simulator takes
let tracks=null,field=null,measured=null;
const wires=({project,fast=0})=>{if(simulatedCount(project.components)>LIMIT)return {wires:null,report:{large:true}};const {project:p,report}=wiresFromBoard(project,tracks.board,{tracks,fast});return {wires:p.wires,report};};
const ready=()=>{if(!field?.capture)throw Error('Simulá el circuito en el tiempo para ver sus corrientes en la placa.');return field;};
/** How long to look, and how closely, to hear what a circuit radiates: a whole turn of its slowest strong line and as long as a
 * receiver listens. */
export function fineRun(lines,{most=1e9,rows=20000}={}){
 const top=lines[0]?.size||0,slow=lines.filter(l=>l.size>top*.1).reduce((low,l)=>Math.min(low,l.frequency),Infinity),duration=Math.max(LISTEN*1.5,1/slow+LISTEN);
 return {duration,steps:Math.max(400,Math.min(rows,Math.ceil(2*most*duration)))};
}
const tasks={
 read({text,name,project}){const board=readCopper(text,name);tracks=new BoardTracks(board);field=measured=null;return {board,...(project?wires({project}):{})};},
 wires,
 /** Which terminals of the circuit have to be sent with a capture. */
 links({project}){const links=boardLinks(project,tracks.board);field=new BoardField({board:tracks.board,tracks,project,links});measured=null;return {terminals:links.terminals.map(({id,terminal})=>({id,terminal})),parts:links.parts.map(p=>p.ref)};},
 /** A capture: what each track carries, and the frequencies that there are to look at. */
 capture({times,flows}){if(!field)throw Error('Falta el circuito de la placa.');field.use({times,flows});measured=null;const lines=field.lines().map(l=>({...l,through:field.through(l.frequency).slice(0,5)}));return {heat:field.heat(),lines,window:field.window};},
 currents:({frequency})=>ready().currents(frequency),
 sources({frequency=0,view='top',edge=0}){return {wires:ready().wires(frequency,{view,edge}),frame:field.frame()};},
 map:options=>({map:ready().map(options)}),
 share:options=>ready().share(options),
 /** What it radiates. The circuit goes on from where the capture ended, with steps as short as the band asks for. */
 emission({project,options,limit,edge,most=1e9},progress){
  if(!measured){
   const lines=ready().lines();if(!lines.length)return {still:true};const plan=fineRun(lines,{most}),{duration,steps}=plan;
   const result=simulate(project,{...options,mode:'transient',duration,steps,captureEvents:true,compactCapture:false,packed:true,displaySpan:undefined,onProgress:progress}),rows=rowsOf(result.series),kept=rows.filter(r=>!r.synthetic);
   measured=new BoardField({board:tracks.board,tracks,project,links:field.links});measured.use({times:Float64Array.from(kept.map(r=>r.time)),flows:field.links.terminals.map(t=>flowOf(kept,t.id,t.terminal))});measured.window=[kept[0].time,kept.at(-1).time];measured.plan={...plan,most:Math.min(most,steps/duration/2)};
  }
  return {...measured.emission({limit,edge,most:measured.plan.most}),...measured.plan};
 },
};
export function answer({kind,board,...data},progress){if(board){tracks=new BoardTracks(board);field=measured=null;}if(kind!=='read'&&!tracks)throw Error('No hay una placa.');return tasks[kind](data,progress);}
if(typeof self!=='undefined'&&typeof document==='undefined'&&self.postMessage)self.onmessage=({data:{id,...asked}})=>{
 let next=performance.now()+400;const progress=part=>{const now=performance.now();if(now<next)return;next=now+200;self.postMessage({id,progress:part});};
 try{self.postMessage({id,result:answer(asked,progress)});}catch(error){self.postMessage({id,error:error.message});}
};
