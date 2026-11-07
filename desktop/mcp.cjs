'use strict';
// MCP server for assistants such as Claude: it speaks the Model Context Protocol on stdin and
// stdout and drives a CircuitLab window through its automation channel, opening one with
// automation on if none is listening. It runs as plain Node: `CircuitLab.exe --mcp` relaunches
// itself this way, or an assistant runs this file with ELECTRON_RUN_AS_NODE=1.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const PROTOCOL = '2025-06-18';
const profile = process.env.CIRCUITLAB_PROFILE ? path.resolve(process.env.CIRCUITLAB_PROFILE)
  : path.join(process.env.APPDATA || path.join(require('node:os').homedir(), process.platform === 'darwin' ? 'Library/Application Support' : '.config'), 'CircuitLab Desktop');
const send = message => process.stdout.write(JSON.stringify(message) + '\n');
const log = text => process.stderr.write('[circuitlab-mcp] ' + text + '\n');

// In the installed app this file sits outside the archive that holds package.json.
let version = '0';
for (const dir of [path.join(__dirname, '..'), path.join(__dirname.replace(/app\.asar\.unpacked/, 'app.asar'), '..')]) {
  try { version = require(path.join(dir, 'package.json')).version; break; } catch {}
}

// ---- the CircuitLab window ---------------------------------------------------------------
function endpoint() {
  try { const info = JSON.parse(fs.readFileSync(path.join(profile, 'automation.json'), 'utf8')); return info.url && info.token ? info : null; } catch { return null; }
}
async function call(info, route, body) {
  const response = await fetch(info.url + route, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + info.token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return response.json();
}
let launching = null;
async function connection() {
  const known = endpoint();
  if (known) { try { await call(known, '/commands'); return known; } catch {} }
  launching ??= launch().finally(() => { launching = null; });
  return launching;
}
async function launch() {
  // Without ELECTRON_RUN_AS_NODE the same executable is CircuitLab with its window. If one is
  // already open, the new start hands it the --automation switch and leaves.
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const dev = /^electron(\.exe)?$/i.test(path.basename(process.execPath));
  const args = [...(dev ? [path.join(__dirname, '..')] : []), '--automation', ...(process.env.CIRCUITLAB_PROFILE ? ['--user-data-dir=' + profile] : []), ...(process.env.CIRCUITLAB_HIDDEN ? ['--hidden'] : [])];
  const stale = endpoint();
  log('abriendo CircuitLab con la automatización activa');
  spawn(process.execPath, args, { detached: true, stdio: 'ignore', env, windowsHide: false }).unref();
  const until = Date.now() + 90000;
  while (Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, 400));
    const info = endpoint();
    if (!info || (stale && info.token === stale.token)) continue;
    try { await call(info, '/commands'); return info; } catch {}
  }
  throw Error('CircuitLab no abrió su canal de automatización. Abrilo a mano y volvé a intentar.');
}

// ---- tools -------------------------------------------------------------------------------
const tools = [
  { name: 'circuitlab_commands', description: 'Lists the CircuitLab commands with what each does and its parameters. Call it first. detail:true adds the interface control that does the same (ui) or what the interface lacks (gap).',
    inputSchema: { type: 'object', properties: { prefix: { type: 'string', description: 'Only commands starting with this, e.g. "pcb." or "file."' }, detail: { type: 'boolean' } } } },
  { name: 'circuitlab_run', description: 'Runs one CircuitLab command, e.g. {"command":"file.openKicad","args":{"path":"C:/proj/board.kicad_pro"}} or {"command":"pcb.drc"}. Edits go to the open project and can be undone with pcb.undo. To save the board use file.saveBoard, not pcb.export.',
    inputSchema: { type: 'object', properties: { command: { type: 'string' }, args: { type: 'object' } }, required: ['command'] } },
  { name: 'circuitlab_batch', description: 'Runs several commands in order, e.g. many pcb.track or pcb.via steps, and answers only how many ran and which failed. details:true also returns every result. Stops at the first error unless continueOnError is true.',
    inputSchema: { type: 'object', properties: { commands: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, args: { type: 'object' } }, required: ['command'] } }, continueOnError: { type: 'boolean' }, details: { type: 'boolean' } }, required: ['commands'] } },
  { name: 'circuitlab_script', description: 'Runs a plan saved in a .json file: a list of {command, args}, or {commands:[…], continueOnError}, the format of --automation-script. Best for long sequences: write the file with a short program instead of listing every step here. Answers like circuitlab_batch.',
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, continueOnError: { type: 'boolean' }, details: { type: 'boolean' } }, required: ['path'] } },
  { name: 'circuitlab_capture', description: 'Returns a picture of the CircuitLab window as it is now, to look at the board or the schematic.',
    inputSchema: { type: 'object', properties: {} } },
];
// Answers are compact JSON and stay under about 10 000 tokens: past that, the longest list is
// cut and the answer says so and how to ask for less.
const LIMIT = 30000;
function fit(value) {
  const whole = JSON.stringify(value);
  if (whole.length <= LIMIT) return whole;
  const keep = (list, room) => { let lo = 0, hi = list.length; while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (JSON.stringify(list.slice(0, mid)).length <= room) lo = mid; else hi = mid - 1; } return lo; };
  const advice = 'Pedí menos con refs, keys o limit, o guardá a un archivo con file.saveBoard.';
  if (Array.isArray(value)) {
    const shown = keep(value, LIMIT - 400);
    return JSON.stringify({ truncated: { total: value.length, shown, note: `Respuesta recortada a ${shown} de ${value.length}. ${advice}` }, items: value.slice(0, shown) });
  }
  if (value && typeof value === 'object') {
    const [key] = Object.entries(value).filter(([, v]) => Array.isArray(v)).sort((a, b) => JSON.stringify(b[1]).length - JSON.stringify(a[1]).length)[0] || [];
    if (key) {
      const room = LIMIT - 400 - JSON.stringify({ ...value, [key]: [] }).length;
      if (room > 0) {
        const shown = keep(value[key], room);
        return JSON.stringify({ truncated: { list: key, total: value[key].length, shown, note: `${key} recortada a ${shown} de ${value[key].length}. ${advice}` }, ...value, [key]: value[key].slice(0, shown) });
      }
    }
  }
  return whole.slice(0, LIMIT) + ` …[recortado: ${whole.length} caracteres en total. ${advice}]`;
}
const text = value => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : fit(value) }] });
// What a list of steps did: how many ran and which failed, unless every result is asked for.
function summary(reply, steps, details) {
  const results = Array.isArray(reply.results) ? reply.results : [];
  const failed = results.map((r, index) => r.ok ? null : { index, command: steps[index]?.command, error: r.error }).filter(Boolean);
  return { ok: !!reply.ok, count: results.length, ...(results.length < steps.length ? { notRun: steps.length - results.length } : {}), failed, ...(details ? { results } : {}) };
}
// Commands whose answer does not belong in a conversation get pointed elsewhere.
function tooLarge(command, args = {}) {
  if (command === 'pcb.export') return 'pcb.export devuelve la placa entera, demasiado grande para la conversación. Usá file.saveBoard {"path":"…/placa.kicad_pcb"} y leé el archivo si hace falta.';
  if (command === 'view.capture' && !args.path) return 'Para ver la ventana usá la herramienta circuitlab_capture. view.capture con {"path":"…/captura.png"} la guarda en un archivo.';
  return null;
}
async function runSteps(info, steps, { continueOnError = false, details = false } = {}) {
  if (!Array.isArray(steps) || !steps.length) throw Error('Hace falta una lista de pasos {command, args}.');
  const reply = await call(info, '/batch', { commands: steps, continueOnError: !!continueOnError });
  const result = summary(reply, steps, details);
  return { ...text(result), ...(result.ok ? {} : { isError: true }) };
}
async function runTool(name, args = {}) {
  const info = await connection();
  if (name === 'circuitlab_commands') {
    const reply = await call(info, '/commands');
    if (!reply.ok) throw Error(reply.error);
    const list = args.prefix ? reply.result.filter(c => c.name.startsWith(args.prefix)) : reply.result;
    return text(args.detail ? list : list.map(({ name, summary, params }) => ({ name, summary, params })));
  }
  if (name === 'circuitlab_run') {
    const refused = tooLarge(args.command, args.args);
    if (refused) throw Error(refused);
    const reply = await call(info, '/run', { command: args.command, args: args.args || {} });
    if (!reply.ok) throw Error(reply.error);
    return text(reply.result ?? { ok: true });
  }
  if (name === 'circuitlab_batch') return runSteps(info, args.commands, args);
  if (name === 'circuitlab_script') {
    if (typeof args.path !== 'string' || !/\.json$/i.test(args.path)) throw Error('path debe ser un archivo .json con la lista de pasos.');
    let plan;
    try { plan = JSON.parse(fs.readFileSync(path.resolve(args.path), 'utf8')); } catch (failure) { throw Error('No se pudo leer el guion: ' + failure.message); }
    const steps = Array.isArray(plan) ? plan : plan?.commands;
    return runSteps(info, steps, { continueOnError: args.continueOnError ?? plan?.continueOnError, details: args.details });
  }
  if (name === 'circuitlab_capture') {
    const reply = await call(info, '/run', { command: 'view.capture', args: {} });
    if (!reply.ok) throw Error(reply.error);
    return { content: [{ type: 'image', data: reply.result.png, mimeType: 'image/png' }] };
  }
  throw Error('Herramienta desconocida: ' + name);
}

// ---- protocol ----------------------------------------------------------------------------
const instructions = 'CircuitLab is a circuit simulator and PCB editor compatible with KiCad. Start with circuitlab_commands. ' +
  'file.openKicad opens a KiCad project by path; pcb.* commands edit the board the way the interface does; pcb.drc and pcb.connectivity check it; ' +
  'file.compareBoard compares it with another .kicad_pcb; file.saveBoard writes it; circuitlab_capture shows the window. ' +
  'Answers are kept short: narrow lists with refs, keys or limit, and for long sequences of steps write a .json plan and run it with circuitlab_script.';
async function handle(message) {
  const { id, method, params } = message;
  const reply = result => { if (id !== undefined) send({ jsonrpc: '2.0', id, result }); };
  const error = (code, text) => { if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code, message: text } }); };
  try {
    if (method === 'initialize') return reply({ protocolVersion: params?.protocolVersion || PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'circuitlab', version }, instructions });
    if (method === 'notifications/initialized' || method?.startsWith('notifications/')) return;
    if (method === 'ping') return reply({});
    if (method === 'tools/list') return reply({ tools });
    if (method === 'tools/call') {
      try { return reply(await runTool(params?.name, params?.arguments || {})); }
      catch (failure) { return reply({ ...text(failure.message || String(failure)), isError: true }); }
    }
    return error(-32601, 'Método no disponible: ' + method);
  } catch (failure) { return error(-32603, failure.message || String(failure)); }
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buffer += chunk;
  let at;
  while ((at = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, at).trim();
    buffer = buffer.slice(at + 1);
    if (!line) continue;
    let message;
    try { message = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } }); continue; }
    void handle(message);
  }
});
process.stdin.on('end', () => process.exit(0));
log('listo · perfil ' + profile);
