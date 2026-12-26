// A move never breaks a connection: what hangs from a wire that goes along follows it, and what stays keeps its place (issue 19).
import test from 'node:test';
import assert from 'node:assert/strict';
import {pins,byType} from '../dist/catalog.mjs';
import {validateProject} from '../dist/project.mjs';
import {topology} from '../dist/engine.mjs';
import {examples,loadExample} from '../dist/examples.mjs';
import {allItems,copyItems,itemsInBox,mirrorGroup,normalizeBox,pasteItems,rigidWires,rotateGroup,translate} from '../dist/selection.mjs';

const part=(type,ref,x,y,more={})=>({...byType[type],id:ref,ref,x,y,value:byType[type].value??0,rotation:0,...more}),wire=(id,...points)=>({id,points:points.map(([x,y])=>({x,y}))}),sheet=(components,wires)=>validateProject({version:1,id:'g',name:'Grupo',components,wires});
/** Which terminals are joined, without the names of the nodes. */
const joined=p=>{const {cp}=topology(p),groups=new Map();for(const c of p.components)(cp[c.id]||[]).forEach((n,i)=>groups.set(n,[...(groups.get(n)||[]),c.id+'.'+(i+1)]));return [...groups.values()].map(l=>l.sort().join(' ')).sort();};
const where=(p,id)=>p.wires.find(w=>w.id===id).points.map(q=>[q.x,q.y]);
// The drawing of the issue: two resistors joined by a straight wire, and a third one that hangs from the middle of it.
const branch=()=>sheet([part('resistor','R1',100,100),part('resistor','R2',400,100),part('resistor','R3',250,250,{rotation:90}),part('ground','GND1',250,330)],[wire('line',[150,100],[350,100]),wire('drop',[250,100],[250,200])]);

test('la derivación de un cable que se mueve con sus partes lo sigue',()=>{
 const p=branch(),before=joined(p),ids=new Set(['R1','R2']);assert.deepEqual([...rigidWires(p,ids)],['line']);const up=translate(p,ids,0,-30);
 assert.deepEqual(joined(up),before);assert.deepEqual([where(up,'line'),where(up,'drop')],[[[150,70],[350,70]],[[250,70],[250,200]]]);validateProject(up);
 // To the side, the branch stays straight while it still finds the wire under it.
 const side=translate(p,ids,40,0);assert.deepEqual([joined(side),where(side,'drop')],[before,[[250,100],[250,200]]]);const far=translate(p,ids,140,-20);assert.deepEqual(joined(far),before);
 assert.deepEqual(joined(mirrorGroup(p,ids)),before);const all=allItems(p);assert.deepEqual(joined(rotateGroup(p,all)),before);
});
test('lo que se elige entero viaja entero, sin dibujar nada de nuevo',()=>{
 const p=branch(),ids=new Set(['R1','R2','R3']);assert.deepEqual([...rigidWires(p,ids)].sort(),['drop','line']);const next=translate(p,ids,-200,50);assert.deepEqual([where(next,'line'),where(next,'drop')],[[[-50,150],[150,150]],[[50,150],[50,250]]]);
 // R3 touched the ground directly: a wire joins them now.
 assert.deepEqual([joined(next),next.wires.length],[joined(p),3]);
 // A copy brings the branch too, and wires that meet at one point.
 const {project}=pasteItems(p,copyItems(p,ids),{x:900,y:900});assert.equal(project.wires.length,4);const own=joined(project).filter(g=>!/R1|R2|R3|GND1/.test(g));assert.ok(own.some(g=>g.split(' ').length===3));
 const star=sheet([part('resistor','R1',0,0),part('resistor','R2',300,0),part('resistor','R3',150,150,{rotation:90})],[wire('a',[50,0],[150,0]),wire('b',[250,0],[150,0]),wire('c',[150,100],[150,0])]);assert.equal(copyItems(star,ids).wires.length,3);assert.equal(copyItems(star,new Set(['R1'])).wires.length,0);
});
test('un cable con más cosas que se quedan que las que se mueven no se mueve',()=>{
 const rail=sheet([part('resistor','R1',-50,0),part('resistor','R2',450,0),...[50,150,250,350].map((x,i)=>part('resistor','R'+(i+3),x,150,{rotation:90}))],[wire('rail',[0,0],[400,0]),...[50,150,250,350].map((x,i)=>wire('w'+i,[x,0],[x,100]))]),ids=new Set(['R1','R2']),next=translate(rail,ids,0,-40);
 assert.equal(rigidWires(rail,ids).size,0);assert.deepEqual(joined(next),joined(rail));for(let i=0;i<4;i++)assert.deepEqual(where(next,'w'+i),where(rail,'w'+i));
 // Chosen with them, it goes, and the branches follow.
 const chosen=translate(rail,new Set([...ids,'rail']),0,-40);assert.deepEqual([joined(chosen),where(chosen,'rail'),where(chosen,'w2')],[joined(rail),[[0,-40],[400,-40]],[[250,-40],[250,100]]]);
});
test('elegido con sus partes, un cable que va a algo que se queda se estira',()=>{
 const p=branch(),next=translate(p,new Set(['R3','drop']),60,20);assert.deepEqual(joined(next),joined(p));assert.deepEqual(where(next,'line'),where(p,'line'));
});
test('un cable solo se corre sin soltarse de sus puntas',()=>{
 const p=branch(),before=joined(p),up=translate(p,new Set(['line']),0,-40);assert.deepEqual([joined(up),where(up,'line'),where(up,'drop')],[before,[[150,100],[150,60],[350,60],[350,100]],[[250,60],[250,200]]]);
 // Along itself, there is nothing to move.
 assert.deepEqual(where(translate(p,new Set(['line']),30,0),'line'),where(p,'line'));
 // It does not join another net on its way, and a loose end does reach where it is taken.
 const two=sheet([part('resistor','R1',0,0),part('resistor','R2',300,0),part('resistor','R3',150,-100,{rotation:90})],[wire('a',[50,0],[250,0]),wire('loose',[400,200],[500,200])]);assert.throws(()=>translate(two,new Set(['a']),0,-50),/tocaría otra conexión/);assert.deepEqual(where(translate(two,new Set(['loose']),-50,-200),'loose'),[[350,0],[450,0]]);
 const both=translate(p,new Set(['line','drop']),0,-40);assert.deepEqual(joined(both),before);
});
test('un pin sobre el cable de otro no lo pierde cuando el cable se vuelve a dibujar',()=>{
 // One wire goes over three terminals of a chip and ends at something that stays.
 const chip=part('mux','U1',0,0),at=pins(chip).filter(q=>q.x===pins(chip)[0].x).sort((a,b)=>a.y-b.y).slice(0,3),x=at[0].x,p=sheet([chip,part('resistor','R1',x,at[2].y+150,{rotation:90})],[wire('w',[x,at[0].y],[x,at[2].y+100])]);
 for(const [dx,dy]of [[-60,0],[80,-40],[0,-70]])assert.deepEqual(joined(translate(p,new Set(['U1']),dx,dy)),joined(p),`${dx},${dy}`);
});
test('de derecha a izquierda se elige todo lo que se toca, también un cable sin sus puntas',()=>{
 const p=branch(),box=normalizeBox({x:240,y:110},{x:210,y:90});assert.deepEqual([...itemsInBox(p,box,{crossing:true})],['line']);assert.equal(itemsInBox(p,box).size,0);assert.deepEqual([...itemsInBox(p,{x:240,y:120,w:20,h:20},{crossing:true})],['drop']);assert.equal(itemsInBox(p,{x:255,y:105,w:20,h:20},{crossing:true}).size,0);
});
test('ningún movimiento al azar pierde ni mezcla conexiones',()=>{
 let seed=20;const rnd=()=>{seed=seed*1103515245+12345&0x7fffffff;return seed/0x7fffffff;},step=()=>Math.round(rnd()*16-8)*10;let done=0,refused=0;
 for(let e=0;e<examples.length;e+=4){
  const p=validateProject(loadExample(examples[e].id)),before=topology(p).cp,xs=p.components.map(c=>c.x),ys=p.components.map(c=>c.y),x=Math.min(...xs)-60,y=Math.min(...ys)-60,w=Math.max(...xs)-x+60,h=Math.max(...ys)-y+60;
  for(const crossing of [true,false,null]){
   const ids=crossing===null?new Set([p.wires[Math.floor(rnd()*p.wires.length)]?.id]):itemsInBox(p,normalizeBox({x:x+rnd()*w,y:y+rnd()*h},{x:x+rnd()*w,y:y+rnd()*h}),{crossing});if(!ids.size||ids.has(undefined))continue;let next;
   try{next=[()=>translate(p,ids,step(),step()),()=>rotateGroup(p,ids),()=>mirrorGroup(p,ids)][crossing===null?0:Math.floor(rnd()*3)]();}catch(error){assert.match(error.message,/No hay espacio|tocaría otra/);refused++;continue;}
   const after=topology(next).cp,there=new Map();for(const id of Object.keys(before))before[id].forEach((n,i)=>{assert.ok((there.get(n)??after[id][i])===after[id][i],`${examples[e].id}: se soltó ${id}.${i+1}`);there.set(n,after[id][i]);});validateProject(next);done++;
  }
 }
 assert.ok(done>150&&refused<done/4,`${done} hechos y ${refused} rechazados`);
});
test('mover todo es lo mismo que no mover nada',()=>{const p=validateProject(loadExample('component-555')),next=translate(p,allItems(p),70,-30);assert.deepEqual(joined(next),joined(p));assert.equal(next.wires.length,p.wires.length);assert.deepEqual(next.wires.map(w=>w.points.length),p.wires.map(w=>w.points.length));});
