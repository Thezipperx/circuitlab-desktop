import test from 'node:test';
import assert from 'node:assert/strict';
import {editor} from './editor-fixture.mjs';
import {makeComponent} from '../dist/catalog.mjs';
import {modelDefinitions,extendedTypes} from '../dist/model-definitions.mjs';
import {validateProject} from '../dist/project.mjs';
import {deviceDetails,deviceVisual} from '../dist/device-ui.mjs';
import {componentSignalLabel} from '../dist/scope.mjs';
test('Propiedades expone parámetros nuevos y conserva su precisión en una edición, copia e importación',()=>{
 for(const type of extendedTypes){const c=makeComponent(type,200,200),p={version:1,id:'model-'+type,name:type,components:[c],wires:[]},x=editor({project:p,selected:c.id});x.ctx.renderProperties();let fields=x.get('properties').innerHTML;x.ctx.propertyTab='advanced';x.ctx.renderProperties();fields+=x.get('properties').innerHTML;for(const key of Object.keys(modelDefinitions[type].fields)){assert.match(fields,new RegExp('data-property="'+key+'"'),type+'.'+key);}assert.deepEqual(validateProject(p).components[0].value,c.value);}
 const c=makeComponent('motor',200,200),x=editor({project:{version:1,id:'new-motor',name:'Motor',components:[c],wires:[]},selected:c.id});const input=x.property('inertia','100u');input.emit('change');assert.equal(x.ctx.project.components[0].inertia,.0001);input.value='250u';input.emit('change');assert.equal(x.ctx.project.components[0].inertia,.00025);assert.equal(validateProject(x.ctx.project).components[0].inertia,.00025);assert.equal(x.ctx.undoStack.length,1);
});
test('DIP cambia cada contacto mediante el handler real y deja una acción deshacible',()=>{
 const c=makeComponent('dip',200,200),x=editor({project:{version:1,id:'dip-test',name:'DIP',components:[c],wires:[]},selected:c.id});x.ctx.renderProperties();assert.match(x.get('properties').innerHTML,/data-dip-contact="2"/);for(const bit of [0,2,0])x.get('properties').onclick({target:{dataset:{},closest:s=>s==='[data-dip-contact]'?{dataset:{dipContact:String(bit)}}:null}});assert.equal(x.ctx.project.components[0].value,4);assert.equal(x.ctx.undoStack.length,3);assert.equal(validateProject(x.ctx.project).components[0].value,4);assert.equal(x.get('value-slider').innerHTML,'');
});
test('Lecturas y etiquetas explican salidas multipolo; efectos visuales siguen estados aceptados',()=>{
 const dac=makeComponent('dac',0,0),p={components:[dac]};assert.equal(componentSignalLabel({id:dac.id,quantity:'voltage'},p),`V(${dac.ref}.5, ${dac.ref}.7)`);assert.equal(componentSignalLabel({id:dac.id,quantity:'current'},p),`I(${dac.ref}.8)`);const motor=makeComponent('motor',0,0);assert.equal(deviceDetails(motor,{meta:{rpm:1500,torque:.01,backEmf:9}})[0][1],'1.5 krpm');const servo=makeComponent('servo',0,0),svg=deviceVisual(servo,{meta:{angle:180}});assert.match(svg,/rotate\(90\)/);assert.equal(deviceVisual(servo,{meta:{angle:180},effect:{failed:true}}),'');assert.match(deviceVisual(makeComponent('display',0,0),{meta:{segments:[true,false],brightness:[.5,0]}}),/#ff6657/);assert.equal(deviceDetails(makeComponent('ohmmeter',0,0),{meta:{valid:false,resistance:null,reason:'Red energizada'}})[0][1],'Sin medida');
});
