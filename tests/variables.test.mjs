import test from 'node:test';
import assert from 'node:assert/strict';
import {solveVariables,valueOf,variableName,formulaIn,formulaValue,applyVariables,withVariables,keepFormulas,followVariables,usedBy,variablesOf,VARIABLE_TARGET} from '../dist/variables.mjs';
import {readFormula,fieldValue,VariablesPanel} from '../dist/variables-ui.mjs';
import {buildProject,describeParts,setFields,setVariables,addParts} from '../dist/circuit-builder.mjs';
import {validateProject} from '../dist/project.mjs';
import {runAnalysis,sweepTargets} from '../dist/analysis.mjs';
import {simulate} from '../dist/engine.mjs';
import {labelLayout} from '../dist/labels.mjs';
import {importNetlist} from '../dist/spice-import.mjs';
import {netlist} from '../dist/spice-export.mjs';
import {editor} from './editor-fixture.mjs';
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<=e*Math.max(1,Math.abs(b)),`${a} ≠ ${b}`);
const divider=()=>buildProject({variables:{Rload:'1k',Vin:'10',Rtop:'2*Rload'},parts:[{ref:'V1',type:'dc',value:'{Vin}',pins:['IN','GND']},{ref:'R1',type:'resistor',value:'{Rtop}',pins:['IN','OUT']},{ref:'R2',type:'resistor',value:'{Rload}',pins:['OUT','GND']}]}).project;
const part=(p,ref)=>p.components.find(c=>c.ref===ref);
const middle=p=>{const r=simulate(p,{mode:'dc'});return r.state.voltages?.[r.topology.cp[part(p,'R2').id][0]]??r.readings[part(p,'R2').id].voltage;};

test('una variable vale un número, una cantidad escrita como en cualquier campo, o una cuenta con otras',()=>{
 const {values,errors}=solveVariables([{name:'c',text:'a*b+1k'},{name:'a',text:'4k7'},{name:'b',text:'2'},{name:'t',text:'50 %'}].slice(0,3));assert.deepEqual(values,{a:4700,b:2,c:10400});assert.deepEqual(errors,{});
 near(valueOf('2*4k7+10m'),9400.01);near(valueOf('1/(2*pi*1k*100n)'),1591.5494309189535);near(valueOf('sqrt(2)*220'),311.1269837220809);assert.equal(valueOf('R47',{R47:12}),12);assert.equal(valueOf('R47',{}),.47);
});
test('una variable que depende de sí misma, o de una que no está, lo dice; las demás siguen valiendo',()=>{
 const {values,errors}=solveVariables([{name:'a',text:'b+1'},{name:'b',text:'a*2'},{name:'ok',text:'3'},{name:'x',text:'nada*2'},{name:'y',text:'x+1'},{name:'z',text:'1/0'}]);
 assert.deepEqual(values,{ok:3});assert.match(errors.a,/sí misma|Depende/);assert.match(errors.b,/sí misma|Depende/);assert.match(errors.x,/No hay una variable nada/);assert.match(errors.y,/Depende de x/);assert.match(errors.z,/no da un número/);
});
test('el nombre de una variable no puede ser el de una función, una constante ni otra variable',()=>{
 assert.equal(variableName(' Rload '),'Rload');for(const bad of ['','2R','a b','R-1','ñandú','x'.repeat(33)])assert.throws(()=>variableName(bad),/letras/);for(const taken of ['sin','PI','t','sqrt','e'])assert.throws(()=>variableName(taken),/constante o una función/);assert.throws(()=>variableName('rload',['Rload']),/Ya hay una variable Rload/);
});
test('un campo entiende {Rload}, {Rload} Ω y =2*Rload; lo demás sigue siendo un valor',()=>{
 assert.equal(formulaIn('value','{Rload}'),'Rload');assert.equal(formulaIn('value',' {2*Rload} Ω '),'2*Rload');assert.equal(formulaIn('value','=2*Rload'),'2*Rload');for(const plain of ['4k7','100','','{}'])assert.equal(formulaIn('value',plain),null);
 assert.equal(formulaIn('expression','v1*{G}+t'),'v1*{G}+t');assert.equal(formulaIn('expression','v1*2'),null);assert.equal(formulaValue('expression','v1*{G}-{H}',{G:3,H:-2}),'v1*3-(-2)');assert.equal(formulaValue('points','0 0, {T} {V}',{T:.001,V:-5}),'0 0, 0.001 -5');
});
test('las partes llevan el número de su fórmula, y cambian con la variable',()=>{
 const p=divider();assert.deepEqual([part(p,'V1').value,part(p,'R1').value,part(p,'R2').value],[10,2000,1000]);near(part(p,'R1').formulas.value.length,4);near(middle(p),10/3,1e-6);
 const next=setVariables(p,{Rload:'3k',Rtop:'1k'});assert.deepEqual([part(next,'R1').value,part(next,'R2').value],[1000,3000]);near(middle(next),7.5,1e-6);assert.equal(part(p,'R2').value,1000,'el proyecto anterior queda como estaba');
});
test('un cambio que deja a una parte con un valor imposible no se hace, y dice en cuál',()=>{
 const p=divider();assert.throws(()=>setVariables(p,{Rload:'0'}),/^Error: R\d: .*(positiv|mayor)/i);assert.throws(()=>setVariables(p,{Rload:'Rtop'}),/sí misma|Depende/);assert.throws(()=>setVariables(p,{Rload:'2*Nada'}),/No hay una variable Nada/);assert.throws(()=>setVariables(p,{X:null}),/No hay una variable X/);assert.throws(()=>setVariables(p,{'2x':1}),/letras/);assert.throws(()=>setVariables(p,'Rload=2'),/nombre: valor/);
});
test('cambiarle el nombre a una variable lo cambia en todo lo que la usa; eliminarla deja el número que había',()=>{
 const p=divider(),renamed=withVariables(p,p.variables.map(v=>v.name==='Rload'?{...v,name:'Rcarga'}:v),{from:'Rload',to:'Rcarga'});
 assert.equal(renamed.variables.find(v=>v.name==='Rtop').text,'2*Rcarga');assert.equal(part(renamed,'R2').formulas.value,'Rcarga');assert.equal(part(renamed,'R2').value,1000);
 const without=setVariables(p,{Rload:null});assert.equal(part(without,'R2').formulas,undefined);assert.equal(part(without,'R2').value,1000);assert.equal(without.variables.find(v=>v.name==='Rtop').text,'2*1000');assert.equal(part(without,'R1').formulas.value,'Rtop');assert.equal(part(without,'R1').value,2000);
 assert.equal(setVariables(without,{Rtop:null,Vin:null}).variables,undefined);
});
test('un archivo guarda variables y fórmulas; al abrirlo mandan las fórmulas, y lo que no se entiende deja su número',()=>{
 const p=divider(),copy=validateProject(JSON.parse(JSON.stringify(p)));assert.deepEqual(copy.variables,p.variables);assert.deepEqual(part(copy,'R1').formulas,{value:'Rtop'});
 const other=JSON.parse(JSON.stringify(p));other.variables[0].text='5k';part(other,'R1').formulas={value:'Falta*2'};part(other,'R1').value=77;const read=validateProject(other);assert.equal(part(read,'R2').value,5000);assert.equal(part(read,'R1').value,77);assert.equal(part(read,'R1').formulas,undefined);
 other.variables=[{name:'sin',text:'1'},null,{name:'ok',text:'2'},{name:'ok',text:'3'},{name:'v',text:5}];assert.deepEqual(validateProject(other).variables,[{name:'ok',text:'2'}]);
 const plain=JSON.parse(JSON.stringify(p));delete plain.variables;for(const c of plain.components)delete c.formulas;assert.equal('variables'in validateProject(plain),false);assert.ok(validateProject(plain).components.every(c=>!('formulas'in c)));
});
test('barrer una variable cambia a la vez todas las partes que la siguen',()=>{
 const p=divider(),target=sweepTargets(p).find(t=>t.component===VARIABLE_TARGET&&t.property==='Rload');assert.equal(target.label,'Variable Rload');assert.equal(target.value,1000);
 // R1 is twice R2: the middle does not move, and the current of the source is the one that does.
 const r=runAnalysis(p,{type:'dc',target,start:500,stop:2000,points:4,outputs:[{kind:'current',component:part(p,'R2').id,label:'I(R2)',unit:'A'},{kind:'drop',component:part(p,'R2').id,label:'V(R2)',unit:'V'}]}),traces=r.panels.flatMap(q=>q.traces),i=traces.find(t=>t.name==='I(R2)'),v=traces.find(t=>t.name==='V(R2)');
 for(const [k,x]of i.x.entries()){near(Math.abs(i.y[k]),10/(3*x),1e-6);near(Math.abs(v.y[k]),10/3,1e-6);}
 assert.throws(()=>runAnalysis(p,{type:'dc',target,start:-500,stop:500,points:3,outputs:[{kind:'current',component:part(p,'R2').id,label:'I(R2)',unit:'A'}]}),/Con Rload = -500, R/);
});
test('las partes que se cambian a mano dejan su fórmula; las que no, la conservan',()=>{
 const p=divider();part(p,'R2').value=470;keepFormulas(p);assert.equal(part(p,'R2').formulas,undefined);assert.equal(part(p,'R1').formulas.value,'Rtop');
 assert.deepEqual(usedBy(divider(),'Rload').map(c=>c.ref).sort(),['R1','R2']);
});
test('una parte que se pega sigue a la variable de este proyecto, o se queda con su número si no la hay',()=>{
 const p=divider(),copied=structuredClone(part(p,'R2')),next=setVariables(p,{Rload:'2k'});assert.equal(followVariables(next,structuredClone(copied)).value,2000);
 const alone=followVariables({components:[]},structuredClone(copied));assert.equal(alone.value,1000);assert.equal(alone.formulas,undefined);
});
test('el circuito en palabras dice las fórmulas y se puede armar de nuevo con ellas',()=>{
 const p=divider(),parts=describeParts(p);assert.equal(parts.find(o=>o.ref==='R1').value,'{Rtop}');const again=buildProject({variables:Object.fromEntries(p.variables.map(v=>[v.name,v.text])),parts}).project;assert.deepEqual(describeParts(again),parts);
 assert.equal(setFields(part(p,'R1'),{value:'{Rload/2}'},variablesOf(p)).value,500);assert.equal(setFields(part(p,'R1'),{value:'470'},variablesOf(p)).formulas,undefined);assert.throws(()=>setFields(part(p,'R1'),{value:'{Nada}'},variablesOf(p)),/value: No hay una variable Nada/);
 const more=addParts(p,[{ref:'R3',type:'resistor',value:'{Rload}',pins:['OUT','GND']}]).project;assert.equal(part(more,'R3').value,1000);assert.equal(part(more,'R3').formulas.value,'Rload');
 // A commercial part brings its own value.
 const z=buildProject({variables:{Vz:'6.8'},parts:[{ref:'D1',type:'zener',value:'{Vz}',pins:['A','GND']},{ref:'R1',type:'resistor',value:1000,pins:['A','GND']}]}).project;assert.equal(setFields(part(z,'D1'),{part:'1N4733A'},variablesOf(z)).formulas,undefined);
});
test('el campo de una parte muestra la fórmula y cuánto vale, y al lado de la parte se ven las dos',()=>{
 const p=divider(),r=part(p,'R1');assert.deepEqual(fieldValue('value',r.value,'Ω',r),{text:'{Rtop}',same:'= 2 kΩ'});assert.equal(fieldValue('value',4700,'Ω',{}).text,'4.7 kΩ');assert.deepEqual(readFormula(p,'value','{Rload*3}'),{formula:'Rload*3',value:3000});assert.equal(readFormula(p,'ref','{Rload}'),null);assert.equal(readFormula(p,'value','4k7'),null);
 assert.ok(labelLayout(p)[r.id].lines.includes('Rtop = 2 kΩ'));
});
test('en el editor, escribir {Rload} en un campo es un solo paso que se deshace, y el deslizador lo reemplaza',()=>{
 const x=editor(),r=x.ctx.project.components.find(c=>c.type==='resistor');x.ctx.project.variables=[{name:'Rload',text:'1k'}];x.ctx.selected=r.id;const start=r.value,steps=x.ctx.undoStack.length,el=x.property('value',String(start));
 el.value='{2*Rload}';x.get('properties').onchange({target:el});assert.equal(r.value,2000);assert.deepEqual({...r.formulas},{value:'2*Rload'});assert.equal(el.value,'{2*Rload}');assert.equal(el.equivalentOutput.textContent,'= 2 kΩ');assert.equal(x.ctx.undoStack.length,steps+1);
 // The same number, by hand: only the formula goes away.
 el.value='2k';x.get('properties').onchange({target:el});assert.equal(r.value,2000);assert.equal(r.formulas,undefined);assert.equal(x.ctx.undoStack.length,steps+2);
 el.value='{Nada}';x.get('properties').onchange({target:el});assert.equal(r.value,2000);assert.match(el.errorOutput.textContent,/No hay una variable Nada/);
 el.value='{Rload}';x.get('properties').onchange({target:el});assert.equal(r.formulas.value,'Rload');x.get('properties').onchange({target:{dataset:{property:'value'},value:'1500'}});assert.equal(r.value,1500);assert.equal(r.formulas,undefined);
});
test('la lista de variables agrega, cambia, cambia de nombre y elimina, y un error no toca el circuito',()=>{
 let project=divider(),steps=0;const panel=new VariablesPanel({root:()=>({querySelector:()=>null}),project:()=>project,apply:next=>{project=next;steps++;}});
 const row=(name,attribute,value)=>({value,hasAttribute:a=>a===attribute,closest:()=>({dataset:{variable:name}})}),fresh=(attribute,value)=>({value,hasAttribute:a=>a===attribute,closest:()=>({dataset:{}})});
 panel.input(fresh('data-new-name','Cout'));panel.input(fresh('data-new-text','100u'));assert.equal(panel.add(),true);assert.equal(project.variables.at(-1).text,'100u');
 panel.input(row('Rload','data-variable-text','2k'));assert.equal(panel.commit('Rload'),true);assert.equal(part(project,'R1').value,4000);
 panel.input(row('Rload','data-variable-name','RL'));assert.equal(panel.commit('Rload'),true);assert.equal(part(project,'R2').formulas.value,'RL');assert.equal(steps,3);
 panel.input(row('RL','data-variable-text','-5'));assert.equal(panel.commit('RL'),false);assert.equal(part(project,'R2').value,2000);assert.equal(steps,3);assert.match(panel.html(),/value="-5"/);assert.match(panel.html(),/field-error/);assert.equal(panel.commitAll(),false);
 panel.input(row('RL','data-variable-text','3k'));assert.equal(panel.commitAll(),true);assert.equal(part(project,'R2').value,3000);assert.match(panel.html(),/= 3 k · <span translate="no">/);
 panel.input(fresh('data-new-name','cout'));panel.input(fresh('data-new-text','1'));assert.equal(panel.add(),false);assert.match(panel.html(),/Ya hay una variable Cout/);
 // What somebody writes is shown as text, and nothing else.
 panel.input(row('RL','data-variable-text','"><img src=x>'));assert.doesNotMatch(panel.html(),/<img/);
});
test('los .param de una netlist quedan como variables, y las partes que los usan los siguen',()=>{
 const {project}=importNetlist('Divisor\n.param Rload=1k Vin=12 m1=1M\n.param Gain={2*Rload+1meg} sin=2\nV1 in 0 DC {Vin}\nR1 in out {2*rload}\nR2 out 0 Rload\nR3 out 0 r={Gain} m=2\nR4 out 0 47\nX1 in 0 div\n.subckt div a b Rload=5\nR1 a b {Rload}\n.ends\n.end'),p=validateProject(project);
 assert.deepEqual(p.variables,[{name:'Rload',text:'1k'},{name:'Vin',text:'12'},{name:'m1',text:'0.001'},{name:'Gain',text:'2*Rload+1meg'}]);
 assert.deepEqual(['V1','R1','R2','R3','R4','X1_R1'].map(ref=>[part(p,ref).value,part(p,ref).formulas?.value]),[[12,'Vin'],[2000,'2*Rload'],[1000,'Rload'],[501000,undefined],[47,undefined],[5,undefined]]);
 assert.equal(part(setVariables(p,{Rload:'3k'}),'R1').value,6000);assert.match(netlist(p),/^\* Rload = 1k$/m);assert.match(netlist({...p,variables:[{name:'a',text:'1\n+2'}]}),/^\* a = 1 \+2$/m);
});
