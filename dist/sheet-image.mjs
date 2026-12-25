// The schematic as an image of its own, to use outside of the application.
const style=`svg{--g-body:#fff}.sym{stroke-width:2px}.sym>rect:not([fill]),.sym>circle:not([fill]){fill:#fff}.sym-tint{fill:#e4eefb}
.wire{stroke:#2f6fc4;stroke-width:2;fill:none}.wire.overloaded{stroke:#e34839}.wire.cable{stroke-width:5.2}.cable-core{fill:none;stroke:#fff;stroke-width:1.5}.cable-label{fill:#2f6fc4;font-weight:600}.junction{fill:#2f6fc4}.component{color:#2b3036}
text{font-family:Arial,sans-serif;fill:#4d525a}.component-label rect{fill:#fff;fill-opacity:.9}.component-label text{font-size:11px}.ref{font-weight:bold;fill:#22262b}.measured{fill:#0c69e2}.fault-label{fill:#d33a2c}.component-label.quiet{display:none}
.art{fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round}.art text{fill:currentColor;stroke:none;font-family:Arial,Helvetica,sans-serif}
.pin{fill:#fff;stroke:#80838a;stroke-width:1.2;r:3px}.pin.connected,.imported .pin{display:none}.page-frame rect,.page-frame path{fill:none;stroke:#9aa0a8;stroke-width:1.2}.page-title text{fill:#6b7078;stroke:none}`;
// After a simulation the wires have the colour of their voltage, mixed from colours of the theme that the image
// does not have: here they are the ones of paper.
const paper={positive:[27,143,79],negative:[200,58,46],neutral:[47,111,196]};
export function paperStroke(stroke){
 const m=/--volt-(positive|negative)\)\s*(\d+)%/.exec(stroke||'');if(!m)return '';const part=Number(m[2])/100;
 return '#'+paper[m[1]].map((v,i)=>Math.round(v*part+paper.neutral[i]*(1-part)).toString(16).padStart(2,'0')).join('');
}
/** The markup of the image: only the drawing, cut to its area, with its own style inside. */
export function sheetSvg(svg,area,rules=''){
 const art=svg.cloneNode(true),document=svg.ownerDocument;
 for(const id of ['flow-layer','preview-layer','studio-layer','grid-background'])art.querySelector('#'+id)?.remove();
 art.querySelectorAll('.selection,.variable-knob,.wire-hit,[data-component-hit],.page-link,.light-halo').forEach(e=>e.remove());
 art.querySelectorAll('.component,.wire').forEach(e=>e.classList.remove('selected','net-highlight'));
 for(const e of art.querySelectorAll('.wire'))e.style.stroke=paperStroke(e.style.stroke);
 const css=document.createElementNS('http://www.w3.org/2000/svg','style');css.textContent=style+rules;art.prepend(css);
 const back=document.createElementNS('http://www.w3.org/2000/svg','rect');for(const [k,v]of Object.entries({x:area.x,y:area.y,width:area.w,height:area.h,fill:'#fff'}))back.setAttribute(k,v);css.after(back);
 for(const name of ['id','class','style','tabindex','aria-label'])art.removeAttribute(name);
 art.setAttribute('viewBox',[area.x,area.y,area.w,area.h].join(' '));art.setAttribute('width',Math.round(area.w));art.setAttribute('height',Math.round(area.h));
 return new XMLSerializer().serializeToString(art);
}
/** The same image in points: a PNG with twice the size of the drawing, within what a browser can hold, or as
 * wide as it is asked for. */
export async function sheetPng(markup,area,width=0){
 const canvas=await sheetCanvas(markup,area,width);
 return new Promise((done,fail)=>canvas.toBlob(blob=>blob?done(blob):fail(Error('No se pudo crear la imagen.')),'image/png'));
}
/** The same in base64, for who is not in front of the window: `toBlob` waits for the page to be idle and seen. */
export async function sheetBase64(markup,area,width){const canvas=await sheetCanvas(markup,area,width);return {png:canvas.toDataURL('image/png').split(',')[1],width:canvas.width,height:canvas.height};}
async function sheetCanvas(markup,area,width){
 const scale=width?Math.min(3,width/area.w,width/area.h):Math.min(3,Math.max(1,Math.min(2,9000/Math.max(area.w,area.h)))),url=URL.createObjectURL(new Blob([markup],{type:'image/svg+xml'}));
 try{
  const image=new Image();image.src=url;await image.decode();
  const canvas=document.createElement('canvas');canvas.width=Math.round(area.w*scale);canvas.height=Math.round(area.h*scale);canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);return canvas;
 }finally{URL.revokeObjectURL(url);}
}
/** The rules that keep the words of turned parts readable: the image needs them too. */
export function turnRules(sheets){
 const out=[];for(const sheet of sheets){let rules;try{rules=sheet.cssRules;}catch{continue;}for(const rule of rules)if(/\.turn-|\.mirrored|\.sign/.test(rule.selectorText||''))out.push(rule.cssText);}
 return '\n'+out.join('\n');
}
