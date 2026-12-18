import { NextResponse } from 'next/server';
import { GEO_UA, nominatimUrl, OSRM_PROFILES, osrmUrl, parseNominatim, parseOsrm, validLatLng, type GeoHit, type RouteLine } from '@/lib/transit/geo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* Keyless map data for MISSION, called from this server so requests carry a proper User-Agent and
 * are cached:
 *   GET ?q=<place or address>                      → { hits }  OpenStreetMap Nominatim, max 1 request/s
 *   GET ?route=foot|bike|car&from=lat,lng&to=lat,lng → RouteLine OSRM (routing.openstreetmap.de) */

const cache = new Map<string, { at: number; ttl: number; data: unknown }>();
const DAY = 86_400_000;
function cached<T>(key: string): T | undefined {
  const c = cache.get(key);
  if (c && Date.now() - c.at < c.ttl) return c.data as T;
  cache.delete(key);
  return undefined;
}
function store(key: string, ttl: number, data: unknown) {
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), ttl, data });
}

// Nominatim usage policy: no more than one request per second from this app.
let gate: Promise<unknown> = Promise.resolve();
let last = 0;
function oncePerSecond<T>(fn: () => Promise<T>): Promise<T> {
  const run = gate.then(async () => {
    const wait = last + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    return fn();
  });
  gate = run.catch(() => undefined);
  return run;
}

async function upstream(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { 'User-Agent': GEO_UA, Accept: 'application/json', 'Accept-Encoding': 'gzip' }, signal: AbortSignal.timeout(12_000) });
  const j = await r.json().catch(() => null);
  if (!r.ok && !(j && typeof j === 'object' && 'code' in j)) throw new Error(`upstream HTTP ${r.status}`);
  return j;
}

const point = (v: string | null) => {
  const m = v?.match(/^(-?\d{1,2}(?:\.\d{1,7})?),(-?\d{1,3}(?:\.\d{1,7})?)$/);
  if (!m) return null;
  const p = { lat: +m[1], lng: +m[2] };
  return validLatLng(p) ? p : null;
};

export async function GET(req: Request) {
  const origin = req.headers.get('origin');
  const host = req.headers.get('host');
  if (origin && host && new URL(origin).host !== host) return NextResponse.json({ error: 'cross-origin request refused' }, { status: 403 });
  const u = new URL(req.url);
  const q = u.searchParams.get('q');
  const route = u.searchParams.get('route');

  if (q !== null) {
    const query = q.trim();
    if (!query || query.length > 200) return NextResponse.json({ error: 'q must be 1–200 characters' }, { status: 400 });
    const key = `q:${query.toLowerCase()}`;
    const hit = cached<GeoHit[]>(key);
    if (hit) return NextResponse.json({ hits: hit });
    try {
      const hits = parseNominatim(await oncePerSecond(() => upstream(nominatimUrl(query))));
      store(key, 7 * DAY, hits);
      return NextResponse.json({ hits });
    } catch (e) {
      return NextResponse.json({ error: `Nominatim unreachable: ${(e as Error).message}` }, { status: 502 });
    }
  }

  if (route !== null) {
    const a = point(u.searchParams.get('from')), b = point(u.searchParams.get('to'));
    if (!(OSRM_PROFILES as readonly string[]).includes(route) || !a || !b) return NextResponse.json({ error: 'route=foot|bike|car&from=lat,lng&to=lat,lng' }, { status: 400 });
    const key = `r:${route}:${a.lat},${a.lng};${b.lat},${b.lng}`;
    const hit = cached<RouteLine>(key);
    if (hit) return NextResponse.json(hit);
    try {
      const line = parseOsrm(await upstream(osrmUrl(route as (typeof OSRM_PROFILES)[number], a, b)));
      store(key, DAY, line);
      return NextResponse.json(line);
    } catch (e) {
      return NextResponse.json({ error: `OSRM: ${(e as Error).message}` }, { status: 502 });
    }
  }

  return NextResponse.json({ error: 'use ?q= or ?route=' }, { status: 400 });
}
