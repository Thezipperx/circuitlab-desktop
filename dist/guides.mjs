// The guides: a few steps each, done on the real window. guide-tour.mjs shows them; here is what each step says, where it points and
// how it knows that it has been done. The texts carry the same marks as those of the help.
//   at       what it points at: a selector, or a function of the window that gives an element
//   side     where the card goes: beside it (right, left, top, bottom), in the middle of the sheet, or away: where it covers the least
//   clear    what else the person needs to see, for a card that goes away
//   begin    leaves the window ready for the step
//   when     it is done when this is true, and the guide goes on by itself; without it there is a button to go on
//   solve    does the step for the person
//   checks   what is still missing, [[text, done]]
//   hint     something that went wrong, in words, or nothing
import {byType,makeComponent,pins} from './catalog.mjs';
import {netView} from './net-ui.mjs';

const partOf=(project,type)=>project.components.find(c=>c.type===type);
/** What is joined of a source, a resistor and an LED in a loop. The resistor may be on either side of the LED, and either way round. */
export function ledLoop(project){
 const parts=['dc','resistor','led','ground'].map(t=>partOf(project,t)),[v,r,d,g]=parts,view=parts.every(Boolean)?netView(project):null;
 const at=(c,t)=>view?.terminals.get(c.id+':'+t)?.node,same=(a,b)=>a!==undefined&&a===b;
 let best={joined:[false,false,false],first:true,reversed:false,count:-1};
 if(view)for(const first of [true,false])for(const x of [0,1])for(const l of [0,1]){
  const joined=first?[same(at(v,0),at(r,x)),same(at(r,1-x),at(d,l)),same(at(d,1-l),at(v,1))]:[same(at(v,0),at(d,l)),same(at(d,1-l),at(r,x)),same(at(r,1-x),at(v,1))],count=joined.filter(Boolean).length;
  if(count>best.count)best={joined,first,reversed:l===1,count};
 }
 const ground=!!view&&[at(v,0),at(v,1),at(r,0),at(r,1),at(d,0),at(d,1)].includes(at(g,0));
 return {...best,ground,closed:best.count===3&&ground&&!best.reversed};
}
/** The circuit of the first guide, finished: for its picture. */
export function ledCircuit(){
 const list=[];for(const [type,x,y,rotation]of [['dc',200,240,90],['resistor',330,140,0],['led',460,240,90],['ground',200,370,0]])list.push(Object.assign(makeComponent(type,x,y,list),{rotation}));
 const p=list.map(c=>pins(c)),wire=(...points)=>({id:'w'+points.length+points[0].x,points});
 return {version:1,id:'guide-led',name:'LED',description:'',components:list,wires:[wire(p[0][0],{x:p[0][0].x,y:p[1][0].y},p[1][0]),wire(p[1][1],{x:p[2][0].x,y:p[1][1].y},p[2][0]),wire(p[2][1],{x:p[2][1].x,y:320},{x:p[0][1].x,y:320},p[0][1]),wire({x:200,y:320},p[3][0])]};
}
// Where the parts go when the guide places them.
const spots={dc:[200,240,90],resistor:[330,140,0],led:[460,240,90],ground:[200,370,0]};
/** A step to place a part: it opens its category, points at it and waits for it. */
const placing=(type,title,text)=>({title,text,at:`[data-component="${type}"]`,side:'away',clear:['#schematic'],begin:w=>w.library(byType[type].category,type),when:w=>!!partOf(w.project(),type),solve:w=>w.put(type,...spots[type])});
/** The person's own parts, put as in the picture and joined. */
export function joined(project){
 const model=ledCircuit(),own=new Map(model.components.map(m=>[partOf(project,m.type)?.id,m]));
 return {...project,components:project.components.map(c=>{const m=own.get(c.id);if(!m)return c;const {mirror,...rest}=c;return {...rest,x:m.x,y:m.y,rotation:m.rotation};}),wires:model.wires.map(w=>({...w,id:crypto.randomUUID()}))};
}

export const guides=[
 {id:'first',icon:'led',title:'Tu primer circuito',about:'Poner cuatro piezas, unirlas y prender un LED.',minutes:3,steps:[
  {title:'Vamos a prender un LED',text:'Son cuatro piezas y cuatro cables. Vas a hacerlo en la ventana de verdad: la guía te marca dónde. El circuito que tenías abierto queda guardado en **Proyectos**.',side:'middle',picture:true,begin:w=>w.fresh('Mi primer circuito')},
  placing('dc','Poné una fuente','Es la pila del circuito: da 5 V. **Arrastrala** desde la lista hasta el esquema. También podés hacer clic en ella y otro clic donde va.'),
  placing('resistor','Poné una resistencia','Limita la corriente. Sin ella, el LED se quemaría apenas prendas.'),
  placing('led','Poné un LED','La corriente entra por la base del triángulo y sale por la raya. Al revés no prende.'),
  placing('ground','Poné tierra (0 V)','Es el punto de 0 V, desde donde se miden las tensiones.'),
  {title:'Uní las cuatro piezas',text:'Hacé clic en un terminal, que son las puntas de cada pieza, y después en otro. Tiene que quedar una vuelta: fuente, resistencia, LED y otra vez la fuente.',side:'away',picture:true,begin:w=>w.board(),
   checks:w=>{const {joined,first,ground}=ledLoop(w.project());return [[first?'El + de la fuente con la resistencia':'El + de la fuente con el LED',joined[0]],['La resistencia con el LED',joined[1]],[first?'El LED con el − de la fuente':'La resistencia con el − de la fuente',joined[2]],['La tierra con la vuelta',ground]];},
   hint:w=>{const {count,ground,reversed}=ledLoop(w.project());return count===3&&ground&&reversed?'El LED quedó al revés: el triángulo tiene que apuntar hacia el − de la fuente. Borrá sus dos cables y unilo por la otra punta.':'';},
   when:w=>ledLoop(w.project()).closed,solve:w=>{w.edit(joined(w.project()));w.fit();}},
  {title:'Prendelo',text:'**Simular** pone el circuito en marcha. También con la barra espaciadora.',at:'#simulate-btn',side:'bottom',begin:w=>{w.fit();w.choose('channel-b',partOf(w.project(),'led')?.id);},when:w=>w.live()&&!!w.result(),solve:w=>w.run(true)},
  {title:'Mirá la corriente',text:'Los puntos muestran hacia dónde va. Hacé clic en el LED: a la derecha, **Lecturas** dice cuánta tensión y cuánta corriente tiene.',side:'away',clear:['.inspector'],begin:w=>w.inspector(),at:w=>w.part(partOf(w.project(),'led')?.id),when:w=>!!w.selected()&&w.selected()===partOf(w.project(),'led')?.id,solve:w=>w.select(partOf(w.project(),'led')?.id)},
  {title:'Cambiá un valor sin parar',text:'Elegí la resistencia y poné **220** en **Valor**, con {Enter}. Pasa más corriente y el LED brilla más.',at:w=>w.selected()===partOf(w.project(),'resistor')?.id?w.$('properties').querySelector('[data-property="value"]'):w.part(partOf(w.project(),'resistor')?.id),side:'away',clear:['.inspector'],begin:w=>{w.first=partOf(w.project(),'resistor')?.value;w.inspector();},when:w=>{const r=partOf(w.project(),'resistor');return !!r&&r.value!==w.first;},solve:w=>w.change(partOf(w.project(),'resistor')?.id,'value',220)},
  {title:'¡Ya sabés lo principal!',text:'Colocar, unir, simular y cambiar. **Guardar** escribe el circuito en un archivo, y **Proyectos** guarda copias solo.',at:'#save-btn',side:'bottom'},
 ]},
 {id:'window',icon:'panels',title:'Recorrer paneles y herramientas',about:'Para qué sirve cada zona.',minutes:1,steps:[
  {title:'Barra de herramientas',text:'Seleccionar, conectar, medir y mover el lienzo. Más abajo están la tierra, la etiqueta de red, la sonda y la nota.',at:'.tool-rail',side:'right'},
  {title:'Biblioteca de componentes',text:'Más de trescientos. Buscá por nombre, por lo que hace o por número, y arrastralo al esquema.',at:'.library',side:'right',begin:w=>w.library()},
  {title:'Área de dibujo',text:'La rueda acerca y aleja, y con el botón central apretado se mueve. Clic derecho sobre una pieza muestra todo lo que se le puede hacer.',at:'#schematic',side:'away'},
  {title:'Valores y lecturas',text:'Los valores de la pieza que elijas, y lo que mide mientras el circuito anda.',at:'.inspector',side:'left',begin:w=>w.inspector()},
  {title:'Simular y pausar',text:'Pone el circuito en marcha y lo pausa. En **Simulación** se elige con cuánto detalle se calcula.',at:'#simulate-btn',side:'bottom'},
  {title:'Osciloscopio, análisis y problemas',text:'El osciloscopio, los análisis, las piezas reales, los problemas del esquema. Cada pestaña tiene su ayuda en el signo de pregunta.',at:'.instruments',side:'top',begin:w=>w.show('scope')},
  {title:'Buscador y ayuda',text:'{Ctrl K} busca comandos, piezas y ejemplos. {F1} abre la ayuda.',at:'#palette-btn',side:'bottom'},
 ]},
 {id:'scope',icon:'wave',title:'Medir una señal',about:'Pausar, acercarse y leer con los cursores.',minutes:2,steps:[
  {title:'Rectificador en marcha',text:'La fuente sube y baja; los cuatro diodos dan vuelta la mitad negativa, y en R1 queda siempre positiva. Ya está andando.',side:'away',begin:w=>{w.example('bridge-full');w.show('scope');w.run(true);}},
  {title:'Señales en pantalla',text:'Cada botón es una: **A** es la fuente y **B**, la salida. Un clic en uno la elige y deja cambiarla por otra. **Señal** suma más.',at:'.scope-chips',side:'top'},
  {title:'Pausá',text:'El mismo botón pausa y sigue. En pausa se puede recorrer lo que ya pasó.',at:'#simulate-btn',side:'bottom',when:w=>!w.live(),solve:w=>w.run(false)},
  {title:'Acercate',text:'Girá la rueda sobre las ondas: cambia cuánto tiempo entra en la pantalla. Con {Shift}, cambian los volts.',at:'#scope',side:'top',begin:w=>{w.first=w.$('time-div').value;},when:w=>w.$('time-div').value!==w.first,solve:w=>w.choose('time-div','0.001')},
  {title:'Poné los cursores',text:'Son dos líneas de tiempo y dos de nivel, para medir entre un punto y otro.',at:'#quick-cursors',side:'top',when:w=>w.$('cursor-mode').value!=='off',solve:w=>w.$('quick-cursors').click()},
  {title:'Medí un ciclo',text:'Arrastrá **T1** y **T2** a dos picos seguidos de la misma onda. Abajo, en **Δ**, se lee cuánto dura un ciclo y su frecuencia.',at:'#scope',side:'top'},
  {title:'O pedí la cuenta hecha',text:'**Medidas** abre una tabla con el valor eficaz, el pico a pico, la frecuencia y más, de cada señal. Si te perdés, **Autoset** vuelve a acomodar todo.',at:'#quick-statistics',side:'top',when:w=>w.$('quick-statistics').getAttribute('aria-pressed')==='true',solve:w=>w.$('quick-statistics').click()},
  {title:'¡Listo!',text:'Con pausar, acercarse y medir se resuelve casi todo. En la ayuda están el disparo, el espectro y las cuentas entre señales.',at:'.scope-main',side:'top'},
 ]},
 {id:'filter',icon:'chart',title:'Analizar un filtro',about:'Ver qué frecuencias pasan y cuáles no.',minutes:2,steps:[
  {title:'Filtro de dos piezas',text:'R1 y C1 dejan pasar lo lento y frenan lo rápido. ¿Desde qué frecuencia? Eso lo contesta un análisis.',side:'away',begin:w=>{w.example('lab-rc-bode');w.fit();}},
  {title:'Abrí Análisis',text:'Es una pestaña del panel de abajo.',at:'#analysis-open',side:'bottom',when:w=>w.pane()==='analysis',solve:w=>w.show('analysis')},
  {title:'Elegí Respuesta en frecuencia',text:'Prueba el circuito con cada frecuencia, de la más baja a la más alta.',at:'.analysis-form [name="analysisType"]',side:'top',when:w=>w.document.querySelector('.analysis-form [name="analysisType"]')?.value==='ac',solve:w=>w.analysis('ac')},
  {title:'Calculá',text:'Los campos ya sirven así. Más abajo se elige qué señal mirar.',at:'.analysis-form [type="submit"]',side:'right',begin:w=>{w.first=w.plot();},when:w=>!!w.plot()&&w.plot()!==w.first,solve:w=>w.document.querySelector('.analysis-form').requestSubmit()},
  {title:'Leé el corte',text:'La curva es plana y después cae. El corte de **−3 dB** es la frecuencia desde la que el filtro empieza a frenar: con 1 kΩ y 1 µF, unos 159 Hz.',at:'.analysis-result',side:'top'},
  {title:'Movelo',text:'Elegí C1, cambiá su valor a **100n** y calculá otra vez. Con la décima parte de capacidad, el corte se va diez veces más arriba.',at:w=>w.part(partOf(w.project(),'capacitor')?.id),side:'away',clear:['.analysis-form','.inspector','.analysis-result'],begin:w=>{w.first=w.plot();w.was=partOf(w.project(),'capacitor')?.value;},checks:w=>[['Cambiar C1',partOf(w.project(),'capacitor')?.value!==w.was],['Calcular otra vez',!!w.plot()&&w.plot()!==w.first]],when:w=>partOf(w.project(),'capacitor')?.value!==w.was&&!!w.plot()&&w.plot()!==w.first,solve:w=>{w.change(partOf(w.project(),'capacitor')?.id,'value',1e-7);w.document.querySelector('.analysis-form').requestSubmit();}},
  {title:'¡Listo!',text:'En la misma lista están la eficiencia, las tolerancias, el ruido y los demás. La ayuda dice para qué sirve cada uno.',at:'.analysis-form [name="analysisType"]',side:'top'},
 ]},
 {id:'arduino',icon:'code',title:'Programar un Arduino',about:'Cambiar un programa y ver el LED cambiar.',minutes:2,steps:[
  {title:'Arduino con LED',text:'La placa ya tiene un programa: prende y apaga su LED cada medio segundo. Vamos a cambiarlo.',side:'away',begin:w=>{w.example('component-arduino');w.fit();}},
  {title:'Abrí el programa',text:'**Código** abre el editor de la placa.',at:w=>[w.$('firmware-btn'),w.document.querySelector('.editor-menu>summary')].find(e=>e?.checkVisibility?.()),side:'bottom',when:w=>!!w.$('firmware-source'),solve:w=>w.$('firmware-btn').click()},
  {title:'Cambiá la espera',text:'Donde dice `delay(500)`, escribí `delay(100)` las dos veces. Son milisegundos. Después tocá **Programar**.',at:'#firmware-program',side:'right',begin:w=>{w.first=partOf(w.project(),'arduino')?.firmware;},when:w=>partOf(w.project(),'arduino')?.firmware!==w.first,solve:w=>{const e=w.$('firmware-source');e.value=e.value.replaceAll('delay(500)','delay(100)');e.dispatchEvent(new Event('input',{bubbles:true}));w.$('firmware-program').click();}},
  {title:'Cerrá el editor',text:'El programa ya está en la placa, y se guarda con el circuito.',at:'#dialog-close',side:'left',when:w=>!w.$('dialog').open,solve:w=>w.$('dialog').close()},
  {title:'Simulá',text:'El LED parpadea cinco veces más rápido.',at:'#simulate-btn',side:'bottom',when:w=>w.live()&&!!w.result(),solve:w=>w.run(true)},
  {title:'¡Listo!',text:'En **Ejemplos** hay sensores, pantallas y motores con su programa. Lo que escriba la placa con `Serial` se lee en el monitor del editor.',at:'#examples-btn',side:'bottom'},
 ]},
];
