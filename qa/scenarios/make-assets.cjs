// Regenerates what is derived from the live interface: application icons from
// icon.svg, and the screenshots shown in the help.
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..','..');
module.exports=async({js,wait,size,win,shot})=>{
 const render=n=>js(`new Promise((done,fail)=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');c.width=c.height=${n};c.getContext('2d').drawImage(i,0,0,${n},${n});done(c.toDataURL('image/png').split(',')[1]);};i.onerror=fail;i.src='./icon.svg?'+Date.now();})`);
 const png={};
 for(const n of [16,24,32,48,64,128,192,256,512])png[n]=Buffer.from(await render(n),'base64');
 fs.writeFileSync(path.join(root,'dist/icon-192.png'),png[192]);
 fs.writeFileSync(path.join(root,'dist/icon-512.png'),png[512]);
 // ICO with PNG payloads, the form Windows has accepted since Vista.
 const sizes=[16,24,32,48,64,128,256],head=Buffer.alloc(6+16*sizes.length);
 head.writeUInt16LE(0,0);head.writeUInt16LE(1,2);head.writeUInt16LE(sizes.length,4);
 let offset=head.length;
 sizes.forEach((n,i)=>{
  const at=6+16*i;
  head.writeUInt8(n===256?0:n,at);head.writeUInt8(n===256?0:n,at+1);head.writeUInt16LE(1,at+4);head.writeUInt16LE(32,at+6);
  head.writeUInt32LE(png[n].length,at+8);head.writeUInt32LE(offset,at+12);
  offset+=png[n].length;
 });
 fs.writeFileSync(path.join(root,'build/icon.ico'),Buffer.concat([head,...sizes.map(n=>png[n])]));
 await size(1440,900);
 await wait(400);
 const save=async name=>{await wait(350);const image=await win.webContents.capturePage();fs.writeFileSync(path.join(root,'dist/help',name+'.png'),image.toPNG());};
 await js(`circuitlabDock.show('scope')`);
 await js(`document.getElementById('simulate-btn').click()`);
 await wait(1800);
 await js(`document.getElementById('simulate-btn').click()`);
 await wait(300);
 await save('editor');
 await js(`document.querySelector('.workbench').classList.add('dock-full')`);
 await wait(500);
 await save('instruments');
 return {ico:offset,png:Object.keys(png).length};
};
