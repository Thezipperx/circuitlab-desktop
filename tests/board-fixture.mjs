// Small boards written as KiCad writes them, and a converter that is on one of them.
import {loadExample} from '../dist/examples.mjs';
import {validateProject} from '../dist/project.mjs';

/** The text of a board. `parts` are [ref, x, y, angle, pads], each pad [number, dx, dy, w, h, net, more]; `tracks`, [x1, y1, x2, y2,
 * width, layer, net]; `vias`, [x, y, size, drill, net]; `zones`, [layer, net, points]. `names` writes the nets as KiCad 10 does. */
export function boardText({layers=['F.Cu','B.Cu'],parts=[],tracks=[],vias=[],zones=[],size=[60,40],thickness=1.6,names=false,extra=''}){
 const nets=[...new Set([...parts.flatMap(p=>p[4].map(q=>q[5])),...tracks.map(t=>t[6]),...vias.map(v=>v[4]),...zones.map(z=>z[1])])].filter(Boolean),net=n=>!n?'':names?`(net "${n}")`:`(net ${nets.indexOf(n)+1}${''})`,padNet=n=>!n?'':names?`(net "${n}")`:`(net ${nets.indexOf(n)+1} "${n}")`,[w,h]=size;
 return `(kicad_pcb (version ${names?20260206:20241229}) (generator "pcbnew") (general (thickness ${thickness})) (paper "A4")
 (layers ${layers.map((l,i)=>`(${i===layers.length-1?2:i?i*2+2:0} "${l}" signal)`).join(' ')} (25 "Edge.Cuts" user))
 (setup (stackup (layer "F.Mask" (type "Top Solder Mask") (thickness 0.01)) ${layers.map((l,i)=>`(layer "${l}" (type "copper") (thickness 0.035))${i<layers.length-1?` (layer "dielectric ${i+1}" (type "core") (thickness ${((thickness-.02-.035*layers.length)/(layers.length-1)).toFixed(4)}) (material "FR4") (epsilon_r 4.5))`:''}`).join(' ')} (layer "B.Mask" (type "Bottom Solder Mask") (thickness 0.01))))
 ${names?'':`(net 0 "") ${nets.map((n,i)=>`(net ${i+1} "${n}")`).join(' ')}`}
 ${parts.map(([ref,x,y,angle,pads])=>`(footprint "Prueba:${ref}" (layer "F.Cu") (at ${x} ${y} ${angle}) (property "Reference" "${ref}" (at 0 -2 0) (layer "F.SilkS")) (fp_line (start -1 -1) (end 1 1) (layer "F.SilkS"))
  ${pads.map(([number,dx,dy,pw,ph,n,more='smd rect'])=>`(pad "${number}" ${more} (at ${dx} ${dy} ${angle}) (size ${pw} ${ph}) ${/^thru/.test(more)?'(drill 0.8) (layers "*.Cu" "*.Mask")':'(layers "F.Cu" "F.Paste" "F.Mask")'} ${padNet(n)} (uuid "p"))`).join('\n  ')})`).join('\n ')}
 (gr_rect (start 0 0) (end ${w} ${h}) (stroke (width 0.05) (type default)) (fill no) (layer "Edge.Cuts"))
 ${tracks.map(([a,b,c,d,width,layer,n])=>`(segment (start ${a} ${b}) (end ${c} ${d}) (width ${width}) (layer "${layer}") ${net(n)})`).join('\n ')}
 ${vias.map(([x,y,s,drill,n])=>`(via (at ${x} ${y}) (size ${s}) (drill ${drill}) (layers "F.Cu" "B.Cu") ${net(n)})`).join('\n ')}
 ${zones.map(([layer,n,points])=>`(zone ${net(n)} ${names?'':`(net_name "${n}")`} (layer "${layer}") (hatch edge 0.5) (polygon (pts ${points.map(([x,y])=>`(xy ${x} ${y})`).join(' ')})) (filled_polygon (layer "${layer}") (pts ${points.map(([x,y])=>`(xy ${x} ${y})`).join(' ')})))`).join('\n ')}
 ${extra})`;
}
const two=(a,b,gap=5,w=1.6,h=2)=>[['1',-gap/2,0,w,h,a],['2',gap/2,0,w,h,b]];
/** The converter of 24 V to 12 V, laid out on a board: its supply comes in by the connector J1. With `plane`, the other side is ground. */
export function buckBoard({plane=true,names=false}={}){
 const p=loadExample('lab-buck'),pads={S1:['1','2','3','4'],D1:['1','2'],L1:['1','2'],C1:['1','2'],R1:['1','2']};for(const c of p.components)if(pads[c.ref])c.padList=pads[c.ref];
 const text=boardText({names,
  parts:[['J1',4,20,90,[['1',-2.5,0,2,2,'VIN','thru_hole circle'],['2',2.5,0,2,2,'GND','thru_hole circle']]],['S1',16,20,0,[['1',-2,3,1,1,'GATE'],['2',2,3,1,1,'GND'],['3',-2,-3,2,2,'VIN'],['4',2,-3,2,2,'SW']]],['D1',22,24,90,two('GND','SW',5)],['L1',31,17,0,two('SW','OUT',9,3,5)],['C1',42,22,270,two('OUT','GND',5)],['R1',52,22,270,two('OUT','GND',8)]],
  tracks:[[4,22.5,4,17,1.5,'F.Cu','VIN'],[4,17,14,17,1.5,'F.Cu','VIN'],[18,17,26.5,17,2,'F.Cu','SW'],[22,21.5,22,17,1.5,'F.Cu','SW'],[35.5,17,42,17,2,'F.Cu','OUT'],[42,17,42,19.5,2,'F.Cu','OUT'],[42,17,52,17,1.5,'F.Cu','OUT'],[52,17,52,18,1.5,'F.Cu','OUT'],
   ...(plane?[[22,26.5,22,28,1,'F.Cu','GND'],[42,24.5,42,27,1,'F.Cu','GND'],[52,26,52,28,1,'F.Cu','GND'],[18,23,18,25,.5,'F.Cu','GND']]:[[4,17.5,4,34,1,'B.Cu','GND'],[4,34,52,34,1,'B.Cu','GND'],[52,34,52,28,1,'B.Cu','GND'],[42,34,42,27,1,'B.Cu','GND'],[22,34,22,28,1,'B.Cu','GND'],[18,34,18,25,.5,'B.Cu','GND'],[22,26.5,22,28,1,'F.Cu','GND'],[42,24.5,42,27,1,'F.Cu','GND'],[52,26,52,28,1,'F.Cu','GND'],[18,23,18,25,.5,'F.Cu','GND']])],
  vias:[[22,28,.8,.4,'GND'],[42,27,.8,.4,'GND'],[52,28,.8,.4,'GND'],[18,25,.8,.4,'GND']],zones:plane?[['B.Cu','GND',[[1,1],[59,1],[59,39],[1,39]]]]:[]});
 return {project:validateProject(p),text};
}
