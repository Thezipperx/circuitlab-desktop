// The samples of a capture as columns of numbers. A large circuit gives thousands of rows with hundreds of
// parts each: as objects, handing them from the calculation to the window takes longer than drawing them.
// A column that does not change in the whole piece is a single number.
const SCALARS=['voltage','current','power','node','referenceCurrent','energy'],WIDTH=SCALARS.length;
const EVENT=1,EDGE=2,SYNTHETIC=4;
const number=v=>typeof v==='number'?v:NaN;

/** Turns the rows of a result into a packed piece, with the buffers to hand over. */
export function packSeries(series){
 const last=series.at(-1),rows=series.length,ids=Object.keys(last.readings),nodes=last.nodes.length;
 const pins=Int32Array.from(ids,id=>last.readings[id].pinVoltages?.length||0),currents=Int32Array.from(ids,id=>last.readings[id].terminalCurrents?.length||0);
 let columns=nodes;for(let i=0;i<ids.length;i++)columns+=WIDTH+pins[i]+currents[i];
 const time=new Float64Array(rows),flags=new Uint8Array(rows),offsets=new Int32Array(columns),fixed=new Float64Array(columns);
 let data=new Float64Array(Math.max(256,Math.ceil(columns/4))*rows),used=0,column=0;
 const widest=pins.reduce((m,n)=>Math.max(m,n),0)+currents.reduce((m,n)=>Math.max(m,n),0)+WIDTH;
 const block=new Float64Array(Math.max(nodes,widest)*rows);
 const flush=count=>{
  for(let k=0;k<count;k++){
   const from=k*rows,first=block[from];let i=1;
   if(first===first)while(i<rows&&block[from+i]===first)i++;else while(i<rows&&block[from+i]!==block[from+i])i++;
   if(i===rows){offsets[column]=-1;fixed[column++]=first;continue;}
   if(used+rows>data.length){const larger=new Float64Array(data.length*2);larger.set(data);data=larger;}
   data.set(block.subarray(from,from+rows),used);offsets[column++]=used;used+=rows;
  }
 };
 for(let r=0;r<rows;r++){const row=series[r];time[r]=row.time;flags[r]=(row.event?EVENT:0)|(row.edge?EDGE:0)|(row.synthetic?SYNTHETIC:0);for(let n=0;n<nodes;n++)block[n*rows+r]=number(row.nodes[n]);}
 flush(nodes);
 for(let i=0;i<ids.length;i++){
  const id=ids[i],p=pins[i],t=currents[i];
  for(let r=0;r<rows;r++){
   const q=series[r].readings[id];
   if(q===undefined){for(let k=0;k<WIDTH+p+t;k++)block[k*rows+r]=NaN;continue;}
   block[r]=number(q.voltage);block[rows+r]=number(q.current);block[2*rows+r]=number(q.power);block[3*rows+r]=number(q.node);block[4*rows+r]=number(q.referenceCurrent);block[5*rows+r]=number(q.energy??q.effect?.energy);
   const v=q.pinVoltages,c=q.terminalCurrents;for(let k=0;k<p;k++)block[(WIDTH+k)*rows+r]=v?number(v[k]):NaN;for(let k=0;k<t;k++)block[(WIDTH+p+k)*rows+r]=c?number(c[k]):NaN;
  }
  flush(WIDTH+p+t);
 }
 const packed={packed:true,rows,nodes,ids,pins,currents,time,flags,offsets,fixed,data:data.slice(0,used)};
 return {packed,transfer:[pins,currents,time,flags,offsets,fixed,packed.data].map(a=>a.buffer)};
}

// What a part measures at one row. It is made when somebody looks, and is not kept.
class PackedReading{
 constructor(piece,row,part){this.piece=piece;this.row=row;this.part=part;}
 at(k){const v=this.piece.value(this.piece.starts[this.part]+k,this.row);return v===v?v:undefined;}
 list(from,count){const out=new Array(count);for(let k=0;k<count;k++)out[k]=this.at(from+k)??0;return this.at(from)===undefined?undefined:out;}
 get pinVoltages(){return this.list(WIDTH,this.piece.pins[this.part]);}
 get terminalCurrents(){return this.list(WIDTH+this.piece.pins[this.part],this.piece.currents[this.part]);}
}
SCALARS.forEach((name,k)=>Object.defineProperty(PackedReading.prototype,name,{get(){return this.at(k);}}));

// The parts by their identifier. All the pieces of a circuit share it.
let known=null;
function readingsOf(ids){
 if(known&&known.ids.length===ids.length&&known.ids.every((id,i)=>id===ids[i]))return known.shape;
 const shape=Object.create(null);ids.forEach((id,part)=>Object.defineProperty(shape,id,{enumerable:true,get(){return new PackedReading(this[PIECE],this[ROW],part);}}));
 known={ids,shape};return shape;
}
const PIECE=Symbol('piece'),ROW=Symbol('row');
class Piece{
 constructor(packed){
  Object.assign(this,packed);this.shape=readingsOf(this.ids);this.starts=new Int32Array(this.ids.length);
  let start=this.nodes;for(let i=0;i<this.ids.length;i++){this.starts[i]=start;start+=WIDTH+this.pins[i]+this.currents[i];}
 }
 value(column,row){const from=this.offsets[column];return from<0?this.fixed[column]:this.data[from+row];}
}
class PackedRow{
 constructor(piece,row){this.time=piece.time[row];const f=piece.flags[row];if(f&EVENT)this.event=true;if(f&EDGE)this.edge=true;if(f&SYNTHETIC)this.synthetic=true;this[PIECE]=piece;this[ROW]=row;}
 get nodes(){const piece=this[PIECE],out=new Array(piece.nodes);for(let n=0;n<out.length;n++)out[n]=piece.value(n,this[ROW]);return out;}
 get readings(){const out=Object.create(this[PIECE].shape);out[PIECE]=this[PIECE];out[ROW]=this[ROW];return out;}
}
/** The voltage of a node at a row, packed or not. */
export const nodeAt=(row,node)=>node<0?0:row instanceof PackedRow?row[PIECE].value(node,row[ROW]):row.nodes?.[node];
/** What a part measured at a row, packed or not; undefined if it was not there. */
export const readingAt=(row,id)=>row instanceof PackedRow?row.readings[id]:Object.hasOwn(row.readings,id)?row.readings[id]:undefined;

// What a trace may hold in memory. Beyond it, the oldest rows go.
const TRACE_BYTES=192e6,ROW_BYTES=160;
/** The rows again, in the shape that everyone reads. The last one keeps the complete readings. */
export function unpackResult(result){
 const packed=result.series;if(!packed?.packed)return result;
 const piece=new Piece(packed),series=Array.from({length:packed.rows},(_,r)=>new PackedRow(piece,r));
 const last=series.at(-1);series[series.length-1]={time:last.time,nodes:last.nodes,readings:result.readings};
 return {...result,series,historyPointLimit:Math.max(2000,Math.min(96000,Math.floor(TRACE_BYTES/(packed.data.byteLength/packed.rows+ROW_BYTES))))};
}
