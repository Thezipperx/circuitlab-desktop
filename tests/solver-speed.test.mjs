// The solver walks only what exists, and gives the same answers as a dense elimination.
import test from 'node:test';import assert from 'node:assert/strict';
import {LinearSolver,SingularMatrixError,eliminationOrder} from '../dist/solver.mjs';import {simulate} from '../dist/engine.mjs';import {makeComponent} from '../dist/catalog.mjs';import {settle,complete} from '../dist/device-core.mjs';
let seed=7;const random=()=>(seed=seed*16807%2147483647)/2147483647;
// Plain elimination with the largest pivot: the reference.
function dense(A,b){
 const n=b.length,m=A.map((r,i)=>[...r,b[i]]);
 for(let k=0;k<n;k++){let p=k;for(let i=k+1;i<n;i++)if(Math.abs(m[i][k])>Math.abs(m[p][k]))p=i;[m[k],m[p]]=[m[p],m[k]];for(let i=k+1;i<n;i++){const f=m[i][k]/m[k][k];if(f===0)continue;m[i][k]=0;for(let j=k+1;j<=n;j++)if(m[k][j]!==0)m[i][j]-=f*m[k][j];}}
 const x=Array(n);for(let i=n-1;i>=0;i--){let v=m[i][n];for(let j=i+1;j<n;j++)v-=m[i][j]*x[j];x[i]=v/m[i][i];}return x;
}
// Conductances between random nodes, and voltage sources with an empty diagonal.
function network(nodes,sources,spread=0){
 const n=nodes+sources,A=Array.from({length:n},()=>Array(n).fill(0)),b=Array(n).fill(0);
 for(let i=0;i<nodes;i++){A[i][i]+=1e-3;for(let k=0;k<2;k++){const j=Math.floor(random()*nodes);if(j===i)continue;const g=10**(random()*spread*2-spread)*.01;A[i][i]+=g;A[j][j]+=g;A[i][j]-=g;A[j][i]-=g;}b[i]=random()-.5;}
 for(let s=0;s<sources;s++){A[nodes+s][s]=A[s][nodes+s]=1;b[nodes+s]=random()*10;}return {A,b};
}
test('a small circuit gives the same bits as a dense elimination',()=>{
 for(let t=0;t<60;t++){const {A,b}=network(5+t%30,t%4,3),x=new LinearSolver(b.length).solve(A,b);assert.deepEqual(x,dense(A,b));}
});
test('a large circuit agrees with the dense elimination, and its factors stay nearly empty',()=>{
 for(let t=0;t<6;t++){const {A,b}=network(150,8,1),solver=new LinearSolver(b.length),x=solver.solve(A,b),y=dense(A,b);x.forEach((v,i)=>assert.ok(Math.abs(v-y[i])<1e-9,`${v} ${y[i]}`));}
 // A star is full if its centre goes first, and gains nothing if it goes last.
 const n=60,A=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?i?1:n:i===0||j===0?-.5:0)),solver=new LinearSolver(n);solver.solve(A,Array(n).fill(1));
 assert.equal(solver.elimination.cells.length-1,3*n-2);
});
test('refinement keeps the rounding of a stiff circuit far below the tolerance of the engine',()=>{
 for(let t=0;t<8;t++){
  const {A,b}=network(120,6,6),solver=new LinearSolver(b.length),x=solver.solve(A,b),again=solver.substitute(solver.residual(b,x));
  assert.ok(Math.max(...again.map(Math.abs))<1e-11,String(Math.max(...again.map(Math.abs))));
 }
});
test('a singular circuit names the same unknown with either order',()=>{
 for(const n of [12,80]){const {A,b}=network(n,0);for(let i=0;i<n;i++)A[5][i]=A[i][5]=0;assert.throws(()=>new LinearSolver(n).solve(A,b),e=>e instanceof SingularMatrixError&&e.unknown===5);}
});
test('an entry that appears later and one that disappears are both noticed',()=>{
 const {A,b}=network(70,2),solver=new LinearSolver(72);solver.solve(A,b);solver.solve(A,b);assert.equal(solver.factorizations,1);assert.equal(solver.reuses,1);
 A[3][60]=A[60][3]=-.2;const y=dense(A,b);solver.solve(A,b).forEach((v,i)=>assert.ok(Math.abs(v-y[i])<1e-9));A[3][60]=A[60][3]=0;const z=dense(A,b);solver.solve(A,b).forEach((v,i)=>assert.ok(Math.abs(v-z[i])<1e-9));assert.equal(solver.factorizations,3);
 assert.deepEqual(solver.matrix().map(r=>Array.from(r)),A);
});
test('the order takes every unknown once',()=>{
 const n=65,words=3,pattern=new Int32Array(n*words);for(let i=0;i<n;i++)for(const j of [i,(i*7+3)%n])pattern[i*words+(j>>5)]|=1<<(j&31);
 assert.deepEqual([...eliminationOrder(pattern,n,words)].sort((a,b)=>a-b),Array.from({length:n},(_,i)=>i));
});
test('what is remembered about a part belongs to one simulation',()=>{
 const part={type:'x',value:1},own=settle(part),defaults=()=>({value:0,extra:2});assert.deepEqual(complete(own,defaults),{type:'x',value:1,extra:2});assert.equal(complete(own,defaults),complete(own,defaults));part.value=5;assert.equal(complete(part,defaults).value,5);assert.equal(complete(settle(part),defaults).value,5);
 const c=(type,value,nets,more={})=>Object.assign(makeComponent(type,0,0,[]),{id:type,ref:type,value,netPins:Object.fromEntries(nets.map((n,i)=>[i,n])),...more}),led=c('led',2,['B','GND']),p={version:1,id:'p',name:'p',wires:[],components:[c('ground',0,['GND']),c('dc',9,['A','GND']),c('resistor',1000,['A','B']),led]};
 const before=simulate(p,{mode:'dc',semiconductors:'physical'}).readings.led.voltage;led.value=3;const after=simulate(p,{mode:'dc',semiconductors:'physical'}).readings.led.voltage;assert.ok(after-before>.8,`${before} ${after}`);
});
// The definition, looking at every unknown each time: the first of those with the lowest cost.
function plainOrder(pattern,size,words){
 const links=Array.from({length:size},()=>new Set()),ready=[],left=new Set(Array.from({length:size},(_,i)=>i)),order=[];
 for(let i=0;i<size;i++)for(let j=0;j<size;j++)if(pattern[i*words+(j>>5)]>>>(j&31)&1){if(i===j)ready[i]=true;else{links[i].add(j);links[j].add(i);}}
 while(left.size){
  let next=-1,best=Infinity;for(const i of left){const cost=links[i].size+(ready[i]?0:size);if(cost<best){best=cost;next=i;}}
  order.push(next);left.delete(next);for(const j of links[next]){for(const i of links[next])if(i!==j)links[j].add(i);links[j].delete(next);ready[j]=true;}
 }
 return order;
}
test('el orden de eliminación es el de siempre, también con empates y sin diagonal',()=>{
 let seed=11;const next=()=>(seed=seed*48271%2147483647)/2147483647;
 for(let t=0;t<150;t++){
  const size=1+Math.floor(next()*(t%10?70:200)),words=size+31>>5,pattern=new Int32Array(size*words),density=next()*next()*.2,diagonal=next();
  for(let i=0;i<size;i++)for(let j=0;j<size;j++)if(next()<(i===j?diagonal:density))pattern[i*words+(j>>5)]|=1<<(j&31);
  assert.deepEqual([...eliminationOrder(pattern,size,words)],plainOrder(pattern,size,words));
 }
});
test('varios circuitos que se calculan por turnos no se mezclan',()=>{
 // Other values bring other pivots: each program goes on being written while the others are too.
 const sizes=[150,60,90,20],turns=6,systems=sizes.map(n=>{const {A,b}=network(n,3);return Array.from({length:turns},(_,t)=>({b,A:A.map((row,i)=>Array.from(row,(v,j)=>i===j&&(i+t)%3===0?v*1e-3**(t%3):v))}));});
 const alone=systems.map(list=>{const solver=new LinearSolver(list[0].b.length);return list.map(({A,b})=>solver.solve(A,b));});
 // So many patterns in between that the programs above are forgotten.
 for(let k=2;k<44;k++)new LinearSolver(k).solve(Array.from({length:k},(_,i)=>Array.from({length:k},(_,j)=>i===j?1:0)),Array(k).fill(1));
 const solvers=systems.map(list=>new LinearSolver(list[0].b.length));
 for(let t=0;t<turns;t++)systems.forEach((list,i)=>assert.deepEqual(solvers[i].solve(list[t].A,list[t].b),alone[i][t]));
});
