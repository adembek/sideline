// Small server for DemSports. Cloudflare serves the app's files; this answers /espn/* by fetching
// the same path from the sports feed. It is read-only and limited to the feeds the app uses.
const FEED = 'https://site.api.espn.com';
const PATH = /^\/apis\/(site\/v2\/sports\/[a-z]+\/[a-z0-9.-]+\/(scoreboard|summary|news|injuries|rankings|teams(\/\d+(\/schedule)?)?)|v2\/sports\/[a-z]+\/[a-z0-9.-]+\/standings)$/;
const keepFor = p => /scoreboard|summary/.test(p) ? 10 : /news|teams\/\d+$/.test(p) ? 60 : 300;
const fail = (status, error) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });

export default {
  async fetch(req) {
    const u = new URL(req.url);
    if (!u.pathname.startsWith('/espn/')) return new Response('Not found', { status: 404 });
    const path = u.pathname.slice(5);
    if (req.method !== 'GET' || !PATH.test(path)) return fail(404, 'Not a DemSports feed');
    const ttl = keepFor(path);
    try {
      const r = await fetch(FEED + path + u.search, {
        headers: { accept: 'application/json', 'user-agent': 'DemSports personal scores app' },
        signal: AbortSignal.timeout(10000), cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': ttl, '300-599': 0 } },
      });
      if (!r.ok) return fail(502, 'The sports feed answered ' + r.status);
      return new Response(r.body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=' + Math.min(ttl, 10) } });
    } catch { return fail(504, 'The sports feed did not answer'); }
  },
};
