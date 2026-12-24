// The part that runs when the app is closed: watches followed teams and sends lock screen alerts.
// One instance serves this whole (family-sized) app. It wakes itself with an alarm.
import { DurableObject } from 'cloudflare:workers';
import { raw, LEAGUES, NEWS_ONLY } from './api.js';
import { changes, title, newsworthy } from './alerts.js';
import { newKeys, send } from './push.js';
import { judge, worthReading, sameStory } from './editor.js';
import { BACKUPS, pair, flip } from './backup.js';

const PUSH_HOSTS = /^(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
const KINDS = ['start', 'period', 'close', 'final', 'news', 'breaking', 'offbeat'], MAX_PHONES = 20, NEWS_EVERY = 60e3, SLOW_NEWS = 5 * 60e3; // the big leagues every minute, the rest every five
const FAST_NEWS = ['nba', 'nfl', 'nhl', 'mlb'], ALL_NEWS = ['nba', 'nfl', 'nhl', 'ncaaf', 'ncaam', 'mlb', 'wnba', 'intl', ...Object.keys(NEWS_ONLY)];
const name = l => (LEAGUES[l] || NEWS_ONLY[l]).n;
// The sports day runs on Eastern time and lasts past midnight, so roll over at 5 AM
const sportsDay = () => new Date(Date.now() - 5 * 36e5).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '');

export function cleanSub(b) {
  const u = new URL(b.endpoint);
  if (u.protocol !== 'https:' || !PUSH_HOSTS.test(u.hostname) || b.endpoint.length > 1000) throw new Error('Unknown push service');
  const p = String(b.keys?.p256dh || ''), a = String(b.keys?.auth || '');
  if (!/^[\w-]{80,100}=*$/.test(p) || !/^[\w-]{20,30}=*$/.test(a)) throw new Error('Bad keys');
  return { endpoint: b.endpoint, keys: { p256dh: p, auth: a },
    teams: [...new Set((b.teams || []).map(String))].filter(t => /^[a-z]+:\d+$/.test(t) && LEAGUES[t.split(':')[0]]).slice(0, 40),
    alerts: Object.fromEntries(KINDS.map(k => [k, b.alerts?.[k] !== false])) };
}

export class Watcher extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.kv = ctx.storage; }
  async keys() { let k = await this.kv.get('keys'); if (!k) { k = await newKeys(); await this.kv.put('keys', k); } return k; }
  async publicKey() { return (await this.keys()).pub; }
  async phones() { return [...await this.kv.list({ prefix: 'phone:' })]; }

  async subscribe(body, site) {
    const sub = cleanSub(body), id = 'phone:' + await digest(sub.endpoint), old = await this.kv.get(id);
    if (!old && (await this.phones()).length >= MAX_PHONES) throw new Error('Too many phones are signed up');
    await this.kv.put(id, sub); await this.kv.put('site', site);
    if (!old) await this.push(id, sub, { title: 'DemSports alerts are on', body: `Watching ${sub.teams.length} team${sub.teams.length === 1 ? '' : 's'} for you.`, url: './#following', tag: 'hello' });
    await this.wake(1000);
    return { ok: true };
  }
  async unsubscribe(endpoint) { await this.kv.delete('phone:' + await digest(String(endpoint))); return { ok: true }; }
  async test(endpoint) {
    const id = 'phone:' + await digest(String(endpoint)), sub = await this.kv.get(id);
    if (!sub) throw new Error('This phone is not signed up');
    const status = await this.push(id, sub, { title: 'Test alert', body: 'Alerts are working on this phone.', url: './#home', tag: 'test' });
    if (status >= 300) throw new Error('The push service answered ' + status);
    return { ok: true };
  }
  async status() { return { phones: (await this.phones()).length, nextCheck: await this.kv.getAlarm(), last: await this.kv.get('last') || null, today: await this.kv.get('count') || null, picks: await this.kv.get('picks') || [] }; }

  async wake(ms) { const at = await this.kv.getAlarm(); if (!at || at > Date.now() + ms || at < Date.now() - 6e4) await this.kv.setAlarm(Date.now() + ms); }
  async ensure() { if ((await this.phones()).length) await this.wake(NEWS_EVERY); } // cron safety net

  async push(id, sub, msg) {
    try {
      const st = await send(sub, msg, await this.keys(), await this.kv.get('site'));
      if (st === 404 || st === 410) await this.kv.delete(id); // the phone turned alerts off or removed the app
      return st;
    } catch { return 599; }
  }

  async alarm() {
    let wait = NEWS_EVERY; const last = { at: Date.now(), sent: 0, refused: 0, errors: [] };
    try { if (!(await this.phones()).length) return; wait = await this.look(last); }
    catch (e) { last.errors.push(String(e.message || e)); }
    await this.kv.put('last', last);
    if ((await this.phones()).length) await this.kv.setAlarm(Date.now() + wait);
  }

  async look(last) {
    // A backup numbers games its own way; use the number we already have for the same game
    const was = await this.kv.get('games') || {}, sameId = g => { const l = Object.entries(was).filter(([k, r]) => k.startsWith(g.lg + '-') && r.who).map(([k, r]) => ({ k, date: r.at, away: { id: r.who[0] }, home: { id: r.who[1] } })), m = pair(l, { date: g.date, away: g.away.id, home: g.home.id }); return m ? { ...flip(g, { away: m.away.id, home: m.home.id }), id: m.k.slice(g.lg.length + 1) } : g; };
    const phones = await this.phones(), wanted = new Set(phones.flatMap(([, p]) => p.teams)), lgs = [...new Set([...wanted].map(t => t.split(':')[0]))]; let down = false;
    const slowAt = await this.kv.get('slowAt') || 0, slow = Date.now() - slowAt >= SLOW_NEWS - 5000;
    const fetchAll = async kind => (await Promise.all((kind === 'board' ? lgs : slow ? [...new Set([...lgs, ...ALL_NEWS])] : FAST_NEWS).map(l => (kind === 'board' ? raw.board(l, sportsDay()) : raw.news(l)).catch(async e => { last.errors.push(`${kind} ${l}: ${e.message}`); if (kind === 'board') { down = true; return (await BACKUPS[l]?.board(sportsDay()).catch(() => []) ?? []).map(sameId); } return []; })))).flat();
    const queue = [], tell = (teams, kind, msg) => { for (const [id, p] of phones) if (p.alerts[kind] !== false && (!teams || teams.some(t => p.teams.includes(t))) && !queue.some(q => q[0] === id && q[2].tag === msg.tag)) queue.push([id, p, msg]); }; // null teams means everyone

    const now = {}, games = await fetchAll('board'); let live = 0, soonest = Infinity;
    for (const g of games) {
      const teams = [g.away, g.home].map(s => g.lg + ':' + s.id); if (!teams.some(t => wanted.has(t))) continue;
      const key = g.lg + '-' + g.id, { rec, out } = changes(was[key], g); now[key] = { ...rec, who: [g.away.id, g.home.id] };
      if (g.state === 'in') live++; if (g.state === 'pre' && !g.off) soonest = Math.min(soonest, new Date(g.date) - Date.now());
      for (const a of out) tell(teams, a.kind, { title: a.kind === 'start' ? title({ ...g, state: 'pre' }) : title(g), body: [a.text, a.kind === 'start' && g.tv ? 'on ' + (g.ch && !g.ch.all.length ? [g.ch.away[0], g.ch.home[0]].filter(Boolean).join(' or ') || g.tv.split(',')[0] : g.tv.split(',')[0]) : ''].filter(Boolean).join(' ') + (a.kind === 'start' && g.place ? '\n' + g.place : ''), url: './#game-' + key, tag: key + '-' + a.kind });
    }
    for (const k in was) if (!now[k] && Date.now() - new Date(was[k].at) < 2 * 864e5) now[k] = was[k];

    const newsAt = await this.kv.get('newsAt') || 0, checkNews = Date.now() - newsAt >= NEWS_EVERY - 5000, save = { games: now };
    if (checkNews) { save.newsAt = Date.now(); if (slow) save.slowAt = Date.now(); await this.readNews(await fetchAll('news'), phones, wanted, tell, save, last); }
    // Save first, so a crash can skip an alert but never repeat it
    await this.kv.put(save);
    const res = await Promise.all(queue.slice(0, 25).map(([id, p, m]) => this.push(id, p, m)));
    last.sent = res.filter(s => s < 300).length; last.refused = res.length - last.sent; if (last.refused) last.errors.push('push ' + res.filter(s => s >= 300).join());
    return live ? 20e3 : Math.max(20e3, Math.min(down ? 60e3 : NEWS_EVERY, soonest > 0 ? soonest : 30e3));
  }

  async readNews(all, phones, wanted, tell, save, last) {
    const list = [...new Map(all.map(a => [a.id, a])).values()]; if (!list.length) return; // the feed failed; keep the old starting point
    const seen = await this.kv.get('read'), first = !seen, age = a => Date.now() - new Date(a.at);
    const fresh = list.filter(a => first ? age(a) < 24 * 36e5 : !seen.includes(a.id) && age(a) < 6 * 36e5);
    save.read = [...new Set([...list.map(a => a.id), ...(seen || [])])].slice(0, 2000);
    const teamNews = () => { if (!first) for (const a of fresh.filter(newsworthy).filter(a => a.teams.some(t => wanted.has(a.lg + ':' + t))))
      tell(a.teams.map(t => a.lg + ':' + t), 'news', { title: name(a.lg) + ' news', body: a.head, url: './#team-' + a.lg + '-' + a.teams.find(t => wanted.has(a.lg + ':' + t)), tag: 'news-' + a.id }); };
    if (!phones.some(([, p]) => p.alerts.breaking !== false || p.alerts.offbeat !== false)) return teamNews();
    const read = fresh.filter(worthReading).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, first ? 60 : 40); if (!read.length) return teamNews();
    const day = sportsDay(), old = await this.kv.get('count'), count = old?.day === day ? old : { day, breaking: 0, offbeat: 0, reads: 0 };
    count.reads++; const { kinds, topics, error } = await judge(this.env.AI, read); if (error) last.errors.push(error);
    const told = (await this.kv.get('told') || []).filter(t => Date.now() - t.at < 36 * 36e5);
    for (let i = read.length - 1; i >= 0; i--) { const a = read[i], k = kinds[i], story = { head: a.head, topic: topics[i], at: Date.now() }; if (first || !k) continue; // oldest first, so a follow-up is the one skipped
      if (k === 'breaking' && story.topic && told.some(t => sameStory(t, story))) { kinds[i] = 'repeat'; continue; }
      if (k === 'breaking') told.push(story); count[k]++;
      tell(null, k, { title: k === 'breaking' ? 'Breaking: ' + name(a.lg) : 'Kinda, sorta sports', body: a.head, url: './#news', tag: 'news-' + a.id }); }
    save.told = told; teamNews(); // after breaking, so big news about your team arrives as breaking
    save.count = count; save.picks = [...read.map((a, i) => ({ kind: kinds[i] || 'neither', lg: a.lg, head: a.head })), ...(await this.kv.get('picks') || [])].slice(0, 60);
  }
}
const digest = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
