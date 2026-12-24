// Visual QA driver: runs a scenario against the real renderer in Electron.
//   node_modules/electron/dist/electron.exe qa/visual-driver.cjs <scenario.cjs> [outDir]
// A scenario exports async ({js, shot, click, drag, key, wait, size}) => result.
'use strict';
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const scenarioPath=path.resolve(process.argv[2]);
const outDir=path.resolve(process.argv[3]||path.join(__dirname,'visual'));
fs.mkdirSync(outDir,{recursive:true});
app.setPath('userData',path.join(outDir,'.profile'));
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
 const win=new BrowserWindow({width:1440,height:900,show:false,useContentSize:true,webPreferences:{backgroundThrottling:false,offscreen:true}});win.webContents.setFrameRate(30);
 const errors=[];
 win.webContents.on('console-message',(event)=>{if(event.level==='error'||event.level===3)errors.push(event.message);});
 await win.webContents.session.clearStorageData({storages:['localstorage','serviceworkers','cachestorage']});
 await win.loadURL(process.env.QA_URL||'http://127.0.0.1:4173/');
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 await wait(700);
 const wc=win.webContents;
 const js=code=>wc.executeJavaScript(code);
 const shot=async name=>{await wait(250);const image=await wc.capturePage();fs.writeFileSync(path.join(outDir,name+'.png'),image.toPNG());};
 const mouse=(type,x,y,extra={})=>wc.sendInputEvent({type,x,y,button:'left',clickCount:1,...extra});
 const click=async(x,y,extra={})=>{mouse('mouseMove',x,y);mouse('mouseDown',x,y,extra);await wait(30);mouse('mouseUp',x,y,extra);await wait(60);};
 const drag=async(x1,y1,x2,y2,steps=8)=>{mouse('mouseMove',x1,y1);mouse('mouseDown',x1,y1);await wait(30);for(let i=1;i<=steps;i++){mouse('mouseMove',x1+(x2-x1)*i/steps,y1+(y2-y1)*i/steps,{modifiers:['leftButtonDown']});await wait(16);}mouse('mouseUp',x2,y2);await wait(80);};
 const key=async(keyCode,modifiers=[])=>{wc.sendInputEvent({type:'keyDown',keyCode,modifiers});wc.sendInputEvent({type:'char',keyCode,modifiers});wc.sendInputEvent({type:'keyUp',keyCode,modifiers});await wait(60);};
 const size=async(w,h)=>{win.setContentSize(w,h);await wait(200);};
 const printShot=async name=>{const dbg=wc.debugger;dbg.attach('1.3');await dbg.sendCommand('Emulation.setEmulatedMedia',{media:'print'});win.setContentSize(1123,794);await wait(500);await shot(name);await dbg.sendCommand('Emulation.setEmulatedMedia',{media:''});dbg.detach();};
 const pdf=async name=>{const data=await wc.printToPDF({printBackground:true,landscape:true,pageSize:'A4',margins:{marginType:'none'}});fs.writeFileSync(path.join(outDir,name+'.pdf'),data);};
 let result,failure=null;
 try{result=await require(scenarioPath)({js,shot,click,drag,key,wait,size,win,mouse,pdf,printShot});}catch(error){failure=String(error.stack||error);}
 console.log(JSON.stringify({result,failure,errors:errors.slice(0,20)},null,1));
 app.exit(failure?1:0);
});
