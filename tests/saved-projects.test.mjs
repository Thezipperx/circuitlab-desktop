// The local copies. A copy that was promised to somebody was written over by the next circuit that they opened, and one click
// took a project away for good.
import test from 'node:test';import assert from 'node:assert/strict';
import {keepCopy,readSavedProjects,projectGroups,copyOf,copyKey,removeCopies,returnCopies} from '../dist/saved-projects.mjs';
import {projectsHtml} from '../dist/projects-ui.mjs';import {loadExample} from '../dist/examples.mjs';import {validateProject} from '../dist/project.mjs';
const shelf=(room=Infinity)=>{const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>{if(String(v).length>room)throw Error('QuotaExceededError');data.set(k,String(v));},removeItem:k=>data.delete(k),set room(v){room=v;}};};
const drawn=loadExample('rc'),circuit=(value,more={})=>{const p=validateProject({...structuredClone(drawn),id:'uno',...more});p.components.find(c=>c.type==='resistor').value=value;return p;},valueOf=p=>p.components.find(c=>c.type==='resistor').value,day=n=>new Date(Date.UTC(2026,0,1)+n*864e5);

test('opening the same file and then another circuit keeps the copy with the changes',()=>{
 const s=shelf();keepCopy(s,circuit(47000),{reason:'place',now:day(1)});
 // The file is read again, as it was, and then it gives its place to another circuit.
 keepCopy(s,circuit(1000),{reason:'place',now:day(2)});
 const [group]=projectGroups(readSavedProjects(s));assert.deepEqual(group.copies.map(valueOf),[1000,47000]);
 assert.equal(valueOf(validateProject(copyOf(s,copyKey(group.copies[1])))),47000);
});
test('the same circuit is one copy, with its last date and its file; the oscilloscope does not make another one',()=>{
 const s=shelf();keepCopy(s,circuit(1000),{reason:'place',now:day(1)});keepCopy(s,{...circuit(1000),simulation:{duration:.5}},{reason:'saved',file:'uno.circuitlab',now:day(2)});keepCopy(s,circuit(1000),{reason:'place',now:day(3)});
 const [{copies}]=projectGroups(readSavedProjects(s));assert.equal(copies.length,1);assert.equal(copies[0].savedAt,day(3).toISOString());assert.equal(copies[0].file,'uno.circuitlab');assert.equal(copies[0].reason,'saved');
 keepCopy(s,{...circuit(1000),simulation:{actions:[{time:1}]}},{now:day(4)});assert.equal(readSavedProjects(s).length,2);
});
test('too many versions leave the ones that are far apart, always with the first and the last',()=>{
 const s=shelf();for(let i=0;i<30;i++)keepCopy(s,circuit(1000+i),{now:day(i<20?i/1000:i)});const [{copies}]=projectGroups(readSavedProjects(s)),kept=copies.map(valueOf);
 assert.equal(kept.length,12);assert.equal(kept[0],1029);assert.equal(kept.at(-1),1000);for(let v=1020;v<1029;v++)assert.ok(kept.includes(v),String(v));
});
test('when it does not fit, old versions go before the last one of any project; with nothing to let go, it says so',()=>{
 const s=shelf();for(let i=0;i<6;i++)keepCopy(s,circuit(1000+i),{now:day(i)});keepCopy(s,circuit(5,{id:'dos'}),{now:day(-9)});
 s.room=s.getItem('circuitlab-projects').length*.7;const {gone}=keepCopy(s,circuit(7,{id:'tres'}),{now:day(9)});assert.ok(gone>0);
 const groups=projectGroups(readSavedProjects(s));assert.deepEqual(groups.map(g=>g.id),['tres','uno','dos']);assert.equal(valueOf(groups[1].copies[0]),1005);
 s.room=10;assert.throws(()=>keepCopy(s,circuit(8),{now:day(10)}));
});
test('the copies of a project keep its board once, and each one opens with it',()=>{
 const s=shelf(),pcb={copper:{tracks:'x'.repeat(5000)}},other={copper:{tracks:'y'.repeat(5000)}};
 for(let i=0;i<5;i++)keepCopy(s,{...circuit(1000+i),pcb},{now:day(i)});keepCopy(s,{...circuit(2000),pcb:other},{now:day(6)});
 assert.ok(s.getItem('circuitlab-projects').length<5000*2+5*6000);
 const keys=projectGroups(readSavedProjects(s))[0].copies.map(copyKey);assert.deepEqual(copyOf(s,keys[0]).pcb,other);for(const key of keys.slice(1))assert.deepEqual(copyOf(s,key).pcb,pcb);
 // Without the one that has it, another one takes it.
 removeCopies(s,[keys[1]]);assert.deepEqual(copyOf(s,keys[2]).pcb,pcb);assert.deepEqual(copyOf(s,keys[5]).pcb,pcb);
 // A board that does not fit leaves the circuit.
 const small=shelf(9000),kept=keepCopy(small,{...circuit(1),pcb:{copper:{tracks:'z'.repeat(9000)}}});assert.equal(kept.board,false);assert.equal(copyOf(small,copyKey(readSavedProjects(small)[0])).pcb,undefined);
});
test('what is taken out comes back whole, and the list of an earlier version is still read',()=>{
 const s=shelf();s.setItem('circuitlab-projects',JSON.stringify([{...circuit(1),savedAt:day(0).toISOString()},{...circuit(2,{id:'dos'}),savedAt:day(1).toISOString()}]));
 keepCopy(s,circuit(3),{now:day(2)});const before=s.getItem('circuitlab-projects'),[uno]=projectGroups(readSavedProjects(s));assert.deepEqual(uno.copies.map(valueOf),[3,1]);
 const out=removeCopies(s,uno.copies.map(copyKey));assert.equal(out.length,2);assert.deepEqual(projectGroups(readSavedProjects(s)).map(g=>g.id),['dos']);
 returnCopies(s,out);returnCopies(s,out);assert.deepEqual(projectGroups(readSavedProjects(s)),projectGroups(JSON.parse(before)));
});
test('the window says when each version is from and why it is there',()=>{
 const s=shelf();keepCopy(s,circuit(1,{name:'Uno <b>'}),{reason:'place',now:day(1)});keepCopy(s,circuit(2,{name:'Uno <b>'}),{reason:'saved',file:'uno.circuitlab',now:day(2)});
 const list=readSavedProjects(s),html=projectsHtml({list,desktop:true,removed:[[list[0]]]});
 assert.match(html,/Guardado en uno\.circuitlab/);assert.match(html,/1 versión anterior/);assert.match(html,/Al abrir otro circuito/);assert.match(html,/Deshacer/);assert.ok(!html.includes('Uno <b>'));assert.match(html,/\d\d\/\d\d\/2026 \d\d:\d\d/);
});
