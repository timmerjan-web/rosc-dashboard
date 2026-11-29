// ROSC archief: haalt de voorbije seizoenen op (max. 10) en bewaart per speler de cijfers per seizoen.
// Draait bij elke update (ca. 20 s); het resultaat komt alleen versleuteld online, nooit in de repository.
// Gebruik:  node updater/history.mjs [pad/naar/history.js]
import { writeFile, readFile, rename } from 'node:fs/promises';
import { pkey, hkey } from './names.mjs';

const API = 'https://waterpolo-online.com/waterpolorest';
const MAX_SEASONS = 10;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(path, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(API + path, { headers: { Accept: 'application/json' } });
      if (r.ok) return await r.json();
      throw new Error('HTTP ' + r.status);
    } catch (e) { if (i === tries - 1) throw new Error(`${path}: ${e.message}`); await sleep(2000 * (i + 1)); }
  }
}
async function mapLimit(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}
// Spelers koppelen op naam: zonder accenten/hoofdletters, woorden gesorteerd (dus ook "Viaene Ilyas").
// De personId van waterpolo-online is niet betrouwbaar (vaak dezelfde id voor verschillende spelers).
// Dezelfde sleutel wordt in het dashboard gebruikt (pkey in index.html); zie updater/names.mjs.
// Tikfouten en dubbele namen worden rechtgezet via de koppellijst (updater/aliases.json).
const nice = s => s.replace(/\s+/g, ' ').trim().split(' ').map(w => w === w.toUpperCase() || w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w).join(' ');
// Competitienaam inkorten: geen play-off-, eindronde- of klassementsfases.
const short = dep => dep.replace(/\s*Div\.\/Afd\.\s*/i, ' ').replace(/\s*\/\s*Coupe.*$/, '').replace(/^Beker\s+'?([A-Z]+)'?.*$/, 'Beker $1')
  .replace(/\s+(PO|Play-?Offs?|Titre|TF|Tour|Class\.|Cl\.|Pl\.?|Phase|Finales?|1\/2|Meilleur|BOT|Test-Match|Res\.|Reg\.|Nat\.?|DA\d|\d\d-\d\d)\b.*$/i, '')
  .replace(/^Super\W*L(eague|igue)?\b.*$/i, 'Super League').replace(/^SL\b.*$/, 'Super League').replace(/\s+/g, ' ').trim();

const out = process.argv[2] || 'history.js';
const seasons = (await get('/1.0/seasons')).sort((a, b) => a.dateFrom.slice(-4) - b.dateFrom.slice(-4));
const past = seasons.filter(s => !s.current).slice(-MAX_SEASONS);
const H = { built: new Date().toISOString(), seasons: [], info: {}, p: {} };
const t0 = Date.now();

for (const s of past) {
  const label = s.dateFrom.slice(-4) + '-' + s.dateTo.slice(-2);
  const teams = await get(`/1.0/teams?filter[seasonId]=${s.id}`);
  const clubIds = [...new Set(teams.filter(t => (t.clubName || '').trim() === 'Oostende').map(t => t.clubId))];
  let ms = [];
  for (const c of clubIds) ms.push(...(await get(`/2.0/matches?filter[clubId]=${c}&filter[seasonId]=${s.id}&filter[gameState]=PLAYED`)).map(m => ({ ...m, _c: c })));
  ms = ms.filter((m, i, a) => a.findIndex(x => x.id === m.id) === i && m.matchReport !== 'LIVE');
  const det = await mapLimit(ms, 6, m => get(`/2.0/matches/${m.id}`).then(a => a && a[0] ? { ...a[0], _c: m._c } : null).catch(() => null));
  let digi = 0, withPl = 0;
  for (const d of det.filter(Boolean)) {
    const sides = [d.homeClubId === d._c ? 'HOME' : null, d.awayClubId === d._c ? 'AWAY' : null].filter(Boolean);
    const acts = (d.actions || []).filter(a => !a.deleted);
    if (acts.length) digi++;
    const parts = {}; (d.participants || []).forEach(p => parts[p.id] = p);
    let any = false;
    for (const side of sides) {
      const team = side === 'HOME' ? d.homeTeam : d.awayTeam;
      const lbl = short(d.departmentName || '') + (/\b[A-C]$/.test(team.trim()) ? ' (' + team.trim().slice(-1) + ')' : '');
      const rec = {};
      const R = p => { const k = pkey(p.name || ''); if (!k) return null; const r = rec[k] = rec[k] || { n: nice(p.name), g: 0, o: 0, pen: 0 }; return r; };
      (d.participants || []).filter(p => p.team === side && p.played && p.capNumber > 0).forEach(R);
      for (const a of acts) {
        if (a.team !== side) continue; const p = parts[a.personId]; if (!p) continue; const r = R(p); if (!r) continue;
        if (a.action === 'GOAL') r.g++;
        else if (/^(OUT|OUTDEF|OUTPENALTY)$/.test(a.action)) r.o++;
        else if (a.action === 'PENALTY') r.pen++;
      }
      for (const [k, r] of Object.entries(rec)) {
        any = true;
        const P = H.p[k] = H.p[k] || { names: {}, s: {} };
        P.names[r.n] = (P.names[r.n] || 0) + 1;
        const z = P.s[label] = P.s[label] || [[], 0, 0, 0, 0];
        if (!z[0].includes(lbl)) z[0].push(lbl);
        z[1]++; z[2] += r.g; z[3] += r.o; z[4] += r.pen;
      }
    }
    if (any) withPl++;
  }
  H.seasons.push(label); H.info[label] = [ms.length, digi, withPl];
  console.log(`${label}: ${ms.length} wedstrijden, ${digi} met digitaal blad, ${withPl} met spelerslijst`);
}
// weergavenaam = meest gebruikte schrijfwijze
for (const P of Object.values(H.p)) { P.n = Object.entries(P.names).sort((a, b) => b[1] - a[1])[0][0]; delete P.names; }

// ---- Koppellijst toepassen (updater/aliases.json, enkel hashes) ----
let AL = { alias: {}, split: {} };
try { AL = JSON.parse(await readFile(new URL('aliases.json', import.meta.url), 'utf8')); } catch { console.log('Geen aliases.json, geen koppelingen toegepast.'); }
// 1. Splitsen: één naam die twee verschillende spelers dekt (seizoenen t/m X gaan naar een aparte speler).
for (const [k, P] of Object.entries({ ...H.p })) {
  const sp = AL.split?.[hkey(k)]; if (!sp) continue;
  const [upto, suffix] = sp; const old = { n: P.n + suffix, s: {} };
  for (const s of Object.keys(P.s)) if (s <= upto) { old.s[s] = P.s[s]; delete P.s[s]; }
  if (Object.keys(old.s).length) H.p[k + ' oud'] = old;
  if (!Object.keys(P.s).length) delete H.p[k];
  console.log(`Gesplitst: ${Object.keys(old.s).length} seizoenen apart gezet.`);
}
// 2. Samenvoegen: foute schrijfwijze -> juiste speler. Ook namen uit het huidige seizoen (data.js) tellen mee.
const curNames = {};
try {
  const dj = await readFile(new URL('../dashboard/data.js', import.meta.url), 'utf8');
  const m = dj.match(/window\.ROSC_P=("(?:[^"\\]|\\.)*")/); if (m) for (const n of JSON.parse(m[1]).split(';')) if (n) curNames[pkey(n)] = n;
} catch { }
const byHash = {}; for (const [k, P] of Object.entries(H.p)) byHash[hkey(k)] = { k, n: P.n };
for (const [k, n] of Object.entries(curNames)) if (!byHash[hkey(k)]) byHash[hkey(k)] = { k, n };
H.alias = {}; let merged = 0;
for (const k of new Set([...Object.keys(H.p), ...Object.keys(curNames)])) {
  const th = AL.alias?.[hkey(k)]; if (!th) continue; const T = byHash[th]; if (!T || T.k === k) continue;
  H.alias[k] = [T.k, T.n];
  const P = H.p[k]; if (!P) continue;
  const Q = H.p[T.k] = H.p[T.k] || { n: T.n, s: {} };
  for (const [s, z] of Object.entries(P.s)) {
    const y = Q.s[s] = Q.s[s] || [[], 0, 0, 0, 0];
    for (const l of z[0]) if (!y[0].includes(l)) y[0].push(l);
    for (let i = 1; i < 5; i++) y[i] += z[i];
  }
  delete H.p[k]; merged++;
}
console.log(`Koppellijst: ${merged} namen samengevoegd, ${Object.keys(H.alias).length} koppelingen actief.`);
// teams als tekst bewaren (compacter)
for (const P of Object.values(H.p)) for (const k in P.s) if (Array.isArray(P.s[k][0])) P.s[k][0] = P.s[k][0].join(', ');
const js = `window.ROSC_H=${JSON.stringify(H)};\n`;
if (Object.keys(H.p).length < 20) throw new Error('Te weinig spelers in archief, bestand niet geschreven.');
await writeFile(out + '.tmp', js, 'utf8'); await rename(out + '.tmp', out);
console.log(`history.js geschreven: ${Object.keys(H.p).length} spelers, ${(js.length / 1024).toFixed(1)} kB in ${((Date.now() - t0) / 1000).toFixed(0)} s -> ${out}`);
