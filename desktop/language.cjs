'use strict';

// The interface in another language. The program is written in Spanish, and there is one dictionary for each other language: each file is
// translated when the window asks for it, text by text, and the code around stays the same. A text is whatever is between quotes; in a
// template, each value in the middle is {0}, {1}…, which the translation can put in another order.
const BLANK = /\s/, NAME = /[\p{L}\p{N}_$]/u;
// After one of these words, a bar starts a regular expression and not a division.
const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'instanceof', 'yield', 'await']);

/** The texts of a piece of code, in order: {kind:'string'|'template'|'regex', start, end, …}. A template has its `parts`, the texts between
 * its values, and `holes`, the places of these; what is inside of a value goes through the same way. */
function textsOf(code) {
  const out = [];
  let i = 0, last = '', lastWord = '';
  const fail = what => { throw Error(what + ' en ' + code.slice(Math.max(0, i - 60), i + 20)); };
  function string(quote) {
    const start = i++; while (code[i] !== quote) { if (code[i] === '\\') i++; if (i >= code.length || code[i] === '\n') fail('Texto sin cerrar'); i++; }
    out.push({ kind: 'string', quote, start, end: ++i });
  }
  function template() {
    const token = { kind: 'template', start: i++, parts: [], holes: [] }; out.push(token);
    for (let from = i; ;) {
      if (i >= code.length) fail('Plantilla sin cerrar');
      if (code[i] === '\\') { i += 2; continue; }
      if (code[i] === '`') { token.parts.push([from, i]); token.end = ++i; return; }
      if (code[i] === '$' && code[i + 1] === '{') { token.parts.push([from, i]); const at = i; i += 2; walk('}'); token.holes.push([at, i]); from = i; continue; }
      i++;
    }
  }
  function regex() {
    const start = i++; let set = false;
    for (; ; i++) { const c = code[i]; if (c === undefined || c === '\n') fail('Expresión regular sin cerrar'); if (c === '\\') { i++; continue; } if (c === '[') set = true; else if (c === ']') set = false; else if (c === '/' && !set) break; }
    i++; while (/[a-z]/.test(code[i] || '')) i++; out.push({ kind: 'regex', start, end: i });
  }
  function walk(until) {
    let depth = 0; last = ''; lastWord = '';
    while (i < code.length) {
      const c = code[i];
      if (BLANK.test(c)) { i++; continue; }
      if (c === '/' && code[i + 1] === '/') { while (i < code.length && code[i] !== '\n') i++; continue; }
      if (c === '/' && code[i + 1] === '*') { const end = code.indexOf('*/', i + 2); if (end < 0) fail('Comentario sin cerrar'); i = end + 2; continue; }
      if (c === "'" || c === '"') { string(c); last = 'x'; lastWord = ''; continue; }
      if (c === '`') { template(); last = 'x'; lastWord = ''; continue; }
      if (c === '/') { if (last === '' || BEFORE_REGEX.has(lastWord) || !/[\p{L}\p{N}_$)\]}]/u.test(last)) { regex(); last = 'x'; } else { i++; last = '/'; } lastWord = ''; continue; }
      if (NAME.test(c)) { const from = i; while (i < code.length && NAME.test(code[i])) i++; lastWord = code.slice(from, i); last = 'x'; if (code[from - 1] === '.') lastWord = ''; continue; }
      if (c === '{') depth++; else if (c === '}') { if (until && !depth) { i++; last = 'x'; lastWord = ''; return; } depth--; }
      i++; last = c; lastWord = '';
    }
    if (until) fail('Falta ' + until);
  }
  walk(null); return out;
}

const ESCAPES = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' };
const cooked = raw => raw.replace(/\\(u\{([0-9a-f]+)\}|u([0-9a-f]{4})|x([0-9a-f]{2})|\r?\n|[\s\S])/gi, (_, all, wide, four, two) => wide || four || two ? String.fromCodePoint(parseInt(wide || four || two, 16)) : /^\r?\n$/.test(all) ? '' : ESCAPES[all] ?? all);
const forString = (text, quote) => quote + text.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t').replace(/[\0\u0001-\u0008\u000b\f\u000e-\u001f\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')).replaceAll(quote, '\\' + quote) + quote;
const forTemplate = text => text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${').replace(/[\0\u0001-\u0008\u000b\f\u000e-\u001f]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
// Inside of a text, the place of a value is one character that no text has.
const HOLE = 0xe000, isHole = c => c >= '\ue000' && c <= '\uf8ff', holeAt = n => String.fromCharCode(HOLE + n);

// Of a text with marks, what is between two of them is said on its own: only those that belong to a sentence stay in it.
const INLINE = /^<\/?(?:b|i|em|strong|code|kbd|br|sub|sup)\s*\/?>$/i, SPOKEN = /(?:^|\s)(?:title|aria-label|placeholder|alt|data-tip|aria-description)=(["'])$/i;
/** The stretches of a text that are read by a person: [[start, end]…]. A short word that joins two others keeps its spaces: ' y ' is
 * always a text, and 'y' can be anything. */
function stretches(text) {
  if (/^\s\p{L}{1,3}\s$/u.test(text)) return [[0, text.length]];
  if (!/<\/?[a-z][^<]*>/i.test(text)) { return trim(text, 0, text.length); }
  const out = []; let from = 0, i = 0;
  const close = to => { out.push(...trim(text, from, to)); };
  while (i < text.length) {
    if (text[i] !== '<' || !/[a-z/!]/i.test(text[i + 1] || '')) { i++; continue; }
    const start = i++, spoken = []; let quote = '', opened = 0;
    for (; i < text.length; i++) { const c = text[i]; if (quote) { if (c === quote) { if (opened) spoken.push([opened, i]); opened = 0; quote = ''; } } else if (c === '"' || c === "'") { quote = c; if (SPOKEN.test(text.slice(start, i + 1))) opened = i + 1; } else if (c === '>') break; }
    i++; if (INLINE.test(text.slice(start, i))) continue;
    close(start); for (const [a, b] of spoken) out.push(...trim(text, a, b)); from = i;
  }
  close(text.length); return out;
}
function trim(text, a, b) {
  while (a < b && (BLANK.test(text[a]))) a++; while (b > a && BLANK.test(text[b - 1])) b--;
  return a < b && /\p{L}/u.test([...text.slice(a, b)].filter(c => !isHole(c)).join('').replace(/<[^>]*>/g, '')) ? [[a, b]] : [];
}
/** A stretch as the dictionary has it, with its values numbered from zero, and which these are. */
function keyOf(stretch) { const holes = []; return { key: [...stretch].map(c => { if (!isHole(c)) return c; if (!holes.includes(c)) holes.push(c); return `{${holes.indexOf(c)}}`; }).join(''), holes }; }
const filled = (text, holes) => text.replace(/\{(\d{1,2})\}/g, (all, n) => holes[n] ?? all);

// In a program for a board, only its comments and what it writes are read by a person.
const PROGRAM = /\n|;$|\/\/|^; /;
function program(text, say) {
  let changed = false; const other = (all, before, words, after = '') => { const said = say(words, 'program'); if (typeof said !== 'string') return all; changed = true; return before + said + after; };
  const out = text.replace(/(\/\/ ?|(?:^|\s); ?)([^\n]*[^\s])/gm, (all, before, words) => other(all, before, words)).replace(/(")((?:[^"\\\n]|\\.)+)(")/g, other); return changed ? out : null;
}

/** Each stretch of a text, in the other language when `say` knows it. */
function turned(text, say) {
  let out = '', at = 0, changed = false;
  for (const [a, b] of stretches(text)) {
    const { key, holes } = keyOf(text.slice(a, b)); let said = say(key); if (typeof said !== 'string' && PROGRAM.test(key)) said = program(key, say);
    out += text.slice(at, a); if (typeof said === 'string') { out += filled(said, holes); changed = true; } else out += text.slice(a, b); at = b;
  }
  return changed ? out + text.slice(at) : null;
}

/** The code with its texts in another language. `say(key, kind)` gives the translation of a text, or nothing; the kind is said for a
 * regular expression and for what is inside of a program for a board. */
function translateCode(code, say) {
  const all = textsOf(code), edits = [];
  /** A piece of the code between two places, with everything inside of it already translated. */
  const piece = (from, to) => { let out = '', at = from; for (const e of edits) if (e.start >= from && e.end <= to && e.start >= at) { out += code.slice(at, e.start) + e.text; at = e.end; } return out + code.slice(at, to); };
  // The last ones first: what is inside of a template is translated before it.
  for (const token of [...all].reverse()) {
    let text = null;
    if (token.kind === 'string') { const said = turned(cooked(code.slice(token.start + 1, token.end - 1)), say); if (said !== null) text = forString(said, token.quote); }
    else if (token.kind === 'regex') { const said = say(code.slice(token.start, token.end), 'regex'); if (typeof said === 'string') text = said; }
    else {
      let whole = ''; token.parts.forEach(([a, b], n) => { whole += (n ? holeAt(n - 1) : '') + cooked(code.slice(a, b)); });
      const said = turned(whole, say); if (said !== null) text = '`' + [...forTemplate(said)].map(c => isHole(c) ? piece(...token.holes[c.charCodeAt(0) - HOLE]) : c).join('') + '`';
    }
    if (text === null) continue;
    for (let k = edits.length - 1; k >= 0; k--) if (edits[k].start >= token.start && edits[k].end <= token.end) edits.splice(k, 1);
    edits.push({ start: token.start, end: token.end, text }); edits.sort((a, b) => a.start - b.start);
  }
  return edits.length ? piece(0, code.length) : code;
}
/** A page: what is between its marks and what they say. */
function translatePage(html, say, language) {
  const blocks = html.split(/(<(script|style)[\s\S]*?<\/\2>)/i); let out = '';
  for (let k = 0; k < blocks.length; k += 3) out += (turned(blocks[k], say) ?? blocks[k]) + (blocks[k + 1] || '');
  return out.replace(/<html([^>]*) lang="[^"]*"/, `<html$1 lang="${language}"`);
}
/** Every text of a file with the way in which the dictionary names it: [{key, kind}]. */
function keysOf(source, page = false) {
  const from = text => stretches(text).map(([a, b]) => ({ key: keyOf(text.slice(a, b)).key, kind: 'text' }));
  if (page) return source.split(/<(?:script|style)[\s\S]*?<\/(?:script|style)>/i).flatMap(from);
  return textsOf(source).flatMap(t => {
    if (t.kind === 'regex') return [{ key: source.slice(t.start, t.end), kind: 'regex' }]; if (t.kind === 'string') return from(cooked(source.slice(t.start + 1, t.end - 1)));
    let whole = ''; t.parts.forEach(([a, b], n) => { whole += (n ? holeAt(n - 1) : '') + cooked(source.slice(a, b)); }); return from(whole);
  });
}

/** A dictionary, {texts, files, programs, quotes}: what each file says in its own way goes before what all of them share, and null leaves a text as it
 * is. The quotes are the two marks that take the place of « and » everywhere, because the code also looks for them in what it says. */
function dictionary({ texts = {}, files = {}, programs = {}, quotes = null }) {
  const shared = new Map(Object.entries(texts)), written = new Map(Object.entries(programs)), own = new Map(Object.entries(files).map(([file, list]) => [file, new Map(Object.entries(list))]));
  return { say: file => (key, kind) => { if (kind === 'program') return written.get(key); const mine = own.get(file); return mine?.has(key) ? mine.get(key) : mine?.get('*') === null ? undefined : shared.get(key); }, quoted: text => quotes ? text.replace(/«/g, quotes[0]).replace(/»/g, quotes[1]) : text, shared, own };
}
/** The texts of a circuit that comes with the program: how it is called, its sheets and its notes. */
function translateCircuit(text, say) {
  const p = JSON.parse(text), told = (at, key) => { const said = typeof at[key] === 'string' && say(at[key]); if (typeof said === 'string') at[key] = said; };
  told(p, 'name'); told(p, 'description'); for (const page of p.pages || []) {
    // The frame of a sheet says its name again, without its number.
    const bare = t => t.replace(/^\d+\. /, ''), was = bare(String(page.name)); told(page, 'name'); const now = bare(String(page.name));
    if (page.title === was) page.title = now; if (page.path === '/' + was) page.path = '/' + now;
  }
  for (const c of p.components) if (c.type === 'note') told(c, 'text');
  return JSON.stringify(p);
}
/** What a file of the program is in that language; anything that is not code, a page or a circuit comes back as it was. */
function translateFile(name, bytes, book, language) {
  const kind = /\.(mjs|js|html|circuitlab)$/.exec(name)?.[1]; if (!kind) return bytes; const say = book.say(name), text = bytes.toString('utf8');
  const said = book.quoted(kind === 'html' ? translatePage(text, say, language) : kind === 'circuitlab' ? translateCircuit(text, say) : translateCode(text, say)); return said === text ? bytes : Buffer.from(said, 'utf8');
}

module.exports = { textsOf, translateCode, translatePage, translateFile, keysOf, dictionary, stretches };
