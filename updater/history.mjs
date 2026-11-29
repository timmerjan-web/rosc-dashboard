// ROSC archief: haalt de voorbije seizoenen op (max. 10) en bewaart per speler de cijfers per seizoen.
// Draait bij elke update (ca. 20 s); het resultaat komt alleen versleuteld online, nooit in de repository.
// Gebruik:  node updater/history.mjs [pad/naar/history.js]
import { writeFile, readFile, rename } from 'node:fs/promises';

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
// Dezelfde sleutel wordt in het dashboard gebruikt (pkey in index.html).
const pkey = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(' ').filter(Boolean).sort().join(' ');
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
// weergavenaam = meest gebruikte schrijfwijze; teams als tekst bewaren (compacter)
for (const P of Object.values(H.p)) {
  P.n = Object.entries(P.names).sort((a, b) => b[1] - a[1])[0][0]; delete P.names;
  for (const k in P.s) P.s[k][0] = P.s[k][0].join(', ');
}
const js = `window.ROSC_H=${JSON.stringify(H)};\n`;
if (Object.keys(H.p).length < 20) throw new Error('Te weinig spelers in archief, bestand niet geschreven.');
await writeFile(out + '.tmp', js, 'utf8'); await rename(out + '.tmp', out);
console.log(`history.js geschreven: ${Object.keys(H.p).length} spelers, ${(js.length / 1024).toFixed(1)} kB in ${((Date.now() - t0) / 1000).toFixed(0)} s -> ${out}`);
