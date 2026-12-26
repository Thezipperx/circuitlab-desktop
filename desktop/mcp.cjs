'use strict';
// MCP server for assistants such as Claude or Codex: it speaks the Model Context Protocol on stdin and
// stdout and drives a CircuitLab Studio window through its automation channel, opening one with
// automation on if none is listening. It runs as plain Node: `CircuitLab Studio --mcp` starts itself
// again this way, or an assistant runs this file with ELECTRON_RUN_AS_NODE=1.
//
//   CIRCUITLAB_PROFILE   folder of the profile, to work apart from the person's window
//   CIRCUITLAB_HIDDEN=1  opens the window out of sight, and closes it when the assistant leaves
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { createProtocol } = require('./mcp-protocol.cjs');
const { withSession, appImageOf, windowEnv } = require('./mcp-session.cjs');

const env = withSession(process.env);
const configRoot = env.APPDATA || (process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support') : env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'));
const profile = env.CIRCUITLAB_PROFILE ? path.resolve(env.CIRCUITLAB_PROFILE) : path.join(configRoot, 'CircuitLab Desktop');
const hidden = /^(1|true|si|sí|yes)$/i.test(env.CIRCUITLAB_HIDDEN || '');
const client = randomUUID();
const send = message => process.stdout.write(JSON.stringify(message) + '\n');
const log = text => process.stderr.write('[circuitlab-mcp] ' + text + '\n');

// In the installed app this file sits outside the archive that holds package.json.
let version = '0';
for (const dir of [path.join(__dirname, '..'), path.join(__dirname.replace(/app\.asar\.unpacked/, 'app.asar'), '..')]) {
  try { version = require(path.join(dir, 'package.json')).version; break; } catch {}
}

// ---- the CircuitLab Studio window ---------------------------------------------------------------
function endpoint() {
  try { const info = JSON.parse(fs.readFileSync(path.join(profile, 'automation.json'), 'utf8')); return info.refused || info.url && info.token ? info : null; } catch { return null; }
}
const running = pid => { try { process.kill(pid, 0); return true; } catch (failure) { return failure.code === 'EPERM'; } };
/** A request to the window. It waits as long as the work takes: only `signal` or `timeout` cut it short. */
function call(info, route, body, { signal, timeout } = {}) {
  return new Promise((resolve, reject) => {
    const content = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const request = http.request(info.url + route, { method: content ? 'POST' : 'GET', signal, headers: { authorization: 'Bearer ' + info.token, 'x-circuitlab-client': client, ...(content ? { 'content-type': 'application/json', 'content-length': content.length } : {}) } }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(Error('CircuitLab Studio dio una respuesta que no se entiende.')); } });
    });
    if (timeout) request.setTimeout(timeout, () => request.destroy(Error('CircuitLab Studio no respondió a tiempo.')));
    request.on('error', reject);
    request.end(content);
  });
}
const alive = info => call(info, '/health', undefined, { timeout: 2500 }).then(() => true, () => false);
let launching = null, launched = false, keeping = null;
async function connection() {
  const known = endpoint();
  if (known?.refused && running(known.pid)) throw Error('La persona cortó el acceso de los asistentes a CircuitLab Studio. Se vuelve a permitir en Ayuda → Conectar un asistente.');
  if (known?.url && await alive(known)) return known;
  launching ??= launch().finally(() => { launching = null; });
  return launching;
}
async function launch() {
  if (process.platform === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY) throw Error('No hay una sesión gráfica donde abrir CircuitLab Studio. En un servidor, corré el asistente con xvfb-run; en un escritorio, agregá DISPLAY o WAYLAND_DISPLAY a las variables de este servidor en la configuración del asistente.');
  // Without ELECTRON_RUN_AS_NODE the same executable is CircuitLab Studio with its window. If one is
  // already open, the new start hands it the --automation switch and leaves. An AppImage runs from a
  // folder that goes away with it, so what is opened is the file itself.
  const dev = /^electron(\.exe)?$/i.test(path.basename(process.execPath)), node = /^node(\.exe)?$/i.test(path.basename(process.execPath));
  const program = env.CIRCUITLAB_APP || (node ? null : appImageOf(env) || process.execPath);
  if (!program) throw Error('Este servidor corre con Node, que no puede abrir la ventana: abrí CircuitLab Studio con --automation, o indicá el programa en CIRCUITLAB_APP.');
  const args = [...(dev && !env.CIRCUITLAB_APP ? [path.join(__dirname, '..')] : []), '--automation', ...(env.CIRCUITLAB_PROFILE ? ['--user-data-dir=' + profile] : []), ...(hidden ? ['--hidden'] : []),
    // Wayland never draws a window that is out of sight, so there would be no pictures of it. X11 does.
    ...(hidden && process.platform === 'linux' && env.DISPLAY ? ['--ozone-platform=x11'] : [])];
  const stale = endpoint();
  log('abriendo CircuitLab Studio con la automatización activa');
  let failure = null;
  const child = spawn(program, args, { detached: true, stdio: 'ignore', env: windowEnv(env), windowsHide: false });
  child.on('error', error => { failure = error.message; });
  // Leaving at once with a zero means that a window was already open and took the request.
  child.on('exit', code => { if (code) failure ??= 'se cerró al abrirse, con el código ' + code; });
  child.unref();
  const until = Date.now() + 90000;
  while (Date.now() < until && !failure) {
    await new Promise(resolve => setTimeout(resolve, 250));
    const info = endpoint();
    if (!info?.url || stale && info.token === stale.token || !await alive(info)) continue;
    launched = true;
    // Out of sight, the window stays open while the assistant that asked for it is here.
    if (hidden) { clearInterval(keeping); keeping = setInterval(() => void alive(info), 5 * 60e3); keeping.unref(); }
    return info;
  }
  throw Error('CircuitLab Studio no abrió su canal de automatización' + (failure ? ': ' + failure : '') + '. Abrilo a mano y volvé a intentar.');
}

// ---- tools -------------------------------------------------------------------------------
const step = { type: 'object', properties: { command: { type: 'string' }, args: { type: 'object' } }, required: ['command'] };
const part = { type: 'object', required: ['type', 'pins'], properties: {
  ref: { type: 'string', description: 'R1, U2… Numbered on its own if missing.' },
  type: { type: 'string', description: 'Component type, e.g. resistor, npn, opamp, 555, arduino. library.search finds the rest.' },
  value: { type: ['number', 'string'], description: 'SI number or text: 4700, "4k7", "100n".' },
  pins: { type: ['array', 'object'], description: 'Net of each terminal, as a list in order or as an object by terminal name or number: ["IN","OUT"] or {"B":"X","C":"VCC","E":"GND"}.' },
  part: { type: 'string', description: 'Commercial part, e.g. "2N3904", "IRF540N".' },
  sheet: { type: 'string', description: 'Sheet that it goes to, for large circuits.' },
}, additionalProperties: true };
const local = { openWorldHint: false };
const tools = [
  { name: 'circuitlab_build', title: 'Armar un circuito', annotations: { title: 'Armar un circuito', readOnlyHint: false, destructiveHint: false, idempotentHint: false, ...local },
    description: 'Draws a new circuit in the window from its parts and the net of each terminal: no coordinates needed, parts are placed and wired automatically. The circuit that was open is kept in Proyectos. GND is ground. ' +
      'Common types and terminals in order: resistor, capacitor, inductor [1,2]; dc, ac, pulse, battery, electrolytic [+,-]; diode, led, zener, schottky [A,K]; npn, pnp [C,B,E]; nmos, pmos [D,G,S]; opamp, comparator [IN+,IN-,OUT]; opampsupply [IN+,IN-,V+,V-,OUT]; switch, button, fuse, lamp [1,2]; pot [A,B,W]; regulator [IN,OUT,GND]; 555 [GND,TRIG,OUT,RESET,VCC,DISCH,THR,CTRL]; arduino, esp32, pico by pin name. ' +
      'Extra properties go in the part: frequency, offset, duty, ratings {maxPower:2}, firmware (program source for boards) and language (arduino by default; c, asm, hex on AVR; c with ESP-IDF on ESP32)… Answers with the nets and any problem found.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, parts: { type: 'array', items: part, minItems: 1 }, description: { type: 'string' }, simulation: { type: 'object', description: 'e.g. {"duration":0.005}' } }, required: ['parts'], additionalProperties: false } },
  { name: 'circuitlab_simulate', title: 'Simular y medir', annotations: { title: 'Simular y medir', readOnlyHint: false, destructiveHint: false, idempotentHint: true, ...local },
    description: 'Simulates the open circuit, shows it on the oscilloscope and answers the measures of each signal: min, max, mean, rms, final value, frequency, duty. Signals: V(OUT), V(U1.OUT), V(A,B), V(R1), I(R1), P(R1). `damaged` lists parts that burned, `overloaded` those that would if it went on. Long runs answer {running:true} after `wait` seconds: then use the command simulation.result, which also measures the same capture again without repeating it.',
    inputSchema: { type: 'object', properties: { signals: { type: 'array', items: { type: 'string' }, description: 'Default: those on the oscilloscope.' }, mode: { type: 'string', enum: ['transient', 'dc'] }, duration: { type: ['number', 'string'], description: 'Seconds, or text such as "5m".' }, steps: { type: 'integer' }, from: { type: ['number', 'string'], description: 'Start of the stretch to measure, e.g. to skip the start-up.' }, to: { type: ['number', 'string'] }, refs: { type: 'array', items: { type: 'string' }, description: 'Parts whose voltage, current and power you want.' }, points: { type: 'integer', description: 'Samples per signal. Default none: only the measures.' }, wait: { type: 'number', description: 'Seconds to wait. Default 45.' } }, additionalProperties: false } },
  { name: 'circuitlab_capture', title: 'Ver la ventana', annotations: { title: 'Ver la ventana', readOnlyHint: true, ...local },
    description: 'Returns a picture: the whole window (default), the schematic drawn at a readable size, or a panel. With refs, only those parts of the schematic and what surrounds them.',
    inputSchema: { type: 'object', properties: { area: { type: 'string', enum: ['ventana', 'esquema', 'osciloscopio', 'analisis', 'componentes', 'mediciones', 'problemas'] }, refs: { type: 'array', items: { type: 'string' } }, sheet: { type: 'string' }, width: { type: 'integer', description: 'Pixels, for the schematic. Default 1400 to 2000, whatever makes it readable.' } }, additionalProperties: false } },
  { name: 'circuitlab_commands', title: 'Listar comandos', annotations: { title: 'Listar comandos', readOnlyHint: true, ...local },
    description: 'Lists every CircuitLab Studio command. With prefix, e.g. "schematic." or "simulation.run", it adds their parameters. detail:true adds the interface control that does the same (ui) or what the interface lacks (gap).',
    inputSchema: { type: 'object', properties: { prefix: { type: 'string' }, detail: { type: 'boolean' } }, additionalProperties: false } },
  { name: 'circuitlab_run', title: 'Ejecutar un comando', annotations: { title: 'Ejecutar un comando', readOnlyHint: false, destructiveHint: true, idempotentHint: false, ...local },
    description: 'Runs one command, e.g. {"command":"file.open","args":{"path":"C:/proj/amp.kicad_sch"}}, {"command":"schematic.set","args":{"ref":"R1","values":{"value":"4k7"}}} or {"command":"simulation.analyze","args":{"type":"ac","signals":["V(OUT)"]}}. Changes go to the open circuit and can be undone with edit.undo.',
    inputSchema: { type: 'object', properties: { command: { type: 'string' }, args: { type: 'object' } }, required: ['command'], additionalProperties: false } },
  { name: 'circuitlab_batch', title: 'Ejecutar varios comandos', annotations: { title: 'Ejecutar varios comandos', readOnlyHint: false, destructiveHint: true, idempotentHint: false, ...local },
    description: 'Runs several commands in order and answers how many ran and which failed. details:true also returns every result. Stops at the first error unless continueOnError is true.',
    inputSchema: { type: 'object', properties: { commands: { type: 'array', items: step, minItems: 1 }, continueOnError: { type: 'boolean' }, details: { type: 'boolean' } }, required: ['commands'], additionalProperties: false } },
  { name: 'circuitlab_script', title: 'Ejecutar un guion', annotations: { title: 'Ejecutar un guion', readOnlyHint: false, destructiveHint: true, idempotentHint: false, ...local },
    description: 'Runs a plan saved in a .json file: a list of {command, args}, or {commands:[…], continueOnError}. Best for long sequences: write the file with a short program instead of listing every step here. Answers like circuitlab_batch.',
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, continueOnError: { type: 'boolean' }, details: { type: 'boolean' } }, required: ['path'], additionalProperties: false } },
];
// Answers are compact JSON and stay under about 10 000 tokens: past that, the longest lists are
// cut and the answer says so and how to ask for less.
const LIMIT = 30000;
function fit(value) {
  const whole = JSON.stringify(value);
  if (whole.length <= LIMIT) return whole;
  const keep = (list, room) => { let lo = 0, hi = list.length; while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (JSON.stringify(list.slice(0, mid)).length <= room) lo = mid; else hi = mid - 1; } return lo; };
  const advice = 'Pedí menos con refs, sheet, signals, points o limit; un programa, de a partes con from y lines; para guardarlo entero, file.save o file.export.';
  if (Array.isArray(value)) {
    const shown = keep(value, LIMIT - 400);
    return JSON.stringify({ truncated: { items: `${shown} de ${value.length}`, note: advice }, items: value.slice(0, shown) });
  }
  if (value && typeof value === 'object') {
    const cut = { ...value }, truncated = {}, lists = Object.entries(value).filter(([, v]) => Array.isArray(v) && v.length).sort((a, b) => JSON.stringify(b[1]).length - JSON.stringify(a[1]).length);
    for (const [key, list] of lists) {
      const room = LIMIT - 500 - JSON.stringify({ ...cut, [key]: [] }).length, shown = room > 0 ? keep(list, room) : 0;
      cut[key] = list.slice(0, shown);
      truncated[key] = `${shown} de ${list.length}`;
      if (room > 0) return JSON.stringify({ truncated: { ...truncated, note: advice }, ...cut });
    }
  }
  // With no list to shorten, it is a text that is long, as a program: it keeps its beginning, and the answer is still JSON.
  const texts = value && typeof value === 'object' ? Object.entries(value).filter(([, v]) => typeof v === 'string').sort((a, b) => b[1].length - a[1].length) : [];
  if (texts.length) {
    const [key, long] = texts[0], rest = JSON.stringify({ truncated: { [key]: `${long.length} de ${long.length} caracteres`, note: advice }, ...value, [key]: '' }).length;
    // What a character takes depends on it: a quote is two.
    let lo = 0, hi = long.length;
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (rest + JSON.stringify(long.slice(0, mid)).length <= LIMIT) lo = mid; else hi = mid - 1; }
    if (lo > 0) return JSON.stringify({ truncated: { [key]: `${lo} de ${long.length} caracteres`, note: advice }, ...value, [key]: long.slice(0, lo) });
  }
  return JSON.stringify({ truncated: { characters: whole.length, note: advice }, beginning: whole.slice(0, LIMIT / 2) });
}
const text = value => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : fit(value) }] });
// What a list of steps did: how many ran and which failed, unless every result is asked for.
function summary(reply, steps, details) {
  const results = Array.isArray(reply.results) ? reply.results : [];
  const failed = results.map((r, index) => r.ok ? null : { index, command: steps[index]?.command, error: r.error }).filter(Boolean);
  return { ok: !!reply.ok, count: results.length, ...(results.length < steps.length ? { notRun: steps.length - results.length } : {}), failed, ...(details ? { results } : {}) };
}
/** A path that the assistant wrote from its own folder, as the window needs it: from the root. */
function located(args = {}) {
  if (typeof args?.path !== 'string') return args;
  const home = /^~(?=[\\/]|$)/.test(args.path) ? os.homedir() + args.path.slice(1) : args.path;
  return { ...args, path: path.resolve(home) };
}
// Commands whose answer does not belong in a conversation get pointed elsewhere.
function tooLarge(command, args = {}) {
  if (['view.capture', 'view.picture'].includes(command) && !args.path) return 'Para ver la ventana usá la herramienta circuitlab_capture. view.capture con {"path":"…/captura.png"} la guarda en un archivo.';
  return null;
}
/** Tells whoever waits how far the work is, while it lasts. */
async function watched(info, context, steps, work) {
  if (!context.progress) return work;
  let over = false; const started = Date.now(), first = steps > 1 ? await call(info, '/health', undefined, { timeout: 2500 }).then(r => r.result?.done ?? 0, () => 0) : 0;
  const settled = work.finally(() => { over = true; }); settled.catch(() => {});
  for (let wait = 500; !over; wait = 1000) {
    await Promise.race([settled.catch(() => {}), new Promise(resolve => setTimeout(resolve, wait).unref())]);
    if (over) break;
    const { result } = await call(info, '/status', undefined, { timeout: 2500 }).catch(() => ({}));
    if (over || !result) continue;
    const sim = result.simulation, seconds = Math.round((Date.now() - started) / 1000), part = sim?.progress || 0;
    if (steps > 1) context.progress(Math.min(steps, result.done - first + part), steps, result.busy?.command);
    else if (sim?.busy && part > 0) context.progress(Math.round(part * 1000) / 10, 100, [sim.time !== undefined ? `${sim.time} s de ${sim.of} s` : '', sim.remaining].filter(Boolean).join(' · '));
    else if (!sim?.busy) context.progress(Math.min(99, seconds), undefined, `${result.busy?.command || 'en espera'} · ${seconds} s`);
  }
  return settled;
}
async function command(info, name, args, context) {
  const reply = await watched(info, context, 1, call(info, '/run', { command: name, args: located(args) || {} }, { signal: context.signal }));
  if (!reply.ok) throw Error(reply.error);
  return reply.result ?? { ok: true };
}
async function runSteps(info, steps, { continueOnError = false, details = false } = {}, context) {
  if (!Array.isArray(steps) || !steps.length) throw Error('Hace falta una lista de pasos {command, args}.');
  const ready = steps.map(s => ({ command: s?.command, args: located(s?.args) }));
  const reply = await watched(info, context, steps.length, call(info, '/batch', { commands: ready, continueOnError: !!continueOnError }, { signal: context.signal }));
  if (reply.error) throw Error(reply.error);
  const result = summary(reply, steps, details);
  return { ...text(result), ...(result.ok ? {} : { isError: true }) };
}
const actions = {
  circuitlab_build: async (info, args, context) => text(await command(info, 'project.build', args, context)),
  circuitlab_simulate: async (info, args, context) => text(await command(info, 'simulation.run', args, context)),
  async circuitlab_capture(info, args, context) {
    const { png, width, height, sheet, sheets } = await command(info, 'view.capture', args, context);
    return { content: [{ type: 'image', data: png, mimeType: 'image/png' }, ...(width ? [{ type: 'text', text: `${width} × ${height}` + (sheet ? ` · hoja «${sheet}», una de ${sheets}` : '') }] : [])] };
  },
  async circuitlab_commands(info, args, context) {
    const reply = await call(info, '/commands', undefined, { signal: context.signal });
    if (!reply.ok) throw Error(reply.error);
    const list = args.prefix ? reply.result.filter(c => c.name.startsWith(args.prefix)) : reply.result;
    if (args.prefix && !list.length) throw Error(`Ningún comando empieza con ${args.prefix}. Hay: ${[...new Set(reply.result.map(c => c.name.split('.')[0] + '.'))].join(', ')}`);
    // One line for each command. Their parameters come when it is known which ones matter.
    if (!args.prefix && !args.detail) return text(list.map(c => `${c.name}(${Object.keys(c.params || {}).join(', ')}): ${c.summary}`).join('\n') + '\n\nCon prefix se agregan los parámetros explicados.');
    return text(args.detail ? list : list.map(({ name, summary, params }) => ({ name, summary, params })));
  },
  async circuitlab_run(info, args, context) {
    if (typeof args.command !== 'string') throw Error('Falta command. circuitlab_commands da la lista.');
    const refused = tooLarge(args.command, args.args);
    if (refused) throw Error(refused);
    return text(await command(info, args.command, args.args, context));
  },
  circuitlab_batch: (info, args, context) => runSteps(info, args.commands, args, context),
  circuitlab_script(info, args, context) {
    if (typeof args.path !== 'string' || !/\.json$/i.test(args.path)) throw Error('path debe ser un archivo .json con la lista de pasos.');
    let plan;
    try { plan = JSON.parse(fs.readFileSync(located(args).path, 'utf8')); } catch (failure) { throw Error('No se pudo leer el guion: ' + failure.message); }
    const steps = Array.isArray(plan) ? plan : plan?.commands;
    return runSteps(info, steps, { continueOnError: args.continueOnError ?? plan?.continueOnError, details: args.details }, context);
  },
};

// ---- what the person can bring into the conversation --------------------------------------
const prompts = {
  list: [
    { name: 'disenar', title: 'Diseñar un circuito', description: 'Arma un circuito a partir de lo que tiene que hacer, lo simula y elige piezas reales.', arguments: [{ name: 'que', description: 'Qué tiene que hacer el circuito, con sus tensiones, corrientes o frecuencias', required: true }] },
    { name: 'revisar', title: 'Revisar el circuito abierto', description: 'Busca errores, partes exigidas de más y mejoras en el circuito que está en la ventana.', arguments: [] },
    { name: 'explicar', title: 'Explicar el circuito abierto', description: 'Explica cómo funciona, etapa por etapa, con sus formas de onda.', arguments: [] },
  ],
  get(name, args) {
    const say = content => ({ description: prompts.list.find(p => p.name === name).description, messages: [{ role: 'user', content: { type: 'text', text: content } }] });
    if (name === 'disenar') return say(`Diseñá en CircuitLab Studio un circuito que haga esto: ${args.que || '(preguntame qué tiene que hacer)'}.\n\nCalculá los valores, armalo con circuitlab_build, simulalo con circuitlab_simulate y comprobá con números que cumple. Corregí lo que no cumpla. Después pedí simulation.parts y poné piezas comerciales. Mostrame el esquema con circuitlab_capture y contame qué medí y qué límites tiene.`);
    if (name === 'revisar') return say('Revisá el circuito que está abierto en CircuitLab Studio. Leelo con project.describe, corré schematic.check, simulalo y mirá damaged, overloaded y warnings, y pedí simulation.parts. Contame qué está mal, por qué y cómo lo corregirías, con las medidas que lo muestran. No cambies nada sin preguntarme.');
    if (name === 'explicar') return say('Explicame el circuito que está abierto en CircuitLab Studio. Leelo con project.describe, mirá el esquema con circuitlab_capture y simulalo. Contame qué hace cada etapa y mostrame las señales que lo prueban.');
    return null;
  },
};
const resources = {
  list: [
    { uri: 'circuitlab://circuito', name: 'circuito', title: 'Circuito abierto', description: 'El circuito de la ventana en palabras: sus partes y a qué red va cada terminal.', mimeType: 'application/json' },
    { uri: 'circuitlab://comandos', name: 'comandos', title: 'Comandos', description: 'Todo lo que un asistente puede pedirle a CircuitLab Studio.', mimeType: 'application/json' },
  ],
  async read(uri, context) {
    const info = await connection();
    if (uri === 'circuitlab://comandos') { const reply = await call(info, '/commands', undefined, { signal: context.signal }); if (!reply.ok) throw Error(reply.error); return JSON.stringify(reply.result); }
    return JSON.stringify(await command(info, 'project.describe', {}, context));
  },
};

// ---- the conversation ----------------------------------------------------------------------
const instructions = `CircuitLab Studio is a circuit simulator with a window that the person sees. What you do happens there: it is shown to them and edit.undo takes it back.
1. Make a circuit: circuitlab_build draws it from parts and nets, without coordinates. Or open one with circuitlab_run: file.open {path} (.circuitlab, KiCad, SPICE), or project.examples {text} and project.example {id}.
2. Read it: project.describe gives parts and nets in the format of circuitlab_build; of a large one, ask sheet by sheet.
3. Change it: schematic.set, schematic.add, schematic.connect, schematic.disconnect, schematic.remove.
4. Measure: circuitlab_simulate with signals such as V(OUT), V(A,B), I(R1). simulation.result measures the same capture again. simulation.analyze runs ac (Bode), dc, op, noise, fourier, parameter, montecarlo and thevenin.
5. Look: circuitlab_capture; area "esquema" with refs shows a part of the drawing up close.
6. Keep it: file.save {path}, file.export {path}.
GND is ground. Values are SI numbers or text such as "4k7" and "100n". library.search finds component types with their terminals, and library.describe their properties, limits and commercial parts. Parts have limits: damaged says which ones burned; give them a commercial part or ratings. Boards run Arduino sketches, and also C with registers, AVR assembler or .hex on Arduino boards, ATmega328P and ATtiny85, and C with ESP-IDF on ESP32: firmware.set {language}, firmware.serial, firmware.processor.
circuitlab_commands lists every command. Messages are in Spanish. For long sequences write a .json plan and use circuitlab_script.`;
const protocol = createProtocol({ info: { name: 'circuitlab', title: 'CircuitLab Studio', version }, instructions, tools, prompts, resources, send,
  callTool: async (name, args, context) => actions[name](await connection(), args, context) });

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buffer += chunk;
  let at;
  while ((at = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, at).trim();
    buffer = buffer.slice(at + 1);
    if (line) void protocol.receive(line);
  }
});
// When the assistant leaves, so does what was only opened for it.
let leaving = false;
async function leave() {
  if (leaving) return; leaving = true;
  protocol.close();
  const info = launched && hidden ? endpoint() : null;
  if (info) await call(info, '/quit', {}, { timeout: 1000 }).catch(() => {});
  process.exit(0);
}
process.stdin.on('end', leave);
process.stdin.on('error', leave);
process.stdout.on('error', leave);
for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(name, leave);
log('listo · perfil ' + profile);
