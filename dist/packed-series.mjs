// The samples of a capture as columns of numbers. A large circuit gives thousands of rows with hundreds of
// parts each: as objects, making them and handing them from the calculation to the window takes longer than
// drawing them. A column that does not change in the whole piece is a single number.
//
// The columns are the voltage of each node; the voltage, the current, the power, the current that returns by
// the reference and the energy of each part; and the current of each terminal. The voltages of the terminals
// are those of their nodes.
export const EVENT=1,EDGE=2,SYNTHETIC=4,PEAK=8,CROWDED=16,THIN=32;
const VOLTAGE=0,CURRENT=1,POWER=2,RETURN=3,ENERGY=4,SCALARS=5,CHUNK=64;
const number=v=>typeof v==='number'?v:NaN;

/** Takes the rows of a capture one by one, as the lists of numbers in which the engine has them. */
export class Recorder{
 /** `cp` gives the nodes of each part, `nodes` how many there are and `active` those that are calculated, or null if all are. `lone` holds the parts whose voltage is not that of their first node. */
 constructor(ids,cp,nodes,active=null,lone=new Set()){
  this.ids=ids;this.nodes=nodes;this.active=active;this.pins=Int32Array.from(ids,id=>cp[id].length);this.pinNodes=Int32Array.from(ids.flatMap(id=>cp[id]));this.lone=Uint8Array.from(ids,id=>lone.has(id));
  this.live=active?active.length:nodes;this.stride=this.live+SCALARS*ids.length+this.pinNodes.length;this.chunks=[];this.rows=0;this.times=[];this.flags=[];
 }
 row(r){const at=r%CHUNK*this.stride;return this.chunks[Math.floor(r/CHUNK)].subarray(at,at+this.stride);}
 add(time,flags,nodes,...columns){
  if(this.rows%CHUNK===0&&this.chunks.length===this.rows/CHUNK)this.chunks.push(new Float64Array(CHUNK*this.stride));
  const {live}=this,parts=this.ids.length,row=this.row(this.rows++);this.times.push(time);this.flags.push(flags);
  for(let n=0;n<live;n++)row[n]=nodes[n];for(let k=0;k<columns.length;k++)row.set(columns[k],live+k*parts);
 }
 /** A row that comes as objects: the first one, or those of another capture. */
 addReadings(time,flags,nodes,readings){
  const {ids,pins}=this,columns=Array.from({length:SCALARS},()=>new Float64Array(ids.length)),flows=new Float64Array(this.pinNodes.length);let at=0;
  ids.forEach((id,i)=>{const q=readings[id],values=[q?.voltage,q?.current,q?.power,q?.referenceCurrent,q?.energy??q?.effect?.energy];for(let k=0;k<SCALARS;k++)columns[k][i]=number(values[k]);for(let k=0;k<pins[i];k++)flows[at++]=number(q?.terminalCurrents?.[k]);});
  this.add(time,flags,nodes,...columns,flows);
 }
 /** Starts again without rows, after handing over those that there were. */
 clear(){this.chunks=[];this.rows=0;this.times=[];this.flags=[];}
 /** Of the rows after `since`, sets a flag on those at some times. */
 mark(since,times,flag){for(let r=this.rows-1;r>=0&&this.times[r]>since;r--)if(times.has(this.times[r])&&this.flags[r])this.flags[r]|=flag;}
 /** Of the rows after `since`, takes away the ones between samples at some times. */
 take(since,times){
  let from=this.rows;while(from>0&&this.times[from-1]>since)from--;let kept=from;
  for(let r=from;r<this.rows;r++)if(!this.flags[r]||!times.has(this.times[r])){if(kept!==r){this.row(kept).set(this.row(r));this.times[kept]=this.times[r];this.flags[kept]=this.flags[r];}kept++;}
  this.rows=this.times.length=this.flags.length=kept;this.chunks.length=Math.ceil(kept/CHUNK);
 }
 /** Takes away the rows with a flag, but not those that also have the other one. A peak that had others beside it stays alone. */
 drop(flag,except=0){
  let kept=0;for(let r=0;r<this.rows;r++)if(!(this.flags[r]&flag)||this.flags[r]&except){if(this.flags[r]&CROWDED)this.flags[r]|=THIN;if(kept!==r){this.row(kept).set(this.row(r));this.times[kept]=this.times[r];this.flags[kept]=this.flags[r];}kept++;}
  this.rows=this.times.length=this.flags.length=kept;this.chunks.length=Math.ceil(kept/CHUNK);
 }
 finish(){
  const {rows,live,nodes,stride,active,chunks,ids,pins,pinNodes,lone}=this,columns=stride-live+nodes,offsets=new Int32Array(columns),fixed=new Float64Array(columns);
  let data=new Float64Array(Math.max(256,Math.ceil(columns/4))*rows),used=0;
  const place=active?Int32Array.from({length:nodes},()=>-1):null;if(active)active.forEach((node,k)=>{place[node]=k;});
  for(let c=0;c<columns;c++){
   const from=c>=nodes?c-nodes+live:active?place[c]:c;if(from<0){offsets[c]=-1;fixed[c]=NaN;continue;}
   const first=chunks[0][from];let same=true;
   if(used+rows>data.length){const larger=new Float64Array(data.length*2);larger.set(data);data=larger;}
   for(let r=0,k=0;r<rows;k++){const chunk=chunks[k],end=Math.min(CHUNK,rows-k*CHUNK);for(let q=0,at=from;q<end;q++,at+=stride,r++){const v=chunk[at];data[used+r]=v;if(v!==first&&(v===v||first===first))same=false;}}
   if(same){offsets[c]=-1;fixed[c]=first;}else{offsets[c]=used;used+=rows;}
  }
  return {packed:true,rows,nodes,ids,pins,pinNodes,lone,time:Float64Array.from(this.times),flags:Uint8Array.from(this.flags),offsets,fixed,data:data.slice(0,used)};
 }
}
/** The buffers of a packed piece, to hand them over instead of copying them. */
export const buffersOf=({pins,pinNodes,lone,time,flags,offsets,fixed,data})=>[pins,pinNodes,lone,time,flags,offsets,fixed,data].map(list=>list.buffer);
/** Packs the rows of a result that has them as objects. */
export function packSeries({series,topology}){
 const ids=Object.keys(series.at(-1).readings),recorder=new Recorder(ids,topology.cp,topology.nodes.length,null,new Set(ids.filter(id=>series.some(row=>{const q=row.readings[id];return q?.pinVoltages?.length>0&&q.node!==q.pinVoltages[0];}))));
 for(const row of series)recorder.addReadings(row.time,(row.event?EVENT:0)|(row.edge?EDGE:0)|(row.synthetic?SYNTHETIC:0),row.nodes.map(number),row.readings);
 return recorder.finish();
}

// What a part measures at one row. It is made when somebody looks, and is not kept.
class PackedReading{
 constructor(piece,row,part){this.piece=piece;this.row=row;this.part=part;}
 scalar(k){const {piece}=this,v=piece.value(piece.nodes+k*piece.ids.length+this.part,this.row);return v===v?v:undefined;}
 // The synthetic row is there before anything was measured.
 list(value){const {piece,part}=this;if(piece.flags[this.row]&SYNTHETIC)return undefined;const from=piece.starts[part],out=new Array(piece.pins[part]);for(let k=0;k<out.length;k++)out[k]=value(from+k);return out;}
 pin(k){const {piece}=this,node=piece.pinNodes[k],v=node<0?0:piece.value(node,this.row);return v===v?v:0;}
 get voltage(){return this.scalar(VOLTAGE);}
 get current(){return this.scalar(CURRENT);}
 get power(){return this.scalar(POWER);}
 get referenceCurrent(){return this.scalar(RETURN);}
 get energy(){return this.scalar(ENERGY);}
 get node(){const {piece,part}=this;return piece.lone[part]?this.voltage:piece.pins[part]?this.pin(piece.starts[part]):0;}
 get pinVoltages(){return this.list(k=>this.pin(k));}
 get terminalCurrents(){const {piece}=this,from=piece.nodes+SCALARS*piece.ids.length;return this.list(k=>{const v=piece.value(from+k,this.row);return v===v?v:0;});}
}

// The parts by their identifier. All the pieces of a circuit share it.
let known=null;
function readingsOf(ids){
 if(known&&known.ids.length===ids.length&&known.ids.every((id,i)=>id===ids[i]))return known.shape;
 const shape=Object.create(null);ids.forEach((id,part)=>Object.defineProperty(shape,id,{enumerable:true,get(){return new PackedReading(this[PIECE],this[ROW],part);}}));
 known={ids,shape};return shape;
}
const PIECE=Symbol('piece'),ROW=Symbol('row');
class Piece{
 constructor(packed){Object.assign(this,packed);this.shape=readingsOf(this.ids);this.starts=new Int32Array(this.ids.length);let start=0;for(let i=0;i<this.ids.length;i++){this.starts[i]=start;start+=this.pins[i];}}
 value(column,row){const from=this.offsets[column];return from<0?this.fixed[column]:this.data[from+row];}
}
class PackedRow{
 constructor(piece,row){this.time=piece.time[row];const f=piece.flags[row];if(f&EVENT)this.event=true;if(f&EDGE)this.edge=true;if(f&PEAK)this.peak=true;if(f&CROWDED)this.crowded=true;if(f&THIN)this.thin=true;if(f&SYNTHETIC)this.synthetic=true;this[PIECE]=piece;this[ROW]=row;}
 get nodes(){const piece=this[PIECE],out=new Array(piece.nodes);for(let n=0;n<out.length;n++)out[n]=piece.value(n,this[ROW]);return out;}
 get readings(){const out=Object.create(this[PIECE].shape);out[PIECE]=this[PIECE];out[ROW]=this[ROW];return out;}
}
/** The voltage of a node at a row, packed or not. */
export const nodeAt=(row,node)=>node<0?0:row instanceof PackedRow?row[PIECE].value(node,row[ROW]):row.nodes?.[node];
/** What a part measured at a row, packed or not; undefined if it was not there. */
export const readingAt=(row,id)=>row instanceof PackedRow?row.readings[id]:Object.hasOwn(row.readings,id)?row.readings[id]:undefined;

/** The rows of a packed piece, for whoever goes over them. */
export const rowsOf=packed=>{const piece=new Piece(packed);return Array.from({length:packed.rows},(_,r)=>new PackedRow(piece,r));};
/** What some parts measure along a packed piece, by the number of the row: for whoever goes over all of them, without an object for each. */
export function columnsOf(packed,ids){
 const piece=new Piece(packed),{nodes,starts,pinNodes}=piece,count=piece.ids.length,places=new Map(piece.ids.map((id,part)=>[id,part])),read=(column,row)=>{const v=piece.value(column,row);return v===v?v:0;};
 return ids.map(id=>{const part=places.get(id),start=starts[part];return {current:row=>read(nodes+CURRENT*count+part,row),energy:row=>read(nodes+ENERGY*count+part,row),flow:(k,row)=>read(nodes+SCALARS*count+start+k,row),pin:(k,row)=>{const node=pinNodes[start+k];return node<0?0:read(node,row);}};});
}
/** The current that goes into a terminal of a part all along a capture, without making an object for each row. */
export function flowOf(series,id,terminal){
 const out=new Float32Array(series.length);let piece=null,column=-1;
 for(let r=0;r<series.length;r++){
  const row=series[r];if(!(row instanceof PackedRow)){out[r]=(Object.hasOwn(row.readings,id)?row.readings[id].terminalCurrents?.[terminal]:0)||0;continue;}
  if(row[PIECE]!==piece){piece=row[PIECE];const part=piece.ids.indexOf(id);column=part<0||terminal>=piece.pins[part]?-1:piece.nodes+SCALARS*piece.ids.length+piece.starts[part]+terminal;}
  if(column>=0)out[r]=piece.value(column,row[ROW])||0;
 }
 return out;
}

// What a trace may hold in memory. Beyond it, the oldest rows go.
const TRACE_BYTES=192e6,ROW_BYTES=160;
/** The rows again, in the shape that everyone reads. The last one keeps the complete readings. */
export function unpackResult(result){
 const packed=result.series;if(!packed?.packed)return result;
 const series=rowsOf(packed),last=series.at(-1);series[series.length-1]={time:last.time,nodes:last.nodes,readings:result.readings};
 return {...result,series,historyPointLimit:Math.max(2000,Math.min(96000,Math.floor(TRACE_BYTES/(packed.data.byteLength/packed.rows+ROW_BYTES))))};
}
