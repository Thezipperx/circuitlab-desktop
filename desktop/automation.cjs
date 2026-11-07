'use strict';
// The automation channel: an assistant or a script drives CircuitLab with the same
// commands the interface uses (dist/automation.mjs). It stays off unless the app starts
// with --automation, a server on this machine that asks for the token written in the
// profile, or with --automation-script, which runs a list of commands and quits.
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const KICAD_FILE = /\.kicad_(pro|pcb|sch)$/i;

function createAutomation({ app, window, ready, readKicadBundle, atomicWrite, readProjectFile, profileRoot }) {
  // Commands run one at a time, in the order they arrive, as a person would issue them.
  let queue = Promise.resolve();
  const renderer = async (command, args) => {
    const web = window()?.webContents;
    if (!web || web.isDestroyed()) throw Error('La ventana de CircuitLab no está abierta.');
    const reply = await web.executeJavaScript(`globalThis.circuitlab.run(${JSON.stringify(String(command))},${JSON.stringify(args ?? {})})`, true);
    if (!reply || !reply.ok) throw Error(reply?.error || 'El comando falló.');
    return reply.result;
  };
  const kicadPath = (value, pattern = KICAD_FILE, what = 'un archivo .kicad_pro, .kicad_sch o .kicad_pcb') => {
    if (typeof value !== 'string' || !pattern.test(value)) throw Error(`path debe ser ${what}.`);
    return path.resolve(value);
  };
  // Commands that also touch files, so they live here and not in the page.
  const host = {
    'file.openKicad': {
      summary: 'Abre un proyecto KiCad desde su ruta. Con board:false abre solo el esquema y las reglas, para hacer la placa desde cero.',
      ui: 'Archivo → Abrir proyecto KiCad', params: { path: 'ruta del .kicad_pro, .kicad_sch o .kicad_pcb', board: 'boolean · por defecto true' },
      run: async ({ path: file, board = true }) => {
        const bundle = await readKicadBundle(kicadPath(file));
        if (!board) delete bundle.pcb;
        return renderer('project.importKicad', { bundle });
      },
    },
    'file.saveBoard': {
      summary: 'Guarda la placa abierta como .kicad_pcb en la ruta dada.',
      ui: 'Exportar → Placa KiCad', params: { path: 'ruta terminada en .kicad_pcb' },
      run: async ({ path: file }) => {
        const target = kicadPath(file, /\.kicad_pcb$/i, 'una ruta terminada en .kicad_pcb');
        const { text } = await renderer('pcb.export', {});
        await fs.mkdir(path.dirname(target), { recursive: true });
        await atomicWrite(target, text);
        return { path: target, bytes: Buffer.byteLength(text) };
      },
    },
    'file.compareBoard': {
      summary: 'Compara la placa abierta con un .kicad_pcb: huellas, pistas, vías, zonas, dibujos y redes.',
      ui: null, gap: 'No hay comparación de placas en la interfaz.', params: { path: 'ruta del .kicad_pcb de referencia' },
      run: async ({ path: file }) => renderer('pcb.compare', { text: await readProjectFile(kicadPath(file, /\.kicad_pcb$/i, 'un .kicad_pcb')) }),
    },
    'view.capture': {
      summary: 'Captura la ventana como PNG: la guarda en path o la devuelve en base64.',
      ui: null, params: { path: 'ruta .png · opcional' },
      run: async ({ path: file } = {}) => {
        // Panels and canvas are brought up to date and repainted, so the picture is the current state.
        await renderer('view.refresh', {});
        // A window out of sight hands over its last frame first: the second capture is the current one.
        const web = window().webContents;
        web.invalidate();
        await web.capturePage();
        await new Promise(resolve => setTimeout(resolve, 150));
        const image = await web.capturePage(), png = image.toPNG(), size = image.getSize();
        if (!file) return { png: png.toString('base64'), ...size };
        const target = kicadPath(file, /\.png$/i, 'una ruta terminada en .png');
        await fs.mkdir(path.dirname(target), { recursive: true });
        await atomicWrite(target, png);
        return { path: target, ...size };
      },
    },
  };
  const run = (command, args) => {
    const step = queue.then(async () => {
      try {
        const own = host[command];
        return { ok: true, result: own ? await own.run(args ?? {}) : await renderer(command, args) };
      } catch (error) { return { ok: false, error: error?.message || String(error) }; }
    });
    queue = step.catch(() => {});
    return step;
  };
  const list = async () => [
    ...Object.entries(host).map(([name, c]) => ({ name, summary: c.summary, ui: c.ui, ...(c.gap ? { gap: c.gap } : {}), params: c.params })),
    ...(await renderer('help', {})),
  ];

  async function serve(port = 0) {
    await ready;
    const token = crypto.randomBytes(24).toString('hex');
    const server = http.createServer(async (request, response) => {
      const send = (code, body) => { response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(body)); };
      try {
        // Only a process on this machine that can read the profile has the token, and a web
        // page never gets an answer.
        if (request.headers.origin) return send(403, { ok: false, error: 'No se aceptan pedidos de páginas web.' });
        if (request.headers.authorization !== `Bearer ${token}`) return send(401, { ok: false, error: 'Falta el token de automation.json.' });
        if (request.method === 'GET' && request.url === '/commands') return send(200, { ok: true, result: await list() });
        if (request.method !== 'POST' || !['/run', '/batch'].includes(request.url)) return send(404, { ok: false, error: 'Usá GET /commands, POST /run o POST /batch.' });
        const chunks = [];
        let size = 0;
        for await (const chunk of request) {
          size += chunk.length;
          if (size > 64e6) return send(413, { ok: false, error: 'El pedido supera 64 MB.' });
          chunks.push(chunk);
        }
        let body;
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(400, { ok: false, error: 'El cuerpo debe ser JSON.' }); }
        if (request.url === '/run') { const reply = await run(body?.command, body?.args); return send(reply.ok ? 200 : 422, reply); }
        const results = [];
        for (const step of Array.isArray(body?.commands) ? body.commands : []) {
          const reply = await run(step?.command, step?.args);
          results.push(reply);
          if (!reply.ok && !body.continueOnError) break;
        }
        return send(200, { ok: results.length === (body?.commands?.length ?? 0) && results.every(r => r.ok), results });
      } catch (error) { return send(500, { ok: false, error: error?.message || String(error) }); }
    });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
    const file = path.join(profileRoot, 'automation.json');
    const info = { url: `http://127.0.0.1:${server.address().port}`, token, pid: process.pid, version: app.getVersion(), started: new Date().toISOString() };
    await atomicWrite(file, JSON.stringify(info, null, 2));
    app.on('will-quit', () => { server.close(); void fs.rm(file, { force: true }).catch(() => {}); });
    return info;
  }

  async function script(file, out) {
    await ready;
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

  return { run, list, serve, script };
}

module.exports = { createAutomation };
