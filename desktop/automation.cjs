'use strict';
// The automation channel: an assistant or a script drives CircuitLab Studio with the same
// commands the interface uses (dist/automation.mjs). It stays off unless the app starts
// with --automation, a server on this machine that asks for the token written in the
// profile, or with --automation-script, which runs a list of commands and quits.
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const { rmSync } = require('node:fs');
const path = require('node:path');

const PROJECT = /\.(circuitlab|json)$/i, KICAD = /\.kicad_(pro|sch|pcb)$/i, BOARD = /\.kicad_pcb$/i, SPICE = /\.(cir|sp|spice|net)$/i, SKETCH = /\.(ino|c|cpp|h|txt|asm|s|hex|ihx)$/i, PROGRAM = /\.(ino|c|asm|s|hex)$/i;
const BODY_LIMIT = 64e6;
// These answer while another command is still working.
const IMMEDIATE = new Set(['simulation.cancel', 'app.info', 'help']);
// A window that nobody sees is closed when nobody asks it for anything.
const IDLE_LIMIT = 30 * 60e3;

function createAutomation({ app, window, ready, readKicadBundle, readFile, checkProject = async text => text, atomicWrite, profileRoot, currentFile = { get: () => null, set() {} }, onActivity = () => {}, quit = () => {} }) {
  // Commands run one at a time, in the order they arrive, as a person would issue them.
  let queue = Promise.resolve();
  const activity = { command: null, since: 0, waiting: 0, done: 0, last: null };
  const page = () => { const web = window()?.webContents; if (!web || web.isDestroyed()) throw Error('La ventana de CircuitLab Studio no está abierta.'); return web; };
  const pageReady = () => typeof ready === 'function' ? ready() : ready;
  // A page that fails never answers: whoever waits for it has to be told.
  const ask = code => new Promise((resolve, reject) => {
    const web = page(), gone = () => reject(Error('La ventana falló mientras se hacía. Se vuelve a abrir con el circuito: repetí el pedido.'));
    web.once?.('render-process-gone', gone);
    web.executeJavaScript(code, true).then(resolve, reject).finally(() => web.removeListener?.('render-process-gone', gone));
  });
  const renderer = async (command, args) => {
    const reply = await ask(`globalThis.circuitlab.run(${JSON.stringify(String(command))},${JSON.stringify(args ?? {})})`);
    if (!reply || !reply.ok) throw Error(reply?.error || 'El comando falló.');
    return reply.result;
  };
  const filePath = (value, pattern, what) => {
    if (typeof value !== 'string' || !pattern.test(value)) throw Error(`path debe ser ${what}.`);
    if (!path.isAbsolute(value)) throw Error('path debe ser una ruta completa, desde la raíz del disco.');
    return path.resolve(value);
  };
  const read = async file => { try { return await readFile(file); } catch (error) { throw Error(error.code === 'ENOENT' ? 'No existe el archivo ' + file + '.' : 'No se pudo leer ' + file + ': ' + error.message); } };
  /** Writes a file without going over one that was there, unless that is what was asked for. */
  const written = new Set();
  const write = async (file, content, { overwrite = false, own = false } = {}) => {
    // Any text would count as a yes, "false" too.
    if (typeof overwrite !== 'boolean') throw Error('overwrite debe ser true o false, sin comillas. No se escribió nada.');
    if (!overwrite && !own && !written.has(file) && await fs.access(file).then(() => true, () => false)) throw Error('Ya existe ' + file + '. Con overwrite: true se reemplaza.');
    // A new folder is made where there is one to put it in; a whole path that is not there is a mistake in its name.
    const folder = path.dirname(file);
    if (!await fs.access(folder).then(() => true, () => false)) await fs.mkdir(folder).catch(() => { throw Error('No existe la carpeta ' + path.dirname(folder) + '.'); });
    await atomicWrite(file, content);
    written.add(file);
  };
  /** The window takes a file as its own: its name goes to the title and Guardar writes there. With the ticket of what was written, it is that
   * of the circuit that was handed over, which may not be on screen any more. */
  const adopt = async (file, ticket) => {
    const shown = await ask(`globalThis.circuitlab.adopt?.(${JSON.stringify({ path: file, name: path.basename(file) })}${ticket === undefined ? '' : ',' + Number(ticket)})`);
    // Opening a circuit makes the window forget the file of the previous one; this comes after that.
    await renderer('view.refresh', {});
    if (shown !== false) currentFile.set(file);
  };
  const picture = args => renderer('view.picture', { ...args, format: 'png' });
  const grab = async rect => {
    // Panels and canvas are brought up to date and repainted, so the picture is the current state.
    await renderer('view.refresh', {});
    // A window out of sight only draws when it is asked for a picture, and then hands over the frame that it had. So it is
    // asked until the page has drawn twice since the last change: the next picture is the current one.
    const web = page(), pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    // Some desktops, such as those on Wayland, do not draw a window that is out of sight, and then no picture comes.
    let late;
    const undrawn = new Promise((_, reject) => { late = setTimeout(() => reject(Error('El sistema no está dibujando la ventana, porque está oculta o minimizada. Pedí area "esquema", que se dibuja aparte.')), 12000); });
    undrawn.catch(() => {});
    const shoot = rect => Promise.race([web.capturePage(rect), undrawn]);
    let drawn = false;
    web.executeJavaScript('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))', true).catch(() => {}).then(() => { drawn = true; });
    try {
      for (let tries = 0; tries < 20 && !drawn; tries++) { web.invalidate(); await shoot(); await pause(40); }
      web.invalidate();
      await shoot();
      await pause(80);
      const image = await shoot(rect);
      return { png: image.toPNG().toString('base64'), ...image.getSize() };
    } finally { clearTimeout(late); }
  };
  const AREAS = { ventana: null, esquema: 'esquema', osciloscopio: 'osciloscopio', analisis: 'analisis', componentes: 'componentes', mediciones: 'mediciones', problemas: 'problemas', protocolo: 'protocolo' };
  // Commands that also touch files, so they live here and not in the page.
  const host = {
    'file.open': {
      summary: 'Abre un archivo desde su ruta: un proyecto .circuitlab o .json, un esquema de KiCad con todas sus hojas, o una netlist SPICE. El circuito que estaba abierto queda en Proyectos.',
      ui: 'Archivo → Abrir', params: { path: 'ruta completa del .circuitlab, .json, .kicad_sch, .kicad_pro, .cir, .sp o .net' },
      run: async ({ path: value }) => {
        if (KICAD.test(value)) {
          const bundle = await readKicadBundle(filePath(value, KICAD, 'un archivo .kicad_sch o .kicad_pro'));
          if (!bundle.sheets.length) throw Error('No se encontró el esquema ' + value + '.');
          return renderer('project.importKicad', { bundle });
        }
        if (SPICE.test(value)) return renderer('project.importSpice', { text: await read(filePath(value, SPICE, 'una netlist')), name: path.basename(value).replace(SPICE, '') });
        const file = filePath(value, PROJECT, 'un archivo .circuitlab, .json, .kicad_sch, .kicad_pro, .cir, .sp o .net');
        const result = await renderer('project.load', { project: JSON.parse(await checkProject(await read(file))) });
        await adopt(file);
        return { ...result, file };
      },
    },
    'board.open': {
      summary: 'Lee una placa de KiCad desde su archivo para el circuito que está abierto, y sus cables toman la medida de las pistas. Un proyecto de KiCad ya trae la suya con file.open.',
      ui: 'Panel inferior → Placa → Actualizar', params: { path: 'ruta completa del .kicad_pcb' },
      run: async ({ path: value }) => { const file = filePath(value, BOARD, 'un archivo .kicad_pcb'); return renderer('board.load', { name: path.basename(file), text: await read(file) }); },
    },
    'file.openKicad': {
      summary: 'Abre un esquema de KiCad desde su ruta, con todas sus hojas. Es lo mismo que file.open.',
      ui: 'Archivo → Abrir esquema de KiCad', params: { path: 'ruta completa del .kicad_sch o .kicad_pro' },
      run: ({ path: value }) => { filePath(value, KICAD, 'un archivo .kicad_sch o .kicad_pro'); return host['file.open'].run({ path: value }); },
    },
    'file.save': {
      summary: 'Guarda el circuito abierto en un archivo .circuitlab. Sin path, en el archivo que ya tiene.',
      ui: 'Archivo → Guardar y Guardar como', params: { path: 'ruta completa del .circuitlab · opcional si ya tiene archivo', overwrite: 'true reemplaza otro archivo que ya exista · opcional' },
      run: async ({ path: value, overwrite = false } = {}) => {
        const own = currentFile.get();
        if (value === undefined && !own) throw Error('Este circuito todavía no tiene un archivo: falta path.');
        const file = value === undefined ? own : filePath(PROJECT.test(value) || path.extname(String(value)) ? value : value + '.circuitlab', PROJECT, 'una ruta terminada en .circuitlab o .json');
        const handed = await ask('globalThis.circuitlab.hand()'), content = await checkProject(JSON.stringify(handed.document, null, 2));
        await write(file, content, { overwrite, own: file === own });
        await adopt(file, handed.ticket);
        return { file, bytes: Buffer.byteLength(content) };
      },
    },
    'file.export': {
      summary: 'Exporta a un archivo según su extensión: .png y .svg (el esquema), .pdf (plano con lista de materiales), .csv (materiales o mediciones) y .cir (netlist SPICE).',
      ui: 'Exportar', params: { path: 'ruta completa con su extensión', what: 'en .csv: materiales | mediciones · por defecto mediciones', refs: 'en imágenes, solo estas partes · opcional', sheet: 'en imágenes, una hoja · opcional', width: 'en .png, píxeles de ancho · opcional', signals: 'en las mediciones, qué señales · opcional', overwrite: 'true reemplaza un archivo que ya exista · opcional' },
      run: async ({ path: value, what = 'mediciones', refs, sheet, width, signals, overwrite = false } = {}) => {
        const file = filePath(value, /\.(png|svg|pdf|csv|cir)$/i, 'una ruta terminada en .png, .svg, .pdf, .csv o .cir'), kind = path.extname(file).slice(1).toLowerCase(), some = { ...(refs ? { refs } : {}), ...(sheet !== undefined ? { sheet } : {}) };
        if (kind === 'csv' && !['materiales', 'mediciones'].includes(what)) throw Error('what debe ser materiales o mediciones.');
        let content;
        if (kind === 'png') content = Buffer.from((await renderer('view.picture', { ...some, width: width ?? 3000, format: 'png' })).png, 'base64');
        else if (kind === 'svg') content = (await renderer('view.picture', { ...some, format: 'svg' })).svg;
        else if (kind === 'cir') content = (await renderer('schematic.spice', {})).text;
        else if (kind === 'csv') content = (await renderer(what === 'materiales' ? 'schematic.materials' : 'simulation.table', { format: 'csv', ...(what === 'mediciones' && signals ? { signals } : {}) })).text;
        else { await renderer('view.print', {}); content = await page().printToPDF({ printBackground: true, landscape: true, pageSize: 'A4', margins: { marginType: 'none' } }); }
        await write(file, content, { overwrite });
        return { file, bytes: Buffer.byteLength(content) };
      },
    },
    'firmware.load': {
      summary: 'Lee un programa desde un archivo, lo comprueba y lo carga en una placa. La extensión dice el lenguaje: .ino (Arduino), .c, .asm o .S (ensamblador AVR) y .hex (compilado).',
      ui: 'Código → Abrir… y Programar', params: { ref: 'referencia de la placa', path: 'ruta completa del .ino, .cpp, .txt, .c, .asm, .S o .hex' },
      run: async ({ ref, path: value }) => { const file = filePath(value, SKETCH, 'un archivo .ino, .cpp, .txt, .c, .asm, .S o .hex'); return renderer('firmware.set', { ref, source: await read(file), file: path.basename(file) }); },
    },
    'firmware.save': {
      summary: 'Guarda el programa de una placa en un archivo. Uno en ensamblador también se guarda compilado, como .hex, para programar un chip de verdad.',
      ui: 'Código → Guardar y Exportar .hex', params: { ref: 'referencia de la placa', path: 'ruta completa del .ino, .c, .asm, .S o .hex', overwrite: 'true reemplaza un archivo que ya exista · opcional' },
      run: async ({ ref, path: value, overwrite = false } = {}) => {
        const file = filePath(value, PROGRAM, 'una ruta terminada en .ino, .c, .asm, .S o .hex'), { language, source } = await renderer('firmware.get', { ref }), end = path.extname(file).toLowerCase(), kind = end === '.s' ? 'asm' : end === '.ino' ? 'arduino' : end.slice(1);
        if (kind !== language && !(kind === 'hex' && language === 'asm')) throw Error(`El programa de ${ref} no se guarda como ${end}: es ${{ arduino: '.ino', c: '.c', asm: '.asm, y también .hex', hex: '.hex' }[language]}.`);
        const content = kind === 'hex' ? (await renderer('firmware.listing', { ref, format: 'hex' })).text : source;
        await write(file, content, { overwrite });
        return { file, bytes: Buffer.byteLength(content) };
      },
    },
    'view.capture': {
      summary: 'Imagen PNG de la ventana, del esquema o de un panel. El esquema se dibuja al tamaño pedido, sea cual sea el zoom. La guarda en path o la devuelve en base64.',
      ui: null, gap: 'La interfaz no tiene un botón para capturar la ventana.',
      params: { area: Object.keys(AREAS).join(' | ') + ' · por defecto ventana', refs: 'del esquema, solo estas partes y lo que las rodea · opcional', sheet: 'del esquema, una hoja · opcional', width: 'del esquema, píxeles de ancho · por defecto entre 1400 y 2000, según lo que haga falta para leerlo', path: 'ruta completa .png · opcional', overwrite: 'true reemplaza un archivo que ya exista · opcional' },
      run: async ({ area, refs, sheet, width, path: value, overwrite = false } = {}) => {
        const wanted = String(area ?? (refs || sheet !== undefined ? 'esquema' : 'ventana')).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        if (!Object.hasOwn(AREAS, wanted)) throw Error(`area debe ser ${Object.keys(AREAS).join(', ')}.`);
        const target = value === undefined ? null : filePath(value, /\.png$/i, 'una ruta terminada en .png');
        const shot = wanted === 'esquema' ? await picture({ ...(refs ? { refs } : {}), ...(sheet !== undefined ? { sheet } : {}), ...(width ? { width } : {}) }) : await grab(wanted === 'ventana' ? undefined : await renderer('view.region', { panel: AREAS[wanted] }));
        if (!target) return shot;
        await write(target, Buffer.from(shot.png, 'base64'), { overwrite });
        return { path: target, ...(shot.width ? { width: shot.width, height: shot.height } : {}) };
      },
    },
  };
  const known = (name, args) => { const wrong = Object.keys(args ?? {}).filter(key => !(key in host[name].params)); if (wrong.length) throw Error(`${name} no tiene ${wrong.length > 1 ? 'los parámetros' : 'el parámetro'} ${wrong.join(', ')}. Tiene: ${Object.keys(host[name].params).join(', ')}.`); };
  const execute = async (command, args) => {
    try {
      if (Object.hasOwn(host, command)) { known(command, args); return { ok: true, result: await host[command].run(args ?? {}) }; }
      return { ok: true, result: await renderer(command, args) };
    } catch (error) { return { ok: false, error: error?.message || String(error) }; }
  };
  /** Runs a command after those that came before. With a `signal`, whoever asked for it can change their mind. */
  const run = (command, args, signal) => {
    if (IMMEDIATE.has(command)) return execute(command, args);
    activity.waiting++;
    const step = queue.then(async () => {
      activity.waiting--;
      if (signal?.aborted) return { ok: false, error: 'Se canceló antes de empezar.' };
      Object.assign(activity, { command, since: Date.now() }); onActivity(state());
      // If the window failed before, it is being opened again.
      await pageReady();
      // Only a simulation can be stopped halfway: the rest ends in an instant.
      const stop = () => void execute('simulation.cancel', {});
      signal?.addEventListener('abort', stop, { once: true });
      try { return await execute(command, args); } finally {
        signal?.removeEventListener('abort', stop);
        Object.assign(activity, { command: null, since: 0, done: activity.done + 1, last: command }); onActivity(state());
      }
    });
    queue = step.catch(() => {});
    return step;
  };
  const state = () => ({ busy: activity.command ? { command: activity.command, seconds: Math.round((Date.now() - activity.since) / 100) / 10 } : null, waiting: activity.waiting, done: activity.done, last: activity.last });
  const list = async () => [
    ...Object.entries(host).map(([name, c]) => ({ name, summary: c.summary, ui: c.ui, ...(c.gap ? { gap: c.gap } : {}), params: c.params })),
    ...(await renderer('help', {})),
  ];
  /** How far the calculation is, without waiting for a window that does not answer. */
  const progress = async () => { let timer; try { return await Promise.race([page().executeJavaScript('globalThis.circuitlab?.status?.()', true), new Promise(resolve => { timer = setTimeout(() => resolve(null), 1500); })]); } catch { return null; } finally { clearTimeout(timer); } };

  let server = null, stopServer = null, hidden = false, idle = null, listen = null;
  const servers = [];
  /** The same window, also on the port that somebody else asks for. */
  const also = async port => { if (servers.some(s => s.address()?.port === port)) return; await listen(port); };
  // Which assistants have used the window, and when: several may share one.
  const clients = new Map();
  /** Someone is looking at the window: from now on, only they close it. */
  function shown() { hidden = false; clearTimeout(idle); }
  async function serve(port = 0, options = {}) {
    hidden = !!options.hidden;
    await pageReady();
    const token = crypto.randomBytes(24).toString('hex'), expected = Buffer.from('Bearer ' + token), file = path.join(profileRoot, 'automation.json');
    const authorized = header => { const given = Buffer.from(String(header || '')); return given.length === expected.length && crypto.timingSafeEqual(given, expected); };
    const wake = () => { if (!hidden) return; clearTimeout(idle); idle = setTimeout(() => activity.command ? wake() : quit(), IDLE_LIMIT); idle.unref?.(); };
    const answer = async (request, response) => {
      const send = (code, body) => { if (response.destroyed) return; response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(body)); };
      // Whoever hangs up no longer wants what they asked for.
      const abort = new AbortController(); response.on('close', () => { if (!response.writableEnded) abort.abort(); });
      try {
        // Only a process on this machine that can read the profile has the token, and a web
        // page never gets an answer.
        if (request.headers.origin || !/^(127\.0\.0\.1|localhost):\d+$/.test(request.headers.host || '')) return send(403, { ok: false, error: 'No se aceptan pedidos de páginas web.' });
        if (!authorized(request.headers.authorization)) return send(401, { ok: false, error: 'Falta el token de automation.json.' });
        wake();
        const client = String(request.headers['x-circuitlab-client'] || '').slice(0, 64); if (client) clients.set(client, Date.now());
        if (request.method === 'GET') {
          if (request.url === '/health') return send(200, { ok: true, result: { version: app.getVersion(), pid: process.pid, hidden, ...state() } });
          if (request.url === '/status') return send(200, { ok: true, result: { ...state(), simulation: await progress() } });
          if (request.url === '/commands') return send(200, { ok: true, result: await list() });
        }
        if (request.method !== 'POST' || !['/run', '/batch', '/quit'].includes(request.url)) return send(404, { ok: false, error: 'Usá GET /health, /status o /commands, y POST /run, /batch o /quit.' });
        const chunks = [];
        let size = 0;
        for await (const chunk of request) {
          size += chunk.length;
          if (size > BODY_LIMIT) return send(413, { ok: false, error: 'El pedido supera 64 MB.' });
          chunks.push(chunk);
        }
        if (request.url === '/quit') {
          // A person's window is theirs to close.
          if (!hidden) return send(409, { ok: false, error: 'La ventana está a la vista: la cierra quien la usa.' });
          clients.delete(client);
          if ([...clients.values()].some(seen => Date.now() - seen < IDLE_LIMIT)) return send(409, { ok: false, error: 'Otro asistente está usando la ventana.' });
          send(200, { ok: true }); setTimeout(quit, 50); return;
        }
        let body;
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(400, { ok: false, error: 'El cuerpo debe ser JSON.' }); }
        if (request.url === '/run') { if (typeof body?.command !== 'string') return send(400, { ok: false, error: 'Falta command: el cuerpo es {"command":…,"args":{…}}.' }); const reply = await run(body?.command, body?.args, abort.signal); return send(reply.ok ? 200 : 422, reply); }
        const steps = body?.commands;
        if (!Array.isArray(steps)) return send(400, { ok: false, error: `${steps === undefined ? 'Falta commands' : 'commands no es una lista'}: el cuerpo es {"commands":[{"command":…,"args":{…}}]}.${steps === undefined && body && typeof body === 'object' && Object.keys(body).length ? ' Trae: ' + Object.keys(body).slice(0, 8).join(', ') + '.' : ''}` });
        if (body.continueOnError !== undefined && typeof body.continueOnError !== 'boolean') return send(400, { ok: false, error: 'continueOnError debe ser true o false.' });
        const results = [];
        for (const step of steps) {
          if (abort.signal.aborted) break;
          const reply = await run(step?.command, step?.args, abort.signal);
          results.push(reply);
          if (!reply.ok && !body.continueOnError) break;
        }
        return send(200, { ok: results.length === steps.length && results.every(r => r.ok), results });
      } catch (error) { return send(500, { ok: false, error: error?.message || String(error) }); }
    };
    listen = async wanted => {
      const made = http.createServer(answer);
      // A long simulation is a long answer, not a broken connection.
      made.requestTimeout = 0;
      await new Promise((resolve, reject) => { made.once('error', reject); made.listen(wanted, '127.0.0.1', resolve); });
      servers.push(made); return made;
    };
    server = await listen(port);
    const info = { url: `http://127.0.0.1:${server.address().port}`, token, pid: process.pid, version: app.getVersion(), started: new Date().toISOString() };
    // Whoever reads it can drive the program, so on a shared machine it is only for its owner.
    await atomicWrite(file, JSON.stringify(info, null, 2), { mode: 0o600 });
    wake();
    // Sent away by the person, an assistant finds it written instead of waiting for a window that will not come.
    stopServer = async ({ refuse = false } = {}) => { if (!server) return; server = null; clearTimeout(idle); for (const closing of servers.splice(0)) { closing.close(); closing.closeAllConnections?.(); } await (refuse ? atomicWrite(file, JSON.stringify({ refused: true, pid: process.pid })) : fs.rm(file, { force: true })).catch(() => {}); };
    // There is no time to wait for anything when the program ends: the file goes at once.
    app.on('will-quit', () => { void stopServer?.(); try { rmSync(file, { force: true }); } catch {} });
    return info;
  }

  async function script(file, out) {
    await pageReady();
    const source = JSON.parse(await fs.readFile(path.resolve(file), 'utf8'));
    const steps = Array.isArray(source) ? source : source?.commands;
    if (!Array.isArray(steps)) throw Error('El guion debe ser una lista de {command, args} o un objeto {commands:[…]}.');
    const results = [];
    for (const step of steps) {
      const reply = await run(step?.command, step?.args);
      results.push({ command: step?.command, ...reply });
      if (!reply.ok && !source.continueOnError) break;
    }
    const ok = results.length === steps.length && results.every(r => r.ok);
    const target = path.resolve(out || String(file).replace(/\.json$/i, '') + '.resultado.json');
    await atomicWrite(target, JSON.stringify({ ok, results }, null, 2));
    return { ok, target };
  }

  return { run, list, serve, also, script, state, shown, stop: async options => stopServer?.(options) };
}

module.exports = { createAutomation };
