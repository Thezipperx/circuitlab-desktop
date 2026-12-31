// What was reported about the netlists that come from other programs, against the 0.37.0. The numbers are those of ngspice 47.
import test from 'node:test';import assert from 'node:assert/strict';
import {importNetlist} from '../dist/spice-import.mjs';import {simulate} from '../dist/engine.mjs';import {validateProject} from '../dist/project.mjs';import {netlist,spiceNodes} from '../dist/spice-export.mjs';import {ngspice} from './ngspice.mjs';
const read=body=>importNetlist('Demo\n'+body+'\n.end'),out=(p,time)=>{const s=p.simulation,r=simulate(p,{mode:s.mode,duration:s.duration,steps:1000,initialConditions:s.initialConditions,temperature:s.temperature??27,semiconductors:'physical',timestep:'adaptive',accuracy:'fine',faults:false}),i=spiceNodes(p).findIndex(n=>n.toLowerCase()==='out');return (time===undefined?r.series.at(-1):r.series.reduce((a,b)=>Math.abs(b.time-time)<Math.abs(a.time-time)?b:a)).nodes[i];};
const gives=(body,volts,{time,off=1e-4,notes}={})=>{const r=read(body),got=out(validateProject(r.project),time);assert.ok(Math.abs(got-volts)<=off,`${got} en lugar de ${volts}\n${body}`);if(notes)assert.match(r.notes.join('\n'),notes);else assert.deepEqual(r.notes,[]);return r;};
const load='\nR1 out 0 1k\n.op';

test('.if deja una sola de sus ramas, con sus modelos y sus parámetros (issue 315)',()=>{
 gives('V1 in 0 10\n.if (1)\nR2 in out 1k\n.else\nR3 in out 3k\n.endif'+load,5);
 gives('.param m0=0 m1=1\nV1 in 0 10\n.IF (m0==1)\nR2 in out 1k\n.ELSEIF (m1==1)\nR3 in out 3k\n.ELSE\nR4 in out 9k\n.ENDIF'+load,2.5);
 gives('.param ok=0 ok2=1\nV1 in 0 10\n.IF (ok & ok2)\n.model RM R(R=1k)\n.ELSE\n.model RM R(R=4k)\n.ENDIF\nR2 in out RM 4k'+load,2);
 gives('.param a=1 b=0\nV1 in 0 10\n.if (a==1)\n.if (b==1)\nR2 in out 1k\n.else\nR2 in out 2k\n.endif\n.else\nR2 in out 7k\n.endif'+load,10/3);
 gives('V1 in 0 10\n.if (0)\n.param k=1k\n.else\n.param k=4k\n.endif\nR2 in out {k}'+load,2);
 // In a subcircuit it goes by the parameters of each copy.
 const two=gives('V1 in 0 10\n.subckt div a b k=1\n.if (k==1)\nRa a b 1k\n.else\nRa a b 3k\n.endif\n.ends\nX1 in out div k=2\nX2 out 0 div k=1\n.op',2.5);assert.equal(two.project.components.filter(c=>c.type==='resistor').length,2);
 gives('V1 in 0 10\nR3 in out 1k\n.if (noesta==1)\nR2 in out 1k\n.else\nR2 in out 1k\n.endif'+load,5,{notes:/No se pudo calcular la condición «\.if \(noesta==1\)»/});
});
test('dos bobinas acopladas empiezan con la corriente que dicen (issue 316)',async()=>{
 const body='L1 out 0 1 IC=1\nL2 y 0 1\nK1 L1 L2 0.5\nR2 y 0 1\nR1 out 0 1\n.tran 10u 1m UIC',r=gives(body,-.999867,{time:1e-4});
 assert.equal(r.project.components.find(c=>c.type==='transformer').primaryIc,1);
 const three=gives('L1 out 0 1m IC=0.5\nL2 y 0 4m\nL3 z 0 1m IC=0.1\nK1 L1 L2 L3 0.8\nR3 z 0 5\nR2 y 0 10\nR1 out 0 1\n.tran 1u 1m UIC',-.41848,{time:1e-4,off:2e-3});
 // And they go back to a netlist with it.
 const text=netlist(validateProject(three.project));assert.match(text,/IC=0\.5/);assert.match(text,/IC=0\.1/);if(ngspice){const {x}=await ngspice({x:text});assert.ok(Math.abs(x.value('OUT',1e-4)+.41848)<2e-3);}
});
test('lo que sigue a $ es un comentario, también sin espacio; los nodos de PSpice se conservan (issue 317)',()=>{
 gives('V1 in 0 10\nR2 in out 1k $comment M=2'+load,5);gives('V1 in 0 10\nR2 in out 1k $ comment M=2'+load,5);gives('V1 $N_0001 0 10\nR2 $N_0001 out 1k'+load,5);
});
test('un parámetro puede llamarse v1 o v2 (issue 318)',()=>{
 for(const name of ['v1','v2','v3','t'])gives(`.param ${name}=7\nB1 out 0 V={${name}}`+load,7,{off:1e-4});gives('.param v2=3\nV1 in 0 5\nB1 out 0 V={v2*V(in)+V(in)}'+load,20,{off:1e-3});
});
test('el coeficiente TC de una parte va antes que el de su modelo (issue 319)',()=>{
 for(const own of ['TC=0.01','TC1=0.01'])gives(`V1 in 0 10\nR2 in out 1k rmod ${own}\n.model rmod R(TC1=0.02)\n.temp 77`+load,4);gives('V1 in 0 10\nR2 in out 1k rmod\n.model rmod R(TC1=0.02)\n.temp 77'+load,10/3);
});
test('una fuente B cambia con la temperatura (issue 320)',()=>{
 const notes=/B1: tiene el valor que le corresponde a 77 °C/;gives('V1 in 0 5\nB1 out 0 V={v(in)} TC1=0.01\n.temp 77'+load,7.5,{notes});gives('V1 in 0 5\nB1 out 0 V={v(in)} TC2=0.0001\n.temp 77'+load,6.25,{notes});gives('V1 in 0 5\nB1 0 out I={v(in)*1m} TC1=0.01 TC2=0.0001\n.temp 77'+load,8.75,{notes});
});
test('gnd! es una red como cualquier otra, salvo que no haya un nodo 0 (issue 321)',()=>{
 gives('V1 in 0 10\nR2 in gnd! 1k\nR3 gnd! out 1k'+load,10/3);gives('V1 in gnd! 10\nR2 in out 1k\nR1 out gnd! 1k\n.op',5,{notes:/gnd! quedó como tierra/});
});
