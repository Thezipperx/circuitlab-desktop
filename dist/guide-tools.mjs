// What a step of a guide may do or ask in the window. Each one goes the same way as the person's own click, so it can be undone.
import {makeComponent} from './catalog.mjs';
import {loadExample} from './examples.mjs';
/** `app` gives the editor: {document, project, selected, live, result, dock, analysis, load, edit, choosePart, category, panel, fit}. */
export function guideTools(app){
 const $=id=>app.document.getElementById(id),narrow=()=>app.document.defaultView.innerWidth<=1100,part=id=>[...app.document.querySelectorAll('#component-layer [data-id]')].find(e=>e.dataset.id===id)||null;
 const choose=(id,value)=>{const e=$(id);if(e.value===value)return;e.value=value;e.dispatchEvent(new Event('change',{bubbles:true}));},close=()=>{if($('dialog').open)$('dialog').close();};
 // In vivo, that is what the guides talk about.
 const live=()=>{choose('analysis','transient');choose('simulation-playback','live');};
 return {document:app.document,$,part,choose,project:app.project,selected:app.selected,live:app.live,result:app.result,fit:app.fit,edit:app.edit,
  pane:()=>app.dock.collapsed?null:app.dock.active,show:name=>app.dock.show(name),plot:()=>app.analysis.result,analysis:tab=>app.analysis.open(tab),
  fresh(name){close();app.load({version:1,id:crypto.randomUUID(),name,description:'',components:[],wires:[]});live();if(!narrow())app.panel('properties',true);app.panel('library',true);},
  example(id){close();app.load(loadExample(id));live();if(!narrow())app.panel('properties',true);},
  library(category,type){app.panel('library',true);if(!category)return;app.category(category);app.document.querySelector(`[data-component="${type}"]`)?.scrollIntoView({block:'nearest'});},
  inspector(){app.panel('properties',true);},
  /** In a narrow window the panels cover the drawing. */
  board(){if(narrow()){app.panel('library',false);app.panel('properties',false);}app.fit();},
  run(on){live();if(app.live()!==on)$('simulate-btn').click();},
  select:id=>app.choosePart(id),
  put(type,x,y,rotation){const p=app.project();app.edit({...p,components:[...p.components,{...makeComponent(type,x,y,p.components),rotation}]});app.fit();},
  change(id,key,value){const p=app.project();app.edit({...p,components:p.components.map(c=>c.id===id?{...c,[key]:value}:c)});app.choosePart(id);},
 };
}
