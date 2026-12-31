'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, screen, session, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');
const { APP_URL, PROJECT_LIMIT, MIME_TYPES, CONTENT_SECURITY_POLICY, isAppURL,
  isAllowedExternalURL, insideDirectory, assetPath, safeFilename, exportOptions, readProjectFile, atomicWrite } = require('./security.cjs');
const { createAutomation } = require('./automation.cjs');
const { serverFor, installedAt, clientsFor, keepHelper } = require('./assistant.cjs');
const { revealWhenReady } = require('./reveal.cjs');
const { createUpdates } = require('./updates.cjs');
const { say, speak, translated, languageOf, current } = require('./speech.cjs');

// --mcp: an assistant talks to CircuitLab Studio over stdin and stdout. The window process cannot
// read a pipe on Windows, so the same executable starts again as plain Node with the same
// streams, runs the MCP server and this process leaves with its exit code.
const mcpScript = () => { const file = path.join(__dirname, 'mcp.cjs'), unpacked = file.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'); return unpacked !== file && require('node:fs').existsSync(unpacked) ? unpacked : file; };
if (process.argv.includes('--mcp')) {
  // Outside Windows this very process becomes the server, so it needs no screen and leaves nothing in between.
  if (process.platform !== 'win32') try { process.execve(process.execPath, [process.execPath, mcpScript()], { ...process.env, ELECTRON_RUN_AS_NODE: '1' }); } catch { /* An older Electron: as on Windows. */ }
  const child = require('node:child_process').spawn(process.execPath, [mcpScript()], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true });
  child.on('exit', code => app.exit(code ?? 0));
  child.on('error', () => app.exit(1));
  return;
}

const smokeArgument = process.argv.find(value => value.startsWith('--smoke-test='));
const smokePath = smokeArgument ? path.resolve(smokeArgument.slice('--smoke-test='.length)) : null;
const distRoot = path.resolve(__dirname, '..', 'dist');
// --user-data-dir is honoured so that tests never run on the profile of the person using the app.
const chosenProfile = app.commandLine.getSwitchValue('user-data-dir');
const profileRoot = smokePath ? path.join(path.dirname(smokePath), '.smoke-profile') : chosenProfile ? path.resolve(chosenProfile) : path.join(app.getPath('appData'), 'CircuitLab Desktop');
app.setPath('userData', profileRoot);
// What the person chose for the program itself. Whether the window uses the graphics card is settled before Electron is ready.
const preferencesPath = path.join(profileRoot, 'preferences.json');
let preferences = {};
try { const value = JSON.parse(require('node:fs').readFileSync(preferencesPath, 'utf8')); if (value && typeof value === 'object' && !Array.isArray(value)) preferences = value; } catch { /* None yet, or one that cannot be read: everything as it comes. */ }
// Each change waits for the one before to be written, so that the last one is what stays.
let choices = Promise.resolve();
function prefer(change) {
  const answer = choices.then(async () => { const next = { ...preferences, ...change }; await atomicWrite(preferencesPath, JSON.stringify(next)); preferences = next; });
  choices = answer.catch(() => {});
  return answer;
}
// Who was already using it before there was a choice keeps the Spanish that they had, whatever the system says.
if (preferences.language === undefined && !smokePath && require('node:fs').existsSync(path.join(profileRoot, 'Local Storage'))) { preferences = { ...preferences, language: 'es' }; void prefer({ language: 'es' }).catch(() => {}); }
const accelerationWanted = () => preferences.hardwareAcceleration !== false;
const accelerationActive = accelerationWanted();
if (!accelerationActive) app.disableHardwareAcceleration();
// The taskbar takes the icon and the name from the shortcut that has this same identifier: one of its own keeps
// an old installation from lending it theirs.
const appId = 'ar.circuitlab.studio';
app.setAppUserModelId(appId);
app.setName('CircuitLab Studio');
protocol.registerSchemesAsPrivileged([{ scheme: 'circuitlab', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }]);

// Automation is opt-in: --automation opens a local server, --automation-script runs a
// list of commands and quits, --hidden keeps the window out of sight while it works.
const switchValue = name => app.commandLine.hasSwitch(name) ? app.commandLine.getSwitchValue(name) : null;
const automationScript = smokePath ? null : switchValue('automation-script') || null;
// Windows slows down a window that another one covers, and a long calculation then takes several times
// longer. Being covered no longer counts as being hidden; minimizing still pauses the live mode.
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
const automationServer = !smokePath && (app.commandLine.hasSwitch('automation') || app.commandLine.hasSwitch('automation-port'));
const startHidden = !smokePath && app.commandLine.hasSwitch('hidden');

let mainWindow = null;
let ready = false;
let activePath = null, turn = 0; // `turn` changes when another circuit takes the place of the one on screen
// The files that were chosen in this session, in a dialog or by a command. When the history goes back to the circuit of
// one of them, the page asks for it to be the file of the window again; it cannot ask for any other.
const knownFiles = new Set();
const useFile = file => { activePath = file; if (file) knownFiles.add(file); };
// A file given when starting: a KiCad schematic, or a circuit of ours. The desktops of Linux hand it over as an address.
const fileIn = (list, pattern) => { const found = list.slice(1).find(value => pattern.test(value) && !value.startsWith('-')); if (!found) return null; try { return /^file:\/\//i.test(found) ? fileURLToPath(found) : found; } catch { return null; } };
let pendingKicad = fileIn(process.argv, /\.kicad_(pro|sch)$/i);
let pendingProject = pendingKicad ? null : fileIn(process.argv, /\.circuitlab$/i);
let documentState = { name: 'CircuitLab Studio', dirty: false };
let closePending = false;
let closeDialog = false;
let allowClose = false;
let dialogBusy = false;
let crashes = [], recovered = null, waiting = null;
let boundsTimer;
// The page says when it is ready, and says it again if it had to be opened again.
let readyResolve, rendererReady;
const awaitPage = () => { rendererReady = new Promise(resolve => { readyResolve = resolve; }); };
awaitPage();
const smokeErrors = [];
let shownBy = null;
const projectValidation = import(pathToFileURL(path.join(distRoot, 'project.mjs')).href);

// A plan for a window that is already open runs there. Whoever gave it waits here for the answer, which comes in a file of
// the profile with the name of this process.
const ticket = automationScript ? path.join(profileRoot, `guion-${process.pid}.json`) : null;
const given = (argv, name) => argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
if (!app.requestSingleInstanceLock(ticket ? { ticket } : {})) { if (ticket) void waitForPlan(ticket); else app.quit(); }
else {
  app.on('second-instance', (_event, argv, folder, more) => {
    // An assistant starting CircuitLab Studio with --automation while it is open gets this window, unless
    // the person told them to stay out.
    const plan = given(argv, 'automation-script');
    if (plan) { void runPlan(path.resolve(folder, plan), given(argv, 'automation-out'), folder, more?.ticket); return; }
    const wanted = given(argv, 'automation-port');
    if (argv.includes('--automation') || wanted !== undefined) { if (!assistantRefused) void openAutomation(Number(wanted) || 0); return; }
    if (!mainWindow) return;
    const kicad = fileIn(argv, /\.kicad_(pro|sch)$/i), project = kicad ? null : fileIn(argv, /\.circuitlab$/i);
    if (kicad) pendingKicad = path.resolve(folder, kicad); else if (project) pendingProject = path.resolve(folder, project);
    if (kicad || project) rendererReady.then(() => command(kicad ? 'open-kicad-given' : 'open-given')).catch(() => {});
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  app.whenReady().then(start).catch(async error => {
    if (smokePath) await finishSmoke({ ok: false, error: error.message });
    else { dialog.showErrorBox(say('CircuitLab Studio no pudo iniciarse'), error.message); app.exit(1); }
  });
}

app.on('window-all-closed', () => app.quit());

function trustedSender(event) {
  return mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame && isAppURL(event.senderFrame.url);
}

function handle(channel, action) {
  ipcMain.handle(channel, (event, value) => {
    if (!trustedSender(event)) throw Error(say('La solicitud no proviene de CircuitLab Studio.'));
    return action(value);
  });
}

function command(name) {
  if (!ready || !mainWindow || mainWindow.isDestroyed() || dialogBusy || closePending) return;
  const web = mainWindow.webContents;
  if (['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].includes(name)) {
    // Native editing handles clipboard permissions correctly for text fields;
    // the same shortcuts edit circuit components when the canvas has focus.
    void web.executeJavaScript("Boolean(document.activeElement?.matches('input,textarea,[contenteditable=\"true\"]'))")
      .then(editingText => { if (!web.isDestroyed()) { if (editingText) web[name](); else web.send('circuitlab:command', name); } }).catch(() => {});
  } else web.send('circuitlab:command', name);
}

async function withDialog(action) {
  if (dialogBusy) return null;
  dialogBusy = true;
  try { return await action(); } finally { dialogBusy = false; }
}

async function validateProjectContent(content) {
  if (typeof content !== 'string' || Buffer.byteLength(content, 'utf8') > PROJECT_LIMIT) throw Error(say('El archivo de proyecto supera 96 MB o no es válido.'));
  let parsed;
  try { parsed = JSON.parse(content); } catch { throw Error(say('El archivo no contiene un proyecto JSON válido.')); }
  const { validateProject } = await projectValidation;
  validateProject(parsed);
  return content;
}

// A KiCad schematic as the editor receives it: the main sheet and every one it references, each with its folder as seen
// from the main one. Two folders may have a sheet of the same name. One that is not there is told by the editor.
async function readKicadBundle(file) {
  const base = file.replace(/\.kicad_(pro|sch|pcb)$/i, ''), name = path.basename(base);
  const read = async target => { try { return await readProjectFile(target); } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; } };
  const bundle = { name, sheets: [] }, root = path.dirname(path.resolve(base));
  const seen = new Set();
  const visit = async target => {
    const key = path.resolve(target);
    if (seen.has(key) || seen.size > 200) return;
    seen.add(key);
    const text = await read(key);
    if (!text) return;
    bundle.sheets.push({ name: path.relative(root, key).replaceAll('\\', '/'), text });
    for (const match of text.matchAll(/\(property "Sheet ?file" "([^"]+)"/g)) {
      const named = match[1].replaceAll('\\\\', '/').replaceAll('\\', '/'), own = named.replace(/^\$[{(]KIPRJMOD[)}]\//, '');
      await visit(path.resolve(own === named ? path.dirname(key) : root, own));
    }
  };
  await visit(base + '.kicad_sch');
  // The board of the same project gives the measures of its tracks. A file that is too large or cannot be read is not a reason to stop.
  const board = await read(base + '.kicad_pcb').catch(() => undefined);
  if (board) bundle.board = { name: name + '.kicad_pcb', text: board };
  return bundle;
}

/** Whether the dialog asks on its own before a file is replaced. On Linux only those of the desktop do, which Electron uses
 * when its portal is version 3, or the one given in its switch, or later; the ones that it draws otherwise give the file back without a word
 * (https://github.com/electron/electron/issues/56118). */
let asks = null;
const dialogAsks = () => asks ??= process.platform !== 'linux' ? Promise.resolve(true) : new Promise(resolve => require('node:child_process').execFile('gdbus',
  ['call', '--session', '--timeout', '3', '--dest', 'org.freedesktop.portal.Desktop', '--object-path', '/org/freedesktop/portal/desktop', '--method', 'org.freedesktop.DBus.Properties.Get', 'org.freedesktop.portal.FileChooser', 'version'],
  { timeout: 5000 }, (error, text) => resolve(!error && Number(/uint32 (\d+)/.exec(text)?.[1]) >= (Number(app.commandLine.getSwitchValue('xdg-portal-required-version')) || 3))));

/** Where to write what was chosen in a dialog. On Linux a name comes back as it was typed, without its extension, and
 * then nobody has asked whether that file exists. */
async function chosenFile(selected, pattern, extension) {
  if (selected.canceled || !selected.filePath) return null;
  const whole = pattern.test(selected.filePath), file = whole ? selected.filePath : selected.filePath + '.' + extension;
  if (!await fs.access(file).then(() => true, () => false) || whole && await dialogAsks()) return file;
  const { response } = await dialog.showMessageBox(mainWindow, { type: 'question', title: say('Reemplazar el archivo'), message: say('Ya existe «') + path.basename(file) + say('». ¿Querés reemplazarlo?'), buttons: [say('Reemplazar'), say('Cancelar')], defaultId: 1, cancelId: 1, noLink: true });
  return response === 0 ? file : null;
}

function updateTitle() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setTitle((documentState.dirty ? '● ' : '') + documentState.name + ' — CircuitLab Studio');
  mainWindow.setDocumentEdited(documentState.dirty);
}

function installIPC() {
  handle('circuitlab:get-info', () => ({ name: 'CircuitLab Studio', version: app.getVersion(), platform: process.platform, packaged: app.isPackaged }));
  handle('circuitlab:ready', () => { ready = true; readyResolve(); tellAssistant(); return true; });
  // What was on screen when the window failed: its file and whether it had changes. It is told once.
  handle('circuitlab:recovered', () => { const value = recovered; recovered = null; return value; });
  handle('circuitlab:set-document', value => {
    if (!value || typeof value !== 'object' || typeof value.name !== 'string' || value.name.length > 200 || typeof value.dirty !== 'boolean') throw Error(say('Estado de proyecto inválido.'));
    documentState = { name: value.name.replace(/[\x00-\x1f]/g, ' ').trim() || say('Circuito sin título'), dirty: value.dirty };
    if (value.resetPath === true || value.path !== undefined) {
      turn++;
      activePath = value.resetPath !== true && knownFiles.has(value.path) ? value.path : null;
    }
    updateTitle();
    if (closePending && value.closeReady === true) {
      closePending = false;
      if (!documentState.dirty) { allowClose = true; setImmediate(() => mainWindow?.close()); }
    }
    return true;
  });
  // What the system handed over is opened only when it is asked for: whoever says no to it keeps nothing pending.
  handle('circuitlab:open-project', asked => withDialog(async () => {
    const given = asked === true ? pendingProject : null; pendingProject = null;
    if (asked === true && !given) return null;
    const result = given ? { canceled: false, filePaths: [path.resolve(given)] } : await dialog.showOpenDialog(mainWindow, { title: say('Abrir circuito'), properties: ['openFile'], filters: [{ name: say('Proyectos de CircuitLab Studio'), extensions: ['circuitlab', 'json'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    const filePath = result.filePaths[0];
    const content = await validateProjectContent(await readProjectFile(filePath));
    useFile(filePath);
    return { content, path: filePath, name: path.basename(filePath) };
  }));
  handle('circuitlab:save-project', value => withDialog(async () => {
    // The circuit that is being saved is the one of now, whatever comes to the screen while its file is chosen and written.
    const here = turn, own = activePath;
    if (!value || typeof value !== 'object' || (value.saveAs !== undefined && typeof value.saveAs !== 'boolean')) throw Error(say('Solicitud de guardado inválida.'));
    const content = await validateProjectContent(value.content);
    let target = own;
    if (!target || value.saveAs) {
      let filename = safeFilename(value.suggestedName, 'circuito.circuitlab');
      if (!/\.(circuitlab|json)$/i.test(filename)) filename += '.circuitlab';
      const selected = await dialog.showSaveDialog(mainWindow, { title: value.saveAs ? say('Guardar circuito como') : say('Guardar circuito'), defaultPath: target || path.join(app.getPath('documents'), filename), filters: [{ name: say('Proyecto de CircuitLab Studio'), extensions: ['circuitlab'] }, { name: say('Proyecto JSON'), extensions: ['json'] }], properties: ['showOverwriteConfirmation', 'createDirectory'] });
      target = await chosenFile(selected, /\.(circuitlab|json)$/i, 'circuitlab');
      if (!target) return null;
    }
    await atomicWrite(target, content);
    if (here === turn) useFile(target); else knownFiles.add(target);
    return { path: target, name: path.basename(target) };
  }));
  handle('circuitlab:export-pdf', value => withDialog(async () => {
    const name = safeFilename(value?.suggestedName, 'circuito.pdf');
    const selected = await dialog.showSaveDialog(mainWindow, { title: say('Exportar PDF'), defaultPath: path.join(activePath ? path.dirname(activePath) : app.getPath('documents'), name), filters: [{ name: 'PDF', extensions: ['pdf'] }], properties: ['showOverwriteConfirmation', 'createDirectory'] }), target = await chosenFile(selected, /\.pdf$/i, 'pdf');
    if (!target) return null;
    const content = await mainWindow.webContents.printToPDF({ printBackground: true, landscape: true, pageSize: 'A4', margins: { marginType: 'none' } });
    await atomicWrite(target, content);
    return { path: target, name: path.basename(target) };
  }));
  handle('circuitlab:open-kicad', asked => withDialog(async () => {
    const given = asked === true ? pendingKicad : null; pendingKicad = null;
    if (asked === true && !given) return null;
    const chosen = given ? { canceled: false, filePaths: [path.resolve(given)] } : await dialog.showOpenDialog(mainWindow, { title: say('Abrir esquema de KiCad'), properties: ['openFile'], filters: [{ name: say('Esquema de KiCad'), extensions: ['kicad_sch', 'kicad_pro', 'kicad_pcb'] }] });
    const { canceled, filePaths } = chosen;
    if (canceled || !filePaths[0]) return null;
    return readKicadBundle(filePaths[0]);
  }));
  handle('circuitlab:open-board', () => withDialog(async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, { title: say('Elegir la placa de KiCad'), properties: ['openFile'], filters: [{ name: say('Placa de KiCad'), extensions: ['kicad_pcb'] }] });
    return canceled || !filePaths[0] ? null : { name: path.basename(filePaths[0]), text: await readProjectFile(filePaths[0]) };
  }));
  handle('circuitlab:export-file', value => withDialog(async () => {
    const { name, extension, extensions, content } = exportOptions(value);
    const selected = await dialog.showSaveDialog(mainWindow, { title: say('Exportar archivo'), defaultPath: path.join(activePath ? path.dirname(activePath) : app.getPath('documents'), name), filters: [{ name: say('Archivo ') + extension.toUpperCase(), extensions }], properties: ['showOverwriteConfirmation', 'createDirectory'] }), target = await chosenFile(selected, new RegExp('\\.(?:' + extensions.join('|') + ')$', 'i'), extension);
    if (!target) return null;
    await atomicWrite(target, content);
    return { path: target, name: path.basename(target) };
  }));
  // With a boolean it changes what is wanted, from the next start on; `active` is how this window was opened.
  // The window opens again in the other language, with the same circuit and the same file.
  handle('circuitlab:language', async value => {
    if (!['auto', 'es', 'en'].includes(value)) return { chosen: preferences.language ?? 'auto', active: current() };
    await prefer({ language: value === 'auto' ? undefined : value });
    const before = current(); speak(languageOf(preferences.language, app.getLocale()));
    if (current() !== before) { served.clear(); installMenu(); setImmediate(() => void reopen()); }
    return { chosen: value, active: current() };
  });
  handle('circuitlab:hardware-acceleration', async value => {
    if (typeof value === 'boolean') await prefer({ hardwareAcceleration: value }); else await choices;
    return { wanted: accelerationWanted(), active: accelerationActive };
  });
  // A newer version of the program: whether to look for one, and what is known of the last one.
  handle('circuitlab:updates', async value => {
    if (typeof value === 'boolean') return updates.choose(value);
    if (value === 'check') return updates.check();
    if (value === 'skip') return updates.skip();
    if (value === 'open') updates.open();
    return updates.state();
  });
  handle('circuitlab:assistant-setup', assistantSetup);
  handle('circuitlab:assistant-allow', async allowed => {
    assistantRefused = !allowed;
    if (allowed) { if (!automation) await startAutomation(); } else { const closing = automation; automation = null; await closing?.stop({ refuse: true }); }
    tellAssistant();
    return assistantState();
  });
}

// What an assistant such as Claude needs in its configuration to drive this CircuitLab Studio.
async function assistantSetup() {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  const node = !!portable && await new Promise(resolve => require('node:child_process').execFile('node', ['--version'], { timeout: 4000, windowsHide: true }, (error, text) => resolve(!error && Number(/^v(\d+)/.exec(text)?.[1]) >= 18)));
  const helper = portable ? await keepHelper({ fs, folder: profileRoot, from: path.dirname(mcpScript()), version: app.getVersion() }).catch(() => null) : null;
  const server = serverFor({ platform: process.platform, execPath: process.execPath, script: mcpScript(), env: process.env, packaged: app.isPackaged, installed: process.platform === 'linux' ? await installedAt(process.env) : null, helper, node });
  return { ...assistantState(), portable: !!portable, clients: server.needs ? [] : clientsFor(server, process.platform), ...(server.needs ? { needs: server.needs } : {}) };
}
// The window says when an assistant is working in it, and lets the person send it away.
let automation = null, assistantRefused = false, assistantSeen = false;
const assistantState = () => ({ on: !!automation, refused: assistantRefused, seen: assistantSeen, ...(automation?.state() || {}) });
function tellAssistant() { if (ready && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('circuitlab:assistant', assistantState()); }

function installMenu() {
  const item = (label, name, accelerator) => ({ label, accelerator, click: () => command(name) });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: say('&Archivo'), submenu: [item(say('Nuevo circuito'), 'new', 'CmdOrCtrl+N'), item(say('Abrir…'), 'open', 'CmdOrCtrl+O'), item(say('Abrir esquema de KiCad…'), 'open-kicad'), { type: 'separator' }, item(say('Guardar'), 'save', 'CmdOrCtrl+S'), item(say('Guardar como…'), 'save-as', 'CmdOrCtrl+Shift+S'), item(say('Exportar…'), 'export', 'CmdOrCtrl+E'), { type: 'separator' }, { label: say('Salir'), accelerator: process.platform === 'win32' ? 'Alt+F4' : 'CmdOrCtrl+Q', click: () => mainWindow?.close() }] },
    { label: say('&Edición'), submenu: [item(say('Deshacer'), 'undo', 'CmdOrCtrl+Z'), item(say('Rehacer'), 'redo', 'CmdOrCtrl+Y'), { ...item(say('Rehacer'), 'redo', 'CmdOrCtrl+Shift+Z'), visible: false }, { type: 'separator' }, item(say('Cortar'), 'cut', 'CmdOrCtrl+X'), item(say('Copiar'), 'copy', 'CmdOrCtrl+C'), item(say('Pegar'), 'paste', 'CmdOrCtrl+V'), item(say('Seleccionar todo'), 'selectAll', 'CmdOrCtrl+A')] },
    { label: say('&Ver'), submenu: [item(say('Buscar comandos'), 'palette', 'CmdOrCtrl+K'), { type: 'separator' }, item(say('Osciloscopio'), 'scope', 'CmdOrCtrl+Shift+O'), item(say('Análisis'), 'analysis', 'CmdOrCtrl+Shift+A'), { type: 'separator' }, item(say('Ajustes…'), 'settings', 'CmdOrCtrl+,'), { type: 'separator' }, { role: 'resetZoom', label: say('Tamaño normal de la interfaz') }, { role: 'zoomIn', label: say('Aumentar interfaz') }, { role: 'zoomOut', label: say('Reducir interfaz') }, { type: 'separator' }, { role: 'togglefullscreen', label: say('Pantalla completa') }] },
    { label: say('&Simulación'), submenu: [item(say('Iniciar / pausar'), 'simulate', 'F5')] },
    { label: say('A&yuda'), submenu: [item(say('Guía de CircuitLab Studio'), 'help', 'F1'), item(say('Circuitos de ejemplo'), 'examples'), { type: 'separator' }, item(say('Conectar un asistente (MCP)…'), 'assistant'), { type: 'separator' }, { label: say('Acerca de CircuitLab Studio'), click: () => dialog.showMessageBox(mainWindow, { type: 'info', title: 'CircuitLab Studio', message: 'CircuitLab Studio', detail: say('Versión ') + app.getVersion() + say('\nDiseñá, simulá y explorá tus circuitos sin conexión.'), buttons: [say('Cerrar')] }) }] },
  ]));
}

const served = new Map();
async function serveBundle() {
  const root = await fs.realpath(distRoot);
  const cache = served;
  protocol.handle('circuitlab', async request => {
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(say('Método no permitido'), { status: 405 });
    const target = assetPath(distRoot, request.url);
    if (!target) return new Response(say('Recurso no permitido'), { status: 403 });
    try {
      let bytes = cache.get(target);
      if (!bytes) {
        // The pictures of the help show the window: each language has its own, editor.en.png for editor.png.
        const own = target.endsWith('.png') && current() !== 'es' ? await fs.realpath(target.replace(/\.png$/, `.${current()}.png`)).catch(() => null) : null;
        const real = own || await fs.realpath(target);
        if (!insideDirectory(root, real)) return new Response(say('Recurso no permitido'), { status: 403 });
        bytes = translated(path.relative(distRoot, target).replaceAll(path.sep, '/'), await fs.readFile(real));
        cache.set(target, bytes);
      }
      return new Response(request.method === 'HEAD' ? null : bytes, { headers: {
        'Content-Type': MIME_TYPES[path.extname(target).toLowerCase()],
        'Content-Security-Policy': CONTENT_SECURITY_POLICY,
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
      } });
    } catch { return new Response(say('Recurso no encontrado'), { status: 404 }); }
  });
}

async function restoredBounds() {
  const area = screen.getPrimaryDisplay().workArea;
  const fallback = { width: Math.min(1440, area.width), height: Math.min(940, area.height) };
  if (smokePath) return { width: 1440, height: 940 };
  try {
    const value = JSON.parse(await fs.readFile(path.join(profileRoot, 'window-state.json'), 'utf8'));
    if (!['x', 'y', 'width', 'height'].every(key => Number.isFinite(value[key])) || value.width < 600 || value.height < 400 || value.width > 10000 || value.height > 10000) return fallback;
    const visible = screen.getAllDisplays().some(({ workArea: a }) => Math.min(a.x + a.width, value.x + value.width) - Math.max(a.x, value.x) >= 160 && Math.min(a.y + a.height, value.y + value.height) - Math.max(a.y, value.y) >= 80);
    return visible ? value : fallback;
  } catch { return fallback; }
}

function queueBounds() {
  clearTimeout(boundsTimer);
  boundsTimer = setTimeout(() => saveBounds(), 500);
}

async function saveBounds() {
  if (smokePath || !mainWindow || mainWindow.isDestroyed()) return;
  const value = { ...mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() };
  try {
    await fs.mkdir(profileRoot, { recursive: true });
    await atomicWrite(path.join(profileRoot, 'window-state.json'), JSON.stringify(value));
  } catch { /* Window placement must never prevent editing or closing a project. */ }
}

async function confirmClose(event) {
  if (allowClose || !documentState.dirty) return;
  event.preventDefault();
  if (closeDialog || closePending || dialogBusy) return;
  closeDialog = true;
  try {
    const result = await dialog.showMessageBox(mainWindow, { type: 'question', title: say('Guardar los cambios'), message: say('¿Querés guardar los cambios en «') + documentState.name + say('»?'), detail: say('Podés guardarlos en un archivo antes de cerrar CircuitLab Studio.'), buttons: [say('Guardar'), say('No guardar'), say('Cancelar')], defaultId: 0, cancelId: 2, noLink: true });
    if (result.response === 1) { allowClose = true; mainWindow.close(); }
    else if (result.response === 0 && ready) { closePending = true; mainWindow.webContents.send('circuitlab:command', 'save-and-close'); }
  } finally { closeDialog = false; }
}

// ---- a window that fails ----
/** The process of the page ended by itself: there is nothing on screen and nobody to answer. The page keeps a copy of the circuit
 * at every change, so opening it again brings it back, with the file that it had. If it fails again right away, the
 * circuit may be the reason: then it can start with an empty one, and the other is left in Proyectos. */
const onScreen = () => ({ name: documentState.name, dirty: documentState.dirty, file: activePath ? { path: activePath, name: path.basename(activePath) } : null });
async function reopen() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  ready = false; closePending = false; awaitPage(); recovered = { ...onScreen(), set: 'language' };
  await mainWindow.loadURL(APP_URL).catch(error => console.error('No se pudo volver a abrir la ventana: ' + error.message));
}
async function windowFailed(details) {
  if (details.reason === 'clean-exit' || allowClose || !mainWindow || mainWindow.isDestroyed()) return;
  ready = false; closePending = false; waiting?.abort();
  awaitPage();
  recovered ??= onScreen();
  const now = Date.now(), again = crashes.some(time => now - time < 60000);
  crashes = [...crashes.filter(time => now - time < 600000), now];
  console.error('La ventana falló: ' + details.reason + (details.exitCode ? ' (' + details.exitCode + ')' : ''));
  // With nobody in front of it, it opens again on its own, but not forever.
  const alone = !mainWindow.isVisible() || automationScript;
  if (alone && crashes.length > 5) { allowClose = true; app.exit(3); return; }
  const buttons = again ? [say('Volver a abrir el circuito'), say('Abrir un circuito vacío'), say('Cerrar')] : [say('Recuperar el circuito'), say('Cerrar')];
  closeDialog = true;
  let response = 0;
  try {
    if (!alone) ({ response } = await dialog.showMessageBox(mainWindow, { type: 'error', title: 'CircuitLab Studio', message: again ? say('La ventana volvió a fallar.') : say('La ventana dejó de funcionar.'), detail: again ? say('«') + recovered.name + say('» puede ser el motivo. Si abrís un circuito vacío, queda guardado en Proyectos.') : say('Hay una copia de «') + recovered.name + say('» de hace un momento, con los cambios sin guardar.'), buttons, defaultId: 0, cancelId: buttons.length - 1, noLink: true }));
  } finally { closeDialog = false; }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (response === buttons.length - 1) { allowClose = true; mainWindow.close(); return; }
  const empty = again && response === 1;
  if (empty) { recovered = { ...recovered, dirty: false, file: null, set: 'aside' }; turn++; activePath = null; }
  await mainWindow.loadURL(APP_URL + (empty ? '?inicio=vacio' : '')).catch(error => console.error('No se pudo volver a abrir la ventana: ' + error.message));
}

/** The page has been busy for a while. It may finish; whoever does not want to wait can open it again. */
async function windowStuck() {
  if (waiting || smokePath || automationScript || closeDialog || !mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return;
  waiting = new AbortController();
  try {
    const { response } = await dialog.showMessageBox(mainWindow, { type: 'warning', title: 'CircuitLab Studio', message: say('La ventana no responde.'), detail: say('Puede estar terminando algo largo. Si la reiniciás, el circuito vuelve con sus últimos cambios.'), buttons: [say('Esperar'), say('Reiniciar la ventana')], defaultId: 0, cancelId: 0, noLink: true, signal: waiting.signal });
    if (response === 1 && !waiting.signal.aborted && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.forcefullyCrashRenderer();
  } finally { waiting = null; }
}

function protectWindow(window) {
  const web = window.webContents;
  const openExternal = url => { if (isAllowedExternalURL(url)) void shell.openExternal(url).catch(() => {}); };
  web.on('will-navigate', (event, url) => { event.preventDefault(); openExternal(url); });
  web.on('will-frame-navigate', event => event.preventDefault());
  web.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  web.on('will-attach-webview', event => event.preventDefault());
  web.on('page-title-updated', event => { event.preventDefault(); updateTitle(); });
  web.on('render-process-gone', (_event, details) => { if (smokePath) smokeErrors.push('Renderer: ' + details.reason); else void windowFailed(details); });
  window.on('unresponsive', () => { void windowStuck(); });
  window.on('responsive', () => waiting?.abort());
  web.on('console-message', (_event, detail, legacyMessage) => {
    const level = typeof detail === 'object' ? detail.level : detail;
    const message = typeof detail === 'object' ? detail.message : legacyMessage;
    if (smokePath && (level === 'error' || level >= 3)) smokeErrors.push(String(message));
  });
  web.session.on('will-download', (event, download, owner) => {
    if (owner !== web || !isAppURL(owner.getURL()) || !/^(blob:circuitlab:\/\/app\/|circuitlab:\/\/app\/|data:)/.test(download.getURL())) { event.preventDefault(); return; }
    const name = safeFilename(download.getFilename(), 'exportacion.txt');
    download.setSaveDialogOptions({ title: say('Exportar archivo'), defaultPath: path.join(app.getPath('documents'), name), properties: ['showOverwriteConfirmation', 'createDirectory'] });
  });
}

async function start() {
  await fs.mkdir(profileRoot, { recursive: true });
  speak(smokePath ? 'es' : languageOf(preferences.language, app.getLocale()));
  await serveBundle();
  // The page may leave an image or a text in the clipboard when a button asks for it. It cannot read the
  // clipboard, and every other permission stays closed.
  const mayCopy = (web, permission) => permission === 'clipboard-sanitized-write' && isAppURL(web?.getURL() || '');
  session.defaultSession.setPermissionRequestHandler((web, permission, callback) => callback(mayCopy(web, permission)));
  session.defaultSession.setPermissionCheckHandler((web, permission) => mayCopy(web, permission));
  if (smokePath) await session.defaultSession.clearStorageData({ storages: ['localstorage'] });
  installIPC();
  installMenu();
  const bounds = await restoredBounds();
  const area = screen.getPrimaryDisplay().workArea;
  mainWindow = new BrowserWindow({
    ...bounds, minWidth: Math.min(1040, area.width), minHeight: Math.min(680, area.height),
    title: 'CircuitLab Studio', backgroundColor: '#f5f6f8', show: false,
    icon: path.join(distRoot, 'icon-512.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true,
      nodeIntegration: false, nodeIntegrationInWorker: false, webSecurity: true,
      spellcheck: false, devTools: !app.isPackaged || Boolean(smokePath),
      navigateOnDragDrop: false, backgroundThrottling: !smokePath && !automationScript && !automationServer },
  });
  // The portable runs from a temporary folder: what is pinned to the taskbar has to be the file that was opened.
  if (process.platform === 'win32' && app.isPackaged) mainWindow.setAppDetails({ appId, appIconPath: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, appIconIndex: 0, relaunchCommand: '"' + (process.env.PORTABLE_EXECUTABLE_FILE || process.execPath) + '"', relaunchDisplayName: 'CircuitLab Studio' });
  protectWindow(mainWindow);
  mainWindow.on('close', confirmClose);
  mainWindow.on('resize', queueBounds);
  mainWindow.on('move', queueBounds);
  mainWindow.on('maximize', queueBounds);
  mainWindow.on('unmaximize', queueBounds);
  // An assistant opened it out of sight and now a person has it: it is theirs.
  mainWindow.on('show', () => automation?.shown());
  mainWindow.on('closed', () => { clearTimeout(boundsTimer); mainWindow = null; });
  // The self-test works out of sight, except on Wayland, which never draws a window that is not shown.
  const loaded = revealWhenReady(mainWindow, announced => {
    shownBy = announced ? 'aviso' : 'espera';
    if (!(smokePath ? process.env.WAYLAND_DISPLAY : !startHidden)) return;
    if (!announced) console.error('La ventana se muestra sin el aviso de Electron.');
    if (bounds.maximized) mainWindow.maximize();
    mainWindow.show();
  }, process.platform === 'linux' ? 500 : 5000);
  await mainWindow.loadURL(APP_URL);
  loaded();
  if (smokePath) void runSmoke();
  else if (pendingKicad || pendingProject) rendererReady.then(() => mainWindow?.webContents.send('circuitlab:command', pendingKicad ? 'open-kicad-given' : 'open-given')).catch(() => {});
  if (automationScript || automationServer) void startAutomation();
  // Never while something else is at the wheel: a test, a script or an assistant that opened it out of sight.
  if (updatesFrom || app.isPackaged && !smokePath && !automationScript && !startHidden) rendererReady.then(() => setTimeout(() => void updates.start(), updatesFrom ? 0 : 8000).unref?.()).catch(() => {});
}

// A test may give the answer of GitHub from this same computer, and from nowhere else.
const updatesFrom = /^http:\/\/127\.0\.0\.1:\d{2,5}\/?$/.test(process.env.CIRCUITLAB_UPDATES || '') ? process.env.CIRCUITLAB_UPDATES : undefined;
const updates = createUpdates({ version: app.getVersion(), address: updatesFrom, fetch: (...asked) => net.fetch(...asked), read: () => preferences, write: prefer,
  open: url => { void shell.openExternal(url).catch(() => {}); },
  tell: state => { if (ready && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('circuitlab:updates', state); } });

const newAutomation = () => createAutomation({ app, window: () => mainWindow, ready: () => rendererReady, readKicadBundle, readFile: readProjectFile, checkProject: validateProjectContent, atomicWrite, profileRoot,
  currentFile: { get: () => activePath, set: useFile }, quit: () => { allowClose = true; app.quit(); },
  onActivity: () => { assistantSeen = true; tellAssistant(); } });

/** What a second instance asks for: the server, on its port if it says one. If it cannot be, it is written where it looks. */
async function openAutomation(port) {
  if (!automation) return startAutomation({ announce: true, port });
  assistantSeen = true;
  tellAssistant();
  if (port) await automation.also(port).catch(error => console.error('Automatización: ' + error.message));
}

/** Runs the plan of a second instance in this window, which stays open, and tells it how it went. */
async function runPlan(file, out, folder, answer) {
  const tell = async state => { if (answer && path.dirname(answer) === profileRoot && /^guion-\d+\.json$/.test(path.basename(answer))) for (let n = 0; n < 5; n++) try { return await atomicWrite(answer, JSON.stringify({ pid: process.pid, ...state })); } catch {} }; // whoever waits has nothing else to go by
  if (assistantRefused) return tell({ done: true, ok: false, error: 'En la ventana abierta no se permiten asistentes: se vuelven a permitir desde su indicador.' });
  await tell({ done: false });
  // The plans go one after the other with what an assistant asks for, when there is one.
  const doing = automation || newAutomation();
  assistantSeen = true;
  tellAssistant();
  try { await tell({ done: true, ...await doing.script(file, out && path.resolve(folder, out)) }); }
  catch (error) { await tell({ done: true, ok: false, error: error.message }); }
}

/** The side of the second instance: waits for the plan to end, prints what the first one would have, and leaves with its code. */
async function waitForPlan(file) {
  const started = Date.now(), alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };
  const leave = async (code, said) => { (code === 2 ? console.error : console.log)(said); await fs.rm(file, { force: true }).catch(() => {}); app.exit(code); };
  for (;;) {
    await new Promise(resolve => setTimeout(resolve, 200));
    let state = null;
    try { state = JSON.parse(await fs.readFile(file, 'utf8')); } catch {}
    if (state?.done) return state.error ? leave(2, 'Guion: ' + state.error) : leave(state.ok ? 0 : 1, (state.ok ? 'Guion completo: ' : 'Guion con errores: ') + state.target);
    if (state ? !alive(state.pid) : Date.now() - started > 30000) return leave(2, state ? 'Guion: CircuitLab Studio se cerró antes de terminarlo.' : 'Guion: la ventana que está abierta no respondió.');
  }
}

async function startAutomation({ announce = false, port: asked = 0 } = {}) {
  automation = newAutomation();
  try {
    if (automationScript) {
      const { ok, target } = await automation.script(automationScript, switchValue('automation-out'));
      console.log((ok ? 'Guion completo: ' : 'Guion con errores: ') + target);
      allowClose = true;
      app.exit(ok ? 0 : 1);
      return;
    }
    const port = asked || Number(switchValue('automation-port')) || 0;
    const info = await automation.serve(port, { hidden: startHidden });
    console.error('Automatización en ' + info.url + ' · token en ' + path.join(profileRoot, 'automation.json'));
    if (announce) assistantSeen = true;
    tellAssistant();
  } catch (error) {
    automation = null;
    console.error('Automatización: ' + error.message);
    // Whoever asked for it from another process looks for it in this file.
    if (announce) await atomicWrite(path.join(profileRoot, 'automation.json'), JSON.stringify({ error: error.message, pid: process.pid })).catch(() => {});
    if (automationScript) { allowClose = true; app.exit(2); }
  }
}

async function runSmoke() {
  try {
    await Promise.race([rendererReady, new Promise((_resolve, reject) => setTimeout(() => reject(Error('El editor no terminó de iniciar.')), 20000))]);
    mainWindow.setContentSize(1440, 900);
    const result = await mainWindow.webContents.executeJavaScript(`(async () => {
      const info = await window.circuitlabDesktop.getInfo();
      // What the window tells people to copy, so that a test can start an assistant with exactly that.
      const setup = await window.circuitlabDesktop.assistantSetup(), assistant = setup.needs || setup.clients.find(c => c.id === 'codex').text;
      // The panels are drawn a moment after what makes them change: a button is waited for, not taken for granted.
      const press = async selector => { for (let n = 0; n < 300; n++) { const found = document.querySelector(selector); if (found) return found.click(); await new Promise(resolve => setTimeout(resolve, 30)); } throw Error('No apareció ' + selector); };
      const { loadExample } = await import('./examples.mjs');
      const project = loadExample('rc');
      const started = performance.now();
      const simulation = await new Promise((resolve, reject) => {
        const worker = new Worker('./simulation-worker.mjs', { type: 'module' });
        const timeout = setTimeout(() => { worker.terminate(); reject(Error('El simulador no respondió.')); }, 15000);
        worker.onerror = e => { clearTimeout(timeout); worker.terminate(); reject(Error(e.message)); };
        worker.onmessage = ({data}) => { clearTimeout(timeout); worker.terminate(); if(data.error) reject(Error(data.error)); else resolve({samples:data.result.series.length,mode:data.result.mode}); };
        worker.postMessage({id:1,project,options:{mode:'transient',duration:0.02,steps:64}});
      });
      const workerMs = Math.round(performance.now()-started);
      if(document.documentElement.dataset.theme === 'dark') document.getElementById('theme-toggle').click();
      document.getElementById('simulation-playback').value = 'single';
      document.getElementById('simulation-playback').dispatchEvent(new Event('change', {bubbles:true}));
      document.getElementById('simulate-btn').click();
      await new Promise((resolve, reject) => {
        const deadline = performance.now()+15000;
        const poll = () => {
          const status = document.getElementById('scope-status').textContent;
          if(status === 'SIMULADO') return resolve();
          if(status === 'REVISAR' || performance.now()>deadline) return reject(Error('La simulación visible no terminó: '+status));
          setTimeout(poll, 30);
        }; poll();
      });
      window.circuitlabDock.show('scope');
      document.getElementById('fit-btn').click();
      await new Promise(resolve => setTimeout(resolve, 350));
      for (const animation of document.getAnimations()) { try { animation.finish(); } catch {} }
      await press('#analysis-open');
      await press('.analysis-run');
      const analysis = await new Promise(resolve => {
        const deadline = performance.now()+15000;
        const poll = () => {
          const metrics = document.querySelector('.analysis-metrics');
          if(metrics && !metrics.hidden) return resolve(metrics.innerText.split(String.fromCharCode(10)).join(' '));
          if(performance.now()>deadline) return resolve('');
          setTimeout(poll, 30);
        }; poll();
      });
      window.circuitlabDock.show('scope');
      // The signals of the oscilloscope, as they are chosen with the mouse and the keyboard. Each one also says its scale, which
      // changes with the capture: only the name counts here.
      const chips = () => [...document.querySelectorAll('.scope-chips [data-chip]')].map(b => [...b.children].filter(e => e.tagName !== 'EM').map(e => e.textContent).join('')).join('|'), until = test => new Promise((resolve, reject) => { const deadline = performance.now()+8000, poll = () => test() ? resolve() : performance.now()>deadline ? reject(Error('El osciloscopio no respondió: '+chips())) : setTimeout(poll, 30); poll(); });
      // They are drawn with the next frame, and a window out of sight can take a while to get one.
      await until(chips); const signals = [chips()];
      await press('.scope-add'); await until(() => !document.querySelector('.scope-editor').hidden);
      const search = document.querySelector('.scope-search'); search.value = 'r1'; search.dispatchEvent(new Event('input', {bubbles:true}));
      search.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true, cancelable:true})); await until(() => /CR1/.test(chips()));
      await press('.scope-quantities [data-quantity=current]'); await until(() => /CR1corriente/.test(chips()));
      signals.push(chips());
      await press('.scope-editor .scope-remove'); await until(() => !/CR1/.test(chips()));
      signals.push(chips());
      return { signals, analysis, info, assistant, bridge: Object.keys(window.circuitlabDesktop), nodeUnavailable: typeof window.require === 'undefined' && typeof window.process === 'undefined', components: document.querySelectorAll('#component-layer .component').length, libraryItems: document.querySelectorAll('#component-list button').length, simulation, simulationMs: workerMs, visibleSimulation:document.getElementById('scope-status').textContent, scopePaths:document.querySelectorAll('#scope path').length, title: document.title, url: location.href };
    })()`);
    command('selectAll');
    await new Promise(resolve => setTimeout(resolve, 250));
    result.selectAll = await mainWindow.webContents.executeJavaScript('globalThis.circuitlabStudio.group.size');
    await mainWindow.webContents.executeJavaScript('globalThis.circuitlabStudio.clearGroup()');
    const nativeFixture = path.join(path.dirname(smokePath), 'native-io-smoke.json');
    const sample = JSON.stringify({ version: 1, id: 'desktop-smoke', name: 'Circuito de prueba', description: '', components: [], wires: [] });
    await validateProjectContent(sample);
    await atomicWrite(nativeFixture, sample);
    const roundTrip = await readProjectFile(nativeFixture);
    result.nativeFileRoundTrip = roundTrip === sample;
    await fs.unlink(nativeFixture);
    const screenshotPath = smokePath.replace(/\.json$/i, '') + '.png';
    // The first capture hands over the last frame, which may be older than what was just done.
    const shoot = async file => { mainWindow.webContents.invalidate(); await mainWindow.webContents.capturePage(); await new Promise(resolve => setTimeout(resolve, 200)); await fs.writeFile(file, (await mainWindow.webContents.capturePage()).toPNG()); };
    await shoot(screenshotPath);
    const screenshots = { light1440: screenshotPath };
    mainWindow.setContentSize(1280, 800);
    const compactLayout = await mainWindow.webContents.executeJavaScript(`(async()=>{
      if(document.getElementById('properties-toggle').getAttribute('aria-expanded') !== 'true') document.getElementById('properties-toggle').click();
      await new Promise(resolve=>setTimeout(resolve,400));
      document.getElementById('fit-btn').click();
      for (const animation of document.getAnimations()) { try { animation.finish(); } catch {} }
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const inspector=getComputedStyle(document.querySelector('.inspector'));
      return {width:innerWidth,height:innerHeight,library:document.querySelector('.workbench').classList.contains('library-open'),properties:document.querySelector('.workbench').classList.contains('properties-open'),inspector:{opacity:inspector.opacity,display:inspector.display,visibility:inspector.visibility}};
    })()`);
    screenshots.light1280 = smokePath.replace(/\.json$/i, '') + '-1280.png';
    await shoot(screenshots.light1280);
    mainWindow.setContentSize(1440, 900);
    const darkStyles = await mainWindow.webContents.executeJavaScript(`(async()=>{
      document.getElementById('theme-toggle').click();
      if(document.getElementById('properties-toggle').getAttribute('aria-expanded') === 'true') document.getElementById('properties-toggle').click();
      await new Promise(resolve=>setTimeout(resolve,400));
      document.getElementById('fit-btn').click();
      for (const animation of document.getAnimations()) { try { animation.finish(); } catch {} }
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const root=getComputedStyle(document.documentElement);
      return {tokens:Object.fromEntries(['--ui-ink','--ui-sub','--ui-accent-soft'].map(name=>[name,root.getPropertyValue(name)])),elements:Object.fromEntries(['.dock-tabs button','#category-select','#simulate-btn','.tool.active'].map(selector=>{const style=getComputedStyle(document.querySelector(selector));return [selector,{color:style.color,background:style.backgroundColor}];}))};
    })()`);
    screenshots.dark1440 = smokePath.replace(/\.json$/i, '') + '-dark.png';
    await shoot(screenshots.dark1440);
    const ok = result.nodeUnavailable && /Corte superior/.test(result.analysis) && result.signals[1] === result.signals[0] + '|CR1corriente' && result.signals[2] === result.signals[0] && result.selectAll > 0 && result.components > 0 && result.simulation.samples > 1 && result.visibleSimulation === 'SIMULADO' && result.scopePaths > 0 && result.nativeFileRoundTrip && compactLayout.library && compactLayout.properties && smokeErrors.length === 0;
    await finishSmoke({ ok, ...result, shownBy, screenshot: screenshotPath, screenshots, compactLayout, darkStyles, errors: smokeErrors });
  } catch (error) { await finishSmoke({ ok: false, error: error.message, stack: error.stack, shownBy, errors: smokeErrors }); }
}

async function finishSmoke(result) {
  await fs.mkdir(path.dirname(smokePath), { recursive: true });
  await fs.writeFile(smokePath, JSON.stringify(result, null, 2));
  allowClose = true;
  app.exit(result.ok ? 0 : 1);
}
