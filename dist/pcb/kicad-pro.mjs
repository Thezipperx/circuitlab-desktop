// .kicad_pro files are JSON. Rules and net classes live here, not in the board. An
// imported project keeps every other setting as it came.
import {defaultRules} from './rules.mjs';

const num=(v,fallback)=>Number.isFinite(v)?v:fallback;
export function rulesFromPro(text){
 const out=defaultRules();
 let data;
 try{data=typeof text==='string'?JSON.parse(text):text;}catch{return out;}
 const r=data?.board?.design_settings?.rules||{};
 out.minClearance=num(r.min_clearance,out.minClearance);
 out.minTrackWidth=num(r.min_track_width,out.minTrackWidth);
 out.minViaDiameter=num(r.min_via_diameter,out.minViaDiameter);
 out.minViaAnnular=num(r.min_via_annular_width,out.minViaAnnular);
 out.minThroughHole=num(r.min_through_hole_diameter,out.minThroughHole);
 out.minHoleClearance=num(r.min_hole_clearance,out.minHoleClearance);
 out.minHoleToHole=num(r.min_hole_to_hole,out.minHoleToHole);
 out.minEdgeClearance=num(r.min_copper_edge_clearance,out.minEdgeClearance);
 out.minTextHeight=num(r.min_text_height,out.minTextHeight);
 out.minSilkClearance=num(r.min_silk_clearance,out.minSilkClearance);
 const classes=data?.net_settings?.classes;
 if(Array.isArray(classes)&&classes.length){
  const assignments=data?.net_settings?.netclass_assignments||{};
  const patterns=data?.net_settings?.netclass_patterns||[];
  const list=classes.map(c=>({name:String(c.name||'Default'),clearance:num(c.clearance,.2),trackWidth:num(c.track_width,.25),viaDiameter:num(c.via_diameter,.6),viaDrill:num(c.via_drill,.3),nets:[]}));
  list.sort((a,b)=>(a.name==='Default'?-1:0)-(b.name==='Default'?-1:0));
  for(const [net,names]of Object.entries(assignments)){const c=list.find(k=>[].concat(names).includes(k.name));if(c)c.nets.push(net);}
  for(const p of patterns){const c=list.find(k=>k.name===p.netclass);if(c&&typeof p.pattern==='string'&&!/[*?]/.test(p.pattern))c.nets.push(p.pattern);}
  out.classes=list;
 }
 return out;
}

function classNode(c,priority){
 return {bus_width:12,clearance:c.clearance,diff_pair_gap:.25,diff_pair_via_gap:.25,diff_pair_width:.2,line_style:0,microvia_diameter:.3,microvia_drill:.1,name:c.name,pcb_color:'rgba(0, 0, 0, 0.000)',priority,schematic_color:'rgba(0, 0, 0, 0.000)',track_width:c.trackWidth,via_diameter:c.viaDiameter,via_drill:c.viaDrill,wire_width:6};
}
// Writes rules into an existing project, or a new one when there is none.
export function projectFile(name,rules,previous=null){
 let data={};
 if(previous){try{data=JSON.parse(previous);}catch{data={};}}
 data.board??={};
 data.board.design_settings??={};
 data.board.design_settings.rules={...(data.board.design_settings.rules||{}),
  min_clearance:rules.minClearance,min_track_width:rules.minTrackWidth,min_via_diameter:rules.minViaDiameter,min_via_annular_width:rules.minViaAnnular,min_through_hole_diameter:rules.minThroughHole,min_hole_clearance:rules.minHoleClearance,min_hole_to_hole:rules.minHoleToHole,min_copper_edge_clearance:rules.minEdgeClearance,min_text_height:rules.minTextHeight,min_silk_clearance:rules.minSilkClearance};
 data.board.design_settings.defaults??={};
 data.meta={...(data.meta||{}),filename:`${name}.kicad_pro`,version:data.meta?.version??3};
 data.net_settings={...(data.net_settings||{}),
  classes:rules.classes.map((c,i)=>classNode(c,i?i-1:2147483647)),
  meta:{version:data.net_settings?.meta?.version??4},
  netclass_assignments:Object.fromEntries(rules.classes.slice(1).flatMap(c=>c.nets.map(net=>[net,[c.name]]))),
  netclass_patterns:data.net_settings?.netclass_patterns??[],
 };
 data.pcbnew??={last_paths:{},page_layout_descr_file:''};
 data.schematic??={legacy_lib_dir:'',legacy_lib_list:[]};
 data.sheets??=[];
 data.text_variables??={};
 data.boards??=[];
 data.libraries??={pinned_footprint_libs:[],pinned_symbol_libs:[]};
 return JSON.stringify(data,null,2)+'\n';
}
