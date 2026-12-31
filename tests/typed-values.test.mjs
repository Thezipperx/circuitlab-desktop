// What people type in a field, or read in a schematic.
import test from 'node:test';import assert from 'node:assert/strict';
import {parseValue,useComma} from '../dist/values.mjs';import {buildProject,setFields} from '../dist/circuit-builder.mjs';import {percentOf} from '../dist/model-definitions.mjs';import {makeComponent} from '../dist/catalog.mjs';import {editor} from './editor-fixture.mjs';
const same=(list,options)=>{for(const [text,value]of Object.entries(list)){const got=parseValue(text,options);assert.ok(Object.is(got,value),`${text}: ${got} en lugar de ${value}`);}},wrong=(list,options)=>{for(const text of list)assert.throws(()=>parseValue(text,options),undefined,text);};

test('the prefix or the unit may go where the decimal point does, with its unit after it',()=>{
 same({'4k7':4700,'4k7Ω':4700,'4k7 ohm':4700,'4k7ohm':4700,'1k5 ohms':1500,'4k7Hz':4700,'3V3':3.3,'5v6':5.6,'-3V3':-3.3,'1A5':1.5,'R47':.47,'0R22':.22,'2R2':2.2,'R047':.047,'2n2F':2.2e-9,'2u2':2.2e-6,'1M5':1.5e6,'1m5':1.5e-3});
 wrong(['k7','4k7k','4x7','V3','3V3V3','R','k','4k7k7']);
});
test('the units that are written in a schematic, and the values are exact',()=>{
 same({'220R':220,'4.7kR':4700,'12VDC':12,'12 V DC':12,'5 Vcc':5,'10 kohms':1e4,'10 kohmios':1e4,'25 °C':25,'25ºC':25,'10uF':1e-5,'47μF':4.7e-5,'47µF':4.7e-5,'2.2nF':2.2e-9,'1 M\u2126':1e6,'−5V':-5,'10\u00a0k':1e4,'1,000':1,'.5':.5,'1e3':1000,'1Mhz':1e6,'0,1u':1e-7});
 wrong(['','NaN','1Q','1.2.3','0x10','1 000','1e309','10 kohmx']);
});
test('an effective value says which one has to be written',()=>{
 assert.throws(()=>parseValue('220VAC'),/311,1 V/);assert.throws(()=>parseValue('220 Vrms'),/311,1 V/);assert.throws(()=>parseValue('24 VCA'),/33,94 V/);
});
test('a percentage counts where it makes sense, and says so where it does not',()=>{
 same({'50%':.5,'12,5 %':.125,'0,5':.5},{percent:'share'});same({'5%':5,'5':5},{percent:'points'});wrong(['5%','50 %'],{});wrong(['x%'],{percent:'share'});
 assert.deepEqual([percentOf('pot','position'),percentOf('pulse','duty'),percentOf('resistor','tolerance'),percentOf('transformer','coupling'),percentOf('resistor','value')],['share','share','points','share',null]);
 const pot=setFields(makeComponent('pot',0,0,[]),{position:'25%',tolerance:'10%'});assert.equal(pot.position,.25);assert.equal(pot.tolerance,10);
 assert.throws(()=>setFields(makeComponent('resistor',0,0,[]),{value:'50%'}),/porcentaje/);
});
test('in a sheet in English a comma separates thousands',()=>{
 try{useComma('thousands');same({'1,000':1000,'1,000,000':1e6,'12,345.6':12345.6,'1,000k':1e6,'4.7k':4700,'0,1':.1,'1,5k':1500});}finally{useComma();}same({'1,000':1});
});
test('Properties takes them, and says what is wrong',()=>{
 const x=editor(),r=x.ctx.project.components.find(c=>c.type==='resistor');x.ctx.selected=r.id;const el=x.property('value','1k');for(const [text,value]of [['4k7ohm',4700],['220R',220],['R47',.47]]){el.value=text;x.get('properties').onchange({target:el});assert.equal(r.value,value);}
});
