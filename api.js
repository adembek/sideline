// All sports data goes through this file. To change provider, rewrite only this file.
// Browsers can't load the feed directly, so the app asks its own server (worker.js). Node scripts go direct.
const HOST = typeof document === 'undefined' ? 'https://site.api.espn.com' : '/espn';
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

async function get(path) {
  const r = await fetch(HOST + path, { signal: AbortSignal.timeout(12000), ...(HOST[0] === '/' ? {} : { headers: { 'user-agent': 'DemSports personal scores app' } }) });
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
const placeOf = (v, neutral) => [v?.fullName, v?.address?.city].filter(Boolean).join(', ') + (v?.fullName && neutral ? ' (neutral site)' : '');
function event(e, lg) {
  const c = e.competitions?.[0]; if (!c || !(c.competitors?.length === 2)) return null;
  const st = c.status || e.status || {}, ty = st.type || {};
  const home = c.competitors.find(x => x.homeAway === 'home') || c.competitors[0];
  const away = c.competitors.find(x => x !== home);
  const tv = [...new Set((c.broadcasts || []).flatMap(b => b.names || [b.media?.shortName]).filter(Boolean))];
  return {
    id: String(e.id), lg, date: e.date || c.date, state: ty.state || 'pre', detail: ty.shortDetail || ty.detail || '', tbd: c.timeValid === false,
    off: /postponed|canceled|cancelled/i.test(ty.name || ''), period: st.period || 0, clock: st.clock ?? null,
    // Away team first, home team second, everywhere in the app: Knicks v Celtics is in Boston
    away: side(away), home: side(home), place: placeOf(c.venue, c.neutralSite), tv: tv.slice(0, 3).join(', '),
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

export const raw = {
  async board(lg, day) {
    const d = await get(`${site(lg)}/scoreboard?${day === 'week' ? '' : 'dates=' + day}${LEAGUES[lg].q || ''}`);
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
          logo: e.team.logos?.[0]?.href || '', st };
      }) });
      for (const c of n.children || []) walk(c, n.name);
    })(d, '');
    return { groups };
  },
  async game(lg, id) {
    const d = await get(`${site(lg)}/summary?event=${id}`);
    const g = event({ id, ...d.header, date: d.header?.competitions?.[0]?.date }, lg);
    if (!g) throw new Error('This game has no details yet');
    g.place ||= placeOf(d.gameInfo?.venue, d.header?.competitions?.[0]?.neutralSite);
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
      : LEAGUES[lg].s === 'sc' ? (d.keyEvents || []).filter(p => p.scoringPlay) : (d.plays || []).slice(-15).reverse();
    return {
      g, known, inj, odds, stats, box, leaders,
      playsTitle: LEAGUES[lg].s === 'bk' ? 'Latest plays' : 'Scoring plays',
      plays: src.map(p => ({ t: p.text || p.type?.text || '', c: [p.period?.displayValue || (p.period?.number ? 'P' + p.period.number : ''), p.clock?.displayValue].filter(Boolean).join(' '),
        a: p.awayScore, h: p.homeScore, id: String(p.team?.id || '') })).filter(p => p.t),
      news: (d.news?.articles || []).map(a => article(a, lg)).filter(a => a.head).slice(0, 6),
    };
  },
};

// Short cache so tabs feel instant. If a saved snapshot.json sits beside the app and the network
// is blocked (the preview), use it and say so.
export const mode = { saved: null };
const cache = new Map(), TTL = { board: 15e3, game: 12e3, news: 120e3, standings: 300e3, team: 120e3, teams: 864e5, injuries: 300e3 };
let snap;
export async function api(kind, ...args) {
  const key = [kind, ...args].join(':');
  if (mode.saved) return pick(key);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL[kind]) return hit.p;
  const p = raw[kind](...args).catch(async err => {
    cache.delete(key);
    snap ??= fetch('./snapshot.json').then(r => r.ok ? r.json() : null).catch(() => null);
    const s = await snap; if (!s) throw err;
    mode.saved = s; return pick(key);
  });
  cache.set(key, { at: Date.now(), p });
  return p;
}
function pick(key) {
  if (key in mode.saved.data) return mode.saved.data[key];
  throw new Error('Not saved in this preview. The live app loads it.');
}
