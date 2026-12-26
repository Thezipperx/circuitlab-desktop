// Intel HEX, the format in which the Arduino IDE and avr-gcc leave a compiled program.
const bad=(text,line)=>{const e=Error(`${text} (línea ${line})`);e.line=line;throw e;};

/** Reads a .hex file into the memory of a chip: {flash, size}, with 0xFF where the file says nothing. */
export function readHex(text,room=32768){
 const flash=new Uint8Array(room).fill(255);let base=0,size=0,ended=false,seen=0,lines=1;
 String(text).split(/\r?\n/).forEach((raw,i)=>{
  const line=raw.trim();if(!line)return;if(ended)return;lines=i+1;
  if(!/^:(?:[\da-f]{2}){5,}$/i.test(line))bad('No es un archivo .hex de Intel: cada línea empieza con «:» y sigue con pares de dígitos',i+1);
  const b=[];for(let k=1;k<line.length;k+=2)b.push(parseInt(line.slice(k,k+2),16));const [count,high,low,kind]=b;
  if(b.length!==count+5)bad('La línea del .hex está cortada',i+1);if(b.reduce((s,x)=>s+x,0)&255)bad('La suma de control del .hex no coincide',i+1);
  const data=b.slice(4,-1),length={1:0,2:2,3:4,4:2,5:4}[kind];seen++;if(length!==undefined&&count!==length)bad(`Una línea de tipo ${kind} del .hex lleva ${length||'cero'} bytes de datos, y esta tiene ${count}`,i+1);
  if(kind===1){ended=true;return;}
  if(kind===2){base=(data[0]<<8|data[1])*16;return;}if(kind===4){base=(data[0]<<8|data[1])*65536;return;}if(kind===3||kind===5)return;
  if(kind!==0)bad('Tipo de línea desconocido en el .hex',i+1);
  // The fuses, the EEPROM and the like come at addresses far beyond the program.
  const at=base+(high<<8|low);if(at>=0x800000)return;if(at+count>room)bad(`El programa no entra: el chip tiene ${room/1024} KB`,i+1);
  flash.set(data,at);size=Math.max(size,at+count);
 });
 if(!seen)throw Error('El archivo .hex está vacío.');if(!ended)bad('Al .hex le falta la línea final, :00000001FF: el archivo está cortado',lines);if(!size)throw Error('El .hex no trae ningún programa.');return {flash,size};
}
/** Writes a program as a .hex file. */
export function writeHex(flash,size=flash.length){
 const lines=[],row=(at,kind,data)=>{const b=[data.length,at>>8&255,at&255,kind,...data];b.push(-b.reduce((s,x)=>s+x,0)&255);lines.push(':'+b.map(x=>x.toString(16).padStart(2,'0')).join('').toUpperCase());};let bank=0;
 for(let at=0;at<size;at+=16){if(at>>16!==bank){bank=at>>16;row(0,4,[bank>>8,bank&255]);}row(at&0xffff,0,[...flash.subarray(at,Math.min(size,at+16))]);}
 row(0,1,[]);return lines.join('\n')+'\n';
}
/** Whether a text is a .hex file. */
export const isHex=text=>/^\s*:(?:[\da-f]{2}){5,}\s*(?:\r?\n|$)/i.test(text);
