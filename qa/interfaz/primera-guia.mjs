// La primera guía hecha a mano, con el mouse y el teclado: arrastra las piezas, las une, pone el LED al revés para ver que lo avise y
// cambia un valor. Uso: node qa/interfaz/primera-guia.mjs [es|en] [ancho] [alto] [drag|click]
import {open} from './app.mjs';const [,,lang='es',w='1440',h='900',mode='drag']=process.argv,a=await open({lang,theme:'light',w:+w,h:+h,scale:1}),ev=x=>a.page.eval(x),J=async x=>JSON.parse(await ev(`JSON.stringify(${x})`));
const mouse=(type,x,y,more={})=>a.page.send('Input.dispatchMouseEvent',{type,x,y,button:type==='mouseMoved'&&!more.down?'none':'left',buttons:more.down||type==='mousePressed'?1:0,clickCount:type==='mouseMoved'?0:1});
const click=async(x,y)=>{await mouse('mouseMoved',x,y);await a.wait(40);await mouse('mousePressed',x,y);await a.wait(30);await mouse('mouseReleased',x,y);await a.wait(140);};
const drag=async(x,y,X,Y)=>{await mouse('mouseMoved',x,y);await mouse('mousePressed',x,y);for(let i=1;i<=8;i++){await mouse('mouseMoved',x+(X-x)*i/8,y+(Y-y)*i/8,{down:true});await a.wait(20);}await mouse('mouseReleased',X,Y);await a.wait(200);};
const card=()=>J("(()=>{const c=document.getElementById('guide-card');return c?{n:c.querySelector('.guide-count').textContent,t:c.querySelector('h3').textContent,checks:[...c.querySelectorAll('li')].map(l=>l.className),hint:c.querySelector('.guide-hint')?.textContent||''}:null;})()");
const at=sel=>J(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];})()`);
const button=async act=>{const p=await at(`#guide-card [data-guide="${act}"]`);await click(...p);await a.wait(250);};
const fail=[],say=(ok,text)=>{console.log(ok?'✔':'✖',text);if(!ok)fail.push(text);};
const first=await J('globalThis.circuitlabStudio.api.project().id');
await click(...await at('#welcome [data-welcome="first"]'));await a.wait(500);let c=await card();say(c?.n.startsWith('1'),'la bienvenida abre la guía: '+c?.t);say(!(await at('#welcome')),'la bienvenida se cierra');await button('next');
const spots={dc:[.36,.5],resistor:[.55,.25],led:[.75,.5],ground:[.36,.85]};
for(const type of ['dc','resistor','led','ground']){await a.wait(300);const from=await at(`[data-component="${type}"]`),r=await J("(()=>{const r=document.getElementById('schematic').getBoundingClientRect();return [r.x,r.y,r.width,r.height];})()"),to=[r[0]+r[2]*spots[type][0],r[1]+r[3]*spots[type][1]];
 const cr=await J("(()=>{const r=document.getElementById('guide-card').getBoundingClientRect();return [r.x,r.y,r.right,r.bottom];})()");if(to[0]>cr[0]&&to[0]<cr[2]&&to[1]>cr[1]&&to[1]<cr[3])console.log('  (la tarjeta tapa el lugar de',type+')');
 if(mode==='drag')await drag(...from,...to);else{await click(...from);await click(...to);}
 const n=(await J('globalThis.circuitlabStudio.api.project().components.map(c=>c.type)'));say(n.includes(type),`${type} en el esquema (${n.length})`);await a.wait(1300);c=await card();console.log('  →',c?.n,c?.t);}
const pin=async(type,i)=>JSON.parse(await ev(`import('./catalog.mjs').then(m=>{const c=globalThis.circuitlabStudio.api.project().components.find(c=>c.type==='${type}'),p=m.pins(c)[${i}],s=document.getElementById('schematic'),q=new DOMPoint(p.x,p.y).matrixTransform(s.getScreenCTM());return JSON.stringify([q.x,q.y]);})`));
const join=async(t1,i,t2,j)=>{const p=await pin(t1,i),q=await pin(t2,j);if(!p||!q){say(false,`terminales ${t1}.${i} ${t2}.${j}`);return;}await click(...p);await click(...q);await a.wait(200);};
await a.wait(1200);
// The LED the wrong way round first.
await join('dc',0,'resistor',0);c=await card();say(c.checks.filter(x=>x==='done').length===1,'un cable, una marca: '+c.checks);
await join('resistor',1,'led',1);await join('led',0,'dc',1);await join('ground',0,'dc',1);await a.wait(300);c=await card();say(/revés|wrong way/.test(c.hint),'avisa que está al revés: '+c.hint.slice(0,60));say(c.n.startsWith('6'),'no avanza con el LED al revés');
await button('solve');await a.wait(1800);c=await card();say(c.n.startsWith('7'),'«Hacelo por mí» lo corrige: '+c.n+' '+c.t);
await a.page.send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',text:' ',windowsVirtualKeyCode:32});await a.page.send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});await a.wait(2600);c=await card();say(c.n.startsWith('8'),'la barra espaciadora prende: '+c.n+' '+c.t);
const led=await J("(()=>{const p=globalThis.circuitlabStudio.api.project(),e=document.querySelector('#component-layer [data-id=\"'+p.components.find(c=>c.type==='led').id+'\"] .symbol')||document.querySelector('#component-layer [data-id=\"'+p.components.find(c=>c.type==='led').id+'\"]');const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];})()");
await click(...led);await a.wait(1500);c=await card();say(c.n.startsWith('9'),'clic en el LED: '+c.n+' '+c.t);
const res=await J("(()=>{const p=globalThis.circuitlabStudio.api.project(),e=document.querySelector('#component-layer [data-id=\"'+p.components.find(c=>c.type==='resistor').id+'\"] .symbol');const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];})()");await click(...res);await a.wait(500);
const f=await at('#properties [data-property="value"]');await a.page.send('Input.dispatchMouseEvent',{type:'mousePressed',x:f[0],y:f[1],button:'left',buttons:1,clickCount:1});await a.page.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:f[0],y:f[1],button:'left',clickCount:1});await ev("document.querySelector('#properties [data-property=\"value\"]').select()");await a.page.send('Input.insertText',{text:'220'});await a.page.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});await a.page.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await a.wait(1700);c=await card();
say(await J("globalThis.circuitlabStudio.api.project().components.find(c=>c.type==='resistor').value")===220,'la resistencia pasó a 220 Ω');say(c.n.startsWith('10'),'último paso: '+c.t);await button('next');say(!(await card()),'la guía termina');
say((await J("JSON.parse(localStorage.getItem('circuitlab-guides'))")).done.includes('first'),'queda como hecha');
const kept=await J("Object.keys(localStorage).filter(k=>/project|copy/.test(k))");say(kept.some(k=>k.includes(first))||(await ev('JSON.stringify(localStorage)')).includes(first),'el circuito anterior quedó en Proyectos');
console.log(fail.length?'FALLAS '+fail.length:'TODO BIEN');await a.close();process.exit(fail.length?1:0);
