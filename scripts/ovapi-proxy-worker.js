/**
 * OVAPI CORS proxy for the hosted (GitHub Pages) copy of SHADOW // MISSION.
 *
 * Browsers cannot call https://v0.ovapi.nl directly (it sends no CORS headers),
 * and GitHub Pages has no server. Deploy this file as a Cloudflare Worker
 * (free plan is plenty), then put its URL in MISSION → CONFIG → OVAPI PROXY URL,
 * or in the repo variable OVAPI_PROXY_URL before the Pages build.
 *
 *   npx wrangler deploy scripts/ovapi-proxy-worker.js --name ovapi-proxy --compatibility-date 2026-12-01
 *
 * It forwards only the two read-only endpoints MISSION uses:
 *   /tpc/<code>[,<code>…][/departures]     /stopareacode/[<code>[,<code>…]]
 * Everything else gets 404. Responses are cached at the edge for 15 s (passes)
 * or 12 h (the stop index). Per the GOVI licence, nothing is stored longer than
 * 30 minutes except the static stop index.
 *
 * Set ALLOW_ORIGIN (a Worker variable) to your Pages origin, for example
 * https://mrgteachphysics.github.io, to stop other sites from using your proxy.
 */

// OVAPI's documented address is plain http: the HTTPS certificate on v0.ovapi.nl is issued for
// another name (de.ovapi.nl), so an https fetch fails. The worker serves it to the page over https.
const UPSTREAM = 'http://v0.ovapi.nl';
const PATH = /^\/(?:tpc|stopareacode)\/(?:[A-Za-z0-9_-]{1,24}(?:,[A-Za-z0-9_-]{1,24}){0,11}(?:\/departures)?)?$/;
const UA = 'shadow-os-mission/0.1 (personal departure board)';

export default {
  async fetch(request, env, ctx) {
    const allow = (env && env.ALLOW_ORIGIN) || '*';
    const cors = {
      'Access-Control-Allow-Origin': allow,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return new Response('method not allowed', { status: 405, headers: cors });

    const origin = request.headers.get('Origin');
    if (allow !== '*' && origin && origin !== allow) return new Response('forbidden', { status: 403, headers: cors });

    const url = new URL(request.url);
    if (!PATH.test(url.pathname)) return new Response('not found', { status: 404, headers: cors });

    const index = url.pathname === '/stopareacode/';
    const ttl = index ? 43200 : 15;
    const cache = caches.default;
    const key = new Request(UPSTREAM + url.pathname, { method: 'GET' });
    let res = await cache.match(key);
    if (!res) {
      const up = await fetch(UPSTREAM + url.pathname, {
        headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip', Accept: 'application/json' },
      });
      if (!up.ok) return new Response(`ovapi ${up.status}`, { status: up.status === 404 ? 404 : 502, headers: cors });
      res = new Response(up.body, {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${ttl}` },
      });
      ctx.waitUntil(cache.put(key, res.clone()));
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
};
