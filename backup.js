// Other places to get scores when the main feed is down. Each league here offers some of the same calls as api.js.
// Games come out in the app's own shape, with the main feed's team ids, so following and alerts keep working.
import { TEAMS } from './teams.js';
const GH = 'https://github.com/sportsdataverse/sportsdataverse-data/releases/download/', DATE = '(\\d{4}-\\d\\d-\\d\\d)';
// The only addresses the relay may use for backups: [pattern, address, seconds to keep]
const ALT = [
  ['nfl', () => 'https://raw.githubusercontent.com/nflverse/nfldata/HEAD/data/games.csv', 300],
  ['nba/(\\d{4})', y => `${GH}espn_nba_schedules/nba_schedule_${y}.csv`, 300],
  ['wnba/(\\d{4})', y => `${GH}espn_wnba_schedules/wnba_schedule_${y}.csv`, 300],
  ['nbalive', () => 'https://cdn.nba.com/static/json/liveData/scoreboard/todaysScoreboard_00.json', 15],
  ['nhl/day/' + DATE, d => 'https://api-web.nhle.com/v1/score/' + d, 15],
  ['nhl/standings', () => 'https://api-web.nhle.com/v1/standings/now', 300],
  ['nhl/team/([A-Z]{3})/(\\d{8})', (t, s) => `https://api-web.nhle.com/v1/club-schedule-season/${t}/${s}`, 300],
  ['mlb/day/' + DATE, d => `https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=${d}&hydrate=team,linescore,venue(location)`, 15],
  ['mlb/standings/(\\d{4})', y => `https://statsapi.mlb.com/api/v1/standings?leagueId=103,104&season=${y}`, 300],
  ['mlb/team/(\\d+)/(\\d{4})', (t, y) => `https://statsapi.mlb.com/api/v1/schedule?sportId=1&teamId=${t}&season=${y}&gameType=R&hydrate=team,venue(location)`, 300],
  ['(basketball-men|basketball-women)/' + DATE, (s, d) => `https://ncaa-api.henrygd.me/scoreboard/${s}/d1/${d.replace(/-/g, '/')}/all-conf`, 15],
  ['football/(\\d{4})/(P|\\d\\d)', (y, w) => `https://ncaa-api.henrygd.me/scoreboard/football/fbs/${y}/${w}/all-conf`, 15],
];
export function altUrl(path) { for (const [p, to, keep] of ALT) { const m = path.match(new RegExp('^' + p + '$')); if (m) return { url: to(...m.slice(1)), keep }; } }

const PAGE = typeof document !== 'undefined', held = new Map();
function alt(path, read = JSON.parse) { // asks once and shares the answer for a while
  const { url, keep } = altUrl(path), h = held.get(path); if (h && Date.now() - h.at < keep * 1000) return h.p;
  const p = fetch(PAGE ? '/alt/' + path : url, { headers: PAGE ? {} : { 'user-agent': 'DemSports personal scores app' }, signal: AbortSignal.timeout(12000) }).then(async r => { if (!r.ok) throw new Error('The backup did not answer'); return read(await r.text()); });
  if (held.size > 60) held.clear();
  held.set(path, { at: Date.now(), p }); p.catch(() => held.delete(path)); return p;
}

/* ---------- shared pieces ---------- */
const flat = d => d.replace(/-/g, ''), dash = d => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
const shift = (d, n) => { const x = new Date(d + 'T12:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const etDay = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }), etHour = t => +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(t));
const eastern = (day, time) => new Date(+new Date(`${day}T${time}:00Z`) + (17 - etHour(day + 'T17:00Z')) * 36e5).toISOString(); // "2026-12-24", "20:15" in New York
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const cells = l => { if (!l.includes('"')) return l.split(','); return [...l.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m => m[1] ?? m[2]); };
const table = (text, need, keep = () => true) => { const lines = []; let part = '';
  for (const l of text.trim().split('\n')) { part = part ? part + ' ' + l : l; if (part.split('"').length % 2) { lines.push(part); part = ''; } } // quoted text can run over several lines
  const head = cells(lines[0].trim());
  if (!need.every(n => head.includes(n))) throw new Error('The backup changed its format');
  return lines.slice(1).filter(keep).map(l => { const c = cells(l.trim()); return Object.fromEntries(head.map((h, i) => [h, c[i] ?? ''])); }); };
const team = (lg, ab) => { const t = TEAMS[lg][ab]; if (!t) throw new Error('Unknown team ' + ab);
  return { id: t[0], ab, name: t[1], short: t[2], color: t[3], logo: `https://a.espncdn.com/i/teamlogos/${lg}/500/${ab.toLowerCase()}.png` }; };
const abOf = (lg, id) => Object.keys(TEAMS[lg]).find(a => TEAMS[lg][a][0] === id);
const game = o => ({ state: 'pre', detail: '', tbd: false, off: false, period: 0, clock: null, place: '', tv: '', note: '', sit: '', ...o });
const side = (t, score, win, more) => ({ ...t, score: score == null ? '' : String(score), win: !!win, rank: 0, rec: '', line: [], ...more });
const page = (g, x = {}) => ({ g, cast: null, known: false, inj: {}, odds: null, stats: [], box: [], leaders: [], plays: [], news: [], ...x });
const pct = (w, n) => n ? (w / n).toFixed(3).replace(/^0/, '') : '.000';
const groups = by => ({ groups: Object.entries(by).sort(([a], [b]) => a < b ? -1 : 1).map(([name, rows]) => ({ name, rows })) });

/* ---------- leagues with a file of the whole season (no live scores) ---------- */
function season(lg, load) { // load gives [{ g, day, k, n, odds, counts }]
  const tally = async () => { const all = await load(), won = {}, add = (s, o) => { const w = won[s.id] ??= { w: 0, l: 0, t: 0, run: [] }, k = +s.score > +o.score ? 'w' : +s.score < +o.score ? 'l' : 't'; w[k]++; w.run.push(k); };
    for (const { g, counts } of all) if (counts && g.state === 'post') { add(g.away, g.home); add(g.home, g.away); }
    const rec = id => { const x = won[id]; return x ? [x.w, x.l, ...(x.t ? [x.t] : [])].join('-') : ''; };
    for (const { g } of all) { g.away.rec = rec(g.away.id); g.home.rec = rec(g.home.id); } return { all, won, rec }; };
  return {
    live: false,
    async board(day) { return (await tally()).all.filter(x => day[0] === 'w' ? 'w' + x.k === day : x.day === day).map(x => x.g); },
    async game(id) { const x = (await tally()).all.find(x => x.g.id === id); if (!x) throw new Error('Not in the backup'); return page(x.g, { odds: x.odds || null }); },
    async team(id) { const { all, rec } = await tally(), ab = abOf(lg, id); return { ...team(lg, ab), lg, rec: rec(id), stand: TEAMS[lg][ab][5], next: null, games: all.map(x => x.g).filter(g => g.home.id === id || g.away.id === id) }; },
    async standings(view) {
      const { won } = await tally(), by = {};
      for (const ab in TEAMS[lg]) { const t = TEAMS[lg][ab], w = won[t[0]] || { w: 0, l: 0, t: 0, run: [] }, end = w.run.at(-1), run = end ? w.run.length - 1 - w.run.findLastIndex(k => k !== end) : 0;
        (by[t[view === 'div' ? 5 : 4]] ??= []).push({ w, ...team(lg, ab), name: t[2], st: { wins: w.w, losses: w.l, ties: w.t, winpercent: pct(w.w + w.t / 2, w.w + w.l + w.t), streak: end ? end.toUpperCase() + run : '-' } }); }
      for (const rows of Object.values(by)) { const top = Math.max(...rows.map(r => r.w.w - r.w.l)); for (const r of rows) { const gb = (top - r.w.w + r.w.l) / 2; r.st.gamesbehind = gb ? String(gb) : '-'; delete r.w; } }
      return groups(by);
    },
  };
}
const waiting = (done, date, tbd) => !done && !tbd && new Date(date) < Date.now();

/* NFL: nflverse, updated through the day. Final scores arrive about half an hour after a game. */
const NFL_AB = { LA: 'LAR', WAS: 'WSH' }, ROUND = { WC: ['3-1', 'Wild Card'], DIV: ['3-2', 'Divisional Round'], CON: ['3-3', 'Conference Championships'], SB: ['3-4', 'Super Bowl'] };
// Stadiums abroad are listed without a city
const AWAY = { 'Melbourne Cricket Ground': 'Melbourne Cricket Ground, Melbourne', 'Maracana Stadium': 'Maracanã Stadium, Rio De Janeiro', 'Tottenham Hotspur Stadium': 'Tottenham Hotspur Stadium, London', 'Wembley Stadium': 'Wembley Stadium, London',
  'Stade de France': 'Stade de France, Saint-Denis', Bernabeu: 'Santiago Bernabéu, Madrid', 'FC Bayern Munich Stadium': 'FC Bayern Munich Stadium, Munich', 'Estadio Banorte': 'Estadio Banorte, Mexico City' };
const nflGames = () => alt('nfl', text => { const year = text.trim().split('\n').at(-1).slice(0, 5);
  return table(text, ['espn', 'gameday', 'home_score'], l => l.startsWith(year)).filter(r => r.espn && r.gameday).map(r => {
    const done = r.home_score !== '' && r.away_score !== '', date = eastern(r.gameday, r.gametime || '13:00'), late = waiting(done, date, !r.gametime), h = NFL_AB[r.home_team] || r.home_team, a = NFL_AB[r.away_team] || r.away_team, reg = r.game_type === 'REG';
    const fav = +r.spread_line, ml = x => +x > 0 ? '+' + x : x;
    return { k: reg ? '2-' + r.week : ROUND[r.game_type]?.[0], n: reg ? 'Week ' + r.week : ROUND[r.game_type]?.[1], day: flat(r.gameday), counts: reg,
      odds: r.spread_line === '' && r.total_line === '' ? null : { by: 'nflverse', spread: r.spread_line === '' ? '' : fav ? `${fav > 0 ? h : a} ${-Math.abs(fav)}` : 'EVEN', total: r.total_line, away: ml(r.away_moneyline), home: ml(r.home_moneyline), draw: '' },
      g: game({ id: r.espn, lg: 'nfl', date, state: done ? 'post' : 'pre', detail: done ? (r.overtime === '1' ? 'Final/OT' : 'Final') : late ? 'Waiting for final' : '', tbd: !r.gametime, off: late,
        away: side(team('nfl', a), done ? r.away_score : null, done && +r.away_score > +r.home_score), home: side(team('nfl', h), done ? r.home_score : null, done && +r.home_score > +r.away_score), place: r.location === 'Home' ? TEAMS.nfl[h][6] : AWAY[r.stadium] || r.stadium }) };
  }); });
const nfl = { ...season('nfl', nflGames), async weeks() {
  const by = new Map(); for (const x of await nflGames()) if (x.k) { const w = by.get(x.k) || { k: x.k, n: x.n, d: x.day }; if (x.day < w.d) w.d = x.day; by.set(x.k, w); }
  return [...by.values()].map(({ k, n, d }) => { d = dash(d); const from = shift(d, -((new Date(d + 'T12:00Z').getUTCDay() + 4) % 7)); return { k, n, from: flat(from), to: flat(shift(from, 6)) }; }); // weeks run Wednesday to Tuesday
} };

/* NBA and WNBA: sportsdataverse, updated every morning. Last night's finals arrive the next day. */
const hoops = lg => season(lg, () => { const d = etDay(Date.now()), y = +d.slice(0, 4) + (lg === 'nba' && +d.slice(5, 7) > 8 ? 1 : 0);
  return alt(`${lg}/${y}`, text => table(text, ['id', 'date', 'home_id', 'home_score', 'status_type_state']).filter(r => abOf(lg, r.home_id) && abOf(lg, r.away_id)).map(r => {
    const off = /postponed|cancell?ed/i.test(r.status_type_name), done = r.status_type_state === 'post' && !off, tbd = r.time_valid === 'false', late = waiting(done, r.date, tbd), s = k => side(team(lg, abOf(lg, r[k + '_id'])), done ? parseInt(r[k + '_score']) : null, done && r[k + '_winner'] === 'true');
    return { day: flat(etDay(r.date)), counts: r.season_type === '2' && !/championship/i.test(r.notes_headline), g: game({ id: r.id, lg, date: r.date, state: done ? 'post' : 'pre', detail: off ? r.status_type_description : done ? r.status_type_short_detail || 'Final' : late ? 'Waiting for final' : '', tbd, off: off || late,
      away: s('away'), home: s('home'), place: [r.venue_full_name, r.venue_address_city].filter(Boolean).join(', '), tv: r.broadcast || '', note: r.notes_headline || '' }) };
  }).sort((a, b) => new Date(a.g.date) - new Date(b.g.date))); });

/* ---------- leagues with live scores by day ---------- */
function daily(full, more = {}) { // full gives [{ g, x }] for a day, x being extras for the game page
  return { live: true,
    async board(day) { return (await full(day)).map(r => r.g); },
    // The app may know the game by the main feed's id, so it also passes who is playing and when
    async game(id, hint) {
      const at = hint?.date ? etDay(hint.date) : etDay(Date.now() - 5 * 36e5);
      for (const d of hint?.date ? [at] : [at, shift(at, -1), shift(at, 1)]) { const l = await full(flat(d)), r = l.find(r => r.g.id === id) || pair(l, hint, r => r.g); if (r) return page(flip(r.g, hint), r.x); }
      throw new Error('Not in the backup');
    }, ...more };
}
// The same game in another list: same teams, nearest start (baseball has doubleheaders). Sources can disagree on
// who is home at a neutral site, so either order counts and flip() puts the teams in the order asked for.
export function pair(list, w, of = x => x) { if (!w) return; const t = x => Math.abs(new Date(of(x).date) - new Date(w.date));
  return list.filter(x => { const a = of(x).away.id, h = of(x).home.id; return (a === w.away && h === w.home || a === w.home && h === w.away) && t(x) < 12 * 36e5; }).sort((a, b) => t(a) - t(b))[0]; }

export const flip = (g, w) => w && g.home.id === w.away && g.away.id === w.home ? { ...g, away: g.home, home: g.away } : g;

/* NHL: the league's own feed */
const NHL_AB = { LAK: 'LA', NJD: 'NJ', SJS: 'SJ', TBL: 'TB', UTA: 'UTAH' }, nhlAb = a => TEAMS.nhl[a] ? a : NHL_AB[a] || a;
const nhlTable = async () => (await alt('nhl/standings')).standings;
function nhlGame(e, rec = {}) {
  const a = nhlAb(e.awayTeam.abbrev), h = nhlAb(e.homeTeam.abbrev), p = e.periodDescriptor || {}, n = p.number || 0, off = /PPD|CNCL|SUSP/.test(e.gameScheduleState), post = /OFF|FINAL/.test(e.gameState), live = /LIVE|CRIT/.test(e.gameState), c = e.clock || {}, end = e.gameOutcome?.lastPeriodType || p.periodType;
  const per = p.periodType === 'SO' ? 'SO' : n > 3 ? (n > 4 ? n - 3 : '') + 'OT' : nth(n || 1), S = (t, o, ab) => side(team('nhl', ab), post || live ? t.score ?? 0 : null, post && t.score > o.score, { rec: rec[ab] || '' });
  return game({ id: String(e.id), lg: 'nhl', date: e.startTimeUTC, state: off ? 'pre' : post ? 'post' : live ? 'in' : 'pre', off, tbd: e.gameScheduleState === 'TBD', period: n, clock: live && !c.inIntermission ? c.secondsRemaining ?? null : null,
    detail: off ? (e.gameScheduleState === 'PPD' ? 'Postponed' : 'Canceled') : post ? 'Final' + (end === 'OT' || end === 'SO' ? '/' + end : '') : live ? (c.inIntermission ? 'End of ' + per : [c.timeRemaining, per].filter(Boolean).join(' - ')) : '',
    away: S(e.awayTeam, e.homeTeam, a), home: S(e.homeTeam, e.awayTeam, h), place: e.neutralSite || !TEAMS.nhl[h][6] ? e.venue?.default || '' : TEAMS.nhl[h][6], tv: [...new Set((e.tvBroadcasts || []).filter(b => b.countryCode === 'US').map(b => b.network))].slice(0, 3).join(', ') });
}
const known = (lg, e) => TEAMS[lg][e.awayTeam ? nhlAb(e.awayTeam.abbrev) : 0] && TEAMS[lg][nhlAb(e.homeTeam.abbrev)]; // skips all-star and world teams
const nhl = daily(async day => {
  const [d, t] = await Promise.all([alt('nhl/day/' + dash(day)), nhlTable().catch(() => [])]), rec = Object.fromEntries(t.map(r => [nhlAb(r.teamAbbrev.default), [r.wins, r.losses, r.otLosses].join('-')]));
  return d.games.filter(e => known('nhl', e)).map(e => { const g = nhlGame(e, rec), goals = e.goals || [], pers = Math.max(3, ...goals.map(x => x.period));
    if (g.state !== 'pre' && g.period) for (const [s, k] of [[g.away, 'awayTeam'], [g.home, 'homeTeam']]) s.line = Array.from({ length: Math.min(pers, Math.max(g.period, 1)) }, (_, i) => String(goals.filter(x => x.period === i + 1 && x.teamAbbrev === e[k].abbrev).length));
    return { g, x: { stats: e.awayTeam.sog != null ? [{ k: 'Shots on goal', a: String(e.awayTeam.sog), h: String(e.homeTeam.sog) }] : [], plays: goals.map(x => ({ t: `${x.name.default} (${x.goalsToDate ?? ''})`.replace(' ()', '') + (x.assists?.length ? ', assisted by ' + x.assists.map(a => a.name.default).join(' and ') : ''), c: `P${x.period} ${x.timeInPeriod}`, a: x.awayScore, h: x.homeScore, id: '' })) } }; });
}, {
  async team(id) { const ab = abOf('nhl', id), n = Object.keys(NHL_AB).find(k => NHL_AB[k] === ab) || ab, d = etDay(Date.now()), y = +d.slice(0, 4) - (+d.slice(5, 7) < 8 ? 1 : 0);
    const [s, t] = await Promise.all([alt(`nhl/team/${n}/${y}${y + 1}`), nhlTable().catch(() => [])]), r = t.find(r => nhlAb(r.teamAbbrev.default) === ab);
    return { ...team('nhl', ab), lg: 'nhl', rec: r ? [r.wins, r.losses, r.otLosses].join('-') : '', stand: r ? `${nth(r.divisionSequence)} in ${TEAMS.nhl[ab][5]}` : '', next: null, games: s.games.filter(e => e.gameType > 1 && known('nhl', e)).map(e => nhlGame(e)) }; },
  async standings(view) { const by = {}; for (const r of await nhlTable()) { const ab = nhlAb(r.teamAbbrev.default), t = TEAMS.nhl[ab]; if (t) (by[t[view === 'div' ? 5 : 4]] ??= []).push({ ...team('nhl', ab), name: t[2], st: { gamesplayed: r.gamesPlayed, wins: r.wins, losses: r.losses, otlosses: r.otLosses, points: r.points } }); } return groups(by); },
});

/* MLB: the league's own feed */
const mlbAb = t => Object.keys(TEAMS.mlb).find(a => TEAMS.mlb[a][1] === t.name || TEAMS.mlb[a][2] === t.name) || (t.name === 'D-backs' ? 'ARI' : undefined);
function mlbGame(e) {
  const a = mlbAb(e.teams.away.team), h = mlbAb(e.teams.home.team); if (!a || !h) return null;
  const s = e.status, l = e.linescore || {}, off = /postponed|cancell?ed/i.test(s.detailedState), post = s.abstractGameState === 'Final' && !off, live = s.abstractGameState === 'Live' && !/warmup/i.test(s.detailedState), n = l.currentInning || 0, extra = post && n && n !== 9 ? '/' + n : '';
  const S = (t, ab) => side(team('mlb', ab), post || live ? t.score ?? 0 : null, post && t.isWinner, { rec: t.leagueRecord ? `${t.leagueRecord.wins}-${t.leagueRecord.losses}` : '' });
  const g = game({ id: String(e.gamePk), lg: 'mlb', date: e.gameDate, state: post ? 'post' : live ? 'in' : 'pre', off, tbd: !!s.startTimeTBD, period: n, detail: off ? s.detailedState : post ? 'Final' + extra : live ? `${l.inningState || ''} ${n ? nth(n) : ''}`.trim() : '',
    away: S(e.teams.away, a), home: S(e.teams.home, h), place: e.venue?.id === e.teams.home.team.venue?.id && TEAMS.mlb[h][6] || [e.venue?.name, e.venue?.location?.city].filter(Boolean).join(', ') });
  if (g.state !== 'pre') for (const k of ['away', 'home']) g[k].line = (l.innings || []).map(i => i[k].runs == null ? '' : String(i[k].runs));
  return g;
}
const mlb = daily(async day => ((await alt('mlb/day/' + dash(day))).dates[0]?.games || []).map(e => ({ g: mlbGame(e), x: { stats: e.linescore?.teams?.away?.hits == null ? [] : [['Hits', 'hits'], ['Errors', 'errors'], ['Left on base', 'leftOnBase']].map(([k, n]) => ({ k, a: String(e.linescore.teams.away[n] ?? 0), h: String(e.linescore.teams.home[n] ?? 0) })) } })).filter(r => r.g), {
  async team(id) { const ab = abOf('mlb', id), y = etDay(Date.now()).slice(0, 4), t = (await mlbTable(y)).find(r => mlbAb(r.team) === ab), s = await alt(`mlb/team/${t.team.id}/${y}`);
    return { ...team('mlb', ab), lg: 'mlb', rec: `${t.wins}-${t.losses}`, stand: `${nth(+t.divisionRank)} in ${TEAMS.mlb[ab][5]}`, next: null, games: s.dates.flatMap(d => d.games).map(mlbGame).filter(Boolean) }; },
  async standings(view) { const by = {}; for (const r of await mlbTable(etDay(Date.now()).slice(0, 4))) { const ab = mlbAb(r.team), t = TEAMS.mlb[ab]; if (t) (by[t[view === 'div' ? 5 : 4]] ??= []).push({ ...team('mlb', ab), name: t[2], st: { wins: r.wins, losses: r.losses, winpercent: r.winningPercentage, gamesbehind: (view === 'div' ? r.gamesBack : r.leagueGamesBack).replace(/\.0$/, ''), streak: r.streak?.streakCode || '-' } }); } return groups(by); },
});
const mlbTable = async y => (await alt('mlb/standings/' + y)).records.flatMap(r => r.teamRecords);

/* College: the NCAA's scoreboard, through a free public service */
let schools; const colleges = async () => (schools ??= (await import('./colleges.js')).COLLEGES);
function ncaaGame(lg, e, C) {
  const S = t => { const c = C[t.names.seo] || ['', t.names.char6, t.names.short, t.names.short, ''], r = parseInt(t.rank); return side({ id: c[0], ab: c[1], short: c[2], name: c[3], color: c[4], logo: c[0] ? `https://a.espncdn.com/i/teamlogos/ncaa/500/${c[0]}.png` : '' }, e.gameState === 'pre' ? null : t.score || 0, t.winner, { rank: r > 0 && r < 26 ? r : 0 }); };
  const live = e.gameState === 'live', post = e.gameState === 'final', off = /postponed|cancell?ed/i.test(e.gameState + e.finalMessage + e.currentPeriod), per = String(e.currentPeriod || ''), m = String(e.contestClock || '').match(/^(\d+):(\d\d)/), ot = /ot/i.test(per), reg = lg === 'ncaam' ? 2 : 4, half = /^half/i.test(per);
  const n = half ? reg / 2 : ot ? reg + (parseInt(per) || 1) : parseInt(per.replace(/\D*/, '')) || 0;
  return game({ id: e.gameID, lg, date: new Date(e.startTimeEpoch * 1000).toISOString(), state: post ? 'post' : live ? 'in' : 'pre', off: off && !post, tbd: /tb[ad]/i.test(e.startTime), period: n, clock: live && m && !half ? m[1] * 60 + +m[2] : null,
    detail: off && !post ? 'Postponed' : post ? (e.finalMessage || 'Final').replace(/^FINAL/i, 'Final').replace(/\s*\((.*)\)/, '/$1') : live ? (half ? 'Halftime' : /^end/i.test(per) || (m && !+m[1] && !+m[2]) ? 'End of ' + nth(n) : [m?.[0], per.toLowerCase().replace('ot', 'OT')].filter(Boolean).join(' - ')) : '',
    away: S(e.away), home: S(e.home), tv: e.network || '' });
}
const ncaa = (lg, path) => daily(async day => { const [d, C] = await Promise.all([alt(path(day)), colleges()]); return d.games.map(x => x.game).filter(e => day[0] === 'w' || e.startDate === `${day.slice(4, 6)}/${day.slice(6)}/${day.slice(0, 4)}`).map(e => ({ g: ncaaGame(lg, e, C), x: {} })); });
// College football is filed by week. Week 2 starts the day after Labor Day, then weeks start on Mondays.
function cfbWeek(day) {
  if (day[0] === 'w') { const [, t, n] = day.match(/^w(\d)-(\d+)/), d = etDay(Date.now()); return [+d.slice(0, 4) - (+d.slice(5, 7) < 3 ? 1 : 0), t === '3' ? 'P' : n.padStart(2, '0')]; }
  const y = +day.slice(0, 4) - (+day.slice(4, 6) < 3 ? 1 : 0), first = new Date(Date.UTC(y, 8, 1)), labor = Date.UTC(y, 8, 1 + (8 - first.getUTCDay()) % 7), n = Math.round((new Date(dash(day) + 'T00:00Z') - labor) / 864e5), w = n < 1 ? 1 : Math.floor(n / 7) + 2;
  return [y, w > 15 ? 'P' : String(w).padStart(2, '0')];
}
export const BACKUPS = { nfl, nba: hoops('nba'), wnba: hoops('wnba'), nhl, mlb,
  ncaam: ncaa('ncaam', d => 'basketball-men/' + dash(d)), ncaaw: ncaa('ncaaw', d => 'basketball-women/' + dash(d)), ncaaf: ncaa('ncaaf', d => 'football/' + cfbWeek(d).join('/')) };
