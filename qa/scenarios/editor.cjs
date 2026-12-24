// Real pointer and keyboard input through the group-selection layer.
module.exports=async({js,shot,click,drag,key,wait,mouse})=>{
 const out={};
 const state=()=>js(`(()=>{const s=globalThis.circuitlabStudio;return {group:s.group.size,marked:document.querySelectorAll('.multi-selected').length,comps:document.querySelectorAll('#component-layer [data-id]').length,wires:document.querySelectorAll('#wire-layer [data-wire]').length,undo:!document.getElementById('undo-btn').disabled};})()`);
 const rect=sel=>js(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
 // marquee over everything
 await drag(300,180,1420,860);
 out.afterBox=await state();await shot('10-marquee');
 // group move
 const first=await js(`(()=>{const el=document.querySelector('#component-layer [data-id] [data-component-hit]');const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
 const before=await js(`document.querySelector('#component-layer [data-id] g').getAttribute('transform')`);
 await drag(first.x,first.y,first.x-120,first.y-60);
 out.moved=[before,await js(`document.querySelector('#component-layer [data-id] g').getAttribute('transform')`)];
 out.afterMove=await state();await shot('11-grupo-movido');
 // delete group then undo
 await key('Delete');out.afterDelete=await state();await wait(150);await shot('12-vacio');
 await key('z',['control']);await wait(200);out.afterUndo=await state();
 // select all + duplicate
 await js("document.getElementById('schematic').focus()");
 await key('a',['control']);out.selectAll=await state();
 await key('d',['control']);await wait(200);out.afterDuplicate=await state();
 await key('z',['control']);await wait(200);
 await click(350,200);out.cleared=await state();
 // context menu
 const r=await rect('#component-layer [data-id] [data-component-hit]');
 mouse('mouseMove',r.x,r.y);mouse('mouseDown',r.x,r.y,{button:'right'});mouse('mouseUp',r.x,r.y,{button:'right'});await wait(150);
 out.menu=await js(`[...document.querySelectorAll('#context-menu button')].map(b=>b.innerText.replace(/\\n/g,' '))`);await shot('13-menu');
 await key('Escape');out.menuClosed=await js(`document.getElementById('context-menu').hidden`);
 // palette
 await key('k',['control']);await wait(120);
 await js(`(()=>{const i=document.getElementById('palette-input');i.value='transis';i.dispatchEvent(new Event('input'));})()`);await wait(100);await shot('14-paleta');
 out.palette=await js(`[...document.querySelectorAll('#palette-list button')].slice(0,5).map(b=>b.innerText)`);
 await key('Escape');await wait(100);
 // drag from library
 const card=await rect('#component-list [data-component="capacitor"]');
 const n0=(await state()).comps;
 await drag(card.x,card.y,900,300);await wait(150);out.dropped=[n0,(await state()).comps];
 // simulate and hover
 await js("document.getElementById('simulation-playback').value='single';document.getElementById('simulate-btn').click()");await wait(700);
 const wire=await js(`(()=>{const p=document.querySelector('#wire-layer .wire').getBoundingClientRect();return {x:p.x+p.width/2,y:p.y+p.height/2}})()`);
 mouse('mouseMove',wire.x,wire.y);await wait(200);mouse('mouseMove',wire.x+1,wire.y);await wait(200);
 out.tip=await js(`document.getElementById('probe-tip').innerText`);
 out.stroke=await js(`[...document.querySelectorAll('#wire-layer .wire')].map(p=>p.style.stroke).slice(0,3)`);
 await shot('15-tension');
 await js("document.getElementById('theme-toggle').click()");await wait(200);await shot('16-oscuro');
 await js("document.getElementById('theme-toggle').click()");
 // rule check
 await js("document.getElementById('erc-btn').click()");await wait(200);out.review=await js(`document.getElementById('dialog-content').innerText`);await shot('17-verificar');
 await js("document.getElementById('dialog').close()");
 return out;
};
