'use strict';

const { say } = require('./speech.cjs');

const path = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');

const APP_URL = 'circuitlab://app/';
const PROJECT_LIMIT = 96 * 1024 * 1024;
const EXPORT_LIMIT = 96 * 1024 * 1024;
const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.circuitlab': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.woff': 'font/woff',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.h': 'text/plain; charset=utf-8',
});
const EXPORT_EXTENSIONS = new Set(['json', 'csv', 'svg', 'png', 'txt', 'cir', 'ino', 'h', 'hpp', 'c', 'cpp', 'asm', 's', 'hex', 'ihx', 'pdf']);
// The other endings that name the same kind of file: whoever writes one of them gets it as it is.
const SAME_KIND = { ino: ['cpp'], cpp: ['ino'], asm: ['s'], s: ['asm'], hex: ['ihx'], ihx: ['hex'] };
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
  if (!value || typeof value !== 'object') throw Error(say('La exportación no es válida.'));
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
  else throw Error(say('El contenido de la exportación no es válido.'));
  if (content.byteLength > EXPORT_LIMIT) throw Error(say('La exportación supera 96 MB.'));
  return { name, extension, extensions: [extension, ...(SAME_KIND[extension] || [])], content };
}

async function readProjectFile(filePath) {
  const handle = await fs.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw Error(say('Elegí un archivo de proyecto.'));
    if (stat.size > PROJECT_LIMIT) throw Error(say('El archivo supera 96 MB.'));
    const data = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, null);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > stat.size) throw Error(say('El archivo cambió mientras se leía.'));
    return data.subarray(0, offset).toString('utf8');
  } finally { await handle.close(); }
}

/** On Windows a file cannot take the place of one that somebody is reading: an antivirus, a copy to the cloud, or whoever waits for an
 * answer in it. That lasts an instant, or a couple of seconds in a computer with a lot to do, so it is tried again for a while. One
 * that can only be read will not be free later either. */
async function takePlace(from, to, readOnly) {
  const until = Date.now() + (readOnly ? 0 : 6000);
  for (let pause = 5; ; pause = Math.min(50, pause * 2)) {
    try { return await fs.rename(from, to); } catch (error) {
      if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || Date.now() >= until) throw error;
    }
    await new Promise(done => setTimeout(done, pause));
  }
}

/** Writes a file whole or not at all. One that was there keeps its permissions, and a link to it stays a link; a new one
 * gets those of any file, unless `mode` says otherwise. */
async function atomicWrite(chosenPath, content, { mode } = {}) {
  const filePath = await fs.realpath(chosenPath).catch(() => chosenPath);
  const before = await fs.stat(filePath).then(found => found.mode & 0o777, () => undefined), kept = mode ?? before;
  const temporary = path.join(path.dirname(filePath), '.' + path.basename(filePath) + '.' + randomUUID() + '.tmp');
  let handle;
  try {
    handle = await fs.open(temporary, 'wx', kept ?? 0o666);
    if (kept !== undefined && process.platform !== 'win32') await handle.chmod(kept);
    await handle.writeFile(content);
    await handle.sync();
    await handle.close();
    handle = null;
    // Rename replaces the destination atomically; a failed write leaves the existing project intact.
    await takePlace(temporary, filePath, before !== undefined && !(before & 0o222));
  } finally {
    if (handle) await handle.close().catch(() => {});
    await fs.unlink(temporary).catch(() => {});
  }
}

module.exports = { APP_URL, PROJECT_LIMIT, EXPORT_LIMIT, MIME_TYPES, CONTENT_SECURITY_POLICY,
  isAppURL, isAllowedExternalURL, insideDirectory, assetPath, safeFilename, exportOptions, readProjectFile, atomicWrite };
