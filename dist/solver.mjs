// Linear algebra for modified nodal analysis.
//
// LinearSolver keeps the LU factors of the last matrix. Linear circuits, and any
// non-linear circuit once its operating region stops changing, restamp the same
// matrix on every step: those solves only substitute.
//
// A circuit matrix is mostly zeros. Each entry ever stamped has a place in a short list, and nothing walks
// the whole table. Small matrices are eliminated in the order of the drawing with the largest pivot, exactly
// as a dense elimination does.
//
// Eliminating a node links all its neighbours, and in the order of the drawing a large circuit ends
// up nearly full. From ORDERED_SIZE unknowns on, those with fewer neighbours go first, and one
// refinement step removes the rounding of the elimination. Without it, a large circuit that mixes
// microohms and megaohms has more noise than the tolerance of Newton's method.

export class OutOfRangeError extends Error{constructor(){super('Resultado fuera de rango: revisá valores extremos o fuentes sin resistencia.');this.name='OutOfRangeError';}}
export class SingularMatrixError extends Error {
 constructor(unknown){
  super('Circuito singular: revisá nodos flotantes, cortocircuitos y fuentes ideales en paralelo.');
  this.name='SingularMatrixError';
  this.unknown=unknown;
 }
}

const PIVOT_FLOOR=1e-16,ORDERED_SIZE=48,KEEP_DIAGONAL=.1,SPLIT=134217729;
const lowest=bits=>31-Math.clz32(bits&-bits);
const bitCount=v=>{v-=v>>>1&0x55555555;v=(v&0x33333333)+(v>>>2&0x33333333);return Math.imul(v+(v>>>4)&0x0f0f0f0f,0x01010101)>>>24;};

// Minimum degree order of a pattern given as one bit per entry. An unknown without a diagonal, as the
// current of a source, waits until a neighbour gives it one.
export function eliminationOrder(pattern,size,words){
 const links=Int32Array.from(pattern),ready=new Uint8Array(size),order=new Int32Array(size);
 for(let i=0;i<size;i++){
  if(pattern[i*words+(i>>5)]>>>(i&31)&1)ready[i]=1;
  for(let w=0;w<words;w++)for(let bits=pattern[i*words+w];bits!==0;bits&=bits-1)links[((w<<5)+lowest(bits))*words+(i>>5)]|=1<<(i&31);
 }
 for(let i=0;i<size;i++)links[i*words+(i>>5)]&=~(1<<(i&31));
 // The unknowns still to go, by cost: one row of bits for each. The next one is the first of the lowest row,
 // and the lowest row only goes back when a neighbour gets a lower cost.
 const cost=new Int32Array(size),queue=new Int32Array(2*size*words);let lowestCost=2*size;
 const place=(i,n)=>{const c=cost[i]=n+(ready[i]?0:size);queue[c*words+(i>>5)]|=1<<(i&31);if(c<lowestCost)lowestCost=c;};
 for(let i=0;i<size;i++){let n=0;for(let w=0;w<words;w++)n+=bitCount(links[i*words+w]);place(i,n);}
 for(let k=0;k<size;k++){
  let next=-1;for(;next<0;lowestCost++){const row=lowestCost*words;for(let w=0;w<words;w++)if(queue[row+w]!==0){next=(w<<5)+lowest(queue[row+w]);break;}if(next>=0)break;}
  order[k]=next;queue[cost[next]*words+(next>>5)]&=~(1<<(next&31));const own=next*words;
  for(let w=0;w<words;w++)for(let bits=links[own+w];bits!==0;bits&=bits-1){
   const j=(w<<5)+lowest(bits),row=j*words;links[row+(next>>5)]&=~(1<<(next&31));let n=0;
   for(let v=0;v<words;v++){let all=links[row+v]|links[own+v];if(v===j>>5)all&=~(1<<(j&31));links[row+v]=all;n+=bitCount(all);}
   queue[cost[j]*words+(j>>5)]&=~(1<<(j&31));ready[j]=1;place(j,n);
  }
 }
 return order;
}

// The elimination of one pattern, as a program. For each unknown it says which factors compete for the
// pivot and, for the one that wins, what to subtract from what. A circuit goes through very few sequences
// of pivots: each one is written the first time that it comes up, and from then on it is only read. The
// arithmetic, and its order, are those of the elimination of the whole table.
//
// `code` holds two kinds of blocks. A choice: how many candidates, and for each one its factor and the
// address of its step, or 0 if it never won. A step: the factor of the pivot, how many columns and rows it
// touches, the address of the next choice, the factors of its columns, and for each row its factor followed
// by those that change. After the last step comes the block that solves with the factors.
const LONGEST=4e6;
// The factor of each cell, from 1 on, takes a whole table, and only whoever writes a program asks for it. All the
// eliminations share one: it is filled again from the list of cells when another one needs it.
let table=new Int32Array(0),tenant=null;
function tableOf(elimination){
 if(tenant===elimination)return table;const {size,cells}=elimination;
 if(table.length<size*size)table=new Int32Array(size*size);else if(tenant)for(const at of tenant.cells)table[at]=0;
 for(let f=1;f<cells.length;f++)table[cells[f]]=f;tenant=elimination;return table;
}
class Elimination{
 constructor(size,pattern,order,positionOf,keep){
  this.size=size;this.words=size+31>>5;this.order=order;this.positionOf=positionOf;this.keep=keep;
  this.pattern=pattern; // in the places of the elimination, one bit per entry
  this.cells=[0]; // the cell of each factor, from 1 on
  this.code=new Int32Array(1024);
  this.rowBits=new Int32Array(pattern.length);this.columnBits=new Int32Array(pattern.length);this.pending=new Int32Array(this.words);
  this.rowAt=new Int32Array(size);this.placeOf=new Int32Array(size); // row at each place, and the other way round
  this.trail=new Int32Array(size); // the choices of the present elimination
  this.taken=new Int32Array(size); // those that the pattern above has been through
  this.depth=this.agreed=0;this.stuck=-1;
  for(let i=0;i<size;i++)for(let w=0;w<this.words;w++)for(let bits=pattern[i*this.words+w];bits!==0;bits&=bits-1)this.factorOf(i,(w<<5)+lowest(bits));
  this.forget();
 }
 forget(){this.used=1;this.rewind();this.start=this.choice(0);}
 get where(){return tableOf(this);}
 factorOf(row,column){const where=tableOf(this),at=row*this.size+column;let f=where[at];if(f===0){f=where[at]=this.cells.length;this.cells.push(at);}return f;}
 put(value){if(this.used===this.code.length){const longer=new Int32Array(this.used*2);longer.set(this.code);this.code=longer;}this.code[this.used++]=value;}
 rewind(){
  const {size,words,pattern,rowBits,columnBits,pending,rowAt,placeOf}=this;this.depth=0;rowBits.set(pattern);columnBits.fill(0);
  for(let i=0;i<size;i++){rowAt[i]=placeOf[i]=i;for(let w=0;w<words;w++)for(let bits=pattern[i*words+w];bits!==0;bits&=bits-1)columnBits[((w<<5)+lowest(bits))*words+(i>>5)]|=1<<(i&31);}
  pending.fill(-1);if(size&31)pending[words-1]=(1<<(size&31))-1;
 }
 // Rows are not moved: their places are. Candidates go by place, as if they had been.
 choice(k){
  const {size,words,columnBits,pending,rowAt,placeOf,where}=this,at=this.used,held=rowAt[k],rows=[];
  for(let w=0;w<words;w++)for(let bits=columnBits[k*words+w]&pending[w];bits!==0;bits&=bits-1){const i=(w<<5)+lowest(bits);if(i!==held)rows.push(i);}
  rows.sort((a,b)=>placeOf[a]-placeOf[b]);
  this.put(rows.length+1);this.put(where[held*size+k]);this.put(0);for(const i of rows){this.put(where[i*size+k]);this.put(0);}
  return at;
 }
 // Takes the pivot of unknown `k` in the pattern. Returns its row, its columns and the rows below.
 take(k,pick){
  const {size,words,rowBits,columnBits,pending,rowAt,placeOf}=this,pivot=this.cells[this.code[pick]]/size|0,held=rowAt[k],place=placeOf[pivot],columns=[],rows=[];
  rowAt[k]=pivot;rowAt[place]=held;placeOf[pivot]=k;placeOf[held]=place;pending[pivot>>5]&=~(1<<(pivot&31));
  const top=pivot*words,first=k>>5;
  for(let w=first;w<words;w++){let bits=rowBits[top+w];if(w===first)bits&=(k&31)===31?0:-1<<(k&31)+1;for(;bits!==0;bits&=bits-1)columns.push((w<<5)+lowest(bits));}
  for(let w=0;w<words;w++)for(let bits=columnBits[k*words+w]&pending[w];bits!==0;bits&=bits-1){
   const low=bits&-bits,i=(w<<5)+lowest(bits),own=i*words;rows.push(i);
   // The row gains the entries of the pivot row that it did not have.
   for(let v=first;v<words;v++){
    let fresh=rowBits[top+v]&~rowBits[own+v];if(v===first)fresh&=-1<<(k&31);if(fresh===0)continue;rowBits[own+v]|=fresh;
    for(;fresh!==0;fresh&=fresh-1)columnBits[((v<<5)+lowest(fresh))*words+w]|=low;
   }
  }
  this.taken[k]=pick;this.depth=k+1;return {pivot,columns,rows};
 }
 // Writes the step of a pivot that had not come up after those before it.
 extend(k,pick){
  const {trail,taken}=this;let known=this.depth===k;for(let m=this.agreed;known&&m<k;m++)known=taken[m]===trail[m];
  if(!known){this.rewind();for(let m=0;m<k;m++)this.take(m,trail[m]);}
  const {pivot,columns,rows}=this.take(k,pick),at=this.used;this.agreed=k+1; // of this run, what the pattern has been through
  this.put(this.code[pick]);this.put(columns.length);this.put(rows.length);this.put(0);for(const j of columns)this.put(this.factorOf(pivot,j));
  for(const i of rows){this.put(this.factorOf(i,k));for(const j of columns)this.put(this.factorOf(i,j));}
  const next=k+1<this.size?this.choice(k+1):this.solution();this.code[at+3]=next;this.code[pick+1]=at;return at;
 }
 // For each place, forwards: the unknown of its row, how many factors come before the diagonal, and each one
 // with its column. Then backwards, those after the diagonal, the diagonal and the unknown of the place.
 solution(){
  const {size,words,rowBits,rowAt,where,order}=this,at=this.used;
  const list=(i,from,to)=>{const row=rowAt[i],found=[];for(let w=0;w<words;w++)for(let bits=rowBits[row*words+w];bits!==0;bits&=bits-1){const j=(w<<5)+lowest(bits);if(j>=from&&j<to)found.push(where[row*size+j],j);}this.put(found.length/2);for(const v of found)this.put(v);};
  for(let i=0;i<size;i++){this.put(order[rowAt[i]]);list(i,0,i);}
  for(let i=size-1;i>=0;i--){list(i,i+1,size);this.put(where[rowAt[i]*size+i]);this.put(order[i]);}
  return at;
 }
 /** Turns `factors`, with the matrix loaded, into its factors. Returns the address of the block that solves, or 0
  * if there is no pivot for the unknown `stuck`. */
 run(factors){
  if(this.used>LONGEST)this.forget();
  const {size,keep,trail}=this;let code=this.code,at=this.start;this.agreed=0;
  for(let k=0;k<size;k++){
   const first=at+1,end=first+2*code[at],diagonal=Math.abs(factors[code[first]]);let best=diagonal,pick=first;
   for(let c=first+2;c<end;c+=2){const value=Math.abs(factors[code[c]]);if(value>best){best=value;pick=c;}}
   if(!(best>=PIVOT_FLOOR)){this.stuck=this.order[k];return 0;}
   // The pivot stays on the diagonal while it is at least `keep` times the largest candidate.
   if(diagonal>=keep*best)pick=first;
   trail[k]=pick;let step=code[pick+1];if(step===0){step=this.extend(k,pick);code=this.code;}
   const pivot=factors[code[step]],columns=code[step+1],rows=code[step+2],from=step+4,to=from+columns;at=to;
   for(let r=0;r<rows;r++){
    const own=code[at++],value=factors[own];if(value===0){at+=columns;continue;}
    const factor=value/pivot;factors[own]=factor;
    for(let c=from;c<to;c++)factors[code[at++]]-=factor*factors[code[c]];
   }
   at=code[step+3];
  }
  return at;
 }
}

// What was worked out for a pattern serves the next simulations of the same circuit: in a live picture there
// are several per second. The pattern of a digital circuit grows as its outputs change, so there are several.
const PLANS=32,plans=[];
const sameBits=(a,b)=>{for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;};
function planOf(size,pattern){
 const at=plans.findIndex(p=>p.size===size&&sameBits(p.pattern,pattern));let plan=plans[at];
 if(plan)plans.splice(at,1);else plan={size,pattern,sorted:null,plain:null};
 plans.unshift(plan);if(plans.length>PLANS)plans.pop();return plan;
}
function eliminationOf(plan,sorted){
 const {size,pattern}=plan,words=size+31>>5,kept=sorted?plan.sorted:plan.plain;if(kept)return kept;
 const order=sorted?eliminationOrder(pattern,size,words):Int32Array.from({length:size},(_,i)=>i),positionOf=new Int32Array(size),placed=new Int32Array(pattern.length);for(let i=0;i<size;i++)positionOf[order[i]]=i;
 for(let row=0;row<size;row++)for(let w=0;w<words;w++)for(let bits=pattern[row*words+w];bits!==0;bits&=bits-1){const j=positionOf[(w<<5)+lowest(bits)];placed[positionOf[row]*words+(j>>5)]|=1<<(j&31);}
 return plan[sorted?'sorted':'plain']=new Elimination(size,placed,order,positionOf,sorted?KEEP_DIAGONAL:1);
}

// A zero with another sign is another number: it may show in the answer.
const sameNumbers=(a,b,count)=>{for(let i=0;i<count;i++)if(a[i]!==b[i]||a[i]===0&&!Object.is(a[i],b[i]))return false;return true;};

export class LinearSolver {
 constructor(size){
  this.size=size;
  this.slots=new Int32Array(size*size); // place of each cell in the list, from 1 on; 0 if nothing was ever stamped there
  this.cells=[0]; // row*size+column of each place
  this.values=new Float64Array(size*size+1); // the first one takes what falls on the reference
  this.snapshot=new Float64Array(size*size+1);
  this.factors=new Float64Array(size*size+1);
  this.work=new Float64Array(size);this.rest=new Float64Array(size);this.correction=new Float64Array(size);
  this.high=new Float64Array(size);this.low=new Float64Array(size);
  this.rowStart=new Int32Array(size+1);this.rowSlots=this.rowColumns=null;
  this.arranged=-1;this.sorted=this.plain=this.elimination=null;this.solving=0;this.filled=0;
  this.refined=size>=ORDERED_SIZE;
  this.valid=false;
  // The last system that was solved: what it had on the right and its answer.
  this.given=new Float64Array(size);this.found=new Float64Array(size);this.answered=false;
  this.remembers=true; // whoever knows that no system comes back says so
  this.repeated=false; // whoever stamps says so when nothing changed since then
  this.factorizations=0;
  this.reuses=0;
 }
 /** The place of a cell in `values`. What is outside the matrix, as the reference, shares place 0. */
 slot(row,column){
  const {size}=this;if(!(row>=0&&row<size&&column>=0&&column<size))return 0;
  const at=row*size+column;let slot=this.slots[at];if(slot===0){slot=this.slots[at]=this.cells.length;this.cells.push(at);}return slot;
 }
 clear(){this.repeated=false;this.values.fill(0,0,this.cells.length);}
 add(row,column,value){this.values[this.slot(row,column)]+=value;}
 // The matrix as an array of rows, for the small-signal analyses.
 matrix(){const {size,cells,values}=this,rows=Array.from({length:size},()=>new Float64Array(size));for(let e=1;e<cells.length;e++)rows[cells[e]/size|0][cells[e]%size]=values[e];return rows;}
 load(A){
  this.clear();const {size}=this;
  for(let i=0;i<size;i++){const row=A[i];for(let j=0;j<size;j++)if(row[j]!==0)this.add(i,j,row[j]);}
 }
 sameMatrix(){
  if(!this.valid)return false;
  const {values,snapshot}=this,count=this.cells.length;
  for(let e=1;e<count;e++)if(values[e]!==snapshot[e])return false;
  return true;
 }
 // The entries by row, in the order in which they appeared, and the elimination of their pattern.
 arrange(){
  const {size,cells,rowStart}=this,words=size+31>>5,count=cells.length,pattern=new Int32Array(size*words);rowStart.fill(0);
  for(let e=1;e<count;e++){const row=cells[e]/size|0,column=cells[e]-row*size;rowStart[row+1]++;pattern[row*words+(column>>5)]|=1<<(column&31);}
  for(let i=0;i<size;i++)rowStart[i+1]+=rowStart[i];
  const next=rowStart.slice();this.rowSlots=new Int32Array(count-1);this.rowColumns=new Int32Array(count-1);
  for(let e=1;e<count;e++){const row=cells[e]/size|0,at=next[row]++;this.rowSlots[at]=e;this.rowColumns[at]=cells[e]-row*size;}
  this.plan=planOf(size,pattern);this.sorted=this.plain=null;this.arranged=count;
 }
 // Where each entry goes among the factors.
 program(sorted){
  const {size,cells}=this,elimination=eliminationOf(this.plan,sorted),{where,positionOf}=elimination,target=new Int32Array(cells.length);
  for(let e=1;e<cells.length;e++){const row=cells[e]/size|0;target[e]=where[positionOf[row]*size+positionOf[cells[e]-row*size]];}
  return {elimination,target};
 }
 factor(){
  this.valid=false;if(this.arranged!==this.cells.length)this.arrange();
  if(this.refined&&this.eliminate(this.sorted??=this.program(true)))return;
  // The plain order decides, and names the same unknown as always.
  if(!this.eliminate(this.plain??=this.program(false)))throw new SingularMatrixError(this.plain.elimination.stuck);
 }
 eliminate({elimination,target}){
  // The program may find new factors on its way: those of another pattern must not be there.
  const {values,snapshot,factors}=this,count=target.length;factors.fill(0,0,Math.max(this.filled,elimination.cells.length));
  for(let e=1;e<count;e++){const value=values[e];snapshot[e]=value;factors[target[e]]=value;}
  const solving=elimination.run(factors);this.filled=elimination.cells.length;if(solving===0)return false;
  this.solving=solving;this.elimination=elimination;this.valid=true;this.factorizations++;return true;
 }
 /** Solves with the stored factors. */
 substitute(b,x=new Array(this.size)){
  const {size,work,factors,elimination:{code}}=this;let at=this.solving;
  for(let i=0;i<size;i++){
   let value=b[code[at]];const end=at+2+2*code[at+1];
   for(at+=2;at<end;at+=2)value-=factors[code[at]]*work[code[at+1]];
   work[i]=value;
  }
  for(let i=size-1;i>=0;i--){
   let value=work[i];const end=at+1+2*code[at];
   for(at++;at<end;at+=2)value-=factors[code[at]]*work[code[at+1]];
   x[code[at+1]]=work[i]=value/factors[code[at]];at+=2;
  }
  return x;
 }
 // b - A x with twice the digits: the terms cancel almost completely, and the rest is what matters.
 residual(b,x){
  const {size,values,rowStart,rowSlots,rowColumns,high,low,rest}=this;
  for(let j=0;j<size;j++){const y=x[j],t=SPLIT*y,h=t-(t-y);high[j]=h;low[j]=y-h;}
  let e=0;
  for(let i=0;i<size;i++){
   let sum=b[i],carry=0;
   for(const end=rowStart[i+1];e<end;e++){
    const a=values[rowSlots[e]];if(a===0)continue;
    const j=rowColumns[e],product=a*x[j],t=SPLIT*a,ah=t-(t-a),al=a-ah,yh=high[j],yl=low[j],lost=ah*yh-product+ah*yl+al*yh+al*yl;
    const after=sum-product,moved=after-sum;carry+=sum-(after-moved)-(product+moved)-lost;sum=after;
   }
   rest[i]=sum+carry;
  }
  return rest;
 }
 /** Solves what was stamped. */
 solveStamped(b,x=new Array(this.size)){
  const {size,given,found}=this;let known=this.repeated&&this.answered;
  if(known)this.reuses++;
  else if(this.sameMatrix()){this.reuses++;known=this.answered&&sameNumbers(b,given,size);}
  else{this.answered=false;this.factor();}
  // The same system has the same answer.
  if(known){for(let i=0;i<size;i++)x[i]=found[i];return x;}
  this.answered=false;this.substitute(b,x);
  if(this.refined){const correction=this.substitute(this.residual(b,x),this.correction);for(let i=0;i<size;i++){const more=correction[i];if(more-more===0)x[i]+=more;}} // unless it is not finite
  for(let i=0;i<size;i++)if(!(Math.abs(x[i])<=1e12))throw new OutOfRangeError();
  if(this.remembers){for(let i=0;i<size;i++){given[i]=b[i];found[i]=x[i];}this.answered=true;}
  return x;
 }
 // A is an array of row-like arrays. It is never modified.
 solve(A,b){this.load(A);return this.solveStamped(b);}
}

// Complex dense solve for AC analysis. Matrices are stored as separate real and
// imaginary row-major Float64Array buffers; both are consumed by the elimination.
export function solveComplex(re,im,bRe,bIm,size){
 for(let k=0;k<size;k++){
  let pivot=k,best=-1;
  for(let i=k;i<size;i++){const at=i*size+k,value=re[at]*re[at]+im[at]*im[at];if(value>best){best=value;pivot=i;}}
  if(!(best>=PIVOT_FLOOR*PIVOT_FLOOR))throw new SingularMatrixError(k);
  if(pivot!==k){
   for(let j=k;j<size;j++){
    const a=k*size+j,b=pivot*size+j;
    let held=re[a];re[a]=re[b];re[b]=held;
    held=im[a];im[a]=im[b];im[b]=held;
   }
   let held=bRe[k];bRe[k]=bRe[pivot];bRe[pivot]=held;
   held=bIm[k];bIm[k]=bIm[pivot];bIm[pivot]=held;
  }
  const dr=re[k*size+k],di=im[k*size+k],norm=dr*dr+di*di;
  for(let i=k+1;i<size;i++){
   const at=i*size+k,ar=re[at],ai=im[at];
   if(ar===0&&ai===0)continue;
   const fr=(ar*dr+ai*di)/norm,fi=(ai*dr-ar*di)/norm;
   for(let j=k+1;j<size;j++){
    const from=k*size+j,to=i*size+j,cr=re[from],ci=im[from];
    re[to]-=fr*cr-fi*ci;
    im[to]-=fr*ci+fi*cr;
   }
   const cr=bRe[k],ci=bIm[k];
   bRe[i]-=fr*cr-fi*ci;
   bIm[i]-=fr*ci+fi*cr;
  }
 }
 const xr=new Float64Array(size),xi=new Float64Array(size);
 for(let i=size-1;i>=0;i--){
  let vr=bRe[i],vi=bIm[i];
  for(let j=i+1;j<size;j++){
   const at=i*size+j,ar=re[at],ai=im[at];
   vr-=ar*xr[j]-ai*xi[j];
   vi-=ar*xi[j]+ai*xr[j];
  }
  const dr=re[i*size+i],di=im[i*size+i],norm=dr*dr+di*di;
  xr[i]=(vr*dr+vi*di)/norm;
  xi[i]=(vi*dr-vr*di)/norm;
 }
 return {re:xr,im:xi};
}
