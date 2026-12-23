// Small server for DemSports. Cloudflare serves the app's files; this answers /espn/* by fetching
// the same path from the sports feed. It is read-only and limited to the feeds the app uses.
import { Watcher } from './watcher.js';
import { feed } from './api.js';
import { altUrl } from './backup.js';
export { Watcher };
const PATH = /^\/apis\/(site\/v2\/sports\/[a-z]+\/[a-z0-9.-]+\/(scoreboard|summary|news|injuries|rankings|teams(\/\d+(\/schedule)?)?)|v2\/sports\/[a-z]+\/[a-z0-9.-]+\/standings)$/;
const keepFor = p => /scoreboard|summary/.test(p) ? 10 : /news|teams\/\d+$/.test(p) ? 60 : 300;
const fail = (status, error) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });

// Lock screen alert sign-up. Only this app's own pages may change anything.
async function alerts(req, u, env) {
  const w = env.WATCHER.getByName('main'), what = u.pathname.slice(6), json = o => Response.json(o, { headers: { 'cache-control': 'no-store' } });
  try {
    if (req.method === 'GET' && what === 'key') return json({ key: await w.publicKey() });
    if (req.method === 'GET' && what === 'status') return json(await w.status());
    if (req.method !== 'POST' || req.headers.get('origin') !== u.origin) return fail(404, 'Not found');
    const text = await req.text(); if (text.length > 8000) return fail(413, 'Too much data');
    const body = JSON.parse(text);
    if (what === 'subscribe') return json(await w.subscribe(body, u.origin));
    if (what === 'unsubscribe') return json(await w.unsubscribe(body.endpoint));
    if (what === 'test') return json(await w.test(body.endpoint));
    return fail(404, 'Not found');
  } catch (e) { return fail(400, String(e.message || 'That did not work').slice(0, 120)); }
}

export default {
  async scheduled(ev, env) { await env.WATCHER.getByName('main').ensure(); },
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname.startsWith('/push/')) return alerts(req, u, env);
    if (u.pathname.startsWith('/alt/')) { // backup sources, only the ones listed in backup.js
      const to = req.method === 'GET' && altUrl(u.pathname.slice(5)); if (!to) return fail(404, 'Not a DemSports feed');
      try { const r = await fetch(to.url, { headers: { 'user-agent': 'DemSports personal scores app' }, signal: AbortSignal.timeout(10000), cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': to.keep, '300-599': 0 } } });
        return r.ok ? new Response(r.body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=' + Math.min(to.keep, 60) } }) : fail(502, 'The backup answered ' + r.status);
      } catch { return fail(504, 'The backup did not answer'); }
    }
    if (!u.pathname.startsWith('/espn/')) return new Response('Not found', { status: 404 });
    const path = u.pathname.slice(5);
    if (req.method !== 'GET' || !PATH.test(path)) return fail(404, 'Not a DemSports feed');
    const ttl = keepFor(path);
    try {
      const r = await feed(path + u.search, { cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': ttl, '300-599': 0 } } });
      if (!r.ok) return fail(502, 'The sports feed answered ' + r.status);
      return new Response(r.body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=' + Math.min(ttl, 10) } });
    } catch { return fail(504, 'The sports feed did not answer'); }
  },
};
