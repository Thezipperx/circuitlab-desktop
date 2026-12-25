import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { assetPath, isAppURL, isAllowedExternalURL, safeFilename, exportOptions, atomicWrite, readProjectFile, PROJECT_LIMIT } = require('../desktop/security.cjs');

test('desktop protocol serves bundled assets and blocks encoded filesystem escapes', () => {
  const root = path.resolve('bundle');
  assert.equal(assetPath(root, 'circuitlab://app/'), path.join(root, 'index.html'));
  assert.equal(assetPath(root, 'circuitlab://app/simulation-worker.mjs'), path.join(root, 'simulation-worker.mjs'));
  for (const value of ['file:///etc/passwd', 'circuitlab://elsewhere/app.mjs', 'circuitlab://app/%2e%2e%2fsecret.json', 'circuitlab://app/%5csecret.json', 'circuitlab://app/C:%5csecret.json', 'circuitlab://app/%00.json', 'circuitlab://app/main.cjs', 'circuitlab://user@app/app.mjs']) assert.equal(assetPath(root, value), null, value);
  assert.equal(isAppURL('circuitlab://app.attacker/app.mjs'), false);
  assert.equal(isAppURL('circuitlab://app:123/app.mjs'), false);
});

test('desktop exports keep the chosen file format and reject unsafe content', () => {
  assert.equal(safeFilename('../../a.json'), 'a.json');
  assert.equal(safeFilename('CON.txt'), 'circuito.json');
  assert.equal(exportOptions({ content: 'netlist', suggestedName: 'circuito.cir', type: 'text/plain' }).extension, 'cir');
  assert.equal(exportOptions({ content: '<svg/>', suggestedName: 'diagrama', type: 'image/svg+xml' }).name, 'diagrama.svg');
  assert.equal(exportOptions({ content: new Uint8Array([1, 2, 3]), suggestedName: 'test.png', type: 'image/png' }).content.length, 3);
  assert.throws(() => exportOptions({ content: { path: 'secret' }, suggestedName: 'x.txt' }));
  assert.equal(isAllowedExternalURL('https://docs.scipy.org/doc/scipy/tutorial/signal.html'), true);
  for (const url of ['file:///C:/Windows/system32/cmd.exe', 'javascript:alert(1)', 'https://docs.scipy.org.attacker.com', 'https://user@docs.scipy.org']) assert.equal(isAllowedExternalURL(url), false);
});

test('native project writes replace the chosen file without partial content or temporary leftovers', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'circuitlab-desktop-'));
  try {
    const target = path.join(directory, 'circuito.json');
    await atomicWrite(target, '{"version":1}');
    await atomicWrite(target, '{"version":1,"name":"Última revisión"}');
    assert.equal(await readProjectFile(target), '{"version":1,"name":"Última revisión"}');
    assert.equal(await readFile(target, 'utf8'), '{"version":1,"name":"Última revisión"}');
    assert.deepEqual(await readdir(directory), ['circuito.json']);
    await writeFile(path.join(directory, 'oversized.json'), Buffer.alloc(PROJECT_LIMIT + 1));
    await assert.rejects(readProjectFile(path.join(directory, 'oversized.json')), /96 MB/);
    await assert.rejects(atomicWrite(path.join(directory, 'missing', 'no.json'), 'test'));
    assert.equal(await readProjectFile(target), '{"version":1,"name":"Última revisión"}');
  } finally { await rm(directory, { recursive: true, force: true }); }
});
test('the page may write to the clipboard, and nothing else that needs a permission', async () => {
  const main = await readFile(new URL('../desktop/main.cjs', import.meta.url), 'utf8');
  assert.match(main, /mayCopy = \(web, permission\) => permission === 'clipboard-sanitized-write' && isAppURL\(/);
  assert.match(main, /setPermissionRequestHandler\(\(web, permission, callback\) => callback\(mayCopy\(web, permission\)\)\)/);
  assert.match(main, /setPermissionCheckHandler\(\(web, permission\) => mayCopy\(web, permission\)\)/);
});

test('saving keeps the permissions of a file and the link to it', { skip: process.platform === 'win32' && 'Windows has neither' }, async () => {
  const { symlink, stat, lstat, chmod, readFile: read } = await import('node:fs/promises');
  const folder = await mkdtemp(path.join(tmpdir(), 'clab-permisos-')), file = path.join(folder, 'a.circuitlab'), link = path.join(folder, 'enlace.circuitlab');
  const before = process.umask(0o022);
  try {
    await atomicWrite(file, 'uno'); assert.equal((await stat(file)).mode & 0o777, 0o644);
    await chmod(file, 0o664); await symlink(file, link); await atomicWrite(link, 'dos');
    assert.equal(await read(file, 'utf8'), 'dos'); assert.equal((await stat(file)).mode & 0o777, 0o664); assert.ok((await lstat(link)).isSymbolicLink());
    await atomicWrite(path.join(folder, 'token'), 'x', { mode: 0o600 }); assert.equal((await stat(path.join(folder, 'token'))).mode & 0o777, 0o600);
  } finally { process.umask(before); await rm(folder, { recursive: true, force: true }); }
});
