// A project keeps what each symbol of KiCad was when it was imported. A version that learned new parts gives them their model
// when the project is opened: otherwise a switch of an old project would stay a drawing that nobody can close.
import {makeComponent,pins} from '../catalog.mjs';
import {topology} from '../engine.mjs';
import {recognizeNamed,STOCK} from './schematic.mjs';
import {statedRatings} from './stated-ratings.mjs';
import {knownPart,pinName,CLOSED_AT_REST,OPEN_AT_REST} from './symbols.mjs';

const PLAIN=/^(PIN_?)?\d+$/,plain=c=>c.pinList.every((n,i)=>n===c.padList[i]||PLAIN.test(n.toUpperCase()));
// Old projects did not write down which symbol it was. The reference, the pins and the text beside it say it for the ones of a board.
function generic(c){
 const text=String(c.part||''),n=c.padList.length,names=c.pinList.map(pinName),ref=c.partOf||c.ref;
 if(/^(RV|VR|POT)\d/.test(ref)&&n===3&&plain(c))return ['Device','R_Potentiometer'];
 if(/^R_?S(H|HUNT)?_?\d/.test(ref)&&n===4&&plain(c))return ['Device','R_Shunt'];
 if(/^(TH|RT|NTC)\d/.test(ref)&&n===2&&/\bNTC\b/i.test(text))return ['Device','Thermistor_NTC'];
 if(/^(S|SW|SB|TS)\d/.test(ref)&&n===2&&(plain(c)||names.join()==='A,B')){
  if(/^(INTERRUPTOR|LLAVE|SPST)\b/i.test(text))return null; // told by its own text
  if(CLOSED_AT_REST.test(text)||OPEN_AT_REST.test(text))return ['Switch','SW_SPST'];
  return /^(SW|SB)/.test(ref)&&plain(c)?['Switch','SW_Push']:null;
 }
 const has=(...list)=>list.every(name=>names.includes(name)),word=text.trim().replace(/\s+/g,'_');
 if(has('GPIO0','GPIO28_ADC2','VSYS','3V3'))return ['MCU_Module','RaspberryPi_Pico'];
 if(has('CAP+','CAP-','V+','GND','VOUT')&&/7660|1044/.test(text))return ['Regulator_SwitchedCapacitor','ICL7660','voltage converter'];
 if(/^D\d/.test(ref)&&n===3&&has('A','K','COM'))return ['Diode',word];
 // Its output has a number for a name. A comparator looks the same, so only a known amplifier counts.
 if(has('+','-','V+','V-')&&knownPart('opampsupply',text))return ['Amplifier_Operational',word];
 return null;
}
// What KiCad writes ~{CS} is kept with a line over each letter.
const written=(name,number)=>name===number&&/^\d+$/.test(name)?'~':name.replace(/(?:[^\u0305]\u0305)+/g,run=>'~{'+run.replaceAll('\u0305','')+'}');
const outputOf=(c,lib)=>{if(lib!=='Amplifier_Operational')return -1;const free=c.pinList.flatMap((n,i)=>n===c.padList[i]&&!c.ncPins?.includes(i)?[i]:[]);return free.length===1?free[0]:-1;};
const deviceOf=(c,lib,name,said=c.origin?.about||'')=>({lib,name,value:c.part||'',description:said,reference:c.partOf||c.ref,units:1,excluded:false,
 pins:c.padList.map((number,i)=>({number,name:written(c.pinList[i],number),type:c.origin?.types?.[i]||(outputOf(c,lib)===i?'output':'unspecified')})),sim:{device:'',type:'',params:'',pins:'',primitive:'',model:'',sequence:''}});
const ask=d=>{try{return recognizeNamed(d,{unit:1,pins:d.pins},.02);}catch{return null;}};
// Every version knew these, so one that stayed without a model has something odd, and what its text says is not enough.
const BASIC=new Set(['resistor','capacitor','electrolytic','inductor','diode','led','zener','schottky','npn','pnp','nmos','pmos']);
const sure=m=>m&&(m.inert||!BASIC.has(m.type)&&!m.unread)?m:null;
/** The model of a part that has none, or null. Without its library, what its name says in almost any of them. */
export function modelFor(c){
 if(c.type!=='kicadpart'||c.inert||c.partOf||!c.pinList?.length||c.padList?.length!==c.pinList.length||new Set(c.padList).size!==c.padList.length)return null;
 if(c.origin)return ask(deviceOf(c,c.origin.lib,c.origin.name));
 const common=generic(c);if(common)return sure(ask(deviceOf(c,...common)));
 const own=ask(deviceOf(c,'',''));if(own)return sure(own);
 const name=String(c.part||'').trim().replace(/\s+/g,'_');if(!/[A-Za-z].*\d|\d.*[A-Za-z]|pico/i.test(name))return null;
 // A few libraries read any name their own way: what counts is what the name says whichever the library.
 const found=new Map();for(const lib of STOCK){const m=ask(deviceOf(c,lib,name));if(m?.type){const k=JSON.stringify([m.type,m.pins,m.props]);found.set(k,{model:m,count:(found.get(k)?.count||0)+1});}}
 return sure([...found.values()].find(f=>f.count>STOCK.size*.8)?.model);
}

/** `c` with that model: where it is, its drawing and what somebody wrote on it stay. */
function upgrade(c,model){
 const at=model.pins.map(n=>n===null||n===undefined?-1:c.padList.indexOf(n));if(model.pins.some((n,i)=>n!==null&&n!==undefined&&at[i]<0))return null;
 const {pinList,padList,ncPins,netPins,origin,...kept}=c,base=makeComponent(model.type,c.x,c.y),part=/^[np](pn|np|mos)$/.test(model.type)?knownPart(model.type,c.part||'')?.part:undefined,stated=statedRatings(model.type,c.part,part);
 const next={...base,...model.props,id:c.id,ref:c.ref,x:c.x,y:c.y,rotation:c.rotation,padList:at.map(i=>padList[i]||'')};
 for(const key of ['part','partOf','mirror','labelOffset','footprint','symbolFields','hiddenPads','offBoard'])if(kept[key]!==undefined)next[key]=kept[key];
 if(stated||c.ratings)next.ratings={...next.ratings,...stated,...model.props.ratings,...c.ratings};
 const own=drawnAt(c);next.art={...c.art,pins:at.map(i=>i<0?[0,0]:own[i])};
 const byName=at.flatMap((i,k)=>i<0?[[k,'']]:netPins?.[i]!==undefined?[[k,netPins[i]]]:[]);if(byName.length)next.netPins=Object.fromEntries(byName);
 const unused=at.flatMap((i,k)=>i<0||ncPins?.includes(i)?[k]:[]);if(unused.length)next.ncPins=unused;
 return next;
}
const drawnAt=c=>c.art?.pins||[];
const FIGURES=['npn','pnp','nmos','pmos','diode','schottky'],COLOURED=/\b(LED|roj[oa]|verde|azul|amarill[oa]|blanc[oa]|red|green|blue|yellow|white)\b/i;
/** A part that already had its model, with what its text says and that version did not read: the voltage of a capacitor, the
 * figures of its transistor. Only over what nobody changed. The same part when there is nothing to add. */
function complete(c){
 if(!c.art||!c.padList||!c.part||c.type==='kicadpart')return c;
 const plain=makeComponent(c.type,0,0),untouched=c.value===plain.value&&Object.entries(plain).every(([k,v])=>typeof v!=='number'||['x','y','rotation'].includes(k)||c[k]===v);
 if(c.type==='diode'&&/^D\d/.test(c.ref)&&untouched&&!c.ratings&&COLOURED.test(c.part)){const m=ask({...deviceOf({...c,pinList:['A','K']},'Device','LED')});if(m?.type==='led'){const next=upgrade({...c,pinList:['A','K']},m);if(next)return next;}}
 // As when importing: the limits of a relative of a diode are not its own, a 1N4002 stands 100 V and a 1N4007, 1000 V.
 const known=FIGURES.includes(c.type)?knownPart(c.type,c.part):null,{part,ratings,...figures}=known||{},written=statedRatings(c.type,c.part,/^[np](pn|np|mos)$/.test(c.type)?part:undefined),stated=!c.ratings&&(ratings||written)?{...written,...ratings}:null;
 const learned=untouched&&Object.entries(figures).some(([k,v])=>c[k]!==v)&&Object.keys(figures).every(k=>c[k]===undefined||c[k]===plain[k]);
 return learned||stated?{...c,...(learned?figures:{}),...(stated?{ratings:stated}:{})}:c;
}
/** The project with a model for every part that this version knows, `renewed` with their references, `open` with those that
 * still have none `programs` with those that wait for one and
 * `completed` with those that only got the figures of their text. The same project when there is nothing to give. */
export function renewParts(project){
 const renewed=[],inert=[],open=[],programs=[],completed=[],joins=[],before=project.components.some(c=>c.type==='kicadpart'&&!c.inert)?topology(project,{automaticReference:true}):null;
 const components=project.components.map(c=>{
  if(c.type!=='kicadpart'||c.inert){const next=complete(c);if(next!==c)completed.push(c.ref);return next;}
  const model=c.art?.pins?modelFor(c):null;if(model?.inert&&!model.type){inert.push(c.ref);const {origin,...rest}=c;return {...rest,inert:true};}
  const next=model?.type?upgrade(c,model):null;if(!next){open.push(c.ref);return c;}
  renewed.push(next.ref);if(model.program)programs.push(next.ref);
  // Pins with one function are a single terminal of the model: whatever hangs from the others goes to it.
  const places=pins(c),nodes=before.cp[c.id],used=new Map(next.padList.flatMap(n=>{const i=c.padList.indexOf(n);return i<0?[]:[[pinName(written(c.pinList[i],n)),i]];}));
  c.pinList.forEach((name,i)=>{const main=used.get(pinName(written(name,c.padList[i])));if(main===undefined||main===i||!pinName(written(name,c.padList[i]))||c.ncPins?.includes(i)||nodes[main]===nodes[i]||places[i].key!==undefined||places[main].key!==undefined)return;joins.push([c.ref,places[main],places[i]]);});
  return next;
 });
 if(!renewed.length&&!inert.length&&!completed.length)return {project,renewed,open,programs,completed};
 const refs=new Set(components.map(c=>c.ref)),named=new Set(components.map(c=>c.net).filter(Boolean));let n=0;
 const label=(net,p)=>{let ref;do ref='N'+ ++n;while(refs.has(ref));refs.add(ref);const c=makeComponent('netlabel',p.x,p.y);c.ref=ref;c.net=net;c.art={shapes:[],texts:[],pins:[[0,0]],box:[-4,-4,8,8]};components.push(c);};
 const groups=new Map();for(const [ref,main,other]of joins){const k=ref+':'+main.x+','+main.y;if(!groups.has(k)){let net,i=0;do net=`${ref}_${++i}`.slice(0,24);while(named.has(net));named.add(net);groups.set(k,net);label(net,main);}label(groups.get(k),other);}
 return {project:{...project,components},renewed,open,programs,completed};
}
