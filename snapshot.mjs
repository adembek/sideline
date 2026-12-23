// Saves real data for an offline preview: node snapshot.mjs <out.json>. The live app does not use this.
import { writeFileSync } from 'node:fs';
import { raw, LEAGUES, NEWS_ONLY } from './api.js';
const data = {}, jobs = [], logos = {}, P2 = n => String(n).padStart(2, '0');
const add = (k, ...a) => jobs.push(async () => { try { data[[k, ...a].join(':')] = await raw[k](...a); } catch (e) { console.log('skip', k, ...a, e.message); } });
const run = async () => { const q = jobs.splice(0); await Promise.all(Array.from({ length: 12 }, async () => { while (q.length) await q.shift()(); })); };
const days = [-2, -1, 0, 1, 2, 3].map(n => { const d = new Date(Date.now() - 8 * 36e5 + n * 864e5); return d.getUTCFullYear() + P2(d.getUTCMonth() + 1) + P2(d.getUTCDate()); });
for (const l in LEAGUES) { days.forEach(d => add('board', l, d)); add('news', l);
  if (!LEAGUES[l].nostand) for (const v of LEAGUES[l].college ? ['top25', 'conf'] : LEAGUES[l].s === 'sc' ? ['conf'] : ['conf', 'div']) add('standings', l, v); }
for (const l in NEWS_ONLY) add('news', l);
add('board', 'nfl', 'week'); for (const l of ['nba', 'nfl', 'nhl', 'mlb', 'wnba']) { add('injuries', l); add('teams', l); }
await run();
const FOL = [['ncaaf', '26'], ['ncaaf', '30'], ['intl', '4375']];
for (const l of ['nba', 'nfl', 'nhl']) for (const t of data['teams:' + l]) FOL.push([l, t.id]);
FOL.forEach(t => add('team', ...t)); await run();
const ids = new Set();
for (const [k, v] of Object.entries(data)) {
  if (k.startsWith('board')) for (const g of v) if (['nba', 'nfl', 'nhl', 'ncaaf'].includes(g.lg) || g.home.rank || g.away.rank) ids.add(g.lg + ':' + g.id);
  if (k.startsWith('team:')) { const i = v.games.findIndex(g => g.state !== 'post'), at = i < 0 ? v.games.length : i; v.games = v.games.slice(Math.max(0, at - 5), at + 6);
    if (['13', '2', '18'].includes(v.id) && v.lg === 'nba' || v.lg !== 'nba' && ['24', '25', '8', '26', '30', '4375'].includes(v.id)) v.games.forEach(g => ids.add(g.lg + ':' + g.id)); }
}
ids.forEach(i => add('game', ...i.split(':'))); await run();
for (const k in data) if (k.startsWith('standings')) for (const g of data[k].groups) for (const r of g.rows) for (const s in r.st) if (!/^(REC|PTS|vsconf|total|wins|losses|winpercent|gamesbehind|streak|ties|gamesplayed|otlosses|points|playoffseed)$/.test(s)) delete r.st[s];
const want = new Set(['intl/500/irq'].map(() => 'https://a.espncdn.com/i/teamlogos/countries/500/irq.png'));
for (const l of ['nba', 'nfl', 'nhl', 'mlb']) data['teams:' + l].forEach(t => want.add(t.logo));
for (const [k, v] of Object.entries(data)) { if (k.startsWith('team:')) want.add(v.logo); if (/:top25$/.test(k)) v.groups[0].rows.forEach(r => want.add(r.logo)); }
for (const id of [26, 30]) want.add(`https://a.espncdn.com/i/teamlogos/ncaa/500/${id}.png`);
for (const u of want) if (u) jobs.push(async () => { const p = new URL(u).pathname; for (const q of [p.replace('/500/', '/500-dark/'), p]) { const r = await fetch(`https://a.espncdn.com/combiner/i?img=${q}&w=80&h=80`).catch(() => 0);
  if (r?.ok) { logos[u] = 'data:image/png;base64,' + Buffer.from(await r.arrayBuffer()).toString('base64'); return; } } });
await run();
writeFileSync(process.argv[2], JSON.stringify({ at: new Date().toISOString(), data, logos }));
console.log(Object.keys(data).length, 'items', ids.size, 'games', Object.keys(logos).length, 'logos');
