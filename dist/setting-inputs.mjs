import {parseValue} from './catalog.mjs';
import {LONGEST} from './sampling.mjs';
export const numericSettings=['duration','steps','offset-a','offset-b','fft-max'];
export function settingValue(el){return el.dataset?.confirmedValue??el.value;}
export function validateSettingInput(id,text){if(id==='fft-max'&&text.trim().toLowerCase()==='auto')return 'auto';const value=parseValue(text);if(id==='duration'&&!(value>0&&value<=LONGEST))throw Error('Usá una duración entre 0 y 3600 s.');if(id==='steps'&&(!Number.isInteger(value)||value<2||value>2000))throw Error('Usá entre 2 y 2000 muestras.');if(id==='fft-max'&&value<=0)throw Error('La frecuencia debe ser positiva.');if(Math.abs(value)>1e12)throw Error('Valor fuera de rango.');return String(value);}
