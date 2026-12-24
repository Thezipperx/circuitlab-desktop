// Linear algebra for modified nodal analysis.
//
// LinearSolver keeps the LU factors of the last matrix. Linear circuits, and any
// non-linear circuit once its operating region stops changing, restamp the same
// matrix on every step: those solves only substitute.
//
// A circuit matrix is mostly zeros. The values stay in full arrays, a list tells which entries were
// ever stamped and one bit per entry tells where the factors have something, so nothing walks the
// whole table. Small matrices are eliminated in the order of the drawing with the largest pivot,
// exactly as a dense elimination does.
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

// Minimum degree order of a pattern given as one bit per entry. An unknown without a diagonal, as the
// current of a source, waits until a neighbour gives it one.
export function eliminationOrder(pattern,size,words){
 const links=Int32Array.from(pattern),ready=new Uint8Array(size),left=new Uint8Array(size).fill(1),order=new Int32Array(size);
 for(let i=0;i<size;i++){
  if(pattern[i*words+(i>>5)]>>>(i&31)&1)ready[i]=1;
  for(let w=0;w<words;w++)for(let bits=pattern[i*words+w];bits!==0;bits&=bits-1)links[((w<<5)+lowest(bits))*words+(i>>5)]|=1<<(i&31);
 }
 for(let i=0;i<size;i++)links[i*words+(i>>5)]&=~(1<<(i&31));
 const count=v=>{v-=v>>>1&0x55555555;v=(v&0x33333333)+(v>>>2&0x33333333);return (v+(v>>>4)&0x0f0f0f0f)*0x01010101>>>24;};
 const degree=new Int32Array(size),measure=i=>{let n=0;for(let w=0;w<words;w++)n+=count(links[i*words+w]);degree[i]=n;};for(let i=0;i<size;i++)measure(i);
 for(let k=0;k<size;k++){
  let next=-1,best=Infinity;for(let i=0;i<size;i++)if(left[i]){const cost=degree[i]+(ready[i]?0:size);if(cost<best){best=cost;next=i;}}
  order[k]=next;left[next]=0;const own=next*words;
  for(let w=0;w<words;w++)for(let bits=links[own+w];bits!==0;bits&=bits-1){
   const j=(w<<5)+lowest(bits),row=j*words;for(let v=0;v<words;v++)links[row+v]|=links[own+v];
   links[row+(j>>5)]&=~(1<<(j&31));links[row+(next>>5)]&=~(1<<(next&31));ready[j]=1;measure(j);
  }
 }
 return order;
}

export class LinearSolver {
 constructor(size){
  this.size=size;
  this.words=size+31>>5;
  this.values=new Float64Array(size*size);
  this.snapshot=new Float64Array(size*size);
  this.lu=new Float64Array(size*size);
  this.known=new Uint8Array(size*size);
  this.entries=[]; // row*size+column of every entry stamped so far
  this.rowBits=new Int32Array(size*this.words);
  this.columnBits=new Int32Array(size*this.words);
  this.pending=new Int32Array(this.words);
  this.rowAt=new Int32Array(size); // row of the matrix at each place of the elimination
  this.placeOf=new Int32Array(size);
  this.columns=new Int32Array(size);
  this.work=new Float64Array(size);
  this.plain=Int32Array.from({length:size},(_,i)=>i);
  this.sorted=size>=ORDERED_SIZE?{entries:-1,order:this.plain,positionOf:this.plain}:null;
  this.order=this.positionOf=this.plain; // unknown at each place, and the other way round
  this.valid=false;
  this.factorizations=0;
  this.reuses=0;
 }
 clear(){const {values,entries}=this;for(let e=0;e<entries.length;e++)values[entries[e]]=0;}
 add(row,column,value){
  const at=row*this.size+column;
  if(this.known[at]===0){this.known[at]=1;this.entries.push(at);}
  this.values[at]+=value;
 }
 // The matrix as an array of rows, for the small-signal analyses.
 matrix(){return Array.from({length:this.size},(_,i)=>this.values.slice(i*this.size,(i+1)*this.size));}
 load(A){
  this.clear();const {size}=this;
  for(let i=0;i<size;i++){const row=A[i];for(let j=0;j<size;j++)if(row[j]!==0)this.add(i,j,row[j]);}
 }
 sameMatrix(){
  if(!this.valid)return false;
  const {values,snapshot,entries}=this;
  for(let e=0;e<entries.length;e++)if(values[entries[e]]!==snapshot[entries[e]])return false;
  return true;
 }
 factor(){
  const {size,sorted,entries}=this;this.valid=false;
  if(sorted){
   if(sorted.entries!==entries.length){
    const {words}=this,pattern=new Int32Array(size*words);for(const at of entries){const i=Math.floor(at/size),j=at-i*size;pattern[i*words+(j>>5)]|=1<<(j&31);}
    sorted.order=eliminationOrder(pattern,size,words);sorted.positionOf=new Int32Array(size);for(let i=0;i<size;i++)sorted.positionOf[sorted.order[i]]=i;sorted.entries=entries.length;
   }
   try{this.eliminate(sorted.order,sorted.positionOf,KEEP_DIAGONAL);return;}catch(error){if(!(error instanceof SingularMatrixError))throw error;}
   // The plain order decides, and names the same unknown as always.
  }
  this.eliminate(this.plain,this.plain,1);
 }
 // The pivot stays on the diagonal while it is at least `keep` times the largest candidate.
 eliminate(order,positionOf,keep){
  const {size,words,values,snapshot,lu,entries,rowBits,columnBits,pending,rowAt,placeOf,columns}=this;
  for(let i=0;i<size;i++)for(let w=0;w<words;w++)for(let bits=rowBits[i*words+w];bits!==0;bits&=bits-1)lu[i*size+(w<<5)+lowest(bits)]=0;
  rowBits.fill(0);columnBits.fill(0);this.order=order;this.positionOf=positionOf;
  for(let e=0;e<entries.length;e++){
   const at=entries[e],value=values[at];snapshot[at]=value;if(value===0)continue;
   const row=at/size|0,i=positionOf[row],j=positionOf[at-row*size];
   lu[i*size+j]=value;rowBits[i*words+(j>>5)]|=1<<(j&31);columnBits[j*words+(i>>5)]|=1<<(i&31);
  }
  for(let i=0;i<size;i++)rowAt[i]=placeOf[i]=i;
  pending.fill(-1);if(size&31)pending[words-1]=(1<<(size&31))-1;
  for(let k=0;k<size;k++){
   // Rows are not moved: their places are. Equal candidates go by place, as if they had been.
   const column=k*words,diagonalSize=Math.abs(lu[rowAt[k]*size+k]);let pivot=rowAt[k],place=k,best=diagonalSize;
   for(let w=0;w<words;w++)for(let bits=columnBits[column+w]&pending[w];bits!==0;bits&=bits-1){
    const i=(w<<5)+lowest(bits),value=Math.abs(lu[i*size+k]);
    if(value>best||value===best&&placeOf[i]<place){best=value;pivot=i;place=placeOf[i];}
   }
   if(!(best>=PIVOT_FLOOR))throw new SingularMatrixError(order[k]);
   if(place!==k&&keep<1&&diagonalSize>=keep*best){pivot=rowAt[k];place=k;}
   if(place!==k){const held=rowAt[k];rowAt[k]=pivot;rowAt[place]=held;placeOf[pivot]=k;placeOf[held]=place;}
   pending[pivot>>5]&=~(1<<(pivot&31));
   const top=pivot*size,topBits=pivot*words,diagonal=lu[top+k];let filled=0;
   for(let w=k>>5;w<words;w++){
    let bits=rowBits[topBits+w];if(w===k>>5)bits&=(k&31)===31?0:-1<<(k&31)+1;
    for(;bits!==0;bits&=bits-1){const j=(w<<5)+lowest(bits);if(lu[top+j]!==0)columns[filled++]=j;}
   }
   for(let w=0;w<words;w++)for(let bits=columnBits[column+w]&pending[w];bits!==0;bits&=bits-1){
    const low=bits&-bits,i=(w<<5)+lowest(bits),row=i*size,own=i*words;
    if(lu[row+k]===0)continue;
    const factor=lu[row+k]/diagonal;lu[row+k]=factor;
    for(let m=0;m<filled;m++){const j=columns[m];lu[row+j]-=factor*lu[top+j];}
    // The row gains the entries of the pivot row that it did not have.
    for(let v=k>>5;v<words;v++){
     let fresh=rowBits[topBits+v]&~rowBits[own+v];if(v===k>>5)fresh&=-1<<(k&31);if(fresh===0)continue;rowBits[own+v]|=fresh;
     for(;fresh!==0;fresh&=fresh-1)columnBits[((v<<5)+lowest(fresh))*words+w]|=low;
    }
   }
  }
  this.valid=true;
  this.factorizations++;
 }
 // Solve with the stored factors. Returns a new array.
 substitute(b){
  const {size,words,lu,rowBits,rowAt,work,order}=this;
  for(let i=0;i<size;i++){
   const row=rowAt[i],from=row*size,own=row*words,last=i>>5;let value=b[order[row]];
   for(let w=0;w<=last;w++){
    let bits=rowBits[own+w];if(w===last)bits&=(1<<(i&31))-1;
    for(;bits!==0;bits&=bits-1){const j=(w<<5)+lowest(bits);value-=lu[from+j]*work[j];}
   }
   work[i]=value;
  }
  const x=new Array(size).fill(0);
  for(let i=size-1;i>=0;i--){
   const row=rowAt[i],from=row*size,own=row*words,first=i>>5;let value=work[i];
   for(let w=first;w<words;w++){
    let bits=rowBits[own+w];if(w===first)bits&=(i&31)===31?0:-1<<(i&31)+1;
    for(;bits!==0;bits&=bits-1){const j=(w<<5)+lowest(bits);value-=lu[from+j]*work[j];}
   }
   work[i]=value/lu[from+i];x[order[i]]=work[i];
  }
  return x;
 }
 // b - A x with twice the digits: the terms cancel almost completely, and the rest is what matters.
 residual(b,x){
  const {size,values,entries}=this,sum=Float64Array.from(b),carry=new Float64Array(size);
  for(let e=0;e<entries.length;e++){
   const at=entries[e],a=values[at];if(a===0)continue;
   const i=at/size|0,y=x[at-i*size],product=a*y;
   let t=SPLIT*a;const ah=t-(t-a),al=a-ah;t=SPLIT*y;const yh=t-(t-y),yl=y-yh,lost=ah*yh-product+ah*yl+al*yh+al*yl;
   const before=sum[i],after=before-product,moved=after-before;
   carry[i]+=before-(after-moved)-(product+moved)-lost;sum[i]=after;
  }
  for(let i=0;i<size;i++)sum[i]+=carry[i];
  return sum;
 }
 // Solve what was stamped.
 solveStamped(b){
  if(this.sameMatrix())this.reuses++;else this.factor();
  const x=this.substitute(b);
  if(this.sorted){const correction=this.substitute(this.residual(b,x));for(let i=0;i<x.length;i++)if(Number.isFinite(correction[i]))x[i]+=correction[i];}
  for(let i=0;i<x.length;i++)if(!Number.isFinite(x[i])||Math.abs(x[i])>1e12)throw new OutOfRangeError();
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
