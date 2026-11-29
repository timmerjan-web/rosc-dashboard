// Zet updater/aliases-namen.txt (lokaal, niet in git) om naar updater/aliases.json (enkel hashes, wel in git).
// Zo staan er geen spelersnamen in de openbare repository.
// Regels in aliases-namen.txt:
//   Foute Naam => Juiste Naam                 samenvoegen
//   Naam @ 2020-21 => (2016-2021)              splitsen: seizoenen t/m 2020-21 worden een aparte speler "Naam (2016-2021)"
// Gebruik:  node updater/make-aliases.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { hkey, pkey } from './names.mjs';

const dir = new URL('.', import.meta.url);
const txt = await readFile(new URL('aliases-namen.txt', dir), 'utf8');
const out = { alias: {}, split: {} };
for (const line of txt.split(/\r?\n/)) {
  if (!line.trim() || line.trim().startsWith('#')) continue;
  const [left, to] = line.split('=>').map(s => s && s.trim());
  if (!left || !to) throw new Error('Ongeldige regel: ' + line);
  const sp = left.match(/^(.*?)\s*@\s*(\d{4}-\d{2})$/);
  if (sp) { out.split[hkey(sp[1])] = [sp[2], ' ' + to]; continue; }
  if (pkey(left) === pkey(to)) continue;
  out.alias[hkey(left)] = hkey(to);
}
await writeFile(new URL('aliases.json', dir), JSON.stringify(out, null, 1) + '\n', 'utf8');
console.log(`aliases.json geschreven: ${Object.keys(out.alias).length} koppelingen, ${Object.keys(out.split).length} splitsingen`);
