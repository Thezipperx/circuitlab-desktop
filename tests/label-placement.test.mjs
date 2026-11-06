import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent} from '../dist/catalog.mjs';
import {componentBounds,labelLayout} from '../dist/labels.mjs';
const overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
const assertClear=(p,scale)=>{const labels=Object.values(labelLayout(p,{},scale));for(const label of labels){assert.ok(Number.isFinite(label.x)&&Number.isFinite(label.y));for(const c of p.components)assert.equal(overlap(label,componentBounds(c)),false,`${scale}: label ${label.lines[0]} against ${c.ref}`);}for(let i=0;i<labels.length;i++)for(let j=0;j<i;j++)assert.equal(overlap(labels[i],labels[j]),false,`${scale}: labels ${labels[i].lines[0]}/${labels[j].lines[0]}`);};

test('All 26 displayed component annotations remain outside neighboring bodies at natural label scales',()=>{
 const p={components:[],wires:[]};for(const [type,x,y] of [['arduino',140,400],['esp32',350,360]])p.components.push(makeComponent(type,x,y,p.components));
 ['scr','triac','bridge','servo','speaker','dip','regulator','display','counter','seven','adc','dac','optocoupler','connector','jfet','555','hc595','cd4017','uln2003','hc14','l293d','lm317','lm35','thermistor'].forEach((type,i)=>p.components.push(makeComponent(type,610+(i%5)*230,130+Math.floor(i/5)*260,p.components)));
 const before=JSON.stringify(p);for(const scale of [1,1.5,2.25])assertClear(p,scale);assert.equal(JSON.stringify(p),before,'labels do not move components or connections');
});

test('Dense layouts escape occupied local candidates rather than selecting a body collision',()=>{
 const p={components:[],wires:[]};for(let y=0;y<8;y++)for(let x=0;x<8;x++)p.components.push(makeComponent('resistor',x*90,y*70,p.components));
 for(const scale of [1,2.25])assertClear(p,scale);
});

test('Heavy cable penalties never make an annotation on a symbol preferable',()=>{
 const p={components:[makeComponent('hc14',300,300)],wires:[]};for(let i=0;i<300;i++)p.wires.push({points:[{x:0,y:245+i*.25},{x:800,y:245+i*.25}]});
 assertClear(p,1);assertClear(p,2.25);
});

test('Explicit manual positions are preserved and reserved before automatic annotations',()=>{
 const a=makeComponent('resistor',300,300),b=makeComponent('resistor',700,300,[a]);b.labelOffset={x:-334,y:-18};
 const p={components:[a,b],wires:[]},labels=labelLayout(p);assert.equal(labels[b.id].x,366);assert.equal(labels[b.id].y,282);assert.equal(overlap(labels[a.id],labels[b.id]),false);
 b.labelOffset={x:0,y:0};const moved=labelLayout(p);assert.equal(moved[b.id].x,700);assert.equal(moved[b.id].y,300,'manual placement is intentional even over own body');
});

test('Long wide references receive enough annotation width and scaled layout stays clear',()=>{
 const p={components:[],wires:[]};for(let i=0;i<12;i++){const c=makeComponent('hc595',i%4*140,Math.floor(i/4)*200,p.components);c.ref='WWWWWWWWWW'+i;p.components.push(c);}assertClear(p,1);assertClear(p,2.25);
 const q=labelLayout(p);for(const label of Object.values(q))assert.ok(label.w>=110,'wide glyphs cannot be treated as six-pixel averages');
});

test('LED annotations expose editable physical length, pixel count and sequence choice',()=>{
 const components=[{type:'rgbstrip',ledCount:30,value:12,unit:'V nominal',ref:'LS1',id:'rgb',x:0,y:0},{type:'ws2812',ledCount:25,value:5,unit:'V nominal',ref:'LS2',id:'ws',x:800,y:0},{type:'wscontroller',ledCount:25,pattern:1,value:5,unit:'V nominal',ref:'TX1',id:'tx',x:1600,y:0}],p={components,wires:[]};
 const labels=labelLayout(p);assert.equal(labels.rgb.lines[1],'30 LED · 0.5 m');assert.equal(labels.ws.lines[1],'25 píxeles');assert.equal(labels.tx.lines[1],'25 píxeles · Barrido');
 components[2].pattern=0;assert.equal(labelLayout(p).tx.lines[1],'25 píxeles · Color fijo');
 components[2].pattern=2;assert.equal(labelLayout(p).tx.lines[1],'25 píxeles · Arcoíris');
});
