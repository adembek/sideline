// All sports data goes through this file. To change provider, rewrite only this file.
// Browsers can't load the feed directly, so the app asks its own server (worker.js). Node scripts go direct.
// Two addresses serve the same data; the second is used only when the first is down.
export const FEEDS = ['https://site.api.espn.com', 'https://site.web.api.espn.com'];
const PAGE = typeof document !== 'undefined';
import { BACKUPS, pair, flip } from './backup.js';
export const LEAGUES = {
  nba:   { n: 'NBA', p: 'basketball/nba', s: 'bk' },
  nfl:   { n: 'NFL', p: 'football/nfl', s: 'fb' },
  nhl:   { n: 'NHL', p: 'hockey/nhl', s: 'hk' },
  ncaaf: { n: 'NCAAF', p: 'football/college-football', s: 'fb', q: '&groups=80&limit=200', college: 1 },
  ncaam: { n: 'NCAAM', p: 'basketball/mens-college-basketball', s: 'bk', q: '&groups=50&limit=400', college: 1 },
  mlb:   { n: 'MLB', p: 'baseball/mlb', s: 'bb' },
  intl:  { n: 'Soccer', p: 'soccer/all', s: 'sc', nostand: 1 },
  epl:   { n: 'Premier League', p: 'soccer/eng.1', s: 'sc' },
  mls:   { n: 'MLS', p: 'soccer/usa.1', s: 'sc' },
  wnba:  { n: 'WNBA', p: 'basketball/wnba', s: 'bk' },
  ncaaw: { n: 'NCAAW', p: 'basketball/womens-college-basketball', s: 'bk', q: '&groups=50&limit=400', college: 1 },
};
// Sports that only appear in News
export const NEWS_ONLY = {
  golf: { n: 'Golf', p: 'golf/pga' }, f1: { n: 'F1', p: 'racing/f1' },
  tennis: { n: 'Tennis', p: 'tennis/atp' }, ufc: { n: 'UFC', p: 'mma/ufc' },
};

export async function feed(path, opt = {}) {
  let r; for (const f of FEEDS) {
    try { r = await fetch(f + path, { headers: { accept: 'application/json', 'user-agent': 'DemSports personal scores app' }, signal: AbortSignal.timeout(6000), ...opt }); if (r.status < 500) return r; } catch {}
  }
  if (r) return r; throw new Error('The sports feed did not answer');
}
async function get(path) {
  const r = PAGE ? await fetch('/espn' + path, { signal: AbortSignal.timeout(14000) }) : await feed(path);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'This copy of DemSports has no score server. Use your Cloudflare link.');
  return r.json();
}
const site = lg => '/apis/site/v2/sports/' + (LEAGUES[lg] || NEWS_ONLY[lg]).p;
const val = s => s == null ? '' : typeof s === 'object' ? String(s.displayValue ?? s.value ?? '') : String(s);

// Some teams list white as their main colour; use the second one then
const hue = t => /^(f[0-9a-f]){3}$/i.test(t.color || '') ? t.alternateColor || t.color : t.color || '';
function side(c) {
  const t = c.team || {};
  const rank = c.curatedRank?.current ?? c.rank;
  const rec = c.records || c.record;
  return {
    id: String(t.id || c.id || ''), ab: t.abbreviation || t.shortDisplayName || '', name: t.displayName || t.name || 'TBD',
    short: t.shortDisplayName || t.name || t.displayName || 'TBD', color: hue(t),
    logo: (t.logo || t.logos?.[0]?.href || '').replace('/500/scoreboard/', '/500/'), score: val(c.score), win: !!c.winner,
    rank: rank > 0 && rank <= 25 ? rank : 0,
    rec: Array.isArray(rec) ? (rec.find(r => /total|overall/i.test(r.type || r.name || '')) || rec[0])?.summary || rec[0]?.displayValue || '' : '',
    line: (c.linescores || []).map(val),
  };
}
// What a team has clinched, in plain words. The feed's letters mean different things in each league, so its wording is used instead.
export const clinched = d => !d ? '' : /eliminat/i.test(d) ? 'Eliminated' : 'Clinched ' + (
  /presidents/i.test(d) ? "Presidents' Trophy" : /commissioner/i.test(d) ? 'playoffs, won Cup' : /best (overall |league |regular)/i.test(d) ? 'best record' : /home.?field|no\. ?1|top seed/i.test(d) ? 'No. 1 seed' : /\bbye\b/i.test(d) ? 'first-round bye'
  : /won play-in/i.test(d) ? 'playoffs' : /play-in/i.test(d) ? 'play-in spot' : /conference/i.test(d) ? 'conference' : /division/i.test(d) ? 'division' : /wild.?card/i.test(d) ? 'wild card' : /playoff|postseason/i.test(d) ? 'playoffs' : d.replace(/^clinched /i, '').replace(/ \(.*/, ''));
const placeOf = v => [v?.fullName, v?.address?.city].filter(Boolean).join(', ');
// The feed leaves out many teams' own channels. These fill the gap, from the league's and the stations' 2026-27 listings.
const LOCAL = {
  nba: { ATL: ['WANF', 'Peachtree SN'], BOS: ['NBC Sports Boston'], CHA: ['DAZN CHA'], CHI: ['CHSN'], CLE: ['DAZN CLE'], DEN: ['Altitude Sports'], DET: ['WMYD', 'DAZN DET'], GS: ['NBC Sports BA'],
    HOU: ['Space City Home Network'], IND: ['DAZN IND'], MEM: ['DAZN MEM'], MIA: ['WPLG Local 10'], MIN: ['DAZN MIN'], NY: ['MSG', 'DAZN (MSG)'], ORL: ['MagicTV 27'], PHI: ['NBC Sports Phil'],
    SAC: ['NBC Sports CA'], SA: ['DAZN SAS'], TOR: ['TSN or Sportsnet'], WSH: ['MNMT'] },
  nhl: { BOS: ['NESN'], PIT: ['SN-PIT'], WSH: ['MNMT'] },
};
// Every channel, by who shows it: { all, home, away, pass }
export function channels(list, lg, date, home, away) {
  const ch = { all: [], home: [], away: [], pass: [] };
  for (const b of list || []) {
    if (/radio/i.test(b.type?.shortName || '')) continue;
    const m = String(b.market?.type || b.market || '').toLowerCase();
    for (const n of b.names || [b.media?.shortName]) { if (!n || n === 'ERADM') continue;
      const k = /league pass/i.test(n) ? 'pass' : m === 'home' || m === 'away' ? m : 'all'; if (!ch[k].includes(n)) ch[k].push(n); }
  }
  // Regular season only, and only when no national channel could be keeping the local one off the air
  const d = String(date).slice(0, 10);
  if (d >= '2026-10-20' && d <= '2027-04-13' && ch.all.every(n => n === 'NBA TV' || (lg === 'nhl' && n === 'ESPN+'))) for (const [k, t] of [['home', home], ['away', away]]) if (!ch[k].length) ch[k] = LOCAL[lg]?.[t.ab] || [];
  return ch;
}
function event(e, lg) {
  const c = e.competitions?.[0]; if (!c || !(c.competitors?.length === 2)) return null;
  const st = c.status || e.status || {}, ty = st.type || {};
  const home = c.competitors.find(x => x.homeAway === 'home') || c.competitors[0];
  const away = c.competitors.find(x => x !== home);
  const A = side(away), H = side(home), ch = channels(c.broadcasts, lg, e.date || c.date, H, A);
  return {
    id: String(e.id), lg, date: e.date || c.date, state: ty.state || 'pre', detail: ty.shortDetail || ty.detail || '', tbd: c.timeValid === false,
    off: /postponed|canceled|cancelled/i.test(ty.name || ''), period: st.period || 0, clock: st.clock ?? null,
    // Away team first, home team second, everywhere in the app: Knicks v Celtics is in Boston
    away: A, home: H, place: placeOf(c.venue), ch, tv: [...new Set([...ch.all, ...ch.home, ...ch.away, ...ch.pass])].join(', '),
    note: c.notes?.[0]?.headline || '', sit: c.situation?.downDistanceText || c.situation?.lastPlay?.text || '',
  };
}
function article(a, lg) {
  const cats = a.categories || [], url = a.links?.web?.href || a.links?.mobile?.href || '';
  return {
    id: String(a.id || a.dataSourceIdentifier || url || a.headline), lg, type: a.type || '', head: a.headline || '', desc: (a.description || '').replace(/^\s*[—–-]+\s*/, ''), by: a.byline || '',
    at: a.published || a.lastModified || '', img: a.images?.find(i => i.url)?.url || '', url: /^https:\/\//.test(url) ? url : '',
    teams: cats.filter(c => c.type === 'team' && c.teamId).map(c => String(c.teamId)),
  };
}
const hurt = l => (l || []).map(injury).filter(i => i.name && !/^(active|probable)$/i.test(i.status));
const injury = i => ({
  name: i.athlete?.displayName || '', pos: i.athlete?.position?.abbreviation || '',
  status: i.status || i.type?.description || '', what: [i.details?.side !== 'Not Specified' && i.details?.side, i.details?.type].filter(Boolean).join(' '),
  back: i.details?.returnDate || '', at: i.date || '',
});

// Days are written 20261225. The feed's day is a US Eastern one.
const ymdET = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '');
const shift = (d, n) => new Date(Date.UTC(+d.slice(0, 4), d.slice(4, 6) - 1, +d.slice(6) + n)).toISOString().slice(0, 10).replace(/-/g, '');
const flatDay = s => s.slice(0, 10).replace(/-/g, '');

// Everything the gamecast draws
function castOf(d, g, lg) {
  if (g.state === 'pre' || g.off) return null;
  const s = LEAGUES[lg].s, wp = (d.winprobability || []).map(w => w.homeWinPercentage).filter(w => w != null), step = Math.max(1, wp.length / 120);
  const one = p => ({ t: p.text || p.type?.text || '', c: p.clock?.displayValue || '', per: p.period?.displayValue || (p.period?.number ? (s === 'fb' ? 'Q' : 'Period ') + p.period.number : ''), a: p.awayScore, h: p.homeScore, score: !!p.scoringPlay });
  const out = { s, win: wp.length ? [...Array.from({ length: Math.ceil(wp.length / step) }, (_, i) => wp[Math.floor(i * step)]), wp.at(-1)] : [], plays: [], shots: [], drives: [], arc: lg === 'nba' ? 23.75 : 22.15 };
  const all = d.plays || [];
  if (s === 'sc') out.plays = (d.commentary?.length ? d.commentary : d.keyEvents || []).map(c => ({ t: c.text || '', c: c.time?.displayValue || c.clock?.displayValue || '', per: '' })).filter(p => p.t);
  else if (s === 'bb') { out.plays = all.filter(p => p.type?.text === 'Play Result' && p.text).map(p => ({ ...one(p), c: (p.period?.type || '').slice(0, 3) + ' ' + (p.period?.number || ''), per: [p.period?.type, p.period?.displayValue].filter(Boolean).join(' of the ') }));
    const l = all.at(-1), n = l?.resultCount; if (n && l.outs != null) out.count = { balls: n.balls, strikes: n.strikes, outs: l.outs }; }
  else if (s === 'fb') {
    const dr = [...new Map([...(d.drives?.previous || []), ...(d.drives?.current ? [d.drives.current] : [])].map(x => [x.id, x])).values()].filter(x => x.plays?.length);
    out.drives = dr.map(x => { const team = String(x.team?.id || ''), l = [...x.plays].reverse().find(p => p.end?.yardLine != null && String(p.end.team?.id || team) === team && !/timeout|end (of )?/i.test(p.type?.text || '')), n = l?.end;
      return { id: String(x.id), team, result: x.displayResult || x.result || '', desc: x.description || '', from: x.start?.yardLine ?? null,
        to: /^(TD|Touchdown)$/i.test(x.result || '') ? (team === g.home.id ? 100 : 0) : x.displayResult && x.end?.yardLine != null ? x.end.yardLine : n?.yardLine ?? x.end?.yardLine ?? x.start?.yardLine ?? null,
        now: n ? { down: n.down, dist: n.distance, at: n.yardLine, text: n.down > 0 ? n.downDistanceText || '' : '' } : null, plays: x.plays.map(one) }; });
  } else {
    // Hockey plays come with time elapsed; show time left, like TV
    const left = p => { const m = s === 'hk' && (p.clock?.displayValue || '').match(/^(\d+):(\d\d)$/); if (!m) return p.clock?.displayValue || '';
      const t = Math.max(0, (p.period?.number > 3 && d.header?.season?.type !== 3 ? 300 : 1200) - m[1] * 60 - +m[2]); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
    out.plays = all.filter(p => p.text).map(p => ({ ...one(p), c: left(p) }));
    const spot = p => Math.abs(p.coordinate?.x) < 200 && Math.abs(p.coordinate?.y) < 200;
    if (s === 'bk') out.shots = all.filter(p => p.shootingPlay && spot(p) && !/free throw/i.test(p.text + p.type?.text)).map(p => ({ x: p.coordinate.x, y: Math.max(-4, Math.min(85, p.coordinate.y)), team: String(p.team?.id), in: !!p.scoringPlay }));
    else { // teams swap ends each period, so turn the rink until the away team always shoots left, under its score
      const by = {}; for (const p of all) if (/^(shot|goal)/i.test(p.type?.text || '') && spot(p)) (by[p.period?.number] ??= []).push({ x: p.coordinate.x, y: p.coordinate.y, team: String(p.team?.id), in: !!p.scoringPlay });
      out.shots = Object.values(by).flatMap(l => { const f = l.reduce((n, p) => n + (p.team === g.home.id ? p.x : -p.x), 0) < 0 ? -1 : 1; return l.map(p => ({ ...p, x: p.x * f, y: p.y * f })); });
    }
  }
  return out;
}

export const raw = {
  // Weeks of a football season: [{ k: '2-17', n: 'Week 17', from, to }]
  async weeks(lg) {
    const d = await get(`${site(lg)}/scoreboard?limit=1`);
    return (d.leagues?.[0]?.calendar || []).filter(s => s.entries && s.value !== '4').flatMap(s => s.entries.map(e => ({ k: s.value + '-' + e.value, n: e.label, from: flatDay(e.startDate), to: flatDay(new Date(new Date(e.endDate) - 9 * 36e5).toISOString()) })));
  },
  async weekDays(lg, k) { return [...new Set((await api('board', lg, 'w' + k)).map(g => ymdET(g.date)))].sort(); },
  // Days with games around a given day, so the app never offers an empty one
  async days(lg, day) {
    if (lg === 'intl') { // no published calendar, so look outward
      const has = async d => (await api('board', lg, d)).length > 0, look = async s => { for (let i = 1; i < 8; i++) if (await has(shift(day, s * i))) return shift(day, s * i); };
      const [a, b, c] = await Promise.all([look(-1), has(day).then(y => y && day), look(1)]); return [a, b, c].filter(Boolean);
    }
    if (LEAGUES[lg].s === 'fb') {
      const w = await api('weeks', lg), out = new Set(), add = async x => (await api('weekDays', lg, x.k)).forEach(d => out.add(d)), any = f => [...out].some(f);
      await Promise.all(w.filter(x => x.from <= day && day <= x.to).map(add));
      for (const x of w.filter(x => x.to < day).slice(-3).reverse()) { if (any(d => d < day)) break; await add(x); }
      for (const x of w.filter(x => x.from > day).slice(0, 3)) { if (any(d => d > day)) break; await add(x); }
      return [...out].sort();
    }
    const season = async d => { const l = (await get(`${site(lg)}/scoreboard?limit=1&dates=${d}${(LEAGUES[lg].q || '').replace(/&limit=\d+/, '')}`)).leagues?.[0] || {}, list = (l.calendar || []).filter(x => typeof x === 'string').map(flatDay);
      if (!list.length || l.calendarIsWhitelist !== false) return list;
      const off = new Set(list), out = []; for (let x = flatDay(l.calendarStartDate); x < flatDay(l.calendarEndDate); x = shift(x, 1)) if (!off.has(x)) out.push(x); return out; }; // baseball lists its days off instead
    const now = await season(day), old = now.some(d => d < day) ? [] : await season(shift(day, -120));
    return [...new Set([...old, ...now])].sort();
  },
  async board(lg, day) {
    const wk = day.match(/^w(\d+)-(\d+)$/), d = await get(`${site(lg)}/scoreboard?${wk ? `week=${wk[2]}&seasontype=${wk[1]}` : 'dates=' + day}${LEAGUES[lg].q || ''}`);
    return (d.events || []).map(e => event(e, lg)).filter(Boolean);
  },
  async news(lg) {
    const d = await get(`${site(lg)}/news?limit=40`);
    return (d.articles || []).filter(a => a.headline).map(a => article(a, lg));
  },
  async teams(lg) {
    const d = await get(`${site(lg)}/teams?limit=1000`);
    return (d.sports?.[0]?.leagues?.[0]?.teams || []).map(({ team: t }) =>
      ({ id: String(t.id), lg, name: t.displayName, ab: t.abbreviation, color: hue(t), logo: t.logos?.[0]?.href || '' }));
  },
  async injuries(lg) {
    const d = await get(`${site(lg)}/injuries`), out = {};
    for (const t of d.injuries || []) out[t.id] = hurt(t.injuries);
    return out;
  },
  async team(lg, id) {
    const [d, s] = await Promise.all([get(`${site(lg)}/teams/${id}`), get(`${site(lg)}/teams/${id}/schedule`).catch(() => ({}))]);
    const t = d.team;
    return {
      id: String(t.id), lg, name: t.displayName, ab: t.abbreviation, color: hue(t), logo: t.logos?.[0]?.href || '',
      rec: t.record?.items?.[0]?.summary || '', stand: t.standingSummary || '',
      next: (t.nextEvent || []).map(e => event(e, lg)).filter(Boolean)[0] || null,
      games: (s.events || []).map(e => event(e, lg)).filter(Boolean),
    };
  },
  async standings(lg, view) {
    if (view === 'top25') {
      const d = await get(`${site(lg)}/rankings`), r = d.rankings?.[0];
      return { title: r?.name || 'Top 25', groups: [{ name: r?.name || 'Top 25', rows: (r?.ranks || []).map(x => ({
        id: String(x.team.id), ab: x.team.abbreviation, name: [x.team.location, x.team.name].filter(Boolean).join(' ') || x.team.nickname,
        color: x.team.color || '', logo: x.team.logo || x.team.logos?.[0]?.href || '', rank: x.current, st: { REC: x.recordSummary || '', PTS: String(Math.round(x.points || 0)) } })) }] };
    }
    const d = await get(`/apis/v2/sports/${LEAGUES[lg].p}/standings?level=${view === 'div' ? 3 : 2}`), groups = [];
    (function walk(n, up) {
      if (n.standings?.entries?.length) groups.push({ name: n.name || up, rows: n.standings.entries.map(e => {
        const st = {}; for (const s of e.stats || []) st[s.type || s.name] = s.displayValue ?? s.summary ?? '';
        return { id: String(e.team.id), ab: e.team.abbreviation || '', name: e.team.shortDisplayName || e.team.displayName, color: e.team.color || '',
          logo: e.team.logos?.[0]?.href || '', mark: clinched(e.stats?.find(s => s.name === 'clincher')?.description), st };
      }) });
      for (const c of n.children || []) walk(c, n.name);
    })(d, '');
    return { groups };
  },
  async game(lg, id) {
    const d = await get(`${site(lg)}/summary?event=${id}`);
    const g = event({ id, ...d.header, date: d.header?.competitions?.[0]?.date }, lg);
    if (!g) throw new Error('This game has no details yet');
    g.place ||= placeOf(d.gameInfo?.venue);
    let inj = {}, known = false;
    for (const t of d.injuries || []) { known = true; inj[t.team?.id] = hurt(t.injuries); }
    // The game feed stops at five players a team, so current games use the full league report
    if (['nba', 'nfl', 'nhl', 'mlb', 'wnba'].includes(lg) && Date.now() - new Date(g.date) < 2 * 864e5) {
      try { const all = await api('injuries', lg); known = true; for (const s of [g.away, g.home]) inj[s.id] = all[s.id] || []; } catch {}
    }
    const o = (d.pickcenter || [])[0] || (d.odds || [])[0];
    const line = x => x == null ? '' : x > 0 ? '+' + x : String(x);
    const odds = o && (o.details || o.overUnder != null) ? {
      by: o.provider?.name || '', spread: o.details || '', total: o.overUnder ?? '',
      away: line(o.awayTeamOdds?.moneyLine), home: line(o.homeTeamOdds?.moneyLine), draw: line(o.drawOdds?.moneyLine),
    } : null;
    const bt = d.boxscore?.teams || [], find = s => bt.find(t => String(t.team?.id) === s.id)?.statistics || [];
    const flat = l => l.flatMap(s => s.stats ? s.stats : [s]);
    const hs = flat(find(g.home));
    const stats = flat(find(g.away)).map(a => ({ k: a.label || a.displayName || a.name, a: a.displayValue, h: hs.find(h => h.name === a.name)?.displayValue }))
      .filter(x => x.a != null && x.h != null).slice(0, 24);
    const box = (d.boxscore?.players || []).map(t => ({ id: String(t.team?.id), groups: (t.statistics || []).filter(s => s.athletes?.length).map(s => ({
      name: s.text || s.name || s.type || '', labels: s.labels || s.names || [],
      rows: s.athletes.filter(a => a.stats?.length && !a.didNotPlay).map(a => ({ n: a.athlete?.shortName || a.athlete?.displayName, st: a.stats, s: !!a.starter })) })).filter(s => s.rows.length) }));
    const leaders = [];
    for (const t of d.leaders || []) for (const c of t.leaders || []) { const l = c.leaders?.[0];
      if (l) leaders.push({ id: String(t.team?.id), k: c.displayName || c.name, n: l.athlete?.shortName || l.athlete?.displayName || '', v: l.displayValue || '' }); }
    const src = d.scoringPlays?.length ? d.scoringPlays : lg === 'mlb' || LEAGUES[lg].s === 'hk' ? (d.plays || []).filter(p => p.scoringPlay)
      : [];
    return {
      g, cast: castOf(d, g, lg), known, inj, odds, stats, box, leaders,
      plays: src.map(p => ({ t: p.text || p.type?.text || '', c: [p.period?.displayValue || (p.period?.number ? 'P' + p.period.number : ''), p.clock?.displayValue].filter(Boolean).join(' '),
        a: p.awayScore, h: p.homeScore, id: String(p.team?.id || '') })).filter(p => p.t),
      news: (d.news?.articles || []).map(a => article(a, lg)).filter(a => a.head).slice(0, 6),
    };
  },
};

// Short cache so tabs feel instant. If a saved snapshot.json sits beside the app and the network
// is blocked (the preview), use it and say so.
export const mode = { saved: null, old: 0, backup: new Set() }; // old: when the phone's own saved copy is on screen, the time it was saved
const cache = new Map(), TTL = { board: 15e3, game: 8e3, weeks: 36e5, weekDays: 36e5, days: 36e5, news: 120e3, standings: 300e3, team: 120e3, teams: 864e5, injuries: 300e3 };
let snap;
// The phone keeps the last good answer to everything it loads, for when the feed or the connection is down
const SHELF = 'demsports-data', shelf = PAGE && 'caches' in globalThis ? caches.open(SHELF).catch(() => null) : null, put = new Map();
async function store(key, v) {
  note(key, v);
  if (!shelf || Date.now() - (put.get(key) || 0) < 3e4) return; put.set(key, Date.now());
  try { const c = await shelf; await c?.put('/saved/' + key, new Response(JSON.stringify(v), { headers: { 'x-at': String(Date.now()) } })); } catch {}
}
// Who plays in each game the app has seen, so a backup can find it under its own number
let games; const book = () => games ??= recall('games').then(r => r?.v || {});
async function note(key, v) {
  if (!shelf || !/^(board|team):/.test(key)) return; const b = await book(), n = Object.keys(b).length;
  for (const g of key[0] === 'b' ? v : v.games) b[g.lg + g.id] = [g.date, g.away.id, g.home.id];
  const k = Object.keys(b); if (k.length === n) return; for (const x of k.slice(0, Math.max(0, k.length - 4000))) delete b[x]; store('games', b);
}
async function recall(key) { try { const r = await (await shelf)?.match('/saved/' + key); return r && { at: +r.headers.get('x-at'), v: await r.json() }; } catch {} }
shelf?.then(async c => { const k = await c.keys(); for (const x of k.slice(0, Math.max(0, k.length - 200))) await c.delete(x); }).catch(() => {});
export async function api(kind, ...args) {
  const key = [kind, ...args].join(':');
  if (mode.saved) return pick(key);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL[kind]) { if (hit.old) mode.old = Math.min(mode.old || Infinity, hit.old); if (hit.backup) mode.backup.add(args[0]); return hit.p; }
  const p = raw[kind](...args).then(v => { store(key, v); return v; }).catch(async err => {
    const mem = await recall(key), e = cache.get(key);
    const alt = await fromBackup(kind, args, mem);
    if (alt) { if (e?.p === p) { e.backup = true; e.at = Math.min(e.at, Date.now() - TTL[kind] + 1e4); } mode.backup.add(args[0]); return alt; }
    if (mem) { if (e?.p === p) { e.old = mem.at; e.at = Math.min(e.at, Date.now() - TTL[kind] + 1e4); } mode.old = Math.min(mode.old || Infinity, mem.at); return mem.v; } // tries again in 10 seconds
    cache.delete(key);
    snap ??= fetch('./snapshot.json').then(r => r.ok ? r.json() : null).catch(() => null);
    const s = await snap; if (!s) throw err;
    mode.saved = s; return pick(key);
  });
  cache.set(key, { at: Date.now(), p });
  return p;
}
// Another source for the same thing, if there is one and it beats what the phone saved
async function fromBackup(kind, [lg, ...rest], mem) {
  const get = BACKUPS[lg]?.[kind]; if (!get) return;
  if (mem && (kind === 'game' && mem.v.g.state === 'post' || /standings|weeks/.test(kind) && Date.now() - mem.at < 12 * 36e5)) return;
  try {
    const h = kind === 'game' && (await book())[lg + rest[0]], v = await get(...rest, ...(h ? [{ date: h[0], away: h[1], home: h[2] }] : []));
    if (kind === 'game') v.g = { ...v.g, id: rest[0] };
    if (kind === 'game') { const i = await recall('injuries:' + lg); if (i) { v.known = true; v.inj = { [v.g.away.id]: i.v[v.g.away.id] || [], [v.g.home.id]: i.v[v.g.home.id] || [] }; } }
    // Keep the saved game's extra details, such as the TV channel, and take the backup's result
    const both = (g, l) => { const m = l.find(x => x.id === g.id) || pair(l, { date: g.date, away: g.away.id, home: g.home.id }); if (!m) return g;
      if (m.state === 'post' && g.state !== 'post') return m; // a slow backup never undoes a final we already have
      g = flip(g, { away: m.away.id, home: m.home.id }); const s = k => ({ ...m[k], score: g[k].score, win: g[k].win, line: g[k].line });
      return { ...m, date: g.date, tbd: g.tbd, state: g.state, off: g.off || (g.state === 'pre' && m.off), detail: g.detail || (g.state === 'pre' ? m.detail : ''), period: g.period, clock: g.clock, sit: '', away: s('away'), home: s('home') }; };
    if (kind === 'board' && mem) return v.map(g => both(g, mem.v));
    if (kind === 'team' && mem) v.games = v.games.map(g => both(g, mem.v.games));
    return v;
  } catch {}
}
function pick(key) {
  if (key in mode.saved.data) return mode.saved.data[key];
  throw new Error('Not saved in this preview. The live app loads it.');
}
