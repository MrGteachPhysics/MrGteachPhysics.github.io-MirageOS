/* Real timetables: journey planning with Transitous (https://transitous.org), a free, community-run
 * MOTIS router over open GTFS feeds. In the Netherlands that is the OpenOV feed (RET metro, tram and
 * bus, NS, Arriva, …) plus GTFS-RT delays close to departure. No key; CORS is open, so the browser
 * asks it directly, on the local server and on GitHub Pages alike.
 *
 * Here: build the query from a Trip, read the answer into itineraries, pick the one that fits the
 * plan, and turn it into the Trip's legs (fixed departures, lines, real stop names). Pure except
 * planItineraries(), which fetches. */
import { hasOnward } from './schedule';
import { locate, placeKey } from './geo';
import { fromMin, isoDay, toMin, uid } from './parse';
import { isRide, type GeoPlace, type LatLng, type Leg, type Mode, type TransitProfile, type Trip } from './types';

export const TRANSITOUS = 'https://api.transitous.org';
const MIN = 60000;

export interface ItinLeg {
  mode: Mode;
  line?: string;
  headsign?: string;
  agency?: string;
  from: string;
  to: string;
  fromAt: LatLng;
  toAt: LatLng;
  start: number; // epoch ms (expected, real time when known)
  end: number;
  delay: number; // minutes, expected − scheduled departure
  realTime: boolean;
  track?: string;
}

export interface Itinerary {
  id: string;
  start: number;
  end: number;
  transfers: number;
  legs: ItinLeg[];
  realTime: boolean;
}

/** What to plan: from where, to where, around when, and which of the trip's legs the result replaces. */
export interface TimetableQuery {
  from: string;
  to: string;
  fromAt: LatLng | null;
  toAt: LatLng | null;
  /** epoch ms: departure (arriveBy=false) or arrival (arriveBy=true) */
  time: number;
  arriveBy: boolean;
  /** latest acceptable door time (the trip's LEAVE BY), if any */
  leaveBy: number | null;
  /** latest acceptable arrival, if any */
  deadline: number | null;
  /** legs kept after the planned part (e.g. the 07:50 coach the plan must catch) */
  keepFrom: number;
  why: string;
}

const MODE_MAP: Record<string, Mode> = {
  WALK: 'walk', BIKE: 'bike', CAR: 'car', BUS: 'bus', TRAM: 'tram', SUBWAY: 'metro', METRO: 'metro', FERRY: 'ferry',
  COACH: 'coach', RAIL: 'train', HIGHSPEED_RAIL: 'train', LONG_DISTANCE: 'train', NIGHT_RAIL: 'train', REGIONAL_RAIL: 'train',
  REGIONAL_FAST_RAIL: 'train', SUBURBAN: 'train', FUNICULAR: 'transit', AERIAL_LIFT: 'transit', OTHER: 'transit',
};

const ll = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
const dayAt = (date: string, hhmm: string) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d).getTime() + toMin(hhmm) * MIN; };
export const hhmm = (ms: number) => fromMin(new Date(ms).getHours() * 60 + new Date(ms).getMinutes());

/** Which part of the trip to plan with real departures.
 *  1. A fixed ride you named with a real boarding place ("FlixBus at 07:50 from Leuvehaven"): plan
 *     Home → that place, arriving `margin` minutes before it leaves, and keep that ride and what follows.
 *  2. Otherwise plan Home → where the legs end (or the final destination when `to` asks for it). */
export function timetableQuery(trip: Trip, profile: TransitProfile, opts: { to?: 'auto' | 'reach' | 'destination'; margin?: number; now?: number } = {}): TimetableQuery {
  const margin = opts.margin ?? 5;
  const to = opts.to ?? 'auto';
  const leaveBy = trip.leaveBy ? dayAt(trip.date, trip.leaveBy) : null;
  const fromAt = locate(trip.origin, profile)?.at ?? null;
  const k = to === 'auto' ? trip.legs.findIndex((l, i) => i > 0 && isRide(l.mode) && !!l.at && l.src !== 'ov' && !!l.from && !/stop$|station$|^stop$|^pier$/i.test(l.from)) : -1;
  if (k > 0) {
    const fixed = trip.legs[k];
    let dep = dayAt(trip.date, fixed.at!);
    if (leaveBy && dep < leaveBy - 6 * 60 * MIN) dep += 24 * 60 * MIN;
    const deadline = dep - margin * MIN;
    return {
      from: trip.origin, to: fixed.from, fromAt, toAt: locate(fixed.from, profile)?.at ?? null,
      time: deadline, arriveBy: true, leaveBy, deadline, keepFrom: k,
      why: `to ${fixed.from} by ${hhmm(deadline)} for the ${fixed.at} ${fixed.mode}${fixed.line ? ` ${fixed.line}` : ''}`,
    };
  }
  const dest = to === 'destination' && hasOnward(trip) ? trip.destination : trip.reach;
  const toAt = locate(dest, profile)?.at ?? null;
  if (trip.arriveBy) {
    const deadline = dayAt(trip.date, trip.arriveBy);
    return { from: trip.origin, to: dest, fromAt, toAt, time: deadline, arriveBy: true, leaveBy, deadline, keepFrom: trip.legs.length, why: `to ${dest} by ${trip.arriveBy}` };
  }
  if (leaveBy) {
    return { from: trip.origin, to: dest, fromAt, toAt, time: leaveBy - 30 * MIN, arriveBy: false, leaveBy, deadline: null, keepFrom: trip.legs.length, why: `to ${dest}, leaving by ${trip.leaveBy}` };
  }
  const now = opts.now ?? Date.now();
  const t = trip.date === isoDay(new Date(now)) ? now : dayAt(trip.date, '08:00');
  return { from: trip.origin, to: dest, fromAt, toAt, time: t, arriveBy: false, leaveBy: null, deadline: null, keepFrom: trip.legs.length, why: `to ${dest} from ${hhmm(t)}` };
}

export function planUrl(q: TimetableQuery): string {
  if (!q.fromAt || !q.toAt) throw new Error('both ends need map coordinates');
  const p = new URLSearchParams({
    fromPlace: ll(q.fromAt), toPlace: ll(q.toAt), time: new Date(q.time).toISOString(), arriveBy: String(q.arriveBy),
    searchWindow: String(q.arriveBy ? 3600 : 2700), numItineraries: '6', detailedLegs: 'false', detailedTransfers: 'false',
    directModes: 'WALK', maxPreTransitTime: '1500', maxPostTransitTime: '1500',
  });
  return `${TRANSITOUS}/api/v6/plan?${p.toString()}`;
}

const t = (v: unknown) => { const n = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(n) ? n : 0; };
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** MOTIS plan answer → itineraries. START / END become the names you planned between. */
export function parsePlan(json: unknown, fromName: string, toName: string): Itinerary[] {
  const d = (json ?? {}) as { itineraries?: unknown[] };
  const out: Itinerary[] = [];
  for (const raw of Array.isArray(d.itineraries) ? d.itineraries : []) {
    const it = raw as Record<string, unknown>;
    const legs: ItinLeg[] = [];
    for (const rl of Array.isArray(it.legs) ? it.legs as Record<string, unknown>[] : []) {
      const f = (rl.from ?? {}) as Record<string, unknown>, to = (rl.to ?? {}) as Record<string, unknown>;
      const name = (p: Record<string, unknown>, fb: string) => { const n = str(p.name); return !n || n === 'START' || n === 'END' ? fb : n; };
      const start = t(rl.startTime), end = t(rl.endTime);
      if (!start || !end) continue;
      const mode = MODE_MAP[String(rl.mode)] ?? 'transit';
      const sched = t(rl.scheduledStartTime) || start;
      legs.push({
        mode,
        line: isRide(mode) ? str(rl.routeShortName) ?? str(rl.displayName) ?? str(rl.tripShortName) : undefined,
        headsign: str(rl.headsign), agency: str(rl.agencyName),
        from: name(f, fromName), to: name(to, toName),
        fromAt: { lat: Number(f.lat), lng: Number(f.lon) }, toAt: { lat: Number(to.lat), lng: Number(to.lon) },
        start, end, delay: Math.round((start - sched) / MIN), realTime: rl.realTime === true, track: str(f.track),
      });
    }
    if (!legs.length) continue;
    out.push({ id: String(it.id ?? `${legs[0].start}`), start: t(it.startTime) || legs[0].start, end: t(it.endTime) || legs[legs.length - 1].end, transfers: Number(it.transfers) || 0, legs, realTime: legs.some((l) => l.realTime) });
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** The itinerary the plan should use: it must reach the deadline and leave by LEAVE BY.
 *  With a deadline or a LEAVE BY: the latest door time that still fits (backward scheduling: more
 *  sleep), then the earlier arrival. With neither: the earliest arrival. Ties: fewer transfers. */
export function pickItinerary(list: Itinerary[], q: TimetableQuery): { best: Itinerary | null; fits: Set<string> } {
  const fits = new Set(list.filter((i) => (q.deadline === null || i.end <= q.deadline) && (q.leaveBy === null || i.start <= q.leaveBy)).map((i) => i.id));
  const pool = list.filter((i) => fits.has(i.id));
  const pool2 = pool.length ? pool : list.filter((i) => q.deadline === null || i.end <= q.deadline);
  if (!pool2.length) return { best: null, fits };
  const best = [...pool2].sort((a, b) => q.deadline !== null || q.leaveBy !== null
    ? b.start - a.start || a.end - b.end || a.transfers - b.transfers
    : a.end - b.end || a.transfers - b.transfers || b.start - a.start)[0];
  return { best, fits };
}

const sameStop = (a: string, b: string) => placeKey(a).replace(/[^\p{L}\p{N}]/gu, '') === placeKey(b).replace(/[^\p{L}\p{N}]/gu, '');

/** An itinerary → Trip legs: rides get their real departure as a fixed time (`at`), line, headsign and
 *  stop names; walks between two rides at the same station become transfers. */
export function itineraryLegs(it: Itinerary): Leg[] {
  const out: Leg[] = [];
  it.legs.forEach((l, i) => {
    const min = Math.max(0, Math.round((l.end - l.start) / MIN));
    if (!isRide(l.mode)) {
      if (min === 0 && l.mode === 'walk') return;
      const between = i > 0 && i < it.legs.length - 1 && isRide(it.legs[i - 1].mode) && isRide(it.legs[i + 1].mode);
      out.push({ id: uid('l'), mode: between && (sameStop(l.from, l.to) || min <= 3) ? 'transfer' : l.mode, label: '', min, from: l.from, to: l.to, src: 'ov' });
      return;
    }
    out.push({
      id: uid('l'), mode: l.mode, label: '', min, from: l.from, to: l.to, line: l.line, at: hhmm(l.start), src: 'ov',
      ...(l.headsign ? { headsign: l.headsign } : {}), ...(l.agency ? { agency: l.agency } : {}), ...(l.track ? { track: l.track } : {}),
    });
  });
  return out;
}

/** Coordinates of every stop the itinerary names, so the map needs no searches for them. */
export function itineraryPlaces(it: Itinerary): Record<string, GeoPlace> {
  const out: Record<string, GeoPlace> = {};
  for (const l of it.legs) for (const [n, p] of [[l.from, l.fromAt], [l.to, l.toAt]] as const) {
    if (!n || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || /^home$/i.test(n)) continue;
    out[placeKey(n)] = { name: n, lat: p.lat, lng: p.lng, label: 'transit stop' };
  }
  return out;
}

/** Put an itinerary into the trip: it replaces the planned part, keeps what follows, and the door time
 *  becomes the itinerary's start. Prep blocks stay as they are. */
export function applyItinerary(trip: Trip, it: Itinerary, q: TimetableQuery): Trip {
  const legs = [...itineraryLegs(it), ...trip.legs.slice(q.keepFrom)];
  const date = isoDay(new Date(it.start));
  const reach = q.keepFrom >= trip.legs.length ? q.to : trip.reach;
  return { ...trip, date, legs, reach, leaveBy: hhmm(it.start) };
}

export function summarize(it: Itinerary): string {
  const rides = it.legs.filter((l) => isRide(l.mode)).map((l) => `${l.mode}${l.line ? ` ${l.line}` : ''} ${hhmm(l.start)} ${l.from}`);
  return `${hhmm(it.start)}→${hhmm(it.end)} (${Math.round((it.end - it.start) / MIN)}′, ${it.transfers} transfer${it.transfers === 1 ? '' : 's'}): ${rides.join(' · ') || 'walk'}`;
}

/** Ask Transitous. Throws with a readable message; the caller shows it. */
export async function planItineraries(q: TimetableQuery, signal?: AbortSignal): Promise<Itinerary[]> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 20000);
  signal?.addEventListener('abort', () => ac.abort(), { once: true });
  try {
    const r = await fetch(planUrl(q), { signal: ac.signal, headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error(`Transitous ${r.status}${r.status === 429 ? ': too many requests, wait a minute' : ''}`);
    return parsePlan(await r.json(), q.from, q.to);
  } catch (e) {
    if ((e as Error).name === 'AbortError' && !signal?.aborted) throw new Error('Transitous did not answer in 20 s');
    throw e;
  } finally { clearTimeout(timer); }
}
