// node qa/automation/comparar-gerber.mjs <carpeta A> <carpeta B>
// Compares two sets of Gerber files by what they draw, not by how the file is ordered: every
// flash, stroke and region becomes a record with the real shape of its aperture, its function,
// net, component and pad, and the two files must hold the same records.
import fs from 'node:fs';
import path from 'node:path';

function records(text){
 const out=[],macros=new Map(),apertures=new Map(),attrs={},object={};
 let current=null,mode='G01',x=0,y=0,region=null,pendingFunction={};
 // Statements end in '*'; extended commands are wrapped in '%'.
 const blocks=[];
 for(const part of text.replace(/\r/g,'').split('%')){if(!part.trim())continue;blocks.push(part);}
 let extended=text.trimStart().startsWith('%');
 for(let bi=0;bi<blocks.length;bi++){
  const body=blocks[bi].replace(/\n/g,'');
  const isExtended=/^(AM|AD|TA|TD|TO|TF|FS|MO|LP|LM|LR|LS|SR|AB|IP|OF|SF|IN)/.test(body);
  if(isExtended){
   if(body.startsWith('AM')){const name=body.slice(2,body.indexOf('*'));macros.set(name,body.slice(body.indexOf('*')+1));}
   else if(body.startsWith('AD')){const m=/^ADD(\d+)([^,*]+)(?:,([^*]*))?\*/.exec(body);if(m){const shape=macros.has(m[2])?`macro(${macros.get(m[2])})`:m[2];apertures.set(m[1],`${shape}:${m[3]||''}|${pendingFunction['.AperFunction']||''}`);}}
   else if(body.startsWith('TA')){const [k,...v]=body.slice(2,-1).split(',');pendingFunction[k]=v.join(',');}
   else if(body.startsWith('TO')){const [k,...v]=body.slice(2,-1).split(',');object[k]=v.join(',');}
   else if(body.startsWith('TD')){const k=body.slice(2,-1);if(k){delete object[k];delete pendingFunction[k];}else{for(const key of Object.keys(object))delete object[key];for(const key of Object.keys(pendingFunction))delete pendingFunction[key];}}
   continue;
  }
  for(const raw of body.split('*')){
   const st=raw.trim();if(!st||st.startsWith('G04')||st==='M02')continue;
   let s=st;
   const g=/^G0?([123])(?=\D|$)/.exec(s);if(g){mode='G0'+g[1];s=s.slice(g[0].length);}
   if(s==='G36'||st==='G36'){region={contours:[],current:null};continue;}
   if(s==='G37'||st==='G37'){if(region.current)region.contours.push(region.current);out.push(`R|${tag()}|${region.contours.map(canonContour).sort().join(' / ')}`);region=null;continue;}
   if(/^G7[45]$/.test(s)||/^G7[45]$/.test(st))continue;
   const sel=/^D(\d{2,})$/.exec(s);if(sel&&Number(sel[1])>=10){current=sel[1];continue;}
   const op=/^(?:X(-?\d+))?(?:Y(-?\d+))?(?:I(-?\d+))?(?:J(-?\d+))?D0?([123])$/.exec(s);
   if(!op)continue;
   const nx=op[1]!==undefined?Number(op[1]):x,ny=op[2]!==undefined?Number(op[2]):y,i=Number(op[3]||0),j=Number(op[4]||0),d=op[5];
   if(region){
    if(d==='2'){if(region.current)region.contours.push(region.current);region.current=[[nx,ny]];}
    else if(d==='1'){region.current??=[[x,y]];region.current.push(mode==='G01'?[nx,ny]:[nx,ny,mode,i,j]);}
   }else if(d==='3')out.push(`F|${apertures.get(current)}|${nx},${ny}|${tag()}`);
   else if(d==='1'){
    const ends=[`${x},${y}`,`${nx},${ny}`];
    out.push(mode==='G01'?`L|${apertures.get(current)}|${ends.sort().join('-')}|${tag()}`:`A|${apertures.get(current)}|${ends.join('-')}|${mode},${i},${j}|${tag()}`);
   }
   x=nx;y=ny;
  }
 }
 return out;
 function tag(){return Object.entries(object).sort().map(([k,v])=>`${k}=${v}`).join(';');}
}
// A contour is the same whichever vertex it starts at and whichever way it runs.
function canonContour(points){
 const pts=points.map(p=>p.join(','));
 if(pts.length>1&&pts[0]===pts[pts.length-1])pts.pop();
 const n=pts.length;
 let k=0;for(let i=1;i<n;i++)if(pts[i]<pts[k])k=i;
 const forward=pts[(k+1)%n]<=pts[(k-1+n)%n],out=[];
 for(let i=0;i<n;i++)out.push(pts[forward?(k+i)%n:(k-i+n)%n]);
 return out.join(' ');
}
const [a,b]=process.argv.slice(2);
let same=0,differ=0;const report=[];
for(const file of fs.readdirSync(a).filter(f=>!/\.(gbrjob|drl)$/.test(f))){
 const fa=path.join(a,file),fb=path.join(b,file);
 if(!fs.existsSync(fb)){report.push(`${file}: falta en la copia`);differ++;continue;}
 const ra=records(fs.readFileSync(fa,'utf8')),rb=records(fs.readFileSync(fb,'utf8'));
 const count=new Map();for(const r of ra)count.set(r,(count.get(r)||0)+1);for(const r of rb)count.set(r,(count.get(r)||0)-1);
 const onlyA=[...count].filter(([,n])=>n>0),onlyB=[...count].filter(([,n])=>n<0);
 if(!onlyA.length&&!onlyB.length){same++;report.push(`${file.padEnd(40)} iguales: ${ra.length} objetos`);}
 else{differ++;report.push(`${file.padEnd(40)} DISTINTOS: ${onlyA.length} solo en la original, ${onlyB.length} solo en la copia\n     ${onlyA.slice(0,2).map(([r])=>r.slice(0,200)).join('\n     ')}\n   copia: ${onlyB.slice(0,2).map(([r])=>r.slice(0,200)).join('\n     ')}`);}
}
for(const file of fs.readdirSync(b))if(!fs.existsSync(path.join(a,file))){report.push(`${file}: sobra en la copia`);differ++;}
console.log(report.join('\n'));
console.log(`\nCapas con el mismo contenido: ${same} · distintas: ${differ}`);
