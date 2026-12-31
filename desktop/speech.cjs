'use strict';

// In which language the program talks: Spanish, which is the one that it is written in, or one that has a dictionary in languages/.
const fs = require('node:fs');
const path = require('node:path');
const { dictionary, translateFile } = require('./language.cjs');
const LANGUAGES = ['es', 'en'];
let speaking = 'es', book = null;

/** The dictionary of a language, or null for Spanish and for one that cannot be read: then everything stays as it is written. */
function bookFor(language, folder = path.join(__dirname, 'languages')) {
  if (language === 'es' || !LANGUAGES.includes(language)) return null;
  try { return dictionary(JSON.parse(fs.readFileSync(path.join(folder, language + '.json'), 'utf8'))); } catch (error) { console.error('Idioma: ' + error.message); return null; }
}
function speak(language) { book = bookFor(language); speaking = book ? language : 'es'; return speaking; }
/** A text of the desktop process, with the spaces that it has around. */
function say(text) {
  if (!book) return text;
  const [, before, words, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text), said = book.say('desktop')(words);
  return book.quoted(typeof said === 'string' ? before + said + after : text);
}
/** A file of the window in the language that is spoken. */
const translated = (name, bytes) => book ? translateFile(name, bytes, book, speaking) : bytes;
/** The language to start with: the chosen one or, if there is none, that of the system. */
const languageOf = (chosen, system) => LANGUAGES.includes(chosen) ? chosen : /^es\b/i.test(system || '') ? 'es' : 'en';

module.exports = { say, speak, translated, languageOf, bookFor, LANGUAGES, current: () => speaking };
