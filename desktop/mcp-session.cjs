'use strict';
// What surrounds the MCP server. An assistant passes on to its servers the few variables that it chooses (Codex and the
// official SDKs, little more than HOME and PATH), and at times some that only make sense for itself.
const fs = require('node:fs');
const path = require('node:path');

// These say which desktop session the person is in. Nothing else is taken from another process.
const SESSION = /^(DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|DBUS_SESSION_BUS_ADDRESS|DESKTOP_SESSION|LANG|LANGUAGE|LC_[A-Z]+|XDG_[A-Z_]+)$/;
const environment = pid => Object.fromEntries(fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').filter(line => line.indexOf('=') > 0).map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
// The name of the program goes in parentheses and can hold anything, more parentheses too.
const parent = pid => Number(fs.readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^[^]*\)/, '').trim().split(' ')[1]);

/** The environment, with the desktop session filled in. On Linux a window needs to be told which screen it goes to, and
 * an assistant rarely does. Whoever started it was told, so its line of parents is followed up to the first one with a
 * screen. When nobody has one, as over ssh, there is none to open a window on. */
function withSession(env, { platform = process.platform, pid = process.ppid, read = environment, above = parent } = {}) {
  if (platform !== 'linux' || env.DISPLAY || env.WAYLAND_DISPLAY) return env;
  for (let steps = 0; pid > 1 && steps < 32; steps++) {
    let theirs = {};
    try { theirs = read(pid); } catch { /* It does not let itself be read: the one above may. */ }
    if (theirs.DISPLAY || theirs.WAYLAND_DISPLAY) return { ...Object.fromEntries(Object.entries(theirs).filter(([key]) => SESSION.test(key))), ...Object.fromEntries(Object.entries(env).filter(([, value]) => value)) };
    try { pid = above(pid); } catch { break; }
  }
  return env;
}

const real = file => { try { return fs.realpathSync(file); } catch { return path.resolve(file); } };
const inside = (file, folder) => { const rest = path.relative(real(folder), real(file)); return !!rest && !rest.startsWith('..') && !path.isAbsolute(rest); };
/** The AppImage that this program runs from, if any. The variable alone is not enough: it reaches everything that an
 * AppImage starts, and the assistant can be one, as Cursor is. */
const appImageOf = (env, execPath = process.execPath) => env.APPIMAGE && env.APPDIR && inside(execPath, env.APPDIR) ? env.APPIMAGE : null;

/** The environment for the window that the server opens. It stays when the assistant leaves, so nothing in it can point
 * into the folder of an AppImage, this one or that of the assistant: it is gone when they close. */
function windowEnv(env) {
  const clean = { ...env }, home = env.APPDIR && env.APPDIR.replace(/\/+$/, '');
  for (const key of ['ELECTRON_RUN_AS_NODE', 'APPIMAGE', 'APPDIR', 'ARGV0', 'OWD', 'PORTABLE_EXECUTABLE_FILE', 'PORTABLE_EXECUTABLE_DIR', 'PORTABLE_EXECUTABLE_APP_FILENAME']) delete clean[key];
  if (home) for (const key of ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR']) if (clean[key]) {
    const rest = clean[key].split(':').filter(folder => folder && folder !== home && !folder.startsWith(home + '/'));
    if (rest.length) clean[key] = rest.join(':'); else delete clean[key];
  }
  return clean;
}

module.exports = { withSession, appImageOf, windowEnv };
