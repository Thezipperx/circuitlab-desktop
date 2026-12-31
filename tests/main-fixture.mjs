// The desktop process of CircuitLab Studio, whole, over an Electron that is made here: its handlers, its menu, its second
// instances and its files are the real ones; the window, the dialogs and the screen are not.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),Module=require('node:module'),MAIN=require.resolve('../desktop/main.cjs'),URL_='circuitlab://app/';

// Nothing here waits for a fixed time: every request that reaches the desktop process is counted, and a step is over when
// all of them have been answered and nobody has asked for more for a few turns of the loop.
/** `argv` is what comes after the program; `answers` are what the dialogs give back, in order: a file, or null to cancel. */
export async function mainProcess({argv=[],answers=[],messages=[],preferences=null,locale='es-AR',before:prepare=null}={}){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'clab-main-')),handlers=new Map(),asked=[],sent=[],listeners=[],windows=[],app=new EventEmitter(),given=['electron','.','--user-data-dir='+profile,...argv];let menu=[],software=false,quits=0,busy=0,turns=0;
 prepare?.(profile);if(preferences!==null)fs.writeFileSync(path.join(profile,'preferences.json'),preferences);
 const option=name=>given.find(a=>a===('--'+name)||a.startsWith('--'+name+'=')),value=name=>option(name)?.split('=').slice(1).join('=')||'';
 Object.assign(app,{commandLine:{hasSwitch:n=>!!option(n),getSwitchValue:value,appendSwitch(){}},getPath:()=>profile,setPath(){},setAppUserModelId(){},setName(){},getVersion:()=>'9.9.9',isPackaged:false,requestSingleInstanceLock:()=>true,whenReady:()=>Promise.resolve(),quit:()=>{quits++;},disableHardwareAcceleration:()=>{software=true;},exit(){},getLocale:()=>locale});
 class BrowserWindow extends EventEmitter{
  constructor(options){super();this.options=options;this.shown=false;this.title='';windows.push(this);const web=this.webContents=Object.assign(new EventEmitter(),{mainFrame:{url:URL_},session:new EventEmitter(),getURL:()=>URL_,isDestroyed:()=>false,setWindowOpenHandler(){},send:(channel,data)=>{sent.push([channel,data]);for(const fn of listeners)fn(channel,data);},executeJavaScript:async()=>false,printToPDF:async()=>Buffer.from('%PDF'),undo(){},redo(){}});web.session.setPermissionRequestHandler=()=>{};}
  async loadURL(){this.emit('ready-to-show');}show(){this.shown=true;this.emit('show');}focus(){}isVisible(){return this.shown;}isDestroyed(){return false;}isMinimized(){return false;}restore(){}maximize(){}isMaximized(){return false;}setTitle(t){this.title=t;}setDocumentEdited(){}setRepresentedFilename(){}getNormalBounds(){return {x:0,y:0,width:1400,height:900};}setContentSize(){}close(){}setAppDetails(){}
 }
 const next=kind=>{const v=answers.shift();asked.push([kind,v??null]);return v;},defaults=new EventEmitter();Object.assign(defaults,{setPermissionRequestHandler(){},setPermissionCheckHandler(){},clearStorageData:async()=>{}});
 const electron={app,BrowserWindow,Menu:{buildFromTemplate:t=>(menu=t),setApplicationMenu(){}},ipcMain:{handle:(channel,fn)=>handlers.set(channel,fn)},protocol:{registerSchemesAsPrivileged(){},handle(){}},shell:{openExternal:async()=>{}},session:{defaultSession:defaults},screen:{getPrimaryDisplay:()=>({workArea:{x:0,y:0,width:1920,height:1040}}),getAllDisplays:()=>[{workArea:{x:0,y:0,width:1920,height:1040}}]},
  dialog:{showOpenDialog:async(_w,o)=>{const v=next(o.title);return {canceled:!v,filePaths:v?[v]:[]};},showSaveDialog:async(_w,o)=>{const v=next(o.title);return {canceled:!v,filePath:v||undefined};},showMessageBox:async(_w,o)=>{asked.push([o.message,messages[0]??null]);return {response:messages.shift()??1};},showErrorBox(){}}};
 const load=Module._load,before=process.argv;process.argv=given;Module._load=function(request,...rest){return request==='electron'?electron:load.call(this,request,...rest);};
 try{delete require.cache[MAIN];require(MAIN);}finally{Module._load=load;process.argv=before;}
 for(let n=0;n<2000&&!(windows[0]&&handlers.size);n++)await new Promise(r=>setTimeout(r,5));
 const window=windows[0],invoke=async(channel,data)=>{busy++;try{await null;return await handlers.get(channel)({sender:window.webContents,senderFrame:window.webContents.mainFrame},data);}finally{busy--;turns++;}},items=list=>list.flatMap(i=>[i,...(Array.isArray(i.submenu)?items(i.submenu):[])]);
 /** What the page of the program receives as `circuitlabDesktop`. */
 const api={language:v=>invoke('circuitlab:language',v??null),hardwareAcceleration:v=>invoke('circuitlab:hardware-acceleration',typeof v==='boolean'?v:null),allowAssistant:v=>invoke('circuitlab:assistant-allow',v===true),openProject:g=>invoke('circuitlab:open-project',g===true),saveProject:v=>invoke('circuitlab:save-project',v),exportFile:v=>invoke('circuitlab:export-file',v),openKicad:g=>invoke('circuitlab:open-kicad',g===true),setDocument:v=>invoke('circuitlab:set-document',v),signalReady:()=>invoke('circuitlab:ready'),onCommand:fn=>{listeners.push((channel,data)=>{if(channel==='circuitlab:command')fn(data);});return ()=>{};}};
 const turn=()=>new Promise(r=>setImmediate(r)),settle=async()=>{for(let quiet=0,seen=turns;quiet<8;){await turn();if(busy||seen!==turns){quiet=0;seen=turns;}else quiet++;}};
 return {api,invoke,menu:()=>items(menu).map(i=>i.label).filter(Boolean),asked,sent,window,answers,messages,settle,profile,quits:()=>quits,software:()=>software,press:async label=>{const item=items(menu).find(i=>i.label===label);if(!item)throw Error('No está en el menú: '+label);item.click();await settle();},
  /** Another instance that finds this one open: its arguments, its folder and where it waits for the answer to a plan. */
  second:async(...more)=>{const {folder,ticket}=typeof more.at(-1)==='string'?{}:more.pop();app.emit('second-instance',{},['electron','.',...more.flat()],folder||process.cwd(),ticket?{ticket}:{});await settle();},channel:()=>{try{return JSON.parse(fs.readFileSync(path.join(profile,'automation.json'),'utf8'));}catch{return null;}},close:()=>{app.emit('will-quit',{preventDefault(){}});}};
}
