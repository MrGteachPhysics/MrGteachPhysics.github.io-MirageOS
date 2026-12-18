/* Trips and saved stops live in the workspace as plain files (MAPS file-first rule):
 *   systems/transit/transit.yaml          home address, default buffer, saved RET stops
 *   systems/transit/trips/<date>-<slug>.md one file per trip; the plan is the `trip:` frontmatter block,
 *                                          the body is a readable timeline regenerated on every save.
 * Nothing here touches the network or the browser: it turns file text into data and back. */
import YAML from 'yaml';
import { slugify, splitFrontmatter } from '../parse';
import type { RawFile } from '../types';
import { MODE_LABEL, uid } from './parse';
import { clock, computeSchedule, segmentLinks } from './schedule';
import { MODES, type GeoPlace, type Leg, type Mode, type PrepTask, type SavedStop, type TransitProfile, type Trip } from './types';

export const TRANSIT_DIR = 'systems/transit';
export const PROFILE_PATH = `${TRANSIT_DIR}/transit.yaml`;
export const TRIPS_DIR = `${TRANSIT_DIR}/trips`;

export const tripPath = (t: Pick<Trip, 'date' | 'destination'>) => `${TRIPS_DIR}/${t.date}-${slugify(t.destination || 'trip').slice(0, 40)}.md`;

/* ---------- profile ---------- */

export const DEFAULT_PROFILE: TransitProfile = { home: '', buffer: 5, stops: [], places: {} };

const placeKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

export function readProfile(content: string | undefined): TransitProfile {
  if (!content) return { ...DEFAULT_PROFILE, stops: [], places: {} };
  let d: Record<string, unknown> = {};
  try { d = (YAML.parse(content) ?? {}) as Record<string, unknown>; } catch { /* shown as empty */ }
  const defaults = (d.defaults ?? {}) as Record<string, unknown>;
  const stops = Array.isArray(d.stops) ? (d.stops as Record<string, unknown>[]).map(normStop).filter((s): s is SavedStop => !!s) : [];
  return { home: typeof d.home === 'string' ? d.home : '', buffer: num(defaults.buffer, 5), stops, places: normPlaces(d.places) };
}

/** places: { "Cologne": { lat: 50.94, lng: 6.96, label: "Köln, …" } } — keyed by the name as written. */
function normPlaces(raw: unknown): Record<string, GeoPlace> {
  const out: Record<string, GeoPlace> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [name, v] of Object.entries(raw as Record<string, unknown>)) {
    const o = (v ?? {}) as Record<string, unknown>;
    const lat = Number(o.lat), lng = Number(o.lng);
    if (!name.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    out[placeKey(name)] = { name: name.trim(), lat, lng, ...(typeof o.label === 'string' && o.label ? { label: o.label } : {}) };
  }
  return out;
}

function normStop(s: Record<string, unknown>): SavedStop | null {
  if (!s || typeof s !== 'object') return null;
  const name = String(s.name ?? s.id ?? '').trim();
  if (!name) return null;
  const code = String(s.code ?? s.stoparea ?? s.tpc ?? '').trim();
  const kind = s.kind === 'tpc' || (!s.kind && s.tpc) || /^\d{6,}(,\d{6,})*$/.test(code) ? 'tpc' : 'stoparea';
  return {
    id: String(s.id ?? slugify(name)),
    name,
    code,
    kind,
    walk: num(s.walk, 0),
    lines: Array.isArray(s.lines) ? s.lines.map(String) : typeof s.lines === 'string' ? s.lines.split(/[\s,]+/).filter(Boolean) : [],
    ...(typeof s.lat === 'number' && typeof s.lng === 'number' ? { lat: s.lat, lng: s.lng } : {}),
  };
}

const PROFILE_HEADER = `# SHADOW // MISSION transit profile. Read by the MISSION tab (key 7); edit here or in the UI.
# home:  address for "Home": the map (located with OpenStreetMap Nominatim) and Google Maps links
# stops: saved stops for the live RET board. code = OVAPI stop-area code (e.g. from the
#        board's ADD STOP search) or comma-separated timing point codes (kind: tpc).
#        walk = minutes from home, used to flag departures you can still make.
# places: coordinates found for place names (OpenStreetMap Nominatim), so each is searched once.
#        Fix a wrong one here or with FIX on the map.
`;

/** Write the profile, keeping comments and any keys the UI doesn't know about. */
export function writeProfile(current: string | undefined, p: TransitProfile): string {
  const stops = p.stops.map((s) => {
    const o: Record<string, unknown> = { id: s.id, name: s.name, code: s.code, kind: s.kind, walk: s.walk };
    if (s.lines.length) o.lines = s.lines;
    if (s.lat !== undefined && s.lng !== undefined) { o.lat = +s.lat.toFixed(6); o.lng = +s.lng.toFixed(6); }
    return o;
  });
  const doc = current?.trim() ? YAML.parseDocument(current) : new YAML.Document({});
  if (!current?.trim()) doc.commentBefore = PROFILE_HEADER.replace(/^#/gm, '').trimEnd();
  doc.set('home', p.home);
  doc.setIn(['defaults', 'buffer'], p.buffer);
  doc.set('stops', doc.createNode(stops));
  const seq = doc.get('stops', true) as YAML.YAMLSeq | undefined;
  seq?.items.forEach((it) => { const lines = (it as YAML.YAMLMap).get('lines', true) as { flow?: boolean } | undefined; if (lines) lines.flow = true; });
  const places = Object.values(p.places ?? {}).sort((a, b) => a.name.localeCompare(b.name));
  if (places.length) {
    doc.set('places', doc.createNode(Object.fromEntries(places.map((x) => [x.name, { lat: +x.lat.toFixed(6), lng: +x.lng.toFixed(6), ...(x.label ? { label: x.label } : {}) }]))));
    const map = doc.get('places', true) as YAML.YAMLMap | undefined;
    map?.items.forEach((it) => { if (it.value && typeof it.value === 'object') (it.value as { flow?: boolean }).flow = true; });
  } else if (doc.has('places')) doc.delete('places');
  return doc.toString({ flowCollectionPadding: false, lineWidth: 0 });
}

/* ---------- trips ---------- */

export interface StoredTrip { path: string; trip: Trip; mtime: number }

export function readTrips(files: RawFile[]): StoredTrip[] {
  const out: StoredTrip[] = [];
  for (const f of files) {
    if (!f.path.startsWith(`${TRIPS_DIR}/`) || !f.path.endsWith('.md')) continue;
    const { data } = splitFrontmatter(f.content);
    const t = normTrip(data.trip, f.path);
    if (t) out.push({ path: f.path, trip: t, mtime: f.mtime });
  }
  // Soonest first; past trips after upcoming ones.
  return out.sort((a, b) => a.trip.date.localeCompare(b.trip.date) || a.path.localeCompare(b.path));
}

export function normTrip(raw: unknown, path = ''): Trip | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const date = typeof r.date === 'string' ? r.date : r.date instanceof Date ? r.date.toISOString().slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const hhmm = (v: unknown) => (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v) ? v.padStart(5, '0') : null);
  const prep: PrepTask[] = (Array.isArray(r.prep) ? r.prep : []).map((p: Record<string, unknown>) => ({
    id: String(p.id ?? uid('p')), kind: p.kind === 'wake' ? 'wake' : 'prep', label: String(p.label ?? 'Prep'), min: num(p.min, 10),
    ...(hhmm(p.at) ? { at: hhmm(p.at)! } : {}), ...(p.auto ? { auto: true } : {}),
  }));
  const legs: Leg[] = (Array.isArray(r.legs) ? r.legs : []).map((l: Record<string, unknown>) => ({
    id: String(l.id ?? uid('l')), mode: (MODES as readonly string[]).includes(String(l.mode)) ? (l.mode as Mode) : 'transit',
    label: String(l.label ?? ''), min: num(l.min, 5), from: String(l.from ?? ''), to: String(l.to ?? ''),
    ...(l.line !== undefined && l.line !== null && l.line !== '' ? { line: String(l.line) } : {}),
    ...(hhmm(l.at) ? { at: hhmm(l.at)! } : {}), ...(l.stop ? { stop: String(l.stop) } : {}), ...(l.auto ? { auto: true } : {}),
    ...(l.src === 'ov' ? { src: 'ov' as const } : {}),
    ...(l.headsign ? { headsign: String(l.headsign) } : {}), ...(l.agency ? { agency: String(l.agency) } : {}), ...(l.track !== undefined && l.track !== null && l.track !== '' ? { track: String(l.track) } : {}),
  }));
  const destination = String(r.destination ?? r.reach ?? 'Destination');
  return {
    id: String(r.id ?? path.split('/').pop()?.replace(/\.md$/, '') ?? uid('t')),
    title: String(r.title ?? `${destination} · ${date}`),
    date,
    origin: String(r.origin ?? 'Home'),
    destination,
    reach: String(r.reach ?? destination),
    leaveBy: hhmm(r.leave_by ?? r.leaveBy),
    arriveBy: hhmm(r.arrive_by ?? r.arriveBy),
    buffer: num(r.buffer, 5),
    prep,
    legs,
    notes: Array.isArray(r.notes) ? r.notes.map(String) : [],
    prompt: String(r.prompt ?? ''),
    created: String(r.created ?? ''),
  };
}

/** The `trip:` block as written to frontmatter: snake_case keys, no empty optionals. */
function tripData(t: Trip): Record<string, unknown> {
  const o: Record<string, unknown> = {
    date: t.date, origin: t.origin, destination: t.destination, reach: t.reach,
    leave_by: t.leaveBy, arrive_by: t.arriveBy, buffer: t.buffer,
    prep: t.prep.map((p) => strip({ id: p.id, kind: p.kind, label: p.label, min: p.min, at: p.at, auto: p.auto || undefined })),
    legs: t.legs.map((l) => strip({ id: l.id, mode: l.mode, label: l.label || undefined, min: l.min, from: l.from, to: l.to, line: l.line, at: l.at, stop: l.stop, auto: l.auto || undefined, src: l.src, headsign: l.headsign, agency: l.agency, track: l.track })),
    notes: t.notes,
    prompt: t.prompt,
    created: t.created,
  };
  return o;
}

export function writeTrip(t: Trip, profile: TransitProfile, today: string): string {
  const s = computeSchedule(t, profile);
  const id = `trip-${tripPath(t).split('/').pop()!.replace(/\.md$/, '')}`;
  const fm = new YAML.Document({
    id,
    title: `Trip: ${t.destination} · ${t.date}`,
    type: 'log',
    domain: 'systems',
    updated: today,
    summary: `Wake ${clock(s.wake)} · leave ${clock(s.leave)} · ETA ${t.reach} ${clock(s.eta)}`,
    links: ['transit-log'],
    trip: tripData(t),
  });
  const links = fm.get('links', true) as { flow?: boolean } | undefined;
  if (links) links.flow = true;
  quoteClockTimes(fm);
  const home = profile.home;

  const rows = s.blocks.map((b) => {
    const dur = b.end > b.start ? `${Math.round((b.end - b.start) / 60000)}′` : '';
    const what = b.kind === 'leg' ? `${MODE_LABEL[b.mode ?? 'transit']}${b.line ? ` ${b.line}` : ''} · ${b.label}` : b.label;
    const link = b.link ? `[map](${b.link})` : '';
    return `| ${clock(b.start)} | ${what.replace(/\|/g, '/')}${b.conflict ? ' (conflict)' : ''} | ${dur} | ${link} |`;
  });
  const segs = segmentLinks(t, home).map((g) => `- [${g.from} → ${g.to}](${g.href})${g.onward ? ' (onward)' : ''}`);
  const body = [
    `# Trip: ${t.destination}, ${t.date}`,
    '',
    `<!-- Written by SHADOW // MISSION from the \`trip:\` block above. Edit that block (or the MISSION tab); this body is regenerated on save. -->`,
    '',
    `**Leave ${clock(s.leave)}** · wake ${clock(s.wake)} · buffer ${t.buffer}′ · ETA ${t.reach} ${clock(s.eta)}${t.arriveBy ? ` · arrive by ${t.arriveBy}` : ''}`,
    '',
    '| Time | Block | Min | Link |',
    '|---|---|---|---|',
    ...rows,
    '',
    '## Route links',
    '',
    ...segs,
    ...(s.warnings.length ? ['', '## Warnings', '', ...s.warnings.map((w) => `- ${w}`)] : []),
    ...(t.notes.length ? ['', '## Notes', '', ...t.notes.map((n) => `- ${n}`)] : []),
    ...(t.prompt ? ['', '## Brief', '', ...t.prompt.split('\n').map((l) => `> ${l}`)] : []),
    '',
    'See [[transit-log]].',
    '',
  ];
  return `---\n${fm.toString({ flowCollectionPadding: false, lineWidth: 0 }).trimEnd()}\n---\n${body.join('\n')}`;
}

/* ---------- helpers ---------- */

/** "06:55" unquoted is a base-60 number to YAML 1.1 readers (Obsidian, PyYAML): always quote clock times. */
function quoteClockTimes(doc: YAML.Document) {
  YAML.visit(doc, { Scalar(_, node) { if (typeof node.value === 'string' && /^\d{1,2}:\d{2}$/.test(node.value)) node.type = 'QUOTE_DOUBLE'; } });
}

function num(v: unknown, d: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : d;
}
function strip<T extends Record<string, unknown>>(o: T): T {
  for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null || o[k] === '') delete o[k];
  return o;
}

