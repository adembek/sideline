// Other places to get scores when the main feed is down. Each league here offers some of the same calls as api.js.
import { TEAMS } from './teams.js';
// The only addresses the relay may use for backups
export const ALT = { nfl: 'https://raw.githubusercontent.com/nflverse/nfldata/HEAD/data/games.csv' };
const PAGE = typeof document !== 'undefined', held = new Map();
async function alt(name, read) { // keeps an answer for 5 minutes
  const h = held.get(name); if (h && Date.now() - h.at < 3e5) return h.p;
  const p = fetch(PAGE ? '/alt/' + name : ALT[name], { signal: AbortSignal.timeout(12000) }).then(async r => { if (!r.ok) throw new Error('The backup did not answer'); return read(await r.text()); });
  held.set(name, { at: Date.now(), p }); p.catch(() => held.delete(name)); return p;
}
const flat = d => d.replace(/-/g, ''), shift = (d, n) => { const x = new Date(d + 'T12:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
// "2026-12-24", "20:15" in New York, as an exact time
function eastern(day, time) {
  const t = new Date(`${day}T${time}:00Z`), h = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(`${day}T17:00Z`));
  return new Date(+t + (17 - h) * 36e5).toISOString();
}
const cells = l => [...l.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m => m[1] ?? m[2]);
const team = (lg, ab) => { const t = TEAMS[lg][ab]; if (!t) throw new Error('Unknown team ' + ab);
  return { id: t[0], ab, name: t[1], short: t[2], color: t[3], logo: `https://a.espncdn.com/i/teamlogos/${lg}/500/${ab.toLowerCase()}.png` }; };
const abOf = (lg, id) => Object.keys(TEAMS[lg]).find(a => TEAMS[lg][a][0] === id);

/* NFL: nflverse, a free public file with every game. Final scores arrive about half an hour after a game; it has no live scores. */
const NFL_AB = { LA: 'LAR', WAS: 'WSH' }, ROUND = { WC: ['3-1', 'Wild Card'], DIV: ['3-2', 'Divisional Round'], CON: ['3-3', 'Conference Championships'], SB: ['3-4', 'Super Bowl'] };
// Stadiums abroad are listed without a city
const AWAY = { 'Melbourne Cricket Ground': 'Melbourne Cricket Ground, Melbourne', 'Maracana Stadium': 'Maracanã Stadium, Rio De Janeiro', 'Tottenham Hotspur Stadium': 'Tottenham Hotspur Stadium, London', 'Wembley Stadium': 'Wembley Stadium, London',
  'Stade de France': 'Stade de France, Saint-Denis', Bernabeu: 'Santiago Bernabéu, Madrid', 'FC Bayern Munich Stadium': 'FC Bayern Munich Stadium, Munich', 'Estadio Banorte': 'Estadio Banorte, Mexico City' };
const nflGames = () => alt('nfl', text => {
  const lines = text.trim().split('\n'), head = lines[0].trim().split(','), year = lines.at(-1).slice(0, 5);
  const rows = lines.filter(l => l.startsWith(year)).map(l => { const c = cells(l.trim()); return Object.fromEntries(head.map((h, i) => [h, c[i] ?? ''])); });
  if (!rows.length || !('espn' in rows[0])) throw new Error('The backup changed its format');
  const T = a => NFL_AB[a] || a, won = {}, add = (a, k) => ((won[a] ??= { w: 0, l: 0, t: 0, run: [] })[k]++, won[a].run.push(k));
  for (const r of rows) if (r.game_type === 'REG' && r.home_score !== '') { const d = r.home_score - r.away_score; add(T(r.home_team), d > 0 ? 'w' : d < 0 ? 'l' : 't'); add(T(r.away_team), d < 0 ? 'w' : d > 0 ? 'l' : 't'); }
  const rec = a => { const x = won[a]; return x ? [x.w, x.l, ...(x.t ? [x.t] : [])].join('-') : ''; };
  const games = rows.filter(r => r.espn && r.gameday).map(r => {
    const done = r.home_score !== '' && r.away_score !== '', date = eastern(r.gameday, r.gametime || '13:00'), late = !done && r.gametime && new Date(date) < Date.now(), h = T(r.home_team), a = T(r.away_team);
    const side = (ab, mine, other) => ({ ...team('nfl', ab), score: done ? mine : '', win: done && +mine > +other, rank: 0, rec: rec(ab), line: [] });
    const fav = +r.spread_line, ml = x => !x ? '' : +x > 0 ? '+' + x : x;
    return { k: r.game_type === 'REG' ? '2-' + r.week : ROUND[r.game_type]?.[0], n: r.game_type === 'REG' ? 'Week ' + r.week : ROUND[r.game_type]?.[1], day: flat(r.gameday),
      odds: r.spread_line === '' && r.total_line === '' ? null : { by: 'nflverse', spread: r.spread_line === '' ? '' : fav ? `${fav > 0 ? h : a} ${-Math.abs(fav)}` : 'EVEN', total: r.total_line, away: ml(r.away_moneyline), home: ml(r.home_moneyline), draw: '' },
      g: { id: r.espn, lg: 'nfl', date, state: done ? 'post' : 'pre', detail: done ? (r.overtime === '1' ? 'Final/OT' : 'Final') : late ? 'Waiting for final' : '', tbd: !r.gametime, off: !!late, period: 0, clock: null,
        away: side(a, r.away_score, r.home_score), home: side(h, r.home_score, r.away_score), place: r.location === 'Home' ? TEAMS.nfl[h][6] : AWAY[r.stadium] || r.stadium, tv: '', note: '', sit: '' } };
  });
  return { games, won, rec };
});
const nfl = {
  async board(day) { const { games } = await nflGames(); return games.filter(x => day[0] === 'w' ? 'w' + x.k === day : x.day === day).map(x => x.g); },
  async weeks() {
    const by = new Map(); for (const x of (await nflGames()).games) if (x.k) { const w = by.get(x.k) || { k: x.k, n: x.n, d: x.day }; if (x.day < w.d) w.d = x.day; by.set(x.k, w); }
    return [...by.values()].map(({ k, n, d }) => { d = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`; const from = shift(d, -((new Date(d + 'T12:00Z').getUTCDay() + 4) % 7)); return { k, n, from: flat(from), to: flat(shift(from, 6)) }; }); // weeks run Wednesday to Tuesday
  },
  async game(id) { const x = (await nflGames()).games.find(x => x.g.id === id); if (!x) throw new Error('Not in the backup');
    return { g: x.g, cast: null, known: false, inj: {}, odds: x.odds, stats: [], box: [], leaders: [], plays: [], news: [] }; },
  async team(id) { const { games, rec } = await nflGames(), ab = abOf('nfl', id); return { ...team('nfl', ab), lg: 'nfl', rec: rec(ab), stand: TEAMS.nfl[ab][5], next: null, games: games.map(x => x.g).filter(g => g.home.id === id || g.away.id === id) }; },
  async standings(view) {
    const { won } = await nflGames(), by = {};
    for (const ab in TEAMS.nfl) { const w = won[ab] || { w: 0, l: 0, t: 0, run: [] }, n = w.w + w.l + w.t, end = w.run.at(-1), run = end ? w.run.length - 1 - w.run.findLastIndex(k => k !== end) : 0;
      (by[TEAMS.nfl[ab][view === 'div' ? 5 : 4]] ??= []).push({ ...team('nfl', ab), name: TEAMS.nfl[ab][2], st: { wins: w.w, losses: w.l, ties: w.t, winpercent: n ? ((w.w + w.t / 2) / n).toFixed(3).replace(/^0/, '') : '.000', streak: end ? end.toUpperCase() + run : '-' } }); }
    return { groups: Object.entries(by).sort(([a], [b]) => a < b ? -1 : 1).map(([name, rows]) => ({ name, rows })) };
  },
};
export const BACKUPS = { nfl };
