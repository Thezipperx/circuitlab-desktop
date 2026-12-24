// Dense linear algebra for modified nodal analysis.
//
// LinearSolver keeps the LU factors of the last matrix. Linear circuits, and any
// non-linear circuit once its operating region stops changing, restamp the same
// matrix on every step: those solves then cost O(n^2) instead of O(n^3).

export class OutOfRangeError extends Error{constructor(){super('Resultado fuera de rango: revisá valores extremos o fuentes sin resistencia.');this.name='OutOfRangeError';}}
export class SingularMatrixError extends Error {
 constructor(unknown){
  super('Circuito singular: revisá nodos flotantes, cortocircuitos y fuentes ideales en paralelo.');
  this.name='SingularMatrixError';
  this.unknown=unknown;
 }
}

const PIVOT_FLOOR=1e-16;

export class LinearSolver {
 constructor(size){
  this.size=size;
  this.lu=new Float64Array(size*size);
  this.snapshot=new Float64Array(size*size);
  this.permutation=new Int32Array(size);
  this.work=new Float64Array(size);
  this.columns=new Int32Array(size);
  this.valid=false;
  this.factorizations=0;
  this.reuses=0;
 }
 // A is an array of row-like arrays. It is never modified, so the caller can
 // keep the Jacobian of the converged iteration for small-signal analyses.
 sameMatrix(A){
  if(!this.valid)return false;
  const {size,snapshot}=this;
  for(let i=0,at=0;i<size;i++){
   const row=A[i];
   for(let j=0;j<size;j++,at++)if(row[j]!==snapshot[at])return false;
  }
  return true;
 }
 factor(A){
  const {size,lu,snapshot,permutation,columns}=this;
  this.valid=false;
  for(let i=0,at=0;i<size;i++){
   const row=A[i];
   for(let j=0;j<size;j++,at++){lu[at]=row[j];snapshot[at]=row[j];}
   permutation[i]=i;
  }
  for(let k=0;k<size;k++){
   let pivot=k,best=Math.abs(lu[k*size+k]);
   for(let i=k+1;i<size;i++){const value=Math.abs(lu[i*size+k]);if(value>best){best=value;pivot=i;}}
   if(!(best>=PIVOT_FLOOR))throw new SingularMatrixError(k);
   if(pivot!==k){
    for(let j=0;j<size;j++){const held=lu[k*size+j];lu[k*size+j]=lu[pivot*size+j];lu[pivot*size+j]=held;}
    const held=permutation[k];permutation[k]=permutation[pivot];permutation[pivot]=held;
   }
   const diagonal=lu[k*size+k];
   // Most of a circuit matrix is zero: only the columns that the pivot row fills change.
   let filled=0;for(let j=k+1,at=k*size+k+1;j<size;j++,at++)if(lu[at]!==0)columns[filled++]=j;
   for(let i=k+1;i<size;i++){
    const at=i*size+k;
    if(lu[at]===0)continue;
    const factor=lu[at]/diagonal;
    lu[at]=factor;
    const row=i*size,top=k*size;for(let m=0;m<filled;m++){const j=columns[m];lu[row+j]-=factor*lu[top+j];}
   }
  }
  this.valid=true;
  this.factorizations++;
 }
 // Solve with the stored factors. Returns a new array.
 substitute(b){
  const {size,lu,permutation,work}=this;
  for(let i=0;i<size;i++){
   let value=b[permutation[i]];
   for(let j=0;j<i;j++)value-=lu[i*size+j]*work[j];
   work[i]=value;
  }
  const x=new Array(size);
  for(let i=size-1;i>=0;i--){
   let value=work[i];
   for(let j=i+1;j<size;j++)value-=lu[i*size+j]*x[j];
   x[i]=value/lu[i*size+i];
  }
  return x;
 }
 solve(A,b){
  if(this.sameMatrix(A))this.reuses++;else this.factor(A);
  const x=this.substitute(b);
  for(let i=0;i<x.length;i++)if(!Number.isFinite(x[i])||Math.abs(x[i])>1e12)throw new OutOfRangeError();
  return x;
 }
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
