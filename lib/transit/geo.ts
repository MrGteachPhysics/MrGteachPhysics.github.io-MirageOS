/* Free map stack for MISSION: OpenStreetMap data, no keys.
 *   Nominatim (nominatim.openstreetmap.org)  place name / address → coordinates. Max 1 request a
 *                                            second, no search-as-you-type, results may be cached.
 *   OSRM on FOSSGIS (routing.openstreetmap.de) road / foot / bike route lines and travel times.
 * OSRM has no public transport, so rides are drawn on roads (bus, coach) or as straight lines
 * between stops (tram, metro, train, ferry). Stop coordinates come from the RET stops you saved
 * (OVAPI), home and other places from Nominatim, cached in systems/transit/transit.yaml.
 * Pure helpers + fetchers usable from the browser and from app/api/geo. */
import { GENERIC_PLACE } from './parse';
import { hasOnward } from './schedule';
import type { GeoPlace, LatLng, Leg, Mode, TransitProfile, Trip } from './types';

export const NOMINATIM = 'https://nominatim.openstreetmap.org';
export const OSRM = 'https://routing.openstreetmap.de';
export const GEO_UA = 'shadow-os-mission/0.1 (personal transit planner)';
/** Bias searches to the Rotterdam / South Holland area without excluding elsewhere. */
const VIEWBOX = '3.8,52.3,5.0,51.6';

export type RouteProfile = 'foot' | 'bike' | 'car' | 'line';
export const OSRM_PROFILES = ['foot', 'bike', 'car'] as const;

export interface GeoHit { label: string; lat: number; lng: number; kind: string }
export interface RouteLine { pts: LatLng[]; distanceM: number; min: number }

/* ---------- URLs and parsing ---------- */

export function nominatimUrl(q: string): string {
  const p = new URLSearchParams({ q, format: 'jsonv2', limit: '5', viewbox: VIEWBOX, bounded: '0', 'accept-language': 'en' });
  return `${NOMINATIM}/search?${p.toString()}`;
}

export function parseNominatim(json: unknown): GeoHit[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((r: Record<string, unknown>) => {
    const lat = Number(r.lat), lng = Number(r.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    return [{ label: String(r.display_name ?? ''), lat, lng, kind: [r.category ?? r.class, r.type].filter(Boolean).join(':') }];
  });
}

const TRANSIT_KIND = /^(railway:(station|halt|tram_stop|subway_entrance|stop)|public_transport:(station|stop_position|platform|stop_area)|highway:bus_stop|amenity:(bus_station|ferry_terminal))$/;
/** The hit to use for a waypoint: Nominatim's best match, unless a station or stop of the same name
 *  lies close to it ("Leuvehaven" → the metro station, not the harbour basin next to it). */
export function bestHit(hits: GeoHit[]): GeoHit | undefined {
  const top = hits[0];
  if (!top || TRANSIT_KIND.test(top.kind)) return top;
  const station = hits.find((h) => TRANSIT_KIND.test(h.kind));
  return station && haversineM(top, station) < 2000 ? station : top;
}

/** "Leuvehaven, Stadsdriehoek, Rotterdam, Zuid-Holland, Nederland, 3011 EA" → first three parts. */
export const shortLabel = (label: string) => label.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 3).join(', ');

export const validLatLng = (p: LatLng) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
const c6 = (n: number) => +n.toFixed(6);

export function osrmUrl(profile: Exclude<RouteProfile, 'line'>, a: LatLng, b: LatLng): string {
  // Long hops (the coach to Cologne) get a simplified line: thousands of points add nothing at that zoom.
  const overview = haversineM(a, b) > 30_000 ? 'simplified' : 'full';
  return `${OSRM}/routed-${profile}/route/v1/driving/${c6(a.lng)},${c6(a.lat)};${c6(b.lng)},${c6(b.lat)}?overview=${overview}&geometries=geojson&alternatives=false&steps=false`;
}

export function parseOsrm(json: unknown): RouteLine {
  const j = json as { code?: string; message?: string; routes?: { distance: number; duration: number; geometry?: { coordinates?: [number, number][] } }[] };
  if (j?.code !== 'Ok' || !j.routes?.length) throw new Error(j?.message || `OSRM: ${j?.code ?? 'no route'}`);
  const r = j.routes[0];
  const pts = (r.geometry?.coordinates ?? []).map(([lng, lat]) => ({ lat, lng }));
  return { pts, distanceM: Math.round(r.distance), min: Math.max(1, Math.round(r.duration / 60)) };
}

export function haversineM(a: LatLng, b: LatLng): number {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${Math.round(m)} m`);

/* ---------- places: which coordinates a trip's waypoints have ---------- */

export const placeKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
const normName = (s: string) => placeKey(s).replace(/^(rotterdam|den haag|schiedam|capelle a\/d ijssel)\s*,\s*/, '').replace(/[^\p{L}\p{N} ]/gu, '');

export type PlaceSource = 'home' | 'stop' | 'osm';
export interface Located { at: LatLng; src: PlaceSource; label?: string }

export const isGenericPlace = (p: string) => !p.trim() || GENERIC_PLACE.test(p) || / exit$/i.test(p);
export const isHome = (p: string) => /^home$/i.test(p.trim());

/** The cached geocode for a name, matched case-insensitively. */
export function cachedPlace(profile: TransitProfile, name: string): GeoPlace | undefined {
  return profile.places[placeKey(name)];
}

/** Coordinates for a waypoint name: home (via its address), a saved RET stop, or a cached search. */
export function locate(name: string, profile: TransitProfile, stopId?: string): Located | null {
  if (isHome(name)) {
    const p = profile.home ? cachedPlace(profile, profile.home) : undefined;
    return p ? { at: { lat: p.lat, lng: p.lng }, src: 'home', label: p.label } : null;
  }
  if (stopId) {
    const s = profile.stops.find((x) => x.id === stopId && x.lat !== undefined && x.lng !== undefined);
    if (s) return { at: { lat: s.lat!, lng: s.lng! }, src: 'stop', label: s.name };
  }
  const n = normName(name);
  if (n) {
    const s = profile.stops.find((x) => x.lat !== undefined && x.lng !== undefined && normName(x.name) === n);
    if (s) return { at: { lat: s.lat!, lng: s.lng! }, src: 'stop', label: s.name };
  }
  const p = cachedPlace(profile, name);
  return p ? { at: { lat: p.lat, lng: p.lng }, src: 'osm', label: p.label } : null;
}

/** Which OSRM profile draws a stretch of legs: walking, cycling, road (bus, coach, car), or a straight
 *  line between stops for rail and ferries (OSRM does not know their tracks). */
export function profileFor(modes: Mode[]): RouteProfile {
  const rides = modes.filter((m) => m !== 'walk' && m !== 'transfer');
  if (!rides.length) return 'foot';
  if (rides.every((m) => m === 'bike')) return 'bike';
  if (rides.some((m) => m === 'bus' || m === 'coach' || m === 'car')) return 'car';
  return 'line';
}

export interface ChainPoint { name: string; legId?: string; stopId?: string; onward?: boolean; loc: Located | null; generic: boolean }
export interface ChainSeg {
  key: string; // profile + coordinates: the route cache key
  from: number; // index into points
  to: number;
  legIds: string[];
  modes: Mode[];
  profile: RouteProfile;
  a: LatLng;
  b: LatLng;
  onward: boolean;
}

/** The trip as points with coordinates (where known) and the stretches between known points.
 *  Generic ends ("Bus stop", "Metro exit") without a saved stop are skipped: the stretch around them
 *  is drawn as one segment. */
export function buildChain(trip: Trip, profile: TransitProfile): { points: ChainPoint[]; segs: ChainSeg[]; missing: string[] } {
  const points: ChainPoint[] = [{ name: trip.origin, loc: locate(trip.origin, profile), generic: false }];
  const legs = trip.legs.filter((l) => l.mode !== 'transfer');
  legs.forEach((l, i) => {
    // The next ride's boarding stop can be pinned to a saved RET stop (leg.stop): this point is there.
    const next = legs[i + 1];
    const name = l.to;
    points.push({ name, legId: l.id, stopId: next?.stop, loc: locate(name, profile, next?.stop), generic: isGenericPlace(name) });
  });
  if (hasOnward(trip) && placeKey(points[points.length - 1].name) !== placeKey(trip.destination)) {
    points.push({ name: trip.destination, onward: true, loc: locate(trip.destination, profile), generic: false });
  }
  const segs: ChainSeg[] = [];
  let last = points[0].loc ? 0 : -1;
  for (let i = 1; i < points.length; i++) {
    if (!points[i].loc) continue;
    if (last >= 0) {
      const legIds = points.slice(last + 1, i + 1).map((p) => p.legId).filter((x): x is string => !!x);
      const modes: Mode[] = points[i].onward ? ['transit'] : legIds.map((id) => legs.find((l) => l.id === id)!.mode);
      const prof = points[i].onward ? 'line' : profileFor(modes);
      const a = points[last].loc!.at, b = points[i].loc!.at;
      segs.push({ key: `${prof}:${c6(a.lat)},${c6(a.lng)};${c6(b.lat)},${c6(b.lng)}`, from: last, to: i, legIds, modes, profile: prof, a, b, onward: !!points[i].onward });
    }
    last = i;
  }
  const missing = [...new Set(points.filter((p) => !p.loc && !p.generic && !(isHome(p.name) && !profile.home)).map((p) => (isHome(p.name) ? profile.home : p.name)))];
  return { points, segs, missing };
}

/** Walk, bike and car legs whose whole stretch was routed: OSRM's time can replace the guess. */
export function timedLegs(segs: ChainSeg[], lines: Record<string, RouteLine | undefined>, legs: Leg[]): { legId: string; min: number; was: number }[] {
  const out: { legId: string; min: number; was: number }[] = [];
  for (const s of segs) {
    const r = lines[s.key];
    if (!r || s.legIds.length !== 1) continue;
    const leg = legs.find((l) => l.id === s.legIds[0]);
    if (!leg || !(leg.mode === 'walk' || leg.mode === 'bike' || leg.mode === 'car')) continue;
    if (r.min !== leg.min) out.push({ legId: leg.id, min: r.min, was: leg.min });
  }
  return out;
}

/* ---------- fetching: local server (cache + User-Agent + 1 req/s) or straight from the browser ---------- */

export interface GeoRoute { server: boolean }

let lastDirect = 0;
let directChain: Promise<unknown> = Promise.resolve();
/** Nominatim's policy: at most one request per second, from this page. */
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = directChain.then(async () => {
    const wait = lastDirect + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastDirect = Date.now();
    return fn();
  });
  directChain = run.catch(() => undefined);
  return run;
}

const memo = new Map<string, Promise<unknown>>();

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const r = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error((j as { error?: string; message?: string })?.error ?? (j as { message?: string })?.message ?? `HTTP ${r.status}`);
  return j;
}

export async function geocode(q: string, via: GeoRoute, signal?: AbortSignal): Promise<GeoHit[]> {
  const query = q.trim().slice(0, 200);
  if (!query) return [];
  const key = `q:${placeKey(query)}`;
  if (!memo.has(key)) {
    const p = via.server
      ? getJson(`/api/geo?q=${encodeURIComponent(query)}`, signal).then((j) => (j as { hits: GeoHit[] }).hits)
      : throttled(() => getJson(nominatimUrl(query), signal)).then(parseNominatim);
    memo.set(key, p);
    p.catch(() => memo.delete(key));
  }
  return memo.get(key) as Promise<GeoHit[]>;
}

export async function routeLine(profile: Exclude<RouteProfile, 'line'>, a: LatLng, b: LatLng, via: GeoRoute, signal?: AbortSignal): Promise<RouteLine> {
  const key = `r:${profile}:${c6(a.lat)},${c6(a.lng)};${c6(b.lat)},${c6(b.lng)}`;
  if (!memo.has(key)) {
    const p = via.server
      ? getJson(`/api/geo?route=${profile}&from=${c6(a.lat)},${c6(a.lng)}&to=${c6(b.lat)},${c6(b.lng)}`, signal) as Promise<RouteLine>
      : getJson(osrmUrl(profile, a, b), signal).then(parseOsrm);
    memo.set(key, p);
    p.catch(() => memo.delete(key));
  }
  return memo.get(key) as Promise<RouteLine>;
}

/** A straight line between stops (rail, ferry, onward hops), with a rough time-free distance. */
export function straightLine(a: LatLng, b: LatLng): RouteLine {
  return { pts: [a, b], distanceM: Math.round(haversineM(a, b)), min: 0 };
}
