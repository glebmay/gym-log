/* Encrypts notes for the app.

     node tools/seal.mjs ACCESS-CODE path/to/notes.json

   Never commit notes.json. It is a list like
     [{ "id": "first", "when": { "workouts": 1 }, "title": "...", "text": "..." }]

   when can be one of
     { "workouts": 50 }                    that many workouts logged
     { "group": ["Legs", 1] }              that many days of a muscle group
     { "lift": ["bench-press", 225] }      a finished set at that weight in lb
     { "records": 10 }                     that many personal records in total
     { "weeks": 4 }                        that many weeks in a row with a workout
     { "away": 10 }                        first workout after that many days off
     { "date": "02-14" }                   opening the app that day, every year
     { "date": "2027-02-14" }              opening the app that day, once

   Keep an id once the note is live. A note with a new id counts as new.        */
import { readFileSync, writeFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';

const root = new URL('..', import.meta.url);
const [code, file] = process.argv.slice(2);
if (!code || !file) { console.error('Usage: node tools/seal.mjs ACCESS-CODE notes.json'); process.exit(1); }

const lock = readFileSync(new URL('lock.js', root), 'utf8');
const pick = name => lock.match(new RegExp(`const ${name} = '?([0-9a-f]+)'?;`))[1];
const tidy = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(tidy), 'PBKDF2', false, ['deriveBits']);
const derive = salt => crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: Number(pick('rounds')) }, base, 256);
if (Buffer.from(await derive(Buffer.from(pick('salt'), 'hex'))).toString('hex') !== pick('hash')) { console.error('That is not the current access code.'); process.exit(1); }

const notes = JSON.parse(readFileSync(file, 'utf8'));
const kinds = ['workouts', 'group', 'lift', 'records', 'weeks', 'away', 'date'];
const ids = new Set();
for (const n of notes) {
  if (!n.id || ids.has(n.id) || !n.title || !n.text || Object.keys(n.when || {}).length !== 1 || !kinds.includes(Object.keys(n.when)[0])) { console.error('Problem with this note:', n); process.exit(1); }
  ids.add(n.id);
}
const key = await crypto.subtle.importKey('raw', await derive(new TextEncoder().encode('notes ' + pick('salt'))), 'AES-GCM', false, ['encrypt']);
const iv = crypto.getRandomValues(new Uint8Array(12));
const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(notes)));
const b64 = x => Buffer.from(x).toString('base64');
const target = new URL('notes.js', root);
writeFileSync(target, readFileSync(target, 'utf8').replace(/const SEALED_NOTES = [\s\S]*$/, `const SEALED_NOTES = {\n  iv: '${b64(iv)}',\n  data: '${b64(data)}',\n};\n`));
console.log(`${notes.length} notes sealed.`);
