import { LEAGUES, NEWS_ONLY, api, mode } from './api.js';
import { changes, title, newsworthy } from './alerts.js';
import { gamecast } from './gamecast.js';
import { BACKUPS } from './backup.js';
const $ = s => document.querySelector(s), view = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

/* ---------- saved choices ---------- */
const T = (lg, id, name, ab, color, logo) => ({ k: 'team', lg, id, name, ab, color, logo: logo || 'https://a.espncdn.com/i/teamlogos/' +
  (LEAGUES[lg].college ? `ncaa/500/${id}` : lg === 'intl' ? `countries/500/${ab.toLowerCase()}` : `${lg}/500/${ab.toLowerCase()}`) + '.png' });
const L = lg => ({ k: 'league', lg }), P = name => ({ k: 'person', name });
const DEFAULT = [L('ncaam'), T('nba', '13', 'Los Angeles Lakers', 'LAL', '552583'), T('nba', '2', 'Boston Celtics', 'BOS', '008348'),
  T('nfl', '24', 'Los Angeles Chargers', 'LAC', '0080c6'), T('ncaaf', '26', 'UCLA Bruins', 'UCLA', '2774ae'), T('ncaaf', '30', 'USC Trojans', 'USC', '9e2237'),
  L('mlb'), T('nfl', '25', 'San Francisco 49ers', 'SF', 'aa0000'), T('nhl', '8', 'Los Angeles Kings', 'LA', '3b4046'),
  L('nfl'), L('nba'), L('ncaaf'), L('nhl'), T('intl', '4375', "Iraq (men's)", 'IRQ', '1c5a36'),
  P('Adam Schefter'), P('Shams Charania'), T('nba', '18', 'New York Knicks', 'NY', '1d428a'), P('Heather Dinich')];
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('sideline.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sideline.' + k, JSON.stringify(v)); } catch {} } };
const KINDS = ['start', 'period', 'close', 'final', 'news', 'breaking', 'offbeat'], every = on => Object.fromEntries(KINDS.map(k => [k, on]));
// A second copy of the choices. Unlike the first, a Home Screen app may be able to read what was picked in Safari.
const COPY = 'demsports-mine', saveCopy = () => { try { caches.open(COPY).then(c => c.put('/choices', new Response(JSON.stringify({ fol, alerts, setup: store.get('setup', 1) })))).catch(() => {}); } catch {} };
// New phones start with nothing picked and see the setup page. Phones that used the app before setup existed keep their list.
async function begin() {
  let had = store.get('following', null) || store.get('alerts', null) || store.get('ui', null), copy;
  if (store.get('following', null)) return;
  try { copy = await (await caches.match('/choices', { cacheName: COPY }))?.json(); had ||= (await caches.keys()).some(k => /^demsports-\d/.test(k)); } catch {}
  if (copy) { store.set('following', copy.fol); store.set('alerts', copy.alerts); store.set('setup', copy.setup); }
  else if (had) store.set('following', DEFAULT);
  else { store.set('following', []); store.set('alerts', every(false)); store.set('setup', 0); }
}
if (store.get('setup', null) === null && store.get('following', null)) store.set('first', 1); // had a list before setup existed
await begin(); if (store.get('setup', null) === null) store.set('first', 1);
// The starting list used to go to everyone who opened the link. Only the phone that turned on lock screen alerts keeps it; an untouched copy anywhere else goes blank, once.
if (!store.get('own', 0)) {
  const ids = l => l.map(f => [f.k, f.lg, f.id, f.k === 'person' ? f.name : ''].join()).sort().join('|');
  if (!('Notification' in window && Notification.permission === 'granted') && ids(store.get('following', [])) === ids(DEFAULT)) {
    store.set('following', []); store.set('alerts', every(false)); store.set('setup', 0); store.set('first', 0); }
  store.set('own', 1);
}
let fol = store.get('following', []);
let alerts = { ...every(true), ...store.get('alerts', {}) }; saveCopy();
const ui = { scores: 'mine', day: '', week: '', stand: 'nba', standView: {}, conf: {}, news: 'all', box: 0, ...store.get('ui', {}), day: '', week: '' };
const keep = () => store.set('ui', ui);
const myTeams = () => fol.filter(f => f.k === 'team'), mine = (lg, id) => fol.some(f => f.k === 'team' && f.lg === lg && f.id === id);
const isMine = g => mine(g.lg, g.away.id) || mine(g.lg, g.home.id);
const myLeagues = () => { const m = fol.filter(f => f.k === 'league').map(f => f.lg), base = ['nba', 'nfl', 'nhl', 'ncaaf', 'ncaam', 'mlb'].filter(l => m.includes(l)); return [...base, ...m.filter(l => !base.includes(l))]; };

/* ---------- helpers ---------- */
const now = () => mode.saved ? new Date(mode.saved.at) : new Date();
const ymd = d => d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
const toDate = s => new Date(+s.slice(0, 4), s.slice(4, 6) - 1, +s.slice(6));
const time = d => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayName = d => { const x = new Date(d), n = Math.round((new Date(x).setHours(0, 0, 0, 0) - now().setHours(0, 0, 0, 0)) / 864e5);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : x.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }); };
const ago = d => { const m = Math.max(0, (now() - new Date(d)) / 6e4); return !d || isNaN(m) ? '' : m < 60 ? Math.round(m) + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : dayName(d); };
// Keep white text readable on any team colour
function col(h) { h = /^[0-9a-f]{6}$/i.test(h || '') ? h : '4a4f57'; let c = [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16));
  const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  while (lum(c) > .17) c = c.map(v => v * .92); if (lum(c) < .012) c = [58, 63, 70]; return `rgb(${c.map(Math.round)})`; }
// ESPN's resizer gives a small image instead of the full-size one
const small = (u, dark) => { const m = (u || '').match(/^https:\/\/a\.espncdn\.com(\/i\/teamlogos\/.+)$/); return m ? `https://a.espncdn.com/combiner/i?img=${dark ? m[1].replace('/500/', '/500-dark/') : m[1]}&w=120&h=120` : /^https:/.test(u || '') ? u : ''; };
const logo = t => { const src = mode.saved ? mode.saved.logos[t.logo] || '' : small(t.logo, true);
  return `<span class="lg" style="--c:${col(t.color)}">${esc((t.ab || '').slice(0, 4))}${src ? `<img src="${esc(src)}" alt="" loading="lazy" data-alt="${esc(mode.saved ? src : small(t.logo))}">` : ''}</span>`; };
document.addEventListener('error', e => { const i = e.target; if (i.tagName !== 'IMG') return;
  if (i.dataset.alt && i.src !== i.dataset.alt) i.src = i.dataset.alt; else i.remove(); }, true);
document.addEventListener('load', e => e.target.tagName === 'IMG' && e.target.parentNode?.classList.contains('lg') && e.target.parentNode.classList.add('ok'), true);
const when = g => g.off ? esc(g.detail) : g.state === 'in' ? `<span class="live">${esc(g.detail)}</span>` : g.state === 'post' ? esc(g.detail || 'Final')
  : esc(dayName(g.date) + (g.tbd ? ', time TBD' : ', ' + time(g.date)));
const lost = (g, s) => g.state === 'post' && !s.win && (g.home.win || g.away.win) ? ' lost' : '';
const rank = s => s.rank ? `<span class="rk">${s.rank}</span>` : '';
const place = g => g.place ? `<div class="place">${esc(g.place)}</div>` : '';
const tvLine = g => g.tv && !g.off ? `<div class="place tv">${esc(g.tv)}</div>` : '';
// Every channel on the game page, sorted by who shows it
const channelList = g => { const c = g.ch, l = c ? [['National', c.all], [g.away.short, c.away], [g.home.short, c.home], ['Out of town', c.pass]] : [['Channels', g.tv ? [g.tv] : []]], on = l.filter(x => x[1].length);
  return g.state === 'post' || g.off || !on.length ? '' : `<h2 id="tv">Where to watch</h2>${on.map(([k, v]) => `<div class="ch"><span>${esc(k)}</span><b>${esc(v.join(', '))}</b></div>`).join('')}`; };
const card = (g, tag = 'a') => `<${tag} class="card" ${tag === 'a' ? `href="#game-${g.lg}-${g.id}"` : ''}>${[['', g.away], [' h', g.home]].map(([c, s]) =>
  `<div class="half${c}${lost(g, s)}" style="--c:${col(s.color)}">${logo(s)}<b>${g.state === 'pre' ? '' : esc(s.score)}</b><span class="nm">${s.rank ? s.rank + ' ' : ''}${esc(s.short)}</span><span class="rc">${esc(s.rec) || '&nbsp;'}</span></div>`).join('')}
  <div class="foot"><span>${when(g)}</span><span>${esc(g.state === 'in' && g.sit && g.lg === 'nfl' ? g.sit : LEAGUES[g.lg].n)}</span></div>${tag === 'a' || g.state === 'post' ? tvLine(g) : ''}${place(g)}</${tag}>`;
const row = (g, w) => `<a class="row" href="#game-${g.lg}-${g.id}"><div>${[g.away, g.home].map(s =>
  `<div class="t${lost(g, s)}">${logo(s)}<span class="nm">${rank(s)}${esc(s.short)}</span><b>${g.state === 'pre' ? '' : esc(s.score)}</b></div>`).join('')}</div>
  <div class="w">${w ?? (g.state === 'pre' && !g.off ? (g.tbd ? 'TBD' : time(g.date)) : when(g))}</div>${g.state === 'post' ? '' : tvLine(g)}${place(g)}</a>`;
const art = a => { const n = (LEAGUES[a.lg] || NEWS_ONLY[a.lg]).n, img = a.img && !mode.saved;
  return `<a class="art${img ? '' : ' noimg'}" ${a.url ? `href="${esc(a.url)}" target="_blank" rel="noopener"` : ''}><div><b>${esc(a.head)}</b><p class="d">${esc(a.desc)}</p><p class="m">${esc([n, ago(a.at), a.by].filter(Boolean).join(' · '))}</p></div>${img ? `<img src="${esc(a.img)}" alt="" loading="lazy">` : ''}</a>`; };
const chips = (list, on, act) => `<div class="chips">${list.map(([k, n]) => `<button data-${act}="${k}" aria-pressed="${k === on}">${esc(n)}</button>`).join('')}</div>`;
const order = { in: 0, pre: 1, post: 2 }, byState = (a, b) => order[a.state] - order[b.state] || new Date(a.date) - new Date(b.date);
const uniq = l => [...new Map(l.map(x => [x.lg + x.id, x])).values()];
async function many(jobs) { const r = await Promise.allSettled(jobs), ok = r.filter(x => x.status === 'fulfilled').map(x => x.value);
  if (jobs.length && !ok.length) throw r[0].reason; return ok; }
async function allNews(keys) { const seen = new Set(); return (await many(keys.map(k => api('news', k)))).flat().sort((a, b) => new Date(b.at) - new Date(a.at)).filter(a => !seen.has(a.id) && seen.add(a.id)); }
const EVERY = ['nba', 'nfl', 'nhl', 'ncaaf', 'ncaam', 'mlb', 'epl', 'wnba', ...Object.keys(NEWS_ONLY)];
// Which day to show and where the arrows go. Days without games are never offered.
async function gameDays(lgs, want) {
  const near = async d => [...new Set((await Promise.all(lgs.map(l => api('days', l, l === 'intl' || LEAGUES[l].s === 'fb' ? d : d.slice(0, 6) + '15')))).flat())].sort();
  try {
    let l = await near(want); const at = l.includes(want) ? want : l.find(d => d > want) || l.findLast(d => d < want) || want;
    if (at !== want) l = [...new Set([...l, ...await near(at)])].sort();
    return { at, prev: l.findLast(d => d < at), next: l.find(d => d > at) };
  } catch { const by = n => { const d = toDate(want); d.setDate(d.getDate() + n); return ymd(d); }; return { at: want, prev: by(-1), next: by(1) }; } // no calendar: plain day by day
}
const stepper = (act, label, prev, next) => `<div class="day">${prev ? `<button data-${act}="${prev}" aria-label="Earlier games">‹</button>` : '<span></span>'}<b>${esc(label)}</b>${next ? `<button data-${act}="${next}" aria-label="Later games">›</button>` : '<span></span>'}</div>`;
const aboutMine = a => a.teams.some(t => mine(a.lg, t));

/* ---------- pages ---------- */
const PICK = ['nba', 'nfl', 'nhl', 'mlb', 'wnba', 'epl', 'mls'], nm = f => f.k === 'league' ? LEAGUES[f.lg].n : f.name;
const switches = () => [['start', 'Game start'], ['period', 'End of quarter or period'], ['close', 'Close game'], ['final', 'Final score'], ['news', 'Team news'], ['breaking', 'Breaking news, all sports'], ['offbeat', 'Kinda, sorta sports']]
  .map(([k, n]) => `<label class="sw">${n}<input type="checkbox" id="al-${k}" data-alert="${k}"${alerts[k] ? ' checked' : ''}></label>`).join('');
const none = t => `<p class="none">${t}</p><div class="chips"><a href="#setup">Pick teams and leagues</a></div>`;
const pages = {
  async home() {
    const lgs = [...new Set(myTeams().map(t => t.lg))];
    const [boards, teams, feeds] = await Promise.all([
      many(lgs.map(l => api('board', l, ymd(now())))), many(myTeams().map(t => api('team', t.lg, t.id))).catch(() => []), many(EVERY.map(l => api('news', l))).catch(() => [])]);
    // Lead with your teams plus each league's own top stories, so small-game recaps don't take over
    const seenA = new Set(), news = feeds.flatMap(f => f.filter((a, i) => i < 2 || aboutMine(a))).sort((a, b) => new Date(b.at) - new Date(a.at)).filter(a => !seenA.has(a.id) && seenA.add(a.id));
    const today = uniq(boards.flat().filter(isMine)).sort(byState), has = new Set(today.map(g => g.lg + g.id));
    const ahead = g => g && new Date(g.date) > now() && (g.state === 'pre' || g.off); // postponed games stay listed, marked as such
    const next = uniq(teams.map(t => t.games.filter(g => g.state === 'pre' && new Date(g.date) > now()).sort((a, b) => new Date(a.date) - new Date(b.date))[0] || t.next)
      .filter(g => ahead(g) && !has.has(g.lg + g.id))).sort((a, b) => new Date(a.date) - new Date(b.date));
    const h1 = now().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    return `<div class="brand"><img src="logo-512.png" alt="">DemSports</div><h1>${h1}</h1>${today.length ? `<div class="cards">${today.map(g => card(g)).join('')}</div>` : myTeams().length ? '<p class="none">None of your teams play today.</p>' : none('You are not following any teams yet.')}
      ${next.length ? `<h2>Coming up</h2><div class="rows">${next.map(g => row(g, `${esc(dayName(g.date))}<div class="mut">${g.off ? esc(g.detail) : g.tbd ? 'TBD' : time(g.date)}</div>`)).join('')}</div>` : ''}
      <h2>Top news</h2><div class="news">${news.slice(0, 12).map(art).join('') || '<p class="none">News did not load. It will retry shortly.</p>'}</div>
      <div class="chips"><a href="#news">All news</a></div>`;
  },
  async scores() {
    const tabs = `<h1>Scores</h1>${chips([['mine', 'My leagues'], ...Object.entries(LEAGUES).map(([k, l]) => [k, l.n])], ui.scores, 'scores')}`;
    if (ui.scores === 'nfl') { // the NFL is followed by week
      const w = await api('weeks', 'nfl'), t = ymd(now()), i = Math.max(0, w.some(x => x.k === ui.week) ? w.findIndex(x => x.k === ui.week) : w.some(x => x.to >= t) ? w.findIndex(x => x.to >= t) : w.length - 1), by = {};
      for (const g of w[i] ? (await api('board', 'nfl', 'w' + w[i].k)).sort((a, b) => new Date(a.date) - new Date(b.date)) : []) (by[dayName(g.date)] ??= []).push(g);
      return tabs + stepper('week', w[i]?.n || 'NFL', w[i - 1]?.k, w[i + 1]?.k) + (Object.entries(by).map(([d, g]) => `<h2>${esc(d)}</h2><div class="rows">${g.map(x => row(x)).join('')}</div>`).join('') || '<p class="none">No NFL games are scheduled yet.</p>');
    }
    if (ui.scores === 'mine' && !myLeagues().length && !myTeams().length) return tabs + none('Pick your leagues and teams to see their games here.');
    const lgs = ui.scores === 'mine' ? myLeagues() : [ui.scores], want = ui.day || ymd(now()), { at: day, prev, next } = await gameDays(lgs, want);
    const extra = ui.scores === 'mine' ? [...new Set(myTeams().map(t => t.lg))].filter(l => !lgs.includes(l)) : [];
    const all = await many([...lgs, ...extra].map(l => api('board', l, day).then(g => [l, extra.includes(l) ? g.filter(isMine) : g])));
    const secs = all.filter(([, g]) => g.length).map(([l, g]) => {
      // College days run to 100+ games, so the combined view shows yours and ranked ones first
      let s = [...g].sort((a, b) => isMine(b) - isMine(a) || byState(a, b)), cut = 0;
      if (ui.scores === 'mine' && LEAGUES[l].college) { const t = s.filter(x => isMine(x) || x.home.rank || x.away.rank); cut = s.length - t.length; s = t; }
      return `<h2>${LEAGUES[l].n}</h2><div class="rows">${s.map(x => row(x)).join('')}</div>${cut ? `<div class="chips" style="margin-top:8px"><button data-scores="${l}">${s.length ? cut + ' more' : 'All ' + cut} ${LEAGUES[l].n} games</button></div>` : ''}`; });
    return `${tabs}${stepper('day', dayName(toDate(day)), prev, next)}${!ui.day && day !== want ? `<p class="sm mut" style="text-align:center">No ${ui.scores === 'mine' ? '' : LEAGUES[ui.scores].n + ' '}games today. ${day > want ? 'These are the next ones.' : 'These were the last ones.'}</p>` : ''}
      ${secs.join('') || '<p class="none">No games to show.</p>'}`;
  },
  async standings() {
    const lg = ui.stand, L = LEAGUES[lg], v = ui.standView[lg] || (L.college ? 'top25' : 'conf');
    const head = `<h1>Standings</h1>${chips(Object.entries(LEAGUES).filter(([, l]) => !l.nostand).map(([k, l]) => [k, l.n]), lg, 'stand')}
      ${L.college ? chips([['top25', 'Top 25'], ['conf', 'Conferences']], v, 'sview') : L.s === 'sc' ? '' : chips([['conf', L.s === 'bb' ? 'League' : 'Conference'], ['div', 'Division']], v, 'sview')}`;
    let { groups } = await api('standings', lg, v), pickC = '';
    if (L.college && v === 'conf' && groups.length > 1) {
      const c = groups.find(g => g.name === ui.conf[lg]) || groups.find(g => g.rows.some(r => mine(lg, r.id))) || groups.find(g => /big ten/i.test(g.name)) || groups[0];
      pickC = `<label class="sm mut" for="conf">Conference</label><select id="conf">${groups.map(g => `<option${g === c ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select>`; groups = [c];
    }
    const C = v === 'top25' ? [['REC', 'Record'], ...(groups[0].rows.some(r => +r.st.PTS) ? [['PTS', 'Pts']] : [])] : L.college ? [['vsconf', 'Conf'], ['total', 'All']] : {
      bk: [['wins', 'W'], ['losses', 'L'], ['winpercent', 'Pct'], ['gamesbehind', 'GB'], ['streak', 'Strk']],
      fb: [['wins', 'W'], ['losses', 'L'], ['ties', 'T'], ['winpercent', 'Pct'], ['streak', 'Strk']],
      hk: [['gamesplayed', 'GP'], ['wins', 'W'], ['losses', 'L'], ['otlosses', 'OTL'], ['points', 'Pts']],
      bb: [['wins', 'W'], ['losses', 'L'], ['winpercent', 'Pct'], ['gamesbehind', 'GB'], ['streak', 'Strk']],
      sc: [['gamesplayed', 'GP'], ['wins', 'W'], ['ties', 'D'], ['losses', 'L'], ['points', 'Pts']] }[L.s];
    const num = (r, k) => parseFloat(r.st[k]) || 0;
    const sort = rows => v === 'top25' ? rows : L.college ? [...rows].sort((a, b) => num(a, 'playoffseed') - num(b, 'playoffseed')) : [...rows].sort((a, b) => L.s === 'hk' || L.s === 'sc' ? num(b, 'points') - num(a, 'points') || num(b, 'wins') - num(a, 'wins')
      : (num(a, 'playoffseed') && v === 'conf' ? num(a, 'playoffseed') - num(b, 'playoffseed') : num(b, 'winpercent') - num(a, 'winpercent')));
    return head + pickC + groups.map(g => `<h2>${esc(g.name)}</h2><div class="scroll"><table class="stand"><thead><tr><th>Team</th>${C.map(c => `<th>${c[1]}</th>`).join('')}</tr></thead><tbody>
      ${sort(g.rows).map((r, i) => `<tr class="${mine(lg, r.id) ? 'me' : ''}"><td><a class="tm" href="#team-${lg}-${r.id}"><i>${r.rank || i + 1}</i>${logo(r)}<span class="nm">${esc(r.name)}${r.mark ? `<small class="mark${r.mark === 'Eliminated' ? ' out' : ''}">${esc(r.mark)}</small>` : ''}</span></a></td>${C.map(c => `<td>${esc(r.st[c[0]] ?? '-')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`).join('');
  },
  async news() {
    const n = ui.news, folk = fol.filter(f => f.k === 'person').map(f => f.name);
    let list = n in LEAGUES || n in NEWS_ONLY ? await api('news', n) : await allNews([...new Set([...EVERY, ...myTeams().map(t => t.lg)])]);
    if (n === 'teams') list = list.filter(aboutMine);
    if (n === 'people') list = list.filter(a => folk.some(f => (a.by + ' ' + a.head + ' ' + a.desc).toLowerCase().includes(f.toLowerCase())));
    const empty = n === 'people' ? `No current stories by or mentioning ${folk.join(', ') || 'anyone you follow'}.` : 'No stories right now.';
    return `<h1>News</h1>${chips([['all', 'Everything'], ['teams', 'My teams'], ['people', 'Reporters'], ...EVERY.map(k => [k, (LEAGUES[k] || NEWS_ONLY[k]).n])], n, 'news')}
      <div class="news">${list.slice(0, 60).map(art).join('') || `<p class="none">${esc(empty)}</p>`}</div>`;
  },
  async game(lg, id) {
    const d = await api('game', lg, id), g = d.g, sides = [g.away, g.home];
    const sev = s => /out|reserve|suspen|doubt|\bir\b|60-day|15-day|10-day/i.test(s) ? 0 : 1;
    const one = i => `<div class="inj"><b>${esc(i.name)}${i.pos ? ` <span class="mut sm">${esc(i.pos)}</span>` : ''}</b><span class="s ${sev(i.status) ? 'q' : 'out'}">${esc(i.status)}</span> <span class="sm mut">${esc(i.what)}</span></div>`;
    const inj = `<h2 id="injuries">Injuries</h2>${d.known ? `<div class="two">${sides.map(s => { const l = [...(d.inj[s.id] || [])].sort((a, b) => sev(a.status) - sev(b.status) || new Date(b.at) - new Date(a.at));
      return `<div><h3>${esc(s.short)}</h3>${l.slice(0, 6).map(one).join('') || '<p class="mut">None reported</p>'}${l.length > 6 ? `<details id="more-${s.id}"><summary>${l.length - 6} more</summary>${l.slice(6).map(one).join('')}</details>` : ''}</div>`; }).join('')}</div>`
      : `<p class="mut">No injury report is available for this ${LEAGUES[lg].college ? 'college ' : ''}game.</p>`}`;
    const o = d.odds, odds = `<h2 id="odds">Odds</h2>${o ? `<div class="odds"><div><span class="sm mut">${['hk', 'bb', 'sc'].includes(LEAGUES[lg].s) ? 'Favorite' : 'Spread'}</span><b>${esc(o.spread || '-')}</b></div><div><span class="sm mut">Total</span><b>${esc(o.total || '-')}</b></div>
      <div><span class="sm mut">Moneyline</span><b>${o.away || o.home ? `${esc(g.away.ab)} ${esc(o.away || '-')}<br>${esc(g.home.ab)} ${esc(o.home || '-')}` : '-'}</b></div></div>${o.by ? `<p class="sm mut" style="margin-top:6px">From ${esc(o.by)}</p>` : ''}` : '<p class="mut">No odds posted for this game.</p>'}`;
    const n = Math.max(g.away.line.length, g.home.line.length);
    const line = n ? `<div class="scroll"><table><thead><tr><th></th>${Array.from({ length: n }, (_, i) => `<th>${i + 1}</th>`).join('')}<th>T</th></tr></thead><tbody>${sides.map(s => `<tr><td><b>${esc(s.ab)}</b></td>${Array.from({ length: n }, (_, i) => `<td>${esc(s.line[i] ?? '')}</td>`).join('')}<td><b>${esc(s.score)}</b></td></tr>`).join('')}</tbody></table></div>` : '';
    const cats = [...new Set(d.leaders.map(l => l.k))].slice(0, 5), lead = cats.length ? `<h2>${g.state === 'pre' ? 'Season leaders' : 'Leaders'}</h2>${cats.map(k => { const f = s => d.leaders.find(l => l.k === k && l.id === s.id);
      return `<div class="vs"><b>${esc(f(g.away)?.n || '-')}<br><span class="sm mut">${esc(f(g.away)?.v)}</span></b><span>${esc(k)}</span><b style="text-align:right">${esc(f(g.home)?.n || '-')}<br><span class="sm mut">${esc(f(g.home)?.v)}</span></b></div>`; }).join('')}` : '';
    const stats = d.stats.length ? `<h2 id="stats">Team stats</h2><div class="vs"><b>${esc(g.away.ab)}</b><span></span><b>${esc(g.home.ab)}</b></div>${d.stats.map(s => `<div class="vs"><b>${esc(s.a)}</b><span>${esc(s.k)}</span><b>${esc(s.h)}</b></div>`).join('')}` : '';
    const bx = d.box.find(b => b.id === sides[ui.box].id), box = d.box.some(b => b.groups.length) ? `<h2 id="box">Box score</h2>${chips(sides.map((s, i) => [String(i), s.short]), String(ui.box), 'box')}
      ${(bx?.groups || []).map(t => `${t.name ? `<h3>${esc(t.name.replace(/^./, c => c.toUpperCase()))}</h3>` : ''}<div class="scroll"><table><thead><tr><th>Player</th>${t.labels.map(l => `<th>${esc(l)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(r => `<tr><td><b>${esc(r.n)}</b></td>${r.st.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`).join('')}` : '';
    const plays = d.plays.length ? `<h2>Scoring plays</h2>${d.plays.map(p => `<div class="play"><span class="mut">${esc(p.c)}</span><span>${esc(p.t)}</span><b>${p.a != null ? esc(p.a) + '-' + esc(p.h) : ''}</b></div>`).join('')}` : '';
    const cast = gamecast(d, { esc, col }), jump = [[cast, 'gamecast', 'Gamecast'], [1, 'injuries', 'Injuries'], [1, 'odds', 'Odds'], [stats, 'stats', 'Stats'], [box, 'box', 'Box score']].filter(x => x[0]);
    const news = d.news.length ? `<h2>News</h2><div class="news">${d.news.map(art).join('')}</div>` : '';
    return `<button class="back" data-back>‹ Back</button><div class="top">${card(g, 'div')}</div>
      ${g.note ? `<p class="sm mut" style="margin:10px 0">${esc(g.note)}</p>` : ''}${cast ? `<div class="chips" style="margin-top:10px">${jump.map(j => `<button data-jump="${j[1]}">${j[2]}</button>`).join('')}</div>` : ''}${line}${channelList(g)}${cast}${inj}${odds}${lead}${stats}${box}${plays}${news}
      <div class="chips" style="margin-top:20px">${sides.map(s => `<a href="#team-${lg}-${s.id}">${esc(s.short)}</a>`).join('')}</div>`;
  },
  async team(lg, id) {
    const pro = ['nba', 'nfl', 'nhl', 'mlb', 'wnba'].includes(lg);
    const [t, inj, news] = await Promise.all([api('team', lg, id), pro ? api('injuries', lg).catch(() => null) : null, api('news', lg).catch(() => [])]);
    const gs = uniq([...t.games, ...(t.next ? [t.next] : [])]).sort((a, b) => new Date(a.date) - new Date(b.date));
    const done = gs.filter(g => g.state === 'post' && !g.off && now() - new Date(g.date) < 300 * 864e5).slice(-5).reverse(), next = gs.filter(g => g.state !== 'post' || g.off && new Date(g.date) > now()).slice(0, 6), on = mine(lg, id);
    const li = (h, l) => l.length ? `<h2>${h}</h2><div class="rows">${l.map(g => { const home = g.home.id === id, o = home ? g.away : g.home, me = home ? g.home : g.away;
      return `<a class="row" href="#game-${lg}-${g.id}"><div class="t">${logo(o)}<span class="nm">${home ? 'vs' : 'at'} ${esc(o.short)}</span></div><div class="w">${g.off ? esc(g.detail) : g.state === 'post' ? `${me.win ? 'W' : o.win ? 'L' : 'T'} ${esc(me.score)}-${esc(o.score)}` : g.state === 'in' ? when(g) : g.tbd ? 'TBD' : time(g.date)}<div class="mut">${esc(dayName(g.date))}</div></div>${g.state === 'post' ? '' : tvLine(g)}${place(g)}</a>`; }).join('')}</div>` : '';
    const mineNews = news.filter(a => a.teams.includes(id)).slice(0, 8), il = inj?.[id] || [];
    return `<button class="back" data-back>‹ Back</button><div class="top"><div class="half" style="--c:${col(t.color)};border-radius:0">${logo(t)}<div><h1 style="margin:0">${esc(t.name)}</h1><p>${esc([t.rec, t.stand].filter(Boolean).join(' · '))}</p></div></div></div>
      <div class="chips" style="margin-top:12px"><button data-toggle='${esc(JSON.stringify(T(lg, id, t.name, t.ab, t.color, t.logo)))}' aria-pressed="${on}">${on ? 'Following' : 'Follow'}</button>${LEAGUES[lg].nostand ? '' : `<button data-gostand="${lg}">${LEAGUES[lg].n} standings</button>`}</div>
      ${li('Next games', next)}${li('Results', done)}
      ${inj ? `<h2>Injuries</h2>${il.map(i => `<div class="inj"><b>${esc(i.name)} <span class="mut sm">${esc(i.pos)}</span></b><span class="s ${/out|reserve|doubt/i.test(i.status) ? 'out' : 'q'}">${esc(i.status)}</span> <span class="sm mut">${esc(i.what)}</span></div>`).join('') || '<p class="mut">None reported</p>'}` : ''}
      ${mineNews.length ? `<h2>News</h2><div class="news">${mineNews.map(art).join('')}</div>` : ''}`;
  },
  async setup() {
    const lg = PICK.includes(ui.pick) ? ui.pick : 'nba', ts = await api('teams', lg).catch(() => []), on = f => fol.some(x => x.k === f.k && x.lg === f.lg && x.id === f.id);
    const pick = (f, html) => `<button data-toggle="${esc(JSON.stringify(f))}" aria-pressed="${on(f)}">${html}</button>`;
    const phone = /iPhone|iPad/.test(navigator.userAgent) && !standalone;
    return `<div class="brand"><img src="logo-512.png" alt="">DemSports</div><h1>Make it yours</h1><p class="mut">Pick what you want to follow. You can change it anytime in Following.</p>
      ${phone ? '<div class="err"><b>Do this first</b><p>Tap Share, then Add to Home Screen, and set it up from the new icon. Alerts only work from there.</p></div>' : ''}
      <h2>Leagues</h2><div class="pick small">${Object.keys(LEAGUES).map(k => pick(L(k), esc(LEAGUES[k].n))).join('')}</div>
      <h2>Teams</h2>${chips(PICK.map(k => [k, LEAGUES[k].n]), lg, 'pick')}<div class="pick">${[...ts].sort((a, b) => a.name.localeCompare(b.name)).map(t => pick(T(t.lg, t.id, t.name, t.ab, t.color, t.logo), logo(t) + `<span>${esc(t.name)}</span>`)).join('') || '<p class="none">Teams did not load. Tap the league to try again.</p>'}</div>
      <h2>Colleges and reporters</h2><label class="sm mut" for="find">Search for anything else</label><input type="search" id="find" placeholder="Try UCLA or Shams Charania" autocomplete="off"><div id="found"></div>
      <h2>Alerts</h2><p class="mut">Turn on the ones you want.</p>${switches()}${await pushBox()}
      <h2>Following</h2><p class="mut">${esc(fol.map(nm).join(', ')) || 'Nothing yet.'}</p>
      <div style="margin:20px 0"><button class="btn" data-done>Done</button></div>`;
  },
  async following() {
    return `<h1>Following</h1><h2>Alerts</h2>${await pushBox()}${switches()}<h2>Teams, leagues and reporters</h2><label class="sm mut" for="find">Add a team, league or reporter</label><input type="search" id="find" placeholder="Try Dodgers or Premier League" autocomplete="off"><div id="found"></div>
      ${fol.map((f, i) => `<div class="fol">${f.k === 'team' ? logo(f) : ''}${f.k === 'team' ? `<a href="#team-${f.lg}-${f.id}">${esc(nm(f))} <span class="mut sm">${LEAGUES[f.lg].n}</span></a>` : `<span class="nm">${esc(nm(f))} <span class="mut sm">${f.k === 'league' ? 'League' : 'Reporter'}</span></span>`}
        <button data-up="${i}" aria-label="Move ${esc(nm(f))} up"${i ? '' : ' disabled'}>↑</button><button data-del="${i}" aria-label="Unfollow ${esc(nm(f))}">×</button></div>`).join('')}
      <div class="chips" style="margin-top:20px"><a href="#setup">Pick teams and leagues</a>${store.get('first', 0) ? '<button data-reset>Restore my original list</button>' : ''}<button data-wipe>Start over</button></div>`;
  },
};

/* ---------- drawing and refresh ---------- */
let seq = 0, last = '', lastRoute = '';
const route = () => { const m = location.hash.slice(1).match(/^(game|team)-([a-z0-9]+)-(\d+)$/); return m ? [m[1], m[2], m[3]] : [pages[location.hash.slice(1)] && !/^(game|team)$/.test(location.hash.slice(1)) ? location.hash.slice(1) : 'home'].map(p => p === 'home' && store.get('setup', 1) === 0 ? 'setup' : p); };
async function draw(quiet) {
  const n = ++seq, r = route(), key = r.join('-');
  if (!quiet && key !== lastRoute) { view.innerHTML = '<p class="wait">Loading</p>'; last = ''; scrollTo(0, 0); }
  lastRoute = key;
  document.querySelectorAll('#tabs a').forEach(a => a.hash === '#' + r[0] ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  let html; mode.old = 0; mode.backup.clear();
  try { if (r[1] && !LEAGUES[r[1]]) throw new Error('Unknown league'); html = await pages[r[0]](...r.slice(1)); }
  catch (e) { if (n !== seq || (quiet && last)) return; 
    html = `<h1>Couldn't load this</h1><div class="err"><p>${esc(mode.saved ? e.message : navigator.onLine === false ? 'Your phone looks offline.' : e.message)}</p></div><button class="btn" data-retry>Try again</button> <button class="back" style="margin-left:14px" data-back>‹ Back</button>`; }
  if (n !== seq) return;
  const s = $('#saved'); if (mode.saved && s.hidden) { s.hidden = false; s.textContent = `Preview with scores saved ${new Date(mode.saved.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Not live.`; }
  else if (!mode.saved) { s.hidden = !mode.old && !mode.backup.size; const b = mode.backup.size, slow = [...mode.backup].filter(k => !BACKUPS[k].live).map(k => LEAGUES[k].n).join(', ');
    if (!s.hidden) s.textContent = `${navigator.onLine === false ? 'Your phone looks offline' : 'ESPN is not answering'}. ${b ? 'Using backup scores. ' : ''}${slow ? `No live scores for ${slow}. ` : ''}${mode.old ? `${b ? 'Some of this' : 'This'} was saved ${dayName(mode.old) === 'Today' ? '' : dayName(mode.old) + ' '}at ${time(mode.old)}. ` : ''}Still trying.`; }
  if (html === last) return;
  const open = [...view.querySelectorAll('details[open]')].map(d => d.id), sc = [...view.querySelectorAll('.chips,.scroll')].map(c => c.scrollLeft);
  view.innerHTML = last = html;
  open.forEach(i => document.getElementById(i)?.setAttribute('open', ''));
  view.querySelectorAll('.chips,.scroll').forEach((c, i) => { if (sc[i]) c.scrollLeft = sc[i]; });
}
addEventListener('hashchange', () => { ui.box = 0; draw(); });
view.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.push) return pushAct(d.push, b);
  if ('back' in d) return history.length > 1 ? history.back() : void (location.hash = 'home');
  if ('retry' in d) return draw();
  if (d.jump) return $('#' + d.jump)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  if (d.scores) ui.scores = d.scores; if (d.day) ui.day = d.day; if (d.week) ui.week = d.week; if (d.stand) ui.stand = d.stand;
  if (d.sview) ui.standView[ui.stand] = d.sview; if (d.news) ui.news = d.news; if (d.box) ui.box = +d.box;
  if (d.gostand) { ui.stand = d.gostand; keep(); location.hash = 'standings'; return; }
  if (d.pick) ui.pick = d.pick;
  if ('done' in d) { store.set('setup', 1); const l = [...myLeagues(), ...myTeams().map(t => t.lg)].find(k => !LEAGUES[k].nostand); if (l) ui.stand = l; keep(); saveCopy(); if (location.hash === '#home' || !location.hash) draw(); else location.hash = 'home'; return; }
  if ('wipe' in d) { if (!confirm('Start over? This clears your teams, leagues, reporters and alerts on this phone.')) return;
    fol = []; alerts = every(false); store.set('alerts', alerts); store.set('setup', 0); store.set('following', fol); saveCopy(); sync(); location.hash = 'home'; return; }
  if (d.del) fol.splice(+d.del, 1);
  if (d.up) fol.splice(+d.up - 1, 0, fol.splice(+d.up, 1)[0]);
  if ('reset' in d) fol = [...DEFAULT];
  if (d.toggle) { const f = JSON.parse(d.toggle), i = fol.findIndex(x => x.k === f.k && x.lg === f.lg && x.id === f.id && x.name === (f.k === 'person' ? f.name : x.name)); i < 0 ? route()[0] === 'setup' ? fol.push(f) : fol.unshift(f) : fol.splice(i, 1); }
  store.set('following', fol); saveCopy(); keep(); draw(true); sync();
});
view.addEventListener('change', e => { const t = e.target;
  if (t.id === 'conf') { ui.conf[ui.stand] = t.value; keep(); draw(true); }
  if (t.dataset.alert) { alerts[t.dataset.alert] = t.checked; store.set('alerts', alerts); saveCopy(); last = ''; sync(); } });
let ft;
view.addEventListener('input', e => { if (e.target.id !== 'find') return; clearTimeout(ft);
  ft = setTimeout(async () => { const q = e.target.value.trim().toLowerCase(), out = $('#found'); if (q.length < 2) return void (out.innerHTML = '');
    const ls = Object.entries(LEAGUES).filter(([, l]) => l.n.toLowerCase().includes(q)).map(([k, l]) => [L(k), l.n, 'League']);
    const ts = (await many(Object.keys(LEAGUES).filter(k => k !== 'intl').map(k => api('teams', k))).catch(() => [])).flat().filter(t => t.name.toLowerCase().includes(q)).slice(0, 12).map(t => [T(t.lg, t.id, t.name, t.ab, t.color, t.logo), t.name, LEAGUES[t.lg].n]);
    const pp = [[P(e.target.value.trim()), e.target.value.trim(), 'Follow as a reporter']];
    if (e.target.value.trim().toLowerCase() !== q) return;
    const has = f => fol.some(x => x.k === f.k && x.lg === f.lg && x.id === f.id && (f.k !== 'person' || x.name === f.name));
    out.innerHTML = [...ls, ...ts, ...pp].map(([f, n, s]) => `<div class="fol"><span class="nm">${esc(n)} <span class="mut sm">${esc(s)}</span></span><div class="chips" style="margin:0;padding:4px 0"><button style="width:auto;color:inherit;font-size:16px" data-toggle="${esc(JSON.stringify(f))}">${has(f) ? 'Unfollow' : 'Follow'}</button></div></div>`).join('');
  }, 250); });

/* ---------- lock screen alerts ---------- */
const push = { on: false, note: '' }, standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.top === window;
const mySub = async () => canPush ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null : null;
async function post(what, body) { const r = await fetch('/push/' + what, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'The alert server did not answer'); return j; }
const signUp = s => post('subscribe', { ...s.toJSON(), teams: myTeams().map(t => t.lg + ':' + t.id), alerts });
let st; // tell the server when teams or switches change
function sync() { clearTimeout(st); if (push.on) st = setTimeout(async () => { try { const s = await mySub(); if (s) await signUp(s); } catch { push.note = 'Your last change has not reached the alert server. It will retry when you reopen the app.'; draw(true); } }, 800); }
async function pushBox() {
  const say = t => `<p class="mut">${t}</p>`, note = push.note ? `<p class="err">${esc(push.note)}</p>` : '';
  if (mode.saved) return say('Alerts work in the live app.');
  if (!canPush || (/iPhone|iPad/.test(navigator.userAgent) && !standalone)) return say('To get alerts on your lock screen, add DemSports to your Home Screen, then open it from there and come back to this page. Until then, alerts pop up while the app is open.');
  if (Notification.permission === 'denied') return say('Notifications are blocked. On iPhone, open Settings, then Notifications, then DemSports, and allow them.');
  if (push.on) return say('On for this phone, even when the app is closed.') + note + '<div class="chips"><button data-push="test">Send a test</button><button data-push="off">Turn off</button></div>';
  return say('Get these on your lock screen, even when the app is closed.') + note + '<div style="margin:12px 0"><button class="btn" data-push="on">Turn on lock screen alerts</button></div>';
}
async function pushAct(what, b) {
  b.disabled = true; push.note = '';
  try {
    if (what === 'on') {
      if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications were not allowed.');
      const reg = await navigator.serviceWorker.ready, { key } = await (await fetch('/push/key')).json();
      const raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      await signUp(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw })); push.on = true;
    } else { const s = await mySub(); if (what === 'test') await post('test', { endpoint: s?.endpoint });
      else { push.on = false; if (s) { await s.unsubscribe(); await post('unsubscribe', { endpoint: s.endpoint }); } } }
  } catch (e) { push.note = e.message; }
  last = ''; draw(true);
}
mySub().then(s => { if (s && Notification.permission === 'granted') { push.on = true; sync(); if (['following', 'setup'].includes(route()[0])) draw(true); } }).catch(() => {});
navigator.serviceWorker?.addEventListener('message', e => { if (/^#[a-z0-9-]+$/.test(e.data?.go || '')) location.hash = e.data.go; });

/* ---------- alerts while open ---------- */
const seen = new Map(); let seenNews;
function toast(title, sub, href) { const a = document.createElement('a'); a.href = href; if (/^https/.test(href)) { a.target = '_blank'; a.rel = 'noopener'; } a.textContent = title; const s = document.createElement('small'); s.textContent = sub; a.append(s); $('#toasts').append(a); setTimeout(() => a.remove(), 9000); a.onclick = () => a.remove(); }
async function watch() {
  if (mode.saved || document.hidden || push.on) return; // the server sends them once lock screen alerts are on
  const lgs = [...new Set(myTeams().map(t => t.lg))];
  const gs = uniq((await many(lgs.map(l => api('board', l, ymd(now())))).catch(() => [])).flat().filter(isMine));
  for (const g of gs) { const k = g.lg + g.id, { rec, out } = changes(seen.get(k), g); seen.set(k, rec);
    for (const a of out) if (alerts[a.kind]) toast(title(g), a.text, `#game-${g.lg}-${g.id}`); }
  const ns = (await many(lgs.map(l => api('news', l))).catch(() => [])).flat().filter(a => newsworthy(a) && aboutMine(a));
  if (seenNews && alerts.news) ns.filter(a => !seenNews.has(a.id)).slice(0, 2).forEach(a => toast(a.head, 'Team news', a.url || '#news'));
  if (ns.length) seenNews = new Set([...(seenNews || []), ...ns.map(a => a.id)]);
}
let stale = false; // a new version is ready: load it at the next quiet moment
const tick = () => { if (stale && !document.hidden && !['following', 'setup'].includes(route()[0])) return location.reload(); if (!document.hidden && !mode.saved && !['following', 'setup'].includes(route()[0])) draw(true); };
setInterval(tick, 20e3); setInterval(() => { if (route()[0] === 'game' && view.querySelector('.top .live')) tick(); }, 10e3); // live games refresh faster
 setInterval(watch, 30e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); watch(); } });
draw().then(watch);
if ('serviceWorker' in navigator && location.protocol === 'https:' && window.top === window) {
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { stale = true; });
  navigator.serviceWorker.register('sw.js').then(r => document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); })).catch(() => {});
}
