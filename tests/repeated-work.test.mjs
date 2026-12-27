// What was already worked out is not worked out again, and nothing shows it: every digit is the same.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {simulate} from '../dist/engine.mjs';import {FlatCircuit} from '../dist/flat-circuit.mjs';import {LinearSolver} from '../dist/solver.mjs';import {samplingPlan} from '../dist/sampling.mjs';import {normalizeSimulation} from '../dist/settings.mjs';import {validateProject} from '../dist/project.mjs';
const circuit=name=>validateProject(JSON.parse(fs.readFileSync(new URL('../dist/circuitos/'+name+'.circuitlab',import.meta.url))));
// Several stretches in a row, as a live picture asks for them.
function live(name,stretches=5){
 const project=circuit(name),s=normalizeSimulation(project.simulation),plan=samplingPlan(project,{mode:'transient',duration:s.duration,steps:s.steps}),out=[];let initialState=null;
 for(let k=0;k<stretches;k++){
  const {series,readings,state,solverStats,warnings}=simulate(project,{mode:'transient',duration:20*plan.duration/plan.steps,steps:20,integration:s.integration,semiconductors:s.semiconductors,initialConditions:s.initialConditions,timestep:s.timestep,temperature:s.temperature,captureEvents:true,compactCapture:true,initialState,kept:true});
  out.push({series,readings,state,solverStats,warnings});initialState=state;
 }
 return out;
}
const own=FlatCircuit.prototype.look;
/** The same calculation without following the voltages, or following them always. */
function forced(look,work){FlatCircuit.prototype.look=look;try{return work();}finally{FlatCircuit.prototype.look=own;}}
const never=function(){this.watching=this.standing=false;this.linear.remembers=false;},always=function(x){this.follow(this.seen,x,this.turns);};
for(const name of ['bus-de-datos','banco-de-contadores','computadora-8-bits','multiplicador-serie','sintetizador-pll','anillo-de-seis-placas','estacion-de-medicion','fuente-conmutada-240w'])test('saltear lo repetido no cambia ningún dígito: '+name,()=>{
 const plain=forced(never,()=>live(name));assert.deepEqual(live(name),plain);assert.deepEqual(forced(always,()=>live(name)),plain);
});
test('en un circuito digital la mayoría de las vueltas repite la anterior, y no se vuelven a sumar',()=>{
 let rounds=0,skipped=0;const stands=FlatCircuit.prototype.stands;FlatCircuit.prototype.stands=function(x){const same=stands.call(this,x);rounds++;if(same)skipped++;return same;};
 try{live('banco-de-contadores',2);}finally{FlatCircuit.prototype.stands=stands;}
 assert.ok(skipped>rounds/3,`${skipped} de ${rounds}`);
});
test('un sistema igual al anterior tiene la misma respuesta, y uno distinto no la hereda',()=>{
 const n=60,A=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?4:Math.abs(i-j)===1?-1:0)),b=Array.from({length:n},(_,i)=>i%7-3),solver=new LinearSolver(n),fresh=(A,b)=>new LinearSolver(n).solve(A,b);
 const first=solver.solve(A,b);assert.deepEqual(solver.solve(A,b),first);assert.equal(solver.factorizations,1);assert.equal(solver.reuses,1);
 const other=b.map(v=>v+1);assert.deepEqual(solver.solve(A,other),fresh(A,other));A[3][3]=5;assert.deepEqual(solver.solve(A,other),fresh(A,other));
 // A system that cannot be solved leaves nothing behind.
 const broken=A.map(r=>r.slice());for(let i=0;i<n;i++)broken[5][i]=broken[i][5]=0;assert.throws(()=>solver.solve(broken,other));assert.deepEqual(solver.solve(A,other),fresh(A,other));
});
