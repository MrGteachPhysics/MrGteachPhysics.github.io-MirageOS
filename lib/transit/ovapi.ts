/* OVAPI (https://v0.ovapi.nl, KV78Turbo) — free Dutch real-time passtimes, no key.
 * Shared by the server proxy (app/api/ret) and the browser. Docs: github.com/koch-t/KV78Turbo-OVAPI/wiki
 *
 * Etiquette the API asks for, honoured here: batch codes comma-separated, gzip, a User-Agent,
 * no tight polling (the board refreshes every 30 s at most, the server caches 15 s), and
 * passtimes are never written to disk (the GOVI licence allows 30 minutes of storage). */
import type { Departure, SavedStop, StopBoard, StopHit } from './types';

export const OVAPI_BASE = 'https://v0.ovapi.nl';
export const OVAPI_UA = 'shadow-os-mission/0.1 (personal departure board)';

/** Only these shapes may be proxied: passes per timing point or stop area, and the stop-area index. */
export const OVAPI_PATH = /^\/(?:tpc|stopareacode)\/(?:[A-Za-z0-9_-]{1,24}(?:,[A-Za-z0-9_-]{1,24}){0,11}(?:\/departures)?)?$/;

export function boardPath(stop: Pick<SavedStop, 'kind' | 'code'>): string {
  const codes = stop.code.split(/[\s,]+/).filter(Boolean).slice(0, 12).join(',');
  return `/${stop.kind === 'tpc' ? 'tpc' : 'stopareacode'}/${codes}`;
}

/** OVAPI times are local Dutch wall-clock time without an offset ("2026-12-19T07:02:00"). */
export function parseLocal(s: unknown): number {
  if (typeof s !== 'string') return NaN;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)).getTime();
  return Date.parse(s);
}

type Pass = Record<string, unknown>;

/** Collect every `Passes` object, whatever the nesting (tpc → {Passes}, stoparea → tpc → {Passes}). */
function collect(node: unknown, out: { passes: [string, Pass][]; messages: string[]; names: string[] }, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 4) return;
  const o = node as Record<string, unknown>;
  if (o.Passes && typeof o.Passes === 'object') {
    for (const [k, v] of Object.entries(o.Passes as Record<string, Pass>)) out.passes.push([k, v]);
    for (const m of Object.values((o.GeneralMessages ?? {}) as Record<string, Pass>)) {
      const t = String(m.MessageContent ?? m.ReasonContent ?? '').trim();
      if (t && !out.messages.includes(t)) out.messages.push(t);
    }
    const stop = o.Stop as Record<string, unknown> | undefined;
    if (stop?.TimingPointName) out.names.push(String(stop.TimingPointName));
    return;
  }
  for (const v of Object.values(o)) collect(v, out, depth + 1);
}

export function normalizeBoard(json: unknown, now = Date.now(), lines: string[] = []): StopBoard {
  const acc = { passes: [] as [string, Pass][], messages: [] as string[], names: [] as string[] };
  collect(json, acc);
  const want = new Set(lines.map((l) => l.toUpperCase()));
  const seen = new Set<string>();
  const deps: Departure[] = [];
  for (const [key, p] of acc.passes) {
    if (p.JourneyStopType === 'LAST') continue; // arrives here and ends: not a departure
    const status = String(p.TripStopStatus ?? 'UNKNOWN');
    if (status === 'PASSED') continue;
    const planned = parseLocal(p.TargetDepartureTime ?? p.TargetArrivalTime);
    const expected = parseLocal(p.ExpectedDepartureTime ?? p.ExpectedArrivalTime);
    const exp = Number.isFinite(expected) ? expected : planned;
    if (!Number.isFinite(exp) || exp < now - 60000) continue;
    const line = String(p.LinePublicNumber ?? p.LinePlanningNumber ?? '?');
    if (want.size && !want.has(line.toUpperCase())) continue;
    const dedupe = `${p.DataOwnerCode}_${p.LocalServiceLevelCode}_${p.LinePlanningNumber}_${p.JourneyNumber}_${p.UserStopCode ?? p.TimingPointCode}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const pl = Number.isFinite(planned) ? planned : exp;
    deps.push({
      key,
      line,
      mode: String(p.TransportType ?? 'BUS'),
      destination: String(p.DestinationName50 ?? p.LineName ?? ''),
      planned: pl,
      expected: exp,
      delay: Math.round((exp - pl) / 60000),
      status,
      operator: String(p.DataOwnerCode ?? ''),
      stopName: String(p.TimingPointName ?? ''),
    });
  }
  deps.sort((a, b) => a.expected - b.expected);
  return { fetched: now, departures: deps.slice(0, 40), messages: acc.messages.slice(0, 3), name: acc.names[0] ?? deps[0]?.stopName };
}

/** Rank stop areas from the /stopareacode/ index by a free-text query. Rotterdam first. */
export function searchIndex(index: unknown, q: string, limit = 12): StopHit[] {
  const words = q.toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (!words.length || !index || typeof index !== 'object') return [];
  const hits: (StopHit & { score: number })[] = [];
  for (const [code, v] of Object.entries(index as Record<string, Record<string, unknown>>)) {
    const name = String(v?.TimingPointName ?? '');
    const town = String(v?.TimingPointTown ?? '');
    const hay = `${name} ${town} ${code}`.toLowerCase();
    if (!words.every((w) => hay.includes(w))) continue;
    let score = 0;
    if (/rotterdam|schiedam|capelle|spijkenisse|vlaardingen|barendrecht|ridderkerk|krimpen/i.test(`${name} ${town}`)) score -= 10;
    if (name.toLowerCase().includes(`, ${words.join(' ')}`)) score -= 5;
    score += name.length / 100;
    hits.push({ code, name, town, lat: Number(v?.Latitude) || 0, lng: Number(v?.Longitude) || 0, score });
  }
  return hits.sort((a, b) => a.score - b.score).slice(0, limit).map(({ score: _s, ...h }) => h);
}

/* ---------- browser fetching: proxy → local server → direct ---------- */

export interface OvapiRoute { proxy?: string | null; server: boolean }

export async function ovapiGet(path: string, via: OvapiRoute, signal?: AbortSignal): Promise<{ json: unknown; via: string }> {
  const tries: [string, string][] = [];
  if (via.proxy) tries.push(['proxy', `${via.proxy.replace(/\/+$/, '')}${path}`]);
  if (via.server) tries.push(['server', `/api/ret?path=${encodeURIComponent(path)}`]);
  tries.push(['direct', `${OVAPI_BASE}${path}`]);
  let last: unknown = null;
  for (const [name, url] of tries) {
    try {
      const r = await fetch(url, { signal, cache: 'no-store' });
      if (r.status === 404) throw new Error('OVAPI does not know this code (404). Re-link the stop.');
      if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
      return { json: await r.json(), via: name };
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      if (/404/.test((e as Error).message)) throw e;
      last = e;
    }
  }
  const msg = (last as Error)?.message ?? 'unreachable';
  throw new Error(via.server || via.proxy
    ? `OVAPI unreachable (${msg}).`
    : `OVAPI blocked from this page (${msg}). Browsers need a proxy: set an OVAPI PROXY in CONFIG, or run the local server.`);
}

let indexCache: { at: number; data: unknown } | null = null;

export async function searchStops(q: string, via: OvapiRoute, signal?: AbortSignal): Promise<StopHit[]> {
  if (via.server && !via.proxy) {
    const r = await fetch(`/api/ret?search=${encodeURIComponent(q)}`, { signal, cache: 'no-store' });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
    return j.hits as StopHit[];
  }
  // Proxy or direct: fetch the stop-area index once per session and search it here.
  if (!indexCache || Date.now() - indexCache.at > 6 * 3600_000) indexCache = { at: Date.now(), data: (await ovapiGet('/stopareacode/', via, signal)).json };
  return searchIndex(indexCache.data, q);
}
