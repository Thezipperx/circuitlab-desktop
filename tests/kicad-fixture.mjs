// Pieces to write KiCad schematics by hand, and KiCad itself, when it is installed, to ask what it makes of them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';

const font='(effects (font (size 1.27 1.27)))';
let made=0;const id=()=>'x'+(++made);
/** A symbol of two pins, one above the other, 7.62 mm apart. */
export const twoPins=(name,letter)=>`(symbol "${name}" (pin_numbers (hide yes)) (pin_names (offset 0)) (property "Reference" "${letter}" (at 2.032 0 90)) (property "Value" "${letter}" (at 0 0 90))
 (symbol "${name.split(':')[1]}_1_1" (pin passive line (at 0 3.81 270) (length 1.27) (name "~" ${font}) (number "1" ${font})) (pin passive line (at 0 -3.81 90) (length 1.27) (name "~" ${font}) (number "2" ${font}))))`;
export const supply=name=>`(symbol "power:${name}" (power) (property "Reference" "#PWR" (at 0 0 0)) (property "Value" "${name}" (at 0 0 0)) (symbol "${name}_1_1" (pin power_in line (at 0 0 90) (length 0) (name "${name}" ${font}) (number "1" ${font}))))`;
export const resistor=twoPins('Device:R','R');
export const placed=(lib,ref,x,y,{value='10k',unit=1,fields={},uuid=id(),path:at='/root',instances=true}={})=>`(symbol (lib_id "${lib}") (at ${x} ${y} 0) (unit ${unit}) (in_bom yes) (on_board yes) (uuid "${uuid}") (property "Reference" "${ref}" (at ${x+2} ${y} 0) ${font}) (property "Value" "${value}" (at ${x+2} ${y+2.54} 0) ${font})${Object.entries(fields).map(([k,v])=>` (property "${k}" "${v}" (at 0 0 0) (hide yes) ${font})`).join('')}${instances?` (instances (project "demo" (path "${at}" (reference "${ref}") (unit ${unit}))))`:''})`;
export const sheet=(body,libs=resistor,uuid='root')=>`(kicad_sch (version 20250114) (generator "eeschema") (uuid "${uuid}") (paper "A4") (lib_symbols ${libs}) ${body})`;
/** The sheet inside the box called `name`, whose symbols have their references there. */
export const inside=(name,body,libs)=>sheet(body,libs,'f-'+name).replaceAll('(path "/root"',`(path "/root/${name}"`);
export const wire=(ax,ay,bx,by)=>`(wire (pts (xy ${ax} ${ay}) (xy ${bx} ${by})) (stroke (width 0) (type default)) (uuid "${id()}"))`;
export const bus=(ax,ay,bx,by)=>`(bus (pts (xy ${ax} ${ay}) (xy ${bx} ${by})) (stroke (width 0) (type default)) (uuid "${id()}"))`;
export const label=(kind,name,x,y)=>`(${kind} "${name}" (at ${x} ${y} 0) ${font} (uuid "${id()}")${kind==='label'?'':' (shape input)'})`;
export const box=(name,file,x,y,pins='')=>`(sheet (at ${x} ${y}) (size 20 15) (uuid "${name}") (property "Sheetname" "${name}" (at ${x} ${y} 0)) (property "Sheetfile" "${file}" (at ${x} ${y+16} 0)) ${pins} (instances (project "demo" (path "/root" (page "2")))))`;
/** A pin of a box, on its left side or on its right one. */
export const pin=(name,x,y,side='left')=>`(pin "${name}" input (at ${x} ${y} ${side==='left'?180:0}) (uuid "${id()}") ${font})`;

/** A resistor whose first pin has a label. */
export const at=(ref,kind,name,x)=>placed('Device:R',ref,x,100)+label(kind,name,x,96.19);
/** A resistor that hangs from the bus at y=80 by a wire with its name. */
export const tap=(ref,name,x,kind='label')=>placed('Device:R',ref,x,100)+wire(x,96.19,x,82.54)+label(kind,name,x,90)+`(bus_entry (at ${x-2.54} 80) (size 2.54 2.54) (stroke (width 0) (type default)) (uuid "${id()}"))`;
export const line=(ax=80,bx=200)=>bus(ax,80,bx,80);

const base=process.platform==='win32'?path.join(process.env.LOCALAPPDATA||'','Programs/KiCad/10.0/bin/kicad-cli.exe'):'/usr/bin/kicad-cli';
export const cli=[process.env.KICAD_CLI,base,'C:/Program Files/KiCad/10.0/bin/kicad-cli.exe'].find(f=>f&&fs.existsSync(f))||null;
/** The projects KiCad brings as examples, beside its kicad-cli. */
export const demos=cli?path.join(path.dirname(cli),'../share/kicad/demos'):'';
/** Which net KiCad gives to each pin, {"R1.1": "/A"}, for a schematic of several files: {name: text}, the main one first. */
export async function kicadNets(files){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clab-kicad-')),out=path.join(dir,'out.net');
 try{
  for(const [name,text]of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(dir,name)),{recursive:true});fs.writeFileSync(path.join(dir,name),text);}
  await new Promise((resolve,reject)=>execFile(cli,['sch','export','netlist','--format','kicadsexpr','-o',out,path.join(dir,Object.keys(files)[0])],(error,said,wrong)=>fs.existsSync(out)?resolve():reject(Error('kicad-cli: '+(wrong||said||error)))));
  const where={};for(const [,name,nodes]of fs.readFileSync(out,'utf8').matchAll(/\(net\s+\(code "?\d+"?\)\s*\(name "((?:[^"\\]|\\.)*)"\)([\s\S]*?)(?=\(net\s+\(code|$)/g))for(const [,ref,number]of nodes.matchAll(/\(node\s+\(ref "([^"]+)"\)\s*\(pin "([^"]+)"\)/g))where[ref+'.'+number]=name;
  return where;
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
