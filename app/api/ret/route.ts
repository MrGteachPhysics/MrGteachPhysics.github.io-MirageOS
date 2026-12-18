import { NextResponse } from 'next/server';
import { OVAPI_BASE, OVAPI_PATH, OVAPI_UA, searchIndex } from '@/lib/transit/ovapi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* Server-side OVAPI proxy: browsers can't call v0.ovapi.nl (no CORS headers, and its HTTPS
 * certificate doesn't match the name, so https pages can't reach it at all).
 *   GET ?path=/tpc/31001234,31001235     passes per timing point (or /stopareacode/<code>)
 *   GET ?search=leuvehaven               stop areas matching a name (index cached for 12 h)
 * Only the two documented path shapes are forwarded. Answers are cached 15 s, so several tabs
 * or a fast refresh never hit OVAPI more than four times a minute per stop. */

const cache = new Map<string, { at: number; body: unknown }>();
const TTL = 15_000;
const INDEX_TTL = 12 * 3600_000;

// v0.ovapi.nl's HTTPS certificate is issued for another name (de.ovapi.nl), so HTTPS fails and
// OVAPI's documented http:// address is what works. HTTPS is still tried first; after it fails,
// it is skipped for an hour. The data is public and read-only.
let httpsDownUntil = 0;

async function ovapi(path: string, ttl: number): Promise<unknown> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttl) return hit.body;
  let lastErr: Error | null = null;
  const http = OVAPI_BASE.replace('https:', 'http:');
  for (const base of Date.now() < httpsDownUntil ? [http] : [OVAPI_BASE, http]) {
    try {
      const r = await fetch(`${base}${path}`, {
        headers: { 'user-agent': OVAPI_UA, accept: 'application/json', 'accept-encoding': 'gzip' },
        signal: AbortSignal.timeout(path === '/stopareacode/' ? 30_000 : 8_000),
        cache: 'no-store',
      });
      if (r.status === 404) { const e = new Error('unknown code'); (e as Error & { status: number }).status = 404; throw e; }
      if (!r.ok) throw new Error(`OVAPI HTTP ${r.status}`);
      const body = await r.json();
      cache.set(path, { at: Date.now(), body });
      if (cache.size > 200) cache.delete(cache.keys().next().value!);
      return body;
    } catch (e) {
      if ((e as { status?: number }).status === 404) throw e;
      if (base === OVAPI_BASE) httpsDownUntil = Date.now() + 3600_000;
      lastErr = e as Error;
    }
  }
  throw lastErr ?? new Error('OVAPI unreachable');
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const search = u.searchParams.get('search');
  try {
    if (search !== null) {
      const q = search.trim().slice(0, 60);
      if (q.length < 2) return NextResponse.json({ hits: [] });
      return NextResponse.json({ hits: searchIndex(await ovapi('/stopareacode/', INDEX_TTL), q) });
    }
    const path = u.searchParams.get('path') ?? '';
    if (!OVAPI_PATH.test(path)) return NextResponse.json({ error: 'path must be /tpc/<codes> or /stopareacode/<codes>' }, { status: 400 });
    return NextResponse.json(await ovapi(path, path === '/stopareacode/' ? INDEX_TTL : TTL));
  } catch (e) {
    const status = (e as { status?: number }).status === 404 ? 404 : 502;
    return NextResponse.json({ error: status === 404 ? 'OVAPI does not know this code' : `OVAPI unreachable: ${(e as Error).message}` }, { status });
  }
}
