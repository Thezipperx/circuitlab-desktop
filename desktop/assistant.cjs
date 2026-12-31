'use strict';

const { say } = require('./speech.cjs');
// What an assistant needs to know to start the MCP server of this copy of CircuitLab Studio. It depends on how the
// program is installed: an AppImage and the portable run from a folder that is gone when they close, so there is
// nothing inside of them that a configuration can point at.
const path = require('node:path');
const { appImageOf } = require('./mcp-session.cjs');

/** {command, args, env} of the server, or {needs:'node'} when this copy cannot start it on its own. `helper` is the
 * copy of the server that the portable leaves in the profile. */
function serverFor({ platform, execPath, script, env = {}, packaged = true, installed = null, helper = null, node = false }) {
  if (platform === 'win32' && env.PORTABLE_EXECUTABLE_FILE) return node && helper ? { command: 'node', args: [helper], env: { CIRCUITLAB_APP: env.PORTABLE_EXECUTABLE_FILE } } : { needs: 'node' };
  const image = appImageOf(env, execPath);
  if (image) return { command: image, args: ['--mcp'], env: {} };
  // A package of Nix opens through a script of its own, which says where it is.
  if (platform === 'linux' && packaged) return { command: installed || env.CIRCUITLAB_APP || execPath, args: ['--mcp'], env: {} };
  // The executable runs the server as plain Node: nothing but the protocol reaches stdout.
  return { command: execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: '1' } };
}

/** Where this program will still be after an update. Nix keeps each version in a folder of its own, and the profile where it
 * was installed has a link to the one in use. */
async function installedAt(env, { access, realpath } = require('node:fs/promises')) {
  const own = env.CIRCUITLAB_APP, places = own ? [`${env.HOME}/.nix-profile/bin`, `${env.XDG_STATE_HOME || env.HOME + '/.local/state'}/nix/profile/bin`, `/etc/profiles/per-user/${env.USER}/bin`, '/run/current-system/sw/bin'] : ['/usr/bin'];
  for (const place of places) {
    const file = place + '/circuitlab-studio';
    try { await access(file); if (!own || await realpath(file) === await realpath(own)) return file; } catch { /* Not in this one. */ }
  }
  return null;
}

const quoted = (text, platform) => platform === 'win32' ? '"' + text + '"' : /^[\w@%+=:,./-]+$/.test(text) ? text : "'" + text.replaceAll("'", "'\\''") + "'";
/** How each assistant is told: where it goes and what to copy. */
function clientsFor({ command, args, env }, platform) {
  const line = [command, ...args].map(text => quoted(text, platform)).join(' '), pairs = Object.entries(env), entry = { command, args, ...(pairs.length ? { env } : {}) }, json = value => JSON.stringify(value, null, 2);
  const set = option => pairs.map(([key, value]) => ` ${option} ${quoted(key + '=' + value, platform)}`).join('');
  return [
    { id: 'claude-code', name: 'Claude Code', where: say('Corré esto en una terminal:'), text: `claude mcp add circuitlab --scope user${set('-e')} -- ${line}` },
    { id: 'claude', name: say('Claude (escritorio)'), where: platform === 'linux' ? say('En Configuración → Desarrollador → Editar configuración:') : say('En Configuración → Desarrollador → Editar configuración, archivo claude_desktop_config.json:'), text: json({ mcpServers: { circuitlab: entry } }) },
    { id: 'codex', name: 'Codex', where: say('Corré esto en una terminal:'), text: `codex mcp add circuitlab${set('--env')} -- ${line}` },
    { id: 'vscode', name: 'VS Code', where: say('En el archivo .vscode/mcp.json de tu carpeta:'), text: json({ servers: { circuitlab: { type: 'stdio', ...entry } } }) },
    { id: 'otro', name: say('Otro'), where: say('La mayoría de los asistentes toma esta configuración de servidores MCP:'), text: json({ mcpServers: { circuitlab: entry } }) },
  ];
}

/** Leaves in the profile a copy of the server that Node can run while the portable is closed. */
async function keepHelper({ fs, folder, from, version }) {
  const target = path.join(folder, 'asistente', 'desktop'), file = path.join(target, 'mcp.cjs');
  await fs.mkdir(target, { recursive: true });
  for (const name of ['mcp-protocol.cjs', 'mcp-session.cjs', 'mcp.cjs']) await fs.writeFile(path.join(target, name), await fs.readFile(path.join(from, name)));
  await fs.writeFile(path.join(folder, 'asistente', 'package.json'), JSON.stringify({ name: 'circuitlab-asistente', version, private: true }, null, 2));
  return file;
}

module.exports = { serverFor, installedAt, clientsFor, keepHelper };
