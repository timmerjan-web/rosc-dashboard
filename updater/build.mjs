// ROSC dashboard updater
// Leest de API van waterpolo-online.com uit, berekent alle cijfers opnieuw
// en schrijft data.js voor het dashboard.
// Gebruik:  node build.mjs [pad/naar/data.js]
// Vereist Node.js 18 of nieuwer (geen extra pakketten nodig).

const API = 'https://waterpolo-online.com/waterpolorest';
const CLUB = 'WW0000000000680';           // ROSC = club "Oostende"
const OVERTAL_SEC = 18;                     // venster voor over- en ondertal

// Korte namen van de competities zoals het dashboard ze gebruikt.
const SHORT = {
  'Super League': 'Super League', 'SH III': 'SH III', 'Dames': 'Dames', 'U23': 'U23',
  'U18 Div./Afd. 1': 'U18', 'U16 Div./Afd. 1': 'U16 1', 'U16 Div./Afd. 2A': 'U16 2A',
  'U14 Div./Afd. 1': 'U14 1', 'U14 Div./Afd. 2B': 'U14 2B', 'U12 A': 'U12',
};
const short = dep => SHORT[dep] || (/SCWP/.test(dep) ? 'Beker SCWP' : /KBZB/.test(dep) ? 'Beker KBZB' : dep);
// Ploeg (zoals in het dashboard) -> link-naam.
const SLUG = {
  'ROSC A|Super League': 'super-league', 'ROSC B|SH III': 'sh-iii', 'ROSC|Dames': 'dames', 'ROSC|U23': 'u23',
  'ROSC A|Beker KBZB': 'beker-kbzb', 'ROSC B|Beker SCWP': 'beker', 'ROSC|U18': 'u18', 'ROSC A|U16 1': 'u16-1',
  'ROSC B|U16 2A': 'u16-2a', 'ROSC A|U14 1': 'u14-1', 'ROSC B|U14 2B': 'u14-2b', 'ROSC A|U12': 'u12-a', 'ROSC B|U12': 'u12-b',
};

// ---------- hulpfuncties ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Bij een storing van waterpolo-online: 5 pogingen, met 5, 15, 30 en 60 s wachttijd ertussen.
const WAIT = [5, 15, 30, 60];
async function get(path, tries = WAIT.length + 1) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(API + path, { headers: { 'Accept': 'application/json' } });
      if (r.ok) return await r.json();
      throw new Error('HTTP ' + r.status);
    } catch (e) {
      if (i === tries - 1) throw new Error(`${path}: ${e.message}`);
      const w = WAIT[Math.min(i, WAIT.length - 1)];
      console.warn(`${path}: ${e.message} - nieuwe poging over ${w} s (${i + 2}/${tries})`);
      await sleep(w * 1000);
    }
  }
}
// Vaste reserve als /1.0/seasons zelf faalt (seizoen 2026-27). Na 1 juli 2027 aanpassen.
const FALLBACK_SEASON = { id: 'WW0000000000019', dateFrom: '01-07-2026', dateTo: '01-07-2027', current: true };
async function mapLimit(items, n, fn) {               // max n gelijktijdige oproepen
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}
const q = o => '?' + Object.entries(o).map(([k, v]) => `filter[${k}]=${encodeURIComponent(v)}`).join('&');
const sec = t => { const [a, b] = (t || '0:0').split(':').map(Number); return a * 60 + b; };
const nm = s => s.replace(/\s+/g, ' ').trim().replace(/\b([A-ZÀ-Ý])([A-ZÀ-Ý]+)\b/g, (x, f, r) => f + r.toLowerCase());
const toDate = (d, t = '00:00') => { const [dd, mm, yy] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(yy, mm - 1, dd, h, mi); };
const roscName = s => s.replace(/^Oostende /, '');
const matches = (filter, state, sort = 'date.desc|time.desc') =>
  get(`/2.0/matches${q({ ...filter, gameState: state, pilot: true })}&sort=${sort}`);
const DET = new Map();   // matchdetails maar één keer ophalen
const detail = id => { if (!DET.has(id)) DET.set(id, get(`/2.0/matches/${id}`).then(a => a[0])); return DET.get(id); };

// Analyse van één wedstrijd vanuit één kant ('HOME' of 'AWAY').
function analyse(m, side) {
  const parts = {}; (m.participants || []).forEach(p => parts[p.id] = p);
  const acts = (m.actions || []).filter(a => !a.deleted).sort((a, b) => a.period - b.period || sec(b.time) - sec(a.time));
  const np = m.periodCount, pd = m.periodDuration * 60;
  const o = { pf: [0, 0, 0, 0], pa: [0, 0, 0, 0], runF: 0, runFp: 0, runA: 0, runAp: 0, l2F: 0, l2A: 0, exO: 0, upG: 0, upA: 0, exR: 0, dnA: 0, dnG: 0, to: 0, toF: 0, toA: 0, pl: {}, goals: [] };
  let cur = null, len = 0, lenp = 0; const ex = [], tos = [];
  const P = a => { const p = parts[a.personId]; if (!p) return null; const k = nm(p.name); return o.pl[k] = o.pl[k] || { g: 0, o: 0, pen: 0, def: 0 }; };
  for (const a of acts) {
    const t = (a.period - 1) * pd + (pd - sec(a.time));
    if (a.action === 'GOAL') {
      const mine = a.team === side; (mine ? o.pf : o.pa)[a.period - 1]++;
      if (cur === a.team) len++; else { cur = a.team; len = 1; lenp = a.period; }
      if (mine && len > o.runF) { o.runF = len; o.runFp = lenp; }
      if (!mine && len > o.runA) { o.runA = len; o.runAp = lenp; }
      if (a.period === np && sec(a.time) <= 120) mine ? o.l2F++ : o.l2A++;
      for (const e of ex) if (t - e.t >= 0 && t - e.t <= OVERTAL_SEC && !e.used) {
        if (e.team !== side && mine) { o.upG++; e.used = 1; } else if (e.team !== side && !mine) { o.upA++; e.used = 1; }
        else if (e.team === side && !mine) { o.dnA++; e.used = 1; } else if (e.team === side && mine) { o.dnG++; e.used = 1; }
      }
      for (const x of tos) if (t - x.t >= 0 && t - x.t <= 120) mine ? o.toF++ : o.toA++;
      if (mine) { const q2 = P(a); if (q2) q2.g++; const p = parts[a.personId];
        o.goals.push({ n: p ? nm(p.name) : '?', period: a.period, left: sec(a.time), el: pd - sec(a.time), hs: a.standingsHome, as: a.standingsAway }); }
    }
    if (/^(OUT|OUTDEF|OUTPENALTY)$/.test(a.action)) {
      ex.push({ t, team: a.team });
      if (a.team === side) { o.exR++; const q2 = P(a); if (q2) { q2.o++; if (a.action === 'OUTDEF') q2.def++; } } else o.exO++;
    }
    if (a.action === 'PENALTY' && a.team === side) { const q2 = P(a); if (q2) q2.pen++; }
    if (a.action === 'TIMEOUT' && a.team === side) { o.to++; tos.push({ t }); }
  }
  (m.participants || []).filter(p => p.team === side && p.played && p.capNumber > 0)
    .forEach(p => { const k = nm(p.name); o.pl[k] = o.pl[k] || { g: 0, o: 0, pen: 0, def: 0 }; });
  o.has = acts.length > 0; return o;
}

// ---------- hoofdprogramma ----------
async function build() {
  const now = new Date();
  let season;
  try {
    const seasons = await get('/1.0/seasons');
    season = seasons.find(s => s.current) || seasons.at(-1);
  } catch (e) {
    console.warn(`${e.message} - val terug op vast seizoen ${FALLBACK_SEASON.id} (2026-27)`);
    season = FALLBACK_SEASON;
  }
  const S = season.id;
  const sLabel = season.dateFrom.slice(-4) + '-' + season.dateTo.slice(-2);

  // 1. Gespeelde ROSC-wedstrijden met details
  const played = (await matches({ clubId: CLUB, seasonId: S }, 'PLAYED')).filter(m => m.matchReport !== 'LIVE');
  const det = (await mapLimit(played, 6, m => detail(m.id))).filter(Boolean);
  const pn = [], pi = {}; const ix = n => { if (!(n in pi)) { pi[n] = pn.length; pn.push(n); } return pi[n]; };
  const M = []; let fast = null, late = null;
  for (const m of det) {
    const hR = m.homeClubId === CLUB, aR = m.awayClubId === CLUB, c = short(m.departmentName);
    if (hR && aR) { M.push([m.date, c, roscName(m.homeTeam), roscName(m.awayTeam), m.standingsHome, m.standingsAway, 'I', '', ''].join('|')); continue; }
    const side = hR ? 'HOME' : 'AWAY', o = analyse(m, side);
    const opp = (hR ? m.awayTeam : m.homeTeam).replace(/\s+/g, ' ');
    const st = o.has ? [o.pf.join(','), o.pa.join(','), [o.runF, o.runFp, o.runA, o.runAp, o.l2F, o.l2A, o.exO, o.upG, o.upA, o.exR, o.dnA, o.dnG, o.to, o.toF, o.toA].join(',')].join('/') : '';
    const pl = Object.entries(o.pl).map(([k, v]) => [ix(k), v.g, v.o, v.pen, v.def].join(':').replace(/(:0)+$/, '')).join(' ');
    M.push([m.date, c, roscName(hR ? m.homeTeam : m.awayTeam), opp, hR ? m.standingsHome : m.standingsAway, hR ? m.standingsAway : m.standingsHome, hR ? 'T' : 'U', st, pl].join('|'));
    const cn = c.replace(/^U(\d\d) (\d.*)$/, 'U$1 Afd. $2');
    for (const g of o.goals) {
      if (g.period === 1 && (!fast || g.el < fast.s)) fast = { n: g.n, s: g.el, d: m.date, c: cn, op: opp };
      if (g.period === m.periodCount) {               // beslissend: maakt gelijk of zet ROSC voor
        const mine = hR ? g.hs : g.as, their = hR ? g.as : g.hs;
        const fm = hR ? m.standingsHome : m.standingsAway, ft = hR ? m.standingsAway : m.standingsHome;
        const decisive = (mine === their && fm === ft) || (mine === their + 1 && fm > ft && mine === fm);
        if (decisive && (!late || g.left < late.s)) late = { n: g.n, s: g.left, d: m.date, c: cn, op: opp, score: `${mine}-${their}` };
      }
    }
  }

  // 2. Volgende wedstrijd per ploeg
  const up = await matches({ clubId: CLUB, seasonId: S }, 'YETTOPLAY', 'date.asc|time.asc');
  const next = {};
  for (const m of up) {
    if (toDate(m.date, m.time) < now || (m.homeClubId === CLUB && m.awayClubId === CLUB)) continue;
    const hR = m.homeClubId === CLUB;
    const key = roscName(hR ? m.homeTeam : m.awayTeam) + '|' + short(m.departmentName);
    const slug = SLUG[key]; if (!slug || next[slug]) continue;
    next[slug] = { slug, m, hR, oppTeamId: hR ? m.awayTeamId : m.homeTeamId, oppClubId: hR ? m.awayClubId : m.homeClubId,
      opp: (hR ? m.awayTeam : m.homeTeam).replace(/\s+/g, ' ') };
  }

  // 3. Scouting per volgende tegenstander
  const SC = [];
  for (const n of Object.values(next)) {
    let tid = n.oppTeamId;
    let ms = (await matches({ teamId: tid, seasonId: S }, 'PLAYED')).filter(m => m.matchReport !== 'LIVE');
    if (!ms.length) {                                   // bv. beker: neem hun competitieploeg met dezelfde naam
      const teams = await get(`/1.0/teams${q({ clubId: n.oppClubId, seasonId: S })}`);
      const me = teams.find(t => t.id === tid);
      const alt = teams.filter(t => t.id !== tid && me && t.name === me.name);
      for (const t of alt) { const x = (await matches({ teamId: t.id, seasonId: S }, 'PLAYED')).filter(m => m.matchReport !== 'LIVE'); if (x.length > ms.length) { ms = x; tid = t.id; } }
    }
    const ds = (await mapLimit(ms, 6, m => detail(m.id))).filter(Boolean);
    const rows = [], pl = {};
    const tot = { pf: [0, 0, 0, 0], pa: [0, 0, 0, 0], exO: 0, upG: 0, exR: 0, dnA: 0, runF: 0, runA: 0, has: 0, ht: [[0, 0], [0, 0], [0, 0]], l2F: 0, l2A: 0, sp: 0 };
    for (const m of ds) {
      const h = m.homeTeamId === tid, side = h ? 'HOME' : 'AWAY';
      const gf = h ? m.standingsHome : m.standingsAway, ga = h ? m.standingsAway : m.standingsHome;
      const res = gf > ga ? 'W' : gf === ga ? 'G' : 'V'; const o = analyse(m, side);
      rows.push([m.date.slice(0, 5), (h ? m.awayTeam : m.homeTeam).replace(/\s+/g, ' '), gf, ga, h ? 'T' : 'U', res, (h ? m.awayClubId : m.homeClubId) === CLUB ? 1 : 0].join('~'));
      if (!o.has) continue;
      tot.has++; for (let i = 0; i < 4; i++) { tot.pf[i] += o.pf[i]; tot.pa[i] += o.pa[i]; }
      tot.exO += o.exO; tot.upG += o.upG; tot.exR += o.exR; tot.dnA += o.dnA; tot.l2F += o.l2F; tot.l2A += o.l2A;
      tot.runF = Math.max(tot.runF, o.runF); tot.runA = Math.max(tot.runA, o.runA);
      const hp = Math.ceil(m.periodCount / 2), hf = o.pf.slice(0, hp).reduce((a, b) => a + b, 0), ha = o.pa.slice(0, hp).reduce((a, b) => a + b, 0);
      const k = hf > ha ? 0 : hf === ha ? 1 : 2; tot.ht[k][0]++; if (res === 'W') tot.ht[k][1]++;
      tot.sp += Object.values(o.pl).filter(p => p.g).length;
      for (const [nmk, v] of Object.entries(o.pl)) { const z = pl[nmk] = pl[nmk] || { g: 0, o: 0, pen: 0, mp: 0 }; z.g += v.g; z.o += v.o; z.pen += v.pen; z.mp++; }
    }
    const P = Object.entries(pl).map(([k, v]) => [k, v.g, v.o, v.pen, v.mp]);
    const top = P.filter(p => p[1]).sort((a, b) => b[1] - a[1]).slice(0, 8).map(p => p.join('~')).join(';');
    const dis = P.filter(p => p[2]).sort((a, b) => b[2] - a[2]).slice(0, 4).map(p => p.join('~')).join(';');
    const m = n.m;
    SC.push([n.slug, m.date, m.time, n.hR ? 'T' : 'U', n.opp, `${m.poolName}, ${m.poolCity.trim()}`, short(m.departmentName), rows.join(';'), top, dis,
      [tot.has, tot.pf.join(','), tot.pa.join(','), tot.exO, tot.upG, tot.exR, tot.dnA, tot.runF, tot.runA, tot.l2F, tot.l2A, tot.ht[0].join(','), tot.ht[1].join(','), tot.ht[2].join(','), tot.sp].join('~')].join('|'));
  }

  // 4. Klassementen en evolutie per speeldag
  const rteams = await get(`/1.0/teams${q({ clubId: CLUB, seasonId: S })}`);
  const deps = [...new Set(rteams.map(t => t.departmentId))];
  const wk = s => { const d = toDate(s); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return d; };
  const lab = d => { const s = new Date(d); s.setDate(s.getDate() + 5); return String(s.getDate()).padStart(2, '0') + '/' + String(s.getMonth() + 1).padStart(2, '0'); };
  const T = [];
  for (const dep of deps) {
    let st; try { st = await get(`/1.0/departments/${dep}/standings`); } catch { continue; }
    if (!st || !st.length) continue;
    const c = short(rteams.find(t => t.departmentId === dep).departmentName);
    const name = {}; st.forEach(r => name[r.teamId] = (r.clubName + ' ' + r.teamName).replace(/\s+/g, ' '));
    const ids = st.map(r => r.teamId);
    const ms = st.flatMap(r => r.opponents.flatMap(o => o.matches.filter(x => x.played).map(x => ({ d: x.seoName.slice(0, 10), h: o.homeTeamId, a: o.awayTeamId, hs: x.resultHome, as: x.resultGuest }))));
    ms.forEach(x => x.w = wk(x.d).getTime());
    const weeks = [...new Set(ms.map(x => x.w))].sort((a, b) => a - b);
    const rosc = st.filter(r => r.clubId === CLUB).map(r => r.teamId);
    const evo = Object.fromEntries(rosc.map(i => [i, []]));
    for (const w of weeks) {
      const tab = Object.fromEntries(ids.map(i => [i, { p: 0, gd: 0, gf: 0 }]));
      for (const x of ms.filter(x => x.w <= w)) {
        const H = tab[x.h], A = tab[x.a]; if (!H || !A) continue;
        H.gf += x.hs; A.gf += x.as; H.gd += x.hs - x.as; A.gd += x.as - x.hs;
        if (x.hs > x.as) H.p += 3; else if (x.hs < x.as) A.p += 3; else { H.p++; A.p++; }
      }
      const order = ids.slice().sort((x, y) => tab[y].p - tab[x].p || tab[y].gd - tab[x].gd || tab[y].gf - tab[x].gf);
      const playedNow = new Set(ms.filter(x => x.w === w).flatMap(x => [x.h, x.a]));
      for (const i of rosc) if (playedNow.has(i)) evo[i].push([lab(w), order.indexOf(i) + 1, tab[i].p].join(','));
    }
    const tbl = st.map(r => [r.position, name[r.teamId], r.pointsTotal, r.gamesPlayed, r.gamesWon, r.gamesDraw, r.gamesLost, r.goalsFor, r.goalsAgainst].join('~')).join(';');
    const ev = rosc.map(i => roscName(name[i]) + '=' + evo[i].join(' ')).join('^');
    T.push([c, st.length, tbl, ev].join('|'));
  }

  // 5. Spelersklassementen over de hele reeks (alle ploegen), per competitie van een ROSC-ploeg
  const L = {};
  for (const dep of deps) {
    const c = short(rteams.find(t => t.departmentId === dep).departmentName);
    let ms; try { ms = await get(`/2.0/matches${q({ departmentId: dep, seasonId: S, gameState: 'PLAYED', pilot: true })}`); } catch { continue; }
    ms = ms.filter(m => m.matchReport !== 'LIVE');
    if (!ms.length) continue;
    const ds = (await mapLimit(ms, 6, m => detail(m.id).catch(() => null))).filter(Boolean);
    const P = {}; let cnt = 0;
    for (const m of ds) {
      const acts = (m.actions || []).filter(a => !a.deleted); if (!acts.length) continue; cnt++;
      const parts = {}; (m.participants || []).forEach(p => parts[p.id] = p);
      const tm = side => (side === 'HOME' ? m.homeTeam : m.awayTeam).replace(/\s+/g, ' ').trim();
      const rosc = side => (side === 'HOME' ? m.homeClubId : m.awayClubId) === CLUB;
      const R = p => { const k = nm(p.name) + '|' + tm(p.team); return P[k] = P[k] || { n: nm(p.name), t: roscName(tm(p.team)), r: rosc(p.team) ? 1 : 0, mp: 0, g: 0, o: 0, pen: 0 }; };
      (m.participants || []).filter(p => p.played && p.capNumber > 0).forEach(p => R(p).mp++);
      for (const a of acts) { const p = parts[a.personId]; if (!p) continue; const r = R(p);
        if (a.action === 'GOAL') r.g++; else if (/^(OUT|OUTDEF|OUTPENALTY|BRUT)$/.test(a.action)) r.o++; else if (a.action === 'PENALTY') r.pen++; }
    }
    const all = Object.values(P).filter(r => r.mp);
    const keep = new Set();
    for (const k of ['g', 'o', 'pen']) all.filter(r => r[k]).sort((a, b) => b[k] - a[k]).slice(0, 40).forEach(r => keep.add(r));
    all.filter(r => r.mp >= 3).sort((a, b) => b.g / b.mp - a.g / a.mp).slice(0, 40).forEach(r => keep.add(r));
    all.filter(r => r.r).forEach(r => keep.add(r));
    L[c] = { n: cnt, tot: ms.length, rows: [...keep].map(r => [r.n, r.t, r.r, r.mp, r.g, r.o, r.pen]) };
  }

  // 6. data.js samenstellen
  const bt = s => s.replace(/`/g, "'").replace(/\$\{/g, '$ {');
  return [
    `window.ROSC_META=${JSON.stringify({ updated: now.toISOString(), season: sLabel })};`,
    `window.ROSC_X=${JSON.stringify({ fast, late })};`,
    `window.ROSC_P=${JSON.stringify(pn.join(';'))};`,
    'window.ROSC_M=`' + bt(M.join('\n')) + '`;',
    'window.ROSC_S=`' + bt(SC.join('\n')) + '`;',
    'window.ROSC_T=`' + bt(T.join('\n')) + '`;',
    `window.ROSC_L=${JSON.stringify(L).replace(/<\//g, '<\\/')};`, ''
  ].join('\n');
}

// Werkt in Node (schrijft bestand) en in een browser (geeft tekst terug).
if (typeof process !== 'undefined' && process.versions?.node) {
  const { writeFile, rename } = await import('node:fs/promises');
  const out = process.argv[2] || 'data.js';
  const t0 = Date.now();
  const js = await build();
  if (!js.includes('window.ROSC_M=`') || js.length < 2000) throw new Error('Onvolledige data, bestaand bestand niet overschreven.');
  await writeFile(out + '.tmp', js, 'utf8'); await rename(out + '.tmp', out);
  console.log(`data.js bijgewerkt (${(js.length / 1024).toFixed(1)} kB) in ${((Date.now() - t0) / 1000).toFixed(0)} s -> ${out}`);
} else {
  globalThis.ROSC_BUILD = build;
}
