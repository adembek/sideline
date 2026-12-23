// The part that runs when the app is closed: watches followed teams and sends lock screen alerts.
// One instance serves this whole (family-sized) app. It wakes itself with an alarm.
import { DurableObject } from 'cloudflare:workers';
import { raw, LEAGUES } from './api.js';
import { changes, title, newsworthy } from './alerts.js';
import { newKeys, send } from './push.js';

const PUSH_HOSTS = /^(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
const KINDS = ['start', 'period', 'close', 'final', 'news'], MAX_PHONES = 20, NEWS_EVERY = 5 * 60e3;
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
  async status() { return { phones: (await this.phones()).length, nextCheck: await this.kv.getAlarm(), last: await this.kv.get('last') || null }; }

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
    const phones = await this.phones(), wanted = new Set(phones.flatMap(([, p]) => p.teams)), lgs = [...new Set([...wanted].map(t => t.split(':')[0]))];
    const fetchAll = async kind => (await Promise.all(lgs.map(l => (kind === 'board' ? raw.board(l, sportsDay()) : raw.news(l)).catch(e => { last.errors.push(`${kind} ${l}: ${e.message}`); return []; })))).flat();
    const queue = [], tell = (teams, kind, msg) => { for (const [id, p] of phones) if (p.alerts[kind] && teams.some(t => p.teams.includes(t))) queue.push([id, p, msg]); };

    const was = await this.kv.get('games') || {}, now = {}, games = await fetchAll('board'); let live = 0, soonest = Infinity;
    for (const g of games) {
      const teams = [g.away, g.home].map(s => g.lg + ':' + s.id); if (!teams.some(t => wanted.has(t))) continue;
      const key = g.lg + '-' + g.id, { rec, out } = changes(was[key], g); now[key] = rec;
      if (g.state === 'in') live++; if (g.state === 'pre' && !g.off) soonest = Math.min(soonest, new Date(g.date) - Date.now());
      for (const a of out) tell(teams, a.kind, { title: title(g), body: [a.text, a.kind === 'start' && g.tv ? 'on ' + g.tv.split(',')[0] : ''].filter(Boolean).join(' '), url: './#game-' + key, tag: key + '-' + a.kind });
    }
    for (const k in was) if (!now[k] && Date.now() - new Date(was[k].at) < 2 * 864e5) now[k] = was[k];

    let seen = await this.kv.get('news'), newsAt = await this.kv.get('newsAt') || 0; const checkNews = Date.now() - newsAt >= NEWS_EVERY - 5000;
    if (checkNews) {
      const list = (await fetchAll('news')).filter(newsworthy), fresh = [];
      for (const a of list) { if (seen && !seen.includes(a.id) && Date.now() - new Date(a.at) < 3 * 36e5) fresh.push(a); }
      const uniq = [...new Map(fresh.map(a => [a.id, a])).values()].filter(a => a.teams.some(t => wanted.has(a.lg + ':' + t))).slice(0, 5);
      for (const a of uniq) tell(a.teams.map(t => a.lg + ':' + t), 'news', { title: LEAGUES[a.lg].n + ' news', body: a.head, url: './#team-' + a.lg + '-' + a.teams.find(t => wanted.has(a.lg + ':' + t)), tag: 'news-' + a.id });
      // An empty answer means the feed failed, so don't treat it as the starting point
      if (list.length) seen = [...new Set([...list.map(a => a.id), ...(seen || [])])].slice(0, 400);
    }
    // Save first, so a crash can skip an alert but never repeat it
    const save = { games: now }; if (checkNews) { save.newsAt = Date.now(); if (seen) save.news = seen; }
    await this.kv.put(save);
    const res = await Promise.all(queue.slice(0, 30).map(([id, p, m]) => this.push(id, p, m)));
    last.sent = res.filter(s => s < 300).length; last.refused = res.length - last.sent; if (last.refused) last.errors.push('push ' + res.filter(s => s >= 300).join());
    return live ? 20e3 : Math.max(20e3, Math.min(NEWS_EVERY, soonest > 0 ? soonest : 30e3));
  }
}
const digest = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
