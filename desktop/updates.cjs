'use strict';

const { say } = require('./speech.cjs');

// Tells whether there is a newer version of the program. It asks GitHub for the last one that was published, at most once a day, and says
// nothing about whoever asks: neither who they are nor which version they have. It never downloads or installs anything.
const REPOSITORY = 'Thezipperx/circuitlab-desktop';
const LATEST = `https://api.github.com/repos/${REPOSITORY}/releases/latest`;
const DAY = 24 * 3600e3, WAIT = 12e3, MOST = 1e6;

const partsOf = text => { const m = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,5})$/.exec(String(text ?? '').trim()); return m ? m.slice(1).map(Number) : null; };
/** Whether the first version comes after the second one. */
function newer(a, b) {
  const x = partsOf(a), y = partsOf(b); if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
/** The page of a version. It is made here: an answer cannot send anyone to another place. */
const pageOf = version => `https://github.com/${REPOSITORY}/releases/tag/v${partsOf(version).join('.')}`;

/** The last version that was published, as 1.2.3. */
async function latestVersion(fetch, address = LATEST) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), WAIT);
  try {
    const answer = await fetch(address, { signal: stop.signal, headers: { accept: 'application/vnd.github+json', 'user-agent': 'CircuitLab-Studio' }, credentials: 'omit', redirect: 'follow' });
    if (!answer.ok) throw Error(say('GitHub respondió ') + answer.status);
    const text = await answer.text(); if (text.length > MOST) throw Error(say('La respuesta es demasiado larga.'));
    const release = JSON.parse(text), found = !release.draft && !release.prerelease && partsOf(release.tag_name);
    if (!found) throw Error(say('La respuesta no trae una versión.'));
    return found.join('.');
  } finally { clearTimeout(timer); }
}

/** `read` gives what was chosen and what is known, {updates, updateSkipped, updateSeen, updateChecked}, and `write` changes a part of it.
 * `tell` receives the state each time that there is something to show. */
function createUpdates({ version, fetch, read, write, tell = () => {}, open = () => {}, now = Date.now, address }) {
  let asking = null;
  const wanted = () => read().updates !== false;
  // What was found before counts until this version reaches it: it does not have to be asked for again to be told.
  const state = () => {
    const { updateSeen: seen, updateSkipped: skipped, updateChecked: checked } = read(), found = newer(seen, version) ? partsOf(seen).join('.') : null;
    return { wanted: wanted(), current: version, latest: found, told: !!found && found !== skipped, checked: Number.isFinite(checked) ? checked : null };
  };
  async function look({ asked = false } = {}) {
    if (!asked && !wanted()) return state();
    const last = read().updateChecked, since = now() - last;
    if (!asked && Number.isFinite(last) && since >= 0 && since < DAY) { const known = state(); if (known.told) tell(known); return known; }
    asking ??= latestVersion(fetch, address).then(found => write({ updateSeen: found, updateChecked: now(), ...(asked ? { updateSkipped: undefined } : {}) })).finally(() => { asking = null; });
    await asking; const found = state(); if (found.told && !asked) tell(found); return found;
  }
  return {
    state,
    /** At the start, quietly: without a network it just does not say anything. */
    start: () => look().catch(() => state()),
    check: () => look({ asked: true }),
    choose: async value => { await write({ updates: value }); if (value) void look().catch(() => {}); return state(); },
    skip: async () => { const { latest } = state(); if (latest) await write({ updateSkipped: latest }); return state(); },
    open: () => { const { latest } = state(); open(pageOf(latest || version)); },
  };
}

module.exports = { createUpdates, latestVersion, newer, pageOf, REPOSITORY };
