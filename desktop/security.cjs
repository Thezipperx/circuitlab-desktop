'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');

const APP_URL = 'circuitlab://app/';
const PROJECT_LIMIT = 96 * 1024 * 1024;
const EXPORT_LIMIT = 96 * 1024 * 1024;
const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.woff': 'font/woff',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.h': 'text/plain; charset=utf-8',
});
const EXPORT_EXTENSIONS = new Set(['json', 'csv', 'svg', 'png', 'txt', 'cir', 'ino', 'h', 'hpp', 'c', 'cpp', 'pdf', 'zip', 'kicad_pcb']);
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "font-src 'self'", "connect-src 'self' https:",
  "worker-src 'self'", "object-src 'none'", "frame-src 'none'",
  "base-uri 'self'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');

function isAppURL(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'circuitlab:' && url.hostname === 'app' && !url.port && !url.username && !url.password;
  } catch { return false; }
}

function isAllowedExternalURL(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      ['docs.scipy.org', 'docs.arduino.cc', 'www.arduino.cc'].includes(url.hostname);
  } catch { return false; }
}

function insideDirectory(root, target) {
  const relative = path.relative(root, target);
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function assetPath(root, requestURL) {
  if (!isAppURL(requestURL)) return null;
  let pathname;
  try { pathname = decodeURIComponent(new URL(requestURL).pathname); } catch { return null; }
  if (/[\\\x00-\x1f:]/.test(pathname)) return null;
  const candidate = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!insideDirectory(root, candidate) || !MIME_TYPES[path.extname(candidate).toLowerCase()]) return null;
  return candidate;
}

function safeFilename(value, fallback = 'circuito.json') {
  if (typeof value !== 'string') return fallback;
  const name = value.replaceAll('\\', '/').split('/').at(-1)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').trim().slice(0, 160);
  return !name || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? fallback : name;
}

function exportOptions(value) {
  if (!value || typeof value !== 'object') throw Error('La exportación no es válida.');
  const extensionForType = { 'text/csv': 'csv', 'image/svg+xml': 'svg', 'application/json': 'json', 'image/png': 'png', 'text/plain': 'txt' };
  const hinted = typeof value.type === 'string' ? (extensionForType[value.type] || value.type.replace(/^\./, '').toLowerCase()) : 'txt';
  let name = safeFilename(value.suggestedName, 'circuito.' + (EXPORT_EXTENSIONS.has(hinted) ? hinted : 'txt'));
  let extension = path.extname(name).slice(1).toLowerCase();
  if (!EXPORT_EXTENSIONS.has(extension)) {
    extension = EXPORT_EXTENSIONS.has(hinted) ? hinted : 'txt';
    name += '.' + extension;
  }
  let content;
  if (typeof value.content === 'string') content = Buffer.from(value.content, 'utf8');
  else if (value.content instanceof ArrayBuffer) content = Buffer.from(value.content);
  else if (ArrayBuffer.isView(value.content)) content = Buffer.from(value.content.buffer, value.content.byteOffset, value.content.byteLength);
  else throw Error('El contenido de la exportación no es válido.');
  if (content.byteLength > EXPORT_LIMIT) throw Error('La exportación supera 96 MB.');
  return { name, extension, content };
}

async function readProjectFile(filePath) {
  const handle = await fs.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw Error('Elegí un archivo de proyecto.');
    if (stat.size > PROJECT_LIMIT) throw Error('El archivo supera 96 MB.');
    const data = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, null);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > stat.size) throw Error('El archivo cambió mientras se leía.');
    return data.subarray(0, offset).toString('utf8');
  } finally { await handle.close(); }
}

// Folders where KiCad keeps its footprint libraries.
function footprintRoots(env = process.env) {
  const roots = [];
  for (const [key, value] of Object.entries(env)) if (/^KICAD\d*_FOOTPRINT_DIR$/.test(key) && value) roots.push(value);
  const local = env.LOCALAPPDATA, program = env.ProgramFiles;
  for (const base of [local && path.join(local, 'Programs', 'KiCad'), program && path.join(program, 'KiCad')]) {
    if (!base) continue;
    for (const version of ['10.0', '9.0', '8.0']) roots.push(path.join(base, version, 'share', 'kicad', 'footprints'));
  }
  roots.push('/usr/share/kicad/footprints', '/Applications/KiCad/KiCad.app/Contents/SharedSupport/footprints');
  return roots;
}
// Where a model named in a board can come from.
function modelRoots(env = process.env) {
  const roots = [];
  for (const [key, value] of Object.entries(env)) if (/^KICAD\d*_3DMODEL_DIR$/.test(key) && value) roots.push(value);
  const local = env.LOCALAPPDATA, program = env.ProgramFiles;
  for (const base of [local && path.join(local, 'Programs', 'KiCad'), program && path.join(program, 'KiCad')]) {
    if (!base) continue;
    for (const version of ['10.0', '9.0', '8.0']) roots.push(path.join(base, version, 'share', 'kicad', '3dmodels'));
  }
  roots.push('/usr/share/kicad/3dmodels', '/Applications/KiCad/KiCad.app/Contents/SharedSupport/3dmodels');
  return roots;
}
function kicadCommands(env = process.env) {
  const out = [], local = env.LOCALAPPDATA, program = env.ProgramFiles;
  for (const base of [local && path.join(local, 'Programs', 'KiCad'), program && path.join(program, 'KiCad')]) {
    if (!base) continue;
    for (const version of ['10.0', '9.0', '8.0']) out.push(path.join(base, version, 'bin', 'kicad-cli.exe'));
  }
  out.push('/usr/bin/kicad-cli', '/usr/local/bin/kicad-cli', '/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli');
  return out;
}
const MODEL_EXTENSIONS = new Set(['.step', '.stp', '.wrl', '.iges', '.igs']);
// A model path as a board writes it, turned into candidates on this machine.
function modelCandidates(file, projectDir, roots) {
  if (typeof file !== 'string' || file.length > 600 || file.includes('\0')) return [];
  const name = file.replace(/\\/g, '/');
  if (!MODEL_EXTENSIONS.has(path.extname(name).toLowerCase())) return [];
  const variable = /^\$[({]([A-Z0-9_]+)[)}]\/?(.*)$/.exec(name);
  const inside = (root, rest) => { const full = path.resolve(root, rest); return insideDirectory(root, full) ? [full] : []; };
  if (variable) {
    const [, key, rest] = variable;
    if (key === 'KIPRJMOD') return projectDir ? inside(projectDir, rest) : [];
    if (/^KICAD\d*_3DMODEL_DIR$/.test(key) || key === 'KISYS3DMOD') return roots.flatMap(root => inside(root, rest));
    return [];
  }
  if (path.isAbsolute(name)) {
    const full = path.resolve(name);
    return [projectDir, ...roots].some(root => root && insideDirectory(root, full)) ? [full] : [];
  }
  return [projectDir, ...roots].filter(Boolean).flatMap(root => inside(root, name));
}
const isLibraryName = value => typeof value === 'string' && /^[\p{L}\p{N}_.,+ -]{1,120}$/u.test(value) && !value.includes('..');

async function atomicWrite(filePath, content) {
  const temporary = path.join(path.dirname(filePath), '.' + path.basename(filePath) + '.' + randomUUID() + '.tmp');
  let handle;
  try {
    handle = await fs.open(temporary, 'wx', 0o600);
    await handle.writeFile(content);
    await handle.sync();
    await handle.close();
    handle = null;
    // Rename replaces the destination atomically; a failed write leaves the existing project intact.
    await fs.rename(temporary, filePath);
  } finally {
    if (handle) await handle.close().catch(() => {});
    await fs.unlink(temporary).catch(() => {});
  }
}

module.exports = { APP_URL, PROJECT_LIMIT, EXPORT_LIMIT, MIME_TYPES, CONTENT_SECURITY_POLICY,
  isAppURL, isAllowedExternalURL, insideDirectory, assetPath, safeFilename, exportOptions, readProjectFile, atomicWrite,
  footprintRoots, isLibraryName, modelRoots, kicadCommands, modelCandidates };
