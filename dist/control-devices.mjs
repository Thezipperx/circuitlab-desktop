// Dependent sources, the function generator and net labels. Dependent sources
// are built from the same Norton descriptors as every other extended model.
import {Device} from './device-core.mjs';

const part=(type,name,category,value,unit,prefix,extra={})=>({type,name,category,symbol:type,value,unit,prefix,model:'linear',...extra});
export const controlCatalog=[
 part('funcgen','Generador de funciones','Fuentes',5,'V pico','V',{frequency:1000,offset:0,phase:0,duty:.5,waveform:0,sweepFrequency:10000,sweepTime:.01,modulationFrequency:100,modulationDepth:.5}),
 part('vcvs','Fuente de tensión controlada por tensión (E)','Fuentes',10,'V/V','E'),
 part('vccs','Fuente de corriente controlada por tensión (G)','Fuentes',.001,'A/V','G'),
 part('ccvs','Fuente de tensión controlada por corriente (H)','Fuentes',1000,'V/A','H'),
 part('cccs','Fuente de corriente controlada por corriente (F)','Fuentes',10,'A/A','F'),
 part('netlabel','Etiqueta de red','Fuentes',0,'','N',{net:'VCC'}),
 part('note','Nota de texto','Instrumentos',0,'','TXT',{text:'Nota'}),
];
const pin=(x,y,name)=>({x,y,name});
const dependentPins=[pin(-50,-20,'C+'),pin(-50,20,'C−'),pin(50,-20,'+'),pin(50,20,'−')];
export const controlPins={vcvs:dependentPins,vccs:dependentPins,ccvs:dependentPins,cccs:dependentPins,netlabel:[pin(0,30,'')],note:[]};
const field=(label,value,unit='',min=Number.MIN_VALUE,max=1e12,integer=false,options=null)=>({label,value,unit,min,max,integer,...(options?{options}:{})});
export const controlDefinitions={
 funcgen:{summary:'Generador de laboratorio: senoidal, cuadrada, triangular, diente de sierra, chirp, AM, FM y ruido, con amplitud pico, offset, fase y ciclo de trabajo. Fuente ideal de tensión; sirve de estímulo en análisis AC.',fields:{waveform:field('Forma de onda',0,'',0,8,true,['Senoidal','Cuadrada','Triangular','Diente de sierra','Barrido (chirp)','Modulación AM','Ruido blanco','Modulación FM','Ruido gaussiano']),sweepFrequency:field('Frecuencia final del chirp',10000,'Hz'),sweepTime:field('Duración del chirp',.01,'s'),modulationFrequency:field('Frecuencia moduladora',100,'Hz'),modulationDepth:field('Profundidad AM (0–1) o índice FM',.5,'',0,1e4)}},
 vcvs:{summary:'E: V(+,−) = ganancia · V(C+,C−). La entrada de control no consume corriente; la salida es una fuente ideal con 1 mΩ de resistencia interna.',fields:{}},
 vccs:{summary:'G: I(+→−) = transconductancia · V(C+,C−). La entrada de control no consume corriente. Valor en A/V.',fields:{}},
 ccvs:{summary:'H: V(+,−) = transresistencia · I(C+→C−). La rama de control es un sensor de 1 mΩ en serie con el circuito. Valor en V/A.',fields:{}},
 cccs:{summary:'F: I(+→−) = ganancia · I(C+→C−). La rama de control es un sensor de 1 mΩ en serie con el circuito.',fields:{}},
};
const types=new Set(['vcvs','vccs','ccvs','cccs']);
const SENSE=1000,OUTPUT=1000;

export function buildControlled(component,context){
 if(!types.has(component.type))return null;
 const c=component,d=new Device(c,context),gain=c.value;
 switch(c.type){
  case 'vcvs':
   d.input(0,1,1e12);d.branch(2,3,OUTPUT);d.coupled(2,3,0,1,-OUTPUT*gain);
   break;
  case 'vccs':
   d.input(0,1,1e12);d.input(2,3,1e12);d.coupled(2,3,0,1,gain);
   break;
  case 'ccvs':
   d.branch(0,1,SENSE);d.branch(2,3,OUTPUT);d.coupled(2,3,0,1,-OUTPUT*gain*SENSE);
   break;
  default:
   d.branch(0,1,SENSE);d.input(2,3,1e12);d.coupled(2,3,0,1,gain*SENSE);
 }
 d.voltage={p:2,n:3};d.currentPin=2;d.meta={control:c.type==='vcvs'||c.type==='vccs'?d.diff(0,1):d.diff(0,1)*SENSE};
 return d.describe();
}
