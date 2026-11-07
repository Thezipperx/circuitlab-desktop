'use strict';

const { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, protocol, screen, session, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { APP_URL, PROJECT_LIMIT, MIME_TYPES, CONTENT_SECURITY_POLICY, isAppURL,
  isAllowedExternalURL, insideDirectory, assetPath, safeFilename, exportOptions, readProjectFile, atomicWrite, footprintRoots, isLibraryName, modelRoots, kicadCommands, modelCandidates } = require('./security.cjs');
const { createAutomation } = require('./automation.cjs');

// --mcp: an assistant talks to CircuitLab over stdin and stdout. The window process cannot
// read a pipe on Windows, so the same executable starts again as plain Node with the same
// streams, runs the MCP server and this process leaves with its exit code.
const mcpScript = () => { const file = path.join(__dirname, 'mcp.cjs'), unpacked = file.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'); return unpacked !== file && require('node:fs').existsSync(unpacked) ? unpacked : file; };
if (process.argv.includes('--mcp')) {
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
app.setAppUserModelId('ar.circuitlab.desktop');
app.setName('CircuitLab');
protocol.registerSchemesAsPrivileged([{ scheme: 'circuitlab', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }]);

// Automation is opt-in: --automation opens a local server, --automation-script runs a
// list of commands and quits, --hidden keeps the window out of sight while it works.
const switchValue = name => app.commandLine.hasSwitch(name) ? app.commandLine.getSwitchValue(name) : null;
const automationScript = smokePath ? null : switchValue('automation-script') || null;
const automationServer = !smokePath && (app.commandLine.hasSwitch('automation') || app.commandLine.hasSwitch('automation-port'));
const startHidden = !smokePath && app.commandLine.hasSwitch('hidden');

let mainWindow = null;
let ready = false;
let activePath = null;
let projectFolder = null;
// Footprint libraries a KiCad project brings in its own folder (fp-lib-table with ${KIPRJMOD}).
let projectLibraries = new Map();
let pendingKicad = (process.argv.slice(1).find(value => /\.kicad_(pro|pcb)$/i.test(value) && !value.startsWith('-')) || '') || null;
let documentState = { name: 'CircuitLab', dirty: false };
let closePending = false;
let closeDialog = false;
let allowClose = false;
let dialogBusy = false;
let boundsTimer;
let readyResolve;
const rendererReady = new Promise(resolve => { readyResolve = resolve; });
const smokeErrors = [];
const projectValidation = import(pathToFileURL(path.join(distRoot, 'project.mjs')).href);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_event, argv) => {
    // An assistant starting CircuitLab with --automation while it is open gets this window.
    if (argv.includes('--automation') && !automationStarted) void startAutomation({ announce: true });
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  app.whenReady().then(start).catch(async error => {
    if (smokePath) await finishSmoke({ ok: false, error: error.message });
    else { dialog.showErrorBox('CircuitLab no pudo iniciarse', error.message); app.exit(1); }
  });
}

app.on('window-all-closed', () => app.quit());

function trustedSender(event) {
  return mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame && isAppURL(event.senderFrame.url);
}

function handle(channel, action) {
  ipcMain.handle(channel, (event, value) => {
    if (!trustedSender(event)) throw Error('La solicitud no proviene de CircuitLab.');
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
  if (typeof content !== 'string' || Buffer.byteLength(content, 'utf8') > PROJECT_LIMIT) throw Error('El archivo de proyecto supera 96 MB o no es válido.');
  let parsed;
  try { parsed = JSON.parse(content); } catch { throw Error('El archivo no contiene un proyecto JSON válido.'); }
  const { validateProject } = await projectValidation;
  validateProject(parsed);
  return content;
}

// A KiCad project as the editor receives it: settings, board and every sheet it references.
async function readKicadBundle(file) {
  const base = file.replace(/\.kicad_(pro|pcb|sch)$/i, ''), name = path.basename(base), folder = path.dirname(base);
  const read = async target => { try { return await readProjectFile(target); } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; } };
  const bundle = { name, pro: await read(base + '.kicad_pro'), pcb: await read(base + '.kicad_pcb'), sheets: [] };
  const seen = new Set();
  const visit = async target => {
    const key = path.resolve(target);
    if (seen.has(key) || seen.size > 200) return;
    seen.add(key);
    const text = await read(key);
    if (!text) return;
    bundle.sheets.push({ name: path.basename(key), text });
    for (const match of text.matchAll(/\(property "Sheetfile" "([^"]+)"/g)) await visit(path.join(path.dirname(key), match[1]));
  };
  await visit(base + '.kicad_sch');
  projectFolder = folder;
  projectLibraries = await readLibraryTable(folder);
  return bundle;
}
// The project's footprint table. Only libraries inside the project folder count: a table
// could name any folder of the machine.
async function readLibraryTable(folder) {
  const out = new Map();
  let text;
  try { text = await readProjectFile(path.join(folder, 'fp-lib-table')); } catch { return out; }
  for (const match of text.matchAll(/\(lib\s*\(name\s+"?([^")]+?)"?\)\s*\(type\s+"?([^")]+?)"?\)\s*\(uri\s+"?([^")]+?)"?\)/g)) {
    const [, name, type, uri] = match;
    if (!/^kicad$/i.test(type) || !isLibraryName(name) || !uri.includes('${KIPRJMOD}')) continue;
    const dir = path.resolve(uri.replace(/\$\{KIPRJMOD\}/g, folder));
    if (insideDirectory(folder, dir)) out.set(name, dir);
  }
  return out;
}

function updateTitle() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setTitle((documentState.dirty ? '● ' : '') + documentState.name + ' — CircuitLab Studio');
  mainWindow.setDocumentEdited(documentState.dirty);
}

function installIPC() {
  handle('circuitlab:get-info', () => ({ name: 'CircuitLab', version: app.getVersion(), platform: process.platform, packaged: app.isPackaged }));
  handle('circuitlab:ready', () => { ready = true; readyResolve(); return true; });
  handle('circuitlab:set-document', value => {
    if (!value || typeof value !== 'object' || typeof value.name !== 'string' || value.name.length > 200 || typeof value.dirty !== 'boolean') throw Error('Estado de proyecto inválido.');
    documentState = { name: value.name.replace(/[\x00-\x1f]/g, ' ').trim() || 'Circuito sin título', dirty: value.dirty };
    if (value.resetPath === true) activePath = null;
    updateTitle();
    if (closePending && value.closeReady === true) {
      closePending = false;
      if (!documentState.dirty) { allowClose = true; setImmediate(() => mainWindow?.close()); }
    }
    return true;
  });
  handle('circuitlab:open-project', () => withDialog(async () => {
    const result = await dialog.showOpenDialog(mainWindow, { title: 'Abrir circuito', properties: ['openFile'], filters: [{ name: 'Proyectos de CircuitLab', extensions: ['circuitlab', 'json'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    const filePath = result.filePaths[0];
    const content = await validateProjectContent(await readProjectFile(filePath));
    activePath = filePath;
    return { content, path: filePath, name: path.basename(filePath) };
  }));
  handle('circuitlab:save-project', value => withDialog(async () => {
    if (!value || typeof value !== 'object' || (value.saveAs !== undefined && typeof value.saveAs !== 'boolean')) throw Error('Solicitud de guardado inválida.');
    const content = await validateProjectContent(value.content);
    let target = activePath;
    if (!target || value.saveAs) {
      let filename = safeFilename(value.suggestedName, 'circuito.circuitlab');
      if (!/\.(circuitlab|json)$/i.test(filename)) filename += '.circuitlab';
      const selected = await dialog.showSaveDialog(mainWindow, { title: value.saveAs ? 'Guardar circuito como' : 'Guardar circuito', defaultPath: target || path.join(app.getPath('documents'), filename), filters: [{ name: 'Proyecto de CircuitLab', extensions: ['circuitlab'] }, { name: 'Proyecto JSON', extensions: ['json'] }], properties: ['showOverwriteConfirmation', 'createDirectory'] });
      if (selected.canceled || !selected.filePath) return null;
      target = selected.filePath;
    }
    await atomicWrite(target, content);
    activePath = target;
    return { path: target, name: path.basename(target) };
  }));
  handle('circuitlab:export-pdf', value => withDialog(async () => {
    const name = safeFilename(value?.suggestedName, 'circuito.pdf');
    const selected = await dialog.showSaveDialog(mainWindow, { title: 'Exportar PDF', defaultPath: path.join(activePath ? path.dirname(activePath) : app.getPath('documents'), name), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (selected.canceled || !selected.filePath) return null;
    const content = await mainWindow.webContents.printToPDF({ printBackground: true, landscape: true, pageSize: 'A4', margins: { marginType: 'none' } });
    await atomicWrite(selected.filePath, content);
    return { path: selected.filePath, name: path.basename(selected.filePath) };
  }));
  handle('circuitlab:open-kicad', () => withDialog(async () => {
    const chosen = pendingKicad ? { canceled: false, filePaths: [path.resolve(pendingKicad)] } : await dialog.showOpenDialog(mainWindow, { title: 'Abrir proyecto KiCad', properties: ['openFile'], filters: [{ name: 'Proyecto KiCad', extensions: ['kicad_pro', 'kicad_pcb', 'kicad_sch'] }] });
    pendingKicad = null;
    const { canceled, filePaths } = chosen;
    if (canceled || !filePaths[0]) return null;
    return readKicadBundle(filePaths[0]);
  }));
  handle('circuitlab:save-kicad', value => withDialog(async () => {
    if (!value || typeof value !== 'object' || !value.files || typeof value.files !== 'object') throw Error('El proyecto no es válido.');
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, { title: 'Elegir carpeta para el proyecto KiCad', properties: ['openDirectory', 'createDirectory'] });
    if (canceled || !filePaths[0]) return null;
    const folder = path.join(filePaths[0], safeFilename(value.name, 'proyecto'));
    await fs.mkdir(folder, { recursive: true });
    for (const [name, content] of Object.entries(value.files)) {
      if (typeof content !== 'string' || !/\.kicad_(pro|pcb|sch)$/.test(name)) throw Error('Archivo no permitido.');
      await atomicWrite(path.join(folder, safeFilename(name, 'archivo.kicad_pcb')), content);
    }
    return { folder };
  }));
  const libraryRoots = async () => {
    const out = [];
    for (const root of footprintRoots()) { try { if ((await fs.stat(root)).isDirectory()) out.push(root); } catch {} }
    return out;
  };
  handle('circuitlab:footprint-libraries', async () => {
    const names = new Set(projectLibraries.keys());
    for (const root of await libraryRoots()) for (const entry of await fs.readdir(root, { withFileTypes: true })) if (entry.isDirectory() && entry.name.endsWith('.pretty')) names.add(entry.name.slice(0, -7));
    return [...names].sort();
  });
  handle('circuitlab:footprint-list', async library => {
    if (!isLibraryName(library)) throw Error('Librería inválida.');
    const own = projectLibraries.get(library);
    if (own) { try { return (await fs.readdir(own)).filter(name => name.endsWith('.kicad_mod')).map(name => name.slice(0, -10)).sort(); } catch {} }
    for (const root of await libraryRoots()) {
      try { return (await fs.readdir(path.join(root, library + '.pretty'))).filter(name => name.endsWith('.kicad_mod')).map(name => name.slice(0, -10)).sort(); } catch {}
    }
    return [];
  });
  handle('circuitlab:footprint-read', async id => {
    const [library, name, extra] = typeof id === 'string' ? id.split(':') : [];
    if (extra !== undefined || !isLibraryName(library) || !isLibraryName(name)) throw Error('Huella inválida.');
    // The project's own library wins, as in KiCad's project table.
    const own = projectLibraries.get(library);
    if (own) { try { return await readProjectFile(path.join(own, name + '.kicad_mod')); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
    for (const root of await libraryRoots()) {
      try { return await readProjectFile(path.join(root, library + '.pretty', name + '.kicad_mod')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    throw Error('La huella no está instalada.');
  });
  // 3D models: where each one is, and KiCad's own STEP reader for the ones it must convert.
  const modelFolder = () => projectFolder || (activePath ? path.dirname(activePath) : null);
  const locateModel = async file => {
    const stem = typeof file === 'string' ? file.replace(/\.[^./\\]+$/, '') : '';
    for (const name of [file, stem + '.step', stem + '.stp', stem + '.wrl']) {
      for (const candidate of modelCandidates(name, modelFolder(), modelRoots())) {
        try { const info = await fs.stat(candidate); if (info.isFile() && info.size < 400e6) return { file, path: candidate, size: info.size, time: info.mtimeMs }; } catch {}
      }
    }
    return null;
  };
  const kicadCommand = async () => { for (const candidate of kicadCommands()) { try { await fs.access(candidate); return candidate; } catch {} } return null; };
  handle('circuitlab:models-locate', async list => {
    if (!Array.isArray(list) || list.length > 4000) throw Error('Lista de modelos inválida.');
    const found = [];
    for (const file of list) { const hit = await locateModel(file); if (hit) found.push(hit); }
    return { found, converter: !!(await kicadCommand()) };
  });
  handle('circuitlab:model-read', async file => {
    const hit = await locateModel(file);
    if (!hit || hit.size > 64e6) throw Error('Modelo no disponible.');
    return fs.readFile(hit.path);
  });
  handle('circuitlab:models-convert', async list => {
    if (!Array.isArray(list) || list.length > 4000) throw Error('Lista de modelos inválida.');
    const command = await kicadCommand();
    if (!command) throw Error('KiCad no está instalado.');
    const located = (await Promise.all(list.map(locateModel))).filter(Boolean);
    if (!located.length) return null;
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'circuitlab-models-'));
    try {
      const board = path.join(folder, 'modelos.kicad_pcb'), output = path.join(folder, 'modelos.glb');
      const quoted = value => '"' + value.replace(/\\/g, '/').replace(/"/g, '\\"') + '"';
      const parts = located.map((m, i) => `(footprint "M:M${i}" (layer "F.Cu") (at 0 0) (property "Reference" "M${i}" (at 0 0 0) (layer "F.SilkS") (effects (font (size 1 1)))) (property "Value" "M${i}" (at 0 0 0) (layer "F.Fab") (effects (font (size 1 1)))) (attr smd) (model ${quoted(m.path)} (offset (xyz 0 0 0)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 0))))`);
      await fs.writeFile(board, `(kicad_pcb (version 20241229) (generator "circuitlab") (generator_version "1.0") (general (thickness 1.6)) (paper "A4") (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (25 "Edge.Cuts" user)) (setup (pad_to_mask_clearance 0)) (net 0 "") ${parts.join(' ')})`);
      await new Promise((resolve, reject) => execFile(command, ['pcb', 'export', 'glb', '--force', '--no-board-body', '-o', output, board], { timeout: 180000, windowsHide: true, maxBuffer: 8e6 }, error => error ? reject(error) : resolve()));
      return { glb: await fs.readFile(output), files: located.map(m => m.file) };
    } finally { await fs.rm(folder, { recursive: true, force: true }); }
  });
  handle('circuitlab:export-file', value => withDialog(async () => {
    const { name, extension, content } = exportOptions(value);
    const selected = await dialog.showSaveDialog(mainWindow, { title: 'Exportar archivo', defaultPath: path.join(activePath ? path.dirname(activePath) : app.getPath('documents'), name), filters: [{ name: 'Archivo ' + extension.toUpperCase(), extensions: [extension] }], properties: ['showOverwriteConfirmation', 'createDirectory'] });
    if (selected.canceled || !selected.filePath) return null;
    await atomicWrite(selected.filePath, content);
    return { path: selected.filePath, name: path.basename(selected.filePath) };
  }));
}

// What an assistant such as Claude needs in its configuration to drive this CircuitLab.
async function showAssistantSetup() {
  // The executable runs the server as plain Node: nothing but the protocol reaches stdout.
  const config = { mcpServers: { circuitlab: { command: process.execPath, args: [mcpScript()], env: { ELECTRON_RUN_AS_NODE: '1' } } } };
  const text = JSON.stringify(config, null, 2);
  const { response } = await dialog.showMessageBox(mainWindow, { type: 'info', title: 'Conectar un asistente', message: 'Configuración MCP para Claude u otro asistente', detail: text + '\n\nPegala en la configuración de servidores MCP del asistente. Al usarla, CircuitLab se abre (o se conecta a esta ventana) y el asistente maneja el editor con los mismos comandos que la interfaz.', buttons: ['Copiar configuración', 'Cerrar'], defaultId: 0, cancelId: 1, noLink: true });
  if (response === 0) clipboard.writeText(text);
}

function installMenu() {
  const item = (label, name, accelerator) => ({ label, accelerator, click: () => command(name) });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: '&Archivo', submenu: [item('Nuevo circuito', 'new', 'CmdOrCtrl+N'), item('Abrir…', 'open', 'CmdOrCtrl+O'), item('Abrir proyecto KiCad…', 'open-kicad'), { type: 'separator' }, item('Guardar', 'save', 'CmdOrCtrl+S'), item('Exportar proyecto KiCad…', 'save-kicad'), item('Guardar como…', 'save-as', 'CmdOrCtrl+Shift+S'), item('Exportar…', 'export', 'CmdOrCtrl+E'), { type: 'separator' }, { label: 'Salir', accelerator: 'Alt+F4', click: () => mainWindow?.close() }] },
    { label: '&Edición', submenu: [item('Deshacer', 'undo', 'CmdOrCtrl+Z'), item('Rehacer', 'redo', 'CmdOrCtrl+Y'), { type: 'separator' }, item('Cortar', 'cut', 'CmdOrCtrl+X'), item('Copiar', 'copy', 'CmdOrCtrl+C'), item('Pegar', 'paste', 'CmdOrCtrl+V'), item('Seleccionar todo', 'selectAll', 'CmdOrCtrl+A')] },
    { label: '&Ver', submenu: [item('Esquema', 'mode-schematic', 'F6'), item('Placa', 'mode-pcb', 'F7'), item('Placa en 3D', 'mode-3d', 'F8'), { type: 'separator' }, item('Buscar comandos', 'palette', 'CmdOrCtrl+K'), { type: 'separator' }, item('Osciloscopio', 'scope', 'CmdOrCtrl+Shift+O'), item('Análisis', 'analysis', 'CmdOrCtrl+Shift+A'), { type: 'separator' }, { role: 'resetZoom', label: 'Tamaño normal de la interfaz' }, { role: 'zoomIn', label: 'Aumentar interfaz' }, { role: 'zoomOut', label: 'Reducir interfaz' }, { type: 'separator' }, { role: 'togglefullscreen', label: 'Pantalla completa' }] },
    { label: '&Simulación', submenu: [item('Iniciar / pausar', 'simulate', 'F5')] },
    { label: 'A&yuda', submenu: [item('Guía de CircuitLab', 'help', 'F1'), item('Circuitos de ejemplo', 'examples'), { type: 'separator' }, { label: 'Conectar un asistente (MCP)…', click: () => void showAssistantSetup() }, { type: 'separator' }, { label: 'Acerca de CircuitLab', click: () => dialog.showMessageBox(mainWindow, { type: 'info', title: 'CircuitLab', message: 'CircuitLab · Escritorio', detail: 'Versión ' + app.getVersion() + '\nDiseñá, simulá y explorá tus circuitos sin conexión.\nBasado en CircuitLab 0.15.5.', buttons: ['Cerrar'] }) }] },
  ]));
}

async function serveBundle() {
  const root = await fs.realpath(distRoot);
  const cache = new Map();
  protocol.handle('circuitlab', async request => {
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Método no permitido', { status: 405 });
    const target = assetPath(distRoot, request.url);
    if (!target) return new Response('Recurso no permitido', { status: 403 });
    try {
      let bytes = cache.get(target);
      if (!bytes) {
        const real = await fs.realpath(target);
        if (!insideDirectory(root, real)) return new Response('Recurso no permitido', { status: 403 });
        bytes = await fs.readFile(real);
        cache.set(target, bytes);
      }
      return new Response(request.method === 'HEAD' ? null : bytes, { headers: {
        'Content-Type': MIME_TYPES[path.extname(target).toLowerCase()],
        'Content-Security-Policy': CONTENT_SECURITY_POLICY,
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
      } });
    } catch { return new Response('Recurso no encontrado', { status: 404 }); }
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
    const result = await dialog.showMessageBox(mainWindow, { type: 'question', title: 'Guardar los cambios', message: '¿Querés guardar los cambios en «' + documentState.name + '»?', detail: 'Podés guardarlos en un archivo antes de cerrar CircuitLab.', buttons: ['Guardar', 'No guardar', 'Cancelar'], defaultId: 0, cancelId: 2, noLink: true });
    if (result.response === 1) { allowClose = true; mainWindow.close(); }
    else if (result.response === 0 && ready) { closePending = true; mainWindow.webContents.send('circuitlab:command', 'save-and-close'); }
  } finally { closeDialog = false; }
}

function protectWindow(window) {
  const web = window.webContents;
  const openExternal = url => { if (isAllowedExternalURL(url)) void shell.openExternal(url).catch(() => {}); };
  web.on('will-navigate', (event, url) => { event.preventDefault(); openExternal(url); });
  web.on('will-frame-navigate', event => event.preventDefault());
  web.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  web.on('will-attach-webview', event => event.preventDefault());
  web.on('page-title-updated', event => { event.preventDefault(); updateTitle(); });
  web.on('render-process-gone', (_event, details) => { if (smokePath) smokeErrors.push('Renderer: ' + details.reason); });
  web.on('console-message', (_event, detail, legacyMessage) => {
    const level = typeof detail === 'object' ? detail.level : detail;
    const message = typeof detail === 'object' ? detail.message : legacyMessage;
    if (smokePath && (level === 'error' || level >= 3)) smokeErrors.push(String(message));
  });
  web.session.on('will-download', (event, download, owner) => {
    if (owner !== web || !isAppURL(owner.getURL()) || !/^(blob:circuitlab:\/\/app\/|circuitlab:\/\/app\/|data:)/.test(download.getURL())) { event.preventDefault(); return; }
    const name = safeFilename(download.getFilename(), 'exportacion.txt');
    download.setSaveDialogOptions({ title: 'Exportar archivo', defaultPath: path.join(app.getPath('documents'), name), properties: ['showOverwriteConfirmation', 'createDirectory'] });
  });
}

async function start() {
  await fs.mkdir(profileRoot, { recursive: true });
  await serveBundle();
  session.defaultSession.setPermissionRequestHandler((_web, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  if (smokePath) await session.defaultSession.clearStorageData({ storages: ['localstorage'] });
  installIPC();
  installMenu();
  const bounds = await restoredBounds();
  const area = screen.getPrimaryDisplay().workArea;
  mainWindow = new BrowserWindow({
    ...bounds, minWidth: Math.min(1040, area.width), minHeight: Math.min(680, area.height),
    title: 'CircuitLab', backgroundColor: '#f5f6f8', show: false,
    icon: path.join(distRoot, 'icon-512.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true,
      nodeIntegration: false, nodeIntegrationInWorker: false, webSecurity: true,
      spellcheck: false, devTools: !app.isPackaged || Boolean(smokePath),
      navigateOnDragDrop: false, backgroundThrottling: !smokePath && !automationScript && !automationServer },
  });
  protectWindow(mainWindow);
  mainWindow.on('close', confirmClose);
  mainWindow.on('resize', queueBounds);
  mainWindow.on('move', queueBounds);
  mainWindow.on('maximize', queueBounds);
  mainWindow.on('unmaximize', queueBounds);
  mainWindow.on('closed', () => { clearTimeout(boundsTimer); mainWindow = null; });
  mainWindow.once('ready-to-show', () => { if (!smokePath && !startHidden) { if (bounds.maximized) mainWindow.maximize(); mainWindow.show(); } });
  await mainWindow.loadURL(APP_URL);
  if (smokePath) void runSmoke();
  else if (pendingKicad) rendererReady.then(() => mainWindow?.webContents.send('circuitlab:command', 'open-kicad')).catch(() => {});
  if (automationScript || automationServer) void startAutomation();
}

let automationStarted = false;
async function startAutomation({ announce = false } = {}) {
  automationStarted = true;
  const automation = createAutomation({ app, window: () => mainWindow, ready: rendererReady, readKicadBundle, atomicWrite, readProjectFile, profileRoot });
  try {
    if (automationScript) {
      const { ok, target } = await automation.script(automationScript, switchValue('automation-out'));
      console.log((ok ? 'Guion completo: ' : 'Guion con errores: ') + target);
      allowClose = true;
      app.exit(ok ? 0 : 1);
      return;
    }
    const port = Number(switchValue('automation-port')) || 0;
    const info = await automation.serve(port);
    console.error('Automatización en ' + info.url + ' · token en ' + path.join(profileRoot, 'automation.json'));
    if (announce) void mainWindow?.webContents.executeJavaScript("globalThis.circuitlabPcb?.api.toast('Un asistente se conectó: la automatización está activa hasta cerrar CircuitLab.')").catch(() => {});
  } catch (error) {
    console.error('Automatización: ' + error.message);
    if (automationScript) { allowClose = true; app.exit(2); }
  }
}

async function runSmoke() {
  try {
    await Promise.race([rendererReady, new Promise((_resolve, reject) => setTimeout(() => reject(Error('El editor no terminó de iniciar.')), 20000))]);
    mainWindow.setContentSize(1440, 900);
    const result = await mainWindow.webContents.executeJavaScript(`(async () => {
      const info = await window.circuitlabDesktop.getInfo();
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
      document.getElementById('analysis-open').click();
      document.querySelector('.analysis-run').click();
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
      return { analysis, info, bridge: Object.keys(window.circuitlabDesktop), nodeUnavailable: typeof window.require === 'undefined' && typeof window.process === 'undefined', components: document.querySelectorAll('#component-layer .component').length, libraryItems: document.querySelectorAll('#component-list button').length, simulation, simulationMs: workerMs, visibleSimulation:document.getElementById('scope-status').textContent, scopePaths:document.querySelectorAll('#scope path').length, title: document.title, url: location.href };
    })()`);
    command('selectAll');
    await new Promise(resolve => setTimeout(resolve, 250));
    result.selectAll = await mainWindow.webContents.executeJavaScript('globalThis.circuitlabStudio.group.size');
    await mainWindow.webContents.executeJavaScript('globalThis.circuitlabStudio.clearGroup()');
    // The board side: schematic to placed, routed and checked board, then the 3D view.
    result.pcb = await mainWindow.webContents.executeJavaScript(`(async()=>{
      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),pcb=globalThis.circuitlabPcb;
      await pcb.setMode('pcb');await wait(200);
      if(!pcb.board){document.querySelector('[data-new-do=schematic]').click();await wait(500);}
      const open=pcb.editor.links.open;
      await pcb.autoroute();
      for(let i=0;i<60&&pcb.router;i++)await wait(100);
      pcb.action('drc');
      await pcb.setMode('3d');await wait(500);
      const libraries=await window.circuitlabDesktop.footprintLibraries();
      const sample=libraries.includes('Resistor_SMD')?await window.circuitlabDesktop.footprintRead('Resistor_SMD:R_0805_2012Metric'):'(footprint';
      const text=pcb.serialize(),gl=!!pcb.view3d?.gl;
      await pcb.setMode('schematic');
      return {parts:pcb.board.footprints.length,open,after:pcb.editor.links.open,errors:pcb.violations.filter(v=>v.severity==='error').length,bytes:text.length,gl,libraries:libraries.length,footprint:sample.trimStart().startsWith('(footprint')};
    })()`);
    const nativeFixture = path.join(path.dirname(smokePath), 'native-io-smoke.json');
    const sample = JSON.stringify({ version: 1, id: 'desktop-smoke', name: 'Circuito de prueba', description: '', components: [], wires: [] });
    await validateProjectContent(sample);
    await atomicWrite(nativeFixture, sample);
    const roundTrip = await readProjectFile(nativeFixture);
    result.nativeFileRoundTrip = roundTrip === sample;
    await fs.unlink(nativeFixture);
    const screenshotPath = smokePath.replace(/\.json$/i, '') + '.png';
    const screenshot = await mainWindow.webContents.capturePage();
    await fs.writeFile(screenshotPath, screenshot.toPNG());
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
    await fs.writeFile(screenshots.light1280, (await mainWindow.webContents.capturePage()).toPNG());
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
    await fs.writeFile(screenshots.dark1440, (await mainWindow.webContents.capturePage()).toPNG());
    const ok = result.pcb.parts > 0 && result.pcb.after === 0 && result.pcb.errors === 0 && result.pcb.footprint && result.nodeUnavailable && /Corte superior/.test(result.analysis) && result.selectAll > 0 && result.components > 0 && result.simulation.samples > 1 && result.visibleSimulation === 'SIMULADO' && result.scopePaths > 0 && result.nativeFileRoundTrip && compactLayout.library && compactLayout.properties && smokeErrors.length === 0;
    await finishSmoke({ ok, ...result, screenshot: screenshotPath, screenshots, compactLayout, darkStyles, errors: smokeErrors });
  } catch (error) { await finishSmoke({ ok: false, error: error.message, errors: smokeErrors }); }
}

async function finishSmoke(result) {
  await fs.mkdir(path.dirname(smokePath), { recursive: true });
  await fs.writeFile(smokePath, JSON.stringify(result, null, 2));
  allowClose = true;
  app.exit(result.ok ? 0 : 1);
}
